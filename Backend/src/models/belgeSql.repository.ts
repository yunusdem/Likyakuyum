import { hazirlikKumesi } from "../config/semaOnbellegi.js";
import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { logger } from "../utils/logger.js";
import { ApiError } from "../utils/ApiError.js";
import { arbitrajDovizDetay, arbitrajTablosuVar, dovizBelgeKaynagiSql } from "./arbitrajEbelge.js";

export type DbContext = { dbServer?: string; dbName?: string };

export interface BelgeSablonModel {
  sablonId: number; kod: string; ad: string; tur: "BELGE" | "RAPOR"; fisTipi: number | null;
  duzenDosyasi: string; kagit: string; varsayilan: boolean; aktif: boolean; arsivDizini: string | null;
}

export type BelgeKaynak = "DOVIZ" | "FATURA" | "IRSALIYE" | "GIDER";

/**
 * Belge listesi satırı. `kaynak` DOVIZ ise fisId = TODVZ_FIS.FIS_ID ve fisTipi 0/1 (alış/satış);
 * diğerlerinde fisId = kaynak görünümündeki BELGE_ID, fisTipi = BELGE_TURU (0/1 fatura, 2 irsaliye, 3 gider)
 * ve PDF e-Belge kaynak ucundan (evrakTuru/belgeId/belgeTuru) alınır.
 */
export interface BelgeFisOzet {
  kaynak: BelgeKaynak; evrakTuru: number; belgeTuru: number;
  fisId: number; fisTipi: number; tipAdi: string; belgeNo: string; tarih: string; unvan: string;
  miktar: number | null; paraKodu: string; tutar: number; vezne: string; ettn: string; iptal: boolean;
  /** Birleşik durum: GONDERILDI | GONDERILMEDI | HATA | GONDERILIYOR | TASLAK | IPTAL | KONTROL_GEREKLI … */
  durum: string; hata: string | null;
  /** Geriye uyumluluk: TODVZ_EBELGE_GIDEN'deki ham gönderim durumu */
  gonderimDurumu: string | null;
}

export const BELGE_DURUMLARI = ["GONDERILMEDI", "GONDERILDI", "HATA", "GONDERILIYOR", "TASLAK", "IPTAL", "KONTROL_GEREKLI"] as const;
const DOVIZ_EVRAK_TURU = 99;
const FATURA_TUR_ADI: Record<number, string> = { 0: "Fatura", 1: "Fatura", 2: "e-İrsaliye", 3: "e-Gider" };

/**
 * Belge modülü veri erişimi.
 * - `TODVZ_BELGE_SABLON`: şablon meta'sı (yoksa oluşturulur, ALFIS1/STFIS1 eklenir).
 * - Fiş verisi yalnızca OKUNUR: `VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI` + `VODVZ_E_DOVIZ_BELGESI_XSLT`
 *   (e-Döviz gönderiminin okuduğu görünümlerle aynı; ICE'ye gidenle aynı veri).
 */
export class BelgeSqlRepository {
  private static hazirlanan = hazirlikKumesi();

  private static async pool(ctx?: DbContext): Promise<sql.ConnectionPool> {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    const anahtar = `${ctx?.dbServer || ""}|${ctx?.dbName || ""}`;
    if (!this.hazirlanan.has(anahtar)) { await this.ensureTablesExist(pool); this.hazirlanan.add(anahtar); }
    return pool;
  }

  private static readonly ensuredPools = new WeakMap<sql.ConnectionPool, Promise<void>>();

  public static async ensureTablesExist(pool: sql.ConnectionPool): Promise<void> {
    let pending = BelgeSqlRepository.ensuredPools.get(pool);
    if (!pending) {
      pending = BelgeSqlRepository.ensureTablesExistOnce(pool).catch((err) => {
        BelgeSqlRepository.ensuredPools.delete(pool);
        throw err;
      });
      BelgeSqlRepository.ensuredPools.set(pool, pending);
    }
    return pending;
  }

