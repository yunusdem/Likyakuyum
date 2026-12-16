import { createHash, randomUUID } from "node:crypto";
import { EbelgeKaynakRepository, dovizMi, kaynakAnahtar, kaynakKimlikCoz, perakendeMi, sarrafMi } from "../models/ebelgeKaynak.repository.js";
import { NIHAI_TUKETICI, PERAKENDE_KDV_SIFIR_UYARISI, perakendeFaturaGirdisi, perakendeKdvVar, perakendeKuyumGiderGirdisi } from "./ebelgePerakende.js";
import { kuyumNotlari } from "./kuyumFatura.js";
import { KDV_SIFIR_UYARISI, sarrafAliciVkn, sarrafFaturaGirdisi, sarrafFaturaOnizlemeSatirlari, sarrafGiderGirdisi, SARRAF_IRSALIYE, sarrafIrsaliyeBilgisi, sarrafKaynakTuru, sarrafKdvVar, sarrafPerakendeBicimi, sarrafSatirKdvleri, sarrafToplam } from "./ebelgeSarraf.js";
import { edovizIptalTarihi, getEDovizCikti, getEDovizStatus, previewEDoviz } from "./ice/ice.edoviz.js";
import { trTarihSaat } from "./ice/ubl/edovizBuilder.js";
import { DovizFisIptalService } from "./dovizFisIptal.service.js";
import { logger } from "../utils/logger.js";
import { EbelgeKuyrukService } from "./ebelgeKuyruk.service.js";
import { EbelgeSqlRepository } from "../models/ebelgeSql.repository.js";
import { EbelgeService } from "./ebelge.service.js";
import { hesapla } from "./ice/ubl/invoiceBuilder.js";
import { ApiError } from "../utils/ApiError.js";
import { FATURA_NO_BICIMI } from "../utils/faturaNo.utils.js";
import { kaynakFisPdf, eDovizBelgePdf } from './ebelgeKaynakPdf.js';
import { gibKiymetliMadenKodu, isKiymetliMadenIslem, isKiymetliMadenXmlKodu } from "./belge/kiymetliMaden.js";
import { belgeTlKuru, edovizMusteriKimligi, usdKarsilikKuru } from "./belge/edovizMusteri.js";
const temiz = (v) => String(v ?? "").trim();
export const kaynakParmakizi = (kaynak) => createHash("sha256").update(JSON.stringify(kaynak)).digest("hex");
/**
 * Perakende satış faturası: satır yapısı değişmez (EF17); Ticari satış dışında Kütükçü görünümü + yazıyla tutar (EF27).
 * Perakende fişi yalnız Kuyum (ve ERP) paketinde; Ticari satış fişi (FIS_KAYNAGI 1) aynı tablodan gelir, ona uygulanmaz.
 */
