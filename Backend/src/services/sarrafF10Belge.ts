import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { ApiError } from "../utils/ApiError.js";
import { GAYRI_RESMI_DIZAYN_TIPI } from "../models/ebelgeKaynak.repository.js";
import { SarrafNumaraNedeni, SeriBelgeTuru, sarrafNumarasiAyir } from "../models/ebelgeNumarator.js";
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
 * numarası olur. 17.12.2026'dan beri F1, Hızlı Satış (Sarraf) ve mobil onay da aynı sorguyla numara alır (§5e); e-Banka değişmez.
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
 * Fişin istatistiği gayri resmi mi (Fiş Dizayn Tipi 1)?
 * Gayri resmi Sarraf fişleri ICE mükellefiyet sorgusuna girmez ve resmi e-Fatura / e-Arşiv / e-Gider numaratörlerinden numara harcamaz;
 * kendi ayrı numaratöründen (TUR 37: Sarraf Gayriresmi Alış belge no / TUR 38: Sarraf Gayriresmi Satış belge no) numara alır.
 */
async function sarrafGayriResmiMi(dto: SaveSarrafFisDto, ctx?: Baglam): Promise<boolean> {
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const r = await pool.request()
    .input("id", sql.Int, Number(dto.istatistikId) || null)
    .input("kod", sql.VarChar(50), String(dto.istatistikKodu || "").trim() || null)
    .query(`SELECT TOP 1 ISNULL(FIS_DIZAYN_TIPI,0) D FROM dbo.TODVZ_ISTATISTIK
      WHERE ISTATISTIK_ID=@id OR (@id IS NULL AND LTRIM(RTRIM(KOD))=@kod)`);
  return Number(r.recordset[0]?.D) === GAYRI_RESMI_DIZAYN_TIPI;
}

/**
 * Gayri resmi Sarraf fişi (Fiş Dizayn Tipi 1) kaydı:
 * - ICE'ye sorulmaz, resmi e-Belge serisinden (EFA/EAR/GDR) numara çekilmez.
 * - Belge No resmi e-Belge serilerimizden biriyse temizlenip gayri resmi numaratörden (TUR 37/38) yeni numara verilir.
 */
