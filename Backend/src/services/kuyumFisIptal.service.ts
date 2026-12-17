import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { DbContext, EbelgeSqlRepository } from "../models/ebelgeSql.repository.js";
import { EbelgeKaynakRepository, gayriResmiSql, kaynakKimlikCoz } from "../models/ebelgeKaynak.repository.js";
import { gibeGonderildiMi, EVRAK_TURU_PERAKENDE, EVRAK_TURU_SARRAF } from "../models/ebelgeGonderimKilidi.js";
import { SarrafFisSqlRepository } from "../models/sarrafFisSql.repository.js";
import { PerakendeSqlRepository } from "../models/perakendeSql.repository.js";
import { ApiError } from "../utils/ApiError.js";
import { logger } from "../utils/logger.js";
import { EbelgeService } from "./ebelge.service.js";
import { type FisIptali } from "./ebelgeKuyruk.service.js";
import { belgeHali, type EbelgeIptalOzeti } from "./dovizFisIptal.service.js";
import { edovizIptalTarihi } from "./ice/ice.edoviz.js";
import { NIHAI_TUKETICI } from "./ebelgePerakende.js";
import { iptalFisininNumarasiniBirak, numaraMesaji } from "./numaraBirak.js";
import { notifyVezneBakiyeDegisti } from "./vezneEventService.js";

/**
 * Sarraf / Perakende fişi iptali, e-Belge ile birlikte (docs/EBELGE_IPTAL_YOL_HARITASI.md Faz 4.2; döviz iskeleti, K9).
 *
 * Fiş silinmez, iptal işaretli kalır; vezne / stok / kasa etkisi silme yordamındaki gibi geri alınır (K8). Fişin e-Belgesi:
 *  - **e-Arşiv** gönderilmiş → önce ICE (K3): iptal bildirimi kuyruğa, kabulde fiş iptal; belirsizde "İptal ediliyor" kilidi,
 *    kuyruk kesinleşince fişi kendisi iptal eder; retde fiş değişmez.
 *  - **e-Fatura** gönderilmiş → ICE'de iptal yok (K10): fiş programda iptal, belge "Portaldan iptal edilmeli".
 *  - **e-Gider** gönderilmiş → canlı ICE'de iptal işlemi yok (R24, R26): fiş iptal edilmez (K24).
 *  - **e-İrsaliye** → ICE'de iptal yok (S6): fiş iptal, uyarı.
 *  - Gönderilmemiş: Sarraf yalnız programda. Perakende e-Arşiv (numara kayıtta verilmiş) belge hemen gönderilip iptal edilir (K23);
 *    e-Fatura / alış (e-Gider) ve gayri resmi fiş yalnız programda (K26; docs/KAYNAK_GAYRI_RESMI.md G4). Yalnız programda iptal edilen
 *    gitmemiş fişin GİB numarası seriye bırakılır, sonraki gitmemiş fişler kayar (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md NB1, NB2).
 *  - Eski programla gönderilmiş (giden kaydı yok, fişte gönderildi işareti) → engel (K28).
 */

export type KuyumTur = "sarraf" | "perakende";

type Belge = {
  /** Fişin Kaynak anahtarı (giden KAYNAK_FIS_ID) */
  anahtar: string;
  belgeNo: string;
  uuid: string | null;
  /** Giden kaydının türü (EArsiv / EFatura / EGiderPusulasi / EIrsaliye); giden yoksa null */
  belgeTuru: string | null;
  giden: string | null;
  mesaj: string;
  hal: ReturnType<typeof belgeHali>;
};

type Fis = {
  tur: KuyumTur;
  id: number;
  iptal: boolean;
  /** Sarraf TIP (0 alış) / Perakende FATURA_TIPI (0 alış, 1 satış, 2 iade) */
  tip: number;
  ticari: boolean;
  vkn: string;
  belge: Belge;
  /** İstatistik kodunun Fiş Dizayn Tipi 1 (gayri resmi): e-Belgesi gönderilmez (docs/KAYNAK_GAYRI_RESMI.md G4) */
  gayriResmi?: boolean;
};

export type KuyumIptalSonucu = {
  iptal: boolean;
  ebelgeIptal: EbelgeIptalOzeti;
  iadeBekleyenAdet: number;
  iadeBekleyenTutar: number;
};

const temiz = (v: unknown) => String(v ?? "").trim();

