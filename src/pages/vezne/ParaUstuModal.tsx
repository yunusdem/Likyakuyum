import React, { useState, useEffect, useRef, useCallback } from "react";
import { Form, Button } from "react-bootstrap";
import { IconCash, IconX, IconCheck, IconGripHorizontal } from "@tabler/icons-react";
import { parseDecimal, formatTutar } from "../../utils/numericInput";

export interface ParaUstuApplyPayload {
  alinanPara: number;
  paraUstu: number;
}

interface ParaUstuModalProps {
  show: boolean;
  onClose: () => void;
  fisToplamTutar: number;
  isDuzeltmeMode?: boolean;
  initialAlinanPara?: number;
  initialParaUstu?: number;
  tlKurusSayisi?: number;
  onApply: (data: ParaUstuApplyPayload) => void;
}

export const ParaUstuModal: React.FC<ParaUstuModalProps> = ({
  show,
  onClose,
  fisToplamTutar,
  isDuzeltmeMode = false,
  initialAlinanPara = 0,
  initialParaUstu = 0,
  tlKurusSayisi = 2,
  onApply,
}) => {
  const [alinanParaStr, setAlinanParaStr] = useState<string>("");
  const alinanInputRef = useRef<HTMLInputElement | null>(null);

  // Sürüklenebilir konum (ilk açılışta sayfa ortasında, tablonun altında açılır)
  const MODAL_WIDTH = 312;
  const getInitialPos = useCallback(() => {
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const centeredX = Math.max(12, Math.round((vw - MODAL_WIDTH) / 2));
    const estHeight = 295;
    let targetY = Math.max(120, Math.min(vh - estHeight - 16, Math.round(vh * 0.52)));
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

  useEffect(() => {
    if (!show) return;
    setPos(getInitialPos());
    if (isDuzeltmeMode && initialAlinanPara > 0) {
      setAlinanParaStr(formatTutar(initialAlinanPara, tlKurusSayisi));
    } else if (isDuzeltmeMode && initialParaUstu > 0 && fisToplamTutar > 0) {
      setAlinanParaStr(formatTutar(fisToplamTutar + initialParaUstu, tlKurusSayisi));
    } else {
      setAlinanParaStr("");
    }
    setTimeout(() => {
      alinanInputRef.current?.focus();
      alinanInputRef.current?.select();
    }, 80);
  }, [show, isDuzeltmeMode, initialAlinanPara, initialParaUstu, fisToplamTutar, tlKurusSayisi, getInitialPos]);

  const alinanNum = Math.max(0, parseDecimal(alinanParaStr));
  const toplamNum = Math.max(0, Number(fisToplamTutar) || 0);
  const paraUstuNum = alinanNum > toplamNum ? Math.round((alinanNum - toplamNum) * 100) / 100 : 0;
  const eksikNum = alinanNum > 0 && alinanNum < toplamNum ? Math.round((toplamNum - alinanNum) * 100) / 100 : 0;
  const bosMu = alinanParaStr.trim() === "" || alinanNum === 0;

  const handleTamamiNakit = useCallback(() => {
    onApply({ alinanPara: toplamNum, paraUstu: 0 });
  }, [toplamNum, onApply]);

  const handleOnayla = useCallback(() => {
    if (bosMu) {
      onApply({ alinanPara: toplamNum, paraUstu: 0 });
    } else {
      onApply({ alinanPara: alinanNum, paraUstu: paraUstuNum });
    }
  }, [bosMu, toplamNum, alinanNum, paraUstuNum, onApply]);

  useEffect(() => {
    if (!show) return;
    const openedAt = Date.now();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || Date.now() - openedAt < 250) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        handleOnayla();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [show, onClose, handleOnayla]);

  if (!show) return null;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Para Üstü"
      style={{
        position: "fixed",
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${MODAL_WIDTH}px`,
        maxWidth: "calc(100vw - 16px)",
        zIndex: 1085,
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
          backgroundColor: "#ffffff",
        }}
      >
      {/* Sürüklenebilir Başlık Çubuğu */}
      <div
        onPointerDown={handleHeaderPointerDown}
        className="d-flex align-items-center justify-content-between px-2.5 py-1.5 bg-light"
        style={{
          borderBottom: "1px solid #e2e8f0",
          cursor: isDragging ? "grabbing" : "grab",
          userSelect: "none",
          touchAction: "none",
        }}
        title="Sürükleyerek sağa sola taşıyabilirsiniz"
      >
        <div className="d-flex align-items-center gap-1.5 fw-bold text-dark" style={{ fontSize: "12.5px" }}>
          <IconCash size={16} className="text-success" />
          <span>Para Üstü</span>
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

      {/* Kompakt Gövde */}
      <div className="p-2.5">
        <div className="mb-2">
          <Form.Label className="fw-semibold text-secondary mb-0.5" style={{ fontSize: "11.5px" }}>
            Fiş Toplam Tutarı (TL)
          </Form.Label>
          <Form.Control
            size="sm"
            type="text"
            readOnly
            value={formatTutar(toplamNum, tlKurusSayisi)}
            className="text-end fw-bold bg-light font-monospace py-1"
            style={{ fontSize: "13px" }}
          />
        </div>

        <div className="mb-2">
          <Form.Label className="fw-semibold text-primary mb-0.5" style={{ fontSize: "11.5px" }}>
            Alınan Para (TL)
          </Form.Label>
          <Form.Control
            ref={alinanInputRef}
            size="sm"
            type="text"
            inputMode="decimal"
            placeholder="Boş = Tamamı nakit ödendi"
            value={alinanParaStr}
            onChange={(e) => setAlinanParaStr(e.target.value)}
            className="text-end fw-bold font-monospace border-primary py-1"
            style={{ fontSize: "14px" }}
          />
          <div className="text-muted mt-1" style={{ fontSize: "10.5px", lineHeight: 1.25 }}>
            {isDuzeltmeMode
              ? "Mevcut tutarı kaydetmek için Enter'a basın veya yeni tutar girin."
              : "Tamamı nakit ödendiyse boş bırakıp Enter'a basabilirsiniz."}
          </div>
        </div>

        <div className="p-2 rounded border bg-light mt-1.5">
          <div className="d-flex justify-content-between align-items-center">
            <span className="fw-bold text-secondary" style={{ fontSize: "11.5px" }}>Para Üstü (TL):</span>
            <span className={`fw-bold font-monospace ${paraUstuNum > 0 ? "text-success" : "text-dark"}`} style={{ fontSize: "16px" }}>
              {formatTutar(paraUstuNum, tlKurusSayisi)} TL
            </span>
          </div>
          {eksikNum > 0 && (
            <div className="d-flex justify-content-between align-items-center mt-1 text-danger fw-semibold" style={{ fontSize: "11.5px" }}>
              <span>Eksik Tutar:</span>
              <span className="font-monospace">{formatTutar(eksikNum, tlKurusSayisi)} TL</span>
            </div>
          )}
        </div>
      </div>

      {/* Kompakt Alt Butonlar */}
      <div className="py-1.5 px-2.5 bg-light border-top d-flex flex-column gap-1.5">
        <div className="d-flex gap-1.5 justify-content-between">
          <Button
            size="sm"
            variant="secondary"
            onClick={onClose}
            className="d-inline-flex align-items-center justify-content-center gap-1 py-1 px-2"
            style={{ fontSize: "11.5px" }}
          >
            <IconX size={13} /> İptal
          </Button>
          <Button
            size="sm"
            variant="success"
            onClick={handleOnayla}
            className="d-inline-flex align-items-center justify-content-center gap-1 fw-bold py-1 px-2.5 flex-grow-1"
            style={{ fontSize: "11.5px" }}
          >
            <IconCheck size={13} /> {bosMu ? "Tamamı Nakit (Enter)" : "Kaydet & Yazdır (Enter)"}
          </Button>
        </div>
        {!bosMu && (
          <Button
            size="sm"
            variant="outline-success"
            onClick={handleTamamiNakit}
            className="fw-semibold py-0.5 w-100"
            style={{ fontSize: "11px" }}
            title="Alınan parayı fiş toplamına eşitle (Para üstü 0,00) ve yazdır"
          >
            Tamamı Nakit Ödendi
          </Button>
        )}
      </div>
      </div>
    </div>
  );
};
