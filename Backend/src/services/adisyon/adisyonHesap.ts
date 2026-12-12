/**
 * Adisyon saf hesapları (docs/TICARI_ADISYON_YOL_HARITASI.md, TA19–TA40). npm bağımlılığı yok: ön yüz de içe aktarır.
 */

export const ADISYON_TUR = { MASA: 1, PAKET: 2, GEL_AL: 3, TEZGAH: 4 } as const;
export const ADISYON_DURUM = { ACIK: 0, HESAP_ISTENDI: 1, KAPANDI: 2, IPTAL: 9 } as const;
export const KALEM_DURUM = { GONDERILMEDI: 0, HAZIRLANIYOR: 1, HAZIR: 2, SERVIS: 3 } as const;
export const PAKET_DURUM = { HAZIRLANIYOR: 1, YOLDA: 2, TESLIM: 3 } as const;
export const PAKET_DURUM_ADI: Record<number, string> = { 1: "Hazırlanıyor", 2: "Yolda", 3: "Teslim edildi" };

/**
 * Yetki seviyeleri (TA25) ve seviyelerin hakları; garsona tek tek ek yetki verilebilir. "paket" (§16 PK4–PK5): yeni paket / gel-al
 * açma — Garson ve Kasiyer seviyesinde yok (ek yetkiyle), Yetkili bütün yetkileri kapsadığı için kendiliğinden var.
 */
export const SEVIYE = { GARSON: 1, KASIYER: 2, YETKILI: 3 } as const;
export const SEVIYE_ADI: Record<number, string> = { 1: "Garson", 2: "Kasiyer", 3: "Yetkili" };
export const YETKILER = ["masa-ac", "paket", "siparis", "hesap-iste", "tahsilat", "bolme", "masa-tasi", "birlestir", "ikram", "iptal", "indirim", "fiyat", "duzelt"] as const;
export type Yetki = (typeof YETKILER)[number];
export const YETKI_ADI: Record<Yetki, string> = {
  "masa-ac": "Masa açma", paket: "Paket / gel-al açma", siparis: "Sipariş girme", "hesap-iste": "Hesap isteme", tahsilat: "Tahsilat", bolme: "Hesap bölme", "masa-tasi": "Masa / ürün taşıma",
  birlestir: "Masa birleştirme / ayırma", ikram: "İkram", iptal: "İptal", indirim: "İndirim", fiyat: "Fiyat değiştirme", duzelt: "Kapanmış adisyonu düzeltme",
};
const SEVIYE_YETKI: Record<number, Yetki[]> = {
  1: ["masa-ac", "siparis", "hesap-iste"],
  2: ["masa-ac", "siparis", "hesap-iste", "tahsilat", "bolme", "masa-tasi", "birlestir"],
  3: [...YETKILER],
};
/** Seviye + ek yetkiler (virgüllü metin ya da dizi) → yetki kümesi; bilinmeyen ek yetki yok sayılır */
export function yetkiKumesi(seviye: number, ek?: string | string[] | null): Set<Yetki> {
  const s = new Set<Yetki>(SEVIYE_YETKI[seviye] || SEVIYE_YETKI[1]);
  const ekler = Array.isArray(ek) ? ek : String(ek || "").split(",");
  for (const e of ekler.map((x) => String(x).trim()).filter(Boolean)) if ((YETKILER as readonly string[]).includes(e)) s.add(e as Yetki);
  return s;
}
export const ekYetkiMetni = (ek: string[] | null | undefined): string | null => {
  const t = [...new Set((ek || []).map((x) => String(x).trim()).filter((x) => (YETKILER as readonly string[]).includes(x)))];
  return t.length ? t.join(",") : null;
};

/** PIN: 4–8 rakam; ardışık / tekrarlı zayıf PIN'ler reddedilir (1234, 0000, 4321) */
export function pinDenetle(pin: unknown): string | null {
  const p = String(pin ?? "").trim();
  if (!/^\d{4,8}$/.test(p)) return "PIN 4 ile 8 arasında rakam olmalı.";
  if (/^(\d)\1+$/.test(p)) return "PIN tek rakamın tekrarı olamaz.";
  const artan = "01234567890123456789", azalan = "98765432109876543210";
  if (artan.includes(p) || azalan.includes(p)) return "PIN ardışık rakamlardan oluşamaz.";
  return null;
}

