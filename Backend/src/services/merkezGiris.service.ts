import { LisansSqlRepository } from "../models/admin/lisansSql.repository.js";
import sql from "mssql";
import { PaketSqlRepository } from "../models/admin/paketSql.repository.js";
import { env } from "../config/env.config.js";
import { getDbPool } from "../config/mssql.config.js";
import { FirmaSqlRepository } from "../models/admin/firmaSql.repository.js";
import { DevirSqlRepository } from "../models/admin/devirSql.repository.js";
import { KullaniciSqlRepository } from "../models/admin/kullaniciSql.repository.js";
import { AdminLogSqlRepository } from "../models/admin/adminLogSql.repository.js";
import {
  ESKI_SIFRE_ISARETI,
  FirmaDto,
  GirisRedKodu,
  MerkezKullanici,
  MerkezOturumBilgisi,
} from "../types/admin.types.js";
import { ApiError } from "../utils/ApiError.js";
import { HttpStatus } from "../constants/httpStatusCodes.js";
import { ResponseMessages } from "../constants/responseMessages.js";
import { sahteSifreDogrula, sifreDogrula, sifreHashle, sifreKuralHatasi } from "../utils/sifre.utils.js";
import { comparePassword, hashPassword } from "../utils/password.utils.js";
import {
  autoCloseKapat,
  baglantiDene,
  baglantiHatasi,
  baglantiSina,
  firmaDbAnahtari,
  girisReddiMi,
  yedegeGecilirMi,
} from "./admin/firmaBaglanti.service.js";
import { sifreCoz } from "../utils/kripto.utils.js";
import { ModulSqlRepository } from "../models/admin/modulSql.repository.js";
import { SifreKasasiService } from "./admin/sifreKasasi.service.js";
import { sifreDegisimiZorunlu } from "../utils/sifreZorunlulugu.js";
import { AyarSqlRepository } from "../models/admin/ayarSql.repository.js";

/**
 * Kullanıcı uygulamasının (likyakuyum.com) merkez — LIKYA_ADMIN — kontrolü
 * (docs/ADMIN_PANEL_YOL_HARITASI.md, Faz 3). MERKEZ_GIRIS=kapali iken bu servis hiç devreye girmez ve giriş
 * eskisi gibi yalnızca firma veritabanındaki TODVZ_KULLANICI ile çalışır.
 */

export interface Istemci {
  ip: string;
  tarayici: string;
}

export interface MerkezBaglam {
  firma: FirmaDto;
  kullanici: MerkezKullanici;
}

const RED_MESAJI: Record<GirisRedKodu, string> = {
  FIRMA_KAYITSIZ: "Bu veritabanı sistemde kayıtlı bir firmaya ait değil. Lütfen hizmet sağlayıcınızla iletişime geçiniz.",
  FIRMA_DONDURULDU: "Hesabınız donduruldu. Lütfen hizmet sağlayıcınızla iletişime geçiniz.",
  FIRMA_PASIF: "Bu hesap kullanımda değil. Lütfen hizmet sağlayıcınızla iletişime geçiniz.",
  LISANS_BITTI: "Hesabınız donduruldu: lisans süreniz doldu. Lütfen hizmet sağlayıcınızla iletişime geçiniz.",
  KULLANICI_PASIF: "Kullanıcı hesabınız kapatılmış. Lütfen hizmet sağlayıcınızla iletişime geçiniz.",
  MUSTERI_NO_BULUNAMADI: "Müşteri no veya seçilen veritabanı bulunamadı. Lütfen kontrol ediniz.",
  BAGLANTI_EKSIK: "Firma veritabanı bağlantı bilgisi eksik. Lütfen hizmet sağlayıcınızla iletişime geçiniz.",
};

/** Firma veritabanı bağlantısı (şifre çözülmüş). Yalnızca sunucuda tutulur; token'a ve tarayıcıya gitmez. */
export interface FirmaBaglantisi {
  dbServer: string;
  dbName: string;
  dbUser: string;
  dbSifre: string;
}

