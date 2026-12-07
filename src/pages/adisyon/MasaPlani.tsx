import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Spinner } from "react-bootstrap";
import { IconDeviceFloppy, IconX } from "@tabler/icons-react";
import { MasaOzeti } from "../../services/adisyonService";
import { MASA_PLAN, PlanYeri, birak, planBoyutu, planOlcegi, planYerleri, yerYuvarla } from "../../../Backend/src/services/adisyon/masaPlan";
import { BekleyenMasalar, MasaKutusu } from "./MasaIzgarasi";
import { useKaydedilmemisCikis } from "../../hooks/useKaydedilmemisCikis";

/** Plan alanının iç boşluğu: köşe rozetleri ve gölge kırpılmasın */
const KENAR = 12;

export interface PlanKaydi { masaId: number; x: number; y: number }
/** Düzenle açıldığında ekrandaki kayıtlı yerler (§17 İ8: başka cihaz bu arada kaydettiyse sunucu 409 verir) */
export interface PlanOnceki { masaId: number; x: number | null; y: number | null }

/**
 * Masa planı (docs/TICARI_ADISYON_YOL_HARITASI.md §15 RD17–RD19): bir alanın masaları kaydedilmiş yerlerinde; yeri olmayan masa ilk boş
 * yerde. Tablet ve bilgisayarda (telefonda kutu listesi). duzenleme: masalar fare ya da parmakla sürüklenir (yön tuşlarıyla da),
 * istenen yere (yapışık / aralıklı / çapraz) bırakılır; başka masanın üstüne bırakılan masa eski yerine döner. Alan ekrandan büyükse
 * aşağı ve yana kayar; sürüklerken kenara gelince kendiliğinden kayar. Kaydet ile alanın bütün masa yerleri yazılır.
 */
