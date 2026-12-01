import type { AdisyonAyrinti, HesapDurumu } from "../../services/adisyonService";
import { esitBol, telefonYaz } from "../../../Backend/src/services/adisyon/adisyonHesap";

/**
 * Hesap / kurye fişi üreticisi (saf). adisyonKasa.tsx'ten ayrıldı (26.11.2026): mutfak yazıcı istasyonu da kullanır —
 * garson "Hesap iste"ye basınca hesap fişi kasadaki yazıcıdan kendiliğinden çıkar (TA34).
 */
const p2 = (n: number) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kacis = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

const tartiliMi = (birim: string) => /^(kg|gr|g)$/i.test(String(birim ?? "").trim());
const miktarYaz = (m: number) => (Math.round(m * 10000) / 10000).toLocaleString("tr-TR", { maximumFractionDigits: 4 });

/**
 * Adisyon fişinin satırları (§15 RD9 "toplu"): ödenmemiş, iptal olmayan kalemler; aynı ürün + aynı porsiyon yazısı + aynı seçim +
 * aynı birim fiyat + ikram durumu tek satırda birleşir. Adetli üründe miktarlar toplanır ("3 Ayran"); tartılı (kg) kalemde porsiyon
 * yazısı miktarı anlattığı için yalnız aynı miktarlı kalemler birleşir ve kaç tane olduğu öne yazılır ("2 × 0,375 Kebap (1,5 PORSİYON)").
 */
export function hesapSatirlari(kalemler: AdisyonAyrinti["kalemler"]): { metin: string; tutar: number; ikram: boolean }[] {
  const gruplar = new Map<string, { ad: string; porsiyon: string; secim: string; tartili: boolean; miktar: number; adet: number; tutar: number; ikram: boolean }>();
  for (const k of kalemler.filter((x) => !x.iptal && !x.faturaId)) {
    const tartili = tartiliMi(k.birim);
    const anahtar = [k.stokKartId, k.ad, k.porsiyonAd || "", k.secimMetni || "", Math.round(k.birimFiyat * 10000), k.ikram ? 1 : 0, tartili ? Math.round(k.miktar * 10000) : "adet"].join("|");
    const g = gruplar.get(anahtar);
    if (g) { g.miktar += k.miktar; g.adet += 1; g.tutar += k.tutar; continue; }
    gruplar.set(anahtar, { ad: k.ad, porsiyon: k.porsiyonAd || "", secim: k.secimMetni || "", tartili, miktar: k.miktar, adet: 1, tutar: k.tutar, ikram: !!k.ikram });
  }
  return [...gruplar.values()].map((g) => {
    const ad = `${g.ad}${g.porsiyon ? ` (${g.porsiyon})` : ""}${g.secim ? ` ${g.secim}` : ""}`;
    const metin = g.tartili ? `${g.adet > 1 ? `${g.adet} × ` : ""}${miktarYaz(g.miktar / g.adet)} ${ad}` : `${miktarYaz(g.miktar)} ${ad}`;
    return { metin, tutar: Math.round(g.tutar * 100) / 100, ikram: g.ikram };
  });
}

