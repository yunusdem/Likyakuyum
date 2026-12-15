import React, { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { etkinEkran, siraliEkranVarMi } from "../../services/girisSirasiService";
import { yerlesimDuzenle } from "../../services/yerlesimService";
import { isCtrlNEvent, triggerGlobalNewRecord } from "../../utils/keyboardShortcuts";
import {
  IconArrowsMove,
  IconNumbers,
  IconPrinter,
  IconCash,
  IconChartBar,
  IconPackage,
  IconUserPlus,
  IconUserCheck,
  IconBuilding,
  IconUserCheck as IconUser,
  IconFileText,
  IconChartLine,
  IconDeviceTv,
  IconReceipt,
  IconBarcode,
  IconDiamond,
  IconCreditCard,
  IconBuildingStore,
  IconArrowsExchange,
} from "@tabler/icons-react";

export interface ERPToolbarProps {
  onNew?: () => void;
  onSave?: () => void;
  onSearch?: () => void;
  onDelete?: () => void;
  onFirst?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onLast?: () => void;
  onPrint?: () => void;
  onDirectPrint?: () => void;
  onSaveAndPrint?: () => void;
  onRefresh?: () => void;
  onClear?: () => void;
  onPreview?: () => void;
  onEdit?: () => void;
  onSelectUser?: () => void;
  onDetailSearch?: () => void;
  onFilter?: () => void;
  onDuplicate?: () => void;
  onHksSend?: () => void;
  onEDocument?: () => void;
  onConsolidatedDB?: () => void;
  disabled?: boolean;
  pageTitle?: React.ReactNode;
  pageIcon?: React.ReactNode;
  centerContent?: React.ReactNode;
  rightContent?: React.ReactNode;
  modeText?: React.ReactNode;
  hideNew?: boolean;
  hideSave?: boolean;
  saveDisabled?: boolean;
  hideSearch?: boolean;
  hideDelete?: boolean;
  deleteTitle?: string;
  deleteIcon?: React.ReactNode;
  onCancel?: () => void;
  cancelTitle?: string;
  cancelIcon?: React.ReactNode;
  onF2?: () => void;
  hideNavigation?: boolean;
  hidePrint?: boolean;
  hideBottomBar?: boolean;
  disableShortcuts?: boolean;
}

const ROUTE_PAGE_MAP: Record<string, { title: string; icon: React.ReactNode }> = {
  "/ayarlar/numeratorler": { title: "Numaratör Tanımları", icon: <IconNumbers size={20} /> },
  "/tanimlar/numeratorler": { title: "Numaratör Tanımları", icon: <IconNumbers size={20} /> },
  "/ayarlar/numaratorler": { title: "Numaratör Tanımları", icon: <IconNumbers size={20} /> },
  "/ayarlar/numarator-tanimlari": { title: "Numaratör Tanımları", icon: <IconNumbers size={20} /> },
  "/ayarlar/yazici-tanimlari": { title: "Yazıcı Tanımları", icon: <IconPrinter size={20} /> },
  "/tanimlar/yazici-tanimlari": { title: "Yazıcı Tanımları", icon: <IconPrinter size={20} /> },
  "/ayarlar/vezne-tanimlari": { title: "Vezne Tanımları", icon: <IconCash size={20} /> },
  "/tanimlar/vezne-tanimlari": { title: "Vezne Tanımları", icon: <IconCash size={20} /> },
  "/ayarlar/istatistik-tanimlari": { title: "İstatistik Tanımları", icon: <IconChartBar size={20} /> },
  "/tanimlar/istatistik-tanimlari": { title: "İstatistik Tanımları", icon: <IconChartBar size={20} /> },
  "/ayarlar/urun-tanimlari": { title: "Ürün Tanımları", icon: <IconPackage size={20} /> },
  "/tanimlar/urun-tanimlari": { title: "Ürün Tanımları", icon: <IconPackage size={20} /> },
  "/cari/kart-kayit": { title: "A- Cari Kart Kayıt", icon: <IconUserPlus size={20} /> },
  "/cari/kayit": { title: "A- Cari Kart Kayıt", icon: <IconUserPlus size={20} /> },
  "/cari/cari-kart-kayit": { title: "A- Cari Kart Kayıt", icon: <IconUserPlus size={20} /> },
  "/cari/kart-duzeltme": { title: "B- Cari Kart Düzeltme", icon: <IconUserCheck size={20} /> },
  "/cari/hareket-kayit": { title: "C- Cari Hareket Kayıt", icon: <IconCash size={20} /> },
  "/cari/hareket-duzeltme": { title: "D- Cari Hareket Düzeltme", icon: <IconCash size={20} /> },
  "/cari/emanet-dekont": { title: "E- Cari Emanet Dekont Kayıt", icon: <IconFileText size={20} /> },
  "/cari/emanet-kayit": { title: "E- Cari Emanet Dekont Kayıt", icon: <IconFileText size={20} /> },
  "/cari/emanet-dekont-kayit": { title: "E- Cari Emanet Dekont Kayıt", icon: <IconFileText size={20} /> },
  "/cari/emanet-duzeltme": { title: "F- Cari Emanet Dekont Düzeltme", icon: <IconFileText size={20} /> },
  "/cari/emanet-dekont-duzeltme": { title: "F- Cari Emanet Dekont Düzeltme", icon: <IconFileText size={20} /> },
  "/cari/hareket-listesi": { title: "G- Cari Hareket Listesi", icon: <IconFileText size={20} /> },
  "/cari/hareketler": { title: "G- Cari Hareket Listesi", icon: <IconFileText size={20} /> },
  "/cari/kart-listesi": { title: "H- Cari Kart Listesi", icon: <IconFileText size={20} /> },
  "/cari/listesi": { title: "H- Cari Kart Listesi", icon: <IconFileText size={20} /> },
  "/cari/cari-kart-listesi": { title: "H- Cari Kart Listesi", icon: <IconFileText size={20} /> },
  "/cari/detayli-kart-listesi": { title: "I- Detaylı Cari Kart Listesi", icon: <IconFileText size={20} /> },
  "/ayarlar/firma-tanimlari": { title: "Firma Tanımları", icon: <IconBuilding size={20} /> },
  "/ayarlar/gib-sorgu": { title: "GİB Sorgu Ayarları", icon: <IconBuilding size={20} /> },
  "/ayarlar/belge-tasarimi": { title: "Belge Tasarımı", icon: <IconBuilding size={20} /> },
  "/ayarlar/kullanici-tanimlari": { title: "Kullanıcı Tanımları", icon: <IconUser size={20} /> },
  "/kur/anlik-fiyat-listesi": { title: "A- Anlık Fiyat Listesi", icon: <IconChartLine size={20} /> },
  "/kur/saklanan-fiyat-listesi": { title: "B- Saklanan Fiyat Listesi", icon: <IconChartLine size={20} /> },
  "/kur/pano": { title: "C- Pano", icon: <IconDeviceTv size={20} /> },
  "/kur/pano-tanimi": { title: "D- Pano Tanımı", icon: <IconDeviceTv size={20} /> },
  "/kur/pano-entegrasyonu": { title: "Pano Entegrasyonu", icon: <IconDeviceTv size={20} /> },
  "/kur/merkez-bankasi-kurlari": { title: "V- Merkez Bankası Kurları", icon: <IconChartLine size={20} /> },
  "/kur/merkez-bankasi-saklananlar": { title: "Y- Merkez Bankası Saklananlar", icon: <IconChartLine size={20} /> },
  "/ayarlar/banknot-tanimlari": { title: "B- Banknot Tanımları", icon: <IconCash size={20} /> },
  "/tanimlar/banknot-tanimlari": { title: "B- Banknot Tanımları", icon: <IconCash size={20} /> },
  // A- Vezne İşlemleri (Tüm 16 Sayfa/Rapor)
  "/vezne/genel-sarraf-fisi": { title: "A- Sarraf Fişi Kayıt", icon: <IconReceipt size={20} /> },
  "/vezne/sarraf-fisi": { title: "A- Sarraf Fişi Kayıt", icon: <IconReceipt size={20} /> },
  "/vezne/sarraf-fisi-kayit": { title: "A- Sarraf Fişi Kayıt", icon: <IconReceipt size={20} /> },
  "/vezne/sarraf-fisi-duzeltme": { title: "B- Sarraf Fişi Düzeltme", icon: <IconReceipt size={20} /> },
  "/vezne/perakende-fisi": { title: "C- Perakende Fişi Kayıt", icon: <IconReceipt size={20} /> },
  "/vezne/perakende-fisi-kayit": { title: "C- Perakende Fişi Kayıt", icon: <IconReceipt size={20} /> },
  "/vezne/perakende-fisi-duzeltme": { title: "D- Perakende Fişi Düzeltme", icon: <IconReceipt size={20} /> },
  "/vezne/doviz-fisi": { title: "E- Döviz Fişi Kayıt", icon: <IconReceipt size={20} /> },
  "/vezne/doviz-fis": { title: "E- Döviz Fişi Kayıt", icon: <IconReceipt size={20} /> },
  "/vezne/doviz-fisi-kayit": { title: "E- Döviz Fişi Kayıt", icon: <IconReceipt size={20} /> },
  "/vezne/doviz-fisi-duzeltme": { title: "F- Döviz Fişi Düzeltme", icon: <IconReceipt size={20} /> },
  "/vezne/doviz-fis-duzeltme": { title: "F- Döviz Fişi Düzeltme", icon: <IconReceipt size={20} /> },
  "/vezne/transfer-kayit": { title: "G- Vezne Transferi Kayıt", icon: <IconCash size={20} /> },
  "/vezne/vezne-transferi-kayit": { title: "G- Vezne Transferi Kayıt", icon: <IconCash size={20} /> },
  "/vezne/transfer-duzeltme": { title: "H- Vezne Transferi Düzeltme", icon: <IconCash size={20} /> },
  "/vezne/vezne-transferi-duzeltme": { title: "H- Vezne Transferi Düzeltme", icon: <IconCash size={20} /> },
  "/vezne/vezne-transferi": { title: "G- Vezne Transferi Kayıt", icon: <IconCash size={20} /> },
  "/vezne/transfer": { title: "G- Vezne Transferi Kayıt", icon: <IconCash size={20} /> },
  "/vezne/hareket-listesi": { title: "I- Vezne Hareket Listesi", icon: <IconFileText size={20} /> },
  "/raporlar/vezne-hareket-has": { title: "J- Vezne Hareket (Has)", icon: <IconFileText size={20} /> },
  "/raporlar/vezne-hareket-altin": { title: "K- Vezne Hareket (Altın)", icon: <IconFileText size={20} /> },
  "/vezne/fis-aktarma": { title: "L- Fiş Aktarma", icon: <IconArrowsExchange size={20} /> },
  "/vezne/bakiye-raporu": { title: "M- Vezne Bakiye Raporu", icon: <IconChartBar size={20} /> },
  "/vezne/bakiye-raporu-tarih-bazli": { title: "N- Vezne Bakiye Raporu Tarih Bazlı", icon: <IconChartBar size={20} /> },
  "/vezne/para-say": { title: "O- Vezne Para Say", icon: <IconCash size={20} /> },
  "/vezne/izleme": { title: "Ö- Vezne İzleme", icon: <IconDeviceTv size={20} /> },
  "/vezne/vezne-izleme": { title: "Ö- Vezne İzleme", icon: <IconDeviceTv size={20} /> },
  "/kasa/hesap-kayit": { title: "A- Hesap Kayıt", icon: <IconBuilding size={20} /> },
  "/kasa/hesap-duzeltme": { title: "B- Hesap Düzeltme", icon: <IconBuilding size={20} /> },
  "/kasa/hareket-kayit": { title: "C- Kasa Hareket Kayıt", icon: <IconCash size={20} /> },
  "/kasa/hareket-duzeltme": { title: "D- Kasa Hareket Düzeltme", icon: <IconCash size={20} /> },
  "/kasa/kasa-hareket-kayit": { title: "C- Kasa Hareket Kayıt", icon: <IconCash size={20} /> },
  "/kasa/kasa-hareket-duzeltme": { title: "D- Kasa Hareket Düzeltme", icon: <IconCash size={20} /> },
  "/banka/hesap-kartlari": { title: "A- Banka Hesap Kartları", icon: <IconCreditCard size={20} /> },
  "/banka/hesap-karti": { title: "A- Banka Hesap Kartları", icon: <IconCreditCard size={20} /> },
  "/banka/pos-tanimlari": { title: "B- POS Cihazı Tanımları", icon: <IconCreditCard size={20} /> },
  "/banka/hareketler": { title: "C- Banka Hesap Hareketleri", icon: <IconCreditCard size={20} /> },
  "/banka/hesap-hareketleri": { title: "C- Banka Hesap Hareketleri", icon: <IconCreditCard size={20} /> },
  "/perakende/perakende-fisi-kayit": { title: "A- Perakende Fişi", icon: <IconReceipt size={20} /> },
  "/perakende/perakende-fisi-duzeltme": { title: "B- Perakende Fişi Düzeltme", icon: <IconReceipt size={20} /> },
  "/perakende/vitrin-stok": { title: "C- Vitrin Stok Takibi", icon: <IconBuilding size={20} /> },
  "/perakende/vitrin-stok-takibi": { title: "C- Vitrin Stok Takibi", icon: <IconBuilding size={20} /> },
  "/perakende/barkodlu-altin-listesi": { title: "D- Barkodlu Altın Listesi", icon: <IconBarcode size={20} /> },
  "/perakende/altin-listesi": { title: "D- Barkodlu Altın Listesi", icon: <IconBarcode size={20} /> },
  "/perakende/barkodlu-ozel-urun-listesi": { title: "E- Barkodlu Özel Ürün Listesi", icon: <IconDiamond size={20} /> },
  "/perakende/ozel-urun-listesi": { title: "E- Barkodlu Özel Ürün Listesi", icon: <IconDiamond size={20} /> },
  "/perakende/satis-listesi": { title: "F- Satış Listesi", icon: <IconReceipt size={20} /> },
  "/perakende/satis": { title: "A- Perakende Fişi", icon: <IconReceipt size={20} /> },
  "/perakende/liste": { title: "F- Satış Listesi", icon: <IconReceipt size={20} /> },
  "/etiket/barkod-fiyat": { title: "A- Barkod Fiyat", icon: <IconBarcode size={20} /> },
  "/etiket/barkod-basimi": { title: "A- Barkod Fiyat", icon: <IconBarcode size={20} /> },
  "/etiket/altin-urun-barkodlama": { title: "B- Altın Ürün Barkodlama", icon: <IconDiamond size={20} /> },
  "/etiket/altin-urun-duzeltme": { title: "C- Altın Ürün Düzeltme", icon: <IconDiamond size={20} /> },
  "/etiket/ozel-urun-barkodlama": { title: "D- Özel Ürün Barkodlama", icon: <IconDiamond size={20} /> },
  "/etiket/ozel-urun-duzeltme": { title: "E- Özel Ürün Düzeltme", icon: <IconDiamond size={20} /> },
  "/etiket/consinye-altin-urun": { title: "F- Consinye Altın Ürün", icon: <IconBuildingStore size={20} /> },
  "/etiket/konsinye-altin-urun": { title: "F- Consinye Altın Ürün", icon: <IconBuildingStore size={20} /> },
  "/etiket/consinye-ozel-urun": { title: "G- Consinye Özel Ürün", icon: <IconBuildingStore size={20} /> },
  "/etiket/konsinye-ozel-urun": { title: "G- Consinye Özel Ürün", icon: <IconBuildingStore size={20} /> },
  "/etiket/altin-etiket-tasarimi": { title: "H- Altın Etiket Tasarımı", icon: <IconBarcode size={20} /> },
  "/etiket/ozel-urun-etiket-tasarimi": { title: "I- Özel Ürün Etiket Tasarımı", icon: <IconBarcode size={20} /> },
  "/etiket/sayim-fisi": { title: "J- Barkodlu Ürün Sayım Fişi", icon: <IconBarcode size={20} /> },
  "/etiket/barkodlu-sayim-fisi": { title: "J- Barkodlu Ürün Sayım Fişi", icon: <IconBarcode size={20} /> },
  "/etiket/altin-urun-stogu": { title: "L- Altın Ürün Stoğu", icon: <IconDiamond size={20} /> },
  "/etiket/ozel-urun-stogu": { title: "M- Özel Ürün Stoğu", icon: <IconDiamond size={20} /> },
  "/yonetici/ozet": { title: "A- Yönetici Özeti", icon: <IconChartLine size={20} /> },
  "/yonetici/yetkilendirme": { title: "B- Kullanıcı Yetkilendirme", icon: <IconUser size={20} /> },
  "/yonetici/fiyat-belirleme": { title: "C- Fiyat / Marj Belirleme", icon: <IconChartLine size={20} /> },
  "/yonetici/loglar": { title: "D- Sistem Günlükleri (Loglar)", icon: <IconFileText size={20} /> },
  "/yonetici/onaylar": { title: "E- Onay Bekleyen İşlemler", icon: <IconFileText size={20} /> },
};

export const ERPToolbar: React.FC<ERPToolbarProps> = ({
  onNew,
  onSave,
  onSearch,
  onDelete,
  onFirst,
  onPrev,
  onNext,
  onLast,
  onPrint,
  onDirectPrint,
  onSaveAndPrint,
  onRefresh,
  onClear,
  onPreview,
  onEdit,
  onSelectUser,
  onDetailSearch,
  onFilter,
  onDuplicate,
  onHksSend,
  onEDocument,
  onConsolidatedDB,
  disabled = false,
  pageTitle,
  pageIcon,
  centerContent,
  rightContent,
  modeText,
  hideNew,
  hideSave,
  saveDisabled = false,
  hideSearch,
  hideDelete,
  deleteTitle,
  deleteIcon,
  onCancel,
  cancelTitle,
  cancelIcon,
  onF2,
  hideNavigation,
  hidePrint,
  hideBottomBar = false,
  disableShortcuts = false,
}) => {
  const location = useLocation();
  const routeMatch = ROUTE_PAGE_MAP[location.pathname];

  // Sayfada giriş sırası ayarlanabilen bir ekran varsa "Giriş Sırası" düğmesi görünür (docs/FIRMA_OZEL_AYARLAR_YOL_HARITASI.md)
  const [siraliEkranVar, setSiraliEkranVar] = useState(false);
  useEffect(() => {
    const bak = siraliEkranVarMi;
    if (bak()) {
      setSiraliEkranVar(true);
      return;
    }
    setSiraliEkranVar(false);
    const gozcu = new MutationObserver(() => {
      if (bak()) {
        setSiraliEkranVar(true);
        gozcu.disconnect();
      }
    });
    gozcu.observe(document.body, { childList: true, subtree: true });
    return () => gozcu.disconnect();
  }, [location.pathname]);
  const finalTitle = pageTitle || routeMatch?.title || "";
  const finalIcon = pageIcon || routeMatch?.icon || <IconFileText size={20} />;

  // Sayfa türü tespitleri
  const isDuzeltmePage =
    location.pathname.includes("-duzeltme") ||
    location.pathname.includes("/duzeltme") ||
    location.pathname.includes("duzeltme");

  // Hem Kayıt hem de Düzeltme olarak 2 AYRI sayfası bulunan modüllerin KAYIT sayfaları
  const isDualKayitPage =
    // Cari Kart (Kayıt: /cari/kart-kayit, /cari/kayit vs Düzeltme: /cari/kart-duzeltme)
    (location.pathname.includes("/cari/kart-kayit") || location.pathname.includes("/cari/kayit") || location.pathname === "/cari/cari-kart-kayit") ||
    // Cari Hareket (Kayıt: /cari/hareket-kayit vs Düzeltme: /cari/hareket-duzeltme)
    location.pathname.includes("/cari/hareket-kayit") ||
    // Cari Emanet Dekont (Kayıt: /cari/emanet-dekont, /cari/emanet-kayit vs Düzeltme: /cari/emanet-duzeltme)
    (location.pathname.includes("/cari/emanet") && !location.pathname.includes("duzeltme")) ||
    // Döviz Fişi (Kayıt: /vezne/doviz-fisi vs Düzeltme: /vezne/doviz-fisi-duzeltme)
    (location.pathname.includes("doviz-fisi") && !location.pathname.includes("duzeltme")) ||
    (location.pathname.includes("doviz-fis") && !location.pathname.includes("duzeltme")) ||
    // Sarraf Fişi (Kayıt: /vezne/genel-sarraf-fisi, /vezne/sarraf-fisi vs Düzeltme: /vezne/sarraf-fisi-duzeltme)
    (location.pathname.includes("sarraf-fisi") && !location.pathname.includes("duzeltme")) ||
    (location.pathname.includes("genel-sarraf-fisi") && !location.pathname.includes("duzeltme")) ||
    // Perakende Fişi (Kayıt: /vezne/perakende-fisi, /vezne/perakende-fisi-kayit vs Düzeltme: /vezne/perakende-fisi-duzeltme)
    (location.pathname.includes("perakende") && !location.pathname.includes("duzeltme")) ||
    // Vezne Transferi (Kayıt: /vezne/transfer-kayit vs Düzeltme: /vezne/transfer-duzeltme)
    (location.pathname.includes("transfer") && !location.pathname.includes("duzeltme")) ||
    // Kasa Hesap (Kayıt: /kasa/hesap-kayit vs Düzeltme: /kasa/hesap-duzeltme)
    location.pathname.includes("/kasa/hesap-kayit") ||
    // Kasa Hareket (Kayıt: /kasa/hareket-kayit vs Düzeltme: /kasa/hareket-duzeltme)
    location.pathname.includes("/kasa/hareket-kayit");

  // Yeni Kayıt Butonu (Düzeltme sayfalarında asla gözükmez)
  const shouldShowNew = hideNew !== undefined ? !hideNew : !isDuzeltmePage;

  // Kaydet Butonu
  const shouldShowSave = hideSave !== undefined ? !hideSave : true;

  // Dürbün (Arama): Dual kayıt sayfalarında ASLA gözükmez.
  // Tekil sayfalarda (örneğin Yazıcı Tanımları, Ürün Tanımları) veya Düzeltme sayfalarında ise onSearch varsa gözükür.
  const shouldShowSearch = hideSearch !== undefined
    ? !hideSearch
    : (!isDualKayitPage && Boolean(onSearch));

  // Sil Butonu: Dual kayıt sayfalarında ASLA gözükmez.
  // Tekil sayfalarda veya Düzeltme sayfalarında onDelete varsa gözükür.
  const shouldShowDelete = hideDelete !== undefined
    ? !hideDelete
    : (!isDualKayitPage && Boolean(onDelete));

  // Gezinme Butonları (İlk, Önceki, Sonraki, Son): Dual kayıt sayfalarında ASLA gözükmez.
  // Tekil sayfalarda veya Düzeltme sayfalarında yön handler'ları varsa gözükür.
  const shouldShowNavigation = hideNavigation !== undefined
    ? !hideNavigation
    : (!isDualKayitPage && Boolean(onFirst || onPrev || onNext || onLast));

  const displayModeText =
    modeText !== undefined
      ? modeText
      : isDualKayitPage
      ? "Yeni Kayıt Modu"
      : isDuzeltmePage
      ? "Düzeltme Modu"
      : null;

  // Global ERP keyboard shortcuts handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (disabled || disableShortcuts) return;

      const isCtrlN = isCtrlNEvent(e);
      if (isCtrlN) {
        if (shouldShowNew) {
          e.preventDefault();
          e.stopPropagation();
          if (onNew) onNew();
          else if (onClear) onClear();
          else defaultHandler("Yeni Kayıt");
        }
        return;
      }

      if (e.key === "F1") {
        if (shouldShowSave && !saveDisabled && onSave) {
          e.preventDefault();
          onSave();
        }
      } else if (e.key === "F2") {
        if (onF2) {
          e.preventDefault();
          onF2();
        } else if (shouldShowDelete && onDelete) {
          e.preventDefault();
          onDelete();
        }
      } else if (e.key === "F3") {
        if (shouldShowSearch && onSearch) {
          e.preventDefault();
          onSearch();
        }
      } else if (e.key === "F4") {
        if (shouldShowSearch && onSearch) {
          e.preventDefault();
          onSearch();
        } else if (shouldShowNew && onNew) {
          e.preventDefault();
          onNew();
        } else if (shouldShowNew && onClear) {
          e.preventDefault();
          onClear();
        }
      } else if (e.key === "F5") {
        if (onRefresh) {
          e.preventDefault();
          onRefresh();
        }
      } else if (e.key === "F9") {
        if (onDirectPrint) {
          e.preventDefault();
          onDirectPrint();
        } else if (!hidePrint && onPrint) {
          e.preventDefault();
          onPrint();
        }
      } else if (e.key === "F10") {
        if (onSaveAndPrint) {
          e.preventDefault();
          onSaveAndPrint();
        } else if (!hidePrint && onPrint) {
          e.preventDefault();
          onPrint();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [onSave, onDelete, onF2, onSearch, onNew, onClear, onRefresh, onPrint, onDirectPrint, onSaveAndPrint, hidePrint, disabled, disableShortcuts, shouldShowSearch, shouldShowDelete, shouldShowNew, shouldShowSave, saveDisabled]);

  // Kayıt gezinti kısayolları (tüm sayfalarda aktif): Ctrl+PageUp (İlk), PageUp (Önceki), PageDown (Sonraki), Ctrl+PageDown (Son)
  useEffect(() => {
    if (disabled || !shouldShowNavigation) return;
    const handleNavKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "PageUp" && e.key !== "PageDown") return;
      // Açık bir modal varsa gezintiyi engelle
      if (document.querySelector(".modal.show")) return;
      if (e.altKey || e.shiftKey) return;

      if (e.key === "PageUp") {
        if (e.ctrlKey || e.metaKey) {
          if (onFirst) {
            e.preventDefault();
            e.stopPropagation();
            onFirst();
          }
        } else if (onPrev) {
          e.preventDefault();
          e.stopPropagation();
          onPrev();
        }
      } else if (e.key === "PageDown") {
        if (e.ctrlKey || e.metaKey) {
          if (onLast) {
            e.preventDefault();
            e.stopPropagation();
            onLast();
          }
        } else if (onNext) {
          e.preventDefault();
          e.stopPropagation();
          onNext();
        }
      }
    };
    window.addEventListener("keydown", handleNavKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleNavKeyDown, { capture: true });
  }, [disabled, shouldShowNavigation, onFirst, onPrev, onNext, onLast]);

  const defaultHandler = (actionName: string) => {
    if (actionName === "Yeni Kayıt") {
      triggerGlobalNewRecord();
      return;
    }
    if (actionName === "Ara/Bul") {
      const searchInput = document.querySelector<HTMLInputElement>(
        "input[type='search'], input[placeholder*='ara' i], input[placeholder*='Ara' i]"
      );
      if (searchInput) {
        searchInput.focus();
        searchInput.select();
        return;
      }
    }
    if (actionName === "Yazdır") {
      window.print();
      return;
    }
  };

  return (
    <div className="erp-action-toolbar-wrapper mb-2 p-1.5 d-flex align-items-center justify-content-between flex-wrap gap-1 bg-white border rounded shadow-2xs">
      {/* Sol Toolbar Buton Grubu - Sıfır Sayfa Titremesi / Sıfır Kayma */}
      <div className="d-flex align-items-center flex-wrap erp-toolbar-strip gap-1">
        {/* 1. Yeni Kayıt (Ctrl+N) - Boş Belge & Üst Köşesinde Artı (+) İkonu */}
        {shouldShowNew && (
          <button
            type="button"
            disabled={disabled}
            onClick={onNew || onClear || (() => defaultHandler("Yeni Kayıt"))}
            className="erp-tb-btn"
            title="Yeni Kayıt (Ctrl+N)"
            aria-label="Yeni Kayıt (Ctrl+N)"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              {/* Boş Beyaz Belge Gövdesi */}
              <path
                d="M4 4.5C4 3.67 4.67 3 5.5 3H12.5L17.5 8V20.5C17.5 21.33 16.83 22 16 22H5.5C4.67 22 4 21.33 4 20.5V4.5Z"
                fill="#ffffff"
                stroke="#475569"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              {/* Belge Katlanmış Köşesi */}
              <path
                d="M12.5 3V8H17.5"
                fill="#e2e8f0"
                stroke="#475569"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              {/* Üst Kenar / Köşedeki Yeşil Kare Artı (+) Rozeti */}
              <rect
                x="12.5"
                y="1.5"
                width="10"
                height="10"
                rx="2.5"
                fill="#22c55e"
                stroke="#ffffff"
                strokeWidth="1.4"
              />
              {/* Kalın Beyaz Artı (+) */}
              <line x1="17.5" y1="3.8" x2="17.5" y2="9.2" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
              <line x1="14.8" y1="6.5" x2="20.2" y2="6.5" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </button>
        )}

        {/* 2. Kaydet (F1) */}
        {shouldShowSave && (
          <button
            type="button"
            disabled={disabled || saveDisabled}
            onClick={saveDisabled ? undefined : (onSave || (() => defaultHandler("Kaydet")))}
            className="erp-tb-btn"
            style={saveDisabled ? { opacity: 0.45, cursor: "not-allowed" } : undefined}
            title={saveDisabled ? "Bu fiş değiştirilemez (Kaydet pasif)" : "Kaydet (F1)"}
            aria-label="Kaydet"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              {/* Floppy Body (Blue) */}
              <path
                d="M4 3H17L20 6V20C20 20.55 19.55 21 19 21H5C4.45 21 4 20.55 4 20V3Z"
                fill="#2563eb"
                stroke="#1d4ed8"
                strokeWidth="1.2"
              />
              {/* Top White Metal Shutter */}
              <rect x="7" y="3.5" width="9" height="7" rx="0.5" fill="#f8fafc" stroke="#94a3b8" strokeWidth="0.8" />
              <rect x="12" y="5" width="2.5" height="4" rx="0.3" fill="#2563eb" />
              {/* Bottom White Label */}
              <rect x="6.5" y="13" width="11" height="7.5" rx="0.5" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.8" />
              <line x1="8" y1="15.5" x2="16" y2="15.5" stroke="#94a3b8" strokeWidth="1" strokeLinecap="round" />
              <line x1="8" y1="18" x2="14" y2="18" stroke="#94a3b8" strokeWidth="1" strokeLinecap="round" />
            </svg>
          </button>
        )}

        {/* 3. Sil (F2) / İptal Et - Kaydetin hemen sağında */}
        {shouldShowDelete && (
          <button
            type="button"
            disabled={disabled}
            onClick={onDelete || (() => defaultHandler("Sil"))}
            className="erp-tb-btn"
            title={deleteTitle || "Sil (F2)"}
            aria-label={deleteTitle || "Sil"}
          >
            {deleteIcon || (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                {/* Trash Lid */}
                <path d="M3 6H21" stroke="#dc2626" strokeWidth="2" strokeLinecap="round" />
                <path d="M8 6V4C8 3.44772 8.44772 3 9 3H15C15.5523 3 16 3.44772 16 4V6" stroke="#dc2626" strokeWidth="1.8" strokeLinecap="round" />
                {/* Trash Can Body (Red Fill) */}
                <path d="M19 6L18 20C18 20.5523 17.5523 21 17 21H7C6.44772 21 6 20.5523 6 20L5 6" fill="#fee2e2" stroke="#dc2626" strokeWidth="1.8" />
                {/* Vertical Inner Lines */}
                <line x1="10" y1="10" x2="10" y2="17" stroke="#dc2626" strokeWidth="1.5" strokeLinecap="round" />
                <line x1="14" y1="10" x2="14" y2="17" stroke="#dc2626" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            )}
          </button>
        )}

        {/* 3b. Opsiyonel İptal Et butonu - Sil ikonunun hemen sağında */}
        {onCancel && !hideDelete && (
          <button
            type="button"
            disabled={disabled}
            onClick={onCancel}
            className="erp-tb-btn"
            title={cancelTitle || "İptal Et"}
            aria-label={cancelTitle || "İptal Et"}
          >
            {cancelIcon}
          </button>
        )}

        {/* 4. Ara / Bul (Dürbün - F4/F3) */}
        {shouldShowSearch && (
          <button
            type="button"
            disabled={disabled}
            onClick={
              onSearch ||
              (() => {
                const searchInput = document.querySelector<HTMLInputElement>(
                  "input[type='search'], input[placeholder*='ara' i], input[placeholder*='Ara' i]"
                );
                if (searchInput) {
                  searchInput.focus();
                  searchInput.select();
                }
              })
            }
            className="erp-tb-btn"
            title="Ara / Bul (Dürbün - F3)"
            aria-label="Ara / Bul"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              {/* Sol ve Sağ Üst Göz Mercekleri */}
              <rect x="3.5" y="3" width="5" height="3" rx="1" fill="#1e293b" stroke="#000000" strokeWidth="0.5" />
              <rect x="15.5" y="3" width="5" height="3" rx="1" fill="#1e293b" stroke="#000000" strokeWidth="0.5" />

              {/* Sol Dürbün Gövdesi */}
              <path d="M4 6H8L10 16.5H2.5L4 6Z" fill="#0f172a" stroke="#000000" strokeWidth="0.8" />
              <ellipse cx="6.2" cy="17.2" rx="4" ry="2.2" fill="#000000" />
              <ellipse cx="6.2" cy="17.2" rx="2.6" ry="1.2" fill="#38bdf8" fillOpacity="0.45" />

              {/* Sağ Dürbün Gövdesi */}
              <path d="M16 6H20L21.5 16.5H14L16 6Z" fill="#0f172a" stroke="#000000" strokeWidth="0.8" />
              <ellipse cx="17.8" cy="17.2" rx="4" ry="2.2" fill="#000000" />
              <ellipse cx="17.8" cy="17.2" rx="2.6" ry="1.2" fill="#38bdf8" fillOpacity="0.45" />

              {/* Orta Bağlantı Köprüsü ve Netlik Ayar Tekerleği */}
              <rect x="8" y="7.5" width="8" height="2.5" rx="0.5" fill="#334155" />
              <rect x="10.5" y="5.5" width="3" height="6.5" rx="1" fill="#64748b" stroke="#000000" strokeWidth="0.5" />
              <line x1="11" y1="8" x2="13" y2="8" stroke="#cbd5e1" strokeWidth="0.8" />
              <rect x="8" y="12" width="8" height="2" fill="#1e293b" />
            </svg>
          </button>
        )}

        {shouldShowNavigation && (
          <>
            <span className="erp-tb-divider" />

            {/* 5. İlk Kayıt (|◀) */}
            <button
              type="button"
              disabled={disabled}
              onClick={onFirst || (() => defaultHandler("İlk Kayıt"))}
              className="erp-tb-btn"
              title="İlk Kayıt (Ctrl+PageUp)"
              aria-label="İlk Kayıt"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="#000000">
                <rect x="4" y="4" width="3" height="16" rx="0.5" />
                <polygon points="20,4 20,20 8,12" />
              </svg>
            </button>

            {/* 6. Önceki Kayıt (◀) */}
            <button
              type="button"
              disabled={disabled}
              onClick={onPrev || (() => defaultHandler("Önceki Kayıt"))}
              className="erp-tb-btn"
              title="Önceki Kayıt (PageUp)"
              aria-label="Önceki Kayıt"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="#000000">
                <polygon points="18,4 18,20 6,12" />
              </svg>
            </button>

            {/* Sonraki Kayıt (▶) */}
            <button
              type="button"
              disabled={disabled}
              onClick={onNext || (() => defaultHandler("Sonraki Kayıt"))}
              className="erp-tb-btn"
              title="Sonraki Kayıt (PageDown)"
              aria-label="Sonraki Kayıt"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="#000000">
                <polygon points="6,4 6,20 18,12" />
              </svg>
            </button>

            {/* 7. Son Kayıt (▶|) */}
            <button
              type="button"
              disabled={disabled}
              onClick={onLast || (() => defaultHandler("Son Kayıt"))}
              className="erp-tb-btn"
              title="Son Kayıt (Ctrl+PageDown)"
              aria-label="Son Kayıt"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="#000000">
                <polygon points="4,4 4,20 16,12" />
                <rect x="17" y="4" width="3" height="16" rx="0.5" />
              </svg>
            </button>
          </>
        )}

        {!hidePrint && (
          <>
            <span className="erp-tb-divider" />

            {/* Fiş Yazdır / Önizleme (F9) - Sayfada tek yazdırma ikonu (önizlemeli ve yazıcı seçimli) */}
            {(onPreview || onPrint || onDirectPrint || onSaveAndPrint) && (
              <button
                type="button"
                disabled={disabled}
                onClick={onPreview || onPrint || onDirectPrint || onSaveAndPrint}
                className="erp-tb-btn"
                title="Fiş Yazdır / Önizleme (F9)"
                aria-label="Fiş Yazdır / Önizleme (F9)"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 9V3h12v6" />
                  <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                  <rect x="6" y="14" width="12" height="8" rx="0.5" fill="#eff6ff" stroke="#2563eb" strokeWidth="1.8" />
                  <line x1="9" y1="17" x2="15" y2="17" />
                  <line x1="9" y1="19.5" x2="13" y2="19.5" />
                </svg>
              </button>
            )}
          </>
        )}
      </div>

      {/* Ortadaki Sayfa İkonu ve Başlığı */}
      {finalTitle && (
        <div className="d-flex align-items-center gap-1.5 erp-toolbar-title-box flex-shrink-0 ms-0 ms-sm-2 my-1 my-sm-0">
          <span className="erp-tb-divider d-none d-sm-inline-block" style={{ height: "20px", margin: "0 6px 0 0" }} />
          {finalIcon && (
            <span className="text-primary d-inline-flex align-items-center">
              {finalIcon}
            </span>
          )}
          <span className="fw-bold text-dark fs-6 text-nowrap" style={{ letterSpacing: "-0.2px" }}>
            {finalTitle}
          </span>
        </div>
      )}

      {/* Sol ve Sağ Grupların Tam Ortasındaki İçerik */}
      {centerContent && (
        <div className="d-flex align-items-center justify-content-center flex-grow-1 px-2 mx-auto erp-toolbar-center-content" style={{ minWidth: 0 }}>
          {centerContent}
        </div>
      )}

      {/* Sağ Toolbar Grubu: Custom RightContent + Yenile */}
      <div className="d-flex align-items-center gap-2 ms-auto">
        {rightContent}
        {siraliEkranVar && (
          <button
            type="button"
            onClick={() => {
              const ekran = etkinEkran();
              if (ekran) yerlesimDuzenle(ekran);
            }}
            className="erp-tb-btn erp-tb-btn-secondary"
            title="Yerleşimi Düzenle (kutuları sürükleyerek yerini değiştirin)"
            aria-label="Yerleşimi Düzenle"
          >
            <IconArrowsMove size={17} color="#475569" />
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={onRefresh || (() => window.location.reload())}
          className="erp-tb-btn erp-tb-btn-secondary"
          title={disableShortcuts ? "Yenile" : "Yenile (F5)"}
          aria-label="Yenile"
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 11A8.1 8.1 0 0 0 4.5 9M4 5v4h4" />
            <path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4" />
          </svg>
        </button>
      </div>
    </div>
  );
};

export default ERPToolbar;
