import React, { useState, useMemo, useCallback, useRef } from "react";
import MenuYetkileriAlani from "./MenuYetkileriAlani";
import KisayolYetkileriAlani, { digerKodlar, kisayolKodlari } from "./KisayolYetkileriAlani";
import { KullaniciGorunumService } from "../../services/kullaniciGorunumService";
import { DIZAYN_AYAR_SECENEKLERI, kartAyariOku } from "../../../Backend/src/services/belge/fisDizayn";

import {
  Card,
  Row,
  Col,
  Nav,
  Tab,
  Form,
  Button,
  Badge,
  Modal,
  Alert,
  Table,
  InputGroup,
  Dropdown,
} from "react-bootstrap";
import {
  IconUser,
  IconKey,
  IconCash,
  IconCheck,
  IconDatabase,
  IconFileCertificate,
  IconSearch,
  IconEye,
  IconEyeOff,
  IconPalette,
  IconAdjustments,
  IconShieldLock,
  IconPrinter,
  IconZoomIn,
  IconExchange,
  IconPercentage,
  IconServer,
  IconPlus,
  IconAlertCircle,
  IconSparkles,
  IconItalic,
  IconBold,
  IconLetterCase,
  IconTypography,
  IconX,
  IconChevronDown,
  IconBinoculars,
  IconLayoutSidebar,
  IconLayoutNavbar,
  IconTools,
  IconCoins,
  IconUserCheck,
} from "@tabler/icons-react";

import ERPToolbar from "components/common/ERPToolbar";
import { printReportTable } from "../../utils/printReport";
import { UserService, UserProfileDto } from "../../services/userService";
import { CashDeskService } from "../../services/cashDeskService";
import { CariService, CariKartItem } from "../../services/cariService";
import LookupModal from "../../components/common/LookupModal";

import { useAuth } from "../../context/AuthContext";
import { AuthService } from "../../services/authService";
import { SistemService } from "../../services/sistemService";
import { StatisticService, StatisticItem } from "../../services/statisticService";
import { PrinterService, YaziciItem } from "../../services/printerService";
import { onlyDecimal, onlyDigits, blockNonNumericKeys } from "../../utils/numericInput";
import { SIDEBAR_STYLES, sanitizeSidebarStyle, isHeaderNavStyle } from "../../hooks/useSidebarStyle";
import { SidebarStylePreview } from "../../components/theme/SidebarStylePreview";
import { SidebarStyleSecimModal } from "../../components/theme/SidebarStyleSecimModal";
import { CariKartAtamaModal } from "./CariKartAtamaModal";


export type UserProfile = UserProfileDto;


export const FONT_CATALOG = [
  // Sans-Serif (Modern & Okunaklı)
  { label: "Inter (Modern Web UI)", value: "Inter, sans-serif", category: "Sans-Serif" },
  { label: "Roboto (Google Standart)", value: "Roboto, sans-serif", category: "Sans-Serif" },
  { label: "Poppins (Modern Yuvarlak)", value: "Poppins, sans-serif", category: "Sans-Serif" },
  { label: "Montserrat (Geometrik & Şık)", value: "Montserrat, sans-serif", category: "Sans-Serif" },
  { label: "Outfit (Lüks & Çağdaş)", value: "Outfit, sans-serif", category: "Sans-Serif" },
  { label: "Plus Jakarta Sans (Temiz Kurumsal)", value: "Plus Jakarta Sans, sans-serif", category: "Sans-Serif" },
  { label: "Public Sans (Resmi Standart)", value: "Public Sans, sans-serif", category: "Sans-Serif" },
  { label: "DM Sans (Modern Minimal)", value: "DM Sans, sans-serif", category: "Sans-Serif" },
  { label: "Open Sans (Evrensel Sans)", value: "Open Sans, sans-serif", category: "Sans-Serif" },
  { label: "Lato (Ferah & Denge)", value: "Lato, sans-serif", category: "Sans-Serif" },
  { label: "Nunito (Yumuşak Hatlı)", value: "Nunito, sans-serif", category: "Sans-Serif" },
  { label: "Raleway (Zarif İnce)", value: "Raleway, sans-serif", category: "Sans-Serif" },
  { label: "Work Sans (Endüstriyel)", value: "Work Sans, sans-serif", category: "Sans-Serif" },
  { label: "Rubik (Modern Kübik)", value: "Rubik, sans-serif", category: "Sans-Serif" },
  { label: "Urbanist (Geometrik Estetik)", value: "Urbanist, sans-serif", category: "Sans-Serif" },
  { label: "Manrope (Net & Keskin)", value: "Manrope, sans-serif", category: "Sans-Serif" },
  { label: "Lexend (Hızlı Okunabilir)", value: "Lexend, sans-serif", category: "Sans-Serif" },
  { label: "Quicksand (Yuvarlak Başlık)", value: "Quicksand, sans-serif", category: "Sans-Serif" },
  { label: "Segoe UI (Windows Standart)", value: "Segoe UI, sans-serif", category: "Sans-Serif" },
  { label: "Tahoma (ERP Klasik)", value: "Tahoma, sans-serif", category: "Sans-Serif" },
  { label: "Arial (Standart Sans)", value: "Arial, sans-serif", category: "Sans-Serif" },
  { label: "Calibri (Modern Ofis)", value: "Calibri, sans-serif", category: "Sans-Serif" },
  { label: "Verdana (Geniş Okunaklı)", value: "Verdana, sans-serif", category: "Sans-Serif" },
  { label: "Trebuchet MS (Kurumsal Sans)", value: "Trebuchet MS, sans-serif", category: "Sans-Serif" },
  { label: "Helvetica (Temiz & Düz)", value: "Helvetica, sans-serif", category: "Sans-Serif" },
  { label: "MS Sans Serif (Delphi Klasik)", value: "MS Sans Serif, sans-serif", category: "Sans-Serif" },

  // Serif (Lüks Vitrin, Mücevher, Altın & Sarrafiye)
  { label: "Cinzel (Altın Sarraf Klasik)", value: "Cinzel, serif", category: "Serif" },
  { label: "Playfair Display (Lüks Vitrin Serif)", value: "Playfair Display, serif", category: "Serif" },
  { label: "Bodoni Moda (Moda & Mücevher)", value: "Bodoni Moda, serif", category: "Serif" },
  { label: "Cormorant Garamond (Klasik Zarafet)", value: "Cormorant Garamond, serif", category: "Serif" },
  { label: "EB Garamond (Geleneksel Sarraf)", value: "EB Garamond, serif", category: "Serif" },
  { label: "Marcellus (Roma Tarzı Serif)", value: "Marcellus, serif", category: "Serif" },
  { label: "Prata (Zarif Başlık Serif)", value: "Prata, serif", category: "Serif" },
  { label: "Lora (Zarif Gövde Serif)", value: "Lora, serif", category: "Serif" },
  { label: "Libre Baskerville (Kitap Serif)", value: "Libre Baskerville, serif", category: "Serif" },
  { label: "Merriweather (Okunaklı Serif)", value: "Merriweather, serif", category: "Serif" },
  { label: "Georgia (Klasik Serif)", value: "Georgia, serif", category: "Serif" },
  { label: "Times New Roman (Standart Serif)", value: "Times New Roman, serif", category: "Serif" },

  // Monospace & Finans
  { label: "Fira Code (Modern Sayısal / Finans)", value: "Fira Code, monospace", category: "Monospace" },
  { label: "JetBrains Mono (Sayısal Monospace)", value: "JetBrains Mono, monospace", category: "Monospace" },
  { label: "IBM Plex Mono (Kurumsal Monospace)", value: "IBM Plex Mono, monospace", category: "Monospace" },
  { label: "Roboto Mono (Google Monospace)", value: "Roboto Mono, monospace", category: "Monospace" },
  { label: "Space Mono (Geometrik Monospace)", value: "Space Mono, monospace", category: "Monospace" },
  { label: "Source Code Pro (Temiz Monospace)", value: "Source Code Pro, monospace", category: "Monospace" },
  { label: "Oswald (Kompakt Finans Başlık)", value: "Oswald, sans-serif", category: "Monospace" },
  { label: "Consolas (Sayısal Monospace)", value: "Consolas, monospace", category: "Monospace" },
  { label: "Courier New (Klasik Daktilo)", value: "Courier New, monospace", category: "Monospace" },

  // Handwriting / El Yazısı
  { label: "Caveat (Doğal El Yazısı)", value: "Caveat, cursive", category: "El Yazısı" },
  { label: "Dancing Script (Zarif El Yazısı)", value: "Dancing Script, cursive", category: "El Yazısı" },
  { label: "Great Vibes (Kaligrafi İmza)", value: "Great Vibes, cursive", category: "El Yazısı" },
  { label: "Pacifico (Fırça Yazısı)", value: "Pacifico, cursive", category: "El Yazısı" },
  { label: "Sacramento (İnce İmza)", value: "Sacramento, cursive", category: "El Yazısı" },
];

/**
 * Dropdown Menu with Live Typography Preview:
 * Her fontun adının yanında o fontla canlı olarak render edilen `Abc / ABC 123 ₺` önizleme kartı yer alır.
 */
export const FontSelectDropdown: React.FC<{
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
}> = ({ value, onChange, placeholder = "Font Seçin" }) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("Tümü");

  const currentFontObj = FONT_CATALOG.find(
    (f) => f.value === value || f.value.toLowerCase().startsWith(value.split(",")[0].toLowerCase())
  );
  const currentLabel = currentFontObj ? currentFontObj.label.split(" (")[0] : value.split(",")[0] || placeholder;

  const categories = ["Tümü", "Sans-Serif", "Serif", "Monospace", "El Yazısı"];

  const filteredFonts = useMemo(() => {
    return FONT_CATALOG.filter((f) => {
      const matchesSearch =
        f.label.toLowerCase().includes(searchTerm.toLowerCase()) ||
        f.value.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesCategory = selectedCategory === "Tümü" || f.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }, [searchTerm, selectedCategory]);

  return (
    <Dropdown className="d-inline-block">
      <Dropdown.Toggle
        variant="light"
        size="sm"
        className="d-flex align-items-center justify-content-between border text-start bg-white shadow-none px-2.5 py-1.5 rounded-2"
        style={{ width: "240px" }}
      >
        <div className="d-flex align-items-center gap-1.5 overflow-hidden me-1">
          <span className="text-truncate fw-semibold small" style={{ maxWidth: "115px" }}>
            {currentLabel}
          </span>
          <span
            className="badge bg-light text-primary border"
            style={{ fontFamily: value, fontSize: "11px", letterSpacing: "0.3px" }}
          >
            Abc/ABC ₺
          </span>
        </div>
        <IconChevronDown size={14} className="text-muted ms-auto" />
      </Dropdown.Toggle>

      <Dropdown.Menu
        className="p-2 shadow-lg border rounded-3 dropdown-menu-end"
        style={{ width: "380px", maxHeight: "380px", overflowY: "auto", zIndex: 1060 }}
      >
        {/* Arama ve Filtre */}
        <div className="px-1 pb-2 border-bottom mb-2 sticky-top bg-white">
          <InputGroup size="sm" className="mb-2">
            <InputGroup.Text className="bg-light text-muted border-end-0">
              <IconSearch size={14} />
            </InputGroup.Text>
            <Form.Control
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="border-start-0 bg-light"
              autoFocus
            />
            {searchTerm && (
              <Button variant="light" size="sm" onClick={() => setSearchTerm("")}>
                <IconX size={12} />
              </Button>
            )}
          </InputGroup>

          {/* Kategori Filtre Butonları */}
          <div className="d-flex gap-1 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <Badge
                key={cat}
                bg={selectedCategory === cat ? "primary" : "light"}
                text={selectedCategory === cat ? "white" : "dark"}
                className="border px-2 py-1 user-select-none"
                style={{ cursor: "pointer", fontSize: "11px" }}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedCategory(cat);
                }}
              >
                {cat}
              </Badge>
            ))}
          </div>
        </div>

        {/* Font Listesi */}
        <div className="d-flex flex-column gap-1">
          {filteredFonts.length === 0 ? (
            <div className="text-center text-muted small py-3">Eşleşen font bulunamadı</div>
          ) : (
            filteredFonts.map((f) => {
              const isSelected =
                value === f.value || value.toLowerCase().startsWith(f.value.split(",")[0].toLowerCase());
              return (
                <Dropdown.Item
                  key={f.value}
                  active={isSelected}
                  onClick={() => onChange(f.value)}
                  className={`d-flex align-items-center justify-content-between p-2 rounded-2 ${isSelected ? "bg-primary text-white" : "hover-bg-light"
                    }`}
                  style={{ cursor: "pointer" }}
                >
                  <div className="d-flex flex-column me-2 text-truncate" style={{ maxWidth: "160px" }}>
                    <span className="fw-semibold small text-truncate">{f.label}</span>
                    <span
                      className="small"
                      style={{ fontSize: "10px", opacity: isSelected ? 0.9 : 0.6 }}
                    >
                      {f.category}
                    </span>
                  </div>

                  {/* Yanında Fontun Birebir Yazılmış Canlı Önizlemesi: Abc / ABC 123 ₺ */}
                  <div
                    className={`px-2 py-1 rounded text-nowrap ms-auto border ${isSelected ? "bg-white text-dark border-white" : "bg-light text-dark"
                      }`}
                    style={{
                      fontFamily: f.value,
                      fontSize: "13px",
                      lineHeight: "1.2",
                    }}
                  >
                    Abc / ABC 123 ₺
                  </div>
                </Dropdown.Item>
              );
            })
          )}
        </div>
      </Dropdown.Menu>
    </Dropdown>
  );
};


import {
  THEME_PRESETS,
  ThemePreset,
} from "../../services/themePresetService";
export type { ThemePreset };
export { THEME_PRESETS };


/** Kullanıcı listesi tek sayfada (firmada bu kadar kullanıcı olmaz) */
const TUM_KULLANICILAR = 1000;
const defaultNewUserTemplate: UserProfile = {
  id: "",

  username: "",
  fullName: "",
  role: "Kasa / Vezne Sorumlusu",
  password: "",
  cashierCode: "",
  isActive: true,

  isSysAdmin: false,
  displayDays: 0,
  hasWorkspacePerm: true,
  hasDateChangePerm: false,
  hasCommissionPerm: false,
  hasSlipNoChangePerm: false,
  hasCashDeskBalanceCheck: false,
  canViewAccountBalance: true,
  canViewOpenTermTrans: false,
  hasSlipBankAccountPerm: false,
  hasSlipAmountChangePerm: false,
  isSuspiciousTransAuth: false,
  noCrossRateCheck: false,
  hasVezneLastTransactionsPerm: false,
  hasOnlyOwnRecordsPerm: false,
  cariSinirlamaTipi: 0,
  atananCariIdler: [],

  printerId: "1",
  horizontalZoom: 0,
  verticalZoom: 0,
  hasCommissionRate: false,
  commissionRate: "0.00",
  ratePermType: "Var",
  ratePermValue: "0.00",
  milyemPermType: "Var",
  milyemPermValue: "0.00",
  iscilikGirisSekli: 0,
  dovizZiynetGirisSekli: 0,
  altinHesaplamaSekli: 0,
  paraUstuVar: true,
  dovizFisiSatirModu: false,
  dovizFisDizayn: null,
  sarrafFisDizayn: null,
  sadeceDovizFisiGorebilir: false,
  onayAlinacakVezneId: null,
  onayAlinacakIslemler: [],

  menuPerms: {
    mainMenu: "Tam Yetki",
    cashier: "Tam Yetki",
    safe: "Tam Yetki",
    exchange: "Tam Yetki",
    accounts: "Tam Yetki",
    admin: "Yetki Yok",
    accounting: "Yetki Yok",
    reports: "Tam Yetki",
    consolidatedReports: "Yetki Yok",
    techOps: "Yetki Yok",
    movementType: "Tam Yetki",
  },

  buyStatCode: "",
  sellStatCode: "",
  arbitrageBuyStatCode: "",
  arbitrageSellStatCode: "",

  integratorUsername: "",
  integratorPassword: "",
  isEDocumentActive: false,
  masakUsername: "",
  masakPassword: "",
  hasMasakWarning: false,
  noDeviationWarning: false,
  canBeOutsideCounterRate: false,

  appearance: {
    enableProgramTheme: true,
    programBgColor: "#f8fafc",
    programTextColor: "#0f172a",
    programFont: "Segoe UI, sans-serif",
    gridHeaderBgColor: "#cbe5ff",
    gridBgColor: "#ffffff",
    gridFont: "Segoe UI, sans-serif",
    windowBgColor: "#ffffff",
    windowTextColor: "#000000",
    windowFocusColor: "#e2e8f0",

    enableMenuTheme: true,
    menuBgColor: "#bfe0ff",
    menuSelectedBgColor: "#ff80ff",
    menuFont: "Segoe UI, sans-serif",
    menuHeaderBgColor: "#000080",
    menuHeaderFont: "Segoe UI, sans-serif",
    menuBackdropColor: "#ff8080",

    enableBuyHeaderTheme: false,
    buyHeaderBgColor: "#e2e8f0",
    buyHeaderTextColor: "#000000",

    enableSellHeaderTheme: false,
    sellHeaderBgColor: "#e2e8f0",
    sellHeaderTextColor: "#000000",

    sidebarStyle: "classic",
  },
};

const ensureUserSidebarStyle = (u: any): UserProfile => {
  if (!u) return u;
  const currentApp = u.appearance || {};
  const rawStyle = currentApp.sidebarStyle;
  const finalStyle = rawStyle ? sanitizeSidebarStyle(rawStyle) : "classic";
  const normalizedRateType = u.ratePermType === "Limitli" ? "Yüzde" : (u.ratePermType || "Var");
  const normalizedRateValue = (u.ratePermValue !== undefined && u.ratePermValue !== null)
    ? String(u.ratePermValue)
    : "0.00";
  const normalizedMilyemType = u.milyemPermType === "Limitli" ? "Yüzde" : (u.milyemPermType || "Var");
  const normalizedMilyemValue = (u.milyemPermValue !== undefined && u.milyemPermValue !== null)
    ? String(u.milyemPermValue)
    : "0.00";

  return {
    ...u,
    ratePermType: normalizedRateType,
    ratePermValue: normalizedRateValue,
    milyemPermType: normalizedMilyemType,
    milyemPermValue: normalizedMilyemValue,
    dovizZiynetGirisSekli: u.dovizZiynetGirisSekli !== undefined ? Number(u.dovizZiynetGirisSekli) : 0,
    altinHesaplamaSekli: u.altinHesaplamaSekli !== undefined ? Number(u.altinHesaplamaSekli) : 0,
    paraUstuVar: u.paraUstuVar !== undefined ? Boolean(u.paraUstuVar) : true,
    dovizFisiSatirModu: Boolean(u.dovizFisiSatirModu),
    dovizFisDizayn: u.dovizFisDizayn ?? null,
    sarrafFisDizayn: u.sarrafFisDizayn ?? null,
    sadeceDovizFisiGorebilir: Boolean(u.sadeceDovizFisiGorebilir),
    onayAlinacakVezneId: u.onayAlinacakVezneId != null && Number(u.onayAlinacakVezneId) > 0 ? Number(u.onayAlinacakVezneId) : null,
    onayAlinacakIslemler: Array.isArray(u.onayAlinacakIslemler) ? u.onayAlinacakIslemler : [],
    cariSinirlamaTipi: u.cariSinirlamaTipi !== undefined ? Number(u.cariSinirlamaTipi) : 0,
    atananCariIdler: Array.isArray(u.atananCariIdler) ? u.atananCariIdler : [],
    appearance: {
      ...defaultNewUserTemplate.appearance,
      ...currentApp,
      sidebarStyle: finalStyle,
    },
  };
};

