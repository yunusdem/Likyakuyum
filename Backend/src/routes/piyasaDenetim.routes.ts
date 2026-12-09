import { Router } from "express";
import { PiyasaDenetimController } from "../controllers/admin/piyasaDenetim.controller.js";

/**
 * Piyasa kaynak denetimi — admin uçları (docs/PIYASA_YOL_HARITASI.md "Kaynak denetimi").
 * admin.routes.ts oturum ve şifre denetiminden SONRA çağırır.
 */
export const piyasaDenetimRotalariniEkle = (router: Router): void => {
  router.get("/piyasa-denetim", PiyasaDenetimController.durum);
  // Sitelere bağlanıp ~30 sn bekler; aynı anda ikinci istek ilkinin sonucunu alır
  router.post("/piyasa-denetim/calistir", PiyasaDenetimController.calistir);
};
