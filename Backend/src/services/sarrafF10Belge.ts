import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { ApiError } from "../utils/ApiError.js";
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

/**
 * Sarraf'ta gayri resmi fiş kapalı (docs/EBELGE_HATADA_DURMA_VE_NUMARA.md G-S, 16.12): kayıt yordamı Fiş Dizayn Tipi 1 fişe de e-Arşiv
 * (satış) / e-Gider (alış) numaratöründen numara veriyor, fiş GİB'e gitmediği için seride numara atlıyordu (N1). Sarraf fişi ekranının
 * F1 / F10'u, Hızlı Satış (Sarraf) ve mobil onay bu iki kayıt işlevinden geçer; Döviz / Perakende / Ticari'nin gayri resmi fişi değişmez.
 * Kayıtlı gayri resmi fiş açılır, silinir, iptal edilir; yeniden kaydı için resmi istatistik seçilmelidir.
 */
async function sarrafGayriResmiEngeli(dto: SaveSarrafFisDto, ctx?: Baglam): Promise<void> {
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const r = await pool.request()
    .input("id", sql.Int, Number(dto.istatistikId) || null)
    .input("kod", sql.VarChar(50), String(dto.istatistikKodu || "").trim() || null)
    .query(`SELECT TOP 1 ISNULL(FIS_DIZAYN_TIPI,0) D, RTRIM(KOD) KOD FROM dbo.TODVZ_ISTATISTIK
      WHERE ISTATISTIK_ID=@id OR (@id IS NULL AND LTRIM(RTRIM(KOD))=@kod)`);
  const ist = r.recordset[0];
  if (Number(ist?.D) !== GAYRI_RESMI_DIZAYN_TIPI) return;
  throw ApiError.badRequest(`Sarraf fişinde gayri resmi istatistik kullanılamaz (${String(ist?.KOD || dto.istatistikKodu || "").trim() || "seçilen istatistik"}: Fiş Dizayn Tipi 1). `
    + "Resmi bir istatistik kodu seçip yeniden kaydedin; fiş kaydedilmedi, numara harcanmadı.");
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
 * Sarraf fişi ekranının F1'i, Hızlı Satış ve mobil onay sarrafF1BelgeTuruKaydet'i kullanır; bu yalnız onun eski yoludur.
 */
export function sarrafF1Kaydet(dto: SaveSarrafFisDto, ctx?: Baglam) {
  return sirayla(ctx, () => SarrafFisSqlRepository.saveFis(dto, ctx));
}

/** Cari kartta e-Fatura posta kutusu yazılı mı (docs/KAYNAK_BELGE_TURU_FILTRE.md B3) */
async function cariEfaturaMi(cariKartId: unknown, ctx?: Baglam): Promise<boolean> {
  const id = Number(cariKartId) || 0;
  if (!id) return false;
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const r = await pool.request().input("id", sql.Int, id)
    .query(`SELECT TOP 1 1 V FROM dbo.TODVZ_CARI_KART WHERE CARI_KART_ID=@id AND NULLIF(RTRIM(E_FATURA_POSTA_KUTUSU),'') IS NOT NULL`);
  return r.recordset.length > 0;
}

/**
 * Fişe kaydedilen Belge Türü'nden alıcının e-Fatura mükellefiyeti (B2, B3): ekrandaki GİB sorgusu mükellefte Belge Türü'nü e-Fatura (1)
 * yapar. Nihai tüketici hiçbir zaman mükellef değildir; e-İrsaliye (2) seçiliyse cari kartın e-Fatura posta kutusuna bakılır.
 * Kaynak listesinin türü (ebelgeKaynak.repository list) aynı kuralla.
 */
export async function kayitliMukellefMi(dto: Pick<SaveSarrafFisDto, "vergiKimlikNo" | "belgeTuru" | "cariKartId">, ctx?: Baglam): Promise<boolean> {
  if (sarrafAliciVkn({ VERGI_KIMLIK_NO: dto.vergiKimlikNo ?? null }) === NIHAI_TUKETICI) return false;
  const belgeTuru = Number(dto.belgeTuru) || 0;
  if (belgeTuru === BELGE_TURU_EFATURA) return true;
  return belgeTuru === BELGE_TURU_EIRSALIYE ? cariEfaturaMi(dto.cariKartId, ctx) : false;
}

const verilenNo = (dto: SaveSarrafFisDto) => dto.resetNumbers ? "" : String(dto.belgeNo || dto.irsaliyeNo || "").trim().toUpperCase();

/** F10 ile F1'in ortak kayıt sonucu: kayıt + fişe yazılan Belge Türü + e-Belge sonucu */
const kaydedici = (dto: SaveSarrafFisDto, ctx?: Baglam) => async (ek: Partial<SaveSarrafFisDto>, eBelge: SarrafF10Sonucu) => {
  const r = await SarrafFisSqlRepository.saveFis({ ...dto, ...ek }, ctx);
  return { ...r, belgeTuru: Number(ek.belgeTuru ?? dto.belgeTuru) || 0, eBelge };
};
const BOS_NUMARA: Partial<SaveSarrafFisDto> = { belgeNo: null, irsaliyeNo: null, fisNo: null };

/**
 * Sarraf fişi ekranının F1'i, Hızlı Satış ve mobil onay (docs/KAYNAK_BELGE_TURU_FILTRE.md B6): belge no, fişteki Belge Türü'ne göre (GİB sorgusunun
 * kayıtlı sonucu) F10 ile aynı seriden ve aynı numara ayırmayla verilir; canlı mükellef sorgusu yapılmaz. Kaynak listesinde görünen numara
 * gönderimde değişmez. Eski yol (kayıt yordamının numarası) kalır: e-Belge bağlantısı olmayan ya da entegratörü
 * kurulu olmayan firma, belge no'su boş kaydedilmiş fişin düzeltmesi (saveFis boş bırakır).
 */
export async function sarrafF1BelgeTuruKaydet(dto: SaveSarrafFisDto, ctx?: Baglam) {
  const verilen = verilenNo(dto);
  await sarrafGayriResmiEngeli(dto, ctx);
  const baglanti = await EbelgeSqlRepository.getConnectionConfig(ctx).catch(() => null);
  if (!baglanti) return sarrafF1Kaydet(dto, ctx);
  if (!verilen && Number(dto.sarrafFisiId) > 0 && !dto.resetNumbers) {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    const k = await pool.request().input("id", sql.Int, Number(dto.sarrafFisiId))
      .query(`SELECT RTRIM(ISNULL(IRSALIYE_NO,'')) B FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID=@id`);
    if (k.recordset.length > 0 && !k.recordset[0].B) return sarrafF1Kaydet(dto, ctx);
  }
  return mukellefiyeteGoreKaydet(dto, verilen, await kayitliMukellefMi(dto, ctx), kaydedici(dto, ctx), ctx);
}

export async function sarrafF10Kaydet(dto: SaveSarrafFisDto, kullanici: string, ctx?: Baglam) {
  const verilen = verilenNo(dto);
  const kaydet = kaydedici(dto, ctx);
  const bos = BOS_NUMARA;
  await sarrafGayriResmiEngeli(dto, ctx);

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
  return mukellefiyeteGoreKaydet(dto, verilen, mukellef, kaydet, ctx);
}

/** F10 ve F1'in ortak numara adımı: mükellefiyet bilindikten sonra (F10 canlı sorgu, F1 fişteki Belge Türü) */
async function mukellefiyeteGoreKaydet(dto: SaveSarrafFisDto, verilen: string, mukellef: boolean,
  kaydet: ReturnType<typeof kaydedici>, ctx?: Baglam) {
  const alis = Number(dto.tip) === 0;
  const bos = BOS_NUMARA;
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
