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
  havuza girer. Sen sadece "Çek" dersin. **Ayarlar anında uygulanır ve havuzu
  boşaltmaz** — anahtar kelime dahil (aşağıda)
- **İki çekiliş modu** — 🎲 klasik (ödül baştan belli) ve 🃏 kart seçme
  (kazanan kart seçer, ödül kartın arkasından çıkar) — (aşağıda)
- **Ödüller** — ayrı pencereden eşya bağlantısı + adet gir, ad ve görsel
  otomatik çekilir; kazanan ekranında ne kazandığı yazar (aşağıda)
- **Men etme** — katılımcı satırındaki `⊘` ile kişiyi çekilişten çıkarır;
  kalıcıdır ve hem Kick adını hem oyun nickini engeller
- **Yeniden dahil etme** — kazanan satırındaki `↩` ile o kişiyi tekrar
  çekilişe sokar (ödülü kayıtta kalır)
- **Ödül iptali** — kazanan satırındaki `✕` kazanma kaydını siler ve kişiyi
  çekilişe geri alır; iptal edilen kazanma bekleme süresini ve profil
  istatistiklerini de artık etkilemez
- **Slot makinesi** — isimler kayar, yavaşlar, kazanan ortadaki işaretçide
  durur. Şeritte yalnızca **o turda henüz kazanmamış** olanlar döner ve aynı
  isim yan yana gelmez
- **TXT dışa aktarım** — günün kazananları ödüle göre gruplanmış olarak (aşağıda)
- **Kelime + oyun nicki ile katılım** — `kutu Rionide` (aşağıda)
- Kazananın oyun profiline giden **ⓘ** butonu
- **Günlük kazanan listesi** — sağ sütun her çekiliş günü sıfırdan başlar;
  tüm geçmiş **📜 Geçmiş** penceresinde günlere ayrılmış olarak durur
- Tekrar kazanma engeli (son X gün içinde kazanan nickler çekilişe girmez)
- **Aynı turda tekrar kazanma yok, ertesi gün serbest** (aşağıda)
- Sadece aboneler + minimum abonelik ayı
- Abone hak çarpanı (aboneler havuzda N kez yer alır)
- Minimum takip süresi (gün) — varsayılan kapalı, açıksa panel gerekir
- **Çekiliş başına tek kazanan** — birden fazla ödül dağıtılacaksa çekiliş
  art arda tekrarlanır, aynı turda kazanan yeniden çıkmaz
- Kazanan onayı (varsayılan **kapalı**): açılırsa kazanan süre içinde chat'e
  yazmazsa yeniden çekilir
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
- Kelimeden **sonrasının tamamı** nick sayılır: `kutu Kral Ahmet` → `Kral Ahmet`
  (oyun nickleri boşluk içerebiliyor; sadece ilk kelimeyi almak farklı
  kişileri aynı sanıp ikincisini havuza sokmuyordu)
- Bu yüzden `kutu Rionide bol şans` → nick `Rionide bol şans` olur;
  katılımcılar kelimeden sonra sadece nicklerini yazmalı
- Nick **yazıldığı gibi** saklanır — listede, duyuruda ve dışa aktarımda
  katılımcının yazdığı hâliyle görünür
- **Karşılaştırma harf gözetmez:** `Rionide`, `rionide` ve `RIONIDE` aynı
  karakterdir. Aynı kural men listesi ve bekleme süresi için de geçerli, yani
  harf değiştirerek ikinci kez katılmak ya da menden kaçmak işe yaramaz.
  Türkçe `I/İ` çiftleri de eşitlenir (`IŞIK` = `Işık` = `ışık`); diğer Türkçe
  harfler ayırt edici kalır (`Şahin` ≠ `Sahin`)
- Kelimenin kendisi de büyük/küçük harf gözetmez: `KUTU Rionide` de geçerli
- Aynı oyun nickini iki farklı Kick hesabı giremez (ilk yazan sayılır)
- **Aynı kişi tekrar yazarsa son yazdığı nick geçerli olur** — nickini yanlış
  yazan kendi düzeltebilsin diye. Hak sayısı değişmez, sadece nick; eski nick
  serbest kalır. Nick başka bir hesapta ise değişiklik yapılmaz — yalnızca
  harf düzeltmesiyse (`rionide` → `Rionide`) kilit zaten kendisinde olduğu
  için geçer. Nicksiz mesaj (`kutu`) kayıtlı nicki silmez
