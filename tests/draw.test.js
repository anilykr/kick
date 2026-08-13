import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeGiveaway, msg, pairs } from './helpers.js';

const ODUL = { id: 'p1', name: 'Topaz', count: 45, image: null, url: null };

describe('Cekilis', () => {
  test('tek katilimci kazanir; oyun nicki ve odul kazananla birlikte donar', async () => {
    const g = makeGiveaway({ prize: ODUL });
    g.handleMessage(msg('ali', 'kutu Kral Ahmet'));

    const w = await g.draw();
    assert.equal(w.username, 'ali');
    assert.equal(w.gameNick, 'Kral Ahmet');
    assert.equal(w.prize.name, 'Topaz');
    assert.equal(w.poolSize, 1);
    assert.equal(g.snapshot().phase, 'collecting');
  });

  test('bos havuzda cekilis basarisiz olur', async () => {
    const g = makeGiveaway();
    const olaylar = [];
    g.on('update', (e) => olaylar.push(e));

    assert.equal(await g.draw(), null);
    assert.equal(olaylar.at(-1).type, 'draw-failed');
    assert.equal(g.snapshot().phase, 'collecting');
  });

  test('ayni kisi ayni turda iki kez kazanmaz', async () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Kral Ahmet'));
    g.handleMessage(msg('veli', 'kutu Kral Veli'));

    const ilk = await g.draw();
    const ikinci = await g.draw();
    assert.notEqual(ilk.username, ikinci.username);
    // Ucuncu cekiliste kimse kalmaz.
    assert.equal(await g.draw(), null);
  });

  test('cok kazananli cekiliste kazananlar birbirinden farkli', async () => {
    const g = makeGiveaway({ settings: { winnerCount: 3 } });
    for (const u of ['ali', 'veli', 'ayse', 'fatma']) g.handleMessage(msg(u, `kutu ${u} Bey`));

    await g.draw();
    const kazananlar = g.snapshot().winners.map((w) => w.username);
    assert.equal(kazananlar.length, 3);
    assert.equal(new Set(kazananlar).size, 3);
  });

  test('kazanan sayisi katilimcidan fazlaysa herkes kazanir, hata olmaz', async () => {
    const g = makeGiveaway({ settings: { winnerCount: 5 } });
    g.handleMessage(msg('ali', 'kutu Rionide'));
    await g.draw();
    assert.equal(g.snapshot().winners.length, 1);
  });

  test('abone carpani havuzda hak sayisi kadar tekrarlanir', async () => {
    const g = makeGiveaway({ settings: { subMultiplier: 3 } });
    g.handleMessage(msg('ali', 'kutu Rionide', { sub: true, months: 4 }));
    const w = await g.draw();
    assert.equal(w.poolSize, 3);
  });

  test('yeniden dahil edilen kisi tekrar cekilise girer', async () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    await g.draw();
    assert.equal(await g.draw(), null); // kazandi, havuzda tekrar cikmiyor

    assert.equal(g.reinclude('ali'), true);
    assert.deepEqual(g.snapshot().winners, []);
    const tekrar = await g.draw();
    assert.equal(tekrar.username, 'ali');
  });

  test('havuzda olmayan biri yeniden dahil edilemez', () => {
    const g = makeGiveaway();
    assert.equal(g.reinclude('kimse'), false);
  });
});

