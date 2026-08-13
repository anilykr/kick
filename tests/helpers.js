import { Giveaway } from '../src/giveaway.js';
import { sameNick } from '../src/nick.js';

/** Chat'ten gelen mesaji taklit eder. */
export const msg = (username, content, { sub = false, months = 0, id } = {}) => ({
  sender: { username, id: id ?? username, isSubscriber: sub, subMonths: months },
  content,
});

/**
 * Test icin cekilis motoru.
 *
 * Disk yazan WinnerLog/BanStore yerine sahte nesneler veriyoruz: testler
 * gercek winners.json / banned.json dosyalarina dokunmasin.
 *
 * @param {object} o
 * @param {object} o.settings          DEFAULT_SETTINGS uzerine yamanir
 * @param {Record<string, number>} o.lastWins  nick -> kac gun once kazandi
 * @param {string[]} o.banned          menli nickler ve/veya Kick adlari
 */
export function makeGiveaway({ settings = {}, lastWins = {}, banned = [], prize = null } = {}) {
  // Gercek WinnerLog gibi nicki harf gozetmeden ariyoruz.
  const kayitliNick = (nick) => Object.keys(lastWins).find((k) => sameNick(k, nick));
  const winnerLog = {
    daysSinceLastWin: (nick) => lastWins[kayitliNick(nick)] ?? null,
    lastWin: (nick) => {
      const k = kayitliNick(nick);
      return k
        ? { gameNick: k, at: new Date(Date.now() - lastWins[k] * 86_400_000).toISOString() }
        : null;
    },
    record: async (entry) => entry,
  };
  // Gercek BanStore gibi: Kick adi ve nick harf gozetmeden eslesir.
  const isBanned = (user, nick) =>
    banned.some((b) => b.toLowerCase() === String(user ?? '').toLowerCase() || sameNick(b, nick));

  const g = new Giveaway(null, winnerLog, () => prize, isBanned);
  if (Object.keys(settings).length) g.updateSettings(settings);
  return g;
}

/** Havuzdaki oyun nickleri, katilim sirasina gore. */
export const nicks = (g) => g.snapshot().participants.map((p) => p.gameNick);

/** Havuzdaki Kick adlari. */
export const users = (g) => g.snapshot().participants.map((p) => p.username);

/** "kimin nicki ne" seklinde okunakli ozet. */
export const pairs = (g) => g.snapshot().participants.map((p) => `${p.username}=${p.gameNick}`);
