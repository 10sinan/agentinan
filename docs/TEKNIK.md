# Agentinan: teknik ayrıntılar

Agentinan'ın hangi dosyaları okuyup yazdığı, nasıl çalıştığı ve kodun nerede olduğu. Kullanım için [kullanım kılavuzu](KULLANIM.md), kısa tanıtım için [README](../README.md).

## Güvenlik ve veri

**Okuduğu dosyalar** (yalnızca okur):

| Dosya | Neden |
| --- | --- |
| `~/.claude/sessions/*.json` | Çalışan oturumlar ve durumları |
| `~/.claude/projects/**/*.jsonl` | Sohbet kayıtları: token, maliyet, araç çağrıları |
| `~/.claude.json` | Bir klasörün "güvenilir" olup olmadığı (yeni oturum başlatırken) |
| `/proc/<pid>/*` | Süreç var mı, bilgisayarı yoran süreç var mı |

(`CLAUDE_CONFIG_DIR` ayarlıysa `~/.claude` yerine o klasör kullanılır.)

**Yazdığı dosyalar:**

| Dosya | Ne zaman |
| --- | --- |
| `~/.config/agentinan/` (`settings.json`, `own-sessions.json`, `bg-sessions.json`, `shells.json`, `queue.json`) | Kendi ayarları, yeniden açılacak ve uyuyan oturumlar, terminal çekmecesi, Bitince sırası |
| `~/.config/agentinan/xp/<yıl>-<ay>.jsonl` | Sezon açıkken XP kazandıran her olay: kimlik, tür, zaman, proje adı ve yazılan dosyanın yolu. Sohbet metni yazılmaz. Claude Code eski kayıtları silince XP, seri ve rozetler buradan sayılır |
| `~/.config/agentinan/main-agent/` | Tinan'ın (ana agent) çalıştığı boş klasör; içine bir şey yazılmaz |
| `~/.config/agentinan/Local Storage/` | Arayüz tercihleri (son sekme, ekran bölme, Sohbet seçimi) ve oturum notları |
| `~/.config/agentinan/limits.json`, `statusline.sh`, `statusline-next` | Yalnızca "Kullanım limitleri" açıksa |
| `~/.claude/settings.json` | Yalnızca **Kullanım limitleri**'ni siz açar ya da kapatırsanız: `statusLine` alanı eklenir / eski haline döner, diğer alanlara dokunulmaz |
| `~/.claude/projects/.../<oturum>.jsonl` | **Ad değiştir**: dosyanın sonuna bir başlık satırı eklenir |

**Yedek:** `~/.claude/settings.json` her değişmeden önce aynı klasöre `settings.json.bak-<zaman damgası>` olarak kopyalanır (son 5 yedek tutulur). Yazma başarısız olursa önceki içerik otomatik geri yüklenir. Yazma atomiktir (geçici dosyaya yazılır, sonra yeniden adlandırılır) ve yazılacak metin önce JSON olarak ayrıştırılıp doğrulanır. Dosya geçerli JSON değilse hiç dokunulmaz. Uygulamanın kendi dosyaları (`~/.config/agentinan/*.json` ve `xp/*.jsonl`) de aynı atomik yöntemle yazılır. XP dosyalarına yalnızca satır eklenir; okunamayan bir dosyanın üzerine yazılmaz. Elle geri dönmek için: `cp ~/.claude/settings.json.bak-<zaman damgası> ~/.claude/settings.json`.

**Silme:** **Sil** ve **Oturumu kapat** önce uygulamanın kendi onay penceresini gösterir. **Kapat ve sil** seçilirse oturum kapatılır ve sürecin bittiği görülünce `~/.claude` altında o oturuma ait olanlar **kalıcı olarak** silinir: sohbet dosyası ve alt ajan klasörü (`projects/`), `file-history/`, `session-env/`, `tasks/` ve arka plan oturumunun geçici dosyaları (`jobs/<iş>`). Çöp kutusuna gitmez. Oturum kapanmazsa hiçbir şey silinmez; silinemeyen bir klasör kalırsa adı gösterilir. Proje klasörüne, worktree'lere ve Claude Code'un ortak komut geçmişine (`history.jsonl`) dokunulmaz. Harcama geçmişi bozulmasın diye sohbetin günlük toplamları (gün, model, proje, token, tutar; metin ve kimlik yok) `~/.config/agentinan/deleted-spend.json` dosyasına eklenir.

**Komutlar:** Dışarıda çalıştırılan her şey (`claude`, `git`) argüman dizisiyle başlatılır, hiçbir zaman kabuk komutu olarak birleştirilmez; oturum ve iş kimlikleri `[A-Za-z0-9_-]` ile doğrulanır. Arayüz penceresi `sandbox`, `contextIsolation` ve sıkı bir Content-Security-Policy ile çalışır; yeni pencere, gezinme, `<webview>` ve izin istekleri reddedilir. Ayrıntılar için [SECURITY.md](../SECURITY.md).

## Nasıl çalışır

