import React, { useCallback, useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Spinner, Table } from "react-bootstrap";
import { IconRefresh, IconPlayerPlay } from "@tabler/icons-react";
import {
  piyasaDenetimApi,
  PIYASA_DENETIM_DEGISTI,
  type Bulgu,
  type BulguSeviye,
  type DenetimDurumu,
  type DenetimNedeni,
  type KaynakDenetimi,
} from "../services/piyasaDenetimApi";

/**
 * Piyasa Kaynakları: Piyasa ekranındaki sitelerin kaynak denetimi (docs/PIYASA_YOL_HARITASI.md "Kaynak denetimi").
 * Bulgular sunucu belleğindedir: pano açıkken dakikada bir, her gün 09:00'da ve "Şimdi denetle" ile yenilenir.
 */
const YENILEME_MS = 60_000;

const NEDEN: Record<DenetimNedeni, string> = { ekran: "pano açıkken", gunluk: "günlük", elle: "elle" };
const SEVIYE: Record<BulguSeviye, { ad: string; renk: string; yazi?: string }> = {
  hata: { ad: "Hata", renk: "danger" },
  uyari: { ad: "Uyarı", renk: "warning", yazi: "dark" },
  bilgi: { ad: "Bilgi", renk: "info", yazi: "dark" },
};
const DURUM: Record<KaynakDenetimi["durum"], { ad: string; renk: string }> = {
  canli: { ad: "Canlı", renk: "success" },
  bekliyor: { ad: "Bekliyor", renk: "secondary" },
  kopuk: { ad: "Bağlantı yok", renk: "danger" },
};

const saatYaz = (iso: string | null | undefined): string =>
  iso ? new Date(iso).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" }) : "-";

const say = (bulgular: Bulgu[], s: BulguSeviye) => bulgular.filter((b) => b.seviye === s).length;

