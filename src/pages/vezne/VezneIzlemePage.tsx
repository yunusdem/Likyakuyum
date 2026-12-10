import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  Table,
  Button,
  Modal,
  Form,
  Alert,
  Spinner,
  Badge,
  Row,
  Col,
  ButtonGroup,
  InputGroup,
} from "react-bootstrap";
import {
  IconCheck,
  IconSettings,
  IconRefresh,
  IconPrinter,
  IconChartLine,
  IconListDetails,
  IconCash,
  IconBuildingBank,
  IconX,
  IconClock,
  IconCalendar,
  IconAlertCircle,
  IconPlus,
  IconMinus,
  IconArrowsVertical,
  IconChevronDown,
  IconChevronUp,
  IconBinoculars,
} from "@tabler/icons-react";
import ERPToolbar from "../../components/common/ERPToolbar";
import {
  VezneIzlemeService,
  VezneIzlemeSettings,
  VezneIzlemeColumn,
  VezneIzlemeRow,
  VezneSonIslemItem,
} from "../../services/vezneIzlemeService";
import { useKullaniciYetkisi } from "../../hooks/useKullaniciYetkisi";
import { useAuth } from "../../context/AuthContext";
import { VezneBakiyeModal } from "./VezneBakiyeModal";
import { KurService, KurRowItem } from "../../services/kurService";
import { CompanyService, TodvzTanimDto } from "../../services/companyService";
import { vezneSync } from "../../services/vezneSyncService";
import RaporPage from "../rapor/RaporPage";

export const sortVezneRows = (rowsList?: VezneIzlemeRow[]): VezneIzlemeRow[] => {
  if (!rowsList || rowsList.length === 0) return [];
  return [...rowsList].sort((a, b) => (Number(a.paraId) || 0) - (Number(b.paraId) || 0));
};

