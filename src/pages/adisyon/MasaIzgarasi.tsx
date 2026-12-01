import React, { useEffect, useState } from "react";
import { IconBell, IconUsers } from "@tabler/icons-react";
import { MasaDurumu, MasaOzeti } from "../../services/adisyonService";
import { para } from "../../services/ticariService";
import { masaGorunumu, sureYaz } from "../../../Backend/src/services/adisyon/adisyonHesap";
import { MASA_PLAN } from "../../../Backend/src/services/adisyon/masaPlan";

/**
 * Masa kutusu renkleri (TA26; 28.11.2026 MS2, docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md): boş / oturuldu (sipariş yok) /
 * siparişli / hesap istendi. Dolu durumlar koyu zemin + beyaz yazı (uzaktan seçilsin); temanın ezmemesi için sabit renk.
 */
export const MASA_RENK = {
  bos: { zemin: "#ffffff", kenar: "#cbd5e1", yazi: "#334155", ad: "Boş" },
  oturuldu: { zemin: "#7c3aed", kenar: "#5b21b6", yazi: "#ffffff", ad: "Oturuldu" },
  dolu: { zemin: "#dc2626", kenar: "#991b1b", yazi: "#ffffff", ad: "Siparişli" },
  hesap: { zemin: "#ea580c", kenar: "#9a3412", yazi: "#ffffff", ad: "Hesap istendi" },
} as const;

/** Bu cihazda saklı gönderilmemiş sipariş (§12 PC10, garson): masa kimliği → kalem / tutar */
export type BekleyenMasalar = Map<number, { kalem: number; tutar: number; belirsiz: boolean }>;

type KutuOzellik = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "style"> & {
  m: MasaOzeti; buyuk?: boolean; bk?: { kalem: number } | null;
  /** Masa planında (§15 RD17): sabit boyut (MASA_PLAN), "hazır" / "gönderilmemiş" köşe rozeti (kutu büyümesin) */
  plan?: boolean;
  stil?: React.CSSProperties;
};

/** Tek masa kutusu: ızgara (liste) ve plan ortak */
export const MasaKutusu: React.FC<KutuOzellik> = ({ m, buyuk, bk, plan, stil, ...dugme }) => {
  const g = masaGorunumu(m.adisyon?.durum ?? null, m.adisyon ? m.adisyon.kalemSayisi : null);
  const r = MASA_RENK[g];
  const rozet: React.CSSProperties = { position: "absolute", zIndex: 1, borderRadius: 6, padding: "0 6px", fontSize: 12, fontWeight: 800, whiteSpace: "nowrap", boxShadow: "0 1px 2px rgba(0,0,0,.2)" };
  return (
    <button type="button" aria-label={`Masa ${m.ad} ${r.ad}${m.adisyon && g !== "oturuldu" ? ` ${para(m.adisyon.toplam)} TL` : ""}${bk ? ` ${bk.kalem} kalem gönderilmemiş` : ""}`} {...dugme}
      style={{ ...(plan ? { position: "absolute", width: MASA_PLAN.gen, height: MASA_PLAN.yuk, overflow: "visible" } : { minHeight: buyuk ? 96 : 104 }),
        borderRadius: 12, border: bk ? "4px solid #f59e0b" : `2px solid ${r.kenar}`, background: r.zemin, color: r.yazi, padding: "6px 8px", textAlign: "left",
        boxShadow: bk ? "0 0 0 2px #fde68a" : "0 1px 3px rgba(0,0,0,.06)", ...stil }}>
      <div className="d-flex align-items-start">
        <span className="fw-bold text-truncate" style={{ fontSize: buyuk ? 20 : 22, lineHeight: 1 }}>{m.ad}</span>
        {m.adisyon?.kisiSayisi ? <span className="ms-auto small d-flex align-items-center gap-1"><IconUsers size={12} />{m.adisyon.kisiSayisi}</span> : m.kisi ? <span className="ms-auto small text-nowrap" style={{ opacity: 0.6 }}>{m.kisi} kişilik</span> : null}
      </div>
      {m.adisyon ? (
        <>
          {!!m.adisyon.hazirSayisi && (plan
            ? <span className="d-flex align-items-center gap-1" style={{ ...rozet, top: -9, right: -8, background: "#16a34a", color: "#fff", border: "1px solid #ffffff" }}><IconBell size={12} />{m.adisyon.hazirSayisi} hazır</span>
            : <div className="d-flex align-items-center gap-1 mt-1" style={{ background: "#16a34a", color: "#fff", border: "1px solid #ffffff", borderRadius: 6, padding: "0 6px", fontSize: 12, fontWeight: 700, width: "fit-content" }}><IconBell size={12} />{m.adisyon.hazirSayisi} hazır</div>)}
          {g === "oturuldu"
            ? <div className="fw-bold mt-1" style={{ fontSize: buyuk ? 14 : 15 }}>Oturuldu</div>
            : <div className="fw-bold mt-1 text-nowrap" style={{ fontSize: buyuk ? 15 : 16 }}>{para(m.adisyon.toplam)} TL</div>}
          <div className="small d-flex justify-content-between" style={{ opacity: 0.92 }}><span className="text-nowrap">{sureYaz(m.adisyon.acikDakika)}</span>{m.adisyon.garson && <span className="text-truncate ms-1">{m.adisyon.garson}</span>}</div>
        </>
      ) : (
        <div className="small mt-3" style={{ opacity: 0.55 }}>Boş</div>
      )}
      {bk && (plan
        ? <span style={{ ...rozet, bottom: -11, left: 6, background: "#fbbf24", color: "#451a03" }}>{bk.kalem} gönderilmemiş</span>
        : <div className="mt-1" style={{ background: "#fbbf24", color: "#451a03", borderRadius: 6, padding: "1px 6px", fontSize: 12, fontWeight: 800, width: "fit-content" }}>{bk.kalem} gönderilmemiş</div>)}
    </button>
  );
};

