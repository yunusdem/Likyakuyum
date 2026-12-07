import React, { useEffect, useState } from "react";
import { Alert, Button, Form, Modal, Spinner } from "react-bootstrap";
import { IconCopy, IconPrinter } from "@tabler/icons-react";
import QRCode from "qrcode";
import { AdisyonService } from "../../services/adisyonService";
import { garsonAdresi, kanonikKoken } from "./uygulamaKurulum";

const kac = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Telefonun açamayacağı adres (bu bilgisayar) */
export const yerelAdresMi = (koken: string) => {
  try { return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)$/i.test(new URL(koken).hostname); } catch { return true; }
};

/**
 * Garson uygulaması QR'ı (docs/TICARI_ADISYON_YOL_HARITASI.md §14, TY4): Restorant › Tanımlar › Garsonlar. QR `/garson?m=<müşteri no>`
 * açar; garson sayfada "Telefona yükle"ye basınca ana ekrana "Garson" simgesi eklenir. QR'da şifre yoktur (giriş kullanıcı adı + şifreyle).
 */
export const GarsonUygulamaQrModal: React.FC<{ show: boolean; kapat: () => void }> = ({ show, kapat }) => {
  const [musteriNo, setMusteriNo] = useState("");
  // §17 İ5 S9-b: canlıda QR hangi adresten (likyakuyum.com, www…) üretilirse üretilsin sabit https://likyaerp.com: telefonda tek garson
  // uygulaması ve tek bellek (adres değişince simge, müşteri no ve oturum ayrı kalıyordu); test / yerel adres olduğu gibi
  const [koken, setKoken] = useState(() => kanonikKoken(window.location.origin));
  const [yukleniyor, setYukleniyor] = useState(false);
  const [resim, setResim] = useState("");
  const [kopyalandi, setKopyalandi] = useState(false);
  useEffect(() => {
    if (!show) return;
    setYukleniyor(true); setKopyalandi(false);
    AdisyonService.garsonAdresi()
      .then((r) => setMusteriNo(r.musteriNo || localStorage.getItem("kuyumcu_erp_musteri_no") || ""))
      .catch(() => setMusteriNo(localStorage.getItem("kuyumcu_erp_musteri_no") || ""))
      .finally(() => setYukleniyor(false));
  }, [show]);
  const adres = garsonAdresi(koken.trim(), musteriNo);
  useEffect(() => {
    if (!show || !musteriNo.trim()) { setResim(""); return; }
    let iptal = false;
    QRCode.toDataURL(adres, { margin: 1, width: 260, errorCorrectionLevel: "M" }).then((r) => { if (!iptal) setResim(r); }).catch(() => setResim(""));
    return () => { iptal = true; };
  }, [show, adres, musteriNo]);
  const yerel = yerelAdresMi(koken.trim());
  const guvensiz = !yerel && /^http:/i.test(koken.trim());
  // Adres kutusu, sayfanın kendi adresi telefona uygun değilse (bu bilgisayar / https değil) görünür ve yazılınca kaybolmaz
  const adresSorulur = yerelAdresMi(window.location.origin) || /^http:/i.test(window.location.origin);
  const kopyala = async () => { try { await navigator.clipboard?.writeText(adres); setKopyalandi(true); } catch { setKopyalandi(false); } };
  const yazdir = () => {
    if (!resim) return;
    const w = window.open("", "_blank", "width=700,height=800");
    if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Garson uygulaması</title><style>body{font-family:Arial,sans-serif;text-align:center;margin:30px}
h1{font-size:26px;margin:0 0 6px}p{font-size:15px;color:#334155;margin:4px 0}img.q{width:300px;height:300px;margin:18px 0}ol{text-align:left;display:inline-block;font-size:15px;line-height:1.6}
.a{font-family:monospace;font-size:12px;color:#475569;word-break:break-all}</style></head><body>
<img src="${kac(window.location.origin)}/images/uygulama/garson-192.png" width="72" height="72" style="border-radius:16px"/><h1>Garson uygulaması</h1><p>Telefon kamerasıyla okutun</p>
<img class="q" src="${resim}"/><div class="a">${kac(adres)}</div>
<ol><li>QR'ı okutun, açılan sayfada <b>Telefona yükle</b>ye basın<br/>(iPhone: Safari › Paylaş › <b>Ana Ekrana Ekle</b>).</li>
<li>Ana ekrandaki <b>Garson</b> simgesinden açın.</li><li>Kullanıcı adınız ve şifrenizle girin.</li></ol></body></html>`);
    w.document.close();
    w.focus();
  };
  return (
    <Modal show={show} onHide={kapat} centered>
      <Modal.Header closeButton className="py-2">
        <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2">
          <img src="/images/uygulama/garson-192.png" alt="" width={26} height={26} style={{ borderRadius: 6 }} />Garson uygulamasını telefona yükle
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {yukleniyor ? <Spinner size="sm" /> : (
          <>
            {!musteriNo.trim() && <Alert variant="warning" className="py-2 small mb-2">Müşteri no bulunamadı; yazın.</Alert>}
            <Form.Group className="mb-2">
              <Form.Label className="small fw-bold mb-1">Müşteri no</Form.Label>
              <Form.Control size="sm" aria-label="Garson QR müşteri no" value={musteriNo} onChange={(e) => setMusteriNo(e.target.value)} placeholder="Firmanın müşteri numarası" />
            </Form.Group>
            {adresSorulur && (
              <Form.Group className="mb-2">
                <Form.Label className="small fw-bold mb-1">Telefonun açacağı adres</Form.Label>
                <Form.Control size="sm" aria-label="Garson QR adresi" value={koken} onChange={(e) => setKoken(e.target.value)} placeholder="https://..." />
                {yerel && <div className="small text-danger mt-1">Bu adres yalnız bu bilgisayarda açılır; telefonun bağlanacağı adresi (ör. bilgisayarın ağ adresi) yazın.</div>}
                {guvensiz && <div className="small text-muted mt-1">Güvenli (https) olmayan adreste telefon yalnız kısayol ekler; tam uygulama için https adresi gerekir.</div>}
              </Form.Group>
            )}
            {resim && (
              <div className="text-center my-2">
                <img src={resim} alt="Garson uygulaması QR kodu" style={{ width: 220, height: 220 }} />
                <div className="small text-muted text-break" style={{ fontFamily: "monospace" }}>{adres}</div>
              </div>
            )}
            <ol className="small ps-3 mb-0" style={{ lineHeight: 1.6 }}>
              <li>Garsonun telefon kamerasıyla QR'ı okutun (ya da bağlantıyı gönderin).</li>
              <li>Açılan sayfada <b>Telefona yükle</b>ye basın. iPhone'da: Safari › Paylaş › <b>Ana Ekrana Ekle</b>.</li>
              <li>Ana ekrandaki <b>Garson</b> simgesinden açıp kullanıcı adı + şifreyle girin.</li>
            </ol>
            <div className="small text-muted mt-2">QR'da şifre yoktur; yalnız firmanın garson giriş sayfasını açar.</div>
          </>
        )}
      </Modal.Body>
      <Modal.Footer className="py-1">
        <Button size="sm" variant="outline-primary" disabled={!musteriNo.trim()} onClick={() => void kopyala()}><IconCopy size={14} className="me-1" />{kopyalandi ? "Kopyalandı" : "Bağlantıyı kopyala"}</Button>
        <Button size="sm" variant="outline-secondary" disabled={!resim} onClick={yazdir}><IconPrinter size={14} className="me-1" />Yazdır</Button>
        <Button size="sm" variant="secondary" onClick={kapat}>Kapat</Button>
      </Modal.Footer>
    </Modal>
  );
};
