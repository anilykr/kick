import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeGiveaway, msg, nicks, users, pairs } from './helpers.js';

describe('Havuza katilim', () => {
  test('kelimeyi yazan havuza girer, yazmayan girmez', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('veli', 'merhaba millet'));
    assert.deepEqual(pairs(g), ['ali=Rionide']);
  });

  test('cok kelimeli nickler ayri ayri havuza girer', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Kral Ahmet'));
    g.handleMessage(msg('veli', 'kutu Kral Veli'));
    g.handleMessage(msg('ayse', 'kutu Kral'));
    // Uc ayri karakter: ilk kelimeleri ayni olsa da hepsi havuzda.
    assert.deepEqual(nicks(g), ['Kral Ahmet', 'Kral Veli', 'Kral']);
  });

  test('nick zorunluyken nicksiz mesaj havuza girmez', () => {
    const g = makeGiveaway({ settings: { requireGameNick: true } });
    g.handleMessage(msg('ali', 'kutu'));
    assert.deepEqual(pairs(g), []);
  });

  test('nick zorunlu degilse nicksiz katilim kabul edilir', () => {
    const g = makeGiveaway({ settings: { requireGameNick: false } });
    g.handleMessage(msg('ali', 'kutu'));
    assert.deepEqual(pairs(g), ['ali=']);
  });

  test('nicksiz girenler birbirini engellemez', () => {
    const g = makeGiveaway({ settings: { requireGameNick: false } });
    g.handleMessage(msg('ali', 'kutu'));
    g.handleMessage(msg('veli', 'kutu'));
    // Bos nick kilitlenmemeli, yoksa ikinci kisi disarida kalirdi.
    assert.deepEqual(users(g), ['ali', 'veli']);
  });
});

describe('AYNI NICKI IKI KISI YAZARSA', () => {
  test('ilk yazan alinir, ikincisi havuza girmez', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('veli', 'kutu Rionide'));
    assert.deepEqual(pairs(g), ['ali=Rionide']);
  });

  test('bosluk farki ayni nick sayilir — "Kral  Ahmet" ile "Kral Ahmet"', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Kral Ahmet'));
    g.handleMessage(msg('veli', 'kutu Kral   Ahmet'));
    assert.deepEqual(pairs(g), ['ali=Kral Ahmet']);
  });

  test('ikinci kisi baska nick yazarsa girer', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('veli', 'kutu Rionide')); // dolu
    g.handleMessage(msg('veli', 'kutu Kral Ahmet')); // kendi nicki
    assert.deepEqual(pairs(g), ['ali=Rionide', 'veli=Kral Ahmet']);
  });

  test('nicki kapan kisi havuzdan cikarilinca nick serbest kalir', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('veli', 'kutu Rionide'));
    g.removeParticipant('ali');
    g.handleMessage(msg('veli', 'kutu Rionide'));
    assert.deepEqual(pairs(g), ['veli=Rionide']);
  });

  test('nicki kapan kisi nick degistirirse serbest kalan nicki digeri alabilir', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('ali', 'kutu Kral Ahmet')); // ali nickini degistirdi
    g.handleMessage(msg('veli', 'kutu Rionide')); // artik bos
    assert.deepEqual(pairs(g), ['ali=Kral Ahmet', 'veli=Rionide']);
  });

  test('harf farkiyla ayni nick iki kez giremez', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('veli', 'kutu rionide'));
    g.handleMessage(msg('ayse', 'kutu RIONIDE'));
    // Ayni karakter: ilk yazan alinir, digerleri havuza girmez.
    assert.deepEqual(pairs(g), ['ali=Rionide']);
  });

  test('Turkce I/İ farkiyla da ayni nick iki kez giremez', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu IŞIK'));
    g.handleMessage(msg('veli', 'kutu Işık'));
    g.handleMessage(msg('ayse', 'kutu ışık'));
    assert.deepEqual(pairs(g), ['ali=IŞIK']);
  });

  test('nick listede yazildigi gibi kalir, kucultulmez', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu KraL AhMeT'));
    assert.deepEqual(nicks(g), ['KraL AhMeT']);
  });

  test('ayni Kick hesabi iki kez havuza girmez', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('ali', 'kutu Kral Ahmet'));
    assert.equal(g.snapshot().participants.length, 1);
  });

  test('Kick adinin harfi farkli yazilsa bile ayni hesap sayilir', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('ALI', 'kutu Kral Ahmet'));
    assert.equal(g.snapshot().participants.length, 1);
  });
});

