import React, { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Form, InputGroup, Modal, Spinner, Table } from "react-bootstrap";
import { IconBinoculars, IconCheck, IconSearch, IconX } from "@tabler/icons-react";
import CodeLookupInput from "../../components/common/CodeLookupInput";

/**
 * Rapor parametre "dürbün"ü (yönetici isteği 14.09.2026): cari / vezne / para seçimleri
 * projedeki dürbün desenine uyar (CodeLookupInput + arama penceresi). Pencerede kod ve yanındaki
 * alanlarda (ad, VKN, telefon…) aranır; tek ya da çoklu seçim yapılır. LookupModal tek seçimli olduğu
 * için burada çoklu seçim de destekleyen ayrı bir pencere kullanılır; ortak bileşenlere dokunulmaz.
 */

export interface SecimKolon<T> { baslik: string; genislik?: string; hiza?: "left" | "center" | "right"; deger: (x: T) => React.ReactNode }

export interface SecimPenceresiProps<T> {
  show: boolean; onHide: () => void; title: string; items: T[]; yukleniyor?: boolean;
  kolonlar: SecimKolon<T>[];
  /** Arama metni bu alanlarda aranır (küçük/büyük harf duyarsız) */
  aramaAlanlari: (x: T) => (string | number | null | undefined)[];
  anahtar: (x: T) => string;
  aramaYerTutucu?: string;
  coklu?: boolean;
  secili?: string[];
  onSec: (secilen: T[]) => void;
  /**
   * Verilirse liste sunucudan aranır (items kullanılmaz): pencere açılınca ve yazdıkça (250 ms bekleyip) çağrılır, yalnız eşleşen ilk kayıtları döndürür.
   * Büyük cari listesinde (RARE 18.993 kart) bütün listeyi indirip süzmek yerine (15.12.2026).
   */
  sunucuArama?: (metin: string) => Promise<{ kayitlar: T[]; toplam: number }>;
}

const kucult = (v: unknown) => String(v ?? "").toLocaleLowerCase("tr-TR");
/** Pencerede en çok bu kadar satır çizilir; fazlası için arama daraltılır (19 bin satırı çizmek pencereyi ~15 sn donduruyordu). */
const GOSTERIM_SINIRI = 300;