  private static async ensureTablesExistOnce(pool: sql.ConnectionPool): Promise<void> {
    try {
      await pool.request().query(`
        IF OBJECT_ID('dbo.TODVZ_BELGE_SABLON','U') IS NULL
        BEGIN TRY
          CREATE TABLE dbo.TODVZ_BELGE_SABLON (
            SABLON_ID     int IDENTITY(1,1) NOT NULL PRIMARY KEY,
            KOD           varchar(20)   NOT NULL UNIQUE,
            AD            nvarchar(100) NOT NULL,
            TUR           varchar(10)   NOT NULL,
            FIS_TIPI      tinyint       NULL,
            DUZEN_DOSYASI varchar(100)  NOT NULL,
            KAGIT         varchar(10)   NOT NULL DEFAULT 'A4',
            VARSAYILAN    bit           NOT NULL DEFAULT 0,
            AKTIF         bit           NOT NULL DEFAULT 1,
            ARSIV_DIZINI  nvarchar(200) NULL,
            EKLEME_ZAMANI datetime2     NOT NULL DEFAULT SYSDATETIME()
          );
        END TRY BEGIN CATCH IF ERROR_NUMBER() <> 2714 THROW; END CATCH;
        IF NOT EXISTS (SELECT 1 FROM dbo.TODVZ_BELGE_SABLON WHERE KOD='ALFIS1')
          INSERT INTO dbo.TODVZ_BELGE_SABLON (KOD,AD,TUR,FIS_TIPI,DUZEN_DOSYASI,KAGIT,VARSAYILAN,AKTIF)
          VALUES ('ALFIS1',N'Alış Fişi','BELGE',0,'belge/ALFIS1.json','A4',1,1);
        IF NOT EXISTS (SELECT 1 FROM dbo.TODVZ_BELGE_SABLON WHERE KOD='STFIS1')
          INSERT INTO dbo.TODVZ_BELGE_SABLON (KOD,AD,TUR,FIS_TIPI,DUZEN_DOSYASI,KAGIT,VARSAYILAN,AKTIF)
          VALUES ('STFIS1',N'Satış Fişi','BELGE',1,'belge/STFIS1.json','A4',1,1);
        IF OBJECT_ID('dbo.VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI','V') IS NULL
          THROW 50002, 'Döviz fişi görünümü (VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI) bu veritabanında bulunamadı.', 1;
      `);
    } catch (e) { logger.error("BelgeSqlRepository.ensureTablesExist hatası:", e); throw e; }
  }

  private static sablonMap(r: any): BelgeSablonModel {
    return { sablonId: r.SABLON_ID, kod: String(r.KOD).trim(), ad: String(r.AD || "").trim(), tur: r.TUR, fisTipi: r.FIS_TIPI ?? null,
      duzenDosyasi: String(r.DUZEN_DOSYASI).trim(), kagit: String(r.KAGIT || "A4").trim(), varsayilan: !!r.VARSAYILAN, aktif: !!r.AKTIF,
      arsivDizini: r.ARSIV_DIZINI ? String(r.ARSIV_DIZINI).trim() || null : null };
  }

  static async sablonlar(tur: "BELGE" | "RAPOR" | undefined, ctx?: DbContext): Promise<BelgeSablonModel[]> {
    const pool = await this.pool(ctx);
    const res = await pool.request().input("tur", sql.VarChar(10), tur || null)
      .query(`SELECT * FROM dbo.TODVZ_BELGE_SABLON WHERE AKTIF=1 AND (@tur IS NULL OR TUR=@tur) ORDER BY TUR, FIS_TIPI, VARSAYILAN DESC, KOD`);
    return res.recordset.map(this.sablonMap);
  }

