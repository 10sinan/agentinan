# Agentinan

Linux için Electron masaüstü uygulaması: çalışan Claude Code oturumlarını `~/.claude` dosyalarından okuyup 3D yörünge haritasında gösterir; terminal, sohbet, Git ve haftalık XP (Sezon) sekmeleri vardır. Ağa kendisi bağlanmaz.
Teknolojiler: Electron 45, Node ≥20 (CI: 20 ve 22), three.js, xterm.js, @lydell/node-pty. Bundler, framework ve TypeScript yok; arayüz düz JS.

## Komutlar

```sh
npm install
npm start                     # env -u ELECTRON_RUN_AS_NODE electron .
npm test                      # node --test test/*.test.js (Electron'suz)
npm run test:ui              # arayüz duman testi: uygulamayı örnek verilerle açar, sekmeleri ve profilleri dener (ekran gerekir)
npm run check                 # Electron açmadan gerçek ~/.claude'dan tek anlık görüntü yazdırır
npm run dist                  # dist/: AppImage + RPM (rpmbuild gerekir)
node scripts/screenshots.js   # docs/screenshots/*.png, örnek verilerle
node scripts/measure.js       # performans: sekme × pencere durumu başına CPU, bellek, fps, snapshot maliyeti (örnek verilerle)
node scripts/measure.js --long 60   # sızıntı kontrolü: sekme başına 60 dk, dakikada bir bellek/heap/DOM
```

Lint ya da formatter yok. `npm run test:ui` yalnızca temel akışları dener; arayüz değişikliğini ayrıca ekran görüntüsüyle kontrol et:
`XDG_CONFIG_HOME=<geçici klasör> AGENTINAN_SHOT=out.png AGENTINAN_EVAL='<sayfa betiği>' AGENTINAN_WAIT=ms node_modules/.bin/electron .`
Dar/kısa pencere için `AGENTINAN_SIZE=900x560` ekle; örnek verilerle tüm sekmeler: `SHOTS_OUT=<klasör> AGENTINAN_SIZE=900x560 node scripts/screenshots.js` (ek olarak `terminal`, `dock`, `limits` çekimleri).
(Geçici klasör şart: tek örnek kilidi var. Gerçek `~/.claude` okunur; başka veri için `HOME` ve `CLAUDE_CONFIG_DIR` ver. Paketli uygulama bu değişkenleri yok sayar.)

## Mimari

- `src/` ana süreç. `main.js`: pencere, okuma döngüsü (1,5 sn; gizliyken 5 sn), IPC, bildirimler, tepsi.
  - `collector.js`: `sessions/*.json` + transcript `.jsonl` → anlık görüntü (`snapshot`). Transcript'ler artımlı okunur.
  - `terminals.js` (`claude --bg` / `attach` pty'leri), `shells.js` (alt çekmece kabukları), `git.js`, `xp.js`, `limits.js`, `monitor.js` (`/proc`), `cmdqueue.js` (Bitince sırası).
  - `preload.js`: `window.agentinan` API'si (contextBridge). Renderer'a Node yok.
- `renderer/` sayfa: `index.html` sırayla düz `<script>` yükler; `orbit3d.js` tek ES modülü (importmap ile three).
  - `app.js` ortak durumu `window.dash` (dosyalarda `D`) olarak açar: `snap()`, `select()`, `setTab()`, `esc()`…
  - Sekmeler arası haberleşme `window` olaylarıyla: `dash:snapshot`, `dash:select`, `dash:tab`, `dash:term`.
- `test/`: Node `node:test`, geçici klasörlerde; gerçek `~/.claude`'a dokunmaz.
- `docs/KULLANIM.md` (özellikler), `docs/TEKNIK.md` (okunan/yazılan dosyalar, dosya haritası), `SECURITY.md`.

## Koddaki kurallar

- Her `ipcMain.handle`/`on` `src/ipc-guard.js` ile sarılır; yeni handler `wrap()` ile `{data}`/`{error}` döner.
- Dosya yazımı `src/atomic.js` (`writeFileAtomic`) ile; `~/.claude/settings.json`'a yazmadan önce yedek alınır.
- Ayarlar `src/settings-schema.js`'den geçer; şemada olmayan anahtar sessizce düşer. Yeni ayar → önce şemaya ekle.
- Dış komutlar (`claude`, `git`) argüman dizisiyle çalışır, kabuk dizesiyle değil; oturum/iş kimlikleri `[A-Za-z0-9_-]` ile doğrulanır.
- `~/.claude` içeriği güvenilmeyen girdi: ekrana basılan her değer `D.esc()` ile kaçışlanır.
- Alt süreçlere `src/childenv.js` ile temizlenmiş ortam verilir (`CLAUDECODE` vb. sızarsa oturumlar transcript yazmaz).
- Hem tarayıcıda hem testte kullanılan renderer dosyaları `module.exports` / `window` ikili kalıbını kullanır (ör. `termcopy.js`).
- Yorumlar ve commit mesajları İngilizce; arayüz metinleri Türkçe.

## Dikkat

- `renderer/index.html` CSP'si importmap'in `sha256` özetini taşır: importmap'i değiştirirsen özeti de güncelle (`test/csp.test.js`).
- Stiller `renderer/css/` altında 10 dosyada; `index.html` sırayla yükler, sıra önemli (sonraki öncekini ezer). Sınıflar yine global: kısa sınıf adları çakışabilir (ör. `.today` hem üst çubukta hem Sezon'da). Seçiciyi daralt.
- Ekran görüntüsü testleri gerçek oturumlara bağlanabilir: terminal gösterilince pty yeniden boyutlanır, uyuyan oturum seçilince uyanır.
- `scripts/measure.js` pencereyi ekranında açar; "görünür" satırında fps ≈ 0 ise pencere çizilmemiştir, ölçüm geçersizdir. Sürekli CSS animasyonu (özellikle `box-shadow`/`filter` canlandıran) her sekmede 144 Hz yeniden boyama demektir: `--css` ile A/B ölç.
- Commit'leme: `.claude/` ve `node_modules` symlink'i (`.gitignore` ikisini de yakalamıyor).
- Sürüm: `package.json` + `package-lock.json` sürümü, PR, sonra aynı adla `v<sürüm>` etiketi; etiket uyuşmazsa release iş akışı durur.

## Çalışma kuralları

- Türkçe, kısa ve eleştirel ol.
- Belirsizse sor; büyük işlerde önce plan sun.
- En basit çözümü uygula, istenmeyen değişiklik yapma.
- Değişiklikten sonra `npm test` (arayüz değiştiyse `npm run test:ui` ve gerekiyorsa ekran görüntüsü); çalıştırmadığına "çalışıyor" deme.
- Silme, migration, deploy, commit ve push öncesi onay al.
- Gizli anahtarları koda yazma.
- Her istek için `main`'den yeni dal ve PR; PR'lar birbirinin üstüne kurulmaz. Commit, PR başlığı ve açıklaması İngilizce.
