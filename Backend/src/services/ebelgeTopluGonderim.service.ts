import { ApiError } from "../utils/ApiError.js";
import { logger } from "../utils/logger.js";
import { DbContext, EbelgeSqlRepository } from "../models/ebelgeSql.repository.js";
import { EbelgeKaynakRepository, KaynakKimlik, kaynakAnahtar } from "../models/ebelgeKaynak.repository.js";
import { EbelgeKaynakService } from "./ebelgeKaynak.service.js";
import { kaynakSiraDenetle } from "./ebelgeKaynakSira.js";
import { EbelgeKuyrukService } from "./ebelgeKuyruk.service.js";
import { belgeBaglaminda, topluBaglamda, type TopluBelge } from "./ebelgeTopluBaglam.js";

/**
 * Kaynak'tan toplu e-Belge gönderimi (docs/EBELGE_SIRA_VE_HIZ.md S3).
 *
 * Ön yüzün belge belge yaptığı "hazırla → gönder" döngüsü sunucuda, tek istekte:
 *  1. Hazırlama (doğrulama) en çok HAZIRLA_ESZAMANLI belge birlikte. Son belge no / GİB mükellef / kontör okumaları toplu
 *     bağlamda bir kez sorulur (ebelgeTopluBaglam.ts); hazırlamada doğrulanan XML gönderimde aynen kullanılır.
 *  2. Gönderim seri (+ yıl) gruplarında, grup içinde numara sırasıyla ve birer birer: bir belgenin entegratör sonucu kesinleşmeden
 *     (gönderildi / reddedildi / sonuç alınamadı) aynı serinin sonraki belgesine numara kilidi (giden kaydı) yazılmaz
 *     (docs/EBELGE_HATADA_DURMA_VE_NUMARA.md D1). Farklı seriler (EFA / EAR / gider …) birlikte gider. Kuyruk kuralları aynı:
 *     belirsiz sonuçta ETTN sorgusu, kör yeniden gönderim yok, açık ret → deneme yok.
 *  3. Sonuç belge başına döner; durulan seriler (`duranSeriler`) ilk gönderilemeyen belge ve sebebiyle ayrıca döner.
 *
 * Güvenlik kuralları tek belgelik uçlarla aynı yoldan geçer (EbelgeKaynakService.hazirla / gonder, iptal ve gayri resmi fiş engeli,
 * hazırlık hatasının kaynak kaydına yazılması — EbelgeController.kaynakHazirla / kaynakGonder ile aynı sıra).
 *
 * Sıra koruması (`siraKorunsun`, varsayılan açık): seride bir belge gönderilemezse — hazırlama hatası, KDV onayı bekliyor, gönderim
 * öncesi ret, entegratörün reddi ya da sonucun alınamaması — o seri orada durur: sonraki numaralar gönderilmez, numaraları harcanmaz.
 * Büyük numara gidince küçüğü bizim sıra denetimimizden (seriSonSira) bir daha geçemez, seride kalıcı boşluk kalırdı. Entegratör art
 * arda ARDISIK_AG_SINIRI belgede sonuç vermezse (zaman aşımı / belirsiz) öteki serilerin kalanı da başlatılmaz.
 */

export const TOPLU_EN_FAZLA = 500;
const HAZIRLA_ESZAMANLI = 6;
/** Aynı anda gönderilen seri grubu (seri içinde belgeler birer birer) */
const GRUP_ESZAMANLI = 2;
const ARDISIK_AG_SINIRI = 3;
/** Entegratör sonucu henüz kesinleşmemiş giden durumları (zaman aşımı / belirsiz / ulaşılamadı → yeniden sırada) */
const SONUCSUZ = ["BELIRSIZ", "KUYRUKTA", "GONDERILIYOR"];

/** listeNo: listedeki belge no — yalnız sıralama için (hazırlaması geçmeyen belge serisindeki yerinde kalır); kimliğe girmez */
export type TopluGirdi = KaynakKimlik & { kdvSifir?: boolean; listeNo?: string };

