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
// Yıl sonu devri — Firma Tanımları › Devir (docs/DEVIR_YOL_HARITASI.md); yalnız Sistem Yöneticisi (denetleyicide)
router.use("/devir", devirRoutes);

export default router;
