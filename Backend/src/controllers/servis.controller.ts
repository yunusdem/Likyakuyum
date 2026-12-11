import { Request, Response } from "express";
import { ServisGirisService } from "../services/servis/servisGiris.service.js";
import { VeriSilmeService } from "../services/servis/veriSilme.service.js";
import { silmeFiltresiOku } from "../services/servis/veriSilmeTurleri.js";
import { FirmaService } from "../services/admin/firma.service.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

/** Firma uygulaması › Ayarlar › Servis (docs/VERI_SILME_SERVIS_YOL_HARITASI.md). */
export class ServisController {
  public static durum = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "Servis durumu getirildi.", await ServisGirisService.durum(req.user));
  });

  public static giris = asyncHandler(async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    return ApiResponse.ok(res, "Servis girişi.", await ServisGirisService.giris(req.user, String(req.body?.sifre ?? "")));
  });

  public static sifreDegistir = asyncHandler(async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const { mevcut, yeni } = req.body ?? {};
    return ApiResponse.ok(res, "Servis şifresi değiştirildi.", await ServisGirisService.sifreDegistir(req.user, String(mevcut ?? ""), String(yeni ?? "")));
  });

  /** Bilet hâlâ geçerli mi (ekran açılışında / yenilemede); geçerliyse yenilenmiş bileti başlıkta döner. */
  public static oturum = asyncHandler(async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    return ApiResponse.ok(res, "Servis oturumu açık.", { bilet: res.locals.servisBileti as string, gecici: !!req.servis?.gecici, veritabani: req.servis?.db ?? null });
  });

  // ── Seçerek veri silme (servis bileti gerekli; firma ve veritabanı yalnız biletten) ──

  private static async firma(req: Request) {
    if (!req.servis) throw ApiError.forbidden("Servis girişi gerekli.");
    return FirmaService.getir(req.servis.fid);
  }

  public static turler = asyncHandler(async (req: Request, res: Response) => {
    const firma = await ServisController.firma(req);
    return ApiResponse.ok(res, "Silme türleri.", { turler: VeriSilmeService.turler(), ...(await VeriSilmeService.onDurum(firma)), veritabani: firma.dbName });
  });

  public static liste = asyncHandler(async (req: Request, res: Response) => {
    const q = req.query;
    const sonuc = await VeriSilmeService.liste(await ServisController.firma(req), q.tur, silmeFiltresiOku(q));
    return ApiResponse.ok(res, "Kayıtlar getirildi.", sonuc);
  });

  /** Süzgece uyan bütün kayıtların sayısı ("Süzgece uyan tümünü sil", V29) */
  public static tumu = asyncHandler(async (req: Request, res: Response) => {
    const q = req.query;
    return ApiResponse.ok(res, "Süzgece uyan kayıtlar sayıldı.", await VeriSilmeService.tumu(await ServisController.firma(req), q.tur, silmeFiltresiOku(q)));
  });

  public static cariOzeti = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "Cari özeti.", await VeriSilmeService.cariOzeti(await ServisController.firma(req), Number(req.params.cariId)));
  });

  public static sil = asyncHandler(async (req: Request, res: Response) => {
    const firma = await ServisController.firma(req);
    const is = await VeriSilmeService.baslat(
      firma,
      { kaynak: "FIRMA", ad: req.servis!.u || req.user?.username || "firma yöneticisi", adminId: null, firmaKullaniciId: Number(req.user?.userId) || 1 },
      Array.isArray(req.body?.secim) ? req.body.secim : [],
      String(req.body?.onayVeritabani ?? "")
    );
    return ApiResponse.ok(res, "Silme başladı.", is);
  });

  public static silmeDurumu = asyncHandler(async (req: Request, res: Response) => {
    const firma = await ServisController.firma(req);
    const is = VeriSilmeService.durum(Number(req.params.silmeId), firma.firmaId);
    if (!is) throw ApiError.notFound("Silme işi bulunamadı.");
    return ApiResponse.ok(res, "Silme durumu.", is);
  });
}
