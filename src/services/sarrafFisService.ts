import { apiClient } from "./apiClient";
import { FastLookupCache } from "./fastLookupCache";
import { notifyVezneBakiyeChanged } from "./vezneSyncService";

export interface SarrafFisSatiriItem {
  satirId?: number | null;
  satirNo: number;
  urunId: number;
  urunKodu: string;
  urunAdi: string;
  miktar: number | string;
  milyem: number | string;
  hasGram: number | string;
  adet: number | string;
  iscilikiMiktari: number | string;
  iscilikHasGram: number | string;
  iscilikTutari?: number | string | null;
  aciklama?: string;
  iscilikHesaplamaSekli?: number | null;
  kur: number | string;
  tutar: number | string;
  urunTipi: number;
  karat?: number | null;
}

export interface OdemeSatiriItem {
  satirNo: number;
  islemeYeri?: number;
  odemeAraciTuru: number;
  cariKartId?: number | null;
  cariKod?: string | null;
  cariUnvan?: string | null;
  bankaId?: number | null;
  posCihaziId?: number | null;
  iskontoId?: number | null;
  paraId?: number | null;
  paraKodu?: string;
  paraAdi?: string;
  adet?: number | string | null;
  miktar: number | string;
  milyem: number | string;
  hasGram: number | string;
  kur: number | string;
  tutar: number | string;
  aciklama?: string | null;
  degistirildi?: boolean;
}

export interface SarrafFisListItem {
  sarrafFisiId: number;
  fisNo: string;
  seriNo?: string;
  belgeNo?: string;
  tarih: string;
  tip: number;
  tipLabel: string;
  unvan: string;
  altinHasKuru: number;
  vezneId: number;
  vezneKod?: string;
  eklemeZamani?: string;
  /** Fiş iptal edildi (docs/EBELGE_IPTAL_YOL_HARITASI.md K8) */
  iptal?: boolean;
}

/** Kuyum fişi iptalinin sonucu (sunucu KuyumFisIptalService): `iptal` false ise e-Belge iptali sürüyor, fiş sonra iptal edilir */
export interface KuyumIptalSonucu {
  iptal: boolean;
  ebelgeIptal: { durum: "YOK" | "IPTAL" | "IPTAL_EDILIYOR"; mesaj: string; belgeSayisi: number };
  iadeBekleyenAdet: number;
  iadeBekleyenTutar: number;
}

/** Shift+F2 kalıcı silmenin sonucu (sunucu SarrafFisSilService; docs/NUMARATOR_YOL_HARITASI.md §5d) */
export interface SarrafSilmeSonucu {
  /** Silme ve numara kaydırma sonucunu anlatan tek satır */
  mesaj: string;
  /** Numarası birer geri kayan gönderilmemiş fiş sayısı */
  kayanAdet: number;
  /** Fiş GİB numaralıydı ama sonraki numaralar kaydırılamadı (seride boşluk kalır) */
  numaraKaydirilamadi: boolean;
  iadeBekleyenAdet: number;
  iadeBekleyenTutar: number;
}

