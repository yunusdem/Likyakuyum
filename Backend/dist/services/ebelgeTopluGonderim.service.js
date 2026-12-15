import { ApiError } from "../utils/ApiError.js";
import { logger } from "../utils/logger.js";
import { EbelgeSqlRepository } from "../models/ebelgeSql.repository.js";
import { EbelgeKaynakRepository, kaynakAnahtar } from "../models/ebelgeKaynak.repository.js";
import { EbelgeKaynakService } from "./ebelgeKaynak.service.js";
import { kaynakSiraDenetle } from "./ebelgeKaynakSira.js";
import { belgeBaglaminda, topluBaglamda } from "./ebelgeTopluBaglam.js";
/**
 * Kaynak'tan toplu e-Belge gönderimi (docs/EBELGE_SIRA_VE_HIZ.md S3).
 *
 * Ön yüzün belge belge yaptığı "hazırla → gönder" döngüsü sunucuda, tek istekte:
 *  1. Hazırlama (doğrulama) en çok HAZIRLA_ESZAMANLI belge birlikte. Son belge no / GİB mükellef / kontör okumaları toplu
 *     bağlamda bir kez sorulur (ebelgeTopluBaglam.ts); hazırlamada doğrulanan XML gönderimde aynen kullanılır.
 *  2. Gönderim seri (+ yıl) gruplarında, grup içinde numara sırasıyla: numara denetimi ve giden kaydı (numara kilidi) birbiri ardına,
 *     ICE'ye çıkış kuyrukta seri başına SERI_ICI_ESZAMANLI paralel (ebelgeKuyruk.service.ts topluSirayaAl). Kuyruk kuralları
 *     aynı: belirsiz sonuçta ETTN sorgusu, kör yeniden gönderim yok, açık ret → deneme yok.
 *  3. Sonuç belge başına döner; gönderim sonucu bekleme süresinde kesinleşmeyen belge "KUYRUKTA" (ekranda "Gönderildi", Q1).
 *
 * Güvenlik kuralları tek belgelik uçlarla aynı yoldan geçer (EbelgeKaynakService.hazirla / gonder, iptal ve gayri resmi fiş engeli,
 * hazırlık hatasının kaynak kaydına yazılması — EbelgeController.kaynakHazirla / kaynakGonder ile aynı sıra).
 *
 * Sıra koruması (`siraKorunsun`, varsayılan açık): seride bir belge gönderilemezse (hazırlama hatası, KDV onayı bekliyor, gönderim
 * öncesi ret) aynı serinin sonraki numaraları gönderilmez — büyük numara gidince küçüğü bizim sıra denetimimizden (seriSonSira)
 * bir daha geçemez, seride kalıcı boşluk kalır. Entegratör art arda ARDISIK_AG_SINIRI belgede sonuç vermezse (zaman aşımı /
 * belirsiz) kalan belgeler hiç başlatılmaz (numara harcanmaz).
 */
