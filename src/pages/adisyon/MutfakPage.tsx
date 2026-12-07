import React, { useCallback, useEffect, useState } from "react";
import { Spinner } from "react-bootstrap";
import { adisyonOlaylarinaBaglan } from "../../services/adisyonService";
import { MutfakService, mutfakJeton, mutfakMusteriNo } from "../../services/mutfakService";
import { MutfakEkrani } from "./MutfakEkrani";
import { acilisBeklemesi } from "./mutfakEkranMantik";
import { TelefonaYukleYuzen } from "./TelefonaYukle";
import { adrestekiMusteriNo, musteriNoGecerli, uygulamaKimligiKur } from "./uygulamaKurulum";

/** Jeton yenileme aralığı (§17 İ7 M4): 12 saat (jeton 30 gün) */
const YENILEME_MS = 12 * 60 * 60 * 1000;

const ekranStili: React.CSSProperties = { minHeight: "100dvh", background: "#0f172a", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 };
const kutuStili: React.CSSProperties = { width: "100%", fontSize: 22, padding: "10px 12px", borderRadius: 10, border: "1px solid #475569", background: "#111827", color: "#fff", letterSpacing: 1 };

/**
 * Mutfak ekranı bağlantısı (docs/TICARI_ADISYON_YOL_HARITASI.md, TA30, D5; §17 İ7). İki yol:
 *  - Bağlantı: /mutfak?m=<müşteri no>#k=<anahtar> (anahtar girişten sonra adres satırından silinir, jeton bu tarayıcıda kalır).
 *  - Kodla bağlama: müşteri no + yöneticinin Tanımlar › Hazırlık yerleri'nden verdiği 8 haneli kod. iPhone / iPad'de ana ekrana eklenen
 *    simge Safari'nin belleğini görmez; simgeden açılış bağlantısız /mutfak'tır → ekran eskiden hiç bağlanamıyordu.
 * Açılış hatasında (Wi-Fi, sunucu yeniden başlıyor) kendiliğinden yeniden denenir (M3); bağlantı yenilenince / kapatılınca ekran donmaz,
 * kodla bağlama formuna nedeniyle döner (M4); jeton açılışta ve 12 saatte bir yenilenir.
 */
