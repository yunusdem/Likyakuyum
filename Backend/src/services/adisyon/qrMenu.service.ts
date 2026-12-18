import crypto from "node:crypto";
import fs from "node:fs";
import sql from "mssql";
import { ApiError } from "../../utils/ApiError.js";
import { HttpStatus } from "../../constants/httpStatusCodes.js";
import { DbBaglam, STOK_RESIM_TIPI, TicariStokSqlRepository } from "../../models/ticariStokSql.repository.js";
import { AdisyonTanimSqlRepository } from "../../models/adisyonTanimSql.repository.js";
import { AdisyonSqlRepository } from "../../models/adisyonSql.repository.js";
import { UrunResimSqlRepository, resimDiskYolu } from "../../models/urunResimSql.repository.js";
import { porsiyonFiyati } from "./adisyonHesap.js";
import { GarsonAuthService } from "./garsonAuth.service.js";
import { MisafirService, qrGecerli } from "./misafir.service.js";
import { musteriNoTemizle } from "../merkezGiris.service.js";
import { QRM_BASLIK_AZAMI, QRM_NOT_AZAMI, QRM_RENKLER, QRM_VARSAYILAN_NOT, QRM_VARSAYILAN_RENK, menuAdresi, menuAnahtariGecerli } from "./qrMenuKural.js";

export { QRM_BASLIK_AZAMI, QRM_NOT_AZAMI, QRM_RENKLER, QRM_VARSAYILAN_NOT, QRM_VARSAYILAN_RENK, menuAdresi, menuAnahtariGecerli };

/**
 * Genel QR menü (docs/TICARI_ADISYON_YOL_HARITASI.md §13, QM1–QM11): girişsiz, siparişsiz, fiyat + görsel + ad. Adres
 * `/menu?m=<müşteri no>&k=<menü anahtarı>`; ayarlar TODVZ_ADISYON_AYAR'da `QRM_*` anahtarlarıyla (şema değişmez), gizli ürünler
 * `QRM_GIZLI:<kart id>` satırları. Görsel stok kartı resmidir (TODVZ_URUN_RESIM TIP 2); logo TIP 5.
 */
/** Restoran logosu: TODVZ_URUN_RESIM.TIP (0 altın, 1 özel ürün, 2 stok kartı, 4 hızlı satış düğmesi) */
export const QRM_LOGO_TIPI = 5;
export const QRM_LOGO_ISLEM = 1;
/** Kapak fotoğrafı (§13 QM12): TODVZ_URUN_RESIM.TIP 6, ISLEM_ID 1 */
export const QRM_KAPAK_TIPI = 6;
export const QRM_GORUNUMLER = ["liste", "kart"] as const;
export type QrmGorunum = (typeof QRM_GORUNUMLER)[number];
/** Öne çıkan ürün satırı (QM13): `QRM_ONE:<kart id>` */
export const QRM_ONE_ONEK = "QRM_ONE:";
export const QRM_GRUP_SIRASI_AZAMI = 100;
/** Sunucunun kabul ettiği en büyük görsel (tarayıcı 1000 px JPEG'e küçültür; bu sınır eski / elle gelen büyük dosyalar için) */
export const QRM_RESIM_AZAMI_BAYT = 3_000_000;
export const QRM_GIZLI_ONEK = "QRM_GIZLI:";
const ANAHTARLAR = { ACIK: "QRM_ACIK", ANAHTAR: "QRM_ANAHTAR", BASLIK: "QRM_BASLIK", NOT: "QRM_NOT", BOLGE: "QRM_BOLGE", RENK: "QRM_RENK", GORUNUM: "QRM_GORUNUM", GRUP_SIRASI: "QRM_GRUP_SIRASI" } as const;
const KAPALI_ILETI = "Menü şu an yayında değil.";
const BULUNAMADI = "Menü bulunamadı. QR kodu yeniden okutun ya da işletmeye sorun.";

const temiz = (v: unknown) => String(v ?? "").trim();
const y2 = (n: number) => Math.round(Number(n) * 100) / 100;

// ───────────── Saf kurallar (test edilir) ─────────────
export const yeniMenuAnahtari = () => crypto.randomBytes(18).toString("base64url");

export interface QrMenuAyari {
  acik: boolean;
  anahtar: string | null;
  /** Kayıtlı başlık (boş = firma adı) */
  baslik: string;
  not: string;
  bolgeId: number | null;
  renk: string;
  /** Logo sürümü (resim kimliği); yoksa null */
  logo: number | null;
  /** Menü görünümü (QM14): liste (varsayılan; görsel sağda) ya da kart (iki sütun büyük görsel) */
  gorunum: QrmGorunum;
  /** Kapak fotoğrafı sürümü; yoksa null */
  kapak: number | null;
  /** Grup sırası (QM15): stok grup kimlikleri, 0 = Grupsuz; listede olmayan gruplar sonra, ad sırasıyla */
  grupSirasi: number[];
}

/** "12,5,0,3" → [12, 5, 0, 3] (saf; bozuk / yinelenen atılır) */
export function grupSirasiCoz(s: string | undefined): number[] {
  const l: number[] = [];
  for (const p of String(s || "").split(",")) { const n = Number(p.trim()); if (p.trim() !== "" && Number.isInteger(n) && n >= 0 && !l.includes(n)) l.push(n); }
  return l.slice(0, QRM_GRUP_SIRASI_AZAMI);
}

