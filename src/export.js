/**
 * Kazanan listesini metin dosyasi olarak hazirlar.
 *
 * Cikti odule gore gruplanir ve altina OYUN NICKLERI yazilir - odul Kick
 * hesabina degil o karaktere gidiyor, liste dogrudan oyunda dagitim icin
 * kullanilabilsin diye:
 *
 *   Topaz x45
 *   Rionide
 *   Baskasi
 *
 *   Icerik Kutusu 1
 *   Filanca
 */

const NO_PRIZE = 'Ödülsüz';

/** Yerel saate gore YYYY-MM-DD. UTC'ye cevirirsek gun kaymasi olur. */
export function localDay(date = new Date()) {
  // 'sv-SE' yerel ayari ISO bicimini (YYYY-MM-DD) verir.
  return new Date(date).toLocaleDateString('sv-SE');
}

/**
 * Iki tarih arasindaki TAKVIM gunu farki.
 *
 * 24 saat degil gun degisimi sayiliyor: dun 23:00'te kazanan bugun 01:00'de
 * "1 gun once kazanmis" olur. Yayinci da bekleme suresini boyle dusunuyor -
 * "1 gun" dedigi sey "ertesi gun serbest" demek.
 */
export function daysBetween(from, to = new Date()) {
  const geceYarisi = (d) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x.getTime();
  };
  // Yaz saati gecislerinde gun 23 ya da 25 saat surer; yuvarlama duzeltir.
  return Math.round((geceYarisi(to) - geceYarisi(from)) / 86_400_000);
}

/**
 * @param {Array<object>} entries winners.json kayitlari (kronolojik)
 * @param {string|null} day 'YYYY-MM-DD'; null ise tum kayitlar
 * @returns {{text: string, count: number, day: string|null}}
 */
export function buildWinnerExport(entries, day = localDay()) {
  const selected = day ? entries.filter((e) => localDay(e.at) === day) : entries;

  // Kayitlar kronolojik geldigi icin Map ekleme sirasini koruyarak
  // odullerin sirasi da kazanildiklari sira olur.
  const groups = new Map();
  for (const entry of selected) {
    const key = entry.prize?.id ?? NO_PRIZE;
    if (!groups.has(key)) {
      groups.set(key, { title: prizeTitle(entry.prize), nicks: [] });
    }
    // Odul oyun karakterine gidiyor; Kick adi burada ise yaramaz.
    groups.get(key).nicks.push(entry.gameNick || entry.kickUsername);
  }

  const text = [...groups.values()]
    .map((g) => [g.title, ...g.nicks].join('\n'))
    .join('\n\n');

  return { text: text ? `${text}\n` : '', count: selected.length, day };
}

function prizeTitle(prize) {
  if (!prize) return NO_PRIZE;
  const count = prize.count ?? 1;
  // Tek adette "x1" yazmak gereksiz gurultu.
  return count > 1 ? `${prize.name} x${count}` : prize.name;
}

export function exportFilename(day) {
  return `kazananlar-${day ?? 'tumu'}.txt`;
}

/**
 * Havuzdaki katilimcilar, katilim sirasiyla. Kazanan listesiyle ayni mantik:
 * satir basina bir oyun nicki (nick yoksa Kick adi).
 *
 * @param {Array<object>} participants giveaway.snapshot().participants
 */
export function buildParticipantsExport(participants) {
  const satirlar = participants.map((p) => p.gameNick || p.username);
  return { text: satirlar.length ? `${satirlar.join('\n')}\n` : '', count: satirlar.length };
}

export function participantsFilename(day = localDay()) {
  return `katilimcilar-${day}.txt`;
}
