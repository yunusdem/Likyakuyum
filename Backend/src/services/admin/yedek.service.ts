import crypto from "crypto";
import fs from "fs";
import path from "path";
import sql from "mssql";
import { Response } from "express";
import { AyarSqlRepository } from "../../models/admin/ayarSql.repository.js";
import { BulutSqlRepository } from "../../models/admin/bulutSql.repository.js";
import { AdminLogSqlRepository } from "../../models/admin/adminLogSql.repository.js";
import { AdminBaglam, FirmaDto } from "../../types/admin.types.js";
import { ApiError } from "../../utils/ApiError.js";
import { logger } from "../../utils/logger.js";
import { FirmaService } from "./firma.service.js";
import { kd, klonIle, klonYapilandirildiMi } from "./klon.service.js";

/**
 * Bulut firma yedekleri (docs/BULUT_VE_EXE_LISANS_YOL_HARITASI.md, K6 ve 6.3).
 * Firma başına TEK dosya: <YEDEK_KLASORU>\Firmalar\<FIRMA_KODU>.bak; yeni yedek öncekinin üstüne yazar (INIT).
 * COPY_ONLY: firmanın varsa kendi yedek zincirini bozmaz. Yedek, SQL Server tarafından yazılır (likya_klon hesabıyla).
 */

export const YEDEK_INDIRME_DAKIKA = 15;
const suruyor = new Set<number>();

export const tokenOzeti = (token: string): string => crypto.createHash("sha256").update(token).digest("hex");

export const yedekKlasorleri = async (): Promise<{ firmalar: string; silinen: string }> => {
  const kok = await AyarSqlRepository.oku("YEDEK_KLASORU");
  return { firmalar: path.win32.join(kok, "Firmalar"), silinen: path.win32.join(kok, "Silinen") };
};

const dosyaBoyutu = (dosya: string): number | null => {
  try {
    return fs.statSync(dosya).size;
  } catch {
    return null; // dosyayı SQL Server yazdı; bu işlemin okuma izni yoksa boyut bilinmez
  }
};

/** Veritabanını verilen dosyaya yedekler ve doğrular. Dosyanın boyutunu (okunabiliyorsa) döndürür. */
export const veritabaniniYedekle = async (dbName: string, dosya: string): Promise<number | null> => {
  await klonIle("master", async (pool) => {
    await pool
      .request()
      .input("yol", sql.NVarChar(400), dosya)
      .query(`BACKUP DATABASE ${kd(dbName)} TO DISK = @yol WITH COPY_ONLY, INIT, FORMAT, CHECKSUM`);
    await pool.request().input("yol", sql.NVarChar(400), dosya).query(`RESTORE VERIFYONLY FROM DISK = @yol WITH CHECKSUM`);
  });
  return dosyaBoyutu(dosya);
};

const yedekHataMetni = (err: any): string => {
  const no = Number(err?.number ?? err?.originalError?.info?.number);
  const msg = String(err?.message || err || "Bilinmeyen hata");
  if (no === 3201 || no === 3013) return `Yedek dosyası yazılamadı. Yedek klasörünün SQL Server tarafından yazılabildiğini kontrol edin. (${msg.slice(0, 200)})`;
  if (no === 262 || no === 3110 || no === 916) {
    return "Klonlama hesabının (likya_klon) bu veritabanını yedekleme yetkisi yok. docs/sql/KLON_HESABI.sql içindeki firma listesine ekleyin.";
  }
  return msg.slice(0, 300);
};

/** İşlem kaydında kullanıcı uygulamasından gelen isteğin sahibi */
const kullaniciKaydi = (k?: YedekIsteyenKullanici) => (k ? { kaynak: "KULLANICI_UYGULAMASI", kullanici: k.kullaniciAdi, ip: k.ip } : {});

/** Kısa ömürlü indirme anahtarı üretir ve özetini saklar; bağlantı yalnız verilen firmanın yedek dosyasını açar */
const indirmeAnahtariAc = async (firmaId: number, adminId: number | null): Promise<{ token: string; sonGecerlilik: Date }> => {
  const token = crypto.randomBytes(32).toString("base64url");
  const sonGecerlilik = await BulutSqlRepository.baglantiEkle({
    tokenHash: tokenOzeti(token),
    firmaId,
    tur: "YEDEK",
    dakika: YEDEK_INDIRME_DAKIKA,
    adminId,
  });
  return { token, sonGecerlilik };
};