  static async sablonBul(kod: string, ctx?: DbContext): Promise<BelgeSablonModel> {
    const pool = await this.pool(ctx);
    const res = await pool.request().input("kod", sql.VarChar(20), kod.trim().toUpperCase())
      .query(`SELECT TOP 1 * FROM dbo.TODVZ_BELGE_SABLON WHERE KOD=@kod`);
    if (!res.recordset[0]) throw ApiError.notFound(`Şablon bulunamadı: ${kod}`);
    const s = this.sablonMap(res.recordset[0]);
    if (!s.aktif) throw ApiError.badRequest(`Şablon pasif: ${kod}`);
    return s;
  }

  static async varsayilanSablon(fisTipi: number, ctx?: DbContext): Promise<BelgeSablonModel> {
    const pool = await this.pool(ctx);
    const res = await pool.request().input("tip", sql.TinyInt, fisTipi)
      .query(`SELECT TOP 1 * FROM dbo.TODVZ_BELGE_SABLON WHERE TUR='BELGE' AND AKTIF=1 AND FIS_TIPI=@tip ORDER BY VARSAYILAN DESC, SABLON_ID`);
    if (!res.recordset[0]) throw ApiError.notFound(`${fisTipi === 1 ? "Satış" : "Alış"} fişi için aktif şablon yok.`);
    return this.sablonMap(res.recordset[0]);
  }

  /**
   * Fişi FIS_ID veya belge numarasıyla (DIA2026…/DIS2026…) bulur; iptal fiş de döner
   * (önizlemede İPTAL filigranı basılır). Belge içeriği XSLT görünümünden tamamlanır.
   */
  /**
   * ettn (isteğe bağlı): çok satırlı döviz fişinde her satır ayrı e-Döviz belgesidir (ayrı ETTN, aynı belge no); verilirse
   * yalnız o satırın belgesi okunur (mobil cari çıktısı, docs/MOBIL_CARI_YOL_HARITASI.md). Verilmezse eski davranış.
   */
  static async fisDetay(p: { fisId?: number; belgeNo?: string; ettn?: string }, ctx?: DbContext): Promise<Record<string, any>> {
    if (!p.fisId && !p.belgeNo) throw ApiError.badRequest("fisId veya belgeNo verilmelidir.");
    const pool = await this.pool(ctx);
    const res = await pool.request()
      .input("id", sql.Int, p.fisId || null)
      .input("ettn", sql.VarChar(60), p.ettn?.trim() || null)
      .input("no", sql.VarChar(40), p.belgeNo?.trim().toUpperCase() || null).query(`
      -- FIS_* kolonları: XSLT görünümünde tutar/vezne yoksa belgeVeri bunlara düşer.
      -- FIS_GISE_USD_KURU: USD karşılığı (döviz kuru ÷ USD gişe kuru), ICE'ye giden girdiyle aynı kaynak (ebelgeKaynak dovizDetay).
      SELECT TOP 2 D.*, RTRIM(I.KOD) AS ISTATISTIK_KOD, I.FIS_TIPI AS ISTATISTIK_FIS_TIPI,
        RTRIM(VZ.KOD) AS FIS_VEZNE_KODU, F.ODEME_TUTARI AS FIS_ODEME_TUTARI, F.TOPLAM_TUTAR AS FIS_TOPLAM_TUTAR,
        F.GISE_USD_KURU AS FIS_GISE_USD_KURU
      FROM dbo.VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI D
      LEFT JOIN dbo.TODVZ_FIS F ON F.FIS_ID=D.BELGE_ID
      LEFT JOIN dbo.TODVZ_VEZNE VZ ON VZ.VEZNE_ID=F.VEZNE_ID
      LEFT JOIN dbo.TODVZ_ISTATISTIK I ON I.ISTATISTIK_ID=F.ISTATISTIK_ID
      WHERE (@id IS NULL OR D.BELGE_ID=@id) AND (@no IS NULL OR RTRIM(D.BELGE_NO)=@no) AND (@ettn IS NULL OR RTRIM(D.ETTN)=@ettn);
    `);
    const basliklar = res.recordset;
    // Arbitraj karşı bacağı görünümde yoktur: belge ana fişin görünüm satırı şablon alınarak kurulur (docs/ARBITRAJ_EBELGE_RAPOR.md A3, A8)
    if (basliklar.length === 0 && p.belgeNo?.trim()) {
      const bacak = await arbitrajDovizDetay(pool, { belgeId: p.fisId || null, belgeNo: p.belgeNo });
      if (bacak && (!p.ettn?.trim() || String(bacak.ETTN || "").trim().toLowerCase() === p.ettn.trim().toLowerCase())) return bacak;
    }
    if (basliklar.length === 0) throw ApiError.notFound(`Döviz fişi bulunamadı (${p.belgeNo || "fiş " + p.fisId}).`);
    if (basliklar.length > 1) throw ApiError.conflict("Birden fazla fiş eşleşti; belge numarasıyla arayın.");
    const baslik = basliklar[0];
    let detay: Record<string, any> = {};
    try {
      const x = await pool.request().input("id", sql.Int, baslik.BELGE_ID).input("no", sql.VarChar(40), String(baslik.BELGE_NO || "").trim())
        .input("ettn", sql.VarChar(60), p.ettn?.trim() || null).query(`
        SELECT TOP 1 X.* FROM dbo.VODVZ_E_DOVIZ_BELGESI_XSLT X WHERE X.FIS_ID=@id AND RTRIM(X.ID)=@no AND (@ettn IS NULL OR RTRIM(X.UUID)=@ettn)`);
      detay = x.recordset[0] || {};
    } catch (e) { logger.warn("Belge: XSLT görünümü okunamadı, yalnızca başlık kullanılıyor.", e); }
    return { ...detay, ...baslik };
  }

