import fs from "fs";
import path from "path";
import sql from "mssql";
import { veritabaniHavuzlariniKapat, setDbCredentials } from "../../config/mssql.config.js";
import { veritabaniHazirliklariniUnut } from "../../config/semaOnbellegi.js";
import { AdminLogSqlRepository } from "../../models/admin/adminLogSql.repository.js";
import { SilmeGecmisiSqlRepository, SilmeGecmisiSatiri } from "../../models/admin/silmeGecmisiSql.repository.js";
import { FirmaDto } from "../../types/admin.types.js";
import { ApiError } from "../../utils/ApiError.js";
import { logger } from "../../utils/logger.js";
import { aktarimCalisiyorMu } from "../aktarim/aktarim.service.js";
import { sifirlamaSuruyorMu } from "../admin/sifirlama.service.js";
import { FirmaService } from "../admin/firma.service.js";
import { kd, klonIle } from "../admin/klon.service.js";
import { geriYuklemeOncesiYedekAdi, secmeliSilmeYedekAdi } from "../admin/silme.service.js";
import { veritabaniniYedekle, yedekKlasorleri } from "../admin/yedek.service.js";
import { devirSuruyorMu } from "../devir/devirKilidi.js";
import { DestekService } from "../destek/destek.service.js";
import { MerkezGirisService } from "../merkezGiris.service.js";
import { OturumService } from "../oturum.service.js";
import { notifyVezneBakiyeDegisti } from "../vezneEventService.js";
import { ServisDevir } from "./servisDevir.js";
import { SilmeDuraklama, veritabaniAnahtari } from "./silmeDuraklama.js";
import {
  CariAlti,
  LISTE_SINIRI,
  SILME_SIRASI,
  SilmeFiltre,
  SilmeIc,
  SilmeSatiri,
  SilmeSuzgeci,
  SilmeTur,
  SuzgecSecenekleri,
  TUMU_SINIRI,
  TURLER,
  cariAltKayitlari,
  cariSilinemezNedeni,
  gibTablolari,
  havuz,
  silmeFiltresiOku,
  suzgecSecenekleri,
  tureGoreFiltre,
  turGecerliMi,
} from "./veriSilmeTurleri.js";

/**
 * Seçerek veri silme işi (docs/VERI_SILME_SERVIS_YOL_HARITASI.md): firma tarafı (Ayarlar › Servis, firma yöneticisi + servis şifresi)
 * ve admin paneli (Yedek & Silme) aynı motoru kullanır.
 * Sıra: denetimler → firma duraklar (V24) → tam yedek Silinen'e (V8; alınamazsa hiçbir şey silinmez) → türler sırayla, her kayıt
 * kendi silme yolundan (V2) → eski yılsa Devri Yenile (V16) → geçmiş + İşlem Kaydı + panele bildirim (V15, V27).
 */

export interface SilmeYapan {
  kaynak: "FIRMA" | "ADMIN";
  /** Ekranda ve geçmişte görünen ad */
  ad: string;
  adminId: number | null;
  /** Firma veritabanındaki KULLANICI_ID (silme yordamlarının kullanıcısı); admin için 1 */
  firmaKullaniciId: number;
}

export interface SilmeSecimi {
  tur: SilmeTur;
  idler: number[];
  /** Ekranda görünen numara (kimlik → no); silinemeyenler listesinde gösterilir */
  nolar?: Record<string, string>;
  /** Ekrandaki satır bilgisi (kimlik → no / tarih / cari / tutar); silinenler listesine yazılır (V31) */
  bilgi?: Record<string, Partial<SatirBilgisi>>;
  /** "Süzgece uyan tümünü sil" (V29): bu süzgece uyan kilitsiz bütün kayıtlar, silme başlarken sunucuda bulunur */
  suzgec?: unknown;
}

export interface SatirBilgisi {
  no: string;
  tarih: string | null;
  cari: string;
  tutar: string;
}

