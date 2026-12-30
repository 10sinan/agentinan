<div align="center">

# Agentinan

### Claude Code oturumlarınız, bir güneş sistemi.

![Linux](https://img.shields.io/badge/Linux-Fedora_44-4a86cf?style=flat-square&logo=linux&logoColor=white) ![Lisans](https://img.shields.io/badge/lisans-MIT-5ee6b5?style=flat-square) [![İndir](https://img.shields.io/github/v/release/10sinan/agentinan?style=flat-square&label=indir&color=ff8a5c)](https://github.com/10sinan/agentinan/releases/latest)

<img src="docs/screenshots/demo.gif" width="960" alt="Haritada bir oturum kırmızıya döner, yıldıza tıklanınca terminali açılır, onay verilince oturum çalışmaya devam eder">

Ortadaki güneş sizsiniz, her oturum bir gezegen.<br>**Turuncu** çalışıyor, **kırmızı** sizi bekliyor, **mavi** boşta.

<br>
## Kodunuz da bir galaksi

<img src="docs/screenshots/galaxy.gif" width="960" alt="Harita, deponun dallarının main çevresinde döndüğü bir galaksiye dönüşür; bir dal seçilir">

Bir gezegeni seçip <kbd>G</kbd> tuşuna basın: ortada ana dal, çevresinde diğerleri.

<table>
<tr>
<td width="50%" align="center"><img src="docs/screenshots/git.png" alt="Git sekmesi: değişiklikler ve bütün dalların geçmişi"><br><b>Git</b><br><sub>Fark, commit, push / pull ve bütün dalların geçmişi.</sub></td>
<td width="50%" align="center"><img src="docs/screenshots/split.png" alt="Solda harita, sağda bir oturumun terminali"><br><b>Ekranı bölün</b><br><sub>Terminal; haritanın, Git’in ya da Sezon’un yanında.</sub></td>
</tr>
</table>

## Çalıştıkça seviye atlayın

<img src="docs/screenshots/sezon.gif" width="960" alt="Sezon sekmesinde seviye atlama: ekrana bir ışık dalgası yayılır ve yeni seviye görünür">

Görev +10, commit +25, push +40. Unvanınız değişir, rozetler kalır, her pazartesi yeni sezon başlar.

## Bir yıldız, üç an

<table>
<tr>
<td width="33%" align="center"><img src="docs/screenshots/star-busy.gif" alt="Yıldızın çevresindeki mavi noktalar sırayla turuncuya döner"><br><b>Çalışıyor</b><br><sub>Her nokta bir oturum.</sub></td>
<td width="33%" align="center"><img src="docs/screenshots/star-waiting.gif" alt="Bir nokta kırmızıya döner ve bir kez atar"><br><b>Sizi bekliyor</b><br><sub>Tıklayın, o oturum açılır.</sub></td>
<td width="33%" align="center"><img src="docs/screenshots/star-level.gif" alt="Yıldız kendi çevresinde bir tur döner"><br><b>Seviye atladınız</b><br><sub>Bir tur döner.</sub></td>
</tr>
</table>

Sol üstte durur, hangi sekmede olursanız olun.

## Hepsiyle tek ekrandan konuşun

<img src="docs/screenshots/chat.gif" width="960" alt="Tinan oturumları özetler, istenen görevi önerir ve Gönder'e basılınca oturumun sırasına bırakır">

Solda ana agent **Tinan** kimin ne yaptığını anlatır ve görev önerir; siz onaylamadan hiçbir şey gitmez.<br>Sağda bütün oturumlar: hepsine aynı soruyu sorun ya da tek tek cevap verin.



## Kendinize göre ayarlayın

<table>
<tr>
<td width="50%" align="center"><img src="docs/screenshots/theme-agentinan.png" alt="Agentinan teması"><br><sub>Agentinan</sub></td>
<td width="50%" align="center"><img src="docs/screenshots/theme-rose-pine.png" alt="Rosé Pine teması"><br><sub>Rosé Pine</sub></td>
</tr>
<tr>
<td width="50%" align="center"><img src="docs/screenshots/theme-gruvbox.png" alt="Gruvbox teması"><br><sub>Gruvbox</sub></td>
<td width="50%" align="center"><img src="docs/screenshots/theme-solarized.png" alt="Solarized Dark teması"><br><sub>Solarized Dark</sub></td>
</tr>
</table>

12 tema, yazı boyutu, bildirimler ve proje klasörlerine göre profiller.

</div>

## Kurulum

Gerekenler: Linux ve kurulu, giriş yapılmış [Claude Code](https://code.claude.com). Yalnızca Fedora 44, GNOME ve Wayland üzerinde test edildi; diğer dağıtımlarda çalışması beklenir. macOS ve Windows desteklenmez.

[Sürümler](https://github.com/10sinan/agentinan/releases) sayfasından indirin:

```sh
# AppImage: her dağıtımda
chmod +x Agentinan-*-x86_64.AppImage
./Agentinan-*-x86_64.AppImage

# RPM: Fedora / RHEL / openSUSE (sonra uygulamalar menüsünde "Agentinan")
sudo dnf install ./agentinan-*.x86_64.rpm
```

> **Agentinan ağa kendisi bağlanmaz.** `~/.claude` altındaki dosyaları okur; Git'te push / pull gibi ağ kullanan işleri siz başlatırsınız.

Bütün özellikler: [kullanım kılavuzu](docs/KULLANIM.md).

<details>
<summary><b>Bilmekte fayda var</b></summary>

- **Bildirim:** bir oturum sizi beklediğinde ya da işini bitirdiğinde.
- **Bitince sırası:** çalışan oturuma sıradaki komutu bırakın, iş bitince kendisi gönderilir.
- **Uyuyan oturumlar:** bilgisayar kapansa da kaybolmaz, terminalini açınca kaldığı yerden uyanır.
- **Yalnızca izlenenler:** VS Code'da ya da başka bir terminalde açtığınız oturumlar görünür, ama komut vermek için oturumu Agentinan'dan başlatmanız gerekir.
- **Kullanım limitleri:** Pro / Max planının 5 saatlik ve haftalık limiti üst çubukta.
- **Zorlanma uyarısı:** bir oturumun başlattığı işlem bilgisayarı yorarsa.

</details>

<details>
<summary><b>Veri ve güvenlik</b></summary>

Agentinan `~/.claude` altındaki dosyaları okur ve ağa kendisi bağlanmaz. Bir şeyi değiştirdiği yerler yalnızca sizin kullandığınız özelliklerdir: yeni oturum, Git işlemleri (push / pull ağa bağlanır), ad değiştirme, silme (çöp kutusuna, onayla) ve kullanım limitleri (`~/.claude/settings.json`'a yedek alarak). Ayrıntılar: [teknik ayrıntılar](docs/TEKNIK.md) ve [SECURITY.md](SECURITY.md).

</details>

<details>
<summary><b>Geliştirme</b></summary>

Node.js 20 veya üstü gerekir.

```sh
npm install
npm start                     # uygulamayı aç
npm test                      # testler
npm run test:ui               # arayüz duman testi (ekran gerekir)
npm run dist                  # dist/ altında AppImage ve RPM
node scripts/screenshots.js   # ekran görüntüleri (örnek verilerle)
node scripts/film.js          # bu sayfadaki GIF'ler (örnek verilerle; Node 22 ve ffmpeg gerekir)
node scripts/measure.js       # sekme ve pencere durumu başına CPU/bellek tablosu (örnek verilerle)
node scripts/measure.js --long 60   # bellek zamanla büyüyor mu: Harita ve Sohbet, dakikada bir, 60 dk
```

Dosya haritası ve okunan / yazılan dosyalar: [teknik ayrıntılar](docs/TEKNIK.md).

</details>

Bir sorun mu buldunuz? [Bildirin](https://github.com/10sinan/agentinan/issues). · [Orbiterm](https://github.com/atalaykarahan/orbiterm) fikrinden esinlenildi, ama kod sıfırdan yazıldı. · [MIT](LICENSE)
