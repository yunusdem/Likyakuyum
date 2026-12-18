import React, { useCallback, useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Col, Form, Row, Spinner, Table } from "react-bootstrap";
import { IconCheck, IconDownload, IconPencil, IconPlugConnected, IconPlus, IconTrash } from "@tabler/icons-react";
import { useToast } from "../../context/ToastContext";
import { TeraziAktarimOnizleme, TeraziAktarimSecimi, TeraziCihazi, TeraziSablonu, TicariService } from "../../services/ticariService";
import { indirBlob } from "../../services/raporService";

/**
 * Stok Ayarları › Teraziye ürün aktarımı (docs/TERAZI_ENTEGRASYON_YOL_HARITASI.md K1, S2, S6) ve teraziler (K8, ağ gönderimine hazırlık).
 * Terazi ürünü işaretli kartlar seçilen markanın dosya düzeninde iner; "yalnız değişenler" son onaylanan aktarımdan beri değişenleri verir.
 * Son aktarılan hâl dosya indikten sonra "Teraziye aktardım" onayıyla (marka şablonu başına) yazılır.
 */
const MARKA_ADI: Record<string, string> = {
  cas: "CAS", rongta: "Rongta / Palmx / TEM", mettler: "Mettler Toledo", ishida: "Ishida", aclas: "Aclas", digi: "DIGI", dibal: "Dibal", bizerba: "Bizerba", diger: "Diğer",
};
const AJAN = "http://127.0.0.1:9100/terazi-ag/dene";
/** Önizleme hücresi: dosyadaki sayı Türkçe biçimde (dosyanın kendisi markanın istediği biçimde kalır) */
const hucre = (v: string | number) => (typeof v === "number" && !Number.isInteger(v) ? v.toLocaleString("tr-TR", { maximumFractionDigits: 4 }) : String(v));
type TeraziFormu = { teraziId?: number; ad: string; marka: string; model: string; ip: string; kapi: string };

