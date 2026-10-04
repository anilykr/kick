import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { fetchPrize } from './prize-scraper.js';
import {
  buildWinnerExport, exportFilename, localDay,
  buildParticipantsExport, participantsFilename,
} from './export.js';
import { buildProfile } from './profile.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

/**
 * Kontrol paneli sunucusu.
 *
 * Tarayiciya veri akisi SSE ile yapiliyor - tek yonlu bir akis icin
 * WebSocket kurmaya gerek yok, komutlar zaten normal POST istekleri.
 *
 * @param {object} deps
 * @param {import('./giveaway.js').Giveaway} deps.giveaway
 * @param {import('./browser-proxy.js').BrowserProxy} deps.proxy
 * @param {object} deps.context sunucunun canli durumu (kanal, baglanti)
 * @param {(input: any) => Promise<object>} deps.onManualChannel elle girilen chatroom id
 */
export function createServer({
  giveaway, proxy, context, onManualChannel, prizes, bans, winnerLog, stats, board,
}) {
  /** @type {Set<http.ServerResponse>} */
  const clients = new Set();

  const broadcast = (event) => {
    const frame = `data: ${JSON.stringify(event)}\n\n`;
    for (const res of clients) res.write(frame);
  };

  giveaway.on('update', broadcast);
  // Cloudflare'a takilan istekleri panele yolla.
  proxy.on('request', broadcast);

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/events') return handleSse(req, res, { clients, giveaway, proxy, context });
      // Indirme baglantisi normal bir GET; dosya olarak inmesi icin
      // API anahtarindan once ele aliniyor.
      if (url.pathname === '/api/export.txt') return handleExport(url, res, winnerLog);
      if (url.pathname === '/api/participants.txt') return handleParticipantsExport(res, giveaway);
      if (url.pathname === '/api/profile') {
        // Panelde isme tiklayinca acilan ozet.
        const profile = buildProfile(
          {
            gameNick: url.searchParams.get('nick') ?? '',
            kickUsername: url.searchParams.get('user') ?? '',
          },
          { winnerLog, stats, giveaway, bans },
        );
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify(profile));
      }
      if (url.pathname === '/api/history') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ days: winnerLog?.byDay() ?? [] }));
      }
      if (url.pathname.startsWith('/api/')) {
        return await handleApi(req, res, url, {
          giveaway, proxy, context, onManualChannel, prizes, bans, winnerLog, board, broadcast,
        });
      }
      return await serveStatic(url.pathname, res);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
  });

  return { server, broadcast, clientCount: () => clients.size };
}

function snapshotOf(giveaway, context) {
  return { type: 'snapshot', ...context, ...giveaway.snapshot() };
}

const prizeState = (prizes) => ({ prizes: prizes.list(), activePrizeId: prizes.activeId });

/** Men listesini context'e yazip acik tum panellere duyurur. */
function publishBans(bans, context, broadcast) {
  const stateNow = { banned: bans.list() };
  Object.assign(context, stateNow);
  broadcast?.({ type: 'banned', ...stateNow });
  return stateNow;
}

/** Kart tahtasini context'e yazip acik tum panellere duyurur. */
function publishBoard(board, context, broadcast) {
  const stateNow = { board: board.state() };
  Object.assign(context, stateNow);
  broadcast?.({ type: 'board', ...stateNow });
  return stateNow;
}

/** Gunun kazananlarini context'e yazip acik tum panellere duyurur. */
function publishWinners(winnerLog, context, broadcast) {
  const stateNow = { todayWinners: winnerLog?.onDay() ?? [] };
  Object.assign(context, stateNow);
  broadcast?.({ type: 'winners-updated', ...stateNow });
  return stateNow;
}

/** Odul listesini context'e yazip acik tum panellere duyurur. */
function publishPrizes(prizes, context, broadcast) {
  const stateNow = prizeState(prizes);
  Object.assign(context, stateNow);
  broadcast?.({ type: 'prizes', ...stateNow });
  return stateNow;
}

