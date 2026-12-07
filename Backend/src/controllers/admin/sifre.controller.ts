import { Request, Response } from "express";
import { SifreKasasiService } from "../../services/admin/sifreKasasi.service.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { asyncHandler } from "../../utils/asyncHandler.js";

/** Admin "Şifreler" bölümü (docs/KAYNAK_ALTIN_SIFRELER_YOL_HARITASI.md K8–K10). */
export class SifreController {
  public static liste = asyncHandler(async (req: Request, res: Response) => {
    const q = req.query as { tur?: "FIRMA" | "MOBIL" | "DESTEK"; firmaId?: number; arama?: string };
    return ApiResponse.ok(res, "Hesaplar getirildi.", await SifreKasasiService.liste({ tur: q.tur, firmaId: q.firmaId, arama: q.arama }));
  });

  public static goster = asyncHandler(async (req: Request, res: Response) => {
    const sonuc = await SifreKasasiService.goster(req.admin!.adminId, req.body.tur, Number(req.body.kayitId));
    res.setHeader("Cache-Control", "no-store");
    return ApiResponse.ok(res, sonuc.sifre !== null ? "Şifre gösterildi." : "Şifre kayıtlı değil.", sonuc);
  });
}
