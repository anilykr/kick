import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Gercek kart-oyunlari.json'a dokunmamak icin gecici dizin; modul yolu
// yuklenirken okudugu icin import'tan once ayarlaniyor.
const dizin = await mkdtemp(path.join(os.tmpdir(), 'kart-sunucu-'));
process.env.KICK_DATA_DIR = dizin;
const { createKartServer, oyunHatasi } = await import('../src/kart-sunucu.js');

const oyun = (ad = 'Tüm Kart Nadirleri') => ({
  id: 'o1',
  ad,
  tur: 'kart',
  durum: { oduller: [{ ad: 'Topaz', adet: 2, gorsel: null }], kartlar: [] },
});

describe('Oyunlar sahnesi kaydi', () => {
  let server;
  let adres;
  before(async () => {
    server = createKartServer();
    await new Promise((r) => server.listen(0, r));
    adres = `http://127.0.0.1:${server.address().port}/api/oyunlar`;
  });
  after(async () => {
    server.close();
    await rm(dizin, { recursive: true, force: true });
  });

  const yaz = (govde) => fetch(adres, { method: 'POST', body: JSON.stringify(govde) });

  test('dosya yokken oyunlar null doner (sayfa ilk acilis sayar)', async () => {
    assert.deepEqual(await (await fetch(adres)).json(), { surum: 0, oyunlar: null });
  });

  test('kayit dosyaya yazilir ve surum artar', async () => {
    const res = await yaz({ surum: 0, oyunlar: [oyun()] });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, surum: 1 });

    const dosya = JSON.parse(await readFile(path.join(dizin, 'kart-oyunlari.json'), 'utf8'));
    assert.equal(dosya.surum, 1);
    assert.equal(dosya.oyunlar[0].durum.oduller[0].ad, 'Topaz');
  });

  test('eski surume dayanan kayit reddedilir ve guncel hal doner', async () => {
    const res = await yaz({ surum: 0, oyunlar: [oyun('Ezmeye calisan sekme')] });
    assert.equal(res.status, 409);
    const veri = await res.json();
    assert.equal(veri.surum, 1);
    assert.equal(veri.oyunlar[0].ad, 'Tüm Kart Nadirleri');
  });

  test('bozuk istek kaydi ezmez', async () => {
    assert.equal((await fetch(adres, { method: 'POST', body: 'bozuk' })).status, 400);
    assert.equal((await yaz({ surum: 1, oyunlar: [{ id: 'x' }] })).status, 400);
    assert.equal((await (await fetch(adres)).json()).oyunlar[0].ad, 'Tüm Kart Nadirleri');
  });
});

describe('Oyun bicim kontrolu', () => {
  test('gecerli liste kabul edilir, bos liste de (tum oyunlar silinmis olabilir)', () => {
    assert.equal(oyunHatasi([oyun()]), null);
    assert.equal(oyunHatasi([]), null);
  });

  test('eksik ya da tekrarlanan alanlar reddedilir', () => {
    assert.ok(oyunHatasi(null));
    assert.ok(oyunHatasi([{ ...oyun(), ad: '  ' }]));
    assert.ok(oyunHatasi([oyun(), oyun()]));
    assert.ok(oyunHatasi([{ ...oyun(), durum: { oduller: [] } }]));
  });
});
