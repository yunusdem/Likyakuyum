import sql from "mssql";
import { ApiError } from "../../../utils/ApiError.js";
import type { RaporEkTablo, RaporKolon, RaporParametre, RaporSonucVeri, RaporTanim } from "../raporTanim.js";
import { type RaporParametreler, aralikOzeti, ek, ekOnay, filtreler, idFiltre, ozetEk, sinirla } from "../raporOrtak.js";
import { FIS_ID_KAYMASI, fisKaynagi } from "../fisKaynak.js";

/** fisKaynak.ts'in arbitraj karşı bacağına verdiği fiş kimliği tabanı (250000000 + TODVZ_FIS_ARBITRAJ.ARBITRAJ_ID) */
const ARBITRAJ_KIMLIGI = 250000000;

/**
 * İptal edilen fişler (docs/EBELGE_IPTAL_YOL_HARITASI.md K16–K18, K20, K21) — yalnızca SELECT.
 * İptal edilen fiş raporlarda hiç yapılmamış gibi kendi tarihinden düşer; iptaller ayrıca burada listelenir:
 *  - fiş ve hareket raporlarının altında "İptal edilen fişler" tablosu (`tanim.iptalBolumu`, rapor.service ekler),
 *  - ayrı "İptal Edilen Fişler" raporu (IPTFIS1; bakiye / özet raporlarının iptalleri yalnız burada).
 * Kaynak birleşik fiş kaynağıdır (fisKaynak.ts): ana raporun düşürdüğü fişlerle (`ISNULL(F.IPTAL,0)=1`) birebir aynı küme. Satır = fiş satırı,
 * Döviz / Kuyum / Ticari başlıkları altında. Tarih türü: iptal tarihi (varsayılan; iptal tarihi olmayan eski kayıtta fiş tarihi) ya da fiş tarihi.
 */

/** Fiş bölümü → iptal tablosundaki başlık (Sarraf ve Perakende fişi Kuyum altında) */
export const IPTAL_GRUBU: Record<number, string> = { 1: "Döviz", 2: "Kuyum", 3: "Kuyum", 4: "Ticari" };
const GRUP_SIRASI: Record<string, number> = { Döviz: 1, Kuyum: 2, Ticari: 3 };

/** "İptaller" seçimi: tanımında `iptalBolumu` olan raporlara eklenir (raporMotor.raporTanimOku) */
export const IPTAL_TARIH_PARAMETRESI: RaporParametre = {
  ad: "iptalTarihTuru", etiket: "İptaller", tip: "secim",
  secenekler: [{ deger: "iptal", ad: "İptal tarihine göre" }, { deger: "fis", ad: "Fiş tarihine göre" }],
};

/** İptal tablosunun kolonları (ek tablo ve IPTFIS1 ana tablosu aynı) */
export const IPTAL_KOLONLARI: RaporKolon[] = [
  { anahtar: "fisNo", baslik: "Fiş no", g: 1.3, bicim: "no", hiza: "center" },
  { anahtar: "belgeNo", baslik: "Belge no", g: 2.2 },
  { anahtar: "fisTarihi", baslik: "Fiş tarihi", g: 1.6, bicim: "tarih" },
  { anahtar: "iptalTarihi", baslik: "İptal tarihi", g: 1.6, bicim: "tarih" },
  { anahtar: "iptalSaati", baslik: "Saat", g: 1, bicim: "saat" },
  { anahtar: "tip", baslik: "Tip", g: 1.1 },
  { anahtar: "unvan", baslik: "Müşteri / Cari", g: 3.6 },
  { anahtar: "vezneKod", baslik: "Vezne", g: 1.1 },
  { anahtar: "paraKod", baslik: "Para", g: 1.2 },
  { anahtar: "miktar", baslik: "Miktar", g: 1.7, bicim: "sayi" },
  { anahtar: "kur", baslik: "Kur", g: 1.5, bicim: "kur" },
  { anahtar: "tutar", baslik: "Tutar (TL)", g: 1.9, bicim: "sayi", toplam: true },
  // g ≥ 2,5: ekranda iki satıra kırılabilir ("İptal sonucu alınamadı" dar ekranda tabloyu taşırmasın)
  { anahtar: "ebelge", baslik: "e-Belge", g: 2.5 },
  { anahtar: "iptalEden", baslik: "İptal eden", g: 1.8 },
];

