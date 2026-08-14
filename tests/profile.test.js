import { test, describe, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildProfile } from '../src/profile.js';
import { Giveaway } from '../src/giveaway.js';
import { makeGiveaway, msg } from './helpers.js';

const DIR = await mkdtemp(path.join(tmpdir(), 'kick-test-'));
process.env.KICK_DATA_DIR = DIR;
const { WinnerLog } = await import('../src/winner-log.js');
const { BanStore } = await import('../src/ban-store.js');
const { ParticipationStats } = await import('../src/stats.js');

after(() => rm(DIR, { recursive: true, force: true }));

const TOPAZ = { id: 'p1', name: 'Topaz', count: 45, image: 'topaz.gif', url: 'topaz' };
const SANDIK = { id: 'p2', name: 'Sandık', count: 1, image: null, url: null };

const katilimci = (username, gameNick) => ({ username, gameNick });

describe('Katilim sayaci', () => {
  let stats;
  beforeEach(async () => {
    await rm(path.join(DIR, 'stats.json'), { force: true });
    stats = new ParticipationStats();
    await stats.load();
  });

  test('AYNI GUNKU tum cekilisler tek katilim sayilir', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-08-13T14:00:00') });
    // Bir yayinda arka arkaya uc cekilis.
    await stats.recordDraw([katilimci('ali', 'Kral Ahmet'), katilimci('veli', 'Rionide')]);
    await stats.recordDraw([katilimci('ali', 'Kral Ahmet'), katilimci('veli', 'Rionide')]);
    await stats.recordDraw([katilimci('ali', 'Kral Ahmet')]);

    assert.equal(stats.get({ gameNick: 'Kral Ahmet' }).draws, 1);
    assert.equal(stats.get({ gameNick: 'Rionide' }).draws, 1);
  });

  test('ertesi gunku cekilis ayri katilim sayilir', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-08-13T14:00:00') });
    await stats.recordDraw([katilimci('ali', 'Kral Ahmet')]);

    t.mock.timers.tick(24 * 60 * 60 * 1000);
    await stats.recordDraw([katilimci('ali', 'Kral Ahmet')]);
    await stats.recordDraw([katilimci('ali', 'Kral Ahmet')]);

    assert.equal(stats.get({ gameNick: 'Kral Ahmet' }).draws, 2);
  });

  test('harf farki ayni kisi sayilir', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-08-13T14:00:00') });
    await stats.recordDraw([katilimci('ali', 'Rionide')]);
    t.mock.timers.tick(24 * 60 * 60 * 1000);
    await stats.recordDraw([katilimci('ali', 'rionide')]);

    assert.equal(stats.get({ gameNick: 'RIONIDE' }).draws, 2);
  });

  test('nick yazildigi gibi saklanir; en son yazdigi hali gecerli', async () => {
    await stats.recordDraw([katilimci('ali', 'rionide')]);
    await stats.recordDraw([katilimci('ali', 'Rionide')]);
    assert.equal(stats.get({ gameNick: 'Rionide' }).gameNick, 'Rionide');
  });

  test('ayni karakteri oynayan tum Kick hesaplari tutulur', async () => {
    await stats.recordDraw([katilimci('eski_hesap', 'Rionide')]);
    await stats.recordDraw([katilimci('yeni_hesap', 'Rionide')]);
    assert.deepEqual(stats.get({ gameNick: 'Rionide' }).kickUsernames, ['yeni_hesap', 'eski_hesap']);
  });

  test('nick degistiren kisi Kick adiyla da bulunur', async () => {
    await stats.recordDraw([katilimci('ali', 'Rionide')]);
    assert.equal(stats.get({ gameNick: 'Yeni Nick', kickUsername: 'ali' }).draws, 1);
  });

  test('nicksiz katilanlar Kick adiyla sayilir', async () => {
    await stats.recordDraw([katilimci('ali', '')]);
    assert.equal(stats.get({ kickUsername: 'ali' }).draws, 1);
  });

  test('eski kayitlar gun olcusune cevrilir (tek gun -> 1)', async () => {
    // Sayacin her cekiliste arttigi donemden kalma kayit.
    await writeFile(
      path.join(DIR, 'stats.json'),
      JSON.stringify({
        rionide: {
          gameNick: 'Rionide',
          kickUsernames: ['Rionide'],
          draws: 19,
          firstSeen: '2026-08-14T17:31:18.771Z',
          lastSeen: '2026-08-14T18:27:25.167Z',
        },
      }),
    );

    const eski = new ParticipationStats();
    await eski.load();
    const kayit = eski.get({ gameNick: 'Rionide' });
    assert.equal(kayit.draws, 1);
    assert.equal(kayit.lastDrawDay, '2026-08-14');

    // Diske de yazilmis olmali; ikinci yukleme ayni sonucu vermeli.
    const tekrar = new ParticipationStats();
    await tekrar.load();
    assert.equal(tekrar.get({ gameNick: 'Rionide' }).draws, 1);
  });

  test('gunlere yayilan eski kayit gun sayisiyla sinirlanir', async () => {
    await writeFile(
      path.join(DIR, 'stats.json'),
      JSON.stringify({
        rionide: {
          gameNick: 'Rionide',
          kickUsernames: ['Rionide'],
          draws: 40,
          firstSeen: '2026-08-10T10:00:00.000Z',
          lastSeen: '2026-08-12T10:00:00.000Z',
        },
      }),
    );

    const eski = new ParticipationStats();
    await eski.load();
    // Uc gune yayilmis: en fazla uc cekilis olabilir.
    assert.equal(eski.get({ gameNick: 'Rionide' }).draws, 3);
  });

  test('gecis yeni kayitlara dokunmaz', async () => {
    await stats.recordDraw([katilimci('ali', 'Rionide')]);
    const once = stats.get({ gameNick: 'Rionide' });

    const tekrar = new ParticipationStats();
    await tekrar.load();
    assert.deepEqual(tekrar.get({ gameNick: 'Rionide' }), once);
  });

  test('bos havuzda cekilis kayit uretmez', async () => {
    await stats.recordDraw([]);
    assert.equal(stats.size, 0);
  });

  test('sayac diske yazilir ve yeniden yuklenir', async () => {
    await stats.recordDraw([katilimci('ali', 'Rionide')]);
    const yeni = new ParticipationStats();
    await yeni.load();
    assert.equal(yeni.get({ gameNick: 'Rionide' }).draws, 1);
  });

  test('cekilis yapilinca motor sayaci isler', async () => {
    // Sahte nesne yerine gercek sayaci baglıyoruz: motorun ona dogru veriyi
    // verdigini gormek istiyoruz.
    const g = new Giveaway(null, null, () => null, () => false, stats);
    g.handleMessage(msg('ali', 'kutu Kral Ahmet'));
    g.handleMessage(msg('veli', 'kutu Rionide'));
    await g.draw();

    assert.equal(stats.get({ gameNick: 'Kral Ahmet' }).draws, 1);
    assert.equal(stats.get({ gameNick: 'Rionide' }).draws, 1);
  });

  test('kimse kazanmasa da katilim sayilir', async () => {
    const g = new Giveaway(
      null,
      { daysSinceLastWin: () => 0, lastWin: () => ({ at: new Date().toISOString() }) },
      () => null,
      () => false,
      stats,
    );
    g.updateSettings({ cooldownDays: 30 }); // herkes elenecek
    g.handleMessage(msg('ali', 'kutu Rionide'));
    assert.equal(await g.draw(), null);

    assert.equal(stats.get({ gameNick: 'Rionide' }).draws, 1);
  });
});