/** Hesap / adisyon fişi (bilgi amaçlı, mali belge değil): 80 mm düz metin + aynı içerikte HTML */
export function hesapFisi(a: AdisyonAyrinti, h: HesapDurumu, masaAd: string, zaman = new Date()) {
  const G = 38;
  const satir = (sol: string, sag = "") => { const s = sol.slice(0, Math.max(1, G - sag.length - 1)); return s + " ".repeat(Math.max(1, G - s.length - sag.length)) + sag; };
  const orta = (t: string) => { const s = t.slice(0, G); return " ".repeat(Math.floor((G - s.length) / 2)) + s; };
  const cizgi = "-".repeat(G);
  // Paket / gel-al (D8): kurye fişi — müşteri adı, telefon, adres, not
  const paket = a.tur === 2 || a.tur === 3;
  const l: string[] = [orta(paket ? (a.tur === 3 ? "GEL-AL" : "PAKET SERVİS") : "ADİSYON"), orta(paket ? a.adisyonNo : `Masa ${masaAd} · ${a.adisyonNo}`), orta(zaman.toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })), cizgi];
  if (paket) {
    const sar = (on: string, t: string) => { const kelime = String(t).split(/\s+/); let s2 = on; for (const k of kelime) { if ((s2 + " " + k).trim().length > G) { l.push(s2); s2 = "  " + k; } else s2 = (s2 ? s2 + " " : "") + k; } if (s2.trim()) l.push(s2); };
    if (a.musteriAd) l.push(`Müşteri: ${a.musteriAd}`.slice(0, G));
    if (a.musteriTel) l.push(`Tel: ${telefonYaz(a.musteriTel)}`);
    if (a.musteriAdres) sar("Adres:", a.musteriAdres);
    if (a.aciklama) sar("Not:", a.aciklama);
    l.push(cizgi);
  }
  // Uzun ürün adı kesilmez, alt satıra sarılır (toplu satırda porsiyon / seçim de yazıyor)
  const sar2 = (t: string, sag: string) => {
    const gen = G - sag.length - 1;
    if (t.length <= gen) { l.push(satir(t, sag)); return; }
    const kelime = t.split(/\s+/); let s2 = "";
    const parca: string[] = [];
    for (const k of kelime) { if ((s2 + " " + k).trim().length > gen && s2) { parca.push(s2); s2 = "  " + k; } else s2 = (s2 ? s2 + " " : "") + k; }
    if (s2) parca.push(s2);
    parca.forEach((p, i) => l.push(i === parca.length - 1 ? satir(p, sag) : p.slice(0, G)));
  };
  for (const s of hesapSatirlari(a.kalemler)) sar2(s.metin, s.ikram ? "İKRAM" : p2(s.tutar));
  const odenen = Math.round(a.kalemler.filter((x) => !x.iptal && x.faturaId).reduce((t, x) => t + x.tutar, 0) * 100) / 100;
  l.push(cizgi);
  if (odenen > 0) l.push(satir("Önceden ödenen ürünler", p2(odenen)));
  if (h.servis > 0) { l.push(satir("Ara toplam", p2(h.ara))); l.push(satir(`Servis (%${String(a.servisOrani).replace(".", ",")})`, p2(h.servis))); }
  if ((h.indirim || 0) > 0) { if (!(h.servis > 0)) l.push(satir("Ara toplam", p2(h.ara))); l.push(satir(`İndirim${h.indirimTuru === 1 ? ` (%${String(h.indirimDegeri).replace(".", ",")})` : ""}`, `-${p2(h.indirim || 0)}`)); }
  if (Math.abs(h.yuvarlama) > 0.004) l.push(satir("Yuvarlama", p2(h.yuvarlama)));
  l.push(satir("TOPLAM", p2(h.toplam)));
  for (const o of h.odemeler) l.push(satir("Alınan", `-${p2(o.tutar)}`));
  if (h.odemeler.length) l.push(satir("KALAN", p2(h.kalan)));
  // Kişi başı: toplamın eşit payı (ödeme yapan kişi de sayılır; kalan / kişi değil). Kuruş artığı ilk paya (Eşit böl ile aynı)
  if (a.kisiSayisi && a.kisiSayisi > 1 && h.toplam > 0) l.push(satir(`Kişi başı (${a.kisiSayisi})`, p2(esitBol(h.toplam, a.kisiSayisi)[0])));
  const metin = l.join("\r\n") + "\r\n\r\n\r\n";
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Hesap ${kacis(masaAd)}</title><style>@page{size:80mm auto;margin:2mm}body{margin:0;font:12px/1.35 'Courier New',monospace;width:76mm}pre{margin:0;white-space:pre-wrap}</style></head><body><pre>${kacis(l.join("\n"))}</pre></body></html>`;
  return { metin, html };
}
