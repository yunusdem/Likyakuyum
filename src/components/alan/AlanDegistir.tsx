import React, { useEffect, useRef, useState } from "react";
import { Alert, Button, Modal, Spinner, Table } from "react-bootstrap";
import { IconArrowsExchange, IconDatabase, IconDownload } from "@tabler/icons-react";
import { AlanBilgisi, AlanListesi, AlanYedekBilgisi, AuthService } from "../../services/authService";
import { getEffectiveApiUrl } from "../../services/apiClient";
import { alanKodu } from "../../../Backend/src/utils/alanKodu";
import { alanKisayoluMu, kisayolDisiMi, siradakiAlan } from "../../utils/alanKisayolu";
import { AlanGecisPenceresi, GECIS_BILGI_ANAHTARI } from "./AlanGecisPenceresi";

/**
 * Alan değiştirme ve bulunulan alanın gösterimi. Alan = müşteri noya bağlı veritabanlarından biri (R2026_dvz, A2026_dvz);
 * kodu veritabanı adının "_dvz"siz hali (eski programdaki gibi).
 * - Alan YALNIZ klavyeyle değişir: Ctrl+Alt+Z SORMADAN sıradaki alana geçer (AlanKisayolu, uygulama kökünde; 28.11.2026 AL1,
 *   05.12.2026 docs/ALAN_YEDEK_INDIRME.md AY5–AY6). Yalnız "Çalışma alanı işlemleri yetkisi" olan (ya da yönetici) ve birden çok
 *   alanı bulunan kullanıcıda; geçiş şifre sormaz.
 * - Sol menünün en üstü: "Alan R2026" yazısı (AL2); sağ üst: bulunulan alanın rozeti (herkese).
 * - Sistem Yöneticisinde (bulut firma) yazı ve rozet tıklanır: bulunulan alanın yedeği o an alınıp iner (AY1–AY4).
 * - Tarayıcı sekmesi: "R2026 · FİRMA ADI" (alanliBaslik).
 */

const DB_ANAHTARI = "kuyumcu_erp_active_db";

/** Bulunulan alanın kodu (girişte / alan değiştirmede saklanan veritabanı adından); oturum yoksa boş */
export const bulunulanAlanKodu = (): string => {
  try {
    return alanKodu(localStorage.getItem(DB_ANAHTARI));
  } catch {
    return "";
  }
};

/** Tarayıcı sekmesinin başlığı: alan kodu önde ("R2026 · DEMİRTAŞ DÖVİZ") */
export const alanliBaslik = (ad: string | null | undefined): string => {
  const kod = bulunulanAlanKodu();
  const temiz = String(ad || "").trim();
  if (!kod) return temiz;
  return temiz ? `${kod} · ${temiz}` : kod;
};

// Liste oturum başına bir kez sorulur (düğme, rozet ve üst menü paylaşır). Alan değişince sayfa baştan yüklenir;
// çıkış yapıp başka alana girilirse jeton değiştiği için yeniden sorulur.
let onbellek: { jeton: string | null; soz: Promise<AlanListesi> } | null = null;
const alanListesiniGetir = (): Promise<AlanListesi> => {
  const jeton = AuthService.getToken();
  if (!onbellek || onbellek.jeton !== jeton) {
    const soz = AuthService.alanlar().catch(() => {
      onbellek = null; // hata kalıcı olmasın
      return { gecebilir: false, alanlar: [] } as AlanListesi;
    });
    onbellek = { jeton, soz };
  }
  return onbellek.soz;
};

const useAlanListesi = (): AlanListesi | null => {
  const [liste, setListe] = useState<AlanListesi | null>(null);
  useEffect(() => {
    let iptal = false;
    alanListesiniGetir().then((l) => {
      if (!iptal) setListe(l);
    });
    return () => {
      iptal = true;
    };
  }, []);
  return liste;
};

