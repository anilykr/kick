'use strict';

/*
 * Oyun sahnesi: ilk ekranda oyun menusu, oyunlarin her biri su an "kart"
 * turunde (ileride baska turler eklenebilsin diye her oyunda tur alani var).
 *
 * Oyunlar sunucuda (kart-oyunlari.json) surum numarasiyla saklaniyor;
 * tarayici yalnizca yedek tutuyor. Boylece sayfa yenilense, tarayici verisi
 * silinse ya da baska tarayicidan acilsa da oyunlar ve tahtalar kaybolmuyor.
 *
 * Kart oyunu:
 * Akis: yayinci odulleri girer -> "Tahtayi kur" kartlari karistirip dagitir
 * -> kazanan bir numara soyler -> yayinci o karta tiklar, kart buyuyup doner
 * -> odul gorunur, kart tahtada acik kalir. "Karistir" yalnizca kapali
 * kartlarin yerini degistirir.
 *
 * Numara kartin YERINE ait (1. yer hep 1 numara); karistirinca degisen,
 * hangi yerin arkasinda hangi odulun durdugu. Kapali kartin odulu, acilana
 * kadar sayfaya (DOM'a) yazilmiyor.
 */

const $ = (id) => document.getElementById(id);
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

// Tek oyunlu ilk surumun tarayici kaydi. Ilk acilista "Tum Kart Nadirleri"
// oyununa tasiniyor; silinmiyor, yedek olarak duruyor.
const ESKI_KAYIT = 'kart-sahnesi-v1';
const YEDEK = 'kart-oyunlari-yedek';
const ILK_OYUN_ADI = 'Tüm Kart Nadirleri';
const ORAN = 0.7; // kart genisligi / yuksekligi
const EN_FAZLA_KART = 120;

/** Sunucudaki kayit: { surum, oyunlar: [{ id, ad, tur, olusturma, durum }] } */
let kayit = { surum: 0, oyunlar: [] };
/** Acik oyun; menudeyken null. */
let aktif = null;
/**
 * Acik kart oyununun durumu (aktif.durum ile ayni nesne).
 * @type {{ oduller: {ad: string, adet: number, gorsel: string|null}[], kartlar: {odul: {ad: string, gorsel: string|null}, acik: boolean, egim: number}[] }}
 */
let durum = { oduller: [], kartlar: [] };
let mesgul = false;
/** Animasyon surerken gelen guncel kayit; animasyon bitince cizilir. */
let bekleyenYenileme = false;
/** Tahtadaki kart elemanlari, durum.kartlar ile ayni sirada. */
let elemanlar = [];
/** Son yerlesim; animasyonlar buradan konum okuyor. */
let yerlesimSon = { kw: 100, konumlar: [] };

/* ---------- kayit ---------- */

function yerelOku(anahtar) {
  try {
    return JSON.parse(localStorage.getItem(anahtar));
  } catch {
    return null;
  }
}

const kartDurumuMu = (d) => d && Array.isArray(d.oduller) && Array.isArray(d.kartlar);

let yazilacak = false;
let yaziliyor = false;
let yazZamanlayici = 0;
let sunucuHatasi = false;

/** Her degisiklikten sonra cagrilir: yerel yedek + sunucuya (kisa gecikmeyle) yazma. */
function kaydet() {
  try {
    localStorage.setItem(YEDEK, JSON.stringify(kayit));
  } catch { /* gizli pencere vb. — sunucu kaydi yine calisir */ }
  yazilacak = true;
  clearTimeout(yazZamanlayici);
  yazZamanlayici = setTimeout(sunucuyaYaz, 250);
}

async function sunucuyaYaz() {
  if (yaziliyor || !yazilacak) return;
  yaziliyor = true;
  yazilacak = false;
  let tekrar = 250;
  try {
    const res = await fetch('/api/oyunlar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ surum: kayit.surum, oyunlar: kayit.oyunlar }),
    });
    const veri = await res.json();
    if (res.ok) {
      kayit.surum = veri.surum;
      if (sunucuHatasi) bildir('Kaydedildi.');
      sunucuHatasi = false;
    } else if (res.status === 409) {
      // Baska bir sekme ya da tarayici once kaydetmis: onun hali gecerli.
      yazilacak = false;
      kayit = { surum: veri.surum, oyunlar: veri.oyunlar ?? [] };
      bildir('Oyunlar başka bir sekmede değişmiş; güncel hali yüklendi.', true);
      yenidenCiz();
    } else {
      // Bicim hatasi: ayni veriyi tekrar yollamak ise yaramaz.
      bildir(`Kaydedilemedi: ${veri.error ?? res.status}`, true);
    }
  } catch {
    yazilacak = true;
    tekrar = 3000;
    if (!sunucuHatasi) bildir('Kaydedilemedi — sunucu kapalı olabilir. Tekrar deneniyor…', true);
    sunucuHatasi = true;
  } finally {
    yaziliyor = false;
    if (yazilacak) {
      clearTimeout(yazZamanlayici);
      yazZamanlayici = setTimeout(sunucuyaYaz, tekrar);
    }
  }
}

