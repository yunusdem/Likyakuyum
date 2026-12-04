import React, { useState, useEffect, useMemo } from "react";
import {
  Modal,
  Row,
  Col,
  Form,
  Button,
  Table,
  Badge,
  Alert,
  Spinner,
  InputGroup,
  Card,
} from "react-bootstrap";
import {
  IconArrowsExchange,
  IconRefresh,
  IconCheck,
  IconAlertCircle,
  IconAlertTriangle,
  IconDatabase,
} from "@tabler/icons-react";
import {
  DovizFisService,
  DovizFisAktarmaItem,
  DovizFisAktarmaOnizlemeResult,
  DovizFisAktarmaCalistirResult,
} from "../../services/dovizFisService";
import { CompanyService } from "../../services/companyService";
import { AuthService } from "../../services/authService";
import { StatisticService, StatisticItem } from "../../services/statisticService";
import { useToast } from "../../context/ToastContext";

export interface FisAktarmaModalProps {
  show: boolean;
  onClose: () => void;
  onSuccess?: (result?: DovizFisAktarmaCalistirResult) => void;
  initialIlkTarih?: string;
  initialSonTarih?: string;
  initialDizaynKodu?: string;
  initialHedefVeritabani?: string;
  autoFetch?: boolean;
}

export const FisAktarmaModal: React.FC<FisAktarmaModalProps> = ({
  show,
  onClose,
  onSuccess,
  initialIlkTarih,
  initialSonTarih,
  initialDizaynKodu,
  initialHedefVeritabani,
  autoFetch = false,
}) => {
  const { showSuccess, showError } = useToast();
  const todayStr = useMemo(() => new Date().toISOString().split("T")[0], []);
  const activeDb = useMemo(() => {
    return (AuthService.getActiveDb() || localStorage.getItem("kuyumcu_erp_active_db") || "").trim();
  }, []);

  const [ilkTarih, setIlkTarih] = useState<string>(todayStr);
  const [sonTarih, setSonTarih] = useState<string>(todayStr);
  const [dizaynKodu, setDizaynKodu] = useState<string>("");

  // Aktarılan DB (Firma tanımlarından veya sayfadan gelir)
  const [hedefVeritabani, setHedefVeritabani] = useState<string>("");

  const [previewResult, setPreviewResult] = useState<DovizFisAktarmaOnizlemeResult | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  const [loadingPreview, setLoadingPreview] = useState<boolean>(false);
  const [visibleRowLimit, setVisibleRowLimit] = useState<number>(200);
  const [loadingAktar, setLoadingAktar] = useState<boolean>(false);
  const [aktarProgress, setAktarProgress] = useState<{ done: number; total: number } | null>(null);
  const [aktarResult, setAktarResult] = useState<DovizFisAktarmaCalistirResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statsList, setStatsList] = useState<StatisticItem[]>([]);
  const [confirmModalState, setConfirmModalState] = useState<{
    show: boolean;
    count: number;
    targetDb: string;
  }>({ show: false, count: 0, targetDb: "" });
  const [missingParaModal, setMissingParaModal] = useState<{
    show: boolean;
    targetDb: string;
    eksikParalar: Array<{ paraId: number; kod: string; ad: string }>;
    tumEksikParalar: Array<{ paraId: number; kod: string; ad: string }>;
    toplamKaynakPara: number;
    continueReceiptTransfer: boolean;
  }>({
    show: false,
    targetDb: "",
    eksikParalar: [],
    tumEksikParalar: [],
    toplamKaynakPara: 0,
    continueReceiptTransfer: true,
  });
  const [loadingParaAktar, setLoadingParaAktar] = useState<boolean>(false);
  const [checkingParalar, setCheckingParalar] = useState<boolean>(false);

  // Fiş listesi helper
  const fislerList: DovizFisAktarmaItem[] = useMemo(() => {
    let list: DovizFisAktarmaItem[] = [];
    if (previewResult) {
      if (Array.isArray(previewResult.fisler)) {
        list = previewResult.fisler;
      } else if (Array.isArray((previewResult as any).kaynakFisler)) {
        list = (previewResult as any).kaynakFisler;
      }
    }
    // Fiş dizayn tipi 1 olanlar aktarma ekranında gözükmemeli
    return list.filter((f) => {
      const dizayn = Number(f.dizaynKodu ?? (f as any).dizaynTipi ?? 0);
      return dizayn !== 1;
    });
  }, [previewResult]);

  // Güvenli özet bilgisi
  const ozetInfo = useMemo(() => {
    if (previewResult?.ozet) return previewResult.ozet;
    const toplamFisSayisi = fislerList.length;
    const yeniEklenecekSayisi = fislerList.filter((f) => f.hedefDurumu === "YENI").length;
    const guncellenecekSayisi = fislerList.filter((f) => f.hedefDurumu === "GUNCELLEME").length;
    const zatenAktarilmisSayisi = fislerList.filter((f) => f.dahaOnceAktarildi).length;
    const toplamTutarTl = fislerList.reduce(
      (acc, f) => acc + (Number(f.tutar) || Number((f as any).toplamTutar) || 0),
      0
    );
    return {
      toplamFisSayisi,
      yeniEklenecekSayisi,
      guncellenecekSayisi,
      zatenAktarilmisSayisi,
      toplamTutarTl,
    };
  }, [previewResult, fislerList]);

  // Parametreli fiş önizleme getirme fonksiyonu
  const fetchPreviewWithParams = async (params: {
    startD: string;
    endD: string;
    dKodu?: string;
    hedefDb?: string;
  }) => {
    const { startD, endD, dKodu, hedefDb } = params;
    if (!startD || !endD) {
      setErrorMsg("Lütfen ilk tarih ve son tarihi seçiniz.");
      return;
    }
    setErrorMsg(null);
    setAktarResult(null);
    setLoadingPreview(true);
    try {
      const apiDizaynKodu = dKodu === "all" || dKodu === "" ? undefined : dKodu;
      const res = await DovizFisService.getAktarmaOnizleme({
        ilkTarih: startD,
        sonTarih: endD,
        dizaynKodu: apiDizaynKodu,
        hedefVeritabani: (hedefDb || "").trim() || undefined,
      });

      setPreviewResult(res);
      setVisibleRowLimit(200);

      // Kullanıcı talebi: Tümü seçili gelecek varsayılan olarak; kullanıcı istediklerinin tikini kaldırabilecek.
      const allSlips = (res.fisler || (res as any).kaynakFisler || []).filter((f: any) => {
        const dizayn = Number(f.dizaynKodu ?? f.dizaynTipi ?? 0);
        return dizayn !== 1;
      });
      setSelectedIds(new Set(allSlips.map((f: any) => f.fisId)));

      if (res?.hedefVeritabani && !hedefVeritabani) {
        setHedefVeritabani(res.hedefVeritabani);
      }
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || err.message || "Fişler listelenirken hata oluştu.");
    } finally {
      setLoadingPreview(false);
    }
  };

  // Load defaults when modal opens
  useEffect(() => {
    if (show) {
      setErrorMsg(null);
      setAktarResult(null);
      const startD = initialIlkTarih || todayStr;
      const endD = initialSonTarih || todayStr;
      const dKodu = initialDizaynKodu !== undefined ? initialDizaynKodu : "";

      setIlkTarih(startD);
      setSonTarih(endD);
      setDizaynKodu(dKodu);

      if (initialHedefVeritabani !== undefined) {
        if (activeDb && initialHedefVeritabani.trim().toLowerCase() === activeDb.toLowerCase()) {
          setHedefVeritabani("");
        } else {
          setHedefVeritabani(initialHedefVeritabani);
        }
      }

      loadCompanyDefaults();
      StatisticService.getStatistics()
        .then((res) => setStatsList(res || []))
        .catch(() => { });

      if (autoFetch) {
        fetchPreviewWithParams({
          startD,
          endD,
          dKodu,
          hedefDb: initialHedefVeritabani,
        });
      }
    }
  }, [show]);

  const loadCompanyDefaults = async () => {
    try {
      const def = await CompanyService.getDefinitions();
      if (def?.DIGER_VERITABANI_ADI) {
        const val = def.DIGER_VERITABANI_ADI.trim();
        if (activeDb && val.toLowerCase() === activeDb.toLowerCase()) {
          // Aktif çalışılan DB hedef olarak seçilemez (pasif)
          setHedefVeritabani("");
        } else if (!hedefVeritabani) {
          setHedefVeritabani(val);
        }
      }
    } catch (err) {
      console.error("Firma tanımları okunamadı:", err);
    }
  };

  const handleFetchPreview = async () => {
    await fetchPreviewWithParams({
      startD: ilkTarih,
      endD: sonTarih,
      dKodu: dizaynKodu,
      hedefDb: hedefVeritabani,
    });
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(new Set(fislerList.map((f) => f.fisId)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const handleToggleSelect = (fisId: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fisId)) {
        next.delete(fisId);
      } else {
        next.add(fisId);
      }
      return next;
    });
  };

  const handleCalistirAktarma = () => {
    if (selectedIds.size === 0) {
      setErrorMsg("Lütfen aktarılacak en az bir fiş seçiniz.");
      return;
    }

    const targetDb = (hedefVeritabani || previewResult?.hedefVeritabani || "").trim();
    if (!targetDb) {
      const msg = "Lütfen fişlerin aktarılacağı hedef veritabanı alanını belirleyiniz.";
      setErrorMsg(msg);
      showError(msg);
      return;
    }

    if (activeDb && targetDb.toLowerCase() === activeDb.toLowerCase()) {
      const msg = "Aktif çalışılan veritabanına fiş aktarımı yapılamaz. Lütfen firmanıza ait farklı bir hedef alan seçiniz.";
      setErrorMsg(msg);
      showError(msg);
      return;
    }

    setConfirmModalState({
      show: true,
      count: selectedIds.size,
      targetDb,
    });
  };

  const executeAktarma = async (skipParaCheck: boolean = false) => {
    setConfirmModalState((prev) => ({ ...prev, show: false }));
    setErrorMsg(null);
    setAktarResult(null);
    setLoadingAktar(true);

    const allIds = Array.from(selectedIds);
    const targetDb = (hedefVeritabani || previewResult?.hedefVeritabani || "").trim();

    // Hedef veritabanında eksik para birimi var mı kontrol et
    if (!skipParaCheck) {
      try {
        const paraCheck = await DovizFisService.getAktarmaEksikParalar({
          fisIdler: allIds,
          hedefVeritabani: targetDb || undefined,
        });
        if (paraCheck.eksikParalar && paraCheck.eksikParalar.length > 0) {
          setLoadingAktar(false);
          setMissingParaModal({
            show: true,
            targetDb: paraCheck.hedefVeritabani || targetDb,
            eksikParalar: paraCheck.eksikParalar,
            tumEksikParalar: paraCheck.tumEksikParalar || paraCheck.eksikParalar,
            toplamKaynakPara: paraCheck.toplamKaynakPara || 0,
            continueReceiptTransfer: true,
          });
          return;
        }
      } catch {
        // Kontrol başarısız olursa normal aktarım akışına devam et
      }
    }

    const fisById = new Map<number, DovizFisAktarmaItem>(fislerList.map((f) => [f.fisId, f]));
    const CHUNK_SIZE = 200;

    let toplamYeni = 0;
    let toplamGuncellenen = 0;
    const tumDetaylar: NonNullable<DovizFisAktarmaCalistirResult["aktarilanDetaylar"]> = [];
    const tumHatalar: DovizFisAktarmaCalistirResult["hatalar"] = [];

    setAktarProgress({ done: 0, total: allIds.length });

    try {
      for (let i = 0; i < allIds.length; i += CHUNK_SIZE) {
        const chunkIds = allIds.slice(i, i + CHUNK_SIZE);
        try {
          const res = await DovizFisService.calistirAktarma({
            fisIdler: chunkIds,
            ilkTarih,
            sonTarih,
            dizaynKodu: dizaynKodu || undefined,
            hedefVeritabani: hedefVeritabani.trim() || undefined,
          });
          toplamYeni += res.yeniEklenenSayisi ?? res.yeniKayit ?? 0;
          toplamGuncellenen += res.guncellenenSayisi ?? res.guncellenen ?? 0;
          if (Array.isArray(res.aktarilanDetaylar)) {
            tumDetaylar.push(...res.aktarilanDetaylar);
          }
          if (Array.isArray(res.hatalar)) {
            tumHatalar.push(...res.hatalar);
          }
        } catch (chunkErr: any) {
          const chunkMsg =
            chunkErr?.response?.data?.message ||
            chunkErr?.response?.data?.error ||
            chunkErr?.message ||
            "Sunucu / bağlantı hatası nedeniyle bu grup aktarılamadı.";
          for (const fid of chunkIds) {
            const fInfo = fisById.get(fid);
            tumHatalar.push({
              fisId: fid,
              seriNo: fInfo?.seriNo,
              belgeNo: fInfo?.belgeNo,
              tarih: fInfo?.tarih,
              unvan: fInfo?.unvan,
              hata: chunkMsg,
            });
          }
        }
        setAktarProgress({ done: Math.min(i + chunkIds.length, allIds.length), total: allIds.length });
      }

      const toplamAktarilan = toplamYeni + toplamGuncellenen;
      const mergedResult: DovizFisAktarmaCalistirResult = {
        toplamIstek: allIds.length,
        aktarilanSayisi: toplamAktarilan,
        aktarilanToplam: toplamAktarilan,
        yeniEklenenSayisi: toplamYeni,
        yeniKayit: toplamYeni,
        guncellenenSayisi: toplamGuncellenen,
        guncellenen: toplamGuncellenen,
        hatalar: tumHatalar,
        aktarilanDetaylar: tumDetaylar,
        message:
          tumHatalar.length > 0
            ? `${toplamAktarilan} adet fiş aktarıldı, ${tumHatalar.length} adet fiş aktarılamadı.`
            : `✅ ${toplamAktarilan} adet döviz fişi başarıyla hedef veritabanına aktarıldı.`,
      };

      if (onSuccess) {
        onSuccess(mergedResult);
      }

      if (tumHatalar.length > 0) {
        const detay = tumHatalar
          .slice(0, 10)
          .map((h) => {
            const belge = [h.seriNo, h.belgeNo].filter(Boolean).join("-") || `ID #${h.fisId}`;
            return `Fiş ${belge}: ${h.hata}`;
          })
          .join("\n");
        const kalan = tumHatalar.length > 10 ? `\n...ve ${tumHatalar.length - 10} hata daha (tüm detaylar Hata mesajları bölümünde).` : "";
        const errMsg = `${toplamAktarilan} fiş aktarıldı, ${tumHatalar.length} adet fiş aktarılamadı:\n${detay}${kalan}`;
        setErrorMsg(errMsg);
        showError(`${tumHatalar.length} adet fiş aktarılamadı. Detaylar Hata mesajları bölümüne yazıldı.`, 6000);
        setAktarResult(mergedResult);
        await handleFetchPreview();
      } else {
        showSuccess(
          mergedResult.message || `✅ ${toplamAktarilan} adet döviz fişi başarıyla diğer veritabanına aktarıldı.`,
          3500
        );
        onClose();
      }
    } finally {
      setLoadingAktar(false);
      setAktarProgress(null);
    }
  };

  const handleOpenManualParaAktar = async () => {
    const targetDb = (hedefVeritabani || previewResult?.hedefVeritabani || "").trim();
    if (!targetDb) {
      showError("Lütfen önce geçerli bir hedef veritabanı seçiniz.");
      return;
    }
    if (activeDb && targetDb.toLowerCase() === activeDb.toLowerCase()) {
      showError("Aktif çalışılan veritabanına para aktarımı yapılamaz.");
      return;
    }
    setCheckingParalar(true);
    try {
      const checkRes = await DovizFisService.getAktarmaEksikParalar({
        hedefVeritabani: targetDb,
      });
      const tumEksik = checkRes.tumEksikParalar || checkRes.eksikParalar || [];
      if (tumEksik.length === 0) {
        showSuccess(`✅ Mevcut veritabanındaki tüm para birimleri '${checkRes.hedefVeritabani || targetDb}' veritabanında zaten tanımlı.`, 3500);
        return;
      }
      setMissingParaModal({
        show: true,
        targetDb: checkRes.hedefVeritabani || targetDb,
        eksikParalar: tumEksik,
        tumEksikParalar: tumEksik,
        toplamKaynakPara: checkRes.toplamKaynakPara || 0,
        continueReceiptTransfer: false,
      });
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || "Para birimleri kontrol edilemedi.";
      showError(`⚠️ ${msg}`, 5000);
    } finally {
      setCheckingParalar(false);
    }
  };

  const handleParalariAktarVeDevamEt = async () => {
    const shouldContinueReceipts = missingParaModal.continueReceiptTransfer;
    setLoadingParaAktar(true);
    try {
      const res = await DovizFisService.paralariAktar({
        hedefVeritabani: missingParaModal.targetDb || hedefVeritabani.trim() || undefined,
      });
      showSuccess(`✅ ${res.message}`, 3500);
      setMissingParaModal((prev) => ({ ...prev, show: false }));
      // Fiş aktarma akışından açıldıysa paralar aktarıldıktan hemen sonra fiş aktarımını başlat
      if (shouldContinueReceipts) {
        await executeAktarma(true);
      }
    } catch (err: any) {
      const errMsg =
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.message ||
        "Para birimleri hedef veritabanına aktarılamadı.";
      setErrorMsg(errMsg);
      showError(`⚠️ Para Aktarma Hatası: ${errMsg}`, 6000);
    } finally {
      setLoadingParaAktar(false);
    }
  };

  const allSelected =
    fislerList.length > 0 && selectedIds.size === fislerList.length;

  return (
    <>
    <Modal
      show={show}
      onHide={onClose}
      size="xl"
      centered
      backdrop="static"
      keyboard={!loadingAktar}
      dialogClassName="fis-aktarma-modal"
    >
      <Modal.Header closeButton={!loadingAktar} className="bg-light py-2 px-3 border-bottom d-flex align-items-center justify-content-between">
        <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2 text-primary">
          <IconArrowsExchange size={20} />
          <span>Fiş Aktarma Listesi (Veritabanına Kopyalama / Aktarma)</span>
        </Modal.Title>
        {(() => {
          const target = (hedefVeritabani || previewResult?.hedefVeritabani || "").trim();
          const isSelf = Boolean(target) && Boolean(activeDb) && target.toLowerCase() === activeDb.toLowerCase();
          return (
            <div className="d-flex align-items-center gap-2 me-4">
              <span className="small text-secondary fw-bold">Aktarılan DB:</span>
              <Badge
                bg={isSelf || !target ? "danger" : "primary"}
                className="px-3 py-1.5 font-monospace fs-7 shadow-xs d-flex align-items-center gap-1.5"
              >
                <IconDatabase size={15} />
                <span>{target || "Hedef Alan Seçilmedi"}</span>
              </Badge>
              {isSelf && (
                <Badge bg="danger" className="small">
                  ⚠️ Aktif Alan (Pasif / Seçilemez)
                </Badge>
              )}
            </div>
          );
        })()}
      </Modal.Header>

      <Modal.Body className="p-3 bg-light-subtle">
        {/* Aktarılan Veritabanı Bilgilendirme Bandı (Üstte) */}
        {(() => {
          const target = (hedefVeritabani || previewResult?.hedefVeritabani || "").trim();
          const isSelf = Boolean(target) && Boolean(activeDb) && target.toLowerCase() === activeDb.toLowerCase();
          return (
            <div
              className={`d-flex flex-wrap align-items-center justify-content-between p-2 mb-2.5 rounded-2 ${
                isSelf || !target
                  ? "bg-danger bg-opacity-10 border border-danger border-opacity-25"
                  : "bg-primary bg-opacity-10 border border-primary border-opacity-25"
              }`}
            >
              <div className="d-flex align-items-center gap-2 small">
                <IconDatabase size={17} className={isSelf || !target ? "text-danger flex-shrink-0" : "text-primary flex-shrink-0"} />
                <span className="text-secondary fw-bold">Fiş Aktarma Alanı (Aktarılan DB):</span>
                <Badge bg={isSelf || !target ? "danger" : "primary"} className="font-monospace px-3 py-1 fs-7">
                  {target || "Hedef Veritabanı Seçilmedi"}
                </Badge>
                {isSelf && (
                  <Badge bg="danger">
                    ⚠️ Aktif Çalışılan Alan Seçilemez (Pasif)
                  </Badge>
                )}
              </div>
              <span className="text-muted small" style={{ fontSize: "12px" }}>
                {isSelf
                  ? "⚠️ Aktif veritabanına aktarım yapılamaz. Lütfen firmanıza ait farklı bir hedef alan seçiniz."
                  : "* Fişler seçilen kriterlere göre doğrudan hedef veritabanına kopyalanır / aktarılır."}
              </span>
            </div>
          );
        })()}

        {/* 1. Filtre Kartı (Yalnızca Tarihler ve Fiş Dizayn Tipi) */}
        <Card className="border shadow-none mb-3">
          <Card.Body className="p-3">
            <Row className="g-2 align-items-end">
              <Col xs={12} sm={6} md={3}>
                <Form.Group>
                  <Form.Label className="small fw-semibold text-secondary mb-1">
                    İlk Tarih
                  </Form.Label>
                  <InputGroup size="sm">
                    <Form.Control
                      type="date"
                      value={ilkTarih}
                      onChange={(e) => setIlkTarih(e.target.value)}
                      className="bg-white border font-monospace"
                    />
                  </InputGroup>
                </Form.Group>
              </Col>

              <Col xs={12} sm={6} md={3}>
                <Form.Group>
                  <Form.Label className="small fw-semibold text-secondary mb-1">
                    İşlem Tarihi (Son)
                  </Form.Label>
                  <InputGroup size="sm">
                    <Form.Control
                      type="date"
                      value={sonTarih}
                      onChange={(e) => setSonTarih(e.target.value)}
                      className="bg-white border font-monospace"
                    />
                  </InputGroup>
                </Form.Group>
              </Col>

              <Col xs={12} sm={6} md={3}>
                <Form.Group>
                  <Form.Label className="small fw-semibold text-secondary mb-1">
                    Fiş Dizayn Tipi
                  </Form.Label>
                  <Form.Select
                    size="sm"
                    value={dizaynKodu}
                    onChange={(e) => setDizaynKodu(e.target.value)}
                    className="bg-white border"
                  >
                    <option value="">#Tümü (Tüm Dizaynlar)</option>
                    <option value="0">#0 (Standart)</option>
                    <option value="2">#2</option>
                    <option value="3">#3</option>
                    <option value="4">#4</option>
                    <option value="5">#5</option>
                    {statsList
                      .filter(
                        (s) =>
                          s.fisDizaynTipi !== undefined &&
                          s.fisDizaynTipi !== null &&
                          Number(s.fisDizaynTipi) !== 1
                      )
                      .map((s) => (
                        <option key={`stat-${s.id}`} value={String(s.fisDizaynTipi)}>
                          {`Dizayn ${s.fisDizaynTipi} (${s.kod}${s.aciklama ? ` - ${s.aciklama}` : ""})`}
                        </option>
                      ))}
                  </Form.Select>
                </Form.Group>
              </Col>

              <Col xs={12} sm={6} md={3}>
                <Button
                  variant="primary"
                  size="sm"
                  className="w-100 d-flex align-items-center justify-content-center gap-1.5 fw-semibold"
                  onClick={handleFetchPreview}
                  disabled={loadingPreview || loadingAktar}
                >
                  {loadingPreview ? (
                    <>
                      <Spinner animation="border" size="sm" />
                      <span>Yükleniyor...</span>
                    </>
                  ) : (
                    <>
                      <IconRefresh size={16} />
                      <span>Fişleri Listele</span>
                    </>
                  )}
                </Button>
              </Col>
            </Row>
          </Card.Body>
        </Card>

        {/* Hata Bildirimi */}
        {errorMsg && (
          <Alert variant="danger" dismissible onClose={() => setErrorMsg(null)} className="py-2 px-3 small">
            <div className="d-flex align-items-center gap-2">
              <IconAlertCircle size={20} className="flex-shrink-0 text-danger" />
              <div style={{ whiteSpace: "pre-line" }}>
                <strong>Hata:</strong> {errorMsg}
              </div>
            </div>
          </Alert>
        )}

        {/* Aktarım Sonuç Bildirimi */}
        {aktarResult && (
          <Alert
            variant={aktarResult.hatalar?.length ? "warning" : "success"}
            dismissible
            onClose={() => setAktarResult(null)}
            className="py-2 px-3 mb-3 small"
          >
            <div className="d-flex align-items-center gap-2">
              <IconCheck size={18} className="text-success flex-shrink-0" />
              <div>
                <strong>Aktarım Tamamlandı:</strong> {aktarResult.aktarilanSayisi} fiş başarıyla aktarıldı. (
                {aktarResult.yeniEklenenSayisi} Yeni Kayıt, {aktarResult.guncellenenSayisi} Güncellenen).
                {aktarResult.hatalar && aktarResult.hatalar.length > 0 && (
                  <div className="mt-1 text-danger">
                    {aktarResult.hatalar.length} adet fiş aktarılırken hata oluştu:
                    <ul className="mb-0 ps-3">
                      {aktarResult.hatalar.map((h, i) => (
                        <li key={i}>
                          Fiş #{h.fisId}: {h.hata}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </Alert>
        )}

        {/* 2. Özet Bilgi Çipleri */}
        {previewResult && (
          <div className="d-flex flex-wrap gap-2 mb-2 p-2 bg-white rounded border align-items-center justify-content-between">
            <div className="d-flex flex-wrap gap-2 align-items-center">
              <Badge bg="primary" className="px-2.5 py-1.5 fw-semibold font-monospace d-flex align-items-center gap-1 shadow-xs">
                <IconDatabase size={14} />
                <span>Aktarılan DB: <strong>{hedefVeritabani || previewResult?.hedefVeritabani || "Mevcut DB"}</strong></span>
              </Badge>
              <Badge bg="secondary" className="px-2 py-1.5 fw-normal">
                Toplam Fiş: <strong>{ozetInfo.toplamFisSayisi ?? 0}</strong>
              </Badge>
              <Badge bg="success" className="px-2 py-1.5 fw-normal">
                Yeni Eklenecek: <strong>{ozetInfo.yeniEklenecekSayisi ?? 0}</strong>
              </Badge>
              <Badge bg="warning" text="dark" className="px-2 py-1.5 fw-normal">
                Güncellenecek: <strong>{ozetInfo.guncellenecekSayisi ?? 0}</strong>
              </Badge>
              <Badge bg="info" className="px-2 py-1.5 fw-normal">
                Zaten Aktarılmış: <strong>{ozetInfo.zatenAktarilmisSayisi ?? 0}</strong>
              </Badge>
              <Badge bg="light" text="dark" className="px-2 py-1.5 border font-monospace">
                Toplam Tutar:{" "}
                <strong>
                  {(ozetInfo.toplamTutarTl ?? 0).toLocaleString("tr-TR", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{" "}
                  TL
                </strong>
              </Badge>
            </div>

            <div className="small text-secondary font-monospace">
              Seçili: <strong>{selectedIds.size}</strong> / {fislerList.length} fiş
            </div>
          </div>
        )}

        {/* 3. Fiş Listesi Tablosu */}
        <div
          className="table-responsive bg-white rounded border"
          style={{ maxHeight: "420px", overflowY: "auto" }}
        >
          <Table hover size="sm" className="mb-0 align-middle text-nowrap" style={{ fontSize: "12.5px" }}>
            <thead className="table-light sticky-top" style={{ zIndex: 1 }}>
              <tr>
                <th style={{ width: "36px" }} className="text-center">
                  <Form.Check
                    type="checkbox"
                    checked={allSelected}
                    onChange={(e) => handleSelectAll(e.target.checked)}
                    title={fislerList.length === 0 ? "Fiş bulunmuyor" : "Tüm Fişleri Seç / Kaldır"}
                    disabled={fislerList.length === 0}
                  />
                </th>
                <th style={{ width: "65px" }}>Fiş ID</th>
                <th style={{ width: "120px" }}>Seri / Belge</th>
                <th style={{ width: "95px" }}>Tarih</th>
                <th style={{ width: "70px" }}>Tip</th>
                <th style={{ width: "80px" }}>Dizayn</th>
                <th>Cari / Müşteri Ünvanı</th>
                <th style={{ width: "110px" }} className="text-end">
                  Tutar (TL)
                </th>
                <th style={{ width: "170px" }} className="text-center">
                  Hedef Durumu
                </th>
              </tr>
            </thead>
            <tbody>
              {fislerList.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-4 text-muted">
                    {loadingPreview
                      ? "Fişler listeleniyor..."
                      : "Seçilen tarih aralığında ve kriterlerde fiş bulunamadı. Lütfen 'Fişleri Listele' butonuna basınız."}
                  </td>
                </tr>
              ) : (
                fislerList.slice(0, visibleRowLimit).map((fis) => {
                  const isSelected = selectedIds.has(fis.fisId);
                  const isAktarilmis = Boolean(fis.dahaOnceAktarildi);
                  const tutarVal = Number(fis.tutar) || Number((fis as any).toplamTutar) || 0;
                  return (
                    <tr
                      key={fis.fisId}
                      className={isSelected ? "table-active" : ""}
                      style={{
                        backgroundColor: isSelected ? "#e0f2fe" : "transparent",
                        cursor: "pointer",
                        userSelect: "none",
                      }}
                      onClick={() => handleToggleSelect(fis.fisId)}
                    >
                      <td className="text-center" onClick={(e) => e.stopPropagation()}>
                        <Form.Check
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelect(fis.fisId)}
                        />
                      </td>
                      <td className="font-monospace text-secondary">{fis.fisId}</td>
                      <td className="font-monospace fw-semibold">
                        {[fis.seriNo, fis.belgeNo].filter(Boolean).join("-") || `ID:#${fis.fisId}`}
                      </td>
                      <td className="font-monospace">{fis.tarih}</td>
                      <td>
                        <Badge bg={fis.tip === 1 ? "danger" : "success"} className="fw-normal">
                          {fis.tip === 1 ? "Satış" : "Alış"}
                        </Badge>
                      </td>
                      <td className="font-monospace text-secondary">
                        {fis.dizaynKodu !== undefined ? `#${fis.dizaynKodu}` : "-"}
                      </td>
                      <td className="text-truncate" style={{ maxWidth: "250px" }} title={fis.unvan}>
                        {fis.unvan || <span className="text-muted fst-italic">İsim Beyan Edilmemiş</span>}
                      </td>
                      <td className="text-end font-monospace fw-semibold">
                        {tutarVal.toLocaleString("tr-TR", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                      <td className="text-center">
                        {isAktarilmis ? (
                          <Badge bg="secondary" className="px-2 py-1 fw-semibold d-inline-flex align-items-center gap-1 shadow-xs">
                            <IconCheck size={13} />
                            Zaten Aktarılmış (Güncellenir)
                          </Badge>
                        ) : fis.hedefDurumu === "GUNCELLEME" ? (
                          <Badge bg="warning" text="dark" className="fw-normal">
                            Mevcut Kayıt Güncellenecek
                          </Badge>
                        ) : (
                          <Badge bg="success" className="fw-normal">
                            Yeni Kayıt Eklenecek
                          </Badge>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
              {fislerList.length > visibleRowLimit && (
                <tr>
                  <td colSpan={9} className="text-center py-2 bg-light">
                    <div className="d-flex align-items-center justify-content-center gap-2">
                      <span className="small text-muted">
                        Gösterilen: <strong>{visibleRowLimit}</strong> / <strong>{fislerList.length}</strong> fiş (Seçim tüm fişleri kapsar)
                      </span>
                      <Button
                        size="sm"
                        variant="outline-primary"
                        className="py-0 px-2"
                        style={{ fontSize: "11.5px" }}
                        onClick={() => setVisibleRowLimit((prev) => prev + 300)}
                      >
                        +300 Daha Göster
                      </Button>
                      <Button
                        size="sm"
                        variant="outline-secondary"
                        className="py-0 px-2"
                        style={{ fontSize: "11.5px" }}
                        onClick={() => setVisibleRowLimit(fislerList.length)}
                      >
                        Tümünü Göster
                      </Button>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </Table>
        </div>
      </Modal.Body>

      <Modal.Footer className="bg-light py-2 px-3 border-top d-flex justify-content-between align-items-center">
        {(() => {
          const target = (hedefVeritabani || previewResult?.hedefVeritabani || "").trim();
          const isSelf = Boolean(target) && Boolean(activeDb) && target.toLowerCase() === activeDb.toLowerCase();
          return (
            <>
              <div className="small text-secondary d-flex flex-wrap align-items-center gap-3">
                {selectedIds.size > 0 && (
                  <span>
                    <strong>{selectedIds.size}</strong> adet fiş seçildi.
                  </span>
                )}
                <span className={`d-inline-flex align-items-center gap-1 font-monospace fw-bold ${isSelf || !target ? "text-danger" : "text-primary"}`}>
                  <IconDatabase size={15} />
                  Aktarılan DB: <strong>{target || "Seçilmedi"}</strong>
                  {isSelf && <span className="ms-1 small text-danger">(Aktif Alan - Pasif)</span>}
                </span>
              </div>
              <div className="d-flex align-items-center gap-2">
                <Button variant="secondary" size="sm" onClick={onClose} disabled={loadingAktar || checkingParalar}>
                  Kapat
                </Button>
                <Button
                  variant="outline-primary"
                  size="sm"
                  className="d-inline-flex align-items-center gap-1.5 fw-semibold px-2.5"
                  onClick={handleOpenManualParaAktar}
                  disabled={loadingAktar || checkingParalar || !target || isSelf}
                  title="Hedef veritabanında eksik olan tüm para birimlerini aynı ID ve kodlarla kopyala"
                >
                  {checkingParalar ? (
                    <>
                      <Spinner animation="border" size="sm" />
                      <span>Kontrol Ediliyor...</span>
                    </>
                  ) : (
                    <>
                      <IconDatabase size={16} />
                      <span>Paraları Aktar</span>
                    </>
                  )}
                </Button>
                <Button
                  variant="success"
                  size="sm"
                  className="d-inline-flex align-items-center gap-1.5 fw-semibold shadow-sm px-3"
                  onClick={handleCalistirAktarma}
                  disabled={loadingAktar || selectedIds.size === 0 || !target || isSelf}
                  title={isSelf ? "Aktif alana aktarım yapılamaz" : !target ? "Hedef alan seçiniz" : "Aktarımı Başlat"}
                >
                  {loadingAktar ? (
                    <>
                      <Spinner animation="border" size="sm" />
                      <span>
                        {aktarProgress
                          ? `Aktarılıyor... (${aktarProgress.done} / ${aktarProgress.total})`
                          : "Aktarılıyor..."}
                      </span>
                    </>
                  ) : (
                    <>
                      <IconArrowsExchange size={17} />
                      <span>Seçili Fişleri Aktar ({selectedIds.size})</span>
                    </>
                  )}
                </Button>
              </div>
            </>
          );
        })()}
      </Modal.Footer>
    </Modal>

    {/* Aktarım Onay Popup Modalı */}
    <Modal
      show={confirmModalState.show}
      onHide={() => setConfirmModalState((prev) => ({ ...prev, show: false }))}
      centered
      backdrop="static"
      style={{ zIndex: 1080 }}
    >
      <Modal.Header closeButton className="bg-light py-2 px-3 border-bottom">
        <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2 text-primary">
          <IconArrowsExchange size={18} />
          <span>Fiş Aktarma Onayı</span>
        </Modal.Title>
      </Modal.Header>
      <Modal.Body className="py-3 px-3">
        <div className="d-flex align-items-start gap-2.5">
          <div className="text-primary mt-0.5 flex-shrink-0">
            <IconDatabase size={22} />
          </div>
          <div className="small text-dark" style={{ lineHeight: 1.5 }}>
            <strong>{confirmModalState.count} adet fiş</strong> hedef veritabanına (
            <strong className="font-monospace text-primary">{confirmModalState.targetDb}</strong>)
            kopyalanacak/aktarılacaktır.
            <div className="mt-1 text-secondary">Devam etmek istiyor musunuz?</div>
          </div>
        </div>
      </Modal.Body>
      <Modal.Footer className="bg-light py-2 px-3 border-top">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setConfirmModalState((prev) => ({ ...prev, show: false }))}
        >
          Vazgeç
        </Button>
        <Button
          variant="success"
          size="sm"
          className="d-inline-flex align-items-center gap-1.5 fw-semibold px-3"
          onClick={() => executeAktarma(false)}
          autoFocus
        >
          <IconArrowsExchange size={16} />
          <span>Evet, Aktar</span>
        </Button>
      </Modal.Footer>
    </Modal>

    {/* Eksik Para Birimleri — Paraları Aktar Popup Modalı */}
    <Modal
      show={missingParaModal.show}
      onHide={() => !loadingParaAktar && setMissingParaModal((prev) => ({ ...prev, show: false }))}
      centered
      backdrop="static"
      keyboard={!loadingParaAktar}
      style={{ zIndex: 1090 }}
    >
      <Modal.Header closeButton={!loadingParaAktar} className="bg-warning bg-opacity-10 py-2 px-3 border-bottom">
        <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2 text-warning-emphasis">
          <IconAlertTriangle size={19} className="text-warning" />
          <span>Hedef Veritabanında Eksik Para Birimleri</span>
        </Modal.Title>
      </Modal.Header>
      <Modal.Body className="py-3 px-3">
        <div className="small text-dark mb-2" style={{ lineHeight: 1.5 }}>
          Hedef veritabanında (
          <strong className="font-monospace text-primary">{missingParaModal.targetDb}</strong>)
          tanımlı olmayan tüm para birimleri (<strong>{missingParaModal.tumEksikParalar.length} adet</strong>):
        </div>
        <div className="d-flex flex-wrap gap-1.5 p-2 mb-3 rounded bg-light border" style={{ maxHeight: "170px", overflowY: "auto" }}>
          {missingParaModal.tumEksikParalar.map((p) => (
            <Badge key={`${p.paraId}-${p.kod}`} bg="danger" className="font-monospace px-2 py-1 fw-semibold">
              {p.kod}
              {p.ad ? ` - ${p.ad}` : ""} (ID: {p.paraId})
            </Badge>
          ))}
        </div>
        <div className="small text-secondary" style={{ lineHeight: 1.5 }}>
          <strong>Paraları Aktar</strong> butonuna basarsanız mevcut veritabanındaki olmayan tüm para birimleri
          ({missingParaModal.tumEksikParalar.length} adet) aynı{" "}
          <strong>ID ve kodlar</strong> ile{" "}
          <strong className="font-monospace text-dark">{missingParaModal.targetDb}</strong> veritabanına
          kopyalanacaktır
          {missingParaModal.continueReceiptTransfer ? (
            <> ve ardından <strong>fiş aktarımı otomatik olarak başlayacaktır</strong>.</>
          ) : (
            "."
          )}
        </div>
      </Modal.Body>
      <Modal.Footer className="bg-light py-2 px-3 border-top">
        <Button
          variant="secondary"
          size="sm"
          disabled={loadingParaAktar}
          onClick={() => setMissingParaModal((prev) => ({ ...prev, show: false }))}
        >
          Vazgeç
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={loadingParaAktar}
          className="d-inline-flex align-items-center gap-1.5 fw-semibold px-3"
          onClick={handleParalariAktarVeDevamEt}
          autoFocus
        >
          {loadingParaAktar ? (
            <>
              <Spinner animation="border" size="sm" />
              <span>Paralar Aktarılıyor...</span>
            </>
          ) : (
            <>
              <IconDatabase size={16} />
              <span>
                {missingParaModal.continueReceiptTransfer
                  ? "Tüm Paraları Aktar ve Fişleri Aktar"
                  : "Tüm Paraları Aktar"}
              </span>
            </>
          )}
        </Button>
      </Modal.Footer>
    </Modal>
    </>
  );
};

export default FisAktarmaModal;
