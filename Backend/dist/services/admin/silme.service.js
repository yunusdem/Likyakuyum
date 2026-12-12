import fs from "fs";
import path from "path";
import sql from "mssql";
import { env } from "../../config/env.config.js";
import { getAdminPool } from "../../config/adminDb.config.js";
import { veritabaniHavuzlariniKapat } from "../../config/mssql.config.js";
import { BulutSqlRepository } from "../../models/admin/bulutSql.repository.js";
import { SilmeGecmisiSqlRepository } from "../../models/admin/silmeGecmisiSql.repository.js";
import { AdminLogSqlRepository } from "../../models/admin/adminLogSql.repository.js";
import { IzlemeSqlRepository } from "../../models/admin/izlemeSql.repository.js";
import { ApiError } from "../../utils/ApiError.js";
import { logger } from "../../utils/logger.js";
import { trZaman } from "../../utils/zaman.utils.js";
import { OturumService } from "../oturum.service.js";
import { MerkezGirisService } from "../merkezGiris.service.js";
import { FirmaService } from "./firma.service.js";
import { kd, klonIle, klonYapilandirildiMi, nm } from "./klon.service.js";
import { veritabaniniYedekle, yedekKlasorleri } from "./yedek.service.js";
import { bulutFirmaYolu, dbKlasorAdi } from "../firmaKlasoru.js";
import { devirSuruyorMu } from "../devir/devirKilidi.js";
/**
 * Bulut firma silme (docs/BULUT_VE_EXE_LISANS_YOL_HARITASI.md, K5 ve 6.2):
 * "Sil" → firma SILINECEK olur, girişler kapanır, 30 gün içinde "Geri Al" ile aynen döner.
 * Süre dolunca (gece zamanlayıcısı): son yedek Silinen klasörüne alınır → veritabanı ve SQL girişi silinir →
 * firma SILINDI. Son yedek 90 gün saklanıp silinir.
 * Yalnız likya_klon'un açtığı (sahibi olduğu) veritabanları panelden silinebilir; diğerlerine bu hesabın yetkisi yoktur.
 */
export const SILME_BEKLEME_GUN = 30;
export const SILINEN_YEDEK_SAKLAMA_GUN = 90;
const KORUNAN_GIRISLER = ["sa", "likya_klon", "likya_admin_app"];
/** Veritabanının sunucudaki sahibi (yoksa null). */
const veritabaniSahibi = async (dbName) => klonIle("master", async (pool) => {
    const res = await pool
        .request()
        .input("db", sql.NVarChar(128), dbName)
        .query(`SELECT SUSER_SNAME(owner_sid) AS SAHIP FROM sys.databases WHERE name = @db`);
    return res.recordset[0]?.SAHIP ?? null;
});
/** Aynı sunucuda bu SQL girişini kullanan başka (silinmemiş) firma var mı. */
const girisBaskaFirmadaMi = async (firmaId, dbServer, dbUser) => {
    const pool = await getAdminPool();
    const res = await pool
        .request()
        .input("id", sql.Int, firmaId)
        .input("sunucu", sql.NVarChar(200), dbServer)
        .input("kullanici", sql.NVarChar(128), dbUser)
        .query(`SELECT COUNT(*) AS N FROM dbo.ADM_FIRMA
            WHERE FIRMA_ID <> @id AND DURUM <> 'SILINDI' AND DB_SERVER = @sunucu AND DB_USER = @kullanici`);
    return res.recordset[0].N > 0;
};
const tarihEki = () => trZaman().gun.replace(/-/g, "");
/** Silinen firmaların dosya klasörleri: {BELGE_KOK}\_Silinen\{FIRMA_KODU}_{yyyymmdd} */
export const silinenKlasorKoku = (belgeKok = env.BELGE_KOK) => path.join(path.resolve(belgeKok), "_Silinen");
/** Firma klasörünü Silinen'e taşır. Klasör yoksa ikisi de boş döner. */
export function firmaKlasorunuTasi(dbName, firmaKodu, belgeKok = env.BELGE_KOK, ek = tarihEki()) {
    const kaynak = bulutFirmaYolu(dbName, belgeKok);
    if (!fs.existsSync(kaynak))
        return {};
    const kok = silinenKlasorKoku(belgeKok);
    let hedef = path.join(kok, `${dbKlasorAdi(firmaKodu)}_${ek}`);
    for (let i = 2; fs.existsSync(hedef); i++)
        hedef = path.join(kok, `${dbKlasorAdi(firmaKodu)}_${ek}_${i}`);
    try {
        fs.mkdirSync(kok, { recursive: true });
        fs.renameSync(kaynak, hedef);
        return { hedef };
    }
    catch (err) {
        logger.error(`[SILME] ${firmaKodu} dosya klasörü taşınamadı (${kaynak}): ${err?.message}`);
        return { hata: err?.code || String(err?.message || err) };
    }
}
/** Saklama süresi dolan silinmiş firma klasörlerini kaldırır (ad sonundaki tarihe göre). */
export function silinenKlasorleriTemizle(belgeKok = env.BELGE_KOK, simdi = new Date(), gun = SILINEN_YEDEK_SAKLAMA_GUN) {
    const kok = silinenKlasorKoku(belgeKok);
    if (!fs.existsSync(kok))
        return [];
    const sinir = simdi.getTime() - gun * 86_400_000;
    const silinenler = [];
    for (const ad of fs.readdirSync(kok)) {
        const m = /_(\d{4})(\d{2})(\d{2})(?:_\d+)?$/.exec(ad);
        if (!m)
            continue;
        const tarih = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
        if (tarih > sinir)
            continue;
        try {
            fs.rmSync(path.join(kok, ad), { recursive: true, force: true });
            silinenler.push(ad);
        }
        catch (err) {
            logger.error(`[SILME] Silinmiş firma klasörü kaldırılamadı (${ad}): ${err?.message}`);
        }
    }
    return silinenler;
}
/**
 * "Şimdi Kalıcı Sil" (sıfırlama) öncesi yedeğin adı: {KOD}_{yyyymmdd}_{ssddss}_sifirlama.bak (Silinen klasöründe, 90 gün).
 * docs/FIRMA_SIFIRLAMA_YOL_HARITASI.md. Saat de yazılır: aynı gün iki sıfırlama birbirinin yedeğini ezmesin.
 */
