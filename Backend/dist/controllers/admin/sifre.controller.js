import { SifreKasasiService } from "../../services/admin/sifreKasasi.service.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
/** Admin "Şifreler" bölümü (docs/KAYNAK_ALTIN_SIFRELER_YOL_HARITASI.md K8–K10). */
export class SifreController {
    static liste = asyncHandler(async (req, res) => {
        const q = req.query;
        return ApiResponse.ok(res, "Hesaplar getirildi.", await SifreKasasiService.liste({ tur: q.tur, firmaId: q.firmaId, arama: q.arama }));
    });
    static goster = asyncHandler(async (req, res) => {
        const sonuc = await SifreKasasiService.goster(req.admin.adminId, req.body.tur, Number(req.body.kayitId));
        res.setHeader("Cache-Control", "no-store");
        return ApiResponse.ok(res, sonuc.sifre !== null ? "Şifre gösterildi." : "Şifre kayıtlı değil.", sonuc);
    });
}
