import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Alert, Button, ProgressBar, Spinner } from "react-bootstrap";
import { IconAlertTriangle, IconArrowsExchange } from "@tabler/icons-react";
import { AlanBilgisi, AlanGecisUyarisi, AuthService } from "../../services/authService";

/**
 * Ctrl+Alt+Z bekleme penceresi (docs/ALAN_FIS_AKTARIM.md §4.7, Faz 2). Seçilen alan bu alanın Fiş Aktarma Alanı ise önce aktarılmamış
 * fişler aktarılır, sonra geçilir; değilse sunucu hemen "yön yok" der ve doğrudan geçilir (R → A'da hiçbir şey aktarılmaz).
 * - Aktarım sürerken ekran bekler: "R2026 alanına geçiliyor — fişler aktarılıyor", ilerleme ve sayılar. Arkadaki ekran tuşa ve
 *   tıklamaya kapalıdır (fiş ekranı bu sırada kayıt yapmasın).
 * - Aktarılamayan fiş olursa (FA4 uyarıp geç) liste gösterilir: "Geç" (aktarılanlarla geçer, kalanlar sonraki geçişte yeniden
 *   denenir), onay bekleyen (kilitli dönem / numara çakışması, FA11) varsa "Yine de aktar", "Vazgeç" (bu alanda kalır).
 * - Bağlantı hatasında "Tekrar dene", "Aktarmadan geç", "Vazgeç".
 * Geçişten sonra yeni alanda kısa bir bilgi görünür (aktarılan fiş sayısı; AlanKisayolu okur).
 */

/** Fişin günü: sunucu tarihi saat dilimsiz (UTC okunur) gönderir, günü kaydırmadan GG.AA.YYYY */
const gunMetni = (t: string | null | undefined): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(t || ""));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "—";
};

export const GECIS_BILGI_ANAHTARI = "kuyumcu_erp_alan_gecis_bilgi";
const MESGUL_BEKLEME_MS = 1500;
const MESGUL_EN_COK = 40; // ~1 dakika: başka oturumdaki aktarım aynı fişleri taşır

type Asama = "aktariliyor" | "uyari" | "hata" | "geciliyor";

const STIL = `
  .alan-gecis-ortu { position: fixed; inset: 0; z-index: 2200; background: rgba(15, 23, 42, .55); display: flex; align-items: flex-start;
    justify-content: center; padding: 12vh 16px 16px; }
  .alan-gecis-kutu { width: min(560px, 100%); max-height: 76vh; display: flex; flex-direction: column; background: #ffffff; border-radius: 12px;
    box-shadow: 0 24px 60px rgba(15, 23, 42, .35); overflow: hidden; }
  .alan-gecis-baslik { display: flex; align-items: center; gap: 10px; padding: 14px 18px; border-bottom: 1px solid #e2e8f0; font-weight: 700;
    font-size: 15px; color: #0f172a; }
  .alan-gecis-baslik .kod { color: #047857; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 6px; padding: 0 6px; font-weight: 800; }
  .alan-gecis-govde { padding: 14px 18px; overflow: auto; font-size: 13.5px; color: #334155; }
  .alan-gecis-sayilar { display: flex; gap: 16px; flex-wrap: wrap; margin-top: 8px; font-size: 12.5px; color: #475569; }
  .alan-gecis-sayilar b { color: #0f172a; }
  .alan-gecis-liste-kutu { max-height: 34vh; overflow: auto; margin-top: 8px; }
  .alan-gecis-liste { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  .alan-gecis-liste th { position: sticky; top: 0; z-index: 1; background: #f8fafc; color: #475569; font-weight: 600; text-align: left; padding: 5px 6px;
    border-bottom: 1px solid #e2e8f0; }
  .alan-gecis-liste td { padding: 5px 6px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
  .alan-gecis-liste td.belge { white-space: nowrap; font-weight: 600; color: #0f172a; }
  .alan-gecis-liste tr.onay td.neden { color: #92400e; }
  .alan-gecis-alt { display: flex; gap: 8px; justify-content: flex-end; padding: 12px 18px; border-top: 1px solid #e2e8f0; background: #f8fafc; }
`;

