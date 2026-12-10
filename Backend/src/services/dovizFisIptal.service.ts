import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { DovizFisModel, DovizFisSqlRepository } from "../models/dovizFisSql.repository.js";
import { DbContext, EbelgeSqlRepository } from "../models/ebelgeSql.repository.js";
import { ApiError } from "../utils/ApiError.js";
import { logger } from "../utils/logger.js";
import { EbelgeService } from "./ebelge.service.js";
import { EbelgeKaynakRepository, kaynakAnahtar, kaynakKimlikCoz } from "../models/ebelgeKaynak.repository.js";
import { arbitrajTablosuVar, dovizBelgeKaynagiSql } from "../models/arbitrajEbelge.js";
import { ASKIDAKI_DURUMLAR, KUYRUK_ICE, type FisIptali } from "./ebelgeKuyruk.service.js";
import { edovizIptalTarihi } from "./ice/ice.edoviz.js";
import { notifyVezneBakiyeDegisti } from "./vezneEventService.js";

/**
 * Döviz fişi iptali, e-Döviz ile birlikte (docs/EBELGE_IPTAL_YOL_HARITASI.md K1–K3, Faz 2).
 *
 * Fişin her satırı ayrı e-Döviz belgesidir (D1). Gönderilmiş belgesi olan fişte **önce ICE, sonra fiş** (K3):
 * her gönderilmiş belgenin iptali kuyruğa alınır, hepsi kabul edilince fiş Yusuf'un `iptalEt`'iyle (vezne geri alınır,
 * mantığına dokunulmadan) iptal edilir. ICE kısa sürede cevap vermezse fiş "İptal ediliyor" kilidinde kalır; kuyruk
 * kesinleşince `kuyrukSonrasi` fişi kendisi iptal eder. Ret olursa fiş değişmez, ICE mesajı döner.
 * Gönderilmemiş belgeler fişle birlikte iptal olur; numaraları Kaynak listesinde "İptal — gönderilecek" görünür (K2).
 * Her iptal eski yordamdaki gibi TODVZ_LOG_FIS'e ISLEM=3 iz kaydı bırakır (K13, Y6).
 * Eski programla (ya da veri aktarımıyla) gönderilmiş, bu programın giden kaydı olmayan belge ETTN ile ICE'ye sorulur;
 * ICE tanıyor ve numara tutuyorsa giden kaydı açılıp aynı yoldan iptal edilir (K15).
 */

/** Fişin bir satır belgesinin e-Döviz durumu */
type BelgeHali =
  | "GONDERILMEDI" // hiç gitmedi ya da ICE reddetti: fişle birlikte iptal olur, gönderim Kaynak'tan
  | "IPTAL_GEREK" // gönderilmiş (ya da iptal sonucu belirsiz kalmış): ICE'ye iptal bildirimi gidecek
  | "IPTAL" // ICE iptali kabul edildi
  | "IPTAL_SURUYOR" // iptal bildirimi kuyrukta
  | "GONDERIM_SURUYOR" // gönderim sonucu bekleniyor
  | "ESKI" // bu programın giden kaydı olmadan gönderilmiş (eski program / veri aktarımı)
  | "ESKI_DONEM" // veri aktarımında "eski program dönemi" kilidi: GİB'e hiç gitmedi, gönderilmeyecek; fişle birlikte iptal olur, bildirim yok
  | "DOGRULANMALI"; // kaynak kaydı yarım kalmış gönderim gösteriyor

type Belge = {
  belgeNo: string;
  uuid: string | null;
  giden: string | null;
  mesaj: string;
  hal: BelgeHali;
  /** Fiş satırındaki ETTN, fiş tipi, belge tarihi, ünvan ve varsa Kaynak kaydının anahtarı (K15: eski belgenin giden kaydı) */
  ettn?: string;
  fisTipi?: number;
  tarih?: Date | null;
  unvan?: string;
  kaynakAnahtari?: string | null;
};

/** ICE'nin ETTN ile verdiği cevap */
type IceBelge = { durum: "IPTAL" | "ACIK" | "YOK"; belgeNo: string };