const PiyasaKaynaklariPage: React.FC = () => {
  const [durum, setDurum] = useState<DenetimDurumu | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [calisiyor, setCalisiyor] = useState(false);

  const yukle = useCallback(async () => {
    try {
      setDurum(await piyasaDenetimApi.durum());
      setHata(null);
    } catch (err: any) {
      setHata(err?.message || "Denetim durumu getirilemedi.");
    }
  }, []);

  useEffect(() => {
    yukle();
    const z = window.setInterval(() => document.visibilityState === "visible" && yukle(), YENILEME_MS);
    return () => window.clearInterval(z);
  }, [yukle]);

  const denetle = async () => {
    setCalisiyor(true);
    try {
      setDurum(await piyasaDenetimApi.calistir());
      setHata(null);
      window.dispatchEvent(new Event(PIYASA_DENETIM_DEGISTI));
    } catch (err: any) {
      setHata(err?.message || "Denetim yapılamadı.");
    } finally {
      setCalisiyor(false);
    }
  };

  const kaynaklar = durum?.kaynaklar ?? [];
  const tumBulgular = kaynaklar.flatMap((k) => k.bulgular.map((b) => ({ ...b, kaynak: k })));

  return (
    <Card className="shadow-sm">
      <Card.Body className="p-4">
        <div className="d-flex justify-content-between align-items-start mb-3 gap-3 flex-wrap">
          <div>
            <h5 className="mb-0">Piyasa Kaynakları</h5>
            <small className="text-muted">
              {durum?.sonDenetim
                ? `Son denetim ${saatYaz(durum.sonDenetim)} (${NEDEN[durum.neden ?? "elle"]})`
                : "Henüz denetim yok"}
              {durum?.tabanUretim && ` · taban ${saatYaz(durum.tabanUretim)}`}
            </small>
          </div>
          <div className="d-flex gap-2">
            <Button size="sm" variant="outline-secondary" onClick={yukle} disabled={calisiyor}>
              <IconRefresh size={16} className="me-1" />
              Yenile
            </Button>
            <Button size="sm" variant="primary" onClick={denetle} disabled={calisiyor}>
              {calisiyor ? <Spinner animation="border" size="sm" className="me-1" /> : <IconPlayerPlay size={16} className="me-1" />}
              {calisiyor ? "Siteler denetleniyor…" : "Şimdi denetle"}
            </Button>
          </div>
        </div>

        {hata && <Alert variant="danger">{hata}</Alert>}

        {durum === null ? (
          !hata && (
            <div className="text-center py-4">
              <Spinner animation="border" />
            </div>
          )
        ) : kaynaklar.length === 0 ? (
          <div className="text-muted py-3">Sunucu açıldığından beri denetim yapılmadı. "Şimdi denetle" ile başlatın.</div>
        ) : (
          <>
            <Table hover responsive className="align-middle mb-4">
              <thead>
                <tr>
                  <th>Site</th>
                  <th>Durum</th>
                  <th className="text-end">Satır</th>
                  <th className="text-end">Ortak kalem</th>
                  <th>Son veri</th>
                  <th>Denetim</th>
                  <th>Bulgular</th>
                </tr>
              </thead>
              <tbody>
                {kaynaklar.map((k) => {
                  const h = say(k.bulgular, "hata");
                  const u = say(k.bulgular, "uyari");
                  const b = say(k.bulgular, "bilgi");
                  return (
                    <tr key={k.kod}>
                      <td>
                        <div className="fw-semibold">{k.ad}</div>
                        <small className="text-muted">
                          {k.site}
                          {!k.panoda && " · yalnız Kur Kaynağı"}
                          {k.bildirilenAralikSn ? ` · ${k.bildirilenAralikSn} sn'de bir` : ""}
                        </small>
                      </td>
                      <td>
                        <Badge bg={DURUM[k.durum].renk}>{DURUM[k.durum].ad}</Badge>
                      </td>
                      <td className="text-end">{k.satir}</td>
                      <td className="text-end">{k.ortak}</td>
                      <td>{saatYaz(k.sonVeri)}</td>
                      <td>
                        <small>
                          {saatYaz(k.denetlendi)} <span className="text-muted">({NEDEN[k.neden]})</span>
                        </small>
                      </td>
                      <td>
                        {!h && !u && !b ? (
                          <span className="text-success small">Sorun yok</span>
                        ) : (
                          <div className="d-flex gap-1">
                            {!!h && <Badge bg="danger">{h} hata</Badge>}
                            {!!u && <Badge bg="warning" text="dark">{u} uyarı</Badge>}
                            {!!b && <Badge bg="info" text="dark">{b} bilgi</Badge>}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>

            {tumBulgular.length > 0 && (
              <>
                <h6 className="mb-2">Bulgular</h6>
                <Table size="sm" responsive className="align-middle mb-0">
                  <thead>
                    <tr>
                      <th>Seviye</th>
                      <th>Site</th>
                      <th>Bulgu</th>
                      <th>İlk görülme</th>
                      <th>Son görülme</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tumBulgular
                      .sort((x, y) => ["hata", "uyari", "bilgi"].indexOf(x.seviye) - ["hata", "uyari", "bilgi"].indexOf(y.seviye))
                      .map((x) => (
                        <tr key={`${x.kaynak.kod}|${x.tur}|${x.kalem ?? ""}`}>
                          <td>
                            <Badge bg={SEVIYE[x.seviye].renk} text={SEVIYE[x.seviye].yazi as any}>
                              {SEVIYE[x.seviye].ad}
                            </Badge>
                          </td>
                          <td className="text-nowrap">{x.kaynak.ad}</td>
                          <td>{x.mesaj}</td>
                          <td className="text-nowrap small">{saatYaz(x.ilkGorulme)}</td>
                          <td className="text-nowrap small">{saatYaz(x.sonGorulme)}</td>
                        </tr>
                      ))}
                  </tbody>
                </Table>
              </>
            )}
          </>
        )}
      </Card.Body>
    </Card>
  );
};

export default PiyasaKaynaklariPage;