export interface SarrafFisModel {
  sarrafFisiId: number;
  fisNo?: string;
  seri?: string | null;
  seriNo?: string | null;
  tarih: string;
  saat?: string;
  tip: number;
  altinHasKuru: number;
  alisKuru: number;
  satisKuru: number;
  gumusHasKuru: number;
  kdvOrani?: number;
  kdv?: number;
  /** e-Belge GİB kodu (805, 808, 230 …) */
  istisnaKodu?: string | null;
  unvan?: string;
  cariKartId?: number | null;
  cariKodu?: string | null;
  cariKod?: string | null;
  cariUnvan?: string | null;
  vezneId?: number;
  belgeTuru: number;
  kisilikTipi?: number | null;
  uyrukId?: number | null;
  ulkeId?: number | null;
  pasaportNo?: string | null;
  hukukiYapiId?: number | null;
  vergiDairesiId?: number | null;
  vergiKimlikNo?: string | null;
  babaAdi?: string | null;
  adres?: string | null;
  ilceId?: number | null;
  postaKoduId?: number | null;
  ilId?: number | null;
  vekilTuru?: number | null;
  vekilKisilikTipi?: number | null;
  vekilAdi?: string | null;
  vekilKimlikNo?: string | null;
  eposta?: string | null;
  telefonNo?: string | null;
  meslekId?: number | null;
  dogumTarihi?: string | null;
  dogumYeri?: string | null;
  kimlikSeriNo?: string | null;
  anneAdi?: string | null;
  sirketTuru?: number | null;
  kimlikBelgeTuru?: number | null;
  kimlikDegistirmeNedeni?: string | null;
  kimlikBelgeData?: string | null;
  kimlikBelgeMime?: string | null;
  kimlikBelgeDosyaAdi?: string | null;
  dernekAmaci?: string | null;
  yetkiliKisiId?: number | null;
  yetkiliKisi?: string | null;
  cinsiyet?: string | null;
  kimlikKaynagi?: string | null;
  meslekUnvani?: string | null;
  calistigiKurum?: string | null;
  vekilTipi?: string | null;
  bankaHesabiId?: number | null;
  eBelgeNot?: string | null;
  kimlikGecerlilikTarihi?: string | null;
  masakListesindeVar?: boolean;
  bankaAciklama?: string | null;
  istatistikId?: number | null;
  istatistikKodu?: string | null;
  satirlar: SarrafFisSatiriItem[];
  odemeSatirlari: OdemeSatiriItem[];
}

/** F10 kaydının e-Belge sonucu (docs/NUMARATOR_YOL_HARITASI.md §5b) */
export interface SarrafF10Sonucu {
  tur: "EFatura" | "EArsiv" | "EGider" | "EIrsaliye" | null;
  uyari?: string;
}

export interface SaveSarrafFisPayload {
  /** F10: e-Fatura mükellefi sorgulanır, belge no doğru seriden asıl numara olur */
  f10?: boolean;
  sarrafFisiId?: number | null;
  vezneId: number;
  cariKartId?: number | null;
  tarih: string;
  saat?: string | null;
  fisNo?: string | null;
  seri?: string | null;
  seriNo?: string | null;
  belgeNo?: string | null;
  irsaliyeNo?: string | null;
  /** Fiş açıldığında kayıtta okunan belge no: Shift+F2 silmesi numarayı kaydırdıysa sunucu kayıtlı numarayı korur (docs/NUMARATOR_YOL_HARITASI.md §5d) */
  kayitliBelgeNo?: string | null;
  bankaAciklama?: string | null;
  tip: number;
  altinHasKuru: number;
  istatistikId?: number | null;
  istatistikKodu?: string | null;
  kdvOrani?: number | null;
  kdv?: number | null;
  /** e-Belge GİB kodu (805, 808, 230 …; docs/EBANKA_FATURALANDIRMA_YOL_HARITASI.md EF29) */
  istisnaKodu?: string | null;
  kisilikTipi?: number | null;
  uyrukId?: number | null;
  ulkeId?: number | null;
  pasaportNo?: string | null;
  hukukiYapiId?: number | null;
  vergiDairesiId?: number | null;
  vergiKimlikNo?: string | null;
  babaAdi?: string | null;
  adres?: string | null;
  ilceId?: number | null;
  postaKoduId?: number | null;
  ilId?: number | null;
  vekilTuru?: number | null;
  vekilKisilikTipi?: number | null;
  vekilAdi?: string | null;
  vekilKimlikNo?: string | null;
  eposta?: string | null;
  telefonNo?: string | null;
  meslekId?: number | null;
  dogumTarihi?: string | null;
  dogumYeri?: string | null;
  kimlikSeriNo?: string | null;
  anneAdi?: string | null;
  masakListesindeVar?: boolean;
  yetkiliKisiId?: number | null;
  sirketTuru?: number | null;
  kimlikGecerlilikTarihi?: string | null;
  kimlikBelgeTuru?: number | null;
  kimlikDegistirmeNedeni?: string | null;
  kimlikBelgeData?: string | null;
  kimlikBelgeMime?: string | null;
  kimlikBelgeDosyaAdi?: string | null;
  dernekAmaci?: string | null;
  yetkiliKisi?: string | null;
  cinsiyet?: string | null;
  kimlikKaynagi?: string | null;
  meslekUnvani?: string | null;
  calistigiKurum?: string | null;
  vekilTipi?: string | null;
  bankaHesabiId?: number | null;
  eBelgeNot?: string | null;
  belgeTuru?: number;
  unvan?: string | null;
  favoriParaId?: number | null;
  alisKuru?: number;
  satisKuru?: number;
  gumusHasKuru?: number;
  kullaniciId?: number;
  resetNumbers?: boolean;
  yazdirilanBelgeTipi?: number | null;
  satirlar: {
    satirId?: number | null;
    satirNo: number;
    urunId: number;
    miktar: number | string;
    milyem: number | string;
    hasGram: number | string;
    adet: number | string;
    iscilikiMiktari: number | string;
    iscilikHasGram: number | string;
    iscilikTutari?: number | string;
    iscilikKdvOrani?: number | string | null;
    iscilikKdvTutari?: number | string | null;
    aciklama?: string | null;
    iscilikHesaplamaSekli?: number | null;
    kur: number | string;
    tutar: number | string;
    urunTipi: number;
    karat?: number | null;
  }[];
  odemeSatirlari: {
    satirNo: number;
    islemeYeri?: number;
    odemeAraciTuru: number;
    cariKartId?: number | null;
    cariKod?: string | null;
    cariUnvan?: string | null;
    bankaId?: number | null;
    paraId?: number | null;
    paraKodu?: string | null;
    paraAdi?: string | null;
    adet?: number | string | null;
    miktar: number | string;
    milyem: number | string;
    hasGram: number | string;
    kur: number | string;
    tutar: number | string;
    degistirildi?: boolean;
  }[];
}