let bildirimZamanlayici = 0;
function bildir(metin, hata = false) {
  const el = $('bildirim');
  el.textContent = metin;
  el.classList.toggle('hata', hata);
  el.hidden = false;
  clearTimeout(bildirimZamanlayici);
  bildirimZamanlayici = setTimeout(() => { el.hidden = true; }, hata ? 6000 : 2500);
}

/* ---------- rastgelelik ---------- */

function rastgele(n) {
  // Math.random yerine kripto; modulo yanliligi icin reddetme ornekleme.
  const sinir = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= sinir);
  return buf[0] % n;
}

function karistir(dizi) {
  for (let i = dizi.length - 1; i > 0; i--) {
    const j = rastgele(i + 1);
    [dizi[i], dizi[j]] = [dizi[j], dizi[i]];
  }
  return dizi;
}

const yeniEgim = () => (rastgele(301) - 150) / 100; // -1.5° .. +1.5°

/* ---------- yerlesim ---------- */

/**
 * N karti alana sigdirir. Referanstaki gibi satirlar sirayla c ve c-1 kart
 * (kaydirmali) dizilir; her sutun sayisi denenip en buyuk kart seciliyor.
 */
function yerlesim(n, W, H) {
  if (!n) return { kw: 0, konumlar: [] };
  const BX = 0.12; // yatay bosluk / kart genisligi
  const BY = 0.07; // dikey bosluk / kart yuksekligi
  let en = null;

  for (let c = 1; c <= n; c++) {
    for (const kaydir of [true, false]) {
      if (kaydir && (c < 2 || n <= c)) continue;
      const satirlar = [];
      for (let kalan = n, i = 0; kalan > 0; i++) {
        const bu = Math.min(kalan, kaydir && i % 2 ? c - 1 : c);
        satirlar.push(bu);
        kalan -= bu;
      }
      const r = satirlar.length;
      const wYatay = W / (c + (c - 1) * BX);
      const wDikey = (ORAN * H) / (r + (r - 1) * BY);
      const w = Math.min(wYatay, wDikey);
      // Esitlikte kaydirmali dizilisi tercih et.
      if (!en || w > en.w + 0.5) en = { w, satirlar };
    }
  }

  const kw = Math.floor(Math.min(en.w, (H * 0.62) * ORAN));
  const kh = kw / ORAN;
  const gx = kw * BX;
  const gy = kh * BY;
  const toplamH = en.satirlar.length * kh + (en.satirlar.length - 1) * gy;
  const y0 = (H - toplamH) / 2;

  const konumlar = [];
  en.satirlar.forEach((adet, s) => {
    const satirW = adet * kw + (adet - 1) * gx;
    const x0 = (W - satirW) / 2;
    for (let k = 0; k < adet; k++) {
      konumlar.push({ x: x0 + k * (kw + gx), y: y0 + s * (kh + gy) });
    }
  });
  return { kw, konumlar };
}

function tahtaBoyutu() {
  const r = $('tahta').getBoundingClientRect();
  return { W: r.width, H: r.height };
}

/* ---------- kart elemani ---------- */

const ARKA_HTML = `
  <div class="yuz arka">
    <span class="kose k1">✣</span><span class="kose k2">✣</span>
    <span class="kose k3">✣</span><span class="kose k4">✣</span>
    <div class="ic-cerceve"></div>
    <div class="logo"></div>
    <div class="daire"><span class="no"></span></div>
  </div>`;

function kartEl(no) {
  const el = document.createElement('button');
  el.className = 'kart';
  el.type = 'button';
  el.innerHTML = `
    <div class="kart-ic">
      ${ARKA_HTML}
      <div class="yuz on"><div class="pano"></div></div>
    </div>`;
  el.querySelector('.no').textContent = no;
  return el;
}

/** Odulu kartin onune yazar (yalnizca acilirken / acik kartlar icin). */
function onuDoldur(el, odul) {
  const pano = el.querySelector('.pano');
  pano.replaceChildren();
  if (!odul) return;
  if (odul.gorsel) {
    const img = document.createElement('img');
    img.src = odul.gorsel;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => img.remove();
    pano.append(img);
  }
  const ad = document.createElement('div');
  ad.className = 'ad';
  ad.style.fontSize = `calc(var(--kw) * ${yaziOlcegi(odul.ad)})`;
  ad.textContent = odul.ad;
  pano.append(ad);
}

// Panonun yazi alani, kart genisliginin orani olarak (CSS'ten):
// kart 0.93 (kenarlik) x pano 0.88 (inset) - 2x0.012 (cizgi) - 2x0.0744 (dolgu).
const YAZI_ALANI = 0.645;
const olcucu = document.createElement('canvas').getContext('2d');

