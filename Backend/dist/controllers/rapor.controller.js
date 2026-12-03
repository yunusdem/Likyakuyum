import { z } from "zod";
import { RaporService } from "../services/rapor/rapor.service.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { kopyaKaydet, zamanDamgasi } from "../services/firmaKlasoru.js";
import { oturumModulleri } from "../middlewares/modul.middleware.js";
import { kullaniciYetkisi } from "../services/yetki/kullaniciYetkisi.js";
import { fisVeznesi } from "../services/yetki/fisVeznesi.js";
const tarih = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG olmalı").optional();
const saat = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Saat SS:DD olmalı").transform(s => (s.length === 5 ? s + ":00" : s)).optional();
const idOpt = z.preprocess(v => (v === "" || v === undefined || v === null ? undefined : v), z.coerce.number().int().positive().optional());
const idListe = z.preprocess(v => (v === "" || v === undefined ? undefined : String(v).split(",").map(x => Number(x.trim())).filter(n => Number.isInteger(n) && n > 0)), z.array(z.number().int().positive()).max(200).optional());
const sayiOpt = (min, max) => z.preprocess(v => (v === "" || v === undefined || v === null ? undefined : String(v).replace(",", ".")), z.coerce.number().min(min).max(max).optional());
const secimMetni = z.string().trim().regex(/^[A-Za-z0-9_]{0,20}$/, "Seçim değeri geçersiz").optional();
const parametreSema = z.object({
    tarih, baslangic: tarih, bitis: tarih, baslangicSaat: saat, bitisSaat: saat,
    vezneId: idOpt, paraId: idOpt, cariKartId: idOpt, hedefParaId: idOpt,
    fisTipi: z.preprocess(v => (v === "" || v === undefined ? undefined : v), z.coerce.number().int().min(0).max(1).optional()),
    kurTuru: z.preprocess(v => (v === "" || v === undefined ? undefined : v), z.coerce.number().int().optional()),
    kurTarihi: tarih, kurAlani: z.enum(["alis", "satis", "ikisi"]).optional(),
    arama: z.string().trim().max(100).optional(), kmt: z.string().trim().max(10).optional(),
    hareketTipleri: z.preprocess(v => (v === "" || v === undefined ? undefined : String(v).split(",").map(x => Number(x.trim())).filter(n => Number.isInteger(n) && n >= 0 && n <= 5)), z.array(z.number().int().min(0).max(5)).max(6).optional()),
    hareketTipi: z.preprocess(v => (v === "" || v === undefined ? undefined : v), z.coerce.number().int().min(0).max(5).optional()),
    // Aralık ve çoklu seçim
    cariBaslangic: z.string().trim().max(50).optional(), cariBitis: z.string().trim().max(50).optional(),
    vezneBaslangic: z.string().trim().max(50).optional(), vezneBitis: z.string().trim().max(50).optional(),
    cariIdler: idListe, vezneIdler: idListe, cariSonId: idOpt, vezneSonId: idOpt, paraSonId: idOpt,
    // 2. dalga (docs/raporlar-faz2.md)
    hesapIdler: idListe, istatistikIdler: idListe, meslekIdler: idListe, sektorIdler: idListe, kullaniciIdler: idListe, bankaIdler: idListe,
    siralama: secimMetni, durum: secimMetni, birlestir: secimMetni,
    kasaTipi: z.preprocess(v => (v === "" || v === undefined ? undefined : v), z.coerce.number().int().min(0).max(1).optional()),
    esik: sayiOpt(0, 1e12), sapma: sayiOpt(0, 1000), adet: sayiOpt(1, 1000), yasKucuk: sayiOpt(0, 150), yasBuyuk: sayiOpt(0, 150),
    vadeBaslangic: tarih, vadeBitis: tarih,
    // Barkodlu altın raporları: ürün kartındaki değerler (parametreli sorguda kullanılır)
    urunAyar: z.string().trim().max(50).optional(), urunGrup: z.string().trim().max(50).optional(),
    urunUretici: z.string().trim().max(150).optional(), urunBanko: z.string().trim().max(50).optional(),
    paraIdler: z.preprocess(v => (v === "" || v === undefined ? undefined : String(v).split(",").map(x => Number(x.trim())).filter(n => Number.isInteger(n) && n > 0)), z.array(z.number().int().positive()).max(50).optional()),
});
const kodSema = z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{1,20}$/);
const aramaKayitSema = z.object({
    parametreler: z.record(z.string(), z.union([z.string().max(500), z.number(), z.null()])).refine(o => Object.keys(o).length <= 40, "Çok fazla parametre."),
    ozet: z.string().trim().max(400).optional(),
});
export class RaporController {
    static getDbContext(req) {
        return {
            dbServer: req.user?.dbServer || req.query.dbServer || req.body?.dbServer,
            dbName: req.user?.dbName || req.query.dbName || req.body?.dbName,
        };
    }
    static kullanici(req) { return req.user?.username || "rapor"; }
    /** Sorgu parametreleri + oturumun açık modül listesi (sektörlü raporlar bölümleri lisansa göre süzer; kullanıcıdan gelmez) */
    static async parametreler(req) {
        const p = RaporController.parametreleriDogrula(req);
        // Ek parametreler: raporun tanımında olup sabit şemada bulunmayanlar `ek` altında metin olarak taşınır (docs/RAPOR_ESITLEME_UYGULAMA.md 1.1)
        const ek = {};
        for (const ad of RaporService.ekParametreAdlari(RaporController.kod(req))) {
            if (ad in p || ad in parametreSema.shape)
                continue;
            const v = req.query[ad];
            if (typeof v === "string" && v.trim() !== "")
                ek[ad] = v.trim().slice(0, 100);
        }
        const kod = RaporController.kod(req);
        const result = { ...p, ek, acikModuller: await oturumModulleri(req) };
        // Kullanıcının kendi kayıtları / vezne yetkisi:
        // Yönetici (sistem yöneticisi ya da Firma Yöneticisi, Y3) olmayan kullanıcılar vezne menüsünün vezne raporlarında yalnız kendi veznesini görebilir.
        // VEZANL1 (anlık bakiye) de vezne raporudur; FIRVAR1 / FIRSON1 / KASDEF1 firma geneli raporlardır, kilitlenmez.
        // Rapor kaynaklarının hiç okumadığı kendiKayitlari / userId / userVezneId bayrakları kaldırıldı. (ortak alan denetimi 19.11.2026, #44)
        const yetkiler = await kullaniciYetkisi(req);
        if ((!yetkiler.yonetici || yetkiler.kendiKayitlari) && ["VEZHAR1", "VEZHAS1", "VEZALT1", "VEZBAK1", "VEZANL1"].includes(kod)) {
            const u = req.user;
            const userId = u?.userId || u?.id || 1;
            const userVezneId = await fisVeznesi(userId, RaporController.getDbContext(req));
            result.vezneId = userVezneId ? Number(userVezneId) : -999999;
            delete result.vezneBaslangic;
            delete result.vezneBitis;
            delete result.vezneIdler;
            delete result.vezneSonId;
        }
        // Cari sınırlaması (göç 031) cari raporlarında da uygulanır; yönetici muaf (ortak alan denetimi 19.11.2026, #16)
        if (!yetkiler.yonetici && (yetkiler.cariSinirlamaTipi === 1 || yetkiler.cariSinirlamaTipi === 2)) {
            result.cariSinir = { tip: yetkiler.cariSinirlamaTipi, idler: yetkiler.atananCariIdler || [] };
        }
        return result;
    }
    static parametreleriDogrula(req) {
        const p = parametreSema.safeParse(req.query);
        if (!p.success)
            throw ApiError.badRequest(p.error.issues[0]?.message || "Rapor parametreleri geçersiz.", p.error.format());
        if (p.data.baslangic && p.data.bitis && p.data.baslangic > p.data.bitis)
            throw ApiError.badRequest("Başlangıç tarihi bitişten sonra olamaz.");
        if (p.data.vadeBaslangic && p.data.vadeBitis && p.data.vadeBaslangic > p.data.vadeBitis)
            throw ApiError.badRequest("Vade başlangıcı bitişten sonra olamaz.");
        if (p.data.cariBaslangic && p.data.cariBitis && p.data.cariBaslangic > p.data.cariBitis)
            throw ApiError.badRequest("Başlangıç cari kodu bitişten büyük olamaz.");
        if (p.data.vezneBaslangic && p.data.vezneBitis && p.data.vezneBaslangic > p.data.vezneBitis)
            throw ApiError.badRequest("Başlangıç vezne kodu bitişten büyük olamaz.");
        return p.data;
    }
    static kod(req) {
        const k = kodSema.safeParse(req.params.kod);
        if (!k.success)
            throw ApiError.badRequest("Rapor kodu geçersiz.");
        return k.data;
    }
    /** GET /api/v1/rapor/sablonlar */
    static sablonlar = asyncHandler(async (req, res) => ApiResponse.ok(res, "Raporlar listelendi.", await RaporService.sablonlar(RaporController.getDbContext(req))));
    /** GET /api/v1/rapor/:kod/tanim — parametre şeması + kolonlar (ekran filtre şeridi ve grid için) */
    static tanim = asyncHandler(async (req, res) => ApiResponse.ok(res, "Rapor tanımı.", await RaporService.tanimSecenekli(RaporController.kod(req), RaporController.getDbContext(req), await oturumModulleri(req))));
    /** GET /api/v1/rapor/:kod/veri?... — ekran grid'i */
    static veri = asyncHandler(async (req, res) => {
        const v = await RaporService.veri(RaporController.kod(req), await RaporController.parametreler(req), RaporController.getDbContext(req));
        return ApiResponse.ok(res, v.sinirAsildi ? `Rapor ${v.toplamKayit} satır üretiyor; üst sınır aşıldı. Tarih aralığını daraltın.` : "Rapor verisi.", { satirlar: v.satirlar, filtreOzeti: v.filtreOzeti, ekDipnot: v.ekDipnot, sinirAsildi: !!v.sinirAsildi, toplamKayit: v.toplamKayit, tanim: v.tanim, ozetSatirlar: v.ozetSatirlar || [],
            gruplar: v.gruplar, grupAltSatirlar: v.grupAltSatirlar, ekTablolar: v.ekTablolar || [] });
    });
    /** GET /api/v1/rapor/secim/:kaynak — dürbün listeleri (hesap | istatistik | meslek | sektor | kullanici | banka) */
    static secim = asyncHandler(async (req, res) => {
        const k = z.enum(["hesap", "istatistik", "meslek", "sektor", "kullanici", "banka"]).safeParse(req.params.kaynak);
        if (!k.success)
            throw ApiError.badRequest("Seçim listesi geçersiz.");
        return ApiResponse.ok(res, "Seçim listesi.", await RaporService.secimListesi(k.data, RaporController.getDbContext(req)));
    });
    /** GET /api/v1/rapor/:kod/pdf?...[&indir=1] */
    static pdf = asyncHandler(async (req, res) => {
        const { pdf, tanim } = await RaporService.pdf(RaporController.kod(req), await RaporController.parametreler(req), RaporController.kullanici(req), RaporController.getDbContext(req));
        const indir = ["1", "true"].includes(String(req.query.indir || ""));
        // İndirilen çıktının kopyası firma klasörüne (docs/FIRMA_OZEL_AYARLAR_YOL_HARITASI.md, K8); önizleme kaydedilmez
        if (indir)
            void kopyaKaydet(RaporController.getDbContext(req), "Raporlar", `${tanim.kod}_${zamanDamgasi()}.pdf`, pdf);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `${indir ? "attachment" : "inline"}; filename="${tanim.kod}.pdf"`);
        res.setHeader("Content-Length", String(pdf.length));
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).end(pdf);
    });
    /** GET /api/v1/rapor/:kod/aramalar — kullanıcının bu rapordaki kayıtlı aramaları (son 10) */
    static aramalar = asyncHandler(async (req, res) => ApiResponse.ok(res, "Kayıtlı aramalar.", await RaporService.aramalar(RaporController.kullanici(req), RaporController.kod(req), RaporController.getDbContext(req))));
    /** POST /api/v1/rapor/:kod/aramalar { parametreler, ozet? } — aynı parametreler varsa zamanı yenilenir */
    static aramaKaydet = asyncHandler(async (req, res) => {
        const p = aramaKayitSema.safeParse(req.body || {});
        if (!p.success)
            throw ApiError.badRequest("Arama kaydı geçersiz.", p.error.format());
        const kayit = await RaporService.aramaKaydet(RaporController.kullanici(req), RaporController.kod(req), p.data.parametreler, p.data.ozet || "", RaporController.getDbContext(req));
        return ApiResponse.ok(res, "Arama kaydedildi.", kayit);
    });
    /** DELETE /api/v1/rapor/:kod/aramalar[/:id] — id yoksa kullanıcının bu rapordaki tüm aramaları */
    static aramaSil = asyncHandler(async (req, res) => {
        const id = req.params.id === undefined ? undefined : Number(req.params.id);
        if (id !== undefined && (!Number.isInteger(id) || id <= 0))
            throw ApiError.badRequest("Arama kimliği geçersiz.");
        const adet = await RaporService.aramaSil(RaporController.kullanici(req), RaporController.kod(req), id, RaporController.getDbContext(req));
        return ApiResponse.ok(res, adet ? "Arama silindi." : "Silinecek arama bulunamadı.", { adet });
    });
    /** GET /api/v1/rapor/:kod/excel?... */
    static excel = asyncHandler(async (req, res) => {
        const { xlsx, tanim } = await RaporService.excel(RaporController.kod(req), await RaporController.parametreler(req), RaporController.kullanici(req), RaporController.getDbContext(req));
        void kopyaKaydet(RaporController.getDbContext(req), "Raporlar", `${tanim.kod}_${zamanDamgasi()}.xlsx`, xlsx);
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="${tanim.kod}.xlsx"`);
        res.setHeader("Content-Length", String(xlsx.length));
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).end(xlsx);
    });
}
