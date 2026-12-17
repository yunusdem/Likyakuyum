/**
 * e-Belge › Kaynak: numara / tarih sırası denetimi (docs/EBELGE_SIRA_VE_HIZ.md S1) ve numara boşluğu ipucu.
 *
 * Numaraya dokunulmaz (yeniden numaralama yok). Aynı seri + yıl önekinde (EFA2026, EAR2026 …; belge ailesi ayrı: fatura = e-Fatura +
 * e-Arşiv, e-Gider, e-İrsaliye, e-Döviz) gitmemiş bir belge B için:
 *   - numarası B'den küçük olup tarihi (gün) B'den SONRA olan bir belge, ya da
 *   - numarası B'den büyük olup tarihi B'den ÖNCE olan bir belge
 * varsa (gönderilmiş ya da gitmemiş) çakışma vardır: satır kırmızı, açıklaması yazılır, Kaynak'tan gönderilmez.
 * Sarraf fişinin numarası kullanılmış son numaradan küçük/eşitse gönderimde seri sonundan yeni numara alır (EbelgeService.siradakiBelgeNo):
 * o zaman B seri sonundaymış gibi denetlenir (daha sonraki tarihli herhangi bir belge çakışmadır).
 * Komşular: gönderilmiş belgeler giden kaydından (seri + yıl önekinin bütünü), gitmemişler Sarraf / Perakende / Ticari fişlerinden
 * (önekin bütünü) ve e-Döviz görünümünden (listenin günlerinin ±62 günü). ICE'ye sorulmaz.
 */
import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import type { DbContext } from "../models/ebelgeSql.repository.js";
import { gayriResmiSql, ESKI_DONEM, type KaynakKimlik } from "../models/ebelgeKaynak.repository.js";
import { arbitrajTablosuVar, dovizBelgeKaynagiSql } from "../models/arbitrajEbelge.js";
import { ApiError } from "../utils/ApiError.js";
import { FATURA_NO_BICIMI } from "../utils/faturaNo.utils.js";
import { logger } from "../utils/logger.js";

/* ───────────────────────────── saf mantık ───────────────────────────── */

/** GİB'e ulaşmış giden durumları (ebelgeKaynak.repository GIB_GIDEN_DURUMLARI ile aynı) */
export const GIB_DURUMLARI = ["GONDERILDI", "KUYRUKTA", "GONDERILIYOR", "BELIRSIZ", "ONAYLANIYOR", "IPTAL_EDILIYOR", "IPTAL_BELIRSIZ", "IPTAL"];
/**
 * Sonucu entegratörden beklenen giden durumları (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md T2): bu belge kesinleşmeden serinin büyük numarası
 * gönderilmez. Belge aynı numara + ETTN ile yeniden gidebilir (kuyruk belirsizde ETTN'yle arar, yoksa yeniden gönderir); arada büyük numara
 * gitmişse entegratör onu sıra dışı alır ya da reddeder (S1).
 */
export const ASKIDA_DURUMLARI = ["KUYRUKTA", "GONDERILIYOR", "BELIRSIZ"];
/** e-Döviz komşularının penceresi (gün): görünüm ağır olduğu için önekin bütünü değil, listenin günlerinin çevresi */
export const DOVIZ_PENCERE_GUN = 62;

export const siraParcala = (no: unknown): { onek: string; sira: number } | null => {
  const n = String(no ?? "").trim().toUpperCase();
  return FATURA_NO_BICIMI.test(n) ? { onek: n.slice(0, 7), sira: Number(n.slice(7)) } : null;
};
/** Liste satırının e-Belge türü → sıra ailesi (e-Fatura ile e-Arşiv aynı seriyi kullanırsa tek sıra: programın numaralaması da öyle) */
export const aileEBelgeTuru = (t: unknown): string => {
  const x = String(t ?? "").toUpperCase();
  return x === "EFATURA" || x === "EARSIV" ? "FATURA" : x;
};
/** Giden kaydının BELGE_TURU → sıra ailesi */
export const aileGidenTuru = (t: unknown): string => {
  const x = String(t ?? "").trim().toUpperCase();
  if (x === "EFATURA" || x === "EARSIV") return "FATURA";
  if (x.startsWith("EGIDER")) return "EGIDER";
  return x;
};
export const grupAnahtari = (aile: string, onek: string) => `${aile}:${onek}`;
/** YYYY-MM-DD → GG.AA */
export const kisaGun = (gun: string) => `${gun.slice(8, 10)}.${gun.slice(5, 7)}`;

/**
 * Bir öneki taşıyan belge: gönderilmiş (giden) ya da gitmemiş (fiş). bekleyen: Sarraf / Perakende / Ticari fişi, gönderilmemiş ve
 * gönderimi sürmüyor (kaynak kaydı yok / Gönderilmedi / Hata, eski program göndermemiş) — "önce küçük numara" kuralının kapsamı.
 */
