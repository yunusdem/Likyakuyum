import React, { useState, useEffect, useRef, useCallback } from "react";
import { Form, Button, InputGroup } from "react-bootstrap";
import { IconCalculator, IconX, IconCheck, IconBinoculars, IconGripHorizontal } from "@tabler/icons-react";
import { ParaItem } from "./DovizFisiPage";
import LookupModal, { LookupColumn } from "../../components/common/LookupModal";
import { parseDecimal, formatMiktar, parseKur } from "../../utils/numericInput";

interface TlHesabiModalProps {
  show: boolean;
  onClose: () => void;
  paralar: ParaItem[];
  tip: number; // 0: Alış, 1: Satış
  kurTuru: number; // 0: Efektif, 1: Döviz
  resolveCurrencyRate: (para: ParaItem, currentTip: number, currentKurTuru: number) => number;
  onApply: (data: {
    para: ParaItem;
    miktar: number;
    kur: number;
    tutar: number;
  }) => void;
  kurKurusSayisi?: number;
  dovizKurusSayisi?: number;
  tlKurusSayisi?: number;
  initialParaKod?: string;
  initialKur?: string | number;
}

export const TlHesabiModal: React.FC<TlHesabiModalProps> = ({
  show,
  onClose,
  paralar,
  tip,
  kurTuru,
  resolveCurrencyRate,
  onApply,
  kurKurusSayisi = 6,
  dovizKurusSayisi = 2,
  tlKurusSayisi = 2,
  initialParaKod,
  initialKur,
}) => {
  const [tlMiktariStr, setTlMiktariStr] = useState<string>("0");
  const [selectedParaKod, setSelectedParaKod] = useState<string>("USD");
  const [kurStr, setKurStr] = useState<string>("1.000000");
  const [showParaLookup, setShowParaLookup] = useState<boolean>(false);
  const [paraSearchTerm, setParaSearchTerm] = useState<string>("");
  const hasEditedParaRef = useRef<boolean>(false);

  // Sürüklenebilir konum (ilk açılışta sayfa ortasında, tablonun altında açılır)
  const MODAL_WIDTH = 332;
  const getInitialPos = useCallback(() => {
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const centeredX = Math.max(12, Math.round((vw - MODAL_WIDTH) / 2));
    const estHeight = 275;
    let targetY = Math.max(120, Math.min(vh - estHeight - 16, Math.round(vh * 0.54)));
    if (typeof document !== "undefined") {
      const tableEl = document.querySelector(".table-responsive") || document.querySelector("table");
      if (tableEl) {
        const rect = tableEl.getBoundingClientRect();
        if (rect.bottom > 120) {
          targetY = Math.min(Math.max(120, Math.round(rect.bottom + 12)), Math.max(12, vh - estHeight - 16));
        }
      }
    }
    return { x: centeredX, y: targetY };
  }, []);

  const [pos, setPos] = useState<{ x: number; y: number }>(() => getInitialPos());
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const panelRef = useRef<HTMLDivElement | null>(null);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Kapatma butonuna tıklandıysa sürükleme başlatma
    if ((e.target as HTMLElement)?.closest("button")) return;
    e.preventDefault();
    dragOffsetRef.current = {
      dx: e.clientX - pos.x,
      dy: e.clientY - pos.y,
    };
    setIsDragging(true);
  };

  useEffect(() => {
    if (!isDragging) return;
    const handlePointerMove = (e: PointerEvent) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const panelW = panelRef.current?.offsetWidth || MODAL_WIDTH;
      const panelH = panelRef.current?.offsetHeight || 260;
      const nextX = Math.min(Math.max(8, e.clientX - dragOffsetRef.current.dx), Math.max(8, vw - panelW - 8));
      const nextY = Math.min(Math.max(8, e.clientY - dragOffsetRef.current.dy), Math.max(8, vh - Math.min(panelH, 60) - 8));
      setPos({ x: nextX, y: nextY });
    };
    const handlePointerUp = () => setIsDragging(false);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [isDragging]);

  const selectableParalar = paralar.filter((p) => {
    const k = (p.kod || "").toUpperCase().trim();
    return k !== "TL" && k !== "TRY" && k !== "TRL";
  });

  const tlInputRef = useRef<HTMLInputElement | null>(null);
  const dovizKodInputRef = useRef<HTMLInputElement | null>(null);
  const kurInputRef = useRef<HTMLInputElement | null>(null);
  const tamamBtnRef = useRef<HTMLButtonElement | null>(null);

  // Modal açıldığında varsayılan para ve kur hazırla, sayfa ortası / tablo altına al, TL miktarı inputuna odaklan
  useEffect(() => {
    if (show) {
      setPos(getInitialPos());
      setTlMiktariStr("0");
      setParaSearchTerm("");
      hasEditedParaRef.current = false;
      const rowPara = (initialParaKod && initialParaKod.trim())
        ? paralar.find((p) => p.kod.toUpperCase() === initialParaKod.trim().toUpperCase())
        : null;

      const initialPara =
        rowPara ||
        paralar.find((p) => p.kod.toUpperCase() === "USD") ||
        paralar.find((p) => p.kod.toUpperCase() !== "TL" && p.kod.toUpperCase() !== "TRY") ||
        paralar[0];

      if (initialPara) {
        setSelectedParaKod(initialPara.kod);
        let rate = 0;
        const kurInputVal = initialKur !== undefined && initialKur !== null ? String(initialKur) : "";
        if (rowPara && kurInputVal && parseKur(kurInputVal) > 0) {
          rate = parseKur(kurInputVal);
        } else {
          rate = resolveCurrencyRate(initialPara, tip, kurTuru);
        }
        setKurStr(rate > 0 ? rate.toFixed(kurKurusSayisi) : "1.000000");
      }

      setTimeout(() => {
        if (tlInputRef.current) {
          tlInputRef.current.focus();
          tlInputRef.current.select();
        }
      }, 100);
    }
  }, [show, paralar, tip, kurTuru, resolveCurrencyRate, kurKurusSayisi, initialParaKod, initialKur]);

  const selectedPara = paralar.find(
    (p) => p.kod.toUpperCase() === selectedParaKod.toUpperCase().trim()
  );

  // Para cinsi değiştiğinde kuru güncelle ve sonraki inputa (Kur) geç
  const handleParaSelect = (para: ParaItem) => {
    setSelectedParaKod(para.kod);
    hasEditedParaRef.current = false;
    const rate = resolveCurrencyRate(para, tip, kurTuru);
    setKurStr(rate > 0 ? rate.toFixed(kurKurusSayisi) : "1.000000");
    setShowParaLookup(false);
    setTimeout(() => {
      kurInputRef.current?.focus();
      kurInputRef.current?.select();
    }, 60);
  };

  const tlMiktariNum = parseDecimal(tlMiktariStr);
  const kurNum = parseKur(kurStr);

  // Formül: Miktar = TL Miktarı / Kur
  const miktarNum = kurNum > 0 ? tlMiktariNum / kurNum : 0;
  const miktarStr =
    miktarNum > 0
      ? miktarNum.toLocaleString("tr-TR", {
          minimumFractionDigits: dovizKurusSayisi,
          maximumFractionDigits: dovizKurusSayisi,
        })
      : "0";

  const handleTamam = useCallback(() => {
    if (!selectedPara) return;
    if (tlMiktariNum <= 0 || kurNum <= 0 || miktarNum <= 0) return;

    onApply({
      para: selectedPara,
      miktar: Math.round(miktarNum * Math.pow(10, dovizKurusSayisi)) / Math.pow(10, dovizKurusSayisi),
      kur: kurNum,
      tutar: tlMiktariNum,
    });
    onClose();
  }, [selectedPara, tlMiktariNum, kurNum, miktarNum, onApply, dovizKurusSayisi, onClose]);

  // ESC ve F1 dinleyicisi (Modal genelinde)
  useEffect(() => {
    if (!show) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (showParaLookup) return;

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "F1") {
        e.preventDefault();
        e.stopPropagation();
        handleTamam();
      } else if (/^F([2-9]|1[0-2])$/.test(e.key)) {
        // F1 ve ESC dışındaki F tuşları hiçbir şey yapmasın
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [show, showParaLookup, handleTamam, onClose]);

  const paraLookupColumns: LookupColumn<ParaItem>[] = [
    { header: "Kod", width: "90px", render: (p) => p.kod },
    { header: "Ad", render: (p) => p.ad },
    {
      header: "Kur",
      align: "right",
      width: "110px",
      render: (p) => resolveCurrencyRate(p, tip, kurTuru).toFixed(kurKurusSayisi),
    },
  ];

  if (!show) return null;

  return (
    <>
      <div
        ref={panelRef}
        role="dialog"
        aria-label="TL Hesabı"
        style={{
          position: "fixed",
          left: `${pos.x}px`,
          top: `${pos.y}px`,
          width: `${MODAL_WIDTH}px`,
          maxWidth: "calc(100vw - 16px)",
          zIndex: 1055,
          padding: "6px",
          border: "1px solid rgba(15, 23, 42, 0.14)",
          borderRadius: "10px",
          backgroundColor: "#ffffff",
          boxShadow: "0 16px 38px -8px rgba(15, 23, 42, 0.28), 0 4px 12px -2px rgba(15, 23, 42, 0.1)",
        }}
      >
        <div
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: "7px",
            overflow: "hidden",
            backgroundColor: "#f8fafc",
          }}
        >
        {/* Sürüklenebilir Başlık Çubuğu */}
        <div
          onPointerDown={handleHeaderPointerDown}
          className="d-flex align-items-center justify-content-between px-2.5 py-1.5"
          style={{
            backgroundColor: "#f1f5f9",
            borderBottom: "1px solid #e2e8f0",
            cursor: isDragging ? "grabbing" : "grab",
            userSelect: "none",
            touchAction: "none",
          }}
          title="Sürükleyerek sağa sola taşıyabilirsiniz"
        >
          <div className="d-flex align-items-center gap-1.5">
            <div
              className="d-flex align-items-center justify-content-center rounded-circle"
              style={{ width: "20px", height: "20px", backgroundColor: "#10b981", color: "#fff" }}
            >
              <IconCalculator size={13} />
            </div>
            <span className="fw-bold text-dark" style={{ fontSize: "12.5px" }}>
              TL Hesabı
            </span>
            <IconGripHorizontal size={14} className="text-secondary ms-1 opacity-75" />
          </div>
          <button
            type="button"
            className="btn btn-sm p-0 d-flex align-items-center justify-content-center border"
            style={{
              width: "22px",
              height: "20px",
              backgroundColor: "#f8fafc",
              borderColor: "#cbd5e1",
              borderRadius: "3px",
            }}
            onClick={onClose}
            title="Kapat (ESC)"
          >
            <IconX size={13} className="text-dark" />
          </button>
        </div>

        {/* Kompakt Modal Form Gövdesi */}
        <div className="p-2.5" style={{ backgroundColor: "#f1f5f9" }}>
          {/* 1. TL Miktarı */}
          <div className="d-flex align-items-center mb-2">
            <label
              className="fw-semibold text-secondary mb-0 flex-shrink-0"
              style={{ width: "82px", fontSize: "12px" }}
            >
              TL miktarı
            </label>
            <div className="flex-grow-1">
              <Form.Control
                ref={tlInputRef}
                type="text"
                size="sm"
                className="text-end font-monospace fw-bold"
                style={{
                  fontSize: "13px",
                  borderColor: "#3b82f6",
                  backgroundColor: "#ffffff",
                  padding: "4px 8px",
                }}
                value={tlMiktariStr}
                onChange={(e) => {
                  const input = e.target;
                  let rawVal = input.value;
                  if (rawVal.length > 1 && rawVal.startsWith("0") && !rawVal.startsWith("0,") && !rawVal.startsWith("0.")) {
                    rawVal = rawVal.replace(/^0+/, "") || "0";
                  }
                  const isAtEnd = (input.selectionStart ?? rawVal.length) >= rawVal.length - 1;
                  const formatted = formatMiktar(rawVal);
                  setTlMiktariStr(formatted);
                  if (isAtEnd) {
                    requestAnimationFrame(() => {
                      input.setSelectionRange(formatted.length, formatted.length);
                    });
                  }
                }}
                onBlur={(e) => {
                  const val = e.target.value.trim();
                  if (val !== "") {
                    setTlMiktariStr(formatMiktar(val));
                  }
                }}
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    dovizKodInputRef.current?.focus();
                    dovizKodInputRef.current?.select();
                  }
                }}
              />
            </div>
          </div>

          {/* 2. Döviz Kodu */}
          <div className="d-flex align-items-center mb-2">
            <label
              className="fw-semibold text-secondary mb-0 flex-shrink-0"
              style={{ width: "82px", fontSize: "12px" }}
            >
              Döviz kodu
            </label>
            <div className="flex-grow-1">
              <InputGroup size="sm">
                <Form.Control
                  ref={dovizKodInputRef}
                  type="text"
                  className="font-monospace fw-bold text-uppercase"
                  style={{ fontSize: "12.5px", padding: "4px 8px" }}
                  value={selectedParaKod}
                  onChange={(e) => {
                    const val = e.target.value.toUpperCase();
                    hasEditedParaRef.current = true;
                    setSelectedParaKod(val);
                    const matched = selectableParalar.find((p) => p.kod.toUpperCase() === val.trim());
                    if (matched) {
                      const rate = resolveCurrencyRate(matched, tip, kurTuru);
                      if (rate > 0) setKurStr(rate.toFixed(kurKurusSayisi));
                    }
                  }}
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const term = selectedParaKod.trim();
                      if (!term) {
                        setParaSearchTerm("");
                        setShowParaLookup(true);
                        return;
                      }
                      const lowerTerm = term.toLowerCase();
                      const exactMatch = selectableParalar.find(
                        (p) => p.kod.toLowerCase().trim() === lowerTerm
                      );
                      if (!hasEditedParaRef.current && exactMatch) {
                        kurInputRef.current?.focus();
                        kurInputRef.current?.select();
                        return;
                      }
                      const matches = selectableParalar.filter(
                        (p) =>
                          p.kod.toLowerCase().includes(lowerTerm) ||
                          p.ad.toLowerCase().includes(lowerTerm)
                      );
                      if (matches.length === 1) {
                        handleParaSelect(matches[0]);
                      } else {
                        setParaSearchTerm(term);
                        setShowParaLookup(true);
                      }
                    }
                  }}
                />
                <Button
                  variant="outline-secondary"
                  className="px-2"
                  onClick={() => {
                    setParaSearchTerm("");
                    setShowParaLookup(true);
                  }}
                  title="Para Seç (Dürbün)"
                >
                  <IconBinoculars size={13} />
                </Button>
              </InputGroup>
            </div>
          </div>

          {/* 3. Kur */}
          <div className="d-flex align-items-center mb-2">
            <label
              className="fw-semibold text-secondary mb-0 flex-shrink-0"
              style={{ width: "82px", fontSize: "12px" }}
            >
              Kur
            </label>
            <div className="flex-grow-1">
              <Form.Control
                ref={kurInputRef}
                type="text"
                size="sm"
                className="text-end font-monospace fw-semibold"
                style={{ fontSize: "12.5px", padding: "4px 8px" }}
                value={kurStr}
                onChange={(e) => {
                  let val = e.target.value.replace(/[^0-9.,]/g, "");
                  const parts = val.split(/[.,]/);
                  if (parts.length > 2) val = parts[0] + "." + parts.slice(1).join("");
                  setKurStr(val);
                }}
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    tamamBtnRef.current?.focus();
                  }
                }}
              />
            </div>
          </div>

          {/* 4. Miktar */}
          <div className="d-flex align-items-center mb-2.5">
            <label
              className="fw-semibold text-secondary mb-0 flex-shrink-0"
              style={{ width: "82px", fontSize: "12px" }}
            >
              Miktar
            </label>
            <div className="flex-grow-1">
              <Form.Control
                type="text"
                size="sm"
                readOnly
                className="text-end font-monospace fw-bold bg-white"
                style={{ fontSize: "12.5px", color: "#0f172a", borderColor: "#cbd5e1", padding: "4px 8px" }}
                value={miktarStr}
              />
            </div>
          </div>

          {/* Tamam Butonu */}
          <div className="d-flex justify-content-center pt-2 border-top">
            <Button
              ref={tamamBtnRef}
              variant="light"
              size="sm"
              className="d-flex align-items-center justify-content-center gap-1.5 px-3 py-1 border shadow-xs fw-semibold"
              style={{
                minWidth: "120px",
                borderColor: "#94a3b8",
                backgroundColor: "#ffffff",
                fontSize: "12px",
              }}
              onClick={handleTamam}
              disabled={!selectedPara || tlMiktariNum <= 0 || kurNum <= 0}
            >
              <IconCheck size={15} className="text-success stroke-2" />
              <span>Tamam (F1)</span>
            </Button>
          </div>
        </div>
        </div>
      </div>

      {/* Para Seçim Modalı (Dürbün) */}
      <LookupModal<ParaItem>
        show={showParaLookup}
        onHide={() => setShowParaLookup(false)}
        title="Para Seçimi"
        items={selectableParalar}
        initialSearchTerm={paraSearchTerm}
        columns={paraLookupColumns}
        filterFn={(p, term) =>
          p.kod.toLowerCase().includes(term.toLowerCase()) ||
          p.ad.toLowerCase().includes(term.toLowerCase())
        }
        searchPlaceholder="Para kodu veya adı ile ara..."
        onSelect={handleParaSelect}
      />
    </>
  );
};
