import crypto from "crypto";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.config.js";
import { JwtPayload } from "../../types/auth.types.js";
import { HttpStatus } from "../../constants/httpStatusCodes.js";
import { ApiError } from "../../utils/ApiError.js";
import { MerkezBaglam, MerkezGirisService } from "../merkezGiris.service.js";
import { ServisSifreService } from "../admin/servisSifre.service.js";

/**
 * Firma uygulaması › Ayarlar › Servis girişi (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V11–V13, V16, V17).
 * Yalnız paneldeki Firma Yöneticisi girer. Doğru şifre 15 dakikalık bir "servis bileti" verir; her servis isteği bileti
 * yeniler (X-Servis-Bileti yanıt başlığı), 15 dakika istek gelmezse bilet düşer ve şifre yeniden sorulur.
 * Bilet oturuma (sid), firmaya, kullanıcıya ve girilen veritabanına bağlıdır: başka biri ya da başka veritabanı kullanamaz.
 */

export const SERVIS_BILET_DAKIKA = 15;
export const SERVIS_BILET_BASLIGI = "x-servis-bileti";

export interface ServisBileti {
  tur: "SERVIS";
  fid: number;
  kid: number;
  u: string;
  db: string;
  sid: string | null;
  /** Geçici şifreyle girildi: değiştirilene kadar yalnız şifre değiştirme açık */
  gecici: boolean;
}

const gizi = (): string => crypto.createHmac("sha256", env.JWT_ACCESS_SECRET).update("likya-servis-bileti").digest("hex");

export const servisBiletiUret = (b: Omit<ServisBileti, "tur">): string =>
  jwt.sign({ tur: "SERVIS", ...b }, gizi(), { expiresIn: `${SERVIS_BILET_DAKIKA}m` });

/** Servis oturumu yok / düştü: ekran şifre sorar (errors.kod = SERVIS_GIRISI) */
const girisGerekli = (mesaj: string) => new ApiError(HttpStatus.FORBIDDEN, mesaj, { kod: "SERVIS_GIRISI" });

export interface ServisDurumu {
  /** Merkez girişi açık bulut firması mı (kurulumda / exe'de servis yok) */
  etkin: boolean;
  yonetici: boolean;
  tanimli: boolean;
  kilitKalanSn: number;
  firmaUnvan: string | null;
  firmaKodu: string | null;
  veritabani: string | null;
  musteriNo: string | null;
}

const baglamAl = async (oturum: JwtPayload | undefined): Promise<MerkezBaglam> => {
  if (!oturum) throw ApiError.unauthorized();
  const b = await MerkezGirisService.baglam({ dbServer: oturum.dbServer, dbName: oturum.dbName, username: oturum.username, firmaId: oturum.firmaId });
  if (!b) throw ApiError.forbidden("Servis bu kurulumda kullanılamaz.");
  return b;
};

export class ServisGirisService {
  public static async durum(oturum: JwtPayload | undefined): Promise<ServisDurumu> {
    const bos: ServisDurumu = { etkin: false, yonetici: false, tanimli: false, kilitKalanSn: 0, firmaUnvan: null, firmaKodu: null, veritabani: null, musteriNo: null };
    if (!oturum) return bos;
    const b = await MerkezGirisService.baglam({ dbServer: oturum.dbServer, dbName: oturum.dbName, username: oturum.username, firmaId: oturum.firmaId });
    if (!b) return bos;
    const d = await ServisSifreService.durum(b.firma.firmaId);
    return {
      etkin: d.kurulu,
      yonetici: b.kullanici.firmaYoneticisi,
      tanimli: d.tanimli,
      kilitKalanSn: d.kilitKalanSn,
      firmaUnvan: b.firma.unvan,
      firmaKodu: b.firma.firmaKodu,
      veritabani: oturum.dbName || b.firma.dbName || null,
      musteriNo: d.musteriNo,
    };
  }

  public static async giris(oturum: JwtPayload | undefined, sifre: string): Promise<{ bilet: string; sifreDegismeli: boolean; dakika: number } | { kilitKalanSn: number }> {
    const b = await baglamAl(oturum);
    MerkezGirisService.yoneticiOlmali(b);
    const g = await ServisSifreService.giris(b.firma.firmaId, sifre, oturum!.username);
    if (g.durum === "KILITLI") return { kilitKalanSn: g.kalanSn };
    const bilet = servisBiletiUret({
      fid: b.firma.firmaId,
      kid: b.kullanici.kullaniciId,
      u: oturum!.username,
      db: String(oturum!.dbName || b.firma.dbName || ""),
      sid: oturum!.sid ?? null,
      gecici: g.sifreDegismeli,
    });
    return { bilet, sifreDegismeli: g.sifreDegismeli, dakika: SERVIS_BILET_DAKIKA };
  }

  public static async sifreDegistir(oturum: JwtPayload | undefined, mevcut: string, yeni: string): Promise<{ bilet: string; dakika: number }> {
    const b = await baglamAl(oturum);
    MerkezGirisService.yoneticiOlmali(b);
    await ServisSifreService.degistir(b.firma.firmaId, mevcut, yeni, oturum!.username);
    const bilet = servisBiletiUret({
      fid: b.firma.firmaId,
      kid: b.kullanici.kullaniciId,
      u: oturum!.username,
      db: String(oturum!.dbName || b.firma.dbName || ""),
      sid: oturum!.sid ?? null,
      gecici: false,
    });
    return { bilet, dakika: SERVIS_BILET_DAKIKA };
  }

  /**
   * Bileti doğrular: imza + süre + aynı oturum / firma / kullanıcı / veritabanı + kişi hâlâ Firma Yöneticisi.
   * Geçici şifreyle alınmış bilet yalnız şifre değiştirmeye yeter (geciciOlabilir).
   */
  public static async biletiDogrula(oturum: JwtPayload | undefined, bilet: string | undefined, geciciOlabilir = false): Promise<ServisBileti> {
    if (!bilet) throw girisGerekli("Servis şifresiyle giriş yapın.");
    let p: ServisBileti;
    try {
      p = jwt.verify(bilet, gizi()) as ServisBileti;
    } catch {
      throw girisGerekli("Servis oturumunun süresi doldu. Şifreyi yeniden girin.");
    }
    const b = await baglamAl(oturum);
    const db = String(oturum!.dbName || b.firma.dbName || "");
    if (
      p.tur !== "SERVIS" ||
      p.fid !== b.firma.firmaId ||
      p.kid !== b.kullanici.kullaniciId ||
      p.db.toLowerCase() !== db.toLowerCase() ||
      (p.sid ?? null) !== (oturum!.sid ?? null)
    ) {
      throw girisGerekli("Servis oturumu bu girişe ait değil. Şifreyi yeniden girin.");
    }
    MerkezGirisService.yoneticiOlmali(b);
    if (p.gecici && !geciciOlabilir) throw new ApiError(HttpStatus.FORBIDDEN, "Önce geçici servis şifresini değiştirin.", { kod: "SERVIS_SIFRE_DEGISMELI" });
    return p;
  }
}
