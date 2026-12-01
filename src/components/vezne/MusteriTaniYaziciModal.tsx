import React, { useEffect, useRef, useState } from "react";
import { Modal, Button, Form } from "react-bootstrap";
import { IconCheck, IconPrinter } from "@tabler/icons-react";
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
 * Vezne tanımlarında "Müşteri tanı formu yazıcısı" seçiliyse F10'a basıldığında açılan
 * kompakt "Yazıcı sorma" (1. Yazıcı no + 2. Müşteri tanı) seçim penceresi.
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
  const fisSelectRef = useRef<HTMLSelectElement | null>(null);

  useEffect(() => {
    if (!show) return;
    setFisYaziciId(defaultFisYaziciId ? String(defaultFisYaziciId) : "");
    // Müşteri tanı formu yazıcısı ilk açılışta boş gelir; kullanıcı seçerse yazdırılır, seçmezse yazdırılmaz.
    setTaniYaziciId("");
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
      onEntered={() => fisSelectRef.current?.focus()}
      centered
      size="sm"
      backdrop="static"
      style={{ zIndex: 1085 }}
      onKeyDown={(e: React.KeyboardEvent) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handleConfirm();
        }
      }}
    >
      <Modal.Header closeButton className="py-1.5 px-3 bg-light border-bottom">
        <Modal.Title className="d-flex align-items-center gap-1.5 fw-semibold text-dark" style={{ fontSize: "13px" }}>
          <IconPrinter size={15} className="text-primary" />
          <span>Yazıcı sorma</span>
        </Modal.Title>
      </Modal.Header>

      <Modal.Body className="py-3 px-3">
        {musteriUnvan && (
          <div
            className="mb-2.5 px-2 py-1 rounded bg-light border text-truncate"
            style={{ fontSize: "11.5px" }}
            title={musteriUnvan}
          >
            <span className="text-secondary me-1">Müşteri:</span>
            <strong className="text-dark">{musteriUnvan}</strong>
          </div>
        )}

        <div className="d-flex align-items-center gap-2 mb-2.5">
          <Form.Label
            className="mb-0 fw-semibold text-dark text-end flex-shrink-0"
            style={{ width: "86px", fontSize: "12.5px" }}
          >
            Yazıcı no
          </Form.Label>
          <Form.Select
            ref={fisSelectRef}
            size="sm"
            value={fisYaziciId}
            onChange={(e) => setFisYaziciId(e.target.value)}
            style={{ fontSize: "12.5px", height: "30px" }}
            autoFocus
          >
            <option value="">Varsayılan</option>
            {yazicilar.map((y) => (
              <option key={y.id} value={String(y.id)}>
                {y.id} - {y.ad}
              </option>
            ))}
          </Form.Select>
        </div>

        <div className="d-flex align-items-center gap-2 mb-3">
          <Form.Label
            className="mb-0 fw-semibold text-dark text-end flex-shrink-0"
            style={{ width: "86px", fontSize: "12.5px" }}
          >
            Müşteri tanı
          </Form.Label>
          <Form.Select
            size="sm"
            value={taniYaziciId}
            onChange={(e) => setTaniYaziciId(e.target.value)}
            style={{ fontSize: "12.5px", height: "30px" }}
          >
            <option value="">Yazdırma</option>
            {yazicilar.map((y) => (
              <option key={y.id} value={String(y.id)}>
                {y.id} - {y.ad}
              </option>
            ))}
          </Form.Select>
        </div>

        <div className="d-flex justify-content-center">
          <Button
            variant="light"
            size="sm"
            className="border shadow-2xs fw-semibold px-4 d-inline-flex align-items-center gap-1.5"
            style={{ fontSize: "12.5px", height: "31px" }}
            onClick={handleConfirm}
          >
            <IconCheck size={16} className="text-success" stroke={2.5} />
            <span>Tamam</span>
          </Button>
        </div>
      </Modal.Body>
    </Modal>
  );
};

export default MusteriTaniYaziciModal;
