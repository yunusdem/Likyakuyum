import React, { useEffect, useState } from "react";
import { Routes, Route, Outlet, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Button } from "react-bootstrap";
import { IconArrowsExchange, IconFilePlus, IconLogout } from "@tabler/icons-react";
import Header from "layouts/header/Header";
import Sidebar from "layouts/Sidebar";
import TopNavbarMenu from "./layouts/TopNavbarMenu";
import useSidebarStyle, { isHeaderNavStyle } from "./hooks/useSidebarStyle";
import HomePage from "./pages/HomePage";
import ModulePage from "./pages/ModulePage";
import UserDefinitionsPage from "./pages/settings/UserDefinitionsPage";
import ChangePasswordPage from "./pages/auth/ChangePasswordPage";
import ModulKorumasi, { OzellikKorumasi } from "./components/auth/ModulKorumasi";
import CompanyDefinitionsPage from "./pages/settings/CompanyDefinitionsPage";
import CashDeskDefinitionsPage from "./pages/settings/CashDeskDefinitionsPage";
import PrinterDefinitionsPage from "./pages/settings/PrinterDefinitionsPage";
import { checkAndAutoUpdatePrinterAgent } from "./services/silentPrintService";
import ProductDefinitionsPage from "./pages/settings/ProductDefinitionsPage";
import StatisticDefinitionsPage from "./pages/settings/StatisticDefinitionsPage";
import NumeratorDefinitionsPage from "./pages/settings/NumeratorDefinitionsPage";
import IskontoDefinitionsPage from "./pages/settings/IskontoDefinitionsPage";
import CariCardRegistrationPage from "./pages/cari/CariCardRegistrationPage";
import CariCardListPage from "./pages/cari/CariCardListPage";
import CariHareketPage from "./pages/cari/CariHareketPage";
import CariHareketListPage from "./pages/cari/CariHareketListPage";
import KurFiyatListesiPage from "./pages/kur/KurFiyatListesiPage";
import PanoTanimiPage from "./pages/kur/PanoTanimiPage";
import PanoEntegrasyonuPage from "./pages/kur/PanoEntegrasyonuPage";
import MobilKullanicilarPage from "./pages/mobil/MobilKullanicilarPage";
import MobilAyarlarPage from "./pages/mobil/MobilAyarlarPage";
import MobilEmirlerPage from "./pages/mobil/MobilEmirlerPage";
import MobilEmirBildirimi from "./pages/mobil/MobilEmirBildirimi";
import VezneTransferOnayDinleyici from "./pages/vezne/VezneTransferOnayDinleyici";
import ServisDuraklamaPerdesi from "./components/servis/ServisDuraklamaPerdesi";
import PanoPage from "./pages/kur/PanoPage";
import TvKatalogPage from "./pages/katalog/TvKatalogPage";
import MasakListsPage from "./pages/settings/MasakListsPage";
import RaporPage from "./pages/rapor/RaporPage";
import XmlDosyaPage from "./pages/rapor/XmlDosyaPage";
import BanknotDefinitionsPage from "./pages/settings/BanknotDefinitionsPage";
import CariEmanetDekontPage from "./pages/cari/CariEmanetDekontPage";
import DovizFisiRouter from "./pages/vezne/DovizFisiRouter";
import VezneTransferiPage from "./pages/vezne/VezneTransferiPage";
import VezneIzlemePage from "./pages/vezne/VezneIzlemePage";
import VezneParaSayPage from "./pages/vezne/VezneParaSayPage";
import FisAktarmaPage from "./pages/vezne/FisAktarmaPage";
import PiyasaPage from "./pages/piyasa/PiyasaPage";
import HizliSatisPage from "./pages/hizliSatis/HizliSatisPage";
import HizliSatisYonlendir from "./pages/hizliSatis/HizliSatisYonlendir";
import HizliSatisDuzeniPage from "./pages/hizliSatis/HizliSatisDuzeniPage";
import SarrafFisiPage from "./pages/vezne/SarrafFisiPage";
import PerakendeFisiPage from "./pages/vezne/PerakendeFisiPage";
import VitrinStokTakibiPage from "./pages/perakende/VitrinStokTakibiPage";
import BarkodluAltinListesiPage from "./pages/perakende/BarkodluAltinListesiPage";
import BarkodluOzelUrunListesiPage from "./pages/perakende/BarkodluOzelUrunListesiPage";
import SatisListesiPage from "./pages/perakende/SatisListesiPage";
import BankaHesapKartiPage from "./pages/banka/BankaHesapKartiPage";
import BankaHareketiPage from "./pages/banka/BankaHareketiPage";
import PosCihaziTanimlariPage from "./pages/banka/PosCihaziTanimlariPage";
import PosCihazlariPage from "./pages/banka/PosCihazlariPage";
import PosIslemleriPage from "./pages/banka/PosIslemleriPage";
import EBankaAyarlarPage from "./pages/ebanka/EBankaAyarlarPage";
import EBankaMutabakatPage from "./pages/ebanka/EBankaMutabakatPage";
import EBankaOzetPage from "./pages/ebanka/EBankaOzetPage";
import EBankaHesaplarPage from "./pages/ebanka/EBankaHesaplarPage";
import EBankaHareketlerPage from "./pages/ebanka/EBankaHareketlerPage";
import EBankaBekleyenlerPage from "./pages/ebanka/EBankaBekleyenlerPage";
import EBankaPosPage from "./pages/ebanka/EBankaPosPage";
import EBankaVposTahsilatPage from "./pages/ebanka/EBankaVposTahsilatPage";
import KasaHesapKayitPage from "./pages/kasa/KasaHesapKayitPage";
import KasaHareketPage from "./pages/kasa/KasaHareketPage";
import BarkodEtiketBasimiPage from "./pages/etiket/BarkodEtiketBasimiPage";
import AltinUrunTanimlamaPage from "./pages/etiket/AltinUrunTanimlamaPage";
import OzelUrunTanimlamaPage from "./pages/etiket/OzelUrunTanimlamaPage";
import UrunEtiketTasarimiPage from "./pages/etiket/UrunEtiketTasarimiPage";
import BarkodluSayimFisiPage from "./pages/etiket/BarkodluSayimFisiPage";
import TopluEtiketYazdirmaPage from "./pages/etiket/TopluEtiketYazdirmaPage";
import YuzukBilezikEtiketiPage from "./pages/etiket/YuzukBilezikEtiketiPage";
import FiyatAyarEtiketleriPage from "./pages/etiket/FiyatAyarEtiketleriPage";
import UrunStoguPage from "./pages/etiket/UrunStoguPage";
import RfidEtiketUretimPage from "./pages/etiket/RfidEtiketUretimPage";
import RfidSayimPage from "./pages/etiket/RfidSayimPage";
import ConsinyeUrunPanoPage from "./pages/etiket/ConsinyeUrunPanoPage";
import EBelgeHomePage from "./pages/ebelge/EBelgeHomePage";
import EBelgeGelenPage from "./pages/ebelge/EBelgeGelenPage";
import EBelgeDogrulaPage from "./pages/ebelge/EBelgeDogrulaPage";
import EBelgeGidenPage from "./pages/ebelge/EBelgeGidenPage";
import EBelgeIrsaliyePage from "./pages/ebelge/EBelgeIrsaliyePage";
import EBelgeGiderPage from "./pages/ebelge/EBelgeGiderPage";
import EBelgeKaynakPage from "./pages/ebelge/EBelgeKaynakPage";
// Ticari İşlemler (docs/TICARI_ISLEMLER_YOL_HARITASI.md)
import TicariSatisFisiPage from "./pages/ticari/TicariSatisFisiPage";
import TicariIadeFisiPage from "./pages/ticari/TicariIadeFisiPage";
import TicariVardiyaPage from "./pages/ticari/TicariVardiyaPage";
import TicariGunSonuPage from "./pages/ticari/TicariGunSonuPage";
import TicariKarRaporuPage from "./pages/ticari/TicariKarRaporuPage";
import TicariSktPage from "./pages/ticari/TicariSktPage";
import TicariParcalamaPage from "./pages/ticari/TicariParcalamaPage";
// Adisyon (docs/TICARI_ADISYON_YOL_HARITASI.md)
import AdisyonAyarlarPage from "./pages/adisyon/AdisyonAyarlarPage";
import AdisyonTanimlarPage from "./pages/adisyon/AdisyonTanimlarPage";
import AdisyonMasalarPage from "./pages/adisyon/AdisyonMasalarPage";
import GarsonPage from "./pages/adisyon/GarsonPage";
import MisafirPage from "./pages/adisyon/MisafirPage";
import QrMenuPage from "./pages/adisyon/QrMenuPage";
import MutfakPage from "./pages/adisyon/MutfakPage";
import AdisyonMutfakPage from "./pages/adisyon/AdisyonMutfakPage";
import AdisyonRaporPage from "./pages/adisyon/AdisyonRaporPage";
import MutfakYaziciIstasyonu from "./components/adisyon/MutfakYaziciIstasyonu";
import MusteriEkraniPage from "./pages/musteriEkrani/MusteriEkraniPage";
import TicariSayimFisiPage from "./pages/ticari/TicariSayimFisiPage";
import TicariFireFisiPage from "./pages/ticari/TicariFireFisiPage";
import TicariTedarikciIadePage from "./pages/ticari/TicariTedarikciIadePage";
import TicariEfaturaGirisPage from "./pages/ticari/TicariEfaturaGirisPage";
import TicariSatisListesiPage from "./pages/ticari/TicariSatisListesiPage";
import StokGirisFisiPage from "./pages/ticari/StokGirisFisiPage";
import StokGirisListesiPage from "./pages/ticari/StokGirisListesiPage";
import StokKartlariPage from "./pages/ticari/StokKartlariPage";
import UrunGruplariPage from "./pages/ticari/UrunGruplariPage";
import StokDurumListesiPage from "./pages/ticari/StokDurumListesiPage";
import UrunHareketListesiPage from "./pages/ticari/UrunHareketListesiPage";
import StokAyarlariPage from "./pages/ticari/StokAyarlariPage";
import TicariFiyatGorPage from "./pages/ticari/TicariFiyatGorPage";
import TicariEtiketPage from "./pages/ticari/TicariEtiketPage";
import FiyatListeleriPage from "./pages/ticari/FiyatListeleriPage";
import FiyatIslemleriPage from "./pages/ticari/FiyatIslemleriPage";
import KampanyalarPage from "./pages/ticari/KampanyalarPage";
import EBelgeMustahsilPage from "./pages/ebelge/EBelgeMustahsilPage";
import EBelgeSettingsPage from "./pages/settings/EBelgeSettingsPage";
import GibHesapSettingsPage from "./pages/settings/GibHesapSettingsPage";
import BelgeTasarimiPage from "./pages/settings/BelgeTasarimiPage";
import ServisIslemleriPage from "./pages/settings/ServisIslemleriPage";
import LoginPage from "./pages/auth/LoginPage";
import LandingPage from "./pages/LandingPage";
import LandingFeaturesPage from "./pages/landing/LandingFeaturesPage";
import LandingModulesPage from "./pages/landing/LandingModulesPage";
import LandingPanoPage from "./pages/landing/LandingPanoPage";
import LandingSecurityPage from "./pages/landing/LandingSecurityPage";
import LandingFaqPage from "./pages/landing/LandingFaqPage";
import LandingAboutPage from "./pages/landing/LandingAboutPage";
import LandingReferanslarPage from "./pages/landing/LandingReferanslarPage";
import LandingDestekEkibiPage from "./pages/landing/LandingDestekEkibiPage";
import { ErpDuzen } from "./erp-site/ErpApp";
import { AnaSayfa as ErpAnaSayfa } from "./erp-site/sayfalar/AnaSayfa";
import { UrunSayfasi as ErpUrunSayfasi } from "./erp-site/sayfalar/UrunSayfasi";
import { Karsilastir as ErpKarsilastir } from "./erp-site/sayfalar/Karsilastir";
import { Entegrasyonlar as ErpEntegrasyonlar } from "./erp-site/sayfalar/Entegrasyonlar";
import { Hakkimizda as ErpHakkimizda } from "./erp-site/sayfalar/Hakkimizda";
import { Referanslar as ErpReferanslar } from "./erp-site/sayfalar/Referanslar";
import { DestekEkibi as ErpDestekEkibi } from "./erp-site/sayfalar/DestekEkibi";
import { Iletisim as ErpIletisim } from "./erp-site/sayfalar/Iletisim";
import { Kvkk as ErpKvkk, Gizlilik as ErpGizlilik } from "./erp-site/sayfalar/Yasal";

