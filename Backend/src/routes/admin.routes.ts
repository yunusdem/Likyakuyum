import { Router } from "express";
import { AdminAuthController } from "../controllers/admin/adminAuth.controller.js";
import { aktarimRotalariniEkle } from "./aktarim.routes.js";
import { devirRotalariniEkle } from "./devir.routes.js";
import { AdminYonetimController } from "../controllers/admin/adminYonetim.controller.js";
import { FirmaController } from "../controllers/admin/firma.controller.js";
import { KullaniciController } from "../controllers/admin/kullanici.controller.js";
import { ModulController } from "../controllers/admin/modul.controller.js";
import { PaketController } from "../controllers/admin/paket.controller.js";
import { IzlemeController } from "../controllers/admin/izleme.controller.js";
import { PosAdminController } from "../controllers/admin/posAdmin.controller.js";
import { PanoApiAdminController } from "../controllers/admin/panoApiAdmin.controller.js";
import { MobilAdminController } from "../controllers/admin/mobilAdmin.controller.js";
import { DestekAdminController } from "../controllers/admin/destekAdmin.controller.js";
import { DagitimController } from "../controllers/admin/dagitim.controller.js";
import { SifreController } from "../controllers/admin/sifre.controller.js";
import { ServisAdminController } from "../controllers/admin/servis.controller.js";
import { piyasaDenetimRotalariniEkle } from "./piyasaDenetim.routes.js";
import {
  adminKonuListeSchema,
  adminMesajSchema,
  adminKonuGuncelleSchema,
  bildirimOlusturSchema,
  bildirimGuncelleSchema,
  destekIdSchema,
} from "../schemas/destek.schema.js";
import { validate } from "../middlewares/validate.middleware.js";
import {
  adminKapisi,
  adminAuthenticate,
  adminGirisSiniri,
  sifreBelirlenmisOlmali,
  adminHataIsleyici,
  epostaOnaySiniri,
} from "../middlewares/adminAuth.middleware.js";
import { ApiError } from "../utils/ApiError.js";
import {
  adminGirisSchema,
  adminSifreDegistirSchema,
  adminEkleSchema,
  adminGuncelleSchema,
  adminIdSchema,
  firmaEkleSchema,
  bulutFirmaSchema,
  firmaSilSchema,
  indirSchema,
  lisansKodSchema,
  lisansIptalSchema,
  ayarKaydetSchema,
  surumGuncelleSchema,
  dagitimBaslatSchema,
  dagitimIdSchema,
  hedefSurumSchema,
  firmaGuncelleSchema,
  firmaDurumSchema,
  firmaDogrulamaSchema,
  lisansEkleSchema,
  restoranAdiSchema,
  kullaniciEkleSchema,
  kullaniciGuncelleSchema,
  modulKatalogSchema,
  firmaModulSchema,
  girisLogSchema,
  islemLogSchema,
  oturumKapatSchema,
  epostaDogrulamaElleSchema,
  epostaOnaySchema,
  adminFirmaPanoSchema,
  adminMobilSchema,
  paketIlkIcerikSchema,
  paketYazSchema,
  paketOnizlemeSchema,
  sifreListeSchema,
  sifreGosterSchema,
} from "../schemas/admin.schema.js";

// Ana admin paneli API'si (docs/ADMIN_PANEL_YOL_HARITASI.md). Kullanıcı tarafının authenticate'i burada kullanılmaz.
const router = Router();

router.use(adminKapisi);

// Açık uç
router.post("/auth/login", adminGirisSiniri, validate(adminGirisSchema), AdminAuthController.giris);

// Açık uç: firma, maildeki doğrulama bağlantısını açıp düğmeye basınca (oturum yok; anahtar tek kullanımlık)
router.post("/eposta-dogrulama/onayla", epostaOnaySiniri, validate(epostaOnaySchema), FirmaController.epostaOnayla);

// Açık uç: panelin ürettiği 15 dakikalık bağlantıyla yedek dosyası indirme (tarayıcı doğrudan indirir)
router.get("/indir/:token", epostaOnaySiniri, validate(indirSchema), FirmaController.indir);

// Buradan sonrası admin oturumu ister
router.use(adminAuthenticate);

router.post("/auth/logout", AdminAuthController.cikis);
router.get("/auth/me", AdminAuthController.ben);
router.post("/auth/sifre-degistir", validate(adminSifreDegistirSchema), AdminAuthController.sifreDegistir);

// Buradan sonrası şifresini belirlemiş admin ister
router.use(sifreBelirlenmisOlmali);

