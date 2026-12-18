import React, { useEffect, useRef, useState } from "react";
import { Alert, Badge, Button, Col, Form, InputGroup, Modal, Row, Spinner } from "react-bootstrap";
import { IconBarcode, IconCrop, IconDeviceFloppy, IconPhoto, IconPlus, IconTrash, IconX } from "@tabler/icons-react";
import { useToast } from "../../context/ToastContext";
import { ProductDefinitionService, ProductItem } from "../../services/productDefinitionService";
import { BIRIM_SECENEKLERI, KDV_SECENEKLERI, STOK_KONTROL_SECENEKLERI, StokGrup, StokKart, StokKartGirdi, TicariService, miktarYaz } from "../../services/ticariService";
import { CariKartItem, CariService } from "../../services/cariService";
import { LookupModal } from "../../components/common/LookupModal";
import { tartiBirimi, teraziBirimi } from "../../../Backend/src/services/ticari/ticariHesap";
import { StokKartSecici } from "./StokKartSecici";
import { useSayfaErisimi } from "../../hooks/useSayfaErisimi";
import { useKaydedilmemisCikis } from "../../hooks/useKaydedilmemisCikis";
import { miktarOku, paraOku } from "../../utils/sayiGirisi";
import { MASA_FIYAT, kasaFiyatiKdvDahil, masaAlanlariDenetle, masaPorsiyonFiyati, porsiyonKasaDegeri } from "../../../Backend/src/services/adisyon/masaFiyat";
import { UrunResimKirpModal, dosyadanKaynak } from "../../components/urunResim/UrunResimKirpModal";
import { kaynakDosyaHatasi } from "../../utils/urunResimKirp";

interface Props {
  show: boolean;
  /** Düzeltilecek kartın kimliği; yoksa yeni kart */
  stokKartId?: number | null;
  /** Yeni kartta önceden doldurulacak barkod / ad (satış fişinde bulunamayan barkod) */
  onBarkod?: string;
  onAd?: string;
  onHide: () => void;
  onSaved: (kart: StokKart) => void;
}

const bos: StokKartGirdi = { ad: "", kod: "", birim: "Adet", kdvOrani: 20, satisFiyati: "", fiyatKdvDahil: true, paraId: null, alisFiyati: "", enAzStok: "", aktif: true, aciklama: "", barkodlar: [], stokGrupId: null, stokKontrol: "", teraziKodu: "", teraziUrunu: false, teraziFiyatTuru: 0, teraziFiyati: "", sktTakibi: false, receteli: false, adisyonKdvOrani: "" };
/** Reçete satırı (TA18): malzeme + 1 birim ürün için miktar; maliyet tahmini için malzemenin son alışı */
type ReceteSatir = { malzemeKartId: number; kod: string; ad: string; birim: string; miktar: string; alis: number | null };