describe('Nick duzeltme — son yazilan gecerli', () => {
  test('tekrar yazan kisinin nicki guncellenir', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionidee'));
    g.handleMessage(msg('ali', 'kutu Rionide'));
    assert.deepEqual(pairs(g), ['ali=Rionide']);
  });

  test('guncelleme icin participant-updated olayi yayinlanir', () => {
    const g = makeGiveaway();
    const olaylar = [];
    g.on('update', (e) => olaylar.push(e.type));
    g.handleMessage(msg('ali', 'kutu Rionidee'));
    g.handleMessage(msg('ali', 'kutu Rionide'));
    assert.deepEqual(olaylar, ['participant', 'participant-updated']);
  });

  test('ayni nicki tekrar yazmak olay uretmez', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    const olaylar = [];
    g.on('update', (e) => olaylar.push(e.type));
    g.handleMessage(msg('ali', 'kutu Rionide'));
    assert.deepEqual(olaylar, []);
  });

  test('nicksiz mesaj kayitli nicki silmez', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('ali', 'kutu'));
    assert.deepEqual(pairs(g), ['ali=Rionide']);
  });

  test('baskasinin nickine gecilemez, eski nick korunur', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('veli', 'kutu Rionide'));
    g.handleMessage(msg('ali', 'kutu Kral Ahmet'));
    g.handleMessage(msg('ali', 'kutu Rionide'));
    assert.deepEqual(pairs(g), ['veli=Rionide', 'ali=Kral Ahmet']);
  });

  test('yalnizca harf duzeltmesi yapilabilir, kilit kisinin kendisinde kalir', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu rionide'));
    g.handleMessage(msg('ali', 'kutu Rionide'));
    assert.deepEqual(pairs(g), ['ali=Rionide']);
    // Kilit hala ali'de: baskasi ayni nicki alamamali.
    g.handleMessage(msg('veli', 'kutu RIONIDE'));
    assert.deepEqual(pairs(g), ['ali=Rionide']);
  });

  test('menli nicke gecilemez, eski nick korunur', () => {
    const g = makeGiveaway({ banned: ['Hilebaz'] });
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('ali', 'kutu Hilebaz'));
    assert.deepEqual(pairs(g), ['ali=Rionide']);
  });

  test('nick degisince hak sayisi sifirlanmaz', () => {
    const g = makeGiveaway({ settings: { subMultiplier: 5 } });
    g.handleMessage(msg('ali', 'kutu Rionide', { sub: true, months: 3 }));
    g.handleMessage(msg('ali', 'kutu Kral Ahmet', { sub: true, months: 3 }));
    assert.equal(g.snapshot().participants[0].entries, 5);
  });

  test('nick degisince "daha once kazandi" isareti yeni nicke gore hesaplanir', () => {
    const g = makeGiveaway({ lastWins: { 'Kral Ahmet': 2 } });
    g.handleMessage(msg('ali', 'kutu Rionide'));
    assert.equal(g.snapshot().participants[0].lastWinDays, null);
    g.handleMessage(msg('ali', 'kutu Kral Ahmet'));
    assert.equal(g.snapshot().participants[0].lastWinDays, 2);
  });

  test('cekilis animasyonu sirasinda nick degistirilemez', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.phase = 'drawing';
    g.handleMessage(msg('ali', 'kutu Kral Ahmet'));
    assert.deepEqual(pairs(g), ['ali=Rionide']);
  });
});

