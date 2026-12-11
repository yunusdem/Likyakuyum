import { env } from "../../config/env.config.js";
import { normalizeServerName } from "../../config/mssql.config.js";
import { ApiError } from "../../utils/ApiError.js";

/**
 * Seçerek silme sürerken firmanın duraklaması (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V21, V24).
 * Silme işi tek süreçte (pm2 likya-backend) koşar; durum bellekte tutulur. Silinen veritabanına gelen bütün kayıt istekleri
 * (GET dışı) 423 + errors.kod = SERVIS_DURAKLAMA ile geri çevrilir; açık ekranlar /auth/oturum yoklamasından uyarıyı alır.
 * Silme işinin kendisi depo fonksiyonlarını doğrudan çağırdığı için bu kapıdan geçmez.
 */

export interface DuraklamaDurumu {
  silmeId: number;
  veritabani: string;
  yapan: string;
  baslangic: string;
  asama: "YEDEK" | "SILME" | "DEVIR" | "GERI_YUKLEME";
  toplam: number;
  islenen: number;
}

const aktif = new Map<string, DuraklamaDurumu>();

export const veritabaniAnahtari = (dbServer: string | undefined | null, dbName: string | undefined | null): string =>
  `${normalizeServerName(dbServer || "localhost").toLowerCase()}|${String(dbName || "").toLowerCase()}`;

/** Kayıt isteği sayılmayanlar: okuma, oturum işleri ve servis ekranının kendisi */
const SERBEST_ONEKLER = [`${env.API_PREFIX}/auth/`.toLowerCase(), `${env.API_PREFIX}/servis/`.toLowerCase()];

export const SilmeDuraklama = {
  baslat(anahtar: string, d: DuraklamaDurumu): boolean {
    if (aktif.has(anahtar)) return false;
    aktif.set(anahtar, d);
    return true;
  },
  guncelle(anahtar: string, d: Partial<DuraklamaDurumu>): void {
    const v = aktif.get(anahtar);
    if (v) aktif.set(anahtar, { ...v, ...d });
  },
  bitir(anahtar: string): void {
    aktif.delete(anahtar);
  },
  durum(anahtar: string): DuraklamaDurumu | null {
    return aktif.get(anahtar) ?? null;
  },
  /** Arka plan işleri (e-Belge kuyruğu, online sipariş uygulayıcısı) bu veritabanını atlar mı (V30) */
  suruyorMu(dbServer: string | undefined | null, dbName: string | undefined | null): boolean {
    return aktif.size > 0 && !!dbName && aktif.has(veritabaniAnahtari(dbServer, dbName));
  },
  /**
   * Garson / mutfak / masa misafiri / mobil cari jetonları (authenticate'ten geçmez, V30): jetonun veritabanında silme sürüyorsa
   * kayıt isteği 423 alır. Jeton yenileme, çıkış, şifre ve veritabanı seçimi serbest (firma verisine yazmaz).
   */
  cihazEngeli(method: string, url: string, yol: string, ctx: { dbServer?: string | null; dbName?: string | null } | null | undefined): ApiError | undefined {
    if (/^\/(yenile|cikis|sifre|veritabani)\/?$/i.test(yol || "")) return undefined;
    return this.engel(method, url, ctx?.dbServer ?? undefined, ctx?.dbName ?? undefined);
  },
  /** authenticate sonunda: veritabanında silme sürüyorsa kayıt isteğini durdurur */
  engel(method: string, url: string, dbServer: string | undefined, dbName: string | undefined): ApiError | undefined {
    if (!aktif.size || !dbName) return undefined;
    const m = method.toUpperCase();
    if (m === "GET" || m === "HEAD" || m === "OPTIONS") return undefined;
    const yol = url.toLowerCase();
    if (SERBEST_ONEKLER.some((o) => yol.startsWith(o))) return undefined;
    const d = aktif.get(veritabaniAnahtari(dbServer, dbName));
    if (!d) return undefined;
    return new ApiError(
      423 as any,
      `Servis işlemi sürüyor (${d.veritabani} veritabanında veri silme). Bitene kadar hiçbir giriş yapmayın; ekran kendiliğinden açılacak.`,
      { kod: "SERVIS_DURAKLAMA", duraklama: d }
    );
  },
};
