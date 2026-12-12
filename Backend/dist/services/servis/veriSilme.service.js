import fs from "fs";
import path from "path";
import sql from "mssql";
import { veritabaniHavuzlariniKapat, setDbCredentials } from "../../config/mssql.config.js";
import { veritabaniHazirliklariniUnut } from "../../config/semaOnbellegi.js";
import { AdminLogSqlRepository } from "../../models/admin/adminLogSql.repository.js";
import { SilmeGecmisiSqlRepository } from "../../models/admin/silmeGecmisiSql.repository.js";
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
import { LISTE_SINIRI, SILME_SIRASI, TUMU_SINIRI, TURLER, cariAltKayitlari, cariSilinemezNedeni, gibTablolari, havuz, silmeFiltresiOku, suzgecSecenekleri, tureGoreFiltre, turGecerliMi, } from "./veriSilmeTurleri.js";
const isler = new Map();
/** Süreç açıldıktan sonraki ilk çağrıda: önceki süreçten CALISIYOR kalan kayıtlar (uygulama silmenin ortasında kapandı) HATA'ya çekilir */
let yarimKalanlarKapandi = false;
const yarimKalanlariKapat = async () => {
    if (yarimKalanlarKapandi || isler.size)
        return;
    yarimKalanlarKapandi = true;
    const n = await SilmeGecmisiSqlRepository.yarimKalanlariKapat().catch(() => 0);
    if (n)
        logger.warn(`[SERVIS] Yarım kalan ${n} silme kaydı kapatıldı.`);
};
/** Bir silmede en çok kaç kayıt (tek tek seçilen + süzgece uyan tümü) */
const ISTEK_SINIRI = TUMU_SINIRI;
const hataMetni = (e) => String(e?.originalError?.info?.message || e?.message || e || "Bilinmeyen hata").slice(0, 500);
/** Firma bağlantısı (kullanıcı / şifre) havuz kaydına yazılır: admin tarafında da depo fonksiyonları aynı havuzu açar */
const baglan = async (firma) => {
    const b = await MerkezGirisService.firmaBaglantisi(firma.firmaId);
    setDbCredentials(b.dbServer, b.dbName, b.dbUser, b.dbSifre);
    return { dbServer: b.dbServer, dbName: b.dbName };
};
const islemSuruyorMu = (firmaId) => {
    if (sifirlamaSuruyorMu(firmaId))
        return "Firmada sıfırlama sürüyor.";
    if (aktarimCalisiyorMu(firmaId))
        return "Firmada veri aktarımı sürüyor.";
    if (devirSuruyorMu(firmaId))
        return "Firmada devir işi sürüyor.";
    return null;
};
export class VeriSilmeService {
    /** Türlerin adları ve hangi türde cari süzgecinin anlamlı olduğu (ekrandaki seçim için) */
    static turler() {
        return SILME_SIRASI.map((t) => ({ tur: t, ad: TURLER[t].ad, cariVar: TURLER[t].cariVar, suzgecler: TURLER[t].suzgecler }));
    }
    static async liste(firma, tur, f) {
        if (!turGecerliMi(tur))
            throw ApiError.badRequest("Geçersiz kayıt türü.");
        const ctx = await baglan(firma);
        const pool = await havuz(ctx);
        const satirlar = await TURLER[tur].liste(pool, tureGoreFiltre(tur, f), await gibTablolari(pool));
        return { satirlar, sinir: LISTE_SINIRI, tasma: satirlar.length >= LISTE_SINIRI };
    }
    /** Süzgece uyan bütün kayıtların sayısı (V29): kilitsizler silinir, kilitliler yalnız bilgi */
    static async tumu(firma, tur, f) {
        if (!turGecerliMi(tur))
            throw ApiError.badRequest("Geçersiz kayıt türü.");
        const ctx = await baglan(firma);
        const pool = await havuz(ctx);
        const satirlar = await TURLER[tur].liste(pool, tureGoreFiltre(tur, f), await gibTablolari(pool), TUMU_SINIRI);
        const kilitli = satirlar.filter((s) => s.kilit).length;
        return { adet: satirlar.length - kilitli, kilitli, tasma: satirlar.length >= TUMU_SINIRI };
    }
    /** Bir carinin kartıyla birlikte silinecek kayıtları ve silinemezse nedeni (özet ekranı) */
    static async cariOzeti(firma, cariId) {
        const ctx = await baglan(firma);
        const pool = await havuz(ctx);
        const alt = await cariAltKayitlari(pool, cariId, await gibTablolari(pool));
        return { altKayitlar: alt.map((a) => ({ ...a, turAdi: TURLER[a.tur].ad })), neden: await cariSilinemezNedeni(pool, cariId, alt) };
    }
    /** Silme başlamadan: devir kilidi ve süren işler (ekranda uyarı için) */
    static async onDurum(firma) {
        const devir = await ServisDevir.durum(firma.firmaId);
        const suren = [...isler.values()].find((i) => i.durum === "CALISIYOR" && i.veritabani.toLowerCase() === firma.dbName.toLowerCase()) ?? null;
        const engel = islemSuruyorMu(firma.firmaId) ?? (devir.eskiYil && devir.kilitli ? "Devredilmiş geçmiş kilitli." : null);
        // Süzgeç seçimleri (istatistik kodu, vezne); okunamazsa ekran süzgeçsiz çalışır
        const secenekler = await baglan(firma)
            .then((ctx) => havuz(ctx))
            .then((pool) => suzgecSecenekleri(pool))
            .catch((e) => {
            logger.warn(`[SERVIS] Süzgeç seçenekleri okunamadı (${firma.dbName}): ${e?.message}`);
            return { istatistikler: [], vezneler: [] };
        });
        return { devir, engel, suren, secenekler };
    }
    static durum(silmeId, firmaId) {
        const is = isler.get(silmeId);
        if (!is)
            return null;
        if (firmaId !== undefined && is.firmaId !== firmaId)
            return null;
        return is;
    }
    static async baslat(firma, yapan, secim, onayVeritabani) {
        // İkinci onay veritabanı adını taşır (V12); başka veritabanına yanlışlıkla silme gitmesin
        if (String(onayVeritabani || "").trim().toLowerCase() !== firma.dbName.toLowerCase()) {
            throw ApiError.badRequest(`Onaylanan veritabanı (${onayVeritabani || "—"}) girilen veritabanıyla (${firma.dbName}) aynı değil.`);
        }
        const suren = islemSuruyorMu(firma.firmaId);
        if (suren)
            throw ApiError.conflict(suren);
        if (!(await SilmeGecmisiSqlRepository.tabloVarMi()))
            throw ApiError.badRequest("Merkez veritabanı güncel değil (göç 007_servis_silme çalıştırılmamış).");
        await yarimKalanlariKapat();
        const devir = await ServisDevir.kilitliyseEngelle(firma.firmaId);
        const ctx = await baglan(firma);
        const temiz = new Map();
        const bilgiler = new Map();
        const metinKes = (v, n) => String(v ?? "").slice(0, n);
        const ekle = (tur, id, b) => {
            const k = temiz.get(tur) ?? new Set();
            k.add(id);
            temiz.set(tur, k);
            if (b)
                bilgiler.set(`${tur}:${id}`, { no: metinKes(b.no, 60), tarih: b.tarih ? metinKes(b.tarih, 30) : null, cari: metinKes(b.cari, 120), tutar: metinKes(b.tutar, 60) });
        };
        let gibPool = null;
        for (const s of secim || []) {
            if (!turGecerliMi(s?.tur))
                throw ApiError.badRequest("Geçersiz kayıt türü.");
            const nolar = s.nolar && typeof s.nolar === "object" ? s.nolar : {};
            const bilgi = s.bilgi && typeof s.bilgi === "object" ? s.bilgi : {};
            for (const id of s.idler || []) {
                if (!Number.isInteger(Number(id)) || Number(id) <= 0)
                    continue;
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
                for (const r of satirlar)
                    if (!r.kilit)
                        ekle(s.tur, r.id, r);
            }
        }
        const toplam = [...temiz.values()].reduce((a, s) => a + s.size, 0);
        if (!toplam)
            throw ApiError.badRequest("Silinecek kayıt seçilmedi (süzgece uyan kilitsiz kayıt yok).");
        if (toplam > ISTEK_SINIRI)
            throw ApiError.badRequest(`Bir seferde en çok ${ISTEK_SINIRI} kayıt silinebilir; süzgeci daraltın.`);
        const anahtar = veritabaniAnahtari(ctx.dbServer, ctx.dbName);
        const istek = { secim: [...temiz.entries()].map(([tur, s]) => ({ tur, idler: [...s] })), kaynak: yapan.kaynak };
        // Veritabanı önce ayrılır (aynı anda ikinci silme geçmişe satır bırakmadan reddedilir), sonra geçmiş satırı açılır
        if (!SilmeDuraklama.baslat(anahtar, { silmeId: 0, veritabani: firma.dbName, yapan: yapan.ad, baslangic: new Date().toISOString(), asama: "YEDEK", toplam, islenen: 0 })) {
            throw ApiError.conflict("Bu veritabanında başka bir servis işlemi sürüyor; bitmesini bekleyin.");
        }
        let silmeId;
        try {
            silmeId = await SilmeGecmisiSqlRepository.baslat({ firmaId: firma.firmaId, dbName: firma.dbName, yapan: `${yapan.kaynak === "ADMIN" ? "admin" : "firma"}:${yapan.ad}`, istek });
        }
        catch (e) {
            SilmeDuraklama.bitir(anahtar);
            throw e;
        }
        SilmeDuraklama.guncelle(anahtar, { silmeId });
        const is = {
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
        if (isler.size > 100)
            for (const k of [...isler.keys()].slice(0, isler.size - 100))
                if (isler.get(k)?.durum !== "CALISIYOR")
                    isler.delete(k);
        void this.calis(is, firma, ctx, anahtar, yapan, temiz, bilgiler, devir.eskiYil);
        return is;
    }
    static async calis(is, firma, ctx, anahtar, yapan, secim, bilgiler, eskiYil) {
        const sinyal = setInterval(() => void SilmeGecmisiSqlRepository.sinyal(is.silmeId).catch(() => undefined), 30_000);
        const sonuc = { turlar: [], cariyleSilinen: 0, silinemeyenler: [], devir: null };
        const kayitlar = [];
        const bilgi = (tur, id) => bilgiler.get(`${tur}:${id}`) ?? { no: String(id), tarih: null, cari: "", tutar: "" };
        let silinen = 0;
        let hata = null;
        try {
            // 1) Tam yedek: alınamazsa hiçbir şey silinmez
            const { silinen: klasor } = await yedekKlasorleri();
            if (path.win32.isAbsolute(klasor))
                fs.mkdirSync(klasor, { recursive: true });
            const dosya = path.win32.join(klasor, secmeliSilmeYedekAdi(firma.firmaKodu));
            try {
                await veritabaniniYedekle(firma.dbName, dosya);
            }
            catch (e) {
                throw new Error(`Silmeden önce yedek alınamadı; hiçbir kayıt silinmedi. (${hataMetni(e)})`);
            }
            await SilmeGecmisiSqlRepository.yedekYaz(is.silmeId, dosya);
            // 2) Türler sırayla
            is.asama = "SILME";
            SilmeDuraklama.guncelle(anahtar, { asama: "SILME" });
            const pool = await havuz(ctx);
            const gib = await gibTablolari(pool);
            const ic = { ctx, kullaniciId: yapan.firmaKullaniciId || 1 };
            const silinenler = new Map();
            const silindi = (t, id) => {
                const s = silinenler.get(t) ?? new Set();
                s.add(id);
                silinenler.set(t, s);
            };
            const ilerle = () => {
                is.islenen++;
                SilmeDuraklama.guncelle(anahtar, { islenen: is.islenen });
            };
            for (const tur of SILME_SIRASI) {
                const idler = secim.get(tur);
                if (!idler?.size)
                    continue;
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
                            const n = await this.cariSil(id, ic, pool, gib, silinenler, silindi, (a) => kayitlar.push({ tur: a.tur, turAdi: TURLER[a.tur].ad, id: a.satir.id, no: a.satir.no, tarih: a.satir.tarih, cari: a.satir.cari, tutar: a.satir.tutar, cariyle: cariNo }));
                            sonuc.cariyleSilinen += n;
                        }
                        else {
                            await tanim.sil(id, ic, pool);
                            silindi(tur, id);
                        }
                        kayitlar.push({ tur, turAdi: tanim.ad, id, ...bilgi(tur, id) });
                        turSilinen++;
                        silinen++;
                    }
                    catch (e) {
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
                sonuc.devir = await ServisDevir.yenile(firma.firmaId, { admin: yapan.kaynak === "ADMIN", adminId: yapan.adminId, ad: `${yapan.ad} (Servis silmesi)`, firmaKullaniciId: yapan.firmaKullaniciId || null }, { veritabani: firma.dbName, silmeId: is.silmeId });
            }
            await SilmeGecmisiSqlRepository.bitir(is.silmeId, { durum: "TAMAM", sonuc, silinen: silinen + sonuc.cariyleSilinen, silinemeyen: sonuc.silinemeyenler.length, kayitlar });
        }
        catch (e) {
            hata = hataMetni(e);
            logger.error(`[SERVIS] Silme #${is.silmeId} (${firma.dbName}) hata: ${hata}`);
            await SilmeGecmisiSqlRepository.bitir(is.silmeId, { durum: "HATA", sonuc, silinen: silinen + sonuc.cariyleSilinen, silinemeyen: sonuc.silinemeyenler.length, hata, kayitlar }).catch(() => undefined);
        }
        finally {
            clearInterval(sinyal);
            SilmeDuraklama.bitir(anahtar);
        }
        const durum = hata ? "HATA" : "TAMAM";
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
                metin: `${yapan.ad}, Ayarlar › Servis ekranından ${firma.dbName} veritabanında seçerek silme yaptı (silme no ${is.silmeId}). ` +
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
    static async cariSil(cariId, ic, pool, gib, silinenler, silindi, altSilindi) {
        const alt = await cariAltKayitlari(pool, cariId, gib);
        const neden = await cariSilinemezNedeni(pool, cariId, alt);
        if (neden)
            throw new Error(neden);
        let n = 0;
        for (const a of alt) {
            if (silinenler.get(a.tur)?.has(a.satir.id))
                continue;
            try {
                await TURLER[a.tur].sil(a.satir.id, ic, pool);
            }
            catch (e) {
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
    static async gecmis(firmaId) {
        if (!(await SilmeGecmisiSqlRepository.tabloVarMi()))
            return [];
        await yarimKalanlariKapat();
        const liste = await SilmeGecmisiSqlRepository.firmaListesi(firmaId);
        // Bellekteki süren iş (sunucu yeniden başlamadıysa) ilerlemeyi de taşır
        return liste.map((s) => ({ ...s, ilerleme: isler.get(s.silmeId) ?? null }));
    }
    /** Bir silmede silinen kayıtlar (V31) */
    static async silinenler(firmaId, silmeId) {
        const s = await SilmeGecmisiSqlRepository.getir(silmeId);
        if (!s || s.firmaId !== firmaId)
            throw ApiError.notFound("Silme kaydı bulunamadı.");
        const k = await SilmeGecmisiSqlRepository.silinenler(silmeId);
        return { kayitlar: (k ?? []), saklandi: k !== null };
    }
    /**
     * Silme yedeğinden geri yükleme: veritabanı yedeğin alındığı ana döner (V8). Önce bugünkü hâlin güvenlik yedeği alınır;
     * oturumlar kapanır, veritabanı tek kullanıcıya alınıp yedek üzerine yazılır. Eski yılsa Devri Yenile yeniden çalışır.
     */
    static async geriYukle(adminId, adminAd, firmaId, silmeId, onayKodu) {
        const firma = await FirmaService.getir(firmaId);
        if ((onayKodu || "").trim().toUpperCase() !== firma.firmaKodu.toUpperCase())
            throw ApiError.badRequest("Onay için firma kodunu aynen yazın.");
        const s = await SilmeGecmisiSqlRepository.getir(silmeId);
        if (!s || s.firmaId !== firmaId)
            throw ApiError.notFound("Silme kaydı bulunamadı.");
        if (s.durum === "CALISIYOR")
            throw ApiError.conflict("Bu silme henüz bitmedi.");
        if (!s.yedekDosyasi || s.yedekSilindi)
            throw ApiError.badRequest("Bu silmenin yedeği yok ya da 30 gün dolduğu için temizlendi.");
        if (s.dbName.toLowerCase() !== firma.dbName.toLowerCase())
            throw ApiError.badRequest(`Yedek ${s.dbName} veritabanının; firmanın veritabanı artık ${firma.dbName}.`);
        if (fs.existsSync(path.win32.dirname(s.yedekDosyasi)) && !fs.existsSync(s.yedekDosyasi))
            throw ApiError.badRequest(`Yedek dosyası bulunamadı: ${s.yedekDosyasi}`);
        const suren = islemSuruyorMu(firmaId);
        if (suren)
            throw ApiError.conflict(suren);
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
            }
            catch (e) {
                throw ApiError.badRequest(`Geri yüklemeden önce güvenlik yedeği alınamadı; hiçbir şey değişmedi. (${hataMetni(e)})`);
            }
            OturumService.onbellegiTemizle();
            await veritabaniHavuzlariniKapat(firma.dbServer, firma.dbName).catch(() => undefined);
            await klonIle("master", async (pool) => {
                const db = kd(firma.dbName);
                await pool.request().batch(`ALTER DATABASE ${db} SET SINGLE_USER WITH ROLLBACK IMMEDIATE;`);
                try {
                    await pool.request().input("yol", sql.NVarChar(400), s.yedekDosyasi).query(`RESTORE DATABASE ${db} FROM DISK = @yol WITH REPLACE, RECOVERY`);
                }
                finally {
                    await pool.request().batch(`ALTER DATABASE ${db} SET MULTI_USER;`).catch((e) => logger.error(`[SERVIS] ${firma.dbName} MULTI_USER'a alınamadı: ${e?.message}`));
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
        }
        finally {
            SilmeDuraklama.bitir(anahtar);
        }
    }
}
