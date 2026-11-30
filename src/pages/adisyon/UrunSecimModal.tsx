import React, { useEffect, useMemo, useState } from "react";
import { Badge, Button, Form, Modal } from "react-bootstrap";
import { IconMinus, IconPlus } from "@tabler/icons-react";
import { MenuUrunu, SecenekGrubu } from "../../services/adisyonService";
import { para } from "../../services/ticariService";
import { miktarOku } from "../../utils/sayiGirisi";
import {
  CARPAN_ALT, CARPAN_UST, HIZLI_CARPANLAR, carpanDenetle, carpanYazisi, kalemBirimFiyati, kalemPorsiyonAdi, porsiyonMiktariYazisi, secimDenetle, secimMetni, tartiliPorsiyonYazisi,
} from "../../../Backend/src/services/adisyon/adisyonHesap";
import { BekleyenKalem } from "./adisyonBekleyen";

const sayiYaz = (n: number) => String(Math.round(n * 10000) / 10000).replace(".", ",");

/**
 * Ürün seçenekleri (TA28): porsiyon, seçenek grupları (zorunlu tek seçim / çoklu ücretli), not, miktar. Fiyat canlı hesaplanır
 * (ön izleme; asıl fiyatı sunucu hesaplar). Zorunlu grup seçilmeden "Ekle" kapalı.
 *
 * Garson porsiyon çarpanı (docs/TICARI_ADISYON_YOL_HARITASI.md §12, yalnız garson telefonu): `carpanli` verilince ve üründe en çok bir
 * porsiyon tanımlıysa adet yerine çarpan sorulur — üstte − değer + (0,25 adım, kısayoldan seçilen değerin üstünden: 1,5 → + → 1,75),
 * altta kısayollar Az (0,5) / 1 / 1,5 / 2, elle yazılabilir; varsayılan 1 (30.11.2026 kullanıcı düzeltmesi PC9). Fiyat × çarpan; tartılı üründe 1 = 1 restoran porsiyonu (porsiyon fiyatı × çarpan, miktar porsiyon miktarı × çarpan).
 */
