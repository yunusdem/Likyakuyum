import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Form, Modal, Spinner } from "react-bootstrap";
import { IconArrowsMaximize, IconArrowsMinimize, IconCheck, IconMinus, IconPlus, IconRotateClockwise2 } from "@tabler/icons-react";
import {
  Boyut, CERCEVE_G, CERCEVE_Y, CIKTI_G, CIKTI_KALITE, CIKTI_Y, Donme, KAYDIRICI_AZAMI, KirpDurumu, cizimDikdortgeni, donmusBoyut, doldur, dondur,
  ikiParmak, kaydir, kaydiriciDegeri, kaydiricidanOlcek, noktadaYakinlastir, ortadanYakinlastir, sigdir, tekerlekCarpani,
} from "../../utils/urunResimKirp";
import "./urunResim.css";

interface Props {
  show: boolean;
  /** Kırpılacak görsel (data URL ya da blob adresi); null iken pencere boş */
  kaynak: string | null;
  baslik?: string;
  onKapat: () => void;
  /** Kırpılan görsel: 1000×750 JPEG data URL. Hata fırlatırsa pencere açık kalır, ileti gösterilir */
  onKaydet: (dataUrl: string) => void | Promise<void>;
}

/** Kırpılmış çıktı: döndürülmüş görsel çerçeveye göre tuvale çizilir, çerçeve dışı kesilir, boş kalan yer beyaz */
export function kirpilmisGorsel(img: HTMLImageElement, donme: Donme, d: KirpDurumu): string {
  const b = donmusBoyut(img.naturalWidth, img.naturalHeight, donme);
  const t = document.createElement("canvas");
  t.width = CIKTI_G;
  t.height = CIKTI_Y;
  const c = t.getContext("2d");
  if (!c) throw new Error("Tarayıcı görseli işleyemedi.");
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, CIKTI_G, CIKTI_Y);
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = "high";
  const r = cizimDikdortgeni(d, b, CIKTI_G);
  // Döndürülmüş dikdörtgenin ortasına taşınır, döndürülür, görsel kendi yönünde ortalanarak çizilir
  c.translate(r.dx + r.dw / 2, r.dy + r.dh / 2);
  c.rotate((donme * Math.PI) / 180);
  const w = donme % 180 === 0 ? r.dw : r.dh;
  const h = donme % 180 === 0 ? r.dh : r.dw;
  c.drawImage(img, -w / 2, -h / 2, w, h);
  return t.toDataURL("image/jpeg", CIKTI_KALITE);
}

/**
 * Ürün görseli kırpma penceresi (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ1, S22–S23): 4:3 çerçeve; görsel fare ya da parmakla sürüklenir,
 * tekerlek / iki parmak / kaydırıcı ile büyütülür, döndürülür. Çerçevenin içi 1000×750 JPEG olarak verilir.
 */