export function perakendeSatisGirdisi(kaynak) {
    const girdi = perakendeFaturaGirdisi(kaynak);
    if (Number(kaynak.baslik.FIS_KAYNAGI) === 1)
        return girdi;
    return { ...girdi, notlar: [...(girdi.notlar || []), ...kuyumNotlari(hesapla(girdi.satirlar).odenecekTutar)], gorunum: "KUYUM" };
}
/** Uses the ERP's invoice-line view; never derives gold tax bases from raw gram/currency rows. */
export function kaynakFaturaGirdisi(kaynak) {
    const b = kaynak.baslik;
    if (![0, 1].includes(Number(b.BELGE_TURU)))
        throw ApiError.badRequest("Bu kaynak fatura değil. e-Gider veya e-İrsaliye oluşturma ekranını kullanın.");
    if (Number(b.E_BELGE_DURUMU || 0) !== 0 || temiz(b.ETTN)) {
        throw ApiError.conflict("Eski sistemde işlem/ETTN kaydı var. ICE sonucunu doğrulamadan yeniden gönderilemez.");
    }
    if (temiz(b.E_BELGE_HATA_ACIKLAMASI))
        throw ApiError.conflict("Eski sistem hata kaydı var; gönderim sonucu kontrol edilmelidir.");
    const belgeNo = temiz(b.BELGE_NO).toUpperCase();
    if (!/^[A-Z]{3}\d{13}$/.test(belgeNo))
        throw ApiError.badRequest("Kaynak fatura numarası 3 harf ve 13 rakam olmalıdır; kaynak kayıt düzeltilmelidir.");
    const para = temiz(b.PARA_KODU);
    if (!["TL", "TRY"].includes(para))
        throw ApiError.badRequest("Kaynak dövizli fatura için kur eşlemesi doğrulanmadan otomatik gönderim yapılamaz.");
    if (!kaynak.satirlar.length)
        throw ApiError.badRequest("Kaynak faturanın satırları bulunamadı.");
    const satirlar = kaynak.satirlar.map((s, i) => {
        const miktar = Number(s.MIKTAR), matrah = Number(s.TUTAR), kdvOrani = Number(s.KDV_ORANI);
        if (![s.MIKTAR, s.TUTAR, s.KDV_ORANI, s.KDV].every(v => v !== null && v !== undefined && Number.isFinite(Number(v))) || miktar <= 0 || matrah < 0) {
            throw ApiError.badRequest(`${i + 1}. kaynak satırında miktar/tutar/vergi eksik veya geçersiz.`);
        }
        const birimKodu = temiz(s.BIRIM_ADI);
        if (!/^[A-Z0-9]{2,5}$/.test(birimKodu))
            throw ApiError.badRequest(`${i + 1}. satırın birim kodu doğrulanamadı.`);
        const birimFiyat = Math.round(matrah / miktar * 100) / 100;
        if (Math.abs(Math.round(miktar * birimFiyat * 100) / 100 - matrah) > 0.011 ||
            Math.abs(Math.round(matrah * kdvOrani) / 100 - Number(s.KDV)) > 0.011) {
            throw ApiError.badRequest(`${i + 1}. kaynak satırındaki tutar/KDV yeniden hesaplamayla uyuşmuyor; gönderim durduruldu.`);
        }
        return { ad: temiz(s.PARA_ADI), miktar, birimKodu, birimFiyat, kdvOrani,
            ...(kdvOrani === 0 ? { istisnaKodu: temiz(b.E_FATURA_KDV_MUAFIYET_KODU), istisnaGerekcesi: temiz(b.E_FATURA_KDV_MUAFIYET_ADI) } : {}) };
    });
    const ozet = hesapla(satirlar);
    if (b.MIKTAR == null || !Number.isFinite(Number(b.MIKTAR)) || Math.abs(ozet.odenecekTutar - Number(b.MIKTAR)) > 0.011) {
        throw ApiError.badRequest("Kaynak fatura toplamı ile satır toplamları uyuşmuyor; gönderim durduruldu.");
    }
    const adlar = temiz(b.UNVAN).split(/\s+/);
    const soyad = adlar.length > 1 ? adlar.pop() : "";
    return { belgeNo, tarih: new Date(b.TARIH).toISOString().slice(0, 10), paraBirimi: "TRY", senaryo: "TICARIFATURA",
        faturaTipi: satirlar.some(s => s.kdvOrani === 0) ? "ISTISNA" : "SATIS",
        alici: { vknTckn: temiz(b.VERGI_KIMLIK_NO), unvan: temiz(b.UNVAN), ad: adlar.join(" "), soyad,
            il: temiz(b.IL_ADI), ilce: temiz(b.ILCE_ADI), adres: temiz(b.ADRES), vergiDairesi: temiz(b.VERGI_DAIRESI_ADI) }, satirlar };
}
export class EbelgeKaynakService {
    static async detay(k, ctx) {
        if (perakendeMi(k)) {
            const { baslik: b, satirlar } = await EbelgeKaynakRepository.perakendeDetay(k, ctx);
            return { belgeNo: temiz(b.FATURA_NO), tarih: new Date(b.TARIH).toISOString(), unvan: temiz(b.ALICI_UNVAN),
                tur: Number(b.FIS_KAYNAGI) === 1 ? 'Ticari Satış'
                    : { 0: 'Perakende Alış (e-Gider)', 1: 'Perakende Satış', 2: 'Perakende İade' }[Number(b.FATURA_TIPI)] || 'Perakende',
                paraBirimi: 'TRY', tutar: Number(b.GENEL_TOPLAM) || 0, ettn: temiz(b.ETTN), durum: Number(b.E_BELGE_DURUMU || 0), firma: '', vergiKimlikNo: temiz(b.ALICI_VKN_TCKN),
                satirlar: satirlar.map((s) => ({ ad: [temiz(s.URUN_ADI), temiz(s.AYAR) ? `${temiz(s.AYAR)} ayar` : ''].filter(Boolean).join(' '), miktar: Number(s.MIKTAR) || 0, tutar: Number(s.TUTAR) || 0, kdv: Number(s.KDV_TUTARI) || 0 })) };
        }
        if (sarrafMi(k)) {
            const { baslik: b, satirlar } = await EbelgeKaynakRepository.detay(k, ctx);
            const kdvler = sarrafSatirKdvleri(b, satirlar);
            // Önizleme faturaya gidecek satırları gösterir (ad gramla, adet / gram, KDV hariç tutar); dönüşüm kuralına
            // takılan fişte (eksi tutar vb.) fişin ham satırları gösterilir
            let fatura = null;
            // Satış: kuyum düzeni (altın + işçilik, docs/EBANKA_FATURALANDIRMA_YOL_HARITASI.md EF16); alış: gider pusulası satırları
            try {
                fatura = sarrafKaynakTuru(b.TIP) === 1 ? sarrafFaturaOnizlemeSatirlari({ baslik: b, satirlar }) : sarrafPerakendeBicimi({ baslik: b, satirlar }, '').satirlar;
            }
            catch {
                fatura = null;
            }
            // Belge no fişin Belge No'su (IRSALIYE_NO), seri no değil (docs/KAYNAK_BELGE_TURU_FILTRE.md B5); irsaliye satırının numarası gönderimde verilir
            return { belgeNo: k.belgeTuru === SARRAF_IRSALIYE ? '' : temiz(b.SARRAF_BELGE_NO), tarih: new Date(b.TARIH).toISOString(), unvan: temiz(b.UNVAN),
                tur: { 1: 'Sarraf Satış', 2: 'Sarraf Satış (e-İrsaliye)', 3: 'Sarraf Alış (e-Gider)' }[k.belgeTuru === SARRAF_IRSALIYE ? SARRAF_IRSALIYE : sarrafKaynakTuru(b.TIP)],
                paraBirimi: 'TRY', tutar: sarrafToplam(satirlar), ettn: '', durum: Number(b.E_FATURA_DURUMU || 0), firma: '', vergiKimlikNo: sarrafAliciVkn(b),
                satirlar: fatura
                    ? fatura.map((s) => ({ ad: temiz(s.URUN_ADI) || 'Ürün', miktar: Number(s.MIKTAR) || 0, tutar: Number(s.TUTAR) || 0, kdv: Number(s.KDV_TUTARI) || 0 }))
                    : satirlar.map((s, i) => ({ ad: temiz(s.URUN_ADI) || 'Ürün', miktar: Number(s.ADET) > 0 ? Number(s.ADET) : Number(s.MIKTAR) || 0,
                        tutar: Math.round(((Number(s.TUTAR) || 0) - kdvler[i]) * 100) / 100, kdv: kdvler[i] })) };
        }
        const kaynak = await EbelgeKaynakRepository.dovizDetay(k, ctx);
        const b = kaynak.baslik;
        const paraBirimi = temiz(dovizMi(k) ? b.PayableAmountCurrency || b.PARA_KODU : b.PARA_KODU).replace(/^TL$/, 'TRY');
        return { belgeNo: temiz(b.BELGE_NO), tarih: new Date(b.TARIH).toISOString(), unvan: temiz(b.UNVAN),
            tur: dovizMi(k) ? 'e-Döviz' : ({ 0: 'Fatura', 1: 'Fatura', 2: 'e-İrsaliye', 3: 'e-Gider' }[k.belgeTuru] || 'Belge'),
            paraBirimi, tutar: Number(dovizMi(k) ? b.PayableAmount : b.MIKTAR), ettn: temiz(b.ETTN), durum: Number(b.E_BELGE_DURUMU || 0),
            firma: temiz(b.Supplier_PartyName), vergiKimlikNo: temiz(b.Customer_PartyIdentification_ID || b.VERGI_KIMLIK_NO),
            satirlar: dovizMi(k) ? [{ ad: temiz(b.PARA_ADI || b.PARA_KODU), miktar: Number(b.MIKTAR), kur: Number(b.KUR), tutar: Number(b.PayableAmount) }]
                : kaynak.satirlar.map(s => ({ ad: temiz(s.PARA_ADI), miktar: Number(s.MIKTAR), tutar: Number(s.TUTAR), kdv: Number(s.KDV) })),
        };
    }
    /**
     * Kaynak listesinde tarihe basınca açılan önizleme. Sarraf ve Perakende satışı: faturanın kendisi (ICE'nin GİB düzenindeki
     * görüntüsü, Giden kutusundaki gibi). ICE görüntüsü alınamazsa (gider pusulası, eksik bilgi, bağlantı) fişin sade önizlemesi verilir.
     * Entegratöre yalnız çizim için gidilir (docs/EBELGE_RAPOR_ONIZLEME.md): numara fişin kendi numarası, tür listedeki kuraldan;
     * canlı GİB mükellef sorgusu ve son numara sorgusu önizlemede yapılmaz (bir tıklama ICE'ye sırayla dört tur gidiyordu, ~2 dk).
     */
    static async goruntu(k, kullanici, ctx) {
        if (sarrafMi(k) || (perakendeMi(k) && k.belgeTuru === 1)) {
            try {
                const girdi = sarrafMi(k) ? await this.sarrafOnizlemeGirdisi(k, ctx) : await this.perakendeOnizlemeGirdisi(k, ctx);
                if (girdi)
                    return await EbelgeService.faturaOnizlemeGoruntusu(girdi, kullanici, ctx);
            }
            catch (e) {
                logger.warn(`[e-Belge] Kaynak önizlemesi ICE'den alınamadı (${kaynakAnahtar(k)}), sade önizleme verildi: ${e?.message}`);
            }
        }
        return { tur: "pdf", veri: await this.pdf(k, ctx) };
    }
    /** Önizlemenin senaryosu listedeki "Tür" kolonundan (Ö3); gönderimdeki canlı GİB sorgusu (perakendeSenaryo) değişmez */
    static async onizlemeSenaryosu(k, ctx) {
        return (await EbelgeKaynakRepository.onizlemeTuru(k, ctx)) === "EFATURA" ? "TICARIFATURA" : "EARSIVFATURA";
    }
    static async perakendeOnizlemeGirdisi(k, ctx) {
        const girdi = await this.aliciAdresiniTamamla(perakendeSatisGirdisi(await EbelgeKaynakRepository.perakendeDetay(k, ctx)), ctx);
        girdi.senaryo = await this.onizlemeSenaryosu(k, ctx);
        return girdi;
    }
    /**
     * Sarraf satış önizlemesi (Ö1): numara fişin kendi Belge No'su, listedeki numarayla aynı. Numara seri sonunun altında kalmış olsa da
     * (gönderimde kendi numarasıyla gidemeyecek, listede kırmızı) yanıltmasın, elle düzeltmede o numara görülsün. Fişte geçerli numara
     * yoksa gönderimde verilecek sıradaki numara. Alışta (e-Gider) null: sade önizleme.
     */
    static async sarrafOnizlemeGirdisi(k, ctx) {
        const { kaynak, alis, yil } = await this.sarrafOku(k, ctx);
        if (alis)
            return null;
        const senaryo = await this.onizlemeSenaryosu(k, ctx);
        const kendi = temiz(kaynak.baslik.SARRAF_BELGE_NO).toUpperCase();
        const belgeNo = FATURA_NO_BICIMI.test(kendi) ? kendi
            : await EbelgeService.siradakiBelgeNo(senaryo === "TICARIFATURA" ? "EFatura" : "EArsiv", yil, ctx, kendi);
        const girdi = await this.aliciAdresiniTamamla(sarrafFaturaGirdisi(kaynak, belgeNo), ctx);
        girdi.senaryo = senaryo;
        return girdi;
    }
    static async pdf(k, ctx) {
        if (!dovizMi(k))
            return kaynakFisPdf(await this.detay(k, ctx));
        // e-Döviz: ICE'nin resmî çıktısıyla aynı düzen ve ICE'ye giden girdiyle aynı veri.
        // Fiş henüz gönderilebilir durumda değilse (kimlik/istatistik/dosya no eksik)
        // ayrıntılı belge kurulamaz; sade önizlemeye düşülür, kullanıcı yine bir çıktı görür.
        const kaynak = await EbelgeKaynakRepository.dovizDetay(k, ctx);
        const [ayar, firma] = await Promise.all([EbelgeSqlRepository.getAyar(ctx), EbelgeSqlRepository.getFirmaBilgisi(ctx)]);
        let girdi;
        try {
            girdi = dovizGirdisi(kaynak, { vknTckn: ayar?.firmaVkn, dosyaNo: firma.dosyaNo });
        }
        catch (e) {
            if (e instanceof ApiError)
                return kaynakFisPdf(await this.detay(k, ctx));
            throw e;
        }
        const giden = await EbelgeSqlRepository.getGiden(girdi.uuid, ctx).catch(() => null);
        return eDovizBelgePdf(girdi, {
            hesapVkn: temiz(ayar?.firmaVkn) || girdi.yetkiliMuessese.vknTckn,
            onizleme: String(giden?.gonderimDurumu || "") !== "GONDERILDI",
        });
    }
    static async dovizIceKontrol(girdi, kaynak, ctx) {
        const config = await EbelgeSqlRepository.getConnectionConfig(ctx);
        if (temiz(kaynak.baslik.ETTN)) {
            const durumlar = await getEDovizStatus(config, [girdi.uuid]);
            if (durumlar.length) {
                const mesaj = durumlar.map(d => temiz(d.STATUS_DESCRIPTION || d.STATUS)).filter(Boolean).join('; ');
                throw ApiError.conflict(`ETTN için ICE kaydı veya kontrol yanıtı mevcut${mesaj ? ': ' + mesaj : ''}. Yeniden gönderilmedi; ICE durumunu kontrol edin.`);
            }
        }
        return config;
    }
    static async dovizGiden(uuid, ctx) {
        const kayit = await EbelgeSqlRepository.getGiden(uuid, ctx);
        if (!kayit || kayit.belgeTuru !== "EDoviz")
            throw ApiError.notFound("e-Döviz belgesi bulunamadı.");
        return kayit;
    }
    static async dovizDurum(uuid, kullanici, ctx) {
        const giden = await this.dovizGiden(uuid, ctx);
        const config = await EbelgeSqlRepository.getConnectionConfig(ctx);
        const kayitlar = await getEDovizStatus(config, [uuid]);
        const sonuc = kayitlar.find((r) => String(r.UUID || "").toLowerCase() === uuid.toLowerCase()) || kayitlar[0] || null;
        await EbelgeSqlRepository.writeLog({ metod: "Get_EDoviz_Status", yon: "GIDEN", basarili: !!sonuc,
            kullanici, ilgiliUuid: uuid, cevapOzet: sonuc ? `STATUS=${sonuc.STATUS || ""}` : "Kayıt dönmedi" }, ctx);
        // Gönderim sonucu kesinleşmemiş (GONDERILIYOR/BELIRSIZ) kayıtlar için ICE'nin
        // belgeyi tanıması sonucun kendisidir: belge ICE'de kayıtlı → GONDERILDI.
        // Kaynak fişin durumu da aynı şekilde kapatılır ki liste bir daha göstermesin.
        const askida = ["KUYRUKTA", "GONDERILIYOR", "BELIRSIZ"].includes(String(giden.gonderimDurumu || ""));
        if (askida && sonuc) {
            const mesaj = temiz(sonuc.STATUS_DESCRIPTION || sonuc.STATUS) || "ICE durum sorgusu belgeyi doğruladı.";
            await EbelgeSqlRepository.earsivDurumGecir(uuid, giden.gonderimDurumu, "GONDERILDI", { mesaj, kod: temiz(sonuc.STATUS) || undefined }, ctx, "EDoviz");
            const k = kaynakKimlikCoz(temiz(giden.KAYNAK_FIS_ID || giden.kaynakFisId));
            if (k)
                await EbelgeKaynakRepository.sonuc(k, "GONDERILDI", mesaj, ctx).catch(() => undefined);
            return sonuc;
        }
        // ICE ETTN'yi henüz tanımıyorsa karar gönderim kuyruğundadır (docs/EBELGE_KUYRUK_YOL_HARITASI.md):
        // kuyruk yeniden dener, olmazsa "Gönderilemedi" yapar. Buradan HATA'ya çekmek denemeleri keserdi.
        if (askida && !sonuc) {
            return { isSuccecss: false, UUID: uuid, STATUS: "BEKLIYOR", STATUS_DESCRIPTION: "Gönderildi; ICE kaydı birkaç dakika içinde oluşur." };
        }
        return sonuc;
    }
    static async dovizPdf(uuid, kullanici, ctx) {
        await this.dovizGiden(uuid, ctx);
        const config = await EbelgeSqlRepository.getConnectionConfig(ctx);
        const sonuc = await getEDovizCikti(config, uuid, { pdf: true, xml: false });
        await EbelgeSqlRepository.writeLog({ metod: "GetEDoviz_XML_PDF", yon: "GIDEN", basarili: !!sonuc.pdf?.length,
            kullanici, ilgiliUuid: uuid, cevapOzet: `${sonuc.pdf?.length || 0} bayt` }, ctx);
        if (!sonuc.pdf?.length)
            throw ApiError.notFound("e-Döviz PDF çıktısı alınamadı.");
        return sonuc.pdf;
    }
    /**
     * Belge numarasıyla (ETTN) e-Döviz iptali artık yapılmaz: iptal yalnız döviz fişinden (docs/EBELGE_IPTAL_YOL_HARITASI.md K14).
     * Fişten bağımsız iptal, fişi açık bırakıp belgeyi kapatırdı (Y1'in tersi). Uç geriye uyum için durur, ekran çağırmıyor.
     */
    static async dovizIptal(uuid, _iptalTarihi, _kullanici, ctx) {
        await this.dovizGiden(uuid, ctx);
        throw ApiError.badRequest("e-Döviz iptali döviz fişinden yapılır: fişi açıp İptal Et'e basın.");
    }
    /** İptal edilmiş fişin bu satır belgesi (Kaynak listesindeki eşlemeyle) */
    static async iptalFisBelgesi(k, kaynak, ctx) {
        const no = temiz(kaynak.baslik.BELGE_NO || k.belgeNo).toUpperCase();
        const belge = (await DovizFisIptalService.belgeler(k.belgeId, ctx)).find((b) => b.belgeNo.toUpperCase() === no);
        if (!belge)
            throw ApiError.notFound("İptal fişinin e-Döviz belgesi bulunamadı. Listeyi yenileyin.");
        if (belge.hal === "IPTAL_GEREK" || (belge.hal === "GONDERILMEDI" && !belge.giden))
            return belge;
        const neden = {
            IPTAL: "Belge GİB'de zaten iptal edildi.",
            IPTAL_SURUYOR: "Belgenin iptal bildirimi sürüyor; sonuç birkaç dakika içinde kesinleşir.",
            GONDERIM_SURUYOR: "Belgenin gönderimi sürüyor; sonuç kesinleşince iptali gönderilebilir.",
            ESKI: "Belge eski programın gönderim kaydını taşıyor; iptal bildirimi buradan gönderilemez.",
            DOGRULANMALI: "Belgenin gönderim sonucu doğrulanmalı; giden kutusunu kontrol edin.",
            GONDERILMEDI: "Belge GİB'e gönderilirken reddedilmişti; numarası kullanılmış, yeniden gönderilemez.",
        };
        throw ApiError.conflict(neden[belge.hal] || "Belge bu durumda gönderilemez.");
    }
    /** İptal fişinin hazırlığı: belge gönderilmişse yalnız iptal; gönderilmemişse belge doğrulanır (gönder + iptal) */
    static async dovizIptalHazirla(k, kaynak, ctx) {
        const b = kaynak.baslik;
        const belge = await this.iptalFisBelgesi(k, kaynak, ctx);
        const ortak = { ...k, belgeNo: temiz(b.BELGE_NO), parmakizi: kaynakParmakizi(kaynak), paraBirimi: temiz(b.PayableAmountCurrency) || temiz(b.PARA_KODU), durum: "HAZIR" };
        if (belge.hal === "IPTAL_GEREK") {
            return { ...ortak, unvan: temiz(b.UNVAN) || "-", belgeTuruAdi: "e-Döviz iptali", senaryo: "IPTAL", tutar: Number(b.PayableAmount) || 0 };
        }
        const ayar = await EbelgeSqlRepository.getAyar(ctx);
        const firma = await EbelgeSqlRepository.getFirmaBilgisi(ctx);
        const girdi = dovizGirdisi(iptalsiz(kaynak), { vknTckn: ayar?.firmaVkn, dosyaNo: firma.dosyaNo });
        if (await EbelgeSqlRepository.gidenBelgeNoVarMi(girdi.belgeNo, ctx))
            throw ApiError.conflict("Bu belge giden kutusunda zaten mevcut.");
        const config = await this.dovizIceKontrol(girdi, kaynak, ctx);
        await previewEDoviz(config, girdi);
        const adSoyad = [girdi.musteri.ad, girdi.musteri.soyad].filter(Boolean).join(" ");
        return { ...ortak, belgeNo: girdi.belgeNo, unvan: girdi.musteri.unvan || adSoyad || "-", belgeTuruAdi: "e-Döviz (gönder + iptal)",
            senaryo: girdi.creditNoteTypeCode, tutar: girdi.tutar.payableAmount, paraBirimi: ortak.paraBirimi || girdi.tutar.kod };
    }
    /**
     * İptal fişinin gönderimi (K1/K2). Gönderilmiş belge: yalnız iptal bildirimi. Gönderilmemiş belge: normal gönderimle
     * aynı güvenlik sırası, kuyruk belge kabul edilir edilmez iptali gönderir (ardindanIptal). İptal günü K4: fişin iptal günü.
     */
    static async dovizIptalGonder(k, kaynak, parmakizi, kullanici, ctx) {
        const belge = await this.iptalFisBelgesi(k, kaynak, ctx);
        const iptalTarihiIce = iptalFisiIptalTarihi(kaynak.baslik);
        if (belge.hal === "IPTAL_GEREK") {
            const kayit = await this.dovizGiden(belge.uuid, ctx);
            const r = await EbelgeService.iptalKuyrugu(kayit, new Date(), kullanici, ctx, {
                iptalTarihiIce,
                beklenen: kayit.gonderimDurumu === "IPTAL_BELIRSIZ" ? "IPTAL_BELIRSIZ" : "GONDERILDI",
            });
            return r.giden === "IPTAL"
                ? { uuid: kayit.uuid, belgeNo: kayit.belgeNo, durum: "IPTAL", mesaj: "İptal edildi." }
                : { uuid: kayit.uuid, belgeNo: kayit.belgeNo, durum: "IPTAL_EDILIYOR", mesaj: "İptal bildirimi gönderildi; sonuç birkaç dakika içinde kesinleşir." };
        }
        const ayar = await EbelgeSqlRepository.getAyar(ctx);
        const firma = await EbelgeSqlRepository.getFirmaBilgisi(ctx);
        const girdi = dovizGirdisi(iptalsiz(kaynak), { vknTckn: ayar?.firmaVkn, dosyaNo: firma.dosyaNo });
        if (await EbelgeSqlRepository.gidenBelgeNoVarMi(girdi.belgeNo, ctx))
            throw ApiError.conflict("Belge giden kutusunda zaten mevcut; yeniden gönderilmedi.");
        const config = await this.dovizIceKontrol(girdi, kaynak, ctx);
        await EbelgeKaynakRepository.reserve(k, girdi.belgeNo, ctx);
        try {
            await previewEDoviz(config, girdi);
            const guncel = await EbelgeKaynakRepository.dovizDetay(k, ctx);
            if (kaynakParmakizi(guncel) !== parmakizi)
                throw ApiError.conflict("Kaynak döviz fişi değişmiş; yeniden hazırlayın.");
            await EbelgeSqlRepository.insertGiden({
                uuid: girdi.uuid,
                belgeNo: girdi.belgeNo,
                belgeTuru: "EDoviz",
                profil: girdi.profileId,
                faturaTipi: girdi.creditNoteTypeCode,
                taslakMi: false,
                aliciVkn: girdi.musteri.vknTckn || null,
                aliciUnvan: girdi.musteri.unvan || [girdi.musteri.ad, girdi.musteri.soyad].filter(Boolean).join(" ") || null,
                duzenlemeTarihi: new Date(girdi.duzenlemeTarihi),
                tutar: girdi.tutar.payableAmount,
                paraBirimi: temiz(kaynak.baslik.PayableAmountCurrency) || girdi.tutar.kod,
                gonderimDurumu: "KUYRUKTA",
                iceResponseMesaj: "Gönderim kuyruğunda (ardından iptal edilecek).",
                kaynakFisId: kaynakAnahtar(k),
                olusturan: kullanici,
                gonderen: kullanici,
                gonderimTarihi: new Date(),
            }, ctx);
            const ardindanIptal = { iptalTarihiIce };
            await EbelgeKuyrukService.kuyrugaAl({ uuid: girdi.uuid, belgeTuru: "EDoviz", islem: "GONDER", kullanici, veri: { dovizGirdi: girdi, ardindanIptal } }, ctx);
            const son = await EbelgeSqlRepository.getGiden(girdi.uuid, ctx);
            const d = String(son?.gonderimDurumu || "");
            const mesaj = temiz(son?.ICE_RESPONSE_MESAJ);
            const sonuc = (durum, m) => ({ uuid: girdi.uuid, belgeNo: girdi.belgeNo, durum, mesaj: m });
            if (d === "HATA")
                throw ApiError.conflict(mesaj || "e-Döviz gönderimi reddedildi.");
            if (d === "IPTAL")
                return sonuc("IPTAL", "Gönderildi ve iptal edildi.");
            if (d === "IPTAL_EDILIYOR")
                return sonuc("IPTAL_EDILIYOR", "Gönderildi; iptal bildirimi sürüyor.");
            // Belge gitti, iptal reddedildi: kuyruk kaynağa GONDERILDI yazdı; liste "İptal — gönderilecek" gösterir, yeniden denenebilir
            if (d === "GONDERILDI")
                return sonuc("GONDERILDI", `Gönderildi ama iptal kabul edilmedi: ${mesaj.replace(/^İptal reddedildi:\s*/, "") || "GİB iptali kabul etmedi."} Listeden yeniden Gönder ile iptal denenebilir.`);
            // Gönderim sonucu bekleniyor (kuyruk sürüyor): normal gönderim gibi; iptal, gönderim kesinleşince kuyruktan gider
            await EbelgeKaynakRepository.sonuc(k, "GONDERILDI", "Gönderildi", ctx);
            return sonuc("GONDERILDI", "Gönderildi; iptal bildirimi gönderim kesinleşince gidecek.");
        }
        catch (e) {
            const g = await EbelgeSqlRepository.getGiden(girdi.uuid, ctx).catch(() => null);
            const mevcut = g ? true : await EbelgeSqlRepository.gidenBelgeNoVarMi(girdi.belgeNo, ctx).catch(() => true);
            await EbelgeKaynakRepository.sonuc(k, g?.gonderimDurumu === "HATA" ? "HATA" : mevcut ? "KONTROL_GEREKLI" : "HATA", e.message || "İşlem tamamlanamadı.", ctx).catch(() => undefined);
            throw e;
        }
    }
    /**
     * Kuyruktaki gönderimin kaynağa yazılacak durumu: kuyruk sonucu kaynağa kendisi işler; burada yalnızca
     * o arada kesinleşmiş HATA'nın "Gönderildi" ile ezilmemesi sağlanır.
     */
    static async kuyrukKaynakDurumu(uuid, ctx) {
        const g = await EbelgeSqlRepository.getGiden(uuid, ctx).catch(() => null);
        return g?.gonderimDurumu === "HATA" ? "HATA" : "GONDERILDI";
    }
    /** Perakende satışta senaryo: nihai tüketici → e-Arşiv (P9); diğerinde ICE mükellef sorgusu */
    static async perakendeSenaryo(vkn, kullanici, ctx) {
        if (vkn === NIHAI_TUKETICI)
            return "EARSIVFATURA";
        const m = await EbelgeService.mukellefSorgulaCanli(vkn, kullanici, ctx);
        // Sorgu yapılamadıysa (ICE hatası / ayar yok) sessizce e-Arşiv seçilmez; durup hata verilir (P9)
        // (ortak alan denetimi 19.11.2026, #31)
        if (m.sorgulanamadi) {
            throw ApiError.unprocessable(`Alıcının (${vkn}) e-Fatura mükellefiyeti sorgulanamadı; belge türü belirlenemediği için fiş hazırlanmadı. Biraz sonra yeniden deneyin.${m.mesaj ? ` (${m.mesaj})` : ""}`);
        }
        return m.mukellefMi ? "TICARIFATURA" : "EARSIVFATURA";
    }
    /**
     * UBL-TR alıcı adresinde il ve ilçe ister; Perakende'de nihai tüketicinin adresi çoğu zaman boştur.
     * Boşsa firmanın kendi il / ilçesi (E-Belge Bağlantı Ayarları) yazılır, adres satırı "Belirtilmemiş" olur.
     */
    static async aliciAdresiniTamamla(girdi, ctx) {
        const a = girdi.alici;
        if (temiz(a.il) && temiz(a.ilce))
            return girdi;
        const ayar = await EbelgeSqlRepository.getAyar(ctx);
        const il = temiz(a.il) || temiz(ayar?.firmaIl);
        const ilce = temiz(a.ilce) || temiz(ayar?.firmaIlce);
        if (!il || !ilce) {
            throw ApiError.badRequest("Alıcı adresinde il / ilçe yok ve E-Belge Bağlantı Ayarları'nda firma il / ilçesi tanımlı değil; biri doldurulmalı.");
        }
        return { ...girdi, alici: { ...a, il, ilce, adres: temiz(a.adres) || "Belirtilmemiş" } };
    }
    /** Perakende fişi hazırlama (P4): satış → fatura doğrulaması, alış → gider pusulası ön izleme. Hiçbir şey gönderilmez. */
    static async perakendeHazirla(k, kullanici, ctx) {
        const kaynak = await EbelgeKaynakRepository.perakendeDetay(k, ctx);
        if (Number(kaynak.baslik.FATURA_TIPI) === 0) {
            // Kuyum biçimi (docs/EBANKA_FATURALANDIRMA_YOL_HARITASI.md EF18); KDV'li alışta onay ekranda sorulur (uyari → kdvSifir)
            const girdi = await this.aliciAdresiniTamamla(perakendeKuyumGiderGirdisi(kaynak, { kdvSifir: true }), ctx);
            if (await EbelgeSqlRepository.gidenBelgeNoVarMi(girdi.belgeNo, ctx))
                throw ApiError.conflict("Bu belge giden kutusunda zaten mevcut.");
            const { ozet } = await EbelgeService.giderPusulasiOnizle(girdi, ctx);
            const uyari = perakendeKdvVar(kaynak.satirlar) ? PERAKENDE_KDV_SIFIR_UYARISI : undefined;
            return { ...k, belgeNo: girdi.belgeNo, unvan: girdi.alici.unvan || "", belgeTuruAdi: "e-Gider pusulası", parmakizi: kaynakParmakizi(kaynak), senaryo: "GIDERPUSULASI", tutar: ozet.odenecekTutar, durum: "HAZIR", uyari };
        }
        const girdi = await this.aliciAdresiniTamamla(perakendeSatisGirdisi(kaynak), ctx);
        if (await EbelgeSqlRepository.gidenBelgeNoVarMi(girdi.belgeNo, ctx))
            throw ApiError.conflict("Bu belge giden kutusunda zaten mevcut.");
        girdi.senaryo = await this.perakendeSenaryo(girdi.alici.vknTckn, kullanici, ctx);
        const sonuc = await EbelgeService.dogrulaGidenBelge(girdi, kullanici, false, ctx);
        if (!sonuc.semaGecerli || !sonuc.schematronGecerli)
            throw ApiError.unprocessable(sonuc.mesaj || "Perakende fişi ICE doğrulamasından geçmedi.");
        return { ...k, belgeNo: girdi.belgeNo, unvan: girdi.alici.unvan, belgeTuruAdi: girdi.senaryo === "TICARIFATURA" ? "e-Fatura" : "e-Arşiv",
            parmakizi: kaynakParmakizi(kaynak), senaryo: girdi.senaryo, tutar: sonuc.ozet.odenecekTutar, durum: "HAZIR" };
    }
    /** Perakende fişi gönderimi (P4, P5): Sarraf akışıyla aynı güvenlik sırası; sonuç kaynak kaydına ve fişe yazılır. */
    static async perakendeGonder(k, parmakizi, senaryo, kullanici, ctx, kdvSifir = false) {
        const kaynak = await EbelgeKaynakRepository.perakendeDetay(k, ctx);
        if (kaynakParmakizi(kaynak) !== parmakizi)
            throw ApiError.conflict("Fiş değişmiş. Yeniden hazırlayın ve onaylayın.");
        const alis = Number(kaynak.baslik.FATURA_TIPI) === 0;
        const belgeNo = alis ? perakendeKuyumGiderGirdisi(kaynak, { kdvSifir }).belgeNo : perakendeSatisGirdisi(kaynak).belgeNo;
        if (await EbelgeSqlRepository.gidenBelgeNoVarMi(belgeNo, ctx))
            throw ApiError.conflict("Belge giden kutusunda zaten mevcut; yeniden gönderilmedi.");
        await EbelgeKaynakRepository.reserve(k, belgeNo, ctx);
        try {
            const guncel = await EbelgeKaynakRepository.perakendeDetay(k, ctx);
            if (kaynakParmakizi(guncel) !== parmakizi)
                throw ApiError.conflict("Fiş değişmiş; gönderim durduruldu.");
            const secenek = { kaynakFisId: kaynakAnahtar(k) };
            let sonuc;
            if (alis) {
                if (senaryo !== "GIDERPUSULASI")
                    throw ApiError.conflict("Belge türü değişmiş. Yeniden hazırlayın.");
                sonuc = await EbelgeService.giderPusulasiGonder((await this.aliciAdresiniTamamla(perakendeKuyumGiderGirdisi(guncel, { kdvSifir }), ctx)), kullanici, ctx, secenek);
            }
            else {
                const girdi = await this.aliciAdresiniTamamla(perakendeSatisGirdisi(guncel), ctx);
                girdi.senaryo = await this.perakendeSenaryo(girdi.alici.vknTckn, kullanici, ctx);
                if (girdi.senaryo !== senaryo)
                    throw ApiError.conflict("Alıcının mükellefiyeti değişmiş. Yeniden hazırlayın.");
                sonuc = girdi.senaryo === "TICARIFATURA"
                    ? await EbelgeService.faturaGonder(girdi, kullanici, ctx, secenek)
                    : await EbelgeService.earsivGonder(girdi, kullanici, ctx, secenek);
            }
            await EbelgeKaynakRepository.sonuc(k, await this.kuyrukKaynakDurumu(sonuc.uuid, ctx), sonuc.mesaj, ctx);
            return sonuc;
        }
        catch (e) {
            const mevcut = await EbelgeSqlRepository.gidenBelgeNoVarMi(belgeNo, ctx).catch(() => true);
            await EbelgeKaynakRepository.sonuc(k, mevcut ? "KONTROL_GEREKLI" : "HATA", e.message || "İşlem tamamlanamadı.", ctx).catch(() => undefined);
            throw e;
        }
    }
    /**
     * Sarraf fişi okunur ve listedeki kimlikle (belge türü) hâlâ uyuştuğu doğrulanır. Numara gönderim anında kesinleşir:
     * fişin belge numarası türün serisindense ve hâlâ kullanılabiliyorsa o, değilse serinin sıradaki numarası (siradakiBelgeNo).
     */
    static async sarrafOku(k, ctx) {
        const kaynak = await EbelgeKaynakRepository.detay(k, ctx);
        if (k.belgeTuru === SARRAF_IRSALIYE)
            throw ApiError.badRequest("e-İrsaliye taşıma bilgisiyle gönderilir; listedeki e-İrsaliye düğmesini kullanın.");
        const tur = sarrafKaynakTuru(kaynak.baslik.TIP);
        if (tur !== k.belgeTuru)
            throw ApiError.conflict("Fişin türü değişmiş. Listeyi yenileyin.");
        if (Number(kaynak.baslik.E_FATURA_DURUMU || 0) !== 0)
            throw ApiError.conflict("Fiş e-belge olarak gönderilmiş görünüyor; giden kutusunu kontrol edin.");
        const tarih = new Date(kaynak.baslik.TARIH);
        if (Number.isNaN(tarih.getTime()))
            throw ApiError.badRequest("Fiş tarihi okunamadı.");
        return { kaynak, alis: tur === 3, yil: Number(tarih.toISOString().slice(0, 4)) };
    }
    /** Sarraf satışında senaryo: Perakende ile aynı (nihai tüketici → e-Arşiv, diğerinde ICE mükellef sorgusu) */
    static async sarrafGirdisi(k, kullanici, ctx, secenek = {}) {
        const { kaynak, alis, yil } = await this.sarrafOku(k, ctx);
        if (alis) {
            const belgeNo = await EbelgeService.siradakiBelgeNo("EGider", yil, ctx, kaynak.baslik.SARRAF_BELGE_NO);
            return { kaynak, alis, girdi: await this.aliciAdresiniTamamla(sarrafGiderGirdisi(kaynak, belgeNo, secenek), ctx), senaryo: "GIDERPUSULASI" };
        }
        const senaryo = await this.perakendeSenaryo(sarrafAliciVkn(kaynak.baslik), kullanici, ctx);
        const belgeNo = await EbelgeService.siradakiBelgeNo(senaryo === "TICARIFATURA" ? "EFatura" : "EArsiv", yil, ctx, kaynak.baslik.SARRAF_BELGE_NO);
        const girdi = await this.aliciAdresiniTamamla(sarrafFaturaGirdisi(kaynak, belgeNo), ctx);
        girdi.senaryo = senaryo;
        return { kaynak, alis, girdi, senaryo };
    }
    /** Sarraf hazırlama: satış → ICE doğrulaması, alış → gider pusulası ön izleme. Hiçbir şey gönderilmez. */
    static async sarrafHazirla(k, kullanici, ctx) {
        // Hazırlama KDV'li alışta da yapılır; gönderim onay (kdvSifir) ister. Uyarı ekranda sorulur (K9).
        const { kaynak, alis, girdi, senaryo } = await this.sarrafGirdisi(k, kullanici, ctx, { kdvSifir: true });
        if (alis) {
            const { ozet } = await EbelgeService.giderPusulasiOnizle(girdi, ctx);
            const uyari = sarrafKdvVar(kaynak.baslik) ? KDV_SIFIR_UYARISI : undefined;
            return { ...k, belgeNo: girdi.belgeNo, unvan: girdi.alici.unvan || "", belgeTuruAdi: "e-Gider pusulası", parmakizi: kaynakParmakizi(kaynak), senaryo, tutar: ozet.odenecekTutar, durum: "HAZIR", uyari };
        }
        const sonuc = await EbelgeService.dogrulaGidenBelge(girdi, kullanici, false, ctx);
        if (!sonuc.semaGecerli || !sonuc.schematronGecerli)
            throw ApiError.unprocessable(sonuc.mesaj || "Sarraf fişi ICE doğrulamasından geçmedi.");
        return { ...k, belgeNo: girdi.belgeNo, unvan: girdi.alici.unvan, belgeTuruAdi: senaryo === "TICARIFATURA" ? "e-Fatura" : "e-Arşiv",
            parmakizi: kaynakParmakizi(kaynak), senaryo, tutar: sonuc.ozet.odenecekTutar, durum: "HAZIR" };
    }
    /** Sarraf satış fişinin e-İrsaliyesi için alıcı ve mallar (docs/NUMARATOR_YOL_HARITASI.md N3). Hiçbir şey gönderilmez. */
    static async sarrafIrsaliyeBilgisi(belgeId, ctx) {
        const k = { evrakTuru: 0, belgeId, belgeTuru: SARRAF_IRSALIYE };
        await EbelgeKaynakRepository.iptalFisEngeli(k, ctx);
        await EbelgeKaynakRepository.gayriResmiEngeli(k, ctx);
        const kaynak = await EbelgeKaynakRepository.detay(k, ctx);
        if (sarrafKaynakTuru(kaynak.baslik.TIP) !== 1)
            throw ApiError.badRequest("e-İrsaliye yalnız satış fişinden oluşturulur.");
        const bilgi = sarrafIrsaliyeBilgisi(kaynak);
        return { ...bilgi, alici: (await this.aliciAdresiniTamamla({ alici: bilgi.alici }, ctx)).alici };
    }
    /** e-İrsaliye ekranından sarraf fişine bağlı gönderim: fiş başına bir irsaliye; sonuç Kaynak listesindeki irsaliye satırına yazılır */
    static async sarrafIrsaliyeGonder(belgeId, girdi, kullanici, ctx) {
        await this.sarrafIrsaliyeBilgisi(belgeId, ctx);
        const k = { evrakTuru: 0, belgeId, belgeTuru: SARRAF_IRSALIYE };
        const belgeNo = temiz(girdi.belgeNo).toUpperCase();
        if (await EbelgeSqlRepository.gidenBelgeNoVarMi(belgeNo, ctx))
            throw ApiError.conflict(`${belgeNo} numarası giden kutusunda zaten var; yeni numara alın.`);
        await EbelgeKaynakRepository.reserve(k, belgeNo, ctx);
        try {
            const sonuc = await EbelgeService.irsaliyeGonder(girdi, kullanici, ctx, { kaynakFisId: kaynakAnahtar(k) });
            await EbelgeKaynakRepository.sonuc(k, await this.kuyrukKaynakDurumu(sonuc.uuid, ctx), sonuc.mesaj, ctx);
            return sonuc;
        }
        catch (e) {
            const mevcut = await EbelgeSqlRepository.gidenBelgeNoVarMi(belgeNo, ctx).catch(() => true);
            await EbelgeKaynakRepository.sonuc(k, mevcut ? "KONTROL_GEREKLI" : "HATA", e.message || "İşlem tamamlanamadı.", ctx).catch(() => undefined);
            throw e;
        }
    }
    /**
     * Sarraf gönderimi: Perakende ile aynı güvenlik sırası. Numara burada yeniden alınır (hazırlamadan beri seri
     * ilerlemiş olabilir); kaynak kaydı bu numarayla yer tutulur, sonuç kaynak kaydına ve fişe yazılır.
     */
    static async sarrafGonder(k, parmakizi, senaryo, kullanici, ctx, kdvSifir = false) {
        const ilk = await this.sarrafGirdisi(k, kullanici, ctx, { kdvSifir });
        if (kaynakParmakizi(ilk.kaynak) !== parmakizi)
            throw ApiError.conflict("Fiş değişmiş. Yeniden hazırlayın ve onaylayın.");
        if (ilk.senaryo !== senaryo)
            throw ApiError.conflict(ilk.alis ? "Belge türü değişmiş. Yeniden hazırlayın." : "Alıcının mükellefiyeti değişmiş. Yeniden hazırlayın.");
        const belgeNo = ilk.girdi.belgeNo;
        if (await EbelgeSqlRepository.gidenBelgeNoVarMi(belgeNo, ctx))
            throw ApiError.conflict(`${belgeNo} numarası giden kutusunda zaten var; yeniden deneyin.`);
        await EbelgeKaynakRepository.reserve(k, belgeNo, ctx);
        try {
            const guncel = await EbelgeKaynakRepository.detay(k, ctx);
            if (kaynakParmakizi(guncel) !== parmakizi)
                throw ApiError.conflict("Fiş değişmiş; gönderim durduruldu.");
            const secenek = { kaynakFisId: kaynakAnahtar(k) };
            const sonuc = ilk.alis
                ? await EbelgeService.giderPusulasiGonder(ilk.girdi, kullanici, ctx, secenek)
                : ilk.senaryo === "TICARIFATURA"
                    ? await EbelgeService.faturaGonder(ilk.girdi, kullanici, ctx, secenek)
                    : await EbelgeService.earsivGonder(ilk.girdi, kullanici, ctx, secenek);
            await EbelgeKaynakRepository.sonuc(k, await this.kuyrukKaynakDurumu(sonuc.uuid, ctx), sonuc.mesaj, ctx);
            return sonuc;
        }
        catch (e) {
            const mevcut = await EbelgeSqlRepository.gidenBelgeNoVarMi(belgeNo, ctx).catch(() => true);
            await EbelgeKaynakRepository.sonuc(k, mevcut ? "KONTROL_GEREKLI" : "HATA", e.message || "İşlem tamamlanamadı.", ctx).catch(() => undefined);
            throw e;
        }
    }
    static async hazirla(k, kullanici, ctx) {
        if (dovizMi(k))
            return this.dovizHazirla(k, ctx);
        if (perakendeMi(k))
            return this.perakendeHazirla(k, kullanici, ctx);
        if (sarrafMi(k))
            return this.sarrafHazirla(k, kullanici, ctx);
        throw ApiError.badRequest("Bilinmeyen kaynak belge türü.");
    }
    static async gonder(k, parmakizi, senaryo, kullanici, ctx, kdvSifir = false) {
        if (dovizMi(k))
            return this.dovizGonder(k, parmakizi, kullanici, ctx);
        if (perakendeMi(k))
            return this.perakendeGonder(k, parmakizi, senaryo, kullanici, ctx, kdvSifir);
        if (sarrafMi(k))
            return this.sarrafGonder(k, parmakizi, senaryo, kullanici, ctx, kdvSifir);
        throw ApiError.badRequest("Bilinmeyen kaynak belge türü.");
    }
    /**
     * e-Döviz hazırlama: `preview_edoviz_basic` ile **mali sonuç doğurmadan** doğrular.
     * Fatura akışındaki `invoice_check_validate` güvencesinin döviz karşılığıdır.
     */
    static async dovizHazirla(k, ctx) {
        const kaynak = await EbelgeKaynakRepository.dovizDetay(k, ctx);
        if (Number(kaynak.baslik.IPTAL || 0) !== 0)
            return this.dovizIptalHazirla(k, kaynak, ctx);
        const ayar = await EbelgeSqlRepository.getAyar(ctx);
        const firma = await EbelgeSqlRepository.getFirmaBilgisi(ctx);
        const girdi = dovizGirdisi(kaynak, { vknTckn: ayar?.firmaVkn, dosyaNo: firma.dosyaNo });
        if (await EbelgeSqlRepository.gidenBelgeNoVarMi(girdi.belgeNo, ctx)) {
            throw ApiError.conflict("Bu belge giden kutusunda zaten mevcut.");
        }
        const config = await this.dovizIceKontrol(girdi, kaynak, ctx);
        await previewEDoviz(config, girdi);
        const adSoyad = [girdi.musteri.ad, girdi.musteri.soyad].filter(Boolean).join(" ");
        return {
            ...k,
            belgeNo: girdi.belgeNo,
            unvan: girdi.musteri.unvan || adSoyad || "-",
            belgeTuruAdi: "e-Döviz",
            parmakizi: kaynakParmakizi(kaynak),
            senaryo: girdi.creditNoteTypeCode,
            tutar: girdi.tutar.payableAmount,
            paraBirimi: temiz(kaynak.baslik.PayableAmountCurrency) || girdi.tutar.kod,
            durum: "HAZIR",
        };
    }
    /**
     * e-Döviz gönderimi. Fatura akışıyla aynı güvenlik sırası:
     * kaynak değişmedi mi → kaynak kaydını yer tut → giden kaydını ICE'den ÖNCE yaz →
     * gönder → sonucu kesinleştir. Belirsiz sonuçta yeniden gönderim yapılmaz.
     */
    static async dovizGonder(k, parmakizi, kullanici, ctx) {
        const kaynak = await EbelgeKaynakRepository.dovizDetay(k, ctx);
        if (kaynakParmakizi(kaynak) !== parmakizi) {
            throw ApiError.conflict("Kaynak döviz fişi değişmiş. Yeniden hazırlayın ve onaylayın.");
        }
        if (Number(kaynak.baslik.IPTAL || 0) !== 0)
            return this.dovizIptalGonder(k, kaynak, parmakizi, kullanici, ctx);
        const ayar = await EbelgeSqlRepository.getAyar(ctx);
        const firma = await EbelgeSqlRepository.getFirmaBilgisi(ctx);
        const girdi = dovizGirdisi(kaynak, { vknTckn: ayar?.firmaVkn, dosyaNo: firma.dosyaNo });
        if (await EbelgeSqlRepository.gidenBelgeNoVarMi(girdi.belgeNo, ctx)) {
            throw ApiError.conflict("Belge giden kutusunda zaten mevcut; yeniden gönderilmedi.");
        }
        const config = await this.dovizIceKontrol(girdi, kaynak, ctx);
        await EbelgeKaynakRepository.reserve(k, girdi.belgeNo, ctx);
        try {
            // Gönderimden hemen önce son bir doğrulama: reddedilecek belge numarayı yakmasın.
            await previewEDoviz(config, girdi);
            const guncel = await EbelgeKaynakRepository.dovizDetay(k, ctx);
            if (kaynakParmakizi(guncel) !== parmakizi)
                throw ApiError.conflict('Kaynak döviz fişi değişmiş; yeniden hazırlayın.');
            await EbelgeSqlRepository.insertGiden({
                uuid: girdi.uuid,
                belgeNo: girdi.belgeNo,
                belgeTuru: "EDoviz",
                profil: girdi.profileId,
                faturaTipi: girdi.creditNoteTypeCode,
                taslakMi: false,
                aliciVkn: girdi.musteri.vknTckn || null,
                aliciUnvan: girdi.musteri.unvan || [girdi.musteri.ad, girdi.musteri.soyad].filter(Boolean).join(" ") || null,
                duzenlemeTarihi: new Date(girdi.duzenlemeTarihi),
                tutar: girdi.tutar.payableAmount,
                paraBirimi: temiz(kaynak.baslik.PayableAmountCurrency) || girdi.tutar.kod,
                gonderimDurumu: "KUYRUKTA",
                iceResponseMesaj: "Gönderim kuyruğunda.",
                kaynakFisId: kaynakAnahtar(k),
                olusturan: kullanici,
                gonderen: kullanici,
                gonderimTarihi: new Date(),
            }, ctx);
            // Gönderim ve sonucun kesinleşmesi kuyrukta (docs/EBELGE_KUYRUK_YOL_HARITASI.md). XML saklanmadığı için
            // yeniden gönderimde aynı girdi kullanılır.
            await EbelgeKuyrukService.kuyrugaAl({ uuid: girdi.uuid, belgeTuru: "EDoviz", islem: "GONDER", kullanici, veri: { dovizGirdi: girdi } }, ctx);
            const son = await EbelgeSqlRepository.getGiden(girdi.uuid, ctx);
            if (son?.gonderimDurumu === "HATA") {
                throw ApiError.conflict(String(son.ICE_RESPONSE_MESAJ || "").trim() || "e-Döviz gönderimi reddedildi.");
            }
            await EbelgeKaynakRepository.sonuc(k, "GONDERILDI", "Gönderildi", ctx);
            return { uuid: girdi.uuid, belgeNo: girdi.belgeNo, durum: "GONDERILDI", mesaj: "Gönderildi." };
        }
        catch (e) {
            // Giden kaydı oluştuysa ICE belgeyi görmüş olabilir; hak talebini yeniden açma.
            // Kuyruğun kesinleştirdiği ret (HATA) ise kaynağa HATA yazılır.
            const g = await EbelgeSqlRepository.getGiden(girdi.uuid, ctx).catch(() => null);
            const mevcut = g ? true : await EbelgeSqlRepository.gidenBelgeNoVarMi(girdi.belgeNo, ctx).catch(() => true);
            await EbelgeKaynakRepository.sonuc(k, g?.gonderimDurumu === "HATA" ? "HATA" : mevcut ? "KONTROL_GEREKLI" : "HATA", e.message || "İşlem tamamlanamadı.", ctx).catch(() => undefined);
            throw e;
        }
    }
}
/* ==========================================================================
   e-Döviz (Döviz Alım/Satım Belgesi)
   ========================================================================== */
