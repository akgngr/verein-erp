---
sidebar_position: 34
title: "SEPA otomatik ödeme"
description: "Aidat ve kurs ücretleri için SEPA-Lastschrift (pain.008) tahsilatı."
slug: /kullanim/moduller/sepa
---

<!-- Bu sayfa scripts/docs/generate-module-docs.ts ile üretilir; elle düzenlemeyin. -->

Aidat ve kurs ücretleri için SEPA-Lastschrift (pain.008) tahsilatı.

| | |
|---|---|
| Anahtar | `sepa` |
| Tür | Resmî modül |
| Sürüm | 1.5.0 |
| Gerektirir | [Muhasebe](./accounting) |
| Önerir | [Üyeler](./members), [Kurslar](./courses), [e-Sign](./online-forms), [Toplu e-posta](./mailings) |

## Diğer modüllere erişim

Yönetici, modülü açarken bu erişimleri onaylar (bkz. [Modül yönetimi](/yonetim/modul-yonetimi)).

| Modül | İşlem | Gerekçe |
|---|---|---|
| [Muhasebe](./accounting) | okuma | Derneğin IBAN'ını ve Gläubiger-ID'yi okur. |
| [Üyeler](./members) | okuma, yazma | Açık aidatları ve üyelerin SEPA yetkisini okur; tahsil edilen aidatları ödeme olarak kaydeder, geri dönenleri iptal eder. |
| [Kurslar](./courses) | okuma, yazma | Vadesi gelmiş kurs ücretlerini okur; tahsil edilenleri ödeme olarak kaydeder (muhasebe fişiyle), geri dönenleri ters çevirir. |
| [Öğrenciler](./students) | okuma | Kurs ücretinin ödeyicisi olan velinin SEPA yetkisini okur. |
| [e-Sign](./online-forms) | okuma, yazma | Yeni SEPA yetkisi gereken borçlulara mevcut çevrimiçi form üzerinden e-imza bağlantısı göndermek ve bağlantının durumunu göstermek için. |
| [Toplu e-posta](./mailings) | okuma, yazma | Tahsilattan önce borçlulara yasal SEPA ön bildirimi (Vorabankündigung) e-postası gönderir ve gönderimin teslim durumunu okur. |
| [Dernek Bilgileri](./organization) | okuma | Dosyada derneğin adını kullanır. |
| [Modül Yönetimi](./system) | okuma | Kaynak modüllerin açık olup olmadığını kontrol eder. |

## Varsayılan yetkiler

Roller ve izinler **Ayarlar → Roller** ekranından değiştirilebilir; tablo kurulumdaki varsayılandır.

| İzin | Yönetici | Yönetim Kurulu | Sekreter | Sayman | Denetçi | TAX_ADVISOR | Öğretmen | Salt okunur |
|---|---|---|---|---|---|---|---|---|
| SEPA otomatik ödeme | görüntüleme, oluşturma, düzenleme, silme, onay | görüntüleme, oluşturma, düzenleme | — | görüntüleme, oluşturma, düzenleme, silme | görüntüleme | — | — | — |

## Sürüm notları

### 1.5.0 — CAMT iade dosyasıyla otomatik Rücklastschrift

_2026-11-28_

- **Yeni:** Bankanın camt.053/054 dosyası yüklenince iade (Rücklastschrift) kayıtları EndToEndId ve tutarla tahsilat kalemlerine eşlenir; ödeme iptal edilir, borç yeniden açılır, iade kodu ve banka ücreti kaydedilir. Eşleşmeyenler elle kontrol için listelenir.
- **Güvenlik:** Dosya yalnız iade bilgisi için okunur (ad ve IBAN alınmaz, DTD/varlık çözümlemesi yok); denetim kaydı yalnız sayıları tutar.

### 1.4.0 — SEPA ön bildirimi (Vorabankündigung)

_2026-11-28_

- **Yeni:** Oluşturulmuş tahsilatta borçlulara ön bildirim e-postası gönderilir: tutar, vade, yetki referansı ve alacaklı kimliği. Aynı ödeyicinin kalemleri tek e-postada toplanır; her tahsilat için bir kez gönderilir.
- **İyileştirme:** Vade, ön bildirimden 14 günden kısa sonraysa uyarı gösterilir; e-postası olmayan ödeyiciler sayılır (mektupla bildirilmeli).
- **İyileştirme:** Gönderim öncesi e-posta kanalı denetlenir; teslim durumu (iletilen/hatalı) gösterilir ve kampanya bütünüyle başarısız olduysa ön bildirim yeniden gönderilebilir. Kuyruğa alınmış bir gönderim asla ikinci kez gönderilmez.
- **Güvenlik:** Ön bildirim e-postasına ve saklanan e-posta değişkenlerine IBAN yazılmaz.

### 1.3.0 — IBAN değişikliğinde SEPA yetki değişikliği (AmdmntInd) desteği (#588)

_2026-11-28_

- **Yeni:** Aynı yetki referansıyla önceki tahsilatlara göre IBAN değiştiğinde önizlemede uyarı rozeti gösterilir ve pain.008.001.08 XML dosyasına AmdmntInd/SMNDA (veya bilinen eski IBAN) eklenir.
- **Güvenlik:** IBAN değişikliği karşılaştırması için yalnız sunucu anahtarlı bir parmak izi (HMAC) saklanır; düz IBAN veya geri çözülebilir bir hash veritabanına yazılmaz.

### 1.2.3 — TARGET2 takvimi, pain.008 transliterasyonu ve atomik tahsilat/iade

_2026-11-25_

- **Düzeltme:** TARGET2 tatil günü ve tahsilat tarihi doğrulaması, pain.008 Türkçe çevirim/boş etiket koruması, ileri tarihli yetki kontrolü ve atomik tahsilat/iade işlemleri eklendi (#578).

### 1.2.2 — Arayüz düzeltmeleri (#586)

_2026-11-25_

- **Düzeltme:** Vade, tahsilat ve tahsil edildi tarihleri yerel biçimde (GG.AA.YYYY) ve takvimle seçilir.

### 1.2.1 — TAX_ADVISOR rolü izin tanımı

_2026-11-23_

- **Güvenlik:** TAX_ADVISOR sistem rolü için varsayılan kapalı (erişimsiz) izin kaydı eklendi.

### 1.2.0 — E-imza ile mandat yenileme

_2026-11-23_

- **Yeni:** Mandat sağlığı ve iade koçunda, yeni yetki gereken borçlulara mevcut çevrimiçi form üzerinden e-imza bağlantısı gönderilebilir. Kanal ve maskeli adres gösterilir, açık onay olmadan gönderilmez; son bağlantının durumu (bekliyor, imzalandı, süresi doldu) görünür.

### 1.1.0 — Mandat sağlığı ve iade koçu

_2026-11-23_

- **Yeni:** Tahsilattan önce mandat sağlığı denetimi: eksik referans veya imza tarihi, yerel IBAN sağlama toplamı, 36 ay kullanılmayan yetkiler ve tekrarlayan iadeler. IBAN'lar maskeli gösterilir.
- **Yeni:** İade koçu: iade kodları (AM04, MD06 …) Türkçe/Almanca açıklanır, sonraki adım önerilir ve iki dilli nazik bir hatırlatma taslağı kopyalanabilir; gönderim yapılmaz.
- **İyileştirme:** İade kaydında iade kodu ve banka ücreti seçilir; 12 ayda belirlenen sayıda iadeden sonra veya 36 ay kullanılmayan yetkilerde tahsilat otomatik duraklatılır.

Daha eski 6 herkese açık sürüm notu.
