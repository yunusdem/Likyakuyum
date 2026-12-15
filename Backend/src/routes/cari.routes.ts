import { Router } from "express";
import { CariController } from "../controllers/cari.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { kayitYetkisi, kimlikVar } from "../services/yetki/menuYetkiKatalogu.js";
import { jsonSikistir } from "../utils/jsonSikistir.js";

const router = Router();

router.use(authenticate);

router.get("/lookups", CariController.getLookups);
// Bütün liste büyük firmada on MB'larca (RARE 18.993 kart = 23 MB): gzip'le gider. Seçim pencereleri /ara ile yalnız eşleşenleri ister (15.12.2026)
router.get("/", jsonSikistir(), CariController.listCariKartlar);
router.get("/ara", jsonSikistir(), CariController.araCariKartlar);
router.post("/", kayitYetkisi("cariKart", () => false), CariController.createCariKart);
router.get("/:id", CariController.getCariKartById);
router.put("/:id", kayitYetkisi("cariKart", kimlikVar()), CariController.updateCariKart);
router.delete("/:id", kayitYetkisi("cariKart", kimlikVar()), CariController.deleteCariKart);

// Fotoğraf işlemleri (TODVZ_FOTOGRAF & SODVZ_FOTOGRAF_KAYDET)
router.get("/:id/fotograf", CariController.getCariFotograf);
router.post("/:id/fotograf", kayitYetkisi("cariKart", kimlikVar()), CariController.saveCariFotograf);
router.delete("/:id/fotograf", kayitYetkisi("cariKart", kimlikVar()), CariController.deleteCariFotograf);

export default router;
