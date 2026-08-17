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

const TOPAZ = { id: 'p1', name: 'Topaz', count: 3, image: 'topaz.gif', url: 'topaz' };
const SANDIK = { id: 'p2', name: 'Sandık', count: 2, image: null, url: null };
const TEK = { id: 'p3', name: 'Jeton', count: 1, image: null, url: null };

describe('Kart tahtası', () => {
  let board;
  beforeEach(async () => {
    await rm(path.join(DIR, 'board.json'), { force: true });
    board = new Board();
    await board.load();
  });

  test('ÖDÜL SAYISI = KART SAYISI: her adet bir kart', async () => {
    await board.build([TOPAZ, SANDIK, TEK]);
    // 3 + 2 + 1
    assert.equal(board.total, 6);
    assert.equal(board.remaining, 6);
  });

  test('kartlar 1..N numaralanir, numara tekrarlanmaz', async () => {
    const { cards } = await board.build([TOPAZ, SANDIK]);
    assert.deepEqual(cards.map((c) => c.no), [1, 2, 3, 4, 5]);
  });

  test('oduller kartlara dagilir, hicbiri kaybolmaz', async () => {
    await board.build([TOPAZ, SANDIK, TEK]);
    // Hepsini acip sayalim.
    const isimler = [];
    for (let no = 1; no <= board.total; no += 1) {
      isimler.push((await board.reveal(no)).prize.name);
    }
    const say = (ad) => isimler.filter((x) => x === ad).length;
    assert.equal(say('Topaz'), 3);
    assert.equal(say('Sandık'), 2);
    assert.equal(say('Jeton'), 1);
  });

  test('kartlar karisik dagitiliyor', async () => {
    // Ayni sirayla cikma ihtimali dusuk; 20 kurulumda en az biri farkli olmali.
    const dizilimler = new Set();
    for (let i = 0; i < 20; i += 1) {
      const b = new Board();
      await b.load();
      const { cards } = await b.build([
        { ...TOPAZ, count: 5 },
        { ...SANDIK, count: 5 },
      ]);
      // Kapali kartlarin odulu disariya verilmiyor; ac ve sirayi oku.
      const sira = [];
      for (let no = 1; no <= 10; no += 1) sira.push((await b.reveal(no)).prize.name);
      dizilimler.add(sira.join(','));
    }
    assert.ok(dizilimler.size > 1, 'tahta hep ayni sirayla kuruluyor');
  });

  test('KAPALI kartin odulu panele gonderilmez', async () => {
    await board.build([TOPAZ]);
    const kapali = board.state().cards;
    assert.ok(kapali.every((c) => c.revealed === false));
    assert.ok(kapali.every((c) => !('prize' in c)), 'kapalı kartta ödül sızıyor');

    await board.reveal(1);
    const acik = board.state().cards.find((c) => c.no === 1);
    assert.equal(acik.revealed, true);
    assert.equal(acik.prize.name, 'Topaz');
  });

  test('acilan kart bir daha acilmaz', async () => {
    await board.build([TOPAZ]);
    assert.ok(await board.reveal(2));
    assert.equal(await board.reveal(2), null);
    assert.equal(board.remaining, board.total - 1);
  });

  test('olmayan kart numarasi null doner', async () => {
    await board.build([TEK]);
    assert.equal(await board.reveal(99), null);
    assert.equal(await board.reveal(0), null);
  });

  test('karti kimin actigi kaydedilir', async () => {
    await board.build([TOPAZ]);
    const kart = await board.reveal(1, { gameNick: 'Kral Ahmet', kickUsername: 'ali' });
    assert.equal(kart.winner.gameNick, 'Kral Ahmet');
    assert.equal(board.state().cards[0].winner.kickUsername, 'ali');
  });

  test('tahta diske yazilir ve yeniden yuklenir', async () => {
    await board.build([TOPAZ, SANDIK]);
    await board.reveal(1, { gameNick: 'Rionide', kickUsername: 'rionide' });

    const yeni = new Board();
    await yeni.load();
    assert.equal(yeni.total, 5);
    assert.equal(yeni.remaining, 4);
    assert.equal(yeni.state().cards.find((c) => c.no === 1).winner.gameNick, 'Rionide');
  });

  test('yeni tahta eskisini tamamen degistirir', async () => {
    await board.build([TOPAZ, SANDIK]);
    await board.reveal(1);
    await board.build([TEK]);

    assert.equal(board.total, 1);
    assert.equal(board.remaining, 1);
  });

  test('bos odul listesi bos tahta verir', async () => {
    await board.build([]);
    assert.equal(board.total, 0);
    assert.equal(await board.reveal(1), null);
  });

  test('temizlenen tahta bos doner', async () => {
    await board.build([TOPAZ]);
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
