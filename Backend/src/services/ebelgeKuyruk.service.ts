import { getPoolKey, setDbCredentials } from "../config/mssql.config.js";
import { env } from "../config/env.config.js";
import { logger } from "../utils/logger.js";
import { DbContext, EbelgeSqlRepository } from "../models/ebelgeSql.repository.js";
import { EbelgeKuyrukRepository, KuyrukIslem, KuyrukKaydi } from "../models/ebelgeKuyruk.repository.js";
import { EbelgeKaynakRepository, kaynakKimlikCoz } from "../models/ebelgeKaynak.repository.js";
import { FirmaSqlRepository } from "../models/admin/firmaSql.repository.js";
import { MerkezGirisService } from "./merkezGiris.service.js";
import { kurulumBaglantisiniKaydet, kurulumDbContext } from "./kurulum/kurulumDb.js";
import { IceConnectionConfig } from "./ice/ice.types.js";
import {
  getInvoiceStatusDetail,
  gonderimSatirlari,
  sendDraftDocumentApproval,
  sendInvoice,
} from "./ice/ice.efatura.js";
import {
  EmailBelgeTuru,
  getEarsivRaporStatu,
  sendDocumentEmail,
  sendEarsiv,
  sendEarsivIptal,
} from "./ice/ice.earsiv.js";
import { getDespatchAdviceStatus, irsaliyeGonderimSatirlari, sendDespatchAdvice } from "./ice/ice.irsaliye.js";
import { getGiderPusulasiCikti, sendGiderPusulasi } from "./ice/ice.giderpusulasi.js";
import { cancelMustahsil, sendMustahsil } from "./ice/ice.mustahsil.js";
import {
  EDovizOnKontrolHatasi,
  edovizBelgeDurumu,
  edovizIptalDurumu,
  getEDovizStatus,
  iceYerelZaman,
  sendEDoviz,
  sendEDovizIptal,
} from "./ice/ice.edoviz.js";
import { toBase64 } from "./ice/ubl/invoiceBuilder.js";
import { DestekOlay } from "./destek/destekOlay.js";
import { kopyaKaydet } from "./firmaKlasoru.js";
import { SilmeDuraklama } from "./servis/silmeDuraklama.js";
import { ebelgeGorselleri } from "./belge/ebelgeGorsel.service.js";
import { topluBaglam, type TopluBelge } from "./ebelgeTopluBaglam.js";

/**
 * e-Belge gönderim kuyruğu (docs/EBELGE_KUYRUK_YOL_HARITASI.md).
 *
 * Gönder'e basınca hızlı kontroller yapılır, giden kaydı KUYRUKTA yazılır, iş kuyruğa alınır ve hemen
 * işlenmeye başlar; kullanıcı kısa bir süre (en çok BEKLEME_MS) bekler, sonra "Gönderildi" görür.
 * ICE sonucu kesinleşene kadar bu servis sorar:
 *  - Belirsiz sonuçta ASLA körlemesine yeniden gönderilmez: önce ICE'de ETTN ile belge aranır.
 *    Bulunursa GONDERILDI; bulunamazsa (son denemeden TAZE_DK sonra) aynı XML yeniden gönderilir.
 *    Aynı ETTN + numara ile ikinci belge oluşamaz; ICE tekrar gönderimi reddeder.
 *  - En çok MAKS_DENEME gönderim / SURE_DK dakika; sonra "Gönderilemedi" (HATA).
 *  - ICE'nin açık reddi → deneme yok, HATA.
 */

export type BelgeTuru = "EFatura" | "EArsiv" | "EIrsaliye" | "EGiderPusulasi" | "EMustahsil" | "EDoviz";

/** Kullanıcıya "Gönderildi" gösterilen, arka planda sonucu beklenen durumlar */
export const ASKIDAKI_DURUMLAR = ["KUYRUKTA", "GONDERILIYOR", "BELIRSIZ", "ONAYLANIYOR"];

const MAKS_DENEME = 5;
/** Toplu gönderimde sonucu alınamayan belgeyi entegratörde aramadan önce bekleme (T3): ICE ilk isteği o arada işlemiş olabilir */
const ASKIDA_BEKLEME_MS = 3_000;
const SURE_DK = 35;
const TAZE_DK = 5;
const YETIM_GUN = 2;
const TIK_MS = 30_000;
const SAHIPSIZ_TARAMA_MS = 5 * 60_000;
/** Kuyruk tablosu olmayan ya da hiç bekleyen işi olmayan firma bu aralıkla yoklanır (yeni iş gelince hemen uyanır) */
const BOS_FIRMA_ARALIK_MS = 5 * 60_000;
export const BEKLEME_MS = 15_000;
/**
 * Toplu gönderimde aynı firma + seride ICE'ye aynı anda çıkan gönderim sayısı. Varsayılan 1: aynı serinin belgeleri ICE'ye
 * numara sırasıyla birbiri ardına varır (GİB numara/tarih sırası, docs/EBELGE_SIRA_VE_HIZ.md S1); farklı seriler (EFA / EAR / …)
 * yine paralel gider. 200 belgelik denemede 1 → ~2 dk, 4 → ~1 dk ama ICE'ye varış sırası sapıyor (55/200). ICE e-Fatura'da sıra
 * dışı numarayı kabul ettiği doğrulanırsa EBELGE_SERI_ESZAMANLI=4 ile seri içi paralellik açılır (1–8).
 */
export const SERI_ICI_ESZAMANLI = Math.min(8, Math.max(1, Math.trunc(Number(process.env.EBELGE_SERI_ESZAMANLI)) || 1));

/** FIFO sayılı kapı: en çok `sinir` iş aynı anda; yer isteme sırasıyla verilir */
export class SiraliKapi {
  private aktif = 0;
  private readonly bekleyenler: (() => void)[] = [];
  constructor(private readonly sinir: number) {}
  gir(): Promise<() => void> {
    return new Promise((coz) => {
      const ver = () => {
        this.aktif++;
        let birakildi = false;
        coz(() => {
          if (birakildi) return;
          birakildi = true;
          this.aktif--;
          this.sonraki();
        });
      };
      if (this.aktif < this.sinir && !this.bekleyenler.length) ver();
      else this.bekleyenler.push(ver);
    });
  }
  private sonraki(): void {
    while (this.aktif < this.sinir && this.bekleyenler.length) this.bekleyenler.shift()!();
  }
  get dolu(): number {
    return this.aktif + this.bekleyenler.length;
  }
}

type Varlik = "VAR" | "YOK" | "BILINMIYOR";
type GonderimSonucu = { durum: "GONDERILDI" | "HATA" | "BELIRSIZ"; kod?: string; mesaj: string };

const dogru = (v: unknown) => String(v).toLowerCase() === "true";
const yanlis = (v: unknown) => String(v).toLowerCase() === "false";
const dolu = (v: unknown) => String(v ?? "").trim() !== "";
const ayni = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
const bulunamadiMi = (m: unknown) => /bulunamad|bulunmad|kay[ıi]t yok|mevcut de[ğg]il|not found/i.test(String(m ?? ""));
/** Tekrar gönderimde ICE'nin "bu belge zaten var" cevabı */
const tekrarMi = (m: unknown) => /zaten|daha [öo]nce|mevcut|kay[ıi]tl[ıi]|kullan[ıi]lm[ıi][şs]|already|duplicate/i.test(String(m ?? ""));
const hataMesaji = (e: any) => String(e?.message || e || "bilinmeyen hata").slice(0, 300);
const bekle = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref?.());
/**
 * İş açılalı geçen süre, SQL saatiyle (bkz. KuyrukKaydi.gecenSn). Kuyruğun tarihleri GETDATE'tir, sürücü onları UTC sayıp 3 saat ileri
 * okur: JS saatiyle karşılaştırılırsa yaş eksi çıkar, süre sınırı hiç dolmaz (docs/EBELGE_TOPLU_SIRA_ARASTIRMA.md S2, T1). SQL yaşı
 * yoksa (eski satır biçimi) tarihten.
 */