export const UrunSecimModal: React.FC<{
  urun: MenuUrunu | null;
  gruplar: SecenekGrubu[];
  /** Tartılı üründe tartıdan gelen miktar (değiştirilmez) */
  sabitMiktar?: number | null;
  onEkle: (k: Omit<BekleyenKalem, "anahtar">) => void;
  kapat: () => void;
  buyuk?: boolean;
  /** Garson telefonu: adet yerine porsiyon çarpanı sorulur (§12) */
  carpanli?: boolean;
}> = ({ urun, gruplar, sabitMiktar, onEkle, kapat, buyuk, carpanli }) => {
  const [porsiyonId, setPorsiyonId] = useState<number | null>(null);
  const [secilen, setSecilen] = useState<number[]>([]);
  const [notu, setNotu] = useState("");
  const [miktar, setMiktar] = useState(1);
  const [carpanMetni, setCarpanMetni] = useState("1");
  useEffect(() => {
    if (!urun) return;
    const p = urun.porsiyonlar;
    setPorsiyonId(p.length ? (p.find((x) => x.carpan === 1) ?? p[0]).porsiyonId : null);
    setSecilen([]); setNotu(""); setMiktar(1); setCarpanMetni("1");
  }, [urun]);
  const urunGruplari = useMemo(() => (urun ? urun.secenekGrupIdler.map((id) => gruplar.find((g) => g.sgId === id)).filter(Boolean) as SecenekGrubu[] : []), [urun, gruplar]);
  if (!urun) return null;
  const carpanModu = !!carpanli && urun.porsiyonlar.length <= 1 && !sabitMiktar;
  // Tartılı ürün porsiyon tanımlıysa porsiyonla satılır (§12 PC5): fiyat porsiyonun restoran fiyatı, kart kg fiyatı değil
  const tartiPorsiyon = urun.tartili && urun.porsiyonlar.length > 0;
  const denetim = secimDenetle(urunGruplari, secilen);
  const ekFiyat = "hata" in denetim ? 0 : denetim.ekFiyat;
  const porsiyon = carpanModu ? urun.porsiyonlar[0] ?? null : urun.porsiyonlar.find((p) => p.porsiyonId === porsiyonId) || null;
  const cHam = miktarOku(carpanMetni);
  const carpanHata = carpanModu ? carpanDenetle(cHam) : null;
  const c = carpanModu && !carpanHata ? Math.round(cHam * 100) / 100 : 1;
  const fiyatHesap = (gc: number, ek: number) => (urun.fiyat === null ? 0 : tartiPorsiyon && porsiyon
    ? Math.round(((porsiyon.fiyat ?? 0) * gc + ek) * 10000) / 10000
    : kalemBirimFiyati(urun.fiyat, porsiyon?.carpan ?? 1, porsiyon?.fiyat ?? null, ek, gc));
  const birimFiyat = fiyatHesap(c, ekFiyat);
  const adet = sabitMiktar ?? (carpanModu ? 1 : miktar);
  const sec = (g: SecenekGrubu, id: number) => {
    const grupIdleri = g.secenekler.map((s) => s.secenekId);
    if (g.coklu) setSecilen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
    else setSecilen((o) => (o.includes(id) && !g.zorunlu ? o.filter((x) => x !== id) : [...o.filter((x) => !grupIdleri.includes(x)), id]));
  };
  const ekleKapali = "hata" in denetim || urun.fiyat === null || !!carpanHata;
  const ekle = () => {
    if (ekleKapali || "hata" in denetim) return;
    const porsiyonAd = carpanModu
      ? (tartiPorsiyon ? tartiliPorsiyonYazisi(c, porsiyon?.ad, false) : kalemPorsiyonAdi(porsiyon?.ad, c))
      : porsiyon?.ad ?? null;
    onEkle({ stokKartId: urun.stokKartId, ad: urun.ad, miktar: adet, birim: urun.birim, tartili: urun.tartili, porsiyonId: porsiyon?.porsiyonId ?? null, porsiyonAd,
      secenekIdler: denetim.secimler.map((s) => s.secenekId), secimMetni: secimMetni(denetim.secimler), notu: notu.trim().slice(0, 200), birimFiyat,
      ...(carpanModu ? { carpan: c } : {}) });
  };
  const dugme = buyuk ? { minHeight: 48, minWidth: 64, fontSize: 16 } : { minHeight: 38, minWidth: 56 };
  // Seçim düğmeleri sabit renkli: dokunmatik ekranda takılı kalan üzerinde durma (hover) rengi seçili sanılmasın
  const secimStili = (secili: boolean, renk: string): React.CSSProperties => ({ ...dugme, borderRadius: 8, padding: "4px 12px", fontWeight: 600, lineHeight: 1.15,
    border: `2px solid ${secili ? renk : "#cbd5e1"}`, background: secili ? renk : "#ffffff", color: secili ? "#ffffff" : "#0f172a" });
  const adimla = (d: number) => {
    const t = Number.isFinite(cHam) ? cHam : 1;
    const y = Math.min(CARPAN_UST, Math.max(CARPAN_ALT, Math.round((t + d) * 100) / 100));
    setCarpanMetni(sayiYaz(y));
  };
  const adimDugmesi = (d: number, etiket: React.ReactNode, aria: string) => (
    <button type="button" aria-label={aria} onClick={() => adimla(d)}
      style={{ minHeight: 64, width: 72, flexShrink: 0, borderRadius: 12, border: "2px solid #0f766e", background: "#f0fdfa", color: "#0f766e", display: "flex", alignItems: "center", justifyContent: "center", touchAction: "manipulation" }}>{etiket}</button>
  );
  // Seçeneksiz üründe çarpan penceresi telefonda tam ekran değil, ortada küçük (her ürüne basınca açılır; hızlı olsun)
  const tamEkran = buyuk && (!carpanModu || urunGruplari.length > 0);
  return (
    <Modal show onHide={kapat} centered size={buyuk ? undefined : "lg"} fullscreen={tamEkran ? "sm-down" : undefined}>
      <Modal.Header closeButton className="py-2">
        <Modal.Title className="h6 mb-0">{urun.ad} <span className="text-muted fw-normal ms-2">{para(birimFiyat)} TL</span></Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {carpanModu && (
          <div className="mb-3" aria-label="Porsiyon çarpanı">
            <div className="small text-muted mb-2">
              {tartiPorsiyon && porsiyon
                ? <>1 porsiyon = <b>{porsiyonMiktariYazisi(porsiyon.carpan, urun.birim)}</b> · <b>{para(porsiyon.fiyat ?? 0)} TL</b>{porsiyon.ad ? ` (${porsiyon.ad})` : ""}</>
                : <>1 porsiyon = <b>{para(fiyatHesap(1, 0))} TL</b>{porsiyon?.ad ? ` (${porsiyon.ad})` : ""}</>}
            </div>
            {/* Üstte − değer + (0,25 adım; kısayoldan seçilen değerin üstünden artar / azalır), altında yazı + fiyat; en altta kısayollar */}
            <div className="d-flex align-items-stretch gap-2">
              {adimDugmesi(-0.25, <IconMinus size={30} stroke={3} />, "Çarpanı 0,25 azalt")}
              <Form.Control aria-label="Porsiyon çarpanı" inputMode="decimal" className="text-center fw-bold" isInvalid={!!carpanHata}
                style={{ fontSize: 32, minHeight: 64, flex: 1, minWidth: 0 }} value={carpanMetni}
                onChange={(e) => setCarpanMetni(e.target.value.replace(/[^\d.,]/g, "").slice(0, 6))}
                onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); ekle(); } }} />
              {adimDugmesi(0.25, <IconPlus size={30} stroke={3} />, "Çarpanı 0,25 artır")}
            </div>
            <div className="d-flex justify-content-between align-items-baseline mt-1" aria-live="polite">
              <span className={carpanHata ? "small text-danger" : "small fw-semibold"} style={carpanHata ? undefined : { color: "#0f766e" }}>
                {carpanHata || (tartiPorsiyon ? tartiliPorsiyonYazisi(c, porsiyon?.ad, false) || "1 porsiyon" : carpanYazisi(c) || "Normal porsiyon")}
                {!carpanHata && tartiPorsiyon && porsiyon ? ` · ${porsiyonMiktariYazisi(Math.round(porsiyon.carpan * c * 10000) / 10000, urun.birim)}` : ""}
              </span>
              {!carpanHata && <span className="fw-bold" style={{ fontSize: 20 }} aria-label="Çarpanlı fiyat">{para(birimFiyat)} TL</span>}
            </div>
            <div className="small fw-bold mt-3 mb-1 text-muted">Kısayol</div>
            <div className="d-grid gap-2" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
              {HIZLI_CARPANLAR.map((h) => {
                const secili = !carpanHata && c === h;
                return (
                  <button key={h} type="button" aria-pressed={secili} aria-label={`Kısayol ${h === 0.5 ? "Az" : sayiYaz(h)}`} onClick={() => setCarpanMetni(sayiYaz(h))}
                    style={{ ...secimStili(secili, "#0f766e"), minWidth: 0, minHeight: buyuk ? 60 : 48, padding: "4px 2px" }}>
                    <div style={{ fontSize: 17 }}>{h === 0.5 ? "Az" : sayiYaz(h)}</div>
                    <div style={{ fontSize: 11, fontWeight: 500 }}>{h === 0.5 ? "0,5 · " : ""}{para(fiyatHesap(h, 0))}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {!carpanModu && urun.porsiyonlar.length > 0 && (
          <div className="mb-3">
            <div className="small fw-bold mb-1">Porsiyon</div>
            <div className="d-flex flex-wrap gap-2">
              {urun.porsiyonlar.map((p) => (
                <button key={p.porsiyonId} type="button" aria-pressed={p.porsiyonId === porsiyonId} style={secimStili(p.porsiyonId === porsiyonId, "#1d4ed8")} onClick={() => setPorsiyonId(p.porsiyonId)}>
                  {p.ad}<div style={{ fontSize: 11 }}>{para(urun.fiyat === null ? 0 : tartiPorsiyon ? p.fiyat ?? 0 : kalemBirimFiyati(urun.fiyat, p.carpan, p.fiyat, 0))}{tartiPorsiyon ? ` · ${porsiyonMiktariYazisi(p.carpan, urun.birim)}` : ""}</div>
                </button>
              ))}
            </div>
          </div>
        )}
        {urunGruplari.map((g) => (
          <div key={g.sgId} className="mb-3">
            <div className="small fw-bold mb-1">{g.ad} {g.zorunlu && <Badge bg="warning" text="dark">Zorunlu</Badge>} <span className="text-muted fw-normal">{g.coklu ? "birden çok seçilebilir" : "tek seçim"}</span></div>
            <div className="d-flex flex-wrap gap-2">
              {g.secenekler.map((s) => (
                <button key={s.secenekId} type="button" aria-pressed={secilen.includes(s.secenekId)} style={secimStili(secilen.includes(s.secenekId), "#15803d")} onClick={() => sec(g, s.secenekId)}>
                  {s.ad}{s.ekFiyat > 0 && <div style={{ fontSize: 11 }}>+{para(s.ekFiyat)}</div>}
                </button>
              ))}
            </div>
          </div>
        ))}
        <Form.Group className="mb-3">
          <Form.Label className="small fw-bold mb-1">Not</Form.Label>
          <Form.Control size={buyuk && !carpanModu ? "lg" : "sm"} aria-label="Ürün notu" maxLength={200} value={notu} onChange={(e) => setNotu(e.target.value)} placeholder="Mutfağa not" />
        </Form.Group>
        {sabitMiktar ? (
          <div className="small">Miktar: <b>{String(sabitMiktar).replace(".", ",")} {urun.birim}</b> (tartıdan)</div>
        ) : !carpanModu && (
          <div className="d-flex align-items-center gap-2">
            <span className="small fw-bold">Adet</span>
            <Button variant="outline-secondary" style={dugme} aria-label="Azalt" onClick={() => setMiktar((m) => Math.max(1, m - 1))}><IconMinus size={16} /></Button>
            <span className="fw-bold fs-5" style={{ minWidth: 36, textAlign: "center" }}>{miktar}</span>
            <Button variant="outline-secondary" style={dugme} aria-label="Artır" onClick={() => setMiktar((m) => Math.min(999, m + 1))}><IconPlus size={16} /></Button>
          </div>
        )}
        {"hata" in denetim && <div className="small text-danger mt-2">{denetim.hata}</div>}
      </Modal.Body>
      <Modal.Footer className="py-2">
        <span className="me-auto fw-bold">Tutar: {para(Math.round(birimFiyat * adet * 100) / 100)} TL</span>
        <Button variant="outline-secondary" onClick={kapat}>Vazgeç</Button>
        <Button variant="success" style={dugme} disabled={ekleKapali} onClick={ekle}>Ekle</Button>
      </Modal.Footer>
    </Modal>
  );
};

export default UrunSecimModal;
