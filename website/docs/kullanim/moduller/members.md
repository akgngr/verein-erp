---
sidebar_position: 44
title: "Üyeler"
description: "Üye kayıtları, üyelik tipleri, aidat tahakkuk ve ödeme takibi."
slug: /kullanim/moduller/members
---

<!-- Bu sayfa scripts/docs/generate-module-docs.ts ile üretilir; elle düzenlemeyin. -->

Üye kayıtları, üyelik tipleri, aidat tahakkuk ve ödeme takibi.

| | |
|---|---|
| Anahtar | `members` |
| Tür | Resmî modül |
| Sürüm | 1.19.0 |
| Sayfalar | `/uyeler`, `/uyeler/aidat`, `/uyeler/turler`, `/toplu-eposta?kaynak=members:members`, `/uyeler/ice-aktar` |
| Önerir | [e-Sign](./online-forms) |

## Diğer modüllere erişim

Yönetici, modülü açarken bu erişimleri onaylar (bkz. [Modül yönetimi](/yonetim/modul-yonetimi)).

| Modül | İşlem | Gerekçe |
|---|---|---|
| [Dernek Bilgileri](./organization) | okuma | Makbuz ve belgelerde dernek antetini kullanır. |
| [e-Sign](./online-forms) | okuma, yazma | Üye sayfasından e-imza/uzaktan form bağlantısı göndermek, imzalı belgeleri göstermek ve üye silindiğinde bekleyen davetleri iptal etmek için. |
| [Üye Portalı](./member-portal) | okuma, yazma | Üye silindiğinde o üyeye ait aktif üye portalı oturumlarını iptal eder. |
| [Modül Yönetimi](./system) | yazma | Bir üye silindiğinde diğer modüllerin o üyeye ait kişisel verilerini temizlemesini sağlar (ör. envanter ödünç kayıtlarını anonimleştirme). |
| [Toplu e-posta](./mailings) | okuma, yazma | Aidat hatırlatma ve ihtar e-postalarını toplu gönderim altyapısıyla gönderir ve gönderim durumunu okur. |

## Varsayılan yetkiler

Roller ve izinler **Ayarlar → Roller** ekranından değiştirilebilir; tablo kurulumdaki varsayılandır.

| İzin | Yönetici | Yönetim Kurulu | Sekreter | Sayman | Denetçi | TAX_ADVISOR | Öğretmen | Salt okunur |
|---|---|---|---|---|---|---|---|---|
| Kimlik numaraları | görüntüleme | görüntüleme | görüntüleme | — | — | — | — | — |
| Aidat ve Ödemeler | görüntüleme, oluşturma, düzenleme, silme | görüntüleme, oluşturma, düzenleme | görüntüleme, oluşturma, düzenleme | görüntüleme, oluşturma, düzenleme | görüntüleme | — | — | — |
| Üyelik Tipleri | görüntüleme, oluşturma, düzenleme | görüntüleme, oluşturma, düzenleme | görüntüleme | görüntüleme | görüntüleme | — | — | görüntüleme |
| Üye Kayıtları | görüntüleme, oluşturma, düzenleme, silme | görüntüleme, oluşturma, düzenleme | görüntüleme, oluşturma, düzenleme | görüntüleme | görüntüleme | — | — | görüntüleme |

## Asistan araçları

Asistanın bu modülde kullanabildiği araçlar (bkz. [Yapay zekâ asistanı](/kullanim/asistan)):

`create_dataset` · `create_dues_dataset` · `get_member_profile` · `get_member_statistics` · `list_dues_by_person` · `query_dataset`

## Sürüm notları

### 1.19.0 — Üyelik türüne göre kıstelyevm (pro-rata) aidat ve kayıt ücreti

_2026-11-28_

