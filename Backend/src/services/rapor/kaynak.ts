import sql from "mssql";
import { TL_PARA_SQL } from "./raporOrtak.js";

/**
 * Raporların ortak hareket kaynakları — eski programın birleşik görünümleriyle aynı kapsam (test veritabanında eski şifreli görünümler
 * çalıştırılarak doğrulandı, 01.10.2026; bkz. docs/rapor-denetim.md):
 *  - vezne hareketleri  = VODVZ_00_VEZNE_HAREKETI  (fiş, transfer, nakit cari, kasa hesap + KDV, emanet dekontu, sarraf fişi)
 *  - cari hareketleri   = VODVZ_00_CARI_HAREKET    (cari hareket, virman dekontu, bankadan ödenen döviz fişi, sarraf fişi cari ödemesi)
 *  - POS hareketleri    = VODVZR_POS_EKSTRESI      (cihaz devri, POS'lu cari hareket, sarraf fişi kartlı tahsilatı)
 * Her biri tek bir SELECT (UNION ALL) metnidir; raporlar bunu CTE olarak kullanır. Yalnızca SELECT.
 */

export interface BelgeTablolari {
  kasa: boolean; transfer: boolean; dekont: boolean; sarraf: boolean; odemeCari: boolean; pos: boolean;
  /** Uygulamaya özgü belgeler (eski programda yok): perakende fişi (TODVZ_FATURA*), barkodlu altın / özel ürün tanımı; saklanan stok kolonları ve TODVZ_AYAR */
  perakende: boolean; perakendeStok: boolean;
  /** Ticari satış fişi satırı (STOK_KART_ID dolu) perakende vezne stoğu değildir (docs/TICARI_ISLEMLER_YOL_HARITASI.md) */
  ticariSatir: boolean; altinUrun: boolean; altinStok: boolean; ozelUrun: boolean; ozelStok: boolean; ayar: boolean;
  /** Vezne bakiye düzeltmeleri (Vezne İzleme'den elle değiştirilen bakiye + ilk kurulumdaki açılış farkı; vezneBakiyeDuzeltmeSql.repository.ts) */
  duzeltme: boolean;
  /** TODVZ_FATURA.FIS_KAYNAGI var (1 = ticari fiş): ticari fiş vezne / cari kaynaklarında ayrı belge tipidir (B24) */
  fisKaynagi: boolean;
  /**
   * Cari hareket açıklaması için sonradan eklenen kolonlar (göç 027 / 032): TODVZ_FIS / TODVZ_SARRAF_FISI / TODVZ_FATURA.BANKA_ACIKLAMA,
   * TODVZ_ODEME_SATIRI.ACIKLAMA, TODVZ_FATURA.ACIKLAMA. Göç çalışmamış firmada kolon yoksa açıklama ünvana düşer (TODVZ_FIS'te ACIKLAMA kolonu hiç yok).
   */
  fisBankaAciklama: boolean; sarrafBankaAciklama: boolean; odemeAciklama: boolean; faturaBankaAciklama: boolean; faturaAciklama: boolean;
  /** TODVZ_CARI_DEKONT.ONCEKI_ID var: düzeltilen virman dekontunun yeni sürümü eskisini gösterir; eski sürüm cariye yazılmaz (eski görünüm + cari ekranı) */
  dekontOnceki: boolean;
  /** TODVZ_FIS_SATIRI.SERI_NO var: e-Döviz döneminde döviz fişinin her satırı kendi serisiyle ayrı belgedir (eski raporlar satır serisini basar) */
  satirSeri: boolean;
  /** TODVZ_SARRAF_FISI.IPTAL / TODVZ_FATURA.IPTAL var (göç 056; docs/EBELGE_IPTAL_YOL_HARITASI.md K8, K22): iptal edilen kuyum fişi raporlara girmez */
  sarrafIptal: boolean; faturaIptal: boolean;
  /** TODVZ_FIS_ARBITRAJ tablosu var (arbitraj karşı bacakları vezne hareketlerine girer) */
  arbitraj: boolean;
  /** LKY_DEVIR_ACILIS var: yıl sonu devriyle açılmış yıl; açılış kayıtları 01.01 tarihlidir ve kimliğiyle tutulur (docs/DEVIR_YOL_HARITASI.md S29) */
  devirAcilis?: boolean;
  /** TODVZ_BANKA_HAREKET + TODVZ_BANKA_HAREKET_SATIRI var (Havale/EFT alma & gönderme cari hareketlerine girer) */
  bankaHareket?: boolean;
}

/**
 * Yıl sonu devrinin açılış kaydı mı (docs/DEVIR_YOL_HARITASI.md S29): devirle açılan yılın açılışları (cari, emanet, kasa hesabı, ticari stok, vezne
 * farkı) yeni yılın 01.01'i tarihli yazılır, LKY_DEVIR_ACILIS'te kimliğiyle tutulur. Dönem başı pozisyonu (Kâr / Zarar devri) başlangıç günüyle aynı
 * tarihli açılışı devir sayar; devir motoru açılışı tarihten bağımsız okur. Tablo yoksa koşul hep yanlış (1=0). Saf fonksiyonlar.
 */
export const devirAcilisKaydi = (d: Pick<BelgeTablolari, "devirAcilis">, tablo: string, kimlik: string): string =>
  d.devirAcilis ? `EXISTS (SELECT 1 FROM dbo.LKY_DEVIR_ACILIS DA WHERE DA.TABLO='${tablo}' AND DA.KAYIT_ID=${kimlik})` : "1=0";
/** vezneHareketleriSql satırı (takma ad `h`) açılış kaydı mı: belge tipi 2 cari hareket, 3 kasa hesap hareketi, 4 emanet dekontu, 8 vezne düzeltmesi */
export const vezneDevirAcilisi = (d: Pick<BelgeTablolari, "devirAcilis">, h = "H"): string =>
  d.devirAcilis
    ? `((${h}.belgeTipi=2 AND ${devirAcilisKaydi(d, "TODVZ_CARI_HAREKET", `${h}.belgeId`)}) OR (${h}.belgeTipi=3 AND ${devirAcilisKaydi(d, "TODVZ_HESAP_HAREKETI", `${h}.belgeId`)})` +
      ` OR (${h}.belgeTipi=4 AND ${devirAcilisKaydi(d, "TODVZ_CARI_DEKONT", `${h}.belgeId`)}) OR (${h}.belgeTipi=8 AND ${devirAcilisKaydi(d, "TODVZ_VEZNE_BAKIYE_DUZELTME", `${h}.belgeId`)}))`
    : "1=0";
/** cariHareketleriSql satırı (takma ad `h`) açılış kaydı mı: evrak tipi 0 cari hareket */
export const cariDevirAcilisi = (d: Pick<BelgeTablolari, "devirAcilis">, h = "CH"): string =>
  d.devirAcilis ? `(${h}.evrakTipi=0 AND ${devirAcilisKaydi(d, "TODVZ_CARI_HAREKET", `${h}.hareketId`)})` : "1=0";

/**
 * İptal edilen sarraf / perakende fişi (göç 056) fiş ve hareket kaynaklarından düşer — silinmiş gibi (iptal ≡ silme, K8); iptaller IPTFIS1 ve raporların
 * "İptal edilen fişler" bölümünde. Kolon yoksa koşul boş. `a` = fiş tablosunun takma adı. Saf fonksiyonlar.
 */
export const sarrafIptalsiz = (d: Pick<BelgeTablolari, "sarrafIptal">, a = "SF"): string => (d.sarrafIptal ? ` AND ISNULL(${a}.IPTAL,0)=0` : "");
export const faturaIptalsiz = (d: Pick<BelgeTablolari, "faturaIptal">, a = "F"): string => (d.faturaIptal ? ` AND ISNULL(${a}.IPTAL,0)=0` : "");

/** Var olan açıklama kolonlarından ilk dolu olanı, hiçbiri yoksa son değeri veren SQL ifadesi. Saf fonksiyon. */
export const ilkDoluAciklama = (kolonlar: (string | false)[], son: string): string => {
  const var_ = kolonlar.filter((k): k is string => !!k);
  return var_.length ? `COALESCE(${var_.map(k => `NULLIF(RTRIM(${k}),'')`).join(", ")}, ${son})` : son;
};