/*
 * Firma bağlantısı önbelleği. 01.12.2026 kesintisi: Canlıya Geçir backend'i yeniden başlatınca önbellek boşaldı, açık
 * ekranların (vezne izleme, /auth/me …) aynı anda gelen yüzlerce isteğinin HER BİRİ deneme bağlantısı açıp kapattı;
 * AUTO_CLOSE'lu veritabanları her kapanışta kapanıp açıldı, girişler düştü, SQL ~16 dk yanıt veremedi. Bu yüzden:
 *  - aynı firma için aynı anda tek kurulum yürür, gelen istekler onu bekler (tek uçuş);
 *  - kurulamayınca hata kısa süre saklanır, bu sürede gelen istekler bağlantı açmadan aynı hatayı alır;
 *  - 5 dk dolunca firma kaydı yeniden okunur; bilgi değişmemişse yeni deneme bağlantısı açılmaz.
 */
const BAGLANTI_ONBELLEK_MS = 5 * 60 * 1000;
const BAGLANTI_HATA_MS = 10 * 1000;
/** Giriş reddinde (veritabanı o an açılıyor olabilir) yedeğe geçmeden önce bir kez daha denenir. */
const GIRIS_RED_BEKLEME_MS = 1000;

interface BaglantiKaydi {
  baglanti: FirmaBaglantisi;
  zaman: number;
  /** Firma kaydından çıkan bilgi (sunucu, veritabanı, kullanıcı, şifre): değişip değişmediğine bakılır */
  kaynak: string;
  /** Firmanın kendi bilgisiyle değil, .env'deki girişle bağlanıldı */
  yedek: boolean;
}
const baglantiOnbellegi = new Map<number, BaglantiKaydi>();
const baglantiHatalari = new Map<number, { hata: unknown; zaman: number }>();
const surenKurulumlar = new Map<number, Promise<FirmaBaglantisi>>();
/** Önbellek temizlenince artar: temizlemeden önce başlamış kurulumun sonucu önbelleğe yazılmaz. */
let onbellekNesli = 0;

const bekle = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Müşteri no yazımı: boşluksuz, büyük harf (panelde de böyle kaydedilir). */
export const musteriNoTemizle = (v: string): string => String(v || "").replace(/\s+/g, "").toUpperCase();

/** Giriş ekranı pencereyi yanıttaki errors.kod'a göre açar. */
const redHatasi = (kod: GirisRedKodu): ApiError => new ApiError(HttpStatus.FORBIDDEN, RED_MESAJI[kod], { kod });

/** Lisans bitince giriş penceresinde panelden ayarlanan iletişim bilgisi de gösterilir (K18). */
const girisRedHatasi = async (kod: GirisRedKodu): Promise<ApiError> => {
  if (kod !== "LISANS_BITTI") return redHatasi(kod);
  const a = await AyarSqlRepository.tumu();
  return new ApiError(HttpStatus.FORBIDDEN, RED_MESAJI[kod], {
    kod,
    iletisim: { telefon: a.LISANS_ILETISIM_TELEFON, eposta: a.LISANS_ILETISIM_EPOSTA, metin: a.LISANS_ILETISIM_METIN },
  });
};

/** Firmanın şu an çalışmasına engel olan durum; yoksa null. Lisansı hiç tanımlanmamış firma engellenmez. */
export const firmaEngeli = (firma: FirmaDto): GirisRedKodu | null => {
  if (firma.durum === "PASIF" || firma.durum === "SILINECEK" || firma.durum === "SILINDI") return "FIRMA_PASIF";
  if (firma.durum === "DONDURULMUS") return "FIRMA_DONDURULDU";
  if (firma.lisansDurumu === "BITMIS") return "LISANS_BITTI";
  return null;
};

export class MerkezGirisService {
  public static aktifMi(): boolean {
    // Kurulumda (exe) merkez veritabanı yoktur: .env'de MERKEZ_GIRIS yanlışlıkla "zorunlu" olsa da devreye girmez
    return !env.KURULUM_MODU && env.MERKEZ_GIRIS === "zorunlu";
  }