export interface UrunItem {
  id: number;
  paraId: number;
  kod: string;
  ad: string;
  gramaj?: number;
  hasOrani?: number;
  alisMilyem?: number;
  satisMilyem?: number;
  hasAlisKatsayisi?: number;
  hasSatisKatsayisi?: number;
  iscilik?: number;
  birim?: number;
  urunTipi?: number;
  alisFiyati?: number;
  satisFiyati?: number;
}

export interface VezneBakiyeItem {
  paraId: number;
  paraKodu: string;
  miktar: number;
}

export class SarrafFisService {
  static async getUrunler(forceRefresh: boolean = false): Promise<UrunItem[]> {
    if (forceRefresh) {
      FastLookupCache.invalidate("urunler");
    }
    return FastLookupCache.get("urunler", async () => {
      try {
        const res = await apiClient.get<any[]>("/para");
        if (res.data && res.data.length > 0) {
          return res.data.map((r: any) => ({
            id: Number(r.id || r.paraId),
            paraId: Number(r.id || r.paraId),
            kod: (r.kod || "").trim(),
            ad: (r.ad || "").trim(),
            gramaj: Number(r.gramaj) || 0,
            hasOrani: Number(r.hasOrani) || 0,
            hasAlisKatsayisi: Number(r.hasAlisKatsayisi) || 0,
            hasSatisKatsayisi: Number(r.hasSatisKatsayisi) || 0,
            alisMilyem: Number(r.alisMilyem) > 0 ? Number(r.alisMilyem) : (Number(r.hasAlisKatsayisi) > 0 ? Number(r.hasAlisKatsayisi) : 0),
            satisMilyem: Number(r.satisMilyem) > 0 ? Number(r.satisMilyem) : (Number(r.hasSatisKatsayisi) > 0 ? Number(r.hasSatisKatsayisi) : 0),
            iscilik: Number(r.iscilik) || 0,
            birim: Number(r.birim) || 0,
            urunTipi: Number(r.urunTipi) || 0,
          }));
        }
      } catch (err) {
        console.warn("getUrunler from /para failed, trying /sarraf-fis/urunler fallback:", err);
      }
      try {
        const res2 = await apiClient.get<any[]>("/sarraf-fis/urunler");
        return (res2.data || []).map((r: any) => ({
          id: Number(r.id || r.paraId),
          paraId: Number(r.id || r.paraId),
          kod: (r.kod || "").trim(),
          ad: (r.ad || "").trim(),
          gramaj: Number(r.gramaj) || 0,
          hasOrani: Number(r.hasOrani) || 0,
          hasAlisKatsayisi: Number(r.hasAlisKatsayisi) || 0,
          hasSatisKatsayisi: Number(r.hasSatisKatsayisi) || 0,
          alisMilyem: Number(r.alisMilyem) > 0 ? Number(r.alisMilyem) : (Number(r.hasAlisKatsayisi) > 0 ? Number(r.hasAlisKatsayisi) : 0),
          satisMilyem: Number(r.satisMilyem) > 0 ? Number(r.satisMilyem) : (Number(r.hasSatisKatsayisi) > 0 ? Number(r.hasSatisKatsayisi) : 0),
          iscilik: Number(r.iscilik) || 0,
          birim: Number(r.birim) || 0,
          urunTipi: Number(r.urunTipi) || 0,
        }));
      } catch (err2) {
        console.error("getUrunler failed on both endpoints:", err2);
        return [];
      }
    });
  }

