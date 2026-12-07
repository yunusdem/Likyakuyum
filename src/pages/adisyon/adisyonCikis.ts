/**
 * Kasada (PC) gönderilmemiş siparişle masa / paket ekranından çıkış (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ3, S10): hangi yönlendirici
 * geçişi sorulur, saklı siparişlerin yazısı. Saf; tmp/restoran-0712/i3_saf.mts denetler.
 */

type Hedef = string | { pathname?: string; search?: string; hash?: string } | null | undefined;

/** Adresi pathname + search olarak çözer (göreli adres ve yalnız "?..." bu adrese göre); çözülemezse null */
export function hedefAdres(hedef: Hedef, burasi: { pathname: string; search: string }): string | null {
  const arama = (s: string | undefined) => (s && s !== "?" ? (s.startsWith("?") ? s : `?${s}`) : "");
  try {
    if (typeof hedef === "string") {
      const u = new URL(hedef, `http://x${burasi.pathname}${arama(burasi.search)}`);
      return `${u.pathname}${arama(u.search)}`;
    }
    if (hedef && typeof hedef === "object") {
      // React Router: nesnede pathname yoksa bu sayfa; search yoksa boş (navigate({ search }) gibi)
      return `${hedef.pathname || burasi.pathname}${arama(hedef.search)}`;
    }
  } catch { /* geçersiz */ }
  return null;
}

/**
 * Bu masa / paket ekranından ayıran geçiş mi: başka sayfa (menü), aynı sayfada başka masa / paket ya da liste (adres sorgusu değişir).
 * Yalnız karma (#...) değişen ya da aynı adrese geçiş sorulmaz; çözülemeyen adres sorulur (sipariş sessizce bırakılmasın).
 */
export function gecisSorulur(hedef: Hedef, burasi: { pathname: string; search: string }): boolean {
  const h = hedefAdres(hedef, burasi);
  if (h === null) return true;
  return h !== hedefAdres(`${burasi.pathname}${burasi.search}`, burasi);
}

/** Uyarı şeridi: "Masa S 3 (2 kalem), Paket · Ali (1 kalem), Yeni gel-al · Ayşe (3 kalem)" */
export function bekleyenYazilari(g: {
  masalar: Map<number, { kalem: number }>;
  masaAdi: (masaId: number) => string;
  paketler: Map<number, { kalem: number }>;
  paketAdi: (adisyonId: number) => string;
  yeni: { kalem: number; paket: { tur: 2 | 3; ad: string } | null } | null;
}): string[] {
  return [
    ...[...g.masalar.entries()].map(([id, b]) => `${g.masaAdi(id)} (${b.kalem} kalem)`),
    ...[...g.paketler.entries()].map(([id, b]) => `${g.paketAdi(id)} (${b.kalem} kalem)`),
    ...(g.yeni ? [`Yeni ${g.yeni.paket?.tur === 3 ? "gel-al" : "paket"}${g.yeni.paket ? ` · ${g.yeni.paket.ad}` : ""} (${g.yeni.kalem} kalem)`] : []),
  ];
}
