import { EventEmitter } from 'node:events';
import { randomInt } from 'node:crypto';
import { getFollowAgeDays } from './kick-api.js';

/** @typedef {'collecting'|'drawing'|'claiming'} Phase */

export const DEFAULT_SETTINGS = {
  keyword: 'kutu',        // bos string -> chat'e yazan herkes katilir
  requireGameNick: true,  // kelimeden sonra oyun nicki yazilmasi zorunlu mu
  subOnly: false,
  minSubMonths: 0,        // 0 -> sinir yok
  subMultiplier: 1,       // abonenin havuzdaki hak sayisi
  minFollowDays: 0,       // 0 -> takip suresi kontrol edilmez
  cooldownDays: 0,        // 0 -> onceki kazananlar da katilabilir
  winnerCount: 1,         // her cekiliste kac kazanan
  claimTimeoutSec: 60,    // 0 -> onay beklenmez (yalnizca tek kazananda gecerli)
};

const MAX_NICK_LENGTH = 32;

/**
 * "kutu Rionide" -> { ok: true, gameNick: 'Rionide' }
 *
 * Kelimeden sonra kullanicinin oyun nicki geliyor; odul Kick hesabina degil
 * o karaktere gidiyor. Kelimenin hemen ardindan bosluk (ya da mesaj sonu)
 * gelmeli, yoksa "kutucuk" gibi mesajlar da eslesirdi.
 */
export function parseEntry(content, keyword) {
  const text = content.trim();
  const kw = keyword.trim();

  if (!kw) {
    // Kelime yoksa mesajin ilk sozcugunu nick sayiyoruz.
    return { ok: true, gameNick: text.split(/\s+/)[0]?.slice(0, MAX_NICK_LENGTH) ?? '' };
  }

  if (!text.toLowerCase().startsWith(kw.toLowerCase())) return { ok: false };
  const rest = text.slice(kw.length);
  if (rest && !/^\s/.test(rest)) return { ok: false };

  return { ok: true, gameNick: rest.trim().split(/\s+/)[0]?.slice(0, MAX_NICK_LENGTH) ?? '' };
}

/**
 * Cekilis motoru.
 *
 * Baslat/durdur yok: bot chat'i surekli dinler ve o anki anahtar kelimeye
 * uyan herkesi havuza yazar. Yayinci sadece "cek" der. Anahtar kelime
 * degistiginde yeni bir cekilis basladigi varsayilir ve havuz temizlenir.
 *
 * Olaylar:
 *   'update'   -> UI'a gonderilecek durum degisikligi { type, ... }
 *   'announce' -> chat'e yazilmasi istenen metin (string)
 */
export class Giveaway extends EventEmitter {
  /** @type {Phase} */
  phase = 'collecting';
  settings = { ...DEFAULT_SETTINGS };
  /** @type {Map<string, object>} anahtar: kucuk harfli Kick kullanici adi */
  participants = new Map();
  /** Ayni oyun nicki farkli Kick hesaplarindan iki kez giremesin. */
  #claimedNicks = new Set();
  /**
   * Bu havuzda kazanmis olanlar. Surekli dinleme modunda her cekilis
   * bagimsiz calisiyor; bu olmadan ayni kisi ust uste tekrar cikabilirdi.
   * Havuz sifirlaninca (sifirla / kelime degisimi) temizlenir.
   */
  #wonThisRound = new Set();
  /** @type {Array<object>} bu turdaki kazananlar */
  winners = [];
  /** Onay bekleyen kazanan ve ondan gelen mesajlar */
  pendingClaim = null;
  #claimTimer = null;
  #proxy;
  #winnerLog;
  #getPrize;
  #isBanned;
  /** Panel kanali cozdukten sonra index.js tarafindan atanir. */
  channelSlug = null;

  /**
   * @param {() => object|null} getPrize o an dagitilan odulu dondurur
   * @param {(user: string, nick: string) => boolean} isBanned men kontrolu
   */
  constructor(proxy, winnerLog, getPrize = () => null, isBanned = () => false) {
    super();
    this.#proxy = proxy;
    this.#winnerLog = winnerLog;
    this.#getPrize = getPrize;
    this.#isBanned = isBanned;
  }

  /** Men edilen kisiyi havuzdan cikarir (men aninda cagriliyor). */
  removeParticipant(username) {
    const key = String(username).toLowerCase();
    const p = this.participants.get(key);
    if (!p) return false;

    this.participants.delete(key);
    if (p.gameNick) this.#claimedNicks.delete(p.gameNick.toLowerCase());
    this.#push({ type: 'pool-changed' });
    return true;
  }

