import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseEntry } from '../src/giveaway.js';
import { normalizeNick, nickKey, sameNick } from '../src/nick.js';

const nick = (content, keyword = 'kutu') => parseEntry(content, keyword).gameNick;

describe('parseEntry — mesajdan nick cikarma', () => {
  test('tek kelimelik nick', () => {
    assert.deepEqual(parseEntry('kutu Rionide', 'kutu'), { ok: true, gameNick: 'Rionide' });
  });

  test('kelimeden sonrasinin TAMAMI nick sayilir', () => {
    assert.equal(nick('kutu Kral Ahmet'), 'Kral Ahmet');
    assert.equal(nick('kutu Dark Lord Of Pain'), 'Dark Lord Of Pain');
  });

  test('fazla bosluklar sadelesir, bas/son bosluk atilir', () => {
    assert.equal(nick('  kutu   Kral   Ahmet  '), 'Kral Ahmet');
    assert.equal(nick('kutu\tKral\tAhmet'), 'Kral Ahmet');
  });

  test('anahtar kelime buyuk/kucuk harf gozetmez', () => {
    assert.equal(nick('KUTU Rionide'), 'Rionide');
    assert.equal(nick('KuTu Rionide'), 'Rionide');
  });

  test('nickin harfleri oldugu gibi kalir', () => {
    assert.equal(nick('kutu IŞIK Bey'), 'IŞIK Bey');
    assert.equal(nick('kutu İsmail'), 'İsmail');
    assert.equal(nick('kutu rIoNiDe'), 'rIoNiDe');
  });

  test('kelimenin ardindan bosluk sart — "kutucuk" eslesmez', () => {
    assert.equal(parseEntry('kutucuk Rionide', 'kutu').ok, false);
    assert.equal(parseEntry('kutular', 'kutu').ok, false);
  });

  test('kelime mesajin basinda olmali', () => {
    assert.equal(parseEntry('ben de kutu Rionide', 'kutu').ok, false);
    assert.equal(parseEntry('Rionide', 'kutu').ok, false);
  });

  test('yalniz kelime yazilirsa nick bos doner', () => {
    assert.deepEqual(parseEntry('kutu', 'kutu'), { ok: true, gameNick: '' });
    assert.deepEqual(parseEntry('kutu   ', 'kutu'), { ok: true, gameNick: '' });
  });

  test('anahtar kelime bos ise mesajin tamami nick', () => {
    assert.equal(parseEntry('Kral Ahmet', '').gameNick, 'Kral Ahmet');
  });

  test('cok uzun mesaj 64 karakterde kesilir', () => {
    const uzun = 'A'.repeat(200);
    assert.equal(nick(`kutu ${uzun}`).length, 64);
  });

  test('emoji ve noktalama nickin parcasi olur (katilimci sadece nickini yazmali)', () => {
    // Bilinen taviz: kelimeden sonra laf edenlerin nicki kirli kaydolur.
    assert.equal(nick('kutu Rionide bol şans 🎉'), 'Rionide bol şans 🎉');
  });
});

describe('normalizeNick / sameNick', () => {
  test('bosluk sadelesir, harf degismez', () => {
    assert.equal(normalizeNick('  Kral   Ahmet '), 'Kral Ahmet');
    assert.equal(normalizeNick('IŞIK'), 'IŞIK');
  });

  test('null/undefined bos string olur', () => {
    assert.equal(normalizeNick(null), '');
    assert.equal(normalizeNick(undefined), '');
  });

  test('sameNick harf ve bosluk farkini gozetmez', () => {
    assert.equal(sameNick('Kral  Ahmet', 'Kral Ahmet'), true);
    assert.equal(sameNick('Rionide', 'rionide'), true);
    assert.equal(sameNick('RIONIDE', 'RiOnIdE'), true);
  });

  test('sameNick farkli nickleri ayirir', () => {
    assert.equal(sameNick('Kral Ahmet', 'Kral Veli'), false);
    assert.equal(sameNick('Kral Ahmet', 'Kral'), false);
    assert.equal(sameNick('Rionide', 'Rionidee'), false);
  });

  test('bos nick hicbir seyle eslesmez', () => {
    assert.equal(sameNick('', ''), false);
    assert.equal(sameNick(null, 'Rionide'), false);
  });

  test('Turkce I/İ ciftleri esitlenir', () => {
    // Duz toLowerCase burada patliyordu: 'IŞIK' -> 'işik', 'Işık' -> 'işık'.
    assert.equal(sameNick('IŞIK', 'Işık'), true);
    assert.equal(sameNick('IŞIK', 'ışık'), true);
    assert.equal(sameNick('İsmail', 'ismail'), true);
    assert.equal(sameNick('İsmail', 'Ismail'), true);
    // Ingilizce klavyeyle yazilan ASCII nickler de bozulmamali.
    assert.equal(sameNick('RIO', 'Rio'), true);
  });

  test('anahtar yalnizca karsilastirma icin — saklanan nick degismez', () => {
    assert.equal(nickKey('Kral AHMET'), 'kral ahmet');
    assert.equal(normalizeNick('Kral AHMET'), 'Kral AHMET');
  });

  test('diger Turkce harfler ayirt edici kalir', () => {
    assert.equal(sameNick('Şahin', 'Sahin'), false);
    assert.equal(sameNick('Güneş', 'Gunes'), false);
  });
});