- **Yeni:** Üyelik türlerinde kıstelyevm (pro-rata) açıldığında giriş ve ayrılış yılında aidatlar kalan/aktif ay sayısına göre ticari yuvarlama ile hesaplanır.
- **Yeni:** Üyelik türünde kayıt ücreti (Aufnahmegebühr) tanımlıysa yeni aktif üye kaydında tek seferlik ayrı açık aidat satırı oluşturulur; üye aidatları, SEPA adayları ve banka eşleştirmede görünür.

### 1.18.0 — Aidat hatırlatma ve ihtar

_2026-11-28_

- **Yeni:** Aidat raporunda 'Hatırlatma gönder': açık aidatlara ödeme hatırlatması, 1. ihtar ve son ihtar e-postası. Önizleme gösterilir; kademeler sırayla gider, aynı kademe iki kez gönderilmez, SEPA yetkisi olan üyeler varsayılan olarak atlanır.
- **İyileştirme:** Gönderimi başarısız olan üyeler için aynı kademe yeniden denenebilir. Önizleme tüm açık aidatları tarar ve e-postası olmayan üyeleri mektup için sayar.
- **Güvenlik:** E-postada IBAN yok; e-posta adresleri istemciye gönderilmez; denetim kaydı yalnız sayıları tutar.

### 1.17.0 — SEPA ön bildirimi için iletişim bilgisi

_2026-11-28_

- **Yeni:** SEPA modülü ön bildirim (Vorabankündigung) e-postası için borçlu üyenin e-postasını ve hesap sahibi adını okuyabilir (yalnız okuma).

### 1.16.3 — Üye silinince modül kancaları

_2026-11-28_

- **Güvenlik:** Üye silindiğinde diğer modüllerin onMemberDeleted kancaları çalışır (ör. envanter ödünç kayıtları anonimleşir); başarısız modüller denetim kaydına yazılır.

### 1.16.2 — Üyelik belgesi ve üye kartı PDF çıktısı

_2026-11-28_

- **Yeni:** Üye detay sayfasından iki dilli (TR/DE) Üyelik Belgesi ve Üye Kartı PDF'i indirme özelliği eklendi.
- **Düzeltme:** Belgedeki üyelik türü gerçek türlere (Asıl, Onursal, Fahri, Destekçi) göre yazılır; giriş cümlesi türden bağımsızdır, onursal veya destekçi üye 'asıl üye' olarak belgelenmez.

### 1.16.1 — Banka eşleştirme aidat sözleşmesi (#616)

_2026-11-26_

- **Yeni:** Muhasebe banka ekstre eşleştirmesi için açık aidat listeleme ve tek işlemde atomik aidat tahsilatı kaydetme sunucu sözleşmesi eklendi.

### 1.16.0 — Katılım tarihi esaslı sayılar, doğum günleri ve yıldönümleri

_2026-11-26_

- **Düzeltme:** "Bu ay yeni" sayısı üyelik başlangıcına (katılım tarihi) göre hesaplanır; toplu içe aktarma veya geç kayıt sayıyı artık şişirmez.
- **İyileştirme:** Yeni üyelik numaralarındaki yıl katılım yılıdır (ör. 1998'de katılan üye UYE-1998-…). Mevcut numaralar değişmez.
- **Yeni:** Panelde yeni kart: önümüzdeki 30 gündeki doğum günleri ve 10/25/40/50/60. üyelik yılları (yalnız etkin/pasif üyeler; üye düzenleme yetkisi olanlar görür).

### 1.15.11 — Aidat korumaları, DSGVO dışa aktarım, silme temizliği ve düzeltme talebi paneli

_2026-11-25_

- **Düzeltme:** Aidat fazla ödeme/işlem içi koruma, makbuz PDF tutarı ve denetim kaydı, mükerrer üye uyarısı, tam DSGVO dışa aktarımı, toplu içe aktarma tekilleştirme, silmede SEPA/portal temizliği ve üye düzeltme talebi onay paneli eklendi (#578, #577).

Daha eski 43 herkese açık sürüm notu.