  /** Girişin 1. adımı: bağlanılan sunucu+veritabanından firmayı bul, durumunu ve lisansını denetle. */
  public static async firmaKontrol(
    dbServer: string,
    dbName: string,
    kullaniciAdi: string,
    istemci: Istemci
  ): Promise<FirmaDto> {
    const { anahtar } = firmaDbAnahtari(dbServer, dbName);
    const firma = await FirmaSqlRepository.anahtarIleBul(anahtar);

    const engel: GirisRedKodu | null = firma ? firmaEngeli(firma) : "FIRMA_KAYITSIZ";
    if (engel) {
      await AdminLogSqlRepository.girisLogu({
        tur: "KULLANICI",
        firmaId: firma?.firmaId ?? null,
        kullaniciAdi,
        basarili: false,
        redNedeni: firma ? engel : `${engel}: ${anahtar}`,
        ...istemci,
      });
      throw await girisRedHatasi(engel);
    }
    return firma!;
  }

  /**
   * Giriş ekranı: müşteri noya bağlı veritabanları (firma ünvanı + DB adı). Yıl sonu devrinde (docs/DEVIR_YOL_HARITASI.md K6) geçişi
   * yapılmış eski yıl listede kalır, `yeniYilFirmaId` ile en yeni yılını gösterir: ekran son kullanılan yıl yerine onu seçer.
   */
  public static async musteriVeritabanlari(
    musteriNo: string
  ): Promise<{ firmaId: number; unvan: string; dbName: string; yeniYilFirmaId?: number }[]> {
    const no = musteriNoTemizle(musteriNo);
    if (!no) return [];
    const liste = await FirmaSqlRepository.musteriNoIleListele(no);
    const devirler = await DevirSqlRepository.musteriDevirleri(liste.map((f) => f.firmaId)).catch(() => []);
    const sonraki = new Map(devirler.filter((d) => d.durum === "TAMAM" && d.gecisYapildi && d.hedefFirmaId).map((d) => [d.kaynakFirmaId, d.hedefFirmaId!]));
    const listede = new Set(liste.map((f) => f.firmaId));
    const enYeni = (id: number): number => {
      let x = id;
      for (let i = 0; i < 20; i++) {
        const s = sonraki.get(x);
        if (!s || !listede.has(s)) break;
        x = s;
      }
      return x;
    };
    return liste.map(({ firmaId, unvan, dbName }) => {
      const y = enYeni(firmaId);
      return y !== firmaId ? { firmaId, unvan, dbName, yeniYilFirmaId: y } : { firmaId, unvan, dbName };
    });
  }

  /**
   * Müşteri no ile girişin 1. adımı: seçilen firma gerçekten bu müşteri noya ait mi, çalışabilir durumda mı.
   * Müşteri no ile firma uyuşmazsa (başka müşterinin firmaId'si gönderilmişse) kayıtsız gibi reddedilir.
   */
  public static async musteriFirmaKontrol(
    musteriNo: string,
    firmaId: number,
    kullaniciAdi: string,
    istemci: Istemci
  ): Promise<FirmaDto> {
    const no = musteriNoTemizle(musteriNo);
    const firma = await FirmaSqlRepository.idIleBul(firmaId);
    // Kurulum (exe) firmaları web'den girmez; kendi bilgisayarlarındaki programı kullanır
    const eslesir = !!firma && !!no && (firma.musteriNo || "").toUpperCase() === no && firma.baglantiModu !== "setup";

    const engel: GirisRedKodu | null = eslesir ? firmaEngeli(firma!) : "MUSTERI_NO_BULUNAMADI";
    if (engel) {
      await AdminLogSqlRepository.girisLogu({
        tur: "KULLANICI",
        firmaId: eslesir ? firma!.firmaId : null,
        kullaniciAdi,
        basarili: false,
        redNedeni: eslesir ? engel : `${engel}: ${no} / ${firmaId}`,
        ...istemci,
      });
      throw await girisRedHatasi(engel);
    }
    return firma!;
  }

