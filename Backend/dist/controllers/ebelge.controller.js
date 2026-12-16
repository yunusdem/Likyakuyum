import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { EbelgeService } from "../services/ebelge.service.js";
import { EbelgeKaynakService } from "../services/ebelgeKaynak.service.js";
import { EbelgeKuyrukService } from "../services/ebelgeKuyruk.service.js";
import { kopyaKaydet } from "../services/firmaKlasoru.js";
import { kendiKayitSuzgeci } from "../services/yetki/fisYetkileri.js";
import { EbelgeKaynakRepository } from "../models/ebelgeKaynak.repository.js";
import { kaynakSiraDenetle, kaynakSiraIsaretle } from "../services/ebelgeKaynakSira.js";
import { EbelgeKodRepository } from "../models/ebelgeKod.repository.js";
import { EbelgeTaslakRepository } from "../models/ebelgeTaslak.repository.js";
import { EbelgeNaceRepository } from "../models/ebelgeNace.repository.js";
import { EbelgeSeriRepository } from "../models/ebelgeSeri.repository.js";
import { SERI_BELGE_TURLERI, ebelgeNumaratorleri } from "../models/ebelgeNumarator.js";
import { ebelgeNaceKaydetSchema, ebelgeSeriKaydetSchema } from "../schemas/ebelge.schema.js";
import { EbelgeKnskRepository, KNSK_UYARI_GUN } from "../models/ebelgeKnsk.repository.js";
import { ebelgeKnskVknSchema, ebelgeKnskListeSchema, ebelgeKnskOnaySchema } from "../schemas/ebelge.schema.js";
import { ebelgeYerelTaslakListeSchema, ebelgeYerelTaslakKaydetSchema } from "../schemas/ebelge.schema.js";
import { ebelgeKodListeSchema, ebelgeKodEkleSchema } from "../schemas/ebelge.schema.js";
import { ebelgeKaynakKimlikSchema, ebelgeKaynakGonderSchema, ebelgeKaynakListeSchema, ebelgeMustahsilSchema } from "../schemas/ebelge.schema.js";
import { ebelgeKaynakTopluGonderSchema } from "../schemas/ebelge.schema.js";
import { EbelgeTopluGonderimService } from "../services/ebelgeTopluGonderim.service.js";
import { ebelgeAyarSchema, ebelgeDogrulaSchema, ebelgeTaslakSchema, ebelgeTarihSchema, ebelgeArsivSenkronizeSchema, ebelgeArsivListeSchema, ebelgeArsivStatuSchema, ebelgeGiderPusulasiSchema, giderHataMetni, ebelgeIrsaliyeSchema, } from "../schemas/ebelge.schema.js";
import { EbelgeSqlRepository } from "../models/ebelgeSql.repository.js";
import { ICE_BELGE_STATULERI } from "../services/ice/ice.efatura.js";
export class EbelgeController {
    static kaynakDetay = asyncHandler(async (req, res) => {
        const parsed = ebelgeKaynakKimlikSchema.safeParse(req.body);
        if (!parsed.success)
            throw ApiError.badRequest('Kaynak belge kimliği geçersiz.');
        return ApiResponse.ok(res, 'Fiş detayı alındı.', await EbelgeKaynakService.detay(parsed.data, EbelgeController.getDbContext(req)));
    });
    static kaynakPdf = asyncHandler(async (req, res) => {
        const parsed = ebelgeKaynakKimlikSchema.safeParse({ evrakTuru: Number(req.params.evrak), belgeId: Number(req.params.id),
            belgeTuru: Number(req.params.tur), belgeNo: req.query.belgeNo });
        if (!parsed.success)
            throw ApiError.badRequest('Kaynak belge kimliği geçersiz.');
        const goruntu = await EbelgeKaynakService.goruntu(parsed.data, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        const html = goruntu.tur === 'html';
        res.setHeader('Content-Type', html ? 'text/html; charset=utf-8' : 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="fis-${parsed.data.belgeId}.${html ? 'html' : 'pdf'}"`);
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).end(goruntu.veri);
    });
    static kaynakListe = asyncHandler(async (req, res) => {
        const parsed = ebelgeKaynakListeSchema.safeParse(req.query);
        if (!parsed.success)
            throw ApiError.badRequest("Kaynak belge filtresi geçersiz.", parsed.error.format());
        const ctx = EbelgeController.getDbContext(req);
        // Numara / tarih sırası çakışması ve numara boşluğu (docs/EBELGE_SIRA_VE_HIZ.md S1)
        return ApiResponse.ok(res, "Kaynak belgeler listelendi.", await kaynakSiraIsaretle(await EbelgeKaynakRepository.list({ ...parsed.data, kendi: await kendiKayitSuzgeci(req) }, ctx), ctx));
    });
    static kaynakHazirla = asyncHandler(async (req, res) => {
        const parsed = ebelgeKaynakKimlikSchema.safeParse(req.body);
        if (!parsed.success)
            throw ApiError.badRequest("Kaynak belge kimliği geçersiz.");
        // İptal edilmiş kuyum fişi (docs/EBELGE_IPTAL_YOL_HARITASI.md Faz 4.2) ve gayri resmi fiş (docs/KAYNAK_GAYRI_RESMI.md G2) hazırlanmaz /
        // gönderilmez; bu retler kaynak kaydına "Ön kontrol" hatası olarak yazılmaz
        const ctx = EbelgeController.getDbContext(req);
        await EbelgeKaynakRepository.iptalFisEngeli(parsed.data, ctx);
        await EbelgeKaynakRepository.gayriResmiEngeli(parsed.data, ctx);
        // Ön kontrolde duran fişin nedeni kaynak kaydına yazılır (listede "Gönderilmedi" + neden); geçerse eski ön kontrol nedeni silinir
        // (docs/KAYNAK_ALTIN_SIFRELER_YOL_HARITASI.md K1). Yalnız fişin verisinden gelen 400 / 422; bağlantı ve çakışma hataları yazılmaz.
        let hazir;
        try {
            hazir = await EbelgeKaynakService.hazirla(parsed.data, EbelgeController.getKullanici(req), ctx);
        }
        catch (e) {
            if (e instanceof ApiError && (e.statusCode === 400 || e.statusCode === 422))
                await EbelgeKaynakRepository.hazirlikHatasi(parsed.data, e.message, ctx);
            throw e;
        }
        await EbelgeKaynakRepository.hazirlikHatasiTemizle(parsed.data, ctx);
        return ApiResponse.ok(res, "Kaynak belge doğrulandı; henüz gönderilmedi.", hazir);
    });
    static kaynakGonder = asyncHandler(async (req, res) => {
        const parsed = ebelgeKaynakGonderSchema.safeParse(req.body);
        if (!parsed.success)
            throw ApiError.badRequest("Kaynak belge gönderim bilgileri geçersiz.");
        const p = parsed.data;
        await EbelgeKaynakRepository.iptalFisEngeli(p, EbelgeController.getDbContext(req));
        await EbelgeKaynakRepository.gayriResmiEngeli(p, EbelgeController.getDbContext(req));
        // Numara / tarih sırası çakışan belge gönderilmez (S1): ICE'ye gitmeden, numara yakılmadan 409
        await kaynakSiraDenetle(p, EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Kaynak belge gönderildi.", await EbelgeKaynakService.gonder(p, p.parmakizi, p.senaryo, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req), p.kdvSifir === true));
    });
    /** Kaynak'tan toplu gönderim (docs/EBELGE_SIRA_VE_HIZ.md S3): hazırla + gönder sunucuda, ortak sorgular bir kez, seri içinde sırayla */
    static kaynakTopluGonder = asyncHandler(async (req, res) => {
        const parsed = ebelgeKaynakTopluGonderSchema.safeParse(req.body);
        if (!parsed.success)
            throw ApiError.badRequest("Toplu gönderim bilgileri geçersiz.");
        const sonuc = await EbelgeTopluGonderimService.gonderTopluca(parsed.data.belgeler, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req), { siraKorunsun: parsed.data.siraKorunsun, onceDuranlar: parsed.data.onceDuranlar });
        return ApiResponse.ok(res, "Toplu gönderim tamamlandı.", sonuc);
    });
    static dovizDurum = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!/^[0-9a-f-]{36}$/i.test(uuid))
            throw ApiError.badRequest("ETTN geçersiz.");
        return ApiResponse.ok(res, "e-Döviz durumu alındı.", await EbelgeKaynakService.dovizDurum(uuid, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req)));
    });
    static dovizPdf = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!/^[0-9a-f-]{36}$/i.test(uuid))
            throw ApiError.badRequest("ETTN geçersiz.");
        const pdf = await EbelgeKaynakService.dovizPdf(uuid, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        void kopyaKaydet(EbelgeController.getDbContext(req), "eBelge", `EDoviz_${uuid}.pdf`, pdf);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `inline; filename="${uuid}.pdf"`);
        return res.status(200).end(pdf);
    });
    static dovizIptal = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        const ham = String(req.body?.iptalTarihi || "").trim();
        const tarih = new Date(`${ham || new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })}T12:00:00+03:00`);
        if (!/^[0-9a-f-]{36}$/i.test(uuid) || Number.isNaN(tarih.getTime()))
            throw ApiError.badRequest("ETTN veya iptal tarihi geçersiz.");
        return ApiResponse.ok(res, "e-Döviz iptal edildi.", await EbelgeKaynakService.dovizIptal(uuid, tarih, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req)));
    });
    static kodListe = asyncHandler(async (req, res) => {
        const parsed = ebelgeKodListeSchema.safeParse(req.query);
        if (!parsed.success)
            throw ApiError.badRequest("Kod türü geçersiz.", parsed.error.format());
        return ApiResponse.ok(res, "Kodlar listelendi.", await EbelgeKodRepository.list(parsed.data.tur, EbelgeController.getDbContext(req)));
    });
    static kodEkle = asyncHandler(async (req, res) => {
        const parsed = ebelgeKodEkleSchema.safeParse(req.body);
        if (!parsed.success)
            throw ApiError.badRequest(parsed.error.issues[0]?.message || "Kod bilgisi geçersiz.", parsed.error.format());
        return ApiResponse.ok(res, "Kod eklendi.", await EbelgeKodRepository.ekle(parsed.data, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req)));
    });
    static naceListe = asyncHandler(async (req, res) => {
        return ApiResponse.ok(res, "NACE kodları listelendi.", await EbelgeNaceRepository.listele(EbelgeController.getDbContext(req)));
    });
    static naceKaydet = asyncHandler(async (req, res) => {
        const parsed = ebelgeNaceKaydetSchema.safeParse(req.body);
        if (!parsed.success)
            throw ApiError.badRequest(parsed.error.issues[0]?.message || "NACE bilgisi geçersiz.", parsed.error.format());
        const kodlar = parsed.data.liste.map((n) => n.kod);
        if (new Set(kodlar).size !== kodlar.length)
            throw ApiError.badRequest("Aynı NACE kodu iki kez girilmiş.");
        const liste = parsed.data.liste.map((n) => ({ ...n, oranlar: [...new Set(n.oranlar)].sort((a, b) => a - b) }));
        await EbelgeNaceRepository.kaydet(liste, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "NACE kodları kaydedildi.", liste);
    });
    static yerelTaslakListe = asyncHandler(async (req, res) => {
        const parsed = ebelgeYerelTaslakListeSchema.safeParse(req.query);
        if (!parsed.success)
            throw ApiError.badRequest("Belge türü geçersiz.", parsed.error.format());
        return ApiResponse.ok(res, "Yerel taslaklar listelendi.", await EbelgeTaslakRepository.list(parsed.data.belgeTuru, EbelgeController.getDbContext(req)));
    });
    static yerelTaslakGetir = asyncHandler(async (req, res) => {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0)
            throw ApiError.badRequest("Taslak numarası geçersiz.");
        return ApiResponse.ok(res, "Taslak alındı.", await EbelgeTaslakRepository.get(id, EbelgeController.getDbContext(req)));
    });
    static yerelTaslakKaydet = asyncHandler(async (req, res) => {
        const parsed = ebelgeYerelTaslakKaydetSchema.safeParse(req.body);
        if (!parsed.success)
            throw ApiError.badRequest(parsed.error.issues[0]?.message || "Taslak bilgisi geçersiz.", parsed.error.format());
        return ApiResponse.ok(res, "Taslak kaydedildi.", await EbelgeTaslakRepository.kaydet(parsed.data, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req)));
    });
    static yerelTaslakSil = asyncHandler(async (req, res) => {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0)
            throw ApiError.badRequest("Taslak numarası geçersiz.");
        await EbelgeTaslakRepository.sil(id, EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Taslak silindi.", { id });
    });
    static knskListe = asyncHandler(async (req, res) => {
        const parsed = ebelgeKnskListeSchema.safeParse(req.query);
        if (!parsed.success)
            throw ApiError.badRequest("KNSK filtresi geçersiz.", parsed.error.format());
        const kayitlar = await EbelgeKnskRepository.list(parsed.data.yaklasan === "1", EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "KNSK kayıtları listelendi.", { uyariGun: KNSK_UYARI_GUN, kayitlar });
    });
    static knskGetir = asyncHandler(async (req, res) => {
        const parsed = ebelgeKnskVknSchema.safeParse(req.body);
        if (!parsed.success)
            throw ApiError.badRequest(parsed.error.issues[0]?.message || "Numara geçersiz.");
        const kayit = await EbelgeKnskRepository.get(parsed.data.vkn, EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, kayit ? "KNSK kaydı bulundu." : "KNSK kaydı yok.", { uyariGun: KNSK_UYARI_GUN, kayit });
    });
    static knskOnayla = asyncHandler(async (req, res) => {
        const parsed = ebelgeKnskOnaySchema.safeParse(req.body);
        if (!parsed.success)
            throw ApiError.badRequest(parsed.error.issues[0]?.message || "KNSK bilgisi geçersiz.", parsed.error.format());
        const kayit = await EbelgeKnskRepository.onayla(parsed.data, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "KNSK kaydı onaylandı.", { uyariGun: KNSK_UYARI_GUN, kayit });
    });
    static knskKaldir = asyncHandler(async (req, res) => {
        const parsed = ebelgeKnskVknSchema.safeParse(req.body);
        if (!parsed.success)
            throw ApiError.badRequest(parsed.error.issues[0]?.message || "Numara geçersiz.");
        await EbelgeKnskRepository.kaldir(parsed.data.vkn, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "KNSK işareti kaldırıldı.", { vknTckn: parsed.data.vkn });
    });
    static getDbContext(req) {
        const ctx = {
            dbServer: req.user?.dbServer || req.query.dbServer || req.body?.dbServer,
            dbName: req.user?.dbName || req.query.dbName || req.body?.dbName,
        };
        // e-Belge kullanan firma, gönderim kuyruğunun izlediği veritabanlarına girer
        EbelgeKuyrukService.baglamKaydet(ctx);
        return ctx;
    }
    static getKullanici(req) {
        return req.user?.username || req.user?.userId || "bilinmiyor";
    }
    /**
     * GET /api/v1/e-belge/ayar
     */
    static getAyar = asyncHandler(async (req, res) => {
        const ayar = await EbelgeService.getAyar(EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "e-Belge ayarları getirildi.", ayar);
    });
    /**
     * PUT /api/v1/e-belge/ayar
     */
    static saveAyar = asyncHandler(async (req, res) => {
        const parsed = ebelgeAyarSchema.safeParse(req.body);
        if (!parsed.success) {
            throw ApiError.badRequest("e-Belge ayarları geçersiz.", parsed.error.format());
        }
        const sonuc = await EbelgeService.saveAyar(parsed.data, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "e-Belge ayarları kaydedildi.", sonuc);
    });
    /**
     * POST /api/v1/e-belge/ayar/test
     * Health (oturumsuz) → Login → Get_Credit → Logout
     */
    static testBaglanti = asyncHandler(async (req, res) => {
        const sonuc = await EbelgeService.testBaglanti(EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        const mesaj = sonuc.girisBasarili
            ? "Entegratör bağlantısı başarılı."
            : sonuc.servisAyakta
                ? "Servise ulaşıldı ancak giriş yapılamadı."
                : "Entegratör servisine ulaşılamadı.";
        return ApiResponse.ok(res, mesaj, sonuc);
    });
    /**
     * GET /api/v1/e-belge/kontor
     */
    static getKontor = asyncHandler(async (req, res) => {
        const kontor = await EbelgeService.getKontor(EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Kontör bilgisi getirildi.", kontor);
    });
    /* ======================================================================
       Gelen kutusu (Faz 3)
       ====================================================================== */
    /**
     * POST /api/v1/e-belge/gelen/senkronize
     */
    static senkronizeGelen = asyncHandler(async (req, res) => {
        const sonuc = await EbelgeService.senkronizeGelen(EbelgeController.getKullanici(req), {
            gunSayisi: req.body?.gunSayisi != null ? Number(req.body.gunSayisi) : undefined,
            limit: req.body?.limit != null ? Number(req.body.limit) : undefined,
            okunmuslarDahil: req.body?.okunmuslarDahil !== false,
            baslangic: typeof req.body?.baslangic === "string" ? req.body.baslangic : undefined,
            bitis: typeof req.body?.bitis === "string" ? req.body.bitis : undefined,
        }, EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, `${sonuc.yazilan} belge güncellendi.`, sonuc);
    });
    /**
     * GET /api/v1/e-belge/gelen
     */
    static listGelen = asyncHandler(async (req, res) => {
        const sonuc = await EbelgeService.listGelen({
            sayfa: req.query.sayfa ? Number(req.query.sayfa) : 1,
            boyut: req.query.boyut ? Number(req.query.boyut) : 50,
            baslangicTarihi: req.query.baslangicTarihi || undefined,
            bitisTarihi: req.query.bitisTarihi || undefined,
            arama: req.query.arama || undefined,
            redKabul: req.query.redKabul || undefined,
        }, EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Gelen belgeler listelendi.", sonuc);
    });
    /**
     * GET /api/v1/e-belge/gelen/:uuid?statuYenile=true
     */
    static getGelenDetay = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!uuid)
            throw ApiError.badRequest("Belge UUID bilgisi zorunludur.");
        const detay = await EbelgeService.getGelenDetay(uuid, req.query.statuYenile === "true", EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Belge detayı getirildi.", detay);
    });
    /**
     * GET /api/v1/e-belge/gelen/:uuid/goruntu?format=html|pdf
     *
     * HTML metin olarak döner (frontend sandbox'lı iframe'e koyar);
     * PDF ikili akış olarak döner — base64 JSON gövdesinde taşınmaz.
     */
    static getGelenGoruntu = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!uuid)
            throw ApiError.badRequest("Belge UUID bilgisi zorunludur.");
        const format = String(req.query.format || "html").toLowerCase();
        const kullanici = EbelgeController.getKullanici(req);
        const dbContext = EbelgeController.getDbContext(req);
        if (format === "pdf") {
            const pdf = await EbelgeService.getGelenPdf(uuid, kullanici, dbContext);
            void kopyaKaydet(dbContext, "eBelge", `Gelen_${uuid}.pdf`, pdf);
            res.setHeader("Content-Type", "application/pdf");
            res.setHeader("Content-Disposition", `inline; filename="${uuid}.pdf"`);
            res.setHeader("Content-Length", String(pdf.length));
            return res.status(200).end(pdf);
        }
        if (format !== "html") {
            throw ApiError.badRequest("Geçerli biçimler: html, pdf");
        }
        const html = await EbelgeService.getGelenHtml(uuid, kullanici, dbContext);
        return ApiResponse.ok(res, "Belge görüntüsü getirildi.", { format: "html", html });
    });
    /**
     * POST /api/v1/e-belge/gelen/:uuid/cevap
     * Gövde: { redKabul: "Kabul" | "Red", aciklama?: string }
     *
     * GERİ ALINAMAZ işlem.
     */
    static gelenCevapVer = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!uuid)
            throw ApiError.badRequest("Belge UUID bilgisi zorunludur.");
        const redKabul = String(req.body?.redKabul || "").trim();
        if (redKabul !== "Kabul" && redKabul !== "Red") {
            throw ApiError.badRequest('Cevap "Kabul" veya "Red" olmalıdır.');
        }
        const aciklama = String(req.body?.aciklama || "").trim();
        const sonuc = await EbelgeService.cevapVer(uuid, redKabul, aciklama, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, `Belgeye "${redKabul}" cevabı gönderildi.`, sonuc);
    });
    /**
     * POST /api/v1/e-belge/gelen/:uuid/statu
     * Gövde: { statu: "Okundu" | "Okunmadı" | "Islendi" | "Islenmedi" }
     */
    static gelenStatuIsle = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!uuid)
            throw ApiError.badRequest("Belge UUID bilgisi zorunludur.");
        const statu = String(req.body?.statu || "").trim();
        if (!ICE_BELGE_STATULERI.includes(statu)) {
            throw ApiError.badRequest(`Geçerli statüler: ${ICE_BELGE_STATULERI.join(", ")}`);
        }
        const sonuc = await EbelgeService.statuIsle(uuid, statu, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Belge statüsü güncellendi.", sonuc);
    });
    /* ======================================================================
       Giden belge — doğrulama (Faz 5)
       ====================================================================== */
    /**
     * POST /api/v1/e-belge/giden/dogrula
     *
     * UBL-TR faturayı üretir ve ICE'ye **göndermeden** şema + schematron doğrulatır.
     * Belge oluşturmaz, mali sonuç doğurmaz.
     */
    static dogrulaGidenBelge = asyncHandler(async (req, res) => {
        const parsed = ebelgeDogrulaSchema.safeParse(req.body);
        if (!parsed.success) {
            throw ApiError.badRequest("Belge bilgileri geçersiz.", parsed.error.format());
        }
        const { onizleme, ...girdi } = parsed.data;
        const sonuc = await EbelgeService.dogrulaGidenBelge(girdi, EbelgeController.getKullanici(req), onizleme, EbelgeController.getDbContext(req));
        const mesaj = sonuc.semaGecerli && sonuc.schematronGecerli
            ? "Belge şema ve schematron doğrulamasından geçti."
            : "Belge doğrulamadan geçemedi.";
        return ApiResponse.ok(res, mesaj, sonuc);
    });
    /**
     * GET /api/v1/e-belge/giden/son-belge-no?seri=ABC&belgeTuru=EFatura&yil=2026
     */
    static getSonBelgeNo = asyncHandler(async (req, res) => {
        const seri = String(req.query.seri || "").trim();
        const belgeTuru = String(req.query.belgeTuru || "EFatura").trim();
        const yil = Number(req.query.yil) || new Date().getFullYear();
        if (!seri)
            throw ApiError.badRequest("Seri bilgisi zorunludur.");
        const sonuc = await EbelgeService.getSonBelgeNo(seri, belgeTuru, yil, EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Son belge numarası getirildi.", sonuc);
    });
    /**
     * GET /api/v1/e-belge/giden/fatura-no-onerileri?belgeTuru=EFatura|EArsiv&yil=2026
     * Fatura formunun en üstündeki numara seçimi — yalnızca ayarlarda tanımlı seriler (R3).
     */
    static faturaNoOnerileri = asyncHandler(async (req, res) => {
        const belgeTuru = String(req.query.belgeTuru || "").trim();
        // EGider: e-Gider elle giriş ekranının numara önerisi (docs/E_GIDER_YOL_HARITASI.md K11)
        if (belgeTuru !== "EFatura" && belgeTuru !== "EArsiv" && belgeTuru !== "EGider" && belgeTuru !== "EIrsaliye") {
            throw ApiError.badRequest("Belge türü EFatura, EArsiv, EGider ya da EIrsaliye olmalıdır.");
        }
        const yil = Number(req.query.yil) || new Date().getFullYear();
        if (!Number.isInteger(yil) || yil < 2000 || yil > 2100)
            throw ApiError.badRequest("Yıl geçersiz.");
        const sonuc = await EbelgeService.faturaNoOnerileri(belgeTuru, yil, EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Fatura no önerileri getirildi.", sonuc);
    });
    /** GET /api/v1/e-belge/seri/numarator — Ayarlar › Numaratörler'deki e-Belge serileri (esas olan; docs/NUMARATOR_YOL_HARITASI.md N1) */
    static seriNumarator = asyncHandler(async (req, res) => {
        return ApiResponse.ok(res, "Numaratör serileri listelendi.", await ebelgeNumaratorleri(EbelgeController.getDbContext(req)));
    });
    /** GET /api/v1/e-belge/seri — ayarlarda tanımlı seriler */
    static seriListe = asyncHandler(async (req, res) => {
        return ApiResponse.ok(res, "Seriler listelendi.", await EbelgeSeriRepository.listele(undefined, EbelgeController.getDbContext(req)));
    });
    /** PUT /api/v1/e-belge/seri — listenin tamamını kaydeder; tür başına en fazla bir varsayılan */
    static seriKaydet = asyncHandler(async (req, res) => {
        const parsed = ebelgeSeriKaydetSchema.safeParse(req.body);
        if (!parsed.success)
            throw ApiError.badRequest(parsed.error.issues[0]?.message || "Seri bilgisi geçersiz.", parsed.error.format());
        const liste = parsed.data.liste;
        const anahtarlar = liste.map((s) => `${s.belgeTuru}:${s.seri}`);
        if (new Set(anahtarlar).size !== anahtarlar.length)
            throw ApiError.badRequest("Aynı seri aynı türde iki kez girilmiş.");
        for (const tur of SERI_BELGE_TURLERI) {
            const turdekiler = liste.filter((s) => s.belgeTuru === tur);
            const varsayilanSayisi = turdekiler.filter((s) => s.varsayilan).length;
            if (varsayilanSayisi > 1)
                throw ApiError.badRequest(`${tur} için yalnızca bir varsayılan seri seçilebilir.`);
            // Tek seri varsa kendiliğinden varsayılan olur
            if (turdekiler.length === 1)
                turdekiler[0].varsayilan = true;
        }
        await EbelgeSeriRepository.kaydet(liste, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Seriler kaydedildi.", liste);
    });
    /** GET /api/v1/e-belge/seri/ice-bul?belgeTuru= — ICE'de kesilmiş belgelerden seri bulur (ayarlardaki düğme) */
    static seriIceBul = asyncHandler(async (req, res) => {
        const belgeTuru = String(req.query.belgeTuru || "").trim();
        if (belgeTuru !== "EFatura" && belgeTuru !== "EArsiv")
            throw ApiError.badRequest("Belge türü EFatura ya da EArsiv olmalıdır.");
        return ApiResponse.ok(res, "Seriler bulundu.", await EbelgeService.iceSerileriBul(belgeTuru, EbelgeController.getDbContext(req)));
    });
    /* ======================================================================
       Giden belge — taslak (Faz 6). GİB'e gönderim YOK.
       ====================================================================== */
    /**
     * GET /api/v1/e-belge/mukellef?vkn=1234567890
     */
    static mukellefSorgula = asyncHandler(async (req, res) => {
        const vkn = String(req.query.vkn || "").trim();
        if (!vkn)
            throw ApiError.badRequest("vkn parametresi zorunludur.");
        const sonuc = await EbelgeService.mukellefSorgula(vkn, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, sonuc.mukellefMi ? "Alıcı e-Fatura mükellefi." : "Alıcı e-Fatura mükellefi değil (e-Arşiv kesilmeli).", sonuc);
    });
    /** GET /api/v1/e-belge/alici-adres?vkn= — alıcının ICE'de kayıtlı adresleri */
    static aliciAdresleri = asyncHandler(async (req, res) => {
        const vkn = String(req.query.vkn || "").trim();
        if (!vkn)
            throw ApiError.badRequest("vkn parametresi zorunludur.");
        const sonuc = await EbelgeService.aliciAdresleri(vkn, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, sonuc.adresler.length ? `${sonuc.adresler.length} kayıtlı adres bulundu.` : "ICE'de kayıtlı adres yok.", sonuc);
    });
    /**
     * POST /api/v1/e-belge/giden/taslak
     *
     * Belgeyi ICE'de TASLAK olarak oluşturur. GİB'e GÖNDERMEZ.
     */
    static taslakGonder = asyncHandler(async (req, res) => {
        const parsed = ebelgeTaslakSchema.safeParse(req.body);
        if (!parsed.success) {
            throw ApiError.badRequest("Belge bilgileri geçersiz.", parsed.error.format());
        }
        const sonuc = await EbelgeService.taslakGonder(parsed.data, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.created(res, "Taslak oluşturuldu. Belge GİB'e gönderilmedi.", sonuc);
    });
    /**
     * POST /api/v1/e-belge/giden/:uuid/iptal
     * Taslağı iptal eder (DraftCancel).
     */
    static taslakIptal = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!uuid)
            throw ApiError.badRequest("Belge UUID bilgisi zorunludur.");
        const sonuc = await EbelgeService.taslakIptal(uuid, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Taslak iptal edildi.", sonuc);
    });
    /**
     * GET /api/v1/e-belge/giden
     */
    static listGiden = asyncHandler(async (req, res) => {
        for (const key of ["baslangicTarihi", "bitisTarihi"]) {
            const value = req.query[key];
            if (value && (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
                !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) {
                throw ApiError.badRequest("Geçerli bir tarih giriniz.");
            }
        }
        if (req.query.baslangicTarihi && req.query.bitisTarihi && req.query.baslangicTarihi > req.query.bitisTarihi) {
            throw ApiError.badRequest("Başlangıç tarihi bitiş tarihinden sonra olamaz.");
        }
        const sonuc = await EbelgeService.listGiden({
            sayfa: req.query.sayfa ? Number(req.query.sayfa) : 1,
            boyut: req.query.boyut ? Number(req.query.boyut) : 50,
            arama: req.query.arama || undefined,
            durum: req.query.durum || undefined,
            belgeTuru: req.query.belgeTuru || undefined,
            baslangicTarihi: req.query.baslangicTarihi || undefined,
            bitisTarihi: req.query.bitisTarihi || undefined,
        }, EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Giden belgeler listelendi.", sonuc);
    });
    /* ======================================================================
       e-Arşiv (Faz 8a) — MALİ SONUÇ DOĞURUR
       ====================================================================== */
    /**
     * POST /api/v1/e-belge/earsiv/gonder
     */
    static earsivGonder = asyncHandler(async (req, res) => {
        const parsed = ebelgeTaslakSchema.safeParse({ ...req.body, senaryo: "EARSIVFATURA" });
        if (!parsed.success) {
            throw ApiError.badRequest("Belge bilgileri geçersiz.", parsed.error.format());
        }
        const sonuc = await EbelgeService.earsivGonder(parsed.data, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.created(res, "e-Arşiv faturası gönderildi.", sonuc);
    });
    static earsivArsivSenkronize = asyncHandler(async (req, res) => {
        const parsed = ebelgeArsivSenkronizeSchema.safeParse(req.body);
        if (!parsed.success)
            throw ApiError.badRequest("Arşiv sorgu bilgileri geçersiz.", parsed.error.format());
        const sonuc = await EbelgeService.senkronizeEarsivArsiv({
            baslangic: new Date(`${parsed.data.baslangic}T00:00:00+03:00`),
            bitis: new Date(`${parsed.data.bitis}T23:59:59.999+03:00`), limit: parsed.data.limit,
        }, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "ICE arşiv sorgusu tamamlandı.", sonuc);
    });
    static earsivArsivListe = asyncHandler(async (req, res) => {
        const parsed = ebelgeArsivListeSchema.safeParse(req.query);
        if (!parsed.success)
            throw ApiError.badRequest("Liste parametreleri geçersiz.", parsed.error.format());
        const sonuc = await EbelgeSqlRepository.listEarsivArsiv(parsed.data.sayfa, parsed.data.arama, EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "ICE arşiv kayıtları listelendi.", sonuc);
    });
    static earsivArsivStatu = asyncHandler(async (req, res) => {
        const parsed = ebelgeArsivStatuSchema.safeParse({ uuid: req.params.uuid, statu: req.body?.statu });
        if (!parsed.success)
            throw ApiError.badRequest("Arşiv işareti geçersiz.", parsed.error.format());
        const sonuc = await EbelgeService.earsivArsivIsaretle(parsed.data.uuid, parsed.data.statu, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "ICE arşiv işareti güncellendi.", sonuc);
    });
    /**
     * POST /api/v1/e-belge/earsiv/:uuid/iptal
     * Gövde: { iptalTarihi?: "YYYY-MM-DD" }
     */
    static earsivIptal = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!uuid)
            throw ApiError.badRequest("Belge UUID bilgisi zorunludur.");
        const ham = String(req.body?.iptalTarihi || "").trim();
        const tarih = ham || new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
        if (!ebelgeTarihSchema.safeParse(tarih).success) {
            throw ApiError.badRequest("İptal tarihi geçersiz.");
        }
        const iptalTarihi = new Date(tarih);
        const sonuc = await EbelgeService.earsivIptal(uuid, iptalTarihi, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "e-Arşiv iptal bildirimi gönderildi.", sonuc);
    });
    /**
     * GET /api/v1/e-belge/earsiv/durum?ettn=a,b,c
     */
    static earsivDurum = asyncHandler(async (req, res) => {
        const ham = String(req.query.ettn || "").trim();
        const ettnler = ham.split(",").map((e) => e.trim()).filter(Boolean);
        if (!ettnler.length)
            throw ApiError.badRequest("ettn parametresi zorunludur.");
        const sonuc = await EbelgeService.earsivDurum(ettnler, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "e-Arşiv durum bilgisi getirildi.", sonuc);
    });
    /**
     * POST /api/v1/e-belge/giden/:uuid/mail
     * Gövde: { alicilar: [{ eposta, unvan? }] }
     *
     * Belgeyi alıcıya e-posta ile gönderir. Tekrar çağrılırsa alıcıya yeniden mail gider.
     */
    static belgeMailGonder = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!uuid)
            throw ApiError.badRequest("Belge UUID bilgisi zorunludur.");
        const ham = req.body?.alicilar;
        if (!Array.isArray(ham) || !ham.length) {
            throw ApiError.badRequest("En az bir e-posta alıcısı gereklidir.");
        }
        if (ham.length > 20) {
            throw ApiError.badRequest("Tek seferde en fazla 20 alıcıya gönderilebilir.");
        }
        const alicilar = ham.map((a) => ({
            unvan: a?.unvan ? String(a.unvan).slice(0, 150) : undefined,
            eposta: String(a?.eposta || "").slice(0, 150),
        }));
        const sonuc = await EbelgeService.belgeMailGonder(uuid, alicilar, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, sonuc.basarisiz > 0
            ? `${sonuc.gonderilen} alıcıya gönderildi, ${sonuc.basarisiz} alıcıda hata oluştu.`
            : `${sonuc.gonderilen} alıcıya e-posta gönderildi.`, sonuc);
    });
    /**
     * GET /api/v1/e-belge/giden/:uuid/onizleme — tarihe basınca açılan önizleme (kuyruktaki belgede de)
     */
    static gidenOnizleme = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!uuid)
            throw ApiError.badRequest("Belge UUID bilgisi zorunludur.");
        const goruntu = await EbelgeService.gidenOnizleme(uuid, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        const html = goruntu.tur === "html";
        res.setHeader("Content-Type", html ? "text/html; charset=utf-8" : "application/pdf");
        res.setHeader("Content-Disposition", `inline; filename="${uuid}.${html ? "html" : "pdf"}"`);
        res.setHeader("Content-Length", String(goruntu.veri.length));
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).end(goruntu.veri);
    });
    /**
     * GET /api/v1/e-belge/earsiv/:uuid/pdf
     */
    static earsivPdf = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!uuid)
            throw ApiError.badRequest("Belge UUID bilgisi zorunludur.");
        const goruntu = await EbelgeService.earsivPdf(uuid, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        // ICE bu uçtan PDF yerine HTML de döndürebiliyor; istemci türe göre gösterir.
        const html = goruntu.tur === "html";
        void kopyaKaydet(EbelgeController.getDbContext(req), "eBelge", `EArsiv_${uuid}.${html ? "html" : "pdf"}`, goruntu.veri);
        res.setHeader("Content-Type", html ? "text/html; charset=utf-8" : "application/pdf");
        res.setHeader("Content-Disposition", `inline; filename="${uuid}.${html ? "html" : "pdf"}"`);
        res.setHeader("Content-Length", String(goruntu.veri.length));
        return res.status(200).end(goruntu.veri);
    });
    /* ======================================================================
       e-İrsaliye (Faz 9)
       ====================================================================== */
    /**
     * POST /api/v1/e-belge/irsaliye/dogrula — belge GÖNDERİLMEZ
     */
    static irsaliyeDogrula = asyncHandler(async (req, res) => {
        const parsed = ebelgeIrsaliyeSchema.safeParse(req.body);
        if (!parsed.success) {
            throw ApiError.badRequest("İrsaliye bilgileri geçersiz.", parsed.error.format());
        }
        const { onizleme, aliciAlias, ...girdi } = parsed.data;
        const sonuc = await EbelgeService.dogrulaIrsaliyeBelgesi(girdi, EbelgeController.getKullanici(req), onizleme, EbelgeController.getDbContext(req));
        const mesaj = sonuc.semaGecerli && sonuc.schematronGecerli
            ? "İrsaliye şema ve schematron doğrulamasından geçti."
            : "İrsaliye doğrulamadan geçemedi.";
        return ApiResponse.ok(res, mesaj, sonuc);
    });
    /**
     * POST /api/v1/e-belge/irsaliye/gonder — GİB'E GİDER, GERİ ALINAMAZ
     */
    static irsaliyeGonder = asyncHandler(async (req, res) => {
        const parsed = ebelgeIrsaliyeSchema.safeParse(req.body);
        if (!parsed.success) {
            throw ApiError.badRequest("İrsaliye bilgileri geçersiz.", parsed.error.format());
        }
        const { onizleme, sarrafFisId, ...girdi } = parsed.data;
        const kullanici = EbelgeController.getKullanici(req);
        const ctx = EbelgeController.getDbContext(req);
        const sonuc = sarrafFisId
            ? await EbelgeKaynakService.sarrafIrsaliyeGonder(sarrafFisId, girdi, kullanici, ctx)
            : await EbelgeService.irsaliyeGonder(girdi, kullanici, ctx);
        return ApiResponse.created(res, "e-İrsaliye GİB'e gönderildi.", sonuc);
    });
    /** GET /api/v1/e-belge/irsaliye/sarraf/:id — sarraf satış fişinin alıcı ve mal bilgileri */
    static irsaliyeSarraf = asyncHandler(async (req, res) => {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0)
            throw ApiError.badRequest("Fiş kimliği geçersiz.");
        return ApiResponse.ok(res, "Fiş bilgileri getirildi.", await EbelgeKaynakService.sarrafIrsaliyeBilgisi(id, EbelgeController.getDbContext(req)));
    });
    /**
     * GET /api/v1/e-belge/irsaliye/mukellef?vkn=
     */
    static irsaliyeMukellef = asyncHandler(async (req, res) => {
        const vkn = String(req.query.vkn || "").trim();
        if (!vkn)
            throw ApiError.badRequest("vkn parametresi zorunludur.");
        const sonuc = await EbelgeService.irsaliyeMukellefSorgula(vkn, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, sonuc.mukellefMi
            ? "Alıcı e-İrsaliye mükellefi."
            : "Alıcı e-İrsaliye mükellefi değil (kâğıt irsaliye düzenlenmeli).", sonuc);
    });
    /**
     * GET /api/v1/e-belge/irsaliye?yon=IN&gunSayisi=30
     */
    static irsaliyeListe = asyncHandler(async (req, res) => {
        const yon = String(req.query.yon || "IN").toUpperCase() === "OUT" ? "OUT" : "IN";
        const sonuc = await EbelgeService.irsaliyeListe({
            yon,
            gunSayisi: req.query.gunSayisi ? Number(req.query.gunSayisi) : undefined,
            limit: req.query.limit ? Number(req.query.limit) : undefined,
        }, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "İrsaliyeler listelendi.", sonuc);
    });
    /**
     * GET /api/v1/e-belge/irsaliye/statu?uuid=a,b&yon=OUT
     */
    static irsaliyeStatu = asyncHandler(async (req, res) => {
        const ham = String(req.query.uuid || "").trim();
        const uuidler = ham.split(",").map((x) => x.trim()).filter(Boolean);
        if (!uuidler.length)
            throw ApiError.badRequest("uuid parametresi zorunludur.");
        const yon = String(req.query.yon || "OUT").toUpperCase() === "IN" ? "IN" : "OUT";
        const sonuc = await EbelgeService.irsaliyeStatu(uuidler, yon, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "İrsaliye statüsü getirildi.", sonuc);
    });
    /**
     * GET /api/v1/e-belge/irsaliye/:ettn/pdf
     */
    static irsaliyePdf = asyncHandler(async (req, res) => {
        const ettn = String(req.params.ettn || "").trim();
        if (!ettn)
            throw ApiError.badRequest("ETTN bilgisi zorunludur.");
        const pdf = await EbelgeService.irsaliyePdf(ettn, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        void kopyaKaydet(EbelgeController.getDbContext(req), "eBelge", `EIrsaliye_${ettn}.pdf`, pdf);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `inline; filename="${ettn}.pdf"`);
        res.setHeader("Content-Length", String(pdf.length));
        return res.status(200).end(pdf);
    });
    /* ======================================================================
       e-Fatura gerçek gönderimi (Faz 7) — GİB'E GİDER, GERİ ALINAMAZ
       ====================================================================== */
    /**
     * POST /api/v1/e-belge/giden/gonder
     *
     * ⚠️ Belgeyi doğrudan GİB'e gönderir. Geri alınamaz.
     */
    static faturaGonder = asyncHandler(async (req, res) => {
        const parsed = ebelgeTaslakSchema.safeParse(req.body);
        if (!parsed.success) {
            throw ApiError.badRequest("Fatura bilgileri geçersiz.", parsed.error.format());
        }
        const sonuc = await EbelgeService.faturaGonder(parsed.data, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.created(res, "e-Fatura GİB'e gönderildi.", sonuc);
    });
    /**
     * POST /api/v1/e-belge/giden/:uuid/onayla
     * Taslağı onaylayıp GİB'e gönderir (DraftApproval). Geri alınamaz.
     */
    static taslakOnayla = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!uuid)
            throw ApiError.badRequest("Belge UUID bilgisi zorunludur.");
        const sonuc = await EbelgeService.taslakOnayla(uuid, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Taslak onaylandı ve GİB'e gönderildi.", sonuc);
    });
    /**
     * GET /api/v1/e-belge/giden/:uuid/statu
     */
    static gidenStatuYenile = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!uuid)
            throw ApiError.badRequest("Belge UUID bilgisi zorunludur.");
        const sonuc = await EbelgeService.gidenStatuYenile(uuid, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Belge statüsü getirildi.", sonuc);
    });
    /* ======================================================================
       e-Gider Pusulası (Faz 8d) — MALİ SONUÇ DOĞURUR, ÖN DOĞRULAMA YOK
       ====================================================================== */
    /**
     * POST /api/v1/e-belge/gider-pusulasi/gonder
     */
    static giderPusulasiOnizle = asyncHandler(async (req, res) => {
        const parsed = ebelgeGiderPusulasiSchema.safeParse(req.body);
        if (!parsed.success)
            throw ApiError.badRequest(giderHataMetni(parsed.error.issues), parsed.error.format());
        const sonuc = await EbelgeService.giderPusulasiOnizle(parsed.data, EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "Yerel kontrol tamamlandı; ICE doğrulaması yapılmadı.", sonuc);
    });
    static giderPusulasiGonder = asyncHandler(async (req, res) => {
        const parsed = ebelgeGiderPusulasiSchema.safeParse(req.body);
        if (!parsed.success) {
            throw ApiError.badRequest(giderHataMetni(parsed.error.issues), parsed.error.format());
        }
        const sonuc = await EbelgeService.giderPusulasiGonder(parsed.data, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        return ApiResponse.created(res, "e-Gider Pusulası gönderildi.", sonuc);
    });
    /**
     * GET /api/v1/e-belge/gider-pusulasi/:uuid/pdf
     */
    static giderPusulasiPdf = asyncHandler(async (req, res) => {
        const uuid = String(req.params.uuid || "").trim();
        if (!uuid)
            throw ApiError.badRequest("Belge UUID bilgisi zorunludur.");
        const pdf = await EbelgeService.giderPusulasiPdf(uuid, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req));
        void kopyaKaydet(EbelgeController.getDbContext(req), "eBelge", `EGiderPusulasi_${uuid}.pdf`, pdf);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `inline; filename="${uuid}.pdf"`);
        res.setHeader("Content-Length", String(pdf.length));
        return res.status(200).end(pdf);
    });
    static mustahsilDogrula = asyncHandler(async (req, res) => { const p = ebelgeMustahsilSchema.safeParse(req.body); if (!p.success)
        throw ApiError.badRequest("e-Müstahsil bilgileri geçersiz.", p.error.format()); return ApiResponse.ok(res, "e-Müstahsil doğrulandı; gönderilmedi.", await EbelgeService.mustahsilDogrula(p.data, EbelgeController.getDbContext(req))); });
    static mustahsilGonder = asyncHandler(async (req, res) => { const p = ebelgeMustahsilSchema.safeParse(req.body); if (!p.success)
        throw ApiError.badRequest("e-Müstahsil bilgileri geçersiz.", p.error.format()); return ApiResponse.created(res, "e-Müstahsil gönderildi.", await EbelgeService.mustahsilGonder(p.data, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req))); });
    static mustahsilIptal = asyncHandler(async (req, res) => { const uuid = String(req.params.uuid || ""); const tarih = new Date(`${String(req.body?.iptalTarihi || new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }))}T12:00:00+03:00`); if (!uuid || Number.isNaN(tarih.getTime()))
        throw ApiError.badRequest("ETTN veya tarih geçersiz."); return ApiResponse.ok(res, "e-Müstahsil iptal edildi.", await EbelgeService.mustahsilIptal(uuid, tarih, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req))); });
    static mustahsilGelen = asyncHandler(async (req, res) => ApiResponse.ok(res, "Gelen e-Müstahsiller alındı.", await EbelgeService.mustahsilGelen({ limit: Number(req.query.limit) || 100, uuid: req.query.uuid ? String(req.query.uuid) : undefined, baslangic: req.query.baslangic ? String(req.query.baslangic) : undefined, bitis: req.query.bitis ? String(req.query.bitis) : undefined, okunanlar: req.query.okunanlar === "true", islenenler: req.query.islenenler === "true" }, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req))));
    static mustahsilGelenStatu = asyncHandler(async (req, res) => { const statu = String(req.body?.statu || ""); if (!["Okunmadı", "Okundu", "Islendi", "Islenmedi"].includes(statu))
        throw ApiError.badRequest("Durum geçersiz."); return ApiResponse.ok(res, "Durum güncellendi.", await EbelgeService.mustahsilGelenStatu(String(req.params.uuid), statu, EbelgeController.getKullanici(req), EbelgeController.getDbContext(req))); });
    /**
     * GET /api/v1/e-belge/log?limit=50
     */
    static getLogs = asyncHandler(async (req, res) => {
        const limit = Number(req.query.limit) || 50;
        const logs = await EbelgeService.getLogs(limit, EbelgeController.getDbContext(req));
        return ApiResponse.ok(res, "e-Belge işlem kayıtları getirildi.", logs);
    });
}