Veriyi `~/.claude` altındaki dosyalardan okur (`CLAUDE_CONFIG_DIR` ayarlıysa oradakilerden). Ağa kendisi bağlanmaz.
Dışarıya dokunduğu yerler sadece sizin açtığınız özelliklerdir:

- **Kullanım limitleri** açılırsa `~/.claude/settings.json` dosyasına bir `statusLine` ekler (yazmadan önce yedek alınır, ayrıntılar yukarıda).
- **Git sekmesi** commit, push, pull ve fetch yapar; bunlar `git` programını çalıştırır, push / pull / fetch ağa bağlanır.
- **Yeni oturum** Claude Code başlatır.
- **Tinan** (ana agent) açılırsa bir oturum bitince ya da siz yazınca `claude -p` çalıştırır. Claude'a giden veri: sürmekte olan, son 1 dakikada çalışmış ve yeni biten oturumların adı, proje adı, durumu, son isteği, son cevabı (en çok 1500 karakter), son araç çağrılarının kısa adı ve değişen dosyaların adı; görev verilebilecek diğer oturumların kimliği, adı, projesi ve durumu; Tinan'la son birkaç mesajınız. Çalıştırma araçsızdır (`--tools ""`), hook, eklenti, `CLAUDE.md` ve MCP yüklemez (`--safe-mode`, `--strict-mcp-config`) ve sohbet kaydı bırakmaz (`--no-session-persistence`). İstem komut satırına değil stdin'e yazılır.
- **Ad değiştirme** sohbet dosyasının sonuna bir başlık kaydı ekler; **Sil** ve **Oturumu kapat**, onay istedikten sonra oturumun bıraktığı dosyaları kalıcı olarak siler.

Okunan dosyalar:

- `sessions/<pid>.json`: Çalışan her Claude Code süreci için bir dosya. Klasörü ve durumu (`busy` / `idle` / `waiting`) tutar.
  Süreç gerçekten çalışıyor mu diye `/proc/<pid>/stat` dosyasındaki başlangıç zamanıyla karşılaştırılır.
- `projects/<klasör>/<oturum>.jsonl`: Oturumun kaydı (transcript). Yalnızca yeni eklenen satırlar okunur.
- `projects/<klasör>/<oturum>/subagents/`: Alt ajanların kayıtları ve `.meta.json` dosyaları.

Maliyet, API liste fiyatlarıyla hesaplanan bir tahmindir ([src/pricing.js](../src/pricing.js)).
Pro ya da Max aboneliğinde bu tutarı ödemezsiniz.

## Geliştirme komutları

```sh
npm install
npm start
npm run dist                 # paketler: dist/ altında AppImage ve RPM
./install-desktop.sh         # isteğe bağlı: uygulamalar menüsüne ekler
sh scripts/make-icon.sh      # ikonu build/icon.svg çiziminden yeniden üretir (ImageMagick gerekir)
npm run test:ui             # arayüz duman testi: örnek verilerle, ekran gerekir
node scripts/screenshots.js  # README görüntüleri: örnek verilerle, gerçek ~/.claude kullanılmaz
node scripts/measure.js      # performans tablosu: örnek verilerle, ayrıntı için dosyanın başına bak
node scripts/measure.js --long 60  # bellek zaman içinde (sızıntı kontrolü)
```

`node scripts/check.js` Electron açmadan tek bir anlık görüntü yazdırır. Gerçek `~/.claude` verisini elle kontrol etmek için kullanılır.

## Testler

```sh
npm test
```

Node'un yerleşik `node:test`'i kullanılır, ek bağımlılık yoktur. Testler fiyat hesabını, transcript ayrıştırmayı, plan limitlerinin `settings.json` üzerindeki ekle / kaldır döngüsünü ve `Git` sınıfını (geçici depolar ve sahte bir uzak depo üzerinde) kapsar. Hepsi geçici klasörlerde çalışır; gerçek `~/.claude` dosyalarına ve depolarınıza dokunmaz. Arayüz ve Electron penceresi testlerin kapsamı dışındadır. Her push ve pull request'te GitHub Actions aynı testleri çalıştırır.

## Dosyalar

