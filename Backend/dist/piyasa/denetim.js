import { KAYNAKLAR, panodaMi } from "./kaynaklar/index.js";
import { DENETIM_TABANI, TABAN_URETIM } from "./denetimTaban.js";
import { logger } from "../utils/logger.js";
/**
 * Piyasa ekranında kaynaklar arası kıyasa giren kalemler: Karşılaştırma tablosu ve üst şerit
 * (src/pages/piyasa/piyasaBicim.ts ORTAK_KALEMLER / SERIT_KALEMLERI ile AYNI tutulur; tmp/piyasa-genel-test/duzeltme-test.ts denetler).
 * Kaybolan kalemin etkisi buna göre yazılır; hiçbir yere girmeyen kalem (ör. Kapalıçarşı Dolar Endeksi) yalnız karttan düşer → bilgi.
 */
export const KIYAS_KALEMLERI = new Set([
    "HAS", "GRAM", "ONS", "AYAR22", "AYAR18", "AYAR14", "USDKG", "EURKG",
    "CEYREK_YENI", "CEYREK_ESKI", "YARIM_YENI", "YARIM_ESKI", "TAM_YENI", "TAM_ESKI", "ATA_YENI", "ATA_ESKI", "ATA5_YENI", "ATA5_ESKI", "GREMSE_YENI", "GREMSE_ESKI",
    "GUMUS_TL", "GUMUS_ONS",
    "USDTRY", "EURTRY", "GBPTRY", "CHFTRY", "AUDTRY", "CADTRY", "SARTRY", "JPYTRY", "AEDTRY",
    "EURUSD", "GBPUSD", "USDCHF", "USDJPY",
]);
export const SERIT_KALEMLERI = new Set(["HAS", "GRAM", "ONS", "USDTRY", "EURTRY", "CEYREK_YENI", "GUMUS_TL"]);
/** Kaybolan ortak kalemin ekrandaki etkisi; null → yalnız o sitenin kartında görünüyordu */
const eksikEtkisi = (ok) => {
    const etki = [];
    if (SERIT_KALEMLERI.has(ok))
        etki.push("karşılaştırmadan ve üst şeritten düştü");
    else if (KIYAS_KALEMLERI.has(ok))
        etki.push("karşılaştırmadan düştü");
    // Kur Kaynağı (F8) döviz birimlerini …TRY ortak kodundan, HAS'ı HAS'tan alır (services/kur/kurKaynak.service.ts siteHamKurlari)
    if (ok === "HAS" || /^[A-Z]{3}TRY$/.test(ok))
        etki.push("bu site Kur Kaynağı seçiliyse birim gelmez");
    return etki.length ? etki.join("; ") : null;
};
/** "2026-12-12T17:54:41Z" → "12.12.2026 20:54" (Türkiye saati) */
const trTarihSaat = (iso) => new Date(iso).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
/**
 * Ölçek kayması: alış ve satış AYRI AYRI diğer sitelerin aynı tarafının ortancasıyla kıyaslanır; ikisi de AYNI YÖNDE bu orandan
 * fazla saparsa uyarı. Birim değişikliği (×1000) ve yanlış eşleme iki tarafı birlikte kaydırır; makas farkı (gişe fiyatı,
 * 14 ayarda bilezik satışı %34 makas) kaydırmaz — orta fiyat kıyası bu yüzden yanıltıyordu (09.12.2026 canlı deneme).
 */