/** Ayar satırları → ayar (saf). Not anahtarı hiç yazılmamışsa varsayılan not; boş yazılmışsa not yok. */
export function ayarCoz(m: Map<string, string>, logo: number | null, kapak: number | null = null): QrMenuAyari {
  const renk = (m.get(ANAHTARLAR.RENK) || "").toLowerCase();
  const bolge = Number(m.get(ANAHTARLAR.BOLGE) || "");
  const anahtar = m.get(ANAHTARLAR.ANAHTAR) || "";
  const gorunum = (m.get(ANAHTARLAR.GORUNUM) || "").toLowerCase();
  return {
    acik: (m.get(ANAHTARLAR.ACIK) || "").toUpperCase() === "EVET",
    anahtar: menuAnahtariGecerli(anahtar) ? anahtar : null,
    baslik: m.get(ANAHTARLAR.BASLIK) || "",
    not: m.has(ANAHTARLAR.NOT) ? m.get(ANAHTARLAR.NOT) || "" : QRM_VARSAYILAN_NOT,
    bolgeId: Number.isInteger(bolge) && bolge > 0 ? bolge : null,
    renk: (QRM_RENKLER as readonly string[]).includes(renk) ? renk : QRM_VARSAYILAN_RENK,
    logo,
    gorunum: (QRM_GORUNUMLER as readonly string[]).includes(gorunum) ? (gorunum as QrmGorunum) : "liste",
    kapak,
    grupSirasi: grupSirasiCoz(m.get(ANAHTARLAR.GRUP_SIRASI)),
  };
}

/** Grup sırası girdisi (saf): tam sayı (≥ 0) listesi, yinelenen yok, en çok QRM_GRUP_SIRASI_AZAMI */
export function grupSirasiGirdisi(v: unknown): string {
  if (!Array.isArray(v)) throw ApiError.badRequest("Grup sırası liste olmalı.");
  if (v.length > QRM_GRUP_SIRASI_AZAMI) throw ApiError.badRequest(`En çok ${QRM_GRUP_SIRASI_AZAMI} grup sıralanabilir.`);
  const l = v.map((x) => (x === null ? 0 : Number(x)));
  if (l.some((n) => !Number.isInteger(n) || n < 0)) throw ApiError.badRequest("Grup sırası geçersiz.");
  if (new Set(l).size !== l.length) throw ApiError.badRequest("Grup sırasında aynı grup iki kez var.");
  return l.join(",");
}

export interface QrMenuAyarGirdisi { acik?: unknown; baslik?: unknown; not?: unknown; bolgeId?: unknown; renk?: unknown; gorunum?: unknown }

/** Kayıt girdisi → yazılacak ayar satırları (saf; geçersizde ApiError). Gönderilmeyen alan değişmez. */
export function ayarGirdisi(g: QrMenuAyarGirdisi): { yaz: [string, string][]; bolgeId?: number | null } {
  const yaz: [string, string][] = [];
  let bolgeId: number | null | undefined;
  if (g.acik !== undefined) {
    if (typeof g.acik !== "boolean") throw ApiError.badRequest("Yayın durumu geçersiz.");
    yaz.push([ANAHTARLAR.ACIK, g.acik ? "EVET" : "HAYIR"]);
  }
  if (g.baslik !== undefined) {
    const b = temiz(g.baslik).replace(/\s+/g, " ");
    if (b.length > QRM_BASLIK_AZAMI) throw ApiError.badRequest(`Menü başlığı en çok ${QRM_BASLIK_AZAMI} karakter olmalı.`);
    yaz.push([ANAHTARLAR.BASLIK, b]);
  }
  if (g.not !== undefined) {
    const n = temiz(g.not).replace(/\s+/g, " ");
    if (n.length > QRM_NOT_AZAMI) throw ApiError.badRequest(`Alt not en çok ${QRM_NOT_AZAMI} karakter olmalı.`);
    yaz.push([ANAHTARLAR.NOT, n]);
  }
  if (g.bolgeId !== undefined) {
    const v = g.bolgeId === null || String(g.bolgeId) === "" ? null : Number(g.bolgeId);
    if (v !== null && (!Number.isInteger(v) || v <= 0)) throw ApiError.badRequest("Fiyat bölgesi geçersiz.");
    bolgeId = v;
    yaz.push([ANAHTARLAR.BOLGE, v === null ? "" : String(v)]);
  }
  if (g.renk !== undefined) {
    const r = temiz(g.renk).toLowerCase();
    if (!(QRM_RENKLER as readonly string[]).includes(r)) throw ApiError.badRequest("Tema rengi geçersiz.");
    yaz.push([ANAHTARLAR.RENK, r]);
  }
  if (g.gorunum !== undefined) {
    const v = temiz(g.gorunum).toLowerCase();
    if (!(QRM_GORUNUMLER as readonly string[]).includes(v)) throw ApiError.badRequest("Menü görünümü geçersiz.");
    yaz.push([ANAHTARLAR.GORUNUM, v]);
  }
  return { yaz, bolgeId };
}

/** aciklama (§19 QA1): stok kartı Açıklama; yalnız doluysa gelir */
export interface AcikUrun { id: number; ad: string; fiyat: number; porsiyonlar: { ad: string; fiyat: number }[]; resim: number | null; one: boolean; aciklama?: string }
export interface AcikGrup { ad: string; urunler: AcikUrun[] }
export interface AcikMenu { baslik: string; not: string; renk: string; logo: number | null; kapak: number | null; gorunum: QrmGorunum; acik: boolean; guncel: string; gruplar: AcikGrup[] }
type MenuGirdisi = { gruplar: { stokGrupId: number | null; ad: string }[]; urunler: { stokKartId: number; ad: string; stokGrupId: number | null; tartili: boolean; fiyat: number | null; porsiyonlar: { ad: string; carpan: number; fiyat: number | null }[]; aciklama?: string }[] };