router.get("/adminler", AdminYonetimController.listele);
router.post("/adminler", validate(adminEkleSchema), AdminYonetimController.ekle);
router.put("/adminler/:id", validate(adminGuncelleSchema), AdminYonetimController.guncelle);
router.post("/adminler/:id/sifre-sifirla", validate(adminIdSchema), AdminYonetimController.sifreSifirla);

router.get("/ozet", FirmaController.ozet);
router.get("/mail-durumu", FirmaController.mailDurumu);
router.post("/firmalar/:id/eposta-dogrulama/gonder", validate(adminIdSchema), FirmaController.epostaDogrulamaGonder);
router.put("/firmalar/:id/eposta-dogrulama", validate(epostaDogrulamaElleSchema), FirmaController.epostaDogrulamaElle);

router.get("/firmalar", FirmaController.listele);
router.post("/firmalar", validate(firmaEkleSchema), FirmaController.ekle);
router.get("/bulut-durum", FirmaController.bulutDurum);
router.post("/firmalar/bulut", validate(bulutFirmaSchema), FirmaController.bulutEkle);
router.post("/firmalar/:id/yedekle", validate(adminIdSchema), FirmaController.yedekle);
router.post("/firmalar/:id/yedek/baglanti", validate(adminIdSchema), FirmaController.yedekBaglantisi);
router.get("/firmalar/:id/silme-durumu", validate(adminIdSchema), FirmaController.silmeDurumu);
router.post("/firmalar/:id/sil", validate(firmaSilSchema), FirmaController.sil);
router.post("/firmalar/:id/sil/geri-al", validate(adminIdSchema), FirmaController.silmeyiGeriAl);
router.get("/firmalar/:id/sifirlama-bilgisi", validate(adminIdSchema), FirmaController.sifirlamaBilgisi);
router.post("/firmalar/:id/sifirla", validate(firmaSilSchema), FirmaController.sifirla);
// Ayarlar › Servis şifresi ve seçerek veri silme (docs/VERI_SILME_SERVIS_YOL_HARITASI.md)
router.get("/firmalar/:id/servis-sifresi", validate(adminIdSchema), ServisAdminController.sifreDurumu);
router.post("/firmalar/:id/servis-sifresi/sifirla", validate(adminIdSchema), ServisAdminController.sifreSifirla);
router.get("/firmalar/:id/veri-silme/turler", validate(adminIdSchema), ServisAdminController.silmeTurleri);
router.get("/firmalar/:id/veri-silme/liste", validate(adminIdSchema), ServisAdminController.silmeListe);
router.get("/firmalar/:id/veri-silme/tumu", validate(adminIdSchema), ServisAdminController.silmeTumu);
router.get("/firmalar/:id/veri-silme/cari/:cariId", ServisAdminController.cariOzeti);
router.get("/firmalar/:id/veri-silme/gecmis", validate(adminIdSchema), ServisAdminController.gecmis);
router.post("/firmalar/:id/veri-silme", validate(adminIdSchema), ServisAdminController.sil);
router.get("/firmalar/:id/veri-silme/:silmeId", ServisAdminController.silmeDurumu);
router.post("/firmalar/:id/veri-silme/:silmeId/geri-yukle", ServisAdminController.geriYukle);
router.get("/firmalar/:id/veri-silme/:silmeId/silinenler", ServisAdminController.silinenler);
router.get("/firmalar/:id/devir-silme-kilidi", validate(adminIdSchema), ServisAdminController.devirKilidi);
router.post("/firmalar/:id/devir-silme-kilidi", validate(adminIdSchema), ServisAdminController.devirKilidiYaz);
router.get("/firmalar/:id", validate(adminIdSchema), FirmaController.getir);
router.put("/firmalar/:id", validate(firmaGuncelleSchema), FirmaController.guncelle);
router.put("/firmalar/:id/durum", validate(firmaDurumSchema), FirmaController.durum);
router.put("/firmalar/:id/dogrulama", validate(firmaDogrulamaSchema), FirmaController.dogrulama);
router.post("/firmalar/:id/db-test", validate(adminIdSchema), FirmaController.dbTest);
router.post("/firmalar/:id/masak-kontrol", validate(adminIdSchema), FirmaController.masakKontrol);
router.get("/firmalar/:id/lisanslar", validate(adminIdSchema), FirmaController.lisanslar);
router.post("/firmalar/:id/lisanslar", validate(lisansEkleSchema), FirmaController.lisansEkle);
router.put("/firmalar/:id/restoran-adi", validate(restoranAdiSchema), FirmaController.restoranAdi);
router.post("/firmalar/:id/lisanslar/:lisansId/kod", validate(lisansKodSchema), FirmaController.lisansKodu);
router.post("/firmalar/:id/lisanslar/:lisansId/iptal", validate(lisansIptalSchema), FirmaController.lisansIptal);
router.post("/firmalar/:id/lisanslar/:lisansId/aktivasyon-anahtari", validate(lisansIptalSchema), FirmaController.aktivasyonAnahtari);
router.get("/ayarlar", FirmaController.ayarlar);
router.get("/firmalar/:id/kurulum", validate(adminIdSchema), FirmaController.kurulumDurumu);
router.get("/firmalar/:id/kurulum/firma-dosyasi", validate(adminIdSchema), FirmaController.firmaDosyasi);
router.post("/firmalar/:id/kurulum/baglanti", validate(adminIdSchema), FirmaController.kurulumBaglantisi);
router.put("/firmalar/:id/hedef-surum", validate(hedefSurumSchema), FirmaController.hedefSurum);
router.get("/surumler", FirmaController.surumler);

