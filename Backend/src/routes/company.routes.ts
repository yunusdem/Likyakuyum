import { Router } from "express";
import { CompanyController } from "../controllers/company.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import devirRoutes from "./devir.routes.js";

const router = Router();

// All company definition routes require authentication
router.use(authenticate);

router.get("/definitions", CompanyController.getDefinitions);
router.put("/definitions", CompanyController.updateDefinitions);
router.get("/alanlar", CompanyController.getAlanlar);
router.get("/klasor", CompanyController.getKlasor);
router.get("/klasor/liste", CompanyController.klasorListe);
router.get("/klasor/indir", CompanyController.klasorIndir);
// e-Belge logo / imza / kaşe (docs/EBELGE_LOGO_KASE_YOL_HARITASI.md); Firma Tanımları kaydıyla aynı yetki
router.get("/ebelge-gorselleri", CompanyController.ebelgeGorselleri);
router.put("/ebelge-gorselleri/:tur", CompanyController.ebelgeGorselKaydet);
router.delete("/ebelge-gorselleri/:tur", CompanyController.ebelgeGorselSil);
// Yıl sonu devri — Firma Tanımları › Devir (docs/DEVIR_YOL_HARITASI.md); yalnız Sistem Yöneticisi (denetleyicide)
router.use("/devir", devirRoutes);

export default router;
