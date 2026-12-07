import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Badge, Button, ButtonGroup, Card, Col, Form, Modal, Row, Spinner } from "react-bootstrap";
import {
  IconCheck, IconCopy, IconCrop, IconDeviceFloppy, IconExternalLink, IconEye, IconFileTypePdf, IconPhoto, IconPhotoOff, IconPhotoPlus, IconQrcode,
  IconRefresh, IconSearch, IconToolsKitchen2, IconTrash, IconDownload, IconWand, IconStar, IconStarFilled, IconArrowUp, IconArrowDown, IconListNumbers,
} from "@tabler/icons-react";
import QRCode from "qrcode";
import { useToast } from "../../context/ToastContext";
import { AdisyonService, BolgeTanim } from "../../services/adisyonService";
import { QrMenuDurumu, QrMenuGrubu, QrMenuService, QrMenuUrunu, QrmGorunum } from "../../services/qrMenuService";
import { resimKucult } from "../../utils/resimKucult";
import { UrunResimKirpModal } from "../../components/urunResim/UrunResimKirpModal";
import { kaynakDosyaHatasi } from "../../utils/urunResimKirp";
import {
  QRM_BASLIK_AZAMI, QRM_NOT_AZAMI, QRM_RENKLER, QRM_RENK_ADLARI, acikTon, aramaMetni, basHarf, menuAdresi, paraYazisi,
} from "../../../Backend/src/services/adisyon/qrMenuKural";

/**
 * Restorant › Ayarlar › QR Menü (docs/TICARI_ADISYON_YOL_HARITASI.md §13 QM2, QM4, QM5, QM8): yayın, başlık, not, fiyat bölgesi, renk,
 * logo; QR kodu, önizleme, bağlantı, QR PNG, QR afişi PDF, menü PDF; ürün görselleri ve menüde gösterme. Ayrı kaydedilir.
 */
const MENU_RESIM_PIKSEL = 1000;
const MENU_RESIM_KALITE = 0.82;
/** Bu boyuttan büyük görsel menüyü yavaşlatır: "Küçült" önerilir */
const BUYUK_RESIM_BAYT = 600_000;

type Form = { acik: boolean; baslik: string; not: string; bolgeId: string; renk: string; gorunum: QrmGorunum };
const formdan = (d: QrMenuDurumu): Form => ({ acik: d.ayar.acik, baslik: d.ayar.baslik, not: d.ayar.not, bolgeId: d.ayar.bolgeId ? String(d.ayar.bolgeId) : "", renk: d.ayar.renk, gorunum: d.ayar.gorunum || "liste" });
const ayni = (a: Form, b: Form) => a.acik === b.acik && a.baslik.trim() === b.baslik.trim() && a.not.trim() === b.not.trim() && a.bolgeId === b.bolgeId && a.renk === b.renk && a.gorunum === b.gorunum;

/** Görünüm seçeneğinin küçük çizimi (liste: satır + sağda görsel; kart: 2×2 görsel) */
const GorunumCizimi: React.FC<{ tur: QrmGorunum; renk: string }> = ({ tur, renk }) => (
  <div style={{ width: 46, height: 46, borderRadius: 8, background: "#faf7f2", border: "1px solid #e7e0d5", padding: 5, display: "grid", gap: 3, gridTemplateColumns: tur === "kart" ? "1fr 1fr" : "1fr", flex: "0 0 auto" }} aria-hidden>
    {tur === "kart"
      ? [0, 1, 2, 3].map((i) => <div key={i} style={{ background: acikTon(renk, 0.35), borderRadius: 3 }} />)
      : [0, 1, 2].map((i) => <div key={i} style={{ display: "flex", gap: 3, alignItems: "center" }}><div style={{ flex: 1, height: 3, background: "#cbbfae", borderRadius: 2 }} /><div style={{ width: 9, height: 9, background: acikTon(renk, 0.45), borderRadius: 2 }} /></div>)}
  </div>
);
const yerelMusteriNo = () => { try { return localStorage.getItem("kuyumcu_erp_musteri_no") || null; } catch { return null; } };
const dosyaSec = (kabul = "image/png,image/jpeg,image/webp"): Promise<File | null> =>
  new Promise((tamam) => {
    const i = document.createElement("input");
    i.type = "file"; i.accept = kabul;
    i.onchange = () => tamam(i.files?.[0] || null);
    i.click();
  });
const blobDataUrl = (b: Blob): Promise<string> => new Promise((tamam, hata) => { const r = new FileReader(); r.onload = () => tamam(String(r.result)); r.onerror = () => hata(new Error("Görsel okunamadı.")); r.readAsDataURL(b); });
const kb = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