/** Adisyon no (TA38): birim kodu (en çok 3 harf / rakam, boşsa "AD") + yıl + 9 hane */
export function adisyonNo(birimKodu: string | null | undefined, yil: number, sira: number): string {
  const b = String(birimKodu || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) || "AD";
  return `${b}${yil}${String(Math.max(1, Math.trunc(sira))).padStart(9, "0")}`;
}

/** Masada KDV oranı (TA32): kartın Adisyon KDV'si, yoksa ayardaki varsayılan, o da yoksa kartın KDV'si */
export function masaKdvOrani(kartAdisyonKdv: number | null | undefined, ayarVarsayilan: number | null | undefined, kartKdv: number): number {
  if (kartAdisyonKdv !== null && kartAdisyonKdv !== undefined && Number.isFinite(Number(kartAdisyonKdv))) return Number(kartAdisyonKdv);
  if (ayarVarsayilan !== null && ayarVarsayilan !== undefined && Number.isFinite(Number(ayarVarsayilan))) return Number(ayarVarsayilan);
  return Number(kartKdv) || 0;
}

const y2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const y4 = (n: number) => Math.round(n * 10000) / 10000;

/** Porsiyon fiyatı (TA28): porsiyonun kendi fiyatı, yoksa kart fiyatı × çarpan (KDV dahil, 4 hane) */
export const porsiyonFiyati = (kartFiyati: number, carpan: number, porsiyonFiyat?: number | null): number =>
  porsiyonFiyat !== null && porsiyonFiyat !== undefined && Number(porsiyonFiyat) > 0 ? y4(Number(porsiyonFiyat)) : y4(Number(kartFiyati) * (Number(carpan) || 1));

export interface KalemTutar { miktar: number; birimFiyat: number; ikram?: boolean; iptal?: boolean }
/** Kalem tutarı (KDV dahil): ikram / iptal 0 */
export const kalemTutari = (k: KalemTutar): number => (k.ikram || k.iptal ? 0 : y2(Number(k.miktar) * Number(k.birimFiyat)));

/** Adisyon toplamı: kalemler + servis ücreti (TA29, yalnız açıkken; ikram / iptal hariç, oran %) */
export function adisyonToplami(kalemler: KalemTutar[], servisOrani?: number | null) {
  const ara = y2(kalemler.reduce((t, k) => t + kalemTutari(k), 0));
  const servis = servisOrani && servisOrani > 0 ? y2((ara * servisOrani) / 100) : 0;
  return { ara, servis, toplam: y2(ara + servis), ikram: y2(kalemler.filter((k) => k.ikram && !k.iptal).reduce((t, k) => t + y2(Number(k.miktar) * Number(k.birimFiyat)), 0)) };
}

/** Eşit bölme (TA35): toplam kişi sayısına; kuruş artığı ilk paylara 1'er kuruş */
export function esitBol(toplam: number, kisi: number): number[] {
  const n = Math.trunc(kisi);
  if (!(n >= 1)) throw new Error("Kişi sayısı en az 1 olmalı.");
  const kurus = Math.round(toplam * 100);
  const taban = Math.floor(kurus / n), artik = kurus - taban * n;
  return Array.from({ length: n }, (_, i) => (taban + (i < artik ? 1 : 0)) / 100);
}

/** Açık kalma süresi (dakika) → "1 sa 05 dk" / "45 dk" */
export function sureYaz(dakika: number): string {
  const d = Math.max(0, Math.floor(dakika));
  return d >= 60 ? `${Math.floor(d / 60)} sa ${String(d % 60).padStart(2, "0")} dk` : `${d} dk`;
}

// ───────────── Sipariş (D3) ─────────────

/**
 * Ürünün masadaki taban fiyatı (TA31 / TA32, KDV dahil): bölgenin fiyat listesindeki fiyat, yoksa kartın fiyatı.
 * Kartta fiyat KDV dahil yazılıysa olduğu gibi (masada yalnız KDV ayrımı değişir); KDV hariç yazılıysa masa KDV'si eklenir.
 */
