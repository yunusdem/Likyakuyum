import { useEffect, useState } from "react";
import { Col, Form, Row } from "react-bootstrap";
import { CariService, CariKartItem, CariLookups } from "../../services/cariService";
import { DurbunAlan, type SecimKolon } from "../rapor/RaporSecim";

/**
 * Alıcı cari seçimi — dürbünlü dar alan (yönetici isteği 16.09.2026): "Cari Ara" düğmesi ve geniş arama kutusu
 * kaldırıldı; kutu tıklanınca dürbün penceresi açılır, orada kod/ünvan/telefon/VKN ile süzülüp seçilir.
 * Seçilen cari kutuda "KOD — Ünvan (VKN)" olarak gösterilir. Cari modülü yalnızca okunur.
 */
const kolonlar: SecimKolon<CariKartItem>[] = [
  { baslik: "Kod", genislik: "110px", deger: c => <span className="font-monospace fw-bold">{c.kod}</span> },
  { baslik: "Ünvan / Ad", deger: c => c.ad },
  { baslik: "Telefon", genislik: "120px", deger: c => c.telefon || "-" },
  { baslik: "VKN / TCKN", genislik: "120px", deger: c => c.vergiKimlikNo || <span className="text-danger">Eksik</span> },
];
const arama = (c: CariKartItem) => [c.kod, c.ad, c.telefon, c.vergiKimlikNo, c.yetkiliKisi];

/**
 * Kod çözümleri + sunucuda arama; dürbünü kullanan her alan aynı veriyi paylaşır. Pencere bütün cari listesini (GET /cari) beklemez:
 * yazdıkça yalnız eşleşen ilk 100 cari sunucudan gelir (GET /cari/ara). RARE'de (18.993 kart, 23 MB) liste 15 sn'yi aşınca pencere
 * "İstek zaman aşımına uğradı (15000ms)" ile boş kalıyordu; açılışta 19 bin satırı çizmek de ~15 sn donduruyordu (15.12.2026).
 */
const cariAra = (metin: string) => CariService.araCariKartlar(metin, { limit: 100 });
function useCariler() {
  const [lookups, setLookups] = useState<CariLookups | null>(null);
  const [yuklemeHatasi, setYuklemeHatasi] = useState("");
  useEffect(() => {
    let iptal = false;
    CariService.getLookups()
      .then(l => { if (!iptal) setLookups(l); })
      .catch(e => { if (!iptal) setYuklemeHatasi(e?.message || "Cari tanımları alınamadı."); });
    return () => { iptal = true; };
  }, []);
  /** Seçim anında kod çözümleri henüz gelmemişse beklenir (seçim kaybolmasın) */
  const lookupsAl = async () => lookups || await CariService.getLookups();
  return { lookupsAl, yuklemeHatasi };
}

/**
 * Unvan alanının dürbünü (docs/ebelge-revizyon.md 2. tur L2): kutuya unvan elle de yazılabilir,
 * dürbün `TODVZ_CARI_KART`'tan seçtirir. Cari modülü **yalnızca okunur** — buradan yeni cari açılmaz.
 */
export function CariUnvanDurbun({ value, onChange, onSelect, disabled }: {
  value: string;
  onChange: (unvan: string) => void;
  onSelect: (cari: CariKartItem, lookups: CariLookups) => void;
  disabled?: boolean;
}) {
  const { lookupsAl, yuklemeHatasi } = useCariler();
  const [secimHatasi, setSecimHatasi] = useState("");
  return <>
    <DurbunAlan<CariKartItem> value={value} onChange={onChange} placeholder="Unvan — dürbünle cariden seçebilirsiniz"
      title="Cari seçimi (yalnızca okuma)" items={[]} sunucuArama={cariAra} kolonlar={kolonlar}
      aramaAlanlari={arama} anahtar={c => String(c.id)} disabled={disabled}
      aramaYerTutucu="Cari kodu, ünvan, telefon veya vergi no ile arayın…"
      onSelect={c => { setSecimHatasi(""); lookupsAl().then(l => onSelect(c, l), e => setSecimHatasi(e?.message || "Cari tanımları alınamadı.")); }} />
    {(secimHatasi || yuklemeHatasi) && <div className="form-text text-danger mt-0">{secimHatasi || yuklemeHatasi}</div>}
  </>;
}

export default function EBelgeCariDurbun({ onSelect }: {
  onSelect: (cari: CariKartItem, lookups: CariLookups) => void;
}) {
  const { lookupsAl, yuklemeHatasi } = useCariler();
  const [secili, setSecili] = useState<CariKartItem | null>(null);
  const [hata, setHata] = useState("");

  const sec = (c: CariKartItem) => {
    if (!/^\d{10,11}$/.test(c.vergiKimlikNo?.trim() || "")) { setHata(`${c.kod} carisinin VKN/TCKN'si eksik; kartını düzeltip tekrar seçin.`); return; }
    setHata(""); setSecili(c);
    lookupsAl().then(l => onSelect(c, l), e => setHata(e?.message || "Cari tanımları alınamadı."));
  };

  const metin = secili ? `${secili.kod} — ${secili.ad}${secili.vergiKimlikNo ? ` (${secili.vergiKimlikNo})` : ""}` : "";
  return <Row className="g-2 mb-2">
    <Col xs={12} md={6} lg={5}>
      <Form.Label className="small mb-1">Cari (dürbünden seçin)</Form.Label>
      <DurbunAlan<CariKartItem> value={metin} saltOkunur onChange={() => undefined} placeholder="Cari seçilmedi — dürbünle arayın" title="Alıcı cari seçimi"
        items={[]} sunucuArama={cariAra} kolonlar={kolonlar} aramaAlanlari={arama} anahtar={c => String(c.id)}
        aramaYerTutucu="Cari kodu, ünvan, telefon veya vergi no ile arayın…" onSelect={sec} />
      {(hata || yuklemeHatasi) ? <div className="form-text text-danger mt-0">{hata || yuklemeHatasi}</div>
        : secili ? <div className="form-text text-success mt-0">Seçildi: {secili.ad}. Bilgiler alıcı alanlarına yazıldı.</div>
        : <div className="form-text mt-0">Kayıtlı cariyi seçince VKN, unvan, adres ve e-posta kendiliğinden dolar.</div>}
    </Col>
  </Row>;
}
