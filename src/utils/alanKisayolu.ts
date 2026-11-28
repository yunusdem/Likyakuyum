/**
 * Alan değiştirme kısayolu (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md AL1): Ctrl+Alt+Z. Türkçe klavyede AltGr+Z de aynı
 * olayı verir (Windows AltGr'yi Ctrl+Alt olarak bildirir); tuşun yeri e.code ile, klavye düzeninden bağımsız. Saf (test edilir).
 */
export const alanKisayoluMu = (e: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "metaKey" | "shiftKey" | "code" | "key">): boolean =>
  e.ctrlKey && e.altKey && !e.metaKey && !e.shiftKey && (e.code === "KeyZ" || (!e.code && String(e.key || "").toLowerCase() === "z"));

/** Personel oturumu taşımayan / ERP dışı tam ekran sayfalar: kısayol bunlarda çalışmaz */
export const KISAYOL_DISI = ["/login", "/sign-in", "/garson", "/misafir", "/mutfak", "/musteri-ekrani", "/kur/pano", "/tv-katalog", "/katalog-ekrani"];
export const kisayolDisiMi = (yol: string): boolean => {
  const y = String(yol || "").toLowerCase();
  return KISAYOL_DISI.some((d) => y === d || y.startsWith(`${d}/`));
};
