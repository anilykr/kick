# Kick Çekiliş Botu

Kick.com chat'inden katılımcı toplayıp kazanan çeken bot. Node.js backend +
çark animasyonlu web paneli. **Sıfır npm bağımlılığı** — Node 22+ içindeki
`fetch` ve `WebSocket` yeterli.

## Çalıştırma

**`baslat.bat`** dosyasına çift tıkla — botu başlatır ve paneli tarayıcıda
otomatik açar. Kapatmak için pencereyi kapat veya `Ctrl+C`.

Terminalden:

```bash
npm start
```

Panel: <http://localhost:3000>

Kanal `rionide` olarak sabit (`.env` içindeki `KICK_CHANNEL` ile değişir).

**İlk çalıştırmada** chat bağlantısı panel açılınca kurulur — `chatroom_id`
sadece tarayıcıdan alınabiliyor (nedeni aşağıda). Değer `.channel-cache.json`
dosyasına yazıldığı için **sonraki açılışlarda panel beklenmez**, bot
doğrudan chat'e bağlanır.

## Özellikler

- **Başlat butonu yok** — bot chat'i sürekli dinler, anahtar kelimeyi yazan
  havuza girer. Sen sadece "Çek" dersin. Ayarlar anında uygulanır; kelimeyi
  değiştirmek yeni çekiliş başlatır.
- **Ödüller** — ayrı pencereden eşya bağlantısı + adet gir, ad ve görsel
  otomatik çekilir; kazanan ekranında ne kazandığı yazar (aşağıda)
- **Men etme** — katılımcı satırındaki `⊘` ile kişiyi çekilişten çıkarır;
  kalıcıdır ve hem Kick adını hem oyun nickini engeller
- **Yeniden dahil etme** — kazanan satırındaki `↩` ile o kişiyi tekrar
  çekilişe sokar
- **Slot makinesi** — isimler kayar, yavaşlar, kazanan ortadaki işaretçide durur
- **TXT dışa aktarım** — günün kazananları ödüle göre gruplanmış olarak (aşağıda)
- **Kelime + oyun nicki ile katılım** — `kutu Rionide` (aşağıda)
- Kazananın oyun profiline giden **ⓘ** butonu
- **Günlük kazanan listesi** — sağ sütun her çekiliş günü sıfırdan başlar;
  tüm geçmiş **📜 Geçmiş** penceresinde günlere ayrılmış olarak durur
- Tekrar kazanma engeli (son X gün içinde kazanan nickler çekilişe girmez)
- Sadece aboneler + minimum abonelik ayı
- Abone hak çarpanı (aboneler havuzda N kez yer alır)
- Minimum takip süresi (gün) — varsayılan kapalı, açıksa panel gerekir
- Çoklu kazanan, aynı kişi iki kez çıkmaz
- Kazanan onayı (varsayılan **kapalı**): açılırsa kazanan süre içinde chat'e
  yazmazsa yeniden çekilir
- Çark animasyonu (≤24 katılımcı) veya isim kaydırma (kalabalık listelerde)
- Kazananı chat'e otomatik duyurma (opsiyonel, OAuth gerekir)

## Oyun nicki mantığı

Çekiliş Kick hesabına değil **oyun karakterine** yapılıyor. Katılımcı chat'e
kelimeyi ve yanına oyun nickini yazar:

```
kutu Rionide
└┬─┘ └──┬──┘
 │      └── oyun nicki → ödül buraya, profil linki bundan kurulur
 └── katılım kelimesi
```

- `kutucuk Rionide` **eşleşmez** — kelimeden sonra boşluk şart
- `kutu Rionide bol şans` → nick `Rionide`, gerisi yok sayılır
- Aynı oyun nickini iki farklı Kick hesabı giremez (ilk yazan sayılır)
- "Oyun nicki zorunlu" kapatılırsa nicksiz katılım da kabul edilir

Profil adresi `.env` içindeki `PROFILE_URL_TEMPLATE` ile belirlenir,
varsayılan `https://dwar.gen.tr/user_info.php?nick={nick}`.

Kazananlar `winners.json` dosyasında **oyun nicki** anahtarıyla tutulur —
kişi Kick hesabını değiştirse bile aynı karakter olarak tanınır.

## Ödüller

Üstteki **🎁 Ödüller** butonu ayrı bir pencere açar. Eşya bağlantısını ve
adedi gir:

```
https://dwar.gen.tr/artifact_info.php?artikul_id=25596       ×45
https://dwar.gen.tr/artifact_info.php?artifact_id=194402633  ×1
```

Her iki bağlantı biçimi de çalışır (`artikul_id` eşya türü, `artifact_id`
tekil eşya). Sayfadan **ad** (`<title>`) ve **görsel** (eşyanın `background`
niteliği) çekilir, ödül listeye eklenir ve aktif olur. Adet, oyundaki envanter
görünümüyle aynı şekilde **görselin sol altında** sarı olarak yazar.

Liste `prizes.json` dosyasında kalıcı; birden fazla ödül ekleyebilirsin.
Satıra tıklayarak aktif ödülü değiştirir, adet kutusundan sayıyı düzeltir,
`×` ile silersin.

