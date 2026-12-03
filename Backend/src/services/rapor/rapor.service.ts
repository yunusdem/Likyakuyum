import { RaporSqlRepository } from "../../models/raporSql.repository.js";
import { VezneBakiyeDuzeltmeSqlRepository } from "../../models/vezneBakiyeDuzeltmeSql.repository.js";
import { logger } from "../../utils/logger.js";
import { EbelgeSqlRepository } from "../../models/ebelgeSql.repository.js";
import type { DbContext } from "../../models/belgeSql.repository.js";
import { ApiError } from "../../utils/ApiError.js";
import { raporTanimOku, raporPdf } from "./raporMotor.js";
import { raporExcel } from "./raporExcel.js";
import { RAPOR_SORGULARI, type RaporParametreler } from "./raporVeri.js";
import type { RaporTanim, RaporKolon, RaporSonucVeri, RaporFirma, RaporSecimKaynagi, RaporKosul } from "./raporTanim.js";
import { IPTAL_TARIH_PARAMETRESI, iptalBolumuGerekli, iptalTablosu } from "./veri/iptal.js";

export class RaporService {
  static async sablonlar(ctx?: DbContext) {
    const kayitlar = await RaporSqlRepository.sablonlar(ctx);
    return kayitlar.map(k => { const t = guvenliTanim(k.kod); return { ...k, aciklama: t?.aciklama || "", parametreler: t?.parametreler || [] }; });
  }

  static tanim(kod: string): RaporTanim {
    const t = iptalSecimiEkle(raporTanimOku(kod.toUpperCase()));
    if (!RAPOR_SORGULARI[t.kod]) throw ApiError.notFound(`Rapor sorgusu tanımlı değil: ${t.kod}`);
    return t;
  }

  /** Ekrana giden tanım: `secenekKaynagi` olan seçim parametrelerinin seçenekleri veritabanından doldurulur (ilk seçenek "Tümü") */
  static async tanimSecenekli(kod: string, ctx?: DbContext, acikModuller?: string[] | null): Promise<RaporTanim> {
    const t = lisansSecenekleri(this.tanim(kod), acikModuller);
    if (!t.parametreler.some(p => p.secenekKaynagi)) return t;
    const parametreler = await Promise.all(t.parametreler.map(async p => {
      if (!p.secenekKaynagi) return p;
      const degerler = await RaporSqlRepository.secenekListesi(p.secenekKaynagi, ctx).catch(() => [] as string[]);
      return { ...p, secenekler: [{ deger: "", ad: "Tümü" }, ...degerler.map(d => ({ deger: d, ad: d }))] };
    }));
    return { ...t, parametreler };
  }

  static async veri(kod: string, p: RaporParametreler, ctx?: DbContext): Promise<RaporSonucVeri & { tanim: RaporTanim }> {
    const tanim = this.tanim(kod);
    const pool = await RaporSqlRepository.pool(ctx);
    // Vezne bakiye düzeltme tablosu ilk raporda kurulur ve açılış farkı bir kez yazılır (anlık bakiye = belgeler); hata raporu durdurmaz
    await VezneBakiyeDuzeltmeSqlRepository.ensure(pool, `${ctx?.dbServer || ""}|${ctx?.dbName || ""}`)
      .catch((e: any) => logger.warn("Vezne bakiye düzeltme tablosu kurulamadı:", e?.message || e));
    p = ekVarsayilanlari(tanim, p);
    const sonuc = await RAPOR_SORGULARI[tanim.kod](pool, p, tanim);
    // İptal edilen fişler tablosu (docs/EBELGE_IPTAL_YOL_HARITASI.md K17, K20, K21): raporun süzgeçleriyle, ana raporun altında
    if (!sonuc.sinirAsildi && iptalBolumuGerekli(tanim, p)) {
      const iptal = await iptalTablosu(pool, p, tanim);
      if (iptal) sonuc.ekTablolar = [...(sonuc.ekTablolar || []), iptal];
    }
    return { ...sonuc, tanim: sorguDuzeltmesi(kosulUygula(kmtUygula(tanim, p.kmt), p), sonuc) };
  }

  /** Tanımdaki ek parametre adları (sabit şemada olmayanlar denetleyicide `p.ek`e alınır): aralık tipleri iki ad üretir */
  static ekParametreAdlari(kod: string): string[] {
    const adlar: string[] = [];
    for (const prm of this.tanim(kod).parametreler) {
      if (prm.tip === "metinAralik") adlar.push(`${prm.ad}Ilk`, `${prm.ad}Son`);
      else if (prm.tip === "sayiAralik") adlar.push(`${prm.ad}Alt`, `${prm.ad}Ust`);
      else if (["onay", "secim", "metin", "sayi", "tarih"].includes(prm.tip)) adlar.push(prm.ad);
    }
    return adlar;
  }

