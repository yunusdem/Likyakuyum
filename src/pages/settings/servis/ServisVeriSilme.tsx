import React, { useCallback, useMemo } from "react";
import SecmeliSilme, { SecmeliSilmeApi } from "../../../components/servis/SecmeliSilme";
import { apiClient } from "../../../services/apiClient";
import { servisSecenek } from "../../../services/servisService";

/** Servis › Seçerek veri silme (docs/VERI_SILME_SERVIS_YOL_HARITASI.md F5): istekler servis biletiyle */
const ServisVeriSilme: React.FC<{ veritabani: string; servisKapandi: (mesaj: string) => void }> = ({ servisKapandi }) => {
  const api = useMemo<SecmeliSilmeApi>(() => {
    const veri = <T,>(r: { data?: T }) => r.data as T;
    return {
      onDurum: async () => veri(await apiClient.get("/servis/silme/turler", undefined, servisSecenek())),
      liste: async (q) => veri(await apiClient.get("/servis/silme/liste", { ...q }, servisSecenek())),
      tumu: async (q) => veri(await apiClient.get("/servis/silme/tumu", { ...q }, servisSecenek())),
      cariOzeti: async (id) => veri(await apiClient.get(`/servis/silme/cari/${id}`, undefined, servisSecenek())),
      sil: async (g) => veri(await apiClient.post("/servis/silme", g, servisSecenek())),
      durum: async (id) => veri(await apiClient.get(`/servis/silme/${id}`, undefined, servisSecenek({ silent: true }))),
    };
  }, []);
  const hataYakala = useCallback(
    (e: any) => {
      if (e?.kod === "SERVIS_GIRISI" || e?.kod === "SERVIS_SIFRE_DEGISMELI") {
        servisKapandi(e?.message || "Servis oturumu kapandı. Şifreyi yeniden girin.");
        return true;
      }
      return false;
    },
    [servisKapandi]
  );
  return <SecmeliSilme api={api} hataYakala={hataYakala} />;
};

export default ServisVeriSilme;