  /**
   * Belge listesi — tüm kaynaklar tek listede (yönetici kararı 14.09.2026):
   * e-Döviz fişleri (`VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI`, iptaller dahil) + fatura / e-İrsaliye / e-Gider
   * (`VODVZ_GONDERIME_HAZIR_E_BELGE`, EVRAK_TURU=0, BELGE_TURU 0–3). Durum, e-Belge Kaynak ekranıyla aynı
   * mantıkla birleşir: giden kutusu (TODVZ_EBELGE_GIDEN) → kaynak işlem kaydı (TODVZ_EBELGE_KAYNAK) → görünümdeki eski durum.
   * `kaynak` boşsa hepsi; `tip` (0 alış / 1 satış) yalnızca döviz fişlerine uygulanır ve seçilince diğer kaynaklar elenir.
   */
  static async fisler(f: { kaynak?: BelgeKaynak; tip?: number; durum?: string; baslangic?: string; bitis?: string; arama?: string; sayfa?: number; boyut?: number }, ctx?: DbContext) {
    const pool = await this.pool(ctx);
    const boyut = Math.min(Math.max(f.boyut || 50, 1), 200), sayfa = Math.max(f.sayfa || 1, 1);
    const nesneler = await pool.request().query(`
      SELECT OBJECT_ID('dbo.VODVZ_GONDERIME_HAZIR_E_BELGE','V') belgeGorunumu, OBJECT_ID('dbo.TODVZ_EBELGE_KAYNAK','U') kaynakTablosu, OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') gidenTablosu`);
    const n = nesneler.recordset[0] || {};
    // Arbitraj karşı bacağı fişin ek e-Döviz belgesidir (docs/ARBITRAJ_EBELGE_RAPOR.md A8); tutarı bacağın TL'si
    const dovizKaynagi = dovizBelgeKaynagiSql(await arbitrajTablosuVar(pool));
    const faturaVar = !!n.belgeGorunumu, kaynakVar = !!n.kaynakTablosu, gidenVar = !!n.gidenTablosu;
    const durumFiltre = f.durum && (BELGE_DURUMLARI as readonly string[]).includes(f.durum) ? f.durum : null;

    const faturaSql = faturaVar ? `
        UNION ALL
        SELECT 0, V.BELGE_ID, V.BELGE_TURU, 'FATURA', RTRIM(V.BELGE_NO), V.TARIH, RTRIM(V.UNVAN),
          NULL, RTRIM(V.PARA_KODU), V.MIKTAR, '', RTRIM(ISNULL(V.ETTN,'')), 0, V.E_BELGE_DURUMU, V.E_BELGE_HATA_ACIKLAMASI, 0
        FROM dbo.VODVZ_GONDERIME_HAZIR_E_BELGE V
        WHERE V.EVRAK_TURU=0 AND V.BELGE_TURU IN (0,1,2,3)` : "";
    const kaynakApply = kaynakVar ? `
      OUTER APPLY (SELECT TOP 1 R.DURUM, R.HATA FROM dbo.TODVZ_EBELGE_KAYNAK R
        WHERE (K.arbitraj=0 AND R.ANAHTAR=CONCAT(K.evrakTuru,':',K.belgeId,':',K.belgeTuru))
          OR (K.kaynak='DOVIZ' AND R.ANAHTAR=CONCAT(K.evrakTuru,':',K.belgeId,':',K.belgeTuru,':',K.belgeNo))
        ORDER BY CASE WHEN R.DURUM='HATA' THEN 1 ELSE 0 END, R.TARIH DESC) R` : `
      CROSS APPLY (SELECT CAST(NULL AS varchar(30)) DURUM, CAST(NULL AS nvarchar(2000)) HATA) R`;
    const gidenApply = gidenVar ? `
      OUTER APPLY (SELECT TOP 1 G.GONDERIM_DURUMU, G.ICE_RESPONSE_MESAJ FROM dbo.TODVZ_EBELGE_GIDEN G
        WHERE G.BELGE_NO=K.belgeNo OR G.UUID=NULLIF(K.ettn,'') ORDER BY G.OLUSTURMA_TARIHI DESC) G` : `
      CROSS APPLY (SELECT CAST(NULL AS varchar(30)) GONDERIM_DURUMU, CAST(NULL AS nvarchar(2000)) ICE_RESPONSE_MESAJ) G`;

    const res = await pool.request()
      .input("kaynak", sql.VarChar(10), f.kaynak || null)
      .input("tip", sql.Int, f.tip ?? null)
      .input("durum", sql.VarChar(30), durumFiltre)
      .input("bas", sql.Date, f.baslangic || null).input("bit", sql.Date, f.bitis || null)
      .input("arama", sql.NVarChar(100), f.arama?.trim() ? `%${f.arama.trim()}%` : null)
      .input("atla", sql.Int, (sayfa - 1) * boyut).input("al", sql.Int, boyut).query(`
      ;WITH K AS (
        -- Görünümde yalnızca BELGE_ID, FIS_TIPI, BELGE_NO, TARIH, UNVAN, MIKTAR, PARA_KODU, ETTN, IPTAL, E_BELGE_DURUMU
        -- kolonları garanti (ebelgeKaynak listesiyle aynı). Tutar ve vezne TODVZ_FIS / TODVZ_VEZNE'den okunur.
        SELECT ${DOVIZ_EVRAK_TURU} evrakTuru, D.BELGE_ID belgeId, D.FIS_TIPI belgeTuru, 'DOVIZ' kaynak, RTRIM(D.BELGE_NO) belgeNo, D.TARIH tarih, RTRIM(D.UNVAN) unvan,
          D.MIKTAR miktar, RTRIM(D.PARA_KODU) paraKodu, CASE WHEN D.ARBITRAJ=1 THEN D.ARB_TL ELSE ISNULL(F.ODEME_TUTARI, F.TOPLAM_TUTAR) END tutar, RTRIM(ISNULL(V.KOD,'')) vezne,
          RTRIM(ISNULL(D.ETTN,'')) ettn, ISNULL(D.IPTAL,0) iptal, D.E_BELGE_DURUMU eskiDurum, D.E_BELGE_HATA_ACIKLAMASI eskiHata, D.ARBITRAJ arbitraj
        FROM ${dovizKaynagi} D
        LEFT JOIN dbo.TODVZ_FIS F ON F.FIS_ID=D.BELGE_ID
        LEFT JOIN dbo.TODVZ_VEZNE V ON V.VEZNE_ID=F.VEZNE_ID${faturaSql}
      )
      SELECT K.*, G.GONDERIM_DURUMU gonderimDurumu,
        -- Gönderim kuyruğu görünmez (docs/EBELGE_KUYRUK_YOL_HARITASI.md): sonucu beklenen belge "Gönderildi"
        CASE WHEN K.iptal=1 THEN 'IPTAL' ELSE COALESCE(CASE WHEN G.GONDERIM_DURUMU IN ('KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR') THEN 'GONDERILDI' ELSE G.GONDERIM_DURUMU END, R.DURUM,
          CASE WHEN NULLIF(RTRIM(K.eskiHata),'') IS NOT NULL THEN 'HATA'
               WHEN ISNULL(K.eskiDurum,0)=0 AND (K.kaynak='DOVIZ' OR NULLIF(K.ettn,'') IS NULL) THEN 'GONDERILMEDI'
               ELSE 'KONTROL_GEREKLI' END) END durum,
        CASE WHEN G.GONDERIM_DURUMU IN ('KUYRUKTA','GONDERILIYOR','BELIRSIZ','ONAYLANIYOR') THEN NULL ELSE COALESCE(G.ICE_RESPONSE_MESAJ, R.HATA, K.eskiHata) END hata
      INTO #F
      FROM K${kaynakApply}${gidenApply}
      WHERE (@kaynak IS NULL OR (@kaynak='DOVIZ' AND K.kaynak='DOVIZ')
          OR (@kaynak='FATURA' AND K.kaynak='FATURA' AND K.belgeTuru IN (0,1))
          OR (@kaynak='IRSALIYE' AND K.kaynak='FATURA' AND K.belgeTuru=2)
          OR (@kaynak='GIDER' AND K.kaynak='FATURA' AND K.belgeTuru=3))
        AND (@tip IS NULL OR (K.kaynak='DOVIZ' AND K.belgeTuru=@tip))
        AND (@bas IS NULL OR CAST(K.tarih AS date)>=@bas) AND (@bit IS NULL OR CAST(K.tarih AS date)<=@bit)
        AND (@arama IS NULL OR K.belgeNo LIKE @arama OR K.unvan LIKE @arama OR K.ettn LIKE @arama);
      SELECT COUNT(*) toplam FROM #F WHERE @durum IS NULL OR durum=@durum;
      SELECT * FROM #F WHERE @durum IS NULL OR durum=@durum ORDER BY tarih DESC, belgeId DESC OFFSET @atla ROWS FETCH NEXT @al ROWS ONLY;
      DROP TABLE #F;
    `);
    const sets = res.recordsets as any[];
    const kayitlar: BelgeFisOzet[] = sets[1].map((r: any) => {
      const doviz = r.kaynak === "DOVIZ";
      const belgeTuru = Number(r.belgeTuru);
      const kaynak: BelgeKaynak = doviz ? "DOVIZ" : belgeTuru === 2 ? "IRSALIYE" : belgeTuru === 3 ? "GIDER" : "FATURA";
      return {
        kaynak, evrakTuru: Number(r.evrakTuru), belgeTuru,
        fisId: Number(r.belgeId), fisTipi: belgeTuru,
        tipAdi: doviz ? (belgeTuru === 1 ? "Satış" : "Alış") : (FATURA_TUR_ADI[belgeTuru] || `Tür ${belgeTuru}`),
        belgeNo: String(r.belgeNo || "").trim(), tarih: r.tarih ? new Date(r.tarih).toISOString() : "", unvan: String(r.unvan || "").trim(),
        miktar: doviz ? Number(r.miktar || 0) : null, paraKodu: String(r.paraKodu || "").trim(), tutar: Number(r.tutar || 0),
        vezne: String(r.vezne || "").trim(), ettn: String(r.ettn || "").trim(), iptal: !!r.iptal,
        durum: String(r.durum || "GONDERILMEDI"), hata: r.hata ? String(r.hata).trim() || null : null,
        gonderimDurumu: r.gonderimDurumu ?? null,
      };
    });
    return { toplam: Number(sets[0][0]?.toplam || 0), sayfa, boyut, kayitlar };
  }

