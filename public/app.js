import { Slot } from './slot.js';

const $ = (id) => document.getElementById(id);

const state = {
  participants: [],
  winners: [],
  todayWinners: [],
  prizes: [],
  activePrizeId: null,
  banned: [],
  wonThisRound: [],
  phase: 'collecting',
  animating: false,
  // Onay bekleyen kazanan; kayda gecmedigi icin listede ayri gosteriliyor.
  claimWinner: null,
  // Sag sutunun gosterdigi gun ve (gecmis gun secilmisse) o gunun kayitlari.
  viewDay: new Date().toLocaleDateString('sv-SE'),
  dayWinners: [],
  // Kart modu: tahta durumu ve kart secmeyi bekleyen kazanan.
  board: { total: 0, revealed: 0, cards: [] },
  cardPicker: null,
  profileUrl: 'https://dwar.gen.tr/user_info.php?nick={nick}',
};

/** Oyun nickinden profil adresi — Kick adindan DEGIL. */
const profileLink = (nick) => state.profileUrl.replaceAll('{nick}', encodeURIComponent(nick ?? ''));

/** Gorunen ad: asil kimlik oyun nicki, yoksa Kick adina duseriz. */
const displayName = (p) => p.gameNick || p.username;

const fmtDate = (iso) =>
  new Date(iso).toLocaleString('tr-TR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });

/** Bugune ait listelerde tarih gereksiz; saat yeterli. */
const fmtTime = (iso) =>
  new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

/* ---------- ayarlar (canli) ---------- */

const SETTING_IDS = [
  'mode', 'keyword', 'requireGameNick', 'subOnly', 'minSubMonths', 'subMultiplier',
  'minFollowDays', 'cooldownDays',
];

/** Kart modunda mi? Panelin bircok yeri buna gore degisiyor. */
const kartModu = () => $('mode').value === 'cards';

for (const id of ['minSubMonths', 'subMultiplier', 'minFollowDays', 'cooldownDays']) {
  const input = $(id);
  const out = $(`${id}-out`);
  const sync = () => { out.textContent = input.value; };
  input.addEventListener('input', sync);
  sync();
}

function readSettings() {
  const s = {};
  for (const id of SETTING_IDS) {
    const el = $(id);
    s[id] = el.type === 'checkbox' ? el.checked : el.value;
  }
  s.claimTimeoutSec = $('claimEnabled').checked ? $('claimTimeoutSec').value : 0;
  return s;
}

function applySettings(s) {
  if (!s) return;
  for (const id of SETTING_IDS) {
    const el = $(id);
    if (el.type === 'checkbox') el.checked = Boolean(s[id]);
    else el.value = s[id];
    el.dispatchEvent(new Event('input'));
  }
  $('claimEnabled').checked = s.claimTimeoutSec > 0;
  if (s.claimTimeoutSec > 0) $('claimTimeoutSec').value = s.claimTimeoutSec;
  updateLiveHint();
}

/** Onay kapaliyken sure kutusu bos yer kapliyor; yalnizca acikken gorunur. */
function updateLiveHint() {
  const onayAcik = $('claimEnabled').checked;
  $('claimTimeoutSec').disabled = !onayAcik;
  $('claimTimeoutSec').closest('.field').hidden = !onayAcik;

  // Tahta dugmeleri yalnizca kart modunda.
  $('board-row').hidden = !kartModu();
  if (!kartModu()) hideBoard();
}

// Ayarlar canli uygulaniyor; yazarken her tusa istek atmamak icin bekletiyoruz.
let saveTimer = null;
function scheduleSave(delay = 400) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const res = await post('/api/settings', readSettings());
    void res;
  }, delay);
}

for (const id of [...SETTING_IDS, 'claimEnabled', 'claimTimeoutSec']) {
  const el = $(id);
  const instant = el.type === 'checkbox' || el.type === 'range';
  el.addEventListener(instant ? 'change' : 'input', () => {
    updateLiveHint();
    scheduleSave(instant ? 0 : 400);
  });
}

/* ---------- sunucu ile konusma ---------- */

async function post(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  if (!res.ok && res.status >= 500) log(`hata: ${path} -> ${res.status}`, true);
  return res.json().catch(() => ({}));
}

$('btn-reset').onclick = () => post('/api/reset');
$('btn-draw').onclick = () => {
  $('btn-draw').disabled = true;
  post('/api/draw');
};
$('btn-settings').onclick = () => { $('log-wrap').hidden = !$('log-wrap').hidden; };

/* ---------- disari aktarim ---------- */

// Yerel gun; toISOString UTC verdigi icin gece yarisi civari gun kaydirir.
const localDayOf = (d) => new Date(d).toLocaleDateString('sv-SE');
const todayLocal = () => localDayOf(Date.now());

function syncExportLink() {
  const day = $('export-day').value || todayLocal();
  $('export-link').href = `/api/export.txt?day=${encodeURIComponent(day)}`;
  $('export-link').title = `${day} kazananlarını ödüle göre gruplanmış TXT olarak indir`;
}

$('export-day').value = todayLocal();
$('export-day').max = todayLocal();
$('export-day').addEventListener('change', () => {
  syncExportLink();
  gunuGoster($('export-day').value || todayLocal());
});
syncExportLink();

/**
 * Sag sutun secilen gunu gosterir. Bugun secilirken canli liste (SSE ile
 * anlik guncellenen todayWinners) kullaniliyor; gecmis bir gun secilince
 * o gunun kayitlari sunucudan cekiliyor.
 */
async function gunuGoster(day) {
  state.viewDay = day;

  if (day === todayLocal()) {
    state.dayWinners = [];
  } else {
    const { days } = await fetch('/api/history').then((r) => r.json());
    state.dayWinners = days.find((d) => d.day === day)?.entries ?? [];
  }
  renderWinners();
}

// Yayin gece yarisini gecerse panel yeni gune kendiliginden gecsin.
let currentDay = todayLocal();
setInterval(() => {
  const now = todayLocal();
  if (now === currentDay) return;

  // Gecmis bir gune bakiyorsa ekrani altindan cekmiyoruz.
  const bugunuIzliyordu = state.viewDay === currentDay;
  currentDay = now;
  $('export-day').max = now;
  if (!bugunuIzliyordu) return;

  $('export-day').value = now;
  syncExportLink();
  gunuGoster(now);
  log('yeni gün başladı — kazananlar listesi sıfırlandı');
}, 30_000);

/* ---------- gecmis penceresi ---------- */

