/** Piyasa panosu ortak tipleri. Kaynak = fiyat çekilen bir site (Kapalıçarşı, Özbağ …). */

export type GrupKodu = "doviz" | "parite" | "altin" | "sarrafiye" | "gumus" | "kulce" | "iscilik" | "merkez";

/** "alis-satis": iki kolon. "yeni-eski": işçilik tablosu gibi yeni alış/satış + eski alış/satış. */
export type GrupTuru = "alis-satis" | "yeni-eski";

export type Yon = "yukari" | "asagi" | null;

export interface FiyatSatiri {
  /** Kaynak içinde tekil kod (sitenin kendi kodu) */
  kod: string;
  /** Sitede göründüğü ad */
  ad: string;
  altAd?: string;
  alis: number | null;
  satis: number | null;
  /** Yalnız "yeni-eski" gruplarda */
  eskiAlis?: number | null;
  eskiSatis?: number | null;
  /** Günlük % değişim (kaynak veriyorsa) */
  degisim?: number | null;
  ondalik: number;
  /** Kaynaktaki son güncelleme saati (SS:DD) */
  zaman?: string | null;
  /** Kaynaklar arası karşılaştırma için ortak kod (HAS, USDTRY, CEYREK_YENI …) */
  ortakKod?: string;
  /** Son değişimin yönü — servis doldurur */
  yon?: Yon;
}

export interface FiyatGrubu {
  kod: GrupKodu;
  baslik: string;
  tur: GrupTuru;
  satirlar: FiyatSatiri[];
}

export type KaynakDurumKodu = "canli" | "bekliyor" | "kopuk";

export interface KaynakAnlik {
  kod: string;
  ad: string;
  site: string;
  durum: KaynakDurumKodu;
  /** ISO; en son başarılı veri */
  sonGuncelleme: string | null;
  hata: string | null;
  gruplar: FiyatGrubu[];
}

/** Kaynak denetiminin bir site için beklediği görünüm (denetimTaban.ts, piyasa-taban-uret ile üretilir) */
export interface KaynakTabani {
  /** Her örnekte gelen ortak kodlar — biri kaybolursa "beklenen kalem yok" */
  ortak: string[];
  /** Görülmüş tüm satır kodları — dışında bir satır gelirse "yeni kalem" */
  satir: string[];
  /** Sitenin bildirdiği yenileme aralığı (sn), varsa */
  aralikSn?: number;
}

/** Sitenin hâlâ gönderdiği ama günlerdir güncellemediği için gösterilmeyen kalem (Kapalıçarşı NOK/SEK) */
export interface BayatKalem {
  kod: string;
  ad: string;
  ortakKod?: string;
  /** Sitenin bildirdiği son güncelleme, ISO */
  sonGuncelleme: string;
}

export interface PiyasaKaynagi {
  readonly kod: string;
  readonly ad: string;
  readonly site: string;
  /** Sitenin kendi bildirdiği yenileme aralığı (sn) — yalnız bunu veren kaynaklarda (Didim `poll`); kaynak denetimi izler */
  readonly bildirilenAralikSn?: number | null;
  baslat(): void;
  durdur(): void;
  anlik(): KaynakAnlik;
  /** Bayat olduğu için atılan kalemler — yalnız satır başına tarih veren kaynaklarda; kaynak denetimi "eksik" saymaz */
  bayatKalemler?(): BayatKalem[];
}
