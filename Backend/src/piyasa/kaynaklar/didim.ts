import { CekmeliKaynak, getir, sayi, haricMi } from "../yardimci.js";
import type { FiyatGrubu, FiyatSatiri, GrupKodu } from "../tipler.js";

/**
 * Didim Merkez Döviz — didimmerkezdoviz.com (Aydın/Didim, yetkili müessese; gişe/tabela fiyatı)
 * Sayfa fiyatları tek bir JSON'dan okur ve `poll` saniyede bir yeniler (sitede en az 2 sn):
 * GET didimmerkezdoviz.com/feed/kurlar.json →
 *   {v, updated_at "2026-11-18T11:48:13+03:00", mode, delayed, frozen, poll,
 *    rates:[{c "USD", lb, g "doviz"|"altin", n:{tr,en}, b alış, s satış, dec, d günlük %, gold?:{gram, ayar, size}}]}
 * - Döviz 7 birim (USD, EUR, GBP, CHF, SAR, AUD, CAD). Altın: "GA" (1 gram 24 ayar) + 09.12.2026'dan beri ziynet
 *   (CEY Çeyrek, YAR Yarım, TAM Tam, CUM Ata, GRS Gremse, ATA5 Ata Beşli; 22 ayar, dec 0). HAS yok.
 * - Ziynetler panoda Sarrafiye grubuna alınır ve "yeni" sayılır (site eski/yeni ayırmıyor, fiyat yeni düzeyinde).
 *   Eşleme önce ada (site kodu değişse de tutar), sonra koda bakar; tanınmayan sikke "Altın"da ortak kodsuz kalır
 *   ve kaynak denetimi (piyasa/denetim.ts) "eşlenmemiş yeni kalem" diye bildirir.
 * - updated_at fiyat değiştikçe ilerler (dosya her yoklamada yeniden yazılmaz); satır saati buradan gelir.
 * - `poll` 18.11.2026'da 2, 09.12.2026'da 15 sn; aralık her yanıtta siteden alınır.
 * - `frozen` (fiyat sabitlendi) ve `delayed` sitede yalnız uyarı etiketi çıkarır, fiyat yine gösterilir → burada da alınır.
 */
interface DidimKalem {
  c?: string;
  lb?: string;
  g?: string;
  n?: { tr?: string; en?: string };
  b?: number;
  s?: number;
  dec?: number;
  d?: number;
  gold?: { gram?: number | null; ayar?: number | null; size?: string | null } | null;
}

interface DidimYanit {
  updated_at?: string;
  poll?: number;
  rates?: DidimKalem[];
}

const ADRES = "https://didimmerkezdoviz.com/feed/kurlar.json";

/** Sitedeki `g` → pano grubu. Sıra ekrandaki sıra; tanımadığımız grup "Diğer" altında sona gelir. */
const GRUPLAR: { g: string; kod: GrupKodu; baslik: string }[] = [
  { g: "doviz", kod: "doviz", baslik: "Döviz" },
  { g: "altin", kod: "altin", baslik: "Altın" },
  { g: "gumus", kod: "gumus", baslik: "Gümüş" },
];
const DIGER = { g: "", kod: "kulce" as GrupKodu, baslik: "Diğer" };
/** Ziynetler sitede "altin" grubunda gelir; panoda diğer sitelerdeki gibi ayrı Sarrafiye grubunda gösterilir (Altın'dan sonra) */
const SARRAFIYE = { g: "#sarrafiye", kod: "sarrafiye" as GrupKodu, baslik: "Sarrafiye" };

/** 1 gramlık, ölçüsüz (sarrafiye olmayan) altın satırı → ortak kod */
const AYAR_ORTAK: Record<number, string> = { 24: "GRAM", 22: "AYAR22", 18: "AYAR18", 14: "AYAR14" };

