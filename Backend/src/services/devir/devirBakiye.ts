import sql from "mssql";
import {
  CARI_HAREKET_KOLONLARI, VEZNE_HAREKET_KOLONLARI, YEREL_GUN, belgeTablolari, cariDevirAcilisi, cariHareketleriSql, devirAcilisKaydi, posHareketleriSql,
  vezneDevirAcilisi, vezneHareketleriSql, POS_HAREKET_KOLONLARI,
} from "../rapor/kaynak.js";
import { TL_PARA_SQL, kurTarihte } from "../rapor/raporOrtak.js";
import { KARZAR_SORGULARI } from "../rapor/veri/karZarar.js";

/**
 * Yıl sonu devri — kesim günündeki bakiyeler (docs/DEVIR_YOL_HARITASI.md §5). Hepsi raporların kaynak sorgularıyla hesaplanır (vezne, cari,
 * POS: rapor/kaynak.ts; kasa hesabı: Hesap Bakiye raporu; banka: Banka Hesapları ekranı; emanet: emanet ekranı / mobil), böylece devir raporu
 * eski yılın kapanışını ve yeni yılın açılışını aynı kuralla karşılaştırır (K27). `pool` o veritabanına bağlıdır; `gun` YYYY-AA-GG, dahil.
 * `acilisDahil`: yeni yıl veritabanında açılış kayıtları (LKY_DEVIR_ACILIS; yeni yılın 01.01'i tarihli, S29) tarihten bağımsız sayılır — açılış
 * kesimden sonra tarihli olduğu hâlde açılışı okuyan yerler (vezne "fark yaz", Yenile vezne farkı, K27 karşılaştırması) bununla okur.
 */
type Kosul = { tarih: string; acilis: string };
/** Tarih koşulu, açılış dahilse "ya da açılış kaydı" ile */
const tarihVeyaAcilis = (k: Kosul, acilisDahil: boolean) => (acilisDahil && k.acilis !== "1=0" ? `(${k.tarih} OR ${k.acilis})` : k.tarih);

const EPS = 0.0000005;
const dolu = (x: number) => Math.abs(x) > EPS;

export interface VezneBakiye { vezneId: number; vezneKod: string; vezneAd: string; paraId: number; paraKod: string; miktar: number }
export interface CariBakiye { cariKartId: number; kod: string; ad: string; paraId: number; paraKod: string; bakiye: number }
export interface EmanetBakiye { cariKartId: number; kod: string; ad: string; paraId: number; paraKod: string; miktar: number }
export interface HesapBakiye { hesapId: number; kod: string; ad: string; paraId: number; paraKod: string; bakiye: number }
export interface BankaBakiye { bankaId: number; hesapNo: string; hesapAdi: string; bakiye: number }
export interface PosBakiye { posCihaziId: number; kod: string; ad: string; bakiye: number }
export interface StokBakiye { stokKartId: number; kod: string; ad: string; aktif: boolean; miktar: number; ortalamaMaliyet: number; sonAlis: number; paraKod: string }
export interface UrunKalemi { tur: "ALTIN" | "OZEL"; id: number; barkod: string; ad: string; vezneId: number | null; miktar: number; satildi: boolean }

/** Bütün kapanış bakiyeleri (seçim listeleri, motor hedefleri ve devir raporu bu yapıyla çalışır) */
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

const tabloVar = async (pool: sql.ConnectionPool, tablo: string): Promise<boolean> =>
  Number((await pool.request().input("t", sql.NVarChar(200), `dbo.${tablo}`).query(`SELECT CASE WHEN OBJECT_ID(@t,'U') IS NULL THEN 0 ELSE 1 END v`)).recordset[0]?.v) === 1;
const kolonVar = async (pool: sql.ConnectionPool, tablo: string, kolon: string): Promise<boolean> =>
  Number((await pool.request().input("t", sql.NVarChar(200), `dbo.${tablo}`).input("k", sql.NVarChar(128), kolon).query(`SELECT CASE WHEN COL_LENGTH(@t,@k) IS NULL THEN 0 ELSE 1 END v`)).recordset[0]?.v) === 1;

