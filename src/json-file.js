import { writeFile, rename } from 'node:fs/promises';

/**
 * JSON dosyasini guvenle yazar.
 *
 * Iki koruma var:
 *
 * 1. Once gecici dosyaya yazip tasiyoruz - yazma sirasinda cokme olursa
 *    mevcut kayit yarim kalmasin.
 * 2. Ayni dosyaya giden yazmalar siraya diziliyor. Ust uste gelen yazmalar
 *    (ayni cekiliste birden fazla kazanan, arka arkaya cekilis) ayni gecici
 *    dosyayi paylastigi icin birbirinin uzerine yazip "ENOENT: rename"
 *    hatasi veriyor, kotu durumda da yarim JSON tasiniyordu.
 */
const kuyruk = new Map();

export function writeJsonAtomic(file, data) {
  const onceki = kuyruk.get(file) ?? Promise.resolve();

  const simdi = onceki.then(async () => {
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(data, null, 2));
    await rename(tmp, file);
  });

  // Kuyruk hata yuzunden kirilmasin: sonraki yazma yine calissin.
  kuyruk.set(file, simdi.catch(() => {}));
  return simdi;
}