/**
 * Masa ızgarası (liste): telefonda masalar ekranı (§15 RD19) ve masa seçme pencereleri (taşı / birleştir; "tumu" ile bütün alanlar,
 * alan başlıklı). bekleyen: bu cihazda saklı gönderilmemiş sipariş (§12 PC10, garson) — kutuda sarı kenar + "N gönderilmemiş" etiketi.
 */
export const MasaIzgarasi: React.FC<{ durum: MasaDurumu; bolge: number | "tumu" | null; onSec: (m: MasaOzeti) => void; buyuk?: boolean; bekleyen?: BekleyenMasalar }> = ({ durum, bolge, onSec, buyuk, bekleyen }) => {
  const masalar = durum.bolgeler.filter((b) => bolge === "tumu" || b.bolgeId === bolge);
  return (
    <div className="d-flex flex-column gap-3">
      {masalar.map((b) => (
        <div key={b.bolgeId}>
          {bolge === "tumu" && <div className="fw-bold small text-muted mb-1">{b.ad}</div>}
          {!b.masalar.length && <div className="small text-muted fst-italic">Bu bölgede masa yok (Adisyon › Tanımlar'dan eklenir).</div>}
          <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${buyuk ? 104 : 128}px, 1fr))`, gap: 10 }}>
            {b.masalar.map((m) => <MasaKutusu key={m.masaId} m={m} buyuk={buyuk} bk={bekleyen?.get(m.masaId)} onClick={() => onSec(m)} />)}
          </div>
        </div>
      ))}
    </div>
  );
};

/**
 * Telefon mu (§15 RD19): dar ekran ya da yatay telefon (alçak ekran). Telefonda masa planı yerine kutu listesi; tablet ve bilgisayarda plan.
 */
export const TELEFON_SORGUSU = "(max-width: 767px), (max-height: 500px)";
export function useTelefonEkrani(): boolean {
  const [dar, setDar] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(TELEFON_SORGUSU).matches);
  useEffect(() => {
    const m = window.matchMedia?.(TELEFON_SORGUSU);
    if (!m) return;
    const f = () => setDar(m.matches);
    f();
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return dar;
}

/** Ekran en son açılan alanla açılır (§15 RD18): bu bilgisayarda saklanan alan hâlâ varsa o, yoksa ilk alan */
export function alanSec(durum: MasaDurumu | null, istenen: number | null): number | null {
  const l = durum?.bolgeler || [];
  if (istenen !== null && l.some((b) => b.bolgeId === istenen)) return istenen;
  return l[0]?.bolgeId ?? null;
}
export function sonAlanOku(anahtar: string): number | null {
  try { const v = Number(localStorage.getItem(anahtar)); return Number.isInteger(v) && v > 0 ? v : null; } catch { return null; }
}
export function sonAlanYaz(anahtar: string, id: number): void {
  try { localStorage.setItem(anahtar, String(id)); } catch { /* gizli pencere vb.: hatırlanmaz */ }
}
