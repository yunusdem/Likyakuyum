/**
 * Alan değiştirme kısayolu (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md AL1): Ctrl+Alt+Z. Türkçe klavyede AltGr+Z de aynı
 * olayı verir (Windows AltGr'yi Ctrl+Alt olarak bildirir); tuşun yeri e.code ile, klavye düzeninden bağımsız. Saf (test edilir).
 * 05.12.2026 (docs/ALAN_YEDEK_INDIRME.md AY5): kısayol pencere açmadan doğrudan sıradaki alana geçer.
 */
export const alanKisayoluMu = (e: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "metaKey" | "shiftKey" | "code" | "key">): boolean =>
  e.ctrlKey && e.altKey && !e.metaKey && !e.shiftKey && (e.code === "KeyZ" || (!e.code && String(e.key || "").toLowerCase() === "z"));

/** Personel oturumu taşımayan / ERP dışı tam ekran sayfalar: kısayol bunlarda çalışmaz */
export const KISAYOL_DISI = ["/login", "/sign-in", "/garson", "/misafir", "/mutfak", "/musteri-ekrani", "/kur/pano", "/tv-katalog", "/katalog-ekrani"];
export const kisayolDisiMi = (yol: string): boolean => {
  const y = String(yol || "").toLowerCase();
  return KISAYOL_DISI.some((d) => y === d || y.startsWith(`${d}/`));
};

/**
 * Kısayolun geçeceği alan (AY5, AY6): listede bulunulandan sonraki, sonuncudan sonra baştaki. İki alanlı müşteride öteki alan.
 * Liste merkezde sabit sırada gelir (ünvan, veritabanı adı); geçilecek alan yoksa (tek alan) null. Saf (test edilir).
 */
export const siradakiAlan = <T extends { bulunulan: boolean }>(alanlar: readonly T[]): T | null => {
  if (alanlar.length < 2) return null;
  const i = alanlar.findIndex((a) => a.bulunulan);
  const hedef = alanlar[(i + 1) % alanlar.length];
  return hedef && !hedef.bulunulan ? hedef : null;
};
