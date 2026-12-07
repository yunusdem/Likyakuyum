/**
 * Ürün görseli kırpma hesabı (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ1, S22–S23). Saf: DOM yok, tarayıcıda ve testte aynı.
 *
 * Çerçeve 4:3'tür; birimler çerçeve genişliğine göredir (genişlik 1, yükseklik 0,75). Görsel (döndürülmüş hâliyle g × y piksel)
 * çerçevenin altında `olcek` (çerçeve birimi / görsel pikseli) ile büyütülür, sol üst köşesi (x, y) noktasındadır.
 *  - Başlangıç "doldur": çerçeve boşluksuz dolar, görsel ortalanır.
 *  - En küçük ölçek "sığdır": görselin tamamı çerçevede, kalan kenarlar beyaz.
 *  - En büyük ölçek doldurmanın AZAMI_KAT katı.
 *  - Görsel çerçeveden büyükse çerçeveyi hep kaplar (boşluk açılmaz), küçükse çerçevenin içinde kalır.
 */
export const CERCEVE_G = 1;
export const CERCEVE_Y = 3 / 4;
/** Kaydedilen görsel: 4:3, QR menü kartı ve masa düğmesiyle aynı oran */
export const CIKTI_G = 1000;
export const CIKTI_Y = 750;
export const CIKTI_KALITE = 0.85;
/** En büyük yakınlaştırma: doldurma ölçeğinin katı */
export const AZAMI_KAT = 8;
/** Seçilebilecek en büyük dosya (çıktı küçüktür; telefon fotoğrafı 5–15 MB olabilir) */
export const KAYNAK_AZAMI_BAYT = 25 * 1024 * 1024;

export type Donme = 0 | 90 | 180 | 270;
export interface KirpDurumu {
  /** Çerçeve birimi / görsel pikseli */
  olcek: number;
  /** Görselin sol üst köşesi (çerçeve birimi; çerçevenin sol üstü 0, 0) */
  x: number;
  y: number;
}
export interface Boyut { g: number; y: number }