const openHistory = async () => {
  $('history-modal').hidden = false;
  const { days } = await fetch('/api/history').then((r) => r.json());
  renderHistory(days);
};
const closeHistory = () => { $('history-modal').hidden = true; };

$('btn-history').onclick = openHistory;
$('history-close').onclick = closeHistory;
$('history-modal').addEventListener('click', (e) => {
  if (e.target === $('history-modal')) closeHistory();
});

function renderHistory(days) {
  $('history-empty').hidden = days.length > 0;

  $('history-days').replaceChildren(
    ...days.map(({ day, entries }) => {
      const group = document.createElement('div');
      group.className = 'day-group';

      const head = document.createElement('div');
      head.className = 'day-head';

      const date = document.createElement('span');
      date.className = `date${day === todayLocal() ? ' today' : ''}`;
      date.textContent = new Date(`${day}T12:00:00`).toLocaleDateString('tr-TR', {
        day: '2-digit', month: 'long', year: 'numeric', weekday: 'long',
      });

      const meta = document.createElement('span');
      meta.className = 'meta';
      const dl = document.createElement('a');
      dl.href = `/api/export.txt?day=${day}`;
      dl.setAttribute('download', '');
      dl.textContent = '⬇ TXT';
      meta.append(`${entries.length} kazanan · `, dl);

      head.append(date, meta);

      const list = document.createElement('ul');
      list.className = 'list winners';
      list.append(...entries.map((e) =>
        row({
          gameNick: e.gameNick, kickUsername: e.kickUsername,
          when: new Date(e.at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
          prize: e.prize,
        }),
      ));

      group.append(head, list);
      return group;
    }),
  );
}

/* ---------- olay akisi ---------- */

const stream = new EventSource('/events');
stream.onmessage = (ev) => handle(JSON.parse(ev.data));
stream.onerror = () => setConn({ state: 'disconnected', detail: 'panel bağlantısı koptu' });

function handle(e) {
  if (e.phase) state.phase = e.phase;

  switch (e.type) {
    case 'snapshot':
      setChannel(e.channel, e.slug);
      setConn(e.connection);
      if (e.profileUrl) state.profileUrl = e.profileUrl;
      Object.assign(state, {
        participants: e.participants,
        winners: e.winners,
        todayWinners: e.todayWinners ?? [],
        prizes: e.prizes ?? [],
        activePrizeId: e.activePrizeId ?? null,
        banned: e.banned ?? [],
        wonThisRound: e.wonThisRound ?? [],
        // Sayfa yenilendiginde onay bekleyen varsa listede o gorunsun.
        claimWinner: e.pendingClaim ? e.winners?.[0] ?? null : null,
        board: e.board ?? { total: 0, revealed: 0, cards: [] },
      });
      applySettings(e.settings);
      renderAll();
      if (e.pendingClaim) startClaim(e.pendingClaim);
      break;

    case 'prizes':
      state.prizes = e.prizes;
      state.activePrizeId = e.activePrizeId;
      renderPrizes();
      break;

    case 'banned':
      state.banned = e.banned;
      renderBanned();
      break;

    case 'channel':
      setChannel(e.channel);
      $('manual-channel').hidden = true;
      break;

    case 'channel-manual-needed':
      showManualChannel(e.slug, e.detail);
      break;

    case 'connection':
      setConn(e);
      break;

    case 'proxy-request':
      runProxyRequest(e);
      break;

    case 'settings':
      // Ayar degisikligi havuzu bosaltmaz; yeni kurala uymayanlar
      // 'pool-changed' ile dusuruluyor.
      break;

    case 'pool-changed':
      // Sunucu havuzu yeniden degerlendirdi (ayar degisimi ya da men).
      refreshPool();
      break;

    case 'participant':
      state.participants.push(e.participant);
      renderParticipants();
      break;

    case 'participant-updated': {
      // Katilimci nickini duzeltti; listedeki yerini koruyarak degistiriyoruz.
      const i = state.participants.findIndex(
        (p) => p.username.toLowerCase() === e.participant.username.toLowerCase(),
      );
      if (i !== -1) state.participants[i] = e.participant;
      renderParticipants();
      break;
    }

    case 'won-round-changed':
      state.wonThisRound = e.wonThisRound;
      break;

    case 'reincluded':
      state.wonThisRound = e.wonThisRound;
      state.winners = state.winners.filter(
        (w) => w.username.toLowerCase() !== e.username.toLowerCase(),
      );
      // Onay bekleyen kisi geri alindiysa "onay bekliyor" satiri da kalksin.
      if (state.claimWinner?.username?.toLowerCase() === e.username.toLowerCase()) {
        state.claimWinner = null;
      }
      renderWinners();
      log(`${e.username} tekrar çekilişe dahil edildi`);
      break;

    case 'winner':
      state.winners = e.winners;
      // Onay bekleniyorsa kazanan listede "onay bekliyor" satiri olarak
      // gorunur; beklenmiyorsa kayda gectigi icin todayWinners'tan gelir.
      // Ikisini birden gostermek ayni ismi iki kez yazdiriyordu.
      state.claimWinner = e.claim ? e.winners[0] : null;
      // Spoiler yok: cark donerken ne liste ne kayit kazanani gostersin.
      spin(e.winners, () => {
        for (const w of e.winners) {
          log(`kazanan: ${displayName(w)} — ${w.poolSize} hak arasından`);
          if (w.previousWin) {
            log(`⚠ ${w.gameNick} daha önce kazanmış: ${fmtDate(w.previousWin.at)}`, true);
          }
        }
      });
      break;

    case 'winner-logged':
      state.todayWinners.unshift(e.entry);
      // Kart modunda kayit odulsuz yaziliyor; kart acilinca islenecek.
      // Kazananin kaydini tutuyoruz ki hangi satira odul yazacagimizi bilelim.
      if (kartModu()) state.cardPicker = e.entry;
      renderWinners();
      break;

    case 'board':
      state.board = e.board ?? { total: 0, revealed: 0, cards: [] };
      renderBoard();
      break;

    case 'winners-updated':
      // Yayinci bir odulu iptal etti; gunun listesi sunucudan tazelendi.
      state.todayWinners = e.todayWinners ?? [];
      renderWinners();
      break;

    case 'candidate-rejected':
      log(`${e.username} elendi — ${e.reason}`, true);
      break;

    case 'draw-failed':
      log(`çekilemedi: ${e.reason}`, true);
      break;

    case 'claim-started':
      startClaim(e);
      break;

    case 'claim-message':
      addClaimMessage(e.username, e.content);
      break;

    case 'claim-confirmed':
      stopClaimTimer();
      $('claim-timer').textContent = 'onaylandı ✓';
      // Onaylandi: artik kayittan (todayWinners) gelecek.
      state.claimWinner = null;
      renderWinners();
      log(`${e.username} onayladı`);
      break;

    case 'claim-timeout':
      endClaim();
      state.winners = [];
      state.claimWinner = null;
      renderWinners();
      log(`${e.username} süreyi kaçırdı`, true);
      break;

    case 'warning':
      log(e.message, true);
      break;

    case 'reset':
      state.participants = [];
      state.winners = [];
      state.wonThisRound = [];
      state.claimWinner = null;
      hideOverlay();
      renderParticipants();
      renderWinners();
      endClaim();
      log('sıfırlandı');
      break;
  }

  syncButtons();
}

async function refreshPool() {
  const s = await fetch('/api/state').then((r) => r.json());
  state.participants = s.participants;
  state.wonThisRound = s.wonThisRound ?? [];
  renderParticipants();
  syncButtons();
}

function renderAll() {
  renderParticipants();
  renderWinners();
  renderPrizes();
  renderBanned();
  renderBoard();
}

function setChannel(channel, fallbackSlug) {
  const name = channel?.username ?? fallbackSlug ?? '—';
  $('channel-name').textContent = name;
  document.title = `${name} — Kick Çekiliş`;
}

const CONN_LABELS = {
  // Rozet CSS'te buyuk harfe cevriliyor; Turkce'de 'i' -> 'İ' oldugu icin
  // "ONLİNE" cikiyordu. Metni zaten buyuk yazip donusumu etkisiz birakiyoruz.
  connected: 'ONLINE',
  connecting: 'bağlanıyor',
  disconnected: 'kopuk',
  'waiting-panel': 'kanal çözülüyor',
};

function setConn({ state: st, detail }) {
  const el = $('conn');
  el.className = `badge ${st === 'waiting-panel' ? 'connecting' : st}`;
  el.textContent = CONN_LABELS[st] ?? st;
  el.title = detail ?? '';
}

function syncButtons() {
  $('btn-draw').disabled =
    state.animating || state.phase === 'drawing' || state.phase === 'claiming' ||
    state.participants.length === 0;
}

/* ---------- satir yapicilari ---------- */

/**
 * Oyundaki gibi yuvarlak "i" butonu. Link Kick adindan degil, kullanicinin
 * mesajda yazdigi OYUN NICKINDEN kuruluyor - odul o karaktere gidiyor.
 */
function infoButton(gameNick) {
  const a = document.createElement('a');
  a.className = 'info-btn';
  a.textContent = 'i';
  if (gameNick) {
    a.href = profileLink(gameNick);
    a.target = '_blank';
    a.rel = 'noopener';
    a.title = `${gameNick} — oyun profilini aç`;
  } else {
    a.classList.add('disabled');
    a.title = 'oyun nicki yazılmamış';
  }
  return a;
}

function actionButton({ label, title, cls, onClick }) {
  const b = document.createElement('button');
  b.className = `act-btn ${cls ?? ''}`;
  b.textContent = label;
  b.title = title;
  b.onclick = onClick;
  return b;
}

/** Esya gorseli + sol altta adet rozeti. */
function prizeThumb(prize, extraClass = '') {
  const wrap = document.createElement('span');
  wrap.className = `prize-thumb ${extraClass}`;

  const img = document.createElement('img');
  img.src = prize.image ?? '';
  img.alt = prize.name ?? '';
  wrap.append(img);

  const qty = document.createElement('b');
  qty.className = 'qty';
  qty.textContent = prize.count ?? 1;
  wrap.append(qty);

  wrap.title = `${prize.name} × ${prize.count ?? 1}`;
  return wrap;
}

function row({ gameNick, kickUsername, when, cls, prize, actions = [] }) {
  const li = document.createElement('li');
  if (cls) li.className = cls;

  if (prize?.image) li.append(prizeThumb(prize, 'mini'));

  // Solda Kick adi ve zaman, SAGDA oyun nicki + ⓘ. Odul oyun karakterine
  // gittigi icin nick ile profil butonu yan yana duruyor; onceden nick
  // solda, buton sagda kalinca ikisi birbirinden kopuk gorunuyordu.
  if (gameNick && kickUsername) {
    const kick = document.createElement('span');
    kick.className = 'kick';
    kick.textContent = kickUsername;
    li.append(kick);
  }
  if (when) {
    const w = document.createElement('span');
    w.className = 'when';
    w.textContent = when;
    li.append(w);
  }

  // Esneyen bosluk: nicki ve butonlari saga yaslar.
  const bosluk = document.createElement('span');
  bosluk.className = 'row-gap';
  li.append(bosluk);

  const nick = document.createElement('span');
  nick.className = 'nick link';
  nick.textContent = gameNick || kickUsername;
  nick.title = `${gameNick || kickUsername} — profili aç`;
  nick.onclick = () => openProfile({ gameNick, kickUsername });

  li.append(nick, infoButton(gameNick), ...actions);
  return li;
}

/* ---------- listeler ---------- */

function renderParticipants() {
  $('pcount').textContent = `(${state.participants.length})`;
  $('stage-hint').hidden = state.participants.length > 0 || !$('overlay').hidden;

  $('participants').replaceChildren(
    ...state.participants.slice().reverse().map((p) => {
      const classes = [];
      if (p.isSubscriber) classes.push('sub');
      if (p.lastWinDays != null) classes.push('repeat');

      const li = row({
        gameNick: p.gameNick,
        kickUsername: p.username,
        when: p.lastWinDays != null ? `${p.lastWinDays}g önce kazandı` : '',
        cls: classes.join(' '),
        actions: [
          actionButton({
            label: '⊘',
            title: `${displayName(p)} — çekilişten men et`,
            cls: 'danger',
            onClick: () => post('/api/ban', { kickUsername: p.username, gameNick: p.gameNick }),
          }),
        ],
      });
      li.title = [
        `Kick: ${p.username}`,
        p.isSubscriber ? `${p.subMonths} aylık abone — ${p.entries} hak` : null,
      ].filter(Boolean).join(' · ');
      return li;
    }),
  );
}

function renderWinners() {
  // Cark donerken kazanan listeye dusmesin - sonucu spoiler'lardi.
  // Animasyon bitince spin() yeniden cizdiriyor.
  if (state.animating) {
    state.winnersDirty = true;
    return;
  }
  state.winnersDirty = false;

  // Sag sutun bugunu mu yoksa secilen gecmis gunu mu gosteriyor?
  const bugun = state.viewDay === todayLocal();
  $('winners-title').textContent = bugun ? 'Bugünün Kazananları' : 'Geçmiş Kazananlar';
  $('winners-empty').textContent = bugun
    ? 'Henüz kazanan yok.'
    : `${new Date(`${state.viewDay}T12:00:00`).toLocaleDateString('tr-TR', {
        day: '2-digit', month: 'long', year: 'numeric',
      })} — bu tarihte kazanan yok.`;

  const won = new Set(state.wonThisRound);

  // Bu turda kazananlar icin "yeniden dahil et" butonu.
  const reinclude = (username) =>
    won.has(username.toLowerCase())
      ? [actionButton({
          label: '↩',
          title: `${username} — ödülü dursun, tekrar çekilişe gir`,
          cls: 'good',
          onClick: () => post('/api/reinclude', { username }),
        })]
      : [];

  /** Odulu iptal et: kayittan sil ve kisiyi cekilise geri al. */
  const cancel = (entry) =>
    actionButton({
      label: '✕',
      title: `${entry.gameNick || entry.kickUsername} — ödülü iptal et ve çekilişe geri al`,
      cls: 'danger',
      onClick: async () => {
        const ad = entry.gameNick || entry.kickUsername;
        if (!confirm(`${ad} kazancı iptal edilsin mi?\nKayıttan silinir ve çekilişe geri alınır.`)) {
          return;
        }
        const res = await post('/api/cancel-win', { at: entry.at, gameNick: entry.gameNick });
        log(res.ok ? `${ad} ödülü iptal edildi, çekilişe geri alındı` : 'iptal edilemedi', !res.ok);
        // Gecmis gun goruntusu sunucu yayinindan beslenmiyor; tazeliyoruz.
        if (res.ok && !bugun) gunuGoster(state.viewDay);
      },
    });

  // Bugun canli listeden, gecmis gunler sunucudan cekilen kayittan.
  const kayitlar = bugun
    ? state.todayWinners.filter((e) => localDayOf(e.at) === todayLocal())
    : state.dayWinners;

  const rows = [
    // Onay bekleyen kazanan henuz kayda gecmedi; ayri satir olarak duruyor.
    // Yalnizca bugunun listesinde anlami var.
    ...(bugun && state.claimWinner
      ? [row({
          gameNick: state.claimWinner.gameNick,
          kickUsername: state.claimWinner.username,
          when: 'onay bekliyor',
          cls: 'pending',
          prize: state.claimWinner.prize,
          actions: reinclude(state.claimWinner.username),
        })]
      : []),
    ...kayitlar.map((e) =>
      row({
        gameNick: e.gameNick, kickUsername: e.kickUsername,
        // Liste tek bir gune ait; tam tarih yerine saat yeterli ve isimlere
        // yer birakiyor (tarihle birlikte nickler asiri kisaliyordu).
        when: fmtTime(e.at), prize: e.prize,
        // "Tekrar cekilise sok" yalnizca bugunku turda anlamli.
        actions: [...(bugun ? reinclude(e.kickUsername) : []), cancel(e)],
      }),
    ),
  ];

  $('winners').replaceChildren(...rows);
  $('wcount').textContent = `(${rows.length})`;
  $('winners-empty').hidden = rows.length > 0;
}

function renderBanned() {
  $('bancount').textContent = `(${state.banned.length})`;
  $('banned-empty').hidden = state.banned.length > 0;

  $('banned').replaceChildren(
    ...state.banned.map((b) =>
      row({
        gameNick: b.gameNick, kickUsername: b.kickUsername, when: fmtDate(b.at),
        actions: [
          actionButton({
            label: '↺',
            title: 'men kaldır',
            cls: 'good',
            onClick: () => post('/api/unban', { key: b.gameNick || b.kickUsername }),
          }),
        ],
      }),
    ),
  );
}

function log(text, isWarn = false) {
  const li = document.createElement('li');
  li.textContent = `${new Date().toLocaleTimeString('tr-TR')} · ${text}`;
  if (isWarn) li.className = 'warn';
  $('log').prepend(li);
  while ($('log').children.length > 120) $('log').lastChild.remove();
}

/* ---------- oduller ---------- */

const activePrize = () => state.prizes.find((p) => p.id === state.activePrizeId) ?? null;

const openPrizes = () => { $('prize-modal').hidden = false; $('prize-url').focus(); };
const closePrizes = () => { $('prize-modal').hidden = true; };

$('btn-prizes').onclick = openPrizes;
$('active-prize').onclick = openPrizes;
$('no-prize').onclick = openPrizes;
$('prize-close').onclick = closePrizes;
$('prize-modal').addEventListener('click', (e) => {
  // Kart disina tiklayinca kapansin.
  if (e.target === $('prize-modal')) closePrizes();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  // Profil digerlerinin ustunde acildigi icin once o kapanir.
  if (!$('profile-modal').hidden) return closeProfile();
  if (!$('board-modal').hidden) return closeBoardModal();
  if (!$('prize-modal').hidden) closePrizes();
  if (!$('history-modal').hidden) closeHistory();
});

/* ---------- temalar ---------- */

/**
 * Temalar. Secim <html data-theme="..."> icine yaziliyor; 'kick' varsayilan
 * oldugu icin nitelik istemiyor (style.css zaten o). Yeni tema eklemek icin
 * buraya bir satir ve bir CSS dosyasi yeterli.
 */
const TEMALAR = [
  { id: 'kick', ad: 'Kick — karanlık, yeşil vurgu' },
  { id: 'oyun', ad: 'Oyun Harmanı — altın çerçeve, parşömen' },
];

const okuTema = () => {
  try {
    return localStorage.getItem('tema') || 'kick';
  } catch {
    return 'kick';
  }
};

function temaUygula(id) {
  // Varsayilan tema nitelik istemiyor: style.css zaten o.
  if (id === 'kick') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = id;

  try {
    localStorage.setItem('tema', id);
  } catch { /* localStorage kapaliysa secim yalnizca bu oturumda gecerli */ }
}

// Tema artik ayri bir pencere degil, ayarlar sutununda bir alan.
$('tema').replaceChildren(
  ...TEMALAR.map((t) => {
    const o = document.createElement('option');
    o.value = t.id;
    o.textContent = t.ad;
    return o;
  }),
);
$('tema').value = okuTema();
$('tema').onchange = () => temaUygula($('tema').value);

/* ---------- katilimci profili ---------- */

const closeProfile = () => { $('profile-modal').hidden = true; };

$('profile-close').onclick = closeProfile;
$('profile-modal').addEventListener('click', (e) => {
  if (e.target === $('profile-modal')) closeProfile();
});

/**
 * Listede isme tiklayinca acilir. Kimlik oyun nicki; Kick adi yalnizca nicki
 * olmayanlar ve gecmiste nick degistirmis olanlar icin yedek anahtar.
 */
async function openProfile({ gameNick, kickUsername }) {
  $('profile-modal').hidden = false;
  renderProfile(null); // once bekleme hali, istek gecikirse eski veri kalmasin

  const q = new URLSearchParams({ nick: gameNick ?? '', user: kickUsername ?? '' });
  try {
    renderProfile(await fetch(`/api/profile?${q}`).then((r) => r.json()));
  } catch {
    log('profil bilgisi alınamadı', true);
    closeProfile();
  }
}

function renderProfile(p) {
  const ad = p?.gameNick || p?.kickUsername || '…';
  $('profile-nick').textContent = ad;

  const link = $('profile-link');
  link.hidden = !p?.gameNick;
  if (p?.gameNick) {
    link.href = profileLink(p.gameNick);
    link.title = `${p.gameNick} — oyun profilini aç`;
  }

  // Kick adi ile oyun nicki ayri kimlikler; ayni karakteri birden fazla
  // hesaptan oynamis olabilir, hepsini gosteriyoruz.
  const hesaplar = p?.kickUsernames?.length ? p.kickUsernames : [p?.kickUsername].filter(Boolean);
  $('profile-kick').textContent = hesaplar.length
    ? `Kick: ${hesaplar.join(' · ')}`
    : 'Kick hesabı bilinmiyor';

  $('profile-tags').replaceChildren(...(p ? profileTags(p) : []));

  // Olcu birimi gun: bir gunde yapilan tum cekilisler tek cekilis sayilir.
  $('stat-draws').textContent = p?.draws ?? '—';
  $('stat-draws').parentElement.title = 'Bir günde yapılan tüm çekilişler tek çekiliş sayılır';
  $('stat-wins').textContent = p?.winCount ?? '—';
  $('stat-wins').parentElement.title = p
    ? `${p.prizeCount} ödül kaydı — aynı gün kazanılanlar tek çekiliş sayılır`
    : '';

  const rate = $('stat-rate');
  rate.textContent = p?.winRate == null ? '—' : `%${Math.round(p.winRate * 100)}`;
  // Katilim sayaci kazanan kaydindan sonra eklendi; oran yalnizca sayilan
  // turleri kapsiyor, eski kazanmalar oraninin disinda.
  rate.title = p?.winRate == null
    ? 'Henüz sayılmış çekiliş yok'
    : `${p.ratedWins} / ${p.draws} çekiliş (yalnızca katılım sayacı açıldıktan sonrası)`;

  $('stat-last').textContent = kazanamaSuresi(p);
  // Etiket duruma gore degisiyor: hic kazanmamis birine "kazanamıyor"
  // demek yanlis olurdu.
  $('stat-last').nextElementSibling.textContent =
    p?.daysSinceLastWin == null ? 'hiç kazanmadı' : 'kazanamıyor';

  const prizes = p?.prizes ?? [];
  $('profile-prizes-empty').hidden = prizes.length > 0;
  $('profile-prizes').replaceChildren(...prizes.map(prizeTotalRow));

  const wins = p?.wins ?? [];
  $('profile-wins-empty').hidden = wins.length > 0;
  $('profile-wins').replaceChildren(...wins.map(winRow));
}

/**
 * Ne kadardir kazanamadigi. Ayni gun kazandiysa gun demek anlamsiz
 * ("0 gün"), o yuzden saate duşuyoruz: "3 saattir". Gun gectiyse
 * "5 gündür". Hic kazanmamissa gosterecek sure yok.
 */
function kazanamaSuresi(p) {
  if (!p || p.daysSinceLastWin == null) return '—';
  if (p.daysSinceLastWin > 0) return `${p.daysSinceLastWin} gündür`;

  const saat = Math.floor((Date.now() - new Date(p.lastWinAt).getTime()) / 3_600_000);
  // Bir saatten yeni kazanmalarda "0 saattir" yerine "1 saattir".
  return `${Math.max(1, saat)} saattir`;
}

function profileTags(p) {
  const tags = [];
  const ekle = (text, cls) => {
    const s = document.createElement('span');
    s.className = `tag ${cls}`;
    s.textContent = text;
    tags.push(s);
  };

  if (p.banned) ekle('men edilmiş', 'bad');
  if (p.inPool) ekle('şu an havuzda', 'good');
  if (p.wonThisRound) ekle('bu turda kazandı', 'good');
  if (p.isSubscriber) ekle(`abone · ${p.subMonths} ay · ${p.entries} hak`, 'sub');
  return tags;
}

/** Ayni odulden toplam kac tane kazanmis. */
function prizeTotalRow(g) {
  const li = document.createElement('li');
  li.append(prizeThumb({ name: g.name, count: g.total, image: g.image }));

  const cell = document.createElement('span');
  cell.className = 'name-cell';
  const name = document.createElement(g.url ? 'a' : 'span');
  name.className = 'name';
  name.textContent = g.name;
  if (g.url) {
    name.href = g.url;
    name.target = '_blank';
    name.rel = 'noopener';
  }
  cell.append(name);

  const when = document.createElement('span');
  when.className = 'when';
  when.textContent = g.times > 1 ? `${g.times} kez · toplam ${g.total}` : `${g.total} adet`;

  li.append(cell, when);
  return li;
}

/** Kazanma gecmisindeki tek satir. */
function winRow(w) {
  const li = document.createElement('li');
  if (w.prize?.image) li.append(prizeThumb(w.prize, 'mini'));

  const cell = document.createElement('span');
  cell.className = 'nick-cell';
  const name = document.createElement('span');
  name.className = 'nick';
  name.textContent = w.prize
    ? `${w.prize.name}${(w.prize.count ?? 1) > 1 ? ` ×${w.prize.count}` : ''}`
    : 'ödülsüz';
  cell.append(name);
  li.append(cell);

  if (w.keyword) {
    const kw = document.createElement('span');
    kw.className = 'kick';
    kw.textContent = w.keyword;
    li.append(kw);
  }

  const when = document.createElement('span');
  when.className = 'when';
  when.textContent = fmtDate(w.at);
  li.append(when);
  return li;
}

function renderPrizes() {
  const prize = activePrize();
  $('active-prize').hidden = !prize;
  $('no-prize').hidden = Boolean(prize);

  if (prize) {
    $('active-prize-img').src = prize.image ?? '';
    $('active-prize-img').alt = prize.name;
    $('active-prize-count').textContent = prize.count ?? 1;
    $('active-prize-name').textContent = prize.name;
  }

  $('prize-empty').hidden = state.prizes.length > 0;
  $('prize-list').replaceChildren(
    ...state.prizes.map((p) => {
      const li = document.createElement('li');
      if (p.id === state.activePrizeId) li.className = 'active';
      li.title = 'Bu ödülü aktif yap';
      li.onclick = () => post('/api/prizes/active', { id: p.id });

      // Bagi metnin genisligiyle sinirli tutuyoruz: satirin bos kalan yerine
      // basmak esya sayfasini degil, odulu aktif yapmali.
      const nameCell = document.createElement('span');
      nameCell.className = 'name-cell';

      const name = document.createElement('a');
      name.className = 'name';
      name.textContent = p.name;
      name.href = p.url;
      name.target = '_blank';
      name.rel = 'noopener';
      name.title = `${p.name} — eşya sayfasını aç`;
      name.onclick = (ev) => ev.stopPropagation();
      nameCell.append(name);

      const count = document.createElement('input');
      count.type = 'number';
      count.className = 'count-input';
      count.min = '1';
      count.max = '999999';
      count.value = p.count ?? 1;
      count.title = 'Kazanana verilecek adet';
      count.onclick = (ev) => ev.stopPropagation();
      count.onchange = () => post('/api/prizes/count', { id: p.id, count: count.value });

      const rm = document.createElement('button');
      rm.className = 'rm';
      rm.textContent = '×';
      rm.title = 'Listeden çıkar';
      rm.onclick = (ev) => {
        ev.stopPropagation();   // satira tiklama = secme, carpi = silme
        post('/api/prizes/remove', { id: p.id });
      };

      li.append(prizeThumb(p), nameCell, count, rm);
      return li;
    }),
  );
}

$('prize-add').onclick = async () => {
  const url = $('prize-url').value.trim();
  const err = $('prize-error');
  if (!url) return;

  $('prize-add').disabled = true;
  const res = await post('/api/prizes/add', { url, count: $('prize-count').value });
  $('prize-add').disabled = false;

  if (res.ok) {
    err.hidden = true;
    $('prize-url').value = '';
    $('prize-count').value = '1';
    state.prizes = res.prizes;
    state.activePrizeId = res.activePrizeId;
    renderPrizes();
    log(`ödül eklendi: ${activePrize()?.name} ×${activePrize()?.count}`);
  } else {
    err.hidden = false;
    err.textContent = res.error ?? 'ödül alınamadı';
  }
};

$('prize-url').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('prize-add').click();
});

