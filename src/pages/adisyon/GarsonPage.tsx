import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Dropdown, Form, Spinner } from "react-bootstrap";
import { IconDeviceMobileDown, IconLock, IconLogout, IconToolsKitchen2, IconWifi, IconWifiOff } from "@tabler/icons-react";
import { AdisyonOlayi, MasaDurumu, MasaOzeti, OlayBaglantisi, PaketBilgisi, PaketListesi, adisyonOlaylarinaBaglan, mutfakFisUyarisi } from "../../services/adisyonService";
import { GARSON_OTURUM_DUSTU, GarsonBilgisi, GarsonGirisYaniti, GarsonService, eskiCihazKaydiniSil, garsonJeton } from "../../services/garsonService";
import { MasaIzgarasi, alanSec, sonAlanOku, sonAlanYaz, useTelefonEkrani } from "./MasaIzgarasi";
import { MasaPlani } from "./MasaPlani";

import { AdisyonSiparis, SiparisApi } from "./AdisyonSiparis";
import { PaketMusteriModal, PaketPaneli } from "./AdisyonPaket";
import { bekleyenMasalar, bekleyenYaz, bekleyenYeniPaket } from "./adisyonBekleyen";
import { EskiUygulamaUyarisi, TelefonaYukleKarti, useTelefonaYukle } from "./TelefonaYukle";
import { adrestekiMusteriNo, kilitDoldu, musteriNoGecerli, uygulamaKimligiKur } from "./uygulamaKurulum";
import { acilisBeklemesi } from "./mutfakEkranMantik";

/** Hareketsiz kalınca oturum kapanır (paylaşılan tablet): yeniden kullanıcı adı + şifre */
const KILIT_DAKIKA = 10;
const SON_KULLANICI = "likya_garson_kullanici";
const MUSTERI_NO = "likya_garson_musteri_no";
/** Garson ekranı en son açılan alanla açılır (§15 RD18); bu cihazda saklanır */
const GARSON_SON_ALAN = "garson.masalar.sonAlan";
/**
 * Son hareket zamanı (§14 TY3): uygulama kapatılıp simgeden yeniden açılınca da 10 dk kuralı işlesin (jeton 16 saat geçerli olduğu için
 * yalnız sayfa içi sayaç yetmez)
 */
const SON_HAREKET = "likya_garson_son_hareket";
const sonHareketYaz = () => { try { localStorage.setItem(SON_HAREKET, String(Date.now())); } catch { /* yok */ } };
const sonHareketSil = () => { try { localStorage.removeItem(SON_HAREKET); } catch { /* yok */ } };
const sonHareketOku = (): number | null => { const v = Number(localStorage.getItem(SON_HAREKET)); return Number.isFinite(v) && v > 0 ? v : null; };
const KILIT_MESAJI = `${KILIT_DAKIKA} dakika işlem yapılmadı; oturum kapandı.`;
const GARSON_API: SiparisApi = {
  menu: GarsonService.menu, teraziEtiketi: GarsonService.teraziEtiketi, getir: GarsonService.getir, siparis: GarsonService.siparis, kisi: GarsonService.kisi, servis: GarsonService.servis,
  yetkiler: async () => (await GarsonService.ben()).garson.yetkiler, masalar: GarsonService.masalar, ikram: GarsonService.ikram, iptal: GarsonService.iptal,
  adisyonIptal: GarsonService.adisyonIptal, masaAc: GarsonService.masaAc, masaKapat: GarsonService.masaKapat, masaTasi: GarsonService.masaTasi, birlestir: GarsonService.birlestir, urunTasi: GarsonService.urunTasi,
  hesap: GarsonService.hesap, hesapIste: GarsonService.hesapIste, odemeEkle: GarsonService.odemeEkle, odemeSil: GarsonService.odemeSil, kapat: GarsonService.kapat, urunleOde: GarsonService.urunleOde,
  indirim: GarsonService.indirim, fiyatDegistir: GarsonService.fiyatDegistir, misafirPin: GarsonService.misafirPin,
  gorsel: { onek: "g", getir: GarsonService.urunGorseli },
};
/** Paket / gel-al ekranı (§16 PK1–PK8): masa uçları yok, paket durumu / müşteri / kurye fişi var */
const GARSON_PAKET_API: SiparisApi = {
  ...GARSON_API, misafirPin: undefined, masaAc: undefined, masaKapat: undefined, masaTasi: undefined, birlestir: undefined, hesapIste: undefined,
  paketDurum: GarsonService.paketDurum, paketGuncelle: GarsonService.paketGuncelle, paketMusteri: GarsonService.paketMusteri, kuryeFisi: GarsonService.kuryeFisi,
};
const BOS_SEPET = { istekId: null, belirsiz: false, kalemler: [] };
/** baglanti: açılışta sunucuya ulaşılamadı (oturum korunur, kendiliğinden yeniden denenir; §17 İ5) */
type Ekran = "yukleniyor" | "musteri" | "giris" | "masalar" | "baglanti";

/**
 * Garson adresi (docs/TICARI_ADISYON_YOL_HARITASI.md, TA23, D4; §11 G1–G4): /garson. Müşteri no + kullanıcı adı + şifre (garson kartına
 * bağlı Kullanıcı Tanımları kullanıcısı; şifre normal girişle aynı). PIN ve "bu cihazı hatırla" kalktı. Garson yalnız masaları ve sipariş
 * ekranını görür; normal giriş ekranına dokunulmaz.
 */