const UserDefinitionsPage: React.FC = () => {
  const { user: authUser, refreshUser } = useAuth();
  // Hızlı menü (üst kısayol) ve üst çubuk düğmeleri: kullanıcı görünümü tablosundaki kapalı kodlar
  // (docs/KULLANICI_GORUNUM_YOL_HARITASI.md, G10). Yalnız yönetici okur/yazar; kart kaydıyla birlikte kaydedilir.
  const [kisayolKapali, setKisayolKapali] = useState<string[]>([]);
  const kisayolYuklenen = useRef<{ id: string; kapali: string[] } | null>(null);
  // Kullanıcı adı yazılırken adı tutan kart kendiliğinden açılır; o kartın kimliği ve yazmaya başlamadan önceki durum (yeni kayıt
  // ya da açık kart) burada tutulur. Kart açıkça seçilince / kaydedilince / "Yeni" ile sıfırlanır (bkz. kullaniciAdiniUygula)
  const adEslesmesiRef = useRef<{ id: string; onceki: { yeni: boolean; kart: UserProfile } } | null>(null);
  const rawDb = localStorage.getItem("kuyumcu_erp_active_db");
  const activeDb = rawDb && rawDb !== "test" ? rawDb : "R2016_dvz";
  const rawServer = localStorage.getItem("kuyumcu_erp_active_server");
  const activeServer = rawServer && rawServer !== "test" ? rawServer : "localhost";

  const [users, setUsers] = useState<UserProfile[]>([ensureUserSidebarStyle(defaultNewUserTemplate)]);
  const [userIndex, setUserIndex] = useState<number>(0);
  const [currentUser, setCurrentUser] = useState<UserProfile>(ensureUserSidebarStyle(defaultNewUserTemplate));
  const [isNewRecord, setIsNewRecord] = useState<boolean>(true);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [alertSuccess, setAlertSuccess] = useState<string | null>(null);
  const [alertError, setAlertError] = useState<string | null>(null);
  const [showSidebarStyleModal, setShowSidebarStyleModal] = useState<boolean>(false);
  const [menuOrientationTab, setMenuOrientationTab] = useState<"vertical" | "horizontal">(() =>
    isHeaderNavStyle(currentUser.appearance?.sidebarStyle) ? "horizontal" : "vertical"
  );

  // Cari Kart Sınırlama / Atama State'leri
  const [showCariAtamaModal, setShowCariAtamaModal] = useState<boolean>(false);
  const [cariListesi, setCariListesi] = useState<CariKartItem[]>([]);
  const [cariListesiYukleniyor, setCariListesiYukleniyor] = useState<boolean>(false);

  const handleOpenCariAtamaModal = async () => {
    setShowCariAtamaModal(true);
    if (cariListesi.length === 0) {
      setCariListesiYukleniyor(true);
      try {
        const cariler = await CariService.getCariKartlar(true);
        setCariListesi(cariler || []);
      } catch (err) {
        console.error("Cari kartlar yüklenemedi:", err);
      } finally {
        setCariListesiYukleniyor(false);
      }
    }
  };


  const autoSaveTimerRef = useRef<any>(null);
  const autoSavePermTimerRef = useRef<any>(null);

  const autoSavePermissions = useCallback(
    (patch: Partial<Pick<UserProfile, "ratePermType" | "ratePermValue" | "milyemPermType" | "milyemPermValue">>) => {
      const updatedUser: UserProfile = {
        ...currentUser,
        ...patch,
      };
      // 1. Yalnızca giriş yapan kullanıcının kendi kartı güncelleniyorsa localStorage senkronizasyonu yapılır
      const isSelf =
        authUser?.id &&
        String(currentUser.id) === String(authUser.id) &&
        (authUser.username || "").toLowerCase().trim() === (currentUser.username || "").toLowerCase().trim();
      if (isSelf) {
        try {
          const storedUser = AuthService.getUser();
          if (storedUser) {
            if (patch.ratePermType !== undefined) (storedUser as any).ratePermType = patch.ratePermType;
            if (patch.ratePermValue !== undefined) (storedUser as any).ratePermValue = patch.ratePermValue;
            if (patch.milyemPermType !== undefined) (storedUser as any).milyemPermType = patch.milyemPermType;
            if (patch.milyemPermValue !== undefined) (storedUser as any).milyemPermValue = patch.milyemPermValue;
            localStorage.setItem("kuyumcu_erp_user", JSON.stringify(storedUser));
            window.dispatchEvent(new Event("likya_kullanici_yetki_degisti"));
          }
        } catch { }
      }

      // 2. Mevcut kayıtlı kullanıcıysa veritabanına (TODVZ_KULLANICI) otomatik kaydet
      if (autoSavePermTimerRef.current) {
        clearTimeout(autoSavePermTimerRef.current);
      }
      if (!isNewRecord && updatedUser.id) {
        autoSavePermTimerRef.current = setTimeout(async () => {
          try {
            const toSave = {
              ...updatedUser,
              // Otomatik kayıt şifreye dokunmaz: kutudaki değer (kendi kartında doğrulama, başka kartta yeni şifre) yalnız
              // "Kaydet" ile gider; boş şifre sunucuda mevcut şifreyi korur (ortak alan denetimi 19.11.2026, #17)
              password: "",
              ratePermType: updatedUser.ratePermType === "Limitli" ? "Yüzde" : (updatedUser.ratePermType || "Var"),
              ratePermValue: (updatedUser.ratePermType === "Yüzde" || updatedUser.ratePermType === "Limitli")
                ? String(updatedUser.ratePermValue || "0").replace(/,/g, ".")
                : "0.00",
              milyemPermType: updatedUser.milyemPermType === "Limitli" ? "Yüzde" : (updatedUser.milyemPermType || "Var"),
              milyemPermValue: (updatedUser.milyemPermType === "Yüzde" || updatedUser.milyemPermType === "Limitli")
                ? String(updatedUser.milyemPermValue || "0").replace(/,/g, ".")
                : "0.00",
            };
            await UserService.updateUser(updatedUser.id, toSave);
            setUsers((prev) =>
              prev.map((u) => (String(u.id) === String(updatedUser.id) ? ensureUserSidebarStyle(toSave) : u))
            );
            if (isSelf) {
              await refreshUser().catch(() => { });
              window.dispatchEvent(new Event("likya_kullanici_yetki_degisti"));
            }
          } catch (err) {
            console.warn("Otomatik yetki kaydı hatası:", err);
          }
        }, 250);
      }
    },
    [currentUser, isNewRecord, refreshUser, authUser?.id]
  );

  const autoSaveAppearance = useCallback(
    (newAppearance: UserProfile["appearance"], userToSave?: UserProfile) => {
      const targetUser = userToSave || currentUser;
      const isSelf =
        authUser?.id &&
        String(targetUser?.id) === String(authUser.id) &&
        (authUser.username || "").toLowerCase().trim() === (targetUser?.username || "").toLowerCase().trim();

      // 1. Yalnızca giriş yapan kullanıcının kendi kartı güncelleniyorsa aktif tema/görünüm güncellenir
      if (isSelf) {
        try {
          localStorage.setItem("kuyumcu_active_appearance", JSON.stringify(newAppearance));
          const storedUser = AuthService.getUser();
          if (storedUser) {
            storedUser.appearance = newAppearance;
            localStorage.setItem("kuyumcu_erp_user", JSON.stringify(storedUser));
          }
        } catch (e) {
          console.warn("Yerel depolama görünüm yazma hatası:", e);
        }
        window.dispatchEvent(new CustomEvent("kuyumcu_preview_appearance", { detail: newAppearance }));
      }

      // 2. Veritabanına (MSSQL TODVZ_KULLANICI) kalıcı olarak kaydet
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }

      autoSaveTimerRef.current = setTimeout(async () => {
        try {
          if (isSelf) {
            await UserService.updateMyAppearance(newAppearance).catch((err) => {
              console.warn("updateMyAppearance hatası:", err);
            });
          }

          if (targetUser && targetUser.id) {
            await UserService.updateUser(targetUser.id, {
              ...targetUser,
              appearance: newAppearance,
              password: "", // otomatik kayıt şifreye dokunmaz (#17)
            }).catch((err) => {
              console.warn("UserService.updateUser görünüm hatası:", err);
            });

            // Local users listesini güncelle
            setUsers((prev) =>
              prev.map((u) => (String(u.id) === String(targetUser.id) ? { ...u, appearance: newAppearance } : u))
            );
          }

          if (isSelf) {
            await refreshUser().catch(() => { });
          }
        } catch (err) {
          console.warn("Otomatik görünüm veritabanı kaydı hatası:", err);
        }
      }, 150);
    },
    [currentUser, refreshUser, authUser?.id]
  );


  const handleApplyThemePreset = (preset: ThemePreset) => {
    if (!preset.appearance) return;
    const newAppearance = {
      ...currentUser.appearance,
      ...preset.appearance,
    };
    const updatedUser = {
      ...currentUser,
      appearance: newAppearance,
    };
    setCurrentUser(updatedUser);

    // Anında localStorage + veritabanı kaydı + DOM güncellemesi yap
    autoSaveAppearance(newAppearance, updatedUser);

    setAlertSuccess(`"${preset.name}" tema paketi seçildi ve kalıcı olarak kaydedildi.`);
    setTimeout(() => setAlertSuccess(null), 3500);
  };





  // Yönetim paneli (merkez) açıkken mevcut kullanıcının şifresi buradan yazılmaz; firma yöneticisi sıfırlar
  const merkez = authUser?.merkez;
  // Kullanıcı kartlarını yöneten (sunucudaki kuralla aynı, Y3): merkezde firma yöneticisi ya da kartta sistem yöneticisi
  // (profil kartı her açılışta karttan okur; kesin karar sunucuda) (ortak alan denetimi 19.11.2026, #23)
  const kartYoneticisi = Boolean(merkez?.firmaYoneticisi || authUser?.isSysAdmin);

  const seciliKullaniciId = currentUser?.id ? String(currentUser.id) : "";
  React.useEffect(() => {
    kisayolYuklenen.current = null;
    setKisayolKapali([]);
    if (!kartYoneticisi || !seciliKullaniciId) return;
    let iptal = false;
    KullaniciGorunumService.oku(seciliKullaniciId)
      .then((d) => {
        if (iptal) return;
        kisayolYuklenen.current = { id: seciliKullaniciId, kapali: d.kapali };
        setKisayolKapali(kisayolKodlari(d.kapali));
      })
      .catch(() => undefined);
    return () => {
      iptal = true;
    };
  }, [kartYoneticisi, seciliKullaniciId]);

  /** Kart kaydından sonra kısayol kapatmalarını yazar; Görünüm Ayarları sayfasının menü kapatmaları korunur */
  const kisayollariKaydet = async (id: string) => {
    if (!kartYoneticisi) return;
    const eski = kisayolYuklenen.current?.id === id ? kisayolYuklenen.current.kapali : [];
    const yeni = [...digerKodlar(eski), ...kisayolKapali];
    const ayni = yeni.length === eski.length && yeni.every((k) => eski.includes(k));
    if (ayni) return;
    const d = await KullaniciGorunumService.kaydet(id, yeni);
    kisayolYuklenen.current = { id, kapali: d.kapali };
  };
  // Kurulumda (exe) lisanstaki kullanıcı limiti: doluysa "Yeni" kapalı, aşılmışsa uyarı (bulutta sayım merkezde, burada gösterilmez)
  const [kurulum, setKurulum] = useState(false);
  React.useEffect(() => {
    SistemService.bilgi().then((b) => setKurulum(!!b.kurulum)).catch(() => undefined);
  }, []);
  const kullaniciLimiti = kurulum ? merkez?.kullaniciLimiti ?? null : null;
  // Yönetim paneli açıkken yeni kullanıcıyı yalnız firmanın tek yetkilisi (merkezde Firma Yöneticisi) açar; kartta Sistem
  // Yöneticisi olan diğerleri kartları düzenler ama kullanıcı açamaz (sunucu da reddeder). Kurulumda / merkez kapalıyken kart yöneticisi.
  const kullaniciAcabilir = kurulum || !merkez ? kartYoneticisi : !!merkez.firmaYoneticisi;
  const kayitliKullanici = users.filter((u) => Number(u.id) > 0).length;
  const limitDolu = kullaniciLimiti !== null && kayitliKullanici >= kullaniciLimiti;
  const limitAsildi = kullaniciLimiti !== null && kayitliKullanici > kullaniciLimiti;
  const [geciciSifre, setGeciciSifre] = useState<{ kullaniciAdi: string; sifre: string } | null>(null);
  const [sifreSifirlaOnay, setSifreSifirlaOnay] = useState<boolean>(false);

  const handleSifreSifirla = async () => {
    setSifreSifirlaOnay(false);
    if (!currentUser.id) return;
    try {
      setIsLoading(true);
      setAlertError(null);
      const sonuc = await UserService.sifreSifirla(currentUser.id);
      setGeciciSifre({ kullaniciAdi: currentUser.username, sifre: sonuc.geciciSifre });
    } catch (err: any) {
      setAlertError(err?.message || "Şifre sıfırlanamadı.");
    } finally {
      setIsLoading(false);
    }
  };

  // Modal States
  const [showConsolidatedModal, setShowConsolidatedModal] = useState<boolean>(false);
  const [showEDocumentModal, setShowEDocumentModal] = useState<boolean>(false);
  const [showCashierModal, setShowCashierModal] = useState<boolean>(false);
  const [cashierList, setCashierList] = useState<{ id: number; kod: string; name: string }[]>([]);
  const [showUserLookupModal, setShowUserLookupModal] = useState<boolean>(false);
  const [showPrinterModal, setShowPrinterModal] = useState<boolean>(false);
  const [printerList, setPrinterList] = useState<YaziciItem[]>([]);

  // İstatistik lookup state
  const [istatistikList, setIstatistikList] = useState<StatisticItem[]>([]);
  const [istatistikModalConfig, setIstatistikModalConfig] = useState<{
    show: boolean;
    field: keyof UserProfile;
    title: string;
  }>({ show: false, field: "buyStatCode", title: "" });

  // Check if current user in form is the logged-in user
  const isCurrentUserSelf = useMemo(() => {
    if (!currentUser) return false;
    if (authUser?.id && currentUser.id && String(currentUser.id) === String(authUser.id)) {
      return true;
    }
    if (authUser?.username && currentUser.username && currentUser.username.toLowerCase().trim() === authUser.username.toLowerCase().trim()) {
      return true;
    }
    return false;
  }, [authUser, currentUser]);

  // Selected cashier matching helper for dropdown
  const selectedCashierValue = useMemo(() => {
    const raw = String(currentUser?.cashierCode || (currentUser as any)?.vezneId || "").trim();
    if (!raw) return "";

    // 1. Direct match by id
    const rawNum = parseInt(raw, 10);
    if (!isNaN(rawNum)) {
      const byId = cashierList.find((c) => Number(c.id) === rawNum);
      if (byId) return String(byId.id);
    }

    // 2. Match by exact kod
    const byExactKod = cashierList.find(
      (c) => String(c.kod).toLowerCase() === raw.toLowerCase()
    );
    if (byExactKod) return String(byExactKod.id);

    // 3. Numeric match on kod
    if (!isNaN(rawNum)) {
      const byNumKod = cashierList.find(
        (c) => parseInt(String(c.kod), 10) === rawNum
      );
      if (byNumKod) return String(byNumKod.id);
    }

    return raw;
  }, [currentUser?.cashierCode, (currentUser as any)?.vezneId, cashierList]);

  // printerId = TODVZ_KULLANICI.YAZICI_ID (TODVZ_YAZICI'ya yabancı anahtar), yani yazıcının id'si; SIRA_NO değil.
  // Eşleşme yalnız id ile: sıra no / ad ile gevşek eşleşme, SIRA_NO ≠ YAZICI_ID olan firmada kayıttakinden
  // başka bir yazıcıyı gösteriyordu.
  const selectedPrinter = useMemo(() => {
    const raw = String(currentUser?.printerId || "").trim();
    if (!raw) return null;
    return printerList.find((p) => String(p.id) === raw) || null;
  }, [currentUser?.printerId, printerList]);

  // Consolidated Databases Modal State
  const [dbList, setDbList] = useState([
    { id: "1", name: `${activeDb} (Aktif SQL)`, server: activeServer, active: true },
  ]);

  // Load users from SQL database on mount
  // (sunucu varsayılan 50'lik sayfa veriyordu: liste ve kurulumdaki "N / limit" sayısı ilk sayfadan hesaplanıyordu)
  const loadUsersFromDb = async (selectIndex?: number) => {
    try {
      setIsLoading(true);
      const [res, cashiers] = await Promise.all([
        UserService.listUsers({ limit: TUM_KULLANICILAR }),
        CashDeskService.getVezneler().catch(async () => {
          const c = await UserService.getCashiers().catch(() => []);
          return c.map((item: any) => ({
            id: item.id,
            kod: item.kod || String(item.id),
            ad: item.name || `Vezne ${item.id}`,
          }));
        }),
        StatisticService.getStatistics().then(setIstatistikList).catch(() => { }),
        PrinterService.getYazicilar().then(setPrinterList).catch(() => { }),
      ]);

      const mappedCashiers = (cashiers || []).map((v: any) => ({
        id: v.id,
        kod: (v.kod !== undefined && v.kod !== null && String(v.kod).trim() !== "")
          ? String(v.kod).trim()
          : String(v.id),
        name: (v.ad || v.name || "").trim() || `Vezne ${v.id}`,
      }));
      setCashierList(mappedCashiers);

      const rawDbUsers = (res.data || []).map(ensureUserSidebarStyle);
      const dbUsers = kartYoneticisi
        ? rawDbUsers
        : rawDbUsers.filter((u) =>
            (authUser?.id && String(u.id) === String(authUser.id)) ||
            (authUser?.username && u.username?.toLowerCase().trim() === authUser.username.toLowerCase().trim())
          );
      setUsers(dbUsers);

      if (dbUsers.length > 0) {
        let targetIdx = 0;
        if (selectIndex !== undefined && selectIndex >= 0) {
          targetIdx = Math.min(selectIndex, dbUsers.length - 1);
        } else {
          // Giriş yapmış kullanıcıyı bul (önce kullanıcı adına göre, yoksa ID'ye göre) veya ilk kullanıcıyı getir
          const byUsernameIdx = authUser?.username
            ? dbUsers.findIndex((u) => u.username?.toLowerCase().trim() === authUser.username.toLowerCase().trim())
            : -1;
          const byIdIdx = authUser?.id
            ? dbUsers.findIndex((u) => String(u.id) === String(authUser.id))
            : -1;
          const authIdx = byUsernameIdx !== -1 ? byUsernameIdx : byIdIdx;
          targetIdx = authIdx !== -1 ? authIdx : 0;
        }

        adEslesmesiRef.current = null;
        setUserIndex(targetIdx);
        const selectedUser = ensureUserSidebarStyle(JSON.parse(JSON.stringify(dbUsers[targetIdx])));

        // Eğer yerel depolamada aktif bir görünüm varsa ve aktif kullanıcıysa, formu bu görünümle senkronize et
        const cachedApp = localStorage.getItem("kuyumcu_active_appearance");
        if (cachedApp && (!authUser?.id || String(selectedUser.id) === String(authUser.id))) {
          try {
            selectedUser.appearance = { ...selectedUser.appearance, ...JSON.parse(cachedApp) };
            if (!selectedUser.appearance.sidebarStyle) {
              selectedUser.appearance.sidebarStyle = "classic";
            }
          } catch { }
        }

        setCurrentUser(ensureUserSidebarStyle(selectedUser));
        setIsNewRecord(false);
      } else {
        setUserIndex(0);
        setCurrentUser(ensureUserSidebarStyle({
          ...defaultNewUserTemplate,
          id: "",
          username: "",
          fullName: "",
          password: "",
          cashierCode: mappedCashiers.length > 0 ? String(mappedCashiers[0].id) : "01",
          isActive: true,
        }));
        setIsNewRecord(true);
      }
    } catch (err: any) {

      console.warn("SQL Server'dan kullanıcılar yüklenirken fallback kullanılıyor:", err.message);
      setUsers([defaultNewUserTemplate]);
      setCurrentUser(defaultNewUserTemplate);
      setIsNewRecord(true);
    } finally {
      setIsLoading(false);
    }
  };

  React.useEffect(() => {
    loadUsersFromDb();
  }, []);



  // Helper to update field
  const updateField = <K extends keyof UserProfile>(field: K, value: UserProfile[K]) => {
    setCurrentUser((prev) => ({ ...prev, [field]: value }));
  };

  /**
   * Kullanıcı adı yazıldıkça: adı tutan başka bir kayıt varsa o kart yüklenir. Tutan kayıt yoksa açık (kayıtlı) kartın adı
   * değiştiriliyordur: kart kimliği korunur, kayıtta ad güncellenir. Yeni kullanıcı yalnız "Yeni" ile açılır — önceden ad
   * değiştirmek yeni kayıt açıyordu. Şifre kutusundaki değer yalnız kendi kartına geçerken korunur (kendi kartında doğrulama
   * şifresidir); başka karta yöneticinin yazdığı yeni şifre taşınmaz. (ortak alan denetimi 19.11.2026, #17)
   */
  const kullaniciAdiniUygula = (newVal: string, yazarken: boolean) => {
    const cleanVal = newVal.replace(/\s+/g, "");
    const trimmed = cleanVal.trim().toLowerCase();
    const matched = trimmed
      ? users.find((u) => u.username && u.username.toLowerCase().trim() === trimmed)
      : undefined;

    if (matched) {
      if (String(matched.id) === String(currentUser.id) && !isNewRecord) {
        setCurrentUser((prev) => ({ ...prev, username: cleanVal }));
        return;
      }
      // Yazmaya başlamadan önceki durum bir kez saklanır (ali → alican gibi zincirde ilk durum korunur)
      const oncekiEslesme = adEslesmesiRef.current;
      adEslesmesiRef.current = {
        id: String(matched.id),
        onceki: oncekiEslesme && oncekiEslesme.id === String(currentUser.id)
          ? oncekiEslesme.onceki
          : { yeni: isNewRecord, kart: currentUser },
      };
      const matchedIdx = users.findIndex((u) => String(u.id) === String(matched.id));
      if (matchedIdx !== -1) setUserIndex(matchedIdx);
      const kendiKarti = !!authUser?.id && String(matched.id) === String(authUser.id);
      setCurrentUser(
        ensureUserSidebarStyle({
          ...JSON.parse(JSON.stringify(matched)),
          password: kendiKarti ? currentUser.password || "" : "",
        })
      );
      setIsNewRecord(false);
    } else if (adEslesmesiRef.current && adEslesmesiRef.current.id === String(currentUser.id)) {
      // Açık kart adla eşleşip kendiliğinden açılmıştı ve yazılan ad artık onu tutmuyor: o kart yeniden adlandırılmaz, yazmaya
      // başlamadan önceki duruma dönülür. Yoksa "ali" varken yeni kullanıcı "ali2" yazan yönetici ali'nin kartını eziyordu.
      if (!(yazarken || trimmed)) return;
      const { yeni, kart } = adEslesmesiRef.current.onceki;
      adEslesmesiRef.current = null;
      if (!yeni) {
        const oncekiIdx = users.findIndex((u) => String(u.id) === String(kart.id));
        if (oncekiIdx !== -1) setUserIndex(oncekiIdx);
      }
      setIsNewRecord(yeni);
      setCurrentUser({ ...kart, ...(yeni ? { id: "" } : {}), username: cleanVal });
    } else if (!isNewRecord && currentUser.id) {
      // Açık kartın adı değiştiriliyor (boşaltılsa da kimlik kalır; kayıtta boş ad kabul edilmez)
      if (yazarken || trimmed) setCurrentUser((prev) => ({ ...prev, username: cleanVal }));
    } else if (yazarken || trimmed) {
      setIsNewRecord(true);
      setCurrentUser((prev) => ({ ...prev, id: "", username: cleanVal }));
    }
  };
  const handleUsernameChange = (newVal: string) => kullaniciAdiniUygula(newVal, true);
  const handleUsernameBlur = (newVal: string) => kullaniciAdiniUygula(newVal, false);

  const handleInputFocusOrClick = (
    e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement> | React.MouseEvent<HTMLInputElement | HTMLTextAreaElement>,
    _field?: keyof UserProfile
  ) => {
    e.currentTarget.select();
  };

  /** İstatistik lookup açar — seçilince ilgili stat kod alanını günceller */
  const openIstatistikLookup = (field: keyof UserProfile, title: string) => {
    setIstatistikModalConfig({ show: true, field, title });
  };

  /** Alış için (0-ALIŞ ve 2-ALIŞ-SATIŞ), Satış için (1-SATIŞ ve 2-ALIŞ-SATIŞ) filtreler */
  const filteredIstatistikList = useMemo(() => {
    const field = istatistikModalConfig.field;
    if (field === "buyStatCode" || field === "arbitrageBuyStatCode") {
      return istatistikList.filter((s) => {
        const ft = Number(s.fisTipi);
        return ft === 0 || ft === 2;
      });
    } else if (field === "sellStatCode" || field === "arbitrageSellStatCode") {
      return istatistikList.filter((s) => {
        const ft = Number(s.fisTipi);
        return ft === 1 || ft === 2;
      });
    }
    return istatistikList;
  }, [istatistikList, istatistikModalConfig.field]);

  /** Seçili stat koda ait istatistik kaydını döndürür (adını göstermek için) */
  const getIstatistikNameByKod = (kod?: string | null): string => {
    if (!kod) return "";
    const clean = (kod || "").trim().toLowerCase();
    const it = istatistikList.find(
      (s) =>
        (s.kod || "").trim().toLowerCase() === clean ||
        String(s.id) === clean
    );
    return it ? `${it.kod} - ${it.aciklama || ""}`.trim() : kod;
  };


  const updateAppearanceField = <K extends keyof UserProfile["appearance"]>(
    field: K,
    value: UserProfile["appearance"][K]
  ) => {
    const updatedAppearance = {
      ...currentUser.appearance,
      [field]: value,
    };
    if (!updatedAppearance.sidebarStyle) {
      updatedAppearance.sidebarStyle = "classic";
    }
    const updatedUser = ensureUserSidebarStyle({
      ...currentUser,
      appearance: updatedAppearance,
    });

    setCurrentUser(updatedUser);

    // Anında localStorage + DOM + veritabanı kaydı
    autoSaveAppearance(updatedAppearance, updatedUser);
  };




  const updateMenuPerm = (menuKey: keyof UserProfile["menuPerms"], value: string) => {
    setCurrentUser((prev) => ({
      ...prev,
      menuPerms: { ...prev.menuPerms, [menuKey]: value },
    }));
  };

  const [showSadeceDovizWarnModal, setShowSadeceDovizWarnModal] = useState(false);
  const [showOnayVezneModal, setShowOnayVezneModal] = useState(false);
  const [onayVezneInput, setOnayVezneInput] = useState("");
  const [onayVezneSearch, setOnayVezneSearch] = useState("");
  const [showOnayIslemlerModal, setShowOnayIslemlerModal] = useState(false);
  const [onayIslemSearch, setOnayIslemSearch] = useState("");

  const ONAY_ISLEM_LISTESI = [
    { kod: "DOVIZ_FIS", ad: "Döviz Fişi (Kayıt / Düzeltme)", grup: "Fiş İşlemleri" },
    { kod: "SARRAF_FIS", ad: "Sarraf Fişi (Kayıt / Düzeltme)", grup: "Fiş İşlemleri" },
    { kod: "PERAKENDE_FIS", ad: "Perakende Fişi (Kayıt / Düzeltme)", grup: "Fiş İşlemleri" },
    { kod: "TICARI_SATIS", ad: "Ticari Satış / İade Fişi", grup: "Fiş İşlemleri" },
    { kod: "VEZNE_TRANSFER", ad: "Vezne Transferi", grup: "Vezne" },
    { kod: "CARI_KART", ad: "Cari Kart (Kayıt / Düzeltme)", grup: "Cari" },
    { kod: "CARI_HAREKET", ad: "Cari Hareket (Kayıt / Düzeltme)", grup: "Cari" },
    { kod: "CARI_DEKONT", ad: "Cari Emanet / Dekont", grup: "Cari" },
    { kod: "KASA_HAREKET", ad: "Kasa / Hesap Hareketi", grup: "Kasa & Banka" },
    { kod: "BANKA_HAREKET", ad: "Banka Hareketi", grup: "Kasa & Banka" },
  ];

  const toggleOnayIslem = (kod: string) => {
    const mevcut = Array.isArray(currentUser.onayAlinacakIslemler) ? currentUser.onayAlinacakIslemler : [];
    const next = mevcut.includes(kod) ? mevcut.filter((x) => x !== kod) : [...mevcut, kod];
    updateField("onayAlinacakIslemler", next);
  };

  React.useEffect(() => {
    const id = currentUser.onayAlinacakVezneId;
    if (!id) {
      setOnayVezneInput("");
      return;
    }
    const found = cashierList.find((c) => Number(c.id) === Number(id));
    if (found) {
      setOnayVezneInput(found.kod ? `${found.kod} - ${found.name}` : found.name);
    } else {
      setOnayVezneInput(String(id));
    }
  }, [currentUser.onayAlinacakVezneId, cashierList]);

  const handleSave = async (bypassSadeceDovizConfirm?: unknown) => {
    if (bypassSadeceDovizConfirm !== true && Boolean(currentUser.sadeceDovizFisiGorebilir)) {
      setShowSadeceDovizWarnModal(true);
      return;
    }
    try {
      setIsLoading(true);
      setAlertError(null);

      const trimmedUsername = (currentUser.username || "").trim();
      if (!trimmedUsername) {
        setAlertError("Lütfen kullanıcı adı alanını doldurunuz.");
        setTimeout(() => setAlertError(null), 2500);
        return;
      }

      if (trimmedUsername.includes(" ")) {
        setAlertError("Kullanıcı adında boşluk karakteri kullanılamaz.");
        setTimeout(() => setAlertError(null), 2500);
        return;
      }

      const cashierVal = String(currentUser.cashierCode ?? "").trim();
      if (!cashierVal) {
        setAlertError("Lütfen vezne numarasını doldurunuz.");
        setTimeout(() => setAlertError(null), 2500);
        return;
      }

      const passwordVal = (currentUser.password || "").trim();

      // Açık kart giriş yapan kullanıcıya aitse ve farklı bir kullanıcı adı + şifre girildiyse:
      // Giriş yapan kullanıcının kaydı değişmeden, ekrandaki tüm ayarlarla sıfırdan YENİ kullanıcı oluşturulur.
      const acikKart = !isNewRecord && currentUser.id
        ? users.find((u) => String(u.id) === String(currentUser.id))
        : undefined;
      const girisYapanKarti =
        !!acikKart && !!authUser?.id && String(acikKart.id) === String(authUser.id);
      const baskaKullaniciAdiGirildi =
        girisYapanKarti &&
        kartYoneticisi &&
        (acikKart.username || "").toLowerCase().trim() !== trimmedUsername.toLowerCase() &&
        Boolean(passwordVal);

      const existingUser = baskaKullaniciAdiGirildi ? undefined : acikKart;
      const adCakisan = users.find(
        (u) => u.username && u.username.toLowerCase().trim() === trimmedUsername.toLowerCase() && String(u.id) !== String(existingUser?.id ?? "")
      );
      if (adCakisan) {
        setAlertError(`"${trimmedUsername}" kullanıcı adı daha önce kayıtlıdır. Lütfen farklı bir kullanıcı adı seçiniz.`);
        setTimeout(() => setAlertError(null), 3000);
        return;
      }

      // =========================================================================
      // 1. DURUM: YENİ KART ("Yeni") -> SIFIRDAN YENİ KAYIT
      // Giriş yapan kullanıcının kaydı güncellenmeyecek, sıfırdan yeni kayıt oluşacak
      // =========================================================================
      if (!existingUser) {
        if (!kartYoneticisi) {
          setAlertError("Yeni kullanıcı oluşturma yetkiniz bulunmamaktadır. Yalnızca kendi bilgilerinizi düzenleyebilirsiniz.");
          setTimeout(() => setAlertError(null), 3000);
          return;
        }
        if (!passwordVal) {
          setAlertError("Yeni kullanıcı oluşturmak için lütfen bir şifre giriniz.");
          setTimeout(() => setAlertError(null), 2500);
          return;
        }

        const { id: _ignoreId, ...newUserData } = currentUser;
        const toCreateUser = {
          ...newUserData,
          username: trimmedUsername.replace(/\s+/g, ""),
          password: passwordVal,
          ratePermType: currentUser.ratePermType === "Limitli" ? "Yüzde" : (currentUser.ratePermType || "Var"),
          ratePermValue: (currentUser.ratePermType === "Yüzde" || currentUser.ratePermType === "Limitli")
            ? (currentUser.ratePermValue !== undefined && currentUser.ratePermValue !== null && String(currentUser.ratePermValue).trim() !== ""
              ? String(currentUser.ratePermValue).replace(/,/g, ".")
              : "0.00")
            : "0.00",
          milyemPermType: currentUser.milyemPermType === "Limitli" ? "Yüzde" : (currentUser.milyemPermType || "Var"),
          milyemPermValue: (currentUser.milyemPermType === "Yüzde" || currentUser.milyemPermType === "Limitli")
            ? (currentUser.milyemPermValue !== undefined && currentUser.milyemPermValue !== null && String(currentUser.milyemPermValue).trim() !== ""
              ? String(currentUser.milyemPermValue).replace(/,/g, ".")
              : "0.00")
            : "0.00",
          cariSinirlamaTipi: currentUser.cariSinirlamaTipi !== undefined ? Number(currentUser.cariSinirlamaTipi) : 0,
          atananCariIdler: currentUser.atananCariIdler || [],
          altinHesaplamaSekli: currentUser.altinHesaplamaSekli !== undefined ? Number(currentUser.altinHesaplamaSekli) : 0,
          paraUstuVar: currentUser.paraUstuVar !== undefined ? Boolean(currentUser.paraUstuVar) : true,
          dovizFisiSatirModu: Boolean(currentUser.dovizFisiSatirModu),
          dovizFisDizayn: currentUser.dovizFisDizayn ?? null,
          sarrafFisDizayn: currentUser.sarrafFisDizayn ?? null,
          sadeceDovizFisiGorebilir: Boolean(currentUser.sadeceDovizFisiGorebilir),
          onayAlinacakVezneId: currentUser.onayAlinacakVezneId != null && Number(currentUser.onayAlinacakVezneId) > 0 ? Number(currentUser.onayAlinacakVezneId) : null,
          onayAlinacakIslemler:
            currentUser.onayAlinacakVezneId && Array.isArray(currentUser.onayAlinacakIslemler)
              ? currentUser.onayAlinacakIslemler
              : [],
        };

        const created = await UserService.createUser(toCreateUser);
        if (created?.id && kisayolKapali.length) await kisayollariKaydet(String(created.id));

        // 2 saniyelik bildirim
        setAlertSuccess("Kullanıcı başarıyla kaydedildi.");
        setTimeout(() => setAlertSuccess(null), 2000);

        // Veritabanındaki kullanıcı listesini güncelle
        const res = await UserService.listUsers({ limit: TUM_KULLANICILAR });
        const updatedList = (res.data || []).map(ensureUserSidebarStyle);
        setUsers(updatedList);
        const newIdx = updatedList.findIndex((u) => String(u.id) === String(created?.id));
        if (newIdx !== -1) {
          setUserIndex(newIdx);
          setCurrentUser(ensureUserSidebarStyle(updatedList[newIdx]));
        } else if (created) {
          setCurrentUser(ensureUserSidebarStyle(created));
        }
        adEslesmesiRef.current = null;
        setIsNewRecord(false);
        // ÖNEMLİ: Oturum (authUser / localStorage) ASLA değiştirilmez!
      } else {
        // =========================================================================
        // 2. DURUM: KAYITLI KART -> GÜNCELLENECEK (#17)
        // Şifre kutusu: kendi kartında doğrulamadır (yönetici olmayan kaydetmek için şifresini girer; kendi şifresi
        // "Şifre Değiştir" ekranından değişir). Yöneticinin başka karta yazdığı şifre yeni şifredir; boş bırakılırsa
        // kartın şifresi korunur — yönetici o kişinin şifresini bilmeden kaydedebilir.
        // =========================================================================
        const kendiKarti = !!authUser?.id && String(existingUser.id) === String(authUser.id);
        if (!kartYoneticisi && !kendiKarti) {
          setAlertError("Yalnızca kendi kullanıcı bilgilerinizi düzenleyebilirsiniz.");
          setTimeout(() => setAlertError(null), 3000);
          return;
        }
        if (kendiKarti && !kartYoneticisi && !passwordVal) {
          setAlertError("Kartınızı kaydetmek için lütfen şifrenizi giriniz.");
          setTimeout(() => setAlertError(null), 3000);
          return;
        }

        if (kendiKarti && passwordVal) {
          const isMatched = await UserService.verifyPassword({
            userId: String(existingUser.id),
            username: existingUser.username,
            password: passwordVal,
          });
          if (!isMatched) {
            setAlertError("Girilen şifre kullanıcı adı ile uyuşmuyor! Güncelleme yapılamadı.");
            setTimeout(() => setAlertError(null), 3000);
            return;
          }
        }

        if (!kartYoneticisi) {
          if (String(existingUser.cashierCode).trim() !== cashierVal) {
            setAlertError("Veznenizi yalnız sistem yöneticisi değiştirebilir.");
            setTimeout(() => setAlertError(null), 2000);
            return;
          }
        }

        const toSaveUser = {
          ...currentUser,
          id: existingUser.id,
          // Yönetici adı değiştirebilir (aynı kart yeniden adlandırılır); yönetici olmayanın adı sunucuda da değişmez
          username: kartYoneticisi ? trimmedUsername : existingUser.username,
          // Kendi kartında sunucu da doğrular, şifreyi değiştirmez; başka kartta boş = mevcut şifre korunur
          password: passwordVal,
          ratePermType: currentUser.ratePermType === "Limitli" ? "Yüzde" : (currentUser.ratePermType || "Var"),
          ratePermValue: (currentUser.ratePermType === "Yüzde" || currentUser.ratePermType === "Limitli")
            ? (currentUser.ratePermValue !== undefined && currentUser.ratePermValue !== null && String(currentUser.ratePermValue).trim() !== ""
              ? String(currentUser.ratePermValue).replace(/,/g, ".")
              : "0.00")
            : "0.00",
          milyemPermType: currentUser.milyemPermType === "Limitli" ? "Yüzde" : (currentUser.milyemPermType || "Var"),
          milyemPermValue: (currentUser.milyemPermType === "Yüzde" || currentUser.milyemPermType === "Limitli")
            ? (currentUser.milyemPermValue !== undefined && currentUser.milyemPermValue !== null && String(currentUser.milyemPermValue).trim() !== ""
              ? String(currentUser.milyemPermValue).replace(/,/g, ".")
              : "0.00")
            : "0.00",
          cariSinirlamaTipi: currentUser.cariSinirlamaTipi !== undefined ? Number(currentUser.cariSinirlamaTipi) : 0,
          atananCariIdler: currentUser.atananCariIdler || [],
          altinHesaplamaSekli: currentUser.altinHesaplamaSekli !== undefined ? Number(currentUser.altinHesaplamaSekli) : 0,
          paraUstuVar: currentUser.paraUstuVar !== undefined ? Boolean(currentUser.paraUstuVar) : true,
          dovizFisiSatirModu: Boolean(currentUser.dovizFisiSatirModu),
          dovizFisDizayn: currentUser.dovizFisDizayn ?? null,
          sarrafFisDizayn: currentUser.sarrafFisDizayn ?? null,
          sadeceDovizFisiGorebilir: Boolean(currentUser.sadeceDovizFisiGorebilir),
          onayAlinacakVezneId: currentUser.onayAlinacakVezneId != null && Number(currentUser.onayAlinacakVezneId) > 0 ? Number(currentUser.onayAlinacakVezneId) : null,
          onayAlinacakIslemler:
            currentUser.onayAlinacakVezneId && Array.isArray(currentUser.onayAlinacakIslemler)
              ? currentUser.onayAlinacakIslemler
              : [],
        };

        const updated = await UserService.updateUser(existingUser.id, toSaveUser);
        await kisayollariKaydet(String(existingUser.id));

        // 2 saniyelik bildirim
        setAlertSuccess("Kullanıcı başarıyla güncellendi.");
        setTimeout(() => setAlertSuccess(null), 2000);

        const res = await UserService.listUsers({ limit: TUM_KULLANICILAR });
        const updatedList = (res.data || []).map(ensureUserSidebarStyle);
        setUsers(updatedList);
        const found = updatedList.find((u) => String(u.id) === String(existingUser.id));
        // Kendi kartında doğrulama şifresi kutuda kalır (yeniden kaydetmek için); başka kartta yazılan yeni şifre temizlenir
        const kutudakiSifre = kendiKarti ? passwordVal : "";
        if (found) {
          setCurrentUser(ensureUserSidebarStyle({ ...found, password: kutudakiSifre }));
        } else if (updated) {
          setCurrentUser(ensureUserSidebarStyle({ ...updated, password: kutudakiSifre }));
        }
        adEslesmesiRef.current = null;
        setIsNewRecord(false);

        // Yalnızca kullanıcı gerçekten kendi profilini güncelliyorsa senkronize edilir
        const isSelfUpdate =
          authUser?.id &&
          String(existingUser.id) === String(authUser.id) &&
          existingUser.username.toLowerCase().trim() === (authUser.username || "").toLowerCase().trim();

        if (isSelfUpdate) {
          const storedUserStr = localStorage.getItem("kuyumcu_erp_user");
          if (storedUserStr) {
            try {
              const parsed = JSON.parse(storedUserStr);
              // Şifre yerel depoya yazılmaz (önceden doğrulama şifresi düz metin olarak oturum kaydına giriyordu) (#17)
              const { password: _sifre, ...kaydedilen } = toSaveUser;
              const merged = {
                ...parsed,
                ...kaydedilen,
                appearance: toSaveUser.appearance || parsed.appearance,
              };
              localStorage.setItem("kuyumcu_erp_user", JSON.stringify(merged));
              await refreshUser().catch(() => { });
              window.dispatchEvent(new Event("storage"));
              window.dispatchEvent(new Event("likya_kullanici_yetki_degisti"));
            } catch { }
          }
        }
      }
    } catch (err: any) {
      setAlertError(err.message || "Kaydetme sırasında bir hata oluştu.");
      setTimeout(() => setAlertError(null), 2000);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRefresh = async () => {
    await loadUsersFromDb(isNewRecord ? undefined : userIndex);
    setAlertSuccess("Veritabanından kullanıcı verileri yenilendi.");
    setTimeout(() => setAlertSuccess(null), 2000);
  };


  const handleNewUser = () => {
    const blankUser: UserProfile = ensureUserSidebarStyle({
      ...defaultNewUserTemplate,
      id: "",
      username: "",
      fullName: "",
      password: "",
      cashierCode: "01",
      isActive: true,
    });
    adEslesmesiRef.current = null;
    setCurrentUser(blankUser);
    setIsNewRecord(true);
    setAlertSuccess("Yeni kullanıcı modu aktif. Bilgileri girip 'Kaydet' butonuna basınız.");
    setTimeout(() => setAlertSuccess(null), 2000);
  };

  const handleDelete = async () => {
    if (!currentUser.id || isNewRecord) {
      handleNewUser();
      return;
    }
    const confirmDelete = window.confirm(
      `"${currentUser.username}" (ID: ${currentUser.id}) kullanıcısını SQL veritabanından kalıcı olarak silmek istediğinize emin misiniz?`
    );
    if (!confirmDelete) return;

    try {
      setIsLoading(true);
      await UserService.deleteUser(currentUser.id);
      setAlertSuccess(`"${currentUser.username}" kullanıcısı veritabanından silindi.`);
      await loadUsersFromDb(Math.max(0, userIndex - 1));
      setTimeout(() => setAlertSuccess(null), 3500);
    } catch (err: any) {
      setAlertError(`Silme hatası: ${err.message || "Bilinmeyen hata"}`);
      setTimeout(() => setAlertError(null), 5000);
    } finally {
      setIsLoading(false);
    }
  };

  const handleNavigate = (direction: "first" | "prev" | "next" | "last") => {
    if (!kartYoneticisi || users.length === 0) return;
    adEslesmesiRef.current = null;
    setIsNewRecord(false);
    let nextIdx = userIndex;
    if (direction === "first") nextIdx = 0;
    else if (direction === "prev") nextIdx = Math.max(0, userIndex - 1);
    else if (direction === "next") nextIdx = Math.min(users.length - 1, userIndex + 1);
    else if (direction === "last") nextIdx = users.length - 1;

    setUserIndex(nextIdx);
    setCurrentUser(ensureUserSidebarStyle(JSON.parse(JSON.stringify(users[nextIdx]))));
  };

  const handlePrint = () => {
    printReportTable<UserProfile>({
      title: "Kullanıcı Tanımları Listesi Raporu",
      subtitle: `Sistem Kullanıcıları Dökümü (${users.length} Kayıt)`,
      data: users,
      columns: [
        { header: "Kullanıcı Adı", key: "username", width: "18%" },
        { header: "Adı Soyadı", key: "fullName", width: "26%" },
        { header: "Vezne Kodu", key: "cashierCode", width: "16%", align: "center" },
        { header: "Yetki Rolü", key: "role", width: "16%", align: "center" },
        { header: "Durum", render: (item) => (item.isActive ? "Aktif" : "Pasif"), width: "14%", align: "center" },
      ],
      summaryInfo: `Toplam Kullanıcı Sayısı: ${users.length}`,
    });
  };


  return (
    <div className="w-100 pb-3" style={{ overflowX: "hidden" }}>
      <ERPToolbar
        onNew={kullaniciAcabilir && !limitDolu ? handleNewUser : undefined}
        onSave={handleSave}
        onPrint={handlePrint}
        onRefresh={handleRefresh}
        onFirst={kartYoneticisi ? () => handleNavigate("first") : undefined}
        onPrev={kartYoneticisi ? () => handleNavigate("prev") : undefined}
        onNext={kartYoneticisi ? () => handleNavigate("next") : undefined}
        onLast={kartYoneticisi ? () => handleNavigate("last") : undefined}
        onSearch={kartYoneticisi ? () => setShowUserLookupModal(true) : undefined}
        onDelete={kartYoneticisi ? handleDelete : undefined}
        onEDocument={() => setShowEDocumentModal(true)}
        onConsolidatedDB={() => setShowConsolidatedModal(true)}
        hideSearch={!kartYoneticisi}
        hideDelete={!kartYoneticisi}
        hideNew={!kullaniciAcabilir}
        hideNavigation={!kartYoneticisi}
      />

      {/* Kurulum (exe): lisanstaki kullanıcı limiti (docs/BULUT_VE_EXE_LISANS_YOL_HARITASI.md 6.5; sunucu da denetler) */}
      {kartYoneticisi && kullaniciLimiti !== null && (
        <Alert variant={limitAsildi ? "warning" : "light"} className="py-1 px-3 mb-2 small border">
          Kullanıcı: <strong>{kayitliKullanici}</strong> / {kullaniciLimiti}
          {limitAsildi
            ? " — lisanstaki kullanıcı limiti aşılmış. Mevcut kullanıcılar girebilir, yeni kullanıcı açılamaz; ek kullanıcı için bizimle iletişime geçin."
            : limitDolu
              ? " — limit dolu; ek kullanıcı için bizimle iletişime geçin."
              : ""}
        </Alert>
      )}

      {/* Bildirimler: Sağ altta beliren ve otomatik kaybolan toast */}
      {(alertSuccess || alertError) && (
        <div className="erp-toast-container">
          {alertSuccess && (
            <Alert variant="success" className="erp-toast-item d-flex align-items-center gap-2 py-2 px-3 mb-0 shadow border-0" dismissible onClose={() => setAlertSuccess(null)}>
              <IconCheck size={18} />
              <span>{alertSuccess}</span>
            </Alert>
          )}

          {alertError && (
            <Alert variant="danger" className="erp-toast-item d-flex align-items-center gap-2 py-2 px-3 mb-0 shadow border-0" dismissible onClose={() => setAlertError(null)}>
              <IconAlertCircle size={18} />
              <span>{alertError}</span>
            </Alert>
          )}
        </div>
      )}

      <Card className="border-0 shadow-sm rounded-3 mb-4 bg-white">
        <Card.Body className="p-3 p-md-4">
          {/* Kullanıcı Adı, Şifre, Vezne Giriş Alanları (Her zaman yeni kullanıcı eklemeye hazır) */}


          <Row className="g-3 align-items-start">
            {/* 1. Sol: Kullanıcı Adı */}
            <Col xs={12} md={4}>
              <Form.Group className="mb-0">
                <Form.Label className="small text-secondary fw-semibold mb-1 d-block">
                  Kullanıcı Adı:
                </Form.Label>
                <InputGroup size="sm">
                  <InputGroup.Text className="bg-light text-muted">
                    <IconUser size={16} />
                  </InputGroup.Text>
                  <Form.Control
                    type="text"
                    value={currentUser.username || ""}
                    disabled={isLoading || !kartYoneticisi}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => handleUsernameChange(e.target.value)}
                    onBlur={(e) => handleUsernameBlur(e.target.value)}
                    className="border fw-semibold"
                  />
                  {kartYoneticisi && (
                    <Button
                      variant="outline-secondary"
                      disabled={isLoading}
                      onClick={() => setShowUserLookupModal(true)}
                      title="Kullanıcı Listesinde Ara & Seç (F3)"
                      className="d-flex align-items-center justify-content-center px-2.5 bg-light"
                    >
                      <IconSearch size={16} />
                    </Button>
                  )}
                </InputGroup>
              </Form.Group>
            </Col>

            {/* 2. Ortada: Şifre */}
            <Col xs={12} md={4}>
              <Form.Group className="mb-0">
                <Form.Label className="small text-secondary fw-semibold mb-1 d-block">
                  Şifre:
                </Form.Label>
                <InputGroup size="sm">
                  <InputGroup.Text className="bg-light text-muted">
                    <IconKey size={16} />
                  </InputGroup.Text>
                  <Form.Control
                    type={showPassword ? "text" : "password"}
                    value={currentUser.password || ""}
                    placeholder={
                      // (ortak alan denetimi 19.11.2026, #17): kayıtlı kartta şifre kutusunun anlamı
                      isNewRecord || !currentUser.id
                        ? "Şifre giriniz"
                        : isCurrentUserSelf
                          ? "Kaydetmek için şifrenizi giriniz"
                          : "Değiştirmek için yeni şifre yazın"
                    }
                    disabled={isLoading}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => updateField("password", e.target.value)}
                    className="border fw-semibold"
                    autoComplete="new-password"
                  />
                  <Button
                    variant="outline-secondary"
                    onClick={() => setShowPassword(!showPassword)}
                    title={showPassword ? "Şifreyi Gizle" : "Şifreyi Göster"}
                  >
                    {showPassword ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                  </Button>
                </InputGroup>
              </Form.Group>
            </Col>

            {/* 3. Sağ: Vezne */}
            <Col xs={12} md={4}>
              <Form.Group className="mb-0">
                <Form.Label className="small text-secondary fw-semibold mb-1 d-block">
                  Vezne:
                </Form.Label>
                <InputGroup size="sm">
                  <InputGroup.Text className="bg-light text-muted">
                    <IconCash size={16} />
                  </InputGroup.Text>
                  <Form.Select
                    size="sm"
                    value={selectedCashierValue}
                    disabled={isLoading || !kartYoneticisi}
                    onChange={(e) => {
                      const nextVezne = e.target.value;
                      updateField("cashierCode", nextVezne);
                      if (currentUser.onayAlinacakVezneId && String(currentUser.onayAlinacakVezneId) === String(nextVezne)) {
                        updateField("onayAlinacakVezneId", null);
                      }
                    }}
                    className="border fw-bold font-monospace"
                  >
                    <option value="">-- Vezne Seçiniz --</option>
                    {cashierList.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        [{c.kod || c.id}] {c.name}
                      </option>
                    ))}
                  </Form.Select>
                  <Button
                    variant="outline-secondary"
                    disabled={isLoading || !kartYoneticisi}
                    onClick={() => setShowCashierModal(true)}
                    title={!kartYoneticisi ? "Vezneyi yalnız sistem yöneticisi değiştirebilir" : "Vezne Listesinde Ara & Seç"}
                    className="d-flex align-items-center justify-content-center px-2.5 bg-light"
                  >
                    <IconSearch size={16} />
                  </Button>
                </InputGroup>
                {!kartYoneticisi && (
                  <div className="text-danger mt-1 fw-semibold d-flex align-items-center gap-1" style={{ fontSize: "11px" }}>
                    <IconShieldLock size={13} />
                    Vezneyi yalnız sistem yöneticisi değiştirebilir.
                  </div>
                )}
              </Form.Group>
            </Col>
          </Row>

        </Card.Body>
      </Card>

      <Tab.Container defaultActiveKey="genel">
        <Card className="border-0 shadow-sm rounded-3 bg-white overflow-hidden mb-4">
          <Card.Header className="bg-white border-bottom p-0">
            <Nav className="nav-line-bottom px-3 pt-1 border-0" defaultActiveKey="genel">
              <Nav.Item>
                <Nav.Link
                  role="button"
                  eventKey="genel"
                  className="d-flex align-items-center gap-2 py-3 px-3 fw-semibold"
                >
                  <IconAdjustments size={18} /> Genel
                </Nav.Link>
              </Nav.Item>
              <Nav.Item>
                <Nav.Link
                  role="button"
                  eventKey="gorunum"
                  className="d-flex align-items-center gap-2 py-3 px-3 fw-semibold"
                >
                  <IconPalette size={18} /> Görünüm
                </Nav.Link>
              </Nav.Item>
              <Nav.Item>
                <Nav.Link
                  role="button"
                  eventKey="menu"
                  className="d-flex align-items-center gap-2 py-3 px-3 fw-semibold"
                >
                  <IconLayoutSidebar size={18} /> Menü
                </Nav.Link>
              </Nav.Item>
            </Nav>
          </Card.Header>

          <Card.Body className="p-3 p-md-4">
            <Tab.Content>
              {/* TAB 1: GENEL AYARLAR */}
              <Tab.Pane eventKey="genel">
                <Row className="g-4">
                  {/* Sol Kolon: İzinler & Yetkiler Checkbox Listesi */}
                  <Col xs={12} lg={4} as="fieldset" disabled={!kartYoneticisi}>
                    <div className="p-3 rounded-3 border bg-light h-100">
                      <h6 className="fw-bold text-dark mb-3 pb-2 border-bottom d-flex align-items-center justify-content-between">
                        <span>Yetki ve İzin Seçenekleri</span>
                        {currentUser.isSysAdmin && (
                          <Badge bg="primary" className="fw-normal">
                            Yönetici
                          </Badge>
                        )}
                      </h6>

                      <div className="d-flex flex-column gap-2 mb-2">
                        <Form.Check
                          type="checkbox"
                          id="isSysAdmin"
                          label={<span className="fw-bold text-primary">Sistem yöneticisi</span>}
                          checked={currentUser.isSysAdmin}
                          onChange={(e) => {
                            const val = e.target.checked;
                            updateField("isSysAdmin", val);
                            if (val && currentUser.cariSinirlamaTipi > 0) {
                              updateField("cariSinirlamaTipi", 0);
                            }
                          }}
                        />

                        {/* İşlem Gösterme Gün Sayısı */}
                        <div className="d-flex align-items-center justify-content-between my-2 p-2 bg-white rounded border">
                          <span className="small text-secondary fw-semibold">
                            İşlem gösterme gün sayısı
                          </span>
                          <Form.Control
                            type="text"
                            inputMode="numeric"
                            data-numeric="true"
                            size="sm"
                            style={{ width: "80px" }}
                            value={currentUser.displayDays || ""}
                            onFocus={(e) => handleInputFocusOrClick(e, "displayDays")}
                            onClick={(e) => handleInputFocusOrClick(e, "displayDays")}
                            onChange={(e) =>
                              updateField("displayDays", onlyDigits(e.target.value))
                            }
                            className="text-center bg-light border fw-bold"
                          />
                        </div>

                        <Form.Check
                          type="checkbox"
                          id="hasWorkspacePerm"
                          label="Çalışma alanı işlemleri yetkisi"
                          checked={currentUser.hasWorkspacePerm}
                          onChange={(e) =>
                            updateField("hasWorkspacePerm", e.target.checked)
                          }
                        />
                        <Form.Check
                          type="checkbox"
                          id="hasDateChangePerm"
                          label="Tarih değiştirme yetkisi"
                          checked={currentUser.hasDateChangePerm}
                          onChange={(e) =>
                            updateField("hasDateChangePerm", e.target.checked)
                          }
                        />
                        <Form.Check
                          type="checkbox"
                          id="hasCommissionPerm"
                          label="Komisyon alma yetkisi"
                          checked={currentUser.hasCommissionPerm}
                          onChange={(e) =>
                            updateField("hasCommissionPerm", e.target.checked)
                          }
                        />
                        <Form.Check
                          type="checkbox"
                          id="hasSlipNoChangePerm"
                          label="Fiş numarası değiştirme yetkisi"
                          checked={currentUser.hasSlipNoChangePerm}
                          onChange={(e) =>
                            updateField("hasSlipNoChangePerm", e.target.checked)
                          }
                        />
                        <Form.Check
                          type="checkbox"
                          id="hasCashDeskBalanceCheck"
                          label="Vezne bakiye kontrolü"
                          checked={currentUser.hasCashDeskBalanceCheck}
                          onChange={(e) =>
                            updateField("hasCashDeskBalanceCheck", e.target.checked)
                          }
                        />
                        <Form.Check
                          type="checkbox"
                          id="canViewAccountBalance"
                          label="Cari bakiye görebilir"
                          checked={currentUser.canViewAccountBalance}
                          onChange={(e) =>
                            updateField("canViewAccountBalance", e.target.checked)
                          }
                        />
                        <Form.Check
                          type="checkbox"
                          id="canViewOpenTermTrans"
                          label="Açık vadeli işlemleri görebilir"
                          checked={currentUser.canViewOpenTermTrans}
                          onChange={(e) =>
                            updateField("canViewOpenTermTrans", e.target.checked)
                          }
                        />
                        <Form.Check
                          type="checkbox"
                          id="hasSlipBankAccountPerm"
                          label="Fiş banka hesabı seçme yetkisi"
                          checked={currentUser.hasSlipBankAccountPerm}
                          onChange={(e) =>
                            updateField("hasSlipBankAccountPerm", e.target.checked)
                          }
                        />
                        <Form.Check
                          type="checkbox"
                          id="hasSlipAmountChangePerm"
                          label="Fişte tutar değiştirme yetkisi"
                          checked={currentUser.hasSlipAmountChangePerm}
                          onChange={(e) =>
                            updateField("hasSlipAmountChangePerm", e.target.checked)
                          }
                        />
                        <Form.Check
                          type="checkbox"
                          id="isSuspiciousTransAuth"
                          label="Şüpheli işlemler yetkilisi"
                          checked={currentUser.isSuspiciousTransAuth}
                          onChange={(e) =>
                            updateField("isSuspiciousTransAuth", e.target.checked)
                          }
                        />
                        <Form.Check
                          type="checkbox"
                          id="noCrossRateCheck"
                          label="Cari dekontda çapraz kur kontrolü yok"
                          checked={currentUser.noCrossRateCheck}
                          onChange={(e) =>
                            updateField("noCrossRateCheck", e.target.checked)
                          }
                        />
                        <Form.Check
                          type="checkbox"
                          id="hasVezneLastTransactionsPerm"
                          label="Vezne son işlemleri görebilir"
                          checked={currentUser.hasVezneLastTransactionsPerm || currentUser.isSysAdmin}
                          disabled={currentUser.isSysAdmin}
                          onChange={(e) =>
                            updateField("hasVezneLastTransactionsPerm", e.target.checked)
                          }
                        />
                        <Form.Check
                          type="checkbox"
                          id="hasOnlyOwnRecordsPerm"
                          label="Yalnız kendi kayıtlarını görebilir ve düzeltebilir"
                          checked={!!currentUser.hasOnlyOwnRecordsPerm && !currentUser.isSysAdmin}
                          disabled={currentUser.isSysAdmin}
                          onChange={(e) =>
                            updateField("hasOnlyOwnRecordsPerm", e.target.checked)
                          }
                        />

                        {/* Cari Sınırlama (0: Yok, 1: İzin verilen cariler, 2: Yasaklanan cariler) */}
                        <div className="pt-2 mt-2 border-top">
                          <div className="p-2 rounded border bg-white shadow-sm">
                            <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                              <span className="small fw-bold text-dark d-flex align-items-center gap-1 text-nowrap">
                                <IconUserCheck size={16} className="text-primary" />
                                Cari sınırlama:
                              </span>
                              <Form.Select
                                size="sm"
                                disabled={!kartYoneticisi}
                                value={currentUser.cariSinirlamaTipi ?? 0}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  updateField("cariSinirlamaTipi", val);
                                  if (val > 0 && currentUser.isSysAdmin) {
                                    updateField("isSysAdmin", false);
                                  }
                                  if (val > 0 && (!currentUser.atananCariIdler || currentUser.atananCariIdler.length === 0)) {
                                    handleOpenCariAtamaModal();
                                  }
                                }}
                                style={{ maxWidth: "175px" }}
                                className="bg-light border fw-semibold"
                              >
                                <option value={0}>0 - Yok</option>
                                <option value={1}>1 - İzin verilen cariler</option>
                                <option value={2}>2 - Yasaklanan cariler</option>
                              </Form.Select>
                            </div>

                            {Number(currentUser.cariSinirlamaTipi || 0) === 1 && (
                              <div className="alert alert-success py-1 px-2 mb-2 small" style={{ fontSize: "11px", lineHeight: "1.3" }}>
                                <strong>İzin verilen cariler:</strong> Kullanıcı yalnızca atanmış cari kartları ve işlemlerini görebilir.
                              </div>
                            )}

                            {Number(currentUser.cariSinirlamaTipi || 0) === 2 && (
                              <div className="alert alert-danger py-1 px-2 mb-2 small" style={{ fontSize: "11px", lineHeight: "1.3" }}>
                                <strong>Yasaklanan cariler:</strong> Kullanıcı atanmış cari kartlar dışındaki tüm carileri görebilir (seçilenler gizlenir).
                              </div>
                            )}

                            {Number(currentUser.cariSinirlamaTipi || 0) > 0 && (
                              <div className="d-flex align-items-center justify-content-between gap-2 pt-1 border-top">
                                <span className="small text-muted" style={{ fontSize: "11.5px" }}>
                                  Atanan: <strong className="text-primary">{(currentUser.atananCariIdler || []).length}</strong> cari
                                </span>
                                <Button
                                  variant="primary"
                                  size="sm"
                                  disabled={!kartYoneticisi}
                                  onClick={handleOpenCariAtamaModal}
                                  className="d-flex align-items-center gap-1 py-1 px-2"
                                  style={{ fontSize: "11.5px" }}
                                  title="Kullanıcıya atanacak cari kartları seçin"
                                >
                                  <IconUserCheck size={14} /> Cari Kartları Ata
                                </Button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </Col>

                  {/* Orta Kolon: Donanım, Zoom, Oranlar & Kur Yetkisi */}
                  <Col xs={12} lg={4}>
                    <div className="p-2 rounded-3 border bg-light h-100 d-flex flex-column gap-1">
                      <h6 className="fw-bold text-dark pb-1 border-bottom mb-1">
                        Donanım, Yakınlaştırma & Kur
                      </h6>

                      {/* Yazıcı */}
                      <div className="py-1 px-2 bg-white rounded border">
                        <div className="d-flex align-items-center justify-content-between gap-2">
                          <span className="small text-secondary fw-semibold d-flex align-items-center gap-1 flex-shrink-0">
                            <IconPrinter size={16} /> Yazıcı:
                          </span>
                          <div className="d-flex align-items-center gap-2 flex-grow-1 justify-content-end" style={{ minWidth: 0 }}>
                            {selectedPrinter && (
                              <span
                                className="px-2 py-0.5 bg-light rounded border text-truncate small text-primary fw-semibold"
                                style={{ maxWidth: "160px", fontSize: "11.5px" }}
                                title={`${selectedPrinter.ad}${selectedPrinter.cihazAdi ? ` (${selectedPrinter.cihazAdi})` : ""}`}
                              >
                                {selectedPrinter.ad}
                              </span>
                            )}
                            <InputGroup size="sm" style={{ width: "130px", flexShrink: 0 }}>
                              <Form.Control
                                type="text"
                                inputMode="numeric"
                                data-numeric="true"
                                value={currentUser.printerId || ""}
                                onFocus={(e) => handleInputFocusOrClick(e, "printerId")}
                                onClick={(e) => handleInputFocusOrClick(e, "printerId")}
                                onDoubleClick={() => {
                                  if (printerList.length === 0) {
                                    PrinterService.getYazicilar().then(setPrinterList).catch(() => { });
                                  }
                                  setShowPrinterModal(true);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "F4" || e.key === "F3") {
                                    e.preventDefault();
                                    if (printerList.length === 0) {
                                      PrinterService.getYazicilar().then(setPrinterList).catch(() => { });
                                    }
                                    setShowPrinterModal(true);
                                  }
                                }}
                                onChange={(e) => updateField("printerId", onlyDigits(e.target.value))}
                                className="bg-light border fw-bold text-center"
                                placeholder="Yazıcı No"
                                title={selectedPrinter ? `${selectedPrinter.ad}${selectedPrinter.cihazAdi ? ` (${selectedPrinter.cihazAdi})` : ""}` : "Yazıcı seçmek için dürbün ikonuna tıklayın veya F4 tuşuna basın"}
                              />
                              <Button
                                variant="outline-secondary"
                                onClick={() => {
                                  if (printerList.length === 0) {
                                    PrinterService.getYazicilar().then(setPrinterList).catch(() => { });
                                  }
                                  setShowPrinterModal(true);
                                }}
                                className="flex-shrink-0 d-flex align-items-center justify-content-center"
                                title="Yazıcı Tanımları Listesinden Seç (Dürbün / F4)"
                              >
                                <IconBinoculars size={15} />
                              </Button>
                            </InputGroup>
                          </div>
                        </div>
                      </div>

                      {/* Zoom Ayarları */}
                      <div className="py-1 px-2 bg-white rounded border">
                        <div className="d-flex align-items-center justify-content-between gap-2 flex-wrap">
                          <span className="small text-secondary fw-semibold d-flex align-items-center gap-1 flex-shrink-0">
                            <IconZoomIn size={16} /> Ekran Yakınlaştırma
                          </span>
                          <div className="d-flex align-items-center gap-2">
                            <div className="d-flex align-items-center gap-1">
                              <span className="small text-muted text-nowrap">Yatay:</span>
                              <Form.Control
                                type="text"
                                inputMode="numeric"
                                data-numeric="true"
                                size="sm"
                                value={currentUser.horizontalZoom || ""}
                                onFocus={(e) => handleInputFocusOrClick(e, "horizontalZoom")}
                                onClick={(e) => handleInputFocusOrClick(e, "horizontalZoom")}
                                onChange={(e) =>
                                  updateField("horizontalZoom", onlyDigits(e.target.value))
                                }
                                className="bg-light border text-center px-1"
                                style={{ width: "54px" }}
                              />
                            </div>
                            <div className="d-flex align-items-center gap-1">
                              <span className="small text-muted text-nowrap">Dikey:</span>
                              <Form.Control
                                type="text"
                                inputMode="numeric"
                                data-numeric="true"
                                size="sm"
                                value={currentUser.verticalZoom || ""}
                                onFocus={(e) => handleInputFocusOrClick(e, "verticalZoom")}
                                onClick={(e) => handleInputFocusOrClick(e, "verticalZoom")}
                                onChange={(e) =>
                                  updateField("verticalZoom", onlyDigits(e.target.value))
                                }
                                className="bg-light border text-center px-1"
                                style={{ width: "54px" }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Komisyon Oranı ve Kur Yetkisi: yalnız yönetici değiştirir */}
                      <fieldset disabled={!kartYoneticisi} className="d-flex flex-column gap-1">
                        <div className="py-1 px-2 bg-white rounded border">
                          <div className="d-flex align-items-center justify-content-between mb-0">
                            <Form.Check
                              type="checkbox"
                              id="hasCommissionRate"
                              label={<span className="small fw-semibold text-secondary">Komisyon oranı</span>}
                              checked={currentUser.hasCommissionRate}
                              onChange={(e) =>
                                updateField("hasCommissionRate", e.target.checked)
                              }
                            />
                            <InputGroup size="sm" style={{ width: "110px" }}>
                              <Form.Control
                                type="text"
                                inputMode="decimal"
                                data-decimal="true"
                                disabled={!currentUser.hasCommissionRate}
                                value={currentUser.commissionRate || ""}
                                onFocus={(e) => handleInputFocusOrClick(e, "commissionRate")}
                                onClick={(e) => handleInputFocusOrClick(e, "commissionRate")}
                                onChange={(e) =>
                                  updateField("commissionRate", onlyDecimal(e.target.value))
                                }
                                className="bg-light border text-end"
                              />
                              <InputGroup.Text className="bg-light small px-1">%</InputGroup.Text>
                            </InputGroup>
                          </div>
                        </div>

                        {/* Kur Yetkisi */}
                        <div className="py-1 px-2 bg-white rounded border">
                          <div className="d-flex align-items-center gap-1 flex-wrap">
                            <span className="small text-secondary fw-semibold d-flex align-items-center gap-1 flex-shrink-0 me-1">
                              <IconExchange size={16} /> Kur yetkisi:
                            </span>
                            <Form.Select
                              size="sm"
                              disabled={!kartYoneticisi}
                              value={
                                currentUser.ratePermType === "Limitli"
                                  ? "Yüzde"
                                  : currentUser.ratePermType || "Var"
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                const nextVal = (val !== "Yüzde" && val !== "Limitli") ? "0.00" : currentUser.ratePermValue;
                                updateField("ratePermType", val);
                                if (val !== "Yüzde" && val !== "Limitli") {
                                  updateField("ratePermValue", "0.00");
                                }
                                autoSavePermissions({ ratePermType: val, ratePermValue: nextVal });
                              }}
                              style={{ width: "95px", minWidth: "95px" }}
                              className="bg-light border fw-medium flex-shrink-0"
                            >
                              <option value="Var">Var</option>
                              <option value="Yok">Yok</option>
                              <option value="Esnek">Esnek</option>
                              <option value="Yüzde">Yüzde</option>
                            </Form.Select>
                            {(currentUser.ratePermType === "Yüzde" || currentUser.ratePermType === "Limitli") && (
                              <div className="d-flex align-items-center gap-1 flex-grow-1" style={{ minWidth: "75px", maxWidth: "120px" }}>
                                <span className="small text-secondary fw-bold">%</span>
                                <Form.Control
                                  type="text"
                                  inputMode="decimal"
                                  data-decimal="true"
                                  size="sm"
                                  placeholder="0.00"
                                  disabled={!kartYoneticisi}
                                  value={currentUser.ratePermValue !== undefined && currentUser.ratePermValue !== null ? String(currentUser.ratePermValue) : ""}
                                  onFocus={(e) => handleInputFocusOrClick(e, "ratePermValue")}
                                  onClick={(e) => handleInputFocusOrClick(e, "ratePermValue")}
                                  onChange={(e) => {
                                    const clean = onlyDecimal(e.target.value);
                                    updateField("ratePermValue", clean);
                                    autoSavePermissions({ ratePermValue: clean });
                                  }}
                                  className="bg-light border text-end flex-grow-1"
                                  style={{ minWidth: "50px" }}
                                  title="Kur tolerans yüzdesi (%)"
                                />
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Milyem Yetkisi */}
                        <div className="py-1 px-2 bg-white rounded border">
                          <div className="d-flex align-items-center gap-1 flex-wrap">
                            <span className="small text-secondary fw-semibold d-flex align-items-center gap-1 flex-shrink-0 me-1">
                              <IconPercentage size={16} /> Milyem yetkisi:
                            </span>
                            <Form.Select
                              size="sm"
                              disabled={!kartYoneticisi}
                              value={
                                currentUser.milyemPermType === "Limitli"
                                  ? "Yüzde"
                                  : currentUser.milyemPermType || "Var"
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                const nextVal = (val !== "Yüzde" && val !== "Limitli") ? "0.00" : currentUser.milyemPermValue;
                                updateField("milyemPermType", val);
                                if (val !== "Yüzde" && val !== "Limitli") {
                                  updateField("milyemPermValue", "0.00");
                                }
                                autoSavePermissions({ milyemPermType: val, milyemPermValue: nextVal });
                              }}
                              style={{ width: "95px", minWidth: "95px" }}
                              className="bg-light border fw-medium flex-shrink-0"
                            >
                              <option value="Var">Var</option>
                              <option value="Yok">Yok</option>
                              <option value="Yüzde">Yüzde</option>
                            </Form.Select>
                            {(currentUser.milyemPermType === "Yüzde" || currentUser.milyemPermType === "Limitli") && (
                              <div className="d-flex align-items-center gap-1 flex-grow-1" style={{ minWidth: "75px", maxWidth: "120px" }}>
                                <span className="small text-secondary fw-bold">%</span>
                                <Form.Control
                                  type="text"
                                  inputMode="decimal"
                                  data-decimal="true"
                                  size="sm"
                                  placeholder="0.00"
                                  disabled={!kartYoneticisi}
                                  value={currentUser.milyemPermValue !== undefined && currentUser.milyemPermValue !== null ? String(currentUser.milyemPermValue) : ""}
                                  onFocus={(e) => handleInputFocusOrClick(e, "milyemPermValue")}
                                  onClick={(e) => handleInputFocusOrClick(e, "milyemPermValue")}
                                  onChange={(e) => {
                                    const clean = onlyDecimal(e.target.value);
                                    updateField("milyemPermValue", clean);
                                    autoSavePermissions({ milyemPermValue: clean });
                                  }}
                                  className="bg-light border text-end flex-grow-1"
                                  style={{ minWidth: "50px" }}
                                  title="Milyem tolerans yüzdesi (%)"
                                />
                              </div>
                            )}
                          </div>
                        </div>

                        {/* İşçilik Giriş Şekli */}
                        <div className="py-1 px-2 bg-white rounded border">
                          <div className="d-flex align-items-center justify-content-between gap-2">
                            <span className="small text-secondary fw-semibold d-flex align-items-center gap-1 flex-shrink-0">
                              <IconTools size={16} /> İşçilik giriş şekli:
                            </span>
                            <div
                              className="btn-group p-0.5 bg-light rounded border flex-shrink-0"
                              role="group"
                              aria-label="İşçilik Giriş Şekli"
                              style={{ padding: "2px" }}
                            >
                              <Button
                                type="button"
                                size="sm"
                                disabled={!kartYoneticisi}
                                variant={Number(currentUser.iscilikGirisSekli || 0) === 0 ? "primary" : "light"}
                                className={`py-0 px-3 fw-medium border-0 transition-all text-nowrap ${Number(currentUser.iscilikGirisSekli || 0) === 0
                                  ? "shadow-sm text-white"
                                  : "text-secondary bg-transparent hover-bg-white"
                                  }`}
                                style={{ fontSize: "12px", height: "26px", lineHeight: "26px", whiteSpace: "nowrap" }}
                                onClick={() => updateField("iscilikGirisSekli", 0)}
                              >
                                Tam Sayı
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                disabled={!kartYoneticisi}
                                variant={Number(currentUser.iscilikGirisSekli || 0) === 1 ? "primary" : "light"}
                                className={`py-0 px-3 fw-medium border-0 transition-all text-nowrap ${Number(currentUser.iscilikGirisSekli || 0) === 1
                                  ? "shadow-sm text-white"
                                  : "text-secondary bg-transparent hover-bg-white"
                                  }`}
                                style={{ fontSize: "12px", height: "26px", lineHeight: "26px", whiteSpace: "nowrap" }}
                                onClick={() => updateField("iscilikGirisSekli", 1)}
                              >
                                Milyem
                              </Button>
                            </div>
                          </div>
                        </div>

                        {/* Döviz / Ziynet Seçimi (0: Adet, 1: Miktar) */}
                        <div className="py-1 px-2 bg-white rounded border">
                          <div className="d-flex align-items-center justify-content-between gap-2">
                            <span className="small text-secondary fw-semibold d-flex align-items-center gap-1 flex-shrink-0">
                              <IconCoins size={16} /> Döviz / ziynet seçimi:
                            </span>
                            <div
                              className="btn-group p-0.5 bg-light rounded border flex-shrink-0"
                              role="group"
                              aria-label="Döviz / Ziynet Seçimi"
                              style={{ padding: "2px" }}
                            >
                              <Button
                                type="button"
                                size="sm"
                                disabled={!kartYoneticisi}
                                variant={Number(currentUser.dovizZiynetGirisSekli || 0) === 0 ? "primary" : "light"}
                                className={`py-0 px-3 fw-medium border-0 transition-all text-nowrap ${Number(currentUser.dovizZiynetGirisSekli || 0) === 0
                                  ? "shadow-sm text-white"
                                  : "text-secondary bg-transparent hover-bg-white"
                                  }`}
                                style={{ fontSize: "12px", height: "26px", lineHeight: "26px", whiteSpace: "nowrap" }}
                                onClick={() => updateField("dovizZiynetGirisSekli", 0)}
                              >
                                Adet
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                disabled={!kartYoneticisi}
                                variant={Number(currentUser.dovizZiynetGirisSekli || 0) === 1 ? "primary" : "light"}
                                className={`py-0 px-3 fw-medium border-0 transition-all text-nowrap ${Number(currentUser.dovizZiynetGirisSekli || 0) === 1
                                  ? "shadow-sm text-white"
                                  : "text-secondary bg-transparent hover-bg-white"
                                  }`}
                                style={{ fontSize: "12px", height: "26px", lineHeight: "26px", whiteSpace: "nowrap" }}
                                onClick={() => updateField("dovizZiynetGirisSekli", 1)}
                              >
                                Miktar
                              </Button>
                            </div>
                          </div>
                        </div>

                        {/* Altın Hesaplama Şekli (0: Has kuru, 1: Ürün kuru) */}
                        <div className="py-1 px-2 bg-white rounded border">
                          <div className="d-flex align-items-center justify-content-between gap-2">
                            <span className="small text-secondary fw-semibold d-flex align-items-center gap-1 flex-shrink-0">
                              <IconCoins size={16} /> Altın hesaplama şekli:
                            </span>
                            <div
                              className="btn-group p-0.5 bg-light rounded border flex-shrink-0"
                              role="group"
                              aria-label="Altın Hesaplama Şekli"
                              style={{ padding: "2px" }}
                            >
                              <Button
                                type="button"
                                size="sm"
                                disabled={!kartYoneticisi}
                                variant={Number(currentUser.altinHesaplamaSekli || 0) === 0 ? "primary" : "light"}
                                className={`py-0 px-3 fw-medium border-0 transition-all text-nowrap ${Number(currentUser.altinHesaplamaSekli || 0) === 0
                                  ? "shadow-sm text-white"
                                  : "text-secondary bg-transparent hover-bg-white"
                                  }`}
                                style={{ fontSize: "12px", height: "26px", lineHeight: "26px", whiteSpace: "nowrap" }}
                                onClick={() => updateField("altinHesaplamaSekli", 0)}
                              >
                                Has kuru
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                disabled={!kartYoneticisi}
                                variant={Number(currentUser.altinHesaplamaSekli || 0) === 1 ? "primary" : "light"}
                                className={`py-0 px-3 fw-medium border-0 transition-all text-nowrap ${Number(currentUser.altinHesaplamaSekli || 0) === 1
                                  ? "shadow-sm text-white"
                                  : "text-secondary bg-transparent hover-bg-white"
                                  }`}
                                style={{ fontSize: "12px", height: "26px", lineHeight: "26px", whiteSpace: "nowrap" }}
                                onClick={() => updateField("altinHesaplamaSekli", 1)}
                              >
                                Ürün kuru
                              </Button>
                            </div>
                          </div>
                        </div>

                        {/* Para Üstü (true: Var, false: Yok) */}
                        <div className="py-1 px-2 bg-white rounded border">
                          <div className="d-flex align-items-center justify-content-between gap-2">
                            <span className="small text-secondary fw-semibold d-flex align-items-center gap-1 flex-shrink-0">
                              <IconCash size={16} /> Para Üstü:
                            </span>
                            <div
                              className="btn-group p-0.5 bg-light rounded border flex-shrink-0"
                              role="group"
                              aria-label="Para Üstü"
                              style={{ padding: "2px" }}
                            >
                              <Button
                                type="button"
                                size="sm"
                                disabled={!kartYoneticisi}
                                variant={(currentUser.paraUstuVar ?? true) ? "primary" : "light"}
                                className={`py-0 px-3 fw-medium border-0 transition-all text-nowrap ${(currentUser.paraUstuVar ?? true)
                                  ? "shadow-sm text-white"
                                  : "text-secondary bg-transparent hover-bg-white"
                                  }`}
                                style={{ fontSize: "12px", height: "26px", lineHeight: "26px", whiteSpace: "nowrap" }}
                                onClick={() => updateField("paraUstuVar", true)}
                              >
                                Var
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                disabled={!kartYoneticisi}
                                variant={!(currentUser.paraUstuVar ?? true) ? "primary" : "light"}
                                className={`py-0 px-3 fw-medium border-0 transition-all text-nowrap ${!(currentUser.paraUstuVar ?? true)
                                  ? "shadow-sm text-white"
                                  : "text-secondary bg-transparent hover-bg-white"
                                  }`}
                                style={{ fontSize: "12px", height: "26px", lineHeight: "26px", whiteSpace: "nowrap" }}
                                onClick={() => updateField("paraUstuVar", false)}
                              >
                                Yok
                              </Button>
                            </div>
                          </div>
                        </div>

                        {/* Döviz Fişi Alış/Satış Satır (Grid) Modu */}
                        <div className="py-1 px-2 bg-white rounded border">
                          <Form.Check
                            type="checkbox"
                            id="dovizFisiSatirModu"
                            disabled={!kartYoneticisi}
                            label={
                              <span className="small fw-semibold text-secondary">
                                Döviz fişi alış/satış satır (grid) modu
                              </span>
                            }
                            checked={Boolean(currentUser.dovizFisiSatirModu)}
                            onChange={(e) => updateField("dovizFisiSatirModu", e.target.checked)}
                          />
                        </div>

                        {/* Fiş dizaynı (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md FD3, FD6): döviz / sarraf fişi hangi dizaynla basılır */}
                        {([["dovizFisDizayn", "Döviz fiş dizaynı"], ["sarrafFisDizayn", "Sarraf fiş dizaynı"]] as const).map(([alan, etiket]) => (
                          <div key={alan} className="py-1 px-2 bg-white rounded border">
                            <div className="d-flex align-items-center justify-content-between gap-2">
                              <span className="small text-secondary fw-semibold d-flex align-items-center gap-1 flex-shrink-0">
                                <IconPrinter size={15} /> {etiket}:
                              </span>
                              <Form.Select
                                size="sm"
                                aria-label={etiket}
                                disabled={!kartYoneticisi}
                                style={{ maxWidth: "185px", fontSize: "12px" }}
                                value={currentUser[alan] === null || currentUser[alan] === undefined ? "" : String(currentUser[alan])}
                                onChange={(e) => updateField(alan, kartAyariOku(e.target.value))}
                              >
                                {DIZAYN_AYAR_SECENEKLERI.map((o) => (
                                  <option key={String(o.deger)} value={o.deger === null ? "" : String(o.deger)}>{o.ad}</option>
                                ))}
                              </Form.Select>
                            </div>
                          </div>
                        ))}

                        {/* Onay Alınacak Vezne */}
                        <div className="py-1 px-2 bg-white rounded border">
                          <div className="d-flex align-items-center justify-content-between gap-2">
                            <span className="small text-secondary fw-semibold d-flex align-items-center gap-1 flex-shrink-0">
                              <IconUserCheck size={15} /> Onay alınacak vezne:
                            </span>
                            <InputGroup size="sm" style={{ maxWidth: "185px" }}>
                              <Form.Control
                                type="text"
                                size="sm"
                                disabled={isLoading || !kartYoneticisi}
                                value={onayVezneInput}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setOnayVezneInput(v);
                                  if (!v.trim()) {
                                    updateField("onayAlinacakVezneId", null);
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    const val = onayVezneInput.trim().toLowerCase();
                                    if (!val) {
                                      updateField("onayAlinacakVezneId", null);
                                      return;
                                    }
                                    const others = cashierList.filter(
                                      (c) => String(c.id) !== String(selectedCashierValue)
                                    );
                                    const exact = others.find(
                                      (c) =>
                                        String(c.kod || "").trim().toLowerCase() === val ||
                                        String(c.id) === val ||
                                        `${c.kod} - ${c.name}`.toLowerCase() === val
                                    );
                                    if (exact) {
                                      updateField("onayAlinacakVezneId", Number(exact.id));
                                      setOnayVezneInput(exact.kod ? `${exact.kod} - ${exact.name}` : exact.name);
                                      return;
                                    }
                                    const matches = others.filter(
                                      (c) =>
                                        String(c.kod || "").toLowerCase().includes(val) ||
                                        String(c.name || "").toLowerCase().includes(val)
                                    );
                                    if (matches.length === 1) {
                                      const m = matches[0];
                                      updateField("onayAlinacakVezneId", Number(m.id));
                                      setOnayVezneInput(m.kod ? `${m.kod} - ${m.name}` : m.name);
                                      return;
                                    }
                                    setOnayVezneSearch(onayVezneInput.trim());
                                    setShowOnayVezneModal(true);
                                  } else if (e.key === "F4") {
                                    e.preventDefault();
                                    setOnayVezneSearch(onayVezneInput.trim());
                                    setShowOnayVezneModal(true);
                                  }
                                }}
                                className="bg-light border fw-semibold font-monospace"
                                style={{ fontSize: "12px" }}
                              />
                              {currentUser.onayAlinacakVezneId && kartYoneticisi && (
                                <Button
                                  variant="outline-secondary"
                                  disabled={isLoading}
                                  onClick={() => {
                                    updateField("onayAlinacakVezneId", null);
                                    setOnayVezneInput("");
                                  }}
                                  title="Onay veznesini temizle"
                                  className="px-1.5 bg-light"
                                >
                                  <IconX size={13} />
                                </Button>
                              )}
                              <Button
                                variant="outline-secondary"
                                disabled={isLoading || !kartYoneticisi}
                                onClick={() => {
                                  setOnayVezneSearch("");
                                  setShowOnayVezneModal(true);
                                }}
                                title="Onay Alınacak Vezne Seç (Dürbün / F4)"
                                className="d-flex align-items-center justify-content-center px-2 bg-light"
                              >
                                <IconBinoculars size={14} />
                              </Button>
                            </InputGroup>
                          </div>

                          {/* Onay alınacak vezne seçiliyse hemen altında onay alınacak işlemler */}
                          {currentUser.onayAlinacakVezneId && (
                            <div className="d-flex align-items-center justify-content-between gap-2 mt-1.5 pt-1.5 border-top">
                              <span className="small text-secondary fw-semibold d-flex align-items-center gap-1 flex-shrink-0">
                                Onay alınacak işlemler:
                              </span>
                              <InputGroup size="sm" style={{ maxWidth: "185px" }}>
                                <Form.Control
                                  type="text"
                                  size="sm"
                                  readOnly
                                  disabled={isLoading || !kartYoneticisi}
                                  value={
                                    (currentUser.onayAlinacakIslemler || []).length > 0
                                      ? `${(currentUser.onayAlinacakIslemler || []).length} işlem seçili`
                                      : "İşlem seçiniz..."
                                  }
                                  onClick={() => {
                                    if (!isLoading && kartYoneticisi) {
                                      setOnayIslemSearch("");
                                      setShowOnayIslemlerModal(true);
                                    }
                                  }}
                                  className="bg-light border fw-semibold"
                                  style={{ fontSize: "12px", cursor: kartYoneticisi ? "pointer" : "default" }}
                                />
                                {(currentUser.onayAlinacakIslemler || []).length > 0 && kartYoneticisi && (
                                  <Button
                                    variant="outline-secondary"
                                    disabled={isLoading}
                                    onClick={() => updateField("onayAlinacakIslemler", [])}
                                    title="Seçili işlemleri temizle"
                                    className="px-1.5 bg-light"
                                  >
                                    <IconX size={13} />
                                  </Button>
                                )}
                                <Button
                                  variant="outline-secondary"
                                  disabled={isLoading || !kartYoneticisi}
                                  onClick={() => {
                                    setOnayIslemSearch("");
                                    setShowOnayIslemlerModal(true);
                                  }}
                                  title="Onay Alınacak İşlemleri Seç (Dürbün)"
                                  className="d-flex align-items-center justify-content-center px-2 bg-light"
                                >
                                  <IconBinoculars size={14} />
                                </Button>
                              </InputGroup>
                            </div>
                          )}
                        </div>
                      </fieldset>
                    </div>
                  </Col>

                  {/* Sağ Kolon: Menü Yetkileri */}
                  <Col xs={12} lg={4} as="fieldset" disabled={!kartYoneticisi}>
                    <div className="p-3 rounded-3 border bg-light h-100">
                      <h6 className="fw-bold text-dark pb-2 border-bottom mb-2 d-flex align-items-center justify-content-between">
                        <span>Menü yetkileri</span>
                      </h6>

                      {/* Sistem yöneticisinde menü / görünüm yetkilerine bakılmaz (menuyuKullaniciyaSuz, gorunumYoneticisiMi):
                          kutular işaretlenebilir görünüp etkisiz kalıyordu; işaret kaldırılınca açılır, kayıtlı değerler korunur */}
                      {currentUser.isSysAdmin && (
                        <Alert variant="info" className="py-2 px-3 small mb-2">
                          Bu kullanıcı <strong>sistem yöneticisi</strong>: menü yetkileri uygulanmaz, tüm menüleri görür.
                          Kısıtlamak için soldaki <strong>Sistem yöneticisi</strong> işaretini kaldırın.
                        </Alert>
                      )}
                      {/* Eski programla aynı biçim: her menü için madde harfleri (docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.1) */}
                      <MenuYetkileriAlani
                        deger={currentUser.menuPerms as any}
                        degistir={(alan, yeni) => updateMenuPerm(alan as keyof UserProfile["menuPerms"], yeni)}
                        kilitli={!kartYoneticisi || !!currentUser.isSysAdmin}
                      />
                      {/* Hızlı menü (üst kısayol çubuğu) ve üst çubuk düğmeleri: aynı mantık, kullanıcı görünümü tablosunda */}
                      {kartYoneticisi && <KisayolYetkileriAlani kapali={kisayolKapali} degistir={setKisayolKapali} kilitli={!kartYoneticisi || !!currentUser.isSysAdmin} />}

                      {/* Sadece Döviz Fişi Görebilir (Kırmızı Uyarı Alanı) */}
                      <div className="mt-2 p-2 rounded border border-danger bg-danger-subtle">
                        <Form.Check
                          type="checkbox"
                          id="sadeceDovizFisiGorebilir"
                          disabled={!kartYoneticisi}
                          label={
                            <span className="small fw-bold text-danger">
                              Sadece döviz fişi görebilir
                            </span>
                          }
                          checked={Boolean(currentUser.sadeceDovizFisiGorebilir)}
                          onChange={(e) => updateField("sadeceDovizFisiGorebilir", e.target.checked)}
                        />
                      </div>
                    </div>
                  </Col>

                  {/* Alt Kısım: İstatistik Kodları */}
                  <Col xs={12} as="fieldset" disabled={!kartYoneticisi}>
                    <div className="p-3 rounded-3 border bg-light">
                      <h6 className="fw-bold text-dark border-bottom pb-2 mb-3 small">
                        İstatistik Grubu Atama
                        <span className="text-muted fw-normal ms-2" style={{ fontSize: "11px" }}>
                          (Döviz, Sarraf ve Perakende fişlerinde otomatik uygulanır)
                        </span>
                      </h6>
                      <Row className="g-3">

                        {/* Alış İstatistik */}
                        <Col xs={12} sm={6} md={3}>
                          <Form.Group as={Row} className="align-items-center mb-0">
                            <Form.Label column sm={5} className="small text-secondary fw-semibold text-sm-end pe-2 mb-0">
                              Alış kodu:
                            </Form.Label>
                            <Col sm={7}>
                              <InputGroup size="sm">
                                <Form.Control
                                  type="text"
                                  value={currentUser.buyStatCode || ""}
                                  onFocus={(e) => handleInputFocusOrClick(e, "buyStatCode")}
                                  onClick={(e) => handleInputFocusOrClick(e, "buyStatCode")}
                                  onChange={(e) => updateField("buyStatCode", e.target.value)}
                                  className="bg-white border font-monospace"
                                  style={{ maxWidth: "85px" }}
                                  placeholder="Kod"
                                />
                                <div
                                  className="form-control form-control-sm bg-light text-truncate text-secondary"
                                  style={{ fontSize: "0.78rem", minWidth: 0 }}
                                  title={getIstatistikNameByKod(currentUser.buyStatCode)}
                                >
                                  {getIstatistikNameByKod(currentUser.buyStatCode) || "Alış İstatistik"}
                                </div>
                                <Button
                                  variant="outline-primary"
                                  title="Listeden Seç"
                                  className="d-flex align-items-center px-2"
                                  onClick={() => openIstatistikLookup("buyStatCode", "Alış İstatistik Grubu Seçimi")}
                                >
                                  <IconBinoculars size={14} />
                                </Button>
                              </InputGroup>
                            </Col>
                          </Form.Group>
                        </Col>

                        {/* Satış İstatistik */}
                        <Col xs={12} sm={6} md={3}>
                          <Form.Group as={Row} className="align-items-center mb-0">
                            <Form.Label column sm={5} className="small text-secondary fw-semibold text-sm-end pe-2 mb-0">
                              Satış kodu:
                            </Form.Label>
                            <Col sm={7}>
                              <InputGroup size="sm">
                                <Form.Control
                                  type="text"
                                  value={currentUser.sellStatCode || ""}
                                  onFocus={(e) => handleInputFocusOrClick(e, "sellStatCode")}
                                  onClick={(e) => handleInputFocusOrClick(e, "sellStatCode")}
                                  onChange={(e) => updateField("sellStatCode", e.target.value)}
                                  className="bg-white border font-monospace"
                                  style={{ maxWidth: "85px" }}
                                  placeholder="Kod"
                                />
                                <div
                                  className="form-control form-control-sm bg-light text-truncate text-secondary"
                                  style={{ fontSize: "0.78rem", minWidth: 0 }}
                                  title={getIstatistikNameByKod(currentUser.sellStatCode)}
                                >
                                  {getIstatistikNameByKod(currentUser.sellStatCode) || "Satış İstatistik"}
                                </div>
                                <Button
                                  variant="outline-primary"
                                  title="Listeden Seç"
                                  className="d-flex align-items-center px-2"
                                  onClick={() => openIstatistikLookup("sellStatCode", "Satış İstatistik Grubu Seçimi")}
                                >
                                  <IconBinoculars size={14} />
                                </Button>
                              </InputGroup>
                            </Col>
                          </Form.Group>
                        </Col>

                        {/* Arbitraj Alış İstatistik */}
                        <Col xs={12} sm={6} md={3}>
                          <Form.Group as={Row} className="align-items-center mb-0">
                            <Form.Label column sm={5} className="small text-secondary fw-semibold text-sm-end pe-2 mb-0">
                              Arbitraj alış:
                            </Form.Label>
                            <Col sm={7}>
                              <InputGroup size="sm">
                                <Form.Control
                                  type="text"
                                  value={currentUser.arbitrageBuyStatCode || ""}
                                  onFocus={(e) => handleInputFocusOrClick(e, "arbitrageBuyStatCode")}
                                  onClick={(e) => handleInputFocusOrClick(e, "arbitrageBuyStatCode")}
                                  onChange={(e) => updateField("arbitrageBuyStatCode", e.target.value)}
                                  className="bg-white border font-monospace"
                                  style={{ maxWidth: "85px" }}
                                  placeholder="Kod"
                                />
                                <div
                                  className="form-control form-control-sm bg-light text-truncate text-secondary"
                                  style={{ fontSize: "0.78rem", minWidth: 0 }}
                                  title={getIstatistikNameByKod(currentUser.arbitrageBuyStatCode)}
                                >
                                  {getIstatistikNameByKod(currentUser.arbitrageBuyStatCode) || "Arb. Alış İstatistik"}
                                </div>
                                <Button
                                  variant="outline-primary"
                                  title="Listeden Seç"
                                  className="d-flex align-items-center px-2"
                                  onClick={() => openIstatistikLookup("arbitrageBuyStatCode", "Arbitraj Alış İstatistik Seçimi")}
                                >
                                  <IconBinoculars size={14} />
                                </Button>
                              </InputGroup>
                            </Col>
                          </Form.Group>
                        </Col>

                        {/* Arbitraj Satış İstatistik */}
                        <Col xs={12} sm={6} md={3}>
                          <Form.Group as={Row} className="align-items-center mb-0">
                            <Form.Label column sm={5} className="small text-secondary fw-semibold text-sm-end pe-2 mb-0">
                              Arbitraj satış:
                            </Form.Label>
                            <Col sm={7}>
                              <InputGroup size="sm">
                                <Form.Control
                                  type="text"
                                  value={currentUser.arbitrageSellStatCode || ""}
                                  onFocus={(e) => handleInputFocusOrClick(e, "arbitrageSellStatCode")}
                                  onClick={(e) => handleInputFocusOrClick(e, "arbitrageSellStatCode")}
                                  onChange={(e) => updateField("arbitrageSellStatCode", e.target.value)}
                                  className="bg-white border font-monospace"
                                  style={{ maxWidth: "85px" }}
                                  placeholder="Kod"
                                />
                                <div
                                  className="form-control form-control-sm bg-light text-truncate text-secondary"
                                  style={{ fontSize: "0.78rem", minWidth: 0 }}
                                  title={getIstatistikNameByKod(currentUser.arbitrageSellStatCode)}
                                >
                                  {getIstatistikNameByKod(currentUser.arbitrageSellStatCode) || "Arb. Satış İstatistik"}
                                </div>
                                <Button
                                  variant="outline-primary"
                                  title="Listeden Seç"
                                  className="d-flex align-items-center px-2"
                                  onClick={() => openIstatistikLookup("arbitrageSellStatCode", "Arbitraj Satış İstatistik Seçimi")}
                                >
                                  <IconBinoculars size={14} />
                                </Button>
                              </InputGroup>
                            </Col>
                          </Form.Group>
                        </Col>

                      </Row>
                    </div>
                  </Col>

                </Row>
              </Tab.Pane>

              {/* TAB 2: GÖRÜNÜM AYARLARI */}
              <Tab.Pane eventKey="gorunum">
                <div className="d-flex flex-column gap-4">

                  <Row className="g-4">
                    {/* Sol Kolon: Program & Grid Görünümü */}
                    <Col xs={12} md={6}>
                      <div className="p-3 rounded-3 border bg-light h-100">
                        <div className="d-flex align-items-center justify-content-between pb-2 border-bottom mb-3">
                          <Form.Check
                            type="checkbox"
                            id="enableProgramTheme"
                            label={<span className="fw-bold text-dark">Program</span>}
                            checked={currentUser.appearance?.enableProgramTheme ?? true}
                            onChange={(e) =>
                              updateAppearanceField("enableProgramTheme", e.target.checked)
                            }
                          />
                        </div>

                        <div className="d-flex flex-column gap-2">
                          {/* Zemin Rengi */}
                          <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                            <span className="small fw-semibold text-secondary">Zemin rengi</span>
                            <div className="d-flex align-items-center gap-2">
                              <input
                                type="color"
                                value={currentUser.appearance?.programBgColor || "#f8fafc"}
                                onChange={(e) => updateAppearanceField("programBgColor", e.target.value)}
                                className="form-control form-control-color p-0 border-0"
                                style={{ width: "36px", height: "30px", cursor: "pointer" }}
                              />
                            </div>
                          </div>

                          {/* Yazı Rengi */}
                          <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                            <span className="small fw-semibold text-secondary">Yazı rengi</span>
                            <div className="d-flex align-items-center gap-2">
                              <input
                                type="color"
                                value={currentUser.appearance?.programTextColor || "#0f172a"}
                                onChange={(e) => updateAppearanceField("programTextColor", e.target.value)}
                                className="form-control form-control-color p-0 border-0"
                                style={{ width: "36px", height: "30px", cursor: "pointer" }}
                              />
                            </div>
                          </div>

                          {/* Font */}
                          <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                            <span className="small fw-semibold text-secondary">Program fontu</span>
                            <FontSelectDropdown
                              value={currentUser.appearance?.programFont || "Segoe UI, sans-serif"}
                              onChange={(val) => updateAppearanceField("programFont", val)}
                            />
                          </div>

                          {/* Grid Başlık Rengi */}
                          <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                            <span className="small fw-semibold text-secondary">Grid başlık rengi</span>
                            <input
                              type="color"
                              value={currentUser.appearance?.gridHeaderBgColor || "#cbe5ff"}
                              onChange={(e) =>
                                updateAppearanceField("gridHeaderBgColor", e.target.value)
                              }
                              className="form-control form-control-color p-0 border-0"
                              style={{ width: "36px", height: "30px", cursor: "pointer" }}
                            />
                          </div>

                          {/* Grid Zemin Rengi */}
                          <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                            <span className="small fw-semibold text-secondary">Grid zemin rengi</span>
                            <input
                              type="color"
                              value={currentUser.appearance?.gridBgColor || "#ffffff"}
                              onChange={(e) => updateAppearanceField("gridBgColor", e.target.value)}
                              className="form-control form-control-color p-0 border-0"
                              style={{ width: "36px", height: "30px", cursor: "pointer" }}
                            />
                          </div>

                          {/* Grid Fontu */}
                          <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                            <span className="small fw-semibold text-secondary">Grid fontu</span>
                            <FontSelectDropdown
                              value={currentUser.appearance?.gridFont || "Segoe UI, sans-serif"}
                              onChange={(val) => updateAppearanceField("gridFont", val)}
                            />
                          </div>

                          {/* Pencere Zemin Rengi */}
                          <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                            <span className="small fw-semibold text-secondary">Pencere zemin rengi</span>
                            <input
                              type="color"
                              value={currentUser.appearance?.windowBgColor || "#ffffff"}
                              onChange={(e) => updateAppearanceField("windowBgColor", e.target.value)}
                              className="form-control form-control-color p-0 border-0"
                              style={{ width: "36px", height: "30px", cursor: "pointer" }}
                            />
                          </div>

                          {/* Pencere Yazı Rengi */}
                          <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                            <span className="small fw-semibold text-secondary">Pencere yazı rengi</span>
                            <input
                              type="color"
                              value={currentUser.appearance?.windowTextColor || "#000000"}
                              onChange={(e) => updateAppearanceField("windowTextColor", e.target.value)}
                              className="form-control form-control-color p-0 border-0"
                              style={{ width: "36px", height: "30px", cursor: "pointer" }}
                            />
                          </div>

                          {/* Pencere Fokus Rengi */}
                          <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                            <span className="small fw-semibold text-secondary">Pencere fokus rengi</span>
                            <input
                              type="color"
                              value={currentUser.appearance?.windowFocusColor || "#e2e8f0"}
                              onChange={(e) => updateAppearanceField("windowFocusColor", e.target.value)}
                              className="form-control form-control-color p-0 border-0"
                              style={{ width: "36px", height: "30px", cursor: "pointer" }}
                            />
                          </div>
                        </div>
                      </div>
                    </Col>

                    {/* Sağ Kolon: Menü, Alış & Satış Başlığı */}
                    <Col xs={12} md={6}>
                      <div className="d-flex flex-column gap-3 h-100">
                        {/* Menü Görünümü */}
                        <div className="p-3 rounded-3 border bg-light">
                          <div className="d-flex align-items-center justify-content-between pb-2 border-bottom mb-2">
                            <Form.Check
                              type="checkbox"
                              id="enableMenuTheme"
                              label={<span className="fw-bold text-dark">Menü</span>}
                              checked={currentUser.appearance?.enableMenuTheme ?? true}
                              onChange={(e) =>
                                updateAppearanceField("enableMenuTheme", e.target.checked)
                              }
                            />
                          </div>

                          <div className="d-flex flex-column gap-2">
                            <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                              <span className="small fw-semibold text-secondary">Zemin rengi</span>
                              <input
                                type="color"
                                value={currentUser.appearance?.menuBgColor || "#bfe0ff"}
                                onChange={(e) => updateAppearanceField("menuBgColor", e.target.value)}
                                className="form-control form-control-color p-0 border-0"
                                style={{ width: "36px", height: "30px", cursor: "pointer" }}
                              />
                            </div>

                            <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                              <span className="small fw-semibold text-secondary">Seçilen zemin rengi</span>
                              <input
                                type="color"
                                value={currentUser.appearance?.menuSelectedBgColor || "#ff80ff"}
                                onChange={(e) =>
                                  updateAppearanceField("menuSelectedBgColor", e.target.value)
                                }
                                className="form-control form-control-color p-0 border-0"
                                style={{ width: "36px", height: "30px", cursor: "pointer" }}
                              />
                            </div>

                            {/* Menü Fontu */}
                            <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                              <span className="small fw-semibold text-secondary">Menü fontu</span>
                              <FontSelectDropdown
                                value={currentUser.appearance?.menuFont || "Segoe UI, sans-serif"}
                                onChange={(val) => updateAppearanceField("menuFont", val)}
                              />
                            </div>

                            {/* Menü Başlık Fontu */}
                            <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                              <span className="small fw-semibold text-secondary">Menü başlık fontu</span>
                              <FontSelectDropdown
                                value={currentUser.appearance?.menuHeaderFont || "Segoe UI, sans-serif"}
                                onChange={(val) => updateAppearanceField("menuHeaderFont", val)}
                              />
                            </div>


                            <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                              <span className="small fw-semibold text-secondary">Başlık zemin rengi</span>
                              <input
                                type="color"
                                value={currentUser.appearance?.menuHeaderBgColor || "#000080"}
                                onChange={(e) =>
                                  updateAppearanceField("menuHeaderBgColor", e.target.value)
                                }
                                className="form-control form-control-color p-0 border-0"
                                style={{ width: "36px", height: "30px", cursor: "pointer" }}
                              />
                            </div>

                            <div className="d-flex align-items-center justify-content-between p-2 bg-white rounded border">
                              <span className="small fw-semibold text-secondary">Arka plan rengi</span>
                              <input
                                type="color"
                                value={currentUser.appearance?.menuBackdropColor || "#ff8080"}
                                onChange={(e) =>
                                  updateAppearanceField("menuBackdropColor", e.target.value)
                                }
                                className="form-control form-control-color p-0 border-0"
                                style={{ width: "36px", height: "30px", cursor: "pointer" }}
                              />
                            </div>
                          </div>
                        </div>

                        {/* Alış Başlığı */}
                        <div className="p-3 rounded-3 border bg-light">
                          <div className="d-flex align-items-center justify-content-between pb-2 border-bottom mb-2">
                            <Form.Check
                              type="checkbox"
                              id="enableBuyHeaderTheme"
                              label={<span className="fw-bold text-dark">Alış başlığı</span>}
                              checked={currentUser.appearance?.enableBuyHeaderTheme ?? false}
                              onChange={(e) =>
                                updateAppearanceField("enableBuyHeaderTheme", e.target.checked)
                              }
                            />
                          </div>
                          <Row className="g-2">
                            <Col xs={6}>
                              <div className="p-2 bg-white rounded border d-flex align-items-center justify-content-between">
                                <span className="small text-secondary">Zemin</span>
                                <input
                                  type="color"
                                  value={currentUser.appearance?.buyHeaderBgColor || "#e2e8f0"}
                                  onChange={(e) =>
                                    updateAppearanceField("buyHeaderBgColor", e.target.value)
                                  }
                                  className="form-control form-control-color p-0 border-0"
                                  style={{ width: "30px", height: "26px" }}
                                />
                              </div>
                            </Col>
                            <Col xs={6}>
                              <div className="p-2 bg-white rounded border d-flex align-items-center justify-content-between">
                                <span className="small text-secondary">Yazı</span>
                                <input
                                  type="color"
                                  value={currentUser.appearance?.buyHeaderTextColor || "#000000"}
                                  onChange={(e) =>
                                    updateAppearanceField("buyHeaderTextColor", e.target.value)
                                  }
                                  className="form-control form-control-color p-0 border-0"
                                  style={{ width: "30px", height: "26px" }}
                                />
                              </div>
                            </Col>
                          </Row>
                        </div>

                        {/* Satış Başlığı */}
                        <div className="p-3 rounded-3 border bg-light">
                          <div className="d-flex align-items-center justify-content-between pb-2 border-bottom mb-2">
                            <Form.Check
                              type="checkbox"
                              id="enableSellHeaderTheme"
                              label={<span className="fw-bold text-dark">Satış başlığı</span>}
                              checked={currentUser.appearance?.enableSellHeaderTheme ?? false}
                              onChange={(e) =>
                                updateAppearanceField("enableSellHeaderTheme", e.target.checked)
                              }
                            />
                          </div>
                          <Row className="g-2">
                            <Col xs={6}>
                              <div className="p-2 bg-white rounded border d-flex align-items-center justify-content-between">
                                <span className="small text-secondary">Zemin</span>
                                <input
                                  type="color"
                                  value={currentUser.appearance?.sellHeaderBgColor || "#e2e8f0"}
                                  onChange={(e) =>
                                    updateAppearanceField("sellHeaderBgColor", e.target.value)
                                  }
                                  className="form-control form-control-color p-0 border-0"
                                  style={{ width: "30px", height: "26px" }}
                                />
                              </div>
                            </Col>
                            <Col xs={6}>
                              <div className="p-2 bg-white rounded border d-flex align-items-center justify-content-between">
                                <span className="small text-secondary">Yazı</span>
                                <input
                                  type="color"
                                  value={currentUser.appearance?.sellHeaderTextColor || "#000000"}
                                  onChange={(e) =>
                                    updateAppearanceField("sellHeaderTextColor", e.target.value)
                                  }
                                  className="form-control form-control-color p-0 border-0"
                                  style={{ width: "30px", height: "26px" }}
                                />
                              </div>
                            </Col>
                          </Row>
                        </div>
                      </div>
                    </Col>
                  </Row>

                  {/* HAZIR RENK & UYUMLU TEMA PAKETLERİ (PRESET THEMES) */}
                  <Card className="border shadow-sm rounded-3 bg-white mt-1">
                    <Card.Header className="bg-light py-2.5 px-3 border-bottom d-flex align-items-center justify-content-between flex-wrap gap-2">
                      <div className="d-flex align-items-center gap-2">
                        <IconSparkles className="text-warning" size={20} />
                        <span className="fw-bold text-dark fs-6">Hazır Uyumlu Renk & Font Temaları (Tek Tıkla Seç)</span>
                      </div>
                      <span className="text-muted small">
                        İstediğiniz temaya tıklayarak tüm renk ve font ayarlarını anında otomatik doldurabilirsiniz.
                      </span>
                    </Card.Header>
                    <Card.Body className="p-3">
                      <Row className="g-3">
                        {THEME_PRESETS.map((preset) => (
                          <Col xs={12} sm={6} lg={4} key={preset.id}>
                            <div className="p-3 rounded-3 border h-100 d-flex flex-column justify-content-between bg-white hover-shadow transition-all position-relative">
                              <div>
                                <div className="d-flex align-items-center justify-content-between mb-2">
                                  <Badge bg={preset.badgeColor as any} className="font-monospace px-2 py-1">
                                    {preset.badge}
                                  </Badge>
                                  <span className="small text-muted font-monospace" style={{ fontSize: "11px" }}>
                                    {preset.previewFont.split(",")[0]}
                                  </span>
                                </div>
                                <h6 className="fw-bold text-dark mb-1">{preset.name}</h6>
                                <p className="text-secondary small mb-3" style={{ fontSize: "12px", minHeight: "36px" }}>
                                  {preset.description}
                                </p>

                                {/* Mini Renk Paleti Önizleme Şeridi */}
                                <div className="d-flex align-items-center gap-1.5 p-2 rounded border mb-3" style={{ backgroundColor: preset.previewBg }}>
                                  <div
                                    className="rounded-circle border"
                                    style={{ width: "16px", height: "16px", backgroundColor: preset.previewAccent }}
                                    title="Aksan Rengi"
                                  />
                                  <div
                                    className="rounded-circle border"
                                    style={{ width: "16px", height: "16px", backgroundColor: preset.previewText }}
                                    title="Yazı Rengi"
                                  />
                                  <div
                                    className="rounded-circle border"
                                    style={{ width: "16px", height: "16px", backgroundColor: preset.previewBg }}
                                    title="Arka Plan"
                                  />
                                  <span
                                    className="ms-auto fw-bold"
                                    style={{
                                      color: preset.previewText,
                                      fontFamily: preset.previewFont,
                                      fontSize: "12px",
                                    }}
                                  >
                                    Örnek Metin ₺
                                  </span>
                                </div>
                              </div>

                              <Button
                                variant="outline-primary"
                                size="sm"
                                className="w-100 fw-semibold d-flex align-items-center justify-content-center gap-1.5 py-1.5"
                                onClick={() => handleApplyThemePreset(preset)}
                              >
                                <IconSparkles size={14} /> Bu Temayı Uygula
                              </Button>
                            </div>
                          </Col>
                        ))}
                      </Row>
                    </Card.Body>
                  </Card>
                </div>
              </Tab.Pane>

              {/* TAB 3: MENÜ & SİDEBAR YERLEŞİM DÜZENİ */}
              <Tab.Pane eventKey="menu">
                <div className="p-1">
                  <div className="d-flex align-items-center justify-content-between mb-3 pb-2 border-bottom flex-wrap gap-2">
                    <div>
                      <h5 className="fw-bold text-dark mb-1 d-flex align-items-center gap-2">
                        <IconLayoutSidebar size={22} className="text-primary" />
                        Sidebar &amp; Menü Yerleşim Düzeni
                      </h5>
                      <span className="text-muted small">
                        Dikey (Sidebar) veya Yatay (Header) menü grubunu seçerek kullanım alışkanlığınıza en uygun düzeni belirleyin.
                      </span>
                    </div>
                    <Badge bg="primary-subtle" className="text-primary border border-primary-subtle px-3 py-1.5 fw-semibold fs-6">
                      Aktif: {SIDEBAR_STYLES.find((s) => s.id === (currentUser.appearance?.sidebarStyle || "classic"))?.title}
                    </Badge>
                  </div>

                  {/* Dikey Menü (Sidebar) / Yatay Menü (Header) 2'li Kategori Seçici */}
                  <div className="d-flex align-items-center gap-2 mb-3 flex-wrap">
                    <Button
                      variant={menuOrientationTab === "vertical" ? "primary" : "outline-secondary"}
                      size="sm"
                      className="fw-semibold px-3 py-1.5 d-flex align-items-center gap-2 rounded-3"
                      onClick={() => setMenuOrientationTab("vertical")}
                    >
                      <IconLayoutSidebar size={16} />
                      <span>Dikey Menü (Sidebar)</span>
                      <Badge bg={menuOrientationTab === "vertical" ? "light" : "secondary"} text={menuOrientationTab === "vertical" ? "primary" : "light"} pill>
                        {SIDEBAR_STYLES.filter((s) => s.orientation === "vertical").length}
                      </Badge>
                    </Button>
                    <Button
                      variant={menuOrientationTab === "horizontal" ? "primary" : "outline-secondary"}
                      size="sm"
                      className="fw-semibold px-3 py-1.5 d-flex align-items-center gap-2 rounded-3"
                      onClick={() => setMenuOrientationTab("horizontal")}
                    >
                      <IconLayoutNavbar size={16} />
                      <span>Yatay Menü (Header)</span>
                      <Badge bg={menuOrientationTab === "horizontal" ? "light" : "secondary"} text={menuOrientationTab === "horizontal" ? "primary" : "light"} pill>
                        {SIDEBAR_STYLES.filter((s) => s.orientation === "horizontal").length}
                      </Badge>
                    </Button>
                  </div>

                  <Row className="g-3">
                    {SIDEBAR_STYLES.filter((s) => s.orientation === menuOrientationTab).map((styleItem, idx) => {
                      const isSelected = (currentUser.appearance?.sidebarStyle || "classic") === styleItem.id;
                      return (
                        <Col key={styleItem.id} xs={12} md={6} lg={4}>
                          <div
                            onClick={() => updateAppearanceField("sidebarStyle", styleItem.id)}
                            className={`p-3 rounded-3 border h-100 position-relative transition-all d-flex flex-column justify-content-between ${isSelected
                              ? "border-primary bg-primary-subtle bg-opacity-25 shadow-sm"
                              : "border-light-subtle bg-white hover-shadow"
                              }`}
                            style={{
                              borderWidth: isSelected ? "2px" : "1px",
                              cursor: "pointer",
                              transition: "all 0.18s ease-in-out",
                            }}
                          >
                            <div>
                              <div className="d-flex align-items-center justify-content-between mb-2">
                                <span
                                  className={`badge ${isSelected ? "bg-primary text-white" : "bg-secondary-subtle text-secondary"
                                    } rounded-pill px-2 py-0.5 small`}
                                >
                                  {styleItem.badge}
                                </span>
                                {isSelected ? (
                                  <span
                                    className="d-inline-flex align-items-center justify-content-center rounded-circle bg-primary text-white shadow-xs"
                                    style={{ width: "22px", height: "22px" }}
                                  >
                                    <IconCheck size={14} strokeWidth={3} />
                                  </span>
                                ) : (
                                  <Button
                                    variant="outline-primary"
                                    size="sm"
                                    className="py-0 px-2 fw-semibold"
                                    style={{ fontSize: "11px" }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      updateAppearanceField("sidebarStyle", styleItem.id);
                                    }}
                                  >
                                    Seç
                                  </Button>
                                )}
                              </div>

                              <h6 className={`mb-1 fw-bold ${isSelected ? "text-primary" : "text-dark"}`}>
                                {idx + 1}. {styleItem.title}
                              </h6>
                              <div className="text-secondary small fw-medium mb-1.5" style={{ fontSize: "12px" }}>
                                {styleItem.subtitle}
                              </div>
                              <p
                                className="text-muted small mb-2.5"
                                style={{ lineHeight: "1.35", fontSize: "0.8rem", minHeight: "36px" }}
                              >
                                {styleItem.description}
                              </p>
                            </div>

                            {/* Mini Şematik Önizleme */}
                            <SidebarStylePreview styleId={styleItem.id} isSelected={isSelected} />
                          </div>
                        </Col>
                      );
                    })}
                  </Row>
                </div>
              </Tab.Pane>


            </Tab.Content>
          </Card.Body>
        </Card>
      </Tab.Container>

      {/* Şifre sıfırlama onayı ve bir kez gösterilen geçici şifre */}
      <Modal show={sifreSifirlaOnay} onHide={() => setSifreSifirlaOnay(false)} centered>
        <Modal.Body className="p-4">
          <strong>{currentUser.username}</strong> kullanıcısının şifresi sıfırlansın mı? Mevcut şifresi geçersiz olur.
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" size="sm" onClick={() => setSifreSifirlaOnay(false)}>
            Vazgeç
          </Button>
          <Button variant="primary" size="sm" onClick={handleSifreSifirla}>
            Sıfırla
          </Button>
        </Modal.Footer>
      </Modal>

      <Modal show={!!geciciSifre} onHide={() => setGeciciSifre(null)} backdrop="static" keyboard={false} centered>
        <Modal.Header>
          <Modal.Title as="h6">Geçici Şifre</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="mb-2">
            <strong>{geciciSifre?.kullaniciAdi}</strong> için geçici şifre:
          </p>
          <div
            className="font-monospace text-center p-3 mb-3 border rounded bg-light"
            style={{ fontSize: "1.3rem", letterSpacing: "1px", userSelect: "all" }}
          >
            {geciciSifre?.sifre}
          </div>
          <Alert variant="warning" className="mb-0 small">
            Bu şifre bir daha gösterilmez. Kullanıcı ilk girişinde kendi şifresini belirleyecek.
          </Alert>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="primary" size="sm" onClick={() => setGeciciSifre(null)}>
            Not aldım, kapat
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Modal 1: Konsolide Veritabanları */}
      <Modal
        show={showConsolidatedModal}
        onHide={() => setShowConsolidatedModal(false)}
        size="lg"
        centered
      >
        <Modal.Header closeButton className="bg-light">
          <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2">
            <IconDatabase size={20} className="text-primary" /> Konsolide Veritabanı Tanımları
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-4">
          <p className="text-muted small mb-3">
            Şube ve konsolide raporlama için yetkilendirilen veritabanı bağlantılarını yapılandırın.
          </p>
          <Table hover responsive className="align-middle mb-3 border">
            <thead className="bg-light">
              <tr>
                <th>Durum</th>
                <th>Veritabanı Adı</th>
                <th>Sunucu IP / Host</th>
                <th className="text-center">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {dbList.map((db) => (
                <tr key={db.id}>
                  <td>
                    <Form.Check
                      type="switch"
                      checked={db.active}
                      onChange={() =>
                        setDbList((prev) =>
                          prev.map((d) => (d.id === db.id ? { ...d, active: !d.active } : d))
                        )
                      }
                    />
                  </td>
                  <td className="fw-semibold text-primary">{db.name}</td>
                  <td className="text-muted font-monospace">{db.server}</td>
                  <td className="text-center">
                    <Button
                      variant="outline-info"
                      size="sm"
                      className="py-0 px-2"
                      onClick={() => alert(`Bağlantı başarılı: ${db.server}`)}
                    >
                      <IconServer size={14} className="me-1" /> Test Et
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Button
            variant="outline-primary"
            size="sm"
            className="fw-semibold"
            onClick={() => {
              const newName = prompt("Yeni Veritabanı Adı:");
              if (newName) {
                setDbList([
                  ...dbList,
                  {
                    id: String(Date.now()),
                    name: newName,
                    server: "192.168.1.120",
                    active: true,
                  },
                ]);
              }
            }}
          >
            <IconPlus size={16} className="me-1" /> Yeni Veritabanı Ekle
          </Button>
        </Modal.Body>
        <Modal.Footer className="bg-light">
          <Button variant="secondary" size="sm" onClick={() => setShowConsolidatedModal(false)}>
            Kapat
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setShowConsolidatedModal(false);
              setAlertSuccess("Konsolide veritabanı ayarları başarıyla kaydedildi.");
              setTimeout(() => setAlertSuccess(null), 3000);
            }}
          >
            Kaydet
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Modal 2: e-Belge Tanımları */}
      <Modal
        show={showEDocumentModal}
        onHide={() => setShowEDocumentModal(false)}
        size="lg"
        centered
      >
        <Modal.Header closeButton className="bg-light">
          <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2">
            <IconFileCertificate size={20} className="text-warning" /> e-Belge Tanımları & Entegrasyon
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-4">
          <Row className="g-3">
            <Col xs={12} sm={6}>
              <Form.Group>
                <Form.Label className="small text-secondary fw-semibold">
                  E-Fatura Seri / Ön Ek
                </Form.Label>
                <Form.Control
                  type="text"
                  defaultValue="EMA2026"
                  onFocus={(e) => (e.target as HTMLInputElement).select()}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                  className="bg-light border"
                />
              </Form.Group>
            </Col>
            <Col xs={12} sm={6}>
              <Form.Group>
                <Form.Label className="small text-secondary fw-semibold">
                  E-Arşiv Seri / Ön Ek
                </Form.Label>
                <Form.Control
                  type="text"
                  defaultValue="EMA2026"
                  onFocus={(e) => (e.target as HTMLInputElement).select()}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                  className="bg-light border"
                />
              </Form.Group>
            </Col>
            <Col xs={12} sm={6}>
              <Form.Group>
                <Form.Label className="small text-secondary fw-semibold">
                  E-Müstahsil Seri / Ön Ek
                </Form.Label>
                <Form.Control
                  type="text"
                  defaultValue="EMM2026"
                  onFocus={(e) => (e.target as HTMLInputElement).select()}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                  className="bg-light border"
                />
              </Form.Group>
            </Col>

            <Col xs={12} sm={6}>
              <Form.Group>
                <Form.Label className="small text-secondary fw-semibold">
                  Entegratör Seçimi
                </Form.Label>
                <Form.Select className="bg-light border">
                  <option value="uyumsoft">Uyumsoft Entegratör</option>
                  <option value="innova">İnnova Bilişim</option>
                  <option value="turkkep">TÜRKKEP</option>
                  <option value="qnb">eFinans / QNB</option>
                  <option value="logo">Logo e-Devlet</option>
                </Form.Select>
              </Form.Group>
            </Col>
            <Col xs={12}>
              <Form.Check
                type="checkbox"
                id="autoSendEDoc"
                defaultChecked
                label="Belge kaydedildiğinde otomatik GİB kuyruğuna aktar"
                className="small fw-semibold text-secondary"
              />
            </Col>
          </Row>
        </Modal.Body>
        <Modal.Footer className="bg-light">
          <Button variant="secondary" size="sm" onClick={() => setShowEDocumentModal(false)}>
            Kapat
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setShowEDocumentModal(false);
              setAlertSuccess("e-Belge tanımları başarıyla güncellendi.");
              setTimeout(() => setAlertSuccess(null), 3000);
            }}
          >
            Kaydet
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Modal 3: Vezne Arama & Seçici (LookupModal) */}
      <LookupModal<{ id: number; kod: string; name: string }>
        show={showCashierModal}
        onHide={() => setShowCashierModal(false)}
        title="Vezne Listesi & Arama"
        items={cashierList}
        selectedId={selectedCashierValue}
        searchPlaceholder="Vezne kodu veya adı ile arayın..."
        columns={[
          {
            header: "Vezne Kodu",
            width: "120px",
            align: "center",
            render: (v) => <span className="badge bg-light text-primary border font-monospace fw-bold px-2 py-1">{v.kod || v.id}</span>,
          },
          {
            header: "Vezne Adı",
            render: (v) => <span className="fw-semibold text-dark">{v.name}</span>,
          },
          {
            header: "No / ID",
            width: "100px",
            align: "center",
            render: (v) => <span className="text-muted small font-monospace">{v.id}</span>,
          },
        ]}
        filterFn={(item, term) => {
          const t = term.toLowerCase();
          return (
            String(item.kod || "").toLowerCase().includes(t) ||
            String(item.name || "").toLowerCase().includes(t) ||
            String(item.id).includes(t)
          );
        }}
        onSelect={(item) => {
          updateField("cashierCode", String(item.id));
          setShowCashierModal(false);
        }}
      />

      {/* Modal 3.5: Kullanıcı Arama & Seçici (LookupModal) */}
      <LookupModal<UserProfile>
        show={showUserLookupModal}
        onHide={() => setShowUserLookupModal(false)}
        title="Kullanıcı Listesi & Arama"
        items={users}
        selectedId={currentUser?.id}
        searchPlaceholder="Kullanıcı adı, isim veya vezne ile arayın..."
        columns={[
          {
            header: "Kullanıcı Adı",
            width: "160px",
            render: (u) => <span className="fw-bold text-dark font-monospace">{u.username}</span>,
          },
          {
            header: "Adı Soyadı",
            render: (u) => <span>{u.fullName || u.username}</span>,
          },
          {
            header: "Vezne Kodu",
            width: "110px",
            align: "center",
            render: (u) => <Badge bg="light" className="text-primary border font-monospace px-2 py-1">{u.cashierCode || "-"}</Badge>,
          },
          {
            header: "Yetki Rolü",
            width: "110px",
            align: "center",
            render: (u) => <Badge bg={u.isSysAdmin ? "danger" : "secondary"}>{u.isSysAdmin ? "Yönetici" : "Kullanıcı"}</Badge>,
          },
        ]}
        filterFn={(item, term) => {
          const t = term.toLowerCase();
          return (
            (item.username || "").toLowerCase().includes(t) ||
            (item.fullName || "").toLowerCase().includes(t) ||
            (item.cashierCode || "").toLowerCase().includes(t) ||
            String(item.id || "").includes(t)
          );
        }}
        onSelect={(selectedU) => {
          const idx = users.findIndex((u) => String(u.id) === String(selectedU.id));
          if (idx !== -1) {
            adEslesmesiRef.current = null;
            setUserIndex(idx);
            setCurrentUser(ensureUserSidebarStyle(JSON.parse(JSON.stringify(users[idx]))));
            setIsNewRecord(false);
          }
          setShowUserLookupModal(false);
        }}
      />

      {/* Modal 4: İstatistik Grubu Seçici */}
      <LookupModal<StatisticItem>
        show={istatistikModalConfig.show}
        onHide={() => setIstatistikModalConfig((p) => ({ ...p, show: false }))}
        title={istatistikModalConfig.title}
        items={filteredIstatistikList}
        searchPlaceholder="Kod, açıklama veya ID ile arayın..."
        columns={[
          {
            header: "ID",
            width: "65px",
            align: "center",
            render: (s) => <span className="font-monospace fw-semibold text-muted small">{s.id}</span>,
          },
          {
            header: "Kod",
            width: "110px",
            render: (s) => <Badge bg="secondary" className="font-monospace">{s.kod}</Badge>,
          },
          {
            header: "Fiş Tipi",
            width: "120px",
            align: "center",
            render: (s) => {
              const ft = Number(s.fisTipi);
              const label = ft === 0 ? "0 - ALIŞ" : ft === 1 ? "1 - SATIŞ" : ft === 2 ? "2 - ALIŞ-SATIŞ" : `${ft}`;
              const badgeVariant = ft === 0 ? "primary" : ft === 1 ? "success" : "info";
              return <Badge bg={badgeVariant} className="px-2 py-1">{label}</Badge>;
            },
          },
          {
            header: "Açıklama",
            render: (s) => <span className="fw-medium">{s.aciklama}</span>,
          },
        ]}
        filterFn={(item, term) => {
          const t = term.toLowerCase();
          return (
            (item.kod || "").toLowerCase().includes(t) ||
            (item.aciklama || "").toLowerCase().includes(t) ||
            String(item.id).includes(t)
          );
        }}
        onSelect={(item) => {
          // Seçilen istatistiğin KODUNU ilgili stat kod alanına yaz
          updateField(istatistikModalConfig.field, (item.kod || "") as any);
          setIstatistikModalConfig((p) => ({ ...p, show: false }));
        }}
      />

      {/* Modal 5: Yazıcı Tanımları & Seçim (LookupModal) */}
      <LookupModal<YaziciItem>
        show={showPrinterModal}
        onHide={() => setShowPrinterModal(false)}
        title="Yazıcı Tanımları Listesi & Seçim (F- Yazıcı Tanımları)"
        items={printerList}
        searchPlaceholder="Yazıcı tanım adı, cihaz adı, bağlantı noktası veya sıra no ile arayın..."
        columns={[
          {
            // Kutuya yazılan / kaydedilen numara (YAZICI_ID)
            header: "Yazıcı No",
            width: "90px",
            align: "center",
            render: (p) => (
              <span className="badge bg-light text-primary border font-monospace fw-bold px-2 py-1">
                #{p.id}
              </span>
            ),
          },
          {
            header: "Sıra",
            width: "60px",
            align: "center",
            render: (p) => <span className="text-secondary small font-monospace">{p.siraNo}</span>,
          },
          {
            header: "Yazıcı Tanım Adı",
            render: (p) => (
              <div>
                <span className="fw-bold text-dark">{p.ad}</span>
                {p.cihazAdi && (
                  <span className="text-muted small ms-2">({p.cihazAdi})</span>
                )}
              </div>
            ),
          },
          {
            header: "Bağlantı Noktası",
            width: "160px",
            render: (p) => (
              <span className="text-secondary small font-monospace">
                {p.baglantiNoktasi || "-"}
              </span>
            ),
          },
          {
            header: "Kopya",
            width: "80px",
            align: "center",
            render: (p) => (
              <span className="badge bg-secondary px-2 py-1">
                {p.kopyaSayisi || 1} Kopya
              </span>
            ),
          },
        ]}
        filterFn={(item, term) => {
          const t = term.toLowerCase();
          return (
            (item.ad || "").toLowerCase().includes(t) ||
            (item.cihazAdi || "").toLowerCase().includes(t) ||
            (item.baglantiNoktasi || "").toLowerCase().includes(t) ||
            String(item.siraNo || "").includes(t) ||
            String(item.id || "").includes(t)
          );
        }}
        onSelect={(item) => {
          // YAZICI_ID saklanır (sunucu bunu doğrudan TODVZ_KULLANICI.YAZICI_ID'ye yazar); SIRA_NO değil
          updateField("printerId", String(item.id));
          setShowPrinterModal(false);
        }}
      />

      <SidebarStyleSecimModal
        show={showSidebarStyleModal}
        onClose={() => setShowSidebarStyleModal(false)}
        selectedStyle={(currentUser.appearance?.sidebarStyle as any) || "classic"}
        onSelect={(newStyle) => updateAppearanceField("sidebarStyle", newStyle)}
      />

      {/* Modal: Cari Kart Sınırlama & Atama Modalı */}
      <CariKartAtamaModal
        show={showCariAtamaModal}
        onHide={() => setShowCariAtamaModal(false)}
        userTitle={currentUser.fullName || currentUser.username}
        cariSinirlamaTipi={currentUser.cariSinirlamaTipi}
        initialSelectedIds={currentUser.atananCariIdler || []}
        cariListesi={cariListesi}
        isLoading={cariListesiYukleniyor}
        onApply={(selectedIds) => {
          updateField("atananCariIdler", selectedIds);
        }}
      />
      {/* Onay Alınacak Vezne Seçim Modalı (Kendi veznesi pasif) */}
      <Modal
        show={showOnayVezneModal}
        onHide={() => setShowOnayVezneModal(false)}
        centered
      >
        <Modal.Header closeButton className="py-2">
          <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2">
            <IconUserCheck size={18} className="text-primary" /> Onay Alınacak Vezne Seçiniz
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-2">
          <Form.Control
            type="text"
            size="sm"
            autoFocus
            placeholder="Vezne kodu veya adı ile arayın..."
            value={onayVezneSearch}
            onChange={(e) => setOnayVezneSearch(e.target.value)}
            className="mb-2"
          />
          <div className="table-responsive" style={{ maxHeight: "300px", overflowY: "auto" }}>
            <Table size="sm" hover className="mb-0 align-middle">
              <thead className="table-light">
                <tr>
                  <th style={{ width: "90px" }}>Kod</th>
                  <th>Vezne Adı</th>
                  <th style={{ width: "110px" }} className="text-end">Durum</th>
                </tr>
              </thead>
              <tbody>
                {cashierList
                  .filter((c) => {
                    const q = onayVezneSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      String(c.kod || "").toLowerCase().includes(q) ||
                      String(c.name || "").toLowerCase().includes(q)
                    );
                  })
                  .map((c) => {
                    const isOwn = String(c.id) === String(selectedCashierValue);
                    const isSelected = Number(currentUser.onayAlinacakVezneId) === Number(c.id);
                    return (
                      <tr
                        key={c.id}
                        onClick={() => {
                          if (isOwn) return;
                          updateField("onayAlinacakVezneId", Number(c.id));
                          setOnayVezneInput(c.kod ? `${c.kod} - ${c.name}` : c.name);
                          setShowOnayVezneModal(false);
                        }}
                        style={{
                          cursor: isOwn ? "not-allowed" : "pointer",
                          opacity: isOwn ? 0.5 : 1,
                          backgroundColor: isOwn ? "#f1f5f9" : isSelected ? "#eff6ff" : undefined,
                        }}
                      >
                        <td className="font-monospace fw-bold text-primary">{c.kod || c.id}</td>
                        <td className="fw-medium">{c.name}</td>
                        <td className="text-end">
                          {isOwn ? (
                            <Badge bg="secondary">Kendi Veznesi</Badge>
                          ) : isSelected ? (
                            <Badge bg="primary">Seçili</Badge>
                          ) : (
                            <span className="text-muted small">Seç</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </Table>
          </div>
        </Modal.Body>
        <Modal.Footer className="py-2 d-flex justify-content-between">
          <Button
            variant="outline-danger"
            size="sm"
            onClick={() => {
              updateField("onayAlinacakVezneId", null);
              setOnayVezneInput("");
              setShowOnayVezneModal(false);
            }}
          >
            Onayı Kaldır
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setShowOnayVezneModal(false)}>
            Kapat
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Onay Alınacak İşlemler Seçim Modalı */}
      <Modal
        show={showOnayIslemlerModal}
        onHide={() => setShowOnayIslemlerModal(false)}
        centered
      >
        <Modal.Header closeButton className="py-2 bg-light border-bottom">
          <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2 text-primary">
            <IconBinoculars size={18} />
            <span>Onay Alınacak İşlemler</span>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-2.5 px-3">
          <div className="d-flex align-items-center gap-2 mb-2">
            <Form.Control
              type="text"
              size="sm"
              placeholder="İşlem ara (döviz, sarraf, perakende, cari...)"
              value={onayIslemSearch}
              onChange={(e) => setOnayIslemSearch(e.target.value)}
              autoFocus
            />
            <Button
              variant="outline-primary"
              size="sm"
              className="text-nowrap"
              onClick={() => updateField("onayAlinacakIslemler", ONAY_ISLEM_LISTESI.map((x) => x.kod))}
            >
              Tümü
            </Button>
            <Button
              variant="outline-secondary"
              size="sm"
              className="text-nowrap"
              onClick={() => updateField("onayAlinacakIslemler", [])}
            >
              Temizle
            </Button>
          </div>
          <div style={{ maxHeight: "340px", overflowY: "auto" }} className="border rounded">
            <Table hover size="sm" className="mb-0 align-middle" style={{ fontSize: "12.5px" }}>
              <thead className="table-light sticky-top">
                <tr>
                  <th style={{ width: "36px" }} className="text-center">#</th>
                  <th>İşlem Adı</th>
                  <th style={{ width: "110px" }}>Bölüm</th>
                </tr>
              </thead>
              <tbody>
                {ONAY_ISLEM_LISTESI.filter((item) => {
                  const q = onayIslemSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    item.ad.toLowerCase().includes(q) ||
                    item.grup.toLowerCase().includes(q) ||
                    item.kod.toLowerCase().includes(q)
                  );
                }).map((item) => {
                  const secili = (currentUser.onayAlinacakIslemler || []).includes(item.kod);
                  return (
                    <tr
                      key={item.kod}
                      onClick={() => toggleOnayIslem(item.kod)}
                      style={{ cursor: "pointer", backgroundColor: secili ? "#eff6ff" : undefined }}
                    >
                      <td className="text-center">
                        <Form.Check
                          type="checkbox"
                          checked={secili}
                          onChange={() => {}}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleOnayIslem(item.kod);
                          }}
                        />
                      </td>
                      <td className={secili ? "fw-bold text-primary" : "fw-medium text-dark"}>
                        {item.ad}
                      </td>
                      <td>
                        <Badge bg="light" text="dark" className="border fw-normal">
                          {item.grup}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
        </Modal.Body>
        <Modal.Footer className="py-2 d-flex justify-content-between">
          <span className="small text-secondary">
            Seçili: <strong>{(currentUser.onayAlinacakIslemler || []).length}</strong> işlem
          </span>
          <Button variant="primary" size="sm" className="px-3 fw-semibold" onClick={() => setShowOnayIslemlerModal(false)}>
            Tamam
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Sadece Döviz Fişi Görebilir Kaydetme Uyarısı */}
      <Modal
        show={showSadeceDovizWarnModal}
        onHide={() => setShowSadeceDovizWarnModal(false)}
        centered
        size="sm"
      >
        <Modal.Header closeButton className="bg-danger-subtle border-danger">
          <Modal.Title className="fs-6 fw-bold text-danger d-flex align-items-center gap-2">
            <IconAlertCircle size={18} /> Dikkat
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3 text-center small">
          <p className="mb-2 fw-semibold text-danger">
            "Sadece döviz fişi görebilir" seçeneği işaretli!
          </p>
          <p className="mb-0 text-dark">
            Bu şekilde kaydederseniz bu kullanıcı bir daha <strong>Kullanıcı Tanımları</strong> ve diğer menüleri göremeyecektir. Devam etmek istiyor musunuz?
          </p>
        </Modal.Body>
        <Modal.Footer className="py-2">
          <Button variant="secondary" size="sm" onClick={() => setShowSadeceDovizWarnModal(false)}>
            Vazgeç
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => {
              setShowSadeceDovizWarnModal(false);
              void handleSave(true);
            }}
          >
            Evet, Kaydet
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

export default UserDefinitionsPage;