- Çekiliş çekilirken (animasyon sırasında) havuz donuk: nick değiştirilemez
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

Sütunun altındaki **tarih kutusundan geçmiş bir gün seçilirse** sütun o güne
döner: başlık **Geçmiş Kazananlar** olur ve o tarihin kazananları listelenir
(TXT indirme bağlantısı da o güne bakar). Bugüne dönmek için tarihi bugüne
al. Geçmiş görünümde `↩` yoktur — "tekrar çekilişe sok" yalnızca o anki tur
için anlamlıdır; `✕` (ödül iptali) çalışmaya devam eder.

Üstteki **📜 Geçmiş** butonu ise tüm geçmişi tek pencerede günlere ayrılmış
olarak açar: her gün için kazanan sayısı, saatiyle birlikte kazananlar, ödül
görselleri ve o güne ait TXT indirme bağlantısı.

> Bot gece yarısını geçerse panel kendiliğinden yeni güne döner, yenilemene
> gerek yok. Geçmiş bir güne bakıyorsan ekran altından çekilmez.

## Çekiliş modları

Ayarlardaki **Çekiliş Modu** ile seçilir:

| Mod | Nasıl işler |
|---|---|
| 🎲 **Klasik** | Ödül baştan bellidir (aktif ödül). Çark döner, kazanan çıkar, ödül anında kayda geçer. |
| 🃏 **Kart seçme** | Ekranda kapalı kartlar durur. Çark döner, kazanan çıkar, **kazanan bir kart seçer**; yayıncı o karta tıklar, kart döner ve ödül ortaya çıkar. |

### Kart modu

Tahtayı **Tahtayı Kur** penceresinde sen kurarsın: her ödülün karşısına o
ödülden **kaç kart** olacağını yazarsın, altta toplam kart sayısı anlık
görünür.

> **Ödül listesindeki adet kart sayısı değildir.** `Topaz ×25` tek bir
> ödüldür — kazanana 25 Topaz verilir. Bir kart o ödülün tamamını taşır;
> aynı ödülden üç kart istiyorsan pencerede **3** yazarsın.

```
Topaz ×25          → 3 kart          Toplam 6 kart
Büyücü Sandığı ×4  → 2 kart          (her kart kendi ödülünün tamamını verir)
Doğa Jetonu ×2     → 1 kart
```

Boş kart yoktur; her kartın arkasında bir ödül vardır.

Akış:

1. **Tahtayı Kur** — hangi ödülden kaç kart olacağını seç; kartlar
   karıştırılıp kapalı dizilir (`board.json`)
2. **Çekilişi Çek** — çark döner, kazanan belli olur (ödül henüz yok)
3. **🃏 Kart Seçsin** — tahta açılır, başlıkta "X kart seçiyor" yazar
4. Kazanan chat'te kart numarasını söyler, **yayıncı o karta tıklar**
5. Kart animasyonla döner, ödül ortaya çıkar ve kazananın kaydına işlenir

> **Kapalı kartların ödülü panele hiç gönderilmez.** Tarayıcıda dursaydı
> yayında (devtools, kaynak görüntüleme) sızabilirdi; sunucu yalnızca açılan
> kartın ödülünü yollar.

Tahta çekilişler arası kalıcıdır: her kazanan bir kart açar, kartlar azalır.
Yeni tahta kurmak eskisini tamamen sıfırlar.

### Oyunlar sahnesi (localhost:3001)

Ana panelden bağımsız, yayında gösterilecek ayrı ekran. Bot açılınca
kendiliğinden <http://localhost:3001> adresinde başlar (port: `.env` →
`KART_PORT`); tek başına `npm run kart` ile de çalışır.