  static async getVezneBakiye(vezneId: number): Promise<VezneBakiyeItem[]> {
    const res = await apiClient.get<VezneBakiyeItem[]>("/sarraf-fis/vezne-bakiye", { vezneId });
    return res.data || [];
  }

  /** Dürbün gelişmiş filtresi drb önekli parametrelerle gider (utils/fisDurbunFiltre.ts) */
  static async getFisList(params?: { search?: string; tip?: number; vezneId?: number; limit?: number; [durbun: string]: string | number | undefined }): Promise<SarrafFisListItem[]> {
    const res = await apiClient.get<SarrafFisListItem[]>("/sarraf-fis", params);
    return res.data || [];
  }

  static async getFisById(id: number): Promise<SarrafFisModel | null> {
    const res = await apiClient.get<SarrafFisModel>(`/sarraf-fis/${id}`);
    return res.data || null;
  }

  static async numaraKontrol(params: { seriNo?: string; belgeNo?: string; excludeId?: number | null }): Promise<{ exists: boolean; seriVar: boolean; belgeVar: boolean; mesaj: string }> {
    const query: Record<string, any> = {};
    if (params.seriNo) query.seriNo = params.seriNo;
    if (params.belgeNo) query.belgeNo = params.belgeNo;
    if (params.excludeId) query.excludeId = params.excludeId;
    const res = await apiClient.get<{ exists: boolean; seriVar: boolean; belgeVar: boolean; mesaj: string }>("/sarraf-fis/numara-kontrol", query);
    return res.data || { exists: false, seriVar: false, belgeVar: false, mesaj: "" };
  }

  /** hizliSatis: Hızlı Satış ekranından (Hızlı Satış (Sarraf) yetkisiyle kesilir; docs/SARRAF_GERI_BILDIRIM_1312.md K4) */
  static async saveFis(payload: SaveSarrafFisPayload, secenek?: { hizliSatis?: boolean }): Promise<{ sarrafFisiId: number; fisNo: string; seriNo?: string; belgeNo?: string; yeniKayit: boolean; belgeTuru?: number; eBelge?: SarrafF10Sonucu }> {
    const res = await apiClient.post<{ sarrafFisiId: number; fisNo: string; seriNo?: string; belgeNo?: string; yeniKayit: boolean; belgeTuru?: number; eBelge?: SarrafF10Sonucu }>(
      "/sarraf-fis",
      payload,
      // F1 / F10 kaydı ICE'ye mükellefiyeti (15 sn'ye kadar) ve serinin son numarasını (10 sn'ye kadar) sorar (docs/NUMARATOR_YOL_HARITASI.md
      // §5e). 15 sn'lik genel süre yetmez: ekran zaman aşımı deyip kasiyer yeniden kaydederse sunucuda kaydedilmiş fiş ikinci kez kesilir
      { timeoutMs: 60_000, ...(secenek?.hizliSatis ? { params: { hizli: "sarraf" } } : {}) }
    );
    notifyVezneBakiyeChanged({ type: "sarraf", id: res.data?.sarrafFisiId });
    return res.data!;
  }

