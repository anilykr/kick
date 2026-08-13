/**
 * Oyun nicki ile ilgili ortak kurallar.
 *
 * Nick SAKLANIRKEN harfe dokunulmaz - odul oyundaki karaktere gidiyor,
 * listede ve duyuruda yazildigi gibi gorunmeli.
 *
 * KARSILASTIRIRKEN ise harf gozetilmez: 'Rionide' ile 'rionide' ayni
 * karakterdir, yoksa ayni kisi iki hesapla iki kez katilir ya da menden
 * kacardi. Bunun icin duz toLowerCase yetmiyor - Turkce'de I/İ ciftleri
 * locale'e gore farkli kuculuyor ('IŞIK' -> 'işik', 'Işık' -> 'işık').
 * O yuzden once tum I ailesi tek harfe indiriliyor.
 */

// Sohbete duvar gibi metin yapistirilirsa listeler okunmaz hale gelmesin.
const MAX_NICK_LENGTH = 64;

/**
 * Mesajdan gelen ham nicki listeye/kayda girecek hale getirir: bastaki ve
 * sondaki bosluklar atilir, aradaki bosluklar tek boslugla sadelestirilir.
 * Harfler oldugu gibi kalir.
 */
export function normalizeNick(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, MAX_NICK_LENGTH);
}

/**
 * Nickin karsilastirma anahtari. Listede/kayitta bu DEGIL, normalizeNick
 * ciktisi saklanir; bu yalnizca "ayni karakter mi" sorusunu cevaplar.
 *
 * I, İ, ı, i tek harfe iniyor: 'IŞIK', 'Işık' ve 'ışık' ayni anahtari verir.
 * Turkce klavyeyle 'İsmail', ingilizce klavyeyle 'Ismail' yazan da esitlenir.
 */
export function nickKey(nick) {
  return normalizeNick(nick)
    .normalize('NFC')
    .replace(/[İIıi]/g, 'i')
    // Onceden kucultulmus kayitlarda 'İ' -> 'i' + birlesik nokta olarak kalmis
    // olabilir; o noktayi da atiyoruz.
    .replace(/̇/g, '')
    .toLowerCase();
}

/** Iki oyun nicki ayni karaktere mi ait - harf gozetmeden. */
export function sameNick(a, b) {
  const x = nickKey(a);
  return Boolean(x) && x === nickKey(b);
}
