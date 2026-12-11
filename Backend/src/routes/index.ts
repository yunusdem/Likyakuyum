import { Router } from "express";
import authRoutes from "./auth.routes.js";
import userRoutes from "./user.routes.js";
import companyRoutes from "./company.routes.js";
import girisSirasiRoutes from "./girisSirasi.routes.js";
import servisRoutes from "./servis.routes.js";
import kullaniciGorunumRoutes from "./kullaniciGorunum.routes.js";
import vezneRoutes from "./vezne.routes.js";
import yaziciRoutes from "./yazici.routes.js";
import paraRoutes from "./para.routes.js";
import istatistikRoutes from "./istatistik.routes.js";
import numeratorRoutes from "./numerator.routes.js";
import cariRoutes from "./cari.routes.js";
import cariHareketRoutes from "./cariHareket.routes.js";
import healthRoutes from "./health.routes.js";
import kurRoutes from "./kur.routes.js";
import panoRoutes from "./pano.routes.js";
import banknotRoutes from "./banknot.routes.js";
import cariDekontRoutes from "./cariDekont.routes.js";
import ebelgeRoutes from "./ebelge.routes.js";
import dovizFisRoutes from "./dovizFis.routes.js";
import tanimlarRoutes from "./tanimlar.routes.js";
import masakRoutes from "./masak.routes.js";
import belgeRoutes from "./belge.routes.js";
import raporRoutes from "./rapor.routes.js";
import vezneTransferiRoutes from "./vezneTransferi.routes.js";
import vezneIzlemeRoutes from "./vezneIzleme.routes.js";
import sarrafFisRoutes from "./sarrafFis.routes.js";
import bankaRoutes from "./banka.routes.js";
import kasaRoutes from "./kasa.routes.js";
import etiketRoutes from "./etiket.routes.js";
import ayarRoutes from "./ayar.routes.js";
import perakendeRoutes from "./perakende.routes.js";
import ticariRoutes from "./ticari.routes.js";
import adisyonRoutes from "./adisyon.routes.js";
import adminRoutes from "./admin.routes.js";
import sayimRoutes from "./sayim.routes.js";
import iskontoRoutes from "./iskonto.routes.js";
import ebankaRoutes from "./ebanka.routes.js";
import gibRoutes from "./gib.routes.js";
import piyasaRoutes from "./piyasa.routes.js";
import acikPanoRoutes from "./acikPano.routes.js";
import panoEntegrasyonRoutes from "./panoEntegrasyon.routes.js";
import mobilYonetimRoutes from "./mobilYonetim.routes.js";
import mobilRoutes from "./mobil.routes.js";
import garsonRoutes from "./garson.routes.js";
import misafirRoutes from "./misafir.routes.js";
import qrMenuRoutes from "./qrMenu.routes.js";
import mutfakRoutes from "./mutfak.routes.js";
import hizliSatisRoutes from "./hizliSatis.routes.js";
import posRoutes from "./pos.routes.js";
import { PosController } from "../controllers/pos.controller.js";
import { EBankaController } from "../controllers/ebanka.controller.js";
import { DONUS_YOLU } from "../services/ebankaVposOdeme.service.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { mobilModulKapisi, modulKapisi } from "../middlewares/modul.middleware.js";
import { lisansKapisi } from "../middlewares/lisans.middleware.js";
import { KurulumController } from "../controllers/kurulum.controller.js";
import merkezRoutes from "./merkez.routes.js";
import destekRoutes from "./destek.routes.js";
import destekPanelRoutes from "./destekPanel.routes.js";
import iletisimRoutes from "./iletisim.routes.js";
import menuRoutes from "./menu.routes.js";
import xmlDosyaRoutes from "./xmlDosya.routes.js";
import islemOnayRoutes from "./islemOnay.routes.js";
import { islemOnayKapisi } from "../middlewares/islemOnay.middleware.js";

const apiRouter = Router();

// Firma bazlı modül kısıtı: önek → kullanan modüller eşlemesi services/admin/modul.service.ts API_MODULLERI'nde.
// MERKEZ_GIRIS kapalıyken ve modül ayarı yapılmamış firmada hiçbir şeyi kısıtlamaz.
const kapi = (onek: string) => [authenticate, modulKapisi(onek), islemOnayKapisi];