  /**
   * Fiş çıktıları için firma kimliği: TODVZ_TANIM + vergi dairesi / il / ilçe adları (TODVZ_TABLO_MADDESI).
   * Okunamazsa null (fiş yine basılır, firma alanları boş kalır). Belge tablolarının hazırlığından (döviz görünümü
   * denetimi) geçmez: döviz görünümü olmayan firmada da (kuyum / perakende fişi) firma bilgisi gelmelidir.
   */
  static async firmaKimlikSatiri(ctx?: DbContext): Promise<Record<string, any> | null> {
    try {
      const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
      const res = await pool.request().query(`
        SELECT TOP 1 T.*, RTRIM(ISNULL(VD.AD,'')) VERGI_DAIRESI_ADI, RTRIM(ISNULL(ILC.AD,'')) ILCE_ADI, RTRIM(ISNULL(IL.AD,'')) IL_ADI
        FROM dbo.TODVZ_TANIM T
        LEFT JOIN dbo.TODVZ_TABLO_MADDESI VD ON VD.TABLO_MADDESI_ID=T.VERGI_DAIRESI_ID AND VD.TUR=0
        LEFT JOIN dbo.TODVZ_TABLO_MADDESI ILC ON ILC.TABLO_MADDESI_ID=T.ILCE_ID AND ILC.TUR=2
        LEFT JOIN dbo.TODVZ_TABLO_MADDESI IL ON IL.TABLO_MADDESI_ID=T.IL_ID AND IL.TUR=3`);
      return res.recordset[0] || null;
    } catch (e) { logger.warn("Belge: firma kimliği okunamadı.", e); return null; }
  }

