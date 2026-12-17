import { Router } from "express";
import { SarrafFisController } from "../controllers/sarrafFis.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { kayitYetkisi, kimlikVar, sarrafKayitYetkisi } from "../services/yetki/menuYetkiKatalogu.js";

const router = Router();

router.use(authenticate);

router.get("/", SarrafFisController.list);
router.get("/urunler", SarrafFisController.getUrunler);
router.get("/vezne-bakiye", SarrafFisController.getVezneBakiye);
router.get("/user-vezne", SarrafFisController.getUserVezne);
router.get("/numara-kontrol", SarrafFisController.numaraKontrol);
router.get("/:id", SarrafFisController.getById);
// Hızlı Satış (Sarraf) maddesi açık kullanıcı Sarraf Fişi Kayıt kapalıyken de ?hizli=sarraf ile keser (docs/SARRAF_GERI_BILDIRIM_1312.md K4)
router.post("/", sarrafKayitYetkisi, SarrafFisController.save);
router.delete("/:id", kayitYetkisi("sarraf", kimlikVar()), SarrafFisController.delete);
// Fişi İptal Et (docs/EBELGE_IPTAL_YOL_HARITASI.md Faz 4.2): DELETE ile aynı iş; fiş silinmez, iptal edilir
router.post("/:id/iptal", kayitYetkisi("sarraf", kimlikVar()), SarrafFisController.delete);
// Henüz GİB'e gönderilmemiş iptal fişini tekrar normal fişe çevirir
router.post("/:id/iptal-geri-al", kayitYetkisi("sarraf", kimlikVar()), SarrafFisController.iptaliGeriAl);
// Shift+F2 (docs/NUMARATOR_YOL_HARITASI.md §5d): GİB'e gitmemiş fiş kalıcı silinir; yetki İptal Et ile aynı
router.post("/:id/sil", kayitYetkisi("sarraf", kimlikVar()), SarrafFisController.kaliciSil);
router.put("/:id/detay", kayitYetkisi("sarraf", () => true), SarrafFisController.saveDetay);

export default router;
