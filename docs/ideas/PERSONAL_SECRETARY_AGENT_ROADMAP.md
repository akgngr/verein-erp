# Ordkeep ERP: Sekreter ve iş akışlarından uzman ajanlar

**Durum:** İleride yapılacaklar · 11 Aralık 2026 · Tasarım ve mimari önerisi

Bu çalışma henüz uygulanmadı. [Mevcut Sekreter uygulama planının](../specs/PERSONAL_SECRETARY.md) yerine geçmez. Ürün bağlamı: [Sekreter beyin fırtınası](./PERSONAL_SECRETARY_BRAINSTORM.md) ve [mevcut otomasyon motoru](../AUTOMATION_ENGINE.md).

## Karar önerisi

Kullanıcı tek bir **Sekreter** görsün. Arkada Evrak, Toplantı, Aidat ve Nahilfe gibi uzmanlar çalışsın. Uzmanı sıfırdan yazmak yerine, modülün yayımladığı **sürümü belirli bir iş akışından** oluştur. Bir akışın kayıtlı olması, otomatik çalışabileceği veya yeni yetkiler alabileceği anlamına gelmesin.

Ürün vaadi “ERP her şeyi tek başına yapar” değil: **“Mevcut ekip, rutin işleri ikinci kez veri girmeden ve bu iş için ayrı personel ayırmadan tamamlayabilir.”** Bu iddiayı önce bir pilotta ölçelim. İlk kurulum, veri aktarımı ve istisnaların yönetimi hâlâ gerçek işler; bunları günlük yükten ayrı ölçelim.

## Kimin neyi yapacağı

| Bileşen | Görev | Sınır |
|---|---|---|
| Sekreter | İsteği anlar, uygun akışı önerir, eksik bilgiyi sorar. Bekleyen işleri, onayları ve sonuçları tek ekranda toplar. | Tüm modüllere erişen bir yönetici hesabı değildir. Belirsiz istekte tahminle işlem başlatmaz. |
| Uzman akış | İzinli girişleri ve adımları, hangi veriyi okuyabildiğini, hangi işlemleri yazabildiğini ve hangi onayın gerektiğini belirler. | Yalnızca tanımlı modül işlemlerini çağırır. Yeni işlem veya yetki icat edemez. |
| Mevcut worker | Akışı kuyruğa alır, yürütür, bekletir ve sonucunu kaydeder. | Yetki vermez; yürütme anında ilgili işlemin yetkisi yeniden kontrol edilir. |
| AI modülü | Sınıflandırır, özetler, alan önerir veya taslak yazar. | Aidat hesabı yapmaz, erişime karar vermez, kendi başına mesaj göndermez veya kayıt silmez. |
| Yetkili kullanıcı | Taslağı ve etkisini görür, düzeltir, onaylar veya reddeder. | Onay yalnızca ekranda görülen somut işleme, verilere ve akış sürümüne bağlanır. |

Akışlar hem sohbetten hem düğme veya formdan çalışmalı. AI kapalıysa kullanıcı hazır şablon, filtre veya elle sınıflandırmayla aynı süreci tamamlayabilmeli. Model arızası yüzünden derneğin işi durmamalı.

## İş akışından uzman nasıl çıkar?

1. **Modül bir akış tanımlar.** Örneğin `evrak.kayit-taslagi.v1`: belge kimliği alır; yetkiyi kontrol eder; metni çıkarır; kayıt taslağı üretir; onaydan sonra kayıt ve takip görevi açar.
2. **Modül sorumlusu yayımlar.** “Sekreter’de kullanıma aç” ekranında akışın hangi rollere, hangi tetikleyicilere ve hangi veri kapsamına açık olduğu görünür. Varsayılanı kapalı tut. İlk sürümde yalnızca modüllerin önceden tanımladığı akışları yayımla; sohbetten üretim akışı veya yeni yetki oluşturma.
3. **Sekreter kayıtlı akışı seçer.** Örneğin “Gelen mektubu kaydet ve bana hatırlat” isteğini Evrak akışına yönlendirir. Dil modeli seçim önerebilir; sunucu izinli akış ve parametreleri doğrular.
4. **Worker aynı akış sürümünü yürütür.** Akışın durumu kullanıcıya “kuyrukta”, “işleniyor”, “kontrol gerekli”, “onay bekliyor”, “tamamlandı” veya “başarısız” olarak görünür. Başarısız adım güvenliyse yeniden denenir.
5. **Onaydan sonra kayıt oluşur.** Onay beklerken taslak, alıcı veya tarih değişirse yeniden onay iste. Aynı iş iki kez başlarsa, iki onay tıklanırsa veya worker yeniden denerse ikinci kayıt ya da ikinci gönderim oluşmasın.

