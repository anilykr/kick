import { normalizeNick, sameNick } from './nick.js';
import { localDay } from './export.js';

/**
 * Bir katilimcinin profili: panelde isme tiklayinca acilan ozet.
 *
 * Veri uc yerden birlesiyor - kazanma gecmisi winners.json'dan, katilim
 * sayisi stats.json'dan, "su an havuzda mi / menli mi" ise calisan
 * cekilisten. Kimlik OYUN NICKI; Kick hesabi degisse bile ayni karakter.
 */
export function buildProfile(target = {}, { winnerLog, stats, giveaway, bans } = {}) {
  const gameNick = normalizeNick(target.gameNick);
  const kickUsername = String(target.kickUsername ?? '').trim();

  const wins = gameNick ? (winnerLog?.winsFor(gameNick) ?? []) : [];
  const stat = stats?.get({ gameNick, kickUsername }) ?? null;
  const snapshot = giveaway?.snapshot?.() ?? null;

  const participant =
    snapshot?.participants.find(
      (p) => (gameNick && sameNick(p.gameNick, gameNick)) || sameUser(p.username, kickUsername),
    ) ?? null;

  const draws = stat?.draws ?? 0;
  // Olcu birimi GUN: bir gunde yapilan tum cekilisler tek cekilis sayilir,
  // katilim sayaci da boyle sayiyor. Ayni gun uc kez kazanan "1 kez" kazandi.
  const winDays = new Set(wins.map((w) => localDay(w.at)));
  // Katilim sayaci kazanan kaydindan sonra eklendi; oran hesabini yalnizca
  // sayacin basladigi tarihten sonraki kazanmalarla yapiyoruz, yoksa eski
  // kazanmalar yuzunden %100'u asan oranlar cikardi.
  const sinceTracking = stat?.firstSeen
    ? new Set(wins.filter((w) => w.at >= stat.firstSeen).map((w) => localDay(w.at))).size
    : winDays.size;

  return {
    // Nick harf gozetmeden eslestigi icin sorgu farkli yazilmis olabilir;
    // gosterimde kisinin kendi yazdigi hali kazanir.
    gameNick: participant?.gameNick || stat?.gameNick || wins[0]?.gameNick || gameNick,
    kickUsername: kickUsername || stat?.kickUsernames?.[0] || '',
    // Ayni karakteri birden fazla Kick hesabindan oynamis olabilir.
    kickUsernames: stat?.kickUsernames ?? (kickUsername ? [kickUsername] : []),

    // Katildigi cekilis (gun) sayisi.
    draws,
    // Kazandigi cekilis (gun) sayisi; ayni gun birden fazla odul tek sayilir.
    winCount: winDays.size,
    // Kazanma kaydi sayisi - odul gecmisi bunun kadar satir gosterir.
    prizeCount: wins.length,
    winRate: draws > 0 ? sinceTracking / draws : null,
    // Oran yalnizca sayacin gordugu turleri kapsiyor; panel bunu belirtsin.
    ratedWins: sinceTracking,

    daysSinceLastWin: gameNick ? (winnerLog?.daysSinceLastWin(gameNick) ?? null) : null,
    lastWinAt: wins[0]?.at ?? null,
    firstSeen: stat?.firstSeen ?? null,
    lastSeen: stat?.lastSeen ?? null,

    inPool: Boolean(participant),
    isSubscriber: participant?.isSubscriber ?? null,
    subMonths: participant?.subMonths ?? null,
    entries: participant?.entries ?? null,
    wonThisRound: (snapshot?.wonThisRound ?? []).some((u) => sameUser(u, kickUsername)),
    banned: Boolean(bans?.isBanned(kickUsername, gameNick)),

    prizes: prizeTotals(wins),
    // Cok eski gecmis paneli bogmasin; ozet zaten ustte.
    wins: wins.slice(0, 100),
  };
}

/**
 * Kazanilan odullerin toplami: ayni odul birden cok kez cikmis olabilir.
 * Yayinci "bu karakter benden ne kadar Topaz aldi" sorusunu boyle goruyor.
 */
function prizeTotals(wins) {
  const groups = new Map();
  for (const w of wins) {
    if (!w.prize) continue;
    const key = w.prize.id ?? w.prize.name;
    const g = groups.get(key) ?? {
      name: w.prize.name,
      image: w.prize.image ?? null,
      url: w.prize.url ?? null,
      times: 0,
      total: 0,
    };
    g.times += 1;
    g.total += w.prize.count ?? 1;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.total - a.total);
}

const sameUser = (a, b) => Boolean(a) && Boolean(b) && a.toLowerCase() === b.toLowerCase();