export interface SiraKomsu {
  no: string; gun: string; aile: string; gonderildi: boolean; bekleyen?: boolean;
  /** Giden kaydı var ama entegratör sonucu kesinleşmedi (KUYRUKTA / GONDERILIYOR / BELIRSIZ): seriyi tutar (T2) */
  askida?: boolean;
}
/** Denetlenecek gitmemiş belge */
export interface SiraBekleyen { no: string; gun: string; aile: string; kaynak?: string }
export interface SiraCakisma {
  yon: "KUCUK_SONRA" | "BUYUK_ONCE" | "SERI_SONU";
  karsi: SiraKomsu;
  /** Aynı yöndeki çakışan belge sayısı (karsi dahil) */
  adet: number;
}
export interface SiraGrubu { sirali: (SiraKomsu & { sira: number })[]; kullanilanSon: number }

/**
 * Komşulardan grup tablosu: aynı numara bir kez (gönderilmiş kaydı önce), sıra numarasına göre dizili.
 * kullanilanSon: giden kaydında (GİB'e ulaşmış ya da reddedilmiş: ICE numarayı tutar) ve önceki entegratörden devirde kullanılmış son sıra.
 * Sarraf fişinin kullanılmış son sıradan küçük/eşit numarası gönderimde değişeceği için komşu sayılmaz (yeri seri sonu olur).
 */
export function siraGruplari(
  komsular: (SiraKomsu & { kaynak?: string })[],
  kullanilan: { aile: string; onek: string; sira: number }[] = [],
  devir: { onek: string; sira: number }[] = []
): Map<string, SiraGrubu> {
  const son = new Map<string, number>();
  for (const k of kullanilan) { const a = grupAnahtari(k.aile, k.onek); son.set(a, Math.max(son.get(a) ?? 0, k.sira)); }
  const devirSon = new Map<string, number>();
  for (const d of devir) devirSon.set(d.onek, Math.max(devirSon.get(d.onek) ?? 0, d.sira));
  const tekil = new Map<string, Map<string, SiraKomsu & { sira: number }>>();
  for (const k of komsular) {
    const p = siraParcala(k.no); if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(k.gun)) continue;
    const a = grupAnahtari(k.aile, p.onek);
    const m = tekil.get(a) ?? new Map(); tekil.set(a, m);
    const no = String(k.no).trim().toUpperCase();
    const eski = m.get(no);
    if (!eski || (k.gonderildi && !eski.gonderildi)) m.set(no, { no, gun: k.gun, aile: k.aile, gonderildi: k.gonderildi, bekleyen: !k.gonderildi && !!k.bekleyen, askida: !!k.askida, sira: p.sira });
    else if (!eski.gonderildi && k.bekleyen) eski.bekleyen = true;
    else if (k.gonderildi && k.askida) eski.askida = true;
  }
  const sonuc = new Map<string, SiraGrubu>();
  const anahtarlar = new Set([...tekil.keys(), ...son.keys()]);
  for (const a of anahtarlar) {
    const onek = a.slice(a.indexOf(":") + 1);
    const kullanilanSon = Math.max(son.get(a) ?? 0, devirSon.get(onek) ?? 0);
    const sirali = [...(tekil.get(a)?.values() ?? [])].sort((x, y) => x.sira - y.sira);
    sonuc.set(a, { sirali, kullanilanSon });
  }
  return sonuc;
}

/** Gönderimde numarası değişecek mi: Sarraf fişi, numarası kullanılmış son sıradan küçük/eşit (siradakiBelgeNo yeni numara verir) */
export const numarasiDegisir = (b: SiraBekleyen, g: SiraGrubu | undefined) => {
  const p = siraParcala(b.no);
  return !!p && !!g && b.kaynak === "SARRAF" && p.sira <= g.kullanilanSon;
};

/** Komşu dizisinden Sarraf'ın değişecek numaraları ayıklanmış hali (yerleri seri sonu) */
const etkinKomsular = (g: SiraGrubu, sarrafDegisecek: Set<string>) => g.sirali.filter((k) => k.gonderildi || !sarrafDegisecek.has(k.no));

/**
 * B'nin çakışmaları (boşsa çakışma yok). Gün karşılaştırması gün düzeyinde: aynı gün içindeki sıra serbest.
 * sarrafDegisecek: gönderimde numarası değişecek Sarraf numaraları (komşu sayılmaz).
 */
