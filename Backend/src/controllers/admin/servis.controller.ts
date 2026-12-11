import { Request, Response } from "express";
import { ServisSifreService } from "../../services/admin/servisSifre.service.js";
import { FirmaService } from "../../services/admin/firma.service.js";
import { VeriSilmeService } from "../../services/servis/veriSilme.service.js";
import { silmeFiltresiOku } from "../../services/servis/veriSilmeTurleri.js";
import { ServisDevir } from "../../services/servis/servisDevir.js";
import { ApiError } from "../../utils/ApiError.js";
import { ApiResponse } from "../../utils/ApiResponse.js";
import { asyncHandler } from "../../utils/asyncHandler.js";

const id = (req: Request): number => Number(req.params.id);

/** Admin: Ayarlar › Servis şifresi ve seçerek veri silme (docs/VERI_SILME_SERVIS_YOL_HARITASI.md). */
export class ServisAdminController {
  public static sifreDurumu = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "Servis şifresi durumu getirildi.", await ServisSifreService.durum(id(req)));
  });

  public static sifreSifirla = asyncHandler(async (req: Request, res: Response) => {
    const sonuc = await ServisSifreService.sifirla(req.admin!, id(req));
    res.setHeader("Cache-Control", "no-store");
    return ApiResponse.ok(res, "Servis şifresi sıfırlandı.", sonuc);
  });

  // ── Seçerek veri silme (panel: servis şifresi yok; admin girişi + iki onay, V15) ──

  public static silmeTurleri = asyncHandler(async (req: Request, res: Response) => {
    const firma = await FirmaService.getir(id(req));
    return ApiResponse.ok(res, "Silme türleri.", { turler: VeriSilmeService.turler(), ...(await VeriSilmeService.onDurum(firma)), veritabani: firma.dbName });
  });

  public static silmeListe = asyncHandler(async (req: Request, res: Response) => {
    const q = req.query;
    const sonuc = await VeriSilmeService.liste(await FirmaService.getir(id(req)), q.tur, silmeFiltresiOku(q));
    return ApiResponse.ok(res, "Kayıtlar getirildi.", sonuc);
  });

  public static silmeTumu = asyncHandler(async (req: Request, res: Response) => {
    const q = req.query;
    return ApiResponse.ok(res, "Süzgece uyan kayıtlar sayıldı.", await VeriSilmeService.tumu(await FirmaService.getir(id(req)), q.tur, silmeFiltresiOku(q)));
  });

  public static cariOzeti = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "Cari özeti.", await VeriSilmeService.cariOzeti(await FirmaService.getir(id(req)), Number(req.params.cariId)));
  });

  public static sil = asyncHandler(async (req: Request, res: Response) => {
    const firma = await FirmaService.getir(id(req));
    const a = req.admin!;
    const is = await VeriSilmeService.baslat(
      firma,
      { kaynak: "ADMIN", ad: a.adSoyad || a.kullaniciAdi, adminId: a.adminId, firmaKullaniciId: 1 },
      Array.isArray(req.body?.secim) ? req.body.secim : [],
      String(req.body?.onayVeritabani ?? "")
    );
    return ApiResponse.ok(res, "Silme başladı.", is);
  });

  public static silmeDurumu = asyncHandler(async (req: Request, res: Response) => {
    const is = VeriSilmeService.durum(Number(req.params.silmeId), id(req));
    if (!is) throw ApiError.notFound("Silme işi bulunamadı (sunucu yeniden başlamış olabilir; Silme geçmişine bakın).");
    return ApiResponse.ok(res, "Silme durumu.", is);
  });

  public static gecmis = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "Silme geçmişi.", await VeriSilmeService.gecmis(id(req)));
  });

  /** Bir silmede silinen kayıtlar (V31) */
  public static silinenler = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "Silinen kayıtlar.", await VeriSilmeService.silinenler(id(req), Number(req.params.silmeId)));
  });

  public static geriYukle = asyncHandler(async (req: Request, res: Response) => {
    const a = req.admin!;
    const sonuc = await VeriSilmeService.geriYukle(a.adminId, a.adSoyad || a.kullaniciAdi, id(req), Number(req.params.silmeId), String(req.body?.onayKodu ?? ""));
    return ApiResponse.ok(res, "Veritabanı silme yedeğinden geri yüklendi.", sonuc);
  });

  public static devirKilidi = asyncHandler(async (req: Request, res: Response) => {
    return ApiResponse.ok(res, "Devir silme kilidi.", await ServisDevir.durum(id(req)));
  });

  public static devirKilidiYaz = asyncHandler(async (req: Request, res: Response) => {
    const a = req.admin!;
    return ApiResponse.ok(res, "Devir silme kilidi güncellendi.", await ServisDevir.kilitYaz(a.adminId, a.adSoyad || a.kullaniciAdi, id(req), req.body?.ac === true));
  });
}