  /**
   * Alan değiştirme: oturumdaki firmayla aynı müşteri noya bağlı, çalışabilir durumdaki firmalardan kullanıcının aynı adla
   * açık (AKTIF) kaydı olanlar. Bulunulan firma her zaman listededir (ilk sırada değil, müşteri no listesindeki yerinde).
   */
  public static async kullaniciAlanlari(
    firmaId: number,
    kullaniciAdi: string
  ): Promise<{ firmaId: number; unvan: string; dbName: string }[]> {
    const mevcut = await FirmaSqlRepository.idIleBul(firmaId);
    if (!mevcut) return [];
    const kendisi = { firmaId: mevcut.firmaId, unvan: mevcut.unvan, dbName: mevcut.dbName };
    const no = musteriNoTemizle(mevcut.musteriNo || "");
    if (!no) return [kendisi];

    const sonuc: { firmaId: number; unvan: string; dbName: string }[] = [];
    for (const f of await FirmaSqlRepository.musteriNoIleListele(no)) {
      if (f.firmaId === firmaId) {
        sonuc.push(kendisi);
        continue;
      }
      const firma = await FirmaSqlRepository.idIleBul(f.firmaId);
      if (!firma || firmaEngeli(firma)) continue;
      const k = await KullaniciSqlRepository.adIleBul(f.firmaId, kullaniciAdi);
      if (k && k.durum === "AKTIF") sonuc.push({ firmaId: f.firmaId, unvan: f.unvan, dbName: f.dbName });
    }
    if (!sonuc.some((x) => x.firmaId === firmaId)) sonuc.unshift(kendisi);
    return sonuc;
  }

  /**
   * Alan değiştirmenin denetimi: hedef firma oturumdaki firmayla aynı müşteri noya bağlı mı, çalışabilir mi, kullanıcının
   * orada aynı adla açık kaydı var mı. Şifre sorulmaz (kullanıcı kararı); reddedilen her deneme giriş günlüğüne yazılır.
   */
  public static async alanFirmaKontrol(
    mevcutFirmaId: number,
    hedefFirmaId: number,
    kullaniciAdi: string,
    istemci: Istemci
  ): Promise<MerkezBaglam> {
    const [mevcut, hedef] = await Promise.all([FirmaSqlRepository.idIleBul(mevcutFirmaId), FirmaSqlRepository.idIleBul(hedefFirmaId)]);
    const reddet = async (neden: string, hata: ApiError): Promise<never> => {
      await AdminLogSqlRepository.girisLogu({
        tur: "KULLANICI",
        firmaId: hedef ? hedef.firmaId : null,
        kullaniciAdi,
        basarili: false,
        redNedeni: `ALAN_DEGISTIR: ${neden} (${mevcutFirmaId} → ${hedefFirmaId})`,
        ...istemci,
      });
      throw hata;
    };

    const no = musteriNoTemizle(mevcut?.musteriNo || "");
    const eslesir = !!hedef && !!no && musteriNoTemizle(hedef.musteriNo || "") === no && hedef.baglantiModu !== "setup";
    if (!eslesir) return reddet("müşteri no uyuşmuyor", ApiError.forbidden("Seçilen alan bu müşteriye ait değil."));
    const engel = firmaEngeli(hedef!);
    if (engel) return reddet(engel, await girisRedHatasi(engel));
    const kullanici = await KullaniciSqlRepository.adIleBul(hedef!.firmaId, kullaniciAdi);
    if (!kullanici || kullanici.durum !== "AKTIF") {
      return reddet(
        "kullanıcı yok ya da pasif",
        ApiError.forbidden("Bu alanda aynı adla tanımlı, açık bir kullanıcınız yok. Lütfen firma yöneticinize başvurunuz.")
      );
    }
    return { firma: hedef!, kullanici };
  }

  /** Alan değiştirme başarılı: hedef firmadaki kullanıcının son girişi ve giriş günlüğü (normal giriş gibi) */
  public static async alanGecisiKaydet(b: MerkezBaglam, istemci: Istemci): Promise<void> {
    await KullaniciSqlRepository.girisSonucuYaz(b.kullanici.kullaniciId, true);
    await AdminLogSqlRepository.girisLogu({
      tur: "KULLANICI",
      firmaId: b.firma.firmaId,
      kullaniciAdi: b.kullanici.kullaniciAdi,
      basarili: true,
      ...istemci,
    });
  }