const isYasiMs = (is: KuyrukKaydi): number => (Number.isFinite(is.gecenSn) ? Number(is.gecenSn) * 1000 : Date.now() - is.olusturma.getTime());
/**
 * Son gönderim denemesinden beri geçen süre (T1): kuyruk satırının SON_GONDERIM'i SQL'den; bu iş hiç denemediyse (sahipsiz kayıt)
 * giden kaydının GONDERIM_TARIHI (sürücüden UTC yazılır, JS saatiyle doğru), o da yoksa giden kaydının yaşı (SQL'den).
 */
const gonderimYasiMs = async (is: KuyrukKaydi, kayit: any, ctx?: DbContext): Promise<number> => {
  if (is.gonderimSn != null && Number.isFinite(is.gonderimSn)) return is.gonderimSn * 1000;
  if (kayit?.GONDERIM_TARIHI) return Date.now() - new Date(kayit.GONDERIM_TARIHI).getTime();
  return ((await EbelgeKuyrukRepository.gidenYasiSn(is.uuid, ctx).catch(() => null)) ?? 0) * 1000;
};

/** ICE mail enum'u */
export const mailBelgeTuru = (belgeTuru: string): EmailBelgeTuru =>
  belgeTuru === "EArsiv"
    ? "EArsiv"
    : belgeTuru === "EFatura"
      ? "EFatura_Giden"
      : belgeTuru === "EIrsaliye"
        ? "EIrsaliye_Giden"
        : belgeTuru === "EGiderPusulasi"
          ? "EGiderPusulasi"
          : "Diger";

/**
 * Tek belgelik gönderim cevabını değerlendirir (eski eşzamanlı akışlarla aynı kural):
 * başarı yalnız tek satır, ETTN ve numara eşleşirse; açık ret success=false ise; gerisi belirsiz.
 */
const degerlendir = (
  sonuc: any,
  satirlar: any[],
  uuid: string,
  belgeNo: string,
  semaKontrol: boolean
): GonderimSonucu => {
  const ilk = satirlar.length === 1 ? satirlar[0] : undefined;
  const basarili =
    dogru(sonuc?.success) &&
    !!ilk &&
    dogru(ilk.success) &&
    (!semaKontrol || (dogru(ilk.shema_is_validate) && dogru(ilk.schematron_is_validate))) &&
    ayni(ilk.ettn, uuid) &&
    ilk.ID === belgeNo;
  const acikRed = yanlis(sonuc?.success) || (!!ilk && yanlis(ilk.success));
  const kod = String(sonuc?.response_code ?? "");
  if (basarili) return { durum: "GONDERILDI", kod, mesaj: String(sonuc?.response_message || "").trim() };
  if (acikRed) {
    return { durum: "HATA", kod, mesaj: String(ilk?.response_message || sonuc?.response_message || "ICE belgeyi reddetti.").trim() };
  }
  return { durum: "BELIRSIZ", kod, mesaj: "ICE cevabı belgeyi kesin olarak doğrulamadı." };
};

interface Adaptor {
  /** ICE metodu (log için) */
  metod: string;
  gonder(config: IceConnectionConfig, kayit: any, veri: any, ctx?: DbContext): Promise<GonderimSonucu>;
  varMi(config: IceConnectionConfig, kayit: any): Promise<Varlik>;
  /** Yeniden gönderim için gereken veri (XML / girdi) elde mi? */
  gonderilebilir(kayit: any, veri: any): boolean;
}

const xmlVar = (kayit: any) => dolu(kayit?.XML_ICERIK);

/** Sorgu hatası "belge yok" diyorsa YOK, diğer hatalarda bilinmiyor */
const hataVarligi = (e: any): Varlik => (bulunamadiMi(e?.message) ? "YOK" : "BILINMIYOR");

/** Gönderici / alıcı bilgisi: kuyruğa yazılan veriden; yoksa (sahipsiz kayıt) ayar ve giden kaydından */
const taraflar = async (kayit: any, veri: any, ctx?: DbContext) => {
  const ayar = veri?.fromVkn ? null : await EbelgeSqlRepository.getAyar(ctx);
  return {
    fromVknTckn: String(veri?.fromVkn || ayar?.firmaVkn || ""),
    fromAlias: String(veri?.fromAlias ?? ayar?.firmaAlias ?? ""),
    toVknTckn: String(veri?.toVkn || kayit.ALICI_VKN || ""),
    toAlias: String(veri?.toAlias || kayit.ALICI_ALIAS || ""),
  };
};

/** Tür başına ICE işlemleri (dışa açık: saf mantık testi sahte ICE ile çalıştırır) */
export const ADAPTORLER: Record<BelgeTuru, Adaptor> = {
  EFatura: {
    metod: "send_invoice",
    gonderilebilir: (k) => xmlVar(k) && dolu(k.ALICI_ALIAS),
    async gonder(config, kayit, veri, ctx) {
      const t = await taraflar(kayit, veri, ctx);
      const sonuc = await sendInvoice(config, { ...t, invoicesBase64: [toBase64(kayit.XML_ICERIK)] });
      return degerlendir(sonuc, gonderimSatirlari(sonuc), kayit.uuid, kayit.belgeNo, true);
    },
    async varMi(config, kayit) {
      try {
        const d = await getInvoiceStatusDetail(config, kayit.uuid);
        if (bulunamadiMi(d?.STATUS_DESCRIPTION) || bulunamadiMi(d?.STATUS)) return "YOK";
        return dolu(d?.STATUS) || dolu(d?.STATUS_CODE) || dolu(d?.STATUS_DESCRIPTION) ? "VAR" : "YOK";
      } catch (e) {
        return hataVarligi(e);
      }
    },
  },
  EArsiv: {
    metod: "send_earsiv",
    gonderilebilir: xmlVar,
    async gonder(config, kayit) {
      const sonuc = await sendEarsiv(config, [toBase64(kayit.XML_ICERIK)]);
      return degerlendir(sonuc, gonderimSatirlari(sonuc), kayit.uuid, kayit.belgeNo, true);
    },
    async varMi(config, kayit) {
      try {
        const r = await getEarsivRaporStatu(config, [kayit.uuid]);
        return r.some((x) => ayni(x.ETTN, kayit.uuid)) ? "VAR" : "YOK";
      } catch (e) {
        return hataVarligi(e);
      }
    },
  },
  EIrsaliye: {
    metod: "send_DespatchAdvice",
    gonderilebilir: (k) => xmlVar(k) && dolu(k.ALICI_ALIAS),
    async gonder(config, kayit, veri, ctx) {
      const t = await taraflar(kayit, veri, ctx);
      const sonuc = await sendDespatchAdvice(config, { ...t, despatchAdvicesBase64: [toBase64(kayit.XML_ICERIK)] });
      return degerlendir(sonuc, irsaliyeGonderimSatirlari(sonuc), kayit.uuid, kayit.belgeNo, false);
    },
    async varMi(config, kayit) {
      try {
        const r = await getDespatchAdviceStatus(config, [kayit.uuid], "OUT");
        const bu = r.filter((x) => ayni(x.ETTN, kayit.uuid) || ayni(x.InstanceIdentifier, kayit.uuid) || ayni(x.ID, kayit.belgeNo));
        return bu.some((x) => dolu(x.Status) || dolu(x.Status_Code)) ? "VAR" : "YOK";
      } catch (e) {
        return hataVarligi(e);
      }
    },
  },
  EGiderPusulasi: {
    metod: "send_egider_pusulasi",
    gonderilebilir: xmlVar,
    async gonder(config, kayit) {
      const sonuc = await sendGiderPusulasi(config, [toBase64(kayit.XML_ICERIK)]);
      return degerlendir(sonuc, gonderimSatirlari(sonuc), kayit.uuid, kayit.belgeNo, false);
    },
    async varMi(config, kayit) {
      try {
        // ICE gider pusulasını fatura olarak saklıyor; HTML GetInvoice_HTML'den gelir. Belge numarasını
        // içeren HTML = belge ICE'de. Boş cevap "yok" demek değil (eski gider çağrısı hep boş dönüyordu):
        // emin olunamayınca yeniden gönderilmez, mali belge çift oluşmasın.
        const c = await getGiderPusulasiCikti(config, kayit.uuid, { html: true });
        if (c.html && dolu(kayit.belgeNo) && c.html.includes(String(kayit.belgeNo))) return "VAR";
        return bulunamadiMi(c.mesaj) ? "YOK" : "BILINMIYOR";
      } catch (e) {
        return hataVarligi(e);
      }
    },
  },
  EMustahsil: {
    metod: "send_emustahsil",
    gonderilebilir: xmlVar,
    async gonder(config, kayit) {
      const sonuc = await sendMustahsil(config, toBase64(kayit.XML_ICERIK));
      return degerlendir(sonuc, gonderimSatirlari(sonuc), kayit.uuid, kayit.belgeNo, true);
    },
    // Giden müstahsil için ETTN sorgusu yok; yeniden gönderimin "zaten var" cevabı sonucu belirler
    async varMi() {
      return "BILINMIYOR";
    },
  },
  EDoviz: {
    metod: "send_edoviz_basic",
    // XML saklanmaz; gönderim girdisi kuyruğa yazılır. Sahipsiz eski kayıt yalnızca sorgulanır.
    gonderilebilir: (_k, veri) => !!veri?.dovizGirdi,
    async gonder(config, kayit, veri, ctx) {
      let sonuc: any;
      try {
        // Firmanın logo / imza / kaşesi gönderim anında eklenir, kuyruğa yazılmaz (docs/EBELGE_LOGO_KASE_YOL_HARITASI.md)
        sonuc = await sendEDoviz(config, { ...veri.dovizGirdi, gorseller: await ebelgeGorselleri(ctx) });
      } catch (e) {
        // 2.0 ön kontrolü (GİB 30.11.2026 kuralları) ICE'ye gitmeden durdurdu: numara yanmadı, sonuç kesin.
        // Diğer hatalar (ağ vb.) eskisi gibi belirsiz sayılsın diye yeniden fırlatılır.
        if (e instanceof EDovizOnKontrolHatasi) return { durum: "HATA", mesaj: `${e.message} Fişi düzeltip yeniden gönderiniz.` };
        throw e;
      }
      const ham = sonuc?.CreditNoteType_responseTypes?.CreditNoteType_responseType;
      const satirlar = Array.isArray(ham) ? ham : ham ? [ham] : [];
      const s = degerlendir(sonuc, satirlar, kayit.uuid, kayit.belgeNo, true);
      // ICE reddettiği belgenin numarasını da kaydeder (docs: ICE e-Döviz kuralları)
      return s.durum === "HATA"
        ? { ...s, mesaj: `${s.mesaj} ICE bu numarayı kaydetti; fişi düzeltip yeni numarayla kesiniz.` }
        : s;
    },
    async varMi(config, kayit) {
      try {
        return (await getEDovizStatus(config, [kayit.uuid])).length ? "VAR" : "YOK";
      } catch (e) {
        return hataVarligi(e);
      }
    },
  },
};

