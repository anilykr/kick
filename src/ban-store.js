import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Testler KICK_DATA_DIR ile baska bir dizine yonlendirebilsin diye ayri
// tutuluyor: gercek men listesi yanlislikla silinmemeli.
const FILE = path.join(
  process.env.KICK_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
  'banned.json',
);

/**
 * Cekilise girmesi engellenen kisiler. Kalicidir: bot yeniden baslasa da
 * men durumu surer.
 *
 * Hem oyun nicki hem Kick adi saklaniyor ve ikisinden biri tutarsa kisi
 * elenir - boylece Kick hesabini degistirip tekrar girmek ise yaramaz.
 */
export class BanStore {
  /** @type {Array<{gameNick: string, kickUsername: string, at: string}>} */
  #entries = [];
  #nicks = new Set();
  #users = new Set();
  #loaded = false;

  async load() {
    if (this.#loaded) return;
    try {
      const raw = JSON.parse(await readFile(FILE, 'utf8'));
      this.#entries = Array.isArray(raw) ? raw : [];
    } catch {
      this.#entries = [];
    }
    this.#reindex();
    this.#loaded = true;
  }

  #reindex() {
    this.#nicks = new Set(this.#entries.map((e) => e.gameNick?.toLowerCase()).filter(Boolean));
    this.#users = new Set(this.#entries.map((e) => e.kickUsername?.toLowerCase()).filter(Boolean));
  }

  isBanned(kickUsername, gameNick) {
    return (
      this.#users.has(kickUsername?.toLowerCase()) || this.#nicks.has(gameNick?.toLowerCase())
    );
  }

  list() {
    return this.#entries;
  }

  async add({ kickUsername, gameNick }) {
    if (!kickUsername && !gameNick) throw new Error('men edilecek kişi belirtilmedi');
    if (this.isBanned(kickUsername, gameNick)) return this.#entries;

    this.#entries.unshift({
      gameNick: gameNick ?? '',
      kickUsername: kickUsername ?? '',
      at: new Date().toISOString(),
    });
    this.#reindex();
    await this.#persist();
    return this.#entries;
  }

  /** Kayit, oyun nicki ya da Kick adi ile kaldirilabilir. */
  async remove(key) {
    const k = String(key).toLowerCase();
    this.#entries = this.#entries.filter(
      (e) => e.gameNick?.toLowerCase() !== k && e.kickUsername?.toLowerCase() !== k,
    );
    this.#reindex();
    await this.#persist();
    return this.#entries;
  }

  async #persist() {
    // Once gecici dosyaya yazip tasiyoruz: yazma sirasinda cokme olursa
    // mevcut liste bozulmasin.
    const tmp = `${FILE}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify(this.#entries, null, 2));
      await rename(tmp, FILE);
    } catch (err) {
      console.error(`❌ men listesi yazılamadı: ${err.message}`);
    }
  }
}