export const UrunResimKirpModal: React.FC<Props> = ({ show, kaynak, baslik = "Görseli kırp", onKapat, onKaydet }) => {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [donme, setDonme] = useState<Donme>(0);
  const [durum, setDurum] = useState<KirpDurumu | null>(null);
  const [genislik, setGenislik] = useState(0);
  const [kaydediyor, setKaydediyor] = useState(false);
  const sahneRef = useRef<HTMLDivElement | null>(null);
  const cerceveRef = useRef<HTMLDivElement | null>(null);
  const durumRef = useRef<KirpDurumu | null>(null);
  const boyutRef = useRef<Boyut | null>(null);
  const parmaklar = useRef(new Map<number, { x: number; y: number }>());

  const boyut: Boyut | null = img ? donmusBoyut(img.naturalWidth, img.naturalHeight, donme) : null;
  boyutRef.current = boyut;
  const guncelle = useCallback((d: KirpDurumu | null) => { durumRef.current = d; setDurum(d); }, []);

  // Görseli aç
  useEffect(() => {
    if (!show || !kaynak) { setImg(null); guncelle(null); return undefined; }
    let iptal = false;
    setHata(null);
    setImg(null);
    setDonme(0);
    guncelle(null);
    const i = new Image();
    i.onload = () => {
      if (iptal) return;
      if (!i.naturalWidth || !i.naturalHeight) { setHata("Görsel açılamadı."); return; }
      setImg(i);
      guncelle(doldur({ g: i.naturalWidth, y: i.naturalHeight }));
    };
    i.onerror = () => { if (!iptal) setHata("Görsel açılamadı; bu dosya türü desteklenmiyor olabilir (JPEG, PNG ya da WEBP seçin)."); };
    i.src = kaynak;
    return () => { iptal = true; };
  }, [show, kaynak, guncelle]);

  // Çerçevenin ekrandaki genişliği (pencere / telefon döndürülünce değişir; durum çerçeve birimiyle tutulduğu için kırpma bozulmaz)
  useEffect(() => {
    const el = cerceveRef.current;
    if (!show || !el) return undefined;
    const olc = () => setGenislik(el.getBoundingClientRect().width);
    olc();
    const ro = new ResizeObserver(olc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [show, img]);

  /** İstemci koordinatı → çerçeve birimi */
  const cerceveNoktasi = (cx: number, cy: number): [number, number] => {
    const r = cerceveRef.current?.getBoundingClientRect();
    if (!r || !r.width) return [CERCEVE_G / 2, CERCEVE_Y / 2];
    return [(cx - r.left) / r.width, (cy - r.top) / r.width];
  };

  // Tekerlek (ve dokunmatik yüzeyde iki parmak): sayfa kaymasın diye edilgen olmayan dinleyici
  useEffect(() => {
    const el = sahneRef.current;
    if (!show || !el) return undefined;
    const tekerlek = (e: WheelEvent) => {
      const d = durumRef.current, b = boyutRef.current;
      if (!d || !b) return;
      e.preventDefault();
      const [px, py] = cerceveNoktasi(e.clientX, e.clientY);
      guncelle(noktadaYakinlastir(d, d.olcek * tekerlekCarpani(e.deltaY, e.deltaMode), px, py, b));
    };
    el.addEventListener("wheel", tekerlek, { passive: false });
    return () => el.removeEventListener("wheel", tekerlek);
  }, [show, img, guncelle]);

  const parmakBas = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!durumRef.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    parmaklar.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const parmakOynat = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = parmaklar.current;
    const once = p.get(e.pointerId);
    const d = durumRef.current, b = boyutRef.current;
    if (!once || !d || !b) return;
    const w = cerceveRef.current?.getBoundingClientRect().width || 1;
    if (p.size >= 2) {
      const diger = [...p.entries()].find(([k]) => k !== e.pointerId)![1];
      const [ax, ay] = cerceveNoktasi(once.x, once.y), [bx, by] = cerceveNoktasi(diger.x, diger.y), [cx, cy] = cerceveNoktasi(e.clientX, e.clientY);
      guncelle(ikiParmak(d, [ax, ay, bx, by], [cx, cy, bx, by], b));
    } else {
      guncelle(kaydir(d, (e.clientX - once.x) / w, (e.clientY - once.y) / w, b));
    }
    p.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const parmakKaldir = (e: React.PointerEvent<HTMLDivElement>) => { parmaklar.current.delete(e.pointerId); };

  const yakinlastir = (carpan: number) => { const d = durumRef.current, b = boyutRef.current; if (d && b) guncelle(ortadanYakinlastir(d, d.olcek * carpan, b)); };
  const dondurBas = () => {
    const d = durumRef.current, b = boyutRef.current;
    if (!d || !b) return;
    const r = dondur(d, b, donme);
    boyutRef.current = r.boyut;
    setDonme(r.donme);
    guncelle(r.durum);
  };

  const kaydet = async () => {
    const d = durumRef.current;
    if (!img || !d || kaydediyor) return;
    setKaydediyor(true);
    setHata(null);
    try {
      await onKaydet(kirpilmisGorsel(img, donme, d));
    } catch (e: any) {
      setHata(e?.message || "Görsel kaydedilemedi.");
    } finally {
      setKaydediyor(false);
    }
  };

  const tus = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const d = durumRef.current, b = boyutRef.current;
    if (!d || !b) return;
    const adim = e.shiftKey ? 0.1 : 0.02;
    const yon: Record<string, [number, number]> = { ArrowLeft: [-adim, 0], ArrowRight: [adim, 0], ArrowUp: [0, -adim], ArrowDown: [0, adim] };
    if (yon[e.key]) { e.preventDefault(); guncelle(kaydir(d, yon[e.key][0], yon[e.key][1], b)); return; }
    if (e.key === "+" || e.key === "=") { e.preventDefault(); yakinlastir(1.15); return; }
    if (e.key === "-" || e.key === "_") { e.preventDefault(); yakinlastir(1 / 1.15); return; }
    if (e.key === "Enter") { e.preventDefault(); void kaydet(); }
  };

  // Görselin ekrandaki yeri (çerçeve pikseli): döndürülmüş dikdörtgen; içindeki <img> kendi yönünde ortalanıp döndürülür
  const px = genislik;
  const kutu = durum && boyut ? { left: durum.x * px, top: durum.y * px, width: boyut.g * durum.olcek * px, height: boyut.y * durum.olcek * px } : null;
  const imgG = kutu ? (donme % 180 === 0 ? kutu.width : kutu.height) : 0;
  const imgY = kutu ? (donme % 180 === 0 ? kutu.height : kutu.width) : 0;

  return (
    <Modal show={show} onHide={() => { if (!kaydediyor) onKapat(); }} size="lg" centered fullscreen="sm-down" className="urun-kirp-modal" backdropClassName="urun-kirp-zemin" aria-label={baslik}>
      <Modal.Header closeButton={!kaydediyor}>
        <Modal.Title as="h6" className="fw-bold mb-0">{baslik}</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <div className="small text-muted mb-2">
          Görseli fareyle ya da parmağınızla sürükleyin; tekerlek, iki parmak ya da aşağıdaki çubukla büyütün. Beyaz çerçevenin içi kaydedilir (4:3).
        </div>
        {hata && <Alert variant="danger" className="py-2 small mb-2">{hata}</Alert>}
        <div ref={sahneRef} className="urun-kirp-sahne" tabIndex={0} role="application" data-kirp-sahne=""
          aria-label="Kırpma alanı: oklarla kaydırın, artı ve eksiyle büyütüp küçültün, Enter ile kaydedin"
          onPointerDown={parmakBas} onPointerMove={parmakOynat} onPointerUp={parmakKaldir} onPointerCancel={parmakKaldir} onLostPointerCapture={parmakKaldir}
          onKeyDown={tus} onDoubleClick={(e) => { const d = durumRef.current, b = boyutRef.current; if (!d || !b) return; const [x, y] = cerceveNoktasi(e.clientX, e.clientY); guncelle(noktadaYakinlastir(d, d.olcek * 1.5, x, y, b)); }}>
          <div ref={cerceveRef} className="urun-kirp-cerceve" data-kirp-cerceve="">
            {kaynak && kutu && (
              <div className="urun-kirp-gorsel" style={kutu}>
                <img src={kaynak} alt="" draggable={false} style={{ width: imgG, height: imgY, transform: `translate(-50%, -50%) rotate(${donme}deg)` }} />
              </div>
            )}
            {!img && !hata && <div className="position-absolute top-50 start-50 translate-middle"><Spinner size="sm" /></div>}
            <div className="urun-kirp-ust" />
          </div>
        </div>
        {/* İki öbek: − kaydırıcı + tek satırda kalır (form-range'in %100 genişliği satırı bölmesin); düğmeler PC'de aynı satırda, telefonda alta iner */}
        <div className="d-flex align-items-center gap-2 mt-2 flex-wrap">
          <div className="d-flex align-items-center gap-2" style={{ flex: "1 1 240px", minWidth: 0 }}>
            <Button size="sm" variant="outline-secondary" aria-label="Küçült" disabled={!durum} onClick={() => yakinlastir(1 / 1.25)}><IconMinus size={16} /></Button>
            <Form.Range style={{ flex: "1 1 auto", width: "auto", minWidth: 80 }} aria-label="Yakınlık" min={0} max={KAYDIRICI_AZAMI} disabled={!durum || !boyut}
              value={durum && boyut ? kaydiriciDegeri(durum.olcek, boyut) : 0}
              onChange={(e) => { const d = durumRef.current, b = boyutRef.current; if (d && b) guncelle(ortadanYakinlastir(d, kaydiricidanOlcek(Number(e.target.value), b), b)); }} />
            <Button size="sm" variant="outline-secondary" aria-label="Büyüt" disabled={!durum} onClick={() => yakinlastir(1.25)}><IconPlus size={16} /></Button>
          </div>
          <div className="d-flex align-items-center gap-2 flex-wrap">
            <Button size="sm" variant="outline-secondary" disabled={!durum} onClick={dondurBas}><IconRotateClockwise2 size={16} className="me-1" />Döndür</Button>
            <Button size="sm" variant="outline-secondary" disabled={!boyut} title="Görselin tamamı çerçevede (kenarlar beyaz)" onClick={() => boyutRef.current && guncelle(sigdir(boyutRef.current))}><IconArrowsMinimize size={16} className="me-1" />Sığdır</Button>
            <Button size="sm" variant="outline-secondary" disabled={!boyut} title="Çerçeve boşluksuz dolar" onClick={() => boyutRef.current && guncelle(doldur(boyutRef.current))}><IconArrowsMaximize size={16} className="me-1" />Doldur</Button>
          </div>
        </div>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-secondary" disabled={kaydediyor} onClick={onKapat}>Vazgeç</Button>
        <Button variant="primary" disabled={!durum || kaydediyor} onClick={() => void kaydet()}>
          {kaydediyor ? <Spinner size="sm" className="me-1" /> : <IconCheck size={16} className="me-1" />}Kaydet
        </Button>
      </Modal.Footer>
    </Modal>
  );
};

/** Dosya → data URL (kırpma penceresine verilir) */
export const dosyadanKaynak = (f: File): Promise<string> =>
  new Promise((tamam, hata) => {
    const r = new FileReader();
    r.onload = () => tamam(String(r.result || ""));
    r.onerror = () => hata(new Error("Dosya okunamadı."));
    r.readAsDataURL(f);
  });
