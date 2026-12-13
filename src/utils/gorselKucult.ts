/**
 * Görseli tarayıcıda küçültür (docs/EBELGE_LOGO_KASE_YOL_HARITASI.md K4): dosya ne kadar büyük olursa olsun
 * en-boy oranı korunarak kutuya sığdırılır; ham dosya sunucuya gitmez.
 * Kenarlardaki boş (saydam ya da beyaza yakın) alan kırpılır ki görsel kutuyu doldursun.
 */

export interface Kutu {
  en: number;
  boy: number;
}

export interface KucultulmusGorsel {
  dataUrl: string;
  mime: "image/png" | "image/jpeg";
  en: number;
  boy: number;
  bayt: number;
}

/** Sunucunun sınırının (200 KB) altında kalmak için hedef */
export const HEDEF_BAYT = 80 * 1024;
const EN_KUCUK_KENAR = 24;
/** Kırpma için ara tuval (bellek sınırı) */
const ARA_AZAMI = 2000;

/** En-boy oranı korunarak kutuya sığan ölçü (büyütülmez; en az 1 px) */
export function kutuyaSigdir(en: number, boy: number, kutuEn: number, kutuBoy: number): Kutu {
  const oran = Math.min(1, kutuEn / en, kutuBoy / boy);
  return { en: Math.max(1, Math.floor(en * oran)), boy: Math.max(1, Math.floor(boy * oran)) };
}

/** Piksel boş mu: saydam ya da beyaza çok yakın */
const bosPiksel = (r: number, g: number, b: number, a: number) => a < 16 || (r > 245 && g > 245 && b > 245);

/** Boş olmayan piksellerin çerçevesi; tamamı boşsa null */
export function doluCerceve(veri: Uint8ClampedArray, en: number, boy: number): { x: number; y: number; en: number; boy: number } | null {
  let x0 = en, y0 = boy, x1 = -1, y1 = -1;
  for (let y = 0; y < boy; y++) {
    const satir = y * en * 4;
    for (let x = 0; x < en; x++) {
      const i = satir + x * 4;
      if (bosPiksel(veri[i], veri[i + 1], veri[i + 2], veri[i + 3])) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, en: x1 - x0 + 1, boy: y1 - y0 + 1 };
}

const tuval = (en: number, boy: number) => {
  const c = document.createElement("canvas");
  c.width = en;
  c.height = boy;
  return c;
};

async function coz(dosya: Blob): Promise<CanvasImageSource & { width: number; height: number }> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(dosya, { imageOrientation: "from-image" } as ImageBitmapOptions);
    } catch {
      /* aşağıdaki yola düş */
    }
  }
  const url = URL.createObjectURL(dosya);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((tamam, hata) => {
      img.onload = () => tamam();
      img.onerror = () => hata(new Error("açılamadı"));
      img.src = url;
    });
    return Object.assign(img, { width: img.naturalWidth, height: img.naturalHeight });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Kaynağı adım adım yarıya indirerek çizer (tek adımda büyük küçültmenin tırtıklı sonucunu önler) */
function ciz(kaynak: CanvasImageSource, sx: number, sy: number, sEn: number, sBoy: number, hedefEn: number, hedefBoy: number, beyazZemin: boolean): HTMLCanvasElement {
  // İlk tuval en çok hedefin 4 katı: çok büyük fotoğrafta (ör. 8000 × 6000) tarayıcının tuval sınırına takılmasın
  const ilk = kutuyaSigdir(sEn, sBoy, hedefEn * 4, hedefBoy * 4);
  let c = tuval(ilk.en, ilk.boy);
  let ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(kaynak, sx, sy, sEn, sBoy, 0, 0, ilk.en, ilk.boy);
  let en = ilk.en, boy = ilk.boy;
  while (en / 2 >= hedefEn && boy / 2 >= hedefBoy) {
    const yeni = tuval(Math.floor(en / 2), Math.floor(boy / 2));
    const yctx = yeni.getContext("2d")!;
    yctx.imageSmoothingEnabled = true;
    yctx.imageSmoothingQuality = "high";
    yctx.drawImage(c, 0, 0, en, boy, 0, 0, yeni.width, yeni.height);
    c = yeni; ctx = yctx; en = yeni.width; boy = yeni.height;
  }
  const son = tuval(hedefEn, hedefBoy);
  const sctx = son.getContext("2d")!;
  if (beyazZemin) {
    sctx.fillStyle = "#ffffff";
    sctx.fillRect(0, 0, hedefEn, hedefBoy);
  }
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(c, 0, 0, en, boy, 0, 0, hedefEn, hedefBoy);
  return son;
}

