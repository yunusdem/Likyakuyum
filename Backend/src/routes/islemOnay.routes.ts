import { Router, Request, Response } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { IslemOnaySqlRepository } from "../models/islemOnaySql.repository.js";
import { fisVeznesi } from "../services/yetki/fisVeznesi.js";
import { UserSqlRepository } from "../models/userSql.repository.js";
import {
  getStoredApprovalRequestContext,
  clearStoredApprovalRequestContext,
} from "../middlewares/islemOnay.middleware.js";
import { notifyVezneBakiyeDegisti } from "../services/vezneEventService.js";

const router = Router();
router.use(authenticate);

const getDbCtx = (req: Request) => {
  const u = req.user as any;
  return {
    dbServer: u?.dbServer || (req.headers["x-db-server"] as string),
    dbName: u?.dbName || (req.headers["x-db-name"] as string),
  };
};

/**
 * GET /api/v1/islem-onay/bekleyenler
 * Oturumdaki kullanıcının veznesine düşen bekleyen işlem onay taleplerini döndürür.
 */
router.get(
  "/bekleyenler",
  asyncHandler(async (req: Request, res: Response) => {
    const dbCtx = getDbCtx(req);
    const u = req.user as any;
    const userId = Number(u?.userId || u?.id || 0);
    if (!userId) return ApiResponse.ok(res, "Bekleyen onay yok.", []);

    const vezneId = await fisVeznesi(userId, dbCtx);
    if (!vezneId) return ApiResponse.ok(res, "Bekleyen onay yok.", []);

    const list = await IslemOnaySqlRepository.getPendingForVezne(vezneId, dbCtx);
    return ApiResponse.ok(res, "Bekleyen işlem onayları getirildi.", list);
  })
);

/**
 * GET /api/v1/islem-onay/:id/durum
 * Talep eden kullanıcının bekleme ekranı için onay durumunu döndürür.
 */
router.get(
  "/:id/durum",
  asyncHandler(async (req: Request, res: Response) => {
    const dbCtx = getDbCtx(req);
    const onayId = Number(req.params.id);
    if (!onayId || isNaN(onayId)) throw ApiError.badRequest("Geçersiz onay kimliği.");

    const item = await IslemOnaySqlRepository.getById(onayId, dbCtx);
    if (!item) throw ApiError.notFound("Onay kaydı bulunamadı.");

    let sonuc: any = null;
    if (item.sonucJson) {
      try {
        sonuc = JSON.parse(item.sonucJson);
      } catch {
        sonuc = null;
      }
    }

    return ApiResponse.ok(res, "Onay durumu getirildi.", {
      onayId: item.onayId,
      durum: item.durum,
      islemAdi: item.islemAdi,
      onayVezneAd: item.onayVezneAd,
      onaylayanAd: item.onaylayanAd,
      hataMesaji: item.hataMesaji,
      sonuc,
    });
  })
);

/**
 * POST /api/v1/islem-onay/:id/karar
 * Onaylayıcı vezne "ONAYLANDI" veya "REDDEDILDI" kararı verir.
 * ONAYLANDI ise orijinal kayıt isteği talep eden kullanıcının kimliğiyle çalıştırılır.
 */