/**
 * e-Arşiv: iptal edilmiş belgeye ikinci iptal "Belge için daha önce iptal işlemi gönderilmiş." döner (R18): belge iptal
 * edilmiş demektir (önceki denemede ya da portaldan). Olmayan numara "…iptal edilebilecek böyle bir fatura bulunamadı." gerçek
 * rettir (R19). Bu yüzden e-Arşiv iptali yeniden göndermek güvenlidir; sonucu sormak için ayrı sorgu gerekmez.
 */
export const earsivZatenIptalMi = (m: unknown) => /daha [öo]nce iptal/i.test(String(m ?? ""));
/** Gönderim retti "Fatura sistemde mevcut olduğundan iptal edildi!" (R20): numara GİB'de iptal edilmiş, belge "zaten var" sayılmaz */
export const iptalEdilmisNumaraMi = (m: unknown) => /iptal edildi/i.test(String(m ?? "")) && /mevcut/i.test(String(m ?? ""));

/**
 * İptal çağrıları: {IPTAL | RED | BELIRSIZ}. İptal tarihi Türkiye yerel saatiyle, bölge eki olmadan gider: ICE günü dizeden
 * okur, `toISOString()` Türkiye'de 00:00–03:00 arası önceki günü verip reddediliyordu (docs/EBELGE_IPTAL_YOL_HARITASI.md R1;
 * e-Arşiv'de de aynı, R16). `tarihIce` verilmişse (çağıranın hesapladığı iptal günü) o gider.
 * e-Fatura / e-İrsaliye / e-Gider'in ICE'de (canlıda) iptal işlemi yok (K10, R26): e-Müstahsil iptaline düşmesin diye reddedilir.
 */
const iptalGonder = async (
  config: IceConnectionConfig,
  kayit: any,
  tarih: Date,
  tarihIce?: string
): Promise<{ durum: "IPTAL" | "RED" | "BELIRSIZ"; mesaj: string }> => {
  try {
    const iceTarih = tarihIce || iceYerelZaman(tarih);
    if (kayit.belgeTuru === "EArsiv") {
      const s = await sendEarsivIptal(config, kayit.belgeNo, iceTarih);
      const mesaj = String(s?.response_message || "").trim();
      if (earsivZatenIptalMi(mesaj)) return { durum: "IPTAL", mesaj: `İptal edildi (${mesaj})` };
      return { durum: dogru(s?.success) ? "IPTAL" : yanlis(s?.success) ? "RED" : "BELIRSIZ", mesaj };
    }
    if (kayit.belgeTuru !== "EDoviz" && kayit.belgeTuru !== "EMustahsil") {
      return { durum: "RED", mesaj: "Bu belge türünün ICE'de iptal işlemi yok." };
    }
    const s =
      kayit.belgeTuru === "EDoviz"
        ? await sendEDovizIptal(config, kayit.belgeNo, iceTarih)
        : await cancelMustahsil(config, kayit.belgeNo, iceTarih);
    return { durum: s.basarili ? "IPTAL" : "RED", mesaj: s.mesaj };
  } catch (e) {
    return { durum: "BELIRSIZ", mesaj: hataMesaji(e) };
  }
};

/** Onay / iptal / e-posta ICE çağrıları (dışa açık: test sahte ICE koyar) */
export const KUYRUK_ICE = {
  iptal: iptalGonder,
  /** e-Döviz belgesinin ICE'deki iptal durumu (ETTN ile): IPTAL / ACIK / YOK; sorgu hatası fırlatır */
  edovizIptalDurumu,
  /** Aynısı + ICE'deki belge numarası (eski programla gönderilmiş belgenin doğrulaması, K15) */
  edovizBelgeDurumu,
  onay: sendDraftDocumentApproval,
  mail: sendDocumentEmail,
};

/**
 * Fişten başlatılan iptal (docs/EBELGE_IPTAL_YOL_HARITASI.md K3): iptal kesinleşince fiş tarafı tamamlanır.
 * doviz → DovizFisIptalService; sarraf / perakende → KuyumFisIptalService (Faz 4.2).
 */
export type FisIptali = { tur: "doviz" | "sarraf" | "perakende"; fisId: number; kullaniciId: number };
/** Gönderimden hemen sonra iptal edilecek belge (gönderilmemiş iptal fiş, K1/K2): IPTAL işinin verisi */
export type ArdindanIptal = { iptalTarihiIce: string; fisIptal?: FisIptali | null };

export class EbelgeKuyrukService {
  /** İşlenecek firma veritabanları. Anahtar: havuz anahtarı (sunucu:port:db) */
  private static baglamlar = new Map<string, { ctx: DbContext; kurulabilir: boolean }>();
  private static calisiyor = false;
  /** Firma başına: bir sonraki yoklama zamanı (boş firma seyrek yoklanır) ve son sahipsiz taraması */
  private static zamanlar = new Map<string, { sonraki: number; sonTarama: number; uyandirildi: boolean }>();
  private static baslatildi = false;