/** Ziynet → ortak kod kökü. Sıra önemli: "Ata Beşli" "Ata"dan önce. Önce ada bakılır, eşleşmezse site koduna. */
const ZIYNET: { ad: RegExp; kodlar: string[]; kok: string }[] = [
  { ad: /beşli|5'?li|\bata\s*5\b/, kodlar: ["ATA5", "AA5"], kok: "ATA5" },
  { ad: /çeyrek/, kodlar: ["CEY"], kok: "CEYREK" },
  { ad: /yarım/, kodlar: ["YAR"], kok: "YARIM" },
  { ad: /gremse/, kodlar: ["GRS"], kok: "GREMSE" },
  { ad: /^tam\b|\btam altın/, kodlar: ["TAM"], kok: "TAM" },
  { ad: /\bata\b|cumhuriyet/, kodlar: ["CUM", "ATA"], kok: "ATA" },
];
/** Bu adlar başka sikke (Reşat, Hamit …) — çeyrek/ata kelimesi geçse de eşlenmez */
const ZIYNET_DISI = /reşat|hamit|resat/;

const ziynetKodu = (k: DidimKalem, kod: string, ad: string): string | undefined => {
  if (k.g !== "altin" || !k.gold || (Number(k.gold.gram) === 1 && !k.gold.size)) return undefined;
  const kucuk = ad.toLocaleLowerCase("tr-TR");
  if (ZIYNET_DISI.test(kucuk)) return undefined;
  const lb = typeof k.lb === "string" ? k.lb.trim().toUpperCase() : "";
  const z = ZIYNET.find((t) => t.ad.test(kucuk)) ?? ZIYNET.find((t) => t.kodlar.includes(kod) || t.kodlar.includes(lb));
  return z ? `${z.kok}_${/\beski\b/.test(kucuk) ? "ESKI" : "YENI"}` : undefined;
};

const ortakKod = (k: DidimKalem, kod: string): string | undefined => {
  if (k.g === "doviz") return /^[A-Z]{3}$/.test(kod) ? `${kod}TRY` : undefined;
  if (k.g === "altin" && k.gold && Number(k.gold.gram) === 1 && !k.gold.size) return AYAR_ORTAK[Number(k.gold.ayar)];
  return undefined;
};

const saat = (iso?: string): string | null => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" })
    : null;
};

export class DidimKaynak extends CekmeliKaynak {
  readonly kod = "didim";
  readonly ad = "Didim Merkez Döviz";
  readonly site = "didimmerkezdoviz.com";
  protected aralikMs = 2000;
  bildirilenAralikSn: number | null = null;

  protected async cek(): Promise<FiyatGrubu[]> {
    const yanit = await getir(ADRES, {
      headers: { Referer: "https://didimmerkezdoviz.com/", Accept: "application/json", "Cache-Control": "no-cache" },
    });
    // JSON yerine sayfa (ör. Cloudflare doğrulaması) dönerse ham ayrıştırma hatası yerine anlaşılır mesaj
    const j = (await yanit.json().catch(() => null)) as DidimYanit | null;
    if (!j || !Array.isArray(j.rates)) throw new Error("Beklenmeyen yanıt");

    // Site yenileme aralığını kendi bildirir (en az 2 sn); ona uyulur
    this.aralikMs = Math.min(60, Math.max(2, Number(j.poll) || 2)) * 1000;
    this.bildirilenAralikSn = Number(j.poll) > 0 ? Number(j.poll) : null;
    const zaman = saat(j.updated_at);

    const gruplar = new Map<string, FiyatGrubu>();
    const sira = [GRUPLAR[0], GRUPLAR[1], SARRAFIYE, ...GRUPLAR.slice(2), DIGER];
    for (const t of sira) gruplar.set(t.g, { kod: t.kod, baslik: t.baslik, tur: "alis-satis", satirlar: [] });

    for (const k of j.rates) {
      const kod = typeof k?.c === "string" ? k.c.trim().toUpperCase() : "";
      const ad = k?.n?.tr?.trim() || k?.lb?.trim() || kod;
      if (!kod || haricMi(kod, ad)) continue;
      const ziynet = ziynetKodu(k, kod, ad);
      const ok = ziynet ?? ortakKod(k, kod);
      const altAd = k.g === "doviz" ? kod : k.gold?.ayar ? `${k.gold.ayar} ayar` : undefined;
      const satir: FiyatSatiri = {
        kod,
        ad,
        ...(altAd ? { altAd } : {}),
        ...(ok ? { ortakKod: ok } : {}),
        alis: sayi(k.b),
        satis: sayi(k.s),
        ondalik: Number.isInteger(k.dec) && k.dec! >= 0 ? k.dec! : 2,
        degisim: typeof k.d === "number" && Number.isFinite(k.d) ? k.d : null,
        zaman,
      };
      (gruplar.get(ziynet ? SARRAFIYE.g : (k.g ?? "")) ?? gruplar.get(DIGER.g)!).satirlar.push(satir);
    }
    return [...gruplar.values()];
  }
}