  /** Döner: silmede "iade bekliyor" işaretlenen POS çekimleri (POS K14) */
  /**
   * Fişi iptal eder (sarraf fişleri silinmez; docs/EBELGE_IPTAL_YOL_HARITASI.md K8). Gönderilmiş e-Arşiv'in iptali önce GİB'e
   * bildirilir; `iptal` false dönerse sonuç bekleniyordur, kabul edilince fiş kendiliğinden iptal edilir.
   */
  static async iptalFis(id: number): Promise<KuyumIptalSonucu> {
    const res = await apiClient.post<KuyumIptalSonucu>(`/sarraf-fis/${id}/iptal`);
    notifyVezneBakiyeChanged({ type: "sarraf_iptal", id });
    const d: any = res?.data || {};
    return {
      iptal: Boolean(d.iptal),
      ebelgeIptal: d.ebelgeIptal || { durum: "YOK", mesaj: res?.message || "", belgeSayisi: 0 },
      iadeBekleyenAdet: Number(d.iadeBekleyenAdet) || 0,
      iadeBekleyenTutar: Number(d.iadeBekleyenTutar) || 0,
    };
  }

  /** Henüz GİB'e gönderilmemiş iptal sarraf fişini tekrar normal (aktif) fişe çevirir */
  static async iptaliGeriAl(id: number): Promise<{ message: string }> {
    const res = await apiClient.post<any>(`/sarraf-fis/${id}/iptal-geri-al`);
    notifyVezneBakiyeChanged({ type: "sarraf", id });
    return { message: String(res?.message || "Fiş iptali geri alındı; fiş tekrar normal duruma çevrildi.") };
  }

  /**
   * Shift+F2 (docs/NUMARATOR_YOL_HARITASI.md §5d): GİB'e gitmemiş fişi kalıcı siler; fişin GİB numarasından sonraki gönderilmemiş
   * fişlerin numarası birer geri kayar. Gönderilmiş fiş sunucuda reddedilir (Fişi İptal Et kullanılır).
   */
  static async silFis(id: number): Promise<SarrafSilmeSonucu> {
    const res = await apiClient.post<SarrafSilmeSonucu>(`/sarraf-fis/${id}/sil`);
    notifyVezneBakiyeChanged({ type: "sarraf", id });
    const d: any = res?.data || {};
    return {
      mesaj: String(d.mesaj || res?.message || "Fiş silindi."),
      kayanAdet: Array.isArray(d.numara?.kayanlar) ? d.numara.kayanlar.length : 0,
      numaraKaydirilamadi: ["HATA", "GIB_SIRASI", "NUMARA_KULLANIMDA", "GONDERILMIS_FIS", "AKTARILMIS_FIS"].includes(String(d.numara?.durum || "")),
      iadeBekleyenAdet: Number(d.iadeBekleyenAdet) || 0,
      iadeBekleyenTutar: Number(d.iadeBekleyenTutar) || 0,
    };
  }

  static async saveDetay(id: number, payload: Partial<SaveSarrafFisPayload>): Promise<void> {
    await apiClient.put(`/sarraf-fis/${id}/detay`, payload);
  }

  static async getUserVezneId(kullaniciId: number): Promise<number | null> {
    const res = await apiClient.get<{ vezneId: number | null }>("/sarraf-fis/user-vezne", { kullaniciId });
    return res.data?.vezneId ?? null;
  }
}