export function masaTabanFiyati(k: { satisFiyati: number | null; listeFiyati?: number | null; fiyatKdvDahil: boolean }, masaKdv: number): number | null {
  const f = k.listeFiyati !== null && k.listeFiyati !== undefined ? Number(k.listeFiyati) : k.satisFiyati === null ? null : Number(k.satisFiyati);
  if (f === null || !Number.isFinite(f) || f <= 0) return null;
  return k.fiyatKdvDahil ? y4(f) : y4(f * (1 + (Number(masaKdv) || 0) / 100));
}

export interface SecenekTanimi { secenekId: number; ad: string; ekFiyat: number; aktif?: boolean }
export interface SecenekGrubuTanimi { sgId: number; ad: string; zorunlu: boolean; coklu: boolean; aktif?: boolean; secenekler: SecenekTanimi[] }
export interface SecimSatiri { sgId: number; grup: string; secenekId: number; ad: string; ekFiyat: number }

/**
 * Seçenek seçimi denetimi (TA28). Yalnız ürüne bağlı, etkin grup ve seçenekler; zorunlu grupta en az bir (tek seçimde tam bir),
 * tek seçim grubunda en çok bir. Etkin seçeneği kalmamış zorunlu grup sorulmaz. Dönüş: sıralı seçimler + toplam ek fiyat ya da hata.
 */
export function secimDenetle(gruplar: SecenekGrubuTanimi[], secilenIdler: number[] | null | undefined): { hata: string } | { secimler: SecimSatiri[]; ekFiyat: number } {
  const secilen = [...new Set((secilenIdler || []).map(Number).filter((x) => Number.isInteger(x) && x > 0))];
  if (secilen.length > 20) return { hata: "En çok 20 seçenek seçilebilir." };
  const etkin = gruplar.filter((g) => g.aktif !== false);
  const bulunan = new Set<number>();
  const secimler: SecimSatiri[] = [];
  for (const g of etkin) {
    const secenekler = g.secenekler.filter((s) => s.aktif !== false);
    const buGrup = secenekler.filter((s) => secilen.includes(s.secenekId));
    buGrup.forEach((s) => bulunan.add(s.secenekId));
    if (g.zorunlu && secenekler.length && !buGrup.length) return { hata: `"${g.ad}" seçilmeli.` };
    if (!g.coklu && buGrup.length > 1) return { hata: `"${g.ad}" için tek seçenek seçilebilir.` };
    for (const s of buGrup) secimler.push({ sgId: g.sgId, grup: g.ad, secenekId: s.secenekId, ad: s.ad, ekFiyat: y2(Number(s.ekFiyat) || 0) });
  }
  const yabanci = secilen.find((x) => !bulunan.has(x));
  if (yabanci !== undefined) return { hata: "Seçilen seçenek bu ürüne ait değil ya da pasif." };
  return { secimler, ekFiyat: y2(secimler.reduce((t, s) => t + s.ekFiyat, 0)) };
}

/** Seçimlerin mutfak / adisyon yazısı: "Pişme derecesi: Orta · Ekstralar: Ekstra kaşar (+25,00), Acı sos (+5,00)" */
export function secimMetni(secimler: SecimSatiri[] | null | undefined): string {
  const gruplar = new Map<string, string[]>();
  for (const s of secimler || []) {
    const ek = s.ekFiyat > 0 ? ` (+${s.ekFiyat.toFixed(2).replace(".", ",")})` : "";
    gruplar.set(s.grup, [...(gruplar.get(s.grup) || []), `${s.ad}${ek}`]);
  }
  return [...gruplar].map(([g, l]) => `${g}: ${l.join(", ")}`).join(" · ");
}

/**
 * Kalemin birim fiyatı (KDV dahil): porsiyon fiyatı × garson çarpanı + seçeneklerin ek fiyatı (ek fiyat porsiyondan ve çarpandan
 * bağımsız, adet başına). Çarpan verilmezse 1 (docs/TICARI_ADISYON_YOL_HARITASI.md §12 PC2).
 */