/** Kullanıcı uygulamasından yedek isteyen (alan rozeti, docs/ALAN_YEDEK_INDIRME.md): işlem kaydına yazılır */
export interface YedekIsteyenKullanici {
  kullaniciAdi: string;
  ip: string;
}

export class YedekService {
  /**
   * Firmayı şimdi yedekler (panelden "Şimdi yedekle", haftalık zamanlayıcı ya da kullanıcı uygulamasındaki alan rozeti;
   * zamanlayıcıda ve rozette yapan null, rozette kullanici dolu).
   */
  public static async yedekle(yapan: AdminBaglam | null, firmaId: number, kullanici?: YedekIsteyenKullanici): Promise<FirmaDto> {
    if (!klonYapilandirildiMi()) throw ApiError.badRequest("Bu sunucuda yedekleme kapalı (klonlama hesabı tanımlı değil).");
    const firma = await FirmaService.getir(firmaId);
    if (firma.baglantiModu !== "cloud") throw ApiError.badRequest("Yalnız sunucumuzdaki (bulut) firmalar yedeklenir.");
    if (firma.durum === "SILINDI") throw ApiError.badRequest("Firma silinmiş; yedeklenecek veritabanı yok.");
    if (suruyor.has(firmaId)) throw ApiError.conflict("Bu firmanın yedeği şu anda alınıyor.");

    suruyor.add(firmaId);
    const { firmalar } = await yedekKlasorleri();
    const dosya = path.win32.join(firmalar, `${firma.firmaKodu}.bak`);
    try {
      const baslangic = Date.now();
      const boyut = await veritabaniniYedekle(firma.dbName, dosya);
      await BulutSqlRepository.yedekYaz(firmaId, dosya, boyut ?? 0);
      await AdminLogSqlRepository.islemLogu({
        adminId: yapan?.adminId ?? null,
        islem: "YEDEK_ALINDI",
        hedefTur: "FIRMA",
        hedefId: firmaId,
        yeni: { dosya, boyut, sureMs: Date.now() - baslangic, zamanlayici: !yapan && !kullanici, ...kullaniciKaydi(kullanici) },
      });
    } catch (err: any) {
      const metin = yedekHataMetni(err);
      logger.error(`[YEDEK] ${firma.firmaKodu} yedeklenemedi: ${err?.message}`);
      await AdminLogSqlRepository.islemLogu({
        adminId: yapan?.adminId ?? null,
        islem: "YEDEK_ALINAMADI",
        hedefTur: "FIRMA",
        hedefId: firmaId,
        yeni: { dosya, hata: metin, zamanlayici: !yapan && !kullanici, ...kullaniciKaydi(kullanici) },
      });
      throw ApiError.badRequest(`Yedek alınamadı: ${metin}`);
    } finally {
      suruyor.delete(firmaId);
    }
    return FirmaService.getir(firmaId);
  }

  /** Yedeği indirmek için kısa ömürlü bağlantı (tarayıcı dosyayı belleğe almadan doğrudan indirir). */
  public static async indirmeBaglantisi(yapan: AdminBaglam, firmaId: number): Promise<{ yol: string; sonGecerlilik: Date }> {
    const firma = await FirmaService.getir(firmaId);
    const dosya = await BulutSqlRepository.yedekDosyasi(firmaId);
    if (!dosya) throw ApiError.notFound("Bu firmanın alınmış bir yedeği yok.");
    if (dosyaBoyutu(dosya) === null) throw ApiError.notFound("Yedek dosyası sunucuda bulunamadı veya okunamıyor.");

    const { token, sonGecerlilik } = await indirmeAnahtariAc(firmaId, yapan.adminId);
    await AdminLogSqlRepository.islemLogu({
      adminId: yapan.adminId,
      islem: "YEDEK_INDIRME_BAGLANTISI",
      hedefTur: "FIRMA",
      hedefId: firmaId,
      yeni: { firmaKodu: firma.firmaKodu, dosya: path.win32.basename(dosya), dakika: YEDEK_INDIRME_DAKIKA },
    });
    return { yol: `/indir/${token}`, sonGecerlilik };
  }

