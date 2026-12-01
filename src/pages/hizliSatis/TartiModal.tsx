import React, { useEffect, useRef, useState } from "react";
import { Alert, Button, ButtonGroup, Form, Modal, Spinner } from "react-bootstrap";
import { IconScale } from "@tabler/icons-react";
import { teraziAyariOku, teraziOku } from "../../services/teraziService";
import { girisEkle, girisSayi } from "./TusTakimi";
import {
  TartiBirimi, gramdanKilo, kiloGramSorulurMu, tartiDegeri, tartiMiktari, tartiYaz, tutardanTartiMiktari, yuvarla2,
} from "../../../Backend/src/services/ticari/ticariHesap";

/**
 * Tartı penceresi (docs/TICARI_ADISYON_YOL_HARITASI.md, TA2; §15 RD30): Kg / Gr birimli ürün. "Kilo | Tutar" (varsayılan kilo;
 * Gram sekmesi 01.12.2026'da kalktı). Kilo kutusuna 5'ten büyük sayı yazılırsa "… gr mı demek istediniz?" sorulur: Evet → gram
 * (250 → 0,250 kg), Hayır → yazıldığı gibi kilo. Teraziden okunan ağırlık sorulmaz. Fiyat her zaman kartın birim fiyatından (KDV dahil).
 * Bu bilgisayara terazi bağlıysa (TA4) "Teraziden oku" düğmesi; ayarda "otomatik" açıksa pencere açılınca kendiliğinden okur.
 */
export interface TartiSorusu {
  ad: string;
  kartBirimi: TartiBirimi;
  /** KDV dahil, kartın birimi başına (Kg kartında kg fiyatı) */
  birimFiyat: number;
  /** Tuş takımından gelen metin: kilo kutusuna yazılır (virgülsüz 250 → "gr mı?" sorusu) */
  ilkMetin?: string;
  /** Satırın var olan miktarı (kartın biriminde) — pencere kilo yazımıyla açılır */
  mevcutMiktar?: number;
  onay: (miktar: number) => void;
}

type Sekme = "kilo" | "tutar";

const para = (n: number) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const metin = (n: number) => String(n).replace(".", ",");

/** Pencerenin açılış durumu: tuş takımı metni ya da satırın miktarı kilo kutusunda; yoksa boş kilo */
const ilkDurum = (soru: TartiSorusu): { sekme: Sekme; g: string } => {
  if (soru.ilkMetin) return { sekme: "kilo", g: soru.ilkMetin.replace(".", ",") };
  if (soru.mevcutMiktar && soru.mevcutMiktar > 0) return { sekme: "kilo", g: metin(tartiDegeri(soru.mevcutMiktar, "kilo", soru.kartBirimi)) };
  return { sekme: "kilo", g: "" };
};

