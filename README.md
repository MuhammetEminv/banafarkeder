# Bana Fark Eder

Grup için "bugün ne yapsak / ne yesek?" kararını verdiren küçük web sitesi. Linki gruba gönderirsin, herkes kendi telefonunda kaydırır, puan tablosu kararı verir.

Derleme gerektirmez: düz HTML, CSS ve JavaScript. Oda özelliği için Supabase (ücretsiz katman yeterli) kullanır.

## Dosyalar

| Dosya | Ne işe yarar |
|---|---|
| `index.html` | Sayfa ve stiller |
| `app.js` | Tüm uygulama mantığı |
| `data.js` | Şehirler, planlar ve yemekler; buraya yeni seçenek ekleyebilirsin |
| `config.js` | Supabase adresin ve publishable anahtarın |
| `schema.sql` | Supabase'e bir kez yapıştırılan veritabanı kurulumu |
| `photos/` | İsteğe bağlı kart fotoğrafları (liste `photos/FOTOGRAFLAR.md` içinde) |
| `KURULUM.md` | Kısa kurulum notu (ayrıntı PDF'te) |

## Hızlı başlangıç

1. Supabase projesi aç, `schema.sql` dosyasını SQL Editor'da çalıştır.
2. Proje adresini ve **publishable** anahtarı `config.js` içine yaz.
3. Depoyu Cloudflare Pages, Netlify ya da GitHub Pages ile yayınla.

`config.js` boşken site yine açılır, ama oda kurma kapalı olur ve yalnızca "tek telefonda oyna" çalışır.

Yerelde denemek için: `python3 -m http.server 8000`, sonra http://localhost:8000

## Güvenlik

- `config.js` içine **secret** ya da **service_role** anahtarını asla yazma. Yalnızca publishable (anon) anahtar buraya girer.
- Tablolara istemciden doğrudan erişim kapalıdır; yalnızca `schema.sql` içindeki fonksiyonlar çağrılabilir. Kazananı sunucu hesaplar.

## Üçüncü taraf

- Hava durumu: [Open-Meteo](https://open-meteo.com) (ücretsiz katman ticari olmayan kullanım içindir; gelir elde etmeden önce koşullarını kontrol et).
- Yazı tipleri: Google Fonts (Bricolage Grotesque, Figtree).