/**
 * Odul adinin yazi boyutu (kart genisliginin orani). En uzun kelime olculur
 * ve tek satira sigacak kadar kucultulur ki "Kaçakçının" gibi kelimeler
 * ortadan bolunmesin. Oran oldugu icin kucuk ve buyuk kartta ayni kalir.
 */
function yaziOlcegi(metin) {
  const taban = metin.length > 22 ? 0.1 : 0.12;
  olcucu.font = `700 100px Quicksand, 'Segoe UI', system-ui, sans-serif`;
  const enGenis = Math.max(...metin.split(/\s+/).map((k) => olcucu.measureText(k).width / 100), 0.01);
  return Math.max(0.05, Math.min(taban, (YAZI_ALANI * 0.94) / enGenis)).toFixed(3);
}

function konumla(el, p, egim, kw) {
  el.style.setProperty('--kw', `${kw}px`);
  el.style.transform = `translate(${p.x}px, ${p.y}px) rotate(${egim}deg)`;
}

/* ---------- tahta ---------- */

/** Tahtayi durumdan bastan cizer (animasyonsuz). */
function ciz() {
  const tahta = $('tahta');
  elemanlar = durum.kartlar.map((k, i) => {
    const el = kartEl(i + 1);
    el.classList.add('aninda');
    if (k.acik) {
      el.classList.add('acik');
      onuDoldur(el, k.odul);
    }
    el.addEventListener('click', () => kartaTikla(i));
    return el;
  });
  tahta.replaceChildren(...elemanlar);
  yerlestir({ animasyonsuz: true });
  requestAnimationFrame(() => elemanlar.forEach((el) => el.classList.remove('aninda')));
  bilgiGuncelle();
}

function yerlestir({ animasyonsuz = false } = {}) {
  const { W, H } = tahtaBoyutu();
  yerlesimSon = yerlesim(durum.kartlar.length, W, H);
  elemanlar.forEach((el, i) => {
    if (animasyonsuz) el.classList.add('aninda');
    konumla(el, yerlesimSon.konumlar[i], durum.kartlar[i].egim, yerlesimSon.kw);
  });
  if (animasyonsuz) {
    requestAnimationFrame(() => elemanlar.forEach((el) => el.classList.remove('aninda')));
  }
}

function bilgiGuncelle() {
  const toplam = durum.kartlar.length;
  const acik = durum.kartlar.filter((k) => k.acik).length;
  $('bos').hidden = toplam > 0;
  $('sayac').textContent = [aktif?.ad, toplam ? `${toplam} kart · ${acik} açık` : ''].filter(Boolean).join(' · ');
  $('baslik').textContent = !toplam ? '' : acik === toplam ? 'Tüm kartlar açıldı' : 'Bir kart seç';
  $('karistir').disabled = mesgul || toplam - acik < 2;
  $('kapat-hepsi').disabled = mesgul || acik === 0;
  $('menuye-don').disabled = mesgul;
  $('ayarlar-ac').disabled = mesgul;
  elemanlar.forEach((el) => { el.disabled = mesgul; });
}

function mesgulOl(deger) {
  mesgul = deger;
  bilgiGuncelle();
  if (!mesgul && bekleyenYenileme) {
    bekleyenYenileme = false;
    yenidenCiz();
  }
}

/* ---------- kart acma (buyuk sahne) ---------- */