export function siraCakismalari(b: SiraBekleyen, g: SiraGrubu | undefined, sarrafDegisecek: Set<string> = new Set()): SiraCakisma[] {
  const p = siraParcala(b.no);
  if (!p || !g || !/^\d{4}-\d{2}-\d{2}$/.test(b.gun)) return [];
  const no = String(b.no).trim().toUpperCase();
  const liste = etkinKomsular(g, sarrafDegisecek).filter((k) => k.no !== no);
  if (numarasiDegisir(b, g)) {
    // Seri sonuna gider: daha sonraki tarihli her belge ondan küçük numaralı kalır
    const sonra = liste.filter((k) => k.gun > b.gun);
    if (!sonra.length) return [];
    return [{ yon: "SERI_SONU", karsi: sonra.reduce((x, y) => (y.sira > x.sira ? y : x)), adet: sonra.length }];
  }
  const cakisma: SiraCakisma[] = [];
  const kucukSonra = liste.filter((k) => k.sira < p.sira && k.gun > b.gun);
  if (kucukSonra.length) cakisma.push({ yon: "KUCUK_SONRA", karsi: kucukSonra.reduce((x, y) => (y.sira > x.sira ? y : x)), adet: kucukSonra.length });
  const buyukOnce = liste.filter((k) => k.sira > p.sira && k.gun < b.gun);
  if (buyukOnce.length) cakisma.push({ yon: "BUYUK_ONCE", karsi: buyukOnce.reduce((x, y) => (y.sira < x.sira ? y : x)), adet: buyukOnce.length });
  return cakisma;
}

/** Ekrandaki / hata yanıtındaki açıklama */
export function cakismaMetni(b: SiraBekleyen, c: SiraCakisma[], g?: SiraGrubu): string | null {
  if (!c.length) return null;
  const ek = (x: SiraCakisma) => (x.adet > 1 ? ` (+${x.adet - 1} belge daha)` : "");
  const parca = c.map((x) => {
    const karsi = `${x.karsi.no} (${kisaGun(x.karsi.gun)})`;
    if (x.yon === "KUCUK_SONRA") return `${karsi} bundan küçük numaralı ama tarihi sonra${ek(x)}`;
    if (x.yon === "BUYUK_ONCE") return `${karsi} bundan büyük numaralı ama tarihi önce${ek(x)}`;
    return `numarası kullanılmış son sıradan (${g?.kullanilanSon ?? "?"}) küçük, gönderimde seri sonundan yeni numara alır; ${karsi} bundan sonraki tarihli olduğu halde küçük numaralı kalır${ek(x)}`;
  });
  return `Numara/tarih sırası çakışıyor (${String(b.no).trim().toUpperCase()}, ${kisaGun(b.gun)}): ${parca.join("; ")}. Gönderilmez: numarayı ya da tarihi düzeltin.`;
}

/** Numara boşluğu ipucu: aynı grupta bir önceki numaradan bu numaraya atlanan sıralar ("5594–5601"); önceki yoksa boş */
export function siraBoslugu(no: string, g: SiraGrubu | undefined, sarrafDegisecek: Set<string> = new Set()): string | null {
  const p = siraParcala(no);
  if (!p || !g) return null;
  let onceki = -1;
  for (const k of etkinKomsular(g, sarrafDegisecek)) { if (k.sira < p.sira && k.sira > onceki) onceki = k.sira; }
  if (onceki < 0 || p.sira - onceki <= 1) return null;
  return onceki + 1 === p.sira - 1 ? `${onceki + 1}` : `${onceki + 1}–${p.sira - 1}`;
}

/** "Önce küçük numara" kuralının kaynakları: numarası fişte kayıtlı olan Sarraf ve Perakende / Ticari fişleri */
export const ONCE_KUCUK_KAYNAKLARI = ["SARRAF", "PERAKENDE", "TICARI"];
/**
 * Koordinatör kuralı (15.12): gönderilecek B'den küçük numaralı, aynı seri + yılda gitmemiş (bekleyen) Sarraf / Perakende / Ticari fişleri,
 * küçükten büyüğe. Bunlar seçimde B'den önce değilse B gönderilmez: B gidince entegratörün son sırası B olur, küçükler kendi numarasıyla
 * gidemez (Sarraf'ta siradakiBelgeNo seri sonundan sessizce yeni numara verir, tarih ters düşer).
 * sarrafDegisecek: numarası zaten kullanılmış (gönderimde seri sonundan yeni numara alacak) Sarraf fişleri sayılmaz — kendi numarasıyla
 * gidemeyeceği için büyükleri beklemesi kilitlenmeye yol açar (docs/EBELGE_HATADA_DURMA_VE_NUMARA.md D4).
 */