export const TOPLU_EN_FAZLA = 500;
const HAZIRLA_ESZAMANLI = 6;
/** Aynı anda gönderilen seri grubu (her grupta kuyruk SERI_ICI_ESZAMANLI paralel; toplam ICE gönderimi ≤ 2 × 4 = 8) */
const GRUP_ESZAMANLI = 2;
/** Seride giden kaydına yazılıp ICE'ye çıkmayı bekleyen belge sınırı (numara kilidi gönderimin çok önüne geçmesin) */
const ONDE_BEKLEYEN = 6;
const ARDISIK_AG_SINIRI = 3;
/** Son belgeyi kuyruğa aldıktan sonra sonuçların kesinleşmesi için en çok bekleme */
const SONUC_BEKLEME_MS = 120_000;
const bekle = (ms) => new Promise((r) => setTimeout(r, ms).unref?.());
const hataMetni = (e) => String(e?.message || e || "İşlem tamamlanamadı.");
/** Sınırlı eşzamanlılıkla sırayı koruyarak eşler */
const sinirliEsle = async (dizi, sinir, is) => {
    const sonuc = new Array(dizi.length);
    let sira = 0;
    await Promise.all(Array.from({ length: Math.min(sinir, dizi.length) }, async () => {
        while (sira < dizi.length) {
            const i = sira++;
            sonuc[i] = await is(dizi[i], i);
        }
    }));
    return sonuc;
};
/** Gönderim sırası grubu: seri + yıl (EAR2026…) — numarası olmayan belge kendi grubunda */
const siraGrubu = (belgeNo, anahtar) => {
    const no = String(belgeNo || "").trim().toUpperCase();
    return /^[A-Z0-9]{3}\d{4}/.test(no) ? no.slice(0, 7) : `-${anahtar}`;
};
export class EbelgeTopluGonderimService {
    /** Tek belgelik hazırla ucunun (EbelgeController.kaynakHazirla) aynısı: engeller, hazırlama, hazırlık hatasının kaydı */
    static async hazirla(k, kullanici, ctx) {
        await EbelgeKaynakRepository.iptalFisEngeli(k, ctx);
        await EbelgeKaynakRepository.gayriResmiEngeli(k, ctx);
        let hazir;
        try {
            hazir = await EbelgeKaynakService.hazirla(k, kullanici, ctx);
        }
        catch (e) {
            if (e instanceof ApiError && (e.statusCode === 400 || e.statusCode === 422))
                await EbelgeKaynakRepository.hazirlikHatasi(k, e.message, ctx);
            throw e;
        }
        await EbelgeKaynakRepository.hazirlikHatasiTemizle(k, ctx);
        return hazir;
    }
    /** Tek belgelik gönder ucunun (EbelgeController.kaynakGonder) aynısı — o uca eklenen denetim buraya da eklenmeli */
    static async gonder(k, hazir, kdvSifir, kullanici, ctx) {
        await EbelgeKaynakRepository.iptalFisEngeli(k, ctx);
        await EbelgeKaynakRepository.gayriResmiEngeli(k, ctx);
        // Numara / tarih sırası çakışması ve "önce küçük numara" (S1): seride küçükler bu döngüde önce gittiği için engel kalkar
        await kaynakSiraDenetle(k, ctx);
        return EbelgeKaynakService.gonder(k, hazir.parmakizi, hazir.senaryo, kullanici, ctx, kdvSifir);
    }
    static async gonderTopluca(belgeler, kullanici, ctx, secenek = {}) {
        const bas = Date.now();
        if (belgeler.length > TOPLU_EN_FAZLA)
            throw ApiError.badRequest(`Bir seferde en çok ${TOPLU_EN_FAZLA} belge gönderilebilir.`);
        const siraKorunsun = secenek.siraKorunsun !== false;
        // Aynı fiş iki kez seçildiyse bir kez işlenir
        const gorulen = new Set();
        const tekil = belgeler.filter((b) => {
            const a = kaynakAnahtar(b);
            if (gorulen.has(a))
                return false;
            gorulen.add(a);
            return true;
        });
        return topluBaglamda(async () => {
            // 1) Hazırlama — birlikte (salt okur; numara ayrılmaz, ICE'de belge oluşmaz)
            const hazirlanan = await sinirliEsle(tekil, HAZIRLA_ESZAMANLI, async (girdi) => {
                const anahtar = kaynakAnahtar(girdi);
                const belge = { anahtar, sira: "", hazir: Promise.resolve() };
                try {
                    return { girdi, anahtar, hazir: await belgeBaglaminda(belge, () => this.hazirla(girdi, kullanici, ctx)) };
                }
                catch (hata) {
                    return { girdi, anahtar, hata };
                }
            });
            // 2) Seri grupları, grup içinde numara sırası (numarası gönderimde verilecek fiş — hazırlamadaki önerisi — sona yakın kalır)
            const gruplar = new Map();
            // Hazırlaması geçmeyen belgenin numarası listedeki numarasıdır: serisinde yerinde durur, sıra koruması sonrakileri bekletir
            const sirasi = (h) => h.hazir?.belgeNo || (h.hata ? h.girdi.listeNo : null) || null;
            for (const h of hazirlanan) {
                const g = siraGrubu(sirasi(h), h.anahtar);
                if (!gruplar.has(g))
                    gruplar.set(g, []);
                gruplar.get(g).push(h);
            }
            for (const liste of gruplar.values()) {
                liste.sort((a, b) => String(sirasi(a) || "~").localeCompare(String(sirasi(b) || "~")));
            }
            const sonuclar = new Map();
            const yaz = (h, s) => sonuclar.set(h.anahtar, { evrakTuru: h.girdi.evrakTuru, belgeId: h.girdi.belgeId, belgeTuru: h.girdi.belgeTuru, ...s });
            const gonderimler = [];
            let ardisikAg = 0;
            let durduruldu = false;
            const grupGonder = async (liste) => {
                let bekletenNo = null;
                const bekleyenler = new Set();
                for (const h of liste) {
                    const no = sirasi(h) ? String(sirasi(h)) : null;
                    if (h.hata) {
                        yaz(h, { belgeNo: no, uuid: null, durum: "HATA", mesaj: hataMetni(h.hata), asama: "HAZIRLA" });
                        if (siraKorunsun && !bekletenNo)
                            bekletenNo = no || "numarasız belge";
                        continue;
                    }
                    if (bekletenNo) {
                        yaz(h, { belgeNo: no, uuid: null, durum: "BEKLETILDI", asama: "HAZIRLA", uyari: h.hazir?.uyari,
                            mesaj: `Seride önceki belge (${bekletenNo}) gönderilemediği için sıra korunarak gönderilmedi; önce onu düzeltip yeniden gönderin.` });
                        continue;
                    }
                    if (h.hazir?.uyari && h.girdi.kdvSifir !== true) {
                        yaz(h, { belgeNo: no, uuid: null, durum: "ONAY_GEREKLI", mesaj: String(h.hazir.uyari), uyari: String(h.hazir.uyari), asama: "HAZIRLA" });
                        if (siraKorunsun)
                            bekletenNo = no || "onay bekleyen belge";
                        continue;
                    }
                    if (durduruldu || ardisikAg >= ARDISIK_AG_SINIRI) {
                        durduruldu = true;
                        yaz(h, { belgeNo: no, uuid: null, durum: "DURDURULDU", asama: "GONDER",
                            mesaj: "Entegratör art arda yanıt vermedi; bu belge gönderilmedi, numarası harcanmadı. Biraz sonra yeniden gönderin." });
                        continue;
                    }
                    // Numara kilidi ICE gönderiminin çok önüne geçmesin
                    while (bekleyenler.size >= ONDE_BEKLEYEN)
                        await Promise.race(bekleyenler);
                    let coz;
                    const belge = { anahtar: h.anahtar, sira: siraGrubu(no, h.anahtar), hazir: new Promise((r) => (coz = r)) };
                    try {
                        const sonuc = await belgeBaglaminda(belge, () => this.gonder(h.girdi, h.hazir, h.girdi.kdvSifir === true, kullanici, ctx));
                        // İptal fişi (ardından iptal / iptal kuyruğu) kendi durumunu döner; kuyruğa giren gönderimin sonucu aşağıda okunur
                        const d = String(sonuc?.durum || "");
                        const durum = d === "IPTAL" || d === "IPTAL_EDILIYOR" ? d : belge.gonderim ? "KUYRUKTA" : "GONDERILDI";
                        yaz(h, { belgeNo: String(sonuc?.belgeNo || no || "") || null, uuid: belge.uuid ?? sonuc?.uuid ?? null, durum,
                            mesaj: String(sonuc?.mesaj || "Gönderildi."), asama: "GONDER", uyari: h.hazir?.uyari });
                    }
                    catch (e) {
                        yaz(h, { belgeNo: no, uuid: belge.uuid ?? null, durum: "HATA", mesaj: hataMetni(e), asama: "GONDER" });
                        // Kuyruğa girmeden durduysa seride boşluk kalabilir: sonrakiler bekletilir. Kuyruğa girdiyse numara zaten kilitli.
                        if (siraKorunsun && !belge.gonderim)
                            bekletenNo = no || "numarasız belge";
                    }
                    finally {
                        coz();
                    }
                    if (belge.gonderim) {
                        const izle = belge.gonderim.then(async () => {
                            const g = belge.uuid ? await EbelgeSqlRepository.getGiden(belge.uuid, ctx).catch(() => null) : null;
                            const durum = String(g?.gonderimDurumu || "");
                            // Entegratörden sonuç alınamadı (zaman aşımı / belirsiz / ulaşılamadı → yeniden sırada): ardışık sayılır
                            ardisikAg = ["BELIRSIZ", "KUYRUKTA", "GONDERILIYOR"].includes(durum) ? ardisikAg + 1 : 0;
                        });
                        bekleyenler.add(izle);
                        void izle.finally(() => bekleyenler.delete(izle));
                        gonderimler.push({ h, belge, belgeNo: sonuclar.get(h.anahtar)?.belgeNo ?? no });
                    }
                }
            };
            await sinirliEsle([...gruplar.values()], GRUP_ESZAMANLI, grupGonder);
            // 3) Sonuçların kesinleşmesi (en çok SONUC_BEKLEME_MS); kesinleşmeyen arka planda sürer
            const hepsi = Promise.all(gonderimler.map((x) => x.belge.gonderim));
            await Promise.race([hepsi, bekle(SONUC_BEKLEME_MS)]);
            await sinirliEsle(gonderimler, 8, async ({ h, belge }) => {
                const onceki = sonuclar.get(h.anahtar);
                if (!belge.uuid)
                    return;
                const g = await EbelgeSqlRepository.getGiden(belge.uuid, ctx).catch(() => null);
                const durum = String(g?.gonderimDurumu || "");
                const mesaj = String(g?.ICE_RESPONSE_MESAJ || "").trim();
                if (durum === "GONDERILDI")
                    sonuclar.set(h.anahtar, { ...onceki, durum: "GONDERILDI", mesaj: mesaj || "Gönderildi.", asama: "ICE" });
                else if (durum === "HATA")
                    sonuclar.set(h.anahtar, { ...onceki, durum: "HATA", mesaj: mesaj || "Gönderilemedi.", asama: "ICE" });
                else if (durum === "IPTAL" || durum === "IPTAL_EDILIYOR")
                    sonuclar.set(h.anahtar, { ...onceki, durum, mesaj: mesaj || onceki.mesaj, asama: "ICE" });
                // KUYRUKTA / GONDERILIYOR / BELIRSIZ: ekranda "Gönderildi" (Q1), sonuç kuyrukta kesinleşir
            });
            const liste = hazirlanan.map((h) => sonuclar.get(h.anahtar)).filter(Boolean);
            const ozet = {};
            for (const s of liste)
                ozet[s.durum] = (ozet[s.durum] ?? 0) + 1;
            const sureMs = Date.now() - bas;
            logger.info(`e-Belge toplu gönderim: ${liste.length} belge, ${Math.round(sureMs / 1000)} sn — ${JSON.stringify(ozet)}`);
            return { toplam: liste.length, sureMs, ozet, sonuclar: liste };
        });
    }
}