async function kartaTikla(i) {
  if (mesgul) return;
  mesgulOl(true);
  const kart = durum.kartlar[i];
  const kucuk = elemanlar[i];
  const yeniAcilan = !kart.acik;

  const sahne = $('sahne');
  const isik = document.createElement('div');
  isik.className = 'isik';
  const ipucu = document.createElement('div');
  ipucu.className = 'kapat-ipucu';
  ipucu.textContent = 'Kapatmak için tıkla';

  const buyuk = kartEl(i + 1);
  buyuk.tabIndex = -1;
  if (!yeniAcilan) {
    buyuk.classList.add('acik');
    onuDoldur(buyuk, kart.odul);
  }

  // Buyuk kart ekranin ortasinda; baslangicta kucuk kartin ustune oturtuluyor.
  const bh = Math.min(innerHeight * 0.78, (innerWidth * 0.8) / ORAN);
  const bw = bh * ORAN;
  Object.assign(buyuk.style, {
    left: `${(innerWidth - bw) / 2}px`,
    top: `${(innerHeight - bh) / 2}px`,
  });
  buyuk.style.setProperty('--kw', `${bw}px`);
  const kucuktenDonusum = () => {
    const r = kucuk.getBoundingClientRect();
    const s = yerlesimSon.kw / bw;
    const dx = r.left + r.width / 2 - innerWidth / 2;
    const dy = r.top + r.height / 2 - innerHeight / 2;
    return `translate(${dx}px, ${dy}px) scale(${s}) rotate(${kart.egim}deg)`;
  };
  buyuk.classList.add('aninda');
  buyuk.style.transform = kucuktenDonusum();

  sahne.replaceChildren(isik, buyuk, ipucu);
  sahne.hidden = false;
  kucuk.style.visibility = 'hidden';
  buyuk.getBoundingClientRect(); // baslangic konumunu sabitle
  buyuk.classList.remove('aninda');
  sahne.classList.add('gorunur');
  buyuk.style.transform = 'none';

  if (yeniAcilan) {
    await bekle(650);
    onuDoldur(buyuk, kart.odul);
    buyuk.classList.add('acik');
    kart.acik = true;
    kaydet();
    // Tahtadaki kucuk kart da acik dursun (gizliyken, animasyonsuz).
    kucuk.classList.add('aninda', 'acik');
    onuDoldur(kucuk, kart.odul);
    await bekle(450);
  } else {
    await bekle(400);
  }
  isik.classList.add('yanik');

  const kapat = async () => {
    sahne.onclick = null;
    document.removeEventListener('keydown', tusla);
    isik.classList.remove('yanik');
    sahne.classList.remove('gorunur');
    buyuk.style.transform = kucuktenDonusum();
    await bekle(600);
    kucuk.style.visibility = '';
    kucuk.classList.remove('aninda');
    sahne.hidden = true;
    sahne.replaceChildren();
    mesgulOl(false);
  };
  const tusla = (e) => {
    if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      kapat();
    }
  };
  sahne.onclick = kapat;
  document.addEventListener('keydown', tusla);
  bilgiGuncelle();
}

/* ---------- karistirma ---------- */

/**
 * Kapali kartlari ortada toplar, deste gibi iki kez boler, odulleri
 * kapali yerler arasinda yeniden dagitir ve kartlari geri dagitir.
 */
async function karistirAnimasyonu(yerler) {
  const { W, H } = tahtaBoyutu();
  const { kw, konumlar } = yerlesimSon;
  const kh = kw / ORAN;
  const merkez = { x: W / 2 - kw / 2, y: H / 2 - kh / 2 };

  // 1) topla
  const sira = karistir([...yerler]);
  sira.forEach((i, k) => {
    const el = elemanlar[i];
    el.style.zIndex = String(10 + k);
    el.style.transitionDelay = `${k * 12}ms`;
    konumla(el, { x: merkez.x + (rastgele(9) - 4), y: merkez.y + (rastgele(9) - 4) - k * 0.4 }, (rastgele(21) - 10) / 2, kw);
  });
  await bekle(550 + sira.length * 12);
  sira.forEach((i) => { elemanlar[i].style.transitionDelay = ''; });

  // 2) iki kez bol ve birlestir
  for (let tur = 0; tur < 2; tur++) {
    const yon = tur % 2 ? -1 : 1;
    sira.forEach((i, k) => {
      const sol = k % 2 === 0;
      const kay = (sol ? -1 : 1) * yon * kw * 0.62;
      konumla(elemanlar[i], { x: merkez.x + kay, y: merkez.y - k * 0.4 }, (sol ? -6 : 6) * yon, kw);
    });
    await bekle(380);
    karistir(sira).forEach((i, k) => {
      elemanlar[i].style.zIndex = String(10 + k);
      konumla(elemanlar[i], { x: merkez.x + (rastgele(7) - 3), y: merkez.y - k * 0.4 }, (rastgele(11) - 5) / 2, kw);
    });
    await bekle(380);
  }

  // 3) odulleri kapali yerler arasinda yeniden dagit
  const oduller = karistir(yerler.map((i) => durum.kartlar[i].odul));
  yerler.forEach((i, k) => {
    durum.kartlar[i].odul = oduller[k];
    durum.kartlar[i].egim = yeniEgim();
  });
  kaydet();

  // 4) geri dagit (destenin ustunden, yer sirasiyla)
  const dagitimSirasi = [...yerler].sort((a, b) => a - b);
  for (const i of dagitimSirasi) {
    const el = elemanlar[i];
    el.style.zIndex = '100';
    konumla(el, konumlar[i], durum.kartlar[i].egim, kw);
    await bekle(Math.max(18, 420 / dagitimSirasi.length));
  }
  await bekle(560);
  elemanlar.forEach((el) => { el.style.zIndex = ''; });
}

async function karistirTikla() {
  if (mesgul) return;
  const kapali = durum.kartlar.map((k, i) => (k.acik ? -1 : i)).filter((i) => i >= 0);
  if (kapali.length < 2) return;
  mesgulOl(true);
  await karistirAnimasyonu(kapali);
  mesgulOl(false);
}

