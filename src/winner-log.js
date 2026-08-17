import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { localDay, daysBetween } from './export.js';
import { sameNick } from './nick.js';
import { writeJsonAtomic } from './json-file.js';

// Testler KICK_DATA_DIR ile baska bir dizine yonlendirebilsin diye ayri
// tutuluyor: gercek cekilis gecmisi yanlislikla silinmemeli.
const LOG_FILE = path.join(
  process.env.KICK_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
  'winners.json',
);

/**
 * Kalici kazanan kaydi.
 *
 * Cekilisler arasinda ve bot yeniden baslatildiktan sonra da yasar. Kimlik
 * olarak Kick kullanici adi degil OYUN NICKI kullaniliyor: odul oyun
 * karakterine gidiyor, ayni kisi farkli Kick hesabindan da yazabilir.
 */
export class WinnerLog {
  /** @type {Array<{gameNick: string, kickUsername: string, at: string, keyword: string}>} */
  #entries = [];
  #loaded = false;

  async load() {
    if (this.#loaded) return;
    try {
      const raw = JSON.parse(await readFile(LOG_FILE, 'utf8'));
      this.#entries = Array.isArray(raw) ? raw : [];
    } catch {
      this.#entries = [];
    }
    this.#loaded = true;
  }

  /** Oyun nickine gore en son kazanma kaydi; nick birebir eslesir. */
  lastWin(gameNick) {
    if (!gameNick) return null;
    // Kayitlar sona eklendigi icin sondan aramak en yeniyi bulur.
    for (let i = this.#entries.length - 1; i >= 0; i -= 1) {
      if (sameNick(this.#entries[i].gameNick, gameNick)) return this.#entries[i];
    }
    return null;
  }

  /** Bir oyun nickinin tum kazanmalari, en yeniden eskiye. */
  winsFor(gameNick) {
    if (!gameNick) return [];
    return this.#entries.filter((e) => sameNick(e.gameNick, gameNick)).reverse();
  }

  /**
   * Son kazanmanin uzerinden gecen TAKVIM gunu; hic kazanmamissa null.
   * Bugun kazandiysa 0, dun kazandiysa saat kacta olursa olsun 1.
   */
  daysSinceLastWin(gameNick) {
    const last = this.lastWin(gameNick);
    if (!last) return null;
    return daysBetween(last.at);
  }

  async record({ gameNick, kickUsername, keyword, prize }) {
    const entry = {
      gameNick,
      kickUsername,
      keyword: keyword ?? '',
      // Odulun o anki hali saklaniyor: liste sonradan degisse bile
      // gecmiste kimin ne kazandigi degismesin. Adet de kayda giriyor -
      // yoksa disa aktarimda "Topaz x45" yerine sadece "Topaz" yazardi.
      prize: prize
        ? {
            id: prize.id,
            name: prize.name,
            count: prize.count ?? 1,
            image: prize.image,
            url: prize.url,
          }
        : null,
      at: new Date().toISOString(),
    };
    this.#entries.push(entry);
    await this.#persist();
    return entry;
  }

  /**
   * Bir kazanma kaydini siler (yayinci odulu iptal etti).
   *
   * Kayitlarin kimligi yok; zaman damgasi tek kazananli cekiliste benzersiz.
   * Yine de nickle birlikte esliyoruz ki yanlis kayit silinmesin.
   *
   * @returns {object|null} silinen kayit
   */
  async remove({ at, gameNick }) {
    const i = this.#entries.findIndex(
      (e) => e.at === at && (!gameNick || sameNick(e.gameNick, gameNick)),
    );
    if (i === -1) return null;

    const [silinen] = this.#entries.splice(i, 1);
    await this.#persist();
    return silinen;
  }

  /**
   * Kayda sonradan odul ekler - kart modunda kazanan once belli oluyor,
   * odul kart acilinca ortaya cikiyor.
   *
   * @returns {object|null} guncellenen kayit
   */
  async setPrize({ at, prize }) {
    const entry = this.#entries.find((e) => e.at === at);
    if (!entry) return null;

    entry.prize = prize
      ? {
          id: prize.id,
          name: prize.name,
          count: prize.count ?? 1,
          image: prize.image,
          url: prize.url,
        }
      : null;
    await this.#persist();
    return entry;
  }

  /** En yeniden eskiye dogru son N kayit. */
  recent(limit = 50) {
    return this.#entries.slice(-limit).reverse();
  }

  /** Tum kayitlar, kronolojik sirada (disari aktarim icin). */
  all() {
    return this.#entries;
  }

  /**
   * Belirli bir gunun kazananlari, en yeniden eskiye.
   * Panelin "Kazananlar" sutunu her cekilis gunu sifirdan baslasin diye.
   */
  onDay(day = localDay()) {
    return this.#entries.filter((e) => localDay(e.at) === day).reverse();
  }

  /**
   * Gune gore gruplanmis tum gecmis; en yeni gun basta.
   * @returns {Array<{day: string, entries: Array<object>}>}
   */
  byDay() {
    const groups = new Map();
    for (const entry of this.#entries) {
      const day = localDay(entry.at);
      if (!groups.has(day)) groups.set(day, []);
      // Gun icinde de en yeni ustte olsun.
      groups.get(day).unshift(entry);
    }
    return [...groups.entries()]
      .map(([day, entries]) => ({ day, entries }))
      .sort((a, b) => b.day.localeCompare(a.day));
  }

  get size() {
    return this.#entries.length;
  }

  async #persist() {
    // Coklu cekiliste kazananlar ayni anda kayda giriyor; yazmalar
    // writeJsonAtomic icinde siraya diziliyor.
    try {
      await writeJsonAtomic(LOG_FILE, this.#entries);
    } catch (err) {
      console.error(`❌ kazanan kaydi yazilamadi: ${err.message}`);
    }
  }
}