export const kalemBirimFiyati = (taban: number, carpan: number, porsiyonFiyat: number | null | undefined, ekFiyat: number, garsonCarpani = 1): number =>
  y4(porsiyonFiyati(taban, carpan, porsiyonFiyat) * (Number(garsonCarpani) || 1) + (Number(ekFiyat) || 0));

// ───────────── Garson porsiyon çarpanı (§12, 30.11.2026) ─────────────

/** Ürün penceresindeki hızlı porsiyonlar (PC1, AP4): Az, 1, 1,5, Duble (tek tabakta iki porsiyon; "2 adet" ayrı sorulur) */
export const HIZLI_CARPANLAR = [0.5, 1, 1.5, 2] as const;
export const CARPAN_ALT = 0.25;
export const CARPAN_UST = 20;
const sayiYazisi = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");

/** Çarpan denetimi (PC1): 0,25 ile 20 arası, en çok 2 ondalık. Dönüş: hata metni ya da null */
export function carpanDenetle(c: unknown): string | null {
  const m = Number(String(c ?? "").replace(",", "."));
  if (!Number.isFinite(m) || m < CARPAN_ALT - 1e-9 || m > CARPAN_UST + 1e-9) return `Porsiyon çarpanı ${sayiYazisi(CARPAN_ALT)} ile ${CARPAN_UST} arasında olmalı.`;
  if (Math.abs(m * 100 - Math.round(m * 100)) > 1e-6) return "Porsiyon çarpanı en çok 2 ondalık olabilir.";
  return null;
}

/** Çarpanın yazısı (PC3, §18 AP4): 1 → null, 0,5 → "AZ", 2 → "DUBLE", öbürleri "1,5 PORSİYON" */
export function carpanYazisi(c: number): string | null {
  const m = Math.round(Number(c) * 100) / 100;
  if (!(m > 0) || m === 1) return null;
  if (m === 0.5) return "AZ";
  if (m === 2) return "DUBLE";
  return `${sayiYazisi(m)} PORSİYON`;
}

/** Adetli kalemin porsiyon yazısı: çarpan 1 ise tanımlı porsiyonun adı (yoksa yazı yok), değilse çarpan yazısı */
export const kalemPorsiyonAdi = (porsiyonAd: string | null | undefined, c: number): string | null =>
  (Math.round(Number(c) * 100) / 100 === 1 ? (porsiyonAd ? String(porsiyonAd).slice(0, 30) : null) : carpanYazisi(c));

/**
 * Kartın biriminde yazılan porsiyonlu kalemin yazısı (PC7, §18 AP3; tartılı ürün ve "1 porsiyon = N adet"): satırın miktarı kg / adet olduğu
 * için kaç tabak olduğu yazıda durur. 1 adet → çarpan yazısı ("AZ", "1,5 PORSİYON", "DUBLE"; 1 ise porsiyonun adı); 2 adet × 1,5 →
 * "2 × 1,5 PORSİYON", 2 adet × 1 → "2 PORSİYON"; birden çok porsiyon tanımında "2 × Büyük".
 */
export function tartiliPorsiyonYazisi(adet: number, carpan: number, porsiyonAd: string | null | undefined, cokPorsiyon: boolean): string | null {
  const n = Math.round(Number(adet) * 100) / 100;
  if (n === 1) return kalemPorsiyonAdi(porsiyonAd, carpan);
  if (cokPorsiyon && porsiyonAd) return `${sayiYazisi(n)} × ${porsiyonAd}`.slice(0, 30);
  const c = carpanYazisi(carpan);
  return c ? `${sayiYazisi(n)} × ${c}`.slice(0, 30) : `${sayiYazisi(n)} PORSİYON`;
}

/**
 * Tezgahtan masaya giden kalemin porsiyon yazısı (§15 RD28): "2 PORSİYON (500 gr)", "1,2 PORSİYON (300 gr)", "0,5 PORSİYON (4 adet)".
 * Porsiyon sayısı = miktar / porsiyon miktarı (en çok 2 ondalık gösterilir; miktar kartın biriminde aynen yazılır). En çok 30 karakter.
 */
