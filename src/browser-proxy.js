import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';

const DEFAULT_TIMEOUT_MS = 15_000;
/** Iki kick.com istegi arasinda birakilacak en kisa sure. */
const MIN_REQUEST_INTERVAL_MS = 3_000;

/**
 * kick.com/api/v2 Cloudflare bot korumasi arkasinda ve Node'dan gelen
 * istekleri TLS parmak izinden taniyip 403 donuyor - baslik eklemek
 * ise yaramiyor (denendi). Bu yuzden istegi acik olan kontrol paneline
 * yaptiriyoruz: Node istegi SSE ile panele yollar, panel fetch eder,
 * sonucu POST /api/proxy-result ile dondurur.
 *
 * DIKKAT: bu yol da garantili degil. Tarayicidan yapilan cross-origin
 * istek "Failed to fetch" ile dusebiliyor - ya Kick bu uca CORS acmiyor
 * ya da Cloudflare challenge donuyor (challenge yanitinda CORS basligi
 * olmadigi icin fetch ayni hatayi veriyor). Bu yuzden chatroom_id icin
 * elle giris yolu da var (bkz. .env KICK_CHATROOM_ID ve panelin
 * "elle gir" kutusu).
 */
export class BrowserProxy extends EventEmitter {
  /** @type {Map<string, {resolve: Function, reject: Function, timer: NodeJS.Timeout}>} */
  #pending = new Map();
  #hasPanel = false;
  #lastRequestAt = 0;

  get connected() {
    return this.#hasPanel;
  }

  setPanelConnected(value) {
    this.#hasPanel = value;
  }

  /**
   * Panele bir URL fetch ettirir ve JSON sonucu dondurur.
   * @returns {Promise<any>} panel 404/403 alirsa null
   */
  fetchJson(url, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    if (!this.#hasPanel) {
      return Promise.reject(new Error('kontrol paneli acik degil'));
    }

    // Hiz freni: kick.com'a arka arkaya istek atmak Cloudflare'in IP tehdit
    // skorunu yukseltiyor ve sonuc olarak normal gezinme de bozuluyor.
    const since = Date.now() - this.#lastRequestAt;
    if (since < MIN_REQUEST_INTERVAL_MS) {
      return Promise.reject(
        new Error(`cok sik istek - ${Math.ceil((MIN_REQUEST_INTERVAL_MS - since) / 1000)} sn bekle`),
      );
    }
    this.#lastRequestAt = Date.now();

    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`panel istegi zaman asimina ugradi: ${url}`));
      }, timeoutMs);

      this.#pending.set(id, { resolve, reject, timer });
      this.emit('request', { type: 'proxy-request', id, url });
    });
  }

  /** Panelden donen sonucu bekleyen promise'e baglar. */
  resolve({ id, ok, data, error }) {
    const entry = this.#pending.get(id);
    if (!entry) return false; // zaman asimina ugramis ya da bilinmeyen id

    clearTimeout(entry.timer);
    this.#pending.delete(id);
    ok ? entry.resolve(data) : entry.reject(new Error(error ?? 'panel istegi basarisiz'));
    return true;
  }

  /** Panel kapandiginda bekleyenleri asili birakmayalim. */
  rejectAll(reason) {
    for (const [, entry] of this.#pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    this.#pending.clear();
  }
}
