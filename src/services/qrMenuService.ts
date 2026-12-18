import { apiClient, getEffectiveApiUrl } from "./apiClient";
import { dosyaGetir, indirBlob } from "./raporService";

/** Genel QR menü istemcisi (docs/TICARI_ADISYON_YOL_HARITASI.md §13). Açık uçlar personel oturumu / veritabanı başlığı göndermez. */
export type QrmGorunum = "liste" | "kart";
export interface QrMenuAyari { acik: boolean; anahtar: string; baslik: string; not: string; bolgeId: number | null; renk: string; logo: number | null; gorunum: QrmGorunum; kapak: number | null; grupSirasi: number[] }
export interface QrMenuDurumu { ayar: QrMenuAyari; musteriNo: string | null; varsayilanBaslik: string }
/** aciklama (§19 QA1): stok kartı Açıklama; yalnız doluysa gelir */
export interface AcikUrun { id: number; ad: string; fiyat: number; porsiyonlar: { ad: string; fiyat: number }[]; resim: number | null; one: boolean; aciklama?: string }
export interface AcikGrup { ad: string; urunler: AcikUrun[] }
export interface AcikMenu { baslik: string; not: string; renk: string; logo: number | null; kapak: number | null; gorunum: QrmGorunum; acik: boolean; guncel: string; gruplar: AcikGrup[] }
export interface QrMenuUrunu { stokKartId: number; ad: string; grup: string; fiyat: number | null; porsiyonlar: { ad: string; fiyat: number }[]; resim: number | null; resimBayt: number; gizli: boolean; one: boolean }
export interface QrMenuGrubu { stokGrupId: number | null; ad: string; urunSayisi: number }
export type QrMenuAyarGirdisi = Partial<Pick<QrMenuAyari, "acik" | "baslik" | "not" | "bolgeId" | "renk" | "gorunum">>;

const acikKok = () => `${getEffectiveApiUrl()}/qr-menu`;
const q = (o: Record<string, string | number | null | undefined>) =>
  Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");

async function acikIstek<T>(yol: string): Promise<T> {
  const ctrl = new AbortController();
  const sure = setTimeout(() => ctrl.abort(), 20000);
  let r: Response;
  try { r = await fetch(`${acikKok()}${yol}`, { headers: { Accept: "application/json" }, cache: "no-store", signal: ctrl.signal }); }
  catch { throw Object.assign(new Error("Bağlantı kurulamadı. İnternetinizi kontrol edin."), { status: 0 }); }
  finally { clearTimeout(sure); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j?.message || `Hata ${r.status}`), { status: r.status, kod: j?.errors?.kod as string | undefined });
  return j.data as T;
}

export const QrMenuAcik = {
  menu: (m: string, k: string) => acikIstek<AcikMenu>(`?${q({ m, k })}`),
  masadan: (m: string, qr: string) => acikIstek<{ m: string; k: string; masa: string }>(`/masa?${q({ m, q: qr })}`),
  resimAdresi: (m: string, k: string, id: number, v: number) => `${acikKok()}/resim/${id}?${q({ m, k, v })}`,
  logoAdresi: (m: string, k: string, v: number) => `${acikKok()}/logo?${q({ m, k, v })}`,
  kapakAdresi: (m: string, k: string, v: number) => `${acikKok()}/kapak?${q({ m, k, v })}`,
};

/** Personel görsel / logo: oturumlu istek → nesne adresi (aynı sürüm bir kez indirilir) */
const blobOnbellek = new Map<string, Promise<string>>();
const blobAdresi = (anahtar: string, yol: string) => {
  let p = blobOnbellek.get(anahtar);
  if (!p) { p = dosyaGetir(yol, "image/*").then((b) => URL.createObjectURL(b)); blobOnbellek.set(anahtar, p); p.catch(() => blobOnbellek.delete(anahtar)); }
  return p;
};

export const QrMenuService = {
  durum: async () => (await apiClient.get<QrMenuDurumu>("/adisyon/qr-menu")).data,
  kaydet: async (g: QrMenuAyarGirdisi) => (await apiClient.put<QrMenuDurumu>("/adisyon/qr-menu", g)).data,
  anahtarYenile: async () => (await apiClient.post<QrMenuDurumu>("/adisyon/qr-menu/anahtar", {})).data,
  logoYaz: async (resim: string | null) => (await apiClient.put<QrMenuDurumu>("/adisyon/qr-menu/logo", { resim })).data,
  urunler: async () => (await apiClient.get<QrMenuUrunu[]>("/adisyon/qr-menu/urunler")).data || [],
  gizle: async (id: number, gizli: boolean) => (await apiClient.put<{ stokKartId: number; gizli: boolean }>(`/adisyon/qr-menu/urun/${id}/gizli`, { gizli })).data,
  oneCikar: async (id: number, one: boolean) => (await apiClient.put<{ stokKartId: number; one: boolean }>(`/adisyon/qr-menu/urun/${id}/one`, { one })).data,
  gruplar: async () => (await apiClient.get<QrMenuGrubu[]>("/adisyon/qr-menu/gruplar")).data || [],
  grupSirasi: async (sira: (number | null)[]) => (await apiClient.put<QrMenuGrubu[]>("/adisyon/qr-menu/gruplar", { sira })).data || [],
  kapakYaz: async (resim: string | null) => (await apiClient.put<QrMenuDurumu>("/adisyon/qr-menu/kapak", { resim })).data,
  kapakBlob: (v: number) => blobAdresi(`k${v}`, `/adisyon/qr-menu/kapak?v=${v}`),
  urunResmi: async (id: number, resim: string | null) => (await apiClient.put<{ stokKartId: number; resim: number | null }>(`/adisyon/qr-menu/urun/${id}/resim`, { resim })).data,
  onizleme: async () => (await apiClient.get<AcikMenu>("/adisyon/qr-menu/onizleme")).data,
  resimBlob: (id: number, v: number) => blobAdresi(`u${id}:${v}`, `/adisyon/qr-menu/urun/${id}/resim?v=${v}`),
  logoBlob: (v: number) => blobAdresi(`l${v}`, `/adisyon/qr-menu/logo?v=${v}`),
  async menuPdf(koken: string, m: string | null) { indirBlob(await dosyaGetir(`/adisyon/qr-menu/pdf/menu?${q({ koken, m })}`, "application/pdf"), "QR-Menu.pdf"); },
  async afisPdf(koken: string, m: string | null) { indirBlob(await dosyaGetir(`/adisyon/qr-menu/pdf/afis?${q({ koken, m })}`, "application/pdf"), "QR-Menu-Afis.pdf"); },
};
