import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { localDay } from './export.js';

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

  /** Oyun nickine gore en son kazanma kaydi. */
  lastWin(gameNick) {
    if (!gameNick) return null;
    const key = gameNick.toLowerCase();
    // Kayitlar sona eklendigi icin sondan aramak en yeniyi bulur.
    for (let i = this.#entries.length - 1; i >= 0; i -= 1) {
      if (this.#entries[i].gameNick?.toLowerCase() === key) return this.#entries[i];
    }
    return null;
  }

  /** Son kazanmanin uzerinden gecen gun sayisi; hic kazanmamissa null. */
  daysSinceLastWin(gameNick) {
    const last = this.lastWin(gameNick);
    if (!last) return null;
    return Math.floor((Date.now() - new Date(last.at).getTime()) / 86_400_000);
  }

  async record({ gameNick, kickUsername, keyword, prize }) {
    const entry = {
      gameNick,
      kickUsername,
      keyword: keyword ?? '',
      // Odulun o anki hali saklaniyor: liste sonradan degisse bile
      // gecmiste kimin ne kazandigi degismesin.
      prize: prize ? { id: prize.id, name: prize.name, image: prize.image, url: prize.url } : null,
      at: new Date().toISOString(),
    };
    this.#entries.push(entry);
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
    // Once gecici dosyaya yazip taşıyoruz: yazma sirasinda cokme olursa
    // mevcut kayit bozulmasin.
    const tmp = `${LOG_FILE}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify(this.#entries, null, 2));
      await rename(tmp, LOG_FILE);
    } catch (err) {
      console.error(`❌ kazanan kaydi yazilamadi: ${err.message}`);
    }
  }
}
