# Mola Arena sunucusu

Şarj molasındaki iki Togg sürücüsünü eşleştirip düello oynatan WebSocket sunucusu.

Modlar (her modun kendi eşleşme kuyruğu var):
- `bilgi` Bilgi Düellosu: 7 soru, 12 sn. Yol, trafik ve elektrikli araç soruları.
- `kelime` Kelime Düellosu: 7 soru, 10 sn. Karışık harflerden doğru kelimeyi bul.
- `simsek` Şimşek Turu: 10 soru, 6 sn. İki türden karışık, hızlı olan kazanır.

Eski uygulama mod göndermez ve Bilgi Düellosu oynar.
Android Automotive uygulaması ayrı depoda: `mola-arena-aaos`.

- Eşleşme kuyruğu: aynı modu seçen ilk iki oyuncu eşleşir, 20 sn içinde rakip yoksa bot rakip gelir.
- Doğru cevap 100 puan + hıza göre 50'ye kadar bonus.
- Rakip ayrılırsa kalan kazanır. İlçe ve sürücü sıralaması `data.json` dosyasında tutulur.
- Adresler: `ws://HOST:PORT/ws`, `GET /health`, `GET /modes`, `GET /leaderboard`

```
npm ci
npm test      # 8 test
npm start     # PORT yoksa 8080
```

Ayarlar (ortam değişkeni): `PORT`, `QUESTIONS_PER_GAME`, `QUESTION_MS`, `REVEAL_MS`, `BOT_WAIT_MS` (0 = bot kapalı), `DATA_FILE`.

## Kendi bilgisayarını sunucu yapmak (Windows)

Bilgisayar açık olduğu sürece sunucu onun üzerinden çalışır. Dışarıdan (araçtan, telefondan) erişim için
Cloudflare'in ücretsiz, hesap gerektirmeyen geçici tüneli kullanılır.

### Bir kez kurulacaklar
1. Node.js LTS: `winget install OpenJS.NodeJS.LTS`
2. Tünel için cloudflared: `winget install --id Cloudflare.cloudflared`
3. Bu depoyu bilgisayara indir: `git clone https://github.com/alperentsvr/mola-arena`

Kurulumdan sonra yeni bir terminal aç ki `node` ve `cloudflared` komutları tanınsın.

### Her seferinde
1. `server\bilgisayar\baslat.bat` dosyasına çift tıkla (ya da terminalde çalıştır).
2. İlk çalıştırmada paketler kurulur, sonra sunucu açılır.
3. Pencerede iki adres çıkar:
   - Bu bilgisayardaki emülatör için `ws://10.0.2.2:8080/ws`
   - Dışarıdan erişim için `wss://....trycloudflare.com/ws`
4. Bu adreslerden birini uygulamanın Ayarlar ekranına yaz.
5. Kapatmak için pencerede Ctrl+C'ye bas veya pencereyi kapat.

Seçenekler: `baslat.bat -Yerel` tünel açmaz, `baslat.bat -Port 9000` başka port kullanır.

### Bilinmesi gerekenler
- Geçici tünelin adresi her başlatmada değişir. Sabit adres için Cloudflare hesabı ve bir alan adıyla
  adlandırılmış tünel gerekir.
- Bilgisayar uyursa veya kapanırsa oyun durur.
- Uzaktan başlatmak için: bilgisayarda Claude Code Remote Control oturumu açıksa telefondan
  "Mola Arena sunucusunu başlat" demek yeterli; oturum `baslat.bat` dosyasını çalıştırır.
- İstersen oturum açılışında kendiliğinden başlasın (isteğe bağlı, depo klasörünü kendi yolunla değiştir):
  `schtasks /Create /TN "Mola Arena" /SC ONLOGON /TR "\"C:\yol\mola-arena\server\bilgisayar\baslat.bat\" -Yerel"`
  Kaldırmak için: `schtasks /Delete /TN "Mola Arena" /F`

## Render'da çalıştırmak (isteğe bağlı)
Kökteki `render.yaml` sunucuyu ücretsiz planda Node web servisi olarak tanımlar (`rootDir: server`).
Ücretsiz planda servis boşta uyur, ilk bağlantıda bir dakika kadar uyanır ve sıralama yeniden başlatmada sıfırlanır.
Uygulamaya yazılacak adres: `wss://<servis-adı>.onrender.com/ws`.
