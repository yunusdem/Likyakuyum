import React, { useEffect, useRef, useState } from "react";
import { Button, ProgressBar, Spinner } from "react-bootstrap";
import { IconAlertTriangle, IconCircleCheck } from "@tabler/icons-react";
import { AuthService } from "../../services/authService";

/**
 * Seçerek veri silme sürerken bütün açık ekranları kapatan uyarı (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V21, V24).
 * Durum 15 sn'lik oturum yoklamasından (/auth/oturum) ya da bir kayıt isteğinin 423 SERVIS_DURAKLAMA yanıtından gelir;
 * perde açıkken 3 sn'de bir sorulur. Silme bitince "Tamam" ile kapanır.
 */

interface Duraklama {
  silmeId: number;
  veritabani: string;
  yapan: string;
  asama: "YEDEK" | "SILME" | "DEVIR" | "GERI_YUKLEME";
  toplam: number;
  islenen: number;
}

const ASAMA_ADI: Record<Duraklama["asama"], string> = {
  YEDEK: "Silmeden önce yedek alınıyor",
  SILME: "Kayıtlar siliniyor",
  DEVIR: "Devir açılışları yenileniyor",
  GERI_YUKLEME: "Veritabanı yedekten geri yükleniyor",
};

const ServisDuraklamaPerdesi: React.FC = () => {
  const [d, setD] = useState<Duraklama | null>(null);
  const [bitti, setBitti] = useState<string | null>(null);
  const onceki = useRef<Duraklama | null>(null);

  useEffect(() => {
    const dinle = (e: Event) => {
      const yeni = ((e as CustomEvent).detail as Duraklama | null) ?? null;
      if (onceki.current && !yeni) setBitti(onceki.current.veritabani);
      if (yeni) setBitti(null);
      onceki.current = yeni;
      setD(yeni);
    };
    window.addEventListener("likya_servis_duraklama", dinle);
    return () => window.removeEventListener("likya_servis_duraklama", dinle);
  }, []);

  useEffect(() => {
    if (!d) return;
    const t = window.setInterval(() => AuthService.oturumYokla().catch(() => undefined), 3000);
    return () => window.clearInterval(t);
  }, [!!d]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!d && !bitti) return null;
  const oran = d && d.toplam > 0 ? Math.round((d.islenen / d.toplam) * 100) : 0;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      style={{ position: "fixed", inset: 0, zIndex: 3000, background: "rgba(20,20,30,.72)" }}
      className="d-flex align-items-center justify-content-center p-3"
    >
      <div className="bg-white rounded-3 shadow p-4 text-center" style={{ width: 480, maxWidth: "100%" }}>
        {d ? (
          <>
            <IconAlertTriangle size={44} className="text-warning mb-2" />
            <h5 className="mb-2">Servis işlemi sürüyor</h5>
            <p className="mb-3">
              <b>{d.veritabani}</b> veritabanında {d.asama === "GERI_YUKLEME" ? "yedekten geri yükleme yapılıyor" : "veri siliniyor"}. Bitene kadar <b>hiçbir giriş yapmayın</b>; ekran kendiliğinden açılacak.
            </p>
            <div className="small text-muted mb-2 d-flex align-items-center justify-content-center gap-2">
              <Spinner animation="border" size="sm" />
              {ASAMA_ADI[d.asama]}
              {d.asama === "SILME" && d.toplam > 0 && ` · ${d.islenen} / ${d.toplam}`}
            </div>
            <ProgressBar now={d.asama === "SILME" ? oran : 100} animated striped={d.asama !== "SILME"} />
          </>
        ) : (
          <>
            <IconCircleCheck size={44} className="text-success mb-2" />
            <h5 className="mb-2">Servis işlemi bitti</h5>
            <p className="mb-3">
              <b>{bitti}</b> veritabanındaki silme tamamlandı. Açık ekranlardaki bilgiler değişmiş olabilir; yenileyerek devam edin.
            </p>
            <Button onClick={() => setBitti(null)}>Tamam</Button>
          </>
        )}
      </div>
    </div>
  );
};

export default ServisDuraklamaPerdesi;