/** Ürünün menüde yazılacak fiyatı ve porsiyonları (saf): tek porsiyonda porsiyon fiyatı, iki ve daha çokta porsiyon listesi */
export function urunFiyatlari(u: MenuGirdisi["urunler"][number]): { fiyat: number; porsiyonlar: { ad: string; fiyat: number }[] } | null {
  const taban = u.fiyat === null || u.fiyat === undefined ? NaN : Number(u.fiyat);
  if (!Number.isFinite(taban) || taban <= 0) return null;
  // Tartılı ürünün porsiyonları menüde fiyatlı olanlara süzülmüş gelir (§12 PC5–PC6); adetli üründe porsiyon fiyatı yoksa taban × çarpan
  const p = (u.porsiyonlar || []).map((x) => ({ ad: temiz(x.ad) || "Porsiyon", fiyat: y2(u.tartili ? Number(x.fiyat) : porsiyonFiyati(taban, x.carpan, x.fiyat)) }))
    .filter((x) => Number.isFinite(x.fiyat) && x.fiyat > 0);
  if (p.length >= 2) return { fiyat: p[0].fiyat, porsiyonlar: p };
  if (p.length === 1) return { fiyat: p[0].fiyat, porsiyonlar: [] };
  // Restoran porsiyon fiyatı olmayan tartılı ürün (çiğ et vb.) menüde görünmez: kasap kg fiyatı menüye çıkmaz (§12 PC6; menu() süzmese de)
  if (u.tartili) return null;
  return { fiyat: y2(taban), porsiyonlar: [] };
}

/** Grupları kayıtlı sıraya dizer (saf): sırada olanlar o sırayla, olmayanlar geldiği sırayla (ad; Grupsuz sonda) arkadan */
export function gruplariSirala<T extends { stokGrupId: number | null }>(gruplar: T[], sira: number[]): T[] {
  const yer = new Map(sira.map((id, i) => [id, i]));
  const k = (g: T) => yer.get(g.stokGrupId ?? 0);
  return gruplar.map((g, i) => ({ g, i })).sort((a, b) => {
    const ka = k(a.g), kb = k(b.g);
    if (ka !== undefined && kb !== undefined) return ka - kb;
    if (ka !== undefined) return -1;
    if (kb !== undefined) return 1;
    return a.i - b.i;
  }).map((x) => x.g);
}

/**
 * Sipariş menüsü → açık menü grupları (saf): gizli ve fiyatsız ürünler düşer, boş grup görünmez; gruplar kayıtlı sırayla (QM15),
 * grup içinde öne çıkanlar başta (QM13), sonra ad sırası korunur
 */
export function acikMenuKur(menu: MenuGirdisi, gizli: Set<number>, resimler: Map<number, number>, one: Set<number> = new Set(), sira: number[] = []): AcikGrup[] {
  const sonuc: AcikGrup[] = [];
  for (const g of gruplariSirala(menu.gruplar, sira)) {
    const urunler: AcikUrun[] = [];
    for (const u of menu.urunler) {
      if ((u.stokGrupId ?? null) !== (g.stokGrupId ?? null) || gizli.has(u.stokKartId)) continue;
      const f = urunFiyatlari(u);
      if (!f) continue;
      urunler.push({ id: u.stokKartId, ad: temiz(u.ad), fiyat: f.fiyat, porsiyonlar: f.porsiyonlar, resim: resimler.get(u.stokKartId) ?? null, one: one.has(u.stokKartId),
        ...(u.aciklama ? { aciklama: u.aciklama } : {}) });
    }
    urunler.sort((a, b) => Number(b.one) - Number(a.one));
    if (urunler.length) sonuc.push({ ad: temiz(g.ad) || "Grupsuz", urunler });
  }
  return sonuc;
}

/** Görselin türü baytlardan (saf): yalnız bilinen resim türleri sunulur */
export function resimTuru(b: Buffer | null | undefined): "image/jpeg" | "image/png" | "image/webp" | "image/gif" | null {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (b.toString("ascii", 0, 4) === "GIF8") return "image/gif";
  return null;
}

/** Yüklenen görsel (data URL) denetimi (saf): JPEG / PNG / WEBP, en çok QRM_RESIM_AZAMI_BAYT */
export function resimGirdisi(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v);
  const e = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(s);
  if (!e) throw ApiError.badRequest("Görsel PNG, JPEG ya da WEBP olmalı.");
  const bayt = Math.floor((e[2].length * 3) / 4);
  if (bayt > QRM_RESIM_AZAMI_BAYT) throw ApiError.badRequest(`Görsel en çok ${Math.round(QRM_RESIM_AZAMI_BAYT / 1_000_000)} MB olabilir.`);
  if (!resimTuru(Buffer.from(e[2].slice(0, 64), "base64"))) throw ApiError.badRequest("Görsel okunamadı.");
  return s;
}

/** Menü adresinin kökeni (saf): yalnız http(s)://alan[:port] (QR'a yazılacak adres sunucuda kurulur) */
export function kokenGecerli(k: unknown): string | null {
  const s = temiz(k).replace(/\/+$/, "");
  return /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(s) && s.length <= 200 ? s : null;
}

// ───────────── Açık uç hız sınırı (QM10) ─────────────
const SINIR_PENCERE_MS = 5 * 60 * 1000;
export const QRM_IP_SINIRI = 600;
const sinirSayac = new Map<string, number[]>();
/** IP başına 5 dakikada QRM_IP_SINIRI istek (saf, bellek içi; görseller her biri bir istek) */
export function acikIstekIzni(ip: string, simdi = Date.now()): boolean {
  if (sinirSayac.size > 20000) for (const [k, v] of sinirSayac) if (!v.length || simdi - v[v.length - 1] >= SINIR_PENCERE_MS) sinirSayac.delete(k);
  const l = (sinirSayac.get(ip) || []).filter((t) => simdi - t < SINIR_PENCERE_MS);
  if (l.length >= QRM_IP_SINIRI) { sinirSayac.set(ip, l); return false; }
  l.push(simdi);
  sinirSayac.set(ip, l);
  return true;
}
export const acikSinirSifirla = () => sinirSayac.clear();