async function hepsiniKapat() {
  if (mesgul || !durum.kartlar.some((k) => k.acik)) return;
  if (!confirm('Tüm kartlar kapatılıp yeniden karıştırılsın mı?')) return;
  mesgulOl(true);
  durum.kartlar.forEach((k, i) => {
    k.acik = false;
    elemanlar[i].classList.remove('acik');
  });
  kaydet();
  await bekle(750);
  // Odul artik kapali kartin DOM'unda durmasin.
  elemanlar.forEach((el) => onuDoldur(el, null));
  await karistirAnimasyonu(durum.kartlar.map((_, i) => i));
  mesgulOl(false);
}

/* ---------- tahtayi kurma ---------- */

async function tahtaKur() {
  const kartlar = [];
  for (const o of durum.oduller) {
    const ad = o.ad.trim();
    if (!ad) continue;
    for (let k = 0; k < o.adet; k++) kartlar.push({ odul: { ad, gorsel: o.gorsel ?? null }, acik: false, egim: yeniEgim() });
  }
  if (!kartlar.length) return;
  durum.kartlar = karistir(kartlar).slice(0, EN_FAZLA_KART);
  kaydet();
  ayarlariKapat();

  // Kartlar alttan tek deste halinde gelip yerlerine dagitilsin.
  ciz();
  mesgulOl(true);
  const { W, H } = tahtaBoyutu();
  const { kw, konumlar } = yerlesimSon;
  const deste = { x: W / 2 - kw / 2, y: H + kw };
  elemanlar.forEach((el) => {
    el.classList.add('aninda');
    konumla(el, deste, 0, kw);
  });
  $('tahta').getBoundingClientRect();
  elemanlar.forEach((el) => el.classList.remove('aninda'));
  const ara = Math.max(15, Math.min(70, 1400 / elemanlar.length));
  for (let i = 0; i < elemanlar.length; i++) {
    konumla(elemanlar[i], konumlar[i], durum.kartlar[i].egim, kw);
    await bekle(ara);
  }
  await bekle(550);
  mesgulOl(false);
}

/* ---------- ayar penceresi ---------- */

function ayarlariAc() {
  if (mesgul) return;
  if (!durum.oduller.length) durum.oduller.push({ ad: '', adet: 1, gorsel: null });
  satirlariCiz();
  $('ayarlar').hidden = false;
  anaListeyiYukle();
  const ilkBos = [...document.querySelectorAll('.satir input[type=text]')].find((i) => !i.value);
  ilkBos?.focus();
}

function ayarlariKapat() {
  $('ayarlar').hidden = true;
  // Bos satirlari atma — yazilan her sey kalici.
  durum.oduller = durum.oduller.filter((o) => o.ad.trim());
  kaydet();
}

function satirlariCiz() {
  const kutu = $('odul-satirlari');
  kutu.replaceChildren(...durum.oduller.map((o, i) => {
    const satir = document.createElement('div');
    satir.className = 'satir';

    const gorsel = document.createElement('div');
    gorsel.className = 'kucuk-gorsel';
    if (o.gorsel) gorsel.style.backgroundImage = `url(${JSON.stringify(o.gorsel)})`;

    const ad = document.createElement('input');
    ad.type = 'text';
    ad.placeholder = 'Ödül adı (örn. Kral Maegion Kartı)';
    ad.value = o.ad;
    ad.oninput = () => { o.ad = ad.value; toplamGuncelle(); kaydet(); };
    ad.onkeydown = (e) => { if (e.key === 'Enter') satirEkle(); };

    const adet = document.createElement('input');
    adet.type = 'number';
    adet.min = '1';
    adet.max = String(EN_FAZLA_KART);
    adet.value = o.adet;
    adet.title = 'Bu ödülden kaç kart';
    adet.oninput = () => {
      const n = Number.parseInt(adet.value, 10);
      o.adet = Number.isFinite(n) && n > 0 ? Math.min(n, EN_FAZLA_KART) : 1;
      toplamGuncelle();
      kaydet();
    };

    const sil = document.createElement('button');
    sil.className = 'sil';
    sil.type = 'button';
    sil.textContent = '✕';
    sil.title = 'Sil';
    sil.onclick = () => {
      durum.oduller.splice(i, 1);
      satirlariCiz();
      kaydet();
    };

    satir.append(gorsel, ad, adet, sil);
    return satir;
  }));
  toplamGuncelle();
}

function satirEkle(odul = { ad: '', adet: 1, gorsel: null }) {
  durum.oduller.push(odul);
  satirlariCiz();
  const girdiler = document.querySelectorAll('.satir input[type=text]');
  const son = girdiler[girdiler.length - 1];
  son?.focus();
  son?.scrollIntoView({ block: 'nearest' });
}