/** Fiş başına tek işlem (iki İptal Et ya da İptal Et + kuyruk sonucu aynı anda fişi iki kez iptal etmeye çalışmasın) */
const kilitler = new Map<string, Promise<unknown>>();
export async function fisKilidiyle<T>(ctx: DbContext | undefined, tur: KuyumTur, fisId: number, is: () => Promise<T>): Promise<T> {
  const anahtar = `${temiz(ctx?.dbServer).toLowerCase()}|${temiz(ctx?.dbName).toLowerCase()}|${tur}|${fisId}`;
  const onceki = kilitler.get(anahtar) ?? Promise.resolve();
  const bu = onceki.catch(() => undefined).then(is);
  const iz = bu.catch(() => undefined);
  kilitler.set(anahtar, iz);
  try {
    return await bu;
  } finally {
    if (kilitler.get(anahtar) === iz) kilitler.delete(anahtar);
  }
}

const fisAdi = (tur: KuyumTur) => (tur === "sarraf" ? "sarraf fişi" : "perakende fişi");

/** Firmanın e-Belge entegratör bağlantısı tanımlı ve etkin mi (getConnectionConfig'in 400'leri = hayır; başka hata yukarı) */
async function ebelgeAcik(ctx: DbContext | undefined): Promise<boolean> {
  try {
    await EbelgeSqlRepository.getConnectionConfig(ctx);
    return true;
  } catch (e: any) {
    if (Number(e?.statusCode) === 400) return false;
    throw e;
  }
}
const belgeAdi = (t: string | null) =>
  t === "EArsiv" ? "e-Arşiv" : t === "EFatura" ? "e-Fatura" : t === "EGiderPusulasi" ? "e-Gider pusulası" : t === "EIrsaliye" ? "e-İrsaliye" : "e-Belge";

/** Fiş + e-Belgesinin hâli (giden kaydı ile Kaynak kaydı; e-Belge › Kaynak listesindeki eşlemeyle aynı) */
export function kuyumBelgesi(r: any, anahtar: string): Belge {
  return {
    anahtar,
    belgeNo: temiz(r.BELGE_NO || r.KAYNAK_BELGE_NO),
    uuid: temiz(r.UUID) || null,
    belgeTuru: temiz(r.GIDEN_TURU) || null,
    giden: temiz(r.GONDERIM_DURUMU) || null,
    mesaj: temiz(r.ICE_RESPONSE_MESAJ || r.KAYNAK_HATA),
    hal: belgeHali(r),
  };
}

/**
 * İptal kararı (saf; test edilir). Fiş + belge hâli → yapılacak iş.
 *  ICE_IPTAL: e-Arşiv iptal bildirimi; GONDER_IPTAL: Perakende e-Arşiv gönder + iptal (K23); MUKELLEF_SOR: gönderilmemiş Perakende
 *  satışında belge türü alıcının mükellefiyetine bağlı; FIS: yalnız programda iptal (mesajla); ENGEL: hata (409 / 400).
 *  ebelgeYok: firmanın e-Belge entegratör ayarı yok / pasif — gönderilmemiş fişin numarası GİB numarası değildir, yalnız programda iptal.
 */
export type IptalKarari =
  | { is: "ICE_IPTAL" }
  | { is: "GONDER_IPTAL" }
  | { is: "MUKELLEF_SOR" }
  /** numaraBirak: gitmemiş belgenin GİB numarası seriye bırakılır, sonraki gitmemiş fişler kayar (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md NB1, NB2) */
  | { is: "FIS"; mesaj: string; durum?: "YOK" | "IPTAL"; numaraBirak?: true }
  | { is: "ENGEL"; mesaj: string; kod: 400 | 409 };

