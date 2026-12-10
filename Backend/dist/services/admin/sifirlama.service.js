import fs from "fs";
import path from "path";
import sql from "mssql";
import { env } from "../../config/env.config.js";
import { veritabaniHavuzlariniKapat } from "../../config/mssql.config.js";
import { veritabaniHazirliklariniUnut } from "../../config/semaOnbellegi.js";
import { AdminLogSqlRepository } from "../../models/admin/adminLogSql.repository.js";
import { BulutSqlRepository } from "../../models/admin/bulutSql.repository.js";
import { FirmaSqlRepository } from "../../models/admin/firmaSql.repository.js";
import { IzlemeSqlRepository } from "../../models/admin/izlemeSql.repository.js";
import { KullaniciSqlRepository } from "../../models/admin/kullaniciSql.repository.js";
import { ApiError } from "../../utils/ApiError.js";
import { logger } from "../../utils/logger.js";
import { trZaman } from "../../utils/zaman.utils.js";
import { aktarimCalisiyorMu } from "../aktarim/aktarim.service.js";
import { devirSuruyorMu } from "../devir/devirKilidi.js";
import { gonderilenEBelgeSayisi } from "../aktarim/aktarimIzi.js";
import { ESKI_ARSIV } from "../belge/belgeArsiv.js";
import { dbKlasorAdi, firmaKlasoruOnbellekTemizle } from "../firmaKlasoru.js";
import { MerkezGirisService } from "../merkezGiris.service.js";
import { OturumService } from "../oturum.service.js";
import { firmaDbIleCalistir } from "./firmaBaglanti.service.js";
import { FirmaService } from "./firma.service.js";
import { kd, klonIle, klonYapilandirildiMi, nm, sablonSahibiniDenetle, sablondanGeriYukle, sablonYolu, yeniVeritabaninaGir, yeniVeritabaniniHazirla, } from "./klon.service.js";
import { firmaKlasorunuTasi, silinenKlasorKoku, sifirlamaYedekAdi } from "./silme.service.js";
import { veritabaniniYedekle, yedekKlasorleri } from "./yedek.service.js";
/**
 * "Şimdi Kalıcı Sil" — bulut firmanın veritabanı hemen boşaltılır, firma yeni açılmış gibi olur (docs/FIRMA_SIFIRLAMA_YOL_HARITASI.md).
 *
 * Sıra: oturumlar kapanır → firmanın o anki hâli Silinen klasörüne yedeklenir (doğrulanır) → şablon yedeği geçici adla geri yüklenir ve
 * yeni firma açılışındaki gibi hazırlanır (göçler, şablon ürünleri, firma girişi, firma bilgileri) → yalnız yönetici kullanıcılar eski
 * veritabanından kopyalanır → takas (eski veritabanı geçici ada, yenisi firmanın adına) → eski veritabanı silinir → merkez kayıtları.
 * Takastan önceki her hata geçici veritabanını siler; firma hiç değişmez. Takas yarıda kalırsa eski ad geri verilir.
 * Yalnız likya_klon'un açtığı (sahibi olduğu) veritabanları; firmanın SQL girişi ve şifresi aynı kalır.
 */
const KORUNAN_GIRISLER = ["sa", "likya_klon", "likya_admin_app"];
const suruyor = new Set();
export const sifirlamaSuruyorMu = (firmaId) => suruyor.has(firmaId);
const adAnahtari = (ad) => String(ad || "").trim().toLocaleUpperCase("tr-TR");
/**
 * K1: yalnız yöneticiler kalır. Firma veritabanında SISTEM_YONETICISI işaretli satırlar + merkezde "firma yöneticisi" hesapların bağlı
 * olduğu satırlar (kimlikle, yoksa adla) kalır. Merkezde firma yöneticisi hesaplar ve kalan satırlara bağlı hesaplar kalır; gerisi silinir.
 */