**İlk ekran oyun menüsüdür.** Kart seçme oyunu burada **Tüm Kart Nadirleri**
adıyla durur; **+ Yeni oyun** ile kendi ödülleri ve tahtası olan başka oyunlar
eklenir. Oyunun üstüne gelince ✎ (yeniden adlandır) ve 🗑 (sil) çıkar. Oyunun
içinde sol alttaki **←** menüye döner. Açık oyun adres çubuğunda durur
(`#oyun/…`), sayfa yenilenince aynı oyun açılır.

**Hafıza:** oyunlar, ödülleri ve tahtaları (hangi kart açık, hangisinin
arkasında ne var) `kart-oyunlari.json` dosyasında saklanır. Sayfa yenilense,
tarayıcı verisi silinse, başka tarayıcıdan açılsa ya da bot yeniden başlasa da
kaybolmaz. Kayıt sürüm numaralıdır: iki sekme açıksa biri diğerinin
değişikliğini sessizce ezmez, eski sekme güncel hali yükler.

> İlk sürümde ödüller yalnızca tarayıcıda duruyordu. Her tarayıcı bu eski
> kaydı ilk açılışta bir kez **Tüm Kart Nadirleri** oyununa aktarır; hiçbir
> oyunun üzerine yazmaz, eski kayıt da yedek olarak yerinde kalır.

Kart oyununun akışı: klasik çekilişte kart kazanan kişi → 3001'e geç → kişi
bir numara söyler → karta tıkla → kart ortada büyüyüp döner, ödül görünür →
tıklayınca tahtaya döner ve açık kalır.

- Kart arkasında Dragons War logosu (`kart-sahnesi/logo.webp`) ve altında numara var
- **⚙ Ödüller** — ana paneldeki gibi eşya bağlantısı + adet girip **Çek**
  ile ad ve görsel otomatik gelir (ana ödül listesine yazılmaz). Her satır bir
  ödül + kaç kart olacağı; "Ana paneldeki ödüllerden ekle" ile ana listedeki
  ödüller (görseliyle) tek tıkla eklenir. "Tahtayı kur ve karıştır" kartları dağıtır
- **🔀 Karıştır** — yalnızca kapalı kartları ortada toplayıp karıştırır ve
  yeniden dağıtır; açık kartlar yerinde kalır
- **↺ Hepsini kapat** — tüm kartları kapatıp baştan karıştırır
- Numara kartın yerine aittir; karıştırınca değişen arkasındaki ödüldür.
  Kapalı kartın ödülü açılana kadar sayfaya yazılmaz

Ana sistemin hiçbir kaydına (kazananlar, `board.json`, ödüller) yazmaz.
Kod: `src/kart-sunucu.js` ve `kart-sahnesi/`.

## Ayarlar havuzu boşaltmaz

Hiçbir ayar değişikliği katılımcı listesini silmez — **anahtar kelime dahil**.
Çekilişin ortasında "sadece aboneler" moduna geçebilir, çarpanı değiştirebilir
ya da kelimeyi düzeltebilirsin: mevcut havuz yerinde kalır, yeni kurala
uymayanlar listeden düşer, sistem kaldığı yerden devam eder.

Kelimeyi değiştirdiğinde eski havuz durur; **yeni kelimeyle** yazanlar da
üzerine eklenir. Havuzu boşaltmanın tek yolu **Sıfırla** düğmesidir.

## Tekrar kazanma

İki ayrı fren var:

**1. Tur içi engel (her zaman açık).** Bir çekilişte kazanan, aynı havuzdan
tekrar çekilmez — arka arkaya çekilişlerde aynı kişi üst üste çıkmasın diye.
Bu işaret **gün değişince kendiliğinden düşer**: dün kazanan bugün yeniden
çekilişe girer, bot kapatılmasa ve sıfırlanmasa bile. Gece yarısını geçmek
yeter, 24 saat beklemek gerekmez.

> Gün değişiminde **havuz boşalmaz**, yalnızca kazanma işareti düşer —
> gece yarısını geçen bir çekiliş yarıda katılımcılarını kaybetmesin diye.
> Havuzu temizlemek için **Sıfırla** ya da anahtar kelimeyi değiştir.

