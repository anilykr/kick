/**
 * Slot makinesi animasyonu.
 *
 * Isimler yatay bir serit halinde kayar, yavaslar ve kazanan tam ortadaki
 * isaretcinin altinda durur. Serit chat'ten gelen gercek oyun nicklerinden
 * kuruluyor ve kazananin nerede duracagi bastan hesaplaniyor - yani ekranda
 * gorulen sonuc sunucunun sectigi kazananla birebir ayni.
 */

const CELL = 168;          // hucre genisligi (px) - CSS ile ayni olmali
const GAP = 10;            // hucreler arasi bosluk (px)
const STEP = CELL + GAP;
const MIN_CELLS = 40;      // serit en az bu kadar hucre olmali
const WINNER_AT = 32;      // kazananin serit icindeki yeri (sondan once)

export class Slot {
  #strip;
  #viewport;
  #onDone = null;

  constructor(viewport, strip) {
    this.#viewport = viewport;
    this.#strip = strip;
  }

  /** Kayma olmadan katilimcilari gosterir (bekleme hali). */
  preview(names) {
    this.#reset();
    if (names.length === 0) return;
    this.#fill(this.#repeat(names, MIN_CELLS));
    this.#translate(0, false);
  }

  /**
   * Seridi kaydirip kazananin ustunde durur.
   * @param {string[]} names havuzdaki isimler
   * @param {string} winner kazanan isim
   * @param {number} duration ms
   */
  spin(names, winner, { duration = 5600 } = {}) {
    this.#reset();

    // Serit: kazanani sabit bir noktaya koyup gerisini havuzdan dolduruyoruz.
    const cells = this.#repeat(names, Math.max(MIN_CELLS, WINNER_AT + 8));
    cells[WINNER_AT] = winner;
    this.#fill(cells);

    // Hucre ortasini goruntunun ortasina getir.
    const center = this.#viewport.clientWidth / 2 - CELL / 2;
    // Her seferinde ayni pikselde durmasin: hucre icinde hafif kayma.
    const jitter = (Math.random() - 0.5) * CELL * 0.5;
    const offset = WINNER_AT * STEP - center + jitter;

    return new Promise((resolve) => {
      // Baslangic konumunu uygula, sonra bir kare bekleyip gecise gir;
      // aksi halde tarayici iki degisikligi birlestirip animasyonu atlar.
      this.#translate(0, false);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          this.#strip.style.transition =
            `transform ${duration}ms cubic-bezier(.12, .72, .12, 1)`;
          this.#translate(offset, true);
        });
      });

      this.#onDone = () => {
        this.#strip.children[WINNER_AT]?.classList.add('hit');
        resolve();
      };
      this.#strip.addEventListener('transitionend', this.#handleEnd, { once: true });

      // Gecis olayi gelmezse (sekme arka planda vb.) yine de bitir.
      setTimeout(() => this.#handleEnd(), duration + 400);
    });
  }

  #handleEnd = () => {
    const done = this.#onDone;
    this.#onDone = null;
    done?.();
  };

  #reset() {
    this.#strip.style.transition = 'none';
    this.#strip.replaceChildren();
    this.#onDone = null;
  }

  #translate(px, animated) {
    if (!animated) this.#strip.style.transition = 'none';
    this.#strip.style.transform = `translate3d(${-px}px, 0, 0)`;
  }

  /** Havuzu karistirarak istenen uzunluga tamamlar. */
  #repeat(names, length) {
    const out = [];
    while (out.length < length) {
      // Her turda karistirmak seridin tekrar eden bir desen gibi
      // gorunmesini engelliyor.
      const shuffled = names.slice();
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      out.push(...shuffled);
    }
    return out.slice(0, length);
  }

  #fill(cells) {
    this.#strip.replaceChildren(
      ...cells.map((name) => {
        const el = document.createElement('div');
        el.className = 'slot-cell';
        el.textContent = name;
        el.title = name;
        return el;
      }),
    );
  }
}
