import { Router } from "express";
import { DovizFisController } from "../controllers/dovizFis.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { kayitYetkisi, kimlikVar } from "../services/yetki/menuYetkiKatalogu.js";

const router = Router();

router.get("/debug-info", DovizFisController.getDebugInfo);

router.use(authenticate);

router.get("/", DovizFisController.getFisList);
router.get("/istatistikler", DovizFisController.getIstatistikler);
router.get("/kayitsiz-musteriler", DovizFisController.getKayitsizMusteriler);
router.get("/vezne-bakiye/:vezneId", DovizFisController.getVezneBakiye);
router.get("/aktarma/onizleme", DovizFisController.getAktarmaOnizleme);
router.post("/aktarma/eksik-paralar", DovizFisController.getAktarmaEksikParalar);
router.post("/aktarma/paralari-aktar", kayitYetkisi("doviz", kimlikVar()), DovizFisController.paralariAktar);
router.post("/aktarma/calistir", kayitYetkisi("doviz", kimlikVar()), DovizFisController.calistirAktarma);
router.get("/numara-kontrol", DovizFisController.numaraKontrol);
router.get("/:id", DovizFisController.getFisById);
router.post("/kaydet", kayitYetkisi("doviz", kimlikVar("fisId")), DovizFisController.saveFis);
router.post("/:id/iptal", kayitYetkisi("doviz", kimlikVar()), DovizFisController.iptalFis);
router.delete("/:id", kayitYetkisi("doviz", kimlikVar()), DovizFisController.deleteFis);

export default router;
