import { readFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { writeJsonAtomic } from './json-file.js';

const FILE = path.join(
  process.env.KICK_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
  'board.json',
);

/**
 * Kart tahtasi - ikinci cekilis modu.
 *
 * Klasik modda odul cekilis aninda bellidir. Kart modunda ise ekranda
 * kapali kartlar durur, kazanan bir kart secer ve odul acildiginda ortaya
 * cikar.
 *
 * Her kartin arkasinda bir odul var, bos kart yok. Hangi odulden KAC KART
 * olacagini yayinci tahta penceresinde secer.
 *
 * Odul listesindeki "adet" kart sayisi DEGILDIR: "Topaz x25" tek bir odul,
 * kazanana 25 Topaz verilir. Bir kart bu odulun tamamini tasir; ayni odulden
 * uc kart istenirse yayinci uc der.
 *
 * Kapali kartlarin odulu panele HIC gonderilmez (bkz. publicList): tarayici
 * tarafinda durursa yayinda sizabilir.
 */
export class Board {
  /** @type {Array<{no: number, prize: object, revealed: boolean, at: string|null, winner: object|null}>} */
  #cards = [];
  #createdAt = null;
  #loaded = false;

  async load() {
    if (this.#loaded) return;
    try {
      const raw = JSON.parse(await readFile(FILE, 'utf8'));
      this.#cards = Array.isArray(raw?.cards) ? raw.cards : [];
      this.#createdAt = raw?.createdAt ?? null;
    } catch {
      this.#cards = [];
      this.#createdAt = null;
    }
    this.#loaded = true;
  }

  /**
   * Secime gore yeni tahta kurar ve kartlari karistirir.
   *
   * @param {Array<{prize: object, cards: number}>} secimler
   *   prize: odul kaydi (adediyle birlikte; kart o odulun tamamini tasir)
   *   cards: bu odulden kac kart olacagi
   */
  async build(secimler = []) {
    const havuz = [];
    for (const { prize, cards } of secimler) {
      const kartSayisi = Math.max(0, Math.floor(Number(cards) || 0));
      if (!prize || kartSayisi === 0) continue;

      for (let i = 0; i < kartSayisi; i += 1) {
        havuz.push({
          id: prize.id,
          name: prize.name,
          // Odulun adedi kartla birlikte tasiniyor: "Topaz x25" tek kart.
          count: Math.max(1, Number(prize.count) || 1),
          image: prize.image ?? null,
          url: prize.url ?? null,
        });
      }
    }

    karistir(havuz);
    this.#cards = havuz.map((prize, i) => ({
      no: i + 1,
      prize,
      revealed: false,
      at: null,
      winner: null,
    }));
    this.#createdAt = new Date().toISOString();

    await this.#persist();
    return this.state();
  }

  /** Tahtayi tamamen kaldirir. */
  async clear() {
    this.#cards = [];
    this.#createdAt = null;
    await this.#persist();
    return this.state();
  }

  /**
   * Bir karti acar.
   * @param {number} no kart numarasi
   * @param {{gameNick: string, kickUsername: string}|null} winner karti secen
   * @returns {object|null} acilan kart; numara yoksa ya da zaten aciksa null
   */
  async reveal(no, winner = null) {
    const card = this.#cards.find((c) => c.no === Number(no));
    if (!card || card.revealed) return null;

    card.revealed = true;
    card.at = new Date().toISOString();
    card.winner = winner
      ? { gameNick: winner.gameNick ?? '', kickUsername: winner.kickUsername ?? '' }
      : null;

    await this.#persist();
    return card;
  }

  /** Panele gidecek hali: kapali kartlarin odulu YOK. */
  publicList() {
    return this.#cards.map((c) =>
      c.revealed
        ? { no: c.no, revealed: true, prize: c.prize, winner: c.winner, at: c.at }
        : { no: c.no, revealed: false },
    );
  }

  state() {
    return {
      createdAt: this.#createdAt,
      total: this.#cards.length,
      revealed: this.#cards.filter((c) => c.revealed).length,
      cards: this.publicList(),
    };
  }

  get total() {
    return this.#cards.length;
  }

  get remaining() {
    return this.#cards.filter((c) => !c.revealed).length;
  }

  async #persist() {
    try {
      await writeJsonAtomic(FILE, { createdAt: this.#createdAt, cards: this.#cards });
    } catch (err) {
      console.error(`❌ kart tahtasi yazilamadi: ${err.message}`);
    }
  }
}

/** Fisher-Yates; Math.random yerine crypto - cekilisin her yeri gibi. */
function karistir(list) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
