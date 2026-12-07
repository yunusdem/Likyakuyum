import crypto from "crypto";
import { env } from "../config/env.config.js";

/**
 * Admin paneli "Şifreler" bölümü için kullanıcı şifrelerinin çözülebilir saklanması (docs/KAYNAK_ALTIN_SIFRELER_YOL_HARITASI.md K10).
 * AES-256-GCM; anahtar ADMIN_DB_ENC_KEY'den HMAC ile türetilmiş ayrı alt anahtardır: firma veritabanı şifrelerinin
 * (kripto.utils) anahtarıyla aynı değildir, biri çözülse öbürü çözülmez. Biçim: k1:<iv>:<etiket>:<şifreli metin> (base64).
 * anahtarKaynagi parametresi yalnız testler içindir.
 */

const SURUM = "k1";

const anahtar = (kaynak: string): Buffer => crypto.createHmac("sha256", kaynak).update("sifre-kasasi-v1", "utf8").digest();

/** Anahtar tanımlı değilse kasa kapalıdır (yakalama hiçbir şey yazmaz, gösterim "kasa kapalı" der). */
export const kasaAcikMi = (anahtarKaynagi: string = env.ADMIN_DB_ENC_KEY): boolean => !!anahtarKaynagi;

export const kasaSifrele = (duzMetin: string, anahtarKaynagi: string = env.ADMIN_DB_ENC_KEY): string => {
  if (!anahtarKaynagi) throw new Error("ADMIN_DB_ENC_KEY tanımlı değil");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", anahtar(anahtarKaynagi), iv);
  const sifreli = Buffer.concat([cipher.update(duzMetin, "utf8"), cipher.final()]);
  return [SURUM, iv.toString("base64"), cipher.getAuthTag().toString("base64"), sifreli.toString("base64")].join(":");
};

/** Çözülemezse (anahtar değişmiş, veri bozulmuş, biçim tanınmıyor) null döner. */
export const kasaCoz = (saklanan: string | null | undefined, anahtarKaynagi: string = env.ADMIN_DB_ENC_KEY): string | null => {
  if (!saklanan || !anahtarKaynagi) return null;
  const [surum, iv, etiket, sifreli] = saklanan.split(":");
  if (surum !== SURUM || !iv || !etiket || sifreli === undefined) return null;
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", anahtar(anahtarKaynagi), Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(etiket, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(sifreli, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
};

/**
 * Firma veritabanındaki TODVZ_KULLANICI.SIFRE değeri bir özet mi: password.utils hashPassword (HMAC-SHA256 base64'ünün ilk
 * 30 karakteri) ya da bcrypt. Değilse eski programdan kalma düz şifredir.
 */
export const hmacOzetiMi = (deger: string): boolean => deger.length === 30 && /^[A-Za-z0-9+/]+$/.test(deger);
export const bcryptOzetiMi = (deger: string): boolean => /^\$2[aby]?\$\d\d\$/.test(deger);
