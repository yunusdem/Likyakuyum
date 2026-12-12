import crypto from "crypto";
import fs from "fs";
import path from "path";
import sql from "mssql";
import { adminYapilandirildiMi } from "../../config/adminDb.config.js";
import { env } from "../../config/env.config.js";
import { veritabaniHavuzlariniKapat } from "../../config/mssql.config.js";
import { veritabaniHazirliklariniUnut } from "../../config/semaOnbellegi.js";
import { AdminLogSqlRepository } from "../../models/admin/adminLogSql.repository.js";
import { AyarSqlRepository } from "../../models/admin/ayarSql.repository.js";
import { DevirSqlRepository } from "../../models/admin/devirSql.repository.js";
import { FirmaSqlRepository } from "../../models/admin/firmaSql.repository.js";
import { alanKodu } from "../../utils/alanKodu.js";
import { ApiError } from "../../utils/ApiError.js";
import { logger } from "../../utils/logger.js";
import { firmaDbAnahtari } from "../admin/firmaBaglanti.service.js";
import { FirmaService } from "../admin/firma.service.js";
import { kd, klonHavuzu, klonIle, klonYapilandirildiMi, nm, sablondanGeriYukle, yeniVeritabaninaGir } from "../admin/klon.service.js";
import { sifirlamaSuruyorMu } from "../admin/sifirlama.service.js";
import { veritabaniniYedekle } from "../admin/yedek.service.js";
import { aktarimCalisiyorMu } from "../aktarim/aktarim.service.js";
import { bulutFirmaYolu, firmaKlasoruOnbellekTemizle } from "../firmaKlasoru.js";
import { MerkezGirisService } from "../merkezGiris.service.js";
import { OturumService } from "../oturum.service.js";
import { PanoApiService } from "../panoApi/panoApi.service.js";
import { acilisMaliyetleri, tumBakiyeler, urunKapanis, vezneKapanis } from "./devirBakiye.js";
import { acilisiOku, acilislariYaz, acilisVarsayilanlari, beklenenBakiyeler, kayitTablolariniKur, kimlikTablosu, tetikleyicileriAc, tetikleyicileriKapat, yeniYiliHazirla, } from "./devirMotoru.js";
import { aktifYilOnbelleginiTemizle } from "./aktifYil.js";
import { devirdekiFirmalar, devirSuruyorMu } from "./devirKilidi.js";
import { acikIsler, devirKalemleri, secimHatalari } from "./devirOnKontrol.js";
import { devirRaporu, farkOzeti } from "./devirRaporu.js";
import { BOSALTILACAK_TABLOLAR, STOK_KART_ALT_TABLOLARI, adinYili, gecerliAdYili, yeniAdOnerisi } from "./devirTablolari.js";
/**
 * Yıl sonu devri — yürütme (docs/DEVIR_YOL_HARITASI.md, F3–F6).
 *
 * Devir (eş alanlar birlikte, K8 / K22): açık iş denetimi → merkezde devir kaydı (CALISIYOR; aynı firmada ikinci devri engeller) → her alan
 * için eski yılın yedeği (K15, Devir klasörü) → yedek yeni adla geri yüklenir → kesim bakiyeleri bu kopyadan hesaplanır → TEK İŞLEMDE
 * hareketler boşaltılır, açılışlar yazılır, açılış eski kapanışla karşılaştırılır (K27; fark varsa işlem geri alınır) → merkezde yeni yıl
 * firma kaydı (K7) → geçiş anı geldiyse anahtarlar taşınır (K23). Hangi adımda olursa olsun hata: açılan yeni veritabanları ve merkez
 * kayıtları silinir, eski yıl hiç değişmez.
 */
const AD_KURALI = /^[A-Za-z][A-Za-z0-9_]{2,63}$/;
const KOD_KURALI = /^[A-Za-z0-9_-]{2,20}$/;
const GUN_KURALI = /^\d{4}-\d{2}-\d{2}$/;
/** Bugün (Türkiye saati) YYYY-AA-GG */
const trBugun = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
/**
 * Kesim tarihi: eski yılın içinde (K4, varsayılan 31.12) ya da geç devirde yeni yılın bugüne kadarki bir günü (§5: Ocak fişleri eski yıla
 * girilmişse kesim devir günüdür; o fişlerin etkisi açılışa girer). Gelecek yeni yıl günü olmaz.
 */
const kesimHatasi = (kesim, eskiYil) => {
    if (!GUN_KURALI.test(kesim) || Number.isNaN(Date.parse(kesim)))
        return "Kesim tarihi YYYY-AA-GG olmalı.";
    const y = Number(kesim.slice(0, 4));
    if (y === eskiYil)
        return null;
    if (y === eskiYil + 1 && kesim <= trBugun())
        return null;
    return `Kesim tarihi ${eskiYil} yılı içinde olmalı (geç devirde ${eskiYil + 1} yılının bugüne kadarki bir günü de seçilebilir).`;
};
const IS_ZAMAN_ASIMI_MS = 3 * 60 * 60 * 1000;
// ------------------------------------------------------------------ işler
const isler = new Map();
const calisanFirmalar = devirdekiFirmalar;
export { devirSuruyorMu };
const isBaslat = (tur, firmaIdler, calis) => {
    if (firmaIdler.some((f) => calisanFirmalar.has(f)))
        throw ApiError.conflict("Bu firmada şu anda bir devir işi çalışıyor; bitmesini bekleyin.");
    for (const f of firmaIdler)
        calisanFirmalar.add(f);
    const is = {
        isId: crypto.randomBytes(8).toString("hex"),
        tur,
        firmaIdler,
        durum: "CALISIYOR",
        adim: "BASLA",
        yuzde: 0,
        mesaj: "Başlatıldı",
        baslangic: new Date().toISOString(),
        bitis: null,
        hata: null,
        sonuc: [],
    };
    isler.set(is.isId, is);
    void (async () => {
        try {
            await calis(is);
            is.durum = "BITTI";
            is.yuzde = 100;
            is.mesaj = "Tamamlandı";
        }
        catch (err) {
            is.durum = "HATA";
            is.hata = String(err?.message || err).slice(0, 1500);
            logger.error(`[DEVIR] ${tur} ${firmaIdler.join(",")}: ${is.hata}`);
        }
        finally {
            is.bitis = new Date().toISOString();
            for (const f of firmaIdler)
                calisanFirmalar.delete(f);
            if (isler.size > 50)
                for (const k of [...isler.keys()].slice(0, isler.size - 50))
                    isler.delete(k);
        }
    })();
    return is;
};
const ilerle = (is, adim, yuzde, mesaj) => Object.assign(is, { adim, yuzde: Math.round(yuzde), mesaj });
/**
 * Süren devirlerin canlılık işareti: dakikada bir merkezde SON_SINYAL yazılır. Yarım kalan devir temizliği yalnız işareti eskimiş kaydı
 * siler; ikinci bir sunucu (aynı merkez) başka sürecin yürüttüğü devri yarım sanmaz.
 */
const sinyaldekiDevirler = new Set();
let sinyalZamanlayici = null;
const sinyalBaslat = (devirId) => {
    sinyaldekiDevirler.add(devirId);
    if (sinyalZamanlayici)
        return;
    sinyalZamanlayici = setInterval(() => {
        if (!sinyaldekiDevirler.size) {
            if (sinyalZamanlayici)
                clearInterval(sinyalZamanlayici);
            sinyalZamanlayici = null;
            return;
        }
        void DevirSqlRepository.sinyal([...sinyaldekiDevirler]).catch((err) => logger.warn(`[DEVIR] Canlılık işareti yazılamadı: ${err?.message}`));
    }, 60_000);
    sinyalZamanlayici.unref();
};
// ------------------------------------------------------------------ yardımcılar
const hataMetni = (err) => String(err?.message || err || "Bilinmeyen hata").slice(0, 800);
const damga = (an = new Date()) => new Date(an.getTime() + 3 * 3600_000).toISOString().replace(/[-:T]/g, "").slice(0, 14);
const gunUtc = (gun) => new Date(`${gun}T00:00:00Z`);
/** Yeni yılın 01.01 00:00'ı (Türkiye saati) */
const gecisAni = (yeniYil) => new Date(Date.UTC(yeniYil, 0, 1) - 3 * 3600_000);
const trYil = () => {
    const t = new Date(Date.now() + 3 * 3600_000);
    return { yil: t.getUTCFullYear(), ay: t.getUTCMonth() + 1 };
};
/** Veritabanını yazmaya kapatır / açar (Geri Al). Açık bağlantıların süren işlemleri geri alınır. */
const yazmaKilidi = (db, kapat) => klonIle("master", (pool) => pool.request().batch(`ALTER DATABASE ${kd(db)} SET ${kapat ? "READ_ONLY" : "READ_WRITE"} WITH ROLLBACK IMMEDIATE;`));
const devirKlasoru = async () => {
    const kok = await AyarSqlRepository.oku("YEDEK_KLASORU").catch(() => "");
    if (!kok || !path.win32.isAbsolute(kok))
        throw ApiError.badRequest("Yedek klasörü tanımlı değil (YEDEK_KLASORU ayarı); devirden önce yedek alınamaz.");
    return path.win32.join(kok, "Devir");
};
const dbBilgisi = (db) => klonIle("master", async (pool) => {
    const r = await pool.request().input("d", sql.NVarChar(128), db).query(`SELECT SUSER_SNAME(owner_sid) AS SAHIP FROM sys.databases WHERE name = @d`);
    return { var: r.recordset.length > 0, sahip: r.recordset[0]?.SAHIP ?? null };
});
const dbSil = (db) => klonIle("master", (pool) => pool.request().batch(`
      IF DB_ID(${nm(db)}) IS NOT NULL
      BEGIN
        IF DATABASEPROPERTYEX(${nm(db)}, 'Status') = 'ONLINE' ALTER DATABASE ${kd(db)} SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
        DROP DATABASE ${kd(db)};
      END`));
