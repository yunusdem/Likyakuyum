import { CariKartItem, CariService } from "../../services/cariService";
import { noTemizle } from "../../../Backend/src/utils/vknKontrol";
import { HizliMusteri } from "./kaydet/tipler";
import { kisilikTipi } from "./AliciModal";

/**
 * Kısa yoldan seçilen / açılan cariden (§17 İ2) hızlı satış müşterisi: AliciModal "Listeden Seç" ile aynı alanlar
 * (adres, il / ilçe / VD adları tanım tablosundan, e-posta, mükellef). Kart okunamazsa (ör. cari sınırlaması) eldeki kod / ad / telefonla.
 */
export async function caridenMusteri(c: { id: number; kod: string; ad: string; telefon: string | null }): Promise<HizliMusteri> {
  let k: CariKartItem | null = null;
  try { k = await CariService.getCariKartById(c.id); } catch { k = null; }
  let il = "", ilce = "", vergiDairesi = "";
  if (k && (k.ilId || k.ilceId || k.vergiDairesiId)) {
    try {
      const lk: any = await CariService.getLookups();
      const ad = (id: unknown) => (lk?.tabloMaddeleri || []).find((t: any) => Number(t.id) === Number(id))?.ad || "";
      il = ad(k.ilId);
      ilce = ad(k.ilceId);
      vergiDairesi = ad(k.vergiDairesiId);
    } catch { /* adlar boş kalır, alıcı penceresinde yazılır */ }
  }
  const no = noTemizle(k?.vergiKimlikNo || "");
  return {
    tur: "kayitli",
    cariKartId: c.id,
    cariKod: (k?.kod ?? c.kod) || null,
    unvan: String(k?.ad ?? c.ad ?? "").trim(),
    vknTckn: no,
    adres: k?.adres || "",
    il: String(il).trim(),
    ilce: String(ilce).trim(),
    vergiDairesi: String(vergiDairesi).trim(),
    telefon: k?.telefon || c.telefon || "",
    eposta: k?.eposta || k?.eFaturaPostaKutusu || "",
    mukellef: !!k?.eFaturaPostaKutusu,
    kisilikTipi: kisilikTipi(no),
  };
}
