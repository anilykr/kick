import { test, describe, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const DIR = await mkdtemp(path.join(tmpdir(), 'kick-test-'));
process.env.KICK_DATA_DIR = DIR;
const { Board } = await import('../src/board.js');
const { WinnerLog } = await import('../src/winner-log.js');

after(() => rm(DIR, { recursive: true, force: true }));

// 'count' = kazanana verilecek adet (kart sayisi DEGIL).
const TOPAZ = { id: 'p1', name: 'Topaz', count: 25, image: 'topaz.gif', url: 'topaz' };
const SANDIK = { id: 'p2', name: 'Sandık', count: 1, image: null, url: null };
const TEK = { id: 'p3', name: 'Jeton', count: 5, image: null, url: null };

/** Kisayol: [odul, kacKart] ciftlerini build bicimine cevirir. */
const sec = (...ciftler) => ciftler.map(([prize, cards]) => ({ prize, cards }));

describe('Kart tahtası', () => {
  let board;
  beforeEach(async () => {
    await rm(path.join(DIR, 'board.json'), { force: true });
    board = new Board();
    await board.load();
  });

  test('KART SAYISINI YAYINCI SEÇER, ödülün adedi değil', async () => {
    // Topaz x25 tek bir ödül; iki kart isteniyorsa tahtada 2 kart olur.
    // Eskiden adet kart sayısı sanılıyor ve 25 kart üretiliyordu.
    await board.build(sec([TOPAZ, 2]));
    assert.equal(board.total, 2);
    assert.equal(board.remaining, 2);
  });

  test('toplam kart = seçilen kart sayılarının toplamı', async () => {
    await board.build(sec([TOPAZ, 3], [SANDIK, 2], [TEK, 1]));
    assert.equal(board.total, 6);
  });

  test('bir kart ödülün TAMAMINI taşır', async () => {
    await board.build(sec([TOPAZ, 1]));
    const kart = await board.reveal(1);
    assert.equal(kart.prize.name, 'Topaz');
    assert.equal(kart.prize.count, 25);
  });

  test('kartlar 1..N numaralanir, numara tekrarlanmaz', async () => {
    const { cards } = await board.build(sec([TOPAZ, 3], [SANDIK, 2]));
    assert.deepEqual(cards.map((c) => c.no), [1, 2, 3, 4, 5]);
  });

  test('secilen adetler kartlara dagilir, hicbiri kaybolmaz', async () => {
    await board.build(sec([TOPAZ, 3], [SANDIK, 2], [TEK, 1]));
    const isimler = [];
    for (let no = 1; no <= board.total; no += 1) {
      isimler.push((await board.reveal(no)).prize.name);
    }
    const say = (ad) => isimler.filter((x) => x === ad).length;
    assert.equal(say('Topaz'), 3);
    assert.equal(say('Sandık'), 2);
    assert.equal(say('Jeton'), 1);
  });

  test('0 kart secilen odul tahtaya girmez', async () => {
    await board.build(sec([TOPAZ, 2], [SANDIK, 0]));
    assert.equal(board.total, 2);
    for (let no = 1; no <= 2; no += 1) {
      assert.equal((await board.reveal(no)).prize.name, 'Topaz');
    }
  });

  test('kartlar karisik dagitiliyor', async () => {
    const dizilimler = new Set();
    for (let i = 0; i < 20; i += 1) {
      const b = new Board();
      await b.load();
      await b.build(sec([TOPAZ, 5], [SANDIK, 5]));
      // Kapali kartlarin odulu disariya verilmiyor; ac ve sirayi oku.
      const sira = [];
      for (let no = 1; no <= 10; no += 1) sira.push((await b.reveal(no)).prize.name);
      dizilimler.add(sira.join(','));
    }
    assert.ok(dizilimler.size > 1, 'tahta hep ayni sirayla kuruluyor');
  });

  test('KAPALI kartin odulu panele gonderilmez', async () => {
    await board.build(sec([TOPAZ, 3]));
    const kapali = board.state().cards;
    assert.ok(kapali.every((c) => c.revealed === false));
    assert.ok(kapali.every((c) => !('prize' in c)), 'kapalı kartta ödül sızıyor');

    await board.reveal(1);
    const acik = board.state().cards.find((c) => c.no === 1);
    assert.equal(acik.revealed, true);
    assert.equal(acik.prize.name, 'Topaz');
  });

  test('acilan kart bir daha acilmaz', async () => {
    await board.build(sec([TOPAZ, 3]));
    assert.ok(await board.reveal(2));
    assert.equal(await board.reveal(2), null);
    assert.equal(board.remaining, board.total - 1);
  });

  test('olmayan kart numarasi null doner', async () => {
    await board.build(sec([TEK, 1]));
    assert.equal(await board.reveal(99), null);
    assert.equal(await board.reveal(0), null);
  });

  test('karti kimin actigi kaydedilir', async () => {
    await board.build(sec([TOPAZ, 1]));
    const kart = await board.reveal(1, { gameNick: 'Kral Ahmet', kickUsername: 'ali' });
    assert.equal(kart.winner.gameNick, 'Kral Ahmet');
    assert.equal(board.state().cards[0].winner.kickUsername, 'ali');
  });

  test('tahta diske yazilir ve yeniden yuklenir', async () => {
    await board.build(sec([TOPAZ, 3], [SANDIK, 2]));
    await board.reveal(1, { gameNick: 'Rionide', kickUsername: 'rionide' });

    const yeni = new Board();
    await yeni.load();
    assert.equal(yeni.total, 5);
    assert.equal(yeni.remaining, 4);
    assert.equal(yeni.state().cards.find((c) => c.no === 1).winner.gameNick, 'Rionide');
  });

  test('yeni tahta eskisini tamamen degistirir', async () => {
    await board.build(sec([TOPAZ, 3], [SANDIK, 2]));
    await board.reveal(1);
    await board.build(sec([TEK, 1]));

    assert.equal(board.total, 1);
    assert.equal(board.remaining, 1);
  });

  test('bos secim bos tahta verir', async () => {
    await board.build([]);
    assert.equal(board.total, 0);
    assert.equal(await board.reveal(1), null);
  });

  test('temizlenen tahta bos doner', async () => {
    await board.build(sec([TOPAZ, 2]));
    await board.clear();
    assert.equal(board.total, 0);
    assert.deepEqual(board.state().cards, []);
  });
});

describe('Kart açılınca ödülün kayda işlenmesi', () => {
  let log;
  beforeEach(async () => {
    await rm(path.join(DIR, 'winners.json'), { force: true });
    log = new WinnerLog();
    await log.load();
  });

  test('odulsuz kayda sonradan odul eklenir', async () => {
    const kayit = await log.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: null });
    assert.equal(kayit.prize, null);

    const guncel = await log.setPrize({ at: kayit.at, prize: { ...TOPAZ, count: 1 } });
    assert.equal(guncel.prize.name, 'Topaz');
    assert.equal(guncel.prize.count, 1);
    // Diske de yazilmis olmali.
    const yeni = new WinnerLog();
    await yeni.load();
    assert.equal(yeni.lastWin('Rionide').prize.name, 'Topaz');
  });

  test('olmayan kayit icin null doner', async () => {
    assert.equal(await log.setPrize({ at: '2020-01-01T00:00:00.000Z', prize: TOPAZ }), null);
  });
});
