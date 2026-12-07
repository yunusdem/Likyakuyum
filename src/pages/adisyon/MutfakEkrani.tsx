import React, { useCallback, useEffect, useRef, useState } from "react";
import { IconAlertTriangle, IconArrowBackUp, IconCheck, IconChefHat, IconVolume, IconVolumeOff, IconWifi, IconWifiOff } from "@tabler/icons-react";
import { AdisyonOlayi, MutfakGrubu, MutfakSiparisleri, OlayBaglantisi } from "../../services/adisyonService";
import { miktarMetni } from "./mutfakFis";
import { bekleyenSayisi, dokunusKabul, duzenImzasi, iptalKimlikleri, kalemImzalari, siraliOkuyucu, tamamenIptal, yeniIptalVar, yeniSiparisVar } from "./mutfakEkranMantik";

/** Geçen süre rengi: 0–9 dk yeşil, 10–19 sarı, 20+ kırmızı */
export const sureRengi = (dk: number) => (dk >= 20 ? "#dc2626" : dk >= 10 ? "#d97706" : "#16a34a");

/**
 * Ses (yeni sipariş bip'i, iptal alarmı). O15 (26.11.2026 denetimi): tek ses bağlamı paylaşılır — her bipte yeni bağlam açılınca tarayıcı
 * birkaç taneden sonra yenisini reddediyor, gün içinde ses kesiliyordu. Tarayıcı sesi ancak ekrana bir dokunuştan sonra açar (§17 İ7):
 * dokunulana kadar "sesi açmak için dokunun" şeridi görünür; ilk dokunuşta bağlam açılır.
 */
let sesBaglami: any = null;
const baglam = () => {
  const C = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!C) return null;
  if (!sesBaglami || sesBaglami.state === "closed") sesBaglami = new C();
  if (sesBaglami.state === "suspended") void sesBaglami.resume().catch(() => undefined);
  return sesBaglami;
};
const ton = (frekans: number, bas: number, sure: number, guc = 0.25) => {
  try {
    const a = baglam();
    if (!a) return;
    const o = a.createOscillator(), g = a.createGain();
    o.frequency.value = frekans; o.connect(g); g.connect(a.destination);
    g.gain.setValueAtTime(guc, a.currentTime + bas);
    o.start(a.currentTime + bas); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + bas + sure); o.stop(a.currentTime + bas + sure);
  } catch { /* ses yok */ }
};
const bip = () => ton(880, 0, 0.5);
/** İptal alarmı (S7): inen iki ton, iki kez — yeni sipariş bip'inden ayırt edilsin */
const iptalAlarmi = () => { for (let i = 0; i < 2; i++) { ton(660, i * 0.7, 0.3, 0.35); ton(440, i * 0.7 + 0.32, 0.35, 0.35); } };
const sesAcik = () => !!sesBaglami && sesBaglami.state === "running";

/**
 * Mutfak ekranı panosu (docs/TICARI_ADISYON_YOL_HARITASI.md, TA30, D5; §17 İ7). Sunucu uçları dışarıdan (KDS bağlantısı ya da PC oturumu).
 * Siparişler gönderim sırasıyla (en eski önde); kaleme dokunmak hazır yapar, "Tümü hazır" grubu kapatır; hazırlar son 30 dk görünür ve
 * geri alınabilir; iptal edilen kalem 5 dk kırmızı "İPTAL" (alarm sesiyle). Olay akışıyla anında yenilenir, akış yoksa 5 sn'de bir yoklar.
 * Ekran açık tutulur (Wake Lock; destekleyen tarayıcıda).
 */