export async function belgeTablolari(pool: sql.ConnectionPool): Promise<BelgeTablolari> {
  const r = (await pool.request().query(`SELECT
    CASE WHEN OBJECT_ID('dbo.TODVZ_HESAP_HAREKETI','U') IS NULL THEN 0 ELSE 1 END kasa,
    CASE WHEN OBJECT_ID('dbo.TODVZ_VEZNE_TRANSFERI','U') IS NULL OR OBJECT_ID('dbo.TODVZ_VEZNE_TRANSFERI_SATIRI','U') IS NULL THEN 0 ELSE 1 END transfer,
    CASE WHEN OBJECT_ID('dbo.TODVZ_CARI_DEKONT','U') IS NULL OR OBJECT_ID('dbo.TODVZ_CARI_DEKONT_SATIRI','U') IS NULL THEN 0 ELSE 1 END dekont,
    CASE WHEN OBJECT_ID('dbo.TODVZ_SARRAF_FISI','U') IS NULL OR OBJECT_ID('dbo.TODVZ_SARRAF_FISI_SATIRI','U') IS NULL OR OBJECT_ID('dbo.TODVZ_ODEME_SATIRI','U') IS NULL THEN 0 ELSE 1 END sarraf,
    CASE WHEN COL_LENGTH('dbo.TODVZ_ODEME_SATIRI','CARI_KART_ID') IS NULL THEN 0 ELSE 1 END odemeCari,
    CASE WHEN OBJECT_ID('dbo.TODVZ_POS_CIHAZI','U') IS NULL THEN 0 ELSE 1 END pos,
    CASE WHEN OBJECT_ID('dbo.TODVZ_FATURA','U') IS NULL OR OBJECT_ID('dbo.TODVZ_FATURA_SATIRI','U') IS NULL OR OBJECT_ID('dbo.TODVZ_FATURA_ODEME','U') IS NULL THEN 0 ELSE 1 END perakende,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA_SATIRI','STOK_PARA_ID') IS NULL OR COL_LENGTH('dbo.TODVZ_FATURA_SATIRI','STOK_MIKTAR') IS NULL THEN 0 ELSE 1 END perakendeStok,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA_SATIRI','STOK_KART_ID') IS NULL THEN 0 ELSE 1 END ticariSatir,
    CASE WHEN OBJECT_ID('dbo.TODVZ_ALTIN_URUN','U') IS NULL THEN 0 ELSE 1 END altinUrun,
    CASE WHEN COL_LENGTH('dbo.TODVZ_ALTIN_URUN','STOK_PARA_ID') IS NULL THEN 0 ELSE 1 END altinStok,
    CASE WHEN OBJECT_ID('dbo.TODVZ_OZEL_URUN','U') IS NULL THEN 0 ELSE 1 END ozelUrun,
    CASE WHEN COL_LENGTH('dbo.TODVZ_OZEL_URUN','STOK_PARA_ID') IS NULL THEN 0 ELSE 1 END ozelStok,
    CASE WHEN OBJECT_ID('dbo.TODVZ_AYAR','U') IS NULL THEN 0 ELSE 1 END ayar,
    CASE WHEN OBJECT_ID('dbo.TODVZ_VEZNE_BAKIYE_DUZELTME','U') IS NULL THEN 0 ELSE 1 END duzeltme,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA','FIS_KAYNAGI') IS NULL THEN 0 ELSE 1 END fisKaynagi,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FIS','BANKA_ACIKLAMA') IS NULL THEN 0 ELSE 1 END fisBankaAciklama,
    CASE WHEN COL_LENGTH('dbo.TODVZ_SARRAF_FISI','BANKA_ACIKLAMA') IS NULL THEN 0 ELSE 1 END sarrafBankaAciklama,
    CASE WHEN COL_LENGTH('dbo.TODVZ_ODEME_SATIRI','ACIKLAMA') IS NULL THEN 0 ELSE 1 END odemeAciklama,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA','BANKA_ACIKLAMA') IS NULL THEN 0 ELSE 1 END faturaBankaAciklama,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA','ACIKLAMA') IS NULL THEN 0 ELSE 1 END faturaAciklama,
    CASE WHEN COL_LENGTH('dbo.TODVZ_CARI_DEKONT','ONCEKI_ID') IS NULL THEN 0 ELSE 1 END dekontOnceki,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FIS_SATIRI','SERI_NO') IS NULL THEN 0 ELSE 1 END satirSeri,
    CASE WHEN COL_LENGTH('dbo.TODVZ_SARRAF_FISI','IPTAL') IS NULL THEN 0 ELSE 1 END sarrafIptal,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA','IPTAL') IS NULL THEN 0 ELSE 1 END faturaIptal,
    CASE WHEN OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ','U') IS NULL THEN 0 ELSE 1 END arbitraj,
    CASE WHEN OBJECT_ID('dbo.LKY_DEVIR_ACILIS','U') IS NULL THEN 0 ELSE 1 END devirAcilis,
    CASE WHEN OBJECT_ID('dbo.TODVZ_BANKA_HAREKET','U') IS NULL OR OBJECT_ID('dbo.TODVZ_BANKA_HAREKET_SATIRI','U') IS NULL THEN 0 ELSE 1 END bankaHareket`)).recordset[0] || {};
  return { kasa: !!r.kasa, transfer: !!r.transfer, dekont: !!r.dekont, sarraf: !!r.sarraf, odemeCari: !!r.sarraf && !!r.odemeCari, pos: !!r.pos,
    perakende: !!r.perakende, perakendeStok: !!r.perakende && !!r.perakendeStok, ticariSatir: !!r.perakende && !!r.ticariSatir, altinUrun: !!r.altinUrun, altinStok: !!r.altinUrun && !!r.altinStok,
    ozelUrun: !!r.ozelUrun, ozelStok: !!r.ozelUrun && !!r.ozelStok, ayar: !!r.ayar, duzeltme: !!r.duzeltme, fisKaynagi: !!r.perakende && !!r.fisKaynagi,
    fisBankaAciklama: !!r.fisBankaAciklama, sarrafBankaAciklama: !!r.sarrafBankaAciklama, odemeAciklama: !!r.odemeAciklama,
    faturaBankaAciklama: !!r.faturaBankaAciklama, faturaAciklama: !!r.faturaAciklama, dekontOnceki: !!r.dekont && !!r.dekontOnceki, satirSeri: !!r.satirSeri,
    sarrafIptal: !!r.sarraf && !!r.sarrafIptal, faturaIptal: !!r.perakende && !!r.faturaIptal, arbitraj: !!r.arbitraj,
    devirAcilis: !!r.devirAcilis, bankaHareket: !!r.bankaHareket };
}

/**
 * Döviz / sarraf / perakende fişinin işçiliği için uygulamanın işçilik hesabına doğrudan yazdığı kasa hareketi (ör. "Sarraf Fişi İşçilik - Fiş No: …").
 * Gelir kaydıdır, nakit değildir: parası fişin ödemesiyle zaten vezneye girer ve vezne bakiyesi güncellenmez. Vezne hareketlerine ve kasa defterine
 * girmez (çift sayılmasın); hesabın kendi raporlarında (hareket listesi, ekstre, bakiye) görünür. `a` = TODVZ_HESAP_HAREKETI takma adı.
 * Açıklama boş (NULL) olabilir: koşul NULL'a karşı güvenlidir; `NOT (...)` ile kullanılınca açıklamasız hareket düşmez
 * (Firma Varlıkları denetimi 24.11.2026: açıklaması boş 54 kasa hareketi vezne hareketlerinden ve kasa defterinden düşüyordu).
 */
export const ISCILIK_KAYDI = (a: string) =>
  `(ISNULL(${a}.ACIKLAMA,'') LIKE 'Sarraf Fişi İşçilik - %' OR ISNULL(${a}.ACIKLAMA,'') LIKE 'Döviz Fişi İşçilik - %' OR ISNULL(${a}.ACIKLAMA,'') LIKE 'Perakende Fişi İşçilik - %')`;

/**
 * Fişin kasa hesabına kendi yazdığı, nakit olmayan kayıtlar: işçilik kayıtları (ISCILIK_KAYDI) + sarraf fişinin havale / hesap ödemesi
 * ("Sarraf Fişi Ödeme - Fiş No: … (Satır n)"; VEZNE_ID'li TL yazılır ama para bankaya gider, vezne bakiyesi güncellenmez). Vezne hareketlerine ve kasa
 * defterine girmez; hesabın kendi raporlarında (hareket listesi, ekstre, bakiye) görünür. `a` = TODVZ_HESAP_HAREKETI takma adı.
 * (ortak alan denetimi 19.11.2026, #11: havale tutarı vezneye nakit giriş görünüyordu)
 */
export const FIS_KAYDI = (a: string) => `(${ISCILIK_KAYDI(a)} OR ISNULL(${a}.ACIKLAMA,'') LIKE 'Sarraf Fişi Ödeme - %')`;

/**
 * Döviz fişi satırının seri numarası: satırın kendi serisi, yoksa fişin serisi. e-Döviz döneminde her satır ayrı belgedir; eski raporlar (fiş listesi, MASAK,
 * vergi numarası, vezne hareketi) satır serisini basar (denetim 24.11.2026: DEMİRTAŞ A'da 1.493 satır fişin serisiyle görünüyordu). `S` / `F` takma adları.
 */
export const SATIR_SERI = (d: Pick<BelgeTablolari, "satirSeri">) =>
  d.satirSeri ? "COALESCE(NULLIF(RTRIM(S.SERI_NO),''), RTRIM(ISNULL(F.SERI_NO,'')))" : "RTRIM(ISNULL(F.SERI_NO,''))";

/**
 * Döviz fişinde KMV kura dahil mi (1 / 0) SQL ifadesi: satır tutarı KMV'yi içerir, ödeme tutarı = satır tutarı. Yeni şemada TODVZ_FIS.KMV_UYGULAMA_SEKLI = 1
 * (sağlayıcının e-Döviz görünümüyle aynı okuma, utils/kmv.utils.ts), eski sürüm şemasında TODVZ_FIS.KMV_KURA_DAHIL = 1; ikisi de yoksa kura dahil değil sayılır.
 * (Denetim 24.11.2026: DEMİRTAŞ'ta bütün fişler kura dahil; KMV ISTKMV1 ve Kasa Defteri'nde iki kez sayılıyordu.) `a` = TODVZ_FIS takma adı.
 */