**2. Tekrar Kazanma Engeli (ayar, varsayılan 0 = kapalı).** Son N gün içinde
kazanmış **oyun nickleri** çekilişten elenir. Sayaç **takvim günü** sayar,
24 saat değil: dün 23:00'te kazanan bugün 01:00'de "1 gün önce kazanmış"
olur. Yani `1 gün`, "bugün kazanan yarın tekrar girebilir" demektir.

## Katılımcı profili

Listelerdeki (katılımcılar, kazananlar, men edilenler, geçmiş) **isme
tıklayınca** o kişinin profili açılır:

- Oyun nicki ve o karakteri oynadığı Kick hesapları — nick değiştirse de
  aynı karakter olarak tanınır
- Katıldığı çekiliş sayısı, kazandığı çekiliş sayısı, kazanma oranı
- Ne kadardır kazanamadığı — aynı gün kazandıysa saat ("3 saattir"), gün
  geçtiyse gün ("5 gündür")
- Kazandığı ödüllerin toplamı (aynı ödülden kaç kez, toplam kaç adet) ve
  tarihiyle birlikte kazanma geçmişi
- Şu an havuzda mı, bu turda kazandı mı, menli mi, abone mi

**Ölçü birimi gündür:** bir yayında arka arkaya on çekiliş yapılsa da o gün
**bir** katılım sayılır; aynı gün iki kez kazanan da **bir** kez kazanmış
sayılır. Böylece çok çekiliş yapılan bir gün oranı bozmaz. Ödül geçmişi ise
tüm kayıtları tek tek gösterir (`prizeCount`).

Katılım `stats.json` dosyasında tutulur ve her çekilişte işlenir: çekiliş
anında havuzda olan herkes o günü katılmış sayılır.

> Kazanma oranı yalnızca sayacın gördüğü çekilişleri kapsar. Katılım sayacı
> kazanan kaydından sonra eklendiği için daha eski kazanmalar orana girmez;
> "kazandığı çekiliş günü" sayısı ise tüm geçmişi gösterir.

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

## Temalar

Sağ üstteki **⚙** düğmesiyle açılan panelden (kayıt ve men listesinin
bulunduğu bölüm) **🎨 Tema** alanından seçilir. Seçim anında uygulanır ve
tarayıcıda (`localStorage`) saklanır; panel her açılışta aynı temayla gelir.

| Tema | Görünüm |
|---|---|
| **Kick** (varsayılan) | Karanlık panel, yeşil vurgu — [public/style.css](public/style.css) |
| **Oyun Harmanı** | Altın çerçeve, kırmızı bayrak başlıklar, parşömen listeler — [public/theme-oyun.css](public/theme-oyun.css) |

"Oyun Harmanı" oyunun altın/parşömen dünyasını Kick panelinin karanlık
yüzüyle birleştirir: kabuk, ayarlar ve butonlar koyu kalır; listeler, çekiliş
sahnesi ve pencereler parşömen zemine geçer.

### Yeni tema eklemek

1. `public/theme-<ad>.css` yaz, **tüm kuralları** `[data-theme="<ad>"]` ile
   kapsa (`:root` altındaki değişkenler dahil)
2. [index.html](public/index.html) içine `<link>` ekle
3. [app.js](public/app.js) içindeki `TEMALAR` dizisine bir satır ekle

Tema dosyası çoğunlukla **değişken tanımından ibarettir**: `:root` koyu paleti
tanımlar, tema dosyası onu ezer. "Oyun Harmanı" ayrıca `.box`, `.modal-card`
ve `.log-cols > div` içinde aynı değişkenleri parşömen değerleriyle yeniden
tanımlar — bu yüzden liste, buton, girdi kuralları tek tek elden geçirilmeden
iki yüzeyde de doğru renge oturur.

> Renk eklerken `var(--…)` kullan, sabit hex yazma — yoksa açık zeminli bir
> temada okunmayan yazı çıkar. Parşömen tonları WCAG AA (4.5:1) geçecek
> şekilde koyu seçildi; `--green` orada parlak Kick yeşili değil koyu
> yeşildir.

