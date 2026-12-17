import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { logger } from "../utils/logger.js";
import { ApiError } from "../utils/ApiError.js";
import { CARI_HAREKET_KOLONLARI, belgeTablolari, cariHareketleriSql } from "../services/rapor/kaynak.js";

export interface TodvzCariKartEntity {
  CARI_KART_ID: number;
  KOD: string;
  AD: string;
  KISILIK_TIPI: number;
  YETKILI_KISI: string | null;
  VERGI_DAIRESI_ID: number | null;
  VERGI_KIMLIK_NO: string | null;
  BABA_ADI: string | null;
  ADRES: string | null;
  POSTA_KODU_ID: number | null;
  ILCE_ID: number | null;
  IL_ID: number | null;
  TELEFON: string | null;
  UYRUK_ID: number | null;
  ULKE_ID: number | null;
  HUKUKI_YAPI_ID: number | null;
  VEKIL_TURU: number | null;
  VEKIL_KISILIK_TIPI: number | null;
  VEKIL_ADI: string | null;
  VEKIL_KIMLIK_NO: string | null;
  PASAPORT_NO: string | null;
  ALIS_ISTATISTIK_ID: number | null;
  SATIS_ISTATISTIK_ID: number | null;
  ARBITRAJ_ALIS_ISTATISTIK_ID: number | null;
  ARBITRAJ_SATIS_ISTATISTIK_ID: number | null;
  EPOSTA: string | null;
  BANKA_HESABI_ID: number | null;
  ANNE_ADI: string | null;
  KIMLIK_SERI_NO: string | null;
  DOGUM_TARIHI: Date | null;
  DOGUM_YERI: string | null;
  KARA_LISTEDE: boolean | null;
  SEKTOR_ID: number | null;
  MESLEK_ID: number | null;
  KIMLIK_GECERLILIK_TARIHI: Date | null;
  FAALIYET_BELGESI_ALINDI: boolean | null;
  VERGI_LEVHASI_ALINDI: boolean | null;
  IMZA_SIRKULERI_ALINDI: boolean | null;
  IMZA_SIRKU_GECERLILIK_TARIHI: Date | null;
  YETKILI_KIMLIK_NO: string | null;
  YETKILI_KMLK_GECERLIK_TARIH: Date | null;
  FILTRE: string | null;
  CARI_BAKIYE_SINIRI: number | null;
  SIRKET_TURU: number | null;
  KIMLIK_BELGE_TURU: number | null;
  DERNEK_AMACI: string | null;
  YETKILI_KISI_ID: number | null;
  FAVORI_PARA_ID: number | null;
  WHATSAPP_ADI: string | null;
  E_FATURA_POSTA_KUTUSU: string | null;
  E_IRSALIYE_POSTA_KUTUSU: string | null;
  ISLEM_GOSTERME_GUN_SAYISI?: number | null;
  MILYEM?: number | null;
  ISCILIK_MILYEM?: number | null;
  MILYEM_AYARLARI?: string | null;
  KIMLIK_DEGISTIRME_NEDENI?: string | null;
  KIMLIK_BELGE_DATA?: Buffer | null;
  KIMLIK_BELGE_MIME?: string | null;
  KIMLIK_BELGE_DOSYA_ADI?: string | null;
}

export interface CariKartModel {
  id: number;
  kod: string;
  ad: string;
  kisilikTipi: number;
  yetkiliKisi: string | null;
  vergiDairesiId: number | null;
  vergiKimlikNo: string | null;
  babaAdi: string | null;
  adres: string | null;
  postaKoduId: number | null;
  ilceId: number | null;
  ilId: number | null;
  telefon: string | null;
  uyrukId: number | null;
  ulkeId: number | null;
  hukukiYapiId: number | null;
  vekilTuru: number | null;
  vekilKisilikTipi: number | null;
  vekilAdi: string | null;
  vekilKimlikNo: string | null;
  pasaportNo: string | null;
  alisIstatistikId: number | null;
  satisIstatistikId: number | null;
  arbitrajAlisIstatistikId: number | null;
  arbitrajSatisIstatistikId: number | null;
  eposta: string | null;
  bankaHesabiId: number | null;
  anneAdi: string | null;
  kimlikSeriNo: string | null;
  dogumTarihi: string | null;
  dogumYeri: string | null;
  karaListede: boolean;
  sektorId: number | null;
  meslekId: number | null;
  kimlikGecerlilikTarihi: string | null;
  faaliyetBelgesiAlindi: boolean;
  vergiLevhasiAlindi: boolean;
  imzaSirkuleriAlindi: boolean;
  imzaSirkuGecerlilikTarihi: string | null;
  yetkiliKimlikNo: string | null;
  yetkiliKmlkGecerlikTarih: string | null;
  filtre: string | null;
  cariBakiyeSiniri: number | null;
  sirketTuru: number | null;
  kimlikBelgeTuru: number | null;
  dernekAmaci: string | null;
  yetkiliKisiId: number | null;
  favoriParaId: number | null;
  whatsappAdi: string | null;
  eFaturaPostaKutusu: string | null;
  eIrsaliyePostaKutusu: string | null;
  islemGostermeGunSayisi?: number | null;
  milyem?: number | null;
  iscilikMilyem?: number | null;
  milyemAyarlari?: Array<{
    paraId: number;
    kod: string;
    alisMilyem?: string | number | null;
    alisIscilikMilyem?: string | number | null;
    satisMilyem?: string | number | null;
    satisIscilikMilyem?: string | number | null;
  }> | null;
  kimlikDegistirmeNedeni?: string | null;
  kimlikBelgeData?: string | null;
  kimlikBelgeMime?: string | null;
  kimlikBelgeDosyaAdi?: string | null;
  fotografId?: number | null;
  fotograf?: any;
  borcBakiye?: number;
  alacakBakiye?: number;
  netBakiye?: number;
  bakiyeYon?: "B" | "A" | "-";
  hasBakiye?: number;
  hasYon?: "B" | "A" | "-";
  bakiyeOzet?: string;
}

export interface CariKartInputDto {
  kod: string;
  ad: string;
  kisilikTipi?: number;
  yetkiliKisi?: string | null;
  vergiDairesiId?: number | null;
  vergiKimlikNo?: string | null;
  babaAdi?: string | null;
  adres?: string | null;
  postaKoduId?: number | null;
  ilceId?: number | null;
  ilceAdi?: string | null;
  ilId?: number | null;
  ilAdi?: string | null;
  telefon?: string | null;
  uyrukId?: number | null;
  ulkeId?: number | null;
  hukukiYapiId?: number | null;
  vekilTuru?: number | null;
  vekilKisilikTipi?: number | null;
  vekilAdi?: string | null;
  vekilKimlikNo?: string | null;
  pasaportNo?: string | null;
  alisIstatistikId?: number | null;
  satisIstatistikId?: number | null;
  arbitrajAlisIstatistikId?: number | null;
  arbitrajSatisIstatistikId?: number | null;
  eposta?: string | null;
  bankaHesabiId?: number | null;
  anneAdi?: string | null;
  kimlikSeriNo?: string | null;
  dogumTarihi?: string | null;
  dogumYeri?: string | null;
  karaListede?: boolean;
  sektorId?: number | null;
  meslekId?: number | null;
  kimlikGecerlilikTarihi?: string | null;
  faaliyetBelgesiAlindi?: boolean;
  vergiLevhasiAlindi?: boolean;
  imzaSirkuleriAlindi?: boolean;
  imzaSirkuGecerlilikTarihi?: string | null;
  yetkiliKimlikNo?: string | null;
  yetkiliKmlkGecerlikTarih?: string | null;
  filtre?: string | null;
  cariBakiyeSiniri?: number | null;
  sirketTuru?: number | null;
  kimlikBelgeTuru?: number | null;
  dernekAmaci?: string | null;
  yetkiliKisiId?: number | null;
  favoriParaId?: number | null;
  whatsappAdi?: string | null;
  eFaturaPostaKutusu?: string | null;
  eIrsaliyePostaKutusu?: string | null;
  islemGostermeGunSayisi?: number | null;
  milyem?: number | null;
  iscilikMilyem?: number | null;
  milyemAyarlari?: Array<{
    paraId: number;
    kod: string;
    alisMilyem?: string | number | null;
    alisIscilikMilyem?: string | number | null;
    satisMilyem?: string | number | null;
    satisIscilikMilyem?: string | number | null;
  }> | null;
  kimlikDegistirmeNedeni?: string | null;
  kimlikBelgeData?: string | null;
  kimlikBelgeMime?: string | null;
  kimlikBelgeDosyaAdi?: string | null;
  fotografId?: number | null;
  fotografData?: {
    base64: string;
    belgeTuru?: number;
    dosyaAdi?: string;
    mimeTipi?: string;
  };
}

const toInt = (val: any): number | null => {
  if (val === undefined || val === null || val === "") return null;
  const p = parseInt(String(val), 10);
  return isNaN(p) ? null : p;
};

const toFloat = (val: any): number | null => {
  if (val === undefined || val === null || val === "") return null;
  const p = parseFloat(String(val));
  return isNaN(p) ? null : p;
};

const toDateOrNull = (val: any): Date | null => {
  if (!val) return null;
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
};

const formatDateStr = (d: Date | null | undefined): string | null => {
  if (!d) return null;
  try {
    return new Date(d).toISOString().split("T")[0];
  } catch {
    return null;
  }
};