describe('Men edilenler', () => {
  test('menli nick havuza girmez', () => {
    const g = makeGiveaway({ banned: ['Hilebaz'] });
    g.handleMessage(msg('ali', 'kutu Hilebaz'));
    assert.deepEqual(pairs(g), []);
  });

  test('menli Kick hesabi baska nickle de giremez', () => {
    const g = makeGiveaway({ banned: ['ali'] });
    g.handleMessage(msg('ali', 'kutu Rionide'));
    assert.deepEqual(pairs(g), []);
  });

  test('"Kral" menliyken "Kral Ahmet" girebilir', () => {
    const g = makeGiveaway({ banned: ['Kral'] });
    g.handleMessage(msg('ali', 'kutu Kral Ahmet'));
    assert.deepEqual(pairs(g), ['ali=Kral Ahmet']);
  });

  test('menli nicki farkli harflerle yazmak kurtarmaz', () => {
    const g = makeGiveaway({ banned: ['Hilebaz'] });
    g.handleMessage(msg('ali', 'kutu hilebaz'));
    g.handleMessage(msg('veli', 'kutu HİLEBAZ'));
    assert.deepEqual(pairs(g), []);
  });

  test('havuzdan cikarma nicki de serbest birakir', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    assert.equal(g.removeParticipant('ali'), true);
    assert.equal(g.removeParticipant('ali'), false); // ikinci kez yok
    g.handleMessage(msg('veli', 'kutu Rionide'));
    assert.deepEqual(pairs(g), ['veli=Rionide']);
  });
});

describe('Ayar degisimi havuza uygulanir', () => {
  test('anahtar kelime degisince havuz KORUNUR', () => {
    // Yayinci cekilisin ortasinda kelimeyi degistirebilmeli; hazir havuz
    // bosalirsa o ana kadar yazanlar cekilisten duserdi.
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.updateSettings({ keyword: 'katil' });
    assert.deepEqual(pairs(g), ['ali=Rionide']);

    // Yeni kelimeyle gelenler havuza eklenir, eskiler yerinde kalir.
    g.handleMessage(msg('veli', 'katil Kral Ahmet'));
    assert.deepEqual(pairs(g), ['ali=Rionide', 'veli=Kral Ahmet']);
  });

  test('kelime degisiminden sonra eski kelime artik gecmez', () => {
    const g = makeGiveaway();
    g.updateSettings({ keyword: 'katil' });
    g.handleMessage(msg('ali', 'kutu Rionide'));
    assert.deepEqual(pairs(g), []);
  });

  test('havuzu bosaltmanin tek yolu sifirla', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.updateSettings({ keyword: 'katil', subOnly: false, cooldownDays: 5 });
    assert.equal(g.snapshot().participants.length, 1);

    g.reset();
    assert.deepEqual(pairs(g), []);
  });

  test('sadece abone acilinca abone olmayanlar dusurulur ve nickleri serbest kalir', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.handleMessage(msg('veli', 'kutu Kral Ahmet', { sub: true, months: 2 }));
    g.updateSettings({ subOnly: true });
    assert.deepEqual(pairs(g), ['veli=Kral Ahmet']);

    // ali dustugu icin Rionide artik bos: abone biri alabilmeli.
    g.handleMessage(msg('ayse', 'kutu Rionide', { sub: true, months: 1 }));
    assert.deepEqual(pairs(g), ['veli=Kral Ahmet', 'ayse=Rionide']);
  });

  test('abone carpani degisince mevcut katilimcilarin haklari guncellenir', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide', { sub: true, months: 2 }));
    assert.equal(g.snapshot().participants[0].entries, 1);
    g.updateSettings({ subMultiplier: 4 });
    assert.equal(g.snapshot().participants[0].entries, 4);
  });

  test('minimum abone suresi yukseltilince yetmeyenler dusurulur', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide', { sub: true, months: 1 }));
    g.handleMessage(msg('veli', 'kutu Kral Ahmet', { sub: true, months: 6 }));
    g.updateSettings({ minSubMonths: 3 });
    assert.deepEqual(pairs(g), ['veli=Kral Ahmet']);
  });

  test('sifirla havuzu ve kazananlari temizler', () => {
    const g = makeGiveaway();
    g.handleMessage(msg('ali', 'kutu Rionide'));
    g.reset();
    assert.deepEqual(pairs(g), []);
    assert.deepEqual(g.snapshot().winners, []);
    // Nick kilidi de kalkmali.
    g.handleMessage(msg('veli', 'kutu Rionide'));
    assert.deepEqual(pairs(g), ['veli=Rionide']);
  });
});
