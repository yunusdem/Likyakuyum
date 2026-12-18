import { Request, Router } from "express";
import rateLimit from "express-rate-limit";
import { AuthController } from "../controllers/auth.controller.js";
import { validate } from "../middlewares/validate.middleware.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { SilmeDuraklama, veritabaniAnahtari } from "../services/servis/silmeDuraklama.js";
import { authRateLimiter } from "../middlewares/rateLimiter.middleware.js";
import {
  loginSchema,
  refreshTokenSchema,
  changePasswordSchema,
  musteriVeritabanlariSchema,
  lisansYukleSchema,
  ilkYoneticiSchema,
  alanDegistirSchema,
  alanGecisAktarSchema,
} from "../schemas/auth.schema.js";
import { KurulumController } from "../controllers/kurulum.controller.js";
import { FisAktarimController } from "../controllers/fisAktarim.controller.js";
import { ApiError } from "../utils/ApiError.js";
import { istemciIp } from "../utils/istemci.utils.js";

const router = Router();

// Public Auth Endpoints
router.post("/login", authRateLimiter, validate(loginSchema), AuthController.login);
// Giriş ekranı: müşteri no yazılınca o müşterinin veritabanları (firma ünvanı + DB adı; bağlantı bilgisi dönmez)
router.get("/musteri-veritabanlari", authRateLimiter, validate(musteriVeritabanlariSchema), AuthController.musteriVeritabanlari);
// /register kapatıldı: kimlik doğrulaması olmadan kullanıcı açıyordu. Kullanıcılar Kullanıcı Tanımları ekranından
// (firma yöneticisi) veya yönetim panelinden açılır (docs/ADMIN_PANEL_YOL_HARITASI.md 7.2).
router.post("/refresh-token", validate(refreshTokenSchema), AuthController.refreshToken);

// Kurulum (exe) sürümü: çevrimdışı lisans ve ilk yönetici (bulut sürümünde 404)
router.get("/lisans-durum", KurulumController.lisansDurumu);
router.post("/lisans-yukle", authRateLimiter, validate(lisansYukleSchema), KurulumController.lisansYukle);
router.post("/ilk-yonetici", authRateLimiter, validate(ilkYoneticiSchema), KurulumController.ilkYonetici);

// Protected Auth Endpoints
router.post("/logout", authenticate, AuthController.logout);
router.get("/me", authenticate, AuthController.getMe);
// Tek oturum yoklaması (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md TO3): görünür sekme 15 sn'de bir sorar; oturum başka yerden
// girişle kapandıysa authenticate 401 + errors.kod BASKA_GIRIS döner. Gövde boş tutulur (veritabanına ek sorgu yok).
router.get("/oturum", authenticate, (req, res) => {
  // Seçerek silme sürüyorsa açık ekranlar uyarıyı buradan alır (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V24); bellekten, sorgusuz
  const duraklama = SilmeDuraklama.durum(veritabaniAnahtari(req.user?.dbServer, req.user?.dbName));
  res.json({ success: true, data: { gecerli: true, duraklama } });
});
router.post("/change-password", authenticate, validate(changePasswordSchema), AuthController.changePassword);
// Alan değiştirme (sol menünün üstü): aynı müşteri noya bağlı veritabanları arasında şifresiz geçiş, yalnız yetkili kullanıcı
router.get("/alanlar", authenticate, AuthController.alanlar);
router.post("/alan-degistir", authenticate, validate(alanDegistirSchema), AuthController.alanDegistir);
// Alan geçişinde fiş aktarımı (docs/ALAN_FIS_AKTARIM.md §4.7): Ctrl+Alt+Z Fiş Aktarma Alanı'na geçmeden önce çağırır
router.post("/alan-gecis/aktar", authenticate, validate(alanGecisAktarSchema), FisAktarimController.alanGecisAktar);

// Alan rozetinden yedek indirme (docs/ALAN_YEDEK_INDIRME.md): yalnız Sistem Yöneticisi, yalnız oturumdaki alanın veritabanı.
// Her istek o an yedek aldığı için firma başına 10 dakikada 5 istek; indirme bağlantısı IP başına 15 dakikada 30 istek.
const alanYedekSiniri = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `firma:${Number((req as Request).user?.firmaId || 0)}`,
  handler: (_req, _res, next) => next(new ApiError(429, "Kısa sürede çok fazla yedek istendi. Lütfen birkaç dakika sonra yeniden deneyiniz.")),
});
const alanYedekIndirSiniri = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => istemciIp(req as Request),
  handler: (_req, _res, next) => next(new ApiError(429, "Çok fazla deneme yapıldı. Lütfen daha sonra tekrar deneyiniz.")),
});
router.get("/alan/yedek", authenticate, AuthController.alanYedekBilgisi);
router.post("/alan/yedek", authenticate, alanYedekSiniri, AuthController.alanYedegi);
// Açık uç: tarayıcı dosyayı doğrudan indirir (oturum başlığı gönderemez); anahtar 15 dk geçerli ve yalnız kendi firmasını açar
router.get("/alan/yedek/indir/:token", alanYedekIndirSiniri, AuthController.alanYedekIndir);

export default router;