export const MutfakPage: React.FC = () => {
  const [durum, setDurum] = useState<"giris" | "baglanti" | "hata" | "hazir">("giris");
  const [hata, setHata] = useState<string | null>(null);
  const [mesaj, setMesaj] = useState<string | null>(null);
  const [yer, setYer] = useState<{ yer: string; kisaAd: string } | null>(null);
  const [deneme, setDeneme] = useState(0);
  const [kalan, setKalan] = useState(0);
  const [musteriNo, setMusteriNo] = useState(() => adrestekiMusteriNo(window.location.search) || mutfakMusteriNo.oku());
  const [kod, setKod] = useState("");
  const [bagliyor, setBagliyor] = useState(false);
  const [kodHata, setKodHata] = useState<string | null>(null);
  const baglantiyaDon = useCallback((m: string | null) => { setMesaj(m); setYer(null); setDurum("baglanti"); }, []);

  // §17 İ5 S9-c: bağlı tablette adres /mutfak?m=<no> olur, manifestin açılış adresi de müşteri noyu taşır (tablete yüklenen simge
  // müşteri noyu bilir; iPad'de simgenin ayrı belleğinde kodla bağlama formu müşteri noyu dolu açar). Bağlanana kadar saklı no.
  const [kimlikNo, setKimlikNo] = useState<string | undefined>(undefined);
  useEffect(() => uygulamaKimligiKur("mutfak", kimlikNo), [kimlikNo]);
  useEffect(() => {
    if (durum !== "hazir") return;
    const no = mutfakMusteriNo.oku().replace(/\s+/g, "");
    if (!musteriNoGecerli(no)) return;
    if (adrestekiMusteriNo(window.location.search) !== no) window.history.replaceState(null, "", `/mutfak?m=${encodeURIComponent(no)}`);
    setKimlikNo(no);
  }, [durum]);

  const ac = useCallback(async () => {
    const m = new URLSearchParams(window.location.search).get("m") || "";
    const k = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("k") || "";
    try {
      if (m && k) {
        try {
          const r = await MutfakService.giris(m, k);
          mutfakJeton.yaz(r.token);
          mutfakMusteriNo.yaz(m);
          window.history.replaceState(null, "", "/mutfak");
          setYer({ yer: r.yer, kisaAd: r.kisaAd });
          setDurum("hazir");
          return;
        } catch (e: any) {
          if (e?.status !== 401) throw e;
          // Bağlantı geçersiz: anahtar adresten silinir (müşteri no form için kalır); bu tablette çalışan jeton varsa onunla sürer
          window.history.replaceState(null, "", `/mutfak?m=${encodeURIComponent(m)}`);
          if (!mutfakJeton.oku()) { baglantiyaDon(e?.message || "Bağlantı geçersiz."); return; }
        }
      }
      if (!mutfakJeton.oku()) { baglantiyaDon(null); return; }
      setYer(await MutfakService.ben());
      setDurum("hazir");
    } catch (e: any) {
      if (e?.status === 401 || e?.status === 403) { baglantiyaDon(e?.message || "Bu mutfak ekranının bağlantısı geçersiz."); return; }
      setHata(e?.message || "Bağlantı açılamadı.");
      setDurum("hata");
    }
  }, [baglantiyaDon]);
  useEffect(() => { void ac(); }, [ac]);

  // M3: açılış hatası (sunucuya ulaşılamadı, 5xx) — artan beklemeyle kendiliğinden yeniden dene; "Yeniden dene" hemen dener
  useEffect(() => {
    if (durum !== "hata") return;
    const sn = acilisBeklemesi(deneme + 1);
    setKalan(sn);
    const t = setInterval(() => setKalan((x) => Math.max(0, x - 1)), 1000);
    const z = setTimeout(() => { setDeneme((d) => d + 1); setDurum("giris"); void ac(); }, sn * 1000);
    return () => { clearInterval(t); clearTimeout(z); };
  }, [durum, deneme, ac]);
  useEffect(() => { if (durum === "hazir") setDeneme(0); }, [durum]);

  // M4: kayan 30 gün — açılışta ve 12 saatte bir yenile (başarısızlık sessiz; 401 ise ekranın kendi okuması formu açar)
  useEffect(() => {
    if (durum !== "hazir") return;
    const yenile = () => { MutfakService.yenile().then((r) => mutfakJeton.yaz(r.token)).catch(() => undefined); };
    yenile();
    const t = setInterval(yenile, YENILEME_MS);
    return () => clearInterval(t);
  }, [durum]);

  // Kullanım sırasında bağlantı geçersiz olursa (yönetici yeniledi / kapattı, yer pasif) eski kartlarla donmak yerine forma dön
  const yukle = useCallback(async () => {
    try { return await MutfakService.siparisler(); } catch (e: any) {
      if (e?.status === 401 || e?.status === 403) { baglantiyaDon(e?.message || "Bu mutfak ekranının bağlantısı geçersiz."); }
      throw e;
    }
  }, [baglantiyaDon]);
  const hazir = useCallback((ids: number[], h: boolean) => MutfakService.hazir(ids, h), []);
  const olayBaglan = useCallback((cb: any) => adisyonOlaylarinaBaglan(cb, "/mutfak/olaylar", () => ({ Accept: "text/event-stream", Authorization: `Bearer ${mutfakJeton.oku() || ""}` })), []);

  const kodlaBagla = async (e: React.FormEvent) => {
    e.preventDefault();
    const m = musteriNo.replace(/\s+/g, ""), k = kod.replace(/\D/g, "");
    if (!m) { setKodHata("Müşteri numarasını yazın."); return; }
    if (k.length !== 8) { setKodHata("Kod 8 hanelidir."); return; }
    setBagliyor(true); setKodHata(null);
    try {
      const r = await MutfakService.kodlaGiris(m, k);
      mutfakJeton.yaz(r.token);
      mutfakMusteriNo.yaz(m);
      window.history.replaceState(null, "", "/mutfak");
      setKod(""); setMesaj(null);
      setYer({ yer: r.yer, kisaAd: r.kisaAd });
      setDurum("hazir");
    } catch (x: any) { setKodHata(x?.message || "Bağlanamadı."); }
    finally { setBagliyor(false); }
  };

  if (durum === "giris") return <div style={ekranStili}><Spinner variant="light" /></div>;
  if (durum === "hata") {
    return (
      <div style={{ ...ekranStili, flexDirection: "column", gap: 16, textAlign: "center", fontSize: 18 }}>
        <div>{hata}</div>
        <div style={{ color: "#94a3b8", fontSize: 15 }}>{kalan > 0 ? `${kalan} sn sonra yeniden denenecek.` : "Yeniden deneniyor…"}</div>
        <button type="button" onClick={() => { setDurum("giris"); void ac(); }} style={{ fontSize: 18, fontWeight: 800, padding: "10px 24px", borderRadius: 10, border: 0, background: "#16a34a", color: "#fff" }}>Yeniden dene</button>
      </div>
    );
  }
  if (durum === "baglanti") {
    return (
      <div style={ekranStili}>
        <form onSubmit={(e) => void kodlaBagla(e)} style={{ width: "100%", maxWidth: 420, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: 24, fontWeight: 800 }}>Mutfak ekranını bağlayın</div>
          {mesaj && <div role="alert" style={{ background: "#7f1d1d", padding: "8px 12px", borderRadius: 8 }}>{mesaj}</div>}
          <label style={{ fontSize: 14, color: "#cbd5e1" }}>Müşteri numarası
            <input aria-label="Müşteri numarası" value={musteriNo} onChange={(e) => setMusteriNo(e.target.value)} autoComplete="off" autoCapitalize="characters" style={{ ...kutuStili, marginTop: 4 }} />
          </label>
          <label style={{ fontSize: 14, color: "#cbd5e1" }}>Bağlantı kodu (8 hane)
            <input aria-label="Bağlantı kodu" value={kod} inputMode="numeric" autoComplete="one-time-code" maxLength={9} placeholder="1234 5678"
              onChange={(e) => { const d = e.target.value.replace(/\D/g, "").slice(0, 8); setKod(d.length > 4 ? `${d.slice(0, 4)} ${d.slice(4)}` : d); }} style={{ ...kutuStili, marginTop: 4, fontSize: 28, letterSpacing: 4 }} />
          </label>
          {kodHata && <div role="alert" style={{ color: "#fca5a5" }}>{kodHata}</div>}
          <button type="submit" disabled={bagliyor} style={{ fontSize: 20, fontWeight: 800, padding: 12, borderRadius: 10, border: 0, background: "#16a34a", color: "#fff" }}>{bagliyor ? "Bağlanıyor…" : "Bağla"}</button>
          <div style={{ fontSize: 14, color: "#94a3b8", lineHeight: 1.5 }}>
            Kodu yönetici bilgisayarda <b>Adisyon › Tanımlar › Hazırlık yerleri</b>'nde bu mutfağın satırındaki <b>Kodla bağla</b> düğmesinden alır
            (15 dakika geçerli). Yöneticinin gönderdiği mutfak ekranı bağlantısını açmak da yeterlidir.
          </div>
        </form>
      </div>
    );
  }
  return (
    <>
      <MutfakEkrani baslik={`${yer?.yer} · ${yer?.kisaAd}`} yukle={yukle} hazir={hazir} olayBaglan={olayBaglan} tamEkran />
      {/* Uygulama içi tarayıcıda "Chrome'da aç" yok: anahtar adresten silindi, jeton yalnız bu tarayıcıda */}
      <TelefonaYukleYuzen tur="mutfak" chromeAdresi={null} />
    </>
  );
};

export default MutfakPage;