  /** e-Belge isteği gelen firma listeye girer (tablo yoksa kurulabilir: firma e-Belge kullanıyor) */
  public static baglamKaydet(ctx?: DbContext, kurulabilir = true): void {
    if (!ctx?.dbName && !ctx?.dbServer) return;
    const anahtar = getPoolKey(ctx.dbServer, ctx.dbName);
    const eski = this.baglamlar.get(anahtar);
    this.baglamlar.set(anahtar, { ctx: { dbServer: ctx.dbServer, dbName: ctx.dbName }, kurulabilir: kurulabilir || !!eski?.kurulabilir });
    // e-Belge isteği gelen firma bir sonraki turda beklemeden yoklanır
    if (kurulabilir) {
      const z = this.zamanlar.get(anahtar);
      if (z) {
        z.sonraki = 0;
        z.uyandirildi = true;
      }
    }
  }

  /** Sunucu açılışında bir kez: zamanlayıcı + yeniden başlatmada kalan işler için firmaları bul */
  public static baslat(): void {
    if (this.baslatildi) return;
    this.baslatildi = true;
    setInterval(() => void this.tik(), TIK_MS).unref();
    setTimeout(() => void this.firmalariBul(), 10_000).unref();
  }

  private static async firmalariBul(): Promise<void> {
    try {
      if (env.KURULUM_MODU) {
        // Kurulum (exe): tek firma veritabanı .env'deki KURULUM_DB_*; DB_NAME boş olduğu için yeniden başlatmadan sonra
        // bekleyen belgeler biri e-Belge ekranına girene kadar gönderilmiyordu
        kurulumBaglantisiniKaydet();
        this.baglamKaydet(kurulumDbContext(), false);
      } else if (MerkezGirisService.aktifMi()) {
        const firmalar = await FirmaSqlRepository.listele();
        for (const f of firmalar.filter((x) => x.durum === "AKTIF")) {
          try {
            const b = await MerkezGirisService.firmaBaglantisi(f.firmaId);
            setDbCredentials(b.dbServer, b.dbName, b.dbUser, b.dbSifre);
            this.baglamKaydet({ dbServer: b.dbServer, dbName: b.dbName }, false);
          } catch {
            /* bağlantısı eksik firma atlanır */
          }
        }
      } else if (env.DB_NAME) {
        this.baglamKaydet({ dbServer: env.DB_SERVER, dbName: env.DB_NAME }, false);
      }
      logger.info(`e-Belge kuyruğu: ${this.baglamlar.size} firma veritabanı izleniyor.`);
    } catch (e) {
      logger.warn("e-Belge kuyruğu firma listesini alamadı; yalnızca istek gelen firmalar işlenecek:", e);
    }
  }

  private static async tik(): Promise<void> {
    if (this.calisiyor) return;
    this.calisiyor = true;
    try {
      for (const [anahtar, { ctx, kurulabilir }] of [...this.baglamlar.entries()]) {
        const simdi = Date.now();
        let z = this.zamanlar.get(anahtar);
        if (!z) this.zamanlar.set(anahtar, (z = { sonraki: 0, sonTarama: 0, uyandirildi: false }));
        if (simdi < z.sonraki) continue;
        // Veritabanında servis silmesi sürüyor: silinmekte olan fiş GİB'e gitmesin, iş silme bitince sürer (V30)
        if (SilmeDuraklama.suruyorMu(ctx.dbServer, ctx.dbName)) continue;
        z.uyandirildi = false;
        try {
          if (!kurulabilir && !(await EbelgeKuyrukRepository.tabloVarMi(ctx))) {
            if (!z.uyandirildi) z.sonraki = simdi + BOS_FIRMA_ARALIK_MS;
            continue;
          }
          if (simdi - z.sonTarama >= SAHIPSIZ_TARAMA_MS) {
            z.sonTarama = simdi;
            await this.sahipsizleriAl(ctx);
            await EbelgeKuyrukRepository.temizle(ctx);
          }
          const isler = await EbelgeKuyrukRepository.al(5, ctx);
          for (const is of isler) await this.isle(ctx, is);
          // Hiç bekleyen işi kalmayan firma seyrek yoklanır; zamanı gelmemiş iş varsa her tur bakılır
          const bos = !isler.length && !(await EbelgeKuyrukRepository.bekleyenVarMi(ctx));
          // Bu arada baglamKaydet ile uyandırıldıysa uyku kurulmaz
          z.sonraki = bos && !z.uyandirildi ? Date.now() + BOS_FIRMA_ARALIK_MS : 0;
        } catch (e) {
          logger.warn(`e-Belge kuyruğu (${ctx.dbName}) işlenemedi:`, e);
        }
      }
    } finally {
      this.calisiyor = false;
    }
  }

  /** Kuyruk öncesinden kalan / kuyruk satırı yazılamamış askıdaki kayıtlar için iş aç */
  private static async sahipsizleriAl(ctx: DbContext): Promise<void> {
    for (const s of await EbelgeKuyrukRepository.sahipsizler(ctx)) {
      if (!(s.belgeTuru in ADAPTORLER)) continue;
      await EbelgeKuyrukRepository.ekle(
        { uuid: s.uuid, belgeTuru: s.belgeTuru, islem: s.durum === "ONAYLANIYOR" ? "ONAY" : "GONDER", veri: { yetim: true }, kullanici: "kuyruk" },
        ctx
      );
      logger.info(`e-Belge kuyruğu: askıda kalan ${s.belgeTuru} ${s.uuid} (${s.durum}) sonuçlandırılmak üzere alındı.`);
    }
  }

  /**
   * İşi kuyruğa yazar, hemen işlemeye başlar ve en çok `beklemeMs` bekler. Sonuç o sürede çıkmadıysa
   * işlem arka planda sürer; çağıran giden kaydının durumuna bakarak cevap verir.
   */
  public static async kuyrugaAl(
    is: { uuid: string; belgeTuru: BelgeTuru; islem: KuyrukIslem; veri?: any; kullanici: string },
    ctx?: DbContext,
    beklemeMs = BEKLEME_MS
  ): Promise<void> {
    this.baglamKaydet(ctx);
    const toplu = topluBaglam()?.belge;
    if (toplu && is.islem === "GONDER") return this.topluSirayaAl(is, ctx, toplu);
    const id = await EbelgeKuyrukRepository.ekle(is, ctx);
    const isleniyor = (async () => {
      const [alinan] = await EbelgeKuyrukRepository.al(1, ctx, id);
      if (alinan) await this.isle(ctx, alinan);
    })().catch((e) => logger.warn(`e-Belge kuyruğu ${is.islem} ${is.uuid} ilk deneme hatası:`, e));
    if (beklemeMs > 0) await Promise.race([isleniyor, bekle(beklemeMs)]);
  }

  /** Firma + seri başına gönderim kapısı (toplu gönderim) */
  private static seriKapilari = new Map<string, SiraliKapi>();

  /**
   * Toplu gönderimde (docs/EBELGE_SIRA_VE_HIZ.md S3, ebelgeTopluBaglam.ts) iş beklenmeden sıraya alınır. Kurallar tek belgeyle aynı
   * (ilk deneme burada, belirsizde ETTN sorgusu, kör yeniden gönderim yok); farklar:
   *  - İş yazılır yazılmaz sahiplenilir (ISLENIYOR): 30 sn'lik arka plan turu sırası gelmemiş işi alıp öne geçirmesin.
   *  - Aynı firma + seride ICE'ye en çok SERI_ICI_ESZAMANLI gönderim aynı anda çıkar, numara sırasıyla başlar (kapı FIFO).
   *  - ICE'ye, toplu servis bu belgenin gönder çağrısını bitirmeden çıkılmaz (`hazir`): kaynak kaydına önce "Gönderildi",
   *    sonra kuyruğun kesin sonucu yazılsın, ters sırada ezilmesin.
   * `belge.gonderim` iş bitince (sonuç ya da belirsizlik kesinleşince) çözülür; hata fırlatmaz.
   */
  private static async topluSirayaAl(
    is: { uuid: string; belgeTuru: BelgeTuru; islem: KuyrukIslem; veri?: any; kullanici: string },
    ctx: DbContext | undefined,
    belge: TopluBelge
  ): Promise<void> {
    const id = await EbelgeKuyrukRepository.ekle(is, ctx);
    const [alinan] = await EbelgeKuyrukRepository.al(1, ctx, id);
    const anahtar = `${getPoolKey(ctx?.dbServer, ctx?.dbName)}|${belge.sira}`;
    let kapi = this.seriKapilari.get(anahtar);
    if (!kapi) this.seriKapilari.set(anahtar, (kapi = new SiraliKapi(SERI_ICI_ESZAMANLI)));
    // Sıra yeri burada (eşzamanlı değil, çağrı sırasıyla) ayrılır: toplu servis seride belgeleri numara sırasıyla getirir
    const yer = kapi.gir();
    belge.uuid = is.uuid;
    belge.gonderim = (async () => {
      const birak = await yer;
      try {
        await belge.hazir;
        // Sahiplenme olmadıysa (beklenmez) iş BEKLIYOR kalır, arka plan turu işler
        if (alinan) await this.isle(ctx, alinan);
      } finally {
        birak();
      }
    })().catch((e) => {
      logger.warn(`e-Belge kuyruğu (toplu) ${is.uuid} ilk deneme hatası:`, e);
    });
  }

