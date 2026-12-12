/** Sarraf fişinin numara aldığı Numaratörler satırları (docs/NUMARATOR_YOL_HARITASI.md §5c) */
const E_BELGE = [
  { tur: 27, ad: "e-Fatura belge no" },
  { tur: 26, ad: "e-Arşiv fatura belge no" },
  { tur: 28, ad: "e-Gider pusulası belge no" },
  { tur: 22, ad: "e-İrsaliye belge no" },
];
/** Seri no #1..#4: kayıt, eksik olanın yerine gruptaki herhangi bir satırı kullanır; biri yeter */
const SERI = [
  { ilk: 29, son: 32, ad: "Sarraf Alış seri no #1" },
  { ilk: 33, son: 36, ad: "Sarraf Satış seri no #1" },
];
/** Sunucudaki numaratorOnekiCoz ile aynı: bu biçimde olmayan ön ek e-Belge numarası veremez */
const E_BELGE_ON_EKI = /^[A-Z0-9]{3}(20\d{2})?$/;

export const numaratorEksikleri = (satirlar: { tur: number; onek?: string | null }[], ebelgeAcik: boolean): string[] => [
  ...(ebelgeAcik
    ? E_BELGE.filter((e) => !satirlar.some((s) => Number(s.tur) === e.tur && E_BELGE_ON_EKI.test((s.onek || "").trim().toUpperCase())))
    : []),
  ...SERI.filter((g) => !satirlar.some((s) => Number(s.tur) >= g.ilk && Number(s.tur) <= g.son)),
].map((x) => x.ad);