  /**
   * Kazanmis birini tekrar cekilise sokar. Kazananlar listesinden de
   * dusuruluyor ki ayni turda iki kez kazanmis gorunmesin.
   */
  reinclude(username) {
    const key = String(username).toLowerCase();
    if (!this.#wonThisRound.delete(key)) return false;

    this.winners = this.winners.filter((w) => w.username.toLowerCase() !== key);
    this.#push({ type: 'reincluded', username, wonThisRound: [...this.#wonThisRound] });
    return true;
  }

  /**
   * Ayarlari canli gunceller. Anahtar kelime degistiyse havuz sifirlanir -
   * artik farkli bir cekilis yurutuluyor demektir. Diger ayarlar mevcut
   * katilimcilara yeniden uygulanir.
   */
  updateSettings(patch = {}) {
    const before = this.settings;
    this.settings = { ...before, ...patch };

    if ((patch.keyword ?? before.keyword).toLowerCase() !== before.keyword.toLowerCase()) {
      this.#clearPool();
      this.#push({ type: 'settings', settings: this.settings, poolCleared: true });
      return;
    }

    this.#refilter();
    this.#push({ type: 'settings', settings: this.settings, poolCleared: false });
  }

  /** Havuzu bosaltir; dinleme devam eder. */
  reset() {
    this.#clearPool();
    this.winners = [];
    this.#cancelClaim();
    this.phase = 'collecting';
    this.#push({ type: 'reset' });
  }

  #clearPool() {
    this.participants.clear();
    this.#claimedNicks.clear();
    this.#wonThisRound.clear();
  }

  /**
   * Ayar degisince mevcut katilimcilari yeniden degerlendirir: artik uygun
   * olmayanlari atar, abone haklarini yeniden hesaplar. Boylece yayinci
   * cekilisi bastan baslatmak zorunda kalmaz.
   */
  #refilter() {
    const { subOnly, minSubMonths, subMultiplier } = this.settings;
    let changed = false;

    for (const [key, p] of this.participants) {
      const eligible = (!subOnly || p.isSubscriber) && p.subMonths >= minSubMonths;
      if (!eligible) {
        this.participants.delete(key);
        if (p.gameNick) this.#claimedNicks.delete(p.gameNick.toLowerCase());
        changed = true;
        continue;
      }
      const entries = p.isSubscriber ? Math.max(1, subMultiplier) : 1;
      if (entries !== p.entries) {
        p.entries = entries;
        changed = true;
      }
    }