/** Vezne × para mevcudu (Vezne Bakiye raporu kuralı) */
export async function vezneKapanis(pool: sql.ConnectionPool, gun: string, acilisDahil = false): Promise<VezneBakiye[]> {
  const d = await belgeTablolari(pool);
  const r = await pool.request().input("t", sql.Date, gun).query(`
    ;WITH H (${VEZNE_HAREKET_KOLONLARI}) AS (${vezneHareketleriSql(d)})
    SELECT H.vezneId, RTRIM(ISNULL(V.KOD,'')) vezneKod, RTRIM(ISNULL(V.AD,'')) vezneAd, H.paraId, RTRIM(ISNULL(P.KOD,'')) paraKod, SUM(ISNULL(H.giris,0)-ISNULL(H.cikis,0)) miktar
    FROM H JOIN dbo.TODVZ_VEZNE V ON V.VEZNE_ID=H.vezneId JOIN dbo.TODVZ_PARA P ON P.PARA_ID=H.paraId
    WHERE ${tarihVeyaAcilis({ tarih: "CAST(H.tarih AS date)<=@t", acilis: vezneDevirAcilisi(d) }, acilisDahil)}
    GROUP BY H.vezneId, V.KOD, V.AD, H.paraId, P.KOD, P.SIRA_NO
    ORDER BY V.KOD, ISNULL(P.SIRA_NO,99), P.KOD`);
  return r.recordset.map((x: any) => ({ ...x, vezneId: Number(x.vezneId), paraId: Number(x.paraId), miktar: Number(x.miktar) || 0 })).filter((x: VezneBakiye) => dolu(x.miktar));
}

/** Cari × para bakiyesi: borç − alacak (cari raporlarının kaynağı; emanet hariç) */
export async function cariKapanis(pool: sql.ConnectionPool, gun: string, acilisDahil = false): Promise<CariBakiye[]> {
  const d = await belgeTablolari(pool);
  const r = await pool.request().input("t", sql.Date, gun).query(`
    ;WITH CH (${CARI_HAREKET_KOLONLARI}) AS (${cariHareketleriSql(d)})
    SELECT CH.cariKartId, RTRIM(ISNULL(C.KOD,'')) kod, RTRIM(ISNULL(C.AD,'')) ad, CH.paraId, RTRIM(ISNULL(P.KOD,'')) paraKod,
      SUM(CASE WHEN CH.tip=0 THEN CH.meblag ELSE -CH.meblag END) bakiye
    FROM CH JOIN dbo.TODVZ_CARI_KART C ON C.CARI_KART_ID=CH.cariKartId JOIN dbo.TODVZ_PARA P ON P.PARA_ID=CH.paraId
    WHERE ${tarihVeyaAcilis({ tarih: "CAST(CH.tarih AS date)<=@t", acilis: cariDevirAcilisi(d) }, acilisDahil)}
    GROUP BY CH.cariKartId, C.KOD, C.AD, CH.paraId, P.KOD, P.SIRA_NO
    ORDER BY C.KOD, ISNULL(P.SIRA_NO,99)`);
  return r.recordset.map((x: any) => ({ ...x, cariKartId: Number(x.cariKartId), paraId: Number(x.paraId), bakiye: Number(x.bakiye) || 0 })).filter((x: CariBakiye) => dolu(x.bakiye));
}

