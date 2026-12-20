**Türkçe** · [English](README.en.md) · Oyuncu tanıtımı: [ABOUT.tr.md](ABOUT.tr.md) · [ABOUT.en.md](ABOUT.en.md)

# Tank Arenası

Yukarıdan bakışlı, hızlı tank savaşı. Mermiler çelik duvarlardan seker, tuğlalar ve sandıklar kırılır, çalılar seni saklar. Botlara karşı tek başına, arkadaşlarınla aynı takımda ya da 8 kişilik çevrimiçi odalarda oyna.

## Öne çıkanlar

- **4 tank sınıfı:** Çevik (en hızlı, hız patlaması), Savaşçı (dengeli, beş mermilik yaylım), Kale (ağır zırh, alan hasarı, kalkan), Sekmeci (üç kez seken ve her sekmede güçlenen mermi, mayın).
- **7 güçlendirici:** onarım, hız, seri ateş, üçlü atış, ekstra sekme, kalkan, ağır mermi.
- **Yaşayan arena:** seken çelik duvarlar, kırılan tuğla ve sandıklar (sandıktan güçlendirici çıkabilir), tankların geçemediği ama mermilerin üstünden uçtuğu su, içindekini gizleyen çalılar. Karşılaşan iki mermi birbirini yok eder.
- **4 harita:** Döküm Fabrikası, Kızıl Kanyon, Liman, Yansıma Salonu. Hepsi iki takım için aynalı ve eşit.
- **4 kip:** Herkes tek, Takım savaşı, Bölge kontrolü ve gittikçe zorlaşan bot dalgalarına karşı Dalga savunması (tek başına ya da birlikte).
- **Yapay zekâ botları:** üç zorluk seviyesi. Yol bulur, önden nişan alır, mermiden kaçar, duvar deler; zor botlar duvardan sektirme atışı yapar. Çevrimiçi odalarda boş yerleri doldurur.
- **Çevrimiçi:** en çok 8 oyuncu, oda kodu ve davet bağlantısı, maç sürerken katılma. Oda sahibi ayrılırsa maç kesilmeden sıradaki oyuncuda devam eder.
- **Denetimler:** klavye + fare, oyun kolu ve dokunmatik çift çubuk.
- **Skor tabloları ve 12 başarım**, girişliyken buluta kaydedilen istatistikler.
- **Erişilebilirlik:** ekran sarsıntısı ayarı, "hareketi azalt" seçeneği (sistem ayarına uyar), nişan çizgisi, Türkçe ve İngilizce.

## Denetimler

| | Klavye + fare | Oyun kolu | Dokunmatik |
|---|---|---|---|
| Sür | WASD / ok tuşları | Sol çubuk | Ekranın sol yarısı |
| Nişan | Fare (faresiz: Q / E) | Sağ çubuk | Ekranın sağ yarısı |
| Ateş | Sol tık / Boşluk | Sağ tetik | Sağ çubuğu sonuna it |
| Yetenek | Sağ tık / Shift / F | Sol tetik / A | Yetenek düğmesi |
| Skor tablosu | Tab | Select | |
| Duraklat | Esc / P | Start | ❚❚ düğmesi |

## Geliştiriciler için

Oyun bağımlılıksız, derlemesiz statik dosyalardır: `index.html`, `js/`, `css/`, `locales/`, `assets/`. game.cayadev.com'da SDK sitenin kendisinden gelir (`/sdk/v1/cayagame.js`).

**Yerelde çalıştırma**

1. GameCaYaDev-System deposundaki `public/sdk/v1/cayagame.js` dosyasını bu deponun `sdk/v1/` klasörüne kopyala (klasör `.gitignore`'da, depoya girmez).
2. Depo kökünü herhangi bir yerel sunucuyla aç: `npx serve .` ya da `python -m http.server`.
3. Çok oyunculuyu denemek için oyunu iki sekmede aç ve ikisinde de **Çevrimiçi oyna** de: SDK aynı tarayıcının sekmeleri arasında oda kurar.

SDK yoksa oyun kendi küçük yedeğiyle (`js/offline.js`) yalnız tek oyunculu açılır.

**Testler** (Node 20+):

```
npm test
```

Haritaların simetrisi ve erişilebilirliği, simülasyon (çarpışma, sekme, kırılan duvar, kalkan, mayın, kipler, anlık görüntü), botlar, çok oyunculu katman (sahte oda sunucusuyla host devri ve geç katılma), çeviriler ve `cayagame.json` denetlenir; sayfa akışı sahte bir tarayıcıda baştan sona oynanır. `sdk/v1/cayagame.js` varsa iki sekmelik çevrimiçi deneme de çalışır. `GAMECAYADEV_PATH` ortam değişkeni GameCaYaDev-System klasörünü gösterirse `cayagame.json` sitenin kendi denetleyicisinden de geçirilir.

**Yapı**

| Dosya | İş |
|---|---|
| `js/sim.js` | Oyun dünyası: hareket, mermi, sekme, hasar, güçlendirici, kipler, anlık görüntü |
| `js/bot.js` | Botlar: A* yol bulma, hedef seçimi, kaçınma, sektirme atışı |
| `js/net.js` | Çok oyunculu: host-otoriter simülasyon, istemci tahmini ve aradeğerleme, host devri |
| `js/render.js` | Canvas çizimi, parçacıklar, ekran sarsıntısı |
| `js/audio.js` | WebAudio ile üretilen sesler |
| `js/input.js` | Klavye, fare, oyun kolu, dokunmatik |
| `js/main.js` | Menüler, oturumlar, gösterge, başarımlar, kayıt |
| `tools/make-art.py` | Kapak, simge ve varsayılan avatarı üretir |

Bütün görseller ve sesler kodla üretilir. Yazı tipi: [Geist](https://vercel.com/font) (Vercel, SIL Open Font License 1.1, `assets/fonts/OFL-Geist.txt`).

## Lisans

MIT. Ayrıntı için `LICENSE` dosyasına bak.
