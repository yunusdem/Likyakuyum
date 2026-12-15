import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
const depo = new AsyncLocalStorage();
export const topluBaglam = () => depo.getStore();
/** Yeni toplu gönderim bağlamı açar */
export const topluBaglamda = (is) => depo.run({ ortak: { okumalar: new Map(), kimlikler: new Map(), kontorKullanilan: 0 } }, is);
/** Toplu bağlamın içinde tek bir belgenin işi (ortak durum paylaşılır). Bağlam yoksa olduğu gibi çalışır. */
export const belgeBaglaminda = (belge, is) => {
    const dis = depo.getStore();
    if (!dis)
        return is();
    return depo.run({ ortak: dis.ortak, belge }, is);
};
/**
 * Toplu bağlamda okuma sorgusunu paylaşır: aynı anahtar `sureMs` içinde bir kez sorulur (uçuştaki sorgu da paylaşılır).
 * Hata veren ya da `sakla` false dönen sonuç saklanmaz (sonraki belge yeniden sorar). Bağlam yoksa doğrudan sorar.
 */
export const topluOku = (anahtar, sureMs, getir, sakla = () => true) => {
    const b = depo.getStore();
    if (!b)
        return getir();
    const { okumalar } = b.ortak;
    const kayit = okumalar.get(anahtar);
    if (kayit && Date.now() - kayit.zaman < sureMs)
        return kayit.is;
    const is = getir();
    const yeni = { zaman: Date.now(), is: is };
    okumalar.set(anahtar, yeni);
    const sil = () => { if (okumalar.get(anahtar) === yeni)
        okumalar.delete(anahtar); };
    is.then((d) => { if (!sakla(d))
        sil(); }, sil);
    return is;
};
/** Toplu bağlamdaki bir okumayı atar (ör. kontör azalınca yeniden sorulsun) */
export const topluUnut = (anahtar) => {
    depo.getStore()?.ortak.okumalar.delete(anahtar);
};
/** UBL IssueTime biçimi (invoiceBuilder simdi() ile aynı) */
const saatSimdi = () => new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/Istanbul", hour12: false });
/**
 * Toplu bağlamda işlenen belgenin ETTN'i ve saati: hazırlamada ilk kurulan değer gönderimde de kullanılır; böylece gönderimde
 * üretilen XML doğrulanan XML'in aynısı olur ve ICE doğrulaması (dogrulamaOnbellek) tekrarlanmaz. Girdide ETTN / saat varsa
 * (ör. Perakende fişinin kayıtlı ETTN'i) o korunur. Numara değiştiyse (seri ilerlemiş) yeni kimlik kurulur.
 */
export const topluKimlik = (girdi) => {
    const b = depo.getStore();
    const anahtar = b?.belge?.anahtar;
    if (!b || !anahtar)
        return girdi;
    const k = `${anahtar}|${String(girdi.belgeNo || "").trim().toUpperCase()}`;
    let kayit = b.ortak.kimlikler.get(k);
    if (!kayit) {
        kayit = { uuid: girdi.uuid?.trim() || randomUUID(), saat: girdi.saat?.trim() || saatSimdi() };
        b.ortak.kimlikler.set(k, kayit);
    }
    return { ...girdi, uuid: girdi.uuid?.trim() || kayit.uuid, saat: girdi.saat?.trim() || kayit.saat };
};