/* ---------- onay paneli ---------- */

let claimTimer = null;

function startClaim({ username, gameNick, deadline }) {
  $('claim').hidden = false;
  $('claim-name').textContent = gameNick ? `${gameNick} (${username})` : username;
  $('claim-log').replaceChildren();

  stopClaimTimer();
  const tick = () => {
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    $('claim-timer').textContent = left;
    if (left === 0) stopClaimTimer();
  };
  tick();
  claimTimer = setInterval(tick, 250);
}

function addClaimMessage(username, content) {
  const li = document.createElement('li');
  li.textContent = `${username}: ${content}`;
  $('claim-log').append(li);
  $('claim-log').scrollTop = $('claim-log').scrollHeight;
}

function stopClaimTimer() {
  clearInterval(claimTimer);
  claimTimer = null;
}

function endClaim() {
  stopClaimTimer();
  $('claim').hidden = true;
}

/* ---------- elle kanal girisi ---------- */

function showManualChannel(slug, detail) {
  $('manual-channel').hidden = false;
  $('manual-link').href = `https://kick.com/api/v2/channels/${slug}`;
  $('manual-link').textContent = `kick.com/api/v2/channels/${slug}`;
  log(`kanal otomatik çözülemedi: ${detail}`, true);
}

$('manual-save').onclick = async () => {
  const raw = $('manual-input').value.trim();
  const err = $('manual-error');
  if (!raw) return;

  // Kullanici JSON'un tamamini yapistirmis olabilir.
  let value = raw;
  try { value = JSON.parse(raw); } catch { /* duz sayi */ }

  $('manual-save').disabled = true;
  const res = await post('/api/channel', { value });
  $('manual-save').disabled = false;

  if (res.ok) {
    err.hidden = true;
    $('manual-input').value = '';
    log(`chatroom id kaydedildi: ${res.channel.chatroomId}`);
  } else {
    err.hidden = false;
    err.textContent = res.error ?? 'kaydedilemedi';
  }
};

