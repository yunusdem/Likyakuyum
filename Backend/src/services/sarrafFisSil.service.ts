import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { EVRAK_TURU_SARRAF, gibeGonderildiMi } from "../models/ebelgeGonderimKilidi.js";
import { SeriBelgeTuru, SeriBoslukSonucu, seriBoslugunuKapat } from "../models/ebelgeNumarator.js";
import { EbelgeSeriRepository } from "../models/ebelgeSeri.repository.js";
import { SarrafFisSqlRepository } from "../models/sarrafFisSql.repository.js";
import { ApiError } from "../utils/ApiError.js";
import { FATURA_NO_BICIMI } from "../utils/faturaNo.utils.js";
import { logger } from "../utils/logger.js";
import { EbelgeService } from "./ebelge.service.js";
import { VARSAYILAN_ON_EK } from "./ebelgePerakende.js";
import { hedefteSonrakiNumara } from "./fisAktarim/aktarimNumaraEngeli.js";
import { fisKilidiyle } from "./kuyumFisIptal.service.js";
import { sirayla, sureli } from "./sarrafF10Belge.js";

/**
 * Sarraf fişinde Shift+F2 (docs/NUMARATOR_YOL_HARITASI.md §5d): GİB'e gitmemiş fiş kalıcı silinir, fişin GİB numarası serinin
 * gönderilmemiş fişlerinde kapatılır (sonraki numaralar birer geri kayar). Fişi İptal Et (KuyumFisIptalService) değişmedi.
 */
type Baglam = { dbServer?: string; dbName?: string; firmaId?: number };

export interface SarrafSilmeSonucu {
  /** Silinen fişin belge no'su (yoksa null) */
  belgeNo: string | null;
  /** Fiş daha önce iptal edilmişti: vezneye dokunulmadı */
  iptalFisiydi: boolean;
  iadeBekleyenAdet: number;
  iadeBekleyenTutar: number;
  numara: {
    /** YOK: belge no GİB numarası değil (boş, gayri resmi, F1 numarası, müşterinin fatura no'su); HATA: kaydırma yapılamadı */
    durum: "YOK" | "HATA" | SeriBoslukSonucu;
    kayanlar: { tur: "sarraf" | "fatura"; id: number; eski: string; yeni: string }[];
  };
  /** Ekranda gösterilecek tek satırlık sonuç */
  mesaj: string;
}

const ICE_SURESI_MS = 10_000;
const SERI_TURLERI: SeriBelgeTuru[] = ["EArsiv", "EFatura", "EGider"];

/** Belge no programın e-Arşiv / e-Fatura / e-Gider serilerinden birinden mi; hangisinden (tanımlı seriler önce, sonra varsayılan ön ekler) */
async function seriTuru(no: string, ctx?: Baglam): Promise<SeriBelgeTuru | null> {
  const seri = no.slice(0, 3);
  for (const t of SERI_TURLERI) {
    const liste = await EbelgeSeriRepository.gecerli(t, ctx).catch(() => []);
    if (liste.some((s) => String(s.seri || "").trim().toUpperCase() === seri)) return t;
  }
  return SERI_TURLERI.find((t) => VARSAYILAN_ON_EK[t] === seri) ?? null;
}

/** GİB numarası: 16 hane biçim ve sıranın ilk hanesi 0 (ilk hanesi Fiş Dizayn Tipi olan F1 numarası değil) */
export const gibNumarasiMi = (no: string): boolean => FATURA_NO_BICIMI.test(no) && no[7] === "0";

export function silmeMesaji(s: Pick<SarrafSilmeSonucu, "belgeNo" | "numara" | "iptalFisiydi">, hata?: string): string {
  const bas = s.iptalFisiydi ? "İptal edilmiş fiş silindi." : "Fiş silindi.";
  const k = s.numara.kayanlar;
  switch (s.numara.durum) {
    case "KAYDIRILDI":
      if (!k.length) return `${bas} ${s.belgeNo} numarası sıradaki belgeye verilecek.`;
      return `${bas} GİB'e gitmemiş ${k.length} fişin numarası birer geri kaydı (${k[0].eski} → ${k[0].yeni}${k.length > 1 ? ` … ${k[k.length - 1].eski} → ${k[k.length - 1].yeni}` : ""}).`;
    case "GIB_SIRASI":
      return `${bas} ${s.belgeNo} numarası ya da serinin daha büyük bir numarası GİB'e gönderildiği için numaralar kaydırılmadı; seride boşluk kalır.`;
    case "NUMARA_KULLANIMDA":
      return `${bas} ${s.belgeNo} numarası başka bir fişte de kayıtlı; numaralar kaydırılmadı.`;
    case "AKTARILMIS_FIS":
      return `${bas} Fiş ya da sonraki fişlerden biri Fiş Aktarma Alanı ile ortak numaralı (aktarılmış / aktarımla gelmiş); numaralar kaydırılmadı, seride boşluk kalır.`;
    case "GONDERILMIS_FIS":
      return `${bas} Sonraki fişlerden biri GİB'e gönderilmiş ya da gönderiliyor; numaralar kaydırılmadı, seride boşluk kalır.`;
    case "HATA":
      return `${bas} Ancak sonraki fişlerin numarası kaydırılamadı${hata ? ` (${hata})` : ""}; seride boşluk kalabilir.`;
    default:
      return bas;
  }
}

