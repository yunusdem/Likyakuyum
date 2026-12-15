import { KAYNAKLAR, PANO_KAYNAKLARI, panodaMi } from "../piyasa/kaynaklar/index.js";
import { PiyasaDenetim } from "../piyasa/denetim.js";
import { logger } from "../utils/logger.js";
/**
 * Piyasa panosu: panodaki sitelerin fiyatlarını süreç içinde tek noktadan tutar.
 * - Firma bağımsız, veritabanı yok; kaç kullanıcı bakarsa baksın sitelere giden istek sayısı değişmez.
 * - Talep olunca çalışır: son istekten BOSTA_KAPAT_MS sonra bağlantılar kapanır, ilk istekte yeniden açılır.
 * - Değişim yönü (yukarı/aşağı) burada, bir önceki değere göre bulunur ve bir sonraki değişime kadar korunur.
 */
const BOSTA_KAPAT_MS = 90_000;
const ILK_BEKLEME_MS = 3_000;
/** Pano açıkken kaynak denetimi (piyasa/denetim.ts) bu aralıkla; açılıştan sonra da bu kadar beklenir (kaynaklar dolsun) */
const EKRAN_DENETIM_MS = 60_000;
/** Tam denetimde (günlük / panelden elle) sitelerin ilk verisi için en çok bekleme ve sonrasında dolma payı */
const TAM_DENETIM_BEKLEME_MS = 25_000;
const TAM_DENETIM_DOLMA_MS = 8_000;
let calisiyor = false;
let sonIstek = 0;
let baslamaAni = 0;
let sonEkranDenetimi = 0;
let tamDenetimSozu = null;
let denetim = null;
const onceki = new Map();
const baslat = () => {
    if (calisiyor)
        return;
    calisiyor = true;
    baslamaAni = Date.now();
    logger.info("[piyasa] Kaynaklar başlatılıyor");
    for (const k of PANO_KAYNAKLARI)
        k.baslat();
    denetim = setInterval(() => {
        if (Date.now() - sonIstek > BOSTA_KAPAT_MS)
            durdur();
    }, 15_000);
    denetim.unref();
};
const durdur = () => {
    if (!calisiyor)
        return;
    calisiyor = false;
    logger.info("[piyasa] Kimse bakmıyor, kaynaklar durduruldu");
    // Anlık Fiyat Listesi'nin tek başına kullandığı kaynak açık kalır (tekil denetim kapatır)
    for (const k of PANO_KAYNAKLARI)
        if (!tekilKullanimda(k.kod))
            k.durdur();
    if (denetim)
        clearInterval(denetim);
    denetim = null;
    // Yön okları yeni oturumda dakikalar/saatler önceki fiyata göre çizilmesin
    onceki.clear();
};
const yonEkle = (anlik) => ({
    ...anlik,
    gruplar: anlik.gruplar.map((g, gi) => ({
        ...g,
        satirlar: g.satirlar.map((s) => {
            const deger = s.satis ?? s.alis;
            if (deger === null)
                return s;
            const anahtar = `${anlik.kod}|${gi}|${s.kod}`;
            const o = onceki.get(anahtar);
            const yon = !o ? null : deger > o.deger ? "yukari" : deger < o.deger ? "asagi" : o.yon;
            onceki.set(anahtar, { deger, yon });
            return { ...s, yon };
        }),
    })),
});
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
/** Pano açıkken dakikada bir panodaki sitelerin denetimi; açılışın ilk dakikası atlanır (bağlantılar kuruluyor) */
const ekranDenetimi = () => {
    const simdi = Date.now();
    if (!calisiyor || simdi - baslamaAni < EKRAN_DENETIM_MS || simdi - sonEkranDenetimi < EKRAN_DENETIM_MS)
        return;
    sonEkranDenetimi = simdi;
    try {
        PiyasaDenetim.degerlendir(PANO_KAYNAKLARI, "ekran");
    }
    catch (e) {
        logger.warn(`[piyasa-denetim] ekran denetimi yapılamadı: ${e?.message ?? e}`);
    }
};
/** Anlık Fiyat Listesi'nin tek tek açtığı kaynaklar: kod → son istek */
const tekilIstek = new Map();
let tekilDenetim = null;
const tekilKullanimda = (kod) => Date.now() - (tekilIstek.get(kod) ?? 0) <= BOSTA_KAPAT_MS;
const tekilDenetimBaslat = () => {
    if (tekilDenetim)
        return;
    tekilDenetim = setInterval(() => {
        for (const [kod] of tekilIstek) {
            if (tekilKullanimda(kod))
                continue;
            tekilIstek.delete(kod);
            // Pano açıksa panodaki kaynak panoya aittir, onun denetimi kapatır; panoda olmayanı burası kapatır
            if (!calisiyor || !panodaMi(kod))
                KAYNAKLAR.find((k) => k.kod === kod)?.durdur();
        }
        if (tekilIstek.size === 0 && tekilDenetim) {
            clearInterval(tekilDenetim);
            tekilDenetim = null;
        }
    }, 15_000);
    tekilDenetim.unref();
};
export const PiyasaService = {
    async anlik() {
        sonIstek = Date.now();
        if (!calisiyor) {
            baslat();
            // İlk açılışta boş ekran yerine verinin gelmesini kısa süre bekle
            const bitis = Date.now() + ILK_BEKLEME_MS;
            while (Date.now() < bitis && PANO_KAYNAKLARI.some((k) => k.anlik().durum === "bekliyor"))
                await bekle(150);
        }
        ekranDenetimi();
        return {
            sunucuSaati: new Date().toISOString(),
            kaynaklar: PANO_KAYNAKLARI.map((k) => yonEkle(k.anlik())),
        };
    },
    /**
     * Tüm sitelerin kaynak denetimi (günlük zamanlayıcı ve panelden "Şimdi denetle"). Pano kapalıysa açılır, panoda olmayan
     * siteler (doviz.com) tek tek açılır; kimse bakmazsa her ikisi de her zamanki gibi 90 sn sonra kendiliğinden kapanır.
     * Aynı anda ikinci çağrı ilkinin sonucunu bekler.
     */
    tamDenetim(neden) {
        tamDenetimSozu ??= (async () => {
            await PiyasaService.anlik();
            for (const k of KAYNAKLAR)
                if (!panodaMi(k.kod))
                    await PiyasaService.tekKaynak(k.kod);
            const bitis = Date.now() + TAM_DENETIM_BEKLEME_MS;
            while (Date.now() < bitis && KAYNAKLAR.some((k) => k.anlik().durum === "bekliyor"))
                await bekle(500);
            await bekle(TAM_DENETIM_DOLMA_MS);
            return PiyasaDenetim.degerlendir(KAYNAKLAR, neden);
        })().finally(() => {
            tamDenetimSozu = null;
        });
        return tamDenetimSozu;
    },
    /**
     * Anlık Fiyat Listesi için tek kaynağın ham görüntüsü (yön hesabına dokunmaz, panonun okları kaymaz).
     * Pano kapalıysa yalnız o site açılır (diğer sitelere yük binmez); boşta kalınca kapanır.
     */
    async tekKaynak(kod) {
        const k = KAYNAKLAR.find((x) => x.kod === kod);
        if (!k)
            throw new Error(`Bilinmeyen piyasa kaynağı: ${kod}`);
        tekilIstek.set(kod, Date.now());
        k.baslat();
        tekilDenetimBaslat();
        const bitis = Date.now() + ILK_BEKLEME_MS;
        while (Date.now() < bitis && k.anlik().durum === "bekliyor")
            await bekle(150);
        return k.anlik();
    },
};