/* ---------- Cloudflare proxy'si ---------- */

/**
 * Sunucu kick.com/api/v2'ye Node'dan ulasamiyor (Cloudflare 403). Sunucu
 * istegi SSE ile yolluyor, biz fetch edip sonucu geri veriyoruz.
 */
async function runProxyRequest({ id, url }) {
  let ok = false;
  let data = null;
  let error = null;

  try {
    // Sunucu yerelde de olsa yalnizca Kick'e istek atmasina izin veriyoruz.
    if (new URL(url).origin !== 'https://kick.com') throw new Error('izin verilmeyen adres');
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
    ok = true;
  } catch (e) {
    error = e.message;
    log(`kick.com isteği başarısız: ${e.message}`, true);
  }

  await fetch('/api/proxy-result', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, ok, data, error }),
  });
}

/* ---------- slot makinesi ---------- */

const slot = new Slot($('slot-viewport'), $('slot-strip'));

function hideOverlay() {
  $('overlay').hidden = true;
  $('winner-card').hidden = true;
  $('stage-hint').hidden = state.participants.length > 0;
}

/* ---------- kart tahtasi (ikinci mod) ---------- */

/**
 * Kart modu akisi:
 *   cekilis -> cark -> kazanan karti -> "Kart Seçsin" -> tahta acilir
 *   -> yayinci kazananin soyledigi karta tiklar -> kart doner, odul cikar
 *
 * Kapali kartlarin odulu panele hic gelmiyor (sunucu gizliyor), o yuzden
 * burada "hangi kartta ne var" bilgisi yok - acilan kart sunucudan doner.
 */