/** Su anki cekilis havuzunu kazanan listesiyle ayni bicimde TXT olarak indirir. */
function handleParticipantsExport(res, giveaway) {
  const { text } = buildParticipantsExport(giveaway.snapshot().participants);
  res.writeHead(200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Disposition': `attachment; filename="${participantsFilename()}"`,
  });
  res.end(text || 'Havuzda katılımcı yok.\n');
}

/** Gunun kazananlarini odule gore gruplanmis metin dosyasi olarak indirir. */
function handleExport(url, res, winnerLog) {
  const raw = url.searchParams.get('day');
  // 'all' tum gecmisi verir; parametre yoksa bugun.
  const day = raw === 'all' ? null : raw || localDay();
  const { text } = buildWinnerExport(winnerLog?.all() ?? [], day);

  res.writeHead(200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Disposition': `attachment; filename="${exportFilename(day)}"`,
  });
  res.end(text || 'Bu tarihte kazanan yok.\n');
}

function handleSse(req, res, { clients, giveaway, proxy, context }) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  // Yeni baglanan istemci ekrani sifirdan cizebilsin diye tam durumu yolla.
  res.write(`data: ${JSON.stringify(snapshotOf(giveaway, context))}\n\n`);
  clients.add(res);

  // Ilk panel baglandiginda proxy kullanilabilir hale gelir; index.js
  // bunu dinleyip kanal cozumlemesini baslatir.
  if (clients.size === 1) {
    proxy.setPanelConnected(true);
    proxy.emit('panel-connected');
  }

  // Araya giren proxy'lerin bosta kalan baglantiyi kesmesini engelle.
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 20_000);
  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(res);
    if (clients.size === 0) {
      proxy.setPanelConnected(false);
      proxy.rejectAll('kontrol paneli kapandi');
    }
  });
}

