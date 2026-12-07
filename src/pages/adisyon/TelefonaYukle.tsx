import React, { useEffect, useState } from "react";
import { Alert, Button, Modal } from "react-bootstrap";
import { IconBrandChrome, IconCheck, IconDeviceMobileDown, IconDeviceTabletDown, IconDotsVertical, IconX } from "@tabler/icons-react";
import { UYGULAMA, UygulamaTuru, chromeIntentAdresi, eskiUygulamaIcinde, simgeYukluMu, tarayiciDurumu, yuklemePenceresi, yukluAcik } from "./uygulamaKurulum";

/**
 * "Telefona yükle" (docs/TICARI_ADISYON_YOL_HARITASI.md §14, TY1): Android Chrome'da Chrome'un kurulum penceresi; pencere hazır değilse /
 * başka tarayıcıda ⋮ menüsü tarifi; iPhone'da Paylaş › Ana Ekrana Ekle tarifi; WhatsApp vb. uygulama içi tarayıcıda "Chrome'da aç".
 * Masaüstünde ve zaten yüklü (uygulama penceresi) açılışta görünmez.
 * §17 İ5: düğme her basışta aynı pencereyi açar (önce Chrome penceresi hazırsa doğrudan o, bir kez kapatılınca tarif çıkıyordu: "her
 * seferinde farklı yere gidiyor"); "Şimdi yükle" pencerenin başında, Chrome hazır oldukça. Simge bu telefonda zaten yüklüyse (Chrome
 * bildirir) düğme yerine "ana ekrandaki simgeden açın".
 */

/** iPhone Paylaş simgesi (kare + yukarı ok) */
const PaylasSimgesi: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: "-3px" }} aria-label="Paylaş">
    <path d="M12 3v12" /><path d="M8 7l4-4 4 4" /><path d="M6 11v9h12v-9" />
  </svg>
);
/** iPhone "Ana Ekrana Ekle" simgesi (kare + artı) */
const EkleSimgesi: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: "-3px" }} aria-hidden>
    <rect x="4" y="4" width="16" height="16" rx="3" /><path d="M12 8v8M8 12h8" />
  </svg>
);

const Adim: React.FC<{ no: number; children: React.ReactNode }> = ({ no, children }) => (
  <div className="d-flex gap-2 mb-2 align-items-start">
    <span className="rounded-circle bg-primary text-white fw-bold d-inline-flex align-items-center justify-content-center flex-shrink-0" style={{ width: 26, height: 26, fontSize: 14 }}>{no}</span>
    <div style={{ fontSize: 15, lineHeight: 1.45 }}>{children}</div>
  </div>
);

