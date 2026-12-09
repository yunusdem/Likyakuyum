import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  Card,
  Row,
  Col,
  Form,
  Button,
  Table,
  Badge,
  Modal,
  Alert,
  InputGroup,
  FormCheck,
} from "react-bootstrap";
import {
  IconDeviceTv,
  IconCheck,
  IconX,
  IconPlus,
  IconTrash,
  IconSearch,
  IconPalette,
  IconTypography,
  IconFolderOpen,
  IconArrowUp,
  IconArrowDown,
  IconRefresh,
  IconCopy,
  IconExternalLink,
  IconGripVertical,
  IconBinoculars,
  IconAlertTriangle,
  IconPlugConnected,
  IconSend,
  IconPlayerPlay,
  IconPlayerStop,
  IconTerminal2,
} from "@tabler/icons-react";
import { useNavigate } from "react-router-dom";
import ERPToolbar from "../../components/common/ERPToolbar";
import LookupModal from "../../components/common/LookupModal";
import { PanoService, PanoModel, PanoSatiriModel, SavePanoPayload } from "../../services/panoService";
import { ProductDefinitionService, ProductItem } from "../../services/productDefinitionService";
import { FontSelectDropdown } from "../settings/UserDefinitionsPage";
import { useAuth } from "../../context/AuthContext";
import { onlyDecimal, blockNonNumericKeys } from "../../utils/numericInput";
import {
  PANO_TEMPLATES,
  resolvePanoTheme,
  DEFAULT_PANO_TEMPLATE_ID,
  PanoTheme,
} from "../../utils/panoThemes";
import {
  HAZIR_SERI_PORT_SABLONLARI,
  HazirSeriPortSablonu,
  SeriPortAyar,
  SeriAutoDurum,
  panoSeriProtokolDerle,
  panoSeriSablonOlustur,
  panoSeriPortSec,
  panoSeriPortaGonder,
  panoSeriTestNumarasiGonder,
  panoSeriAutoBaslat,
  panoSeriAutoDurdur,
  panoSeriAutoDurumOku,
  panoSeriAutoAboneOl,
  webSerialDestekliMi,
} from "../../services/panoSeriPortService";

interface StyleProperties {
  fontFamily: string;
  fontSize: number;
  bold: boolean;
  color: string;
  bgColor: string;
}

const parseStyleString = (styleStr: string): StyleProperties => {
  const defaults: StyleProperties = {
    fontFamily: "Inter, sans-serif",
    fontSize: 16,
    bold: false,
    color: "#ffffff",
    bgColor: "transparent",
  };
  if (!styleStr) return defaults;
  try {
    const parts = styleStr.split(";");
    const result = { ...defaults };
    parts.forEach((part) => {
      const [key, val] = part.split(":");
      if (!key || !val) return;
      const cleanKey = key.trim();
      const cleanVal = val.trim();
      if (cleanKey === "font") result.fontFamily = cleanVal;
      if (cleanKey === "size") result.fontSize = Number(cleanVal) || 16;
      if (cleanKey === "bold") result.bold = cleanVal === "1" || cleanVal === "true";
      if (cleanKey === "color") result.color = cleanVal;
      if (cleanKey === "bgColor") result.bgColor = cleanVal;
    });
    return result;
  } catch {
    return defaults;
  }
};

const serializeStyleString = (prop: StyleProperties): string => {
  return `font:${prop.fontFamily};size:${prop.fontSize};bold:${prop.bold ? 1 : 0};color:${prop.color};bgColor:${prop.bgColor}`;
};

