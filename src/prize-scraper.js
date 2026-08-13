/**
 * Oyun sitesindeki esya sayfasindan odul bilgisi cikarir.
 *
 * Ornek: https://dwar.gen.tr/artifact_info.php?artikul_id=25596
 *
 * Kick'in aksine bu site Cloudflare arkasinda degil, Node'dan dogrudan
 * cekilebiliyor - panel proxysine gerek yok.
 */

const DEFAULT_ORIGIN = 'https://dwar.gen.tr';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export async function fetchPrize(rawUrl) {
  const url = new URL(String(rawUrl).trim());
  const id = url.searchParams.get('artikul_id');
  if (!id) throw new Error('bağlantıda artikul_id yok');

  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`sayfa alınamadı (HTTP ${res.status})`);
  const html = await res.text();

  const name = extractName(html, id);
  const image = extractImage(html, id, url.origin);
  if (!name) throw new Error('ürün adı bulunamadı');

  return { id, name, image, url: url.href };
}

/**
 * Ad sayfa basligindan geliyor: "İçerik Kutusu 1 - Dragons War: ..."
 * Site adini ayirip yalniz urun adini birakiyoruz.
 */
function extractName(html, id) {
  const title = html.match(/<title>\s*([\s\S]*?)\s*<\/title>/i)?.[1];
  if (title) {
    const clean = decodeEntities(title).split(' - ')[0].trim();
    if (clean) return clean;
  }
  // Yedek: sayfadaki art_alt kayitlarindan ayni id'yi ara.
  return findInArtAlt(html, id)?.title ?? null;
}

/**
 * Gorsel, esyanin kutusunu cizen table'in background niteliginde duruyor;
 * bu nitelik her esyada farkli, yani cerceve degil urunun kendi ikonu.
 */
function extractImage(html, id, origin) {
  const anchor = html.indexOf(`art_id="${id}"`);
  if (anchor > 0) {
    // Ayni hucreyi saran table geride kaliyor, son background'i aliyoruz.
    const before = html.slice(Math.max(0, anchor - 600), anchor);
    const backgrounds = [...before.matchAll(/background="([^"]+)"/gi)];
    const path = backgrounds.at(-1)?.[1];
    if (path) return absolute(path, origin);
  }

  const alt = findInArtAlt(html, id);
  return alt?.image ? absolute(alt.image, origin) : null;
}

/** Sayfa, icindeki esyalari art_alt[...] = {...} seklinde de tasiyor. */
function findInArtAlt(html, id) {
  for (const [, json] of html.matchAll(/art_alt\["[^"]+"\]\s*=\s*(\{.*?\});/gs)) {
    try {
      const obj = JSON.parse(json);
      if (String(obj.id) === String(id)) return obj;
    } catch {
      // bozuk kayit - atla
    }
  }
  return null;
}

function absolute(path, origin) {
  return new URL(path.replace(/\\\//g, '/'), `${origin || DEFAULT_ORIGIN}/`).href;
}

export { DEFAULT_ORIGIN };

function decodeEntities(text) {
  return text
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&nbsp;', ' ');
}
