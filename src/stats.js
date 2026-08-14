import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { normalizeNick, nickKey } from './nick.js';
import { writeJsonAtomic } from './json-file.js';
import { localDay, daysBetween } from './export.js';

// Testler KICK_DATA_DIR ile baska bir dizine yonlendirebilsin diye ayri
// tutuluyor: gercek katilim gecmisi yanlislikla silinmemeli.
const FILE = path.join(
  process.env.KICK_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
  'stats.json',
);

/**
 * Katilim gecmisi: kim kac cekilise girdi.
 *
 * Kazananlar winners.json'da; burada "kac kez katildi" tutuluyor ki panelde
 * profil acildiginda kazanma orani gorulebilsin.
 *
 * Olcu birimi GUN: bir yayinda arka arkaya on cekilis yapilsa da o gun bir
 * katilim sayilir. Yayinci "kac cekilise girdi" derken yayin sayisini
 * kastediyor; yoksa cok cekilis yapilan bir gun orani bozardi.
 *
 * Kimlik oyun nicki (harf gozetmeyen anahtar). Nick yazmayanlar Kick adiyla
 * "@kullanici" seklinde tutulur.
 */
export class ParticipationStats {
  /** @type {Map<string, {gameNick: string, kickUsernames: string[], draws: number, firstSeen: string, lastSeen: string}>} */
  #entries = new Map();
  #loaded = false;

  async load() {
    if (this.#loaded) return;
    try {
      const raw = JSON.parse(await readFile(FILE, 'utf8'));
      this.#entries = new Map(Object.entries(raw ?? {}));
    } catch {
      this.#entries = new Map();
    }
    this.#loaded = true;
    await this.#migrateGunBazli();
  }

  /**
   * Eski kayitlari gun olcusune cevirir.
   *
   * Sayac onceden her CEKILISTE artiyordu: bir yayinda 19 kez cekilis
   * yapilinca havuzdaki herkes "19 cekilise katildi" gorunuyordu. Oysa o
   * gun tek bir cekilis yapilmisti, sadece 19 kazanan cikarilmisti.
   *
   * Eski kayitta gun kirilimi yok, elimizde yalnizca ilk/son gorulme var:
   * ayni gune dusuyorsa 1, farkli gunlere yayiliyorsa aradaki gun sayisi
   * ustten sinir olarak alinir. Bir kez calisir - donusen kayitta
   * lastDrawDay olustugu icin tekrar dokunulmaz.
   */
  async #migrateGunBazli() {
    let degisti = false;

    for (const entry of this.#entries.values()) {
      if (entry.lastDrawDay) continue; // zaten yeni bicim

      const son = entry.lastSeen ?? entry.firstSeen;
      const ilk = entry.firstSeen ?? son;
      entry.draws = !ilk || !son || localDay(ilk) === localDay(son)
        ? 1
        : Math.max(1, Math.min(entry.draws ?? 1, daysBetween(ilk, son) + 1));
      entry.lastDrawDay = son ? localDay(son) : null;
      degisti = true;
    }

    if (degisti) await this.#persist();
  }

  /** Nicksiz katilanlar da sayilabilsin diye Kick adina duseriz. */
  static keyOf({ gameNick, kickUsername }) {
    return nickKey(gameNick) || (kickUsername ? `@${String(kickUsername).toLowerCase()}` : '');
  }

  /**
   * Bir cekilis turunu isler: o anda havuzda olan herkesin sayaci artar.
   * @param {Array<{gameNick: string, username: string}>} participants
   */
  async recordDraw(participants = []) {
    if (participants.length === 0) return;
    const at = new Date().toISOString();
    const bugun = localDay(at);

    for (const p of participants) {
      const key = ParticipationStats.keyOf({ gameNick: p.gameNick, kickUsername: p.username });
      if (!key) continue;

      const entry = this.#entries.get(key) ?? {
        gameNick: normalizeNick(p.gameNick),
        kickUsernames: [],
        draws: 0,
        lastDrawDay: null,
        firstSeen: at,
        lastSeen: at,
      };
      // Nick yazildigi gibi saklanir; en son yazdigi hali gecerli.
      if (p.gameNick) entry.gameNick = normalizeNick(p.gameNick);
      // Ayni karakteri farkli Kick hesaplarindan oynayan olabiliyor; hepsini
      // tutuyoruz ki yayinci profilde gorsun. En son kullanilan basta.
      if (p.username) {
        entry.kickUsernames = [
          p.username,
          ...entry.kickUsernames.filter((u) => u.toLowerCase() !== p.username.toLowerCase()),
        ].slice(0, 10);
      }
      // Gunun ilk cekilisi sayilir; ayni gunun sonraki cekilisleri artirmaz.
      if (entry.lastDrawDay !== bugun) {
        entry.draws += 1;
        entry.lastDrawDay = bugun;
      }
      entry.lastSeen = at;
      this.#entries.set(key, entry);
    }

    await this.#persist();
  }

  /**
   * Bir kisinin katilim ozeti. Once oyun nickiyle, bulunamazsa daha once
   * kullandigi Kick adiyla araniyor - nickini degistirmis olabilir.
   */
  get({ gameNick, kickUsername } = {}) {
    const key = ParticipationStats.keyOf({ gameNick, kickUsername });
    const direct = key ? this.#entries.get(key) : null;
    if (direct) return direct;

    if (!kickUsername) return null;
    const user = String(kickUsername).toLowerCase();
    for (const entry of this.#entries.values()) {
      if (entry.kickUsernames.some((u) => u.toLowerCase() === user)) return entry;
    }
    return null;
  }

  get size() {
    return this.#entries.size;
  }

  async #persist() {
    try {
      await writeJsonAtomic(FILE, Object.fromEntries(this.#entries));
    } catch (err) {
      console.error(`❌ katilim kaydi yazilamadi: ${err.message}`);
    }
  }
}
