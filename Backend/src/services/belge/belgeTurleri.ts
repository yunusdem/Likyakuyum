/**
 * Firmanın düzenleyebildiği belge türleri (docs/FIS_TASARIM_YOL_HARITASI.md, K1).
 * Her tür için bizim varsayılan şablonumuz `Backend/belge/` altındadır; firma şablonu (Faz 3) yoksa bu kullanılır.
 * `grup`: aynı fişin kâğıt seçenekleri (önizlemede 80 mm / A4 düğmesi).
 *
 * Fiş dizaynları (28.11.2026, docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md FD1–FD2): döviz ve sarraf fişinin 4 dizaynı
 * (İstatistik Kodu kartındaki Fiş Dizayn Tipi 0–3). Dizayn 0 = eski tür kodu (firmanın bugünkü şablonu); dizayn 1–3 = `{TUR}_D1..D3`.
 * Firma bir dizaynı düzenlemediyse o dizayn dizayn 0'ın etkin şablonunu kullanır (sablonDeposu.etkinSablon).
 */
export const FIS_TURLERI = {
  DOVIZ_FIS: { ad: "e-Döviz Fişi — Dizayn 0 (80 mm termal)", grup: "DOVIZ", bicim: "80", varsayilan: "belge/DVZFIS_80.json" },
  DOVIZ_FIS_D1: { ad: "e-Döviz Fişi — Dizayn 1 (80 mm termal)", grup: "DOVIZ", bicim: "80", varsayilan: "belge/DVZFIS_80.json" },
  DOVIZ_FIS_D2: { ad: "e-Döviz Fişi — Dizayn 2 (80 mm termal)", grup: "DOVIZ", bicim: "80", varsayilan: "belge/DVZFIS_80.json" },
  DOVIZ_FIS_D3: { ad: "e-Döviz Fişi — Dizayn 3 (80 mm termal)", grup: "DOVIZ", bicim: "80", varsayilan: "belge/DVZFIS_80.json" },
  SARRAF_FIS_80: { ad: "Sarraf Fişi — Dizayn 0 (80 mm termal)", grup: "SARRAF", bicim: "80", varsayilan: "belge/SRFFIS_80.json" },
  SARRAF_FIS_80_D1: { ad: "Sarraf Fişi — Dizayn 1 (80 mm termal)", grup: "SARRAF", bicim: "80", varsayilan: "belge/SRFFIS_80.json" },
  SARRAF_FIS_80_D2: { ad: "Sarraf Fişi — Dizayn 2 (80 mm termal)", grup: "SARRAF", bicim: "80", varsayilan: "belge/SRFFIS_80.json" },
  SARRAF_FIS_80_D3: { ad: "Sarraf Fişi — Dizayn 3 (80 mm termal)", grup: "SARRAF", bicim: "80", varsayilan: "belge/SRFFIS_80.json" },
  SARRAF_FIS_A4: { ad: "Sarraf Fişi — Dizayn 0 (A4)", grup: "SARRAF", bicim: "A4", varsayilan: "belge/SRFFIS_A4.json" },
  SARRAF_FIS_A4_D1: { ad: "Sarraf Fişi — Dizayn 1 (A4)", grup: "SARRAF", bicim: "A4", varsayilan: "belge/SRFFIS_A4.json" },
  SARRAF_FIS_A4_D2: { ad: "Sarraf Fişi — Dizayn 2 (A4)", grup: "SARRAF", bicim: "A4", varsayilan: "belge/SRFFIS_A4.json" },
  SARRAF_FIS_A4_D3: { ad: "Sarraf Fişi — Dizayn 3 (A4)", grup: "SARRAF", bicim: "A4", varsayilan: "belge/SRFFIS_A4.json" },
  PERAKENDE_FIS_80: { ad: "Perakende Bilgi Fişi (80 mm termal)", grup: "PERAKENDE", bicim: "80", varsayilan: "belge/PRKFIS_80.json" },
  PERAKENDE_FIS_A4: { ad: "Perakende Fatura (A4)", grup: "PERAKENDE", bicim: "A4", varsayilan: "belge/PRKFIS_A4.json" },
  // Ticari satış fişi (docs/TICARI_ISLEMLER_YOL_HARITASI.md, T17): ilk düzeni Perakende fişinden, firma değiştirebilir
  TICARI_FIS_80: { ad: "Ticari Satış Bilgi Fişi (80 mm termal)", grup: "TICARI", bicim: "80", varsayilan: "belge/TCRFIS_80.json" },
  TICARI_FIS_A4: { ad: "Ticari Satış Faturası (A4)", grup: "TICARI", bicim: "A4", varsayilan: "belge/TCRFIS_A4.json" },
  // e-Döviz belgesinin PDF'i (önizleme / indirme / arşiv; docs/belgeverapor.md) — Faz 6
  EDOVIZ_PDF_ALIS_A4: { ad: "e-Döviz Belgesi PDF — Alım (A4)", grup: "EDOVIZ_PDF", bicim: "A4", varsayilan: "belge/ALFIS1.json" },
  EDOVIZ_PDF_SATIS_A4: { ad: "e-Döviz Belgesi PDF — Satım (A4)", grup: "EDOVIZ_PDF", bicim: "A4", varsayilan: "belge/STFIS1.json" },
  EDOVIZ_PDF_ALIS_80: { ad: "e-Döviz Belgesi PDF — Alım (80 mm)", grup: "EDOVIZ_PDF", bicim: "80", varsayilan: "belge/ALFIS1_80.json" },
  EDOVIZ_PDF_SATIS_80: { ad: "e-Döviz Belgesi PDF — Satım (80 mm)", grup: "EDOVIZ_PDF", bicim: "80", varsayilan: "belge/STFIS1_80.json" },
} as const;