export const IPTAL_TABLO_BASLIGI = "İptal edilen fişler";

// ebelgeKuyruk.service ASKIDAKI_DURUMLAR ile aynı (rapor katmanı kuyruk servisini yüklemesin diye burada yazılı)
const ASKIDA = ["KUYRUKTA", "GONDERILIYOR", "BELIRSIZ", "ONAYLANIYOR"];

/** İptal edilmiş fişin belgesi için e-Belge kolonu. Döviz, e-Belge › Kaynak listesinin iptal kuralıyla birebir
 *  (ebelgeKaynak.repository.ts, IPTAL_GONDERILECEK): ekranda ne görünüyorsa raporda da o yazar.
 *  giden = TODVZ_EBELGE_GIDEN son kaydı, kaynak = TODVZ_EBELGE_KAYNAK.DURUM, eskiDurum / eskiHata = eski programın satır e-Belge alanları.
 *  kaynakta = 0: satırın numarası Kaynak listesinde (e-Döviz görünümü) yok — bordro numaralı (e-Döviz başlangıç tarihinden önceki
 *  ya da e-Döviz seçilmemiş) fiş GİB'e hiç gitmez, kolon boş kalır. undefined: görünüm yok, bakılamadı. */
export function iptalEbelgeMetni(o: { bolum: number; belgeNo?: unknown; giden?: unknown; kaynak?: unknown; eskiDurum?: unknown; eskiHata?: unknown; kaynakta?: unknown }): string {
  const g = String(o.giden ?? "").trim();
  if (!String(o.belgeNo ?? "").trim() && !g) return "";
  if (o.bolum === 1 && !g && o.kaynakta !== undefined && o.kaynakta !== null && !Number(o.kaynakta)) return "";
  if (g === "IPTAL") return "GİB'de iptal edildi";
  if (g === "IPTAL_BELIRSIZ") return "İptal sonucu alınamadı";
  if (o.bolum === 1) {
    if (g === "IPTAL_EDILIYOR" || ASKIDA.includes(g)) return "İptal ediliyor";
    if (g === "GONDERILDI") return "İptal — gönderilecek";
    if (g === "HATA") return "Hatalı";
    // Giden kaydı yok: eski programın gönderdiği belge kontrol ister (Kaynak KONTROL_GEREKLI → "Hatalı" rozeti)
    const k = String(o.kaynak ?? "").trim();
    // Veri aktarımının "eski program dönemi" kilidi (Kaynak ESKI_DONEM): GİB'e gitmez, iptal de gönderilmez
    if (k === "ESKI_DONEM") return "Eski program dönemi";
    if (["GONDERILDI", "GONDERILIYOR", "KONTROL_GEREKLI"].includes(k) || (Number(o.eskiDurum) || 0) !== 0) return "Hatalı";
    if (String(o.eskiHata ?? "").trim()) return "Hatalı";
    // Gönderilmemiş: numara Kaynak'ta "İptal — gönderilecek" kalır, Gönder ile ICE'ye gidip iptal edilir (K1, K2)
    return "İptal — gönderilecek";
  }
  if (g === "IPTAL_EDILIYOR") return "İptal ediliyor";
  // Kuyum (Sarraf / Perakende): fiş programda iptal edildi, e-Fatura / e-İrsaliye GİB'de duruyor (K10, K24) — Kaynak listesindeki IPTAL_PORTAL rozeti
  if (g === "GONDERILDI") return o.bolum === 2 || o.bolum === 3 ? "Portaldan iptal edilmeli" : "Gönderildi, iptal edilmedi";
  if (ASKIDA.includes(g)) return "Gönderim sürüyor";
  if (g === "HATA") return "Hatalı";
  return "Gönderilmedi";
}

