import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Form, Spinner } from "react-bootstrap";
import { IconPhone, IconUserPlus } from "@tabler/icons-react";
import { LookupModal } from "../common/LookupModal";
import { CariKartItem, CariService } from "../../services/cariService";
import { useToast } from "../../context/ToastContext";
import { telefonYaz } from "../../../Backend/src/services/adisyon/adisyonHesap";
import { adDenetle, cariListeEslesir, telefonDenetle } from "../../../Backend/src/services/hizliCari/hizliCariKural";
import type { HizliCariSonuc, TelefonAdayi } from "../../../Backend/src/services/hizliCari/hizliCariKural";

/**
 * Ödemede cari seçimi + kısa yoldan cari (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ2, S15–S18). Yusuf'un liste penceresi
 * (LookupModal) olduğu gibi; ek alan (headerSlot, data-lookup-filtre: Enter / oklar listeye gitmez) içinde Telefon + Ad Soyad:
 * - Telefon + Enter: o telefonla kayıtlı cari seçilir; yoksa Ad Soyad'a geçilir.
 * - Ad Soyad + Enter: yeni cari açılır (kod otomatik) ve seçilir; telefon başka kartta kayıtlıysa o kart seçilir (S16).
 * - Listede kod / ad / VKN yanında telefonla da aranır.
 * S17: paket / gel-al müşterisinin adı ve telefonu kutulara gelir.
 */
export type HizliCariSecim = TelefonAdayi;

export interface HizliCariApi {
  telefonla: (telefon: string) => Promise<HizliCariSonuc>;
  ac: (g: { ad: string; telefon: string }) => Promise<HizliCariSonuc>;
}

interface Props {
  show: boolean;
  /** Seçilmeden kapandı */
  onHide: () => void;
  onSelect: (c: HizliCariSecim) => void;
  api: HizliCariApi;
  title?: string;
  /** S17: paket / gel-al müşterisi (ya da ekrandaki kayıtsız müşteri) */
  varsayilan?: { ad?: string | null; telefon?: string | null } | null;
}

type Mesaj = { tur: "info" | "danger" | "warning"; metin: string } | null;

const telefonGoster = (v: string | null | undefined) => {
  const t = telefonDenetle(v);
  return t.deger ? telefonYaz(t.deger) : String(v ?? "").trim();
};

