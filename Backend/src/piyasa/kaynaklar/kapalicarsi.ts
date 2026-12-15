import { TabanKaynak, SocketIoBaglanti, sayi, ondalikSay, haricMi } from "../yardimci.js";
import { gruplariKur, type GrupTanimi } from "./ortak.js";
import type { BayatKalem } from "../tipler.js";

/**
 * Anlık Altın Fiyatları — Kapalıçarşı (anlikaltinfiyatlari.com/altin/kapalicarsi)
 * socket.io: socket.anlikaltinfiyatlari.com, yol /sio/p7013/socket.io
 *   "kapalicarsi": JSON metin, {KOD: {alis, satis, zaman, percent}} — çarşı alış/satış
 *   "update":      JSON metin, {EURUSD: 1.1283, …} — uluslararası pariteler (tek fiyat)
 * "percent" alanı sitenin gösterdiği yüzdeyle tutmuyor; kullanılmıyor.
 */
interface KcHam {
  alis: string;
  satis: string;
  zaman?: string;
}

const TANIMLAR: GrupTanimi[] = [
  {
    kod: "altin",
    baslik: "Altın",
    satirlar: [
      ["GRAM", "Gram Altın", "GRAM"],
      ["HAS", "Has Altın", "HAS"],
      ["AYAR22", "22 Ayar Altın", "AYAR22"],
      ["AYAR14", "14 Ayar Altın", "AYAR14"],
      ["ONS", "Altın Ons $", "ONS"],
      ["USDKG", "USD/KG", "USDKG"],
      ["EURKG", "EUR/KG", "EURKG"],
      ["XAUXAG", "Altın/Gümüş", "XAUXAG"],
    ],
  },
  {
    kod: "sarrafiye",
    baslik: "Sarrafiye",
    satirlar: [
      ["CEYREK", "Çeyrek Altın", "CEYREK_YENI"],
      ["CEYREK_ESKI", "Çeyrek Eski", "CEYREK_ESKI"],
      ["YARIM", "Yarım Altın", "YARIM_YENI"],
      ["YARIM_ESKI", "Yarım Eski", "YARIM_ESKI"],
      ["TEK", "Tam Altın", "TAM_YENI"],
      ["TEK_ESKI", "Tam Eski", "TAM_ESKI"],
      ["ATA", "Ata Altın", "ATA_YENI"],
      ["ATA_ESKI", "Ata Eski", "ATA_ESKI"],
      ["ATA5", "Ata 5'li", "ATA5_YENI"],
      ["ATA5_ESKI", "Ata 5'li Eski", "ATA5_ESKI"],
      ["GREMSE", "Gremse (2.5)", "GREMSE_YENI"],
      ["GREMSE_ESKI", "Gremse Eski", "GREMSE_ESKI"],
    ],
  },
  {
    kod: "gumus",
    baslik: "Gümüş",
    satirlar: [
      ["GUMUSTRY", "Gümüş Gram", "GUMUS_TL"],
      ["XAGUSD", "Gümüş Ons", "GUMUS_ONS"],
      ["GUMUSUSD", "Gümüş USD", "GUMUS_USD"],
    ],
  },
  {
    kod: "doviz",
    baslik: "Döviz",
    satirlar: [
      ["USDTRY", "Dolar", "USDTRY", "USD/TRY"],
      ["EURTRY", "Euro", "EURTRY", "EUR/TRY"],
      ["GBPTRY", "Sterlin", "GBPTRY", "GBP/TRY"],
      ["CHFTRY", "İsviçre Frangı", "CHFTRY", "CHF/TRY"],
      ["AUDTRY", "Avustralya Doları", "AUDTRY", "AUD/TRY"],
      ["CADTRY", "Kanada Doları", "CADTRY", "CAD/TRY"],
      ["SARTRY", "Suudi Riyali", "SARTRY", "SAR/TRY"],
      ["JPYTRY", "Japon Yeni", "JPYTRY", "JPY/TRY"],
      ["KWDTRY", "Kuveyt Dinarı", "KWDTRY", "KWD/TRY"],
      ["JODTRY", "Ürdün Dinarı", "JODTRY", "JOD/TRY"],
      ["SEKTRY", "İsveç Kronu", "SEKTRY", "SEK/TRY"],
      ["NOKTRY", "Norveç Kronu", "NOKTRY", "NOK/TRY"],
    ],
  },
  {
    kod: "parite",
    baslik: "Pariteler",
    satirlar: [
      ["P_EURUSD", "EUR/USD", "EURUSD"],
      ["P_GBPUSD", "GBP/USD", "GBPUSD"],
      ["P_USDCHF", "USD/CHF", "USDCHF"],
      ["P_USDJPY", "USD/JPY", "USDJPY"],
      ["P_USDSEK", "USD/SEK", "USDSEK"],
      ["P_USDRUB", "USD/RUB", "USDRUB"],
      ["P_USDSGD", "USD/SGD", "USDSGD"],
      ["P_DXYUSD", "Dolar Endeksi", "DXY"],
    ],
  },
];