const STIL = `
  .alan-degistir-kutu { padding: 8px 10px 4px; }
  .alan-degistir-dugme {
    width: 100%; display: flex; align-items: center; gap: 8px; padding: 6px 10px;
    border: 1px solid #cbd5e1; border-radius: 8px; background: #ffffff; color: #0f172a;
    font-size: 12.5px; font-weight: 600; line-height: 1.2; cursor: pointer; transition: background-color .15s, border-color .15s;
  }
  .alan-degistir-dugme:hover { background: #f1f5f9; border-color: #94a3b8; }
  .alan-degistir-dugme.alan-yazisi, .alan-degistir-dugme.alan-yazisi:hover { cursor: default; background: #ffffff; border-color: #cbd5e1; user-select: none; }
  .alan-rozeti-dugme { cursor: pointer; transition: background-color .15s, border-color .15s; }
  .alan-rozeti-dugme:hover { background: #d1fae5 !important; border-color: #6ee7b7 !important; }
  .alan-rozeti-dugme:focus-visible { outline: 2px solid #0284c7; outline-offset: 1px; }
  .alan-gecis-bildirim {
    position: fixed; top: 14px; left: 50%; transform: translateX(-50%); z-index: 2100; display: flex; align-items: center; gap: 10px;
    padding: 10px 16px; border-radius: 10px; background: #0f172a; color: #ffffff; font-size: 13.5px; font-weight: 600;
    box-shadow: 0 10px 30px rgba(15, 23, 42, .35); max-width: min(92vw, 520px);
  }
  .alan-gecis-bildirim.hata { background: #b91c1c; }
  .alan-gecis-bildirim button { background: transparent; border: 0; color: inherit; font-size: 18px; line-height: 1; padding: 0 0 0 6px; opacity: .85; }
  .alan-degistir-dugme .alan-degistir-ikon { color: #b45309; flex-shrink: 0; }
  .alan-degistir-kod {
    margin-left: auto; font-weight: 800; font-size: 12px; color: #047857; background: #ecfdf5;
    border: 1px solid #a7f3d0; border-radius: 6px; padding: 0 6px; white-space: nowrap;
  }
  .alan-degistir-dugme.ust { width: 28px; height: 28px; padding: 0; margin: 0 4px; justify-content: center; flex-shrink: 0; }
  .modal-backdrop.alan-degistir-ortu { z-index: 2005; }
  @media (min-width: 1200px) {
    html.collapsed #miniSidebar .alan-degistir-kutu { padding: 8px 8px 4px; }
    html.collapsed #miniSidebar .alan-degistir-dugme { justify-content: center; padding: 6px 0; }
    html.collapsed #miniSidebar .alan-degistir-metin { display: none !important; }
  }
`;

const boyutYaz = (b: number | null | undefined): string => {
  if (b == null || b <= 0) return "—";
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
};
// Merkezdeki tarih saat dilimsiz saklanır, sürücü UTC diye okur (admin panelindeki tarihYaz ile aynı gösterim)
const tarihYaz = (d: string | null | undefined): string => (d ? new Date(d).toLocaleString("tr-TR", { timeZone: "UTC" }) : "Henüz alınmadı");

/** Dosyayı sayfadan ayrılmadan indirir (açık ekranların "ayrılıyor musunuz" uyarısı tetiklenmesin) */
const dosyaIndir = (adres: string) => {
  const a = document.createElement("a");
  a.href = adres;
  a.download = "";
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 0);
};

/**
 * Alan yedeği penceresi (docs/ALAN_YEDEK_INDIRME.md AY1–AY4): admin panelindeki Yedek bölümünün kullanıcıdaki karşılığı, yalnız
 * "Yedeği İndir". Basınca sunucu bulunulan alanın veritabanını o an yedekler ve dosya iner; firma sunucuda oturumdan çözülür,
 * öteki alanlar ve başka firmalar dosyada yer almaz. Yalnız Sistem Yöneticisinde açılır (sunucu da denetler).
 */
