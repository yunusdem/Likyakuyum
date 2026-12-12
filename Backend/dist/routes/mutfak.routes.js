import { adisyonHatasi } from "../services/adisyon/hataSarmal.js";
import { Router } from "express";
import { adisyonGirisSiniri } from "../services/adisyon/girisSiniri.js";
import { MutfakAuthService } from "../services/adisyon/mutfakAuth.service.js";
import { AdisyonMutfakSqlRepository as M } from "../models/adisyonMutfakSql.repository.js";
import { olaylaraAbone, saglikSatiri } from "../services/adisyon/adisyonOlay.service.js";
import { ApiError } from "../utils/ApiError.js";
import { manifestMusteriNo, uygulamaManifesti } from "../services/adisyon/uygulamaManifest.js";
import { SilmeDuraklama } from "../services/servis/silmeDuraklama.js";
/**
 * Mutfak ekranı (KDS) uçları (docs/TICARI_ADISYON_YOL_HARITASI.md, TA30, D5): bağlantı anahtarıyla giriş, kendi jetonu;
 * yalnız bağlantının hazırlık yerindeki kalemler görülür ve hazır yapılır.
 */
const router = Router();
const sar = (f) => (req, res, next) => {
    f(req).then((v) => { if (!res.headersSent)
        res.json({ success: true, data: v }); }).catch((e) => adisyonHatasi(e, next, `${req.method} ${req.originalUrl.split("?")[0]}`));
};
const mb = (req) => req.mutfak;
// Uygulama manifesti (§17 İ5 S9-c): açılış adresinde müşteri no (kodla bağlama formu dolu gelsin). Jetonsuz.
router.get("/manifest", (req, res) => {
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.send(JSON.stringify(uygulamaManifesti("mutfak", manifestMusteriNo(req.query.m))));
});
router.post("/giris", adisyonGirisSiniri, sar(async (req) => MutfakAuthService.giris(req.body || {})));
router.use((req, _res, next) => {
    const h = String(req.headers.authorization || "");
    if (!h.startsWith("Bearer "))
        return next(ApiError.unauthorized("Mutfak ekranı girişi gerekli."));
    MutfakAuthService.baglam(h.slice(7)).then((b) => { req.mutfak = b; next(SilmeDuraklama.cihazEngeli(req.method, req.originalUrl, req.path, b.ctx)); }).catch(next);
});
router.get("/ben", sar(async (req) => ({ yer: mb(req).yer, yerId: mb(req).yerId, kisaAd: mb(req).kisaAd })));
// §17 İ7 M4: kayan 30 gün — tablet açılışta ve 12 saatte bir yeniler
router.post("/yenile", sar(async (req) => MutfakAuthService.yenile(mb(req))));
router.get("/siparisler", sar(async (req) => M.siparisler(mb(req).ctx, mb(req).yerId)));
router.post("/hazir", sar(async (req) => M.hazir(mb(req).ctx, req.body?.kalemIdler, req.body?.hazir !== false, mb(req).yerId)));
router.get("/olaylar", async (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    if (typeof res.flushHeaders === "function")
        res.flushHeaders();
    let kapali = false;
    const yaz = (s) => { if (!kapali) {
        try {
            res.write(s);
        }
        catch { /* kapandı */ }
    } };
    let birak = null;
    // Nabız + akış sağlığı (§17 İ7 M6); bağlantı 15 sn'de bir yeniden denetlenir (M4): yönetici bağlantıyı yenileyince / kapatınca akış
    // "oturum" olayıyla kapanır, ekran hemen "bağlantı geçersiz" der (eskiden kartlar donup kalıyordu)
    const ping = setInterval(() => yaz(`: ping\n\n${saglikSatiri(mb(req).ctx)}`), 15000);
    const jeton = String(req.headers.authorization || "").slice(7);
    const denetim = setInterval(() => {
        MutfakAuthService.baglam(jeton).catch((e) => {
            if (Number(e?.statusCode) !== 401 && Number(e?.statusCode) !== 403)
                return; // geçici veritabanı hatasında akış kesilmez
            yaz(`event: oturum\ndata: ${JSON.stringify({ mesaj: String(e?.message || "Bağlantı kapandı").slice(0, 200) })}\n\n`);
            kapali = true;
            clearInterval(ping);
            clearInterval(denetim);
            birak?.();
            try {
                res.end();
            }
            catch { /* kapandı */ }
        });
    }, 15000);
    req.on("close", () => { kapali = true; clearInterval(ping); clearInterval(denetim); birak?.(); });
    try {
        // Yalnız bu yerin mutfak / hazır olayları iletilir
        const yerId = mb(req).yerId;
        const a = await olaylaraAbone(mb(req).ctx, (olaylar) => { const l = olaylar.filter((o) => o.yerId === yerId); if (l.length)
            yaz(`data: ${JSON.stringify(l)}\n\n`); });
        if (kapali) {
            a.birak();
            return;
        }
        birak = a.birak;
        yaz(`event: hazir\ndata: ${JSON.stringify({ sonId: a.sonId })}\n\n`);
    }
    catch (e) {
        yaz(`event: hata\ndata: ${JSON.stringify({ mesaj: String(e?.message || e).slice(0, 200) })}\n\n`);
        clearInterval(ping);
        clearInterval(denetim);
        res.end();
    }
});
export default router;