export function SecimPenceresi<T>({ show, onHide, title, items, yukleniyor, kolonlar, aramaAlanlari, anahtar, aramaYerTutucu, coklu, secili, onSec, sunucuArama }: SecimPenceresiProps<T>) {
  const [arama, setArama] = useState("");
  const [isaretli, setIsaretli] = useState<Set<string>>(new Set());
  const isaretliRef = useRef<Set<string>>(new Set());
  const [imlec, setImlec] = useState<string | null>(null);
  const aramaRef = useRef<HTMLInputElement>(null);
  const [sunucu, setSunucu] = useState<{ kayitlar: T[]; toplam: number; yukleniyor: boolean; hata: string }>({ kayitlar: [], toplam: 0, yukleniyor: false, hata: "" });
  const sunucuSira = useRef(0);
  /** Sunucu kipinde işaretlenen kayıtlar (arama değişince listeden düşseler de seçimde kalsınlar) */
  const bilinen = useRef(new Map<string, T>());

  useEffect(() => {
    if (show) {
      setArama("");
      const initial = new Set(secili || []);
      setIsaretli(initial);
      isaretliRef.current = initial;
      setImlec(null);
    }
  }, [show, secili]);

  // Satır içi verilen işlevler her çizimde yenilenir; arama yalnız pencere açılınca ve metin değişince yapılsın
  const sunucuAramaRef = useRef(sunucuArama);
  sunucuAramaRef.current = sunucuArama;
  const anahtarRef = useRef(anahtar);
  anahtarRef.current = anahtar;
  const sunucuKipi = !!sunucuArama;
  useEffect(() => {
    if (!show || !sunucuKipi) return;
    const sira = ++sunucuSira.current;
    setSunucu(o => ({ ...o, yukleniyor: true, hata: "" }));
    const zamanlayici = setTimeout(() => {
      const ara = sunucuAramaRef.current;
      if (!ara) return;
      ara(arama.trim()).then(
        s => { if (sira !== sunucuSira.current) return; s.kayitlar.forEach(x => bilinen.current.set(anahtarRef.current(x), x)); setSunucu({ kayitlar: s.kayitlar, toplam: s.toplam, yukleniyor: false, hata: "" }); },
        (e: any) => { if (sira === sunucuSira.current) setSunucu({ kayitlar: [], toplam: 0, yukleniyor: false, hata: e?.message || "Arama yapılamadı." }); });
    }, arama.trim() ? 250 : 0);
    return () => clearTimeout(zamanlayici);
  }, [show, arama, sunucuKipi]);

  const suzulmus = useMemo(() => {
    if (sunucuArama) return sunucu.kayitlar;
    const t = kucult(arama.trim());
    if (!t) return items;
    const parcalar = t.split(/\s+/).filter(Boolean);
    return items.filter(x => { const metin = aramaAlanlari(x).map(kucult).join(" "); return parcalar.every(pp => metin.includes(pp)); });
  }, [items, arama, aramaAlanlari, sunucuArama, sunucu.kayitlar]);
  const gorunen = useMemo(() => suzulmus.slice(0, GOSTERIM_SINIRI), [suzulmus]);
  const toplamKayit = sunucuArama ? sunucu.toplam : suzulmus.length;
  const isaretlenenler = () => sunucuArama
    ? [...isaretliRef.current].map(k => bilinen.current.get(k) ?? items.find(x => anahtar(x) === k)).filter((x): x is T => x !== undefined)
    : items.filter(x => isaretliRef.current.has(anahtar(x)));

  const sec = (x: T) => {
    if (coklu) {
      const k = anahtar(x);
      setIsaretli(o => {
        const n = new Set(o);
        if (n.has(k)) n.delete(k);
        else n.add(k);
        isaretliRef.current = n;
        return n;
      });
      setImlec(k);
    } else {
      onSec([x]);
      onHide();
    }
  };

  /** Satıra tıklama (yönetici isteği 14.09.2026): ilk tık yalnızca üzerine gelir, aynı satıra ikinci tık seçer / işaretler. */
  const tikla = (x: T) => { const k = anahtar(x); if (k === imlec) sec(x); else setImlec(k); };

  /** Çift tıklama: önceden işaretliler ve çift tıklanan satır işaretli şekilde seçilip modalı kapatır */
  const ciftTikla = (x: T) => {
    if (coklu) {
      const k = anahtar(x);
      const n = new Set(isaretliRef.current);
      n.add(k);
      isaretliRef.current = n;
      setIsaretli(n);
      const secilenler = isaretlenenler();
      onSec(secilenler);
      onHide();
    } else {
      onSec([x]);
      onHide();
    }
  };

  const onayla = () => {
    if (coklu) {
      onSec(isaretlenenler());
      onHide();
      return;
    }
    const hedef = (imlec && suzulmus.find(x => anahtar(x) === imlec)) || suzulmus[0];
    if (hedef) { onSec([hedef]); onHide(); }
  };
  const klavye = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === "Enter") { e.preventDefault(); if (coklu && imlec) { const x = suzulmus.find(y => anahtar(y) === imlec); if (x) { sec(x); return; } } onayla(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); if (!gorunen.length) return;
      const i = gorunen.findIndex(x => anahtar(x) === imlec);
      const yeni = e.key === "ArrowDown" ? Math.min(i + 1, gorunen.length - 1) : Math.max(i - 1, 0);
      setImlec(anahtar(gorunen[yeni]));
    }
  };
  useEffect(() => { if (imlec) document.querySelector(".rapor-secim-imlec")?.scrollIntoView({ block: "nearest" }); }, [imlec]);

  return (
    <Modal show={show} onHide={onHide} size="lg" centered backdrop="static" onKeyDown={klavye} onEntered={() => aramaRef.current?.focus()}>
      <Modal.Header closeButton className="py-2 bg-light">
        <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2"><IconBinoculars size={20} className="text-primary" />{title}</Modal.Title>
      </Modal.Header>
      <Modal.Body className="p-3">
        <InputGroup className="mb-2">
          <InputGroup.Text className="bg-white border-end-0"><IconSearch size={16} className="text-secondary" /></InputGroup.Text>
          <Form.Control ref={aramaRef} className="border-start-0" placeholder={aramaYerTutucu || "Kod, ad veya diğer alanlarla arayın…"} value={arama} onChange={e => { setArama(e.target.value); setImlec(null); }} />
          {arama && <Button variant="outline-secondary" className="bg-white" onClick={() => { setArama(""); aramaRef.current?.focus(); }}><IconX size={14} /></Button>}
        </InputGroup>
        <div className="d-flex justify-content-between align-items-center mb-2 small text-muted px-1">
          <span>{coklu ? "İlk tık satırın üzerine gelir, ikinci tık işaretler; çift tık seçip onaylar." : "İlk tık satırın üzerine gelir, ikinci tık veya çift tık seçer; ↑↓ ve Enter de kullanılabilir."}</span>
          {coklu ? <Badge bg="primary">{isaretli.size} seçili</Badge> : null}
        </div>
        <style>{`
          /* _user.scss'teki genel "tbody tr:hover > td" kuralı !important ile gri boyar; burada daha yüksek özgüllükle eziliyor.
             İmleç (ilk tık) satırı düz mavi, işaretli (ikinci tık) satır yeşil — fare üzerinde olsun olmasın aynı (yönetici isteği 16.09.2026). */
          table.rapor-secim-tablo tbody tr.rapor-secim-isaretli > td, table.rapor-secim-tablo tbody tr.rapor-secim-isaretli:hover > td {
            background: #dcfce7 !important; background-color: #dcfce7 !important; box-shadow: inset 0 0 0 9999px #dcfce7 !important; --bs-table-accent-bg: #dcfce7 !important; --bs-table-bg-state: #dcfce7 !important; color: #14532d !important; }
          table.rapor-secim-tablo tbody tr.rapor-secim-imlec > td, table.rapor-secim-tablo tbody tr.rapor-secim-imlec:hover > td,
          table.rapor-secim-tablo tbody tr.rapor-secim-isaretli.rapor-secim-imlec > td, table.rapor-secim-tablo tbody tr.rapor-secim-isaretli.rapor-secim-imlec:hover > td {
            background: #bfdbfe !important; background-color: #bfdbfe !important; box-shadow: inset 0 0 0 9999px #bfdbfe !important; --bs-table-accent-bg: #bfdbfe !important; --bs-table-bg-state: #bfdbfe !important; color: #1e3a8a !important; }
        `}</style>
        <div className="border rounded" style={{ maxHeight: 380, overflowY: "auto" }}>
          {sunucuArama && sunucu.hata ? <div className="p-4 text-center text-danger">{sunucu.hata}</div>
            : (sunucuArama ? sunucu.yukleniyor && !sunucu.kayitlar.length : yukleniyor) ? <div className="p-4 text-center text-muted"><Spinner size="sm" animation="border" className="me-2" />{sunucuArama ? "Aranıyor…" : "Yükleniyor…"}</div>
            : !suzulmus.length ? <div className="p-4 text-center text-muted">{sunucuArama ? (arama.trim() ? "Arama ölçütüne uygun kayıt yok." : "Kayıt bulunamadı.") : items.length ? "Arama ölçütüne uygun kayıt yok." : "Kayıt bulunamadı."}</div>
            : <Table hover size="sm" className="mb-0 align-middle rapor-secim-tablo">
              <thead className="table-light sticky-top"><tr>
                <th style={{ width: 36 }} className="text-center">{coklu ? "✓" : "#"}</th>
                {kolonlar.map((k, i) => <th key={i} style={k.genislik ? { width: k.genislik } : undefined} className={k.hiza === "center" ? "text-center" : k.hiza === "right" ? "text-end" : ""}>{k.baslik}</th>)}
                {!coklu && <th style={{ width: 60 }} />}
              </tr></thead>
              <tbody>
                {gorunen.map((x, i) => { const k = anahtar(x); const im = k === imlec, isr = isaretli.has(k);
                  // Renk hücre stilinde verilir: Bootstrap'in hover gölgesi (inset box-shadow) ve tablo değişkenleri satır rengini ezemez.
                  const hucre: React.CSSProperties | undefined = im ? { backgroundColor: "#bfdbfe", boxShadow: "none" } : isr ? { backgroundColor: "#dcfce7", boxShadow: "none" } : undefined;
                  return <tr key={k} style={{ cursor: "pointer", userSelect: "none" }} className={[isr ? "rapor-secim-isaretli" : "", im ? "rapor-secim-imlec" : ""].filter(Boolean).join(" ")}
                    onClick={() => tikla(x)} onDoubleClick={() => ciftTikla(x)}>
                    <td className="text-center small text-secondary" style={hucre}>{coklu ? <Form.Check type="checkbox" checked={isr} readOnly tabIndex={-1} /> : im ? <IconCheck size={15} className="text-primary" /> : i + 1}</td>
                    {kolonlar.map((c, ci) => <td key={ci} style={hucre} className={c.hiza === "center" ? "text-center" : c.hiza === "right" ? "text-end" : ""}>{c.deger(x)}</td>)}
                    {!coklu && <td className="text-center" style={hucre}><Button size="sm" variant={im ? "primary" : "outline-secondary"} className="py-0 px-2" onClick={e => { e.stopPropagation(); sec(x); }}>Seç</Button></td>}
                  </tr>; })}
              </tbody>
            </Table>}
        </div>
      </Modal.Body>
      <Modal.Footer className="py-2 bg-light d-flex justify-content-between">
        <span className="small text-muted">
          {sunucuArama ? <>{gorunen.length} / {toplamKayit} kayıt{sunucu.yukleniyor && sunucu.kayitlar.length ? <Spinner size="sm" animation="grow" className="ms-2" /> : null}</> : <>{suzulmus.length} / {items.length} kayıt</>}
          {toplamKayit > gorunen.length ? <span className="ms-2 text-warning-emphasis">· ilk {gorunen.length} gösteriliyor, aramayı daraltın</span> : null}
        </span>
        <div className="d-flex gap-2">
          {coklu && <Button variant="outline-secondary" size="sm" onClick={() => { const b = new Set<string>(); isaretliRef.current = b; setIsaretli(b); }}>İşaretleri kaldır</Button>}
          <Button variant="secondary" size="sm" onClick={onHide}>Kapat</Button>
          <Button variant="primary" size="sm" onClick={onayla} disabled={!coklu && !suzulmus.length}>{coklu ? "Seçimi onayla" : "Seç"}</Button>
        </div>
      </Modal.Footer>
    </Modal>
  );
}