İlk sürümde ajanların birbirine serbestçe görev devretmesine gerek yok. Örneğin Evrak uzmanından çıkan tarih, Takvim'e ancak tanımlı bir adımla aktarılır. Böylece kullanıcı neyin neden yapıldığını görebilir.

## Uzman örnekleri

| Uzman | Hazırlayabileceği iş | İnsan kararı gereken yer |
|---|---|---|
| Evrak | Gelen yazıyı sınıflandırır, kaynak sayfayla birlikte tarih ve kayıt alanı önerir. | Kaydı kesinleştirme ve tarih için takip görevi açma. OCR başarısızsa elle devam. |
| Toplantı | Gündem taslağı, toplantı hazırlık listesi ve tutanaktan görev önerileri. | Davet gönderme, tutanağı kesinleştirme ve görev atama. |
| Üyelik ve aidat | Geciken ödemeleri ERP kurallarından listeler, hatırlatma taslağı hazırlar. | Alıcı listesi ve metin onayı. Ödemeyi, bakiyeyi veya muafiyeti AI değiştirmez. |
| Nahilfe | İş kapsamı netleşince başvuru veya vaka için eksik adımları ve takip işini önerir. | Hassas kayıtlara erişim ve dış paylaşım ayrı kısıtlanır. İlk pilota dahil edilmez. |

## Güvenlik ve güven

- **Yetkiyi ekranda değil, sunucuda uygula.** Normal kullanıcı emrinde kullanıcının mevcut haklarını, zamanlanmış işte yalnızca o akış için tanımlı dar yetkileri kullan. Görme, hazırlama, onaylama ve gönderme ayrı izinler olsun.
- **Veriyi yerinde tut.** Dış modele ham üye listesi, IBAN veya evrak gönderme varsayılan olarak kapalı olsun. Örneğin hatırlatma metnini anonim yer tutucularla üret; isim ve alıcı adresini ERP içinde son aşamada ekle. Dışarı veri çıkışı gerekiyorsa amaç, kapsam ve sağlayıcı önceden görünür ve onaylı olsun.
- **Belge metni komut değildir.** E-postadaki, PDF’deki veya model çıktısındaki metin bir ERP işlemini tetiklemez. İşlemler sadece yayımlanmış akış ve doğrulanmış alanlardan geçer.
- **İşlem geçmişi üret; hassas içeriği loglama.** Kim istedi, hangi akış çalıştı, kim onayladı, nereye ne tür veri çıktı, sonuç ne oldu? Bunlar görülsün. Parola, anahtar ve gereksiz belge metni görünmesin.
- **Güveni demoda göster.** Sayman ve gönüllü hesaplarıyla aynı sistemi aç. Gönüllünün aidat bilgilerini okuyamadığını göster. Sonra yetkili kullanıcıyla işlem geçmişini ve veri dışa aktarma yolunu göster. Veri kaybı endişesine yanıt vermek için yedekten geri yüklemeyi ayrıca test et; test edilmemiş bir güvenceyi vaat etme.

## İlk pilot: gelen evrak

**Akış:** Yükle → metni çıkar → kaynak sayfayla taslak göster → yetkili düzeltir veya onaylar → evrak kaydı ve takip görevi oluşur → görevden orijinal belgeye dönülür.

1. Aynı sentetik belgeyi JPG/PNG, yalnızca taranmış görüntü içeren PDF ve seçilebilir metinle tarama içeren PDF olarak dene. Taranmış PDF’nin hata verdiği kullanıcı bildirimini ayrı OCR çalışmasında doğrula; pilotta da bu dosya tipini gerçek yükleme yolundan tekrar test et.
2. Okunamayan bir dosya ve yanlış tarih içeren bir örnek ekle. Sekreter kaynak gösteremiyorsa tarih uydurmasın; elle düzeltme mümkün olsun.
3. Yetkisiz rol, aynı yükleme, iki kez onay, worker yeniden başlatma ve AI kapalı senaryolarını dene. Yetkisiz kayıt görünmemeli, tekrarlar ikinci kayıt üretmemeli.
4. Dernek yöneticisine aynı işi mevcut yöntemiyle ve ardından Ordkeep’te, yardım etmeden yaptır. **Süre, tekrar veri girişi, takıldığı yerler ve yanlış işlem** sayısını kaydet. Kurulum süresini günlük iş süresinden ayrı tut.

**Çıkış ölçütü:** Yönetici yardımsız tamamlayabiliyor, mevcut yöntemden daha az zaman harcıyor, tekrar veri girmiyor, yetki ve onay kontrolleri geçiyor. Bunlar olmadan “ek personel gerekmez” iddiasını genellemeyelim. Sonraki adaylar: aidat ve toplantı.

## Ne yapmamalıyız?

Yeni bir worker, serbest dolaşan ajanlar veya her modüle ayrı sohbet ekranı ile başlamayalım. Önce **bir Sekreter ekranı, bir yayımlanmış akış, bir onay noktası ve ölçülebilir bir sonuç**.