export const OLCEK_ESIGI = 0.05;
/** Yalnız bir tarafı kıyaslanabilen kalemde (alış yok ya da yeterli site yok) eşik: yalnız kaba birim hatası yakalanır */
export const OLCEK_TEK_TARAF_ESIGI = 0.25;
/** Bir tarafın kıyası için gereken en az başka site sayısı */
const OLCEK_EN_AZ_DIGER = 2;
const SEVIYE_SIRA = { hata: 0, uyari: 1, bilgi: 2 };
const ortanca = (dizi) => {
    const s = [...dizi].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const sayiYaz = (n) => n.toLocaleString("tr-TR", { maximumFractionDigits: n >= 100 ? 2 : n >= 1 ? 4 : 6 });
const yuzdeYaz = (oran) => `${oran > 0 ? "+" : oran < 0 ? "-" : ""}%${Math.abs(oran * 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;
/** Saf kural işletimi: her kaynağın bulguları (önce hata, sonra uyarı, sonra bilgi). */
export const denetle = (girdiler, taban, secenek) => {
    const dizin = { alis: new Map(), satis: new Map() };
    for (const { anlik } of girdiler) {
        if (anlik.durum !== "canli")
            continue;
        const ilk = new Set();
        for (const g of anlik.gruplar)
            for (const s of g.satirlar) {
                if (!s.ortakKod || ilk.has(s.ortakKod))
                    continue;
                ilk.add(s.ortakKod);
                for (const taraf of ["alis", "satis"]) {
                    const v = s[taraf];
                    if (v === null || !(v > 0))
                        continue;
                    const m = dizin[taraf].get(s.ortakKod) ?? new Map();
                    m.set(anlik.kod, v);
                    dizin[taraf].set(s.ortakKod, m);
                }
            }
    }
    /** Bu kaynağın bir taraftaki sapması (oran − 1) ve kıyaslanan site sayısı; kıyas yapılamıyorsa null */
    const sapma = (taraf, ortakKod, kaynak) => {
        const m = dizin[taraf].get(ortakKod);
        const deger = m?.get(kaynak);
        if (!m || deger === undefined)
            return null;
        const digerleri = [...m].filter(([k]) => k !== kaynak).map(([, v]) => v);
        if (digerleri.length < OLCEK_EN_AZ_DIGER)
            return null;
        const ort = ortanca(digerleri);
        return { fark: deger / ort - 1, deger, ortanca: ort, diger: digerleri.length };
    };
    const sonuc = new Map();
    for (const { anlik, bildirilenAralikSn, bayat = [] } of girdiler) {
        const b = [];
        const t = taban[anlik.kod];
        const satirlar = anlik.gruplar.flatMap((g) => g.satirlar);
        const hataEki = anlik.hata ? `: ${anlik.hata}` : "";
        if (anlik.durum === "kopuk")
            b.push({ tur: "baglanti", seviye: "hata", mesaj: `Bağlantı yok${hataEki}` });
        else if (anlik.durum === "bekliyor" && secenek.bekleyenHata)
            b.push({ tur: "baglanti", seviye: "hata", mesaj: `Veri gelmedi${hataEki}` });
        if (anlik.durum === "canli") {
            if (!satirlar.length)
                b.push({ tur: "bos", seviye: "hata", mesaj: "Site yanıt veriyor ama hiç fiyat satırı yok" });
            if (!t) {
                b.push({ tur: "taban", seviye: "bilgi", mesaj: "Bu site için taban yok; piyasa-taban-uret ile üretilmeli" });
            }
            else {
                const ortaklar = new Set(satirlar.map((s) => s.ortakKod).filter((x) => !!x));
                for (const ok of t.ortak) {
                    if (ortaklar.has(ok))
                        continue;
                    // Site kalemi hâlâ gönderiyor ama günlerdir güncellemiyor: eşleme sağlam, fiyat bilerek gösterilmiyor → bilgi
                    const by = bayat.find((x) => x.ortakKod === ok);
                    const etki = eksikEtkisi(ok);
                    b.push(by
                        ? { tur: "bayat", seviye: "bilgi", kalem: ok, mesaj: `Site ${by.ad} (${ok}) fiyatını güncellemiyor (son güncelleme ${trTarihSaat(by.sonGuncelleme)}); bayat fiyat gösterilmiyor` }
                        : etki
                            ? { tur: "eksik", seviye: "uyari", kalem: ok, mesaj: `Beklenen kalem gelmiyor: ${ok} (${etki})` }
                            : { tur: "eksik", seviye: "bilgi", kalem: ok, mesaj: `Beklenen kalem gelmiyor: ${ok} (yalnız bu sitenin kartında görünüyordu)` });
                }
                const bilinen = new Set(t.satir);
                const yeniler = new Set();
                for (const s of satirlar) {
                    if (bilinen.has(s.kod) || yeniler.has(s.kod))
                        continue;
                    yeniler.add(s.kod);
                    b.push(s.ortakKod
                        ? { tur: "yeni", seviye: "bilgi", kalem: s.kod, mesaj: `Yeni kalem: ${s.ad} (${s.kod}), ${s.ortakKod} olarak eşlendi` }
                        : { tur: "yeni", seviye: "uyari", kalem: s.kod, mesaj: `Eşlenmemiş yeni kalem: ${s.ad} (${s.kod}); karşılaştırmaya girmiyor` });
                }
                if (t.aralikSn != null && bildirilenAralikSn != null && t.aralikSn !== bildirilenAralikSn)
                    b.push({ tur: "aralik", seviye: "bilgi", mesaj: `Sitenin yenileme aralığı değişti: ${t.aralikSn} sn → ${bildirilenAralikSn} sn` });
            }
            const bakildi = new Set();
            for (const s of satirlar) {
                if (!s.ortakKod || bakildi.has(s.ortakKod))
                    continue;
                bakildi.add(s.ortakKod);
                const a = sapma("alis", s.ortakKod, anlik.kod);
                const st = sapma("satis", s.ortakKod, anlik.kod);
                const kayik = a && st
                    ? Math.sign(a.fark) === Math.sign(st.fark) && Math.abs(a.fark) > OLCEK_ESIGI && Math.abs(st.fark) > OLCEK_ESIGI
                    : Math.abs((a ?? st)?.fark ?? 0) > OLCEK_TEK_TARAF_ESIGI;
                if (!kayik)
                    continue;
                const yaz = (ad, x) => `${ad} ${sayiYaz(x.deger)}, diğer ${x.diger} sitenin ortancası ${sayiYaz(x.ortanca)} (${yuzdeYaz(x.fark)})`;
                b.push({
                    tur: "olcek",
                    seviye: "uyari",
                    kalem: s.ortakKod,
                    mesaj: `Ölçek kayması: ${s.ad} (${s.ortakKod}) ${[a && yaz("alış", a), st && yaz("satış", st)].filter(Boolean).join("; ")}`,
                });
            }
        }
        sonuc.set(anlik.kod, b.sort((x, y) => SEVIYE_SIRA[x.seviye] - SEVIYE_SIRA[y.seviye]));
    }
    return sonuc;
};
const anahtar = (b) => `${b.tur}|${b.kalem ?? ""}`;
const durumlar = new Map();
let sonDenetim = null;
let sonNeden = null;
export const PiyasaDenetim = {
    /**
     * Verilen kaynakları denetler; yalnız onların sonucu yenilenir (ekran denetimi doviz.com'un son günlük sonucunu silmez).
     * `bekleyenHata`: hiç veri gelmemiş kaynak hata sayılsın mı (açılışın ilk saniyelerinde sayılmaz).
     */
    degerlendir(kaynaklar, neden, secenek = { bekleyenHata: true }, taban = DENETIM_TABANI) {
        const simdi = new Date().toISOString();
        const girdiler = kaynaklar.map((k) => ({
            anlik: k.anlik(),
            bildirilenAralikSn: k.bildirilenAralikSn ?? null,
            bayat: k.bayatKalemler?.() ?? [],
        }));
        const sonuc = denetle(girdiler, taban, secenek);
        for (const { anlik, bildirilenAralikSn } of girdiler) {
            const eski = new Map((durumlar.get(anlik.kod)?.bulgular ?? []).map((x) => [anahtar(x), x]));
            const bulgular = (sonuc.get(anlik.kod) ?? []).map((h) => {
                const e = eski.get(anahtar(h));
                if (!e && h.seviye !== "bilgi")
                    logger.warn(`[piyasa-denetim] ${anlik.kod}: ${h.mesaj}`);
                return { ...h, ilkGorulme: e?.ilkGorulme ?? simdi, sonGorulme: simdi };
            });
            const simdikiler = new Set(bulgular.map(anahtar));
            for (const [a, e] of eski)
                if (e.seviye !== "bilgi" && !simdikiler.has(a))
                    logger.info(`[piyasa-denetim] ${anlik.kod}: düzeldi (${e.mesaj})`);
            const satirlar = anlik.gruplar.flatMap((g) => g.satirlar);
            durumlar.set(anlik.kod, {
                kod: anlik.kod,
                ad: anlik.ad,
                site: anlik.site,
                panoda: panodaMi(anlik.kod),
                durum: anlik.durum,
                hata: anlik.hata,
                sonVeri: anlik.sonGuncelleme,
                satir: satirlar.length,
                ortak: new Set(satirlar.map((s) => s.ortakKod).filter(Boolean)).size,
                bildirilenAralikSn: bildirilenAralikSn ?? null,
                bulgular,
                denetlendi: simdi,
                neden,
            });
        }
        sonDenetim = simdi;
        sonNeden = neden;
        return PiyasaDenetim.durum();
    },
    durum() {
        const sira = KAYNAKLAR.map((k) => k.kod);
        return {
            sonDenetim,
            neden: sonNeden,
            tabanUretim: TABAN_URETIM,
            olcekEsigiYuzde: OLCEK_ESIGI * 100,
            kaynaklar: [...durumlar.values()].sort((a, b) => sira.indexOf(a.kod) - sira.indexOf(b.kod)),
        };
    },
    /** Yalnız testler için */
    sifirla() {
        durumlar.clear();
        sonDenetim = null;
        sonNeden = null;
    },
};