/** Dürbünlü tek alan: kutuda kod (yazılabilir) + dürbün düğmesi; seçim penceresi bu bileşenin içindedir. */
export interface DurbunAlanProps<T> {
  value: string; onChange: (v: string) => void; onSelect: (x: T) => void;
  placeholder?: string; title: string; items: T[]; yukleniyor?: boolean; kolonlar: SecimKolon<T>[];
  aramaAlanlari: (x: T) => (string | number | null | undefined)[]; anahtar: (x: T) => string; aramaYerTutucu?: string;
  /** Kutu yalnızca gösterim (çoklu seçimde) */
  saltOkunur?: boolean; coklu?: boolean; secili?: string[]; onCokluSec?: (x: T[]) => void; disabled?: boolean;
  /** Pencere listesi sunucudan aranır (bkz. SecimPenceresiProps.sunucuArama) */
  sunucuArama?: (metin: string) => Promise<{ kayitlar: T[]; toplam: number }>;
}
export function DurbunAlan<T>(p: DurbunAlanProps<T>) {
  const [acik, setAcik] = useState(false);
  return <>
    <CodeLookupInput value={p.value} onChange={e => !p.saltOkunur && p.onChange(e.target.value)} onLookupClick={() => setAcik(true)} placeholder={p.placeholder}
      lookupTitle={p.title} disabled={p.disabled} size="sm" readOnly={p.saltOkunur} title={p.saltOkunur ? p.value : undefined} />
    <SecimPenceresi<T> show={acik} onHide={() => setAcik(false)} title={p.title} items={p.items} yukleniyor={p.yukleniyor} kolonlar={p.kolonlar}
      aramaAlanlari={p.aramaAlanlari} anahtar={p.anahtar} aramaYerTutucu={p.aramaYerTutucu} coklu={p.coklu} secili={p.secili} sunucuArama={p.sunucuArama}
      onSec={s => { if (p.coklu) p.onCokluSec?.(s); else if (s[0]) p.onSelect(s[0]); }} />
  </>;
}