// Kurulum (exe) modunda lisans kilidi; bulut modunda etkisiz
apiRouter.use(lisansKapisi);
apiRouter.get("/sistem/bilgi", KurulumController.bilgi);
// Kilit ekranından merkezden lisans denetimi (giriş gerekmez, 30 sn'de bir merkeze gider)
apiRouter.post("/sistem/lisans-kontrol", KurulumController.lisansKontrol);
apiRouter.get("/sistem/guncelleme", authenticate, KurulumController.guncellemeDurumu);
apiRouter.post("/sistem/guncelleme/kontrol", authenticate, KurulumController.guncellemeKontrol);
apiRouter.post("/sistem/guncelleme/simdi", authenticate, KurulumController.guncellemeSimdi);
apiRouter.get("/sistem/yedek", authenticate, KurulumController.yedekDurumu);
apiRouter.post("/sistem/yedek", authenticate, KurulumController.yedekAl);
// Merkez: kurulum (exe) programlarının bildirimi ve güncelleme paketi (yalnız merkez sunucuda çalışır)
apiRouter.use("/merkez", merkezRoutes);
apiRouter.use("/health", healthRoutes);
apiRouter.use("/admin", adminRoutes);
apiRouter.use("/destek", destekRoutes);
// Destek ekibi paneli (destek.likyakuyum.com; docs/DESTEK_PANELI_YOL_HARITASI.md)
apiRouter.use("/destek-panel", destekPanelRoutes);
// Tanıtım sitesi iletişim formu (giriş yok; docs/ILETISIM_FORMU_YOL_HARITASI.md)
apiRouter.use("/iletisim", iletisimRoutes);
// Pano Entegrasyonu açık uçları (docs/PANO_API_YOL_HARITASI.md): oturumsuz, anahtar adreste; HTML sayfası app.ts'te
apiRouter.use("/acik", acikPanoRoutes);
// Mobil cari uçları (docs/MOBIL_CARI_YOL_HARITASI.md): kendi kimlik doğrulaması (mobil token), personel oturumu istemez
apiRouter.use("/mobil", mobilRoutes);
// Adisyon garson adresi (docs/TICARI_ADISYON_YOL_HARITASI.md, TA23): kendi kimlik doğrulaması (garson jetonu)
apiRouter.use("/garson", garsonRoutes);
// Masadaki misafir (QR / masa PIN, §11 M1–M8): kendi kimlik doğrulaması (misafir jetonu)
apiRouter.use("/misafir", misafirRoutes);
// Genel QR menü (§13 QM1): girişsiz, yalnız okuma (müşteri no + menü anahtarı)
apiRouter.use("/qr-menu", qrMenuRoutes);
// Adisyon mutfak ekranı (KDS) bağlantısı (TA30): kendi kimlik doğrulaması (hazırlık yeri anahtarı)
apiRouter.use("/mutfak", mutfakRoutes);
apiRouter.use("/auth", authRoutes);
apiRouter.use("/users", userRoutes);
apiRouter.use("/company", companyRoutes);
apiRouter.use("/giris-sirasi", girisSirasiRoutes);
// Ayarlar › Servis: servis şifresi + seçerek veri silme (docs/VERI_SILME_SERVIS_YOL_HARITASI.md); yalnız Firma Yöneticisi
apiRouter.use("/servis", servisRoutes);
// Kullanıcı görünümü: yöneticinin çalışana kapattığı modüller (docs/KULLANICI_GORUNUM_YOL_HARITASI.md)
apiRouter.use("/kullanici-gorunum", kullaniciGorunumRoutes);
apiRouter.use("/ayar", ayarRoutes);
apiRouter.use("/ayarlar-tanim", ayarRoutes);
apiRouter.use("/iskonto", iskontoRoutes);
apiRouter.use("/ayarlar/iskonto", iskontoRoutes);
apiRouter.use("/sayim", kapi("/sayim"), sayimRoutes);
apiRouter.use("/banka", kapi("/banka"), bankaRoutes);
apiRouter.use("/ebanka", kapi("/ebanka"), ebankaRoutes);
// Banka, 3D Secure sonrası müşterinin tarayıcısını buraya yollar (GET ya da POST). Oturumsuzdur: yalnızca sabit bir sayfa döner,
// gelen veriyi okumaz ve hiçbir kayda dokunmaz; ödeme sonucu ekrandan Vomsis'e sorularak doğrulanır.
apiRouter.all(DONUS_YOLU, EBankaController.vposDonus);
// POS cihazı entegrasyonu (docs/POS_ENTEGRASYON_YOL_HARITASI.md). Açık/kapalı kararı firmanın POS modundadır (admin paneli).
apiRouter.use("/pos", kapi("/pos"), posRoutes);
// Cihaz servisinin (Token) sonuç bildirimi. Oturumsuzdur; adres işlem başına imzalıdır.
apiRouter.post("/pos-donus/token/:firmaId/:islemId/:imza", PosController.tokenDonus);
apiRouter.post("/pos-donus/inpos", PosController.inposDonus);
apiRouter.use("/kasa", kapi("/kasa"), kasaRoutes);
apiRouter.use("/menu", kapi("/menu"), menuRoutes);
apiRouter.use("/etiket/menu", kapi("/menu"), menuRoutes);
apiRouter.use("/etiket", kapi("/etiket"), etiketRoutes);
apiRouter.use("/vezne/izleme", kapi("/vezne-izleme"), vezneIzlemeRoutes);
apiRouter.use("/vezne-izleme", kapi("/vezne-izleme"), vezneIzlemeRoutes);
apiRouter.use("/vezne", vezneRoutes);
apiRouter.use("/cash-desks", vezneRoutes);
apiRouter.use("/vezne-transferi", kapi("/vezne-transferi"), vezneTransferiRoutes);
apiRouter.use("/vezne/transfer", kapi("/vezne-transferi"), vezneTransferiRoutes);
apiRouter.use("/yazici", yaziciRoutes);
apiRouter.use("/printers", yaziciRoutes);
apiRouter.use("/para", paraRoutes);
apiRouter.use("/products", paraRoutes);
apiRouter.use("/istatistik", istatistikRoutes);
apiRouter.use("/statistics", istatistikRoutes);
apiRouter.use("/numerator", numeratorRoutes);
apiRouter.use("/numerators", numeratorRoutes);
apiRouter.use("/islem-onay", islemOnayRoutes);
apiRouter.use("/cari", authenticate, islemOnayKapisi, cariRoutes);
apiRouter.use("/accounts", authenticate, islemOnayKapisi, cariRoutes);
apiRouter.use("/cari-hareket", kapi("/cari-hareket"), cariHareketRoutes);
apiRouter.use("/cari-hareketler", kapi("/cari-hareket"), cariHareketRoutes);
apiRouter.use("/cari-dekont", kapi("/cari-dekont"), cariDekontRoutes);
apiRouter.use("/cari/dekont", kapi("/cari-dekont"), cariDekontRoutes);
apiRouter.use("/doviz-fis", kapi("/doviz-fis"), dovizFisRoutes);
apiRouter.use("/vezne/doviz-fis", kapi("/doviz-fis"), dovizFisRoutes);
apiRouter.use("/tanimlar", tanimlarRoutes);
apiRouter.use("/gib", gibRoutes);
apiRouter.use("/kur", kurRoutes);
apiRouter.use("/piyasa", kapi("/piyasa"), piyasaRoutes);
apiRouter.use("/pano-entegrasyonu", kapi("/pano-entegrasyonu"), panoEntegrasyonRoutes);
// Mobil cari erişimi, firma tarafı (docs/MOBIL_CARI_YOL_HARITASI.md): Mobil açıkça açılan modüldür (kısıtsız firmada kapalı)
apiRouter.use("/mobil-yonetim", authenticate, mobilModulKapisi, mobilYonetimRoutes);
apiRouter.use("/pano", kapi("/pano"), panoRoutes);
apiRouter.use("/kur/pano-tanimi", kapi("/pano"), panoRoutes);
apiRouter.use("/banknot", banknotRoutes);
apiRouter.use("/banknotes", banknotRoutes);
apiRouter.use("/e-belge", kapi("/e-belge"), ebelgeRoutes);
apiRouter.use("/masak", kapi("/masak"), masakRoutes);
apiRouter.use("/belge", belgeRoutes);
apiRouter.use("/rapor", kapi("/rapor"), raporRoutes);
apiRouter.use("/sarraf-fis", kapi("/sarraf-fis"), sarrafFisRoutes);
apiRouter.use("/vezne/sarraf-fis", kapi("/sarraf-fis"), sarrafFisRoutes);
apiRouter.use("/perakende", kapi("/perakende"), perakendeRoutes);
apiRouter.use("/vezne/perakende", kapi("/perakende"), perakendeRoutes);
// Ticari İşlemler: stok kartı, stok girişi, ticari satış fişi (docs/TICARI_ISLEMLER_YOL_HARITASI.md)
apiRouter.use("/ticari", kapi("/ticari"), ticariRoutes);
// Adisyon: masa / garson / mutfak (docs/TICARI_ADISYON_YOL_HARITASI.md)
apiRouter.use("/adisyon", kapi("/adisyon"), adisyonRoutes);
// Hızlı Satış: buton düzeni, ayarlar, fiş işareti (docs/HIZLI_SATIS_YOL_HARITASI.md)
apiRouter.use("/hizli-satis", kapi("/hizli-satis"), hizliSatisRoutes);
// XML Dosya İşlemleri (VİM Döviz Transfer XML: Kontrol, Oluşturma, Birleştirme)
apiRouter.use("/xml-dosya", kapi("/xml-dosya"), xmlDosyaRoutes);

export default apiRouter;







