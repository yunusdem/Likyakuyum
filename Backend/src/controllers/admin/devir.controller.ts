import { Request, Response } from "express";
import { DevirService, type DevirYapan } from "../../services/devir/devir.service.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { asyncHandler } from "../../utils/asyncHandler.js";

/** Yıl sonu devri — admin: Firma detay › Devir (docs/DEVIR_YOL_HARITASI.md K16). Admin yeni veritabanı adını / firma kodunu değiştirebilir (K1). */
const firmaId = (req: Request): number => Number(req.params.id);
const yapan = (req: Request): DevirYapan => ({
  admin: true,
  adminId: req.admin?.adminId ?? null,
  ad: `admin:${req.admin?.kullaniciAdi || "?"}`,
  firmaKullaniciId: null,
});

export class AdminDevirController {
  /** Firma listesindeki devir işaretleri (K28) */
  public static listeDurumlari = asyncHandler(async (_req: Request, res: Response) => {
    return ApiResponse.ok(res, "Devir işaretleri.", await DevirService.listeDurumlari());
  });

  public static durum = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "Devir durumu.", await DevirService.durum(firmaId(req)));
  });

  public static kalemler = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "Devir kalemleri.", await DevirService.kalemler(firmaId(req), String(req.query.kesim)));
  });

  public static baslat = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "Devir başlatıldı.", await DevirService.baslat(yapan(req), firmaId(req), req.body));
  });

  public static isDurumu = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "İş durumu.", DevirService.isDurumu(String(req.params.isId), firmaId(req)));
  });

  public static yenile = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "Devri yenileme başlatıldı.", await DevirService.yenile(yapan(req), firmaId(req), req.body));
  });

  public static geriAl = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "Devri geri alma başlatıldı.", await DevirService.geriAl(yapan(req), firmaId(req)));
  });

  public static rapor = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "Devir raporu.", await DevirService.rapor(Number(req.params.devirId), firmaId(req)));
  });
}