// ───────────── Önbellekler (QM10) ─────────────
const ONBELLEK_MS = 60_000;
const RESIM_ONBELLEK_BAYT = 40 * 1024 * 1024;
const ctxAnahtari = (ctx: DbBaglam) => `${ctx?.dbServer || ""}|${ctx?.dbName || ""}`.toLowerCase();
const menuOnbellegi = new Map<string, { t: number; v: Promise<AcikMenu> }>();
const firmaOnbellegi = new Map<string, { t: number; v: { ctx: DbBaglam; kisaAd: string } }>();
const resimOnbellegi = new Map<string, { buf: Buffer; tur: string }>();
let resimBayti = 0;

/** Ayar / görsel / gizleme değişince o firmanın önbellekleri silinir (ctx yoksa hepsi) */
export function qrMenuOnbellekTemizle(ctx?: DbBaglam) {
  if (!ctx) { menuOnbellegi.clear(); firmaOnbellegi.clear(); resimOnbellegi.clear(); resimBayti = 0; return; }
  const a = ctxAnahtari(ctx);
  menuOnbellegi.delete(a);
  for (const [k, v] of firmaOnbellegi) if (ctxAnahtari(v.v.ctx) === a) firmaOnbellegi.delete(k);
  for (const [k, v] of resimOnbellegi) if (k.startsWith(`${a}#`)) { resimBayti -= v.buf.length; resimOnbellegi.delete(k); }
}
function resimOnbellegeKoy(k: string, v: { buf: Buffer; tur: string }) {
  if (v.buf.length > 4 * 1024 * 1024) return;
  resimOnbellegi.set(k, v);
  resimBayti += v.buf.length;
  for (const [ek, ev] of resimOnbellegi) { if (resimBayti <= RESIM_ONBELLEK_BAYT) break; resimBayti -= ev.buf.length; resimOnbellegi.delete(ek); }
}

// ───────────── Veritabanı ─────────────
async function havuz(ctx: DbBaglam) { return AdisyonTanimSqlRepository.havuz(ctx); }

async function ayarSatirlari(pool: sql.ConnectionPool): Promise<Map<string, string>> {
  const r = await pool.request().query(`SELECT ANAHTAR, DEGER FROM dbo.TODVZ_ADISYON_AYAR WHERE ANAHTAR LIKE 'QRM[_]%'`);
  return new Map<string, string>(r.recordset.map((x: any) => [temiz(x.ANAHTAR), temiz(x.DEGER)]));
}
const onekKumesi = (m: Map<string, string>, onek: string) =>
  new Set([...m.keys()].filter((k) => k.startsWith(onek)).map((k) => Number(k.slice(onek.length))).filter((n) => Number.isInteger(n) && n > 0));
const gizliKumesi = (m: Map<string, string>) => onekKumesi(m, QRM_GIZLI_ONEK);
const oneKumesi = (m: Map<string, string>) => onekKumesi(m, QRM_ONE_ONEK);