export const kullaniciPlani = (db, merkez) => {
    const kalan = new Set(db.filter((k) => k.yonetici).map((k) => k.id));
    const bagliSatir = (m) => db.find((k) => m.firmaDbKullaniciId !== null && k.id === m.firmaDbKullaniciId) ?? db.find((k) => adAnahtari(k.ad) === adAnahtari(m.kullaniciAdi));
    for (const m of merkez) {
        if (!m.firmaYoneticisi)
            continue;
        const s = bagliSatir(m);
        if (s)
            kalan.add(s.id);
    }
    const kalanMerkez = merkez.filter((m) => {
        if (m.firmaYoneticisi)
            return true;
        const s = bagliSatir(m);
        return !!s && kalan.has(s.id);
    });
    return {
        kalanDb: db.filter((k) => kalan.has(k.id)),
        silinenDb: db.filter((k) => !kalan.has(k.id)),
        kalanMerkez,
        silinenMerkez: merkez.filter((m) => !kalanMerkez.includes(m)),
    };
};
/** Ekranda gösterilen tek liste: ada göre birleşik (panel hesabı + firma kullanıcısı) */
const adListesi = (dbler, merkezler) => {
    const liste = new Map();
    for (const m of merkezler)
        liste.set(adAnahtari(m.kullaniciAdi), { kullaniciAdi: m.kullaniciAdi, adSoyad: m.adSoyad });
    for (const k of dbler)
        if (!liste.has(adAnahtari(k.ad)))
            liste.set(adAnahtari(k.ad), { kullaniciAdi: k.ad, adSoyad: null });
    return [...liste.values()].sort((a, b) => a.kullaniciAdi.localeCompare(b.kullaniciAdi, "tr"));
};
/** Veritabanının sunucudaki sahibi (yoksa null). */
const veritabaniSahibi = async (dbName) => klonIle("master", async (pool) => {
    const r = await pool.request().input("db", sql.NVarChar(128), dbName).query(`SELECT SUSER_SNAME(owner_sid) AS SAHIP FROM sys.databases WHERE name = @db`);
    return r.recordset[0]?.SAHIP ?? null;
});
const firmaDbKullanicilari = async (pool, dbName) => {
    const r = await pool.request().query(`
    IF OBJECT_ID(${nm(`${dbName}.dbo.TODVZ_KULLANICI`)}) IS NULL SELECT CAST(NULL AS int) AS I, CAST(NULL AS varchar(1)) AS AD, 0 AS Y WHERE 1 = 0
    ELSE SELECT KULLANICI_ID AS I, RTRIM(AD) AS AD, CAST(ISNULL(SISTEM_YONETICISI, 0) AS int) AS Y FROM ${kd(dbName)}.dbo.TODVZ_KULLANICI ORDER BY KULLANICI_ID`);
    return r.recordset.map((x) => ({ id: Number(x.I), ad: String(x.AD ?? "").trim(), yonetici: Number(x.Y) === 1 }));
};
/** Tarih-saat damgası (geçici veritabanı adları için): yyyymmddssddss */
const damga = (an = new Date()) => {
    const z = trZaman(an);
    const iki = (x) => String(x).padStart(2, "0");
    return `${z.gun.replace(/-/g, "")}${iki(z.saat)}${iki(z.dakika)}${iki(an.getSeconds())}`;
};
/** Ortak kolonlar (hesaplanan ve timestamp hariç); `kaynak` ve `hedef` veritabanlarında aynı tablo */
const ortakKolonlar = async (pool, kaynakDb, hedefDb, tablo) => {
    const oku = async (db) => (await pool.request().query(`
        SELECT c.name AS AD FROM ${kd(db)}.sys.columns c
        WHERE c.object_id = OBJECT_ID(${nm(`${db}.dbo.${tablo}`)}) AND c.is_computed = 0 AND TYPE_NAME(c.system_type_id) <> 'timestamp'
        ORDER BY c.column_id`)).recordset.map((x) => String(x.AD));
    const hedef = await oku(hedefDb);
    const kaynak = new Set((await oku(kaynakDb)).map((k) => k.toUpperCase()));
    return hedef.filter((k) => kaynak.has(k.toUpperCase()));
};
/**
 * Kalan yöneticileri eski veritabanından yeni veritabanına aynı kimlikle kopyalar (şablonda kullanıcı yok). Silinen veriye bağlı ayarlar
 * (vezne, yazıcı, istatistik) yeni veritabanında yoksa varsayılana döner; tek oturum kimliği boşalır (yeniden giriş). Kullanıcı görünümü
 * (gizlenen modüller) de kopyalanır. `pool` yeni veritabanına bağlıdır.
 */
