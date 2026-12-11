import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Badge, Button, Card, Form, Spinner, Table } from "react-bootstrap";
import { IconCopy, IconEye, IconEyeOff } from "@tabler/icons-react";
import { adminApi, FirmaDto, SifreGosterimi, SifreKaynak, SifreSatiri, SifreTur, tarihYaz } from "../services/adminApi";

/**
 * Bütün kullanıcıların şifreleri (docs/KAYNAK_ALTIN_SIFRELER_YOL_HARITASI.md K8–K10). Liste şifresiz gelir; "Göster" sunucudan
 * tek şifreyi ister ve her gösterim İşlem Kaydı'na (SIFRE_GOSTERILDI) yazılır. Sıfırlama mantığı değişmedi: geçici şifre
 * "geçici" rozetiyle görünür, kişi ilk girişte değiştirince yenisi kaydedilir.
 */

const TUR_ADI: Record<SifreTur, string> = { FIRMA: "Firma kullanıcısı", SERVIS: "Servis şifresi", MOBIL: "Mobil cari", DESTEK: "Destek personeli" };
const TUR_RENGI: Record<SifreTur, string> = { FIRMA: "primary", SERVIS: "danger", MOBIL: "info", DESTEK: "dark" };
const KAYNAK_ADI: Record<SifreKaynak, string> = {
  GIRIS: "girişte kaydedildi",
  DEGISTIRME: "kişi kendisi değiştirdi",
  SIFIRLAMA: "sıfırlamada verilen geçici şifre",
  OLUSTURMA: "hesap açılışında verilen geçici şifre",
  FIRMA_DB: "firma veritabanındaki eski şifre",
};

const anahtar = (s: { tur: SifreTur; kayitId: number }) => `${s.tur}:${s.kayitId}`;

