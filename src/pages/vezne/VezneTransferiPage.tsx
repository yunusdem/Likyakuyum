import React, { useState, useEffect, useCallback, useRef } from "react";
import { useKullaniciYetkisi } from "../../hooks/useKullaniciYetkisi";
import { fisGunu, yerelGun } from "../../utils/fisTarihi";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  Card,
  Row,
  Col,
  Form,
  Button,
  Table,
  Badge,
  Alert,
  InputGroup,
  Modal,
} from "react-bootstrap";
import {
  IconCash,
  IconCheck,
  IconTrash,
  IconBinoculars,
  IconArrowsExchange,
  IconPrinter,
  IconAlertTriangle,
  IconChevronDown,
  IconX,
} from "@tabler/icons-react";
import ERPToolbar from "../../components/common/ERPToolbar";
import { isCtrlNEvent } from "../../utils/keyboardShortcuts";
import LookupModal, { LookupColumn } from "../../components/common/LookupModal";
import FisDurbunModal from "../../components/common/FisDurbunModal";
import { yeniOnceKarsilastirici } from "../../utils/fisDurbunFiltre";
import { CashDeskService, VezneItem } from "../../services/cashDeskService";
import { AuthService } from "../../services/authService";
import { triggerSilentPrint } from "../../services/silentPrintService";
import { PrinterService, YaziciItem } from "../../services/printerService";
import { resolveEffectivePrinter } from "../../utils/printerResolver";
import { ProductDefinitionService, ProductItem } from "../../services/productDefinitionService";
import {
  VezneTransferiService,
  VezneTransferiModel,
  VezneTransferiListItem,
} from "../../services/vezneTransferiService";
import {
  VezneIzlemeService,
  VezneIzlemeRow,
} from "../../services/vezneIzlemeService";
import { ParaSaymaModal, ParaSaymaCurrencyItem } from "./ParaSaymaModal";
import { useAuth } from "../../context/AuthContext";
import { onlyDecimal, blockNonNumericKeys, parseDecimal, formatMiktar } from "../../utils/numericInput";
import useERPAutoFocus from "../../hooks/useERPAutoFocus";

interface VezneBakiyeDropdownProps {
  vezneId: number;
  vezneAd?: string;
  bakiyeler: { paraId: number; paraKodu: string; paraAdi: string; miktar: number }[];
  align?: "left" | "right";
}

