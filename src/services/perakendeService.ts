import { apiClient } from "./apiClient";
import { notifyVezneBakiyeChanged } from "./vezneSyncService";
import type { KuyumIptalSonucu } from "./sarrafFisService";

export interface PerakendeUrunItem {
  altinUrunId: number | null;
  paraId?: number | null;
  kod?: string;
  urunTipi?: number;
  hasOrani?: number;
  barkod: string;
  urunAdi: string;
  ayar?: string;
  hasGram: number;
  satisHas?: number;
  gram: number;
  miktar: number;
  satisFiyati: number;
  satisDoviz?: number | null;
  satisParaKodu?: string;
  usdKuru1?: number | null;
  usdKuru2?: number | null;
  birim?: string;
  kdvOrani?: number;
  satildi?: boolean;
  isBarkodlu?: boolean;
}

export interface PerakendeFaturaSatiriItem {
  faturaSatirId?: number | null;
  faturaId?: number;
  satirNo: number;
  altinUrunId?: number | null;
  barkod?: string | null;
  urunAdi: string;
  ayar?: string | null;
  adet?: number | null;
  miktar: number;
  birim: string;
  gram: number;
  hasGram: number;
  birimFiyat: number;
  paraKodu?: string | null;
  kur?: number | null;
  tutar: number;
  kdvOrani: number;
  kdvTutari: number;
  toplamTutar: number;
}

export interface PerakendeFaturaOdemeItem {
  faturaOdemeId?: number;
  faturaId?: number;
  satirNo: number;
  /** 0 vezne, 1 cari, 2 POS, 3 hesap (sunucu kayıtlı fişte döndürür) */
  odemeAraciTuru?: number;
  cariUnvan?: string | null;
  paraId?: number | null;
  paraKodu: string;
  paraAdi?: string | null;
  adet?: number | null;
  miktar?: number | null;
  milyem?: number | null;
  hasGram?: number | null;
  kur: number;
  tutar: number;
}

export interface PerakendeFaturaModel {
  faturaId: number;
  vezneId: number;
  vezneKod?: string | null;
  vezneAd?: string | null;
  faturaNo: string;
  ettn: string;
  tarih: string;
  faturaTipi: number; // 1: Satış, 2: İade
  senaryo: string; // EARSIVFATURA, TEMELFATURA, TICARIFATURA
  cariKartId?: number | null;
  cariKod?: string | null;
  cariUnvan?: string | null;
  aliciVknTckn: string;
  aliciUnvan: string;
  adres?: string | null;
  ilce?: string | null;
  il?: string | null;
  vergiDairesi?: string | null;
  eposta?: string | null;
  telefon?: string | null;
  paraId: number;
  paraKodu?: string | null;
  kur: number;
  araToplam: number;
  toplamKdv: number;
  iskontoId?: number | null;
  iskontoKodu?: string | null;
  iskontoOrani?: number;
  iskontoTutari?: number;
  genelToplam: number;
  istatistikId?: number | null;
  istatistikKodu?: string | null;
  bankaAciklama?: string | null;
  kimlikDegistirmeNedeni?: string | null;
  kimlikBelgeData?: string | null;
  kimlikBelgeMime?: string | null;
  kimlikBelgeDosyaAdi?: string | null;
  eBelgeDurumu: number; // 0: Taslak, 1: İletildi, 2: Onaylandı, 3: Hata, 4: İptal
  gibStatuKodu?: string | null;
  ekleyenId?: number | null;
  eklemeZamani?: string | null;
  /** Fiş iptal edildi; ebelgeKilidi: fişi değiştirmeyi engelleyen e-Belge durumu (docs/EBELGE_IPTAL_YOL_HARITASI.md K8, K13) */
  iptal?: boolean;
  ebelgeKilidi?: string | null;
  satirlar?: PerakendeFaturaSatiriItem[];
  odemeler?: PerakendeFaturaOdemeItem[];
}

export interface SavePerakendeFaturaSatiriPayload {
  altinUrunId?: number | null;
  barkod?: string | null;
  urunAdi: string;
  ayar?: string | null;
  adet?: number | null;
  miktar: number;
  birim?: string;
  gram?: number;
  hasGram?: number;
  birimFiyat: number;
  paraKodu?: string | null;
  kur?: number | null;
  tutar?: number;
  kdvOrani?: number;
}

export interface SavePerakendeFaturaOdemePayload {
  satirNo?: number;
  odemeAraciTuru?: number;
  cariKartId?: number | null;
  posCihaziId?: number | null;
  cariKod?: string | null;
  cariUnvan?: string | null;
  paraId?: number | null;
  paraKodu: string;
  paraAdi?: string | null;
  adet?: number | null;
  miktar?: number | null;
  milyem?: number | null;
  hasGram?: number | null;
  kur?: number;
  tutar: number;
}

