import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Spinner } from "react-bootstrap";
import { IconDeviceFloppy, IconX } from "@tabler/icons-react";
import { MasaOzeti } from "../../services/adisyonService";
import { MASA_PLAN, PlanYeri, birak, planBoyutu, planYerleri, yerYuvarla } from "../../../Backend/src/services/adisyon/masaPlan";
import { BekleyenMasalar, MasaKutusu } from "./MasaIzgarasi";

/** Plan alanının iç boşluğu: köşe rozetleri ve gölge kırpılmasın */
const KENAR = 12;

export interface PlanKaydi { masaId: number; x: number; y: number }

/**
 * Masa planı (docs/TICARI_ADISYON_YOL_HARITASI.md §15 RD17–RD19): bir alanın masaları kaydedilmiş yerlerinde; yeri olmayan masa ilk boş
 * yerde. Tablet ve bilgisayarda (telefonda kutu listesi). duzenleme: masalar fare ya da parmakla sürüklenir (yön tuşlarıyla da),
 * istenen yere (yapışık / aralıklı / çapraz) bırakılır; başka masanın üstüne bırakılan masa eski yerine döner. Alan ekrandan büyükse
 * aşağı ve yana kayar; sürüklerken kenara gelince kendiliğinden kayar. Kaydet ile alanın bütün masa yerleri yazılır.
 */