const hideBoard = () => { $('board-view').hidden = true; };

function showBoard(picker = null) {
  state.cardPicker = picker ?? state.cardPicker;
  $('overlay').hidden = false;
  $('winner-card').hidden = true;
  $('slot').hidden = true;
  $('stage-hint').hidden = true;
  $('board-view').hidden = false;
  renderBoard();
}

function renderBoard() {
  const { total = 0, revealed = 0, cards = [] } = state.board ?? {};
  const kalan = total - revealed;

  $('board-count').textContent = total
    ? `${kalan} kapalı · ${revealed} açık · toplam ${total}`
    : 'tahta yok';
  $('board-empty').hidden = total > 0;

  const secen = state.cardPicker;
  $('board-title').textContent = secen
    ? `${secen.gameNick || secen.kickUsername} kart seçiyor`
    : 'Kart tahtası';

  const grid = $('board-grid');
  const mevcut = [...grid.children];

  // Tahta ayni ise elemanlari YERINDE guncelliyoruz. Her seferinde sifirdan
  // cizmek kartlari "zaten donuk" dogurdugu icin cevirme animasyonu hic
  // oynamiyordu.
  if (mevcut.length === cards.length) {
    cards.forEach((c, i) => guncelleKart(mevcut[i], c, Boolean(secen)));
  } else {
    grid.replaceChildren(...cards.map((c, i) => yeniKart(c, Boolean(secen), i)));
  }
  yerlestir();
}

