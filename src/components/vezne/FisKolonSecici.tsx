import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { createPortal } from "react-dom";

export interface FisKolonTanimi<K extends string> {
  key: K;
  label: string;
}

interface StoredKolonState<K extends string> {
  autoMode: boolean;
  cols: Record<K, boolean>;
}

function loadKolonState<K extends string>(
  storageKey: string,
  defaults: Record<K, boolean>
): StoredKolonState<K> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { autoMode: true, cols: { ...defaults } };
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && "autoMode" in parsed && parsed.cols && typeof parsed.cols === "object") {
      return {
        autoMode: Boolean(parsed.autoMode),
        cols: { ...defaults, ...parsed.cols },
      };
    }
    if (parsed && typeof parsed === "object") {
      // Eski format uyumluluğu
      return {
        autoMode: true,
        cols: { ...defaults, ...parsed },
      };
    }
  } catch {
    // ignore storage errors
  }
  return { autoMode: true, cols: { ...defaults } };
}

function saveKolonState<K extends string>(storageKey: string, state: StoredKolonState<K>) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

/**
 * Fiş tabloları (Kalemler & Ödeme / Tahsilat) için kullanıcı bazlı kalıcı kolon görünürlüğü yönetir.
 * - autoMode = true ("Otomatik" işaretli): kullanılmayan kolonlar satır içeriğine göre otomatik gizlenir.
 * - autoMode = false ("Otomatik" işaretli değil): kullanıcının seçtiği kolonlar her zaman sabit görünür.
 * - Tercihler (autoMode + seçili kolonlar) ilgili kullanıcı ve fiş tablosu için localStorage'a kaydedilir.
 */
