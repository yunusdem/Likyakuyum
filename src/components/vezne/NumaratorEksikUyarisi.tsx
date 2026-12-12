import React from "react";
import { Alert } from "react-bootstrap";
import { Link } from "react-router-dom";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useSayfaErisimi } from "../../hooks/useSayfaErisimi";

const NUMARATOR_YOLU = "/ayarlar/numeratorler";

/** Sarraf fişi ekranı: girilmemiş Numaratörler satırlarını ve nereden girileceğini söyler. Girilene kadar fiş kaydedilmez. */
const NumaratorEksikUyarisi: React.FC<{ eksikler: string[] }> = ({ eksikler }) => {
  const sayfaAcik = useSayfaErisimi();
  if (!eksikler.length) return null;
  return (
    <Alert variant="danger" className="d-flex align-items-center gap-2 mb-2 mx-1 py-2 px-3 small">
      <IconAlertTriangle size={18} className="flex-shrink-0" />
      <span>
        <strong>Numaratör girilmeden fiş kaydedilmez.</strong> Eksik: {eksikler.join(", ")}.{" "}
        {sayfaAcik(NUMARATOR_YOLU)
          ? <><Link to={NUMARATOR_YOLU}>Ayarlar › Numaratörler</Link> ekranından girip kaydedin.</>
          : "Ayarlar › Numaratörler ekranından girilmeli; yöneticinize haber verin."}
      </span>
    </Alert>
  );
};

export default NumaratorEksikUyarisi;