export const QrMenuAyarKarti: React.FC = () => {
  const { showSuccess, showError } = useToast();
  const [durum, setDurum] = useState<QrMenuDurumu | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [bolgeler, setBolgeler] = useState<BolgeTanim[]>([]);
  const [urunler, setUrunler] = useState<QrMenuUrunu[] | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const [kapak, setKapak] = useState<string | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState<string | null>(null);
  const [onizleme, setOnizleme] = useState(false);
  const [urunPenceresi, setUrunPenceresi] = useState(false);
  const [siraPenceresi, setSiraPenceresi] = useState(false);
  const [kopyalandi, setKopyalandi] = useState(false);

  const doldur = (d: QrMenuDurumu) => { setDurum(d); setForm(formdan(d)); };
  const urunleriOku = useCallback(() => QrMenuService.urunler().then(setUrunler).catch(() => setUrunler([])), []);
  useEffect(() => {
    QrMenuService.durum().then(doldur).catch((e) => setHata(e?.message || "QR menü ayarları alınamadı."));
    AdisyonService.bolgeler().then((l) => setBolgeler(l || [])).catch(() => setBolgeler([]));
    void urunleriOku();
  }, [urunleriOku]);

  const musteriNo = durum?.musteriNo || yerelMusteriNo();
  const adres = durum && musteriNo ? menuAdresi(window.location.origin, musteriNo, durum.ayar.anahtar) : null;
  const onizlemeAdresi = durum ? `/menu?${musteriNo ? `m=${encodeURIComponent(musteriNo)}&k=${encodeURIComponent(durum.ayar.anahtar)}&` : ""}onizleme=1` : "";
  const degisti = !!(durum && form && !ayni(form, formdan(durum)));

  useEffect(() => {
    if (!adres) { setQr(null); return; }
    QRCode.toDataURL(adres, { margin: 1, width: 360, errorCorrectionLevel: "M", color: { dark: "#111827", light: "#ffffff" } }).then(setQr).catch(() => setQr(null));
  }, [adres]);
  useEffect(() => {
    const v = durum?.ayar.logo;
    if (!v) { setLogo(null); return; }
    QrMenuService.logoBlob(v).then(setLogo).catch(() => setLogo(null));
  }, [durum?.ayar.logo]);
  useEffect(() => {
    const v = durum?.ayar.kapak;
    if (!v) { setKapak(null); return; }
    QrMenuService.kapakBlob(v).then(setKapak).catch(() => setKapak(null));
  }, [durum?.ayar.kapak]);

  const ozet = useMemo(() => {
    const l = urunler || [];
    const gorunen = l.filter((u) => !u.gizli && u.fiyat !== null);
    return { toplam: l.length, gorunen: gorunen.length, gorselsiz: gorunen.filter((u) => !u.resim).length, gizli: l.filter((u) => u.gizli).length, one: gorunen.filter((u) => u.one).length };
  }, [urunler]);

  const isle = async (ad: string, f: () => Promise<void>) => {
    if (mesgul) return;
    setMesgul(ad);
    try { await f(); } catch (e: any) { showError(e?.message || "İşlem yapılamadı."); } finally { setMesgul(null); }
  };
  const kaydet = async (sessiz = false) => {
    if (!form) return;
    const d = await QrMenuService.kaydet({ acik: form.acik, baslik: form.baslik, not: form.not, bolgeId: form.bolgeId ? Number(form.bolgeId) : null, renk: form.renk, gorunum: form.gorunum });
    doldur(d);
    if (!sessiz) showSuccess(d.ayar.acik ? "QR menü kaydedildi ve yayında." : "QR menü kaydedildi (yayında değil).");
  };
  /** Önizleme / PDF kayıtlı ayarları gösterir: kaydedilmemiş değişiklik varsa önce kaydedilir */
  const kayitliyla = async (f: () => Promise<void> | void) => { if (degisti) await kaydet(true); await f(); };
  const kopyala = async () => {
    if (!adres) return;
    try { await navigator.clipboard.writeText(adres); } catch { const t = document.createElement("textarea"); t.value = adres; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); }
    setKopyalandi(true); setTimeout(() => setKopyalandi(false), 1800);
  };
  const pngIndir = async () => {
    if (!adres) return;
    const url = await QRCode.toDataURL(adres, { margin: 2, width: 1024, errorCorrectionLevel: "M", color: { dark: "#111827", light: "#ffffff" } });
    const a = document.createElement("a"); a.href = url; a.download = "QR-Menu.png"; document.body.appendChild(a); a.click(); a.remove();
  };
  const logoSec = async () => {
    const f = await dosyaSec();
    if (!f) return;
    await isle("logo", async () => { doldur(await QrMenuService.logoYaz(await resimKucult(f, 600, 0.9))); showSuccess("Logo kaydedildi."); });
  };
  const kapakSec = async () => {
    const f = await dosyaSec();
    if (!f) return;
    await isle("kapak", async () => { doldur(await QrMenuService.kapakYaz(await resimKucult(f, 1600, 0.85))); showSuccess("Kapak fotoğrafı kaydedildi."); });
  };

  if (hata) return <Card className="border shadow-xs"><Card.Header className="bg-light py-2 fw-bold small">QR Menü</Card.Header><Card.Body><Alert variant="danger" className="py-2 mb-0">{hata}</Alert></Card.Body></Card>;
  if (!durum || !form) return <Card className="border shadow-xs"><Card.Header className="bg-light py-2 fw-bold small">QR Menü</Card.Header><Card.Body><Spinner size="sm" /></Card.Body></Card>;

  const set = (p: Partial<Form>) => setForm({ ...form, ...p });
  return (
    <Card className="border shadow-xs" data-qr-menu-karti>
      <Card.Header className="bg-light py-2 small d-flex align-items-center gap-2">
        <IconQrcode size={17} className="text-secondary" />
        <span className="fw-bold">QR Menü</span>
        <Badge bg={durum.ayar.acik ? "success" : "secondary"} className="fw-semibold">{durum.ayar.acik ? "Yayında" : "Yayında değil"}</Badge>
        <span className="text-muted ms-auto d-none d-md-inline">Misafir masadaki ya da girişteki QR'ı okutup fiyatlı, görselli menüyü görür; sipariş vermez.</span>
      </Card.Header>
      <Card.Body>
        <Row className="g-4">
          <Col lg={7}>
            <div className="d-flex align-items-start gap-3 p-3 rounded-3 mb-3" style={{ background: form.acik ? "#ecfdf5" : "#f8fafc", border: `1px solid ${form.acik ? "#a7f3d0" : "#e2e8f0"}` }}>
              <Form.Check type="switch" id="qrm-acik" className="mt-1" style={{ transform: "scale(1.25)", transformOrigin: "left top" }} checked={form.acik} onChange={(e) => set({ acik: e.target.checked })} aria-label="QR menüyü yayınla" />
              <label htmlFor="qrm-acik" className="flex-fill" style={{ cursor: "pointer" }}>
                <div className="fw-bold">QR menüyü yayınla</div>
                <div className="small text-muted">{form.acik ? "Açık: QR'ı okutan herkes menüyü görür." : "Kapalı: QR okutulunca \"Menü şu an yayında değil\" yazar. Önizlemeyi yalnız siz görürsünüz."}</div>
              </label>
            </div>
            <Row className="g-3">
              <Col md={7}>
                <Form.Label className="small fw-bold mb-1">Menü başlığı</Form.Label>
                <Form.Control size="sm" aria-label="Menü başlığı" maxLength={QRM_BASLIK_AZAMI} placeholder={durum.varsayilanBaslik} value={form.baslik} onChange={(e) => set({ baslik: e.target.value })} />
                <Form.Text>Boş bırakılırsa firma adı: <b>{durum.varsayilanBaslik}</b></Form.Text>
              </Col>
              <Col md={5}>
                <Form.Label className="small fw-bold mb-1">Fiyatlar</Form.Label>
                {/* §15 RD24: bölge fiyat listesi kalktı; menüde stok kartındaki masa fiyatı (KDV dahil) görünür */}
                <div className="small text-muted">Stok kartındaki masa fiyatı (KDV dahil). Menüde yalnız "Masada satılır" işaretli ürünler görünür.</div>
              </Col>
              <Col xs={12}>
                <Form.Label className="small fw-bold mb-1">Alt not</Form.Label>
                <Form.Control size="sm" aria-label="Alt not" maxLength={QRM_NOT_AZAMI} value={form.not} placeholder="Ör. Fiyatlarımıza KDV dahildir. Wi-Fi: Kafe2026" onChange={(e) => set({ not: e.target.value })} />
              </Col>
              <Col md={7}>
                <Form.Label className="small fw-bold mb-1 d-block">Tema rengi</Form.Label>
                <div className="d-flex gap-2 flex-wrap" role="radiogroup" aria-label="Tema rengi">
                  {QRM_RENKLER.map((r) => (
                    <button key={r} type="button" role="radio" aria-checked={form.renk === r} title={QRM_RENK_ADLARI[r]} aria-label={QRM_RENK_ADLARI[r]} onClick={() => set({ renk: r })}
                      style={{ width: 34, height: 34, borderRadius: 999, background: r, border: form.renk === r ? "3px solid #fff" : "3px solid transparent", boxShadow: form.renk === r ? `0 0 0 2px ${r}` : "0 0 0 1px #e5e7eb", display: "grid", placeItems: "center", color: "#fff", cursor: "pointer" }}>
                      {form.renk === r && <IconCheck size={16} stroke={3} />}
                    </button>
                  ))}
                </div>
              </Col>
              <Col md={5}>
                <Form.Label className="small fw-bold mb-1 d-block">Logo</Form.Label>
                <div className="d-flex align-items-center gap-2">
                  <div style={{ width: 46, height: 46, borderRadius: 12, border: "1px solid #e5e7eb", background: logo ? "#fff" : acikTon(form.renk, 0.1), display: "grid", placeItems: "center", overflow: "hidden", flex: "0 0 auto" }}>
                    {logo ? <img src={logo} alt="Logo" style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : <IconToolsKitchen2 size={20} color={form.renk} />}
                  </div>
                  <Button size="sm" variant="outline-secondary" disabled={!!mesgul} onClick={() => void logoSec()}>{mesgul === "logo" ? <Spinner size="sm" /> : logo ? "Değiştir" : "Logo seç"}</Button>
                  {logo && <Button size="sm" variant="link" className="text-danger px-1" disabled={!!mesgul} onClick={() => void isle("logo", async () => { doldur(await QrMenuService.logoYaz(null)); showSuccess("Logo kaldırıldı."); })}>Kaldır</Button>}
                </div>
              </Col>
              <Col md={7}>
                <Form.Label className="small fw-bold mb-1 d-block">Görünüm</Form.Label>
                <div className="d-flex gap-2 flex-wrap" role="radiogroup" aria-label="Menü görünümü">
                  {([["liste", "Liste", "Tek sütun, görsel sağda · önerilen"], ["kart", "Kartlar", "İki sütun, büyük görsel"]] as [QrmGorunum, string, string][]).map(([v, ad, acik]) => (
                    <button key={v} type="button" role="radio" aria-checked={form.gorunum === v} onClick={() => set({ gorunum: v })}
                      className="d-flex align-items-center gap-2 text-start bg-white rounded-3 px-2 py-1" style={{ border: `2px solid ${form.gorunum === v ? form.renk : "#e5e7eb"}`, cursor: "pointer", minWidth: 190 }}>
                      <GorunumCizimi tur={v} renk={form.renk} />
                      <span><span className="d-block fw-semibold small">{ad}</span><span className="d-block text-muted" style={{ fontSize: 11 }}>{acik}</span></span>
                    </button>
                  ))}
                </div>
              </Col>
              <Col md={5}>
                <Form.Label className="small fw-bold mb-1 d-block">Kapak fotoğrafı</Form.Label>
                <div className="d-flex align-items-center gap-2">
                  <div style={{ width: 82, height: 46, borderRadius: 8, border: "1px solid #e5e7eb", background: kapak ? "#000" : acikTon(form.renk, 0.1), display: "grid", placeItems: "center", overflow: "hidden", flex: "0 0 auto" }}>
                    {kapak ? <img src={kapak} alt="Kapak" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <IconPhoto size={18} color={form.renk} />}
                  </div>
                  <Button size="sm" variant="outline-secondary" disabled={!!mesgul} onClick={() => void kapakSec()}>{mesgul === "kapak" ? <Spinner size="sm" /> : kapak ? "Değiştir" : "Kapak seç"}</Button>
                  {kapak && <Button size="sm" variant="link" className="text-danger px-1" disabled={!!mesgul} onClick={() => void isle("kapak", async () => { doldur(await QrMenuService.kapakYaz(null)); showSuccess("Kapak fotoğrafı kaldırıldı."); })}>Kaldır</Button>}
                </div>
                <Form.Text>Menünün en üstünde, adın arkasında görünür (yatay fotoğraf).</Form.Text>
              </Col>
            </Row>
            <div className="d-flex align-items-center gap-2 mt-4">
              <Button variant="success" size="sm" disabled={!!mesgul || !degisti} onClick={() => void isle("kaydet", () => kaydet())}>
                {mesgul === "kaydet" ? <Spinner size="sm" className="me-1" /> : <IconDeviceFloppy size={16} className="me-1" />}QR menüyü kaydet
              </Button>
              {degisti ? <span className="small text-warning-emphasis">Kaydedilmemiş değişiklik var</span> : <span className="small text-muted"><IconCheck size={14} className="me-1" />Kayıtlı</span>}
            </div>
          </Col>

          <Col lg={5}>
            <div className="rounded-4 p-3 h-100 d-flex flex-column" style={{ background: acikTon(durum.ayar.renk, 0.07), border: `1px solid ${acikTon(durum.ayar.renk, 0.2)}` }}>
              <div className="d-flex gap-3 align-items-center">
                <div className="bg-white rounded-3 p-2 shadow-sm" style={{ width: 132, height: 132, flex: "0 0 auto", display: "grid", placeItems: "center" }}>
                  {qr ? <img src={qr} alt="QR menü kodu" style={{ width: 116, height: 116 }} /> : <IconQrcode size={48} className="text-muted" />}
                </div>
                <div className="flex-fill" style={{ minWidth: 0 }}>
                  <div className="fw-bold mb-1">Menünüzün QR kodu</div>
                  <div className="small text-muted mb-2">Masaya, kapıya ya da vitrine koyun. Kod değişmez; menüyü güncelledikçe misafir hep son hâlini görür.</div>
                  {adres ? (
                    <button type="button" onClick={() => void kopyala()} className="btn btn-sm btn-light border w-100 text-start text-truncate" title={adres} style={{ fontSize: 11.5 }}>
                      {kopyalandi ? <><IconCheck size={14} className="text-success me-1" />Bağlantı kopyalandı</> : <><IconCopy size={14} className="me-1" />{adres.replace(/^https?:\/\//, "")}</>}
                    </button>
                  ) : <Alert variant="warning" className="py-1 px-2 small mb-0">Müşteri no bulunamadı; QR adresi kurulamıyor.</Alert>}
                </div>
              </div>
              <Button variant="primary" className="w-100 mt-3 fw-semibold" style={{ background: durum.ayar.renk, borderColor: durum.ayar.renk }} disabled={!!mesgul}
                onClick={() => void isle("onizleme", () => kayitliyla(() => setOnizleme(true)))}>
                {mesgul === "onizleme" ? <Spinner size="sm" className="me-1" /> : <IconEye size={18} className="me-1" />}QR menüyü gör
              </Button>
              <div className="d-grid gap-2 mt-2" style={{ gridTemplateColumns: "1fr 1fr" }}>
                <Button size="sm" variant="light" className="border" disabled={!adres} onClick={() => void pngIndir()}><IconDownload size={15} className="me-1" />QR kodu (PNG)</Button>
                <Button size="sm" variant="light" className="border" disabled={!adres || !!mesgul} onClick={() => void isle("afis", () => kayitliyla(() => QrMenuService.afisPdf(window.location.origin, musteriNo)))}>
                  {mesgul === "afis" ? <Spinner size="sm" className="me-1" /> : <IconFileTypePdf size={15} className="me-1 text-danger" />}QR afişi (PDF)
                </Button>
                <Button size="sm" variant="light" className="border" disabled={!!mesgul} onClick={() => void isle("pdf", () => kayitliyla(() => QrMenuService.menuPdf(window.location.origin, musteriNo)))}>
                  {mesgul === "pdf" ? <Spinner size="sm" className="me-1" /> : <IconFileTypePdf size={15} className="me-1 text-danger" />}Menü (PDF)
                </Button>
                <Button size="sm" variant="light" className="border" disabled={!adres} onClick={() => void kopyala()}><IconCopy size={15} className="me-1" />Bağlantıyı kopyala</Button>
              </div>
              <Button variant="outline-dark" size="sm" className="w-100 mt-3 d-flex align-items-center justify-content-center gap-2 flex-wrap" onClick={() => setUrunPenceresi(true)}>
                <IconPhoto size={16} />Ürünler ve görseller
                {urunler && <span className="small text-muted">· {ozet.gorunen} menüde{ozet.gorselsiz ? ` · ${ozet.gorselsiz} görselsiz` : ""}{ozet.one ? ` · ${ozet.one} öne çıkan` : ""}{ozet.gizli ? ` · ${ozet.gizli} gizli` : ""}</span>}
              </Button>
              <Button variant="outline-secondary" size="sm" className="w-100 mt-2 d-flex align-items-center justify-content-center gap-2" onClick={() => setSiraPenceresi(true)}>
                <IconListNumbers size={16} />Grup sırası
              </Button>
              <div className="mt-auto pt-3 text-end">
                <Button size="sm" variant="link" className="text-danger p-0 small" disabled={!!mesgul}
                  onClick={() => { if (window.confirm("Bağlantı yenilenirse basılı QR kodları ve afişler artık çalışmaz; yenilerini basmanız gerekir. Devam edilsin mi?")) void isle("anahtar", async () => { doldur(await QrMenuService.anahtarYenile()); showSuccess("Yeni bağlantı oluşturuldu. QR kodunu yeniden basın."); }); }}>
                  <IconRefresh size={13} className="me-1" />Bağlantıyı yenile
                </Button>
              </div>
            </div>
          </Col>
        </Row>
      </Card.Body>

      <OnizlemePenceresi show={onizleme} kapat={() => setOnizleme(false)} adres={onizlemeAdresi} disAdres={adres} yayinda={durum.ayar.acik} />
      <UrunlerPenceresi show={urunPenceresi} kapat={() => { setUrunPenceresi(false); void urunleriOku(); }} urunler={urunler} setUrunler={setUrunler} renk={durum.ayar.renk} />
      <GrupSirasiPenceresi show={siraPenceresi} kapat={() => { setSiraPenceresi(false); void urunleriOku(); }} renk={durum.ayar.renk} />
    </Card>
  );
};

/** Grup sırası (QM15): yukarı / aşağı oklarıyla; kaydedilince menü ve PDF bu sırayla */
const GrupSirasiPenceresi: React.FC<{ show: boolean; kapat: () => void; renk: string }> = ({ show, kapat, renk }) => {
  const { showSuccess, showError } = useToast();
  const [l, setL] = useState<QrMenuGrubu[] | null>(null);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  useEffect(() => { if (show) { setL(null); QrMenuService.gruplar().then(setL).catch((e) => { showError(e?.message || "Gruplar alınamadı."); setL([]); }); } }, [show, showError]);
  const tasi = (i: number, yon: -1 | 1) => setL((x) => { if (!x) return x; const j = i + yon; if (j < 0 || j >= x.length) return x; const n = [...x]; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const kaydet = async () => {
    if (!l) return;
    setKaydediliyor(true);
    try { setL(await QrMenuService.grupSirasi(l.map((g) => g.stokGrupId))); showSuccess("Grup sırası kaydedildi."); kapat(); }
    catch (e: any) { showError(e?.message || "Kaydedilemedi."); }
    finally { setKaydediliyor(false); }
  };
  return (
    <Modal show={show} onHide={kapat} centered>
      <Modal.Header closeButton className="py-2"><Modal.Title className="fs-6 fw-bold">Grup sırası</Modal.Title></Modal.Header>
      <Modal.Body>
        <div className="small text-muted mb-2">Menüde gruplar bu sırayla görünür. Misafirin önce görmesini istediğinizi (ör. Başlangıçlar) üste alın.</div>
        {!l ? <Spinner size="sm" /> : !l.length ? <div className="text-muted small">Menüde grup yok.</div> : (
          <ol className="list-unstyled mb-0 d-flex flex-column gap-2">
            {l.map((g, i) => (
              <li key={String(g.stokGrupId)} className="d-flex align-items-center gap-2 border rounded-3 px-2 py-2 bg-white" data-grup={g.ad}>
                <span className="fw-bold text-center" style={{ width: 26, color: renk }}>{i + 1}</span>
                <span className="flex-fill fw-semibold">{g.ad} <span className="text-muted small fw-normal">· {g.urunSayisi} ürün</span></span>
                <Button size="sm" variant="light" className="border py-0 px-1" aria-label={`${g.ad} yukarı`} disabled={i === 0} onClick={() => tasi(i, -1)}><IconArrowUp size={16} /></Button>
                <Button size="sm" variant="light" className="border py-0 px-1" aria-label={`${g.ad} aşağı`} disabled={i === l.length - 1} onClick={() => tasi(i, 1)}><IconArrowDown size={16} /></Button>
              </li>
            ))}
          </ol>
        )}
      </Modal.Body>
      <Modal.Footer className="py-2">
        <Button size="sm" variant="secondary" onClick={kapat}>Vazgeç</Button>
        <Button size="sm" variant="success" disabled={!l?.length || kaydediliyor} onClick={() => void kaydet()}>{kaydediliyor ? <Spinner size="sm" className="me-1" /> : <IconDeviceFloppy size={15} className="me-1" />}Kaydet</Button>
      </Modal.Footer>
    </Modal>
  );
};

/** Telefon çerçevesinde canlı önizleme (personel oturumuyla; yayında olmasa da) */
const OnizlemePenceresi: React.FC<{ show: boolean; kapat: () => void; adres: string; disAdres: string | null; yayinda: boolean }> = ({ show, kapat, adres, disAdres, yayinda }) => {
  const [anahtar, setAnahtar] = useState(0);
  return (
    <Modal show={show} onHide={kapat} size="lg" centered>
      <Modal.Header closeButton className="py-2"><Modal.Title className="fs-6 fw-bold">QR menü önizlemesi</Modal.Title></Modal.Header>
      <Modal.Body className="d-flex flex-column flex-md-row gap-4 align-items-center justify-content-center" style={{ background: "#f1f5f9" }}>
        <div style={{ width: 360, height: "min(740px, 74vh)", borderRadius: 40, border: "12px solid #111827", boxShadow: "0 20px 50px rgba(15,23,42,.35)", overflow: "hidden", background: "#111827", flex: "0 0 auto", position: "relative", paddingTop: 22, boxSizing: "border-box" }}>
          {/* Çentik: sayfa çentiğin altından başlar (önizleme şeridini kapatmasın) */}
          <div style={{ position: "absolute", top: 4, left: "50%", transform: "translateX(-50%)", width: 84, height: 14, borderRadius: 10, background: "#000", zIndex: 2 }} />
          {show && <iframe key={anahtar} title="QR menü önizlemesi" src={adres} style={{ width: "100%", height: "100%", border: 0, background: "#faf7f2", borderRadius: "0 0 28px 28px", display: "block" }} />}
        </div>
        <div style={{ maxWidth: 260 }}>
          <Badge bg={yayinda ? "success" : "secondary"} className="mb-2">{yayinda ? "Yayında" : "Yayında değil"}</Badge>
          <div className="small text-muted mb-3">{yayinda ? "Misafirler QR'ı okutunca tam olarak bunu görür." : "Misafirler henüz göremez. Yayınlamak için \"QR menüyü yayınla\"yı açıp kaydedin."}</div>
          <div className="d-grid gap-2">
            <Button size="sm" variant="outline-secondary" onClick={() => setAnahtar((x) => x + 1)}><IconRefresh size={15} className="me-1" />Yenile</Button>
            <Button size="sm" variant="outline-primary" onClick={() => window.open(adres, "_blank", "noopener")}><IconExternalLink size={15} className="me-1" />Yeni sekmede aç</Button>
          </div>
          {disAdres && <div className="small text-muted mt-3" style={{ wordBreak: "break-all", fontSize: 11 }}>{disAdres}</div>}
        </div>
      </Modal.Body>
    </Modal>
  );
};

/** Ürün küçük resmi (personel ucu; aynı sürüm bir kez indirilir) */
const Kucuk: React.FC<{ u: QrMenuUrunu; renk: string }> = ({ u, renk }) => {
  const [a, setA] = useState<string | null>(null);
  useEffect(() => {
    setA(null);
    if (!u.resim) return;
    let iptal = false;
    QrMenuService.resimBlob(u.stokKartId, u.resim).then((x) => { if (!iptal) setA(x); }).catch(() => undefined);
    return () => { iptal = true; };
  }, [u.stokKartId, u.resim]);
  if (u.resim && a) return <img src={a} alt={u.ad} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />;
  return <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", background: acikTon(renk, 0.1), color: acikTon(renk, 0.5), fontFamily: "Georgia,serif", fontWeight: 700, fontSize: 34 }}>{u.resim ? <Spinner size="sm" /> : basHarf(u.ad)}</div>;
};

type Suzgec = "tumu" | "gorselsiz" | "one" | "gizli" | "buyuk";

const UrunlerPenceresi: React.FC<{ show: boolean; kapat: () => void; urunler: QrMenuUrunu[] | null; setUrunler: React.Dispatch<React.SetStateAction<QrMenuUrunu[] | null>>; renk: string }> = ({ show, kapat, urunler, setUrunler, renk }) => {
  const { showSuccess, showError } = useToast();
  const [ara, setAra] = useState("");
  const [grup, setGrup] = useState("");
  const [suzgec, setSuzgec] = useState<Suzgec>("tumu");
  const [isliyor, setIsliyor] = useState<Set<number>>(new Set());
  const [toplu, setToplu] = useState<string | null>(null);
  const durdur = useRef(false);

  const guncelle = (id: number, p: Partial<QrMenuUrunu>) => setUrunler((l) => (l || []).map((x) => (x.stokKartId === id ? { ...x, ...p } : x)));
  const isaretle = (id: number, v: boolean) => setIsliyor((s) => { const n = new Set(s); if (v) n.add(id); else n.delete(id); return n; });
  const resimYaz = async (u: QrMenuUrunu, veri: string | null) => {
    const r = await QrMenuService.urunResmi(u.stokKartId, veri);
    guncelle(u.stokKartId, { resim: r.resim, resimBayt: veri ? Math.floor(((veri.split(",")[1] || "").length * 3) / 4) : 0 });
  };
  // §17 İ1 (S22–S23): seçilen görsel kırpma penceresinde açılır (4:3, sürükle / büyüt); kırpılan 1000×750 görsel kaydedilir
  const [kirp, setKirp] = useState<{ u: QrMenuUrunu; kaynak: string } | null>(null);
  const gorselSec = async (u: QrMenuUrunu) => {
    const f = await dosyaSec("image/png,image/jpeg,image/webp,image/gif,image/bmp");
    if (!f) return;
    const h = kaynakDosyaHatasi(f.type, f.size);
    if (h) { showError(h); return; }
    try { setKirp({ u, kaynak: await blobDataUrl(f) }); } catch (e: any) { showError(e?.message || "Dosya okunamadı."); }
  };
  /** Var olan görseli yeniden kırp / konumla */
  const gorselKirp = async (u: QrMenuUrunu) => {
    if (!u.resim) return;
    isaretle(u.stokKartId, true);
    try { setKirp({ u, kaynak: await QrMenuService.resimBlob(u.stokKartId, u.resim) }); } catch (e: any) { showError(e?.message || "Görsel açılamadı."); }
    finally { isaretle(u.stokKartId, false); }
  };
  const kirpKaydet = async (url: string) => {
    if (!kirp) return;
    const u = kirp.u;
    isaretle(u.stokKartId, true);
    try { await resimYaz(u, url); showSuccess(`${u.ad}: görsel kaydedildi.`); setKirp(null); }
    finally { isaretle(u.stokKartId, false); }
  };
  const kucult = async (u: QrMenuUrunu) => {
    if (!u.resim) return;
    const blob = await (await fetch(await QrMenuService.resimBlob(u.stokKartId, u.resim))).blob();
    await resimYaz(u, await resimKucult(await blobDataUrl(blob), MENU_RESIM_PIKSEL, MENU_RESIM_KALITE));
  };
  const gizle = async (u: QrMenuUrunu, gizli: boolean) => {
    guncelle(u.stokKartId, { gizli });
    try { await QrMenuService.gizle(u.stokKartId, gizli); } catch (e: any) { guncelle(u.stokKartId, { gizli: !gizli }); showError(e?.message || "Kaydedilemedi."); }
  };
  const oneCikar = async (u: QrMenuUrunu, one: boolean) => {
    guncelle(u.stokKartId, { one });
    try { await QrMenuService.oneCikar(u.stokKartId, one); } catch (e: any) { guncelle(u.stokKartId, { one: !one }); showError(e?.message || "Kaydedilemedi."); }
  };

  const l = urunler || [];
  const gruplar = useMemo(() => [...new Set(l.map((u) => u.grup))], [l]);
  const buyukler = l.filter((u) => u.resim && u.resimBayt > BUYUK_RESIM_BAYT);
  const sorgu = aramaMetni(ara);
  const gorunen = l.filter((u) => (!grup || u.grup === grup) && (!sorgu || aramaMetni(u.ad).includes(sorgu))
    && (suzgec === "tumu" || (suzgec === "gorselsiz" && !u.resim) || (suzgec === "one" && u.one) || (suzgec === "gizli" && u.gizli) || (suzgec === "buyuk" && u.resim && u.resimBayt > BUYUK_RESIM_BAYT)));
  const tumunuKucult = async () => {
    durdur.current = false;
    let i = 0;
    for (const u of buyukler) {
      if (durdur.current) break;
      setToplu(`Küçültülüyor ${++i} / ${buyukler.length}`);
      isaretle(u.stokKartId, true);
      try { await kucult(u); } catch { /* bir görsel bozuksa öbürlerine devam */ } finally { isaretle(u.stokKartId, false); }
    }
    setToplu(null);
    showSuccess("Büyük görseller küçültüldü.");
  };

  return (
    <Modal show={show} onHide={() => { durdur.current = true; kapat(); }} size="xl" scrollable>
      <Modal.Header closeButton className="py-2">
        <Modal.Title className="fs-6 fw-bold">Ürünler ve görseller <span className="text-muted fw-normal small ms-1">· görsel, adı ve fiyatıyla menüde görünür</span></Modal.Title>
      </Modal.Header>
      <Modal.Body style={{ background: "#f8fafc" }}>
        <div className="d-flex flex-wrap gap-2 align-items-center mb-3 position-sticky top-0 py-2" style={{ zIndex: 2, background: "#f8fafc" }}>
          <div className="input-group input-group-sm" style={{ maxWidth: 260 }}>
            <span className="input-group-text bg-white"><IconSearch size={15} /></span>
            <Form.Control aria-label="Ürün ara" placeholder="Ürün ara" value={ara} onChange={(e) => setAra(e.target.value)} />
          </div>
          <Form.Select size="sm" aria-label="Grup" value={grup} onChange={(e) => setGrup(e.target.value)} style={{ maxWidth: 200 }}>
            <option value="">Bütün gruplar</option>
            {gruplar.map((g) => <option key={g} value={g}>{g}</option>)}
          </Form.Select>
          <ButtonGroup size="sm">
            {([["tumu", `Tümü (${l.length})`], ["gorselsiz", `Görselsiz (${l.filter((u) => !u.resim).length})`], ["one", `Öne çıkan (${l.filter((u) => u.one).length})`], ["gizli", `Gizli (${l.filter((u) => u.gizli).length})`], ...(buyukler.length ? [["buyuk", `Büyük görsel (${buyukler.length})`]] : [])] as [Suzgec, string][]).map(([k, ad]) => (
              <Button key={k} variant={suzgec === k ? "dark" : "outline-secondary"} onClick={() => setSuzgec(k)}>{ad}</Button>
            ))}
          </ButtonGroup>
          {buyukler.length > 0 && (
            <Button size="sm" variant="outline-warning" className="ms-auto" disabled={!!toplu} onClick={() => void tumunuKucult()} title="Telefon fotoğrafları menüyü yavaşlatır; görseller 1000 piksele küçültülür">
              {toplu ? <><Spinner size="sm" className="me-1" />{toplu}</> : <><IconWand size={15} className="me-1" />Büyük görselleri küçült ({buyukler.length})</>}
            </Button>
          )}
        </div>
        {!urunler ? <Spinner size="sm" /> : !gorunen.length ? (
          <div className="text-center text-muted py-5">{l.length ? "Bu süzgeçte ürün yok." : "Restorant menüsünde ürün yok. Ürünler Stok Kartları'ndan gelir."}</div>
        ) : (
          <div className="d-grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))" }}>
            {gorunen.map((u) => {
              const yukleniyor = isliyor.has(u.stokKartId);
              const fiyatsiz = u.fiyat === null;
              return (
                <div key={u.stokKartId} className="bg-white rounded-3 border overflow-hidden d-flex flex-column" style={{ opacity: u.gizli || fiyatsiz ? 0.6 : 1 }} data-urun={u.ad}>
                  <button type="button" className="border-0 p-0 position-relative" style={{ aspectRatio: "4 / 3", background: "#f3f4f6" }} onClick={() => void gorselSec(u)} disabled={yukleniyor} title={u.resim ? "Görseli değiştir" : "Görsel ekle"}>
                    <Kucuk u={u} renk={renk} />
                    {yukleniyor && <div className="position-absolute top-0 start-0 w-100 h-100 d-grid" style={{ placeItems: "center", background: "rgba(255,255,255,.7)" }}><Spinner size="sm" /></div>}
                    {!u.resim && !yukleniyor && <span className="position-absolute bottom-0 start-0 m-2 badge text-bg-light border"><IconPhotoPlus size={13} className="me-1" />Görsel ekle</span>}
                    {u.resim && u.resimBayt > BUYUK_RESIM_BAYT && <span className="position-absolute top-0 start-0 m-2 badge text-bg-warning" title="Menüyü yavaşlatabilir">{kb(u.resimBayt)}</span>}
                  </button>
                  {/* Öne çıkar (QM13): yıldız; menünün başındaki şeritte ve grubunun başında */}
                  <div className="position-relative">
                    <button type="button" aria-pressed={u.one} aria-label={u.one ? `${u.ad}: öne çıkarmayı kaldır` : `${u.ad}: öne çıkar`} title={u.one ? "Öne çıkan (kaldırmak için dokunun)" : "Öne çıkar"}
                      disabled={fiyatsiz || u.gizli} onClick={() => void oneCikar(u, !u.one)}
                      className="position-absolute d-grid border-0 rounded-circle shadow-sm" style={{ right: 8, top: -40, width: 32, height: 32, placeItems: "center", background: u.one ? renk : "rgba(255,255,255,.95)", color: u.one ? "#fff" : "#57534e", cursor: "pointer" }}>
                      {u.one ? <IconStarFilled size={16} /> : <IconStar size={16} />}
                    </button>
                  </div>
                  <div className="p-2 d-flex flex-column gap-1 flex-fill">
                    <div className="fw-semibold small lh-sm" style={{ minHeight: "2.4em" }}>{u.ad}</div>
                    <div className="small text-muted d-flex justify-content-between gap-1">
                      <span className="text-truncate">{u.grup}</span>
                      <span className="fw-bold text-nowrap" style={{ color: fiyatsiz ? "#9ca3af" : renk }}>{fiyatsiz ? "Fiyat yok" : u.porsiyonlar.length ? `${u.porsiyonlar.length} porsiyon` : paraYazisi(u.fiyat!)}</span>
                    </div>
                    <div className="d-flex align-items-center justify-content-between mt-auto pt-1">
                      <Form.Check type="switch" id={`qrm-g-${u.stokKartId}`} className="small mb-0" label={u.gizli ? "Gizli" : "Menüde"} checked={!u.gizli} disabled={fiyatsiz} onChange={(e) => void gizle(u, !e.target.checked)} />
                      <div className="d-flex gap-1">
                        <Button size="sm" variant="outline-secondary" className="py-0 px-1" title={u.resim ? "Görseli değiştir" : "Görsel ekle"} disabled={yukleniyor} onClick={() => void gorselSec(u)}><IconPhotoPlus size={15} /></Button>
                        {u.resim && <Button size="sm" variant="outline-secondary" className="py-0 px-1" title="Görseli kırp / yeniden konumla" aria-label={`${u.ad}: görseli kırp`} disabled={yukleniyor} onClick={() => void gorselKirp(u)}><IconCrop size={15} /></Button>}
                        {u.resim && <Button size="sm" variant="outline-danger" className="py-0 px-1" title="Görseli kaldır" disabled={yukleniyor}
                          onClick={() => { if (window.confirm(`${u.ad}: görsel kaldırılsın mı? (Stok kartındaki resim de kalkar.)`)) { isaretle(u.stokKartId, true); resimYaz(u, null).catch((e) => showError(e?.message || "Kaldırılamadı.")).finally(() => isaretle(u.stokKartId, false)); } }}><IconTrash size={15} /></Button>}
                      </div>
                    </div>
                    {fiyatsiz && <div className="small text-muted" style={{ fontSize: 11 }}><IconPhotoOff size={12} className="me-1" />Fiyatı olmadığı için menüde görünmez.</div>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Modal.Body>
      <Modal.Footer className="py-2 small text-muted justify-content-between">
        <span>Görsel, ürünün stok kartı resmidir; Stok Kartı penceresinde, masa ekranında ve garson telefonunda da görünür. Yüklenen görsel 4:3 kırpılır (1000×750).</span>
        <Button size="sm" variant="secondary" onClick={() => { durdur.current = true; kapat(); }}>Kapat</Button>
      </Modal.Footer>
      <UrunResimKirpModal show={!!kirp} kaynak={kirp?.kaynak ?? null} baslik={kirp ? `${kirp.u.ad}: görseli kırp` : "Görseli kırp"} onKapat={() => setKirp(null)} onKaydet={kirpKaydet} />
    </Modal>
  );
};

export default QrMenuAyarKarti;