function toplamGuncelle() {
  const toplam = durum.oduller.reduce((t, o) => t + (o.ad.trim() ? o.adet : 0), 0);
  $('toplam').textContent = toplam > EN_FAZLA_KART
    ? `${toplam} kart (en fazla ${EN_FAZLA_KART})`
    : `${toplam} kart`;
  $('tahta-kur').disabled = toplam === 0;
}

let anaListe = null;
async function anaListeyiYukle() {
  const kutu = $('cipler');
  if (!anaListe) {
    try {
      anaListe = (await (await fetch('/api/oduller')).json()).items ?? [];
    } catch {
      anaListe = [];
    }
  }
  if (!anaListe.length) {
    kutu.innerHTML = '<span class="ipucu">Ana panelde kayıtlı ödül yok.</span>';
    return;
  }
  kutu.replaceChildren(...anaListe.map((p) => {
    const ad = p.count > 1 ? `${p.name} x${p.count}` : p.name;
    const cip = document.createElement('button');
    cip.type = 'button';
    cip.className = 'cip';
    if (p.image) {
      const img = document.createElement('img');
      img.src = p.image;
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      cip.append(img);
    }
    cip.append(ad);
    cip.onclick = () => {
      const var_ = durum.oduller.find((o) => o.ad.trim() === ad);
      if (var_) {
        var_.adet = Math.min(var_.adet + 1, EN_FAZLA_KART);
        satirlariCiz();
      } else {
        // Ilk satir bossa onu doldur.
        const bos = durum.oduller.find((o) => !o.ad.trim());
        if (bos) Object.assign(bos, { ad, gorsel: p.image ?? null });
        else durum.oduller.push({ ad, adet: 1, gorsel: p.image ?? null });
        satirlariCiz();
      }
      kaydet();
    };
    return cip;
  }));
}

/** Ana paneldeki gibi: esya bagintisindan ad ve gorseli cekip satir ekler. */
async function linktenCek() {
  const url = $('link-url').value.trim();
  const hata = $('link-hata');
  if (!url) return;
  $('link-cek').disabled = true;
  let sonuc;
  try {
    sonuc = await (await fetch('/api/odul-cek', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    })).json();
  } catch {
    sonuc = { ok: false, error: 'sunucuya ulaşılamadı' };
  }
  $('link-cek').disabled = false;

  if (!sonuc.ok) {
    hata.hidden = false;
    hata.textContent = sonuc.error ?? 'ödül alınamadı';
    return;
  }
  hata.hidden = true;
  const adet = Number.parseInt($('link-adet').value, 10);
  const ad = adet > 1 ? `${sonuc.name} x${adet}` : sonuc.name;
  const var_ = durum.oduller.find((o) => o.ad.trim() === ad);
  if (var_) {
    var_.adet = Math.min(var_.adet + 1, EN_FAZLA_KART);
  } else {
    const bos = durum.oduller.find((o) => !o.ad.trim());
    if (bos) Object.assign(bos, { ad, gorsel: sonuc.image });
    else durum.oduller.push({ ad, adet: 1, gorsel: sonuc.image });
  }
  $('link-url').value = '';
  $('link-adet').value = '1';
  satirlariCiz();
  kaydet();
  $('link-url').focus();
}

/* ---------- baglantilar ---------- */

$('link-cek').onclick = linktenCek;
$('link-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') linktenCek(); });

$('ayarlar-ac').onclick = ayarlariAc;
$('bos-kur').onclick = ayarlariAc;
$('ayarlar-kapat').onclick = ayarlariKapat;
$('ayarlar').addEventListener('click', (e) => { if (e.target === $('ayarlar')) ayarlariKapat(); });
$('satir-ekle').onclick = () => satirEkle();
$('tahta-kur').onclick = tahtaKur;
$('karistir').onclick = karistirTikla;
$('kapat-hepsi').onclick = hepsiniKapat;
$('tam-ekran').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
};

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('ayarlar').hidden) ayarlariKapat();
});

let boyutZamanlayici = 0;
addEventListener('resize', () => {
  clearTimeout(boyutZamanlayici);
  boyutZamanlayici = setTimeout(() => { if (aktif && !mesgul) yerlestir({ animasyonsuz: true }); }, 80);
});

/* ---------- oyun menusu ---------- */

