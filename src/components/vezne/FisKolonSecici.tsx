import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { apiClient } from "../../services/apiClient";

export interface FisKolonTanimi<K extends string> {
  key: K;
  label: string;
}

interface StoredKolonState<K extends string> {
  autoMode: boolean;
  cols: Record<K, boolean>;
}

const KOLON_SYNC_EVENT = "likya-fis-kolon-updated";

// Oturumdaki kullanıcı için sunucudan gelen kolon tercihlerini bellekte tek seferde tut (sayfa içi çoklu tabloda tek GET)
let serverCacheOwner = "";
let serverCacheMap: Record<string, StoredKolonState<string>> | null = null;
let serverFetchPromise: Promise<Record<string, StoredKolonState<string>>> | null = null;

function extractKeyParts(storageKey: string): { baseKey: string; ownerKey: string } {
  // Örn: "sarraf_fis_grid_cols_12" -> baseKey: "sarraf_fis_grid_cols", ownerKey: "12"
  const lastUnderscore = storageKey.lastIndexOf("_");
  if (lastUnderscore > 0) {
    return {
      baseKey: storageKey.slice(0, lastUnderscore),
      ownerKey: storageKey.slice(lastUnderscore + 1) || "default",
    };
  }
  return { baseKey: storageKey, ownerKey: "default" };
}

function fetchServerKolonMap(ownerKey: string): Promise<Record<string, StoredKolonState<string>>> {
  if (serverCacheOwner === ownerKey && serverCacheMap) {
    return Promise.resolve(serverCacheMap);
  }
  if (serverCacheOwner === ownerKey && serverFetchPromise) {
    return serverFetchPromise;
  }
  serverCacheOwner = ownerKey;
  serverCacheMap = null;
  serverFetchPromise = apiClient
    .get<Record<string, StoredKolonState<string>>>("/users/fis-kolon-ayarlari")
    .then((res) => {
      const data = (res?.data && typeof res.data === "object") ? res.data : {};
      if (serverCacheOwner === ownerKey) {
        serverCacheMap = data;
      }
      return data;
    })
    .catch(() => {
      if (serverCacheOwner === ownerKey) {
        serverFetchPromise = null;
      }
      return {};
    });
  return serverFetchPromise;
}

function parseKolonState<K extends string>(
  raw: any,
  defaults: Record<K, boolean>
): StoredKolonState<K> | null {
  if (!raw || typeof raw !== "object") return null;
  if ("autoMode" in raw && raw.cols && typeof raw.cols === "object") {
    return {
      autoMode: Boolean(raw.autoMode),
      cols: { ...defaults, ...raw.cols },
    };
  }
  return {
    autoMode: true,
    cols: { ...defaults, ...raw },
  };
}

function loadKolonState<K extends string>(
  storageKey: string,
  defaults: Record<K, boolean>
): StoredKolonState<K> {
  const { baseKey, ownerKey } = extractKeyParts(storageKey);
  if (serverCacheOwner === ownerKey && serverCacheMap && serverCacheMap[baseKey]) {
    const parsedServer = parseKolonState(serverCacheMap[baseKey], defaults);
    if (parsedServer) return parsedServer;
  }
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { autoMode: true, cols: { ...defaults } };
    const parsed = parseKolonState(JSON.parse(raw), defaults);
    if (parsed) return parsed;
  } catch {
    // ignore storage errors
  }
  return { autoMode: true, cols: { ...defaults } };
}

function saveKolonState<K extends string>(storageKey: string, state: StoredKolonState<K>) {
  const { baseKey, ownerKey } = extractKeyParts(storageKey);
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
  if (serverCacheOwner === ownerKey) {
    serverCacheMap = { ...(serverCacheMap || {}), [baseKey]: state as StoredKolonState<string> };
  }
  try {
    window.dispatchEvent(new CustomEvent(KOLON_SYNC_EVENT, { detail: { storageKey, baseKey, state } }));
  } catch {
    // ignore
  }
  if (ownerKey && ownerKey !== "default") {
    apiClient
      .put("/users/fis-kolon-ayarlari", { key: baseKey, state })
      .catch(() => {
        // ağ hatası durumunda yerel kayıt zaten yapıldı
      });
  }
}

/**
 * Fiş tabloları (Kalemler & Ödeme / Tahsilat) için kullanıcı bazlı kalıcı kolon görünürlüğü yönetir.
 * - autoMode = true ("Otomatik" işaretli): kullanılmayan kolonlar satır içeriğine göre otomatik gizlenir.
 * - autoMode = false ("Otomatik" işaretli değil): kullanıcının seçtiği kolonlar her zaman sabit görünür.
 * - Tercihler (autoMode + seçili kolonlar) kullanıcı için veritabanına (ve hızlı açılış için localStorage'a) kaydedilir;
 *   farklı cihaz veya tarayıcıdan giriş yapıldığında da aynı kullanıcının ayarları korunur.
 */
export function useFisKolonAyarlari<K extends string>(
  storageKey: string,
  defaults: Record<K, boolean>,
  activeAutoCols: Record<K, boolean>
) {
  const [state, setState] = useState<StoredKolonState<K>>(() => loadKolonState(storageKey, defaults));

  // Kullanıcı değiştiğinde yerel + sunucu (veritabanı) kolon ayarlarını yükle
  useEffect(() => {
    setState(loadKolonState(storageKey, defaults));
    const { baseKey, ownerKey } = extractKeyParts(storageKey);
    if (!ownerKey || ownerKey === "default") return;

    let cancelled = false;
    fetchServerKolonMap(ownerKey).then((map) => {
      if (cancelled) return;
      const fromServer = map?.[baseKey];
      if (fromServer) {
        const parsed = parseKolonState(fromServer, defaults);
        if (parsed) {
          setState(parsed);
          try {
            localStorage.setItem(storageKey, JSON.stringify(parsed));
          } catch {
            // ignore
          }
        }
      }
    });

    const onSync = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.storageKey === storageKey && detail?.state) {
        const parsed = parseKolonState(detail.state, defaults);
        if (parsed) setState(parsed);
      }
    };
    window.addEventListener(KOLON_SYNC_EVENT, onSync);
    return () => {
      cancelled = true;
      window.removeEventListener(KOLON_SYNC_EVENT, onSync);
    };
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