export async function kmvKuraDahilSql(pool: sql.ConnectionPool, a = "F"): Promise<string> {
  const r = (await pool.request().query(`SELECT CASE WHEN COL_LENGTH('dbo.TODVZ_FIS','KMV_UYGULAMA_SEKLI') IS NULL THEN 0 ELSE 1 END yeni,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FIS','KMV_KURA_DAHIL') IS NULL THEN 0 ELSE 1 END eski`)).recordset[0] || {};
  return r.yeni ? `CASE WHEN ${a}.KMV_UYGULAMA_SEKLI=1 THEN 1 ELSE 0 END` : r.eski ? `CASE WHEN ${a}.KMV_KURA_DAHIL=1 THEN 1 ELSE 0 END` : "0";
}

/** Vezne hareketi belge tipleri — eski BELGE_TIPI kodlarıyla aynı */
export const VEZNE_BELGE: Record<number, string> = { 0: "Fiş", 1: "Transfer", 2: "Cari", 3: "Hesap", 4: "Dekont", 5: "Sarraf", 6: "Perakende", 7: "Ürün tanımı", 8: "Bakiye düzeltme", 9: "Ticari" };
/** Fiş niteliğindeki vezne belgeleri (alış / satış tipi taşır): döviz fişi, sarraf fişi, perakende fişi, ticari fiş */
export const FIS_BELGELERI = [0, 5, 6, 9];
/** TODVZ_FATURA kaynaklı vezne belge tipi: ticari fiş (FIS_KAYNAGI 1) → 9, perakende fişi → 6. `f` = TODVZ_FATURA takma adı */
const FATURA_BELGE_TIPI = (d: BelgeTablolari, f = "F") => (d.fisKaynagi ? `CASE WHEN ISNULL(${f}.FIS_KAYNAGI,0)=1 THEN 9 ELSE 6 END` : "6");

/**
 * Perakende fişi / ürün tanımı tarihleri ekrandan saatli gelir ve uygulama bunları UTC olarak yazar (Türkiye saatinin 3 saat gerisi);
 * iş günü İstanbul saatine göre alınır. `a` = TARIH kolonu.
 */
export const YEREL_GUN = (a: string) => `CAST(DATEADD(hour, 3, ${a}) AS date)`;

/** Perakende ödeme satırının miktarı (miktar yoksa tutar ÷ kur) */
const FATURA_ODEME_MIKTARI = `ISNULL(NULLIF(O.MIKTAR, 0), O.TUTAR / NULLIF(O.KUR, 0))`;

/** 01.10.2026 öncesi perakende satırlarının stok parası: kaydetme anındaki eşleştirmeyle aynı (ayar / ürün adı → TODVZ_PARA). `s` = TODVZ_FATURA_SATIRI */
export const PERAKENDE_SATIR_PARASI = (s: string) => `
       OUTER APPLY (SELECT UPPER(LTRIM(RTRIM(REPLACE(REPLACE(REPLACE(ISNULL(${s}.AYAR, ''), ' AYAR', ''), 'AYAR', ''), ' ', '')))) C) PA
       OUTER APPLY (SELECT TOP 1 P.PARA_ID FROM dbo.TODVZ_PARA P WHERE UPPER(LTRIM(RTRIM(P.KOD))) = UPPER(LTRIM(RTRIM(${s}.AYAR))) OR UPPER(LTRIM(RTRIM(P.KOD))) = PA.C
         OR UPPER(LTRIM(RTRIM(P.KOD))) = UPPER(LTRIM(RTRIM(ISNULL(${s}.URUN_ADI, '')))) OR UPPER(LTRIM(RTRIM(P.AD))) = UPPER(LTRIM(RTRIM(ISNULL(${s}.URUN_ADI, ''))))) P1
       OUTER APPLY (SELECT TOP 1 P.PARA_ID FROM dbo.TODVZ_PARA P WHERE P1.PARA_ID IS NULL AND UPPER(LTRIM(RTRIM(P.AD))) IN (PA.C + ' AYAR', PA.C + ' AYAR ALTIN', PA.C)) P2`;

/**
 * Barkodlu ürün tanımının stok parası (01.10.2026 öncesi kayıtlar için; sonrakiler STOK_PARA_ID'de saklı) — SODVZ_ALTIN / OZEL_URUN_KAYDET ile aynı sıra:
 * kod = ayar, ad eşleşmesi (sikke kodları hariç), TODVZ_AYAR standart ayarı, sayısal ayar, son çare HAS / 24. `u` = ürün tablosu takma adı.
 */
const URUN_AYAR_PARASI = (u: string, ayarTablosu: boolean) => {
  const sikke = `UPPER(LTRIM(RTRIM(P.KOD))) NOT IN ('ÇEY', 'CEY', 'TAM', 'YAR', 'ATA', 'CUM')`;
  const ayarli = (x: string) => `(UPPER(LTRIM(RTRIM(P.KOD))) IN (${x}, ${x} + ' AYAR') OR UPPER(LTRIM(RTRIM(P.AD))) IN (${x} + ' AYAR ALTIN', ${x} + ' AYAR'))`;
  return `
       OUTER APPLY (SELECT UPPER(LTRIM(RTRIM(ISNULL(${u}.AYAR, '')))) A, UPPER(LTRIM(RTRIM(REPLACE(REPLACE(REPLACE(ISNULL(${u}.AYAR, ''), ' AYAR', ''), 'AYAR', ''), ' ', '')))) C) UA
       OUTER APPLY (SELECT TOP 1 P.PARA_ID FROM dbo.TODVZ_PARA P WHERE UPPER(LTRIM(RTRIM(P.KOD))) = UA.A OR UPPER(LTRIM(RTRIM(P.KOD))) = UA.C) U1
       OUTER APPLY (SELECT TOP 1 P.PARA_ID FROM dbo.TODVZ_PARA P WHERE U1.PARA_ID IS NULL AND UPPER(LTRIM(RTRIM(P.AD))) IN (UA.A, UA.C + ' AYAR', UA.C + ' AYAR ALTIN', UA.C) AND ${sikke}) U2
       ${ayarTablosu ? `OUTER APPLY (SELECT TOP 1 CAST(AY.STANDART_AYAR AS varchar(10)) S FROM dbo.TODVZ_AYAR AY WHERE U1.PARA_ID IS NULL AND U2.PARA_ID IS NULL
         AND (UPPER(LTRIM(RTRIM(AY.AYAR_KODU))) = UA.A OR UPPER(LTRIM(RTRIM(AY.AYAR_ADI))) = UA.A OR UPPER(LTRIM(RTRIM(AY.AYAR_KODU))) = UA.C)) U3S
       OUTER APPLY (SELECT TOP 1 P.PARA_ID FROM dbo.TODVZ_PARA P WHERE U3S.S IS NOT NULL AND ${ayarli("U3S.S")} AND ${sikke}) U3` : `OUTER APPLY (SELECT CAST(NULL AS int) PARA_ID) U3`}
       OUTER APPLY (SELECT TOP 1 P.PARA_ID FROM dbo.TODVZ_PARA P WHERE U1.PARA_ID IS NULL AND U2.PARA_ID IS NULL AND U3.PARA_ID IS NULL AND TRY_CAST(UA.C AS int) IS NOT NULL
         AND ${ayarli("CAST(TRY_CAST(UA.C AS int) AS varchar(10))")} AND ${sikke}) U4
       OUTER APPLY (SELECT TOP 1 P.PARA_ID FROM dbo.TODVZ_PARA P WHERE U1.PARA_ID IS NULL AND U2.PARA_ID IS NULL AND U3.PARA_ID IS NULL AND U4.PARA_ID IS NULL
         AND UPPER(LTRIM(RTRIM(P.KOD))) IN ('HAS', '24', '24 AYAR') ORDER BY P.PARA_ID) U5`;
};
const URUN_PARASI = `COALESCE(U1.PARA_ID, U2.PARA_ID, U3.PARA_ID, U4.PARA_ID, U5.PARA_ID)`;

