import sql from "mssql";
import { ARBITRAJ_NET_TL_SQL, ARBITRAJ_TIP_SQL } from "../services/rapor/kaynak.js";
import { type ArbitrajBacagi, arbitrajKaynakBasligi } from "../services/belge/arbitrajBelgesi.js";

/**
 * Arbitraj karşı bacağı e-Belge Kaynak'ta / e-Döviz akışında (docs/ARBITRAJ_EBELGE_RAPOR.md A1, A2, A7, A8).
 *
 * Bacak (TODVZ_FIS_ARBITRAJ, Yusuf c0cae4428) ana fişin ek e-Döviz belgesidir: kendi yönü (ISLEM_YONU), e-Döviz numarası (BELGE_NO, bacağın
 * yönündeki seriden) ve ETTN'si vardır. Yusuf fiş güncellenince bacakları silip yeniden yazar ama SATIR_NO başına SERI_NO / BELGE_NO / ETTN'yi
 * korur → kimlik (FIS_ID, BELGE_NO). Kaynak anahtarı `99:<FIS_ID>:<yön>:<BELGE_NO>` (döviz satır belgesiyle aynı biçim); ortak GİB kilidi
 * (`gibeGonderildiMi`, `99:FIS_ID:%`) bacağı da kapsar.
 */

/** TODVZ_FIS_ARBITRAJ tablosu var mı (Yusuf'un kaydı ilk arbitrajlı fişte açar) */
export async function arbitrajTablosuVar(pool: sql.ConnectionPool): Promise<boolean> {
  const r = await pool.request().query(`SELECT CASE WHEN OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ','U') IS NULL THEN 0 ELSE 1 END v`);
  return Number(r.recordset[0]?.v) === 1;
}

/** Bacağın yönü (0 alış / 1 satış): A = TODVZ_FIS_ARBITRAJ, F = TODVZ_FIS (rapor/kaynak.ts ile aynı kural) */
export const BACAK_YON_SQL = (a = "A", f = "F0") => ARBITRAJ_TIP_SQL(a, f);

/**
 * `VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI`'nin kolonlarıyla görünüm satırları + arbitraj bacakları (takma adı çağıran verir; ARBITRAJ 1 bacak,
 * ARB_TL bacağın vezneye işleyen TL'si: satışta tutar + komisyon + BSMV + KMV, alışta tutar − bunlar; görünüm satırında boş).
 * Bacak ana fişin görünüm satırına bağlıdır (M): ana fiş e-Döviz'e konu değilse (görünümde yoksa) bacağı da yoktur; tarih, ünvan, cari,
 * dizayn tipi, saat ve iptal ana fişinkidir. Numarası olmayan bacak belge değildir. E_BELGE_DURUMU / hata eski programın alanlarıdır: bacakta 0 / boş.
 */
export const dovizBelgeKaynagiSql = (arbitraj: boolean): string => `(
  SELECT V.BELGE_ID, V.FIS_TIPI, V.BELGE_NO, V.ETTN, V.TARIH, V.CARI_KART_ID, V.UNVAN, V.MIKTAR, V.PARA_ID, V.PARA_KODU, V.E_BELGE_HATA_ACIKLAMASI,
    V.E_BELGE_DURUMU, V.FIS_DIZAYN_TIPI, V.ZAMAN, V.IPTAL, V.IPTAL_TARIHI, CAST(0 AS int) ARBITRAJ, CAST(NULL AS float) ARB_TL
  FROM dbo.VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI V${arbitraj ? `
  UNION ALL
  SELECT A.FIS_ID, CAST(${BACAK_YON_SQL()} AS tinyint), CAST(RTRIM(A.BELGE_NO) AS varchar(20)), CAST(NULLIF(RTRIM(A.ETTN),'') AS varchar(40)), M.TARIH, M.CARI_KART_ID, M.UNVAN,
    CAST(A.MIKTAR AS float), A.PARA_ID, CAST(RTRIM(P.KOD) AS varchar(5)), CAST(NULL AS varchar(200)), CAST(0 AS tinyint), M.FIS_DIZAYN_TIPI, M.ZAMAN, M.IPTAL, M.IPTAL_TARIHI, CAST(1 AS int),
    CAST(${ARBITRAJ_NET_TL_SQL("A", "F0")} AS float)
  FROM dbo.TODVZ_FIS_ARBITRAJ A JOIN dbo.TODVZ_FIS F0 ON F0.FIS_ID=A.FIS_ID LEFT JOIN dbo.TODVZ_PARA P ON P.PARA_ID=A.PARA_ID
  CROSS APPLY (SELECT TOP 1 MV.TARIH, MV.CARI_KART_ID, MV.UNVAN, MV.FIS_DIZAYN_TIPI, MV.ZAMAN, MV.IPTAL, MV.IPTAL_TARIHI
    FROM dbo.VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI MV WHERE MV.BELGE_ID=A.FIS_ID ORDER BY MV.BELGE_NO) M
  WHERE NULLIF(RTRIM(A.BELGE_NO),'') IS NOT NULL AND ISNULL(A.PARA_ID,0)>0 AND ISNULL(A.MIKTAR,0)>0` : ""})`;

