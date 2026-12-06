# Verein ERP — Pazarlama ve Ticarileşme Yol Haritası (Taslak)

> **Durum:** Taslak fikir ve pazarlama yol haritası. Kesin lisans sınırları ve fiyat taahhüdü için [`PRODUCT_PHILOSOPHY_AND_LICENSING_DECISION.md`](./PRODUCT_PHILOSOPHY_AND_LICENSING_DECISION.md) içindeki karar kontrol listesi ve ayrı bir **ADR** beklenir. Bu doküman ürün ve fiyatlandırma stratejisi netleştiğinde uygulanacak çerçeveyi tanımlar.

---

## 1. Temel Yaklaşım: Adım Adım Hizmet Yapılandırıcısı (Configurator)

Derneklere 46 modüllü karmaşık bir fiyat tablosu göstermek yerine, karar vermeyi kolaylaştıran **4 adımlı bir yapılandırıcı (wizard)** ile satış/teklif akışı kurulur:

1. **Adım 1 — Kuruluş ve Ölçek:** Dernek büyüklüğü / üye sayısı aralığı (ör. 0–100, 100–500, 500+ üye) ve barındırma tercihi (Self-Host / Yönetilen Bulut).
2. **Adım 2 — Modül Paketleri:** Çekirdek yönetim (Üyeler, Roller, Belgeler) üzerine ihtiyaca göre eklenen paketler (Muhasebe & SEPA, Kurslar & Etkinlik, Bağış & Sponsorluk, Yapay Zekâ Asistanı & Sekreter).
3. **Adım 3 — Kurulum ve Veri Taşıma:** Excel/eski yazılımdan üye ve aidat aktarımı, özel alan adı, başlangıç eğitimi gibi tek seferlik hizmetler.
4. **Adım 4 — Hizmet Seviyesi Anlaşması (SLA & Destek):** Temel seviye varsayılan olarak seçili gelir; üst kademeler **artımlı fiyat (`+ € XX,XX / ay`)** ile sunulur.

### Neden bu model?
- **Şeffaf ve öngörülebilir:** Kullanıcı kendi ihtiyacını seçerken toplam maliyeti anlık görür.
- **Düşük giriş eşiği:** Varsayılan temel paket/seçenek ön seçili olduğu için sürtünme azalır.
- **Açık kaynak ile uyumlu gelir modeli:** Yazılımın kendisi self-host kullanılabilse bile **yönetilen barındırma, yedekleme, güncelleme ve SLA garantili destek** üzerinden sürdürülebilir gelir üretilir.

---

## 2. Taslak SLA Kademeleri (Adım 4 Yapısı)

> Aşağıdaki süreler, kapsamlar ve fiyatlandırma mantığı **örnek taslaktır**; maliyet hesabı sonrası ADR ile kesinleştirilir.

| Kademe | Konumlandırma | Yanıt Süresi (SLA) | Kapsam Özeti |
| --- | --- | --- | --- |
| **Basic** | Varsayılan / Topluluk | 12 saat (iş günü) | Standart e-posta/bilet desteği, otomatik güvenlik güncellemeleri |
| **Bronze** | Küçük dernekler | 4 saat | E-posta + mesai içi telefon desteği, aylık **30 dk** danışmanlık/ayar desteği, günlük yedekleme |
| **Silver** *(Önerilen)* | Aktif dernekler | 2 saat | Öncelikli telefon & uzaktan destek, aylık **60 dk** danışmanlık, KVKK/DSGVO AVV paketi |
| **Gold** | Büyük dernekler / Federasyonlar | 1 saat | 7/24 acil durum hattı, aylık **90 dk** ileri düzey destek (rapor/otomasyon kurulumu) |
| **Platinum** | Kurumsal / Çoklu şube | 30 dakika | 7/24 öncelikli hat, aylık **120 dk** özel danışmanlık, özel yedekleme & geçiş desteği |

---

## 3. UX ve Dönüşüm İlkeleri

Bu yapılandırıcı uygulanırken ürün felsefemizle uyumlu şu kurallar gözetilir:

1. **Aylık / Yıllık netliği:** Artımlı fiyatlarda dönem açıkça yazılır (`+ € XX,XX / ay`; yıllık ödemede indirim anahtarı sunulur).
2. **Dernek diline uygunluk:** Donanım odaklı ifadeler yerine *otomatik günlük yedekleme, DSGVO/KVKK AVV sözleşmesi, öncelikli güncelleme, uzaktan eğitim* gibi somut bulut/hizmet faydaları vurgulanır.
3. **Sabit özet paneli (Sticky Summary):** Kullanıcı adımlar arasında gezerken önceki seçimlerini ve toplam tutarı sağ/alt özet alanında sürekli görür.
4. **Seçenek sadeleştirmesi:** Karar felcini önlemek için 3–4 kademe + bir tanesinde **"Önerilen"** rozeti kullanımı test edilir.
5. **Yönetim kurulu onayına uygunluk:** Derneklerde satın alma kararı yönetim kurulu onayı gerektirdiği için **"Sepete ekle / Başlat"** yanında tek tıkla **"Teklif PDF'i İndir / E-posta ile Gönder"** seçeneği bulunur.

---

## 4. Uygulama Yol Haritası (Aşamalar)

### Faz 1 — Konumlandırma ve Teklif Temeli
- [ ] Hedef segmentlerin (küçük dernek, spor/kültür kulübü, federasyon) ve ödeme isteğinin doğrulanması
- [ ] Barındırma, destek saati ve AI API maliyetlerinin çıkarılması
- [ ] Lisans, paket ve SLA fiyatlarının ayrı bir **ADR** ile onaylanması

### Faz 2 — Etkileşimli Fiyat/Paket Yapılandırıcısı (Web / `erp-cloud`)
- [ ] 4 adımlı sihirbaz arayüzünün (Ölçek → Modüller → Kurulum → SLA) tasarlanması
- [ ] Sabit özet sepeti ve aylık/yıllık geçiş anahtarının eklenmesi
- [ ] Yönetim kurulu sunumu için **"PDF Teklif Oluştur"** çıktısının eklenmesi

### Faz 3 — Otomasyon ve Self-Servis Abonelik
- [ ] Yapılandırıcıdan seçilen paketin `erp-cloud` üzerinde otomatik tenant/örnek kurulumunu tetiklemesi
- [ ] Fatura, SEPA/kart tahsilatı ve SLA destek kotası takibinin bağlanması
- [ ] Deneme süresi (trial) → ücretli geçiş ve paket yükseltme/düşürme akışları