/** Tarih türü: "fis" → fiş tarihi, diğer her şey → iptal tarihi (varsayılan) */
export const iptalTarihTuru = (p: RaporParametreler): "iptal" | "fis" => (ek(p, "iptalTarihTuru") === "fis" ? "fis" : "iptal");

/** Raporun altına iptal tablosu çizilir mi: tanımda istenmiş ve raporun kendi "İptal edilenler" kutusu işaretli değil (K21) */
export const iptalBolumuGerekli = (tanim: RaporTanim, p: RaporParametreler): boolean =>
  !!tanim.iptalBolumu && !(ekOnay(p, "iptal") || ["1", "true", "evet"].includes(String((p as any).iptal ?? "").toLowerCase()));

/**
 * Seçilen aralıkta iptal edilen fişlerin satırları (raporun süzgeçleriyle: fiş tipi, vezne, cari, para, istatistik, kullanıcı).
 * Döviz / Kuyum / Ticari başlık satırlarıyla (`_stil: "baslik"`) döner. `bolumler`: yalnız bu fiş bölümleri (IPTFIS1 bölüm seçimi, döviz raporları).
 */
export async function iptalSatirlari(pool: sql.ConnectionPool, p: RaporParametreler, o: { bolumler?: number[] } = {}): Promise<Record<string, any>[]> {
  if (!p.baslangic || !p.bitis) return [];
  const k = await fisKaynagi(pool, p, o.bolumler?.length ? { yalniz: o.bolumler } : undefined);
  if (!k.bolumler.size) return [];
  const v = (await pool.request().query(`SELECT
    CASE WHEN COL_LENGTH('dbo.TODVZ_FIS_SATIRI','BELGE_NO') IS NULL THEN 0 ELSE 1 END satirBelge,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FIS_SATIRI','E_BELGE_DURUMU') IS NULL OR COL_LENGTH('dbo.TODVZ_FIS_SATIRI','E_BELGE_HATA_ACIKLAMASI') IS NULL
      OR COL_LENGTH('dbo.TODVZ_FIS_SATIRI','ETTN') IS NULL THEN 0 ELSE 1 END satirEski,
    CASE WHEN OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') IS NULL THEN 0 ELSE 1 END giden,
    CASE WHEN OBJECT_ID('dbo.TODVZ_EBELGE_KAYNAK','U') IS NULL THEN 0 ELSE 1 END kaynak,
    CASE WHEN OBJECT_ID('dbo.TODVZ_LOG_FIS','U') IS NULL THEN 0 ELSE 1 END logFis,
    CASE WHEN COL_LENGTH('dbo.TODVZ_SARRAF_FISI','IPTAL_EDEN_ID') IS NULL THEN 0 ELSE 1 END sarrafEden,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA','IPTAL_EDEN_ID') IS NULL THEN 0 ELSE 1 END faturaEden,
    CASE WHEN COL_LENGTH('dbo.TODVZ_EBELGE_GIDEN','KAYNAK_FIS_ID') IS NULL THEN 0 ELSE 1 END gidenKaynak,
    CASE WHEN OBJECT_ID('dbo.VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI','V') IS NULL THEN 0 ELSE 1 END gorunum,
    CASE WHEN OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ','U') IS NULL THEN 0 ELSE 1 END arbitraj`)).recordset[0] || {};
  const tarih = iptalTarihTuru(p) === "fis" ? "F.TARIH" : "ISNULL(F.IPTAL_TARIHI, F.TARIH)";
  const req = pool.request().input("bas", sql.Date, p.baslangic).input("bit", sql.Date, p.bitis)
    .input("tip", sql.Int, p.fisTipi === 0 || p.fisTipi === 1 ? p.fisTipi : null);
  const f = filtreler(req, p, { cari: "C", vezne: "V", para: "S.PARA_ID" })
    + idFiltre(req, p.istatistikIdler, "F.ISTATISTIK_ID", "iis") + idFiltre(req, p.kullaniciIdler, "F.EKLEYEN_ID", "iku");
  const cariSecili = !!(p.cariIdler?.length || p.cariSonId || p.cariKartId);
  // Arbitraj karşı bacağı ortak fiş kaynağında ayrı kimlikle (ARBITRAJ_KIMLIGI + ARBITRAJ_ID) gelir: fiş no, iptal eden ve Kaynak anahtarı
  // ana fişindir (bacağın e-Döviz belgesi Kaynak'ta '99:<ana fiş>:<yön>:<belge no>', docs/ARBITRAJ_EBELGE_RAPOR.md A2); satırı ana fişinin altında
  const arbApply = v.arbitraj && k.bolumler.has(1)
    ? `OUTER APPLY (SELECT TOP 1 A.FIS_ID FROM dbo.TODVZ_FIS_ARBITRAJ A WHERE F.BOLUM=1 AND F.FIS_ID>${ARBITRAJ_KIMLIGI} AND A.ARBITRAJ_ID=F.FIS_ID-${ARBITRAJ_KIMLIGI}) AB`
    : "";
  const anaId = arbApply ? "ISNULL(AB.FIS_ID, F.FIS_ID)" : "F.FIS_ID";
  // Sıralamada ana satırlar önce, bacak ardından (sabit sayı ORDER BY'da kolon sırası sayılır: arbitraj yoksa terim hiç yazılmaz)
  const bacakSirasi = arbApply ? "CASE WHEN AB.FIS_ID IS NULL THEN 0 ELSE 1 END, " : "";
  // Döviz fişinde her satır ayrı e-Döviz belgesidir (satırın kendi numarası); öteki fişlerde fişin numarası
  const belgeNo = v.satirBelge ? "CASE WHEN F.BOLUM=1 THEN NULLIF(RTRIM(DS.BELGE_NO),'') END" : "CAST(NULL AS varchar(30))";
  const eski = v.satirBelge && v.satirEski;
  const ettn = eski ? "CASE WHEN F.BOLUM=1 THEN NULLIF(RTRIM(DS.ETTN),'') END" : "CAST(NULL AS varchar(40))";
  // Kuyum fişi: belgenin giden kaydı fişin kaynak anahtarıyla da bulunur (sarraf '0:<id>:<tür>', perakende '98:<id>:<tip>'; KuyumFisIptalService ile aynı)
  const kuyumAnahtar = v.gidenKaynak
    ? ` OR (F.BOLUM=2 AND G.KAYNAK_FIS_ID LIKE CONCAT('0:', F.FIS_ID-${FIS_ID_KAYMASI[2]}, ':%'))
            OR (F.BOLUM=3 AND G.KAYNAK_FIS_ID LIKE CONCAT('98:', F.FIS_ID-${FIS_ID_KAYMASI[3]}, ':%'))`
    : "";
  // Kuyum fişini iptal eden fişin kendisinde (IPTAL_EDEN_ID, göç 056); döviz TODVZ_LOG_FIS ISLEM=3
  const kuyumEden = v.sarrafEden || v.faturaEden
    ? `OUTER APPLY (SELECT TOP 1 RTRIM(U.AD) AD FROM dbo.TODVZ_KULLANICI U WHERE U.KULLANICI_ID = CASE
          ${v.sarrafEden ? `WHEN F.BOLUM=2 THEN (SELECT X.IPTAL_EDEN_ID FROM dbo.TODVZ_SARRAF_FISI X WHERE X.SARRAF_FISI_ID=F.FIS_ID-${FIS_ID_KAYMASI[2]})` : ""}
          ${v.faturaEden ? `WHEN F.BOLUM=3 THEN (SELECT X.IPTAL_EDEN_ID FROM dbo.TODVZ_FATURA X WHERE X.FATURA_ID=F.FIS_ID-${FIS_ID_KAYMASI[3]})` : ""}
          END) KE`
    : "";
  const res = await req.query(`
    SELECT F.BOLUM bolum, ${anaId} fisId, S.SATIR_NO satirNo, CAST(F.TARIH AS date) fisTarihi, F.TIP tipKod,
      CONVERT(char(10), F.IPTAL_TARIHI, 23) iptalGun, CONVERT(char(5), F.IPTAL_TARIHI, 108) iptalSaati,
      COALESCE(${belgeNo}, NULLIF(RTRIM(F.BELGE_NO),''), '') belgeNo, RTRIM(ISNULL(F.UNVAN,'')) unvan, RTRIM(ISNULL(C.AD,'')) cariAd,
      RTRIM(ISNULL(V.KOD,'')) vezneKod, RTRIM(P.KOD) paraKod, ISNULL(P.SIRA_NO,99) siraNo,
      ISNULL(S.MIKTAR,0) miktar, ISNULL(S.KUR,0) kur, ISNULL(S.TUTAR,0) tutar,
      ${v.giden ? "G.GONDERIM_DURUMU" : "CAST(NULL AS varchar(30))"} gidenDurum,
      COALESCE(${v.logFis ? "LE.AD" : "NULL"}, ${kuyumEden ? "KE.AD" : "NULL"}) iptalEden,
      ${v.kaynak ? "R.DURUM" : "CAST(NULL AS varchar(30))"} kaynakDurum,
      ${eski ? "CASE WHEN F.BOLUM=1 THEN DS.E_BELGE_DURUMU END" : "CAST(NULL AS int)"} eskiDurum,
      ${eski ? "CASE WHEN F.BOLUM=1 THEN DS.E_BELGE_HATA_ACIKLAMASI END" : "CAST(NULL AS nvarchar(10))"} eskiHata,
      ${v.gorunum && v.satirBelge ? `CASE WHEN F.BOLUM<>1 THEN NULL
        ${arbApply ? `-- Bacak: ana fişi Kaynak'ta (e-Döviz görünümünde) ise bacağın numaralı belgesi de oradadır (arbitrajEbelge.ts dovizBelgeKaynagiSql)
        WHEN AB.FIS_ID IS NOT NULL THEN CASE WHEN NULLIF(RTRIM(F.BELGE_NO),'') IS NOT NULL AND ISNULL(S.PARA_ID,0)>0 AND ISNULL(S.MIKTAR,0)>0
          AND EXISTS (SELECT 1 FROM dbo.VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI D WHERE D.BELGE_ID=AB.FIS_ID) THEN 1 ELSE 0 END` : ""}
        -- Kaynak listesi bu görünümden: numarası görünümde olmayan satır (bordro numarası) e-Döviz değildir
        WHEN EXISTS (SELECT 1 FROM dbo.VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI D WHERE D.BELGE_ID=F.FIS_ID AND RTRIM(D.BELGE_NO)=COALESCE(${belgeNo}, NULLIF(RTRIM(F.BELGE_NO),''))) THEN 1 ELSE 0 END`
        : "CAST(NULL AS int)"} kaynakta
    FROM ${k.F} JOIN ${k.S} ON S.FIS_ID=F.FIS_ID JOIN dbo.TODVZ_PARA P ON P.PARA_ID=S.PARA_ID
      LEFT JOIN dbo.TODVZ_VEZNE V ON V.VEZNE_ID=F.VEZNE_ID
      ${cariSecili ? "JOIN" : "LEFT JOIN"} dbo.TODVZ_CARI_KART C ON C.CARI_KART_ID=F.CARI_KART_ID
      ${arbApply}
      ${v.satirBelge ? "LEFT JOIN dbo.TODVZ_FIS_SATIRI DS ON F.BOLUM=1 AND DS.FIS_ID=F.FIS_ID AND DS.SATIR_NO=S.SATIR_NO" : ""}
      ${v.giden ? `OUTER APPLY (SELECT TOP 1 G.GONDERIM_DURUMU FROM dbo.TODVZ_EBELGE_GIDEN G
          WHERE (G.BELGE_NO=COALESCE(${belgeNo}, NULLIF(RTRIM(F.BELGE_NO),'')) OR G.UUID=${ettn}${kuyumAnahtar})
            AND (CASE WHEN F.BOLUM=1 THEN 1 ELSE 0 END)=(CASE WHEN G.BELGE_TURU='EDoviz' THEN 1 ELSE 0 END)
          ORDER BY CASE WHEN G.BELGE_TURU='EIrsaliye' THEN 1 ELSE 0 END, G.OLUSTURMA_TARIHI DESC) G` : ""}
      ${v.kaynak ? `OUTER APPLY (SELECT TOP 1 R.DURUM FROM dbo.TODVZ_EBELGE_KAYNAK R
          -- Kaynak listesindeki gibi: döviz anahtarı '99:<fiş>:<tip>' ya da '99:<fiş>:<tip>:<belge no>' (99 = DOVIZ_EVRAK_TURU)
          WHERE F.BOLUM=1 AND R.ANAHTAR LIKE CONCAT('99:', ${anaId}, ':%')
            AND (R.ANAHTAR NOT LIKE CONCAT('99:', ${anaId}, ':%:%') OR R.ANAHTAR LIKE CONCAT('99:', ${anaId}, ':%:', ${arbApply ? `COALESCE(${belgeNo}, CASE WHEN AB.FIS_ID IS NOT NULL THEN NULLIF(RTRIM(F.BELGE_NO),'') END)` : belgeNo}))
            ${arbApply ? "AND (AB.FIS_ID IS NULL OR R.ANAHTAR LIKE '99:%:%:%')" : ""}
          ORDER BY CASE WHEN R.DURUM='HATA' THEN 1 ELSE 0 END, R.TARIH DESC) R` : ""}
      ${v.logFis ? `OUTER APPLY (SELECT TOP 1 RTRIM(U.AD) AD FROM dbo.TODVZ_LOG_FIS L LEFT JOIN dbo.TODVZ_KULLANICI U ON U.KULLANICI_ID=L.KULLANICI_ID
          WHERE F.BOLUM=1 AND L.FIS_ID=${anaId} AND L.ISLEM=3 ORDER BY L.ZAMAN) LE` : ""}
      ${kuyumEden}
    WHERE ISNULL(F.IPTAL,0)=1 AND CAST(${tarih} AS date) BETWEEN @bas AND @bit AND (@tip IS NULL OR F.TIP=@tip) ${f}
    ORDER BY CAST(${tarih} AS date), ${anaId}, ${bacakSirasi}S.SATIR_NO;`);
  const satirlar = res.recordset.map((r: any) => {
    const bolum = Number(r.bolum);
    return {
      bolum, grup: IPTAL_GRUBU[bolum] || "", fisNo: Number(r.fisId) - (FIS_ID_KAYMASI[bolum] || 0), satirNo: Number(r.satirNo), belgeNo: String(r.belgeNo || ""),
      fisTarihi: r.fisTarihi, iptalTarihi: r.iptalGun ? String(r.iptalGun) : null, iptalSaati: r.iptalSaati ? String(r.iptalSaati) : "",
      tip: Number(r.tipKod) === 1 ? "Satış" : "Alış", unvan: String(r.unvan || r.cariAd || ""), vezneKod: String(r.vezneKod || ""),
      paraKod: String(r.paraKod || ""), miktar: Number(r.miktar) || 0, kur: Number(r.kur) || 0, tutar: Number(r.tutar) || 0,
      ebelge: iptalEbelgeMetni({ bolum, belgeNo: r.belgeNo, giden: r.gidenDurum, kaynak: r.kaynakDurum, eskiDurum: r.eskiDurum, eskiHata: r.eskiHata, kaynakta: r.kaynakta }), iptalEden: String(r.iptalEden || ""),
    };
  });
  return gruplarlaBasla(satirlar);
}

