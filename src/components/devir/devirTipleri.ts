// Yıl sonu devri — firma (Firma Tanımları › Devir) ve admin (Firma detay › Devir) ortak tipleri (docs/DEVIR_YOL_HARITASI.md).
// Sunucu karşılıkları: Backend/src/services/devir/*.ts

export type MaliyetYontemi = "ORTALAMA" | "KAPANIS_KURU";
export type NumaratorYontemi = "SIFIRLA" | "DEVAM";
export type TicariMaliyet = "ORTALAMA" | "SON_ALIS";

export interface DevirHaric {
  vezne?: string[];
  cariKart?: number[];
  cariBakiye?: string[];
  emanet?: string[];
  hesap?: string[];
  banka?: number[];
  pos?: number[];
  stokKart?: number[];
  stokBakiye?: number[];
  urun?: string[];
}

export interface DevirFirmaIstegi {
  firmaId: number;
  haric?: DevirHaric;
  kayitsizMusteri?: boolean;
  yeniDbAdi?: string;
  yeniFirmaKodu?: string;
}

export interface DevirIstegi {
  kesim: string;
  maliyetYontemi: MaliyetYontemi;
  numaratorYontemi: NumaratorYontemi;
  ticariMaliyet: TicariMaliyet;
  firmalar: DevirFirmaIstegi[];
}

export interface VezneBakiye { vezneId: number; vezneKod: string; vezneAd: string; paraId: number; paraKod: string; miktar: number }
export interface CariBakiye { cariKartId: number; kod: string; ad: string; paraId: number; paraKod: string; bakiye: number }
export interface EmanetBakiye { cariKartId: number; kod: string; ad: string; paraId: number; paraKod: string; miktar: number }
export interface HesapBakiye { hesapId: number; kod: string; ad: string; paraId: number; paraKod: string; bakiye: number }
export interface BankaBakiye { bankaId: number; hesapNo: string; hesapAdi: string; bakiye: number }
export interface PosBakiye { posCihaziId: number; kod: string; ad: string; bakiye: number }
export interface StokBakiye { stokKartId: number; kod: string; ad: string; aktif: boolean; miktar: number; ortalamaMaliyet: number; sonAlis: number; paraKod: string }
export interface UrunKalemi { tur: "ALTIN" | "OZEL"; id: number; barkod: string; ad: string; vezneId: number | null; miktar: number; satildi: boolean }

export interface Bakiyeler {
  vezne: VezneBakiye[];
  cari: CariBakiye[];
  emanet: EmanetBakiye[];
  hesap: HesapBakiye[];
  banka: BankaBakiye[];
  pos: PosBakiye[];
  stok: StokBakiye[];
  urun: UrunKalemi[];
}

export interface KartSatiri { id: number; kod: string; ad: string; aktif: boolean; bakiyeVar: boolean; kilitli: boolean; kilitNedeni: string | null }
/** ornekler: açık işler tek tek (K15; en çok 50, sunucu eskiyse yok) */
export interface AcikIs { kod: string; ad: string; adet: number; engel: boolean; aciklama: string; ornekler?: string[] }

export interface DevirKalemleri {
  gun: string;
  bakiyeler: Bakiyeler;
  cariKartlar: KartSatiri[];
  stokKartlar: KartSatiri[];
  kayitsizMusteri: number;
  acikIsler: AcikIs[];
}

export interface FirmaKalemleri { firmaId: number; firmaKodu: string; dbName: string; kalemler: DevirKalemleri }

export interface RaporSatiri { anahtar: string; ad: string; para: string; kapanis: number; acilis: number; fark: number }
export interface RaporKategorisi { kod: string; ad: string; satirSayisi: number; farkliSatir: number; toplamlar: { para: string; kapanis: number; acilis: number }[]; farklar: RaporSatiri[] }
export interface DevirRaporu {
  firmaKodu: string;
  eskiDb: string;
  yeniDb: string;
  kesim: string;
  olusturma: string;
  farkVar: boolean;
  kategoriler: RaporKategorisi[];
  devretmeyen: Record<string, number>;
  notlar: string[];
  islem?: Record<string, any>;
}