export interface SavePerakendeFaturaPayload {
  faturaId?: number | null;
  vezneId?: number;
  faturaNo?: string;
  ettn?: string;
  tarih?: string;
  faturaTipi?: number; // 1: Satış, 2: İade
  senaryo?: string;
  cariKartId?: number | null;
  aliciVknTckn?: string;
  aliciUnvan?: string;
  adres?: string | null;
  ilce?: string | null;
  il?: string | null;
  vergiDairesi?: string | null;
  eposta?: string | null;
  telefon?: string | null;
  paraId?: number;
  kur?: number;
  istatistikId?: number | null;
  istatistikKodu?: string | null;
  bankaAciklama?: string | null;
  kimlikDegistirmeNedeni?: string | null;
  kimlikBelgeData?: string | null;
  kimlikBelgeMime?: string | null;
  kimlikBelgeDosyaAdi?: string | null;
  iskontoId?: number | null;
  iskontoKodu?: string | null;
  iskontoOrani?: number | null;
  iskontoTutari?: number | null;
  satirlar: SavePerakendeFaturaSatiriPayload[];
  odemeler?: SavePerakendeFaturaOdemePayload[];
}

export interface PerakendeFaturaListItem {
  faturaId: number;
  vezneId: number;
  vezneKod?: string | null;
  vezneAd?: string | null;
  faturaNo: string;
  ettn: string;
  tarih: string;
  faturaTipi: number;
  senaryo: string;
  istatistikId?: number | null;
  istatistikKodu?: string | null;
  cariKartId?: number | null;
  cariKod?: string | null;
  cariUnvan?: string | null;
  aliciVknTckn: string;
  aliciUnvan: string;
  adres?: string | null;
  ilce?: string | null;
  il?: string | null;
  vergiDairesi?: string | null;
  eposta?: string | null;
  telefon?: string | null;
  paraId: number;
  paraKodu?: string | null;
  kur: number;
  araToplam: number;
  toplamKdv: number;
  iskontoId?: number | null;
  iskontoKodu?: string | null;
  iskontoOrani?: number;
  iskontoTutari?: number;
  genelToplam: number;
  eBelgeDurumu: number;
  gibStatuKodu?: string | null;
  ekleyenId?: number | null;
  eklemeZamani?: string | null;
  /** Fiş iptal edildi (göç 056) */
  iptal?: boolean;
}

export interface PerakendeFaturaFilter {
  baslangicTarihi?: string;
  bitisTarihi?: string;
  aliciVknTckn?: string;
  eBelgeDurumu?: number;
  search?: string;
  limit?: number;
  /** Dürbün gelişmiş filtresi (drb önekli; utils/fisDurbunFiltre.ts) */
  [durbun: string]: string | number | undefined;
}

export class PerakendeService {
  /**
   * Barkod okutulduğunda stoktaki altın ürünü getirir
   */
  static async getProductByBarcode(barcode: string): Promise<PerakendeUrunItem> {
    const cleanBarcode = encodeURIComponent(barcode.trim());
    const res = await apiClient.get<PerakendeUrunItem>(`/perakende/urun/barkod/${cleanBarcode}`);
    return res.data!;
  }

  /**
   * Bir sonraki fatura numarasını getirir
   */
  static async getNextFaturaNo(prefix: string = "GIB"): Promise<string> {
    try {
      const res = await apiClient.get<{ faturaNo: string }>(`/perakende/fatura-no/next?prefix=${prefix}`);
      return res.data?.faturaNo || `${prefix}${new Date().getFullYear()}000000001`;
    } catch {
      return `${prefix}${new Date().getFullYear()}000000001`;
    }
  }

  /**
   * Perakende fatura oluşturur ve altın ürünleri satıldı olarak günceller
   */
  static async createInvoice(payload: SavePerakendeFaturaPayload): Promise<PerakendeFaturaModel> {
    const res = await apiClient.post<PerakendeFaturaModel>("/perakende/fatura", payload);
    notifyVezneBakiyeChanged({ type: "perakende" });
    return res.data!;
  }

  /**
   * Faturaları listeler
   */
  static async listInvoices(filters?: PerakendeFaturaFilter): Promise<PerakendeFaturaListItem[]> {
    const res = await apiClient.get<PerakendeFaturaListItem[]>("/perakende/fatura", filters as any);
    return res.data || [];
  }

  /**
   * Fatura detayını satırlarıyla getirir
   */
  static async getInvoiceById(id: number): Promise<PerakendeFaturaModel | null> {
    const res = await apiClient.get<PerakendeFaturaModel>(`/perakende/fatura/${id}`);
    return res.data || null;
  }

  /**
   * Fişi iptal eder (perakende fişleri silinmez; docs/EBELGE_IPTAL_YOL_HARITASI.md K8, K23, K26): ürünler stoğa döner, vezne ve
   * cari etkileri geri alınır. Gönderilmiş e-Arşiv'in iptali önce GİB'e bildirilir; gönderilmemiş e-Arşiv gönderilip hemen
   * iptal edilir. `iptal` false dönerse sonuç bekleniyordur, kabul edilince fiş kendiliğinden iptal edilir.
   */
  static async iptalInvoice(id: number): Promise<KuyumIptalSonucu> {
    const res = await apiClient.post<KuyumIptalSonucu>(`/perakende/fatura/${id}/iptal`);
    notifyVezneBakiyeChanged({ type: "perakende_iptal", id });
    const d: any = res?.data || {};
    return {
      iptal: Boolean(d.iptal),
      ebelgeIptal: d.ebelgeIptal || { durum: "YOK", mesaj: res?.message || "", belgeSayisi: 0 },
      iadeBekleyenAdet: Number(d.iadeBekleyenAdet) || 0,
      iadeBekleyenTutar: Number(d.iadeBekleyenTutar) || 0,
    };
  }
}