/** Satırları Döviz / Kuyum / Ticari sırasına dizer ve her grubun başına bantlı başlık satırı koyar (grup içi sıra korunur). Saf fonksiyon. */
export function gruplarlaBasla(satirlar: Record<string, any>[]): Record<string, any>[] {
  const sirali = satirlar.map((s, n) => ({ s, n })).sort((a, b) => (GRUP_SIRASI[a.s.grup] || 9) - (GRUP_SIRASI[b.s.grup] || 9) || a.n - b.n).map(x => x.s);
  const cikti: Record<string, any>[] = [];
  let acik: string | null = null;
  for (const s of sirali) {
    if (s.grup !== acik) { acik = s.grup; cikti.push({ grup: s.grup, _baslik: s.grup, _stil: "baslik" }); }
    cikti.push(s);
  }
  return cikti;
}

/** Raporun belge / fiş cinsi seçiminin iptal tablosundaki karşılığı: VEZHAR1 "Belge tipi", VERNUM1 "Fiş cinsi". undefined = kısıt yok, [] = fiş değil (tablo yok) */
export function secimBolumleri(p: RaporParametreler): number[] | undefined {
  const deger = (ad: string) => ek(p, ad) || String((p as any)[ad] ?? "").trim();
  const bt = deger("belgeTipi");
  if (bt && bt !== "hepsi") return ({ fis: [1], sarraf: [2], perakende: [3], ticari: [4] } as Record<string, number[]>)[bt] ?? [];
  const fc = deger("fisCinsi");
  if (fc === "doviz") return [1];
  if (fc === "altin") return [2];
  return undefined;
}

