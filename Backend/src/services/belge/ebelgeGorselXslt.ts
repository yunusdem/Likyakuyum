import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* ==========================================================================
   e-Belge görünüm şablonuna (XSLT) logo, imza ve kaşe gömme — docs/EBELGE_LOGO_KASE_YOL_HARITASI.md (K2, K6, K9).
   Saf modül: veritabanına gitmez. Görsel şablonun içine data: adresiyle, ölçüsü şablondaki kutuya sığacak biçimde
   (en-boy oranı korunarak) gömülür. GİB şablon kopyaları diskte değişmez; yer kodla bulunur. Yer bulunamazsa
   görsel konmaz, şablon aynen döner (belge yine gider).
   ========================================================================== */

export type EbelgeGorselMime = "image/png" | "image/jpeg";

export interface EbelgeGorsel {
  mime: EbelgeGorselMime;
  /** Görselin baytları, base64 (data: öneki olmadan) */
  base64: string;
  /** Doğal ölçü (piksel) */
  en: number;
  boy: number;
}

export interface EbelgeGorselleri {
  logo?: EbelgeGorsel;
  imza?: EbelgeGorsel;
  kase?: EbelgeGorsel;
}

/** Şablon türleri: kendi kuyum şablonumuz, GİB genel e-Fatura, GİB e-Döviz alım/satım, GİB e-Gider Pusulası */
export type EbelgeXsltTuru = "KUYUM" | "GENEL" | "EDOVIZ" | "GIDER";

/** Kutular (piksel): logo sol sütunun üstünde; imza + kaşe orta sütunda (GİB logosu ve belge adının altında) */
export const EBELGE_GORSEL_KUTULARI: Record<EbelgeXsltTuru, { logo: { en: number; boy: number }; orta: { en: number; boy: number } }> = {
  // kuyumFatura.xslt: sol sütun 400 px, orta sütun 200 px
  KUYUM: { logo: { en: 300, boy: 120 }, orta: { en: 196, boy: 90 } },
  // general.xslt / giderPusulasi.xslt: sayfa 800 px, sol %40 (320), orta %20 (160)
  GENEL: { logo: { en: 300, boy: 120 }, orta: { en: 156, boy: 90 } },
  GIDER: { logo: { en: 300, boy: 110 }, orta: { en: 156, boy: 90 } },
  // alim/satim.xslt: sayfa 700 px, sol %40 (280), orta %20 (140)
  EDOVIZ: { logo: { en: 270, boy: 110 }, orta: { en: 136, boy: 80 } },
};

export const KUYUM_LOGO_ISARETI = "<!--LKY_EBELGE_LOGO-->";
export const KUYUM_IMZA_KASE_ISARETI = "<!--LKY_EBELGE_IMZA_KASE-->";
/** Kuyum şablonunda logo yokken satıcı bloğunu GİB logosu hizasına indiren boşluk; logo konunca kalkar */
const KUYUM_LOGO_BOSLUGU = '<div style="height: 50px;"/>';

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** Şablona gömülecek tek görselin üst sınırı (base64 uzunluğu ≈ 200 KB bayt) */
const AZAMI_BASE64 = 280_000;

