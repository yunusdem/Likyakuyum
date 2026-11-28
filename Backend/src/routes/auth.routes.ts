import { Router } from "express";
import { AuthController } from "../controllers/auth.controller.js";
import { validate } from "../middlewares/validate.middleware.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authRateLimiter } from "../middlewares/rateLimiter.middleware.js";
import {
  loginSchema,
  refreshTokenSchema,
  changePasswordSchema,
  musteriVeritabanlariSchema,
  lisansYukleSchema,
  ilkYoneticiSchema,
  alanDegistirSchema,
} from "../schemas/auth.schema.js";
import { KurulumController } from "../controllers/kurulum.controller.js";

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
router.get("/oturum", authenticate, (_req, res) => {
  res.json({ success: true, data: { gecerli: true } });
});
router.post("/change-password", authenticate, validate(changePasswordSchema), AuthController.changePassword);
// Alan değiştirme (sol menünün üstü): aynı müşteri noya bağlı veritabanları arasında şifresiz geçiş, yalnız yetkili kullanıcı
router.get("/alanlar", authenticate, AuthController.alanlar);
router.post("/alan-degistir", authenticate, validate(alanDegistirSchema), AuthController.alanDegistir);

export default router;
