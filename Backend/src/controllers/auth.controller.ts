import { Request, Response } from "express";
import { AuthService } from "../services/auth.service.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ResponseMessages } from "../constants/responseMessages.js";
import { HttpStatus } from "../constants/httpStatusCodes.js";
import { env } from "../config/env.config.js";
import { istemciIp, istemciTarayici } from "../utils/istemci.utils.js";
import { kullaniciYetkisi, yetkiGerekli } from "../services/yetki/kullaniciYetkisi.js";
import { YedekService } from "../services/admin/yedek.service.js";
import { ApiError } from "../utils/ApiError.js";

export class AuthController {
  public static login = asyncHandler(async (req: Request, res: Response) => {
    const result = await AuthService.login(req.body, { ip: istemciIp(req), tarayici: istemciTarayici(req) });

    // Set HTTP-only refresh token cookie for security
    res.cookie("refreshToken", result.tokens.refreshToken, {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });

    return ApiResponse.ok(res, ResponseMessages.LOGIN_SUCCESS, result);
  });

  public static musteriVeritabanlari = asyncHandler(async (req: Request, res: Response) => {
    const liste = await AuthService.musteriVeritabanlari(String(req.query.musteriNo || ""));
    return ApiResponse.ok(res, "Veritabanları listelendi.", liste);
  });

  public static register = asyncHandler(async (req: Request, res: Response) => {
    const result = await AuthService.register(req.body);

    res.cookie("refreshToken", result.tokens.refreshToken, {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return ApiResponse.send(res, HttpStatus.CREATED, ResponseMessages.REGISTER_SUCCESS, result);
  });

  public static refreshToken = asyncHandler(async (req: Request, res: Response) => {
    const refreshToken = req.body.refreshToken || req.cookies?.refreshToken;
    const tokens = await AuthService.refreshToken({ refreshToken });

    res.cookie("refreshToken", tokens.refreshToken, {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return ApiResponse.ok(res, ResponseMessages.TOKEN_REFRESH_SUCCESS, tokens);
  });

  public static logout = asyncHandler(async (req: Request, res: Response) => {
    if (req.user?.userId) {
      await AuthService.logout(req.user.userId, req.user.sid);
    }

    res.clearCookie("refreshToken");
    return ApiResponse.ok(res, ResponseMessages.LOGOUT_SUCCESS);
  });

  public static getMe = asyncHandler(async (req: Request, res: Response) => {
    const dbContext = {
      dbServer: req.user?.dbServer,
      dbName: req.user?.dbName,
      firmaId: req.user?.firmaId,
      username: req.user?.username,
    };
    const user = await AuthService.getProfile(req.user!.userId, dbContext);
    return ApiResponse.ok(res, "Profil bilgisi başarıyla getirildi.", user);
  });

  /** Alan değiştirme listesi: yetkisiz kullanıcıya yalnız bulunulan alan (sağ üst rozet ve sekme başlığı için) */
  public static alanlar = asyncHandler(async (req: Request, res: Response) => {
    const y = env.KURULUM_MODU ? null : await kullaniciYetkisi(req).catch(() => null);
    const sonuc = await AuthService.alanlar(
      { firmaId: req.user?.firmaId, dbName: req.user?.dbName, username: req.user!.username },
      !!y?.calismaAlani,
      !!y?.yonetici
    );
    return ApiResponse.ok(res, "Alanlar listelendi.", sonuc);
  });

  /** Alan rozeti penceresi (docs/ALAN_YEDEK_INDIRME.md): bulunulan alanın son yedeği; yalnız Sistem Yöneticisi */
  public static alanYedekBilgisi = asyncHandler(async (req: Request, res: Response) => {
    const oturum = await AuthController.alanYedekOturumu(req);
    return ApiResponse.ok(res, "Yedek bilgisi.", await YedekService.alanYedekBilgisi(oturum));
  });

  /** Alan rozetinden "Yedeği İndir": bulunulan alanın veritabanı o an yedeklenir, 15 dakikalık indirme bağlantısı döner */
  public static alanYedegi = asyncHandler(async (req: Request, res: Response) => {
    const oturum = await AuthController.alanYedekOturumu(req);
    const sonuc = await YedekService.alanYedegi(oturum, { kullaniciAdi: req.user!.username, ip: istemciIp(req) });
    return ApiResponse.ok(res, "Yedek hazır; indirme başlıyor.", sonuc);
  });

  /** Açık uç: rozetin ürettiği bağlantıyla yedek dosyası (oturum gerekmez; anahtar 15 dk geçerli, yalnız kendi firmasını açar) */
  public static alanYedekIndir = asyncHandler(async (req: Request, res: Response) => {
    await YedekService.indir(String(req.params.token), res);
  });

  /** Alan yedeği: bulut sürümü + Sistem Yöneticisi; firma ve veritabanı yalnız oturum jetonundan (istemci firma seçemez) */
  private static async alanYedekOturumu(req: Request): Promise<{ firmaId: number; dbName: string }> {
    if (env.KURULUM_MODU) throw ApiError.notFound("Alan yedeği yalnız bulut sürümünde vardır.");
    // Önce jetondaki firma: jetonsuz geliştirme kullanıcısında (auth.middleware, NODE_ENV=development) firmaId yoktur, burada durur
    const firmaId = Number(req.user?.firmaId || 0);
    const dbName = String(req.user?.dbName || "").trim();
    if (!req.accessToken || !Number.isInteger(firmaId) || firmaId <= 0 || !dbName) {
      throw ApiError.badRequest("Oturumunuz yedek almaya uygun değil. Lütfen çıkış yapıp yeniden giriş yapınız.");
    }
    await yetkiGerekli(req, (y) => y.yonetici, "Alanın yedeğini yalnız Sistem Yöneticisi indirebilir.");
    return { firmaId, dbName };
  }

  /** Alan değiştirme: aynı müşteri noya bağlı başka veritabanına şifresiz geçiş; yanıt ve çerez girişle aynı */
  public static alanDegistir = asyncHandler(async (req: Request, res: Response) => {
    await yetkiGerekli(
      req,
      (y) => y.calismaAlani,
      "Alan değiştirmek için kullanıcı kartınızda 'Çalışma alanı işlemleri yetkisi' olmalıdır."
    );
    const result = await AuthService.alanDegistir(req.user!, Number(req.body.firmaId), {
      ip: istemciIp(req),
      tarayici: istemciTarayici(req),
    });
    res.cookie("refreshToken", result.tokens.refreshToken, {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    return ApiResponse.ok(res, "Alan değiştirildi.", result);
  });

  public static changePassword = asyncHandler(async (req: Request, res: Response) => {
    const tokens = await AuthService.changePassword(
      { userId: req.user!.userId, dbServer: req.user?.dbServer, dbName: req.user?.dbName, sid: req.user?.sid },
      req.body
    );
    // Kurulumda eski jeton şifre damgası yüzünden düşer; istemci yenisini saklar
    return ApiResponse.ok(res, "Şifreniz değiştirildi.", tokens ? { tokens } : undefined);
  });

}