/** PNG / JPEG başlığından doğal ölçü; okunamazsa null */
export function gorselOlcu(veri: Buffer): { mime: EbelgeGorselMime; en: number; boy: number } | null {
  if (veri.length > 24 && veri.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    if (veri.subarray(12, 16).toString("latin1") !== "IHDR") return null;
    const en = veri.readUInt32BE(16), boy = veri.readUInt32BE(20);
    return en > 0 && boy > 0 ? { mime: "image/png", en, boy } : null;
  }
  if (veri.length > 4 && veri[0] === 0xff && veri[1] === 0xd8) {
    let i = 2;
    while (i + 3 < veri.length) {
      if (veri[i] !== 0xff) return null;
      const m = veri[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (m === 0xd9 || m === 0xda) return null;
      const uzunluk = veri.readUInt16BE(i + 2);
      if (uzunluk < 2) return null;
      const sof = m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
      if (sof) {
        if (i + 9 > veri.length) return null;
        const boy = veri.readUInt16BE(i + 5), en = veri.readUInt16BE(i + 7);
        return en > 0 && boy > 0 ? { mime: "image/jpeg", en, boy } : null;
      }
      i += 2 + uzunluk;
    }
  }
  return null;
}

/** Baytlardan gömülmeye hazır görsel (tür ve ölçü baytlardan okunur); okunamazsa null */
export function gorselHazirla(veri: Buffer | null | undefined): EbelgeGorsel | null {
  if (!veri?.length) return null;
  const olcu = gorselOlcu(veri);
  if (!olcu) return null;
  return { mime: olcu.mime, base64: veri.toString("base64"), en: olcu.en, boy: olcu.boy };
}

/** Görsel şablona girmeye uygun mu (K9): tür, base64, ölçü yeniden denetlenir */
export function gorselGecerli(g: EbelgeGorsel | null | undefined): g is EbelgeGorsel {
  return !!g
    && (g.mime === "image/png" || g.mime === "image/jpeg")
    && typeof g.base64 === "string" && g.base64.length > 0 && g.base64.length <= AZAMI_BASE64 && BASE64.test(g.base64)
    && Number.isFinite(g.en) && Number.isFinite(g.boy) && g.en > 0 && g.boy > 0;
}

export function gorselVarMi(g: EbelgeGorselleri | null | undefined): boolean {
  return !!g && (gorselGecerli(g.logo) || gorselGecerli(g.imza) || gorselGecerli(g.kase));
}

/** En-boy oranı korunarak kutuya sığan ölçü (büyütülmez; en az 1 px) */
export function kutuyaSigdir(en: number, boy: number, kutuEn: number, kutuBoy: number): { en: number; boy: number } {
  const oran = Math.min(1, kutuEn / en, kutuBoy / boy);
  return { en: Math.max(1, Math.floor(en * oran)), boy: Math.max(1, Math.floor(boy * oran)) };
}

const imgHtml = (g: EbelgeGorsel, alt: string, kutuEn: number, kutuBoy: number): string => {
  const o = kutuyaSigdir(g.en, g.boy, kutuEn, kutuBoy);
  return `<img alt="${alt}" width="${o.en}" height="${o.boy}" style="width:${o.en}px;height:${o.boy}px;max-width:100%;border:0;" src="data:${g.mime};base64,${g.base64}"/>`;
};

/** Sol sütunun üstüne konan logo bloğu */
export function logoHtml(g: EbelgeGorsel, tur: EbelgeXsltTuru): string {
  const k = EBELGE_GORSEL_KUTULARI[tur].logo;
  return `<div style="margin:0 0 4px 0;text-align:left;line-height:0;">${imgHtml(g, "Logo", k.en, k.boy)}</div>`;
}

/** Orta sütunda (GİB logosu ve belge adının altında) imza solda, kaşe sağda; yalnız biri varsa sütunun tamamını kullanır */
export function imzaKaseHtml(imza: EbelgeGorsel | null, kase: EbelgeGorsel | null, tur: EbelgeXsltTuru): string {
  const k = EBELGE_GORSEL_KUTULARI[tur].orta;
  const ikisi = !!(imza && kase);
  const hucreEn = ikisi ? Math.floor((k.en - 6) / 2) : k.en;
  const hucre = (g: EbelgeGorsel, alt: string, hiza: "left" | "right") =>
    `<td style="width:${ikisi ? "50%" : "100%"};text-align:${hiza};vertical-align:top;padding:0;line-height:0;">${imgHtml(g, alt, hucreEn, k.boy)}</td>`;
  const hucreler = (imza ? hucre(imza, "İmza", "left") : "") + (kase ? hucre(kase, "Kaşe", "right") : "");
  return `<table border="0" cellspacing="0" cellpadding="0" style="width:100%;table-layout:fixed;border-collapse:collapse;margin:4px 0 0 0;"><tr>${hucreler}</tr></table>`;
}

/** GİB şablonlarında logo yeri: başlık satırının sol sütunu (`<tr valign="top">` + `<td width="40%" …>`) */
const GIB_LOGO_YERI = /<tr valign="top">\s*<td width="40%"[^>]*>/;
/** GİB şablonlarında imza / kaşe yeri: orta sütunun (`<td width="20%" align="center" …>`) ilk `</h1>`'inden sonrası */
const GIB_ORTA_SUTUN = /<td width="20%" align="center"[^>]*>/;

/** Şablondaki yerler (test ve teşhis için): bulunamayan yer -1 */
export function gorselYerleri(xslt: string, tur: EbelgeXsltTuru): { logo: number; imzaKase: number } {
  if (tur === "KUYUM") return { logo: xslt.indexOf(KUYUM_LOGO_ISARETI), imzaKase: xslt.indexOf(KUYUM_IMZA_KASE_ISARETI) };
  const l = GIB_LOGO_YERI.exec(xslt);
  const logo = l ? l.index + l[0].length : -1;
  const o = GIB_ORTA_SUTUN.exec(xslt);
  let imzaKase = -1;
  if (o) {
    const h = xslt.indexOf("</h1>", o.index + o[0].length);
    // h1 orta sütunun içinde olmalı: aradan bir </td> geçmemiş olsun
    const td = xslt.indexOf("</td>", o.index + o[0].length);
    if (h >= 0 && (td < 0 || h < td)) imzaKase = h + "</h1>".length;
  }
  return { logo, imzaKase };
}

/**
 * Şablona firmanın görsellerini gömer. Geçersiz görsel ve bulunamayan yer atlanır; hiçbir şey konmazsa şablon aynen döner.
 * Kuyum şablonunda işaretler görsel yokken de kalır (yorum satırı, çıktıya yansımaz).
 */
export function xsltGorselEkle(xslt: string, tur: EbelgeXsltTuru, gorseller: EbelgeGorselleri | null | undefined): string {
  if (!gorseller) return xslt;
  const logo = gorselGecerli(gorseller.logo) ? gorseller.logo : null;
  const imza = gorselGecerli(gorseller.imza) ? gorseller.imza : null;
  const kase = gorselGecerli(gorseller.kase) ? gorseller.kase : null;
  if (!logo && !imza && !kase) return xslt;
  const yer = gorselYerleri(xslt, tur);
  const ekler: { konum: number; metin: string; sil?: number }[] = [];
  if (logo && yer.logo >= 0) {
    const konum = yer.logo + (tur === "KUYUM" ? KUYUM_LOGO_ISARETI.length : 0);
    const sil = tur === "KUYUM" && xslt.startsWith(KUYUM_LOGO_BOSLUGU, konum) ? KUYUM_LOGO_BOSLUGU.length : 0;
    ekler.push({ konum, metin: logoHtml(logo, tur), sil });
  }
  if ((imza || kase) && yer.imzaKase >= 0) {
    ekler.push({ konum: yer.imzaKase + (tur === "KUYUM" ? KUYUM_IMZA_KASE_ISARETI.length : 0), metin: imzaKaseHtml(imza, kase, tur) });
  }
  // Sondan başa ekle: önceki konumlar kaymasın
  let sonuc = xslt;
  for (const e of ekler.sort((a, b) => b.konum - a.konum)) sonuc = sonuc.slice(0, e.konum) + e.metin + sonuc.slice(e.konum + (e.sil ?? 0));
  return sonuc;
}

/**
 * GİB genel e-Fatura şablonu (general.xslt) XSLT 2.0 işlevi `exists()` kullanıyor (ihraç kayıtlı karşı belge satırı).
 * XSLT 1.0 motorları (.NET XslCompiledTransform) şablonu hiç çalıştıramıyor; XPath 1.0'da aynı anlamı `boolean()`
 * verir (düğüm kümesi boş değilse doğru). GİB dosyası diskte değişmez, gönderilen kopya uyarlanır.
 */
export function genelXsltUyarla(metin: string): string {
  return metin.replace(/\bexists\(/g, "boolean(");
}

/* ---------- Şablon dosyaları (Backend/belge/xslt; src ve dist aynı derinlikte) ---------- */

const XSLT_KLASORU = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../belge/xslt");
const metinOnbellegi = new Map<string, string>();

/** Şablon dosyasının metni (önbellekli); bulunamazsa boş metin */
export function xsltMetni(dosya: string): string {
  const hazir = metinOnbellegi.get(dosya);
  if (hazir !== undefined) return hazir;
  let metin = "";
  try {
    metin = fs.readFileSync(path.join(XSLT_KLASORU, dosya), "utf8");
  } catch {
    metin = "";
  }
  if (metin) metinOnbellegi.set(dosya, metin);
  return metin;
}