export type DevirDurum = "CALISIYOR" | "TAMAM" | "HATA" | "GERI_ALINDI";
export interface DevirKaydi {
  devirId: number;
  kaynakFirmaId: number;
  hedefFirmaId: number | null;
  esDevirId: number | null;
  eskiYil: number;
  yeniYil: number;
  hedefDbName: string;
  hedefFirmaKodu: string;
  kesim: string;
  gecisZamani: string;
  gecisYapildi: string | null;
  durum: DevirDurum;
  secenekler: (Partial<DevirIstegi> & { haric?: DevirHaric; kayitsizMusteri?: boolean }) | null;
  rapor: DevirRaporu | { farkVar: boolean; olusturma: string | null } | null;
  yedekDosyasi: string | null;
  yapan: string | null;
  baslangic: string;
  bitis: string | null;
  sonYenileme: string | null;
  hata: string | null;
  geriAlmaYedegi: string | null;
  geriAlindi: string | null;
}

export interface DevirIsi {
  isId: string;
  tur: "DEVIR" | "YENILE" | "GERI_AL";
  firmaIdler: number[];
  durum: "CALISIYOR" | "BITTI" | "HATA";
  adim: string;
  yuzde: number;
  mesaj: string;
  baslangic: string;
  bitis: string | null;
  hata: string | null;
  sonuc: { firmaId: number; firmaKodu: string; devirId: number; yeniFirmaId: number | null; yeniFirmaKodu: string; yeniDb: string; rapor: DevirRaporu | null }[];
}

export interface DevirGrupFirmasi {
  firmaId: number;
  firmaKodu: string;
  unvan: string;
  dbName: string;
  alan: string;
  yeniDbAdi: string;
  yeniFirmaKodu: string;
  devredilemezNedeni: string | null;
}

export interface DevirDurumu {
  kurulu: boolean;
  eskiYil: number;
  yeniYil: number;
  varsayilanKesim: string;
  grup: DevirGrupFirmasi[];
  grupUyarisi: string | null;
  devir: DevirKaydi | null;
  acanDevir: DevirKaydi | null;
  gecmis: DevirKaydi[];
  calisanIs: DevirIsi | null;
}

export interface DevirBildirimi {
  devredildi: { yeniYil: number; yeniFirmaKodu: string; yeniDbAdi: string; kesim: string; gecisYapildi: boolean } | null;
  hatirlatma: { eskiYil: number; yeniYil: number } | null;
}

/** Admin firma listesindeki devir işareti (K28) */
export interface DevirListeDurumu {
  durum: "BEKLIYOR" | "SURUYOR" | "DEVREDILDI";
  yeniYil: number;
  hedefFirmaKodu: string | null;
  gecisYapildi: boolean;
}

/** Panelin konuştuğu uçlar: firma tarafında /company/devir, adminde /firmalar/:id/devir */
export interface DevirApi {
  durum(): Promise<DevirDurumu>;
  kalemler(kesim: string): Promise<FirmaKalemleri[]>;
  baslat(istek: DevirIstegi): Promise<DevirIsi>;
  isDurumu(isId: string): Promise<DevirIsi>;
  yenile(istek: DevirIstegi): Promise<DevirIsi>;
  geriAl(): Promise<DevirIsi>;
  rapor(devirId: number): Promise<DevirKaydi>;
}

export const MALIYET_ADI: Record<MaliyetYontemi, string> = { ORTALAMA: "Ortalama maliyet", KAPANIS_KURU: "Kesim günü kuru" };
export const NUMARATOR_ADI: Record<NumaratorYontemi, string> = { SIFIRLA: "1'den başlasın", DEVAM: "Kaldığı yerden devam" };
export const TICARI_ADI: Record<TicariMaliyet, string> = { ORTALAMA: "Ortalama maliyet", SON_ALIS: "Son alış fiyatı" };
