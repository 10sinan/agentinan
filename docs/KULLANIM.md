# Agentinan kullanım kılavuzu

Kısa tanıtım ve ekran görüntüleri [README](../README.md)'de. Bu sayfa her özelliği ayrıntısıyla anlatır.

Arayüz soldaki **Harita**, **Terminal**, **Sohbet**, **Git**, **Sezon** ve **Ayarlar** sekmelerinden oluşur. Her yerde JetBrains Mono kullanılır; paneller haritanın üzerinde yüzen buzlu cam görünümündedir.

- [Yıldız simgesi](#yıldız-simgesi)
- [Harita](#harita)
- [Gezegen kartı](#gezegen-kartı)
- [Oturum başlatma ve komut verme](#oturum-başlatma-ve-komut-verme)
- [Sohbet](#sohbet)
- [Ekranı böl](#ekranı-böl)
- [Terminal çekmecesi](#terminal-çekmecesi)
- [Git](#git)
- [Sezon](#sezon)
- [Uyarılar ve bildirimler](#uyarılar-ve-bildirimler)
- [Profiller](#profiller)
- [Görünüm](#görünüm)

## Yıldız simgesi

Sol üstteki yıldız sizsiniz, çevresindeki sekiz nokta oturumlarınız; hangi sekmede olursanız olun görünür.

- **Noktalar:** Kırmızı sizi bekliyor, turuncu çalışıyor, mavi boşta, içi boş halka uykuda (tonlar temaya göre değişir). Bekleyenler önce gelir. Seçili profil ne olursa olsun tüm oturumlar sayılır.
- **Üzerine gelince** kaç oturumun hangi durumda olduğu yazar; sekizden fazlası varsa kaçının sığmadığı da.
- **Tıklayınca** en uzun süredir bekleyen oturum açılır; bekleyen yoksa Harita.
- **Hareket:** Bir oturum beklemeye başlayınca noktası bir kez atar, seviye atlayınca yıldız bir tur döner. Bir işlem bilgisayarı yorunca ortası kızarıp yanıp söner.

## Harita

Ortadaki güneş sizsiniz, her Claude Code oturumu bir gezegen.

| Gördüğünüz | Anlamı |
| --- | --- |
| Turuncu gezegen, arkasında kuyruk izi | Çalışıyor |
| Kırmızı, nabız gibi atan halka | Sizi bekliyor (onay ya da cevap) |
| Mavi gezegen, dış halkada sabit | Boşta |
| Soluk gezegen, dış halkada sabit | Uykuda (bkz. [uyuyan oturumlar](#oturum-başlatma-ve-komut-verme)) |
| Etrafında dönen aylar | Çalışan alt ajanlar |
| Gezegenden uçuşan yazılar | O anda yapılan araç çağrıları |
| Etiketteki `›_` işareti | Agentinan'dan komut verilebilen oturum |

- **Yörüngeler:** Çalışan oturumlar güneşin etrafında, iç yörüngelerde döner; sizi bekleyen oturum iç yörüngede durur. Boşta ve uykuda olanlar dış halkada dönmeden bekler; işe başlayan içeri, işi biten dışarı kayar.
- **Bağlantılar:** Aynı klasörde çalışan oturumlar aynı rengi paylaşır ve aralarında projenin renginde ince bir ışık hattı olur. Çalışan gezegenlere güneşten noktalı bir enerji ışını akar. İki oturum son 15 dakikada aynı dosyaya yazdıysa aralarında kırmızı, yanıp sönen bir hat ve "olası çakışma" etiketi çıkar (aynı dosyanın farklı worktree'lerdeki kopyaları çakışma sayılmaz).
- **Sürükle-bırak:** Bir gezegeni **güneşe** bırakırsanız *Durdur* (Claude'a Esc) ya da *Oturumu kapat* seçenekleri çıkar. **Başka bir gezegene** bırakırsanız ilk oturumun son cevabı ikincisine komut olarak gönderilmek üzere bir pencerede açılır; göndermeden önce düzenleyebilirsiniz. Hiçbir şey onaysız yapılmaz.
- **Fizik:** İç yörüngedeki gezegenler birbirini hafifçe iter ve çeker; bir gezegeni tutup sürükleyebilirsiniz, bırakınca yaylanarak yörüngesine döner. Bu sadece görseldir, oturumlara dokunmaz.
- **Güneş:** Sezon seviyenizle büyür, rengi unvanınızla değişir (koyu turuncudan beyaza, sonra mavi-beyaz ve mora); seviye atlayınca parlar.
- **Aşırı ısınma:** Bilgisayarı yoran bir işlemin sahibi olan gezegen titrer, kızarır, kıvılcım ve kırmızı şok dalgaları saçar (bkz. [zorlanma uyarısı](#uyarılar-ve-bildirimler)).
- **Günü oynat:** Sağ üstteki düğme bugünün oturumlarını hızlıca yeniden oynatır.
- **Kısayollar:** Sürükle: döndür · Tekerlek: yakınlaş · Tıkla: seç · Çift tık / Enter: terminal · Tab: sıradaki gezegen · G: branch galaksisi.
- **Düşük kalite:** **Ayarlar → Harita kalitesi → Düşük** korona, atmosfer, toz diski, kayan yıldızlar ve gezegenlerin birbirine etkisini kapatır.
- **Az kaynak:** Harita boştayken ya da pencere odakta değilken daha seyrek çizilir; pencere odakta değilken süregelen animasyonlar durur, odağa dönünce kaldığı yerden sürer.

## Gezegen kartı

Bir gezegene tıklayınca o oturumun kartı açılır:

- Durum, model, bağlam doluluğu, çıkış token'ı, tahmini maliyet ve araç sayısı.
- **Canlı ilerleme:** Claude çalışırken işin ne kadar sürdüğü (saniye saniye), kaç adım attığı, kaç dosya değiştirdiği, alt ajanları ve son dört adımı.
- **Komut kutusu:** Yazdığınız komut doğrudan o oturuma gider. Claude çalışırken Enter'a basarsanız komut **Bitince** sırasına girer: Claude işini bitirince kendiliğinden gönderilir. Claude bir şey sorup sizi bekliyorsa gönderilmez; önce soru cevaplanır. Claude'u Esc ile durdurursanız sıra bekler; vereceğiniz sonraki iş bitince devam eder. Ok düğmesi komutu hemen gönderir. Sıra Agentinan yeniden açılınca da korunur. **Kullanım limitleri** açıksa limit dolunca sıra bekler; limit sıfırlanınca o an boşta olan oturumların sıradaki komutu gönderilir. Limit yüzünden yarıda kalan işin kendisi arka plan oturumlarında yeniden başlatılmaz; gerekiyorsa sıraya "devam et" yazın.
- **Model:** Agentinan'dan başlatılan oturumlarda bir menüdür; seçince oturuma `/model` komutu gönderilir. Opus, Sonnet ve Haiku seçenekleri Claude Code takma adlarıdır (`opus`, `sonnet`, `haiku`), yani her zaman ailenin en yeni modeline gider.
- **Terminal** ve **Galaksi** düğmeleri. Galaksi, projenin dallarını ve commit'lerini gezegenin etrafında gösterir.
- **Ayrıntılar** altında son cevap, son araçlar ve token dökümü.
- Altta **Klasör**, **Not**, `--resume` (komutu kopyalar) ve **Sil**.
- **Not:** Her oturum için ayrı bir not alanı; yazdıkça kaydedilir. Seçili metni ya da imlecin olduğu satırı tek tuşla gönderebilir ya da Bitince sırasına ekleyebilirsiniz.
- **Ad değiştirme:** ✎ ile sohbetin adını değiştirebilirsiniz; ad Claude Code'un kendi listesinde (`/resume`) de görünür.
- **Sil / Oturumu kapat:** Önce sorar. **Kapat ve sil** oturumu kapatır; sohbeti, alt ajan kayıtlarını ve oturumun geçici dosyalarını tamamen siler. Çöp kutusuna gitmez, geri alınamaz. **Kapat ama sakla** yalnızca oturumu kapatır; sohbet **Eski sohbetten devam et** listesinde kalır. Proje klasörünüze ve worktree'lere dokunulmaz. Silinen sohbetin harcaması geçmişte kalır.
- **Dar pencerede** (1200 px ve altı) kart incelir, yalnızca temel bilgileri ve simge düğmeleri gösterir; harita, seçili gezegen kartın altında kalmayacak kadar kayar.

## Oturum başlatma ve komut verme

- **Yeni oturum:** Üst çubuktaki **Yeni oturum** ile bir klasörde Claude başlatırsınız. Bunlar Claude Code'un arka plan oturumlarıdır (`claude --bg`): Agentinan kapansa da çalışmaya devam ederler, tekrar açınca yeniden bağlanılır.
- **Eski sohbetten devam et:** **Yeni oturum** penceresindeki bu düğme, kapanmış sohbetleri en yenisi üstte listeler; ada, klasöre ve son isteğe göre aranır. Seçtiğiniz sohbet kaldığı yerden sürer. Liste üstteki profile göre süzülür. Klasörü silinmiş sohbetler soluk görünür ve devam ettirilemez. Satırın sağındaki çöp kutusu, sorduktan sonra sohbeti ve ona ait dosyaları kalıcı olarak siler. Claude Code eski kayıtları varsayılan olarak 30 gün sonra siler; silinenler listede olmaz.
- **Terminal sekmesi:** Seçili oturumun terminali ve altında bir komut kutusu. Onay sorularını **✓ Onayla** ya da **✕ Reddet / Durdur** ile cevaplayabilirsiniz. İlk kez açılan bir klasörün güven sorusu terminalde cevaplanır; o sırada **Onayla** kapalıdır.
- **Proje klasörleri:** Listede aynı projenin oturumları tek klasör altında durur; başlığa tıklayınca açılıp kapanır, kapattıklarınız hatırlanır. Tek oturumu olan proje tek satırdır. Claude Code worktree'leri ana projenin altındadır. Kapalı klasör de içinde sizi bekleyen varsa **bekliyor**, iki oturum son 15 dakikada aynı dosyaya yazdıysa uyarı işareti gösterir. Yanındaki **+**, **Yeni oturum** penceresini o klasörle açar.
- **Uyuyan oturumlar:** Bilgisayar kapanınca ya da Claude Code uzun süre boşta kalan bir oturumu kapatınca oturum kaybolmaz; haritada soluk, **Uykuda** olarak kalır. Terminalini açınca ya da komut yazınca kaldığı yerden uyanır (`claude attach`). **Oturumu kapat** ya da **Sil** ile kapatılan oturum listeden çıkar.
- **Güvenilmeyen klasör:** Daha önce hiç onaylanmamış bir klasör seçerseniz Claude'un "bu klasöre güveniyor musun" sorusu terminalde çıkar. Böyle bir oturum Agentinan kapanınca kapanır.
- **Dışarıda açılan oturumlar:** VS Code'da ya da başka bir terminalde açılan oturumlar sadece izlenir. Kartlarındaki **Agentinan'a al** düğmesi oturumu orada kapatır ve aynı sohbeti Agentinan'da arka plan oturumu olarak sürdürür.

## Sohbet

Ekran ikiye bölünür: solda ana agent **Tinan**, sağda komut verilebilen bütün oturumlar, birer sohbet kartı olarak. Pencere darsa ikisi alt alta geçer.

### Tinan (ana agent)

Diğer oturumların ne yaptığını size kısaca anlatan yardımcı. **Başlat** ile açılır, **Durdur** ile kapanır; siz başlatana kadar kapalıdır.

- **Şu an:** Üstteki liste çalışan ve sizi bekleyen oturumları, bir de son 1 dakikada iş yapanları gösterir. Canlıdır, token harcamaz, Tinan kapalıyken de görünür. Uzun süredir boşta ya da uykuda olanlar listelenmez.
- **Özet:** Bir oturum işini bitirince ne yaptığını birkaç satırla yazar; 15 saniye içinde bitenler tek özette toplanır. "Kim ne yapıyor?" gibi sorular da sorabilirsiniz.
- **Görev:** "web-site'a testleri çalıştırt" derseniz görevi hazırlar ve bir kart çıkar: **Gönder**, **Düzenle** ya da **Vazgeç**. Siz **Gönder** demeden hiçbir oturuma bir şey gitmez. Çalışan oturum görevi işini bitirince alır (Bitince sırası), uyuyan oturum görevle uyanır.
- **Sınırları:** Dosya açamaz, komut çalıştıramaz; yalnızca Agentinan'ın ona verdiği bilgiyi görür. Yeni oturum açmaz. VS Code'da ya da başka terminalde açılan oturumları anlatır ama onlara görev veremez. Agentinan kapalıyken biten işleri özetlemez.
- **Maliyet:** Her özet ya da cevap Sonnet ile kısa bir Claude çalıştırmasıdır ve kullanım limitinizden harcar. Agentinan açıldığından beri tahmini toplam, panelin üstünde yazar; üst çubuktaki günlük toplama ve Sezon'a girmez.
- Seçili profil ne olursa olsun bütün oturumları kapsar. Konuşma Agentinan kapanınca silinir.

### Oturumlar


- Her kartta son mesajlarınız (sağda) ve Claude'un cevapları (solda) vardır; altındaki kutudan o oturuma ayrı cevap yazabilirsiniz.
- En alttaki kutu yazdığınızı seçili oturumların **hepsine** gönderir (Ctrl+Enter), örneğin "bu proje ne işe yarıyor?" her projeye.
- Üstteki isimlere tıklayarak oturumları sohbete alıp çıkarırsınız; seçim hatırlanır, yeni açılan oturumlar kendiliğinden katılır.
- Boştaki oturum mesajı hemen alır, uyuyan oturum mesajla uyanır, çalışan oturum işini bitirince alır (Bitince sırası).
- Onay bekleyen oturumda **Terminalde cevapla** düğmesi çıkar.

## Ekranı böl

Üst çubuktaki bölme düğmesi ekranı ikiye ayırır: solda Harita, Git, Sezon ya da Ayarlar, sağda Terminal.

- Aradaki çizgiyi sürükleyerek genişliği değiştirebilir, çift tıklayarak yarı yarıya bölebilirsiniz.
- Haritada bir gezegeni seçmek sağdaki terminalde o oturumu açar.
- Bölme ve genişlik uygulama yeniden açılınca da korunur.

## Terminal çekmecesi

Pencerenin altında, `Ctrl+Q` ya da üst çubuktaki **Agentinan** düğmesiyle açılıp kapanan sıradan bir terminal: sunucu, test gibi işler için.

- Her oturumun kendi klasöründe ayrı bir terminali olur. Çekmeceyi açınca ya da çekmece açıkken başka bir oturum seçince o oturumun terminali gelir (ilk seferde açılır).
- Terminaller çekmece kapalıyken de çalışmaya devam eder. Üst kenarından sürükleyerek boyu ayarlanır.

## Git

Oturumlarınızın çalıştığı git depoları ve profillerinize eklediğiniz klasörlerden git deposu olanlar kendiliğinden listelenir; bir profil seçiliyse yalnızca onunkiler görünür; başka bir depoyu **Depo ekle** ile ekleyebilirsiniz.

- **Fark:** Değişen dosyalar ve farkları; dosyaları commit'e hazırlar ya da çıkarır, commit atarsınız.
- **Geçmiş:** Bütün dallar bir grafikle; bir commit'e tıklayınca içeriği açılır.
- **Eşitle:** Pull (sadece ileri sarma) ve Push.

## Sezon

Haftalık bir uzay yolculuğu. Claude Code'un kendi kayıtlarından hesaplanır, geçmiş günler de sayılır.

| Olay | XP |
| --- | --- |
| Bitirilen görev | +10 |
| Commit | +25 |
| Push ya da PR | +40 |
| Yazılan dosya (günde en çok 40) | +2 |
| Bir dakika içinde cevaplanan soru | +5 |

- **Seri:** Üst üste çalışılan her gün o günün XP'sine %10 ekler (en çok %50).
- **Sezon:** Her pazartesi yenisi başlar: XP ve seviye sıfırlanır, rozetler kalıcıdır. Yeni haftada ilk açılışta biten sezonun özeti çıkar (unvanın resmi, seviye, XP, günlerin çubukları, en iyi gün, yapılanlar) ve **Tamam** diyene kadar durur.
- **Geçmiş sezonlar:** "Bu hafta" kutusunun başlığındaki ‹ ve › ile önceki haftalara geçilir. Kaydı olmayan haftalar listelenmez.
- **Kalıcılık:** XP kazandıran olaylar Agentinan'ın kendi klasöründe de saklanır (`~/.config/agentinan/xp/`; sohbet metni yazılmaz). Claude Code eski kayıtları silse ya da siz bir sohbeti silseniz de XP, seri ve rozetler kalır. Agentinan'ın hiç görmediği, yani Sezon kapalıyken ya da uygulama açılmadan silinen kayıtlar sayılmaz. Uygulamadan çıkıp bu klasörü silerseniz yalnızca kayıtları artık olmayan günler kaybolur; Claude Code'da duran kayıtlardaki olaylar sonraki açılışta yeniden yazılır.
- **Gök cismi:** Seviyeniz unvanla birlikte değişen bir gök cismidir (Toz Bulutu → Asteroit → Ay → Gezegen → Yıldız → Süpernova → Galaksi → Kara Delik). Etrafındaki yörüngede dönen kuyruklu yıldız sonraki seviyeye ne kadar kaldığını gösterir.
- **Usta sezonları:** 4 Ocak 2027'den itibaren sezonlar sırayla değişir: bir hafta Usta, bir hafta gökyüzü. Usta sezonunda ilk sekiz unvan Çırak → Kalfa → Taşçı → Nakkaş → Çinici → Usta → Mimar → Mimarbaşı olur. Gök cisminin yerinde kaba bir taştan çifte minareli taç kapıya büyüyen bir Selçuklu yapısı durur; sonraki seviyeye kalan yolu çevresindeki halka gösterir. Seviyeler, gereken XP ve gizli unvanlar aynıdır.
- **Renk:** Düğmeler, seçili sekme ve vurgular unvanın rengini alır; her yeni unvan yeni bir renk getirir, pazartesi baştan başlar. "Çalışıyor / Seni bekliyor / Boşta" renkleri temada kalır. **Ayarlar → Renk unvanla değişsin** ile kapatılabilir.
- **Seviyeler:** Her seviye bir öncekinden 50 XP fazla ister; sekizinci unvan (Kara Delik ya da Mimarbaşı, seviye 25) 15.000 XP'dedir. Üstünde dört gizli unvan daha vardır (seviye 27, 30, 33 ve 37); adları ulaşana kadar **???** görünür. Sol alttaki **Unvanlar** listesi bütün unvanları, başladıkları seviyeyi ve XP'yi gösterir; geçtikleriniz işaretli, bulunduğunuz unvan parlaktır.
- **Garip olaylar:** Gizli unvanların her biri Harita'ya ya da Sezon'a yeni bir garip olay getirir. Birkaç dakikada bir olur, birkaç saniye sürer ve her şey yerine döner; sizi bekleyen oturumların gezegenlerine dokunmaz. Harita kalitesi düşükken ya da sistemde hareket azaltma açıkken olmaz; **Ayarlar → Garip olaylar** ile kapatılır.
- **Günlük görevler:** Her gün üç küçük hedef ("2 commit at", "5 görev bitir" gibi); biten görev ek XP verir ve bildirim gelir.
- **Sayfa:** Solda gök cismi, seviye, kısa bir bilgi listesi ve unvanlar; sağda bugünün görevleri, haftanın XP çubukları, rozetler, bitmeye en yakın iki rozet ve son olaylar. XP sayısına tıklayınca XP'nin nasıl kazanıldığı açılır.
- **Rozetler:** Bir hedefi ilk kez tutturunca kendiliğinden kazanılan kalıcı ödüllerdir; XP vermezler. Bir rozetin üzerine gelince ya da tıklayınca nasıl kazanıldığı, kademesi (Bronz, Gümüş, Altın, Efsane) ve kazanıldığı tarih ya da ilerlemesi görünür. **tümü** kazanılmayanları da sönük gösterir.
- **Son olaylar:** Aynı projenin aynı saat içindeki olayları tek satırdadır; **tümü** tek tek gösterir. Bir satıra tıklayınca o projenin gezegeni haritada açılır.
- **Hareket:** XP kazanınca sayı yukarı sayar ve işin yapıldığı yerden bir kuyruklu yıldız uçar. Seviye atlayınca üstte kısa bir bildirim çıkar ve ekrandan bir kez unvanın renginde bir ışık dalgası geçer; yeni rozetin amblemi yerine uçar.
- **Ayarlar → Sezon ve rozetler**'den kapatılabilir.

## Uyarılar ve bildirimler

- **Bildirimler:** "Seni beklediğinde bildir" ve "Bitirdiğinde bildir" ayarları **Ayarlar** sekmesinde. "Bitti" bildirimi, pencere öndeyken gönderilmez. Bekleyen oturumlar üst çubuktaki **Bekleyen** düğmesinde de listelenir.
- **Zorlanma uyarısı:** Bir Claude Code oturumunun başlattığı bir işlem (test, sunucu, derleme…) uzun süre bir işlemci çekirdeğinin neredeyse tamamını (varsayılan: %90, 15 saniye) ya da belleğin büyük kısmını (varsayılan: %30) kullanırsa pencerenin kenarlarında kırmızı ışık yanıp söner, sağ altta bir kart çıkar ve masaüstü bildirimi gelir. Karttan işlemi durdurabilir ya da o programı yok sayabilirsiniz. Oturumlarla ilgisi olmayan programlar uyarı vermez. Sınırlar Ayarlar'dan değiştirilir.
- **Kullanım limitleri:** Pro / Max planının 5 saatlik ve haftalık limitinin ne kadarının kullanıldığı ve ne zaman sıfırlanacağı üst çubukta görünür; %80 ve %95'te bildirim gelir. Açmak için **Ayarlar → Kullanım limitleri → Etkinleştir**: Agentinan `~/.claude/settings.json` dosyasına (yedeğini alarak) bir `statusLine` ekler. Kaldırınca eski hali geri gelir.
- **Bugünün toplamı:** Üst çubukta, kapanmış oturumlar da dahil, model bazında token ve tahmini maliyet. Maliyet API liste fiyatlarıyla hesaplanan bir tahmindir; Pro ya da Max aboneliğinde bu tutarı ödemezsiniz.

## Profiller

Proje gruplarını ayrı galaksiler olarak gösterir; örneğin okul projeleri bir profilde, iş projeleri başka birinde.

- **Profil ekleme:** **Ayarlar → Profiller → Profil ekle**. Her profilin bir adı, rengi ve klasörleri vardır; **Klasör ekle** ile klasör seçilir.
- **Hangi oturum hangi profilde:** Klasörü bir profilin klasörlerinden birinin içinde olan oturum o profile girer (worktree'ler dahil). Birden çok profile uyarsa listede üstteki kazanır. Hiçbirine uymayanlar **Genel**'dedir.
- **Seçici:** Üst çubuktaki menüden **Tümü**, bir profil ya da **Genel** seçilir. Harita, Sohbet ve Terminal yalnızca o profilin oturumlarını, Git yalnızca o profilin depolarını gösterir; **Yeni oturum** profilin ilk klasörünü önerir. Seçim, Agentinan yeniden açılınca korunur.
- **Profilin klasörleri:** Terminal sekmesinde, oturum listesinin altında seçili profilin, listede henüz oturumu olmayan klasörleri durur. Birine tıklayınca **Yeni oturum** penceresi o klasörle açılır.
- **Bekleyen oturumlar gizlenmez:** Masaüstü bildirimleri ve **Bekleyen** düğmesi bütün profilleri kapsar. Başka profildeki bir oturuma oradan (ya da bildirimden) geçince seçici o oturumun profiline döner.
- Sezon ve kullanım limitleri bütün profillerde ortaktır. Profil tanımlanmadıysa seçici görünmez. Profili silmek oturumlara dokunmaz.

## Görünüm

- **Temalar:** 12 tema: Agentinan, Dracula, Tokyo Night, Catppuccin Mocha, Nord, Gruvbox, One Dark, Rosé Pine, Solarized Dark, Monokai, Synthwave '84 ve GitHub Dark. Tema arayüzü, terminal renklerini, haritanın arka planını ve gezegen renklerini birlikte değiştirir.
- **Yazı boyutu:** **Ayarlar → Görüntü**'de tüm pencerenin yazı boyutu (%80–150; `Ctrl +`, `Ctrl -`, `Ctrl 0`) ve ayrıca terminallerin yazı boyutu (9–24 px; terminalin üstünde `Ctrl` + fare tekerleği).
