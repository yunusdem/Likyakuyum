// Yıl sonu devri — admin paneli istemcisi (/firmalar/:id/devir). docs/DEVIR_YOL_HARITASI.md
import { AdminApiHatasi, OTURUM_BITTI_OLAYI, tokenOku } from "./adminApi";
import type { DevirApi, DevirDurumu, DevirIsi, DevirKaydi, DevirListeDurumu, FirmaKalemleri } from "../../components/devir/devirTipleri";

const API_KOK = "/api/v1/admin";

async function istek<T>(yontem: string, yol: string, govde?: unknown): Promise<T> {
  const token = tokenOku();
  let yanit: Response;
  try {
    yanit = await fetch(`${API_KOK}${yol}`, {
      method: yontem,
      headers: { ...(govde !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: govde !== undefined ? JSON.stringify(govde) : undefined,
      credentials: "omit",
      cache: "no-store",
    });
  } catch {
    throw new AdminApiHatasi(0, "Sunucuya ulaşılamadı.");
  }
  const json = await yanit.json().catch(() => null);
  if (!yanit.ok) {
    if (yanit.status === 401) window.dispatchEvent(new Event(OTURUM_BITTI_OLAYI));
    throw new AdminApiHatasi(yanit.status, json?.message || `İstek başarısız (${yanit.status}).`);
  }
  return json?.data as T;
}

export const adminDevirApi = (firmaId: number): DevirApi => {
  const k = `/firmalar/${firmaId}/devir`;
  return {
    durum: () => istek<DevirDurumu>("GET", k),
    kalemler: (kesim) => istek<FirmaKalemleri[]>("GET", `${k}/kalemler?kesim=${encodeURIComponent(kesim)}`),
    baslat: (b) => istek<DevirIsi>("POST", `${k}/baslat`, b),
    isDurumu: (isId) => istek<DevirIsi>("GET", `${k}/isler/${encodeURIComponent(isId)}`),
    yenile: (b) => istek<DevirIsi>("POST", `${k}/yenile`, b),
    geriAl: () => istek<DevirIsi>("POST", `${k}/geri-al`, { onay: true }),
    rapor: (devirId) => istek<DevirKaydi>("GET", `${k}/rapor/${devirId}`),
  };
};

/** Firma listesi: firmaId → devir işareti (devir bekliyor / sürüyor / devredildi). Eski sunucuda boş. */
export const devirListeDurumlari = (): Promise<Record<number, DevirListeDurumu>> =>
  istek<Record<number, DevirListeDurumu>>("GET", "/devir/liste-durumlari").catch(() => ({}));