router.post(
  "/:id/karar",
  asyncHandler(async (req: Request, res: Response) => {
    const dbCtx = getDbCtx(req);
    const onayId = Number(req.params.id);
    const karar = String(req.body?.karar || "").toUpperCase();
    if (!onayId || isNaN(onayId)) throw ApiError.badRequest("Geçersiz onay kimliği.");
    if (karar !== "ONAYLANDI" && karar !== "REDDEDILDI") {
      throw ApiError.badRequest("Karar ONAYLANDI veya REDDEDILDI olmalıdır.");
    }

    const u = req.user as any;
    const onaylayanId = Number(u?.userId || u?.id || 0);
    const dbUser = await UserSqlRepository.findById(String(onaylayanId), dbCtx).catch(() => null);
    const onaylayanAd = String(dbUser?.fullName || dbUser?.username || u?.name || u?.username || `Kullanıcı #${onaylayanId}`).trim();

    const item = await IslemOnaySqlRepository.getById(onayId, dbCtx);
    if (!item) throw ApiError.notFound("Onay kaydı bulunamadı.");
    if (item.durum !== "BEKLIYOR") {
      return ApiResponse.ok(res, "Bu talep zaten sonuçlandırılmış.", item);
    }

    if (karar === "REDDEDILDI") {
      const updated = await IslemOnaySqlRepository.decide(
        onayId,
        { durum: "REDDEDILDI", onaylayanId, onaylayanAd },
        dbCtx
      );
      clearStoredApprovalRequestContext(onayId);
      notifyVezneBakiyeDegisti({
        source: "islem_onay",
        event: "ISLEM_ONAY_KARAR",
        onayId,
        durum: "REDDEDILDI",
        talepEdenId: item.talepEdenId,
        onayVezneId: item.onayVezneId,
      });
      return ApiResponse.ok(res, "İşlem talebi reddedildi.", updated);
    }

    // ONAYLANDI: Orijinal isteği yerel loopback üzerinden x-onay-bypass: 1 ile çalıştır
    const storedCtx = getStoredApprovalRequestContext(onayId);
    const port = Number(process.env.PORT) || 5000;
    const targetUrl = `http://127.0.0.1:${port}${item.requestPath}`;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
      "x-onay-bypass": "1",
    };
    const authHeader = storedCtx?.authorization || req.headers.authorization;
    if (authHeader) headers["Authorization"] = authHeader;
    if (storedCtx?.dbServer || dbCtx.dbServer) headers["x-db-server"] = String(storedCtx?.dbServer || dbCtx.dbServer);
    if (storedCtx?.dbName || dbCtx.dbName) headers["x-db-name"] = String(storedCtx?.dbName || dbCtx.dbName);
    if (storedCtx?.dbUser) headers["x-db-user"] = storedCtx.dbUser;
    if (storedCtx?.dbPassword !== undefined) headers["x-db-password"] = storedCtx.dbPassword;

    const execResp = await fetch(targetUrl, {
      method: item.requestMethod || "POST",
      headers,
      body: item.payloadJson,
    });
    const execJson: any = await execResp.json().catch(() => ({}));

    if (!execResp.ok || execJson?.success === false) {
      const errMsg = execJson?.message || execJson?.error || `Kayıt sırasında hata oluştu (HTTP ${execResp.status}).`;
      throw ApiError.badRequest(errMsg);
    }

    const updated = await IslemOnaySqlRepository.decide(
      onayId,
      {
        durum: "ONAYLANDI",
        onaylayanId,
        onaylayanAd,
        sonucJson: JSON.stringify(execJson),
      },
      dbCtx
    );
    clearStoredApprovalRequestContext(onayId);

    notifyVezneBakiyeDegisti({
      source: "islem_onay",
      event: "ISLEM_ONAY_KARAR",
      onayId,
      durum: "ONAYLANDI",
      talepEdenId: item.talepEdenId,
      onayVezneId: item.onayVezneId,
    });

    return ApiResponse.ok(res, "İşlem onaylandı ve kaydedildi.", updated);
  })
);

/**
 * POST /api/v1/islem-onay/:id/gordu
 */
router.post(
  "/:id/gordu",
  asyncHandler(async (req: Request, res: Response) => {
    const dbCtx = getDbCtx(req);
    const onayId = Number(req.params.id);
    const u = req.user as any;
    const userId = Number(u?.userId || u?.id || 0);
    if (onayId && userId) {
      await IslemOnaySqlRepository.markSeen(onayId, userId, dbCtx);
    }
    return ApiResponse.ok(res, "Okundu olarak işaretlendi.", { onayId });
  })
);

export default router;
