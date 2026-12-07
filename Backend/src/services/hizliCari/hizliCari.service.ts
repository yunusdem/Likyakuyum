import { Request } from "express";
import { ApiError } from "../../utils/ApiError.js";
import { CariService } from "../cari.service.js";
import { kullaniciYetkisi } from "../yetki/kullaniciYetkisi.js";
import { telefonYaz } from "../adisyon/adisyonHesap.js";
import { HizliCariSqlRepository as R } from "../../models/hizliCariSql.repository.js";
import { HizliCariSonuc, KAPALI_MESAJI, adDenetle, cariErisilir, telefonDenetle, telefonSecimi, varolanMesaji } from "./hizliCariKural.js";

/**
 * Ödemede kısa yoldan cari (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ2): Restorant Parçalı Ödeme Al › Cari ve Ticari Hızlı Satış › Cari.
 * S15 telefon + Enter → o telefonla kayıtlı cari; yoksa ad + Enter → yeni cari (kod numaratörden) ödemeye bağlanır.
 * S16 aynı telefonla ikinci cari açılmaz: "Bu telefon X adına kayıtlı" denip o cari döner. S18 tahsilat yapabilen herkes;
 * yalnız ad ve telefon yazılır (kişilik: gerçek kişi), ayrıntılar Cari Kart ekranından. Cari sınırlaması olan kullanıcıya kapalı
 * kartın adı gösterilmez.
 */

const baglam = (req: Request) => ({ dbServer: req.user?.dbServer, dbName: req.user?.dbName });
const kullanici = (req: Request): number | undefined => {
  const u = req.user as any;
  const id = Number(u?.userId ?? u?.id);
  return Number.isFinite(id) && id > 0 ? id : undefined;
};

/** Aynı süreçte aynı firmanın açma istekleri sıraya girer: işlem bağlantısı + kayıt bağlantısı havuzu tüketmesin */
const sira = new Map<string, Promise<unknown>>();
function siraIle<T>(anahtar: string, is: () => Promise<T>): Promise<T> {
  const onceki = sira.get(anahtar) ?? Promise.resolve();
  const bu = onceki.catch(() => undefined).then(is);
  const kuyruk = bu.catch(() => undefined);
  sira.set(anahtar, kuyruk);
  void kuyruk.then(() => { if (sira.get(anahtar) === kuyruk) sira.delete(anahtar); });
  return bu;
}

async function telefonlaSec(req: Request, tel10: string) {
  const yetki = await kullaniciYetkisi(req);
  const adaylar = await R.telefonAdaylari(baglam(req), tel10);
  return telefonSecimi(adaylar, tel10, (id) => cariErisilir(yetki, id));
}

const telefonAl = (v: unknown): string => {
  const t = telefonDenetle(v);
  if (t.hata !== undefined) throw ApiError.badRequest(t.hata);
  return t.deger;
};

export const HizliCariService = {
  /** Telefon + Enter: o telefonla kayıtlı (kullanıcıya açık) cari; yoksa cari null */
  async telefonla(req: Request, telefon: unknown): Promise<HizliCariSonuc> {
    const tel = telefonAl(telefon);
    const s = await telefonlaSec(req, tel);
    if (s.kapali) throw ApiError.conflict(KAPALI_MESAJI);
    if (s.cari) return { cari: s.cari, varolan: true, mesaj: `Bu telefon ${s.cari.ad} adına kayıtlı.` };
    return { cari: null, varolan: false, mesaj: "Bu telefonla kayıtlı cari yok; ad soyad yazıp Enter'a basınca yeni cari açılır." };
  },

  /** Ad + Enter: telefon kayıtlıysa o cari (S16), değilse yeni cari (kod boş → numaratör) */
  async ac(req: Request, girdi: { ad?: unknown; telefon?: unknown }): Promise<HizliCariSonuc> {
    const tel = telefonAl(girdi?.telefon);
    const a = adDenetle(girdi?.ad);
    if (a.hata !== undefined) throw ApiError.badRequest(a.hata);
    const ad = a.deger;
    const ctx = baglam(req);
    return siraIle(`${ctx.dbServer || ""}|${ctx.dbName || ""}`, () =>
      R.telefonKilidiyle(ctx, tel, async () => {
        const s = await telefonlaSec(req, tel);
        if (s.kapali) throw ApiError.conflict(KAPALI_MESAJI);
        if (s.cari) return { cari: s.cari, varolan: true, mesaj: varolanMesaji(s.cari.ad) };
        const k = await CariService.createCariKart({ kod: "", ad, telefon: telefonYaz(tel), kisilikTipi: 1 }, ctx, kullanici(req));
        return {
          cari: { id: Number(k.id), kod: String(k.kod ?? "").trim(), ad: String(k.ad ?? ad).trim(), telefon: k.telefon ?? telefonYaz(tel) },
          varolan: false,
          mesaj: `Yeni cari açıldı: ${String(k.kod ?? "").trim()} · ${String(k.ad ?? ad).trim()}`,
        };
      })
    );
  },
};