function yeniOyun(ad, durumu = { oduller: [], kartlar: [] }) {
  const id = crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${rastgele(1e6)}`;
  return { id, ad, tur: 'kart', olusturma: new Date().toISOString(), durum: durumu };
}

/** Adres cubugundaki #oyun/<id> hangi ekranin acik oldugunu belirler; yenileyince ayni yer acilir. */
function yonlendir() {
  if (mesgul) return;
  const m = location.hash.match(/^#oyun\/(.+)$/);
  const oyun = m && kayit.oyunlar.find((o) => o.id === decodeURIComponent(m[1]));
  if (oyun) oyunuAc(oyun);
  else menuyuGoster();
}

function oyunuAc(oyun) {
  if (!$('ayarlar').hidden) ayarlariKapat();
  aktif = oyun;
  durum = oyun.durum;
  document.title = oyun.ad;
  $('menu').hidden = true;
  $('oyun').hidden = false;
  ciz();
}

function menuyuGoster() {
  if (!$('ayarlar').hidden) ayarlariKapat();
  aktif = null;
  elemanlar = [];
  $('tahta').replaceChildren();
  document.title = 'Oyunlar';
  $('oyun').hidden = true;
  $('menu').hidden = false;
  menuCiz();
}

/** Guncel kayit geldiginde (baska sekme) acik ekrani tazeler. */
function yenidenCiz() {
  if (mesgul) {
    bekleyenYenileme = true;
    return;
  }
  if (!aktif) {
    menuCiz();
    return;
  }
  const ayni = kayit.oyunlar.find((o) => o.id === aktif.id);
  if (!ayni) {
    location.hash = '';
    return;
  }
  aktif = ayni;
  durum = ayni.durum;
  document.title = ayni.ad;
  ciz();
  if (!$('ayarlar').hidden) satirlariCiz();
}

function menuCiz() {
  const kutular = kayit.oyunlar.map((oyun) => {
    const kart = document.createElement('div');
    kart.className = 'oyun-karti';
    kart.tabIndex = 0;
    kart.setAttribute('role', 'button');
    kart.title = `${oyun.ad} — aç`;

    const mini = document.createElement('div');
    mini.className = 'mini-kart';
    mini.innerHTML = ARKA_HTML;
    mini.querySelector('.no').textContent = '★';

    const ad = document.createElement('div');
    ad.className = 'oyun-adi';
    ad.textContent = oyun.ad;

    const { kartlar = [], oduller = [] } = oyun.durum ?? {};
    const acik = kartlar.filter((k) => k.acik).length;
    const bilgi = document.createElement('div');
    bilgi.className = 'oyun-bilgi';
    bilgi.textContent = kartlar.length
      ? `${kartlar.length} kart · ${acik} açık`
      : `${oduller.length} ödül · tahta kurulmadı`;

    const islemler = document.createElement('div');
    islemler.className = 'oyun-islemler';
    const adlandir = document.createElement('button');
    adlandir.type = 'button';
    adlandir.textContent = '✎';
    adlandir.title = 'Yeniden adlandır';
    adlandir.onclick = async (e) => {
      e.stopPropagation();
      const yeni = await adSor('Oyunu yeniden adlandır', oyun.ad);
      if (!yeni) return;
      oyun.ad = yeni;
      kaydet();
      menuCiz();
    };
    const sil = document.createElement('button');
    sil.type = 'button';
    sil.className = 'sil-oyun';
    sil.textContent = '🗑';
    sil.title = 'Oyunu sil';
    sil.onclick = (e) => {
      e.stopPropagation();
      if (!confirm(`"${oyun.ad}" silinsin mi?\nÖdülleri ve tahtası da silinir, geri alınamaz.`)) return;
      kayit.oyunlar = kayit.oyunlar.filter((o) => o !== oyun);
      kaydet();
      menuCiz();
    };
    islemler.append(adlandir, sil);

    const ac = () => { location.hash = `#oyun/${encodeURIComponent(oyun.id)}`; };
    kart.onclick = ac;
    kart.onkeydown = (e) => {
      if (e.target === kart && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        ac();
      }
    };
    kart.append(islemler, mini, ad, bilgi);
    return kart;
  });

  const yeni = document.createElement('button');
  yeni.type = 'button';
  yeni.className = 'oyun-karti yeni';
  yeni.innerHTML = '<span class="arti">+</span><span class="oyun-adi">Yeni oyun</span>';
  yeni.onclick = async () => {
    const ad = await adSor('Yeni oyun', '');
    if (!ad) return;
    const oyun = yeniOyun(ad);
    kayit.oyunlar.push(oyun);
    kaydet();
    location.hash = `#oyun/${encodeURIComponent(oyun.id)}`;
  };

  $('oyun-listesi').replaceChildren(...kutular, yeni);
}

/** Kucuk ad penceresi; iptal edilirse null doner. */
function adSor(baslik, deger) {
  return new Promise((coz) => {
    const pencere = $('ad-penceresi');
    const girdi = $('ad-girdi');
    $('ad-baslik').textContent = baslik;
    girdi.value = deger;
    pencere.hidden = false;
    girdi.focus();
    girdi.select();

    const bitir = (sonuc) => {
      pencere.hidden = true;
      $('ad-formu').onsubmit = null;
      $('ad-iptal').onclick = null;
      $('ad-iptal-x').onclick = null;
      pencere.onclick = null;
      pencere.onkeydown = null;
      coz(sonuc);
    };
    $('ad-formu').onsubmit = (e) => {
      e.preventDefault();
      const ad = girdi.value.trim();
      if (ad) bitir(ad.slice(0, 60));
    };
    $('ad-iptal').onclick = () => bitir(null);
    $('ad-iptal-x').onclick = () => bitir(null);
    pencere.onclick = (e) => { if (e.target === pencere) bitir(null); };
    pencere.onkeydown = (e) => { if (e.key === 'Escape') bitir(null); };
  });
}

