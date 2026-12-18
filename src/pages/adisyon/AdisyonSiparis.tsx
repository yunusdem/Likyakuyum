import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { UNSAFE_NavigationContext } from "react-router-dom";
import { Alert, Badge, Button, Card, Form, InputGroup, Modal, Spinner } from "react-bootstrap";
import { IconArrowLeft, IconArrowMerge, IconArrowsExchange, IconCash, IconChefHat, IconCloudUpload, IconCoins, IconCreditCard, IconMinus, IconPlus, IconReceipt, IconScale, IconSearch, IconTrash, IconUsers, IconX } from "@tabler/icons-react";
import { useToast } from "../../context/ToastContext";
import { AdisyonAyrinti, AdisyonKalemi, AdisyonMenu, AdisyonService, HesapDurumu, KalemSecimi, MasaDurumu, MasaOzeti, MenuUrunu, MusteriGirdi, OdemeGirdi, PaketBilgisi, SiparisGirdi, TahsilatSonucu, TeraziEtiketi, UrunTasimaSonucu } from "../../services/adisyonService";
import { PaketMusteriModal } from "./AdisyonPaket";
import { OdemeModal, TahsilatTuru } from "./AdisyonOdeme";
import type { AdisyonKasa } from "./adisyonKasa";
import { FiyatModal, HedefMasaModal, IndirimModal, KalemIslemModal, KalemIslemi, OnayPenceresi, OnaySorusu } from "./AdisyonIslemleri";
import { para } from "../../services/ticariService";
import { KALEM_DURUM, PAKET_DURUM, PAKET_DURUM_ADI, kalemBirimFiyati, porsiyonMiktariYazisi, sureYaz, telefonYaz } from "../../../Backend/src/services/adisyon/adisyonHesap";
import { tartiBirimi } from "../../../Backend/src/services/ticari/ticariHesap";
import { TartiModal, TartiSorusu } from "../hizliSatis/TartiModal";
import { UrunSecimModal } from "./UrunSecimModal";
import { MisafirPinBilgisi, MisafirPinModal } from "./MisafirPinModal";
import { BekleyenKalem, BekleyenSepet, bekleyenOku, bekleyenYaz, bekleyeneEkle, belirsizBeklemesi, belirsizOtomatikMi, kesinRetMi, yeniIstekId } from "./adisyonBekleyen";
import { gecisSorulur } from "./adisyonCikis";
import { GorselGetir, UrunGorseli } from "../../components/urunResim/UrunGorseli";

/** Sipariş ekranının sunucu uçları: PC'de oturum jetonu (AdisyonService), garson adresinde garson jetonu (D4) */
export interface SiparisApi {
  menu: (bolgeId: number | null) => Promise<AdisyonMenu>;
  /** Terazi etiketi önizlemesi (K7) */
  teraziEtiketi?: (barkod: string) => Promise<TeraziEtiketi>;
  getir: (adisyonId: number) => Promise<AdisyonAyrinti>;
  siparis: (g: SiparisGirdi) => Promise<AdisyonAyrinti & { tekrar: boolean }>;
  kisi: (adisyonId: number, kisi: number) => Promise<AdisyonAyrinti>;
  /** Hazır kalemi servis edildi say (D5) */
  servis?: (kalemIdler: number[]) => Promise<unknown>;
  /** Masa işlemleri (D6) */
  yetkiler?: () => Promise<string[]>;
  masalar?: () => Promise<MasaDurumu>;
  ikram?: (adisyonId: number, kalemler: KalemSecimi[], g: { ikram?: boolean; neden?: string; aciklama?: string; istekId?: string }) => Promise<AdisyonAyrinti>;
  iptal?: (adisyonId: number, kalemler: KalemSecimi[], g: { neden: string; aciklama?: string; istekId?: string }) => Promise<AdisyonAyrinti>;
  adisyonIptal?: (adisyonId: number, g: { neden: string; aciklama?: string }) => Promise<AdisyonAyrinti>;
  /** Oturuldu durumu (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md MS3–MS4): siparişsiz masa açma / kapatma */
  masaAc?: (g: { masaId: number; kisi: number | null }) => Promise<AdisyonAyrinti & { tekrar: boolean }>;
  masaKapat?: (adisyonId: number) => Promise<AdisyonAyrinti>;
  masaTasi?: (adisyonId: number, masaId: number) => Promise<AdisyonAyrinti>;
  birlestir?: (adisyonId: number, hedefAdisyonId: number) => Promise<AdisyonAyrinti>;
  urunTasi?: (adisyonId: number, kalemler: KalemSecimi[], hedef: { masaId?: number; adisyonId?: number; istekId?: string }) => Promise<UrunTasimaSonucu>;
  /** Hesap / tahsilat (D7) */
  hesap?: (adisyonId: number) => Promise<HesapDurumu>;
  /** Adisyon Al (§15 RD8): kuyruk=false → kasa fişi kendisi basar; fisKuyrukta = fiş basan bilgisayarın kuyruğuna yazıldı */
  hesapIste?: (adisyonId: number, kuyruk?: boolean) => Promise<TahsilatSonucu & { fisKuyrukta?: boolean }>;
  odemeEkle?: (adisyonId: number, g: OdemeGirdi & { istekId: string; musteri?: MusteriGirdi | null }) => Promise<TahsilatSonucu>;
  odemeSil?: (odemeId: number) => Promise<TahsilatSonucu>;
  kapat?: (adisyonId: number, g: { istekId: string; odemeler: OdemeGirdi[]; musteri?: MusteriGirdi | null }) => Promise<TahsilatSonucu>;
  urunleOde?: (adisyonId: number, g: { istekId: string; kalemler: KalemSecimi[]; odemeler: OdemeGirdi[]; musteri?: MusteriGirdi | null }) => Promise<TahsilatSonucu>;
  /** İndirim / kalem fiyatı (K1, TA25) */
  indirim?: (adisyonId: number, g: { tur: number; deger?: number; neden?: string }) => Promise<TahsilatSonucu>;
  fiyatDegistir?: (adisyonId: number, g: { kalemId: number; fiyat: number; neden: string }) => Promise<AdisyonAyrinti>;
  /** Masadaki misafirin PIN'i (§11 M2–M3) */
  misafirPin?: (adisyonId: number, yenile: boolean) => Promise<MisafirPinBilgisi>;
  /** Paket / gel-al (D8) */
  paketDurum?: (adisyonId: number, durum: number) => Promise<AdisyonAyrinti>;
  paketGuncelle?: (adisyonId: number, g: PaketBilgisi) => Promise<AdisyonAyrinti>;
  paketMusteri?: (tel: string) => Promise<{ ad: string | null; adres: string | null; siparisSayisi: number } | null>;
  /** Garson telefonunda pakette Adisyon Al (§16 PK8): kurye fişi kasadaki fiş basan bilgisayarın kuyruğuna; paketin durumu değişmez */
  kuryeFisi?: (adisyonId: number) => Promise<AdisyonAyrinti & { fisKuyrukta?: boolean }>;
  /** Ürün görseli (§17 İ1): menüde `resim` sürümü olan ürünün görseli; onek önbellekte kaynağı ayırır */
  gorsel?: { onek: string; getir: GorselGetir };
}
const PC_API: SiparisApi = {
  menu: AdisyonService.menu, teraziEtiketi: AdisyonService.teraziEtiketi, getir: AdisyonService.getir, siparis: AdisyonService.siparis, kisi: AdisyonService.kisi, servis: AdisyonService.servis,
  yetkiler: AdisyonService.yetkilerim, masalar: AdisyonService.masalar, ikram: AdisyonService.ikram, iptal: AdisyonService.iptal, adisyonIptal: AdisyonService.adisyonIptal,
  masaAc: AdisyonService.masaAc, masaKapat: AdisyonService.masaKapat, masaTasi: AdisyonService.masaTasi, birlestir: AdisyonService.birlestir, urunTasi: AdisyonService.urunTasi,
  hesap: AdisyonService.hesap, hesapIste: AdisyonService.hesapIste, odemeEkle: AdisyonService.odemeEkle, odemeSil: AdisyonService.odemeSil, kapat: AdisyonService.kapat, urunleOde: AdisyonService.urunleOde,
  paketDurum: AdisyonService.paketDurum, paketGuncelle: (id, g) => AdisyonService.paketGuncelle(id, g), paketMusteri: AdisyonService.paketMusteri,
  indirim: AdisyonService.indirim, fiyatDegistir: AdisyonService.fiyatDegistir, misafirPin: AdisyonService.misafirPin,
  gorsel: { onek: "k", getir: AdisyonService.urunGorseli },
};

const DURUM_ROZET: Record<number, { ad: string; renk: string }> = {
  [KALEM_DURUM.GONDERILMEDI]: { ad: "Bekliyor", renk: "#64748b" },
  [KALEM_DURUM.HAZIRLANIYOR]: { ad: "Hazırlanıyor", renk: "#d97706" },
  [KALEM_DURUM.HAZIR]: { ad: "Hazır", renk: "#16a34a" },
  [KALEM_DURUM.SERVIS]: { ad: "Serviste", renk: "#0284c7" },
};
const miktarYazi = (m: number, birim: string, tartili: boolean) => (tartili ? `${String(m).replace(".", ",")} ${birim}` : `${m} ×`);

/**
 * Masanın sipariş ekranı (TA22, TA26, TA28): solda adisyon + gönderilmemiş sipariş, sağda ürün seçimi (grup, arama / barkod,
 * porsiyon / seçenek / not penceresi, tartılı üründe tartı penceresi). "Gönder" tek istek kimliğiyle; cevap gelmezse liste kilitlenir
 * ve aynı kimlikle yeniden gönderilir (TA39).
 */