const AlanYedekPenceresi: React.FC<{ show: boolean; onHide: () => void; alan: AlanBilgisi | undefined; kod: string }> = ({
  show,
  onHide,
  alan,
  kod,
}) => {
  const [bilgi, setBilgi] = useState<AlanYedekBilgisi | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const [hata, setHata] = useState("");
  const [tamam, setTamam] = useState("");

  useEffect(() => {
    if (!show) return;
    let iptal = false;
    setHata("");
    setTamam("");
    setBilgi(null);
    AuthService.alanYedekBilgisi()
      .then((b) => !iptal && setBilgi(b))
      .catch((e: any) => !iptal && setHata(e?.message || "Yedek bilgisi getirilemedi."));
    return () => {
      iptal = true;
    };
  }, [show]);

  const indir = async () => {
    if (mesgul) return;
    setMesgul(true);
    setHata("");
    setTamam("");
    try {
      const s = await AuthService.alanYedegi();
      setBilgi({ yedekTarihi: s.yedekTarihi, yedekBoyut: s.yedekBoyut });
      dosyaIndir(`${getEffectiveApiUrl()}${s.yol}`);
      setTamam("Yedek alındı, indirme başladı.");
    } catch (e: any) {
      setHata(e?.message || "Yedek alınamadı.");
    } finally {
      setMesgul(false);
    }
  };

  return (
    <Modal
      show={show}
      onHide={() => !mesgul && onHide()}
      centered
      backdrop={mesgul ? "static" : true}
      // Sol menü çekmecesi (z-index 1055) ve örtüsünün üstünde
      style={{ zIndex: 2010 }}
      backdropClassName="alan-degistir-ortu"
    >
      <Modal.Header closeButton={!mesgul}>
        <Modal.Title className="fs-6 d-flex align-items-center gap-2">
          <IconDatabase size={18} className="text-success" />
          Alan {kod} · Yedek
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <Table size="sm" className="mb-3">
          <tbody>
            {alan?.unvan && (
              <tr>
                <td className="text-muted w-50">Firma</td>
                <td>{alan.unvan}</td>
              </tr>
            )}
            {alan?.dbName && (
              <tr>
                <td className="text-muted w-50">Veritabanı</td>
                <td>{alan.dbName}</td>
              </tr>
            )}
            <tr>
              <td className="text-muted w-50">Son yedek</td>
              <td>{bilgi ? tarihYaz(bilgi.yedekTarihi) : hata ? "—" : <Spinner animation="border" size="sm" />}</td>
            </tr>
            <tr>
              <td className="text-muted">Boyut</td>
              <td>{bilgi ? boyutYaz(bilgi.yedekBoyut) : "—"}</td>
            </tr>
          </tbody>
        </Table>
        <p className="text-muted small mb-3">
          Basınca bu alanın veritabanı o an yedeklenir ve tek dosya (.bak) olarak iner. Dosyada yalnız bu alan bulunur.
        </p>
        {hata && (
          <Alert variant="danger" className="py-2 small">
            {hata}
          </Alert>
        )}
        {tamam && (
          <Alert variant="success" className="py-2 small">
            {tamam}
          </Alert>
        )}
        <Button size="sm" variant="outline-secondary" disabled={mesgul} onClick={indir} className="d-inline-flex align-items-center gap-2">
          {mesgul ? (
            <>
              <Spinner animation="border" size="sm" /> Yedek alınıyor…
            </>
          ) : (
            <>
              <IconDownload size={15} /> Yedeği İndir
            </>
          )}
        </Button>
      </Modal.Body>
    </Modal>
  );
};

/**
 * Sol menüdeki alan yazısı (28.11.2026, docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md AL2): eskiden "Alan Değiştir" düğmesiydi;
 * alan artık yalnız klavyeyle (Ctrl+Alt+Z, AlanKisayolu) değişir. Sistem Yöneticisinde (bulut firma) tıklanır ve alan yedeği
 * penceresini açar (docs/ALAN_YEDEK_INDIRME.md AY1); ötekilerde tıklanmayan "Alan R2026" yazısıdır.
 * yerlesim "kenar": sol menünün en üstü (daraltılmış menüde yalnız simge); "ust": üst menü çubuğu — orada yazıya yer yok ve
 * bulunulan alan hemen alttaki sağ üst rozette yazdığı için bir şey çizilmez. Yetkisiz ya da tek alanlı kullanıcıda çizilmez.
 */