$('menuye-don').onclick = () => { if (!mesgul) location.hash = ''; };
addEventListener('hashchange', yonlendir);

// Baska sekmede degisiklik olduysa bu sekmeye donunce guncel hali al.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || yazilacak || yaziliyor) return;
  try {
    const res = await fetch('/api/oyunlar');
    const veri = await res.json();
    if (res.ok && Array.isArray(veri.oyunlar) && veri.surum !== kayit.surum && !yazilacak && !yaziliyor) {
      kayit = veri;
      yenidenCiz();
    }
  } catch { /* sunucu kapaliysa mevcut hal kalir */ }
});

// Sayfa kapanirken bekleyen kayit kaybolmasin.
addEventListener('pagehide', () => {
  if (!yazilacak) return;
  navigator.sendBeacon?.(
    '/api/oyunlar',
    new Blob([JSON.stringify({ surum: kayit.surum, oyunlar: kayit.oyunlar })], { type: 'application/json' }),
  );
});

/* ---------- acilis ---------- */

const TASINDI = `${ESKI_KAYIT}-tasindi`;

/**
 * Tek oyunlu ilk surumde oduller ve tahta yalnizca tarayicida duruyordu.
 * Her tarayici kendi eski kaydini BIR KEZ tasir; acilis sirasindan bagimsiz:
 *   - sunucudaki "Tum Kart Nadirleri" bossa onu doldurur
 *   - ayni veri zaten bir oyunda varsa bir sey yapmaz
 *   - aksi halde hicbir oyunun uzerine yazmadan ayri oyun olarak ekler
 * Eski kayit silinmez; yedek olarak kalir.
 */
function eskiKaydiTasi() {
  if (yerelOku(TASINDI)) return;
  const eski = yerelOku(ESKI_KAYIT);
  const doluMu = kartDurumuMu(eski) && (eski.oduller.length > 0 || eski.kartlar.length > 0);
  if (doluMu) {
    const metin = JSON.stringify(eski);
    const zatenVar = kayit.oyunlar.some((o) => JSON.stringify(o.durum) === metin);
    const bosIlk = kayit.oyunlar.find((o) =>
      o.ad === ILK_OYUN_ADI && kartDurumuMu(o.durum) && !o.durum.oduller.length && !o.durum.kartlar.length);
    if (!zatenVar) {
      if (bosIlk) {
        bosIlk.durum = eski;
      } else {
        const ad = kayit.oyunlar.some((o) => o.ad === ILK_OYUN_ADI) ? `${ILK_OYUN_ADI} (bu tarayıcıdan)` : ILK_OYUN_ADI;
        kayit.oyunlar.unshift(yeniOyun(ad, eski));
      }
      kaydet();
      bildir('Bu tarayıcıdaki ödüller ve tahta oyunlara aktarıldı.');
    }
  }
  try {
    localStorage.setItem(TASINDI, JSON.stringify(new Date().toISOString()));
  } catch { /* isaretlenemezse bir sonraki acilista "zatenVar" kontrolu tekrari onler */ }
}

async function basla() {
  let veri;
  try {
    const res = await fetch('/api/oyunlar');
    veri = await res.json();
    if (!res.ok) throw new Error(veri.error ?? `HTTP ${res.status}`);
  } catch (err) {
    // Kayit okunamadiysa hicbir sey yazma: bos bir liste gercek kaydi ezmesin.
    $('durum-mesaji').textContent = `Oyunlar yüklenemedi (${err.message}). Sunucunun açık olduğundan emin olup sayfayı yenileyin.`;
    return;
  }

  if (veri.oyunlar === null) {
    // Sunucuda hic kayit yok. Bu tarayicida tam yedek varsa onu geri yukle,
    // yoksa bos bir "Tum Kart Nadirleri" ile basla (eski kayit asagida tasinir).
    const yedek = yerelOku(YEDEK);
    const oyunlar = Array.isArray(yedek?.oyunlar) && yedek.oyunlar.length
      ? yedek.oyunlar
      : [yeniOyun(ILK_OYUN_ADI)];
    kayit = { surum: 0, oyunlar };
    kaydet();
  } else {
    kayit = veri;
  }
  eskiKaydiTasi();

  $('durum-mesaji').textContent = '';
  yonlendir();
  // Yazi olcumu Quicksand yuklenmeden yedek fontla yapilmis olabilir; yuklenince tazele.
  document.fonts?.ready.then(() => { if (aktif && !mesgul) ciz(); });
}

basla();