const SifrelerPage: React.FC = () => {
  const [satirlar, setSatirlar] = useState<SifreSatiri[] | null>(null);
  const [kasaVar, setKasaVar] = useState(true);
  const [firmalar, setFirmalar] = useState<FirmaDto[]>([]);
  const [tur, setTur] = useState<"" | SifreTur>("");
  const [firmaId, setFirmaId] = useState<number | "">("");
  const [arama, setArama] = useState("");
  const [hata, setHata] = useState<string | null>(null);
  const [acik, setAcik] = useState<Record<string, SifreGosterimi>>({});
  const [bekleyen, setBekleyen] = useState<string | null>(null);
  const [kopyalanan, setKopyalanan] = useState<string | null>(null);

  const yukle = useCallback(async () => {
    setSatirlar(null);
    try {
      const r = await adminApi.sifreler({ tur: tur || undefined, firmaId: firmaId || undefined });
      setSatirlar(r.satirlar);
      setKasaVar(r.kasaVar);
      setHata(null);
    } catch (err: any) {
      setSatirlar([]);
      setHata(err?.message || "Hesaplar getirilemedi.");
    }
  }, [tur, firmaId]);

  useEffect(() => {
    yukle();
  }, [yukle]);

  useEffect(() => {
    adminApi
      .firmalar()
      .then((f) => setFirmalar(f.filter((x) => x.durum !== "SILINDI").sort((a, b) => a.unvan.localeCompare(b.unvan, "tr"))))
      .catch(() => setFirmalar([]));
  }, []);

  const gorunen = useMemo(() => {
    const q = arama.trim().toLocaleLowerCase("tr");
    if (!q) return satirlar || [];
    return (satirlar || []).filter((s) =>
      [s.kullaniciAdi, s.adSoyad, s.firmaUnvan, s.firmaKodu, s.musteriNo].some((v) => (v || "").toLocaleLowerCase("tr").includes(q))
    );
  }, [satirlar, arama]);

  const goster = async (s: SifreSatiri) => {
    const k = anahtar(s);
    setBekleyen(k);
    try {
      const g = await adminApi.sifreGoster(s.tur, s.kayitId);
      setAcik((o) => ({ ...o, [k]: g }));
      if (g.sifre !== null && !s.kasada) {
        setSatirlar((l) => (l || []).map((x) => (anahtar(x) === k ? { ...x, kasada: true, kaynak: g.kaynak, guncelleme: g.guncelleme } : x)));
      }
    } catch (err: any) {
      setAcik((o) => ({ ...o, [k]: { sifre: null, kaynak: null, guncelleme: null, gecerli: null, mesaj: err?.message || "Şifre getirilemedi." } }));
    } finally {
      setBekleyen(null);
    }
  };

  const gizle = (s: SifreSatiri) =>
    setAcik((o) => {
      const y = { ...o };
      delete y[anahtar(s)];
      return y;
    });

  const kopyala = async (s: SifreSatiri, sifre: string) => {
    try {
      await navigator.clipboard.writeText(sifre);
      setKopyalanan(anahtar(s));
      setTimeout(() => setKopyalanan((k) => (k === anahtar(s) ? null : k)), 1500);
    } catch {
      /* pano izni yoksa kullanıcı elle seçer */
    }
  };

  const kasadaSayisi = (satirlar || []).filter((s) => s.kasada).length;

  return (
    <Card className="shadow-sm">
      <Card.Body className="p-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <div>
            <h5 className="mb-0">Şifreler</h5>
            {satirlar && (
              <small className="text-muted">
                {gorunen.length} / {satirlar.length} hesap · {kasadaSayisi} şifre kayıtlı
              </small>
            )}
          </div>
          <div className="d-flex flex-wrap gap-2">
            <Form.Select size="sm" style={{ width: 170 }} value={tur} onChange={(e) => setTur(e.target.value as "" | SifreTur)}>
              <option value="">Bütün hesaplar</option>
              <option value="FIRMA">Firma kullanıcıları</option>
              <option value="SERVIS">Servis şifreleri</option>
              <option value="MOBIL">Mobil cari</option>
              <option value="DESTEK">Destek personeli</option>
            </Form.Select>
            <Form.Select size="sm" style={{ width: 240 }} value={firmaId} onChange={(e) => setFirmaId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">Bütün firmalar</option>
              {firmalar.map((f) => (
                <option key={f.firmaId} value={f.firmaId}>
                  {f.unvan} ({f.firmaKodu})
                </option>
              ))}
            </Form.Select>
            <Form.Control size="sm" style={{ width: 220 }} placeholder="Kullanıcı, ad, firma, müşteri no…" value={arama} onChange={(e) => setArama(e.target.value)} />
          </div>
        </div>

        <Alert variant="light" className="border small py-2">
          Şifreler şifreli saklanır ve yalnız <b>Göster</b>'e basınca açılır; her gösterim <b>İşlem Kaydı</b>'na yazılır. Henüz kaydı olmayan
          şifre, kişinin bir sonraki başarılı girişinde, şifre değişiminde ya da sıfırlamada kaydedilir. <b>geçici</b> rozetli hesap ilk
          girişinde şifresini değiştirecektir.
        </Alert>
        {!kasaVar && (
          <Alert variant="warning" className="small py-2">
            Şifre kasası tablosu bu sunucuda henüz kurulu değil (göç 004). Dağıtım ekranından sürüm güncellendiğinde kurulur.
          </Alert>
        )}
        {hata && <Alert variant="danger">{hata}</Alert>}

        {satirlar === null ? (
          <div className="text-center py-4">
            <Spinner animation="border" />
          </div>
        ) : (
          <div style={{ maxHeight: "65vh", overflow: "auto" }}>
            <Table size="sm" hover className="align-middle mb-0">
              <thead className="table-light" style={{ position: "sticky", top: 0, zIndex: 1 }}>
                <tr>
                  <th>Tür</th>
                  <th>Firma</th>
                  <th>Kullanıcı</th>
                  <th>Ad Soyad</th>
                  <th>Durum</th>
                  <th>Son giriş</th>
                  <th style={{ minWidth: 300 }}>Şifre</th>
                </tr>
              </thead>
              <tbody>
                {gorunen.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-center text-muted py-3">
                      Hesap yok.
                    </td>
                  </tr>
                )}
                {gorunen.map((s) => {
                  const k = anahtar(s);
                  const g = acik[k];
                  return (
                    <tr key={k} className={s.durum !== "AKTIF" ? "text-muted" : ""}>
                      <td>
                        <Badge bg={TUR_RENGI[s.tur]}>{TUR_ADI[s.tur]}</Badge>
                      </td>
                      <td>
                        {s.firmaUnvan || (s.tur === "DESTEK" ? "—" : "-")}
                        {s.firmaSayisi > 1 && (
                          <small className="text-muted" title={s.tur === "SERVIS" ? "Aynı müşteri numaralı bütün firma kayıtlarında geçer" : undefined}>
                            {" "}
                            +{s.firmaSayisi - 1} firma
                          </small>
                        )}
                        {s.musteriNo && <div className="small text-muted">Müşteri no: {s.musteriNo}</div>}
                      </td>
                      <td>
                        <span className="fw-semibold">{s.kullaniciAdi}</span>
                        {s.yonetici && (
                          <Badge bg="light" text="dark" className="ms-1 border">
                            {s.tur === "DESTEK" ? "Destek admini" : "Firma yetkilisi"}
                          </Badge>
                        )}
                      </td>
                      <td>{s.adSoyad || "-"}</td>
                      <td>
                        <Badge bg={s.durum === "AKTIF" ? "success" : "secondary"}>{s.durum === "AKTIF" ? "Aktif" : "Pasif"}</Badge>
                        {s.sifreDegismeli && (
                          <Badge bg="warning" text="dark" className="ms-1" title="İlk girişte şifresini değiştirecek">
                            geçici
                          </Badge>
                        )}
                      </td>
                      <td className="small">{tarihYaz(s.sonGiris)}</td>
                      <td>
                        {g?.sifre ? (
                          <div>
                            <div className="d-flex align-items-center gap-2">
                              <code className="fs-6 user-select-all">{g.sifre}</code>
                              <Button size="sm" variant="outline-secondary" onClick={() => kopyala(s, g.sifre!)} title="Kopyala">
                                <IconCopy size={14} />
                              </Button>
                              <Button size="sm" variant="outline-secondary" onClick={() => gizle(s)} title="Gizle">
                                <IconEyeOff size={14} />
                              </Button>
                              {kopyalanan === k && <small className="text-success">kopyalandı</small>}
                            </div>
                            <div className="small text-muted">
                              {g.kaynak ? KAYNAK_ADI[g.kaynak] : ""}
                              {g.guncelleme ? ` · ${tarihYaz(g.guncelleme)}` : ""}
                            </div>
                            {g.gecerli === false && <div className="small text-danger">{g.mesaj}</div>}
                          </div>
                        ) : (
                          <div>
                            <div className="d-flex align-items-center gap-2">
                              <span className="text-muted" style={{ letterSpacing: 2 }}>
                                ••••••••
                              </span>
                              <Button size="sm" variant="outline-primary" disabled={bekleyen === k || !kasaVar} onClick={() => goster(s)}>
                                {bekleyen === k ? <Spinner animation="border" size="sm" /> : <IconEye size={14} className="me-1" />}
                                Göster
                              </Button>
                              {!s.kasada && !g && <small className="text-muted">kayıtlı değil</small>}
                            </div>
                            {g?.mesaj && <div className="small text-muted mt-1">{g.mesaj}</div>}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
        )}
      </Card.Body>
    </Card>
  );
};

export default SifrelerPage;
