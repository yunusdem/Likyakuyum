import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { GAYRI_RESMI_DIZAYN_TIPI } from "../models/ebelgeKaynak.repository.js";
import { SeriBelgeTuru, sarrafNumarasiAyir, sarrafNumarasiGeriVer } from "../models/ebelgeNumarator.js";
import { EbelgeSeriRepository } from "../models/ebelgeSeri.repository.js";
import { EbelgeSqlRepository } from "../models/ebelgeSql.repository.js";
import { SarrafFisSqlRepository, SaveSarrafFisDto } from "../models/sarrafFisSql.repository.js";
import { FATURA_NO_BICIMI } from "../utils/faturaNo.utils.js";
import { logger } from "../utils/logger.js";
import { NIHAI_TUKETICI, VARSAYILAN_ON_EK } from "./ebelgePerakende.js";
import { sarrafAliciVkn } from "./ebelgeSarraf.js";
import { EbelgeService } from "./ebelge.service.js";

/**
 * Sarraf fişinde F10 (docs/NUMARATOR_YOL_HARITASI.md §5b): alıcının e-Fatura mükellefiyeti sorulur, belge no doğru serinin asıl
 * numarası olur. Yalnız Sarraf fişi ekranının F10'u kullanır (F1, Hızlı Satış, e-Banka değişmez).
 */
type Baglam = { dbServer?: string; dbName?: string };

/** Fişin ekranda gösterilecek e-Belge sonucu */
export interface SarrafF10Sonucu {
  /** Numaranın verildiği tür; null → belge no verilmedi (alışta mükellef, sorgu yapılamadı) ya da gayri resmi fiş */
  tur: SeriBelgeTuru | null;
  uyari?: string;
}

/** TODVZ_SARRAF_FISI.BELGE_TURU */
const BELGE_TURU_EFATURA = 1;
const BELGE_TURU_EIRSALIYE = 2;

const SORGU_SURESI_MS = 15_000;
const SON_NO_SURESI_MS = 10_000;

export const sureli = async <T>(is: Promise<T>, ms: number): Promise<T> => {
  let z: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([is, new Promise<never>((_, ret) => { z = setTimeout(() => ret(new Error("zaman aşımı")), ms); })]);
  } finally {
    clearTimeout(z);
  }
};

/**
 * Numaratör tanımlı değilken ayrılan numara ancak fiş kaydedilince görünür: aynı firmada F10 kayıtları sıraya girer. Shift+F2
 * silmesinin numara kaydırması da bu sırada çalışır (docs/NUMARATOR_YOL_HARITASI.md §5d): ayrılıp henüz yazılmamış numara kaçmasın.
 */
const siralar = new Map<string, Promise<unknown>>();
export async function sirayla<T>(ctx: Baglam | undefined, is: () => Promise<T>): Promise<T> {
  const anahtar = `${ctx?.dbServer || ""}|${ctx?.dbName || ""}`.toLowerCase();
  const onceki = siralar.get(anahtar) ?? Promise.resolve();
  const bu = onceki.then(is, is);
  const kuyruk = bu.catch(() => undefined);
  siralar.set(anahtar, kuyruk);
  try {
    return await bu;
  } finally {
    if (siralar.get(anahtar) === kuyruk) siralar.delete(anahtar);
  }
}

async function gayriResmiMi(dto: SaveSarrafFisDto, ctx?: Baglam): Promise<boolean> {
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const r = await pool.request()
    .input("id", sql.Int, Number(dto.istatistikId) || null)
    .input("kod", sql.VarChar(50), String(dto.istatistikKodu || "").trim() || null)
    .query(`SELECT TOP 1 ISNULL(FIS_DIZAYN_TIPI,0) D FROM dbo.TODVZ_ISTATISTIK
      WHERE ISTATISTIK_ID=@id OR (@id IS NULL AND LTRIM(RTRIM(KOD))=@kod)`);
  return Number(r.recordset[0]?.D) === GAYRI_RESMI_DIZAYN_TIPI;
}

/** Türün geçerli serisi (Numaratörler → e-Belge Ayarları → varsayılan ön ek) */
async function seriBul(tur: SeriBelgeTuru, ctx?: Baglam): Promise<string> {
  const liste = await EbelgeSeriRepository.gecerli(tur, ctx);
  const seri = String((liste.find((s) => s.varsayilan) || liste[0])?.seri || "").trim().toUpperCase();
  return /^[A-Z0-9]{3}$/.test(seri) ? seri : VARSAYILAN_ON_EK[tur];
}

/** Numara programın kendi e-Belge serilerinden mi (müşterinin elle yazılmış fatura numarası değil) */
async function kendiSerimizden(no: string, turler: SeriBelgeTuru[], ctx?: Baglam): Promise<boolean> {
  if (/^D[AS]B\d+$/.test(no)) return true; // numaratör yokken kayıt yordamının verdiği numara
  if (!FATURA_NO_BICIMI.test(no)) return false;
  for (const t of turler) if (no.startsWith(await seriBul(t, ctx))) return true;
  return false;
}

