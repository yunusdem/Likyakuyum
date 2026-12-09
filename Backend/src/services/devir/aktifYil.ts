import { adminYapilandirildiMi } from "../../config/adminDb.config.js";
import { env } from "../../config/env.config.js";
import { DevirSqlRepository } from "../../models/admin/devirSql.repository.js";

/**
 * Aktif yıl çözücüsü (docs/DEVIR_YOL_HARITASI.md §5, K23): geçiş anı gelmiş (anahtarları yeni yıla taşınmış) bir devrin eski yıl
 * firması için yeni yıl firma kimliği. Garson / mutfak / misafir / QR menü gibi müşteri numarasıyla firma bulan dış bağlantılar geçişten
 * sonra eski yılı seçmez. Merkez yoksa (kurulum) ya da devir tablosu kurulu değilse hep null. 30 sn önbellek.
 */
const ONBELLEK_MS = 30_000;
const onbellek = new Map<number, { t: number; v: number | null }>();

export async function yeniYilaGectiyse(firmaId: number): Promise<number | null> {
  if (env.KURULUM_MODU || !adminYapilandirildiMi() || !Number.isInteger(firmaId) || firmaId <= 0) return null;
  const o = onbellek.get(firmaId);
  if (o && Date.now() - o.t < ONBELLEK_MS) return o.v;
  let v: number | null = null;
  try {
    const d = await DevirSqlRepository.kaynaktanGecerli(firmaId);
    if (d && d.durum === "TAMAM" && d.gecisYapildi && d.hedefFirmaId) v = d.hedefFirmaId;
  } catch {
    v = null; // merkez erişilemiyorsa firma olduğu gibi kullanılır
  }
  if (onbellek.size > 5000) onbellek.clear();
  onbellek.set(firmaId, { t: Date.now(), v });
  return v;
}

/** Devir zincirinin ucu: geçişi yapılmış yıllar atlanır (en çok 5 adım) */
export async function aktifYilFirmasi(firmaId: number): Promise<number> {
  let id = firmaId;
  for (let i = 0; i < 5; i++) {
    const y = await yeniYilaGectiyse(id);
    if (!y || y === id) break;
    id = y;
  }
  return id;
}

export const aktifYilOnbelleginiTemizle = (): void => onbellek.clear();
