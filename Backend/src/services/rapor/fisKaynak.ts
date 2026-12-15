import sql from "mssql";
import { TL_PARA_SQL, type RaporParametreler } from "./raporOrtak.js";
import { PERAKENDE_SATIR_PARASI, belgeTablolari, sarrafAdetliKurSql, type BelgeTablolari } from "./kaynak.js";

/**
 * Sektör bölümleri için birleşik fiş kaynağı (docs/SEKTORLU_RAPORLAR_YOL_HARITASI.md K1 / K10 / B22, docs/RAPOR_ESITLEME_UYGULAMA.md 1.7).
 * Fiş okuyan raporlar `dbo.TODVZ_FIS F JOIN dbo.TODVZ_FIS_SATIRI S` yerine buradaki `F` ve `S` türetilmiş tablolarını kullanır; kolon adları
 * TODVZ_FIS / TODVZ_FIS_SATIRI ile aynıdır, ek olarak `BOLUM` (1 Döviz fişi, 2 Sarraf fişi, 3 Perakende fişi, 4 Ticari fiş) gelir.
 * Bölümler firmanın lisansına göre süzülür. Yalnızca SELECT.
 *
 * Eşlemeler:
 *  - Sarraf fişi: FIS_NO → BELGE_NO, SAAT → ZAMAN, ürün → PARA_ID; miktar ürün tipine göre gram ya da adet (Kâr/Zarar ile aynı kural); işçilik → ISCILIK (TL);
 *    IPTAL / IPTAL_TARIHI (göç 056; kolon yoksa 0).
 *  - Perakende / ticari fiş (TODVZ_FATURA): FATURA_NO → BELGE_NO, ALICI_UNVAN → UNVAN, ALICI_VKN_TCKN → VERGI_KIMLIK_NO, saat UTC → İstanbul (+3),
 *    FATURA_TIPI 1 → satış, IPTAL kolonu (göç 056) ya da E_BELGE_DURUMU 4 → IPTAL, IPTAL_TARIHI; tutarlar fatura kuruyla TL. Perakende barkodsuz satır: stok parası ve miktarı; barkodlu satır: HAS gramı
 *    (para = HAS); ticari satır: fatura parası (yoksa TL), miktar = adet. Kimlik alanları (meslek, doğum tarihi, uyruk, pasaport …) bu fişlerde yoktur → NULL.
 *  - Komisyon, BSMV, KMV yalnız döviz fişinde vardır; diğer bölümlerde 0.
 * FIS_ID kaynaklar arasında tekildir (sarraf +500.000.000, perakende +1.000.000.000, ticari +1.500.000.000) → `S.FIS_ID=F.FIS_ID` aynen çalışır.
 */

export const BOLUM_ADI: Record<number, string> = { 1: "Döviz fişi", 2: "Sarraf fişi", 3: "Perakende fişi", 4: "Ticari fiş" };
export const FIS_ID_KAYMASI: Record<number, number> = { 1: 0, 2: 500000000, 3: 1000000000, 4: 1500000000 };

/** Lisansa göre bölümler (K10): modül listesi null = kısıt yok; tablo yoksa bölüm zaten yok */
export function acikBolumler(moduller: string[] | null | undefined, d: { sarraf: boolean; perakende: boolean; ticariSatir: boolean }): Set<number> {
  const acik = (kod: string) => moduller == null || moduller.includes(kod);
  const b = new Set<number>();
  if (acik("vezne:vezne/doviz-fisi-kayit")) b.add(1);
  if (d.sarraf && acik("vezne:vezne/sarraf-fisi-kayit")) b.add(2);
  if (d.perakende && acik("vezne:vezne/perakende-fisi-kayit")) b.add(3);
  if (d.ticariSatir && (moduller == null || moduller.some(m => m === "ticari" || m.startsWith("ticari:")))) b.add(4);
  return b;
}

export interface FisKaynagi {
  /** `FROM ${F}` — türetilmiş fiş tablosu, takma adı F */
  F: string;
  /** `JOIN ${S} ON S.FIS_ID=F.FIS_ID` — türetilmiş fiş satırı tablosu, takma adı S */
  S: string;
  /** Kaynağa giren bölümler */
  bolumler: Set<number>;
  d: BelgeTablolari;
  /** Bölüm adı (satıra `bolumAd` yazmak için) */
  bolumAd(bolum: any): string;
}