export function useTelefonaYukle(tur: UygulamaTuru, chromeAdresi?: string | null) {
  const [d, setD] = useState(tarayiciDurumu);
  const [acik, setAcik] = useState(false);
  const [kabul, setKabul] = useState(false);
  const [simgeYuklu, setSimgeYuklu] = useState<boolean | null>(null);
  useEffect(() => {
    let bitti = false;
    const simge = () => { void simgeYukluMu().then((s) => { if (!bitti) setSimgeYuklu(s); }); };
    const f = () => { setD(tarayiciDurumu()); simge(); };
    simge();
    window.addEventListener("likya-yukleme", f);
    const mq = window.matchMedia?.("(display-mode: standalone)");
    mq?.addEventListener?.("change", f);
    return () => { bitti = true; window.removeEventListener("likya-yukleme", f); mq?.removeEventListener?.("change", f); };
  }, []);
  const u = UYGULAMA[tur];
  const gorunur = d.durum !== "yuklu" && d.durum !== "masaustu";
  const yuklendi = kabul || d.yuklendi || simgeYuklu === true;

  const chromeYukle = async () => {
    const r = await yuklemePenceresi();
    if (r === "kabul") { setKabul(true); setAcik(false); }
    return r;
  };
  /** Düğme: her zaman aynı pencere (içinde Chrome hazırsa "Şimdi yükle", altında elle tarif) */
  const baslat = async () => { setD(tarayiciDurumu()); setAcik(true); };
  const intent = chromeAdresi === null ? null : chromeIntentAdresi(chromeAdresi || window.location.href);

  const pencere = (
    <Modal show={acik} onHide={() => setAcik(false)} centered>
      <Modal.Header closeButton className="py-2">
        <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2">
          <img src={`/images/uygulama/${tur}-192.png`} alt="" width={28} height={28} style={{ borderRadius: 7 }} />
          {u.ad} simgesini {u.cihaz === "telefon" ? "telefona" : "tablete"} ekleyin
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {d.durum === "hazir" && (
          <Button size="lg" variant="success" className="w-100 mb-3" onClick={() => void chromeYukle()}>
            <IconDeviceMobileDown size={20} className="me-1" />Şimdi yükle
          </Button>
        )}
        {d.durum === "uygulamaIci" && (
          <>
            <Alert variant="warning" className="py-2">Bu sayfa <b>{d.uygulamaIci}</b> içinde açıldı; buradan {u.cihaz === "telefon" ? "telefona" : "tablete"} yüklenemez.</Alert>
            {!intent && tur === "mutfak" ? (
              <div style={{ fontSize: 15 }}>Yöneticinin verdiği mutfak bağlantısını tabletin <b>Chrome</b> (iPad'de <b>Safari</b>) tarayıcısına yapıştırıp açın; sonra "{u.dugme}" düğmesine basın.</div>
            ) : d.platform === "android" ? (
              <>
                {intent && <Button as="a" href={intent} size="lg" variant="primary" className="w-100 mb-3"><IconBrandChrome size={20} className="me-1" />Chrome'da aç</Button>}
                <div className="small text-muted">Açılmazsa: sağ üstteki <IconDotsVertical size={15} /> menüsünden "Tarayıcıda aç"ı seçin, sonra "{u.dugme}" düğmesine yeniden basın.</div>
              </>
            ) : (
              <div style={{ fontSize: 15 }}>Alttaki pusula ya da <b>⋯</b> menüsünden <b>"Safari'de Aç"</b>ı seçin; sonra Paylaş <PaylasSimgesi /> › <b>Ana Ekrana Ekle</b>.</div>
            )}
          </>
        )}
        {(d.durum === "android" || d.durum === "hazir") && (
          <>
            {d.durum === "hazir" && <div className="small text-muted mb-2">Pencere açılmazsa elle:</div>}
            <Adim no={1}>Sağ üstteki <IconDotsVertical size={16} /> (üç nokta) menüsüne dokunun.</Adim>
            <Adim no={2}><b>"Uygulamayı yükle"</b> ya da <b>"Ana ekrana ekle"</b>ye dokunun.</Adim>
            <Adim no={3}><b>"Yükle"</b>ye basın. Ana ekranda <b>{u.ad}</b> simgesi çıkar; bir dokunuşla açılır.</Adim>
            <div className="small text-muted mt-2">Menüde "Uygulamayı yükle" yoksa (kamerayla ya da Google Lens'le açılan sayfada olur) önce menüden <b>"Chrome'da aç"</b>ı seçin.</div>
            <div className="small text-muted mt-1">Samsung İnternet'te: alttaki ☰ menüsü › "Sayfayı ekle" › "Ana ekran". Seçenek görünmüyorsa sayfayı Chrome'da açın.</div>
            {d.durum === "android" && intent && (
              <Button as="a" href={intent} variant="outline-primary" className="w-100 mt-3"><IconBrandChrome size={18} className="me-1" />Chrome'da aç</Button>
            )}
          </>
        )}
        {d.durum === "ios" && (
          <>
            <Adim no={1}>Alttaki <b>Paylaş</b> düğmesine dokunun <PaylasSimgesi /> (iPad'de sağ üstte).</Adim>
            <Adim no={2}>Listeyi aşağı kaydırıp <b>"Ana Ekrana Ekle"</b> <EkleSimgesi /> seçin.</Adim>
            <Adim no={3}>Sağ üstte <b>"Ekle"</b>ye dokunun. Ana ekranda <b>{u.ad}</b> simgesi çıkar.</Adim>
            <div className="small text-muted mt-2">Chrome'da Paylaş düğmesi adres çubuğundadır. Simgeden ilk açılışta {tur === "garson" ? "kullanıcı adı ve şifreyle bir kez girin; müşteri no simgede kayıtlıdır" : "bir kez kodla bağlayın: yönetici Adisyon › Tanımlar › Hazırlık yerleri › Kodla bağla'dan 8 haneli kod verir"} (iPhone uygulamaya ayrı bellek verir).</div>
          </>
        )}
      </Modal.Body>
      <Modal.Footer className="py-1"><Button variant="secondary" size="sm" onClick={() => setAcik(false)}>Kapat</Button></Modal.Footer>
    </Modal>
  );
  return { gorunur, durum: d.durum, yuklendi, baslat, pencere };
}

/** Giriş ekranlarındaki kart (açık zemin) */
export const TelefonaYukleKarti: React.FC<{ tur: UygulamaTuru; chromeAdresi?: string | null }> = ({ tur, chromeAdresi }) => {
  const y = useTelefonaYukle(tur, chromeAdresi);
  if (!y.gorunur) return null;
  const u = UYGULAMA[tur];
  const Simge = tur === "garson" ? IconDeviceMobileDown : IconDeviceTabletDown;
  return (
    <div className="border-top mt-3 pt-3" role="region" aria-label={u.dugme}>
      {y.yuklendi ? (
        <div className="d-flex align-items-center gap-2 small text-success fw-semibold"><IconCheck size={18} />{u.ad} simgesi yüklü. Ana ekrandaki simgeden açın.</div>
      ) : (
        <div className="d-flex align-items-center gap-2">
          <img src={`/images/uygulama/${tur}-192.png`} alt={`${u.ad} simgesi`} width={40} height={40} style={{ borderRadius: 10, flexShrink: 0 }} />
          <div className="small lh-sm flex-grow-1"><b>Ana ekrana {u.ad} simgesi</b><div className="text-muted">Bir dokunuşla açılır</div></div>
          <Button variant="outline-primary" onClick={() => void y.baslat()} style={{ whiteSpace: "nowrap" }}><Simge size={18} className="me-1" />{u.dugme}</Button>
        </div>
      )}
      {y.pencere}
    </div>
  );
};

/** Koyu ekranlar için yüzen küçük düğme (mutfak ekranı); kapatılınca bu oturumda yeniden çıkmaz */
export const TelefonaYukleYuzen: React.FC<{ tur: UygulamaTuru; chromeAdresi?: string | null }> = ({ tur, chromeAdresi }) => {
  const y = useTelefonaYukle(tur, chromeAdresi);
  const anahtar = `likya_yukle_kapali_${tur}`;
  const [kapali, setKapali] = useState(() => { try { return sessionStorage.getItem(anahtar) === "1"; } catch { return false; } });
  if (!y.gorunur || kapali) return null;
  const u = UYGULAMA[tur];
  const Simge = tur === "garson" ? IconDeviceMobileDown : IconDeviceTabletDown;
  return (
    <>
      <div style={{ position: "fixed", left: 10, bottom: 10, zIndex: 1900, display: "flex", alignItems: "center", gap: 6, background: "#1e293b", border: "1px solid #334155", borderRadius: 12, padding: "6px 6px 6px 10px", boxShadow: "0 6px 18px rgba(0,0,0,.35)" }}>
        {y.yuklendi ? (
          <span style={{ color: "#4ade80", fontWeight: 700, fontSize: 14 }}><IconCheck size={16} /> {u.ad} simgesi yüklü — ana ekrandaki simgeden açın</span>
        ) : (
          <Button size="sm" variant="light" className="fw-bold" onClick={() => void y.baslat()}><Simge size={16} className="me-1" />{u.dugme}</Button>
        )}
        <Button size="sm" variant="link" className="p-1 text-secondary" aria-label="Kapat" onClick={() => { setKapali(true); try { sessionStorage.setItem(anahtar, "1"); } catch { /* yok */ } }}><IconX size={16} /></Button>
      </div>
      {y.pencere}
    </>
  );
};

/**
 * §17 İ5 S9-d: garson sayfası eski Likya (ana program) simgesinin penceresinde açıldıysa uyarı. Android'de ana programın simgesi bütün
 * adresleri kapsar (/garson dahil): QR / bağlantı o pencerede açılınca garson ekranı ana programın içinde kalır, "Telefona yükle" de
 * görünmez. Chrome "Garson simgesi bu telefonda yüklü mü" sorusuna yanıt verir (getInstalledRelatedApps, manifestteki
 * related_applications); yanıt yoksa (iPhone, eski Chrome) uyarı çıkmaz.
 */
export const EskiUygulamaUyarisi: React.FC<{ tur: UygulamaTuru; className?: string }> = ({ tur, className }) => {
  const anahtar = `likya_eski_uygulama_uyarisi_${tur}`;
  const [goster, setGoster] = useState(false);
  useEffect(() => {
    let bitti = false;
    try { if (localStorage.getItem(anahtar) === "1") return undefined; } catch { /* yok */ }
    const platform = tarayiciDurumu().platform;
    void simgeYukluMu().then((s) => { if (!bitti) setGoster(eskiUygulamaIcinde({ pencere: yukluAcik(), platform, simgeYuklu: s })); });
    return () => { bitti = true; };
  }, [anahtar]);
  if (!goster) return null;
  const u = UYGULAMA[tur];
  const intent = chromeIntentAdresi(window.location.href);
  return (
    <Alert variant="warning" className={`py-2 small ${className || "mb-2"}`} role="alert" aria-label="Eski uygulama uyarısı">
      <div className="fw-bold mb-1">{u.ad} simgesi bu telefonda yüklü değil</div>
      <div>Bu ekran eski <b>Likya</b> simgesinin içinde açıldı; o simge {u.ad.toLocaleLowerCase("tr-TR")} ekranını her açılışta başka yere götürebilir.</div>
      <ol className="mb-2 mt-1 ps-3">
        <li>Bu telefonda ana programı kullanmıyorsanız ana ekrandaki eski Likya simgesine basılı tutup <b>Kaldır</b>'a dokunun (kayıtlarınız sunucuda durur, hiçbiri silinmez).</li>
        <li>Aşağıdaki düğmeyle bu sayfayı <b>Chrome</b>'da açıp <b>"{u.dugme}"</b> düğmesine basın; {u.ad.toLocaleLowerCase("tr-TR")} ekranını hep yeni <b>{u.ad}</b> simgesinden açın.</li>
      </ol>
      <div className="d-flex gap-2 flex-wrap">
        {intent && <Button as="a" href={intent} size="sm" variant="primary"><IconBrandChrome size={16} className="me-1" />Chrome'da aç</Button>}
        <Button size="sm" variant="outline-secondary" onClick={() => { setGoster(false); try { localStorage.setItem(anahtar, "1"); } catch { /* yok */ } }}>Bir daha gösterme</Button>
      </div>
    </Alert>
  );
};
