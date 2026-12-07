import { Request, Response, NextFunction } from "express";
import { ApiError } from "../utils/ApiError.js";
import { adisyonHatasi } from "../services/adisyon/hataSarmal.js";
import { baglam, kimlik, sar } from "./adisyon.controller.js";
import { QrMenuService as Q, kokenGecerli, menuAdresi } from "../services/adisyon/qrMenu.service.js";
import { afisPdf, menuPdf } from "../services/adisyon/qrMenuPdf.js";
import { gorselIstegi } from "../services/adisyon/urunGorseli.js";

/** Genel QR menü uçları (docs/TICARI_ADISYON_YOL_HARITASI.md §13): personel tarafı Restorant yöneticisine, açık taraf girişsiz */
type Resim = { id: number; buf: Buffer; tur: string };

/** Görsel yanıtı: sürümlü (?v=) adres tarayıcıda 7 gün; başka sitedeki arayüz de gösterebilsin diye CORP cross-origin */
/** ozel (§17 İ1): jetonlu ve sürümlü (masa ekranı / garson / misafir görseli): yalnız o tarayıcıda 7 gün */
export function resimGonder(req: Request, res: Response, r: Resim, onbellek: "acik" | "surumlu" | "personel" | "ozel") {
  const etag = `"qm${r.id}"`;
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", onbellek === "surumlu" ? "public, max-age=604800, immutable" : onbellek === "acik" ? "public, max-age=300"
    : onbellek === "ozel" ? "private, max-age=604800, immutable" : "private, max-age=60");
  if (req.headers["if-none-match"] === etag) { res.status(304).end(); return; }
  res.type(r.tur).send(r.buf);
}

export const dosyaUcu = (f: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, next: NextFunction) => {
  f(req, res).catch((e) => adisyonHatasi(e, next, `${req.method} ${req.originalUrl.split("?")[0]}`));
};

const pdfGonder = (res: Response, b: Buffer, ad: string) => {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${ad}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(b);
};

/** QR'a yazılacak adres: arayüzün kökeni (istekten, denetlenir) + müşteri no (sunucu bilmiyorsa istemcininki) + anahtar */
const adresKur = (req: Request, v: { musteriNo: string | null; anahtar: string }) => {
  const koken = kokenGecerli(req.query.koken);
  const no = v.musteriNo || String(req.query.m || "").trim().slice(0, 40);
  return koken && no ? menuAdresi(koken, no, v.anahtar) : null;
};

export const QrMenuController = {
  durum: sar(async (req) => Q.durum(baglam(req))),
  kaydet: sar(async (req) => Q.kaydet(baglam(req), req.body || {})),
  anahtarYenile: sar(async (req) => Q.anahtarYenile(baglam(req))),
  logoYaz: sar(async (req) => Q.logoYaz(baglam(req), req.body?.resim ?? null)),
  urunler: sar(async (req) => Q.urunler(baglam(req))),
  gizle: sar(async (req) => Q.gizle(baglam(req), kimlik(req), req.body?.gizli)),
  oneCikar: sar(async (req) => Q.oneCikar(baglam(req), kimlik(req), req.body?.one)),
  gruplar: sar(async (req) => Q.gruplar(baglam(req))),
  grupSirasi: sar(async (req) => Q.grupSirasiKaydet(baglam(req), req.body?.sira)),
  kapakYaz: sar(async (req) => Q.kapakYaz(baglam(req), req.body?.resim ?? null)),
  personelKapagi: dosyaUcu(async (req, res) => resimGonder(req, res, await Q.personelKapagi(baglam(req)), "personel")),
  urunResmi: sar(async (req) => Q.urunResmi(baglam(req), kimlik(req), req.body?.resim ?? null)),
  onizleme: sar(async (req) => Q.onizleme(baglam(req))),
  personelResmi: dosyaUcu(async (req, res) => resimGonder(req, res, await Q.personelResmi(baglam(req), kimlik(req)), "personel")),
  personelLogosu: dosyaUcu(async (req, res) => resimGonder(req, res, await Q.personelLogosu(baglam(req)), "personel")),
  /** Masa ekranı ürün görseli (§17 İ1): Adisyon'u kullanan her personel (yönetici şartı yok); sürümlü adres 7 gün özel önbellek */
  urunGorseli: dosyaUcu(async (req, res) => {
    const g = gorselIstegi(req.params.id, req.query.v);
    if (!g) throw ApiError.notFound("Görsel yok.");
    resimGonder(req, res, await Q.urunGorseli(baglam(req), g.id, g.surum), g.surum ? "ozel" : "personel");
  }),
  menuPdf: dosyaUcu(async (req, res) => {
    const v = await Q.pdfVerisi(baglam(req));
    pdfGonder(res, await menuPdf({ menu: v.menu, adres: adresKur(req, v), resim: v.resim, logo: v.logo }), "menu.pdf");
  }),
  afisPdf: dosyaUcu(async (req, res) => {
    const v = await Q.pdfVerisi(baglam(req));
    const adres = adresKur(req, v);
    if (!adres) throw ApiError.badRequest("Menü adresi kurulamadı: müşteri no bilinmiyor.");
    pdfGonder(res, await afisPdf({ menu: v.menu, adres, logo: v.logo }), "qr-menu-afis.pdf");
  }),
};