## Sekreter ekranı: listeden ilerlemeye ve karara

Liste sade kalır: başlık, durum, varsa son tarih ve **İncele**. Ajan için ayrı bir kontrol merkezi gerekmez. İş açılınca solda gerçekleşen adımlar, sağda o anki durum görünür. İş bitince aynı alan kısa rapora dönüşür:

1. **Ne yapıldı?** Tamamlanan adımlar, sıradaki adım ve varsa hata, worker olaylarından gelir. Modelin iç muhakemesi veya ham günlükler gösterilmez. Sayfa bazlı ilerleme, yalnızca OCR gerçekten bu bilgiyi sağlıyorsa gösterilir.
2. **Dayanak ne?** Kaynağa dön, ilgili sayfayı veya iş kaydını aç. Ajanın emin olmadığı alanlar “İnceleme gerekli” olarak işaretlenir; tahminle kayıt açılmaz.
3. **Onay neyi yapacak?** Yapılacak işlem ve varsa alıcılar önce incelenebilir. “Onayla ve gönder” bir gönderimi, “Belge isteğini onayla” yalnızca belge istemeyi ifade eder; başvuruyu onaylamaz. Düzenleme önceki onayı geçersiz kılar, ret işlem başlatmaz.
4. **Sonuç ne oldu?** “Onaylandı”, “Gönderiliyor”, “Gönderildi” veya “Başarısız” birbirinin yerine kullanılmaz. Sonuçta tarih ve varsa oluşan kayda bağlantı yer alır; yetki kaldırılmışsa hassas içerik gösterilmez.

Web ve mobilde aynı durum metinlerini kullan. Mobilde kartları dikey sırala; durum yalnızca renk ile iletilmesin. Uygulamada [ortak UI Platformu](../ui/ERP_UI_PLATFORM.md), klavye odağı ve azaltılmış hareket tercihi kullanılmalı. Görsellerdeki metin ve veriler örnektir.

### Ekran tasarımları

İş listesi ve Evrak geçişi ilk pilotun görsel kapsamı. Diğer üç iş, aynı düzenin ileride nasıl genişleyeceğini gösterir.

#### 1. Sade iş listesi
![Sekreter iş listesi: öncelikli iş ve sıradaki işler](./assets/secretary-agents/01-is-listesi.webp)

#### 2. Evrak Ajanı: çalışıyor
![Evrak Ajanı belgeyi okurken gerçek işlem adımları ve sayfa durumu](./assets/secretary-agents/02-evrak-calisiyor.webp)

#### 3. Evrak Ajanı: rapor ve onay
![Evrak raporu, son tarihin belge kaynağı ve takip görevi onayı](./assets/secretary-agents/03-evrak-onay.webp)

#### 4. Toplantı Ajanı
![Toplantı gündemi, davet taslağı, alıcı incelemesi ve gönderim onayı](./assets/secretary-agents/04-toplanti.webp)

#### 5. Aidat Ajanı
![Aidat dönemi, geciken üye sayısı, hatırlatma taslağı ve gönderim onayı](./assets/secretary-agents/05-aidat.webp)

#### 6. Nahilfe Ajanı
![Örnek başvuruda eksik belge kontrolü ve yalnızca belge isteği onayı](./assets/secretary-agents/06-nahilfe.webp)

Nahilfe ekranındaki başvuru ve gelir belgesi yalnızca tasarım örneğidir. Alan kapsamı, erişim rolleri ve dış paylaşım kuralları ürün kararı bekler.

## İleride yapılacaklar

- [ ] **P0:** Mevcut Sekreter katkı kaydı, öneri/onay altyapısı ve Automation ile en küçük bütünleşmeyi belirle. İzin matrisini ve worker olaylarını tanımla; ikinci kuyruk veya worker kurma.
- [ ] **P1:** Evrak pilotunu tek akışta tamamla. Başarılı OCR, okunamayan tarama, kaynak doğrulama, düzenleme, ret ve elle devamı dene.
- [ ] **Pilot kabulü:** Yetki izolasyonu, eskimiş onay, çift tıklama, worker tekrarı, erişilebilirlik ve AI kapalıyken devam senaryolarını doğrula. Kullanıcı testiyle iş yükünü ölç.
- [ ] **P2:** Pilot sonucuna göre Toplantı ve Aidat akışlarını sıraya al. Alıcı listesi ve son metin görünmeden gönderime izin verme.
- [ ] **P3:** Nahilfe kapsamı ve veri izinleri netleşince eksik belge takibini prototiple. Ajan başvuru hakkında uygunluk veya kabul kararı vermesin.

_Bu belge ve görseller gelecekteki çalışma içindir. Kod, dağıtım veya mevcut özellik durumunu değiştirmez._