/**
 * Bacağın Kaynak başlığı (`dovizDetay` / `BelgeSqlRepository.fisDetay` biçimi): bacak + ana fişin görünüm satırı + ana fişin XSLT satırı
 * (şablon). `belgeId` / `belgeTuru` verilmezse bacak numarasından bulunur. Bacak bulunamazsa (numara yok, yön tutmuyor, ana fiş e-Döviz'e konu
 * değil) null; aynı numara iki bacakta ise hata.
 */
export async function arbitrajDovizDetay(pool: sql.ConnectionPool, k: { belgeId?: number | null; belgeTuru?: number | null; belgeNo?: string | null },
  notKolonu = "CAST(NULL AS nvarchar(500)) AS FIS_E_BELGE_NOT"): Promise<Record<string, any> | null> {
  const no = String(k.belgeNo || "").trim().toUpperCase();
  if (!no || !(await arbitrajTablosuVar(pool))) return null;
  const v = (await pool.request().query(`SELECT
    CASE WHEN OBJECT_ID('dbo.TODVZ_ULKE','U') IS NULL THEN 0 ELSE 1 END ulke,
    CASE WHEN COL_LENGTH('dbo.TODVZ_TANIM','ARBITRAJ_ALIS_ISTATISTIK_ID') IS NULL OR COL_LENGTH('dbo.TODVZ_TANIM','ARBITRAJ_SATIS_ISTATISTIK_ID') IS NULL THEN 0 ELSE 1 END arbTanim,
    CASE WHEN COL_LENGTH('dbo.TODVZ_TANIM','ALIS_ISTATISTIK_ID') IS NULL OR COL_LENGTH('dbo.TODVZ_TANIM','SATIS_ISTATISTIK_ID') IS NULL THEN 0 ELSE 1 END tanim,
    CASE WHEN OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') IS NULL THEN 0 ELSE 1 END giden,
    CASE WHEN COL_LENGTH('dbo.TODVZ_PARA','PARITE_ISLEMI') IS NULL THEN 0 ELSE 1 END parite`)).recordset[0] || {};
  const yon = BACAK_YON_SQL("A", "F");
  // İstatistik (A5): bacağın kodu; boşsa firma tanımındaki arbitraj istatistiği, o da yoksa yönün varsayılan istatistiği
  const tanimIst = (alis: string, satis: string) => `(SELECT TOP 1 CASE WHEN (${yon})=1 THEN T.${satis} ELSE T.${alis} END FROM dbo.TODVZ_TANIM T)`;
  const yedekler = [v.arbTanim ? tanimIst("ARBITRAJ_ALIS_ISTATISTIK_ID", "ARBITRAJ_SATIS_ISTATISTIK_ID") : "", v.tanim ? tanimIst("ALIS_ISTATISTIK_ID", "SATIS_ISTATISTIK_ID") : ""].filter(Boolean);
  const bacaklar = (await pool.request().input("id", sql.Int, k.belgeId || null).input("no", sql.VarChar(40), no).query(`
    SELECT TOP 2 A.FIS_ID, CAST(${yon} AS int) YON, RTRIM(A.BELGE_NO) BELGE_NO, NULLIF(RTRIM(A.ETTN),'') ETTN, A.PARA_ID, ISNULL(A.MIKTAR,0) MIKTAR, ISNULL(A.KUR,0) KUR,
      ISNULL(A.TUTAR,0) TUTAR, ISNULL(A.KOMISYON,0) KOMISYON, ISNULL(A.BMV,0) BMV, ISNULL(A.KMV_ORANI,0) KMV_ORANI, ISNULL(A.KMV,0) KMV, ${ARBITRAJ_NET_TL_SQL("A", "F")} NET_TL,
      RTRIM(ISNULL(P.KOD, A.PARA_KODU)) P_KOD, RTRIM(ISNULL(P.AD, A.PARA_ADI)) P_AD, NULLIF(RTRIM(P.XML_PARA_KODU),'') P_XML, ${v.parite ? "CAST(ISNULL(P.PARITE_ISLEMI,0) AS int)" : "0"} P_PARITE,
      RTRIM(IST.KOD) IST_KOD, IST.FIS_TIPI IST_TIPI, ${v.ulke ? "RTRIM(UL.AD) ULKE_AD, RTRIM(UL.KOD) ULKE_KOD" : "CAST(NULL AS varchar(50)) ULKE_AD, CAST(NULL AS varchar(10)) ULKE_KOD"},
      ${v.giden ? "(SELECT TOP 1 G.UUID FROM dbo.TODVZ_EBELGE_GIDEN G WHERE G.BELGE_NO=RTRIM(A.BELGE_NO) ORDER BY G.OLUSTURMA_TARIHI DESC)" : "CAST(NULL AS varchar(60))"} GIDEN_UUID,
      F.BANKA_HESABI_ID FIS_BANKA_HESABI_ID, F.GISE_USD_KURU FIS_GISE_USD_KURU, ${notKolonu}, CONVERT(char(10), F.IPTAL_TARIHI, 23) FIS_IPTAL_GUNU, RTRIM(VZ.KOD) FIS_VEZNE_KODU
    FROM dbo.TODVZ_FIS_ARBITRAJ A JOIN dbo.TODVZ_FIS F ON F.FIS_ID=A.FIS_ID LEFT JOIN dbo.TODVZ_PARA P ON P.PARA_ID=A.PARA_ID LEFT JOIN dbo.TODVZ_VEZNE VZ ON VZ.VEZNE_ID=F.VEZNE_ID
      ${v.ulke ? "LEFT JOIN dbo.TODVZ_ULKE UL ON UL.ULKE_ID=F.ULKE_ID" : ""}
      OUTER APPLY (SELECT TOP 1 I.KOD, I.FIS_TIPI FROM dbo.TODVZ_ISTATISTIK I WHERE I.ISTATISTIK_ID=COALESCE(
        (SELECT TOP 1 IK.ISTATISTIK_ID FROM dbo.TODVZ_ISTATISTIK IK WHERE NULLIF(LTRIM(RTRIM(A.ISTATISTIK_KODU)),'') IS NOT NULL AND LTRIM(RTRIM(IK.KOD))=LTRIM(RTRIM(A.ISTATISTIK_KODU)) ORDER BY IK.ISTATISTIK_ID)
        ${yedekler.map(y => `, ${y}`).join("")})) IST
    WHERE (@id IS NULL OR A.FIS_ID=@id) AND UPPER(RTRIM(A.BELGE_NO))=@no AND ISNULL(A.PARA_ID,0)>0 AND ISNULL(A.MIKTAR,0)>0;`)).recordset as any[];
  if (!bacaklar.length) return null;
  if (bacaklar.length > 1) throw new Error(`Arbitraj belge numarası ${no} birden çok bacakta; belge tekil okunamadı.`);
  const a = bacaklar[0];
  if (k.belgeTuru !== undefined && k.belgeTuru !== null && Number(a.YON) !== Number(k.belgeTuru)) return null;
  const res = await pool.request().input("id", sql.Int, Number(a.FIS_ID)).query(`
    SELECT TOP 1 D.* FROM dbo.VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI D WHERE D.BELGE_ID=@id ORDER BY D.BELGE_NO;
    SELECT TOP 1 X.* FROM dbo.VODVZ_E_DOVIZ_BELGESI_XSLT X WHERE X.FIS_ID=@id ORDER BY X.ID;`);
  const [anaFisler, sablonlar] = res.recordsets as any[];
  if (!anaFisler.length || !sablonlar.length) return null;
  const uuid = String(a.ETTN || a.GIDEN_UUID || "").trim() || null;
  const bacak: ArbitrajBacagi = {
    fisId: Number(a.FIS_ID), tip: Number(a.YON) === 1 ? 1 : 0, belgeNo: String(a.BELGE_NO).trim(), uuid,
    paraId: Number(a.PARA_ID), paraKodu: String(a.P_KOD || "").trim(), paraAdi: String(a.P_AD || "").trim(), xmlParaKodu: a.P_XML ?? null, pariteIslemi: Number(a.P_PARITE) === 1,
    miktar: Number(a.MIKTAR), kur: Number(a.KUR), tutar: Number(a.TUTAR), komisyon: Number(a.KOMISYON), bmv: Number(a.BMV), kmvOrani: Number(a.KMV_ORANI), kmv: Number(a.KMV),
    istatistikKod: a.IST_KOD ?? null, istatistikFisTipi: a.IST_TIPI === null || a.IST_TIPI === undefined ? null : Number(a.IST_TIPI),
    ulkeAd: a.ULKE_AD ?? null, ulkeKod: a.ULKE_KOD ?? null,
  };
  // Fiş alanları: banka hesabı / USD gişe kuru / not / iptal günü ana fişin; tutar alanları (belgeVeri'nin görünümsüz yedeği) bacağın TL'si
  const anaFis = { ...anaFisler[0], FIS_BANKA_HESABI_ID: a.FIS_BANKA_HESABI_ID, FIS_GISE_USD_KURU: a.FIS_GISE_USD_KURU, FIS_E_BELGE_NOT: a.FIS_E_BELGE_NOT,
    FIS_IPTAL_GUNU: a.FIS_IPTAL_GUNU, FIS_VEZNE_KODU: a.FIS_VEZNE_KODU, FIS_ODEME_TUTARI: Number(a.NET_TL) || 0, FIS_TOPLAM_TUTAR: Number(a.NET_TL) || 0 };
  return arbitrajKaynakBasligi(sablonlar[0], anaFis, bacak);
}