/** Cari × para emanet bakiyesi: alma − verme (iptal edilmemiş; emanet ekranı / mobil kuralı) */
export async function emanetKapanis(pool: sql.ConnectionPool, gun: string, acilisDahil = false): Promise<EmanetBakiye[]> {
  if (!(await tabloVar(pool, "TODVZ_CARI_DEKONT"))) return [];
  const d = await belgeTablolari(pool);
  const r = await pool.request().input("t", sql.Date, gun).query(`
    ;WITH E AS (
      SELECT CASE WHEN D.TIP=0 THEN COALESCE(D.ALACAKLI_ID, D.BORCLU_ID) ELSE COALESCE(D.BORCLU_ID, D.ALACAKLI_ID) END cariKartId, DS.PARA_ID paraId,
        CASE WHEN D.TIP=0 THEN DS.MEBLAG ELSE -DS.MEBLAG END miktar
      FROM dbo.TODVZ_CARI_DEKONT D JOIN dbo.TODVZ_CARI_DEKONT_SATIRI DS ON DS.CARI_DEKONT_ID=D.CARI_DEKONT_ID AND DS.TIP=D.TIP
      WHERE D.TIP IN (0,1) AND D.IPTAL_TARIHI IS NULL
        AND ${tarihVeyaAcilis({ tarih: "CAST(D.TARIH AS date)<=@t", acilis: devirAcilisKaydi(d, "TODVZ_CARI_DEKONT", "D.CARI_DEKONT_ID") }, acilisDahil)})
    SELECT E.cariKartId, RTRIM(ISNULL(C.KOD,'')) kod, RTRIM(ISNULL(C.AD,'')) ad, E.paraId, RTRIM(ISNULL(P.KOD,'')) paraKod, SUM(E.miktar) miktar
    FROM E JOIN dbo.TODVZ_CARI_KART C ON C.CARI_KART_ID=E.cariKartId JOIN dbo.TODVZ_PARA P ON P.PARA_ID=E.paraId
    GROUP BY E.cariKartId, C.KOD, C.AD, E.paraId, P.KOD, P.SIRA_NO
    ORDER BY C.KOD, ISNULL(P.SIRA_NO,99)`);
  return r.recordset.map((x: any) => ({ ...x, cariKartId: Number(x.cariKartId), paraId: Number(x.paraId), miktar: Number(x.miktar) || 0 })).filter((x: EmanetBakiye) => dolu(x.miktar));
}

/** Kasa hesabı × para bakiyesi: giriş − çıkış, KDV hariç (Hesap Bakiye raporu kuralı) */
export async function hesapKapanis(pool: sql.ConnectionPool, gun: string, acilisDahil = false): Promise<HesapBakiye[]> {
  if (!(await tabloVar(pool, "TODVZ_HESAP_HAREKETI"))) return [];
  const d = await belgeTablolari(pool);
  const r = await pool.request().input("t", sql.Date, gun).query(`
    SELECT H.HESAP_ID hesapId, RTRIM(ISNULL(K.KOD,'')) kod, RTRIM(ISNULL(K.AD,'')) ad, H.PARA_ID paraId, RTRIM(ISNULL(P.KOD,'')) paraKod,
      SUM(CASE WHEN H.TIP=0 THEN H.MEBLAG ELSE -H.MEBLAG END) bakiye
    FROM dbo.TODVZ_HESAP_HAREKETI H JOIN dbo.TODVZ_HESAP K ON K.HESAP_ID=H.HESAP_ID JOIN dbo.TODVZ_PARA P ON P.PARA_ID=H.PARA_ID
    WHERE ${tarihVeyaAcilis({ tarih: "CAST(H.TARIH AS date)<=@t", acilis: devirAcilisKaydi(d, "TODVZ_HESAP_HAREKETI", "H.HESAP_HAREKETI_ID") }, acilisDahil)}
    GROUP BY H.HESAP_ID, K.KOD, K.AD, H.PARA_ID, P.KOD, P.SIRA_NO
    ORDER BY K.KOD, ISNULL(P.SIRA_NO,99)`);
  return r.recordset.map((x: any) => ({ ...x, hesapId: Number(x.hesapId), paraId: Number(x.paraId), bakiye: Number(x.bakiye) || 0 })).filter((x: HesapBakiye) => dolu(x.bakiye));
}