const F_KOLONLARI = `FIS_ID, BOLUM, VEZNE_ID, TIP, TARIH, ZAMAN, SERI_NO, BELGE_NO, ISTATISTIK_ID, CARI_KART_ID, UNVAN, KISILIK_TIPI, UYRUK_ID, ULKE_ID, VERGI_DAIRESI_ID,
    VERGI_KIMLIK_NO, BABA_ADI, ADRES, PASAPORT_NO, TOPLAM_TUTAR, ODEME_TUTARI, EKLEYEN_ID, EKLEME_ZAMANI, GISE_USD_KURU, IPTAL, IPTAL_TARIHI, DOGUM_TARIHI, DOGUM_YERI,
    KIMLIK_SERI_NO, ANNE_ADI, MASAK_LISTESINDE_VAR, MESLEK_ID, SUPHELI_ISLEMLER_YETKILI_ID, BELGE_TURU, TELEFON_NO`;
/** SERI_NO: döviz fişi satırının kendi seri numarası (e-Döviz döneminde her satır ayrı belge; eski MASAK / vergi raporları satır serisini basar — denetim 24.11.2026); öteki fişlerde NULL */
const S_KOLONLARI = `FIS_ID, BOLUM, SATIR_NO, PARA_ID, MIKTAR, KUR, GISE_KURU, TUTAR, KOMISYON_ORANI, KOMISYON, BMV_ORANI, BMV, ISCILIK, KDV_ORANI, KDV, KMV_ORANI, KMV, SERI_NO`;

/** Arbitraj karşı bacağının birleşik kaynaktaki kimlik kayması (FIS_ID = 250.000.000 + ARBITRAJ_ID; döviz bölümü) */
const ARBITRAJ_KAYMASI = 250000000;

/**
 * Fiş satırının e-Belge › Kaynak'ta görünen belge numarası (docs/EBELGE_SIRA_VE_HIZ.md S4; kural EbelgeKaynakRepository.list ile aynı).
 * `uygula` FROM'daki birleşik kaynağın (F, S) arkasına eklenir, `ifade` SELECT'te okunur:
 *  - Döviz fişi satırı: satırın e-Döviz belge no'su (TODVZ_FIS_SATIRI.BELGE_NO; Kaynak'ın e-Döviz görünümü her satırı bu numarayla verir), boşsa fişin
 *    belge no'su. Arbitraj bacağı: bacağın belge no'su (TODVZ_FIS_ARBITRAJ.BELGE_NO).
 *  - Sarraf fişi: gönderilmiş ya da gönderimi süren belgede kaynak kaydındaki numara (TODVZ_EBELGE_KAYNAK, anahtar 0:fiş:1 satış / 0:fiş:3 alış), değilse
 *    fişin Belge No'su (IRSALIYE_NO), o da yoksa kaynak kaydındaki numara; hiçbiri yoksa boş. Seri no (FIS_NO) belge no değildir.
 *  - Perakende / ticari fiş: fatura no (birleşik kaynağın BELGE_NO'su; Kaynak da onu gösterir).
 * Kolon / tablo yoksa ilgili parça boş geçer (fişin kendi belge no'su).
 */