export type EbelgeIptalOzeti = {
  /** YOK: iptal bildirimi gerekmedi; IPTAL: bildirim(ler) kabul edildi; IPTAL_EDILIYOR: sonuç arka planda bekleniyor */
  durum: "YOK" | "IPTAL" | "IPTAL_EDILIYOR";
  mesaj: string;
  belgeSayisi: number;
};

/** Fişi değiştirmeyi engelleyen e-Döviz iptal durumu (Y3; ekranda kilit) */
export type FisIptalKilidi = "IPTAL_EDILIYOR" | "IPTAL_BELIRSIZ" | "KISMI" | null;

const temiz = (v: unknown) => String(v ?? "").trim();
const tabloYok = (e: any) => Number(e?.number ?? e?.originalError?.info?.number) === 208;

/** Fiş başına tek işlem (iki İptal Et ya da İptal Et + kuyruk sonucu aynı anda fişi iki kez iptal etmeye çalışmasın) */
const kilitler = new Map<string, Promise<unknown>>();
async function fisKilidiyle<T>(ctx: DbContext | undefined, fisId: number, is: () => Promise<T>): Promise<T> {
  const anahtar = `${temiz(ctx?.dbServer).toLowerCase()}|${temiz(ctx?.dbName).toLowerCase()}|${fisId}`;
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

export function belgeHali(r: { GONDERIM_DURUMU?: unknown; KAYNAK_DURUM?: unknown; ESKI_DURUM?: unknown }): BelgeHali {
  const g = temiz(r.GONDERIM_DURUMU);
  if (g) {
    if (g === "GONDERILDI" || g === "IPTAL_BELIRSIZ") return "IPTAL_GEREK";
    if (g === "IPTAL") return "IPTAL";
    if (g === "IPTAL_EDILIYOR") return "IPTAL_SURUYOR";
    if (ASKIDAKI_DURUMLAR.includes(g)) return "GONDERIM_SURUYOR";
    return "GONDERILMEDI"; // HATA: ICE belgeyi reddetti, geçerli belge yok
  }
  const k = temiz(r.KAYNAK_DURUM);
  if (k === "ESKI_DONEM") return "ESKI_DONEM";
  if (k === "GONDERILDI" || Number(r.ESKI_DURUM || 0) !== 0) return "ESKI";
  if (k && k !== "GONDERILMEDI" && k !== "HATA") return "DOGRULANMALI";
  return "GONDERILMEDI";
}

/**
 * Fişin iptal bildirimi sonucu. Tüm gönderilmiş belgeler iptal edildiyse fiş iptal edilebilir; biri bile açık
 * kaldıysa (ret, sürüyor) edilmez.
 */
export function iptalSonucu(belgeler: Belge[]): { tamam: boolean; suruyor: number; acik: Belge[]; iptal: number } {
  const suruyor = belgeler.filter((b) => b.hal === "IPTAL_SURUYOR").length;
  const acik = belgeler.filter((b) => b.hal === "IPTAL_GEREK" || b.hal === "GONDERIM_SURUYOR" || b.hal === "ESKI" || b.hal === "DOGRULANMALI");
  return { tamam: suruyor === 0 && acik.length === 0, suruyor, acik, iptal: belgeler.filter((b) => b.hal === "IPTAL").length };
}

/**
 * K15: eski programla gönderilmiş belge için ICE cevabının kararı. İptal numarayla gider (`send_edoviz_iptal`), bu yüzden
 * ICE'nin bu ETTN için tuttuğu numara fişteki numarayla aynı değilse hiçbir şey yazılmaz, iptal gönderilmez.
 */
export function eskiBelgeKarari(
  ice: IceBelge,
  belgeNo: string
): { gonderimDurumu: "GONDERILDI" | "IPTAL"; mesaj: string } | { engel: string } {
  const no = temiz(belgeNo);
  if (ice.durum === "YOK") {
    return { engel: `${no}: bu ETTN ile belge bulunamadı (başka entegratörle gönderilmiş ya da hiç gönderilmemiş olabilir); iptal buradan gönderilemez.` };
  }
  const iceNo = temiz(ice.belgeNo);
  if (!iceNo) return { engel: `${no}: belge numarası alınamadı; iptal numarayla gittiği için gönderilmedi.` };
  if (iceNo.toUpperCase() !== no.toUpperCase()) {
    return { engel: `${no}: GİB'de bu ETTN'nin numarası ${iceNo}; fişteki numarayla uyuşmuyor, iptal gönderilmedi.` };
  }
  return ice.durum === "IPTAL"
    ? { gonderimDurumu: "IPTAL", mesaj: "Eski programla gönderilmiş; GİB'de zaten iptal edilmiş (ETTN ile doğrulandı)." }
    : { gonderimDurumu: "GONDERILDI", mesaj: "Eski programla gönderilmiş; GİB'de ETTN ile doğrulandı." };
}

export class DovizFisIptalService {
  /** Fişin satır belgeleri ve e-Döviz durumları (Kaynak listesiyle aynı eşleme: numara ya da ETTN) */
  static async belgeler(fisId: number, ctx?: DbContext): Promise<Belge[]> {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    const var_ = (
      await pool.request().query(`SELECT
        CASE WHEN OBJECT_ID('dbo.VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI','V') IS NULL THEN 0 ELSE 1 END AS V,
        CASE WHEN OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') IS NULL THEN 0 ELSE 1 END AS G,
        CASE WHEN OBJECT_ID('dbo.TODVZ_EBELGE_KAYNAK','U') IS NULL THEN 0 ELSE 1 END AS K`)
    ).recordset[0];
    if (!Number(var_?.V)) return []; // e-Döviz görünümü yok: bu veritabanında e-Döviz akışı yok
    const giden = Number(var_.G)
      ? `OUTER APPLY (SELECT TOP 1 G.UUID, G.GONDERIM_DURUMU, G.ICE_RESPONSE_MESAJ FROM dbo.TODVZ_EBELGE_GIDEN G
           WHERE G.BELGE_TURU='EDoviz' AND (G.BELGE_NO=RTRIM(D.BELGE_NO) OR G.UUID=NULLIF(RTRIM(D.ETTN),''))
           ORDER BY G.OLUSTURMA_TARIHI DESC) G`
      : `OUTER APPLY (SELECT CAST(NULL AS varchar(60)) UUID, CAST(NULL AS varchar(20)) GONDERIM_DURUMU, CAST(NULL AS nvarchar(1000)) ICE_RESPONSE_MESAJ) G`;
    const kaynak = Number(var_.K)
      ? `OUTER APPLY (SELECT TOP 1 R.ANAHTAR, R.DURUM, R.HATA FROM dbo.TODVZ_EBELGE_KAYNAK R
           WHERE (D.ARBITRAJ=0 AND R.ANAHTAR=CONCAT('99:',D.BELGE_ID,':',D.FIS_TIPI)) OR R.ANAHTAR=CONCAT('99:',D.BELGE_ID,':',D.FIS_TIPI,':',RTRIM(D.BELGE_NO))
           ORDER BY CASE WHEN R.DURUM='HATA' THEN 1 ELSE 0 END, R.TARIH DESC) R`
      : `OUTER APPLY (SELECT CAST(NULL AS varchar(80)) ANAHTAR, CAST(NULL AS varchar(30)) DURUM, CAST(NULL AS nvarchar(2000)) HATA) R`;
    // Arbitraj karşı bacağı fişin ek e-Döviz belgesidir (docs/ARBITRAJ_EBELGE_RAPOR.md A8): fiş iptalinde onun da iptali gider
    const dovizKaynagi = dovizBelgeKaynagiSql(await arbitrajTablosuVar(pool));
    const r = await pool.request().input("id", sql.Int, fisId).query(`
      SELECT RTRIM(D.BELGE_NO) AS BELGE_NO, ISNULL(D.E_BELGE_DURUMU,0) AS ESKI_DURUM,
             G.UUID, G.GONDERIM_DURUMU, G.ICE_RESPONSE_MESAJ, R.DURUM AS KAYNAK_DURUM, R.HATA AS KAYNAK_HATA,
             RTRIM(D.ETTN) AS ETTN, D.FIS_TIPI, D.TARIH, RTRIM(D.UNVAN) AS UNVAN, R.ANAHTAR AS KAYNAK_ANAHTARI
      FROM ${dovizKaynagi} D ${giden} ${kaynak}
      WHERE D.BELGE_ID=@id
      ORDER BY D.BELGE_NO`);
    return (r.recordset || []).map((x: any) => ({
      belgeNo: temiz(x.BELGE_NO),
      uuid: temiz(x.UUID) || null,
      giden: temiz(x.GONDERIM_DURUMU) || null,
      mesaj: temiz(x.ICE_RESPONSE_MESAJ || x.KAYNAK_HATA),
      hal: belgeHali(x),
      ettn: temiz(x.ETTN),
      fisTipi: Number(x.FIS_TIPI),
      tarih: x.TARIH instanceof Date ? x.TARIH : x.TARIH ? new Date(x.TARIH) : null,
      unvan: temiz(x.UNVAN),
      kaynakAnahtari: temiz(x.KAYNAK_ANAHTARI) || null,
    }));
  }

  /** Fişi değiştirmeyi engelleyen e-Döviz iptal durumu; tablo / görünüm yoksa yok */
  static async kilit(fisId: number, ctx?: DbContext, fisIptal?: boolean): Promise<FisIptalKilidi> {
    const belgeler = await this.belgeler(fisId, ctx).catch((e) => {
      if (tabloYok(e)) return [] as Belge[];
      throw e;
    });
    if (belgeler.some((b) => b.hal === "IPTAL_SURUYOR")) return "IPTAL_EDILIYOR";
    if (belgeler.some((b) => b.giden === "IPTAL_BELIRSIZ")) return "IPTAL_BELIRSIZ";
    if (!fisIptal && belgeler.some((b) => b.hal === "IPTAL")) return "KISMI";
    return null;
  }

  /** Y3: iptal edilmiş ya da e-Döviz iptali sürmekte olan fiş kaydedilemez (ekran kilidinin sunucu karşılığı) */
  static async kayitEngeli(fisId: number | null | undefined, ctx?: DbContext): Promise<void> {
    if (!fisId || !Number.isFinite(Number(fisId))) return;
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    const r = await pool.request().input("ID", sql.Int, Number(fisId)).query(`SELECT ISNULL(IPTAL,0) AS IPTAL FROM dbo.TODVZ_FIS WHERE FIS_ID=@ID`);
    if (!r.recordset.length) return;
    if (Number(r.recordset[0].IPTAL) === 1) throw ApiError.badRequest("Bu döviz fişi iptal edilmiş; değiştirilemez.");
    const k = await this.kilit(Number(fisId), ctx, false);
    if (k === "IPTAL_EDILIYOR") throw ApiError.conflict("Fişin e-Döviz iptal bildirimi sürüyor; sonuç gelene kadar fiş değiştirilemez.");
    if (k === "IPTAL_BELIRSIZ") throw ApiError.conflict("Fişin e-Döviz iptal sonucu alınamadı; fiş değiştirilemez. İptal Et ile yeniden deneyin.");
    if (k === "KISMI") throw ApiError.conflict("Fişin bazı e-Döviz belgeleri GİB'de iptal edildi; fiş değiştirilemez. İptal Et ile kalan belgeleri iptal edin.");
  }

  /**
   * Fişi iptal eder (K3). Dönen model fişin son hâli + `ebelgeIptal` (ICE tarafının sonucu).
   * Ret ya da engelde hata fırlatır; fiş değişmez.
   */
  static async iptalEt(fisId: number, ctx: DbContext | undefined, kullaniciId: number): Promise<(DovizFisModel & { ebelgeIptal: EbelgeIptalOzeti }) | null> {
    if (!fisId || isNaN(fisId)) throw ApiError.badRequest("İptal edilecek Fiş ID belirtilmelidir.");
    return fisKilidiyle(ctx, fisId, async () => {
      const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
      const f = await pool.request().input("ID", sql.Int, fisId).query(`SELECT ISNULL(IPTAL,0) AS IPTAL FROM dbo.TODVZ_FIS WHERE FIS_ID=@ID`);
      if (!f.recordset.length) throw ApiError.notFound("Döviz fişi bulunamadı.");
      // Zaten iptal: Yusuf'un iptalEt'i kendi mesajını verir (ICE tarafı kalan iş varsa Kaynak'tan gönderilir)
      if (Number(f.recordset[0].IPTAL) === 1) return this.fisiIptalEt(fisId, ctx, kullaniciId, { durum: "YOK", mesaj: "", belgeSayisi: 0 });

      let belgeler = await this.belgeler(fisId, ctx);
      const engel = (hal: BelgeHali) => belgeler.filter((b) => b.hal === hal).map((b) => b.belgeNo).join(", ");
      if (engel("GONDERIM_SURUYOR")) {
        throw ApiError.conflict(`Fişin e-Döviz gönderimi sürüyor (${engel("GONDERIM_SURUYOR")}); sonuç kesinleşince yeniden İptal Et'e basın.`);
      }
      if (engel("IPTAL_SURUYOR")) throw ApiError.conflict(`Fişin e-Döviz iptal bildirimi zaten sürüyor (${engel("IPTAL_SURUYOR")}).`);
      if (engel("DOGRULANMALI")) {
        throw ApiError.conflict(`e-Döviz gönderim sonucu doğrulanmamış belge var (${engel("DOGRULANMALI")}); e-Belge › Kaynak ekranından kontrol edin. Fiş iptal edilmedi.`);
      }
      if (engel("ESKI")) {
        // K15: eski programla gönderilmiş belge ETTN ile ICE'ye sorulur; doğrulananın giden kaydı açılır, aynı yoldan iptal edilir
        const engeller = await this.eskiBelgeleriDogrula(fisId, belgeler, ctx, kullaniciId);
        belgeler = await this.belgeler(fisId, ctx);
        if (engeller.length || engel("ESKI")) {
          throw ApiError.conflict(
            `Eski programla gönderilmiş e-Döviz belgesi GİB'de doğrulanamadı; fiş iptal edilmedi. ${
              engeller.join(" | ") || `${engel("ESKI")}: numara giden kutusunda başka bir kayıtla duruyor; giden kutusunu kontrol edin.`
            }`
          );
        }
      }

      const gidecek = belgeler.filter((b) => b.hal === "IPTAL_GEREK" && b.uuid);
      if (!gidecek.length) {
        // Hiç gönderilmemiş (ya da belgeleri zaten iptal edilmiş) fiş: yalnız programda iptal. Gönderilmemiş numaralar
        // Kaynak listesinde "İptal — gönderilecek" görünür (K2).
        const bekleyen = belgeler.filter((b) => b.hal === "GONDERILMEDI").length;
        const zatenIptal = belgeler.filter((b) => b.hal === "IPTAL").length;
        return this.fisiIptalEt(fisId, ctx, kullaniciId, {
          durum: "YOK",
          mesaj: bekleyen
            ? `Fiş iptal edildi. e-Döviz ${bekleyen === 1 ? "belgesi" : `belgeleri (${bekleyen})`} gönderilmemişti; e-Belge › Kaynak ekranında "İptal — gönderilecek" olarak görünür, Gönder ile GİB'e gönderilip iptal edilir.`
            : zatenIptal
              ? "Fiş iptal edildi; e-Döviz belgesi GİB'de zaten iptal edilmişti."
              : "Fiş iptal edildi.",
          belgeSayisi: 0,
        });
      }

      // Önce ICE (K3): her belgenin iptali kuyruğa; iptal günü bugün (K4, gönderilmiş fiş), Türkiye yerel saatiyle (R1)
      const iptalTarihiIce = edovizIptalTarihi();
      const fisIptal: FisIptali = { tur: "doviz", fisId, kullaniciId };
      const kullanici = String(kullaniciId);
      const hatalar = new Map<string, string>();
      await Promise.all(
        gidecek.map(async (b) => {
          try {
            const kayit = await EbelgeSqlRepository.getGiden(b.uuid!, ctx);
            if (!kayit) throw ApiError.notFound("Giden kaydı bulunamadı.");
            await EbelgeService.iptalKuyrugu(kayit, new Date(), kullanici, ctx, {
              iptalTarihiIce,
              fisIptal,
              beklenen: kayit.gonderimDurumu === "IPTAL_BELIRSIZ" ? "IPTAL_BELIRSIZ" : "GONDERILDI",
            });
          } catch (e: any) {
            hatalar.set(b.belgeNo, temiz(e?.message) || "İptal bildirimi kabul edilmedi.");
          }
        })
      );

      const son = await this.belgeler(fisId, ctx);
      const s = iptalSonucu(son);
      if (s.tamam) {
        return this.fisiIptalEt(fisId, ctx, kullaniciId, {
          durum: "IPTAL",
          mesaj: `Fiş iptal edildi; ${gidecek.length === 1 ? "e-Döviz belgesinin" : `${gidecek.length} e-Döviz belgesinin`} iptali GİB'e bildirildi ve kabul edildi.`,
          belgeSayisi: gidecek.length,
        });
      }
      const retler = s.acik.filter((b) => b.hal === "IPTAL_GEREK");
      if (retler.length && !s.suruyor) {
        const ayrinti = retler.map((b) => `${b.belgeNo}: ${hatalar.get(b.belgeNo) || b.mesaj || "GİB iptali kabul etmedi."}`).join(" | ");
        const kismi = s.iptal ? ` ${s.iptal} belgenin iptali kabul edildi; kalanlar için yeniden İptal Et'e basın (fiş o zamana kadar değiştirilemez).` : "";
        throw ApiError.badRequest(`e-Döviz iptal bildirimi kabul edilmedi, fiş iptal edilmedi. ${ayrinti}.${kismi}`);
      }
      const model = await DovizFisSqlRepository.findById(fisId, ctx);
      if (!model) return null;
      const retYazisi = retler.length
        ? ` Reddedilen: ${retler.map((b) => `${b.belgeNo} (${hatalar.get(b.belgeNo) || b.mesaj})`).join(", ")}.`
        : "";
      return {
        ...model,
        ebelgeIptal: {
          durum: "IPTAL_EDILIYOR",
          mesaj: `e-Döviz iptal bildirimi GİB'e gönderildi, sonucu bekleniyor. Kabul edilince fiş kendiliğinden iptal edilir; o zamana kadar fiş değiştirilemez.${retYazisi}`,
          belgeSayisi: gidecek.length,
        },
      };
    });
  }

  /**
   * K15: bu programın giden kaydı olmayan (eski programla / veri aktarımıyla gönderilmiş) belgeler ETTN ile ICE'ye sorulur.
   * ICE tanıyor ve numara fişteki numarayla aynıysa giden kaydı açılır (açık → GONDERILDI, iptal edilmiş → IPTAL); sonra
   * iptal her zamanki kuyruktan gider. ICE tanımıyorsa, numara tutmuyorsa ya da sorulamadıysa hiçbir şey yazılmaz; dönen
   * engel yazıları kullanıcıya gösterilir. Aynı anda iki işlem bağlamaya çalışırsa numara kilidi (UX_..._NUMARA) birini durdurur.
   * Aynı numara fişin birden çok satırında (farklı ETTN) görünüyorsa ICE'ye hiç sorulmaz: iptal numarayla gider ve aynı
   * numaralı belgelerden yalnız birini kapatır (R11); öteki ICE'de açık kalırken fiş iptal görünürdü.
   */
  private static async eskiBelgeleriDogrula(fisId: number, tum: Belge[], ctx: DbContext | undefined, kullaniciId: number): Promise<string[]> {
    const engeller: string[] = [];
    const numaraSayisi = new Map<string, number>();
    for (const x of tum) numaraSayisi.set(x.belgeNo.toUpperCase(), (numaraSayisi.get(x.belgeNo.toUpperCase()) || 0) + 1);
    let config: Awaited<ReturnType<typeof EbelgeSqlRepository.getConnectionConfig>> | null = null;
    for (const b of tum.filter((x) => x.hal === "ESKI")) {
      if (!b.ettn) {
        engeller.push(`${b.belgeNo}: fiş satırında ETTN yok; GİB'e sorulamıyor.`);
        continue;
      }
      if ((numaraSayisi.get(b.belgeNo.toUpperCase()) || 0) > 1) {
        engeller.push(`${b.belgeNo}: aynı numara fişin birden çok satırında (farklı ETTN); iptal numarayla gittiği için buradan iptal edilemez, entegratör portalından kontrol edin.`);
        continue;
      }
      if (!config) {
        try {
          config = await EbelgeSqlRepository.getConnectionConfig(ctx);
        } catch (e: any) {
          engeller.push(`e-Belge bağlantı bilgisi alınamadı: ${temiz(e?.message) || "bilinmeyen hata"}`);
          break;
        }
      }
      let ice: IceBelge;
      try {
        ice = await KUYRUK_ICE.edovizBelgeDurumu(config, b.ettn);
      } catch (e: any) {
        engeller.push(`${b.belgeNo}: GİB'e sorulamadı (${temiz(e?.message) || "bağlantı hatası"}); biraz sonra yeniden İptal Et'e basın.`);
        continue;
      }
      await EbelgeSqlRepository.writeLog(
        {
          metod: "Get_EDoviz_Status",
          yon: "GIDEN",
          basarili: ice.durum !== "YOK",
          kullanici: String(kullaniciId),
          ilgiliUuid: b.ettn,
          istekOzet: `eski gönderim doğrulaması belgeNo=${b.belgeNo}`,
          cevapOzet: `${ice.durum} ${ice.belgeNo}`.trim(),
        },
        ctx
      ).catch(() => undefined);
      const karar = eskiBelgeKarari(ice, b.belgeNo);
      if ("engel" in karar) {
        engeller.push(karar.engel);
        continue;
      }
      // Kaynak kaydı varsa onun anahtarı (eski biçim fiş:tip olabilir), yoksa bugünkü biçim: kuyruk sonucu buraya yazar
      const anahtar = b.kaynakAnahtari || kaynakAnahtar({ evrakTuru: 99, belgeId: fisId, belgeTuru: Number(b.fisTipi) || 0, belgeNo: b.belgeNo });
      try {
        await EbelgeSqlRepository.insertGiden(
          {
            uuid: b.ettn,
            belgeNo: b.belgeNo,
            belgeTuru: "EDoviz",
            taslakMi: false,
            aliciUnvan: b.unvan || null,
            duzenlemeTarihi: b.tarih ?? null,
            gonderimDurumu: karar.gonderimDurumu,
            iceResponseMesaj: karar.mesaj,
            kaynakFisId: anahtar,
            olusturan: String(kullaniciId),
            gonderen: "eski program",
          },
          ctx
        );
      } catch (e: any) {
        // Numara / ETTN zaten giden kutusunda (aynı anda başka bir işlem bağladı): çağıran yeniden okur, ESKI kaldıysa durur
        if (e?.statusCode !== 409) throw e;
        continue;
      }
      if (karar.gonderimDurumu === "IPTAL") {
        const k = kaynakKimlikCoz(anahtar);
        if (k) await EbelgeKaynakRepository.sonuc(k, "IPTAL", karar.mesaj, ctx).catch(() => undefined);
      }
    }
    return engeller;
  }

  /**
   * Kuyruk bir belgenin iptalini kesinleştirdi (giden IPTAL). Fişin bütün gönderilmiş belgeleri iptal edildiyse fiş
   * iptali tamamlanır; değilse (diğer belge sürüyor / reddedildi) beklenir.
   */
  static async kuyrukSonrasi(ctx: DbContext | undefined, f: FisIptali): Promise<void> {
    await fisKilidiyle(ctx, f.fisId, async () => {
      const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
      const r = await pool.request().input("ID", sql.Int, f.fisId).query(`SELECT ISNULL(IPTAL,0) AS IPTAL FROM dbo.TODVZ_FIS WHERE FIS_ID=@ID`);
      if (!r.recordset.length || Number(r.recordset[0].IPTAL) === 1) return;
      if (!iptalSonucu(await this.belgeler(f.fisId, ctx)).tamam) return;
      await this.fisiIptalEt(f.fisId, ctx, f.kullaniciId, { durum: "IPTAL", mesaj: "", belgeSayisi: 0 });
      logger.info(`Döviz fişi ${f.fisId}: e-Döviz iptali kabul edildi, fiş iptal edildi.`);
    });
  }

  /** Yusuf'un iptalEt'i (vezne geri alınır) + iz kaydı. Arka planda tamamlanan iptalde vezne ekranı da yenilensin. */
  private static async fisiIptalEt(fisId: number, ctx: DbContext | undefined, kullaniciId: number, ebelgeIptal: EbelgeIptalOzeti) {
    let model: DovizFisModel | null;
    try {
      model = await DovizFisSqlRepository.iptalEt(fisId, ctx, kullaniciId);
    } catch (e: any) {
      // İki yol (ekran + kuyruk) aynı anda tamamladıysa ikincisi "zaten iptal" alır; ICE tarafı kabul edilmişse sorun yok
      if (ebelgeIptal.durum === "IPTAL" && e?.statusCode === 400 && /zaten iptal/i.test(String(e?.message))) {
        model = await DovizFisSqlRepository.findById(fisId, ctx);
      } else throw e;
    }
    await this.izYaz(fisId, kullaniciId, ctx);
    notifyVezneBakiyeDegisti({ type: "doviz_iptal", id: fisId });
    return model ? { ...model, ebelgeIptal } : null;
  }

  /**
   * İptal izi (K13, Y6): eski `SODVZ_FIS_SIL @IPTAL_ET=1` gibi satır başına TODVZ_LOG_FIS ISLEM=3, eski değerler O_ alanlarında
   * (yerel denemeyle aynı alanlar, 03.12.2026). Fiş başına bir kez; iz yazılamazsa iptal geri alınmaz, yalnız uyarı.
   */
  private static async izYaz(fisId: number, kullaniciId: number, ctx?: DbContext): Promise<void> {
    try {
      const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
      await pool.request().input("ID", sql.Int, fisId).input("K", sql.Int, kullaniciId || 1).query(`
        IF OBJECT_ID('dbo.TODVZ_LOG_FIS','U') IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_LOG_FIS WITH (UPDLOCK, HOLDLOCK) WHERE FIS_ID=@ID AND ISLEM=3)
          INSERT INTO dbo.TODVZ_LOG_FIS (ZAMAN, KULLANICI_ID, ISLEM, FIS_ID, VEZNE_ID, O_SERI_NO, O_BELGE_NO, O_FIS_ZAMANI,
            O_ISTATISTIK_ID, O_TIP, O_KUR_TURU, O_FIS_BANKA_HESABI_ID, SATIR_NO, O_PARA_ID, O_MIKTAR, O_KUR, O_KOMISYON, O_BMV,
            O_SATIR_BANKA_HESABI_ID, O_SATIR_SERI_NO, O_SATIR_BELGE_NO)
          SELECT GETDATE(), @K, 3, F.FIS_ID, ISNULL(F.VEZNE_ID,0), F.SERI_NO, F.BELGE_NO, F.ZAMAN,
            F.ISTATISTIK_ID, F.TIP, F.KUR_TURU, F.BANKA_HESABI_ID, S.SATIR_NO, S.PARA_ID, S.MIKTAR, S.KUR, S.KOMISYON, S.BMV,
            S.BANKA_HESABI_ID, S.SERI_NO, S.BELGE_NO
          FROM dbo.TODVZ_FIS F JOIN dbo.TODVZ_FIS_SATIRI S ON S.FIS_ID=F.FIS_ID
          WHERE F.FIS_ID=@ID AND ISNULL(F.IPTAL,0)=1;`);
    } catch (e: any) {
      logger.warn(`Döviz fişi ${fisId} iptal izi yazılamadı:`, e?.message || e);
    }
  }
}
