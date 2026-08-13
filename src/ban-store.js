import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { normalizeNick, nickKey } from './nick.js';
import { writeJsonAtomic } from './json-file.js';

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
 *
 * Nick yazildigi gibi saklanir ama eslestirme harf gozetmez: menli birinin
 * ayni nicki farkli harflerle yazip donmesi engellensin.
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
    this.#nicks = new Set(this.#entries.map((e) => nickKey(e.gameNick)).filter(Boolean));
    this.#users = new Set(this.#entries.map((e) => e.kickUsername?.toLowerCase()).filter(Boolean));
  }

  isBanned(kickUsername, gameNick) {
    const nick = nickKey(gameNick);
    return this.#users.has(kickUsername?.toLowerCase()) || (Boolean(nick) && this.#nicks.has(nick));
  }

  list() {
    return this.#entries;
  }

  async add({ kickUsername, gameNick }) {
    if (!kickUsername && !gameNick) throw new Error('men edilecek kişi belirtilmedi');
    if (this.isBanned(kickUsername, gameNick)) return this.#entries;

    this.#entries.unshift({
      gameNick: normalizeNick(gameNick),
      kickUsername: kickUsername ?? '',
      at: new Date().toISOString(),
    });
    this.#reindex();
    await this.#persist();
    return this.#entries;
  }

  /** Kayit, oyun nicki (birebir) ya da Kick adi ile kaldirilabilir. */
  async remove(key) {
    const nick = nickKey(key);
    const user = String(key ?? '').toLowerCase();
    // Bos anahtar, nicki bos olan kayitlari silmesin.
    if (!nick && !user) return this.#entries;
    this.#entries = this.#entries.filter(
      (e) => nickKey(e.gameNick) !== nick && e.kickUsername?.toLowerCase() !== user,
    );
    this.#reindex();
    await this.#persist();
    return this.#entries;
  }

  async #persist() {
    try {
      await writeJsonAtomic(FILE, this.#entries);
    } catch (err) {
      console.error(`❌ men listesi yazılamadı: ${err.message}`);
    }
  }
}
