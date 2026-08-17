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

/**
 * Havuzu karistirarak istenen uzunluga tamamlar.
 *
 * Serit havuzdan uzun oldugu icin isimler tekrar eder; ama AYNI ISIM YAN
 * YANA gelmemeli - iki kez katilmis gibi gorunuyordu. Tur sinirinda (bir
 * karisimin sonu ile digerinin basi) bu kolayca oluyordu, o yuzden her tur
 * eklerken bas eleman oncekiyle ayniysa takas ediliyor.
 *
 * Tek isim varsa tekrar kacinilmaz; o durumda kural uygulanmaz.
 */
export function stripNames(names, length) {
  const out = [];
  if (names.length === 0) return out;

  while (out.length < length) {
    const shuffled = karistir(names);

    // Tur sinirinda ayni isim art arda gelmesin.
    if (out.length > 0 && names.length > 1 && shuffled[0] === out.at(-1)) {
      const j = 1 + Math.floor(Math.random() * (shuffled.length - 1));
      [shuffled[0], shuffled[j]] = [shuffled[j], shuffled[0]];
    }
    out.push(...shuffled);
  }
  return out.slice(0, length);
}

/**
 * Kazanani seride yerlestirir. Yerlestirdigimiz yerde komsusu da ayni isim
 * olabiliyordu; komsulari havuzdaki baska bir isimle degistiriyoruz.
 */
export function placeWinner(cells, index, winner, names) {
  cells[index] = winner;
  if (names.length < 2) return cells;

  const baskaIsim = () => {
    const digerleri = names.filter((n) => n !== winner);
    if (digerleri.length === 0) return null;
    return digerleri[Math.floor(Math.random() * digerleri.length)];
  };

  for (const komsu of [index - 1, index + 1]) {
    if (komsu < 0 || komsu >= cells.length) continue;
    if (cells[komsu] !== winner) continue;
    const yeni = baskaIsim();
    if (yeni) cells[komsu] = yeni;
  }
  return cells;
}

function karistir(names) {
  const out = names.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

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
    this.#fill(stripNames(names, MIN_CELLS));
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
    const cells = stripNames(names, Math.max(MIN_CELLS, WINNER_AT + 8));
    this.#fill(placeWinner(cells, WINNER_AT, winner, names));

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