export function oncekiBekleyenler(b: SiraBekleyen, g: SiraGrubu | undefined, sarrafDegisecek: Set<string> = new Set()): string[] {
  const p = siraParcala(b.no);
  if (!p || !g || !ONCE_KUCUK_KAYNAKLARI.includes(String(b.kaynak))) return [];
  return g.sirali.filter((k) => k.bekleyen && !k.gonderildi && k.sira < p.sira && !sarrafDegisecek.has(k.no)).map((k) => k.no);
}
/** "Önce EFA2026000005589, 5590, 5591 gönderilmeli": ilk numara tam, sonrakiler yalnız sıra; çoksa kısaltılır */
export function onceMetni(nolar: string[], enCok = 12): string {
  if (!nolar.length) return "";
  const kisa = nolar.slice(0, enCok).map((n, i) => (i ? String(Number(n.slice(7))) : n));
  return `Önce ${kisa.join(", ")}${nolar.length > enCok ? ` … (toplam ${nolar.length} belge)` : ""} gönderilmeli`;
}
/** Gönderilecek B'den küçük numaralı, aynı seri + yılda sonucu entegratörden beklenen belgeler (T2), küçükten büyüğe */
export function askidakiKucukler(b: SiraBekleyen, g: SiraGrubu | undefined): string[] {
  const p = siraParcala(b.no);
  if (!p || !g) return [];
  return g.sirali.filter((k) => k.askida && k.sira < p.sira).map((k) => k.no);
}
export function askidaMetni(no: string, askida: string[]): string {
  const kisa = askida.slice(0, 5).map((n, i) => (i ? String(Number(n.slice(7))) : n)).join(", ");
  return `${kisa}${askida.length > 5 ? ` … (toplam ${askida.length} belge)` : ""} için entegratör cevabı bekleniyor; sonuç kesinleşmeden ${no} gönderilmez `
    + `(önce gitseydi küçük numara seride arkada kalırdı). Program birkaç dakika içinde yeniden sorar; Kaynak'ta belge "Gönderildi" ya da "Gönderilmedi" olunca yeniden gönderin.`;
}
/**
 * Kendi numarası kullanılmış son sıranın altında kalmış gitmemiş belge (yalnız gösterilir; siradakiBelgeNo değişmez). Son sıra yerelden:
 * giden kutusu (GİB'e ulaşmış + reddedilmiş) ve önceki entegratörden devir; ICE'ye sorulmaz (liste her açılışta ICE turu beklemesin).
 */
export function sonSiraUyarisi(b: SiraBekleyen, g: SiraGrubu | undefined): string | null {
  const p = siraParcala(b.no);
  if (!p || !g || !ONCE_KUCUK_KAYNAKLARI.includes(String(b.kaynak)) || p.sira > g.kullanilanSon) return null;
  return `Numarası entegratörün son sırasının (${g.kullanilanSon}, giden kutusuna göre) altında; ` +
    (b.kaynak === "SARRAF" ? "gönderilirse yeni numara alır." : "entegratör bu numarayı kabul etmez, gönderilemez.");
}

/** Sıradaki tek belgenin günü (liste satırında tarih sürücüden duvar saati olarak gelir: UTC kısmı yerel gündür) */
export const satirGunu = (t: unknown): string => {
  if (t instanceof Date) return Number.isNaN(t.getTime()) ? "" : t.toISOString().slice(0, 10);
  return String(t ?? "").slice(0, 10);
};

/* ───────────────────────────── veritabanı ───────────────────────────── */

export interface SiraKomsuVerisi {
  komsular: (SiraKomsu & { kaynak?: string })[];
  kullanilan: { aile: string; onek: string; sira: number }[];
  devir: { onek: string; sira: number }[];
}