import ProtectedRoute from "./components/auth/ProtectedRoute";
import LisansKilitDinleyici from "./components/lisans/LisansKilitDinleyici";
import LisansUyariBandi from "./components/lisans/LisansUyariBandi";
import LisansSurumPage from "./pages/settings/LisansSurumPage";
import DestekPage from "./pages/destek/DestekPage";
import { AuthProvider } from "./context/AuthContext";
import { ToastProvider } from "./context/ToastContext";
import { ERPContextMenu } from "./components/common/ERPContextMenu";
import GirisSirasiModal from "./components/common/GirisSirasiModal";
import YerlesimDuzenleyici from "./components/common/YerlesimDuzenleyici";
import { UserThemeApplier } from "./components/theme/UserThemeApplier";
import useMenu from "hooks/useMenu";
import useEnterNavigation from "./hooks/useEnterNavigation";
import { useAuth } from "./context/AuthContext";
import { getAppBrand } from "./utils/brandHelper";
import { SistemService } from "./services/sistemService";
import { CompanyService } from "./services/companyService";
import { AlanKisayolu, alanliBaslik } from "./components/alan/AlanDegistir";

/** Kök adres: kurulumda (exe) tanıtım sayfası yerine giriş ekranı (tanıtım ve iletişim formu bulut sitesine aittir) */
const KokSayfa: React.FC = () => {
  // null: sistem bilgisi gelmedi (kurulumda bir an tanıtım sayfası görünmesin); kurulumda oturum açıksa ana ekrana
  const [kurulum, setKurulum] = useState<boolean | null>(null);
  const { isAuthenticated } = useAuth();
  useEffect(() => {
    let iptal = false;
    SistemService.bilgi().then((b) => { if (!iptal) setKurulum(!!b.kurulum); });
    return () => { iptal = true; };
  }, []);
  if (kurulum === null) return null;
  if (!kurulum) return <LandingPage />;
  return <Navigate to={isAuthenticated ? "/dashboard" : "/login"} replace />;
};