const fisYili = (tarih: unknown): number => {
  const m = /^(\d{4})-\d{2}-\d{2}/.exec(String(tarih ?? ""));
  return m ? Number(m[1]) : Number(new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }).slice(0, 4));
};

/**
 * F1 kaydı (e-Belge sorgusuz): belge no'yu eski numaratör yordamından alır ve fişi ayrı adımda yazar; arada Shift+F2 silmesi numaraları
 * kaydırırsa aynı numara iki fişe düşebilir. F10 ve silmeyle aynı sırada çalışır (docs/NUMARATOR_YOL_HARITASI.md §5d).
 */
export function sarrafF1Kaydet(dto: SaveSarrafFisDto, ctx?: Baglam) {
  return sirayla(ctx, () => SarrafFisSqlRepository.saveFis(dto, ctx));
}

export async function sarrafF10Kaydet(dto: SaveSarrafFisDto, kullanici: string, ctx?: Baglam) {
  const alis = Number(dto.tip) === 0;
  const verilen = dto.resetNumbers ? "" : String(dto.belgeNo || dto.irsaliyeNo || "").trim().toUpperCase();
  const kaydet = async (ek: Partial<SaveSarrafFisDto>, eBelge: SarrafF10Sonucu) => {
    const r = await SarrafFisSqlRepository.saveFis({ ...dto, ...ek }, ctx);
    return { ...r, belgeTuru: Number(ek.belgeTuru ?? dto.belgeTuru) || 0, eBelge };
  };
  const bos: Partial<SaveSarrafFisDto> = { belgeNo: null, irsaliyeNo: null, fisNo: null };

  if (await gayriResmiMi(dto, ctx)) {
    const eNumara = verilen && (await kendiSerimizden(verilen, ["EFatura", "EArsiv", "EGider", "EIrsaliye"], ctx));
    return kaydet({ ...(eNumara ? bos : {}), gayriResmiNumara: true }, { tur: null });
  }

  // e-Belge bağlantısı olmayan firma: mükellef sorulamaz, kayıt F1 ile aynı
  const baglanti = await EbelgeSqlRepository.getConnectionConfig(ctx).catch(() => null);
  if (!baglanti) return sirayla(ctx, () => kaydet({}, { tur: null })); // F1 ile aynı numara (sarrafF1Kaydet)

  const vkn = sarrafAliciVkn({ VERGI_KIMLIK_NO: dto.vergiKimlikNo ?? null });
  let mukellef = false;
  if (vkn !== NIHAI_TUKETICI) {
    const s = await sureli(EbelgeService.mukellefSorgula(vkn, kullanici, ctx), SORGU_SURESI_MS)
      .catch((e: any) => ({ mukellefMi: false, sorgulanamadi: true, mesaj: String(e?.message || "") }));
    if (s.sorgulanamadi) {
      const uyari = `e-Fatura mükellefi sorgulanamadı${s.mesaj ? ` (${s.mesaj})` : ""}. ${verilen ? "Belge no değiştirilmedi" : "Fiş belge no'suz kaydedildi"}; biraz sonra F10'a yeniden basın.`;
      return kaydet(verilen ? {} : { ...bos, belgeNoBos: true }, { tur: null, uyari });
    }
    mukellef = s.mukellefMi;
  }

  if (alis && mukellef) {
    // Faturayı müşteri keser: gider pusulası numarası harcanmaz, elle yazılmış fatura numarası korunur
    const elle = verilen && !(await kendiSerimizden(verilen, ["EGider"], ctx)) ? verilen : null;
    return kaydet(elle ? { belgeNoKesin: elle } : { ...bos, belgeNoBos: true }, {
      tur: null,
      uyari: `Müşteri e-Fatura mükellefi: gider pusulası kesilmez, faturayı müşteri keser.${elle ? "" : " Gelen faturanın numarasını belge no'ya yazabilirsiniz."}`,
    });
  }

  const tur: SeriBelgeTuru = alis ? "EGider" : mukellef ? "EFatura" : "EArsiv";
  const belgeTuru = alis ? dto.belgeTuru
    : Number(dto.belgeTuru) === BELGE_TURU_EIRSALIYE ? BELGE_TURU_EIRSALIYE
      : mukellef ? BELGE_TURU_EFATURA : 0;
  return sirayla(ctx, async () => {
    const seri = await seriBul(tur, ctx);
    const yil = fisYili(dto.tarih);
    // Entegratördeki son numara alınamazsa yerel sırayla verilir; gönderimdeki denetim yine yapılır
    const iceSon = await sureli(EbelgeService.seriIceSonSira(tur, seri, yil, ctx), SON_NO_SURESI_MS).catch((e: any) => {
      logger.warn(`[Sarraf F10] ICE ${seri} son numarası alınamadı, yerel sırayla devam: ${e?.message}`);
      return 0;
    });
    const { no, ayrildi } = await sarrafNumarasiAyir({ fisId: Number(dto.sarrafFisiId) || null, verilen, belgeTuru: tur, seri, yil, iceSon }, ctx);
    try {
      return await kaydet({ belgeNoKesin: no, belgeTuru }, { tur });
    } catch (e) {
      if (ayrildi) await sarrafNumarasiGeriVer(tur, no, ctx);
      throw e;
    }
  });
}