export const AlanDegistirDugmesi: React.FC<{ yerlesim?: "kenar" | "ust" }> = ({ yerlesim = "kenar" }) => {
  const liste = useAlanListesi();
  const [yedekAcik, setYedekAcik] = useState(false);
  if (!liste?.gecebilir || yerlesim === "ust") return null;
  const bulunulan = liste.alanlar.find((a) => a.bulunulan);
  const kod = bulunulan?.alanKodu || bulunulanAlanKodu();
  if (!kod) return null;
  const icerik = (
    <>
      <IconDatabase size={17} strokeWidth={2.2} className="alan-degistir-ikon" />
      <span className="alan-degistir-metin">Alan</span>
      <span className="alan-degistir-kod alan-degistir-metin">{kod}</span>
    </>
  );
  return (
    <>
      <style>{STIL}</style>
      <div className="alan-degistir-kutu flex-shrink-0">
        {liste.yedekIndirebilir ? (
          <button
            type="button"
            className="alan-degistir-dugme"
            title={`Bulunulan alan: ${kod} — yedeği indirmek için tıklayın`}
            aria-label={`Bulunulan alan ${kod}, yedeği indir`}
            onClick={() => setYedekAcik(true)}
          >
            {icerik}
          </button>
        ) : (
          <div className="alan-degistir-dugme alan-yazisi" title={`Bulunulan alan: ${kod}`} aria-label={`Bulunulan alan ${kod}`}>
            {icerik}
          </div>
        )}
      </div>
      {liste.yedekIndirebilir && <AlanYedekPenceresi show={yedekAcik} onHide={() => setYedekAcik(false)} alan={bulunulan} kod={kod} />}
    </>
  );
};

/**
 * Alan değiştirme kısayolu (AL1, AL3; 05.12.2026 AY5–AY6): uygulama kökünde bir kez çizilir. Ctrl+Alt+Z SORMADAN sıradaki alana
 * geçer (iki alanda öteki alan; daha çoğunda listede sonraki, sonuncudan sonra baştaki) ve uygulama yeni alanda baştan açılır.
 * Yetkisiz ya da tek alanlı kullanıcıda, oturum yokken ve ERP dışı sayfalarda bir şey yapmaz. Liste ilk basışta sorulur
 * (oturum başına bir kez). Liste alınamazsa ekranın üstünde birkaç saniye hata görünür.
 * 17.12.2026 (docs/ALAN_FIS_AKTARIM.md Faz 2): geçiş bekleme penceresiyle yapılır (AlanGecisPenceresi). Seçilen alan bu alanın Fiş
 * Aktarma Alanı ise önce aktarılmamış fişler aktarılır, kullanıcı bu sırada bekler; sonra geçilir. Yeni alanda aktarılan fiş sayısı
 * birkaç saniye görünür.
 */
