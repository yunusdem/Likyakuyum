import React, { useEffect, useMemo, useState } from "react";
import { Badge, Button, Form, Modal } from "react-bootstrap";
import { IconMinus, IconPlus } from "@tabler/icons-react";
import { MenuUrunu, SecenekGrubu } from "../../services/adisyonService";
import { para } from "../../services/ticariService";
import { miktarOku } from "../../utils/sayiGirisi";
import {
  CARPAN_ALT, CARPAN_UST, HIZLI_CARPANLAR, carpanDenetle, carpanYazisi, kalemBirimFiyati, kalemPorsiyonAdi, porsiyonMiktariYazisi, secimDenetle, secimMetni, siparisMiktariDenetle,
} from "../../../Backend/src/services/adisyon/adisyonHesap";
import { BekleyenKalem } from "./adisyonBekleyen";

const sayiYaz = (n: number) => String(Math.round(n * 10000) / 10000).replace(".", ",");

/**
 * Ürün seçenekleri (TA28): porsiyon, seçenek grupları (zorunlu tek seçim / çoklu ücretli), not, miktar. Fiyat canlı hesaplanır
 * (ön izleme; asıl fiyatı sunucu hesaplar). Zorunlu grup seçilmeden "Ekle" kapalı.
 *
 * Adet × porsiyon (docs/TICARI_ADISYON_YOL_HARITASI.md §12, §18; garson telefonu ve kasa masa ekranı, `carpanli`): üstte büyük Adet − / +
 * (tam sayı, elle yazılır); üründe en çok bir porsiyon tanımlıysa altında Porsiyon — kısayol Az (0,5) / 1 / 1,5 / Duble (2), küçük − / + 0,25
 * adım ve elle yazma. 2 adet × 1,5 = 3 porsiyon. Birim fiyat = porsiyon fiyatı × çarpan, tutar adetle çarpılır; tartılı üründe 1 = 1 restoran
 * porsiyonu (miktar = adet × çarpan × porsiyon miktarı).
 */