describe('Gun degisimi — dun kazanan bugun tekrar girebilir', () => {
  /** Saati sabitler; tick ile ileri saracagiz. */
  const saatiKur = (t, iso) => t.mock.timers.enable({ apis: ['Date'], now: new Date(iso) });
  const BIR_GUN = 24 * 60 * 60 * 1000;

  test('ayni gun icinde kazanan tekrar cikamaz', async (t) => {
    saatiKur(t, '2026-08-13T14:00:00');
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));

    assert.equal((await g.draw()).username, 'ali');
    // Ayni gun, ikinci cekilis: havuzda baska kimse yok.
    assert.equal(await g.draw(), null);

    t.mock.timers.tick(6 * 60 * 60 * 1000); // 20:00, hala ayni gun
    assert.equal(await g.draw(), null);
  });

  test('ertesi gun ayni kisi yeniden kazanabilir', async (t) => {
    saatiKur(t, '2026-08-13T14:00:00');
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    await g.draw();

    t.mock.timers.tick(BIR_GUN);
    const tekrar = await g.draw();
    assert.equal(tekrar?.username, 'ali');
  });

  test('gece yarisini gecmek yeter, 24 saat beklemek gerekmez', async (t) => {
    saatiKur(t, '2026-08-13T23:30:00');
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    await g.draw();

    t.mock.timers.tick(60 * 60 * 1000); // ertesi gun 00:30
    assert.equal((await g.draw())?.username, 'ali');
  });

  test('havuz gun degisiminde bosalmaz, katilimcilar yerinde kalir', async (t) => {
    saatiKur(t, '2026-08-13T14:00:00');
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('veli', 'kutu Kral Ahmet'));
    await g.draw();

    t.mock.timers.tick(BIR_GUN);
    assert.deepEqual(pairs(g), ['ali=Rionide', 'veli=Kral Ahmet']);
  });

  test('panel durumu da yeni gunde temiz gelir', async (t) => {
    saatiKur(t, '2026-08-13T14:00:00');
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    await g.draw();
    assert.deepEqual(g.snapshot().wonThisRound, ['ali']);

    t.mock.timers.tick(BIR_GUN);
    assert.deepEqual(g.snapshot().wonThisRound, []);
  });

  test('gun degisimi panele bildirilir', async (t) => {
    saatiKur(t, '2026-08-13T14:00:00');
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    await g.draw();

    t.mock.timers.tick(BIR_GUN);
    const olaylar = [];
    g.on('update', (e) => olaylar.push(e));
    g.snapshot();
    assert.deepEqual(olaylar.at(-1), {
      type: 'won-round-changed',
      wonThisRound: [],
      phase: 'collecting',
    });
  });

  test('kimse kazanmadiysa gun degisimi olay uretmez', async (t) => {
    saatiKur(t, '2026-08-13T14:00:00');
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));

    t.mock.timers.tick(BIR_GUN);
    const olaylar = [];
    g.on('update', (e) => olaylar.push(e));
    g.snapshot();
    assert.deepEqual(olaylar, []);
  });
});

describe('Bekleme suresi (cooldown) — oyun nickine gore', () => {
  test('yakin zamanda kazanan nick elenir', async () => {
    const g = makeGiveaway({ settings: { cooldownDays: 7 }, lastWins: { Rionide: 2 } });
    g.handleMessage(msg('ali', 'kutu Rionide'));

    const olaylar = [];
    g.on('update', (e) => olaylar.push(e));
    assert.equal(await g.draw(), null);
    assert.match(olaylar.at(-1).rejected[0].reason, /2 gun once kazanmis/);
  });

  test('bekleme suresi dolmussa katilir', async () => {
    const g = makeGiveaway({ settings: { cooldownDays: 7 }, lastWins: { Rionide: 30 } });
    g.handleMessage(msg('ali', 'kutu Rionide'));
    assert.equal((await g.draw()).gameNick, 'Rionide');
  });

  test('"Kral Ahmet" bekliyorsa "Kral Veli" bundan etkilenmez', async () => {
    // Nick ilk kelimeye kesilseydi ikisi ayni sayilir, Kral Veli haksiz elenirdi.
    for (let i = 0; i < 10; i += 1) {
      const g = makeGiveaway({
        settings: { cooldownDays: 7 },
        lastWins: { 'Kral Ahmet': 1 },
      });
      g.handleMessage(msg('ali', 'kutu Kral Ahmet'));
      g.handleMessage(msg('veli', 'kutu Kral Veli'));
      assert.equal((await g.draw()).gameNick, 'Kral Veli');
    }
  });

  test('bekleme suresinden harf degistirerek kacilamaz', async () => {
    const g = makeGiveaway({ settings: { cooldownDays: 7 }, lastWins: { Rionide: 1 } });
    g.handleMessage(msg('ali', 'kutu rionide'));
    assert.equal(await g.draw(), null);
  });

  test('bekleme suresi 0 iken eski kazananlar da katilir', async () => {
    const g = makeGiveaway({ settings: { cooldownDays: 0 }, lastWins: { Rionide: 0 } });
    g.handleMessage(msg('ali', 'kutu Rionide'));
    assert.equal((await g.draw()).username, 'ali');
  });

  test('daha once kazanmis nick listede isaretlenir', () => {
    const g = makeGiveaway({ lastWins: { Rionide: 3 } });
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('veli', 'kutu Kral Ahmet'));
    assert.deepEqual(
      g.snapshot().participants.map((p) => p.lastWinDays),
      [3, null],
    );
  });
});