/**
 * Vezne hareketleri: her satır bir vezne × para hareketi (giriş / çıkış miktarı). Kolonlar:
 * belgeTipi, belgeId, satirNo, ayak (0 normal, 1 fişin TL ödeme ayağı, 2 KDV — döviz fişinde arbitraj bacağının dövizi, 3 arbitraj bacağının TL'si; bkz. odemeAyagiMi),
 * vezneId, tarih (iş günü), zaman (saatin okunacağı an; yoksa NULL),
 * paraId, giris, cikis, kur, aciklama, bankaHesabiId, fisTip (0 alış / 1 satış; fiş ve sarraf), belgeNo, unvan, tutar, komisyon, bmv.
 * Kurallar (eski görünümle ve uygulamanın vezne bakiyesi güncellemesiyle aynı):
 *  - Döviz fişi: iptal edilmemiş; satırda banka hesabı varsa satır vezneye girmez; başlıkta banka hesabı varsa TL ödeme ayağı vezneye girmez.
 *  - Nakit cari hareket (HAREKET_TIPI 0): alacak giriş, borç çıkış. Kasa hesap hareketi: giriş / çıkış + KDV her zaman TL'ye ayrı satır
 *    (fişlerin işçilik ve havale / hesap ödemesi kayıtları hariç — FIS_KAYDI).
 *  - Emanet dekontu (TIP 0 alma / 1 verme): yalnız satır tipi dekont tipiyle aynı olan satırlar; alma giriş, verme çıkış. Virman dekontunun (TIP 2) iki satırı
 *    eski listedeki gibi "E.A." giriş + "E.V." çıkış olarak görünür; net etkisi sıfırdır.
 *  - Sarraf fişi: ürün satırı — ürün birimi Adet (BIRIM 0) ise ADET, değilse MİKTAR; alışta giriş, satışta çıkış. Vezneden yapılan ödeme satırı
 *    (ISLEME_YERI 0) ters yönde. Cari / POS / banka ödemeleri vezneyi etkilemez.
 *  - Perakende fişi (uygulamaya özgü; kullanıcı kararı 01.10.2026): barkodsuz satır satışta çıkış, alışta giriş — satırda saklanan stok parası / miktarı
 *    (STOK_PARA_ID / STOK_MIKTAR), 01.10.2026 öncesi satırlarda kaydetmedeki kural (gram varsa gram, yoksa miktar; ayar / ad eşleştirmesi). Barkodlu satır vezne
 *    stoğunu değiştirmez (ürün tanımında düşülmüştür). Vezneden tahsilat satışta giriş, alışta çıkış (belgeden; 01.10.2026 öncesi tahsilatlar vezne bakiyesine işlenmemişti).
 *  - Ürün tanımı (barkodlu altın / özel ürün): ürünün veznesinden ayar parası çıkış (STOK_* saklıysa o; yoksa kayıttaki eşleştirme). Silinen ürün düşer.
 *  - Bakiye düzeltme: Vezne İzleme'den elle değiştirilen bakiyenin farkı ve tablo ilk kurulurken anlık bakiye ile belgeler arasındaki açılış farkı
 *    (artı giriş, eksi çıkış). Bunlar olmadan anlık bakiye belgesiz değişikliklerle belgelerden ayrışıyordu (canlı test 01.10.2026).
 * `tipFiltresi` true ise yalnızca döviz, sarraf ve perakende fişi satırları (`@tip` parametresine göre alış / satış) döner.
 */
/**
 * Adetle tutulan (tür 0 döviz / 3 ziynet) Sarraf ürün / ödeme satırının raporda kullanılan kuru. Kullanıcı Tanımları'ndaki "Altın hesaplama
 * şekli" Has Kuru olan kullanıcının ziynet satırı KUR'a has kurunu, TUTAR'a adet × has katsayısı × has kurunu yazar (yusuf, göç 035): KUR × adet
 * tutarı vermez, Kur kolonu has kurunu gösterir, Kâr/Zarar maliyeti bilinmeyen satışta maliyeti has kurundan alıp sahte kâr yazar. Böyle
 * satırda (KUR × adet tutardan 1 TL'den fazla ayrılıyorsa) kur = tutar ÷ adet; öteki satırlarda KUR aynen (eski kayıtlarda ikisi zaten eşit).
 * Tür boşsa dokunulmaz; öteki satırda `kur` ifadesi olduğu gibi döner. (Yusuf commit denetimi 23.11.2026)
 */
export const sarrafAdetliKurSql = (kur: string, adet: string, tutar: string, urunTipi: string): string =>
  `CASE WHEN ${urunTipi} IN (0,3) AND ISNULL(${adet},0)>0 AND ABS(ISNULL(${kur},0)*${adet}-ISNULL(${tutar},0))>1 THEN ISNULL(${tutar},0)/${adet} ELSE ${kur} END`;

/**
 * Döviz fişinin arbitraj karşı bacağı (TODVZ_FIS_ARBITRAJ, takma ad `a`; fiş `f`) — vezne bakiyesine işleyen kayıt kuralıyla aynı (yusuf c0cae4428,
 * dovizFisSql.repository.ts): yön ISLEM_YONU'ndan ('alis' 0 / 'satis' 1; boşsa ana fişin tersi). Alış bacağı vezneye döviz girer, TL (tutar − komisyon −
 * BSMV − KMV) çıkar; satış bacağı döviz çıkar, TL (tutar + komisyon + BSMV + KMV) girer. Bacak ana fişin banka hesabı yoksa vezneyi etkiler. Saf fonksiyonlar.
 */
export const ARBITRAJ_TIP_SQL = (a = "A", f = "F"): string =>
  `CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(${a}.ISLEM_YONU,''))))='satis' OR (LOWER(LTRIM(RTRIM(ISNULL(${a}.ISLEM_YONU,''))))<>'alis' AND ${f}.TIP=0) THEN 1 ELSE 0 END`;
export const ARBITRAJ_NET_TL_SQL = (a = "A", f = "F"): string =>
  `CASE WHEN (${ARBITRAJ_TIP_SQL(a, f)})=0 THEN (ISNULL(${a}.TUTAR,0)-ISNULL(${a}.KOMISYON,0)-ISNULL(${a}.BMV,0)-ISNULL(${a}.KMV,0)) ELSE (ISNULL(${a}.TUTAR,0)+ISNULL(${a}.KOMISYON,0)+ISNULL(${a}.BMV,0)+ISNULL(${a}.KMV,0)) END`;
/** Arbitraj bacağının seri numarası: bacağın kendi serisi, yoksa ana fişin (seri, yoksa belge no) */
export const ARBITRAJ_SERI_SQL = (a = "A", f = "F"): string =>
  `COALESCE(NULLIF(RTRIM(${a}.SERI_NO),''), NULLIF(RTRIM(${f}.SERI_NO),''), RTRIM(ISNULL(${f}.BELGE_NO,'')))`;
/**
 * Vezne hareketinin "ödeme ayağı" mı: fişin mal satırlarının TL / ödeme karşılığı — döviz fişinin TL ödemesi (ayak 1), arbitraj bacağının TL'si (belge 0,
 * ayak 3), sarraf / perakende / ticari fişin vezneden ödemesi (ayak 1). Raporlarda miktar ve "seçilen kurla TL" kolonlarına yazılmaz (yoksa aynı fiş iki kez toplanır).
 */
export const odemeAyagiMi = (belgeTipi: number, ayak: number): boolean => ayak === 1 || (belgeTipi === 0 && ayak === 3);

/**
 * Döviz fişi satırları + arbitraj karşı bacakları tek türetilmiş tablo (takma ad `S`; kolon adları TODVZ_FIS_SATIRI ile aynı). Bacak ana fişin süzgecinden
 * (dıştaki `F`: iptal, tarih, vezne) geçer, ama kendi yönü, belgesi ve istatistiğiyle sayılır: dışta tip `SATIR_TIP_SQL`, istatistik `SATIR_ISTATISTIK_SQL`,
 * belge no `SATIR_BELGE_SQL`, seri `SATIR_SERI` okunur. Bacağın satır no'su 1000 + bacak sırası (fişin satırlarından sonra gelir); bacakta gişe kuru (NULL),
 * işçilik ve KDV (0) yoktur. Bacağın istatistiği ISTATISTIK_KODU'ndan (Fiş Listeleme ile aynı kural, fisKaynak.ts); boşsa ana fişinki.
 */
export const dovizSatirKaynagi = (d: Pick<BelgeTablolari, "arbitraj" | "satirSeri">): string => `(SELECT S0.FIS_ID, S0.SATIR_NO, S0.PARA_ID, S0.MIKTAR, S0.KUR, S0.GISE_KURU, S0.TUTAR,
    S0.KOMISYON_ORANI, S0.KOMISYON, S0.BMV_ORANI, S0.BMV, S0.KMV_ORANI, S0.KMV, S0.KDV, S0.ISCILIK, ${d.satirSeri ? "CAST(S0.SERI_NO AS varchar(50))" : "CAST(NULL AS varchar(50))"} SERI_NO,
    CAST(NULL AS int) ARB_TIP, CAST(NULL AS int) ARB_ISTATISTIK_ID, CAST(NULL AS varchar(50)) ARB_BELGE_NO
  FROM dbo.TODVZ_FIS_SATIRI S0${d.arbitraj ? `
  UNION ALL
  SELECT A.FIS_ID, 1000+ISNULL(A.SATIR_NO,1), A.PARA_ID, ISNULL(A.MIKTAR,0), ISNULL(A.KUR,0), NULL, ISNULL(A.TUTAR,0),
    ISNULL(A.KOMISYON_ORANI,0), ISNULL(A.KOMISYON,0), ISNULL(A.BMV_ORANI,0), ISNULL(A.BMV,0), ISNULL(A.KMV_ORANI,0), ISNULL(A.KMV,0), 0, 0, CAST(NULLIF(RTRIM(A.SERI_NO),'') AS varchar(50)),
    ${ARBITRAJ_TIP_SQL("A", "F0")}, (SELECT TOP 1 IST.ISTATISTIK_ID FROM dbo.TODVZ_ISTATISTIK IST WHERE NULLIF(LTRIM(RTRIM(A.ISTATISTIK_KODU)),'') IS NOT NULL
      AND LTRIM(RTRIM(IST.KOD))=LTRIM(RTRIM(A.ISTATISTIK_KODU)) ORDER BY IST.ISTATISTIK_ID), CAST(NULLIF(RTRIM(A.BELGE_NO),'') AS varchar(50))
  FROM dbo.TODVZ_FIS_ARBITRAJ A JOIN dbo.TODVZ_FIS F0 ON F0.FIS_ID=A.FIS_ID WHERE ISNULL(A.PARA_ID,0)>0` : ""}) S`;
