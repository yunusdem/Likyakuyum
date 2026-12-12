import { SERVIS_BILET_BASLIGI, ServisGirisService, servisBiletiUret } from "../services/servis/servisGiris.service.js";
/**
 * Ayarlar › Servis uçları (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V13): geçerli servis bileti ister ve her istekte yeniler
 * (15 dakika işlem yoksa düşer). authenticate'ten sonra kullanılır.
 */
export const servisBiletiGerekli = (geciciOlabilir = false) => async (req, res, next) => {
    try {
        const bilet = String(req.headers[SERVIS_BILET_BASLIGI] || "") || undefined;
        const p = await ServisGirisService.biletiDogrula(req.user, bilet, geciciOlabilir);
        req.servis = p;
        const yeni = servisBiletiUret({ fid: p.fid, kid: p.kid, u: p.u, db: p.db, sid: p.sid, gecici: p.gecici });
        res.locals.servisBileti = yeni;
        res.setHeader("X-Servis-Bileti", yeni);
        next();
    }
    catch (err) {
        next(err);
    }
};