async function handleApi(req, res, url, {
  giveaway, proxy, context, onManualChannel, prizes, bans, winnerLog, board, broadcast,
}) {
  const json = (data, code = 200) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };

  if (url.pathname === '/api/state') return json(snapshotOf(giveaway, context));
  if (req.method !== 'POST') return json({ error: 'POST bekleniyor' }, 405);

  const body = await readBody(req);

  switch (url.pathname) {
    case '/api/proxy-result':
      // Panelin Cloudflare arkasindaki uctan getirdigi cevap.
      return json({ ok: proxy.resolve(body) });
    case '/api/channel':
      // Otomatik cozumleme tutmadiginda elle girilen chatroom id.
      try {
        return json({ ok: true, channel: await onManualChannel(body.value) });
      } catch (err) {
        return json({ ok: false, error: err.message }, 400);
      }
    case '/api/settings':
      // Baslat/durdur yok: ayarlar canli uygulaniyor.
      giveaway.updateSettings(normalizeSettings(body));
      return json({ ok: true, settings: giveaway.settings });
    case '/api/draw': {
      const winner = await giveaway.draw();
      return json({ ok: Boolean(winner), winner });
    }
    case '/api/reset':
      giveaway.reset();
      return json({ ok: true });

    // --- oduller ---
    case '/api/prizes/add':
      try {
        // Oyun sitesi Cloudflare arkasinda degil, Node dogrudan cekebiliyor.
        await prizes.add(await fetchPrize(body.url), body.count);
        return json({ ok: true, ...publishPrizes(prizes, context, broadcast) });
      } catch (err) {
        return json({ ok: false, error: err.message }, 400);
      }
    case '/api/prizes/count':
      try {
        await prizes.setCount(String(body.id), body.count);
        return json({ ok: true, ...publishPrizes(prizes, context, broadcast) });
      } catch (err) {
        return json({ ok: false, error: err.message }, 400);
      }
    case '/api/prizes/active':
      try {
        await prizes.setActive(String(body.id));
        return json({ ok: true, ...publishPrizes(prizes, context, broadcast) });
      } catch (err) {
        return json({ ok: false, error: err.message }, 400);
      }
    case '/api/prizes/remove':
      await prizes.remove(String(body.id));
      return json({ ok: true, ...publishPrizes(prizes, context, broadcast) });

    // --- men listesi ve yeniden dahil etme ---
    case '/api/ban':
      try {
        await bans.add({ kickUsername: body.kickUsername, gameNick: body.gameNick });
        // Zaten havuzdaysa hemen dusur.
        giveaway.removeParticipant(body.kickUsername);
        return json({ ok: true, ...publishBans(bans, context, broadcast) });
      } catch (err) {
        return json({ ok: false, error: err.message }, 400);
      }
    case '/api/unban':
      await bans.remove(body.key);
      return json({ ok: true, ...publishBans(bans, context, broadcast) });
    case '/api/reinclude':
      return json({ ok: giveaway.reinclude(body.username) });

    /**
     * Odul iptali: kazanma kaydi silinir ve kisi cekilise geri alinir.
     * Kayittan dusurdugumuz icin bekleme suresi ve profil istatistikleri de
     * bu kazanmayi artik saymaz.
     */
    case '/api/cancel-win': {
      const silinen = await winnerLog?.remove({ at: body.at, gameNick: body.gameNick });
      if (!silinen) return json({ ok: false, error: 'kayit bulunamadi' }, 404);

      giveaway.reinclude(silinen.kickUsername);
      return json({ ok: true, ...publishWinners(winnerLog, context, broadcast) });
    }

    // --- kart modu ---
    /**
     * Yeni tahta kurar. Hangi odulden kac KART olacagini panel gonderiyor:
     * [{ id, cards }]. Odul listesindeki "adet" kart sayisi degil, kazanana
     * verilecek miktardir - bir kart odulun tamamini tasir.
     */
    case '/api/board/new': {
      const liste = prizes.list();
      const secimler = (Array.isArray(body.items) ? body.items : [])
        .map((s) => ({
          prize: liste.find((p) => String(p.id) === String(s.id)),
          cards: s.cards,
        }))
        .filter((s) => s.prize && Number(s.cards) > 0);

      if (secimler.length === 0) return json({ ok: false, error: 'kart seçilmedi' }, 400);

      await board.build(secimler);
      return json({ ok: true, ...publishBoard(board, context, broadcast) });
    }
    case '/api/board/clear': {
      await board.clear();
      return json({ ok: true, ...publishBoard(board, context, broadcast) });
    }
    /**
     * Karti acar. Odul kart acilinca belli oldugu icin kazananin kaydina
     * da burada isleniyor (kayit cekilis aninda odulsuz yazilmisti).
     */
    case '/api/board/reveal': {
      const card = await board.reveal(body.no, body.winner);
      if (!card) return json({ ok: false, error: 'kart yok ya da zaten açık' }, 400);

      let entry = null;
      if (body.at) entry = await winnerLog?.setPrize({ at: body.at, prize: card.prize });

      const durum = publishBoard(board, context, broadcast);
      if (entry) publishWinners(winnerLog, context, broadcast);
      return json({ ok: true, card, entry, ...durum });
    }
    default:
      return json({ error: 'bilinmeyen uc' }, 404);
  }
}

/** Formdan gelen degerler string olabiliyor; tiplerini sabitliyoruz. */
function normalizeSettings(body = {}) {
  const int = (v, fallback) => {
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  return {
    mode: body.mode === 'cards' ? 'cards' : 'classic',
    keyword: String(body.keyword ?? '').trim(),
    requireGameNick: Boolean(body.requireGameNick),
    subOnly: Boolean(body.subOnly),
    minSubMonths: int(body.minSubMonths, 0),
    subMultiplier: Math.max(1, int(body.subMultiplier, 1)),
    minFollowDays: int(body.minFollowDays, 0),
    cooldownDays: int(body.cooldownDays, 0),
    claimTimeoutSec: int(body.claimTimeoutSec, 60),
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      // Bozuk/kotu niyetli istemcinin bellegi doldurmasini engelle.
      if (raw.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('gecersiz JSON govdesi'));
      }
    });
    req.on('error', reject);
  });
}

async function serveStatic(pathname, res) {
  const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
  // Path traversal korumasi: cozulen yol public/ disina cikamaz.
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end();
    return;
  }

  try {
    const content = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('bulunamadi');
  }
}
