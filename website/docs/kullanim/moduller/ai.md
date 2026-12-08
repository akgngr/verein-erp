---
sidebar_position: 47
title: "Yapay zekâ asistanı"
description: "Sağ panelde sohbet eden, yalnızca izin verilen modüllerin toplu verisini okuyan asistan."
slug: /kullanim/moduller/ai
---

<!-- Bu sayfa scripts/docs/generate-module-docs.ts ile üretilir; elle düzenlemeyin. -->

Sağ panelde sohbet eden, yalnızca izin verilen modüllerin toplu verisini okuyan asistan.

| | |
|---|---|
| Anahtar | `ai` |
| Tür | Eklenti |
| Sürüm | 1.16.4 |
| Sayfalar | `/ayarlar/yapay-zeka` |

## Diğer modüllere erişim

Yönetici, modülü açarken bu erişimleri onaylar (bkz. [Modül yönetimi](/yonetim/modul-yonetimi)).

| Modül | İşlem | Gerekçe |
|---|---|---|
| [Kullanıcılar](./users) | okuma | Yetkili dosya üretimi ve çalışma anında izin kontrolü. |
| [Dosyalarım](./exports) | okuma, yazma | Yetkili dosya üretimi ve çalışma anında izin kontrolü. |
| [Otomasyon](./automation) | okuma, yazma | Yetkili dosya üretimi ve çalışma anında izin kontrolü. |
| [Kimlik Doğrulama](./auth) | okuma | Yalnızca maskeleme için kullanıcı adlarını sunucuda okur ve oturumu doğrular; adlar yapay zekâya gönderilmez. |
| [Üyeler](./members) | okuma | Yalnızca üye sayılarını ve aidat tahsilat istatistiğini okur; hiçbir üyenin adı veya bilgisi okunmaz. Kayıtlı adlar yalnızca maskeleme için sunucuda kullanılır. |
| [Dernek Bilgileri](./organization) | okuma | Derneğin kamuya açık ana verilerini okur; vergi numarası ve vergi dairesi bilgileri hariç. |
| [Öğrenciler](./students) | okuma | Yalnızca öğrenci ve veli sayılarını okur. |
| [Modül Yönetimi](./system) | okuma | Hangi modüllerin etkin ve asistana izinli olduğunu okur (asistan yalnızca bunlara erişir). |

## Varsayılan yetkiler

Roller ve izinler **Ayarlar → Roller** ekranından değiştirilebilir; tablo kurulumdaki varsayılandır.

| İzin | Yönetici | Yönetim Kurulu | Sekreter | Sayman | Denetçi | TAX_ADVISOR | Öğretmen | Salt okunur |
|---|---|---|---|---|---|---|---|---|
| Yapay zekâ asistanı | görüntüleme, düzenleme | görüntüleme | görüntüleme | görüntüleme | — | — | — | — |

## Sürüm notları

### 1.16.4 — Sohbet paneli bağımsız kaydırma

_2026-11-30_

- **Düzeltme:** Yeni sohbet mesajları yalnız sohbet alanını kaydırır; ana sayfa konumu ve eski mesajlar yüklenirken görünür konum korunur (#716).

### 1.16.3 — Sağlayıcı hata teşhisi

_2026-11-30_

- **Düzeltme:** API hatalarında sağlayıcı, HTTP durumu ve güvenli hata kodları sohbet ekranında ve sunucu kayıtlarında gösterilir; ham hata metinleri ve kişisel veriler kaydedilmez (#714).

### 1.16.2 — Bağımsız Gemini ve OpenRouter bağlayıcıları

_2026-11-30_

- **Düzeltme:** Gemini yerel generateContent protokolünü, OpenRouter kendi sohbet protokolünü kullanır; çok aşamalı araç çağrılarında sağlayıcıya özgü devam bilgileri korunur (#710).

### 1.16.1 — Gemini ve OpenRouter kimlik doğrulaması

_2026-11-30_

- **Düzeltme:** Gemini ve OpenRouter istekleri, OpenAI ortam başlıklarından bağımsız olarak sağlayıcının kayıtlı API anahtarını kullanır.

### 1.16.0 — Gemini ve OpenRouter sağlayıcıları

_2026-11-28_

- **Yeni:** Yapay zekâ ayarlarına Google Gemini ve OpenRouter (veya adresi girilebilen başka bir OpenAI uyumlu ağ geçidi) sağlayıcıları eklendi.

### 1.15.13 — Ayar merkezi grubu

_2026-11-26_

- **İyileştirme:** Ayar sayfaları ayar merkezinde kendi grubunda ve sırasında gösterilir.

### 1.15.12 — Arayüz düzeltmeleri (#586)

_2026-11-25_

- **İyileştirme:** Yüzen asistan çubuğu mobilde ve sağlayıcı yapılandırılmamışken küçük bir düğmeye dönüşür; açık diyalog veya çekmece varken gizlenir.

### 1.15.11 — Gizlilik ön ayarı sağlayıcı politikası

_2026-11-25_

- **Güvenlik:** Uygulanan gizlilik ön ayarının izin vermediği sağlayıcı seçilemez ve kullanılmaz (örn. 'Yalnız yerel' ön ayarında bulut sağlayıcı kapalıdır).

Daha eski 38 herkese açık sürüm notu.
