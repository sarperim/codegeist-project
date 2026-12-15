# OtoPazar (2. El Araç Alım-Satım Platformu) — Mimari & İş Analizi Kararları

## SEC-001: Kullanıcı Oturumları Sadece HttpOnly Cookie ile Tutulur
OtoPazar web ve mobil web uygulamalarında satıcı/alıcı giriş oturumları (JWT) XSS saldırılarını önlemek için yalnızca HttpOnly, Secure ve SameSite=Strict cookie içinde saklanır.
- Do: Giriş sonrası token'ı backend üzerinden HttpOnly + Secure cookie olarak yaz
- Do: Refresh token'ı her yenilemede rotate et (en fazla 7 gün ömür)
- Never store JWT or session tokens in `localStorage` or `sessionStorage`
- Never expose raw auth tokens to client-side JavaScript
Tags: auth, login, giriş, oturum, jwt, token, cookie, güvenlik, security

## SEC-002: Araç İlan Fotoğraflarında Plaka ve Ruhsat Bilgisi Maskelenir
KVKK ve gizlilik politikası gereği, yüklenen 2. el araç fotoğraflarındaki plaka numaraları, ruhsat seri numaraları ve satıcı TC kimlik bilgileri herkese açık ilan sayfasında ve uygulama loglarında ham olarak gösterilemez.
- Do: Fotoğraf yükleme pipeline'ında otomatik plaka bulanıklaştırma (plate blur) çalıştır
- Do: Şasi numarasının (VIN) son 6 hanesini herkese açık API'de maskele
- Never `log credit card` payloads, `raw vin`, `plaintext tc`, or unmasked license plates in public API responses
Tags: ilan, fotoğraf, plaka, ruhsat, vin, şasi, kvkk, gizlilik, security, listing

## ADR-003: Araç Arama ve Filtreleme için Redis + Elasticsearch Kullanılır
Marka, model, yıl, kilometre ve fiyat aralığına göre saniyede binlerce ilan sorgusu geldiği için arama ve hız sınırlaması (rate limiting) dağıtık Redis sliding window ve Elasticsearch üzerinden yapılmalıdır.
- Do: İlan arama sorgularını Elasticsearch indeksinden, API rate limit'i paylaşımlı Redis üzerinden yönet
- Do: Limit aşıldığında HTTP 429 ve `Retry-After` başlığı dön
- Never use an `in-memory` rate limiter or run unindexed `LIKE %...%` queries directly on primary PostgreSQL
Tags: arama, filtre, ilan, araç, redis, elasticsearch, rate limit, performans, backend

## ADR-004: Kapora ve Güvenli Ödeme İşlemleri Kuruş (Integer) ve Idempotency Key ile Yapılır
Alıcının aracı rezerve etmek için yatırdığı kapora ve emanet (escrow) ödemelerinde yuvarlama hatası ve çift çekimi önlemek için tüm tutarlar tam sayı kuruş olarak saklanır ve PostgreSQL transaction + Idempotency-Key zorunludur.
- Do: Tüm araç fiyatlarını ve kapora tutarlarını kuruş cinsinden integer olarak tut (ör. 850.000 TL → `85000000`)
- Do: Her ödeme isteğinde benzersiz `Idempotency-Key` başlığı zorunlu tut
- Never use `float for money` or `javascript number for price` calculations
- Never process kapora or escrow payments `without idempotency`
Tags: ödeme, kapora, fiyat, escrow, payment, postgres, idempotency, billing

## BR-005: Yetkili Galeri (Enterprise) Hesapları İlan ve Arama Limitlerinden Muaftır
İş Analizi Kuralı (BA-2026): Bireysel satıcılar ayda en fazla 3 aktif 2. el araç ilanı açabilir; ancak kurumsal Yetkili Galeri (Enterprise) hesaplarına ilan adedi veya toplu güncelleme API hız limiti uygulanmaz.
- Must check `account.tier === "ENTERPRISE"` (Yetkili Galeri) before enforcing monthly listing or API caps
- Always log galeri toplu ilan yüklemelerini engellemeden analitiğe kaydet
- Never `cap all users` or `limit enterprise` gallery accounts with individual 3-listing limits
Tags: galeri, kurumsal, enterprise, ilan, limit, satıcı, business, b2b, listing

## BR-006: 100.000 TL Üzeri Araçlarda Ekspertiz Raporu ve Tramer Sorgusu Zorunludur
Güvenli 2. el ticareti için satış fiyatı 100.000 TL üzerindeki tüm araç ilanlarının yayına alınabilmesi için doğrulanmış ekspertiz raporu veya Tramer hasar kaydı özeti eklenmiş olmalıdır.
- Do: İlan yayınlama servisinde fiyat > 100.000 TL ise `inspectionReportId` alanını zorunlu doğrula
- Do: Ekspertizsiz ilanları `DRAFT_PENDING_INSPECTION` durumunda beklet
- Never publish high-value vehicle listings `without inspection` or bypass Tramer verification
Tags: ekspertiz, tramer, hasar, ilan, yayınlama, araç, doğrulama, business

## API-007: İlan ve Ekspertiz Endpoint'leri /api/v2/ Altında RFC 7807 JSON Döner
Mobil uygulama ve web istemcilerinin tutarlı hata yönetimi için tüm yeni araç ilanı, favori ve ekspertiz servisleri `/api/v2/` altında açılmalı ve standart RFC 7807 JSON hata formatı dönmelidir.
- Do: Tüm yeni rotaları `/api/v2/listings`, `/api/v2/inspections` altında tanımla
- Do: Hataları `application/problem+json` (`type`, `title`, `status`, `detail`) formatında dön
- Never expose new routes under `/api/v1/` or return `plain text error` responses
Tags: api, rest, endpoint, ilan, listings, inspections, json, contract

## ADR-001: Kullanıcı Oturumlarını Tarayıcı localStorage İçinde Tut (Superseded)
Status: Superseded
OtoPazar v1 sürümünde giriş token'ları tarayıcı localStorage içinde saklanıyordu. Güvenlik denetimi sonrası SEC-001 ile iptal edilmiştir.
- Never follow this legacy decision; always follow SEC-001 instead.
Tags: auth, login, jwt, token, localstorage