  private static async isle(ctx: DbContext | undefined, is: KuyrukKaydi): Promise<void> {
    try {
      if (is.islem === "GONDER") await this.gonderIsle(ctx, is);
      else if (is.islem === "ONAY") await this.onayIsle(ctx, is);
      else if (is.islem === "IPTAL") await this.iptalIsle(ctx, is);
      else if (is.islem === "MAIL") await this.mailIsle(ctx, is);
      else await EbelgeKuyrukRepository.bitir(is.id, "BASARISIZ", "Bilinmeyen işlem", ctx);
    } catch (e) {
      // Beklenmeyen hata (DB, ayar okunamadı…): iş kaybolmasın, sonra tekrar denensin
      logger.warn(`e-Belge kuyruğu ${is.islem} ${is.uuid} işlenemedi:`, e);
      await EbelgeKuyrukRepository.ertele(is.id, 120, hataMesaji(e), ctx).catch(() => undefined);
    }
  }

  /** Giden durumunu değiştirir; başka bir işlem önce davrandıysa false */
  private static async gecir(
    ctx: DbContext | undefined,
    kayit: any,
    beklenen: string,
    durum: string,
    sonuc: { mesaj?: string; kod?: string; kullanici?: string; iptalTarihi?: Date } = {}
  ): Promise<boolean> {
    try {
      await EbelgeSqlRepository.earsivDurumGecir(kayit.uuid, beklenen, durum, sonuc, ctx, kayit.belgeTuru);
      return true;
    } catch (e: any) {
      if (e?.statusCode === 409) return false;
      throw e;
    }
  }

  private static async kaynakYaz(ctx: DbContext | undefined, kayit: any, durum: string, mesaj: string) {
    const k = kaynakKimlikCoz(String(kayit.KAYNAK_FIS_ID || "").trim());
    if (k) await EbelgeKaynakRepository.sonuc(k, durum, mesaj, ctx).catch(() => undefined);
  }

  /** Gönderim kesin sonucu: giden + kaynak + iş kaydı */
  private static async sonuclandir(
    ctx: DbContext | undefined,
    is: KuyrukKaydi,
    kayit: any,
    beklenen: string,
    sonuc: { durum: "GONDERILDI" | "HATA"; mesaj: string; kod?: string }
  ): Promise<void> {
    const mesaj = sonuc.mesaj || (sonuc.durum === "GONDERILDI" ? "Gönderildi." : "Gönderilemedi.");
    const oldu = await this.gecir(ctx, kayit, beklenen, sonuc.durum, { mesaj, kod: sonuc.kod });
    await EbelgeKuyrukRepository.bitir(is.id, sonuc.durum === "GONDERILDI" ? "TAMAM" : "BASARISIZ", oldu ? mesaj : "Durum başka işlemle değişti.", ctx);
    if (!oldu) return;
    if (sonuc.durum === "HATA") DestekOlay.ebelgeHatasi(ctx, kayit, mesaj); // K14: firmanın ziline ve admin listesine düşer
    await this.kaynakYaz(ctx, kayit, sonuc.durum, mesaj);
    if (sonuc.durum === "GONDERILDI") {
      // Gönderilen XML'in kopyası firma klasörüne (docs/FIRMA_OZEL_AYARLAR_YOL_HARITASI.md, K8)
      if (xmlVar(kayit)) void kopyaKaydet(ctx, "eBelge", `${kayit.belgeTuru}_${kayit.belgeNo}_${kayit.uuid}.xml`, String(kayit.XML_ICERIK));
      await EbelgeKuyrukRepository.bekleyenleriOne(kayit.uuid, "MAIL", ctx);
      // Gönderilmemiş iptal fiş (docs/EBELGE_IPTAL_YOL_HARITASI.md K1/K2; Perakende e-Arşiv K23): belge gider gitmez iptal
      // edilir. ICE iptali gönderimden hemen sonra kabul ediyor (R3, R15); iptal aynı akışta işlenir ki kullanıcı ikisinin
      // sonucunu birlikte görsün.
      const ardindan = is.veri?.ardindanIptal as ArdindanIptal | undefined;
      if ((kayit.belgeTuru === "EDoviz" || kayit.belgeTuru === "EArsiv") && ardindan?.iptalTarihiIce) await this.ardindanIptalEt(ctx, is, kayit, ardindan);
    }
  }

  /** Gönderilen belgenin iptalini kuyruğa alır ve hemen işler (giden GONDERILDI → IPTAL_EDILIYOR → IPTAL / GONDERILDI) */
  private static async ardindanIptalEt(ctx: DbContext | undefined, is: KuyrukKaydi, kayit: any, ardindan: ArdindanIptal): Promise<void> {
    if (!(await this.gecir(ctx, kayit, "GONDERILDI", "IPTAL_EDILIYOR", { mesaj: "İptal ediliyor." }))) return;
    const id = await EbelgeKuyrukRepository.ekle(
      {
        uuid: kayit.uuid,
        belgeTuru: kayit.belgeTuru,
        islem: "IPTAL",
        kullanici: is.kullanici,
        veri: { iptalTarihi: new Date().toISOString(), iptalTarihiIce: ardindan.iptalTarihiIce, fisIptal: ardindan.fisIptal ?? null },
      },
      ctx
    );
    const [alinan] = await EbelgeKuyrukRepository.al(1, ctx, id);
    if (alinan) await this.isle(ctx, alinan);
  }

  /**
   * İptal kesinleşti (giden IPTAL): kaynak kaydına yazılır (e-Arşiv'de de; önceden yalnız e-Döviz'de yazılıyordu, fiş
   * "Gönderildi" kalıyordu — K6), fişten başlatılmışsa fiş iptali tamamlanır (önce ICE sonra fiş, K3). Fiş tarafı ayrı
   * modülde; döngüsel bağımlılık olmasın diye çalışma anında yüklenir.
   */
  private static async iptalKesinlesti(ctx: DbContext | undefined, is: KuyrukKaydi, kayit: any, mesaj: string): Promise<void> {
    await this.kaynakYaz(ctx, kayit, "IPTAL", mesaj);
    const f = is.veri?.fisIptal as FisIptali | null | undefined;
    if (!f?.fisId) return;
    const fisAdi = f.tur === "doviz" ? "döviz fişi" : f.tur === "sarraf" ? "sarraf fişi" : "perakende fişi";
    // Beklenmez: fişten başlatılan iptalde ekran isteği fiş kilidini tutarak bu işin bitmesini bekliyor; burada
    // beklenirse ikisi birbirini BEKLEME_MS kadar bekletir. Ekran yetişirse fişi kendisi iptal eder, bu çağrı boşa döner.
    void (async () => {
      try {
        if (f.tur === "doviz") {
          const { DovizFisIptalService } = await import("./dovizFisIptal.service.js");
          await DovizFisIptalService.kuyrukSonrasi(ctx, f);
        } else {
          const { KuyumFisIptalService } = await import("./kuyumFisIptal.service.js");
          await KuyumFisIptalService.kuyrukSonrasi(ctx, f);
        }
      } catch (e) {
        logger.warn(`e-Belge ${kayit.belgeNo} iptal edildi ama ${fisAdi} ${f.fisId} iptal edilemedi:`, e);
        DestekOlay.ebelgeHatasi(ctx, kayit, `Belge GİB'de iptal edildi ama ${fisAdi} programda iptal edilemedi: ${hataMesaji(e)} Fişi açıp yeniden İptal Et'e basın.`);
      }
    })();
  }

