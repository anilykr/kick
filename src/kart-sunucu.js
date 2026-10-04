import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { fetchPrize } from './prize-scraper.js';
import { writeJsonAtomic } from './json-file.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAHNE_DIR = path.join(ROOT, 'kart-sahnesi');
const DATA_DIR = process.env.KICK_DATA_DIR || ROOT;
const PRIZES_FILE = path.join(DATA_DIR, 'prizes.json');
const OYUNLAR_FILE = path.join(DATA_DIR, 'kart-oyunlari.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

/**
 * Oyun sahnesi (ayri sayfa, varsayilan 3001).
 *
 * Ana panelden tamamen bagimsiz: cekilis motoruna, chat'e ya da kazanan
 * kayitlarina dokunmuyor. Oyunlar (odulleri ve tahtalariyla) kendi dosyasinda,
 * kart-oyunlari.json'da tutuluyor; ana paneldeki odul listesi yalnizca
 * SALT OKUNUR paylasiliyor ki odul adi/gorseli tekrar yazilmasin.
 */
export function createKartServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/api/oduller') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ items: await odulListesi() }));
      }
      if (url.pathname === '/api/oyunlar') {
        const [kod, veri] = req.method === 'POST'
          ? await oyunlariKaydet(await govde(req, 5_000_000))
          : [200, await oyunlariOku()];
        res.writeHead(kod, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(JSON.stringify(veri));
      }
      if (url.pathname === '/api/odul-cek' && req.method === 'POST') {
        // Ana paneldeki "baglantidan odul ekle" ile ayni cozumleyici; sonuc
        // yalnizca bu sahneye doner, ana odul listesine yazilmaz.
        let sonuc;
        try {
          const { url: esyaUrl } = JSON.parse((await govde(req)) || '{}');
          const p = await fetchPrize(esyaUrl);
          sonuc = [200, { ok: true, name: p.name, image: p.image ?? null }];
        } catch (err) {
          // new URL / JSON.parse hatalari Ingilizce geliyor.
          const mesaj =
            err instanceof SyntaxError ? 'geçersiz istek'
            : err instanceof TypeError && /URL/i.test(err.message) ? 'geçerli bir bağlantı değil'
            : err.message;
          sonuc = [400, { ok: false, error: mesaj }];
        }
        res.writeHead(sonuc[0], { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify(sonuc[1]));
      }
      const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = path.join(SAHNE_DIR, path.normalize(name));
      if (!file.startsWith(SAHNE_DIR + path.sep)) {
        res.writeHead(403);
        return res.end();
      }
      const body = await readFile(file).catch(() => null);
      if (!body) {
        res.writeHead(404);
        return res.end('bulunamadi');
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(body);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
  });
}

async function govde(req, sinir = 10_000) {
  let veri = '';
  for await (const parca of req) {
    veri += parca;
    if (veri.length > sinir) throw new Error('istek çok büyük');
  }
  return veri;
}

/* ---------- oyunlar ---------- */

/**
 * Oyunlarin kalici kaydi: { surum, oyunlar }.
 *
 * Sayfa her degisiklikte tum listeyi geri yollar. Surum numarasi iki sekme
 * (ya da iki tarayici) acikken birinin digerinin degisikligini sessizce
 * ezmesini engelliyor: eski surume dayanan kayit reddedilir, sayfa guncel
 * hali yukler. Dosya hic yoksa oyunlar null doner - sayfa bunu "ilk acilis"
 * sayip tarayicidaki eski kaydi tasir.
 */
let oyunKaydi = null;

async function oyunlariOku() {
  if (!oyunKaydi) {
    try {
      const raw = JSON.parse(await readFile(OYUNLAR_FILE, 'utf8'));
      oyunKaydi = { surum: Number(raw.surum) || 1, oyunlar: Array.isArray(raw.oyunlar) ? raw.oyunlar : [] };
    } catch (err) {
      if (err.code !== 'ENOENT') throw new Error(`kart-oyunlari.json okunamadı: ${err.message}`);
      oyunKaydi = { surum: 0, oyunlar: null };
    }
  }
  return oyunKaydi;
}

async function oyunlariKaydet(metin) {
  let istek;
  try {
    istek = JSON.parse(metin);
  } catch {
    return [400, { ok: false, error: 'geçersiz istek' }];
  }
  const hata = oyunHatasi(istek?.oyunlar);
  if (hata) return [400, { ok: false, error: hata }];

  const mevcut = await oyunlariOku();
  if (Number(istek.surum) !== mevcut.surum) {
    return [409, { ok: false, error: 'çakışma', surum: mevcut.surum, oyunlar: mevcut.oyunlar }];
  }
  const yeni = { surum: mevcut.surum + 1, oyunlar: istek.oyunlar };
  await writeJsonAtomic(OYUNLAR_FILE, yeni);
  oyunKaydi = yeni;
  return [200, { ok: true, surum: yeni.surum }];
}

/** Bozuk bir istek dosyayi ezmesin diye temel bicim kontrolu. */
export function oyunHatasi(oyunlar) {
  if (!Array.isArray(oyunlar)) return 'oyun listesi yok';
  const idler = new Set();
  for (const o of oyunlar) {
    if (!o || typeof o.id !== 'string' || !o.id) return 'oyun kimliği eksik';
    if (idler.has(o.id)) return 'aynı oyun iki kez var';
    idler.add(o.id);
    if (typeof o.ad !== 'string' || !o.ad.trim()) return 'oyun adı eksik';
    if (typeof o.tur !== 'string') return 'oyun türü eksik';
    if (!o.durum || typeof o.durum !== 'object') return 'oyun durumu eksik';
    if (o.tur === 'kart' && (!Array.isArray(o.durum.oduller) || !Array.isArray(o.durum.kartlar))) {
      return 'kart oyununun ödül ya da kart listesi bozuk';
    }
  }
  return null;
}

async function odulListesi() {
  try {
    const raw = JSON.parse(await readFile(PRIZES_FILE, 'utf8'));
    return (Array.isArray(raw.items) ? raw.items : []).map((p) => ({
      name: p.name,
      image: p.image ?? null,
      count: Number(p.count) > 1 ? Number(p.count) : 1,
    }));
  } catch {
    return [];
  }
}

/**
 * Sunucuyu baslatir. Port doluysa ana botu dusurmez, sadece uyarir.
 */
export function startKartServer(port = Number(process.env.KART_PORT ?? 3001)) {
  const server = createKartServer();
  server.on('error', (err) => {
    console.error(`⚠️  Kart sahnesi acilamadi (port ${port}): ${err.message}`);
  });
  server.listen(port, () => {
    console.log(`🃏 Oyunlar (kart sahnesi): http://localhost:${port}`);
  });
  return server;
}

// Tek basina da calisabilsin: node src/kart-sunucu.js
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  startKartServer();
}