export function iptalKarari(
  f: Pick<Fis, "tur" | "tip" | "vkn" | "belge" | "gayriResmi">,
  secenek: { mukellef?: boolean; ebelgeYok?: boolean } = {}
): IptalKarari {
  const b = f.belge;
  const no = b.belgeNo ? ` (${b.belgeNo})` : "";
  switch (b.hal) {
    case "GONDERIM_SURUYOR":
      return { is: "ENGEL", kod: 409, mesaj: `Fişin e-Belge gönderimi sürüyor${no}; sonuç kesinleşince yeniden İptal Et'e basın.` };
    case "IPTAL_SURUYOR":
      return { is: "ENGEL", kod: 409, mesaj: `Fişin e-Belge iptal bildirimi zaten sürüyor${no}.` };
    case "DOGRULANMALI":
      if (f.tur === "sarraf") {
        return { is: "FIS", mesaj: `Fiş iptal edildi${no}.` };
      }
      return { is: "ENGEL", kod: 409, mesaj: `e-Belge gönderim sonucu doğrulanmamış${no}; e-Belge › Kaynak ekranından kontrol edin. Fiş iptal edilmedi.` };
    case "ESKI":
      if (f.tur === "sarraf") {
        return { is: "FIS", mesaj: "Fiş iptal edildi." };
      }
      return {
        is: "ENGEL",
        kod: 409,
        mesaj: "Fiş eski programla e-Belge olarak gönderilmiş; GİB kaydı bu programda yok. İptali entegratör portalından yapın. Fiş iptal edilmedi.",
      };
    case "IPTAL":
      return { is: "FIS", durum: "IPTAL", mesaj: `Fiş iptal edildi; ${belgeAdi(b.belgeTuru)}${no} GİB'de zaten iptal edilmişti.` };
    case "IPTAL_GEREK": {
      if (b.belgeTuru === "EArsiv") return { is: "ICE_IPTAL" };
      if (b.belgeTuru === "EFatura") {
        return {
          is: "FIS",
          mesaj: `Fiş iptal edildi. e-Fatura${no} ICE üzerinden iptal edilemez: iptal GİB portalından alıcının onayıyla (8 gün içinde) ya da iade faturasıyla yapılır. Belge e-Belge › Kaynak'ta "Portaldan iptal edilmeli" olarak görünür.`,
        };
      }
      if (b.belgeTuru === "EGiderPusulasi") {
        if (f.tur === "sarraf") {
          return {
            is: "FIS",
            mesaj: `Fiş iptal edildi. e-Gider pusulası${no} için gerekirse entegratör portalından da iptal işlemi yapın.`,
          };
        }
        return {
          is: "ENGEL",
          kod: 400,
          mesaj: `Fişin e-Gider pusulası${no} GİB'e gönderilmiş; entegratörün canlı sisteminde e-Gider iptali henüz yok. Fiş iptal edilmedi; iptali entegratör portalından yapın.`,
        };
      }
      if (b.belgeTuru === "EIrsaliye") {
        return { is: "FIS", mesaj: `Fiş iptal edildi. e-İrsaliye${no} ICE üzerinden iptal edilemez; gerekirse GİB portalından işlem yapın.` };
      }
      if (f.tur === "sarraf") {
        return { is: "FIS", mesaj: `Fiş iptal edildi${no}.` };
      }
      return { is: "ENGEL", kod: 400, mesaj: `Fişin ${belgeAdi(b.belgeTuru)} belgesi bu ekrandan iptal edilemez.` };
    }
    case "GONDERILMEDI":
    default: {
      // ICE reddetmiş (giden HATA): geçerli belge yok; reddedilen numara kilitli kalır (N2, yönetici kararı bekleniyor)
      if (b.giden === "HATA") return { is: "FIS", mesaj: "Fiş iptal edildi." };
      // Gitmemiş fişin numarası seriye bırakılır (NB1, NB2). Mükelleften alışta (belgeyi karşı taraf keser) Belge No karşı tarafın
      // faturasıdır, bizim serimize benzese de bırakılmaz.
      const vkn = f.vkn.replace(/\D/g, "");
      const birak = { numaraBirak: true as const };
      if (f.tip === 0 && vkn.length === 10) return { is: "FIS", mesaj: "Fiş iptal edildi." };
      // Gayri resmi fişin (istatistik Fiş Dizayn Tipi 1) e-Belgesi gönderilmez (docs/KAYNAK_GAYRI_RESMI.md G4): gönder + iptal yok
      if (f.tur === "sarraf" || f.gayriResmi) return { is: "FIS", mesaj: "Fiş iptal edildi.", ...birak };
      // Perakende: alış (e-Gider) ve iade; satışta belge türü alıcıya bağlı
      if (f.tip === 2) return { is: "FIS", mesaj: "Fiş iptal edildi.", ...birak };
      if (f.tip === 0) return { is: "FIS", mesaj: "Fiş iptal edildi. e-Gider pusulası gönderilmemişti.", ...birak };
      // e-Belge kullanmayan firma: numara GİB numarası değil, kaydırılmaz
      if (secenek.ebelgeYok) return { is: "FIS", mesaj: "Fiş iptal edildi." };
      if (vkn === NIHAI_TUKETICI) return { is: "GONDER_IPTAL" };
      if (secenek.mukellef === undefined) return { is: "MUKELLEF_SOR" };
      if (!secenek.mukellef) return { is: "GONDER_IPTAL" };
      return { is: "FIS", mesaj: "Fiş iptal edildi. Alıcı e-Fatura mükellefi; e-Fatura gönderilmemişti.", ...birak };
    }
  }
}