export function tezgahPorsiyonYazisi(miktar: number, porsiyonMiktari: number, birim: string): string {
  const sayi = porsiyonMiktari > 0 ? miktar / porsiyonMiktari : 0;
  const adet = !/^(kg|gr|g)$/i.test(String(birim ?? "").trim());
  const ne = adet ? `${String(Math.round(miktar * 10000) / 10000).replace(".", ",")} adet` : porsiyonMiktariYazisi(miktar, birim);
  return `${sayiYazisi(sayi)} PORSİYON (${ne})`.slice(0, 30);
}

/** Tartılı ürünün porsiyon miktarı yazısı: Kg kartında 0,25 → "250 gr", 1,5 → "1,5 kg"; Gr kartında 250 → "250 gr" */
export function porsiyonMiktariYazisi(miktar: number, birim: string): string {
  const kg = /^kg$/i.test(String(birim ?? "").trim());
  const yaz = (n: number) => String(Math.round(n * 10000) / 10000).replace(".", ",");
  if (kg && miktar < 1) return `${yaz(Math.round(miktar * 10000) / 10)} gr`;
  return `${yaz(miktar)} ${kg ? "kg" : "gr"}`;
}

/**
 * Tartılı ürünün porsiyonlu kalemi (PC5–PC7): kalem kartın biriminde yazılır. miktar = porsiyon sayısı × porsiyon miktarı;
 * tutar = porsiyon fiyatı × porsiyon sayısı + ek fiyat × adet (kuruşa yuvarlı); birim fiyat 4 hane, miktar × birim fiyat kuruşu tam
 * tutarı verecek biçimde seçilir. Dönüş: miktar, birim fiyat, tutar ya da hata.
 */
export function tartiliPorsiyonKalemi(g: { porsiyonMiktari: number; porsiyonFiyati: number; sayi: number; adet?: number; ekFiyat?: number }):
  { miktar: number; birimFiyat: number; tutar: number } | { hata: string } {
  const pm = Number(g.porsiyonMiktari), pf = Number(g.porsiyonFiyati), s = Number(g.sayi);
  if (!(pm > 0)) return { hata: "Porsiyon miktarı tanımlı değil." };
  if (!(pf > 0)) return { hata: "Restoran porsiyon fiyatı girilmemiş (Tanımlar › Ürün porsiyon)." };
  if (!(s > 0)) return { hata: "Porsiyon sayısı 0'dan büyük olmalı." };
  const miktar = y4(s * pm);
  if (!(miktar > 0)) return { hata: "Porsiyon miktarı çok küçük." };
  const tutar = y2(pf * s + (Number(g.ekFiyat) || 0) * (Number(g.adet) || 1));
  // Birim fiyat 4 hane (kalem kolonu): son hane tutarı kuruş oynatabilir; yakın değerlerden tutarı tam veren, yoksa en yakını seçilir.
  // Miktar 100'e kadar (Kg kartında 100 kg) her zaman tam tutar; Gr kartında büyük gramajda en çok miktar × 0,00005 TL sapabilir
  const ilk = y4(tutar / miktar);
  let bf = ilk, fark = Infinity;
  for (let d = -5; d <= 5; d++) {
    const aday = y4(ilk + d / 10000);
    const f = Math.abs(y2(miktar * aday) - tutar);
    if (aday > 0 && (f < fark - 1e-9 || (Math.abs(f - fark) < 1e-9 && Math.abs(d) < Math.abs(Math.round((bf - ilk) * 10000))))) { bf = aday; fark = f; }
  }
  return { miktar, birimFiyat: bf, tutar: y2(miktar * bf) };
}

/** Sipariş miktarı: tartılı (Kg / Gr) üründe 0'dan büyük, en çok 3 ondalık; öbür ürünlerde 1–999 tam sayı */
export function siparisMiktariDenetle(miktar: unknown, tartili: boolean): string | null {
  const m = Number(String(miktar ?? "").replace(",", "."));
  if (!Number.isFinite(m) || m <= 0) return "Miktar 0'dan büyük olmalı.";
  if (tartili) return m > 99999 || Math.abs(m * 1000 - Math.round(m * 1000)) > 1e-6 ? "Tartılı üründe miktar en çok 3 ondalık ve 99.999'dan küçük olmalı." : null;
  return Number.isInteger(m) && m <= 999 ? null : "Adetli üründe miktar 1 ile 999 arasında tam sayı olmalı (yarım porsiyon için porsiyon seçin).";
}