export const TeraziAktarim: React.FC<{ yonetebilir: boolean }> = ({ yonetebilir }) => {
  const { showSuccess, showError } = useToast();
  const [secim, setSecim] = useState<TeraziAktarimSecimi>({ sablon: "genel", sadelestir: false, degisenler: false });
  const [onizleme, setOnizleme] = useState<TeraziAktarimOnizleme | null>(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [indiriliyor, setIndiriliyor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [teraziler, setTeraziler] = useState<TeraziCihazi[]>([]);
  const [agHazir, setAgHazir] = useState<string[]>([]);
  const [varsayilanKapi, setVarsayilanKapi] = useState<Record<string, number>>({});
  const [yeni, setYeni] = useState<TeraziFormu | null>(null);
  const [bekleyen, setBekleyen] = useState<{ imza: string; adet: number; silinecek: number; ad: string } | null>(null);
  const [onaylaniyor, setOnaylaniyor] = useState(false);
  const [dene, setDene] = useState<Record<number, { calisiyor: boolean; sonuc: string | null; tamam: boolean }>>({});

  const onizle = useCallback(async (s: TeraziAktarimSecimi) => {
    setYukleniyor(true);
    setHata(null);
    try { setOnizleme(await TicariService.teraziAktarimOnizle(s)); } catch (e: any) { setHata(e?.message || "Terazi ürünleri okunamadı."); } finally { setYukleniyor(false); }
  }, []);
  const terazileriGetir = useCallback(() => {
    TicariService.teraziler().then((r) => { setTeraziler(r.teraziler); setAgHazir(r.agGonderimiHazir); setVarsayilanKapi(r.varsayilanKapi || {}); }).catch(() => undefined);
  }, []);
  useEffect(() => { void onizle(secim); }, [secim, onizle]);
  useEffect(() => { terazileriGetir(); }, [terazileriGetir]);

  const sablonBilgisi = onizleme?.sablonlar.find((s) => s.sablon === secim.sablon);
  const indir = async () => {
    setIndiriliyor(true);
    try {
      const d = await TicariService.teraziAktarimHazirla(secim);
      indirBlob(d.dosya, d.ad);
      setBekleyen(d.imza ? { imza: d.imza, adet: d.adet, silinecek: d.silinecek, ad: d.ad } : null);
      showSuccess(`${d.adet} ürün dosyaya yazıldı; terazi programında içe aktarın, sonra "Teraziye aktardım" deyin.`);
    } catch (e: any) {
      showError(e?.message || "Dosya alınamadı.");
    } finally {
      setIndiriliyor(false);
    }
  };
  // Onay: dosya teraziye alındı; "yalnız değişenler" bundan sonra buna göre
  const onayla = async () => {
    if (!bekleyen) return;
    setOnaylaniyor(true);
    try {
      await TicariService.teraziAktarimOnayla(bekleyen.imza);
      setBekleyen(null);
      showSuccess("Aktarım kaydedildi; sonraki \"yalnız değişenler\" bu dosyadan sonrasını verir.");
      void onizle(secim);
    } catch (e: any) {
      showError(e?.message || "Aktarım kaydedilemedi.");
    } finally {
      setOnaylaniyor(false);
    }
  };
  // Seçim değişince bekleyen onay başka bir dosyaya aittir
  useEffect(() => { setBekleyen(null); }, [secim.sablon]);
  // Marka değişince kapı: boşsa ya da önceki markanın varsayılanıysa yeni markanınki
  const markaSec = (f: TeraziFormu, marka: string): TeraziFormu => {
    const eskiVarsayilan = varsayilanKapi[f.marka] !== undefined ? String(varsayilanKapi[f.marka]) : "";
    const kapi = !f.kapi || f.kapi === eskiVarsayilan ? (varsayilanKapi[marka] !== undefined ? String(varsayilanKapi[marka]) : "") : f.kapi;
    return { ...f, marka, kapi };
  };

  const teraziEkle = async () => {
    if (!yeni) return;
    try {
      await TicariService.teraziKaydet({ teraziId: yeni.teraziId, ad: yeni.ad, marka: yeni.marka, model: yeni.model || null, ip: yeni.ip || null, kapi: yeni.kapi ? Number(yeni.kapi) : null, aktif: true });
      showSuccess(yeni.teraziId ? "Terazi güncellendi." : "Terazi eklendi.");
      // Eski adresin deneme sonucu yeni adrese ait değil
      if (yeni.teraziId) { const id = yeni.teraziId; setDene((d) => { const n = { ...d }; delete n[id]; return n; }); }
      setYeni(null);
      terazileriGetir();
    } catch (e: any) { showError(e?.message || "Terazi kaydedilemedi."); }
  };
  const teraziSil = async (t: TeraziCihazi) => {
    if (!window.confirm(`"${t.ad}" terazisi silinsin mi?`)) return;
    try { await TicariService.teraziSil(t.teraziId); terazileriGetir(); } catch (e: any) { showError(e?.message || "Terazi silinemedi."); }
  };
  // Bağlantı denemesi bu bilgisayardaki yazdırma ajanıyla (terazi dükkânın ağında; sunucu oraya erişemez)
  const baglantiDene = async (t: TeraziCihazi) => {
    if (!t.ip || !t.kapi) { setDene((d) => ({ ...d, [t.teraziId]: { calisiyor: false, sonuc: "IP ve kapı yazılmalı.", tamam: false } })); return; }
    setDene((d) => ({ ...d, [t.teraziId]: { calisiyor: true, sonuc: null, tamam: false } }));
    let sonuc = "", tamam = false;
    try {
      const r = await fetch(`${AJAN}?${new URLSearchParams({ ip: t.ip, kapi: String(t.kapi) }).toString()}`);
      const j = await r.json().catch(() => null);
      tamam = !!j?.success;
      sonuc = j?.message || (r.status === 404 ? "Yazdırma ajanı bu sürümde terazi ağ denemesini bilmiyor; ajanı güncelleyin." : "Bağlantı denenemedi.");
    } catch {
      sonuc = "Yazdırma ajanına ulaşılamadı (PrinterAgent bu bilgisayarda çalışmıyor).";
    }
    setDene((d) => ({ ...d, [t.teraziId]: { calisiyor: false, sonuc, tamam } }));
  };

  return (
    <Card className="border shadow-xs">
      <Card.Header className="bg-light py-2 fw-bold small">Teraziye ürün aktarımı</Card.Header>
      <Card.Body className="p-3">
        <Row className="g-2 align-items-end">
          <Col md={5}>
            <Form.Label className="small fw-bold mb-1">Terazi markası (dosya düzeni)</Form.Label>
            <Form.Select size="sm" value={secim.sablon} onChange={(e) => setSecim((s) => ({ ...s, sablon: e.target.value as TeraziSablonu }))}>
              {(onizleme?.sablonlar || [{ sablon: "genel", ad: "Genel (PLU, Ürün Kodu, Ad, Fiyat, Birim)" }]).map((s) => <option key={s.sablon} value={s.sablon}>{s.ad}</option>)}
            </Form.Select>
          </Col>
          <Col md={3}>
            <Form.Check type="switch" id="terazi-degisenler" className="small" label="Yalnız değişenler" checked={secim.degisenler}
              onChange={(e) => setSecim((s) => ({ ...s, degisenler: e.target.checked }))} title="Son indirilen dosyadan beri kodu, adı, fiyatı ya da birimi değişen ve yeni ürünler" />
            <Form.Check type="switch" id="terazi-sadelestir" className="small" label="Türkçe karakterleri sadeleştir" checked={secim.sadelestir}
              onChange={(e) => setSecim((s) => ({ ...s, sadelestir: e.target.checked }))} title="Terazi ş, ğ, İ gibi harfleri basamıyorsa: ş → s, ğ → g" />
          </Col>
          <Col md={4} className="text-end">
            <Button size="sm" variant="primary" disabled={!yonetebilir || indiriliyor || yukleniyor || !onizleme?.adet} onClick={indir}>
              {indiriliyor ? <Spinner size="sm" className="me-1" /> : <IconDownload size={15} className="me-1" />}Dosyayı indir ({onizleme?.adet ?? 0} ürün)
            </Button>
            {!onizleme?.adet && !!onizleme?.silinecek?.length && <div className="small text-muted mt-1">Gidecek ürün yok; silinecekleri teraziden elle kaldırın.</div>}
          </Col>
        </Row>
        {sablonBilgisi && <div className="small text-muted mt-2">{sablonBilgisi.aciklama}</div>}
        {hata && <Alert variant="danger" className="py-2 small mt-2 mb-0">{hata}</Alert>}
        {bekleyen && (
          <Alert variant="info" className="py-2 small mt-2 mb-0 d-flex align-items-center gap-2 flex-wrap">
            <span className="me-auto"><b>{bekleyen.ad}</b> indi ({bekleyen.adet} ürün{bekleyen.silinecek ? `, teraziden silinecek ${bekleyen.silinecek} PLU` : ""}). Terazi programında içe aktardıktan sonra onaylayın.</span>
            <Button size="sm" variant="success" disabled={onaylaniyor} onClick={onayla}>{onaylaniyor ? <Spinner size="sm" className="me-1" /> : <IconCheck size={14} className="me-1" />}Teraziye aktardım</Button>
            <Button size="sm" variant="outline-secondary" disabled={onaylaniyor} onClick={() => setBekleyen(null)}>Aktarmadım</Button>
          </Alert>
        )}
        {onizleme && (
          <div className="small mt-2">
            <span className="me-2">Terazi ürünü: <b>{onizleme.toplam}</b></span>
            <span>Son aktarımdan beri değişen / yeni: <b>{onizleme.degisenSayisi}</b></span>
            {onizleme.silinecek?.length > 0 && (
              <Alert variant="danger" className="py-1 px-2 small mt-2 mb-0">
                <div className="fw-bold">Teraziden silinecek PLU ({onizleme.silinecek.length}): dosya bunları silmez, terazi programında elle kaldırın.</div>
                {onizleme.silinecek.slice(0, 10).map((x) => <div key={`${x.stokKartId}-${x.plu}`}>PLU {x.plu} · {x.ad} — {x.neden}</div>)}
                {onizleme.silinecek.length > 10 && <div>… {onizleme.silinecek.length - 10} PLU daha</div>}
              </Alert>
            )}
            {onizleme.uyarilar.length > 0 && (
              <Alert variant="warning" className="py-1 px-2 small mt-2 mb-0">
                {onizleme.uyarilar.slice(0, 8).map((u, i) => <div key={i}>{u}</div>)}
                {onizleme.uyarilar.length > 8 && <div>… {onizleme.uyarilar.length - 8} uyarı daha</div>}
              </Alert>
            )}
            {onizleme.ornek.length > 0 && (
              <div className="table-responsive mt-2" style={{ maxHeight: 220 }}>
                <Table size="sm" bordered className="mb-0 small">
                  <thead className="table-light"><tr>{onizleme.baslik.map((b) => <th key={b} className="text-nowrap">{b}</th>)}</tr></thead>
                  <tbody>{onizleme.ornek.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={`text-nowrap${typeof v === "number" ? " text-end" : ""}`}>{hucre(v)}</td>)}</tr>)}</tbody>
                </Table>
              </div>
            )}
            {!onizleme.toplam && <div className="text-muted mt-1">Terazi ürünü yok: stok kartında "Terazi ürünü" işaretleyin.</div>}
          </div>
        )}

        <hr />
        <div className="d-flex align-items-center mb-2">
          <span className="fw-bold small me-auto">Teraziler (ağ üzerinden gönderim)</span>
          {yonetebilir && !yeni && <Button size="sm" variant="outline-primary" onClick={() => setYeni({ ad: "", marka: "cas", model: "", ip: "", kapi: String(varsayilanKapi.cas ?? "") })}><IconPlus size={14} className="me-1" />Terazi ekle</Button>}
        </div>
        <div className="small text-muted mb-2">
          Ağ üzerinden ürün gönderimi markanın protokolü / SDK'sı ve deneme terazisiyle yazılacak; şimdilik terazi tanımlanır ve bağlantısı bu bilgisayardaki yazdırma ajanıyla denenir. Ürünleri yukarıdaki dosyayla aktarın.
        </div>
        {yeni && (
          <Row className="g-2 mb-2 align-items-end">
            <Col md={3}><Form.Control size="sm" placeholder="Ad (ör. Şarküteri)" value={yeni.ad} onChange={(e) => setYeni({ ...yeni, ad: e.target.value })} /></Col>
            <Col md={2}>
              <Form.Select size="sm" value={yeni.marka} onChange={(e) => setYeni(markaSec(yeni, e.target.value))}>
                {Object.entries(MARKA_ADI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Form.Select>
            </Col>
            <Col md={2}><Form.Control size="sm" placeholder="Model" value={yeni.model} onChange={(e) => setYeni({ ...yeni, model: e.target.value })} /></Col>
            <Col md={2}><Form.Control size="sm" placeholder="IP (192.168.1.50)" value={yeni.ip} onChange={(e) => setYeni({ ...yeni, ip: e.target.value.trim() })} /></Col>
            <Col md={1}><Form.Control size="sm" placeholder="Kapı" inputMode="numeric" value={yeni.kapi} onChange={(e) => setYeni({ ...yeni, kapi: e.target.value.replace(/\D/g, "") })} /></Col>
            <Col md={2} className="text-end">
              <Button size="sm" variant="primary" className="me-1" onClick={teraziEkle}>{yeni.teraziId ? "Kaydet" : "Ekle"}</Button>
              <Button size="sm" variant="outline-secondary" onClick={() => setYeni(null)}>Vazgeç</Button>
            </Col>
          </Row>
        )}
        {teraziler.length > 0 && (
          <Table size="sm" bordered className="mb-0 small">
            <thead className="table-light"><tr><th>Ad</th><th>Marka</th><th>Model</th><th>IP : kapı</th><th>Ağ gönderimi</th><th /></tr></thead>
            <tbody>
              {teraziler.map((t) => {
                const d = dene[t.teraziId];
                return (
                  <tr key={t.teraziId}>
                    <td className="fw-semibold">{t.ad}</td>
                    <td>{MARKA_ADI[t.marka] || t.marka}</td>
                    <td>{t.model || ""}</td>
                    <td>{t.ip ? `${t.ip}${t.kapi ? `:${t.kapi}` : ""}` : <span className="text-muted">yok</span>}</td>
                    <td>{agHazir.includes(t.marka) ? <Badge bg="success">Hazır</Badge> : <Badge bg="secondary" title="Markanın protokolü / SDK'sı ve deneme terazisi bekleniyor">Hazırlanıyor</Badge>}</td>
                    <td className="text-nowrap">
                      <Button size="sm" variant="outline-secondary" className="me-1" disabled={d?.calisiyor} onClick={() => baglantiDene(t)}>
                        {d?.calisiyor ? <Spinner size="sm" /> : <IconPlugConnected size={14} />} Bağlantıyı dene
                      </Button>
                      {yonetebilir && <Button size="sm" variant="outline-primary" className="me-1" title="Düzenle"
                        onClick={() => setYeni({ teraziId: t.teraziId, ad: t.ad, marka: t.marka, model: t.model || "", ip: t.ip || "", kapi: t.kapi ? String(t.kapi) : "" })}><IconPencil size={14} /></Button>}
                      {yonetebilir && <Button size="sm" variant="outline-danger" onClick={() => teraziSil(t)}><IconTrash size={14} /></Button>}
                      {d?.sonuc && <div className={d.tamam ? "text-success" : "text-danger"} style={{ whiteSpace: "normal", maxWidth: 360 }}>{d.sonuc}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card.Body>
    </Card>
  );
};