// Dağıtım: test / canlı sürüm durumu, panelden güncelleme (docs/CANLI_TEST_AYRIMI_YOL_HARITASI.md)
router.get("/dagitim/ozet", DagitimController.ozet);
router.get("/dagitim", DagitimController.durum);
router.post("/dagitim", validate(dagitimBaslatSchema), DagitimController.baslat);
router.post("/dagitim/goruldu", DagitimController.goruldu);
router.get("/dagitim/:id/log", validate(dagitimIdSchema), DagitimController.log);
router.put("/surumler/:surum", validate(surumGuncelleSchema), FirmaController.surumGuncelle);
router.put("/ayarlar", validate(ayarKaydetSchema), FirmaController.ayarKaydet);

router.get("/kullanicilar", KullaniciController.tumu);
// Şifreler: liste şifresiz gelir; her gösterim işlem kaydına yazılır (K9)
router.get("/sifreler", validate(sifreListeSchema), SifreController.liste);
router.post("/sifreler/goster", validate(sifreGosterSchema), SifreController.goster);
router.put("/kullanicilar/:id", validate(kullaniciGuncelleSchema), KullaniciController.guncelle);
router.post("/kullanicilar/:id/sifre-sifirla", validate(adminIdSchema), KullaniciController.sifreSifirla);
router.get("/firmalar/:id/kullanicilar", validate(adminIdSchema), KullaniciController.firmaKullanicilari);
router.post("/firmalar/:id/kullanicilar", validate(kullaniciEkleSchema), KullaniciController.ekle);
router.post("/firmalar/:id/kullanicilar/ice-aktar", validate(adminIdSchema), KullaniciController.iceAktar);

// Eski programdan veri aktarımı (docs/VERITABANI_TASIMA_YOL_HARITASI.md)
aktarimRotalariniEkle(router);
// Yıl sonu devri (docs/DEVIR_YOL_HARITASI.md)
devirRotalariniEkle(router);

router.get("/moduller", ModulController.katalog);
router.put("/moduller/katalog", validate(modulKatalogSchema), ModulController.katalogEsitle);
router.get("/firmalar/:id/moduller", validate(adminIdSchema), ModulController.firmaAyari);
router.put("/firmalar/:id/moduller", validate(firmaModulSchema), ModulController.firmaAyariniYaz);

// Lisans ürün paketleri (docs/LISANS_URUN_PAKETLERI.md)
router.get("/paketler", PaketController.liste);
router.get("/paketler/firma-urunleri", PaketController.firmaUrunleri);
router.put("/paketler/ilk-icerik", validate(paketIlkIcerikSchema), PaketController.ilkIcerik);
router.put("/paketler/:kod", validate(paketYazSchema), PaketController.yaz);
router.post("/firmalar/:id/paket-onizleme", validate(paketOnizlemeSchema), PaketController.onizleme);

router.get("/izleme/cevrimici", IzlemeController.cevrimici);
router.get("/izleme/giris-log", validate(girisLogSchema), IzlemeController.girisLoglari);
router.get("/izleme/islem-log", validate(islemLogSchema), IzlemeController.islemLoglari);
router.post("/izleme/oturumlar/:sid/kapat", validate(oturumKapatSchema), IzlemeController.oturumuKapat);
router.post("/firmalar/:id/oturumlari-kapat", validate(adminIdSchema), IzlemeController.firmaOturumlariniKapat);
// Piyasa kaynak denetimi (docs/PIYASA_YOL_HARITASI.md "Kaynak denetimi")
piyasaDenetimRotalariniEkle(router);

