import "server-only";

import { copyFile, mkdir, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

/**
 * Evrak OCR'ı (docs/specs/DOCUMENTS_AI.md, EV-1). tesseract.js (WASM) + yerel dil paketleri
 * (deu, tur, eng); hiçbir veri dışarı gönderilmez. Taranmış PDF'te sayfa görüntüleri unpdf ile
 * çıkarılır ve BMP'ye çevrilir (ek canvas bağımlılığı yok). Sınırlar: en çok 5 sayfa, 60 sn.
 */
export const OCR_MAX_PAGES = 5;
const OCR_TIMEOUT_MS = 60_000;
const LANGS = ["deu", "tur", "eng"] as const;

export type OcrResult = { text: string; confidence: number; pages: number };

/** Ham piksel (RGBA/RGB/gri) → 24 bit BMP. Saf fonksiyon; test edilir. */
export function rawImageToBmp(image: { width: number; height: number; data: Uint8Array | Uint8ClampedArray }): Buffer {
  const { width, height, data } = image;
  const channels = data.length / (width * height);
  if (!Number.isInteger(channels) || channels < 1 || channels > 4) throw new Error("OCR_IMAGE_FORMAT");
  const row = Math.ceil((width * 3) / 4) * 4;
  const out = Buffer.alloc(54 + row * height);
  out.write("BM", 0, "ascii");
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(-height, 22); // üstten aşağı
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(row * height, 34);
  const gray = channels < 3;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const source = (y * width + x) * channels;
      const target = 54 + y * row + x * 3;
      out[target] = data[gray ? source : source + 2];
      out[target + 1] = data[gray ? source : source + 1];
      out[target + 2] = data[source];
    }
  }
  return out;
}

/** tesseract.js tek bir dil klasörü ister; paketlerdeki .gz dosyaları geçici klasörde birleştirilir. */
async function languageDirectory(): Promise<string> {
  const target = path.join(os.tmpdir(), "verein-ocr-lang");
  await mkdir(target, { recursive: true });
  const require = createRequire(import.meta.url);
  for (const lang of LANGS) {
    const file = path.join(target, `${lang}.traineddata.gz`);
    const exists = await stat(file).then((info) => info.size > 0, () => false);
    if (exists) continue;
    // Sıra: OCR_LANG_DIR (işletmeci), paket çözümlemesi, çalışma klasöründeki node_modules.
    const candidates = [
      process.env.OCR_LANG_DIR ? path.join(process.env.OCR_LANG_DIR, `${lang}.traineddata.gz`) : null,
      (() => {
        try {
          return path.join(path.dirname(require.resolve(`@tesseract.js-data/${lang}/package.json`)), "4.0.0_best_int", `${lang}.traineddata.gz`);
        } catch {
          return null;
        }
      })(),
      path.join(process.cwd(), "node_modules", "@tesseract.js-data", lang, "4.0.0_best_int", `${lang}.traineddata.gz`),
    ].filter((candidate): candidate is string => Boolean(candidate));
    let copied = false;
    for (const candidate of candidates) {
      if (await stat(candidate).then((info) => info.size > 0, () => false)) {
        await copyFile(candidate, file);
        copied = true;
        break;
      }
    }
    if (!copied) throw new Error(`OCR_LANGUAGE_DATA_MISSING:${lang}`);
  }
  return target;
}

async function recognizeImages(images: Buffer[]): Promise<OcrResult> {
  const { createWorker } = await import("tesseract.js");
  const langPath = await languageDirectory();
  const worker = await createWorker([...LANGS], 1, { langPath, cachePath: langPath, gzip: true, logger: () => {} });
  const timer = setTimeout(() => void worker.terminate(), OCR_TIMEOUT_MS);
  try {
    const texts: string[] = [];
    let confidence = 0;
    for (const image of images) {
      const { data } = await worker.recognize(image);
      texts.push(data.text.trim());
      confidence += data.confidence;
    }
    return { text: texts.filter(Boolean).join("\n\n"), confidence: images.length ? Math.round(confidence / images.length) : 0, pages: images.length };
  } finally {
    clearTimeout(timer);
    await worker.terminate().catch(() => {});
  }
}

/** OCR'ın iyi okuduğu en kısa kenar (piksel); küçük ekran görüntüleri bu boyuta büyütülür. */
const OCR_TARGET_MIN_EDGE = 1600;
const OCR_MAX_UPSCALE = 3;