  /** Firmanın kayıtlı veritabanı bağlantısı; kullanıcı adı / şifre eksikse ya da çözülemiyorsa BAGLANTI_EKSIK. */
  public static firmaBaglantisi(firmaId: number): Promise<FirmaBaglantisi> {
    const kayit = baglantiOnbellegi.get(firmaId);
    if (kayit && Date.now() - kayit.zaman < BAGLANTI_ONBELLEK_MS) return Promise.resolve(kayit.baglanti);

    const suren = surenKurulumlar.get(firmaId);
    if (suren) return suren;

    const hata = baglantiHatalari.get(firmaId);
    if (hata && Date.now() - hata.zaman < BAGLANTI_HATA_MS) return Promise.reject(hata.hata);

    const nesil = onbellekNesli;
    const is: Promise<FirmaBaglantisi> = MerkezGirisService.baglantiKur(firmaId, kayit)
      .then(
        (yeni) => {
          if (nesil === onbellekNesli) {
            baglantiOnbellegi.set(firmaId, yeni);
            baglantiHatalari.delete(firmaId);
          }
          if (!yeni.yedek) {
            const x = yeni.baglanti;
            autoCloseKapat(x.dbServer, x.dbName, x.dbUser, x.dbSifre);
          }
          return yeni.baglanti;
        },
        (err) => {
          if (nesil === onbellekNesli) {
            baglantiOnbellegi.delete(firmaId);
            baglantiHatalari.set(firmaId, { hata: err, zaman: Date.now() });
          }
          throw err;
        }
      )
      .finally(() => {
        if (surenKurulumlar.get(firmaId) === is) surenKurulumlar.delete(firmaId);
      });
    surenKurulumlar.set(firmaId, is);
    return is;
  }

  /** Firma kaydını okur; gerekiyorsa deneme bağlantısıyla sınar. Önbelleğe yazmaz (firmaBaglantisi yazar). */
  private static async baglantiKur(firmaId: number, onceki: BaglantiKaydi | undefined): Promise<BaglantiKaydi> {
    const b = await FirmaSqlRepository.baglantiBilgisi(firmaId);
    if (!b) throw redHatasi("BAGLANTI_EKSIK");
    let sifre = b.dbSifreEnc ? sifreCoz(b.dbSifreEnc) : null;
    if (!sifre && b.dbSifreEnc) {
      sifre = b.dbSifreEnc;
    }
    const kendi: FirmaBaglantisi = {
      dbServer: b.dbServer || env.ADMIN_DB_SERVER || "localhost",
      dbName: b.dbName,
      dbUser: b.dbUser || env.ADMIN_DB_USER || "sa",
      dbSifre: sifre || env.ADMIN_DB_PASSWORD || "",
    };
    if (!kendi.dbUser || !kendi.dbSifre) throw redHatasi("BAGLANTI_EKSIK");
    const kaynak = JSON.stringify([kendi.dbServer, kendi.dbName, kendi.dbUser, kendi.dbSifre]);

    // Bilgi değişmedi ve son seferde kendi bilgisiyle bağlanılmıştı: yeni deneme bağlantısı açmaya gerek yok
    // (çalışan bağlantılar paylaşılan havuzda zaten açık; her 5 dk'da bir aç-kapa AUTO_CLOSE'lu DB'yi kapatıp açıyordu)
    if (onceki && !onceki.yedek && onceki.kaynak === kaynak) return { ...onceki, zaman: Date.now() };

    let ilkHata: unknown;
    try {
      await baglantiDene(kendi.dbServer, kendi.dbName, kendi.dbUser, kendi.dbSifre);
      return { baglanti: kendi, zaman: Date.now(), kaynak, yedek: false };
    } catch (err) {
      ilkHata = err;
    }
    // Giriş reddi: veritabanı o an açılıyor / kurtarma yapıyor olabilir, bir kez daha denenir
    if (girisReddiMi(ilkHata)) {
      await bekle(GIRIS_RED_BEKLEME_MS);
      try {
        await baglantiDene(kendi.dbServer, kendi.dbName, kendi.dbUser, kendi.dbSifre);
        return { baglanti: kendi, zaman: Date.now(), kaynak, yedek: false };
      } catch (err) {
        ilkHata = err;
      }
    }

    // Firmanın kendi bilgisi çalışmadı: .env'deki girişle dene (Yusuf, 28.09.2026), ama yalnız işe yarayacaksa
    if (env.ADMIN_DB_USER && env.ADMIN_DB_PASSWORD) {
      const yedek: FirmaBaglantisi = {
        dbServer: env.ADMIN_DB_SERVER || "localhost",
        dbName: b.dbName,
        dbUser: env.ADMIN_DB_USER,
        dbSifre: env.ADMIN_DB_PASSWORD,
      };
      const ayniGiris = yedek.dbServer === kendi.dbServer && yedek.dbUser === kendi.dbUser && yedek.dbSifre === kendi.dbSifre;
      if (!ayniGiris && yedegeGecilirMi(ilkHata, kendi.dbServer, yedek.dbServer)) {
        try {
          await baglantiDene(yedek.dbServer, yedek.dbName, yedek.dbUser, yedek.dbSifre);
          return { baglanti: yedek, zaman: Date.now(), kaynak, yedek: true };
        } catch {
          /* kullanıcıya firmanın kendi bilgisiyle alınan hata gösterilir */
        }
      }
    }
    throw baglantiHatasi(b.dbName, ilkHata);
  }

