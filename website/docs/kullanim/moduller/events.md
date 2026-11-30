---
sidebar_position: 15
title: "Etkinlikler"
description: "Dernek etkinlikleri, seminerler, atölyeler ve katılımcı yönetimi."
slug: /kullanim/moduller/events
---

<!-- Bu sayfa scripts/docs/generate-module-docs.ts ile üretilir; elle düzenlemeyin. -->

Dernek etkinlikleri, seminerler, atölyeler ve katılımcı yönetimi.

| | |
|---|---|
| Anahtar | `events` |
| Tür | Resmî modül |
| Sürüm | 1.4.2 |
| Sayfalar | `/events`, `/events?filter.timeFilter=upcoming`, `/events?filter.timeFilter=past` |

## Diğer modüllere erişim

Yönetici, modülü açarken bu erişimleri onaylar (bkz. [Modül yönetimi](/yonetim/modul-yonetimi)).

| Modül | İşlem | Gerekçe |
|---|---|---|
| [Muhasebe](./accounting) | okuma, yazma | Ücretli etkinlik biletlerinin faturalarını oluşturur ve ödeme durumunu kontrol eder. |
| [Üyeler](./members) | okuma | Üyeye bağlı katılımcıların iletişim izinlerini (kampanya duyuruları) okumak için. |
| [Toplu e-posta](./mailings) | okuma | Katılımcılara duyuru için Kampanyalar sihirbazını hazır kaynakla açar. |
| [E-posta Altyapısı](./mail) | okuma, yazma | Kayıt onayı, bekleme listesi ve QR giriş bağlantıları için işlem e-postaları gönderir. |
| [Modül Yönetimi](./system) | okuma | Herkese açık kayıtta Etkinlikler ve E-posta modüllerinin kullanılabilirliğini kontrol eder. |

## Varsayılan yetkiler

Roller ve izinler **Ayarlar → Roller** ekranından değiştirilebilir; tablo kurulumdaki varsayılandır.

| İzin | Yönetici | Yönetim Kurulu | Sekreter | Sayman | Denetçi | TAX_ADVISOR | Öğretmen | Salt okunur |
|---|---|---|---|---|---|---|---|---|
| Etkinlikler | görüntüleme, oluşturma, düzenleme, silme, onay | görüntüleme, oluşturma, düzenleme, onay | görüntüleme, oluşturma, düzenleme | görüntüleme | görüntüleme | — | — | görüntüleme |

## Asistan araçları

Asistanın bu modülde kullanabildiği araçlar (bkz. [Yapay zekâ asistanı](/kullanim/asistan)):

`list_upcoming_events` · `propose_event`

## Sürüm notları

### 1.4.2 — Kayıtlar kapandıktan sonra bilet onayı

_2026-11-30_

- **Düzeltme:** Yeni kayıtlar kapatıldığında mevcut bilet faturalarının ödeme onayı ve e-postaları devam eder.

### 1.4.1 — İptal sonrası yeniden bilet kaydı

_2026-11-30_

- **Düzeltme:** Bileti iptal edilen kişi aynı e-posta adresiyle yeniden kayıt olabilir. Önceki kayıt ve faturanın bağlantısı korunur.

### 1.4.0 — Ücretli etkinlik biletleri

_2026-11-29_

- **Yeni:** Ücretli bilet kaydı, ödeme tamamlanana kadar onay ve QR bilet üretmez.

### 1.3.0 — Herkese açık etkinlik kaydı

_2026-11-28_

- **Yeni:** Ücretsiz etkinlikler için e-posta onaylı kayıt, bekleme listesi ve QR ile giriş eklendi.

### 1.2.15 — Yerel tarih alanları

_2026-11-26_

- **İyileştirme:** Etkinlik başlangıç ve bitiş tarihi/saati yerel biçimde (GG.AA.YYYY, 24 saat) takvimle seçilir; tarayıcıya bağlı aa/gg/yyyy biçimi kaldırıldı.

### 1.2.14 — URL protokol doğrulaması ve kanonik APP_URL

_2026-11-25_

- **Güvenlik:** Etkinlik bağlantılarında güvenli protokol doğrulaması ve kanonik APP_URL kökü uygulandı (#573, #574).

### 1.2.13 — Doğrulama, saat dilimi, yetki ve denetim düzeltmeleri

_2026-11-25_

- **Düzeltme:** Bitiş başlangıçtan önce olamaz; güncellemede gönderilmeyen alanlar varsayılanla ezilmez; uzunluk sınırları eklendi.
- **Düzeltme:** Saatler Europe/Berlin olarak girilir ve gösterilir; sunucu saat dilimine bağlı kayma giderildi.
- **Düzeltme:** Etkinlik ve katılımcı işlemleri denetim kaydına yazılır; etkinlik silme artık yumuşak silmedir.
- **Düzeltme:** Kontenjan ve aynı üyenin ikinci kaydı eşzamanlı isteklerde de engellenir; katılımcı formuna üye seçici eklendi.
- **Düzeltme:** Etkinlik sayfaları görüntüleme yetkisi ister; oluşturma, düzenleme ve katılımcı yönetimi yetkiye göre gösterilir.

### 1.2.12 — nav.json kategori ve alt modül tanımı

_2026-11-24_

- **İyileştirme:** Kullanıcı bazlı sol menü gruplama ve alt modül hiyerarşisi için nav.json eklendi.

Daha eski 13 herkese açık sürüm notu.