/** Banka hesabı bakiyesi (TL): devir + giriş − çıkış (Banka Hesapları ekranı kuralı; bankaSql.repository listBankalar) */
export async function bankaKapanis(pool: sql.ConnectionPool, gun: string): Promise<BankaBakiye[]> {
  if (!(await tabloVar(pool, "TODVZ_BANKA"))) return [];
  const hareket = (await tabloVar(pool, "TODVZ_BANKA_HAREKET")) && (await tabloVar(pool, "TODVZ_BANKA_HAREKET_SATIRI"));
  const sarraf = (await tabloVar(pool, "TODVZ_ODEME_SATIRI")) && (await tabloVar(pool, "TODVZ_SARRAF_FISI")) && (await kolonVar(pool, "TODVZ_ODEME_SATIRI", "CARI_KART_ID"));
  const sarrafIptal = sarraf && (await kolonVar(pool, "TODVZ_SARRAF_FISI", "IPTAL"));
  const fatura = (await tabloVar(pool, "TODVZ_FATURA_ODEME")) && (await tabloVar(pool, "TODVZ_FATURA"));
  const faturaIptal = fatura && (await kolonVar(pool, "TODVZ_FATURA", "IPTAL"));
  const bh = (tipler: string) => hareket ? `ISNULL((SELECT SUM(s.TUTAR_TL) FROM dbo.TODVZ_BANKA_HAREKET h JOIN dbo.TODVZ_BANKA_HAREKET_SATIRI s ON s.BANKA_HAREKET_ID=h.BANKA_HAREKET_ID
      WHERE h.BANKA_ID=b.BANKA_ID AND h.IPTAL=0 AND h.ISLEM_TIPI IN (${tipler}) AND CAST(h.TARIH AS date)<=@t),0)` : "0";
  const sb = (tip: number) => sarraf ? `ISNULL((SELECT SUM(os.TUTAR) FROM dbo.TODVZ_ODEME_SATIRI os JOIN dbo.TODVZ_SARRAF_FISI sf ON os.SARRAF_FISI_ID=sf.SARRAF_FISI_ID
      WHERE (os.CARI_KART_ID=b.BANKA_ID OR os.POS_CIHAZI_ID=b.BANKA_ID) AND os.ODEME_ARACI_TURU=3 AND sf.TIP=${tip}${sarrafIptal ? " AND ISNULL(sf.IPTAL,0)=0" : ""} AND CAST(sf.TARIH AS date)<=@t),0)` : "0";
  const fb = (tip: number) => fatura ? `ISNULL((SELECT SUM(fo.TUTAR) FROM dbo.TODVZ_FATURA_ODEME fo JOIN dbo.TODVZ_FATURA fat ON fo.FATURA_ID=fat.FATURA_ID
      WHERE (fo.CARI_KART_ID=b.BANKA_ID OR fo.POS_CIHAZI_ID=b.BANKA_ID) AND fo.ODEME_ARACI_TURU=3 AND fat.FATURA_TIPI=${tip}${faturaIptal ? " AND ISNULL(fat.IPTAL,0)=0" : ""} AND ${YEREL_GUN("fat.TARIH")}<=@t),0)` : "0";
  const r = await pool.request().input("t", sql.Date, gun).query(`
    SELECT b.BANKA_ID bankaId, RTRIM(ISNULL(b.HESAP_NO,'')) hesapNo, RTRIM(ISNULL(b.HESAP_ADI,'')) hesapAdi,
      ISNULL(b.DEVIR,0) + ${bh("0, 2")} + ${sb(1)} + ${fb(1)} - ${bh("1, 3")} - ${sb(0)} - ${fb(2)} bakiye
    FROM dbo.TODVZ_BANKA b ORDER BY b.HESAP_NO, b.HESAP_ADI`);
  return r.recordset.map((x: any) => ({ ...x, bankaId: Number(x.bankaId), bakiye: Number(x.bakiye) || 0 })).filter((x: BankaBakiye) => dolu(x.bakiye));
}