export const UrunSecimModal: React.FC<{
  urun: MenuUrunu | null;
  gruplar: SecenekGrubu[];
  /** Tartılı üründe tartıdan gelen miktar (değiştirilmez) */
  sabitMiktar?: number | null;
  onEkle: (k: Omit<BekleyenKalem, "anahtar">) => void;
  kapat: () => void;
  buyuk?: boolean;
  /** Masa ekranları (garson + kasa): üstte adet, altında porsiyon çarpanı sorulur (§12, §18) */
  carpanli?: boolean;
}> = ({ urun, gruplar, sabitMiktar, onEkle, kapat, buyuk, carpanli }) => {
  const [porsiyonId, setPorsiyonId] = useState<number | null>(null);
  const [secilen, setSecilen] = useState<number[]>([]);
  const [notu, setNotu] = useState("");
  const [adetMetni, setAdetMetni] = useState("1");
  const [carpanMetni, setCarpanMetni] = useState("1");
  useEffect(() => {
    if (!urun) return;
    const p = urun.porsiyonlar;
    setPorsiyonId(p.length ? (p.find((x) => x.carpan === 1) ?? p[0]).porsiyonId : null);
    setSecilen([]); setNotu(""); setAdetMetni("1"); setCarpanMetni("1");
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
  const adetHam = miktarOku(adetMetni);
  const adetHata = sabitMiktar ? null : siparisMiktariDenetle(adetHam, false) && "Adet 1 ile 999 arasında tam sayı olmalı.";
  const adet = sabitMiktar ?? (adetHata ? 1 : adetHam);
  const sec = (g: SecenekGrubu, id: number) => {
    const grupIdleri = g.secenekler.map((s) => s.secenekId);
    if (g.coklu) setSecilen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
    else setSecilen((o) => (o.includes(id) && !g.zorunlu ? o.filter((x) => x !== id) : [...o.filter((x) => !grupIdleri.includes(x)), id]));
  };
  const ekleKapali = "hata" in denetim || urun.fiyat === null || !!carpanHata || !!adetHata;
  const ekle = () => {
    if (ekleKapali || "hata" in denetim) return;
    // Listede adet satırın başında durur; yazı tek tabağındır ("2 × Şaşlık (1,5 PORSİYON)")
    const porsiyonAd = carpanModu ? kalemPorsiyonAdi(porsiyon?.ad, c) : porsiyon?.ad ?? null;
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
  const adetAdimla = (d: number) => setAdetMetni(String(Math.min(999, Math.max(1, Math.round(Number.isFinite(adetHam) ? adetHam : 1) + d))));
  const adimDugmesi = (tikla: () => void, etiket: React.ReactNode, aria: string, kucuk = false) => (
    <button type="button" aria-label={aria} onClick={tikla}
      style={{ minHeight: kucuk ? 44 : 64, width: kucuk ? 56 : 72, flexShrink: 0, borderRadius: kucuk ? 8 : 12, border: "2px solid #0f766e", background: "#f0fdfa", color: "#0f766e", display: "flex", alignItems: "center", justifyContent: "center", touchAction: "manipulation" }}>{etiket}</button>
  );
  const enterEkle = (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); ekle(); } };
  const adetUstte = !!carpanli && !sabitMiktar;
  const toplamPorsiyon = Math.round(adet * c * 100) / 100;
  // Seçimin özeti: 1 adet → porsiyonun yazısı; daha çok → "2 adet × 1,5 porsiyon = 3 porsiyon"; tartılıda toplam gramaj
  const ozet = (adet === 1 ? carpanYazisi(c) || (tartiPorsiyon ? "1 porsiyon" : "Normal porsiyon")
    : c === 1 ? `${adet} ${tartiPorsiyon ? "porsiyon" : "adet"}` : `${adet} adet × ${sayiYaz(c)} porsiyon = ${sayiYaz(toplamPorsiyon)} porsiyon`)
    + (tartiPorsiyon && porsiyon ? ` · ${porsiyonMiktariYazisi(Math.round(porsiyon.carpan * adet * c * 10000) / 10000, urun.birim)}` : "");
  // Seçeneksiz üründe çarpan penceresi telefonda tam ekran değil, ortada küçük (her ürüne basınca açılır; hızlı olsun)
  const tamEkran = buyuk && (!carpanModu || urunGruplari.length > 0);
  return (
    <Modal show onHide={kapat} centered size={buyuk ? undefined : "lg"} fullscreen={tamEkran ? "sm-down" : undefined}>
      <Modal.Header closeButton className="py-2">
        <Modal.Title className="h6 mb-0">{urun.ad} <span className="text-muted fw-normal ms-2">{para(birimFiyat)} TL</span></Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {adetUstte && (
          <div className="mb-3">
            <div className="small fw-bold mb-1">Adet</div>
            <div className="d-flex align-items-stretch gap-2">
              {adimDugmesi(() => adetAdimla(-1), <IconMinus size={30} stroke={3} />, "Adedi azalt")}
              <Form.Control aria-label="Adet" inputMode="numeric" className="text-center fw-bold" isInvalid={!!adetHata}
                style={{ fontSize: 32, minHeight: 64, flex: 1, minWidth: 0 }} value={adetMetni}
                onChange={(e) => setAdetMetni(e.target.value.replace(/\D/g, "").slice(0, 3))} onFocus={(e) => e.target.select()} onKeyDown={enterEkle} />
              {adimDugmesi(() => adetAdimla(1), <IconPlus size={30} stroke={3} />, "Adedi artır")}
            </div>
            {adetHata && <div className="small text-danger mt-1">{adetHata}</div>}
          </div>
        )}
        {carpanModu && (
          <div className="mb-3" role="group" aria-label="Porsiyon">
            <div className="small fw-bold mb-1">Porsiyon</div>
            <div className="small text-muted mb-2">
              {tartiPorsiyon && porsiyon
                ? <>1 porsiyon = <b>{porsiyonMiktariYazisi(porsiyon.carpan, urun.birim)}</b> · <b>{para(porsiyon.fiyat ?? 0)} TL</b>{porsiyon.ad ? ` (${porsiyon.ad})` : ""}</>
                : <>1 porsiyon = <b>{para(fiyatHesap(1, 0))} TL</b>{porsiyon?.ad ? ` (${porsiyon.ad})` : ""}</>}
            </div>
            <div className="d-grid gap-2" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
              {HIZLI_CARPANLAR.map((h) => {
                const secili = !carpanHata && c === h;
                return (
                  <button key={h} type="button" aria-pressed={secili} aria-label={`Porsiyon ${h === 0.5 ? "Az" : h === 2 ? "Duble" : sayiYaz(h)}`} onClick={() => setCarpanMetni(sayiYaz(h))}
                    style={{ ...secimStili(secili, "#0f766e"), minWidth: 0, minHeight: buyuk ? 60 : 48, padding: "4px 2px" }}>
                    <div style={{ fontSize: 17 }}>{h === 0.5 ? "Az" : h === 2 ? "Duble" : sayiYaz(h)}</div>
                    <div style={{ fontSize: 11, fontWeight: 500 }}>{h === 0.5 ? "0,5 · " : h === 2 ? "2 · " : ""}{para(fiyatHesap(h, 0))}</div>
                  </button>
                );
              })}
            </div>
            <div className="d-flex align-items-stretch justify-content-center gap-2 mt-2">
              {adimDugmesi(() => adimla(-0.25), <IconMinus size={20} stroke={3} />, "Porsiyonu 0,25 azalt", true)}
              <Form.Control aria-label="Porsiyon çarpanı" inputMode="decimal" className="text-center fw-bold" isInvalid={!!carpanHata}
                style={{ fontSize: 20, minHeight: 44, width: 110, flexShrink: 0 }} value={carpanMetni}
                onChange={(e) => setCarpanMetni(e.target.value.replace(/[^\d.,]/g, "").slice(0, 6))}
                onFocus={(e) => e.target.select()} onKeyDown={enterEkle} />
              {adimDugmesi(() => adimla(0.25), <IconPlus size={20} stroke={3} />, "Porsiyonu 0,25 artır", true)}
            </div>
            <div className={carpanHata ? "small text-danger mt-2" : "fw-semibold mt-2"} style={carpanHata ? undefined : { color: "#0f766e" }} aria-live="polite">{carpanHata || ozet}</div>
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
        ) : !adetUstte && (
          <div className="d-flex align-items-center gap-2">
            <span className="small fw-bold">Adet</span>
            <Button variant="outline-secondary" style={dugme} aria-label="Azalt" onClick={() => adetAdimla(-1)}><IconMinus size={16} /></Button>
            <span className="fw-bold fs-5" style={{ minWidth: 36, textAlign: "center" }}>{adet}</span>
            <Button variant="outline-secondary" style={dugme} aria-label="Artır" onClick={() => adetAdimla(1)}><IconPlus size={16} /></Button>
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
