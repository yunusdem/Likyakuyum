import { apiClient, ApiResponse } from "./apiClient";
import { vezneSync, notifyVezneBakiyeChanged } from "./vezneSyncService";

export interface IslemOnayOzetSatir {
  ad: string;
  miktar?: number | string;
  birim?: string;
  kur?: number | string;
  tutar?: number | string;
}

export interface IslemOnayOzet {
  baslik?: string;
  tarih?: string;
  unvan?: string;
  toplamTutar?: number;
  aciklama?: string;
  satirlar?: IslemOnayOzetSatir[];
}

export interface IslemOnayItem {
  onayId: number;
  islemTuru: string;
  islemAdi: string;
  islemTipi: "KAYIT" | "DUZELTME";
  talepEdenId: number;
  talepEdenAd: string;
  onayVezneId: number;
  onayVezneAd: string;
  ozet: IslemOnayOzet;
  durum: "BEKLIYOR" | "ONAYLANDI" | "REDDEDILDI";
  onaylayanAd?: string | null;
  hataMesaji?: string | null;
  olusturmaZamani: string;
}

export interface PendingApprovalMeta {
  pendingApproval: true;
  onayId: number;
  islemTuru: string;
  islemAdi: string;
  islemTipi: "KAYIT" | "DUZELTME";
  onayVezneId: number;
  onayVezneAd: string;
}

export const ISLEM_ONAY_BEKLE_EVENT = "likya:islem-onay-bekle";

export class IslemOnayService {
  static async getPendingApprovals(): Promise<IslemOnayItem[]> {
    const res = await apiClient.get<IslemOnayItem[]>("/islem-onay/bekleyenler");
    return Array.isArray(res.data) ? res.data : [];
  }

  static async getStatus(onayId: number): Promise<{
    onayId: number;
    durum: "BEKLIYOR" | "ONAYLANDI" | "REDDEDILDI";
    islemAdi: string;
    onayVezneAd: string;
    onaylayanAd?: string | null;
    hataMesaji?: string | null;
    sonuc?: any;
  }> {
    const res = await apiClient.get<any>(`/islem-onay/${onayId}/durum`);
    return res.data;
  }

  static async decide(onayId: number, karar: "ONAYLANDI" | "REDDEDILDI"): Promise<IslemOnayItem> {
    const res = await apiClient.post<IslemOnayItem>(`/islem-onay/${onayId}/karar`, { karar });
    return res.data;
  }

  static async markSeen(onayId: number): Promise<void> {
    await apiClient.post(`/islem-onay/${onayId}/gordu`, {});
  }
}

/**
 * Backend 202 (pendingApproval) döndüğünde talep eden kullanıcıyı onay sonucu gelene kadar bekletir.
 * SSE + 1.2s polling ile anında yanıt alır; onaylanırsa kaydedilen sonucu döner, reddedilirse hata fırlatır.
 */
export function waitForIslemApproval<T = any>(meta: PendingApprovalMeta): Promise<ApiResponse<T>> {
  return new Promise<ApiResponse<T>>((resolve, reject) => {
    let settled = false;
    let inFlight = false;

    const emitWaiting = (active: PendingApprovalMeta | null) => {
      try {
        window.dispatchEvent(new CustomEvent(ISLEM_ONAY_BEKLE_EVENT, { detail: active }));
      } catch {}
    };

    const cleanup = (unsub?: () => void, intervalId?: number, timeoutId?: number) => {
      if (unsub) unsub();
      if (intervalId) window.clearInterval(intervalId);
      if (timeoutId) window.clearTimeout(timeoutId);
      emitWaiting(null);
    };

    emitWaiting(meta);

    let unsub: (() => void) | undefined;
    let intervalId: number | undefined;
    let timeoutId: number | undefined;

    const checkStatus = async () => {
      if (settled || inFlight) return;
      inFlight = true;
      try {
        const st = await IslemOnayService.getStatus(meta.onayId);
        if (settled) return;

        if (st.durum === "ONAYLANDI") {
          settled = true;
          cleanup(unsub, intervalId, timeoutId);
          void IslemOnayService.markSeen(meta.onayId).catch(() => {});
          notifyVezneBakiyeChanged({ source: "islem_onay", onayId: meta.onayId });
          resolve(
            (st.sonuc || {
              success: true,
              message: `${meta.islemAdi} onaylandı ve kaydedildi.`,
              data: null,
            }) as ApiResponse<T>
          );
        } else if (st.durum === "REDDEDILDI") {
          settled = true;
          cleanup(unsub, intervalId, timeoutId);
          void IslemOnayService.markSeen(meta.onayId).catch(() => {});
          const who = st.onaylayanAd || st.onayVezneAd || meta.onayVezneAd || "Vezne";
          reject(new Error(`${meta.islemAdi} talebi "${who}" tarafından reddedildi. İşlem kaydedilmedi.`));
        }
      } catch {
        // Geçici ağ hatası; bir sonraki kontrolde tekrar denenir
      } finally {
        inFlight = false;
      }
    };

    // Anlık SSE bildirimi gelince hemen kontrol et
    unsub = vezneSync.subscribe((ev: any) => {
      if (ev?.event === "ISLEM_ONAY_KARAR" && Number(ev?.onayId) === Number(meta.onayId)) {
        void checkStatus();
      } else if (ev?.source === "islem_onay") {
        void checkStatus();
      }
    });

    intervalId = window.setInterval(() => void checkStatus(), 1200);
    // 10 dakika zaman aşımı koruması
    timeoutId = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup(unsub, intervalId, timeoutId);
        reject(new Error("Vezne onay süresi doldu. İşlem kaydedilmedi."));
      }
    }, 10 * 60 * 1000);
  });
}
