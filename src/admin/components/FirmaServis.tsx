import React, { useCallback, useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Modal, Spinner } from "react-bootstrap";
import { IconCopy, IconKey } from "@tabler/icons-react";
import { adminApi, FirmaDto, ServisSifreDurumu, tarihYaz } from "../services/adminApi";

/**
 * Firma detayı › Yedek & Silme: Ayarlar › Servis şifresi (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V12, V13, V17).
 * Müşteri numarası başına tek şifre; oluştur / sıfırla geçici şifre verir, firma yöneticisi ilk girişte değiştirir.
 * Şifrenin kendisi Şifreler sayfasında "Servis şifresi" türüyle görünür.
 */
const FirmaServis: React.FC<{ firma: FirmaDto }> = ({ firma }) => {
  const [durum, setDurum] = useState<ServisSifreDurumu | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [onayAcik, setOnayAcik] = useState(false);
  const [mesgul, setMesgul] = useState(false);
  const [gecici, setGecici] = useState<string | null>(null);
  const [kopyalandi, setKopyalandi] = useState(false);

  const yukle = useCallback(async () => {
    try {
      setDurum(await adminApi.servisSifreDurumu(firma.firmaId));
      setHata(null);
    } catch (e: any) {
      setHata(e?.message || "Servis şifresi durumu getirilemedi.");
    }
  }, [firma.firmaId]);

  useEffect(() => {
    yukle();
  }, [yukle]);

  const sifirla = async () => {
    setMesgul(true);
    setHata(null);
    try {
      const r = await adminApi.servisSifreSifirla(firma.firmaId);
      setGecici(r.geciciSifre);
      setOnayAcik(false);
      await yukle();
    } catch (e: any) {
      setHata(e?.message || "Servis şifresi sıfırlanamadı.");
      setOnayAcik(false);
    } finally {
      setMesgul(false);
    }
  };

  const kopyala = async () => {
    if (!gecici) return;
    try {
      await navigator.clipboard.writeText(gecici);
      setKopyalandi(true);
      setTimeout(() => setKopyalandi(false), 1500);
    } catch {
      /* pano izni yoksa elle seçilir */
    }
  };

  return (
    <Card className="border mt-4">
      <Card.Body>
        <div className="d-flex flex-wrap justify-content-between align-items-start gap-2">
          <div>
            <h6 className="mb-1">
              <IconKey size={16} className="me-1" />
              Servis şifresi
            </h6>
            <div className="small text-muted">
              Firma uygulamasında Ayarlar › Servis'e giriş şifresi. Yalnız Firma Yöneticisi girer. Müşteri numarasına bağlıdır: aynı
              müşterinin bütün firma kayıtlarında (R, A, eski ve yeni yıl) aynı şifre geçer.
            </div>
          </div>
          {durum?.kurulu && durum.musteriNo && (
            <Button size="sm" variant={durum.tanimli ? "outline-danger" : "primary"} onClick={() => setOnayAcik(true)} disabled={mesgul}>
              {durum.tanimli ? "Servis Şifresini Sıfırla" : "Servis Şifresi Oluştur"}
            </Button>
          )}
        </div>

        {hata && (
          <Alert variant="danger" className="small py-2 mt-3 mb-0">
            {hata}
          </Alert>
        )}
        {!durum && !hata && <Spinner animation="border" size="sm" className="mt-3" />}
        {durum && !durum.kurulu && (
          <Alert variant="warning" className="small py-2 mt-3 mb-0">
            Servis şifresi tablosu bu sunucuda henüz kurulu değil (göç 007). Dağıtım ekranından sürüm güncellendiğinde kurulur.
          </Alert>
        )}
        {durum?.kurulu && !durum.musteriNo && (
          <Alert variant="warning" className="small py-2 mt-3 mb-0">
            Firmanın müşteri numarası yok. Servis şifresi müşteri numarasına bağlıdır; önce Bilgi & Bağlantı'dan girin.
          </Alert>
        )}
        {durum?.kurulu && durum.musteriNo && (
          <div className="small mt-3 d-flex flex-wrap gap-3 align-items-center">
            <span>
              Müşteri no: <b>{durum.musteriNo}</b>
            </span>
            {durum.tanimli ? (
              <>
                {durum.sifreDegismeli ? (
                  <Badge bg="warning" text="dark" title="Firma yöneticisi ilk girişte değiştirecek">
                    geçici
                  </Badge>
                ) : (
                  <Badge bg="success">tanımlı</Badge>
                )}
                {durum.kilitKalanSn > 0 && (
                  <Badge bg="danger">kilitli · {Math.ceil(durum.kilitKalanSn / 60)} dk kaldı</Badge>
                )}
                <span className="text-muted">Son giriş: {tarihYaz(durum.sonGiris)}</span>
                <span className="text-muted">Güncelleme: {tarihYaz(durum.guncelleme)}</span>
              </>
            ) : (
              <Badge bg="secondary">tanımlı değil</Badge>
            )}
          </div>
        )}

        {gecici && (
          <Alert variant="success" className="small mt-3 mb-0">
            Geçici servis şifresi: <code className="fs-6 user-select-all">{gecici}</code>{" "}
            <Button size="sm" variant="outline-secondary" onClick={kopyala} title="Kopyala">
              <IconCopy size={14} />
            </Button>
            {kopyalandi && <span className="text-success ms-2">kopyalandı</span>}
            <div className="mt-1 text-muted">
              Firma yöneticisine iletin; ilk girişte değiştirecek. Şifre Şifreler sayfasında da "Servis şifresi" olarak görünür.
            </div>
          </Alert>
        )}
      </Card.Body>

      <Modal show={onayAcik} onHide={() => !mesgul && setOnayAcik(false)} centered>
        <Modal.Header closeButton={!mesgul}>
          <Modal.Title as="h5">{durum?.tanimli ? "Servis şifresini sıfırla" : "Servis şifresi oluştur"}</Modal.Title>
        </Modal.Header>
        <Modal.Body className="small">
          Müşteri no <b>{durum?.musteriNo}</b> için geçici bir servis şifresi üretilecek.
          {durum?.tanimli && " Eski şifre hemen geçersiz olur ve giriş kilidi kalkar."} Bu müşterinin bütün firma kayıtlarında geçer.
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" size="sm" onClick={() => setOnayAcik(false)} disabled={mesgul}>
            Vazgeç
          </Button>
          <Button variant="danger" size="sm" onClick={sifirla} disabled={mesgul}>
            {mesgul && <Spinner animation="border" size="sm" className="me-1" />}
            {durum?.tanimli ? "Sıfırla" : "Oluştur"}
          </Button>
        </Modal.Footer>
      </Modal>
    </Card>
  );
};

export default FirmaServis;