export type TopluDurum = "GONDERILDI" | "KUYRUKTA" | "HATA" | "ONAY_GEREKLI" | "BEKLETILDI" | "DURDURULDU" | "IPTAL" | "IPTAL_EDILIYOR";

export interface TopluSatirSonucu {
  evrakTuru: number;
  belgeId: number;
  belgeTuru: number;
  belgeNo: string | null;
  uuid: string | null;
  durum: TopluDurum;
  mesaj: string;
  /** Hazırlama sonucu (ONAY_GEREKLI'de KDV uyarısı; kdvSifir: true ile yeniden gönderilir) */
  uyari?: string;
  /** Sonucun çıktığı adım */
  asama: "HAZIRLA" | "GONDER" | "ICE";
}

/** Seride durulan yer (D1): ilk gönderilemeyen belge, sebebi ve sıra korunarak gönderilmeyen belge sayısı */
export interface SeriDurmasi {
  /** Seri + yıl öneki (EAR2026); numarası olmayan belgede null */
  seri: string | null;
  belgeNo: string | null;
  sebep: string;
  asama: TopluSatirSonucu["asama"];
  /** Entegratörden sonuç alınamadı (reddedilmedi; sonuç giden kutusunda kesinleşir) */
  belirsiz: boolean;
  bekletilen: number;
}

export interface TopluSonuc {
  toplam: number;
  sureMs: number;
  ozet: Partial<Record<TopluDurum, number>>;
  sonuclar: TopluSatirSonucu[];
  duranSeriler: SeriDurmasi[];
}

const hataMetni = (e: any) => String(e?.message || e || "İşlem tamamlanamadı.");
const kisalt = (m: string, n = 160) => (m.length > n ? `${m.slice(0, n - 1)}…` : m);
/** Durulan seride sonraki belgenin yazısı */
export const bekletmeMetni = (d: Pick<SeriDurmasi, "belgeNo" | "sebep" | "belirsiz">) =>
  d.belirsiz
    ? `Seride ${d.belgeNo} belgesinin sonucu entegratörden alınamadı; sıra korunarak bu belge gönderilmedi, numarası harcanmadı. Sonuç giden kutusunda kesinleşince yeniden gönderin.`
    : `Seride ${d.belgeNo} gönderilemedi (${kisalt(d.sebep)}); sıra korunarak bu belge gönderilmedi, numarası harcanmadı. Önce ${d.belgeNo} düzeltilip yeniden gönderilmeli.`;

