// Yıl sonu devri — firma tarafı uçları (/company/devir; yalnız Sistem Yöneticisi, bildirim herkese). docs/DEVIR_YOL_HARITASI.md
import { apiClient } from "./apiClient";
import type { DevirApi, DevirBildirimi, DevirDurumu, DevirIsi, DevirIstegi, DevirKaydi, FirmaKalemleri } from "../components/devir/devirTipleri";

const KOK = "/company/devir";
// Seçim listesi ve devir işi büyük veritabanında uzun sürebilir (bakiyeler bütün fişlerden hesaplanır)
const UZUN = { timeoutMs: 10 * 60 * 1000 };

export const firmaDevirApi: DevirApi = {
  durum: async () => (await apiClient.get<DevirDurumu>(`${KOK}/durum`)).data as DevirDurumu,
  kalemler: async (kesim) => ((await apiClient.get<FirmaKalemleri[]>(`${KOK}/kalemler`, { kesim }, UZUN)).data || []) as FirmaKalemleri[],
  baslat: async (istek: DevirIstegi) => (await apiClient.post<DevirIsi>(`${KOK}/baslat`, istek, UZUN)).data as DevirIsi,
  isDurumu: async (isId) => (await apiClient.get<DevirIsi>(`${KOK}/isler/${encodeURIComponent(isId)}`)).data as DevirIsi,
  yenile: async (istek: DevirIstegi) => (await apiClient.post<DevirIsi>(`${KOK}/yenile`, istek, UZUN)).data as DevirIsi,
  geriAl: async () => (await apiClient.post<DevirIsi>(`${KOK}/geri-al`, { onay: true })).data as DevirIsi,
  rapor: async (devirId) => (await apiClient.get<DevirKaydi>(`${KOK}/rapor/${devirId}`)).data as DevirKaydi,
};

/** Üst bant: eski yıl devredildi (K2) / Sistem Yöneticisine 15.12 hatırlatması (K28). Hata yutulur. */
export const devirBildirimi = async (): Promise<DevirBildirimi | null> => {
  try {
    return ((await apiClient.get<DevirBildirimi>(`${KOK}/bildirim`)).data as DevirBildirimi) || null;
  } catch {
    return null;
  }
};