/** Bos kart iskeleti; icerigi guncelleKart dolduruyor. */
function yeniKart(card, secilebilir, sira) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'card';

  const inner = document.createElement('span');
  inner.className = 'card-inner';

  const back = document.createElement('span');
  back.className = 'card-face card-back';
  const no = document.createElement('b');
  no.className = 'card-no';
  no.textContent = card.no;
  back.append(no);

  const front = document.createElement('span');
  front.className = 'card-face card-front';

  inner.append(back, front);
  el.append(inner);

  // Tahta kurulurken kartlar sirayla yerine dususun.
  el.style.setProperty('--sira', sira);
  el.classList.add('deal');
  el.addEventListener('animationend', () => el.classList.remove('deal'), { once: true });

  guncelleKart(el, card, secilebilir, { ilk: true });
  return el;
}

/**
 * Karti gelen duruma gore gunceller.
 * Kapali -> acik gecisinde CSS gecisi devreye girer (kart doner); sayfa
 * yenilendiginde zaten acik olanlar animasyonsuz acik dogar.
 */
function guncelleKart(el, card, secilebilir, { ilk = false } = {}) {
  el.disabled = card.revealed || !secilebilir;

  if (card.revealed) {
    const front = el.querySelector('.card-front');
    if (!front.dataset.dolu) {
      front.replaceChildren();
      if (card.prize) {
        // Bir kart odulun TAMAMINI verir; adet rozeti gorselin uzerinde.
        front.append(prizeThumb(card.prize, 'kart'));
        const ad = document.createElement('b');
        ad.textContent = card.prize.name ?? '';
        front.append(ad);
      } else {
        front.textContent = card.no;
      }
      front.dataset.dolu = '1';
    }

    el.title = card.prize
      ? `${card.no}. kart — ${card.prize.name}${
          card.winner?.gameNick ? ` · ${card.winner.gameNick}` : ''
        }`
      : `${card.no}. kart`;

    if (!el.classList.contains('open')) {
      // Ilk cizimde animasyon istemiyoruz: gecisi kapatip aciyoruz.
      if (ilk) {
        el.classList.add('anim-yok', 'open');
        requestAnimationFrame(() => el.classList.remove('anim-yok'));
      } else {
        el.classList.add('open');
      }
    }
  } else {
    el.classList.remove('open');
    el.title = secilebilir ? `${card.no}. kartı aç` : `${card.no}. kart`;
    el.onclick = secilebilir ? () => revealCard(card.no, el) : null;
  }
}