const sayi = (v) => {
    if (v === null || v === undefined || v === "")
        return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
};
const zorunluSayi = (v, ad) => {
    const n = sayi(v);
    if (n === undefined)
        throw ApiError.badRequest(`${ad} kaynak fişte okunamadı; gönderim durduruldu.`);
    return n;
};
const isoTarih = (v, ad) => {
    const d = new Date(v);
    if (Number.isNaN(d.getTime()))
        throw ApiError.badRequest(`${ad} kaynak fişte geçersiz.`);
    return d.toISOString();
};
/** İptal fişinin belgesi iptal edilmemiş gibi kurulur (gönder + iptal yolu; normal gönderim IPTAL'de durur) */
const iptalsiz = (kaynak) => ({ ...kaynak, baslik: { ...kaynak.baslik, IPTAL: 0 } });
/**
 * İptal edilmiş fişin belgesine gidecek ICE iptal tarihi (docs/EBELGE_IPTAL_YOL_HARITASI.md K4, R2, R13): fişin iptal günü;
 * belge gününden önce olamaz (iki okumadan geç olanı: ICE'ye giden Türkiye günü ve tarih dizesinin günü), bugünden sonra
 * olamaz. Fişin iptal günü okunamazsa belge günü / bugün.
 */
export function iptalFisiIptalTarihi(baslik, an = new Date()) {
    const gunler = [];
    const ham = baslik?.IssueDate || baslik?.TARIH;
    const d = new Date(ham);
    if (ham && !Number.isNaN(d.getTime()))
        gunler.push(trTarihSaat(d.toISOString()).tarih, d.toISOString().slice(0, 10));
    const fisGunu = temiz(baslik?.FIS_IPTAL_GUNU);
    if (/^\d{4}-\d{2}-\d{2}$/.test(fisGunu))
        gunler.push(fisGunu);
    return edovizIptalTarihi(gunler.sort().pop() ?? null, an);
}
/**
 * ERP döviz fişini ICE `eDoviz_Belge` girdisine çevirir.
 *
 * Kaynak `VODVZ_E_DOVIZ_BELGESI_XSLT` görünümüdür; alan adları GİB'in CreditNote
 * sözleşmesiyle zaten hizalı olduğu için eşleme birebire yakındır.
 * Tutarlar ERP'de hazır hesaplanmış olduğundan `TutarHesaplanmasin=true` gönderilir;
 * böylece ICE kendi hesabını dayatıp fişle uyumsuz belge üretmez.
 */
