import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Testler KICK_DATA_DIR ile baska bir dizine yonlendirebilsin diye ayri
// tutuluyor: gercek kayitlarin yanlislikla silinmesini engelliyor.
const CACHE_FILE = path.join(
  process.env.KICK_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
  '.channel-cache.json',
);

/**
 * chatroom_id sadece Cloudflare arkasindaki uctan alinabiliyor, yani ilk
 * cozumleme icin panelin acik olmasi gerekiyor. Ama bu deger kanal basina
 * sabit; bir kez cozup diske yaziyoruz ve sonraki aciliklarda bot panel
 * beklemeden dogrudan chat'e baglaniyor.
 */
export async function loadChannel(slug) {
  try {
    const cached = JSON.parse(await readFile(CACHE_FILE, 'utf8'));
    // Kanal degistiyse eski kayit ise yaramaz.
    return cached.slug?.toLowerCase() === slug.toLowerCase() ? cached : null;
  } catch {
    return null;
  }
}

export async function saveChannel(channel) {
  try {
    await writeFile(CACHE_FILE, JSON.stringify(channel, null, 2));
  } catch (err) {
    // Cache yazilamamasi olumcul degil, sadece her acilista panel gerekir.
    console.warn(`⚠️  kanal onbellegi yazilamadi: ${err.message}`);
  }
}