export const MasaPlani: React.FC<{
  masalar: MasaOzeti[]; onSec: (m: MasaOzeti) => void; bekleyen?: BekleyenMasalar;
  duzenleme?: boolean; onKaydet?: (yerler: PlanKaydi[], onceki: PlanOnceki[]) => Promise<void>; onBitti?: () => void;
}> = ({ masalar, onSec, bekleyen, duzenleme = false, onKaydet, onBitti }) => {
  const kap = useRef<HTMLDivElement>(null);
  const [genislik, setGenislik] = useState(0);
  // §17 İ8: kutunun kullanılabilir yüksekliği ölçülür (dvh desteklemeyen eski tablette "calc(100dvh…)" yok sayılıp sınır kalkıyordu)
  const [yukseklik, setYukseklik] = useState(0);
  const olcRef = useRef<() => void>(() => undefined);
  useLayoutEffect(() => {
    const el = kap.current;
    if (!el) return;
    const olc = olcRef.current = () => {
      setGenislik(Math.max(0, el.clientWidth - 2 * KENAR));
      const ust = el.getBoundingClientRect().top + (window.scrollY || 0);
      setYukseklik(Math.max(MASA_PLAN.yuk + 2 * KENAR, Math.floor((window.visualViewport?.height || window.innerHeight) - Math.max(0, ust - (window.scrollY || 0)) - 16)));
    };
    olc();
    const ro = new ResizeObserver(olc);
    ro.observe(el);
    window.addEventListener("resize", olc);
    window.visualViewport?.addEventListener("resize", olc);
    return () => { ro.disconnect(); window.removeEventListener("resize", olc); window.visualViewport?.removeEventListener("resize", olc); };
  }, []);

  // Düzenlerken: taslak yerler (genişlik dondurulur ki yeri olmayan masalar kaymasın)
  const [taslak, setTaslak] = useState<Map<number, PlanYeri> | null>(null);
  const [donukGen, setDonukGen] = useState(0);
  const [degisti, setDegisti] = useState(false);
  const [uyari, setUyari] = useState<string | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  // §17 İ6: düzenlerken masa taşındıysa (kaydedilmedi) menüden çıkış, sekme kapatma ve Vazgeç sorulur
  const cikis = useKaydedilmemisCikis("", duzenleme && degisti && !kaydediliyor);

  const planMasalari = (t: Map<number, PlanYeri> | null) => masalar.map((m) => {
    const p = t ? t.get(m.masaId) : m.planX !== null && m.planX !== undefined && m.planY !== null && m.planY !== undefined ? { x: m.planX, y: m.planY } : undefined;
    return { masaId: m.masaId, ad: m.ad, planX: p ? p.x : null, planY: p ? p.y : null };
  });
  const yerler = useMemo(() => planYerleri(planMasalari(taslak), taslak ? donukGen : genislik), [masalar, taslak, donukGen, genislik]); // eslint-disable-line react-hooks/exhaustive-deps

  // Düzenle açılınca o anki görünüm taslak olur; kapanınca taslak atılır
  const yerlerRef = useRef(yerler);
  yerlerRef.current = yerler;
  const oncekiRef = useRef<PlanOnceki[]>([]);
  useEffect(() => {
    if (duzenleme) {
      setDonukGen(genislik); setTaslak(new Map(yerlerRef.current));
      oncekiRef.current = masalar.map((m) => ({ masaId: m.masaId, x: m.planX ?? null, y: m.planY ?? null }));
    } else setTaslak(null);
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
      await onKaydet([...yerler].map(([masaId, p]) => ({ masaId, x: p.x, y: p.y })), oncekiRef.current);
      onBitti?.();
    } catch (e: any) {
      setHata(e?.message || "Masa yerleri kaydedilemedi.");
    } finally { setKaydediliyor(false); }
  };

  // Alan boyutu: en uzaktaki masaya göre; düzenlerken iki masa boyu ek yer (masa daha öteye taşınabilsin)
  const ek = duzenleme ? 2 * (MASA_PLAN.gen + MASA_PLAN.aralik) : 0;
  const boyut = planBoyutu([...yerler.values(), ...(surukle ? [surukle] : [])], ek);
  // §17 İ8: düz kipte plan (kenar payı dahil) kutuya sığacak kadar küçülür (Düzenle'de gerçek boyut); en çok PLAN_EN_AZ_OLCEK'e kadar,
  // ötesi kaydırılır. Kutu: ölçülen iç genişlik; yükseklik sınırı kenarlık dahil (border-box) olduğundan 2 px düşülür.
  const kutuGen = genislik + 2 * KENAR;
  const kutuYuk = Math.max(0, yukseklik - 2);
  const tamGen = (duzenleme ? Math.max(boyut.gen, genislik) : boyut.gen) + 2 * KENAR;
  const tamYuk = (duzenleme ? Math.max(boyut.yuk, 3 * (MASA_PLAN.yuk + MASA_PLAN.aralik)) : boyut.yuk) + 2 * KENAR;
  const olcek = duzenleme ? 1 : planOlcegi({ gen: tamGen, yuk: tamYuk }, { gen: kutuGen, yuk: kutuYuk });
  // Uyarı yalnız bir masa gerçekten kutunun dışında kalınca (kenar payının taşması masayı gizlemez)
  const tasiyor = !duzenleme && masalar.length > 0 && ((tamGen - KENAR) * olcek > kutuGen + 1 || (tamYuk - KENAR) * olcek > kutuYuk + 1);
  // Üstte uyarı satırı çıkınca / kalkınca kutunun yeri değişir: yükseklik yeniden ölçülür
  useLayoutEffect(() => { olcRef.current(); }, [tasiyor, duzenleme, !!hata]);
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
          <Button size="sm" variant="outline-secondary" className="flex-shrink-0 text-nowrap" disabled={kaydediliyor} onClick={() => cikis.sor(() => onBitti?.())}><IconX size={15} className="me-1" />Vazgeç</Button>
          <Button size="sm" variant="primary" className="flex-shrink-0 text-nowrap" disabled={kaydediliyor || !masalar.length} onClick={() => void kaydet()}>
            {kaydediliyor ? <Spinner size="sm" className="me-1" /> : <IconDeviceFloppy size={15} className="me-1" />}Kaydet{degisti ? "" : " (değişiklik yok)"}
          </Button>
        </div>
      )}
      {hata && <Alert variant="danger" className="py-1 px-2 small mb-2" role="alert">{hata}</Alert>}
      {!masalar.length && <div className="small text-muted fst-italic">Bu bölgede masa yok (Adisyon › Tanımlar'dan eklenir).</div>}
      {tasiyor && <div className="small fw-semibold mb-1" role="status" style={{ color: "#b45309" }}>Planın tamamı ekrana sığmadı: kalan masalar için planı sağa / aşağı kaydırın.</div>}
      <div ref={kap} aria-label={duzenleme ? "Masa planı (düzenleniyor)" : "Masa planı"} data-olcek={olcek}
        style={{ position: "relative", overflow: "auto", maxHeight: yukseklik || undefined, minHeight: masalar.length ? (MASA_PLAN.yuk + 2 * KENAR) * olcek + 2 : 0,
          borderRadius: 12, border: duzenleme ? "2px dashed #3b82f6" : tasiyor ? "1px dashed #f59e0b" : "1px solid transparent", overscrollBehavior: "contain" }}>
        <div style={{ position: "relative", width: tamGen * olcek, height: tamYuk * olcek }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: tamGen, height: tamYuk,
          ...(olcek !== 1 ? { transform: `scale(${olcek})`, transformOrigin: "0 0" } : {}),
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
      {cikis.pencere}
    </div>
  );
};