export const VezneIzlemePage: React.FC = () => {
  const navigate = useNavigate();

  // Data state
  const [columns, setColumns] = useState<VezneIzlemeColumn[]>([]);
  const [rows, setRows] = useState<VezneIzlemeRow[]>([]);
  const [companyDefinitions, setCompanyDefinitions] = useState<TodvzTanimDto | null>(null);
  const [settings, setSettings] = useState<VezneIzlemeSettings>({
    tazelemeSuresi: 5,
    ekrandakiVezneSayisi: 6,
    toplamdaParaKodu: true,
    firmaDurumuRaporu: false,
  });

  // Row height density state (localStorage persisted)
  const [rowHeight, setRowHeight] = useState<number>(() => {
    try {
      const saved = localStorage.getItem("vezne_izleme_row_height");
      if (saved) {
        const val = Number(saved);
        if (val >= 20 && val <= 60) return val;
      }
    } catch {}
    return 26; // Default clean 26px
  });

  const handleRowHeightChange = (newVal: number) => {
    const clamped = Math.max(20, Math.min(60, newVal));
    setRowHeight(clamped);
    try {
      localStorage.setItem("vezne_izleme_row_height", String(clamped));
    } catch {}
  };

  // UI / Selection state (Read-only monitoring, clicking selects the kasa/vezne)
  const [selectedVezneId, setSelectedVezneId] = useState<number | null>(null);
  const [selectedParaId, setSelectedParaId] = useState<number | null>(null);
  const [expandedChunks, setExpandedChunks] = useState<Record<number, boolean>>({});
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [lastRefreshed, setLastRefreshed] = useState<Date>(new Date());
  const [notification, setNotification] = useState<{
    type: "success" | "danger" | "warning" | "info";
    message: string;
  } | null>(null);

  // Live date & time state for top-right header
  const [currentDateTime, setCurrentDateTime] = useState<string>(() => {
    const now = new Date();
    const dateStr = now.toLocaleDateString("tr-TR");
    const timeStr = now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    return `${dateStr}  ${timeStr}`;
  });

  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      const dateStr = now.toLocaleDateString("tr-TR");
      const timeStr = now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      setCurrentDateTime(`${dateStr}  ${timeStr}`);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Modals
  const { user } = useAuth();
  const yetki = useKullaniciYetkisi();
  const canViewSonIslemler = Boolean(
    user?.isSysAdmin ||
    yetki.yonetici ||
    yetki.vezneSonIslemler ||
    user?.hasVezneLastTransactionsPerm
  );

  // F5 Son İşlemler Modal
  const [showSonIslemlerModal, setShowSonIslemlerModal] = useState<boolean>(false);
  const [sonIslemler, setSonIslemler] = useState<VezneSonIslemItem[]>([]);
  const [isLoadingSonIslemler, setIsLoadingSonIslemler] = useState<boolean>(false);
  const [sonIslemlerError, setSonIslemlerError] = useState<string | null>(null);
  const [sonIslemlerFilterText, setSonIslemlerFilterText] = useState<string>("" );
  const [sonIslemlerVezneFilter, setSonIslemlerVezneFilter] = useState<string>("ALL");
  const [sonIslemlerYonFilter, setSonIslemlerYonFilter] = useState<string>("ALL");

  // Ürün Hareket Modalı (Giriş / Çıkış / Tarih / Ürün / Vezne filtreli)
  const [showUrunHareketModal, setShowUrunHareketModal] = useState<boolean>(false);
  const [urunHareketList, setUrunHareketList] = useState<VezneSonIslemItem[]>([]);
  const [isLoadingUrunHareket, setIsLoadingUrunHareket] = useState<boolean>(false);
  const [urunHareketError, setUrunHareketError] = useState<string | null>(null);
  const [uhParaId, setUhParaId] = useState<string>("ALL");
  const [uhParaInput, setUhParaInput] = useState<string>("");
  const [showUhParaModal, setShowUhParaModal] = useState<boolean>(false);
  const [uhParaSearch, setUhParaSearch] = useState<string>("");
  const [uhParaActiveIdx, setUhParaActiveIdx] = useState<number>(0);
  const uhParaInputRef = useRef<HTMLInputElement | null>(null);
  const uhParaSearchRef = useRef<HTMLInputElement | null>(null);
  const uhVezneRef = useRef<HTMLSelectElement | null>(null);
  const uhYonRef = useRef<HTMLSelectElement | null>(null);
  const uhStartDateRef = useRef<HTMLInputElement | null>(null);
  const uhEndDateRef = useRef<HTMLInputElement | null>(null);
  const uhSearchRef = useRef<HTMLInputElement | null>(null);
  const [uhVezneId, setUhVezneId] = useState<string>("ALL");
  const [uhYon, setUhYon] = useState<"ALL" | "GIRIS" | "CIKIS">("ALL");
  const [uhStartDate, setUhStartDate] = useState<string>("");
  const [uhEndDate, setUhEndDate] = useState<string>("");
  const [uhSearch, setUhSearch] = useState<string>("");

  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [editSettings, setEditSettings] = useState<VezneIzlemeSettings>({
    tazelemeSuresi: 5,
    ekrandakiVezneSayisi: 6,
    toplamdaParaKodu: true,
    firmaDurumuRaporu: false,
  });
  const [isSavingSettings, setIsSavingSettings] = useState<boolean>(false);

  // F4 Kur Modal
  const [showKurModal, setShowKurModal] = useState<boolean>(false);
  const [kurList, setKurList] = useState<KurRowItem[]>([]);
  const [isLoadingKur, setIsLoadingKur] = useState<boolean>(false);

  // F6 Detay Modal
  const [showDetayModal, setShowDetayModal] = useState<boolean>(false);

  // F8 Vezne Bakiye Modal
  const [showVezneBakiyeModal, setShowVezneBakiyeModal] = useState<boolean>(false);

  // F9 Firma Durumu Modal
  const [showFirmaDurumuModal, setShowFirmaDurumuModal] = useState<boolean>(false);

  // Shift+F9 Firma Durumu Kur Modal (2 parametre: Para Birimi [TL hariç] + Alış/Satış)
  const [showFirmaDurumuKurModal, setShowFirmaDurumuKurModal] = useState<boolean>(false);
  const [firmaDurumuKurParaKod, setFirmaDurumuKurParaKod] = useState<string>("USD");
  const [firmaDurumuKurParaInput, setFirmaDurumuKurParaInput] = useState<string>("USD");
  const [showFirmaDurumuKurParaModal, setShowFirmaDurumuKurParaModal] = useState<boolean>(false);
  const [firmaDurumuKurParaSearch, setFirmaDurumuKurParaSearch] = useState<string>("");
  const [firmaDurumuKurParaActiveIdx, setFirmaDurumuKurParaActiveIdx] = useState<number>(0);
  const firmaDurumuKurParaInputRef = useRef<HTMLInputElement | null>(null);
  const firmaDurumuKurParaSearchRef = useRef<HTMLInputElement | null>(null);
  const firmaDurumuKurTipiRef = useRef<HTMLDivElement | null>(null);
  const [firmaDurumuKurTipi, setFirmaDurumuKurTipi] = useState<"ALIS" | "SATIS">("ALIS");
  const [isLoadingFirmaDurumuKur, setIsLoadingFirmaDurumuKur] = useState<boolean>(false);

  // Check if any modal is currently open
  const isAnyModalOpen =
    showSettingsModal ||
    showKurModal ||
    showDetayModal ||
    showVezneBakiyeModal ||
    showFirmaDurumuModal ||
    showFirmaDurumuKurModal ||
    showSonIslemlerModal;

  // Load company definitions for decimal formatting and tazeleme suresi
  useEffect(() => {
    CompanyService.getDefinitions()
      .then((res) => {
        if (res) {
          setCompanyDefinitions(res);
          if (res.TAZELEME_SURESI !== undefined && res.TAZELEME_SURESI !== null && Number(res.TAZELEME_SURESI) > 0) {
            const sec = Number(res.TAZELEME_SURESI);
            setSettings((prev) => ({ ...prev, tazelemeSuresi: sec }));
            setEditSettings((prev) => ({ ...prev, tazelemeSuresi: sec }));
          }
        }
      })
      .catch((err) => console.error("Firma tanımları yüklenemedi:", err));
  }, []);

  // Decimal formatting according to Firma Tanımları basamak sayıları
  const getDecimalsForPara = useCallback(
    (paraKodu: string): number => {
      const code = (paraKodu || "").trim().toUpperCase();
      if (code === "TL" || code === "TRY") {
        return companyDefinitions?.TL_KURUS_SAYISI !== undefined && companyDefinitions?.TL_KURUS_SAYISI !== null
          ? Number(companyDefinitions.TL_KURUS_SAYISI)
          : 2;
      }
      if (
        code === "HAS" ||
        code === "GAU" ||
        code === "GR" ||
        code === "GLD" ||
        code === "KULCE" ||
        code.includes("ALTIN") ||
        code.includes("AYAR")
      ) {
        return companyDefinitions?.GRAM_ONDALIK_SAYISI !== undefined && companyDefinitions?.GRAM_ONDALIK_SAYISI !== null
          ? Number(companyDefinitions.GRAM_ONDALIK_SAYISI)
          : 2;
      }
      // Döviz Kuruş / Ondalık Basamak Sayısı
      return companyDefinitions?.DOVIZ_KURUS_SAYISI !== undefined && companyDefinitions?.DOVIZ_KURUS_SAYISI !== null
        ? Number(companyDefinitions.DOVIZ_KURUS_SAYISI)
        : 2;
    },
    [companyDefinitions]
  );

  const formatNumber = useCallback(
    (num: number, paraKodu?: string): string => {
      if (num === 0 || isNaN(num) || num === undefined || num === null) return "";
      const decimals = paraKodu ? getDecimalsForPara(paraKodu) : (num % 1 !== 0 ? 2 : 0);
      return new Intl.NumberFormat("tr-TR", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(num);
    },
    [getDecimalsForPara]
  );

  const isFetchingRef = useRef<boolean>(false);
  const pendingRefetchRef = useRef<boolean>(false);

  // Fetch izleme data from backend (in-flight korumalı; üst üste istek birikmesini engeller)
  const fetchData = useCallback(async (silent: boolean = false) => {
    if (isFetchingRef.current) {
      pendingRefetchRef.current = true;
      return;
    }
    isFetchingRef.current = true;
    if (!silent) setIsLoading(true);
    try {
      const data = await VezneIzlemeService.getIzlemeData(silent);
      if (data) {
        const sortedRows = sortVezneRows(data.rows);
        const defsSec =
          companyDefinitions?.TAZELEME_SURESI !== undefined &&
          companyDefinitions?.TAZELEME_SURESI !== null &&
          Number(companyDefinitions.TAZELEME_SURESI) > 0
            ? Number(companyDefinitions.TAZELEME_SURESI)
            : undefined;

        setSettings({
          ...data.settings,
          tazelemeSuresi: defsSec ?? data.settings.tazelemeSuresi,
        });
        setColumns(data.columns);
        setRows(sortedRows);
        setLastRefreshed(new Date());

        // Select first vezne and first row if not already selected
        if (data.columns && data.columns.length > 0) {
          setSelectedVezneId((prev) => (prev !== null && data.columns.some((c) => c.vezneId === prev) ? prev : data.columns[0].vezneId));
        }
        if (sortedRows && sortedRows.length > 0) {
          setSelectedParaId((prev) => (prev !== null && sortedRows.some((r) => r.paraId === prev) ? prev : sortedRows[0].paraId));
        }
      }
    } catch (err: any) {
      if (!silent) {
        console.error("Vezne izleme verisi yükleme hatası:", err);
        setNotification({
          type: "danger",
          message: err?.message || "Vezne izleme verileri yüklenemedi.",
        });
      }
    } finally {
      isFetchingRef.current = false;
      if (!silent) setIsLoading(false);
      if (pendingRefetchRef.current) {
        pendingRefetchRef.current = false;
        void fetchData(true);
      }
    }
  }, [companyDefinitions]);

  // Initial load
  useEffect(() => {
    fetchData(false);
  }, [fetchData]);

  // 1. Instant Real-time Sync (SSE + BroadcastChannel + Window Custom Events + Focus/Visibility)
  useEffect(() => {
    const isEditingModalOpen = showSettingsModal || showVezneBakiyeModal;
    // Real-time notification from any transaction (Sarraf, Döviz, Perakende, Transfer vb.)
    const unsubscribe = vezneSync.subscribe(() => {
      if (!isEditingModalOpen) {
        fetchData(true);
      }
      if (showSonIslemlerModal && canViewSonIslemler) {
        const vId = sonIslemlerVezneFilter !== "ALL" ? Number(sonIslemlerVezneFilter) : undefined;
        VezneIzlemeService.getSonIslemler(100, vId)
          .then((list) => setSonIslemler(list))
          .catch(() => {});
      }
    });

    // Instant refresh when user switches back to this tab / window
    const handleFocus = () => {
      if (!isEditingModalOpen) {
        fetchData(true);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible" && !isEditingModalOpen) {
        fetchData(true);
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      unsubscribe();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [showSettingsModal, showVezneBakiyeModal, showSonIslemlerModal, canViewSonIslemler, sonIslemlerVezneFilter, fetchData]);

  // 2. Active Fallback Polling (Max 2s interval for external changes from other clients/terminals)
  useEffect(() => {
    const configuredSec =
      companyDefinitions?.TAZELEME_SURESI !== undefined &&
      companyDefinitions?.TAZELEME_SURESI !== null &&
      Number(companyDefinitions.TAZELEME_SURESI) > 0
        ? Number(companyDefinitions.TAZELEME_SURESI)
        : (settings.tazelemeSuresi > 0 ? settings.tazelemeSuresi : 5);

    // Anlık güncellemeler SSE + BroadcastChannel ile geldiği için yedek yoklama en az 5 sn olmalı
    const pollSec = Math.max(configuredSec, 5);

    const interval = setInterval(() => {
      if (!isAnyModalOpen && document.visibilityState === "visible" && !isFetchingRef.current) {
        fetchData(true);
      }
    }, pollSec * 1000);

    return () => clearInterval(interval);
  }, [companyDefinitions?.TAZELEME_SURESI, settings.tazelemeSuresi, isAnyModalOpen, fetchData]);

  // Handle Save Settings (SODVZ_VEZNE_IZLEME_TANIMI_KAYDET)
  const handleSaveSettings = async () => {
    setIsSavingSettings(true);
    try {
      const saved = await VezneIzlemeService.saveSettings(editSettings);
      setSettings(saved);
      setShowSettingsModal(false);
      setNotification({
        type: "success",
        message: "Vezne izleme tanımı başarıyla kaydedildi.",
      });
      fetchData(false);
    } catch (err: any) {
      setNotification({
        type: "danger",
        message: err?.message || "Ayar kaydedilemedi.",
      });
    } finally {
      setIsSavingSettings(false);
    }
  };

  // F4) Open Kur Modal
  const handleOpenKur = useCallback(async () => {
    setShowKurModal(true);
    setIsLoadingKur(true);
    try {
      const res = await KurService.getKurTablosu({ tur: 0 });
      if (res && res.satirlar) {
        setKurList(res.satirlar);
      }
    } catch (e) {
      console.error("Kur yükleme hatası:", e);
    } finally {
      setIsLoadingKur(false);
    }
  }, []);

  // F5) Son İşlemler
  const fetchSonIslemler = useCallback(async (vId?: number) => {
    setIsLoadingSonIslemler(true);
    setSonIslemlerError(null);
    try {
      const data = await VezneIzlemeService.getSonIslemler(100, vId);
      setSonIslemler(data || []);
    } catch (err: any) {
      console.error("Son işlemler getirme hatası:", err);
      setSonIslemler([]);
      setSonIslemlerError(err?.message || "Son işlemler yüklenemedi.");
    } finally {
      setIsLoadingSonIslemler(false);
    }
  }, []);

  const handleOpenSonIslemler = useCallback(() => {
    if (!canViewSonIslemler) return;
    setShowSonIslemlerModal(true);
    setSonIslemlerFilterText("");
    setSonIslemlerYonFilter("ALL");
    setSonIslemlerVezneFilter("ALL");
    fetchSonIslemler(undefined);
  }, [canViewSonIslemler, fetchSonIslemler]);

  // Ürün Hareketleri getir
  const fetchUrunHareketleri = useCallback(
    async (override?: {
      paraId?: string;
      vezneId?: string;
      yon?: "ALL" | "GIRIS" | "CIKIS";
      startDate?: string;
      endDate?: string;
      search?: string;
    }) => {
      const pId = override?.paraId ?? uhParaId;
      const vId = override?.vezneId ?? uhVezneId;
      const y = override?.yon ?? uhYon;
      const sDate = override?.startDate ?? uhStartDate;
      const eDate = override?.endDate ?? uhEndDate;
      const q = override?.search ?? uhSearch;

      setIsLoadingUrunHareket(true);
      setUrunHareketError(null);
      try {
        const list = await VezneIzlemeService.getUrunHareketleri({
          paraId: pId !== "ALL" ? Number(pId) : undefined,
          vezneId: vId !== "ALL" ? Number(vId) : undefined,
          yon: y === "GIRIS" || y === "CIKIS" ? y : undefined,
          startDate: sDate || undefined,
          endDate: eDate || undefined,
          search: q || undefined,
          limit: 500,
        });
        setUrunHareketList(list || []);
      } catch (err: any) {
        setUrunHareketList([]);
        setUrunHareketError(err?.message || "Ürün hareketleri yüklenemedi.");
      } finally {
        setIsLoadingUrunHareket(false);
      }
    },
    [uhParaId, uhVezneId, uhYon, uhStartDate, uhEndDate, uhSearch]
  );

  const handleOpenUrunHareket = useCallback(() => {
    const today = new Date();
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const weekAgo = new Date(today);
    weekAgo.setDate(today.getDate() - 7);
    const startStr = fmt(weekAgo);
    const endStr = fmt(today);

    setUhParaId("ALL");
    setUhParaInput("");
    setUhVezneId("ALL");
    setUhYon("ALL");
    setUhStartDate(startStr);
    setUhEndDate(endStr);
    setUhSearch("");
    setShowUrunHareketModal(true);

    void fetchUrunHareketleri({
      paraId: "ALL",
      vezneId: "ALL",
      yon: "ALL",
      startDate: startStr,
      endDate: endStr,
      search: "",
    });
    setTimeout(() => {
      uhParaInputRef.current?.focus();
    }, 80);
  }, [fetchUrunHareketleri]);

  const handleUhFilterArrowNav = useCallback(
    (
      e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
      currentIdx: number
    ): boolean => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return false;
      const el = e.currentTarget;
      if (el instanceof HTMLInputElement && el.type === "text") {
        const val = el.value || "";
        const start = el.selectionStart ?? 0;
        const end = el.selectionEnd ?? 0;
        const allSelected = start === 0 && end === val.length;
        if (e.key === "ArrowLeft" && !(allSelected || (start === 0 && end === 0))) {
          return false;
        }
        if (e.key === "ArrowRight" && !(allSelected || (start === val.length && end === val.length))) {
          return false;
        }
      }
      const filterRefs = [
        uhParaInputRef,
        uhVezneRef,
        uhYonRef,
        uhStartDateRef,
        uhEndDateRef,
        uhSearchRef,
      ];
      const targetIdx = e.key === "ArrowRight" ? currentIdx + 1 : currentIdx - 1;
      if (targetIdx >= 0 && targetIdx < filterRefs.length) {
        e.preventDefault();
        const target = filterRefs[targetIdx].current;
        if (target) {
          target.focus();
          if (target instanceof HTMLInputElement && target.type === "text") {
            target.select();
          }
        }
        return true;
      }
      return false;
    },
    []
  );

  // F6) Open Detay Modal
  const handleOpenDetay = useCallback(() => {
    setShowDetayModal(true);
  }, []);

  // F8) Open Vezne Bakiye Modal
  const handleOpenVezneBakiye = useCallback(() => {
    setShowVezneBakiyeModal(true);
  }, []);

  // F9) Open Firma Durumu Modal
  const handleOpenFirmaDurumu = useCallback(() => {
    setShowFirmaDurumuModal(true);
  }, []);

  // Shift+F9) Open Firma Durumu Kur Modal
  const handleOpenFirmaDurumuKur = useCallback(async () => {
    setShowFirmaDurumuKurModal(true);
    setIsLoadingFirmaDurumuKur(true);
    try {
      const res = await KurService.getKurTablosu({ tur: 0 });
      if (res && res.satirlar) {
        setKurList(res.satirlar);
      }
    } catch (e) {
      console.error("Firma durumu kur yükleme hatası:", e);
    } finally {
      setIsLoadingFirmaDurumuKur(false);
    }
  }, []);

  // Shift+F9 Firma Durumu Kur hesaplaması (seçilen para birimi & Alış/Satış kuruna göre)
  const firmaDurumuKurHesap = useMemo(() => {
    const isTl = (kod?: string) => {
      const u = String(kod || "").trim().toUpperCase();
      return u === "TL" || u === "TRY" || u === "TRL";
    };

    const kurMap = new Map<string, KurRowItem>();
    for (const k of kurList) {
      const u = String(k.kod || "").trim().toUpperCase();
      if (u) kurMap.set(u, k);
    }

    const getTlRate = (kod: string): number => {
      if (isTl(kod)) return 1;
      const k = kurMap.get(kod.toUpperCase());
      if (!k) return 0;
      if (firmaDurumuKurTipi === "ALIS") {
        return Number(k.efektifAlis || k.dovizAlis || 0);
      }
      return Number(k.efektifSatis || k.dovizSatis || 0);
    };

    // Seçilebilecek hedef para birimleri: TL hariç kur tablosundaki / vezne satırlarındaki geçerli kurlu paralar
    const paraSecenekleriMap = new Map<string, { kod: string; ad: string }>();
    for (const r of rows) {
      const u = String(r.paraKodu || "").trim().toUpperCase();
      if (u && !isTl(u) && getTlRate(u) > 0 && !paraSecenekleriMap.has(u)) {
        paraSecenekleriMap.set(u, { kod: u, ad: r.paraAdi || u });
      }
    }
    for (const k of kurList) {
      const u = String(k.kod || "").trim().toUpperCase();
      if (u && !isTl(u) && getTlRate(u) > 0 && !paraSecenekleriMap.has(u)) {
        paraSecenekleriMap.set(u, { kod: u, ad: k.ad || u });
      }
    }
    const paraSecenekleri = Array.from(paraSecenekleriMap.values());

    const rawHedef = firmaDurumuKurParaKod.trim().toUpperCase();
    const hedefKod =
      rawHedef && !isTl(rawHedef)
        ? rawHedef
        : (paraSecenekleri.find((p) => p.kod === "USD")?.kod || paraSecenekleri[0]?.kod || "USD");
    const hedefTlKuru = getTlRate(hedefKod);

    // Gümüş kodlarını ön-tespit et (URUN_TIPI === 2 veya kod/ad eşleşmesi; bağlı para kodu gümüş olanlar da dahil)
    const isDirectGumus = (kod?: string, ad?: string, ut?: number | null): boolean => {
      if (ut != null && Number(ut) === 2) return true;
      const uKod = String(kod || "").trim().toLocaleUpperCase("tr");
      const uAd = String(ad || "").trim().toLocaleUpperCase("tr");
      const metin = `${uKod} ${uAd}`;
      return (
        uKod === "XAG" ||
        uKod === "AG" ||
        uKod === "GMS" ||
        uKod === "GUMUS" ||
        uKod === "GÜMÜŞ" ||
        uKod === "HGM" ||
        uKod === "HGMS" ||
        uKod === "HASGUMUS" ||
        /G[ÜU]M[ÜU][ŞS]|SILVER/.test(metin)
      );
    };

    const gumusKodlar = new Set<string>();
    for (const k of kurList) {
      const u = String(k.kod || "").trim().toLocaleUpperCase("tr");
      if (u && isDirectGumus(k.kod, k.ad, k.urunTipi)) gumusKodlar.add(u);
    }
    for (const r of rows) {
      const u = String(r.paraKodu || "").trim().toLocaleUpperCase("tr");
      const k = kurMap.get(String(r.paraKodu || "").trim().toUpperCase());
      const ut = r.urunTipi ?? k?.urunTipi ?? null;
      if (u && isDirectGumus(r.paraKodu, r.paraAdi, ut)) gumusKodlar.add(u);
    }

    const getGrup = (r: VezneIzlemeRow): { sira: number; ad: "Döviz" | "Kuyum" | "Gümüş" } => {
      const kod = String(r.paraKodu || "").trim();
      const k = kurMap.get(kod.toUpperCase());
      const ut = r.urunTipi ?? k?.urunTipi ?? 0;
      const hasOrani = Number(r.hasOrani ?? k?.hasOrani ?? 0) || 0;
      const bagli = String(r.bagliParaKodu || k?.bagliParaKodu || "").trim().toLocaleUpperCase("tr");
      const uKod = kod.toLocaleUpperCase("tr");
      const uAd = String(r.paraAdi || "").trim().toLocaleUpperCase("tr");
      const metin = `${uKod} ${uAd}`;

      if (isDirectGumus(kod, r.paraAdi, ut) || (bagli && gumusKodlar.has(bagli))) {
        return { sira: 2, ad: "Gümüş" };
      }
      const isKuyum =
        Number(ut) === 1 ||
        Number(ut) === 3 ||
        hasOrani > 0 ||
        uKod === "HAS" ||
        uKod === "XAU" ||
        /ALTIN|AYAR|[ÇC]EYREK|YARIM|Z[İI]YNET|CUMHUR|RE[ŞS]AT|B[İI]LEZ[İI]K|GREMSE|HAM[İI]T/.test(metin);
      if (isKuyum) {
        return { sira: 1, ad: "Kuyum" };
      }
      return { sira: 0, ad: "Döviz" };
    };

    const satirlar = rows
      .filter((r) => Math.abs(Number(r.toplam) || 0) > 0.000001)
      .map((r, idx) => {
        const kod = String(r.paraKodu || "").trim().toUpperCase();
        const miktar = Number(r.toplam) || 0;
        const tlKuru = getTlRate(kod);
        const tlKarsilik = tlKuru > 0 ? miktar * tlKuru : 0;

        let hedefKarsilik = 0;
        if (kod === hedefKod) {
          hedefKarsilik = miktar;
        } else if (tlKuru > 0 && hedefTlKuru > 0) {
          hedefKarsilik = tlKarsilik / hedefTlKuru;
        }

        const grup = getGrup(r);

        return {
          paraId: r.paraId,
          paraKodu: r.paraKodu,
          paraAdi: r.paraAdi,
          miktar,
          tlKuru,
          tlKarsilik,
          hedefKarsilik,
          grupAd: grup.ad,
          grupSira: grup.sira,
          _idx: idx,
        };
      })
      .sort((a, b) => a.grupSira - b.grupSira || a._idx - b._idx);

    const grupSirasi: Array<"Döviz" | "Kuyum" | "Gümüş"> = ["Döviz", "Kuyum", "Gümüş"];
    const gruplar = satirlar.length > 0
      ? grupSirasi.map((grupAd) => {
          const grupSatirlar = satirlar.filter((s) => s.grupAd === grupAd);
          return {
            ad: grupAd,
            satirlar: grupSatirlar,
            toplamTl: grupSatirlar.reduce((acc, s) => acc + s.tlKarsilik, 0),
            toplamHedef: grupSatirlar.reduce((acc, s) => acc + s.hedefKarsilik, 0),
          };
        })
      : [];

    const genelToplamTl = satirlar.reduce((acc, s) => acc + s.tlKarsilik, 0);
    const genelToplamHedef = satirlar.reduce((acc, s) => acc + s.hedefKarsilik, 0);
    return {
      paraSecenekleri,
      hedefKod,
      hedefTlKuru,
      satirlar,
      gruplar,
      genelToplamTl,
      genelToplamHedef,
    };
  }, [rows, kurList, firmaDurumuKurParaKod, firmaDurumuKurTipi]);

  const filteredFirmaDurumuKurParalar = useMemo(() => {
    const q = firmaDurumuKurParaSearch.trim().toLocaleLowerCase("tr-TR");
    if (!q) return firmaDurumuKurHesap.paraSecenekleri;
    const byPrefix = firmaDurumuKurHesap.paraSecenekleri.filter((p) =>
      p.kod.toLocaleLowerCase("tr-TR").startsWith(q)
    );
    if (byPrefix.length > 0) return byPrefix;
    return firmaDurumuKurHesap.paraSecenekleri.filter(
      (p) =>
        p.kod.toLocaleLowerCase("tr-TR").includes(q) ||
        p.ad.toLocaleLowerCase("tr-TR").includes(q)
    );
  }, [firmaDurumuKurHesap.paraSecenekleri, firmaDurumuKurParaSearch]);

  useEffect(() => {
    setFirmaDurumuKurParaActiveIdx(0);
  }, [firmaDurumuKurParaSearch, showFirmaDurumuKurParaModal]);

  // Helper to scroll active row & chunk into view
  const scrollActiveIntoView = useCallback((targetChunkIdx: number, targetParaId: number) => {
    setTimeout(() => {
      const rowEl = document.getElementById(`vezne-row-${targetChunkIdx}-${targetParaId}`);
      if (rowEl) {
        rowEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
      } else {
        const chunkEl = document.getElementById(`vezne-chunk-container-${targetChunkIdx}`);
        if (chunkEl) {
          chunkEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
      }
    }, 20);
  }, []);

  // 6'lı bloklara bölme (Her tabloda en fazla 6 vezne sütunu, 6'dan fazlası alt alta yeni tabloda gösterilir)
  const CHUNK_SIZE = 6;
  const vezneChunks = useMemo(() => {
    if (!columns || columns.length === 0) return [];
    const chunks: VezneIzlemeColumn[][] = [];
    for (let i = 0; i < columns.length; i += CHUNK_SIZE) {
      chunks.push(columns.slice(i, i + CHUNK_SIZE));
    }
    return chunks;
  }, [columns]);

  // Active selected vezne object
  const activeCol = useMemo(() => {
    if (selectedVezneId !== null) {
      const found = columns.find((c) => c.vezneId === selectedVezneId);
      if (found) return found;
    }
    return columns[0] || {
      vezneId: 0,
      kod: "01",
      ad: "Ana kasa",
      isAnaKasa: true,
    };
  }, [columns, selectedVezneId]);

  const activeVezneBakiyeler = useMemo(() => {
    return rows
      .filter((r) => (r.bakiyeler[activeCol.vezneId] || 0) !== 0)
      .map((r) => ({
        paraId: r.paraId,
        kod: r.paraKodu,
        ad: r.paraAdi,
        paraKodu: r.paraKodu,
        paraAdi: r.paraAdi,
        miktar: r.bakiyeler[activeCol.vezneId] || 0,
      }));
  }, [rows, activeCol.vezneId]);

  // Selected row for Detay modal
  const selectedRow = useMemo(() => {
    if (selectedParaId !== null) {
      const found = rows.find((r) => r.paraId === selectedParaId);
      if (found) return found;
    }
    return rows[0] || null;
  }, [rows, selectedParaId]);

  // Filtered Son İşlemler
  const filteredSonIslemler = useMemo(() => {
    return sonIslemler.filter((it) => {
      if (sonIslemlerYonFilter !== "ALL" && it.yon !== sonIslemlerYonFilter) {
        return false;
      }
      if (sonIslemlerFilterText.trim()) {
        const q = sonIslemlerFilterText.toLocaleLowerCase("tr-TR");
        const matchBelge = it.belgeNo.toLocaleLowerCase("tr-TR").includes(q);
        const matchUnvan = it.unvan.toLocaleLowerCase("tr-TR").includes(q);
        const matchPara = it.paraKod.toLocaleLowerCase("tr-TR").includes(q);
        const matchAciklama = it.aciklama.toLocaleLowerCase("tr-TR").includes(q);
        const matchTur = it.belgeTipiAdi.toLocaleLowerCase("tr-TR").includes(q);
        if (!matchBelge && !matchUnvan && !matchPara && !matchAciklama && !matchTur) {
          return false;
        }
      }
      return true;
    });
  }, [sonIslemler, sonIslemlerYonFilter, sonIslemlerFilterText]);

  // Global Keyboard listener for F-keys and Arrow navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isAnyModalOpen) return;

      if (e.key === "Enter" || e.key === "F2") {
        e.preventDefault();
        fetchData(false);
      } else if (e.key === "F4") {
        e.preventDefault();
        handleOpenKur();
      } else if (e.key === "F5") {
        e.preventDefault();
        if (canViewSonIslemler) {
          handleOpenSonIslemler();
        }
      } else if (e.key === "F6") {
        e.preventDefault();
        handleOpenDetay();
      } else if (e.key === "F8") {
        e.preventDefault();
        handleOpenVezneBakiye();
      } else if (e.key === "F9") {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) {
          handleOpenFirmaDurumuKur();
        } else {
          handleOpenFirmaDurumu();
        }
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (columns.length > 0) {
          const currIdx = columns.findIndex((c) => c.vezneId === selectedVezneId);
          if (currIdx >= 0 && currIdx < columns.length - 1) {
            const nextCol = columns[currIdx + 1];
            setSelectedVezneId(nextCol.vezneId);
            const targetChunkIdx = Math.floor((currIdx + 1) / CHUNK_SIZE);
            if (selectedParaId !== null) {
              scrollActiveIntoView(targetChunkIdx, selectedParaId);
            }
          } else if (currIdx === -1) {
            setSelectedVezneId(columns[0].vezneId);
            if (selectedParaId !== null) {
              scrollActiveIntoView(0, selectedParaId);
            }
          }
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (columns.length > 0) {
          const currIdx = columns.findIndex((c) => c.vezneId === selectedVezneId);
          if (currIdx > 0) {
            const prevCol = columns[currIdx - 1];
            setSelectedVezneId(prevCol.vezneId);
            const targetChunkIdx = Math.floor((currIdx - 1) / CHUNK_SIZE);
            if (selectedParaId !== null) {
              scrollActiveIntoView(targetChunkIdx, selectedParaId);
            }
          }
        }
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (rows.length > 0) {
          const currRowIdx = rows.findIndex((r) => r.paraId === selectedParaId);
          const currColIdx = columns.findIndex((c) => c.vezneId === selectedVezneId);
          const activeChunkIdx = currColIdx >= 0 ? Math.floor(currColIdx / CHUNK_SIZE) : 0;

          if (currRowIdx >= 0 && currRowIdx < rows.length - 1) {
            const nextRowIdx = currRowIdx + 1;
            const nextId = rows[nextRowIdx].paraId;
            const defaultLimit = vezneChunks.length === 1 ? 16 : vezneChunks.length === 2 ? 9 : 5;
            if (nextRowIdx >= defaultLimit) {
              setExpandedChunks((prev) => (prev[activeChunkIdx] ? prev : { ...prev, [activeChunkIdx]: true }));
            }
            setSelectedParaId(nextId);
            scrollActiveIntoView(activeChunkIdx, nextId);
          } else if (currRowIdx === rows.length - 1) {
            // Tablonun en son satırındayken aşağı basıldığında bir alt tabloya (chunk) geç
            if (activeChunkIdx < vezneChunks.length - 1) {
              const nextChunkIdx = activeChunkIdx + 1;
              const nextChunk = vezneChunks[nextChunkIdx];
              if (nextChunk && nextChunk.length > 0) {
                const targetVezne = nextChunk[0];
                const firstRowId = rows[0].paraId;
                setSelectedVezneId(targetVezne.vezneId);
                setSelectedParaId(firstRowId);
                scrollActiveIntoView(nextChunkIdx, firstRowId);
              }
            }
          } else if (currRowIdx === -1) {
            const firstId = rows[0].paraId;
            setSelectedParaId(firstId);
            scrollActiveIntoView(activeChunkIdx, firstId);
          }
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (rows.length > 0) {
          const currRowIdx = rows.findIndex((r) => r.paraId === selectedParaId);
          const currColIdx = columns.findIndex((c) => c.vezneId === selectedVezneId);
          const activeChunkIdx = currColIdx >= 0 ? Math.floor(currColIdx / CHUNK_SIZE) : 0;

          if (currRowIdx > 0) {
            const prevId = rows[currRowIdx - 1].paraId;
            setSelectedParaId(prevId);
            scrollActiveIntoView(activeChunkIdx, prevId);
          } else if (currRowIdx === 0) {
            // Tablonun ilk satırındayken yukarı basıldığında bir üst tabloya (chunk) geç
            if (activeChunkIdx > 0) {
              const prevChunkIdx = activeChunkIdx - 1;
              const prevChunk = vezneChunks[prevChunkIdx];
              if (prevChunk && prevChunk.length > 0) {
                const targetVezne = prevChunk[0];
                const lastRowId = rows[rows.length - 1].paraId;
                setSelectedVezneId(targetVezne.vezneId);
                setSelectedParaId(lastRowId);
                scrollActiveIntoView(prevChunkIdx, lastRowId);
              }
            }
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isAnyModalOpen,
    fetchData,
    columns,
    rows,
    selectedVezneId,
    selectedParaId,
    vezneChunks,
    scrollActiveIntoView,
    handleOpenKur,
    handleOpenSonIslemler,
    handleOpenDetay,
    canViewSonIslemler,
    handleOpenVezneBakiye,
    handleOpenFirmaDurumu,
    handleOpenFirmaDurumuKur,
  ]);

  // Format Toplam column: shows sum of only the vezneler in that table chunk (not grand total)
  const renderToplam = (row: VezneIzlemeRow, chunkCols?: VezneIzlemeColumn[]): string => {
    const total = chunkCols
      ? chunkCols.reduce((sum, col) => sum + (Number(row.bakiyeler[col.vezneId]) || 0), 0)
      : row.toplam;
    if (total === 0 || isNaN(total)) {
      return row.paraKodu;
    }
    const formattedVal = formatNumber(total, row.paraKodu);
    return `${formattedVal} ${row.paraKodu}`;
  };

  return (
    <div className="w-100 pb-3 d-flex flex-column h-100" style={{ minHeight: "calc(100vh - 56px)" }}>
      {/* Top ERP Toolbar */}
      <ERPToolbar
        disableShortcuts={true}
        onRefresh={() => fetchData(false)}
        onPrint={() => window.print()}
        pageTitle="Ö- Vezne İzleme"
        hideDelete
        hideSearch
        hideNavigation
        centerContent={
          activeCol ? (
            <div className="d-flex align-items-center gap-1.5 font-monospace text-nowrap">
              <span className="small text-muted">Aktif Kasa:</span>
              <span className="badge bg-primary px-2.5 py-1 fw-bold fs-7 shadow-2xs">
                [{activeCol.kod}] {activeCol.ad}
              </span>
            </div>
          ) : undefined
        }
        rightContent={
          <div className="d-flex align-items-center gap-2">
            <span
              className="badge bg-success-subtle text-success border border-success-subtle d-inline-flex align-items-center gap-1.5 py-1 px-2"
              style={{ fontSize: "11.5px", fontWeight: 600, letterSpacing: "0.2px" }}
              title="Anlık Canlı Akış Aktif: Sayfa yenilemeye gerek kalmadan tüm vezne hareketleri anında güncellenir."
            >
              <span
                className="d-inline-block rounded-circle bg-success"
                style={{ width: "7px", height: "7px", boxShadow: "0 0 6px #10b981" }}
              />
              Canlı
            </span>
            <div
              className="d-flex align-items-center gap-2 px-2.5 py-1 rounded border shadow-2xs font-monospace text-nowrap"
              style={{
                backgroundColor: "#f8fafc",
                fontSize: "12.5px",
                color: "#1e293b",
                fontWeight: 600,
              }}
            >
              <IconClock size={15} className="text-primary" />
              <span>{currentDateTime}</span>
            </div>
          </div>
        }
      />

      {/* Sayfa Ortası Popup Bildirimler (ERP Toast) */}
      {notification && (
        <div className="erp-toast-container">
          <Alert
            variant={notification.type}
            dismissible
            onClose={() => setNotification(null)}
            className="erp-toast-item d-flex align-items-center mb-0 shadow py-2 px-3 border-0"
          >
            {notification.type === "success" ? (
              <IconCheck size={18} className="me-2 text-success flex-shrink-0" />
            ) : (
              <IconAlertCircle size={18} className="me-2 text-danger flex-shrink-0" />
            )}
            <span style={{ fontSize: "13px" }}>{notification.message}</span>
          </Alert>
        </div>
      )}

      {/* Main Monitoring Content - 8'li Tablolar Alt Alta (Sağa kaydırmasız) */}
      <div className="flex-grow-1 bg-white border mt-1 mb-2 rounded shadow-2xs overflow-hidden d-flex flex-column">
        {isLoading ? (
          <div className="d-flex flex-column align-items-center justify-content-center flex-grow-1 py-5">
            <Spinner animation="border" variant="primary" />
            <span className="text-muted small mt-2">Vezne bakiyeleri yükleniyor...</span>
          </div>
        ) : (
          <div className="flex-grow-1 p-2" style={{ overflowY: "auto", overflowX: "hidden" }}>
            {vezneChunks.map((chunk, chunkIdx) => {
              const fillerCount = Math.max(0, 6 - chunk.length);
              const fillerArray = Array.from({ length: fillerCount }, (_, i) => i);
              const isMultiChunk = vezneChunks.length > 1;
              const defaultRowLimit = vezneChunks.length === 1 ? 16 : vezneChunks.length === 2 ? 9 : 5;
              const isChunkExpanded = Boolean(expandedChunks[chunkIdx]);
              const hasMoreRows = rows.length > defaultRowLimit;
              const visibleRows = isChunkExpanded || !hasMoreRows ? rows : rows.slice(0, defaultRowLimit);

              return (
                <div key={`vezne-chunk-${chunkIdx}`} id={`vezne-chunk-container-${chunkIdx}`} className="mb-3">
                  {/* Tablo Başlığı: Vezneler, Satır Genişletme/Daraltma ve Son Yenilenme Saati */}
                  <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 bg-light px-2.5 py-1.5 border rounded-top border-bottom-0">
                    <div className="d-flex align-items-center gap-2">
                      <span className="small fw-bold text-primary">
                        📊 Vezneler {isMultiChunk ? `(${chunkIdx * 6 + 1} - ${chunkIdx * 6 + chunk.length})` : ""}
                      </span>
                      <span className="badge bg-secondary-subtle text-secondary" style={{ fontSize: "11px" }}>
                        Toplam {columns.length} Vezne
                      </span>
                    </div>

                    <div className="d-flex align-items-center gap-3">
                      {/* Satır Genişlet / Daralt Kontrolleri */}
                      <div className="d-flex align-items-center gap-1.5 bg-white px-2 py-0.5 border rounded shadow-2xs">
                        <IconArrowsVertical size={13} className="text-secondary" />
                        <span className="small text-muted" style={{ fontSize: "11px" }}>Satır:</span>
                        <button
                          type="button"
                          className="btn btn-outline-secondary btn-xs py-0 px-1 border-0"
                          onClick={() => handleRowHeightChange(rowHeight - 2)}
                          title="Satırları Daralt (-2px)"
                          disabled={rowHeight <= 20}
                          style={{ lineHeight: "1" }}
                        >
                          <IconMinus size={12} />
                        </button>
                        <span className="fw-bold font-monospace text-dark px-1" style={{ fontSize: "11px" }}>
                          {rowHeight}px
                        </span>
                        <button
                          type="button"
                          className="btn btn-outline-secondary btn-xs py-0 px-1 border-0"
                          onClick={() => handleRowHeightChange(rowHeight + 2)}
                          title="Satırları Genişlet (+2px)"
                          disabled={rowHeight >= 60}
                          style={{ lineHeight: "1" }}
                        >
                          <IconPlus size={12} />
                        </button>
                        <div className="vr mx-1" style={{ height: "14px" }} />
                        <ButtonGroup size="sm" className="btn-group-xs">
                          <button
                            type="button"
                            className={`btn py-0 px-1.5 ${rowHeight === 22 ? "btn-primary text-white" : "btn-light text-secondary border"}`}
                            style={{ fontSize: "10px", lineHeight: "1.4" }}
                            onClick={() => handleRowHeightChange(22)}
                          >
                            Kompakt
                          </button>
                          <button
                            type="button"
                            className={`btn py-0 px-1.5 ${rowHeight === 26 ? "btn-primary text-white" : "btn-light text-secondary border"}`}
                            style={{ fontSize: "10px", lineHeight: "1.4" }}
                            onClick={() => handleRowHeightChange(26)}
                          >
                            Normal
                          </button>
                          <button
                            type="button"
                            className={`btn py-0 px-1.5 ${rowHeight === 34 ? "btn-primary text-white" : "btn-light text-secondary border"}`}
                            style={{ fontSize: "10px", lineHeight: "1.4" }}
                            onClick={() => handleRowHeightChange(34)}
                          >
                            Geniş
                          </button>
                        </ButtonGroup>
                      </div>

                      {/* Son Yenilenme */}
                      <div className="d-flex align-items-center gap-1.5 text-muted small font-monospace" style={{ fontSize: "12px" }}>
                        <IconRefresh size={13} className="text-primary" />
                        <span>Son Yenilenme:</span>
                        <strong className="text-dark bg-white px-2 py-0.5 border rounded shadow-2xs">
                          {lastRefreshed.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className={`table-responsive border ${hasMoreRows ? "border-bottom-0" : "rounded-bottom"}`}>
                    <Table
                      bordered
                      hover
                      size="sm"
                      className="mb-0 text-nowrap align-middle"
                      style={{
                        fontSize: "12px",
                        tableLayout: "fixed",
                        width: "100%",
                      }}
                    >
                      {/* Header (Maksimum 6 Vezne Kolonu + Kod + Toplam) */}
                      <thead
                        style={{
                          background: "linear-gradient(180deg, #dbe8f6 0%, #c8dcf0 100%)",
                          boxShadow: "0 1px 2px rgba(0,0,0,0.06)",
                          color: "#1e3a8a",
                          userSelect: "none",
                        }}
                      >
                        <tr>
                          {/* Para Kodu Sütun Başlığı */}
                          <th
                            style={{
                              width: "75px",
                              backgroundColor: "transparent",
                              borderRight: "1px solid #b8cee6",
                              padding: "4px 8px",
                              textAlign: "center",
                              fontSize: "0.85rem",
                              fontWeight: 700,
                            }}
                          >
                            SMB
                          </th>

                          {/* 6 Vezne Kolon Başlıkları */}
                          {chunk.map((col) => {
                            const isSelected = selectedVezneId !== null && Number(col.vezneId) === Number(selectedVezneId);

                            return (
                              <th
                                key={col.vezneId}
                                onClick={() => setSelectedVezneId(Number(col.vezneId))}
                                style={{
                                  backgroundColor: isSelected ? "#38bdf8" : "transparent",
                                  boxShadow: isSelected
                                    ? "inset 0 0 0 9999px #38bdf8"
                                    : undefined,
                                  color: isSelected ? "#082f49" : "#1e3a8a",
                                  borderLeft: isSelected ? "2px solid #0284c7" : "1px solid #b8cee6",
                                  borderRight: isSelected ? "2px solid #0284c7" : "1px solid #b8cee6",
                                  borderTop: isSelected ? "2px solid #0284c7" : "1px solid #b8cee6",
                                  borderBottom: isSelected ? "2px solid #0284c7" : "1px solid #b8cee6",
                                  padding: "4px 8px",
                                  textAlign: "center",
                                  fontSize: "0.85rem",
                                  fontWeight: 700,
                                  cursor: "pointer",
                                  transition: "all 0.15s ease",
                                }}
                                title={`${col.kod} - ${col.ad} (Seçmek için tıklayın)`}
                              >
                                <div className="d-flex align-items-center justify-content-center gap-1 text-truncate">
                                  <span>{col.isAnaKasa ? (col.ad || "Ana Kasa") : (col.kod || col.ad)}</span>
                                  {isSelected && (
                                    <span
                                      className="badge bg-primary text-white px-1 py-0 rounded"
                                      style={{ fontSize: "9px" }}
                                    >
                                      ✓
                                    </span>
                                  )}
                                </div>
                              </th>
                            );
                          })}

                          {/* Eksik Kolonları Dolduran Boş Hücreler (Toplam 6'ya tamamlama) */}
                          {fillerArray.map((fi) => (
                            <th
                              key={`filler-head-${fi}`}
                              style={{
                                backgroundColor: "transparent",
                                borderRight: "1px solid #b8cee6",
                                padding: "4px 8px",
                              }}
                            ></th>
                          ))}

                          {/* Toplam Sütun Başlığı */}
                          <th
                            style={{
                              width: "165px",
                              backgroundColor: "transparent",
                              borderLeft: "1px solid #b8cee6",
                              color: "#1e3a8a",
                              padding: "4px 8px",
                              textAlign: "center",
                              fontSize: "0.85rem",
                              fontWeight: 700,
                            }}
                          >
                            Toplam
                          </th>
                        </tr>
                      </thead>

                      {/* Body (Read-only values, Click selects Kasa) */}
                      <tbody>
                        {visibleRows.map((row, rIdx) => {
                          const isRowActive = row.paraId === selectedParaId;
                          const baseRowBg = rIdx % 2 === 0 ? "#ffffff" : "#f8fafc";
                          const isLastRow = rIdx === rows.length - 1;

                          return (
                            <tr
                              key={`${chunkIdx}-${row.paraId}`}
                              id={`vezne-row-${chunkIdx}-${row.paraId}`}
                              onClick={() => {
                                setSelectedParaId(row.paraId);
                                if (!chunk.some((c) => c.vezneId === selectedVezneId)) {
                                  setSelectedVezneId(chunk[0].vezneId);
                                }
                              }}
                              style={{
                                backgroundColor: baseRowBg,
                              }}
                            >
                              {/* Para Kodu */}
                              <td
                                style={{
                                  backgroundColor: isRowActive
                                    ? "#bae6fd"
                                    : rIdx % 2 === 0
                                    ? "#f1f5f9"
                                    : "#e2e8f0",
                                  boxShadow: isRowActive
                                    ? "inset 0 0 0 9999px #bae6fd"
                                    : undefined,
                                  fontSize: "0.88rem",
                                  fontWeight: 700,
                                  textAlign: "center",
                                  color: isRowActive ? "#0c4a6e" : "#1e293b",
                                  padding: "0 6px",
                                  height: `${rowHeight}px`,
                                  lineHeight: `${rowHeight}px`,
                                  borderRight: "1px solid #cbd5e1",
                                  cursor: "pointer",
                                  userSelect: "none",
                                }}
                              >
                                {row.paraKodu}
                              </td>

                              {/* 6 Vezne Değerleri (Belirgin & Okunaklı Rakamlar) */}
                              {chunk.map((col) => {
                                const miktar = row.bakiyeler[col.vezneId];
                                const isColSelected = selectedVezneId !== null && Number(col.vezneId) === Number(selectedVezneId);
                                const isIntersect = isColSelected && isRowActive;
                                const formattedVal = formatNumber(miktar, row.paraKodu);

                                const cellBg = isIntersect ? "#7dd3fc" : isColSelected ? "#bae6fd" : baseRowBg;

                                return (
                                  <td
                                    key={`${row.paraId}-${col.vezneId}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedVezneId(Number(col.vezneId));
                                      setSelectedParaId(row.paraId);
                                    }}
                                    className="font-monospace text-end p-0"
                                    style={{
                                      backgroundColor: cellBg,
                                      boxShadow: `inset 0 0 0 9999px ${cellBg}`,
                                      borderLeft: isColSelected ? "2px solid #0284c7" : "1px solid #cbd5e1",
                                      borderRight: isColSelected ? "2px solid #0284c7" : "1px solid #cbd5e1",
                                      borderTop: isColSelected ? "1px solid #7dd3fc" : "1px solid #cbd5e1",
                                      borderBottom: isColSelected
                                        ? isLastRow
                                          ? "2px solid #0284c7"
                                          : "1px solid #7dd3fc"
                                        : "1px solid #cbd5e1",
                                      cursor: "pointer",
                                      userSelect: "none",
                                      transition: "background-color 0.15s ease",
                                    }}
                                    title={`Vezne: ${col.kod} (${col.ad}) | ${row.paraKodu}: ${formattedVal || "0"}`}
                                  >
                                    <div
                                      className="px-2 text-truncate text-end font-monospace"
                                      style={{
                                        height: `${rowHeight}px`,
                                        lineHeight: `${rowHeight}px`,
                                        fontSize: "0.90rem",
                                        fontWeight: isColSelected ? 700 : miktar && miktar !== 0 ? 600 : 400,
                                        letterSpacing: "-0.01em",
                                        color: isColSelected ? "#0c4a6e" : miktar && miktar !== 0 ? "#0f172a" : "#94a3b8",
                                      }}
                                    >
                                      {formattedVal}
                                    </div>
                                  </td>
                                );
                              })}

                              {/* Boş Tamamlama Hücreleri */}
                              {fillerArray.map((fi) => (
                                <td
                                  key={`filler-cell-${row.paraId}-${fi}`}
                                  style={{
                                    borderColor: "#cbd5e1",
                                    backgroundColor: baseRowBg,
                                    boxShadow: `inset 0 0 0 9999px ${baseRowBg}`,
                                    height: `${rowHeight}px`,
                                    padding: "0 8px",
                                  }}
                                ></td>
                              ))}

                              {/* Toplam Hücresi (Bold ve Belirgin) */}
                              <td
                                className="font-monospace text-end px-2"
                                style={{
                                  backgroundColor: isRowActive ? "#bae6fd" : rIdx % 2 === 0 ? "#f8fafc" : "#f1f5f9",
                                  boxShadow: isRowActive ? "inset 0 0 0 9999px #bae6fd" : undefined,
                                  borderColor: "#cbd5e1",
                                  height: `${rowHeight}px`,
                                  lineHeight: `${rowHeight}px`,
                                  fontSize: "0.92rem",
                                  fontWeight: 800,
                                  letterSpacing: "-0.01em",
                                  color: isRowActive ? "#0c4a6e" : "#0f172a",
                                }}
                              >
                                {renderToplam(row, chunk)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </Table>
                  </div>
                  {hasMoreRows && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedChunks((prev) => ({
                          ...prev,
                          [chunkIdx]: !prev[chunkIdx],
                        }))
                      }
                      className="w-100 btn btn-light border rounded-0 rounded-bottom py-1.5 d-flex align-items-center justify-content-center gap-1.5 text-primary fw-semibold shadow-2xs"
                      style={{
                        fontSize: "12px",
                        backgroundColor: "#eef6ff",
                        borderColor: "#cbd5e1",
                        position: !isMultiChunk ? "sticky" : undefined,
                        bottom: !isMultiChunk ? 0 : undefined,
                        zIndex: !isMultiChunk ? 3 : undefined,
                      }}
                      title={
                        isChunkExpanded
                          ? `İlk ${defaultRowLimit} satıra daralt`
                          : `Tüm satırları göster (${rows.length} satır)`
                      }
                    >
                      {isChunkExpanded ? (
                        <>
                          <IconChevronUp size={16} />
                          <span>Daralt</span>
                        </>
                      ) : (
                        <>
                          <IconChevronDown size={16} />
                          <span>Devamını Gör (+{rows.length - defaultRowLimit} satır)</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Bottom Action Bar with Green Checkmark Buttons (Matches screenshot exactly) */}
        <div
          className="d-flex align-items-center justify-content-between flex-wrap gap-2 px-3 py-1.5"
          style={{
            userSelect: "none",
            backgroundColor: "#ebebeb",
            borderTop: "1px solid #c8c8c8",
          }}
        >
          <div className="d-flex align-items-center flex-wrap gap-2">
            {/* ENTER)Yeni değerler */}
            <button
              type="button"
              onClick={() => fetchData(false)}
              className="btn btn-sm d-inline-flex align-items-center"
              style={{
                backgroundColor: "#f4f4f4",
                border: "1px solid #a8a8a8",
                borderRadius: "2px",
                padding: "2px 12px",
                height: "28px",
                fontSize: "12px",
                fontWeight: 500,
                color: "#000000",
                boxShadow: "0 1px 1px rgba(0,0,0,0.05)",
              }}
              title="Verileri Yenile (Enter / F2)"
            >
              <span style={{ color: "#16a34a", fontWeight: "bold", fontSize: "13px", marginRight: "7px" }}>✔</span>
              <span>ENTER)Yeni değerler</span>
            </button>

            {/* F4) Kur */}
            <button
              type="button"
              onClick={handleOpenKur}
              className="btn btn-sm d-inline-flex align-items-center"
              style={{
                backgroundColor: "#f4f4f4",
                border: "1px solid #a8a8a8",
                borderRadius: "2px",
                padding: "2px 12px",
                height: "28px",
                fontSize: "12px",
                fontWeight: 500,
                color: "#000000",
                boxShadow: "0 1px 1px rgba(0,0,0,0.05)",
              }}
              title="Anlık Kurları Görüntüle (F4)"
            >
              <span style={{ color: "#16a34a", fontWeight: "bold", fontSize: "13px", marginRight: "7px" }}>✔</span>
              <span>F4) Kur</span>
            </button>

            {/* F5) Son işlemler - Yetkili kullanıcılarda görünür */}
            {canViewSonIslemler && (
              <button
                type="button"
                onClick={handleOpenSonIslemler}
                className="btn btn-sm d-inline-flex align-items-center"
                style={{
                  backgroundColor: "#f4f4f4",
                  border: "1px solid #a8a8a8",
                  borderRadius: "2px",
                  padding: "2px 12px",
                  height: "28px",
                  fontSize: "12px",
                  fontWeight: 500,
                  color: "#000000",
                  boxShadow: "0 1px 1px rgba(0,0,0,0.05)",
                }}
                title="Son 100 İşlemi Görüntüle (F5)"
              >
                <span style={{ color: "#16a34a", fontWeight: "bold", fontSize: "13px", marginRight: "7px" }}>✔</span>
                <span>F5) Son işlemler</span>
              </button>
            )}

            {/* F6) Detay */}
            <button
              type="button"
              onClick={handleOpenDetay}
              className="btn btn-sm d-inline-flex align-items-center"
              style={{
                backgroundColor: "#f4f4f4",
                border: "1px solid #a8a8a8",
                borderRadius: "2px",
                padding: "2px 12px",
                height: "28px",
                fontSize: "12px",
                fontWeight: 500,
                color: "#000000",
                boxShadow: "0 1px 1px rgba(0,0,0,0.05)",
              }}
              title="Seçili Para / Vezne Detayını Görüntüle (F6)"
            >
              <span style={{ color: "#16a34a", fontWeight: "bold", fontSize: "13px", marginRight: "7px" }}>✔</span>
              <span>F6) Detay</span>
            </button>

            {/* F8) Vezne bakiye */}
            <button
              type="button"
              onClick={handleOpenVezneBakiye}
              className="btn btn-sm d-inline-flex align-items-center"
              style={{
                backgroundColor: "#f4f4f4",
                border: "1px solid #a8a8a8",
                borderRadius: "2px",
                padding: "2px 12px",
                height: "28px",
                fontSize: "12px",
                fontWeight: 500,
                color: "#000000",
                boxShadow: "0 1px 1px rgba(0,0,0,0.05)",
              }}
              title="Seçili Veznenin Bakiye Döküm Penceresini Aç (F8)"
            >
              <span style={{ color: "#16a34a", fontWeight: "bold", fontSize: "13px", marginRight: "7px" }}>✔</span>
              <span>F8) Vezne bakiye</span>
            </button>

            {/* F9) Firma durumu */}
            <button
              type="button"
              onClick={handleOpenFirmaDurumu}
              className="btn btn-sm d-inline-flex align-items-center"
              style={{
                backgroundColor: "#f4f4f4",
                border: "1px solid #a8a8a8",
                borderRadius: "2px",
                padding: "2px 12px",
                height: "28px",
                fontSize: "12px",
                fontWeight: 500,
                color: "#000000",
                boxShadow: "0 1px 1px rgba(0,0,0,0.05)",
              }}
              title="Firma Son Durum Raporunu Aç (F9)"
            >
              <span style={{ color: "#16a34a", fontWeight: "bold", fontSize: "13px", marginRight: "7px" }}>✔</span>
              <span>F9) Firma durumu</span>
            </button>

            {/* Shift+F9) Firma durumu kur */}
            <button
              type="button"
              onClick={handleOpenFirmaDurumuKur}
              className="btn btn-sm d-inline-flex align-items-center"
              style={{
                backgroundColor: "#f4f4f4",
                border: "1px solid #a8a8a8",
                borderRadius: "2px",
                padding: "2px 12px",
                height: "28px",
                fontSize: "12px",
                fontWeight: 500,
                color: "#000000",
                boxShadow: "0 1px 1px rgba(0,0,0,0.05)",
              }}
              title="Seçilen Para Birimi ve Alış/Satış Kuruna Göre Karşılık Hesapla (Shift+F9)"
            >
              <span style={{ color: "#16a34a", fontWeight: "bold", fontSize: "13px", marginRight: "7px" }}>✔</span>
              <span>Shift+F9) Firma durumu kur</span>
            </button>

            {/* Ürün Hareket */}
            <button
              type="button"
              onClick={handleOpenUrunHareket}
              className="btn btn-sm d-inline-flex align-items-center"
              style={{
                backgroundColor: "#eef6ff",
                border: "1px solid #3b82f6",
                borderRadius: "2px",
                padding: "2px 12px",
                height: "28px",
                fontSize: "12px",
                fontWeight: 600,
                color: "#1d4ed8",
                boxShadow: "0 1px 1px rgba(0,0,0,0.05)",
              }}
              title="Ürün / Para Birimi Giriş-Çıkış Hareketlerini Filtreli Görüntüle"
            >
              <span style={{ color: "#2563eb", fontWeight: "bold", fontSize: "13px", marginRight: "7px" }}>⇄</span>
              <span>Ürün Hareket</span>
            </button>
          </div>
        </div>
      </div>

      {/* ─── MODAL 1: Vezne İzleme Tanımı ─── */}
      <Modal
        show={showSettingsModal}
        onHide={() => setShowSettingsModal(false)}
        centered
        backdrop="static"
      >
        <Modal.Header closeButton className="bg-light py-2 px-3">
          <Modal.Title className="fs-6 fw-bold text-primary d-flex align-items-center gap-2">
            <IconSettings size={18} />
            Vezne İzleme Tanımı
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3">
          <Form>
            {/* Tazeleme Süresi */}
            <Form.Group as={Row} className="mb-3 align-items-center">
              <Form.Label column sm={5} className="small fw-semibold text-secondary">
                Tazeleme Süresi (Sn):
              </Form.Label>
              <Col sm={7}>
                <Form.Control
                  type="number"
                  size="sm"
                  min={1}
                  max={300}
                  value={editSettings.tazelemeSuresi}
                  onChange={(e) =>
                    setEditSettings((prev) => ({
                      ...prev,
                      tazelemeSuresi: Math.max(1, Number(e.target.value) || 5),
                    }))
                  }
                  className="font-monospace"
                />
                <Form.Text className="text-muted" style={{ fontSize: "11px" }}>
                  Ekranın otomatik yenilenme periyodu (saniye).
                </Form.Text>
              </Col>
            </Form.Group>

            {/* Ekrandaki Vezne Sayısı */}
            <Form.Group as={Row} className="mb-3 align-items-center">
              <Form.Label column sm={5} className="small fw-semibold text-secondary">
                Ekrandaki Vezne Sayısı:
              </Form.Label>
              <Col sm={7}>
                <Form.Control
                  type="number"
                  size="sm"
                  min={1}
                  max={20}
                  value={editSettings.ekrandakiVezneSayisi}
                  onChange={(e) =>
                    setEditSettings((prev) => ({
                      ...prev,
                      ekrandakiVezneSayisi: Math.max(1, Number(e.target.value) || 8),
                    }))
                  }
                  className="font-monospace"
                />
                <Form.Text className="text-muted" style={{ fontSize: "11px" }}>
                  Aynı anda ekranda gösterilecek vezne sütunu sayısı.
                </Form.Text>
              </Col>
            </Form.Group>

            {/* Checkboxes */}
            <div className="p-2.5 bg-light rounded border mb-2">
              <Form.Check
                type="checkbox"
                id="modal_toplamda_para_kodu"
                label="Toplamlarda Para Kodunu Göster"
                checked={editSettings.toplamdaParaKodu}
                onChange={(e) =>
                  setEditSettings((prev) => ({
                    ...prev,
                    toplamdaParaKodu: e.target.checked,
                  }))
                }
                className="small fw-medium mb-2"
              />
              <Form.Check
                type="checkbox"
                id="modal_firma_durumu_raporu"
                label="Firma Durumu Raporu Aktif"
                checked={editSettings.firmaDurumuRaporu}
                onChange={(e) =>
                  setEditSettings((prev) => ({
                    ...prev,
                    firmaDurumuRaporu: e.target.checked,
                  }))
                }
                className="small fw-medium"
              />
            </div>
          </Form>
        </Modal.Body>
        <Modal.Footer className="bg-light py-2 px-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowSettingsModal(false)}
            disabled={isSavingSettings}
          >
            İptal
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleSaveSettings}
            disabled={isSavingSettings}
            className="d-flex align-items-center gap-1.5"
          >
            {isSavingSettings ? (
              <>
                <Spinner size="sm" animation="border" />
                <span>Kaydediliyor...</span>
              </>
            ) : (
              <>
                <IconCheck size={16} />
                <span>Kaydet (F1)</span>
              </>
            )}
          </Button>
        </Modal.Footer>
      </Modal>

      {/* ─── MODAL 2: F4 Kur Tablosu Modalı ─── */}
      <Modal
        show={showKurModal}
        onHide={() => setShowKurModal(false)}
        size="lg"
        centered
      >
        <Modal.Header closeButton className="bg-light py-2 px-3">
          <Modal.Title className="fs-6 fw-bold text-primary d-flex align-items-center gap-2">
            <IconChartLine size={18} />
            F4) Anlık Kurlar
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-0">
          {isLoadingKur ? (
            <div className="d-flex justify-content-center py-4">
              <Spinner animation="border" size="sm" />
            </div>
          ) : (
            <div className="table-responsive" style={{ maxHeight: "400px" }}>
              <Table bordered hover size="sm" className="mb-0 text-nowrap" style={{ fontSize: "12px" }}>
                <thead style={{ backgroundColor: "#bfdbfe", color: "#1e3a8a", position: "sticky", top: 0 }}>
                  <tr>
                    <th>Kod</th>
                    <th>Para Adı</th>
                    <th className="text-end">Döviz Alış</th>
                    <th className="text-end">Döviz Satış</th>
                    <th className="text-end">Efektif Alış</th>
                    <th className="text-end">Efektif Satış</th>
                  </tr>
                </thead>
                <tbody>
                  {kurList.map((k) => (
                    <tr key={k.paraId}>
                      <td className="fw-bold">{k.kod}</td>
                      <td>{k.ad}</td>
                      <td className="text-end font-monospace">{k.dovizAlis ?? "-"}</td>
                      <td className="text-end font-monospace">{k.dovizSatis ?? "-"}</td>
                      <td className="text-end font-monospace">{k.efektifAlis ?? "-"}</td>
                      <td className="text-end font-monospace">{k.efektifSatis ?? "-"}</td>
                    </tr>
                  ))}
                  {kurList.length === 0 && (
                    <tr>
                      <td colSpan={6} className="text-center text-muted py-3">
                        Tanımlı kur kaydı bulunamadı.
                      </td>
                    </tr>
                  )}
                </tbody>
              </Table>
            </div>
          )}
        </Modal.Body>
        <Modal.Footer className="bg-light py-1.5 px-3">
          <Button variant="secondary" size="sm" onClick={() => setShowKurModal(false)}>
            Kapat (ESC)
          </Button>
        </Modal.Footer>
      </Modal>

      {/* ─── MODAL 3: F6 Detay Modalı ─── */}
      <Modal
        show={showDetayModal}
        onHide={() => setShowDetayModal(false)}
        centered
      >
        <Modal.Header closeButton className="bg-light py-2 px-3">
          <Modal.Title className="fs-6 fw-bold text-primary d-flex align-items-center gap-2">
            <IconListDetails size={18} />
            F6) Detay Dağılımı ({selectedRow ? `${selectedRow.paraKodu} - ${selectedRow.paraAdi}` : ""})
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3">
          {selectedRow ? (
            <div className="table-responsive">
              <Table bordered hover size="sm" className="mb-0" style={{ fontSize: "12.5px" }}>
                <thead style={{ backgroundColor: "#bfdbfe", color: "#1e3a8a" }}>
                  <tr>
                    <th>Vezne Kodu</th>
                    <th>Vezne Adı</th>
                    <th className="text-end">Bakiye ({selectedRow.paraKodu})</th>
                  </tr>
                </thead>
                <tbody>
                  {columns.map((col) => {
                    const bakiye = selectedRow.bakiyeler[col.vezneId] || 0;
                    const isSelectedCol = col.vezneId === selectedVezneId;

                    return (
                      <tr
                        key={col.vezneId}
                        style={{
                          backgroundColor: isSelectedCol ? "#bae6fd" : bakiye > 0 ? "#f0fdf4" : undefined,
                          fontWeight: isSelectedCol ? 700 : undefined,
                        }}
                      >
                        <td className="fw-semibold">
                          {col.kod} {isSelectedCol && <span className="badge bg-primary ms-1">Seçili</span>}
                        </td>
                        <td>{col.ad}</td>
                        <td className="text-end font-monospace fw-bold text-primary">
                          {formatNumber(bakiye, selectedRow.paraKodu) || "0"}
                        </td>
                      </tr>
                    );
                  })}
                  <tr style={{ backgroundColor: "#dbeafe" }}>
                    <td colSpan={2} className="fw-bold text-end">
                      Genel Toplam:
                    </td>
                    <td className="text-end font-monospace fw-bold text-primary">
                      {formatNumber(selectedRow.toplam, selectedRow.paraKodu) || "0"} {selectedRow.paraKodu}
                    </td>
                  </tr>
                </tbody>
              </Table>
            </div>
          ) : (
            <div className="text-center text-muted py-3">Seçili para kaydı yok.</div>
          )}
        </Modal.Body>
        <Modal.Footer className="bg-light py-1.5 px-3">
          <Button variant="secondary" size="sm" onClick={() => setShowDetayModal(false)}>
            Kapat (ESC)
          </Button>
        </Modal.Footer>
      </Modal>

      {/* ─── MODAL 4: F8 Vezne Bakiye Modalı ─── */}
      <VezneBakiyeModal
        show={showVezneBakiyeModal}
        onClose={() => setShowVezneBakiyeModal(false)}
        vezneAd={activeCol.ad}
        vezneKod={activeCol.kod}
        bakiyeler={activeVezneBakiyeler}
      />

      {/* ─── MODAL 5: F9 Firma Son Durum Raporu Modalı ─── */}
      <Modal
        show={showFirmaDurumuModal}
        onHide={() => setShowFirmaDurumuModal(false)}
        size="xl"
        fullscreen="xl-down"
        centered
        dialogClassName="modal-95w"
      >
        <Modal.Header closeButton className="bg-light py-2 px-3">
          <Modal.Title className="fs-6 fw-bold text-primary d-flex align-items-center gap-2">
            <IconBuildingBank size={18} />
            <span>F9) Firma Son Durum Raporu</span>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-2" style={{ maxHeight: "calc(90vh - 110px)", overflowY: "auto" }}>
          {showFirmaDurumuModal && (
            <RaporPage
              yol="firma-son-durum"
              isModal
              onClose={() => setShowFirmaDurumuModal(false)}
            />
          )}
        </Modal.Body>
        <Modal.Footer className="bg-light py-1.5 px-3 d-flex justify-content-between">
          <Button
            variant="outline-primary"
            size="sm"
            onClick={() => {
              navigate("/raporlar/firma-son-durum");
              setShowFirmaDurumuModal(false);
            }}
          >
            Tam Sayfada Aç ↗
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setShowFirmaDurumuModal(false)}>
            Kapat (ESC)
          </Button>
        </Modal.Footer>
      </Modal>

      {/* ─── MODAL 6: F5 Son İşlemler Modalı (Son 100 İşlem) ─── */}
      <Modal
        show={showSonIslemlerModal}
        onHide={() => setShowSonIslemlerModal(false)}
        size="xl"
        centered
        dialogClassName="modal-90w"
      >
        <Modal.Header closeButton className="bg-light py-2 px-3">
          <Modal.Title className="fs-6 fw-bold text-primary d-flex align-items-center gap-2">
            <IconClock size={18} />
            <span>F5) Son İşlemler (Son 100 İşlem)</span>
            <Badge bg="primary" pill className="ms-2" style={{ fontSize: "11px" }}>
              {filteredSonIslemler.length} Kayıt
            </Badge>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3">
          {/* Süzgeç Araç Çubuğu */}
          <div className="d-flex flex-wrap gap-2 align-items-center mb-3 bg-light p-2 rounded border">
            <div className="flex-grow-1" style={{ minWidth: "220px" }}>
              <Form.Control
                type="text"
                size="sm"
                placeholder="Fiş No, Cari Ünvanı, Açıklama veya Para Kodu ara..."
                value={sonIslemlerFilterText}
                onChange={(e) => setSonIslemlerFilterText(e.target.value)}
              />
            </div>
            <div style={{ minWidth: "160px" }}>
              <Form.Select
                size="sm"
                value={sonIslemlerVezneFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setSonIslemlerVezneFilter(val);
                  fetchSonIslemler(val === "ALL" ? undefined : Number(val));
                }}
              >
                <option value="ALL">Tüm Vezneler</option>
                {columns.map((c) => (
                  <option key={c.vezneId} value={c.vezneId}>
                    {c.kod} - {c.ad}
                  </option>
                ))}
              </Form.Select>
            </div>
            <div style={{ minWidth: "130px" }}>
              <Form.Select
                size="sm"
                value={sonIslemlerYonFilter}
                onChange={(e) => setSonIslemlerYonFilter(e.target.value)}
              >
                <option value="ALL">Tüm Hareketler</option>
                <option value="GIRIS">Yalnız Giriş / Alış</option>
                <option value="CIKIS">Yalnız Çıkış / Satış</option>
              </Form.Select>
            </div>
            <Button
              variant="outline-primary"
              size="sm"
              className="d-flex align-items-center gap-1"
              disabled={isLoadingSonIslemler}
              onClick={() =>
                fetchSonIslemler(
                  sonIslemlerVezneFilter === "ALL" ? undefined : Number(sonIslemlerVezneFilter)
                )
              }
            >
              {isLoadingSonIslemler ? <Spinner animation="border" size="sm" /> : <IconRefresh size={14} />}
              <span>Yenile</span>
            </Button>
          </div>

          {sonIslemlerError && (
            <Alert variant="danger" className="py-2 px-3 mb-2 small d-flex align-items-center gap-2">
              <IconAlertCircle size={16} />
              <span>{sonIslemlerError}</span>
            </Alert>
          )}

          {/* Liste Tablosu */}
          {isLoadingSonIslemler ? (
            <div className="d-flex justify-content-center align-items-center py-5">
              <Spinner animation="border" variant="primary" />
              <span className="ms-2 text-muted fw-semibold">Son 100 işlem yükleniyor...</span>
            </div>
          ) : (
            <div className="table-responsive" style={{ maxHeight: "60vh", overflowY: "auto" }}>
              <Table bordered hover size="sm" className="mb-0 text-nowrap" style={{ fontSize: "12px" }}>
                <thead className="table-light sticky-top" style={{ zIndex: 1 }}>
                  <tr>
                    <th style={{ width: "40px" }} className="text-center">#</th>
                    <th style={{ width: "125px" }}>Tarih & Saat</th>
                    <th style={{ width: "110px" }}>Belge / Fiş No</th>
                    <th style={{ width: "135px" }}>İşlem Türü</th>
                    <th>Cari / Müşteri Ünvanı</th>
                    <th style={{ width: "120px" }}>Vezne</th>
                    <th style={{ width: "80px" }}>Para / Emtia</th>
                    <th style={{ width: "100px" }} className="text-end">Miktar</th>
                    <th style={{ width: "95px" }} className="text-end">Kur / Milyem</th>
                    <th style={{ width: "115px" }} className="text-end">Tutar</th>
                    <th>Açıklama</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSonIslemler.map((item, idx) => {
                    const isGiris = item.yon === "GIRIS";
                    return (
                      <tr key={item.id || idx}>
                        <td className="text-center text-muted small">{idx + 1}</td>
                        <td className="font-monospace">
                          {item.tarih ? item.tarih.split("-").reverse().join(".") : ""}{" "}
                          <span className="text-muted small">{item.saat}</span>
                        </td>
                        <td className="fw-semibold font-monospace">{item.belgeNo || "-"}</td>
                        <td>
                          <Badge
                            bg={
                              item.belgeTipi === 5
                                ? "warning"
                                : item.belgeTipi === 0
                                ? "info"
                                : item.belgeTipi === 6
                                ? "secondary"
                                : item.belgeTipi === 1
                                ? "primary"
                                : "light"
                            }
                            className="text-dark fw-semibold"
                            style={{
                              backgroundColor:
                                item.belgeTipi === 5
                                  ? "#fef3c7"
                                  : item.belgeTipi === 0
                                  ? "#e0f2fe"
                                  : item.belgeTipi === 6
                                  ? "#f3e8ff"
                                  : item.belgeTipi === 1
                                  ? "#cffafe"
                                  : "#f3f4f6",
                              color:
                                item.belgeTipi === 5
                                  ? "#92400e"
                                  : item.belgeTipi === 0
                                  ? "#0369a1"
                                  : item.belgeTipi === 6
                                  ? "#6b21a8"
                                  : item.belgeTipi === 1
                                  ? "#0e7490"
                                  : "#374151",
                              border: "1px solid rgba(0,0,0,0.08)",
                              padding: "2px 6px",
                            }}
                          >
                            {item.belgeTipiAdi}
                          </Badge>
                        </td>
                        <td className="text-truncate" style={{ maxWidth: "200px" }} title={item.unvan}>
                          {item.unvan || "-"}
                        </td>
                        <td>
                          <span className="small text-muted">{item.vezneKod}</span> {item.vezneAd}
                        </td>
                        <td className="fw-bold">{item.paraKod}</td>
                        <td
                          className={`text-end font-monospace fw-bold ${
                            isGiris ? "text-success" : "text-danger"
                          }`}
                        >
                          {isGiris ? "+" : "-"}
                          {formatNumber(item.miktar, item.paraKod)}
                        </td>
                        <td className="text-end font-monospace text-muted">
                          {item.kur > 0 ? item.kur.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : "-"}
                        </td>
                        <td className="text-end font-monospace fw-semibold">
                          {item.tutar > 0
                            ? item.tutar.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " TL"
                            : "-"}
                        </td>
                        <td className="text-muted small text-truncate" style={{ maxWidth: "180px" }} title={item.aciklama}>
                          {item.aciklama || "-"}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredSonIslemler.length === 0 && (
                    <tr>
                      <td colSpan={11} className="text-center text-muted py-4">
                        Kayıt bulunamadı.
                      </td>
                    </tr>
                  )}
                </tbody>
              </Table>
            </div>
          )}
        </Modal.Body>
        <Modal.Footer className="bg-light py-2 px-3 d-flex justify-content-between">
          <div className="small text-muted">
            Gösterilen işlem: <strong>{filteredSonIslemler.length}</strong> / <strong>{sonIslemler.length}</strong>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setShowSonIslemlerModal(false)}>
            Kapat (ESC)
          </Button>
        </Modal.Footer>
      </Modal>

      {/* ─── MODAL 7: Shift+F9 Firma Durumu Kur (Para Birimi & Alış/Satış Karşılığı) ─── */}
      <Modal
        show={showFirmaDurumuKurModal}
        onHide={() => setShowFirmaDurumuKurModal(false)}
        onEntered={() => {
          firmaDurumuKurParaInputRef.current?.focus();
          firmaDurumuKurParaInputRef.current?.select();
        }}
        size="xl"
        centered
      >
        <Modal.Header closeButton className="bg-light py-2 px-3">
          <Modal.Title className="fs-6 fw-bold text-primary d-flex align-items-center gap-2">
            <IconChartLine size={18} />
            <span>Shift+F9) Firma Durumu Kur</span>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3">
          {/* 2 Parametre: Para Birimi (dar input + Enter / Dürbün) ve Alış / Satış */}
          <div className="d-flex flex-wrap align-items-end gap-3 mb-3 p-2.5 bg-light rounded border">
            <div style={{ width: "145px", flex: "0 0 auto" }}>
              <Form.Label className="small fw-semibold text-secondary mb-1">
                Para Birimi
              </Form.Label>
              <InputGroup size="sm">
                <Form.Control
                  ref={firmaDurumuKurParaInputRef}
                  type="text"
                  value={firmaDurumuKurParaInput}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setFirmaDurumuKurParaInput(e.target.value.toUpperCase())}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const q = firmaDurumuKurParaInput.trim().toLocaleLowerCase("tr-TR");
                      if (!q) {
                        setFirmaDurumuKurParaSearch("");
                        setShowFirmaDurumuKurParaModal(true);
                        return;
                      }
                      const exact = firmaDurumuKurHesap.paraSecenekleri.find(
                        (p) => p.kod.toLocaleLowerCase("tr-TR") === q
                      );
                      if (exact) {
                        setFirmaDurumuKurParaKod(exact.kod);
                        setFirmaDurumuKurParaInput(exact.kod);
                        setTimeout(() => firmaDurumuKurTipiRef.current?.focus(), 0);
                        return;
                      }
                      const kodPrefixMatches = firmaDurumuKurHesap.paraSecenekleri.filter((p) =>
                        p.kod.toLocaleLowerCase("tr-TR").startsWith(q)
                      );
                      if (kodPrefixMatches.length === 1) {
                        setFirmaDurumuKurParaKod(kodPrefixMatches[0].kod);
                        setFirmaDurumuKurParaInput(kodPrefixMatches[0].kod);
                        setTimeout(() => firmaDurumuKurTipiRef.current?.focus(), 0);
                        return;
                      }
                      if (kodPrefixMatches.length > 1) {
                        setFirmaDurumuKurParaSearch(firmaDurumuKurParaInput.trim());
                        setShowFirmaDurumuKurParaModal(true);
                        return;
                      }
                      const matches = firmaDurumuKurHesap.paraSecenekleri.filter(
                        (p) =>
                          p.kod.toLocaleLowerCase("tr-TR").includes(q) ||
                          p.ad.toLocaleLowerCase("tr-TR").includes(q)
                      );
                      if (matches.length === 1) {
                        setFirmaDurumuKurParaKod(matches[0].kod);
                        setFirmaDurumuKurParaInput(matches[0].kod);
                        setTimeout(() => firmaDurumuKurTipiRef.current?.focus(), 0);
                        return;
                      }
                      setFirmaDurumuKurParaSearch(firmaDurumuKurParaInput.trim());
                      setShowFirmaDurumuKurParaModal(true);
                    } else if (e.key === "F4") {
                      e.preventDefault();
                      setFirmaDurumuKurParaSearch(firmaDurumuKurParaInput.trim());
                      setShowFirmaDurumuKurParaModal(true);
                    }
                  }}
                  placeholder="USD, EUR..."
                  className="fw-bold font-monospace bg-white"
                  title="Para birimi kodu yazıp Enter'a basın veya dürbünden seçin"
                />
                <Button
                  variant="outline-secondary"
                  className="d-flex align-items-center justify-content-center px-2 bg-white"
                  onClick={() => {
                    setFirmaDurumuKurParaSearch("");
                    setShowFirmaDurumuKurParaModal(true);
                  }}
                  title="Para Birimi Seç (Dürbün / F4)"
                >
                  <IconBinoculars size={14} />
                </Button>
              </InputGroup>
            </div>

            <div style={{ minWidth: "200px" }}>
              <Form.Label className="small fw-semibold text-secondary mb-1 d-block">
                Kur Tipi
              </Form.Label>
              <div
                ref={firmaDurumuKurTipiRef}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === " " || e.code === "Space" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
                    e.preventDefault();
                    setFirmaDurumuKurTipi((prev) => (prev === "ALIS" ? "SATIS" : "ALIS"));
                  }
                }}
                style={{ outlineOffset: "2px", borderRadius: "4px" }}
                title="Boşluk (Space) veya yön tuşları ile Alış / Satış değiştirin"
              >
                <ButtonGroup size="sm" className="w-100">
                  <Button
                    tabIndex={-1}
                    variant={firmaDurumuKurTipi === "ALIS" ? "success" : "outline-secondary"}
                    onClick={() => setFirmaDurumuKurTipi("ALIS")}
                    className="fw-semibold"
                  >
                    Alış Kuru
                  </Button>
                  <Button
                    tabIndex={-1}
                    variant={firmaDurumuKurTipi === "SATIS" ? "danger" : "outline-secondary"}
                    onClick={() => setFirmaDurumuKurTipi("SATIS")}
                    className="fw-semibold"
                  >
                    Satış Kuru
                  </Button>
                </ButtonGroup>
              </div>
            </div>

            <div>
              <Button
                variant="outline-primary"
                size="sm"
                className="d-inline-flex align-items-center gap-1"
                disabled={isLoadingFirmaDurumuKur}
                onClick={handleOpenFirmaDurumuKur}
                title="Anlık kurları yenile"
              >
                {isLoadingFirmaDurumuKur ? <Spinner animation="border" size="sm" /> : <IconRefresh size={14} />}
                <span>Kurları Yenile</span>
              </Button>
            </div>
          </div>

          {isLoadingFirmaDurumuKur && kurList.length === 0 ? (
            <div className="d-flex justify-content-center align-items-center py-5">
              <Spinner animation="border" variant="primary" size="sm" />
              <span className="ms-2 text-muted small fw-semibold">Anlık kurlar yükleniyor...</span>
            </div>
          ) : (
            <div className="table-responsive" style={{ maxHeight: "58vh", overflowY: "auto" }}>
              <Table bordered hover size="sm" className="mb-0 align-middle text-nowrap" style={{ fontSize: "12.5px" }}>
                <thead className="table-light sticky-top" style={{ zIndex: 1 }}>
                  <tr>
                    <th style={{ width: "80px" }} className="text-center">Para</th>
                    <th>Para Adı</th>
                    <th className="text-end" style={{ width: "155px" }}>Vezne Toplamı</th>
                    <th className="text-end" style={{ width: "120px" }}>
                      {firmaDurumuKurTipi === "ALIS" ? "Alış Kuru" : "Satış Kuru"}
                    </th>
                    <th className="text-end" style={{ width: "165px" }}>
                      Karşılığı (TL)
                    </th>
                    <th className="text-end text-primary" style={{ width: "175px" }}>
                      Karşılığı ({firmaDurumuKurHesap.hedefKod})
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {firmaDurumuKurHesap.gruplar.map((grup) => (
                    <React.Fragment key={grup.ad}>
                      <tr className="table-secondary">
                        <td
                          colSpan={6}
                          className="fw-bold text-uppercase py-1 px-2"
                          style={{ fontSize: "11.5px", letterSpacing: "0.04em" }}
                        >
                          {grup.ad}
                        </td>
                      </tr>
                      {grup.satirlar.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="text-center text-muted py-2 fst-italic">
                            {grup.ad} bakiyesi yok
                          </td>
                        </tr>
                      ) : (
                        grup.satirlar.map((s) => (
                          <tr key={s.paraId}>
                            <td className="text-center fw-bold font-monospace">{s.paraKodu}</td>
                            <td>{s.paraAdi}</td>
                            <td className="text-end font-monospace fw-semibold">
                              {formatNumber(s.miktar, s.paraKodu)} {s.paraKodu}
                            </td>
                            <td className="text-end font-monospace text-muted">
                              {s.tlKuru > 0
                                ? s.tlKuru.toLocaleString("tr-TR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })
                                : "-"}
                            </td>
                            <td className="text-end font-monospace fw-bold text-dark">
                              {s.tlKuru > 0
                                ? `${s.tlKarsilik.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`
                                : "-"}
                            </td>
                            <td className="text-end font-monospace fw-bold text-primary">
                              {s.tlKuru > 0 && firmaDurumuKurHesap.hedefTlKuru > 0
                                ? `${s.hedefKarsilik.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${firmaDurumuKurHesap.hedefKod}`
                                : "-"}
                            </td>
                          </tr>
                        ))
                      )}
                      <tr className="table-light" style={{ borderBottom: "2px solid #cbd5e1" }}>
                        <td colSpan={4} className="text-end fw-bold text-secondary">
                          {grup.ad} Toplamı:
                        </td>
                        <td className="text-end font-monospace fw-bold text-dark">
                          {grup.toplamTl.toLocaleString("tr-TR", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{" "}
                          TL
                        </td>
                        <td className="text-end font-monospace fw-bold text-primary">
                          {firmaDurumuKurHesap.hedefTlKuru > 0
                            ? `${grup.toplamHedef.toLocaleString("tr-TR", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })} ${firmaDurumuKurHesap.hedefKod}`
                            : "-"}
                        </td>
                      </tr>
                    </React.Fragment>
                  ))}
                  {firmaDurumuKurHesap.satirlar.length === 0 && (
                    <tr>
                      <td colSpan={6} className="text-center text-muted py-4">
                        Bakiyesi bulunan para birimi yok.
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="table-primary">
                    <td colSpan={4} className="text-end fw-bold fs-6">
                      GENEL TOPLAM ({firmaDurumuKurTipi === "ALIS" ? "Alış" : "Satış"}):
                    </td>
                    <td className="text-end font-monospace fw-bold fs-6 text-dark">
                      {firmaDurumuKurHesap.genelToplamTl.toLocaleString("tr-TR", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{" "}
                      TL
                    </td>
                    <td className="text-end font-monospace fw-bold fs-6 text-primary">
                      {firmaDurumuKurHesap.genelToplamHedef.toLocaleString("tr-TR", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{" "}
                      {firmaDurumuKurHesap.hedefKod}
                    </td>
                  </tr>
                </tfoot>
              </Table>
            </div>
          )}
        </Modal.Body>
        <Modal.Footer className="bg-light py-1.5 px-3 d-flex justify-content-end">
          <Button variant="secondary" size="sm" onClick={() => setShowFirmaDurumuKurModal(false)}>
            Kapat (ESC)
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Shift+F9 Para Birimi Seçim (Dürbün) Modalı */}
      <Modal
        show={showFirmaDurumuKurParaModal}
        onHide={() => setShowFirmaDurumuKurParaModal(false)}
        onEntered={() => {
          firmaDurumuKurParaSearchRef.current?.focus();
        }}
        centered
        size="sm"
      >
        <Modal.Header closeButton className="bg-light py-2 px-3">
          <Modal.Title className="fs-6 fw-bold text-primary d-flex align-items-center gap-2">
            <IconBinoculars size={17} />
            <span>Para Birimi Seç</span>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-2">
          <Form.Control
            ref={firmaDurumuKurParaSearchRef}
            type="text"
            size="sm"
            autoFocus
            placeholder="Kod veya ad ile ara..."
            value={firmaDurumuKurParaSearch}
            onChange={(e) => setFirmaDurumuKurParaSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                if (filteredFirmaDurumuKurParalar.length === 0) return;
                setFirmaDurumuKurParaActiveIdx((prev) => {
                  const next = Math.min(prev + 1, filteredFirmaDurumuKurParalar.length - 1);
                  document.getElementById(`fdk-para-row-${next}`)?.scrollIntoView({ block: "nearest" });
                  return next;
                });
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                if (filteredFirmaDurumuKurParalar.length === 0) return;
                setFirmaDurumuKurParaActiveIdx((prev) => {
                  const next = Math.max(prev - 1, 0);
                  document.getElementById(`fdk-para-row-${next}`)?.scrollIntoView({ block: "nearest" });
                  return next;
                });
              } else if (e.key === "Enter") {
                e.preventDefault();
                const chosen =
                  filteredFirmaDurumuKurParalar[firmaDurumuKurParaActiveIdx] ||
                  filteredFirmaDurumuKurParalar[0];
                if (chosen) {
                  setFirmaDurumuKurParaKod(chosen.kod);
                  setFirmaDurumuKurParaInput(chosen.kod);
                  setShowFirmaDurumuKurParaModal(false);
                  setTimeout(() => {
                    firmaDurumuKurTipiRef.current?.focus();
                  }, 30);
                }
              }
            }}
            className="mb-2"
          />
          <div style={{ maxHeight: "320px", overflowY: "auto" }}>
            <Table bordered hover size="sm" className="mb-0" style={{ fontSize: "12px" }}>
              <thead className="table-light sticky-top">
                <tr>
                  <th style={{ width: "80px" }}>Kod</th>
                  <th>Para Adı</th>
                </tr>
              </thead>
              <tbody>
                {filteredFirmaDurumuKurParalar.map((p, idx) => {
                  const isHighlighted = idx === firmaDurumuKurParaActiveIdx;
                  return (
                    <tr
                      key={p.kod}
                      id={`fdk-para-row-${idx}`}
                      style={{ cursor: "pointer" }}
                      className={isHighlighted ? "table-primary fw-bold" : ""}
                      onMouseEnter={() => setFirmaDurumuKurParaActiveIdx(idx)}
                      onClick={() => {
                        setFirmaDurumuKurParaKod(p.kod);
                        setFirmaDurumuKurParaInput(p.kod);
                        setShowFirmaDurumuKurParaModal(false);
                        setTimeout(() => {
                          firmaDurumuKurTipiRef.current?.focus();
                        }, 30);
                      }}
                    >
                      <td className="font-monospace fw-bold">{p.kod}</td>
                      <td>{p.ad}</td>
                    </tr>
                  );
                })}
                {filteredFirmaDurumuKurParalar.length === 0 && (
                  <tr>
                    <td colSpan={2} className="text-center text-muted py-3">
                      Eşleşen para birimi bulunamadı.
                    </td>
                  </tr>
                )}
              </tbody>
            </Table>
          </div>
        </Modal.Body>
      </Modal>

      {/* ─── MODAL 8: Ürün Hareketleri (Giriş / Çıkış / Tarih / Vezne / Ürün Filtreli) ─── */}
      <Modal
        show={showUrunHareketModal}
        onHide={() => setShowUrunHareketModal(false)}
        size="xl"
        centered
      >
        <Modal.Header closeButton className="bg-light py-2 px-3">
          <Modal.Title className="fs-6 fw-bold text-primary d-flex align-items-center gap-2">
            <span>⇄ Ürün Hareketleri (Giriş / Çıkış Dökümü)</span>
            <Badge bg="primary-subtle" text="primary" className="border">
              {urunHareketList.length} kayıt
            </Badge>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3">
          {/* Filtre Alanı */}
          <div className="p-2.5 bg-light rounded border mb-2.5">
            <Row className="g-2 align-items-end">
              <Col xs={12} sm={6} md={3} lg={2}>
                <Form.Label className="small fw-semibold text-secondary mb-0.5">Ürün / Para Birimi</Form.Label>
                <InputGroup size="sm">
                  <Form.Control
                    ref={uhParaInputRef}
                    type="text"
                    placeholder="Tümü / Kod yazın..."
                    value={uhParaInput}
                    className="font-monospace fw-bold text-uppercase"
                    onChange={(e) => {
                      const val = e.target.value;
                      setUhParaInput(val);
                      if (!val.trim()) {
                        setUhParaId("ALL");
                      }
                    }}
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => {
                      if (handleUhFilterArrowNav(e, 0)) return;
                      if (e.key === "F4") {
                        e.preventDefault();
                        setUhParaSearch(uhParaInput.trim());
                        setUhParaActiveIdx(0);
                        setShowUhParaModal(true);
                        return;
                      }
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const term = uhParaInput.trim();
                        if (!term) {
                          setUhParaId("ALL");
                          void fetchUrunHareketleri({ paraId: "ALL" });
                          uhVezneRef.current?.focus();
                          return;
                        }
                        const lower = term.toLocaleLowerCase("tr-TR");
                        const exact = rows.find(
                          (r) => (r.paraKodu || "").trim().toLocaleLowerCase("tr-TR") === lower
                        );
                        if (exact) {
                          const idStr = String(exact.paraId);
                          setUhParaId(idStr);
                          setUhParaInput(exact.paraKodu);
                          void fetchUrunHareketleri({ paraId: idStr });
                          uhVezneRef.current?.focus();
                          return;
                        }
                        const matches = rows.filter(
                          (r) =>
                            (r.paraKodu || "").toLocaleLowerCase("tr-TR").includes(lower) ||
                            (r.paraAdi || "").toLocaleLowerCase("tr-TR").includes(lower)
                        );
                        if (matches.length === 1) {
                          const idStr = String(matches[0].paraId);
                          setUhParaId(idStr);
                          setUhParaInput(matches[0].paraKodu);
                          void fetchUrunHareketleri({ paraId: idStr });
                          uhVezneRef.current?.focus();
                        } else {
                          setUhParaSearch(term);
                          setUhParaActiveIdx(0);
                          setShowUhParaModal(true);
                        }
                      }
                    }}
                  />
                  <Button
                    variant="outline-secondary"
                    onClick={() => {
                      setUhParaSearch("");
                      setUhParaActiveIdx(0);
                      setShowUhParaModal(true);
                    }}
                    title="Ürün / Para Birimi Seç (Dürbün / F4)"
                  >
                    <IconBinoculars size={14} />
                  </Button>
                </InputGroup>
              </Col>

              <Col xs={12} sm={6} md={3} lg={2}>
                <Form.Label className="small fw-semibold text-secondary mb-0.5">Vezne / Kasa</Form.Label>
                <Form.Select
                  ref={uhVezneRef}
                  size="sm"
                  value={uhVezneId}
                  onChange={(e) => {
                    const v = e.target.value;
                    setUhVezneId(v);
                    void fetchUrunHareketleri({ vezneId: v });
                  }}
                  onKeyDown={(e) => {
                    if (handleUhFilterArrowNav(e, 1)) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      uhYonRef.current?.focus();
                    }
                  }}
                >
                  <option value="ALL">Tüm Vezneler</option>
                  {columns.map((c) => (
                    <option key={c.vezneId} value={String(c.vezneId)}>
                      {c.kod} — {c.ad}
                    </option>
                  ))}
                </Form.Select>
              </Col>

              <Col xs={6} sm={4} md={2} lg={2}>
                <Form.Label className="small fw-semibold text-secondary mb-0.5">Hareket Yönü</Form.Label>
                <Form.Select
                  ref={uhYonRef}
                  size="sm"
                  value={uhYon}
                  onChange={(e) => {
                    const v = e.target.value as "ALL" | "GIRIS" | "CIKIS";
                    setUhYon(v);
                    void fetchUrunHareketleri({ yon: v });
                  }}
                  onKeyDown={(e) => {
                    if (handleUhFilterArrowNav(e, 2)) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      uhStartDateRef.current?.focus();
                    }
                  }}
                >
                  <option value="ALL">Tümü (Giriş & Çıkış)</option>
                  <option value="GIRIS">Sadece Giriş</option>
                  <option value="CIKIS">Sadece Çıkış</option>
                </Form.Select>
              </Col>

              <Col xs={6} sm={4} md={2} lg={2}>
                <Form.Label className="small fw-semibold text-secondary mb-0.5">Başlangıç Tarihi</Form.Label>
                <Form.Control
                  ref={uhStartDateRef}
                  type="date"
                  size="sm"
                  value={uhStartDate}
                  onChange={(e) => setUhStartDate(e.target.value)}
                  onKeyDown={(e) => {
                    if (handleUhFilterArrowNav(e, 3)) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      uhEndDateRef.current?.focus();
                    }
                  }}
                />
              </Col>

              <Col xs={6} sm={4} md={2} lg={2}>
                <Form.Label className="small fw-semibold text-secondary mb-0.5">Bitiş Tarihi</Form.Label>
                <Form.Control
                  ref={uhEndDateRef}
                  type="date"
                  size="sm"
                  value={uhEndDate}
                  onChange={(e) => setUhEndDate(e.target.value)}
                  onKeyDown={(e) => {
                    if (handleUhFilterArrowNav(e, 4)) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void fetchUrunHareketleri();
                      uhSearchRef.current?.focus();
                    }
                  }}
                />
              </Col>

              <Col xs={6} sm={12} md={12} lg={2}>
                <Button
                  variant="primary"
                  size="sm"
                  className="w-100 fw-semibold"
                  disabled={isLoadingUrunHareket}
                  onClick={() => void fetchUrunHareketleri()}
                >
                  {isLoadingUrunHareket ? "Yükleniyor..." : "Filtrele / Yenile"}
                </Button>
              </Col>
            </Row>

            <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mt-2 pt-2 border-top">
              <div className="d-flex align-items-center gap-1.5 flex-wrap">
                <span className="small text-muted fw-semibold">Hızlı Tarih:</span>
                {(() => {
                  const fmt = (d: Date) =>
                    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
                  const applyRange = (s: string, e: string) => {
                    setUhStartDate(s);
                    setUhEndDate(e);
                    void fetchUrunHareketleri({ startDate: s, endDate: e });
                  };
                  const now = new Date();
                  const todayStr = fmt(now);
                  const d7 = new Date(now);
                  d7.setDate(now.getDate() - 7);
                  const dMonth = new Date(now.getFullYear(), now.getMonth(), 1);
                  return (
                    <>
                      <Button size="sm" variant="outline-secondary" className="py-0 px-2" style={{ fontSize: "11px" }} onClick={() => applyRange(todayStr, todayStr)}>
                        Bugün
                      </Button>
                      <Button size="sm" variant="outline-secondary" className="py-0 px-2" style={{ fontSize: "11px" }} onClick={() => applyRange(fmt(d7), todayStr)}>
                        Son 7 Gün
                      </Button>
                      <Button size="sm" variant="outline-secondary" className="py-0 px-2" style={{ fontSize: "11px" }} onClick={() => applyRange(fmt(dMonth), todayStr)}>
                        Bu Ay
                      </Button>
                      <Button size="sm" variant="outline-secondary" className="py-0 px-2" style={{ fontSize: "11px" }} onClick={() => applyRange("", "")}>
                        Tümü
                      </Button>
                    </>
                  );
                })()}
              </div>

              <div style={{ minWidth: "240px", flex: "1 1 240px", maxWidth: "360px" }}>
                <Form.Control
                  ref={uhSearchRef}
                  type="text"
                  size="sm"
                  placeholder="Belge No, Ünvan veya Açıklama ara..."
                  value={uhSearch}
                  onChange={(e) => setUhSearch(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => {
                    if (handleUhFilterArrowNav(e, 5)) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void fetchUrunHareketleri();
                    }
                  }}
                />
              </div>
            </div>
          </div>

          {/* Özet Toplamlar */}
          {(() => {
            const topGiris = urunHareketList.reduce((acc, x) => acc + (Number(x.giris) || 0), 0);
            const topCikis = urunHareketList.reduce((acc, x) => acc + (Number(x.cikis) || 0), 0);
            const netFark = topGiris - topCikis;
            const seciliKod = uhParaId !== "ALL" ? (rows.find((r) => String(r.paraId) === uhParaId)?.paraKodu || "") : "";
            return (
              <div className="d-flex flex-wrap gap-2 mb-2.5">
                <div className="px-3 py-1.5 rounded border bg-success-subtle text-success small fw-bold font-monospace">
                  Toplam Giriş: +{topGiris.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} {seciliKod}
                </div>
                <div className="px-3 py-1.5 rounded border bg-danger-subtle text-danger small fw-bold font-monospace">
                  Toplam Çıkış: -{topCikis.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} {seciliKod}
                </div>
                <div className={`px-3 py-1.5 rounded border small fw-bold font-monospace ${netFark >= 0 ? "bg-primary-subtle text-primary" : "bg-warning-subtle text-dark"}`}>
                  Net Fark: {netFark >= 0 ? "+" : ""}{netFark.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} {seciliKod}
                </div>
              </div>
            );
          })()}

          {urunHareketError && (
            <Alert variant="danger" className="py-1.5 px-2.5 small mb-2">
              {urunHareketError}
            </Alert>
          )}

          {/* Hareket Tablosu */}
          <div className="table-responsive border rounded" style={{ maxHeight: "52vh", overflowY: "auto" }}>
            <Table bordered hover size="sm" className="mb-0 align-middle" style={{ fontSize: "12px" }}>
              <thead className="table-light sticky-top">
                <tr className="text-nowrap">
                  <th style={{ width: "125px" }}>Tarih / Saat</th>
                  <th style={{ width: "110px" }}>Vezne</th>
                  <th style={{ width: "145px" }}>İşlem Türü</th>
                  <th style={{ width: "125px" }}>Belge / Seri No</th>
                  <th style={{ width: "80px" }}>Ürün</th>
                  <th style={{ width: "110px" }} className="text-end text-success">Giriş</th>
                  <th style={{ width: "110px" }} className="text-end text-danger">Çıkış</th>
                  <th style={{ width: "90px" }} className="text-end">Kur</th>
                  <th style={{ width: "115px" }} className="text-end">Tutar (TL)</th>
                  <th>Ünvan / Açıklama</th>
                </tr>
              </thead>
              <tbody>
                {isLoadingUrunHareket ? (
                  <tr>
                    <td colSpan={10} className="text-center py-4 text-muted">
                      Hareketler yükleniyor...
                    </td>
                  </tr>
                ) : urunHareketList.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="text-center py-4 text-muted">
                      Seçilen filtrelere uygun ürün hareketi bulunamadı.
                    </td>
                  </tr>
                ) : (
                  urunHareketList.map((item) => (
                    <tr key={item.id}>
                      <td className="font-monospace text-nowrap">
                        {item.tarih ? item.tarih.split("-").reverse().join(".") : "-"} <span className="text-muted">{item.saat}</span>
                      </td>
                      <td className="text-nowrap">
                        <span className="fw-semibold">{item.vezneKod || item.vezneAd || "-"}</span>
                      </td>
                      <td className="text-nowrap">
                        <Badge bg={item.yon === "GIRIS" ? "success" : "danger"} className="me-1" style={{ fontSize: "10px" }}>
                          {item.yon === "GIRIS" ? "GİRİŞ" : "ÇIKIŞ"}
                        </Badge>
                        <span>{item.belgeTipiAdi}</span>
                      </td>
                      <td className="font-monospace text-nowrap">{item.belgeNo || "-"}</td>
                      <td className="fw-bold font-monospace text-primary text-nowrap">{item.paraKod}</td>
                      <td className="text-end font-monospace fw-bold text-success text-nowrap">
                        {item.giris > 0 ? item.giris.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : "-"}
                      </td>
                      <td className="text-end font-monospace fw-bold text-danger text-nowrap">
                        {item.cikis > 0 ? item.cikis.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : "-"}
                      </td>
                      <td className="text-end font-monospace text-nowrap">
                        {item.kur > 0 ? item.kur.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : "-"}
                      </td>
                      <td className="text-end font-monospace text-nowrap">
                        {item.tutar > 0 ? item.tutar.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "-"}
                      </td>
                      <td className="text-truncate" style={{ maxWidth: "220px" }} title={[item.unvan, item.aciklama].filter(Boolean).join(" — ")}>
                        {item.unvan && <span className="fw-semibold me-1">{item.unvan}</span>}
                        {item.aciklama && <span className="text-muted">{item.aciklama}</span>}
                        {!item.unvan && !item.aciklama && "-"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </Table>
          </div>
        </Modal.Body>
        <Modal.Footer className="bg-light py-1.5 px-3">
          <Button variant="secondary" size="sm" onClick={() => setShowUrunHareketModal(false)}>
            Kapat
          </Button>
        </Modal.Footer>
      </Modal>

      {/* ─── MODAL 8.1: Ürün Hareketleri — Ürün / Para Birimi Seçim (Dürbün) Modalı ─── */}
      {(() => {
        const term = uhParaSearch.trim().toLocaleLowerCase("tr-TR");
        const options: Array<{ id: string; kod: string; ad: string }> = [
          ...(!term ? [{ id: "ALL", kod: "TÜMÜ", ad: "Tüm Ürünler / Para Birimleri" }] : []),
          ...rows
            .filter(
              (r) =>
                !term ||
                (r.paraKodu || "").toLocaleLowerCase("tr-TR").includes(term) ||
                (r.paraAdi || "").toLocaleLowerCase("tr-TR").includes(term)
            )
            .map((r) => ({ id: String(r.paraId), kod: r.paraKodu, ad: r.paraAdi })),
        ];
        const safeIdx = options.length > 0 ? Math.min(Math.max(0, uhParaActiveIdx), options.length - 1) : -1;

        const chooseOption = (opt: { id: string; kod: string; ad: string }) => {
          setUhParaId(opt.id);
          setUhParaInput(opt.id === "ALL" ? "" : opt.kod);
          setShowUhParaModal(false);
          void fetchUrunHareketleri({ paraId: opt.id });
          setTimeout(() => {
            uhVezneRef.current?.focus();
          }, 30);
        };

        return (
          <Modal
            show={showUhParaModal}
            onHide={() => setShowUhParaModal(false)}
            onEntered={() => {
              uhParaSearchRef.current?.focus();
              uhParaSearchRef.current?.select();
            }}
            centered
            size="sm"
            style={{ zIndex: 1090 }}
          >
            <Modal.Header closeButton className="bg-light py-2 px-3">
              <Modal.Title className="fs-6 fw-bold text-primary d-flex align-items-center gap-2">
                <IconBinoculars size={17} />
                <span>Ürün / Para Birimi Seç</span>
              </Modal.Title>
            </Modal.Header>
            <Modal.Body className="p-2">
              <Form.Control
                ref={uhParaSearchRef}
                type="text"
                size="sm"
                placeholder="Kod veya ad ile ara..."
                value={uhParaSearch}
                onChange={(e) => {
                  setUhParaSearch(e.target.value);
                  setUhParaActiveIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    if (options.length === 0) return;
                    setUhParaActiveIdx((prev) => {
                      const next = Math.min(prev + 1, options.length - 1);
                      document.getElementById(`uh-para-row-${next}`)?.scrollIntoView({ block: "nearest" });
                      return next;
                    });
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    if (options.length === 0) return;
                    setUhParaActiveIdx((prev) => {
                      const next = Math.max(prev - 1, 0);
                      document.getElementById(`uh-para-row-${next}`)?.scrollIntoView({ block: "nearest" });
                      return next;
                    });
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    if (safeIdx >= 0 && options[safeIdx]) {
                      chooseOption(options[safeIdx]);
                    }
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setShowUhParaModal(false);
                  }
                }}
                className="mb-2"
              />
              <div style={{ maxHeight: "320px", overflowY: "auto" }}>
                <Table bordered hover size="sm" className="mb-0" style={{ fontSize: "12px" }}>
                  <thead className="table-light sticky-top">
                    <tr>
                      <th style={{ width: "80px" }}>Kod</th>
                      <th>Ürün / Para Adı</th>
                    </tr>
                  </thead>
                  <tbody>
                    {options.map((opt, idx) => (
                      <tr
                        key={opt.id}
                        id={`uh-para-row-${idx}`}
                        style={{ cursor: "pointer" }}
                        className={idx === safeIdx ? "table-primary fw-bold" : ""}
                        onMouseEnter={() => setUhParaActiveIdx(idx)}
                        onClick={() => chooseOption(opt)}
                      >
                        <td className="font-monospace fw-bold">{opt.kod}</td>
                        <td>{opt.ad}</td>
                      </tr>
                    ))}
                    {options.length === 0 && (
                      <tr>
                        <td colSpan={2} className="text-center text-muted py-3">
                          Eşleşen ürün / para birimi bulunamadı.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </Table>
              </div>
            </Modal.Body>
          </Modal>
        );
      })()}
    </div>
  );
};

export default VezneIzlemePage;