function gayriResmiSarrafKaydet(dto: SaveSarrafFisDto, verilen: string, kaydet: ReturnType<typeof kaydedici>, ctx?: Baglam) {
  return sirayla(ctx, async () => {
    const kayitli = await kayitliBelgeNo(dto, ctx);
    const resmiSeri = verilen ? await hangiSeri(verilen, ctx) : null;
    const temizVerilen = resmiSeri ? "" : verilen;
    const eski = await eskiNumaraBosKaldi(kayitli, temizVerilen, ctx);
    const ek: Partial<SaveSarrafFisDto> = temizVerilen
      ? { gayriResmiNumara: true, belgeNoKesin: temizVerilen }
      : { ...BOS_NUMARA, gayriResmiNumara: true, belgeNoBos: false };
    return kaydet(ek, eski ? { tur: null, uyari: eski } : { tur: null });
  });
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

/** Numaranın bizim e-Belge serilerimizden hangisinde olduğu (Numaratörler'deki ön ek); serbest numara (müşterinin faturası, DSB…) null */
async function hangiSeri(no: string, ctx?: Baglam): Promise<SeriBelgeTuru | null> {
  if (!FATURA_NO_BICIMI.test(no)) return null;
  for (const t of ["EArsiv", "EFatura", "EGider"] as SeriBelgeTuru[]) if (no.startsWith(await seriBul(t, ctx))) return t;
  return null;
}

/**
 * Belge No'daki numara bizim başka bir türümüzün serisindeyse o tür (docs/NUMARATOR_YOL_HARITASI.md §5g, K1): ör. müşteri e-Fatura mükellefi
 * değil (fiş e-Arşiv) ama numara EFA… Fişin kendi türünün serisindeki ya da serbest numara için null.
 */
async function baskaTurunSerisi(no: string, tur: SeriBelgeTuru, ctx?: Baglam): Promise<SeriBelgeTuru | null> {
  if (!FATURA_NO_BICIMI.test(no) || no.startsWith(await seriBul(tur, ctx))) return null;
  const t = await hangiSeri(no, ctx);
  return t && t !== tur ? t : null;
}

/**
 * Firmanın e-Belge bağlantısı (§5g, K2). YOK: e-Belge hiç kurulmamış (ayar satırı yok ya da servis adresi ve kullanıcı boş) → kayıt yordamının
 * eski numaralaması. OKUNAMADI: kurulu ama kullanılamıyor (pasif, şifre yok / çözülemedi, veritabanı hatası) → mükellefiyet sorulamaz, fiş
 * belge no'suz kaydedilir. Eskiden ikisi de "yok" sayılıyordu: satışta Fiş Dizayn Tipi 0 → numaratör 27, herkese e-Fatura numarası.
 */
type EbelgeBaglantisi = { durum: "VAR" } | { durum: "YOK" | "OKUNAMADI"; hata: unknown; sebep: string };
async function ebelgeBaglantisi(ctx?: Baglam): Promise<EbelgeBaglantisi> {
  try {
    await EbelgeSqlRepository.getConnectionConfig(ctx);
    return { durum: "VAR" };
  } catch (hata: any) {
    const sebep = String(hata?.message || "e-Belge ayarı okunamadı");
    const kayit = await EbelgeSqlRepository.getAyar(ctx).catch(() => undefined);
    if (kayit === null || (kayit && !kayit.servisUrl && !kayit.kullaniciAdi)) return { durum: "YOK", hata, sebep };
    logger.warn(`[Sarraf] e-Belge ayarı okunamadı, fiş belge no'suz kaydedilecek: ${sebep}`);
    return { durum: "OKUNAMADI", hata, sebep };
  }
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

/**
 * Alıcının e-Fatura mükellefiyeti, kayıt anında ICE'den (F10 ve F1; docs/NUMARATOR_YOL_HARITASI.md §5e). Ekrandaki Belge Türü'ne
 * ve cari kartın posta kutusuna bakılmaz: Kaynak gönderimi de ICE'ye sorar, ikisi aynı cevabı alınca numara serisi değişmez.
 * Nihai tüketici sorulmaz. Mükellef çıkan numara 6 saat önbellekte (EbelgeService.mukellefSorgula), değilse her kayıtta sorulur.
 * Sorgu yapılamazsa `sorgulanamadi` ICE'nin / zaman aşımının yazısıdır (boş olabilir): mükellefiyet bilinmiyor.
 */
async function canliMukellefiyet(dto: SaveSarrafFisDto, kullanici: string, ctx?: Baglam): Promise<{ mukellef: boolean; sorgulanamadi: string | null }> {
  const vkn = sarrafAliciVkn({ VERGI_KIMLIK_NO: dto.vergiKimlikNo ?? null });
  if (vkn === NIHAI_TUKETICI) return { mukellef: false, sorgulanamadi: null };
  const s = await sureli(EbelgeService.mukellefSorgula(vkn, kullanici, ctx), SORGU_SURESI_MS)
    .catch((e: any) => ({ mukellefMi: false, sorgulanamadi: true, mesaj: String(e?.message || "") }));
  return s.sorgulanamadi ? { mukellef: false, sorgulanamadi: String(s.mesaj || "") } : { mukellef: Boolean(s.mukellefMi), sorgulanamadi: null };
}

const verilenNo = (dto: SaveSarrafFisDto) => dto.resetNumbers ? "" : String(dto.belgeNo || dto.irsaliyeNo || "").trim().toUpperCase();

/** Düzeltilen fişin kayıtlı belge no'su (boş olabilir); yeni fişte ya da fiş bulunamazsa null */
async function kayitliBelgeNo(dto: SaveSarrafFisDto, ctx?: Baglam): Promise<string | null> {
  const id = Number(dto.sarrafFisiId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const r = await pool.request().input("id", sql.Int, id)
    .query(`SELECT RTRIM(ISNULL(IRSALIYE_NO,'')) B FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID=@id`);
  return r.recordset.length ? String(r.recordset[0].B || "").trim().toUpperCase() : null;
}

const TUR_ADI: Record<SeriBelgeTuru, string> = { EArsiv: "e-Arşiv", EFatura: "e-Fatura", EGider: "e-Gider pusulası", EIrsaliye: "e-İrsaliye" };
const sira9 = (n: number | null) => String(Math.max(0, Number(n) || 0)).padStart(9, "0");

/**
 * Düzeltmede fişin eski GİB numarası başka numarayla değiştiyse (elle taşındı ya da Belge No boşaltıldı) eski numara seride boş kalır;
 * kayıt yapılır, uyarıda söylenir (docs/NUMARATOR_YOL_HARITASI.md §5f, karar F3). Müşterinin kendi fatura numarası boşluk sayılmaz.
 */
async function eskiNumaraBosKaldi(kayitli: string | null, yeni: string, ctx?: Baglam): Promise<string> {
  if (!kayitli || kayitli === yeni || !FATURA_NO_BICIMI.test(kayitli)) return "";
  if (!(await kendiSerimizden(kayitli, ["EArsiv", "EFatura", "EGider"], ctx))) return "";
  return `Fişin eski numarası ${kayitli} seride boş kaldı.`;
}

/** Düzeltmede numaranın korunamama sebebi, kullanıcının okuyacağı biçimde */
async function nedenYazisi(
  n: { neden: SarrafNumaraNedeni | null; gidenSon: number; sayac: number | null; diger: string },
  no: string, tur: SeriBelgeTuru, onek: string, satis: boolean, mukellef: boolean, ctx?: Baglam
): Promise<string> {
  switch (n.neden) {
    case "GIDEN":
      return n.diger === "HATA"
        ? `${no} ICE'ye gönderilmiş ve reddedilmiş (giden kutusunda HATA); reddedilen numara yeniden verilmiyor`
        : `${no} e-Belge olarak gönderilmiş (giden kutusunda ${n.diger || "kayıtlı"})`;
    case "SIRA":
      return `GİB'e gönderilmiş son numara ${onek}${sira9(n.gidenSon)}; ${no} ondan büyük olmadığı için bu numarayla gönderilemez`;
    case "SAYAC":
      return n.sayac == null
        ? `${TUR_ADI[tur]} numaratörü tanımlı değil; elle yalnız fişin kendi kayıtlı numarası korunur`
        : `${no} henüz verilmemiş bir numara (sıradaki ${onek}${sira9(n.sayac)}); ileri numara seride boşluk açar`;
    case "FIS":
      return `${no} başka bir sarraf fişinde kullanılıyor${n.diger ? ` (seri no ${n.diger})` : ""}`;
    case "FATURA":
      return `${no} bir Perakende / Ticari fişte kullanılıyor`;
    default: {
      for (const t of ["EArsiv", "EFatura", "EGider"] as SeriBelgeTuru[]) {
        if (t === tur || !FATURA_NO_BICIMI.test(no) || !no.startsWith(await seriBul(t, ctx))) continue;
        const kim = satis ? `müşteri ICE'de e-Fatura mükellefi${mukellef ? "" : " değil"}, ` : "";
        return `${kim}fiş ${TUR_ADI[tur]} numarası almalı; ${no} ${TUR_ADI[t]} serisinde`;
      }
      if (FATURA_NO_BICIMI.test(no) && no.slice(0, 3) === onek.slice(0, 3)) return `${no} ${no.slice(3, 7)} yılının numarası, fiş ${onek.slice(3)} tarihli`;
      return `${no} bu fişin serisinde değil (${onek} ile başlayan 16 karakter olmalı)`;
    }
  }
}

/**
 * Düzeltmede numara korunamıyorsa kayıt reddedilir (docs/NUMARATOR_YOL_HARITASI.md §5f, kararlar F1-F2): fişin kendi numarası
 * (Belge No'ya dokunulmadı) ya da elle yazılan numara sessizce seri sonundan yenisiyle değişmez.
 */
function numaraKorunamaz(verilen: string, kayitli: string | null, neden: string): ApiError {
  return ApiError.badRequest(verilen === kayitli
    ? `Belge no ${verilen} korunamıyor: ${neden}. Fiş kaydedilmedi, numara değişmedi. Yeni numara için Belge No'yu boşaltıp yeniden kaydedin; ${verilen} seride boş kalır.`
    : `Belge no ${verilen} kullanılamaz: ${neden}. Fiş kaydedilmedi, numara değişmedi.${kayitli ? ` Fişin kendi numarası: ${kayitli}.` : ""}`);
}

/** F10 ile F1'in ortak kayıt sonucu: kayıt + fişe yazılan Belge Türü + e-Belge sonucu */
const kaydedici = (dto: SaveSarrafFisDto, ctx?: Baglam) => async (ek: Partial<SaveSarrafFisDto>, eBelge: SarrafF10Sonucu) => {
  const r = await SarrafFisSqlRepository.saveFis({ ...dto, ...ek }, ctx);
  return { ...r, belgeTuru: Number(ek.belgeTuru ?? dto.belgeTuru) || 0, eBelge };
};
const BOS_NUMARA: Partial<SaveSarrafFisDto> = { belgeNo: null, irsaliyeNo: null, fisNo: null };

/**
 * Mükellefiyet sorulamadı (F10 ve F1): numara verilmez, fiş belge no'suz kaydedilir; düzeltmede fişin numarası değişmez. Belge no'suz fiş
 * numarasını F10'da ya da Kaynak gönderiminde alır (siradakiBelgeNo). Shift+F2 numara kaydırmasıyla aynı sırada.
 * Düzeltmede elle değiştirilmiş numara mükellefiyet bilinmeden denetlenemez: kayıt reddedilir (§5f).
 */
function sorgusuzKaydet(dto: SaveSarrafFisDto, kaydet: ReturnType<typeof kaydedici>, verilen: string, mesaj: string, sonra: string, ctx?: Baglam) {
  const sebep = `e-Fatura mükellefi sorgulanamadı${mesaj ? ` (${mesaj})` : ""}`;
  return sirayla(ctx, async () => {
    const kayitli = await kayitliBelgeNo(dto, ctx);
    if (kayitli !== null && verilen && verilen !== kayitli) {
      throw ApiError.badRequest(`${sebep}; elle değiştirilen belge no (${verilen}) denetlenemedi. Fiş kaydedilmedi, numara değişmedi. Biraz sonra yeniden kaydedin${kayitli ? ` ya da Belge No'ya fişin kendi numarasını (${kayitli}) yazın` : ""}.`);
    }
    const bos = await eskiNumaraBosKaldi(kayitli, verilen, ctx);
    const uyari = `${sebep}. ${verilen ? "Belge no değiştirilmedi" : "Fiş belge no'suz kaydedildi"}; ${sonra}${bos ? ` ${bos}` : ""}`;
    // Korunan numara bizim serimizdense fişin türü numarayla aynı yazılır: ekrandaki Belge Türü EFA numarasını e-Arşiv yapmasın (§5g)
    const satis = Number(dto.tip) !== 0 && Number(dto.belgeTuru) !== BELGE_TURU_EIRSALIYE;
    const seriTuru = verilen && satis ? await hangiSeri(verilen, ctx) : null;
    const turEk = seriTuru === "EFatura" ? { belgeTuru: BELGE_TURU_EFATURA } : seriTuru === "EArsiv" ? { belgeTuru: 0 } : {};
    return kaydet(verilen ? turEk : { ...BOS_NUMARA, belgeNoBos: true }, { tur: null, uyari });
  });
}

/**
 * Sarraf fişi ekranının F1'i, Hızlı Satış (Sarraf) ve mobil onay (docs/NUMARATOR_YOL_HARITASI.md §5e, 17.12.2026): F10 gibi alıcının
 * e-Fatura mükellefiyeti kayıt anında ICE'ye sorulur, belge no F10 ile aynı seriden ve aynı numara ayırmayla verilir. Ekrandaki Belge
 * Türü yalnız e-İrsaliye (2) seçimi için okunur. Önceki kural (B6: ekrandaki Belge Türü'ne göre) aynı müşteriye aynı gün e-Fatura ve
 * e-Arşiv numarası verebiliyordu; gönderimde tür değişince ilk numara seride boş kalıyordu. Eski yol (kayıt yordamının numarası)
 * kalır: e-Belge bağlantısı olmayan ya da entegratörü kurulu olmayan firma, belge no'su boş kaydedilmiş fişin düzeltmesi.
 * `kullanici` yalnız ICE sorgu kaydına yazılır.
 */
export async function sarrafF1BelgeTuruKaydet(dto: SaveSarrafFisDto, ctx?: Baglam, kullanici = "bilinmiyor") {
  const verilen = verilenNo(dto);
  const kaydet = kaydedici(dto, ctx);
  if (await sarrafGayriResmiMi(dto, ctx)) {
    return gayriResmiSarrafKaydet(dto, verilen, kaydet, ctx);
  }
  const baglanti = await ebelgeBaglantisi(ctx);
  if (baglanti.durum === "YOK") return sarrafF1Kaydet(dto, ctx);
  if (baglanti.durum === "OKUNAMADI") {
    return sorgusuzKaydet(dto, kaydet, verilen, baglanti.sebep, "numara e-Belge gönderiminde verilir; Ayarlar › e-Belge'yi kontrol edin.", ctx);
  }
  if (!verilen && !dto.resetNumbers && (await kayitliBelgeNo(dto, ctx)) === "") return sarrafF1Kaydet(dto, ctx);
  const m = await canliMukellefiyet(dto, kullanici, ctx);
  if (m.sorgulanamadi !== null) {
    return sorgusuzKaydet(dto, kaydet, verilen, m.sorgulanamadi, "numara e-Belge gönderiminde verilir (Sarraf fişinde F10 ile hemen de alınabilir).", ctx);
  }
  return mukellefiyeteGoreKaydet(dto, verilen, m.mukellef, kaydet, ctx);
}

export async function sarrafF10Kaydet(dto: SaveSarrafFisDto, kullanici: string, ctx?: Baglam) {
  const verilen = verilenNo(dto);
  const kaydet = kaydedici(dto, ctx);
  if (await sarrafGayriResmiMi(dto, ctx)) {
    return gayriResmiSarrafKaydet(dto, verilen, kaydet, ctx);
  }

  // e-Belge bağlantısı olmayan firma: mükellef sorulamaz, kayıt F1 ile aynı
  const baglanti = await ebelgeBaglantisi(ctx);
  if (baglanti.durum === "YOK") return sirayla(ctx, () => kaydet({}, { tur: null })); // F1 ile aynı numara (sarrafF1Kaydet)
  if (baglanti.durum === "OKUNAMADI") return sorgusuzKaydet(dto, kaydet, verilen, baglanti.sebep, "e-Belge ayarı düzelince F10'a yeniden basın.", ctx);

  const m = await canliMukellefiyet(dto, kullanici, ctx);
  if (m.sorgulanamadi !== null) return sorgusuzKaydet(dto, kaydet, verilen, m.sorgulanamadi, "biraz sonra F10'a yeniden basın.", ctx);
  return mukellefiyeteGoreKaydet(dto, verilen, m.mukellef, kaydet, ctx);
}

/**
 * F8 Detay → Kaydet (docs/NUMARATOR_YOL_HARITASI.md §5g, K4): numaralı fişin VKN'si değişiyorsa yeni alıcının mükellefiyeti ICE'ye sorulur.
 * Numaranın türü değişecekse (EAR ↔ EFA, gider pusulası ↔ müşterinin faturası) detay kaydedilmez: numara ve tür yalnız F1 / F10 kaydında
 * belirlenir. Belge no'suz fiş, aynı VKN, e-Belge'si kurulmamış firma ve satışta serbest numara denetlenmez. Sorgu yapılamazsa reddedilir.
 */
export async function sarrafDetayKimlikEngeli(dto: { sarrafFisiId: number; vergiKimlikNo?: string | null }, kullanici: string, ctx?: Baglam): Promise<void> {
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const r = await pool.request().input("id", sql.Int, Number(dto.sarrafFisiId) || 0)
    .query(`SELECT RTRIM(ISNULL(IRSALIYE_NO,'')) B, ISNULL(TIP,1) TIP, RTRIM(ISNULL(VERGI_KIMLIK_NO,'')) V FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID=@id`);
  const f = r.recordset[0];
  const no = String(f?.B || "").trim().toUpperCase();
  if (!f || !no) return;
  const yeniVkn = sarrafAliciVkn({ VERGI_KIMLIK_NO: dto.vergiKimlikNo ?? null });
  if (yeniVkn === sarrafAliciVkn({ VERGI_KIMLIK_NO: f.V || null })) return;
  const alis = Number(f.TIP) === 0;
  const simdiki = await hangiSeri(no, ctx);
  if (!simdiki && !alis) return;
  const baglanti = await ebelgeBaglantisi(ctx);
  if (baglanti.durum === "YOK") return;
  const kimlik = { vergiKimlikNo: dto.vergiKimlikNo ?? null } as SaveSarrafFisDto;
  const m = baglanti.durum === "VAR" ? await canliMukellefiyet(kimlik, kullanici, ctx) : { mukellef: false, sorgulanamadi: baglanti.sebep };
  if (m.sorgulanamadi !== null) {
    throw ApiError.badRequest(`Yeni müşterinin e-Fatura mükellefiyeti sorgulanamadı${m.sorgulanamadi ? ` (${m.sorgulanamadi})` : ""}; ${no} numaralı fişin `
      + "müşterisi denetlenemediği için değiştirilmedi. Detay kaydedilmedi; biraz sonra yeniden kaydedin.");
  }
  const beklenen: SeriBelgeTuru | null = alis ? (m.mukellef ? null : "EGider") : m.mukellef ? "EFatura" : "EArsiv";
  if (beklenen === simdiki) return;
  const ne = (t: SeriBelgeTuru | null) => (t ? `${TUR_ADI[t]} numarası` : "müşterinin fatura numarası");
  throw ApiError.badRequest(`Yeni müşteri ICE'de e-Fatura mükellefi${m.mukellef ? "" : " değil"}: fiş ${ne(beklenen)} almalı, ${no} ${simdiki ? `${TUR_ADI[simdiki]} serisinde` : "müşterinin fatura numarası"}. `
    + "Detay kaydedilmedi, fiş değişmedi. Müşteriyi fiş ekranında değiştirip F1 ile kaydedin.");
}

/**
 * F10 ve F1'in ortak numara adımı: mükellefiyet kayıt anında ICE'den alındıktan sonra (canliMukellefiyet).
 * Yeni fiş sıradaki numarayı alır. Düzeltmede (docs/NUMARATOR_YOL_HARITASI.md §5f) Belge No'daki numara — fişin kendi numarası ya
 * da elle yazılan boş numara — ya aynen kalır ya kayıt sebebiyle reddedilir; seri sonundan sessizce yeni numara verilmez. Belge No
 * boşaltılırsa yeni numara verilir; eski numaranın seride boş kaldığı uyarıda yazar.
 */
async function mukellefiyeteGoreKaydet(dto: SaveSarrafFisDto, verilen: string, mukellef: boolean,
  kaydet: ReturnType<typeof kaydedici>, ctx?: Baglam) {
  const alis = Number(dto.tip) === 0;
  const bos = BOS_NUMARA;
  if (alis && mukellef) {
    // Faturayı müşteri keser: gider pusulası numarası harcanmaz, elle yazılmış fatura numarası korunur
    const kayitli = await kayitliBelgeNo(dto, ctx);
    const gider = Boolean(verilen) && FATURA_NO_BICIMI.test(verilen) && (await kendiSerimizden(verilen, ["EGider"], ctx));
    if (kayitli !== null && gider) {
      throw numaraKorunamaz(verilen, kayitli, "müşteri ICE'de e-Fatura mükellefi, gider pusulası kesilmez (faturayı müşteri keser)");
    }
    const elle = verilen && !(await kendiSerimizden(verilen, ["EGider"], ctx)) ? verilen : null;
    const eski = await eskiNumaraBosKaldi(kayitli, elle || "", ctx);
    return kaydet(elle ? { belgeNoKesin: elle } : { ...bos, belgeNoBos: true }, {
      tur: null,
      uyari: `Müşteri e-Fatura mükellefi: gider pusulası kesilmez, faturayı müşteri keser.${elle ? "" : " Gelen faturanın numarasını belge no'ya yazabilirsiniz."}${eski ? ` ${eski}` : ""}`,
    });
  }

  const tur: SeriBelgeTuru = alis ? "EGider" : mukellef ? "EFatura" : "EArsiv";
  const belgeTuru = alis ? dto.belgeTuru
    : Number(dto.belgeTuru) === BELGE_TURU_EIRSALIYE ? BELGE_TURU_EIRSALIYE
      : mukellef ? BELGE_TURU_EFATURA : 0;
  return sirayla(ctx, async () => {
    const kayitli = await kayitliBelgeNo(dto, ctx);
    const seri = await seriBul(tur, ctx);
    const yil = fisYili(dto.tarih);
    // Bizim başka türümüzün serisindeki numara korunmaz (§5g, K1): düzeltmede kayıt reddedilir, yeni fişte doğru seriden numara verilir
    const yanlisSeri = verilen ? await baskaTurunSerisi(verilen, tur, ctx) : null;
    if (yanlisSeri && kayitli !== null) {
      throw numaraKorunamaz(verilen, kayitli, await nedenYazisi({ neden: null, gidenSon: 0, sayac: null, diger: "" }, verilen, tur, `${seri}${yil}`, !alis, mukellef, ctx));
    }
    // Kullanıcı Belge No alanına elle bir değer (harf veya rakam) girdiyse doğrudan onu koru, numaratörden otomatik numara atama
    if (verilen && !yanlisSeri) {
      const eski = await eskiNumaraBosKaldi(kayitli, verilen, ctx);
      return await kaydet({ belgeNoKesin: verilen, belgeTuru }, eski ? { tur, uyari: eski } : { tur });
    }
    const yanlisUyari = yanlisSeri
      ? `Belge No'daki ${verilen} ${TUR_ADI[yanlisSeri]} serisinde; ${!alis ? `müşteri ICE'de e-Fatura mükellefi${mukellef ? "" : " değil"}, ` : ""}fiş ${TUR_ADI[tur]} numarası aldı.`
      : "";
    // Entegratördeki son numara alınamazsa yerel sırayla verilir; gönderimdeki denetim yine yapılır
    const iceSon = await sureli(EbelgeService.seriIceSonSira(tur, seri, yil, ctx), SON_NO_SURESI_MS).catch((e: any) => {
      logger.warn(`[Sarraf F10] ICE ${seri} son numarası alınamadı, yerel sırayla devam: ${e?.message}`);
      return 0;
    });
    const a = await sarrafNumarasiAyir({ fisId: Number(dto.sarrafFisiId) || null, verilen: "", belgeTuru: tur, seri, yil, iceSon, kesin: false }, ctx);
    const { no, ayrildi } = a;
    if (!no) throw numaraKorunamaz(verilen, kayitli, await nedenYazisi(a, verilen, tur, `${seri}${yil}`, !alis, mukellef, ctx));
    const uyari = [yanlisUyari, await eskiNumaraBosKaldi(kayitli, no, ctx)].filter(Boolean).join(" ");
    try {
      return await kaydet({ belgeNoKesin: no, belgeTuru }, uyari ? { tur, uyari } : { tur });
    } catch (e) {
      // Sayaç geri verilemezse (araya Perakende / Ticari numarası girdi) boşluk kaydırmayla kapanır (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md NB3).
      // Sıra zaten tutuluyor: iç işlev çağrılır. numaraBirak bu modülü yüklediği için çalışma anında yüklenir.
      if (ayrildi) {
        await import("./numaraBirak.js")
          .then((m) => m.ayrilanNumarayiBirakIcinde(tur, no, iceSon, ctx))
          .catch((x: any) => logger.error(`[Sarraf F10] Kaydedilemeyen fişin numarası (${no}) bırakılamadı:`, x));
      }
      throw e;
    }
  });
}
