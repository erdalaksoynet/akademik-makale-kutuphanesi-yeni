# Akademik Makale Kütüphanesi

Türkçe arayüzlü, mobil uyumlu ve kurulabilir bir PWA.

## Teknoloji
- Cloudflare Workers ve Static Assets
- Cloudflare D1 (veritabanı şeması hazır; henüz canlı veritabanına bağlanmadı)
- Cloudflare R2 (henüz bucket oluşturulmadı/bağlanmadı)
- PWA manifest ve service worker

## Geliştirme durumu
Arayüz prototipi hazırdır. PDF seçimi şu anda yalnızca geçici tarayıcı oturumunda dosya adını listeler; dosya içeriği sunucuya yüklenmez ve kalıcı saklanmaz. Üyelik, oturum açma, OCR ve gerçek çeviri servisi henüz etkin değildir.

## Veritabanı şeması
İlk D1 şeması `migrations/0001_initial.sql` dosyasındadır. Şema şu kayıtları kapsar:
- Kullanıcılar ve oturumlar
- Hiyerarşik çalışma klasörleri
- Makale metaverisi ve orijinal/çeviri R2 nesne anahtarları
- Bir makaleyi birden fazla klasöre bağlayan ilişki tablosu
- PDF çıkarımı, OCR ve çeviri işlem kuyruğu
- Makale notları

Şemanın GitHub'a eklenmiş olması canlı D1 veritabanının oluşturulduğu anlamına gelmez. Dağıtım öncesinde Cloudflare'da D1 veritabanı oluşturulmalı, migration uygulanmalı ve Worker'a D1 binding eklenmelidir. PDF dosyaları için ayrıca R2 bucket ve erişim kontrolü gerekir.

## Güvenlik ilkeleri
- Her makale, klasör, not ve işlem kullanıcı kimliğiyle ilişkilendirilir.
- Dosya içeriği herkese açık URL ile sunulmamalıdır.
- API işlemleri oturum doğrulaması ve kullanıcı sahipliği kontrolü yapmadan veri döndürmemelidir.
- Orijinal PDF hiçbir zaman çeviri çıktısının üzerine yazılmamalıdır.

## Cloudflare dağıtımı
Proje, `wrangler.jsonc` üzerinden Worker + Static Assets olarak dağıtılacak şekilde hazırlanmıştır. D1 ve R2 kaynakları oluşturulup binding'ler eklenmeden kalıcı dosya arşivi çalışmaz.