  /** Kayıtlı döviz fişinin belge numarası ve ETTN'si (fiş çıktısında ekrandakinden önceliklidir). */
  static async dovizFisKimligi(fisId: number, ctx?: DbContext): Promise<{ belgeNo: string; ettn: string } | null> {
    try {
      const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
      const res = await pool.request().input("id", sql.Int, fisId).query(`
        SELECT TOP 1 RTRIM(ISNULL(D.BELGE_NO,'')) belgeNo, RTRIM(ISNULL(D.ETTN,'')) ettn
        FROM dbo.VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI D WHERE D.BELGE_ID=@id`);
      return res.recordset[0] || null;
    } catch (e) { logger.warn(`Belge: fiş ${fisId} kimliği okunamadı.`, e); return null; }
  }

  /**
   * Fiş dizaynı (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md FD3–FD4): fişin istatistiğinin Fiş Dizayn Tipi (kayıtlı fişte fiş
   * kaydından, değilse istekteki istatistikten) ve kullanıcı kartındaki ayar. Kolonlar göç 053 / eski veritabanında yoksa null.
   * Okuma hatası baskıyı durdurmaz (dizayn 0).
   */
  static async fisDizaynBilgisi(
    g: { tur: "DOVIZ" | "SARRAF"; fisId?: number | null; istatistikId?: number | null; istatistikKodu?: string | null; kullaniciId?: number | null },
    ctx?: DbContext
  ): Promise<{ istatistik: number | null; kart: number | null }> {
    try {
      const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
      const kolon = g.tur === "DOVIZ" ? "DOVIZ_FIS_DIZAYN" : "SARRAF_FIS_DIZAYN";
      const tamsayi = (v: unknown) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
      const res = await pool.request()
        .input("tur", sql.VarChar(10), g.tur)
        .input("fisId", sql.Int, tamsayi(g.fisId))
        .input("istId", sql.Int, tamsayi(g.istatistikId))
        .input("kod", sql.VarChar(20), String(g.istatistikKodu ?? "").trim() || null)
        .input("kid", sql.Int, tamsayi(g.kullaniciId)).query(`
        DECLARE @ist INT = @istId, @dz INT = NULL, @kart INT = NULL;
        -- Ekranda seçilen istatistik kodu/ID önceliklidir; gönderilmediyse kayıtlı fişin istatistiğinden okunur
        IF @ist IS NULL AND @kod IS NULL AND @fisId IS NOT NULL AND @tur = 'DOVIZ'
          SELECT @ist = ISTATISTIK_ID FROM dbo.TODVZ_FIS WHERE FIS_ID = @fisId;
        IF @ist IS NULL AND @kod IS NULL AND @fisId IS NOT NULL AND @tur = 'SARRAF' AND COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'ISTATISTIK_ID') IS NOT NULL
          EXEC sp_executesql N'SELECT @i = ISTATISTIK_ID FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID = @f',
            N'@f INT, @i INT OUTPUT', @f = @fisId, @i = @ist OUTPUT;
        IF @ist IS NOT NULL
          SELECT @dz = FIS_DIZAYN_TIPI FROM dbo.TODVZ_ISTATISTIK WHERE ISTATISTIK_ID = @ist;
        IF @dz IS NULL AND @kod IS NOT NULL
          SELECT TOP 1 @dz = FIS_DIZAYN_TIPI FROM dbo.TODVZ_ISTATISTIK WHERE LTRIM(RTRIM(KOD)) = @kod ORDER BY ISTATISTIK_ID;
        IF @dz IS NULL AND @fisId IS NOT NULL AND @tur = 'DOVIZ'
          SELECT TOP 1 @dz = I.FIS_DIZAYN_TIPI FROM dbo.TODVZ_FIS F INNER JOIN dbo.TODVZ_ISTATISTIK I ON I.ISTATISTIK_ID = F.ISTATISTIK_ID WHERE F.FIS_ID = @fisId;
        IF @dz IS NULL AND @fisId IS NOT NULL AND @tur = 'SARRAF' AND COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'ISTATISTIK_ID') IS NOT NULL
          EXEC sp_executesql N'SELECT TOP 1 @d = I.FIS_DIZAYN_TIPI FROM dbo.TODVZ_SARRAF_FISI F INNER JOIN dbo.TODVZ_ISTATISTIK I ON I.ISTATISTIK_ID = F.ISTATISTIK_ID WHERE F.SARRAF_FISI_ID = @f',
            N'@f INT, @d INT OUTPUT', @f = @fisId, @d = @dz OUTPUT;
        IF @kid IS NOT NULL AND COL_LENGTH('dbo.TODVZ_KULLANICI', '${kolon}') IS NOT NULL
          EXEC sp_executesql N'SELECT @k = ${kolon} FROM dbo.TODVZ_KULLANICI WHERE KULLANICI_ID = @u', N'@u INT, @k INT OUTPUT', @u = @kid, @k = @kart OUTPUT;
        SELECT @dz AS DIZAYN, @kart AS KART;`);
      const r = res.recordset[0] || {};
      return { istatistik: r.DIZAYN ?? null, kart: r.KART ?? null };
    } catch (e) {
      logger.warn("Belge: fiş dizaynı okunamadı, dizayn 0 kullanılıyor.", e);
      return { istatistik: null, kart: null };
    }
  }

  /** Firma tanımındaki belge dizini (arşiv kökü için ikinci öncelik). */
  static async firmaBelgeDizini(ctx?: DbContext): Promise<string | null> {
    try {
      const pool = await this.pool(ctx);
      const res = await pool.request().query(`SELECT TOP 1 LTRIM(RTRIM(ISNULL([BELGE_DIZINI],''))) dizin FROM [dbo].[TODVZ_TANIM]`);
      return res.recordset[0]?.dizin || null;
    } catch (e) { logger.warn("Belge: TODVZ_TANIM.BELGE_DIZINI okunamadı.", e); return null; }
  }
}