  private static async gonderIsle(ctx: DbContext | undefined, is: KuyrukKaydi): Promise<void> {
    const kayit = await EbelgeSqlRepository.getGiden(is.uuid, ctx);
    if (!kayit) return EbelgeKuyrukRepository.bitir(is.id, "BASARISIZ", "Giden kaydı bulunamadı.", ctx);
    const durum = String(kayit.gonderimDurumu);
    if (!["KUYRUKTA", "GONDERILIYOR", "BELIRSIZ"].includes(durum)) {
      return EbelgeKuyrukRepository.bitir(is.id, "TAMAM", `Belge zaten ${durum}.`, ctx);
    }
    const a = ADAPTORLER[kayit.belgeTuru as BelgeTuru];
    if (!a) return EbelgeKuyrukRepository.bitir(is.id, "BASARISIZ", `Desteklenmeyen tür: ${kayit.belgeTuru}`, ctx);
    const config = await EbelgeSqlRepository.getConnectionConfig(ctx);

    // İlk gönderim
    if (durum === "KUYRUKTA") {
      if (!(await this.gecir(ctx, kayit, "KUYRUKTA", "GONDERILIYOR", { mesaj: "Gönderiliyor." }))) {
        return EbelgeKuyrukRepository.bitir(is.id, "TAMAM", "Durum başka işlemle değişti.", ctx);
      }
      return this.gonderVeSonuclandir(ctx, is, kayit, a, config);
    }

    // Önceki deneme belirsiz kaldı ya da süreç yarıda kesildi: önce ICE'de ara
    const varlik = await a.varMi(config, kayit);
    if (varlik === "VAR") {
      return this.sonuclandir(ctx, is, kayit, durum, { durum: "GONDERILDI", mesaj: "Gönderildi (ICE kaydı doğrulandı)." });
    }

    // Yaşlar SQL saatiyle (T1): taze mi, süre doldu mu, yetim kayıt eski mi
    const gonderimYasi = await gonderimYasiMs(is, kayit, ctx);
    const tazeMi = gonderimYasi < TAZE_DK * 60_000;
    const kayitYasi = is.veri?.yetim ? ((await EbelgeKuyrukRepository.gidenYasiSn(is.uuid, ctx).catch(() => null)) ?? 0) * 1000 : 0;
    const suresiDoldu = is.deneme >= MAKS_DENEME || isYasiMs(is) > SURE_DK * 60_000;
    // Müstahsilde ETTN sorgusu yok: bilinmiyor = yeniden gönderip cevaba bak
    const yok = varlik === "YOK" || (varlik === "BILINMIYOR" && kayit.belgeTuru === "EMustahsil");
    const gonderilebilir =
      yok && !tazeMi && !suresiDoldu && a.gonderilebilir(kayit, is.veri) && !(is.veri?.yetim && kayitYasi > YETIM_GUN * 86_400_000);

    if (gonderilebilir) {
      if (!(await this.gecir(ctx, kayit, durum, "GONDERILIYOR", { mesaj: "Yeniden gönderiliyor." }))) {
        return EbelgeKuyrukRepository.bitir(is.id, "TAMAM", "Durum başka işlemle değişti.", ctx);
      }
      return this.gonderVeSonuclandir(ctx, is, kayit, a, config);
    }

    if (suresiDoldu || (varlik === "YOK" && !a.gonderilebilir(kayit, is.veri) && !tazeMi)) {
      const mesaj =
        varlik === "BILINMIYOR"
          ? "Gönderilemedi: ICE'den sonuç alınamadı. Belgeyi ICE portalinde ETTN ile kontrol ediniz."
          : "Gönderilemedi: belge ICE'ye ulaşmadı. Aynı numara ICE'de kayıtlı kalmış olabilir; yeni numarayla kesiniz.";
      return this.sonuclandir(ctx, is, kayit, durum, { durum: "HATA", mesaj });
    }
    await EbelgeKuyrukRepository.ertele(is.id, tazeMi ? 120 : 180, `ICE kaydı: ${varlik}`, ctx);
  }

  private static async gonderVeSonuclandir(
    ctx: DbContext | undefined,
    is: KuyrukKaydi,
    kayit: any,
    a: Adaptor,
    config: IceConnectionConfig
  ): Promise<void> {
    const deneme = await EbelgeKuyrukRepository.denemeYaz(is.id, ctx);
    let sonuc: GonderimSonucu;
    try {
      sonuc = await a.gonder(config, kayit, is.veri, ctx);
    } catch (e) {
      sonuc = { durum: "BELIRSIZ", mesaj: `ICE cevabı alınamadı: ${hataMesaji(e)}` };
    }

    // Tekrar gönderimde ret, ilk denemenin ulaştığını gösterebilir ("zaten var"): ICE'de ara. "Fatura sistemde mevcut
    // olduğundan iptal edildi!" (R20) ise numara GİB'de iptal edilmiş belgeye ait: gönderildi de belirsiz de sayılmaz.
    if (sonuc.durum === "HATA" && iptalEdilmisNumaraMi(sonuc.mesaj)) {
      sonuc = { ...sonuc, mesaj: `${sonuc.mesaj} Bu numara GİB'de iptal edilmiş bir belgeye ait; yeniden gönderilemez.` };
    } else if (sonuc.durum === "HATA" && deneme > 1) {
      const varlik = await a.varMi(config, kayit);
      if (varlik === "VAR" || (varlik === "BILINMIYOR" && kayit.belgeTuru === "EMustahsil" && tekrarMi(sonuc.mesaj))) {
        sonuc = { durum: "GONDERILDI", mesaj: "Gönderildi (ICE kaydı doğrulandı)." };
      } else if (varlik === "BILINMIYOR" && tekrarMi(sonuc.mesaj)) {
        sonuc = { durum: "BELIRSIZ", mesaj: sonuc.mesaj };
      }
    }

    await EbelgeSqlRepository.writeLog(
      {
        metod: a.metod,
        yon: "GIDEN",
        basarili: sonuc.durum === "GONDERILDI",
        kullanici: is.kullanici,
        ilgiliUuid: kayit.uuid,
        istekOzet: `kuyruk deneme=${deneme} belgeNo=${kayit.belgeNo}`,
        cevapOzet: `durum=${sonuc.durum} ${sonuc.mesaj}`.slice(0, 1000),
      },
      ctx
    ).catch(() => undefined);

    if (sonuc.durum === "BELIRSIZ") {
      await this.gecir(ctx, kayit, "GONDERILIYOR", "BELIRSIZ", { mesaj: "Gönderim sonucu kontrol ediliyor.", kod: sonuc.kod });
      await EbelgeKuyrukRepository.ertele(is.id, 120, sonuc.mesaj, ctx);
      return;
    }
    await this.sonuclandir(ctx, is, kayit, "GONDERILIYOR", { durum: sonuc.durum, mesaj: sonuc.mesaj, kod: sonuc.kod });
  }