export const MutfakEkrani: React.FC<{
  baslik: string;
  yukle: () => Promise<MutfakSiparisleri>;
  hazir: (kalemIdler: number[], hazir: boolean) => Promise<unknown>;
  olayBaglan: (cb: { olay: (l: AdisyonOlayi[]) => void; durum: (d: OlayBaglantisi) => void }) => () => void;
  ust?: React.ReactNode;
  tamEkran?: boolean;
}> = ({ baslik, yukle, hazir, olayBaglan, ust, tamEkran }) => {
  const [veri, setVeri] = useState<MutfakSiparisleri | null>(null);
  const [okunma, setOkunma] = useState(Date.now());
  const [simdi, setSimdi] = useState(Date.now());
  const [baglanti, setBaglanti] = useState<OlayBaglantisi>("baglaniyor");
  const [ses, setSes] = useState(() => localStorage.getItem("likya_kds_ses") !== "0");
  const [sesHazir, setSesHazir] = useState(() => sesAcik() || !!(navigator as any).userActivation?.hasBeenActive);
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState<Set<number>>(new Set());
  const bilinenImza = useRef<Set<string> | null>(null);
  const bilinenIptal = useRef<Set<number> | null>(null);
  const sira = useRef(siraliOkuyucu());
  const duzen = useRef({ imza: "", degisim: 0 });
  // O15: ses tercihi ref ile okunur — ses düğmesi okuma işlevini (ve ona bağlı canlı akışı) yeniden kurdurup bağlantıyı koparmasın
  const sesRef = useRef(ses);
  sesRef.current = ses;

  const oku = useCallback(async () => {
    const n = sira.current.basla();
    try {
      const v = await yukle();
      // M11: geç dönen eski yanıt yenisinin üstüne yazmaz
      if (!sira.current.gecerli(n)) return;
      if (sesRef.current) {
        if (yeniIptalVar(bilinenIptal.current, v)) iptalAlarmi();
        else if (yeniSiparisVar(bilinenImza.current, v)) bip();
      }
      bilinenImza.current = kalemImzalari(v);
      bilinenIptal.current = iptalKimlikleri(v);
      const imza = duzenImzasi(v);
      if (imza !== duzen.current.imza) duzen.current = { imza, degisim: Date.now() };
      setVeri(v); setOkunma(Date.now()); setHata(null);
    } catch (e: any) {
      if (sira.current.gecerli(n)) setHata(e?.message || "Siparişler alınamadı.");
    }
  }, [yukle]);
  useEffect(() => { void oku(); }, [oku]);
  useEffect(() => olayBaglan({ olay: () => void oku(), durum: setBaglanti }), [olayBaglan, oku]);
  // Canlıyken de dakikada bir güvenlik yenilemesi: akış bir olayı kaçırsa ya da "hazır" kartlarının 30 dk'sı dolsa ekran bayat kalmaz
  useEffect(() => { let n = 0; const t = setInterval(() => { setSimdi(Date.now()); n++; if (baglanti !== "canli" || n % 2 === 0) void oku(); }, baglanti === "canli" ? 30_000 : 5_000); return () => clearInterval(t); }, [baglanti, oku]);

  // Ekran uyanık (§17 İ7 S5): tablet kararıp kilitlenince sayfa uyur, sipariş görünmez. Sekme geri gelince ve ilk dokunuşta yeniden istenir.
  useEffect(() => {
    let kilit: any = null;
    let bitti = false;
    const al = async () => {
      try {
        const wl = (navigator as any).wakeLock;
        if (!wl || document.visibilityState !== "visible" || (kilit && !kilit.released)) return;
        kilit = await wl.request("screen");
        if (bitti) void kilit.release().catch(() => undefined);
      } catch { /* desteklenmiyor / izin yok */ }
    };
    void al();
    const gorunurluk = () => { if (document.visibilityState === "visible") { void al(); void oku(); } };
    document.addEventListener("visibilitychange", gorunurluk);
    window.addEventListener("pointerdown", al, { passive: true });
    return () => { bitti = true; document.removeEventListener("visibilitychange", gorunurluk); window.removeEventListener("pointerdown", al); void kilit?.release?.().catch(() => undefined); };
  }, [oku]);

  // Ses izni: ilk dokunuşta ses bağlamı açılır (iPhone / iPad dokunuş içinde çalınan sesle açar)
  useEffect(() => {
    if (sesHazir) return;
    const ac = () => { ton(440, 0, 0.05, 0.0005); setSesHazir(true); };
    window.addEventListener("pointerdown", ac, { once: true });
    return () => window.removeEventListener("pointerdown", ac);
  }, [sesHazir]);

  // simdi 30 sn'de bir ilerler, okunma her okumada: okumadan hemen sonra fark eksidir → 0'ın altına inmez (yeni sipariş "−1 dk" görünüyordu)
  const dk = (g: MutfakGrubu) => g.dakika + Math.max(0, Math.floor((simdi - okunma) / 60000));
  const degistir = async (ids: number[], h: boolean) => {
    // M8: yalnız ızgara az önce kaydıysa dokunuş yok sayılır (parmak altındaki kart başka masanın olabilir)
    if (!dokunusKabul(Date.now(), duzen.current.degisim)) return;
    setMesgul((s) => new Set([...s, ...ids]));
    try { await hazir(ids, h); await oku(); } catch (e: any) { setHata(e?.message || "Kaydedilemedi."); }
    finally { setMesgul((s) => { const n = new Set(s); ids.forEach((i) => n.delete(i)); return n; }); }
  };

  const kart = (g: MutfakGrubu, hazirBolumu: boolean) => {
    const sure = dk(g);
    const iptalKart = tamamenIptal(g);
    const renk = iptalKart ? "#b91c1c" : hazirBolumu ? "#64748b" : sureRengi(sure);
    const bekleyenler = g.kalemler.filter((k) => k.durum === 1 && !k.iptal);
    return (
      <div key={g.anahtar} style={{ background: "#ffffff", borderRadius: 12, overflow: "hidden", border: `3px solid ${renk}`, display: "flex", flexDirection: "column", opacity: hazirBolumu ? 0.85 : 1 }}>
        <div style={{ background: renk, color: "#fff", padding: "6px 10px", display: "flex", alignItems: "baseline", gap: 8 }}>
          <span style={{ fontSize: hazirBolumu ? 18 : 24, fontWeight: 800 }}>{g.masa ? `Masa ${g.masa}` : `${g.adisyonTuru === 3 ? "Gel-al" : "Paket"}${g.musteri ? ` · ${g.musteri}` : ""}`}</span>
          <span style={{ fontSize: 12, opacity: 0.9 }}>{g.bolge}</span>
          <span style={{ marginLeft: "auto", fontSize: hazirBolumu ? 14 : 20, fontWeight: 800 }}>{iptalKart ? "İPTAL" : hazirBolumu ? "Hazır" : `${sure} dk`}</span>
        </div>
        <div style={{ fontSize: 11, color: "#475569", padding: "2px 10px", display: "flex", justifyContent: "space-between" }}><span>{g.adisyonNo}</span><span>{g.garson}</span>{!tamEkran && <span>{g.yer}</span>}</div>
        <div style={{ flex: 1 }}>
          {g.kalemler.map((k) => {
            if (k.iptal) {
              // S7: iptal edilen kalem 5 dk kırmızı, üstü çizili; dokunulmaz
              return (
                <div key={k.kalemId} role="note" aria-label={`${k.ad} iptal edildi`} style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "8px 10px", borderTop: "1px solid #fecaca", background: "#fee2e2", color: "#7f1d1d" }}>
                  <span style={{ fontSize: 20, fontWeight: 800, minWidth: 54, textDecoration: "line-through" }}>{miktarMetni(k.miktar, k.birim)}</span>
                  <span style={{ flex: 1 }}>
                    <span style={{ fontSize: 18, fontWeight: 700, textDecoration: "line-through" }}>{k.ad}{k.porsiyon ? ` (${k.porsiyon})` : ""}</span>
                    {k.secim && <div style={{ fontSize: 14, textDecoration: "line-through" }}>{k.secim}</div>}
                  </span>
                  <span style={{ background: "#b91c1c", color: "#fff", fontWeight: 800, fontSize: 14, borderRadius: 6, padding: "2px 8px", whiteSpace: "nowrap" }}>İPTAL</span>
                </div>
              );
            }
            const h = k.durum === 2;
            return (
              <button key={k.kalemId} type="button" disabled={mesgul.has(k.kalemId)} onClick={() => void degistir([k.kalemId], !h)} aria-label={`${k.ad} ${h ? "hazır, geri al" : "hazır yap"}`}
                style={{ display: "flex", width: "100%", textAlign: "left", gap: 8, alignItems: "flex-start", padding: "8px 10px", border: 0, borderTop: "1px solid #e2e8f0", background: h ? "#f0fdf4" : "#ffffff", color: "#0f172a" }}>
                <span style={{ fontSize: 20, fontWeight: 800, minWidth: 54, textDecoration: h ? "line-through" : undefined }}>{miktarMetni(k.miktar, k.birim)}</span>
                <span style={{ flex: 1 }}>
                  <span style={{ fontSize: 18, fontWeight: 700, textDecoration: h ? "line-through" : undefined }}>{k.ad}{k.porsiyon ? ` (${k.porsiyon})` : ""}</span>
                  {k.secim && <div style={{ fontSize: 14, color: "#334155" }}>{k.secim}</div>}
                  {k.notu && <div style={{ fontSize: 15, fontWeight: 800, color: "#b91c1c" }}>NOT: {k.notu}</div>}
                </span>
                {h ? <IconArrowBackUp size={22} color="#64748b" /> : <IconCheck size={22} color="#16a34a" />}
              </button>
            );
          })}
        </div>
        {!hazirBolumu && bekleyenler.length > 1 && (
          <button type="button" onClick={() => void degistir(bekleyenler.map((k) => k.kalemId), true)} style={{ border: 0, background: "#16a34a", color: "#fff", fontSize: 18, fontWeight: 800, padding: 10 }}>
            Tümü hazır ({bekleyenler.length})
          </button>
        )}
      </div>
    );
  };

  const sayi = bekleyenSayisi(veri);
  return (
    <div style={{ background: "#0f172a", minHeight: tamEkran ? "100dvh" : "calc(100vh - 140px)", padding: 10, borderRadius: tamEkran ? 0 : 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#fff", marginBottom: 10, flexWrap: "wrap" }}>
        <IconChefHat size={26} color="#fda4af" />
        <span style={{ fontSize: 22, fontWeight: 800 }}>{baslik}</span>
        <span style={{ color: baglanti === "canli" ? "#4ade80" : baglanti === "kopuk" ? "#f87171" : "#fbbf24", display: "flex", alignItems: "center", gap: 4, fontSize: 13 }}>
          {baglanti === "kopuk" ? <IconWifiOff size={16} /> : <IconWifi size={16} />}{baglanti === "canli" ? "Canlı" : baglanti === "kopuk" ? "Bağlantı yok" : "Yoklama"}
        </span>
        <span style={{ fontSize: 14, opacity: 0.85 }}>{veri ? `${sayi} sipariş bekliyor` : ""}</span>
        <span style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
          {ust}
          <button type="button" aria-label={ses ? "Sesi kapat" : "Sesi aç"} onClick={() => { const y = !ses; setSes(y); localStorage.setItem("likya_kds_ses", y ? "1" : "0"); if (y) bip(); }}
            style={{ background: "transparent", border: "1px solid #475569", color: "#fff", borderRadius: 8, padding: "4px 8px" }}>{ses ? <IconVolume size={18} /> : <IconVolumeOff size={18} />}</button>
        </span>
      </div>
      {ses && !sesHazir && (
        <div role="status" style={{ background: "#1e3a8a", color: "#fff", padding: "8px 12px", borderRadius: 8, marginBottom: 8, display: "flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
          <IconVolumeOff size={18} /> Yeni sipariş sesi için ekrana bir kez dokunun (tarayıcı sesi dokunuştan önce açmıyor).
        </div>
      )}
      {veri?.uyari && (
        <div role="alert" style={{ background: "#78350f", color: "#fff", padding: "8px 12px", borderRadius: 8, marginBottom: 8, display: "flex", gap: 8, alignItems: "flex-start" }}>
          <IconAlertTriangle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            Bu ürünler hiçbir mutfak ekranına düşmüyor:{" "}
            <b>{[...veri.uyari.gruplar.slice(0, 6), ...(veri.uyari.gruplar.length > 6 ? [`+${veri.uyari.gruplar.length - 6} grup`] : []), ...(veri.uyari.grupsuzUrun ? [`${veri.uyari.grupsuzUrun} grupsuz ürün`] : [])].join(", ")}</b>.
            {" "}Yönetici: Adisyon › Tanımlar › Hazırlık yerleri'nden yer seçin ya da Adisyon › Ayarlar'da varsayılan mutfak ekranını belirleyin.
          </span>
        </div>
      )}
      {hata && <div style={{ background: "#7f1d1d", color: "#fff", padding: "6px 10px", borderRadius: 8, marginBottom: 8 }}>{hata}</div>}
      {veri && !veri.bekleyen.length && <div style={{ color: "#94a3b8", fontSize: 20, textAlign: "center", padding: 40 }}>Bekleyen sipariş yok.</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 10, alignItems: "start" }}>
        {veri?.bekleyen.map((g) => kart(g, false))}
      </div>
      {!!veri?.hazir.length && (
        <>
          <div style={{ color: "#94a3b8", fontWeight: 700, margin: "16px 0 8px" }}>Hazır (son 30 dk) — yanlışlıkla işaretlediyseniz kaleme dokunup geri alın</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 8, alignItems: "start" }}>{veri.hazir.map((g) => kart(g, true))}</div>
        </>
      )}
    </div>
  );
};

export default MutfakEkrani;
