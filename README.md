# Akademik Makale Kütüphanesi

Türkçe arayüzlü, mobil uyumlu kişisel akademik makale arşivi ve okuma çalışma alanı.

## Güncel mimari
- Cloudflare Workers + Static Assets
- Cloudflare D1 (mevcut veritabanı: akademik-makale-kutuphanesi-db)
- Cloudflare Workers AI (AI binding)
- PWA / Service Worker
- PDF ve EPUB dosyaları D1 üzerinde 900 KB'lık BLOB parçalarıyla saklanır; harici dosya depolama hizmeti kullanılmaz.

## Modüller
- İlk kullanıcı hesabı oluşturma, oturum açma/kapatma ve parola değiştirme.
- Makale metaverisi, PDF yükleme, arşivleme, listeleme ve silme.
- Çalışma klasörleri; makale başına tek klasör ataması.
- Orijinal PDF üzerinde alan seçme, fosforlama, metin kesme ve çeviri.
- Makale metin çıkarımı, bölümleme, çeviri ve metin/sayfa açıklamaları.
- Kesmeleri arama, orijinal kırpıntıyla görüntüleme ve Word raporuna aktarma.
- PDF/EPUB kitap yükleme, okuma konumu saklama, alt çizme ve sesli okuma.

## Bilinen sınırlar
- OCR henüz yoktur; taranmış ve metin katmanı bulunmayan PDF'ler otomatik metin çıkarımına uygun değildir.
- Tam belge çeviri için kalıcı arka plan iş kuyruğu ve kaldığı yerden devam mekanizması tamamlanmış kabul edilmemelidir.
- Workers AI kapasitesi/kotası ve model yanıt kalitesi dış bağımlılıktır. Çeviriler akademik kullanım öncesi kaynak metinle karşılaştırılarak kontrol edilmelidir.
- PDF/EPUB okuyucu davranışı farklı dosya yapıları ve mobil tarayıcılarda ayrıca uçtan uca sınanmalıdır.
- D1 üzerinde depolama, sorgu ve işlem kotası sınırları geçerlidir. Otomatik ücretli yükseltme yapılmaz.

## Güvenlik
- Oturum token'ları D1'de SHA-256 özetiyle saklanır; cookie HttpOnly, Secure ve SameSite=Strict kullanır.
- Parolalar PBKDF2-SHA-256 ile türetilmiş özet olarak saklanır; ilk hesap için en az 10 karakter şartı uygulanır.
- Kullanıcıya ait kayıtlar API sorgularında user_id ile sınırlandırılır.
- Tanılama uç noktası oturum gerektirir. Sağlık kontrolü yalnızca salt okunur bağlantı kontrolüdür.
- Üretim öncesinde ayrıca parola deneme hız sınırlaması, oturum temizliği ve Cloudflare güvenlik kuralları doğrulanmalıdır.

## Veri tabanı ve migration notu
`migrations/0001_initial.sql` tarihsel ilk tasarım dosyasıdır ve R2 nesne anahtarı tabanlı eski modeli anlatır. Güncel çalışan Worker ise D1 BLOB parçaları (`file_objects`, `file_chunks`) ve çalışma sırasında oluşturulan kitaplık/okuyucu tablolarını kullanır. Bu nedenle ilk migration mevcut üretim veritabanının güncel şeması olarak kabul edilmemelidir.

**Önemli:** Üretimdeki D1 şemasını canlı olarak incelemeden yeni ALTER/DROP işlemi veya migration çalıştırmayın. Mevcut D1 korunmalıdır. Yeni kurulum için güncel şemaya göre ayrı ve doğrulanmış bir başlangıç migration paketi hazırlanmalıdır.

## Dağıtım ve doğrulama
- GitHub `main` dalına yapılan commit tek başına Cloudflare dağıtımının tamamlandığını kanıtlamaz.
- Cloudflare Pages/Workers dağıtımının başarılı olduğu, canlı sürümün commit'i içerdiği ve oturum açma, PDF/EPUB okuma, çeviri, kesme ve Word dışa aktarma işlemlerinin uçtan uca çalıştığı ayrıca doğrulanmalıdır.
