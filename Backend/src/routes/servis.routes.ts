import { Router } from "express";
import { ServisController } from "../controllers/servis.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { servisBiletiGerekli } from "../middlewares/servis.middleware.js";

// Ayarlar › Servis (docs/VERI_SILME_SERVIS_YOL_HARITASI.md). Yetki kontrolü servis içinde: yalnız paneldeki Firma Yöneticisi.
const router = Router();

router.use(authenticate);

router.get("/durum", ServisController.durum);
router.post("/giris", ServisController.giris);
router.post("/sifre-degistir", ServisController.sifreDegistir);
router.get("/oturum", servisBiletiGerekli(true), ServisController.oturum);

// Seçerek veri silme
router.get("/silme/turler", servisBiletiGerekli(), ServisController.turler);
router.get("/silme/liste", servisBiletiGerekli(), ServisController.liste);
router.get("/silme/tumu", servisBiletiGerekli(), ServisController.tumu);
router.get("/silme/cari/:cariId", servisBiletiGerekli(), ServisController.cariOzeti);
router.post("/silme", servisBiletiGerekli(), ServisController.sil);
router.get("/silme/:silmeId", servisBiletiGerekli(), ServisController.silmeDurumu);

export default router;