/** Uygulamanın bu veritabanı / firma için tuttukları */
const onbellekleriTemizle = async (dbServer, db, firmaIdler) => {
    await veritabaniHavuzlariniKapat(dbServer, db).catch(() => undefined);
    veritabaniHazirliklariniUnut(db);
    for (const id of firmaIdler)
        MerkezGirisService.baglantiOnbelleginiTemizle(id);
    OturumService.onbellegiTemizle();
    firmaKlasoruOnbellekTemizle(db);
};
/** Firma belge klasöründen yeni yıla geçecekler: logo, resim, şablon (arşiv ve e-Belge kopyaları eski yılda kalır) */
const belgeKlasorleriniKopyala = (eskiDb, yeniDb) => {
    try {
        if (!env.BELGE_KOK)
            return null;
        const kaynak = bulutFirmaYolu(eskiDb), hedef = bulutFirmaYolu(yeniDb);
        if (!fs.existsSync(kaynak))
            return null;
        const gez = (dizin, derinlik) => {
            for (const e of fs.readdirSync(dizin, { withFileTypes: true })) {
                if (!e.isDirectory())
                    continue;
                const tam = path.join(dizin, e.name);
                if (["Logolar", "Resimler", "Sablonlar"].includes(e.name))
                    fs.cpSync(tam, path.join(hedef, path.relative(kaynak, tam)), { recursive: true, force: false });
                else if (derinlik < 2)
                    gez(tam, derinlik + 1);
            }
        };
        gez(kaynak, 0);
        return null;
    }
    catch (err) {
        return `Logo / resim / şablon klasörü yeni yıla kopyalanamadı (${err?.code || err?.message}).`;
    }
};
const log = (yapan, islem, firmaId, yeni, eski) => AdminLogSqlRepository.islemLogu({ adminId: yapan?.adminId ?? null, islem, hedefTur: "FIRMA", hedefId: firmaId, eski, yeni: { yapan: yapan?.ad ?? "sistem", ...yeni } }).catch(() => undefined);
/** Yeni yılda kullanıcı belgesi (fiş) var mı (K3: varsa Geri Al yapılmaz). Açılış kayıtları sayılmaz. */
const ACILIS_PK = {
    TODVZ_CARI_HAREKET: "CARI_HAREKET_ID",
    TODVZ_CARI_DEKONT: "CARI_DEKONT_ID",
    TODVZ_HESAP_HAREKETI: "HESAP_HAREKETI_ID",
    TODVZ_STOK_HAREKET: "STOK_HAREKET_ID",
    TODVZ_VEZNE_BAKIYE_DUZELTME: "VEZNE_BAKIYE_DUZELTME_ID",
};
const FIS_TABLOLARI = [
    "TODVZ_FIS", "TODVZ_SARRAF_FISI", "TODVZ_VEZNE_TRANSFERI", "TODVZ_FATURA", "TODVZ_STOK_GIRIS", "TODVZ_STOK_FIRE", "TODVZ_STOK_SAYIM",
    "TODVZ_STOK_TEDARIKCI_IADE", "TODVZ_STOK_PARCALAMA", "TODVZ_TICARI_IADE", "TODVZ_HIZLI_SATIS_FIS", "TODVZ_ADISYON", "TODVZ_BANKA_HAREKET",
    "TODVZ_MUH_FIS", "TODVZ_EBELGE_GIDEN", "TODVZ_VEZNE_PARA_SAYIM",
    // Kullanıcı / dış kaynak hareketleri: veritabanı silinirse kaybolurdu (sanal POS tahsilatı, banka hareketi, mobil emir, online sipariş,
    // POS işlemi, gelen e-Belge, ticari vardiya)
    "TODVZ_EBANKA_VPOS_ISLEM", "TODVZ_EBANKA_HAREKET", "TODVZ_EBANKA_POS_HAREKET", "LKY_MOBIL_EMIR", "TODVZ_ONLINE_SIPARIS", "TODVZ_POS_ISLEM",
    "TODVZ_EBELGE_GELEN", "TODVZ_TICARI_VARDIYA",
];
export async function yeniYilKayitlari(i) {
    const mevcut = new Set((await i.request().query(`SELECT UPPER(name) n FROM sys.tables WHERE schema_id = SCHEMA_ID('dbo')`)).recordset.map((x) => String(x.n)));
    const acilisVar = mevcut.has("LKY_DEVIR_ACILIS");
    const sonuc = [];
    for (const t of [...FIS_TABLOLARI, ...Object.keys(ACILIS_PK)]) {
        if (!mevcut.has(t))
            continue;
        const pk = ACILIS_PK[t];
        const kosul = pk && acilisVar ? ` WHERE NOT EXISTS (SELECT 1 FROM dbo.LKY_DEVIR_ACILIS A WHERE A.TABLO = '${t}' AND A.KAYIT_ID = X.${pk})` : "";
        const n = Number((await i.request().query(`SELECT COUNT(*) n FROM dbo.${kd(t)} X${kosul}`)).recordset[0]?.n) || 0;
        if (n)
            sonuc.push({ tablo: t, adet: n });
    }
    return sonuc;
}
/**
 * Devri Yenile'de eski yıldan getirilen kartlar (K24), bağımlılık sırasıyla: para → vezne → kasa hesabı / banka / POS → kullanıcı (vezneye
 * bağlı) → cari → stok. `kod`: iki yılda aynı kartı tanıyan doğal anahtar; `alt`: kartla birlikte gelen alt tanımlar (tablo, bağ kolonu).
 */
