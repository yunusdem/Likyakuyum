import React, { useEffect, useState } from "react";
import { Modal, Button, Form, Badge } from "react-bootstrap";
import { IconPrinter, IconCheck, IconFileText } from "@tabler/icons-react";
import { PrinterService, YaziciItem } from "../../services/printerService";

export interface MusteriTaniYaziciSecimSonucu {
  fisYaziciId: number | null;
  musteriTaniYaziciId: number | null;
}

export interface MusteriTaniYaziciModalProps {
  show: boolean;
  defaultFisYaziciId: number | null;
  defaultMusteriTaniYaziciId: number | null;
  musteriUnvan?: string;
  onCancel: () => void;
  onConfirm: (result: MusteriTaniYaziciSecimSonucu) => void;
}

/**
 * Vezne tanımlarında "Müşteri Tanı Formu Yazıcısı" tanımlıysa F10 anında açılan
 * 2 yazıcılı (Fiş Yazıcısı + Müşteri Tanı Formu Yazıcısı) seçim penceresi.
 */
export const MusteriTaniYaziciModal: React.FC<MusteriTaniYaziciModalProps> = ({
  show,
  defaultFisYaziciId,
  defaultMusteriTaniYaziciId,
  musteriUnvan,
  onCancel,
  onConfirm,
}) => {
  const [yazicilar, setYazicilar] = useState<YaziciItem[]>([]);
  const [fisYaziciId, setFisYaziciId] = useState<string>("");
  const [taniYaziciId, setTaniYaziciId] = useState<string>("");

  useEffect(() => {
    if (!show) return;
    setFisYaziciId(defaultFisYaziciId ? String(defaultFisYaziciId) : "");
    setTaniYaziciId(defaultMusteriTaniYaziciId ? String(defaultMusteriTaniYaziciId) : "");
    PrinterService.getYazicilar()
      .then((list) => setYazicilar(Array.isArray(list) ? list : []))
      .catch(() => setYazicilar([]));
  }, [show, defaultFisYaziciId, defaultMusteriTaniYaziciId]);

  const handleConfirm = () => {
    onConfirm({
      fisYaziciId: fisYaziciId ? Number(fisYaziciId) : null,
      musteriTaniYaziciId: taniYaziciId ? Number(taniYaziciId) : null,
    });
  };

  return (
    <Modal
      show={show}
      onHide={onCancel}
      centered
      backdrop="static"
      style={{ zIndex: 1085 }}
      onKeyDown={(e: React.KeyboardEvent) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handleConfirm();
        }
      }}
    >
      <Modal.Header closeButton className="bg-light py-2 px-3 border-bottom">
        <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2 text-primary">
          <IconPrinter size={18} />
          <span>Yazıcı Seçimi (Fiş &amp; Müşteri Tanı Formu)</span>
        </Modal.Title>
      </Modal.Header>
      <Modal.Body className="py-3 px-3">
        {musteriUnvan && (
          <div className="mb-3 px-2.5 py-1.5 rounded bg-primary bg-opacity-10 border border-primary border-opacity-25 small d-flex align-items-center justify-content-between">
            <span className="text-secondary d-inline-flex align-items-center gap-1">
              <IconFileText size={15} className="text-primary" />
              Müşteri:
            </span>
            <strong className="text-dark">{musteriUnvan}</strong>
          </div>
        )}

        <Form.Group className="mb-3">
          <Form.Label className="small fw-bold text-secondary mb-1 d-flex align-items-center justify-content-between">
            <span>Yazıcı No (Fiş Çıktısı)</span>
            <Badge bg="secondary" className="fw-normal">1. Yazıcı</Badge>
          </Form.Label>
          <Form.Select
            size="sm"
            value={fisYaziciId}
            onChange={(e) => setFisYaziciId(e.target.value)}
            autoFocus
          >
            <option value="">-- Varsayılan Fiş Yazıcısı --</option>
            {yazicilar.map((y) => (
              <option key={y.id} value={String(y.id)}>
                {y.id} - {y.ad}
                {y.cihazAdi && y.cihazAdi !== y.ad ? ` (${y.cihazAdi})` : ""}
              </option>
            ))}
          </Form.Select>
        </Form.Group>

        <Form.Group className="mb-1">
          <Form.Label className="small fw-bold text-secondary mb-1 d-flex align-items-center justify-content-between">
            <span>Müşteri Tanı Formu Yazıcısı (MASAK A4)</span>
            <Badge bg="info" className="fw-normal">2. Yazıcı</Badge>
          </Form.Label>
          <Form.Select
            size="sm"
            value={taniYaziciId}
            onChange={(e) => setTaniYaziciId(e.target.value)}
          >
            <option value="">-- Yazdırma (Sadece Fiş Bas) --</option>
            {yazicilar.map((y) => (
              <option key={y.id} value={String(y.id)}>
                {y.id} - {y.ad}
                {y.cihazAdi && y.cihazAdi !== y.ad ? ` (${y.cihazAdi})` : ""}
              </option>
            ))}
          </Form.Select>
          <Form.Text className="text-muted" style={{ fontSize: "11px" }}>
            Cari kart tipine göre (Gerçek / Tüzel / Dernek-Vakıf-Sendika) uygun MASAK Müşteri Tanı Formu otomatik basılır.
          </Form.Text>
        </Form.Group>
      </Modal.Body>
      <Modal.Footer className="bg-light py-2 px-3 border-top">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          Vazgeç
        </Button>
        <Button
          variant="success"
          size="sm"
          className="d-inline-flex align-items-center gap-1.5 fw-semibold px-3"
          onClick={handleConfirm}
        >
          <IconCheck size={16} />
          <span>Tamam (Yazdır)</span>
        </Button>
      </Modal.Footer>
    </Modal>
  );
};

export default MusteriTaniYaziciModal;