/** `dovizSatirKaynagi` satırının yönü (0 alış / 1 satış): fiş satırında fişin tipi, bacakta bacağın yönü */
export const SATIR_TIP_SQL = "ISNULL(S.ARB_TIP, F.TIP)";
/** `dovizSatirKaynagi` satırının istatistiği: bacakta bacağın kodu (yoksa ana fişinki) */
export const SATIR_ISTATISTIK_SQL = "COALESCE(S.ARB_ISTATISTIK_ID, F.ISTATISTIK_ID)";
/** `dovizSatirKaynagi` satırının belge no'su: bacakta bacağın e-Döviz belge no'su (yoksa ana fişinki) */
export const SATIR_BELGE_SQL = "COALESCE(S.ARB_BELGE_NO, RTRIM(ISNULL(F.BELGE_NO,'')))";

export function vezneHareketleriSql(d: BelgeTablolari, tipFiltresi = false): string {
  const tip = (kolon: string) => (tipFiltresi ? ` AND (@tip IS NULL OR ${kolon}=@tip)` : "");
  const bos = `CAST(NULL AS int), '', '', 0, 0, 0`; // fisTip, belgeNo, unvan, tutar, komisyon, bmv
  const seri = `COALESCE(NULLIF(RTRIM(F.SERI_NO),''), RTRIM(ISNULL(F.BELGE_NO,'')))`;
  const parcalar: string[] = [
    `SELECT 0, F.FIS_ID, S.SATIR_NO, 0, F.VEZNE_ID, F.TARIH, F.ZAMAN, S.PARA_ID, CASE WHEN F.TIP=0 THEN S.MIKTAR ELSE 0 END, CASE WHEN F.TIP=0 THEN 0 ELSE S.MIKTAR END,
       S.KUR, ${d.satirSeri ? `COALESCE(NULLIF(RTRIM(S.SERI_NO),''), ${seri})` : seri}, F.BANKA_HESABI_ID, CAST(F.TIP AS int), RTRIM(ISNULL(F.BELGE_NO,'')), RTRIM(ISNULL(F.UNVAN,'')), ISNULL(S.TUTAR,0), ISNULL(S.KOMISYON,0), ISNULL(S.BMV,0)
     FROM dbo.TODVZ_FIS F JOIN dbo.TODVZ_FIS_SATIRI S ON S.FIS_ID=F.FIS_ID WHERE ISNULL(F.IPTAL,0)=0 AND S.BANKA_HESABI_ID IS NULL${tip("F.TIP")}`,
    `SELECT 0, F.FIS_ID, 0, 1, F.VEZNE_ID, F.TARIH, F.ZAMAN, ${TL_PARA_SQL}, CASE WHEN F.TIP=1 THEN F.ODEME_TUTARI ELSE 0 END, CASE WHEN F.TIP=1 THEN 0 ELSE F.ODEME_TUTARI END,
       1, ${seri}, NULL, CAST(F.TIP AS int), RTRIM(ISNULL(F.BELGE_NO,'')), RTRIM(ISNULL(F.UNVAN,'')), 0, 0, 0
     FROM dbo.TODVZ_FIS F WHERE ISNULL(F.IPTAL,0)=0 AND F.BANKA_HESABI_ID IS NULL AND ISNULL(F.ODEME_TUTARI,0)<>0${tip("F.TIP")}`,
  ];
  if (d.arbitraj) {
    const arbTipExpr = ARBITRAJ_TIP_SQL();
    const arbNetTlExpr = ARBITRAJ_NET_TL_SQL();
    parcalar.push(
      `SELECT 0, F.FIS_ID, A.SATIR_NO, 2, F.VEZNE_ID, F.TARIH, F.ZAMAN, A.PARA_ID,
         CASE WHEN (${arbTipExpr})=0 THEN ISNULL(A.MIKTAR,0) ELSE 0 END,
         CASE WHEN (${arbTipExpr})=0 THEN 0 ELSE ISNULL(A.MIKTAR,0) END,
         ISNULL(A.KUR,0), COALESCE(NULLIF(RTRIM(A.SERI_NO),''), ${seri}), F.BANKA_HESABI_ID, CAST(${arbTipExpr} AS int),
         COALESCE(NULLIF(RTRIM(A.BELGE_NO),''), RTRIM(ISNULL(F.BELGE_NO,''))), RTRIM(ISNULL(F.UNVAN,'')), ISNULL(A.TUTAR,0), ISNULL(A.KOMISYON,0), ISNULL(A.BMV,0)
       FROM dbo.TODVZ_FIS F JOIN dbo.TODVZ_FIS_ARBITRAJ A ON A.FIS_ID=F.FIS_ID
       WHERE ISNULL(F.IPTAL,0)=0 AND F.BANKA_HESABI_ID IS NULL AND ISNULL(A.PARA_ID,0)>0${tip(`(${arbTipExpr})`)}`,
      `SELECT 0, F.FIS_ID, A.SATIR_NO, 3, F.VEZNE_ID, F.TARIH, F.ZAMAN, ${TL_PARA_SQL},
         CASE WHEN (${arbTipExpr})=1 THEN (${arbNetTlExpr}) ELSE 0 END,
         CASE WHEN (${arbTipExpr})=1 THEN 0 ELSE (${arbNetTlExpr}) END,
         1, COALESCE(NULLIF(RTRIM(A.SERI_NO),''), ${seri}), NULL, CAST(${arbTipExpr} AS int),
         COALESCE(NULLIF(RTRIM(A.BELGE_NO),''), RTRIM(ISNULL(F.BELGE_NO,''))), RTRIM(ISNULL(F.UNVAN,'')), 0, 0, 0
       FROM dbo.TODVZ_FIS F JOIN dbo.TODVZ_FIS_ARBITRAJ A ON A.FIS_ID=F.FIS_ID
       WHERE ISNULL(F.IPTAL,0)=0 AND F.BANKA_HESABI_ID IS NULL AND (${arbNetTlExpr})<>0${tip(`(${arbTipExpr})`)}`
    );
  }
  if (d.sarraf) parcalar.push(
    (() => {
      const mikExpr = `CASE 
        WHEN ISNULL(SS.URUN_TIPI, SP.URUN_TIPI) IN (1, 2)
        THEN SS.MIKTAR
        WHEN ISNULL(SS.URUN_TIPI, SP.URUN_TIPI) IN (0, 3)
        THEN CASE WHEN ISNULL(SS.ADET,0)>0 THEN SS.ADET ELSE (CASE WHEN ISNULL(SS.MIKTAR,0)>0 THEN SS.MIKTAR ELSE 1 END) END
        ELSE SS.MIKTAR
      END`;
      return `SELECT 5, SF.SARRAF_FISI_ID, SS.SATIR_NO, 0, SF.VEZNE_ID, SF.TARIH, SF.SAAT, SS.URUN_ID,
       CASE WHEN SF.TIP=0 THEN ${mikExpr} ELSE 0 END,
       CASE WHEN SF.TIP=0 THEN 0 ELSE ${mikExpr} END,
       ${sarrafAdetliKurSql("SS.KUR", mikExpr, "SS.TUTAR", "ISNULL(SS.URUN_TIPI, SP.URUN_TIPI)")}, RTRIM(ISNULL(SF.FIS_NO,'')), NULL, CAST(SF.TIP AS int), RTRIM(ISNULL(SF.IRSALIYE_NO,'')), RTRIM(ISNULL(SF.UNVAN,'')), ISNULL(SS.TUTAR,0), 0, 0
     FROM dbo.TODVZ_SARRAF_FISI SF JOIN dbo.TODVZ_SARRAF_FISI_SATIRI SS ON SS.SARRAF_FISI_ID=SF.SARRAF_FISI_ID LEFT JOIN dbo.TODVZ_PARA SP ON SP.PARA_ID=SS.URUN_ID
     WHERE SS.URUN_ID IS NOT NULL${tip("SF.TIP")}${sarrafIptalsiz(d)}`;
    })(),
    `SELECT 5, SF.SARRAF_FISI_ID, OS.SATIR_NO, 1, SF.VEZNE_ID, SF.TARIH, SF.SAAT, OS.PARA_ID, CASE WHEN SF.TIP=1 THEN OS.MIKTAR ELSE 0 END, CASE WHEN SF.TIP=1 THEN 0 ELSE OS.MIKTAR END,
       ${sarrafAdetliKurSql("OS.KUR", "OS.MIKTAR", "OS.TUTAR", "OP.URUN_TIPI")}, RTRIM(ISNULL(SF.FIS_NO,'')), NULL, CAST(SF.TIP AS int), RTRIM(ISNULL(SF.IRSALIYE_NO,'')), RTRIM(ISNULL(SF.UNVAN,'')), ISNULL(OS.TUTAR,0), 0, 0
     FROM dbo.TODVZ_SARRAF_FISI SF JOIN dbo.TODVZ_ODEME_SATIRI OS ON OS.SARRAF_FISI_ID=SF.SARRAF_FISI_ID LEFT JOIN dbo.TODVZ_PARA OP ON OP.PARA_ID=OS.PARA_ID
     WHERE OS.ISLEME_YERI=0 AND OS.PARA_ID IS NOT NULL${tip("SF.TIP")}${sarrafIptalsiz(d)}`);
  if (d.perakende) {
    const fTip = `CASE WHEN F.FATURA_TIPI=1 THEN 1 ELSE 0 END`;
    const q = `COALESCE(${d.perakendeStok ? "S.STOK_MIKTAR" : "NULL"}, CASE WHEN S.GRAM > 0 THEN S.GRAM ELSE S.MIKTAR END)`;
    parcalar.push(
      `SELECT ${FATURA_BELGE_TIPI(d)}, F.FATURA_ID, S.SATIR_NO, 0, F.VEZNE_ID, ${YEREL_GUN("F.TARIH")}, F.TARIH, COALESCE(${d.perakendeStok ? "S.STOK_PARA_ID, " : ""}P1.PARA_ID, P2.PARA_ID),
         CASE WHEN F.FATURA_TIPI=1 THEN 0 ELSE ${q} END, CASE WHEN F.FATURA_TIPI=1 THEN ${q} ELSE 0 END, ISNULL(S.BIRIM_FIYAT,0), RTRIM(ISNULL(F.FATURA_NO,'')), NULL, ${fTip},
         RTRIM(ISNULL(F.FATURA_NO,'')), RTRIM(ISNULL(F.ALICI_UNVAN,'')), ISNULL(S.TUTAR,0), 0, 0
       FROM dbo.TODVZ_FATURA F JOIN dbo.TODVZ_FATURA_SATIRI S ON S.FATURA_ID=F.FATURA_ID ${PERAKENDE_SATIR_PARASI("S")}
       WHERE ISNULL(F.VEZNE_ID,0)>0 AND ISNULL(S.ALTIN_URUN_ID,0)=0 AND LEN(LTRIM(RTRIM(ISNULL(S.BARKOD,''))))=0 AND ${q}>0
         AND COALESCE(${d.perakendeStok ? "S.STOK_PARA_ID, " : ""}P1.PARA_ID, P2.PARA_ID) IS NOT NULL${d.ticariSatir ? " AND S.STOK_KART_ID IS NULL" : ""}${tip(fTip)}${faturaIptalsiz(d)}`,
      `SELECT ${FATURA_BELGE_TIPI(d)}, F.FATURA_ID, O.SATIR_NO, 1, F.VEZNE_ID, ${YEREL_GUN("F.TARIH")}, F.TARIH, O.PARA_ID,
         CASE WHEN F.FATURA_TIPI=1 THEN ${FATURA_ODEME_MIKTARI} ELSE 0 END, CASE WHEN F.FATURA_TIPI=1 THEN 0 ELSE ${FATURA_ODEME_MIKTARI} END, ISNULL(O.KUR,1),
         RTRIM(ISNULL(F.FATURA_NO,'')), NULL, ${fTip}, RTRIM(ISNULL(F.FATURA_NO,'')), RTRIM(ISNULL(F.ALICI_UNVAN,'')), ISNULL(O.TUTAR,0), 0, 0
       FROM dbo.TODVZ_FATURA F JOIN dbo.TODVZ_FATURA_ODEME O ON O.FATURA_ID=F.FATURA_ID JOIN dbo.TODVZ_PARA OP ON OP.PARA_ID=O.PARA_ID
       WHERE ISNULL(F.VEZNE_ID,0)>0 AND ISNULL(O.ODEME_ARACI_TURU,0)=0 AND ISNULL(O.ISLEME_YERI,0)=0${tip(fTip)}${faturaIptalsiz(d)}`);
  }
  if (!tipFiltresi) {
    parcalar.push(`SELECT 2, CH.CARI_HAREKET_ID, CS.SATIR_NO, 0, CH.VEZNE_ID, CH.TARIH, NULL, CS.PARA_ID, CASE WHEN CH.TIP=1 THEN CS.MEBLAG ELSE 0 END, CASE WHEN CH.TIP=1 THEN 0 ELSE CS.MEBLAG END,
       0, RTRIM(ISNULL(CK.AD,''))+CASE WHEN NULLIF(RTRIM(CH.ACIKLAMA),'') IS NULL THEN '' ELSE ' / '+RTRIM(CH.ACIKLAMA) END, NULL, ${bos}
     FROM dbo.TODVZ_CARI_HAREKET CH JOIN dbo.TODVZ_CARI_HAREKET_SATIRI CS ON CS.CARI_HAREKET_ID=CH.CARI_HAREKET_ID LEFT JOIN dbo.TODVZ_CARI_KART CK ON CK.CARI_KART_ID=CH.CARI_KART_ID
     WHERE CH.HAREKET_TIPI=0`);
    if (d.transfer) parcalar.push(
      `SELECT 1, T.VEZNE_TRANSFERI_ID, TS.SATIR_NO, 0, T.ALAN_VEZNE_ID, T.TARIH, NULL, TS.PARA_ID, TS.MIKTAR, 0, 0, LTRIM(RTRIM(ISNULL(T.REF_NO,''))+' '+RTRIM(ISNULL(T.ACIKLAMA,''))), NULL, ${bos}
       FROM dbo.TODVZ_VEZNE_TRANSFERI T JOIN dbo.TODVZ_VEZNE_TRANSFERI_SATIRI TS ON TS.VEZNE_TRANSFERI_ID=T.VEZNE_TRANSFERI_ID`,
      `SELECT 1, T.VEZNE_TRANSFERI_ID, TS.SATIR_NO, 0, T.VEREN_VEZNE_ID, T.TARIH, NULL, TS.PARA_ID, 0, TS.MIKTAR, 0, LTRIM(RTRIM(ISNULL(T.REF_NO,''))+' '+RTRIM(ISNULL(T.ACIKLAMA,''))), NULL, ${bos}
       FROM dbo.TODVZ_VEZNE_TRANSFERI T JOIN dbo.TODVZ_VEZNE_TRANSFERI_SATIRI TS ON TS.VEZNE_TRANSFERI_ID=T.VEZNE_TRANSFERI_ID`);
    // Fişin kendi yazdığı işçilik ve havale / hesap ödemesi kayıtları nakit değildir (ortak alan denetimi 19.11.2026, #11)
    if (d.kasa) parcalar.push(
      `SELECT 3, KH.HESAP_HAREKETI_ID, 0, 0, KH.VEZNE_ID, KH.TARIH, NULL, KH.PARA_ID, CASE WHEN KH.TIP=0 THEN KH.MEBLAG ELSE 0 END, CASE WHEN KH.TIP=0 THEN 0 ELSE KH.MEBLAG END, 0, RTRIM(ISNULL(KH.ACIKLAMA,'')), NULL, ${bos}
       FROM dbo.TODVZ_HESAP_HAREKETI KH WHERE NOT ${FIS_KAYDI("KH")}`,
      `SELECT 3, KH.HESAP_HAREKETI_ID, 0, 2, KH.VEZNE_ID, KH.TARIH, NULL, ${TL_PARA_SQL}, CASE WHEN KH.TIP=0 THEN KH.KDV ELSE 0 END, CASE WHEN KH.TIP=0 THEN 0 ELSE KH.KDV END, 0, 'KDV — '+RTRIM(ISNULL(KH.ACIKLAMA,'')), NULL, ${bos}
       FROM dbo.TODVZ_HESAP_HAREKETI KH WHERE ISNULL(KH.KDV,0)>0 AND NOT ${FIS_KAYDI("KH")}`);
    if (d.dekont) parcalar.push(
      `SELECT 4, D.CARI_DEKONT_ID, DS.SATIR_NO, 0, D.VEZNE_ID, D.TARIH, NULL, DS.PARA_ID, CASE WHEN DS.TIP=0 THEN DS.MEBLAG ELSE 0 END, CASE WHEN DS.TIP=1 THEN DS.MEBLAG ELSE 0 END,
         DS.KUR, CASE WHEN DS.TIP=0 THEN 'E.A. ' ELSE 'E.V. ' END+RTRIM(ISNULL(DC.AD,'')), NULL, ${bos}
       FROM dbo.TODVZ_CARI_DEKONT D JOIN dbo.TODVZ_CARI_DEKONT_SATIRI DS ON DS.CARI_DEKONT_ID=D.CARI_DEKONT_ID LEFT JOIN dbo.TODVZ_CARI_KART DC ON DC.CARI_KART_ID=D.BORCLU_ID
       WHERE (D.TIP IN (0,1) AND DS.TIP=D.TIP) OR D.TIP=2`);
    for (const [T, ad, stok] of [["ALTIN", "Altın ürün", d.altinStok], ["OZEL", "Özel ürün", d.ozelStok]] as [string, string, boolean][]) {
      if (!(T === "ALTIN" ? d.altinUrun : d.ozelUrun)) continue;
      const v = stok ? "COALESCE(U.STOK_VEZNE_ID, U.VEZNE_ID)" : "U.VEZNE_ID", m = stok ? "COALESCE(U.STOK_MIKTAR, U.MIKTAR)" : "U.MIKTAR";
      parcalar.push(`SELECT 7, U.${T}_URUN_ID, 0, 0, ${v}, ${YEREL_GUN("U.TARIH")}, U.TARIH, ${stok ? `COALESCE(U.STOK_PARA_ID, ${URUN_PARASI})` : URUN_PARASI}, 0, ${m}, 0,
         '${ad} '+RTRIM(ISNULL(U.GRUP_KODU,''))+'-'+CAST(U.URUN_NO AS varchar(20))+CASE WHEN NULLIF(RTRIM(U.BARKOD),'') IS NULL THEN '' ELSE ' ('+RTRIM(U.BARKOD)+')' END, NULL, ${bos}
       FROM dbo.TODVZ_${T}_URUN U ${URUN_AYAR_PARASI("U", d.ayar)}
       WHERE ${v} IS NOT NULL AND ${m}>0 AND ${stok ? `COALESCE(U.STOK_PARA_ID, ${URUN_PARASI})` : URUN_PARASI} IS NOT NULL`);
    }
    if (d.duzeltme) parcalar.push(
      `SELECT 8, BD.VEZNE_BAKIYE_DUZELTME_ID, 0, 0, BD.VEZNE_ID, BD.TARIH, NULL, BD.PARA_ID, CASE WHEN BD.MIKTAR>0 THEN BD.MIKTAR ELSE 0 END, CASE WHEN BD.MIKTAR<0 THEN -BD.MIKTAR ELSE 0 END,
         0, RTRIM(ISNULL(BD.ACIKLAMA,'')), NULL, ${bos}
       FROM dbo.TODVZ_VEZNE_BAKIYE_DUZELTME BD WHERE BD.MIKTAR<>0`);
  }
  return parcalar.join("\n     UNION ALL\n     ");
}
/** vezneHareketleriSql kolon listesi — CTE tanımında kullanılır */
export const VEZNE_HAREKET_KOLONLARI = "belgeTipi, belgeId, satirNo, ayak, vezneId, tarih, zaman, paraId, giris, cikis, kur, aciklama, bankaHesabiId, fisTip, belgeNo, unvan, tutar, komisyon, bmv";