## Testler

```bash
npm test
```

Bağımlılık yok, Node'un kendi test koşucusu (`node --test`) kullanılıyor.
Kapsam: nick ayrıştırma, havuz kuralları (aynı nicki iki kişi yazarsa, nick
düzeltme, men, ayar değişimi), çekiliş/bekleme süresi/kazanan onayı, kalıcı
kayıtlar ve dışa aktarım. Testler `KICK_DATA_DIR` ile geçici dizine
yazar — gerçek `winners.json` / `banned.json` dosyalarına dokunmaz.

Kapsam dışı: Pusher bağlantısı, OAuth, ödül sayfası kazıma, takip süresi
kontrolü (ağ gerektiriyor) ve panel arayüzü.

| Dosya | Kapsam |
|---|---|
| [tests/parse.test.js](tests/parse.test.js) | Mesajdan nick çıkarma, nick normalleştirme |
| [tests/pool.test.js](tests/pool.test.js) | Katılım, nick çakışması, düzeltme, men, ayarlar |
| [tests/draw.test.js](tests/draw.test.js) | Çekiliş, bekleme süresi, kazanan onayı |
| [tests/profile.test.js](tests/profile.test.js) | Katılım sayacı ve profil birleştirme |
| [tests/stores.test.js](tests/stores.test.js) | Men listesi ve kazanan kaydı (diske yazan) |
| [tests/export.test.js](tests/export.test.js) | Kazanan listesi dışa aktarımı |
| [tests/slot.test.js](tests/slot.test.js) | Çark şeridi (yan yana tekrar, kazananın yeri) |
| [tests/board.test.js](tests/board.test.js) | Kart tahtası ve ödülün kayda işlenmesi |

## Dosyalar

| Dosya | Görev |
|---|---|
| [src/index.js](src/index.js) | Parçaları bağlar, yaşam döngüsü |
| [src/chat-client.js](src/chat-client.js) | Pusher WS, reconnect, mesaj normalizasyonu |
| [src/giveaway.js](src/giveaway.js) | Filtreler, ağırlıklı havuz, çekiliş, onay |
| [src/browser-proxy.js](src/browser-proxy.js) | Cloudflare'a takılan istekleri panele yaptırır |
| [src/channel-cache.js](src/channel-cache.js) | chatroom_id'yi diske yazar, panel bağımlılığını kaldırır |
| [src/winner-log.js](src/winner-log.js) | Kalıcı kazanan kaydı (oyun nicki anahtarlı) |
| [src/stats.js](src/stats.js) | Katılım sayacı — kim kaç çekilişe girdi |
| [src/board.js](src/board.js) | Kart tahtası (kart modu) — ödülleri kartlara dağıtır |
| [src/profile.js](src/profile.js) | Profil özeti (kayıt + sayaç + canlı durum) |
| [src/nick.js](src/nick.js) | Oyun nicki normalleştirme ve eşleştirme |
| [src/json-file.js](src/json-file.js) | Sıraya dizilmiş atomik JSON yazma |
| [src/prize-scraper.js](src/prize-scraper.js) | Eşya sayfasından ad + görsel çıkarır |
| [src/prize-store.js](src/prize-store.js) | Kalıcı ödül listesi ve aktif ödül |
| [src/ban-store.js](src/ban-store.js) | Kalıcı men listesi |
| [public/slot.js](public/slot.js) | Slot makinesi animasyonu |
| [src/kick-api.js](src/kick-api.js) | Kick uçları (resmi + gayriresmi) |
| [src/server.js](src/server.js) | HTTP + SSE + kontrol API'si |
| [src/oauth.js](src/oauth.js) | OAuth 2.1 PKCE akışı ve token yenileme |
| [public/theme-oyun.css](public/theme-oyun.css) | "Oyun Harmanı" teması (data-theme ile kapsanmış) |
| [public/](public/) | Kontrol paneli ve çark animasyonu |

## Uyarı

Gayriresmi uçlar dokümante değil ve Kick tarafından habersiz değiştirilebilir.
Bu proje Kick.com ile ilişkili değildir.
