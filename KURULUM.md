# Kurulum

1. supabase.com'da yeni bir proje aç.
2. **SQL Editor**'a `schema.sql` dosyasının tamamını yapıştır ve bir kez çalıştır.
3. **Project Settings > API** sayfasından proje adresini ve **publishable** (ya da anon) anahtarını `config.js` içine yaz. Secret / service_role anahtarını asla yazma.
4. `index.html`, `config.js`, `data.js`, `app.js` ve `photos/` klasörünü statik bir barındırmaya yükle (ör. Cloudflare Pages). `schema.sql` ve bu dosyayı yüklemene gerek yok.
5. İki ayrı telefonla dene: oda aç, linki gönder, ikisi de oylasın.

Yerelde denemek için: klasörde `python3 -m http.server 8000`.

## Ölçüm

SQL Editor'da `select * from stats;` günlük olarak açılan odayı, ikinci kişinin katıldığı odayı ve sonuca ulaşan odayı gösterir.

## Yayından önce bilmen gerekenler

- **Kötüye kullanım:** Herkes sınırsız oda açabilir. Trafik artarsa oda açmaya hız sınırı ve bot koruması ekle.
- **Aynı kişi iki kez:** Biri linki iki farklı tarayıcıda açıp iki kez katılabilir.
- **Canlılık:** Bekleme ekranı sunucuyu 2,5 saniyede bir sorgular. Kullanım büyürse Realtime'a geçmeyi düşün.
- **Oda süresi:** Oylama 6 saat sonra kapanır, 7 günden eski odalar silinir; günlük sayılar `stats_arsiv` tablosunda kalır. Temizlik yeni oda açıldıkça kendiliğinden çalışır; her gece çalışsın istersen `schema.sql` sonundaki pg_cron satırını aç.
- **Hava durumu:** Open-Meteo'nun ücretsiz kullanım koşullarını gelir elde etmeden önce kontrol et.
- **KVKK:** İsim istenmiyor, ama sunucu kayıtları ve kullanıcıların yazdığı seçenekler için kısa bir aydınlatma metni ekle.
- **İsim:** Ad "Bana Fark Eder"; değiştirmek istersen `config.js` içinden yap. `index.html` başlığını da güncelle.

# Arkadaş testi (5 grup)

Gruba gönderilecek mesaj:

> Küçük bir site yaptım, "bugün ne yapsak" tartışmasını bitirsin diye. Bir kez deneyip nerede takıldığınızı yazar mısınız? [site linki]

Her grup için not al:

| Soru | Grup 1 | Grup 2 | Grup 3 | Grup 4 | Grup 5 |
|---|---|---|---|---|---|
| Linki açanların hepsi oy verdi mi? | | | | | |
| Oda açmaktan sonuca kaç dakika geçti? | | | | | |
| Nerede takıldılar? | | | | | |
| Çıkan plana gerçekten gittiler mi? | | | | | |
| Bir hafta içinde tekrar kullandılar mı? | | | | | |

Yardım etmeden izle; sorulan her soru ekranda eksik olan bir şeyi gösterir.