export function useFisKolonAyarlari<K extends string>(
  storageKey: string,
  defaults: Record<K, boolean>,
  activeAutoCols: Record<K, boolean>
) {
  const [state, setState] = useState<StoredKolonState<K>>(() => loadKolonState(storageKey, defaults));

  // Kullanıcı değiştiğinde o kullanıcının kayıtlı kolon ayarlarını yükle
  useEffect(() => {
    setState(loadKolonState(storageKey, defaults));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const effectiveCols = useMemo(() => {
    const result = {} as Record<K, boolean>;
    (Object.keys(defaults) as K[]).forEach((k) => {
      result[k] = state.autoMode ? Boolean(activeAutoCols[k]) : Boolean(state.cols[k]);
    });
    return result;
  }, [state.autoMode, state.cols, activeAutoCols, defaults]);

  const toggleAutoMode = useCallback(() => {
    setState((prev) => {
      const nextAuto = !prev.autoMode;
      const next: StoredKolonState<K> = {
        autoMode: nextAuto,
        cols: prev.cols,
      };
      saveKolonState(storageKey, next);
      return next;
    });
  }, [storageKey]);

  const toggleCol = useCallback(
    (col: K) => {
      setState((prev) => {
        const baseCols = prev.autoMode
          ? (Object.keys(defaults) as K[]).reduce((acc, k) => {
              acc[k] = Boolean(activeAutoCols[k]);
              return acc;
            }, {} as Record<K, boolean>)
          : { ...prev.cols };

        const nextCols: Record<K, boolean> = {
          ...baseCols,
          [col]: !baseCols[col],
        };
        const next: StoredKolonState<K> = {
          autoMode: false,
          cols: nextCols,
        };
        saveKolonState(storageKey, next);
        return next;
      });
    },
    [storageKey, defaults, activeAutoCols]
  );

  return {
    autoMode: state.autoMode,
    manualCols: state.cols,
    effectiveCols,
    toggleAutoMode,
    toggleCol,
  };
}

interface FisKolonDropdownProps<K extends string> {
  id: string;
  columns: FisKolonTanimi<K>[];
  effectiveCols: Record<K, boolean>;
  autoMode: boolean;
  onToggleAuto: () => void;
  onToggleCol: (col: K) => void;
}

export function FisKolonDropdown<K extends string>({
  id,
  columns,
  effectiveCols,
  autoMode,
  onToggleAuto,
  onToggleCol,
}: FisKolonDropdownProps<K>) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number; maxHeight: number }>({
    top: 0,
    right: 0,
    maxHeight: 340,
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const computePos = useCallback(() => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const top = Math.round(rect.bottom + 4);
    const right = Math.max(8, Math.round(window.innerWidth - rect.right));
    const maxHeight = Math.max(160, Math.min(360, window.innerHeight - top - 12));
    setPos({ top, right, maxHeight });
  }, []);

  const handleToggle = () => {
    if (!open) {
      computePos();
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const handleReposition = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      computePos();
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [open, computePos]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        id={id}
        onClick={handleToggle}
        aria-expanded={open}
        className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1 py-0 px-1.5"
        style={{
          fontSize: "11px",
          height: "20px",
          lineHeight: 1,
          borderColor: autoMode ? "#16a34a" : undefined,
          color: autoMode ? "#15803d" : undefined,
        }}
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="3" width="7" height="7" />
          <rect x="14" y="3" width="7" height="7" />
          <rect x="3" y="14" width="7" height="7" />
          <rect x="14" y="14" width="7" height="7" />
        </svg>
        <span>Kolonlar</span>
        <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
          <polyline points="2,4 6,8 10,4" />
        </svg>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="bg-white border rounded shadow"
            style={{
              position: "fixed",
              top: `${pos.top}px`,
              right: `${pos.right}px`,
              minWidth: "200px",
              fontSize: "13px",
              padding: "6px 4px",
              zIndex: 2050,
              maxHeight: `${pos.maxHeight}px`,
              overflowY: "auto",
            }}
          >
            <div className="px-2 pb-1 text-muted" style={{ fontSize: "11px", fontWeight: 600, letterSpacing: "0.5px" }}>
              GÖRÜNÜR KOLONLAR
            </div>

            {/* En üstte Otomatik seçeneği — işaretli değilken de yeşil vurgulu */}
            <button
              type="button"
              className="dropdown-item d-flex align-items-center justify-content-between gap-2 py-1"
              onClick={onToggleAuto}
              style={{
                backgroundColor: "#f0fdf4",
                borderRadius: "4px",
              }}
            >
              <span className="d-flex align-items-center gap-2">
                <span
                  style={{
                    width: "14px",
                    height: "14px",
                    border: "1.5px solid #16a34a",
                    borderRadius: "3px",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    backgroundColor: autoMode ? "#16a34a" : "#ffffff",
                  }}
                >
                  {autoMode && (
                    <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="#fff" strokeWidth="2.5">
                      <polyline points="1,6 4,9 11,2" />
                    </svg>
                  )}
                </span>
                <span style={{ color: "#15803d", fontWeight: 700 }}>Otomatik</span>
              </span>
              <span
                style={{
                  fontSize: "10px",
                  fontWeight: 600,
                  color: autoMode ? "#ffffff" : "#15803d",
                  backgroundColor: autoMode ? "#16a34a" : "#dcfce7",
                  border: "1px solid #86efac",
                  borderRadius: "999px",
                  padding: "1px 6px",
                  lineHeight: 1.2,
                }}
              >
                {autoMode ? "Aktif" : "Oto"}
              </span>
            </button>

            <hr className="dropdown-divider my-1" />

            {columns.map(({ key, label }) => {
              const isChecked = Boolean(effectiveCols[key]);
              return (
                <button
                  key={key}
                  type="button"
                  className="dropdown-item d-flex align-items-center gap-2 py-1"
                  onClick={() => onToggleCol(key)}
                >
                  <span
                    style={{
                      width: "14px",
                      height: "14px",
                      border: "1.5px solid #6c757d",
                      borderRadius: "3px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      backgroundColor: isChecked ? "#0d6efd" : "transparent",
                    }}
                  >
                    {isChecked && (
                      <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="#fff" strokeWidth="2.5">
                        <polyline points="1,6 4,9 11,2" />
                      </svg>
                    )}
                  </span>
                  <span style={{ color: isChecked ? "#212529" : "#adb5bd" }}>{label}</span>
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