export const PanoTanimiPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  // State definitions
  const [panos, setPanos] = useState<PanoModel[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [alertInfo, setAlertInfo] = useState<{ type: "success" | "danger" | "warning"; message: string } | null>(null);

  // Drag and Drop state for grid rows
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  // Available currencies from system
  const [availableProducts, setAvailableProducts] = useState<ProductItem[]>([]);

  // Auto-save debounce timer ref
  const autoSaveTimeoutRef = useRef<any>(null);
  const [autoSaveStatus, setAutoSaveStatus] = useState<string | null>(null);

  // Active form data matching procedure parameters
  const [form, setForm] = useState<PanoModel>({
    panoId: 0,
    panoNo: "PANO_01",
    yenilemeAraligi: 5,
    firmaAdi: "",
    paraBasligi: "DÖVİZ",
    alisKuruBasligi: "WE BUY - ALIŞ",
    satisKuruBasligi: "WE SELL - SATIŞ",
    firmaAdiOzellikleri: "font:Outfit, sans-serif;size:24;bold:1;color:#ffffff;bgColor:transparent",
    tarihSaatOzellikleri: "font:Inter, sans-serif;size:14;bold:1;color:#fbbf24;bgColor:transparent",
    baslikOzellikleri: "font:Inter, sans-serif;size:16;bold:1;color:#60a5fa;bgColor:transparent",
    satirOzellikleri: "font:Fira Code, monospace;size:18;bold:1;color:#ffffff;bgColor:transparent",
    zeminRengi: localStorage.getItem("pano_active_theme_bg") || "#161920",
    boslukSayisi: 10,
    htmlDosyaAdi: DEFAULT_PANO_TEMPLATE_ID,
    kodAlaniGenisligi: 60,
    kurAlaniGenisligi: 40,
    efektifKur: true,
    seriPortAktif: false,
    seriPortSablon: HAZIR_SERI_PORT_SABLONLARI[0].sablon,
    seriPortYolu: "webserial",
    satirlar: [],
  });

  // Seri Port LED Pano (RS-232 / COM) çalışma durumu (global arka plan servisine bağlı)
  const [seriSending, setSeriSending] = useState<boolean>(false);
  const [seriAutoDurum, setSeriAutoDurum] = useState<SeriAutoDurum>(() => panoSeriAutoDurumOku());
  const [seriStatus, setSeriStatus] = useState<{ type: "success" | "danger" | "info"; text: string } | null>(null);
  const [showSeriPreview, setShowSeriPreview] = useState<boolean>(false);
  const [showRawSeriCode, setShowRawSeriCode] = useState<boolean>(false);
  const [seriLiveRows, setSeriLiveRows] = useState<PanoSatiriModel[]>([]);
  // Otomatik Tanı / Test Sihirbazı (null = kapalı, 0..N = denenen şablon indeksi)
  const [autoDetectIdx, setAutoDetectIdx] = useState<number | null>(null);
  const [autoDetectBusy, setAutoDetectBusy] = useState<boolean>(false);

  const [useHtmlFile, setUseHtmlFile] = useState<boolean>(true);

  // Active resolved theme
  const activeTheme = useMemo(() => {
    return resolvePanoTheme(form.htmlDosyaAdi);
  }, [form.htmlDosyaAdi]);

  // Modals
  const [showSearchModal, setShowSearchModal] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showStyleModal, setShowStyleModal] = useState<boolean>(false);
  const [activeStyleKey, setActiveStyleKey] = useState<
    "firmaAdiOzellikleri" | "tarihSaatOzellikleri" | "baslikOzellikleri" | "satirOzellikleri" | null
  >(null);
  const [activeStyleTitle, setActiveStyleTitle] = useState<string>("");
  const [tempStyle, setTempStyle] = useState<StyleProperties>({
    fontFamily: "Inter, sans-serif",
    fontSize: 16,
    bold: false,
    color: "#ffffff",
    bgColor: "transparent",
  });

  const [showHtmlModal, setShowHtmlModal] = useState<boolean>(false);
  const [selectedThemeId, setSelectedThemeId] = useState<string>(activeTheme.id);

  useEffect(() => {
    if (showHtmlModal) {
      setSelectedThemeId(activeTheme.id);
    }
  }, [showHtmlModal, activeTheme.id]);

  // Load panos and currencies on mount (excluding TL/TRY)
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [panoList, prods] = await Promise.all([
        PanoService.getAllPanos().catch(() => []),
        ProductDefinitionService.getProducts().catch(() => []),
      ]);

      // Filter out TL / TRY from available currencies (TL is fixed base currency)
      const nonTlProducts = prods.filter(
        (p) => !["TL", "TRY", "TL.", "YTL", "TRL"].includes((p.kod || "").trim().toUpperCase())
      );
      setAvailableProducts(nonTlProducts);

      if (panoList && panoList.length > 0) {
        const sanitizedPanos = panoList.map((p) => ({
          ...p,
          satirlar: (p.satirlar || []).filter(
            (s) => !["TL", "TRY", "TL.", "YTL", "TRL"].includes((s.kod || "").trim().toUpperCase())
          ),
        }));
        setPanos(sanitizedPanos);
        setCurrentIndex(0);
        setForm(sanitizedPanos[0]);
        setUseHtmlFile(Boolean(sanitizedPanos[0].htmlDosyaAdi));
      } else {
        // Create initial default pano form
        const initialLines: PanoSatiriModel[] = nonTlProducts.slice(0, 8).map((p, idx) => ({
          paraId: p.id,
          kod: p.kod,
          ad: p.ad,
          gorunecekAd: `${p.kod} - ${p.ad}`,
          siraNo: idx + 1,
          gorunur: true,
          carpan: 1.0,
        }));

        const initialBg = localStorage.getItem("pano_active_theme_bg") || "#0f172a";
        const newForm: PanoModel = {
          panoId: 0,
          panoNo: "PANO_01",
          yenilemeAraligi: 5,
          firmaAdi: "",
          paraBasligi: "DÖVİZ",
          alisKuruBasligi: "WE BUY - ALIŞ",
          satisKuruBasligi: "WE SELL - SATIŞ",
          firmaAdiOzellikleri: "font:Outfit, sans-serif;size:24;bold:1;color:#ffffff;bgColor:transparent",
          tarihSaatOzellikleri: "font:Inter, sans-serif;size:14;bold:1;color:#fbbf24;bgColor:transparent",
          baslikOzellikleri: "font:Inter, sans-serif;size:16;bold:1;color:#38bdf8;bgColor:transparent",
          satirOzellikleri: "font:Fira Code, monospace;size:18;bold:1;color:#ffffff;bgColor:transparent",
          zeminRengi: initialBg,
          boslukSayisi: 10,
          htmlDosyaAdi: DEFAULT_PANO_TEMPLATE_ID,
          kodAlaniGenisligi: 60,
          kurAlaniGenisligi: 40,
          efektifKur: true,
          satirlar: initialLines,
        };

        setForm(newForm);
      }
    } catch (err: any) {
      setAlertInfo({ type: "danger", message: "Veriler yüklenirken hata oluştu: " + (err?.message || err) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Navigate between loaded panos
  const selectPano = (pano: PanoModel, index: number) => {
    setCurrentIndex(index);
    setForm(pano);
    setUseHtmlFile(Boolean(pano.htmlDosyaAdi));
  };

  const handleFirst = () => {
    if (panos.length > 0) selectPano(panos[0], 0);
  };

  const handlePrev = () => {
    if (currentIndex > 0) selectPano(panos[currentIndex - 1], currentIndex - 1);
  };

  const handleNext = () => {
    if (currentIndex < panos.length - 1) selectPano(panos[currentIndex + 1], currentIndex + 1);
  };

  const handleLast = () => {
    if (panos.length > 0) selectPano(panos[panos.length - 1], panos.length - 1);
  };

  // Auto-save appearance changes (Zemin Rengi, Font/Stil özellikleri)
  const autoSaveAppearance = useCallback((updates: Partial<PanoModel>) => {
    setForm((prev) => {
      const merged = { ...prev, ...updates };

      // 1. Immediately store in localStorage so PanoPage syncs instantly
      if (merged.zeminRengi) {
        localStorage.setItem("pano_active_theme_bg", merged.zeminRengi);
      }
      if (merged.htmlDosyaAdi) {
        localStorage.setItem("pano_active_template", merged.htmlDosyaAdi);
      }
      const appearanceData = {
        zeminRengi: merged.zeminRengi,
        firmaAdiOzellikleri: merged.firmaAdiOzellikleri,
        tarihSaatOzellikleri: merged.tarihSaatOzellikleri,
        baslikOzellikleri: merged.baslikOzellikleri,
        satirOzellikleri: merged.satirOzellikleri,
        boslukSayisi: merged.boslukSayisi,
        kodAlaniGenisligi: merged.kodAlaniGenisligi,
        kurAlaniGenisligi: merged.kurAlaniGenisligi,
      };
      localStorage.setItem("pano_appearance_settings", JSON.stringify(appearanceData));

      // 2. Debounced auto-save to backend if pano already exists
      if (merged.panoId && merged.panoId > 0) {
        if (autoSaveTimeoutRef.current) clearTimeout(autoSaveTimeoutRef.current);
        autoSaveTimeoutRef.current = setTimeout(async () => {
          try {
            await PanoService.savePano({
              panoId: merged.panoId,
              panoNo: merged.panoNo,
              yenilemeAraligi: Number(merged.yenilemeAraligi) || 5,
              firmaAdi: merged.firmaAdi,
              paraBasligi: merged.paraBasligi,
              alisKuruBasligi: merged.alisKuruBasligi,
              satisKuruBasligi: merged.satisKuruBasligi,
              firmaAdiOzellikleri: merged.firmaAdiOzellikleri,
              tarihSaatOzellikleri: merged.tarihSaatOzellikleri,
              baslikOzellikleri: merged.baslikOzellikleri,
              satirOzellikleri: merged.satirOzellikleri,
              zeminRengi: merged.zeminRengi,
              boslukSayisi: Number(merged.boslukSayisi) || 0,
              htmlDosyaAdi: merged.htmlDosyaAdi,
              kodAlaniGenisligi: Number(merged.kodAlaniGenisligi) || 60,
              kurAlaniGenisligi: Number(merged.kurAlaniGenisligi) || 40,
              efektifKur: merged.efektifKur !== false,
              seriPortAktif: Boolean(merged.seriPortAktif),
              seriPortSablon: merged.seriPortSablon || "",
              seriPortYolu: merged.seriPortYolu === "ajan" ? "ajan" : "webserial",
              satirlar: (merged.satirlar || []).map((s, idx) => ({
                paraId: s.paraId,
                gorunecekAd: s.gorunecekAd,
                siraNo: s.siraNo || idx + 1,
                gorunur: s.gorunur,
                carpan: Number(s.carpan) || 1.0,
              })),
            });
            setAutoSaveStatus("Görünüm otomatik kaydedildi");
            setTimeout(() => setAutoSaveStatus(null), 2500);
          } catch (e) {
            console.warn("Auto-save appearance warning:", e);
          }
        }, 600);
      } else {
        setAutoSaveStatus("Görünüm rengi güncellendi");
        setTimeout(() => setAutoSaveStatus(null), 2000);
      }

      return merged;
    });
  }, []);

  // Theme selection handler
  const handleSelectTheme = (theme: PanoTheme) => {
    setForm((prev) => {
      const updated = {
        ...prev,
        htmlDosyaAdi: theme.id,
        zeminRengi: theme.containerBg,
      };
      localStorage.setItem("pano_active_template", theme.id);
      localStorage.setItem("pano_active_theme_bg", theme.containerBg);
      autoSaveAppearance({ htmlDosyaAdi: theme.id, zeminRengi: theme.containerBg });
      return updated;
    });
    setUseHtmlFile(true);
    setAlertInfo({ type: "success", message: `Pano şablonu '${theme.name}' olarak belirlendi.` });
    setTimeout(() => setAlertInfo(null), 3000);
  };

  // Reset form to new Pano (Tüm her yer temizlenir)
  const handleNew = () => {
    setCurrentIndex(-1);
    setUseHtmlFile(true);
    setForm({
      panoId: 0,
      panoNo: "",
      yenilemeAraligi: 5,
      firmaAdi: "",
      paraBasligi: "DÖVİZ",
      alisKuruBasligi: "ALIŞ",
      satisKuruBasligi: "SATIŞ",
      firmaAdiOzellikleri: "font:Outfit, sans-serif;size:24;bold:1;color:#ffffff;bgColor:transparent",
      tarihSaatOzellikleri: "font:Inter, sans-serif;size:14;bold:1;color:#fbbf24;bgColor:transparent",
      baslikOzellikleri: "font:Inter, sans-serif;size:16;bold:1;color:#38bdf8;bgColor:transparent",
      satirOzellikleri: "font:Fira Code, monospace;size:18;bold:1;color:#ffffff;bgColor:transparent",
      zeminRengi: "#161920",
      boslukSayisi: 0,
      htmlDosyaAdi: DEFAULT_PANO_TEMPLATE_ID,
      kodAlaniGenisligi: 60,
      kurAlaniGenisligi: 40,
      efektifKur: true,
      seriPortAktif: false,
      seriPortSablon: HAZIR_SERI_PORT_SABLONLARI[0].sablon,
      seriPortYolu: "webserial",
      satirlar: [],
    });
  };

  // Save via stored procedure SODVZ_PANO_TANIMI_KAYDET
  const handleSave = async () => {
    if (!form.panoNo || !form.panoNo.trim()) {
      setAlertInfo({ type: "danger", message: "Lütfen geçerli bir Pano No giriniz." });
      return;
    }

    setSaving(true);
    setAlertInfo(null);
    try {
      // Clean and sanitize rows, ensuring SATIR_NO / siraNo are numbers and no TL/TRY
      const sanitizedRows = form.satirlar
        .filter((s) => s.paraId && !["TL", "TRY", "TL.", "YTL", "TRL"].includes((s.kod || "").trim().toUpperCase()))
        .map((s, idx) => ({
          paraId: s.paraId,
          gorunecekAd: s.gorunecekAd || `${s.kod} - ${s.ad}`,
          siraNo: s.siraNo ? Number(s.siraNo) : idx + 1,
          gorunur: s.gorunur !== undefined ? Boolean(s.gorunur) : true,
          carpan: Number(s.carpan) || 1.0,
        }));

      const payload: SavePanoPayload = {
        panoId: form.panoId > 0 ? Number(form.panoId) : null,
        panoNo: form.panoNo.trim(),
        yenilemeAraligi: Number(form.yenilemeAraligi) || 5,
        firmaAdi: form.firmaAdi || "",
        paraBasligi: form.paraBasligi || "DÖVİZ",
        alisKuruBasligi: form.alisKuruBasligi || "ALIŞ",
        satisKuruBasligi: form.satisKuruBasligi || "SATIŞ",
        firmaAdiOzellikleri: form.firmaAdiOzellikleri,
        tarihSaatOzellikleri: form.tarihSaatOzellikleri,
        baslikOzellikleri: form.baslikOzellikleri,
        satirOzellikleri: form.satirOzellikleri,
        zeminRengi: form.zeminRengi || "#000000",
        boslukSayisi: Number(form.boslukSayisi) || 0,
        htmlDosyaAdi: useHtmlFile ? (form.htmlDosyaAdi || "Pano_Dikey.html") : "",
        kodAlaniGenisligi: Number(form.kodAlaniGenisligi) || 60,
        kurAlaniGenisligi: Number(form.kurAlaniGenisligi) || 40,
        efektifKur: form.efektifKur !== false,
        seriPortAktif: Boolean(form.seriPortAktif),
        seriPortSablon: form.seriPortSablon || "",
        seriPortYolu: form.seriPortYolu === "ajan" ? "ajan" : "webserial",
        satirlar: sanitizedRows,
      };

      const saved = await PanoService.savePano(payload);
      setForm(saved);
      if (saved.zeminRengi) {
        localStorage.setItem("pano_active_theme_bg", saved.zeminRengi);
      }
      setAlertInfo({ type: "success", message: `SODVZ_PANO_TANIMI_KAYDET: '${saved.panoNo}' tanımı başarıyla kaydedildi.` });

      // Refresh list
      const updatedList = await PanoService.getAllPanos();
      setPanos(updatedList);
      const newIdx = updatedList.findIndex((p) => p.panoId === saved.panoId);
      if (newIdx !== -1) setCurrentIndex(newIdx);
    } catch (err: any) {
      setAlertInfo({ type: "danger", message: "Kaydetme hatası: " + (err?.message || err) });
    } finally {
      setSaving(false);
    }
  };

  // Delete via stored procedure SODVZ_PANO_TANIMI_SIL
  const handleDelete = async () => {
    if (!form.panoId || form.panoId <= 0) {
      setAlertInfo({ type: "warning", message: "Henüz veritabanında kaydı bulunmayan Pano silinemez." });
      return;
    }

    if (!window.confirm(`'${form.panoNo}' isimli Pano tanımını silmek istediğinize emin misiniz?`)) {
      return;
    }

    setSaving(true);
    try {
      await PanoService.deletePano(form.panoId);
      setAlertInfo({ type: "success", message: `SODVZ_PANO_TANIMI_SIL: '${form.panoNo}' tanımı başarıyla silindi.` });
      await loadData();
    } catch (err: any) {
      setAlertInfo({ type: "danger", message: "Silme hatası: " + (err?.message || err) });
    } finally {
      setSaving(false);
    }
  };

  // Currency lines table helpers
  const handleAddCurrency = (prodId: number) => {
    const prod = availableProducts.find((p) => p.id === prodId);
    if (!prod) return;
    if (form.satirlar.some((s) => s.paraId === prod.id)) {
      setAlertInfo({ type: "warning", message: `'${prod.kod}' para birimi zaten listede ekli.` });
      return;
    }
    const newLine: PanoSatiriModel = {
      paraId: prod.id,
      kod: prod.kod,
      ad: prod.ad,
      gorunecekAd: `${prod.kod} - ${prod.ad}`,
      siraNo: form.satirlar.length + 1,
      gorunur: true,
      carpan: 1.0,
    };
    setForm({ ...form, satirlar: [...form.satirlar, newLine] });
  };

  const handleAddAllCurrencies = () => {
    const existingParaIds = new Set(form.satirlar.map((s) => s.paraId));
    const newLines: PanoSatiriModel[] = [...form.satirlar];
    let nextSeq = form.satirlar.length + 1;

    availableProducts.forEach((prod) => {
      if (!existingParaIds.has(prod.id)) {
        newLines.push({
          paraId: prod.id,
          kod: prod.kod,
          ad: prod.ad,
          gorunecekAd: `${prod.kod} - ${prod.ad}`,
          siraNo: nextSeq++,
          gorunur: true,
          carpan: 1.0,
        });
      }
    });

    setForm({ ...form, satirlar: newLines });
  };

  const handleUpdateLine = (index: number, key: keyof PanoSatiriModel, value: any) => {
    let sanitizedValue = value;
    if (key === "carpan") {
      sanitizedValue = Number(onlyDecimal(String(value))) || 1.0;
    }
    const updated = [...form.satirlar];
    updated[index] = { ...updated[index], [key]: sanitizedValue };
    setForm({ ...form, satirlar: updated });
  };

  const handleRemoveLine = (index: number) => {
    const updated = form.satirlar.filter((_, i) => i !== index);
    setForm({ ...form, satirlar: updated });
  };

  // Sağ tık ERP context menüsünden satır silme desteği
  useEffect(() => {
    const handleGridDelete = (e: any) => {
      const rowId = e.detail?.rowId;
      if (rowId !== undefined && rowId !== null) {
        const idx = Number(rowId);
        if (!isNaN(idx) && idx >= 0 && idx < form.satirlar.length) {
          handleRemoveLine(idx);
        }
      }
    };
    window.addEventListener("erp-grid-row-delete", handleGridDelete);
    return () => {
      window.removeEventListener("erp-grid-row-delete", handleGridDelete);
    };
  }, [form.satirlar]);

  const handleMoveLine = (index: number, direction: "up" | "down") => {
    if (direction === "up" && index === 0) return;
    if (direction === "down" && index === form.satirlar.length - 1) return;
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    const updated = [...form.satirlar];
    const temp = updated[index];
    updated[index] = updated[targetIdx];
    updated[targetIdx] = temp;
    // Recalculate siraNo
    updated.forEach((line, idx) => (line.siraNo = idx + 1));
    setForm({ ...form, satirlar: updated });
  };

  // Drag & drop row reordering handler
  const handleDropRow = (targetIdx: number) => {
    if (draggedIndex === null || draggedIndex === targetIdx) return;
    const updated = [...form.satirlar];
    const [movedItem] = updated.splice(draggedIndex, 1);
    updated.splice(targetIdx, 0, movedItem);
    updated.forEach((line, idx) => {
      line.siraNo = idx + 1;
    });
    setForm({ ...form, satirlar: updated });
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  // Style Property Modal open handler
  const openStyleModal = (
    key: "firmaAdiOzellikleri" | "tarihSaatOzellikleri" | "baslikOzellikleri" | "satirOzellikleri",
    title: string
  ) => {
    setActiveStyleKey(key);
    setActiveStyleTitle(title);
    setTempStyle(parseStyleString(form[key]));
    setShowStyleModal(true);
  };

  const saveStyleModal = () => {
    if (activeStyleKey) {
      const serialized = serializeStyleString(tempStyle);
      autoSaveAppearance({ [activeStyleKey]: serialized });
    }
    setShowStyleModal(false);
  };

  // Seri Port LED Pano: canlı kur verisini çekip derlenen paketi önizleme / gönderme
  const fetchLiveRowsForSeri = useCallback(async (): Promise<PanoSatiriModel[]> => {
    if (form.panoId && form.panoId > 0) {
      try {
        const live = await PanoService.getLiveBoardData(form.panoId);
        if (live?.satirlar?.length) {
          setSeriLiveRows(live.satirlar);
          return live.satirlar;
        }
      } catch {
        // fallback to form.satirlar
      }
    }
    return form.satirlar || [];
  }, [form.panoId, form.satirlar]);

  const compiledSeriPaket = useMemo(() => {
    const sourceRows = seriLiveRows.length > 0 ? seriLiveRows : form.satirlar || [];
    return panoSeriProtokolDerle(form.seriPortSablon || "", sourceRows);
  }, [form.seriPortSablon, form.satirlar, seriLiveRows]);

  const handleSeriPortSec = async () => {
    try {
      const info = await panoSeriPortSec();
      setSeriStatus({
        type: "success",
        text: `Seri port seçildi${info.usbVendorId ? ` (VID: ${info.usbVendorId}, PID: ${info.usbProductId ?? "-"})` : ""}. Artık 'Canlı Kurları Gönder' ile panoya veri gönderebilirsiniz.`,
      });
    } catch (err: any) {
      setSeriStatus({ type: "danger", text: err?.message || "Seri port seçilemedi." });
    }
  };

  const handleSeriSendOnce = useCallback(async () => {
    const sablon = (form.seriPortSablon || "").trim();
    if (!sablon) {
      setSeriStatus({ type: "danger", text: "Seri port protokol şablonu boş." });
      return;
    }
    setSeriSending(true);
    try {
      const rows = await fetchLiveRowsForSeri();
      const paket = await panoSeriPortaGonder(
        sablon,
        rows,
        form.seriPortYolu === "ajan" ? "ajan" : "webserial"
      );
      setSeriStatus({
        type: "success",
        text: `${paket.ayar.port} (${paket.ayar.baudRate} baud) portuna ${paket.toplamBayt} bayt (${paket.satirlar.length} satır) gönderildi • ${new Date().toLocaleTimeString("tr-TR")}`,
      });
    } catch (err: any) {
      setSeriStatus({ type: "danger", text: err?.message || "Seri porta gönderim başarısız." });
    } finally {
      setSeriSending(false);
    }
  }, [form.seriPortSablon, form.seriPortYolu, fetchLiveRowsForSeri]);

  // Arka plan otomatik seri port servisine abone ol (sayfa değişse bile durum korunur)
  useEffect(() => {
    return panoSeriAutoAboneOl((durum) => setSeriAutoDurum(durum));
  }, []);

  // Görsel ayar değiştiğinde ham protokol şablonunu otomatik güncelle
  const updateSeriVisualConfig = useCallback(
    (patch: Partial<SeriPortAyar>) => {
      const cur = compiledSeriPaket.ayar;
      const merged: SeriPortAyar = {
        ...cur,
        ...patch,
      };
      const yeniSablon = panoSeriSablonOlustur(merged);
      setForm((prev) => ({
        ...prev,
        seriPortAktif: true,
        seriPortSablon: yeniSablon,
      }));
    },
    [compiledSeriPaket.ayar]
  );

  // Aktif satır sayısı kadar görsel döviz sırası listesi oluştur
  const activeSeriSlots = useMemo(() => {
    const count = Math.max(1, compiledSeriPaket.ayar.satirSayisi || 8);
    const existing = compiledSeriPaket.ayar.dovizSirasi;
    const fallbackCodes = (form.satirlar || [])
      .filter((s) => s.gorunur !== false)
      .map((s) => (s.kod || "").trim().toUpperCase())
      .filter(Boolean);
    const list: string[] = [];
    for (let i = 0; i < count; i++) {
      list.push(existing[i] ?? fallbackCodes[i] ?? "");
    }
    return list;
  }, [compiledSeriPaket.ayar.satirSayisi, compiledSeriPaket.ayar.dovizSirasi, form.satirlar]);

  const handleUpdateSeriSlot = (slotIdx: number, newCode: string) => {
    const next = [...activeSeriSlots];
    next[slotIdx] = newCode.trim().toUpperCase();
    updateSeriVisualConfig({ dovizSirasi: next, satirSayisi: next.length });
  };

  const handleMoveSeriSlot = (slotIdx: number, dir: -1 | 1) => {
    const target = slotIdx + dir;
    if (target < 0 || target >= activeSeriSlots.length) return;
    const next = [...activeSeriSlots];
    [next[slotIdx], next[target]] = [next[target], next[slotIdx]];
    updateSeriVisualConfig({ dovizSirasi: next, satirSayisi: next.length });
  };

  const handleFillSeriSlotsFromPano = () => {
    const codes = (form.satirlar || [])
      .filter((s) => s.gorunur !== false)
      .map((s) => (s.kod || "").trim().toUpperCase())
      .filter(Boolean);
    if (codes.length === 0) return;
    updateSeriVisualConfig({ dovizSirasi: codes, satirSayisi: codes.length });
    setSeriStatus({
      type: "info",
      text: `Pano listesindeki ${codes.length} para birimi sırayla 01..${String(codes.length).padStart(2, "0")} satırlarına aktarıldı.`,
    });
  };

  const handleApplySeriPreset = (tpl: HazirSeriPortSablonu) => {
    // Kullanıcının mevcut COM port / baud ayarını koruyarak şablonu uygula
    const curPort = compiledSeriPaket.ayar.port || "COM1";
    const curBaud = compiledSeriPaket.ayar.baudRate || 9600;
    const sablonWithPort = tpl.sablon.replace(
      /:m#[^#]+#/i,
      `:m#${curPort.toLowerCase()},${curBaud},8,none,0,none#`
    );
    setForm((prev) => ({
      ...prev,
      seriPortAktif: true,
      seriPortSablon: sablonWithPort,
    }));
    setSeriStatus({
      type: "info",
      text: `'${tpl.ad}' seçildi (${tpl.satirSayisi} satır, ${tpl.ondalik} ondalık). Aşağıdan satır sırasını düzenleyip Kaydet (F1) ile saklayabilirsiniz.`,
    });
  };

  // Otomatik Bağlan & Panoyu Tanı Sihirbazı
  const runAutoDetectStep = async (idx: number) => {
    const tpl = HAZIR_SERI_PORT_SABLONLARI[idx];
    if (!tpl) return;
    setAutoDetectIdx(idx);
    setAutoDetectBusy(true);
    try {
      const curPort = compiledSeriPaket.ayar.port || "COM1";
      const curBaud = compiledSeriPaket.ayar.baudRate || 9600;
      const testSablon = tpl.sablon.replace(
        /:m#[^#]+#/i,
        `:m#${curPort.toLowerCase()},${curBaud},8,none,0,none#`
      );
      await panoSeriTestNumarasiGonder(
        testSablon,
        form.seriPortYolu === "ajan" ? "ajan" : "webserial"
      );
      setSeriStatus({
        type: "info",
        text: `Test (${idx + 1}/${HAZIR_SERI_PORT_SABLONLARI.length}): '${tpl.ad}' için 1.111, 2.222, 3.333... test rakamları panoya gönderildi.`,
      });
    } catch (err: any) {
      setSeriStatus({
        type: "danger",
        text: err?.message || "Test paketi gönderilemedi. Port bağlantısını kontrol edin.",
      });
    } finally {
      setAutoDetectBusy(false);
    }
  };

  const handleStartAutoDetect = async () => {
    try {
      if ((form.seriPortYolu || "webserial") === "webserial") {
        // Önce kullanıcıdan bağlı COM/USB portunu seçtir
        await panoSeriPortSec();
      }
      await runAutoDetectStep(0);
    } catch (err: any) {
      setSeriStatus({ type: "danger", text: err?.message || "Port bağlantısı kurulamadı." });
    }
  };

  const handleConfirmAutoDetect = async () => {
    if (autoDetectIdx === null) return;
    const tpl = HAZIR_SERI_PORT_SABLONLARI[autoDetectIdx];
    if (tpl) {
      handleApplySeriPreset(tpl);
      setAutoDetectIdx(null);
      // Hemen gerçek canlı kurları da gönder
      const curPort = compiledSeriPaket.ayar.port || "COM1";
      const curBaud = compiledSeriPaket.ayar.baudRate || 9600;
      const finalSablon = tpl.sablon.replace(
        /:m#[^#]+#/i,
        `:m#${curPort.toLowerCase()},${curBaud},8,none,0,none#`
      );
      try {
        const rows = await fetchLiveRowsForSeri();
        const paket = await panoSeriPortaGonder(
          finalSablon,
          rows,
          form.seriPortYolu === "ajan" ? "ajan" : "webserial"
        );
        setSeriStatus({
          type: "success",
          text: `'${tpl.ad}' onaylandı ve canlı kurlar (${paket.satirlar.length} satır) panoya gönderildi! Kaydet (F1) ile kalıcı hale getirebilirsiniz.`,
        });
      } catch (err: any) {
        setSeriStatus({ type: "danger", text: err?.message || "Canlı kur gönderimi başarısız." });
      }
    }
  };

  const handleToggleSeriAuto = async () => {
    if (seriAutoDurum.aktif) {
      panoSeriAutoDurdur();
      setSeriStatus({ type: "info", text: "Arka plan otomatik seri port gönderimi durduruldu." });
      return;
    }
    const sablon = (form.seriPortSablon || "").trim();
    if (!sablon) {
      setSeriStatus({ type: "danger", text: "Önce bir seri port pano şablonu seçin." });
      return;
    }
    const rows = await fetchLiveRowsForSeri();
    panoSeriAutoBaslat({
      panoId: form.panoId || 0,
      panoNo: form.panoNo || "PANO",
      sablon,
      yol: form.seriPortYolu === "ajan" ? "ajan" : "webserial",
      fallbackSatirlar: rows,
      aralikSn: Math.max(2, Number(form.yenilemeAraligi) || 5),
    });
  };

  // Search filtered panos
  const filteredSearchPanos = useMemo(() => {
    if (!searchQuery) return panos;
    const q = searchQuery.toLowerCase();
    return panos.filter(
      (p) =>
        p.panoNo.toLowerCase().includes(q) ||
        p.firmaAdi.toLowerCase().includes(q) ||
        p.htmlDosyaAdi.toLowerCase().includes(q)
    );
  }, [panos, searchQuery]);

  return (
    <div className="pano-tanimi-page-container w-100 pb-3" style={{ overflowX: "hidden" }}>
      {/* 1. ERP Top Action Toolbar */}
      <ERPToolbar
        pageTitle="D- Pano Tanımı"
        pageIcon={<IconDeviceTv size={22} className="text-primary" />}
        onNew={handleNew}
        onSave={handleSave}
        onDelete={handleDelete}
        onSearch={() => setShowSearchModal(true)}
        onFirst={handleFirst}
        onPrev={handlePrev}
        onNext={handleNext}
        onLast={handleLast}
        onRefresh={loadData}
        onClear={handleNew}
        onPrint={() => window.print()}
        disabled={saving || loading}
        modeText={panos.length > 0 ? (currentIndex === 0 ? "İlk kayıt" : currentIndex === panos.length - 1 ? "Son kayıt" : `Kayıt ${currentIndex + 1} / ${panos.length}`) : "Yeni Kayıt Modu"}
        rightContent={
          <Button
            variant="success"
            size="sm"
            className="d-flex align-items-center gap-1.5 fw-semibold shadow-xs"
            onClick={() => {
              const sw = window.screen.availWidth || window.innerWidth;
              const sh = window.screen.availHeight || window.innerHeight;
              window.open(`/kur/pano?id=${form.panoId || 0}`, "_blank", `width=${sw},height=${sh},left=0,top=0,menubar=no,toolbar=no,location=no,status=no,resizable=yes`);
            }}
          >
            <IconExternalLink size={16} />
            <span>Canlı Pano Ekranı</span>
          </Button>
        }
      />

      {/* Sayfa Ortası Popup Bildirimler (ERP Toast) */}
      {alertInfo && (
        <div className="erp-toast-container">
          <Alert
            variant={alertInfo.type}
            dismissible
            onClose={() => setAlertInfo(null)}
            className="erp-toast-item d-flex align-items-center mb-0 shadow py-2 px-3 border-0"
          >
            {alertInfo.type === "success" ? (
              <IconCheck size={18} className="me-2 text-success flex-shrink-0" />
            ) : alertInfo.type === "danger" ? (
              <IconX size={18} className="me-2 text-danger flex-shrink-0" />
            ) : (
              <IconAlertTriangle size={18} className="me-2 text-warning flex-shrink-0" />
            )}
            <span style={{ fontSize: "13px" }}>{alertInfo.message}</span>
          </Alert>
        </div>
      )}

      {/* Main Screen Windows Form Container */}
      <Card className="shadow-sm border border-secondary-subtle rounded-3 w-100 overflow-hidden">
        <Card.Body className="p-3 bg-body">
          <Row className="g-3">
            {/* Left Pane: Form Parameters matching Procedure Parameters & Desktop Screenshot */}
            <Col xs={12} lg={6} xl={5} className="d-flex flex-column gap-2.5 border-end-lg pe-lg-3">
              {/* Row 1: Pano No with Lookup Button */}
              <Row className="g-2 align-items-center">
                <Col xs={12} sm={4}>
                  <Form.Label className="fw-semibold small mb-0">Pano No</Form.Label>
                </Col>
                <Col xs={12} sm={8}>
                  <InputGroup size="sm">
                    <Form.Control
                      type="text"
                      value={form.panoNo}
                      onChange={(e) => setForm({ ...form, panoNo: e.target.value })}
                      placeholder="Örn: DIKEY, PANO_01"
                      className="fw-bold font-monospace bg-white border"
                    />
                    <Button
                      variant="outline-secondary"
                      type="button"
                      onClick={() => setShowSearchModal(true)}
                      title="Pano Listesi / Pano Seç"
                      className="d-flex align-items-center justify-content-center px-2.5 bg-light border-start-0"
                      style={{ borderColor: "#ced4da" }}
                    >
                      <span className="d-inline-flex align-items-center gap-1 text-primary">
                        <IconBinoculars size={16} strokeWidth={2} />
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </span>
                    </Button>
                  </InputGroup>
                </Col>
              </Row>

              {/* Pano Tasarım Şablonu (Tema) - Dürbün İkonu ile Seçim */}
              <Row className="g-2 align-items-center">
                <Col xs={12} sm={4}>
                  <Form.Label className="fw-semibold small mb-0 d-flex align-items-center gap-1.5">
                    <IconPalette size={16} className="text-primary" />
                    <span>Pano Tasarım Şablonu (Tema)</span>
                  </Form.Label>
                </Col>
                <Col xs={12} sm={8}>
                  <InputGroup size="sm">
                    <InputGroup.Text className="p-1 bg-white border-end-0">
                      <div
                        className="d-flex rounded overflow-hidden"
                        style={{ width: "24px", height: "16px", border: "1px solid rgba(0,0,0,0.2)" }}
                        title={activeTheme.name}
                      >
                        {activeTheme.previewColors.map((c, i) => (
                          <span key={i} style={{ width: "25%", height: "100%", backgroundColor: c }} />
                        ))}
                      </div>
                    </InputGroup.Text>
                    <Form.Control
                      type="text"
                      readOnly
                      value={activeTheme.name}
                      onClick={() => setShowHtmlModal(true)}
                      placeholder="Tema / Şablon Seçiniz..."
                      className="bg-white fw-bold text-dark border-start-0"
                      style={{ cursor: "pointer" }}
                    />
                    <Button
                      variant="outline-secondary"
                      type="button"
                      onClick={() => setShowHtmlModal(true)}
                      title="Pano Tasarım Şablonu (Tema) Seç"
                      className="d-flex align-items-center justify-content-center px-2.5 bg-light border-start-0"
                      style={{ borderColor: "#ced4da" }}
                    >
                      <span className="d-inline-flex align-items-center gap-1 text-primary">
                        <IconBinoculars size={16} strokeWidth={2} />
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </span>
                    </Button>
                  </InputGroup>
                </Col>
              </Row>

              {/* Row 2: Yenileme Süresi */}
              <Row className="g-2 align-items-center">
                <Col xs={12} sm={4}>
                  <Form.Label className="fw-semibold small mb-0">Yenileme süresi</Form.Label>
                </Col>
                <Col xs={12} sm={8}>
                  <InputGroup size="sm">
                    <Form.Control
                      type="number"
                      min={1}
                      max={3600}
                      value={form.yenilemeAraligi}
                      onChange={(e) => setForm({ ...form, yenilemeAraligi: Number(e.target.value) || 5 })}
                      className="text-center fw-bold"
                    />
                    <InputGroup.Text className="bg-light fw-medium">Saniye</InputGroup.Text>
                  </InputGroup>
                </Col>
              </Row>

              {/* Panoya verilecek kur: işaretli = efektif (varsayılan, eski program gibi), işaretsiz = döviz */}
              <Row className="g-2 align-items-center">
                <Col xs={12} sm={4}>
                  <Form.Label htmlFor="pano-efektif-kur" className="fw-semibold small mb-0">Kur türü</Form.Label>
                </Col>
                <Col xs={12} sm={8}>
                  <Form.Check
                    type="checkbox"
                    id="pano-efektif-kur"
                    className="small mb-0"
                    checked={form.efektifKur !== false}
                    onChange={(e) => setForm({ ...form, efektifKur: e.target.checked })}
                    label={
                      <span>
                        <span className="fw-semibold">Efektif alış / satış</span>
                        <span className="text-muted"> — işaretsizse döviz alış / satış</span>
                      </span>
                    }
                  />
                </Col>
              </Row>

              {/* Row 3: Pano Başlığı */}
              <Row className="g-2 align-items-center">
                <Col xs={12} sm={4}>
                  <Form.Label className="fw-semibold small mb-0">Pano başlığı</Form.Label>
                </Col>
                <Col xs={12} sm={8}>
                  <Form.Control
                    type="text"
                    size="sm"
                    value={form.firmaAdi}
                    onChange={(e) => autoSaveAppearance({ firmaAdi: e.target.value })}
                    placeholder="Firma / Pano Adı Başlığı"
                    className="bg-white border"
                  />
                </Col>
              </Row>

              {/* Row 4: Para Adı Başlığı */}
              <Row className="g-2 align-items-center">
                <Col xs={12} sm={4}>
                  <Form.Label className="fw-semibold small mb-0">Para adı başlığı</Form.Label>
                </Col>
                <Col xs={12} sm={8}>
                  <Form.Control
                    type="text"
                    size="sm"
                    value={form.paraBasligi}
                    onChange={(e) => setForm({ ...form, paraBasligi: e.target.value })}
                    placeholder="Örn: DÖVİZ"
                    className="bg-white border"
                  />
                </Col>
              </Row>

              {/* Row 5: Satış Kuru Başlığı */}
              <Row className="g-2 align-items-center">
                <Col xs={12} sm={4}>
                  <Form.Label className="fw-semibold small mb-0">Satış kuru başlığı</Form.Label>
                </Col>
                <Col xs={12} sm={8}>
                  <Form.Control
                    type="text"
                    size="sm"
                    value={form.satisKuruBasligi}
                    onChange={(e) => setForm({ ...form, satisKuruBasligi: e.target.value })}
                    placeholder="Örn: WE SELL - SATIŞ"
                    className="bg-white border"
                  />
                </Col>
              </Row>

              {/* Row 6: Alış Kuru Başlığı */}
              <Row className="g-2 align-items-center">
                <Col xs={12} sm={4}>
                  <Form.Label className="fw-semibold small mb-0">Alış kuru başlığı</Form.Label>
                </Col>
                <Col xs={12} sm={8}>
                  <Form.Control
                    type="text"
                    size="sm"
                    value={form.alisKuruBasligi}
                    onChange={(e) => setForm({ ...form, alisKuruBasligi: e.target.value })}
                    placeholder="Örn: WE BUY - ALIŞ"
                    className="bg-white border"
                  />
                </Col>
              </Row>

              <hr className="my-2 border-secondary-subtle" />

              {/* Style Buttons Section (Matching Screenshot Desktop Layout) */}
              <div className="bg-light p-2.5 rounded-3 border">
                <div className="fw-semibold text-dark small mb-2 d-flex align-items-center justify-content-between">
                  <div className="d-flex align-items-center gap-1.5">
                    <IconTypography size={16} className="text-primary" />
                    <span>Yazı Tipi & Stil Özellikleri</span>
                  </div>
                  <Badge bg="info" className="px-1.5 py-0.5 text-white fw-normal" style={{ fontSize: "10px" }}>
                    Otomatik Kayıt
                  </Badge>
                </div>
                <Row className="g-2 mb-2">
                  <Col xs={12} sm={6}>
                    <Button
                      variant="outline-secondary"
                      size="sm"
                      className="w-100 py-1 text-truncate text-start d-flex align-items-center justify-content-between"
                      onClick={() => openStyleModal("baslikOzellikleri", "Başlık Özellikleri")}
                    >
                      <span className="small">Başlık özellikleri</span>
                      <IconPalette size={14} className="text-muted ms-1" />
                    </Button>
                  </Col>
                  <Col xs={12} sm={6}>
                    <Button
                      variant="outline-secondary"
                      size="sm"
                      className="w-100 py-1 text-truncate text-start d-flex align-items-center justify-content-between"
                      onClick={() => openStyleModal("satirOzellikleri", "Satır Özellikleri")}
                    >
                      <span className="small">Satır özellikleri</span>
                      <IconPalette size={14} className="text-muted ms-1" />
                    </Button>
                  </Col>
                </Row>
                <Row className="g-2">
                  <Col xs={12} sm={6}>
                    <Button
                      variant="outline-secondary"
                      size="sm"
                      className="w-100 py-1 text-truncate text-start d-flex align-items-center justify-content-between"
                      onClick={() => openStyleModal("firmaAdiOzellikleri", "Pano Başlık Özellikleri")}
                    >
                      <span className="small">Pano başlık özellikleri</span>
                      <IconPalette size={14} className="text-muted ms-1" />
                    </Button>
                  </Col>
                  <Col xs={12} sm={6}>
                    <Button
                      variant="outline-secondary"
                      size="sm"
                      className="w-100 py-1 text-truncate text-start d-flex align-items-center justify-content-between"
                      onClick={() => openStyleModal("tarihSaatOzellikleri", "Tarih Saat Özellikleri")}
                    >
                      <span className="small">Tarih saat özellikleri</span>
                      <IconPalette size={14} className="text-muted ms-1" />
                    </Button>
                  </Col>
                </Row>
              </div>

              {/* Zemin Rengi Picker (Otomatik Kayıtlı) */}
              <Row className="g-2 align-items-center">
                <Col xs={12} sm={4}>
                  <Form.Label className="fw-semibold small mb-0 d-flex align-items-center gap-1">
                    <span>Zemin rengi</span>
                  </Form.Label>
                </Col>
                <Col xs={12} sm={8} className="d-flex align-items-center gap-2 flex-wrap">
                  <Form.Control
                    type="color"
                    size="sm"
                    value={form.zeminRengi || "#000000"}
                    onChange={(e) => autoSaveAppearance({ zeminRengi: e.target.value })}
                    style={{ width: "44px", height: "32px", cursor: "pointer", padding: "2px" }}
                    className="border rounded flex-shrink-0"
                    title="Pano sayfasında anında geçerli olur ve otomatik kaydedilir"
                  />
                  <Form.Control
                    type="text"
                    size="sm"
                    value={form.zeminRengi}
                    onChange={(e) => autoSaveAppearance({ zeminRengi: e.target.value })}
                    placeholder="#000000"
                    className="font-monospace text-uppercase"
                    style={{ width: "95px" }}
                  />
                  {user?.appearance?.programBgColor && (
                    <Button
                      variant="outline-secondary"
                      size="sm"
                      onClick={() => autoSaveAppearance({ zeminRengi: user.appearance?.programBgColor || "#000000" })}
                      className="py-1 px-2 text-nowrap small border flex-shrink-0"
                      title="Kullanıcı ayarlarındaki aktif program temasının rengini aktar"
                    >
                      Tema Rengini Al
                    </Button>
                  )}
                  <div
                    className="rounded border shadow-2xs flex-grow-1"
                    style={{
                      height: "32px",
                      minWidth: "70px",
                      backgroundColor: form.zeminRengi || "#000000",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "#fff",
                      fontSize: "10px",
                      fontWeight: 600,
                    }}
                  >
                    Önizleme
                  </div>
                </Col>
              </Row>

              {/* Boşluk Sayısı */}
              <Row className="g-2 align-items-center">
                <Col xs={12} sm={4}>
                  <Form.Label className="fw-semibold small mb-0">Sola eklenecek boşluk</Form.Label>
                </Col>
                <Col xs={12} sm={8}>
                  <Form.Control
                    type="number"
                    size="sm"
                    min={0}
                    max={200}
                    value={form.boslukSayisi}
                    onChange={(e) => autoSaveAppearance({ boslukSayisi: Number(e.target.value) || 0 })}
                    className="text-center fw-bold"
                  />
                </Col>
              </Row>

              {/* Para kodu genişliği % */}
              <Row className="g-2 align-items-center">
                <Col xs={12} sm={4}>
                  <Form.Label className="fw-semibold small mb-0">Para kodu genişliği %</Form.Label>
                </Col>
                <Col xs={12} sm={8}>
                  <Form.Control
                    type="number"
                    size="sm"
                    min={10}
                    max={90}
                    value={form.kodAlaniGenisligi}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 50;
                      autoSaveAppearance({
                        kodAlaniGenisligi: val,
                        kurAlaniGenisligi: 100 - val,
                      });
                    }}
                    className="text-center fw-bold"
                  />
                </Col>
              </Row>

              {/* Kur alanı genişliği % */}
              <Row className="g-2 align-items-center">
                <Col xs={12} sm={4}>
                  <Form.Label className="fw-semibold small mb-0">Kur alanı genişliği %</Form.Label>
                </Col>
                <Col xs={12} sm={8}>
                  <Form.Control
                    type="number"
                    size="sm"
                    min={10}
                    max={90}
                    value={form.kurAlaniGenisligi}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 50;
                      autoSaveAppearance({
                        kurAlaniGenisligi: val,
                        kodAlaniGenisligi: 100 - val,
                      });
                    }}
                    className="text-center fw-bold"
                  />
                </Col>
              </Row>
            </Col>

            {/* Right Pane: Currency Table Grid */}
            <Col xs={12} lg={6} xl={7} className="d-flex flex-column gap-2.5">

              {/* Currency Satırları Grid Table Header & Buttons */}
              <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 pt-1">
                <div className="fw-bold text-dark small d-flex align-items-center gap-1.5">
                  <Badge bg="primary" pill>
                    {form.satirlar.length}
                  </Badge>
                  <span>Pano Gösterilecek Para Birimleri Listesi</span>
                </div>
                <div className="d-flex align-items-center gap-2 flex-wrap">
                  <Form.Select
                    size="sm"
                    className="py-1 px-2 small bg-white"
                    style={{ width: "170px" }}
                    value=""
                    onChange={(e) => {
                      if (e.target.value) {
                        handleAddCurrency(Number(e.target.value));
                      }
                    }}
                  >
                    <option value="">+ Para Birimi Ekle...</option>
                    {availableProducts
                      .filter((prod) => !form.satirlar.some((s) => s.paraId === prod.id))
                      .map((prod) => (
                        <option key={prod.id} value={prod.id}>
                          {prod.kod} - {prod.ad}
                        </option>
                      ))}
                  </Form.Select>
                  <Button
                    variant="outline-primary"
                    size="sm"
                    onClick={handleAddAllCurrencies}
                    className="py-1 px-2.5 text-nowrap d-flex align-items-center gap-1"
                  >
                    <IconPlus size={14} />
                    <span>Tüm Para Birimlerini Ekle</span>
                  </Button>
                </div>
              </div>

              {/* Grid Table */}
              <div className="table-responsive border rounded bg-white shadow-2xs overflow-y-auto" style={{ maxHeight: "360px" }}>
                <Table hover size="sm" className="mb-0 align-middle" data-table-type="pano-satirlar">
                  <thead className="bg-light sticky-top border-bottom">
                    <tr className="small text-muted text-nowrap">
                      <th style={{ width: "32px" }} className="text-center"></th>
                      <th style={{ width: "35px" }} className="text-center">#</th>
                      <th style={{ width: "70px" }}>Kod</th>
                      <th>Ad</th>
                      <th>Görünecek Ad</th>
                      <th style={{ width: "75px" }} className="text-center">Çarpan</th>
                      <th style={{ width: "70px" }} className="text-center">Görünür</th>
                    </tr>
                  </thead>
                  <tbody>
                    {form.satirlar.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="text-center text-muted py-4 small">
                          Henüz panoda gösterilecek para birimi eklenmedi. 'Tüm Para Birimlerini Ekle' butonunu kullanabilirsiniz.
                        </td>
                      </tr>
                    ) : (
                      form.satirlar.map((line, idx) => {
                        const isDragging = draggedIndex === idx;
                        const isDragOver = dragOverIndex === idx;
                        return (
                          <tr
                            key={`${line.paraId}-${idx}`}
                            data-row-id={String(idx)}
                            data-table-type="pano-satirlar"
                            draggable={true}
                            onDragStart={(e) => {
                              setDraggedIndex(idx);
                              e.dataTransfer.effectAllowed = "move";
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.dataTransfer.dropEffect = "move";
                              if (dragOverIndex !== idx) setDragOverIndex(idx);
                            }}
                            onDragLeave={() => {
                              if (dragOverIndex === idx) setDragOverIndex(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              handleDropRow(idx);
                            }}
                            onDragEnd={() => {
                              setDraggedIndex(null);
                              setDragOverIndex(null);
                            }}
                            className={`user-select-none ${!line.gorunur ? "bg-light opacity-50" : ""} ${
                              isDragging ? "opacity-25 bg-warning-subtle" : ""
                            } ${isDragOver ? "border-top border-3 border-primary bg-primary-subtle" : ""}`}
                            style={{ cursor: "grab" }}
                            title="Sağ tık ile silebilir, basılı tutup sürükleyerek sıralayabilirsiniz"
                          >
                            <td
                              className="text-center text-muted align-middle py-1 px-1"
                              style={{ cursor: "grab" }}
                              title="Mouse ile basılı tutarak yukarı/aşağı sürükleyip bırakabilirsiniz"
                            >
                              <IconGripVertical size={16} className="text-secondary" />
                            </td>
                            <td className="text-center fw-semibold small text-muted">{idx + 1}</td>
                            <td className="fw-bold font-monospace text-primary small">{line.kod}</td>
                            <td className="small text-truncate" style={{ maxWidth: "130px" }}>{line.ad}</td>
                            <td>
                              <Form.Control
                                type="text"
                                size="sm"
                                value={line.gorunecekAd}
                                onChange={(e) => handleUpdateLine(idx, "gorunecekAd", e.target.value)}
                                className="py-0.5 px-2 small border-secondary-subtle"
                              />
                            </td>
                            <td className="text-center">
                              <Form.Control
                                type="number"
                                inputMode="decimal"
                                data-decimal="true"
                                size="sm"
                                step="0.0001"
                                value={line.carpan}
                                onChange={(e) => handleUpdateLine(idx, "carpan", e.target.value)}
                                onKeyDown={(e) => blockNonNumericKeys(e, true)}
                                className="py-0.5 px-1 small text-center font-monospace border-secondary-subtle"
                                style={{ width: "65px" }}
                              />
                            </td>
                            <td className="text-center">
                              <FormCheck
                                type="checkbox"
                                checked={line.gorunur}
                                onChange={(e) => handleUpdateLine(idx, "gorunur", e.target.checked)}
                                className="d-inline-block"
                              />
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </Table>
              </div>

              {/* Live Preview Bar */}
              <div
                className="p-3 rounded-3 shadow-sm border mt-auto overflow-hidden text-white"
                style={{
                  backgroundColor: form.zeminRengi || "#0f172a",
                  minHeight: "110px",
                }}
              >
                <div
                  className="mb-1 text-truncate"
                  style={{
                    fontFamily: parseStyleString(form.firmaAdiOzellikleri).fontFamily,
                    fontSize: `${parseStyleString(form.firmaAdiOzellikleri).fontSize * 0.75}px`,
                    fontWeight: parseStyleString(form.firmaAdiOzellikleri).bold ? "bold" : "normal",
                    color: parseStyleString(form.firmaAdiOzellikleri).color,
                  }}
                >
                  {form.firmaAdi || "Pano Başlığı Önizleme"}
                </div>
                <div className="d-flex align-items-center justify-content-between border-top border-secondary pt-2 mt-2">
                  <span
                    style={{
                      fontFamily: parseStyleString(form.baslikOzellikleri).fontFamily,
                      fontSize: `${parseStyleString(form.baslikOzellikleri).fontSize * 0.75}px`,
                      color: parseStyleString(form.baslikOzellikleri).color,
                    }}
                  >
                    {form.paraBasligi || "DÖVİZ"}
                  </span>
                  <span
                    style={{
                      fontFamily: parseStyleString(form.baslikOzellikleri).fontFamily,
                      fontSize: `${parseStyleString(form.baslikOzellikleri).fontSize * 0.75}px`,
                      color: parseStyleString(form.baslikOzellikleri).color,
                    }}
                  >
                    {form.alisKuruBasligi || "ALIŞ"} / {form.satisKuruBasligi || "SATIŞ"}
                  </span>
                </div>
              </div>
            </Col>
          </Row>

          {/* Eski Tip RS-232 Seri Port LED Pano Protokol Ayarları */}
          <div className="mt-4 pt-3 border-top">
            <div className="p-3 bg-light rounded-3 border">
              <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2">
                <div className="d-flex align-items-center gap-2 flex-wrap">
                  <IconTerminal2 size={18} className="text-danger" />
                  <span className="fw-bold text-dark">
                    Eski Tip Seri Port LED Pano (RS-232 / COM) Kurulumu
                  </span>
                  <Badge bg={form.seriPortAktif ? "success" : "secondary"} className="small">
                    {form.seriPortAktif ? "Aktif" : "Pasif"}
                  </Badge>
                  {seriAutoDurum.aktif && (
                    <Badge bg="danger" className="small">
                      Arka Planda Otomatik Gönderiyor ({seriAutoDurum.aralikSn} sn) • #{seriAutoDurum.gonderimSayisi}
                    </Badge>
                  )}
                </div>
                <FormCheck
                  type="switch"
                  id="seri-port-aktif-switch"
                  label="Bu pano seri porttan (COM) veri alır"
                  className="fw-semibold small"
                  checked={Boolean(form.seriPortAktif)}
                  onChange={(e) => setForm({ ...form, seriPortAktif: e.target.checked })}
                />
              </div>

              {/* 1. ADIM: GÖRSEL LED PANO ŞABLON SEÇİMİ + OTOMATİK TANI */}
              <div className="mb-3">
                <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2">
                  <span className="small fw-bold text-secondary">
                    1. Pano Tipinizi Görselden Seçin (veya bilmiyorsanız "Otomatik Bağlan & Panoyu Tanı" ile deneyin)
                  </span>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={autoDetectBusy}
                    onClick={handleStartAutoDetect}
                    className="d-flex align-items-center gap-1.5 fw-semibold"
                  >
                    <IconPlugConnected size={15} />
                    <span>{autoDetectBusy ? "Panoya Test Gönderiliyor..." : "Otomatik Bağlan & Panoyu Tanı"}</span>
                  </Button>
                </div>

                {/* Otomatik Tanı / Test Sihirbazı Kutusu */}
                {autoDetectIdx !== null && HAZIR_SERI_PORT_SABLONLARI[autoDetectIdx] && (
                  <div className="p-2.5 mb-3 rounded-2 border border-primary bg-primary-subtle">
                    <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
                      <div>
                        <div className="fw-bold text-primary small">
                          Otomatik Pano Tanıma ({autoDetectIdx + 1} / {HAZIR_SERI_PORT_SABLONLARI.length}):{" "}
                          {HAZIR_SERI_PORT_SABLONLARI[autoDetectIdx].ad}
                        </div>
                        <div className="small text-dark">
                          Fiziksel LED panonuza <strong>1.111, 2.222, 3.333...</strong> test rakamları gönderildi.
                          Panoda rakamlar düzgün göründü mü?
                        </div>
                      </div>
                      <div className="d-flex align-items-center gap-2 flex-wrap">
                        <Button
                          variant="success"
                          size="sm"
                          disabled={autoDetectBusy}
                          onClick={handleConfirmAutoDetect}
                          className="fw-semibold"
                        >
                          <IconCheck size={14} className="me-1" />
                          Evet, Bu Benim Panom!
                        </Button>
                        <Button
                          variant="outline-primary"
                          size="sm"
                          disabled={autoDetectBusy}
                          onClick={() =>
                            void runAutoDetectStep((autoDetectIdx + 1) % HAZIR_SERI_PORT_SABLONLARI.length)
                          }
                        >
                          Hayır, Sonraki Şablonu Dene
                        </Button>
                        <Button
                          variant="outline-secondary"
                          size="sm"
                          onClick={() => setAutoDetectIdx(null)}
                        >
                          Kapat
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Görsel LED Pano Şablon Kartları */}
                <Row className="g-2">
                  {HAZIR_SERI_PORT_SABLONLARI.map((tpl) => {
                    const isSelected =
                      compiledSeriPaket.ayar.satirSayisi === tpl.satirSayisi &&
                      compiledSeriPaket.ayar.kurusHane === tpl.ondalik &&
                      compiledSeriPaket.ayar.ciftPaket === tpl.ciftPaket;
                    const isYatay = tpl.gorselTip === "yatay-12";
                    return (
                      <Col key={tpl.id} xs={12} sm={6} lg={4} xl={true}>
                        <div
                          onClick={() => handleApplySeriPreset(tpl)}
                          role="button"
                          className={`h-100 rounded-2 p-2 border transition-all d-flex flex-column ${
                            isSelected
                              ? "border-danger border-2 bg-white shadow-sm"
                              : "border-secondary-subtle bg-white"
                          }`}
                          style={{ cursor: "pointer" }}
                        >
                          {/* Mini Fiziksel LED Pano Önizlemesi */}
                          <div
                            className="rounded-1 p-1.5 mb-2 font-monospace"
                            style={{
                              backgroundColor: "#0a0a0c",
                              border: "1.5px solid #2a2a30",
                              minHeight: "82px",
                              fontSize: "9.5px",
                              lineHeight: 1.25,
                            }}
                          >
                            <div
                              className="text-center fw-bold mb-1"
                              style={{
                                color: "#ff2a2a",
                                letterSpacing: "2px",
                                borderBottom: "1px solid #2b1010",
                                paddingBottom: "2px",
                                textShadow: "0 0 6px rgba(255,42,42,0.8)",
                              }}
                            >
                              {isYatay ? "EXCHANGE" : "CHANGE"}
                            </div>
                            {isYatay ? (
                              <>
                                <div className="d-flex justify-content-between px-1 mb-1">
                                  <span className="text-white fw-bold">$USD</span>
                                  <span style={{ color: "#ff2e2e" }}>35.1250</span>
                                  <span className="text-white fw-bold">€EUR</span>
                                  <span style={{ color: "#ff2e2e" }}>38.4500</span>
                                </div>
                                <div className="d-flex justify-content-between px-1" style={{ fontSize: "8.5px" }}>
                                  <span className="text-light">GBP <span style={{ color: "#ff2e2e" }}>44.10</span></span>
                                  <span className="text-light">CAD <span style={{ color: "#ff2e2e" }}>25.30</span></span>
                                  <span className="text-light">SAR <span style={{ color: "#ff2e2e" }}>9.35</span></span>
                                </div>
                                <div className="d-flex justify-content-between px-1" style={{ fontSize: "8.5px" }}>
                                  <span className="text-light">CHF <span style={{ color: "#ff2e2e" }}>39.20</span></span>
                                  <span className="text-light">AUD <span style={{ color: "#ff2e2e" }}>22.80</span></span>
                                  <span className="text-light">RUB <span style={{ color: "#ff2e2e" }}>0.38</span></span>
                                </div>
                              </>
                            ) : (
                              tpl.ornekKodlar.slice(0, 4).map((kod, i) => (
                                <div key={kod + i} className="d-flex justify-content-between px-1">
                                  <span className="text-white fw-bold" style={{ width: "30px" }}>
                                    {kod}
                                  </span>
                                  <span style={{ color: "#ff2e2e", textShadow: "0 0 4px rgba(255,30,30,0.7)" }}>
                                    {tpl.ondalik === 3 ? "35.125" : "35.1250"}
                                  </span>
                                  <span style={{ color: "#ff2e2e", textShadow: "0 0 4px rgba(255,30,30,0.7)" }}>
                                    {tpl.ondalik === 3 ? "35.250" : "35.2500"}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>

                          <div className="d-flex align-items-center justify-content-between gap-1 mb-0.5">
                            <span className="fw-bold text-dark" style={{ fontSize: "12px" }}>
                              {tpl.kisaAd}
                            </span>
                            {isSelected && (
                              <Badge bg="danger" style={{ fontSize: "10px" }}>
                                Seçili
                              </Badge>
                            )}
                          </div>
                          <div className="text-muted" style={{ fontSize: "11px", lineHeight: 1.3 }}>
                            {tpl.aciklama}
                          </div>
                        </div>
                      </Col>
                    );
                  })}
                </Row>
              </div>

              {/* 2. ADIM: GÖRSEL BAĞLANTI + SATIR EŞLEŞTİRME */}
              <Row className="g-3">
                {/* Sol: Bağlantı Yolu, Port Ayarları ve Gönderim Butonları */}
                <Col lg={5}>
                  <div className="d-flex flex-column gap-2.5 p-2.5 bg-white rounded border h-100">
                    <div className="fw-bold small text-dark border-bottom pb-1">
                      2. Bağlantı ve Port Ayarları
                    </div>

                    <div>
                      <Form.Label className="small fw-semibold text-secondary mb-1">
                        Bağlantı Yolu
                      </Form.Label>
                      <div className="d-flex flex-column gap-1">
                        <FormCheck
                          type="radio"
                          id="seri-yol-webserial"
                          name="seriPortYolu"
                          className="small"
                          label={
                            <>
                              Tarayıcı (Web Serial — Chrome/Edge){" "}
                              <Badge bg={webSerialDestekliMi() ? "success" : "secondary"} className="ms-1">
                                {webSerialDestekliMi() ? "destekleniyor" : "yok"}
                              </Badge>
                            </>
                          }
                          checked={(form.seriPortYolu || "webserial") === "webserial"}
                          onChange={() => setForm({ ...form, seriPortYolu: "webserial" })}
                        />
                        <FormCheck
                          type="radio"
                          id="seri-yol-ajan"
                          name="seriPortYolu"
                          className="small"
                          label="Yerel Yazdırma Ajanı (COM Port • 127.0.0.1:9100)"
                          checked={form.seriPortYolu === "ajan"}
                          onChange={() => setForm({ ...form, seriPortYolu: "ajan" })}
                        />
                      </div>
                    </div>

                    {/* Görsel Port / Format Kutuları (Kod yazmadan ayar) */}
                    <Row className="g-2">
                      <Col xs={6}>
                        <Form.Label className="small text-secondary mb-0.5">COM Port</Form.Label>
                        <Form.Select
                          size="sm"
                          value={compiledSeriPaket.ayar.port}
                          onChange={(e) => updateSeriVisualConfig({ port: e.target.value })}
                        >
                          {Array.from({ length: 16 }, (_, i) => `COM${i + 1}`).map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </Form.Select>
                      </Col>
                      <Col xs={6}>
                        <Form.Label className="small text-secondary mb-0.5">Baud Hızı</Form.Label>
                        <Form.Select
                          size="sm"
                          value={compiledSeriPaket.ayar.baudRate}
                          onChange={(e) => updateSeriVisualConfig({ baudRate: Number(e.target.value) })}
                        >
                          {[1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                        </Form.Select>
                      </Col>
                      <Col xs={4}>
                        <Form.Label className="small text-secondary mb-0.5">Satır Sayısı</Form.Label>
                        <Form.Control
                          type="number"
                          size="sm"
                          min={1}
                          max={24}
                          value={compiledSeriPaket.ayar.satirSayisi}
                          onChange={(e) => {
                            const n = Math.max(1, Math.min(24, Number(e.target.value) || 1));
                            const nextSlots = [...activeSeriSlots];
                            while (nextSlots.length < n) nextSlots.push("");
                            updateSeriVisualConfig({
                              satirSayisi: n,
                              dovizSirasi: nextSlots.slice(0, n),
                            });
                          }}
                        />
                      </Col>
                      <Col xs={4}>
                        <Form.Label className="small text-secondary mb-0.5">Ondalık</Form.Label>
                        <Form.Select
                          size="sm"
                          value={compiledSeriPaket.ayar.kurusHane}
                          onChange={(e) => updateSeriVisualConfig({ kurusHane: Number(e.target.value) })}
                        >
                          <option value={2}>2 (35.12)</option>
                          <option value={3}>3 (35.125)</option>
                          <option value={4}>4 (35.1250)</option>
                        </Form.Select>
                      </Col>
                      <Col xs={4}>
                        <Form.Label className="small text-secondary mb-0.5">Gönderim</Form.Label>
                        <Form.Select
                          size="sm"
                          value={compiledSeriPaket.ayar.ciftPaket ? "2" : "1"}
                          onChange={(e) => updateSeriVisualConfig({ ciftPaket: e.target.value === "2" })}
                        >
                          <option value="1">1x Tek</option>
                          <option value="2">2x Çift</option>
                        </Form.Select>
                      </Col>
                    </Row>

                    <div className="d-flex align-items-center gap-3">
                      <FormCheck
                        type="checkbox"
                        id="seri-nokta-var"
                        className="small"
                        label="Nokta Gönder (:nv)"
                        checked={compiledSeriPaket.ayar.noktaVar}
                        onChange={(e) => updateSeriVisualConfig({ noktaVar: e.target.checked })}
                      />
                      <span className="small text-muted font-monospace ms-auto">
                        {compiledSeriPaket.toplamBayt} bayt / paket
                      </span>
                    </div>

                    {/* Aksiyon Butonları */}
                    <div className="d-flex flex-wrap gap-2 pt-1">
                      {(form.seriPortYolu || "webserial") === "webserial" && (
                        <Button
                          variant="outline-primary"
                          size="sm"
                          disabled={!webSerialDestekliMi()}
                          onClick={handleSeriPortSec}
                          className="d-flex align-items-center gap-1"
                        >
                          <IconPlugConnected size={15} />
                          <span>Port Seç</span>
                        </Button>
                      )}
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={seriSending}
                        onClick={handleSeriSendOnce}
                        className="d-flex align-items-center gap-1"
                      >
                        <IconSend size={15} />
                        <span>{seriSending ? "Gönderiliyor..." : "Canlı Kurları Gönder"}</span>
                      </Button>
                      <Button
                        variant={seriAutoDurum.aktif ? "outline-danger" : "success"}
                        size="sm"
                        onClick={handleToggleSeriAuto}
                        className="d-flex align-items-center gap-1"
                      >
                        {seriAutoDurum.aktif ? <IconPlayerStop size={15} /> : <IconPlayerPlay size={15} />}
                        <span>
                          {seriAutoDurum.aktif
                            ? `Durdur (${seriAutoDurum.aralikSn} sn)`
                            : `Sürekli Otomatik Gönder (${form.yenilemeAraligi || 5} sn)`}
                        </span>
                      </Button>
                    </div>

                    <div className="small text-muted" style={{ fontSize: "11px" }}>
                      <strong>Sürekli Otomatik Gönder</strong> açıkken başka sayfalara (Döviz Fişi, Kur Güncelleme vb.)
                      geçseniz bile kurlar arka planda LED panoya otomatik gönderilmeye devam eder.
                    </div>

                    {seriAutoDurum.aktif && (
                      <Alert variant={seriAutoDurum.hata ? "danger" : "success"} className="py-1.5 px-2.5 mb-0 small">
                        {seriAutoDurum.hata
                          ? `Arka Plan Hatası: ${seriAutoDurum.hata}`
                          : `Canlı (${seriAutoDurum.sonGonderimZamani || "başlıyor"}): ${seriAutoDurum.sonMesaj}`}
                      </Alert>
                    )}

                    {seriStatus && (
                      <Alert
                        variant={seriStatus.type}
                        className="py-1.5 px-2.5 mb-0 small"
                        dismissible
                        onClose={() => setSeriStatus(null)}
                      >
                        {seriStatus.text}
                      </Alert>
                    )}
                  </div>
                </Col>

                {/* Sağ: Görsel Pano Satır Sırası Eşleştirme (01..N hangi birim?) */}
                <Col lg={7}>
                  <div className="p-2.5 bg-white rounded border h-100 d-flex flex-column">
                    <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 border-bottom pb-1.5 mb-2">
                      <span className="fw-bold small text-dark">
                        3. Pano Satır Sırası (Hangi LED Satırında Hangi Birim Görünecek?)
                      </span>
                      <Button
                        variant="outline-secondary"
                        size="sm"
                        className="py-0 px-2"
                        style={{ fontSize: "11.5px" }}
                        onClick={handleFillSeriSlotsFromPano}
                      >
                        Yukarıdaki Pano Listesinden Doldur
                      </Button>
                    </div>

                    <div className="overflow-y-auto flex-grow-1" style={{ maxHeight: "265px" }}>
                      <Table size="sm" hover className="mb-0 align-middle">
                        <thead className="table-light sticky-top" style={{ fontSize: "11.5px" }}>
                          <tr>
                            <th style={{ width: "68px" }} className="text-center">LED Sıra</th>
                            <th>Para Birimi / Ürün</th>
                            <th style={{ width: "85px" }} className="text-center">Özel Kod</th>
                            <th style={{ width: "70px" }} className="text-center">Sırala</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeSeriSlots.map((slotCode, idx) => {
                            const hasProduct = availableProducts.some(
                              (p) => (p.kod || "").trim().toUpperCase() === slotCode
                            );
                            return (
                              <tr key={idx}>
                                <td className="text-center font-monospace fw-bold text-danger small">
                                  #{String(idx + 1).padStart(2, "0")}
                                </td>
                                <td>
                                  <Form.Select
                                    size="sm"
                                    value={hasProduct ? slotCode : ""}
                                    onChange={(e) => {
                                      if (e.target.value) handleUpdateSeriSlot(idx, e.target.value);
                                    }}
                                    className="py-0.5 small"
                                  >
                                    <option value="">
                                      {slotCode ? `Özel Kod: ${slotCode}` : "— Birim seçin —"}
                                    </option>
                                    {availableProducts
                                      .filter((p) => !["TL", "TRY"].includes((p.kod || "").trim().toUpperCase()))
                                      .map((p) => (
                                        <option key={p.id} value={(p.kod || "").trim().toUpperCase()}>
                                          {p.kod} — {p.ad}
                                        </option>
                                      ))}
                                  </Form.Select>
                                </td>
                                <td>
                                  <Form.Control
                                    type="text"
                                    size="sm"
                                    value={slotCode}
                                    onChange={(e) => handleUpdateSeriSlot(idx, e.target.value)}
                                    placeholder="USD"
                                    className="py-0.5 px-1.5 small font-monospace text-uppercase text-center"
                                  />
                                </td>
                                <td className="text-center">
                                  <div className="btn-group btn-group-sm">
                                    <Button
                                      variant="outline-secondary"
                                      size="sm"
                                      className="py-0 px-1"
                                      disabled={idx === 0}
                                      onClick={() => handleMoveSeriSlot(idx, -1)}
                                      title="Yukarı taşı"
                                    >
                                      <IconArrowUp size={12} />
                                    </Button>
                                    <Button
                                      variant="outline-secondary"
                                      size="sm"
                                      className="py-0 px-1"
                                      disabled={idx === activeSeriSlots.length - 1}
                                      onClick={() => handleMoveSeriSlot(idx, 1)}
                                      title="Aşağı taşı"
                                    >
                                      <IconArrowDown size={12} />
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </Table>
                    </div>

                    {/* Alt Gelişmiş Araçlar */}
                    <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 pt-2 mt-2 border-top">
                      <Button
                        variant="link"
                        size="sm"
                        className="p-0 small text-decoration-none text-secondary"
                        onClick={() => setShowRawSeriCode((v) => !v)}
                      >
                        {showRawSeriCode ? "▾ Ham Protokol Kodunu Gizle" : "▸ Gelişmiş: Ham Protokol Kodunu Düzenle"}
                      </Button>
                      <Button
                        variant="outline-secondary"
                        size="sm"
                        className="py-0.5 px-2 small"
                        onClick={async () => {
                          if (!showSeriPreview) await fetchLiveRowsForSeri();
                          setShowSeriPreview((v) => !v);
                        }}
                      >
                        {showSeriPreview ? "Önizlemeyi Gizle" : "Paket Önizleme (ASCII / HEX)"}
                      </Button>
                    </div>
                  </div>
                </Col>
              </Row>

              {/* Gelişmiş: Ham Protokol Kodu Editörü */}
              {showRawSeriCode && (
                <div className="mt-3 p-2.5 bg-white rounded border">
                  <Form.Label className="small fw-semibold text-secondary mb-1">
                    Ham Protokol Şablon Kodu (İleri Düzey / Özel Pano Komutları)
                  </Form.Label>
                  <Form.Control
                    as="textarea"
                    rows={6}
                    value={form.seriPortSablon || ""}
                    onChange={(e) => setForm({ ...form, seriPortSablon: e.target.value })}
                    placeholder={`:lz<15>:kv:nv:kr<4>\n:m#com1,9600,8,none,0,none#\n:tk<12>\n  :p#13#:p#11#:sn<2>:KA<7>:KS<7>:p#10#\n:ts\n:bs`}
                    className="font-monospace small bg-dark text-success border-secondary"
                    style={{ lineHeight: 1.45, fontSize: "12.5px" }}
                  />
                </div>
              )}

              {showSeriPreview && (
                <div className="mt-3 p-2.5 bg-white rounded border">
                  <div className="d-flex align-items-center justify-content-between mb-2">
                    <span className="small fw-bold text-dark">
                      Derlenen RS-232 Paket Önizlemesi ({compiledSeriPaket.toplamBayt} bayt)
                    </span>
                    <Button
                      size="sm"
                      variant="link"
                      className="p-0 small text-decoration-none"
                      onClick={() => void fetchLiveRowsForSeri()}
                    >
                      Canlı Kurları Yenile
                    </Button>
                  </div>
                  <div className="table-responsive" style={{ maxHeight: "220px" }}>
                    <Table size="sm" bordered hover className="mb-0 font-monospace" style={{ fontSize: "11.5px" }}>
                      <thead className="table-light sticky-top">
                        <tr>
                          <th style={{ width: "45px" }}>Sıra</th>
                          <th style={{ width: "65px" }}>Kod</th>
                          <th style={{ width: "85px" }}>Alış</th>
                          <th style={{ width: "85px" }}>Satış</th>
                          <th>ASCII Akışı</th>
                          <th>HEX Baytları</th>
                        </tr>
                      </thead>
                      <tbody>
                        {compiledSeriPaket.satirlar.map((r) => (
                          <tr key={r.siraNo}>
                            <td className="text-center">{String(r.siraNo).padStart(2, "0")}</td>
                            <td className="fw-bold text-primary">{r.kod}</td>
                            <td className="text-end">{r.alis}</td>
                            <td className="text-end">{r.satis}</td>
                            <td className="text-success text-nowrap">{r.ascii}</td>
                            <td className="text-muted text-nowrap">{r.hex}</td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Card.Body>

        {/* Footer Status Bar (Top buttons are used for all actions) */}
        <Card.Footer className="bg-light border-top py-2 px-3 d-flex align-items-center justify-content-between flex-wrap gap-2">
          <div className="d-flex align-items-center gap-2 flex-wrap">
            <span className="text-muted small fw-semibold font-monospace">
              {panos.length > 0 ? (currentIndex === 0 ? "İlk kayıt" : currentIndex === panos.length - 1 ? "Son kayıt" : `Kayıt ${currentIndex + 1} / ${panos.length}`) : "Yeni Kayıt Modu"}
            </span>
            {form.panoNo && (
              <Badge bg="secondary" className="font-monospace small">
                {form.panoNo}
              </Badge>
            )}
          </div>
          {autoSaveStatus && (
            <Badge bg="success" className="small fw-semibold py-1 px-2 d-flex align-items-center gap-1 shadow-2xs">
              <IconCheck size={13} />
              <span>{autoSaveStatus}</span>
            </Badge>
          )}
        </Card.Footer>
      </Card>

      {/* 1. Style Property Modal */}
      <Modal show={showStyleModal} onHide={() => setShowStyleModal(false)} centered>
        <Modal.Header closeButton className="bg-light py-2">
          <Modal.Title className="fs-6 fw-bold text-dark d-flex align-items-center gap-2">
            <IconPalette size={20} className="text-primary" />
            <span>{activeStyleTitle}</span>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3">
          <Form className="d-flex flex-column gap-3">
            <div>
              <Form.Label className="fw-semibold small">Font Ailesi</Form.Label>
              <div className="w-100">
                <FontSelectDropdown
                  value={tempStyle.fontFamily}
                  onChange={(fontVal) => setTempStyle({ ...tempStyle, fontFamily: fontVal })}
                />
              </div>
            </div>

            <Row className="g-2">
              <Col sm={6}>
                <Form.Label className="fw-semibold small">Font Boyutu (px)</Form.Label>
                <Form.Control
                  type="number"
                  size="sm"
                  min={8}
                  max={72}
                  value={tempStyle.fontSize}
                  onChange={(e) => setTempStyle({ ...tempStyle, fontSize: Number(e.target.value) || 16 })}
                  className="fw-bold"
                />
              </Col>
              <Col sm={6} className="d-flex align-items-end">
                <FormCheck
                  type="checkbox"
                  id="fontBoldCheck"
                  label="Kalın (Bold)"
                  checked={tempStyle.bold}
                  onChange={(e) => setTempStyle({ ...tempStyle, bold: e.target.checked })}
                  className="fw-bold small mb-2"
                />
              </Col>
            </Row>

            <Row className="g-2">
              <Col sm={6}>
                <Form.Label className="fw-semibold small">Yazı Rengi</Form.Label>
                <div className="d-flex align-items-center gap-2">
                  <Form.Control
                    type="color"
                    size="sm"
                    value={tempStyle.color || "#ffffff"}
                    onChange={(e) => setTempStyle({ ...tempStyle, color: e.target.value })}
                    style={{ width: "40px", height: "30px", padding: "1px" }}
                  />
                  <Form.Control
                    type="text"
                    size="sm"
                    value={tempStyle.color}
                    onChange={(e) => setTempStyle({ ...tempStyle, color: e.target.value })}
                    className="font-monospace text-uppercase"
                  />
                </div>
              </Col>
              <Col sm={6}>
                <Form.Label className="fw-semibold small">Arkaplan Rengi</Form.Label>
                <div className="d-flex align-items-center gap-2">
                  <Form.Control
                    type="color"
                    size="sm"
                    value={tempStyle.bgColor && tempStyle.bgColor !== "transparent" ? tempStyle.bgColor : "#000000"}
                    onChange={(e) => setTempStyle({ ...tempStyle, bgColor: e.target.value })}
                    style={{ width: "40px", height: "30px", padding: "1px" }}
                  />
                  <Form.Control
                    type="text"
                    size="sm"
                    value={tempStyle.bgColor}
                    onChange={(e) => setTempStyle({ ...tempStyle, bgColor: e.target.value })}
                    className="font-monospace text-uppercase"
                  />
                </div>
              </Col>
            </Row>

            {/* Live Style Preview Card */}
            <div className="p-3 border rounded bg-dark text-center mt-2">
              <span
                style={{
                  fontFamily: tempStyle.fontFamily,
                  fontSize: `${tempStyle.fontSize}px`,
                  fontWeight: tempStyle.bold ? "bold" : "normal",
                  color: tempStyle.color,
                  backgroundColor: tempStyle.bgColor !== "transparent" ? tempStyle.bgColor : "transparent",
                  padding: "4px 8px",
                  borderRadius: "4px",
                }}
              >
                100.00 USD - 38.50 TL / 38.65 TL
              </span>
            </div>
          </Form>
        </Modal.Body>
        <Modal.Footer className="py-2 bg-light">
          <Button variant="secondary" size="sm" onClick={() => setShowStyleModal(false)}>
            İptal
          </Button>
          <Button variant="primary" size="sm" onClick={saveStyleModal} className="fw-bold">
            Uygula
          </Button>
        </Modal.Footer>
      </Modal>

      {/* 2. Pano Search Modal (Dürbün ile Seçim - D- Vezne Tanımları gibi) */}
      <LookupModal<PanoModel>
        show={showSearchModal}
        onHide={() => setShowSearchModal(false)}
        title="Pano Tanımı Arama (Dürbün)"
        selectOnDoubleClick={true}
        searchPlaceholder="Pano No, Firma Adı veya HTML Dosya Adı ile ara..."
        items={panos}
        filterFn={(p, term) => {
          const t = term.toLowerCase();
          return (
            p.panoNo.toLowerCase().includes(t) ||
            p.firmaAdi.toLowerCase().includes(t) ||
            (p.htmlDosyaAdi ? p.htmlDosyaAdi.toLowerCase().includes(t) : false)
          );
        }}
        columns={[
          {
            header: "Pano No",
            width: "120px",
            render: (p) => <span className="badge bg-primary-subtle text-primary border font-monospace fw-bold">{p.panoNo}</span>,
          },
          {
            header: "Firma / Pano Başlığı",
            render: (p) => <span className="fw-semibold text-dark">{p.firmaAdi || "-"}</span>,
          },
          {
            header: "HTML Dosya",
            width: "140px",
            render: (p) => <span className="font-monospace text-muted small">{p.htmlDosyaAdi || "-"}</span>,
          },
          {
            header: "Yenileme",
            width: "90px",
            align: "center",
            render: (p) => <span className="font-monospace small">{p.yenilemeAraligi}s</span>,
          },
        ]}
        onSelect={(p) => {
          const originalIdx = panos.findIndex((item) => item.panoId === p.panoId);
          selectPano(p, originalIdx !== -1 ? originalIdx : 0);
        }}
      />

      {/* 3. HTML File / Theme Template Chooser Modal */}
      <Modal show={showHtmlModal} onHide={() => setShowHtmlModal(false)} centered size="lg">
        <Modal.Header closeButton className="bg-light py-2.5">
          <Modal.Title className="fs-6 fw-bold text-dark d-flex align-items-center gap-2">
            <IconPalette size={20} className="text-primary" />
            <span>Pano Tasarım Şablonu (Tema) Seçimi</span>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3" style={{ maxHeight: "72vh", overflowY: "auto" }}>
          <p className="small text-muted mb-3">
            Canlı döviz panosu (TV / vitrin ekranı) için kullanmak istediğiniz görsel tasarım şablonunu seçiniz:
          </p>
          <div className="d-flex flex-column gap-2.5">
            {PANO_TEMPLATES.filter((t) => t.category !== "classic-led").map((tmpl) => {
              const isSelected = selectedThemeId === tmpl.id;
              const isCurrentlyActive = activeTheme.id === tmpl.id;
              return (
                <Card
                  key={tmpl.id}
                  className={`border shadow-xs hover-border-primary cursor-pointer p-3 transition-all ${
                    isSelected ? "border-primary bg-primary-subtle" : "bg-white"
                  }`}
                  style={{ borderWidth: isSelected ? "2px" : "1px", cursor: "pointer" }}
                  onClick={() => {
                    setSelectedThemeId(tmpl.id);
                  }}
                  onDoubleClick={() => {
                    handleSelectTheme(tmpl);
                    setShowHtmlModal(false);
                  }}
                >
                  <div className="d-flex align-items-center justify-content-between">
                    <div className="d-flex align-items-center gap-2.5">
                      <div
                        className="d-flex rounded overflow-hidden shadow-xs flex-shrink-0"
                        style={{ width: "36px", height: "24px", border: "1px solid rgba(0,0,0,0.2)" }}
                      >
                        {tmpl.previewColors.map((c, i) => (
                          <span key={i} style={{ width: "25%", height: "100%", backgroundColor: c }} />
                        ))}
                      </div>
                      <div>
                        <div className="d-flex align-items-center gap-2 flex-wrap">
                          <span className="fw-bold text-dark">{tmpl.name}</span>
                          {tmpl.isDefault && (
                            <Badge bg="secondary-subtle" text="secondary" className="border">
                              Varsayılan
                            </Badge>
                          )}
                          {isCurrentlyActive && (
                            <Badge bg="success-subtle" text="success" className="border border-success-subtle">
                              Mevcut Tema
                            </Badge>
                          )}
                          <Badge bg={tmpl.badgeBg} text={tmpl.badgeBg === "light" ? "dark" : "white"}>
                            {tmpl.tag}
                          </Badge>
                        </div>
                        <div className="text-muted small mt-1" style={{ fontSize: "11.5px" }}>
                          {tmpl.description}
                        </div>
                      </div>
                    </div>
                    <div className="ms-2 flex-shrink-0">
                      <Button
                        variant={isSelected ? "primary" : "outline-primary"}
                        size="sm"
                        className="px-3 py-1 fw-semibold small"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectTheme(tmpl);
                          setShowHtmlModal(false);
                        }}
                      >
                        {isSelected ? "Seç (Uygula)" : "Seç"}
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* En Altta Yeni Alan: Eski Tip Klasik LED Tabelalar */}
          <div className="mt-4 pt-3 border-top">
            <div className="d-flex align-items-center justify-content-between mb-2">
              <div className="d-flex align-items-center gap-2">
                <span className="fw-bold text-dark small text-uppercase" style={{ letterSpacing: "0.04em" }}>
                  Eski Tip Klasik LED Tabelalar
                </span>
                <Badge bg="dark" className="font-monospace" style={{ fontSize: "10px" }}>
                  LED / 7-Segment
                </Badge>
              </div>
              <span className="text-muted" style={{ fontSize: "11px" }}>
                Klasik döviz bürosu ve sarrafiye LED tabela görünümleri
              </span>
            </div>
            <div className="d-flex flex-column gap-2.5">
              {PANO_TEMPLATES.filter((t) => t.category === "classic-led").map((tmpl) => {
                const isSelected = selectedThemeId === tmpl.id;
                const isCurrentlyActive = activeTheme.id === tmpl.id;
                return (
                  <Card
                    key={tmpl.id}
                    className={`border shadow-xs hover-border-primary cursor-pointer p-3 transition-all ${
                      isSelected ? "border-primary bg-primary-subtle" : "bg-light"
                    }`}
                    style={{ borderWidth: isSelected ? "2px" : "1px", cursor: "pointer" }}
                    onClick={() => {
                      setSelectedThemeId(tmpl.id);
                    }}
                    onDoubleClick={() => {
                      handleSelectTheme(tmpl);
                      setShowHtmlModal(false);
                    }}
                  >
                    <div className="d-flex align-items-center justify-content-between">
                      <div className="d-flex align-items-center gap-2.5">
                        <div
                          className="d-flex rounded overflow-hidden shadow-xs flex-shrink-0"
                          style={{ width: "36px", height: "24px", border: "1px solid rgba(0,0,0,0.35)" }}
                        >
                          {tmpl.previewColors.map((c, i) => (
                            <span key={i} style={{ width: "25%", height: "100%", backgroundColor: c }} />
                          ))}
                        </div>
                        <div>
                          <div className="d-flex align-items-center gap-2 flex-wrap">
                            <span className="fw-bold text-dark">{tmpl.name}</span>
                            {isCurrentlyActive && (
                              <Badge bg="success-subtle" text="success" className="border border-success-subtle">
                                Mevcut Tema
                              </Badge>
                            )}
                            <Badge bg={tmpl.badgeBg} text={tmpl.badgeBg === "light" || tmpl.badgeBg === "warning" ? "dark" : "white"}>
                              {tmpl.tag}
                            </Badge>
                          </div>
                          <div className="text-muted small mt-1" style={{ fontSize: "11.5px" }}>
                            {tmpl.description}
                          </div>
                        </div>
                      </div>
                      <div className="ms-2 flex-shrink-0">
                        <Button
                          variant={isSelected ? "primary" : "outline-primary"}
                          size="sm"
                          className="px-3 py-1 fw-semibold small"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectTheme(tmpl);
                            setShowHtmlModal(false);
                          }}
                        >
                          {isSelected ? "Seç (Uygula)" : "Seç"}
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        </Modal.Body>
        <Modal.Footer className="bg-light py-2 d-flex justify-content-between align-items-center">
          <span className="small text-muted">
            🖱️ Çift tıklama veya &quot;Seç&quot; butonu ile şablonu uygulayabilirsiniz.
          </span>
          <div className="d-flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => setShowHtmlModal(false)}>
              Kapat
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="fw-bold px-3"
              onClick={() => {
                const found = PANO_TEMPLATES.find((t) => t.id === selectedThemeId);
                if (found) {
                  handleSelectTheme(found);
                }
                setShowHtmlModal(false);
              }}
            >
              Seç
            </Button>
          </div>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

export default PanoTanimiPage;