/**
 * Kartlari tahtaya sigdirir: kart sayisi azsa buyurler, cok olunca kucuur.
 * Her sutun sayisi icin sigacak en buyuk kart olculuyor ve en iyisi
 * seciliyor - CSS tek basina "N karti su alana doldur" diyemiyor.
 */
let sonYerlesim = '';

function yerlestir() {
  const grid = $('board-grid');
  const adet = state.board?.cards?.length ?? 0;
  if (!adet) return;

  const W = grid.clientWidth;
  const H = grid.clientHeight;
  if (W <= 0 || H <= 0) return;

  // Ayni olcu icin yeniden yazmiyoruz: ozellikleri her seferinde set etmek
  // ResizeObserver'i tekrar tetikleyip sonsuz donguye sokuyordu (panel
  // kilitleniyordu).
  const imza = `${adet}x${W}x${H}`;
  if (imza === sonYerlesim) return;
  sonYerlesim = imza;

  const BOSLUK = 10;
  const ORAN = 7 / 5;          // kart yuksekligi / genisligi
  const EN_BUYUK = 190;        // az kartta absurt buyumesin

  let iyi = { sutun: 1, en: 0 };
  for (let sutun = 1; sutun <= adet; sutun += 1) {
    const satir = Math.ceil(adet / sutun);
    const enGenis = (W - BOSLUK * (sutun - 1)) / sutun;
    const enYuksek = (H - BOSLUK * (satir - 1)) / satir / ORAN;
    const en = Math.min(enGenis, enYuksek, EN_BUYUK);
    if (en > iyi.en) iyi = { sutun, en };
  }

  grid.style.setProperty('--kart-sutun', iyi.sutun);
  grid.style.setProperty('--kart-en', `${Math.floor(iyi.en)}px`);
}

// Pencere/kutu boyu degisince kartlar yeniden sigsin. Izgaranin KENDISINI
// degil kapsayicisini izliyoruz: izlenen ogeyi yeniden boyutlandirmak
// gozlemciyi kendi kendine tetikler.
new ResizeObserver(() => yerlestir()).observe($('board-view'));

async function revealCard(no, el) {
  el.disabled = true;
  const secen = state.cardPicker;

  const res = await post('/api/board/reveal', {
    no,
    at: secen?.at ?? null,
    winner: secen ? { gameNick: secen.gameNick, kickUsername: secen.kickUsername } : null,
  });

  if (!res.ok) {
    log(res.error ?? 'kart açılamadı', true);
    el.disabled = false;
    return;
  }

  // Sunucu yayini tahtayi zaten tazeliyor; burada yalnizca sonucu duyuruyoruz.
  const ad = secen?.gameNick || secen?.kickUsername || '';
  log(`${no}. kart açıldı — ${res.card.prize?.name ?? 'ödülsüz'}${ad ? ` · ${ad}` : ''}`);
  state.cardPicker = null;
  renderBoard();
}