/**
 * Görüntüyü OCR için hazırlar: PNG'ye çevirir (WebP/GIF dahil) ve küçükse büyütür. Küçük ekran görüntülerinde
 * (ör. 500 px genişlik) Tesseract harfleri ayıramaz; büyütme okumayı belirgin iyileştirir. Hata olursa ham bayt döner.
 */
export async function prepareImageForOcr(bytes: Uint8Array): Promise<Buffer> {
  try {
    const { createCanvas, loadImage } = await import("@napi-rs/canvas");
    const image = await loadImage(Buffer.from(bytes));
    const scale = Math.min(OCR_MAX_UPSCALE, Math.max(1, OCR_TARGET_MIN_EDGE / Math.min(image.width, image.height)));
    const width = Math.round(image.width * scale);
    const height = Math.round(image.height * scale);
    const canvas = createCanvas(width, height);
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, width, height);
    return canvas.toBuffer("image/png");
  } catch (error) {
    console.error("[shared/files] OCR_IMAGE_PREPARE_FAILED", error instanceof Error ? error.message.split("\n")[0].slice(0, 200) : typeof error);
    return Buffer.from(bytes);
  }
}

/** Fotoğraf/tarama (JPEG, PNG, WebP …) OCR. */
export async function ocrImage(bytes: Uint8Array): Promise<OcrResult> {
  return recognizeImages([await prepareImageForOcr(bytes)]);
}

/** Zayıf veya eksik gömülü OCR, PDF sayfası düzgün biçimde çizilerek tekrar denenir. */
const WEAK_TEXT_PER_PAGE = 40;
const MIN_EMBEDDED_OCR_CONFIDENCE = 70;
/** Sayfa görüntüsü çözünürlüğü (PDF birimi başına piksel): ~144 dpi, OCR için yeterli ve bellek dostu. */
const RENDER_SCALE = 2;

/**
 * Metin katmanı olmayan/az olan PDF: önce her sayfanın en büyük gömülü görüntüsü okunur; sonuç zayıfsa
 * (görüntü çözülemedi, içerik vektör ya da parçalı) sayfanın kendisi görüntüye çevrilip okunur (en çok OCR_MAX_PAGES).
 */
export async function ocrScannedPdf(bytes: Uint8Array): Promise<OcrResult> {
  const { getDocumentProxy, extractImages } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const pages = Math.min(pdf.numPages, OCR_MAX_PAGES);
  const images: Buffer[] = [];
  for (let page = 1; page <= pages; page++) {
    const found = await extractImages(pdf, page).catch(() => []);
    const largest = found.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (largest && largest.width >= 200 && largest.height >= 200) images.push(rawImageToBmp(largest));
  }
  const embedded = images.length ? await recognizeImages(images) : { text: "", confidence: 0, pages: 0 };
  const embeddedLength = embedded.text.replace(/\s/g, "").length;
  const hasAllEmbeddedPages = embedded.pages === pages;
  // A rotated JPEG can yield plenty of gibberish. Text length alone does not
  // prove that reading the raw image respected the PDF's page transform.
  if (hasAllEmbeddedPages && embedded.confidence >= MIN_EMBEDDED_OCR_CONFIDENCE && embeddedLength >= WEAK_TEXT_PER_PAGE * pages) {
    return embedded;
  }
  const rendered = await ocrRenderedPages(bytes, pages).catch((error: unknown) => {
    console.error("[shared/files] OCR_RENDER_FAILED", error instanceof Error ? error.message.split("\n")[0].slice(0, 200) : typeof error);
    return null;
  });
  if (!rendered) return embedded;
  const renderedLength = rendered.text.replace(/\s/g, "").length;
  if (renderedLength === 0) return embedded;
  if (
    embeddedLength === 0 ||
    (!hasAllEmbeddedPages && rendered.confidence >= MIN_EMBEDDED_OCR_CONFIDENCE) ||
    rendered.confidence > embedded.confidence ||
    (rendered.confidence === embedded.confidence && renderedLength > embeddedLength)
  ) {
    return rendered;
  }
  return embedded;
}

/** PDF sayfalarını görüntüye çevirip OCR'lar (@napi-rs/canvas ile; tarayıcı/sistem bağımlılığı yok). */
async function ocrRenderedPages(bytes: Uint8Array, pages: number): Promise<OcrResult> {
  const { renderPageAsImage } = await import("unpdf");
  const images: Buffer[] = [];
  for (let page = 1; page <= pages; page++) {
    const png = await renderPageAsImage(new Uint8Array(bytes), page, { canvasImport: () => import("@napi-rs/canvas"), scale: RENDER_SCALE });
    images.push(Buffer.from(png));
  }
  return recognizeImages(images);
}