/** POS cihazı bakiyesi (TL): tahsil edilecek − bankaya aktarılan (POS ekstresi kuralı; cihaz devri dahil) */
export async function posKapanis(pool: sql.ConnectionPool, gun: string): Promise<PosBakiye[]> {
  if (!(await tabloVar(pool, "TODVZ_POS_CIHAZI"))) return [];
  const d = await belgeTablolari(pool);
  const r = await pool.request().input("t", sql.Date, gun).query(`
    ;WITH PH (${POS_HAREKET_KOLONLARI}) AS (${posHareketleriSql(d)})
    SELECT PC.POS_CIHAZI_ID posCihaziId, RTRIM(ISNULL(PC.KOD,'')) kod, RTRIM(ISNULL(PC.AD,'')) ad, SUM(ISNULL(PH.borc,0)-ISNULL(PH.alacak,0)) bakiye
    FROM PH JOIN dbo.TODVZ_POS_CIHAZI PC ON PC.POS_CIHAZI_ID=PH.posCihaziId
    WHERE CAST(PH.tarih AS date)<=@t
    GROUP BY PC.POS_CIHAZI_ID, PC.KOD, PC.AD ORDER BY PC.KOD`);
  return r.recordset.map((x: any) => ({ ...x, posCihaziId: Number(x.posCihaziId), bakiye: Number(x.bakiye) || 0 })).filter((x: PosBakiye) => dolu(x.bakiye));
}

/**
 * Ticari stok kartı mevcudu: giriş − çıkış (stok hareketleri, yerel gün). Ortalama maliyet = kesime kadarki devir ve stok giriş fişlerinin (BELGE_TURU 0, 1)
 * ağırlıklı ortalaması (yoksa son alış); son alış = kartın son alış fiyatı (yoksa alış fiyatı) — kâr / zarar raporunun ticari değerlemesi (K26).
 * Bakiyesi olmayan kartlar da listelenir (miktar 0): kart seçimi (K20) bu listeyle yapılır.
 */
export async function stokKapanis(pool: sql.ConnectionPool, gun: string, acilisDahil = false): Promise<StokBakiye[]> {
  if (!(await tabloVar(pool, "TODVZ_STOK_KART"))) return [];
  const d = await belgeTablolari(pool);
  const hareket = await tabloVar(pool, "TODVZ_STOK_HAREKET");
  const aktif = (await kolonVar(pool, "TODVZ_STOK_KART", "AKTIF")) ? "ISNULL(K.AKTIF,1)" : "1";
  const r = await pool.request().input("t", sql.Date, gun).query(`
    SELECT K.STOK_KART_ID stokKartId, RTRIM(ISNULL(K.KOD,'')) kod, RTRIM(ISNULL(K.AD,'')) ad, CAST(${aktif} AS int) aktif, RTRIM(ISNULL(KP.KOD,'TL')) paraKod,
      COALESCE(NULLIF(K.SON_ALIS_FIYATI,0), K.ALIS_FIYATI, 0) sonAlis,
      ${hareket ? `ISNULL(H.miktar,0)` : "0"} miktar, ${hareket ? "H.alisMiktar, H.alisTutar" : "0 alisMiktar, 0 alisTutar"}
    FROM dbo.TODVZ_STOK_KART K LEFT JOIN dbo.TODVZ_PARA KP ON KP.PARA_ID=K.PARA_ID
    ${hareket ? `LEFT JOIN (SELECT STOK_KART_ID,
        SUM(ISNULL(GIRIS,0)-ISNULL(CIKIS,0)) miktar,
        SUM(CASE WHEN BELGE_TURU IN (0,1) AND ISNULL(GIRIS,0)>0 AND ISNULL(BIRIM_FIYAT,0)>0 THEN GIRIS ELSE 0 END) alisMiktar,
        SUM(CASE WHEN BELGE_TURU IN (0,1) AND ISNULL(GIRIS,0)>0 AND ISNULL(BIRIM_FIYAT,0)>0 THEN GIRIS*BIRIM_FIYAT ELSE 0 END) alisTutar
      FROM dbo.TODVZ_STOK_HAREKET SH
      WHERE ${tarihVeyaAcilis({ tarih: `${YEREL_GUN("SH.TARIH")}<=@t`, acilis: devirAcilisKaydi(d, "TODVZ_STOK_HAREKET", "SH.STOK_HAREKET_ID") }, acilisDahil)}
      GROUP BY STOK_KART_ID) H ON H.STOK_KART_ID=K.STOK_KART_ID` : ""}
    ORDER BY K.KOD`);
  return r.recordset.map((x: any) => {
    const sonAlis = Number(x.sonAlis) || 0, am = Number(x.alisMiktar) || 0, at = Number(x.alisTutar) || 0;
    return { stokKartId: Number(x.stokKartId), kod: x.kod, ad: x.ad, aktif: Number(x.aktif) === 1, paraKod: x.paraKod, miktar: Number(x.miktar) || 0,
      sonAlis, ortalamaMaliyet: am > 0 ? at / am : sonAlis };
  });
}

