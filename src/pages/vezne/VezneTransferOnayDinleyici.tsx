import React, { useEffect, useState, useCallback, useRef } from "react";
import { Modal, Button, Table, Badge, Spinner, Alert } from "react-bootstrap";
import { IconCheck, IconX, IconArrowsExchange } from "@tabler/icons-react";
import { useAuth } from "../../context/AuthContext";
import {
  VezneTransferiService,
  VezneTransferOnayItem,
} from "../../services/vezneTransferiService";
import {
  IslemOnayService,
  IslemOnayItem,
  PendingApprovalMeta,
  ISLEM_ONAY_BEKLE_EVENT,
} from "../../services/islemOnayService";
import { vezneSync, notifyVezneBakiyeChanged } from "../../services/vezneSyncService";

/**
 * 1) Onay verecek veznenin kullanıcılarında bekleyen Vezne Transferi taleplerini popup olarak açar.
 *    Aynı vezneden herhangi biri onay/red verince diğer kullanıcıların ekranından otomatik kalkar.
 * 2) İstek gönderen kullanıcıda red/kabul sonucu geldiğinde hangi kayıt olduğu ve içeriğiyle birlikte
 *    sonuç modalını gösterir; kullanıcı Tamam'a basınca kapanır.
 */
export const VezneTransferOnayDinleyici: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const [pendingQueue, setPendingQueue] = useState<VezneTransferOnayItem[]>([]);
  const [resultQueue, setResultQueue] = useState<VezneTransferOnayItem[]>([]);
  const [genericPendingQueue, setGenericPendingQueue] = useState<IslemOnayItem[]>([]);
  const [waitingMeta, setWaitingMeta] = useState<PendingApprovalMeta | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activePendingIdRef = useRef<number | null>(null);
  const activeResultIdRef = useRef<number | null>(null);
  const activeGenericIdRef = useRef<number | null>(null);

  const activePending = pendingQueue.length > 0 ? pendingQueue[0] : null;
  const activeGenericPending = !activePending && genericPendingQueue.length > 0 ? genericPendingQueue[0] : null;
  const activeResult = !activePending && !activeGenericPending && resultQueue.length > 0 ? resultQueue[0] : null;
  activePendingIdRef.current = activePending?.onayId ?? null;
  activeGenericIdRef.current = activeGenericPending?.onayId ?? null;
  activeResultIdRef.current = activeResult?.onayId ?? null;

  useEffect(() => {
    const onWait = (ev: any) => {
      setWaitingMeta(ev?.detail || null);
    };
    window.addEventListener(ISLEM_ONAY_BEKLE_EVENT, onWait);
    return () => window.removeEventListener(ISLEM_ONAY_BEKLE_EVENT, onWait);
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const [pendingList, resultList, genericList] = await Promise.all([
          VezneTransferiService.getPendingApprovals().catch(() => []),
          VezneTransferiService.getUnseenApprovalResults().catch(() => []),
          IslemOnayService.getPendingApprovals().catch(() => []),
        ]);
        if (cancelled) return;

        setPendingQueue((prev) => {
          if (pendingList.length === 0) return prev.length === 0 ? prev : [];
          if (activePendingIdRef.current) {
            const cur = pendingList.find((x) => x.onayId === activePendingIdRef.current);
            if (cur) {
              return [cur, ...pendingList.filter((x) => x.onayId !== cur.onayId)];
            }
          }
          return pendingList;
        });

        setGenericPendingQueue((prev) => {
          if (genericList.length === 0) return prev.length === 0 ? prev : [];
          if (activeGenericIdRef.current) {
            const cur = genericList.find((x) => x.onayId === activeGenericIdRef.current);
            if (cur) {
              return [cur, ...genericList.filter((x) => x.onayId !== cur.onayId)];
            }
          }
          return genericList;
        });

        setResultQueue((prev) => {
          if (resultList.length === 0) return prev.length === 0 ? prev : [];
          if (activeResultIdRef.current) {
            const cur = resultList.find((x) => x.onayId === activeResultIdRef.current);
            if (cur) {
              return [cur, ...resultList.filter((x) => x.onayId !== cur.onayId)];
            }
          }
          return resultList;
        });
      } catch {
        // sessiz
      }
    };

    void poll();
    const unsubscribe = vezneSync.subscribe((ev: any) => {
      if (ev?.source === "islem_onay" || ev?.event === "ISLEM_ONAY_YENI" || ev?.event === "ISLEM_ONAY_KARAR") {
        void poll();
      }
    });
    const timer = window.setInterval(() => void poll(), 2000);
    return () => {
      cancelled = true;
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [isAuthenticated, user?.id]);

  const handleGenericDecision = useCallback(
    async (karar: "ONAYLANDI" | "REDDEDILDI") => {
      if (!activeGenericPending || submitting) return;
      setSubmitting(true);
      setError(null);
      try {
        await IslemOnayService.decide(activeGenericPending.onayId, karar);
        setGenericPendingQueue((prev) => prev.filter((x) => x.onayId !== activeGenericPending.onayId));
        if (karar === "ONAYLANDI") {
          notifyVezneBakiyeChanged({ source: "islem_onay", onayId: activeGenericPending.onayId });
        }
      } catch (err: any) {
        setError(err?.message || "İşlem onaylanırken hata oluştu.");
      } finally {
        setSubmitting(false);
      }
    },
    [activeGenericPending, submitting]
  );

  const handleDecision = useCallback(
    async (karar: "ONAYLANDI" | "REDDEDILDI") => {
      if (!activePending || submitting) return;
      setSubmitting(true);
      setError(null);
      try {
        await VezneTransferiService.decideApproval(activePending.onayId, karar);
        setPendingQueue((prev) => prev.filter((x) => x.onayId !== activePending.onayId));
      } catch (err: any) {
        setError(err?.message || "İşlem onaylanırken hata oluştu.");
      } finally {
        setSubmitting(false);
      }
    },
    [activePending, submitting]
  );

  const handleAcknowledgeResult = useCallback(async () => {
    if (!activeResult || submitting) return;
    setSubmitting(true);
    try {
      await VezneTransferiService.markApprovalResultSeen(activeResult.onayId);
      if (activeResult.durum === "ONAYLANDI") {
        notifyVezneBakiyeChanged({ type: "transfer" });
      }
      setResultQueue((prev) => prev.filter((x) => x.onayId !== activeResult.onayId));
    } catch {
      setResultQueue((prev) => prev.filter((x) => x.onayId !== activeResult.onayId));
    } finally {
      setSubmitting(false);
    }
  }, [activeResult, submitting]);

  // 1) Onaylayıcı Popup (Kabul / Red)
  if (activePending) {
    return (
      <Modal show={true} backdrop="static" keyboard={false} centered>
        <Modal.Header className="bg-primary-subtle border-primary py-2">
          <Modal.Title className="fs-6 fw-bold text-primary d-flex align-items-center gap-2">
            <IconArrowsExchange size={20} />
            Vezne Transferi İşlem İzni
            <Badge bg={activePending.islemTipi === "DUZELTME" ? "warning" : "primary"} className="ms-1">
              {activePending.islemTipi === "DUZELTME" ? "Düzeltme" : "Yeni Kayıt"}
            </Badge>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3">
          {error && (
            <Alert variant="danger" className="py-2 px-3 small mb-2">
              {error}
            </Alert>
          )}

          <div className="p-2 bg-light rounded border mb-2 small">
            <div className="d-flex justify-content-between mb-1">
              <span className="text-secondary">Talep Eden:</span>
              <strong className="text-dark">{activePending.talepEdenAd}</strong>
            </div>
            <div className="d-flex justify-content-between mb-1">
              <span className="text-secondary">Tarih:</span>
              <strong className="font-monospace">{activePending.tarih}</strong>
            </div>
            <div className="d-flex justify-content-between mb-1">
              <span className="text-secondary">Veren Vezne:</span>
              <strong className="text-danger">{activePending.verenVezneAd}</strong>
            </div>
            <div className="d-flex justify-content-between mb-1">
              <span className="text-secondary">Alan Vezne:</span>
              <strong className="text-success">{activePending.alanVezneAd}</strong>
            </div>
            {activePending.aciklama && (
              <div className="d-flex justify-content-between">
                <span className="text-secondary">Açıklama:</span>
                <span className="text-dark text-end">{activePending.aciklama}</span>
              </div>
            )}
          </div>

          <Table size="sm" bordered className="mb-0 align-middle small">
            <thead className="table-light">
              <tr>
                <th>Para Birimi</th>
                <th className="text-end" style={{ width: "140px" }}>Miktar</th>
              </tr>
            </thead>
            <tbody>
              {(activePending.satirlar || []).map((s, idx) => (
                <tr key={idx}>
                  <td className="fw-semibold">
                    {s.paraKodu ? `${s.paraKodu} - ${s.paraAdi || ""}` : `#${s.paraId}`}
                  </td>
                  <td className="text-end font-monospace fw-bold">
                    {Number(s.miktar || 0).toLocaleString("tr-TR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 4,
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Modal.Body>
        <Modal.Footer className="py-2 d-flex justify-content-between">
          <Button
            variant="danger"
            size="sm"
            disabled={submitting}
            onClick={() => void handleDecision("REDDEDILDI")}
            className="d-inline-flex align-items-center gap-1 px-3 fw-semibold"
          >
            {submitting ? <Spinner animation="border" size="sm" /> : <IconX size={16} />} Reddet
          </Button>
          <Button
            variant="success"
            size="sm"
            disabled={submitting}
            onClick={() => void handleDecision("ONAYLANDI")}
            className="d-inline-flex align-items-center gap-1 px-3 fw-semibold"
          >
            {submitting ? <Spinner animation="border" size="sm" /> : <IconCheck size={16} />} Kabul Et &amp; Kaydet
          </Button>
        </Modal.Footer>
      </Modal>
    );
  }

  // 1b) Genel İşlem İzni Onay Popup'ı (Döviz, Sarraf, Perakende, Cari vb.)
  if (activeGenericPending) {
    const ozet = activeGenericPending.ozet || {};
    return (
      <Modal show={true} backdrop="static" keyboard={false} centered style={{ zIndex: 1095 }}>
        <Modal.Header className="bg-primary-subtle border-primary py-2">
          <Modal.Title className="fs-6 fw-bold text-primary d-flex align-items-center gap-2">
            <IconArrowsExchange size={20} />
            <span>{activeGenericPending.islemAdi} — İşlem İzni</span>
            <Badge bg={activeGenericPending.islemTipi === "DUZELTME" ? "warning" : "primary"} className="ms-1">
              {activeGenericPending.islemTipi === "DUZELTME" ? "Düzeltme" : "Yeni Kayıt"}
            </Badge>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3">
          {error && (
            <Alert variant="danger" className="py-2 px-3 small mb-2">
              {error}
            </Alert>
          )}

          <div className="p-2 bg-light rounded border mb-2 small">
            <div className="d-flex justify-content-between mb-1">
              <span className="text-secondary">Talep Eden:</span>
              <strong className="text-dark">{activeGenericPending.talepEdenAd}</strong>
            </div>
            {ozet.tarih && (
              <div className="d-flex justify-content-between mb-1">
                <span className="text-secondary">Tarih:</span>
                <strong className="font-monospace">{ozet.tarih}</strong>
              </div>
            )}
            {ozet.unvan && (
              <div className="d-flex justify-content-between mb-1">
                <span className="text-secondary">Müşteri / Cari:</span>
                <strong className="text-dark text-end">{ozet.unvan}</strong>
              </div>
            )}
            {ozet.toplamTutar !== undefined && ozet.toplamTutar > 0 && (
              <div className="d-flex justify-content-between mb-1">
                <span className="text-secondary">Toplam Tutar:</span>
                <strong className="font-monospace text-primary">
                  {Number(ozet.toplamTutar).toLocaleString("tr-TR", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{" "}
                  TL
                </strong>
              </div>
            )}
            {ozet.aciklama && (
              <div className="d-flex justify-content-between">
                <span className="text-secondary">Açıklama:</span>
                <span className="text-dark text-end">{ozet.aciklama}</span>
              </div>
            )}
          </div>

          {Array.isArray(ozet.satirlar) && ozet.satirlar.length > 0 && (
            <Table size="sm" bordered className="mb-0 align-middle small">
              <thead className="table-light">
                <tr>
                  <th>Kalem / Para</th>
                  <th className="text-end">Miktar</th>
                  <th className="text-end">Kur / Fiyat</th>
                  <th className="text-end">Tutar</th>
                </tr>
              </thead>
              <tbody>
                {ozet.satirlar.map((s, idx) => (
                  <tr key={idx}>
                    <td className="fw-semibold">{s.ad}</td>
                    <td className="text-end font-monospace">
                      {s.miktar !== "" && s.miktar !== undefined
                        ? `${Number(s.miktar).toLocaleString("tr-TR", { maximumFractionDigits: 4 })} ${s.birim || ""}`.trim()
                        : "-"}
                    </td>
                    <td className="text-end font-monospace">
                      {s.kur !== "" && s.kur !== undefined
                        ? Number(s.kur).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })
                        : "-"}
                    </td>
                    <td className="text-end font-monospace fw-bold">
                      {s.tutar !== "" && s.tutar !== undefined
                        ? Number(s.tutar).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                        : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Modal.Body>
        <Modal.Footer className="py-2 d-flex justify-content-between">
          <Button
            variant="danger"
            size="sm"
            disabled={submitting}
            onClick={() => void handleGenericDecision("REDDEDILDI")}
            className="d-inline-flex align-items-center gap-1 px-3 fw-semibold"
          >
            {submitting ? <Spinner animation="border" size="sm" /> : <IconX size={16} />} Reddet
          </Button>
          <Button
            variant="success"
            size="sm"
            disabled={submitting}
            onClick={() => void handleGenericDecision("ONAYLANDI")}
            className="d-inline-flex align-items-center gap-1 px-3 fw-semibold"
          >
            {submitting ? <Spinner animation="border" size="sm" /> : <IconCheck size={16} />} Kabul Et &amp; Kaydet
          </Button>
        </Modal.Footer>
      </Modal>
    );
  }

  // 2) Talep Eden Kullanıcı İçin Sonuç Popup'ı (Kabul / Red + Kayıt Detayı)
  if (activeResult) {
    const isApproved = activeResult.durum === "ONAYLANDI";
    return (
      <Modal show={true} backdrop="static" keyboard={false} centered>
        <Modal.Header
          className={`py-2 ${
            isApproved ? "bg-success-subtle border-success" : "bg-danger-subtle border-danger"
          }`}
        >
          <Modal.Title
            className={`fs-6 fw-bold d-flex align-items-center gap-2 ${
              isApproved ? "text-success" : "text-danger"
            }`}
          >
            {isApproved ? <IconCheck size={20} /> : <IconX size={20} />}
            {isApproved ? "Vezne Transferi Kabul Edildi" : "Vezne Transferi Reddedildi"}
            <Badge bg={activeResult.islemTipi === "DUZELTME" ? "warning" : "secondary"} className="ms-1">
              {activeResult.islemTipi === "DUZELTME" ? "Düzeltme" : "Yeni Kayıt"}
            </Badge>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3">
          <Alert variant={isApproved ? "success" : "danger"} className="py-2 px-3 small mb-2 fw-semibold">
            {isApproved
              ? `Talebiniz ${activeResult.kararVerenAd || "yetkili"} tarafından KABUL EDİLDİ ve kaydedildi.${
                  activeResult.transferId ? ` (Kayıt No: #${activeResult.transferId})` : ""
                }`
              : `Talebiniz ${activeResult.kararVerenAd || "yetkili"} tarafından REDDEDİLDİ. Kayıt yapılmadı.`}
          </Alert>

          <div className="p-2 bg-light rounded border mb-2 small">
            <div className="d-flex justify-content-between mb-1">
              <span className="text-secondary">Tarih:</span>
              <strong className="font-monospace">{activeResult.tarih}</strong>
            </div>
            <div className="d-flex justify-content-between mb-1">
              <span className="text-secondary">Veren Vezne:</span>
              <strong className="text-danger">{activeResult.verenVezneAd}</strong>
            </div>
            <div className="d-flex justify-content-between mb-1">
              <span className="text-secondary">Alan Vezne:</span>
              <strong className="text-success">{activeResult.alanVezneAd}</strong>
            </div>
            {activeResult.aciklama && (
              <div className="d-flex justify-content-between">
                <span className="text-secondary">Açıklama:</span>
                <span className="text-dark text-end">{activeResult.aciklama}</span>
              </div>
            )}
          </div>

          <Table size="sm" bordered className="mb-0 align-middle small">
            <thead className="table-light">
              <tr>
                <th>Para Birimi</th>
                <th className="text-end" style={{ width: "140px" }}>Miktar</th>
              </tr>
            </thead>
            <tbody>
              {(activeResult.satirlar || []).map((s, idx) => (
                <tr key={idx}>
                  <td className="fw-semibold">
                    {s.paraKodu ? `${s.paraKodu} - ${s.paraAdi || ""}` : `#${s.paraId}`}
                  </td>
                  <td className="text-end font-monospace fw-bold">
                    {Number(s.miktar || 0).toLocaleString("tr-TR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 4,
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Modal.Body>
        <Modal.Footer className="py-2 justify-content-end">
          <Button
            variant={isApproved ? "success" : "danger"}
            size="sm"
            disabled={submitting}
            autoFocus
            onClick={() => void handleAcknowledgeResult()}
            className="px-4 fw-semibold"
          >
            Tamam
          </Button>
        </Modal.Footer>
      </Modal>
    );
  }

  // 3) Talep Eden Kullanıcı İçin Canlı Onay Bekleme Modalı
  if (waitingMeta) {
    return (
      <Modal show={true} backdrop="static" keyboard={false} centered size="sm" style={{ zIndex: 1095 }}>
        <Modal.Header className="bg-warning-subtle border-warning py-2">
          <Modal.Title className="fs-6 fw-bold text-dark d-flex align-items-center gap-2">
            <Spinner animation="border" size="sm" variant="warning" />
            <span>Vezne Onayı Bekleniyor</span>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3 text-center small">
          <div className="fw-bold text-dark mb-1">{waitingMeta.islemAdi}</div>
          <div className="text-secondary">
            İşlem <strong>{waitingMeta.onayVezneAd}</strong> veznesine onay için iletildi.
          </div>
          <div className="text-muted mt-2" style={{ fontSize: "11.5px" }}>
            Vezne onayladığında kayıt otomatik tamamlanacak; reddederse kaydedilmeyecektir.
          </div>
        </Modal.Body>
      </Modal>
    );
  }

  return null;
};

export default VezneTransferOnayDinleyici;