const uyariAnahtari = (u: AlanGecisUyarisi) => `${u.tur}:${u.kaynakId}`;

export const AlanGecisPenceresi: React.FC<{ hedef: AlanBilgisi; onVazgec: () => void }> = ({ hedef, onVazgec }) => {
  const [asama, setAsama] = useState<Asama>("aktariliyor");
  const [aktarilan, setAktarilan] = useState(0);
  const [kalan, setKalan] = useState(0);
  const [aktarimVar, setAktarimVar] = useState(false);
  const [mesgul, setMesgul] = useState(false);
  const [uyarilar, setUyarilar] = useState<AlanGecisUyarisi[]>([]);
  const [genelUyari, setGenelUyari] = useState("");
  const [hata, setHata] = useState("");
  const [durduruluyor, setDurduruluyor] = useState(false);
  const baslangicRef = useRef<string | undefined>(undefined);
  const durRef = useRef(false);
  const sayacRef = useRef({ aktarilan: 0, tanim: [] as string[] });
  const kutuRef = useRef<HTMLDivElement>(null);
  const birincilRef = useRef<HTMLButtonElement>(null);
  const calisiyorRef = useRef(false);

  const gec = useCallback(async () => {
    setAsama("geciliyor");
    setHata("");
    try {
      await AuthService.alanDegistir(hedef.firmaId);
      const { aktarilan: n, tanim } = sayacRef.current;
      if (n > 0) {
        const ek = tanim.length ? `; ${tanim.length} tanım kopyalandı` : "";
        sessionStorage.setItem(GECIS_BILGI_ANAHTARI, `${n} fiş ${hedef.alanKodu} alanına aktarıldı${ek}.`);
      }
      window.location.assign("/dashboard");
    } catch (err: any) {
      setHata(err?.message || "Alan değiştirilemedi.");
      setAsama("hata");
    }
  }, [hedef]);

  /** Bitene kadar çağırır; zorla: yalnız bu geçişte onay bekleyenler (numarası çakışan yeni numarayla, öteki kendi numarasıyla) */
  const calis = useCallback(
    async (zorla: boolean) => {
      if (calisiyorRef.current) return;
      calisiyorRef.current = true;
      durRef.current = false;
      setDurduruluyor(false);
      setAsama("aktariliyor");
      setHata("");
      let mesgulSayisi = 0;
      // Yine de aktar: onaylananlar listeden çıkar, sonucu yeniden gelir; öteki uyarılar kalır
      let liste = zorla ? uyarilar.filter((u) => !u.onayGerekir) : [];
      let genel = "";
      try {
        for (;;) {
          if (durRef.current) {
            genel = "Aktarım durduruldu; kalan fişler sonraki geçişte aktarılır.";
            break;
          }
          const r = await AuthService.alanGecisAktar({ hedefFirmaId: hedef.firmaId, baslangic: baslangicRef.current, zorla });
          if (!r.yon) {
            // Bu alandan seçilen alana aktarım yok (ters yön / Fiş Aktarma Alanı başka): doğrudan geçilir
            if (r.uyari) genel = r.uyari;
            break;
          }
          setAktarimVar(true);
          if (r.mesgul) {
            mesgulSayisi++;
            setMesgul(true);
            if (mesgulSayisi > MESGUL_EN_COK) {
              genel = "Bu alanların fiş aktarımı başka bir oturumda sürüyor; fişler o aktarımla geçecek.";
              break;
            }
            await new Promise((t) => setTimeout(t, MESGUL_BEKLEME_MS));
            continue;
          }
          setMesgul(false);
          baslangicRef.current = r.baslangic;
          sayacRef.current.aktarilan += r.aktarilan;
          for (const t of r.kopyalananTanimlar || []) if (!sayacRef.current.tanim.includes(t)) sayacRef.current.tanim.push(t);
          setAktarilan(sayacRef.current.aktarilan);
          setKalan(r.kalan);
          const gorulen = new Set(liste.map(uyariAnahtari));
          liste = [...liste, ...r.uyarilar.filter((u) => !gorulen.has(uyariAnahtari(u)))];
          setUyarilar(liste);
          if (r.uyari) {
            genel = r.uyari;
            break;
          }
          if (r.bitti) break;
        }
      } catch (err: any) {
        calisiyorRef.current = false;
        setHata(err?.message || "Fiş aktarımı yapılamadı.");
        setAsama("hata");
        return;
      }
      calisiyorRef.current = false;
      setGenelUyari(genel);
      setUyarilar(liste);
      if (liste.length || genel) setAsama("uyari");
      else await gec();
    },
    [hedef, uyarilar, gec]
  );

  // İlk açılışta bir kez başlar
  const basladiRef = useRef(false);
  useEffect(() => {
    if (basladiRef.current) return;
    basladiRef.current = true;
    void calis(false);
  }, [calis]);

  // Arkadaki uygulama pencere açıkken etkisiz: tıklama / odak (inert) ve tuşlar (fiş ekranlarının kısayolları) ona ulaşmaz
  useEffect(() => {
    const kok = document.getElementById("root");
    kok?.setAttribute("inert", "");
    const tus = (e: KeyboardEvent) => {
      const icinde = !!kutuRef.current && kutuRef.current.contains(e.target as Node);
      if (icinde && ["Tab", "Enter", " ", "Escape"].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", tus, true);
    return () => {
      window.removeEventListener("keydown", tus, true);
      kok?.removeAttribute("inert");
    };
  }, []);

  // Pencere içindeki tuşlar da sayfanın dinleyicilerine geçmesin (Enter düğmeyi kendisi çalıştırır)
  useEffect(() => {
    const kutu = kutuRef.current;
    if (!kutu) return;
    const dur = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (asama === "uyari" || asama === "hata")) onVazgec();
      e.stopPropagation();
    };
    kutu.addEventListener("keydown", dur);
    return () => kutu.removeEventListener("keydown", dur);
  }, [asama, onVazgec]);

  useEffect(() => {
    if (asama === "uyari" || asama === "hata") birincilRef.current?.focus();
  }, [asama]);

  const onayBekleyen = uyarilar.filter((u) => u.onayGerekir).length;
  const toplam = aktarilan + kalan;
  const yuzde = toplam > 0 ? Math.round((aktarilan / toplam) * 100) : 0;
  const kod = hedef.alanKodu;

  const govde = (() => {
    if (asama === "aktariliyor" || asama === "geciliyor") {
      const metin =
        asama === "geciliyor"
          ? `${kod} alanına geçiliyor…`
          : mesgul
            ? "Bu alanların fiş aktarımı başka bir oturumda sürüyor, bekleniyor…"
            : aktarimVar
              ? "Fişler aktarılıyor…"
              : "Aktarılacak fişler sorgulanıyor…";
      return (
        <>
          <div className="d-flex align-items-center gap-2">
            <Spinner animation="border" size="sm" />
            <span>{metin}</span>
          </div>
          {asama === "aktariliyor" && aktarimVar && toplam > 0 && (
            <>
              <ProgressBar now={yuzde} className="mt-3" style={{ height: 8 }} />
              <div className="alan-gecis-sayilar">
                <span>
                  Aktarılan <b>{aktarilan.toLocaleString("tr-TR")}</b>
                </span>
                <span>
                  Kalan <b>{kalan.toLocaleString("tr-TR")}</b>
                </span>
                {uyarilar.length > 0 && (
                  <span>
                    Aktarılamayan <b>{uyarilar.length.toLocaleString("tr-TR")}</b>
                  </span>
                )}
              </div>
            </>
          )}
          {asama === "aktariliyor" && <div className="mt-2 small text-muted">Aktarım bitince {kod} alanına geçilecek.</div>}
        </>
      );
    }
    if (asama === "hata") {
      return (
        <Alert variant="danger" className="mb-0 py-2">
          {hata}
        </Alert>
      );
    }
    return (
      <>
        {aktarilan > 0 && (
          <div className="mb-2">
            <b>{aktarilan.toLocaleString("tr-TR")}</b> fiş {kod} alanına aktarıldı.
          </div>
        )}
        {genelUyari && (
          <Alert variant="warning" className="py-2 mb-2">
            {genelUyari}
          </Alert>
        )}
        {uyarilar.length > 0 && (
          <>
            <div className="d-flex align-items-center gap-2" style={{ color: "#92400e", fontWeight: 600 }}>
              <IconAlertTriangle size={17} />
              {uyarilar.length.toLocaleString("tr-TR")} fiş aktarılamadı
            </div>
            <div className="alan-gecis-liste-kutu">
              <table className="alan-gecis-liste">
                <thead>
                  <tr>
                    <th>Belge</th>
                    <th>Tarih</th>
                    <th>Neden</th>
                  </tr>
                </thead>
                <tbody>
                  {uyarilar.map((u) => (
                    <tr key={uyariAnahtari(u)} className={u.onayGerekir ? "onay" : ""}>
                      <td className="belge">
                        {u.belge || `#${u.kaynakId}`}
                        <div className="text-muted fw-normal" style={{ fontSize: 11 }}>
                          {u.turAd}
                        </div>
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>{gunMetni(u.tarih)}</td>
                      <td className="neden">{u.neden}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-2 small text-muted">
              {onayBekleyen > 0
                ? `"Yine de aktar" onay bekleyen ${onayBekleyen} fişi tarih sırasıyla aktarır; numarası hedefte kullanılmış olan yeni numara alır, öteki kendi numarasıyla gider. `
                : ""}
              Aktarılamayanlar sonraki geçişte yeniden denenir.
            </div>
          </>
        )}
      </>
    );
  })();

  const altDugmeler = (() => {
    if (asama === "aktariliyor") {
      return (
        <Button
          variant="outline-secondary"
          size="sm"
          disabled={durduruluyor || !aktarimVar}
          onClick={() => {
            durRef.current = true;
            setDurduruluyor(true);
          }}
        >
          {durduruluyor ? "Durduruluyor…" : "Durdur"}
        </Button>
      );
    }
    if (asama === "geciliyor") return null;
    if (asama === "hata") {
      return (
        <>
          <Button variant="outline-secondary" size="sm" onClick={onVazgec}>
            Vazgeç
          </Button>
          <Button variant="outline-primary" size="sm" onClick={() => void gec()}>
            Aktarmadan geç
          </Button>
          <Button ref={birincilRef} variant="primary" size="sm" onClick={() => void calis(false)}>
            Tekrar dene
          </Button>
        </>
      );
    }
    return (
      <>
        <Button variant="outline-secondary" size="sm" onClick={onVazgec}>
          Vazgeç
        </Button>
        {onayBekleyen > 0 && (
          <Button variant="outline-warning" size="sm" onClick={() => void calis(true)}>
            Yine de aktar ({onayBekleyen})
          </Button>
        )}
        <Button ref={birincilRef} variant="primary" size="sm" onClick={() => void gec()}>
          {kod} alanına geç
        </Button>
      </>
    );
  })();

  return createPortal(
    <>
      <style>{STIL}</style>
      <div className="alan-gecis-ortu">
        <div
          ref={kutuRef}
          className="alan-gecis-kutu"
          role={asama === "uyari" || asama === "hata" ? "alertdialog" : "dialog"}
          aria-modal="true"
          aria-label={`${kod} alanına geçiş`}
          aria-busy={asama === "aktariliyor" || asama === "geciliyor"}
        >
          <div className="alan-gecis-baslik">
            <IconArrowsExchange size={19} />
            <span>
              <span className="kod">{kod}</span> alanına geçiliyor
            </span>
          </div>
          <div className="alan-gecis-govde" aria-live="polite">
            {govde}
          </div>
          {altDugmeler && <div className="alan-gecis-alt">{altDugmeler}</div>}
        </div>
      </div>
    </>,
    document.body
  );
};
