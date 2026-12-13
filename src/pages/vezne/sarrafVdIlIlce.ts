import { vdNormalize, vergiDairesiBul } from "../../utils/gibSorgu";
import { ilKaydiBul, trAnahtar } from "../../utils/ilUlkeEslesme";

/**
 * Sarraf Fişi'nde müşterinin vergi dairesi / il / ilçesi (docs/GIB_BUTON_IL_ILCE_YOL_HARITASI.md K8).
 * Ad ekranda görünür, ID fişe kaydedilir (VERGI_DAIRESI_ID, IL_ID, ILCE_ID). Listede bulunamayan adın ID'si boş kalır,
 * ad ekranda durur ama kayda gitmez.
 */
export interface VdIlIlce {
  vd: string;
  vdId: number | null;
  il: string;
  ilId: number | null;
  ilce: string;
  ilceId: number | null;
}

export const BOS_VD_IL_ILCE: VdIlIlce = { vd: "", vdId: null, il: "", ilId: null, ilce: "", ilceId: null };

type Satir = { id: number; ad: string; kod?: string | null; ustId?: number };

/** Cari tanım listeleri (TODVZ_TABLO_MADDESI: TUR 0 vergi dairesi, 3 il, 2 ilçe) */
export interface AdresListeleri {
  vd: Satir[];
  il: Satir[];
  ilce: Satir[];
}

const temiz = (s: string | null | undefined) => String(s ?? "").replace(/\s+/g, " ").trim();

/** Vergi dairesi ID'si. `esnek`: GİB / e-Fatura adı ("KADIKÖY V.D.") için tek aday kalırsa içerme de sayılır. */
export const vdIdBul = (ad: string, liste: Satir[], esnek = true): number | null => {
  if (!temiz(ad)) return null;
  if (esnek) return vergiDairesiBul(ad, liste)?.id ?? null;
  const n = vdNormalize(ad);
  return n ? liste.find((x) => vdNormalize(x.ad) === n)?.id ?? null : null;
};

/** İl ID'si: yalnız adla (plaka kayıt numarası yerine kullanılmaz; ilUlkeEslesme.ts). */
export const ilIdBul = (ad: string, ilList: Satir[]): number | null => (temiz(ad) ? ilKaydiBul(ilList, ad)?.id ?? null : null);

/**
 * İlçe ID'si. Lookup'ta ilçenin ili (ustId) çoğunlukla yok; aynı adlı satırlar birbirinden ayırt edilemediği için
 * önce ilin altındaki, yoksa adı tutan ilk satır alınır (kayıttan okunan ad aynı olur).
 */
export const ilceIdBul = (ad: string, ilId: number | null, ilceList: Satir[]): number | null => {
  const a = trAnahtar(ad);
  if (!a) return null;
  const adaylar = ilceList.filter((x) => trAnahtar(x.ad) === a);
  const ildeki = ilId ? adaylar.find((x) => x.ustId && Number(x.ustId) === ilId) : undefined;
  return (ildeki ?? adaylar[0])?.id ?? null;
};

/** Kayıttaki / karttaki ID'lerden: adlar listeden. Liste henüz gelmediyse ad boş kalır, `adlariTamamla` sonra doldurur. */
export const idlerden = (
  ids: { vergiDairesiId?: number | null; ilId?: number | null; ilceId?: number | null },
  l: AdresListeleri,
): VdIlIlce => adlariTamamla({
  ...BOS_VD_IL_ILCE,
  vdId: Number(ids.vergiDairesiId) > 0 ? Number(ids.vergiDairesiId) : null,
  ilId: Number(ids.ilId) > 0 ? Number(ids.ilId) : null,
  ilceId: Number(ids.ilceId) > 0 ? Number(ids.ilceId) : null,
}, l);

/** ID'si olup adı boş kalan alanlara listeden ad yazar (liste sonradan gelince). Değişiklik yoksa aynı nesne döner. */
export const adlariTamamla = (m: VdIlIlce, l: AdresListeleri): VdIlIlce => {
  const ad = (liste: Satir[], id: number | null) => (id ? temiz(liste.find((x) => Number(x.id) === id)?.ad) : "");
  const vd = m.vd || ad(l.vd, m.vdId);
  const il = m.il || ad(l.il, m.ilId);
  const ilce = m.ilce || ad(l.ilce, m.ilceId);
  return vd === m.vd && il === m.il && ilce === m.ilce ? m : { ...m, vd, il, ilce };
};

/**
 * GİB / e-Fatura listesinden gelenle yalnız BOŞ alanları doldurur (kasiyerin yazdığına dokunulmaz).
 * İl elle başka yazılmışsa GİB'in ilçesi yazılmaz (başka ilin ilçesi olur; gibSorgu.ts ilceIleUyumlu ile aynı kural).
 */
export const bosaDoldur = (
  m: VdIlIlce,
  g: { vd?: string | null; il?: string | null; ilce?: string | null },
  l: AdresListeleri,
): VdIlIlce => {
  const s = { ...m };
  // Listede bulunan alanda listedeki ad yazılır ("PAMUKKALE V.D." → "PAMUKKALE"): ekrandaki ad kayda gidenle aynı olur
  const listeAdi = (liste: Satir[], id: number | null, gelen: string) => (id ? temiz(liste.find((x) => Number(x.id) === id)?.ad) || gelen : gelen);
  const vd = temiz(g.vd);
  if (vd && !temiz(s.vd)) {
    s.vdId = vdIdBul(vd, l.vd);
    s.vd = listeAdi(l.vd, s.vdId, vd);
  }
  const il = temiz(g.il);
  if (il && !temiz(s.il)) {
    s.ilId = ilIdBul(il, l.il);
    s.il = listeAdi(l.il, s.ilId, il);
  }
  const ilce = temiz(g.ilce);
  const ayniIl = !il || trAnahtar(s.il) === trAnahtar(il);
  if (ilce && !temiz(s.ilce) && ayniIl) {
    s.ilceId = ilceIdBul(ilce, s.ilId, l.ilce);
    s.ilce = listeAdi(l.ilce, s.ilceId, ilce);
  }
  return s;
};

/** Listede bulunamayan (ad var, ID yok) alanların adları — kullanıcıya "kayda gitmez" uyarısı için. */
export const listedeOlmayanlar = (m: VdIlIlce): string[] => [
  ...(temiz(m.vd) && !m.vdId ? [`vergi dairesi "${temiz(m.vd)}"`] : []),
  ...(temiz(m.il) && !m.ilId ? [`il "${temiz(m.il)}"`] : []),
  ...(temiz(m.ilce) && !m.ilceId ? [`ilçe "${temiz(m.ilce)}"`] : []),
];

/** Ana ekrandaki kısa yazı: "VD: KADIKÖY · KADIKÖY / İSTANBUL"; hepsi boşsa boş. */
export const kisaYazi = (m: VdIlIlce): string => {
  const yer = [temiz(m.ilce), temiz(m.il)].filter(Boolean).join(" / ");
  return [temiz(m.vd) ? `VD: ${temiz(m.vd)}` : "", yer].filter(Boolean).join(" · ");
};
