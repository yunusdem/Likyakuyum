import React, { useEffect, useState } from "react";
import { Alert } from "react-bootstrap";
import { Link } from "react-router-dom";
import { IconCalendarEvent } from "@tabler/icons-react";
import { useAuth } from "../../context/AuthContext";
import { devirBildirimi } from "../../services/devirService";
import type { DevirBildirimi } from "./devirTipleri";
import { DEVIR_BANDI_YENILE_OLAYI } from "./devirBandiOlayi";

/**
 * Yıl sonu devri üst bandı (docs/DEVIR_YOL_HARITASI.md):
 * - K2: eski yıl devredildiyse herkese "devredildi" (geçişten önce 01.01'de geçileceği, sonra yeni fişlerin yeni yılda girileceği).
 * - K28: devir yapılmadıysa 15.12'den itibaren Sistem Yöneticisine hatırlatma.
 * Sunucuya oturum başına bir kez sorulur (10 dakika önbellek); kurulum sürümünde boş döner.
 */
const ONBELLEK_MS = 10 * 60 * 1000;
let onbellek: { anahtar: string; zaman: number; veri: DevirBildirimi | null } | null = null;

const gunYaz = (g: string) => g.slice(0, 10).split("-").reverse().join(".");

const DevirUyariBandi: React.FC = () => {
  const { user } = useAuth();
  let db = "";
  try {
    db = localStorage.getItem("kuyumcu_erp_last_db") || localStorage.getItem("kuyumcu_erp_active_db") || "";
  } catch {
    db = "";
  }
  const anahtar = `${db}:${user?.username ?? ""}`;
  const [b, setB] = useState<DevirBildirimi | null>(onbellek && onbellek.anahtar === anahtar ? onbellek.veri : null);
  const [surum, setSurum] = useState(0);

  // Devir / Yenile / Geri Al bitti: önbellek beklenmez (geri alınan yıl için "devredildi" kalmasın)
  useEffect(() => {
    const yenile = () => {
      onbellek = null;
      setSurum((x) => x + 1);
    };
    window.addEventListener(DEVIR_BANDI_YENILE_OLAYI, yenile);
    return () => window.removeEventListener(DEVIR_BANDI_YENILE_OLAYI, yenile);
  }, []);

  useEffect(() => {
    if (!user) return;
    if (onbellek && onbellek.anahtar === anahtar && Date.now() - onbellek.zaman < ONBELLEK_MS) {
      setB(onbellek.veri);
      return;
    }
    let iptal = false;
    void devirBildirimi().then((v) => {
      onbellek = { anahtar, zaman: Date.now(), veri: v };
      if (!iptal) setB(v);
    });
    return () => {
      iptal = true;
    };
  }, [user, anahtar, surum]);

  if (!b) return null;
  if (b.devredildi) {
    const d = b.devredildi;
    return (
      <Alert variant={d.gecisYapildi ? "secondary" : "info"} className="d-flex align-items-center gap-2 py-2 mb-2 small">
        <IconCalendarEvent size={18} className="flex-shrink-0" />
        <span>
          {d.gecisYapildi
            ? `Bu yıl ${d.yeniYil} yılına devredildi (${d.yeniFirmaKodu}). Yeni fişleri ${d.yeniYil} yılında girin. `
            : `${d.yeniYil} yılı açıldı (${d.yeniFirmaKodu}); 01.01.${d.yeniYil} 00:00'da girişler yeni yıla geçer. `}
          {user?.isSysAdmin
            ? `${gunYaz(d.kesim)} ve öncesine fiş girilir ya da düzeltilirse yeni yılın açılışı için Firma Tanımları › Devir › Devri Yenile kullanılmalı.`
            : `${gunYaz(d.kesim)} ve öncesine fiş girer ya da düzeltirseniz Sistem Yöneticisine haber verin; yeni yılın açılışı güncellenmeli.`}
        </span>
      </Alert>
    );
  }
  if (b.hatirlatma) {
    return (
      <Alert variant="warning" className="d-flex align-items-center gap-2 py-2 mb-2 small">
        <IconCalendarEvent size={18} className="flex-shrink-0" />
        <span>
          {b.hatirlatma.yeniYil} devri henüz yapılmadı.{" "}
          <Link to="/ayarlar/firma-tanimlari?sekme=devir">Firma Tanımları › Devir</Link> sekmesinden yapabilirsiniz.
        </span>
      </Alert>
    );
  }
  return null;
};

export default DevirUyariBandi;
