# Güvenlik

## Açık bildirme

Bir güvenlik açığı bulduysan lütfen herkese açık issue açma. GitHub'da özel bildirim kullan:
<https://github.com/10sinan/agentinan/security/advisories/new>

Bu sayfa açılmıyorsa, ayrıntı yazmadan "güvenlik bildirimi için iletişim" başlıklı bir issue aç; ben özel bir kanaldan dönerim.

Bildirimde şunlar işime yarar: etkilenen sürüm, adımlar, beklenen ve gerçekleşen sonuç. Tek kişilik bir proje; yanıt vermeye çalışırım ama süre sözü veremem.

Desteklenen sürüm: yalnızca en son sürüm.

## Güven modeli

Agentinan, kendi kullanıcının makinesinde yerel çalışır. Ağ üzerinden dinlemez, kendi sunucusu yoktur ve veri göndermez.

Okuduğu ve yazdığı şeyler:

- `~/.claude/sessions/*.json` ve `~/.claude/projects/**.jsonl`: Claude Code'un yazdığı dosyalar. Agentinan bunları **güvenilmeyen girdi** sayar: pid ve oturum kimlikleri doğrulanır, ekrana basılan her değer kaçışlanır.
- `~/.config/agentinan/`: kendi ayarları (`settings.json`) ve kapanışta kaydedilen oturum/terminal listesi. `xp/` klasörü (0700, dosyalar 0600) Sezon için XP kazandıran olayları tutar: kimlik, tür, zaman, proje adı ve yazılan dosyaların yolu; sohbet metni yoktur. Bir sohbet silinince buradaki satırları kalır. Okurken her satır doğrulanır.
- Kullanıcının isteğiyle: `claude` süreçleri ve kabuklar başlatır, git komutları çalıştırır, sohbet dosyasını yeniden adlandırır; onay isteyip bir oturumun `~/.claude` altında bıraktığı dosyaları kalıcı olarak siler.
- Tinan (ana agent) açıksa oturumların son mesajlarını `claude -p` ile Claude'a gönderir. Bu metinler güvenilmeyen girdidir: çalıştırma araçsızdır, önerdiği görev yalnızca kullanıcı **Gönder** deyince, komut alabilen mevcut bir oturuma tek satır düz metin olarak gider.

## Alınan önlemler

- Electron'un güncel kararlı sürümü; `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`.
- `renderer/index.html` Content-Security-Policy taşır (`default-src 'self'`, `script-src 'self'` + importmap'in `sha256` özeti, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`; yalnızca stillerde `'unsafe-inline'`); `<webview>` ve tüm izin istekleri (kamera, konum vb.) reddedilir.
- Bir oturuma yazılan her metin (komut kutusu, notlar, Bitince sırası, Sohbet, ilk istem) pty'ye gitmeden önce tek satır düz metne çevrilir (`src/promptline.js`): satır sonları ve sekmeler boşluk olur, ESC dahil kontrol karakterleri ile sıfır genişlikli ve yazı yönünü değiştiren karakterler (U+200B–200F, U+202A–202E, U+2060–2064, U+2066–2069, U+FEFF; emoji birleştiren U+200D hariç) atılır, 4000 karakterle sınırlanır. Böylece bir not birden çok isteme bölünemez, Esc / Shift+Tab gibi tuşlara basamaz.
- Transcript'lerde bozuk ya da beklenmeyen biçimli bir kayıt yalnızca kendisi atlanır; çevresindeki kayıtları (sohbet, maliyet, Sezon XP) düşürmez.
- Agentinan'ın kendi ayar dosyaları ve `~/.claude/settings.json` atomik yazılır (geçici dosya + rename); `settings.json` için her yazmadan önce zaman damgalı yedek alınır (son 5 tutulur).
- Pencere hiçbir adrese gitmez ve yeni pencere açamaz (`will-navigate`, `will-redirect`, `setWindowOpenHandler`).
- Ana işleme gelen her IPC çağrısı (`ipcMain.handle` ve `ipcMain.on`) tek bir yerde sarılır ve yalnızca yerel `renderer/index.html` sayfasının üst çerçevesinden kabul edilir (`src/ipc-guard.js`).
- `settings:set` yalnızca izin verilen anahtarları ve geçerli tür/aralıktaki değerleri kabul eder (`src/settings-schema.js`).
- `open-folder` yalnızca gerçek bir klasörü açar.
- Sohbet silme ve yeniden adlandırma: yol sembolik bağlar çözüldükten sonra `projects/` altında kalmalı ve `.jsonl` ile bitmelidir. Oturumun diğer klasörleri de yalnızca kendi üst klasörlerinin (`jobs/`, `file-history/`…) içindeyse silinir; sembolik bağın kendisi kaldırılır, gösterdiği yer değil.
- Arayüzdeki HTML şablonlarında dışarıdan gelen her değer `esc()` ile kaçışlanır.
- Hata ayıklama kancaları (`AGENTINAN_SHOT`, `AGENTINAN_EVAL`) paketlenmiş uygulamada çalışmaz.

## Kapsam dışı / bilinen sınırlar

- Agentinan'ın içindeki terminaller ve `claude` oturumları kullanıcının kendi yetkisiyle çalışır; bunlar bir sandbox değildir.
- Aynı kullanıcı hesabında çalışan başka bir yerel süreç zaten aynı dosyalara erişebilir; Agentinan buna karşı koruma sağlamaz.
- Oturum notları sayfanın `localStorage`'ında (`~/.config/agentinan/Local Storage/`, klasör 0700) durur; şifrelenmez.
- `npm audit`'in kalan uyarıları yalnızca derleme araçlarında (`electron-builder` → `tar`, `minimatch`, `glob`); paketlenen uygulamaya girmez ve yalnızca projenin kendi dosyalarını işler.
- RPM paketi `chrome-sandbox` dosyasını setuid olarak kurar (Electron'un Chromium sandbox'ı için gerekir).

## Sürüm doğrulama

`npm run dist` ya da `sh scripts/build-rpm.sh` çıktıların yanına `dist/SHA256SUMS` yazar. İndirdiğin dosyayı doğrulamak için:

```sh
sha256sum -c SHA256SUMS --ignore-missing
```

Not: bu dosya paketle aynı yerden dağıtıldığı için yalnızca bozulmayı yakalar; imza değildir.