/** Silinen her kayıt (V31): admin Silme geçmişinde "Ayrıntı" */
export interface SilinenKayit extends SatirBilgisi {
  tur: SilmeTur;
  turAdi: string;
  id: number;
  /** Cari kartla birlikte silindiyse cari kodu */
  cariyle?: string;
}

export interface SilinemeyenKayit {
  tur: SilmeTur;
  turAdi: string;
  id: number;
  no: string;
  neden: string;
}

export interface SilmeSonucu {
  turlar: { tur: SilmeTur; turAdi: string; secilen: number; silinen: number }[];
  /** Carilerle birlikte silinen fiş / hareket sayısı */
  cariyleSilinen: number;
  silinemeyenler: SilinemeyenKayit[];
  devir: { yenilendi: boolean; hata: string | null } | null;
}

export interface SilmeIsDurumu {
  silmeId: number;
  durum: "CALISIYOR" | "TAMAM" | "HATA";
  asama: "YEDEK" | "SILME" | "DEVIR" | "BITTI";
  toplam: number;
  islenen: number;
  veritabani: string;
  sonuc: SilmeSonucu | null;
  hata: string | null;
}

const isler = new Map<number, SilmeIsDurumu>();

/** Süreç açıldıktan sonraki ilk çağrıda: önceki süreçten CALISIYOR kalan kayıtlar (uygulama silmenin ortasında kapandı) HATA'ya çekilir */
let yarimKalanlarKapandi = false;
const yarimKalanlariKapat = async (): Promise<void> => {
  if (yarimKalanlarKapandi || isler.size) return;
  yarimKalanlarKapandi = true;
  const n = await SilmeGecmisiSqlRepository.yarimKalanlariKapat().catch(() => 0);
  if (n) logger.warn(`[SERVIS] Yarım kalan ${n} silme kaydı kapatıldı.`);
};
/** Bir silmede en çok kaç kayıt (tek tek seçilen + süzgece uyan tümü) */
const ISTEK_SINIRI = TUMU_SINIRI;

const hataMetni = (e: any): string => String(e?.originalError?.info?.message || e?.message || e || "Bilinmeyen hata").slice(0, 500);

/** Firma bağlantısı (kullanıcı / şifre) havuz kaydına yazılır: admin tarafında da depo fonksiyonları aynı havuzu açar */
const baglan = async (firma: FirmaDto): Promise<{ dbServer: string; dbName: string }> => {
  const b = await MerkezGirisService.firmaBaglantisi(firma.firmaId);
  setDbCredentials(b.dbServer, b.dbName, b.dbUser, b.dbSifre);
  return { dbServer: b.dbServer, dbName: b.dbName };
};

const islemSuruyorMu = (firmaId: number): string | null => {
  if (sifirlamaSuruyorMu(firmaId)) return "Firmada sıfırlama sürüyor.";
  if (aktarimCalisiyorMu(firmaId)) return "Firmada veri aktarımı sürüyor.";
  if (devirSuruyorMu(firmaId)) return "Firmada devir işi sürüyor.";
  return null;
};

export class VeriSilmeService {
  /** Türlerin adları ve hangi türde cari süzgecinin anlamlı olduğu (ekrandaki seçim için) */
  public static turler(): { tur: SilmeTur; ad: string; cariVar: boolean; suzgecler: SilmeSuzgeci[] }[] {
    return SILME_SIRASI.map((t) => ({ tur: t, ad: TURLER[t].ad, cariVar: TURLER[t].cariVar, suzgecler: TURLER[t].suzgecler }));
  }

  public static async liste(firma: FirmaDto, tur: unknown, f: SilmeFiltre): Promise<{ satirlar: SilmeSatiri[]; sinir: number; tasma: boolean }> {
    if (!turGecerliMi(tur)) throw ApiError.badRequest("Geçersiz kayıt türü.");
    const ctx = await baglan(firma);
    const pool = await havuz(ctx);
    const satirlar = await TURLER[tur].liste(pool, tureGoreFiltre(tur, f), await gibTablolari(pool));
    return { satirlar, sinir: LISTE_SINIRI, tasma: satirlar.length >= LISTE_SINIRI };
  }

