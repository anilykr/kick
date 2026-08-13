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

/* ---------- ayarlar (canli) ---------- */

const SETTING_IDS = [
  'keyword', 'requireGameNick', 'subOnly', 'minSubMonths', 'subMultiplier',
  'minFollowDays', 'cooldownDays', 'winnerCount',
];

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
  updateLiveHint(s);
}

function updateLiveHint(s) {
  $('claimTimeoutSec').disabled = !$('claimEnabled').checked;
  $('live-hint').textContent = s.keyword
    ? `Dinleniyor: "${s.keyword} OyunNicki"`
    : "Dinleniyor: chat'e yazan herkes";
  // Onay akisi sirayla islemedigi icin yalnizca tek kazananda geciyor.
  $('claimEnabled').closest('.toggle').title =
    Number(s.winnerCount) > 1 ? 'Kazanan onayı yalnızca tek kazananlı çekilişte çalışır' : '';
}

// Ayarlar canli uygulaniyor; yazarken her tusa istek atmamak icin bekletiyoruz.
let saveTimer = null;
function scheduleSave(delay = 400) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const res = await post('/api/settings', readSettings());
    if (res.settings) updateLiveHint(res.settings);
  }, delay);
}

for (const id of [...SETTING_IDS, 'claimEnabled', 'claimTimeoutSec']) {
  const el = $(id);
  const instant = el.type === 'checkbox' || el.type === 'range';
  el.addEventListener(instant ? 'change' : 'input', () => {
    updateLiveHint(readSettings());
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
$('export-day').addEventListener('change', syncExportLink);
syncExportLink();

// Yayin gece yarisini gecerse panel yeni gune kendiliginden gecsin.
let currentDay = todayLocal();
setInterval(() => {
  const now = todayLocal();
  if (now === currentDay) return;
  currentDay = now;
  $('export-day').value = now;
  $('export-day').max = now;
  syncExportLink();
  renderWinners();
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
      if (e.poolCleared) {
        state.participants = [];
        state.wonThisRound = [];
        hideOverlay();
        renderParticipants();
        renderWinners();
        log(`yeni çekiliş — kelime: ${e.settings.keyword || '(yok)'}`);
      }
      break;

    case 'pool-changed':
      // Sunucu havuzu yeniden degerlendirdi (ayar degisimi ya da men).
      refreshPool();
      break;

    case 'participant':
      state.participants.push(e.participant);
      renderParticipants();
      break;

    case 'won-round-changed':
      state.wonThisRound = e.wonThisRound;
      break;

    case 'reincluded':
      state.wonThisRound = e.wonThisRound;
      state.winners = state.winners.filter(
        (w) => w.username.toLowerCase() !== e.username.toLowerCase(),
      );
      renderWinners();
      log(`${e.username} tekrar çekilişe dahil edildi`);
      break;

    case 'winner':
      state.winners = e.winners;
      renderWinners();
      spin(e.winners);
      for (const w of e.winners) {
        log(`kazanan: ${displayName(w)} — ${w.poolSize} hak arasından`);
        if (w.previousWin) {
          log(`⚠ ${w.gameNick} daha önce kazanmış: ${fmtDate(w.previousWin.at)}`, true);
        }
      }
      break;

    case 'winner-logged':
      state.todayWinners.unshift(e.entry);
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
      renderWinners();
      log(`${e.username} onayladı`);
      break;

    case 'claim-timeout':
      endClaim();
      state.winners = [];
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
}

function setChannel(channel, fallbackSlug) {
  const name = channel?.username ?? fallbackSlug ?? '—';
  $('channel-name').textContent = name;
  document.title = `${name} — Kick Çekiliş`;
}

const CONN_LABELS = {
  connected: 'chat bağlı',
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

  const nick = document.createElement('span');
  nick.className = 'nick';
  nick.textContent = gameNick || kickUsername;
  li.append(nick);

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

  li.append(infoButton(gameNick), ...actions);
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
  const won = new Set(state.wonThisRound);

  // Bu turda kazananlar icin "yeniden dahil et" butonu.
  const reinclude = (username) =>
    won.has(username.toLowerCase())
      ? [actionButton({
          label: '↩',
          title: `${username} — tekrar çekilişe sok`,
          cls: 'good',
          onClick: () => post('/api/reinclude', { username }),
        })]
      : [];

  const pending = state.winners.filter((w) => !w.confirmed);
  const rows = [
    ...pending.map((w) =>
      row({
        gameNick: w.gameNick, kickUsername: w.username, when: 'onay bekliyor',
        cls: 'pending', prize: w.prize, actions: reinclude(w.username),
      }),
    ),
    // Bot gece yarisini gecerse liste kendiliginden yeni gune donsun.
    ...state.todayWinners.filter((e) => localDayOf(e.at) === todayLocal()).map((e) =>
      row({
        gameNick: e.gameNick, kickUsername: e.kickUsername,
        when: fmtDate(e.at), prize: e.prize, actions: reinclude(e.kickUsername),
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
  if (!$('prize-modal').hidden) closePrizes();
  if (!$('history-modal').hidden) closeHistory();
});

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

      const name = document.createElement('a');
      name.className = 'name';
      name.textContent = p.name;
      name.href = p.url;
      name.target = '_blank';
      name.rel = 'noopener';
      name.onclick = (ev) => ev.stopPropagation();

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

      li.append(prizeThumb(p), name, count, rm);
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

async function spin(winners) {
  state.animating = true;
  syncButtons();

  $('overlay').hidden = false;
  $('stage-hint').hidden = true;
  $('winner-card').hidden = true;
  $('slot').hidden = false;

  // Seritte Kick adi degil OYUN NICKI donuyor: odul o karaktere gidiyor.
  const names = state.participants.map(displayName);
  await slot.spin(names, displayName(winners[0]));

  showWinnerCard(winners);
  state.animating = false;
  syncButtons();
}

function showWinnerCard(winners) {
  $('won-label').textContent = winners.length > 1 ? `${winners.length} KAZANAN` : 'KAZANAN';

  $('winner-list').replaceChildren(
    ...winners.map((w) => {
      const div = document.createElement('div');
      div.className = 'won-nick';
      const span = document.createElement('span');
      span.textContent = displayName(w);
      div.append(span, infoButton(w.gameNick));
      return div;
    }),
  );

  const w = winners[0];
  $('winner-kick').textContent = winners.length > 1 ? '' : `Kick: ${w.username}`;

  const history = $('winner-history');
  if (winners.length > 1) {
    history.textContent = '';
    history.className = '';
  } else if (w.previousWin) {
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

  $('winner-card').hidden = false;
}
