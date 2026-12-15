// Piyasa kaynak denetimi — admin paneli API istemcisi (docs/PIYASA_YOL_HARITASI.md "Kaynak denetimi")
import { AdminApiHatasi, OTURUM_BITTI_OLAYI, tokenOku, tokenYaz } from "./adminApi";

const API_KOK = "/api/v1/admin";

export type BulguSeviye = "hata" | "uyari" | "bilgi";
export type BulguTur = "baglanti" | "bos" | "taban" | "eksik" | "bayat" | "yeni" | "olcek" | "aralik";
export type DenetimNedeni = "ekran" | "gunluk" | "elle";

export interface Bulgu {
  tur: BulguTur;
  seviye: BulguSeviye;
  kalem?: string;
  mesaj: string;
  ilkGorulme: string;
  sonGorulme: string;
}

export interface KaynakDenetimi {
  kod: string;
  ad: string;
  site: string;
  panoda: boolean;
  durum: "canli" | "bekliyor" | "kopuk";
  hata: string | null;
  sonVeri: string | null;
  satir: number;
  ortak: number;
  bildirilenAralikSn: number | null;
  bulgular: Bulgu[];
  denetlendi: string;
  neden: DenetimNedeni;
}

export interface DenetimDurumu {
  sonDenetim: string | null;
  neden: DenetimNedeni | null;
  tabanUretim: string | null;
  olcekEsigiYuzde: number;
  kaynaklar: KaynakDenetimi[];
}

/** Menü rozeti: hata + uyarı sayısı ve en ağır seviye */
export const denetimSayaci = (d: DenetimDurumu | null): { sayi: number; hataVar: boolean } => {
  const bulgular = (d?.kaynaklar ?? []).flatMap((k) => k.bulgular).filter((b) => b.seviye !== "bilgi");
  return { sayi: bulgular.length, hataVar: bulgular.some((b) => b.seviye === "hata") };
};

async function istek<T>(yontem: string, yol: string): Promise<T> {
  const token = tokenOku();
  let yanit: Response;
  try {
    yanit = await fetch(`${API_KOK}${yol}`, {
      method: yontem,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: "omit",
      cache: "no-store",
    });
  } catch {
    throw new AdminApiHatasi(0, "Sunucuya ulaşılamadı.");
  }
  const json = await yanit.json().catch(() => null);
  if (!yanit.ok) {
    if (yanit.status === 401) {
      tokenYaz(null);
      window.dispatchEvent(new Event(OTURUM_BITTI_OLAYI));
    }
    throw new AdminApiHatasi(yanit.status, json?.message || `İstek başarısız (${yanit.status}).`);
  }
  return json?.data as T;
}

export const PIYASA_DENETIM_DEGISTI = "likya-admin-piyasa-denetim-degisti";

export const piyasaDenetimApi = {
  durum: () => istek<DenetimDurumu>("GET", "/piyasa-denetim"),
  /** Sitelere bağlanıp ~30 sn bekler */
  calistir: () => istek<DenetimDurumu>("POST", "/piyasa-denetim/calistir"),
};