const YENILE_KARTLARI = [
    { t: "TODVZ_PARA", pk: "PARA_ID", ad: "para", kod: (a) => `RTRIM(${a}.KOD)`, alt: [["TODVZ_KUR", "PARA_ID"], ["TODVZ_KUR_KOMISYON", "PARA_ID"]] },
    { t: "TODVZ_VEZNE", pk: "VEZNE_ID", ad: "vezne", kod: (a) => `RTRIM(${a}.KOD)`, alt: [] },
    { t: "TODVZ_HESAP", pk: "HESAP_ID", ad: "kasa hesabı", kod: (a) => `RTRIM(${a}.KOD)`, alt: [] },
    {
        t: "TODVZ_BANKA",
        pk: "BANKA_ID",
        ad: "banka",
        kod: (a) => `RTRIM(ISNULL(${a}.IBAN,'')) + '|' + RTRIM(ISNULL(${a}.HESAP_NO,'')) + '|' + CAST(ISNULL(${a}.BANKA_ADI_ID,0) AS varchar(12)) + '|' + RTRIM(ISNULL(${a}.SUBE_ADI,''))`,
        alt: [],
    },
    { t: "TODVZ_POS_CIHAZI", pk: "POS_CIHAZI_ID", ad: "POS", kod: (a) => `RTRIM(${a}.KOD)`, alt: [] },
    {
        t: "TODVZ_KULLANICI",
        pk: "KULLANICI_ID",
        ad: "kullanıcı",
        kod: (a) => `UPPER(RTRIM(${a}.AD))`,
        alt: [["TODVZ_KULLANICI_GORUNUM", "KULLANICI_ID"], ["TODVZ_STOK_YETKI", "KULLANICI_ID"], ["TODVZ_HIZLI_SATIS_YETKI", "KULLANICI_ID"], ["TODVZ_GIRIS_SIRASI", "KULLANICI_ID"], ["TODVZ_KULLANICI_CARI", "KULLANICI_ID"]],
    },
    { t: "TODVZ_CARI_KART", pk: "CARI_KART_ID", ad: "cari", kod: (a) => `RTRIM(${a}.KOD)`, alt: [] },
    { t: "TODVZ_STOK_KART", pk: "STOK_KART_ID", ad: "stok", kod: (a) => `RTRIM(${a}.KOD)`, alt: [] },
];
export class DevirService {
    /** Firmanın eski yılı: veritabanı adındaki yıl (takvime yakınsa, gecerliAdYili); yoksa takvim (ocak–haziran: geçen yıl) */
    static eskiYil(firma) {
        const { yil, ay } = trYil();
        return gecerliAdYili(firma.dbName, yil) ?? (ay <= 6 ? yil - 1 : yil);
    }
    /**
     * Eş alanlar (R + A, K8): aynı müşteri numarası, adında aynı yıl (eski programın sabit adları R2016 + A2016 dahil), bulut. Birden çok
     * aday varsa Fiş Aktarma eşi (DIGER_VERITABANI_ADI). Adında yıl olmayan veritabanı tek devredilir.
     */
    static async grup(firma, eskiYil) {
        const ham = adinYili(firma.dbName);
        if (!firma.musteriNo || ham === null)
            return { firmalar: [firma], uyari: null };
        const no = firma.musteriNo.toUpperCase();
        const adaylar = (await FirmaService.listele()).filter((f) => f.firmaId !== firma.firmaId &&
            (f.musteriNo || "").toUpperCase() === no &&
            f.baglantiModu === "cloud" &&
            f.durum !== "SILINDI" &&
            f.durum !== "SILINECEK" &&
            adinYili(f.dbName) === ham);
        if (!adaylar.length)
            return { firmalar: [firma], uyari: null };
        // Eş yalnız Fiş Aktarma bağıyla (DIGER_VERITABANI_ADI, iki yönden) belirlenir: aynı müşteri numarasındaki bağımsız iki veritabanı birlikte
        // devredilmez ve birbirine Fiş Aktarma eşi yazılmaz
        const digerOku = (db) => klonIle(db, async (pool) => {
            const r = await pool.request().query(`IF COL_LENGTH('dbo.TODVZ_TANIM','DIGER_VERITABANI_ADI') IS NULL SELECT CAST(NULL AS varchar(10)) d ELSE SELECT TOP 1 DIGER_VERITABANI_ADI d FROM dbo.TODVZ_TANIM`);
            return alanKodu(String(r.recordset[0]?.d ?? "").trim()).toUpperCase();
        }).catch(() => "");
        const diger = await digerOku(firma.dbName);
        let es = adaylar.find((f) => diger && alanKodu(f.dbName).toUpperCase() === diger) ?? null;
        if (!es) {
            const kendi = alanKodu(firma.dbName).toUpperCase();
            for (const f of adaylar)
                if ((await digerOku(f.dbName)) === kendi) {
                    es = f;
                    break;
                }
        }
        return es
            ? { firmalar: [firma, es], uyari: null }
            : { firmalar: [firma], uyari: `Aynı müşteri numarasında ${ham === eskiYil ? `${eskiYil} yılına ait` : `adında ${ham} geçen`} başka veritabanı var (${adaylar.map((f) => alanKodu(f.dbName)).join(", ")}) ama Fiş Aktarma eşi değil; yalnız bu veritabanı devredilir.` };
    }
    static async devredilemezNedeni(firma) {
        if (!adminYapilandirildiMi() || !(await DevirSqlRepository.tabloVarMi()))
            return "Devir kayıt tablosu kurulu değil (merkez göçü 006_devir uygulanmalı).";
        if (firma.baglantiModu !== "cloud")
            return "Yıl sonu devri yalnız sunucumuzdaki (bulut) firmalarda yapılır.";
        if (firma.durum === "SILINDI" || firma.durum === "SILINECEK")
            return "Firma silinmiş ya da silinecek.";
        if (!klonYapilandirildiMi())
            return "Bu sunucuda veritabanı işlemleri kapalı (klonlama hesabı tanımlı değil).";
        if (calisanFirmalar.has(firma.firmaId))
            return "Bu firmada şu anda bir devir işi çalışıyor.";
        if (sifirlamaSuruyorMu(firma.firmaId))
            return "Firma şu anda sıfırlanıyor.";
        if (aktarimCalisiyorMu(firma.firmaId))
            return "Firmada çalışan bir veri aktarımı var; bitmesini bekleyin.";
        const g = await DevirSqlRepository.kaynaktanGecerli(firma.firmaId);
        if (g)
            return g.durum === "CALISIYOR" ? "Bu firmanın devri sürüyor." : `${g.yeniYil} yılına devredildi (${g.hedefFirmaKodu}). Yeniden devir için önce Devri Geri Al.`;
        try {
            const b = await dbBilgisi(firma.dbName);
            if (!b.var)
                return `${firma.dbName} veritabanı sunucuda bulunamadı.`;
            if (String(b.sahip || "").toLowerCase() !== env.KLON_DB_USER.toLowerCase())
                return "Bu firmanın veritabanı panelden açılmamış; devir panelden yapılamaz.";
        }
        catch (err) {
            return `Veritabanı denetlenemedi: ${hataMetni(err).slice(0, 200)}`;
        }
        return null;
    }
    /** Devir sekmesi: grup (R / A sekmeleri), önerilen adlar, durum, geçmiş */
    static async durum(firmaId) {
        const firma = await FirmaService.getir(firmaId);
        const eskiYil = this.eskiYil(firma);
        const kurulu = adminYapilandirildiMi() && (await DevirSqlRepository.tabloVarMi().catch(() => false));
        const { firmalar, uyari } = await this.grup(firma, eskiYil);
        const grup = [];
        for (const f of firmalar)
            grup.push({
                firmaId: f.firmaId,
                firmaKodu: f.firmaKodu,
                unvan: f.unvan,
                dbName: f.dbName,
                alan: alanKodu(f.dbName),
                yeniDbAdi: yeniAdOnerisi(f.dbName, eskiYil, eskiYil + 1, 64),
                yeniFirmaKodu: yeniAdOnerisi(f.firmaKodu, eskiYil, eskiYil + 1, 20),
                devredilemezNedeni: await this.devredilemezNedeni(f),
            });
        const calisanIs = [...isler.values()].reverse().find((x) => x.firmaIdler.includes(firmaId) && (x.durum === "CALISIYOR" || Date.now() - Date.parse(x.bitis || "") < 10 * 60_000)) || null;
        // Rapor ayrı uçtan (rapor/:devirId) gelir; durumda yalnız özeti
        const ozet = (d) => d && { ...d, rapor: d.rapor ? { farkVar: !!d.rapor.farkVar, olusturma: d.rapor.olusturma ?? null } : null };
        return {
            kurulu,
            eskiYil,
            yeniYil: eskiYil + 1,
            varsayilanKesim: `${eskiYil}-12-31`,
            grup,
            grupUyarisi: uyari,
            devir: kurulu ? ozet(await DevirSqlRepository.kaynaktanGecerli(firmaId)) : null,
            acanDevir: kurulu ? ozet(await DevirSqlRepository.hedeftenGecerli(firmaId)) : null,
            gecmis: kurulu ? (await DevirSqlRepository.gecmis(firmaId)).map((d) => ozet(d)) : [],
            calisanIs: calisanIs && { ...calisanIs, sonuc: calisanIs.sonuc.map((s) => ({ ...s, rapor: null })) },
        };
    }
    /** Seçim ekranı (K9, K20–K22): grubun her firması için kesim bakiyeleri, kart listeleri, açık işler */
    static async kalemler(firmaId, kesim) {
        if (!GUN_KURALI.test(kesim))
            throw ApiError.badRequest("Kesim tarihi YYYY-AA-GG olmalı.");
        const firma = await FirmaService.getir(firmaId);
        const { firmalar } = await this.grup(firma, this.eskiYil(firma));
        const sonuc = [];
        for (const f of firmalar) {
            const mobil = await DevirSqlRepository.mobilCariler(f.firmaId).catch(() => []);
            const kalemler = await klonIle(f.dbName, (pool) => devirKalemleri(pool, kesim, mobil));
            sonuc.push({ firmaId: f.firmaId, firmaKodu: f.firmaKodu, dbName: f.dbName, kalemler });
        }
        return sonuc;
    }
    /**
     * Uygulama üst bandı (yalnız merkezden okunur, firma veritabanına bağlanmaz):
     * - Eski yıl devredildiyse herkese "devredildi" (K2) — geçişten önce: 01.01'de yeni yıla geçilecek; sonra: yeni fişler yeni yılda.
     * - Devir yapılmadıysa 15.12'den itibaren yalnız Sistem Yöneticisine hatırlatma (K28). Aynı müşteri noda daha yeni bir yıl
     *   (elle açılmış) varsa hatırlatılmaz.
     */
    static async bildirim(firmaId, yonetici) {
        const bos = { devredildi: null, hatirlatma: null };
        if (!adminYapilandirildiMi() || !(await DevirSqlRepository.tabloVarMi().catch(() => false)))
            return bos;
        const d = await DevirSqlRepository.kaynaktanGecerli(firmaId);
        if (d && d.durum === "TAMAM") {
            return {
                devredildi: { yeniYil: d.yeniYil, yeniFirmaKodu: d.hedefFirmaKodu, yeniDbAdi: d.hedefDbName, kesim: new Date(d.kesim).toISOString().slice(0, 10), gecisYapildi: !!d.gecisYapildi },
                hatirlatma: null,
            };
        }
        if (d || !yonetici)
            return bos;
        const firma = await FirmaService.getir(firmaId).catch(() => null);
        const takvim = trYil().yil;
        // Adında yıl olmayan ya da eski programın sabit adını taşıyan (R2016_dvz) veritabanına hatırlatma yok
        const yil = firma ? gecerliAdYili(firma.dbName, takvim) : null;
        if (!firma || firma.baglantiModu !== "cloud" || !yil)
            return bos;
        const bugun = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
        if (bugun < `${yil}-12-15`)
            return bos;
        if (firma.musteriNo) {
            const liste = await FirmaSqlRepository.musteriNoIleListele(firma.musteriNo.toUpperCase()).catch(() => []);
            if (liste.some((f) => (gecerliAdYili(f.dbName, takvim) ?? 0) > yil))
                return bos;
        }
        return { devredildi: null, hatirlatma: { eskiYil: yil, yeniYil: yil + 1 } };
    }
    /**
     * Admin firma listesi (K28): firmaId → devir işareti. Devredilmiş / devri süren firmalar ile 15.12'den sonra yeni yılı olmayan
     * bulut firmalar ("devir bekliyor"). Tablo kurulu değilse boş.
     */
    static async listeDurumlari() {
        const sonuc = {};
        if (!adminYapilandirildiMi() || !(await DevirSqlRepository.tabloVarMi().catch(() => false)))
            return sonuc;
        const [gecerli, firmalar] = await Promise.all([DevirSqlRepository.gecerliKaynaklar(), FirmaService.listele()]);
        const bugun = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
        const canli = firmalar.filter((f) => f.durum === "AKTIF" || f.durum === "DONDURULMUS");
        const takvim = trYil().yil;
        // müşteri no → en yeni yıl (yeni yılı açılmış firma tekrar "bekliyor" görünmesin); eski programın sabit adı (R2016_dvz) yıl sayılmaz
        const enYeni = new Map();
        for (const f of canli) {
            const y = gecerliAdYili(f.dbName, takvim);
            const no = (f.musteriNo || "").toUpperCase();
            if (y && no && y > (enYeni.get(no) ?? 0))
                enYeni.set(no, y);
        }
        for (const f of canli) {
            const d = gecerli.get(f.firmaId);
            if (d) {
                sonuc[f.firmaId] = { durum: d.durum === "CALISIYOR" ? "SURUYOR" : "DEVREDILDI", yeniYil: d.yeniYil, hedefFirmaKodu: d.hedefFirmaKodu ?? null, gecisYapildi: !!d.gecisYapildi };
                continue;
            }
            const yil = gecerliAdYili(f.dbName, takvim);
            if (f.baglantiModu !== "cloud" || !yil || bugun < `${yil}-12-15`)
                continue;
            const no = (f.musteriNo || "").toUpperCase();
            if (no && (enYeni.get(no) ?? 0) > yil)
                continue;
            sonuc[f.firmaId] = { durum: "BEKLIYOR", yeniYil: yil + 1, hedefFirmaKodu: null, gecisYapildi: false };
        }
        return sonuc;
    }
    static isDurumu(isId, firmaId) {
        const is = isler.get(isId);
        if (!is || (firmaId !== undefined && !is.firmaIdler.includes(firmaId)))
            throw ApiError.notFound("İş bulunamadı.");
        return is;
    }
    /** Devir kaydı + tam rapor. Firma kendi devrini ya da eş alanın (R / A) devrini görür. */
    static async rapor(devirId, firmaId) {
        const d = await DevirSqlRepository.getir(devirId);
        if (!d)
            throw ApiError.notFound("Devir bulunamadı.");
        if (firmaId === undefined)
            return d;
        const ilgili = (x) => !!x && (x.kaynakFirmaId === firmaId || x.hedefFirmaId === firmaId);
        if (ilgili(d) || (d.esDevirId && ilgili(await DevirSqlRepository.getir(d.esDevirId))))
            return d;
        throw ApiError.notFound("Devir bulunamadı.");
    }
    // -------------------------------------------------------------- devir
    static async baslat(yapan, firmaId, istek) {
        if (!GUN_KURALI.test(istek.kesim || "") || Number.isNaN(Date.parse(istek.kesim)))
            throw ApiError.badRequest("Kesim tarihi YYYY-AA-GG olmalı.");
        const firma = await FirmaService.getir(firmaId);
        // Eski yıl Devir sekmesinin gösterdiğiyle aynı (eskiYil: ad yılı ya da takvim; ocak–haziranda geçen yıl, geç devir). Kesimden çıkarılmaz:
        // adında yıl olmayan firmada temmuzdan sonra seçilen ocak–haziran kesimi bir önceki yılı devrederdi (geçiş anı geçmişte kalırdı)
        const eskiYil = this.eskiYil(firma);
        const kh = kesimHatasi(istek.kesim, eskiYil);
        if (kh)
            throw ApiError.badRequest(`${kh} (veritabanı ${firma.dbName})`);
        const yeniYil = eskiYil + 1;
        const { firmalar } = await this.grup(firma, eskiYil);
        const istenen = new Map((istek.firmalar || []).map((f) => [Number(f.firmaId), f]));
        for (const f of firmalar)
            if (!istenen.has(f.firmaId))
                throw ApiError.badRequest(`${f.firmaKodu} (${alanKodu(f.dbName)}) de seçimde olmalı: eş alanlar birlikte devredilir.`);
        if ([...istenen.keys()].some((id) => !firmalar.some((f) => f.firmaId === id)))
            throw ApiError.badRequest("Seçimde bu firmanın eşi olmayan bir firma var.");
        for (const f of firmalar) {
            const neden = await this.devredilemezNedeni(f);
            if (neden)
                throw ApiError.badRequest(`${f.firmaKodu}: ${neden}`);
        }
        const plan = [];
        for (const f of firmalar) {
            const s = istenen.get(f.firmaId);
            const yeniDb = ((yapan.admin && s.yeniDbAdi?.trim()) || yeniAdOnerisi(f.dbName, eskiYil, yeniYil, 64)).trim();
            const yeniKod = ((yapan.admin && s.yeniFirmaKodu?.trim()) || yeniAdOnerisi(f.firmaKodu, eskiYil, yeniYil, 20)).trim();
            if (!AD_KURALI.test(yeniDb))
                throw ApiError.badRequest(`Yeni veritabanı adı geçersiz: ${yeniDb} (harfle başlar; harf, rakam, alt çizgi; 3–64).`);
            if (!KOD_KURALI.test(yeniKod))
                throw ApiError.badRequest(`Yeni firma kodu geçersiz: ${yeniKod} (harf, rakam, alt çizgi, tire; 2–20).`);
            if (["master", "model", "msdb", "tempdb", "likya_admin", "likya_sablon"].includes(yeniDb.toLowerCase()))
                throw ApiError.badRequest(`${yeniDb} ayrılmış bir ad.`);
            if (yeniDb.toLowerCase() === f.dbName.toLowerCase())
                throw ApiError.badRequest("Yeni yılın veritabanı adı eskisiyle aynı olamaz.");
            const anahtar = firmaDbAnahtari(f.dbServer, yeniDb).anahtar;
            const cakisma = await DevirSqlRepository.firmaCakismasi(yeniKod, anahtar);
            if (cakisma === "KOD")
                throw ApiError.conflict(`${yeniKod} firma kodu başka bir firmada kullanılıyor.`);
            if (cakisma === "DB")
                throw ApiError.conflict(`${yeniDb} veritabanı başka bir firma kaydında tanımlı.`);
            if ((await dbBilgisi(yeniDb)).var)
                throw ApiError.conflict(`${yeniDb} adlı veritabanı sunucuda zaten var.`);
            plan.push({ firma: f, istek: s, yeniDb, yeniKod, anahtar, devirId: 0, yedek: "", dbBizim: false, yeniFirmaId: null, rapor: null });
        }
        const adlar = new Set(plan.map((p) => p.yeniDb.toLowerCase())), kodlar = new Set(plan.map((p) => p.yeniKod.toLowerCase()));
        if (adlar.size !== plan.length || kodlar.size !== plan.length)
            throw ApiError.badRequest("Eş alanların yeni adları / kodları birbirinden farklı olmalı.");
        await devirKlasoru();
        return isBaslat("DEVIR", firmalar.map((f) => f.firmaId), (is) => this.devirCalis(is, yapan, plan, istek, eskiYil, yeniYil));
    }
    static async devirCalis(is, yapan, plan, istek, eskiYil, yeniYil) {
        const gun = istek.kesim;
        const gecis = gecisAni(yeniYil);
        const notlar = [];
        const secimi = (p) => ({
            haric: p.istek.haric || {},
            kayitsizMusteri: p.istek.kayitsizMusteri !== false,
            maliyetYontemi: istek.maliyetYontemi,
            numaratorYontemi: istek.numaratorYontemi,
            ticariMaliyet: istek.ticariMaliyet,
        });
        try {
            // 1) Açık işler: engelleyen varsa hiçbir şey yapılmaz (K15)
            ilerle(is, "ON_KONTROL", 1, "Açık işler denetleniyor");
            for (const p of plan) {
                const engel = (await klonIle(p.firma.dbName, (pool) => acikIsler(pool, gun))).filter((x) => x.engel);
                if (engel.length)
                    throw ApiError.badRequest(`${p.firma.firmaKodu}: ${engel.map((x) => `${x.ad} (${x.adet})`).join(", ")}. ${engel[0].aciklama}`);
            }
            // 2) Merkez devir kayıtları: aynı firmada ikinci devri (başka sunucu / sekme) engeller
            for (const p of plan) {
                const id = await DevirSqlRepository.baslat({
                    kaynakFirmaId: p.firma.firmaId,
                    eskiYil,
                    yeniYil,
                    hedefDbName: p.yeniDb,
                    hedefFirmaKodu: p.yeniKod,
                    kesim: gunUtc(gun),
                    gecisZamani: gecis,
                    secenekler: { ...secimi(p), kesim: gun },
                    yapan: yapan.ad,
                });
                if (!id)
                    throw ApiError.conflict(`${p.firma.firmaKodu}: bu firmanın başka bir devri var.`);
                p.devirId = id;
                sinyalBaslat(id);
            }
            if (plan.length === 2)
                await DevirSqlRepository.esle(plan[0].devirId, plan[1].devirId);
            const klasor = await devirKlasoru();
            fs.mkdirSync(klasor, { recursive: true });
            const pay = 88 / plan.length;
            for (const [sira, p] of plan.entries()) {
                const taban = 4 + sira * pay;
                const es = plan.find((x) => x !== p) || null;
                // 3) Eski yılın yedeği (K15) — yeni yıl bu yedekten açılır
                ilerle(is, "YEDEK", taban, `${p.firma.firmaKodu}: ${eskiYil} yılı yedekleniyor`);
                p.yedek = path.win32.join(klasor, `${p.firma.firmaKodu}_${eskiYil}_${damga()}.bak`);
                await veritabaniniYedekle(p.firma.dbName, p.yedek);
                await DevirSqlRepository.guncelle(p.devirId, { yedekDosyasi: p.yedek });
                // 4) Yeni veritabanı (aynı kimliklerle bütün tanımlar)
                ilerle(is, "GERI_YUKLE", taban + pay * 0.25, `${p.firma.firmaKodu}: ${p.yeniDb} açılıyor`);
                if ((await dbBilgisi(p.yeniDb)).var)
                    throw ApiError.conflict(`${p.yeniDb} adlı veritabanı sunucuda zaten var.`);
                p.dbBizim = true;
                await klonIle("master", (pool) => sablondanGeriYukle(pool, { dbName: p.yeniDb, sablon: p.yedek }));
                await yeniVeritabaninaGir(p.yeniDb);
                // 5) Kesim bakiyeleri, açılışlar, karşılaştırma (tek işlem)
                ilerle(is, "ACILIS", taban + pay * 0.5, `${p.firma.firmaKodu}: açılış kayıtları yazılıyor`);
                const pool = await klonHavuzu(p.yeniDb, { requestTimeoutMs: IS_ZAMAN_ASIMI_MS });
                try {
                    const kapanis = await tumBakiyeler(pool, gun);
                    const secim = secimi(p);
                    const hatalar = secimHatalari(kapanis, secim);
                    if (hatalar.length)
                        throw ApiError.badRequest(`${p.firma.firmaKodu}: ${hatalar.slice(0, 5).join(" ")}`);
                    const maliyetler = await acilisMaliyetleri(pool, gun, istek.maliyetYontemi);
                    const kilitliCariler = await DevirSqlRepository.mobilCariler(p.firma.firmaId).catch(() => []);
                    const tx = new sql.Transaction(pool);
                    await tx.begin();
                    try {
                        const sonuc = await yeniYiliHazirla(tx, kapanis, secim, {
                            eskiYil,
                            yeniYil,
                            gun,
                            kaynakDbAdi: p.firma.dbName,
                            esYeniDbAdi: es?.yeniDb ?? null,
                            esKaynakDbAdi: es?.firma.dbName ?? null,
                            kullaniciId: sira === 0 ? yapan.firmaKullaniciId : null,
                            maliyetler,
                            kilitliCariler,
                        });
                        ilerle(is, "RAPOR", taban + pay * 0.85, `${p.firma.firmaKodu}: açılış eski kapanışla karşılaştırılıyor`);
                        const acilis = await acilisiOku(tx, gun);
                        const fNotlar = [];
                        if (sonuc.siniflandirilmamis.length)
                            fNotlar.push(`Olduğu gibi geçen (sınıflandırılmamış) tablolar: ${sonuc.siniflandirilmamis.join(", ")}`);
                        if (sonuc.kullanildigiIcinKalan.cari || sonuc.kullanildigiIcinKalan.stok)
                            fNotlar.push(`Kullanıldığı için silinmeyen kart: ${sonuc.kullanildigiIcinKalan.cari} cari, ${sonuc.kullanildigiIcinKalan.stok} stok.`);
                        fNotlar.push(...sonuc.tetikUyarilari);
                        const rapor = devirRaporu({ firmaKodu: p.firma.firmaKodu, eskiDb: p.firma.dbName, yeniDb: p.yeniDb, kesim: gun, kapanis, beklenen: sonuc.beklenen, acilis, notlar: fNotlar });
                        rapor.islem = {
                            silinen: sonuc.silinen,
                            numaratorler: sonuc.numaratorler,
                            acilisSayilari: sonuc.acilisSayilari,
                            bosaltilanTablo: sonuc.bosaltilan.length,
                            bosaltilanSatir: sonuc.bosaltilan.reduce((t, x) => t + x.satir, 0),
                            maliyetYontemi: istek.maliyetYontemi,
                            ticariMaliyet: istek.ticariMaliyet,
                            numaratorYontemi: istek.numaratorYontemi,
                        };
                        if (rapor.farkVar)
                            throw new Error(`${p.firma.firmaKodu}: devir raporunda fark çıktı, devir geri alındı. ${farkOzeti(rapor)}`);
                        await tx.commit();
                        p.rapor = rapor;
                    }
                    catch (err) {
                        await tx.rollback().catch(() => undefined);
                        throw err;
                    }
                }
                finally {
                    pool.close().catch(() => undefined);
                }
                const k = belgeKlasorleriniKopyala(p.firma.dbName, p.yeniDb);
                if (k)
                    notlar.push(k);
            }
            // 6) Merkez: yeni yıl firma kayıtları (K7)
            ilerle(is, "MERKEZ", 94, "Yeni yıl firma kayıtları açılıyor");
            for (const p of plan) {
                p.yeniFirmaId = await DevirSqlRepository.yeniYilFirmasiOlustur(p.firma.firmaId, { firmaKodu: p.yeniKod, dbName: p.yeniDb, dbAnahtar: p.anahtar }, p.devirId);
                if (p.rapor)
                    p.rapor.notlar.push(...notlar);
                await DevirSqlRepository.guncelle(p.devirId, { hedefFirmaId: p.yeniFirmaId, durum: "TAMAM", rapor: p.rapor, bitis: true });
            }
            // 7) Geç devir: geçiş anı geçtiyse anahtarlar hemen taşınır (K23)
            if (gecis.getTime() <= Date.now()) {
                ilerle(is, "GECIS", 97, "Pano, mobil ve adresler yeni yıla geçiriliyor");
                for (const p of plan) {
                    const d = await DevirSqlRepository.getir(p.devirId);
                    if (d)
                        await this.gecisYap(d).catch((err) => notlar.push(`Geçiş yapılamadı: ${hataMetni(err)} (zamanlayıcı yeniden dener).`));
                }
            }
            is.sonuc = plan.map((p) => ({ firmaId: p.firma.firmaId, firmaKodu: p.firma.firmaKodu, devirId: p.devirId, yeniFirmaId: p.yeniFirmaId, yeniFirmaKodu: p.yeniKod, yeniDb: p.yeniDb, rapor: p.rapor }));
            for (const p of plan) {
                await log(yapan, "DEVIR_YAPILDI", p.firma.firmaId, {
                    devirId: p.devirId,
                    eskiDb: p.firma.dbName,
                    yeniDb: p.yeniDb,
                    yeniFirmaId: p.yeniFirmaId,
                    yeniFirmaKodu: p.yeniKod,
                    kesim: gun,
                    yedek: p.yedek,
                    sure: Math.round((Date.now() - Date.parse(is.baslangic)) / 1000),
                    islem: p.rapor?.islem,
                });
                logger.info(`[DEVIR] ${p.firma.firmaKodu} (${p.firma.dbName}) → ${p.yeniKod} (${p.yeniDb}) devredildi.`);
            }
        }
        catch (err) {
            // Geri al: merkez kaydı, yeni veritabanı; devir kaydı HATA
            for (const p of plan) {
                if (p.yeniFirmaId)
                    await DevirSqlRepository.yeniYilFirmasiniKaldir(p.yeniFirmaId, "Devir yarıda kaldı", { devirId: p.devirId, durum: "HATA", hata: hataMetni(err) }).catch((e) => logger.error(`[DEVIR] ${p.yeniKod} merkez kaydı silinemedi: ${e?.message}`));
                if (p.dbBizim)
                    await dbSil(p.yeniDb).catch((e) => logger.error(`[DEVIR] ${p.yeniDb} silinemedi: ${e?.message}`));
                if (p.devirId)
                    await DevirSqlRepository.guncelle(p.devirId, { durum: "HATA", hata: hataMetni(err), hedefFirmaId: null, bitis: true }).catch(() => undefined);
                await log(yapan, "DEVIR_YAPILAMADI", p.firma.firmaId, { devirId: p.devirId || null, yeniDb: p.yeniDb, kesim: gun, hata: hataMetni(err) });
            }
            throw err;
        }
        finally {
            for (const p of plan)
                sinyaldekiDevirler.delete(p.devirId);
        }
    }
    // -------------------------------------------------------------- geçiş (K23)
    /** Geçiş anı: pano anahtarları ve mobil erişimler yeni yıla taşınır; önbellekler düşer. Tek sefer (iki süreç yarışırsa biri yapar). */
    static async gecisYap(d) {
        if (!d.hedefFirmaId || d.durum !== "TAMAM")
            return false;
        const t = await DevirSqlRepository.gecisYap(d.devirId, d.kaynakFirmaId, d.hedefFirmaId);
        if (!t)
            return false;
        PanoApiService.tumOnbellegiTemizle();
        aktifYilOnbelleginiTemizle();
        MerkezGirisService.baglantiOnbelleginiTemizle(d.kaynakFirmaId);
        MerkezGirisService.baglantiOnbelleginiTemizle(d.hedefFirmaId);
        await log(null, "DEVIR_GECISI", d.kaynakFirmaId, { devirId: d.devirId, yeniFirmaId: d.hedefFirmaId, panoAnahtari: t.pano, mobilErisim: t.mobil });
        logger.info(`[DEVIR] Geçiş: firma ${d.kaynakFirmaId} → ${d.hedefFirmaId} (${t.pano} pano anahtarı, ${t.mobil} mobil erişim).`);
        return true;
    }
    // -------------------------------------------------------------- Devri Geri Al (K3, K25)
    static async gecerliDevirGrubu(firmaId) {
        const d = (await DevirSqlRepository.kaynaktanGecerli(firmaId)) ?? (await DevirSqlRepository.hedeftenGecerli(firmaId));
        if (!d)
            throw ApiError.badRequest("Bu firmanın geçerli bir devri yok.");
        if (d.durum !== "TAMAM")
            throw ApiError.conflict("Devir henüz bitmedi.");
        const grup = [d];
        if (d.esDevirId) {
            const e = await DevirSqlRepository.getir(d.esDevirId);
            if (e && e.durum === "TAMAM")
                grup.push(e);
        }
        return grup;
    }
    /** Geri Al yapılabilir mi: yeni yılda fiş yoksa (açılışlar hariç) */
    static async geriAlinamazNedeni(firmaId) {
        const grup = await this.gecerliDevirGrubu(firmaId);
        for (const d of grup) {
            if (!d.hedefFirmaId)
                return "Yeni yıl firma kaydı yok.";
            if (grup.some((x) => calisanFirmalar.has(x.kaynakFirmaId) || (x.hedefFirmaId && calisanFirmalar.has(x.hedefFirmaId))))
                return "Bu firmada şu anda bir devir işi çalışıyor.";
            const b = await dbBilgisi(d.hedefDbName);
            if (!b.var)
                continue;
            const kayit = await klonIle(d.hedefDbName, (pool) => yeniYilKayitlari(pool));
            if (kayit.length)
                return `${d.hedefFirmaKodu} (${d.hedefDbName}) yeni yılda kayıt var: ${kayit.map((k) => `${k.tablo.replace(/^TODVZ_/, "")} ${k.adet}`).join(", ")}. Devir geri alınamaz; Devri Yenile kullanın.`;
        }
        return null;
    }
    static async geriAl(yapan, firmaId) {
        const grup = await this.gecerliDevirGrubu(firmaId);
        const neden = await this.geriAlinamazNedeni(firmaId);
        if (neden)
            throw ApiError.badRequest(neden);
        const idler = [...new Set(grup.flatMap((d) => [d.kaynakFirmaId, d.hedefFirmaId]))];
        for (const id of idler)
            if (sifirlamaSuruyorMu(id) || aktarimCalisiyorMu(id))
                throw ApiError.conflict("Firmada sıfırlama / aktarım sürüyor.");
        return isBaslat("GERI_AL", idler, async (is) => {
            const klasor = await devirKlasoru();
            fs.mkdirSync(klasor, { recursive: true });
            // 1) Yeni yıl veritabanları yazmaya kapanır (süren işlemler geri alınır, yeni fiş girilemez), sonra son denetim: denetimle silme
            //    arasında girilen fiş kaybolmaz. Bir tarafta kayıt varsa hepsi açılır, hiçbir şey değişmez. 2) Silmeden önce hepsinin yedeği.
            const kilitli = [];
            const kilitleriAc = async () => {
                for (const db of kilitli.splice(0))
                    await yazmaKilidi(db, false).catch((e) => logger.error(`[DEVIR] Geri al: ${db} yeniden yazmaya açılamadı: ${e?.message}`));
            };
            try {
                for (const d of grup) {
                    if (!(await dbBilgisi(d.hedefDbName)).var)
                        continue;
                    ilerle(is, "KILIT", 3, `${d.hedefFirmaKodu}: yeni yıl yazmaya kapatılıyor`);
                    await yazmaKilidi(d.hedefDbName, true);
                    kilitli.push(d.hedefDbName);
                    const kayit = await klonIle(d.hedefDbName, (pool) => yeniYilKayitlari(pool));
                    if (kayit.length)
                        throw ApiError.badRequest(`${d.hedefFirmaKodu}: yeni yılda kayıt girildi (${kayit.map((k) => `${k.tablo.replace(/^TODVZ_/, "")} ${k.adet}`).join(", ")}); devir geri alınamaz. Hiçbir şey değişmedi.`);
                }
                for (const [sira, d] of grup.entries()) {
                    if (!kilitli.includes(d.hedefDbName))
                        continue;
                    ilerle(is, "YEDEK", 10 + (sira * 40) / grup.length, `${d.hedefFirmaKodu}: yeni yıl yedekleniyor`);
                    const yedek = path.win32.join(klasor, `${d.hedefFirmaKodu}_geri_al_${damga()}.bak`);
                    await veritabaniniYedekle(d.hedefDbName, yedek);
                    await DevirSqlRepository.guncelle(d.devirId, { geriAlmaYedegi: yedek });
                }
            }
            catch (err) {
                await kilitleriAc();
                throw err;
            }
            // 3) Taraf taraf: geçiş geri, merkez kaydı (devir kaydının durumuyla aynı işlemde), veritabanı. Yarıda kalırsa hata metni hangi
            //    tarafın geri alındığını söyler; kalan taraflar yeniden yazmaya açılır.
            const yapilan = [];
            try {
                for (const [sira, d] of grup.entries()) {
                    const taban = 50 + (sira * 50) / grup.length;
                    const hedef = await FirmaService.getir(d.hedefFirmaId).catch(() => null);
                    ilerle(is, "MERKEZ", taban, `${d.hedefFirmaKodu}: yeni yıl kaydı kaldırılıyor`);
                    if (d.gecisYapildi)
                        await DevirSqlRepository.gecisYap(d.devirId, d.kaynakFirmaId, d.hedefFirmaId, true);
                    const kaldirma = await DevirSqlRepository.yeniYilFirmasiniKaldir(d.hedefFirmaId, "Devir geri alındı", { devirId: d.devirId, durum: "GERI_ALINDI" });
                    yapilan.push(d.hedefFirmaKodu);
                    const ki = kilitli.indexOf(d.hedefDbName);
                    if (ki >= 0)
                        kilitli.splice(ki, 1);
                    aktifYilOnbelleginiTemizle();
                    ilerle(is, "SIL", taban + 25 / grup.length, `${d.hedefFirmaKodu}: ${d.hedefDbName} siliniyor`);
                    if (hedef)
                        await onbellekleriTemizle(hedef.dbServer, d.hedefDbName, [d.kaynakFirmaId, d.hedefFirmaId]);
                    let dbSilindi = true;
                    await dbSil(d.hedefDbName).catch((err) => {
                        dbSilindi = false;
                        logger.error(`[DEVIR] Geri al: ${d.hedefDbName} silinemedi: ${err?.message}`);
                    });
                    PanoApiService.tumOnbellegiTemizle();
                    await log(yapan, "DEVIR_GERI_ALINDI", d.kaynakFirmaId, { devirId: d.devirId, yeniDb: d.hedefDbName, yeniFirmaKodu: d.hedefFirmaKodu, kaldirma, dbSilindi });
                }
            }
            catch (err) {
                await kilitleriAc();
                throw new Error(`${hataMetni(err)} ${yapilan.length ? `Geri alınan: ${yapilan.join(", ")}; öteki taraf değişmedi, Geri Al'ı yeniden çalıştırın.` : "Hiçbir şey değişmedi."}`);
            }
        });
    }
    // -------------------------------------------------------------- Devri Yenile (K3, K24)
    /**
     * Eski yılda kesimden önceye sonradan girilen kayıtlar yeni yıla yansır: açılışlar eski yıldan yeniden hesaplanıp yeniden yazılır.
     * Yeni yıldaki fişlere ve yeni yılda değiştirilen tanımlara dokunulmaz; eski yılda sonradan açılan kartlar (yeni yılda yoksa) getirilir.
     * Anlık vezne bakiyesi açılış farkı kadar düzeltilir. Seçim (çıkarılanlar) yeniden verilir.
     */
    static async yenile(yapan, firmaId, istek) {
        const grup = await this.gecerliDevirGrubu(firmaId);
        const kesim = istek.kesim || "";
        const kh = kesimHatasi(kesim, grup[0].eskiYil);
        if (kh)
            throw ApiError.badRequest(kh);
        const istenen = new Map((istek.firmalar || []).map((f) => [Number(f.firmaId), f]));
        for (const d of grup)
            if (!istenen.has(d.kaynakFirmaId))
                throw ApiError.badRequest(`Eş alan (${d.hedefFirmaKodu}) da seçimde olmalı.`);
        const idler = [...new Set(grup.flatMap((d) => [d.kaynakFirmaId, d.hedefFirmaId]))];
        for (const id of idler)
            if (sifirlamaSuruyorMu(id) || aktarimCalisiyorMu(id))
                throw ApiError.conflict("Firmada sıfırlama / aktarım sürüyor.");
        return isBaslat("YENILE", idler, async (is) => {
            const acik = [];
            try {
                for (const [sira, d] of grup.entries()) {
                    const pay = 100 / grup.length;
                    const eski = await FirmaService.getir(d.kaynakFirmaId);
                    const secim = {
                        haric: istenen.get(d.kaynakFirmaId).haric || {},
                        kayitsizMusteri: istenen.get(d.kaynakFirmaId).kayitsizMusteri !== false,
                        maliyetYontemi: istek.maliyetYontemi,
                        numaratorYontemi: istek.numaratorYontemi,
                        ticariMaliyet: istek.ticariMaliyet,
                    };
                    ilerle(is, "KAPANIS", sira * pay + 5, `${eski.firmaKodu}: eski yıl kapanışı hesaplanıyor`);
                    const { kapanis, maliyetler } = await klonIle(eski.dbName, async (pool) => ({
                        kapanis: await tumBakiyeler(pool, kesim),
                        maliyetler: await acilisMaliyetleri(pool, kesim, istek.maliyetYontemi),
                    }));
                    const hatalar = secimHatalari(kapanis, secim);
                    if (hatalar.length)
                        throw ApiError.badRequest(`${eski.firmaKodu}: ${hatalar.slice(0, 5).join(" ")}`);
                    ilerle(is, "ACILIS", sira * pay + pay * 0.4, `${d.hedefFirmaKodu}: açılışlar yeniden yazılıyor`);
                    const pool = await klonHavuzu(d.hedefDbName, { requestTimeoutMs: IS_ZAMAN_ASIMI_MS });
                    const tx = new sql.Transaction(pool);
                    try {
                        await tx.begin();
                    }
                    catch (e) {
                        pool.close().catch(() => undefined);
                        throw e;
                    }
                    const k = { d, eski, secim, pool, tx };
                    acik.push(k);
                    k.rapor = await this.yenileTx(tx, { eski, d, kapanis, secim, maliyetler, kesim, yapan, ilk: sira === 0 });
                    if (k.rapor.farkVar)
                        throw new Error(`${d.hedefFirmaKodu}: devir raporunda fark çıktı, yenileme geri alındı. ${farkOzeti(k.rapor)}`);
                }
                ilerle(is, "KAYIT", 97, "Yenileme kaydediliyor");
                for (const k of acik) {
                    await k.tx.commit();
                    k.kaydedildi = true;
                }
            }
            catch (err) {
                for (const k of acik)
                    if (!k.kaydedildi)
                        await k.tx.rollback().catch(() => undefined);
                for (const k of acik)
                    k.pool.close().catch(() => undefined);
                for (const d of grup)
                    await log(yapan, "DEVIR_YENILENEMEDI", d.kaynakFirmaId, { devirId: d.devirId, kesim, hata: hataMetni(err) });
                // Kayıt anında bağlantı koptuysa bir taraf kaydedilmiş olabilir
                const yenilenen = acik.filter((k) => k.kaydedildi).map((k) => k.d.hedefFirmaKodu);
                throw new Error(`${hataMetni(err)} ${yenilenen.length ? `Yenilenen: ${yenilenen.join(", ")}; öteki taraf yenilenmedi, Devri Yenile'yi yeniden çalıştırın.` : "Hiçbir şey değişmedi."}`);
            }
            for (const k of acik)
                k.pool.close().catch(() => undefined);
            for (const { d, eski, secim, rapor } of acik) {
                // Getirilen kullanıcıların giriş (merkez) kayıtları (K24)
                const kIds = rapor.islem?.getirilenKullanicilar ?? [];
                if (kIds.length && d.hedefFirmaId) {
                    const n = await DevirSqlRepository.kullanicilariGetir(d.kaynakFirmaId, d.hedefFirmaId, kIds).catch((e) => {
                        rapor.notlar.push(`Getirilen kullanıcıların giriş kayıtları açılamadı (${hataMetni(e)}); Kullanıcılar ekranından açın.`);
                        return 0;
                    });
                    if (n)
                        rapor.notlar.push(`${n} kullanıcının giriş kaydı yeni yıla açıldı (aynı şifre).`);
                }
                await DevirSqlRepository.guncelle(d.devirId, { rapor, secenekler: { ...secim, kesim }, sonYenileme: true, kesim: gunUtc(kesim) });
                is.sonuc.push({ firmaId: d.kaynakFirmaId, firmaKodu: eski.firmaKodu, devirId: d.devirId, yeniFirmaId: d.hedefFirmaId, yeniFirmaKodu: d.hedefFirmaKodu, yeniDb: d.hedefDbName, rapor: rapor });
                await log(yapan, "DEVIR_YENILENDI", d.kaynakFirmaId, { devirId: d.devirId, yeniDb: d.hedefDbName, kesim, islem: rapor.islem });
                const h = await FirmaService.getir(d.hedefFirmaId).catch(() => null);
                if (h)
                    await onbellekleriTemizle(h.dbServer, d.hedefDbName, [d.hedefFirmaId]);
            }
        });
    }
    /** Yenilemenin yeni yıl veritabanındaki tek işlemi */
    static async yenileTx(tx, a) {
        const { eski, d, kesim } = a;
        const istek = (s) => tx.request().batch(s);
        const sorgu = async (s) => (await tx.request().query(s)).recordset || [];
        await kayitTablolariniKur(tx);
        const kapatilan = await tetikleyicileriKapat(tx);
        const mevcut = new Set((await sorgu(`SELECT UPPER(name) n FROM sys.tables WHERE schema_id = SCHEMA_ID('dbo')`)).map((x) => String(x.n)));
        const havuz = tx;
        const ESKI = (t) => `${kd(eski.dbName)}.dbo.${kd(t)}`;
        const kolonVar = async (t, k) => Number((await sorgu(`SELECT CASE WHEN COL_LENGTH('dbo.${t}', '${k}') IS NULL THEN 0 ELSE 1 END v`))[0]?.v) === 1;
        const notlar = [];
        // Anlık vezneye yalnız açılış farkı eklenir. Önceki ve yeni kesimin sonuna kadarki vezne, açılışlar (01.01 tarihli, kimliğiyle) dahil
        // iki kez okunur, farkı yalnız açılışlardır. Yeni yıl fişleri (kesimden sonra tarihli) okunmaz: yenileme sürerken kaydedilen fiş farka
        // girip anlık bakiyeye ikinci kez eklenmez (fiş yordamı onu zaten anlık bakiyeye yazdı).
        const pencere = [kesim, new Date(d.kesim).toISOString().slice(0, 10)].sort().pop();
        const vOnce = await vezneKapanis(havuz, pencere, true);
        // 1) Önceki açılışlar silinir
        const sil = async (tablo, pk, cocuk) => {
            if (!mevcut.has(tablo))
                return;
            if (cocuk && mevcut.has(cocuk))
                await istek(`DELETE C FROM dbo.${cocuk} C JOIN dbo.LKY_DEVIR_ACILIS A ON A.TABLO = '${tablo}' AND A.KAYIT_ID = C.${pk};`);
            await istek(`DELETE T FROM dbo.${tablo} T JOIN dbo.LKY_DEVIR_ACILIS A ON A.TABLO = '${tablo}' AND A.KAYIT_ID = T.${pk};`);
        };
        await sil("TODVZ_CARI_HAREKET", "CARI_HAREKET_ID", "TODVZ_CARI_HAREKET_SATIRI");
        await sil("TODVZ_CARI_DEKONT", "CARI_DEKONT_ID", "TODVZ_CARI_DEKONT_SATIRI");
        await sil("TODVZ_HESAP_HAREKETI", "HESAP_HAREKETI_ID");
        await sil("TODVZ_STOK_HAREKET", "STOK_HAREKET_ID");
        await sil("TODVZ_VEZNE_BAKIYE_DUZELTME", "VEZNE_BAKIYE_DUZELTME_ID");
        await istek(`DELETE FROM dbo.LKY_DEVIR_ACILIS;`);
        // 2) Eski yılda devirden sonra açılan kartlar (K24): kimliği devirdeki sınırdan büyük olanlar aynı kimlikle getirilir (yeni yılın
        //    kimlikleri sınır + KIMLIK_ARALIGI'ndan başladığı için iki yılın sonradan açtığı kartlar aynı kimliği almaz). Kodu yeni yılda başka
        //    kartta kullanılıyorsa getirilmez. Sınıra kadar olup yeni yılda bulunmayan kart yeni yılda silinmiştir: geri getirilmez.
        const sinir = new Map(mevcut.has("LKY_DEVIR_SINIR") ? (await sorgu(`SELECT TABLO, SON_ID FROM dbo.LKY_DEVIR_SINIR`)).map((x) => [String(x.TABLO).toUpperCase(), Number(x.SON_ID)]) : []);
        const kolonlar = async (t) => {
            const k = (await sorgu(`SELECT c.name, c.is_identity FROM sys.columns c WHERE c.object_id = OBJECT_ID('dbo.${t}') AND c.is_computed = 0
          AND EXISTS (SELECT 1 FROM ${kd(eski.dbName)}.sys.columns e WHERE e.object_id = OBJECT_ID(${nm(`${eski.dbName}.dbo.${t}`)}) AND e.name = c.name)
        ORDER BY c.column_id`));
            return { liste: k.map((c) => kd(c.name)).join(", "), kimlik: k.some((c) => c.is_identity) };
        };
        const ekle = async (t, adayKosulu) => {
            const { liste, kimlik } = await kolonlar(t);
            if (!liste)
                return 0;
            const r = await sorgu(`${kimlik ? `SET IDENTITY_INSERT dbo.${kd(t)} ON;` : ""}
        INSERT INTO dbo.${kd(t)} (${liste}) SELECT ${liste.split(", ").map((k) => `E.${k}`).join(", ")} FROM ${ESKI(t)} E WHERE ${adayKosulu};
        SELECT @@ROWCOUNT n;
        ${kimlik ? `SET IDENTITY_INSERT dbo.${kd(t)} OFF;` : ""}`);
            return Number(r[0]?.n) || 0;
        };
        const birincilAnahtar = async (t) => (await sorgu(`SELECT c.name FROM sys.index_columns ic JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id
        JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id WHERE i.is_primary_key = 1 AND ic.object_id = OBJECT_ID('dbo.${t}')`)).map((x) => String(x.name));
        /** Getirilen kartların alt tanım kayıtları (kur, yetki, birim...): yeni yılda aynı anahtarla yoksa */
        const altGetir = async (t, kolon, idTablosu) => {
            if (!mevcut.has(t) || !(await kolonVar(t, kolon)))
                return;
            const pk = await birincilAnahtar(t);
            if (!pk.length)
                return;
            await ekle(t, `E.${kd(kolon)} IN (SELECT ID FROM ${idTablosu}) AND NOT EXISTS (SELECT 1 FROM dbo.${kd(t)} Y WHERE ${pk.map((k) => `Y.${kd(k)} = E.${kd(k)}`).join(" AND ")})`);
        };
        const getirilen = {};
        const cakisan = [];
        for (const k of YENILE_KARTLARI) {
            const son = sinir.get(k.t);
            if (son === undefined || !mevcut.has(k.t) || !(await kolonVar(k.t, k.pk)))
                continue;
            const yeni = `E.${k.pk} > ${son} AND NOT EXISTS (SELECT 1 FROM dbo.${kd(k.t)} Y WHERE Y.${k.pk} = E.${k.pk})`;
            const kodVar = `EXISTS (SELECT 1 FROM dbo.${kd(k.t)} Y WHERE ${k.kod("Y")} = ${k.kod("E")})`;
            for (const x of await sorgu(`SELECT E.${k.pk} id, LEFT(${k.kod("E")}, 60) kod FROM ${ESKI(k.t)} E WHERE ${yeni} AND ${kodVar}`))
                cakisan.push(`${k.ad} ${String(x.kod ?? x.id).replace(/\|+$/, "").trim() || x.id}`);
            const idler = (await sorgu(`SELECT E.${k.pk} id FROM ${ESKI(k.t)} E WHERE ${yeni} AND NOT ${kodVar}`)).map((x) => Number(x.id));
            getirilen[k.t] = idler;
            if (!idler.length)
                continue;
            await kimlikTablosu(tx, "#getir", idler);
            await ekle(k.t, `E.${k.pk} IN (SELECT ID FROM #getir)`);
            for (const [alt, kolon] of k.alt)
                await altGetir(alt, kolon, "#getir");
            await istek(`DROP TABLE #getir;`);
        }
        // Getirilen stok kartlarının alt kayıtları (birim önce: barkod birime bağlı olabilir)
        const sonStok = sinir.get("TODVZ_STOK_KART");
        if (getirilen.TODVZ_STOK_KART?.length && sonStok !== undefined) {
            const sira = [...STOK_KART_ALT_TABLOLARI].sort((x, y) => (x === "TODVZ_STOK_BIRIM" ? -1 : y === "TODVZ_STOK_BIRIM" ? 1 : 0));
            for (const t of sira) {
                if (!mevcut.has(t))
                    continue;
                const pk = await birincilAnahtar(t);
                if (!pk.length)
                    continue;
                const yok = `NOT EXISTS (SELECT 1 FROM dbo.${kd(t)} Y WHERE ${pk.map((k) => `Y.${kd(k)} = E.${kd(k)}`).join(" AND ")})`;
                const kart = (await kolonVar(t, "STOK_KART_ID"))
                    ? `E.STOK_KART_ID > ${sonStok} AND EXISTS (SELECT 1 FROM dbo.TODVZ_STOK_KART K WHERE K.STOK_KART_ID = E.STOK_KART_ID)`
                    : (await kolonVar(t, "STOK_BIRIM_ID")) && mevcut.has("TODVZ_STOK_BIRIM")
                        ? `EXISTS (SELECT 1 FROM dbo.TODVZ_STOK_BIRIM B WHERE B.STOK_BIRIM_ID = E.STOK_BIRIM_ID AND B.STOK_KART_ID > ${sonStok})`
                        : null;
                if (kart)
                    await ekle(t, `${kart} AND ${yok}`);
            }
        }
        if (cakisan.length)
            notlar.push(`Kodu yeni yılda başka kartta kullanıldığı için getirilmeyen kart: ${cakisan.slice(0, 20).join(", ")}${cakisan.length > 20 ? ` (+${cakisan.length - 20})` : ""}.`);
        // 3) Barkodlu ürünler: kesimde stokta olup sonradan girilenler getirilir; sınıra kadar olup kesimde artık stokta olmayanlar (eski yılda
        //    kesimden önce satıldı) yeni yılda kullanılmadıysa silinir
        const haricUrun = new Set((a.secim.haric.urun || []).map(String));
        let urunGelen = 0, urunSilinen = 0;
        for (const T of ["ALTIN", "OZEL"]) {
            const t = `TODVZ_${T}_URUN`, pk = `${T}_URUN_ID`;
            const son = sinir.get(t);
            if (!mevcut.has(t) || son === undefined)
                continue;
            await kimlikTablosu(tx, "#kesimUrun", a.kapanis.urun.filter((u) => u.tur === T && !haricUrun.has(`${T}:${u.id}`)).map((u) => u.id));
            urunGelen += await ekle(t, `E.${pk} > ${son} AND NOT EXISTS (SELECT 1 FROM dbo.${t} Y WHERE Y.${pk} = E.${pk}) AND EXISTS (SELECT 1 FROM #kesimUrun K WHERE K.ID = E.${pk})`);
            await istek(`UPDATE U SET SATILDI = 0 FROM dbo.${t} U JOIN #kesimUrun K ON K.ID = U.${pk} WHERE U.${pk} > ${son} AND ISNULL(U.SATILDI,0) = 1;`);
            const fatura = mevcut.has("TODVZ_FATURA_SATIRI") && (await kolonVar("TODVZ_FATURA_SATIRI", pk));
            const r = await sorgu(`DELETE U FROM dbo.${t} U
        WHERE U.${pk} <= ${son} AND ISNULL(U.SATILDI,0) = 0 AND CAST(U.TARIH AS date) <= '${kesim}'
          AND NOT EXISTS (SELECT 1 FROM #kesimUrun K WHERE K.ID = U.${pk})
          ${fatura ? `AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_FATURA_SATIRI S WHERE S.${pk} = U.${pk})` : ""};
        SELECT @@ROWCOUNT n; DROP TABLE #kesimUrun;`);
            urunSilinen += Number(r[0]?.n) || 0;
        }
        // 4) Beklenen açılış: seçilenler; yeni yılda artık bulunmayan kart / vezne / hesap / banka / POS'un bakiyesi devredemez
        const beklenen = beklenenBakiyeler(a.kapanis, a.secim);
        const kimlikler = async (t, pk) => mevcut.has(t) ? new Set((await sorgu(`SELECT ${pk} id FROM dbo.${t}`)).map((x) => Number(x.id))) : null;
        const varsa = (s, id) => !s || s.has(id);
        const [cariV, stokV, hesapV, bankaV, posV, vezneV, paraV] = [
            await kimlikler("TODVZ_CARI_KART", "CARI_KART_ID"), await kimlikler("TODVZ_STOK_KART", "STOK_KART_ID"), await kimlikler("TODVZ_HESAP", "HESAP_ID"),
            await kimlikler("TODVZ_BANKA", "BANKA_ID"), await kimlikler("TODVZ_POS_CIHAZI", "POS_CIHAZI_ID"), await kimlikler("TODVZ_VEZNE", "VEZNE_ID"),
            await kimlikler("TODVZ_PARA", "PARA_ID"),
        ];
        // Bakiyesi devretmesi gereken ama yeni yılda kartı (ya da parası) olmayan kalem: bakiye sessizce düşmez, yenileme durur. Kullanıcı
        // kalemi seçimden çıkarır (bakiyesiyle, K21) ya da yeni yılda kartı / kodu düzeltir.
        const yerlesemeyen = [];
        const denetle = (liste, ad, tamam, etiket) => {
            for (const x of liste)
                if (!tamam(x))
                    yerlesemeyen.push(`${ad} ${etiket(x)}`);
        };
        denetle(beklenen.cari, "cari", (x) => varsa(cariV, x.cariKartId) && varsa(paraV, x.paraId), (x) => `${x.kod} (${x.paraKod})`);
        denetle(beklenen.emanet, "emanet", (x) => varsa(cariV, x.cariKartId) && varsa(paraV, x.paraId), (x) => `${x.kod} (${x.paraKod})`);
        denetle(beklenen.stok, "stok", (x) => varsa(stokV, x.stokKartId), (x) => x.kod);
        denetle(beklenen.hesap, "kasa hesabı", (x) => varsa(hesapV, x.hesapId) && varsa(paraV, x.paraId), (x) => `${x.kod} (${x.paraKod})`);
        denetle(beklenen.banka, "banka", (x) => varsa(bankaV, x.bankaId), (x) => x.hesapNo || x.hesapAdi || String(x.bankaId));
        denetle(beklenen.pos, "POS", (x) => varsa(posV, x.posCihaziId), (x) => x.kod);
        denetle(beklenen.vezne, "vezne", (x) => varsa(vezneV, x.vezneId) && varsa(paraV, x.paraId), (x) => `${x.vezneKod} (${x.paraKod})`);
        if (yerlesemeyen.length)
            throw ApiError.badRequest(`${d.hedefFirmaKodu}: ${yerlesemeyen.length} bakiyenin yeni yılda kartı yok ya da kodu başka kartta (yeni yılda silinmiş / çakışan kart): ` +
                `${yerlesemeyen.slice(0, 10).join(", ")}${yerlesemeyen.length > 10 ? " …" : ""}. Bu kalemleri seçimden çıkarın ya da yeni yılda kartı düzeltin; ` +
                `sonra Devri Yenile'yi tekrar çalıştırın.`);
        // Ürünler yeni yılın kendi kaydıyla (yeni yılda düzenlenmiş olabilir); yeni yılda satışta kullanılan ürün silinmeden kalır
        const yeniUrun = await urunKapanis(havuz, kesim);
        const bekUrun = new Set(beklenen.urun.map((u) => `${u.tur}:${u.id}`));
        const kalanKullanilan = yeniUrun.filter((u) => !bekUrun.has(`${u.tur}:${u.id}`)).length;
        if (kalanKullanilan)
            notlar.push(`Eski yılda kesimden önce satılmış ama yeni yılda da kullanılmış ${kalanKullanilan} ürün yeni yılda kaldı.`);
        beklenen.urun = yeniUrun;
        // 5) Açılışlar (banka / POS devri, cari, emanet, kasa hesabı, ticari stok, açılış maliyeti) ve vezne "fark yaz"
        const v = await acilisVarsayilanlari(tx, a.ilk ? a.yapan.firmaKullaniciId : null);
        const acilisSayilari = await acilislariYaz(tx, beklenen, {
            gun: kesim,
            eskiYil: d.eskiYil,
            kullaniciId: v.kullaniciId,
            vezneId: v.vezneId,
            maliyetler: a.maliyetler,
            maliyetYontemi: a.secim.maliyetYontemi,
            ticariMaliyet: a.secim.ticariMaliyet,
            mevcut,
        });
        // 6) Anlık vezne bakiyesi açılış farkı kadar (yeni yıl fişlerinin etkisi korunur)
        const vSonra = await vezneKapanis(havuz, pencere, true);
        if (mevcut.has("TODVZ_VEZNE_BAKIYE")) {
            const o = new Map(vOnce.map((x) => [`${x.vezneId}:${x.paraId}`, x.miktar]));
            const s = new Map(vSonra.map((x) => [`${x.vezneId}:${x.paraId}`, x.miktar]));
            for (const k of new Set([...o.keys(), ...s.keys()])) {
                const fark = (s.get(k) || 0) - (o.get(k) || 0);
                if (Math.abs(fark) < 0.0000005)
                    continue;
                const [vz, pr] = k.split(":").map(Number);
                await tx.request().input("v", sql.Int, vz).input("p", sql.Int, pr).input("m", sql.Float, fark).query(`
          UPDATE dbo.TODVZ_VEZNE_BAKIYE SET MIKTAR = MIKTAR + @m WHERE VEZNE_ID = @v AND PARA_ID = @p;
          IF @@ROWCOUNT = 0 INSERT INTO dbo.TODVZ_VEZNE_BAKIYE (VEZNE_ID, PARA_ID, MIKTAR) VALUES (@v, @p, @m);`);
            }
        }
        await tx.request()
            .input("k", sql.NVarChar(128), eski.dbName)
            .input("e", sql.Int, d.eskiYil)
            .input("y", sql.Int, d.yeniYil)
            .input("t", sql.Date, kesim)
            .input("s", sql.NVarChar(sql.MAX), JSON.stringify(a.secim))
            .query(`INSERT INTO dbo.LKY_DEVIR (KAYNAK_DB, ESKI_YIL, YENI_YIL, KESIM, SECENEKLER, ISLEM) VALUES (@k, @e, @y, @t, @s, 'YENILE')`);
        await tetikleyicileriAc(tx, kapatilan);
        // 7) Karşılaştırma (K27)
        const acilis = await acilisiOku(tx, kesim);
        const rapor = devirRaporu({ firmaKodu: d.hedefFirmaKodu, eskiDb: eski.dbName, yeniDb: d.hedefDbName, kesim, kapanis: a.kapanis, beklenen, acilis, notlar });
        rapor.islem = {
            yenileme: true,
            getirilenKart: Object.fromEntries([...YENILE_KARTLARI.map((k) => [k.ad, getirilen[k.t]?.length ?? 0]), ["ürün", urunGelen]].filter(([, n]) => n)),
            getirilenKullanicilar: getirilen.TODVZ_KULLANICI ?? [],
            silinenUrun: urunSilinen,
            acilisSayilari,
        };
        return rapor;
    }
    // -------------------------------------------------------------- bakım
    /**
     * Yarıda kalan devirler (işi yürüten süreç kapandı): yeni veritabanı ve merkez kaydı silinir, kayıt HATA olur. Canlılık işareti
     * (SON_SINYAL) eskimiş kayıtlar; başka bir sunucunun yürüttüğü devir işaretini yazdığı için silinmez.
     */
    static async yarimKalanlariTemizle() {
        let n = 0;
        // Canlılık işareti 10 dakikadır yazılmayan CALISIYOR kayıtlar (işi yürüten süreç kapanmış; hangi sunucu olursa olsun)
        for (const d of await DevirSqlRepository.yarimKalanlar(10)) {
            if (calisanFirmalar.has(d.kaynakFirmaId) || sinyaldekiDevirler.has(d.devirId))
                continue;
            try {
                // Sıra: merkez kaydı, veritabanı, en son HATA — veritabanı silinemezse kayıt CALISIYOR kalır, sonraki tur yeniden dener
                if (d.hedefFirmaId)
                    await DevirSqlRepository.yeniYilFirmasiniKaldir(d.hedefFirmaId, "Devir yarıda kaldı");
                const b = await dbBilgisi(d.hedefDbName).catch(() => ({ var: false, sahip: null }));
                const baskaFirmada = (await FirmaService.listele()).some((f) => f.dbName.toLowerCase() === d.hedefDbName.toLowerCase() && f.durum !== "SILINDI");
                if (b.var && !baskaFirmada && String(b.sahip || "").toLowerCase() === env.KLON_DB_USER.toLowerCase())
                    await dbSil(d.hedefDbName);
                await DevirSqlRepository.guncelle(d.devirId, { durum: "HATA", hata: "Sunucu işin ortasında yeniden başladı; devir geri alındı.", hedefFirmaId: null, bitis: true });
                await log(null, "DEVIR_YAPILAMADI", d.kaynakFirmaId, { devirId: d.devirId, yeniDb: d.hedefDbName, hata: "yarıda kaldı (temizlendi)" });
                n++;
            }
            catch (err) {
                logger.error(`[DEVIR] Yarım kalan devir ${d.devirId} temizlenemedi: ${err?.message}`);
            }
        }
        return n;
    }
    /** Geçiş anı gelen devirler (K23) */
    static async gecisleriYap() {
        let n = 0;
        for (const d of await DevirSqlRepository.gecisiGelenler()) {
            try {
                if (await this.gecisYap(d))
                    n++;
            }
            catch (err) {
                logger.error(`[DEVIR] Geçiş yapılamadı (devir ${d.devirId}): ${err?.message}`);
            }
        }
        return n;
    }
}
// ------------------------------------------------------------------ zamanlayıcı
let zamanlayici = null;
let turSuruyor = false;
/** Dakikada bir: geçiş anı gelen devirler; beş dakikada bir yarım kalan devirler. Yalnız klon + merkez tanımlıyken. */
export const devirZamanlayicisiniBaslat = () => {
    if (zamanlayici || !klonYapilandirildiMi() || !adminYapilandirildiMi())
        return;
    let sonTemizlik = 0;
    const tur = async () => {
        if (turSuruyor)
            return;
        turSuruyor = true;
        try {
            if (!(await DevirSqlRepository.tabloVarMi()))
                return;
            await DevirService.gecisleriYap();
            if (Date.now() - sonTemizlik > 5 * 60_000) {
                sonTemizlik = Date.now();
                const n = await DevirService.yarimKalanlariTemizle();
                if (n)
                    logger.warn(`[DEVIR] Yarım kalan ${n} devir temizlendi.`);
            }
        }
        catch (err) {
            logger.error(`[DEVIR] Zamanlayıcı turu: ${err?.message}`);
        }
        finally {
            turSuruyor = false;
        }
    };
    zamanlayici = setInterval(() => void tur(), 60_000);
    zamanlayici.unref();
    setTimeout(() => void tur(), 30_000).unref();
    logger.info("[DEVIR] Geçiş zamanlayıcısı açık.");
};
export { BOSALTILACAK_TABLOLAR };