export async function kaynakBelgeNoSql(pool: sql.ConnectionPool): Promise<{ uygula: string; ifade: string }> {
  const v = (await pool.request().query(`SELECT
    CASE WHEN COL_LENGTH('dbo.TODVZ_FIS_SATIRI','BELGE_NO') IS NULL THEN 0 ELSE 1 END satirBelge,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FIS_ARBITRAJ','BELGE_NO') IS NULL THEN 0 ELSE 1 END arbitrajBelge,
    CASE WHEN OBJECT_ID('dbo.TODVZ_SARRAF_FISI','U') IS NULL OR COL_LENGTH('dbo.TODVZ_SARRAF_FISI','IRSALIYE_NO') IS NULL THEN 0 ELSE 1 END sarrafBelge,
    CASE WHEN OBJECT_ID('dbo.TODVZ_EBELGE_KAYNAK','U') IS NULL THEN 0 ELSE 1 END kaynakKaydi`)).recordset[0] || {};
  const fisNo = "RTRIM(ISNULL(F.BELGE_NO,''))";
  const parcalar: string[] = [], dovizNo: string[] = [];
  if (v.satirBelge) {
    parcalar.push(`OUTER APPLY (SELECT TOP 1 NULLIF(RTRIM(KBS0.BELGE_NO),'') no FROM dbo.TODVZ_FIS_SATIRI KBS0
        WHERE F.BOLUM=1 AND F.FIS_ID<${ARBITRAJ_KAYMASI} AND KBS0.FIS_ID=F.FIS_ID AND KBS0.SATIR_NO=S.SATIR_NO) KBD`);
    dovizNo.push("KBD.no");
  }
  if (v.arbitrajBelge) {
    parcalar.push(`OUTER APPLY (SELECT TOP 1 NULLIF(RTRIM(KBA0.BELGE_NO),'') no FROM dbo.TODVZ_FIS_ARBITRAJ KBA0
        WHERE F.BOLUM=1 AND F.FIS_ID>=${ARBITRAJ_KAYMASI} AND F.FIS_ID<${FIS_ID_KAYMASI[2]} AND KBA0.ARBITRAJ_ID=F.FIS_ID-${ARBITRAJ_KAYMASI}) KBA`);
    dovizNo.push("KBA.no");
  }
  let sarraf = "''";
  if (v.sarrafBelge) {
    const kayit = v.kaynakKaydi
      ? `OUTER APPLY (SELECT TOP 1 KBR0.DURUM, NULLIF(RTRIM(KBR0.BELGE_NO),'') no FROM dbo.TODVZ_EBELGE_KAYNAK KBR0
          WHERE KBR0.ANAHTAR=CONCAT('0:',KBF0.SARRAF_FISI_ID,':',CASE WHEN KBF0.TIP=0 THEN 3 ELSE 1 END) ORDER BY KBR0.TARIH DESC) KBR`
      : "OUTER APPLY (SELECT CAST(NULL AS varchar(30)) DURUM, CAST(NULL AS varchar(40)) no) KBR";
    parcalar.push(`OUTER APPLY (SELECT TOP 1 NULLIF(RTRIM(KBF0.IRSALIYE_NO),'') belge, KBR.DURUM durum, KBR.no kayitNo FROM dbo.TODVZ_SARRAF_FISI KBF0
        ${kayit}
        WHERE F.BOLUM=2 AND KBF0.SARRAF_FISI_ID=F.FIS_ID-${FIS_ID_KAYMASI[2]}) KBF`);
    sarraf = `ISNULL(CASE WHEN KBF.durum IS NOT NULL AND KBF.durum NOT IN ('GONDERILMEDI','HATA') THEN COALESCE(KBF.kayitNo, KBF.belge)
      ELSE COALESCE(KBF.belge, KBF.kayitNo) END, '')`;
  }
  return {
    uygula: parcalar.join("\n      "),
    ifade: `CASE F.BOLUM WHEN 1 THEN ${dovizNo.length ? `COALESCE(${dovizNo.join(", ")}, ${fisNo})` : fisNo} WHEN 2 THEN ${sarraf} ELSE ${fisNo} END`,
  };
}

/**
 * Birleşik fiş kaynağı. `yalniz`: yalnız bu bölümler (lisansla kesişimi alınır) — döviz fişine özgü raporlar için [1].
 * Tek bölüm Döviz ise türetilmiş tablo TODVZ_FIS'in kendisidir (tüm kolonlar, aynı sorgu planı).
 */