const sinir = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Döndürülmüş görselin boyutu (90 / 270'te en ve boy yer değiştirir) */
export const donmusBoyut = (g: number, y: number, d: Donme): Boyut => (d % 180 === 0 ? { g, y } : { g: y, y: g });
export const doldurOlcegi = (b: Boyut) => Math.max(CERCEVE_G / b.g, CERCEVE_Y / b.y);
export const sigdirOlcegi = (b: Boyut) => Math.min(CERCEVE_G / b.g, CERCEVE_Y / b.y);
export const olcekSiniri = (b: Boyut) => ({ enAz: sigdirOlcegi(b), enCok: doldurOlcegi(b) * AZAMI_KAT });

/** Bir eksende konum: görsel çerçeveden büyükse çerçeveyi kaplar, küçükse çerçevenin içinde kalır */
const eksen = (konum: number, boy: number, cerceve: number) => (boy >= cerceve ? sinir(konum, cerceve - boy, 0) : sinir(konum, 0, cerceve - boy));

export const sinirla = (d: KirpDurumu, b: Boyut): KirpDurumu => {
  const { enAz, enCok } = olcekSiniri(b);
  const olcek = sinir(d.olcek, enAz, enCok);
  return { olcek, x: eksen(d.x, b.g * olcek, CERCEVE_G), y: eksen(d.y, b.y * olcek, CERCEVE_Y) };
};

/** Verilen ölçekte görseli çerçevede ortalar */
export const ortala = (olcek: number, b: Boyut): KirpDurumu => sinirla({ olcek, x: (CERCEVE_G - b.g * olcek) / 2, y: (CERCEVE_Y - b.y * olcek) / 2 }, b);
export const doldur = (b: Boyut) => ortala(doldurOlcegi(b), b);
export const sigdir = (b: Boyut) => ortala(sigdirOlcegi(b), b);

/** Sürükleme (çerçeve birimi) */
export const kaydir = (d: KirpDurumu, dx: number, dy: number, b: Boyut): KirpDurumu => sinirla({ ...d, x: d.x + dx, y: d.y + dy }, b);

/** Yakınlaştırma: (px, py) noktasının (çerçeve birimi; parmak / imleç) altındaki görsel noktası yerinde kalır */
export const noktadaYakinlastir = (d: KirpDurumu, yeniOlcek: number, px: number, py: number, b: Boyut): KirpDurumu => {
  const { enAz, enCok } = olcekSiniri(b);
  const s = sinir(yeniOlcek, enAz, enCok);
  const ix = (px - d.x) / d.olcek;
  const iy = (py - d.y) / d.olcek;
  return sinirla({ olcek: s, x: px - ix * s, y: py - iy * s }, b);
};
/** Çerçevenin ortasında yakınlaştırma (düğme, kaydırıcı, klavye) */
export const ortadanYakinlastir = (d: KirpDurumu, yeniOlcek: number, b: Boyut) => noktadaYakinlastir(d, yeniOlcek, CERCEVE_G / 2, CERCEVE_Y / 2, b);

/**
 * İki parmak: önceki ve şimdiki parmak çifti (çerçeve birimi). Ölçek parmak arası uzaklık oranıyla değişir; parmakların ortasındaki görsel
 * noktası ortayla birlikte kayar.
 */
export const ikiParmak = (d: KirpDurumu, once: [number, number, number, number], simdi: [number, number, number, number], b: Boyut): KirpDurumu => {
  const uz = (p: [number, number, number, number]) => Math.hypot(p[2] - p[0], p[3] - p[1]);
  const u0 = uz(once);
  const oran = u0 > 1e-6 ? uz(simdi) / u0 : 1;
  const m0x = (once[0] + once[2]) / 2, m0y = (once[1] + once[3]) / 2;
  const m1x = (simdi[0] + simdi[2]) / 2, m1y = (simdi[1] + simdi[3]) / 2;
  const z = noktadaYakinlastir(d, d.olcek * oran, m0x, m0y, b);
  return kaydir(z, m1x - m0x, m1y - m0y, b);
};

/**
 * 90° saat yönünde döndürme: çerçevenin ortasındaki görsel noktası ortada kalır, yakınlık (doldurma ölçeğine oran) korunur.
 * b: şimdiki (döndürülmüş) boyut. Dönen: yeni açı, yeni boyut, yeni durum.
 */
export const dondur = (d: KirpDurumu, b: Boyut, donme: Donme): { donme: Donme; boyut: Boyut; durum: KirpDurumu } => {
  const yeni = ((donme + 90) % 360) as Donme;
  const nb: Boyut = { g: b.y, y: b.g };
  const cx = (CERCEVE_G / 2 - d.x) / d.olcek;
  const cy = (CERCEVE_Y / 2 - d.y) / d.olcek;
  // Saat yönünde 90°: g × y görseldeki (cx, cy) noktası y × g görselde (y − cy, cx) olur
  const nx = b.y - cy;
  const ny = cx;
  const s = (d.olcek / doldurOlcegi(b)) * doldurOlcegi(nb);
  const { enAz, enCok } = olcekSiniri(nb);
  const olcek = sinir(s, enAz, enCok);
  return { donme: yeni, boyut: nb, durum: sinirla({ olcek, x: CERCEVE_G / 2 - nx * olcek, y: CERCEVE_Y / 2 - ny * olcek }, nb) };
};

/** Kaydırıcı: ölçek ↔ 0–1000 (logaritmik; yakınlaştırma her yerde aynı hızda hissedilsin) */
export const KAYDIRICI_AZAMI = 1000;
export const kaydiriciDegeri = (olcek: number, b: Boyut) => {
  const { enAz, enCok } = olcekSiniri(b);
  if (enCok <= enAz) return 0;
  return Math.round((Math.log(sinir(olcek, enAz, enCok) / enAz) / Math.log(enCok / enAz)) * KAYDIRICI_AZAMI);
};
export const kaydiricidanOlcek = (deger: number, b: Boyut) => {
  const { enAz, enCok } = olcekSiniri(b);
  return enAz * Math.pow(enCok / enAz, sinir(deger, 0, KAYDIRICI_AZAMI) / KAYDIRICI_AZAMI);
};
/** Tekerlek: aşağı = uzaklaş, yukarı = yaklaş; satır / sayfa birimli tekerlek piksele çevrilir */
export const tekerlekCarpani = (deltaY: number, deltaMode = 0) => Math.exp(-(deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY) * 0.0015);

/**
 * Çıktı tuvaline çizim: döndürülmüş görselin çıktıdaki dikdörtgeni (piksel). Tuval çerçevenin kendisidir; dışarı taşan kısım kesilir,
 * görselin örtmediği yer beyaz kalır.
 */
export const cizimDikdortgeni = (d: KirpDurumu, b: Boyut, cikG = CIKTI_G) => {
  const k = cikG / CERCEVE_G;
  return { dx: d.x * k, dy: d.y * k, dw: b.g * d.olcek * k, dh: b.y * d.olcek * k };
};

/** Çerçevedeki görsel alanının kaynak görseldeki (döndürülmüş) karşılığı: seçilen bölge (test ve bilgi için) */
export const secilenBolge = (d: KirpDurumu, b: Boyut) => {
  const x0 = Math.max(0, -d.x / d.olcek), y0 = Math.max(0, -d.y / d.olcek);
  const x1 = Math.min(b.g, (CERCEVE_G - d.x) / d.olcek), y1 = Math.min(b.y, (CERCEVE_Y - d.y) / d.olcek);
  return { sol: x0, ust: y0, gen: Math.max(0, x1 - x0), yuk: Math.max(0, y1 - y0) };
};

/** Dosya denetimi (seçilince): yalnız tarayıcının açabildiği resim türleri, en çok KAYNAK_AZAMI_BAYT */
export const kaynakDosyaHatasi = (tur: string, bayt: number): string | null => {
  if (!/^image\/(png|jpe?g|webp|gif|bmp)$/i.test(String(tur || ""))) return "Yalnız resim dosyası seçilebilir (JPEG, PNG, WEBP).";
  if (bayt > KAYNAK_AZAMI_BAYT) return `Resim ${Math.round(KAYNAK_AZAMI_BAYT / 1024 / 1024)} MB'tan büyük olamaz.`;
  return null;
};
