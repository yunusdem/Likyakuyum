import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

/**
 * Kaynak'tan toplu e-Belge gönderiminin istek bağlamı (docs/EBELGE_SIRA_VE_HIZ.md S3).
 *
 * Toplu gönderim mevcut hazırla / gönder yollarını belge belge çağırır; bu bağlam o çağrıların içinde:
 *  - belge başına tekrarlanan OKUMA sorgularını (son belge no, GİB mükellef listesi, kontör) bir kez yaptırır,
 *  - hazırlamada doğrulanan belgenin ETTN'ini ve saatini gönderime taşır (aynı XML → ICE doğrulaması bir kez),
 *  - gönderim kuyruğuna "bekleme, seride sırayla gönder" der (ebelgeKuyruk.service.ts kuyrugaAl).
 * Bağlam yoksa (tek belge, form gönderimi) hiçbir şey değişmez: her çağrı eskisi gibi doğrudan gider.
 *
 * Bu dosya servis içe aktarmaz (döngüsel bağımlılık olmasın): ebelge.service.ts ve ebelgeKuyruk.service.ts buradan okur.
 */

export interface TopluBelge {
  /** Kaynak fiş anahtarı (kaynakAnahtar) */
  anahtar: string;
  /** Gönderim sırası anahtarı: seri + yıl (aynı serideki belgeler ICE'ye numara sırasıyla, birbiri ardına gider) */
  sira: string;
  /** Toplu servis bu belgenin gönder çağrısını bitirince çözülür; kuyruk ICE'ye ondan önce çıkmaz (kaynak kaydı yarışı olmasın) */
  hazir: Promise<void>;
  /** Kuyruğa alınan gönderim işi: ICE sonucu (ya da belirsizliği) kesinleşince çözülür; hata fırlatmaz */
  gonderim?: Promise<void>;
  /** Kuyruğa alınan belgenin ETTN'i (giden kaydı) */
  uuid?: string;
}

/** Bir toplu gönderimin bütün belgelerince paylaşılan durum */
export interface TopluOrtak {
  /** Okuma sonuçları (anahtar → okunma zamanı + söz) */
  okumalar: Map<string, { zaman: number; is: Promise<unknown> }>;
  /** Hazırlama → gönderim: belge (anahtar + numara) başına ETTN ve düzenleme saati */
  kimlikler: Map<string, { uuid: string; saat: string }>;
  /** Önbellekteki kontör okunduktan sonra ön denetimden geçen belge sayısı (kalan kontörden düşülür) */
  kontorKullanilan: number;
}

export interface TopluBaglam {
  ortak: TopluOrtak;
  /** O an işlenen belge */
  belge?: TopluBelge;
}

const depo = new AsyncLocalStorage<TopluBaglam>();

export const topluBaglam = (): TopluBaglam | undefined => depo.getStore();

/** Yeni toplu gönderim bağlamı açar */
export const topluBaglamda = <T>(is: () => Promise<T>): Promise<T> =>
  depo.run({ ortak: { okumalar: new Map(), kimlikler: new Map(), kontorKullanilan: 0 } }, is);

/** Toplu bağlamın içinde tek bir belgenin işi (ortak durum paylaşılır). Bağlam yoksa olduğu gibi çalışır. */
export const belgeBaglaminda = <T>(belge: TopluBelge, is: () => Promise<T>): Promise<T> => {
  const dis = depo.getStore();
  if (!dis) return is();
  return depo.run({ ortak: dis.ortak, belge }, is);
};

/**
 * Toplu bağlamda okuma sorgusunu paylaşır: aynı anahtar `sureMs` içinde bir kez sorulur (uçuştaki sorgu da paylaşılır).
 * Hata veren ya da `sakla` false dönen sonuç saklanmaz (sonraki belge yeniden sorar). Bağlam yoksa doğrudan sorar.
 */
export const topluOku = <T>(
  anahtar: string,
  sureMs: number,
  getir: () => Promise<T>,
  sakla: (deger: T) => boolean = () => true
): Promise<T> => {
  const b = depo.getStore();
  if (!b) return getir();
  const { okumalar } = b.ortak;
  const kayit = okumalar.get(anahtar);
  if (kayit && Date.now() - kayit.zaman < sureMs) return kayit.is as Promise<T>;
  const is = getir();
  const yeni = { zaman: Date.now(), is: is as Promise<unknown> };
  okumalar.set(anahtar, yeni);
  const sil = () => { if (okumalar.get(anahtar) === yeni) okumalar.delete(anahtar); };
  is.then((d) => { if (!sakla(d)) sil(); }, sil);
  return is;
};

/** Toplu bağlamdaki bir okumayı atar (ör. kontör azalınca yeniden sorulsun) */
export const topluUnut = (anahtar: string): void => {
  depo.getStore()?.ortak.okumalar.delete(anahtar);
};

/** UBL IssueTime biçimi (invoiceBuilder simdi() ile aynı) */
const saatSimdi = (): string => new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/Istanbul", hour12: false });

/**
 * Toplu bağlamda işlenen belgenin ETTN'i ve saati: hazırlamada ilk kurulan değer gönderimde de kullanılır; böylece gönderimde
 * üretilen XML doğrulanan XML'in aynısı olur ve ICE doğrulaması (dogrulamaOnbellek) tekrarlanmaz. Girdide ETTN / saat varsa
 * (ör. Perakende fişinin kayıtlı ETTN'i) o korunur. Numara değiştiyse (seri ilerlemiş) yeni kimlik kurulur.
 */
export const topluKimlik = <T extends { belgeNo: string; uuid?: string; saat?: string }>(girdi: T): T => {
  const b = depo.getStore();
  const anahtar = b?.belge?.anahtar;
  if (!b || !anahtar) return girdi;
  const k = `${anahtar}|${String(girdi.belgeNo || "").trim().toUpperCase()}`;
  let kayit = b.ortak.kimlikler.get(k);
  if (!kayit) {
    kayit = { uuid: girdi.uuid?.trim() || randomUUID(), saat: girdi.saat?.trim() || saatSimdi() };
    b.ortak.kimlikler.set(k, kayit);
  }
  return { ...girdi, uuid: girdi.uuid?.trim() || kayit.uuid, saat: girdi.saat?.trim() || kayit.saat };
};