/** Sınırlı eşzamanlılıkla sırayı koruyarak eşler */
const sinirliEsle = async <T, S>(dizi: T[], sinir: number, is: (x: T, i: number) => Promise<S>): Promise<S[]> => {
  const sonuc: S[] = new Array(dizi.length);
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
const siraGrubu = (belgeNo: string | null | undefined, anahtar: string) => {
  const no = String(belgeNo || "").trim().toUpperCase();
  return /^[A-Z0-9]{3}\d{4}/.test(no) ? no.slice(0, 7) : `-${anahtar}`;
};

type Hazirlanan = { girdi: TopluGirdi; anahtar: string; hazir?: any; hata?: any };

export class EbelgeTopluGonderimService {
  /** Tek belgelik hazırla ucunun (EbelgeController.kaynakHazirla) aynısı: engeller, hazırlama, hazırlık hatasının kaydı */
  private static async hazirla(k: KaynakKimlik, kullanici: string, ctx?: DbContext) {
    await EbelgeKaynakRepository.iptalFisEngeli(k, ctx);
    await EbelgeKaynakRepository.gayriResmiEngeli(k, ctx);
    let hazir;
    try {
      hazir = await EbelgeKaynakService.hazirla(k, kullanici, ctx);
    } catch (e: any) {
      if (e instanceof ApiError && (e.statusCode === 400 || e.statusCode === 422)) await EbelgeKaynakRepository.hazirlikHatasi(k, e.message, ctx);
      throw e;
    }
    await EbelgeKaynakRepository.hazirlikHatasiTemizle(k, ctx);
    return hazir;
  }

  /** Tek belgelik gönder ucunun (EbelgeController.kaynakGonder) aynısı — o uca eklenen denetim buraya da eklenmeli */
  private static async gonder(k: KaynakKimlik, hazir: any, kdvSifir: boolean, kullanici: string, ctx?: DbContext) {
    await EbelgeKaynakRepository.iptalFisEngeli(k, ctx);
    await EbelgeKaynakRepository.gayriResmiEngeli(k, ctx);
    // Numara / tarih sırası çakışması ve "önce küçük numara" (S1): seride küçükler bu döngüde önce gittiği için engel kalkar
    await kaynakSiraDenetle(k, ctx);
    return EbelgeKaynakService.gonder(k, hazir.parmakizi, hazir.senaryo, kullanici, ctx, kdvSifir);
  }

  public static async gonderTopluca(
    belgeler: TopluGirdi[],
    kullanici: string,
    ctx?: DbContext,
    secenek: { siraKorunsun?: boolean; onceDuranlar?: { seri: string; belgeNo: string; sebep: string; belirsiz?: boolean }[] } = {}
  ): Promise<TopluSonuc> {
    const bas = Date.now();
    if (belgeler.length > TOPLU_EN_FAZLA) throw ApiError.badRequest(`Bir seferde en çok ${TOPLU_EN_FAZLA} belge gönderilebilir.`);
    const siraKorunsun = secenek.siraKorunsun !== false;
    // Aynı fiş iki kez seçildiyse bir kez işlenir
    const gorulen = new Set<string>();
    const tekil = belgeler.filter((b) => {
      const a = kaynakAnahtar(b);
      if (gorulen.has(a)) return false;
      gorulen.add(a);
      return true;
    });

    return topluBaglamda(async () => {
      // 1) Hazırlama — birlikte (salt okur; numara ayrılmaz, ICE'de belge oluşmaz)
      const hazirlanan: Hazirlanan[] = await sinirliEsle(tekil, HAZIRLA_ESZAMANLI, async (girdi) => {
        const anahtar = kaynakAnahtar(girdi);
        const belge: TopluBelge = { anahtar, sira: "", hazir: Promise.resolve() };
        try {
          return { girdi, anahtar, hazir: await belgeBaglaminda(belge, () => this.hazirla(girdi, kullanici, ctx)) };
        } catch (hata) {
          return { girdi, anahtar, hata };
        }
      });

      // 2) Seri grupları, grup içinde numara sırası (numarası gönderimde verilecek fiş — hazırlamadaki önerisi — sona yakın kalır)
      const gruplar = new Map<string, Hazirlanan[]>();
      // Hazırlaması geçmeyen belgenin numarası listedeki numarasıdır: serisinde yerinde durur, sıra koruması sonrakileri bekletir
      const sirasi = (h: Hazirlanan) => h.hazir?.belgeNo || (h.hata ? h.girdi.listeNo : null) || null;
      for (const h of hazirlanan) {
        const g = siraGrubu(sirasi(h), h.anahtar);
        if (!gruplar.has(g)) gruplar.set(g, []);
        gruplar.get(g)!.push(h);
      }
      for (const liste of gruplar.values()) {
        liste.sort((a, b) => String(sirasi(a) || "~").localeCompare(String(sirasi(b) || "~")));
      }

      const sonuclar = new Map<string, TopluSatirSonucu>();
      const yaz = (h: Hazirlanan, s: Omit<TopluSatirSonucu, "evrakTuru" | "belgeId" | "belgeTuru">) =>
        sonuclar.set(h.anahtar, { evrakTuru: h.girdi.evrakTuru, belgeId: h.girdi.belgeId, belgeTuru: h.girdi.belgeTuru, ...s });
      const duranSeriler: SeriDurmasi[] = [];
      let ardisikAg = 0;
      let durduruldu = false;

      const grupGonder = async ([grup, liste]: [string, Hazirlanan[]]) => {
        // Seride ilk gönderilemeyen belge: sonrakiler gönderilmez (numara kilidi yazılmaz)
        const seri = { durma: null as SeriDurmasi | null };
        // Önceki parçada bu seri durduysa bu parçada da gönderilmez (ön yüz 100'lük parçalarla gönderir)
        const once = siraKorunsun ? secenek.onceDuranlar?.find((d) => d.seri === grup) : undefined;
        if (once) {
          seri.durma = { seri: grup, belgeNo: once.belgeNo, sebep: once.sebep, asama: "ICE", belirsiz: once.belirsiz === true, bekletilen: 0 };
          duranSeriler.push(seri.durma);
        }
        const dur = (no: string | null, sebep: string, asama: SeriDurmasi["asama"], belirsiz = false) => {
          if (!siraKorunsun || seri.durma) return;
          seri.durma = { seri: grup.startsWith("-") ? null : grup, belgeNo: no || "numarasız belge", sebep, asama, belirsiz, bekletilen: 0 };
          duranSeriler.push(seri.durma);
        };
        for (const h of liste) {
          const no = sirasi(h) ? String(sirasi(h)) : null;
          if (h.hata) {
            yaz(h, { belgeNo: no, uuid: null, durum: "HATA", mesaj: hataMetni(h.hata), asama: "HAZIRLA" });
            dur(no, hataMetni(h.hata), "HAZIRLA");
            continue;
          }
          if (seri.durma) {
            seri.durma.bekletilen++;
            yaz(h, { belgeNo: no, uuid: null, durum: "BEKLETILDI", asama: "HAZIRLA", uyari: h.hazir?.uyari, mesaj: bekletmeMetni(seri.durma) });
            continue;
          }
          if (h.hazir?.uyari && h.girdi.kdvSifir !== true) {
            yaz(h, { belgeNo: no, uuid: null, durum: "ONAY_GEREKLI", mesaj: String(h.hazir.uyari), uyari: String(h.hazir.uyari), asama: "HAZIRLA" });
            dur(no, `KDV uyarısı onaylanmadı: ${String(h.hazir.uyari)}`, "HAZIRLA");
            continue;
          }
          if (durduruldu || ardisikAg >= ARDISIK_AG_SINIRI) {
            durduruldu = true;
            yaz(h, { belgeNo: no, uuid: null, durum: "DURDURULDU", asama: "GONDER",
              mesaj: "Entegratör art arda yanıt vermedi; bu belge gönderilmedi, numarası harcanmadı. Biraz sonra yeniden gönderin." });
            continue;
          }

          let coz!: () => void;
          const belge: TopluBelge = { anahtar: h.anahtar, sira: siraGrubu(no, h.anahtar), hazir: new Promise<void>((r) => (coz = r)) };
          try {
            const sonuc: any = await belgeBaglaminda(belge, () => this.gonder(h.girdi, h.hazir, h.girdi.kdvSifir === true, kullanici, ctx));
            // İptal fişi (ardından iptal / iptal kuyruğu) kendi durumunu döner; kuyruğa giren gönderimin sonucu aşağıda okunur
            const d = String(sonuc?.durum || "");
            const durum: TopluDurum = d === "IPTAL" || d === "IPTAL_EDILIYOR" ? d : belge.gonderim ? "KUYRUKTA" : "GONDERILDI";
            yaz(h, { belgeNo: String(sonuc?.belgeNo || no || "") || null, uuid: belge.uuid ?? sonuc?.uuid ?? null, durum,
              mesaj: String(sonuc?.mesaj || "Gönderildi."), asama: "GONDER", uyari: h.hazir?.uyari });
          } catch (e: any) {
            yaz(h, { belgeNo: no, uuid: belge.uuid ?? null, durum: "HATA", mesaj: hataMetni(e), asama: "GONDER" });
            // Kuyruğa girmeden durdu: numara harcanmadı, seri burada durur. Kuyruğa girdiyse sonucu aşağıda beklenir.
            if (!belge.gonderim) dur(no, hataMetni(e), "GONDER");
          } finally {
            coz();
          }
          if (!belge.gonderim) continue;
          // D1: entegratörün sonucu kesinleşmeden serinin sonraki belgesine geçilmez (ret gelirse sonrakilerin numarası harcanmaz)
          await belge.gonderim;
          let g = belge.uuid ? await EbelgeSqlRepository.getGiden(belge.uuid, ctx).catch(() => null) : null;
          let durum = String(g?.gonderimDurumu || "");
          // T3 (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md): sonuç alınamadıysa seri durmadan önce yerinde çözülür — entegratörde ETTN ile
          // aranır, yoksa aynı numara + ETTN ile bir kez daha gönderilir. Çözülemezse seri aşağıda durur, askıdaki belge seriyi tutar (T2)
          if (belge.uuid && SONUCSUZ.includes(durum)) {
            await EbelgeKuyrukService.askidakiniCoz(belge.uuid, ctx);
            g = await EbelgeSqlRepository.getGiden(belge.uuid, ctx).catch(() => null);
            durum = String(g?.gonderimDurumu || "");
          }
          const mesaj = String(g?.ICE_RESPONSE_MESAJ || "").trim();
          const onceki = sonuclar.get(h.anahtar)!;
          const gonderilenNo = onceki.belgeNo ?? no;
          // Entegratörden sonuç alınamadı (zaman aşımı / belirsiz / ulaşılamadı → yeniden sırada): ardışık sayılır
          ardisikAg = SONUCSUZ.includes(durum) || !durum ? ardisikAg + 1 : 0;
          if (durum === "GONDERILDI") sonuclar.set(h.anahtar, { ...onceki, durum: "GONDERILDI", mesaj: mesaj || "Gönderildi.", asama: "ICE" });
          // Belge GİB'e ulaştı, ardından iptali sürüyor ya da kesinleşti: sıra bozulmadı
          else if (["IPTAL", "IPTAL_EDILIYOR", "IPTAL_BELIRSIZ"].includes(durum)) {
            sonuclar.set(h.anahtar, { ...onceki, durum: durum === "IPTAL" ? "IPTAL" : "IPTAL_EDILIYOR", mesaj: mesaj || onceki.mesaj, asama: "ICE" });
          } else if (durum === "HATA") {
            const sebep = mesaj || "Entegratör belgeyi reddetti.";
            sonuclar.set(h.anahtar, { ...onceki, durum: "HATA", mesaj: sebep, asama: "ICE" });
            dur(gonderilenNo, sebep, "ICE");
          } else {
            // Ekranda "Gönderildi" (Q1): sonuç kuyrukta kesinleşir; seri yine de durur
            dur(gonderilenNo, "Entegratörden sonuç alınamadı; belge kontrol ediliyor.", "ICE", true);
          }
        }
      };
      await sinirliEsle([...gruplar.entries()], GRUP_ESZAMANLI, grupGonder);

      const liste = hazirlanan.map((h) => sonuclar.get(h.anahtar)!).filter(Boolean);
      const ozet: TopluSonuc["ozet"] = {};
      for (const s of liste) ozet[s.durum] = (ozet[s.durum] ?? 0) + 1;
      const sureMs = Date.now() - bas;
      logger.info(`e-Belge toplu gönderim: ${liste.length} belge, ${Math.round(sureMs / 1000)} sn — ${JSON.stringify(ozet)}`
        + (duranSeriler.length ? ` — duran seri: ${duranSeriler.map((d) => `${d.belgeNo} (${d.asama}: ${kisalt(d.sebep, 80)})`).join("; ")}` : ""));
      return { toplam: liste.length, sureMs, ozet, sonuclar: liste, duranSeriler };
    });
  }
}