export type FisTuru = keyof typeof FIS_TURLERI;
export type FisBicimi = "80" | "A4";
export const FIS_TURU_KODLARI = Object.keys(FIS_TURLERI) as FisTuru[];

/** e-Döviz PDF şablon kodu (TODVZ_BELGE_SABLON.KOD) + biçim → firmanın düzenleyebildiği tür; başka kod → null. */
export function pdfTuru(kod: string, bicim: "a4" | "80" | undefined): FisTuru | null {
  const k = String(kod || "").toUpperCase();
  const seksen = bicim === "80";
  if (k === "ALFIS1") return seksen ? "EDOVIZ_PDF_ALIS_80" : "EDOVIZ_PDF_ALIS_A4";
  if (k === "STFIS1") return seksen ? "EDOVIZ_PDF_SATIS_80" : "EDOVIZ_PDF_SATIS_A4";
  return null;
}

// ───────────── Fiş dizaynları (FD1–FD2) ─────────────
export type FisDizayni = 0 | 1 | 2 | 3;
export const FIS_DIZAYNLARI: readonly FisDizayni[] = [0, 1, 2, 3];
/** Dizayn seçilebilen (dizayn 0) türler */
export const DIZAYNLI_TURLER = ["DOVIZ_FIS", "SARRAF_FIS_80", "SARRAF_FIS_A4"] as const;

/** Türün dizayn tabanı ve numarası: DOVIZ_FIS_D2 → { taban: DOVIZ_FIS, dizayn: 2 }; dizaynsız tür kendisi + 0 */
export function dizaynBilgisi(tur: FisTuru): { taban: FisTuru; dizayn: FisDizayni } {
  const m = /^(.+)_D([1-3])$/.exec(tur);
  if (m && (DIZAYNLI_TURLER as readonly string[]).includes(m[1])) return { taban: m[1] as FisTuru, dizayn: Number(m[2]) as FisDizayni };
  return { taban: tur, dizayn: 0 };
}

/** Taban + dizayn → tür (DOVIZ_FIS + 2 → DOVIZ_FIS_D2). Dizaynsız türde ya da geçersiz dizaynda taban döner. */
export function dizaynliTur(taban: FisTuru, dizayn: number | null | undefined): FisTuru {
  const t = dizaynBilgisi(taban).taban;
  const d = Number(dizayn);
  if (!(DIZAYNLI_TURLER as readonly string[]).includes(t) || !Number.isInteger(d) || d < 1 || d > 3) return t;
  return `${t}_D${d}` as FisTuru;
}

/** Grup + kâğıt → tür (ör. SARRAF + A4 → SARRAF_FIS_A4); dizayn verilirse o dizaynın türü (SARRAF + A4 + 2 → SARRAF_FIS_A4_D2). */
export function turBul(grup: "DOVIZ" | "SARRAF" | "PERAKENDE" | "TICARI", bicim: FisBicimi, dizayn: number | null = 0): FisTuru {
  const tabanlar = FIS_TURU_KODLARI.filter(k => dizaynBilgisi(k).dizayn === 0);
  const tur = tabanlar.find(k => FIS_TURLERI[k].grup === grup && FIS_TURLERI[k].bicim === bicim)
    ?? tabanlar.find(k => FIS_TURLERI[k].grup === grup);
  return dizaynliTur(tur as FisTuru, dizayn);
}