export class KuyumFisIptalService {
  /** Fiş ve e-Belgesi; fiş yoksa null */
  static async fis(tur: KuyumTur, fisId: number, ctx?: DbContext): Promise<Fis | null> {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    if (tur === "sarraf") await SarrafFisSqlRepository.ensureSchema(pool);
    else await PerakendeSqlRepository.ensureTablesAndProcedures(pool);
    const v = (
      await pool.request().query(`SELECT
        CASE WHEN OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') IS NULL THEN 0 ELSE 1 END AS G,
        CASE WHEN OBJECT_ID('dbo.TODVZ_EBELGE_KAYNAK','U') IS NULL THEN 0 ELSE 1 END AS K`)
    ).recordset[0];
    const giden = (kosul: string) =>
      Number(v?.G)
        ? `OUTER APPLY (SELECT TOP 1 G.UUID, RTRIM(G.BELGE_NO) BELGE_NO, G.BELGE_TURU GIDEN_TURU, G.GONDERIM_DURUMU, G.ICE_RESPONSE_MESAJ
             FROM dbo.TODVZ_EBELGE_GIDEN G WHERE ${kosul}
             -- Faturası ve e-İrsaliyesi olan fişte iptal edilecek belge faturadır (docs/NUMARATOR_YOL_HARITASI.md N3)
             ORDER BY CASE WHEN G.BELGE_TURU='EIrsaliye' THEN 1 ELSE 0 END, G.OLUSTURMA_TARIHI DESC) G`
        : `OUTER APPLY (SELECT CAST(NULL AS varchar(60)) UUID, CAST(NULL AS varchar(40)) BELGE_NO, CAST(NULL AS varchar(30)) GIDEN_TURU,
             CAST(NULL AS varchar(20)) GONDERIM_DURUMU, CAST(NULL AS nvarchar(1000)) ICE_RESPONSE_MESAJ) G`;
    const kaynak = Number(v?.K)
      ? `OUTER APPLY (SELECT TOP 1 R.DURUM KAYNAK_DURUM, R.HATA KAYNAK_HATA, RTRIM(R.BELGE_NO) KAYNAK_BELGE_NO FROM dbo.TODVZ_EBELGE_KAYNAK R
           WHERE R.ANAHTAR=A.ANAHTAR ORDER BY CASE WHEN R.DURUM='HATA' THEN 1 ELSE 0 END, R.TARIH DESC) R`
      : `OUTER APPLY (SELECT CAST(NULL AS varchar(30)) KAYNAK_DURUM, CAST(NULL AS nvarchar(2000)) KAYNAK_HATA, CAST(NULL AS varchar(40)) KAYNAK_BELGE_NO) R`;
    const r =
      tur === "sarraf"
        ? await pool.request().input("ID", sql.Int, fisId).query(`
            SELECT CAST(ISNULL(S.IPTAL,0) AS int) IPTAL, S.TIP, RTRIM(S.VERGI_KIMLIK_NO) VKN, ISNULL(S.E_FATURA_DURUMU,0) ESKI_DURUM, A.ANAHTAR,
                   CAST(CASE WHEN ${gayriResmiSql("S.ISTATISTIK_ID")} THEN 1 ELSE 0 END AS int) GAYRI_RESMI, G.*, R.*
            FROM dbo.TODVZ_SARRAF_FISI S
            CROSS APPLY (SELECT CONCAT('0:',S.SARRAF_FISI_ID,':',CASE WHEN S.TIP=0 THEN 3 ELSE 1 END) ANAHTAR) A
            ${giden(`G.KAYNAK_FIS_ID LIKE CONCAT('0:',S.SARRAF_FISI_ID,':%')`)}
            ${kaynak}
            WHERE S.SARRAF_FISI_ID=@ID`)
        : await pool.request().input("ID", sql.Int, fisId).query(`
            SELECT CAST(ISNULL(F.IPTAL,0) AS int) IPTAL, F.FATURA_TIPI TIP, ISNULL(F.FIS_KAYNAGI,0) FIS_KAYNAGI, RTRIM(F.ALICI_VKN_TCKN) VKN,
                   RTRIM(F.FATURA_NO) FATURA_NO, 0 ESKI_DURUM, A.ANAHTAR,
                   CAST(CASE WHEN ${gayriResmiSql("F.ISTATISTIK_ID")} THEN 1 ELSE 0 END AS int) GAYRI_RESMI, G.*, R.*
            FROM dbo.TODVZ_FATURA F
            CROSS APPLY (SELECT CONCAT('98:',F.FATURA_ID,':',F.FATURA_TIPI) ANAHTAR) A
            ${giden(`G.KAYNAK_FIS_ID=A.ANAHTAR OR G.BELGE_NO=RTRIM(F.FATURA_NO) OR G.UUID=CAST(F.ETTN AS varchar(40))`)}
            ${kaynak}
            WHERE F.FATURA_ID=@ID`);
    const x = r.recordset[0];
    if (!x) return null;
    const belge = kuyumBelgesi(x, temiz(x.ANAHTAR));
    // Perakende numarası kayıtta verilir: gönderilmemiş fişte belge no fişin numarası
    if (!belge.belgeNo && tur === "perakende") belge.belgeNo = temiz(x.FATURA_NO);
    return { tur, id: fisId, iptal: Number(x.IPTAL) === 1, tip: Number(x.TIP), ticari: Number(x.FIS_KAYNAGI) === 1, vkn: temiz(x.VKN), belge,
      gayriResmi: Number(x.GAYRI_RESMI) === 1 };
  }

