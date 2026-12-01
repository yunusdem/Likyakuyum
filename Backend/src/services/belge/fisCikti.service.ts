import { BelgeSqlRepository, type DbContext } from "../../models/belgeSql.repository.js";
import { belgeKlasoruGorseli } from "./belgeMotor.js";
import { etkinSablon } from "./sablonDeposu.js";
import { sarrafSablonunaIscilikEkle } from "./sarrafIscilikSablon.js";
import { BelgeGorselService } from "./belgeGorsel.service.js";
import type { BelgeSablon } from "./sablonCekirdek.js";
import { dizaynliTur, turBul, type FisBicimi, type FisTuru } from "./belgeTurleri.js";
import { dizaynOku, dizaynSec, type DizaynKaynagi, type FisDizayni } from "./fisDizayn.js";
import {
  dovizFisVerisi, firmaKimlikOku, perakendeFisVerisi, sarrafFisVerisi, ticariFisVerisi,
  type DovizFisGirdisi, type PerakendeFisGirdisi, type SarrafFisGirdisi, type TicariFisGirdisi,
} from "./fisCiktiVeri.js";
import { paraXmlBilgisiHaritasi } from "./kiymetliMaden.js";

/** Tarayıcının fişi çizmesi için gereken her şey: şablon, veri ve şablondaki görseller (data URL). */
export interface FisCiktisi {
  tur: FisTuru;
  sablon: BelgeSablon;
  veri: Record<string, any>;
  gorseller: Record<string, string>;
  /** Döviz / sarraf fişinde basılan dizayn ve nereden seçildiği (FD3); pencere düğmesi buna göre işaretlenir */
  dizayn?: FisDizayni;
  dizaynKaynagi?: DizaynKaynagi;
}

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" };

/** Şablondaki resim öğelerinin dosyalarını data URL olarak toplar (yazıcı HTML'i tek parça gider). */
export function sablonGorselleri(sablon: BelgeSablon): Record<string, string> {
  const sonuc: Record<string, string> = {};
  for (const o of sablon.ogeler) {
    if (o.tip !== "resim" || sonuc[o.dosya]) continue;
    const bayt = belgeKlasoruGorseli(o.dosya);
    const uzanti = String(o.dosya).split(".").pop()?.toLowerCase() || "";
    if (bayt && MIME[uzanti]) sonuc[o.dosya] = `data:${MIME[uzanti]};base64,${bayt.toString("base64")}`;
  }
  return sonuc;
}

export class FisCiktiService {
  /** Belge türünün etkin şablonu: firmanın kendi şablonu (geçerliyse), yoksa varsayılan. */
  static async sablon(tur: FisTuru, ctx?: DbContext): Promise<BelgeSablon> {
    return (await etkinSablon(tur, ctx)).sablon;
  }

  private static async paketle(tur: FisTuru, veri: Record<string, any>, ctx?: DbContext): Promise<FisCiktisi> {
    const sablon = await this.sablon(tur, ctx);
    return { tur, sablon, veri, gorseller: { ...sablonGorselleri(sablon), ...(await BelgeGorselService.harita(sablon, ctx)) } };
  }

  /**
   * Basılacak dizayn (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md FD3–FD4): istekteki `dizayn` (pencerede seçilen / son seçilen)
   * → kullanıcı kartındaki sabit dizayn → fişin istatistiğinin Fiş Dizayn Tipi → 0.
   */
  static async dizaynCoz(tur: "DOVIZ" | "SARRAF", girdi: any, ctx?: DbContext, kullaniciId?: number | null): Promise<{ dizayn: FisDizayni; kaynak: DizaynKaynagi }> {
    const acik = dizaynOku(girdi?.dizayn);
    if (acik !== null) return { dizayn: acik, kaynak: "PENCERE" };
    const b = await BelgeSqlRepository.fisDizaynBilgisi(
      { tur, fisId: girdi?.fisId ?? null, istatistikId: girdi?.istatistikId ?? null, istatistikKodu: girdi?.istatistikKodu ?? null, kullaniciId: kullaniciId ?? null },
      ctx
    );
    return dizaynSec({ kart: b.kart, istatistik: b.istatistik });
  }

