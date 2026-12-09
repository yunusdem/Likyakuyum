import path from "path";
import { Request, Response } from "express";
import { env } from "../config/env.config.js";
import { DevirService, type DevirYapan } from "../services/devir/devir.service.js";
import { kullaniciYetkisi, yetkiGerekli } from "../services/yetki/kullaniciYetkisi.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

/**
 * Yıl sonu devri — firma tarafı: Firma Tanımları › Devir (docs/DEVIR_YOL_HARITASI.md K16, K25).
 * Yalnız bulut sürümü ve kartında Sistem Yöneticisi olan kullanıcı. Firma oturum jetonundan alınır (istemci firma seçemez);
 * yeni veritabanı adı / firma kodu firma tarafında değiştirilemez (K1, servis yok sayar).
 */
const oturum = async (req: Request): Promise<{ firmaId: number; yapan: DevirYapan }> => {
  if (env.KURULUM_MODU) throw ApiError.notFound("Yıl sonu devri yalnız bulut sürümünde vardır.");
  const firmaId = Number(req.user?.firmaId || 0);
  if (!req.accessToken || !Number.isInteger(firmaId) || firmaId <= 0) {
    throw ApiError.badRequest("Oturumunuz devir için uygun değil. Lütfen çıkış yapıp yeniden giriş yapınız.");
  }
  await yetkiGerekli(req, (y) => y.yonetici, "Yıl sonu devrini yalnız Sistem Yöneticisi yapabilir.");
  const kullaniciId = Number(req.user?.userId);
  return {
    firmaId,
    yapan: {
      admin: false,
      adminId: null,
      ad: `firma:${req.user?.username || "?"}`,
      firmaKullaniciId: Number.isInteger(kullaniciId) && kullaniciId > 0 ? kullaniciId : null,
    },
  };
};

/** Firma tarafına sunucu yolu gitmez: yedek dosyalarının yalnız adı (yolu yalnız admin panelinde) */
const YOL_ANAHTARLARI = new Set(["yedekDosyasi", "geriAlmaYedegi", "yedek"]);
const yollariGizle = (x: unknown, derinlik = 0): unknown => {
  if (derinlik > 8 || x === null || typeof x !== "object") return x;
  if (Array.isArray(x)) return x.map((v) => yollariGizle(v, derinlik + 1));
  if (x instanceof Date) return x;
  return Object.fromEntries(
    Object.entries(x as Record<string, unknown>).map(([k, v]) => [k, YOL_ANAHTARLARI.has(k) && typeof v === "string" ? path.win32.basename(v) : yollariGizle(v, derinlik + 1)])
  );
};

export class DevirController {
  /** Üst bant (herkes): eski yıl devredildi (K2) / Sistem Yöneticisine 15.12 hatırlatması (K28). Hata vermez; kurulumda boş. */
  public static bildirim = asyncHandler(async (req: Request, res: Response) => {
    const firmaId = Number(req.user?.firmaId || 0);
    if (env.KURULUM_MODU || !Number.isInteger(firmaId) || firmaId <= 0) return ApiResponse.ok(res, "Devir bildirimi.", { devredildi: null, hatirlatma: null });
    const yonetici = await kullaniciYetkisi(req).then((y) => y.yonetici).catch(() => false);
    const b = await DevirService.bildirim(firmaId, yonetici).catch(() => ({ devredildi: null, hatirlatma: null }));
    return ApiResponse.ok(res, "Devir bildirimi.", b);
  });

  public static durum = asyncHandler(async (req: Request, res: Response) => {
    const { firmaId } = await oturum(req);
    return ApiResponse.ok(res, "Devir durumu.", yollariGizle(await DevirService.durum(firmaId)));
  });

  public static kalemler = asyncHandler(async (req: Request, res: Response) => {
    const { firmaId } = await oturum(req);
    return ApiResponse.ok(res, "Devir kalemleri.", await DevirService.kalemler(firmaId, String(req.query.kesim)));
  });

  public static baslat = asyncHandler(async (req: Request, res: Response) => {
    const { firmaId, yapan } = await oturum(req);
    return ApiResponse.ok(res, "Devir başlatıldı.", await DevirService.baslat(yapan, firmaId, req.body));
  });

  public static isDurumu = asyncHandler(async (req: Request, res: Response) => {
    const { firmaId } = await oturum(req);
    return ApiResponse.ok(res, "İş durumu.", yollariGizle(DevirService.isDurumu(String(req.params.isId), firmaId)));
  });

  public static yenile = asyncHandler(async (req: Request, res: Response) => {
    const { firmaId, yapan } = await oturum(req);
    return ApiResponse.ok(res, "Devri yenileme başlatıldı.", await DevirService.yenile(yapan, firmaId, req.body));
  });

  public static geriAl = asyncHandler(async (req: Request, res: Response) => {
    const { firmaId, yapan } = await oturum(req);
    return ApiResponse.ok(res, "Devri geri alma başlatıldı.", await DevirService.geriAl(yapan, firmaId));
  });

  public static rapor = asyncHandler(async (req: Request, res: Response) => {
    const { firmaId } = await oturum(req);
    return ApiResponse.ok(res, "Devir raporu.", yollariGizle(await DevirService.rapor(Number(req.params.devirId), firmaId)));
  });
}