export const sifirlamaYedekAdi = (firmaKodu, an = new Date()) => {
    const z = trZaman(an);
    const iki = (x) => String(x).padStart(2, "0");
    return `${firmaKodu}_${z.gun.replace(/-/g, "")}_${iki(z.saat)}${iki(z.dakika)}${iki(an.getSeconds())}_sifirlama.bak`;
};
/** Seçerek veri silme öncesi yedek: {KOD}_{yyyymmdd}_{ssddss}_secmeli_silme.bak (Silinen klasöründe, 30 gün; kaydı ADM_SILME_GECMISI'nde). */
export const SECMELI_SILME_YEDEK_GUN = 30;
export const secmeliSilmeYedekAdi = (firmaKodu, an = new Date()) => {
    const z = trZaman(an);
    const iki = (x) => String(x).padStart(2, "0");
    return `${firmaKodu}_${z.gun.replace(/-/g, "")}_${iki(z.saat)}${iki(z.dakika)}${iki(an.getSeconds())}_secmeli_silme.bak`;
};
const SIFIRLAMA_YEDEGI = /_(\d{4})(\d{2})(\d{2})_\d{6}_sifirlama\.bak$/i;
/** Silinen klasöründe saklama süresi dolan sıfırlama yedeklerini siler (ad içindeki tarihe göre); silinen dosya adlarını döner. */
export function sifirlamaYedekleriniTemizle(klasor, simdi = new Date(), gun = SILINEN_YEDEK_SAKLAMA_GUN) {
    // Yedek klasörü ayarı boşsa yol göreli kalır ("Silinen"); çalışma klasöründe dosya aranmasın
    if (!klasor || !path.isAbsolute(klasor) || !fs.existsSync(klasor))
        return [];
    const sinir = simdi.getTime() - gun * 86_400_000;
    const silinenler = [];
    for (const ad of fs.readdirSync(klasor)) {
        const m = SIFIRLAMA_YEDEGI.exec(ad);
        if (!m)
            continue;
        const tarih = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
        if (tarih > sinir)
            continue;
        try {
            fs.unlinkSync(path.join(klasor, ad));
            silinenler.push(ad);
        }
        catch (err) {
            logger.error(`[SILME] Sıfırlama yedeği silinemedi (${ad}): ${err?.message}`);
        }
    }
    return silinenler;
}
/** Seçerek silme yedeğinden geri yüklemeden önce alınan güvenlik yedeği: {KOD}_{yyyymmdd}_{ssddss}_geri_yukleme_oncesi.bak (30 gün) */
export const geriYuklemeOncesiYedekAdi = (firmaKodu, an = new Date()) => secmeliSilmeYedekAdi(firmaKodu, an).replace(/_secmeli_silme\.bak$/, "_geri_yukleme_oncesi.bak");
const GERI_YUKLEME_ONCESI = /_(\d{4})(\d{2})(\d{2})_\d{6}_geri_yukleme_oncesi\.bak$/i;
/** Silinen klasöründe süresi dolan geri yükleme öncesi yedeklerini siler (ad içindeki tarihe göre). */
export function geriYuklemeOncesiYedekleriniTemizle(klasor, simdi = new Date(), gun = SECMELI_SILME_YEDEK_GUN) {
    if (!klasor || !path.isAbsolute(klasor) || !fs.existsSync(klasor))
        return [];
    const sinir = simdi.getTime() - gun * 86_400_000;
    const silinenler = [];
    for (const ad of fs.readdirSync(klasor)) {
        const m = GERI_YUKLEME_ONCESI.exec(ad);
        if (!m || new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() > sinir)
            continue;
        try {
            fs.unlinkSync(path.join(klasor, ad));
            silinenler.push(ad);
        }
        catch (err) {
            logger.error(`[SILME] Geri yükleme öncesi yedeği silinemedi (${ad}): ${err?.message}`);
        }
    }
    return silinenler;
}
export class SilmeService {
    /** Panelden silinemiyorsa nedeni; silinebiliyorsa null. */
    static async silinemezNedeni(firma) {
        if (firma.baglantiModu !== "cloud")
            return "Yalnız sunucumuzdaki (bulut) firmalar panelden silinebilir.";
        if (firma.durum === "SILINECEK")
            return "Firma zaten silinmek üzere bekliyor.";
        if (firma.durum === "SILINDI")
            return "Firma zaten silinmiş.";
        if (!klonYapilandirildiMi())
            return "Bu sunucuda veritabanı silme kapalı (klonlama hesabı tanımlı değil).";
        let sahip;
        try {
            sahip = await veritabaniSahibi(firma.dbName);
        }
        catch (err) {
            return `Veritabanı denetlenemedi: ${String(err?.message || err).slice(0, 200)}`;
        }
        if (!sahip)
            return `${firma.dbName} veritabanı sunucuda bulunamadı.`;
        if (sahip.toLowerCase() !== env.KLON_DB_USER.toLowerCase()) {
            return "Bu firmanın veritabanı panelden açılmamış; panelden silinemez (gerekirse SSMS ile elle).";
        }
        return null;
    }
    static async silmeIste(yapan, firmaId, onayKodu) {
        const firma = await FirmaService.getir(firmaId);
        if ((onayKodu || "").trim().toUpperCase() !== firma.firmaKodu.toUpperCase()) {
            throw ApiError.badRequest("Onay için firma kodunu aynen yazın.");
        }
        const neden = await this.silinemezNedeni(firma);
        if (neden)
            throw ApiError.badRequest(neden);
        if (!(await BulutSqlRepository.silmePlanla(firmaId, SILME_BEKLEME_GUN, yapan.adminId))) {
            throw ApiError.conflict("Firmanın durumu değişmiş; sayfayı yenileyip tekrar deneyin.");
        }
        const kapananOturum = await IzlemeSqlRepository.oturumlariIptalEt({ firmaId }, yapan.adminId);
        OturumService.onbellegiTemizle();
        await AdminLogSqlRepository.islemLogu({
            adminId: yapan.adminId,
            islem: "FIRMA_SILME_PLANLANDI",
            hedefTur: "FIRMA",
            hedefId: firmaId,
            eski: { durum: firma.durum },
            yeni: { durum: "SILINECEK", beklemeGun: SILME_BEKLEME_GUN, kapananOturum, dbName: firma.dbName },
        });
        return FirmaService.getir(firmaId);
    }
    static async geriAl(yapan, firmaId) {
        const firma = await FirmaService.getir(firmaId);
        if (firma.durum !== "SILINECEK")
            throw ApiError.badRequest("Firma silinmek üzere beklemiyor.");
        if (!(await BulutSqlRepository.silmeGeriAl(firmaId))) {
            throw ApiError.conflict("Firma bu arada kalıcı olarak silinmiş olabilir; sayfayı yenileyin.");
        }
        OturumService.onbellegiTemizle();
        await AdminLogSqlRepository.islemLogu({
            adminId: yapan.adminId,
            islem: "FIRMA_SILME_GERI_ALINDI",
            hedefTur: "FIRMA",
            hedefId: firmaId,
            eski: { durum: "SILINECEK", silinmePlani: firma.silinmePlani },
            yeni: { durum: "AKTIF" },
        });
        return FirmaService.getir(firmaId);
    }
    /**
     * Bekleme süresi dolmuş firmayı kalıcı siler. Son yedek alınamazsa HİÇBİR ŞEY silinmez (ertesi gece tekrar denenir).
     */
    static async kaliciSil(f) {
        const { silinen, firmalar } = await yedekKlasorleri();
        const sonYedek = path.win32.join(silinen, `${f.firmaKodu}_${tarihEki()}.bak`);
        const adimlar = { dbName: f.dbName };
        // Devir işi süren firma silinmez (ertesi gece yeniden denenir)
        if (devirSuruyorMu(f.firmaId))
            throw new Error("Firmada yıl sonu devri işi çalışıyor; silme ertelendi.");
        try {
            const sahip = await veritabaniSahibi(f.dbName);
            if (sahip && sahip.toLowerCase() !== env.KLON_DB_USER.toLowerCase()) {
                throw new Error(`Veritabanının sahibi ${sahip}; panelden silinemez.`);
            }
            let boyut = null;
            if (sahip) {
                boyut = await veritabaniniYedekle(f.dbName, sonYedek);
                adimlar.sonYedek = sonYedek;
                adimlar.boyut = boyut;
                await veritabaniHavuzlariniKapat(f.dbServer, f.dbName);
                MerkezGirisService.baglantiOnbelleginiTemizle(f.firmaId);
                await klonIle("master", (pool) => pool
                    .request()
                    .batch(`IF DB_ID(${nm(f.dbName)}) IS NOT NULL BEGIN ALTER DATABASE ${kd(f.dbName)} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ${kd(f.dbName)}; END`));
                adimlar.veritabaniSilindi = true;
            }
            else {
                adimlar.veritabaniZatenYok = true;
            }
            if (f.dbUser && !KORUNAN_GIRISLER.includes(f.dbUser.toLowerCase())) {
                if (await girisBaskaFirmadaMi(f.firmaId, f.dbServer, f.dbUser)) {
                    adimlar.girisKorundu = "başka firmada kullanılıyor";
                }
                else {
                    await klonIle("master", (pool) => pool.request().batch(`IF SUSER_ID(${nm(f.dbUser)}) IS NOT NULL DROP LOGIN ${kd(f.dbUser)};`));
                    adimlar.girisSilindi = true;
                }
            }
            // Haftalık yedek dosyası artık gereksiz: son yedek Silinen klasöründe
            const haftalik = path.win32.join(firmalar, `${f.firmaKodu}.bak`);
            try {
                fs.unlinkSync(haftalik);
                adimlar.haftalikYedekSilindi = true;
            }
            catch (err) {
                if (err?.code !== "ENOENT")
                    adimlar.haftalikYedekSilinemedi = err?.code || String(err);
            }
            // Firmanın dosya klasörü de son yedekle aynı kurala uyar: Silinen'e taşınır, 90 gün sonra silinir
            // (docs/FIRMA_OZEL_AYARLAR_YOL_HARITASI.md, K10). Taşınamazsa veritabanı silmesi geri alınmaz, günlüğe yazılır.
            const klasor = firmaKlasorunuTasi(f.dbName, f.firmaKodu);
            if (klasor.hedef)
                adimlar.klasorTasindi = klasor.hedef;
            else if (klasor.hata)
                adimlar.klasorTasinamadi = klasor.hata;
            await BulutSqlRepository.silindiIsaretle(f.firmaId, sahip ? sonYedek : null, boyut, SILINEN_YEDEK_SAKLAMA_GUN);
            await AdminLogSqlRepository.islemLogu({ adminId: null, islem: "FIRMA_DB_SILINDI", hedefTur: "FIRMA", hedefId: f.firmaId, yeni: adimlar });
        }
        catch (err) {
            logger.error(`[SILME] ${f.firmaKodu} silinemedi: ${err?.message}`);
            await AdminLogSqlRepository.islemLogu({
                adminId: null,
                islem: "FIRMA_DB_SILINEMEDI",
                hedefTur: "FIRMA",
                hedefId: f.firmaId,
                yeni: { ...adimlar, hata: String(err?.message || err).slice(0, 500) },
            });
            throw err;
        }
    }
    /** Saklama süresi dolan silinmiş firma yedeklerini diskten kaldırır. */
    static async eskiYedekleriTemizle() {
        let adet = 0;
        for (const y of await BulutSqlRepository.suresiDolanYedekler()) {
            try {
                fs.unlinkSync(y.yedekDosya);
            }
            catch (err) {
                if (err?.code !== "ENOENT") {
                    logger.error(`[SILME] ${y.firmaKodu} eski yedeği silinemedi: ${err?.message}`);
                    continue;
                }
            }
            await BulutSqlRepository.yedekKaydiniTemizle(y.firmaId);
            await AdminLogSqlRepository.islemLogu({
                adminId: null,
                islem: "SILINEN_YEDEK_TEMIZLENDI",
                hedefTur: "FIRMA",
                hedefId: y.firmaId,
                yeni: { dosya: y.yedekDosya },
            });
            adet++;
        }
        for (const ad of silinenKlasorleriTemizle()) {
            await AdminLogSqlRepository.islemLogu({ adminId: null, islem: "SILINEN_KLASOR_TEMIZLENDI", hedefTur: "KLASOR", hedefId: ad, yeni: { klasor: ad } });
            adet++;
        }
        // Şimdi Kalıcı Sil (sıfırlama) yedekleri: firma silinmediği için kaydı merkezde tutulmaz; dosya adındaki tarihe göre
        const { silinen } = await yedekKlasorleri();
        for (const ad of sifirlamaYedekleriniTemizle(silinen)) {
            await AdminLogSqlRepository.islemLogu({ adminId: null, islem: "SIFIRLAMA_YEDEGI_TEMIZLENDI", hedefTur: "DOSYA", hedefId: ad, yeni: { dosya: ad } });
            adet++;
        }
        for (const ad of geriYuklemeOncesiYedekleriniTemizle(silinen)) {
            await AdminLogSqlRepository.islemLogu({ adminId: null, islem: "SILME_YEDEGI_TEMIZLENDI", hedefTur: "DOSYA", hedefId: ad, yeni: { dosya: ad } });
            adet++;
        }
        // Seçerek veri silme yedekleri: 30 gün (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V8)
        if (await SilmeGecmisiSqlRepository.tabloVarMi().catch(() => false)) {
            for (const y of await SilmeGecmisiSqlRepository.suresiDolanYedekler(SECMELI_SILME_YEDEK_GUN)) {
                try {
                    fs.unlinkSync(y.yedekDosyasi);
                }
                catch (err) {
                    if (err?.code !== "ENOENT") {
                        logger.error(`[SILME] Seçerek silme yedeği silinemedi (${y.yedekDosyasi}): ${err?.message}`);
                        continue;
                    }
                }
                await SilmeGecmisiSqlRepository.yedekSilindi(y.silmeId);
                await AdminLogSqlRepository.islemLogu({ adminId: null, islem: "SILME_YEDEGI_TEMIZLENDI", hedefTur: "SILME", hedefId: y.silmeId, yeni: { dosya: y.yedekDosyasi } });
                adet++;
            }
        }
        return adet;
    }
    /** Gece zamanlayıcısının silme işi: süresi dolanları sil, eski yedekleri temizle. Bir firmadaki hata diğerlerini durdurmaz. */
    static async gunlukIs() {
        let silinenAdet = 0;
        let hatali = 0;
        for (const f of await BulutSqlRepository.suresiDolanSilmeler()) {
            try {
                await this.kaliciSil(f);
                silinenAdet++;
            }
            catch {
                hatali++;
            }
        }
        return { silinen: silinenAdet, hatali, temizlenenYedek: await this.eskiYedekleriTemizle() };
    }
}