  /** Süzgece uyan bütün kayıtların sayısı (V29): kilitsizler silinir, kilitliler yalnız bilgi */
  public static async tumu(firma: FirmaDto, tur: unknown, f: SilmeFiltre): Promise<{ adet: number; kilitli: number; tasma: boolean }> {
    if (!turGecerliMi(tur)) throw ApiError.badRequest("Geçersiz kayıt türü.");
    const ctx = await baglan(firma);
    const pool = await havuz(ctx);
    const satirlar = await TURLER[tur].liste(pool, tureGoreFiltre(tur, f), await gibTablolari(pool), TUMU_SINIRI);
    const kilitli = satirlar.filter((s) => s.kilit).length;
    return { adet: satirlar.length - kilitli, kilitli, tasma: satirlar.length >= TUMU_SINIRI };
  }

  /** Bir carinin kartıyla birlikte silinecek kayıtları ve silinemezse nedeni (özet ekranı) */
  public static async cariOzeti(firma: FirmaDto, cariId: number): Promise<{ altKayitlar: { tur: SilmeTur; turAdi: string; satir: SilmeSatiri }[]; neden: string | null }> {
    const ctx = await baglan(firma);
    const pool = await havuz(ctx);
    const alt = await cariAltKayitlari(pool, cariId, await gibTablolari(pool));
    return { altKayitlar: alt.map((a) => ({ ...a, turAdi: TURLER[a.tur].ad })), neden: await cariSilinemezNedeni(pool, cariId, alt) };
  }

  /** Silme başlamadan: devir kilidi ve süren işler (ekranda uyarı için) */
  public static async onDurum(
    firma: FirmaDto
  ): Promise<{ devir: Awaited<ReturnType<typeof ServisDevir.durum>>; engel: string | null; suren: SilmeIsDurumu | null; secenekler: SuzgecSecenekleri }> {
    const devir = await ServisDevir.durum(firma.firmaId);
    const suren = [...isler.values()].find((i) => i.durum === "CALISIYOR" && i.veritabani.toLowerCase() === firma.dbName.toLowerCase()) ?? null;
    const engel = islemSuruyorMu(firma.firmaId) ?? (devir.eskiYil && devir.kilitli ? "Devredilmiş geçmiş kilitli." : null);
    // Süzgeç seçimleri (istatistik kodu, vezne); okunamazsa ekran süzgeçsiz çalışır
    const secenekler = await baglan(firma)
      .then((ctx) => havuz(ctx))
      .then((pool) => suzgecSecenekleri(pool))
      .catch((e: any) => {
        logger.warn(`[SERVIS] Süzgeç seçenekleri okunamadı (${firma.dbName}): ${e?.message}`);
        return { istatistikler: [], vezneler: [] } as SuzgecSecenekleri;
      });
    return { devir, engel, suren, secenekler };
  }

  public static durum(silmeId: number, firmaId?: number): SilmeIsDurumu | null {
    const is = isler.get(silmeId);
    if (!is) return null;
    if (firmaId !== undefined && (is as any).firmaId !== firmaId) return null;
    return is;
  }