export const TartiModal: React.FC<{ soru: TartiSorusu | null; kapat: () => void }> = ({ soru, kapat }) => {
  const [sekme, setSekme] = useState<Sekme>("kilo");
  const [g, setG] = useState("");
  // Kutudaki değer teraziden mi geldi (elle değiştirilince düşer): terazi ağırlığına "gr mı?" sorulmaz
  const [teraziMetni, setTeraziMetni] = useState<string | null>(null);
  // "… gr mı demek istediniz?" sorusu açık mı
  const [gramSorusu, setGramSorusu] = useState(false);
  // Soru değişince durum çizimden önce kurulur (efektle kurulunca ilk karede yanlış sekme görünüyordu)
  const [kaynak, setKaynak] = useState<TartiSorusu | null>(null);
  const [terazi, setTerazi] = useState<{ okunuyor: boolean; mesaj: string | null }>({ okunuyor: false, mesaj: null });
  const ayar = useRef(teraziAyariOku());
  const girdiRef = useRef<HTMLInputElement>(null);
  const evetRef = useRef<HTMLButtonElement>(null);
  if (soru !== kaynak) {
    setKaynak(soru);
    if (soru) {
      const ilk = ilkDurum(soru);
      setSekme(ilk.sekme);
      setG(ilk.g);
      setTeraziMetni(null);
      setGramSorusu(false);
      setTerazi({ okunuyor: false, mesaj: null });
    }
  }
  const degistir = (yeni: string) => { setG(yeni); setGramSorusu(false); };
  // Teraziden oku (TA4): kararlı ağırlık kilo sekmesine yazılır; kararsız / hata ise mesaj, kutuya dokunulmaz
  const teraziden = async () => {
    setTerazi({ okunuyor: true, mesaj: null });
    try {
      const r = await teraziOku(ayar.current);
      if (r.hata) return setTerazi({ okunuyor: false, mesaj: r.hata });
      if (!r.kararli) return setTerazi({ okunuyor: false, mesaj: "Terazi sabit değil; ürün durunca yeniden okuyun." });
      const m = metin(r.kg as number);
      setSekme("kilo");
      setG(m);
      setTeraziMetni(m);
      setGramSorusu(false);
      setTerazi({ okunuyor: false, mesaj: null });
    } catch (e: any) {
      setTerazi({ okunuyor: false, mesaj: e?.message || "Terazi okunamadı." });
    } finally {
      // Odak kutuya döner: düğmede kalırsa Enter "Tamam" yerine yeniden okuyordu (ekran denemesinde görüldü)
      setTimeout(() => girdiRef.current?.focus(), 0);
    }
  };
  useEffect(() => {
    if (!soru) return;
    ayar.current = teraziAyariOku();
    // Tuş takımından miktar gelmediyse ve satır düzeltilmiyorsa kendiliğinden okunur
    if (ayar.current.yol !== "yok" && ayar.current.otomatik && !soru.ilkMetin && !soru.mevcutMiktar) void teraziden();
  }, [soru]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (gramSorusu) setTimeout(() => evetRef.current?.focus(), 0); }, [gramSorusu]);
  if (!soru) return null;
  const teraziVar = ayar.current.yol !== "yok";
  const d = girisSayi(g);
  const miktar = d === null ? 0 : sekme === "tutar" ? tutardanTartiMiktari(d, soru.birimFiyat, soru.kartBirimi) : tartiMiktari(d, "kilo", soru.kartBirimi);
  const tutar = yuvarla2(miktar * soru.birimFiyat);
  const fiyatYok = !(soru.birimFiyat > 0);
  // Üst sınır: tartı penceresi açıkken okutulan barkod (13 rakam + Enter) ağırlık sayılıp satıra 8 milyar kg yazılmasın
  const TARTI_UST_SINIR = 9999;
  const asiri = miktar > TARTI_UST_SINIR;
  const gecerli = miktar > 0 && !asiri && !(sekme === "tutar" && fiyatYok);
  const bitir = (m: number) => { soru.onay(m); kapat(); };
  const tamam = () => {
    if (!gecerli || d === null) return;
    // 5'ten büyük kilo: önce sor (RD30); gram cevabıyla da sıfırın üstünde kalmalı
    if (sekme === "kilo" && kiloGramSorulurMu(d, teraziMetni !== null && teraziMetni === g)) { setGramSorusu(true); return; }
    bitir(miktar);
  };
  const gramCevabi = () => {
    if (d === null) return;
    const m = tartiMiktari(gramdanKilo(d), "kilo", soru.kartBirimi);
    if (m > 0) bitir(m);
  };
  const sekmeSec = (s: Sekme) => {
    if (s === sekme) return;
    // Kilo ↔ tutar geçişinde kutu boşalır
    degistir("");
    setTeraziMetni(null);
    setSekme(s);
  };
  const tus = (t: string) => (
    <button key={t} type="button" className="btn btn-light border fw-bold" style={{ height: 52, fontSize: 20, touchAction: "manipulation" }} onClick={() => degistir(girisEkle(g, t))}>{t}</button>
  );
  const birimEtiketi = soru.kartBirimi === "Kg" ? "kg" : "gr";
  const yazilan = g || "0";
  return (
    // Animasyonsuz: kapanırken arka perde kasiyerin hemen sonraki dokunuşunu yutmasın. restoreFocus kapalı: odak ürün düğmesine
    // dönerse aynı Enter o düğmeye tıklama olarak gidip pencereyi yeniden açıyordu (odak barkod kutusuna sayfa tarafından verilir)
    <Modal show onHide={kapat} centered size="sm" animation={false} restoreFocus={false} aria-labelledby="tarti-baslik">
      <Modal.Header closeButton className="py-2">
        <Modal.Title id="tarti-baslik" className="fs-6 d-flex align-items-center gap-1"><IconScale size={18} />{soru.ad}</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <div className="small text-muted mb-2">
          {fiyatYok ? "Fiyat bulunamadı — tutar sekmesi kapalı." : <>Fiyat: <b>{para(soru.birimFiyat)} TL</b> / {birimEtiketi} (KDV dahil)</>}
        </div>
        <ButtonGroup className="w-100 mb-2" aria-label="Giriş birimi">
          <Button variant={sekme === "kilo" ? "primary" : "outline-primary"} onClick={() => sekmeSec("kilo")}>Kilo</Button>
          <Button variant={sekme === "tutar" ? "primary" : "outline-primary"} disabled={fiyatYok} onClick={() => sekmeSec("tutar")}>Tutar</Button>
        </ButtonGroup>
        <Form.Control ref={girdiRef} autoFocus inputMode="decimal" className="text-end fw-bold" style={{ fontSize: 26 }} value={g}
          onChange={(e) => degistir((sekme === "tutar" ? e.target.value : e.target.value.replace(/\./g, ",")).replace(/[^\d,]/g, "").replace(/(,.*),/g, "$1"))}
          onKeyDown={(e) => { if (e.key === "Enter" && !gramSorusu) { e.preventDefault(); tamam(); } }}
          aria-label={sekme === "kilo" ? "Kilo" : "Tutar (TL)"} />
        {gramSorusu ? (
          <Alert variant="warning" className="mt-2 mb-0 p-2" role="alertdialog" aria-label="Gram sorusu">
            <div className="fw-bold mb-2" style={{ fontSize: 17 }}>{yazilan} gr mı demek istediniz?</div>
            <div className="d-flex gap-2">
              <Button ref={evetRef} variant="success" className="flex-grow-1 fw-bold" style={{ height: 48 }} onClick={gramCevabi}>Evet, {yazilan} gr</Button>
              <Button variant="outline-dark" className="flex-grow-1 fw-bold" style={{ height: 48 }} onClick={() => bitir(miktar)}>Hayır, {yazilan} kg</Button>
            </div>
          </Alert>
        ) : (
          <>
            {teraziVar && (
              <div className="mt-2">
                <Button variant="outline-success" className="w-100 fw-semibold" disabled={terazi.okunuyor} onClick={() => void teraziden()} style={{ touchAction: "manipulation" }}>
                  {terazi.okunuyor ? <Spinner size="sm" className="me-1" /> : <IconScale size={16} className="me-1" />}Teraziden oku
                </Button>
                {terazi.mesaj && <div className="small text-danger mt-1" role="alert">{terazi.mesaj}</div>}
              </div>
            )}
            <div className="d-flex justify-content-between small mt-1 mb-2">
              <span className="text-muted">{sekme === "kilo" ? "kg" : "TL"}</span>
              <span className="fw-semibold" aria-live="polite">{miktar > 0 ? <>{tartiYaz(miktar, soru.kartBirimi)} = {para(tutar)} TL</> : "—"}</span>
            </div>
            <div className="d-grid gap-1" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
              {["7", "8", "9", "4", "5", "6", "1", "2", "3", "0", ",", "00"].map(tus)}
            </div>
          </>
        )}
      </Modal.Body>
      <Modal.Footer className="py-2">
        <Button variant="outline-secondary" onClick={() => degistir(g.slice(0, -1))}>Sil</Button>
        <Button variant="secondary" onClick={gramSorusu ? () => setGramSorusu(false) : kapat}>{gramSorusu ? "Geri" : "Vazgeç"}</Button>
        <Button variant="primary" disabled={!gecerli || gramSorusu} onClick={tamam}>Tamam</Button>
      </Modal.Footer>
    </Modal>
  );
};