const baytSayisi = (dataUrl: string) => {
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  return Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
};

/**
 * Dosyayı kutuya sığdırır: önce kenar boşluğu kırpılır, sonra küçültülür. PNG denenir (saydamlık korunur);
 * hedefi aşarsa beyaz zeminli JPG, o da aşarsa ölçü %15 küçültülerek yeniden denenir.
 * Açılamayan dosyada anlaşılır hata fırlatır.
 */
export async function gorselKucult(dosya: Blob, kutu: Kutu, hedefBayt = HEDEF_BAYT): Promise<KucultulmusGorsel> {
  let kaynak: CanvasImageSource & { width: number; height: number };
  try {
    kaynak = await coz(dosya);
  } catch {
    throw new Error("Bu dosya görsel olarak açılamadı. PNG, JPG, WEBP, GIF ya da BMP seçin.");
  }
  const dEn = kaynak.width, dBoy = kaynak.height;
  if (!(dEn > 0 && dBoy > 0)) throw new Error("Görselin ölçüsü okunamadı.");

  // Kırpma için ara tuvalde boş kenarları bul
  const ara = kutuyaSigdir(dEn, dBoy, ARA_AZAMI, ARA_AZAMI);
  const araTuval = tuval(ara.en, ara.boy);
  const actx = araTuval.getContext("2d", { willReadFrequently: true })!;
  actx.drawImage(kaynak, 0, 0, ara.en, ara.boy);
  const cerceve = doluCerceve(actx.getImageData(0, 0, ara.en, ara.boy).data, ara.en, ara.boy);
  // Tamamı beyaz ya da saydam görsel beyaz faturada görünmez: boş resim kaydedilmez
  if (!cerceve) throw new Error("Görsel boş görünüyor (tamamı beyaz ya da saydam); faturada görünmez. Koyu renkli bir sürümünü seçin.");
  // Ara tuvaldeki çerçeveyi asıl görsele taşı (bir piksel pay bırak)
  const olcek = dEn / ara.en;
  const kirp = {
    x: Math.max(0, Math.floor((cerceve.x - 1) * olcek)),
    y: Math.max(0, Math.floor((cerceve.y - 1) * olcek)),
    en: 0,
    boy: 0,
  };
  kirp.en = Math.min(dEn - kirp.x, Math.ceil((cerceve.en + 2) * olcek));
  kirp.boy = Math.min(dBoy - kirp.y, Math.ceil((cerceve.boy + 2) * olcek));

  let hedef = kutuyaSigdir(kirp.en, kirp.boy, kutu.en, kutu.boy);
  for (let deneme = 0; deneme < 12; deneme++) {
    const png = ciz(kaynak, kirp.x, kirp.y, kirp.en, kirp.boy, hedef.en, hedef.boy, false).toDataURL("image/png");
    if (baytSayisi(png) <= hedefBayt) return { dataUrl: png, mime: "image/png", en: hedef.en, boy: hedef.boy, bayt: baytSayisi(png) };
    const jpg = ciz(kaynak, kirp.x, kirp.y, kirp.en, kirp.boy, hedef.en, hedef.boy, true).toDataURL("image/jpeg", 0.9);
    if (baytSayisi(jpg) <= hedefBayt) return { dataUrl: jpg, mime: "image/jpeg", en: hedef.en, boy: hedef.boy, bayt: baytSayisi(jpg) };
    if (Math.min(hedef.en, hedef.boy) <= EN_KUCUK_KENAR) break;
    hedef = { en: Math.max(1, Math.floor(hedef.en * 0.85)), boy: Math.max(1, Math.floor(hedef.boy * 0.85)) };
  }
  throw new Error("Görsel yeterince küçültülemedi; daha sade bir görsel deneyin.");
}