export async function fisKaynagi(pool: sql.ConnectionPool, p: RaporParametreler, secenek?: { yalniz?: number[] }): Promise<FisKaynagi> {
  const d = await belgeTablolari(pool);
  let bolumler = acikBolumler(p.acikModuller, d);
  if (secenek?.yalniz) bolumler = new Set([...bolumler].filter(b => secenek.yalniz!.includes(b)));
  const bolumAd = (b: any) => BOLUM_ADI[Number(b)] || "";
  const dovizF = `(SELECT F0.*, CAST(1 AS int) BOLUM FROM dbo.TODVZ_FIS F0) F`, dovizS = `(SELECT S0.*, CAST(1 AS int) BOLUM FROM dbo.TODVZ_FIS_SATIRI S0) S`;
  if (!bolumler.size) {
    // Hiç bölüm açık değilse boş sonuç dönsün diye döviz kaynağı 1=0 ile kısılır
    return { F: `(SELECT F0.*, CAST(1 AS int) BOLUM FROM dbo.TODVZ_FIS F0 WHERE 1=0) F`, S: dovizS, bolumler, d, bolumAd };
  }
  const k = (await pool.request().query(`SELECT
    CASE WHEN OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ','U') IS NULL THEN 0 ELSE 1 END arbitrajTablo,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA','FIS_KAYNAGI') IS NULL THEN 0 ELSE 1 END fisKaynagi,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA','ISTATISTIK_ID') IS NULL THEN 0 ELSE 1 END faturaIstatistik,
    CASE WHEN COL_LENGTH('dbo.TODVZ_SARRAF_FISI','ISTATISTIK_ID') IS NULL THEN 0 ELSE 1 END sarrafIstatistik,
    CASE WHEN COL_LENGTH('dbo.TODVZ_SARRAF_FISI','ALTIN_HAS_KURU') IS NULL THEN 0 ELSE 1 END hasKuru,
    CASE WHEN COL_LENGTH('dbo.TODVZ_SARRAF_FISI_SATIRI','ISCILIK_TUTARI') IS NULL THEN 0 ELSE 1 END iscilikTutari,
    CASE WHEN COL_LENGTH('dbo.TODVZ_SARRAF_FISI_SATIRI','URUN_TIPI') IS NULL THEN 0 ELSE 1 END satirUrunTipi,
    CASE WHEN COL_LENGTH('dbo.TODVZ_PARA','URUN_TIPI') IS NULL THEN 0 ELSE 1 END paraUrunTipi,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FIS_SATIRI','SERI_NO') IS NULL THEN 0 ELSE 1 END satirSeri,
    CASE WHEN COL_LENGTH('dbo.TODVZ_SARRAF_FISI','IPTAL') IS NULL OR COL_LENGTH('dbo.TODVZ_SARRAF_FISI','IPTAL_TARIHI') IS NULL THEN 0 ELSE 1 END sarrafIptal,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA','IPTAL') IS NULL OR COL_LENGTH('dbo.TODVZ_FATURA','IPTAL_TARIHI') IS NULL THEN 0 ELSE 1 END faturaIptal,
    ${TL_PARA_SQL} tlId, (SELECT TOP 1 PARA_ID FROM dbo.TODVZ_PARA WHERE RTRIM(UPPER(KOD))='HAS' ORDER BY PARA_ID) hasId`)).recordset[0] || {};
  if (bolumler.size === 1 && bolumler.has(1) && !k.arbitrajTablo) {
    return { F: dovizF, S: dovizS, bolumler, d, bolumAd };
  }
  const tlId = Number(k.tlId) || 1, hasId = Number(k.hasId) || tlId;
  const fParcalar: string[] = [], sParcalar: string[] = [];

  if (bolumler.has(1)) {
    fParcalar.push(`SELECT F0.FIS_ID, CAST(1 AS int), F0.VEZNE_ID, CAST(F0.TIP AS int), F0.TARIH, F0.ZAMAN, F0.SERI_NO, F0.BELGE_NO, F0.ISTATISTIK_ID, F0.CARI_KART_ID, F0.UNVAN, F0.KISILIK_TIPI,
      F0.UYRUK_ID, F0.ULKE_ID, F0.VERGI_DAIRESI_ID, F0.VERGI_KIMLIK_NO, F0.BABA_ADI, F0.ADRES, F0.PASAPORT_NO, F0.TOPLAM_TUTAR, F0.ODEME_TUTARI, F0.EKLEYEN_ID, F0.EKLEME_ZAMANI,
      F0.GISE_USD_KURU, F0.IPTAL, F0.IPTAL_TARIHI, F0.DOGUM_TARIHI, F0.DOGUM_YERI, F0.KIMLIK_SERI_NO, F0.ANNE_ADI, F0.MASAK_LISTESINDE_VAR, F0.MESLEK_ID, F0.SUPHELI_ISLEMLER_YETKILI_ID,
      F0.BELGE_TURU, F0.TELEFON_NO
      FROM dbo.TODVZ_FIS F0`);
    sParcalar.push(`SELECT S0.FIS_ID, CAST(1 AS int), S0.SATIR_NO, S0.PARA_ID, S0.MIKTAR, S0.KUR, S0.GISE_KURU, S0.TUTAR, S0.KOMISYON_ORANI, S0.KOMISYON, S0.BMV_ORANI, S0.BMV, S0.ISCILIK,
      S0.KDV_ORANI, S0.KDV, S0.KMV_ORANI, S0.KMV, ${k.satirSeri ? "CAST(RTRIM(S0.SERI_NO) AS varchar(50))" : "CAST(NULL AS varchar(50))"} FROM dbo.TODVZ_FIS_SATIRI S0`);

    // Arbitraj karşı bacakları (TODVZ_FIS_ARBITRAJ): Fiş Listeleme / Günlük Fiş Detay vb. raporlarda her iki bacak da kendi seri/belge nosu ve yönüyle görünsün
    if (k.arbitrajTablo) {
      fParcalar.push(`SELECT 250000000 + A.ARBITRAJ_ID, CAST(1 AS int), F0.VEZNE_ID,
        CAST(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(A.ISLEM_YONU,''))))='alis' THEN 0 WHEN LOWER(LTRIM(RTRIM(ISNULL(A.ISLEM_YONU,''))))='satis' THEN 1 ELSE CASE WHEN F0.TIP=0 THEN 1 ELSE 0 END END AS int),
        F0.TARIH, F0.ZAMAN,
        CASE WHEN NULLIF(LTRIM(RTRIM(A.SERI_NO)),'') IS NOT NULL AND LTRIM(RTRIM(A.SERI_NO))<>LTRIM(RTRIM(ISNULL(F0.SERI_NO,''))) THEN CAST(LTRIM(RTRIM(A.SERI_NO)) AS varchar(30)) ELSE CAST('' AS varchar(30)) END,
        CASE WHEN NULLIF(LTRIM(RTRIM(A.BELGE_NO)),'') IS NOT NULL AND LTRIM(RTRIM(A.BELGE_NO))<>LTRIM(RTRIM(ISNULL(F0.BELGE_NO,''))) THEN LTRIM(RTRIM(A.BELGE_NO)) ELSE '' END,
        COALESCE((SELECT TOP 1 IST.ISTATISTIK_ID FROM dbo.TODVZ_ISTATISTIK IST WHERE NULLIF(LTRIM(RTRIM(A.ISTATISTIK_KODU)),'') IS NOT NULL AND LTRIM(RTRIM(IST.KOD))=LTRIM(RTRIM(A.ISTATISTIK_KODU))), F0.ISTATISTIK_ID),
        COALESCE(A.CARI_ID, F0.CARI_KART_ID),
        COALESCE(NULLIF(LTRIM(RTRIM(A.CARI_UNVAN)),''), F0.UNVAN),
        F0.KISILIK_TIPI, F0.UYRUK_ID, F0.ULKE_ID, F0.VERGI_DAIRESI_ID,
        COALESCE(NULLIF(LTRIM(RTRIM(A.VKN_TCKN)),''), F0.VERGI_KIMLIK_NO),
        F0.BABA_ADI, F0.ADRES, F0.PASAPORT_NO,
        CASE WHEN ISNULL(A.TUTAR,0)>0 THEN A.TUTAR WHEN ISNULL(A.HEDEF_TL_TUTAR,0)>0 THEN A.HEDEF_TL_TUTAR ELSE F0.TOPLAM_TUTAR END,
        CASE WHEN ISNULL(A.TUTAR,0)>0 THEN A.TUTAR WHEN ISNULL(A.HEDEF_TL_TUTAR,0)>0 THEN A.HEDEF_TL_TUTAR ELSE F0.ODEME_TUTARI END,
        F0.EKLEYEN_ID, F0.EKLEME_ZAMANI, F0.GISE_USD_KURU, F0.IPTAL, F0.IPTAL_TARIHI, F0.DOGUM_TARIHI, F0.DOGUM_YERI, F0.KIMLIK_SERI_NO, F0.ANNE_ADI,
        F0.MASAK_LISTESINDE_VAR, F0.MESLEK_ID, F0.SUPHELI_ISLEMLER_YETKILI_ID, F0.BELGE_TURU, F0.TELEFON_NO
        FROM dbo.TODVZ_FIS_ARBITRAJ A
        INNER JOIN dbo.TODVZ_FIS F0 ON F0.FIS_ID = A.FIS_ID`);
      sParcalar.push(`SELECT 250000000 + A.ARBITRAJ_ID, CAST(1 AS int), ISNULL(A.SATIR_NO, 1), A.PARA_ID, ISNULL(A.MIKTAR,0), ISNULL(A.KUR,0), ISNULL(A.KUR,0),
        ISNULL(A.TUTAR,0), ISNULL(A.KOMISYON_ORANI,0), ISNULL(A.KOMISYON,0), ISNULL(A.BMV_ORANI,0), ISNULL(A.BMV,0), CAST(0 AS float),
        CAST(0 AS float), CAST(0 AS float), ISNULL(A.KMV_ORANI,0), ISNULL(A.KMV,0),
        CASE WHEN NULLIF(LTRIM(RTRIM(A.SERI_NO)),'') IS NOT NULL AND LTRIM(RTRIM(A.SERI_NO))<>LTRIM(RTRIM(ISNULL(F0.SERI_NO,''))) THEN CAST(LTRIM(RTRIM(A.SERI_NO)) AS varchar(50)) ELSE CAST(NULL AS varchar(50)) END
        FROM dbo.TODVZ_FIS_ARBITRAJ A
        INNER JOIN dbo.TODVZ_FIS F0 ON F0.FIS_ID = A.FIS_ID`);
    }
  }

  if (bolumler.has(2)) {
    const kayma = FIS_ID_KAYMASI[2];
    fParcalar.push(`SELECT ${kayma}+SF.SARRAF_FISI_ID, CAST(2 AS int), SF.VEZNE_ID, CAST(SF.TIP AS int), SF.TARIH, ISNULL(SF.SAAT, SF.TARIH), CAST('' AS char(20)), SF.FIS_NO,
      ${k.sarrafIstatistik ? "SF.ISTATISTIK_ID" : "CAST(NULL AS int)"}, SF.CARI_KART_ID, SF.UNVAN, SF.KISILIK_TIPI,
      SF.UYRUK_ID, SF.ULKE_ID, SF.VERGI_DAIRESI_ID, SF.VERGI_KIMLIK_NO, SF.BABA_ADI, SF.ADRES, SF.PASAPORT_NO, ISNULL(ST.tutar,0), ISNULL(ST.tutar,0), SF.EKLEYEN_ID, SF.EKLEME_ZAMANI,
      CAST(0 AS float), ${k.sarrafIptal ? "CAST(ISNULL(SF.IPTAL,0) AS bit), SF.IPTAL_TARIHI" : "CAST(0 AS bit), CAST(NULL AS datetime)"}, SF.DOGUM_TARIHI, SF.DOGUM_YERI, SF.KIMLIK_SERI_NO, SF.ANNE_ADI, SF.MASAK_LISTESINDE_VAR, SF.MESLEK_ID, SF.SUPHELI_ISLEMLER_YETKILI_ID,
      SF.BELGE_TURU, SF.TELEFON_NO
      FROM dbo.TODVZ_SARRAF_FISI SF
        OUTER APPLY (SELECT SUM(ISNULL(SX.TUTAR,0)) tutar FROM dbo.TODVZ_SARRAF_FISI_SATIRI SX WHERE SX.SARRAF_FISI_ID=SF.SARRAF_FISI_ID AND SX.URUN_ID IS NOT NULL) ST`);
    const urunTipi = k.satirUrunTipi && k.paraUrunTipi ? "ISNULL(SS.URUN_TIPI, PX.URUN_TIPI)" : k.satirUrunTipi ? "SS.URUN_TIPI" : k.paraUrunTipi ? "PX.URUN_TIPI" : "NULL";
    const hasKuru = k.hasKuru ? "ISNULL(SF.ALTIN_HAS_KURU,0)" : "0";
    // Adetli (tür 0 / 3) satırın miktarı; kur ziynette has kuruyla kesilmiş satırda tutar ÷ adet (sarrafAdetliKurSql)
    const SARRAF_ADET = "CASE WHEN ISNULL(SS.ADET,0)>0 THEN SS.ADET ELSE CASE WHEN ISNULL(SS.MIKTAR,0)>0 THEN SS.MIKTAR ELSE 1 END END";
    sParcalar.push(`SELECT ${kayma}+SS.SARRAF_FISI_ID, CAST(2 AS int), SS.SATIR_NO, SS.URUN_ID,
      CASE WHEN ${urunTipi} IN (1,2) THEN ISNULL(SS.MIKTAR,0)
           WHEN ${urunTipi} IN (0,3) THEN CASE WHEN ISNULL(SS.ADET,0)>0 THEN SS.ADET ELSE CASE WHEN ISNULL(SS.MIKTAR,0)>0 THEN SS.MIKTAR ELSE 1 END END
           ELSE ISNULL(SS.MIKTAR,0) END,
      ${sarrafAdetliKurSql("ISNULL(SS.KUR,0)", SARRAF_ADET, "SS.TUTAR", urunTipi)}, CAST(0 AS float), ISNULL(SS.TUTAR,0), CAST(0 AS float), CAST(0 AS float), CAST(0 AS float), CAST(0 AS float),
      CASE ${k.iscilikTutari ? "WHEN ISNULL(SS.ISCILIK_TUTARI,0)>0 THEN SS.ISCILIK_TUTARI " : ""}WHEN ISNULL(SS.ISCILIK_HAS_GRAM,0)>0 THEN SS.ISCILIK_HAS_GRAM*${hasKuru}
           WHEN ISNULL(SS.ISCILIK_MIKTARI,0)>0 THEN SS.ISCILIK_MIKTARI ELSE 0 END,
      CAST(0 AS float), CAST(0 AS float), CAST(0 AS float), CAST(0 AS float), CAST(NULL AS varchar(50))
      FROM dbo.TODVZ_SARRAF_FISI_SATIRI SS JOIN dbo.TODVZ_SARRAF_FISI SF ON SF.SARRAF_FISI_ID=SS.SARRAF_FISI_ID LEFT JOIN dbo.TODVZ_PARA PX ON PX.PARA_ID=SS.URUN_ID
      WHERE SS.URUN_ID IS NOT NULL`);
  }

  if (bolumler.has(3) || bolumler.has(4)) {
    // Ticari fiş = FIS_KAYNAGI 1 (kolon yoksa hepsi perakende)
    const ticari = k.fisKaynagi ? "CASE WHEN ISNULL(FA.FIS_KAYNAGI,0)=1 THEN 1 ELSE 0 END" : "0";
    const bolum = `CASE WHEN ${ticari}=1 THEN 4 ELSE 3 END`, kayma = `CASE WHEN ${ticari}=1 THEN ${FIS_ID_KAYMASI[4]} ELSE ${FIS_ID_KAYMASI[3]} END`;
    const kosul = bolumler.has(3) && bolumler.has(4) ? "1=1" : bolumler.has(4) ? `${ticari}=1` : `${ticari}=0`;
    const kur = `CASE WHEN FA.PARA_ID IS NULL OR FA.PARA_ID=${tlId} OR ISNULL(FA.KUR,0)=0 THEN 1 ELSE FA.KUR END`;
    const yerel = `DATEADD(hour, 3, FA.TARIH)`;
    fParcalar.push(`SELECT ${kayma}+FA.FATURA_ID, ${bolum}, FA.VEZNE_ID, CASE WHEN FA.FATURA_TIPI=1 THEN 1 ELSE 0 END, CAST(CAST(${yerel} AS date) AS datetime), FA.TARIH, CAST('' AS char(20)), FA.FATURA_NO,
      ${k.faturaIstatistik ? "FA.ISTATISTIK_ID" : "CAST(NULL AS int)"}, FA.CARI_KART_ID, FA.ALICI_UNVAN, CAST(NULL AS tinyint),
      CAST(NULL AS int), CAST(NULL AS int), CAST(NULL AS int), FA.ALICI_VKN_TCKN, CAST(NULL AS varchar(200)), FA.ADRES, CAST(NULL AS char(20)),
      ISNULL(FA.GENEL_TOPLAM,0)*${kur}, ISNULL(FA.GENEL_TOPLAM,0)*${kur}, FA.EKLEYEN_ID, FA.EKLEME_ZAMANI,
      CAST(0 AS float), CAST(CASE WHEN ${k.faturaIptal ? "ISNULL(FA.IPTAL,0)=1 OR " : ""}ISNULL(FA.E_BELGE_DURUMU,0)=4 THEN 1 ELSE 0 END AS bit), ${k.faturaIptal ? "FA.IPTAL_TARIHI" : "CAST(NULL AS datetime)"}, CAST(NULL AS datetime), CAST(NULL AS varchar(100)), CAST(NULL AS char(20)),
      CAST(NULL AS varchar(200)), CAST(0 AS bit), CAST(NULL AS int), CAST(NULL AS int), CAST(NULL AS tinyint), FA.TELEFON
      FROM dbo.TODVZ_FATURA FA WHERE ${kosul}`);
    // Satır parası ve miktarı: ticari → fatura parası + adet; perakende barkodlu → HAS + has gramı; perakende barkodsuz → stok parası + stok miktarı
    const barkodlu = `(ISNULL(FS.ALTIN_URUN_ID,0)>0 OR LEN(LTRIM(RTRIM(ISNULL(FS.BARKOD,''))))>0)`;
    const stokKart = d.ticariSatir ? "FS.STOK_KART_ID IS NOT NULL" : "1=0";
    // Stok parası bulunamayan barkodsuz satır (aksesuar vb.): TL tutarı olarak girer (miktar = TL tutar, kur 1); gram TL'ye yazılmaz
    const stokParaHam = `COALESCE(${d.perakendeStok ? "FS.STOK_PARA_ID, " : ""}P1.PARA_ID, P2.PARA_ID)`;
    const stokPara = `ISNULL(${stokParaHam}, ${tlId})`;
    const stokMiktar = `COALESCE(${d.perakendeStok ? "FS.STOK_MIKTAR, " : ""}CASE WHEN ISNULL(FS.GRAM,0)>0 THEN FS.GRAM ELSE FS.MIKTAR END)`;
    sParcalar.push(`SELECT ${kayma}+FA.FATURA_ID, ${bolum}, FS.SATIR_NO,
      CASE WHEN ${ticari}=1 OR ${stokKart} THEN ISNULL(FA.PARA_ID, ${tlId}) WHEN ${barkodlu} THEN ${hasId} ELSE ${stokPara} END,
      CASE WHEN ${ticari}=1 OR ${stokKart} THEN ISNULL(FS.TUTAR,0) WHEN ${barkodlu} THEN ISNULL(NULLIF(FS.HAS_GRAM,0), ISNULL(FS.MIKTAR,0))
           WHEN ${stokParaHam} IS NULL THEN ISNULL(FS.TUTAR,0)*${kur} ELSE ISNULL(${stokMiktar},0) END,
      ISNULL(FS.BIRIM_FIYAT,0)*${kur}, CAST(0 AS float), ISNULL(FS.TUTAR,0)*${kur}, CAST(0 AS float), CAST(0 AS float), CAST(0 AS float), CAST(0 AS float), CAST(0 AS float),
      ISNULL(FS.KDV_ORANI,0), ISNULL(FS.KDV_TUTARI,0)*${kur}, CAST(0 AS float), CAST(0 AS float), CAST(NULL AS varchar(50))
      FROM dbo.TODVZ_FATURA_SATIRI FS JOIN dbo.TODVZ_FATURA FA ON FA.FATURA_ID=FS.FATURA_ID ${PERAKENDE_SATIR_PARASI("FS")}
      WHERE ${kosul}`);
  }

  return {
    F: `(SELECT * FROM (\n${fParcalar.join("\n      UNION ALL\n")}\n) FX (${F_KOLONLARI})) F`,
    // Kur = satırın birim TL değeri: sarraf / perakende / ticari satırında tutar ÷ miktar (fişteki kur alanı has gramı ya da birim fiyatıdır, miktarla tutmaz)
    S: `(SELECT FIS_ID, BOLUM, SATIR_NO, PARA_ID, MIKTAR, CASE WHEN BOLUM>1 AND ISNULL(MIKTAR,0)<>0 THEN TUTAR/MIKTAR ELSE KUR END KUR, GISE_KURU, TUTAR,
      KOMISYON_ORANI, KOMISYON, BMV_ORANI, BMV, ISCILIK, KDV_ORANI, KDV, KMV_ORANI, KMV, SERI_NO FROM (\n${sParcalar.join("\n      UNION ALL\n")}\n) SX2 (${S_KOLONLARI})) S`,
    bolumler, d, bolumAd,
  };
}