  /**
   * Toplu gönderimde sonucu alınamamış belgeyi yerinde çözer (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md T3). Hiç yola çıkmamışsa
   * (KUYRUKTA: işi sahiplenilemedi ya da ilk denemede ayar okunamadı) işi alıp olağan akışla gönderir. Yola çıkmışsa kısa beklemeden sonra
   * entegratörde ETTN ile arar; VAR → gönderildi; YOK → aynı numara + aynı ETTN ile hemen bir kez yeniden gönderir. ICE aynı ETTN'ye
   * ikinci belge açmaz: ilk deneme ulaşmışsa "zaten var" cevabında gonderVeSonuclandir yeniden arar ve gönderildi sayar. Sonuç yine
   * yoksa iş kuyruğun olağan zamanına döner, seri T2 ile durur. Kuyruğun "son denemeden 5 dk geçmeden yeniden gönderme" beklemesi
   * (TAZE_DK) burada yok: toplu gönderim belgenin sonucunu beklemeden serinin sonrakine geçmez. Hata fırlatmaz.
   */
  public static async askidakiniCoz(uuid: string, ctx?: DbContext, beklemeMs = ASKIDA_BEKLEME_MS): Promise<void> {
    let is: KuyrukKaydi | null = null;
    try {
      const ilk = await EbelgeSqlRepository.getGiden(uuid, ctx);
      if (!ilk || !["KUYRUKTA", "GONDERILIYOR", "BELIRSIZ"].includes(String(ilk.gonderimDurumu))) return;
      const a = ADAPTORLER[ilk.belgeTuru as BelgeTuru];
      if (!a) return;
      const config = await EbelgeSqlRepository.getConnectionConfig(ctx);
      if (beklemeMs > 0 && String(ilk.gonderimDurumu) !== "KUYRUKTA") await bekle(beklemeMs);
      // Arka plan turu ya da başka süreç işi tuttuysa o çözer
      is = await EbelgeKuyrukRepository.uuidIsiniAl(uuid, ctx);
      if (!is) return;
      const kayit = await EbelgeSqlRepository.getGiden(uuid, ctx);
      const durum = String(kayit?.gonderimDurumu ?? "");
      // Hiç yola çıkmamış (KUYRUKTA) ya da beklerken durumu değişmiş belge: olağan iş akışı (ilk gönderim / iş kapanır)
      if (!kayit || !["GONDERILIYOR", "BELIRSIZ"].includes(durum)) return await this.isle(ctx, is);
      const varlik = await a.varMi(config, kayit);
      if (varlik === "VAR") {
        return await this.sonuclandir(ctx, is, kayit, durum, { durum: "GONDERILDI", mesaj: "Gönderildi (entegratör kaydı doğrulandı)." });
      }
      // ICE'de müstahsilin ETTN sorgusu yok: bilinmiyor = yeniden gönderip cevaba bak (gonderIsle ile aynı)
      const yok = varlik === "YOK" || (varlik === "BILINMIYOR" && kayit.belgeTuru === "EMustahsil");
      if (yok && is.deneme < MAKS_DENEME && a.gonderilebilir(kayit, is.veri)) {
        if (!(await this.gecir(ctx, kayit, durum, "GONDERILIYOR", { mesaj: "Yeniden gönderiliyor." }))) {
          return await EbelgeKuyrukRepository.bitir(is.id, "TAMAM", "Durum başka işlemle değişti.", ctx);
        }
        logger.info(`e-Belge ${kayit.belgeNo}: toplu gönderimde sonuç alınamadı, entegratörde yok; aynı numara + ETTN ile yeniden gönderiliyor (T3).`);
        return await this.gonderVeSonuclandir(ctx, is, kayit, a, config);
      }
      await EbelgeKuyrukRepository.ertele(is.id, 120, `Entegratör kaydı: ${varlik}`, ctx);
    } catch (e) {
      logger.warn(`e-Belge ${uuid}: askıdaki belge yerinde çözülemedi (T3):`, e);
      if (is) await EbelgeKuyrukRepository.ertele(is.id, 120, hataMesaji(e), ctx).catch(() => undefined);
    }
  }

  /** e-Fatura taslak onayı (DraftApproval) */
  private static async onayIsle(ctx: DbContext | undefined, is: KuyrukKaydi): Promise<void> {
    const kayit = await EbelgeSqlRepository.getGiden(is.uuid, ctx);
    if (!kayit || kayit.gonderimDurumu !== "ONAYLANIYOR") {
      return EbelgeKuyrukRepository.bitir(is.id, "TAMAM", `Belge durumu: ${kayit?.gonderimDurumu ?? "yok"}`, ctx);
    }
    const suresiDoldu = is.deneme >= MAKS_DENEME || isYasiMs(is) > SURE_DK * 60_000;
    if (suresiDoldu) {
      const mesaj = "Taslak onaylanamadı: ICE'den sonuç alınamadı. ICE portalinden kontrol edip tekrar deneyiniz.";
      await this.gecir(ctx, kayit, "ONAYLANIYOR", "TASLAK", { mesaj });
      return EbelgeKuyrukRepository.bitir(is.id, "BASARISIZ", mesaj, ctx);
    }
    const config = await EbelgeSqlRepository.getConnectionConfig(ctx);
    const deneme = await EbelgeKuyrukRepository.denemeYaz(is.id, ctx);
    let s: any;
    try {
      s = await KUYRUK_ICE.onay(config, kayit.belgeNo, "EFatura", "DraftApproval");
    } catch (e) {
      await EbelgeKuyrukRepository.ertele(is.id, 120, `ICE cevabı alınamadı: ${hataMesaji(e)}`, ctx);
      return;
    }
    const mesaj = `${s?.response_message ?? ""} ${s?.response_message_detail ?? ""}`.trim();
    await EbelgeSqlRepository.writeLog(
      {
        metod: "send_draft_document_approval",
        yon: "GIDEN",
        basarili: dogru(s?.success),
        kullanici: is.kullanici,
        ilgiliUuid: kayit.uuid,
        istekOzet: `kuyruk deneme=${deneme} processType=DraftApproval belgeNo=${kayit.belgeNo}`,
        cevapOzet: mesaj,
      },
      ctx
    ).catch(() => undefined);

    // Tekrar denemede ret "zaten onaylanmış" olabilir
    const onaylandi = dogru(s?.success) || (deneme > 1 && yanlis(s?.success) && tekrarMi(mesaj));
    if (onaylandi) return this.sonuclandir(ctx, is, kayit, "ONAYLANIYOR", { durum: "GONDERILDI", mesaj: mesaj || "Taslak onaylandı ve GİB'e gönderildi." });
    if (yanlis(s?.success)) {
      await this.gecir(ctx, kayit, "ONAYLANIYOR", "TASLAK", { mesaj: mesaj || "Taslak onaylanamadı; belge taslak olarak kaldı." });
      return EbelgeKuyrukRepository.bitir(is.id, "BASARISIZ", mesaj, ctx);
    }
    await EbelgeKuyrukRepository.ertele(is.id, 120, "Onay cevabı belirsiz.", ctx);
  }

  /** e-Döviz belgesinin ICE iptal durumu; sorgu yapılamazsa BILINMIYOR */
  private static async edovizIptalSor(config: IceConnectionConfig, uuid: string): Promise<"IPTAL" | "ACIK" | "YOK" | "BILINMIYOR"> {
    try {
      return await KUYRUK_ICE.edovizIptalDurumu(config, uuid);
    } catch (e) {
      logger.warn(`e-Döviz ${uuid} iptal durumu sorulamadı:`, e);
      return "BILINMIYOR";
    }
  }

  /** İptal kabul edildi: giden IPTAL, iş biter, e-Döviz'de kaynak + fiş tarafı */
  private static async iptalBasarili(ctx: DbContext | undefined, is: KuyrukKaydi, kayit: any, mesaj: string, tarih: Date): Promise<void> {
    const oldu = await this.gecir(ctx, kayit, "IPTAL_EDILIYOR", "IPTAL", { mesaj, kullanici: is.kullanici, iptalTarihi: tarih });
    await EbelgeKuyrukRepository.bitir(is.id, "TAMAM", oldu ? mesaj : "Durum başka işlemle değişti.", ctx);
    if (oldu) await this.iptalKesinlesti(ctx, is, kayit, mesaj);
  }