  /** Panelde firmanın bağlantı bilgisi değişince çağrılır. */
  public static baglantiOnbelleginiTemizle(firmaId?: number): void {
    onbellekNesli++;
    if (firmaId === undefined) {
      baglantiOnbellegi.clear();
      baglantiHatalari.clear();
      surenKurulumlar.clear();
    } else {
      baglantiOnbellegi.delete(firmaId);
      baglantiHatalari.delete(firmaId);
      surenKurulumlar.delete(firmaId);
    }
  }

  /**
   * Kullanıcı tarafının paylaşılan bağlantı havuzu, hedefe bağlanamayınca başka bir firmanın açık bağlantısına
   * düşebiliyor. Merkez girişinde bu kabul edilemez: bağlanılan veritabanı gerçekten istenen veritabanı olmalı.
   */
  public static async havuzDogrula(dbServer: string, dbName: string, dbUser: string, dbSifre: string): Promise<void> {
    await baglantiSina(dbServer, dbName, dbUser, dbSifre);
    const pool: sql.ConnectionPool = await getDbPool(dbServer, dbName, dbUser, dbSifre);
    const res = await pool.request().query(`SELECT DB_NAME() AS D`);
    const bagli = String(res.recordset[0]?.D || "");
    if (bagli.toLowerCase() !== dbName.trim().toLowerCase()) {
      throw ApiError.badRequest(`Firma veritabanına (${dbName}) bağlanılamadı. Lütfen bağlantı bilgilerini kontrol ediniz.`);
    }
  }

