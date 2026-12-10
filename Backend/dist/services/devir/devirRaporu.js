const TOLERANS = 0.00005;
const yuvarla = (x) => Math.round(x * 1e6) / 1e6;
function kiyasla(kod, ad, kapanis, acilis) {
    const k = new Map(), a = new Map();
    for (const s of kapanis) {
        const v = k.get(s.anahtar);
        k.set(s.anahtar, v ? { ...v, deger: v.deger + s.deger } : { ...s });
    }
    for (const s of acilis) {
        const v = a.get(s.anahtar);
        a.set(s.anahtar, v ? { ...v, deger: v.deger + s.deger } : { ...s });
    }
    const farklar = [];
    const toplam = new Map();
    const anahtarlar = new Set([...k.keys(), ...a.keys()]);
    for (const an of anahtarlar) {
        const x = k.get(an), y = a.get(an);
        const kv = x?.deger || 0, av = y?.deger || 0;
        const para = x?.para || y?.para || "";
        const t = toplam.get(para) || { kapanis: 0, acilis: 0 };
        t.kapanis += kv;
        t.acilis += av;
        toplam.set(para, t);
        if (Math.abs(kv - av) > TOLERANS)
            farklar.push({ anahtar: an, ad: x?.ad || y?.ad || an, para, kapanis: yuvarla(kv), acilis: yuvarla(av), fark: yuvarla(av - kv) });
    }
    return {
        kod,
        ad,
        satirSayisi: anahtarlar.size,
        farkliSatir: farklar.length,
        toplamlar: [...toplam.entries()].map(([para, t]) => ({ para, kapanis: yuvarla(t.kapanis), acilis: yuvarla(t.acilis) })),
        farklar: farklar.slice(0, 200),
    };
}
const vezne = (b) => b.vezne.map((x) => ({ anahtar: `${x.vezneId}:${x.paraId}`, ad: `${x.vezneKod} ${x.vezneAd}`.trim(), para: x.paraKod, deger: x.miktar }));
const cari = (b) => b.cari.map((x) => ({ anahtar: `${x.cariKartId}:${x.paraId}`, ad: `${x.kod} ${x.ad}`.trim(), para: x.paraKod, deger: x.bakiye }));
const emanet = (b) => b.emanet.map((x) => ({ anahtar: `${x.cariKartId}:${x.paraId}`, ad: `${x.kod} ${x.ad}`.trim(), para: x.paraKod, deger: x.miktar }));
const hesap = (b) => b.hesap.map((x) => ({ anahtar: `${x.hesapId}:${x.paraId}`, ad: `${x.kod} ${x.ad}`.trim(), para: x.paraKod, deger: x.bakiye }));
const banka = (b) => b.banka.map((x) => ({ anahtar: String(x.bankaId), ad: `${x.hesapAdi} ${x.hesapNo}`.trim(), para: "TL", deger: x.bakiye }));
const pos = (b) => b.pos.map((x) => ({ anahtar: String(x.posCihaziId), ad: `${x.kod} ${x.ad}`.trim(), para: "TL", deger: x.bakiye }));
const stok = (b) => b.stok.filter((x) => Math.abs(x.miktar) > 0.0000005).map((x) => ({ anahtar: String(x.stokKartId), ad: `${x.kod} ${x.ad}`.trim(), para: "Miktar", deger: x.miktar }));
const urun = (b) => b.urun.map((x) => ({ anahtar: `${x.tur}:${x.id}`, ad: `${x.barkod || x.ad}`, para: x.tur === "ALTIN" ? "Altın ürün" : "Özel ürün", deger: x.miktar }));
const KATEGORILER = [
    ["VEZNE", "Vezne bakiyeleri", vezne],
    ["CARI", "Cari bakiyeler", cari],
    ["EMANET", "Emanetler", emanet],
    ["HESAP", "Kasa hesapları", hesap],
    ["BANKA", "Banka hesapları", banka],
    ["POS", "POS cihazları", pos],
    ["STOK", "Ticari stok", stok],
    ["URUN", "Barkodlu ürünler", urun],
];
/** `kapanis`: eski yıl kesim bakiyeleri (tümü); `beklenen`: seçilenler; `acilis`: yeni yılın aynı kuralla okunan açılışı */
export function devirRaporu(d) {
    const kategoriler = KATEGORILER.map(([kod, ad, f]) => kiyasla(kod, ad, f(d.beklenen), f(d.acilis)));
    const devretmeyen = {};
    for (const [kod, , f] of KATEGORILER) {
        const n = f(d.kapanis).length - f(d.beklenen).length;
        if (n > 0)
            devretmeyen[kod] = n;
    }
    return {
        firmaKodu: d.firmaKodu,
        eskiDb: d.eskiDb,
        yeniDb: d.yeniDb,
        kesim: d.kesim,
        olusturma: new Date().toISOString(),
        farkVar: kategoriler.some((k) => k.farkliSatir > 0),
        kategoriler,
        devretmeyen,
        notlar: d.notlar || [],
    };
}
/** Hata metni için kısa fark özeti */
export function farkOzeti(r) {
    return r.kategoriler
        .filter((k) => k.farkliSatir > 0)
        .map((k) => `${k.ad}: ${k.farkliSatir} satır (ör. ${k.farklar[0]?.ad} ${k.farklar[0]?.para} ${k.farklar[0]?.kapanis} → ${k.farklar[0]?.acilis})`)
        .join("; ");
}
