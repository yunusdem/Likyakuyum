import { UserSqlRepository } from "../models/userSql.repository.js";
import { KullaniciSqlRepository } from "../models/admin/kullaniciSql.repository.js";
import { benzersizIhlalMi } from "../models/admin/adminSql.repository.js";
import { ApiError } from "../utils/ApiError.js";
import { geciciSifreUret, sifreHashle } from "../utils/sifre.utils.js";
import { logger } from "../utils/logger.js";
import { MerkezGirisService } from "./merkezGiris.service.js";
import { OturumService } from "./oturum.service.js";
import { SifreKasasiService } from "./admin/sifreKasasi.service.js";
/**
 * Firma içindeki Kullanıcı Tanımları ekranının (K- Ayarlar) merkezle eşitlenmesi. Karar K5: firma yöneticisi
 * lisans limiti içinde kullanıcı açabilir ve kendi kullanıcılarının şifresini sıfırlayabilir; silme / pasife alma
 * ve modül ayarı yalnızca yönetim panelindedir. MERKEZ_GIRIS kapalıyken hiçbir yöntem devreye girmez (baglam = null).
 */
export class FirmaKullaniciMerkezService {
    static baglam(oturum) {
        if (!oturum)
            return Promise.resolve(null);
        return MerkezGirisService.baglam({
            dbServer: oturum.dbServer,
            dbName: oturum.dbName,
            username: oturum.username,
            firmaId: oturum.firmaId,
        });
    }
    static limitMesaji(b) {
        const limit = b.firma.aktifLisans?.kullaniciLimiti;
        return limit === undefined
            ? "Firmanıza tanımlı bir lisans yok; yeni kullanıcı açılamaz. Lütfen hizmet sağlayıcınızla iletişime geçiniz."
            : `Kullanıcı limitiniz doldu (${b.firma.kullaniciSayisi} / ${limit}). Yeni kullanıcı için hizmet sağlayıcınızla iletişime geçiniz.`;
    }
    /** Firma veritabanına yazmadan önce: yetki, şifre kuralı ve limitin ön denetimi. */
    static olusturmaOnDenetimi(b, girdi) {
        MerkezGirisService.yoneticiOlmali(b);
        if (!girdi.password)
            throw ApiError.badRequest("Yeni kullanıcı için bir başlangıç şifresi girilmelidir.");
        MerkezGirisService.sifreKuraliniDenetle(girdi.password);
        const limit = b.firma.aktifLisans?.kullaniciLimiti;
        if (limit === undefined || b.firma.kullaniciSayisi >= limit)
            throw ApiError.forbidden(this.limitMesaji(b));
    }
    /**
     * Firma veritabanında kullanıcı oluştuktan sonra merkezdeki hesabı açar. Limit burada kilit altında kesin olarak
     * denetlenir; merkez kaydı açılamazsa firma veritabanındaki satır geri alınır (yarım kullanıcı kalmaz).
     */
    static async olusturmaSonrasi(b, yeni, sifre, dbContext) {
        const geriAl = async () => {
            try {
                await UserSqlRepository.delete(yeni.id, dbContext);
            }
            catch (err) {
                logger.error(`[MERKEZ] Yarım kalan kullanıcı geri alınamadı (${yeni.username}): ${err?.message}`);
            }
        };
        try {
            const sonuc = await KullaniciSqlRepository.ekle({
                firmaId: b.firma.firmaId,
                kullaniciAdi: yeni.username,
                adSoyad: yeni.fullName || null,
                sifreHash: await sifreHashle(sifre),
                sifreDegismeli: true,
                // Kartın Sistem Yöneticisi işareti merkeze yetkili olarak taşınmaz (firmada tek yetkili, panelden seçilir)
                firmaYoneticisi: false,
                firmaDbKullaniciId: Number(yeni.id) || null,
                olusturan: `FIRMA:${b.kullanici.kullaniciAdi}`,
            }, true);
            if ("hata" in sonuc) {
                await geriAl();
                throw ApiError.forbidden(this.limitMesaji(b));
            }
            // Başlangıç şifresi admin "Şifreler" kasasına (hata fırlatmaz)
            await SifreKasasiService.yakala("FIRMA", sonuc.kullaniciId, sifre, "OLUSTURMA");
        }
        catch (err) {
            if (err instanceof ApiError)
                throw err;
            await geriAl();
            if (benzersizIhlalMi(err))
                throw ApiError.conflict(`"${yeni.username}" kullanıcı adı merkezde zaten kayıtlı.`);
            throw err;
        }
    }
    /**
     * Güncellemeden önce: formdan şifre geldiyse bu bir sıfırlamadır (firma yetkilisi ister, kurala uymalı).
     * Başkasının kartını düzenleme yetkisi denetleyicide (kartYoneticisiMi: firma yetkilisi ya da kartta Sistem Yöneticisi);
     * firmada tek yetkili olduğundan burada yalnız yetkili aranırsa diğer sistem yöneticileri kart düzenleyemiyordu.
     */
    static guncellemeOnDenetimi(b, mevcutKullaniciAdi, girdi) {
        const kendisi = mevcutKullaniciAdi === b.kullanici.kullaniciAdi;
        if (girdi.password && String(girdi.password).trim() !== "") {
            // Kendi şifresi kart üzerinden değişmez (mevcut şifre sorulmadan değişiyordu); 816e79eb8'de kaldırılan engel geri geldi
            // (ortak alan denetimi 19.11.2026, #20)
            if (kendisi)
                throw ApiError.badRequest("Kendi şifrenizi 'Şifre Değiştir' ekranından değiştirin.");
            MerkezGirisService.yoneticiOlmali(b);
            MerkezGirisService.sifreKuraliniDenetle(girdi.password);
        }
    }
    /** Güncellemeden sonra: kullanıcı adı / ad / yönetici bilgisi ve (verildiyse) şifre merkeze işlenir. */
    static async guncellemeSonrasi(b, eskiKullaniciAdi, guncel, yeniSifre) {
        const hedef = await KullaniciSqlRepository.adIleBul(b.firma.firmaId, eskiKullaniciAdi);
        if (!hedef)
            return; // henüz içe aktarılmamış kullanıcı: merkezde karşılığı yok
        if (guncel.username && guncel.username !== hedef.kullaniciAdi) {
            try {
                await KullaniciSqlRepository.kullaniciAdiGuncelle(hedef.kullaniciId, guncel.username);
            }
            catch (err) {
                if (benzersizIhlalMi(err))
                    throw ApiError.conflict(`"${guncel.username}" kullanıcı adı merkezde zaten kayıtlı.`);
                throw err;
            }
        }
        // Firma yetkilisi (merkezdeki Firma Yöneticisi) yalnız panelden değişir; kartın Sistem Yöneticisi işareti ona
        // kopyalanmaz (kopyalanınca her sistem yöneticisi firma yetkilisi oluyordu)
        await KullaniciSqlRepository.bilgiGuncelle(hedef.kullaniciId, {
            adSoyad: guncel.fullName || hedef.adSoyad,
            firmaYoneticisi: hedef.firmaYoneticisi,
        });
        if (yeniSifre && String(yeniSifre).trim() !== "") {
            // Yöneticinin başkasına yazdığı şifre geçicidir: kullanıcı ilk girişte değiştirir (sifreDegismeli true; 816e79eb8 false
            // yapmıştı) (ortak alan denetimi 19.11.2026, #20)
            await KullaniciSqlRepository.sifreGuncelle(hedef.kullaniciId, await sifreHashle(yeniSifre), true);
            await SifreKasasiService.yakala("FIRMA", hedef.kullaniciId, yeniSifre, "SIFIRLAMA");
            // Eski şifreyle açık kalan oturumlar düşer (kişinin tümü; kendi kartı bu yoldan değişmez, guncellemeOnDenetimi)
            await OturumService.sifreDegisti(hedef.kullaniciId);
        }
    }
    static silmeEngeli() {
        throw ApiError.forbidden("Kullanıcı silme ve kapatma işlemleri hizmet sağlayıcınız tarafından yapılır.");
    }
    /** Firma yöneticisinin kendi kullanıcısına geçici şifre vermesi; şifre yalnızca bu yanıtta, bir kez döner. */
    static async sifreSifirla(oturum, hedefDbKullaniciId, dbContext) {
        const b = await this.baglam(oturum);
        if (!b)
            throw ApiError.badRequest("Şifre sıfırlama bu kurulumda etkin değil.");
        MerkezGirisService.yoneticiOlmali(b);
        const hedefDb = await UserSqlRepository.findById(hedefDbKullaniciId, dbContext);
        if (!hedefDb)
            throw ApiError.notFound("Kullanıcı bulunamadı.");
        const hedef = await KullaniciSqlRepository.adIleBul(b.firma.firmaId, hedefDb.username);
        if (!hedef)
            throw ApiError.notFound("Kullanıcı merkezde tanımlı değil. Lütfen hizmet sağlayıcınızla iletişime geçiniz.");
        if (hedef.kullaniciId === b.kullanici.kullaniciId) {
            throw ApiError.badRequest("Kendi şifrenizi 'Şifre Değiştir' ekranından değiştirin.");
        }
        const geciciSifre = geciciSifreUret();
        const ozet = await MerkezGirisService.sifreYaz(hedef.kullaniciId, geciciSifre, true);
        await UserSqlRepository.updatePassword(hedefDb.id, ozet, dbContext);
        // Kartın şifre kutusuyla aynı: kişinin açık oturumları "şifre değişti" iletisiyle kapanır
        await OturumService.sifreDegisti(hedef.kullaniciId);
        return { geciciSifre };
    }
}
