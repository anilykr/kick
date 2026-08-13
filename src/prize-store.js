import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Testler KICK_DATA_DIR ile baska bir dizine yonlendirebilsin diye ayri
// tutuluyor: gercek odul listesi yanlislikla silinmemeli.
const FILE = path.join(
  process.env.KICK_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
  'prizes.json',
);

/**
 * Odul listesi ve o an dagitilan odul.
 *
 * Yayinci oyun sitesindeki esya bagintisini yapistirir, adi ve gorseli
 * cekilir (bkz. prize-scraper.js), liste kalici olarak saklanir.
 */
export class PrizeStore {
  /** @type {Array<{id: string, name: string, image: string, url: string, addedAt: string}>} */
  #items = [];
  #activeId = null;
  #loaded = false;

  async load() {
    if (this.#loaded) return;
    try {
      const raw = JSON.parse(await readFile(FILE, 'utf8'));
      // Adet alani sonradan eklendi; eski kayitlarda 1 sayiliyor.
      this.#items = (Array.isArray(raw.items) ? raw.items : []).map((p) => ({
        ...p,
        count: normalizeCount(p.count),
      }));
      this.#activeId = raw.activeId ?? null;
    } catch {
      this.#items = [];
      this.#activeId = null;
    }
    this.#loaded = true;
  }

  list() {
    return this.#items;
  }

  get activeId() {
    return this.#activeId;
  }

  /** O an dagitilan odul; liste bossa null. */
  get active() {
    return this.#items.find((p) => p.id === this.#activeId) ?? null;
  }

  /** Ekler ve aktif yapar. Ayni esya zaten varsa bilgilerini tazeler. */
  async add(prize, count = 1) {
    const entry = { ...prize, count: normalizeCount(count) };
    const existing = this.#items.find((p) => p.id === prize.id);
    if (existing) {
      Object.assign(existing, entry);
    } else {
      this.#items.unshift({ ...entry, addedAt: new Date().toISOString() });
    }
    this.#activeId = prize.id;
    await this.#persist();
    return this.active;
  }

  /** Kazanana kac adet verilecegi. */
  async setCount(id, count) {
    const item = this.#items.find((p) => p.id === id);
    if (!item) throw new Error('ödül listede yok');
    item.count = normalizeCount(count);
    await this.#persist();
    return item;
  }

  async remove(id) {
    this.#items = this.#items.filter((p) => p.id !== id);
    // Aktif odul silindiyse listenin basindakine gec.
    if (this.#activeId === id) this.#activeId = this.#items[0]?.id ?? null;
    await this.#persist();
  }

  async setActive(id) {
    if (!this.#items.some((p) => p.id === id)) throw new Error('ödül listede yok');
    this.#activeId = id;
    await this.#persist();
    return this.active;
  }

  async #persist() {
    // Once gecici dosyaya yazip tasiyoruz: yazma sirasinda cokme olursa
    // mevcut liste bozulmasin.
    const tmp = `${FILE}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify({ activeId: this.#activeId, items: this.#items }, null, 2));
      await rename(tmp, FILE);
    } catch (err) {
      console.error(`❌ ödül listesi yazılamadı: ${err.message}`);
    }
  }
}

function normalizeCount(value) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 999_999) : 1;
}
