import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { stripNames, placeWinner } from '../public/slot.js';

const HAVUZ = ['Rionide', 'Kral Ahmet', 'IŞIK', 'Dark Lord', 'Semaver'];

/** Yan yana ayni isim var mi? Varsa ilkinin indeksini doner. */
const ardisikTekrar = (cells) => cells.findIndex((ad, i) => i > 0 && ad === cells[i - 1]);

describe('Çark şeridi', () => {
  test('istenen uzunlukta serit uretir', () => {
    assert.equal(stripNames(HAVUZ, 40).length, 40);
    assert.equal(stripNames(HAVUZ, 3).length, 3);
  });

  test('yalnizca havuzdaki isimleri kullanir', () => {
    const serit = stripNames(HAVUZ, 40);
    assert.ok(serit.every((ad) => HAVUZ.includes(ad)));
  });

  test('AYNI ISIM YAN YANA GELMEZ', () => {
    // Karistirma rastgele; tek denemede sansli olmamak icin cok kez.
    for (let i = 0; i < 300; i += 1) {
      const serit = stripNames(HAVUZ, 40);
      const yer = ardisikTekrar(serit);
      assert.equal(yer, -1, `${i}. denemede ${yer}. hucrede tekrar: ${serit[yer]}`);
    }
  });

  test('iki kisilik havuzda da yan yana tekrar olmaz', () => {
    for (let i = 0; i < 200; i += 1) {
      assert.equal(ardisikTekrar(stripNames(['Ali', 'Veli'], 40)), -1);
    }
  });

  test('tek kisilik havuzda tekrar kacinilmaz ama patlamaz', () => {
    const serit = stripNames(['Yalnız'], 40);
    assert.equal(serit.length, 40);
    assert.ok(serit.every((ad) => ad === 'Yalnız'));
  });

  test('bos havuz bos serit verir', () => {
    assert.deepEqual(stripNames([], 40), []);
  });
});

describe('Kazananın şeride yerleşmesi', () => {
  test('kazanan tam istenen hucreye konur', () => {
    const serit = placeWinner(stripNames(HAVUZ, 40), 32, 'Kral Ahmet', HAVUZ);
    assert.equal(serit[32], 'Kral Ahmet');
  });

  test('kazananin komsulari ayni isim olmaz', () => {
    for (let i = 0; i < 300; i += 1) {
      const serit = placeWinner(stripNames(HAVUZ, 40), 32, 'Rionide', HAVUZ);
      assert.notEqual(serit[31], 'Rionide');
      assert.notEqual(serit[33], 'Rionide');
    }
  });

  test('havuzda yalnizca kazanan varsa komsu degistirilemez, hata da vermez', () => {
    const serit = placeWinner(stripNames(['Tek'], 40), 32, 'Tek', ['Tek']);
    assert.equal(serit[32], 'Tek');
    assert.equal(serit.length, 40);
  });

  test('serit sinirlarinda calisir', () => {
    const bas = placeWinner(stripNames(HAVUZ, 40), 0, 'Rionide', HAVUZ);
    assert.equal(bas[0], 'Rionide');
    assert.notEqual(bas[1], 'Rionide');

    const son = placeWinner(stripNames(HAVUZ, 40), 39, 'Rionide', HAVUZ);
    assert.equal(son[39], 'Rionide');
    assert.notEqual(son[38], 'Rionide');
  });
});