export const AdisyonSiparis: React.FC<{
  masa: { masaId: number; ad: string; bolgeId: number; bolgeAd: string };
  adisyonId: number | null;
  /** Bu masayla ilgili olay geldiğinde artar: ekran adisyonu yeniden okur */
  yenile: number;
  onGeri: () => void;
  onDegisti?: () => void;
  api?: SiparisApi;
  yerlesim?: "pc" | "telefon";
  /** localStorage anahtarı öneki (PC / garson ayrı) */
  saklamaOnEki?: string;
  /** Ekran yüksekliği (garson adresinde üst çubuk payı) */
  yukseklik?: string;
  /** Masa taşıma / birleştirme / ayırmadan sonra ekranın geçeceği masa (D6) */
  onMasaGit?: (masaId: number) => void;
  /** Kasa PC tahsilat yardımcıları (POS, baskı, banka / cari); garson telefonunda yok (yalnız nakit / kart) */
  kasa?: AdisyonKasa;
  /** Yeni paket / gel-al (D8): ilk gönderimde bu müşteriyle adisyon açılır (masa yok) */
  paket?: PaketBilgisi | null;
  /** Yeni paket ilk gönderimde açılınca (ekran adisyon kimliğine geçer) */
  onAdisyonAcildi?: (adisyonId: number) => void;
  /** Ürüne basınca porsiyon çarpanı + not sorulur (Az / 1 / 1,5 / 2, elle). §12 PC1'de yalnız garsondu; §15 RD11 ile kasada da (varsayılan açık) */
  carpanSor?: boolean;
  /** Garson telefonu (§12 PC10): gönderilmemiş siparişle masadan çıkarken "Gönder / Kaydet / Sil" sorulur, sayfa kapanırken uyarı */
  cikisUyarisi?: boolean;
  /** Artınca (telefonun geri tuşu) ekran "← Masalar"a basılmış gibi davranır (uyarı dahil) */
  geriSinyali?: number;
  /**
   * Kasa (§17 İ3): gönderilmemiş siparişle menüden başka sayfaya, aynı sayfada başka masaya / listeye geçiş ve tarayıcının geri tuşu da
   * aynı dört düğmeli pencereyi açar; karar verilince geçiş yapılır ("Masada kal" geçişi bırakır)
   */
  sayfaGecisi?: boolean;
}> = ({ masa, adisyonId, yenile, onGeri, onDegisti, api = PC_API, yerlesim = "pc", saklamaOnEki = "pc", yukseklik, onMasaGit, kasa, paket, onAdisyonAcildi, carpanSor = true, cikisUyarisi, geriSinyali, sayfaGecisi }) => {
  const { showError, showSuccess, showWarning } = useToast();
  const [menu, setMenu] = useState<AdisyonMenu | null>(null);
  const [adisyon, setAdisyon] = useState<AdisyonAyrinti | null>(null);
  const [sepet, setSepetIc] = useState<BekleyenSepet>(() => bekleyenOku(masa.masaId, saklamaOnEki));
  const [grup, setGrup] = useState<number | null | "tumu">("tumu");
  const [arama, setArama] = useState("");
  const [secim, setSecim] = useState<{ urun: MenuUrunu; miktar: number | null } | null>(null);
  const [tarti, setTarti] = useState<TartiSorusu | null>(null);
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [kisi, setKisi] = useState<number | null>(null);
  const [sekme, setSekme] = useState<"urun" | "adisyon">("urun");
  const aktifAdisyonId = useRef<number | null>(adisyonId);
  const telefon = yerlesim === "telefon";
  // Masa işlemleri (D6)
  const [yetkiler, setYetkiler] = useState<string[]>([]);
  const [islemKalem, setIslemKalem] = useState<AdisyonKalemi | null>(null);
  // Onay penceresi (§15): nedensiz iptal / ikram, tüm ürünler iptal → masa kapat, Nakit al / POS ile al, gönderilmemiş ürün sorusu
  const [onay, setOnay] = useState<OnaySorusu | null>(null);
  const [hedefIs, setHedefIs] = useState<{ tur: "masa-tasi" | "birlestir" | "urun-tasi"; kalem?: AdisyonKalemi; miktar?: number; istekId?: string } | null>(null);
  const [masaDurumu, setMasaDurumu] = useState<MasaDurumu | null>(null);
  // İndirim / kalem fiyatı (K1)
  const [fiyatKalem, setFiyatKalem] = useState<AdisyonKalemi | null>(null);
  const [indirimAcik, setIndirimAcik] = useState(false);
  const [misafirPinAdisyon, setMisafirPinAdisyon] = useState<number | null>(null);
  // Hesap / tahsilat (D7)
  const [odemeAcik, setOdemeAcik] = useState(false);
  const [hesapMesgul, setHesapMesgul] = useState(false);
  // Paket / gel-al (D8)
  const [musteriDuzenle, setMusteriDuzenle] = useState(false);
  useEffect(() => { api.yetkiler?.().then(setYetkiler).catch(() => setYetkiler([])); }, [api]);

  const setSepet = useCallback((s: BekleyenSepet) => {
    // §16 PK10: açılmamış yeni paketin müşterisi sepetle saklanır; telefonda paket listesinden aynı müşteriyle geri açılır
    const t = paket && !aktifAdisyonId.current && s.kalemler.length && !s.paket ? { ...s, paket: { tur: paket.tur, ad: paket.ad, tel: paket.tel, adres: paket.adres, not: paket.not } } : s;
    setSepetIc(t); bekleyenYaz(masa.masaId, t, saklamaOnEki);
  }, [masa.masaId, saklamaOnEki, paket]);
  useEffect(() => { api.menu(masa.bolgeId).then(setMenu).catch((e) => setHata(e?.message || "Menü alınamadı.")); }, [api, masa.bolgeId]);
  const adisyonOku = useCallback(async () => {
    const id = aktifAdisyonId.current;
    if (!id) { setAdisyon(null); return; }
    try { const a = await api.getir(id); setAdisyon(a); setKisi(a.kisiSayisi); } catch (e: any) { if (e?.status === 404) setAdisyon(null); }
  }, [api]);
  useEffect(() => { aktifAdisyonId.current = adisyonId ?? aktifAdisyonId.current; void adisyonOku(); }, [adisyonId, yenile, adisyonOku]);

  const urunler = useMemo(() => {
    if (!menu) return [];
    const t = arama.trim().toLocaleLowerCase("tr-TR");
    return menu.urunler.filter((u) => (grup === "tumu" || u.stokGrupId === grup) && (!t || u.ad.toLocaleLowerCase("tr-TR").includes(t) || u.kod.toLocaleLowerCase("tr-TR").includes(t) || u.barkodlar.some((b) => b === t)));
  }, [menu, grup, arama]);
  /** Menüde görselli ürün var mı (PC'de sütun biraz genişler: görsel okunur kalsın) */
  const gorselVar = useMemo(() => !!api.gorsel && !!menu?.urunler.some((u) => u.resim), [api, menu]);

  const sepeteEkle = (k: Omit<BekleyenKalem, "anahtar">) => {
    if (sepet.belirsiz) { showWarning?.("Önceki gönderim sonuçlanmadı; önce onu tamamlayın."); return; }
    setSepet({ ...sepet, istekId: null, kalemler: bekleyeneEkle(sepet.kalemler, k) });
    setSecim(null);
  };
  const urunSec = (u: MenuUrunu, tartiMiktari?: number) => {
    if (u.fiyat === null) { showWarning?.(`${u.ad}: satış fiyatı yok.`); return; }
    const tb = tartiBirimi(u.birim);
    // Tartılı ürünün restoran porsiyonu tanımlıysa porsiyonla satılır, tartı penceresi açılmaz (§12 PC5); porsiyonsuz tartılı ürün
    // menüye gelmez (PC6) — eski sunucuya karşı tartı yolu korunur
    const tartiPorsiyonlu = u.tartili && u.porsiyonlar.length > 0;
    if (u.tartili && tb && !tartiPorsiyonlu && tartiMiktari === undefined) {
      setTarti({ ad: u.ad, kartBirimi: tb, birimFiyat: u.fiyat, onay: (m) => { setTarti(null); urunSec(u, m); } });
      return;
    }
    // Garson telefonu (PC1): her üründe çarpan sorulur (varsayılan 1); birden çok porsiyonu tanımlı üründe porsiyon seçimi kalır (PC4)
    if (carpanSor && tartiMiktari === undefined) { setSecim({ urun: u, miktar: null }); return; }
    if (u.porsiyonlar.length || u.secenekGrupIdler.length) { setSecim({ urun: u, miktar: tartiMiktari ?? null }); return; }
    sepeteEkle({ stokKartId: u.stokKartId, ad: u.ad, miktar: tartiMiktari ?? 1, birim: u.birim, tartili: u.tartili, porsiyonId: null, porsiyonAd: null, secenekIdler: [], secimMetni: "", notu: "", birimFiyat: kalemBirimFiyati(u.fiyat, 1, null, 0) });
  };
  const aramaEnter = () => {
    const t = arama.trim();
    if (!t || !menu) return;
    const b = menu.urunler.find((u) => u.barkodlar.includes(t) || u.kod.toLocaleLowerCase("tr-TR") === t.toLocaleLowerCase("tr-TR"));
    const hedef = b ?? (urunler.length === 1 ? urunler[0] : null);
    if (hedef) { urunSec(hedef); setArama(""); return; }
    // Terazi etiketi (docs/TERAZI_ENTEGRASYON_YOL_HARITASI.md K7): kilo / adet ve fiyat etiketten, kalem porsiyonsuz
    if (/^\d{13}$/.test(t) && api.teraziEtiketi) {
      api.teraziEtiketi(t).then((e) => {
        setArama("");
        sepeteEkle({ stokKartId: e.stokKartId, ad: e.ad, miktar: e.miktar, birim: e.birim, tartili: e.tartili, porsiyonId: null, porsiyonAd: null, secenekIdler: [], secimMetni: "Terazi etiketi", notu: "",
          birimFiyat: e.birimFiyat, teraziBarkodu: e.barkod });
      }).catch((e: any) => { if (e?.status !== 404 || !/değil\.$/.test(String(e?.message || ""))) showError(e?.message || "Terazi etiketi okunamadı."); });
    }
  };
  const miktarDegistir = (anahtar: string, fark: number) => {
    if (sepet.belirsiz) return;
    setSepet({ ...sepet, istekId: null, kalemler: sepet.kalemler.map((k) => (k.anahtar === anahtar && !k.teraziBarkodu && (!k.tartili || k.porsiyonId) ? { ...k, miktar: Math.min(999, Math.max(1, k.miktar + fark)) } : k)) });
  };
  const sil = (anahtar: string) => { if (!sepet.belirsiz) setSepet({ ...sepet, istekId: null, kalemler: sepet.kalemler.filter((k) => k.anahtar !== anahtar) }); };
  /** Gönderilmemiş tartılı porsiyon kaleminin toplam miktarı (§12 PC7, §18 AP5): adet × porsiyon × porsiyon miktarı, ör. 2 × 1,5 × 250 gr = "750 gr" */
  const tartiPorsiyonMiktari = (k: BekleyenKalem): string | null => {
    if (!k.tartili || !k.porsiyonId) return null;
    const p = menu?.urunler.find((u) => u.stokKartId === k.stokKartId)?.porsiyonlar.find((x) => x.porsiyonId === k.porsiyonId);
    const sayi = k.miktar * (Number(k.carpan) || 1);
    return p ? porsiyonMiktariYazisi(Math.round(p.carpan * sayi * 10000) / 10000, k.birim) : `${String(sayi).replace(".", ",")} porsiyon`;
  };
  /** Gönderilmemiş satırın başındaki miktar: adet ("2 ×"); yalnız porsiyonsuz tartılı üründe kg / gr */
  const bekleyenMiktari = (k: BekleyenKalem): string => (k.tartili && !k.porsiyonId ? miktarYazi(k.miktar, k.birim, true) : `${k.miktar} ×`);
  /** Gönderilmemiş satırın adı: ürün (porsiyon) · tartılı porsiyonda gramaj */
  const bekleyenAdi = (k: BekleyenKalem): string => {
    const gr = tartiPorsiyonMiktari(k);
    return `${k.ad}${k.porsiyonAd ? ` (${k.porsiyonAd})` : ""}${gr ? ` · ${gr}` : ""}`;
  };

  /** Gönderim: başarılıysa true (çıkış penceresi "Gönder ve çık" buna bakar) */
  const gonder = useCallback(async (s: BekleyenSepet, ek?: { mutfakYok?: boolean }): Promise<boolean> => {
    if (!s.kalemler.length || gonderiliyor) return false;
    // §15 RD6 "Göndermeden al": sepetle saklanır, belirsiz kalıp yeniden gönderilirse de mutfağa gitmez
    const mutfakYok = !!(ek?.mutfakYok ?? s.mutfakYok);
    const istekId = s.istekId || yeniIstekId();
    // İstek atılmadan ÖNCE sepet "belirsiz" (kilitli, kimlikli) olarak saklanır: gönderim sürerken sayfa yenilenir / masadan çıkılıp
    // geri girilirse sepet kilitsiz geri gelip yeni kimlikle ikinci kez gönderilemesin (26.11.2026 denetimi)
    // O12: yeni paketin müşterisi ilk denemede sepete yazılır; yeniden gönderimde o müşteri kullanılır
    const paketBilgisi = !aktifAdisyonId.current ? (s.paket ?? paket ?? null) : null;
    const kayitli: BekleyenSepet = { ...s, istekId, belirsiz: true, zaman: s.zaman || Date.now(), adisyonId: s.zaman ? s.adisyonId ?? null : aktifAdisyonId.current, paket: paketBilgisi, ...(mutfakYok ? { mutfakYok: true } : {}) };
    setSepet(kayitli);
    setGonderiliyor(true);
    setHata(null);
    try {
      const yeniPaket = paketBilgisi;
      const r = await api.siparis({ istekId, masaId: yeniPaket || paket || (adisyon && adisyon.tur !== 1) ? null : masa.masaId, adisyonId: aktifAdisyonId.current, kisi: aktifAdisyonId.current || paket ? null : kisi, paket: yeniPaket,
        kalemler: s.kalemler.map((k) => ({ stokKartId: k.stokKartId, miktar: k.miktar, porsiyonId: k.porsiyonId, secenekIdler: k.secenekIdler, notu: k.notu || null,
          ...(k.teraziBarkodu ? { teraziBarkodu: k.teraziBarkodu } : {}),
          ...(k.carpan && k.carpan !== 1 ? { carpan: k.carpan } : {}) })), ...(mutfakYok ? { mutfakYok: true } : {}) });
      const ilkAcilis = !aktifAdisyonId.current;
      aktifAdisyonId.current = r.adisyonId;
      setAdisyon(r);
      setKisi(r.kisiSayisi);
      setSepet({ istekId: null, belirsiz: false, kalemler: [] });
      denemeRef.current = 0;
      showSuccess?.(r.tekrar ? "Sipariş daha önce ulaşmış; tekrar yazılmadı." : mutfakYok ? `${s.kalemler.length} kalem adisyona yazıldı (mutfağa gitmedi).` : `${s.kalemler.length} kalem gönderildi.`);
      if (telefon) setSekme("adisyon");
      onDegisti?.();
      if (ilkAcilis && yeniPaket) izinli(() => onAdisyonAcildi?.(r.adisyonId));
      return true;
    } catch (e: any) {
      if (kesinRetMi(e)) {
        setSepet({ ...kayitli, istekId: null, belirsiz: false, zaman: null, adisyonId: null, paket: null, mutfakYok: undefined });
        denemeRef.current = 0;
        setHata(e?.message || "Sipariş gönderilemedi.");
        // Ürün pasif / fiyatsız / porsiyon değişmiş olabilir: menü yeniden okunur
        api.menu(masa.bolgeId).then(setMenu).catch(() => undefined);
        if (e?.status === 409) { void adisyonOku(); onDegisti?.(); }
      } else {
        denemeRef.current++;
        setSepet({ ...kayitli, belirsiz: true });
        setHata("Bağlantı sorunu: sipariş ulaştı mı bilinmiyor. Liste korunuyor; bağlantı gelince aynı kimlikle yeniden gönderilir (çift kayıt olmaz).");
      }
      return false;
    } finally {
      setGonderiliyor(false);
    }
  }, [api, masa.masaId, kisi, gonderiliyor, setSepet, showSuccess, adisyonOku, onDegisti, telefon, paket, adisyon, onAdisyonAcildi]);
  // Sonucu belirsiz gönderim: 5 sn'de bir aynı kimlikle yeniden dene; bu masaya olay gelirse (sunucu yaşıyor, belki sipariş
  // ulaştı) beklemeden dene — adisyon ile bekleyen listede aynı kalemin birlikte göründüğü ara durum kısa sürsün
  const sepetRef = useRef(sepet);
  sepetRef.current = sepet;
  const denemeRef = useRef(0);
  // Kendiliğinden yeniden gönderim yalnız TAZE (3 dk) ve aynı adisyona ait belirsiz sepette; bekleme her denemede uzar (5 sn → 60 sn).
  // Eskimiş belirsiz sepet (ör. dünden kalan) sorulmadan gönderilmez: kullanıcı "Yeniden gönder" ya da "Vazgeç" der.
  const otomatik = belirsizOtomatikMi(sepet, Date.now(), aktifAdisyonId.current);
  useEffect(() => {
    if (!sepet.belirsiz || gonderiliyor || !belirsizOtomatikMi(sepet, Date.now(), aktifAdisyonId.current)) return;
    const t = setTimeout(() => void gonder(sepet), belirsizBeklemesi(denemeRef.current));
    return () => clearTimeout(t);
  }, [sepet, gonderiliyor, gonder]);
  const ilkYenile = useRef(yenile);
  useEffect(() => {
    if (yenile === ilkYenile.current) return;
    if (sepetRef.current.belirsiz && !gonderiliyor && belirsizOtomatikMi(sepetRef.current, Date.now(), aktifAdisyonId.current)) void gonder(sepetRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yenile]);

  // ── Gönderilmemiş siparişle çıkış (§12 PC10, garson; §17 İ3 kasa): "← Masalar" / telefonun geri tuşu önce sorar; sayfa kapanırken
  // tarayıcı uyarısı. Kasada menüden geçiş, başka masaya / listeye geçiş ve tarayıcının geri tuşu da sorar (sayfaGecisi).
  const [cikisSor, setCikisSor] = useState(false);
  const [cikisMesgul, setCikisMesgul] = useState(false);
  const cihazda = telefon ? "bu telefonda" : "bu bilgisayarda";
  // Ekranın kendi geçişleri (karar verildikten sonra çıkış, ödeme / kapatma sonrası liste, masa taşıma, yeni paketin açılması) sorulmaz
  const izin = useRef(false);
  const izinli = (f: () => void) => { izin.current = true; try { f(); } finally { setTimeout(() => { izin.current = false; }, 0); } };
  const ayril = () => izinli(onGeri);
  // Sorulan geçiş (menü / başka masa): karar verilince yapılır; yoksa "← Masalar" (onGeri)
  const gecisRef = useRef<(() => void) | null>(null);
  const cikisYap = () => { const g = gecisRef.current; gecisRef.current = null; izinli(g || onGeri); };
  const cikistaKal = () => { gecisRef.current = null; setCikisSor(false); };
  const geriDene = () => {
    if (cikisUyarisi && sepetRef.current.kalemler.length) { gecisRef.current = null; setCikisSor(true); return; }
    ayril();
  };
  const { navigator: yonlendirici } = useContext(UNSAFE_NavigationContext);
  const sepetDolu = sepet.kalemler.length > 0;
  // Tarayıcının geri tuşu: yönlendirici geri tuşunu bu ekrandan önce işler (masa hemen kapanır, sorulamaz). Bu yüzden sepet dolunca aynı
  // adreste bir geçmiş kaydı daha konur (garsondaki gibi): geri tuşu önce o kayda döner, adres değişmediğinden ekran açık kalır; sorulur ve
  // kayıt yeniden konur. Karar "çık" ise bu masadan önceki sayfaya dönülür (araya konan kayıt atlanır); önceki sayfa yoksa liste.
  const KAYIT = "adisyonCikis";
  const kayitta = () => Boolean((window.history.state as Record<string, unknown> | null)?.[KAYIT]);
  const buAdres = () => `${window.location.pathname}${window.location.search}`;
  const kayitAdresi = useRef("");
  const kayitKoy = () => { kayitAdresi.current = buAdres(); window.history.pushState({ ...(window.history.state || {}), [KAYIT]: true }, ""); };
  const cikiliyor = useRef(false); // geri tuşuyla çıkılıyor: sıradaki geri olayı sorulmaz, kayıt geri alınmaz
  const sessizGeri = useRef(false); // sepet boşalınca kaydın geri alınması: sıradaki geri olayı sorulmaz
  const korunuyor = () => Boolean(sayfaGecisi) && sepetRef.current.kalemler.length > 0;
  const onGeriRef = useRef(onGeri);
  onGeriRef.current = onGeri;
  const tarayiciGeri = () => {
    const s = window.history.state as { idx?: number } | null;
    // Bu arada adres değiştiyse (yeni paket gönderilip kendi adresine geçti) ya da önceki sayfa yoksa "← Masalar" gibi
    if (buAdres() === kayitAdresi.current && typeof s?.idx === "number" && s.idx > 0) { cikiliyor.current = true; window.history.go(kayitta() ? -2 : -1); }
    else onGeriRef.current();
  };
  const tarayiciGeriRef = useRef(tarayiciGeri);
  tarayiciGeriRef.current = tarayiciGeri;
  const korunuyorRef = useRef(korunuyor);
  korunuyorRef.current = korunuyor;
  useEffect(() => {
    if (!sayfaGecisi) return undefined;
    // Başka sayfadan geri gelindi ve araya konmuş kayıttayız ama sepet boş: kayıt geri alınır (sonraki geri tuşu boşa gitmesin)
    if (kayitta() && !korunuyorRef.current()) { kayitAdresi.current = buAdres(); sessizGeri.current = true; window.history.back(); }
    const pop = () => {
      if (sessizGeri.current) {
        sessizGeri.current = false;
        if (korunuyorRef.current() && !kayitta() && buAdres() === kayitAdresi.current) kayitKoy(); // bu arada yeni ürün girildi
        return;
      }
      if (cikiliyor.current) {
        cikiliyor.current = false;
        // Önceki kayıt da aynı adresteyse (yeni paket ekranı adresle değil durumla açılır) ekran kapanmadı: "← Paketler" gibi kapatılır
        if (buAdres() === kayitAdresi.current) izinli(() => onGeriRef.current());
        return;
      }
      if (izin.current || !korunuyorRef.current()) return;
      // İleri tuşuyla kayda dönüş ya da başka adres (yakalanamaz: o geçmiş kaydı bu masanın değil) sorulmaz
      if (kayitta() || buAdres() !== kayitAdresi.current) return;
      kayitKoy(); // karar verilene kadar masada / pakette kal
      gecisRef.current = () => tarayiciGeriRef.current();
      setCikisSor(true);
    };
    window.addEventListener("popstate", pop, true);
    return () => window.removeEventListener("popstate", pop, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sayfaGecisi]);
  useEffect(() => {
    if (!sayfaGecisi || !sepetDolu) return undefined;
    cikiliyor.current = false;
    if (!kayitta()) { if (!sessizGeri.current) kayitKoy(); } else kayitAdresi.current = buAdres();
    const nav = yonlendirici as any;
    const { push, replace, go } = nav;
    const burasi = () => ({ pathname: window.location.pathname, search: window.location.search });
    const sor = (gecis: () => void) => { gecisRef.current = gecis; setCikisSor(true); };
    const sar = (asil: (...a: any[]) => unknown) => (...a: any[]) => {
      if (izin.current || !sepetRef.current.kalemler.length || !gecisSorulur(a[0], burasi())) return asil.apply(nav, a);
      sor(() => { asil.apply(nav, a); });
      return undefined;
    };
    nav.push = sar(push);
    nav.replace = sar(replace);
    // navigate(-1) gibi: araya konan kayıt da atlanır
    const git = (n: unknown) => { cikiliyor.current = true; go.call(nav, typeof n === "number" && n < 0 && kayitta() ? n - 1 : n); };
    if (typeof go === "function") nav.go = (...a: any[]) => { if (izin.current || !sepetRef.current.kalemler.length) return git(a[0]); sor(() => git(a[0])); return undefined; };
    return () => {
      nav.push = push; nav.replace = replace;
      if (typeof go === "function") nav.go = go;
      // Sepet boşaldı (gönderildi / silindi), ekran açık: araya konan kayıt kalkar (sonraki geri tuşu boşa gitmesin). Çıkarken (adres değişti
      // ya da geri tuşuyla çıkılıyor) dokunulmaz.
      if (!cikiliyor.current && kayitta() && buAdres() === kayitAdresi.current) { sessizGeri.current = true; window.history.back(); }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sayfaGecisi, sepetDolu, yonlendirici]);
  const ilkGeriSinyali = useRef(geriSinyali);
  useEffect(() => {
    if (geriSinyali === undefined || geriSinyali === ilkGeriSinyali.current) return;
    ilkGeriSinyali.current = geriSinyali;
    if (cikisSor) return; // pencere zaten açık: ikinci geri tuşu pencereyi kapatmasın, karar beklenir
    geriDene();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geriSinyali]);
  useEffect(() => {
    if (!cikisUyarisi || !sepet.kalemler.length) return;
    const f = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [cikisUyarisi, sepet.kalemler.length]);
  const cikisGonder = async () => {
    setCikisMesgul(true);
    try {
      const ok = await gonder(sepetRef.current);
      setCikisSor(false);
      if (ok) cikisYap(); else gecisRef.current = null;
    } finally { setCikisMesgul(false); }
  };
  const cikisKaydet = () => {
    setCikisSor(false);
    if (paketMi) {
      showSuccess?.(`Sipariş ${cihazda} kaydedildi; ${yerAdi} paket listesinde "gönderilmemiş" görünür. Pakete girip "Gönder"e basın.`);
    } else showSuccess?.(`Sipariş ${cihazda} kaydedildi; Masa ${masa.ad} kutusunda "gönderilmemiş" görünür. Masaya girip "Gönder"e basın.`);
    cikisYap();
  };
  const cikisSil = () => {
    if (!window.confirm(`${yerAdi}: gönderilmemiş ${sepetRef.current.kalemler.length} kalem silinsin mi? Mutfağa gitmez, geri alınamaz.`)) return;
    setSepet({ istekId: null, belirsiz: false, kalemler: [] });
    setCikisSor(false);
    cikisYap();
  };

  const kisiKaydet = async (k: number) => {
    setKisi(k);
    if (!aktifAdisyonId.current) return;
    try { setAdisyon(await api.kisi(aktifAdisyonId.current, k)); onDegisti?.(); } catch (e: any) { showError?.(e?.message || "Kişi sayısı kaydedilemedi."); }
  };

  const servisEt = async (ids: number[]) => {
    if (!api.servis || !ids.length) return;
    try { await api.servis(ids); await adisyonOku(); onDegisti?.(); } catch (e: any) { showError?.(e?.message || "Kaydedilemedi."); }
  };
  const hazirKalemler = (adisyon?.kalemler || []).filter((k) => k.durum === KALEM_DURUM.HAZIR && !k.iptal);
  // ── Masa işlemleri (D6)
  const secimi = (k: AdisyonKalemi, miktar?: number): KalemSecimi[] => [{ kalemId: k.kalemId, ...(miktar !== undefined && miktar !== k.miktar ? { miktar } : {}) }];
  const yenidenOku = async (a?: AdisyonAyrinti) => { if (a) { setAdisyon(a); setKisi(a.kisiSayisi); } else await adisyonOku(); onDegisti?.(); };
  // Bütün kalemler iptal edilmiş, ödenmiş ürün yok (§15 RD3): masa "Tüm ürünler iptal edildi" onayıyla kapatılır
  const hepsiIptalMi = (a: AdisyonAyrinti | null) => !!a && (a.durum === 0 || a.durum === 1) && a.kalemler.length > 0 && a.kalemler.every((k) => k.iptal) && !a.kalemler.some((k) => k.faturaId);
  const tumuIptalKapat = () => {
    if (!api.adisyonIptal) return;
    setOnay({
      baslik: "Tüm ürünler iptal edildi", renk: "#fef2f2",
      icerik: paketMi ? <><b>{yerAdi}</b> kapatılsın mı? Sipariş iptal edilmiş sayılır.</> : <>Masa <b>{masa.ad}</b> kapatılsın mı? Masa boşalır.</>,
      dugmeler: [
        { etiket: paketMi ? "Vazgeç" : "Masada kal", variant: "outline-secondary", onClick: () => setOnay(null) },
        { etiket: paketMi ? "Evet, kapat" : "Evet, masayı kapat", variant: "danger", ana: true, onClick: async () => {
          const id = aktifAdisyonId.current;
          if (!id || !api.adisyonIptal) return;
          await api.adisyonIptal(id, { neden: "", aciklama: "Tüm ürünler iptal edildi" });
          setOnay(null); showSuccess?.(`${yerAdi} kapatıldı (tüm ürünler iptal).`); onDegisti?.(); ayril();
        } },
      ],
    });
  };
  /** İptal / ikram (§15 RD4): neden sorulmaz, yalnız "Emin misiniz?" onayı */
  const nedensizOnay = (tur: "ikram" | "iptal", k: AdisyonKalemi, miktar: number) => {
    const istekId = yeniIstekId();
    const tartili = !!tartiBirimi(k.birim);
    const adYazi = `${tartili || miktar === k.miktar ? "" : `${miktar} × `}${k.ad}${k.porsiyonAd ? ` (${k.porsiyonAd})` : ""}`;
    const mutfakta = tur === "iptal" && !!k.yerId && (k.durum === KALEM_DURUM.HAZIRLANIYOR || k.durum === KALEM_DURUM.HAZIR);
    setOnay({
      baslik: tur === "iptal" ? "Ürün iptali" : "İkram", renk: tur === "iptal" ? "#fef2f2" : "#ecfeff",
      icerik: <><b>{adYazi}</b> {tur === "iptal" ? "iptal" : "ikram"} edilsin mi? Emin misiniz?{mutfakta && <div className="small text-muted mt-1">Mutfağa iptal fişi gider.</div>}</>,
      dugmeler: [
        { etiket: "Vazgeç", variant: "outline-secondary", onClick: () => setOnay(null) },
        { etiket: tur === "iptal" ? "Evet, iptal et" : "Evet, ikram et", variant: tur === "iptal" ? "danger" : "info", ana: true, onClick: async () => {
          const id = aktifAdisyonId.current;
          if (!id) return;
          if (tur === "ikram" && api.ikram) {
            await yenidenOku(await api.ikram(id, secimi(k, miktar), { neden: "", istekId }));
            setOnay(null); showSuccess?.("İkram edildi.");
            return;
          }
          if (!api.iptal) return;
          const r: AdisyonAyrinti & { kapandi?: boolean } = await api.iptal(id, secimi(k, miktar), { neden: "", istekId });
          setOnay(null);
          await yenidenOku(r);
          if (r.kapandi) { showSuccess?.(`İptal edildi; kalan ürünler ödenmiş olduğu için ${yerAdi} kapandı.`); ayril(); return; }
          showSuccess?.("İptal edildi.");
          if (hepsiIptalMi(r)) tumuIptalKapat();
        } },
      ],
    });
  };
  const kalemIslemi = async (islem: KalemIslemi, miktar: number) => {
    const k = islemKalem;
    setIslemKalem(null);
    if (!k || !aktifAdisyonId.current) return;
    if (islem === "servis") return void servisEt([k.kalemId]);
    if (islem === "ikram" || islem === "iptal") return nedensizOnay(islem, k, miktar);
    if (islem === "fiyat") return setFiyatKalem(k);
    if (islem === "tasi") { setHedefIs({ tur: "urun-tasi", kalem: k, miktar, istekId: yeniIstekId() }); api.masalar?.().then(setMasaDurumu).catch(() => undefined); return; }
    if (islem === "ikram-geri" && api.ikram) {
      try { await yenidenOku(await api.ikram(aktifAdisyonId.current, secimi(k), { ikram: false })); showSuccess?.("İkram geri alındı."); } catch (e: any) { showError?.(e?.message || "Yapılamadı."); }
    }
  };
  // ── Oturuldu durumu (MS3–MS4): müşteri oturunca sipariş girmeden masayı aç; sipariş verilmeden kalkılırsa kapat
  const masaAc = async () => {
    if (!api.masaAc || aktifAdisyonId.current || islemde.current.has("masa-ac")) return;
    islemde.current.add("masa-ac");
    try {
      const r = await api.masaAc({ masaId: masa.masaId, kisi });
      aktifAdisyonId.current = r.adisyonId;
      setAdisyon(r);
      setKisi(r.kisiSayisi);
      showSuccess?.(r.tekrar ? `Masa ${masa.ad} zaten açıktı.` : `Masa ${masa.ad} açıldı (oturuldu).`);
      onDegisti?.();
      ayril();
    } catch (e: any) { showError?.(e?.message || "Masa açılamadı."); } finally { islemde.current.delete("masa-ac"); }
  };
  const masaKapat = async () => {
    const id = aktifAdisyonId.current;
    if (!api.masaKapat || !id || islemde.current.has("masa-kapat")) return;
    if (!window.confirm(`Masa ${masa.ad} sipariş verilmeden boşaltılsın mı?`)) return;
    islemde.current.add("masa-kapat");
    try { await api.masaKapat(id); showSuccess?.(`Masa ${masa.ad} boşaldı.`); onDegisti?.(); ayril(); }
    catch (e: any) { showError?.(e?.message || "Masa kapatılamadı."); } finally { islemde.current.delete("masa-kapat"); }
  };
  const hedefAc = (tur: "masa-tasi" | "birlestir") => { setHedefIs({ tur }); setMasaDurumu(null); api.masalar?.().then(setMasaDurumu).catch(() => undefined); };
  const hedefSec = async (m: MasaOzeti) => {
    const h = hedefIs, id = aktifAdisyonId.current;
    if (!h || !id) return;
    if (h.tur === "masa-tasi" && api.masaTasi) { await api.masaTasi(id, m.masaId); showSuccess?.(`Masa ${m.ad}'e taşındı.`); setHedefIs(null); onDegisti?.(); izinli(() => onMasaGit?.(m.masaId)); return; }
    if (h.tur === "birlestir" && api.birlestir && m.adisyon) { await api.birlestir(id, m.adisyon.adisyonId); showSuccess?.(`Masa ${m.ad} ile birleştirildi.`); setHedefIs(null); onDegisti?.(); izinli(() => onMasaGit?.(m.masaId)); return; }
    if (h.tur === "urun-tasi" && api.urunTasi && h.kalem) {
      const r = await api.urunTasi(id, secimi(h.kalem, h.miktar), { masaId: m.masaId, istekId: h.istekId });
      showSuccess?.(`${h.kalem.ad} Masa ${m.ad}'e taşındı.`);
      setHedefIs(null);
      if (r.kaynakKapandi) { onDegisti?.(); izinli(() => onMasaGit?.(m.masaId)); } else await yenidenOku(r.kaynak);
    }
  };
  // ── Hesap / tahsilat (D7)
  // Art arda dokunuş koruması (yavaş ağda her dokunuş ayrı istek / kasada ayrı bildirim olmasın)
  const islemde = useRef<Set<string>>(new Set());
  /**
   * Adisyon Al (§15 RD8): "Hesap iste" + "Hesap fişi" birleşti. Kasada masa "Hesap istendi" olur ve adisyonun tamamı bu bilgisayarın
   * yazıcısından hemen basılır (kuyruğa ayrıca yazılmaz, çift fiş çıkmasın); garson telefonunda istek kasadaki fiş basan bilgisayarın
   * kuyruğuna düşer. Paket / gel-alda kurye fişi basılır, durum değişmez.
   */
  const adisyonAl = async () => {
    const id = aktifAdisyonId.current;
    if (!id || !adisyon || islemde.current.has("adisyon-al")) return;
    islemde.current.add("adisyon-al");
    setHesapMesgul(true);
    try {
      const isteVar = !!api.hesapIste && yetkiler.includes("hesap-iste") && adisyon.tur === 1;
      if (kasa && api.hesap) {
        let a: AdisyonAyrinti = adisyon;
        if (isteVar && adisyon.durum === 0) { a = await api.hesapIste!(id, false); setAdisyon(a); }
        const h = await api.hesap(id);
        const u = await kasa.hesapFisiBas(a, h, masa.ad);
        if (u) showWarning?.(u); else showSuccess?.(paketMi ? "Kurye fişi yazdırıldı." : `Masa ${masa.ad}: adisyon yazdırıldı.`);
      } else if (isteVar) {
        const r = await api.hesapIste!(id);
        setAdisyon(r);
        if (r.fisKuyrukta === false) showWarning?.("Kasaya bildirildi; fiş basan bilgisayar açık görünmüyor — kasada \"Adisyon Al\"a basılmalı.", 8000);
        else showSuccess?.("Adisyon istendi; kasadaki yazıcıdan çıkacak.");
      } else if (paketMi && api.kuryeFisi && yetkiler.includes("hesap-iste")) {
        // §16 PK8: garson telefonunda paket / gel-al → kurye fişi kasadaki fiş basan bilgisayarın kuyruğuna (durum değişmez)
        const r = await api.kuryeFisi(id);
        setAdisyon(r);
        if (r.fisKuyrukta === false) showWarning?.("Kurye fişi basılamadı: kasadaki fiş basan bilgisayar açık görünmüyor — kasada \"Adisyon Al\"a basılmalı.", 8000);
        else showSuccess?.("Kurye fişi istendi; kasadaki yazıcıdan çıkacak.");
      }
      onDegisti?.();
    } catch (e: any) { showError?.(e?.message || "Adisyon alınamadı."); } finally { setHesapMesgul(false); setTimeout(() => islemde.current.delete("adisyon-al"), 1500); }
  };
  const tahsilatSonrasi = async (r: TahsilatSonucu, yeni: OdemeGirdi[], tur: TahsilatTuru, yeniFisler: { faturaId: number; faturaNo: string }[]) => {
    setAdisyon(r);
    setKisi(r.kisiSayisi);
    if (kasa && yeniFisler.length) for (const u of await kasa.tahsilatSonrasi(r, yeni, tur, yeniFisler)) showWarning?.(u, 8000);
    const fisYazi = yeniFisler.length ? ` Fiş: ${yeniFisler.map((f) => f.faturaNo).join(", ")}` : "";
    if (r.kapandi) { showSuccess?.(`${yerAdi} ${paketMi && r.paketDurum !== PAKET_DURUM.TESLIM ? "ödendi; teslim edilince listeden düşer" : "kapandı"}.${fisYazi}`); setOdemeAcik(false); onDegisti?.(); ayril(); return; }
    if (yeniFisler.length) showSuccess?.(`Ödendi.${fisYazi}`);
    else if (tur === "ara" && yeni.length) showSuccess?.(`${para(yeni[0].tutar)} TL alındı; kalan ${para(r.hesap.kalan)} TL.`);
    onDegisti?.();
  };
  const odemeApi = api.hesap && api.odemeEkle && api.odemeSil && api.kapat && api.urunleOde
    ? { hesap: api.hesap, odemeEkle: api.odemeEkle, odemeSil: api.odemeSil, kapat: api.kapat, urunleOde: api.urunleOde } : null;
  const odenmisTutar = Math.round((adisyon?.kalemler || []).filter((k) => k.faturaId).reduce((t, k) => t + k.tutar, 0) * 100) / 100;
  const acikAdisyon = !!adisyon && (adisyon.durum === 0 || adisyon.durum === 1);
  // Paket / gel-al (D8): masa işlemleri yok; müşteri ve durum akışı başlıkta
  const paketTuru = paket?.tur ?? (adisyon && adisyon.tur !== 1 ? adisyon.tur : null);
  const paketMi = !!paketTuru;
  const paketMusteri = paket ? { ad: paket.ad, tel: paket.tel, adres: paket.adres, not: paket.not } : adisyon ? { ad: adisyon.musteriAd || "", tel: adisyon.musteriTel ?? null, adres: adisyon.musteriAdres ?? null, not: adisyon.aciklama } : null;
  const paketDurumu = adisyon?.paketDurum ?? PAKET_DURUM.HAZIRLANIYOR;
  /** Onay / bildirim yazılarındaki yer (§16 PK12): masada "Masa 5", pakette "Paket · Ayşe" / "Gel-al · Ayşe" */
  const yerAdi = paketMi ? `${paketTuru === 3 ? "Gel-al" : "Paket"} · ${paketMusteri?.ad || ""}` : `Masa ${masa.ad}`;
  /** Ödenmiş ama teslim edilmemiş paket (§16 PK8–PK9): kurye fişi yine basılabilir */
  const teslimBekleyen = paketMi && !!adisyon && adisyon.durum === 2 && paketDurumu !== PAKET_DURUM.TESLIM;
  /** Adisyon Al: masada hesap ister; pakette kurye fişi (kasada kendisi basar, garsonda kasanın kuyruğuna) */
  const adisyonAlVar = paketMi
    ? (acikAdisyon || teslimBekleyen) && ((!!kasa && !!api.hesap) || (!!api.kuryeFisi && yetkiler.includes("hesap-iste")))
    : acikAdisyon && ((!!api.hesapIste && yetkiler.includes("hesap-iste")) || (!!kasa && !!api.hesap));
  const paketDurumDegis = async (d: number) => {
    const id = aktifAdisyonId.current;
    // Çift dokunuş: "Yola çıktı"nın yerine gelen "Geri al"a ikinci dokunuş düşmesin
    if (!id || !api.paketDurum || islemde.current.has("paket")) return;
    islemde.current.add("paket");
    setTimeout(() => islemde.current.delete("paket"), 800);
    try { const a = await api.paketDurum(id, d); setAdisyon(a); onDegisti?.(); showSuccess?.(`Durum: ${PAKET_DURUM_ADI[d]}.`); } catch (e: any) { showError?.(e?.message || "Durum değiştirilemedi."); }
  };
  const islemYetkileri = paketMi ? yetkiler.filter((y) => y !== "masa-tasi" && y !== "birlestir") : yetkiler;
  const islemVar = (k: AdisyonKalemi) => !k.iptal && !k.faturaId && (k.durum === KALEM_DURUM.HAZIR || ["ikram", "iptal", "masa-tasi", "fiyat"].some((y) => islemYetkileri.includes(y)));
  const bekleyenToplam = Math.round(sepet.kalemler.reduce((t, k) => t + Math.round(k.miktar * k.birimFiyat * 100) / 100, 0) * 100) / 100;
  const kapali = adisyon && adisyon.durum !== 0 && adisyon.durum !== 1;
  const boyut = telefon ? { min: 52, yazi: 16 } : { min: 40, yazi: 14 };

  // ── Nakit al / POS ile al (§15 RD5–RD6): kalanın tamamı tek fişle alınır, masa kapanır; önce onay. Gönderilmemiş ürün varsa
  // "Gönder ve al / Göndermeden al / Vazgeç" sorulur. Aynı tahsilat yeniden denenirse aynı istek kimliği (çift ödeme olmaz).
  const hizliOdeme = !!odemeApi && yetkiler.includes("tahsilat") && !kapali && (acikAdisyon || sepet.kalemler.length > 0);
  const hizliIstek = useRef<{ imza: string; istekId: string } | null>(null);
  const aracAdi = (arac: 0 | 2) => (arac === 0 ? "nakit" : "POS ile");
  const tahsilEt = async (arac: 0 | 2, onaylanan: number) => {
    const id = aktifAdisyonId.current;
    if (!id || !api.hesap || !api.kapat) throw new Error("Adisyon bulunamadı.");
    const h = await api.hesap(id);
    // Onaylanan tutar değiştiyse (KDV yuvarlaması, başka cihazdan eklenen ürün) yeni tutarla yeniden sorulur
    if (Math.abs(h.kalan - onaylanan) > 0.009) { hizliOnayla(arac, h.kalan); return; }
    const yeni: OdemeGirdi[] = h.kalan > 0.004 ? [{ tutar: h.kalan, arac, posCihaziId: null, cariKartId: null }] : [];
    const imza = `${id}:${arac}:${h.kalan}`;
    if (hizliIstek.current?.imza !== imza) hizliIstek.current = { imza, istekId: yeniIstekId() };
    const onceki = new Set(h.fisler.map((f) => f.faturaId));
    let r: TahsilatSonucu;
    try { r = await api.kapat(id, { istekId: hizliIstek.current.istekId, odemeler: yeni }); }
    catch (e: any) {
      if (kesinRetMi(e)) { hizliIstek.current = null; throw e; }
      throw new Error("Bağlantı sorunu: tahsilat sonucu bilinmiyor. Aynı düğmeye yeniden basın (çift ödeme olmaz).");
    }
    hizliIstek.current = null;
    setOnay(null);
    await tahsilatSonrasi(r, yeni, "kapat", r.hesap.fisler.filter((f) => !onceki.has(f.faturaId)).map((f) => ({ faturaId: f.faturaId, faturaNo: f.faturaNo })));
  };
  const hizliOnayla = (arac: 0 | 2, kalan: number) => setOnay({
    baslik: arac === 0 ? "Nakit al" : "POS ile al", renk: arac === 0 ? "#f0fdf4" : "#eff6ff",
    icerik: kalan > 0.004
      ? <><span className="fw-bold" style={{ fontSize: 22 }}>{para(kalan)} TL</span> {aracAdi(arac)} alınıp <b>{yerAdi}</b> kapatılsın mı?{kasa && <div className="small text-muted mt-1">{kasa.fisYazdir ? "Satış fişi yazdırılır." : "Satış fişi yazdırılmaz (işaret kapalı)."}</div>}</>
      : <>Ödenecek tutar yok (ödemeler / ikramla kapandı). <b>{yerAdi}</b> kapatılsın mı?</>,
    dugmeler: [
      { etiket: "Vazgeç", variant: "outline-secondary", onClick: () => setOnay(null) },
      { etiket: kalan > 0.004 ? `Evet, ${aracAdi(arac)} al ve kapat` : "Evet, kapat", variant: arac === 0 ? "success" : "primary", ana: true, onClick: () => tahsilEt(arac, kalan) },
    ],
  });
  const hizliTahsil = async (arac: 0 | 2) => {
    if (!hizliOdeme || !api.hesap || islemde.current.has("hizli")) return;
    if (sepet.belirsiz) { showWarning?.("Önceki gönderim sonuçlanmadı; önce onu tamamlayın."); return; }
    islemde.current.add("hizli");
    try {
      const id = aktifAdisyonId.current;
      const simdiki = id ? (await api.hesap(id)).kalan : 0;
      if (!sepet.kalemler.length) { if (id) hizliOnayla(arac, simdiki); return; }
      const tahmin = Math.round((simdiki + bekleyenToplam) * 100) / 100;
      const sonra = async (mutfakYok: boolean) => {
        const ok = await gonder(sepetRef.current, { mutfakYok });
        if (!ok) throw new Error("Sipariş gönderilemedi; ekrandaki uyarıya bakın.");
        await tahsilEt(arac, tahmin);
      };
      setOnay({
        baslik: "Gönderilmemiş ürün var", renk: "#fffbeb", dikey: true,
        icerik: <>
          <div className="border rounded mb-2" style={{ maxHeight: 200, overflowY: "auto" }}>
            {sepet.kalemler.map((k) => (
              <div key={k.anahtar} className="d-flex gap-2 px-2 py-1 border-bottom small">
                <span className="fw-semibold text-nowrap">{bekleyenMiktari(k)}</span>
                <span className="flex-grow-1">{bekleyenAdi(k)}</span>
                <span className="text-nowrap">{para(Math.round(k.miktar * k.birimFiyat * 100) / 100)}</span>
              </div>
            ))}
          </div>
          Toplam yaklaşık <b>{para(tahmin)} TL</b> {aracAdi(arac)} alınıp <b>{yerAdi}</b> kapatılacak.
        </>,
        dugmeler: [
          { etiket: <><IconCloudUpload size={18} className="me-1" />Gönder ve al</>, variant: "success", ana: true, onClick: () => sonra(false) },
          { etiket: "Göndermeden al (mutfağa gitmez)", variant: "warning", onClick: () => sonra(true) },
          { etiket: "Vazgeç", variant: "outline-secondary", onClick: () => setOnay(null) },
        ],
      });
    } catch (e: any) { showError?.(e?.message || "Tahsilat başlatılamadı."); } finally { setTimeout(() => islemde.current.delete("hizli"), 800); }
  };

  // ── Adisyon (gönderilmiş) + bekleyen liste
  const adisyonKarti = (
    <Card className="border shadow-xs h-100 d-flex flex-column" style={{ minHeight: 0 }}>
      <Card.Header className="bg-light py-2 small d-flex align-items-center gap-2 flex-wrap">
        <span className="fw-bold">{adisyon ? adisyon.adisyonNo : "Yeni adisyon"}</span>
        {adisyon && <span className="text-muted">{sureYaz(adisyon.acikDakika)}</span>}
        {adisyon?.garson && <Badge bg="light" text="dark" className="border">{adisyon.garson}</Badge>}
        {adisyon?.durum === 1 && <Badge bg="warning" text="dark">Hesap istendi</Badge>}
        {acikAdisyon && !paketMi && adisyon?.tur === 1 && api.misafirPin && yetkiler.includes("siparis") && (
          <Button size="sm" variant="outline-primary" className="py-0" onClick={() => setMisafirPinAdisyon(adisyon.adisyonId)}>Misafir PIN</Button>
        )}
        {/* §15 RD1: "İşlemler" menüsü kalktı; başlıkta yalnız Masa taşı + Birleştir (İndirim Parçalı Ödeme Al penceresinde, adisyon iptali
            kalktı: bütün ürünler iptal edilince masa onayla kapanır) */}
        {acikAdisyon && islemYetkileri.includes("masa-tasi") && api.masaTasi && (
          <Button size="sm" variant="outline-primary" className="py-0 fw-semibold" style={{ minHeight: telefon ? 36 : undefined }} onClick={() => hedefAc("masa-tasi")}><IconArrowsExchange size={14} className="me-1" />Masa taşı</Button>
        )}
        {acikAdisyon && islemYetkileri.includes("birlestir") && api.birlestir && (
          <Button size="sm" variant="outline-secondary" className="py-0 fw-semibold" style={{ minHeight: telefon ? 36 : undefined }} onClick={() => hedefAc("birlestir")}><IconArrowMerge size={14} className="me-1" />Birleştir</Button>
        )}
        {!paketMi && <span className="ms-auto d-flex align-items-center gap-1">
          <IconUsers size={15} />
          <Button size="sm" variant="outline-secondary" className="py-0 px-2" aria-label="Kişi azalt" onClick={() => void kisiKaydet(Math.max(1, (kisi || 1) - 1))}><IconMinus size={12} /></Button>
          <span className="fw-bold" style={{ minWidth: 18, textAlign: "center" }}>{kisi ?? "–"}</span>
          <Button size="sm" variant="outline-secondary" className="py-0 px-2" aria-label="Kişi artır" onClick={() => void kisiKaydet(Math.min(99, (kisi || 0) + 1))}><IconPlus size={12} /></Button>
        </span>}
      </Card.Header>
      {paketMi && paketMusteri && (
        <div className="px-2 py-1 small border-bottom" style={{ background: "#f0fdfa" }}>
          <div className="d-flex align-items-center gap-2 flex-wrap">
            <span className="badge" style={{ background: paketTuru === 3 ? "#7c3aed" : "#0f766e" }}>{paketTuru === 3 ? "Gel-al" : "Paket servis"}</span>
            <span className="fw-bold">{paketMusteri.ad}</span>
            {paketMusteri.tel && <span>{telefonYaz(paketMusteri.tel)}</span>}
            {adisyon && <span className="badge" style={{ background: paketDurumu === PAKET_DURUM.TESLIM ? "#16a34a" : paketDurumu === PAKET_DURUM.YOLDA ? "#2563eb" : "#d97706" }}>{PAKET_DURUM_ADI[paketDurumu]}</span>}
            {adisyon && acikAdisyon && api.paketGuncelle && <Button size="sm" variant="link" className="p-0 small" onClick={() => setMusteriDuzenle(true)}>Düzelt</Button>}
          </div>
          {paketMusteri.adres && <div className="text-muted">{paketMusteri.adres}</div>}
          {paketMusteri.not && <div className="fst-italic" style={{ color: "#b45309" }}>{paketMusteri.not}</div>}
          {adisyon && adisyon.durum !== 9 && api.paketDurum && paketDurumu !== PAKET_DURUM.TESLIM && (
            <div className="d-flex gap-2 mt-1">
              {paketTuru === 2 && paketDurumu === PAKET_DURUM.HAZIRLANIYOR && <Button size="sm" variant="primary" onClick={() => void paketDurumDegis(PAKET_DURUM.YOLDA)}>Yola çıktı</Button>}
              {paketTuru === 2 && paketDurumu === PAKET_DURUM.YOLDA && <Button size="sm" variant="outline-secondary" onClick={() => void paketDurumDegis(PAKET_DURUM.HAZIRLANIYOR)}>Geri al</Button>}
              {((paketTuru === 2 && paketDurumu === PAKET_DURUM.YOLDA) || (paketTuru === 3 && paketDurumu === PAKET_DURUM.HAZIRLANIYOR)) && <Button size="sm" variant="success" onClick={() => void paketDurumDegis(PAKET_DURUM.TESLIM)}>Teslim edildi</Button>}
            </div>
          )}
        </div>
      )}
      {hazirKalemler.length > 0 && api.servis && (
        <div className="d-flex align-items-center gap-2 px-2 py-1" style={{ background: "#dcfce7", color: "#14532d" }}>
          <span className="fw-bold small">{hazirKalemler.length} ürün hazır</span>
          <button type="button" className="ms-auto" onClick={() => void servisEt(hazirKalemler.map((k) => k.kalemId))} style={{ fontSize: 12, border: "1px solid #16a34a", background: "#16a34a", color: "#fff", borderRadius: 6, padding: telefon ? "6px 10px" : "2px 8px" }}>Hepsi servis edildi</button>
        </div>
      )}
      <div className="flex-grow-1 overflow-auto" style={{ minHeight: 0 }}>
        {!adisyon?.kalemler.length && !sepet.kalemler.length && <div className="text-muted small p-3">{paketMi ? "Sipariş boş" : acikAdisyon ? "Masa açık (oturuldu), henüz sipariş yok" : "Masa boş"}. Sağdan ürün seçin, sonra "Gönder".</div>}
        {adisyon?.kalemler.map((k) => (
          <div key={k.kalemId} className="px-2 py-1 border-bottom" role={islemVar(k) ? "button" : undefined} tabIndex={islemVar(k) ? 0 : undefined}
            onClick={() => { if (islemVar(k) && acikAdisyon) setIslemKalem(k); }} onKeyDown={(e) => { if (e.key === "Enter" && islemVar(k) && acikAdisyon) setIslemKalem(k); }}
            title={islemVar(k) ? "İkram / iptal / taşıma için dokunun" : undefined}
            style={{ opacity: k.iptal ? 0.55 : k.faturaId ? 0.7 : 1, cursor: islemVar(k) && acikAdisyon ? "pointer" : undefined, background: k.faturaId ? "#f0fdf4" : k.ikram ? "#ecfeff" : undefined }}>
            <div className="d-flex align-items-start gap-2">
              <span className="fw-semibold text-nowrap">{miktarYazi(k.miktar, k.birim, !!tartiBirimi(k.birim))}</span>
              <span className="flex-grow-1">{k.ad}{k.porsiyonAd ? ` (${k.porsiyonAd})` : ""}
                {k.secimMetni && <div className="small text-muted">{k.secimMetni}</div>}
                {k.notu && <div className="small fst-italic" style={{ color: "#b45309" }}>Not: {k.notu}</div>}
                {k.iptal && <div className="small fw-semibold" style={{ color: "#b91c1c", textDecoration: "none" }}>{k.neden && k.neden !== "—" ? `İptal: ${k.neden}` : "İptal edildi"}{k.islemYapan ? ` — ${k.islemYapan}` : ""}</div>}
                {k.ikram && !k.iptal && <div className="small fw-semibold" style={{ color: "#0e7490" }}>{k.neden && k.neden !== "—" ? `İkram: ${k.neden}` : "İkram edildi"}{k.islemYapan ? ` — ${k.islemYapan}` : ""}</div>}
                {k.ilkFiyat !== null && k.ilkFiyat !== undefined && !k.iptal && <div className="small fw-semibold" style={{ color: "#7c2d12" }}>Fiyat değişti: {para(k.ilkFiyat)} → {para(k.birimFiyat)}{k.fiyatNeden ? ` · ${k.fiyatNeden}` : ""}{k.fiyatDegistiren ? ` — ${k.fiyatDegistiren}` : ""}</div>}
              </span>
              <span className="text-end text-nowrap">
                <div className="fw-semibold" style={{ textDecoration: k.iptal ? "line-through" : undefined }}>{k.ikram ? <Badge bg="info">İkram</Badge> : `${para(k.tutar)}`}</div>
                {k.faturaId ? <span className="badge" style={{ background: "#15803d", fontSize: 10 }}>Ödendi</span> : <span className="badge" style={{ background: DURUM_ROZET[k.durum]?.renk || "#64748b", fontSize: 10 }}>{DURUM_ROZET[k.durum]?.ad}</span>}
                {k.durum === KALEM_DURUM.HAZIR && api.servis && (
                  <div><button type="button" onClick={() => void servisEt([k.kalemId])} style={{ marginTop: 2, fontSize: 11, border: "1px solid #16a34a", color: "#15803d", background: "#fff", borderRadius: 6, padding: telefon ? "4px 8px" : "0 6px" }}>Servis edildi</button></div>
                )}
              </span>
            </div>
          </div>
        ))}
        {sepet.kalemler.length > 0 && (
          <div style={{ background: "#fffbeb" }} className="border-top border-warning">
            <div className="px-2 pt-2 small fw-bold" style={{ color: "#92400e" }}>Gönderilmemiş sipariş {sepet.belirsiz && "(gönderim bekliyor)"}</div>
            {sepet.belirsiz && sepet.paket && (!paket || paket.ad !== sepet.paket.ad || (paket.tel || "") !== (sepet.paket.tel || "")) && (
              <div className="px-2 small" style={{ color: "#b91c1c" }} aria-label="Belirsiz paket müşterisi">Bu sipariş {sepet.paket.ad}{sepet.paket.tel ? ` (${sepet.paket.tel})` : ""} adına; yeniden gönderilirse o müşteriye açılır.</div>
            )}
            {sepet.kalemler.map((k) => (
              <div key={k.anahtar} className="px-2 py-1 d-flex align-items-center gap-2">
                {k.teraziBarkodu ? <span className="fw-semibold text-nowrap" title="Miktar terazi etiketinden; değiştirmek için satırı silip etiketi yeniden okutun"><IconScale size={14} /> {k.tartili ? bekleyenMiktari(k) : `${k.miktar} adet`}</span> : k.tartili && !k.porsiyonId ? <span className="fw-semibold text-nowrap"><IconScale size={14} /> {bekleyenMiktari(k)}</span> : (
                  <span className="d-flex align-items-center gap-1">
                    <Button size="sm" variant="outline-secondary" className="py-0 px-1" disabled={sepet.belirsiz} aria-label={`${k.ad} azalt`} style={{ minHeight: telefon ? 36 : undefined }} onClick={() => miktarDegistir(k.anahtar, -1)}><IconMinus size={12} /></Button>
                    <span className="fw-bold" style={{ minWidth: 20, textAlign: "center" }}>{k.miktar}</span>
                    <Button size="sm" variant="outline-secondary" className="py-0 px-1" disabled={sepet.belirsiz} aria-label={`${k.ad} artır`} style={{ minHeight: telefon ? 36 : undefined }} onClick={() => miktarDegistir(k.anahtar, 1)}><IconPlus size={12} /></Button>
                  </span>
                )}
                <span className="flex-grow-1">{bekleyenAdi(k)}
                  {k.secimMetni && <div className="small text-muted">{k.secimMetni}</div>}
                  {k.notu && <div className="small fst-italic" style={{ color: "#b45309" }}>Not: {k.notu}</div>}
                </span>
                <span className="text-nowrap">{para(Math.round(k.miktar * k.birimFiyat * 100) / 100)}</span>
                <Button size="sm" variant="link" className="p-0 text-danger" disabled={sepet.belirsiz} aria-label={`${k.ad} sil`} onClick={() => sil(k.anahtar)}><IconX size={16} /></Button>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="border-top p-2">
        {adisyon && (
          <div className="small d-flex flex-column">
            {adisyon.toplam.servis > 0 && <div className="d-flex justify-content-between"><span>Ara toplam</span><span>{para(adisyon.toplam.ara)}</span></div>}
            {adisyon.toplam.servis > 0 && <div className="d-flex justify-content-between"><span>Servis ücreti (%{String(adisyon.servisOrani).replace(".", ",")})</span><span>{para(adisyon.toplam.servis)}</span></div>}
            <div className="d-flex justify-content-between fw-bold fs-6"><span>Adisyon toplamı</span><span>{para(adisyon.toplam.toplam)} TL</span></div>
            {!!adisyon.indirimTuru && <div className="d-flex justify-content-between fw-semibold" style={{ color: "#7c2d12" }} aria-label="Adisyon indirimi"><span>İndirim{adisyon.indirimNeden ? ` · ${adisyon.indirimNeden}` : ""}{adisyon.indirimYapan ? ` — ${adisyon.indirimYapan}` : ""}</span><span>{adisyon.indirimTuru === 1 ? `%${String(adisyon.indirimDegeri).replace(".", ",")}` : `−${para(adisyon.indirimDegeri || 0)} TL`}</span></div>}
            {odenmisTutar > 0 && <div className="d-flex justify-content-between" style={{ color: "#15803d" }}><span>Ödenmiş ürünler</span><span>{para(odenmisTutar)} TL</span></div>}
          </div>
        )}
        {sepet.kalemler.length > 0 && <div className="d-flex justify-content-between small" style={{ color: "#92400e" }}><span>Gönderilmemiş</span><span>+{para(bekleyenToplam)} TL</span></div>}
        {sepet.belirsiz && !otomatik && !gonderiliyor && (
          <Alert variant="warning" className="py-1 px-2 small mb-0 mt-1" role="alert" aria-label="Eski gönderim uyarısı">
            Bu sipariş {sepet.zaman ? `${Math.max(1, Math.round((Date.now() - sepet.zaman) / 60000))} dk önce` : "daha önce"} gönderilmeye çalışıldı; ulaşıp ulaşmadığı bilinmiyor. Adisyonu kontrol edin: eksikse "Yeniden gönder", ulaşmışsa "Vazgeç".
          </Alert>
        )}
        {/* §15 RD5: Gönder yarım genişlik; yanında kalanın tamamını tek dokunuşla alan Nakit al / POS ile al (onaylı) */}
        <div className="d-flex gap-2 mt-2">
          <Button variant="success" className="fw-bold" style={{ minHeight: boyut.min + 6, fontSize: boyut.yazi + 1, flex: hizliOdeme ? 2 : 1 }} disabled={!sepet.kalemler.length || gonderiliyor || !!kapali} onClick={() => void gonder(sepet)}>
            {gonderiliyor ? <Spinner size="sm" /> : <IconCloudUpload size={18} className="me-1" />}{sepet.belirsiz ? "Yeniden gönder" : `Gönder${sepet.kalemler.length ? ` (${sepet.kalemler.length})` : ""}`}
          </Button>
          {sepet.kalemler.length > 0 && !sepet.belirsiz && <Button variant="outline-danger" style={{ minHeight: boyut.min + 6 }} aria-label="Gönderilmemişleri temizle" onClick={() => setSepet({ istekId: null, belirsiz: false, kalemler: [] })}><IconTrash size={18} /></Button>}
          {sepet.kalemler.length > 0 && sepet.belirsiz && !gonderiliyor && (
            <Button variant="outline-danger" style={{ minHeight: boyut.min + 6 }} aria-label="Gönderimi belirsiz siparişten vazgeç"
              onClick={() => { if (window.confirm("Bu siparişin sunucuya ulaşıp ulaşmadığı bilinmiyor. Ulaştıysa adisyonda görünür; önce adisyonu kontrol edin.\n\nGönderilmemiş liste silinsin mi?")) { denemeRef.current = 0; setSepet({ istekId: null, belirsiz: false, kalemler: [] }); setHata(null); void adisyonOku(); } }}>Vazgeç</Button>
          )}
          {hizliOdeme && (
            <Button className="fw-bold" style={{ minHeight: boyut.min + 6, flex: 1, background: "#15803d", borderColor: "#15803d", lineHeight: 1.1 }} disabled={gonderiliyor || sepet.belirsiz} onClick={() => void hizliTahsil(0)}>
              <IconCash size={18} className="me-1" />Nakit al
            </Button>
          )}
          {hizliOdeme && (
            <Button className="fw-bold" style={{ minHeight: boyut.min + 6, flex: 1, background: "#1d4ed8", borderColor: "#1d4ed8", lineHeight: 1.1 }} disabled={gonderiliyor || sepet.belirsiz} onClick={() => void hizliTahsil(2)}>
              <IconCreditCard size={18} className="me-1" />POS ile al
            </Button>
          )}
        </div>
        {/* Oturuldu durumu (MS3–MS4): sipariş girmeden masayı aç / siparişsiz masayı kapat */}
        {!paketMi && !adisyon && !sepet.kalemler.length && api.masaAc && yetkiler.includes("masa-ac") && (
          <Button variant="outline-primary" className="w-100 mt-2 fw-semibold" style={{ minHeight: boyut.min, borderColor: "#7c3aed", color: "#6d28d9" }} onClick={() => void masaAc()}>
            <IconUsers size={17} className="me-1" />Masayı aç (oturuldu)
          </Button>
        )}
        {acikAdisyon && !paketMi && adisyon?.tur === 1 && !adisyon.kalemler.length && !sepet.kalemler.length && api.masaKapat && yetkiler.includes("masa-ac") && (
          <Button variant="outline-danger" className="w-100 mt-2" style={{ minHeight: boyut.min }} onClick={() => void masaKapat()}>
            <IconX size={17} className="me-1" />Masayı kapat (sipariş verilmeden kalkıldı)
          </Button>
        )}
        {/* §15 RD3: bütün ürünleri iptal edilmiş masa (onay penceresinde "Masada kal" denmişse) buradan kapatılır */}
        {hepsiIptalMi(adisyon) && !sepet.kalemler.length && api.adisyonIptal && yetkiler.includes("iptal") && (
          <Button variant="outline-danger" className="w-100 mt-2" style={{ minHeight: boyut.min }} onClick={tumuIptalKapat}>
            <IconX size={17} className="me-1" />Masayı kapat (tüm ürünler iptal edildi)
          </Button>
        )}
        {(acikAdisyon || teslimBekleyen) && (
          <div className="d-flex gap-2 mt-2">
            {/* §15 RD8: "Hesap iste" + "Hesap fişi" → Adisyon Al (masa hesap istendi + adisyonun tamamı yazıcıya); pakette kurye fişi (§16 PK8) */}
            {adisyonAlVar && (
              <Button variant="outline-warning" className="fw-semibold" style={{ minHeight: boyut.min, flex: 1, color: "#92400e", borderColor: "#d97706" }} disabled={hesapMesgul} onClick={() => void adisyonAl()}>
                {hesapMesgul ? <Spinner size="sm" /> : <IconReceipt size={17} className="me-1" />}Adisyon Al
              </Button>
            )}
            {acikAdisyon && odemeApi && yetkiler.includes("tahsilat") && (
              <Button variant="primary" className="fw-bold" style={{ minHeight: boyut.min, flex: 1.4 }} disabled={sepet.kalemler.length > 0} title={sepet.kalemler.length ? "Önce gönderilmemiş siparişi gönderin ya da temizleyin" : undefined} onClick={() => setOdemeAcik(true)}>
                <IconCoins size={18} className="me-1" />Parçalı Ödeme Al
              </Button>
            )}
          </div>
        )}
        {kasa && acikAdisyon && odemeApi && yetkiler.includes("tahsilat") && (
          <Form.Check className="small mt-1" id={`fis-yazdir-${masa.masaId}`} label="Ödemede satış fişini yazdır" checked={kasa.fisYazdir} onChange={(e) => kasa.setFisYazdir(e.target.checked)} />
        )}
      </div>
    </Card>
  );

  // ── Ürün seçimi
  const urunKarti = (
    <Card className="border shadow-xs h-100 d-flex flex-column" style={{ minHeight: 0 }}>
      <Card.Header className="bg-light py-2">
        <InputGroup size={telefon ? undefined : "sm"}>
          <InputGroup.Text><IconSearch size={15} /></InputGroup.Text>
          <Form.Control aria-label="Ürün ara ya da barkod okut" placeholder="Ürün ara / barkod okut (Enter)" value={arama} onChange={(e) => setArama(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") aramaEnter(); }} />
          {arama && <Button variant="outline-secondary" aria-label="Aramayı temizle" onClick={() => setArama("")}><IconX size={14} /></Button>}
        </InputGroup>
        <div className="d-flex gap-1 mt-2 overflow-auto pb-1" style={{ whiteSpace: "nowrap" }}>
          {/* Grup düğmeleri sabit renkli: dokunmatik ekranda üzerinde durma (hover) rengi takılı kalıp seçili gibi görünmesin */}
          {[{ id: "tumu" as const, ad: "Tümü" }, ...(menu?.gruplar || []).map((g) => ({ id: g.stokGrupId, ad: g.ad }))].map((g) => {
            const s = grup === g.id;
            return (
              <button key={String(g.id)} type="button" aria-pressed={s} onClick={() => setGrup(g.id)}
                style={{ minHeight: telefon ? 40 : 30, padding: "2px 12px", borderRadius: 8, fontSize: 13, fontWeight: 600, border: `1px solid ${s ? "#0f172a" : "#94a3b8"}`, background: s ? "#0f172a" : "#ffffff", color: s ? "#ffffff" : "#0f172a" }}>{g.ad}</button>
            );
          })}
        </div>
      </Card.Header>
      <div className="flex-grow-1 overflow-auto p-2" style={{ minHeight: 0 }}>
        {!menu && !hata && <Spinner size="sm" />}
        {menu && !urunler.length && <div className="text-muted small">Ürün yok.</div>}
        <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${telefon ? 140 : gorselVar ? 150 : 130}px, 1fr))`, gap: 8 }}>
          {urunler.map((u) => {
            // §17 İ1 S25: görselli ürün — PC / tablette görsel üstte (4:3), ad + fiyat altta; telefonda küçük görsel solda. Görselsiz ürün bugünkü gibi yazılı.
            const gorsel = u.resim && api.gorsel ? <UrunGorseli onek={api.gorsel.onek} stokKartId={u.stokKartId} surum={u.resim} getir={api.gorsel.getir}
              className={telefon ? "urun-gorseli-yan" : "urun-gorseli-ust"} /> : null;
            const yazi = (
              <>
                <div className="fw-semibold" style={{ fontSize: boyut.yazi - 1, lineHeight: 1.15 }}>{u.ad}</div>
                <div className="d-flex align-items-center gap-1 mt-1" style={{ fontSize: 12 }}>
                  <span className="fw-bold" style={{ color: u.fiyat === null ? "#94a3b8" : "#15803d" }}>{u.fiyat === null ? "fiyat yok" : `${para(u.fiyat)}${u.tartili ? (u.porsiyonlar.length ? "/porsiyon" : `/${u.birim}`) : u.porsiyonlar.length === 1 && u.porsiyonlar[0].porsiyonId < 0 ? "/porsiyon" : ""}`}</span>
                  {u.tartili && <IconScale size={13} color="#64748b" />}
                  {(u.porsiyonlar.length > 0 || u.secenekGrupIdler.length > 0) && <IconChefHat size={13} color="#64748b" />}
                </div>
              </>
            );
            return (
              <button key={u.stokKartId} type="button" disabled={u.fiyat === null || !!kapali} onClick={() => urunSec(u)} title={u.fiyat === null ? "Satış fiyatı yok" : u.ad}
                data-gorselli={gorsel ? "1" : undefined}
                style={{ minHeight: telefon ? 76 : 68, borderRadius: 10, border: "1px solid #cbd5e1", background: u.fiyat === null ? "#f1f5f9" : "#ffffff", color: "#0f172a", textAlign: "left",
                  padding: gorsel ? (telefon ? "6px 8px 6px 6px" : 0) : "6px 8px", boxShadow: "0 1px 2px rgba(0,0,0,.05)", overflow: "hidden",
                  display: gorsel ? "flex" : undefined, flexDirection: gorsel && !telefon ? "column" : undefined, alignItems: gorsel ? (telefon ? "center" : "stretch") : undefined,
                  justifyContent: gorsel && !telefon ? "flex-start" : undefined, gap: gorsel && telefon ? 8 : undefined }}>
                {gorsel && telefon ? <>{gorsel}<div style={{ minWidth: 0, flex: 1 }}>{yazi}</div></>
                  : gorsel ? <>{gorsel}<div style={{ padding: "6px 8px" }}>{yazi}</div></>
                  : yazi}
              </button>
            );
          })}
        </div>
      </div>
    </Card>
  );

  return (
    <div className="d-flex flex-column" style={{ height: yukseklik || (telefon ? "calc(100dvh - 8px)" : "calc(100vh - 170px)"), minHeight: 420 }}>
      <div className="d-flex align-items-center gap-2 mb-2 flex-wrap">
        <Button variant="outline-secondary" style={{ minHeight: boyut.min }} onClick={geriDene}><IconArrowLeft size={16} className="me-1" />{paketMi ? "Paketler" : "Masalar"}</Button>
        {paketMi ? <span className="fw-bold fs-5">{paketTuru === 3 ? "Gel-al" : "Paket"} · {paketMusteri?.ad}</span> : <>
          <span className="fw-bold fs-5">Masa {masa.ad}</span>
          <span className="text-muted">{masa.bolgeAd}</span></>}
        {telefon && (
          // Sabit renkli sekmeler: temanın etkin düğme / üzerinde durma rengi seçili olmayanı seçili gibi göstermesin
          <div className="ms-auto d-flex" role="tablist" aria-label="Sipariş ekranı">
            {([["urun", "Ürünler"], ["adisyon", `Adisyon${sepet.kalemler.length ? ` (${sepet.kalemler.length})` : ""}`]] as const).map(([k, ad], i) => {
              const secili = sekme === k;
              return (
                <button key={k} type="button" role="tab" aria-selected={secili} onClick={() => setSekme(k)}
                  style={{ minHeight: boyut.min, padding: "4px 14px", fontWeight: 700, border: "2px solid #0f766e", background: secili ? "#0f766e" : "#ffffff", color: secili ? "#ffffff" : "#0f766e",
                    borderRadius: i === 0 ? "10px 0 0 10px" : "0 10px 10px 0", marginLeft: i ? -2 : 0 }}>{ad}</button>
              );
            })}
          </div>
        )}
      </div>
      {hata && <Alert variant={sepet.belirsiz ? "warning" : "danger"} className="py-2 small mb-2" onClose={() => setHata(null)} dismissible>{hata}</Alert>}
      {kapali && <Alert variant="secondary" className="py-2 small mb-2">{teslimBekleyen ? "Ödendi; teslim edilince listeden düşer." : "Bu adisyon kapanmış."}</Alert>}
      {telefon ? (
        <div className="flex-grow-1" style={{ minHeight: 0 }}>{sekme === "urun" ? urunKarti : adisyonKarti}</div>
      ) : (
        <div className="flex-grow-1 d-flex gap-3" style={{ minHeight: 0 }}>
          <div style={{ width: "40%", minWidth: 340 }}>{adisyonKarti}</div>
          <div className="flex-grow-1">{urunKarti}</div>
        </div>
      )}
      {api.misafirPin && <MisafirPinModal adisyonId={misafirPinAdisyon} getir={api.misafirPin} kapat={() => setMisafirPinAdisyon(null)} />}
      {secim && menu && <UrunSecimModal urun={secim.urun} gruplar={menu.secenekGruplari} sabitMiktar={secim.miktar} onEkle={sepeteEkle} kapat={() => setSecim(null)} buyuk={telefon} carpanli={carpanSor} />}
      <TartiModal soru={tarti} kapat={() => setTarti(null)} />
      <KalemIslemModal kalem={islemKalem} yetkiler={[...islemYetkileri, ...(yetkiler.includes("fiyat") && api.fiyatDegistir ? ["fiyat"] : [])]} buyuk={telefon} onSec={(i, m) => void kalemIslemi(i, m)} kapat={() => setIslemKalem(null)} />
      <FiyatModal kalem={fiyatKalem} buyuk={telefon} kapat={() => setFiyatKalem(null)}
        onOnay={async (fiyat, neden) => { const id = aktifAdisyonId.current; if (!id || !fiyatKalem || !api.fiyatDegistir) return; await yenidenOku(await api.fiyatDegistir(id, { kalemId: fiyatKalem.kalemId, fiyat, neden })); setFiyatKalem(null); showSuccess?.("Fiyat değiştirildi."); }} />
      <IndirimModal acik={indirimAcik} buyuk={telefon} kapat={() => setIndirimAcik(false)}
        mevcut={adisyon?.indirimTuru ? { tur: adisyon.indirimTuru, deger: adisyon.indirimDegeri || 0, neden: adisyon.indirimNeden ?? null } : null}
        onOnay={async (g) => { const id = aktifAdisyonId.current; if (!id || !api.indirim) return; await yenidenOku(await api.indirim(id, g)); setIndirimAcik(false); showSuccess?.(g.tur ? "İndirim uygulandı." : "İndirim kaldırıldı."); }} />
      <OnayPenceresi soru={onay} buyuk={telefon} kapat={() => setOnay(null)} />
      {odemeApi && (
        <OdemeModal acik={odemeAcik} adisyon={adisyon} masaAd={masa.ad} baslik={paketMi ? `${paketTuru === 3 ? "Gel-al" : "Paket"} · ${paketMusteri?.ad || ""}` : undefined} api={odemeApi} yetkiler={yetkiler} buyuk={telefon} garson={!kasa}
          secenekler={kasa?.secenekler ?? { pos: [], banka: [] }} onTahsilat={tahsilatSonrasi} kapat={() => { setOdemeAcik(false); void adisyonOku(); }}
          onMusteriEkrani={kasa?.musteriEkrani} onMusteriEkraniAc={kasa?.musteriEkraniniAc} araKartCek={kasa?.araKartCek}
          onIndirim={yetkiler.includes("indirim") && api.indirim ? () => setIndirimAcik(true) : undefined} gizle={indirimAcik} />
      )}
      {paketMi && adisyon && api.paketGuncelle && (
        <PaketMusteriModal acik={musteriDuzenle} tur={(paketTuru as 2 | 3) || 2} baslik="Müşteri bilgisini düzelt" ilk={paketMusteri} musteriBul={api.paketMusteri}
          onOnay={async (b) => { const a = await api.paketGuncelle!(adisyon.adisyonId, b); setAdisyon(a); setMusteriDuzenle(false); onDegisti?.(); showSuccess?.("Müşteri bilgisi düzeltildi."); }} kapat={() => setMusteriDuzenle(false)} />
      )}
      {cikisSor && (
        <Modal show centered onHide={() => { if (!cikisMesgul) cikistaKal(); }} backdrop="static" aria-labelledby="cikis-baslik">
          <Modal.Header closeButton={!cikisMesgul} className="py-2" style={{ background: "#fffbeb" }}>
            <Modal.Title id="cikis-baslik" className="h6 mb-0" style={{ color: "#92400e" }}>{yerAdi} — sipariş mutfağa gönderilmedi</Modal.Title>
          </Modal.Header>
          <Modal.Body className="py-2">
            <div className="small mb-2">{sepet.belirsiz
              ? `Bu siparişin gönderimi sonuçlanmadı (bağlantı). Yeniden gönderilsin mi, yoksa ${cihazda} kaydedilip sonra mı gönderilsin?`
              : `Bu ürünler henüz mutfağa ve adisyona gitmedi. Gönderilsin mi, yoksa ${cihazda} kaydedilip sonra mı gönderilsin?`}</div>
            <div className="border rounded" style={{ maxHeight: 220, overflowY: "auto" }}>
              {sepet.kalemler.map((k) => (
                <div key={k.anahtar} className="d-flex gap-2 px-2 py-1 border-bottom small">
                  <span className="fw-semibold text-nowrap">{bekleyenMiktari(k)}</span>
                  <span className="flex-grow-1">{bekleyenAdi(k)}</span>
                  <span className="text-nowrap">{para(Math.round(k.miktar * k.birimFiyat * 100) / 100)}</span>
                </div>
              ))}
              <div className="d-flex justify-content-between px-2 py-1 fw-bold"><span>Toplam</span><span>{para(bekleyenToplam)} TL</span></div>
            </div>
          </Modal.Body>
          <Modal.Footer className="d-flex flex-column align-items-stretch gap-2 py-2">
            <Button variant="success" className="fw-bold m-0" style={{ minHeight: 52, fontSize: 17 }} disabled={cikisMesgul} onClick={() => void cikisGonder()}>
              {cikisMesgul ? <Spinner size="sm" className="me-1" /> : <IconCloudUpload size={19} className="me-1" />}{sepet.belirsiz ? "Yeniden gönder ve çık" : "Mutfağa gönder ve çık"}
            </Button>
            <Button variant="warning" className="fw-semibold m-0" style={{ minHeight: 48 }} disabled={cikisMesgul} onClick={cikisKaydet}>Kaydet, sonra gönder</Button>
            {!sepet.belirsiz && <Button variant="outline-danger" size="sm" className="m-0" disabled={cikisMesgul} onClick={cikisSil}><IconTrash size={15} className="me-1" />Siparişi sil ve çık</Button>}
            <Button variant="link" size="sm" className="m-0 text-secondary" disabled={cikisMesgul} onClick={cikistaKal}>{paketMi ? "Pakette kal" : "Masada kal"}</Button>
          </Modal.Footer>
        </Modal>
      )}
      <HedefMasaModal acik={!!hedefIs} durum={masaDurumu} haric={masa.masaId} buyuk={telefon} onSec={hedefSec} kapat={() => setHedefIs(null)}
        tur={hedefIs?.tur === "masa-tasi" ? "bos" : hedefIs?.tur === "birlestir" ? "dolu" : "hepsi"}
        baslik={hedefIs?.tur === "masa-tasi" ? `Masa ${masa.ad} — hangi boş masaya taşınsın?` : hedefIs?.tur === "birlestir" ? `Masa ${masa.ad} — hangi masayla birleştirilsin? (bu masanın ürünleri oraya geçer)` : `${hedefIs?.kalem?.ad ?? ""} — hangi masaya taşınsın?`} />
    </div>
  );
};

export default AdisyonSiparis;
