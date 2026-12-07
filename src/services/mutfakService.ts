import { getEffectiveApiUrl } from "./apiClient";
import type { MutfakSiparisleri } from "./adisyonService";

/**
 * Mutfak ekranı (KDS) bağlantısı istemcisi (docs/TICARI_ADISYON_YOL_HARITASI.md, TA30, D5): /mutfak?m=<müşteri no>#k=<anahtar>.
 * Anahtar adres satırının # kısmında (sunucuya ve kayıtlara gitmez); girişten sonra jeton bu tarayıcıda saklanır.
 */
const JETON = "likya_mutfak_jeton";
export const mutfakJeton = { oku: () => localStorage.getItem(JETON), yaz: (t: string) => localStorage.setItem(JETON, t), sil: () => localStorage.removeItem(JETON) };
/** Kodla bağlamada müşteri no kutusu bir sonraki açılışta dolu gelsin (§17 İ7) */
const MUSTERI = "likya_mutfak_musteri";
export const mutfakMusteriNo = { oku: () => localStorage.getItem(MUSTERI) || "", yaz: (m: string) => { if (m) localStorage.setItem(MUSTERI, m); } };

const ULASILAMADI = "Sunucuya ulaşılamadı (internet ya da sunucu bağlantısı yok).";

async function istek<T>(yol: string, method = "GET", govde?: unknown, jetonlu = true): Promise<T> {
  const h: Record<string, string> = { Accept: "application/json" };
  if (govde !== undefined) h["Content-Type"] = "application/json";
  const t = mutfakJeton.oku();
  if (jetonlu && t) h.Authorization = `Bearer ${t}`;
  let r: Response;
  try { r = await fetch(`${getEffectiveApiUrl()}/mutfak${yol}`, { method, headers: h, body: govde === undefined ? undefined : JSON.stringify(govde), cache: "no-store" }); }
  catch { throw new Error(ULASILAMADI); }
  const j = await r.json().catch(() => ({}));
  // Arada vekil (IIS / Vite) sunucu kapalıyken iletisiz 500 / 502 / 503 / 504 döner: personele "Hata 502" yerine anlaşılır ileti
  if (!r.ok) { const e = new Error(j?.message || (r.status >= 500 ? ULASILAMADI : `Hata ${r.status}`)) as Error & { status?: number }; e.status = r.status; if (r.status === 401 && jetonlu) mutfakJeton.sil(); throw e; }
  return j.data as T;
}

export const MutfakService = {
  giris: (musteriNo: string, anahtar: string) => istek<{ token: string; yer: string; yerId: number; kisaAd: string }>("/giris", "POST", { musteriNo, anahtar }, false),
  /** Kodla bağlama (§17 İ7): yöneticinin Tanımlar › Hazırlık yerleri'nden verdiği 8 haneli kod */
  kodlaGiris: (musteriNo: string, kod: string) => istek<{ token: string; yer: string; yerId: number; kisaAd: string }>("/giris", "POST", { musteriNo, kod }, false),
  /** Kayan 30 gün (§17 İ7 M4) */
  yenile: () => istek<{ token: string; yer: string; yerId: number; kisaAd: string }>("/yenile", "POST", {}),
  ben: () => istek<{ yer: string; yerId: number; kisaAd: string }>("/ben"),
  siparisler: () => istek<MutfakSiparisleri>("/siparisler"),
  hazir: (kalemIdler: number[], hazir: boolean) => istek<{ degisen: number }>("/hazir", "POST", { kalemIdler, hazir }),
};