  public static async baslat(firma: FirmaDto, yapan: SilmeYapan, secim: SilmeSecimi[], onayVeritabani: string): Promise<SilmeIsDurumu> {
    // İkinci onay veritabanı adını taşır (V12); başka veritabanına yanlışlıkla silme gitmesin
    if (String(onayVeritabani || "").trim().toLowerCase() !== firma.dbName.toLowerCase()) {
      throw ApiError.badRequest(`Onaylanan veritabanı (${onayVeritabani || "—"}) girilen veritabanıyla (${firma.dbName}) aynı değil.`);
    }
    const suren = islemSuruyorMu(firma.firmaId);
    if (suren) throw ApiError.conflict(suren);
    if (!(await SilmeGecmisiSqlRepository.tabloVarMi())) throw ApiError.badRequest("Merkez veritabanı güncel değil (göç 007_servis_silme çalıştırılmamış).");
    await yarimKalanlariKapat();
    const devir = await ServisDevir.kilitliyseEngelle(firma.firmaId);
    const ctx = await baglan(firma);

    const temiz = new Map<SilmeTur, Set<number>>();
    const bilgiler = new Map<string, SatirBilgisi>();
    const metinKes = (v: unknown, n: number) => String(v ?? "").slice(0, n);
    const ekle = (tur: SilmeTur, id: number, b: Partial<SatirBilgisi> | undefined) => {
      const k = temiz.get(tur) ?? new Set<number>();
      k.add(id);
      temiz.set(tur, k);
      if (b) bilgiler.set(`${tur}:${id}`, { no: metinKes(b.no, 60), tarih: b.tarih ? metinKes(b.tarih, 30) : null, cari: metinKes(b.cari, 120), tutar: metinKes(b.tutar, 60) });
    };
    let gibPool: { pool: sql.ConnectionPool; gib: Awaited<ReturnType<typeof gibTablolari>> } | null = null;
    for (const s of secim || []) {
      if (!turGecerliMi(s?.tur)) throw ApiError.badRequest("Geçersiz kayıt türü.");
      const nolar = s.nolar && typeof s.nolar === "object" ? s.nolar : {};
      const bilgi = s.bilgi && typeof s.bilgi === "object" ? s.bilgi : {};
      for (const id of s.idler || []) {
        if (!Number.isInteger(Number(id)) || Number(id) <= 0) continue;
        const b = bilgi[String(id)] ?? (nolar[String(id)] != null ? { no: nolar[String(id)] } : undefined);
        ekle(s.tur, Number(id), b);
      }
      // Süzgece uyan tümü (V29): kilitliler alınmaz
      if (s.suzgec && typeof s.suzgec === "object") {
        if (!gibPool) {
          const pool = await havuz(ctx);
          gibPool = { pool, gib: await gibTablolari(pool) };
        }
        const satirlar = await TURLER[s.tur].liste(gibPool.pool, tureGoreFiltre(s.tur, silmeFiltresiOku(s.suzgec)), gibPool.gib, TUMU_SINIRI);
        for (const r of satirlar) if (!r.kilit) ekle(s.tur, r.id, r);
      }
    }
    const toplam = [...temiz.values()].reduce((a, s) => a + s.size, 0);
    if (!toplam) throw ApiError.badRequest("Silinecek kayıt seçilmedi (süzgece uyan kilitsiz kayıt yok).");
    if (toplam > ISTEK_SINIRI) throw ApiError.badRequest(`Bir seferde en çok ${ISTEK_SINIRI} kayıt silinebilir; süzgeci daraltın.`);

    const anahtar = veritabaniAnahtari(ctx.dbServer, ctx.dbName);
    const istek = { secim: [...temiz.entries()].map(([tur, s]) => ({ tur, idler: [...s] })), kaynak: yapan.kaynak };
    // Veritabanı önce ayrılır (aynı anda ikinci silme geçmişe satır bırakmadan reddedilir), sonra geçmiş satırı açılır
    if (!SilmeDuraklama.baslat(anahtar, { silmeId: 0, veritabani: firma.dbName, yapan: yapan.ad, baslangic: new Date().toISOString(), asama: "YEDEK", toplam, islenen: 0 })) {
      throw ApiError.conflict("Bu veritabanında başka bir servis işlemi sürüyor; bitmesini bekleyin.");
    }
    let silmeId: number;
    try {
      silmeId = await SilmeGecmisiSqlRepository.baslat({ firmaId: firma.firmaId, dbName: firma.dbName, yapan: `${yapan.kaynak === "ADMIN" ? "admin" : "firma"}:${yapan.ad}`, istek });
    } catch (e) {
      SilmeDuraklama.bitir(anahtar);
      throw e;
    }
    SilmeDuraklama.guncelle(anahtar, { silmeId });
    const is: SilmeIsDurumu & { firmaId: number } = {
      silmeId,
      firmaId: firma.firmaId,
      durum: "CALISIYOR",
      asama: "YEDEK",
      toplam,
      islenen: 0,
      veritabani: firma.dbName,
      sonuc: null,
      hata: null,
    };
    isler.set(silmeId, is);
    if (isler.size > 100) for (const k of [...isler.keys()].slice(0, isler.size - 100)) if (isler.get(k)?.durum !== "CALISIYOR") isler.delete(k);
    void this.calis(is, firma, ctx, anahtar, yapan, temiz, bilgiler, devir.eskiYil);
    return is;
  }