/** Masa kutusunun durumu: boş / dolu / hesap istendi (TA26) */
/**
 * Masa kutusunun görünümü (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md MS2): boş / oturuldu (açık adisyon, iptal dışı kalem yok) /
 * dolu (siparişli) / hesap istendi. kalemSayisi verilmezse (eski çağrı) açık adisyon dolu sayılır.
 */
export type MasaGorunum = "bos" | "oturuldu" | "dolu" | "hesap";
export const masaGorunumu = (durum: number | null | undefined, kalemSayisi?: number | null): MasaGorunum =>
  durum === null || durum === undefined ? "bos" : durum === ADISYON_DURUM.HESAP_ISTENDI ? "hesap" : kalemSayisi === 0 ? "oturuldu" : "dolu";
/** Siparişsiz kapanan (oturulup kalkılan) masa adisyonunun açıklaması (MS4); raporda iptal sayılmaz */
export const MASA_BOS_KAPANIS = "Sipariş verilmeden kalkıldı";

// ───────────── Masa işlemleri (D6) ─────────────

/** İptal / ikram nedenleri (TA27): listeden seçilir, "Diğer"de açıklama zorunlu; rapora düşer */
export const IPTAL_NEDENLERI = ["Müşteri vazgeçti", "Yanlış sipariş", "Ürün kalmadı", "Bekleme uzun sürdü", "Ürün beğenilmedi", "Diğer"] as const;
export const IKRAM_NEDENLERI = ["İşletme ikramı", "Müşteri memnuniyeti", "Bekleme özrü", "Personel", "Diğer"] as const;

/** Neden verilmeden yapılan iptal / ikramın kayıttaki nedeni (§15 RD4: yalnız "Emin misiniz?" onayı) */
export const NEDENSIZ = "—";

/**
 * Neden metni: listedeki seçim (+ isteğe bağlı açıklama); "Diğer"de en az 3 karakter açıklama. Dönüş: metin ya da hata.
 * §15 RD4 (01.12.2026): neden artık zorunlu değil — seçim boşsa açıklama (varsa) ya da "—" yazılır; listede olmayan dolu seçim yine hata.
 */
export function nedenMetni(liste: readonly string[], secim: unknown, aciklama?: unknown): { metin: string } | { hata: string } {
  const s = String(secim ?? "").trim();
  const a = String(aciklama ?? "").trim().replace(/\s+/g, " ");
  if (!s) return { metin: (a || NEDENSIZ).slice(0, 200) };
  if (!liste.includes(s)) return { hata: "Neden listeden seçilmeli." };
  if (s === "Diğer" && a.length < 3) return { hata: "\"Diğer\" seçildiyse açıklama yazılmalı (en az 3 karakter)." };
  const metin = s === "Diğer" ? `Diğer: ${a}` : a ? `${s}: ${a}` : s;
  return { metin: metin.slice(0, 200) };
}

/**
 * Kalemin bir kısmına işlem (ikram / iptal / taşıma): verilmezse tamamı. Adetli üründe 1..miktar tam sayı; tartılı (Kg / Gr)
 * üründe yalnız tamamı (tartılan ürün bölünmez). Dönüş: işlem miktarı ya da hata.
 */
export function kismiMiktar(toplam: number, istenen: unknown, tartili: boolean): { miktar: number; tamami: boolean } | { hata: string } {
  if (istenen === undefined || istenen === null || String(istenen) === "") return { miktar: toplam, tamami: true };
  const m = Number(String(istenen).replace(",", "."));
  if (!Number.isFinite(m) || m <= 0) return { hata: "Miktar 0'dan büyük olmalı." };
  if (Math.abs(m - toplam) < 1e-9) return { miktar: toplam, tamami: true };
  if (tartili) return { hata: "Tartılı üründe kalemin tamamı seçilmeli." };
  if (!Number.isInteger(m)) return { hata: "Adetli üründe miktar tam sayı olmalı." };
  if (m > toplam) return { hata: `Kalemde ${toplam} adet var.` };
  return { miktar: m, tamami: false };
}