Ödül **çekiliş anında sabitlenir**: sonradan başka bir ödüle geçsen bile
geçmiş kazananların ne kazandığı değişmez. Kazanan ekranında ve kazananlar
listesinde ödülün görseli görünür, chat duyurusunda `{prize}` değişkeniyle
kullanılabilir.

> Oyun sitesi Cloudflare arkasında değil — bu istekler Node'dan doğrudan
> gidiyor, panel proxy'sine gerek yok.

## Mimari

```
Kick chat ──(Pusher WS)──► Node ──(SSE)──► Panel
                            │               │
                            └──(proxy)──────┘  kick.com/api/v2
                            │
                            └──(REST)──► api.kick.com  kazanan duyurusu
```

### Chat neden Pusher'dan okunuyor?

Kick'in resmi API'sinde chat **okuma** için bir REST ucu yok. Resmi yol
`chat.message.sent` webhook aboneliği ve bu public HTTPS adresi (ngrok vb.)
+ OAuth gerektiriyor. Resmi WebSocket için açılmış istekler
([#20](https://github.com/KickEngineering/KickDevDocs/issues/20),
[#64](https://github.com/KickEngineering/KickDevDocs/issues/64)) hâlâ
karşılanmadı.

Bunun yerine Kick'in kendi arayüzünün kullandığı public Pusher uygulamasına
bağlanıyoruz — kimlik doğrulama gerekmiyor, `subscribe` isteğinde `auth`
alanı boş geçiliyor. Dokümante değil; Kick app key'i ara sıra değiştiriyor.

### Panel ne zaman gerekli?

İki bilgi sadece `kick.com/api/v2` üzerinden alınabiliyor:

| Bilgi | Nereden | Resmi API'de var mı | Panel gerekir mi |
|---|---|---|---|
| `chatroom_id` (Pusher kanalı için şart) | `/channels/{slug}` | ❌ | sadece ilk kez |
| Takip süresi | `/channels/{slug}/users/{user}` | ❌ | özellik açıksa her çekilişte |

Bu uçlar Cloudflare arkasında ve **Node'dan gelen isteği TLS parmak izinden
tanıyıp 403 dönüyor** — tarayıcı başlıklarını taklit etmek işe yaramıyor
(denendi). Tarayıcı ise aynı ucu sorunsuz çağırabiliyor, çünkü Kick bu uçlara
CORS açıyor.

Çözüm: bu istekleri açık olan panele yaptırıyoruz. Node isteği SSE ile panele
yollar, panel `fetch` eder, sonucu `POST /api/proxy-result` ile döndürür
([browser-proxy.js](src/browser-proxy.js)).

`chatroom_id` kanal başına sabit olduğu için ilk çözümden sonra
`.channel-cache.json` dosyasına yazılıyor ve bir daha sorulmuyor
([channel-cache.js](src/channel-cache.js)). Takip süresi şartı kapalıysa
(varsayılan) bot bundan sonra panelsiz de çalışır.

> Takip süresi şartı, chat zaten takipçilere kısıtlıysa gereksizdir —
> o durumda kapalı bırak, bot tamamen bağımsız çalışsın.

### Takip kontrolü neden çekilişten sonra?

Takip süresi ucu her katılımcı için çağrılırsa 500 kişilik bir chat'te 500
istek eder. Bunun yerine sadece çekilişten çıkan **aday** için sorgulanıyor;
aday elenirse havuzdan çıkarılıp yeniden çekiliyor
([giveaway.js](src/giveaway.js)).

## Kazananlar ve geçmiş

Sağ sütun (**Bugünün Kazananları**) yalnızca o günün kazananlarını gösterir —
her çekiliş günü sıfırdan başlar. Hiçbir şey silinmez; tüm kayıtlar
`winners.json` dosyasında durur.

Üstteki **📜 Geçmiş** butonu tüm geçmişi günlere ayrılmış olarak açar: her
gün için kazanan sayısı, saatiyle birlikte kazananlar, ödül görselleri ve o
güne ait TXT indirme bağlantısı.

> Bot gece yarısını geçerse panel kendiliğinden yeni güne döner, yenilemene
> gerek yok.

## Kazananları dışa aktarma

Kazananlar sütununun altındaki tarih kutusundan günü seç, **⬇ TXT indir**
de. Çıktı ödüle göre gruplanır ve altına **oyun nickleri** yazılır — liste
doğrudan oyunda dağıtım için kullanılabilsin diye:

```
Topaz x45
Rionide
Sinsirella
G4LYUM

İçerik Kutusu 1
LimitYok
Yuhan
```

- Ödüller kazanıldıkları sırayla listelenir, aynı ödül tekrar çıkarsa aynı
  başlığın altına eklenir
- Adet 1 ise `x1` yazılmaz
- Ödülsüz çekilişler `Ödülsüz` başlığı altında toplanır
- Gün filtresi **yerel saate** göre çalışır (UTC'ye göre değil, gece yarısı
  civarı kayma olmasın diye)

Tüm geçmişi almak için adres çubuğunda `?day=all` kullanılabilir:
<http://localhost:3000/api/export.txt?day=all>

## Sorun giderme

### "Kanal bilgisi alınamadı: Failed to fetch"

Tarayıcı `kick.com/api/v2` isteğini yapamadı. İki sebebi olabilir: Kick bu uca
CORS açmıyor, ya da Cloudflare challenge dönüyor (challenge yanıtında CORS
başlığı olmadığı için `fetch` aynı hatayı verir).

Panel bu durumda **elle giriş kutusu** açar. Yapılacak:

1. <https://kick.com/api/v2/channels/rionide> adresini yeni sekmede aç
   (adres çubuğundan normal gezinme — Cloudflare buna takılmaz)
2. Çıkan JSON'da `"chatroom"` içindeki `"id"` değerini kopyala
3. Panele yapıştır ve **Kaydet**

Tek seferlik: değer `.channel-cache.json` dosyasına yazılır. İstersen
`.env` içindeki `KICK_CHATROOM_ID` alanına da yazabilirsin.

> JSON'un tamamını da yapıştırabilirsin, `chatroom.id` otomatik ayıklanır.

### Kanalı değiştirdim, eski kanala bağlanıyor

`.channel-cache.json` dosyasını sil.

### Konsolda sürekli "koptu (kod 1000)" görüyorum

Bu düzeltildi. Sebebi Kick değil bizim koddu: Pusher sessizlik eşiği
dolduğunda bağlantıyı doğrudan kapatıyorduk. Yayın kapalıyken chat sessiz
olduğu için bu her iki dakikada bir kopma/yeniden bağlanma döngüsü
yaratıyordu.

Artık Pusher'ın kuralı uygulanıyor: eşik dolunca önce `pusher:ping`
gönderiliyor, pong (ya da herhangi bir mesaj) gelirse bağlantı canlı
sayılıyor. Yalnızca pong 30 saniye içinde gelmezse kapatılıp yeniden
bağlanılıyor. Eşik süresi de sabit değil, Pusher'ın `connection_established`
içinde bildirdiği değer kullanılıyor.

### Kick'te ara ara "oturum kapandı / sayfa yok" görüyorum

Bot bununla ilgili değil: **çalışırken `kick.com`'a hiç istek atmıyor.**
Chat okuma `ws-us2.pusher.com` üzerinden gidiyor, `chatroom_id` diskte.

Yine de başarısız isteklerin Cloudflare'ın IP skorunu yükseltmemesi için iki
fren var: otomatik kanal çözümlemesi **süreç başına bir kez** denenir (panel
yenilendikçe tekrar denemez), ve iki `kick.com` isteği arasında en az 3 saniye
bırakılır. Takip süresi şartını kapalı tutarsan bot `kick.com`'a hiç
dokunmaz.

## Kazananı chat'e duyurma (opsiyonel)

Yazma tarafı resmi API ile yapılıyor, OAuth 2.1 + PKCE gerekiyor:

1. kick.com → Settings → Developer → Create App
2. Redirect URL: `http://localhost:3000/oauth/callback`
3. `.env` içine `KICK_CLIENT_ID` / `KICK_CLIENT_SECRET` yaz,
   `ANNOUNCE_WINNER=true` yap
4. `npm run auth` → tarayıcıda onayla

Token `.tokens.json` dosyasına yazılır ve süresi dolunca otomatik yenilenir.
Yetki yoksa çekiliş yine çalışır, sadece duyuru gönderilmez.

## Dosyalar

| Dosya | Görev |
|---|---|
| [src/index.js](src/index.js) | Parçaları bağlar, yaşam döngüsü |
| [src/chat-client.js](src/chat-client.js) | Pusher WS, reconnect, mesaj normalizasyonu |
| [src/giveaway.js](src/giveaway.js) | Filtreler, ağırlıklı havuz, çekiliş, onay |
| [src/browser-proxy.js](src/browser-proxy.js) | Cloudflare'a takılan istekleri panele yaptırır |
| [src/channel-cache.js](src/channel-cache.js) | chatroom_id'yi diske yazar, panel bağımlılığını kaldırır |
| [src/winner-log.js](src/winner-log.js) | Kalıcı kazanan kaydı (oyun nicki anahtarlı) |
| [src/prize-scraper.js](src/prize-scraper.js) | Eşya sayfasından ad + görsel çıkarır |
| [src/prize-store.js](src/prize-store.js) | Kalıcı ödül listesi ve aktif ödül |
| [src/ban-store.js](src/ban-store.js) | Kalıcı men listesi |
| [public/slot.js](public/slot.js) | Slot makinesi animasyonu |
| [src/kick-api.js](src/kick-api.js) | Kick uçları (resmi + gayriresmi) |
| [src/server.js](src/server.js) | HTTP + SSE + kontrol API'si |
| [src/oauth.js](src/oauth.js) | OAuth 2.1 PKCE akışı ve token yenileme |
| [public/](public/) | Kontrol paneli ve çark animasyonu |

## Uyarı

Gayriresmi uçlar dokümante değil ve Kick tarafından habersiz değiştirilebilir.
Bu proje Kick.com ile ilişkili değildir.