  private static async calis(
    is: SilmeIsDurumu & { firmaId: number },
    firma: FirmaDto,
    ctx: { dbServer: string; dbName: string },
    anahtar: string,
    yapan: SilmeYapan,
    secim: Map<SilmeTur, Set<number>>,
    bilgiler: Map<string, SatirBilgisi>,
    eskiYil: boolean
  ): Promise<void> {
    const sinyal = setInterval(() => void SilmeGecmisiSqlRepository.sinyal(is.silmeId).catch(() => undefined), 30_000);
    const sonuc: SilmeSonucu = { turlar: [], cariyleSilinen: 0, silinemeyenler: [], devir: null };
    const kayitlar: SilinenKayit[] = [];
    const bilgi = (tur: SilmeTur, id: number): SatirBilgisi => bilgiler.get(`${tur}:${id}`) ?? { no: String(id), tarih: null, cari: "", tutar: "" };
    let silinen = 0;
    let hata: string | null = null;
    try {
      // 1) Tam yedek: alınamazsa hiçbir şey silinmez
      const { silinen: klasor } = await yedekKlasorleri();
      if (path.win32.isAbsolute(klasor)) fs.mkdirSync(klasor, { recursive: true });
      const dosya = path.win32.join(klasor, secmeliSilmeYedekAdi(firma.firmaKodu));
      try {
        await veritabaniniYedekle(firma.dbName, dosya);
      } catch (e: any) {
        throw new Error(`Silmeden önce yedek alınamadı; hiçbir kayıt silinmedi. (${hataMetni(e)})`);
      }
      await SilmeGecmisiSqlRepository.yedekYaz(is.silmeId, dosya);

      // 2) Türler sırayla
      is.asama = "SILME";
      SilmeDuraklama.guncelle(anahtar, { asama: "SILME" });
      const pool = await havuz(ctx);
      const gib = await gibTablolari(pool);
      const ic: SilmeIc = { ctx, kullaniciId: yapan.firmaKullaniciId || 1 };
      const silinenler = new Map<SilmeTur, Set<number>>();
      const silindi = (t: SilmeTur, id: number) => {
        const s = silinenler.get(t) ?? new Set<number>();
        s.add(id);
        silinenler.set(t, s);
      };
      const ilerle = () => {
        is.islenen++;
        SilmeDuraklama.guncelle(anahtar, { islenen: is.islenen });
      };

      for (const tur of SILME_SIRASI) {
        const idler = secim.get(tur);
        if (!idler?.size) continue;
        const tanim = TURLER[tur];
        let turSilinen = 0;
        for (const id of idler) {
          if (silinenler.get(tur)?.has(id)) {
            ilerle();
            continue;
          }
          try {
            if (tur === "CARI_KART") {
              const cariNo = bilgi(tur, id).no;
              const n = await this.cariSil(id, ic, pool, gib, silinenler, silindi, (a) =>
                kayitlar.push({ tur: a.tur, turAdi: TURLER[a.tur].ad, id: a.satir.id, no: a.satir.no, tarih: a.satir.tarih, cari: a.satir.cari, tutar: a.satir.tutar, cariyle: cariNo })
              );
              sonuc.cariyleSilinen += n;
            } else {
              await tanim.sil(id, ic, pool);
              silindi(tur, id);
            }
            kayitlar.push({ tur, turAdi: tanim.ad, id, ...bilgi(tur, id) });
            turSilinen++;
            silinen++;
          } catch (e: any) {
            sonuc.silinemeyenler.push({ tur, turAdi: tanim.ad, id, no: bilgi(tur, id).no || String(id), neden: hataMetni(e) });
          }
          ilerle();
        }
        sonuc.turlar.push({ tur, turAdi: tanim.ad, secilen: idler.size, silinen: turSilinen });
      }
      notifyVezneBakiyeDegisti({ type: "servis_silme", silmeId: is.silmeId });

      // 3) Eski yılsa Devri Yenile (V16); hata silmeyi geri almaz (V17, V25)
      if (eskiYil && silinen > 0) {
        is.asama = "DEVIR";
        SilmeDuraklama.guncelle(anahtar, { asama: "DEVIR" });
        sonuc.devir = await ServisDevir.yenile(
          firma.firmaId,
          { admin: yapan.kaynak === "ADMIN", adminId: yapan.adminId, ad: `${yapan.ad} (Servis silmesi)`, firmaKullaniciId: yapan.firmaKullaniciId || null },
          { veritabani: firma.dbName, silmeId: is.silmeId }
        );
      }

      await SilmeGecmisiSqlRepository.bitir(is.silmeId, { durum: "TAMAM", sonuc, silinen: silinen + sonuc.cariyleSilinen, silinemeyen: sonuc.silinemeyenler.length, kayitlar });
    } catch (e: any) {
      hata = hataMetni(e);
      logger.error(`[SERVIS] Silme #${is.silmeId} (${firma.dbName}) hata: ${hata}`);
      await SilmeGecmisiSqlRepository.bitir(is.silmeId, { durum: "HATA", sonuc, silinen: silinen + sonuc.cariyleSilinen, silinemeyen: sonuc.silinemeyenler.length, hata, kayitlar }).catch(() => undefined);
    } finally {
      clearInterval(sinyal);
      SilmeDuraklama.bitir(anahtar);
    }
    const durum: SilmeIsDurumu["durum"] = hata ? "HATA" : "TAMAM";

    // İşlem Kaydı + panele bildirim (V15, V27)
    const ozet = sonuc.turlar.filter((t) => t.silinen).map((t) => `${t.turAdi}: ${t.silinen}`).join(", ") || "kayıt silinmedi";
    await AdminLogSqlRepository.islemLogu({
      adminId: yapan.adminId,
      islem: durum === "TAMAM" ? "VERI_SILINDI" : "VERI_SILINEMEDI",
      hedefTur: "FIRMA",
      hedefId: firma.firmaId,
      yeni: { silmeId: is.silmeId, veritabani: firma.dbName, yapan: `${yapan.kaynak}:${yapan.ad}`, turlar: sonuc.turlar, cariyleSilinen: sonuc.cariyleSilinen, silinemeyen: sonuc.silinemeyenler.length, hata },
    }).catch(() => undefined);
    if (yapan.kaynak === "FIRMA") {
      void DestekService.sistemOlayi({
        firmaId: firma.firmaId,
        olay: "VERI_SILME",
        baslik: durum === "TAMAM" ? "Servis: seçerek veri silindi" : "Servis: veri silme yarıda kaldı",
        metin:
          `${yapan.ad}, Ayarlar › Servis ekranından ${firma.dbName} veritabanında seçerek silme yaptı (silme no ${is.silmeId}). ` +
          `${ozet}${sonuc.cariyleSilinen ? `; carilerle birlikte ${sonuc.cariyleSilinen} kayıt` : ""}.` +
          `${sonuc.silinemeyenler.length ? ` Silinemeyen: ${sonuc.silinemeyenler.length}.` : ""}` +
          `${hata ? ` Hata: ${hata}` : ""}${sonuc.devir && !sonuc.devir.yenilendi ? ` Devri Yenile yapılamadı: ${sonuc.devir.hata}` : ""}`,
        onemli: durum !== "TAMAM",
      });
    }
    // Ekran "bitti"yi ancak duraklama kalkıp kayıtlar yazıldıktan sonra görür
    is.sonuc = sonuc;
    is.hata = hata;
    is.asama = "BITTI";
    is.durum = durum;
  }

