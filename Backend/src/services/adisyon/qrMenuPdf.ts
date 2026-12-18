import path from "node:path";
import { existsSync } from "node:fs";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { yaziTipleri } from "../belge/belgeMotor.js";
import { AcikMenu, AcikUrun, resimTuru } from "./qrMenu.service.js";
import { acikTon, basHarf, paraYazisi } from "./qrMenuKural.js";

/**
 * Genel QR menünün PDF'leri (docs/TICARI_ADISYON_YOL_HARITASI.md §13 QM8): A4 menü (gruplu; görsel + ad + fiyat, üstte güncel menü
 * QR'ı) ve A4 QR afişi. pdfkit yalnız JPEG / PNG çizer: öbür türler ve görselsiz ürünler baş harfli yer tutucuyla.
 */
const A4 = { w: 595.28, h: 841.89 };
const KENAR = 36;
const GENISLIK = A4.w - 2 * KENAR;
const fontKlasoru = path.join(process.env.WINDIR || "C:/Windows", "Fonts");
const ilkVar = (l: (string | undefined)[]) => l.find((f): f is string => !!f && existsSync(f));

function fontlar() {
  const f = yaziTipleri();
  const serif = ilkVar([path.join(fontKlasoru, "georgiab.ttf"), "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf", "/usr/share/fonts/truetype/liberation2/LiberationSerif-Bold.ttf"]) || f.kalin;
  return { ...f, serif };
}

const pdfCizer = (b: Buffer | null) => { const t = resimTuru(b); return t === "image/jpeg" || t === "image/png"; };
const bugun = () => new Date().toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric" });

function belge(baslik: string, kenar: number) {
  const doc = new PDFDocument({ size: "A4", margin: kenar, bufferPages: true, info: { Title: baslik, Author: baslik, Creator: "Likya" } });
  const parcalar: Buffer[] = [];
  doc.on("data", (c: Buffer) => parcalar.push(c));
  const bitti = new Promise<Buffer>((tamam, hata) => { doc.on("end", () => tamam(Buffer.concat(parcalar))); doc.on("error", hata); });
  return { doc, bitti };
}
/** Yazı tipinde ₺ yoksa "TL" */
const liraSimgesi = (doc: PDFKit.PDFDocument) => ((doc as any)._font?.font?.hasGlyphForCodePoint?.(0x20ba) ? "₺" : "TL");

export interface MenuPdfGirdisi { menu: AcikMenu; adres: string | null; resim: (id: number) => Promise<Buffer | null>; logo: () => Promise<Buffer | null> }

