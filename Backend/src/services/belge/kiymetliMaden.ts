import sql from "mssql";
import { getDbPool } from "../../config/mssql.config.js";
import type { DbContext } from "../../models/belgeSql.repository.js";

/**
 * GİB e-Döviz ve Kıymetli Maden Alım Satım Belgesi standart XML birim kodları
 * (kıymetli maden geçiş ayarları dokümanı).
 */
export const KIYMETLI_MADEN_XML_KODLARI = [
  { kod: "XAU_22C", ad: "22 Ayar Çeyrek Altın" },
  { kod: "XAU_22Y", ad: "22 Ayar Yarım Altın" },
  { kod: "XAU_22T", ad: "22 Ayar Tam Altın" },
  { kod: "XAU_22I", ad: "22 Ayar İki Buçukluk Altın" },
  { kod: "XAU_22B", ad: "22 Ayar Beşlik Altın" },
  { kod: "XAU_24G", ad: "24 Ayar Gram Altın" },
  { kod: "XAU_24G_1000", ad: "Külçe Altın (24 Ayar 1000 Milyem)" },
] as const;

const STANDART_SET = new Set<string>(KIYMETLI_MADEN_XML_KODLARI.map((k) => k.kod));

/** Verilen kod GİB kıymetli maden XML birim kodu mu? (XAU_22C..XAU_24G_1000 veya XAU_/XAG_/XPT_/XPD_) */
export function isKiymetliMadenXmlKodu(kod?: string | null): boolean {
  const k = String(kod || "").trim().toUpperCase();
  if (!k) return false;
  if (STANDART_SET.has(k)) return true;
  return /^(XAU|XAG|XPT|XPD)(_|$)/.test(k);
}

/** Verilen kod GİB v1.3 şematronunun kabul ettiği yedi kıymetli maden kodundan biri mi (preciousMetalCodes)? */
export const isGibKiymetliMadenKodu = (kod?: string | null): boolean => STANDART_SET.has(String(kod || "").trim().toUpperCase());

/**
 * Döviz bürosu programlarındaki gram altının eski kodları: para kodu AUX ("ALTIN GR"), XML kodu GLD (30.11.2026 öncesi
 * e-Döviz 1.0 belgeleri bu kodla gitti; yerel veri kopyalarında TODVZ_PARA.XML_PARA_KODU hep GLD). GİB v1.3 bu kodları
 * tanımıyor; gram altın "24 ayar gram altın" = XAU_24G (Teknik Kılavuz 1.3 §3.18).
 */
const GRAM_ALTIN_ESKI_KODLARI = new Set(["AUX", "GLD"]);

/**
 * Fişin para tanımından GİB kıymetli maden kodu: Para Tanımları › XML kodu GİB'in yedi kodundan biriyse o (çeyrek, külçe vb.
 * firma kendisi seçer); değilse gram altının eski kodları (AUX / GLD) XAU_24G; kıymetli maden değilse boş.
 */
export function gibKiymetliMadenKodu(xmlParaKodu?: string | null, paraKodu?: string | null): string {
  const xml = String(xmlParaKodu || "").trim().toUpperCase();
  const kod = String(paraKodu || "").trim().toUpperCase();
  if (isGibKiymetliMadenKodu(xml)) return xml;
  if (isGibKiymetliMadenKodu(kod)) return kod;
  if (GRAM_ALTIN_ESKI_KODLARI.has(xml) || GRAM_ALTIN_ESKI_KODLARI.has(kod)) return "XAU_24G";
  return "";
}

/** Belge numarası #3 kıymetli maden serisi mi? (KAB... / KSB...) */
export function isKiymetliMadenBelgeNo(belgeNo?: string | null): boolean {
  const b = String(belgeNo || "").trim().toUpperCase();
  return /^K[AS]B\d/.test(b);
}

/** Kıymetli maden işlemi mi? */
export function isKiymetliMadenIslem(opts: {
  xmlParaKodu?: string | null;
  paraKodu?: string | null;
  belgeNo?: string | null;
  profileId?: string | null;
  dizayn?: number | null;
}): boolean {
  if (String(opts.profileId || "").trim().toUpperCase() === "EKIYMETLIMADENBELGE") return true;
  if (isKiymetliMadenXmlKodu(opts.xmlParaKodu)) return true;
  if (isKiymetliMadenXmlKodu(opts.paraKodu)) return true;
  if (isKiymetliMadenBelgeNo(opts.belgeNo)) return true;
  if (Number(opts.dizayn) === 2) return true; // #3 dizayn tipi (0-based 2)
  return false;
}

export interface ParaXmlBilgi {
  paraId: number;
  kod: string;
  ad: string;
  xmlParaKodu: string;
}

/**
 * TODVZ_PARA tablosundan verilen para kodları / ID'leri için XML_PARA_KODU ve AD haritası döndürür.
 * Hata durumunda boş harita döner, yazdırmayı asla durdurmaz.
 */
export async function paraXmlBilgisiHaritasi(
  kodlar: string[],
  ctx?: DbContext
): Promise<Map<string, ParaXmlBilgi>> {
  const map = new Map<string, ParaXmlBilgi>();
  const uniq = [...new Set(kodlar.map((k) => String(k || "").trim().toUpperCase()).filter(Boolean))];
  if (uniq.length === 0) return map;

  try {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    const req = pool.request();
    const placeholders = uniq.map((k, i) => {
      req.input(`k${i}`, sql.VarChar(40), k);
      return `@k${i}`;
    });
    const res = await req.query(`
      SELECT PARA_ID, RTRIM(KOD) AS KOD, RTRIM(AD) AS AD, RTRIM(ISNULL(XML_PARA_KODU, '')) AS XML_PARA_KODU
      FROM dbo.TODVZ_PARA
      WHERE UPPER(RTRIM(KOD)) IN (${placeholders.join(",")})
         OR UPPER(RTRIM(ISNULL(XML_PARA_KODU, ''))) IN (${placeholders.join(",")})
    `);
    for (const r of res.recordset || []) {
      const info: ParaXmlBilgi = {
        paraId: Number(r.PARA_ID) || 0,
        kod: String(r.KOD || "").trim(),
        ad: String(r.AD || "").trim(),
        xmlParaKodu: String(r.XML_PARA_KODU || "").trim().toUpperCase(),
      };
      if (info.kod) map.set(info.kod.toUpperCase(), info);
      if (info.xmlParaKodu) map.set(info.xmlParaKodu, info);
    }
  } catch {
    // DB hatası fiş çıktısını durdurmaz
  }
  return map;
}