/**
 * Gün içinde güncellenen sembolün zamanı yalnız saattir ("11:27:57"); günü geçmişte "12-12-2026 20:54:41" (Türkiye saati, UTC+3)
 * gelir. O günün başından 2 günden eskiyse sembol günlerdir güncellenmiyor demektir → gösterilmez (hafta sonu kapanışı geçer).
 * 15.12.2026: NOK/SEK 12.12 20:54'te donmuştu, fiyatları gerçeğinden %13–21 uzaktı (Ahlatcı NOK 5,07 / SEK 4,84).
 * Sunucunun saat diliminden bağımsız hesaplanır (canlı sunucu UTC-7).
 */
const BAYAT_MS = 2 * 86_400_000;
const tarihliZaman = (zaman?: string): { an: Date; gunBasiMs: number } | null => {
  const m = zaman?.match(/^(\d{2})-(\d{2})-(\d{4})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const [gun, ay, yil] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  return {
    an: new Date(Date.UTC(yil, ay, gun, Number(m[4] ?? 0) - 3, Number(m[5] ?? 0), Number(m[6] ?? 0))),
    gunBasiMs: Date.UTC(yil, ay, gun, -3),
  };
};

/**
 * "kapalicarsi" olayı her seferinde TAM görüntü taşır (15.12.2026: 36 sembol, günlerdir güncellenmeyen NOK/SEK dahil). Bu süre
 * gelmeyen sembol siteden kalkmış sayılır: son fiyatı donmuş hâliyle gösterilmez, kaynak denetimi "eksik" görür.
 */
const GORULMEDI_MS = 60_000;
/**
 * "update" (pariteler) de bugün her olayda 16 anahtarın hepsini taşıyor, ama içeriği zamanla değişiyor (09.12.2026'da USD/SGD ve
 * Dolar Endeksi hiç, USD/RUB ara ara geldi) → kaldırılmış sayılması için daha uzun süre gelmemesi beklenir.
 */
const PARITE_GORULMEDI_MS = 10 * 60_000;
/** 15.12.2026 ölçümü: "kapalicarsi" ~3 sn, "update" ~1 sn arayla; olaylar seyrekleşirse süre tek başına yetmez */
const GELMEYEN_OLAY = 3;

export class KapalicarsiKaynak extends TabanKaynak {
  readonly kod = "kapalicarsi";
  readonly ad = "Kapalıçarşı";
  readonly site = "anlikaltinfiyatlari.com";

  private ham = new Map<string, { veri: KcHam; gorulme: number; olay: number }>();
  private pariteler = new Map<string, { deger: number; gorulme: number; olay: number }>();
  /** Sitenin gönderdiği ama günlerdir güncellemediği semboller: kod → sitenin son güncelleme anı */
  private bayat = new Map<string, { an: Date; gorulme: number; olay: number }>();
  /** Olay sayaçları (her olay tam görüntü taşır): anahtar ancak art arda birkaç olayda yoksa düşer */
  private kcOlay = 0;
  private parOlay = 0;
  private socket: SocketIoBaglanti | null = null;

  baslat(): void {
    if (this.calisiyor) return;
    this.calisiyor = true;
    this.socket = new SocketIoBaglanti(
      "wss://socket.anlikaltinfiyatlari.com/sio/p7013/socket.io/",
      { Origin: "https://anlikaltinfiyatlari.com" },
      { hata: (m) => this.hataOldu(m) },
    )
      .on("kapalicarsi", (metin: string) => {
        const veri = (typeof metin === "string" ? JSON.parse(metin) : metin) as Record<string, KcHam>;
        const simdi = Date.now();
        const olay = ++this.kcOlay;
        for (const [k, v] of Object.entries(veri)) {
          if (!v || typeof v !== "object" || haricMi(k)) continue;
          const t = tarihliZaman(v.zaman);
          if (t && simdi - t.gunBasiMs > BAYAT_MS) {
            this.ham.delete(k);
            this.bayat.set(k, { an: t.an, gorulme: simdi, olay });
          } else {
            this.ham.set(k, { veri: v, gorulme: simdi, olay });
            this.bayat.delete(k);
          }
        }
        // Yalnız kendi olayında: "update" (saniyede bir) altın satırlarını silmez; olay seyrekleşse de (gece / hafta sonu)
        // sembol ancak art arda birkaç tam görüntüde yoksa düşer
        this.gelmeyenleriAt([this.ham, this.bayat], simdi, GORULMEDI_MS, olay);
        this.yenidenKur();
      })
      .on("update", (metin: string) => {
        const veri = (typeof metin === "string" ? JSON.parse(metin) : metin) as Record<string, unknown>;
        const simdi = Date.now();
        const olay = ++this.parOlay;
        for (const [k, v] of Object.entries(veri)) {
          const n = sayi(v);
          if (n !== null && /^[A-Z]{6}$/.test(k)) this.pariteler.set(k, { deger: n, gorulme: simdi, olay });
        }
        this.gelmeyenleriAt([this.pariteler], simdi, PARITE_GORULMEDI_MS, olay);
        if (this.ham.size) this.yenidenKur();
      });
    this.socket.baslat();
  }

  /** Kaynak denetimi bu kalemleri "eksik" değil "bayat" sayar (site gönderiyor, eşleme sağlam) */
  bayatKalemler(): BayatKalem[] {
    // Siteden kalkan sembol "kapalicarsi" olayında bayat listesinden de düşer (gelmeyenleriAt) → burada süre süzgeci gerekmez
    return TANIMLAR.flatMap((g) => g.satirlar).flatMap(([kod, ad, ortakKod]) => {
      const b = this.bayat.get(kod);
      return b ? [{ kod, ad, ...(ortakKod ? { ortakKod } : {}), sonGuncelleme: b.an.toISOString() }] : [];
    });
  }

  /** Hem süre hem art arda GELMEYEN_OLAY olay boyunca görülmeyen anahtar siteden kalkmış sayılır */
  private gelmeyenleriAt(haritalar: Map<string, { gorulme: number; olay: number }>[], simdi: number, sure: number, olay: number): void {
    for (const m of haritalar) for (const [k, v] of m) if (simdi - v.gorulme > sure && olay - v.olay >= GELMEYEN_OLAY) m.delete(k);
  }

  durdur(): void {
    this.calisiyor = false;
    this.socket?.durdur();
    this.socket = null;
  }

  private yenidenKur(): void {
    this.veriGeldi(
      gruplariKur(TANIMLAR, (kod) => {
        if (kod.startsWith("P_")) {
          const n = this.pariteler.get(kod.slice(2))?.deger;
          return n === undefined ? null : { alis: null, satis: n, ondalik: n >= 100 ? 2 : 4 };
        }
        const h = this.ham.get(kod)?.veri;
        if (!h) return null;
        return {
          alis: sayi(h.alis),
          satis: sayi(h.satis),
          ondalik: Math.max(ondalikSay(h.alis), ondalikSay(h.satis), 2),
          zaman: h.zaman && /^\d{2}:\d{2}/.test(h.zaman) ? h.zaman.slice(0, 5) : null,
        };
      }),
    );
  }
}