export const HizliCariSecici: React.FC<Props> = ({ show, onHide, onSelect, api, title = "Cari seç (veresiye)", varsayilan }) => {
  const { showSuccess, showInfo } = useToast();
  const [cariler, setCariler] = useState<CariKartItem[] | null>(null);
  const [tel, setTel] = useState("");
  const [ad, setAd] = useState("");
  const [mesaj, setMesaj] = useState<Mesaj>(null);
  const [mesgul, setMesgul] = useState(false);
  const mesgulRef = useRef(false);
  const telRef = useRef<HTMLInputElement | null>(null);
  const adRef = useRef<HTMLInputElement | null>(null);

  // Açılışta: kutular varsayılanla dolar, liste (önbellekten) okunur
  useEffect(() => {
    if (!show) return;
    setTel(varsayilan?.telefon ? telefonGoster(varsayilan.telefon) : "");
    setAd(String(varsayilan?.ad ?? "").trim());
    setMesaj(null);
    CariService.getCariKartlar().then(setCariler).catch(() => setCariler([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  // Varsayılan geldiyse imleç kutuda başlar (ad + telefon → Ad Soyad: Enter ile bul / aç; yalnız telefon → Telefon).
  // Liste penceresi açılırken arama kutusuna odaklanır (40 ms ve açılış geçişi sonunda; geçiş yavaş makinede gecikebilir):
  // kullanıcı tuşa / işaretçiye dokunana dek odak kutuya geri alınır. Pencere odakta değilken focus olayı gelmediği için
  // olayla birlikte 50 ms'de bir denetlenir (en çok 2,5 sn). Arama kutusuna kaçan imleçte Enter listenin ilk carisini
  // seçerdi. Varsayılan yoksa arama kutusu olduğu gibi kalır.
  useEffect(() => {
    if (!show) return undefined;
    const vTel = !!String(varsayilan?.telefon ?? "").trim();
    const vAd = !!String(varsayilan?.ad ?? "").trim();
    if (!vTel && !vAd) return undefined;
    const hedef = () => (vTel && vAd ? adRef.current : telRef.current);
    let dokunuldu = false;
    const duzelt = () => {
      const h = hedef();
      if (!dokunuldu && h && document.activeElement !== h) h.focus();
    };
    const odak = (e: FocusEvent) => {
      if (dokunuldu || e.target === hedef()) return;
      setTimeout(duzelt, 0);
    };
    const dokun = () => { dokunuldu = true; bitir(); };
    const aralik = setInterval(duzelt, 50);
    const sure = setTimeout(() => clearInterval(aralik), 2500);
    function bitir() { clearInterval(aralik); clearTimeout(sure); }
    document.addEventListener("focusin", odak);
    window.addEventListener("keydown", dokun, true);
    window.addEventListener("pointerdown", dokun, true);
    return () => {
      bitir();
      document.removeEventListener("focusin", odak);
      window.removeEventListener("keydown", dokun, true);
      window.removeEventListener("pointerdown", dokun, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  const sec = useCallback((c: HizliCariSecim) => { onSelect({ id: c.id, kod: c.kod, ad: c.ad, telefon: c.telefon ?? null }); }, [onSelect]);

  const calis = async (is: () => Promise<void>) => {
    if (mesgulRef.current) return;
    mesgulRef.current = true;
    setMesgul(true);
    try { await is(); } catch (e: any) {
      setMesaj({ tur: "danger", metin: e?.message || "İşlem yapılamadı." });
    } finally { mesgulRef.current = false; setMesgul(false); }
  };

  const telefonBul = () => calis(async () => {
    const t = telefonDenetle(tel);
    if (t.hata) { setMesaj({ tur: "danger", metin: t.hata }); telRef.current?.focus(); return; }
    const r = await api.telefonla(tel);
    if (r.cari) { showInfo(r.mesaj, 3500); sec(r.cari); return; }
    setMesaj({ tur: "info", metin: r.mesaj });
    adRef.current?.focus();
  });

  const yeniAc = () => calis(async () => {
    const t = telefonDenetle(tel);
    if (t.hata) { setMesaj({ tur: "danger", metin: t.hata }); telRef.current?.focus(); return; }
    const a = adDenetle(ad);
    if (a.hata) { setMesaj({ tur: "danger", metin: a.hata }); adRef.current?.focus(); return; }
    const r = await api.ac({ ad: a.deger, telefon: tel });
    if (!r.cari) throw new Error(r.mesaj || "Cari açılamadı.");
    if (r.varolan) showInfo(r.mesaj, 4500);
    else {
      showSuccess(r.mesaj, 3500);
      // Başka ekranlardaki cari listeleri yeni kartı görsün (önbellek)
      CariService.getCariKartlar(true).then(setCariler).catch(() => undefined);
    }
    sec(r.cari);
  });

  const enter = (f: () => void) => (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    f();
  };

  const ek = (
    <div data-lookup-filtre className="border rounded p-2 mb-2" style={{ background: "#fffbeb" }}>
      <div className="d-flex flex-wrap gap-2 align-items-center">
        <Form.Control ref={telRef} size="sm" style={{ maxWidth: 190 }} inputMode="tel" autoComplete="off" placeholder="Telefon" aria-label="Telefon"
          value={tel} onChange={(e) => { setTel(e.target.value); setMesaj(null); }} onKeyDown={enter(() => void telefonBul())} />
        <Button size="sm" variant="outline-secondary" onClick={() => void telefonBul()} disabled={mesgul} title="Telefonla kayıtlı cariyi bul (Enter)">
          <IconPhone size={15} className="me-1" />Bul
        </Button>
        <Form.Control ref={adRef} size="sm" style={{ maxWidth: 260 }} autoComplete="off" placeholder="Ad Soyad" aria-label="Ad Soyad"
          value={ad} onChange={(e) => { setAd(e.target.value); setMesaj(null); }} onKeyDown={enter(() => void yeniAc())} />
        <Button size="sm" variant="warning" onClick={() => void yeniAc()} disabled={mesgul} title="Yeni cari aç ve seç (Enter)">
          {mesgul ? <Spinner size="sm" animation="border" className="me-1" /> : <IconUserPlus size={15} className="me-1" />}Yeni cari aç
        </Button>
      </div>
      <div className="small text-muted mt-1">Telefon + Enter: kayıtlı cari seçilir · Ad Soyad + Enter: yeni cari açılır (kod otomatik; ayrıntılar Cari Kart'tan)</div>
      {mesaj && <Alert variant={mesaj.tur} className="py-1 px-2 small mt-2 mb-0">{mesaj.metin}</Alert>}
    </div>
  );

  return (
    <LookupModal<CariKartItem> show={show} onHide={onHide} title={title} items={cariler || []} isLoading={!cariler}
      searchPlaceholder="Kod, ad, telefon ya da VKN ile ara..."
      columns={[
        { header: "Kod", width: "120px", render: (x) => x.kod, highlight: true },
        { header: "Ad", render: (x) => x.ad, highlight: true },
        { header: "Telefon", width: "150px", render: (x) => x.telefon || "" },
      ]}
      filterFn={(x, t) => cariListeEslesir(x, t)}
      headerSlot={ek}
      onSelect={(x) => sec({ id: x.id, kod: x.kod, ad: x.ad, telefon: x.telefon ?? null })} />
  );
};

export default HizliCariSecici;
