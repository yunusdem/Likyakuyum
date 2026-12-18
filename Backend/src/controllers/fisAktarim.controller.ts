import { Request, Response } from "express";
import { ApiResponse } from "../utils/ApiResponse.js";
import { ApiError } from "../utils/ApiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { yetkiGerekli } from "../services/yetki/kullaniciYetkisi.js";
import { FisAktarimService } from "../services/fisAktarim/fisAktarim.service.js";

/** Oturumdaki alan (kaynak); veritabanı yoksa istek reddedilir */
const kaynakAlan = (req: Request) => {
  const u = req.user;
  if (!u?.dbName) throw ApiError.badRequest("Oturumunuzun veritabanı belirlenemedi. Lütfen yeniden giriş yapınız.");
  return { firmaId: u.firmaId, dbServer: String(u.dbServer || ""), dbName: u.dbName };
};

export class FisAktarimController {
  /**
   * POST /auth/alan-gecis/aktar — Ctrl+Alt+Z ile Fiş Aktarma Alanı'na geçmeden önce aktarılmamış fişler (docs/ALAN_FIS_AKTARIM.md §4.7).
   * Yön yoksa (bu alan işaretsiz, seçilen alan Fiş Aktarma Alanı değil) hemen `yon: false` döner; istemci doğrudan geçer.
   * Bir çağrı ~8 sn çalışır; istemci `bitti` olana kadar `baslangic`ı geri göndererek yeniden çağırır.
   */
  public static alanGecisAktar = asyncHandler(async (req: Request, res: Response) => {
    await yetkiGerekli(
      req,
      (y) => y.calismaAlani,
      "Alan değiştirmek için kullanıcı kartınızda 'Çalışma alanı işlemleri yetkisi' olmalıdır."
    );
    const b = req.body || {};
    const sonuc = await FisAktarimService.calistir(kaynakAlan(req), {
      hedefFirmaId: b.hedefFirmaId ? Number(b.hedefFirmaId) : undefined,
      baslangic: b.baslangic ? String(b.baslangic) : undefined,
      zorla: !!b.zorla,
      kullaniciAdi: req.user?.username,
    });
    return ApiResponse.ok(res, "Fiş aktarımı", sonuc);
  });
}