async function resimTablosuVar(pool: sql.ConnectionPool) {
  return Number((await pool.request().query(`SELECT CASE WHEN OBJECT_ID('dbo.TODVZ_URUN_RESIM','U') IS NULL THEN 0 ELSE 1 END AS V`)).recordset[0]?.V) === 1;
}
/** Logo / kapak sürümü (resim kimliği) */
async function gorselSurumu(pool: sql.ConnectionPool, tip: number): Promise<number | null> {
  if (!(await resimTablosuVar(pool))) return null;
  const r = await pool.request().input("T", sql.TinyInt, tip).input("I", sql.Int, QRM_LOGO_ISLEM)
    .query(`SELECT TOP 1 RESIM_ID FROM dbo.TODVZ_URUN_RESIM WHERE TIP = @T AND ISLEM_ID = @I ORDER BY RESIM_ID`);
  return r.recordset[0] ? Number(r.recordset[0].RESIM_ID) : null;
}
const logoSurumu = (pool: sql.ConnectionPool) => gorselSurumu(pool, QRM_LOGO_TIPI);
const kapakSurumu = (pool: sql.ConnectionPool) => gorselSurumu(pool, QRM_KAPAK_TIPI);
/** Kart başına ilk resmin kimliği (sürüm) ve boyutu */
async function kartResimleri(pool: sql.ConnectionPool): Promise<Map<number, { id: number; bayt: number }>> {
  const m = new Map<number, { id: number; bayt: number }>();
  if (!(await resimTablosuVar(pool))) return m;
  const r = await pool.request().input("T", sql.TinyInt, STOK_RESIM_TIPI).query(`SELECT R.ISLEM_ID, R.RESIM_ID, ISNULL(R.DOSYA_BOYUTU, DATALENGTH(R.RESIM_DATA)) AS BAYT
    FROM dbo.TODVZ_URUN_RESIM R WHERE R.TIP = @T AND R.ISLEM_ID IS NOT NULL
      AND R.RESIM_ID = (SELECT MIN(R2.RESIM_ID) FROM dbo.TODVZ_URUN_RESIM R2 WHERE R2.TIP = @T AND R2.ISLEM_ID = R.ISLEM_ID)`);
  for (const x of r.recordset) m.set(Number(x.ISLEM_ID), { id: Number(x.RESIM_ID), bayt: Number(x.BAYT) || 0 });
  return m;
}
async function ayarYaz(pool: sql.ConnectionPool, satirlar: [string, string | null][]) {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const [k, v] of satirlar) {
      const q = new sql.Request(tx).input("K", sql.VarChar(50), k).input("D", sql.NVarChar(400), v ?? "");
      if (v === null) await q.query(`DELETE FROM dbo.TODVZ_ADISYON_AYAR WHERE ANAHTAR = @K`);
      else await q.query(`IF EXISTS (SELECT 1 FROM dbo.TODVZ_ADISYON_AYAR WITH (UPDLOCK, HOLDLOCK) WHERE ANAHTAR = @K) UPDATE dbo.TODVZ_ADISYON_AYAR SET DEGER = @D WHERE ANAHTAR = @K
        ELSE INSERT INTO dbo.TODVZ_ADISYON_AYAR (ANAHTAR, DEGER) VALUES (@K, @D);`);
    }
    await tx.commit();
  } catch (e) { await tx.rollback().catch(() => undefined); throw e; }
}
/** Anahtar yoksa üretilir; eşzamanlı ilk açılışlarda tek anahtar kalır (kilitli "yoksa ekle") */
async function anahtarGaranti(pool: sql.ConnectionPool, yenile = false): Promise<string> {
  const r = await pool.request().input("K", sql.VarChar(50), ANAHTARLAR.ANAHTAR).input("D", sql.NVarChar(400), yeniMenuAnahtari()).input("Y", sql.Bit, yenile ? 1 : 0).query(`
    SET XACT_ABORT ON; BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM dbo.TODVZ_ADISYON_AYAR WITH (UPDLOCK, HOLDLOCK) WHERE ANAHTAR = @K)
    BEGIN
      IF @Y = 1 OR NOT EXISTS (SELECT 1 FROM dbo.TODVZ_ADISYON_AYAR WHERE ANAHTAR = @K AND LEN(DEGER) = 24) UPDATE dbo.TODVZ_ADISYON_AYAR SET DEGER = @D WHERE ANAHTAR = @K;
    END
    ELSE INSERT INTO dbo.TODVZ_ADISYON_AYAR (ANAHTAR, DEGER) VALUES (@K, @D);
    COMMIT;
    SELECT DEGER FROM dbo.TODVZ_ADISYON_AYAR WHERE ANAHTAR = @K;`);
  return temiz(r.recordset[0]?.DEGER);
}
/** Firma adı (Firma Tanımları); yoksa verilen kısa ad */
async function firmaAdi(pool: sql.ConnectionPool, yedek = ""): Promise<string> {
  try {
    const r = await pool.request().query(`IF OBJECT_ID('dbo.TODVZ_TANIM','U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_TANIM','FIRMA_ADI') IS NOT NULL
      EXEC('SELECT TOP 1 RTRIM(FIRMA_ADI) AS AD FROM dbo.TODVZ_TANIM') ELSE SELECT CAST(NULL AS VARCHAR(10)) AS AD`);
    const ad = temiz(r.recordset[0]?.AD).replace(/\s+/g, " ").slice(0, QRM_BASLIK_AZAMI);
    if (ad) return ad;
  } catch { /* tanım tablosu yoksa kısa ad */ }
  return yedek || "Menü";
}

async function menuKur(ctx: DbBaglam, kisaAd = ""): Promise<AcikMenu> {
  const pool = await havuz(ctx);
  const m = await ayarSatirlari(pool);
  const ayar = ayarCoz(m, await logoSurumu(pool), await kapakSurumu(pool));
  let menu: MenuGirdisi;
  // Ürün açıklaması (§19 QA2) yalnız açık menüde ve PDF'te
  try { menu = await AdisyonSqlRepository.menu(ctx, ayar.bolgeId, { aciklama: true }); }
  catch (e: any) {
    // Seçilen bölge silinmişse kart fiyatıyla (menü hiç açılmamaktan iyidir)
    if (e?.statusCode === 404 || e?.status === 404) menu = await AdisyonSqlRepository.menu(ctx, null, { aciklama: true }); else throw e;
  }
  const resimler = new Map([...(await kartResimleri(pool))].map(([k, v]) => [k, v.id]));
  return { baslik: ayar.baslik || (await firmaAdi(pool, kisaAd)), not: ayar.not, renk: ayar.renk, logo: ayar.logo, kapak: ayar.kapak, gorunum: ayar.gorunum, acik: ayar.acik,
    guncel: new Date().toISOString(), gruplar: acikMenuKur(menu, gizliKumesi(m), resimler, oneKumesi(m), ayar.grupSirasi) };
}
/** Menü (60 sn önbellek; aynı anda gelen istekler tek sorgu çalıştırır) */
function menuGetir(ctx: DbBaglam, kisaAd = ""): Promise<AcikMenu> {
  const a = ctxAnahtari(ctx);
  const o = menuOnbellegi.get(a);
  if (o && Date.now() - o.t < ONBELLEK_MS) return o.v;
  const v = menuKur(ctx, kisaAd);
  menuOnbellegi.set(a, { t: Date.now(), v });
  v.catch(() => { if (menuOnbellegi.get(a)?.v === v) menuOnbellegi.delete(a); });
  return v;
}