export async function menuPdf(v: MenuPdfGirdisi): Promise<Buffer> {
  const F = fontlar();
  const { menu } = v;
  const { doc, bitti } = belge(`${menu.baslik} — Menü`, KENAR);
  doc.font(F.normal);
  const TL = liraSimgesi(doc);
  const renk = menu.renk;

  // ── Üst: logo, başlık, not, güncel menü QR'ı ──
  let y = KENAR;
  let x = KENAR;
  const logo = await v.logo().catch(() => null);
  if (logo && pdfCizer(logo)) {
    try { doc.image(logo, KENAR, y, { fit: [62, 62], align: "center", valign: "center" }); x = KENAR + 76; } catch { /* bozuk logo */ }
  }
  const qrW = v.adres ? 76 : 0;
  const baslikW = GENISLIK - (x - KENAR) - (qrW ? qrW + 16 : 0);
  doc.font(F.serif).fontSize(25).fillColor("#111827").text(menu.baslik, x, y + 4, { width: baslikW });
  doc.font(F.kalin).fontSize(9.5).fillColor(renk).text("MENÜ", x, doc.y + 3, { width: baslikW, characterSpacing: 3 });
  if (menu.not) doc.font(F.normal).fontSize(9.5).fillColor("#6b7280").text(menu.not, x, doc.y + 4, { width: baslikW });
  let alt = Math.max(doc.y, y + (x > KENAR ? 62 : 0));
  if (v.adres) {
    const qr = await QRCode.toBuffer(v.adres, { type: "png", margin: 0, width: 360, errorCorrectionLevel: "M", color: { dark: "#111827", light: "#ffffff" } });
    const qx = A4.w - KENAR - qrW;
    doc.image(qr, qx, y, { width: qrW });
    doc.font(F.normal).fontSize(7).fillColor("#6b7280").text("Güncel menü için okutun", qx - 14, y + qrW + 4, { width: qrW + 28, align: "center" });
    alt = Math.max(alt, doc.y);
  }
  y = alt + 12;
  doc.moveTo(KENAR, y).lineTo(A4.w - KENAR, y).lineWidth(2).strokeColor(renk).stroke();
  y += 20;

  // ── Gruplar: 3 sütunlu kartlar ──
  const SUTUN = 3;
  const ARA = 14;
  const KW = (GENISLIK - ARA * (SUTUN - 1)) / SUTUN;
  const RH = 112;
  const ALT_SINIR = A4.h - KENAR - 24;
  const adSatiri = () => { doc.font(F.kalin).fontSize(10.5); return doc.currentLineHeight(true); };
  const adYuksekligi = (ad: string) => { const s = adSatiri(); return Math.min(doc.heightOfString(ad, { width: KW }), s * 2 + 0.5); };
  // Ürün açıklaması (§19 QA3): ad altında küçük gri yazı, en çok 3 satır (fazlası … ile kesilir)
  const aciklamaYuksekligi = (u: AcikUrun) => {
    if (!u.aciklama) return 0;
    doc.font(F.normal).fontSize(8.5);
    return Math.min(doc.heightOfString(u.aciklama, { width: KW }), doc.currentLineHeight(true) * 3 + 0.5) + 3;
  };
  const kartYuksekligi = (u: AcikUrun) => RH + 8 + adYuksekligi(u.ad) + 4 + aciklamaYuksekligi(u) + (u.porsiyonlar.length ? u.porsiyonlar.length * 12.5 : 15);

  const kartCiz = async (u: AcikUrun, kx: number, ky: number) => {
    const buf = u.resim ? await v.resim(u.id).catch(() => null) : null;
    doc.save();
    doc.roundedRect(kx, ky, KW, RH, 9).clip();
    let cizildi = false;
    if (buf && pdfCizer(buf)) {
      try { doc.image(buf, kx, ky, { cover: [KW, RH], align: "center", valign: "center" }); cizildi = true; } catch { /* bozuk görsel */ }
    }
    if (!cizildi) {
      doc.rect(kx, ky, KW, RH).fill(acikTon(renk, 0.1));
      doc.font(F.serif).fontSize(42).fillColor(acikTon(renk, 0.45)).text(basHarf(u.ad), kx, ky + RH / 2 - 27, { width: KW, align: "center", lineBreak: false });
    }
    doc.restore();
    doc.roundedRect(kx, ky, KW, RH, 9).lineWidth(0.5).strokeColor("#e5e7eb").stroke();
    if (u.one) {
      // Öne çıkan rozeti (QM13): görselin sol üstünde renkli hap
      doc.font(F.kalin).fontSize(7.5);
      const yazi = "ÖNE ÇIKAN";
      const w = doc.widthOfString(yazi, { characterSpacing: 0.6 }) + 14;
      doc.roundedRect(kx + 8, ky + 8, w, 15, 7.5).fill(renk);
      doc.fillColor("#ffffff").text(yazi, kx + 8, ky + 12, { width: w, align: "center", characterSpacing: 0.6, lineBreak: false });
    }
    let ty = ky + RH + 8;
    const ah = adYuksekligi(u.ad);
    doc.font(F.kalin).fontSize(10.5).fillColor("#111827").text(u.ad, kx, ty, { width: KW, height: ah, ellipsis: true });
    ty += ah + 4;
    const acH = aciklamaYuksekligi(u);
    if (acH) {
      doc.font(F.normal).fontSize(8.5).fillColor("#6b7280").text(u.aciklama!, kx, ty, { width: KW, height: acH - 3, ellipsis: true });
      ty += acH;
    }
    if (u.porsiyonlar.length) {
      for (const p of u.porsiyonlar) {
        doc.font(F.normal).fontSize(9).fillColor("#4b5563").text(p.ad, kx, ty, { width: KW * 0.55, lineBreak: false, ellipsis: true });
        doc.font(F.kalin).fontSize(9.5).fillColor(renk).text(paraYazisi(p.fiyat, TL), kx, ty - 0.5, { width: KW, align: "right", lineBreak: false });
        ty += 12.5;
      }
    } else {
      doc.font(F.kalin).fontSize(12).fillColor(renk).text(paraYazisi(u.fiyat, TL), kx, ty, { width: KW, lineBreak: false });
    }
  };

  if (!menu.gruplar.length) {
    doc.font(F.normal).fontSize(12).fillColor("#6b7280").text("Menüde gösterilecek ürün yok.", KENAR, y, { width: GENISLIK, align: "center" });
  }
  for (const g of menu.gruplar) {
    const ilkSatir = Math.max(...g.urunler.slice(0, SUTUN).map(kartYuksekligi));
    if (y + 34 + ilkSatir > ALT_SINIR && y > KENAR + 40) { doc.addPage(); y = KENAR; }
    doc.font(F.serif).fontSize(16).fillColor(renk).text(g.ad.toLocaleUpperCase("tr"), KENAR, y, { width: GENISLIK, characterSpacing: 1 });
    y = doc.y + 4;
    doc.moveTo(KENAR, y).lineTo(A4.w - KENAR, y).lineWidth(0.6).strokeColor("#e5e7eb").stroke();
    y += 12;
    for (let i = 0; i < g.urunler.length; i += SUTUN) {
      const satir = g.urunler.slice(i, i + SUTUN);
      const h = Math.max(...satir.map(kartYuksekligi));
      if (y + h > ALT_SINIR) {
        doc.addPage();
        y = KENAR;
        doc.font(F.normal).fontSize(9).fillColor("#9ca3af").text(`${g.ad} (devam)`, KENAR, y, { width: GENISLIK });
        y = doc.y + 8;
      }
      for (let j = 0; j < satir.length; j++) await kartCiz(satir[j], KENAR + j * (KW + ARA), y);
      y += h + 16;
    }
    y += 8;
  }

  // ── Alt bilgi: başlık + tarih, sayfa ──
  const aralik = doc.bufferedPageRange();
  for (let i = aralik.start; i < aralik.start + aralik.count; i++) {
    doc.switchToPage(i);
    const eski = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font(F.normal).fontSize(8).fillColor("#9ca3af");
    doc.text(`${menu.baslik} · Fiyat listesi tarihi ${bugun()}`, KENAR, A4.h - KENAR - 6, { width: GENISLIK * 0.75, lineBreak: false, ellipsis: true });
    doc.text(`${i - aralik.start + 1} / ${aralik.count}`, KENAR, A4.h - KENAR - 6, { width: GENISLIK, align: "right", lineBreak: false });
    doc.page.margins.bottom = eski;
  }
  doc.end();
  return bitti;
}