// Vezne Bakiyelerini Açılır Tablo ile Gösteren Komponent
const VezneBakiyeDropdown: React.FC<VezneBakiyeDropdownProps> = ({
  vezneId,
  vezneAd,
  bakiyeler,
  align = "left",
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  if (!vezneId || vezneId <= 0) return null;

  // Sadece kayıtlı (sıfırdan farklı) bakiyeleri göster
  const activeBakiyeler = (bakiyeler || []).filter((b) => Number(b.miktar) !== 0);

  return (
    <div className="position-relative d-inline-block ms-1" ref={dropdownRef} style={{ zIndex: 1050 }}>
      <button
        type="button"
        className="btn btn-sm py-0 px-1.5 d-inline-flex align-items-center justify-content-center border rounded shadow-2xs bg-white text-secondary"
        style={{
          width: "30px",
          height: "30px",
          borderColor: "#cbd5e1",
        }}
        onClick={() => setIsOpen((prev) => !prev)}
        title={`${vezneAd || "Vezne"} bakiye tablosunu görüntülemek için tıklayınız`}
      >
        <IconChevronDown
          size={16}
          style={{
            transform: isOpen ? "rotate(180deg)" : "none",
            transition: "transform 0.15s ease",
            color: "#475569",
          }}
        />
      </button>

      {isOpen && (
        <div
          className="position-absolute shadow-lg border rounded bg-white overflow-hidden"
          style={{
            top: "calc(100% + 4px)",
            ...(align === "right" ? { right: 0, left: "auto" } : { left: 0, right: "auto" }),
            zIndex: 1060,
            width: "320px",
            borderColor: "#cbd5e1",
            boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.25), 0 8px 10px -6px rgba(0, 0, 0, 0.1)",
          }}
        >
          {activeBakiyeler.length === 0 ? (
            <div className="p-3 text-center text-muted small" style={{ fontSize: "12px" }}>
              Kayıtlı bakiye bulunamadı.
            </div>
          ) : (
            <div style={{ maxHeight: "360px", overflowY: "auto" }}>
              <Table hover size="sm" className="mb-0 align-middle" style={{ fontSize: "11.5px" }}>
                <thead
                  style={{
                    backgroundColor: "#bae6fd",
                    color: "#0369a1",
                    position: "sticky",
                    top: 0,
                    zIndex: 2,
                  }}
                >
                  <tr>
                    <th className="py-1.5 px-2.5 fw-bold border-bottom" style={{ backgroundColor: "#bae6fd", color: "#0369a1" }}>Kod</th>
                    <th className="py-1.5 px-2.5 fw-bold text-end border-bottom" style={{ backgroundColor: "#bae6fd", color: "#0369a1" }}>Borç bakiye</th>
                    <th className="py-1.5 px-2.5 fw-bold text-end border-bottom" style={{ backgroundColor: "#bae6fd", color: "#0369a1" }}>Alacak bakiye</th>
                  </tr>
                </thead>
                <tbody>
                  {activeBakiyeler.map((row) => {
                    const borc = Number(row.miktar) > 0 ? Number(row.miktar) : 0;
                    const alacak = Number(row.miktar) < 0 ? Math.abs(Number(row.miktar)) : 0;
                    return (
                      <tr key={row.paraId}>
                        <td className="py-1.5 px-2.5 font-monospace fw-bold text-dark">
                          {row.paraKodu}
                        </td>
                        <td className="py-1.5 px-2.5 text-end font-monospace">
                          {borc > 0 ? (
                            <span className="fw-bold text-danger">
                              {new Intl.NumberFormat("tr-TR", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              }).format(borc)}
                            </span>
                          ) : (
                            <span className="text-muted opacity-40">-</span>
                          )}
                        </td>
                        <td className="py-1.5 px-2.5 text-end font-monospace">
                          {alacak > 0 ? (
                            <span className="fw-bold text-success">
                              {new Intl.NumberFormat("tr-TR", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              }).format(alacak)}
                            </span>
                          ) : (
                            <span className="text-muted opacity-40">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface TransferGridRow {
  id: string;
  satirNo: number;
  paraId: number;
  paraKodu: string;
  paraAdi: string;
  miktar: number | string;
}

/** Dürbün listesi eskiden yeniye gösterilir; sınır aşılınca sunucunun sırasıyla (tarih, kimlik yeni→eski) en yeniler kalsın (ortak alan denetimi 19.11.2026, #36) */
const transferDurbunYeniOnce = yeniOnceKarsilastirici<VezneTransferiListItem>((t) => t.tarih, (t) => t.id);

export interface VezneTransferiPageProps {
  isModal?: boolean;
  onClose?: () => void;
  forcedMode?: "kayit" | "duzeltme";
  initialVezneId?: number;
}

export const VezneTransferiPage: React.FC<VezneTransferiPageProps> = ({
  isModal = false,
  onClose,
  forcedMode,
  initialVezneId,
}) => {
  const { user } = useAuth();
  // Tarih değiştirme yetkisi yoksa tarih alanı kilitli (docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.2; sunucu da denetler)
  const kYetki = useKullaniciYetkisi();
  const tarihYetkisi = kYetki.tarihDegistirme;
  const refNoYetkisi = kYetki.fisNoDegistirme;
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryId = isModal ? null : (searchParams.get("id") || searchParams.get("transferId"));
  const isDuzeltmeMode = forcedMode ? (forcedMode === "duzeltme") : location.pathname.includes("duzeltme");

  // Notifications
  const [notification, setNotification] = useState<{
    type: "success" | "danger" | "warning" | "info";
    message: string;
  } | null>(null);

  // Lookups
  const [vezneList, setVezneList] = useState<VezneItem[]>([]);
  const [paraList, setParaList] = useState<{ id: number; kod: string; ad: string }[]>([]);
  const [isLoadingLookups, setIsLoadingLookups] = useState<boolean>(true);

  // Modals
  const [showVerenVezneModal, setShowVerenVezneModal] = useState<boolean>(false);
  const [showParaModal, setShowParaModal] = useState<boolean>(false);
  const [paraSearchTerm, setParaSearchTerm] = useState<string>("");
  const lastFocusedKodRef = useRef<string>("");
  const [activeRowIdForPara, setActiveRowIdForPara] = useState<string | null>(null);
  const [showSearchModal, setShowSearchModal] = useState<boolean>(false);
  const [isF5Pending, setIsF5Pending] = useState<boolean>(false);
  const [showDeleteConfirmModal, setShowDeleteConfirmModal] = useState<boolean>(false);
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);
  const [showParaSayModal, setShowParaSayModal] = useState<boolean>(false);
  const [banknotCounts, setBanknotCounts] = useState<Record<string, Record<number, number>>>({});
  const [printers, setPrinters] = useState<YaziciItem[]>([]);
  const [systemPrinters, setSystemPrinters] = useState<{ name: string; isDefault?: boolean }[]>([]);
  const [selectedPrinterId, setSelectedPrinterId] = useState<string | number | null>(null);

  useEffect(() => {
    Promise.all([
      PrinterService.getYazicilar().catch(() => [] as YaziciItem[]),
      PrinterService.getSystemPrinters(user).catch(() => [] as any[]),
    ]).then(([dbList, sysList]) => {
      setPrinters(dbList);
      setSystemPrinters(sysList);

      const termUUID = PrinterService.getTerminalUUID();
      const savedTermPrinter =
        localStorage.getItem(`likya_terminal_printer_${termUUID}`) ||
        localStorage.getItem("likya_last_selected_printer") ||
        localStorage.getItem("likya_terminal_last_printer");

      let initName: string | null = null;
      if (savedTermPrinter) {
        setSelectedPrinterId(savedTermPrinter);
        initName = savedTermPrinter;
      } else if (sysList.length > 0) {
        setSelectedPrinterId(sysList[0]?.name);
        initName = sysList[0]?.name;
      } else if (dbList.length > 0) {
        setSelectedPrinterId(dbList[0]?.id);
        initName = dbList[0]?.cihazAdi || dbList[0]?.ad;
      }

      if (initName) {
        fetch("http://127.0.0.1:9100/api/set-default", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ printerName: initName }),
        }).catch(() => {});
      }
    });
  }, [user]);

  // Transfer list for search modal
  const [transferList, setTransferList] = useState<VezneTransferiListItem[]>([]);
  const [isLoadingTransferList, setIsLoadingTransferList] = useState<boolean>(false);

  // Active Transfer Form State - All default to EMPTY on new record
  const [transferId, setTransferId] = useState<number | null>(null);
  const [tarih, setTarih] = useState<string>(() => yerelGun());
  const [refNo, setRefNo] = useState<string>("");
  const [alanVezneId, setAlanVezneId] = useState<number>(0);
  const [alanVezneKod, setAlanVezneKod] = useState<string>("");
  const [alanVezneAd, setAlanVezneAd] = useState<string>("");
  const [alanVezneBakiyeler, setAlanVezneBakiyeler] = useState<
    { paraId: number; paraKodu: string; paraAdi: string; miktar: number }[]
  >([]);
  const [verenVezneId, setVerenVezneId] = useState<number>(0);
  const [verenVezneKod, setVerenVezneKod] = useState<string>("");
  const [verenVezneAd, setVerenVezneAd] = useState<string>("");
  const [verenVezneBakiyeler, setVerenVezneBakiyeler] = useState<
    { paraId: number; paraKodu: string; paraAdi: string; miktar: number }[]
  >([]);
  const [izlemeRows, setIzlemeRows] = useState<VezneIzlemeRow[]>([]);
  const [aciklama, setAciklama] = useState<string>("");
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useERPAutoFocus({ dependencies: [transferId] });

  // Alan Vezne bakiyelerini otomatik yükleme (Vezne İzleme verileri ile uyumlu)
  useEffect(() => {
    let active = true;
    if (alanVezneId && alanVezneId > 0) {
      if (izlemeRows.length > 0) {
        const bList = izlemeRows
          .map((r) => ({
            paraId: r.paraId,
            paraKodu: r.paraKodu,
            paraAdi: r.paraAdi,
            miktar: r.bakiyeler[alanVezneId] ?? 0,
          }))
          .filter((b) => b.miktar !== 0);
        setAlanVezneBakiyeler(bList);
      } else {
        VezneTransferiService.getVezneBakiyeler(alanVezneId)
          .then((b) => {
            if (active) setAlanVezneBakiyeler(b || []);
          })
          .catch(() => {
            if (active) setAlanVezneBakiyeler([]);
          });
      }
    } else {
      setAlanVezneBakiyeler([]);
    }
    return () => {
      active = false;
    };
  }, [alanVezneId, izlemeRows]);

  // Veren Vezne bakiyelerini otomatik yükleme (Vezne İzleme verileri ile uyumlu)
  useEffect(() => {
    let active = true;
    if (verenVezneId && verenVezneId > 0) {
      if (izlemeRows.length > 0) {
        const bList = izlemeRows
          .map((r) => ({
            paraId: r.paraId,
            paraKodu: r.paraKodu,
            paraAdi: r.paraAdi,
            miktar: r.bakiyeler[verenVezneId] ?? 0,
          }))
          .filter((b) => b.miktar !== 0);
        setVerenVezneBakiyeler(bList);
      } else {
        VezneTransferiService.getVezneBakiyeler(verenVezneId)
          .then((b) => {
            if (active) setVerenVezneBakiyeler(b || []);
          })
          .catch(() => {
            if (active) setVerenVezneBakiyeler([]);
          });
      }
    } else {
      setVerenVezneBakiyeler([]);
    }
    return () => {
      active = false;
    };
  }, [verenVezneId, izlemeRows]);

  // Helper: create blank row
  const createEmptyRow = (satirNo: number = 1): TransferGridRow => ({
    id: `row-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    satirNo,
    paraId: 0,
    paraKodu: "",
    paraAdi: "",
    miktar: "",
  });

  const [lines, setLines] = useState<TransferGridRow[]>([createEmptyRow(1)]);
  const [activeRowIndex, setActiveRowIndex] = useState<number>(0);
  const rowInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const verenVezneInputRef = useRef<HTMLInputElement | null>(null);

  // Helper to determine the logged-in user's assigned vezne
  const getUserVezne = useCallback(
    (list: VezneItem[]): VezneItem | undefined => {
      if (!list || list.length === 0) return undefined;
      const target = String(user?.cashierCode || "").trim().toLowerCase();
      let matched: VezneItem | undefined;
      if (target) {
        matched = list.find(
          (v) =>
            String(v.id).toLowerCase() === target ||
            v.kod.toLowerCase() === target
        );
        if (!matched && !isNaN(Number(target))) {
          const targetNum = Number(target);
          matched = list.find((v) => v.id === targetNum);
        }
      }
      if (!matched && list.length > 0) {
        matched = list[0];
      }
      return matched;
    },
    [user?.cashierCode]
  );

  // Load lookups (Vezne İzleme sayfasındaki canlı veriler ile yükle)
  const fetchIzlemeData = useCallback(async () => {
    setIsLoadingLookups(true);
    try {
      const izlemeRes = await VezneIzlemeService.getIzlemeData().catch(() => null);
      if (izlemeRes && izlemeRes.columns && izlemeRes.columns.length > 0) {
        const vCols: VezneItem[] = izlemeRes.columns.map((c) => ({
          id: c.vezneId,
          kod: c.kod,
          ad: c.ad,
        }));
        const pRows: { id: number; kod: string; ad: string }[] = (izlemeRes.rows || []).map((r) => ({
          id: r.paraId,
          kod: r.paraKodu,
          ad: r.paraAdi,
        }));
        setVezneList(vCols);
        setParaList(pRows);
        setIzlemeRows(izlemeRes.rows || []);

        if (!queryId) {
          const uv = initialVezneId
            ? vCols.find((v) => v.id === initialVezneId) || getUserVezne(vCols)
            : getUserVezne(vCols);
          if (uv) {
            setAlanVezneId(uv.id);
            setAlanVezneKod(uv.kod);
            setAlanVezneAd(uv.ad);
          }
        }
        return izlemeRes;
      } else {
        const [vezneler, paralar] = await Promise.all([
          CashDeskService.getVezneler().catch(() => []),
          ProductDefinitionService.getProducts().catch(async () => {
            const fallbackCurrencies = await CashDeskService.getCurrencies().catch(() => []);
            return fallbackCurrencies.map((c) => ({ id: c.id, kod: c.code, ad: c.name } as ProductItem));
          }),
        ]);
        setVezneList(vezneler);
        setParaList(paralar.map((p) => ({ id: p.id, kod: p.kod.trim(), ad: p.ad.trim() })));

        if (!queryId) {
          const uv = initialVezneId
            ? vezneler.find((v) => v.id === initialVezneId) || getUserVezne(vezneler)
            : getUserVezne(vezneler);
          if (uv) {
            setAlanVezneId(uv.id);
            setAlanVezneKod(uv.kod);
            setAlanVezneAd(uv.ad);
          }
        }
        return null;
      }
    } catch (err) {
      console.error("Vezne izleme verisi yükleme hatası:", err);
      return null;
    } finally {
      setIsLoadingLookups(false);
    }
  }, [queryId, getUserVezne]);

  useEffect(() => {
    fetchIzlemeData();
  }, [fetchIzlemeData]);

  // Sync Alan Vezne with logged-in user when vezneList or user becomes available
  useEffect(() => {
    if (!queryId && transferId === null && alanVezneId === 0 && vezneList.length > 0) {
      const uv = getUserVezne(vezneList);
      if (uv) {
        setAlanVezneId(uv.id);
        setAlanVezneKod(uv.kod);
        setAlanVezneAd(uv.ad);
      }
    }
  }, [queryId, transferId, alanVezneId, vezneList, getUserVezne]);

  // Sayfa ilk açılınca imleç doğrudan Veren vezne inputuna fokuslanır
  useEffect(() => {
    if (!isLoadingLookups) {
      const timer = setTimeout(() => {
        verenVezneInputRef.current?.focus();
        verenVezneInputRef.current?.select();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [isLoadingLookups]);

  // Load transfer by ID if query parameter present
  const loadTransferById = useCallback(async (id: number) => {
    try {
      const data = await VezneTransferiService.getTransferById(id);
      if (data) {
        setTransferId(data.id);
        setTarih(data.tarih);
        setRefNo(data.refNo || "");
        setAlanVezneId(data.alanVezneId);
        setAlanVezneKod(data.alanVezneKod);
        setAlanVezneAd(data.alanVezneAd);
        setVerenVezneId(data.verenVezneId);
        setVerenVezneKod(data.verenVezneKod);
        setVerenVezneAd(data.verenVezneAd);
        setAciklama(data.aciklama || "");

        if (data.satirlar && data.satirlar.length > 0) {
          setLines(
            data.satirlar.map((s, idx) => ({
              id: `row-${idx}-${s.paraId}`,
              satirNo: idx + 1,
              paraId: s.paraId,
              paraKodu: s.paraKodu,
              paraAdi: s.paraAdi,
              miktar: formatMiktar(s.miktar),
            }))
          );
        } else {
          setLines([createEmptyRow(1)]);
        }
      }
    } catch (err: any) {
      setNotification({
        type: "danger",
        message: err?.message || "Transfer kaydı yüklenemedi.",
      });
    }
  }, []);

  useEffect(() => {
    if (queryId) {
      const parsed = parseInt(queryId, 10);
      if (!isNaN(parsed) && parsed > 0) {
        loadTransferById(parsed);
      }
    }
  }, [queryId, loadTransferById]);

  // Reset / Clear form (All fields cleared, Alan Vezne reset to logged-in user's vezne)
  const resetForm = useCallback(() => {
    setTransferId(null);
    const now = new Date();
    setTarih(yerelGun(now));
    setRefNo("");

    const uv = getUserVezne(vezneList);
    if (uv) {
      setAlanVezneId(uv.id);
      setAlanVezneKod(uv.kod);
      setAlanVezneAd(uv.ad);
    } else {
      setAlanVezneId(0);
      setAlanVezneKod("");
      setAlanVezneAd("");
    }

    setVerenVezneId(0);
    setVerenVezneKod("");
    setVerenVezneAd("");
    setAciklama("");
    setLines([createEmptyRow(1)]);
    setActiveRowIndex(0);
    setNotification(null);

    setTimeout(() => {
      verenVezneInputRef.current?.focus();
      verenVezneInputRef.current?.select();
    }, 100);

    if (queryId && !isModal) {
      navigate(location.pathname, { replace: true });
    }
  }, [getUserVezne, vezneList, queryId, navigate, location.pathname]);

  const handleRefresh = useCallback(async () => {
    setIsLoadingLookups(true);
    try {
      await fetchIzlemeData();
      if (transferId) {
        await loadTransferById(transferId);
      }
    } catch (err) {
      console.error("Yenileme hatası:", err);
    } finally {
      setIsLoadingLookups(false);
    }
  }, [fetchIzlemeData, transferId, loadTransferById]);

  // Navigation handlers (|◀, ◀, ▶, ▶|)
  const handleNavigate = async (action: "first" | "prev" | "next" | "last") => {
    try {
      const nav = await VezneTransferiService.getNavigation(transferId);
      const targetId =
        action === "first"
          ? nav.firstId
          : action === "prev"
            ? nav.prevId
            : action === "next"
              ? nav.nextId
              : nav.lastId;

      if (targetId) {
        await loadTransferById(targetId);
      } else {
        setNotification({
          type: "warning",
          message:
            action === "prev" || action === "first"
              ? "İlk kayıttasınız."
              : "Son kayıttasınız.",
        });
      }
    } catch (e: any) {
      console.error("Gezinme hatası:", e);
    }
  };

  // Swap Alan and Veren vezne
  const handleSwapVezneler = () => {
    const tempId = alanVezneId;
    const tempKod = alanVezneKod;
    const tempAd = alanVezneAd;

    setAlanVezneId(verenVezneId);
    setAlanVezneKod(verenVezneKod);
    setAlanVezneAd(verenVezneAd);

    setVerenVezneId(tempId);
    setVerenVezneKod(tempKod);
    setVerenVezneAd(tempAd);
  };

  // Handle line input changes without auto-appending row (Enter on Miktar will append)
  const handleLineChange = (
    index: number,
    field: keyof TransferGridRow,
    value: any
  ) => {
    setLines((prev) => {
      const next = [...prev];
      const target = { ...next[index], [field]: value };

      if (field === "paraKodu") {
        const found = paraList.find(
          (p) => p.kod.toUpperCase() === String(value).trim().toUpperCase()
        );
        if (found) {
          target.paraId = found.id;
          target.paraAdi = found.ad;
        } else {
          target.paraId = 0;
          target.paraAdi = "";
        }
      }

      if (field === "miktar") {
        target.miktar = typeof value === "number" ? formatMiktar(value) : onlyDecimal(value);
      }

      next[index] = target;
      return next;
    });
  };

  // Miktar alanında binlik basamakları nokta (.) ve kesir kısmını virgül (,) ile biçimlendirir
  const handleLineMiktarInputChange = (
    idx: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const input = e.target;
    let rawVal = onlyDecimal(input.value);

    // Eğer nokta girilmişse ondalık virgülüne dönüştür
    if (rawVal.endsWith(".")) {
      rawVal = rawVal.slice(0, -1) + ",";
    } else if (rawVal.includes(".") && !rawVal.includes(",")) {
      const parts = rawVal.split(".");
      // Tek nokta varsa ve noktadan sonraki basamak sayısı <= 2 ise ondalık virgüle çevir
      if (parts.length === 2 && parts[1].length <= 2) {
        rawVal = `${parts[0]},${parts[1]}`;
      }
    }

    if (
      rawVal.length > 1 &&
      rawVal.startsWith("0") &&
      !rawVal.startsWith("0,") &&
      !rawVal.startsWith("0.")
    ) {
      rawVal = rawVal.replace(/^0+/, "") || "0";
    }

    const selStart = input.selectionStart ?? rawVal.length;
    const beforeCursor = rawVal.slice(0, selStart);
    const digitsBefore = (beforeCursor.match(/[0-9,]/g) || []).length;
    const isAtEnd = selStart >= rawVal.length - 1;

    const formatted = rawVal ? formatMiktar(rawVal) : "";
    handleLineChange(idx, "miktar", formatted);

    requestAnimationFrame(() => {
      if (isAtEnd) {
        input.setSelectionRange(formatted.length, formatted.length);
      } else {
        let newCursorPos = 0;
        let count = 0;
        for (let i = 0; i < formatted.length; i++) {
          if (/[0-9,]/.test(formatted[i])) count++;
          if (count === digitsBefore) {
            newCursorPos = i + 1;
            break;
          }
        }
        if (count < digitsBefore) newCursorPos = formatted.length;
        input.setSelectionRange(newCursorPos, newCursorPos);
      }
    });
  };

  const handleLineMiktarBlur = (idx: number) => {
    let val = (
      lines[idx]?.miktar !== undefined && lines[idx]?.miktar !== null
        ? String(lines[idx].miktar)
        : ""
    ).trim();
    if (val.endsWith(",")) {
      val = val.slice(0, -1);
    }
    if (val !== "") {
      handleLineChange(idx, "miktar", formatMiktar(val));
    }
  };

  const handleNumericDotKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    idx: number
  ) => {
    if (e.key === "." || e.key === "Decimal") {
      e.preventDefault();
      const input = e.currentTarget;
      const raw = input.value;
      if (!raw.includes(",")) {
        const start = input.selectionStart ?? raw.length;
        const end = input.selectionEnd ?? raw.length;
        const nextVal = raw.slice(0, start) + "," + raw.slice(end);
        const formatted = formatMiktar(nextVal);
        handleLineChange(idx, "miktar", formatted);
        requestAnimationFrame(() => {
          const commaIdx = formatted.indexOf(",");
          const pos = commaIdx !== -1 ? commaIdx + 1 : formatted.length;
          input.setSelectionRange(pos, pos);
        });
      }
    }
  };

  // Keyboard navigation across grid cells with Arrow keys & Enter
  const handleGridKeyDown = (
    e: React.KeyboardEvent<any>,
    idx: number,
    field: "kod" | "miktar"
  ) => {
    const el = e.currentTarget as HTMLInputElement;
    const len = el?.value?.length ?? 0;
    const selStart = el?.selectionStart ?? 0;
    const selEnd = el?.selectionEnd ?? 0;
    const isAtStart = selStart === 0 && selEnd === 0;
    const isAtEnd = selStart === len && selEnd === len;

    // ESC altındaki " tuşuna basınca üst satırdaki hücre değerini kopyala (Sadece tablolarda geçerli)
    if (e.key === '"' || e.key === '“' || e.key === '”' || e.key === '„' || e.key === '«' || e.key === '»' || e.key === 'é' || e.key === 'É' || e.key === '`' || e.key === '´' || e.key === '§' || e.code === "Backquote" || (e.code === "Digit2" && e.shiftKey) || e.keyCode === 222 || e.keyCode === 192) {
      e.preventDefault();
      e.stopPropagation();
      if (idx > 0) {
        const prevRow = lines[idx - 1];
        if (field === "kod") {
          const prevKod = (prevRow.paraKodu || "").trim();
          handleLineChange(idx, "paraKodu", prevKod);
        } else if (field === "miktar") {
          handleLineChange(idx, "miktar", prevRow.miktar ? formatMiktar(prevRow.miktar) : "");
        }
        setTimeout(() => {
          const input = rowInputRefs.current[`${field}-${idx}`];
          if (input) {
            input.focus();
            input.select();
          }
        }, 20);
      }
      return;
    }

    // Right Arrow: transition to next input when cursor reaches end of text
    if (e.key === "ArrowRight") {
      if (isAtEnd) {
        if (field === "kod") {
          e.preventDefault();
          const nextInput = rowInputRefs.current[`miktar-${idx}`];
          if (nextInput) {
            nextInput.focus();
            nextInput.select();
            setActiveRowIndex(idx);
          }
        } else if (field === "miktar" && idx < lines.length - 1) {
          e.preventDefault();
          const nextInput = rowInputRefs.current[`kod-${idx + 1}`];
          if (nextInput) {
            nextInput.focus();
            nextInput.select();
            setActiveRowIndex(idx + 1);
          }
        }
      }
    }
    // Left Arrow: transition to previous input when cursor reaches start of text
    else if (e.key === "ArrowLeft") {
      if (isAtStart) {
        if (field === "miktar") {
          e.preventDefault();
          const prevInput = rowInputRefs.current[`kod-${idx}`];
          if (prevInput) {
            prevInput.focus();
            prevInput.select();
            setActiveRowIndex(idx);
          }
        } else if (field === "kod" && idx > 0) {
          e.preventDefault();
          const prevInput = rowInputRefs.current[`miktar-${idx - 1}`];
          if (prevInput) {
            prevInput.focus();
            prevInput.select();
            setActiveRowIndex(idx - 1);
          }
        }
      }
    }
    // Down Arrow: transition to row below
    else if (e.key === "ArrowDown") {
      if (idx < lines.length - 1) {
        e.preventDefault();
        const targetInput = rowInputRefs.current[`${field}-${idx + 1}`];
        if (targetInput) {
          targetInput.focus();
          targetInput.select();
          setActiveRowIndex(idx + 1);
        }
      }
    }
    // Up Arrow: transition to row above
    else if (e.key === "ArrowUp") {
      if (idx > 0) {
        e.preventDefault();
        const targetInput = rowInputRefs.current[`${field}-${idx - 1}`];
        if (targetInput) {
          targetInput.focus();
          targetInput.select();
          setActiveRowIndex(idx - 1);
        }
      }
    }
    // F4 on kod cell opens Para lookup modal
    if (e.key === "F4" && field === "kod") {
      e.preventDefault();
      e.stopPropagation();
      const curLine = lines[idx];
      if (curLine) {
        setActiveRowIdForPara(curLine.id);
        setParaSearchTerm((curLine.paraKodu || "").trim());
        setShowParaModal(true);
      }
      return;
    }

    // Enter key: jump between cells or append new row at the end of Miktar
    else if (e.key === "Enter") {
      e.preventDefault();
      if (field === "kod") {
        const curLine = lines[idx];
        const rawKod = (curLine?.paraKodu || "").trim();
        const val = rawKod.toLowerCase();
        const prevVal = (lastFocusedKodRef.current || "").trim().toLowerCase();

        const focusMiktar = () => {
          const nextInput = rowInputRefs.current[`miktar-${idx}`];
          if (nextInput) {
            nextInput.focus();
            nextInput.select();
            setActiveRowIndex(idx);
          }
        };

        // Boşsa veya içerisindeki yazı değiştirilmemişse modalı açma, doğrudan Miktar'a geç
        if (!val || (curLine?.paraId > 0 && val === prevVal)) {
          focusMiktar();
          return;
        }

        // Tam eşleşme kontrolü
        const exact = paraList.find((p) => (p.kod || "").trim().toLowerCase() === val);
        if (exact) {
          setLines((prev) =>
            prev.map((r, i) =>
              i === idx ? { ...r, paraId: exact.id, paraKodu: exact.kod, paraAdi: exact.ad } : r
            )
          );
          lastFocusedKodRef.current = exact.kod;
          focusMiktar();
          return;
        }

        // Kısmî eşleşmede tek kayıt varsa otomatik seç
        const matches = paraList.filter(
          (p) =>
            (p.kod || "").toLowerCase().includes(val) ||
            (p.ad || "").toLowerCase().includes(val)
        );
        if (matches.length === 1) {
          const single = matches[0];
          setLines((prev) =>
            prev.map((r, i) =>
              i === idx ? { ...r, paraId: single.id, paraKodu: single.kod, paraAdi: single.ad } : r
            )
          );
          lastFocusedKodRef.current = single.kod;
          focusMiktar();
          return;
        }

        // Birden fazla eşleşme veya eşleşme yoksa arama modalını aç
        if (curLine) {
          setActiveRowIdForPara(curLine.id);
          setParaSearchTerm(rawKod);
          setShowParaModal(true);
        }
      } else if (field === "miktar") {
        if (idx === lines.length - 1) {
          setLines((prev) => [...prev, createEmptyRow(prev.length + 1)]);
          setTimeout(() => {
            const nextKod = rowInputRefs.current[`kod-${idx + 1}`];
            if (nextKod) {
              nextKod.focus();
              nextKod.select();
              setActiveRowIndex(idx + 1);
            }
          }, 50);
        } else {
          const nextInput = rowInputRefs.current[`kod-${idx + 1}`];
          if (nextInput) {
            nextInput.focus();
            nextInput.select();
            setActiveRowIndex(idx + 1);
          }
        }
      }
    }
  };

  const handleRemoveLine = (index: number) => {
    if (lines.length <= 1) {
      setLines([createEmptyRow(1)]);
      return;
    }
    setLines((prev) => prev.filter((_, i) => i !== index));
  };

  // Sağ tık menüsü eylemleri (Kalanı Kapat, Satırı Sil & Yeni Satır Ekle)
  useEffect(() => {
    const handleGridKapat = () => {
      setNotification({
        type: "info",
        message: "Vezne transferinde kapatılacak açık bakiye bulunmamaktadır.",
      });
    };
    const handleGridDelete = (e: any) => {
      const rowId = e.detail?.rowId;
      if (rowId !== undefined) {
        const foundIdx = lines.findIndex((l) => l.id === rowId);
        if (foundIdx !== -1) {
          handleRemoveLine(foundIdx);
        } else if (!isNaN(Number(rowId))) {
          handleRemoveLine(Number(rowId));
        }
      }
    };
    const handleGridAdd = () => {
      setLines((prev) => [...prev, createEmptyRow(prev.length + 1)]);
    };
    window.addEventListener("erp-grid-row-kapat", handleGridKapat);
    window.addEventListener("erp-grid-row-delete", handleGridDelete);
    window.addEventListener("erp-grid-row-add", handleGridAdd);
    return () => {
      window.removeEventListener("erp-grid-row-kapat", handleGridKapat);
      window.removeEventListener("erp-grid-row-delete", handleGridDelete);
      window.removeEventListener("erp-grid-row-add", handleGridAdd);
    };
  }, [lines]);

  // Bildirimlerin otomatik kapanması (1.75 sn)
  useEffect(() => {
    if (notification) {
      const timer = setTimeout(() => setNotification(null), 1750);
      return () => clearTimeout(timer);
    }
  }, [notification]);

  // Toplu Transfer (F5): Veren veznenin bakiyelerini transfer satırlarına yükler
  const executeTopluTransferForVezne = useCallback(
    async (targetVezneId: number, targetVezneAd?: string) => {
      if (!targetVezneId || targetVezneId <= 0) return;

      try {
        let bakiyeler: { paraId: number; paraKodu: string; paraAdi: string; miktar: number }[] = [];
        const izlemeRes = await VezneIzlemeService.getIzlemeData().catch(() => null);
        if (izlemeRes && izlemeRes.rows && izlemeRes.rows.length > 0) {
          setIzlemeRows(izlemeRes.rows);
          bakiyeler = izlemeRes.rows
            .map((r) => ({
              paraId: r.paraId,
              paraKodu: r.paraKodu,
              paraAdi: r.paraAdi,
              miktar: r.bakiyeler[targetVezneId] ?? 0,
            }))
            .filter((b) => b.miktar !== 0);
        }

        // Eğer izleme verisinde bakiye bulunamazsa doğrudan SQL tablosundan sorgula
        if (!bakiyeler || bakiyeler.length === 0) {
          bakiyeler = await VezneTransferiService.getVezneBakiyeler(targetVezneId);
        }

        if (!bakiyeler || bakiyeler.length === 0) {
          setNotification({
            type: "warning",
            message: `${targetVezneAd || "Veren veznede"} aktarılacak bakiye bulunamadı.`,
          });
          return;
        }

        const newLines: TransferGridRow[] = bakiyeler.map((b, idx) => ({
          id: `bakiye-row-${idx}-${b.paraId}`,
          satirNo: idx + 1,
          paraId: b.paraId,
          paraKodu: b.paraKodu,
          paraAdi: b.paraAdi,
          miktar: formatMiktar(b.miktar),
        }));

        setLines(newLines);
        setNotification({
          type: "success",
          message: `${targetVezneAd || "Veren"} veznesindeki ${bakiyeler.length} adet bakiye transfer satırlarına yüklendi.`,
        });

        setTimeout(() => {
          const firstMiktarInput = rowInputRefs.current["miktar-0"] || rowInputRefs.current["kod-0"];
          firstMiktarInput?.focus();
          firstMiktarInput?.select();
        }, 100);
      } catch (err: any) {
        console.error("Toplu transfer hatası:", err);
        setNotification({
          type: "danger",
          message: `Toplu transfer yüklenirken hata oluştu: ${err?.message || "Bilinmeyen hata"}`,
        });
      }
    },
    []
  );

  const handleTopluTransfer = useCallback(async () => {
    if (!verenVezneId || verenVezneId <= 0) {
      setIsF5Pending(true);
      setNotification({
        type: "warning",
        message: "Lütfen önce Veren Vezneyi seçiniz.",
      });
      setShowVerenVezneModal(true);
      return;
    }

    await executeTopluTransferForVezne(verenVezneId, verenVezneAd);
  }, [verenVezneId, verenVezneAd, executeTopluTransferForVezne]);

  // Para Say (F9) integration
  const paraSayCurrencies: ParaSaymaCurrencyItem[] = lines
    .filter((l) => l.paraId > 0 && l.paraKodu)
    .map((l) => ({
      paraId: l.paraId,
      kod: l.paraKodu,
      ad: l.paraAdi,
      sayilacak: typeof l.miktar === "number" ? l.miktar : parseDecimal(l.miktar),
    }));

  const handleOpenParaSay = useCallback(() => {
    setShowParaSayModal(true);
  }, []);

  const handleParaSayCountsChange = (
    newCounts: Record<string, Record<number, number>>
  ) => {
    setBanknotCounts(newCounts);
    setLines((prev) =>
      prev.map((row) => {
        const kod = row.paraKodu?.toUpperCase();
        if (kod && newCounts[kod]) {
          const total = Object.entries(newCounts[kod]).reduce(
            (sum, [kupur, adet]) => sum + Number(kupur) * Number(adet),
            0
          );
          if (total > 0) {
            return { ...row, miktar: formatMiktar(total) };
          }
        }
        return row;
      })
    );
  };

  // Save Transfer (SODVZ_VEZNE_TRANSFERI_KAYDET)
  const handleSave = useCallback(async (withPrint: boolean = false) => {
    if (!alanVezneId || alanVezneId <= 0) {
      setNotification({ type: "warning", message: "Lütfen alan vezneyi seçiniz." });
      return;
    }
    if (!verenVezneId || verenVezneId <= 0) {
      setNotification({ type: "warning", message: "Lütfen veren vezneyi seçiniz." });
      return;
    }
    if (alanVezneId === verenVezneId) {
      setNotification({
        type: "warning",
        message: "Alan vezne ile veren vezne aynı olamaz. Lütfen farklı bir vezne seçiniz.",
      });
      return;
    }

    const validLines = lines.filter((l) => {
      const val = typeof l.miktar === "number" ? l.miktar : parseDecimal(l.miktar);
      return l.paraId > 0 && !isNaN(val) && val !== 0;
    });
    if (validLines.length === 0) {
      setNotification({
        type: "warning",
        message: "Lütfen en az bir geçerli para birimi ve miktar giriniz.",
      });
      return;
    }

    setIsSaving(true);
    setNotification(null);

    try {
      const payload = {
        id: transferId,
        tarih: fisGunu(tarih, !transferId, tarihYetkisi),
        refNo: refNo.trim() || null,
        alanVezneId,
        verenVezneId,
        aciklama: aciklama.trim() || "",
        satirlar: validLines.map((l, idx) => ({
          satirNo: idx,
          paraId: l.paraId,
          paraKodu: l.paraKodu,
          paraAdi: l.paraAdi,
          miktar: typeof l.miktar === "number" ? l.miktar : parseDecimal(l.miktar),
        })),
      };

      // Veren vezne kullanıcının kendi veznesinden farklıysa veren vezneyi kullanan kullanıcılara onay gider;
      // aksi halde kullanıcı tanımlarında "Onay alınacak vezne" seçiliyse o vezneye onay gider.
      const userOwnVezneId = Number(
        user?.vezneId ?? AuthService.getUser()?.vezneId ?? getUserVezne(vezneList)?.id ?? 0
      );
      const configuredOnayVezneId = Number(
        user?.onayAlinacakVezneId ?? AuthService.getUser()?.onayAlinacakVezneId ?? 0
      );
      const configuredOnayIslemler: string[] = Array.isArray(
        (user as any)?.onayAlinacakIslemler ?? (AuthService.getUser() as any)?.onayAlinacakIslemler
      )
        ? ((user as any)?.onayAlinacakIslemler ?? (AuthService.getUser() as any)?.onayAlinacakIslemler)
        : [];
      const transferOnayGerekli =
        configuredOnayVezneId > 0 &&
        configuredOnayVezneId !== userOwnVezneId &&
        (configuredOnayIslemler.length === 0 || configuredOnayIslemler.includes("VEZNE_TRANSFER"));
      const targetOnayVezneId =
        verenVezneId > 0 && verenVezneId !== userOwnVezneId
          ? verenVezneId
          : transferOnayGerekli
          ? configuredOnayVezneId
          : 0;

      if (targetOnayVezneId > 0) {
        const talep = await VezneTransferiService.createApprovalRequest(payload, targetOnayVezneId);
        const onayVezneObj = vezneList.find((v) => Number(v.id) === targetOnayVezneId);
        const onayVezneLabel =
          talep.onayVezneAd ||
          (onayVezneObj ? `${onayVezneObj.kod} - ${onayVezneObj.ad}` : `Vezne #${targetOnayVezneId}`);

        // Kullanıcıyı kilitlemeden sadece bildirim göster; işlemlerine devam edebilsin
        if (!isDuzeltmeMode) {
          setTransferId(null);
          setTarih(yerelGun(new Date()));
          setRefNo("");
          setVerenVezneId(0);
          setVerenVezneKod("");
          setVerenVezneAd("");
          setVerenVezneBakiyeler([]);
          setAciklama("");
          setLines([createEmptyRow(1)]);
          setActiveRowIndex(0);
        }

        setNotification({
          type: "info",
          message: `Onaya gönderildi (${onayVezneLabel}). Onay veya red sonucu geldiğinde ekranda bildirilecektir.`,
        });
        return;
      }

      const saved = await VezneTransferiService.saveTransfer(payload);
      const savedRef = saved.refNo || `#${saved.id}`;

      // F10 basıldığında doğrudan vezne tanımlarındaki yazıcıdan çıktıyı çıkart
      if (withPrint) {
        try {
          const alanV = vezneList.find((v) => v.id === alanVezneId);
          const verenV = vezneList.find((v) => v.id === verenVezneId);
          const activeV = alanV || verenV || (vezneList.length > 0 ? vezneList[0] : null);
          const resolved = resolveEffectivePrinter({
            pageType: "perakende",
            tip: 1,
            vezne: activeV,
            user,
            printers,
          });

          const selectedSys = systemPrinters.find((p) => p.name.toLowerCase() === String(selectedPrinterId || "").toLowerCase());
          const selectedDb = printers.find((p) => String(p.id) === String(selectedPrinterId) || p.cihazAdi === selectedPrinterId || p.ad === selectedPrinterId);
          const pName = selectedSys?.name || selectedDb?.cihazAdi || selectedDb?.ad || (selectedPrinterId ? String(selectedPrinterId) : (resolved.printer?.cihazAdi || resolved.printer?.ad || resolved.printerName || null));

          const slipHtml = `
            <div style="font-family: monospace; padding: 6px; max-width: 78mm; font-size: 12px;">
              <div style="text-align: center; border-bottom: 1px dashed #000; padding-bottom: 6px; margin-bottom: 8px;">
                <div style="font-size: 15px; font-weight: bold;">LİKYA KUYUMCULUK</div>
                <div style="font-size: 13px; font-weight: bold; margin-top: 2px;">KASALAR ARASI TRANSFER MAKBUZU</div>
                <div style="font-size: 11px; margin-top: 4px;">Tarih: ${tarih} | Ref: ${savedRef}</div>
              </div>
              <div style="font-size: 11.5px; margin-bottom: 8px; line-height: 1.4;">
                <div><strong>Veren Vezne:</strong> ${verenVezneKod} - ${verenVezneAd}</div>
                <div><strong>Alan Vezne:</strong> ${alanVezneKod} - ${alanVezneAd}</div>
                ${aciklama ? `<div><strong>Açıklama:</strong> ${aciklama}</div>` : ""}
              </div>
              <table style="width: 100%; border-collapse: collapse; font-size: 11.5px; border-top: 1px solid #000; border-bottom: 1px solid #000; margin: 6px 0;">
                <thead>
                  <tr style="border-bottom: 1px dashed #666;">
                    <th style="text-align: left; padding: 4px 0;">Para Birimi</th>
                    <th style="text-align: right; padding: 4px 0;">Miktar</th>
                  </tr>
                </thead>
                <tbody>
                  ${validLines.map((l) => `
                    <tr>
                      <td style="padding: 3px 0;">${l.paraKodu} - ${l.paraAdi}</td>
                      <td style="text-align: right; font-weight: bold; padding: 3px 0;">${(typeof l.miktar === "number" ? l.miktar : parseDecimal(l.miktar)).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}</td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
              <div style="display: flex; justify-content: space-between; font-size: 11px; margin-top: 20px; text-align: center;">
                <div>Teslim Eden (Veren)<br/><br/>__________________</div>
                <div>Teslim Alan (Alan)<br/><br/>__________________</div>
              </div>
            </div>
          `;

          await triggerSilentPrint({
            html: slipHtml,
            printerName: pName,
            title: `Vezne_Transfer_${savedRef}`,
            isPos: true,
            allowBrowserFallback: false,
          });
        } catch (printErr: any) {
          console.debug("Transfer yazdırma hatası:", printErr);
        }
      }

      // Reset / Clear all input fields for the next transfer
      setTransferId(null);
      const now = new Date();
      setTarih(yerelGun(now));
      setRefNo("");

      const uv = getUserVezne(vezneList);
      if (uv) {
        setAlanVezneId(uv.id);
        setAlanVezneKod(uv.kod);
        setAlanVezneAd(uv.ad);
      } else {
        setAlanVezneId(0);
        setAlanVezneKod("");
        setAlanVezneAd("");
      }

      setVerenVezneId(0);
      setVerenVezneKod("");
      setVerenVezneAd("");
      setVerenVezneBakiyeler([]);
      if (uv) {
        VezneTransferiService.getVezneBakiyeler(uv.id)
          .then((b) => setAlanVezneBakiyeler(b || []))
          .catch(() => {});
      }
      await fetchIzlemeData();
      setAciklama("");
      setLines([createEmptyRow(1)]);
      setActiveRowIndex(0);

      if (queryId && !isModal) {
        navigate(location.pathname, { replace: true });
      }

      setNotification({
        type: "success",
        message: withPrint
          ? `Vezne transferi kaydedildi ve doğrudan yazıcıya iletildi! (Ref No: ${savedRef})`
          : `Vezne transferi başarıyla kaydedildi! (Ref No: ${savedRef})`,
      });
    } catch (err: any) {
      setNotification({
        type: "danger",
        message: err?.message || "Vezne transferi kaydedilemedi.",
      });
    } finally {
      setIsSaving(false);
    }
  }, [
    alanVezneId,
    verenVezneId,
    lines,
    transferId,
    tarih,
    tarihYetkisi,
    refNo,
    aciklama,
    getUserVezne,
    vezneList,
    queryId,
    navigate,
    location.pathname,
  ]);

  // Delete Transfer (SODVZ_VEZNE_TRANSFERI_SIL)
  const handleDelete = async () => {
    if (!transferId) {
      setNotification({ type: "warning", message: "Silinecek bir transfer kaydı seçili değil." });
      return;
    }

    try {
      await VezneTransferiService.deleteTransfer(transferId, true);
      setShowDeleteConfirmModal(false);
      resetForm();
      setNotification({
        type: "success",
        message: "Vezne transfer kaydı başarıyla silindi ve kasalar güncellendi.",
      });
    } catch (err: any) {
      setNotification({
        type: "danger",
        message: err?.message || "Vezne transferi silinemedi.",
      });
    }
  };

  // Search Past Transfers Modal (En eski kayıt ilk satırda, en yeni kayıt en altta - SQL sırasına göre ASC)
  // Dürbün listesini pencere kendisi sunucudan filtreli çeker (FisDurbunModal; docs/FIS_TARIH_VE_DURBUN_YOL_HARITASI.md D1–D4)
  const handleOpenSearchModal = async () => {
    setShowSearchModal(true);
  };
  const durbunTransferGetir = async (parametreler: Record<string, string | number>, limit: number): Promise<VezneTransferiListItem[]> => {
    const search = parametreler.search !== undefined ? String(parametreler.search) : undefined;
    const list = await VezneTransferiService.getTransfers({ search, limit, durbun: parametreler });
    return [...(list || [])].sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
  };

  // Keyboard shortcuts F1, F4, F5, F9, F10
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCtrlN = isCtrlNEvent(e);
      if (isCtrlN) {
        if (!isDuzeltmeMode) {
          e.preventDefault();
          e.stopPropagation();
          resetForm();
        }
        return;
      }

      const key = e.key;
      const isF1 = key === "F1" || e.code === "F1" || e.keyCode === 112;
      const isF4 = key === "F4" || e.code === "F4" || e.keyCode === 115;
      const isF5 = key === "F5" || e.code === "F5" || e.keyCode === 116;
      const isF9 = key === "F9" || e.code === "F9" || e.keyCode === 120;
      const isF10 = key === "F10" || e.code === "F10" || e.keyCode === 121;

      // Tarayıcının varsayılan F5 yenilemesini sayfa genelinde her durumda önle
      if (isF5) {
        e.preventDefault();
        e.stopPropagation();
      }

      if (isModal && e.key === "Escape" && onClose) {
        if (!showVerenVezneModal && !showParaModal && !showSearchModal && !showParaSayModal && !showPrintModal && !showDeleteConfirmModal) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
          return;
        }
      }

      if (showVerenVezneModal || showParaModal || showSearchModal || showParaSayModal || showPrintModal || showDeleteConfirmModal) {
        return;
      }

      if (isF1) {
        e.preventDefault();
        e.stopPropagation();
        handleSave();
      } else if (isF4) {
        e.preventDefault();
        e.stopPropagation();
        resetForm();
      } else if (isF5) {
        handleTopluTransfer();
      } else if (isF9) {
        e.preventDefault();
        e.stopPropagation();
        setShowPrintModal(true);
      } else if (isF10) {
        e.preventDefault();
        e.stopPropagation();
        handleSave(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [
    handleSave,
    resetForm,
    handleTopluTransfer,
    handleOpenParaSay,
    showVerenVezneModal,
    showParaModal,
    showSearchModal,
    showParaSayModal,
    showPrintModal,
    showDeleteConfirmModal,
  ]);

  // Lookup modal columns
  const vezneColumns: LookupColumn<VezneItem>[] = [
    { header: "Vezne Kodu", width: "100px", render: (item) => <strong>{item.kod}</strong> },
    { header: "Vezne Adı", render: (item) => item.ad },
  ];

  const paraColumns: LookupColumn<{ id: number; kod: string; ad: string }>[] = [
    {
      header: "Para Kodu",
      width: "100px",
      render: (item) => <Badge bg="primary">{item.kod}</Badge>,
    },
    { header: "Para Adı", render: (item) => item.ad },
  ];

  const searchColumns: LookupColumn<VezneTransferiListItem>[] = [
    {
      header: "Ref No",
      width: "110px",
      render: (item) => <strong>{item.refNo || `#${item.id}`}</strong>,
    },
    {
      header: "Tarih",
      width: "100px",
      render: (item) => new Date(item.tarih).toLocaleDateString("tr-TR"),
    },
    {
      header: "Alan Vezne",
      width: "140px",
      render: (item) => `${item.alanVezneKod} - ${item.alanVezneAd}`,
    },
    {
      header: "Veren Vezne",
      width: "140px",
      render: (item) => `${item.verenVezneKod} - ${item.verenVezneAd}`,
    },
    {
      header: "Kalem / Miktar",
      width: "120px",
      render: (item) => (
        <span className="text-end d-block">
          {item.satirSayisi} / {item.toplamMiktar.toLocaleString("tr-TR", { minimumFractionDigits: 2 })}
        </span>
      ),
    },
    { header: "Açıklama", render: (item) => item.aciklama },
  ];

  return (
    <div className="vezne-transferi-container w-100 pb-2">
      {/* Top ERP Toolbar */}
      <ERPToolbar
        disableShortcuts={true}
        hideBottomBar={true}
        onNew={isDuzeltmeMode ? undefined : resetForm}
        hideNew={isDuzeltmeMode}
        onSave={() => handleSave(false)}
        onSaveAndPrint={() => handleSave(true)}
        onSearch={isDuzeltmeMode ? handleOpenSearchModal : undefined}
        onDelete={isDuzeltmeMode && transferId ? () => setShowDeleteConfirmModal(true) : undefined}
        onFirst={() => handleNavigate("first")}
        onPrev={() => handleNavigate("prev")}
        onNext={() => handleNavigate("next")}
        onLast={() => handleNavigate("last")}
        onPrint={() => setShowPrintModal(true)}
        onRefresh={handleRefresh}
        pageTitle={isDuzeltmeMode ? "H- Vezne Transferi Düzeltme" : "G- Vezne Transferi Kayıt"}
        pageIcon={<IconCash size={20} className="text-primary" />}
        hideSearch={!isDuzeltmeMode}
        hideDelete={!isDuzeltmeMode}
        rightContent={
          <div className="d-flex align-items-center gap-2">
            <div className="d-flex align-items-center gap-1.5">
              <label className="small fw-semibold mb-0 text-secondary" style={{ fontSize: "12px" }}>
                Tarih:
              </label>
              <Form.Control
                type="date"
                size="sm"
                value={tarih}
                onChange={(e) => setTarih(e.target.value)}
                      disabled={!tarihYetkisi}
                      title={tarihYetkisi ? undefined : "Tarih değiştirme yetkiniz yok"}
                style={{ width: "128px", height: "28px", fontSize: "12px", borderColor: "#cbd5e1" }}
              />
            </div>
            {transferId ? (
              <Badge bg="secondary" className="px-2 py-1 fs-8">
                #{transferId}
              </Badge>
            ) : null}
            {isModal && onClose && (
              <Button
                variant="outline-danger"
                size="sm"
                onClick={onClose}
                className="d-flex align-items-center gap-1 fw-bold ms-1"
                style={{ height: "28px", fontSize: "11.5px" }}
                title="Pencereyi Kapat (ESC)"
              >
                <IconX size={15} /> Kapat
              </Button>
            )}
          </div>
        }
      />

      {/* Notification banner: Sağ altta beliren ve 3.5 sn sonra yok olan toast */}
      {notification && (
        <div className="erp-toast-container">
          <Alert
            variant={notification.type}
            dismissible
            onClose={() => setNotification(null)}
            className="erp-toast-item py-2 px-3 mb-0 border-0 shadow d-flex align-items-center justify-content-between small"
          >
            <span>{notification.message}</span>
          </Alert>
        </div>
      )}

      {/* 1. Üst Parametreler: Alan, Veren, Ref no, Açıklama alt alta */}
      <div
        className="border rounded-2 bg-white shadow-2xs mb-2.5 mt-1 w-100"
        style={{ borderColor: "#cbd5e1", padding: "12px 18px" }}
      >
        <div className="d-flex flex-column gap-2" style={{ maxWidth: "540px" }}>
          {/* Alan vezne */}
          <div className="d-flex align-items-center gap-2">
            <label
              className="small fw-semibold mb-0 text-nowrap"
              style={{ width: "95px", minWidth: "95px", fontSize: "12.5px", color: "#334155" }}
            >
              Alan vezne:
            </label>
            <div className="d-flex align-items-center gap-1.5 flex-grow-1">
              <Form.Control
                type="text"
                size="sm"
                readOnly
                disabled
                value={alanVezneKod}
                style={{
                  width: "90px",
                  backgroundColor: "#f1f5f9",
                  color: "#1e293b",
                  height: "28px",
                  fontSize: "12px",
                  fontWeight: 600,
                  borderColor: "#cbd5e1",
                  cursor: "not-allowed",
                }}
                title="Alan vezne giriş yapan kullanıcının veznesidir (Değiştirilemez)"
              />
              {alanVezneAd && (
                <span
                  className="text-dark small fw-semibold text-truncate"
                  style={{ maxWidth: "200px", fontSize: "12.5px" }}
                  title={alanVezneAd}
                >
                  ({alanVezneAd})
                </span>
              )}
              <VezneBakiyeDropdown
                vezneId={alanVezneId}
                vezneAd={alanVezneAd}
                bakiyeler={alanVezneBakiyeler}
                align="left"
              />
            </div>
          </div>

          {/* Veren vezne */}
          <div className="d-flex align-items-center gap-2">
            <label
              className="small fw-semibold mb-0 text-nowrap"
              style={{ width: "95px", minWidth: "95px", fontSize: "12.5px", color: "#334155" }}
            >
              Veren vezne:
            </label>
            <div className="d-flex align-items-center gap-1.5 flex-grow-1">
              <InputGroup size="sm" style={{ width: "120px", flexShrink: 0 }}>
                <Form.Control
                  ref={verenVezneInputRef}
                  type="text"
                  value={verenVezneKod}
                  onChange={(e) => {
                    const val = e.target.value;
                    setVerenVezneKod(val);
                    const found = vezneList.find(
                      (v) =>
                        v.kod.toLowerCase() === val.trim().toLowerCase() ||
                        String(v.id) === val.trim()
                    );
                    if (found) {
                      setVerenVezneId(found.id);
                      setVerenVezneAd(found.ad);
                    } else {
                      setVerenVezneId(0);
                      setVerenVezneAd("");
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (!verenVezneId) {
                        setShowVerenVezneModal(true);
                      } else {
                        const firstRowParaInput = rowInputRefs.current["kod-0"];
                        firstRowParaInput?.focus();
                        firstRowParaInput?.select();
                      }
                    } else if (e.key === "F8" || e.key === "F12") {
                      e.preventDefault();
                      setShowVerenVezneModal(true);
                    }
                  }}
                  placeholder=""
                  style={{
                    backgroundColor: "#ffffff",
                    height: "28px",
                    fontSize: "12px",
                    fontWeight: 600,
                    borderColor: "#cbd5e1",
                  }}
                />
                <Button
                  variant="outline-secondary"
                  className="px-2 py-0 d-flex align-items-center justify-content-center"
                  style={{ height: "28px", borderColor: "#cbd5e1" }}
                  onClick={() => setShowVerenVezneModal(true)}
                  title="Veren Vezne Seç (Dürbün - F8 / F12)"
                >
                  <IconBinoculars size={14} />
                </Button>
              </InputGroup>
              {verenVezneAd && (
                <span
                  className="text-dark small fw-semibold text-truncate"
                  style={{ maxWidth: "200px", fontSize: "12.5px" }}
                  title={verenVezneAd}
                >
                  ({verenVezneAd})
                </span>
              )}
              <VezneBakiyeDropdown
                vezneId={verenVezneId}
                vezneAd={verenVezneAd}
                bakiyeler={verenVezneBakiyeler}
                align="left"
              />
            </div>
          </div>

          {/* Ref no */}
          <div className="d-flex align-items-center gap-2">
            <label
              className="small fw-semibold mb-0 text-nowrap"
              style={{ width: "95px", minWidth: "95px", fontSize: "12.5px", color: "#334155" }}
            >
              Ref no:
            </label>
            <Form.Control
              type="text"
              size="sm"
              value={refNo}
              onChange={(e) => setRefNo(e.target.value)}
              readOnly={!refNoYetkisi}
              title={refNoYetkisi ? undefined : "Fiş numarası değiştirme yetkiniz yok"}
              placeholder=""
              style={{ width: "160px", height: "28px", fontSize: "12px", borderColor: "#cbd5e1" }}
            />
          </div>

          {/* Açıklama */}
          <div className="d-flex align-items-center gap-2">
            <label
              className="small fw-semibold mb-0 text-nowrap"
              style={{ width: "95px", minWidth: "95px", fontSize: "12.5px", color: "#334155" }}
            >
              Açıklama:
            </label>
            <Form.Control
              type="text"
              size="sm"
              value={aciklama}
              onChange={(e) => setAciklama(e.target.value)}
              placeholder="Transfer açıklaması..."
              style={{ width: "210px", height: "28px", fontSize: "12px", borderColor: "#cbd5e1" }}
            />
          </div>
        </div>
      </div>

      {/* 2. Transfer Kalemleri Tablosu (Üst Alandan Ayrılmış ve Daha Kısa/Kompakt) */}
      <div
        className="border rounded-2 bg-white shadow-2xs overflow-hidden mt-3"
        style={{ borderColor: "#cbd5e1", maxWidth: "650px" }}
      >
        <div className="table-responsive" style={{ minHeight: "150px", maxHeight: "300px", overflowY: "auto", backgroundColor: "#ffffff" }}>
          <Table bordered hover size="sm" className="mb-0 text-nowrap" style={{ fontSize: "12.5px" }}>
            <thead
              style={{
                backgroundColor: "#bae6fd",
                color: "#0369a1",
                position: "sticky",
                top: 0,
                zIndex: 2,
              }}
            >
              <tr>
                <th style={{ width: "130px", padding: "6px 8px", backgroundColor: "#bae6fd", color: "#0369a1" }}>Kod</th>
                <th style={{ padding: "6px 8px", backgroundColor: "#bae6fd", color: "#0369a1" }}>Para adı</th>
                <th style={{ width: "180px", padding: "6px 8px", backgroundColor: "#bae6fd", color: "#0369a1" }} className="text-end">
                  Miktar
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, idx) => (
                <tr
                  key={line.id}
                  data-row-id={line.id}
                  className={activeRowIndex === idx ? "table-active" : ""}
                  onClick={() => setActiveRowIndex(idx)}
                  onContextMenu={() => setActiveRowIndex(idx)}
                >
                  {/* Kod with quick search button */}
                  <td style={{ width: "130px", padding: "3px 4px" }}>
                    <InputGroup size="sm">
                      <Form.Control
                        type="text"
                        value={line.paraKodu}
                        onFocus={() => {
                          setActiveRowIndex(idx);
                          lastFocusedKodRef.current = (line.paraKodu || "").trim();
                        }}
                        onChange={(e) => handleLineChange(idx, "paraKodu", e.target.value)}
                        placeholder=""
                        className="fw-bold text-primary text-uppercase p-1 text-center"
                        style={{ height: "26px", fontSize: "12px" }}
                        ref={(el) => {
                          rowInputRefs.current[`kod-${idx}`] = el;
                        }}
                        onKeyDown={(e) => handleGridKeyDown(e, idx, "kod")}
                      />
                      <Button
                        variant="outline-secondary"
                        className="px-1.5 py-0 d-flex align-items-center justify-content-center"
                        style={{ height: "26px" }}
                        onClick={() => {
                          setActiveRowIdForPara(line.id);
                          setParaSearchTerm((line.paraKodu || "").trim());
                          setShowParaModal(true);
                        }}
                        title="Para Seç"
                      >
                        <IconBinoculars size={13} />
                      </Button>
                    </InputGroup>
                  </td>

                  {/* Para adı */}
                  <td style={{ padding: "4px 8px", verticalAlign: "middle" }}>
                    <span className="fw-medium text-dark">{line.paraAdi || ""}</span>
                  </td>

                  {/* Miktar */}
                  <td style={{ width: "180px", padding: "3px 4px" }}>
                    <Form.Control
                      ref={(el) => {
                        rowInputRefs.current[`miktar-${idx}`] = el;
                      }}
                      type="text"
                      inputMode="decimal"
                      data-decimal="true"
                      className="text-end fw-bold p-1"
                      style={{ height: "26px", fontSize: "13px" }}
                      value={line.miktar}
                      onChange={(e) => handleLineMiktarInputChange(idx, e as any)}
                      onBlur={() => handleLineMiktarBlur(idx)}
                      onKeyDown={(e) => {
                        blockNonNumericKeys(e, true);
                        handleNumericDotKeyDown(e as any, idx);
                        handleGridKeyDown(e, idx, "miktar");
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>

        {/* F1, F5, F9, F10 Alt Kısayol Bilgilendirme Şeridi */}
        <div
          className="d-flex align-items-center justify-content-center gap-4 py-1.5 px-3 border-top user-select-none"
          style={{
            backgroundColor: "#f8fafc",
            color: "#475569",
            fontSize: "12.5px",
            fontWeight: 600,
          }}
        >
          <span
            onClick={() => handleSave(false)}
            className="cursor-pointer hover-opacity text-decoration-none d-inline-flex align-items-center gap-1 text-primary"
            role="button"
            title="Transferi Kaydet (F1)"
          >
            F1) Kayıt
          </span>
          <span
            onClick={handleTopluTransfer}
            className="cursor-pointer hover-opacity text-decoration-none d-inline-flex align-items-center gap-1 text-success"
            role="button"
            title="Veren Veznedeki Tüm Bakiyeleri Aktar (F5)"
          >
            F5) Toplu Transfer
          </span>
          <span
            onClick={handleOpenParaSay}
            className="cursor-pointer hover-opacity text-decoration-none d-inline-flex align-items-center gap-1 text-secondary"
            role="button"
            title="Banknot Sayımı Yap (F9)"
          >
            F9) Say
          </span>
          <span
            onClick={() => handleSave(true)}
            className="cursor-pointer hover-opacity text-decoration-none d-inline-flex align-items-center gap-1 text-dark fw-bold"
            role="button"
            title="Transferi Kaydet ve Makbuzu Yazdır (F10)"
          >
            F10) Kes / Kaydet
          </span>
          <span
            onClick={resetForm}
            className="cursor-pointer hover-opacity text-decoration-none d-inline-flex align-items-center gap-1 text-success fw-bold"
            role="button"
            title="Yeni Kayıt (Ctrl+N)"
          >
            Ctrl+N) Yeni Kayıt
          </span>
        </div>
      </div>



      {/* Veren Vezne Lookup Modal */}
      <LookupModal<VezneItem>
        show={showVerenVezneModal}
        onHide={() => setShowVerenVezneModal(false)}
        title="Veren Vezne Seçiniz"
        selectOnDoubleClick={true}
        items={vezneList}
        columns={vezneColumns}
        searchPlaceholder="Vezne adı veya koduna göre ara..."
        filterFn={(item, term) =>
          item.kod.toLowerCase().includes(term.toLowerCase()) ||
          item.ad.toLowerCase().includes(term.toLowerCase())
        }
        onSelect={(item) => {
          setVerenVezneId(item.id);
          setVerenVezneKod(item.kod);
          setVerenVezneAd(item.ad);
          setShowVerenVezneModal(false);
          if (isF5Pending) {
            setIsF5Pending(false);
            executeTopluTransferForVezne(item.id, item.ad);
          }
        }}
      />

      {/* Para / Currency Lookup Modal */}
      <LookupModal<{ id: number; kod: string; ad: string }>
        show={showParaModal}
        initialSearchTerm={paraSearchTerm}
        onHide={() => setShowParaModal(false)}
        title="Döviz / Para Birimi Seçiniz"
        items={paraList}
        columns={paraColumns}
        searchPlaceholder="Para birimi veya koduna göre ara..."
        filterFn={(item, term) =>
          item.kod.toLowerCase().includes(term.toLowerCase()) ||
          item.ad.toLowerCase().includes(term.toLowerCase())
        }
        onSelect={(item) => {
          const selectedIdx = activeRowIdForPara
            ? lines.findIndex((r) => r.id === activeRowIdForPara)
            : -1;
          if (activeRowIdForPara) {
            setLines((prev) =>
              prev.map((r) =>
                r.id === activeRowIdForPara
                  ? { ...r, paraId: item.id, paraKodu: item.kod, paraAdi: item.ad }
                  : r
              )
            );
            lastFocusedKodRef.current = item.kod;
          }
          setShowParaModal(false);
          if (selectedIdx !== -1) {
            setTimeout(() => {
              const miktarEl = rowInputRefs.current[`miktar-${selectedIdx}`];
              if (miktarEl) {
                miktarEl.focus();
                miktarEl.select();
                setActiveRowIndex(selectedIdx);
              }
            }, 60);
          }
        }}
      />

      {/* Search Modal for Past Transfers */}
      <FisDurbunModal<VezneTransferiListItem>
        show={showSearchModal}
        onHide={() => setShowSearchModal(false)}
        title="Geçmiş Vezne Transferleri (Arama / Seçim)"
        getir={durbunTransferGetir}
        kesmeSirasi={transferDurbunYeniOnce}
        sunucuArama
        alanlar={{ tarih: true, vezne: true, urun: true, belgeNo: true }}
        vezneler={vezneList.map((v) => ({ deger: String(v.id), ad: `${v.kod} - ${v.ad}` }))}
        urunler={paraList.map((p) => ({ deger: String(p.id), ad: `${p.kod} - ${p.ad}` }))}
        etiketler={{ vezne: "Vezne (alan / veren)", urun: "Para birimi", belgeNo: "Ref no" }}
        columns={searchColumns}
        searchPlaceholder="Ref no, vezne adı veya açıklamaya göre ara..."
        filterFn={(item, term) =>
          item.refNo.toLowerCase().includes(term.toLowerCase()) ||
          item.alanVezneAd.toLowerCase().includes(term.toLowerCase()) ||
          item.verenVezneAd.toLowerCase().includes(term.toLowerCase()) ||
          item.aciklama.toLowerCase().includes(term.toLowerCase())
        }
        onSelect={(item) => {
          loadTransferById(item.id);
          setShowSearchModal(false);
        }}
      />

      {/* Delete Confirmation Modal */}
      <Modal
        show={showDeleteConfirmModal}
        onHide={() => setShowDeleteConfirmModal(false)}
        centered
        style={{ zIndex: 1070 }}
      >
        <Modal.Header closeButton className="bg-danger text-white py-2 px-3">
          <Modal.Title className="fs-6 d-flex align-items-center gap-2">
            <IconAlertTriangle size={18} />
            <span>Vezne Transferi Silme Onayı</span>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3 small text-center">
          <p className="mb-2">
            <strong>{refNo || `#${transferId}`}</strong> numaralı vezne transfer kaydı silinecektir.
          </p>
          <p className="mb-2 fw-semibold text-danger">Yine de silinsin mi?</p>
          <div className="alert alert-warning mb-0 py-1.5 px-2.5 small text-start">
            <strong>Dikkat:</strong> Bu işlem veritabanında kayıtlı bakiyeleri otomatik olarak tersine çevirecek (Alan vezneden eksiltip Veren vezneye iade edecek) ve işlem geri alınamayacaktır.
          </div>
        </Modal.Body>
        <Modal.Footer className="bg-light py-1.5 px-3">
          <Button variant="secondary" size="sm" onClick={() => setShowDeleteConfirmModal(false)}>
            Vazgeç
          </Button>
          <Button variant="danger" size="sm" onClick={handleDelete} className="fw-bold">
            Evet, Kaydı Sil
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Para Sayma Modal (F9) */}
      <ParaSaymaModal
        show={showParaSayModal}
        onClose={() => setShowParaSayModal(false)}
        currencies={paraSayCurrencies.length > 0 ? paraSayCurrencies : [{ kod: "USD", ad: "Amerikan Doları", sayilacak: 0 }]}
        counts={banknotCounts}
        onCountsChange={handleParaSayCountsChange}
      />

      {/* Print Slip Preview Modal (F10) */}
      {/* Print Slip Preview Modal (F9 / Toolbar) */}
      <Modal
        show={showPrintModal}
        onHide={() => setShowPrintModal(false)}
        size="lg"
        centered
        style={{ zIndex: 1070 }}
      >
        <Modal.Header closeButton className="bg-light py-2 px-3">
          <div className="d-flex align-items-center justify-content-between w-100 me-2 flex-wrap gap-2">
            <Modal.Title className="fs-6 d-flex align-items-center gap-2 mb-0">
              <IconPrinter size={18} className="text-primary" />
              <span>Vezne Transfer Fişi Önizleme & Yazdır</span>
            </Modal.Title>
            <div className="d-flex align-items-center gap-2 flex-wrap">
              <span className="text-secondary small fw-bold">Yazıcı:</span>
              <Form.Select
                size="sm"
                value={selectedPrinterId !== null && selectedPrinterId !== undefined ? String(selectedPrinterId) : ""}
                onChange={(e) => {
                  const newVal = e.target.value;
                  setSelectedPrinterId(newVal || null);
                  if (newVal) {
                    const matchedSys = systemPrinters.find((p) => p.name.toLowerCase() === newVal.toLowerCase());
                    const matchedDb = printers.find((p) => String(p.id) === newVal || p.cihazAdi === newVal || p.ad === newVal);
                    const pName = matchedSys?.name || matchedDb?.cihazAdi || matchedDb?.ad || newVal;
                    PrinterService.saveClientPrinter({ name: pName }, user?.id);
                    fetch("http://127.0.0.1:9100/api/set-default", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ printerName: pName }),
                    }).catch(() => {});
                  }
                }}
                style={{ width: "220px", fontSize: "11.5px", fontWeight: 600 }}
              >
                {systemPrinters.length > 0 && (
                  <optgroup label="🔌 Bu Bilgisayara Bağlı Yazıcılar">
                    {systemPrinters.map((p) => (
                      <option key={`sys-${p.name}`} value={p.name}>
                        {p.name} {p.isDefault ? "(Varsayılan)" : ""}
                      </option>
                    ))}
                  </optgroup>
                )}
                {printers.length > 0 && (
                  <optgroup label="🏢 Sistem / Vezne Tanımlı Yazıcılar">
                    {printers.map((p) => (
                      <option key={`db-${p.id}`} value={p.id}>
                        {p.ad || p.cihazAdi || `Yazıcı #${p.id}`} {p.kopyaSayisi ? `(${p.kopyaSayisi} Kopya)` : ""}
                      </option>
                    ))}
                  </optgroup>
                )}
                {printers.length === 0 && systemPrinters.length === 0 && (
                  <option value="">Sistem Varsayılan Yazıcısı</option>
                )}
              </Form.Select>
              <Button
                variant="outline-primary"
                size="sm"
                onClick={() => {
                  const el = document.getElementById("printable-transfer-slip");
                  if (!el) return;
                  const printWin = window.open("", "_blank", "width=850,height=900");
                  if (printWin) {
                    printWin.document.write(`
                      <!DOCTYPE html>
                      <html>
                      <head>
                        <meta charset="utf-8" />
                        <title>Vezne Transfer Fişi</title>
                        <style>
                          @page { size: 80mm auto; margin: 0; }
                          body { margin: 0; padding: 0; background: #ffffff; }
                          .pos-print-root { width: 80mm; margin: 0 auto; }
                        </style>
                      </head>
                      <body>
                        <div class="pos-print-root">${el.outerHTML}</div>
                        <script>
                          window.onload = function() {
                            window.focus();
                            window.print();
                          };
                        </script>
                      </body>
                      </html>
                    `);
                    printWin.document.close();
                  }
                }}
                className="px-2.5 fw-bold"
                title="Google Chrome / Tarayıcı Önizleme Penceresi ile Yazdır"
              >
                <IconPrinter size={14} className="me-1" />
                Tarayıcı
              </Button>
            </div>
          </div>
        </Modal.Header>
        <Modal.Body className="p-4">
          <div
            id="printable-transfer-slip"
            className="border p-4 bg-white rounded shadow-2xs font-monospace"
            style={{ fontSize: "12.5px" }}
          >
            <div className="text-center mb-3 pb-2 border-bottom">
              <h5 className="fw-bold mb-1">VEZNE TRANSFER MAKBUZU</h5>
              <div className="text-muted small">Tarih: {new Date(tarih).toLocaleDateString("tr-TR")} | Ref: {refNo || "Transfer"}</div>
            </div>

            <Row className="mb-3">
              <Col xs={6}>
                <div><strong>Veren Vezne:</strong> {verenVezneKod} - {verenVezneAd}</div>
              </Col>
              <Col xs={6}>
                <div><strong>Alan Vezne:</strong> {alanVezneKod} - {alanVezneAd}</div>
              </Col>
              <Col xs={12} className="mt-1">
                <div><strong>Açıklama:</strong> {aciklama || "-"}</div>
              </Col>
            </Row>

            <Table bordered size="sm" className="mb-3">
              <thead className="bg-light">
                <tr>
                  <th>Para Cinsi</th>
                  <th className="text-end">Miktar</th>
                </tr>
              </thead>
              <tbody>
                {lines
                  .filter((l) => l.paraId > 0 && (typeof l.miktar === "number" ? l.miktar : parseDecimal(l.miktar)) !== 0)
                  .map((l, i) => (
                    <tr key={i}>
                      <td><strong>{l.paraKodu}</strong> - {l.paraAdi}</td>
                      <td className="text-end fw-bold">
                        {(typeof l.miktar === "number" ? l.miktar : parseDecimal(l.miktar)).toLocaleString("tr-TR", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 4,
                        })}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </Table>

            <div className="d-flex justify-content-between pt-4 mt-3 border-top small text-center text-muted">
              <div>
                <div>Teslim Eden (Veren Vezne)</div>
                <div className="mt-4">_______________________</div>
              </div>
              <div>
                <div>Teslim Alan (Alan Vezne)</div>
                <div className="mt-4">_______________________</div>
              </div>
            </div>
          </div>
        </Modal.Body>
        <Modal.Footer className="bg-light py-1.5 px-3">
          <Button variant="secondary" size="sm" onClick={() => setShowPrintModal(false)}>
            Kapat
          </Button>
          <div className="d-flex gap-2">
            <Button
              variant="outline-primary"
              size="sm"
              onClick={() => {
                const el = document.getElementById("printable-transfer-slip");
                if (!el) return;
                const printWin = window.open("", "_blank", "width=850,height=900");
                if (printWin) {
                  printWin.document.write(`
                    <!DOCTYPE html>
                    <html>
                    <head>
                      <meta charset="utf-8" />
                      <title>Vezne Transfer Fişi</title>
                      <style>
                        @page { size: 80mm auto; margin: 0; }
                        body { margin: 0; padding: 0; background: #ffffff; }
                        .pos-print-root { width: 80mm; margin: 0 auto; }
                      </style>
                    </head>
                    <body>
                      <div class="pos-print-root">${el.outerHTML}</div>
                      <script>
                        window.onload = function() {
                          window.focus();
                          window.print();
                        };
                      </script>
                    </body>
                    </html>
                  `);
                  printWin.document.close();
                }
              }}
              title="Google Chrome / Tarayıcı Yazdırma Penceresi"
            >
              <IconPrinter size={14} className="me-1" />
              Tarayıcıdan Yazdır
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={async () => {
                const el = document.getElementById("printable-transfer-slip");
                if (el) {
                  const selectedSys = systemPrinters.find((p) => p.name.toLowerCase() === String(selectedPrinterId || "").toLowerCase());
                  const selectedDb = printers.find((p) => String(p.id) === String(selectedPrinterId) || p.cihazAdi === selectedPrinterId || p.ad === selectedPrinterId);
                  const pName = selectedSys?.name || selectedDb?.cihazAdi || selectedDb?.ad || (selectedPrinterId ? String(selectedPrinterId) : null);

                  const styledHtml = `<div class="belge-sablon" style="width: 80mm; max-width: 80mm; margin: 0 auto; padding: 4px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 12px; color: #000; box-sizing: border-box;">${el.innerHTML}</div>`;
                  const res = await triggerSilentPrint({
                    html: styledHtml,
                    printerName: pName,
                    title: `Vezne_Transfer_${refNo || "Fis"}`,
                    isPos: true,
                    allowBrowserFallback: false,
                  });
                  if (!res.success) {
                    const printWin = window.open("", "_blank", "width=850,height=900");
                    if (printWin) {
                      printWin.document.write(`
                        <!DOCTYPE html>
                        <html>
                        <head>
                          <meta charset="utf-8" />
                          <title>Vezne Transfer Fişi</title>
                          <style>
                            @page { size: 80mm auto; margin: 0; }
                            body { margin: 0; padding: 0; background: #ffffff; }
                            .pos-print-root { width: 80mm; margin: 0 auto; }
                          </style>
                        </head>
                        <body>
                          <div class="pos-print-root">${styledHtml}</div>
                          <script>
                            window.onload = function() {
                              window.focus();
                              window.print();
                            };
                          </script>
                        </body>
                        </html>
                      `);
                      printWin.document.close();
                    }
                  }
                }
                setShowPrintModal(false);
              }}
              className="d-flex align-items-center gap-1 fw-bold"
            >
              <IconPrinter size={16} />
              <span>Yazıcıya Gönder (Kes)</span>
            </Button>
          </div>
        </Modal.Footer>
      </Modal>

      {/* Kayıt / İşlem Sırasında Yüklenme Spinner Rozeti & Katmanı */}
      {isSaving && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(15, 23, 42, 0.55)",
            backdropFilter: "blur(3px)",
            zIndex: 9999,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            color: "#ffffff",
          }}
        >
          <div className="spinner-border text-success mb-3" style={{ width: "3.5rem", height: "3.5rem" }} role="status">
            <span className="visually-hidden">Yükleniyor...</span>
          </div>
          <h5 className="fw-bold tracking-wide text-white mb-1">Vezne Transferi Kaydediliyor...</h5>
          <p className="small text-white-50 mb-0">Bakiyeler vezneler arasında aktarılıyor, lütfen bekleyiniz.</p>
        </div>
      )}
    </div>
  );
};

export default VezneTransferiPage;
