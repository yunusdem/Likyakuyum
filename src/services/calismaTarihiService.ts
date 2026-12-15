import { useEffect, useState } from "react";
import { yerelGun } from "../utils/fisTarihi";

const STORAGE_KEY = "kuyumcu_erp_calisma_tarihi";
const EVENT_NAME = "kuyumcu-calisma-tarihi-changed";

export interface CalismaTarihiState {
  tarih: string; // YYYY-MM-DD
  saat: string; // HH:mm
  isManual: boolean;
}

const formatNowSaat = (d: Date = new Date()): string =>
  `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export function getCalismaTarihi(): CalismaTarihiState {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.tarih === "string" && parsed.tarih.trim()) {
        return {
          tarih: parsed.tarih.trim(),
          saat: typeof parsed.saat === "string" && parsed.saat.trim() ? parsed.saat.trim().slice(0, 5) : formatNowSaat(),
          isManual: true,
        };
      }
    }
  } catch {
    // sessionStorage erişilemezse canlı tarihe düş
  }
  const now = new Date();
  return {
    tarih: yerelGun(now),
    saat: formatNowSaat(now),
    isManual: false,
  };
}

export function setCalismaTarihi(patch: { tarih?: string; saat?: string }): CalismaTarihiState {
  const cur = getCalismaTarihi();
  const next: CalismaTarihiState = {
    tarih: (patch.tarih !== undefined ? patch.tarih : cur.tarih) || yerelGun(),
    saat: (patch.saat !== undefined ? patch.saat : cur.saat) || formatNowSaat(),
    isManual: true,
  };
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ tarih: next.tarih, saat: next.saat }));
  } catch {
    // yoksay
  }
  window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: next }));
  return next;
}

export function calismaTarihiSifirla(): CalismaTarihiState {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // yoksay
  }
  const now = new Date();
  const next: CalismaTarihiState = {
    tarih: yerelGun(now),
    saat: formatNowSaat(now),
    isManual: false,
  };
  window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: next }));
  return next;
}

export function useCalismaTarihi() {
  const [state, setState] = useState<CalismaTarihiState>(() => getCalismaTarihi());

  useEffect(() => {
    const sync = () => setState(getCalismaTarihi());
    window.addEventListener(EVENT_NAME, sync);
    const timer = setInterval(() => {
      const cur = getCalismaTarihi();
      if (!cur.isManual) {
        setState(cur);
      }
    }, 10000);
    return () => {
      window.removeEventListener(EVENT_NAME, sync);
      clearInterval(timer);
    };
  }, []);

  return {
    tarih: state.tarih,
    saat: state.saat,
    isManual: state.isManual,
    setTarih: (tarih: string) => setCalismaTarihi({ tarih }),
    setSaat: (saat: string) => setCalismaTarihi({ saat }),
    resetToNow: () => calismaTarihiSifirla(),
  };
}
