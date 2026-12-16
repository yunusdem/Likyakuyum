import React, { useEffect, useState, useMemo } from "react";
import {
  Card,
  Table,
  Button,
  Form,
  Badge,
  Spinner,
  Alert,
  Row,
  Col,
  Modal,
  Collapse,
} from "react-bootstrap";
import {
  IconSearch,
  IconEdit,
  IconTrash,
  IconPrinter,
  IconCash,
  IconArrowsSort,
  IconRefresh,
  IconCoins,
  IconChevronDown,
  IconChevronUp,
  IconFileText,
  IconReceipt2,
  IconAlertCircle,
} from "@tabler/icons-react";
import { useNavigate } from "react-router-dom";
import ERPToolbar from "../../components/common/ERPToolbar";
import { CariHareketService, CariHareketItem } from "../../services/cariHareketService";
import { CariService, CariKartItem } from "../../services/cariService";
import { apiClient } from "../../services/apiClient";
import { printReportTable } from "../../utils/printReport";
import { useUrunOzellikleri } from "../../hooks/useUrunOzellikleri";
import { useKullaniciYetkisi } from "../../hooks/useKullaniciYetkisi";
import { useSayfaErisimi } from "../../hooks/useSayfaErisimi";
import { useAuth } from "../../context/AuthContext";
import { sayfaKapaliMi } from "../../config/modulKatalogu";
import { gosterimBaslangici, gosterimIcinde } from "../../../Backend/src/services/yetki/kullaniciYetkiKural";

