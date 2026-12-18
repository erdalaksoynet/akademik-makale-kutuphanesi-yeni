# Arayüz Tasarım Kuralları

Bu depo ve sonraki arayüz geliştirmeleri için bağlayıcı tasarım standardı:

1. **Açık veri giriş kutusu yok.** Arama alanları istisnadır ve beyaz/açık kalabilir. Diğer tüm metin, sayı, tarih, seçim ve çok satırlı kayıt alanları hafif gri-yeşil dolgulu, belirgin kenarlıklı ve yeterli kontrastlı olmalıdır. Focus durumu yalnızca hafifçe vurgulanmalıdır.
2. **Butonlar kompakt olmalıdır.** Gereksiz genişlik/yükseklik, büyük yazı ve aşırı padding kullanılmaz. Mobilde tek satırda okunabilir, eylemin gerektirdiği kadar yer kaplar.
3. **Butonlarda bağlama uygun ikon bulunmalıdır.** Kaydetme, silme, ekleme, gezinme ve dışa aktarma gibi eylemlerde anlaşılır, sade SVG ikonları kullanılır. İkon metnin yerini almamalı; erişilebilir ad korunmalıdır.
4. **Başlık alanları ölçülü olmalıdır.** Sayfa başlığı, açıklama ve üst kart ekranın büyük bölümünü kaplamamalıdır. Ana işlemler ilk ekranda mümkün olduğunca görünür kalmalıdır.
5. **Mobil öncelikli ve tutarlı tasarım.** Kart aralıkları, başlık hiyerarşisi, form ızgaraları ve buton boyutları sayfalar arasında tutarlı olmalıdır.
6. **Mevcut işlev korunur.** Görsel düzenlemelerde API, veri modeli, kayıtlar ve kullanıcı akışları gerekmedikçe değiştirilmez.
7. **Arama alanı istisnası yalnızca arama içindir.** Kayıt formları, filtre/select kontrolleri veya tarih alanları bu istisnaya dahil değildir.

Bu kurallar, kullanıcı açıkça farklı bir tasarım istemedikçe tüm sayfalarda uygulanır.