  /** Kayıtlı aramalar (kullanıcı × rapor) */
  static aramalar(kullanici: string, kod: string, ctx?: DbContext) { return RaporSqlRepository.aramalar(kullanici, this.tanim(kod).kod, ctx); }
  static aramaKaydet(kullanici: string, kod: string, parametreler: Record<string, any>, ozet: string, ctx?: DbContext) {
    return RaporSqlRepository.aramaKaydet(kullanici, this.tanim(kod).kod, parametreler, ozet, ctx);
  }
  /** Dürbün seçim listeleri (hesap, istatistik, meslek, sektör, kullanıcı, banka) — yalnızca SELECT */
  static secimListesi(kaynak: RaporSecimKaynagi, ctx?: DbContext) { return RaporSqlRepository.secimListesi(kaynak, ctx); }
  static aramaSil(kullanici: string, kod: string, aramaId: number | undefined, ctx?: DbContext) { return RaporSqlRepository.aramaSil(kullanici, this.tanim(kod).kod, aramaId, ctx); }

  private static async firma(ctx?: DbContext): Promise<RaporFirma> {
    const f = await EbelgeSqlRepository.getFirmaBilgisi(ctx).catch(() => ({ vkn: "", unvan: "" } as any));
    return { ad: f?.unvan || "", vkn: f?.vkn || "" };
  }

  static async pdf(kod: string, p: RaporParametreler, kullanici: string, ctx?: DbContext) {
    const v = await this.veri(kod, p, ctx);
    if (v.sinirAsildi) throw ApiError.badRequest(`Rapor ${v.toplamKayit} satır üretiyor; üst sınır ${v.tanim.ustSinir || 5000}. Tarih aralığını daraltın.`);
    const firma = await this.firma(ctx);
    return { pdf: await raporPdf({ tanim: v.tanim, satirlar: v.satirlar, filtreOzeti: v.filtreOzeti, firma, kullanici, ekDipnot: v.ekDipnot, ozetSatirlar: v.ozetSatirlar,
      gruplar: v.gruplar, grupAltSatirlar: v.grupAltSatirlar, ekTablolar: v.ekTablolar }), tanim: v.tanim };
  }

  static async excel(kod: string, p: RaporParametreler, kullanici: string, ctx?: DbContext) {
    const v = await this.veri(kod, p, ctx);
    if (v.sinirAsildi) throw ApiError.badRequest(`Rapor ${v.toplamKayit} satır üretiyor; üst sınır ${v.tanim.ustSinir || 5000}. Tarih aralığını daraltın.`);
    const firma = await this.firma(ctx);
    return { xlsx: await raporExcel({ tanim: v.tanim, satirlar: v.satirlar, filtreOzeti: v.filtreOzeti, firma, kullanici, ekDipnot: v.ekDipnot, ozetSatirlar: v.ozetSatirlar,
      gruplar: v.gruplar, grupAltSatirlar: v.grupAltSatirlar, ekTablolar: v.ekTablolar, yalin: v.yalinExcel }), tanim: v.tanim };
  }
}

function guvenliTanim(kod: string): RaporTanim | null { try { return iptalSecimiEkle(raporTanimOku(kod)); } catch { return null; } }

/** `iptalBolumu` olan rapora "İptaller" (iptal tarihine / fiş tarihine göre) seçimi eklenir (K18); tanımda zaten varsa eklenmez */
function iptalSecimiEkle(t: RaporTanim): RaporTanim {
  if (!t.iptalBolumu || t.parametreler.some(p => p.ad === IPTAL_TARIH_PARAMETRESI.ad)) return t;
  return { ...t, parametreler: [...t.parametreler, IPTAL_TARIH_PARAMETRESI] };
}

/** Lisansa göre seçenekler: `modul` taşıyan seçenek yalnız o modül açıksa kalır (null = kısıt yok). "ticari" = ticari modüllerinden biri. */
export function lisansSecenekleri(tanim: RaporTanim, moduller?: string[] | null): RaporTanim {
  if (moduller == null || !tanim.parametreler.some(p => p.secenekler?.some(o => o.modul))) return tanim;
  const acik = (m: string) => (m === "ticari" ? moduller.some(x => x === "ticari" || x.startsWith("ticari:")) : moduller.includes(m));
  return { ...tanim, parametreler: tanim.parametreler.map(p => (p.secenekler?.some(o => o.modul) ? { ...p, secenekler: p.secenekler.filter(o => !o.modul || acik(o.modul)) } : p)) };
}

/** Parametrenin geçerli değeri (metin): ek parametre → sabit parametre → tanımdaki varsayılan (seçimde ilk seçenek) */
export function parametreDegeri(tanim: RaporTanim, p: RaporParametreler, ad: string): string {
  const v = p.ek?.[ad] ?? (p as any)[ad];
  if (v !== undefined && v !== null && v !== "") return String(v);
  const prm = tanim.parametreler.find(x => x.ad === ad);
  return String(prm?.varsayilan ?? (prm?.tip === "secim" ? prm.secenekler?.[0]?.deger ?? "" : ""));
}