describe('Kazanan onayi (claim)', () => {
  const AYAR = { winnerCount: 1, claimTimeoutSec: 60 };

  test('kazanan chat yazinca onaylanir ve duyuru gider', async () => {
    const g = makeGiveaway({ settings: AYAR, prize: ODUL });
    const duyurular = [];
    g.on('announce', (t) => duyurular.push(t));
    g.handleMessage(msg('ali', 'kutu Kral Ahmet'));

    await g.draw();
    assert.equal(g.snapshot().phase, 'claiming');
    assert.equal(g.snapshot().pendingClaim.gameNick, 'Kral Ahmet');

    g.handleMessage(msg('ali', 'buradayim'));
    assert.equal(g.snapshot().phase, 'collecting');
    assert.equal(g.snapshot().pendingClaim, null);
    assert.equal(g.snapshot().winners[0].confirmed, true);
    // Duyuru metninde cok kelimeli nick bozulmadan gecmeli.
    assert.match(duyurular.at(-1), /Kral Ahmet/);
  });

  test('onay beklenirken baskasinin mesaji onay sayilmaz', async () => {
    const g = makeGiveaway({ settings: AYAR });
    g.handleMessage(msg('ali', 'kutu Rionide'));
    await g.draw();

    g.handleMessage(msg('veli', 'kutu Kral Ahmet'));
    assert.equal(g.snapshot().phase, 'claiming');
    // Onay beklenirken katilim devam eder.
    assert.ok(pairs(g).includes('veli=Kral Ahmet'));

    g.reset(); // acik kalan onay zamanlayicisi testi bekletmesin
  });

  test('sure dolarsa kazanan dusurulur ve tekrar cekilebilir', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const g = makeGiveaway({ settings: { ...AYAR, claimTimeoutSec: 30 } });
    const duyurular = [];
    g.on('announce', (d) => duyurular.push(d));
    g.handleMessage(msg('ali', 'kutu Rionide'));
    await g.draw();

    t.mock.timers.tick(30_000);
    assert.equal(g.snapshot().phase, 'collecting');
    assert.deepEqual(g.snapshot().winners, []);
    assert.match(duyurular.at(-1), /sureyi kacirdi/);
  });

  test('onay beklenirken yeni cekilis yapilamaz', async () => {
    const g = makeGiveaway({ settings: AYAR });
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('veli', 'kutu Kral Ahmet'));
    await g.draw();
    assert.equal(await g.draw(), null);

    g.reset(); // acik kalan onay zamanlayicisi testi bekletmesin
  });

  test('cok kazananli cekiliste onay beklenmez', async () => {
    const g = makeGiveaway({ settings: { winnerCount: 2, claimTimeoutSec: 60 } });
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('veli', 'kutu Kral Ahmet'));
    await g.draw();
    assert.equal(g.snapshot().phase, 'collecting');
    assert.equal(g.snapshot().pendingClaim, null);
  });

  test('onay kapaliyken kazanan aninda kesinlesir', async () => {
    const g = makeGiveaway({ settings: { winnerCount: 1, claimTimeoutSec: 0 } });
    g.handleMessage(msg('ali', 'kutu Rionide'));
    const w = await g.draw();
    assert.equal(w.confirmed, true);
  });
});
