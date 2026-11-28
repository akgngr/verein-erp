---
sidebar_position: 16
title: "Evrak Kayıt"
description: "Gelen ve giden resmi evrakların numaralandırılması, takibi ve arşivlenmesi."
slug: /kullanim/moduller/documents
---

<!-- Bu sayfa scripts/docs/generate-module-docs.ts ile üretilir; elle düzenlemeyin. -->

Gelen ve giden resmi evrakların numaralandırılması, takibi ve arşivlenmesi.

| | |
|---|---|
| Anahtar | `documents` |
| Tür | Resmî modül |
| Sürüm | 1.12.0 |
| Sayfalar | `/evrak`, `/evrak/kategoriler` |
| Önerir | [Muhasebe](./accounting), [Görevler](./tasks), [Yapay zekâ asistanı](./ai) |

## Diğer modüllere erişim

Yönetici, modülü açarken bu erişimleri onaylar (bkz. [Modül yönetimi](/yonetim/modul-yonetimi)).

| Modül | İşlem | Gerekçe |
|---|---|---|
| [Muhasebe](./accounting) | okuma, yazma | "Muhasebeye aktar": gelen evrak dosyasını muhasebede gelen fatura taslağı olarak açar (yalnız taslak; kesinleştirme muhasebede). Muhasebe yetkisi kullanıcıya göre ayrıca denetlenir. |
| [Görevler](./tasks) | okuma | Yalnız kullanıcının görev oluşturma yetkisini okur; "Termin için görev oluştur" düğmesini göstermek için. |
| [Yapay zekâ asistanı](./ai) | okuma | "AI ile özetle": evrak metnini asistanın özet servisine gönderir; asistan veri politikası (yerel model ya da maskelenmiş bulut) ve kullanıcının asistan yetkisi sunucuda uygulanır. |
| [Modül Yönetimi](./system) | okuma | Muhasebe, görevler ve asistan modüllerinin etkin olup olmadığını okur (düğmeler yalnız etkinse gösterilir). |

## Varsayılan yetkiler

Roller ve izinler **Ayarlar → Roller** ekranından değiştirilebilir; tablo kurulumdaki varsayılandır.

| İzin | Yönetici | Yönetim Kurulu | Sekreter | Salt okunur | Sayman | Denetçi | TAX_ADVISOR | Öğretmen |
|---|---|---|---|---|---|---|---|---|
| Evrak Kategorileri | görüntüleme, oluşturma, düzenleme | görüntüleme, oluşturma, düzenleme | görüntüleme | görüntüleme | görüntüleme | görüntüleme | — | — |
| Gelen / Giden Evraklar | görüntüleme, oluşturma, düzenleme, silme | görüntüleme, oluşturma, düzenleme | görüntüleme, oluşturma, düzenleme | görüntüleme | görüntüleme | görüntüleme | — | — |

## Asistan araçları

Asistanın bu modülde kullanabildiği araçlar (bkz. [Yapay zekâ asistanı](/kullanim/asistan)):

`get_document` · `get_document_statistics` · `list_documents` · `propose_delete_document` · `propose_document` · `propose_document_status` · `read_document_file`

## Sürüm notları

### 1.12.0 — Mevcut kayda programatik dosya ekleme

_2026-11-28_

- **Yeni:** Diğer modüller için addFilesToDocument: dosyası saklanamamış bir kayda yeniden denemede dosya eklenir, yeni kayıt numarası açılmaz.

### 1.11.0 — Programatik evrak kayıt ve dosya ekleme API'si (#631)

_2026-11-27_

- **Yeni:** Diğer modüllerin (ör. E-posta gelen kutusu) otomatik kayıt numarasıyla evrak oluşturup doğrulanmış ek dosyaları saklayabilmesi için createDocumentWithFiles sunucu sözleşmesi eklendi.
- **İyileştirme:** createDocumentWithFiles hangi dosyaların gerçekten saklandığını (attachedKeys) bildirir; çağıran modül atlanan dosyaları ayırt edebilir.
- **İyileştirme:** createDocumentWithFiles kayıt işlendikten hemen sonra onDocumentCreated ile çağırana haber verir; saklanamayan tek bir dosya tüm aktarımı durdurmaz, atlanan olarak bildirilir.

### 1.10.3 — Sunucu paketine yerel dosyalar girmiyor

_2026-11-25_

- **Güvenlik:** Dosya depolama yolu derleme sırasında artık izlenmiyor; kaynak kodu, testler ve yerel yüklemeler standalone sunucu paketine kopyalanmıyor.

### 1.10.2 — nav.json kategori ve alt modül tanımı

_2026-11-24_

- **İyileştirme:** Kullanıcı bazlı sol menü gruplama ve alt modül hiyerarşisi için nav.json eklendi.

### 1.10.1 — TAX_ADVISOR rolü izin tanımı

_2026-11-23_

- **Güvenlik:** TAX_ADVISOR sistem rolü için varsayılan kapalı (erişimsiz) izin kaydı eklendi.

### 1.10.0 — OCR önerilerinde kaynak ve güven

_2026-11-19_

- **İyileştirme:** Belge analizinde her alan önerisi kaynağını (metin katmanı veya OCR), güven değerini ve bulunduğu satırı taşır; OCR güveni düşükse öneriler ayrıca doğrulanacak şekilde işaretlenir. Öneriler yine yalnız öneridir, otomatik kaydedilmez ve hiçbir veri dışarı gönderilmez.

### 1.9.1 — Arayüz altyapısı

_2026-11-18_

- **İyileştirme:** Düğme ve bağlantılar ortak arayüz kitine taşındı. Görünüm ve davranış değişmedi.

### 1.9.0 — Sekreter özetine katkı

_2026-11-18_

- **Yeni:** Kişisel sekreterin sabah özetinde süresi geçmiş ve 3 gün içinde dolacak evrak sayısı görünür.

Daha eski 21 herkese açık sürüm notu.
