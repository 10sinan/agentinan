# Agentinan

Claude Code oturumlarınızı bir güneş sistemi olarak gösteren **Linux** masaüstü uygulaması. Hangi oturum çalışıyor, hangisi sizi bekliyor, bugün ne kadar harcandı: tek bakışta.

![Harita: ortadaki güneş sizsiniz, her oturum bir gezegen](docs/screenshots/map.png)

**[İndir](https://github.com/10sinan/agentinan/releases)** · [Kullanım kılavuzu](docs/KULLANIM.md) · [Teknik ayrıntılar](docs/TEKNIK.md)

## Harita

Her Claude Code oturumu bir gezegen. **Turuncu** çalışıyor, **kırmızı halka** sizi bekliyor, **mavi** boşta. Gezegenden uçuşan yazılar Claude'un o anda ne yaptığını gösterir. Bir gezegene tıklayınca kartı açılır; oradan komut gönderir, terminali açarsınız.

## Sohbet

Solda ana agent **Tinan** kimin ne yaptığını kısaca anlatır ve siz onaylayınca diğer oturumlara görev verir. Sağda bütün oturumlar: alttaki kutudan hepsine aynı soruyu sorun, cevapları tek ekranda okuyun, her birine ayrı cevap verin. Çalışan oturum mesajı işini bitirince alır.

![Sohbet: solda oturumları özetleyen Tinan, sağda oturumların sohbetleri](docs/screenshots/chat.png)

## Ekranı böl

Terminal haritanın, Git'in ya da Sezon'un yanında açık kalır.

![Solda harita, sağda bir oturumun terminali](docs/screenshots/split.png)

## Git

Değişiklikler, commit, push / pull ve bütün dalların geçmişi; oturumlarınızın çalıştığı depolar kendiliğinden listelenir.

![Git geçmişi](docs/screenshots/git.png)

## Sezon

Çalıştıkça XP kazanırsınız: görev +10, commit +25, push +40. Seviye atladıkça unvanınız değişir; günlük görevler ve kalıcı rozetler var. Her pazartesi yeni sezon başlar: biten sezonun özeti çıkar, geçmiş haftalara dönüp bakabilirsiniz.

![Sezon: seviye, günlük görevler, haftanın XP'si ve rozetler](docs/screenshots/sezon.png)

## Ayrıca

- **Bildirim:** bir oturum sizi beklediğinde ya da işini bitirdiğinde.
- **Bitince sırası:** çalışan oturuma sıradaki komutu bırakın, iş bitince kendisi gönderilir.
- **Uyuyan oturumlar:** bilgisayar kapansa da kaybolmaz, terminalini açınca kaldığı yerden uyanır.
- **Kullanım limitleri:** Pro / Max planının 5 saatlik ve haftalık limiti üst çubukta.
- **Zorlanma uyarısı:** bir oturumun başlattığı işlem bilgisayarı yorarsa.
- **12 tema** ve yazı boyutu ayarı.

Hepsinin ayrıntısı [kullanım kılavuzunda](docs/KULLANIM.md).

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

## Veri ve güvenlik

Agentinan `~/.claude` altındaki dosyaları okur ve ağa kendisi bağlanmaz. Bir şeyi değiştirdiği yerler yalnızca sizin kullandığınız özelliklerdir: yeni oturum, Git işlemleri (push / pull ağa bağlanır), ad değiştirme, silme (çöp kutusuna, onayla) ve kullanım limitleri (`~/.claude/settings.json`'a yedek alarak). Ayrıntılar: [teknik ayrıntılar](docs/TEKNIK.md) ve [SECURITY.md](SECURITY.md).

## Geliştirme

Node.js 20 veya üstü gerekir.

```sh
npm install
npm start                     # uygulamayı aç
npm test                      # testler
npm run test:ui               # arayüz duman testi (ekran gerekir)
npm run dist                  # dist/ altında AppImage ve RPM
node scripts/screenshots.js   # README görüntüleri (örnek verilerle)
node scripts/measure.js       # sekme ve pencere durumu başına CPU/bellek tablosu (örnek verilerle)
node scripts/measure.js --long 60   # bellek zamanla büyüyor mu: Harita ve Sohbet, dakikada bir, 60 dk
```

[Orbiterm](https://github.com/atalaykarahan/orbiterm) fikrinden esinlenildi, ama kod sıfırdan yazıldı.

## Lisans

[MIT](LICENSE)