/** Cari hareket evrak tipleri — eski EVRAK_TIPI kodlarıyla aynı */
export const CARI_EVRAK: Record<number, string> = { 1: "Virman dekontu", 2: "Döviz fişi (banka)", 3: "Sarraf fişi", 4: "Perakende fişi", 5: "Ticari fiş", 6: "Havale / EFT Alma", 7: "Havale / EFT Gönderme" };

/**
 * Cari hareketleri: her satır bir cari × para borç / alacak kaydı. Kolonlar: evrakTipi, hareketId, satirNo, cariKartId, tarih, eklemeZamani, vezneId, paraId,
 * hareketTipi (cari hareket için HAREKET_TIPI; belgelerde eski görünümdeki gibi 0), tip (0 borç / 1 alacak), meblag, aciklama, belgeNo.
 * Kurallar (eski görünümle aynı):
 *  - Virman dekontu (TIP 2, iptal edilmemiş, yeni sürümü yazılmamış — ONCEKI_ID ile eskisini gösteren düzeltilmiş dekont varsa eskisi sayılmaz; eski görünüm ve
 *    cari ekranı gibi, denetim 24.11.2026): satır tipi 0 → borçlu cari borç, 1 → alacaklı cari alacak. Emanet alma / verme cariyi etkilemez.
 *  - Döviz fişi bankadan ödendiyse (başlıkta banka hesabı = bir cari kart): TL ödeme tutarı o cariye — alışta alacak, satışta borç.
 *    Satırda banka hesabı varsa satırın dövizi o cariye — alışta borç, satışta alacak. Fişin müşteri carisi bakiyeyi etkilemez.
 *  - Sarraf fişi cari ödemesi (ISLEME_YERI 1 ya da ODEME_ARACI_TURU 1; havale / hesap ve POS satırları hariç): satışta borç, alışta alacak;
 *    meblağ ödeme satırının parası ve miktarıdır.
 *  - Perakende fişi cari ödemesi (ödeme aracı cari, uygulamaya özgü): satışta borç, alışta alacak; ödeme satırındaki cari, para ve miktar.
 */