export function dovizGirdisi(kaynak, gonderici) {
    const b = kaynak.baslik;
    // ICE: "Yetkili Müessese Dosya Numarası gönderilmek zorundadır." Firma tanımından
    // gelir; gönderici bilgisi verilmiş ama dosya no boşsa ICE'ye gitmeden durdurulur,
    // çünkü ret kesindir ve belge numarası boşa yakılmasın.
    const dosyaNo = temiz(gonderici?.dosyaNo);
    // Kontrol, çağıran dosya numarasını iletmeyi üstlendiğinde (anahtar mevcut) çalışır;
    // salt eşleme amaçlı çağrılar (yalnız VKN verilen) ICE kuralına takılmaz.
    if (gonderici && "dosyaNo" in gonderici && !dosyaNo) {
        throw ApiError.badRequest("Yetkili Müessese Dosya Numarası boş. Firma tanımındaki 'Dosya No' alanını doldurun; ICE e-Döviz belgesinde zorunlu tutuyor.");
    }
    // Fatura akışıyla aynı öncelik (goncericiTamamla): E-Belge ayarındaki Firma VKN
    // öncelikli, yoksa görünümdeki firma. ICE hesabı ile belgedeki yetkili müessese
    // aynı mükellef olmalı; ayar bu eşleşmenin tek yönetilebilir noktası.
    const yetkiliVkn = temiz(gonderici?.vknTckn) || temiz(b.Supplier_PartyIdentification);
    if (Number(b.IPTAL || 0) !== 0)
        throw ApiError.conflict("Bu döviz fişi iptal edilmiş; gönderilemez.");
    if (Number(b.E_BELGE_DURUMU || 0) !== 0) {
        throw ApiError.conflict("Eski sistemde işlem/ETTN kaydı var. ICE sonucunu doğrulamadan yeniden gönderilemez.");
    }
    const kaynakEttn = temiz(b.ETTN);
    if (kaynakEttn && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(kaynakEttn)) {
        throw ApiError.badRequest('Kaynak ETTN geçersiz. Fişin ETTN alanını kontrol edin.');
    }
    if (kaynakEttn && temiz(b.UUID) && kaynakEttn.toLowerCase() !== temiz(b.UUID).toLowerCase()) {
        throw ApiError.conflict('Kaynak ETTN ile döviz belgesinin UUID alanı uyuşmuyor.');
    }
    if (temiz(b.E_BELGE_HATA_ACIKLAMASI)) {
        throw ApiError.conflict("Eski sistem hata kaydı var; gönderim sonucu kontrol edilmelidir.");
    }
    const belgeNo = temiz(b.BELGE_NO || b.ID).toUpperCase();
    if (!/^[A-Z]{3}\d{13}$/.test(belgeNo)) {
        throw ApiError.badRequest("Döviz belge numarası 3 harf ve 13 rakam olmalıdır; kaynak kayıt düzeltilmelidir.");
    }
    // Görünümün CurrencyCode'u para tanımının XML kodudur (AUX satırında GLD); XML_PARA_KODU kolonu yalnız açıkça seçilirse gelir.
    const xmlParaKodu = temiz(b.XML_PARA_KODU || b.CurrencyCode).toUpperCase();
    const hamKod = temiz(b.PARA_KODU || b.CurrencyCode).toUpperCase();
    // Kıymetli maden (belge/kiymetliMaden.gibKiymetliMadenKodu): gram altın AUX / GLD → XAU_24G; Para Tanımları'nda XML kodu
    // GİB kodlarından biri (XAU_22C …) seçilmişse o. Belge EKIYMETLIMADENBELGE senaryosuyla, bu kodla gider (GİB v1.3).
    const gibMadenKodu = gibKiymetliMadenKodu(xmlParaKodu, hamKod);
    const dovizKodu = gibMadenKodu || (isKiymetliMadenXmlKodu(xmlParaKodu) ? xmlParaKodu : hamKod);
    const isKiymetliMaden = Boolean(gibMadenKodu) || isKiymetliMadenIslem({
        xmlParaKodu,
        paraKodu: dovizKodu,
        belgeNo,
        profileId: b.ProfileId,
    });
    if (!/^[A-Z]{3}$/.test(dovizKodu) && !isKiymetliMadenXmlKodu(dovizKodu)) {
        throw ApiError.badRequest("Döviz / kıymetli maden XML kodu okunamadı.");
    }
    const payable = zorunluSayi(b.PayableAmount, "Ödenecek tutar");
    const lineExt = sayi(b.LineExtensionAmount) ?? payable;
    const taxExcl = sayi(b.TaxExclusiveAmount) ?? lineExt;
    const taxIncl = sayi(b.TaxInclusiveAmount) ?? payable;
    const miktar = zorunluSayi(b.MIKTAR, "Döviz miktarı");
    if (miktar <= 0)
        throw ApiError.badRequest("Döviz miktarı sıfır veya negatif olamaz.");
    const nominalKur = zorunluSayi(b.TL_KARSILIK_KURU ?? b.KUR, "TL karşılık kuru");
    if (nominalKur <= 0)
        throw ApiError.badRequest("TL karşılık kuru sıfır veya negatif olamaz.");
    // Belgenin TL kuru tutarla tutarlı olmalı (belge/edovizMusteri.belgeTlKuru): "Kur kuruş sayısı" 0 olan firmada TL'si yazılan
    // fişin kuru tam sayıya yuvarlanıp kaydediliyor (2.000 EUR, 109.200 TL → kur 55). Tutmuyorsa TL karşılığı ÷ miktar
    // (54,60); görünen kur (2.0 Kur_Bilgisi) ve USD karşılığı bu kurla. ALIM'da TL karşılığı LineExtension, SATIM'da TaxExclusive.
    const tlKarsilikKuru = belgeTlKuru(nominalKur, miktar, Number(b.FIS_TIPI) === 1 ? taxExcl : lineExt);
    const dolarKarsilikKuru = sayi(b.DOLAR_KARSILIK_KURU ?? b.DOLAR_KURU ?? b.PricingExchangeRate) ?? 0;
    const vergiOrani = sayi(b.TaxPercent) ?? 0;
    const vergiTutari = sayi(b.TaxAmount) ?? 0;
    const vergiMatrah = sayi(b.TaxableAmount) ?? 0;
    // Ek_Bilgiler WSDL'de opsiyonel bir bloktur; fakat blok açılırsa bayrak ve üç tarih
    // zorunludur. Eksik veriden yarım/şemaya aykırı blok üretmek yerine tamamı yok sayılır.
    const gumrukBeyanTarihi = b.GUMRUK_BEYAN_TARIHI ?? b.GM_BEYANNAME_TARIHI;
    const dbtTarihi = b.DBT_TARIHI ?? b.GM_DOVIZ_TARIHI;
    const gmtyTarihi = b.GMTY_TARIHI ?? b.GM_TEYIT_TARIHI;
    const ekBilgiler = gumrukBeyanTarihi && dbtTarihi && gmtyTarihi ? {
        istatistikNo: temiz(b.ISTATISTIK_NO),
        geldigiUlke: temiz(b.GELDIGI_ULKE),
        gelisNedeni: temiz(b.GELIS_NEDENI),
        ihracatYabanciSermaye: Boolean(b.IHRACAT_YABANCI_SERMAYE),
        gumrukBeyanTarihi: isoTarih(gumrukBeyanTarihi, "Gümrük beyan tarihi"),
        gumrukBeyanNo: temiz(b.GM_BEYANNAME_NO),
        dbtTarihi: isoTarih(dbtTarihi, "DBT tarihi"),
        dbtSayi: temiz(b.GM_DOVIZ_SAYI),
        gmtyTarihi: isoTarih(gmtyTarihi, "GMTY tarihi"),
        gmtySayi: temiz(b.GM_TEYIT_SAYI),
        vezne: temiz(b.VEZNE_KODU),
    } : undefined;
    // Müşteri (belge/edovizMusteri.ts, yönetici kararı 03.12.2026): görünümün kimlik kolonundaki tür etiketi (GERCEKKISI /
    // TUZELKISI) kimlik sayılmaz. Kimliği beyan edilmemiş müşteri durdurulmaz; piyasadaki gibi TCKN 11111111111,
    // "İSİM BEYAN EDİLMEMİŞTİR", müessesenin adresi ve TR uyrukla tamamlanır. Önizleme PDF'i aynı fonksiyonu kullanır.
    const mk = edovizMusteriKimligi(b);
    const musteriVkn = mk.vknTckn;
    const pasaport = mk.pasaportNo;
    const musteriTuru = mk.musteriTuru;
    // ICE'nin gözlenen kuralı: Istatistik_No her iki belge türünde de bekleniyor ve
    // kodun türü belge türüyle eşleşmeli ("ISTATISTIKNO ile Belge türü uyumsuzluğu").
    // ICE reddedince belge numarası yanıyor; bu yüzden hem kodun varlığı hem de türü
    // ICE'ye gitmeden fişin istatistik tanımından (TODVZ_ISTATISTIK.FIS_TIPI) doğrulanır.
    const fisTipi = Number(b.FIS_TIPI) === 1 ? 1 : 0;
    const istatistikNo = temiz(b.ISTATISTIK_NO || b.ISTATISTIK_KOD);
    const turAdi = (t) => (t === 1 ? "satış" : "alış");
    if (!istatistikNo) {
        throw ApiError.badRequest(`Döviz ${turAdi(fisTipi)} fişinde istatistik kodu yok. Fişte ${turAdi(fisTipi)} türüne uygun bir istatistik seçin; ICE e-Döviz belgesinde zorunlu tutuyor.`);
    }
    const istatistikTipi = b.ISTATISTIK_FIS_TIPI === undefined || b.ISTATISTIK_FIS_TIPI === null ? null : Number(b.ISTATISTIK_FIS_TIPI);
    if (istatistikTipi !== null && istatistikTipi !== fisTipi) {
        throw ApiError.badRequest(`Fişin istatistik kodu (${istatistikNo}) ${turAdi(istatistikTipi)} türüne ait; bu bir ${turAdi(fisTipi)} fişi. ` +
            `ICE bunu "ISTATISTIKNO ile Belge türü uyumsuzluğu" diye reddeder ve belge numarası yanar. Fişte ${turAdi(fisTipi)} istatistiği seçin.`);
    }
    // e-Döviz 2.0 (docs/EDOVIZ_SURUM2_YOL_HARITASI.md): alanlar her girdide hesaplanır; hangi gövdenin gideceğine
    // gönderim anında ICE adresinin WSDL'i karar verir (kuyruğa yazılan girdi iki sürüme de yeter).
    // K3 hesap kuru (yönlü): görünümün yönlü tutarlarından (ALIM: Payable döviz / LineExtension TL, SATIM: tersi; satımda
    // TaxExclusive = Payable). Nominal kur değil, gerçek tutarların oranı: TL'si yuvarlanmış fişte (5 × 43,5 = 217,5 → 218)
    // nominal kur hesap kuralını geçemez. 2.0'da ICE'ye Tutar_Bilgileri.TL_Karsilik_Kuru olarak gider; Kur_Bilgisi'ne
    // görünen TL kuru yazılır (ice.edoviz.ts, ICE TEST 23.11.2026).
    const hesapKuru = payable > 0 && lineExt > 0 ? Math.round((lineExt / payable) * 1e6) / 1e6 : 0;
    // K4 uyruk: fişin F8 Uyruk alanı (görünüm NationalityID). Boşsa yalnız Türk vatandaşı TCKN'si (99 ile başlamayan
    // 11 hane) TR sayılır; yabancı kimlik no'lu müşteride tahmin edilmez, 2.0 ön kontrolü gönderimi durdurur (edovizMusteri).
    const uyruk = mk.uyruk;
    // K2 ödeme yöntemleri: fişte banka hesabı seçiliyse TL tarafı havale/EFT, değilse nakit; döviz tarafı nakit.
    // Alımda müşteri döviz verir (döviz tarafı), büro TL öder; satımda müşteri TL öder, büro döviz verir.
    const tlTarafi = Number(b.FIS_BANKA_HESABI_ID) > 0 ? "EFTHAVALE" : "NAKIT";
    const musteriYontemi = fisTipi === 1 ? tlTarafi : "NAKIT";
    const buroYontemi = fisTipi === 1 ? "NAKIT" : tlTarafi;
    // K8 e-Belge Not: F8 Detay'da yazılan serbest not ICE'ye Notlar olarak gider (her iki sürümde).
    const eBelgeNot = temiz(b.FIS_E_BELGE_NOT).replace(/\s+/g, " ");
    // K12 USD karşılık kuru (2.0; GİB PricingExchangeRate "USD karşılığı"): döviz kuru ÷ fişin USD gişe kuru (TODVZ_FIS.GISE_USD_KURU,
    // gerçek veride her fişte dolu); USD belgede 1. ICE send_edoviz bu alan yokken belgeyi kaydedemiyor (ICE TEST 23.11.2026, V2).
    // Sağlayıcının görünümündeki PricingExchangeRate USD dışında kullanılamaz; 1.0 gövdesi eskisi gibi dolarKarsilikKuru'yu kullanır.
    // Önizleme PDF'i (belgeVeri.ts) aynı fonksiyonla hesaplar.
    const giseUsd = sayi(b.FIS_GISE_USD_KURU) ?? 0;
    const usdKuru = usdKarsilikKuru(dovizKodu, tlKarsilikKuru, giseUsd);
    // K9 şahıs müessese (11 haneli TCKN): GİB v1.3 "AccountingSupplierParty/Party altında TCKN varsa Person alanı zorunludur"
    // (ICE TEST, 23.11.2026, Lidya hesabı). Firma tablosunda yalnız unvan var; fatura akışıyla aynı kural
    // (ebelge.service goncericiTamamla): unvanın son kelimesi soyad, öncesi ad.
    let muesseseAd;
    let muesseseSoyad;
    if (/^\d{11}$/.test(yetkiliVkn)) {
        const parcalar = temiz(b.Supplier_PartyName).split(/\s+/).filter(Boolean);
        if (parcalar.length > 1) {
            muesseseSoyad = parcalar.pop();
            muesseseAd = parcalar.join(" ");
        }
    }
    const paraAdi = temiz(b.PARA_ADI);
    const notListesi = [];
    if (isKiymetliMaden && paraAdi)
        notListesi.push(paraAdi);
    if (eBelgeNot && !notListesi.includes(eBelgeNot))
        notListesi.push(eBelgeNot);
    return {
        belgeNo,
        uuid: kaynakEttn || temiz(b.UUID) || randomUUID(),
        profileId: isKiymetliMaden ? "EKIYMETLIMADENBELGE" : (temiz(b.ProfileId) || "TEMELDOVIZ"),
        // ICE'nin kabul ettiği belge tipi kodları yalnızca DOVIZALIMBELGESI ve
        // DOVIZSATIMBELGESI (dokuman.iceteknoloji.com.tr, send_edoviz_basic
        // parametreleri). Görünümdeki "DOVIZALIM" değeri ICE'de eşleşmeyip null
        // referans hatasına yol açıyordu; bu yüzden kod, fişin kendi tipinden
        // türetilir. FIS_TIPI=1 satış (DIS/YSS serisi), diğerleri alış (DIA/YAB).
        creditNoteTypeCode: Number(b.FIS_TIPI) === 1 ? "DOVIZSATIMBELGESI" : "DOVIZALIMBELGESI",
        duzenlemeTarihi: isoTarih(b.IssueDate || b.TARIH, "Düzenleme tarihi"),
        duzenlemeSaati: isoTarih(b.IssueTime || b.TARIH, "Düzenleme saati"),
        notlar: notListesi,
        vezne: temiz(b.VEZNE_KODU) || undefined,
        paraAdi: paraAdi || undefined,
        yetkiliMuessese: {
            vknTckn: yetkiliVkn,
            unvan: temiz(b.Supplier_PartyName),
            ad: muesseseAd,
            soyad: muesseseSoyad,
            adres: temiz(b.Supplier_StreetName),
            ulke: temiz(b.Supplier_CountryName),
            sehir: temiz(b.Supplier_CityName),
            ilce: temiz(b.Supplier_CitySubdivisionName),
            vergiDairesi: temiz(b.Supplier_TaxSchemeName),
            telefon: temiz(b.Supplier_Telephone),
            eposta: temiz(b.Supplier_EMail),
            ticaretSicilNo: temiz(b.TICARET_SICIL_NO),
        },
        musteri: {
            vknTckn: musteriVkn,
            pasaportNo: pasaport,
            musteriTuru,
            unvan: mk.unvan,
            ad: mk.ad,
            soyad: mk.soyad,
            adres: mk.adres,
            ulke: mk.ulke,
            sehir: mk.sehir,
            ilce: mk.ilce,
            vergiDairesi: temiz(b.Customer_TaxSchemeName),
            telefon: temiz(b.Customer_Telephone),
            eposta: temiz(b.Customer_ElectronicMail),
            uyruk,
        },
        alisSatis: {
            dovizKodu,
            dolarKarsilikKuru,
            tlKarsilikKuru,
            vergiOrani,
            vergiTutari,
            vergiMatrah,
            dovizMiktar: miktar,
        },
        // 1.0: döviz alım/satımı vezneden nakit yapılır; bedel işlem anında ödenir. 2.0: iki tarafın yöntemi (K2).
        odeme: {
            yontemi: 'NAKIT',
            sonOdemeTarihi: isoTarih(b.IssueDate || b.TARIH, 'Son ödeme tarihi'),
            yetkiliMuesseseDosyaNo: dosyaNo,
            musteriYontemi,
            buroYontemi,
        },
        // Her iki türde gönderilir; türü yukarıda fişin istatistik tanımıyla doğrulandı.
        istatistikNo,
        ekBilgiler,
        komisyon: sayi(b.KOMISYON) === undefined ? undefined : {
            vergiHaric: sayi(b.KOMISYON),
            vergi: sayi(b.BMV),
            dahilToplam: (sayi(b.KOMISYON) ?? 0) + (sayi(b.BMV) ?? 0),
        },
        tutar: {
            miktar,
            kod: dovizKodu,
            tlKarsilikKuru,
            dolarKarsilikKuru,
            safAltinKarsiligi: sayi(b.SAF_ALTIN_KARSILIGI) ?? 0,
            // Döviz alım/satımında vergi BSMV'dir (GİB vergi kodu 0021). Görünüm kod
            // taşıyorsa o kullanılır; alımda oran ve tutar sıfır olsa da kod gönderilir,
            // çünkü ICE vergi kodunu tabloda arıyor ve boş/eksik kodda null referans veriyor.
            vergiAdi: temiz(b.TaxTypeName || b.VERGI_ADI) || "BSMV",
            vergiKodu: temiz(b.TaxTypeCode || b.VERGI_KODU) || "0021",
            hesapKuru,
            usdKuru,
            lineExtensionAmount: lineExt,
            taxExclusiveAmount: taxExcl,
            taxInclusiveAmount: taxIncl,
            payableAmount: payable,
            vergiOrani,
            vergiMatrahi: vergiMatrah,
            vergiTutari,
        },
        // ERP tutarları zaten hesaplanmış; ICE yeniden hesaplayıp fişten sapmasın.
        tutarHesaplanmasin: true,
    };
}