const yoneticileriKopyala = async (pool, eskiDb, yeniDb, idler) => {
    if (!idler.length)
        return 0;
    const liste = idler.map((x) => Math.trunc(Number(x))).filter((x) => Number.isInteger(x)).join(",");
    const kolonlar = await ortakKolonlar(pool, eskiDb, yeniDb, "TODVZ_KULLANICI");
    const varMi = (await pool.request().query(`SELECT OBJECT_ID('dbo.TODVZ_VEZNE') AS V, OBJECT_ID('dbo.TODVZ_YAZICI') AS Y, OBJECT_ID('dbo.TODVZ_ISTATISTIK') AS I`)).recordset[0];
    const vezneVar = varMi.V !== null;
    const yaziciVar = varMi.Y !== null;
    const istatistikVar = varMi.I !== null;
    const ifade = (k) => {
        const K = k.toUpperCase();
        const o = `o.${kd(k)}`;
        if (K === "VEZNE_ID" && vezneVar) {
            return `CASE WHEN EXISTS (SELECT 1 FROM dbo.TODVZ_VEZNE v WHERE v.VEZNE_ID = ${o}) THEN ${o} ELSE (SELECT MIN(v.VEZNE_ID) FROM dbo.TODVZ_VEZNE v) END`;
        }
        if (K === "ONAY_ALINACAK_VEZNE_ID" && vezneVar)
            return `CASE WHEN EXISTS (SELECT 1 FROM dbo.TODVZ_VEZNE v WHERE v.VEZNE_ID = ${o}) THEN ${o} END`;
        if (K === "YAZICI_ID" && yaziciVar)
            return `CASE WHEN EXISTS (SELECT 1 FROM dbo.TODVZ_YAZICI y WHERE y.YAZICI_ID = ${o}) THEN ${o} END`;
        if (/_ISTATISTIK_ID$/.test(K) && istatistikVar)
            return `CASE WHEN EXISTS (SELECT 1 FROM dbo.TODVZ_ISTATISTIK i WHERE i.ISTATISTIK_ID = ${o}) THEN ${o} END`;
        if (K === "OTURUM_KIMLIGI")
            return "NULL";
        return o;
    };
    const r = await pool.request().batch(`
    SET NOCOUNT ON;
    DECLARE @n INT;
    SET IDENTITY_INSERT dbo.TODVZ_KULLANICI ON;
    INSERT INTO dbo.TODVZ_KULLANICI (${kolonlar.map(kd).join(", ")})
    SELECT ${kolonlar.map(ifade).join(", ")} FROM ${kd(eskiDb)}.dbo.TODVZ_KULLANICI o WHERE o.KULLANICI_ID IN (${liste}) ORDER BY o.KULLANICI_ID;
    SET @n = @@ROWCOUNT;
    SET IDENTITY_INSERT dbo.TODVZ_KULLANICI OFF;
    SELECT @n AS N;`);
    const yazilan = Number(r.recordset?.[0]?.N) || 0;
    if (yazilan !== idler.length)
        throw new Error(`Yönetici kullanıcılar kopyalanamadı (${idler.length} kullanıcıdan ${yazilan}).`);
    const gorunum = (await pool.request().query(`SELECT OBJECT_ID('dbo.TODVZ_KULLANICI_GORUNUM') AS Y, OBJECT_ID(${nm(`${eskiDb}.dbo.TODVZ_KULLANICI_GORUNUM`)}) AS E`)).recordset[0];
    if (gorunum.Y !== null && gorunum.E !== null) {
        const gk = await ortakKolonlar(pool, eskiDb, yeniDb, "TODVZ_KULLANICI_GORUNUM");
        if (gk.some((k) => k.toUpperCase() === "KULLANICI_ID")) {
            await pool.request().batch(`
        INSERT INTO dbo.TODVZ_KULLANICI_GORUNUM (${gk.map(kd).join(", ")})
        SELECT ${gk.map((k) => `g.${kd(k)}`).join(", ")} FROM ${kd(eskiDb)}.dbo.TODVZ_KULLANICI_GORUNUM g WHERE g.KULLANICI_ID IN (${liste});`);
        }
    }
    return yazilan;
};
/** Eski belge arşivi (Backend/belge-arsiv/{db}) varsa Silinen'e taşınır: süreç yeniden başlayınca yeni firmanın klasörüne kopyalanmasın. */
const eskiArsiviTasi = (dbName, firmaKodu, ek) => {
    const kaynak = path.join(ESKI_ARSIV, dbKlasorAdi(dbName));
    if (!fs.existsSync(kaynak))
        return null;
    const kok = silinenKlasorKoku();
    let hedef = path.join(kok, `${dbKlasorAdi(firmaKodu)}_eski-arsiv_${ek}`);
    for (let i = 2; fs.existsSync(hedef); i++)
        hedef = path.join(kok, `${dbKlasorAdi(firmaKodu)}_eski-arsiv_${ek}_${i}`);
    fs.mkdirSync(kok, { recursive: true });
    fs.renameSync(kaynak, hedef);
    return hedef;
};
export class SifirlamaService {
    /** Panelden sıfırlanamıyorsa nedeni; sıfırlanabiliyorsa null. */
    static async sifirlanamazNedeni(firma) {
        if (firma.baglantiModu !== "cloud")
            return "Yalnız sunucumuzdaki (bulut) firmalar panelden sıfırlanabilir.";
        if (firma.durum === "SILINDI")
            return "Firma silinmiş; veritabanı yok.";
        if (!klonYapilandirildiMi())
            return "Bu sunucuda veritabanı işlemleri kapalı (klonlama hesabı tanımlı değil).";
        if (!firma.dbUser || KORUNAN_GIRISLER.includes(firma.dbUser.toLowerCase()))
            return "Firmanın kendi SQL girişi yok; panelden sıfırlanamaz.";
        if (suruyor.has(firma.firmaId))
            return "Bu firma şu anda sıfırlanıyor; lütfen bekleyin.";
        if (aktarimCalisiyorMu(firma.firmaId))
            return "Firmada çalışan bir veri aktarımı var; bitmesini bekleyin.";
        if (devirSuruyorMu(firma.firmaId))
            return "Firmada yıl sonu devri işi çalışıyor; bitmesini bekleyin.";
        if (!(await sablonYolu().catch(() => "")))
            return "Şablon yedeği tanımlı değil (SABLON_YEDEK_DOSYASI ayarı).";
        const { silinen } = await yedekKlasorleri().catch(() => ({ silinen: "" }));
        if (!path.win32.isAbsolute(silinen))
            return "Yedek klasörü tanımlı değil (YEDEK_KLASORU ayarı); sıfırlamadan önce yedek alınamaz.";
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
            return "Bu firmanın veritabanı panelden açılmamış; panelden sıfırlanamaz.";
        }
        return null;
    }
    /** Onay penceresi için: kalacak / silinecek kullanıcılar, gönderilmiş e-belge (K3), mobil erişim. */
    static async bilgi(firmaId) {
        const firma = await FirmaService.getir(firmaId);
        const bos = { sifirlanamazNedeni: null, kalacakKullanicilar: [], silinecekKullanicilar: [], gonderilenEBelge: null, mobilErisim: 0 };
        const neden = await this.sifirlanamazNedeni(firma);
        if (neden)
            return { ...bos, sifirlanamazNedeni: neden };
        const { db, eBelge } = await klonIle("master", async (pool) => ({
            db: await firmaDbKullanicilari(pool, firma.dbName),
            eBelge: await gonderilenEBelgeSayisi(pool, firma.dbName).catch(() => null),
        }));
        const plan = kullaniciPlani(db, await KullaniciSqlRepository.firmaKullanicilari(firmaId));
        return {
            sifirlanamazNedeni: plan.kalanDb.length ? null : "Firmada yönetici kullanıcı yok; sıfırlamadan sonra kimse giremezdi. Önce bir yönetici tanımlayın.",
            kalacakKullanicilar: adListesi(plan.kalanDb, plan.kalanMerkez),
            silinecekKullanicilar: adListesi(plan.silinenDb, plan.silinenMerkez),
            gonderilenEBelge: eBelge,
            mobilErisim: await BulutSqlRepository.mobilErisimSayisi(firmaId).catch(() => 0),
        };
    }
    static async sifirla(yapan, firmaId, onayKodu) {
        const baslangic = Date.now();
        const firma = await FirmaService.getir(firmaId);
        if ((onayKodu || "").trim().toUpperCase() !== firma.firmaKodu.toUpperCase())
            throw ApiError.badRequest("Onay için firma kodunu aynen yazın.");
        const neden = await this.sifirlanamazNedeni(firma);
        if (neden)
            throw ApiError.badRequest(neden);
        if (suruyor.has(firmaId))
            throw ApiError.conflict("Bu firma şu anda sıfırlanıyor; lütfen bekleyin.");
        suruyor.add(firmaId);
        const db = firma.dbName;
        const an = new Date();
        const d = damga(an);
        const gecici = `${db}_S${d}`;
        const eski = `${db}_E${d}`;
        const adimlar = { dbName: db, oncekiDurum: firma.durum };
        const notlar = [];
        let geciciAcildi = false;
        // Geçici ad bizim (adım 1'de boş olduğu görüldü): hata olursa o adla ne kaldıysa (geri yükleme yarıda kalıp "RESTORING" dahil) silinir
        let geciciBizim = false;
        let takasYapildi = false;
        try {
            const sablon = await sablonYolu();
            adimlar.sablon = sablon;
            // 1) Kullanıcı planı (K1) ve ön bilgiler
            const { dbKullanicilari, eBelge } = await klonIle("master", async (pool) => {
                await sablonSahibiniDenetle(pool);
                // Şablon yedeği okunamıyorsa firmaya hiç dokunulmaz (yedek bile alınmaz)
                try {
                    await pool.request().input("yol", sql.NVarChar(400), sablon).query(`RESTORE FILELISTONLY FROM DISK = @yol`);
                }
                catch (err) {
                    throw ApiError.badRequest(`Şablon yedeği okunamadı (${sablon}): ${String(err?.message || err).slice(0, 200)}`);
                }
                const c = (await pool.request().input("g", sql.NVarChar(128), gecici).input("e", sql.NVarChar(128), eski).query(`SELECT DB_ID(@g) AS G, DB_ID(@e) AS E`)).recordset[0];
                if (c.G !== null || c.E !== null)
                    throw ApiError.conflict("Geçici veritabanı adı kullanımda; bir dakika sonra yeniden deneyin.");
                geciciBizim = true;
                return { dbKullanicilari: await firmaDbKullanicilari(pool, db), eBelge: await gonderilenEBelgeSayisi(pool, db).catch(() => null) };
            });
            const plan = kullaniciPlani(dbKullanicilari, await KullaniciSqlRepository.firmaKullanicilari(firmaId));
            if (!plan.kalanDb.length)
                throw ApiError.badRequest("Firmada yönetici kullanıcı yok; sıfırlamadan sonra kimse giremezdi. Önce bir yönetici tanımlayın.");
            adimlar.gonderilenEBelge = eBelge;
            // 2) Oturumlar kapanır, uygulamanın bağlantıları bırakılır (yedekten sonra yazılan kayıt kalmasın)
            adimlar.kapananOturum = await IzlemeSqlRepository.oturumlariIptalEt({ firmaId }, yapan.adminId).catch(() => 0);
            OturumService.onbellegiTemizle();
            MerkezGirisService.baglantiOnbelleginiTemizle(firmaId);
            await veritabaniHavuzlariniKapat(firma.dbServer, db).catch(() => undefined);
            // 3) Önce yedek: alınamazsa hiçbir şey değişmez
            const { silinen } = await yedekKlasorleri();
            // Klasör hiç silme yapılmamış sunucuda henüz yoktur; SQL Server klasör açmaz (uygulama aynı sunucuda)
            if (path.win32.isAbsolute(silinen))
                fs.mkdirSync(silinen, { recursive: true });
            const yedekDosya = path.win32.join(silinen, sifirlamaYedekAdi(firma.firmaKodu, an));
            adimlar.yedekBoyut = await veritabaniniYedekle(db, yedekDosya);
            adimlar.yedekDosya = yedekDosya;
            // 4) Yeni veritabanı: şablondan geçici adla, yeni firma açılışındaki gibi hazırlanır + yöneticiler
            await klonIle("master", (pool) => sablondanGeriYukle(pool, { dbName: gecici, sablon, acildi: () => (geciciAcildi = true) }));
            await yeniVeritabaninaGir(gecici);
            const hazirlik = await klonIle(gecici, async (pool) => {
                const h = await yeniVeritabaniniHazirla(pool, { ...firma, dbUser: firma.dbUser });
                const kopyalanan = await yoneticileriKopyala(pool, db, gecici, plan.kalanDb.map((k) => k.id));
                return { ...h, kopyalanan };
            });
            adimlar.semaSurumu = hazirlik.goc.sonraki;
            adimlar.uygulananGocler = hazirlik.goc.uygulanan.length;
            // 5) Takas: eski → geçici ad, yeni → firmanın adı. Firma tarafında bağlantı tutan biri araya girerse birkaç kez denenir.
            const takas = await this.takasEt(db, gecici, eski, firma.dbUser);
            takasYapildi = true;
            geciciAcildi = false;
            if (takas.girisAcilamadi)
                notlar.push(takas.girisAcilamadi);
            // 6) Eski veritabanı silinir (yedeği alındı). Silinemezse firma yine de sıfırlanmıştır; not düşülür.
            try {
                await klonIle("master", (pool) => pool.request().batch(`IF DB_ID(${nm(eski)}) IS NOT NULL BEGIN ALTER DATABASE ${kd(eski)} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ${kd(eski)}; END`));
            }
            catch (err) {
                notlar.push(`Eski veritabanı ${eski} adıyla sunucuda kaldı; elle silinmeli (${String(err?.message || err).slice(0, 200)}).`);
                logger.error(`[SIFIRLAMA] ${firma.firmaKodu}: eski veritabanı ${eski} silinemedi: ${err?.message}`);
            }
            // 7) Uygulamanın bu veritabanı için tuttukları: havuzlar, "tablolar hazırlandı" önbellekleri, merkez bağlantı bilgisi, oturumlar
            await veritabaniHavuzlariniKapat(firma.dbServer, db).catch(() => undefined);
            adimlar.temizlenenOnbellek = veritabaniHazirliklariniUnut(db);
            MerkezGirisService.baglantiOnbelleginiTemizle(firmaId);
            OturumService.onbellegiTemizle();
            firmaKlasoruOnbellekTemizle(db);
            // 8) Merkez kayıtları: her adım ayrı; biri tutmazsa not düşülür (veritabanı zaten sıfırlandı)
            const adim = async (ad, is) => {
                try {
                    return await is();
                }
                catch (err) {
                    notlar.push(`${ad} yapılamadı: ${String(err?.message || err).slice(0, 200)}`);
                    logger.error(`[SIFIRLAMA] ${firma.firmaKodu}: ${ad} yapılamadı: ${err?.message}`);
                    return undefined;
                }
            };
            adimlar.silinenMerkezKullanici = await adim("Panel kullanıcılarının silinmesi", () => KullaniciSqlRepository.firmaKullanicilariniSil(firmaId, plan.silinenMerkez.map((m) => m.kullaniciId)));
            await adim("Yönetici hesaplarının eşlenmesi", async () => {
                for (const k of plan.kalanDb)
                    await KullaniciSqlRepository.firmaDbKimligiGuncelle(firmaId, k.ad, k.id);
            });
            adimlar.silinenMobilErisim = await adim("Mobil cari erişimlerinin silinmesi", () => BulutSqlRepository.mobilErisimleriSil(firmaId));
            const haftalik = await BulutSqlRepository.yedekDosyasi(firmaId).catch(() => null);
            const durum = (await adim("Firma durumunun güncellenmesi", () => BulutSqlRepository.sifirlandiIsaretle(firmaId)));
            adimlar.aktifeDondu = !!durum?.aktifeDondu;
            adimlar.durum = durum?.aktifeDondu ? "AKTIF" : firma.durum;
            await adim("Şema sürümünün yazılması", () => FirmaSqlRepository.semaSurumuYaz(firmaId, hazirlik.goc.sonraki));
            // Haftalık yedek eski veriyi içerir: silinir (yalnız Firmalar klasöründeki firmanın kendi dosyası)
            const { firmalar } = await yedekKlasorleri();
            if (haftalik && path.win32.dirname(haftalik).toLowerCase() === firmalar.toLowerCase()) {
                try {
                    fs.unlinkSync(haftalik);
                    adimlar.haftalikYedekSilindi = true;
                }
                catch (err) {
                    if (err?.code !== "ENOENT")
                        notlar.push(`Haftalık yedek dosyası silinemedi (${err?.code || err?.message}).`);
                }
            }
            // Belge klasörü (logo, arşiv, e-Belge kopyaları) Silinen'e: silmedeki kural, 90 gün
            const ek = trZaman(an).gun.replace(/-/g, "");
            const klasor = firmaKlasorunuTasi(db, firma.firmaKodu, env.BELGE_KOK, ek);
            if (klasor.hedef)
                adimlar.klasorTasindi = klasor.hedef;
            else if (klasor.hata)
                notlar.push(`Firma belge klasörü taşınamadı (${klasor.hata}).`);
            try {
                const arsiv = eskiArsiviTasi(db, firma.firmaKodu, ek);
                if (arsiv)
                    adimlar.eskiArsivTasindi = arsiv;
            }
            catch (err) {
                notlar.push(`Eski belge arşivi taşınamadı (${err?.code || err?.message}).`);
            }
            // 9) Doğru yer: firmanın kendi girişiyle yeni veritabanına bağlanılıyor mu
            await adim("Firma girişiyle bağlantı denemesi", async () => {
                const r = await firmaDbIleCalistir(firmaId, (pool) => pool.request().query(`SELECT DB_NAME() AS D, IS_MEMBER('db_owner') AS O, (SELECT COUNT(*) FROM dbo.TODVZ_KULLANICI) AS K`));
                const x = r.recordset[0];
                if (String(x.D).toLowerCase() !== db.toLowerCase() || Number(x.O) !== 1)
                    throw new Error(`beklenmeyen bağlantı (${x.D}, db_owner=${x.O})`);
                adimlar.firmaGirisiKullanici = Number(x.K);
            });
            const sonuc = {
                firma: await FirmaService.getir(firmaId),
                yedekDosya,
                kalanKullanicilar: adListesi(plan.kalanDb, plan.kalanMerkez).map((k) => k.kullaniciAdi),
                silinenKullanicilar: adListesi(plan.silinenDb, plan.silinenMerkez).map((k) => k.kullaniciAdi),
                notlar,
                sureSn: Math.round((Date.now() - baslangic) / 100) / 10,
            };
            await AdminLogSqlRepository.islemLogu({
                adminId: yapan.adminId,
                islem: "FIRMA_SIFIRLANDI",
                hedefTur: "FIRMA",
                hedefId: firmaId,
                eski: { durum: firma.durum, kullanicilar: [...sonuc.kalanKullanicilar, ...sonuc.silinenKullanicilar] },
                yeni: { ...adimlar, kalanKullanicilar: sonuc.kalanKullanicilar, silinenKullanicilar: sonuc.silinenKullanicilar, notlar, sureSn: sonuc.sureSn },
            }).catch((err) => logger.error(`[SIFIRLAMA] ${firma.firmaKodu}: işlem kaydı yazılamadı: ${err?.message}`));
            logger.info(`[SIFIRLAMA] ${firma.firmaKodu} (${db}) sıfırlandı; ${sonuc.sureSn} sn, yedek ${yedekDosya}`);
            return sonuc;
        }
        catch (err) {
            // Takastan önce: geçici veritabanı silinir, firma değişmedi
            if (!takasYapildi && geciciBizim) {
                await klonIle("master", (pool) => pool.request().batch(`
            IF DB_ID(${nm(gecici)}) IS NOT NULL
            BEGIN
              IF DATABASEPROPERTYEX(${nm(gecici)}, 'Status') = 'ONLINE' ALTER DATABASE ${kd(gecici)} SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
              DROP DATABASE ${kd(gecici)};
            END`)).catch((e) => logger.error(`[SIFIRLAMA] ${firma.firmaKodu}: geçici veritabanı ${gecici} silinemedi: ${e?.message}`));
            }
            await AdminLogSqlRepository.islemLogu({
                adminId: yapan.adminId,
                islem: "FIRMA_SIFIRLANAMADI",
                hedefTur: "FIRMA",
                hedefId: firmaId,
                yeni: { ...adimlar, geciciAcildi, takasYapildi, hata: String(err?.message || err).slice(0, 500) },
            }).catch(() => undefined);
            logger.error(`[SIFIRLAMA] ${firma.firmaKodu} sıfırlanamadı: ${err?.message}`);
            if (err instanceof ApiError)
                throw err;
            throw ApiError.badRequest(`Firma sıfırlanamadı; firma değişmedi. ${String(err?.message || err).slice(0, 300)}`);
        }
        finally {
            suruyor.delete(firmaId);
        }
    }
    /**
     * Eski veritabanını `eski` adına, yeniyi (`gecici`) firmanın adına alır. Her adım ters adımıyla geri alınabilir; bir adım tutmazsa
     * önceki hâline döner (firmanın adında yine eski veritabanı olur) ve hata fırlatılır. Takas süresince firmanın SQL girişi kapatılır:
     * uygulama yeniden bağlanıp tek kullanıcı kipindeki veritabanını kapamasın (yeni ad verilmişken MULTI_USER'a dönülemezdi). Giriş
     * sonunda her durumda açılır (panelde girişler hiç kapatılmaz; yarıda kalan bir denemeden sonra yeniden çalıştırmak da açar).
     * Başka bir bağlantı araya girerse ("exclusively locked") birkaç kez denenir.
     */
    static async takasEt(db, gecici, eski, giris) {
        return klonIle("master", async (pool) => {
            const calistir = (s) => pool.request().batch(s);
            let girisKapali = false;
            try {
                await calistir(`ALTER LOGIN ${kd(giris)} DISABLE;`);
                girisKapali = true;
            }
            catch (err) {
                logger.warn(`[SIFIRLAMA] ${db}: firma girişi (${giris}) takas için kapatılamadı: ${err?.message}`);
            }
            const girisiAc = async () => {
                if (!girisKapali)
                    return {};
                for (let deneme = 1;; deneme++) {
                    try {
                        await calistir(`ALTER LOGIN ${kd(giris)} ENABLE;`);
                        return {};
                    }
                    catch (err) {
                        if (deneme >= 3) {
                            logger.error(`[SIFIRLAMA] ${db}: firma girişi (${giris}) yeniden açılamadı: ${err?.message}`);
                            return { girisAcilamadi: `Firmanın SQL girişi (${giris}) yeniden açılamadı; sunucuda ALTER LOGIN ${giris} ENABLE çalıştırılmalı.` };
                        }
                        await new Promise((r) => setTimeout(r, 500));
                    }
                }
            };
            let sonHata = null;
            for (let deneme = 1; deneme <= 3; deneme++) {
                let eskiAdda = false;
                try {
                    try {
                        await calistir(`ALTER DATABASE ${kd(db)} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; ALTER DATABASE ${kd(db)} MODIFY NAME = ${kd(eski)};`);
                        eskiAdda = true;
                    }
                    catch (err) {
                        await calistir(`IF DB_ID(${nm(db)}) IS NOT NULL ALTER DATABASE ${kd(db)} SET MULTI_USER;`).catch(() => undefined);
                        throw err;
                    }
                    await calistir(`ALTER DATABASE ${kd(gecici)} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; ALTER DATABASE ${kd(gecici)} MODIFY NAME = ${kd(db)};`);
                    try {
                        await calistir(`ALTER DATABASE ${kd(db)} SET MULTI_USER;`);
                    }
                    catch (err) {
                        // Yeni veritabanı firmanın adında ama tek kullanıcıda: geri al (yeni → geçici ad, eski → firmanın adı)
                        await calistir(`ALTER DATABASE ${kd(db)} MODIFY NAME = ${kd(gecici)};`).catch(() => undefined);
                        throw err;
                    }
                    return await girisiAc();
                }
                catch (err) {
                    sonHata = err;
                    if (eskiAdda) {
                        await calistir(`IF DB_ID(${nm(db)}) IS NULL AND DB_ID(${nm(eski)}) IS NOT NULL ALTER DATABASE ${kd(eski)} MODIFY NAME = ${kd(db)};
               IF DB_ID(${nm(db)}) IS NOT NULL ALTER DATABASE ${kd(db)} SET MULTI_USER;`).catch((e) => logger.error(`[SIFIRLAMA] ${db}: takas geri alınamadı: ${e?.message}`));
                    }
                    const kilitli = /exclusive|exclusively|locked|in use/i.test(String(err?.message || ""));
                    if (!kilitli || deneme === 3)
                        break;
                    await new Promise((r) => setTimeout(r, 1500 * deneme));
                }
            }
            await girisiAc();
            throw new Error(`Veritabanları yer değiştirilemedi: ${String(sonHata?.message || sonHata).slice(0, 300)}`);
        });
    }
}