  /** Döviz fişi: ekran görüntüsü + firma kimliği + (kayıtlıysa) belge no / ETTN; dizayn FD3'e göre. */
  static async doviz(girdi: DovizFisGirdisi, ctx?: DbContext, kullaniciId?: number | null): Promise<FisCiktisi> {
    const paraKodlari = (Array.isArray(girdi.lines) ? girdi.lines : [])
      .map((l: any) => String(l?.paraKodu || l?.kod || "").trim())
      .filter(Boolean);
    const [firmaSatiri, kayit, d, paraMap] = await Promise.all([
      BelgeSqlRepository.firmaKimlikSatiri(ctx),
      girdi.fisId ? BelgeSqlRepository.dovizFisKimligi(Number(girdi.fisId), ctx) : Promise.resolve(null),
      this.dizaynCoz("DOVIZ", girdi, ctx, kullaniciId),
      paraXmlBilgisiHaritasi(paraKodlari, ctx),
    ]);
    const zenginLines = (Array.isArray(girdi.lines) ? girdi.lines : []).map((l: any) => {
      const k = String(l?.paraKodu || l?.kod || "").trim().toUpperCase();
      const info = k ? paraMap.get(k) : undefined;
      return {
        ...l,
        xmlParaKodu: l?.xmlParaKodu || info?.xmlParaKodu || undefined,
        paraAdi: l?.paraAdi || info?.ad || undefined,
      };
    });
    const paket = await this.paketle(
      dizaynliTur("DOVIZ_FIS", d.dizayn),
      dovizFisVerisi({ ...girdi, lines: zenginLines, dizayn: d.dizayn } as any, firmaKimlikOku(firmaSatiri), kayit || {}),
      ctx
    );
    return { ...paket, dizayn: d.dizayn, dizaynKaynagi: d.kaynak };
  }

  /** Sarraf fişi: ekran görüntüsü + firma kimliği; kâğıt 80 mm veya A4; dizayn FD3'e göre. */
  static async sarraf(girdi: SarrafFisGirdisi, bicim: FisBicimi, ctx?: DbContext, kullaniciId?: number | null): Promise<FisCiktisi> {
    const urunKodlari = (Array.isArray(girdi.satirlar) ? girdi.satirlar : [])
      .map((l: any) => String(l?.urunKodu || "").trim())
      .filter(Boolean);
    const [firmaSatiri, d, paraMap] = await Promise.all([
      BelgeSqlRepository.firmaKimlikSatiri(ctx),
      this.dizaynCoz("SARRAF", girdi, ctx, kullaniciId),
      paraXmlBilgisiHaritasi(urunKodlari, ctx),
    ]);
    const zenginSatirlar = (Array.isArray(girdi.satirlar) ? girdi.satirlar : []).map((l: any) => {
      const k = String(l?.urunKodu || "").trim().toUpperCase();
      const info = k ? paraMap.get(k) : undefined;
      return {
        ...l,
        xmlParaKodu: l?.xmlParaKodu || info?.xmlParaKodu || undefined,
        urunAdi: l?.urunAdi || info?.ad || undefined,
      };
    });
    const firma = firmaKimlikOku(firmaSatiri);
    const paket = await this.paketle(turBul("SARRAF", bicim, d.dizayn), sarrafFisVerisi({ ...girdi, satirlar: zenginSatirlar }, firma), ctx);
    // İşçilik satırları firma şablonunda da (docs/YETKI_DASHBOARD_ISCILIK_YOL_HARITASI.md Y1)
    return { ...paket, ...sarrafSablonunaIscilikEkle(paket.sablon, paket.veri), dizayn: d.dizayn, dizaynKaynagi: d.kaynak };
  }

  /** Perakende fişi / fatura: kayıtlı fatura veya kayıt yükü + firma kimliği; kâğıt 80 mm veya A4. */
  static async perakende(girdi: PerakendeFisGirdisi, bicim: FisBicimi, ctx?: DbContext): Promise<FisCiktisi> {
    const kodlar = (Array.isArray(girdi.satirlar) ? girdi.satirlar : [])
      .map((s: any) => String(s?.barkod || s?.urunKodu || "").trim())
      .filter(Boolean);
    const [firmaSatiri, paraMap] = await Promise.all([
      BelgeSqlRepository.firmaKimlikSatiri(ctx),
      paraXmlBilgisiHaritasi(kodlar, ctx),
    ]);
    const zenginSatirlar = (Array.isArray(girdi.satirlar) ? girdi.satirlar : []).map((s: any) => {
      const k = String(s?.barkod || s?.urunKodu || "").trim().toUpperCase();
      const info = k ? paraMap.get(k) : undefined;
      return {
        ...s,
        xmlParaKodu: s?.xmlParaKodu || info?.xmlParaKodu || undefined,
        urunAdi: s?.urunAdi || info?.ad || undefined,
      };
    });
    const firma = firmaKimlikOku(firmaSatiri);
    return this.paketle(turBul("PERAKENDE", bicim), perakendeFisVerisi({ ...girdi, satirlar: zenginSatirlar }, firma), ctx);
  }

  /** Ticari satış fişi (docs/TICARI_ISLEMLER_YOL_HARITASI.md, T17): kayıtlı fiş ya da ekrandaki fiş; kâğıt 80 mm veya A4. */
  static async ticari(girdi: TicariFisGirdisi, bicim: FisBicimi, ctx?: DbContext): Promise<FisCiktisi> {
    const firma = firmaKimlikOku(await BelgeSqlRepository.firmaKimlikSatiri(ctx));
    return this.paketle(turBul("TICARI", bicim), ticariFisVerisi(girdi, firma), ctx);
  }
}