  /**
   * Fişi değiştirmeyi engelleyen durum (K13; ekran kilidinin sunucu karşılığı). null: değiştirilebilir.
   * İptal edilmiş, e-Belge iptali süren / sonucu alınamamış ya da GİB'e gönderilmiş (kuyruktaki dahil) fiş değiştirilemez.
   */
  static async kilit(tur: KuyumTur, fisId: number, ctx?: DbContext): Promise<string | null> {
    const f = await this.fis(tur, fisId, ctx);
    if (!f) return null;
    const adi = fisAdi(tur);
    if (f.iptal) return `Bu ${adi} iptal edilmiş; değiştirilemez.`;
    if (f.belge.hal === "IPTAL_SURUYOR") return "Fişin e-Belge iptal bildirimi sürüyor; sonuç gelene kadar fiş değiştirilemez.";
    if (f.belge.giden === "IPTAL_BELIRSIZ") return "Fişin e-Belge iptal sonucu alınamadı; fiş değiştirilemez. İptal Et ile yeniden deneyin.";
    if (f.belge.hal === "IPTAL") return "Fişin e-Belgesi GİB'de iptal edildi; fiş değiştirilemez. İptal Et ile fişi de iptal edin.";
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    if (await gibeGonderildiMi(pool, tur === "sarraf" ? EVRAK_TURU_SARRAF : EVRAK_TURU_PERAKENDE, fisId)) {
      return `GİB'e gönderilmiş ${adi} değiştirilemez; gerekirse fişi iptal edip yeniden kesin.`;
    }
    return null;
  }

  /** Kayıtta / düzeltmede çağrılır: kilitli fiş reddedilir */
  static async kayitEngeli(tur: KuyumTur, fisId: number | null | undefined, ctx?: DbContext): Promise<void> {
    if (!fisId || !Number.isFinite(Number(fisId)) || Number(fisId) <= 0) return;
    const k = await this.kilit(tur, Number(fisId), ctx);
    if (k) throw ApiError.conflict(k);
  }

  /** Ekran için: iptal işareti, kilit yazısı ve GİB gönderim durumu */
  static async ekranDurumu(tur: KuyumTur, fisId: number, ctx?: DbContext): Promise<{ iptal: boolean; ebelgeKilidi: string | null; gibeGonderildi: boolean }> {
    const f = await this.fis(tur, fisId, ctx);
    if (!f) return { iptal: false, ebelgeKilidi: null, gibeGonderildi: false };
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    const gibGitti =
      (await gibeGonderildiMi(pool, tur === "sarraf" ? EVRAK_TURU_SARRAF : EVRAK_TURU_PERAKENDE, fisId)) ||
      ["IPTAL", "IPTAL_SURUYOR", "IPTAL_GEREK", "GONDERIM_SURUYOR", "ESKI"].includes(f.belge.hal);
    return { iptal: f.iptal, ebelgeKilidi: f.iptal ? null : await this.kilit(tur, fisId, ctx), gibeGonderildi: gibGitti };
  }

