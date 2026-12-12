import crypto from "crypto";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.config.js";
import { HttpStatus } from "../../constants/httpStatusCodes.js";
import { ApiError } from "../../utils/ApiError.js";
import { MerkezGirisService } from "../merkezGiris.service.js";
import { ServisSifreService } from "../admin/servisSifre.service.js";
/**
 * Firma uygulaması › Ayarlar › Servis girişi (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V11–V13, V16, V17).
 * Yalnız paneldeki Firma Yöneticisi girer. Doğru şifre 15 dakikalık bir "servis bileti" verir; her servis isteği bileti
 * yeniler (X-Servis-Bileti yanıt başlığı), 15 dakika istek gelmezse bilet düşer ve şifre yeniden sorulur.
 * Bilet oturuma (sid), firmaya, kullanıcıya ve girilen veritabanına bağlıdır: başka biri ya da başka veritabanı kullanamaz.
 */
export const SERVIS_BILET_DAKIKA = 15;
export const SERVIS_BILET_BASLIGI = "x-servis-bileti";
const gizi = () => crypto.createHmac("sha256", env.JWT_ACCESS_SECRET).update("likya-servis-bileti").digest("hex");
export const servisBiletiUret = (b) => jwt.sign({ tur: "SERVIS", ...b }, gizi(), { expiresIn: `${SERVIS_BILET_DAKIKA}m` });
/** Servis oturumu yok / düştü: ekran şifre sorar (errors.kod = SERVIS_GIRISI) */
const girisGerekli = (mesaj) => new ApiError(HttpStatus.FORBIDDEN, mesaj, { kod: "SERVIS_GIRISI" });
const baglamAl = async (oturum) => {
    if (!oturum)
        throw ApiError.unauthorized();
    const b = await MerkezGirisService.baglam({ dbServer: oturum.dbServer, dbName: oturum.dbName, username: oturum.username, firmaId: oturum.firmaId });
    if (!b)
        throw ApiError.forbidden("Servis bu kurulumda kullanılamaz.");
    return b;
};
export class ServisGirisService {
    static async durum(oturum) {
        const bos = { etkin: false, yonetici: false, tanimli: false, kilitKalanSn: 0, firmaUnvan: null, firmaKodu: null, veritabani: null, musteriNo: null };
        if (!oturum)
            return bos;
        const b = await MerkezGirisService.baglam({ dbServer: oturum.dbServer, dbName: oturum.dbName, username: oturum.username, firmaId: oturum.firmaId });
        if (!b)
            return bos;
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
    static async giris(oturum, sifre) {
        const b = await baglamAl(oturum);
        MerkezGirisService.yoneticiOlmali(b);
        const g = await ServisSifreService.giris(b.firma.firmaId, sifre, oturum.username);
        if (g.durum === "KILITLI")
            return { kilitKalanSn: g.kalanSn };
        const bilet = servisBiletiUret({
            fid: b.firma.firmaId,
            kid: b.kullanici.kullaniciId,
            u: oturum.username,
            db: String(oturum.dbName || b.firma.dbName || ""),
            sid: oturum.sid ?? null,
            gecici: g.sifreDegismeli,
        });
        return { bilet, sifreDegismeli: g.sifreDegismeli, dakika: SERVIS_BILET_DAKIKA };
    }
    static async sifreDegistir(oturum, mevcut, yeni) {
        const b = await baglamAl(oturum);
        MerkezGirisService.yoneticiOlmali(b);
        await ServisSifreService.degistir(b.firma.firmaId, mevcut, yeni, oturum.username);
        const bilet = servisBiletiUret({
            fid: b.firma.firmaId,
            kid: b.kullanici.kullaniciId,
            u: oturum.username,
            db: String(oturum.dbName || b.firma.dbName || ""),
            sid: oturum.sid ?? null,
            gecici: false,
        });
        return { bilet, dakika: SERVIS_BILET_DAKIKA };
    }
    /**
     * Bileti doğrular: imza + süre + aynı oturum / firma / kullanıcı / veritabanı + kişi hâlâ Firma Yöneticisi.
     * Geçici şifreyle alınmış bilet yalnız şifre değiştirmeye yeter (geciciOlabilir).
     */
    static async biletiDogrula(oturum, bilet, geciciOlabilir = false) {
        if (!bilet)
            throw girisGerekli("Servis şifresiyle giriş yapın.");
        let p;
        try {
            p = jwt.verify(bilet, gizi());
        }
        catch {
            throw girisGerekli("Servis oturumunun süresi doldu. Şifreyi yeniden girin.");
        }
        const b = await baglamAl(oturum);
        const db = String(oturum.dbName || b.firma.dbName || "");
        if (p.tur !== "SERVIS" ||
            p.fid !== b.firma.firmaId ||
            p.kid !== b.kullanici.kullaniciId ||
            p.db.toLowerCase() !== db.toLowerCase() ||
            (p.sid ?? null) !== (oturum.sid ?? null)) {
            throw girisGerekli("Servis oturumu bu girişe ait değil. Şifreyi yeniden girin.");
        }
        MerkezGirisService.yoneticiOlmali(b);
        if (p.gecici && !geciciOlabilir)
            throw new ApiError(HttpStatus.FORBIDDEN, "Önce geçici servis şifresini değiştirin.", { kod: "SERVIS_SIFRE_DEGISMELI" });
        return p;
    }
}