  /** Cari: önce silinebilir mi (V5), sonra gönderilmemiş fişleri ve hareketleri türlerin sırasıyla, en son kart */
  private static async cariSil(
    cariId: number,
    ic: SilmeIc,
    pool: Awaited<ReturnType<typeof havuz>>,
    gib: Awaited<ReturnType<typeof gibTablolari>>,
    silinenler: Map<SilmeTur, Set<number>>,
    silindi: (t: SilmeTur, id: number) => void,
    altSilindi: (a: CariAlti) => void
  ): Promise<number> {
    const alt: CariAlti[] = await cariAltKayitlari(pool, cariId, gib);
    const neden = await cariSilinemezNedeni(pool, cariId, alt);
    if (neden) throw new Error(neden);
    let n = 0;
    for (const a of alt) {
      if (silinenler.get(a.tur)?.has(a.satir.id)) continue;
      try {
        await TURLER[a.tur].sil(a.satir.id, ic, pool);
      } catch (e: any) {
        throw new Error(`${TURLER[a.tur].ad} ${a.satir.no || a.satir.id} silinemedi, cari kart silinmedi (önceki kayıtları silindi): ${hataMetni(e)}`);
      }
      silindi(a.tur, a.satir.id);
      altSilindi(a);
      n++;
    }
    await TURLER.CARI_KART.sil(cariId, ic, pool);
    silindi("CARI_KART", cariId);
    return n;
  }

