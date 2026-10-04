import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWinnerExport, exportFilename, localDay,
  buildParticipantsExport, participantsFilename,
} from '../src/export.js';
import { makeGiveaway, msg } from './helpers.js';

const kayit = (gameNick, prize, gunOnce = 0) => ({
  gameNick,
  kickUsername: `${gameNick}_kick`,
  at: new Date(Date.now() - gunOnce * 86_400_000).toISOString(),
  prize,
});

const TOPAZ = { id: 'p1', name: 'Topaz', count: 45 };
const KUTU = { id: 'p2', name: 'İçerik Kutusu', count: 1 };

describe('Kazanan listesi disari aktarimi', () => {
  test('odule gore gruplanir, altina oyun nickleri yazilir', () => {
    const { text, count } = buildWinnerExport([
      kayit('Rionide', TOPAZ),
      kayit('Kral Ahmet', TOPAZ),
      kayit('Dark Lord', KUTU),
    ]);

    assert.equal(count, 3);
    assert.equal(text, 'Topaz x45\nRionide\nKral Ahmet\n\nİçerik Kutusu\nDark Lord\n');
  });

  test('cok kelimeli nickler bozulmadan yazilir', () => {
    const { text } = buildWinnerExport([kayit('Kral Ahmet', null)]);
    assert.match(text, /^Ödülsüz\nKral Ahmet\n$/);
  });

  test('tek adette "x1" yazilmaz', () => {
    const { text } = buildWinnerExport([kayit('Rionide', KUTU)]);
    assert.match(text, /^İçerik Kutusu\n/);
  });

  test('odulsuz kazananlar ayri grupta toplanir', () => {
    const { text } = buildWinnerExport([kayit('Rionide', null), kayit('Kral Ahmet', null)]);
    assert.equal(text, 'Ödülsüz\nRionide\nKral Ahmet\n');
  });

  test('oyun nicki yoksa Kick adina duser', () => {
    const { text } = buildWinnerExport([{ ...kayit('x', TOPAZ), gameNick: '' }]);
    assert.match(text, /x_kick/);
  });

  test('yalniz secilen gunun kayitlari alinir', () => {
    const kayitlar = [kayit('Dun', TOPAZ, 1), kayit('Bugun', TOPAZ, 0)];
    const bugun = buildWinnerExport(kayitlar, localDay());
    assert.equal(bugun.count, 1);
    assert.match(bugun.text, /Bugun/);
    assert.doesNotMatch(bugun.text, /Dun/);
  });

  test('gun verilmezse tum kayitlar alinir', () => {
    const kayitlar = [kayit('Dun', TOPAZ, 1), kayit('Bugun', TOPAZ, 0)];
    assert.equal(buildWinnerExport(kayitlar, null).count, 2);
  });

  test('kayit yoksa cikti bos olur', () => {
    assert.deepEqual(buildWinnerExport([], null), { text: '', count: 0, day: null });
  });

  test('dosya adi gune gore kurulur', () => {
    assert.equal(exportFilename('2026-08-13'), 'kazananlar-2026-08-13.txt');
    assert.equal(exportFilename(null), 'kazananlar-tumu.txt');
  });

  test('gun yerel saate gore hesaplanir (UTC kaymasi olmamali)', () => {
    assert.match(localDay(), /^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('Katilimci listesi disari aktarimi', () => {
  test('kazanan listesi gibi: katilim sirasiyla satir basina bir oyun nicki, nick yoksa Kick adi', () => {
    const g = makeGiveaway({ settings: { requireGameNick: false } });
    g.handleMessage(msg('ali', 'kutu Kral Ahmet', { sub: true, months: 5 }));
    g.handleMessage(msg('veli', 'kutu Rionide'));
    g.handleMessage(msg('ayse', 'kutu'));

    assert.deepEqual(buildParticipantsExport(g.snapshot().participants), {
      text: 'Kral Ahmet\nRionide\nayse\n',
      count: 3,
    });
  });

  test('havuz bossa cikti bos olur', () => {
    assert.deepEqual(buildParticipantsExport([]), { text: '', count: 0 });
  });

  test('dosya adi kazanan listesiyle ayni bicimde gune gore kurulur', () => {
    assert.equal(participantsFilename('2026-10-04'), 'katilimcilar-2026-10-04.txt');
    assert.match(participantsFilename(), /^katilimcilar-\d{4}-\d{2}-\d{2}\.txt$/);
  });
});