describe('Profil birlestirme', () => {
  let winnerLog;
  let stats;
  let bans;

  beforeEach(async () => {
    for (const f of ['winners.json', 'stats.json', 'banned.json']) {
      await rm(path.join(DIR, f), { force: true });
    }
    winnerLog = new WinnerLog();
    stats = new ParticipationStats();
    bans = new BanStore();
    await Promise.all([winnerLog.load(), stats.load(), bans.load()]);
  });

  const profil = (target, giveaway = null) =>
    buildProfile(target, { winnerLog, stats, bans, giveaway });

  test('hic gorulmemis kisi bos profil doner, hata vermez', () => {
    const p = profil({ gameNick: 'Yabanci' });
    assert.equal(p.draws, 0);
    assert.equal(p.winCount, 0);
    assert.equal(p.winRate, null);
    assert.equal(p.daysSinceLastWin, null);
    assert.deepEqual(p.wins, []);
    assert.deepEqual(p.prizes, []);
  });

  test('kazanma gecmisi oyun nickine gore gelir', async () => {
    await winnerLog.record({ gameNick: 'Kral Ahmet', kickUsername: 'ali', prize: TOPAZ });
    await winnerLog.record({ gameNick: 'Kral Veli', kickUsername: 'veli', prize: SANDIK });
    await winnerLog.record({ gameNick: 'Kral Ahmet', kickUsername: 'ali', prize: SANDIK });

    const p = profil({ gameNick: 'Kral Ahmet', kickUsername: 'ali' });
    // Ayni gun iki odul: iki kayit ama TEK cekilis.
    assert.equal(p.prizeCount, 2);
    assert.equal(p.winCount, 1);
    // En yeni ustte.
    assert.equal(p.wins[0].prize.name, 'Sandık');
    assert.equal(p.daysSinceLastWin, 0);
  });

  test('farkli gunlerde kazanmak ayri cekilis sayilir', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-08-13T14:00:00') });
    await winnerLog.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: TOPAZ });
    t.mock.timers.tick(24 * 60 * 60 * 1000);
    await winnerLog.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: TOPAZ });

    const p = profil({ gameNick: 'Rionide' });
    assert.equal(p.winCount, 2);
    assert.equal(p.prizeCount, 2);
  });

  test('harf farkiyla sorulsa da ayni profil gelir', async () => {
    await winnerLog.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: TOPAZ });
    assert.equal(profil({ gameNick: 'rionide' }).winCount, 1);
  });

  test('gosterilen nick kisinin kendi yazdigi hali olur', async () => {
    await winnerLog.record({ gameNick: 'Kral Ahmet', kickUsername: 'ali', prize: TOPAZ });
    // Kucuk harfle sorulsa bile baslikta kayitli yazim gorunmeli.
    assert.equal(profil({ gameNick: 'kral ahmet' }).gameNick, 'Kral Ahmet');

    await stats.recordDraw([katilimci('ali', 'KRAL AHMET')]);
    // Sayac daha yeni: en son yazdigi hali gecerli.
    assert.equal(profil({ gameNick: 'kral ahmet' }).gameNick, 'KRAL AHMET');
  });

  test('oduller toplanir: ayni odulden kac kez, toplam kac adet', async () => {
    await winnerLog.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: TOPAZ });
    await winnerLog.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: TOPAZ });
    await winnerLog.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: SANDIK });

    const p = profil({ gameNick: 'Rionide' });
    assert.deepEqual(
      p.prizes.map((g) => [g.name, g.times, g.total]),
      [
        ['Topaz', 2, 90],
        ['Sandık', 1, 1],
      ],
    );
  });

  test('odulsuz kazanmalar odul toplamina girmez ama sayilir', async () => {
    await winnerLog.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: null });
    const p = profil({ gameNick: 'Rionide' });
    assert.equal(p.winCount, 1);
    assert.deepEqual(p.prizes, []);
  });

  test('kazanma orani yalnizca sayacin gordugu cekilisleri kapsar', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-08-10T14:00:00') });
    // Sayac acilmadan once kazanmis (eski kayit).
    await winnerLog.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: TOPAZ });

    t.mock.timers.tick(24 * 60 * 60 * 1000);
    await stats.recordDraw([katilimci('ali', 'Rionide')]);
    t.mock.timers.tick(24 * 60 * 60 * 1000);
    await stats.recordDraw([katilimci('ali', 'Rionide')]);

    const p = profil({ gameNick: 'Rionide' });
    assert.equal(p.draws, 2);
    assert.equal(p.winCount, 1);
    // Eski kazanma orana girmemeli, yoksa %50 yerine yaniltici bir sayi olurdu.
    assert.equal(p.ratedWins, 0);
    assert.equal(p.winRate, 0);
  });

  test('sayac acildiktan sonraki kazanmalar orana girer', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-08-10T14:00:00') });
    await stats.recordDraw([katilimci('ali', 'Rionide')]);
    await winnerLog.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: TOPAZ });

    t.mock.timers.tick(24 * 60 * 60 * 1000);
    await stats.recordDraw([katilimci('ali', 'Rionide')]);

    // Iki gun katildi, birinde kazandi.
    const p = profil({ gameNick: 'Rionide' });
    assert.equal(p.draws, 2);
    assert.equal(p.winRate, 0.5);
  });

  test('ayni gun iki kez kazanmak orani sismez', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-08-10T14:00:00') });
    await stats.recordDraw([katilimci('ali', 'Rionide')]);
    await winnerLog.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: TOPAZ });
    await winnerLog.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: SANDIK });

    // Bir gun katildi, o gun kazandi: %100, %200 degil.
    assert.equal(profil({ gameNick: 'Rionide' }).winRate, 1);
  });

  test('men durumu profilde gorunur', async () => {
    await bans.add({ kickUsername: 'ali', gameNick: 'Rionide' });
    assert.equal(profil({ gameNick: 'rionide' }).banned, true);
    assert.equal(profil({ gameNick: 'Baskasi' }).banned, false);
  });

  test('su an havuzdaysa abone bilgisiyle birlikte gorunur', async () => {
    const g = makeGiveaway({ settings: { subMultiplier: 3 } });
    g.handleMessage(msg('ali', 'kutu Kral Ahmet', { sub: true, months: 7 }));

    const p = profil({ gameNick: 'Kral Ahmet', kickUsername: 'ali' }, g);
    assert.equal(p.inPool, true);
    assert.equal(p.isSubscriber, true);
    assert.equal(p.subMonths, 7);
    assert.equal(p.entries, 3);
  });

  test('havuzda olmayan icin havuz alanlari bos gelir', () => {
    const g = makeGiveaway();
    const p = profil({ gameNick: 'Yabanci' }, g);
    assert.equal(p.inPool, false);
    assert.equal(p.isSubscriber, null);
  });

  test('bu turda kazanmis olmak isaretlenir', async () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    await g.draw();
    assert.equal(profil({ gameNick: 'Rionide', kickUsername: 'ali' }, g).wonThisRound, true);
  });

  test('kullandigi Kick hesaplari profilde listelenir', async () => {
    await stats.recordDraw([katilimci('eski', 'Rionide')]);
    await stats.recordDraw([katilimci('yeni', 'Rionide')]);
    assert.deepEqual(profil({ gameNick: 'Rionide' }).kickUsernames, ['yeni', 'eski']);
  });

  test('nicksiz kisi Kick adiyla sorgulanabilir', async () => {
    await stats.recordDraw([katilimci('ali', '')]);
    const p = profil({ gameNick: '', kickUsername: 'ali' });
    assert.equal(p.draws, 1);
    assert.equal(p.kickUsername, 'ali');
  });

  test('gecmis 100 kayitla sinirlanir', async () => {
    for (let i = 0; i < 105; i += 1) {
      await winnerLog.record({ gameNick: 'Rionide', kickUsername: 'ali', prize: SANDIK });
    }
    const p = profil({ gameNick: 'Rionide' });
    // Hepsi ayni gun: tek cekilis ama 105 odul kaydi.
    assert.equal(p.winCount, 1);
    assert.equal(p.prizeCount, 105);
    assert.equal(p.wins.length, 100);
  });
});