  /**
   * e-Arşiv / e-Döviz / e-Müstahsil iptali.
   * e-Döviz (docs/EBELGE_IPTAL_YOL_HARITASI.md §6.3): iptal edilmiş belgeye ikinci iptal de, var olmayan belge de
   * "Kullanıcıya ait böyle bir belge bulunamadı." döner (R9) ve numarayla her iptal aynı numaralı belgelerden yalnız
   * birini etkiler (R11). Bu yüzden iptal göndermeden önce ve ret / belirsizlikten sonra ETTN ile ICE durumu sorulur;
   * "İPTAL EDİLDİ" görülen belgeye bir daha iptal gönderilmez.
   */
  private static async iptalIsle(ctx: DbContext | undefined, is: KuyrukKaydi): Promise<void> {
    const kayit = await EbelgeSqlRepository.getGiden(is.uuid, ctx);
    if (!kayit || kayit.gonderimDurumu !== "IPTAL_EDILIYOR") {
      return EbelgeKuyrukRepository.bitir(is.id, "TAMAM", `Belge durumu: ${kayit?.gonderimDurumu ?? "yok"}`, ctx);
    }
    const doviz = kayit.belgeTuru === "EDoviz";
    const earsiv = kayit.belgeTuru === "EArsiv";
    const tarih = new Date(is.veri?.iptalTarihi || Date.now());
    const tarihIce: string | undefined = typeof is.veri?.iptalTarihiIce === "string" ? is.veri.iptalTarihiIce : undefined;
    const config = await EbelgeSqlRepository.getConnectionConfig(ctx);

    if (doviz && (await this.edovizIptalSor(config, kayit.uuid)) === "IPTAL") {
      return this.iptalBasarili(ctx, is, kayit, "İptal edildi (GİB kaydı doğrulandı).", tarih);
    }
    const suresiDoldu = is.deneme >= MAKS_DENEME || isYasiMs(is) > SURE_DK * 60_000;
    if (suresiDoldu) {
      // e-Döviz'de yeniden deneme güvenli: İptal Et önce ICE'deki durumu sorar (R4). e-Arşiv'de de: iptal edilmiş belgeye
      // ikinci iptal "daha önce iptal" döner ve iptal sayılır (R18).
      const mesaj = doviz
        ? "İptal sonucu GİB'den alınamadı; döviz fişini açıp İptal Et ile yeniden deneyin (önce GİB'deki durum sorulur)."
        : earsiv
          ? "İptal sonucu GİB'den alınamadı; fişi açıp İptal Et ile yeniden deneyin (belge zaten iptal edildiyse GİB bunu bildirir)."
          : "İptal sonucu alınamadı; entegratör portalından kontrol etmeden tekrar iptal göndermeyiniz.";
      const oldu = await this.gecir(ctx, kayit, "IPTAL_EDILIYOR", "IPTAL_BELIRSIZ", { mesaj });
      if (oldu && (doviz || earsiv)) DestekOlay.ebelgeHatasi(ctx, kayit, mesaj);
      return EbelgeKuyrukRepository.bitir(is.id, "BASARISIZ", mesaj, ctx);
    }
    const deneme = await EbelgeKuyrukRepository.denemeYaz(is.id, ctx);
    let s = await KUYRUK_ICE.iptal(config, kayit, tarih, tarihIce);
    const gun = (tarihIce || iceYerelZaman(tarih)).slice(0, 10);
    await EbelgeSqlRepository.writeLog(
      {
        metod: kayit.belgeTuru === "EArsiv" ? "send_earsiv_iptal" : doviz ? "send_edoviz_iptal" : "send_emustahsil_iptal",
        yon: "GIDEN",
        basarili: s.durum === "IPTAL",
        kullanici: is.kullanici,
        ilgiliUuid: kayit.uuid,
        istekOzet: `kuyruk deneme=${deneme} belgeNo=${kayit.belgeNo} iptalTarihi=${gun}`,
        cevapOzet: `${s.durum} ${s.mesaj}`.slice(0, 1000),
      },
      ctx
    ).catch(() => undefined);

    if (doviz && s.durum !== "IPTAL") {
      const d = await this.edovizIptalSor(config, kayit.uuid);
      if (d === "IPTAL") s = { durum: "IPTAL", mesaj: "İptal edildi (GİB kaydı doğrulandı)." };
      // "bulunamadı" ama durum sorulamadı: önceki deneme iptal etmiş olabilir, ret sayılmaz
      else if (d === "BILINMIYOR" && s.durum === "RED" && bulunamadiMi(s.mesaj)) s = { durum: "BELIRSIZ", mesaj: s.mesaj };
    }

    // e-Müstahsil: tekrar denemede "zaten iptal" türü ret önceki denemenin iptal ettiğini gösterir. e-Arşiv'in karşılığı (R18)
    // iptalGonder'de her denemede IPTAL sayılır; e-Arşiv'in öteki retleri (R19 dahil) gerçek ret.
    const iptalOldu =
      s.durum === "IPTAL" || (!doviz && !earsiv && deneme > 1 && s.durum === "RED" && /iptal/i.test(s.mesaj) && tekrarMi(s.mesaj));
    if (iptalOldu) return this.iptalBasarili(ctx, is, kayit, s.mesaj || "İptal edildi.", tarih);
    if (s.durum === "RED") {
      const mesaj = `İptal reddedildi: ${s.mesaj || "GİB iptali kabul etmedi."}`;
      const oldu = await this.gecir(ctx, kayit, "IPTAL_EDILIYOR", "GONDERILDI", { mesaj });
      if (oldu && (doviz || earsiv)) {
        await this.kaynakYaz(ctx, kayit, "GONDERILDI", mesaj);
        DestekOlay.ebelgeHatasi(ctx, kayit, mesaj); // K14: belge açık kaldı, firmanın ziline düşer
      }
      return EbelgeKuyrukRepository.bitir(is.id, "BASARISIZ", s.mesaj, ctx);
    }
    await EbelgeKuyrukRepository.ertele(is.id, 120, s.mesaj, ctx);
  }

  /**
   * Belgeyi e-postayla gönderir; belge henüz kesinleşmediyse bekler. Mail çağrısı tekrarlanmaz
   * (her çağrı alıcıya yeni mail demek): belirsiz sonuçta iş kapatılır.
   */
  private static async mailIsle(ctx: DbContext | undefined, is: KuyrukKaydi): Promise<void> {
    const kayit = await EbelgeSqlRepository.getGiden(is.uuid, ctx);
    const durum = String(kayit?.gonderimDurumu ?? "");
    if (ASKIDAKI_DURUMLAR.includes(durum)) {
      if (isYasiMs(is) > (SURE_DK + 10) * 60_000) {
        return EbelgeKuyrukRepository.bitir(is.id, "BASARISIZ", "Belge kesinleşmedi; e-posta gönderilmedi.", ctx);
      }
      return EbelgeKuyrukRepository.ertele(is.id, 60, "Belgenin kesinleşmesi bekleniyor.", ctx);
    }
    if (durum !== "GONDERILDI") {
      return EbelgeKuyrukRepository.bitir(is.id, "BASARISIZ", `Belge ${durum || "yok"}; e-posta gönderilmedi.`, ctx);
    }
    const config = await EbelgeSqlRepository.getConnectionConfig(ctx);
    const alicilar = Array.isArray(is.veri?.alicilar) ? is.veri.alicilar : [];
    let mesaj: string;
    let basarili = false;
    try {
      const sonuclar = await KUYRUK_ICE.mail(config, [
        { belgeNo: kayit.belgeNo, uuid: kayit.uuid, belgeTuru: mailBelgeTuru(kayit.belgeTuru), alicilar },
      ]);
      basarili = sonuclar.some((r) => dogru(r.Result));
      mesaj = basarili ? `${sonuclar.filter((r) => dogru(r.Result)).length} alıcıya gönderildi.` : sonuclar[0]?.ResultMessage || "ICE sonuç döndürmedi.";
    } catch (e) {
      mesaj = `Sonuç alınamadı: ${hataMesaji(e)}`;
    }
    await EbelgeSqlRepository.writeLog(
      {
        metod: "Send_Document_Email",
        yon: "GIDEN",
        basarili,
        kullanici: is.kullanici,
        ilgiliUuid: kayit.uuid,
        istekOzet: `kuyruk belgeNo=${kayit.belgeNo} alici=${alicilar.length}`,
        cevapOzet: mesaj,
      },
      ctx
    ).catch(() => undefined);
    await EbelgeKuyrukRepository.bitir(is.id, basarili ? "TAMAM" : "BASARISIZ", mesaj, ctx);
  }
}