export class CariSqlRepository {
  private static mapEntityToModel(entity: TodvzCariKartEntity): CariKartModel {
    return {
      id: entity.CARI_KART_ID,
      kod: (entity.KOD || "").trim(),
      ad: (entity.AD || "").trim(),
      kisilikTipi: entity.KISILIK_TIPI ?? 1,
      yetkiliKisi: entity.YETKILI_KISI ? entity.YETKILI_KISI.trim() : null,
      vergiDairesiId: entity.VERGI_DAIRESI_ID ?? null,
      vergiKimlikNo: entity.VERGI_KIMLIK_NO ? entity.VERGI_KIMLIK_NO.trim() : null,
      babaAdi: entity.BABA_ADI ? entity.BABA_ADI.trim() : null,
      adres: entity.ADRES ? entity.ADRES.trim() : null,
      postaKoduId: entity.POSTA_KODU_ID ?? null,
      ilceId: entity.ILCE_ID ?? null,
      ilId: entity.IL_ID ?? null,
      telefon: entity.TELEFON ? entity.TELEFON.trim() : null,
      uyrukId: entity.UYRUK_ID ?? null,
      ulkeId: entity.ULKE_ID ?? null,
      hukukiYapiId: entity.HUKUKI_YAPI_ID ?? null,
      vekilTuru: entity.VEKIL_TURU ?? null,
      vekilKisilikTipi: entity.VEKIL_KISILIK_TIPI ?? null,
      vekilAdi: entity.VEKIL_ADI ? entity.VEKIL_ADI.trim() : null,
      vekilKimlikNo: entity.VEKIL_KIMLIK_NO ? entity.VEKIL_KIMLIK_NO.trim() : null,
      pasaportNo: entity.PASAPORT_NO ? entity.PASAPORT_NO.trim() : null,
      alisIstatistikId: entity.ALIS_ISTATISTIK_ID ?? null,
      satisIstatistikId: entity.SATIS_ISTATISTIK_ID ?? null,
      arbitrajAlisIstatistikId: entity.ARBITRAJ_ALIS_ISTATISTIK_ID ?? null,
      arbitrajSatisIstatistikId: entity.ARBITRAJ_SATIS_ISTATISTIK_ID ?? null,
      eposta: entity.EPOSTA ? entity.EPOSTA.trim() : null,
      bankaHesabiId: entity.BANKA_HESABI_ID ?? null,
      anneAdi: entity.ANNE_ADI ? entity.ANNE_ADI.trim() : null,
      kimlikSeriNo: entity.KIMLIK_SERI_NO ? entity.KIMLIK_SERI_NO.trim() : null,
      dogumTarihi: formatDateStr(entity.DOGUM_TARIHI),
      dogumYeri: entity.DOGUM_YERI ? entity.DOGUM_YERI.trim() : null,
      karaListede: !!entity.KARA_LISTEDE,
      sektorId: entity.SEKTOR_ID ?? null,
      meslekId: entity.MESLEK_ID ?? null,
      kimlikGecerlilikTarihi: formatDateStr(entity.KIMLIK_GECERLILIK_TARIHI),
      faaliyetBelgesiAlindi: !!entity.FAALIYET_BELGESI_ALINDI,
      vergiLevhasiAlindi: !!entity.VERGI_LEVHASI_ALINDI,
      imzaSirkuleriAlindi: !!entity.IMZA_SIRKULERI_ALINDI,
      imzaSirkuGecerlilikTarihi: formatDateStr(entity.IMZA_SIRKU_GECERLILIK_TARIHI),
      yetkiliKimlikNo: entity.YETKILI_KIMLIK_NO ? entity.YETKILI_KIMLIK_NO.trim() : null,
      yetkiliKmlkGecerlikTarih: formatDateStr(entity.YETKILI_KMLK_GECERLIK_TARIH),
      filtre: entity.FILTRE ? entity.FILTRE.trim() : null,
      cariBakiyeSiniri: entity.CARI_BAKIYE_SINIRI ?? null,
      sirketTuru: entity.SIRKET_TURU ?? null,
      kimlikBelgeTuru: entity.KIMLIK_BELGE_TURU ?? null,
      dernekAmaci: entity.DERNEK_AMACI ? entity.DERNEK_AMACI.trim() : null,
      yetkiliKisiId: entity.YETKILI_KISI_ID ?? null,
      favoriParaId: entity.FAVORI_PARA_ID ?? null,
      whatsappAdi: entity.WHATSAPP_ADI ? entity.WHATSAPP_ADI.trim() : null,
      eFaturaPostaKutusu: entity.E_FATURA_POSTA_KUTUSU ? entity.E_FATURA_POSTA_KUTUSU.trim() : null,
      eIrsaliyePostaKutusu: entity.E_IRSALIYE_POSTA_KUTUSU ? entity.E_IRSALIYE_POSTA_KUTUSU.trim() : null,
      islemGostermeGunSayisi: entity.ISLEM_GOSTERME_GUN_SAYISI ?? 0,
      milyem: entity.MILYEM !== undefined && entity.MILYEM !== null ? Number(entity.MILYEM) : null,
      iscilikMilyem: entity.ISCILIK_MILYEM !== undefined && entity.ISCILIK_MILYEM !== null ? Number(entity.ISCILIK_MILYEM) : null,
      milyemAyarlari: (() => {
        if (!entity.MILYEM_AYARLARI) return [];
        try {
          const parsed = JSON.parse(entity.MILYEM_AYARLARI);
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      })(),
      kimlikDegistirmeNedeni: entity.KIMLIK_DEGISTIRME_NEDENI || null,
      kimlikBelgeData: entity.KIMLIK_BELGE_DATA
        ? `data:${entity.KIMLIK_BELGE_MIME || "application/octet-stream"};base64,${
            Buffer.isBuffer(entity.KIMLIK_BELGE_DATA)
              ? entity.KIMLIK_BELGE_DATA.toString("base64")
              : Buffer.from(entity.KIMLIK_BELGE_DATA as any).toString("base64")
          }`
        : null,
      kimlikBelgeMime: entity.KIMLIK_BELGE_MIME || null,
      kimlikBelgeDosyaAdi: entity.KIMLIK_BELGE_DOSYA_ADI || null,
    };
  }

  private static readonly ensuredMilyemPools = new WeakMap<sql.ConnectionPool, Promise<void>>();

  private static async ensureMilyemColumns(pool: sql.ConnectionPool): Promise<void> {
    let pending = CariSqlRepository.ensuredMilyemPools.get(pool);
    if (!pending) {
      pending = pool
        .request()
        .query(`
          IF COL_LENGTH('dbo.TODVZ_CARI_KART', 'MILYEM') IS NULL
            ALTER TABLE [dbo].[TODVZ_CARI_KART] ADD [MILYEM] FLOAT NULL;
          IF COL_LENGTH('dbo.TODVZ_CARI_KART', 'ISCILIK_MILYEM') IS NULL
            ALTER TABLE [dbo].[TODVZ_CARI_KART] ADD [ISCILIK_MILYEM] FLOAT NULL;
          IF COL_LENGTH('dbo.TODVZ_CARI_KART', 'MILYEM_AYARLARI') IS NULL
            ALTER TABLE [dbo].[TODVZ_CARI_KART] ADD [MILYEM_AYARLARI] NVARCHAR(MAX) NULL;
        `)
        .then(() => undefined)
        .catch((err) => {
          CariSqlRepository.ensuredMilyemPools.delete(pool);
          logger.warn("[CariSqlRepository.ensureMilyemColumns] Warning:", err);
        });
      CariSqlRepository.ensuredMilyemPools.set(pool, pending);
    }
    return pending;
  }

  public static async findAll(
    dbContext?: { dbServer?: string; dbName?: string },
    filter?: { userId?: number; cariSinirlamaTipi?: number; isSysAdmin?: boolean }
  ): Promise<CariKartModel[]> {
    try {
      const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
      await CariSqlRepository.ensureMilyemColumns(pool);
      let whereClause = "WHERE 1=1";
      const request = pool.request();

      if (!filter?.isSysAdmin && filter?.userId && filter?.cariSinirlamaTipi === 1) {
        // İzin verilen cariler: yalnızca atananlar
        whereClause += ` AND [CARI_KART_ID] IN (SELECT CARI_KART_ID FROM [dbo].[TODVZ_KULLANICI_CARI] WITH (NOLOCK) WHERE KULLANICI_ID = @uId)`;
        request.input("uId", sql.Int, filter.userId);
      } else if (!filter?.isSysAdmin && filter?.userId && filter?.cariSinirlamaTipi === 2) {
        // Yasaklanan cariler: atananlar hariç
        whereClause += ` AND [CARI_KART_ID] NOT IN (SELECT CARI_KART_ID FROM [dbo].[TODVZ_KULLANICI_CARI] WITH (NOLOCK) WHERE KULLANICI_ID = @uId)`;
        request.input("uId", sql.Int, filter.userId);
      }

      const query = `
        SELECT 
          [CARI_KART_ID], [KOD], [AD], [KISILIK_TIPI], [YETKILI_KISI], [VERGI_DAIRESI_ID],
          [VERGI_KIMLIK_NO], [BABA_ADI], [ADRES], [POSTA_KODU_ID], [ILCE_ID], [IL_ID],
          [TELEFON], [UYRUK_ID], [ULKE_ID], [HUKUKI_YAPI_ID], [VEKIL_TURU], [VEKIL_KISILIK_TIPI],
          [VEKIL_ADI], [VEKIL_KIMLIK_NO], [PASAPORT_NO], [ALIS_ISTATISTIK_ID], [SATIS_ISTATISTIK_ID],
          [ARBITRAJ_ALIS_ISTATISTIK_ID], [ARBITRAJ_SATIS_ISTATISTIK_ID], [EPOSTA], [BANKA_HESABI_ID],
          [ANNE_ADI], [KIMLIK_SERI_NO], [DOGUM_TARIHI], [DOGUM_YERI], [KARA_LISTEDE],
          [SEKTOR_ID], [MESLEK_ID], [KIMLIK_GECERLILIK_TARIHI], [FAALIYET_BELGESI_ALINDI],
          [VERGI_LEVHASI_ALINDI], [IMZA_SIRKULERI_ALINDI], [IMZA_SIRKU_GECERLILIK_TARIHI],
          [YETKILI_KIMLIK_NO], [YETKILI_KMLK_GECERLIK_TARIH], [FILTRE], [CARI_BAKIYE_SINIRI],
          [SIRKET_TURU], [KIMLIK_BELGE_TURU], [DERNEK_AMACI], [YETKILI_KISI_ID],
          [FAVORI_PARA_ID], [WHATSAPP_ADI], [E_FATURA_POSTA_KUTUSU], [E_IRSALIYE_POSTA_KUTUSU],
          [ISLEM_GOSTERME_GUN_SAYISI], [MILYEM], [ISCILIK_MILYEM], [MILYEM_AYARLARI],
          [KIMLIK_DEGISTIRME_NEDENI], [KIMLIK_BELGE_DATA], [KIMLIK_BELGE_MIME], [KIMLIK_BELGE_DOSYA_ADI]
        FROM [dbo].[TODVZ_CARI_KART] WITH (NOLOCK)
        ${whereClause}
        ORDER BY [CARI_KART_ID] ASC;
      `;
      const result = await request.query<TodvzCariKartEntity>(query);
      const list = result.recordset.map(CariSqlRepository.mapEntityToModel);

      if (list.length === 0) return [];

      await CariSqlRepository.bakiyeleriEkle(pool, list);
      return list;
    } catch (error) {
      logger.error("CariSqlRepository.findAll error:", error);
      throw error;
    }
  }

  /**
   * Dürbün / müşteri seçimi araması (GET /cari/ara): yalnız eşleşen ilk `limit` kart ve yalnız onların bakiyesi. Bütün liste (GET /cari) RARE'de
   * 18.993 kart, 23 MB'tı; her seçim penceresi onu bekliyordu (cari arama "İstek zaman aşımına uğradı (15000ms)", 15.12.2026).
   * Arama ön yüzdeki dürbünle aynı: boşlukla ayrılmış her parça kod / ünvan / VKN-TCKN / telefon / yetkili / pasaport / adresin birinde geçmeli;
   * büyük-küçük harf Türkçe kuralıyla (i-İ, ı-I) — kolon harf düzeni ne olursa olsun Turkish_CI_AS'a çevrilir. Sıra: kod ya da VKN birebir,
   * ünvanı aramayla başlayanlar, sonra ünvan. Cari sınırlaması (İzin verilen / Yasaklanan cariler) GET /cari ile aynı.
   */
  public static async ara(
    dbContext: { dbServer?: string; dbName?: string } | undefined,
    filter: { userId?: number; cariSinirlamaTipi?: number; isSysAdmin?: boolean } | undefined,
    secenek: { arama?: string; limit?: number; alan?: "hepsi" | "kod" | "unvan" | "vkn" }
  ): Promise<{ kayitlar: CariKartModel[]; toplam: number; limit: number }> {
    const limit = Math.min(Math.max(Math.trunc(Number(secenek.limit) || 50), 1), 200);
    const arama = String(secenek.arama ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    const parcalar = arama ? [...new Set(arama.split(" "))].slice(0, 8) : [];
    const kacis = (s: string) => s.replace(/[\\%_[]/g, (h) => "\\" + h);
    // Her kolon ayrı ayrı Turkish_CI_AS'a çevrilir: kolonların harf düzeni farklıysa (eski programdan gelen veritabanı) birleştirme çakışmasın
    const yazi = (kolon: string) => `ISNULL(CAST(RTRIM(C.[${kolon}]) AS nvarchar(400)) COLLATE Turkish_CI_AS, N'')`;
    const alanlar = { kod: ["KOD"], unvan: ["AD"], vkn: ["VERGI_KIMLIK_NO", "PASAPORT_NO"], hepsi: ["KOD", "AD", "VERGI_KIMLIK_NO", "TELEFON", "YETKILI_KISI", "PASAPORT_NO", "ADRES"] }[secenek.alan || "hepsi"]
      || ["KOD", "AD", "VERGI_KIMLIK_NO", "TELEFON", "YETKILI_KISI", "PASAPORT_NO", "ADRES"];
    try {
      const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
      await CariSqlRepository.ensureMilyemColumns(pool);
      const request = pool.request();
      request.input("limit", sql.Int, limit);
      request.input("tam", sql.NVarChar(200), arama);
      request.input("bas", sql.NVarChar(210), kacis(arama) + "%");
      let kosul = CariSqlRepository.sinirlamaKosulu(request, filter);
      parcalar.forEach((p, i) => {
        request.input(`k${i}`, sql.NVarChar(210), `%${kacis(p)}%`);
        kosul += ` AND M.METIN LIKE @k${i} ESCAPE '\\'`;
      });
      // Önce yalnız dar kolonlarla (kimlik, sıra, ad) ilk `limit` eşleşme seçilir, geniş kolonlar sonra bu kimliklerle okunur: bütün kolonlar
      // (KIMLIK_BELGE_DATA dahil) sıralamaya girince sorgu ~134 MB bellek ayırtıyor (kullandığı 6 MB), eşzamanlı aramada RESOURCE_SEMAPHORE'da
      // 10 sn bekliyordu (yerel ölçüm 15.12.2026; SQL Express'in belleği az).
      const result = await request.query<TodvzCariKartEntity & { TOPLAM_ESLESEN: number }>(`
        ;WITH E AS (
          SELECT C.[CARI_KART_ID] AS [ID], C.[AD] AS [AD], COUNT(*) OVER () AS [TOPLAM_ESLESEN],
            CASE WHEN @tam = N'' THEN 2
                 WHEN RTRIM(C.[KOD]) COLLATE Turkish_CI_AS = @tam OR RTRIM(ISNULL(C.[VERGI_KIMLIK_NO], '')) COLLATE Turkish_CI_AS = @tam THEN 0
                 WHEN CAST(ISNULL(C.[AD], '') AS nvarchar(400)) COLLATE Turkish_CI_AS LIKE @bas ESCAPE '\\' THEN 1 ELSE 2 END AS [SIRA]
          FROM [dbo].[TODVZ_CARI_KART] C WITH (NOLOCK)
          CROSS APPLY (SELECT CAST(${alanlar.map(yazi).join(" + N' ' + ")} AS nvarchar(2000)) COLLATE Turkish_CI_AS AS METIN) M
          WHERE 1=1${kosul}
        ), S AS (
          SELECT TOP (@limit) [ID], [AD], [SIRA], [TOPLAM_ESLESEN] FROM E ORDER BY [SIRA], [AD], [ID]
        )
        SELECT
          C.[CARI_KART_ID], C.[KOD], C.[AD], C.[KISILIK_TIPI], C.[YETKILI_KISI], C.[VERGI_DAIRESI_ID],
          C.[VERGI_KIMLIK_NO], C.[BABA_ADI], C.[ADRES], C.[POSTA_KODU_ID], C.[ILCE_ID], C.[IL_ID],
          C.[TELEFON], C.[UYRUK_ID], C.[ULKE_ID], C.[HUKUKI_YAPI_ID], C.[VEKIL_TURU], C.[VEKIL_KISILIK_TIPI],
          C.[VEKIL_ADI], C.[VEKIL_KIMLIK_NO], C.[PASAPORT_NO], C.[ALIS_ISTATISTIK_ID], C.[SATIS_ISTATISTIK_ID],
          C.[ARBITRAJ_ALIS_ISTATISTIK_ID], C.[ARBITRAJ_SATIS_ISTATISTIK_ID], C.[EPOSTA], C.[BANKA_HESABI_ID],
          C.[ANNE_ADI], C.[KIMLIK_SERI_NO], C.[DOGUM_TARIHI], C.[DOGUM_YERI], C.[KARA_LISTEDE],
          C.[SEKTOR_ID], C.[MESLEK_ID], C.[KIMLIK_GECERLILIK_TARIHI], C.[FAALIYET_BELGESI_ALINDI],
          C.[VERGI_LEVHASI_ALINDI], C.[IMZA_SIRKULERI_ALINDI], C.[IMZA_SIRKU_GECERLILIK_TARIHI],
          C.[YETKILI_KIMLIK_NO], C.[YETKILI_KMLK_GECERLIK_TARIH], C.[FILTRE], C.[CARI_BAKIYE_SINIRI],
          C.[SIRKET_TURU], C.[KIMLIK_BELGE_TURU], C.[DERNEK_AMACI], C.[YETKILI_KISI_ID],
          C.[FAVORI_PARA_ID], C.[WHATSAPP_ADI], C.[E_FATURA_POSTA_KUTUSU], C.[E_IRSALIYE_POSTA_KUTUSU],
          C.[ISLEM_GOSTERME_GUN_SAYISI], C.[MILYEM], C.[ISCILIK_MILYEM], C.[MILYEM_AYARLARI],
          C.[KIMLIK_DEGISTIRME_NEDENI], C.[KIMLIK_BELGE_DATA], C.[KIMLIK_BELGE_MIME], C.[KIMLIK_BELGE_DOSYA_ADI],
          S.[TOPLAM_ESLESEN]
        FROM S INNER JOIN [dbo].[TODVZ_CARI_KART] C WITH (NOLOCK) ON C.[CARI_KART_ID] = S.[ID]
        ORDER BY S.[SIRA], S.[AD], S.[ID];
      `);
      const satirlar = result.recordset || [];
      const kayitlar = satirlar.map(CariSqlRepository.mapEntityToModel);
      await CariSqlRepository.bakiyeleriEkle(pool, kayitlar, kayitlar.map((k) => k.id));
      return { kayitlar, toplam: satirlar.length ? Number(satirlar[0].TOPLAM_ESLESEN) || satirlar.length : 0, limit };
    } catch (error) {
      logger.error("CariSqlRepository.ara error:", error);
      throw error;
    }
  }

  /** Kullanıcının cari sınırlaması (göç 031) için WHERE eki; yönetici muaf. GET /cari ve GET /cari/ara ortak. */
  private static sinirlamaKosulu(request: sql.Request, filter?: { userId?: number; cariSinirlamaTipi?: number; isSysAdmin?: boolean }): string {
    if (filter?.isSysAdmin || !filter?.userId || (filter.cariSinirlamaTipi !== 1 && filter.cariSinirlamaTipi !== 2)) return "";
    request.input("uId", sql.Int, filter.userId);
    return ` AND C.[CARI_KART_ID] ${filter.cariSinirlamaTipi === 1 ? "IN" : "NOT IN"} (SELECT CARI_KART_ID FROM [dbo].[TODVZ_KULLANICI_CARI] WITH (NOLOCK) WHERE KULLANICI_ID = @uId)`;
  }

  /**
   * Kartlara bakiye alanlarını yazar (borç / alacak / net / has / özet). `idler` verilirse yalnız o cariler hesaplanır.
   * Bakiye sorgusu bütün belge tablolarını (cari hareket, döviz fişi, dekont, sarraf, perakende / ticari) tarar; READ COMMITTED'da o an kaydedilmekte olan
   * TEK bir fişin satır kilidi bütün listeyi sorgu süre aşımına (30 sn) kadar bekletiyordu → ön yüzde "İstek zaman aşımına uğradı (15000ms)", cari listesi boş
   * (RARE, 15.12.2026; yerelde açık bir TODVZ_FIS güncellemesiyle 30,4 sn ölçüldü). Kart sorgusu zaten NOLOCK'tu; bakiye de kilit beklemeden okunur
   * (READ UNCOMMITTED; yalnız ekranda gösterilen bilgi, Cari Bakiye raporu ve Cari Hareket ekranı eskisi gibi). SET, sürücünün sp_executesql'i içinde kalır,
   * bağlantıya sızmaz; yine de sonda geri alınır. Bakiye alınamazsa liste bakiyesiz döner (eskisi gibi).
   */
  private static async bakiyeleriEkle(pool: sql.ConnectionPool, list: CariKartModel[], idler?: number[]): Promise<void> {
    const kimlikler = idler?.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (!list.length || (kimlikler && !kimlikler.length)) return;
    // Calculate real-time balances for all cariler across all sources
    try {
      // Bakiye kaynağı Cari Bakiye raporu, Cari Hareket ekranı ve mobil ile aynıdır (services/rapor/kaynak.ts cariHareketleriSql — eski VODVZ_00_CARI_HAREKET ile
      // birebir): cari hareket, virman dekontu (yeni sürümü olan eski sürüm hariç), yalnız bankadan ödenen döviz fişi (bankanın carisine), sarraf / perakende /
      // ticari fişin cari ödemesi. Önceden bu liste müşteri carisi seçilmiş her döviz fişinin TL tutarını cariye yazıyor, dekontu almıyordu; DEMİRTAŞ'ta 7 caride
      // 2,89 milyon TL farklı görünüyordu (denetim 24.11.2026; 19.11.2026 kararıyla Cari Hareket ekranı zaten rapor kuralına çekilmişti).
      const belgeler = await belgeTablolari(pool);
      const bakiyeQuery = `
        SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
        ;WITH CH (${CARI_HAREKET_KOLONLARI}) AS (${cariHareketleriSql(belgeler)})
        SELECT CH.cariKartId AS [CARI_KART_ID], CH.paraId AS [PARA_ID], LTRIM(RTRIM(ISNULL(P.[KOD], 'TL'))) AS [PARA_KOD], ISNULL(P.[HAS_ORANI], 0) AS [HAS_ORANI],
          -- MEBLAG / MIKTAR float: float toplamı satır sırasına (plana) göre son hanelerde değişir; ondalığa çevrilip toplanınca arama ile liste aynı bakiyeyi verir
          SUM(CASE WHEN CH.tip = 0 THEN CAST(CH.meblag AS decimal(38, 10)) ELSE 0 END) AS [TOPLAM_BORC], SUM(CASE WHEN CH.tip = 1 THEN CAST(CH.meblag AS decimal(38, 10)) ELSE 0 END) AS [TOPLAM_ALACAK]
        FROM CH LEFT JOIN [dbo].[TODVZ_PARA] P WITH (NOLOCK) ON P.[PARA_ID] = CH.paraId
        WHERE CH.cariKartId IS NOT NULL${kimlikler ? ` AND CH.cariKartId IN (${kimlikler.join(",")})` : ""}
        GROUP BY CH.cariKartId, CH.paraId, P.[KOD], P.[HAS_ORANI]
        ORDER BY CH.cariKartId, CH.paraId; -- sıra sabit: arama ile liste aynı toplamı ve aynı özeti versin (sırasız grup çıktısı plana göre değişiyordu)
        SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
      `;

      const bakiyeResult = await pool.request().query<any>(bakiyeQuery);
      const bakiyeByCariId = new Map<number, any[]>();

      for (const r of bakiyeResult.recordset || []) {
        const cid = Number(r.CARI_KART_ID);
        if (!bakiyeByCariId.has(cid)) bakiyeByCariId.set(cid, []);
        bakiyeByCariId.get(cid)!.push(r);
      }

      for (const item of list) {
        const rows = bakiyeByCariId.get(item.id) || [];
        let totalBorc = 0;
        let totalAlacak = 0;
        let totalNetHas = 0;
        const ozetParts: string[] = [];

        for (const r of rows) {
          const borc = Number(r.TOPLAM_BORC) || 0;
          const alacak = Number(r.TOPLAM_ALACAK) || 0;
          const diff = alacak - borc; // > 0 Alacak, < 0 Borç
          // TL / döviz kartlarında has oranı 0'dır: "|| 1" ile 1 sayılınca TL ve döviz bakiyesi gram has diye ekleniyordu
          // (1.305 TL alacak → 1.304,08 gr has). Yalnız HAS kodlu kartta oran boşsa 1 sayılır (ortak alan denetimi 20.11.2026).
          const hasKodlu = (r.PARA_KOD || "").toUpperCase().includes("HAS");
          const hasOrani = Number(r.HAS_ORANI) || (hasKodlu ? 1 : 0);
          const isGold = hasOrani > 0;

          if (isGold && Math.abs(diff) > 0.0001) {
            totalNetHas += diff * hasOrani;
          }

          totalBorc += borc;
          totalAlacak += alacak;

          if (Math.abs(diff) > 0.0001) {
            const yon = diff > 0 ? "A" : "B";
            const formatted = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(diff));
            ozetParts.push(`${formatted} ${r.PARA_KOD} (${yon})`);
          }
        }

        const netDiff = totalAlacak - totalBorc;
        let bakiyeYon: "B" | "A" | "-" = "-";
        if (netDiff < -0.001) bakiyeYon = "B";
        else if (netDiff > 0.001) bakiyeYon = "A";

        let hasYon: "B" | "A" | "-" = "-";
        if (totalNetHas < -0.001) hasYon = "B";
        else if (totalNetHas > 0.001) hasYon = "A";

        item.borcBakiye = totalBorc;
        item.alacakBakiye = totalAlacak;
        item.netBakiye = Math.abs(netDiff);
        item.bakiyeYon = bakiyeYon;
        item.hasBakiye = Math.abs(totalNetHas);
        item.hasYon = hasYon;
        item.bakiyeOzet = ozetParts.length > 0 ? ozetParts.join(", ") : "0.00 TL";
      }
    } catch (bakiyeErr) {
      logger.warn("CariSqlRepository.findAll bakiye aggregation warning:", bakiyeErr);
    }
  }

  public static async findById(
    id: number | string,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<CariKartModel | null> {
    try {
      const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
      await CariSqlRepository.ensureMilyemColumns(pool);
      const request = pool.request();
      request.input("id", sql.Int, parseInt(String(id), 10));

      const query = `
        SELECT TOP 1
          [CARI_KART_ID], [KOD], [AD], [KISILIK_TIPI], [YETKILI_KISI], [VERGI_DAIRESI_ID],
          [VERGI_KIMLIK_NO], [BABA_ADI], [ADRES], [POSTA_KODU_ID], [ILCE_ID], [IL_ID],
          [TELEFON], [UYRUK_ID], [ULKE_ID], [HUKUKI_YAPI_ID], [VEKIL_TURU], [VEKIL_KISILIK_TIPI],
          [VEKIL_ADI], [VEKIL_KIMLIK_NO], [PASAPORT_NO], [ALIS_ISTATISTIK_ID], [SATIS_ISTATISTIK_ID],
          [ARBITRAJ_ALIS_ISTATISTIK_ID], [ARBITRAJ_SATIS_ISTATISTIK_ID], [EPOSTA], [BANKA_HESABI_ID],
          [ANNE_ADI], [KIMLIK_SERI_NO], [DOGUM_TARIHI], [DOGUM_YERI], [KARA_LISTEDE],
          [SEKTOR_ID], [MESLEK_ID], [KIMLIK_GECERLILIK_TARIHI], [FAALIYET_BELGESI_ALINDI],
          [VERGI_LEVHASI_ALINDI], [IMZA_SIRKULERI_ALINDI], [IMZA_SIRKU_GECERLILIK_TARIHI],
          [YETKILI_KIMLIK_NO], [YETKILI_KMLK_GECERLIK_TARIH], [FILTRE], [CARI_BAKIYE_SINIRI],
          [SIRKET_TURU], [KIMLIK_BELGE_TURU], [DERNEK_AMACI], [YETKILI_KISI_ID],
          [FAVORI_PARA_ID], [WHATSAPP_ADI], [E_FATURA_POSTA_KUTUSU], [E_IRSALIYE_POSTA_KUTUSU],
          [ISLEM_GOSTERME_GUN_SAYISI], [MILYEM], [ISCILIK_MILYEM], [MILYEM_AYARLARI],
          [KIMLIK_DEGISTIRME_NEDENI], [KIMLIK_BELGE_DATA], [KIMLIK_BELGE_MIME], [KIMLIK_BELGE_DOSYA_ADI]
        FROM [dbo].[TODVZ_CARI_KART]
        WHERE [CARI_KART_ID] = @id;
      `;
      const result = await request.query<TodvzCariKartEntity>(query);
      if (!result.recordset || result.recordset.length === 0) return null;
      return CariSqlRepository.mapEntityToModel(result.recordset[0]);
    } catch (error) {
      logger.error(`CariSqlRepository.findById(${id}) error:`, error);
      throw error;
    }
  }

  public static async findByCode(
    kod: string,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<CariKartModel | null> {
    try {
      const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
      await CariSqlRepository.ensureMilyemColumns(pool);
      const request = pool.request();
      request.input("kod", sql.Char(20), (kod || "").trim());

      const query = `
        SELECT TOP 1
          [CARI_KART_ID], [KOD], [AD], [KISILIK_TIPI], [YETKILI_KISI], [VERGI_DAIRESI_ID],
          [VERGI_KIMLIK_NO], [BABA_ADI], [ADRES], [POSTA_KODU_ID], [ILCE_ID], [IL_ID],
          [TELEFON], [UYRUK_ID], [ULKE_ID], [HUKUKI_YAPI_ID], [VEKIL_TURU], [VEKIL_KISILIK_TIPI],
          [VEKIL_ADI], [VEKIL_KIMLIK_NO], [PASAPORT_NO], [ALIS_ISTATISTIK_ID], [SATIS_ISTATISTIK_ID],
          [ARBITRAJ_ALIS_ISTATISTIK_ID], [ARBITRAJ_SATIS_ISTATISTIK_ID], [EPOSTA], [BANKA_HESABI_ID],
          [ANNE_ADI], [KIMLIK_SERI_NO], [DOGUM_TARIHI], [DOGUM_YERI], [KARA_LISTEDE],
          [SEKTOR_ID], [MESLEK_ID], [KIMLIK_GECERLILIK_TARIHI], [FAALIYET_BELGESI_ALINDI],
          [VERGI_LEVHASI_ALINDI], [IMZA_SIRKULERI_ALINDI], [IMZA_SIRKU_GECERLILIK_TARIHI],
          [YETKILI_KIMLIK_NO], [YETKILI_KMLK_GECERLIK_TARIH], [FILTRE], [CARI_BAKIYE_SINIRI],
          [SIRKET_TURU], [KIMLIK_BELGE_TURU], [DERNEK_AMACI], [YETKILI_KISI_ID],
          [FAVORI_PARA_ID], [WHATSAPP_ADI], [E_FATURA_POSTA_KUTUSU], [E_IRSALIYE_POSTA_KUTUSU],
          [ISLEM_GOSTERME_GUN_SAYISI], [MILYEM], [ISCILIK_MILYEM], [MILYEM_AYARLARI],
          [KIMLIK_DEGISTIRME_NEDENI], [KIMLIK_BELGE_DATA], [KIMLIK_BELGE_MIME], [KIMLIK_BELGE_DOSYA_ADI]
        FROM [dbo].[TODVZ_CARI_KART]
        WHERE UPPER(LTRIM(RTRIM([KOD]))) = UPPER(@kod);
      `;
      const result = await request.query<TodvzCariKartEntity>(query);
      if (!result.recordset || result.recordset.length === 0) return null;
      return CariSqlRepository.mapEntityToModel(result.recordset[0]);
    } catch (error) {
      logger.error(`CariSqlRepository.findByCode(${kod}) error:`, error);
      throw error;
    }
  }

  public static async getLookups(dbContext?: { dbServer?: string; dbName?: string }) {
    try {
      const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);

      const [tabloMaddeleri, ulkeler, paralar, istatistikler] = await Promise.all([
        pool.request().query("SELECT TABLO_MADDESI_ID as id, TUR as tur, AD as ad, KOD as kod FROM [dbo].[TODVZ_TABLO_MADDESI] ORDER BY AD"),
        pool.request().query("SELECT ULKE_ID as id, AD as ad, KOD as kod FROM [dbo].[TODVZ_ULKE] ORDER BY AD"),
        pool.request().query("SELECT PARA_ID as id, KOD as kod, AD as ad FROM [dbo].[TODVZ_PARA] ORDER BY PARA_ID ASC"),
        pool.request().query("SELECT ISTATISTIK_ID as id, KOD as kod, ACIKLAMA as ad, FIS_TIPI as fisTipi FROM [dbo].[TODVZ_ISTATISTIK] ORDER BY KOD ASC"),
      ]);

      const items = tabloMaddeleri.recordset || [];

      // TUR eşlemesi canlı veritabanında doğrulandı (11.09.2026 ve 20.10.2026):
      // 0=Vergi Dairesi, 1=Posta Kodu (eski masaüstü program kodu AD alanına yazar, KOD boş),
      // 2=İlçe, 3=İl (KOD alanında plaka yalnız birkaç satırda dolu), 5=Hukuki Yapı,
      // 8=Sektör, 9=Meslek. TUR=4 eski programda kullanılmaz; yalnız bu uygulamanın
      // 20.10.2026 öncesi eklediği posta kodu satırları orada olabilir, o yüzden ikisi birlikte okunur.

      // 1. İller (TODVZ_TABLO_MADDESI TUR = 3)
      const ilList = items.filter((x: any) => x.tur === 3);

      // 2. İlçeler (TODVZ_TABLO_MADDESI TUR = 2) — gerçek TABLO_MADDESI_ID üzerinden;
      // uydurma liste kullanılmaz (sahte ID gerçek tabloda bulunamadığı için kayıtta sessizce NULL'a düşerdi).
      const ilceList = items.filter((x: any) => x.tur === 2);

      // 3. Posta Kodları (TUR = 1, eski program; TUR = 4 geçiş satırları) — kod metni KOD boşsa AD'den alınır,
      // böylece ekranlar tek alandan (kod) eşleştirir.
      const postaKoduList = items
        .filter((x: any) => x.tur === 1 || x.tur === 4)
        .map((x: any) => {
          const kod = String(x.kod ?? "").trim() || String(x.ad ?? "").trim();
          return { ...x, kod, ad: String(x.ad ?? "").trim() || kod };
        });

      // 4. Vergi Daireleri (TODVZ_TABLO_MADDESI TUR = 0)
      const vergiDairesiList = items.filter((x: any) => x.tur === 0);

      // 5. Meslekler (TODVZ_TABLO_MADDESI TUR = 9)
      const meslekList = items.filter((x: any) => x.tur === 9);

      // 6. Banka Hesapları — Yalnızca I- Banka Hesap Kartları (TODVZ_BANKA) içindeki aktif kayıtlar.
      //    TODVZ_FIS.BANKA_HESABI_ID FK'si TODVZ_CARI_KART'a bağlı olduğundan her TODVZ_BANKA kaydının
      //    TODVZ_CARI_KART karşılığı yoksa otomatik oluşturulur ve id = CARI_KART_ID döner.
      let bankaList: any[] = [];
      try {
        const allCariRes = await pool.request().query(`
          SELECT CARI_KART_ID as id,
                 LTRIM(RTRIM(ISNULL(KOD, ''))) as kod,
                 LTRIM(RTRIM(ISNULL(AD, ''))) as ad
          FROM [dbo].[TODVZ_CARI_KART] WITH (NOLOCK)
        `);
        const cariMapByKod = new Map<string, number>();
        const cariMapByAd = new Map<string, number>();
        for (const c of allCariRes.recordset || []) {
          const cid = Number(c.id);
          if (!cid) continue;
          if (c.kod) cariMapByKod.set(String(c.kod).toUpperCase(), cid);
          if (c.ad) cariMapByAd.set(String(c.ad).toUpperCase(), cid);
        }

        const ensureCariForBank = async (kodRaw: string, adRaw: string): Promise<number | null> => {
          const bKod = kodRaw.trim();
          const bAd = adRaw.trim();
          if (!bKod && !bAd) return null;
          const byKod = bKod ? cariMapByKod.get(bKod.toUpperCase()) : undefined;
          if (byKod) return byKod;
          const byAd = bAd ? cariMapByAd.get(bAd.toUpperCase()) : undefined;
          if (byAd) return byAd;
          try {
            const created = await CariSqlRepository.saveViaProcedure(
              { kod: bKod || bAd.slice(0, 20), ad: bAd || bKod, kisilikTipi: 1 } as any,
              null,
              dbContext
            );
            const newId = Number(created?.id || 0);
            if (newId > 0) {
              if (bKod) cariMapByKod.set(bKod.toUpperCase(), newId);
              if (bAd) cariMapByAd.set(bAd.toUpperCase(), newId);
              return newId;
            }
          } catch (syncErr: any) {
            logger.warn(`[getLookups] TODVZ_BANKA cari senkronizasyon uyarısı (${bKod} - ${bAd}): ${syncErr?.message}`);
          }
          return null;
        };

        const bankaTableRes = await pool.request().query(`
          IF OBJECT_ID('dbo.TODVZ_BANKA', 'U') IS NOT NULL
          SELECT
            b.BANKA_ID AS bankaId,
            LTRIM(RTRIM(ISNULL(b.HESAP_NO, ''))) AS hesapNo,
            LTRIM(RTRIM(ISNULL(b.HESAP_ADI, ''))) AS hesapAdi,
            LTRIM(RTRIM(ISNULL(b.IBAN, ''))) AS iban,
            LTRIM(RTRIM(ISNULL(b.SUBE_ADI, ''))) AS subeAdi,
            COALESCE(LTRIM(RTRIM(c.AD)), LTRIM(RTRIM(tm.AD)), '') AS bankaAdi
          FROM [dbo].[TODVZ_BANKA] b WITH (NOLOCK)
          LEFT JOIN [dbo].[TODVZ_TABLO_MADDESI] tm WITH (NOLOCK) ON tm.TABLO_MADDESI_ID = b.BANKA_ADI_ID
          LEFT JOIN [dbo].[TODVZ_CARI_KART] c WITH (NOLOCK) ON c.CARI_KART_ID = b.BANKA_ADI_ID
          ORDER BY b.HESAP_NO ASC, b.HESAP_ADI ASC
        `);

        for (const b of bankaTableRes.recordset || []) {
          const hNo = String(b.hesapNo || "").trim();
          const hAd = String(b.hesapAdi || "").trim();
          const cid = await ensureCariForBank(hNo, hAd);
          if (cid) {
            bankaList.push({
              id: cid,
              kod: hNo,
              ad: hAd || hNo,
              unvan: hAd || hNo,
              iban: b.iban || "",
              subeAdi: b.subeAdi || "",
              bankaAdi: b.bankaAdi || "",
              kaynak: "banka",
            });
          }
        }
      } catch (err: any) {
        logger.warn(`[getLookups] Banka listesi error: ${err.message}`);
      }

      return {
        vergiDairesiList,
        ilList,
        ilceList,
        postaKoduList,
        hukukiYapiList: items.filter((x: any) => x.tur === 5),
        sektorList: items.filter((x: any) => x.tur === 8),
        meslekList,
        bankaList,
        ulkeList: ulkeler.recordset || [],
        paraList: paralar.recordset || [],
        istatistikList: istatistikler.recordset || [],
      };
    } catch (error) {
      logger.error("CariSqlRepository.getLookups error:", error);
      return {
        vergiDairesiList: [],
        ilList: [],
        ilceList: [],
        postaKoduList: [],
        hukukiYapiList: [],
        sektorList: [],
        meslekList: [],
        bankaList: [],
        ulkeList: [],
        paraList: [],
        istatistikList: [],
      };
    }
  }

  public static async ensureTabloMaddesi(
    tur: number,
    ad: string,
    kod: string | null = null,
    pool: sql.ConnectionPool
  ): Promise<number | null> {
    if (!ad || !ad.trim()) return null;
    const cleanAd = ad.trim().toLocaleUpperCase("tr-TR");
    try {
      // Türkçe harf ve boşluk farkı yok sayılır: country-state-city "Istanbul" (→ "ISTANBUL") listedeki "İSTANBUL"u,
      // "Afyonkarahisar" "Afyon karahisar"ı bulur; yoksa aynı il ikinci kez eklenirdi. Birebir aynı yazılan önce gelir.
      const findRes = await pool
        .request()
        .input("tur", sql.Int, tur)
        .input("ad", sql.VarChar(100), cleanAd)
        .input("adKatli", sql.NVarChar(200), cleanAd.replace(/\s+/g, ""))
        .query(`SELECT TOP 1 TABLO_MADDESI_ID FROM [dbo].[TODVZ_TABLO_MADDESI]
                WHERE TUR = @tur
                  AND REPLACE(CAST(LTRIM(RTRIM(AD)) AS nvarchar(200)), N' ', N'') COLLATE Latin1_General_CI_AI = @adKatli COLLATE Latin1_General_CI_AI
                ORDER BY CASE WHEN UPPER(LTRIM(RTRIM(AD))) = @ad THEN 0 ELSE 1 END, TABLO_MADDESI_ID`);

      if (findRes.recordset.length > 0) {
        return findRes.recordset[0].TABLO_MADDESI_ID;
      }

      const insRes = await pool
        .request()
        .input("tur", sql.Int, tur)
        .input("kod", sql.VarChar(20), kod ? kod.trim() : null)
        .input("ad", sql.VarChar(100), cleanAd)
        .query(`
          INSERT INTO [dbo].[TODVZ_TABLO_MADDESI] (TUR, KOD, AD)
          VALUES (@tur, @kod, @ad);
          SELECT SCOPE_IDENTITY() AS newId;
        `);

      return insRes.recordset[0]?.newId || null;
    } catch (err: any) {
      logger.warn(`[ensureTabloMaddesi] Error for TUR=${tur}, AD=${cleanAd}: ${err.message}`);
      return null;
    }
  }

  private static async sanitizeFkIds(data: CariKartInputDto, pool: sql.ConnectionPool): Promise<CariKartInputDto> {
    const copy = { ...data };

    // İl kimliği il (TUR=3), ilçe kimliği ilçe (TUR=2) satırı olmalı. Cari Kart il listesinde bulamadığı ilde plakayı (34)
    // kayıt numarası diye gönderiyordu; şablon veritabanlarında 34 = TAVAS vergi dairesi → e-Döviz belgesinde il "TAVAS".
    // Türü tutmayan kimlik bırakılır; il / ilçe adı geldiyse aşağıda adla bulunur ya da eklenir.
    const ilIlceIds = [copy.ilId, copy.ilceId].map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (ilIlceIds.length > 0) {
      const turRes = await pool.request().query<{ ID: number; TUR: number }>(`
        SELECT [TABLO_MADDESI_ID] AS ID, CAST([TUR] AS int) AS TUR FROM [dbo].[TODVZ_TABLO_MADDESI] WHERE [TABLO_MADDESI_ID] IN (${ilIlceIds.join(",")})
      `);
      const turu = new Map(turRes.recordset.map((r) => [Number(r.ID), Number(r.TUR)]));
      if (copy.ilId && turu.get(Number(copy.ilId)) !== 3) copy.ilId = null;
      if (copy.ilceId && turu.get(Number(copy.ilceId)) !== 2) copy.ilceId = null;
    }

    // 0. Auto-resolve or create İl and İlçe if provided by name
    if (copy.ilAdi && (!copy.ilId || isNaN(Number(copy.ilId)))) {
      const resolvedIlId = await this.ensureTabloMaddesi(3, copy.ilAdi, null, pool);
      if (resolvedIlId) copy.ilId = resolvedIlId;
    }
    if (copy.ilceAdi && (!copy.ilceId || isNaN(Number(copy.ilceId)))) {
      const resolvedIlceId = await this.ensureTabloMaddesi(2, copy.ilceAdi, null, pool);
      if (resolvedIlceId) copy.ilceId = resolvedIlceId;
    }

    // 1. Check TABLO_MADDESI ids
    const tmIdsToCheck = [
      copy.vergiDairesiId,
      copy.postaKoduId,
      copy.ilceId,
      copy.ilId,
      copy.hukukiYapiId,
      copy.sektorId,
      copy.meslekId,
    ].filter((id) => id !== null && id !== undefined && !isNaN(Number(id)));

    if (tmIdsToCheck.length > 0) {
      const res = await pool.request().query<{ TABLO_MADDESI_ID: number }>(`
        SELECT [TABLO_MADDESI_ID] FROM [dbo].[TODVZ_TABLO_MADDESI] WHERE [TABLO_MADDESI_ID] IN (${tmIdsToCheck.join(",")})
      `);
      const validTmIds = new Set(res.recordset.map((r) => r.TABLO_MADDESI_ID));

      if (copy.vergiDairesiId && !validTmIds.has(Number(copy.vergiDairesiId))) copy.vergiDairesiId = null;
      if (copy.postaKoduId && !validTmIds.has(Number(copy.postaKoduId))) copy.postaKoduId = null;
      if (copy.ilceId && !validTmIds.has(Number(copy.ilceId))) copy.ilceId = null;
      if (copy.ilId && !validTmIds.has(Number(copy.ilId))) copy.ilId = null;
      if (copy.hukukiYapiId && !validTmIds.has(Number(copy.hukukiYapiId))) copy.hukukiYapiId = null;
      if (copy.sektorId && !validTmIds.has(Number(copy.sektorId))) copy.sektorId = null;
      if (copy.meslekId && !validTmIds.has(Number(copy.meslekId))) copy.meslekId = null;
    }

    // 2. Check ULKE ids
    const ulkeIdsToCheck = [copy.ulkeId, copy.uyrukId].filter((id) => id !== null && id !== undefined);
    if (ulkeIdsToCheck.length > 0) {
      const res = await pool.request().query<{ ULKE_ID: number }>(`
        SELECT [ULKE_ID] FROM [dbo].[TODVZ_ULKE] WHERE [ULKE_ID] IN (${ulkeIdsToCheck.join(",")})
      `);
      const validUlkeIds = new Set(res.recordset.map((r) => r.ULKE_ID));
      if (copy.ulkeId && !validUlkeIds.has(Number(copy.ulkeId))) copy.ulkeId = null;
      if (copy.uyrukId && !validUlkeIds.has(Number(copy.uyrukId))) copy.uyrukId = null;
    }

    // 3. Check PARA id
    if (copy.favoriParaId) {
      const res = await pool.request().query<{ PARA_ID: number }>(`
        SELECT [PARA_ID] FROM [dbo].[TODVZ_PARA] WHERE [PARA_ID] = ${Number(copy.favoriParaId)}
      `);
      if (res.recordset.length === 0) copy.favoriParaId = null;
    }

    // 4. Check CARI_KART ids (for bankaHesabiId and yetkiliKisiId)
    const cariIdsToCheck = [copy.bankaHesabiId, copy.yetkiliKisiId].filter((id) => id !== null && id !== undefined);
    if (cariIdsToCheck.length > 0) {
      const res = await pool.request().query<{ CARI_KART_ID: number }>(`
        SELECT [CARI_KART_ID] FROM [dbo].[TODVZ_CARI_KART] WHERE [CARI_KART_ID] IN (${cariIdsToCheck.join(",")})
      `);
      const validCariIds = new Set(res.recordset.map((r) => r.CARI_KART_ID));
      if (copy.bankaHesabiId && !validCariIds.has(Number(copy.bankaHesabiId))) copy.bankaHesabiId = null;
      if (copy.yetkiliKisiId && !validCariIds.has(Number(copy.yetkiliKisiId))) copy.yetkiliKisiId = null;
    }

    // 5. Check ISTATISTIK ids
    const istIdsToCheck = [
      copy.alisIstatistikId,
      copy.satisIstatistikId,
      copy.arbitrajAlisIstatistikId,
      copy.arbitrajSatisIstatistikId,
    ].filter((id) => id !== null && id !== undefined);
    if (istIdsToCheck.length > 0) {
      const res = await pool.request().query<{ ISTATISTIK_ID: number }>(`
        SELECT [ISTATISTIK_ID] FROM [dbo].[TODVZ_ISTATISTIK] WHERE [ISTATISTIK_ID] IN (${istIdsToCheck.join(",")})
      `);
      const validIstIds = new Set(res.recordset.map((r) => r.ISTATISTIK_ID));
      if (copy.alisIstatistikId && !validIstIds.has(Number(copy.alisIstatistikId))) copy.alisIstatistikId = null;
      if (copy.satisIstatistikId && !validIstIds.has(Number(copy.satisIstatistikId))) copy.satisIstatistikId = null;
      if (copy.arbitrajAlisIstatistikId && !validIstIds.has(Number(copy.arbitrajAlisIstatistikId))) copy.arbitrajAlisIstatistikId = null;
      if (copy.arbitrajSatisIstatistikId && !validIstIds.has(Number(copy.arbitrajSatisIstatistikId))) copy.arbitrajSatisIstatistikId = null;
    }

    return copy;
  }

  private static bindInputs(request: sql.Request, data: CariKartInputDto) {
    const trimmedKod = (data.kod || "").trim().slice(0, 20);
    request.input("KOD", sql.VarChar(20), trimmedKod.length > 0 ? trimmedKod : null);
    request.input("AD", sql.VarChar(200), (data.ad || "").trim().slice(0, 200));
    request.input("KISILIK_TIPI", sql.TinyInt, toInt(data.kisilikTipi) ?? 1);
    request.input("YETKILI_KISI", sql.VarChar(200), data.yetkiliKisi ? data.yetkiliKisi.trim().slice(0, 200) : null);
    request.input("VERGI_DAIRESI_ID", sql.Int, toInt(data.vergiDairesiId));
    request.input("VERGI_KIMLIK_NO", sql.VarChar(20), data.vergiKimlikNo ? data.vergiKimlikNo.trim().slice(0, 20) : null);
    request.input("BABA_ADI", sql.VarChar(200), data.babaAdi ? data.babaAdi.trim().slice(0, 200) : null);
    request.input("ADRES", sql.VarChar(100), data.adres ? data.adres.trim().slice(0, 100) : null);
    request.input("POSTA_KODU_ID", sql.Int, toInt(data.postaKoduId));
    request.input("ILCE_ID", sql.Int, toInt(data.ilceId));
    request.input("IL_ID", sql.Int, toInt(data.ilId));
    request.input("TELEFON", sql.VarChar(20), data.telefon ? data.telefon.trim().slice(0, 20) : null);
    request.input("UYRUK_ID", sql.Int, toInt(data.uyrukId));
    request.input("ULKE_ID", sql.Int, toInt(data.ulkeId));
    request.input("HUKUKI_YAPI_ID", sql.Int, toInt(data.hukukiYapiId));
    request.input("PASAPORT_NO", sql.VarChar(20), data.pasaportNo ? data.pasaportNo.trim().slice(0, 20) : null);
    request.input("EPOSTA", sql.VarChar(100), data.eposta ? data.eposta.trim().slice(0, 100) : null);
    request.input("KIMLIK_GECERLILIK_TARIHI", sql.DateTime, toDateOrNull(data.kimlikGecerlilikTarihi));
    request.input("ANNE_ADI", sql.VarChar(200), data.anneAdi ? data.anneAdi.trim().slice(0, 200) : null);
    request.input("KIMLIK_SERI_NO", sql.VarChar(20), data.kimlikSeriNo ? data.kimlikSeriNo.trim().slice(0, 20) : null);
    request.input("DOGUM_TARIHI", sql.DateTime, toDateOrNull(data.dogumTarihi));
    request.input("DOGUM_YERI", sql.VarChar(100), data.dogumYeri ? data.dogumYeri.trim().slice(0, 100) : null);
    request.input("MESLEK_ID", sql.Int, toInt(data.meslekId));
    request.input("KARA_LISTEDE", sql.Bit, data.karaListede ? 1 : 0);
    request.input("SEKTOR_ID", sql.Int, toInt(data.sektorId));
    request.input("VEKIL_TURU", sql.TinyInt, toInt(data.vekilTuru));
    request.input("VEKIL_KISILIK_TIPI", sql.TinyInt, toInt(data.vekilKisilikTipi));
    request.input("VEKIL_ADI", sql.VarChar(200), data.vekilAdi ? data.vekilAdi.trim().slice(0, 200) : null);
    request.input("VEKIL_KIMLIK_NO", sql.VarChar(20), data.vekilKimlikNo ? data.vekilKimlikNo.trim().slice(0, 20) : null);
    request.input("BANKA_HESABI_ID", sql.Int, toInt(data.bankaHesabiId));
    request.input("FAALIYET_BELGESI_ALINDI", sql.Bit, data.faaliyetBelgesiAlindi ? 1 : 0);
    request.input("VERGI_LEVHASI_ALINDI", sql.Bit, data.vergiLevhasiAlindi ? 1 : 0);
    request.input("IMZA_SIRKULERI_ALINDI", sql.Bit, data.imzaSirkuleriAlindi ? 1 : 0);
    request.input("IMZA_SIRKU_GECERLILIK_TARIHI", sql.DateTime, toDateOrNull(data.imzaSirkuGecerlilikTarihi));
    request.input("YETKILI_KIMLIK_NO", sql.VarChar(20), data.yetkiliKimlikNo ? data.yetkiliKimlikNo.trim().slice(0, 20) : null);
    request.input("YETKILI_KMLK_GECERLIK_TARIH", sql.DateTime, toDateOrNull(data.yetkiliKmlkGecerlikTarih));
    request.input("ALIS_ISTATISTIK_ID", sql.Int, toInt(data.alisIstatistikId));
    request.input("SATIS_ISTATISTIK_ID", sql.Int, toInt(data.satisIstatistikId));
    request.input("ARBITRAJ_ALIS_ISTATISTIK_ID", sql.Int, toInt(data.arbitrajAlisIstatistikId));
    request.input("ARBITRAJ_SATIS_ISTATISTIK_ID", sql.Int, toInt(data.arbitrajSatisIstatistikId));
    request.input("FILTRE", sql.VarChar(200), data.filtre ? data.filtre.trim().slice(0, 200) : null);
    request.input("CARI_BAKIYE_SINIRI", sql.Float, toFloat(data.cariBakiyeSiniri) ?? 0.0);
    request.input("SIRKET_TURU", sql.TinyInt, toInt(data.sirketTuru));
    request.input("YETKILI_KISI_ID", sql.Int, toInt(data.yetkiliKisiId));
    request.input("KIMLIK_BELGE_TURU", sql.TinyInt, toInt(data.kimlikBelgeTuru));
    request.input("DERNEK_AMACI", sql.VarChar(200), data.dernekAmaci ? data.dernekAmaci.trim().slice(0, 200) : null);
    request.input("FAVORI_PARA_ID", sql.Int, toInt(data.favoriParaId));
    request.input("WHATSAPP_ADI", sql.VarChar(100), data.whatsappAdi ? data.whatsappAdi.trim().slice(0, 100) : null);
    request.input("E_FATURA_POSTA_KUTUSU", sql.VarChar(200), data.eFaturaPostaKutusu ? data.eFaturaPostaKutusu.trim().slice(0, 200) : null);
    request.input("E_IRSALIYE_POSTA_KUTUSU", sql.VarChar(200), data.eIrsaliyePostaKutusu ? data.eIrsaliyePostaKutusu.trim().slice(0, 200) : null);
  }

  public static async saveViaProcedure(
    data: CariKartInputDto,
    cariKartId?: number | string | null,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<CariKartModel> {
    try {
      const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
      const sanitized = await CariSqlRepository.sanitizeFkIds(data, pool);

      const request = pool.request();
      const idNum = cariKartId != null && !isNaN(Number(cariKartId)) ? Number(cariKartId) : null;
      request.input("CARI_KART_ID", sql.Int, idNum);
      CariSqlRepository.bindInputs(request, sanitized);

      logger.info(
        `[SODVZ_CARI_KART_KAYDET] Çağrılıyor: CARI_KART_ID=${idNum ?? "NULL (INSERT)"}, KOD='${(sanitized.kod || "").trim()}', AD='${(sanitized.ad || "").trim()}'`
      );

      const execQuery = `
        DECLARE @OUT_ID INT = @CARI_KART_ID;
        EXEC [dbo].[SODVZ_CARI_KART_KAYDET]
          @CARI_KART_ID = @OUT_ID OUTPUT,
          @KOD = @KOD,
          @AD = @AD,
          @KISILIK_TIPI = @KISILIK_TIPI,
          @YETKILI_KISI = @YETKILI_KISI,
          @VERGI_DAIRESI_ID = @VERGI_DAIRESI_ID,
          @VERGI_KIMLIK_NO = @VERGI_KIMLIK_NO,
          @BABA_ADI = @BABA_ADI,
          @ADRES = @ADRES,
          @POSTA_KODU_ID = @POSTA_KODU_ID,
          @ILCE_ID = @ILCE_ID,
          @IL_ID = @IL_ID,
          @TELEFON = @TELEFON,
          @UYRUK_ID = @UYRUK_ID,
          @ULKE_ID = @ULKE_ID,
          @HUKUKI_YAPI_ID = @HUKUKI_YAPI_ID,
          @PASAPORT_NO = @PASAPORT_NO,
          @EPOSTA = @EPOSTA,
          @KIMLIK_GECERLILIK_TARIHI = @KIMLIK_GECERLILIK_TARIHI,
          @ANNE_ADI = @ANNE_ADI,
          @KIMLIK_SERI_NO = @KIMLIK_SERI_NO,
          @DOGUM_TARIHI = @DOGUM_TARIHI,
          @DOGUM_YERI = @DOGUM_YERI,
          @MESLEK_ID = @MESLEK_ID,
          @KARA_LISTEDE = @KARA_LISTEDE,
          @SEKTOR_ID = @SEKTOR_ID,
          @VEKIL_TURU = @VEKIL_TURU,
          @VEKIL_KISILIK_TIPI = @VEKIL_KISILIK_TIPI,
          @VEKIL_ADI = @VEKIL_ADI,
          @VEKIL_KIMLIK_NO = @VEKIL_KIMLIK_NO,
          @BANKA_HESABI_ID = @BANKA_HESABI_ID,
          @FAALIYET_BELGESI_ALINDI = @FAALIYET_BELGESI_ALINDI,
          @VERGI_LEVHASI_ALINDI = @VERGI_LEVHASI_ALINDI,
          @IMZA_SIRKULERI_ALINDI = @IMZA_SIRKULERI_ALINDI,
          @IMZA_SIRKU_GECERLILIK_TARIHI = @IMZA_SIRKU_GECERLILIK_TARIHI,
          @YETKILI_KIMLIK_NO = @YETKILI_KIMLIK_NO,
          @YETKILI_KMLK_GECERLIK_TARIH = @YETKILI_KMLK_GECERLIK_TARIH,
          @ALIS_ISTATISTIK_ID = @ALIS_ISTATISTIK_ID,
          @SATIS_ISTATISTIK_ID = @SATIS_ISTATISTIK_ID,
          @ARBITRAJ_ALIS_ISTATISTIK_ID = @ARBITRAJ_ALIS_ISTATISTIK_ID,
          @ARBITRAJ_SATIS_ISTATISTIK_ID = @ARBITRAJ_SATIS_ISTATISTIK_ID,
          @FILTRE = @FILTRE,
          @CARI_BAKIYE_SINIRI = @CARI_BAKIYE_SINIRI,
          @SIRKET_TURU = @SIRKET_TURU,
          @YETKILI_KISI_ID = @YETKILI_KISI_ID,
          @KIMLIK_BELGE_TURU = @KIMLIK_BELGE_TURU,
          @DERNEK_AMACI = @DERNEK_AMACI,
          @FAVORI_PARA_ID = @FAVORI_PARA_ID,
          @WHATSAPP_ADI = @WHATSAPP_ADI,
          @E_FATURA_POSTA_KUTUSU = @E_FATURA_POSTA_KUTUSU,
          @E_IRSALIYE_POSTA_KUTUSU = @E_IRSALIYE_POSTA_KUTUSU;
        SELECT @OUT_ID AS [CARI_KART_ID];
      `;

      const result = await request.query<{ CARI_KART_ID: number }>(execQuery);
      const savedId = result.recordset?.[0]?.CARI_KART_ID || idNum;

      if (!savedId) {
        throw ApiError.internal("Cari kart kaydedildi fakat kimlik bilgisi alınamadı.");
      }

      // Kimlik Değiştirme Nedeni ve Doğrudan SQL'de Saklanan Belge / Fotoğrafı Güncelle
      try {
        let belgeBuffer: Buffer | null = null;
        if (sanitized.kimlikBelgeData) {
          const m = sanitized.kimlikBelgeData.match(/^data:([^;]+);base64,(.+)$/);
          if (m) {
            belgeBuffer = Buffer.from(m[2], "base64");
          } else {
            belgeBuffer = Buffer.from(sanitized.kimlikBelgeData, "base64");
          }
        }
        const updReq = pool.request();
        updReq.input("ID", sql.Int, savedId);
        updReq.input("NEDEN", sql.NVarChar(100), sanitized.kimlikDegistirmeNedeni || null);
        updReq.input("DATA", sql.VarBinary(sql.MAX), belgeBuffer);
        updReq.input("MIME", sql.VarChar(100), sanitized.kimlikBelgeMime || null);
        updReq.input("DOSYA", sql.NVarChar(255), sanitized.kimlikBelgeDosyaAdi || null);
        updReq.input("ISLEM_GOSTERME_GUN_SAYISI", sql.Int, sanitized.islemGostermeGunSayisi != null ? Math.max(0, Math.trunc(Number(sanitized.islemGostermeGunSayisi) || 0)) : 0);
        await updReq.query(`
          UPDATE [dbo].[TODVZ_CARI_KART]
          SET [KIMLIK_DEGISTIRME_NEDENI] = @NEDEN,
              [KIMLIK_BELGE_DATA] = @DATA,
              [KIMLIK_BELGE_MIME] = @MIME,
              [KIMLIK_BELGE_DOSYA_ADI] = @DOSYA,
              [ISLEM_GOSTERME_GUN_SAYISI] = @ISLEM_GOSTERME_GUN_SAYISI
          WHERE [CARI_KART_ID] = @ID;
        `);
      } catch (updErr: any) {
        logger.warn(`[CariSqlRepository.saveViaProcedure] Belge update uyarısı: ${updErr.message}`);
      }

      // Cariye özel Milyem ve İşçilik Milyemi ayarlarını ayrı blokta prosedürle (SODVZ_CARI_MILYEM_KAYDET) kaydet
      try {
        await CariSqlRepository.ensureMilyemColumns(pool);
        const milyemAyarlariJson = Array.isArray(sanitized.milyemAyarlari) && sanitized.milyemAyarlari.length > 0
          ? JSON.stringify(sanitized.milyemAyarlari)
          : null;
        const mReq = pool.request();
        mReq.input("CARI_KART_ID", sql.Int, savedId);
        mReq.input("MILYEM", sql.Float, sanitized.milyem != null && String(sanitized.milyem) !== "" && !isNaN(Number(sanitized.milyem)) ? Number(sanitized.milyem) : null);
        mReq.input("ISCILIK_MILYEM", sql.Float, sanitized.iscilikMilyem != null && String(sanitized.iscilikMilyem) !== "" && !isNaN(Number(sanitized.iscilikMilyem)) ? Number(sanitized.iscilikMilyem) : null);
        mReq.input("MILYEM_AYARLARI", sql.NVarChar(sql.MAX), milyemAyarlariJson);
        await mReq.query(`
          IF OBJECT_ID('dbo.SODVZ_CARI_MILYEM_KAYDET', 'P') IS NOT NULL
            EXEC [dbo].[SODVZ_CARI_MILYEM_KAYDET] @CARI_KART_ID = @CARI_KART_ID, @MILYEM = @MILYEM, @ISCILIK_MILYEM = @ISCILIK_MILYEM, @MILYEM_AYARLARI = @MILYEM_AYARLARI;
          ELSE
            UPDATE [dbo].[TODVZ_CARI_KART]
            SET [MILYEM] = @MILYEM, [ISCILIK_MILYEM] = @ISCILIK_MILYEM, [MILYEM_AYARLARI] = @MILYEM_AYARLARI
            WHERE [CARI_KART_ID] = @CARI_KART_ID;
        `);
      } catch (milyemErr: any) {
        logger.error(`[CariSqlRepository.saveViaProcedure] Milyem kayıt hatası: ${milyemErr.message}`);
      }

      const saved = await CariSqlRepository.findById(savedId, dbContext);
      if (!saved) {
        throw ApiError.internal("Cari kart kaydedildi fakat güncel veri okunamadı.");
      }
      return saved;
    } catch (error: any) {
      logger.error(`CariSqlRepository.saveViaProcedure(${cariKartId ?? "new"}) error:`, error);
      const msg = error?.message || "Cari kart kaydedilemedi.";
      throw ApiError.badRequest(msg);
    }
  }

  private static readonly CARI_TABLE_LABELS: Record<string, string> = {
  TODVZ_CARI_HAREKET: "Cari Hareket",
  TODVZ_CARI_HAREKET_SATIRI: "Cari Hareket Satırı",
  TODVZ_SARRAF_FISI: "Sarraf Fişi",
  TODVZ_SARRAF_FISI_SATIRI: "Sarraf Fişi Satırı",
  TODVZ_ODEME_SATIRI: "Ödeme / Tahsilat Satırı",
  TODVZ_FATURA: "Fatura",
  TODVZ_FATURA_SATIRI: "Fatura Satırı",
  TODVZ_FATURA_ODEME: "Fatura Ödeme Satırı",
  TODVZ_FIS: "Döviz Fişi",
  TODVZ_FIS_SATIRI: "Döviz Fişi Satırı",
  TODVZ_CARI_DEKONT: "Cari Dekont",
  TODVZ_CARI_DEKONT_SATIRI: "Cari Dekont Satırı",
  TODVZ_BANKA_HAREKET: "Banka Hareketi",
  TODVZ_CEK_SENET: "Çek / Senet Kaydı",
  TODVZ_EMANET: "Emanet Kaydı",
  TODVZ_POS_CIHAZI: "POS Cihazı Tanımı",
  TODVZ_KULLANICI: "Kullanıcı Tanımı",
  TODVZ_URUN_STOK: "Ürün Stok Kaydı",
  TODVZ_STOK_HAREKET: "Stok Hareketi",
  TODVZ_VERESIYE: "Veresiye Kaydı",
  TODVZ_SIPARIS: "Sipariş Kaydı",
  TODVZ_TEKLIF: "Teklif Kaydı",
  TODVZ_TANIM: "Firma Tanımları (Varsayılan Sistem Hesabı)",
  TODVZ_CARI_KART_GRUBU: "Cari Kart Grubu",
  TODVZ_STOK_CARI_FIYAT_LISTESI: "Özel Fiyat Listesi",
  LKY_MOBIL_EMIR: "Mobil Alış/Satış Emri",
  LKY_MOBIL_CARI_AYAR: "Mobil Cari Ayarı",
  LKY_MOBIL_CARI_MAKAS: "Mobil Makas Tanımı",
};

  /**
   * Cari karta bağlı hareket ve kayıtları kontrol edip detaylı liste döndürür.
   */
  public static async getCariKartDependencies(
    idNum: number,
    pool: sql.ConnectionPool
  ): Promise<string[]> {
    const reasons: string[] = [];

    try {
      const q = `
        SELECT DISTINCT
          t.name AS tableName,
          c.name AS columnName
        FROM sys.tables t
        INNER JOIN sys.columns c ON t.object_id = c.object_id
        WHERE c.name IN ('CARI_KART_ID', 'BORCLU_ID', 'ALACAKLI_ID')
          AND t.name NOT IN ('TODVZ_CARI_KART', 'TODVZ_FOTOGRAF', 'TODVZ_CARI_FOTOGRAF')
          AND t.is_ms_shipped = 0;
      `;
      const res = await pool.request().query<{ tableName: string; columnName: string }>(q);

      const tableCounts = new Map<string, number>();

      for (const row of res.recordset || []) {
        try {
          const cntRes = await pool
            .request()
            .input("id", sql.Int, idNum)
            .query<{ cnt: number }>(
              `SELECT COUNT(1) AS cnt FROM dbo.[${row.tableName}] WITH (NOLOCK) WHERE [${row.columnName}] = @id`
            );
          const cnt = cntRes.recordset[0]?.cnt || 0;
          if (cnt > 0) {
            tableCounts.set(row.tableName, (tableCounts.get(row.tableName) || 0) + cnt);
          }
        } catch {}
      }

      for (const [tableName, count] of tableCounts.entries()) {
        const label = CariSqlRepository.CARI_TABLE_LABELS[tableName] || tableName;
        reasons.push(`${count} adet ${label}`);
      }
    } catch (err: any) {
      logger.warn("CariSqlRepository.getCariKartDependencies warning:", err);
    }

    return reasons;
  }

  public static async deleteViaProcedure(
    id: number | string,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<boolean> {
    const idNum = parseInt(String(id), 10);
    if (!idNum || isNaN(idNum)) {
      throw ApiError.badRequest("Geçersiz Cari Kart ID.");
    }

    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);

    // 1. Silme işlemi öncesinde ilişkili kayıt ve hareket kontrolü
    const dependencies = await CariSqlRepository.getCariKartDependencies(idNum, pool);
    if (dependencies.length > 0) {
      const reasonList = dependencies.map((d) => `• ${d}`).join("\n");
      throw ApiError.badRequest(
        `Bu cari kart silinemez! Karta ait ilişkili hareket ve kayıtlar bulunmaktadır:\n\n${reasonList}\n\nLütfen cari kartı silmeden önce bu kayıtları siliniz veya başka bir hesaba aktarınız.`
      );
    }

    try {
      const request = pool.request();
      request.input("CARI_KART_ID", sql.Int, idNum);

      logger.info(`[SODVZ_CARI_KART_SIL] Çağrılıyor: CARI_KART_ID=${idNum}`);

      const execQuery = `
        EXEC [dbo].[SODVZ_CARI_KART_SIL] @CARI_KART_ID = @CARI_KART_ID;
      `;

      await request.query(execQuery);
      return true;
    } catch (error: any) {
      logger.error(`CariSqlRepository.deleteViaProcedure(${id}) error:`, error);

      // Hata durumunda tekrar bağımlılık kontrolü yapıp varsa net raporla
      const afterDeps = await CariSqlRepository.getCariKartDependencies(idNum, pool);
      if (afterDeps.length > 0) {
        const reasonList = afterDeps.map((d) => `• ${d}`).join("\n");
        throw ApiError.badRequest(
          `Bu cari kart silinemez! Karta ait ilişkili hareket ve kayıtlar bulunmaktadır:\n\n${reasonList}\n\nLütfen cari kartı silmeden önce bu kayıtları siliniz veya başka bir hesaba aktarınız.`
        );
      }

      // Preceding errors veya raw error mesajından yabancı anahtar tablosunu bul
      const allMsgs = [
        error?.message || "",
        ...(error?.precedingErrors || []).map((pe: any) => pe?.message || ""),
      ].join(" ");

      if (allMsgs.includes("REFERENCE constraint") || allMsgs.includes("FOREIGN KEY constraint")) {
        const tableMatch = allMsgs.match(/table\s+["']?(?:dbo\.)?([^"',\s]+)["']?/i);
        const tbl = tableMatch ? tableMatch[1].toUpperCase() : "";
        const desc = CariSqlRepository.CARI_TABLE_LABELS[tbl] || tbl || "başka tablolar";
        throw ApiError.badRequest(
          `Bu cari kart silinemez! Veritabanında "${desc}" ile ilişkili bağlantılı kayıtlar bulunmaktadır. Lütfen önce bu kayıtları siliniz veya aktarınız.`
        );
      }

      // SQL Server stored procedure RAISERROR temizliği
      const cleanMsg = (error?.message || "")
        .replace(/.*(?:Error:|Msg \d+, Level \d+, State \d+, Procedure \w+, Line \d+)/i, "")
        .trim();

      if (cleanMsg && cleanMsg !== "Cari kart silinemedi") {
        throw ApiError.badRequest(
          cleanMsg.startsWith("Bu cari") ? cleanMsg : `Bu cari kart silinemez: ${cleanMsg}`
        );
      }

      throw ApiError.badRequest(
        "Bu cari kart veritabanında ilişkili hareketler veya bakiye bulunduğu için silinemez."
      );
    }
  }

  public static async create(
    data: CariKartInputDto,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<CariKartModel> {
    return CariSqlRepository.saveViaProcedure(data, null, dbContext);
  }

  public static async update(
    id: number | string,
    data: CariKartInputDto,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<CariKartModel | null> {
    return CariSqlRepository.saveViaProcedure(data, id, dbContext);
  }

  public static async delete(
    id: number | string,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<boolean> {
    return CariSqlRepository.deleteViaProcedure(id, dbContext);
  }
}