/** Rapor altındaki iptal tablosu (satır yoksa null: tablo basılmaz) */
export async function iptalTablosu(pool: sql.ConnectionPool, p: RaporParametreler, tanim: RaporTanim): Promise<RaporEkTablo | null> {
  const tanimdaki = typeof tanim.iptalBolumu === "object" ? tanim.iptalBolumu.yalniz : undefined, secilen = secimBolumleri(p);
  const yalniz = tanimdaki && secilen ? tanimdaki.filter(b => secilen.includes(b)) : tanimdaki ?? secilen;
  if (yalniz && !yalniz.length) return null;
  const satirlar = await iptalSatirlari(pool, p, { bolumler: yalniz });
  if (!satirlar.some(s => s._stil !== "baslik")) return null;
  const tur = iptalTarihTuru(p) === "fis" ? "fiş tarihine göre" : "iptal tarihine göre";
  return { baslik: `${IPTAL_TABLO_BASLIGI} (${tur})`, kolonlar: IPTAL_KOLONLARI, satirlar, toplamEtiketi: "Toplam" };
}

/** Bölüm seçimi (IPTFIS1): "" tümü, "1" Döviz, "2" Kuyum (Sarraf + Perakende), "4" Ticari */
const BOLUM_SECIMI: Record<string, number[]> = { "1": [1], "2": [2, 3], "4": [4] };

