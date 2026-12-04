import React, { useEffect, useState, useMemo } from "react";
import { Modal, Button, Spinner, Alert } from "react-bootstrap";
import { IconFileText, IconPrinter, IconDownload, IconCheck, IconBrandWhatsapp } from "@tabler/icons-react";
import {
  CerceveSozlesmeMusteriInput,
  CerceveSozlesmeVerisi,
  resolveCerceveSozlesmeVerisi,
  buildCerceveSozlesmeHtml,
  buildKvkkSozlesmeHtml,
} from "../../utils/cerceveSozlesme";
import { PrinterService, YaziciItem } from "../../services/printerService";
import { triggerSilentPrint } from "../../services/silentPrintService";
import { useAuth } from "../../context/AuthContext";

export interface CerceveSozlesmeModalProps {
  show: boolean;
  onHide: () => void;
  musteri?: CerceveSozlesmeMusteriInput;
  documentType?: "cerceve" | "kvkk";
}

export const CerceveSozlesmeModal: React.FC<CerceveSozlesmeModalProps> = ({
  show,
  onHide,
  musteri,
  documentType = "cerceve",
}) => {
  const isKvkk = documentType === "kvkk";
  const { user } = useAuth();
  const [veri, setVeri] = useState<CerceveSozlesmeVerisi | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [printers, setPrinters] = useState<YaziciItem[]>([]);
  const [systemPrinters, setSystemPrinters] = useState<{ name: string; isDefault?: boolean }[]>([]);
  const [selectedPrinterName, setSelectedPrinterName] = useState<string>("");

  useEffect(() => {
    if (!show) return;
    let cancelled = false;
    setLoading(true);
    setStatusMsg(null);
    resolveCerceveSozlesmeVerisi(musteri || {})
      .then((res) => {
        if (!cancelled) setVeri(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    show,
    musteri?.cariKartId,
    musteri?.cariKodu,
    musteri?.unvan,
    musteri?.adres,
    musteri?.ilce,
    musteri?.il,
    musteri?.telefon,
    musteri?.vergiDairesi,
    musteri?.vergiKimlikNo,
    musteri?.tarih,
  ]);

  useEffect(() => {
    if (!show) return;
    Promise.all([
      PrinterService.getYazicilar().catch(() => [] as YaziciItem[]),
      PrinterService.getSystemPrinters(user).catch(() => [] as any[]),
    ]).then(([dbList, sysList]) => {
      setPrinters(dbList);
      setSystemPrinters(sysList);
      const savedA4 =
        localStorage.getItem("likya_last_a4_printer") ||
        localStorage.getItem("likya_last_selected_printer");
      if (savedA4) {
        setSelectedPrinterName(savedA4);
      } else if (sysList.length > 0) {
        const def = sysList.find((p) => p.isDefault) || sysList[0];
        setSelectedPrinterName(def.name);
      } else if (dbList.length > 0) {
        setSelectedPrinterName(dbList[0].cihazAdi || dbList[0].ad || "");
      }
    });
  }, [show, user]);

  const printerOptions = useMemo(() => {
    const list: { name: string; isDefault?: boolean }[] = [];
    const seen = new Set<string>();
    for (const s of systemPrinters) {
      if (s.name && !seen.has(s.name.toLowerCase())) {
        seen.add(s.name.toLowerCase());
        list.push({ name: s.name, isDefault: s.isDefault });
      }
    }
    for (const d of printers) {
      const name = d.cihazAdi || d.ad;
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        list.push({ name, isDefault: false });
      }
    }
    return list;
  }, [systemPrinters, printers]);

  const html = useMemo(
    () => (veri ? (isKvkk ? buildKvkkSozlesmeHtml(veri) : buildCerceveSozlesmeHtml(veri)) : ""),
    [veri, isKvkk]
  );

  const printViaHiddenIframe = (contentHtml: string) => {
    let iframe = document.getElementById("cerceve-sozlesme-print-iframe") as HTMLIFrameElement;
    if (!iframe) {
      iframe = document.createElement("iframe");
      iframe.id = "cerceve-sozlesme-print-iframe";
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "none";
      iframe.style.visibility = "hidden";
      document.body.appendChild(iframe);
    }
    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(contentHtml);
      doc.close();
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {}
      }, 250);
    }
  };

  const handlePrintA4 = async () => {
    if (!html || isPrinting) return;
    setIsPrinting(true);
    setStatusMsg(null);
    try {
      const res = await triggerSilentPrint({
        html,
        printerName: selectedPrinterName || null,
        copies: 1,
        isPos: false,
        title: isKvkk ? "KVKK_Aydinlatma_Metni" : "Cerceve_Sozlesmesi",
        allowBrowserFallback: false,
      });
      if (res.success) {
        setStatusMsg(
          `✅ ${isKvkk ? "KVKK Aydınlatma Metni" : "Çerçeve Sözleşme"} doğrudan "${selectedPrinterName || "Varsayılan Yazıcı"}" cihazına gönderildi.`
        );
        setTimeout(() => setStatusMsg(null), 4000);
      } else {
        printViaHiddenIframe(html);
      }
    } catch {
      printViaHiddenIframe(html);
    } finally {
      setIsPrinting(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!html) return;
    const win = window.open("", "_blank", "width=920,height=1050");
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      setTimeout(() => {
        try {
          win.focus();
          win.print();
        } catch {}
      }, 300);
    } else {
      // Popup engellendiyse gizli iframe üzerinden PDF kaydetme penceresini aç
      printViaHiddenIframe(html);
    }
  };

  const handleWhatsAppShare = () => {
    if (!veri) return;
    const rawTel = (veri.musteriTelefon || "").replace(/\D/g, "");
    const phone = rawTel
      ? rawTel.startsWith("90")
        ? rawTel
        : rawTel.startsWith("0")
          ? `90${rawTel.slice(1)}`
          : rawTel.length === 10
            ? `90${rawTel}`
            : rawTel
      : "";
    const msgLines = [
      `*${veri.firmaAdi}*`,
      isKvkk
        ? "KİŞİSEL VERİLERİN KORUNMASI KANUNU (KVKK) MÜŞTERİ AYDINLATMA METNİ"
        : "YABANCI PARA ALIM – SATIM ÇERÇEVE SÖZLEŞMESİ",
      "",
      veri.musteriCariKodu ? `Cari Kodu: ${veri.musteriCariKodu}` : null,
      veri.musteriUnvan ? `Müşteri: ${veri.musteriUnvan}` : null,
      veri.firmaAdres ? `Adres: ${veri.firmaAdres}` : null,
      veri.firmaTelefon ? `Tel: ${veri.firmaTelefon}` : null,
      `Tarih: ${veri.tarihStr}`,
    ].filter(Boolean);
    const encoded = encodeURIComponent(msgLines.join("\n"));
    const url = phone
      ? `https://wa.me/${phone}?text=${encoded}`
      : `https://api.whatsapp.com/send?text=${encoded}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <Modal show={show} onHide={onHide} size="xl" centered backdrop="static" style={{ zIndex: 1080 }}>
      <Modal.Header closeButton className="py-2 px-3 bg-light border-bottom">
        <div className="d-flex align-items-center justify-content-between w-100 me-2 flex-wrap gap-2">
          <div className="d-flex align-items-center gap-2">
            <IconFileText size={20} className="text-primary" />
            <span className="fw-bold fs-6">
              {isKvkk
                ? "KVKK Müşteri Aydınlatma Metni (A4)"
                : "Yabancı Para Alım – Satım Çerçeve Sözleşmesi (A4)"}
            </span>
          </div>

          <div className="d-flex align-items-center gap-2 flex-wrap">
            <select
              className="form-select form-select-sm"
              style={{ width: "215px", fontSize: "12px", height: "31px" }}
              value={selectedPrinterName}
              onChange={(e) => {
                setSelectedPrinterName(e.target.value);
                if (e.target.value) localStorage.setItem("likya_last_a4_printer", e.target.value);
              }}
              title="A4 Yazıcı Seçimi"
            >
              {printerOptions.length > 0 ? (
                printerOptions.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} {p.isDefault ? "(Varsayılan)" : ""}
                  </option>
                ))
              ) : (
                <option value="">{selectedPrinterName || "Varsayılan Yazıcı"}</option>
              )}
            </select>

            <Button
              variant="success"
              size="sm"
              className="fw-semibold px-2.5 d-inline-flex align-items-center gap-1.5"
              style={{ height: "31px", fontSize: "12px", backgroundColor: "#16a34a", borderColor: "#15803d" }}
              onClick={handleWhatsAppShare}
              disabled={loading || !veri}
              title="WhatsApp ile Gönder"
            >
              <IconBrandWhatsapp size={16} />
              <span>WhatsApp</span>
            </Button>

            <Button
              variant="outline-danger"
              size="sm"
              className="fw-semibold px-2.5 d-inline-flex align-items-center gap-1.5"
              style={{ height: "31px", fontSize: "12px" }}
              onClick={handleDownloadPdf}
              disabled={loading || !html}
              title="Yazdır penceresinden 'PDF olarak kaydet' ile çok sayfalı A4 PDF indirir"
            >
              <IconDownload size={15} />
              <span>PDF İndir</span>
            </Button>

            <Button
              variant="primary"
              size="sm"
              className="fw-bold px-3 d-inline-flex align-items-center gap-1.5"
              style={{ height: "31px", fontSize: "12px" }}
              onClick={handlePrintA4}
              disabled={loading || isPrinting || !html}
              title="Doğrudan seçili A4 yazıcıdan çıktı alır"
            >
              {isPrinting ? <Spinner animation="border" size="sm" /> : <IconPrinter size={15} />}
              <span>{isPrinting ? "Yazdırılıyor..." : "A4 Yazdır"}</span>
            </Button>
          </div>
        </div>
      </Modal.Header>

      <Modal.Body className="p-3 bg-secondary-subtle">
        {statusMsg && (
          <Alert variant="success" className="py-1.5 px-3 mb-2 fw-semibold small d-flex align-items-center gap-2">
            <IconCheck size={16} />
            <span>{statusMsg}</span>
          </Alert>
        )}

        {loading ? (
          <div className="d-flex align-items-center justify-content-center py-5 text-secondary gap-2">
            <Spinner animation="border" size="sm" />
            <span>Çerçeve Sözleşme hazırlanıyor...</span>
          </div>
        ) : (
          <div className="d-flex justify-content-center">
            <iframe
              title="Çerçeve Sözleşme Önizleme"
              srcDoc={html}
              style={{
                width: "210mm",
                maxWidth: "100%",
                height: "74vh",
                border: "1px solid #cbd5e1",
                borderRadius: "4px",
                backgroundColor: "#ffffff",
                boxShadow: "0 2px 10px rgba(0,0,0,0.08)",
              }}
            />
          </div>
        )}
      </Modal.Body>
    </Modal>
  );
};

export default CerceveSozlesmeModal;
