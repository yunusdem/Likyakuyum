import { apiClient, RequestOptions } from "./apiClient";

/**
 * Ayarlar › Servis (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V11–V13). Servis bileti yalnız bellekte tutulur: sayfa yenilenince ya da
 * 15 dakika işlem yapılmayınca şifre yeniden sorulur. Her servis isteği X-Servis-Bileti başlığını taşır.
 */

export const SERVIS_BOS_DAKIKA = 15;

export interface ServisDurumu {
  etkin: boolean;
  yonetici: boolean;
  tanimli: boolean;
  kilitKalanSn: number;
  firmaUnvan: string | null;
  firmaKodu: string | null;
  veritabani: string | null;
  musteriNo: string | null;
}

export type ServisGirisSonucu = { bilet: string; sifreDegismeli: boolean; dakika: number } | { kilitKalanSn: number };

let bilet: string | null = null;
let sonIslem = 0;

const veri = <T>(r: { data?: T }): T => r.data as T;

export const servisBileti = {
  al: (): string | null => (bilet && Date.now() - sonIslem < SERVIS_BOS_DAKIKA * 60_000 ? bilet : null),
  yaz: (b: string | null) => {
    bilet = b;
    sonIslem = Date.now();
  },
  dokun: () => {
    if (bilet) sonIslem = Date.now();
  },
  sonIslem: () => sonIslem,
};

/** Servis bileti gerektiren istek seçenekleri */
export const servisSecenek = (o: RequestOptions = {}): RequestOptions => ({
  ...o,
  headers: { ...(o.headers || {}), "X-Servis-Bileti": servisBileti.al() || "" },
});

export const ServisService = {
  async durum(): Promise<ServisDurumu> {
    return veri<ServisDurumu>(await apiClient.get("/servis/durum"));
  },
  async giris(sifre: string): Promise<ServisGirisSonucu> {
    const r = veri<ServisGirisSonucu>(await apiClient.post("/servis/giris", { sifre }));
    if ("bilet" in r) servisBileti.yaz(r.bilet);
    return r;
  },
  async sifreDegistir(mevcut: string, yeni: string): Promise<void> {
    const r = veri<{ bilet: string }>(await apiClient.post("/servis/sifre-degistir", { mevcut, yeni }));
    servisBileti.yaz(r.bilet);
  },
  /** Bileti sunucuda yeniler (işlem yapıldıkça çağrılır); düşmüşse hata (kod SERVIS_GIRISI) */
  async yenile(): Promise<{ gecici: boolean; veritabani: string | null }> {
    const r = veri<{ bilet: string; gecici: boolean; veritabani: string | null }>(await apiClient.get("/servis/oturum", undefined, servisSecenek()));
    servisBileti.yaz(r.bilet);
    return r;
  },
  cikis() {
    servisBileti.yaz(null);
  },
};