export const IPTAL_SORGULARI: Record<string, (pool: sql.ConnectionPool, p: RaporParametreler, t: RaporTanim) => Promise<RaporSonucVeri>> = {
  /**
   * İptal Edilen Fişler (K17, K20): seçilen aralıkta iptal edilen fişlerin satırları, Döviz / Kuyum / Ticari bölümlü; tarih türü iptal ya da fiş tarihi (K18).
   * Bakiye / özet raporlarının (vezne / cari bakiye, firma varlıkları, kâr / zarar …) iptalleri yalnız burada görünür.
   */
  async IPTFIS1(pool, p, t) {
    if (!p.baslangic || !p.bitis) throw ApiError.badRequest("Tarih aralığı zorunludur.");
    const secim = ek(p, "fisBolumu");
    const satirlar = await iptalSatirlari(pool, p, { bolumler: BOLUM_SECIMI[secim] });
    const fisSayisi = new Set(satirlar.filter(s => s._stil !== "baslik").map(s => `${s.bolum}:${s.fisNo}`)).size;
    const tur = iptalTarihTuru(p) === "fis" ? " · Fiş tarihine göre" : " · İptal tarihine göre";
    const bolumOzeti = secim === "1" ? " · Döviz" : secim === "2" ? " · Kuyum" : secim === "4" ? " · Ticari" : "";
    const tipOzeti = p.fisTipi === 0 ? " · Alış" : p.fisTipi === 1 ? " · Satış" : "";
    const sonuc = sinirla(satirlar.filter(s => s._stil !== "baslik"), t, `${aralikOzeti(p)}${tur}${bolumOzeti}${tipOzeti}${ozetEk(p)} · ${fisSayisi} fiş`,
      "Seçilen aralıkta iptal edilen fiş yok.");
    return { ...sonuc, toplamKayit: sonuc.sinirAsildi ? sonuc.toplamKayit : sonuc.satirlar.length };
  },
};