  /**
   * Kullanıcı uygulamasında alan rozetinin firması (docs/ALAN_YEDEK_INDIRME.md AY4): firma YALNIZ oturum jetonundan gelir
   * (istemci firma seçemez) ve merkezdeki veritabanı adı jetondakiyle aynı olmalıdır; böylece yalnız bulunulan alanın
   * veritabanı yedeklenir / iner, aynı müşterinin öteki alanları ve başka firmalar asla.
   */
  private static async oturumFirmasi(oturum: { firmaId: number; dbName: string }): Promise<FirmaDto> {
    const firma = await FirmaService.getir(oturum.firmaId);
    const ayni = String(firma.dbName || "").trim().toLowerCase() === String(oturum.dbName || "").trim().toLowerCase();
    if (!ayni) throw ApiError.forbidden("Oturumunuzun veritabanı bu alanla eşleşmiyor. Lütfen çıkış yapıp yeniden giriş yapınız.");
    if (firma.baglantiModu !== "cloud") throw ApiError.badRequest("Bu alanın veritabanı sunucumuzda değil; yedeği buradan alınamaz.");
    return firma;
  }

  /** Alan rozeti penceresi: bulunulan alanın son yedeğinin tarihi ve boyutu */
  public static async alanYedekBilgisi(oturum: { firmaId: number; dbName: string }): Promise<{ yedekTarihi: Date | null; yedekBoyut: number | null }> {
    const firma = await this.oturumFirmasi(oturum);
    return { yedekTarihi: firma.yedekTarihi, yedekBoyut: firma.yedekBoyut };
  }

  /**
   * Alan rozetinden "Yedeği İndir" (AY1–AY4): bulunulan alanın veritabanı O AN yedeklenir (firmanın tek yedek dosyasının
   * yerine geçer, admin panelinde de son yedek olur) ve 15 dakikalık indirme bağlantısı döner.
   */
  public static async alanYedegi(
    oturum: { firmaId: number; dbName: string },
    kullanici: YedekIsteyenKullanici
  ): Promise<{ yol: string; sonGecerlilik: Date; yedekTarihi: Date | null; yedekBoyut: number | null }> {
    if (!klonYapilandirildiMi()) throw ApiError.badRequest("Bu sunucuda yedekleme kapalı.");
    const firma = await this.oturumFirmasi(oturum);
    let guncel: FirmaDto;
    try {
      guncel = await this.yedekle(null, firma.firmaId, kullanici);
    } catch (err: any) {
      // "Şu anda alınıyor" kullanıcıya anlamlı; öteki hatalar (klasör / klon hesabı yetkisi) yönetici içindir, işlem kaydına yazıldı
      if (err instanceof ApiError && err.statusCode === 409) throw err;
      throw ApiError.badRequest("Yedek şu anda alınamadı. Lütfen biraz sonra yeniden deneyiniz; sorun sürerse destek ile görüşünüz.");
    }
    const dosya = await BulutSqlRepository.yedekDosyasi(firma.firmaId);
    if (!dosya || dosyaBoyutu(dosya) === null) throw ApiError.notFound("Yedek alındı ama dosya okunamıyor. Lütfen destek ile görüşünüz.");

    const { token, sonGecerlilik } = await indirmeAnahtariAc(firma.firmaId, null);
    await AdminLogSqlRepository.islemLogu({
      adminId: null,
      islem: "YEDEK_INDIRME_BAGLANTISI",
      hedefTur: "FIRMA",
      hedefId: firma.firmaId,
      yeni: { firmaKodu: firma.firmaKodu, dosya: path.win32.basename(dosya), dakika: YEDEK_INDIRME_DAKIKA, ...kullaniciKaydi(kullanici) },
    });
    return { yol: `/auth/alan/yedek/indir/${token}`, sonGecerlilik, yedekTarihi: guncel.yedekTarihi, yedekBoyut: guncel.yedekBoyut };
  }

  /** Açık uç: bağlantıdaki anahtar geçerliyse yedek dosyasını akış olarak gönderir. */
  public static async indir(token: string, res: Response): Promise<void> {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw ApiError.notFound("Bağlantı geçersiz veya süresi dolmuş.");
    const kayit = await BulutSqlRepository.baglantiKullan(tokenOzeti(token));
    if (!kayit || kayit.tur !== "YEDEK") throw ApiError.notFound("Bağlantı geçersiz veya süresi dolmuş.");
    const dosya = await BulutSqlRepository.yedekDosyasi(kayit.firmaId);
    const boyut = dosya ? dosyaBoyutu(dosya) : null;
    if (!dosya || boyut === null) throw ApiError.notFound("Yedek dosyası bulunamadı.");

    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Length", String(boyut));
    res.setHeader("Content-Disposition", `attachment; filename="${path.win32.basename(dosya)}"`);
    res.setHeader("Cache-Control", "no-store");
    await new Promise<void>((tamam, hata) => {
      const akis = fs.createReadStream(dosya);
      akis.on("error", hata);
      res.on("close", () => {
        akis.destroy();
        tamam();
      });
      akis.pipe(res);
    });
  }
}
