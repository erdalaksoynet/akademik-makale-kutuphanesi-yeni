# Akademik Makale Kütüphanesi

Türkçe arayüzlü, mobil uyumlu ve kurulabilir bir PWA başlangıç projesi.

## Teknoloji
- Cloudflare Workers
- Cloudflare Static Assets
- PWA manifest ve service worker

## Geliştirme durumu
Bu ilk sürüm arayüz ve PWA kabuğunu içerir. Makale arama, kullanıcı hesabı ve kalıcı arşiv özellikleri henüz etkin değildir. Bu aşamada veritabanı bağlantısı yoktur.

## Cloudflare dağıtımı
Proje, `wrangler.jsonc` yapılandırması üzerinden `npx wrangler deploy` komutuyla dağıtılacak şekilde hazırlanmıştır.