export const MasaPlani: React.FC<{
  masalar: MasaOzeti[]; onSec: (m: MasaOzeti) => void; bekleyen?: BekleyenMasalar;
  duzenleme?: boolean; onKaydet?: (yerler: PlanKaydi[]) => Promise<void>; onBitti?: () => void;
}> = ({ masalar, onSec, bekleyen, duzenleme = false, onKaydet, onBitti }) => {
  const kap = useRef<HTMLDivElement>(null);
  const [genislik, setGenislik] = useState(0);
  useLayoutEffect(() => {
    const el = kap.current;
    if (!el) return;
    const olc = () => setGenislik(Math.max(0, el.clientWidth - 2 * KENAR));
    olc();
    const ro = new ResizeObserver(olc);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Düzenlerken: taslak yerler (genişlik dondurulur ki yeri olmayan masalar kaymasın)
  const [taslak, setTaslak] = useState<Map<number, PlanYeri> | null>(null);
  const [donukGen, setDonukGen] = useState(0);
  const [degisti, setDegisti] = useState(false);
  const [uyari, setUyari] = useState<string | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [kaydediliyor, setKaydediliyor] = useState(false);

  const planMasalari = (t: Map<number, PlanYeri> | null) => masalar.map((m) => {
    const p = t ? t.get(m.masaId) : m.planX !== null && m.planX !== undefined && m.planY !== null && m.planY !== undefined ? { x: m.planX, y: m.planY } : undefined;
    return { masaId: m.masaId, ad: m.ad, planX: p ? p.x : null, planY: p ? p.y : null };
  });
  const yerler = useMemo(() => planYerleri(planMasalari(taslak), taslak ? donukGen : genislik), [masalar, taslak, donukGen, genislik]); // eslint-disable-line react-hooks/exhaustive-deps

  // Düzenle açılınca o anki görünüm taslak olur; kapanınca taslak atılır
  const yerlerRef = useRef(yerler);
  yerlerRef.current = yerler;
  useEffect(() => {
    if (duzenleme) { setDonukGen(genislik); setTaslak(new Map(yerlerRef.current)); }
    else setTaslak(null);
    setDegisti(false); setUyari(null); setHata(null);
  }, [duzenleme]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Sürükleme (Pointer Events: fare + dokunmatik + kalem) ──
  const [surukle, setSurukle] = useState<{ masaId: number; x: number; y: number } | null>(null);
  const surukleRef = useRef(surukle);
  surukleRef.current = surukle;
  const bas = useRef<{ masaId: number; pointerId: number; px: number; py: number; x0: number; y0: number; sl: number; st: number } | null>(null);
  const ad = (id: number) => masalar.find((m) => m.masaId === id)?.ad ?? "";
  const yerlestir = (masaId: number, x: number, y: number): boolean => {
    const p = birak(yerler, masaId, x, y);
    if (!p) { setUyari(`Masa ${ad(masaId)} başka bir masanın üstüne bırakılamaz; eski yerine döndü.`); return false; }
    const t = new Map(yerler);
    t.set(masaId, p);
    setTaslak(t); setDegisti(true); setUyari(null);
    return true;
  };
  const asagi = (e: React.PointerEvent<HTMLButtonElement>, m: MasaOzeti) => {
    if (!duzenleme || !taslak || kaydediliyor || (e.pointerType === "mouse" && e.button !== 0)) return;
    const p = yerler.get(m.masaId);
    const el = kap.current;
    if (!p || !el) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.currentTarget.focus();
    bas.current = { masaId: m.masaId, pointerId: e.pointerId, px: e.clientX, py: e.clientY, x0: p.x, y0: p.y, sl: el.scrollLeft, st: el.scrollTop };
    setSurukle({ masaId: m.masaId, x: p.x, y: p.y });
  };
  const hareket = (e: React.PointerEvent<HTMLButtonElement>) => {
    const b = bas.current;
    const el = kap.current;
    if (!b || !el || e.pointerId !== b.pointerId) return;
    // Kenara gelince alan kayar (ekrandan büyük planda görünmeyen yere taşınabilsin)
    const r = el.getBoundingClientRect();
    const ESIK = 40, ADIM = 16;
    if (e.clientY > r.bottom - ESIK) el.scrollTop += ADIM; else if (e.clientY < r.top + ESIK) el.scrollTop -= ADIM;
    if (e.clientX > r.right - ESIK) el.scrollLeft += ADIM; else if (e.clientX < r.left + ESIK) el.scrollLeft -= ADIM;
    const x = b.x0 + (e.clientX - b.px) + (el.scrollLeft - b.sl);
    const y = b.y0 + (e.clientY - b.py) + (el.scrollTop - b.st);
    setSurukle({ masaId: b.masaId, x: Math.min(MASA_PLAN.enBuyuk - MASA_PLAN.gen, Math.max(0, x)), y: Math.min(MASA_PLAN.enBuyuk - MASA_PLAN.yuk, Math.max(0, y)) });
  };
  const birakildi = (e: React.PointerEvent<HTMLButtonElement>) => {
    const b = bas.current;
    if (!b || e.pointerId !== b.pointerId) return;
    bas.current = null;
    const s = surukleRef.current;
    setSurukle(null);
    if (!s || (Math.abs(s.x - b.x0) < 3 && Math.abs(s.y - b.y0) < 3)) return; // yerinden oynamadı
    yerlestir(s.masaId, s.x, s.y);
  };
  const iptal = () => { bas.current = null; setSurukle(null); };
  // Yön tuşları: seçili masa 6 px (Shift ile 30 px) kayar
  const tus = (e: React.KeyboardEvent<HTMLButtonElement>, m: MasaOzeti) => {
    if (!duzenleme || !taslak || kaydediliyor) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const p = yerler.get(m.masaId);
    if (!d || !p) return;
    e.preventDefault();
    const adim = MASA_PLAN.adim * (e.shiftKey ? 5 : 1);
    yerlestir(m.masaId, p.x + d[0] * adim, p.y + d[1] * adim);
  };

  const kaydet = async () => {
    if (!onKaydet) return;
    setKaydediliyor(true); setHata(null);
    try {
      await onKaydet([...yerler].map(([masaId, p]) => ({ masaId, x: p.x, y: p.y })));
      onBitti?.();
    } catch (e: any) {
      setHata(e?.message || "Masa yerleri kaydedilemedi.");
    } finally { setKaydediliyor(false); }
  };

  // Alan boyutu: en uzaktaki masaya göre; düzenlerken iki masa boyu ek yer (masa daha öteye taşınabilsin)
  const ek = duzenleme ? 2 * (MASA_PLAN.gen + MASA_PLAN.aralik) : 0;
  const boyut = planBoyutu([...yerler.values(), ...(surukle ? [surukle] : [])], ek);
  const icGen = Math.max(boyut.gen, genislik);
  const icYuk = Math.max(boyut.yuk, duzenleme ? 3 * (MASA_PLAN.yuk + MASA_PLAN.aralik) : 0);
  const hedef = surukle ? yerYuvarla(surukle.x, surukle.y) : null;
  const hedefUygun = surukle ? !!birak(yerler, surukle.masaId, surukle.x, surukle.y) : true;

  return (
    <div>
      {duzenleme && (
        <div className="d-flex align-items-center gap-2 mb-2 p-2 rounded" style={{ background: "#eff6ff", border: "1px solid #bfdbfe" }}>
          {/* Uyarı çubuğun içinde: plan aşağı kaymasın (sürüklerken yer değişmesin) */}
          {uyari
            ? <span className="small fw-semibold" role="alert" style={{ color: "#b45309", flex: "1 1 auto", minWidth: 0 }}>{uyari}</span>
            : <span className="small" style={{ color: "#1e3a8a", flex: "1 1 auto", minWidth: 0 }}>
                <b>Masa düzeni:</b> masaları sürükleyip istediğiniz yere bırakın (yapışık ya da aralıklı). Biraz binen masa komşusuna yapışır, üst üste bırakılan eski yerine döner. Yön tuşları da taşır.
              </span>}
          <Button size="sm" variant="outline-secondary" className="flex-shrink-0 text-nowrap" disabled={kaydediliyor} onClick={() => onBitti?.()}><IconX size={15} className="me-1" />Vazgeç</Button>
          <Button size="sm" variant="primary" className="flex-shrink-0 text-nowrap" disabled={kaydediliyor || !masalar.length} onClick={() => void kaydet()}>
            {kaydediliyor ? <Spinner size="sm" className="me-1" /> : <IconDeviceFloppy size={15} className="me-1" />}Kaydet{degisti ? "" : " (değişiklik yok)"}
          </Button>
        </div>
      )}
      {hata && <Alert variant="danger" className="py-1 px-2 small mb-2" role="alert">{hata}</Alert>}
      {!masalar.length && <div className="small text-muted fst-italic">Bu bölgede masa yok (Adisyon › Tanımlar'dan eklenir).</div>}
      <div ref={kap} aria-label={duzenleme ? "Masa planı (düzenleniyor)" : "Masa planı"}
        style={{ position: "relative", overflow: "auto", maxHeight: "calc(100dvh - 210px)", minHeight: masalar.length ? MASA_PLAN.yuk + 2 * KENAR : 0,
          borderRadius: 12, border: duzenleme ? "2px dashed #3b82f6" : "1px solid transparent", overscrollBehavior: "contain" }}>
        <div style={{ position: "relative", width: icGen + 2 * KENAR, height: icYuk + 2 * KENAR,
          ...(duzenleme ? { backgroundImage: "radial-gradient(#cbd5e1 1.2px, transparent 1.2px)", backgroundSize: `${MASA_PLAN.adim * 5}px ${MASA_PLAN.adim * 5}px`, backgroundPosition: `${KENAR}px ${KENAR}px` } : {}) }}>
          {hedef && (
            <div aria-hidden style={{ position: "absolute", left: KENAR + hedef.x, top: KENAR + hedef.y, width: MASA_PLAN.gen, height: MASA_PLAN.yuk, borderRadius: 12, pointerEvents: "none",
              border: `2px dashed ${hedefUygun ? "#16a34a" : "#dc2626"}`, background: hedefUygun ? "rgba(22,163,74,.10)" : "rgba(220,38,38,.12)" }} />
          )}
          {masalar.map((m) => {
            const suruklenen = surukle?.masaId === m.masaId;
            const p = suruklenen ? surukle! : yerler.get(m.masaId);
            if (!p) return null;
            return (
              <MasaKutusu key={m.masaId} m={m} plan bk={bekleyen?.get(m.masaId)}
                aria-roledescription={duzenleme ? "taşınabilir masa" : undefined}
                onClick={duzenleme ? (e) => e.preventDefault() : () => onSec(m)}
                onPointerDown={duzenleme ? (e) => asagi(e, m) : undefined}
                onPointerMove={duzenleme ? hareket : undefined}
                onPointerUp={duzenleme ? birakildi : undefined}
                onPointerCancel={duzenleme ? iptal : undefined}
                onKeyDown={duzenleme ? (e) => tus(e, m) : undefined}
                stil={{ left: KENAR + p.x, top: KENAR + p.y, zIndex: suruklenen ? 5 : undefined,
                  ...(duzenleme ? { cursor: suruklenen ? "grabbing" : "grab", touchAction: "none", userSelect: "none" } : {}),
                  ...(suruklenen ? { boxShadow: "0 10px 24px rgba(15,23,42,.35)", opacity: 0.92 } : {}) }} />
            );
          })}
        </div>
      </div>
    </div>
  );
};