const ONEK = /^[A-Z0-9]{3}\d{4}$/;
const tarihEkle = (gun: string, n: number) => { const d = new Date(`${gun}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/**
 * Öneklerin komşuları. onekler: aranacak seri + yıl önekleri; dovizPencere verilirse e-Döviz görünümü o günler arasında okunur
 * (verilmezse e-Döviz'in gitmemiş komşusu okunmaz; gönderilmiş e-Döviz giden kaydından gelir).
 */
export async function siraKomsulariOku(onekler: string[], dovizPencere: { ilk: string; son: string } | null, ctx?: DbContext): Promise<SiraKomsuVerisi> {
  const temiz = [...new Set(onekler.map((o) => String(o).toUpperCase()).filter((o) => ONEK.test(o)))];
  if (!temiz.length) return { komsular: [], kullanilan: [], devir: [] };
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const r = pool.request();
  temiz.forEach((o, i) => r.input(`p${i}`, sql.VarChar(10), `${o}%`));
  const benzer = (kolon: string) => `(${temiz.map((_, i) => `${kolon} LIKE @p${i}`).join(" OR ")})`;
  const durumlar = GIB_DURUMLARI.map((d) => `'${d}'`).join(",");
  let doviz = "";
  if (dovizPencere) {
    r.input("dIlk", sql.Date, dovizPencere.ilk).input("dSon", sql.Date, dovizPencere.son);
    const kaynak = dovizBelgeKaynagiSql(await arbitrajTablosuVar(pool));
    // Gönderilmiş / eski programla gönderilmiş e-Döviz de GİB'dedir: hepsi komşu; eski program dönemi (gönderilmeyecek) ve gayri resmi değil
    doviz = `
      SELECT CAST(UPPER(RTRIM(D.BELGE_NO)) AS varchar(40)) no, CONVERT(char(10), D.TARIH, 23) gun, 'EDOVIZ' aile, 'DOVIZ' kaynak
      FROM ${kaynak} D
      WHERE LEN(RTRIM(D.BELGE_NO))=16 AND ${benzer("D.BELGE_NO")} AND D.TARIH>=@dIlk AND D.TARIH<DATEADD(day,1,@dSon)
        AND NOT ${gayriResmiSql("(SELECT GRF.ISTATISTIK_ID FROM dbo.TODVZ_FIS GRF WHERE GRF.FIS_ID=D.BELGE_ID)")}
        AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_EBELGE_KAYNAK R WHERE R.DURUM='${ESKI_DONEM}'
          AND R.ANAHTAR IN (CONCAT('99:',D.BELGE_ID,':',D.FIS_TIPI), CONCAT('99:',D.BELGE_ID,':',D.FIS_TIPI,':',RTRIM(D.BELGE_NO))));`;
  }
  const vkn = (k: string) => `(LEN(RTRIM(ISNULL(${k},'')))=10 AND RTRIM(${k}) NOT LIKE '%[^0-9]%')`;
  const res = await r.query(`
    SET NOCOUNT ON;
    -- 1) Giden kaydı (her durum: GİB'e ulaşmış olanlar komşu, reddedilen de ICE'de numarayı tutar). Düzenleme tarihi sürücüyle UTC yazılır: +3 saat yerel gün
    SELECT CAST(UPPER(RTRIM(G.BELGE_NO)) AS varchar(40)) no, RTRIM(G.BELGE_TURU) tur, RTRIM(G.GONDERIM_DURUMU) durum,
      CONVERT(char(10), CASE WHEN G.DUZENLEME_TARIHI IS NOT NULL THEN DATEADD(hour,3,G.DUZENLEME_TARIHI) ELSE G.OLUSTURMA_TARIHI END, 23) gun,
      CAST(CASE WHEN G.GONDERIM_DURUMU IN (${durumlar}) THEN 1 ELSE 0 END AS int) gib
    FROM dbo.TODVZ_EBELGE_GIDEN G WHERE LEN(RTRIM(G.BELGE_NO))=16 AND ${benzer("G.BELGE_NO")} AND G.GONDERIM_DURUMU IN (${durumlar},'HATA');
    -- 2) Önceki entegratörden devralınan son sıra
    IF OBJECT_ID('dbo.TODVZ_EBELGE_SERI_DEVIR','U') IS NOT NULL
      SELECT CAST(RTRIM(SERI)+CAST(YIL AS varchar(4)) AS varchar(10)) onek, MAX(SON_SIRA) sira FROM dbo.TODVZ_EBELGE_SERI_DEVIR GROUP BY SERI, YIL;
    ELSE SELECT CAST(NULL AS varchar(10)) onek, 0 sira WHERE 1=0;
    -- 3) Sarraf fişleri (listedeki belge no kuralı): iptal, gayri resmi, eski dönem ve mükelleften alış (belgeyi karşı taraf keser) gönderilmez
    SELECT X.no, CONVERT(char(10), X.TARIH, 23) gun, X.aile, 'SARRAF' kaynak,
      CAST(CASE WHEN ISNULL(X.rdurum,'') IN ('','GONDERILMEDI','HATA') AND ISNULL(X.E_FATURA_DURUMU,0)=0 THEN 1 ELSE 0 END AS int) bekleyen FROM (
      SELECT S.TARIH, S.IPTAL, S.ISTATISTIK_ID, S.TIP, S.VERGI_KIMLIK_NO, S.E_FATURA_DURUMU, R.DURUM rdurum,
        CASE WHEN S.TIP=0 THEN 'EGIDER' ELSE 'FATURA' END aile,
        CAST(UPPER(CASE WHEN R.DURUM IS NOT NULL AND R.DURUM NOT IN ('GONDERILMEDI','HATA') THEN COALESCE(NULLIF(RTRIM(R.BELGE_NO),''), NULLIF(RTRIM(S.IRSALIYE_NO),''))
          ELSE COALESCE(NULLIF(RTRIM(S.IRSALIYE_NO),''), NULLIF(RTRIM(R.BELGE_NO),'')) END) AS varchar(40)) no
      FROM dbo.TODVZ_SARRAF_FISI S
      OUTER APPLY (SELECT TOP 1 R.BELGE_NO, R.DURUM FROM dbo.TODVZ_EBELGE_KAYNAK R
        WHERE R.ANAHTAR=CONCAT('0:',S.SARRAF_FISI_ID,':',CASE WHEN S.TIP=0 THEN 3 ELSE 1 END) ORDER BY R.TARIH DESC) R
      WHERE ${benzer("S.IRSALIYE_NO")} OR ${benzer("R.BELGE_NO")}) X
    WHERE LEN(X.no)=16 AND ${benzer("X.no")} AND ISNULL(X.IPTAL,0)=0 AND ISNULL(X.rdurum,'')<>'${ESKI_DONEM}'
      AND NOT ${gayriResmiSql("X.ISTATISTIK_ID")} AND NOT (X.TIP=0 AND ${vkn("X.VERGI_KIMLIK_NO")});
    -- 4) Perakende / Ticari fişleri: iptal, iade, gayri resmi, eski dönem ve mükelleften alış gönderilmez
    SELECT CAST(UPPER(RTRIM(F.FATURA_NO)) AS varchar(40)) no, CONVERT(char(10), F.TARIH, 23) gun,
      CASE WHEN F.FATURA_TIPI=0 THEN 'EGIDER' ELSE 'FATURA' END aile, CASE WHEN ISNULL(F.FIS_KAYNAGI,0)=1 THEN 'TICARI' ELSE 'PERAKENDE' END kaynak,
      CAST(CASE WHEN ISNULL(R.DURUM,'') IN ('','GONDERILMEDI','HATA') THEN 1 ELSE 0 END AS int) bekleyen
    FROM dbo.TODVZ_FATURA F
    OUTER APPLY (SELECT TOP 1 R.DURUM FROM dbo.TODVZ_EBELGE_KAYNAK R WHERE R.ANAHTAR=CONCAT('98:',F.FATURA_ID,':',F.FATURA_TIPI)
      ORDER BY CASE WHEN R.DURUM='HATA' THEN 1 ELSE 0 END, R.TARIH DESC) R
    WHERE LEN(RTRIM(F.FATURA_NO))=16 AND ${benzer("F.FATURA_NO")} AND ISNULL(F.IPTAL,0)=0 AND F.FATURA_TIPI<>2
      AND NOT ${gayriResmiSql("F.ISTATISTIK_ID")} AND NOT (F.FATURA_TIPI=0 AND ${vkn("F.ALICI_VKN_TCKN")})
      AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_EBELGE_KAYNAK R WHERE R.ANAHTAR=CONCAT('98:',F.FATURA_ID,':',F.FATURA_TIPI) AND R.DURUM='${ESKI_DONEM}');
    ${doviz}
  `);
  const sets = res.recordsets as any[];
  const komsular: SiraKomsuVerisi["komsular"] = [];
  const kullanilan: SiraKomsuVerisi["kullanilan"] = [];
  for (const g of sets[0] || []) {
    const p = siraParcala(g.no); if (!p) continue;
    const aile = aileGidenTuru(g.tur);
    kullanilan.push({ aile, onek: p.onek, sira: p.sira });
    if (Number(g.gib) === 1) komsular.push({ no: g.no, gun: String(g.gun), aile, gonderildi: true, kaynak: "GIDEN", askida: ASKIDA_DURUMLARI.includes(String(g.durum || "").trim()) });
  }
  const devir = (sets[1] || []).filter((d: any) => d.onek).map((d: any) => ({ onek: String(d.onek).trim().toUpperCase(), sira: Number(d.sira) || 0 }));
  for (const set of sets.slice(2)) for (const x of set || []) {
    if (siraParcala(x.no)) komsular.push({ no: x.no, gun: String(x.gun), aile: String(x.aile), gonderildi: false, kaynak: String(x.kaynak), bekleyen: Number(x.bekleyen) === 1 });
  }
  return { komsular, kullanilan, devir };
}

/** Komşu verisinden gruplar + gönderimde numarası değişecek Sarraf numaraları */
function hazirla(v: SiraKomsuVerisi) {
  const gruplar = siraGruplari(v.komsular, v.kullanilan, v.devir);
  const gonderilmis = new Set(v.komsular.filter((k) => k.gonderildi).map((k) => k.no));
  const degisecek = new Set<string>();
  for (const k of v.komsular) {
    if (k.kaynak !== "SARRAF" || k.gonderildi || gonderilmis.has(k.no)) continue;
    const p = siraParcala(k.no)!;
    const g = gruplar.get(grupAnahtari(k.aile, p.onek));
    if (g && p.sira <= g.kullanilanSon) degisecek.add(k.no);
  }
  return { gruplar, gonderilmis, degisecek };
}

/** Satıra yazılan küçük bekleyen numara sayısı sınırı (fazlası sayıyla: ön yüz hepsini doğrulayamazsa göndermez) */
export const ONCEKI_LISTE_SINIRI = 500;
/** Liste satırı gitmemiş mi (çakışma denetlenir): Hazır / Gönderilmedi ya da seçilebilir (iptal edilmiş döviz fişinin belgesi) */
const gitmemis = (k: any) => k.secilebilir || k.gorunenDurum === "HAZIR" || k.gorunenDurum === "GONDERILMEDI";

/**
 * Kaynak listesinin satırlarına sıra bilgisi: gitmemiş satırda `siraCakismasi` (açıklama), numaralı her satırda `siraBoslugu`.
 * Liste sorgusundan sonra çağrılır; okunamazsa liste bozulmaz (yalnız işaret düşer).
 */
export async function kaynakSiraIsaretle<T extends { kayitlar: any[] }>(liste: T, ctx?: DbContext): Promise<T> {
  const satirlar = liste.kayitlar.filter((k) => siraParcala(k.belgeNo) && satirGunu(k.tarih));
  if (!satirlar.length) return liste;
  const onekler = [...new Set(satirlar.map((k) => siraParcala(k.belgeNo)!.onek))];
  const dovizGunleri = satirlar.filter((k) => aileEBelgeTuru(k.eBelgeTuru) === "EDOVIZ").map((k) => satirGunu(k.tarih)).sort();
  const pencere = dovizGunleri.length ? { ilk: tarihEkle(dovizGunleri[0], -DOVIZ_PENCERE_GUN), son: tarihEkle(dovizGunleri[dovizGunleri.length - 1], DOVIZ_PENCERE_GUN) } : null;
  let veri: SiraKomsuVerisi;
  try { veri = await siraKomsulariOku(onekler, pencere, ctx); }
  catch (e: any) { logger.warn(`[e-Belge] Kaynak sıra denetimi okunamadı: ${e?.message}`); return liste; }
  // Listede olup sorguya girmeyen satır da komşudur (ör. pencere dışı kalmasın): satırın kendisi eklenir
  for (const k of satirlar) {
    const no = String(k.belgeNo).trim().toUpperCase();
    // Gönderilmeyecek satır (eski program dönemi, iptal edilmiş ve gitmeyecek fiş) komşu değildir; GİB'e ulaşmış iptal belge giden kaydından gelir
    if (k.gorunenDurum === "ESKI_DONEM" || (k.gorunenDurum === "IPTAL" && !k.secilebilir)) continue;
    if (!veri.komsular.some((x) => x.no === no)) veri.komsular.push({ no, gun: satirGunu(k.tarih), aile: aileEBelgeTuru(k.eBelgeTuru), gonderildi: k.gorunenDurum === "GONDERILDI", kaynak: k.kaynak });
  }
  const { gruplar, gonderilmis, degisecek } = hazirla(veri);
  for (const k of satirlar) {
    const no = String(k.belgeNo).trim().toUpperCase();
    const b: SiraBekleyen = { no, gun: satirGunu(k.tarih), aile: aileEBelgeTuru(k.eBelgeTuru), kaynak: k.kaynak };
    const g = gruplar.get(grupAnahtari(b.aile, siraParcala(no)!.onek));
    const bosluk = siraBoslugu(no, g, degisecek);
    if (bosluk) k.siraBoslugu = bosluk;
    if (gitmemis(k) && !gonderilmis.has(no)) {
      const metin = cakismaMetni(b, siraCakismalari(b, g, degisecek), g);
      if (metin) k.siraCakismasi = metin;
      // Önce küçük numara (koordinatör kuralı): ön yüz seçimde bunların bu satırdan önce olduğunu denetler
      const once = oncekiBekleyenler(b, g, degisecek);
      if (once.length) { k.oncekiBekleyenler = once.slice(0, ONCEKI_LISTE_SINIRI); k.oncekiBekleyenSayisi = once.length; }
      const uyari = sonSiraUyarisi(b, g);
      if (uyari) k.siraUyarisi = uyari;
    }
  }
  return liste;
}

/**
 * Kaynak gönderim ucunun denetimi (ön yüz atlansa da): belgenin numarası ve günü fişin kendisinden okunur, çakışma varsa 409 ile durur
 * (giden kaydı yazılmaz, numara yakılmaz, ICE'ye gidilmez). Numarasız fiş (numara gönderimde verilecek) ve gönderilmiş belge
 * (iptal edilmiş döviz fişinin yalnız iptali) denetlenmez.
 */
export async function kaynakSiraDenetle(k: KaynakKimlik, ctx?: DbContext): Promise<void> {
  const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
  const r = pool.request().input("id", sql.Int, k.belgeId).input("tur", sql.Int, k.belgeTuru).input("no", sql.VarChar(40), String(k.belgeNo || "").trim());
  let b: SiraBekleyen | null = null;
  if (k.evrakTuru === 0) {
    if (k.belgeTuru === 2) return;
    const x = (await r.query(`
      SELECT CAST(UPPER(CASE WHEN R.DURUM IS NOT NULL AND R.DURUM NOT IN ('GONDERILMEDI','HATA') THEN COALESCE(NULLIF(RTRIM(R.BELGE_NO),''), NULLIF(RTRIM(S.IRSALIYE_NO),''))
          ELSE COALESCE(NULLIF(RTRIM(S.IRSALIYE_NO),''), NULLIF(RTRIM(R.BELGE_NO),'')) END) AS varchar(40)) no, CONVERT(char(10), S.TARIH, 23) gun
      FROM dbo.TODVZ_SARRAF_FISI S
      OUTER APPLY (SELECT TOP 1 R.BELGE_NO, R.DURUM FROM dbo.TODVZ_EBELGE_KAYNAK R WHERE R.ANAHTAR=CONCAT('0:',S.SARRAF_FISI_ID,':',@tur) ORDER BY R.TARIH DESC) R
      WHERE S.SARRAF_FISI_ID=@id`)).recordset[0];
    if (x) b = { no: x.no, gun: x.gun, aile: k.belgeTuru === 3 ? "EGIDER" : "FATURA", kaynak: "SARRAF" };
  } else if (k.evrakTuru === 98) {
    const x = (await r.query(`SELECT CAST(UPPER(RTRIM(F.FATURA_NO)) AS varchar(40)) no, CONVERT(char(10), F.TARIH, 23) gun, F.FATURA_TIPI tip,
      CASE WHEN ISNULL(F.FIS_KAYNAGI,0)=1 THEN 'TICARI' ELSE 'PERAKENDE' END kaynak FROM dbo.TODVZ_FATURA F WHERE F.FATURA_ID=@id`)).recordset[0];
    if (x) b = { no: x.no, gun: x.gun, aile: Number(x.tip) === 0 ? "EGIDER" : "FATURA", kaynak: x.kaynak };
  } else if (k.evrakTuru === 99) {
    const kaynak = dovizBelgeKaynagiSql(await arbitrajTablosuVar(pool));
    const x = (await r.query(`SELECT TOP 1 CAST(UPPER(RTRIM(D.BELGE_NO)) AS varchar(40)) no, CONVERT(char(10), D.TARIH, 23) gun
      FROM ${kaynak} D WHERE D.BELGE_ID=@id AND D.FIS_TIPI=@tur AND (@no='' OR RTRIM(D.BELGE_NO)=@no)`)).recordset[0];
    if (x) b = { no: x.no, gun: x.gun, aile: "EDOVIZ", kaynak: "DOVIZ" };
  }
  const p = b && siraParcala(b.no);
  if (!b || !p || !/^\d{4}-\d{2}-\d{2}$/.test(b.gun)) return;
  const veri = await siraKomsulariOku([p.onek], b.aile === "EDOVIZ" ? { ilk: tarihEkle(b.gun, -DOVIZ_PENCERE_GUN), son: tarihEkle(b.gun, DOVIZ_PENCERE_GUN) } : null, ctx);
  const { gruplar, gonderilmis, degisecek } = hazirla(veri);
  if (gonderilmis.has(b.no)) return;
  const g = gruplar.get(grupAnahtari(b.aile, p.onek));
  const metin = cakismaMetni(b, siraCakismalari(b, g, degisecek), g);
  if (metin) throw ApiError.conflict(metin);
  // Önce küçük numara: aynı seri + yılda daha küçük numaralı gitmemiş Sarraf / Perakende / Ticari fişi varsa bu belge gitmez. Toplu gönderimde
  // küçükler önce gittiği (kaynak kaydı Gönderiliyor / Gönderildi olduğu) için engel kalkar; biri reddedilirse sonrakiler burada durur.
  const once = oncekiBekleyenler(b, g, degisecek);
  if (once.length) throw ApiError.conflict(`${onceMetni(once)} (${b.no} bunlardan büyük; ${b.no} gidince entegratör küçük numaraları kabul etmez). Küçük numaralıları birlikte seçip gönderin; gönderilmedi.`);
  // Askıdaki belge seriyi tutar (T2): küçük numaranın entegratör sonucu kesinleşmeden büyük numara gitmez
  const askida = askidakiKucukler(b, g);
  if (askida.length) throw ApiError.conflict(askidaMetni(b.no, askida));
}