// ───────────── Paket servis / gel-al (D8, TA28) ─────────────

/** Telefon: rakamlar; +90 / 0 öneki atılır, 10 hane (5XX…) saklanır. Geçersizse null */
export function telefonNormal(v: unknown): string | null {
  let d = String(v ?? "").replace(/\D/g, "");
  if (d.startsWith("90") && d.length === 12) d = d.slice(2);
  if (d.startsWith("0") && d.length === 11) d = d.slice(1);
  return /^[2-58]\d{9}$/.test(d) ? d : null;
}
/** 5321234567 → "0532 123 45 67" */
export const telefonYaz = (t: string | null | undefined): string => {
  const d = String(t ?? "");
  return /^\d{10}$/.test(d) ? `0${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 8)} ${d.slice(8)}` : d;
};

/**
 * Paket / gel-al müşterisi: ad zorunlu (2–100); pakette telefon ve adres (5–400) zorunlu, gel-alda telefon isteğe bağlı (yazılırsa
 * geçerli olmalı), adres yok sayılır. Dönüş: temiz değerler ya da hata.
 */
export function paketMusteriDenetle(g: { tur: unknown; ad?: unknown; tel?: unknown; adres?: unknown; not?: unknown }):
  { tur: 2 | 3; ad: string; tel: string | null; adres: string | null; not: string | null } | { hata: string } {
  const tur = Number(g.tur);
  if (tur !== ADISYON_TUR.PAKET && tur !== ADISYON_TUR.GEL_AL) return { hata: "Tür paket ya da gel-al olmalı." };
  const ad = String(g.ad ?? "").trim().replace(/\s+/g, " ");
  if (ad.length < 2) return { hata: "Müşteri adı yazılmalı." };
  if (ad.length > 100) return { hata: "Müşteri adı en çok 100 karakter." };
  const telHam = String(g.tel ?? "").trim();
  const tel = telHam ? telefonNormal(telHam) : null;
  if (telHam && !tel) return { hata: "Telefon numarası geçersiz (ör. 0532 123 45 67)." };
  if (tur === ADISYON_TUR.PAKET && !tel) return { hata: "Paket serviste telefon zorunlu." };
  const adres = tur === ADISYON_TUR.PAKET ? String(g.adres ?? "").trim().replace(/\s+/g, " ") : "";
  if (tur === ADISYON_TUR.PAKET && adres.length < 5) return { hata: "Paket serviste adres yazılmalı." };
  if (adres.length > 400) return { hata: "Adres en çok 400 karakter." };
  const not = String(g.not ?? "").trim().replace(/\s+/g, " ").slice(0, 250) || null;
  return { tur: tur as 2 | 3, ad, tel, adres: adres || null, not };
}

/**
 * Paket durumu geçişi: paket hazırlanıyor → yolda → teslim (yoldayken geri alınabilir: hazırlanıyor); gel-al hazırlanıyor → teslim.
 * Teslim edilmiş paketin durumu değişmez. Dönüş: hata metni ya da null.
 */
export function paketDurumGecisi(tur: number, mevcut: number | null, yeni: unknown): string | null {
  const y = Number(yeni), m = Number(mevcut ?? PAKET_DURUM.HAZIRLANIYOR);
  if (![1, 2, 3].includes(y)) return "Geçersiz paket durumu.";
  if (tur !== ADISYON_TUR.PAKET && tur !== ADISYON_TUR.GEL_AL) return "Bu adisyon paket / gel-al değil.";
  if (m === PAKET_DURUM.TESLIM) return "Teslim edilmiş siparişin durumu değişmez.";
  if (y === m) return `Sipariş zaten "${PAKET_DURUM_ADI[y]}".`;
  if (tur === ADISYON_TUR.GEL_AL) return y === PAKET_DURUM.TESLIM ? null : "Gel-alda yalnız \"Teslim edildi\" seçilir.";
  if (m === PAKET_DURUM.HAZIRLANIYOR) return y === PAKET_DURUM.YOLDA ? null : "Paket önce yola çıkmalı.";
  return null; // yolda → teslim ya da hazırlanıyor (geri al)
}