/**
 * Barkodlu ürünler (altın / özel): kesimde stokta olanlar = satılmamış ya da kesimden sonraki bir fişle satılmış (o satış eski yılda kalır,
 * yeni yılda yeniden girilebilsin diye ürün stokta devreder; K5). Satılmış olanlar devretmez.
 */
export async function urunKapanis(pool: sql.ConnectionPool, gun: string): Promise<UrunKalemi[]> {
  const sonuc: UrunKalemi[] = [];
  const fatura = (await tabloVar(pool, "TODVZ_FATURA")) && (await tabloVar(pool, "TODVZ_FATURA_SATIRI"));
  const faturaIptal = fatura && (await kolonVar(pool, "TODVZ_FATURA", "IPTAL"));
  for (const [T, tur] of [["ALTIN", "ALTIN"], ["OZEL", "OZEL"]] as const) {
    if (!(await tabloVar(pool, `TODVZ_${T}_URUN`))) continue;
    const stok = await kolonVar(pool, `TODVZ_${T}_URUN`, "STOK_MIKTAR");
    const satirKolonu = fatura && (await kolonVar(pool, "TODVZ_FATURA_SATIRI", `${T}_URUN_ID`));
    const sonra = satirKolonu
      ? `OR EXISTS (SELECT 1 FROM dbo.TODVZ_FATURA_SATIRI S JOIN dbo.TODVZ_FATURA F ON F.FATURA_ID=S.FATURA_ID
           WHERE S.${T}_URUN_ID=U.${T}_URUN_ID AND ${YEREL_GUN("F.TARIH")}>@t${faturaIptal ? " AND ISNULL(F.IPTAL,0)=0" : ""})`
      : "";
    const r = await pool.request().input("t", sql.Date, gun).query(`
      SELECT U.${T}_URUN_ID id, RTRIM(ISNULL(U.BARKOD,'')) barkod, RTRIM(ISNULL(U.GRUP_KODU,''))+'-'+CAST(U.URUN_NO AS varchar(20)) ad,
        ${stok ? "COALESCE(U.STOK_VEZNE_ID, U.VEZNE_ID)" : "U.VEZNE_ID"} vezneId, ${stok ? "COALESCE(U.STOK_MIKTAR, U.MIKTAR)" : "U.MIKTAR"} miktar, CAST(ISNULL(U.SATILDI,0) AS int) satildi
      FROM dbo.TODVZ_${T}_URUN U
      WHERE CAST(U.TARIH AS date)<=@t AND (ISNULL(U.SATILDI,0)=0 ${sonra})
      ORDER BY U.GRUP_KODU, U.URUN_NO`);
    for (const x of r.recordset)
      sonuc.push({ tur, id: Number(x.id), barkod: x.barkod, ad: x.ad, vezneId: x.vezneId == null ? null : Number(x.vezneId), miktar: Number(x.miktar) || 0, satildi: Number(x.satildi) === 1 });
  }
  return sonuc;
}

/** `acilisDahil`: yeni yıl veritabanında açılış kayıtları tarihten bağımsız sayılır (banka / POS devri kartta, barkodlu ürün kendi tarihiyle) */
export async function tumBakiyeler(pool: sql.ConnectionPool, gun: string, acilisDahil = false): Promise<Bakiyeler> {
  return {
    vezne: await vezneKapanis(pool, gun, acilisDahil),
    cari: await cariKapanis(pool, gun, acilisDahil),
    emanet: await emanetKapanis(pool, gun, acilisDahil),
    hesap: await hesapKapanis(pool, gun, acilisDahil),
    banka: await bankaKapanis(pool, gun),
    pos: await posKapanis(pool, gun),
    stok: await stokKapanis(pool, gun, acilisDahil),
    urun: await urunKapanis(pool, gun),
  };
}