| Dosya | Görevi |
| --- | --- |
| [src/collector.js](../src/collector.js) | `~/.claude` dosyalarını okur ve anlık görüntüyü hazırlar |
| [src/pricing.js](../src/pricing.js) | Model fiyatları ve maliyet hesabı |
| [src/terminals.js](../src/terminals.js) | Agentinan'dan başlatılan oturumları açar, bağlanır, komut gönderir |
| [renderer/console.js](../renderer/console.js) | Terminal paneli, komut kutusu ve "Yeni oturum" penceresi |
| [src/git.js](../src/git.js) | Git komutları: durum, fark, stage, commit, geçmiş, push / pull |
| [renderer/git.js](../renderer/git.js) | Git sekmesi |
| [renderer/themes.js](../renderer/themes.js) | Tema renkleri; yeni bir tema eklemek için listeye bir giriş eklemek yeter |
| [src/monitor.js](../src/monitor.js) | `/proc`'tan bilgisayarı yoran işlemleri bulur ve hangi oturuma ait olduklarını çıkarır |
| [renderer/hog.js](../renderer/hog.js) | Zorlanma uyarısı: pencere boyu kırmızı ışık, köşedeki kart, durdur / yok say |
| [src/limits.js](../src/limits.js) | Plan limitleri: status line betiği, ayara ekleme / kaldırma, okuma |
| [test/](../test) | Birim ve entegrasyon testleri (`npm test`) |
| [src/xp.js](../src/xp.js), [renderer/xp.js](../renderer/xp.js) | Sezon: XP, seviye, rozetler ve günlük görevler; Sezon sekmesi |
| [src/xpledger.js](../src/xpledger.js) | XP defteri: XP kazandıran olayları aylık dosyalarda saklar |
| [renderer/usta.js](../renderer/usta.js) | Usta sezonlarının yapısı: seviyeyle büyüyen Selçuklu taç kapısı. Unvan listeleri ve hangi hafta hangisinin geldiği `src/xp.js`'de (`RANK_THEMES`, `THEME_PLAN`) |
| [renderer/strange.js](../renderer/strange.js), [renderer/strange3d.mjs](../renderer/strange3d.mjs), [renderer/strangebodies.js](../renderer/strangebodies.js) | Gizli unvanların garip olayları: zamanlama ve hareket, haritadaki nesneler, Sezon'daki gök cisimleri |
| [renderer/chat.js](../renderer/chat.js) | Sohbet sekmesi |
| [src/mainagent.js](../src/mainagent.js), [renderer/mainagent.js](../renderer/mainagent.js) | Tinan (ana agent): Claude'a verilen özet, çalıştırma, görev önerileri; Sohbet'in sol yarısı |
| [src/closedchats.js](../src/closedchats.js) | Kapanmış sohbetlerin listesi (dosyaların yalnızca başı ve sonu okunur) |
| [src/spendlog.js](../src/spendlog.js) | Silinen sohbetlerin günlük harcama toplamları |
| [src/cmdqueue.js](../src/cmdqueue.js) | Bitince sırası |
| [src/cleared.js](../src/cleared.js) | `/clear` sonrası kimliği değişen oturumu tanır; sırası ve notu yeni kimliğe taşınır |
| [src/shells.js](../src/shells.js), [renderer/dock.js](../renderer/dock.js) | Terminal çekmecesi |
| [src/ptyend.js](../src/ptyend.js) | Çıkışta terminallerin kapanmasını bekler (beklenmezse `node-pty` uygulamayı çökertebilir) |
| [scripts/sample-data.js](../scripts/sample-data.js) | Geliştirme betiklerinin ortak örnek verisi (geçici klasörde) |
| [scripts/ui-test.js](../scripts/ui-test.js) | Arayüz duman testi: sekmeler, profiller, bekleyen oturum, sayfa hataları |
| [scripts/screenshots.js](../scripts/screenshots.js) | README ekran görüntüleri, örnek verilerle |
| [scripts/film.js](../scripts/film.js) | README GIF'leri ve tema görüntüleri, örnek verilerle (Node 22 ve ffmpeg gerekir) |
| [scripts/measure.js](../scripts/measure.js) | Performans ölçümü (CPU, bellek, fps, snapshot) sekme ve pencere durumu başına; `--long` ile bellek zaman içinde |
| [src/main.js](../src/main.js) | Electron penceresi, okuma (pencere açıkken 1,5 sn, gizliyken 5 sn), bildirimler, ayarlar |
| [renderer/app.js](../renderer/app.js) | Sekmeler, oturum kartları, harita bilgi kartı ve ayarlar |
| [renderer/css/](../renderer/css) | Stiller, `index.html`'deki yükleme sırasıyla: `base` (renkler, cam), `shell` (üst çubuk, sekmeler, bölünmüş ekran), `controls` (terminal çekmecesi, düğmeler), `map`, `terminal`, `settings` (ayarlar, pencereler, bildirimler), `git`, `usage` (tema seçici, zorlanma, profiller, limitler, harcama), `chat`, `xp` |
| [renderer/starlogo.js](../renderer/starlogo.js) | Sol üstteki yıldız: oturumların durumunu sekiz noktada gösterir, tıklayınca bekleyen oturuma götürür |
| [renderer/termlist.js](../renderer/termlist.js) | Terminal listesi: oturumları proje klasörüne göre gruplar, aynı dosyaya yazanları bulur |
| [renderer/chatsearch.js](../renderer/chatsearch.js) | "Eski sohbetten devam et" penceresinin araması |
| [renderer/profiles.js](../renderer/profiles.js) | Profiller: oturumun klasörüne göre profilini bulur, sekmelere giden anlık görüntüyü seçili profile göre süzer |
| [renderer/orbit3d.js](../renderer/orbit3d.js) | 3D yörünge haritası (three.js) |
| [renderer/orbits.mjs](../renderer/orbits.mjs) | Haritadaki yerleşim: iç yörüngeler ve duranların dış halkası |