export const AlanKisayolu: React.FC = () => {
  // bilgi: geçişten sonra yeni alanda aktarılan fiş sayısı (birkaç saniye görünür)
  const [bildirim, setBildirim] = useState<{ hata: boolean; metin: string; bilgi?: boolean } | null>(() => {
    try {
      const bilgi = sessionStorage.getItem(GECIS_BILGI_ANAHTARI);
      if (!bilgi) return null;
      sessionStorage.removeItem(GECIS_BILGI_ANAHTARI);
      return { hata: false, metin: bilgi, bilgi: true };
    } catch {
      return null;
    }
  });
  const [gecis, setGecis] = useState<AlanBilgisi | null>(null);
  const gecisRef = useRef(false);

  useEffect(() => {
    if (!bildirim || (!bildirim.hata && !bildirim.bilgi)) return;
    const t = window.setTimeout(() => setBildirim(null), bildirim.bilgi ? 5000 : 6000);
    return () => window.clearTimeout(t);
  }, [bildirim]);

  useEffect(() => {
    const dinle = (e: KeyboardEvent) => {
      if (!alanKisayoluMu(e)) return;
      if (!AuthService.getToken() || kisayolDisiMi(window.location.pathname)) return;
      e.preventDefault();
      e.stopPropagation();
      // Basılı tutma ve geçiş sürerken yeni basış ikinci bir geçiş başlatmasın
      if (e.repeat || gecisRef.current) return;
      gecisRef.current = true;
      alanListesiniGetir()
        .then(async (l) => {
          const hedef = l.gecebilir ? siradakiAlan(l.alanlar) : null;
          if (!hedef) {
            gecisRef.current = false;
            return;
          }
          // Bekleme penceresi fiş aktarımını yapar (yön varsa), sonra geçer; vazgeçilirse bu alanda kalınır
          setBildirim(null);
          setGecis(hedef);
        })
        .catch((err: any) => {
          gecisRef.current = false;
          setBildirim({ hata: true, metin: err?.message || "Alan değiştirilemedi." });
        });
    };
    // Yakalama evresinde: sayfaların kendi tuş dinleyicileri (fiş ekranları vb.) olayı yutmadan önce
    window.addEventListener("keydown", dinle, true);
    return () => window.removeEventListener("keydown", dinle, true);
  }, []);

  const pencere = gecis ? (
    <AlanGecisPenceresi
      hedef={gecis}
      onVazgec={() => {
        setGecis(null);
        gecisRef.current = false;
      }}
    />
  ) : null;
  if (!bildirim) return pencere;
  const kalici = bildirim.hata || !!bildirim.bilgi;
  return (
    <>
      <style>{STIL}</style>
      {pencere}
      <div className={`alan-gecis-bildirim${bildirim.hata ? " hata" : ""}`} role={bildirim.hata ? "alert" : "status"} aria-live="polite">
        {kalici ? <IconArrowsExchange size={18} /> : <Spinner animation="border" size="sm" />}
        <span>{bildirim.metin}</span>
        {kalici && (
          <button type="button" aria-label="Kapat" onClick={() => setBildirim(null)}>
            ×
          </button>
        )}
      </div>
    </>
  );
};

/**
 * Sağ üst: bulunulan alanın rozeti (herkese; üstüne gelince firma ünvanı ve veritabanı adı). Sistem Yöneticisinde (bulut firma)
 * tıklanır ve alan yedeği penceresini açar (docs/ALAN_YEDEK_INDIRME.md AY1).
 */
export const AlanRozeti: React.FC = () => {
  const liste = useAlanListesi();
  const [yedekAcik, setYedekAcik] = useState(false);
  const bulunulan = liste?.alanlar.find((a) => a.bulunulan);
  const kod = bulunulan?.alanKodu || bulunulanAlanKodu();
  if (!kod) return null;
  const aciklama = [bulunulan?.unvan, bulunulan?.dbName].filter(Boolean).join(" · ");
  const baslik = `Bulunulan alan: ${kod}${aciklama ? ` (${aciklama})` : ""}`;
  const stil: React.CSSProperties = { height: "32px", border: "1px solid #a7f3d0", background: "#ecfdf5", color: "#047857" };
  const icerik = (
    <>
      <IconDatabase size={15} strokeWidth={2.2} />
      <span className="d-none d-sm-inline" style={{ fontSize: "10.5px", fontWeight: 700, color: "#475569" }}>
        Alan
      </span>
      <span style={{ fontSize: "12px", fontWeight: 800 }}>{kod}</span>
    </>
  );
  if (!liste?.yedekIndirebilir) {
    return (
      <span className="d-inline-flex align-items-center gap-1 px-2 rounded-2 text-nowrap user-select-none" title={baslik} style={stil}>
        {icerik}
      </span>
    );
  }
  return (
    <>
      <style>{STIL}</style>
      <button
        type="button"
        className="alan-rozeti-dugme d-inline-flex align-items-center gap-1 rounded-2 text-nowrap user-select-none"
        title={`${baslik} — yedeği indirmek için tıklayın`}
        aria-label={`Bulunulan alan ${kod}, yedeği indir`}
        style={{ ...stil, padding: "0 8px", font: "inherit" }}
        onClick={() => setYedekAcik(true)}
      >
        {icerik}
      </button>
      <AlanYedekPenceresi show={yedekAcik} onHide={() => setYedekAcik(false)} alan={bulunulan} kod={kod} />
    </>
  );
};