  /**
   * Girişin 2. adımı: kullanıcı merkezde tanımlı ve aktif mi, şifresi doğru mu.
   * İçe aktarılmış ve şifresi henüz taşınmamış kullanıcı, firma veritabanındaki eski şifresiyle (eskiSifre)
   * doğrulanır; başarılı olursa şifre bcrypt ile merkeze yazılır ve bir daha eski şifreye bakılmaz.
   */
  public static async kullaniciDogrula(
    firma: FirmaDto,
    kullaniciAdi: string,
    sifre: string,
    eskiSifre: string | null,
    istemci: Istemci
  ): Promise<MerkezKullanici> {
    let kullanici = await KullaniciSqlRepository.adIleBul(firma.firmaId, kullaniciAdi);

    const reddet = async (neden: string, hata: ApiError): Promise<never> => {
      if (kullanici) await KullaniciSqlRepository.girisSonucuYaz(kullanici.kullaniciId, false);
      await AdminLogSqlRepository.girisLogu({
        tur: "KULLANICI",
        firmaId: firma.firmaId,
        kullaniciAdi,
        basarili: false,
        redNedeni: neden,
        ...istemci,
      });
      throw hata;
    };
    const gecersiz = () => ApiError.unauthorized(ResponseMessages.INVALID_CREDENTIALS);

    if (!kullanici) {
      // Eğer kullanıcı merkezde yok fakat TODVZ_KULLANICI veritabanında mevcut ve şifresi uyuşuyorsa otomatik olarak merkeze kaydet
      if (eskiSifre && (await comparePassword(sifre, eskiSifre))) {
        const yeniHash = await sifreHashle(sifre);
        await KullaniciSqlRepository.ekle(
          {
            firmaId: firma.firmaId,
            kullaniciAdi: kullaniciAdi.trim(),
            adSoyad: kullaniciAdi.trim(),
            sifreHash: yeniHash,
            sifreDegismeli: false,
            // Otomatik açılan hesap yetkili olmaz: herkes tam yetkili sayılıyor, kart yetkileri hiç işlemiyordu.
            // Firmanın tek yetkilisi panelden seçilir; kullanıcının yöneticiliği kartındaki Sistem Yöneticisi işaretidir.
            firmaYoneticisi: false,
            firmaDbKullaniciId: null,
            olusturan: "OTOMATIK_GIRIS",
          },
          false
        );
        kullanici = await KullaniciSqlRepository.adIleBul(firma.firmaId, kullaniciAdi);
        if (kullanici) {
          await KullaniciSqlRepository.girisSonucuYaz(kullanici.kullaniciId, true);
          SifreKasasiService.arkada("FIRMA", kullanici.kullaniciId, sifre, "GIRIS");
          await AdminLogSqlRepository.girisLogu({
            tur: "KULLANICI",
            firmaId: firma.firmaId,
            kullaniciAdi,
            basarili: true,
            ...istemci,
          });
          return kullanici;
        }
      }

      await sahteSifreDogrula(sifre);
      return reddet("Kullanıcı merkezde tanımlı değil", gecersiz());
    }

    let sifreDogru: boolean;
    let merkezSifresiGuncellenecek = false;
    const tasinacak = kullanici.sifreHash === ESKI_SIFRE_ISARETI;
    if (tasinacak) {
      sifreDogru = !!eskiSifre && (await comparePassword(sifre, eskiSifre));
      merkezSifresiGuncellenecek = sifreDogru;
    } else {
      sifreDogru = await sifreDogrula(sifre, kullanici.sifreHash);
      // Merkezdeki hash ile firma veritabanındaki (TODVZ_KULLANICI.SIFRE) şifre senkron dışı kaldıysa firma kartındaki şifreyi de doğrula ve merkeze eşitle
      if (!sifreDogru && eskiSifre && (await comparePassword(sifre, eskiSifre))) {
        sifreDogru = true;
        merkezSifresiGuncellenecek = true;
      }
    }
    if (!sifreDogru) return reddet("Şifre hatalı", gecersiz());
    if (kullanici.durum !== "AKTIF") return reddet("Kullanıcı pasif", redHatasi("KULLANICI_PASIF"));

    if (merkezSifresiGuncellenecek) {
      await KullaniciSqlRepository.sifreGuncelle(kullanici.kullaniciId, await sifreHashle(sifre), false);
    }
    await KullaniciSqlRepository.girisSonucuYaz(kullanici.kullaniciId, true);
    // Admin "Şifreler" bölümü için (K10): doğrulanmış şifre kasaya, beklemeden
    SifreKasasiService.arkada("FIRMA", kullanici.kullaniciId, sifre, "GIRIS");
    await AdminLogSqlRepository.girisLogu({
      tur: "KULLANICI",
      firmaId: firma.firmaId,
      kullaniciAdi,
      basarili: true,
      ...istemci,
    });
    return kullanici;
  }

