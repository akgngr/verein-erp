#!/usr/bin/env node
// Evrak OCR çalışma zamanını standalone çıktıya tamamlar (#analyze 500 düzeltmesi).
//
// Next 16 Turbopack derlemesi `outputFileTracingIncludes` girdilerini uygulamaz (yalnızca
// webpack derlemesindeki collect-build-traces uygular) ve tesseract.js'in çalışma anında
// dizin taramasıyla yüklediği dosyaları (worker-script, WASM çekirdeği, dil paketleri,
// worker bağımlılıkları) izleyemez. Bu dosyalar burada açıkça kopyalanır:
//
// 1. `.pnpm/tesseract.js@*/node_modules` → standalone içindeki aynı yola (dereference ile):
//    eksik kalan tesseract.js paketi tamamlanır ve kardeş bağımlılıkları
//    (tesseract.js-core, bmp-js, zlibjs, idb-keyval, wasm-feature-detect, …) gerçek dizin
//    olarak eklenir.
// 2. Yalnız kullanılan `4.0.0_best_int/<dil>.traineddata.gz` modelleri ve paket bilgisi
//    `standalone/node_modules/@tesseract.js-data/<dil>` altında bulunur. OCR'ın kullanmadığı
//    büyük `4.0.0` modellerini ya da OCR_LANG_DIR dizininin tamamını paketlemeyiz.
//
// Düz Node.js (ESM); bağımlılık yok. `pnpm build` sonunda check-standalone'den önce çalışır.

import fs from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const distDir = process.env.NEXT_DIST_DIR || ".next";
const standalone = path.join(root, distDir, "standalone");
const pnpmDir = path.join(root, "node_modules", ".pnpm");

if (!(await fs.stat(path.join(standalone, "server.js")).then(() => true, () => false))) {
  console.error(`[fix-standalone-ocr] ${path.relative(root, standalone)}/server.js yok; önce \`next build\` çalışmalı.`);
  process.exit(1);
}

const problems = [];

/** Kaynak .pnpm dizinini sürüm soneki jokeriyle bulur (tesseract.js@7.0.0 gibi). */
async function findPnpmDir(prefix) {
  const entries = await fs.readdir(pnpmDir, { withFileTypes: true });
  const matches = entries.filter((entry) => entry.isDirectory() && entry.name.startsWith(prefix)).map((entry) => path.join(pnpmDir, entry.name));
  if (matches.length !== 1) {
    problems.push(`PNPM_DIR_AMBIGUOUS:${prefix}:${matches.length}`);
    return null;
  }
  return matches[0];
}

// 1) tesseract.js + tüm kardeş bağımlılıkları (worker-script, tesseract.js-core, bmp-js, …)
const tesseractSource = await findPnpmDir("tesseract.js@");
if (tesseractSource) {
  const dirName = path.basename(tesseractSource);
  const target = path.join(standalone, "node_modules", ".pnpm", dirName, "node_modules");
  await fs.cp(path.join(tesseractSource, "node_modules"), target, { recursive: true, dereference: true, force: true })
    .catch((error) => problems.push(`COPY_FAILED:tesseract.js:${String(error.message).split("\n")[0]}`));
}

// 2) OCR dil paketleri: üst düzey gerçek dizin olarak (ocr.ts çözümleme yollarına uygun).
const ocrLangDir = process.env.OCR_LANG_DIR;
for (const lang of ["deu", "eng", "tur"]) {
  const packageDir = path.join(root, "node_modules", "@tesseract.js-data", lang);
  const modelPath = path.join("4.0.0_best_int", `${lang}.traineddata.gz`);
  const candidates = [
    ocrLangDir ? path.join(ocrLangDir, `${lang}.traineddata.gz`) : null,
    path.join(packageDir, modelPath),
  ].filter(Boolean);
  let source = null;
  for (const candidate of candidates) {
    if (await fs.stat(candidate).then((info) => info.size > 0, () => false)) { source = candidate; break; }
  }
  if (!source) {
    problems.push(`OCR_LANGUAGE_DATA_MISSING:${lang}`);
    continue;
  }
  const target = path.join(standalone, "node_modules", "@tesseract.js-data", lang);
  try {
    await fs.mkdir(path.dirname(path.join(target, modelPath)), { recursive: true });
    await fs.copyFile(source, path.join(target, modelPath));
    // Keep require.resolve(.../package.json) and the bundled model attribution working.
    await fs.copyFile(path.join(packageDir, "package.json"), path.join(target, "package.json"));
    await fs.copyFile(path.join(packageDir, "README.md"), path.join(target, "README.md"));
  } catch (error) {
    problems.push(`COPY_FAILED:@tesseract.js-data/${lang}:${String(error.message).split("\n")[0]}`);
  }
}

// Doğrulama: kritik dosyalar gerçekten yerinde mi?
const checks = [
  path.join("node_modules", "@tesseract.js-data", "deu", "4.0.0_best_int", "deu.traineddata.gz"),
  path.join("node_modules", "@tesseract.js-data", "eng", "4.0.0_best_int", "eng.traineddata.gz"),
  path.join("node_modules", "@tesseract.js-data", "tur", "4.0.0_best_int", "tur.traineddata.gz"),
];
const tesseractTarget = (await fs.readdir(path.join(standalone, "node_modules", ".pnpm"), { withFileTypes: true }))
  .filter((entry) => entry.isDirectory() && entry.name.startsWith("tesseract.js@"))
  .map((entry) => entry.name)[0];
if (tesseractTarget) {
  checks.push(
    path.join("node_modules", ".pnpm", tesseractTarget, "node_modules", "tesseract.js", "src", "worker-script", "node", "index.js"),
    path.join("node_modules", ".pnpm", tesseractTarget, "node_modules", "tesseract.js-core", "package.json"),
  );
} else {
  problems.push("TESSEARACT_PNPM_DIR_MISSING");
}
for (const relative of checks) {
  if (!await fs.stat(path.join(standalone, relative)).then(() => true, () => false)) problems.push(`MISSING:${relative}`);
}

if (problems.length) {
  console.error(`[fix-standalone-ocr] BAŞARISIZ: ${problems.join(", ")}`);
  process.exit(1);
}
console.info(`[fix-standalone-ocr] OCR çalışma zamanı standalone çıktıya eklendi (tesseract.js, tesseract.js-core, dil paketleri).`);