/** Müşteri no + menü anahtarı → firma (60 sn önbellek). Aynı müşteri noda birden çok veritabanı olabilir: anahtar ayırır. */
async function firmaCoz(musteriNo: string, k: string): Promise<{ ctx: DbBaglam; kisaAd: string }> {
  const no = musteriNoTemizle(musteriNo);
  if (!no || !menuAnahtariGecerli(k)) throw ApiError.notFound(BULUNAMADI);
  const ok = `${no}|${k}`;
  const o = firmaOnbellegi.get(ok);
  if (o && Date.now() - o.t < ONBELLEK_MS) return o.v;
  for (const f of await GarsonAuthService.firmalar(no)) {
    const ayar = ayarCoz(await ayarSatirlari(await havuz(f.ctx)), null);
    if (ayar.anahtar && ayar.anahtar === k) {
      const v = { ctx: f.ctx, kisaAd: f.kisaAd };
      if (firmaOnbellegi.size > 5000) firmaOnbellegi.clear();
      firmaOnbellegi.set(ok, { t: Date.now(), v });
      return v;
    }
  }
  throw ApiError.notFound(BULUNAMADI);
}

async function resimOku(ctx: DbBaglam, tip: number, islemId: number): Promise<{ id: number; buf: Buffer; tur: string } | null> {
  const pool = await havuz(ctx);
  if (!(await resimTablosuVar(pool))) return null;
  const r = (await pool.request().input("T", sql.TinyInt, tip).input("I", sql.Int, islemId)
    .query(`SELECT TOP 1 RESIM_ID, RESIM_DATA, DOSYA_YOLU FROM dbo.TODVZ_URUN_RESIM WHERE TIP = @T AND ISLEM_ID = @I ORDER BY RESIM_ID`)).recordset[0];
  if (!r) return null;
  let buf: Buffer | null = r.RESIM_DATA ? Buffer.from(r.RESIM_DATA) : null;
  if (!buf && r.DOSYA_YOLU) {
    try { const yol = await resimDiskYolu(String(r.DOSYA_YOLU), ctx); if (yol && fs.existsSync(yol)) buf = await fs.promises.readFile(yol); } catch { /* disk yok */ }
  }
  const tur = resimTuru(buf);
  return buf && tur ? { id: Number(r.RESIM_ID), buf, tur } : null;
}
async function resimOnbellekli(ctx: DbBaglam, tip: number, islemId: number, surum: number) {
  const k = `${ctxAnahtari(ctx)}#${tip}:${islemId}:${surum}`;
  const o = resimOnbellegi.get(k);
  if (o) { resimOnbellegi.delete(k); resimOnbellegi.set(k, o); return { id: surum, ...o }; }
  const r = await resimOku(ctx, tip, islemId);
  if (r) resimOnbellegeKoy(k, { buf: r.buf, tur: r.tur });
  return r;
}

export interface QrMenuDurumu { ayar: QrMenuAyari & { anahtar: string }; musteriNo: string | null; varsayilanBaslik: string }
export interface QrMenuUrunu { stokKartId: number; ad: string; grup: string; fiyat: number | null; porsiyonlar: { ad: string; fiyat: number }[]; resim: number | null; resimBayt: number; gizli: boolean; one: boolean }

/** Menü uçlarını bölge silinmişse kart fiyatıyla çağırır */
async function menuBolgeyle(ctx: DbBaglam, bolgeId: number | null) {
  try { return await AdisyonSqlRepository.menu(ctx, bolgeId); }
  catch (e: any) { if (e?.statusCode === 404 || e?.status === 404) return AdisyonSqlRepository.menu(ctx, null); throw e; }
}
/** Kart kimliği firmada var mı */
async function kartVar(pool: sql.ConnectionPool, id: number) {
  const r = await pool.request().input("ID", sql.Int, id).query(`SELECT COUNT(*) AS N FROM dbo.TODVZ_STOK_KART WHERE STOK_KART_ID = @ID`);
  if (!Number(r.recordset[0].N)) throw ApiError.notFound("Ürün bulunamadı.");
}