$('board-close').onclick = hideBoard;
$('btn-board').onclick = () => showBoard(null);

/* ---------- tahta kurma penceresi ---------- */

/**
 * Hangi odulden kac KART olacagini burada seciyoruz.
 *
 * Odul listesindeki "adet" kart sayisi degil: "Topaz x25" tek bir odul,
 * kazanana 25 Topaz gider. Bir kart o odulun tamamini tasir.
 */
const openBoardModal = () => { $('board-modal').hidden = false; renderBoardPicker(); };
const closeBoardModal = () => { $('board-modal').hidden = true; };

$('btn-board-new').onclick = openBoardModal;
$('board-modal-close').onclick = closeBoardModal;
$('board-modal').addEventListener('click', (e) => {
  if (e.target === $('board-modal')) closeBoardModal();
});

function renderBoardPicker() {
  const oduller = state.prizes ?? [];
  $('board-picker-empty').hidden = oduller.length > 0;

  $('board-picker').replaceChildren(
    ...oduller.map((p) => {
      const li = document.createElement('li');
      li.append(prizeThumb(p));

      const cell = document.createElement('span');
      cell.className = 'name-cell';
      const ad = document.createElement('b');
      ad.textContent = p.name;
      const alt = document.createElement('span');
      alt.className = 'hint';
      alt.textContent = `kart başına ${p.count ?? 1} adet`;
      cell.append(ad, alt);

      const sayi = document.createElement('input');
      sayi.type = 'number';
      sayi.className = 'count-input';
      sayi.min = '0';
      sayi.max = '200';
      sayi.value = '0';
      sayi.dataset.id = p.id;
      sayi.title = `${p.name} ödülünden kaç kart olsun`;
      sayi.oninput = updateBoardTotal;

      const etiket = document.createElement('span');
      etiket.className = 'when';
      etiket.textContent = 'kart';

      li.append(cell, sayi, etiket);
      return li;
    }),
  );
  updateBoardTotal();
}

const boardSecimleri = () =>
  [...$('board-picker').querySelectorAll('input')]
    .map((el) => ({ id: el.dataset.id, cards: Number(el.value) || 0 }))
    .filter((s) => s.cards > 0);

function updateBoardTotal() {
  const toplam = boardSecimleri().reduce((t, s) => t + s.cards, 0);
  $('board-total').textContent = `${toplam} kart`;
  $('board-build').disabled = toplam === 0;
}

$('board-build').onclick = async () => {
  const items = boardSecimleri();
  if (items.length === 0) return;

  const { total } = state.board ?? {};
  if (total && !confirm('Yeni tahta kurulacak; açılmış kartlar dahil hepsi sıfırlanır. Devam?')) {
    return;
  }

  const res = await post('/api/board/new', { items });
  if (!res.ok) return log(res.error ?? 'tahta kurulamadı', true);

  log(`tahta kuruldu — ${res.board.total} kart`);
  closeBoardModal();
  showBoard(null);
};

// Kazanan karti uzerindeki "Kart Seçsin" tahtaya gecirir.
$('winner-pick').onclick = () => showBoard();

// Kazanan karti kapaninca katilimci listesine donuluyor; havuz yerinde
// kaldigi icin cekilise kaldigi yerden devam edilebilir.
$('winner-ok').onclick = hideOverlay;

/**
 * Carkta donecek isimler: havuzda olup bu turda HENUZ KAZANMAMIS olanlar.
 * Kazananlar havuzdan dusmuyor (yayinci listede gorsun diye), yalnizca
 * cekilise giremiyorlar; serit de bunu yansitmali.
 */
function adaylar() {
  const won = new Set(state.wonThisRound.map((u) => u.toLowerCase()));
  return state.participants
    .filter((p) => !won.has(p.username.toLowerCase()))
    .map(displayName);
}

/**
 * Carki dondurur. Kazanan yalnizca cark durunca ortaya cikar: bu sirada
 * gelen liste/kayit guncellemeleri renderWinners() icinde bekletiliyor,
 * yoksa sag sutun sonucu carktan once gosterirdi.
 *
 * @param {() => void} [onDone] animasyon bitince calisacak (kayit satirlari)
 */
async function spin(winners, onDone) {
  state.animating = true;
  syncButtons();

  $('overlay').hidden = false;
  $('stage-hint').hidden = true;
  $('winner-card').hidden = true;
  $('slot').hidden = false;
  hideBoard();

  // Seritte Kick adi degil OYUN NICKI donuyor: odul o karaktere gidiyor.
  // Bu turda kazanmis olanlar seride girmiyor: cekilise zaten giremiyorlar
  // (sunucudaki #wonThisRound), carkta gorunmeleri "yeniden kazanabilir"
  // izlenimi veriyordu.
  const kazanan = displayName(winners[0]);
  const names = adaylar();
  await slot.spin(names.length ? names : [kazanan], kazanan);

  showWinnerCard(winners);
  state.animating = false;

  onDone?.();
  // Cark donerken ertelenen liste cizimi simdi yapilir.
  if (state.winnersDirty) renderWinners();
  syncButtons();
}

function showWinnerCard(winners) {
  const w = winners[0];
  $('won-label').textContent = 'KAZANAN';

  const div = document.createElement('div');
  div.className = 'won-nick';
  const span = document.createElement('span');
  span.textContent = displayName(w);
  div.append(span, infoButton(w.gameNick));
  $('winner-list').replaceChildren(div);

  $('winner-kick').textContent = `Kick: ${w.username}`;

  const history = $('winner-history');
  if (w.previousWin) {
    history.textContent = `son kazanma: ${fmtDate(w.previousWin.at)}`;
    history.className = 'repeat';
  } else {
    history.textContent = 'ilk kez kazanıyor';
    history.className = '';
  }

  // Odul cekilis aninda sabitlendi; sonradan degistirilse bile burada
  // kazananin gercekte ne kazandigi yaziyor.
  const prize = w.prize;
  $('won-prize').hidden = !prize;
  if (prize) {
    $('won-prize-img').src = prize.image ?? '';
    $('won-prize-img').alt = prize.name;
    $('won-prize-count').textContent = prize.count ?? 1;
    $('won-prize-name').textContent = prize.name;
    $('won-prize-name').href = prize.url;
  }

  // Kart modunda odul henuz belli degil; kazanan tahtaya yonlendiriliyor.
  const kart = kartModu() && state.board?.total > state.board?.revealed;
  $('winner-pick').hidden = !kart;

  $('winner-card').hidden = false;
}
