import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { sayfaKapaliMi } from "../../config/modulKatalogu";
import { NumeratorService } from "../../services/numeratorService";
import { numaratorEksikleri } from "./numaratorEksikleri";

/**
 * Sarraf fişi için girilmemiş Numaratörler satırları (docs/NUMARATOR_YOL_HARITASI.md §5c). `denetle` satırları sunucudan
 * yeniden okur: kaydetmeden hemen önce çağrılır. Okunamazsa bilinen son hâl geçerlidir; bağlantı hatası tek başına engel olmaz.
 */
export const useNumaratorEksikleri = (kullan: boolean): { eksikler: string[]; denetle: () => Promise<string[]> } => {
  const { user } = useAuth();
  const ebelgeAcik = !sayfaKapaliMi(user?.merkez?.moduller, "/e-belge");
  const [eksikler, setEksikler] = useState<string[]>([]);
  const sonRef = useRef<string[]>([]);

  const denetle = useCallback(async () => {
    if (!kullan) return [];
    try {
      const yeni = numaratorEksikleri(await NumeratorService.getNumerators(true), ebelgeAcik);
      if (yeni.join() !== sonRef.current.join()) {
        sonRef.current = yeni;
        setEksikler(yeni);
      }
    } catch {
      /* bilinen son hâl geçerli */
    }
    return sonRef.current;
  }, [kullan, ebelgeAcik]);

  const eksikVar = eksikler.length > 0;
  useEffect(() => { void denetle(); }, [denetle]);
  // Satırlar başka sekmede girilince uyarı, bu sekmeye dönülünce kalkar
  useEffect(() => {
    if (!eksikVar) return;
    const odak = () => void denetle();
    window.addEventListener("focus", odak);
    return () => window.removeEventListener("focus", odak);
  }, [eksikVar, denetle]);

  return { eksikler, denetle };
};
