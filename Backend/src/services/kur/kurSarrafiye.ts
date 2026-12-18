import type { KaynakAnlik } from "../../piyasa/tipler.js";
import type { HamKur } from "./kurKomisyon.js";

/**
 * HAS vermeyen kaynakta (bugün Didim Merkez Döviz) sitenin sarrafiye ve gram altın fiyatını listedeki karta doğrudan yazma
 * (docs/KUR_KAYNAGI_YOL_HARITASI.md, K21–K23). Saf; veritabanı ve ağ yok.
 *
 * HAS veren sitelerde (Kapalıçarşı, Özbağ …) bu kullanılmaz: altınlar bugünkü gibi F12 ile HAS'tan hesaplanır.
 */

export type AltinTuru = "CEYREK" | "YARIM" | "TAM" | "ATA" | "GREMSE" | "ATA5" | "GRAM";

/** Kart eski ziynet: sitede yalnız yeni fiyat var, karta dokunulmaz, listede "kaynakta yok" yazar (K21) */
export const ESKI_ZIYNET = "ESKI" as const;

/** Sitenin ortak kodu → tür. Yalnız "yeni" ziynet (Didim'in tek fiyatı yeni sayılır) ve 24 ayar gram */
const ORTAK_TUR: Record<string, AltinTuru> = {
  CEYREK_YENI: "CEYREK",
  YARIM_YENI: "YARIM",
  TAM_YENI: "TAM",
  ATA_YENI: "ATA",
  GREMSE_YENI: "GREMSE",
  ATA5_YENI: "ATA5",
  GRAM: "GRAM",
};

const ASCII: Record<string, string> = { Ç: "C", Ğ: "G", İ: "I", I: "I", Ö: "O", Ş: "S", Ü: "U", Â: "A", Î: "I", Û: "U" };

/** Kod + ad → büyük harf, Türkçe harfler ASCII, noktalama boşluk (2.5 / 2,5 korunur): " CEY CEYREK ALTIN " */
const metin = (kod: string, ad: string): string => {
  const b = `${kod || ""} ${ad || ""}`.toLocaleUpperCase("tr-TR").replace(/[ÇĞİIÖŞÜÂÎÛ]/g, (h) => ASCII[h] ?? h);
  return ` ${b.replace(/(\d)[.,](\d)/g, "$1.$2").replace(/[^A-Z0-9.]+|\.(?!\d)|(?<!\d)\./g, " ").replace(/\s+/g, " ").trim()} `;
};

/** Başka sikkeler — çeyrek / ata kelimesi geçse de eşlenmez */
const BASKA_SIKKE = /RESAT|HAMIT|AZIZ|MECIDIYE/;
/** Gram dışındaki ayarlar */
const BASKA_AYAR = / (22|18|14|8|916|750|585|333)( |K )|AYAR(22|18|14|8) /;

/**
 * Listedeki kartın türü (ad + koddan). Sıra F12'deki gibi: Ata Beşli, Gremse, Ata, Çeyrek, Yarım, Tam; en sonda Gram.
 * Döviz (0) ve gümüş (2) kartları hiç eşlenmez. Eşlenemeyen kart null.
 */
export const kartAltinTuru = (kod: string, ad: string, urunTipi: number | null): AltinTuru | typeof ESKI_ZIYNET | null => {
  if (urunTipi !== null && urunTipi !== 1 && urunTipi !== 3) return null;
  const t = metin(kod, ad);
  const var_ = (re: RegExp) => re.test(t);
  if (var_(BASKA_SIKKE) || var_(/GUMUS|SILVER/)) return null;

  const gram = var_(/GRAM/);
  const ata = var_(/ ATA |CUMHURIYET| CUM /);
  const ceyrek = var_(/CEYREK| CEY /);
  const yarim = var_(/YARIM| YAR /);
  let tur: AltinTuru | null = null;
  if (var_(/BESLI| 5 ?LI | ATA ?5 | AA5 /)) tur = "ATA5";
  else if (var_(/GREMSE| GRS /)) tur = "GREMSE";
  else if (var_(/IKIBUCUK| 2\.5 /)) {
    // Ziynet ikibuçuk (Yeni 2.5) = Gremse; Ata ikibuçuk sitede yok, 2,5 gram altın ziynet değil
    if (ata || gram) return null;
    tur = "GREMSE";
  } else if (gram && (ceyrek || yarim)) return null; // çeyrek / yarım gram altın: ziynet değil
  else if (ata && (ceyrek || yarim)) return null; // Ata çeyrek / yarım: sitede yok
  else if (ata) tur = "ATA";
  else if (ceyrek) tur = "CEYREK";
  else if (yarim) tur = "YARIM";
  else if (var_(/ TAM |TEKLIK| TEK (?!TAS )/)) tur = "TAM"; // "Yeni Tek" = tam; "Tek Taş" değil
  if (tur) return var_(/ ESKI? /) ? ESKI_ZIYNET : tur;

  // 24 ayar gram (K23): adında GRAM, HAS değil, başka ayar ya da 1'den büyük gram (5 GRAM külçe) yok
  if (!gram || urunTipi === 3 || var_(/ HAS/) || var_(BASKA_AYAR)) return null;
  const miktar = /(?:^| )(\d+(?:\.\d+)?) ?GR(?:AM)?\b/.exec(t);
  if (miktar && Number(miktar[1]) !== 1) return null;
  return "GRAM";
};

/** Kaynak HAS satırı veriyor mu (fiyatı o an boş olsa bile) — veriyorsa altınlar F12 ile hesaplanır (K22) */
export const siteHasVerir = (a: KaynakAnlik): boolean => a.gruplar.some((g) => g.satirlar.some((s) => s.ortakKod === "HAS"));

/** Sitenin yeni ziynet + 24 ayar gram satırları → tür başına ham fiyat (ilk gelen satır) */
export const siteAltinKurlari = (a: KaynakAnlik): Map<AltinTuru, HamKur> => {
  const harita = new Map<AltinTuru, HamKur>();
  for (const g of a.gruplar) {
    for (const s of g.satirlar) {
      const tur = ORTAK_TUR[s.ortakKod ?? ""];
      if (!tur || harita.has(tur)) continue;
      harita.set(tur, { dovizAlis: s.alis, dovizSatis: s.satis, bazAlis: s.alis, bazSatis: s.satis });
    }
  }
  return harita;
};
