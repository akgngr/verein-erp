# Hatırlatma: güvenlik test altyapısı

> Analiz, önceliklendirme ve önerilen issue ayrıştırması: [docs/security/SECURITY_TESTING_ROADMAP.md](../security/SECURITY_TESTING_ROADMAP.md).
> Bu dosya kontrol listesi aynası olarak kalır. İki bayat madde düzeltildi (PR #719 incelemesinde):
> "Trivy ile GHCR imaj taraması" — #621/PR #623 teslim etti; "canlı sunucu isteyen 3 test" — #587 ile canlı sunucu
> gereksinimi kalktı, CI'da çalışıyorlar (HTTP seviyesi ihtiyacı yol haritasındaki R1/SEC3 kapsıyor).

Durum: **ertelendi**. Ana geliştirmeler bitince kurulacak (karar: 2026-11-06).
Tetikleyici: takvim senkron eklentileri, CRM ve sekreter S1–S3 tamamlandığında veya ilk canlı müşteri öncesi — hangisi önce gelirse.

## Şimdiden açık kalan risk
- ~~`tests/security` içindeki input-validation, path-traversal ve rate-limiting testleri canlı sunucu ister; CI'da çalışmıyorlar.~~ (#587 ile çözüldü; bkz. yukarıdaki düzeltme notu)
- CI'da imaj taraması ve Semgrep yok. SAST olarak CodeQL varsayılan kurulumu çalışır. Sır taraması ve bağımlılık denetimi #110 ile eklendi.

## Yapılacaklar (öncelik sırasıyla)
- [x] **Yetki matrisi + IDOR testleri** — rol × sayfa/server action, başka kullanıcının kaydına id ile erişim (yetki kayıt defterinden otomatik üret) (#409)
- [x] Canlı sunucu isteyen 3 security testini CI'da build edilmiş uygulamaya karşı çalıştır (#587 ile canlı sunucu gereksinimi kalktı; CI'da çalışıyorlar — HTTP seviyesi ihtiyacı yol haritasında R1/SEC3)
- [x] Gitleaks (sır taraması) — `.github/workflows/security.yml` (#110)
- [ ] GitHub secret scanning + push protection (repo ayarı; sahibi açmalı)
- [x] `pnpm audit --prod --audit-level high`, haftalık (#110)
- [x] Dependabot: npm (kök + `website/`) ve GitHub Actions, haftalık, gruplu, hedef `alpha` (`.github/dependabot.yml`, #408)
- [ ] OSV-Scanner
- [x] CodeQL: GitHub varsayılan kurulumu (repo ayarı, iş akışı dosyası yok; #408). Zorunlu kontrol yapılıp yapılmayacağı sahibin kararıdır (ruleset).
- [ ] Semgrep (OWASP, Next.js kuralları)
- [ ] Trivy ile GHCR imaj taraması
- [ ] OWASP ZAP baseline + oturum açmış tarama (CSP, HSTS, çerez bayrakları dahil)
- [ ] Server action / API fuzzing (zod şemalarından)
- [ ] Marketplace modül imzasının CI'da doğrulanması
- [ ] Canlıya geçişte: testssl.sh, OWASP ASVS L2 kontrol listesi, yılda bir dış pentest
