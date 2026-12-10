import { KurKaynakRepository } from "../../models/kurKaynakSql.repository.js";
import { CompanySqlRepository } from "../../models/companySql.repository.js";
import { KAYNAKLAR } from "../../piyasa/kaynaklar/index.js";
import { PiyasaService } from "../piyasa.service.js";
import { KurService } from "../kur.service.js";
import { ApiError } from "../../utils/ApiError.js";
import { komisyonUygula } from "./kurKomisyon.js";
import { ESKI_ZIYNET, kartAltinTuru, siteAltinKurlari, siteHasVerir } from "./kurSarrafiye.js";
/**
 * Anlık Fiyat Listesi kur kaynağı (docs/KUR_KAYNAGI_YOL_HARITASI.md).
 * Kaynak: Merkez Bankası (tcmb) ya da Piyasa panosundaki siteler. Komisyon sunucuda uygulanır.
 */
export const TCMB = "tcmb";
/** Verisi bundan eski kaynak uygulanmaz (K9) */
const ESKI_VERI_MS = 90_000;
/** TCMB XML'i firmalar arasında ortak, kısa süre önbellekte (otomatik çekme sık çalışır) */
const TCMB_ONBELLEK_MS = 60_000;
/**
 * Listedeki birim, TCMB'nin birimiyle aynıdır (JPY 100 adet). Siteler 1 adet fiyatı verir → çarpılır.
 */
