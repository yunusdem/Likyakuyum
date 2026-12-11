import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Badge, Button, Card, Form, Modal, Spinner, Table } from "react-bootstrap";
import { IconHistory, IconList, IconLock, IconLockOpen, IconRestore, IconTrash } from "@tabler/icons-react";
import SecmeliSilme, { SecmeliSilmeApi } from "../../components/servis/SecmeliSilme";
import { adminApi, DevirSilmeKilidi, FirmaDto, SilinenKayit, SilmeGecmisiSatiri, tarihYaz } from "../services/adminApi";

const SAYFA = 500;

/**
 * Firma detayı › Yedek & Silme: seçerek veri silme (servis şifresi sorulmaz; admin girişi + iki onay), Silme geçmişi, silme yedeğinden
 * geri yükleme ve devredilmiş geçmişin silme kilidi (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V9, V14, V15).
 */
const FirmaSecmeliSilme: React.FC<{ firma: FirmaDto }> = ({ firma }) => {
  const [acik, setAcik] = useState(false);
  const [gecmis, setGecmis] = useState<SilmeGecmisiSatiri[] | null>(null);
  const [devir, setDevir] = useState<DevirSilmeKilidi | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [bilgi, setBilgi] = useState<string | null>(null);
  const [geri, setGeri] = useState<SilmeGecmisiSatiri | null>(null);
  const [onayKodu, setOnayKodu] = useState("");
  const [mesgul, setMesgul] = useState(false);
  const [anahtar, setAnahtar] = useState(0);
  // Silinenler (V31): yalnız görüntüleme
  const [ayrinti, setAyrinti] = useState<{ s: SilmeGecmisiSatiri; kayitlar: SilinenKayit[] | null; saklandi: boolean; sayfa: number } | null>(null);

  const ayrintiAc = async (s: SilmeGecmisiSatiri) => {
    setAyrinti({ s, kayitlar: null, saklandi: true, sayfa: 0 });
    try {
      const r = await adminApi.silmeSilinenleri(firma.firmaId, s.silmeId);
      setAyrinti({ s, kayitlar: r.kayitlar, saklandi: r.saklandi, sayfa: 0 });
    } catch (e: any) {
      setAyrinti(null);
      setHata(e?.message || "Silinen kayıtlar okunamadı.");
    }
  };

  const yukle = useCallback(async () => {
    try {
      const [g, d] = await Promise.all([adminApi.silmeGecmisi(firma.firmaId), adminApi.devirSilmeKilidi(firma.firmaId)]);
      setGecmis(g);
      setDevir(d);
    } catch (e: any) {
      setHata(e?.message || "Silme geçmişi okunamadı.");
    }
  }, [firma.firmaId]);

  useEffect(() => {
    void yukle();
  }, [yukle]);

  const api = useMemo<SecmeliSilmeApi>(
    () => ({
      onDurum: () => adminApi.veriSilmeTurleri(firma.firmaId),
      liste: (q) => adminApi.veriSilmeListe(firma.firmaId, q),
      tumu: (q) => adminApi.veriSilmeTumu(firma.firmaId, q),
      cariOzeti: (id) => adminApi.veriSilmeCari(firma.firmaId, id),
      sil: (g) => adminApi.veriSil(firma.firmaId, g),
      durum: (id) => adminApi.veriSilmeDurumu(firma.firmaId, id),
    }),
    [firma.firmaId]
  );

  const kilitYaz = async (ac: boolean) => {
    setMesgul(true);
    setHata(null);
    try {
      setDevir(await adminApi.devirSilmeKilidiYaz(firma.firmaId, ac));
      setAnahtar((k) => k + 1);
    } catch (e: any) {
      setHata(e?.message || "Kilit değiştirilemedi.");
    } finally {
      setMesgul(false);
    }
  };

  const geriYukle = async () => {
    if (!geri) return;
    setMesgul(true);
    setHata(null);
    try {
      const r = await adminApi.silmeYedegindenGeriYukle(firma.firmaId, geri.silmeId, onayKodu);
      setBilgi(
        `${geri.dbName} silme no ${geri.silmeId} öncesine döndürüldü. Geri yüklemeden önceki hâlin yedeği: ${r.guvenlikYedegi}.` +
          (r.devir ? (r.devir.yenilendi ? " Devir açılışları yenilendi." : ` Devri Yenile yapılamadı: ${r.devir.hata}`) : "")
      );
      setGeri(null);
      setOnayKodu("");
      setAnahtar((k) => k + 1);
      await yukle();
    } catch (e: any) {
      setHata(e?.message || "Geri yüklenemedi.");
    } finally {
      setMesgul(false);
    }
  };

  const ozet = (s: SilmeGecmisiSatiri) =>
    s.sonuc?.turlar?.filter((t) => t.silinen).map((t) => `${t.turAdi}: ${t.silinen}`).join(", ") ||
    s.istek?.secim?.map((x) => `${x.tur}: ${x.idler.length}`).join(", ") ||
    "";

  return (
    <Card className="mt-3">
      <Card.Header className="d-flex align-items-center gap-2">
        <IconTrash size={18} />
        <span className="fw-semibold">Seçerek veri silme</span>
        <span className="text-muted small">{firma.dbName}</span>
        <Button size="sm" variant={acik ? "outline-secondary" : "outline-danger"} className="ms-auto" onClick={() => setAcik((a) => !a)}>
          {acik ? "Kapat" : "Kayıt seç ve sil"}
        </Button>
      </Card.Header>
      <Card.Body>
        {hata && <Alert variant="danger" className="small py-2" dismissible onClose={() => setHata(null)}>{hata}</Alert>}
        {bilgi && <Alert variant="success" className="small py-2" dismissible onClose={() => setBilgi(null)}>{bilgi}</Alert>}

        {devir?.eskiYil && (
          <Alert variant={devir.kilitli ? "secondary" : "warning"} className="small py-2 d-flex align-items-center gap-2">
            {devir.kilitli ? <IconLock size={16} /> : <IconLockOpen size={16} />}
            <div className="flex-grow-1">
              Bu veritabanının {devir.yeniYil} yılına devri yapılmış ({devir.hedefFirmaKodu}).{" "}
              {devir.kilitli
                ? "Devredilmiş geçmişte silme kilitli (firma da panel de silemez)."
                : `Silme açık (${devir.silmeAcan || "—"}, ${tarihYaz(devir.silmeAcik)}); silmeden sonra Devri Yenile kendiliğinden çalışır.`}
            </div>
            <Button size="sm" variant={devir.kilitli ? "warning" : "outline-secondary"} disabled={mesgul} onClick={() => void kilitYaz(devir.kilitli)}>
              {devir.kilitli ? "Devredilmiş geçmişi aç" : "Yeniden kilitle"}
            </Button>
          </Alert>
        )}

        {acik && (
          <div className="mb-3">
            <SecmeliSilme key={anahtar} api={api} bitti={() => void yukle()} />
          </div>
        )}

        <div className="d-flex align-items-center gap-2 mb-2">
          <IconHistory size={16} />
          <span className="fw-semibold small">Silme geçmişi</span>
          <span className="text-muted small">Yedekler 30 gün saklanır</span>
        </div>
        {!gecmis ? (
          <Spinner size="sm" animation="border" />
        ) : gecmis.length === 0 ? (
          <div className="small text-muted">Bu firmada seçerek silme yapılmamış.</div>
        ) : (
          <Table size="sm" className="small mb-0" responsive>
            <thead>
              <tr>
                <th>No</th>
                <th>Zaman</th>
                <th>Yapan</th>
                <th>Veritabanı</th>
                <th>Durum</th>
                <th>Silinen</th>
                <th>Yedek</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {gecmis.map((s) => (
                <tr key={s.silmeId}>
                  <td>{s.silmeId}</td>
                  <td className="text-nowrap">{tarihYaz(s.baslangic)}</td>
                  <td>{s.yapan}</td>
                  <td>{s.dbName}</td>
                  <td>
                    <Badge bg={s.durum === "TAMAM" ? "success" : s.durum === "HATA" ? "danger" : "warning"}>{s.durum === "TAMAM" ? "Tamam" : s.durum === "HATA" ? "Hata" : "Sürüyor"}</Badge>
                    {s.hata && <div className="text-danger">{s.hata}</div>}
                  </td>
                  <td>
                    {s.silinenAdet}
                    {s.silinemeyenAdet ? <span className="text-danger"> · {s.silinemeyenAdet} silinemedi</span> : null}
                    <div className="text-muted">{ozet(s)}</div>
                  </td>
                  <td className="text-break" style={{ maxWidth: 260 }}>
                    {s.yedekSilindi ? <span className="text-muted">temizlendi</span> : s.yedekDosyasi || "—"}
                  </td>
                  <td>
                    <div className="d-flex flex-column gap-1">
                      {s.durum !== "CALISIYOR" && (
                        <Button size="sm" variant="outline-secondary" className="text-nowrap" onClick={() => void ayrintiAc(s)}>
                          <IconList size={14} /> Ayrıntı
                        </Button>
                      )}
                      {s.yedekDosyasi && !s.yedekSilindi && s.durum !== "CALISIYOR" && (
                        <Button size="sm" variant="outline-primary" className="text-nowrap" onClick={() => { setGeri(s); setOnayKodu(""); }}>
                          <IconRestore size={14} /> Geri yükle
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card.Body>

      <Modal show={!!ayrinti} onHide={() => setAyrinti(null)} centered size="xl" scrollable>
        <Modal.Header closeButton>
          <Modal.Title className="fs-6">
            Silme no {ayrinti?.s.silmeId} · {ayrinti?.s.dbName} · {ayrinti ? tarihYaz(ayrinti.s.baslangic) : ""}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="small">
          {!ayrinti || !ayrinti.kayitlar ? (
            <Spinner size="sm" animation="border" />
          ) : !ayrinti.saklandi ? (
            <div className="text-muted">Bu silmenin kayıt listesi saklanmamış (liste özelliğinden önceki silme).</div>
          ) : ayrinti.kayitlar.length === 0 ? (
            <div className="text-muted">Silinen kayıt yok.</div>
          ) : (
            <>
              <div className="mb-2">
                Silinen <b>{ayrinti.kayitlar.length.toLocaleString("tr-TR")}</b> kayıt
                {ayrinti.kayitlar.length > SAYFA && (
                  <span className="ms-2">
                    <Button size="sm" variant="link" className="p-0 me-2" disabled={ayrinti.sayfa === 0} onClick={() => setAyrinti({ ...ayrinti, sayfa: ayrinti.sayfa - 1 })}>‹ Önceki</Button>
                    {ayrinti.sayfa * SAYFA + 1}–{Math.min((ayrinti.sayfa + 1) * SAYFA, ayrinti.kayitlar.length)}
                    <Button size="sm" variant="link" className="p-0 ms-2" disabled={(ayrinti.sayfa + 1) * SAYFA >= ayrinti.kayitlar.length} onClick={() => setAyrinti({ ...ayrinti, sayfa: ayrinti.sayfa + 1 })}>Sonraki ›</Button>
                  </span>
                )}
              </div>
              <Table size="sm" className="small mb-0" bordered>
                <thead>
                  <tr><th>Tür</th><th>No</th><th>Tarih</th><th>Cari</th><th className="text-end">Tutar</th><th>Not</th></tr>
                </thead>
                <tbody>
                  {ayrinti.kayitlar.slice(ayrinti.sayfa * SAYFA, (ayrinti.sayfa + 1) * SAYFA).map((k) => (
                    <tr key={`${k.tur}:${k.id}`}>
                      <td>{k.turAdi}</td>
                      <td>{k.no}</td>
                      <td className="text-nowrap">{k.tarih ? new Date(k.tarih).toLocaleDateString("tr-TR") : ""}</td>
                      <td>{k.cari}</td>
                      <td className="text-end text-nowrap">{k.tutar}</td>
                      <td className="text-muted">{k.cariyle ? `${k.cariyle} carisiyle birlikte` : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </>
          )}
        </Modal.Body>
      </Modal>

      <Modal show={!!geri} onHide={() => !mesgul && setGeri(null)} centered>
        <Modal.Header closeButton={!mesgul}>
          <Modal.Title className="fs-6">Silme yedeğinden geri yükle</Modal.Title>
        </Modal.Header>
        <Modal.Body className="small">
          {geri && (
            <>
              <p>
                <b>{geri.dbName}</b> veritabanı, silme no {geri.silmeId} başlamadan hemen önceki hâline ({tarihYaz(geri.baslangic)}) döner.
                O andan sonra girilen <b>bütün</b> kayıtlar (yalnız silinenler değil) gider. Geri yüklemeden önce bugünkü hâlin yedeği alınır;
                firmanın açık oturumları birkaç saniye kesilir.
              </p>
              <Form.Label>Onay için firma kodunu yazın ({firma.firmaKodu})</Form.Label>
              <Form.Control size="sm" value={onayKodu} onChange={(e) => setOnayKodu(e.target.value)} autoFocus />
            </>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button size="sm" variant="secondary" disabled={mesgul} onClick={() => setGeri(null)}>Vazgeç</Button>
          <Button size="sm" variant="danger" disabled={mesgul || onayKodu.trim().toUpperCase() !== firma.firmaKodu.toUpperCase()} onClick={() => void geriYukle()}>
            {mesgul && <Spinner size="sm" animation="border" className="me-1" />}Geri yükle
          </Button>
        </Modal.Footer>
      </Modal>
    </Card>
  );
};

export default FirmaSecmeliSilme;
