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

/**
 * Site iki farkli bagintiyla ayni sayfayi aciyor:
 *   artikul_id  -> esya turu    (artifact_info.php?artikul_id=25596)
 *   artifact_id -> tekil esya   (artifact_info.php?artifact_id=194402633)
 * Ikisini de kabul ediyoruz.
 */
const ID_PARAMS = ['artikul_id', 'artifact_id'];

export async function fetchPrize(rawUrl) {
  const url = new URL(String(rawUrl).trim());
  const id = ID_PARAMS.map((p) => url.searchParams.get(p)).find(Boolean);
  if (!id) throw new Error('bağlantıda artikul_id ya da artifact_id yok');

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
  // 1) En kesin yol: esyanin kendi hucresini bulup onu saran table'a bak.
  const anchor = html.indexOf(`art_id="${id}"`);
  if (anchor > 0) {
    const before = html.slice(Math.max(0, anchor - 600), anchor);
    const path = [...before.matchAll(/background="([^"]+)"/gi)].at(-1)?.[1];
    if (path) return absolute(path, origin);
  }

  // 2) Sayfa esyayi art_alt kaydi olarak da tasiyor olabilir.
  const alt = findInArtAlt(html, id);
  if (alt?.image) return absolute(alt.image, origin);

  // 3) artifact_id sayfalarinda art_id niteligi yok. Bu sayfalarda
  //    /artifacts/ altina isaret eden tek bir background bulunuyor ve
  //    o da esyanin gorseli.
  const generic = html.match(/background="([^"]*\/artifacts\/[^"]+)"/i)?.[1];
  return generic ? absolute(generic, origin) : null;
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