export interface AfisPdfGirdisi { menu: Pick<AcikMenu, "baslik" | "not" | "renk">; adres: string; logo: () => Promise<Buffer | null> }

/** A4 QR afişi: logo, başlık, büyük QR, okutma yönergesi */
export async function afisPdf(v: AfisPdfGirdisi): Promise<Buffer> {
  const F = fontlar();
  const { menu } = v;
  const { doc, bitti } = belge(`${menu.baslik} — QR Menü`, 0);
  const renk = menu.renk;
  const IC = 56;
  const W = A4.w - 2 * IC;
  doc.rect(0, 0, A4.w, 14).fill(renk);
  let y = 72;
  const logo = await v.logo().catch(() => null);
  if (logo && pdfCizer(logo)) {
    try { doc.image(logo, (A4.w - 112) / 2, y, { fit: [112, 112], align: "center", valign: "center" }); y += 126; } catch { /* bozuk logo */ }
  }
  doc.font(F.serif).fontSize(34).fillColor("#111827").text(menu.baslik, IC, y, { width: W, align: "center" });
  y = doc.y + 6;
  doc.font(F.kalin).fontSize(13).fillColor(renk).text("QR MENÜ", IC, y, { width: W, align: "center", characterSpacing: 6 });
  y = doc.y + 34;
  const QS = 270;
  const qx = (A4.w - QS) / 2;
  doc.roundedRect(qx - 20, y - 20, QS + 40, QS + 40, 20).lineWidth(3).strokeColor(renk).stroke();
  const qr = await QRCode.toBuffer(v.adres, { type: "png", margin: 0, width: 1080, errorCorrectionLevel: "M", color: { dark: "#111827", light: "#ffffff" } });
  doc.image(qr, qx, y, { width: QS });
  y += QS + 20 + 36;
  doc.font(F.kalin).fontSize(19).fillColor("#111827").text("Menümüzü görmek için", IC, y, { width: W, align: "center" });
  y = doc.y + 4;
  doc.font(F.normal).fontSize(13).fillColor("#4b5563").text("telefonunuzun kamerasıyla QR kodu okutun", IC, y, { width: W, align: "center" });
  y = doc.y + 16;
  doc.font(F.normal).fontSize(8.5).fillColor("#9ca3af").text(v.adres, IC, y, { width: W, align: "center" });
  if (menu.not) doc.font(F.normal).fontSize(10.5).fillColor("#6b7280").text(menu.not, IC, A4.h - 64, { width: W, align: "center", lineBreak: false, ellipsis: true });
  doc.rect(0, A4.h - 14, A4.w, 14).fill(renk);
  doc.end();
  return bitti;
}