  /** Fişi iptal eder. Ret ya da engelde hata fırlatır; fiş değişmez. */
  static async iptalEt(tur: KuyumTur, fisId: number, ctx: DbContext | undefined, kullaniciId: number): Promise<KuyumIptalSonucu> {
    if (!fisId || isNaN(fisId)) throw ApiError.badRequest("İptal edilecek fiş belirtilmelidir.");
    return fisKilidiyle(ctx, tur, fisId, async () => {
      const f = await this.fis(tur, fisId, ctx);
      if (!f) throw ApiError.notFound(`${fisAdi(tur) === "sarraf fişi" ? "Sarraf" : "Perakende"} fişi bulunamadı.`);
      if (f.iptal) throw ApiError.badRequest(`Bu ${fisAdi(tur)} zaten iptal edilmiş.`);
      if (f.ticari) throw ApiError.badRequest("Bu fiş Ticari Satış Fişi'dir; Ticari İşlemler ekranından iptal edin.");

      let karar = iptalKarari(f);
      // e-Belge kullanmayan firma: gönderilmemiş perakende satışı için belge gönderilmez / mükellef sorulmaz
      if ((karar.is === "MUKELLEF_SOR" || karar.is === "GONDER_IPTAL") && !(await ebelgeAcik(ctx))) karar = iptalKarari(f, { ebelgeYok: true });
      if (karar.is === "MUKELLEF_SOR") {
        const m = await EbelgeService.mukellefSorgulaCanli(f.vkn, String(kullaniciId), ctx);
        if (m.sorgulanamadi) {
          throw ApiError.unprocessable(`Alıcının (${f.vkn}) e-Fatura mükellefiyeti sorgulanamadı; belge türü belirlenemediği için fiş iptal edilmedi. Biraz sonra yeniden deneyin.${m.mesaj ? ` (${m.mesaj})` : ""}`);
        }
        karar = iptalKarari(f, { mukellef: m.mukellefMi });
      }
      if (karar.is === "ENGEL") throw karar.kod === 409 ? ApiError.conflict(karar.mesaj) : ApiError.badRequest(karar.mesaj);
      if (karar.is === "FIS") {
        const sonuc = await this.fisiIptalEt(f, ctx, kullaniciId, { durum: karar.durum ?? "YOK", mesaj: karar.mesaj, belgeSayisi: 0 });
        if (!karar.numaraBirak) return sonuc;
        // Fiş iptal edildi; numaranın bırakılması iptali geri almaz (hata fırlatmaz, sonucu iletiye eklenir)
        const n = await iptalFisininNumarasiniBirak(tur, fisId, ctx);
        const yazi = numaraMesaji(n);
        return yazi ? { ...sonuc, ebelgeIptal: { ...sonuc.ebelgeIptal, mesaj: `${sonuc.ebelgeIptal.mesaj} ${yazi}` } } : sonuc;
      }
      if (karar.is === "ICE_IPTAL") return this.iceIptal(f, ctx, kullaniciId);
      if (karar.is === "GONDER_IPTAL") return this.gonderVeIptal(f, ctx, kullaniciId);
      throw ApiError.internal("İptal kararı verilemedi.");
    });
  }

  /** Gönderilmiş e-Arşiv: önce ICE (K3), iptal günü bugün Türkiye saatiyle (K4, R16) */
  private static async iceIptal(f: Fis, ctx: DbContext | undefined, kullaniciId: number): Promise<KuyumIptalSonucu> {
    const fisIptal: FisIptali = { tur: f.tur, fisId: f.id, kullaniciId };
    let hata = "";
    try {
      const kayit = await EbelgeSqlRepository.getGiden(f.belge.uuid!, ctx);
      if (!kayit) throw ApiError.notFound("Giden kaydı bulunamadı.");
      await EbelgeService.iptalKuyrugu(kayit, new Date(), String(kullaniciId), ctx, {
        iptalTarihiIce: edovizIptalTarihi(),
        fisIptal,
        beklenen: kayit.gonderimDurumu === "IPTAL_BELIRSIZ" ? "IPTAL_BELIRSIZ" : "GONDERILDI",
      });
    } catch (e: any) {
      hata = temiz(e?.message) || "İptal bildirimi kabul edilmedi.";
    }
    return this.iceSonrasi(f, ctx, kullaniciId, hata, "iptal");
  }

