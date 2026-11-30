import { Router, Request, Response, NextFunction } from "express";
import { ApiError } from "../utils/ApiError.js";
import { adisyonHatasi } from "../services/adisyon/hataSarmal.js";
import { QrMenuService as Q, acikIstekIzni } from "../services/adisyon/qrMenu.service.js";
import { dosyaUcu, resimGonder } from "../controllers/qrMenu.controller.js";

/**
 * Genel QR menü açık uçları (docs/TICARI_ADISYON_YOL_HARITASI.md §13 QM1, QM7, QM10): girişsiz; firma müşteri no + menü anahtarıyla
 * bulunur. Yalnız okuma; kendi hız sınırı (görseller her biri bir istek).
 */
const router = Router();
const s = (v: unknown) => String(v ?? "").trim().slice(0, 64);
const sar = (f: (req: Request) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => {
  f(req).then((v) => { if (!res.headersSent) { res.setHeader("Cache-Control", "no-store"); res.json({ success: true, data: v }); } })
    .catch((e) => adisyonHatasi(e, next, `${req.method} ${req.originalUrl.split("?")[0]}`));
};

router.use((req: Request, _res: Response, next: NextFunction) => {
  const ip = String(req.ip || req.socket?.remoteAddress || "?").slice(0, 64);
  next(acikIstekIzni(ip) ? undefined : new ApiError(429 as any, "Çok fazla istek. Birkaç dakika sonra tekrar deneyin."));
});
router.get("/", sar(async (req) => Q.acikMenu(s(req.query.m), s(req.query.k))));
router.get("/masa", sar(async (req) => Q.masadan(s(req.query.m), s(req.query.q))));
router.get("/resim/:id", dosyaUcu(async (req, res) => resimGonder(req, res, await Q.acikResim(s(req.query.m), s(req.query.k), Number(req.params.id)), req.query.v ? "surumlu" : "acik")));
router.get("/logo", dosyaUcu(async (req, res) => resimGonder(req, res, await Q.acikLogo(s(req.query.m), s(req.query.k)), req.query.v ? "surumlu" : "acik")));
router.get("/kapak", dosyaUcu(async (req, res) => resimGonder(req, res, await Q.acikKapak(s(req.query.m), s(req.query.k)), req.query.v ? "surumlu" : "acik")));

export default router;
