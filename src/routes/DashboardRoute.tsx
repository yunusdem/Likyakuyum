import { restoranAdi } from "../config/restoranBasligi";
import React from "react";
import { v4 as uuid } from "uuid";
import {
  IconToolsKitchen2,
  IconCoins,
  IconBuildingBank,
  IconChartLine,
  IconUsers,
  IconShieldLock,
  IconCreditCard,
  IconReportAnalytics,
  IconBarcode,
  IconFileTypePdf,
  IconBuildingStore,
  IconSettings,
  IconBuildingWarehouse,
  IconDeviceMobile,
} from "@tabler/icons-react";

//import custom type
import { MenuItemType } from "types/menuTypes";
import { raporLinki, raporlarMenusu } from "../services/raporService";

// Rapor maddeleri eski programın rapor klasörlerindeki yerlerinde durur (vezne / kasa / cari / yonetici / raporlar + MASAK);
// bu maddeler tek rapor sayfasını açar: /raporlar/<yol> (src/services/raporService.ts RAPOR_MENU).
const raporMenu = raporlarMenusu();

export const DashboardMenu: MenuItemType[] = [
  // A- Vezne İşlemleri
  {
    id: uuid(),
    key: "vezne", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    title: "A- Vezne / Kur",
    icon: <IconCoins size={18} />,
    children: [
      { id: uuid(), name: "A- Sarraf Fişi Kayıt", link: "vezne/sarraf-fisi-kayit" },
      { id: uuid(), name: "B- Sarraf Fişi Düzeltme", link: "vezne/sarraf-fisi-duzeltme" },
      { id: uuid(), name: "C- Perakende Fişi Kayıt", link: "vezne/perakende-fisi-kayit" },
      { id: uuid(), name: "D- Perakende Fişi Düzeltme", link: "vezne/perakende-fisi-duzeltme" },
      { id: uuid(), name: "E- Döviz Fişi Kayıt", link: "vezne/doviz-fisi-kayit" },
      { id: uuid(), name: "F- Döviz Fişi Düzeltme", link: "vezne/doviz-fisi-duzeltme" },
      { id: uuid(), name: "G- Vezne Transferi Kayıt", link: "vezne/transfer-kayit" },
      { id: uuid(), name: "H- Vezne Transferi Düzeltme", link: "vezne/transfer-duzeltme" },
      { id: uuid(), name: "I- Vezne Hareket Listesi", link: raporLinki("VEZHAR1") },
      { id: uuid(), name: "J- Vezne Hareket (Has)", link: raporLinki("VEZHAS1") },
      { id: uuid(), name: "K- Vezne Hareket (Altın)", link: raporLinki("VEZALT1") },
      { id: uuid(), name: "L- Fiş Aktarma", link: "vezne/fis-aktarma" },
      { id: uuid(), name: "M- Vezne Bakiye Raporu", link: raporLinki("VEZANL1") },
      { id: uuid(), name: "N- Vezne Bakiye Raporu Tarih Bazlı", link: raporLinki("VEZBAK1") },
      { id: uuid(), name: "O- Vezne Para Say", link: "vezne/para-say" },
      { id: uuid(), name: "Ö- Vezne İzleme", link: "vezne/izleme" },
      { id: uuid(), name: "P- Kur Kontrolü", link: raporLinki("KURKON2") },
      { id: uuid(), name: "Q- Kur Sapma Raporu", link: raporLinki("KURKON1") },
      // Hızlı Satış (docs/HIZLI_SATIS_YOL_HARITASI.md, H3): her modülde ayrı madde, firma bazında ayrı kapatılır
      { id: uuid(), name: "R- Hızlı Satış (Sarraf)", link: "hizli-satis/sarraf" },
      { id: uuid(), name: "S- Hızlı Satış (Döviz)", link: "hizli-satis/doviz" },
      { id: uuid(), name: "T- Anlık Fiyat Listesi", link: "kur/anlik-fiyat-listesi" },
      { id: uuid(), name: "U- Saklanan Fiyat Listesi", link: "kur/saklanan-fiyat-listesi" },
      { id: uuid(), name: "Ü- Pano", link: "kur/pano" },
      { id: uuid(), name: "V- Pano Tanımı", link: "kur/pano-tanimi" },
      { id: uuid(), name: "Y- Merkez Bankası Kurları", link: "kur/merkez-bankasi-kurlari" },
      { id: uuid(), name: "Z- Merkez Bankası Saklananlar", link: "kur/merkez-bankasi-saklananlar" },
      // Pano Entegrasyonu (docs/PANO_API_YOL_HARITASI.md): pano başına açık veri anahtarı, firma bazında açılır
      { id: uuid(), name: "W- Pano Entegrasyonu", link: "kur/pano-entegrasyonu" },
    ],
  },

  // B- Kasa İşlemleri
  {
    id: uuid(),
    key: "kasa", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    title: "B- Kasa İşlemleri",
    icon: <IconBuildingBank size={18} />,
    children: [
      { id: uuid(), name: "A- Hesap Kayıt", link: "kasa/hesap-kayit" },
      { id: uuid(), name: "B- Hesap Düzeltme", link: "kasa/hesap-duzeltme" },
      { id: uuid(), name: "C- Kasa Hareket Kayıt", link: "kasa/hareket-kayit" },
      { id: uuid(), name: "D- Kasa Hareket Düzeltme", link: "kasa/hareket-duzeltme" },
      { id: uuid(), name: "E- Kasa Defteri", link: raporLinki("KASDEF1") },
      { id: uuid(), name: "F- Kasa Hareket Listesi", link: raporLinki("KASHAR1") },
      { id: uuid(), name: "G- Hesap Ekstre", link: raporLinki("HESEKS1") },
      { id: uuid(), name: "H- Hesap Bakiye Raporu", link: raporLinki("HESBAK1") },
    ],
  },

  // C- Kur İşlemleri
  {
    id: uuid(),
    key: "kur", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    title: "C- Kur İşlemleri",
    icon: <IconChartLine size={18} />,
    children: [
      { id: uuid(), name: "A- Anlık Fiyat Listesi", link: "kur/anlik-fiyat-listesi" },
      { id: uuid(), name: "B- Saklanan Fiyat Listesi", link: "kur/saklanan-fiyat-listesi" },
      { id: uuid(), name: "C- Pano", link: "kur/pano" },
      { id: uuid(), name: "D- Pano Tanımı", link: "kur/pano-tanimi" },
      { id: uuid(), name: "E- Merkez Bankası Kurları", link: "kur/merkez-bankasi-kurlari" },
      { id: uuid(), name: "F- Merkez Bankası Saklananlar", link: "kur/merkez-bankasi-saklananlar" },
      // Pano Entegrasyonu (docs/PANO_API_YOL_HARITASI.md): pano başına açık veri anahtarı, firma bazında açılır
      { id: uuid(), name: "G- Pano Entegrasyonu", link: "kur/pano-entegrasyonu" },
    ],
  },

  // D- Cari İşlemler
  {
    id: uuid(),
    key: "cari", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    title: "D- Cari İşlemler",
    icon: <IconUsers size={18} />,
    children: [
      { id: uuid(), name: "A- Cari Kart Kayıt", link: "cari/kart-kayit" },
      { id: uuid(), name: "B- Cari Kart Düzeltme", link: "cari/kart-duzeltme" },
      { id: uuid(), name: "C- Cari Hareket Kayıt", link: "cari/hareket-kayit" },
      { id: uuid(), name: "D- Cari Hareket Düzeltme", link: "cari/hareket-duzeltme" },
      { id: uuid(), name: "E- Cari Emanet Dekont Kayıt", link: "cari/emanet-dekont" },
      { id: uuid(), name: "F- Cari Emanet Dekont Düzeltme", link: "cari/emanet-duzeltme" },
      { id: uuid(), name: "G- Cari Hareket Listesi", link: "cari/hareket-listesi" },
      { id: uuid(), name: "H- Cari Kart Listesi", link: "cari/kart-listesi" },
      { id: uuid(), name: "I- Detaylı Cari Kart Listesi", link: "cari/detayli-kart-listesi" },
      { id: uuid(), name: "J- Cari Ekstre", link: raporLinki("CAREKS1") },
      { id: uuid(), name: "K- Cari Bakiye Raporu", link: raporLinki("CARBAK1") },
      { id: uuid(), name: "L- Vadeli İşlem Listesi", link: raporLinki("VADISL1") },
    ],
  },

  // E- Yönetici İşlemleri
  {
    id: uuid(),
    key: "yonetici", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    title: "E- Yönetici İşlemleri",
    icon: <IconShieldLock size={18} />,
    children: [
      { id: uuid(), name: "A- Anlık Fiyat Listesi", link: "kur/anlik-fiyat-listesi" },
      { id: uuid(), name: "B- Vezne İzleme", link: "vezne/izleme" },
      { id: uuid(), name: "C- Barkod Fiyat", link: "etiket/barkod-basimi" },
      { id: uuid(), name: "D- Sarraf Fişi Kayıt", link: "vezne/genel-sarraf-fisi" },
      { id: uuid(), name: "E- Döviz Fişi Kayıt", link: "vezne/doviz-fisi" },
      { id: uuid(), name: "F- Perakende Fişi Kayıt", link: "vezne/perakende-fisi-kayit" },
      { id: uuid(), name: "G- Banka Hesap Hareketleri", link: "banka/hareketler" },
      { id: uuid(), name: "H- Cari Hareket Kayıt", link: "cari/hareket-kayit" },
      { id: uuid(), name: "I- e-Belge", link: "e-belge" },
      { id: uuid(), name: "J- Firma Son Durum Raporu", link: raporLinki("FIRSON1") },
      { id: uuid(), name: "K- Firma Varlıkları Raporu", link: raporLinki("FIRVAR1") },
      { id: uuid(), name: "L- Kâr / Zarar Faaliyet Analizi", link: raporLinki("KARZAR1") },
      { id: uuid(), name: "M- Long / Short Denge Analizi", link: raporLinki("LONSHO1") },
    ],
  },

  // F- Banka / POS İşlemleri
  {
    id: uuid(),
    key: "banka", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    title: "F- Banka / POS",
    icon: <IconCreditCard size={18} />,
    children: [
      { id: uuid(), name: "A- Banka Hesap Kartları", link: "banka/hesap-kartlari" },
      { id: uuid(), name: "B- POS Cihazı Tanımları", link: "banka/pos-tanimlari" },
      { id: uuid(), name: "C- Banka Hesap Hareketleri", link: "banka/hareketler" },
      { id: uuid(), name: "Banka Hesap Ekstresi", link: raporLinki("BNKEKS1") },
      // Vomsis açık bankacılık (docs/EBANKA_VOMSIS_YOL_HARITASI.md). Grup kodu başlıktan türer: "banka:#d-e-banka" (eski başlıkla
      // "banka:#f-e-banka" idi). Başlığı değiştirmeyin; değişirse Backend modul.service.ts API_MODULLERI["/ebanka"] listesine yeni kodu ekleyin.
      {
        id: uuid(),
        title: "D- e-Banka",
        children: [
          { id: uuid(), name: "A- Özet", link: "ebanka/ozet" },
          { id: uuid(), name: "B- Hesaplar", link: "ebanka/hesaplar" },
          { id: uuid(), name: "C- Hesap Hareketleri", link: "ebanka/hareketler" },
          // Kod linkten türer (banka:ebanka/mutabakat); ad değişebilir (docs/EBANKA_MUHASEBELESTIRME_YOL_HARITASI.md M4)
          { id: uuid(), name: "D- e-Banka Muhasebeleştirme", link: "ebanka/mutabakat" },
          { id: uuid(), name: "E- Ayarlar", link: "ebanka/ayarlar" },
          // Bekleyenler, POS Terminalleri ve Hareketleri, Sanal POS Tahsilat menüden kaldırıldı; sayfalar gizli durur (M1, App.tsx GizliSayfa)
        ],
      },
      // POS cihazı entegrasyonu (docs/POS_ENTEGRASYON_YOL_HARITASI.md): fiziksel cihaz tanımları ve cihazdan alınan tahsilatlar
      { id: uuid(), name: "E- POS Cihazları", link: "banka/pos-cihazlari" },
      { id: uuid(), name: "F- POS İşlemleri", link: "banka/pos-islemleri" },
    ],
  },

  // G- Raporlar
  {
    id: uuid(),
    key: "raporlar", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    title: "G- Raporlar",
    icon: <IconReportAnalytics size={18} />,
    // "raporlar" klasöründeki raporlar + açılır MASAK grubu; diğer klasörlerin raporları kendi işlem menülerinde (docs/raporlar-faz2.md)
    children: [
      ...raporMenu.raporlar.map(r => ({ id: uuid(), name: r.ad, link: r.link })),
      { id: uuid(), title: raporMenu.masakBaslik, children: raporMenu.masak.map(r => ({ id: uuid(), name: r.ad, link: r.link })) },
      ...raporMenu.son.map(r => ({ id: uuid(), name: r.ad, link: r.link })),
    ],
  },

  // H- e-Belge → e-Belge ana sayfası (eski "Belge / Fiş PDF" sayfası kaldırıldı)
  {
    id: uuid(),
    key: "ebelge", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    title: "H- e-Belge",
    icon: <IconFileTypePdf size={18} />,
    link: "e-belge",
  },

  // I- Etiket İşlemleri
  {
    id: uuid(),
    key: "etiket", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    title: "I- Etiket İşlemleri",
    icon: <IconBarcode size={18} />,
    children: [
      { id: uuid(), name: "A- Barkod Fiyat", link: "etiket/barkod-fiyat" },
      { id: uuid(), name: "B- Altın Ürün Barkodlama", link: "etiket/altin-urun-barkodlama" },
      { id: uuid(), name: "C- Altın Ürün Düzeltme", link: "etiket/altin-urun-duzeltme" },
      { id: uuid(), name: "D- Özel Ürün Barkodlama", link: "etiket/ozel-urun-barkodlama" },
      { id: uuid(), name: "E- Özel Ürün Düzeltme", link: "etiket/ozel-urun-duzeltme" },
      { id: uuid(), name: "F- Consinye Altın Ürün", link: "etiket/consinye-altin-urun" },
      { id: uuid(), name: "G- Consinye Özel Ürün", link: "etiket/consinye-ozel-urun" },
      { id: uuid(), name: "H- Altın Etiket Tasarımı", link: "etiket/altin-etiket-tasarimi" },
      { id: uuid(), name: "I- Özel Ürün Etiket Tasarımı", link: "etiket/ozel-urun-etiket-tasarimi" },
      { id: uuid(), name: "J- Barkodlu Ürün Sayım Fişi", link: "etiket/sayim-fisi" },
      { id: uuid(), name: "K- RFID Ürün Sayım Fişi", link: "etiket/rfid-sayim" },
      { id: uuid(), name: "L- Altın Ürün Stoğu", link: "etiket/altin-urun-stogu" },
      { id: uuid(), name: "M- Özel Ürün Stoğu", link: "etiket/ozel-urun-stogu" },
      { id: uuid(), name: "N- Barkodlu Altın Üretim Raporu", link: raporLinki("BALURE1") },
      { id: uuid(), name: "O- Barkodlu Altın Satış Raporu", link: raporLinki("BALSAT1") },
      { id: uuid(), name: "P- Barkodlu Altın Stok Raporu", link: raporLinki("BALSTK1") },
    ],
  },

  // J- Perakende İşlemleri
  {
    id: uuid(),
    key: "perakende", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    title: "J- Perakende İşlemleri",
    icon: <IconBuildingStore size={18} />,
    children: [
      { id: uuid(), name: "A- Perakende Fişi", link: "vezne/perakende-fisi-kayit" },
      { id: uuid(), name: "B- Perakende Fişi Düzeltme", link: "vezne/perakende-fisi-duzeltme" },
      { id: uuid(), name: "C- Vitrin Stok Takibi", link: "perakende/vitrin-stok" },
      { id: uuid(), name: "D- Barkodlu Altın Listesi", link: "perakende/barkodlu-altin-listesi" },
      { id: uuid(), name: "E- Barkodlu Özel Ürün Listesi", link: "perakende/barkodlu-ozel-urun-listesi" },
      { id: uuid(), name: "F- Satış Listesi", link: "perakende/satis-listesi" },
      { id: uuid(), name: "G- Hızlı Satış", link: "hizli-satis/perakende" },
    ],
  },

  // K- Ticari İşlemler: altın dışı ürün stoğu ve satış fişi (docs/TICARI_ISLEMLER_YOL_HARITASI.md). Sol menüde
  // Etiket / Perakende'den sonra G- olarak görünür (solMenuBirlesimi harfleri baştan dizer).
  {
    id: uuid(),
    key: "ticari", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    title: "K- Ticari İşlemler",
    icon: <IconBuildingWarehouse size={18} />,
    children: [
      { id: uuid(), name: "A- Satış Fişi", link: "ticari/satis-fisi" },
      { id: uuid(), name: "B- Satış Fişi Düzeltme", link: "ticari/satis-fisi-duzeltme" },
      { id: uuid(), name: "C- Satış Listesi", link: "ticari/satis-listesi" },
      { id: uuid(), name: "D- Stok Giriş Fişi", link: "ticari/stok-giris-fisi" },
      { id: uuid(), name: "E- Stok Giriş Listesi", link: "ticari/stok-giris-listesi" },
      { id: uuid(), name: "F- Stok Kartları", link: "ticari/stok-kartlari" },
      { id: uuid(), name: "G- Ürün Grupları", link: "ticari/urun-gruplari" },
      { id: uuid(), name: "H- Stok Durum Listesi", link: "ticari/stok-durum-listesi" },
      { id: uuid(), name: "I- Ürün Hareket Listesi", link: "ticari/urun-hareket-listesi" },
      { id: uuid(), name: "J- Stok Ayarları", link: "ticari/stok-ayarlari" },
      { id: uuid(), name: "K- Hızlı Satış", link: "hizli-satis/ticari" },
      // Fiyat Gör + Etiket (docs/TICARI_GERI_BILDIRIM_YOL_HARITASI.md İş 2, G3–G5): stok kartı için, Kuyum'un Barkod Fiyat'ından ayrı
      { id: uuid(), name: "L- Fiyat Gör", link: "ticari/fiyat-gor" },
      { id: uuid(), name: "M- Etiket", link: "ticari/etiket" },
      // Fiyat listeleri (İş 11, G6–G7)
      { id: uuid(), name: "N- Fiyat Listeleri", link: "ticari/fiyat-listeleri" },
      { id: uuid(), name: "O- Fiyat İşlemleri", link: "ticari/fiyat-islemleri" },
      { id: uuid(), name: "P- Kampanyalar", link: "ticari/kampanyalar" },
      // Satış iadesi (docs/TICARI_ADISYON_YOL_HARITASI.md, TA6)
      { id: uuid(), name: "Q- Satış İadesi", link: "ticari/iade-fisi" },
      { id: uuid(), name: "R- Vardiya (Kasa Açılış / Kapanış)", link: "ticari/vardiya" },
      { id: uuid(), name: "S- Gün Sonu Raporu", link: "ticari/gun-sonu" },
      { id: uuid(), name: "T- Sayım Fişi", link: "ticari/sayim-fisi" },
      { id: uuid(), name: "U- Fire / Zayi Fişi", link: "ticari/fire-fisi" },
      { id: uuid(), name: "V- Tedarikçiye İade", link: "ticari/tedarikci-iade" },
      { id: uuid(), name: "W- e-Faturadan Stok Girişi", link: "ticari/efatura-giris" },
      { id: uuid(), name: "X- Kâr Raporu", link: "ticari/kar-raporu" },
      { id: uuid(), name: "Y- SKT Yaklaşanlar", link: "ticari/skt-yaklasan" },
      { id: uuid(), name: "Z- Parçalama Fişi", link: "ticari/parcalama" },
    ],
  },

  // Restorant (docs/TICARI_ADISYON_YOL_HARITASI.md, TA19; 26.11.2026 kararları R1–R4): masa / garson / mutfak + restoranın stok ve kasa
  // ekranları. Ayrı ürün (Likya.Restorant, paket kodu "adisyon"). Başlık adı firmaya göre değişir (lisanstaki "Restorant başlık adı":
  // Kafe, Lokanta …; Sidebar). F–P maddeleri Ticari ekranlarını açar: yalnız Restorant lisanslı firmada Ticari başlığı hiç görünmez,
  // ikisi de açıksa ortak ekranlar iki başlıkta da bulunur (R2). Modül kodları "adisyon:<yol>" — Ticari'nin kodlarından ayrıdır.
  {
    id: uuid(),
    key: "adisyon", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    // Firmaya özel ad (R4): her okunuşta güncel ad (sol / üst menü, kullanıcı yetki ekranları); harfi birleşik menü yeniden dizer
    get title() { return `L- ${restoranAdi()}`; },
    icon: <IconToolsKitchen2 size={18} />,
    children: [
      { id: uuid(), name: "A- Masalar", link: "adisyon/masalar" },
      { id: uuid(), name: "B- Tanımlar", link: "adisyon/tanimlar" },
      { id: uuid(), name: "C- Ayarlar", link: "adisyon/ayarlar" },
      { id: uuid(), name: "D- Mutfak Ekranı", link: "adisyon/mutfak" },
      { id: uuid(), name: "E- Raporlar", link: "adisyon/raporlar" },
      { id: uuid(), name: "F- Stok Kartları", link: "ticari/stok-kartlari" },
      { id: uuid(), name: "G- Ürün Grupları", link: "ticari/urun-gruplari" },
      { id: uuid(), name: "H- Fiyat Listeleri", link: "ticari/fiyat-listeleri" },
      { id: uuid(), name: "I- Stok Giriş Fişi", link: "ticari/stok-giris-fisi" },
      { id: uuid(), name: "J- Stok Giriş Listesi", link: "ticari/stok-giris-listesi" },
      { id: uuid(), name: "K- Sayım Fişi", link: "ticari/sayim-fisi" },
      { id: uuid(), name: "L- Fire / Zayi Fişi", link: "ticari/fire-fisi" },
      { id: uuid(), name: "M- Satış İadesi", link: "ticari/iade-fisi" },
      { id: uuid(), name: "N- Vardiya (Kasa Açılış / Kapanış)", link: "ticari/vardiya" },
      { id: uuid(), name: "O- Gün Sonu Raporu", link: "ticari/gun-sonu" },
      { id: uuid(), name: "P- Kâr Raporu", link: "ticari/kar-raporu" },
    ],
  },

  // L- Ayarlar
  {
    id: uuid(),
    key: "ayarlar", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    title: "L- Ayarlar",
    icon: <IconSettings size={18} />,
    children: [
      { id: uuid(), name: "A- Ürün Tanımları", link: "ayarlar/urun-tanimlari" },
      { id: uuid(), name: "B- Banknot Tanımları", link: "ayarlar/banknot-tanimlari" },
      { id: uuid(), name: "C- İstatistik Tanımları", link: "ayarlar/istatistik-tanimlari" },
      { id: uuid(), name: "D- Vezne Tanımları", link: "ayarlar/vezne-tanimlari" },
      { id: uuid(), name: "E- Kullanıcı Tanımları", link: "ayarlar/kullanici-tanimlari" },
      { id: uuid(), name: "F- Yazıcı Tanımları", link: "ayarlar/yazici-tanimlari" },
      { id: uuid(), name: "G- Numaratörler", link: "ayarlar/numeratorler" },
      { id: uuid(), name: "H- İskonto Tanımları", link: "ayarlar/iskonto-tanimlari" },
      { id: uuid(), name: "I- Devir İşlemi", link: "ayarlar/devir-islemi" },
      { id: uuid(), name: "J- Servis İşlemleri", link: "ayarlar/servis-islemleri" },
      { id: uuid(), name: "K- MASAK Malvarlıkları Dondurulanlar", link: "ayarlar/masak-dondurulanlar" },
      { id: uuid(), name: "L- Firma Tanımları", link: "ayarlar/firma-tanimlari" },
      { id: uuid(), name: "M- GİB Sorgu Ayarları", link: "ayarlar/gib-sorgu" },
      { id: uuid(), name: "N- Belge Tasarımı", link: "ayarlar/belge-tasarimi" },
      { id: uuid(), name: "O- Hızlı Satış Düzeni", link: "ayarlar/hizli-satis-duzeni" },
    ],
  },

  // M- Mobil (docs/MOBIL_CARI_YOL_HARITASI.md, K11): carinin telefondan erişimi. Lisansta ayrı modül, her firmada KAPALI
  // başlar; kısıtsız firmada ve ERP paketinde de kapalı sayılır (modulKatalogu.ts ACIKCA_ACILAN).
  {
    id: uuid(),
    key: "mobil", // kalıcı modül kodu — değiştirmeyin (src/config/modulKatalogu.ts)
    title: "M- Mobil",
    icon: <IconDeviceMobile size={18} />,
    children: [
      { id: uuid(), name: "A- Mobil Emirler", link: "mobil/emirler" },
      { id: uuid(), name: "B- Mobil Kullanıcılar", link: "mobil/kullanicilar" },
      { id: uuid(), name: "C- Mobil Ayarları", link: "mobil/ayarlar" },
    ],
  },
];