  /**
   * Gönderilmemiş Perakende e-Arşiv (K23): belge gönderilir ve kuyruk kabul eder etmez iptal edilir (ardindanIptal); fişin
   * numarası seride boş kalmaz. Bizim sıra denetimi atlanır (R21). Kaynak kaydı Kaynak'tan gönderimdeki gibi tutulur.
   */
  private static async gonderVeIptal(f: Fis, ctx: DbContext | undefined, kullaniciId: number): Promise<KuyumIptalSonucu> {
    // Kaynak servisi Sarraf / Perakende servislerini yüklüyor; döngü olmasın diye çalışma anında
    const { EbelgeKaynakService, perakendeSatisGirdisi } = await import("./ebelgeKaynak.service.js");
    const k = kaynakKimlikCoz(f.belge.anahtar)!;
    let girdi: ReturnType<typeof perakendeSatisGirdisi>;
    try {
      girdi = await EbelgeKaynakService.aliciAdresiniTamamla(perakendeSatisGirdisi(await EbelgeKaynakRepository.perakendeDetay(k, ctx)), ctx);
    } catch (e: any) {
      // Belge hazırlanamadı (firma tanımı eksik, satır tutarsız…): hiçbir şey yazılmadı
      throw ApiError.unprocessable(`e-Arşiv belgesi hazırlanamadı, fiş iptal edilmedi: ${temiz(e?.message) || "bilinmeyen hata"}`);
    }
    girdi.senaryo = "EARSIVFATURA";
    const belgeNo = temiz(girdi.belgeNo).toUpperCase();
    if (await EbelgeSqlRepository.gidenBelgeNoVarMi(belgeNo, ctx)) throw ApiError.conflict(`${belgeNo} giden kutusunda zaten var; e-Belge › Kaynak ekranından kontrol edin. Fiş iptal edilmedi.`);
    await EbelgeKaynakRepository.reserve(k, belgeNo, ctx);
    let hata = "";
    try {
      await EbelgeService.earsivGonder(girdi as any, String(kullaniciId), ctx, {
        kaynakFisId: f.belge.anahtar,
        ardindanIptal: { iptalTarihiIce: edovizIptalTarihi(), fisIptal: { tur: f.tur, fisId: f.id, kullaniciId } },
      });
    } catch (e: any) {
      hata = temiz(e?.message) || "e-Arşiv gönderilemedi.";
      // Giden kaydı açılmadan durduysa (doğrulama, mükellef, kontör…) yer tutma geri bırakılır; açıldıysa sonucu kuyruk yazdı
      const mevcut = await EbelgeSqlRepository.gidenBelgeNoVarMi(belgeNo, ctx).catch(() => true);
      if (!mevcut) {
        await EbelgeKaynakRepository.sonuc(k, "HATA", hata, ctx).catch(() => undefined);
        throw ApiError.unprocessable(`e-Arşiv belgesi gönderilemedi, fiş iptal edilmedi: ${hata}`);
      }
    }
    return this.iceSonrasi(f, ctx, kullaniciId, hata, "gonder");
  }