export type MaliyetYontemi = "ORTALAMA" | "KAPANIS_KURU";

/**
 * Kuyum / döviz açılış maliyeti (K12): para başına birim maliyet (TL). ORTALAMA = kesime kadarki bütün fişlerden ağırlıklı ortalama maliyet
 * (Kâr / Zarar raporunun havuzu, KARZAR1 ortMaliyet); bulunamazsa kesim günü kuru. KAPANIS_KURU = kesim gününe eşit / önceki en yakın kur tablosu
 * (efektif alış). TL dahil edilmez.
 */
export async function acilisMaliyetleri(pool: sql.ConnectionPool, gun: string, yontem: MaliyetYontemi): Promise<Map<number, number>> {
  const kur = await kurTarihte(pool, gun);
  const tlId = Number((await pool.request().query(`SELECT ${TL_PARA_SQL} id`)).recordset[0]?.id || 1);
  const sonuc = new Map<number, number>();
  for (const [id, k] of kur) if (id !== tlId && k > 0) sonuc.set(id, k);
  if (yontem === "ORTALAMA") {
    try {
      const tanim: any = { kod: "KARZAR1", ad: "Devir maliyeti", kagit: "A4", parametreler: [], kolonlar: [], ustSinir: 1_000_000 };
      const v: any = await KARZAR_SORGULARI.KARZAR1(pool, { baslangic: "1900-01-01", bitis: gun } as any, tanim);
      for (const s of v?.satirlar || []) {
        const id = Number(s.paraId), m = Number(s.ortMaliyet);
        if (id > 0 && id !== tlId && m > 0) sonuc.set(id, m);
      }
    } catch {
      /* rapor açılamazsa kesim kuru kalır */
    }
  }
  return sonuc;
}

/** Kesim gününden sonra eski yılda kalan kayıtlar (K5): belge tipine göre sayı */
export async function kesimSonrasiKayitlar(pool: sql.ConnectionPool, gun: string): Promise<{ tur: string; adet: number }[]> {
  const d = await belgeTablolari(pool);
  const v = await pool.request().input("t", sql.Date, gun).query(`
    ;WITH H (${VEZNE_HAREKET_KOLONLARI}) AS (${vezneHareketleriSql(d)})
    SELECT belgeTipi, COUNT(DISTINCT belgeId) adet FROM H WHERE CAST(H.tarih AS date)>@t GROUP BY belgeTipi`);
  const c = await pool.request().input("t", sql.Date, gun).query(`
    ;WITH CH (${CARI_HAREKET_KOLONLARI}) AS (${cariHareketleriSql(d)})
    SELECT evrakTipi, COUNT(DISTINCT hareketId) adet FROM CH WHERE CAST(CH.tarih AS date)>@t GROUP BY evrakTipi`);
  const ad: Record<number, string> = { 0: "Döviz fişi", 1: "Vezne transferi", 2: "Nakit cari hareket", 3: "Kasa hesap hareketi", 4: "Emanet / dekont", 5: "Sarraf fişi",
    6: "Perakende fişi", 7: "Barkodlu ürün tanımı", 8: "Vezne bakiye düzeltmesi", 9: "Ticari fiş" };
  const m = new Map<string, number>();
  for (const x of v.recordset) m.set(ad[Number(x.belgeTipi)] || `Belge ${x.belgeTipi}`, (m.get(ad[Number(x.belgeTipi)]) || 0) + Number(x.adet));
  // Cari tarafında yalnız vezneye dokunmayan cari hareketleri (virman dekontu ve nakit dışı cari hareket) ayrıca sayılır
  for (const x of c.recordset) {
    const e = Number(x.evrakTipi);
    if (e === 0) m.set("Cari hareket", (m.get("Cari hareket") || 0) + Number(x.adet));
    if (e === 1) m.set("Virman dekontu", (m.get("Virman dekontu") || 0) + Number(x.adet));
  }
  return [...m.entries()].filter(([, n]) => n > 0).map(([tur, adet]) => ({ tur, adet }));
}