/**
 * Koşul sağlanıyor mu: "kurIkisi" → Kur alanı "Alış + Satış"; "kip:<d>" → `birlestir` = d; "p:<ad>=<d1>|<d2>" / "p:<ad>!=<d>" → parametre değeri listede (değil).
 * Onay kutusu için işaretsiz değer "" → "p:saatGizle!=1" işaretsizken sağlanır.
 */
export function kosulSaglandi(kosul: RaporKosul | undefined, tanim: RaporTanim, p: RaporParametreler): boolean {
  if (!kosul) return true;
  if (kosul === "kurIkisi") return p.kurAlani === "ikisi";
  if (kosul.startsWith("kip:")) return parametreDegeri(tanim, p, "birlestir") === kosul.slice(4);
  const m = /^p:(\w+)(!=|=)(.*)$/.exec(kosul);
  if (!m) return true;
  const icinde = m[3].split("|").includes(parametreDegeri(tanim, p, m[1]));
  return m[2] === "=" ? icinde : !icinde;
}

/** Koşullu kolonlar, gruplar ve alt tablolar (ana tablo + özet): koşulu sağlanmayanlar tanımdan düşer */
function kosulUygula(tanim: RaporTanim, p: RaporParametreler): RaporTanim {
  const ok = (k?: RaporKosul) => kosulSaglandi(k, tanim, p);
  return { ...tanim,
    kolonlar: tanim.kolonlar.filter(k => ok(k.kosul)),
    grup: tanim.grup && ok(tanim.grup.kosul) ? tanim.grup : undefined,
    ...(tanim.gruplar ? { gruplar: tanim.gruplar.filter(x => ok(x.kosul)) } : {}),
    altTablo: tanim.altTablo && ok(tanim.altTablo.kosul) ? { ...tanim.altTablo, kolonlar: tanim.altTablo.kolonlar.filter(k => ok(k.kosul)) } : undefined,
    grupAltTablo: tanim.grupAltTablo && ok(tanim.grupAltTablo.kosul) ? { ...tanim.grupAltTablo, kolonlar: tanim.grupAltTablo.kolonlar.filter(k => ok(k.kosul)) } : undefined,
    ...(tanim.ozet ? { ozet: { ...tanim.ozet, kolonlar: tanim.ozet.kolonlar.filter(k => ok(k.kosul)) } } : {}) };
}

/** Ek parametrelerin tanımdaki varsayılanları (istekte hiç gelmediyse): ekranın başlangıç değerleriyle aynı kural */
function ekVarsayilanlari(tanim: RaporTanim, p: RaporParametreler): RaporParametreler {
  const ekler: Record<string, string> = { ...(p.ek || {}) };
  for (const prm of tanim.parametreler) {
    if (!["onay", "secim", "metin", "sayi"].includes(prm.tip) || ekler[prm.ad] !== undefined || (p as any)[prm.ad] !== undefined) continue;
    const v = prm.varsayilan ?? (prm.tip === "secim" ? prm.secenekler?.[0]?.deger : undefined);
    if (v !== undefined && v !== null && v !== "") ekler[prm.ad] = String(v);
  }
  return { ...p, ek: ekler };
}

/** Sorgunun çalıştırmaya göre bildirdiği kolon başlıkları ve kaldırılan kolonlar (ana tablo + özet): karşılık parası seçimi gibi */
function sorguDuzeltmesi(tanim: RaporTanim, s: RaporSonucVeri): RaporTanim {
  if (!s.kolonBasliklari && !s.kolonCikar?.length) return tanim;
  const cikar = new Set(s.kolonCikar || []);
  const duzelt = (ks: RaporKolon[]) => ks.filter(k => !cikar.has(k.anahtar)).map(k => (s.kolonBasliklari?.[k.anahtar] ? { ...k, baslik: s.kolonBasliklari[k.anahtar] } : k));
  return { ...tanim, kolonlar: duzelt(tanim.kolonlar), ...(tanim.ozet ? { ozet: { ...tanim.ozet, kolonlar: duzelt(tanim.ozet.kolonlar) } } : {}) };
}

/** KMT (Kur / Miktar / TL) gösterimi: seçilince yalnızca o gruba ait ve etiketsiz kolonlar kalır (kâr-zarar, .rpt parametresi). */
function kmtUygula(tanim: RaporTanim, kmt?: string): RaporTanim {
  const secim = (kmt || "").toUpperCase();
  if (!["K", "M", "T"].includes(secim) || !tanim.kolonlar.some(k => k.kmt)) return tanim;
  return { ...tanim, kolonlar: tanim.kolonlar.filter(k => !k.kmt || k.kmt === secim) };
}