  /** ICE çağrısından sonra belgenin hâline göre: fiş iptal / kilit / ret */
  private static async iceSonrasi(f: Fis, ctx: DbContext | undefined, kullaniciId: number, hata: string, yol: "iptal" | "gonder"): Promise<KuyumIptalSonucu> {
    const son = (await this.fis(f.tur, f.id, ctx))!;
    const b = son.belge;
    const no = b.belgeNo ? ` (${b.belgeNo})` : "";
    if (son.iptal) {
      // Kuyruk (kuyrukSonrasi) bu arada fişi iptal etti; fiş kilidi tutulduğu için olmaz ama yine de doğru cevap
      return { iptal: true, ebelgeIptal: { durum: "IPTAL", mesaj: `Fiş iptal edildi; e-Arşiv${no} iptali GİB'e bildirildi ve kabul edildi.`, belgeSayisi: 1 }, iadeBekleyenAdet: 0, iadeBekleyenTutar: 0 };
    }
    if (b.hal === "IPTAL") {
      return this.fisiIptalEt(son, ctx, kullaniciId, {
        durum: "IPTAL",
        mesaj:
          yol === "gonder"
            ? `Fiş iptal edildi; e-Arşiv belgesi${no} GİB'e gönderildi ve hemen iptal edildi (numara seride boş kalmadı).`
            : `Fiş iptal edildi; e-Arşiv${no} iptali GİB'e bildirildi ve kabul edildi.`,
        belgeSayisi: 1,
      });
    }
    if (b.hal === "IPTAL_SURUYOR" || b.hal === "GONDERIM_SURUYOR") {
      return {
        iptal: false,
        ebelgeIptal: {
          durum: "IPTAL_EDILIYOR",
          mesaj: `e-Arşiv${no} ${yol === "gonder" ? "gönderimi ve iptali" : "iptal bildirimi"} GİB'e iletildi, sonucu bekleniyor. Kabul edilince fiş kendiliğinden iptal edilir; o zamana kadar fiş değiştirilemez.`,
          belgeSayisi: 1,
        },
        iadeBekleyenAdet: 0,
        iadeBekleyenTutar: 0,
      };
    }
    if (yol === "gonder" && b.giden === "HATA") {
      throw ApiError.badRequest(`e-Arşiv belgesi${no} GİB'e gönderilemedi (${b.mesaj || hata || "ret"}); fiş iptal edilmedi. Yeniden İptal Et'e basarsanız fiş yalnız programda iptal edilir.`);
    }
    if (yol === "gonder" && b.hal === "IPTAL_GEREK") {
      throw ApiError.badRequest(`e-Arşiv belgesi${no} GİB'e gönderildi ama iptal bildirimi kabul edilmedi (${b.mesaj || hata || "ret"}); fiş iptal edilmedi. Yeniden İptal Et'e basın.`);
    }
    throw ApiError.badRequest(`e-Arşiv iptal bildirimi kabul edilmedi, fiş iptal edilmedi. ${b.belgeNo}: ${hata || b.mesaj || "GİB iptali kabul etmedi."}`);
  }

  /** Kuyruk bir belgenin iptalini kesinleştirdi (giden IPTAL): fiş hâlâ açıksa iptal edilir */
  static async kuyrukSonrasi(ctx: DbContext | undefined, f: FisIptali): Promise<void> {
    if (f.tur !== "sarraf" && f.tur !== "perakende") return;
    const tur = f.tur;
    await fisKilidiyle(ctx, tur, f.fisId, async () => {
      const fis = await this.fis(tur, f.fisId, ctx);
      if (!fis || fis.iptal || fis.belge.hal !== "IPTAL") return;
      await this.fisiIptalEt(fis, ctx, f.kullaniciId, { durum: "IPTAL", mesaj: "", belgeSayisi: 1 });
      logger.info(`${fisAdi(tur)} ${f.fisId}: e-Belge iptali kabul edildi, fiş iptal edildi.`);
    });
  }

  /** Fiş tarafı: silme yordamının etkileri satırlar silinmeden + IPTAL (sarrafFisSql / perakendeSql `iptalEt`) */
  private static async fisiIptalEt(f: Fis, ctx: DbContext | undefined, kullaniciId: number, ebelgeIptal: EbelgeIptalOzeti): Promise<KuyumIptalSonucu> {
    let iade = { iadeBekleyenAdet: 0, iadeBekleyenTutar: 0 };
    try {
      iade = f.tur === "sarraf" ? await SarrafFisSqlRepository.iptalEt(f.id, kullaniciId, ctx) : await PerakendeSqlRepository.iptalEt(f.id, kullaniciId, ctx);
    } catch (e: any) {
      // İki yol (ekran + kuyruk) aynı anda tamamladıysa ikincisi "zaten iptal" alır; ICE tarafı kabul edilmişse sorun yok
      if (!(e?.statusCode === 400 && /zaten iptal/i.test(String(e?.message)))) throw e;
    }
    notifyVezneBakiyeDegisti({ type: `${f.tur}_iptal`, id: f.id });
    const posYazisi = iade.iadeBekleyenAdet
      ? ` ${iade.iadeBekleyenAdet} POS çekimi (${iade.iadeBekleyenTutar.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} TL) "iade bekliyor" işaretlendi; cihazdan iade edin.`
      : "";
    return { iptal: true, ebelgeIptal: { ...ebelgeIptal, mesaj: `${ebelgeIptal.mesaj || "Fiş iptal edildi."}${posYazisi}` }, ...iade };
  }
}