// Destek: talepler + sistem kayıtları + bildirimler (docs/DESTEK_VE_BILDIRIM_YOL_HARITASI.md, 4)
router.get("/destek/ozet", DestekAdminController.ozet);
router.get("/destek/konular", validate(adminKonuListeSchema), DestekAdminController.konular);
router.get("/destek/konular/:id", validate(destekIdSchema), DestekAdminController.konu);
router.post("/destek/konular/:id/mesajlar", validate(adminMesajSchema), DestekAdminController.mesajYaz);
router.put("/destek/konular/:id", validate(adminKonuGuncelleSchema), DestekAdminController.konuGuncelle);
router.get("/destek/bildirimler", DestekAdminController.bildirimler);
router.get("/destek/hedefler", DestekAdminController.hedefSecenekleri);
router.get("/destek/ekip", DestekAdminController.ekip);
router.post("/destek/bildirimler", validate(bildirimOlusturSchema), DestekAdminController.bildirimOlustur);
router.put("/destek/bildirimler/:id", validate(bildirimGuncelleSchema), DestekAdminController.bildirimGuncelle);
router.post("/destek/bildirimler/:id/geri-cek", validate(destekIdSchema), DestekAdminController.bildirimGeriCek);
router.get("/destek/ek/:id", validate(destekIdSchema), DestekAdminController.ek);

// POS cihazı entegrasyonu (docs/POS_ENTEGRASYON_YOL_HARITASI.md, 3.5): merkezi ayarlar, firma modu, doğrulama, test konsolu
router.get("/pos/ayar", PosAdminController.ayarGetir);
router.put("/pos/ayar", PosAdminController.ayarKaydet);
router.get("/pos/dogrulama", PosAdminController.dogrulama);
router.put("/pos/dogrulama", PosAdminController.dogrulamaYaz);
router.get("/pos/log", PosAdminController.log);
router.post("/pos/kimlik-testi", PosAdminController.kimlikTesti);
router.get("/pos/firmalar", PosAdminController.konsolFirmalar);
router.get("/firmalar/:id/pos", validate(adminIdSchema), PosAdminController.firmaModu);
router.put("/firmalar/:id/pos", validate(adminIdSchema), PosAdminController.firmaModuYaz);
// Pano Entegrasyonu anahtarları (docs/PANO_API_YOL_HARITASI.md): firma başına pano listesi + anahtar üret/iptal/önbellek
router.get("/firmalar/:id/pano-anahtarlari", validate(adminIdSchema), PanoApiAdminController.liste);
router.post("/firmalar/:id/pano-anahtarlari/:panoId", validate(adminFirmaPanoSchema), PanoApiAdminController.uret);
router.delete("/firmalar/:id/pano-anahtarlari/:panoId", validate(adminFirmaPanoSchema), PanoApiAdminController.iptal);
router.put("/firmalar/:id/pano-anahtarlari/:panoId/onbellek", validate(adminFirmaPanoSchema), PanoApiAdminController.onbellek);
// Mobil cari erişimi (docs/MOBIL_CARI_YOL_HARITASI.md): firma başına mobil kullanıcı sınırı + kısa ad
router.get("/firmalar/:id/mobil", validate(adminIdSchema), MobilAdminController.ozet);
router.put("/firmalar/:id/mobil", validate(adminMobilSchema), MobilAdminController.yaz);
router.get("/firmalar/:id/mobil/kullanim", validate(adminIdSchema), MobilAdminController.kullanim);
router.get("/firmalar/:id/pos/terminaller", validate(adminIdSchema), PosAdminController.konsolTerminaller);
router.post("/firmalar/:id/pos/baglanti-testi", validate(adminIdSchema), PosAdminController.konsolBaglantiTesti);
router.post("/firmalar/:id/pos/deneme", validate(adminIdSchema), PosAdminController.konsolDeneme);
// adminIdSchema yalnızca :id'yi tanır ve diğer yol parametrelerini atar; bu yüzden :islemId'li uçlarda kullanılmaz (servis denetler)
router.get("/firmalar/:id/pos/deneme/:islemId", PosAdminController.konsolIslem);
router.post("/firmalar/:id/pos/deneme/:islemId/iptal", PosAdminController.konsolIptal);
router.post("/firmalar/:id/pos/deneme/:islemId/elle", PosAdminController.konsolElle);

// Bilinmeyen admin yolları ve tüm admin hataları burada biter (genel hata işleyicisine düşmez)
router.use((req, res, next) => next(ApiError.notFound("Endpoint bulunamadı.")));
router.use(adminHataIsleyici);

export default router;