const SITE_BIRIM_CARPANI = { JPY: 100 };
const HAS = "HAS";
/** Altın ürün tipleri F12 ile HAS'tan hesaplanır, "kaynakta yok" sayılmaz */
const ALTIN_TIPLERI = new Set([1, 3]);
let tcmbOnbellek = null;
let tcmbSonHata = false;
const tcmbKurlari = async () => {
    if (tcmbOnbellek && Date.now() - tcmbOnbellek.zaman < TCMB_ONBELLEK_MS)
        return tcmbOnbellek.veri;
    const veri = await KurService.fetchTcmbRates();
    tcmbSonHata = Object.keys(veri).length === 0;
    if (!tcmbSonHata)
        tcmbOnbellek = { zaman: Date.now(), veri };
    return tcmbOnbellek?.veri ?? veri;
};
export const siteDurumu = (a) => {
    if (a.durum !== "canli")
        return a.durum;
    if (!a.sonGuncelleme || Date.now() - new Date(a.sonGuncelleme).getTime() > ESKI_VERI_MS)
        return "kopuk";
    return "canli";
};
/** Sitenin döviz + HAS satırları → birim kodu başına ham fiyat (ortakKod: USDTRY → USD) */
export const siteHamKurlari = (a) => {
    const harita = new Map();
    for (const g of a.gruplar) {
        for (const s of g.satirlar) {
            const ok = s.ortakKod ?? "";
            const m = /^([A-Z]{3})TRY$/.exec(ok);
            const kod = m ? m[1] : ok === HAS ? HAS : null;
            if (!kod || harita.has(kod))
                continue;
            const c = SITE_BIRIM_CARPANI[kod] ?? 1;
            const alis = s.alis !== null ? s.alis * c : null;
            const satis = s.satis !== null ? s.satis * c : null;
            harita.set(kod, { dovizAlis: alis, dovizSatis: satis, bazAlis: alis, bazSatis: satis });
        }
    }
    return harita;
};
export const tcmbHamKurlari = (veri) => {
    const harita = new Map();
    for (const [kod, r] of Object.entries(veri)) {
        const dovizAlis = r.forexBuying ?? null;
        const dovizSatis = r.forexSelling ?? null;
        // K7: komisyon TCMB efektifinin üstüne, efektif yoksa dövizin üstüne
        harita.set(kod.toUpperCase(), {
            dovizAlis,
            dovizSatis,
            bazAlis: r.banknoteBuying ?? dovizAlis,
            bazSatis: r.banknoteSelling ?? dovizSatis,
        });
    }
    return harita;
};
export const KurKaynakService = {
    /**
     * Firma Tanımları › Kur Kaynağı seçim listesi + seçili kaynak.
     * Sitelere bağlanmaz (K20): bağlantı yalnız çekimde ve yalnız seçili kaynağa açılır.
     */
    async kaynaklar(ctx) {
        const secili = await KurKaynakRepository.seciliKaynak(ctx);
        return { secili, kaynaklar: [{ kod: TCMB, ad: "Merkez Bankası" }, ...KAYNAKLAR.map((k) => ({ kod: k.kod, ad: k.ad }))] };
    },
    async seciliKaydet(kaynak, degistiren, ctx) {
        if (kaynak !== TCMB && !KAYNAKLAR.some((k) => k.kod === kaynak))
            throw ApiError.badRequest("Geçersiz kur kaynağı.");
        await KurKaynakRepository.kaynakKaydet(kaynak, degistiren, ctx);
    },
    komisyonlar: (ctx) => KurKaynakRepository.komisyonlar(ctx),
    async komisyonKaydet(satirlar, ctx) {
        if (!Array.isArray(satirlar))
            throw ApiError.badRequest("Komisyon listesi gönderilmedi.");
        const temiz = satirlar.map((s) => {
            const deger = (v, ad) => {
                const n = Math.abs(Number(v) || 0);
                if (!Number.isFinite(n) || n > 1_000_000)
                    throw ApiError.badRequest(`${s?.kod ?? ""} ${ad} komisyonu geçersiz.`);
                return n;
            };
            const tur = (v) => (v === "Y" ? "Y" : "T");
            const k = {
                paraId: Number(s?.paraId),
                alisTur: tur(s?.alisTur),
                alisDeger: deger(s?.alisDeger, "efektif alış"),
                satisTur: tur(s?.satisTur),
                satisDeger: deger(s?.satisDeger, "efektif satış"),
                dovizAlisTur: tur(s?.dovizAlisTur),
                dovizAlisDeger: deger(s?.dovizAlisDeger, "döviz alış"),
                dovizSatisTur: tur(s?.dovizSatisTur),
                dovizSatisDeger: deger(s?.dovizSatisDeger, "döviz satış"),
            };
            return k;
        });
        for (const s of temiz) {
            if (!Number.isInteger(s.paraId) || s.paraId <= 0)
                throw ApiError.badRequest("Komisyon satırında para birimi eksik.");
            const yuzdeler = [
                [s.alisTur, s.alisDeger],
                [s.satisTur, s.satisDeger],
                [s.dovizAlisTur, s.dovizAlisDeger],
                [s.dovizSatisTur, s.dovizSatisDeger],
            ];
            if (yuzdeler.some(([t, d]) => t === "Y" && d >= 100))
                throw ApiError.badRequest("Yüzde komisyon 100'den küçük olmalı.");
        }
        await KurKaynakRepository.komisyonKaydet(temiz, ctx);
    },
    /** Kaynaktan çek (verilmezse firmada seçili kaynak), komisyonu uygula, listedeki birimlerle eşle */
    async cek(kaynakArg, ctx) {
        const kaynak = kaynakArg || (await KurKaynakRepository.seciliKaynak(ctx));
        let ham;
        let altin;
        let kaynakAd;
        let sonGuncelleme;
        if (kaynak === TCMB) {
            const veri = await tcmbKurlari();
            if (Object.keys(veri).length === 0)
                throw ApiError.badRequest("Merkez Bankası kurları alınamadı.");
            ham = tcmbHamKurlari(veri);
            kaynakAd = "Merkez Bankası";
            sonGuncelleme = tcmbOnbellek ? new Date(tcmbOnbellek.zaman).toISOString() : null;
        }
        else {
            if (!KAYNAKLAR.some((k) => k.kod === kaynak))
                throw ApiError.badRequest("Geçersiz kur kaynağı.");
            const a = await PiyasaService.tekKaynak(kaynak);
            if (siteDurumu(a) !== "canli") {
                throw ApiError.badRequest(`${a.ad} kaynağına şu an bağlanılamıyor; fiyatlar uygulanmadı.`);
            }
            ham = siteHamKurlari(a);
            // HAS vermeyen kaynakta F12 çalışamaz: sarrafiye + gram altın siteden doğrudan (K22)
            altin = siteHasVerir(a) ? undefined : siteAltinKurlari(a);
            kaynakAd = a.ad;
            sonGuncelleme = a.sonGuncelleme;
        }
        const [komisyonlar, tanim] = await Promise.all([
            KurKaynakRepository.komisyonlar(ctx),
            CompanySqlRepository.getDefinitions(ctx),
        ]);
        const ondalik = tanim?.KUR_KURUS_SAYISI ?? 6;
        return KurKaynakService.eslestir(kaynak, kaynakAd, sonGuncelleme, ham, komisyonlar, Number(ondalik), altin);
    },
    /**
     * Saf eşleme (testte doğrudan çağrılır).
     * `altinKurlari` yalnız HAS vermeyen kaynakta verilir: sarrafiye / gram kartı siteden doğrudan dolar (K21–K23).
     */
    eslestir(kaynak, kaynakAd, sonGuncelleme, ham, birimler, ondalik, altinKurlari) {
        const satirlar = [];
        const eksikBirimler = [];
        let hasGeldi = false;
        for (const b of birimler) {
            const kod = b.kod.trim().replace(/İ/g, "I").toUpperCase();
            const altin = b.urunTipi !== null && ALTIN_TIPLERI.has(b.urunTipi);
            const kur = ham.get(kod);
            const sonuc = kur ? komisyonUygula(kur, b, ondalik) : null;
            if (sonuc) {
                satirlar.push({ paraId: b.paraId, kod: b.kod, ...sonuc });
                if (kod === HAS)
                    hasGeldi = true;
                continue;
            }
            if (altinKurlari && kod !== HAS) {
                const tur = kartAltinTuru(b.kod, b.ad, b.urunTipi);
                if (tur) {
                    const k = tur === ESKI_ZIYNET ? undefined : altinKurlari.get(tur);
                    const s = k ? komisyonUygula(k, b, ondalik) : null;
                    if (s)
                        satirlar.push({ paraId: b.paraId, kod: b.kod, ...s });
                    else
                        eksikBirimler.push(b.kod);
                    continue;
                }
            }
            // Altınlar F12 ile hesaplanır; HAS yalnız sitelerde beklenir (TCMB'de yok)
            if (kod === HAS ? kaynak !== TCMB : !altin)
                eksikBirimler.push(b.kod);
        }
        return { kaynak, kaynakAd, sonGuncelleme, satirlar, eksikBirimler, hasGeldi };
    },
};