/** Gizlenen sayfa: kodu durur, açılmaz (docs/EBANKA_MUHASEBELESTIRME_YOL_HARITASI.md M1). children yalnız geri açılınca kullanılır. */
const GizliSayfa: React.FC<{ children: React.ReactNode; yonlendir?: string }> = ({ yonlendir = "/ebanka/mutabakat" }) => <Navigate to={yonlendir} replace />;

const DashboardLayout: React.FC = () => {
  const { collapsed, handleCollapsed } = useMenu();
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const sidebarStyle = useSidebarStyle();
  const brand = getAppBrand(user);
  const isExpanded = collapsed === "expanded" || !collapsed;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [firmaUnvani, setFirmaUnvani] = useState<string>(() => {
    try {
      return localStorage.getItem("kuyumcu_erp_firma_adi") || "";
    } catch {
      return "";
    }
  });

  useEffect(() => {
    let active = true;

    // Sekme başlığında bulunulan alanın kodu önde: "R2026 · FİRMA ADI" (components/alan/AlanDegistir.tsx)
    const applyTitle = (titleToApply?: string | null) => {
      const cleanTitle = (titleToApply || "").trim();
      if (cleanTitle) {
        document.title = alanliBaslik(cleanTitle);
      } else if (user?.merkez?.firmaUnvan?.trim()) {
        document.title = alanliBaslik(user.merkez.firmaUnvan.trim());
      } else if (brand?.fullTitle) {
        document.title = alanliBaslik(`${brand.fullTitle} - Bulut Yönetim`);
      }
    };

    // İlk etapta hafızadaki veya state'deki unvanı uygula
    applyTitle(firmaUnvani || user?.merkez?.firmaUnvan);

    // Firma tanımlarını getir ve güncelle (forceRefresh ile güncel veritabanından)
    CompanyService.getDefinitions(true)
      .then((defs) => {
        if (!active) return;
        const name = (defs?.FIRMA_ADI || "").trim();
        if (name) {
          setFirmaUnvani(name);
          try {
            localStorage.setItem("kuyumcu_erp_firma_adi", name);
          } catch {}
          applyTitle(name);
        } else if (user?.merkez?.firmaUnvan?.trim()) {
          applyTitle(user.merkez.firmaUnvan.trim());
        }
      })
      .catch(() => {});

    // Firma tanımları güncellendiğinde başlığı anında güncelle
    const handleCompanyUpdate = (e: any) => {
      const updatedName = (e?.detail?.FIRMA_ADI || "").trim();
      if (updatedName) {
        setFirmaUnvani(updatedName);
        try {
          localStorage.setItem("kuyumcu_erp_firma_adi", updatedName);
        } catch {}
        applyTitle(updatedName);
      } else {
        CompanyService.getDefinitions(true)
          .then((fresh) => {
            const freshName = (fresh?.FIRMA_ADI || "").trim();
            if (freshName) {
              setFirmaUnvani(freshName);
              try {
                localStorage.setItem("kuyumcu_erp_firma_adi", freshName);
              } catch {}
              applyTitle(freshName);
            }
          })
          .catch(() => {});
      }
    };

    window.addEventListener("company_definitions_updated", handleCompanyUpdate);
    return () => {
      active = false;
      window.removeEventListener("company_definitions_updated", handleCompanyUpdate);
    };
  }, [brand?.fullTitle, firmaUnvani, user?.merkez?.firmaUnvan]);

  // Sayfa yönlendirmelerinde başlığın firma unvanında kalmasını garantile
  useEffect(() => {
    try {
      const currentStored = (localStorage.getItem("kuyumcu_erp_firma_adi") || firmaUnvani || user?.merkez?.firmaUnvan || "").trim();
      if (currentStored) {
        document.title = alanliBaslik(currentStored);
      }
    } catch {}
  }, [location.pathname, firmaUnvani, user?.merkez?.firmaUnvan]);

  // Collapsed / Expanded durumunu html elementine güvenle yansıt
  useEffect(() => {
    const html = document.documentElement;
    if (collapsed === "collapsed") {
      html.classList.remove("expanded");
      html.classList.add("collapsed");
    } else {
      html.classList.remove("collapsed");
      html.classList.add("expanded");
    }
  }, [collapsed]);

  // Mobilde sayfa ilk açıldığında veya üst menü stilinde sidebar kapalı başlasın
  useEffect(() => {
    const isHeaderStyle = isHeaderNavStyle(sidebarStyle);
    if (isHeaderStyle || window.innerWidth < 1200) {
      handleCollapsed("collapsed");
    }
  }, [sidebarStyle]);

  // Route değiştiğinde çekmeceyi ve mobilde sidebarı otomatik kapat
  useEffect(() => {
    setDrawerOpen(false);
    if (window.innerWidth < 1200 || isHeaderNavStyle(sidebarStyle)) {
      handleCollapsed("collapsed");
    }
  }, [location.pathname, sidebarStyle]);

  // Ekran boyutu değiştiğinde (sayfa büyütüldüğünde):
  // 1) Sayfayı büyütünce (<1200px'den >=1200px'e geçince) mobilde açılmış sidebar masaüstünde ASLA otomatik açılmayacak
  // 2) Üst menü (topbar / megamenu / ribbon / dock) seçili ise masaüstünde sidebar kesinlikle kapalı kalacak
  useEffect(() => {
    let lastWidth = window.innerWidth;
    const handleWindowResize = () => {
      const currentWidth = window.innerWidth;
      const isHeaderStyle = isHeaderNavStyle(sidebarStyle);

      if (lastWidth < 1200 && currentWidth >= 1200) {
        handleCollapsed("collapsed");
      } else if (currentWidth >= 1200 && isHeaderStyle) {
        handleCollapsed("collapsed");
      }
      lastWidth = currentWidth;
    };

    window.addEventListener("resize", handleWindowResize);
    return () => window.removeEventListener("resize", handleWindowResize);
  }, [sidebarStyle, handleCollapsed]);

  // Drawer modu için DOM sınıflarını yönet
  useEffect(() => {
    if (drawerOpen) {
      document.documentElement.classList.add("drawer-open");
      document.body.classList.add("drawer-open");
    } else {
      document.documentElement.classList.remove("drawer-open");
      document.body.classList.remove("drawer-open");
    }
    return () => {
      document.documentElement.classList.remove("drawer-open");
      document.body.classList.remove("drawer-open");
    };
  }, [drawerOpen]);

  // Sayfaya girildiğinde veya yenilendiğinde yerel PrinterAgent'ın güncel olup olmadığını anında denetle ve güncelle
  useEffect(() => {
    const timer = setTimeout(() => {
      checkAndAutoUpdatePrinterAgent(true).catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, []);

  const isSadeceDovizFisi = Boolean(user?.sadeceDovizFisiGorebilir);
  if (isSadeceDovizFisi) {
    const cleanPath = location.pathname.replace(/\/+$/, "").toLowerCase();
    const transferPaths = [
      "/vezne/transfer-kayit",
      "/vezne/vezne-transferi-kayit",
      "/vezne/vezne-transferi",
      "/vezne/transfer",
    ];
    const allowedDovizPaths = [
      "/vezne/doviz-fisi-kayit",
      "/vezne/doviz-fisi",
      "/vezne/doviz-fis",
      ...transferPaths,
      ...(user?.merkez?.sifreDegismeli ? ["/sifre-degistir"] : []),
    ];
    if (!allowedDovizPaths.includes(cleanPath)) {
      return <Navigate to={user?.merkez?.sifreDegismeli ? "/sifre-degistir" : "/vezne/doviz-fisi-kayit"} replace />;
    }
    const isTransferPage = transferPaths.includes(cleanPath);
    return (
      <div className="min-vh-100 w-100 bg-light p-2" data-sayfa-icerik="true">
        {cleanPath !== "/sifre-degistir" && (
          <div className="d-flex align-items-center justify-content-between gap-2 mb-1 px-1">
            <div className="d-flex align-items-center gap-2">
              {isTransferPage ? (
                <Button
                  variant="primary"
                  size="sm"
                  className="d-inline-flex align-items-center gap-1 py-1 px-2.5 fw-semibold"
                  style={{ fontSize: "12px" }}
                  onClick={() => navigate("/vezne/doviz-fisi-kayit")}
                >
                  <IconFilePlus size={15} /> Döviz Fişi Kayıt
                </Button>
              ) : (
                <Button
                  variant="outline-primary"
                  size="sm"
                  className="d-inline-flex align-items-center gap-1 py-1 px-2.5 fw-semibold bg-white"
                  style={{ fontSize: "12px" }}
                  onClick={() => navigate("/vezne/transfer-kayit")}
                >
                  <IconArrowsExchange size={15} /> Vezne Transferi
                </Button>
              )}
            </div>
            <Button
              variant="outline-danger"
              size="sm"
              className="d-inline-flex align-items-center gap-1 py-1 px-2 bg-white"
              style={{ fontSize: "12px" }}
              onClick={() => void logout()}
              title="Oturumu Kapat"
            >
              <IconLogout size={14} /> Çıkış
            </Button>
          </div>
        )}
        <LisansUyariBandi />
        <React.Suspense
          fallback={
            <div className="d-flex align-items-center justify-content-center min-vh-100 text-muted">
              Yükleniyor...
            </div>
          }
        >
          <Outlet />
        </React.Suspense>
        <VezneTransferOnayDinleyici />
        <ServisDuraklamaPerdesi />
      </div>
    );
  }

  return (
    <div className={`dashboard-layout-root min-vh-100 position-relative ${drawerOpen ? "drawer-open" : ""}`}>
      {/* 1. Main Sidebar: Masaüstünde seçili stile göre, mobilde (<1200px) ise TÜM stillerde (üst menüler dahil) yandan açılır çekmece olarak çalışır */}
      <Sidebar hideLogo={false} containerId="miniSidebar" />

      {/* 2. Mobile Backdrop: Mobilde menü açıkken arkadaki karartma ve tıklayınca kapatma */}
      {isExpanded && (
        <div
          className="sidebar-backdrop d-xl-none"
          onClick={() => {
            handleCollapsed("collapsed");
          }}
          aria-hidden="true"
        />
      )}

      {/* 3. Main Content Area */}
      <div id="content" className="position-relative min-vh-100 d-flex flex-column">
        {/* Üst Menü Modları (topbar, megamenu, ribbon, dock): Masaüstünde (>= 1200px) Header Üstünde Yatay Menü Çubuğu */}
        {isHeaderNavStyle(sidebarStyle) && (
          <div className="d-none d-xl-block">
            <TopNavbarMenu />
          </div>
        )}

        <Header isHeaderNav={isHeaderNavStyle(sidebarStyle)} />
        <main className="flex-grow-1 custom-container pt-1 pb-3" data-sayfa-icerik="true">
          <LisansUyariBandi />
          <ModulKorumasi />
          {/* Yeni mobil emir bildirimi (docs/MOBIL_CARI_YOL_HARITASI.md V7) */}
          <MobilEmirBildirimi />
          {/* Vezne transferi işlem izni (onay) popup dinleyicisi */}
          <VezneTransferOnayDinleyici />
          {/* Seçerek veri silme sürerken bütün ekranlarda uyarı (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V24) */}
          <ServisDuraklamaPerdesi />
        </main>
        <footer className="custom-container py-3 border-top mt-auto bg-body">
          <div className="d-flex align-items-center">
            <img
              src="/images/logo/logo.svg"
              alt="Likya Logo"
              className="flex-shrink-0 me-2"
              style={{ width: "22px", height: "22px", objectFit: "contain" }}
            />
            <span className="text-muted small d-inline-flex align-items-center">
              © {new Date().getFullYear()}&nbsp;<strong className="text-dark fw-bold">{brand.fullTitle}</strong>.&nbsp;Tüm hakları saklıdır.
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
};

import { FastLookupCache } from "./services/fastLookupCache";
import { personelOturumsuzSayfa } from "./utils/personelOturumsuz";

interface AppProps {
  isErpSite?: boolean;
}

export default function App({ isErpSite: isErpSiteProp }: AppProps = {}) {
  useEnterNavigation();

  const isErpSite = isErpSiteProp ?? (
    typeof window !== "undefined" && (
      window.location.hostname.includes("likyaerp") ||
      window.location.port === "3002"
    )
  );

  useEffect(() => {
    // Pre-warm lookup cache in background so all pages open in 0ms
    // §17 İ5 S9-a (Yavuz): garson / mutfak / misafir / menü adreslerinde arka plan yüklemesi yok (ana programın oturumunu kullanmazlar)
    if (!personelOturumsuzSayfa()) FastLookupCache.preloadAll();
  }, []);

  return (
    <AuthProvider>
      <ToastProvider>
        <UserThemeApplier />
        <LisansKilitDinleyici />
        <ERPContextMenu />
        <GirisSirasiModal />
        <YerlesimDuzenleyici />
        {/* Adisyon mutfak yazıcı istasyonu (D5): yalnız "bu bilgisayar basar" işaretli PC'de arka planda çalışır */}
        <MutfakYaziciIstasyonu />
        {/* Alan değiştirme yalnız klavyeyle: Ctrl+Alt+Z (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md AL1) */}
        <AlanKisayolu />
        <Routes>

          {/* Public Routes */}
          {isErpSite ? (
            <Route element={<ErpDuzen />}>
              <Route path="/" element={<ErpAnaSayfa />} />
              <Route path="/urunler/:slug" element={<ErpUrunSayfasi />} />
              <Route path="/karsilastir" element={<ErpKarsilastir />} />
              <Route path="/entegrasyonlar" element={<ErpEntegrasyonlar />} />
              <Route path="/hakkimizda" element={<ErpHakkimizda />} />
              <Route path="/referanslar" element={<ErpReferanslar />} />
              <Route path="/destek-ekibi" element={<ErpDestekEkibi />} />
              <Route path="/iletisim" element={<ErpIletisim />} />
              <Route path="/kvkk" element={<ErpKvkk />} />
              <Route path="/gizlilik" element={<ErpGizlilik />} />
            </Route>
          ) : (
            <>
              <Route path="/" element={<KokSayfa />} />
              <Route path="/ozellikler" element={<LandingFeaturesPage />} />
              <Route path="/moduller" element={<LandingModulesPage />} />
              <Route path="/canli-pano" element={<LandingPanoPage />} />
              <Route path="/canli-kur" element={<LandingPanoPage />} />
              <Route path="/guvenlik" element={<LandingSecurityPage />} />
              <Route path="/mevzuat" element={<LandingSecurityPage />} />
              <Route path="/sss" element={<LandingFaqPage />} />
              <Route path="/hakkimizda" element={<LandingAboutPage />} />
              <Route path="/referanslar" element={<LandingReferanslarPage />} />
              <Route path="/destek-ekibi" element={<LandingDestekEkibiPage />} />
              <Route path="/iletisim" element={<LandingAboutPage />} />
            </>
          )}

          <Route path="/login" element={<LoginPage />} />
          {/* Restorant garson adresi (docs/TICARI_ADISYON_YOL_HARITASI.md, TA23; §11 G1–G4): müşteri no + kullanıcı adı + şifre (garson kartına bağlı kullanıcı) */}
          <Route path="/garson" element={<GarsonPage />} />
          {/* Masadaki misafir (§11 M1–M8): QR / masa PIN'iyle menü + sipariş, personel oturumu istemez */}
          <Route path="/misafir" element={<MisafirPage />} />
          {/* Genel QR menü (§13 QM1): girişsiz, siparişsiz; fiyat + görsel + ad */}
          <Route path="/menu" element={<QrMenuPage />} />
          {/* Adisyon mutfak ekranı bağlantısı (TA30): hazırlık yeri anahtarıyla, personel oturumu istemez */}
          <Route path="/mutfak" element={<MutfakPage />} />
          <Route path="/sign-in" element={<Navigate to="/login" replace />} />

          {/* Protected Standalone Pano & TV Katalog Route - Fullscreen TV & Tablet Mode */}
          <Route element={<ProtectedRoute />}>
            {/* Tam ekran sayfalar da lisansa bağlı: pano menü maddesiyle, katalog Etiket (Kuyum) sayfalarıyla */}
            <Route element={<ModulKorumasi />}>
              <Route path="kur/pano" element={<PanoPage />} />
            </Route>
            <Route element={<OzellikKorumasi ozellik="etiket" anaMenu="etiket" />}>
              <Route path="tv-katalog" element={<TvKatalogPage />} />
              <Route path="katalog-ekrani" element={<TvKatalogPage />} />
            </Route>
            {/* Müşteri ekranı (TA9): kasa sayfasının yayınını gösterir, ikinci monitörde tam ekran */}
            <Route path="musteri-ekrani" element={<MusteriEkraniPage />} />
          </Route>

          {/* Protected Dashboard Routes - Requires Valid JWT Token */}
          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<DashboardLayout />}>
              <Route path="dashboard" element={<HomePage />} />
              <Route path="sifre-degistir" element={<ChangePasswordPage />} />
              <Route path="lisans-surum" element={<LisansSurumPage />} />
              <Route path="destek" element={<DestekPage />} />
              <Route path="ayarlar/kullanici-tanimlari" element={<UserDefinitionsPage />} />
              <Route path="tanimlar/kullanici-tanimlari" element={<UserDefinitionsPage />} />
              <Route path="ayarlar/firma-tanimlari" element={<CompanyDefinitionsPage />} />
              <Route path="tanimlar/firma-tanimlari" element={<CompanyDefinitionsPage />} />
              <Route path="ayarlar/vezne-tanimlari" element={<CashDeskDefinitionsPage />} />
              <Route path="tanimlar/vezne-tanimlari" element={<CashDeskDefinitionsPage />} />
              <Route path="ayarlar/yazici-tanimlari" element={<PrinterDefinitionsPage />} />
              <Route path="tanimlar/yazici-tanimlari" element={<PrinterDefinitionsPage />} />
              <Route path="ayarlar/urun-tanimlari" element={<ProductDefinitionsPage />} />
              <Route path="tanimlar/urun-tanimlari" element={<ProductDefinitionsPage />} />
              <Route path="ayarlar/istatistik-tanimlari" element={<StatisticDefinitionsPage />} />
              <Route path="tanimlar/istatistik-tanimlari" element={<StatisticDefinitionsPage />} />
              <Route path="ayarlar/numeratorler" element={<NumeratorDefinitionsPage />} />
              <Route path="tanimlar/numeratorler" element={<NumeratorDefinitionsPage />} />
              <Route path="ayarlar/numaratorler" element={<NumeratorDefinitionsPage />} />
              <Route path="ayarlar/numarator-tanimlari" element={<NumeratorDefinitionsPage />} />
              <Route path="tanimlar/numarator-tanimlari" element={<NumeratorDefinitionsPage />} />
              <Route path="ayarlar/numerator-tanimlari" element={<NumeratorDefinitionsPage />} />
              <Route path="tanimlar/numerator-tanimlari" element={<NumeratorDefinitionsPage />} />
              <Route path="ayarlar/iskonto-tanimlari" element={<IskontoDefinitionsPage />} />
              <Route path="tanimlar/iskonto-tanimlari" element={<IskontoDefinitionsPage />} />
              <Route path="ayarlar/iskonto" element={<IskontoDefinitionsPage />} />
              <Route path="tanimlar/iskonto" element={<IskontoDefinitionsPage />} />
              <Route path="ayarlar/banknot-tanimlari" element={<BanknotDefinitionsPage />} />
              {/* e-Belge (ICE entegratör) */}
              <Route path="e-belge" element={<EBelgeHomePage />} />
              <Route path="e-belge/gelen" element={<EBelgeGelenPage />} />
              <Route path="e-belge/dogrula" element={<EBelgeDogrulaPage />} />
              <Route path="e-belge/giden" element={<EBelgeGidenPage />} />
              <Route path="e-belge/irsaliye" element={<EBelgeIrsaliyePage />} />
              <Route path="e-belge/gider" element={<EBelgeGiderPage />} />
              <Route path="e-belge/kaynak" element={<EBelgeKaynakPage />} />
              <Route path="e-belge/mustahsil" element={<EBelgeMustahsilPage />} />
              <Route path="ayarlar/e-belge" element={<EBelgeSettingsPage />} />
              <Route path="ayarlar/gib-sorgu" element={<GibHesapSettingsPage />} />
              <Route path="ayarlar/belge-tasarimi" element={<BelgeTasarimiPage />} />
              <Route path="ayarlar/servis-islemleri" element={<ServisIslemleriPage />} />
              <Route path="tanimlar/e-belge" element={<EBelgeSettingsPage />} />
              <Route path="tanimlar/banknot-tanimlari" element={<BanknotDefinitionsPage />} />
              <Route path="cari/kart-kayit" element={<CariCardRegistrationPage />} />
              <Route path="cari/kayit" element={<CariCardRegistrationPage />} />
              <Route path="cari/kart-duzeltme" element={<CariCardRegistrationPage />} />
              <Route path="cari/cari-kart-kayit" element={<CariCardRegistrationPage />} />
              <Route path="cari/kart-listesi" element={<CariCardListPage />} />
              <Route path="cari/listesi" element={<CariCardListPage />} />
              <Route path="cari/cari-kart-listesi" element={<CariCardListPage />} />
              <Route path="cari/detayli-kart-listesi" element={<CariCardListPage />} />
              <Route path="cari/hareket-kayit" element={<CariHareketPage />} />
              <Route path="cari/hareket-duzeltme" element={<CariHareketPage />} />
              <Route path="cari/hareket-listesi" element={<CariHareketListPage />} />
              <Route path="cari/hareketler" element={<CariHareketListPage />} />
              <Route path="cari/emanet-dekont" element={<CariEmanetDekontPage />} />
              <Route path="cari/emanet-duzeltme" element={<CariEmanetDekontPage />} />
              <Route path="cari/emanet-dekont-duzeltme" element={<CariEmanetDekontPage />} />
              <Route path="cari/emanet-dekont-kayit" element={<CariEmanetDekontPage />} />
              <Route path="cari/emanet-kayit" element={<CariEmanetDekontPage />} />
              <Route path="cari/cari-emanet-dekont" element={<CariEmanetDekontPage />} />
              <Route path="cari/emanet" element={<CariEmanetDekontPage />} />
              <Route path="vezne/doviz-fisi" element={<DovizFisiRouter />} />
              <Route path="vezne/doviz-fis" element={<DovizFisiRouter />} />
              <Route path="vezne/doviz-fisi-kayit" element={<DovizFisiRouter />} />
              <Route path="vezne/doviz-fisi-duzeltme" element={<DovizFisiRouter />} />
              <Route path="vezne/doviz-fis-duzeltme" element={<DovizFisiRouter />} />
              <Route path="vezne/transfer-kayit" element={<VezneTransferiPage />} />
              <Route path="vezne/transfer-duzeltme" element={<VezneTransferiPage />} />
              <Route path="vezne/vezne-transferi-kayit" element={<VezneTransferiPage />} />
              <Route path="vezne/vezne-transferi-duzeltme" element={<VezneTransferiPage />} />
              <Route path="vezne/vezne-transferi" element={<VezneTransferiPage />} />
              <Route path="vezne/transfer" element={<VezneTransferiPage />} />
              <Route path="vezne/fis-aktarma" element={<FisAktarmaPage />} />
              <Route path="piyasa" element={<PiyasaPage />} />
              {/* Hızlı Satış (docs/HIZLI_SATIS_YOL_HARITASI.md) */}
              <Route path="hizli-satis" element={<HizliSatisYonlendir />} />
              <Route path="hizli-satis/:modul" element={<HizliSatisPage />} />
              <Route path="ayarlar/hizli-satis-duzeni" element={<HizliSatisDuzeniPage />} />
              <Route path="vezne/izleme" element={<VezneIzlemePage />} />
              <Route path="vezne/vezne-izleme" element={<VezneIzlemePage />} />
              <Route path="vezne/para-say" element={<VezneParaSayPage />} />
              <Route path="vezne/para-sayma" element={<VezneParaSayPage />} />
              <Route path="vezne/vezne-para-say" element={<VezneParaSayPage />} />
              <Route path="vezne/sarraf-fisi" element={<SarrafFisiPage key="sarraf-kayit" isDuzeltme={false} />} />
              <Route path="vezne/sarraf-fisi-kayit" element={<SarrafFisiPage key="sarraf-kayit" isDuzeltme={false} />} />
              <Route path="vezne/genel-sarraf-fisi" element={<SarrafFisiPage key="sarraf-kayit" isDuzeltme={false} />} />
              <Route path="vezne/sarraf-fisi-duzeltme" element={<SarrafFisiPage key="sarraf-duzeltme" isDuzeltme={true} />} />
              <Route path="vezne/perakende-fisi" element={<PerakendeFisiPage key="perakende-kayit" isDuzeltme={false} />} />
              <Route path="vezne/perakende-fis" element={<PerakendeFisiPage key="perakende-kayit" isDuzeltme={false} />} />
              <Route path="vezne/perakende-fisi-kayit" element={<PerakendeFisiPage key="perakende-kayit" isDuzeltme={false} />} />
              <Route path="vezne/perakende" element={<PerakendeFisiPage key="perakende-kayit" isDuzeltme={false} />} />
              <Route path="vezne/perakende-fisi-duzeltme" element={<PerakendeFisiPage key="perakende-duzeltme" isDuzeltme={true} />} />
              <Route path="vezne/perakende-duzeltme" element={<PerakendeFisiPage key="perakende-duzeltme" isDuzeltme={true} />} />
              <Route path="perakende/perakende-fisi-kayit" element={<PerakendeFisiPage key="perakende-kayit" isDuzeltme={false} />} />
              <Route path="perakende/perakende-fisi-duzeltme" element={<PerakendeFisiPage key="perakende-duzeltme" isDuzeltme={true} />} />
              <Route path="perakende/vitrin-stok" element={<VitrinStokTakibiPage />} />
              <Route path="perakende/vitrin-stok-takibi" element={<VitrinStokTakibiPage />} />
              <Route path="perakende/barkodlu-altin-listesi" element={<BarkodluAltinListesiPage />} />
              <Route path="perakende/altin-listesi" element={<BarkodluAltinListesiPage />} />
              <Route path="perakende/barkodlu-ozel-urun-listesi" element={<BarkodluOzelUrunListesiPage />} />
              <Route path="perakende/ozel-urun-listesi" element={<BarkodluOzelUrunListesiPage />} />
              <Route path="perakende/satis-listesi" element={<SatisListesiPage />} />
              <Route path="perakende/satis" element={<PerakendeFisiPage key="perakende-kayit" isDuzeltme={false} />} />
              <Route path="perakende/liste" element={<SatisListesiPage />} />
              <Route path="ticari/satis-fisi" element={<TicariSatisFisiPage key="ticari-kayit" isDuzeltme={false} />} />
              <Route path="ticari/satis-fisi-duzeltme" element={<TicariSatisFisiPage key="ticari-duzeltme" isDuzeltme={true} />} />
              <Route path="ticari/satis-listesi" element={<TicariSatisListesiPage />} />
              <Route path="ticari/stok-giris-fisi" element={<StokGirisFisiPage />} />
              <Route path="ticari/stok-giris-listesi" element={<StokGirisListesiPage />} />
              <Route path="ticari/stok-kartlari" element={<StokKartlariPage />} />
              <Route path="ticari/urun-gruplari" element={<UrunGruplariPage />} />
              <Route path="ticari/stok-durum-listesi" element={<StokDurumListesiPage />} />
              <Route path="ticari/urun-hareket-listesi" element={<UrunHareketListesiPage />} />
              <Route path="ticari/stok-ayarlari" element={<StokAyarlariPage />} />
              <Route path="ticari/fiyat-gor" element={<TicariFiyatGorPage />} />
              <Route path="ticari/iade-fisi" element={<TicariIadeFisiPage />} />
              <Route path="ticari/vardiya" element={<TicariVardiyaPage />} />
              <Route path="ticari/gun-sonu" element={<TicariGunSonuPage />} />
              <Route path="ticari/kar-raporu" element={<TicariKarRaporuPage />} />
              <Route path="ticari/skt-yaklasan" element={<TicariSktPage />} />
              <Route path="ticari/parcalama" element={<TicariParcalamaPage />} />
              <Route path="adisyon/ayarlar" element={<AdisyonAyarlarPage />} />
              <Route path="adisyon/tanimlar" element={<AdisyonTanimlarPage />} />
              <Route path="adisyon/masalar" element={<AdisyonMasalarPage />} />
              <Route path="adisyon/mutfak" element={<AdisyonMutfakPage />} />
              <Route path="adisyon/raporlar" element={<AdisyonRaporPage />} />
              <Route path="ticari/sayim-fisi" element={<TicariSayimFisiPage />} />
              <Route path="ticari/fire-fisi" element={<TicariFireFisiPage />} />
              <Route path="ticari/tedarikci-iade" element={<TicariTedarikciIadePage />} />
              <Route path="ticari/efatura-giris" element={<TicariEfaturaGirisPage />} />
              <Route path="ticari/etiket" element={<TicariEtiketPage />} />
              <Route path="ticari/fiyat-listeleri" element={<FiyatListeleriPage />} />
              <Route path="ticari/fiyat-islemleri" element={<FiyatIslemleriPage />} />
              <Route path="ticari/kampanyalar" element={<KampanyalarPage />} />
              <Route path="kur/anlik-fiyat-listesi" element={<KurFiyatListesiPage pageType="anlik" />} />
              <Route path="kur/gunluk-fiyat-listesi" element={<Navigate to="/kur/anlik-fiyat-listesi" replace />} />
              <Route path="kur/saklanan-fiyat-listesi" element={<KurFiyatListesiPage pageType="saklanan" />} />
              <Route path="kur/merkez-bankasi-kurlari" element={<KurFiyatListesiPage pageType="merkez" />} />
              <Route path="kur/merkez-bankasi-saklananlar" element={<KurFiyatListesiPage pageType="merkezSaklanan" />} />
              <Route path="kur/merkez-kurlar" element={<Navigate to="/kur/merkez-bankasi-kurlari" replace />} />
              <Route path="kur/merkez-saklananlar" element={<Navigate to="/kur/merkez-bankasi-saklananlar" replace />} />
              <Route path="kur/pano-tanimi" element={<PanoTanimiPage />} />
              <Route path="tanimlar/pano-tanimi" element={<PanoTanimiPage />} />
              {/* Pano Entegrasyonu (docs/PANO_API_YOL_HARITASI.md): pano başına açık veri anahtarı, yalnız yönetici */}
              <Route path="kur/pano-entegrasyonu" element={<PanoEntegrasyonuPage />} />
              {/* Mobil cari erişimi (docs/MOBIL_CARI_YOL_HARITASI.md) */}
              <Route path="mobil/kullanicilar" element={<MobilKullanicilarPage />} />
              <Route path="mobil/ayarlar" element={<MobilAyarlarPage />} />
              <Route path="mobil/emirler" element={<MobilEmirlerPage />} />
              <Route path="ayarlar/masak-dondurulanlar" element={<MasakListsPage />} />
              <Route path="masak" element={<MasakListsPage />} />
              {/* Eski "Belge / Fiş PDF" adresleri e-Belge ana sayfasına gider */}
              <Route path="belge" element={<Navigate to="/e-belge" replace />} />
              <Route path="raporlar/belge" element={<Navigate to="/e-belge" replace />} />
              <Route path="raporlar/xml-dosya" element={<XmlDosyaPage />} />
              <Route path="raporlar/:yol" element={<RaporPage />} />
              <Route path="banka/hesap-kartlari" element={<BankaHesapKartiPage />} />
              <Route path="banka/hesap-karti" element={<BankaHesapKartiPage />} />
              <Route path="banka/pos-tanimlari" element={<PosCihaziTanimlariPage />} />
              <Route path="banka/pos-cihazi-tanimlari" element={<PosCihaziTanimlariPage />} />
              <Route path="banka/pos-cihazlari" element={<PosCihazlariPage />} />
              <Route path="banka/pos-islemleri" element={<PosIslemleriPage />} />
              <Route path="banka/hareketler" element={<BankaHareketiPage />} />
              <Route path="banka/hesap-hareketleri" element={<BankaHareketiPage />} />
              <Route path="ebanka/ozet" element={<EBankaOzetPage />} />
              <Route path="ebanka/hesaplar" element={<EBankaHesaplarPage />} />
              <Route path="ebanka/hareketler" element={<EBankaHareketlerPage />} />
              {/* Menüden kaldırılan e-Banka sayfaları gizli durur; adresle açılırsa Muhasebeleştirme'ye gider (docs/EBANKA_MUHASEBELESTIRME_YOL_HARITASI.md M1).
                  Geri açmak için GizliSayfa sarmalını kaldırıp menüye satırı ekleyin. */}
              <Route path="ebanka/bekleyenler" element={<GizliSayfa><EBankaBekleyenlerPage /></GizliSayfa>} />
              <Route path="ebanka/pos" element={<GizliSayfa><EBankaPosPage /></GizliSayfa>} />
              <Route path="ebanka/sanal-pos-tahsilat" element={<GizliSayfa><EBankaVposTahsilatPage /></GizliSayfa>} />
              <Route path="ebanka/ayarlar" element={<EBankaAyarlarPage />} />
              <Route path="ebanka/mutabakat" element={<EBankaMutabakatPage />} />
              <Route path="kasa/hesap-kayit" element={<KasaHesapKayitPage />} />
              <Route path="kasa/hesap-duzeltme" element={<KasaHesapKayitPage />} />
              <Route path="kasa/hareket-kayit" element={<KasaHareketPage />} />
              <Route path="kasa/hareket-duzeltme" element={<KasaHareketPage />} />
              <Route path="kasa/kasa-hareket-kayit" element={<KasaHareketPage />} />
              <Route path="kasa/kasa-hareket-duzeltme" element={<KasaHareketPage />} />
              <Route path="kasa/hareket" element={<KasaHareketPage />} />
              <Route path="kasa/kasa-hareket" element={<KasaHareketPage />} />
              <Route path="etiket/barkod-fiyat" element={<BarkodEtiketBasimiPage />} />
              <Route path="etiket/barkod-basimi" element={<BarkodEtiketBasimiPage />} />
              <Route path="etiket/altin-urun-barkodlama" element={<AltinUrunTanimlamaPage />} />
              <Route path="etiket/altin-urun-duzeltme" element={<AltinUrunTanimlamaPage />} />
              <Route path="etiket/altin-urun-tanimlama" element={<AltinUrunTanimlamaPage />} />
              <Route path="etiket/ozel-urun-barkodlama" element={<OzelUrunTanimlamaPage />} />
              <Route path="etiket/ozel-urun-duzeltme" element={<OzelUrunTanimlamaPage />} />
              <Route path="etiket/ozel-urun-tanimlama" element={<OzelUrunTanimlamaPage />} />
              <Route path="etiket/consinye-altin-urun" element={<ConsinyeUrunPanoPage tip="altin" />} />
              <Route path="etiket/konsinye-altin-urun" element={<ConsinyeUrunPanoPage tip="altin" />} />
              <Route path="etiket/consinye-ozel-urun" element={<ConsinyeUrunPanoPage tip="ozel" />} />
              <Route path="etiket/konsinye-ozel-urun" element={<ConsinyeUrunPanoPage tip="ozel" />} />
              <Route path="etiket/altin-etiket-tasarimi" element={<UrunEtiketTasarimiPage />} />
              <Route path="etiket/ozel-urun-etiket-tasarimi" element={<UrunEtiketTasarimiPage />} />
              <Route path="etiket/tasarim" element={<UrunEtiketTasarimiPage />} />
              <Route path="etiket/fiyat-etiketi" element={<FiyatAyarEtiketleriPage />} />
              <Route path="etiket/sayim-fisi" element={<BarkodluSayimFisiPage />} />
              <Route path="etiket/barkodlu-sayim-fisi" element={<BarkodluSayimFisiPage />} />
              <Route path="etiket/altin-urun-stogu" element={<UrunStoguPage tip="altin" />} />
              <Route path="etiket/ozel-urun-stogu" element={<UrunStoguPage tip="ozel" />} />
              <Route path="etiket/rfid" element={<RfidEtiketUretimPage />} />
              <Route path="etiket/rfid-etiket-uretim" element={<RfidEtiketUretimPage />} />
              <Route path="etiket/rfid-sayim" element={<RfidSayimPage />} />
              <Route path=":section/*" element={<ModulePage />} />

              <Route path="*" element={<ModulePage />} />
            </Route>
          </Route>

          {/* Catch-all redirect to /dashboard (which will route to /login if unauthenticated) */}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </ToastProvider>
    </AuthProvider>
  );
}