export const QrMenuService = {
  // ───────────── Personel (Restorant yöneticisi) ─────────────
  async durum(ctx: DbBaglam): Promise<QrMenuDurumu> {
    const pool = await havuz(ctx);
    const anahtar = await anahtarGaranti(pool);
    const ayar = ayarCoz(await ayarSatirlari(pool), await logoSurumu(pool), await kapakSurumu(pool));
    return { ayar: { ...ayar, anahtar }, musteriNo: await MisafirService.musteriNo(ctx), varsayilanBaslik: await firmaAdi(pool) };
  },

  async kaydet(ctx: DbBaglam, g: QrMenuAyarGirdisi): Promise<QrMenuDurumu> {
    const { yaz, bolgeId } = ayarGirdisi(g || {});
    const pool = await havuz(ctx);
    if (bolgeId) {
      const b = await pool.request().input("B", sql.Int, bolgeId).query(`SELECT COUNT(*) AS N FROM dbo.TODVZ_ADISYON_BOLGE WHERE BOLGE_ID = @B`);
      if (!Number(b.recordset[0].N)) throw ApiError.badRequest("Seçilen fiyat bölgesi bulunamadı.");
    }
    await anahtarGaranti(pool);
    if (yaz.length) await ayarYaz(pool, yaz);
    qrMenuOnbellekTemizle(ctx);
    return this.durum(ctx);
  },

  /** Yeni anahtar: basılı eski QR'lar çalışmaz */
  async anahtarYenile(ctx: DbBaglam): Promise<QrMenuDurumu> {
    await anahtarGaranti(await havuz(ctx), true);
    qrMenuOnbellekTemizle(ctx);
    return this.durum(ctx);
  },

  async logoYaz(ctx: DbBaglam, resim: unknown): Promise<QrMenuDurumu> {
    const r = resimGirdisi(resim);
    await havuz(ctx);
    await UrunResimSqlRepository.syncResimlerForIslem(QRM_LOGO_TIPI, QRM_LOGO_ISLEM, r ? [r] : [], ctx);
    qrMenuOnbellekTemizle(ctx);
    return this.durum(ctx);
  },

  /** Ürün listesi (gizliler dahil): görsel ekleme / gizleme / öne çıkarma ekranı; gruplar menüdeki sırayla */
  async urunler(ctx: DbBaglam): Promise<QrMenuUrunu[]> {
    const pool = await havuz(ctx);
    const m = await ayarSatirlari(pool);
    const ayar = ayarCoz(m, null);
    const menu = await menuBolgeyle(ctx, ayar.bolgeId);
    const gizli = gizliKumesi(m);
    const one = oneKumesi(m);
    const resim = await kartResimleri(pool);
    const sirali = gruplariSirala(menu.gruplar, ayar.grupSirasi);
    const grupAd = new Map(sirali.map((g) => [g.stokGrupId ?? null, g.ad]));
    const grupYeri = new Map(sirali.map((g, i) => [g.stokGrupId ?? null, i]));
    return menu.urunler.map((u, i) => ({ u, i })).sort((a, b) => (grupYeri.get(a.u.stokGrupId ?? null) ?? 0) - (grupYeri.get(b.u.stokGrupId ?? null) ?? 0) || a.i - b.i).map(({ u }) => {
      const f = urunFiyatlari(u);
      const r = resim.get(u.stokKartId);
      return { stokKartId: u.stokKartId, ad: temiz(u.ad), grup: grupAd.get(u.stokGrupId ?? null) || "Grupsuz", fiyat: f?.fiyat ?? null, porsiyonlar: f?.porsiyonlar || [],
        resim: r?.id ?? null, resimBayt: r?.bayt ?? 0, gizli: gizli.has(u.stokKartId), one: one.has(u.stokKartId) };
    });
  },

  async gizle(ctx: DbBaglam, stokKartId: number, gizli: boolean): Promise<{ stokKartId: number; gizli: boolean }> {
    if (typeof gizli !== "boolean") throw ApiError.badRequest("Gizleme durumu geçersiz.");
    const pool = await havuz(ctx);
    await kartVar(pool, stokKartId);
    await ayarYaz(pool, [[`${QRM_GIZLI_ONEK}${stokKartId}`, gizli ? "EVET" : null]]);
    qrMenuOnbellekTemizle(ctx);
    return { stokKartId, gizli };
  },

  /** Öne çıkan (QM13): menünün başındaki şeritte ve grubunun başında, rozetle */
  async oneCikar(ctx: DbBaglam, stokKartId: number, one: boolean): Promise<{ stokKartId: number; one: boolean }> {
    if (typeof one !== "boolean") throw ApiError.badRequest("Öne çıkarma durumu geçersiz.");
    const pool = await havuz(ctx);
    await kartVar(pool, stokKartId);
    await ayarYaz(pool, [[`${QRM_ONE_ONEK}${stokKartId}`, one ? "EVET" : null]]);
    qrMenuOnbellekTemizle(ctx);
    return { stokKartId, one };
  },

  /** Menüdeki gruplar, kayıtlı sırayla (QM15) */
  async gruplar(ctx: DbBaglam): Promise<{ stokGrupId: number | null; ad: string; urunSayisi: number }[]> {
    const pool = await havuz(ctx);
    const ayar = ayarCoz(await ayarSatirlari(pool), null);
    const menu = await menuBolgeyle(ctx, ayar.bolgeId);
    return gruplariSirala(menu.gruplar, ayar.grupSirasi).map((g) => ({ stokGrupId: g.stokGrupId ?? null, ad: g.ad, urunSayisi: menu.urunler.filter((u) => (u.stokGrupId ?? null) === (g.stokGrupId ?? null)).length }));
  },

  async grupSirasiKaydet(ctx: DbBaglam, sira: unknown) {
    const deger = grupSirasiGirdisi(sira);
    const pool = await havuz(ctx);
    await ayarYaz(pool, [[ANAHTARLAR.GRUP_SIRASI, deger]]);
    qrMenuOnbellekTemizle(ctx);
    return this.gruplar(ctx);
  },

  /** Kapak fotoğrafı (QM12); null kaldırır */
  async kapakYaz(ctx: DbBaglam, resim: unknown): Promise<QrMenuDurumu> {
    const r = resimGirdisi(resim);
    await havuz(ctx);
    await UrunResimSqlRepository.syncResimlerForIslem(QRM_KAPAK_TIPI, QRM_LOGO_ISLEM, r ? [r] : [], ctx);
    qrMenuOnbellekTemizle(ctx);
    return this.durum(ctx);
  },
  async personelKapagi(ctx: DbBaglam) {
    const r = await resimOku(ctx, QRM_KAPAK_TIPI, QRM_LOGO_ISLEM);
    if (!r) throw ApiError.notFound("Kapak yok.");
    return r;
  },

  /** Ürün görseli = stok kartı resmi (Stok Kartı penceresiyle aynı kayıt); null kaldırır */
  async urunResmi(ctx: DbBaglam, stokKartId: number, resim: unknown): Promise<{ stokKartId: number; resim: number | null }> {
    const r = resimGirdisi(resim);
    const pool = await havuz(ctx);
    await kartVar(pool, stokKartId);
    await TicariStokSqlRepository.resimYaz(stokKartId, r, ctx);
    qrMenuOnbellekTemizle(ctx);
    return { stokKartId, resim: (await kartResimleri(pool)).get(stokKartId)?.id ?? null };
  },

  /** Personel görsel ucu (gizli ürünler dahil; ekrandaki küçük resimler) */
  async personelResmi(ctx: DbBaglam, stokKartId: number) {
    const r = await resimOku(ctx, STOK_RESIM_TIPI, stokKartId);
    if (!r) throw ApiError.notFound("Görsel yok.");
    return r;
  },
  /**
   * Masa ekranı / garson telefonu / misafir ürün görseli (§17 İ1). Sürümlü istek (menüdeki `resim`) bellekte önbelleklenir: aynı görsel
   * bütün telefonlara veritabanından bir kez okunur. Sürüm yoksa güncel görsel.
   */
  async urunGorseli(ctx: DbBaglam, stokKartId: number, surum: number | null) {
    const r = surum ? await resimOnbellekli(ctx, STOK_RESIM_TIPI, stokKartId, surum) : await resimOku(ctx, STOK_RESIM_TIPI, stokKartId);
    if (!r) throw ApiError.notFound("Görsel yok.");
    return r;
  },
  async personelLogosu(ctx: DbBaglam) {
    const r = await resimOku(ctx, QRM_LOGO_TIPI, QRM_LOGO_ISLEM);
    if (!r) throw ApiError.notFound("Logo yok.");
    return r;
  },

  /** Önizleme: yayında olmasa da menü (yalnız yöneticiye) */
  async onizleme(ctx: DbBaglam): Promise<AcikMenu> { return menuKur(ctx); },

  /** PDF verisi: menü + görselleri okuyan işlev */
  async pdfVerisi(ctx: DbBaglam) {
    const menu = await menuKur(ctx);
    return { menu, musteriNo: await MisafirService.musteriNo(ctx), anahtar: await anahtarGaranti(await havuz(ctx)),
      resim: async (id: number) => (await resimOku(ctx, STOK_RESIM_TIPI, id))?.buf ?? null,
      logo: async () => (await resimOku(ctx, QRM_LOGO_TIPI, QRM_LOGO_ISLEM))?.buf ?? null };
  },

  // ───────────── Açık uçlar (girişsiz) ─────────────
  async acikMenu(musteriNo: string, k: string): Promise<AcikMenu> {
    const f = await firmaCoz(musteriNo, k);
    const m = await menuGetir(f.ctx, f.kisaAd);
    if (!m.acik) throw new ApiError(HttpStatus.FORBIDDEN, KAPALI_ILETI, { kod: "KAPALI" });
    return m;
  },

  /** Ürün görseli: yalnız menüde görünen üründe (gizli / fiyatsız / pasif ürünün görseli verilmez) */
  async acikResim(musteriNo: string, k: string, stokKartId: number) {
    if (!Number.isInteger(stokKartId) || stokKartId <= 0) throw ApiError.notFound("Görsel yok.");
    const f = await firmaCoz(musteriNo, k);
    const m = await menuGetir(f.ctx, f.kisaAd);
    let surum: number | null = null;
    for (const g of m.gruplar) for (const u of g.urunler) if (u.id === stokKartId) surum = u.resim;
    if (!surum) throw ApiError.notFound("Görsel yok.");
    const r = await resimOnbellekli(f.ctx, STOK_RESIM_TIPI, stokKartId, surum);
    if (!r) throw ApiError.notFound("Görsel yok.");
    return r;
  },

  async acikLogo(musteriNo: string, k: string) {
    const f = await firmaCoz(musteriNo, k);
    const m = await menuGetir(f.ctx, f.kisaAd);
    if (!m.logo) throw ApiError.notFound("Logo yok.");
    const r = await resimOnbellekli(f.ctx, QRM_LOGO_TIPI, QRM_LOGO_ISLEM, m.logo);
    if (!r) throw ApiError.notFound("Logo yok.");
    return r;
  },

  async acikKapak(musteriNo: string, k: string) {
    const f = await firmaCoz(musteriNo, k);
    const m = await menuGetir(f.ctx, f.kisaAd);
    if (!m.kapak) throw ApiError.notFound("Kapak yok.");
    const r = await resimOnbellekli(f.ctx, QRM_KAPAK_TIPI, QRM_LOGO_ISLEM, m.kapak);
    if (!r) throw ApiError.notFound("Kapak yok.");
    return r;
  },

  /**
   * Masa QR'ından genel menüye (QM7): masa kodu geçerli ve QR menü yayındaysa menü anahtarı. Misafir sayfası sipariş kapalıyken
   * buraya geçer, açıkken "Menüye göz at" bağlantısı gösterir.
   */
  async masadan(musteriNo: string, q: string): Promise<{ m: string; k: string; masa: string }> {
    const no = musteriNoTemizle(musteriNo);
    if (!no || !qrGecerli(q)) throw ApiError.notFound(BULUNAMADI);
    for (const f of await GarsonAuthService.firmalar(no)) {
      const pool = await havuz(f.ctx);
      const r = (await pool.request().input("Q", sql.VarChar(40), q).query(`SELECT RTRIM(M.AD) AS AD, RTRIM(B.AD) AS BOLGE, M.AKTIF FROM dbo.TODVZ_ADISYON_MASA M
        JOIN dbo.TODVZ_ADISYON_BOLGE B ON B.BOLGE_ID = M.BOLGE_ID WHERE M.QR_ANAHTAR = @Q`)).recordset[0];
      if (!r || !r.AKTIF) continue;
      const ayar = ayarCoz(await ayarSatirlari(pool), null);
      if (!ayar.acik || !ayar.anahtar) throw new ApiError(HttpStatus.FORBIDDEN, KAPALI_ILETI, { kod: "KAPALI" });
      return { m: no, k: ayar.anahtar, masa: [temiz(r.BOLGE), temiz(r.AD)].filter(Boolean).join(" › ") };
    }
    throw ApiError.notFound(BULUNAMADI);
  },
};