  // ── Admin: geçmiş ve geri yükleme (V9, V15) ──

  public static async gecmis(firmaId: number): Promise<SilmeGecmisiSatiri[]> {
    if (!(await SilmeGecmisiSqlRepository.tabloVarMi())) return [];
    await yarimKalanlariKapat();
    const liste = await SilmeGecmisiSqlRepository.firmaListesi(firmaId);
    // Bellekteki süren iş (sunucu yeniden başlamadıysa) ilerlemeyi de taşır
    return liste.map((s) => ({ ...s, ilerleme: isler.get(s.silmeId) ?? null }) as any);
  }

  /** Bir silmede silinen kayıtlar (V31) */
  public static async silinenler(firmaId: number, silmeId: number): Promise<{ kayitlar: SilinenKayit[]; saklandi: boolean }> {
    const s = await SilmeGecmisiSqlRepository.getir(silmeId);
    if (!s || s.firmaId !== firmaId) throw ApiError.notFound("Silme kaydı bulunamadı.");
    const k = await SilmeGecmisiSqlRepository.silinenler(silmeId);
    return { kayitlar: (k ?? []) as SilinenKayit[], saklandi: k !== null };
  }

  /**
   * Silme yedeğinden geri yükleme: veritabanı yedeğin alındığı ana döner (V8). Önce bugünkü hâlin güvenlik yedeği alınır;
   * oturumlar kapanır, veritabanı tek kullanıcıya alınıp yedek üzerine yazılır. Eski yılsa Devri Yenile yeniden çalışır.
   */
  public static async geriYukle(adminId: number, adminAd: string, firmaId: number, silmeId: number, onayKodu: string): Promise<{ guvenlikYedegi: string; devir: { yenilendi: boolean; hata: string | null } | null }> {
    const firma = await FirmaService.getir(firmaId);
    if ((onayKodu || "").trim().toUpperCase() !== firma.firmaKodu.toUpperCase()) throw ApiError.badRequest("Onay için firma kodunu aynen yazın.");
    const s = await SilmeGecmisiSqlRepository.getir(silmeId);
    if (!s || s.firmaId !== firmaId) throw ApiError.notFound("Silme kaydı bulunamadı.");
    if (s.durum === "CALISIYOR") throw ApiError.conflict("Bu silme henüz bitmedi.");
    if (!s.yedekDosyasi || s.yedekSilindi) throw ApiError.badRequest("Bu silmenin yedeği yok ya da 30 gün dolduğu için temizlendi.");
    if (s.dbName.toLowerCase() !== firma.dbName.toLowerCase()) throw ApiError.badRequest(`Yedek ${s.dbName} veritabanının; firmanın veritabanı artık ${firma.dbName}.`);
    if (fs.existsSync(path.win32.dirname(s.yedekDosyasi)) && !fs.existsSync(s.yedekDosyasi)) throw ApiError.badRequest(`Yedek dosyası bulunamadı: ${s.yedekDosyasi}`);
    const suren = islemSuruyorMu(firmaId);
    if (suren) throw ApiError.conflict(suren);

    const ctx = await baglan(firma);
    const anahtar = veritabaniAnahtari(ctx.dbServer, ctx.dbName);
    if (!SilmeDuraklama.baslat(anahtar, { silmeId, veritabani: firma.dbName, yapan: adminAd, baslangic: new Date().toISOString(), asama: "GERI_YUKLEME", toplam: 0, islenen: 0 })) {
      throw ApiError.conflict("Bu veritabanında bir silme sürüyor; bitmesini bekleyin.");
    }
    try {
      const { silinen: klasor } = await yedekKlasorleri();
      const guvenlik = path.win32.join(klasor, geriYuklemeOncesiYedekAdi(firma.firmaKodu));
      try {
        await veritabaniniYedekle(firma.dbName, guvenlik);
      } catch (e: any) {
        throw ApiError.badRequest(`Geri yüklemeden önce güvenlik yedeği alınamadı; hiçbir şey değişmedi. (${hataMetni(e)})`);
      }
      OturumService.onbellegiTemizle();
      await veritabaniHavuzlariniKapat(firma.dbServer, firma.dbName).catch(() => undefined);
      await klonIle("master", async (pool) => {
        const db = kd(firma.dbName);
        await pool.request().batch(`ALTER DATABASE ${db} SET SINGLE_USER WITH ROLLBACK IMMEDIATE;`);
        try {
          await pool.request().input("yol", sql.NVarChar(400), s.yedekDosyasi).query(`RESTORE DATABASE ${db} FROM DISK = @yol WITH REPLACE, RECOVERY`);
        } finally {
          await pool.request().batch(`ALTER DATABASE ${db} SET MULTI_USER;`).catch((e: any) => logger.error(`[SERVIS] ${firma.dbName} MULTI_USER'a alınamadı: ${e?.message}`));
          await pool.request().batch(`ALTER DATABASE ${db} SET AUTO_CLOSE OFF WITH NO_WAIT;`).catch(() => undefined);
        }
      });
      veritabaniHazirliklariniUnut(firma.dbName);
      MerkezGirisService.baglantiOnbelleginiTemizle(firmaId);
      await AdminLogSqlRepository.islemLogu({
        adminId,
        islem: "SILME_GERI_YUKLENDI",
        hedefTur: "FIRMA",
        hedefId: firmaId,
        yeni: { geriYukleme: true, silmeId, yedek: s.yedekDosyasi, guvenlikYedegi: guvenlik },
      });
      const devir = (await ServisDevir.durum(firmaId)).eskiYil
        ? await ServisDevir.yenile(firmaId, { admin: true, adminId, ad: `${adminAd} (silme yedeğinden geri yükleme)`, firmaKullaniciId: null }, { veritabani: firma.dbName, silmeId })
        : null;
      return { guvenlikYedegi: guvenlik, devir };
    } finally {
      SilmeDuraklama.bitir(anahtar);
    }
  }
}