  /** Giriş ve /auth/me yanıtındaki user.merkez. Modül listesi önbellekten değil, her seferinde güncel okunur. */
  public static async oturumBilgisi(b: MerkezBaglam): Promise<MerkezOturumBilgisi> {
    return {
      firmaKodu: b.firma.firmaKodu,
      firmaUnvan: b.firma.unvan,
      firmaYoneticisi: b.kullanici.firmaYoneticisi,
      // Test ortamında geçici şifre zorunluluğu yok (K7); ön yüz yalnız bu alana bakar
      sifreDegismeli: sifreDegisimiZorunlu(b.kullanici.sifreDegismeli),
      lisansBitis: b.firma.aktifLisans?.bitis ?? null,
      lisansKalanGun: b.firma.lisansKalanGun,
      kullaniciLimiti: b.firma.aktifLisans?.kullaniciLimiti ?? null,
      kullaniciSayisi: b.firma.kullaniciSayisi,
      paketAdi: b.firma.aktifLisans?.paketAdi ?? null,
      // Ürün tabloları kurulu değilse ya da okunamazsa giriş bozulmasın: boş (ürünsüz) sayılır
      urunler: await PaketSqlRepository.firmaUrunleri(b.firma.firmaId).catch(() => []),
      moduller: await ModulSqlRepository.firmaAcikModulleri(b.firma.firmaId),
      // Restorant başlığının firmaya özel adı (R4); okunamazsa giriş bozulmasın
      restoranAdi: await LisansSqlRepository.aktifRestoranAdi(b.firma.firmaId).catch(() => null),
      iletisim: await AyarSqlRepository.tumu().then((a) => ({
        telefon: a.LISANS_ILETISIM_TELEFON,
        eposta: a.LISANS_ILETISIM_EPOSTA,
        metin: a.LISANS_ILETISIM_METIN,
      })),
    };
  }

  /**
   * Oturumu açık bir isteğin merkezdeki karşılığı (token'daki sunucu+veritabanı+kullanıcı adı).
   * Merkez kapalıysa null. Firma artık çalışamıyorsa veya kullanıcı kapatıldıysa 401 verir; istemci
   * bunu "oturum bitti" olarak ele alıp giriş ekranına döner.
   */
  public static async baglam(oturum: { dbServer?: string; dbName?: string; username: string; firmaId?: number }): Promise<MerkezBaglam | null> {
    if (!this.aktifMi()) return null;
    let firma: FirmaDto | null = null;
    if (oturum.firmaId) {
      firma = await FirmaSqlRepository.idIleBul(oturum.firmaId);
    }
    if (!firma && (oturum.dbServer || oturum.dbName)) {
      const { anahtar } = firmaDbAnahtari(oturum.dbServer || "", oturum.dbName || "");
      firma = await FirmaSqlRepository.anahtarIleBul(anahtar);
    }
    if (!firma) {
      return null;
    }
    if (firmaEngeli(firma)) {
      throw ApiError.unauthorized(RED_MESAJI[firmaEngeli(firma)!]);
    }
    const kullanici = await KullaniciSqlRepository.adIleBul(firma.firmaId, oturum.username);
    if (!kullanici || kullanici.durum !== "AKTIF") return null;
    return { firma, kullanici };
  }

  public static yoneticiOlmali(b: MerkezBaglam): void {
    if (!b.kullanici.firmaYoneticisi) {
      throw ApiError.forbidden("Bu işlem için firma yöneticisi olmalısınız.");
    }
  }

  /**
   * Şifre kuralına uymuyorsa 400: en az 8 karakter, harf ve rakam, en çok 72 bayt (bcrypt sınırı). 816e79eb8 kuralı "boş
   * olmasın"a indirmişti (docs/ADMIN_PANEL_YOL_HARITASI.md K13, kurulum E19) (ortak alan denetimi 19.11.2026, #20)
   */
  public static sifreKuraliniDenetle(sifre: string): void {
    const hata = sifreKuralHatasi(sifre);
    if (hata) throw ApiError.badRequest(hata);
  }

  /**
   * Merkezdeki şifreyi yazar. Firma veritabanındaki TODVZ_KULLANICI.SIFRE alanı da (uygulamanın mevcut
   * HMAC biçimiyle) eşit tutulur: MERKEZ_GIRIS kapatılırsa kullanıcı aynı şifreyle girebilsin diye.
   * Döndürdüğü değer o alana yazılacak özettir.
   */
  public static async sifreYaz(kullaniciId: number, yeniSifre: string, sifreDegismeli: boolean): Promise<string> {
    await KullaniciSqlRepository.sifreGuncelle(kullaniciId, await sifreHashle(yeniSifre), sifreDegismeli);
    // Geçici şifre (sıfırlama) ya da kişinin kendi yeni şifresi admin "Şifreler" kasasına; hata asıl işlemi bozmaz
    await SifreKasasiService.yakala("FIRMA", kullaniciId, yeniSifre, sifreDegismeli ? "SIFIRLAMA" : "DEGISTIRME");
    return hashPassword(yeniSifre);
  }
}