const metin = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v).replace(".", ","));
/** Para kutusu: 1250.5 → "1.250,50" (ekranın para yazımı; paraOku aynen okur) */
const paraMetni = (v: number | null | undefined) => (v === null || v === undefined ? "" : v.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** Stok kartı ekleme / düzeltme penceresi (T5). Yalnız ürün adı zorunlu; kod boşsa otomatik verilir. */
export const StokKartModal: React.FC<Props> = ({ show, stokKartId, onBarkod, onAd, onHide, onSaved }) => {
  const { showSuccess, showError } = useToast();
  const [g, setG] = useState<StokKartGirdi>(bos);
  const [kart, setKart] = useState<StokKart | null>(null);
  const [gruplar, setGruplar] = useState<StokGrup[]>([]);
  const [paralar, setParalar] = useState<ProductItem[]>([]);
  const [barkod, setBarkod] = useState("");
  const [yeniGrup, setYeniGrup] = useState<string | null>(null);
  const [resim, setResim] = useState<string | null | undefined>(undefined);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const adRef = useRef<HTMLInputElement | null>(null);
  // İş 11: tanımlı fiyat listelerindeki fiyatlar (metin) ve tedarikçi
  const [listeFiyatlari, setListeFiyatlari] = useState<{ fiyatListesiId: number; ad: string; fiyat: string }[]>([]);
  const [tedarikci, setTedarikci] = useState<{ id: number; ad: string } | null>(null);
  const [cariSecici, setCariSecici] = useState(false);
  const [cariler, setCariler] = useState<CariKartItem[] | null>(null);
  // TA5: ek birimler (Koli = 12 Adet); metin olarak tutulur
  const [birimler, setBirimler] = useState<{ birim: string; carpan: string; satisFiyati: string; barkodlar: string[]; yeniBarkod: string }[]>([]);
  const birimDegis = (i: number, d: Partial<(typeof birimler)[number]>) => setBirimler((p) => p.map((x, j) => (j === i ? { ...x, ...d } : x)));
  const [recete, setRecete] = useState<ReceteSatir[]>([]);
  const [malzemeSecici, setMalzemeSecici] = useState(false);
  // Restoran (§15 RD20–RD22): masada satılır, masa fiyatı (doğrudan / satış fiyatı + % / + TL), porsiyon gramajı ya da adedi (metin)
  const sayfaErisimi = useSayfaErisimi();
  const restoranAcik = sayfaErisimi("/adisyon/masalar");
  const [masa, setMasa] = useState<{ satilir: boolean; fiyatTuru: number; fiyatDegeri: string; porsiyon: string; porsiyonSayisi: number }>({ satilir: false, fiyatTuru: MASA_FIYAT.DOGRUDAN, fiyatDegeri: "", porsiyon: "", porsiyonSayisi: 0 });
  const [masaOnay, setMasaOnay] = useState<string | null>(null);
  // §17 İ6: açılıştaki (okunan / yeni kartta önden dolan) hâlden farklıysa pencere kapatılırken sorulur. Fiş ekranının üstünde açıldığından
  // yönlendirici sarılmaz (fiş ekranı kendi sarar; açık pencere menüyü örter); sekme kapatma / yenileme uyarılır.
  const cikis = useKaydedilmemisCikis(JSON.stringify([
    g, barkod.trim(), tedarikci?.id ?? null,
    birimler.map((b) => [b.birim, b.carpan, b.satisFiyati, b.barkodlar, b.yeniBarkod.trim()]),
    listeFiyatlari.filter((l) => l.fiyat.trim() !== "").map((l) => [l.fiyatListesiId, l.fiyat]),
    recete.map((r) => [r.malzemeKartId, r.miktar]),
    masa,
    resim === undefined ? "u" : resim === null ? "n" : `${resim.length}:${resim.slice(-40)}`,
  ]), show && !yukleniyor, { bazli: true, yonlendirici: false });
  const cikisKaydedildi = cikis.kaydedildi;
  const kapat = () => cikis.sor(onHide);
  const birimBarkodEkle = (i: number) => {
    const b = (birimler[i]?.yeniBarkod || "").trim();
    if (!b) return;
    if (/\s/.test(b)) { setHata("Barkod boşluk içeremez."); return; }
    if (birimler[i].barkodlar.includes(b)) { birimDegis(i, { yeniBarkod: "" }); return; }
    birimDegis(i, { barkodlar: [...birimler[i].barkodlar, b], yeniBarkod: "" });
  };

  useEffect(() => {
    if (!show) return;
    setHata(null); setBarkod(""); setYeniGrup(null); setResim(undefined);
    TicariService.gruplar().then(setGruplar).catch(() => setGruplar([]));
    ProductDefinitionService.getProducts().then((l) => setParalar((l || []).filter((p) => Number(p.urunTipi) === 0))).catch(() => setParalar([]));
    setTedarikci(null);
    setListeFiyatlari([]);
    setBirimler([]);
    setRecete([]);
    setMasa({ satilir: false, fiyatTuru: MASA_FIYAT.DOGRUDAN, fiyatDegeri: "", porsiyon: "", porsiyonSayisi: 0 });
    if (stokKartId) {
      setYukleniyor(true);
      TicariService.kart(stokKartId)
        .then((k) => {
          setKart(k);
          setTedarikci(k.tedarikciCariId ? { id: k.tedarikciCariId, ad: k.tedarikciAd || String(k.tedarikciCariId) } : null);
          setBirimler((k.birimler || []).map((b) => ({ birim: b.birim, carpan: metin(b.carpan), satisFiyati: metin(b.satisFiyati), barkodlar: b.barkodlar || [], yeniBarkod: "" })));
          setListeFiyatlari((k.listeFiyatlari || []).map((l) => ({ fiyatListesiId: l.fiyatListesiId, ad: l.ad, fiyat: metin(l.fiyat) })));
          setG({
            stokKartId: k.stokKartId, kod: k.kod, ad: k.ad, stokGrupId: k.stokGrupId, birim: k.birim, kdvOrani: k.kdvOrani,
            satisFiyati: metin(k.satisFiyati), fiyatKdvDahil: k.fiyatKdvDahil, paraId: k.paraId, alisFiyati: metin(k.alisFiyati),
            enAzStok: metin(k.enAzStok), aktif: k.aktif, aciklama: k.aciklama || "", barkodlar: k.barkodlar, stokKontrol: k.stokKontrol || "",
            teraziKodu: k.teraziKodu ? String(k.teraziKodu) : "",
            teraziUrunu: !!k.teraziKodu,
            teraziFiyatTuru: k.teraziFiyatTuru === 1 ? 1 : 0,
            teraziFiyati: paraMetni(k.teraziFiyati ?? null),
            sktTakibi: !!k.sktTakibi,
            receteli: !!k.receteli,
            adisyonKdvOrani: k.adisyonKdvOrani === null || k.adisyonKdvOrani === undefined ? "" : String(k.adisyonKdvOrani),
          });
          setRecete((k.recete || []).map((r) => ({ malzemeKartId: r.malzemeKartId, kod: r.kod, ad: r.ad, birim: r.birim, miktar: metin(r.miktar), alis: null })));
          // Porsiyon: Kg kartında gram olarak gösterilir (0,25 kg → 250), Gr kartında aynen, Adet kartında N
          const m = k.masa;
          const pm = m?.porsiyonMiktari ?? null;
          setMasa({ satilir: !!m?.satilir, fiyatTuru: m?.fiyatTuru || MASA_FIYAT.DOGRUDAN, fiyatDegeri: metin(m?.fiyatDegeri ?? null),
            porsiyon: pm === null ? "" : /^kg$/i.test(String(k.birim || "").trim()) ? metin(Math.round(pm * 1000 * 100) / 100) : metin(pm), porsiyonSayisi: m?.porsiyonSayisi || 0 });
          setResim(k.resim ?? null);
        })
        .catch((e) => setHata(e?.message || "Kart okunamadı."))
        .finally(() => { setYukleniyor(false); cikisKaydedildi(); });
    } else {
      setKart(null);
      setG({ ...bos, ad: onAd || "", barkodlar: onBarkod ? [onBarkod.trim()] : [] });
      setResim(null);
      TicariService.fiyatListeleri(true).then((l) => setListeFiyatlari(l.map((x) => ({ fiyatListesiId: x.fiyatListesiId, ad: x.ad, fiyat: "" })))).catch(() => undefined);
      cikisKaydedildi();
    }
    setTimeout(() => adRef.current?.focus(), 150);
  }, [show, stokKartId, onBarkod, onAd, cikisKaydedildi]);

  const alan = <K extends keyof StokKartGirdi>(k: K, v: StokKartGirdi[K]) => setG((p) => ({ ...p, [k]: v }));

  // Terazi ürünü (docs/TERAZI_ENTEGRASYON_YOL_HARITASI.md): işaret açılınca sıradaki kod gelir (kesin kod kayıtta verilir), elle de yazılır;
  // elle yazılan kod başka kartta varsa anında uyarılır ve kaydedilmez. Yeni kartta birim Kg / Gr seçilince işaret kendiliğinden açılır (K5).
  const [trzOto, setTrzOto] = useState(false);
  const [trzUyari, setTrzUyari] = useState<string | null>(null);
  const [trzDokunuldu, setTrzDokunuldu] = useState(false);
  useEffect(() => { if (show) { setTrzOto(false); setTrzUyari(null); setTrzDokunuldu(false); } }, [show, stokKartId]);
  const siradakiKoduGetir = async () => {
    try {
      const r = await TicariService.teraziSiradakiKod();
      if (!r.kod) { setTrzUyari(`Verilecek terazi kodu kalmadı (en çok ${r.sinir}); kodu elle yazın.`); return; }
      setG((p) => (p.teraziUrunu && !String(p.teraziKodu ?? "").trim() ? { ...p, teraziKodu: String(r.kod) } : p));
      setTrzOto(true);
      setTrzUyari(null);
    } catch (e: any) {
      setTrzUyari(e?.message || "Sıradaki terazi kodu alınamadı; kayıtta verilir.");
      setTrzOto(true);
    }
  };
  const teraziIsaretle = (acik: boolean, kullanici = true) => {
    if (kullanici) setTrzDokunuldu(true);
    if (acik) {
      setG((p) => ({ ...p, teraziUrunu: true }));
      if (!String(g.teraziKodu ?? "").trim()) void siradakiKoduGetir();
      return;
    }
    if (kart?.teraziKodu && !window.confirm(`Bu ürünün terazi kodu (${kart.teraziKodu}) terazide kayıtlı olabilir. Kaydedince kod kaldırılır; terazideki ürünü de silin. Devam edilsin mi?`)) return;
    setG((p) => ({ ...p, teraziUrunu: false, teraziKodu: "" }));
    setTrzOto(false);
    setTrzUyari(null);
  };
  // Yeni kartta birim Kg / Gr olunca işaret açılır, başka birime geçince kapanır (kullanıcı işarete dokunmadıysa)
  useEffect(() => {
    if (!show || stokKartId || trzDokunuldu) return;
    const tartili = !!tartiBirimi(g.birim);
    if (tartili && !g.teraziUrunu) teraziIsaretle(true, false);
    else if (!tartili && g.teraziUrunu) { setG((p) => ({ ...p, teraziUrunu: false, teraziKodu: "" })); setTrzOto(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.birim, show, stokKartId, trzDokunuldu]);
  // Elle yazılan kod: başka kartta var mı (yazarken, 400 ms sonra)
  useEffect(() => {
    if (!show || !g.teraziUrunu || trzOto) return;
    const t = String(g.teraziKodu ?? "").trim();
    if (!t) { setTrzUyari(null); return; }
    const n = Number(t);
    if (!Number.isInteger(n) || n < 1 || n > 999999) { setTrzUyari("Terazi kodu 1 ile 999999 arasında tam sayı olmalı."); return; }
    if (kart?.teraziKodu === n) { setTrzUyari(null); return; }
    let iptal = false;
    const z = setTimeout(() => {
      TicariService.teraziKodKontrol(n, stokKartId)
        .then((r) => { if (!iptal) setTrzUyari(r.kullanan ? `Terazi kodu ${n} "${r.kullanan}" kartında kullanılıyor.` : n > r.sinir ? `Terazi kodu en çok ${r.sinir} olabilir.` : null); })
        .catch(() => undefined);
    }, 400);
    return () => { iptal = true; clearTimeout(z); };
  }, [show, g.teraziUrunu, g.teraziKodu, trzOto, kart, stokKartId]);

  const barkodEkle = () => {
    const b = barkod.trim();
    if (!b) return;
    if (/\s/.test(b)) { setHata("Barkod boşluk içeremez."); return; }
    if ((g.barkodlar || []).includes(b)) { setBarkod(""); return; }
    alan("barkodlar", [...(g.barkodlar || []), b]);
    setBarkod("");
  };

  const grupEkle = async () => {
    const ad = (yeniGrup || "").trim();
    if (!ad) return;
    try {
      const yeni = await TicariService.grupKaydet({ ad });
      setGruplar(await TicariService.gruplar());
      alan("stokGrupId", yeni.stokGrupId);
      setYeniGrup(null);
    } catch (e: any) {
      setHata(e?.message || "Grup eklenemedi.");
    }
  };

  // §17 İ1 (S22–S23): seçilen resim önce kırpma penceresinde açılır (4:3, sürükle / büyüt); kart kırpılmış 1000×750 görseli saklar
  const [kirpKaynak, setKirpKaynak] = useState<string | null>(null);
  const resimSec = async (f?: File | null) => {
    if (!f) return;
    const h = kaynakDosyaHatasi(f.type, f.size);
    if (h) { setHata(h); return; }
    try { setKirpKaynak(await dosyadanKaynak(f)); } catch (e: any) { setHata(e?.message || "Dosya okunamadı."); }
  };

  // Masa alanlarının sunucuya gidecek hâli (Kg kartında gram → kg) ve hesaplanan masa porsiyon fiyatı
  const kgKart = /^kg$/i.test(String(g.birim || "").trim());
  const tartiliKart = !!tartiBirimi(g.birim);
  // Ortak sayı okuması (utils/sayiGirisi): fiyat "1.250,50" biçiminde, porsiyon gramajı / adedi miktar gibi; okunamazsa boş
  const sayiOku = (s: string, oku: (v: unknown) => number = paraOku) => { const n = oku(s); return String(s ?? "").trim() === "" || !Number.isFinite(n) ? null : n; };
  const porsiyonSayi = sayiOku(masa.porsiyon, miktarOku);
  const masaGirdisi = { satilir: masa.satilir, fiyatTuru: masa.fiyatTuru, fiyatDegeri: sayiOku(masa.fiyatDegeri), porsiyonMiktari: porsiyonSayi === null ? null : kgKart ? Math.round((porsiyonSayi / 1000) * 10000) / 10000 : porsiyonSayi };
  const kasaFiyati = kasaFiyatiKdvDahil(sayiOku(String(g.satisFiyati ?? "")), !!g.fiyatKdvDahil, g.kdvOrani);
  const masaFiyati = masaPorsiyonFiyati(kasaFiyati, { fiyatTuru: masaGirdisi.fiyatTuru, fiyatDegeri: masaGirdisi.fiyatDegeri, porsiyonMiktari: masaGirdisi.porsiyonMiktari });
  const porsiyonKasa = porsiyonKasaDegeri(kasaFiyati, masaGirdisi.porsiyonMiktari);
  const paraYaz = (n: number) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const kaydet = async (masaOnaylandi = false) => {
    if (!String(g.ad || "").trim()) { setHata("Ürün adı zorunlu."); adRef.current?.focus(); return; }
    // RD21: masada satılan üründe kaydetmeden önce hesaplanan masa fiyatı onaylatılır
    if (restoranAcik && masa.satilir && masa.porsiyonSayisi < 2 && !masaOnaylandi) {
      const d = masaAlanlariDenetle(masaGirdisi, { birim: g.birim, satisFiyati: sayiOku(String(g.satisFiyati ?? "")), fiyatKdvDahil: !!g.fiyatKdvDahil, kdvOrani: g.kdvOrani });
      if ("hata" in d) { setHata(d.hata); return; }
      setMasaOnay(`Masa fiyatı: ${paraYaz(masaFiyati || 0)} TL / porsiyon (${tartiliKart ? `${masa.porsiyon} gr` : `${masa.porsiyon || 1} adet`}). Bu fiyattan onaylıyor musunuz?`);
      return;
    }
    if (teraziBirimi(g.birim) && g.teraziUrunu && trzUyari && !trzOto) { setHata(trzUyari); return; }
    if (teraziBirimi(g.birim) && g.teraziUrunu && g.teraziFiyatTuru === 1 && !(paraOku(String(g.teraziFiyati ?? "")) > 0)) { setHata("Terazi fiyatı elle seçildi; KDV dahil terazi fiyatını yazın."); return; }
    // Kodlu kartın birimi terazi dışına (Lt, Paket…) geçti: kod sessizce kalkmasın
    if (kart?.teraziKodu && !teraziBirimi(g.birim)
      && !window.confirm(`"${g.birim}" birimi teraziyle satılmaz; kaydedince terazi kodu (${kart.teraziKodu}) kaldırılır, terazideki ürünü de silin. Devam edilsin mi?`)) return;
    setKaydediliyor(true);
    setHata(null);
    try {
      const girdi: StokKartGirdi = {
        ...g, barkodlar: [...(g.barkodlar || []), ...(barkod.trim() ? [barkod.trim()] : [])],
        tedarikciCariId: tedarikci?.id ?? null,
        // Ek birimler (TA5): satırdaki yazılmamış barkod da eklenir
        birimler: birimler.map((b) => ({ birim: b.birim.trim(), carpan: b.carpan, satisFiyati: b.satisFiyati.trim() === "" ? null : b.satisFiyati, barkodlar: [...b.barkodlar, ...(b.yeniBarkod.trim() ? [b.yeniBarkod.trim()] : [])] })),
        // Terazi ürünü yalnız Kg / Gr / Adet birimli kartta; birim değiştiyse kaldırılır. Önerilen kod boş gider: kesin kodu sunucu verir
        teraziUrunu: teraziBirimi(g.birim) ? !!g.teraziUrunu : false,
        teraziKodu: teraziBirimi(g.birim) && g.teraziUrunu ? (trzOto ? "" : String(g.teraziKodu ?? "").trim()) : null,
        teraziFiyatTuru: g.teraziFiyatTuru === 1 ? 1 : 0,
        teraziFiyati: g.teraziFiyatTuru === 1 ? String(g.teraziFiyati ?? "").trim() : null,
        listeFiyatlari: listeFiyatlari.map((l) => ({ fiyatListesiId: l.fiyatListesiId, fiyat: l.fiyat.trim() === "" ? null : l.fiyat })),
        // Reçete (TA18): reçeteli değilse boş liste gider (sunucu reçeteyi siler)
        receteli: !!g.receteli,
        recete: g.receteli ? recete.map((r) => ({ malzemeKartId: r.malzemeKartId, miktar: r.miktar })) : [],
        // Restoran alanları yalnız Restoran açık firmada gönderilir (öbürlerinde sunucu dokunmaz)
        ...(restoranAcik ? { masa: masaGirdisi } : {}),
      };
      // Resim değişmediyse gönderilmez (sunucu dokunmaz)
      if (resim !== undefined && resim !== (kart?.resim ?? null)) girdi.resim = resim;
      const k = await TicariService.kartKaydet(girdi);
      showSuccess(`${k.kod} ${k.ad} kaydedildi.`);
      cikisKaydedildi();
      onSaved(k);
    } catch (e: any) {
      setHata(e?.message || "Kart kaydedilemedi.");
      showError(e?.message || "Kart kaydedilemedi.");
    } finally {
      setKaydediliyor(false);
    }
  };

  return (
    <Modal show={show} onHide={kapat} size="lg" centered backdrop="static"
      onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "F1") { e.preventDefault(); void kaydet(); } }}>
      <Modal.Header closeButton className="bg-light py-2">
        <Modal.Title className="fs-6 fw-bold">{stokKartId ? `Stok Kartı Düzeltme — ${kart?.kod || ""}` : "Yeni Stok Kartı"}</Modal.Title>
      </Modal.Header>
      <Modal.Body className="p-3">
        {hata && <Alert variant="danger" className="py-2" onClose={() => setHata(null)} dismissible>{hata}</Alert>}
        {yukleniyor ? <div className="text-center py-4"><Spinner size="sm" className="me-2" />Yükleniyor...</div> : (
          <Row className="g-2">
            {/* Restoran (masa) — §15 RD20: kartın en başında; yalnız Restoran açık firmada */}
            {restoranAcik && (
              <Col xs={12}>
                <div className="border rounded p-2" style={{ background: masa.satilir ? "#f0fdf4" : "#f8fafc", borderColor: masa.satilir ? "#86efac" : undefined }} aria-label="Restoran (masa)">
                  <div className="d-flex align-items-center gap-3 flex-wrap">
                    <span className="fw-bold small">Restoran (masa)</span>
                    <Form.Check type="switch" id="masadaSatilir" className="mb-0" label={<span className="fw-semibold">Masada satılır</span>} checked={masa.satilir} onChange={(e) => setMasa({ ...masa, satilir: e.target.checked })} />
                    {masa.porsiyonSayisi > 1 && <span className="small text-muted">Bu ürünün Tanımlar › Ürün porsiyon'da {masa.porsiyonSayisi} porsiyonu var; masa fiyatları oradan.</span>}
                  </div>
                  {masa.satilir && masa.porsiyonSayisi < 2 && (
                    <Row className="g-2 mt-1 align-items-end">
                      <Col md={4}>
                        <Form.Label className="small fw-bold mb-1">{tartiliKart ? "Porsiyon gramajı" : "1 porsiyon"}</Form.Label>
                        <InputGroup size="sm">
                          <Form.Control className="text-end" inputMode="decimal" aria-label={tartiliKart ? "Porsiyon gramajı" : "1 porsiyondaki adet"} value={masa.porsiyon} placeholder={tartiliKart ? "250" : "1"}
                            onChange={(e) => setMasa({ ...masa, porsiyon: e.target.value.replace(/[^0-9.,]/g, "") })} />
                          <InputGroup.Text>{tartiliKart ? "gr" : "adet"}</InputGroup.Text>
                        </InputGroup>
                      </Col>
                      <Col md={4}>
                        <Form.Label className="small fw-bold mb-1">Masa fiyatı</Form.Label>
                        <Form.Select size="sm" aria-label="Masa fiyatı türü" value={masa.fiyatTuru} onChange={(e) => setMasa({ ...masa, fiyatTuru: Number(e.target.value) })}>
                          <option value={MASA_FIYAT.DOGRUDAN}>Doğrudan fiyat</option>
                          <option value={MASA_FIYAT.YUZDE}>Satış fiyatı + %</option>
                          <option value={MASA_FIYAT.TUTAR}>Satış fiyatı + TL</option>
                        </Form.Select>
                      </Col>
                      <Col md={4}>
                        <InputGroup size="sm">
                          {masa.fiyatTuru === MASA_FIYAT.YUZDE && <InputGroup.Text>%</InputGroup.Text>}
                          {masa.fiyatTuru === MASA_FIYAT.TUTAR && <InputGroup.Text>+</InputGroup.Text>}
                          <Form.Control className="text-end fw-bold" inputMode="decimal" aria-label="Masa fiyatı değeri" value={masa.fiyatDegeri} placeholder={masa.fiyatTuru === MASA_FIYAT.YUZDE ? "40" : "0,00"}
                            onChange={(e) => setMasa({ ...masa, fiyatDegeri: e.target.value.replace(/[^0-9.,-]/g, "") })} />
                          {masa.fiyatTuru !== MASA_FIYAT.YUZDE && <InputGroup.Text>TL</InputGroup.Text>}
                        </InputGroup>
                      </Col>
                      <Col xs={12}>
                        <div className="small" aria-live="polite">
                          {masaFiyati !== null ? <>Masa fiyatı: <b style={{ fontSize: 15 }}>{paraYaz(masaFiyati)} TL</b> / porsiyon</> : <span className="text-danger">Masa fiyatı hesaplanamadı — {masa.fiyatTuru === MASA_FIYAT.DOGRUDAN ? "fiyat yazın" : "satış fiyatı ve değer gerekli"}.</span>}
                          {masa.fiyatTuru !== MASA_FIYAT.DOGRUDAN && porsiyonKasa !== null && <span className="text-muted"> · porsiyonun satış (kasa) değeri {paraYaz(porsiyonKasa)} TL; satış fiyatı değişince masa fiyatı da değişir</span>}
                        </div>
                      </Col>
                    </Row>
                  )}
                </div>
              </Col>
            )}
            <Col md={8}>
              <Row className="g-2">
                <Col md={4}>
                  <Form.Label className="small fw-bold mb-1">Kod</Form.Label>
                  <Form.Control size="sm" value={g.kod || ""} maxLength={30} placeholder="Boşsa otomatik" onChange={(e) => alan("kod", e.target.value.toLocaleUpperCase("tr-TR"))} />
                </Col>
                <Col md={8}>
                  <Form.Label className="small fw-bold mb-1">Ürün Adı <span className="text-danger">*</span></Form.Label>
                  <Form.Control size="sm" ref={adRef} value={g.ad} maxLength={200} onChange={(e) => alan("ad", e.target.value)} />
                </Col>
                <Col md={6}>
                  <Form.Label className="small fw-bold mb-1">Ürün Grubu</Form.Label>
                  {yeniGrup === null ? (
                    <InputGroup size="sm">
                      <Form.Select value={g.stokGrupId ?? ""} onChange={(e) => alan("stokGrupId", e.target.value ? Number(e.target.value) : null)}>
                        <option value="">(Grup yok)</option>
                        {gruplar.filter((x) => x.aktif || x.stokGrupId === g.stokGrupId).map((x) => <option key={x.stokGrupId} value={x.stokGrupId}>{x.ad}</option>)}
                      </Form.Select>
                      <Button variant="outline-primary" title="Yeni grup" onClick={() => setYeniGrup("")}><IconPlus size={14} /></Button>
                    </InputGroup>
                  ) : (
                    <InputGroup size="sm">
                      <Form.Control autoFocus value={yeniGrup} placeholder="Yeni grup adı" maxLength={100} onChange={(e) => setYeniGrup(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void grupEkle(); } if (e.key === "Escape") setYeniGrup(null); }} />
                      <Button variant="primary" onClick={grupEkle}>Ekle</Button>
                      <Button variant="outline-secondary" onClick={() => setYeniGrup(null)}><IconX size={14} /></Button>
                    </InputGroup>
                  )}
                </Col>
                <Col md={3}>
                  <Form.Label className="small fw-bold mb-1">Birim</Form.Label>
                  <Form.Select size="sm" value={g.birim || "Adet"} onChange={(e) => alan("birim", e.target.value)}>
                    {BIRIM_SECENEKLERI.map((b) => <option key={b}>{b}</option>)}
                  </Form.Select>
                </Col>
                <Col md={3}>
                  <Form.Label className="small fw-bold mb-1">KDV %</Form.Label>
                  <Form.Select size="sm" value={String(g.kdvOrani ?? 20)} onChange={(e) => alan("kdvOrani", Number(e.target.value))}>
                    {[...new Set([...KDV_SECENEKLERI, Number(g.kdvOrani ?? 20)])].sort((a, b) => a - b).map((k) => <option key={k} value={k}>%{k}</option>)}
                  </Form.Select>
                </Col>
                <Col md={4}>
                  <Form.Label className="small fw-bold mb-1">Satış Fiyatı</Form.Label>
                  <Form.Control size="sm" className="text-end" inputMode="decimal" value={String(g.satisFiyati ?? "")} placeholder="0,00"
                    onChange={(e) => alan("satisFiyati", e.target.value.replace(/[^0-9.,]/g, ""))} />
                </Col>
                <Col md={4} className="d-flex align-items-end">
                  <Form.Check type="switch" id="kdvDahil" className="mb-1" label="Fiyat KDV dahil" checked={!!g.fiyatKdvDahil} onChange={(e) => alan("fiyatKdvDahil", e.target.checked)} />
                </Col>
                <Col md={4}>
                  <Form.Label className="small fw-bold mb-1">Para Birimi</Form.Label>
                  <Form.Select size="sm" value={g.paraId ?? ""} onChange={(e) => alan("paraId", e.target.value ? Number(e.target.value) : null)}>
                    <option value="">TL</option>
                    {paralar.filter((p) => !["TL", "TRY"].includes(String(p.kod).trim().toUpperCase())).map((p) => <option key={p.id} value={p.id}>{String(p.kod).trim()}</option>)}
                  </Form.Select>
                </Col>
                <Col md={4}>
                  <Form.Label className="small fw-bold mb-1">Alış Fiyatı (KDV hariç)</Form.Label>
                  <Form.Control size="sm" className="text-end" inputMode="decimal" value={String(g.alisFiyati ?? "")} placeholder="0,00"
                    onChange={(e) => alan("alisFiyati", e.target.value.replace(/[^0-9.,]/g, ""))} />
                </Col>
                <Col md={4}>
                  <Form.Label className="small fw-bold mb-1">En Az Stok</Form.Label>
                  <Form.Control size="sm" className="text-end" inputMode="decimal" value={String(g.enAzStok ?? "")}
                    onChange={(e) => alan("enAzStok", e.target.value.replace(/[^0-9.,]/g, ""))} />
                </Col>
                <Col md={4} className="d-flex align-items-end">
                  <Form.Check type="switch" id="aktif" className="mb-1" label="Aktif (satışta seçilebilir)" checked={!!g.aktif} onChange={(e) => alan("aktif", e.target.checked)} />
                </Col>
                <Col md={12}>
                  {/* SKT takibi (docs/TICARI_ADISYON_YOL_HARITASI.md, TA16) */}
                  <Form.Check type="switch" id="sktTakibi" className="mb-1" label="SKT takibi (stok girişinde son kullanma tarihi zorunlu)" checked={!!g.sktTakibi} onChange={(e) => alan("sktTakibi", e.target.checked)} />
                  {/* Reçeteli ürün (TA18) */}
                  <Form.Check type="switch" id="receteli" className="mb-1" label="Reçeteli ürün (menü ürünü: stok tutmaz, satılınca malzemeleri düşer)" checked={!!g.receteli} onChange={(e) => alan("receteli", e.target.checked)} />
                </Col>
                {g.receteli && (
                  <Col md={12}>
                    <div className="border rounded p-2" aria-label="Reçete">
                      <div className="d-flex align-items-center mb-1">
                        <span className="small fw-bold me-auto">Reçete <span className="text-muted fw-normal">(1 {g.birim || "Adet"} için malzeme miktarı, malzemenin biriminde)</span></span>
                        <Button size="sm" variant="outline-primary" onClick={() => setMalzemeSecici(true)}><IconPlus size={13} className="me-1" />Malzeme ekle</Button>
                      </div>
                      {recete.map((r, i) => (
                        <div key={r.malzemeKartId} className="d-flex align-items-center gap-2 py-1 border-top">
                          <span className="small flex-grow-1"><b>{r.ad}</b> <span className="text-muted">{r.kod}</span></span>
                          <InputGroup size="sm" style={{ width: 160 }}>
                            <Form.Control className="text-end" inputMode="decimal" aria-label={`${r.ad} reçete miktarı`} value={r.miktar}
                              onChange={(e) => setRecete((p) => p.map((x, j) => (j === i ? { ...x, miktar: e.target.value.replace(/[^0-9.,]/g, "") } : x)))} />
                            <InputGroup.Text>{r.birim}</InputGroup.Text>
                          </InputGroup>
                          <Button variant="link" size="sm" className="text-danger p-1" aria-label={`${r.ad} reçeteden çıkar`} onClick={() => setRecete((p) => p.filter((_, j) => j !== i))}><IconTrash size={14} /></Button>
                        </div>
                      ))}
                      {!recete.length && <div className="small text-danger border-top pt-1">Reçeteli üründe en az bir malzeme olmalı.</div>}
                      {recete.length > 0 && recete.every((r) => r.alis !== null) && (
                        <div className="small text-muted border-top pt-1 text-end">Tahmini reçete maliyeti (son alış): <b>{metin(Math.round(recete.reduce((t, r) => t + Number(String(r.miktar).replace(",", ".") || 0) * (r.alis || 0), 0) * 100) / 100)} TL</b></div>
                      )}
                    </div>
                  </Col>
                )}
                <Col md={6}>
                  {/* Adisyon (masa) KDV oranı (docs/TICARI_ADISYON_YOL_HARITASI.md, TA32): örn. tezgahta %1 et, masada %10 */}
                  <Form.Label className="small fw-bold mb-1">Adisyon (masa) KDV oranı</Form.Label>
                  <Form.Select size="sm" aria-label="Adisyon KDV oranı" value={String(g.adisyonKdvOrani ?? "")} onChange={(e) => alan("adisyonKdvOrani", e.target.value)}>
                    <option value="">Adisyon ayarındaki varsayılan</option>
                    {KDV_SECENEKLERI.map((k) => <option key={k} value={k}>%{k}</option>)}
                  </Form.Select>
                </Col>
                <Col md={6}>
                  <Form.Label className="small fw-bold mb-1">Stok kontrol (eksiye düşünce)</Form.Label>
                  <Form.Select size="sm" value={g.stokKontrol || ""} onChange={(e) => alan("stokKontrol", e.target.value || "")}>
                    {STOK_KONTROL_SECENEKLERI.map((s) => <option key={s.kod} value={s.kod}>{s.ad}</option>)}
                  </Form.Select>
                </Col>
                {teraziBirimi(g.birim) && (
                  <Col md={12}>
                    <div className="border rounded p-2 bg-light">
                      <Form.Check type="switch" id="terazi-urunu" className="small fw-bold" label="Terazi ürünü"
                        checked={!!g.teraziUrunu} onChange={(e) => teraziIsaretle(e.target.checked)}
                        title="Terazide tartılıp etiketle satılır; terazi kodu sıradan verilir, isterseniz elle yazın" />
                      {g.teraziUrunu && (
                        <Row className="g-2 mt-1">
                          <Col md={4}>
                            <Form.Label className="small fw-bold mb-1">Terazi kodu (PLU)</Form.Label>
                            <Form.Control size="sm" inputMode="numeric" maxLength={6} value={String(g.teraziKodu ?? "")} placeholder="Kayıtta sıradan verilir"
                              isInvalid={!!trzUyari && !trzOto}
                              title="Teraziye girilen ürün kodu; terazinin bastığı etiket okutulunca bu kart bulunur, kilo / adet / tutar etiketten gelir"
                              onChange={(e) => { setTrzOto(false); alan("teraziKodu", e.target.value.replace(/\D/g, "")); }} />
                            {trzOto && <Form.Text className="text-muted">Sıradaki kod; kayıtta kesinleşir</Form.Text>}
                            {trzUyari && <div className={`small ${trzOto ? "text-muted" : "text-danger"}`}>{trzUyari}</div>}
                          </Col>
                          <Col md={4}>
                            <Form.Label className="small fw-bold mb-1">Terazi fiyatı</Form.Label>
                            <Form.Select size="sm" value={g.teraziFiyatTuru === 1 ? 1 : 0} onChange={(e) => alan("teraziFiyatTuru", Number(e.target.value) === 1 ? 1 : 0)}>
                              <option value={0}>Satış fiyatıyla aynı</option>
                              <option value={1}>Elle</option>
                            </Form.Select>
                          </Col>
                          <Col md={4}>
                            <Form.Label className="small fw-bold mb-1">Fiyat (KDV dahil, {g.birim === "Adet" ? "adet" : g.birim === "Gr" ? "gr" : "kg"})</Form.Label>
                            {g.teraziFiyatTuru === 1 ? (
                              <Form.Control size="sm" inputMode="decimal" value={String(g.teraziFiyati ?? "")} placeholder="0,00"
                                onChange={(e) => alan("teraziFiyati", e.target.value)} />
                            ) : (
                              <Form.Control size="sm" disabled value={kasaFiyati ? paraYaz(kasaFiyati) : ""} placeholder="Satış fiyatı yok" />
                            )}
                          </Col>
                          <Col md={12} className="small text-muted">Etiket okutulunca bu fiyat geçer; teraziye de bu fiyat gönderilir.</Col>
                        </Row>
                      )}
                    </div>
                  </Col>
                )}
                <Col md={12}>
                  <Form.Label className="small fw-bold mb-1">Barkodlar</Form.Label>
                  <InputGroup size="sm">
                    <InputGroup.Text className="bg-light"><IconBarcode size={15} /></InputGroup.Text>
                    <Form.Control value={barkod} maxLength={50} placeholder="Barkodu okutun ya da yazın, Enter ile ekleyin"
                      onChange={(e) => setBarkod(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); barkodEkle(); } }} />
                    <Button variant="outline-primary" onClick={barkodEkle}><IconPlus size={14} /></Button>
                  </InputGroup>
                  <div className="d-flex flex-wrap gap-1 mt-1">
                    {(g.barkodlar || []).map((b) => (
                      <Badge key={b} bg="light" text="dark" className="border font-monospace d-flex align-items-center gap-1">
                        {b}
                        <IconX size={12} role="button" onClick={() => alan("barkodlar", (g.barkodlar || []).filter((x) => x !== b))} />
                      </Badge>
                    ))}
                  </div>
                </Col>
                <Col md={12}>
                  <Form.Label className="small fw-bold mb-1">Ek birimler <span className="text-muted fw-normal">(koli / paket barkodu; stok {g.birim || "Adet"} olarak tutulur)</span></Form.Label>
                  {birimler.map((b, i) => (
                    <div key={i} className="border rounded p-2 mb-1 bg-light">
                      <div className="d-flex flex-wrap align-items-center gap-1 small">
                        <span>1</span>
                        <Form.Control size="sm" style={{ width: 90 }} list="ek-birim-adlari" value={b.birim} maxLength={20} placeholder="Koli" aria-label="Ek birim adı" onChange={(e) => birimDegis(i, { birim: e.target.value })} />
                        <span>=</span>
                        <Form.Control size="sm" style={{ width: 70 }} className="text-end" inputMode="decimal" value={b.carpan} placeholder="12" aria-label="Çarpan" onChange={(e) => birimDegis(i, { carpan: e.target.value.replace(/[^0-9.,]/g, "") })} />
                        <span>{g.birim || "Adet"} · Fiyat</span>
                        <Form.Control size="sm" style={{ width: 95 }} className="text-end" inputMode="decimal" value={b.satisFiyati} aria-label="Ek birim fiyatı"
                          placeholder={(() => { const c = Number(b.carpan.replace(",", ".")); const f = Number(String(g.satisFiyati ?? "").replace(",", ".")); return c > 0 && f > 0 ? (c * f).toLocaleString("tr-TR", { maximumFractionDigits: 2 }) : "boş = çarpan × fiyat"; })()}
                          onChange={(e) => birimDegis(i, { satisFiyati: e.target.value.replace(/[^0-9.,]/g, "") })} />
                        <InputGroup size="sm" style={{ width: 210 }}>
                          <Form.Control value={b.yeniBarkod} maxLength={50} placeholder="Koli barkodu" aria-label="Ek birim barkodu" onChange={(e) => birimDegis(i, { yeniBarkod: e.target.value })}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); birimBarkodEkle(i); } }} />
                          <Button variant="outline-primary" onClick={() => birimBarkodEkle(i)} aria-label="Barkodu ekle"><IconPlus size={12} /></Button>
                        </InputGroup>
                        <Button variant="link" size="sm" className="text-danger p-1 ms-auto" title="Birimi kaldır" aria-label={`${b.birim || "Birim"} kaldır`} onClick={() => setBirimler((p) => p.filter((_, j) => j !== i))}><IconTrash size={14} /></Button>
                      </div>
                      {b.barkodlar.length > 0 && (
                        <div className="d-flex flex-wrap gap-1 mt-1">
                          {b.barkodlar.map((x) => (
                            <Badge key={x} bg="light" text="dark" className="border font-monospace d-flex align-items-center gap-1">{x}<IconX size={12} role="button" onClick={() => birimDegis(i, { barkodlar: b.barkodlar.filter((y) => y !== x) })} /></Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  <datalist id="ek-birim-adlari"><option value="Koli" /><option value="Paket" /><option value="Kutu" /><option value="Deste" /><option value="Düzine" /><option value="Kasa" /></datalist>
                  <Button variant="outline-secondary" size="sm" disabled={birimler.length >= 5} onClick={() => setBirimler((p) => [...p, { birim: "Koli", carpan: "", satisFiyati: "", barkodlar: [], yeniBarkod: "" }])}>
                    <IconPlus size={12} className="me-1" />Birim ekle
                  </Button>
                </Col>
                <Col md={12}>
                  <Form.Label className="small fw-bold mb-1">Tedarikçi</Form.Label>
                  <InputGroup size="sm">
                    <Form.Control readOnly value={tedarikci ? tedarikci.ad : ""} placeholder="Seçilmedi (son stok girişindeki cari olur)" style={{ cursor: "pointer" }}
                      onClick={async () => { if (!cariler) { try { setCariler(await CariService.getCariKartlar()); } catch { setCariler([]); } } setCariSecici(true); }} />
                    {tedarikci && <Button variant="outline-secondary" title="Kaldır" onClick={() => setTedarikci(null)}><IconX size={14} /></Button>}
                    <Button variant="outline-primary" title="Cari seç" onClick={async () => { if (!cariler) { try { setCariler(await CariService.getCariKartlar()); } catch { setCariler([]); } } setCariSecici(true); }}>Seç</Button>
                  </InputGroup>
                </Col>
                {listeFiyatlari.length > 0 && (
                  <Col md={12}>
                    <Form.Label className="small fw-bold mb-1">Fiyat listeleri <span className="text-muted fw-normal">(boş: ana satış fiyatı geçerli; kartın para birimi ve KDV dahil işaretiyle)</span></Form.Label>
                    <div className="d-flex flex-wrap gap-2">
                      {listeFiyatlari.map((l) => (
                        <InputGroup size="sm" key={l.fiyatListesiId} style={{ width: 200 }}>
                          <InputGroup.Text className="bg-light small">{l.ad}</InputGroup.Text>
                          <Form.Control className="text-end" inputMode="decimal" placeholder="ana fiyat" value={l.fiyat} aria-label={`${l.ad} fiyatı`}
                            onChange={(e) => setListeFiyatlari((p) => p.map((x) => (x.fiyatListesiId === l.fiyatListesiId ? { ...x, fiyat: e.target.value.replace(/[^0-9.,]/g, "") } : x)))} />
                        </InputGroup>
                      ))}
                    </div>
                  </Col>
                )}
                <Col md={12}>
                  <Form.Label className="small fw-bold mb-1">Açıklama</Form.Label>
                  <Form.Control size="sm" as="textarea" rows={2} maxLength={500} value={g.aciklama || ""} onChange={(e) => alan("aciklama", e.target.value)} />
                </Col>
              </Row>
            </Col>
            <Col md={4}>
              <Form.Label className="small fw-bold mb-1">Resim</Form.Label>
              <div className="border rounded d-flex align-items-center justify-content-center bg-light" style={{ height: 180 }}>
                {resim ? <img src={resim} alt="" style={{ maxWidth: "100%", maxHeight: 176, objectFit: "contain" }} /> : <IconPhoto size={48} className="text-muted" />}
              </div>
              <div className="d-flex gap-1 mt-1">
                <Form.Label className="btn btn-sm btn-outline-primary mb-0 flex-grow-1">
                  Resim seç
                  <Form.Control type="file" accept="image/*" hidden onChange={(e) => { const i = e.target as HTMLInputElement; void resimSec(i.files?.[0]); i.value = ""; }} />
                </Form.Label>
                {resim && <Button size="sm" variant="outline-secondary" title="Görseli kırp / yeniden konumla" aria-label="Görseli kırp" onClick={() => setKirpKaynak(resim)}><IconCrop size={14} /></Button>}
                {resim && <Button size="sm" variant="outline-danger" title="Resmi kaldır" onClick={() => setResim(null)}><IconTrash size={14} /></Button>}
              </div>
              {kart && (
                <div className="mt-3 small border rounded p-2 bg-light">
                  <div className="d-flex justify-content-between"><span className="text-muted">Stok</span><b>{miktarYaz(kart.bakiye)} {kart.birim}</b></div>
                  <div className="d-flex justify-content-between"><span className="text-muted">Son alış</span><b>{kart.sonAlisFiyati !== null ? metin(kart.sonAlisFiyati) : "—"}</b></div>
                </div>
              )}
            </Col>
          </Row>
        )}
      </Modal.Body>
      <LookupModal<CariKartItem>
        show={cariSecici} onHide={() => setCariSecici(false)} title="Tedarikçi Cari Seç" items={cariler || []} isLoading={!cariler}
        searchPlaceholder="Kod, ünvan ya da vergi no..."
        columns={[
          { header: "Kod", width: "110px", render: (c) => <span className="font-monospace">{c.kod}</span>, highlight: true },
          { header: "Ünvan", render: (c) => c.ad, highlight: true },
          { header: "Vergi / TC No", width: "130px", render: (c) => c.vergiKimlikNo || "" },
        ]}
        filterFn={(c, t) => { const a = t.toLocaleLowerCase("tr-TR"); return String(c.kod || "").toLocaleLowerCase("tr-TR").includes(a) || String(c.ad || "").toLocaleLowerCase("tr-TR").includes(a) || String(c.vergiKimlikNo || "").includes(t); }}
        onSelect={(c) => { setTedarikci({ id: c.id, ad: c.ad }); setCariSecici(false); }} selectOnDoubleClick />
      <StokKartSecici show={malzemeSecici} onHide={() => setMalzemeSecici(false)}
        onSelect={(k: StokKart) => {
          if (k.receteli) showError(`${k.ad} reçeteli bir ürün; malzeme olamaz.`);
          else if (stokKartId && k.stokKartId === stokKartId) showError("Ürünün kendisi kendi reçetesinde olamaz.");
          else if (recete.some((r) => r.malzemeKartId === k.stokKartId)) showError(`${k.ad} reçetede zaten var.`);
          else setRecete((p) => [...p, { malzemeKartId: k.stokKartId, kod: k.kod, ad: k.ad, birim: k.birim, miktar: "", alis: k.sonAlisFiyati ?? k.alisFiyati ?? null }]);
          setMalzemeSecici(false);
        }} />
      <Modal.Footer className="bg-light py-2">
        <span className="me-auto small text-muted">F1: Kaydet · Yalnız ürün adı zorunlu</span>
        <Button variant="outline-secondary" size="sm" onClick={kapat}>Vazgeç</Button>
        <Button variant="primary" size="sm" disabled={kaydediliyor || yukleniyor} onClick={() => void kaydet()}>
          {kaydediliyor ? <Spinner size="sm" className="me-1" /> : <IconDeviceFloppy size={15} className="me-1" />}Kaydet
        </Button>
      </Modal.Footer>
      {/* RD21: masa fiyatı onayı */}
      <Modal show={!!masaOnay} onHide={() => setMasaOnay(null)} centered size="sm" aria-labelledby="masa-onay-baslik">
        <Modal.Header closeButton className="py-2"><Modal.Title id="masa-onay-baslik" className="h6 mb-0">Masa fiyatı onayı</Modal.Title></Modal.Header>
        <Modal.Body className="py-3">{masaOnay}</Modal.Body>
        <Modal.Footer className="py-2">
          <Button variant="outline-secondary" size="sm" onClick={() => setMasaOnay(null)}>Vazgeç</Button>
          <Button variant="success" size="sm" autoFocus onClick={() => { setMasaOnay(null); void kaydet(true); }}>Evet, bu fiyattan kaydet</Button>
        </Modal.Footer>
      </Modal>
      <UrunResimKirpModal show={!!kirpKaynak} kaynak={kirpKaynak} baslik="Ürün görselini kırp" onKapat={() => setKirpKaynak(null)}
        onKaydet={(url) => { setResim(url); setKirpKaynak(null); }} />
      {cikis.pencere}
    </Modal>
  );
};

export default StokKartModal;
