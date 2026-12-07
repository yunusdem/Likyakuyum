/**
 * Personel (ana program) oturumu taşımayan adresler (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ5 S9-a): garson, mutfak ekranı, masadaki
 * misafir, QR menü. Bunlarda ana programın "oturum doldu" penceresi (Tamam → /login), başka sekmede alan değişince /dashboard'a atma,
 * profil yoklaması ve arka plan yüklemeleri çalışmaz: telefondaki garson simgesi ana programın eski / düşmüş oturumu yüzünden giriş
 * ekranına ya da panoya gidiyordu.
 */
export const PERSONEL_OTURUMSUZ_YOLLAR = ["/garson", "/mutfak", "/misafir", "/menu"];

export function personelOturumsuzYol(yol: string): boolean {
  const y = String(yol || "").toLowerCase();
  return PERSONEL_OTURUMSUZ_YOLLAR.some((d) => y === d || y.startsWith(`${d}/`));
}

export const personelOturumsuzSayfa = (): boolean => typeof window !== "undefined" && personelOturumsuzYol(window.location.pathname);