export function cariHareketleriSql(d: BelgeTablolari): string {
  // Açıklama: bankaya özel açıklama → satır / fiş açıklaması → ünvan; yalnız veritabanında var olan kolonlar kullanılır
  const fisAciklama = ilkDoluAciklama([d.fisBankaAciklama && "F.BANKA_ACIKLAMA"], "RTRIM(ISNULL(F.UNVAN,''))");
  const sarrafAciklama = ilkDoluAciklama([d.sarrafBankaAciklama && "SF.BANKA_ACIKLAMA", d.odemeAciklama && "OS.ACIKLAMA"], "RTRIM(ISNULL(SF.UNVAN,''))");
  const faturaAciklama = ilkDoluAciklama([d.faturaBankaAciklama && "F.BANKA_ACIKLAMA", d.faturaAciklama && "F.ACIKLAMA"], "RTRIM(ISNULL(F.ALICI_UNVAN,''))");
  const parcalar: string[] = [
    `SELECT 0, H.CARI_HAREKET_ID, S.SATIR_NO, H.CARI_KART_ID, H.TARIH, H.EKLEME_ZAMANI, H.VEZNE_ID, S.PARA_ID, H.HAREKET_TIPI, H.TIP, S.MEBLAG, RTRIM(ISNULL(H.ACIKLAMA,'')), CAST(H.CARI_HAREKET_ID AS varchar(20))
     FROM dbo.TODVZ_CARI_HAREKET H JOIN dbo.TODVZ_CARI_HAREKET_SATIRI S ON S.CARI_HAREKET_ID=H.CARI_HAREKET_ID`,
    `SELECT 2, F.FIS_ID, 0, F.BANKA_HESABI_ID, F.TARIH, F.EKLEME_ZAMANI, F.VEZNE_ID, ${TL_PARA_SQL}, 0, CASE WHEN F.TIP=0 THEN 1 ELSE 0 END, F.ODEME_TUTARI,
       ${fisAciklama}, COALESCE(NULLIF(RTRIM(F.SERI_NO),''), RTRIM(ISNULL(F.BELGE_NO,'')))
     FROM dbo.TODVZ_FIS F WHERE ISNULL(F.IPTAL,0)=0 AND F.BANKA_HESABI_ID IS NOT NULL AND ISNULL(F.ODEME_TUTARI,0)<>0`,
    `SELECT 2, F.FIS_ID, S.SATIR_NO, S.BANKA_HESABI_ID, F.TARIH, F.EKLEME_ZAMANI, F.VEZNE_ID, S.PARA_ID, 0, CASE WHEN F.TIP=0 THEN 0 ELSE 1 END, S.MIKTAR,
       ${fisAciklama}, COALESCE(NULLIF(RTRIM(F.SERI_NO),''), RTRIM(ISNULL(F.BELGE_NO,'')))
     FROM dbo.TODVZ_FIS F JOIN dbo.TODVZ_FIS_SATIRI S ON S.FIS_ID=F.FIS_ID WHERE ISNULL(F.IPTAL,0)=0 AND S.BANKA_HESABI_ID IS NOT NULL`,
  ];
  if (d.dekont) parcalar.push(
    `SELECT 1, D.CARI_DEKONT_ID, DS.SATIR_NO, CASE WHEN DS.TIP=0 THEN D.BORCLU_ID ELSE D.ALACAKLI_ID END, D.TARIH, D.EKLEME_ZAMANI, D.VEZNE_ID, DS.PARA_ID, 0, CASE WHEN DS.TIP=0 THEN 0 ELSE 1 END, DS.MEBLAG,
       RTRIM(ISNULL(D.ACIKLAMA,'')), CAST(D.CARI_DEKONT_ID AS varchar(20))
     FROM dbo.TODVZ_CARI_DEKONT D JOIN dbo.TODVZ_CARI_DEKONT_SATIRI DS ON DS.CARI_DEKONT_ID=D.CARI_DEKONT_ID WHERE D.TIP=2 AND D.IPTAL_TARIHI IS NULL${d.dekontOnceki
       ? `
       AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_CARI_DEKONT YD WHERE YD.ONCEKI_ID=D.CARI_DEKONT_ID)` : ""}`);
  // Yalnız gerçek cari ödemesi: işleme yeri 1 (eski program + uygulama) ya da ödeme aracı 1 (Cari; 28.09.2026 öncesi uygulama kayıtlarında işleme yeri
  // ekrandan geldiği için 1 olmayabilir). Havale / Hesap (ödeme aracı 3, işleme yeri 2) satırının CARI_KART_ID'si banka kimliğidir, POS'unki (2) cihaz →
  // cariye girmez. Koşul OS.CARI_KART_ID'yi WHERE'de kullanmaz: kolonu olmayan veritabanında (göç 034 öncesi) rapor açılmıyordu.
  // (ortak alan denetimi 19.11.2026, #12, #13)
  if (d.sarraf) parcalar.push(
    `SELECT 3, SF.SARRAF_FISI_ID, OS.SATIR_NO, ${d.odemeCari ? "COALESCE(OS.CARI_KART_ID, SF.CARI_KART_ID)" : "SF.CARI_KART_ID"}, SF.TARIH, SF.EKLEME_ZAMANI, SF.VEZNE_ID, OS.PARA_ID, 0,
       CASE WHEN SF.TIP=1 THEN 0 ELSE 1 END, ISNULL(NULLIF(OS.MIKTAR, 0), OS.TUTAR), ${sarrafAciklama}, RTRIM(ISNULL(SF.FIS_NO,''))
     FROM dbo.TODVZ_SARRAF_FISI SF JOIN dbo.TODVZ_ODEME_SATIRI OS ON OS.SARRAF_FISI_ID=SF.SARRAF_FISI_ID
     WHERE (OS.ISLEME_YERI=1 OR OS.ODEME_ARACI_TURU=1) AND ISNULL(OS.ODEME_ARACI_TURU,0) NOT IN (2,3) AND ISNULL(OS.ISLEME_YERI,0) NOT IN (2,3)
       AND OS.PARA_ID IS NOT NULL AND ${d.odemeCari ? "COALESCE(OS.CARI_KART_ID, SF.CARI_KART_ID)" : "SF.CARI_KART_ID"} IS NOT NULL${sarrafIptalsiz(d)}`);
  if (d.perakende) parcalar.push(
    `SELECT ${d.fisKaynagi ? "CASE WHEN ISNULL(F.FIS_KAYNAGI,0)=1 THEN 5 ELSE 4 END" : "4"}, F.FATURA_ID, O.SATIR_NO, O.CARI_KART_ID, ${YEREL_GUN("F.TARIH")}, F.EKLEME_ZAMANI, F.VEZNE_ID, O.PARA_ID, 0, CASE WHEN F.FATURA_TIPI=1 THEN 0 ELSE 1 END,
       ${FATURA_ODEME_MIKTARI}, ${faturaAciklama}, RTRIM(ISNULL(F.FATURA_NO,''))
     FROM dbo.TODVZ_FATURA F JOIN dbo.TODVZ_FATURA_ODEME O ON O.FATURA_ID=F.FATURA_ID JOIN dbo.TODVZ_PARA OP ON OP.PARA_ID=O.PARA_ID
     WHERE O.ODEME_ARACI_TURU=1 AND O.CARI_KART_ID IS NOT NULL${faturaIptalsiz(d)}`);
  // Banka hesap hareketleri (Havale / EFT Alma = 0 -> caride Alacak (1); Havale / EFT Gönderme = 1 -> caride Borç (0))
  if (d.bankaHareket) parcalar.push(
    `SELECT CASE WHEN BH.ISLEM_TIPI=0 THEN 6 ELSE 7 END, BH.BANKA_HAREKET_ID, BS.SATIR_NO, BH.CARI_KART_ID, BH.TARIH, BH.EKLEME_ZAMANI, BH.VEZNE_ID, BS.PARA_ID, 1,
       CASE WHEN BH.ISLEM_TIPI=0 THEN 1 ELSE 0 END, BS.MEBLAG,
       CASE WHEN NULLIF(RTRIM(ISNULL(BH.ACIKLAMA,'')),'') IS NOT NULL THEN RTRIM(BH.ACIKLAMA)
         ELSE (CASE WHEN BH.ISLEM_TIPI=0 THEN 'Havale / EFT Alma' ELSE 'Havale / EFT Gönderme' END)
           + CASE WHEN NULLIF(RTRIM(ISNULL(B.HESAP_ADI,'')),'') IS NOT NULL THEN ' - ' + RTRIM(B.HESAP_ADI) ELSE '' END END,
       COALESCE(NULLIF(RTRIM(BH.BELGE_NO),''), 'BH-' + CAST(BH.BANKA_HAREKET_ID AS varchar(20)))
     FROM dbo.TODVZ_BANKA_HAREKET BH JOIN dbo.TODVZ_BANKA_HAREKET_SATIRI BS ON BS.BANKA_HAREKET_ID=BH.BANKA_HAREKET_ID
     LEFT JOIN dbo.TODVZ_BANKA B ON B.BANKA_ID=BH.BANKA_ID
     WHERE ISNULL(BH.IPTAL,0)=0 AND BH.ISLEM_TIPI IN (0,1) AND ISNULL(BH.CARI_KART_ID,0)>0`);
  return parcalar.join("\n     UNION ALL\n     ");
}
export const CARI_HAREKET_KOLONLARI = "evrakTipi, hareketId, satirNo, cariKartId, tarih, eklemeZamani, vezneId, paraId, hareketTipi, tip, meblag, aciklama, belgeNo";

