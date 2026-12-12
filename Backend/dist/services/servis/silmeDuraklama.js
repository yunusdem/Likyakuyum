import { env } from "../../config/env.config.js";
import { normalizeServerName } from "../../config/mssql.config.js";
import { ApiError } from "../../utils/ApiError.js";
const aktif = new Map();
export const veritabaniAnahtari = (dbServer, dbName) => `${normalizeServerName(dbServer || "localhost").toLowerCase()}|${String(dbName || "").toLowerCase()}`;
/** Kayıt isteği sayılmayanlar: okuma, oturum işleri ve servis ekranının kendisi */
const SERBEST_ONEKLER = [`${env.API_PREFIX}/auth/`.toLowerCase(), `${env.API_PREFIX}/servis/`.toLowerCase()];
export const SilmeDuraklama = {
    baslat(anahtar, d) {
        if (aktif.has(anahtar))
            return false;
        aktif.set(anahtar, d);
        return true;
    },
    guncelle(anahtar, d) {
        const v = aktif.get(anahtar);
        if (v)
            aktif.set(anahtar, { ...v, ...d });
    },
    bitir(anahtar) {
        aktif.delete(anahtar);
    },
    durum(anahtar) {
        return aktif.get(anahtar) ?? null;
    },
    /** Arka plan işleri (e-Belge kuyruğu, online sipariş uygulayıcısı) bu veritabanını atlar mı (V30) */
    suruyorMu(dbServer, dbName) {
        return aktif.size > 0 && !!dbName && aktif.has(veritabaniAnahtari(dbServer, dbName));
    },
    /**
     * Garson / mutfak / masa misafiri / mobil cari jetonları (authenticate'ten geçmez, V30): jetonun veritabanında silme sürüyorsa
     * kayıt isteği 423 alır. Jeton yenileme, çıkış, şifre ve veritabanı seçimi serbest (firma verisine yazmaz).
     */
    cihazEngeli(method, url, yol, ctx) {
        if (/^\/(yenile|cikis|sifre|veritabani)\/?$/i.test(yol || ""))
            return undefined;
        return this.engel(method, url, ctx?.dbServer ?? undefined, ctx?.dbName ?? undefined);
    },
    /** authenticate sonunda: veritabanında silme sürüyorsa kayıt isteğini durdurur */
    engel(method, url, dbServer, dbName) {
        if (!aktif.size || !dbName)
            return undefined;
        const m = method.toUpperCase();
        if (m === "GET" || m === "HEAD" || m === "OPTIONS")
            return undefined;
        const yol = url.toLowerCase();
        if (SERBEST_ONEKLER.some((o) => yol.startsWith(o)))
            return undefined;
        const d = aktif.get(veritabaniAnahtari(dbServer, dbName));
        if (!d)
            return undefined;
        return new ApiError(423, `Servis işlemi sürüyor (${d.veritabani} veritabanında veri silme). Bitene kadar hiçbir giriş yapmayın; ekran kendiliğinden açılacak.`, { kod: "SERVIS_DURAKLAMA", duraklama: d });
    },
};
