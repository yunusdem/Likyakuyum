import { PiyasaDenetimService } from "../../services/piyasaDenetim.service.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
/** Yönetim paneli › Piyasa Kaynakları (docs/PIYASA_YOL_HARITASI.md "Kaynak denetimi") */
export class PiyasaDenetimController {
    static durum = asyncHandler(async (_req, res) => {
        return ApiResponse.ok(res, "Piyasa kaynak denetimi getirildi.", PiyasaDenetimService.durum());
    });
    static calistir = asyncHandler(async (_req, res) => {
        return ApiResponse.ok(res, "Piyasa kaynakları denetlendi.", await PiyasaDenetimService.calistir());
    });
}