    if (changed) this.#push({ type: 'pool-changed' });
  }

  /** Chat'ten gelen her mesaj buraya dusuyor. */
  handleMessage(msg) {
    if (!msg.sender.username) return;

    // Onay bekleyen kazananin mesajlarini yakala: chat'e yazmasi onay sayilir.
    if (this.pendingClaim && sameUser(msg.sender.username, this.pendingClaim.username)) {
      this.pendingClaim.messages.push(msg.content);
      this.#push({ type: 'claim-message', username: msg.sender.username, content: msg.content });
      this.#confirmClaim();
      return;
    }

    // Cekilis animasyonu sirasinda havuzu dondurup tutarli kaliyoruz;
    // onay beklenirken katilim devam edebilir.
    if (this.phase === 'drawing') return;
    this.#tryAddParticipant(msg);
  }

  #tryAddParticipant(msg) {
    const { keyword, requireGameNick, subOnly, minSubMonths, subMultiplier } = this.settings;
    const key = msg.sender.username.toLowerCase();

    if (this.participants.has(key)) return;

    const parsed = parseEntry(msg.content, keyword);
    if (!parsed.ok) return;
    if (requireGameNick && !parsed.gameNick) return;

    // Men edilenler havuza hic girmez.
    if (this.#isBanned(msg.sender.username, parsed.gameNick)) return;

    // Ayni oyun nickini iki farkli Kick hesabi giremesin - odul o karaktere
    // gidiyor, yoksa cok hesapla sans katlanir.
    const nickKey = parsed.gameNick.toLowerCase();
    if (nickKey && this.#claimedNicks.has(nickKey)) return;

    const { isSubscriber, subMonths } = msg.sender;
    if (subOnly && !isSubscriber) return;
    if (minSubMonths > 0 && subMonths < minSubMonths) return;

    const entry = {
      username: msg.sender.username,
      userId: msg.sender.id,
      gameNick: parsed.gameNick,
      isSubscriber,
      subMonths,
      // Abonelere birden fazla hak vererek agirliklandiriyoruz.
      entries: isSubscriber ? Math.max(1, subMultiplier) : 1,
      // Bu nick daha once kazandi mi - listede isaretlemek icin.
      lastWinDays: this.#winnerLog?.daysSinceLastWin(parsed.gameNick) ?? null,
    };
    this.participants.set(key, entry);
    if (nickKey) this.#claimedNicks.add(nickKey);
    this.#push({ type: 'participant', participant: entry, total: this.participants.size });
  }

  /**
   * Kazanan(lar)i ceker.
   *
   * Takip suresi kontrolu bilerek burada, cekilisten SONRA yapiliyor: her
   * katilimci icin ayri istek atmak yuzlerce kisilik bir chat'te rate-limit
   * yer. Aday elenirse havuzdan cikarip yeniden cekiyoruz.
   *
   * Kazanan onayi yalnizca tek kazananli cekiliste isliyor; coklu cekiliste
   * sirayla onay beklemek akisi kilitlerdi.
   */
  async draw() {
    if (this.phase === 'drawing' || this.pendingClaim) return null;

    this.phase = 'drawing';
    this.winners = [];
    // Bu havuzda daha once kazananlar tekrar cikmasin.
    const excluded = new Set(this.#wonThisRound);
    const rejected = [];
    const count = Math.max(1, this.settings.winnerCount);
    const useClaim = count === 1 && this.settings.claimTimeoutSec > 0;

    for (let i = 0; i < count; i += 1) {
      const picked = await this.#pickOne(excluded, rejected);
      if (!picked) break;
      excluded.add(picked.username.toLowerCase());
      this.#wonThisRound.add(picked.username.toLowerCase());
      this.winners.push(picked);
      this.#push({ type: 'won-round-changed', wonThisRound: [...this.#wonThisRound] });
    }

    if (this.winners.length === 0) {
      this.phase = 'collecting';
      this.#push({ type: 'draw-failed', reason: 'uygun katilimci kalmadi', rejected });
      return null;
    }

    this.#push({
      type: 'winner',
      winners: this.winners,
      winner: this.winners[0],
      rejected,
      claim: useClaim,
    });

    if (useClaim) {
      this.#beginClaim(this.winners[0], this.settings.claimTimeoutSec);
    } else {
      this.phase = 'collecting';
      for (const w of this.winners) this.#finalizeWinner(w);
    }
    return this.winners[0];
  }

  /** Havuzdan sartlari saglayan tek bir aday secer. */
  async #pickOne(excluded, rejected) {
    while (true) {
      const pool = this.#buildPool(excluded);
      if (pool.length === 0) return null;

      const candidate = pool[randomInt(pool.length)];
      const participant = this.participants.get(candidate.toLowerCase());
      const verdict = await this.#checkCandidate(participant);

      if (verdict.ok) {
        return {
          username: participant.username,
          gameNick: participant.gameNick,
          confirmed: false,
          drawnAt: Date.now(),
          poolSize: pool.length,
          // Odul cekilis aninda sabitleniyor: yayinci sonradan degistirse
          // bile bu kazananin ne kazandigi degismesin.
          prize: this.#getPrize() ?? null,
          // Bu nick daha once kazandiysa yayinci cekilis aninda gorsun.
          previousWin: this.#winnerLog?.lastWin(participant.gameNick) ?? null,
        };
      }

      // Elenen adayi havuzdan cikar ve tekrar dene.
      excluded.add(candidate.toLowerCase());
      rejected.push({ username: candidate, reason: verdict.reason });
      this.#push({ type: 'candidate-rejected', username: candidate, reason: verdict.reason });
    }
  }

  /** Kullanici adlarindan olusan agirlikli havuz: abone N kez tekrarlanir. */
  #buildPool(excluded) {
    const pool = [];
    for (const [key, p] of this.participants) {
      if (excluded.has(key)) continue;
      for (let i = 0; i < p.entries; i += 1) pool.push(p.username);
    }
    return pool;
  }

  /** Cekilisten cikan adayin tum sartlari saglayip saglamadigi. */
  async #checkCandidate(participant) {
    const cooldown = this.#checkCooldown(participant);
    if (!cooldown.ok) return cooldown;
    return this.#checkFollowRequirement(participant.username);
  }

  /**
   * Yakin zamanda kazanmis oyun nickini eler. Kontrol Kick hesabina degil
   * oyun nickine bakiyor: odul o karaktere gidiyor.
   */
  #checkCooldown(participant) {
    const { cooldownDays } = this.settings;
    if (cooldownDays <= 0 || !participant.gameNick) return { ok: true };

    const days = this.#winnerLog?.daysSinceLastWin(participant.gameNick);
    if (days === null || days === undefined) return { ok: true };
    if (days < cooldownDays) {
      return { ok: false, reason: `${days} gun once kazanmis (bekleme ${cooldownDays} gun)` };
    }
    return { ok: true };
  }

  async #checkFollowRequirement(username) {
    const { minFollowDays } = this.settings;
    if (minFollowDays <= 0) return { ok: true };

    const days = await getFollowAgeDays(this.channelSlug, username, this.#proxy);
    if (days === null) {
      // API'ye ulasilamadi. Kullaniciyi haksiz yere elemek yerine gecir,
      // ama durumu UI'a bildir ki yayinci karar verebilsin.
      this.#push({ type: 'warning', message: `${username} icin takip suresi dogrulanamadi` });
      return { ok: true };
    }
    if (days < 0) return { ok: false, reason: 'kanali takip etmiyor' };
    if (days < minFollowDays) {
      return { ok: false, reason: `${days} gundur takip ediyor (min ${minFollowDays})` };
    }
    return { ok: true };
  }

  /** Kazanan kesinlestiginde kalici kayda yaz ve duyuruyu tetikle. */
  #finalizeWinner(winner) {
    winner.confirmed = true;

    this.#winnerLog
      ?.record({
        gameNick: winner.gameNick,
        kickUsername: winner.username,
        keyword: this.settings.keyword,
        prize: winner.prize,
      })
      .then((entry) => this.#push({ type: 'winner-logged', entry }))
      .catch(() => {});

    this.emit('announce', this.#announceText(winner));
  }

  #beginClaim(winner, timeoutSec) {
    const { username, gameNick } = winner;
    this.phase = 'claiming';
    const deadline = Date.now() + timeoutSec * 1000;
    this.pendingClaim = { username, gameNick, messages: [], deadline };
    this.#push({ type: 'claim-started', username, gameNick, deadline });
    this.emit(
      'announce',
      `🎉 @${username}${gameNick ? ` (${gameNick})` : ''} kazandi! ` +
        `Odulu almak icin ${timeoutSec} saniye icinde chat'e yaz.`,
    );

    this.#claimTimer = setTimeout(() => {
      const failed = this.pendingClaim?.username;
      this.pendingClaim = null;
      this.#claimTimer = null;
      // Onaylamayan kazanan kayda yazilmaz; yayinci yeniden cekebilir.
      this.winners = this.winners.filter((w) => !sameUser(w.username, failed));
      this.phase = 'collecting';
      this.#push({ type: 'claim-timeout', username: failed });
      this.emit('announce', `⏰ @${failed} sureyi kacirdi, yeniden cekiliyor.`);
    }, timeoutSec * 1000);
  }

  #confirmClaim() {
    const { username } = this.pendingClaim;
    clearTimeout(this.#claimTimer);
    this.#claimTimer = null;
    this.pendingClaim = null;
    this.phase = 'collecting';

    const winner = this.winners.find((w) => sameUser(w.username, username));
    this.#push({ type: 'claim-confirmed', username });
    if (winner) this.#finalizeWinner(winner);
  }

  #cancelClaim() {
    clearTimeout(this.#claimTimer);
    this.#claimTimer = null;
    this.pendingClaim = null;
  }

  #announceText(winner) {
    const tpl =
      process.env.ANNOUNCE_TEMPLATE || '🎉 {prize} odulunu {winner} ({nick}) kazandi! Tebrikler!';
    const count = winner.prize?.count ?? 1;
    return tpl
      .replaceAll('{winner}', `@${winner.username}`)
      .replaceAll('{nick}', winner.gameNick || winner.username)
      .replaceAll('{prize}', winner.prize?.name ?? 'Cekilis')
      // Tek adette "x1" yazmak gereksiz gurultu.
      .replaceAll('{count}', count > 1 ? `${count} adet ` : '')
      .replaceAll('{n}', String(this.winners.length));
  }

  /** UI'in ekrani sifirdan cizebilmesi icin tam durum. */
  snapshot() {
    return {
      phase: this.phase,
      settings: this.settings,
      participants: [...this.participants.values()],
      winners: this.winners,
      // Panel "yeniden dahil et" butonunu kimlere gosterecegini bilsin.
      wonThisRound: [...this.#wonThisRound],
      pendingClaim: this.pendingClaim,
    };
  }

  #push(event) {
    this.emit('update', { ...event, phase: this.phase });
  }
}

function sameUser(a, b) {
  return a?.toLowerCase() === b?.toLowerCase();
}
