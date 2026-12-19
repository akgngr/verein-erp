---
sidebar_position: 6
title: "CRM"
description: "Kişiler ve kurumlarla ilişki yönetimi: aşamalar, fırsatlar, zaman akışı ve takipler."
slug: /kullanim/moduller/crm
---

<!-- Bu sayfa scripts/docs/generate-module-docs.ts ile üretilir; elle düzenlemeyin. -->

Kişiler ve kurumlarla ilişki yönetimi: aşamalar, fırsatlar, zaman akışı ve takipler.

| | |
|---|---|
| Anahtar | `crm` |
| Tür | Resmî modül |
| Sürüm | 1.0.17 |
| Sayfalar | `/crm` |
| Önerir | [Üyeler](./members), [Muhasebe](./accounting) |

## Diğer modüllere erişim

Yönetici, modülü açarken bu erişimleri onaylar (bkz. [Modül yönetimi](/yonetim/modul-yonetimi)).

| Modül | İşlem | Gerekçe |
|---|---|---|
| [Üyeler](./members) | okuma | CRM kişilerinin adını ve iletişim bilgisini üye kaydından okur (kopyalamaz). |
| [Muhasebe](./accounting) | okuma, yazma | Cari hesap adını ve iletişim bilgisini muhasebeden okur (kopyalamaz); Ordvexa Life müşterileri için müşteri carisini oluşturur, günceller ve silme talebinde anonimleştirir. |
| [Modül Yönetimi](./system) | okuma | Hangi kaynak modüllerin açık olduğunu kontrol eder. |

## Varsayılan yetkiler

Roller ve izinler **Ayarlar → Roller** ekranından değiştirilebilir; tablo kurulumdaki varsayılandır.

| İzin | Yönetici | Yönetim Kurulu | Sekreter | Sayman | Denetçi | TAX_ADVISOR | Öğretmen | Salt okunur |
|---|---|---|---|---|---|---|---|---|
| CRM | görüntüleme, oluşturma, düzenleme, silme, onay | görüntüleme, oluşturma, düzenleme, silme | görüntüleme, oluşturma, düzenleme | görüntüleme, oluşturma, düzenleme | görüntüleme | — | — | görüntüleme |

## Asistan araçları

Asistanın bu modülde kullanabildiği araçlar (bkz. [Yapay zekâ asistanı](/kullanim/asistan)):

`get_crm_pipeline`

## Sürüm notları

### 1.0.17 — Ordvexa Life kampanya alıcı kontrolü

_2026-12-19_

- **Düzeltme:** Gecikmeli deneme ve ödeme hatırlatmaları gönderim sırasında güncel CRM durumunu, hesabın etkinliğini ve e-posta tercihini kontrol eder.

### 1.0.16 — Ordvexa Life müşteri senkronizasyonu

_2026-12-17_

- **Yeni:** Ordvexa Life abonelik olayları (kayıt, deneme, güncelleme, ödeme hatası, iptal, silme) muhasebede müşteri carisi ve CRM kişisi olarak tekrarsız işlenir; silme talebinde kişi anonimleştirilir.
- **Yeni:** Yeni otomasyon tetikleyicisi ve Ordvexa Life müşteri segmentleri (deneme, aktif, gecikmiş, iptal, plan, ödeme aralığı) ile hoş geldin, deneme bitişi ve ödeme hatırlatma e-postaları kurulabilir.

### 1.0.15 — Ordvexa Life imzalı bağlantı testi

_2026-12-04_

- **Yeni:** ERP bağlantısı, yapılandırıldığında imzalı test olayını kişisel veri kaydetmeden doğrular.

### 1.0.14 — Görev Merkezi araması CRM takiplerinde

_2026-11-28_

- **Düzeltme:** Görev Merkezi araması, sonuç sınırından önce tüm açık takiplerde (not ve görünen kişi adı) uygulanır; geç tarihli eşleşmeler de bulunur.

### 1.0.13 — Birleşik Görev Merkezi için açık takip sözleşmesi (#636)

_2026-11-27_

- **İyileştirme:** Görevler modülünün Birleşik Görev Merkezi'nde açık CRM takiplerini gösterebilmesi için listOpenFollowUpsForHub sunucu yardımcısı dışa aktarıldı.
- **İyileştirme:** /crm?kayit=&lt;id> bağlantısı ilgili kişinin panelini açar (ör. Görev Merkezi'nden); yalnız listede görünen kişi açılır.

### 1.0.12 — Yerel tarih alanları

_2026-11-26_

- **İyileştirme:** Beklenen kapanış tarihi ve görev son tarihi/saati yerel biçimde (GG.AA.YYYY, 24 saat) takvimle seçilir; tarayıcıya bağlı aa/gg/yyyy biçimi kaldırıldı.

### 1.0.11 — Kişi verisi kaynak modül iznine tabi

_2026-11-25_

- **Güvenlik:** Kişi adı ve iletişimi yalnız kaynak modülü (Üyeler, Muhasebe) görebilen rollere gösterilir; diğerleri 'Kısıtlı' görür ve aramada o kaynak listelenmez.
- **Düzeltme:** Fırsat tutarı en çok 20.000.000 € olabilir (önceden büyük tutarlar veritabanında taşıyordu).
- **İyileştirme:** Tüm CRM işlemleri denetim kaydı bırakır; olmayan kayıtta anlaşılır hata döner.

### 1.0.10 — nav.json kategori ve alt modül tanımı

_2026-11-24_

- **İyileştirme:** Kullanıcı bazlı sol menü gruplama ve alt modül hiyerarşisi için nav.json eklendi.

Daha eski 9 herkese açık sürüm notu.