export const CariHareketListPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const kYetki = useKullaniciYetkisi();
  const gosterimSinirTarihi = useMemo(() => gosterimBaslangici(kYetki), [kYetki]);
  const hasOnlyOwn = !user?.isSysAdmin && (user?.hasOnlyOwnRecordsPerm || kYetki.kendiKayitlari);

  const [hareketList, setHareketList] = useState<CariHareketItem[]>([]);
  const [cariList, setCariList] = useState<CariKartItem[]>([]);
  const [vezneList, setVezneList] = useState<any[]>([]);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Filters - default to empty or displayDays restriction
  const today = new Date().toISOString().split("T")[0];
  const [selectedCariId, setSelectedCariId] = useState<string>("all");

  // Seçilen carinin kendi işlem gösterme gün sınırı
  const selectedCariObj = useMemo(() => {
    if (selectedCariId === "all") return null;
    return cariList.find((c) => c.id === Number(selectedCariId)) || null;
  }, [selectedCariId, cariList]);

  const cariSinirTarihi = useMemo(() => {
    const gun = selectedCariObj?.islemGostermeGunSayisi;
    if (gun && gun > 0) {
      return gosterimBaslangici({ yonetici: false, gosterimGunu: gun } as any);
    }
    return null;
  }, [selectedCariObj]);

  const efektifSinirTarihi = useMemo(() => {
    if (gosterimSinirTarihi && cariSinirTarihi) {
      return gosterimSinirTarihi > cariSinirTarihi ? gosterimSinirTarihi : cariSinirTarihi;
    }
    return gosterimSinirTarihi || cariSinirTarihi || null;
  }, [gosterimSinirTarihi, cariSinirTarihi]);

  const [startDate, setStartDate] = useState<string>(efektifSinirTarihi || "");
  const [endDate, setEndDate] = useState<string>("");
  const [selectedVezneId, setSelectedVezneId] = useState<string>("all");
  const [selectedTip, setSelectedTip] = useState<string>("all"); // all, 0: Borç, 1: Alacak
  const [selectedHareketTipi, setSelectedHareketTipi] = useState<string>("all");
  // Lisansta olmayan fiş türlerinin süzgeç seçenekleri gösterilmez
  const ozellik = useUrunOzellikleri();
  // Restoran (adisyon) satışı Ticari satış fişi olarak yazılır; düğme Restoran modülü açıksa (yalnız Restoran lisansında da)
  const restoranAcik = !sayfaKapaliMi(user?.merkez?.moduller, "adisyon/masalar");
  const sayfaAcik = useSayfaErisimi();
  const [searchTerm, setSearchTerm] = useState<string>("");

  useEffect(() => {
    if (efektifSinirTarihi && (!startDate || startDate < efektifSinirTarihi)) {
      setStartDate(efektifSinirTarihi);
    }
  }, [efektifSinirTarihi]);

  // Expandable row IDs
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  // Aynı numara farklı kaynaklarda (cari hareket / fiş) ve aynı fiş iki caride (bilgi + veresiye) olabilir
  const satirAnahtari = (h: CariHareketItem) => `${h.hareketTipi}-${h.id}-${h.cariKartId}`;

  // Delete modal state
  const [itemToDelete, setItemToDelete] = useState<CariHareketItem | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  const loadData = async () => {
    try {
      setIsLoading(true);
      setError(null);

      const effectiveStartDate = (efektifSinirTarihi && (!startDate || startDate < efektifSinirTarihi))
        ? efektifSinirTarihi
        : (startDate || undefined);

      const [items, cariler, vezneler] = await Promise.all([
        CariHareketService.list({
          startDate: effectiveStartDate,
          endDate: endDate || undefined,
          cariKartId: selectedCariId !== "all" ? Number(selectedCariId) : undefined,
          vezneId: selectedVezneId !== "all" ? Number(selectedVezneId) : undefined,
          tip: selectedTip !== "all" ? Number(selectedTip) : undefined,
          hareketTipi: selectedHareketTipi !== "all" ? Number(selectedHareketTipi) : undefined,
          search: searchTerm || undefined,
        }),
        CariService.getCariKartlar().catch(() => []),
        apiClient.get<any[]>("/vezne").catch(() => ({ data: [] })),
      ]);

      const userId = Number(user?.id) || 1;
      const userVezneId = user?.vezneId ? Number(user.vezneId) : 0;
      const hasOnlyOwn = !user?.isSysAdmin && (user?.hasOnlyOwnRecordsPerm || kYetki.kendiKayitlari);
      const filteredItems = (items || []).filter((h) => {
        if (efektifSinirTarihi && h.tarih && h.tarih.slice(0, 10) < efektifSinirTarihi) return false;
        if (!hasOnlyOwn) return true;
        const eId = Number(h.ekleyenId || 0);
        const gId = Number(h.guncelleyenId || 0);
        const vId = Number(h.vezneId || 0);
        return eId === userId || gId === userId || (userVezneId > 0 && vId === userVezneId);
      });

      setHareketList(filteredItems);
      setCariList(cariler || []);
      setVezneList(vezneler.data || []);
    } catch (err: any) {
      setError(err.message || "Cari hareketler yüklenirken bir hata oluştu.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [efektifSinirTarihi]);

  const handleApplyFilter = () => {
    loadData();
  };

  const handleResetFilter = () => {
    setStartDate(efektifSinirTarihi || "");
    setEndDate("");
    setSelectedCariId("all");
    setSelectedVezneId("all");
    setSelectedTip("all");
    setSelectedHareketTipi("all");
    setSearchTerm("");
    CariHareketService.list(
      efektifSinirTarihi ? { startDate: efektifSinirTarihi } : undefined
    ).then((items) => setHareketList(items || []));
  };

  const toggleRowExpand = (id: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleDeleteClick = (item: CariHareketItem, e: React.MouseEvent) => {
    e.stopPropagation();
    const hasOnlyOwn = !user?.isSysAdmin && (user?.hasOnlyOwnRecordsPerm || kYetki.kendiKayitlari);
    if (hasOnlyOwn) {
      setError("Yetkiniz doğrultusunda cari hareket kaydı silme yetkiniz bulunmamaktadır.");
      return;
    }
    if (!gosterimIcinde(kYetki, item.tarih)) {
      setError(`Bu kayıt işlem gösterme sınırınızın (son ${kYetki.gosterimGunu} gün) dışında; silinemez.`);
      return;
    }
    // Sarraf / döviz / perakende / ticari / restoran fişinden veya banka hareketinden gelen satırın numarası ilgili belgenin numarasıdır
    if (item.hareketTipi >= 10 && item.hareketTipi <= 15) {
      const belge = ({ 10: "sarraf fişinden", 11: "döviz fişinden", 12: "perakende fişinden", 13: "ticari satış fişinden", 14: "restoran fişinden", 15: "banka hesap hareketinden" } as Record<number, string>)[item.hareketTipi];
      setError(`Bu satır ${belge} geliyor; silmek/iptal etmek için ilgili ekranda açıp oradan işlem yapın.`);
      return;
    }
    setItemToDelete(item);
  };

  const handleConfirmDelete = async () => {
    if (!itemToDelete) return;
    try {
      setIsDeleting(true);
      await CariHareketService.delete(itemToDelete.id);
      setHareketList((prev) => prev.filter((h) => h.id !== itemToDelete.id));
      setItemToDelete(null);
    } catch (err: any) {
      setError(err.message || "Kayıt silinirken hata oluştu.");
    } finally {
      setIsDeleting(false);
    }
  };

  const duzeltmeYolu = (item: CariHareketItem): string => {
    if (item.hareketTipi === 10) return `/vezne/sarraf-fisi-duzeltme?id=${item.id}`;
    if (item.hareketTipi === 11) return `/vezne/doviz-fisi-duzeltme?id=${item.id}`;
    if (item.hareketTipi === 12) return `/vezne/perakende-fisi-duzeltme?id=${item.id}`;
    // Ticari / Restoran fişi Ticari Satış Fişi Düzeltme'de açılır; iade fişi Satış İadesi ekranında (Ticari Satış Listesi ile aynı)
    if (item.hareketTipi === 13 || item.hareketTipi === 14) return item.tip === 1 ? `/ticari/iade-fisi?iade=${item.id}` : `/ticari/satis-fisi-duzeltme?id=${item.id}`;
    if (item.hareketTipi === 15) return `/banka/hareketler`;
    return `/cari/hareket-duzeltme?id=${item.id}`;
  };
  // Düzeltme ekranı lisansta / kullanıcı yetkisinde kapalıysa satır yalnız listelenir, açılmaz (örn. yalnız Restoran lisansında
  // Satış Fişi Düzeltme yoktur; kapanan adisyon Restoran › Raporlar › Kapanan adisyonlar'dan yeniden açılır)
  const duzeltmeAcik = (item: CariHareketItem) => sayfaAcik(duzeltmeYolu(item).split("?")[0]);
  const duzeltmeKapaliNedeni = (item: CariHareketItem) =>
    item.hareketTipi === 14 && item.tip !== 1 && restoranAcik
      ? "Bu lisansta Satış Fişi Düzeltme ekranı yok. Restoran fişi Restoran › Raporlar › Kapanan adisyonlar'dan yeniden açılarak düzeltilir."
      : "Bu fişin düzeltme ekranı lisansınızda / yetkinizde açık değil.";

  const handleEditClick = (item: CariHareketItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!duzeltmeAcik(item)) return;
    navigate(duzeltmeYolu(item));
  };

  const handlePrintItem = (item: CariHareketItem, e: React.MouseEvent) => {
    e.stopPropagation();
    printReportTable({
      title: "Cari Hareket Makbuzu",
      subtitle: `${item.cariKod} - ${item.cariAd} | Fiş No: #${item.id} | Tarih: ${item.tarih ? new Date(item.tarih).toLocaleDateString("tr-TR") : "-"
        } | ${item.bilgi ? "BİLGİ" : item.tip === 0 ? "BORÇ" : "ALACAK"}`,
      data: item.satirlar.map((l, i) => ({
        satir: i + 1,
        paraKodu: l.paraKodu,
        meblag: new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2 }).format(l.meblag),
        islemTipi: item.tipLabel,
        aciklama: item.aciklama || "-",
      })),
      columns: [
        { header: "#", key: "satir", width: "10%" },
        { header: "Para / SMB", key: "paraKodu", width: "25%" },
        { header: "Miktar / Meblağ", key: "meblag", width: "30%" },
        { header: "İşlem", key: "islemTipi", width: "15%" },
        { header: "Açıklama", key: "aciklama", width: "20%" },
      ],
    });
  };

  const handlePrintList = () => {
    printReportTable({
      title: "Cari Hareket Listesi",
      subtitle: `Toplam ${hareketList.length} adet işlem listelenmektedir.`,
      data: hareketList.map((h, i) => ({
        sira: i + 1,
        fisNo: `#${h.id}`,
        tarih: h.tarih ? new Date(h.tarih).toLocaleDateString("tr-TR") : "-",
        cari: `${h.cariKod} - ${h.cariAd}`,
        vezne: h.vezneKod || "-",
        tip: h.tipLabel,
        hareketTipi: h.hareketTipiLabel,
        satirlar: h.satirlarOzet || "-",
      })),
      columns: [
        { header: "#", key: "sira", width: "5%" },
        { header: "Fiş No", key: "fisNo", width: "10%" },
        { header: "Tarih", key: "tarih", width: "12%" },
        { header: "Cari", key: "cari", width: "25%" },
        { header: "Vezne", key: "vezne", width: "8%" },
        { header: "İşlem", key: "tip", width: "10%" },
        { header: "Hareket Tipi", key: "hareketTipi", width: "12%" },
        { header: "Satırlar Özeti", key: "satirlar", width: "18%" },
      ],
    });
  };

  // Kaynak düğmesi (Ticari / Restoran Fişleri): o hareket tipini, işlem gösterme sınırından önceye gitmeden listeler
  const kaynakSuz = (hareketTipi: string) => {
    const effectiveStart = (gosterimSinirTarihi && (!startDate || startDate < gosterimSinirTarihi)) ? gosterimSinirTarihi : (startDate || undefined);
    setSelectedHareketTipi(hareketTipi);
    CariHareketService.list({
      startDate: effectiveStart,
      endDate: endDate || undefined,
      cariKartId: selectedCariId !== "all" ? Number(selectedCariId) : undefined,
      vezneId: selectedVezneId !== "all" ? Number(selectedVezneId) : undefined,
      tip: selectedTip !== "all" ? Number(selectedTip) : undefined,
      hareketTipi: Number(hareketTipi),
      search: searchTerm || undefined,
    }).then((items) => setHareketList(items || []));
  };

  // KPIs
  const kpis = useMemo(() => {
    let borcCount = 0;
    let alacakCount = 0;
    for (const h of hareketList) {
      if (h.bilgi) continue; // nakit / POS ödenmiş fiş: yalnız bilgi
      if (h.tip === 0) borcCount++;
      else if (h.tip === 1) alacakCount++;
    }
    return {
      total: hareketList.length,
      borcCount,
      alacakCount,
    };
  }, [hareketList]);

  return (
    <div className="cari-hareket-list-container w-100 pb-3" style={{ overflowX: "hidden" }}>
      {/* ERP Toolbar */}
      <ERPToolbar
        pageTitle="G- Cari Hareket Listesi"
        onNew={() => navigate("/cari/hareket-kayit")}
        onPrint={handlePrintList}
        onRefresh={loadData}
      />

      {/* KPI Cards */}
      <Row className="g-3 mb-3">
        <Col xs={12} sm={4} md={4}>
          <Card className="border shadow-2xs bg-white">
            <Card.Body className="p-3 d-flex align-items-center justify-content-between">
              <div>
                <div className="small text-muted fw-semibold">Toplam İşlem</div>
                <h4 className="mb-0 fw-bold font-monospace text-dark mt-1">{kpis.total}</h4>
              </div>
              <div className="p-2.5 bg-light rounded-circle text-primary">
                <IconReceipt2 size={24} />
              </div>
            </Card.Body>
          </Card>
        </Col>

        <Col xs={12} sm={4} md={4}>
          <Card className="border shadow-2xs bg-white">
            <Card.Body className="p-3 d-flex align-items-center justify-content-between">
              <div>
                <div className="small text-muted fw-semibold">Borç İşlemleri</div>
                <h4 className="mb-0 fw-bold font-monospace text-danger mt-1">{kpis.borcCount}</h4>
              </div>
              <div className="p-2.5 bg-danger-subtle rounded-circle text-danger">
                <IconCash size={24} />
              </div>
            </Card.Body>
          </Card>
        </Col>

        <Col xs={12} sm={4} md={4}>
          <Card className="border shadow-2xs bg-white">
            <Card.Body className="p-3 d-flex align-items-center justify-content-between">
              <div>
                <div className="small text-muted fw-semibold">Alacak İşlemleri</div>
                <h4 className="mb-0 fw-bold font-monospace text-success mt-1">{kpis.alacakCount}</h4>
              </div>
              <div className="p-2.5 bg-success-subtle rounded-circle text-success">
                <IconCoins size={24} />
              </div>
            </Card.Body>
          </Card>
        </Col>
      </Row>

      {/* Filter Card */}
      <Card className="border shadow-sm mb-3 bg-white">
        <Card.Body className="p-3">
          <Row className="g-2.5 align-items-end">
            <Col xs={12} sm={6} md={2}>
              <Form.Label className="small fw-semibold text-secondary mb-1">Başlangıç Tarihi</Form.Label>
              <Form.Control
                type="date"
                size="sm"
                value={startDate}
                min={efektifSinirTarihi || undefined}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </Col>

            <Col xs={12} sm={6} md={2}>
              <Form.Label className="small fw-semibold text-secondary mb-1">Bitiş Tarihi</Form.Label>
              <Form.Control
                type="date"
                size="sm"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </Col>

            <Col xs={12} sm={6} md={2}>
              <Form.Label className="small fw-semibold text-secondary mb-1">Cari Kart</Form.Label>
              <Form.Select
                size="sm"
                value={selectedCariId}
                onChange={(e) => setSelectedCariId(e.target.value)}
              >
                <option value="all">Tüm Cariler</option>
                {cariList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.kod} - {c.ad}
                  </option>
                ))}
              </Form.Select>
            </Col>

            <Col xs={12} sm={6} md={2}>
              <Form.Label className="small fw-semibold text-secondary mb-1">İşlem Tipi</Form.Label>
              <Form.Select
                size="sm"
                value={selectedTip}
                onChange={(e) => setSelectedTip(e.target.value)}
              >
                <option value="all">Tümü (Borç / Alacak)</option>
                <option value="0">Borç</option>
                <option value="1">Alacak</option>
              </Form.Select>
            </Col>

            <Col xs={12} sm={6} md={2}>
              <Form.Label className="small fw-semibold text-secondary mb-1">Hareket Tipi</Form.Label>
              <Form.Select
                size="sm"
                value={selectedHareketTipi}
                onChange={(e) => setSelectedHareketTipi(e.target.value)}
              >
                <option value="all">Tüm Tipler</option>
                <option value="0">0 - Nakit</option>
                <option value="1">1 - Banka / Havale</option>
                <option value="2">2 - POS</option>
                <option value="3">3 - Dekont</option>
                <option value="4">4 - Virman</option>
                <option value="5">5 - Devir</option>
                {ozellik.sarraf && <option value="10">10 - Sarraf Fişi</option>}
                {ozellik.doviz && <option value="11">11 - Döviz Fişi</option>}
                {ozellik.perakende && <option value="12">12 - Perakende Faturası</option>}
                {ozellik.ticari && <option value="13">13 - Ticari Satış Fişi</option>}
                {restoranAcik && <option value="14">14 - Restoran Fişi</option>}
                <option value="15">15 - Banka Hareketi</option>
              </Form.Select>
            </Col>

            <Col xs={12} sm={6} md={2} className="d-flex gap-2">
              <Button
                variant="primary"
                size="sm"
                className="w-100 py-1.5 fw-semibold d-flex align-items-center justify-content-center gap-1"
                onClick={handleApplyFilter}
              >
                <IconArrowsSort size={15} />
                Sırala
              </Button>
              <Button
                variant="outline-secondary"
                size="sm"
                className="py-1.5"
                onClick={handleResetFilter}
                title="Filtreleri Temizle"
              >
                <IconRefresh size={15} />
              </Button>
            </Col>
          </Row>
        </Card.Body>
      </Card>

      {/* Sayfa Ortası Popup Bildirimler (ERP Toast) */}
      {error && (
        <div className="erp-toast-container">
          <Alert variant="danger" dismissible onClose={() => setError(null)} className="erp-toast-item d-flex align-items-center mb-0 shadow py-2 px-3 border-0">
            <IconAlertCircle size={18} className="text-danger flex-shrink-0 me-2" />
            <span style={{ fontSize: "13px" }}>{error}</span>
          </Alert>
        </div>
      )}

      {/* Main Table Card */}
      <Card className="border shadow-sm bg-white">
        <Card.Header className="bg-light py-2 px-3 border-bottom d-flex align-items-center justify-content-between flex-wrap gap-2">
          <div className="d-flex align-items-center gap-2 flex-wrap">
            <span className="fw-bold text-dark fs-6 d-flex align-items-center gap-1.5 me-2">
              <IconCash size={18} className="text-primary" />
              Cari Hareket Kayıtları ({hareketList.length})
            </span>

            {/* Quick Source Filter Buttons */}
            <div className="btn-group btn-group-sm">
              <Button
                variant={selectedHareketTipi === "all" ? "primary" : "outline-secondary"}
                size="sm"
                className="py-0.5 px-2 small"
                onClick={() => {
                  setSelectedHareketTipi("all");
                  CariHareketService.list({
                    startDate: startDate || undefined,
                    endDate: endDate || undefined,
                    cariKartId: selectedCariId !== "all" ? Number(selectedCariId) : undefined,
                    vezneId: selectedVezneId !== "all" ? Number(selectedVezneId) : undefined,
                    tip: selectedTip !== "all" ? Number(selectedTip) : undefined,
                    search: searchTerm || undefined,
                  }).then((items) => setHareketList(items || []));
                }}
              >
                Tümü
              </Button>
              <Button
                variant={["0", "1", "2", "3", "4", "5"].includes(selectedHareketTipi) ? "secondary" : "outline-secondary"}
                size="sm"
                className="py-0.5 px-2 small"
                onClick={() => {
                  setSelectedHareketTipi("0");
                  CariHareketService.list({
                    startDate: startDate || undefined,
                    endDate: endDate || undefined,
                    cariKartId: selectedCariId !== "all" ? Number(selectedCariId) : undefined,
                    vezneId: selectedVezneId !== "all" ? Number(selectedVezneId) : undefined,
                    tip: selectedTip !== "all" ? Number(selectedTip) : undefined,
                    hareketTipi: 0,
                    search: searchTerm || undefined,
                  }).then((items) => setHareketList(items || []));
                }}
              >
                Cari Hareket Kaydı
              </Button>
              {ozellik.sarraf && <Button
                variant={selectedHareketTipi === "10" ? "warning" : "outline-warning"}
                size="sm"
                className="py-0.5 px-2 small text-dark"
                onClick={() => {
                  const effectiveStart = (gosterimSinirTarihi && (!startDate || startDate < gosterimSinirTarihi)) ? gosterimSinirTarihi : (startDate || undefined);
                  setSelectedHareketTipi("10");
                  CariHareketService.list({
                    startDate: effectiveStart,
                    endDate: endDate || undefined,
                    cariKartId: selectedCariId !== "all" ? Number(selectedCariId) : undefined,
                    vezneId: selectedVezneId !== "all" ? Number(selectedVezneId) : undefined,
                    tip: selectedTip !== "all" ? Number(selectedTip) : undefined,
                    hareketTipi: 10,
                    search: searchTerm || undefined,
                  }).then((items) => setHareketList(items || []));
                }}
              >
                Sarraf Fişleri
              </Button>}
              {ozellik.doviz && <Button
                variant={selectedHareketTipi === "11" ? "info" : "outline-info"}
                size="sm"
                className="py-0.5 px-2 small text-dark"
                onClick={() => {
                  const effectiveStart = (gosterimSinirTarihi && (!startDate || startDate < gosterimSinirTarihi)) ? gosterimSinirTarihi : (startDate || undefined);
                  setSelectedHareketTipi("11");
                  CariHareketService.list({
                    startDate: effectiveStart,
                    endDate: endDate || undefined,
                    cariKartId: selectedCariId !== "all" ? Number(selectedCariId) : undefined,
                    vezneId: selectedVezneId !== "all" ? Number(selectedVezneId) : undefined,
                    tip: selectedTip !== "all" ? Number(selectedTip) : undefined,
                    hareketTipi: 11,
                    search: searchTerm || undefined,
                  }).then((items) => setHareketList(items || []));
                }}
              >
                Döviz Fişleri
              </Button>}
              {ozellik.perakende && <Button
                variant={selectedHareketTipi === "12" ? "primary" : "outline-primary"}
                size="sm"
                className="py-0.5 px-2 small"
                onClick={() => {
                  const effectiveStart = (gosterimSinirTarihi && (!startDate || startDate < gosterimSinirTarihi)) ? gosterimSinirTarihi : (startDate || undefined);
                  setSelectedHareketTipi("12");
                  CariHareketService.list({
                    startDate: effectiveStart,
                    endDate: endDate || undefined,
                    cariKartId: selectedCariId !== "all" ? Number(selectedCariId) : undefined,
                    vezneId: selectedVezneId !== "all" ? Number(selectedVezneId) : undefined,
                    tip: selectedTip !== "all" ? Number(selectedTip) : undefined,
                    hareketTipi: 12,
                    search: searchTerm || undefined,
                  }).then((items) => setHareketList(items || []));
                }}
              >
                Perakende Fişleri
              </Button>}
              {ozellik.ticari && <Button
                variant={selectedHareketTipi === "13" ? "success" : "outline-success"}
                size="sm"
                className="py-0.5 px-2 small"
                onClick={() => kaynakSuz("13")}
              >
                Ticari Fişleri
              </Button>}
              {restoranAcik && <Button
                variant={selectedHareketTipi === "14" ? "danger" : "outline-danger"}
                size="sm"
                className="py-0.5 px-2 small"
                onClick={() => kaynakSuz("14")}
              >
                Restoran Fişleri
              </Button>}
            </div>
          </div>

          <div className="d-flex align-items-center gap-2">
            <Button
              size="sm"
              variant="outline-secondary"
              className="py-1 px-2.5 fs-7 d-flex align-items-center gap-1"
              onClick={handlePrintList}
            >
              <IconPrinter size={15} />
              Yazdır
            </Button>
          </div>
        </Card.Header>

        <Card.Body className="p-0">
          {isLoading ? (
            <div className="p-5 text-center text-muted">
              <Spinner animation="border" size="sm" className="me-2 text-primary" />
              Hareketler yükleniyor...
            </div>
          ) : hareketList.length === 0 ? (
            <div className="p-5 text-center text-muted">
              <IconCoins size={36} className="text-secondary opacity-40 mb-2" />
              <p className="fw-semibold text-dark mb-1">Kayıt Bulunamadı</p>
              <p className="small text-muted mb-0">Belirtilen kriterlere uygun cari hareket kaydı bulunamadı.</p>
            </div>
          ) : (
            <div className="table-responsive">
              <Table hover size="sm" className="mb-0 align-middle">
                <thead className="table-light">
                  <tr>
                    <th style={{ width: "35px" }} className="text-center py-2"></th>
                    <th style={{ width: "80px" }} className="py-2">Fiş No</th>
                    <th style={{ width: "100px" }} className="py-2">Tarih</th>
                    <th className="py-2">Cari Kart</th>
                    <th style={{ width: "80px" }} className="py-2">Vezne</th>
                    <th style={{ width: "120px" }} className="py-2">Hareket Tipi</th>
                    <th style={{ width: "90px" }} className="text-center py-2">İşlem</th>
                    <th className="py-2">Açıklama</th>
                    <th className="py-2">Satırlar Özeti</th>
                    <th style={{ width: "120px" }} className="text-center py-2">İşlemler</th>
                  </tr>
                </thead>
                <tbody>
                  {hareketList.map((item) => {
                    const anahtar = satirAnahtari(item);
                    const isExpanded = expandedRows.has(anahtar);
                    const isSarraf = item.hareketTipi === 10;
                    const isDoviz = item.hareketTipi === 11;
                    const isFatura = item.hareketTipi === 12;
                    const isTicari = item.hareketTipi === 13;
                    const isRestoran = item.hareketTipi === 14;
                    const isBanka = item.hareketTipi === 15;
                    const islemRengi = item.bilgi ? "secondary" : item.tip === 0 ? "danger" : "success";

                    return (
                      <React.Fragment key={anahtar}>
                        <tr
                          onClick={() => toggleRowExpand(anahtar)}
                          style={{ cursor: "pointer" }}
                          className={isExpanded ? "table-active" : item.bilgi ? "text-muted" : ""}
                          title={item.bilgi ? "Nakit / POS ödenmiş fiş: cari bakiyesine girmez" : undefined}
                        >
                          <td className="text-center text-muted py-2">
                            {isExpanded ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />}
                          </td>
                          <td className="py-2 font-monospace fw-bold text-dark">
                            #{item.id}
                          </td>
                          <td className="py-2 small">
                            {item.tarih ? new Date(item.tarih).toLocaleDateString("tr-TR") : "-"}
                          </td>
                          <td className="py-2">
                            <div className="fw-semibold text-dark">{item.cariAd}</div>
                            <div className="small text-muted font-monospace">{item.cariKod}</div>
                          </td>
                          <td className="py-2 font-monospace small">
                            {item.vezneKod || "-"}
                          </td>
                          <td className="py-2 small">
                            <Badge
                              bg={
                                isSarraf
                                  ? "warning-subtle"
                                  : isDoviz
                                  ? "info-subtle"
                                  : isFatura
                                  ? "primary-subtle"
                                  : isTicari
                                  ? "success-subtle"
                                  : isRestoran
                                  ? "danger-subtle"
                                  : isBanka
                                  ? "secondary-subtle"
                                  : "light"
                              }
                              className={`border px-2 py-1 ${
                                isSarraf
                                  ? "text-warning-emphasis border-warning-subtle"
                                  : isDoviz
                                  ? "text-info-emphasis border-info-subtle"
                                  : isFatura
                                  ? "text-primary-emphasis border-primary-subtle"
                                  : isTicari
                                  ? "text-success-emphasis border-success-subtle"
                                  : isRestoran
                                  ? "text-danger-emphasis border-danger-subtle"
                                  : isBanka
                                  ? "text-secondary-emphasis border-secondary-subtle"
                                  : "text-dark"
                              }`}
                            >
                              {item.hareketTipiLabel}
                            </Badge>
                          </td>
                          <td className="text-center py-2">
                            <Badge bg={islemRengi} className="px-2.5 py-1">
                              {item.tipLabel}
                            </Badge>
                          </td>
                          <td className="py-2 small text-truncate" style={{ maxWidth: "160px" }}>
                            {item.aciklama || "-"}
                          </td>
                          <td className="py-2 font-monospace small">
                            {item.satirlarOzet || "-"}
                          </td>
                          <td className="text-center py-2">
                            <div className="d-flex align-items-center justify-content-center gap-1">
                              {/* Pasif düğme fare olaylarını almaz; açıklama dıştaki span'da */}
                              <span className="d-inline-block" title={duzeltmeAcik(item) ? undefined : duzeltmeKapaliNedeni(item)}>
                                <Button
                                  size="sm"
                                  variant="outline-primary"
                                  className="py-0.5 px-1.5"
                                  disabled={!duzeltmeAcik(item)}
                                  onClick={(e) => handleEditClick(item, e)}
                                  title="Düzelt / Görüntüle"
                                  aria-label={duzeltmeAcik(item) ? "Düzelt / Görüntüle" : duzeltmeKapaliNedeni(item)}
                                >
                                  <IconEdit size={14} />
                                </Button>
                              </span>
                              <Button
                                size="sm"
                                variant="outline-secondary"
                                className="py-0.5 px-1.5"
                                onClick={(e) => handlePrintItem(item, e)}
                                title="Makbuz Yazdır"
                              >
                                <IconPrinter size={14} />
                              </Button>
                              <Button
                                size="sm"
                                variant="outline-danger"
                                className="py-0.5 px-1.5"
                                disabled={hasOnlyOwn || !gosterimIcinde(kYetki, item.tarih)}
                                onClick={(e) => handleDeleteClick(item, e)}
                                title={hasOnlyOwn ? "Yetkiniz doğrultusunda kayıt silme yetkiniz bulunmamaktadır" : !gosterimIcinde(kYetki, item.tarih) ? `İşlem gösterme sınırınızın (son ${kYetki.gosterimGunu} gün) dışındaki kayıtlar silinemez` : "Sil"}
                              >
                                <IconTrash size={14} />
                              </Button>
                            </div>
                          </td>
                        </tr>

                        {/* Collapsible Row Detail */}
                        {isExpanded && (
                          <tr>
                            <td colSpan={10} className="p-3 bg-light border-bottom">
                              <div className="border rounded bg-white p-3 shadow-2xs">
                                <div className="d-flex align-items-center justify-content-between mb-2">
                                  <span className="fw-bold small text-dark d-flex align-items-center gap-1.5">
                                    <IconCoins size={16} className="text-primary" />
                                    Fiş Satır Detayları (#{item.id})
                                  </span>
                                  <span className="small text-muted">
                                    Ekleyen: Kullanıcı #{item.ekleyenId} | Tarih:{" "}
                                    {item.eklemeZamani ? new Date(item.eklemeZamani).toLocaleString("tr-TR") : "-"}
                                  </span>
                                </div>

                                <Table size="sm" bordered hover className="mb-0 align-middle">
                                  <thead style={{ backgroundColor: "#f1f5f9" }}>
                                    <tr>
                                      <th style={{ width: "40px" }} className="text-center small py-1">#</th>
                                      <th className="small py-1">Para Birimi / SMB</th>
                                      <th className="small py-1">Açıklama</th>
                                      <th className="small py-1 text-end">Meblağ / Miktar</th>
                                      <th className="small py-1 text-center">İşlem Tipi</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {item.satirlar.map((s, sIdx) => (
                                      <tr key={sIdx}>
                                        <td className="text-center small py-1">{s.satirNo}</td>
                                        <td className="font-monospace fw-bold small py-1">{s.paraKodu}</td>
                                        <td className="small py-1 text-muted">{s.paraAdi || "-"}</td>
                                        <td className="font-monospace fw-bold text-end small py-1">
                                          {new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2 }).format(
                                            s.meblag
                                          )}
                                        </td>
                                        <td className="text-center small py-1">
                                          <Badge bg={islemRengi}>
                                            {item.tipLabel}
                                          </Badge>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </Table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </Table>
            </div>
          )}
        </Card.Body>

        <Card.Footer className="bg-light py-2 px-3 d-flex align-items-center justify-content-between small text-muted">
          <span>Toplam {hareketList.length} kayıt listelendi</span>
          <span>Likya Kuyumculuk ERP</span>
        </Card.Footer>
      </Card>

      {/* Delete Confirm Modal */}
      <Modal show={!!itemToDelete} onHide={() => setItemToDelete(null)} centered size="sm">
        <Modal.Header closeButton className="py-2.5 bg-light">
          <Modal.Title className="fs-6 fw-bold text-danger d-flex align-items-center gap-2">
            <IconTrash size={18} />
            Hareketi Sil
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3 text-center">
          <p className="mb-1">
            <strong>#{itemToDelete?.id}</strong> numaralı cari hareket kaydını silmek istediğinize emin misiniz?
          </p>
          <small className="text-muted">Bu işlem cari bakiyesini doğrudan güncelleyecektir.</small>
        </Modal.Body>
        <Modal.Footer className="py-2 bg-light d-flex justify-content-between">
          <Button variant="secondary" size="sm" onClick={() => setItemToDelete(null)}>
            İptal
          </Button>
          <Button variant="danger" size="sm" onClick={handleConfirmDelete} disabled={isDeleting}>
            {isDeleting ? "Siliniyor..." : "Evet, Sil"}
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

export default CariHareketListPage;
