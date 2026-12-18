/**
 * Elle yazılan para tutarının sunucudaki okuması: ön yüzdeki src/utils/sayiGirisi.ts paraOku ile aynı kural (ekran ile sunucu
 * aynı sayıyı okusun; "1.250" sunucuda 1,25 olmasın).
 *   - sayı gelirse olduğu gibi
 *   - virgül varsa: noktalar binlik ayracı, virgül ondalık ("1.250,50" = 1250,5)
 *   - virgül yoksa: "1.250" / "12.500.000" binlik = 1250; "12.5" / "12.50" ondalık = 12,5
 *   - başka her şey NaN (tahmin edilmez)
 */
export function paraOku(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  const s = String(v ?? "").replace(/\s/g, "").replace(/₺|TL$/i, "");
  if (!s || !/^-?[\d.,]+$/.test(s)) return NaN;
  const eksi = s.startsWith("-") ? -1 : 1;
  const t = s.replace(/^-/, "");
  if (t.includes(",")) {
    const [tam, ond, ...fazla] = t.split(",");
    if (fazla.length || !/^\d*$/.test(ond)) return NaN;
    if (tam.includes(".") && !/^\d{1,3}(\.\d{3})+$/.test(tam)) return NaN;
    if (!/^[\d.]*$/.test(tam) || (!tam && !ond)) return NaN;
    return eksi * Number(`${tam.replace(/\./g, "") || "0"}.${ond || "0"}`);
  }
  if (!t.includes(".")) return /^\d+$/.test(t) ? eksi * Number(t) : NaN;
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return eksi * Number(t.replace(/\./g, ""));
  if (/^\d*\.\d{1,2}$/.test(t)) return eksi * Number(t.startsWith(".") ? `0${t}` : t);
  return NaN;
}
