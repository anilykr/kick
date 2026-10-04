import { getChannel, postChatMessage } from './kick-api.js';
import { KickChatClient } from './chat-client.js';
import { Giveaway } from './giveaway.js';
import { BrowserProxy } from './browser-proxy.js';
import { loadChannel, saveChannel } from './channel-cache.js';
import { WinnerLog } from './winner-log.js';
import { PrizeStore } from './prize-store.js';
import { BanStore } from './ban-store.js';
import { ParticipationStats } from './stats.js';
import { Board } from './board.js';
import { createServer } from './server.js';
import { getAccessToken } from './oauth.js';
import { startKartServer } from './kart-sunucu.js';

// Kanal sabit; .env ile gerekirse degistirilebilir.
const DEFAULT_CHANNEL = 'rionide';

const CHANNEL = process.env.KICK_CHANNEL || DEFAULT_CHANNEL;
const PORT = Number(process.env.PORT ?? 3000);
const ANNOUNCE = process.env.ANNOUNCE_WINNER === 'true';
// Kazananin oyun profiline giden link. {nick} yerine oyun nicki konur.
const PROFILE_URL =
  process.env.PROFILE_URL_TEMPLATE || 'https://dwar.gen.tr/user_info.php?nick={nick}';

/** Panelin snapshot'ta gordugu canli sunucu durumu. */
const context = {
  slug: CHANNEL,
  channel: null,
  connection: { state: 'waiting-panel', detail: null },
  announce: ANNOUNCE,
  profileUrl: PROFILE_URL,
  // Sutun her cekilis gunu sifirdan baslasin; tum gecmis /api/history'de.
  todayWinners: [],
  prizes: [],
  activePrizeId: null,
  banned: [],
};

const winnerLog = new WinnerLog();
await winnerLog.load();
context.todayWinners = winnerLog.onDay();

const prizes = new PrizeStore();
await prizes.load();
context.prizes = prizes.list();
context.activePrizeId = prizes.activeId;

const bans = new BanStore();
await bans.load();
context.banned = bans.list();

const stats = new ParticipationStats();
await stats.load();

const board = new Board();
await board.load();
context.board = board.state();

console.log(
  `📒 kazanan: ${winnerLog.size} kayit | odul: ${prizes.list().length} | ` +
    `men: ${bans.list().length} | katilimci: ${stats.size}`,
);

const proxy = new BrowserProxy();
const giveaway = new Giveaway(
  proxy,
  winnerLog,
  // Kart modunda odul cekiliste degil, kazanan kart actiginda belli oluyor;
  // kayit once odulsuz yazilir, kart acilinca odul islenir.
  () => (giveaway.settings.mode === 'cards' ? null : prizes.active),
  (user, nick) => bans.isBanned(user, nick),
  stats,
);

// Kalici kayit degistikce panelin gunluk listesi guncel kalsin.
giveaway.on('update', (e) => {
  if (e.type === 'winner-logged') context.todayWinners = winnerLog.onDay();
});
const { server, broadcast } = createServer({
  giveaway,
  proxy,
  context,
  prizes,
  bans,
  winnerLog,
  stats,
  board,
  onManualChannel: applyManualChannel,
});

let chat = null;

function connectChat(channel, { fromCache = false } = {}) {
  context.channel = channel;
  giveaway.channelSlug = channel.slug;
  console.log(
    `✅ ${channel.username} (chatroom ${channel.chatroomId})${fromCache ? ' [onbellek]' : ''}`,
  );
  broadcast({ type: 'channel', channel });

  chat = new KickChatClient(channel.chatroomId);
  chat.on('message', (msg) => giveaway.handleMessage(msg));
  chat.on('status', ({ state, detail }) => {
    context.connection = { state, detail: detail ?? null };
    const label = { connecting: '🔄 baglaniyor', connected: '✅ chat bagli', disconnected: '⚠️  koptu' };
    console.log(`${label[state] ?? state}${detail ? ` (${detail})` : ''}`);
    broadcast({ type: 'connection', ...context.connection });
  });
  chat.connect();
}

/**
 * Elle girilen chatroom_id ile baglanir. Panelin "elle gir" kutusu ve
 * .env'deki KICK_CHATROOM_ID bu yolu kullanir.
 *
 * Girdi ham sayi olabilir ya da kick.com/api/v2/channels/<slug> ciktisinin
 * tamami yapistirilmis olabilir; ikisini de kabul ediyoruz.
 */
