import { Router } from "express";
import { AdminDevirController } from "../controllers/admin/devir.controller.js";
import { DevirController } from "../controllers/devir.controller.js";
import { validate } from "../middlewares/validate.middleware.js";
import {
  adminDevirBaslatSchema,
  adminDevirGeriAlSchema,
  adminDevirIsSchema,
  adminDevirKalemSchema,
  adminDevirRaporSchema,
  adminDevirSchema,
  devirBaslatSchema,
  devirGeriAlSchema,
  devirIsSchema,
  devirKalemSchema,
  devirRaporSchema,
} from "../schemas/devir.schema.js";

/**
 * Yıl sonu devri (docs/DEVIR_YOL_HARITASI.md). Firma tarafı company.routes.ts altında (/company/devir, oturum orada denetlenir);
 * admin uçları admin.routes.ts oturum ve şifre denetiminden SONRA eklenir.
 */
const router = Router();
router.get("/bildirim", DevirController.bildirim);
router.get("/durum", DevirController.durum);
router.get("/kalemler", validate(devirKalemSchema), DevirController.kalemler);
router.post("/baslat", validate(devirBaslatSchema), DevirController.baslat);
router.get("/isler/:isId", validate(devirIsSchema), DevirController.isDurumu);
router.post("/yenile", validate(devirBaslatSchema), DevirController.yenile);
router.post("/geri-al", validate(devirGeriAlSchema), DevirController.geriAl);
router.get("/rapor/:devirId", validate(devirRaporSchema), DevirController.rapor);
export default router;

export const devirRotalariniEkle = (r: Router): void => {
  r.get("/devir/liste-durumlari", AdminDevirController.listeDurumlari);
  r.get("/firmalar/:id/devir", validate(adminDevirSchema), AdminDevirController.durum);
  r.get("/firmalar/:id/devir/kalemler", validate(adminDevirKalemSchema), AdminDevirController.kalemler);
  r.post("/firmalar/:id/devir/baslat", validate(adminDevirBaslatSchema), AdminDevirController.baslat);
  r.get("/firmalar/:id/devir/isler/:isId", validate(adminDevirIsSchema), AdminDevirController.isDurumu);
  r.post("/firmalar/:id/devir/yenile", validate(adminDevirBaslatSchema), AdminDevirController.yenile);
  r.post("/firmalar/:id/devir/geri-al", validate(adminDevirGeriAlSchema), AdminDevirController.geriAl);
  r.get("/firmalar/:id/devir/rapor/:devirId", validate(adminDevirRaporSchema), AdminDevirController.rapor);
};
