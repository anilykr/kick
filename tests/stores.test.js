import { test, describe, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Modul yollari import aninda okundugu icin once gecici dizini gosteriyoruz:
// gercek winners.json / banned.json testlerden etkilenmesin.
const DIR = await mkdtemp(path.join(tmpdir(), 'kick-test-'));
process.env.KICK_DATA_DIR = DIR;
const { BanStore } = await import('../src/ban-store.js');
const { WinnerLog } = await import('../src/winner-log.js');

after(() => rm(DIR, { recursive: true, force: true }));

const temizle = () => rm(path.join(DIR, 'banned.json'), { force: true });

describe('Men listesi', () => {
  let bans;
  beforeEach(async () => {
    await temizle();
    bans = new BanStore();
    await bans.load();
  });

  test('menli nick birebir eslesir', async () => {
    await bans.add({ kickUsername: 'ali', gameNick: 'Kral Ahmet' });
    assert.equal(bans.isBanned('baskasi', 'Kral Ahmet'), true);
    assert.equal(bans.isBanned('baskasi', 'Kral Veli'), false);
    assert.equal(bans.isBanned('baskasi', 'Kral'), false);
  });

  test('bosluk farki onemsiz', async () => {
    await bans.add({ gameNick: 'Kral   Ahmet' });
    assert.equal(bans.isBanned('x', 'Kral Ahmet'), true);
  });

  test('harf farkiyla menden kacilamaz', async () => {
    await bans.add({ gameNick: 'Rionide' });
    assert.equal(bans.isBanned('x', 'rionide'), true);
    assert.equal(bans.isBanned('x', 'RIONIDE'), true);
  });

  test('Turkce I/İ farkiyla da menden kacilamaz', async () => {
    await bans.add({ gameNick: 'IŞIK' });
    assert.equal(bans.isBanned('x', 'Işık'), true);
    assert.equal(bans.isBanned('x', 'ışık'), true);
  });

  test('menli kayit nick yazildigi gibi saklanir', async () => {
    await bans.add({ gameNick: 'KraL AhMeT' });
    assert.equal(bans.list()[0].gameNick, 'KraL AhMeT');
  });

  test('men farkli harflerle de kaldirilabilir', async () => {
    await bans.add({ gameNick: 'Kral Ahmet' });
    await bans.remove('kral ahmet');
    assert.equal(bans.isBanned('x', 'Kral Ahmet'), false);
  });

  test('Kick adi buyuk/kucuk harf gozetmez', async () => {
    await bans.add({ kickUsername: 'Ali' });
    assert.equal(bans.isBanned('ALI', ''), true);
    assert.equal(bans.isBanned('ali', ''), true);
  });

  test('nicki bos kayit herkesi menli gostermez', async () => {
    await bans.add({ kickUsername: 'ali', gameNick: '' });
    assert.equal(bans.isBanned('veli', ''), false);
    assert.equal(bans.isBanned('veli', 'Rionide'), false);
  });

  test('ayni kisi iki kez eklenmez', async () => {
    await bans.add({ kickUsername: 'ali', gameNick: 'Rionide' });
    await bans.add({ kickUsername: 'ali', gameNick: 'Rionide' });
    assert.equal(bans.list().length, 1);
  });

  test('kimse belirtilmezse hata verir', async () => {
    await assert.rejects(() => bans.add({}), /belirtilmedi/);
  });

  test('men nick ile de Kick adi ile de kaldirilabilir', async () => {
    await bans.add({ kickUsername: 'ali', gameNick: 'Kral Ahmet' });
    await bans.remove('Kral Ahmet');
    assert.equal(bans.isBanned('ali', 'Kral Ahmet'), false);

    await bans.add({ kickUsername: 'veli', gameNick: 'Rionide' });
    await bans.remove('VELI');
    assert.equal(bans.isBanned('veli', 'Rionide'), false);
  });

  test('bos anahtar hicbir kaydi silmez', async () => {
    await bans.add({ kickUsername: 'ali', gameNick: '' });
    await bans.remove('');
    assert.equal(bans.list().length, 1);
  });

  test('men listesi diske yazilir ve yeniden yuklenir', async () => {
    await bans.add({ kickUsername: 'ali', gameNick: 'Kral Ahmet' });
    const yeni = new BanStore();
    await yeni.load();
    assert.equal(yeni.isBanned('baskasi', 'Kral Ahmet'), true);
  });
});

describe('Kazanan kaydi', () => {
  let log;
  beforeEach(async () => {
    await rm(path.join(DIR, 'winners.json'), { force: true });
    log = new WinnerLog();
    await log.load();
  });

  test('kayit oyun nickiyle bulunur', async () => {
    await log.record({ gameNick: 'Kral Ahmet', kickUsername: 'ali', keyword: 'kutu', prize: null });
    assert.equal(log.lastWin('Kral Ahmet').kickUsername, 'ali');
    assert.equal(log.daysSinceLastWin('Kral Ahmet'), 0);
  });

  test('"Kral Ahmet" kaydi "Kral Veli"yi etkilemez', async () => {
    await log.record({ gameNick: 'Kral Ahmet', kickUsername: 'ali', prize: null });
    assert.equal(log.lastWin('Kral Veli'), null);
    assert.equal(log.daysSinceLastWin('Kral Veli'), null);
    assert.equal(log.lastWin('Kral'), null);
  });

  test('gecmis sorgusu harf farkini gozetmez', async () => {
    await log.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: null });
    assert.equal(log.lastWin('rionide').gameNick, 'Rionide');
    assert.equal(log.daysSinceLastWin('RIONIDE'), 0);
  });

  test('ayni nickin en son kaydi doner', async () => {
    await log.record({ gameNick: 'Rionide', kickUsername: 'eski', prize: null });
    await log.record({ gameNick: 'Rionide', kickUsername: 'yeni', prize: null });
    assert.equal(log.lastWin('Rionide').kickUsername, 'yeni');
  });

  test('bos nick sorgusu null doner', async () => {
    await log.record({ gameNick: '', kickUsername: 'ali', prize: null });
    assert.equal(log.lastWin(''), null);
  });

  test('odul kazanildigi haliyle dondurulur', async () => {
    const prize = { id: 'p1', name: 'Topaz', count: 45, image: null, url: null };
    const entry = await log.record({ gameNick: 'Rionide', kickUsername: 'ali', prize });
    assert.equal(entry.prize.name, 'Topaz');
    assert.equal(entry.prize.id, 'p1');
  });

  test('kayitlar diske yazilir ve yeniden yuklenir', async () => {
    await log.record({ gameNick: 'Kral Ahmet', kickUsername: 'ali', prize: null });
    const yeni = new WinnerLog();
    await yeni.load();
    assert.equal(yeni.lastWin('Kral Ahmet').kickUsername, 'ali');
    assert.equal(yeni.size, 1);
  });

  test('gun farki TAKVIM gunu sayar, 24 saat degil', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-08-13T23:00:00') });
    await log.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: null });
    assert.equal(log.daysSinceLastWin('Rionide'), 0);

    // Iki saat sonra ertesi gun: 24 saat gecmedi ama gun degisti.
    t.mock.timers.tick(2 * 60 * 60 * 1000);
    assert.equal(log.daysSinceLastWin('Rionide'), 1);

    t.mock.timers.tick(24 * 60 * 60 * 1000);
    assert.equal(log.daysSinceLastWin('Rionide'), 2);
  });

  test('ayni gun ilerleyen saatler gun farkini artirmaz', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-08-13T01:00:00') });
    await log.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: null });

    t.mock.timers.tick(22 * 60 * 60 * 1000); // ayni gun 23:00
    assert.equal(log.daysSinceLastWin('Rionide'), 0);
  });

  test('bugunun kazananlari en yeniden eskiye siralanir', async () => {
    await log.record({ gameNick: 'Birinci', kickUsername: 'ali', prize: null });
    await log.record({ gameNick: 'Ikinci', kickUsername: 'veli', prize: null });
    assert.deepEqual(
      log.onDay().map((e) => e.gameNick),
      ['Ikinci', 'Birinci'],
    );
  });
});