async function applyManualChannel(input) {
  let chatroomId = null;
  let broadcasterUserId;
  let username;

  if (typeof input === 'object' && input !== null) {
    chatroomId = input.chatroom?.id ?? input.chatroomId ?? null;
    broadcasterUserId = input.user_id ?? input.broadcasterUserId;
    username = input.user?.username ?? input.username;
  } else {
    const digits = String(input).match(/\d+/);
    if (digits) chatroomId = Number(digits[0]);
  }

  if (!Number.isFinite(Number(chatroomId)) || Number(chatroomId) <= 0) {
    throw new Error('gecerli bir chatroom id bulunamadi');
  }

  const channel = {
    slug: CHANNEL,
    channelId: null,
    chatroomId: Number(chatroomId),
    broadcasterUserId: broadcasterUserId ?? null,
    username: username ?? CHANNEL,
  };

  chat?.disconnect();
  await saveChannel(channel);
  connectChat(channel);
  return channel;
}

/**
 * chatroom_id'yi veren uc Cloudflare arkasinda ve Node'dan cagrilamiyor.
 * Deger kanal basina sabit oldugu icin bir kez cozup onbellege aliyoruz;
 * sonraki aciliklarda dogrudan basliyoruz.
 *
 * Sirasiyla: onbellek -> .env -> panel uzerinden otomatik -> elle giris.
 */
const cached = await loadChannel(CHANNEL);
const envChatroomId = process.env.KICK_CHATROOM_ID?.trim();

if (cached) {
  connectChat(cached, { fromCache: true });
} else if (envChatroomId) {
  console.log(`ℹ️  chatroom id .env dosyasindan alindi.`);
  await applyManualChannel(envChatroomId);
} else {
  console.log(`ℹ️  "${CHANNEL}" ilk kez calistiriliyor, chatroom id gerekli.`);

  // Otomatik cozumlemeyi surec basina BIR KEZ deniyoruz. Aksi halde panel
  // her yenilendiginde kick.com'a yeni bir istek giderdi; basarisiz istekler
  // Cloudflare'in IP tehdit skorunu yukselttigi icin bu hizla ise yarar bir
  // sey yapmadan zarar veren bir dongu olur.
  let autoResolveTried = false;

  proxy.on('panel-connected', async () => {
    if (context.channel || autoResolveTried) return;
    autoResolveTried = true;

    console.log(`🔎 "${CHANNEL}" kanali araniyor (panel uzerinden, tek deneme)...`);
    try {
      const channel = await getChannel(CHANNEL, proxy);
      await saveChannel(channel);
      connectChat(channel);
    } catch (err) {
      // Kick bu uca CORS acmiyor ya da Cloudflare challenge donuyor olabilir.
      // Panel bu durumda elle giris kutusunu gosterir.
      console.error(`❌ Otomatik cozumleme basarisiz: ${err.message}`);
      console.error(`   Panelden elle gir, ya da .env'e KICK_CHATROOM_ID ekle.`);
      console.error(`   Deger: https://kick.com/api/v2/channels/${CHANNEL} -> chatroom.id`);
      broadcast({ type: 'channel-manual-needed', slug: CHANNEL, detail: err.message });
    }
  });
}

// Duyuru resmi API uzerinden gider; okuma tarafiyla ilgisi yok, yetki
// yoksa cekilis sessizce calismaya devam eder.
giveaway.on('announce', async (text) => {
  if (!ANNOUNCE) return;
  try {
    const token = await getAccessToken();
    if (!token) {
      console.warn('⚠️  ANNOUNCE_WINNER acik ama yetki yok. Once: npm run auth');
      return;
    }
    await postChatMessage(token, {
      content: text,
      broadcasterUserId: context.channel?.broadcasterUserId,
      type: 'bot',
    });
    console.log(`💬 ${text}`);
  } catch (err) {
    console.error(`❌ Duyuru gonderilemedi: ${err.message}`);
    broadcast({ type: 'warning', message: `Duyuru gonderilemedi: ${err.message}` });
  }
});

server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE') throw err;
  // Genelde bot zaten baska bir pencerede acik; yigin izi yerine ne yapilacagini soyle.
  console.error(`\n❌ ${PORT} portu kullanımda — bot büyük ihtimalle başka bir pencerede zaten açık.`);
  console.error('   Önce o pencereyi kapat, sonra yeniden başlat.\n');
  process.exit(1);
});

server.listen(PORT, () => {
  console.log(`\n🎁 Kontrol paneli: http://localhost:${PORT}\n`);
});

// Ayri kart secme sahnesi; ana panelle yalnizca odul listesini (salt okunur) paylasiyor.
const kartServer = startKartServer();

const shutdown = () => {
  console.log('\nkapatiliyor...');
  chat?.disconnect();
  kartServer.close();
  server.close(() => process.exit(0));
  // Acik SSE baglantilari yuzunden server.close() bekleyebilir.
  setTimeout(() => process.exit(0), 1000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