/**
 * POS hareketleri (eski VODVZR_POS_EKSTRESI + perakende fişi kartlı tahsilatı): borç = POS cihazından tahsil edilecek (cari tahsilat, fiş tahsilatı, cihaz devri),
 * alacak = POS'tan bankaya aktarılan (POS'lu cari hareketin borç kaydı). Kolonlar: posCihaziId, tarih, borc, alacak, islem, aciklama, cariKartId, vezneId, paraId, hareketNo, devir.
 */
export function posHareketleriSql(d: BelgeTablolari): string {
  const parcalar: string[] = [
    `SELECT H.POS_CIHAZI_ID, H.TARIH, CASE WHEN H.TIP=1 THEN S.MEBLAG ELSE 0 END, CASE WHEN H.TIP=1 THEN 0 ELSE S.MEBLAG END,
       CASE WHEN H.TIP=1 THEN 'Cari tahsilat' ELSE 'Banka hesabına aktarım' END, RTRIM(ISNULL(C.AD,''))+'/'+RTRIM(ISNULL(H.ACIKLAMA,'')), H.CARI_KART_ID, H.VEZNE_ID, S.PARA_ID,
       CAST(H.CARI_HAREKET_ID AS varchar(20)), 0
     FROM dbo.TODVZ_CARI_HAREKET H JOIN dbo.TODVZ_CARI_HAREKET_SATIRI S ON S.CARI_HAREKET_ID=H.CARI_HAREKET_ID LEFT JOIN dbo.TODVZ_CARI_KART C ON C.CARI_KART_ID=H.CARI_KART_ID
     WHERE H.HAREKET_TIPI=2`,
  ];
  if (d.pos) parcalar.push(
    `SELECT PC.POS_CIHAZI_ID, CAST('1800-01-01' AS datetime), CASE WHEN PC.DEVIR>0 THEN PC.DEVIR ELSE 0 END, CASE WHEN PC.DEVIR<0 THEN -PC.DEVIR ELSE 0 END, 'Devir', 'POS Devir', NULL, NULL, ${TL_PARA_SQL}, '', 1
     FROM dbo.TODVZ_POS_CIHAZI PC WHERE ISNULL(PC.DEVIR,0)<>0`);
  if (d.sarraf) parcalar.push(
    `SELECT OS.POS_CIHAZI_ID, SF.TARIH, OS.MIKTAR, 0, 'Fiş tahsilat', LTRIM(RTRIM(ISNULL(SF.FIS_NO,''))+' '+RTRIM(ISNULL(SF.UNVAN,''))), SF.CARI_KART_ID, SF.VEZNE_ID, ${TL_PARA_SQL},
       RTRIM(ISNULL(SF.FIS_NO,'')), 0
     FROM dbo.TODVZ_SARRAF_FISI SF JOIN dbo.TODVZ_ODEME_SATIRI OS ON OS.SARRAF_FISI_ID=SF.SARRAF_FISI_ID WHERE OS.ISLEME_YERI=3 AND OS.POS_CIHAZI_ID IS NOT NULL${sarrafIptalsiz(d)}`);
  // Perakende fişi kartlı tahsilatı: satış (FATURA_TIPI 1) POS'tan tahsil edilecek (borç); iade (FATURA_TIPI 2) karta geri ödenir, tahsil edilecek tutarı azaltır
  // (alacak). Önceden iade de borç yazılıyordu; POS cihazı ekranı iadeyi düşüyordu (denetim 24.11.2026 — ekran ile rapor artık bu kaynaktan).
  if (d.perakende) parcalar.push(
    `SELECT O.POS_CIHAZI_ID, ${YEREL_GUN("F.TARIH")}, CASE WHEN F.FATURA_TIPI=2 THEN 0 ELSE ${FATURA_ODEME_MIKTARI} END, CASE WHEN F.FATURA_TIPI=2 THEN ${FATURA_ODEME_MIKTARI} ELSE 0 END,
       CASE WHEN F.FATURA_TIPI=2 THEN 'Fiş iadesi' ELSE 'Fiş tahsilat' END, LTRIM(RTRIM(ISNULL(F.FATURA_NO,''))+' '+RTRIM(ISNULL(F.ALICI_UNVAN,''))),
       F.CARI_KART_ID, F.VEZNE_ID, COALESCE((SELECT PARA_ID FROM dbo.TODVZ_PARA WHERE PARA_ID=O.PARA_ID), ${TL_PARA_SQL}), RTRIM(ISNULL(F.FATURA_NO,'')), 0
     FROM dbo.TODVZ_FATURA F JOIN dbo.TODVZ_FATURA_ODEME O ON O.FATURA_ID=F.FATURA_ID WHERE O.ODEME_ARACI_TURU=2 AND O.POS_CIHAZI_ID IS NOT NULL${faturaIptalsiz(d)}`);
  return parcalar.join("\n     UNION ALL\n     ");
}
export const POS_HAREKET_KOLONLARI = "posCihaziId, tarih, borc, alacak, islem, aciklama, cariKartId, vezneId, paraId, hareketNo, devir";

/** Saat metni (SS:DD) — uygulama fiş saatini sunucunun UTC saatiyle yazar; gösterim ve saat süzgeci İstanbul saatine göredir. Saat bilgisi yoksa boş. */
export function saatTr(v: any): string {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hour12: false });
}
