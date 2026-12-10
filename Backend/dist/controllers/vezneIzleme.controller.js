import { VezneIzlemeService } from "../services/vezneIzleme.service.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { vezneEvents, notifyVezneBakiyeDegisti } from "../services/vezneEventService.js";
import { kullaniciYetkisi } from "../services/yetki/kullaniciYetkisi.js";
import { fisVeznesi } from "../services/yetki/fisVeznesi.js";
export class VezneIzlemeController {
    static getDbContext(req) {
        return {
            dbServer: req.user?.dbServer ||
                req.headers["x-db-server"] ||
                req.query.dbServer ||
                req.body?.dbServer,
            dbName: req.user?.dbName ||
                req.headers["x-db-name"] ||
                req.query.dbName ||
                req.body?.dbName,
        };
    }
    /**
     * GET /api/v1/vezne/izleme
     * Retrieves data matrix and settings
     */
    static getIzlemeData = asyncHandler(async (req, res) => {
        const dbContext = VezneIzlemeController.getDbContext(req);
        const data = await VezneIzlemeService.getIzlemeData(dbContext);
        return ApiResponse.ok(res, "Vezne izleme verileri getirildi.", data);
    });
    /**
     * GET /api/v1/vezne/izleme/son-islemler
     * Retrieves the last transactions (Son 100 İşlem) - Gated by VEZNE_SON_ISLEMLER_YETKISI or sysAdmin
     */
    static getSonIslemler = asyncHandler(async (req, res) => {
        const yetki = await kullaniciYetkisi(req);
        if (!yetki.yonetici && !yetki.vezneSonIslemler) {
            throw ApiError.forbidden("Bu işlem için yetkiniz bulunmamaktadır (Vezne son işlemler yetkisi gereklidir).");
        }
        const dbContext = VezneIzlemeController.getDbContext(req);
        const limit = req.query.limit ? Number(req.query.limit) : 100;
        let vezneId = req.query.vezneId ? Number(req.query.vezneId) : undefined;
        if (yetki.kendiKayitlari) {
            const u = req.user;
            const userId = u?.userId || u?.id || 1;
            vezneId = (await fisVeznesi(userId, dbContext)) ?? undefined;
        }
        const data = await VezneIzlemeService.getSonIslemler(dbContext, limit, vezneId);
        return ApiResponse.ok(res, "Son işlemler getirildi.", data);
    });
    /**
     * GET /api/v1/vezne/izleme/urun-hareketleri
     * Ürün / para birimi, tarih, vezne, yön (giriş/çıkış) ve arama filtreli vezne hareketleri
     */
    static getUrunHareketleri = asyncHandler(async (req, res) => {
        const yetki = await kullaniciYetkisi(req);
        const dbContext = VezneIzlemeController.getDbContext(req);
        const limit = req.query.limit ? Number(req.query.limit) : 300;
        let vezneId = req.query.vezneId ? Number(req.query.vezneId) : undefined;
        const paraId = req.query.paraId ? Number(req.query.paraId) : undefined;
        const startDate = req.query.startDate ? String(req.query.startDate).trim() : undefined;
        const endDate = req.query.endDate ? String(req.query.endDate).trim() : undefined;
        const yonRaw = req.query.yon ? String(req.query.yon).trim().toUpperCase() : undefined;
        const yon = yonRaw === "GIRIS" || yonRaw === "CIKIS" ? yonRaw : undefined;
        const search = req.query.search ? String(req.query.search).trim() : undefined;
        if (yetki.kendiKayitlari) {
            const u = req.user;
            const userId = u?.userId || u?.id || 1;
            vezneId = (await fisVeznesi(userId, dbContext)) ?? undefined;
        }
        const data = await VezneIzlemeService.getSonIslemler(dbContext, limit, vezneId, {
            paraId,
            startDate,
            endDate,
            yon,
            search,
        });
        return ApiResponse.ok(res, "Ürün hareketleri getirildi.", data);
    });
    /**
     * POST /api/v1/vezne/izleme/tanim
     * Calls SODVZ_VEZNE_IZLEME_TANIMI_KAYDET
     */
    static saveSettings = asyncHandler(async (req, res) => {
        const dbContext = VezneIzlemeController.getDbContext(req);
        const { tazelemeSuresi, ekrandakiVezneSayisi, toplamdaParaKodu, firmaDurumuRaporu } = req.body;
        const payload = {
            tazelemeSuresi: tazelemeSuresi !== undefined ? Number(tazelemeSuresi) : 5,
            ekrandakiVezneSayisi: ekrandakiVezneSayisi !== undefined ? Number(ekrandakiVezneSayisi) : 8,
            toplamdaParaKodu: toplamdaParaKodu === true || toplamdaParaKodu === "true" || toplamdaParaKodu === 1,
            firmaDurumuRaporu: firmaDurumuRaporu === true || firmaDurumuRaporu === "true" || firmaDurumuRaporu === 1,
        };
        const saved = await VezneIzlemeService.saveSettings(payload, dbContext);
        return ApiResponse.ok(res, "Vezne izleme tanımı başarıyla güncellendi.", saved);
    });
    /**
     * POST /api/v1/vezne/izleme/bakiye
     * Updates balance for a specific cash desk and currency
     */
    static updateBakiye = asyncHandler(async (req, res) => {
        const dbContext = VezneIzlemeController.getDbContext(req);
        const { vezneId, paraId, miktar } = req.body;
        if (!vezneId || !paraId) {
            throw ApiError.badRequest("Vezne ID ve Para ID zorunludur.");
        }
        await VezneIzlemeService.updateBakiye(Number(vezneId), Number(paraId), Number(miktar) || 0, dbContext, Number(req.user?.id) || null);
        notifyVezneBakiyeDegisti({ type: "bakiye_update", vezneId, paraId });
        return ApiResponse.ok(res, "Vezne bakiyesi başarıyla güncellendi.");
    });
    /**
     * POST /api/v1/vezne/izleme/toplu-bakiye
     * Batch updates balances for table
     */
    static saveAllBakiyeler = asyncHandler(async (req, res) => {
        const dbContext = VezneIzlemeController.getDbContext(req);
        const { items } = req.body;
        if (!Array.isArray(items)) {
            throw ApiError.badRequest("Geçerli bir bakiye listesi (items) gönderilmelidir.");
        }
        const cleanItems = items.map((it) => ({
            vezneId: Number(it.vezneId),
            paraId: Number(it.paraId),
            miktar: Number(it.miktar) || 0,
        }));
        await VezneIzlemeService.updateAllBakiyeler(cleanItems, dbContext, Number(req.user?.id) || null);
        notifyVezneBakiyeDegisti({ type: "toplu_bakiye" });
        return ApiResponse.ok(res, "Tablo bakiyeleri başarıyla kaydedildi.");
    });
    /**
     * GET /api/v1/vezne/izleme/stream
     * Real-time Server-Sent Events (SSE) for instant vezne balance updates
     */
    static stream = (req, res) => {
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("X-Accel-Buffering", "no");
        if (typeof res.flushHeaders === "function") {
            res.flushHeaders();
        }
        res.write(`data: ${JSON.stringify({ type: "CONNECTED", time: Date.now() })}\n\n`);
        const onBakiyeChanged = (data) => {
            try {
                res.write(`data: ${JSON.stringify(data || { type: "BAKIYE_CHANGED", time: Date.now() })}\n\n`);
            }
            catch { }
        };
        vezneEvents.on("bakiyeChanged", onBakiyeChanged);
        const pingTimer = setInterval(() => {
            try {
                res.write(": ping\n\n");
            }
            catch {
                clearInterval(pingTimer);
            }
        }, 15000);
        req.on("close", () => {
            clearInterval(pingTimer);
            vezneEvents.off("bakiyeChanged", onBakiyeChanged);
            try {
                res.end();
            }
            catch { }
        });
    };
}
