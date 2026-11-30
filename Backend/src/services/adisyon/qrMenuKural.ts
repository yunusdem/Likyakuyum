/**
 * Genel QR menünün saf kuralları (docs/TICARI_ADISYON_YOL_HARITASI.md §13): sunucu, PDF ve ön yüz ortak kullanır. Bu dosya npm
 * bağımlılığı içe aktarmaz (ön yüz de içe aktarır).
 */
export const QRM_RENKLER = ["#9a3412", "#be123c", "#047857", "#1d4ed8", "#6d28d9", "#1f2937"] as const;
export const QRM_RENK_ADLARI: Record<string, string> = { "#9a3412": "Tarçın", "#be123c": "Nar", "#047857": "Zeytin", "#1d4ed8": "Lacivert", "#6d28d9": "Mor", "#1f2937": "Antrasit" };
export const QRM_VARSAYILAN_RENK: string = QRM_RENKLER[0];
export const QRM_VARSAYILAN_NOT = "Fiyatlarımıza KDV dahildir.";
export const QRM_BASLIK_AZAMI = 60;
export const QRM_NOT_AZAMI = 160;

/** Menü anahtarı: 24 karakter base64url (18 rastgele bayt) */
export const menuAnahtariGecerli = (k: unknown) => /^[A-Za-z0-9_-]{24}$/.test(String(k ?? ""));

/** Renk + beyaz karışımı: oran 1 = renk, 0 = beyaz */
export function acikTon(hex: string, oran: number): string {
  const n = parseInt(String(hex).replace("#", "").slice(0, 6), 16) || 0;
  const k = (c: number) => Math.round(c + (255 - c) * (1 - Math.min(1, Math.max(0, oran))));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => k(c).toString(16).padStart(2, "0")).join("")}`;
}

/** 1234.5 → "1.234,50 ₺" */
export const paraYazisi = (n: number, simge = "₺") =>
  `${Number(n).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${simge}`;

/** Görselsiz ürünün yer tutucu harfi */
export const basHarf = (ad: string) => (String(ad || "").trim()[0] || "•").toLocaleUpperCase("tr");

/** Arama karşılaştırması: Türkçe küçük harf, aksansız (ı/i, ş/s, ğ/g, ü/u, ö/o, ç/c aynı sayılır) */
export const aramaMetni = (s: string) =>
  String(s || "").toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c").replace(/\s+/g, " ").trim();

/** Menü adresi (QR'ın içi) */
export const menuAdresi = (koken: string, musteriNo: string, anahtar: string) =>
  `${String(koken).replace(/\/+$/, "")}/menu?m=${encodeURIComponent(musteriNo)}&k=${encodeURIComponent(anahtar)}`;
