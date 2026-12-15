# Akademik Makale Kütüphanesi

Türkçe arayüzlü, mobil uyumlu kişisel akademik makale arşivi.

## Altyapı
- Cloudflare Workers + Static Assets
- Cloudflare D1
- Cloudflare Workers AI (AI binding)
- PWA
- Harici dosya depolama hizmeti kullanılmaz. PDF'ler D1 içinde 900 KB'lık BLOB parçaları olarak saklanır.

## Uygulama durumu
- D1 tabanlı kullanıcı hesabı ve oturum API'si eklendi.
- İlk kullanıcı hesabı kayıt olabilir; sonraki hesap oluşturma istekleri kapalıdır.
- Kişisel klasör oluşturma/listeleme/silme API'si eklendi.
- PDF yükleme, D1'e parçalı kaydetme, indirme ve silme API'si eklendi.
- Makale listesi ve Workers AI metin çeviri uç noktası eklendi.
- Arayüz, giriş ve kalıcı PDF arşivi API'lerine bağlandı.
- OCR, PDF metninin otomatik çıkarılması, tam belge çeviri kuyruğu, yan yana okuma, DOCX/PDF çeviri çıktısı ve gelişmiş not/etiket yönetimi henüz tamamlanmamıştır.

## Sınırlar
- Uygulama tek kişilik kullanım için ilk hesabı açar.
- Uygulama başına PDF yükleme üst sınırı 25 MB'dır. D1'in hesap ve veritabanı ücretsiz kota sınırları ayrıca geçerlidir.
- Dosyalar D1'de tutulduğu için büyük arşivlerde ücretsiz depolama kotası hızla dolabilir. Kota aşımında yükleme durdurulmalıdır; otomatik ücretli yükseltme yapılmaz.
- OCR ve PDF ayrıştırma olmadan yüklenen PDF'ler henüz otomatik olarak çevrilmez.
- Workers AI çeviri API'si metin parçaları içindir; tam makale çeviri akışı henüz tamamlanmamıştır.

## Güvenlik
- Oturum token'ları veritabanında SHA-256 özetiyle tutulur.
- Parolalar PBKDF2-SHA-256 ile türetilmiş özet olarak saklanır.
- PDF indirme ve API erişimi oturum gerektirir.
- Orijinal PDF, çeviri dosyasından ayrı tutulacak şekilde modellenmiştir.

## Dağıtım
wrangler.jsonc içinde D1 binding adı DB, AI binding adı AI olarak tanımlıdır. Cloudflare Dashboard'da da aynı binding adları kullanılmalıdır.