export class SarrafFisSilService {
  static async sil(fisId: number, ctx: Baglam | undefined, kullaniciId: number): Promise<SarrafSilmeSonucu> {
    if (!Number.isInteger(fisId) || fisId <= 0) throw ApiError.badRequest("Silinecek fiş belirtilmelidir.");
    // Aynı fişte İptal Et ile aynı anda çalışmasın (iptal edilmekte olan fiş vezne iki kez geri alınarak silinmesin)
    return fisKilidiyle(ctx, "sarraf", fisId, async () => {
      const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
      await SarrafFisSqlRepository.ensureSchema(pool);
      const oku = async () => (await pool.request().input("ID", sql.Int, fisId).query(
        `SELECT RTRIM(ISNULL(IRSALIYE_NO, '')) AS NO, CAST(ISNULL(IPTAL, 0) AS INT) AS IPTAL FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID = @ID`
      )).recordset[0] as { NO: string; IPTAL: number } | undefined;
      const gibNumarasi = (f: { NO: string }) => {
        const no = String(f.NO || "").trim().toUpperCase();
        return no && gibNumarasiMi(no) ? no : null;
      };
      // ICE'nin serideki son numarası (alınamazsa yerel kayıtlarla karar verilir; gönderimdeki denetim yine yapılır)
      const iceSonu = (tur: SeriBelgeTuru, no: string) =>
        sureli(EbelgeService.seriIceSonSira(tur, no.slice(0, 3), Number(no.slice(3, 7)), ctx), ICE_SURESI_MS).catch((e: any) => {
          logger.warn(`[Sarraf sil] ICE ${no.slice(0, 7)} son numarası alınamadı, yerel kayıtlarla devam: ${e?.message}`);
          return 0;
        });

      const ilk = await oku();
      if (!ilk) throw ApiError.notFound("Sarraf fişi bulunamadı.");
      const gibeGonderilmisti = await gibeGonderildiMi(pool, EVRAK_TURU_SARRAF, fisId);
      // Seri ve ICE son numarası sıraya girmeden alınır (ICE beklenirken F10'lar durmasın); kaydırma seriyi değil yalnız sırayı değiştirir
      const ilkNo = !gibeGonderilmisti ? gibNumarasi(ilk) : null;
      const ilkTur = ilkNo ? await seriTuru(ilkNo, ctx) : null;
      const ilkDisSon = ilkNo && ilkTur ? await iceSonu(ilkTur, ilkNo) : 0;

      // F10 numara ayırmasıyla aynı sırada: ayrılıp henüz fişe yazılmamış numara kaydırmada atlanmasın
      return sirayla(ctx, async () => {
        // Sıra beklenirken başka bir silme bu fişin numarasını kaydırmış olabilir: numara ve iptal durumu sırada yeniden okunur
        const f = await oku();
        if (!f) throw ApiError.notFound("Sarraf fişi bulunamadı.");
        const iptalFisiydi = Number(f.IPTAL) === 1;
        const belgeNo = String(f.NO || "").trim().toUpperCase() || null;
        const gibNo = gibNumarasi(f);
        const ayniSeri = !!gibNo && !!ilkNo && gibNo.slice(0, 7) === ilkNo.slice(0, 7);
        const tur = !gibNo ? null : ayniSeri ? ilkTur : await seriTuru(gibNo, ctx);
        const disSon = !gibNo || !tur ? 0 : ayniSeri ? ilkDisSon : await iceSonu(tur, gibNo);

        const iade = iptalFisiydi
          ? (await SarrafFisSqlRepository.iptalFisiniSil(fisId, ctx), { iadeBekleyenAdet: 0, iadeBekleyenTutar: 0 })
          : await SarrafFisSqlRepository.deleteFis(fisId, kullaniciId, ctx);
        await yanKayitlariTemizle(pool, fisId);

        const sonuc: SarrafSilmeSonucu = { belgeNo, iptalFisiydi, ...iade, numara: { durum: "YOK", kayanlar: [] }, mesaj: "" };
        let hata: string | undefined;
        // Alan geçişi aktarımı: bu alan fişlerini başka alana aktarıyorsa ve orada serinin bu ya da sonraki numarası varsa kaydırılmaz
        const aktarimEngeli =
          !gibeGonderilmisti && gibNo && tur && ctx?.dbServer && ctx?.dbName
            ? await hedefteSonrakiNumara({ firmaId: ctx.firmaId, dbServer: ctx.dbServer, dbName: ctx.dbName }, gibNo).catch((e: any) => `denetlenemedi: ${e?.message || e}`)
            : null;
        if (aktarimEngeli) {
          sonuc.numara = { durum: "AKTARILMIS_FIS", kayanlar: [] };
          logger.info(`[Sarraf sil] Fiş #${fisId} (${gibNo}) silindi; numara kaydırılmadı: ${aktarimEngeli}.`);
        } else if (!gibeGonderilmisti && gibNo && tur) {
          try {
            const k = await seriBoslugunuKapat(gibNo, disSon, ctx, { tur: "S", id: fisId });
            sonuc.numara = { durum: k.sonuc, kayanlar: k.kayanlar };
            logger.info(`[Sarraf sil] Fiş #${fisId} (${gibNo}) silindi; numara: ${k.sonuc}, GİB son sıra ${k.gibSon}`
              + (k.kayanlar.length ? `, kayanlar: ${k.kayanlar.map((x) => `${x.tur}#${x.id} ${x.eski}→${x.yeni}`).join(", ")}` : ""));
          } catch (e: any) {
            hata = String(e?.message || e);
            sonuc.numara = { durum: "HATA", kayanlar: [] };
            logger.error(`[Sarraf sil] Fiş #${fisId} silindi ama ${gibNo} sonrası numaralar kaydırılamadı:`, e);
          }
        }
        sonuc.mesaj = silmeMesaji(sonuc, hata);
        return sonuc;
      });
    });
  }
}

/**
 * Kayıtta çağrılır (§5d): Shift+F2 silmesi bu fişin numarasını kaydırmış olabilir. Ekranda fiş açıldığında okunan GİB numarası
 * (`kayitliBelgeNo`) kayıtta değişmişse ve kullanıcı numarayı elle değiştirmediyse kayıtlı numara korunur; eski numarayla yeniden
 * kaydedilip başka fişle çakışmasın ya da seride boşluk açmasın. Elle değiştirilmiş numaraya dokunulmaz.
 */
export async function kaydirilmisNumarayiKoru(dto: Record<string, any>, ctx?: Baglam): Promise<void> {
  const acilan = String(dto?.kayitliBelgeNo ?? "").trim().toUpperCase();
  delete dto.kayitliBelgeNo;
  const id = Number(dto?.sarrafFisiId);
  if (!Number.isInteger(id) || id <= 0 || dto.resetNumbers || !gibNumarasiMi(acilan)) return;
  const alanlar = ["belgeNo", "irsaliyeNo", "fisNo"] as const;
  const ekran = String(dto.belgeNo || dto.irsaliyeNo || dto.fisNo || "").trim().toUpperCase();
  if (ekran !== acilan) return;
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const r = await pool.request().input("ID", sql.Int, id)
    .query(`SELECT RTRIM(ISNULL(IRSALIYE_NO, '')) AS NO FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID = @ID`);
  const kayitli = String(r.recordset[0]?.NO || "").trim().toUpperCase();
  if (!gibNumarasiMi(kayitli) || kayitli === acilan) return;
  for (const a of alanlar) if (String(dto[a] || "").trim().toUpperCase() === acilan) dto[a] = kayitli;
  logger.info(`[Sarraf kayıt] Fiş #${id} ekranda ${acilan} ile açıktı, numarası ${kayitli} olarak değişmiş; kayıtlı numara korundu.`);
}

/** Silinen fişin gönderilmemiş / reddedilmiş Kaynak kayıtları ve mobil emir bağı (hata silmeyi geri almaz) */
async function yanKayitlariTemizle(pool: sql.ConnectionPool, fisId: number): Promise<void> {
  await pool.request()
    .input("K", sql.VarChar(60), `${EVRAK_TURU_SARRAF}:${fisId}:%`)
    .input("ID", sql.Int, fisId)
    .query(`
      IF OBJECT_ID('dbo.TODVZ_EBELGE_KAYNAK','U') IS NOT NULL
        EXEC sp_executesql N'DELETE FROM dbo.TODVZ_EBELGE_KAYNAK WHERE ANAHTAR LIKE @K AND DURUM IN (''GONDERILMEDI'', ''HATA'')', N'@K VARCHAR(60)', @K = @K;
      IF OBJECT_ID('dbo.LKY_MOBIL_EMIR','U') IS NOT NULL
        EXEC sp_executesql N'UPDATE dbo.LKY_MOBIL_EMIR SET FIS_ID = NULL WHERE FIS_TURU = ''SARRAF'' AND FIS_ID = @ID', N'@ID INT', @ID = @ID;`)
    .catch((e: any) => logger.warn(`[Sarraf sil] Fiş #${fisId} Kaynak / mobil emir kaydı temizlenemedi: ${e?.message}`));
}