export const GarsonPage: React.FC = () => {
  const [ekran, setEkran] = useState<Ekran>("yukleniyor");
  const [musteriNo, setMusteriNo] = useState(() => localStorage.getItem(MUSTERI_NO) || "");
  const yukle = useTelefonaYukle("garson");
  const [kisaAd, setKisaAd] = useState("");
  const [kullaniciAdi, setKullaniciAdi] = useState(() => localStorage.getItem(SON_KULLANICI) || "");
  const [sifre, setSifre] = useState("");
  const [mesgul, setMesgul] = useState(false);
  const [hata, setHata] = useState<string | null>(null);
  const [baglantiHatasi, setBaglantiHatasi] = useState("");
  const [deneme, setDeneme] = useState(0);
  const [kalan, setKalan] = useState(0);
  const [garson, setGarson] = useState<GarsonBilgisi | null>(null);
  const [durum, setDurum] = useState<MasaDurumu | null>(null);
  // Alan sekmeleri ("Tümü" yok, §15 RD18–RD19): en son açılan alan; telefonda kutu listesi, tablette plan (düzenlenmez)
  const [bolgeSecimi, setBolgeSecimi] = useState<number | null>(() => sonAlanOku(GARSON_SON_ALAN));
  const bolge = alanSec(durum, bolgeSecimi);
  const telefon = useTelefonEkrani();
  const [acik, setAcik] = useState<MasaOzeti | null>(null);
  const [baglanti, setBaglanti] = useState<OlayBaglantisi>("baglaniyor");
  const okuZaman = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [yenile, setYenile] = useState(0);
  const [bildirim, setBildirim] = useState<{ metin: string; benim: boolean; cagri?: boolean } | null>(null);
  const garsonRef = useRef<GarsonBilgisi | null>(null);
  garsonRef.current = garson;
  const acikRef = useRef<MasaOzeti | null>(null);
  acikRef.current = acik;
  // Paket / gel-al (§16): alan sekmelerinin sonunda sekme; paket ekranı (adisyonId null = henüz açılmamış yeni paket, müşterisi "yeni")
  const [paketSekme, setPaketSekme] = useState(false);
  const [paketler, setPaketler] = useState<PaketListesi | null>(null);
  const [paketEkran, setPaketEkran] = useState<{ adisyonId: number | null; yeni: PaketBilgisi | null } | null>(null);
  const [paketSorusu, setPaketSorusu] = useState<{ tur: 2 | 3; devam: boolean } | null>(null);
  const paketEkranRef = useRef(paketEkran);
  paketEkranRef.current = paketEkran;
  // Telefonun geri tuşu (§12 PC10): masa ekranı açıkken geçmişe bir kayıt konur; geri tuşu sayfadan çıkmaz, "← Masalar" gibi davranır
  // (gönderilmemiş sipariş varsa sorar)
  const [geriSinyali, setGeriSinyali] = useState(0);
  const kendiGeri = useRef(false);
  const saklamaOnEki = `garson_${String(musteriNo || "").replace(/[^A-Za-z0-9]/g, "")}_${garson?.garsonId ?? 0}`;
  // Paket siparişleri ayrı anahtarla saklanır (§16 PK10): adisyon kimliği masa kimliğiyle karışmasın
  const paketOnEki = `${saklamaOnEki}_paket`;
  // Açık ekran (masa ya da paket): geri tuşu kaydı bununla konur
  const ekranAnahtari = acik ? `m${acik.masaId}` : paketEkran ? `p${paketEkran.adisyonId ?? 0}` : null;
  const ekranRef = useRef<string | null>(null);
  ekranRef.current = ekranAnahtari;
  useEffect(() => {
    if (!ekranAnahtari) return;
    kendiGeri.current = false;
    if (history.state?.garsonMasa) history.replaceState({ garsonMasa: ekranAnahtari }, "");
    else history.pushState({ garsonMasa: ekranAnahtari }, "");
    const f = () => {
      // Masadan çıkarken kendi kaydımızı geri almamız (masadanCik) da bu olayı doğurur: o sayılmaz
      if (kendiGeri.current || !ekranRef.current) { kendiGeri.current = false; return; }
      history.pushState({ garsonMasa: ekranRef.current }, ""); // karar verilene kadar masada / pakette kal
      setGeriSinyali((x) => x + 1);
    };
    window.addEventListener("popstate", f);
    return () => window.removeEventListener("popstate", f);
  }, [ekranAnahtari]);
  const masadanCik = () => {
    acikRef.current = null;
    ekranRef.current = null;
    paketEkranRef.current = null;
    setAcik(null);
    setPaketEkran(null);
    void oku();
    // Masaya girerken konan geçmiş kaydı kalkar (sonraki geri tuşu boşa gitmesin)
    if (history.state?.garsonMasa) { kendiGeri.current = true; history.back(); }
  };
  // Bu telefonda saklı gönderilmemiş siparişler (masa kutusunda işaret, çıkış / kilit uyarısı); masa ekranından dönünce yeniden okunur
  const listede = ekran === "masalar" && !acik && !paketEkran;
  const bekleyenler = listede ? bekleyenMasalar(saklamaOnEki) : new Map<number, { kalem: number; tutar: number; belirsiz: boolean }>();
  const bekleyenPaketler = listede ? bekleyenMasalar(paketOnEki) : new Map<number, { kalem: number; tutar: number; belirsiz: boolean }>();
  const yeniPaketBekleyen = listede ? bekleyenYeniPaket(paketOnEki) : null;
  const bekleyenMasaAdlari = (m: Map<number, unknown>) => [...m.keys()].map((id) => {
    for (const b of durum?.bolgeler || []) { const x = b.masalar.find((y) => y.masaId === id); if (x) return `Masa ${x.ad}`; }
    return `#${id}`;
  });
  const paketAdi = (id: number) => {
    const p = paketler?.aktif.find((x) => x.adisyonId === id);
    return p ? `${p.tur === 3 ? "Gel-al" : "Paket"} · ${p.musteriAd || ""}` : `Paket #${id}`;
  };
  /** Gönderilmemiş siparişlerin adları ve kalem sayıları (uyarı + çıkış sorusu): masalar, süren paketler, açılmamış yeni paket */
  const bekleyenYazilari = (masalar: Map<number, { kalem: number }>, paketl: Map<number, { kalem: number }>, yeni: { kalem: number; paket: PaketBilgisi | null } | null) => [
    ...bekleyenMasaAdlari(masalar).map((ad, i) => `${ad} (${[...masalar.values()][i].kalem} kalem)`),
    ...[...paketl.entries()].map(([id, b]) => `${paketAdi(id)} (${b.kalem} kalem)`),
    ...(yeni ? [`Yeni ${yeni.paket?.tur === 3 ? "gel-al" : "paket"}${yeni.paket ? ` · ${yeni.paket.ad}` : ""} (${yeni.kalem} kalem)`] : []),
  ];

  const girisEkrani = useCallback((mesaj?: string) => {
    garsonJeton.sil(); sonHareketSil(); setGarson(null); setSifre(""); setAcik(null); setPaketEkran(null); setPaketSorusu(null);
    setEkran(musteriNo ? "giris" : "musteri");
    if (mesaj) setHata(mesaj);
  }, [musteriNo]);

  // Telefona / tablete "Garson" simgesiyle yüklenir (§14): manifest, iPhone simgesi, servis çalışanı. Açılışta index.html baş betiği kurar.
  // §17 İ5 S9-c: müşteri no bilinince adres /garson?m=<no> olur, manifest de açılış adresi /garson?m=<no> olan uçtan gelir: telefona
  // yüklenen simge (iPhone'un ayrı belleğinde de) müşteri noyu bilir, yeniden sormaz. Müşteri no ekranında ("değiştir") müşteri nosuz.
  const gecerliNo = ekran === "giris" || ekran === "masalar" || ekran === "baglanti" ? (musteriNoGecerli(musteriNo.trim()) ? musteriNo.trim() : null) : null;
  const kimlikNo = ekran === "yukleniyor" ? undefined : gecerliNo; // yüklenirken baş betiğinin seçimi (adres ya da saklı no)
  useEffect(() => {
    if (kimlikNo && adrestekiMusteriNo(window.location.search) !== kimlikNo) {
      const ps = new URLSearchParams(window.location.search);
      ps.set("m", kimlikNo);
      window.history.replaceState(window.history.state, "", `${window.location.pathname}?${ps.toString()}${window.location.hash}`);
    }
    return uygulamaKimligiKur("garson", kimlikNo);
  }, [kimlikNo]);
  /**
   * Açılışta oturum yoklaması. Jeton geçersizse (401 / 403) giriş ekranı. Sunucuya ulaşılamadıysa (internet yok, sunucu yanıtsız, 5xx)
   * jeton korunur: "bağlantı yok" ekranı artan beklemeyle kendiliğinden yeniden dener (§17 İ5; önce giriş ekranına düşüyordu, simgeden
   * açan garson oturumu düştü sanıp yeniden şifre giriyordu).
   */
  const oturumuYokla = useCallback(() => {
    GarsonService.ben()
      .then((b) => { sonHareketYaz(); setGarson(b.garson); setBaglantiHatasi(""); setDeneme(0); setEkran("masalar"); })
      .catch((e: any) => {
        const s = Number(e?.status) || 0;
        if (s === 0 || s >= 500) { setBaglantiHatasi(e?.message || "Sunucuya ulaşılamadı."); setEkran("baglanti"); return; }
        setEkran(musteriNo ? "giris" : "musteri"); // 401: GARSON_OTURUM_DUSTU olayı giriş ekranını iletisiyle zaten açtı
      });
  }, [musteriNo]);
  const yenidenDene = useCallback(() => { setDeneme((d) => d + 1); setEkran("yukleniyor"); oturumuYokla(); }, [oturumuYokla]);
  useEffect(() => {
    if (ekran !== "baglanti") return undefined;
    const sn = acilisBeklemesi(deneme + 1);
    setKalan(sn);
    const t = setInterval(() => setKalan((x) => Math.max(0, x - 1)), 1000);
    const z = setTimeout(yenidenDene, sn * 1000);
    // İnternet geri gelince beklemeden
    window.addEventListener("online", yenidenDene);
    return () => { clearInterval(t); clearTimeout(z); window.removeEventListener("online", yenidenDene); };
  }, [ekran, deneme, yenidenDene]);
  // Açılış: QR'dan gelen müşteri no (?m=, §14 TY4) → o firmanın girişi; geçerli jeton + son hareket 10 dk içindeyse masalar; yoksa giriş
  useEffect(() => {
    eskiCihazKaydiniSil();
    const adrestenNo = adrestekiMusteriNo(window.location.search);
    if (adrestenNo && adrestenNo.toLocaleUpperCase("en-US") !== musteriNo.toLocaleUpperCase("en-US")) {
      void (async () => {
        let b: Awaited<ReturnType<typeof GarsonService.bilgi>>;
        try { b = await GarsonService.bilgi(adrestenNo); }
        catch (e: any) { setMusteriNo(adrestenNo); setHata(e?.message || "Müşteri no bulunamadı."); setEkran("musteri"); return; } // eski oturuma dokunulmaz
        // Müşteri no geçerli ve başka firma: önceki firmanın açık oturumu kapanır
        if (garsonJeton.oku()) { try { await GarsonService.cikis(); } catch { /* düşmüş olabilir */ } garsonJeton.sil(); sonHareketSil(); }
        setMusteriNo(b.musteriNo); setKisaAd(b.kisaAd); localStorage.setItem(MUSTERI_NO, b.musteriNo); setEkran("giris");
      })();
      return;
    }
    if (!garsonJeton.oku()) { setEkran(musteriNo ? "giris" : "musteri"); return; }
    if (kilitDoldu(sonHareketOku(), Date.now(), KILIT_DAKIKA)) { void cikis(KILIT_MESAJI); return; }
    oturumuYokla();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Firma adı: giriş ekranında ve oturum açıkken yeniden açılışta da (simgeden açılış girişsiz masalara gelir; üst çubukta ad boş kalmasın, §14)
  useEffect(() => {
    if ((ekran === "giris" || ekran === "masalar") && musteriNo && !kisaAd) GarsonService.bilgi(musteriNo).then((b) => setKisaAd(b.kisaAd)).catch(() => undefined);
  }, [ekran, musteriNo, kisaAd]);
  useEffect(() => {
    const f = (e: Event) => girisEkrani((e as CustomEvent).detail?.mesaj || "Oturum kapandı.");
    window.addEventListener(GARSON_OTURUM_DUSTU, f);
    return () => window.removeEventListener(GARSON_OTURUM_DUSTU, f);
  }, [girisEkrani]);

  const girdi = (r: GarsonGirisYaniti) => {
    garsonJeton.yaz(r.token); sonHareketYaz();
    setGarson(r.garson); setKisaAd(r.kisaAd); setSifre(""); setHata(null);
    localStorage.setItem(SON_KULLANICI, kullaniciAdi.trim());
    setEkran("masalar");
  };
  const musteriDevam = async () => {
    setMesgul(true); setHata(null);
    try { const b = await GarsonService.bilgi(musteriNo.trim()); setKisaAd(b.kisaAd); setMusteriNo(b.musteriNo); localStorage.setItem(MUSTERI_NO, b.musteriNo); setEkran("giris"); }
    catch (e: any) { setHata(e?.message || "Müşteri no bulunamadı."); }
    finally { setMesgul(false); }
  };
  const giris = async () => {
    setMesgul(true); setHata(null);
    try { girdi(await GarsonService.giris({ musteriNo, kullaniciAdi: kullaniciAdi.trim(), sifre })); }
    catch (e: any) { setSifre(""); setHata(e?.message || "Giriş yapılamadı."); }
    finally { setMesgul(false); }
  };
  /** Çıkış / kilit: jeton sunucuda da geçersiz yazılır (Y10) */
  const cikis = useCallback(async (mesaj?: string) => {
    try { await GarsonService.cikis(); } catch { /* jeton zaten düşmüş olabilir */ }
    girisEkrani(mesaj);
  }, [girisEkrani]);

  /** Kilitle / Çıkış (§12 PC10): gönderilmemiş sipariş varsa sorulur; çıkılırsa sipariş bu telefonda kalır (aynı garson girince görünür) */
  const cikisDene = (mesaj?: string) => {
    const l = bekleyenYazilari(bekleyenMasalar(saklamaOnEki), bekleyenMasalar(paketOnEki), bekleyenYeniPaket(paketOnEki));
    if (l.length && !window.confirm(`Mutfağa gönderilmemiş sipariş var: ${l.join(", ")}.\n\nÇıkarsanız sipariş bu telefonda kayıtlı kalır; yeniden girince masaya / pakete girip "Gönder"e basmanız gerekir.\n\nYine de çıkılsın mı?`)) return;
    void cikis(mesaj);
  };

  // Masalar + canlı olaylar (yalnız oturum açıkken)
  const okumaSirasi = useRef(0);
  const oku = useCallback(async () => {
    // Masalar ve süren paketler birlikte (paket sekmesindeki sayı da güncel kalsın); 401 olayı ekranı değiştirir
    // §17 İ8: yalnız en son başlayan okumanın yanıtı uygulanır (sırasız dönen eski yanıt yeni planı geri almasın)
    const no = ++okumaSirasi.current;
    const [m, p] = await Promise.all([GarsonService.masalar().catch(() => null), GarsonService.paketler().catch(() => null)]);
    if (no !== okumaSirasi.current) return;
    if (m) setDurum(m);
    if (p) setPaketler(p);
  }, []);
  useEffect(() => {
    if (ekran !== "masalar") return;
    void oku();
    const birak = adisyonOlaylarinaBaglan({
      olay: (l: AdisyonOlayi[]) => {
        // Her olayda bütün telefonlar aynı anda masaları çekmesin: kısa, rastgele gecikmeyle ve art arda olaylar tek okumada
        if (okuZaman.current) clearTimeout(okuZaman.current);
        okuZaman.current = setTimeout(() => void oku(), 150 + Math.random() * 450);
        // Mutfaktan "hazır" (D5): kendi masasıysa titreşim + vurgulu bildirim
        for (const o of l) if (o.tur === "cagri") {
          // Masadaki misafir garson çağırdı (§11 M7): herkese görünür, titreşim
          setBildirim({ metin: `🙋 ${(o.veri as any)?.masa || "Bir masa"} garson çağırıyor`, benim: false, cagri: true });
          try { navigator.vibrate?.([300, 100, 300]); } catch { /* titreşim yok */ }
        }
        for (const o of l) if (o.tur === "hazir") {
          const v: any = o.veri || {};
          const benim = !!garsonRef.current && v.garsonId === garsonRef.current.garsonId;
          // §16 PK11: pakette müşteri adıyla ("Paket · Ayşe")
          setBildirim({ metin: `${v.musteri ? `${v.tur === 3 ? "Gel-al" : "Paket"} · ${v.musteri}` : v.masa ? `Masa ${v.masa}` : "Paket"}: ${(v.urunler || []).join(", ")} hazır`, benim });
          if (benim) { try { navigator.vibrate?.([200, 100, 200]); } catch { /* titreşim yok */ } }
        }
        const a = acikRef.current;
        const pe = paketEkranRef.current;
        if (!l.length || (a && l.some((o) => o.masaId === a.masaId || (a.adisyon && o.adisyonId === a.adisyon.adisyonId)))
          || (pe?.adisyonId && l.some((o) => o.adisyonId === pe.adisyonId))) setYenile((x) => x + 1);
      },
      durum: setBaglanti,
    }, "/garson/olaylar", () => ({ Accept: "text/event-stream", Authorization: `Bearer ${garsonJeton.oku() || ""}` }));
    return birak;
  }, [ekran, oku]);
  useEffect(() => {
    if (ekran !== "masalar") return;
    const t = setInterval(() => { void oku(); if (baglanti !== "canli") setYenile((x) => x + 1); }, baglanti === "canli" ? 60_000 : 5_000);
    return () => clearInterval(t);
  }, [ekran, baglanti, oku]);
  // Açık masa, masa listesi yenilenince güncellenir (adisyon açıldı / kapandı)
  useEffect(() => {
    if (!acik || !durum) return;
    for (const b of durum.bolgeler) { const m = b.masalar.find((x) => x.masaId === acik.masaId); if (m && m.adisyon?.adisyonId !== acik.adisyon?.adisyonId) setAcik(m); }
  }, [durum, acik]);
  useEffect(() => { if (!bildirim) return; const t = setTimeout(() => setBildirim(null), 8000); return () => clearTimeout(t); }, [bildirim]);
  // Hareketsizlik kilidi. Son hareket zamanı telefonda da saklanır (§14 TY3): uygulama arka plandan dönünce / simgeden yeniden açılınca bakılır.
  useEffect(() => {
    if (ekran !== "masalar") return;
    let kilitlendi = false; // dönüşte visibilitychange + focus + pageshow birlikte gelir: tek çıkış
    const kilit = () => { if (kilitlendi) return; kilitlendi = true; void cikis(KILIT_MESAJI); };
    let t = setTimeout(kilit, KILIT_DAKIKA * 60_000);
    let yazilan = 0;
    const hareket = () => {
      clearTimeout(t); t = setTimeout(kilit, KILIT_DAKIKA * 60_000);
      const s = Date.now();
      if (s - yazilan > 5_000) { yazilan = s; sonHareketYaz(); }
    };
    const donus = () => { if (document.visibilityState === "visible" && kilitDoldu(sonHareketOku(), Date.now(), KILIT_DAKIKA)) { clearTimeout(t); kilit(); } };
    const olaylar = ["pointerdown", "keydown", "touchstart"];
    olaylar.forEach((o) => window.addEventListener(o, hareket));
    document.addEventListener("visibilitychange", donus);
    window.addEventListener("pageshow", donus);
    window.addEventListener("focus", donus);
    return () => {
      clearTimeout(t); olaylar.forEach((o) => window.removeEventListener(o, hareket));
      document.removeEventListener("visibilitychange", donus); window.removeEventListener("pageshow", donus); window.removeEventListener("focus", donus);
    };
  }, [ekran, cikis]);

  const kart = (icerik: React.ReactNode) => (
    <div style={{ minHeight: "100dvh", background: "linear-gradient(160deg,#0f172a,#1e3a8a)", display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}>
      <div style={{ width: "100%", maxWidth: 420, background: "#ffffff", borderRadius: 18, padding: 20, boxShadow: "0 10px 30px rgba(0,0,0,.25)" }}>
        <div className="d-flex align-items-center gap-2 mb-2"><IconToolsKitchen2 size={26} color="#be123c" /><span className="fw-bold fs-5">{kisaAd || "Likya Restorant"}</span><span className="ms-auto small text-muted">Garson</span></div>
        {hata && <Alert variant="danger" className="py-2 small" onClose={() => setHata(null)} dismissible>{hata}</Alert>}
        <EskiUygulamaUyarisi tur="garson" />
        {icerik}
      </div>
    </div>
  );

  if (ekran === "yukleniyor") return kart(<div className="text-center py-4"><Spinner /></div>);
  if (ekran === "baglanti") return kart(
    <div role="alert" aria-label="Bağlantı yok">
      <div className="d-flex align-items-center gap-2 fw-bold mb-1" style={{ color: "#b91c1c" }}><IconWifiOff size={22} />Sunucuya bağlanılamadı</div>
      <div className="small text-muted mb-2">{baglantiHatasi}</div>
      <div className="small mb-3">Oturumunuz açık; bağlantı gelince masalar kendiliğinden açılır. {kalan > 0 && <>Yeniden denenecek: <b>{kalan} sn</b></>}</div>
      <Button size="lg" className="w-100" onClick={yenidenDene}>Yeniden dene</Button>
      <Button variant="link" size="sm" className="w-100 mt-2 text-muted" onClick={() => girisEkrani()}>Başka kullanıcıyla gir</Button>
    </div>
  );
  if (ekran === "musteri") return kart(
    <Form onSubmit={(e) => { e.preventDefault(); void musteriDevam(); }}>
      <Form.Label className="fw-bold">Müşteri no</Form.Label>
      <Form.Control size="lg" aria-label="Müşteri no" autoFocus autoCapitalize="characters" value={musteriNo} onChange={(e) => setMusteriNo(e.target.value)} placeholder="Firmanızın müşteri numarası" />
      <Button type="submit" size="lg" className="w-100 mt-3" disabled={!musteriNo.trim() || mesgul}>{mesgul ? <Spinner size="sm" /> : "Devam"}</Button>
      <TelefonaYukleKarti tur="garson" />
    </Form>
  );
  if (ekran === "giris") return kart(
    <Form onSubmit={(e) => { e.preventDefault(); void giris(); }}>
      <div className="small text-muted mb-2">Müşteri no: <b>{musteriNo}</b> <Button variant="link" size="sm" className="p-0 ms-1" onClick={() => {
        setKisaAd(""); setEkran("musteri");
        // QR'dan gelen ?m= adreste kalırsa yenilemede eski müşteri no geri gelir
        if (window.location.search) window.history.replaceState(window.history.state, "", window.location.pathname);
      }}>değiştir</Button></div>
      <Form.Label className="fw-bold">Kullanıcı adı</Form.Label>
      <Form.Control size="lg" aria-label="Kullanıcı adı" value={kullaniciAdi} autoFocus={!kullaniciAdi} autoCapitalize="none" autoCorrect="off" onChange={(e) => setKullaniciAdi(e.target.value)} autoComplete="username" />
      <Form.Label className="fw-bold mt-3">Şifre</Form.Label>
      <Form.Control size="lg" aria-label="Şifre" type="password" value={sifre} autoFocus={!!kullaniciAdi} onChange={(e) => setSifre(e.target.value)} autoComplete="current-password" />
      <Button type="submit" size="lg" variant="success" className="w-100 mt-3" disabled={!kullaniciAdi.trim() || !sifre || mesgul}>{mesgul ? <Spinner size="sm" /> : "Giriş"}</Button>
      <div className="small text-muted mt-3">Programdaki kullanıcı adınız ve şifrenizle girin. Garson kartınız yoksa yöneticiniz Restorant › Tanımlar › Garsonlar'dan açar.</div>
      <TelefonaYukleKarti tur="garson" />
    </Form>
  );

  // ── Masalar / sipariş
  const ust = (
    <div className="d-flex align-items-center gap-2 px-2" style={{ height: 48, background: "#0f172a", color: "#fff" }}>
      <IconToolsKitchen2 size={20} color="#fda4af" />
      <span className="fw-bold text-truncate">{kisaAd}</span>
      <span title={baglanti} style={{ color: baglanti === "canli" ? "#4ade80" : baglanti === "kopuk" ? "#f87171" : "#fbbf24" }}>{baglanti === "kopuk" ? <IconWifiOff size={18} /> : <IconWifi size={18} />}</span>
      <Dropdown align="end" className="ms-auto">
        <Dropdown.Toggle variant="outline-light" size="sm">{garson?.ad}</Dropdown.Toggle>
        <Dropdown.Menu>
          {yukle.gorunur && !yukle.yuklendi && <Dropdown.Item onClick={() => void yukle.baslat()}><IconDeviceMobileDown size={15} className="me-1" />Telefona yükle</Dropdown.Item>}
          <Dropdown.Item onClick={() => cikisDene("Ekran kilitlendi.")}><IconLock size={15} className="me-1" />Kilitle</Dropdown.Item>
          <Dropdown.Item onClick={() => cikisDene()}><IconLogout size={15} className="me-1" />Çıkış</Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown>
      {yukle.pencere}
    </div>
  );
  // Hazır bildirimi 8 sn görünür
  const bildirimKutusu = bildirim && (
    <div role="status" onClick={() => setBildirim(null)} style={{ position: "fixed", left: 8, right: 8, bottom: 12, zIndex: 2000, background: bildirim.cagri ? "#ea580c" : bildirim.benim ? "#16a34a" : "#1e293b", color: "#fff", borderRadius: 12, padding: "12px 14px", fontWeight: 700, boxShadow: "0 6px 20px rgba(0,0,0,.3)" }}>
      {bildirim.benim ? "🔔 Sizin masanız — " : ""}{bildirim.metin}
    </div>
  );
  if (paketEkran) {
    const pe = paketEkran;
    return (
      <div style={{ minHeight: "100dvh", background: "#f8fafc" }}>
        {ust}
        <div className="p-2">
          <AdisyonSiparis key={pe.adisyonId ? `paket-${pe.adisyonId}` : "paket-yeni"} masa={{ masaId: pe.adisyonId ?? 0, ad: "", bolgeId: 0, bolgeAd: "" }} adisyonId={pe.adisyonId}
            paket={pe.adisyonId ? null : pe.yeni} yenile={yenile} onGeri={masadanCik} onDegisti={() => void oku()} api={GARSON_PAKET_API} yerlesim="telefon" carpanSor cikisUyarisi
            geriSinyali={geriSinyali} saklamaOnEki={paketOnEki} yukseklik="calc(100dvh - 64px)"
            onAdisyonAcildi={(id) => { setPaketEkran({ adisyonId: id, yeni: null }); void oku(); }} />
        </div>
        {bildirimKutusu}
      </div>
    );
  }
  if (acik && durum) {
    const b = durum.bolgeler.find((x) => x.bolgeId === acik.bolgeId);
    return (
      <div style={{ minHeight: "100dvh", background: "#f8fafc" }}>
        {ust}
        <div className="p-2">
          <AdisyonSiparis key={acik.masaId} masa={{ masaId: acik.masaId, ad: acik.ad, bolgeId: acik.bolgeId, bolgeAd: b?.ad || "" }} adisyonId={acik.adisyon?.adisyonId ?? null} yenile={yenile}
            onMasaGit={async (id) => { const d = await GarsonService.masalar().catch(() => null); if (!d) return; setDurum(d); for (const x of d.bolgeler) { const m = x.masalar.find((y) => y.masaId === id); if (m) setAcik(m); } }}
            onGeri={masadanCik} onDegisti={() => void oku()} api={GARSON_API} yerlesim="telefon" carpanSor cikisUyarisi geriSinyali={geriSinyali} saklamaOnEki={saklamaOnEki} yukseklik="calc(100dvh - 64px)" />
        </div>
        {bildirimKutusu}
      </div>
    );
  }
  return (
    <div style={{ minHeight: "100dvh", background: "#f8fafc" }}>
      {ust}
      <EskiUygulamaUyarisi tur="garson" className="m-2" />
      {baglanti === "kopuk" && <Alert variant="danger" className="py-1 px-2 small m-2">Sunucuyla bağlantı yok.</Alert>}
      {mutfakFisUyarisi(durum?.mutfakFis) && <Alert variant="warning" className="py-1 px-2 small m-2" role="alert" aria-label="Mutfak fişi uyarısı">{mutfakFisUyarisi(durum?.mutfakFis)}</Alert>}
      {(bekleyenler.size > 0 || bekleyenPaketler.size > 0 || !!yeniPaketBekleyen) && (
        <Alert className="py-2 px-2 small m-2 fw-semibold" role="alert" aria-label="Gönderilmemiş sipariş uyarısı" style={{ background: "#fef3c7", borderColor: "#f59e0b", color: "#78350f" }}>
          Mutfağa gönderilmemiş sipariş: {bekleyenYazilari(bekleyenler, bekleyenPaketler, yeniPaketBekleyen).join(", ")}. {bekleyenPaketler.size || yeniPaketBekleyen ? "Masaya / pakete" : "Masaya"} girip "Gönder"e basın.
        </Alert>
      )}
      <div className="p-2">
        <div className="d-flex gap-2 overflow-auto pb-2" role="tablist" aria-label="Bölgeler">
          {(durum?.bolgeler || []).map((x) => {
            const s = !paketSekme && bolge === x.bolgeId;
            // Bu alanda bu telefonda gönderilmemiş sipariş varsa sekmede sarı nokta (öbür alandaki masa da gözden kaçmasın)
            const bekleyenVar = x.masalar.some((m) => bekleyenler.has(m.masaId));
            return (
              <button key={x.bolgeId} type="button" role="tab" aria-selected={s} aria-label={`${x.ad}${bekleyenVar ? " (gönderilmemiş sipariş var)" : ""}`}
                onClick={() => { setPaketSekme(false); setBolgeSecimi(x.bolgeId); sonAlanYaz(GARSON_SON_ALAN, x.bolgeId); }}
                style={{ whiteSpace: "nowrap", borderRadius: 20, padding: "8px 16px", border: `1px solid ${s ? "#1e293b" : "#cbd5e1"}`, background: s ? "#1e293b" : "#fff", color: s ? "#fff" : "#1e293b", fontWeight: 600 }}>
                {x.ad}{bekleyenVar && <span aria-hidden style={{ display: "inline-block", width: 10, height: 10, borderRadius: 5, background: "#f59e0b", marginLeft: 6, verticalAlign: "middle" }} />}
              </button>
            );
          })}
          {/* Paket / gel-al (§16 PK1): alan sekmelerinin sonunda, süren sipariş sayısıyla */}
          {(() => {
            const bekleyenVar = bekleyenPaketler.size > 0 || !!yeniPaketBekleyen;
            return (
              <button type="button" role="tab" aria-selected={paketSekme} aria-label={`Paket / Gel-al${bekleyenVar ? " (gönderilmemiş sipariş var)" : ""}`} onClick={() => setPaketSekme(true)}
                style={{ whiteSpace: "nowrap", borderRadius: 20, padding: "8px 14px", border: `1px solid ${paketSekme ? "#0f766e" : "#99f6e4"}`, background: paketSekme ? "#0f766e" : "#f0fdfa", color: paketSekme ? "#fff" : "#0f766e", fontWeight: 700 }}>
                Paket / Gel-al <span style={{ marginLeft: 4, borderRadius: 10, padding: "0 7px", fontSize: 12, background: paketSekme ? "#fff" : "#ccfbf1", color: "#0f766e" }}>{paketler?.aktif.length ?? 0}</span>
                {bekleyenVar && <span aria-hidden style={{ display: "inline-block", width: 10, height: 10, borderRadius: 5, background: "#f59e0b", marginLeft: 6, verticalAlign: "middle" }} />}
              </button>
            );
          })()}
        </div>
        {paketSekme ? (
          <>
            <PaketPaneli liste={paketler} buyuk bekleyen={bekleyenPaketler} yeniBekleyen={yeniPaketBekleyen}
              yeniYetkisi={!!garson?.yetkiler.includes("paket")} yetkisizYazi="Yeni paket / gel-al açma yetkiniz yok (yöneticiniz Tanımlar › Garsonlar'dan verir). Süren siparişlere girebilirsiniz."
              onAc={(p) => setPaketEkran({ adisyonId: p.adisyonId, yeni: null })}
              onYeni={(tur) => {
                const y = bekleyenYeniPaket(paketOnEki);
                if (y?.belirsiz) { window.alert("Önceki yeni paketin gönderimi sonuçlanmadı. Önce onu açıp gönderin."); return; }
                if (y && !window.confirm(`Gönderilmemiş yeni ${y.paket?.tur === 3 ? "gel-al" : "paket"}${y.paket ? ` (${y.paket.ad})` : ""} var: ${y.kalem} kalem.\n\nSilinip yeni sipariş açılsın mı? Silinen ürünler mutfağa gitmez.`)) return;
                setPaketSorusu({ tur, devam: false });
              }}
              onYeniBekleyen={() => {
                const y = bekleyenYeniPaket(paketOnEki);
                if (!y) return;
                if (y.paket) setPaketEkran({ adisyonId: null, yeni: y.paket });
                else setPaketSorusu({ tur: 2, devam: true }); // müşterisi saklanmamış (eski kayıt): yeniden sorulur, ürünler kalır
              }}
              onDurum={async (p, d) => {
                try { await GarsonService.paketDurum(p.adisyonId, d); } catch (e: any) { window.alert(e?.message || "Durum değiştirilemedi."); }
                void oku();
              }} />
            {/* Listeden düşmüş (kapanmış / teslim edilmiş) pakette kalan gönderilmemiş sipariş: açılıp gönderilir ya da silinir */}
            {paketler && [...bekleyenPaketler.entries()].filter(([id]) => !paketler.aktif.some((p) => p.adisyonId === id)).map(([id, b]) => (
              <div key={id} role="button" tabIndex={0} onClick={() => setPaketEkran({ adisyonId: id, yeni: null })} onKeyDown={(e) => { if (e.key === "Enter") setPaketEkran({ adisyonId: id, yeni: null }); }}
                style={{ border: "2px dashed #f59e0b", background: "#fffbeb", borderRadius: 10, padding: "8px 10px", marginTop: 8, cursor: "pointer", color: "#78350f" }}>
                <div className="fw-bold">Paket #{id} — listede yok (kapanmış olabilir)</div>
                <div className="small">Bu telefonda gönderilmemiş {b.kalem} kalem. Açıp gönderin ya da "← Paketler"den silin.</div>
              </div>
            ))}
          </>
        ) : !durum ? <Spinner size="sm" />
          : !durum.bolgeler.length ? <div className="small text-muted">Henüz masa yok.</div>
          : telefon ? <MasaIzgarasi durum={durum} bolge={bolge} onSec={setAcik} buyuk bekleyen={bekleyenler} />
          : <MasaPlani key={bolge ?? 0} masalar={durum.bolgeler.find((x) => x.bolgeId === bolge)?.masalar || []} onSec={setAcik} bekleyen={bekleyenler} />}
      </div>
      <PaketMusteriModal acik={!!paketSorusu} tur={paketSorusu?.tur || 2} baslik={paketSorusu?.tur === 3 ? "Yeni gel-al siparişi" : "Yeni paket servis"} musteriBul={GarsonService.paketMusteri}
        onOnay={async (b) => {
          // Yeni sipariş: bu telefondaki eski açılmamış paket sepeti temizlenir (kullanıcı onayladı); "devam"da ürünler kalır
          if (!paketSorusu?.devam) bekleyenYaz(0, BOS_SEPET, paketOnEki);
          setPaketSorusu(null);
          setPaketEkran({ adisyonId: null, yeni: b });
        }}
        kapat={() => setPaketSorusu(null)} />
      {bildirimKutusu}
    </div>
  );
};

export default GarsonPage;
