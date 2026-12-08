import { SifreKasasiSqlRepository } from "../../models/admin/sifreKasasiSql.repository.js";
import { KullaniciSqlRepository } from "../../models/admin/kullaniciSql.repository.js";
import { AdminLogSqlRepository } from "../../models/admin/adminLogSql.repository.js";
import { UserSqlRepository } from "../../models/userSql.repository.js";
import { adminYapilandirildiMi } from "../../config/adminDb.config.js";
import { ESKI_SIFRE_ISARETI } from "../../types/admin.types.js";
import { bcryptOzetiMi, hmacOzetiMi, kasaCoz, kasaSifrele } from "../../utils/sifreKasasi.js";
import { sifreDogrula } from "../../utils/sifre.utils.js";
import { ApiError } from "../../utils/ApiError.js";
import { logger } from "../../utils/logger.js";
import { firmaDbContextHazirla } from "./firmaBaglanti.service.js";
/**
 * Admin "Şifreler" bölümü (docs/KAYNAK_ALTIN_SIFRELER_YOL_HARITASI.md K8–K10).
 * yakala: giriş / değiştirme / sıfırlama / açılış anında düz şifreyi şifreleyip kasaya yazar; ASLA hata fırlatmaz,
 * asıl işlemi bozmaz ya da geciktirmez (giriş çağrıları beklemeden "arkada" kullanır).
 */
export class SifreKasasiService {
    static async yakala(tur, kayitId, sifre, kaynak) {
        try {
            if (!sifre || !kayitId || !adminYapilandirildiMi())
                return;
            if (!(await SifreKasasiSqlRepository.kasaVarMi()))
                return;
            const mevcut = await SifreKasasiSqlRepository.oku(tur, kayitId);
            if (mevcut && kasaCoz(mevcut.sifreEnc) === sifre)
                return; // her girişte yeniden yazılmasın
            await SifreKasasiSqlRepository.yaz(tur, kayitId, kasaSifrele(sifre), kaynak);
        }
        catch (err) {
            logger.error(`[SIFRE_KASASI] ${tur}:${kayitId} kaydedilemedi: ${err?.message}`);
        }
    }
    /** Beklemeden yazar (giriş yanıtı kasaya takılmasın). */
    static arkada(tur, kayitId, sifre, kaynak) {
        void SifreKasasiService.yakala(tur, kayitId, sifre, kaynak);
    }
    /** Firma kullanıcısını merkezdeki adıyla bulup yazar; merkezde (ADM_KULLANICI) yoksa bir şey yapmaz. */
    static async firmaKullanicisi(firmaId, kullaniciAdi, sifre, kaynak) {
        try {
            if (!firmaId || !kullaniciAdi || !sifre || !adminYapilandirildiMi())
                return;
            const k = await KullaniciSqlRepository.adIleBul(firmaId, kullaniciAdi.trim());
            if (k)
                await SifreKasasiService.yakala("FIRMA", k.kullaniciId, sifre, kaynak);
        }
        catch (err) {
            logger.error(`[SIFRE_KASASI] FIRMA ${firmaId}/${kullaniciAdi} kaydedilemedi: ${err?.message}`);
        }
    }
    static liste(f) {
        return SifreKasasiSqlRepository.liste(f);
    }
    /**
     * Şifreyi çözüp döndürür; her başarılı gösterim ADM_ISLEM_LOG'a yazılır (şifrenin kendisi yazılmaz).
     * Firma kullanıcısının kasada geçerli kaydı yoksa firma veritabanındaki (TODVZ_KULLANICI.SIFRE) değer, eski programdan
     * kalma düz şifreyse ve hesabın şifresiyle uyuşuyorsa gösterilir ve kasaya alınır.
     */
    static async goster(adminId, tur, kayitId) {
        if (!(await SifreKasasiSqlRepository.kasaVarMi())) {
            throw ApiError.conflict("Şifre kasası tablosu kurulu değil. Sürümü yayınlayın (Backend/migrations-admin/004_sifre_kasasi.sql).");
        }
        const hedef = await SifreKasasiSqlRepository.hedef(tur, kayitId);
        if (!hedef)
            throw ApiError.notFound("Hesap bulunamadı.");
        const ozet = String(hedef.sifreHash || "");
        const denetle = async (sifre) => (bcryptOzetiMi(ozet) ? sifreDogrula(sifre, ozet) : null);
        const kayit = await SifreKasasiSqlRepository.oku(tur, kayitId);
        let sifre = kayit ? kasaCoz(kayit.sifreEnc) : null;
        let kaynak = kayit?.kaynak ?? null;
        let guncelleme = kayit?.guncelleme ?? null;
        let gecerli = sifre !== null ? await denetle(sifre) : null;
        if (tur === "FIRMA" && hedef.firmaId && (sifre === null || gecerli === false)) {
            const eski = await SifreKasasiService.firmaDbSifresi(hedef.firmaId, hedef.kullaniciAdi, ozet);
            if (eski) {
                sifre = eski;
                kaynak = "FIRMA_DB";
                gecerli = await denetle(eski);
                await SifreKasasiService.yakala("FIRMA", kayitId, eski, "FIRMA_DB");
                // Zaman öbür kayıtlar gibi veritabanından (GETDATE) gelsin; ekran DATETIME'ı aynı kuralla yazar
                guncelleme = (await SifreKasasiSqlRepository.oku("FIRMA", kayitId).catch(() => null))?.guncelleme ?? null;
            }
        }
        let mesaj = null;
        if (sifre === null) {
            mesaj = kayit
                ? "Kayıt çözülemedi (sunucu anahtarı değişmiş olabilir). Kişinin bir sonraki girişinde ya da şifre sıfırlandığında yenilenir."
                : "Bu hesabın şifresi henüz kaydedilmedi. Kişinin bir sonraki başarılı girişinde, şifre değişiminde ya da sıfırlamada kaydedilir.";
        }
        else if (gecerli === false) {
            mesaj = "Bu şifre sonradan değiştirilmiş; artık geçerli değil. Kişinin bir sonraki girişinde güncellenir.";
        }
        if (sifre !== null) {
            await AdminLogSqlRepository.islemLogu({
                adminId,
                islem: "SIFRE_GOSTERILDI",
                hedefTur: `SIFRE_${tur}`,
                hedefId: kayitId,
                yeni: { kullaniciAdi: hedef.kullaniciAdi, firmaId: hedef.firmaId, kaynak },
            });
        }
        return { sifre, kaynak, guncelleme, gecerli, mesaj };
    }
    /** Firma veritabanındaki şifre alanı düz şifreyse (eski programdan) döner; özetse ya da hesabın şifresiyle uyuşmuyorsa null. */
    static async firmaDbSifresi(firmaId, kullaniciAdi, merkezOzeti) {
        try {
            const ctx = await firmaDbContextHazirla(firmaId);
            const u = await UserSqlRepository.findByUsername(kullaniciAdi, ctx);
            const aday = String(u?.password || "").trim();
            if (!aday || hmacOzetiMi(aday) || bcryptOzetiMi(aday))
                return null;
            if (bcryptOzetiMi(merkezOzeti))
                return (await sifreDogrula(aday, merkezOzeti)) ? aday : null;
            return merkezOzeti === ESKI_SIFRE_ISARETI ? aday : null; // henüz merkeze taşınmamış: giriş bu değerle doğrulanır
        }
        catch (err) {
            logger.warn(`[SIFRE_KASASI] Firma ${firmaId} veritabanındaki şifre okunamadı: ${err?.message}`);
            return null;
        }
    }
}
