import ExcelJS from "exceljs";
import sql from "mssql";
import { ApiError } from "../../utils/ApiError.js";
import { DbBaglam, TicariStokSqlRepository } from "../../models/ticariStokSql.repository.js";
import { birimAdiDuzelt, teraziSatisFiyati, type TeraziDuzeni } from "./ticariHesap.js";
import { kasaFiyatiKdvDahil } from "../adisyon/masaFiyat.js";

/**
 * Teraziye ürün listesi (PLU) aktarımı (docs/TERAZI_ENTEGRASYON_YOL_HARITASI.md K1, S2, S6).
 * Terazi ürünü işaretli (terazi kodlu), etkin Kg / Gr / Adet kartları; fiyat etiketle satışta geçen KDV dahil terazi fiyatı (K6), Gr kartı
 * kg fiyatına çevrilir. Şablonlar markaların açık kılavuzlarından (bkz. belgedeki kaynaklar); kılavuzda bulunmayan ayrıntılar
 * "doğrulanmadı" diye işaretli, terazi programının sütun eşleme ekranında düzeltilir.
 */

export type TeraziSablonu = "genel" | "cas" | "rongta" | "mettler" | "ishida" | "aclas" | "digi" | "dibal" | "bizerba";

export interface TeraziSablonBilgisi {
  sablon: TeraziSablonu;
  ad: string;
  /** Ürettiği dosya: xlsx, sekmeli metin (.xls uzantılı, Rongta'nın kendi dışa aktarımı gibi) ya da csv */
  dosya: "xlsx" | "xls-sekmeli" | "csv";
  /** Terazi programında nasıl alınır (ekranda gösterilir) */
  aciklama: string;
}

export const TERAZI_SABLONLARI: TeraziSablonBilgisi[] = [
  { sablon: "genel", ad: "Genel (PLU, Ürün Kodu, Ad, Fiyat, Birim)", dosya: "xlsx",
    aciklama: "Her marka için: terazi programında Excel'den içe aktarın, sütunları bir kez eşleyip kaydedin." },
  { sablon: "cas", ad: "CAS (CL3000 / CL5200 / CL5500 / CL7200 — CL-Works)", dosya: "xlsx",
    aciklama: "CL-Works › Excel içe aktarma: sayfa \"PLU\"; sütunlar CL-Works alan adlarıyla, eşlemeyi bir kez kontrol edip Save ile saklayın. CL-Works yalnız .xls istiyorsa dosyayı Excel'de .xls olarak kaydedin." },
  { sablon: "rongta", ad: "Rongta / Palmx / TEM (RLS1000 / RLS1100 — RTPLU)", dosya: "xls-sekmeli",
    aciklama: "PLU Manager › From Excel Input PLU: dosya programın kendi dışa aktarımı gibi sekmeyle ayrılmış metindir (.xls)." },
  { sablon: "mettler", ad: "Mettler Toledo (bPlus / Tiger — Scale Manager)", dosya: "xlsx",
    aciklama: "Scale Manager › içe aktarma şablonu: sütunları PluNo, ItemNo, NameTextA, UnitPriceA, PriceUnitA alanlarına eşleyin; fiyat ondalığı 2." },
  { sablon: "ishida", ad: "Ishida (ScaleLink Pro / SLP-5)", dosya: "csv",
    aciklama: "Metin dosyası içe aktarma: \"Read input file column titles\" işaretli; fiyat kuruş (tam sayı)." },
  { sablon: "aclas", ad: "Aclas (LS2 / LS6 — Link65)", dosya: "xlsx",
    aciklama: "Aclas'ın içe aktarma biçimi açık kaynakta yok: genel dosyayı Tool › Import Data › PLU ile sütun eşleyerek alın." },
  { sablon: "digi", ad: "DIGI (SM-100 / SM-120 / SM-320)", dosya: "xlsx",
    aciklama: "DIGI'nin içe aktarma biçimi açık kaynakta yok: genel dosyayı bayinin programında sütun eşleyerek alın." },
  { sablon: "dibal", ad: "Dibal (G / K / D serisi)", dosya: "xlsx",
    aciklama: "Dibal'ın içe aktarma biçimi açık kaynakta yok: genel dosyayı bayinin programında sütun eşleyerek alın." },
  { sablon: "bizerba", ad: "Bizerba (RetailPowerScale)", dosya: "xlsx",
    aciklama: "Bizerba'nın içe aktarma biçimi açık kaynakta yok: genel dosyayı bayinin programında sütun eşleyerek alın." },
];

/** Teraziye giden satır: fiyat KDV dahil TL, tartılıda kg fiyatı */
export interface TeraziSatiri {
  stokKartId: number;
  plu: number;
  kod: string;
  ad: string;
  /** Kg (tartılı; Gr kartı kg'a çevrilir) ya da Adet */
  birim: "Kg" | "Adet";
  fiyat: number;
  /** Etiket barkodu öneki (27 ağırlık, 28 adet) */
  onek: string | null;
}

export interface KartHam {
  STOK_KART_ID: number; KOD: string; AD: string; BIRIM: string; SATIS_FIYATI: number | null; FIYAT_KDV_DAHIL: boolean | number; KDV_ORANI: number;
  PARA_KODU: string | null; TERAZI_KODU: number; TERAZI_FIYAT_TURU: number | null; TERAZI_FIYATI: number | null;
}

const y2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const tlMi = (p: unknown) => { const k = String(p ?? "").trim().toUpperCase(); return !k || k === "TL" || k === "TRY"; };

/** Kart satırlarından terazi satırları (saf; test edilir). Fiyatı olmayan / dövizli (elle terazi fiyatı yoksa) kart atlanır, uyarı yazılır. */
export function teraziSatirlari(kartlar: KartHam[], duzenler: TeraziDuzeni[]): { satirlar: TeraziSatiri[]; uyarilar: string[] } {
  const etkin = duzenler.filter((d) => d.aktif);
  const agirlikOnek = etkin.find((d) => d.degerTuru === "A")?.onek ?? etkin.find((d) => d.degerTuru === "F")?.onek ?? null;
  const adetOnek = etkin.find((d) => d.degerTuru === "N")?.onek ?? null;
  const satirlar: TeraziSatiri[] = [];
  const uyarilar: string[] = [];
  for (const k of kartlar) {
    const ad = String(k.AD ?? "").trim();
    const b = birimAdiDuzelt(k.BIRIM);
    if (b !== "Kg" && b !== "Gr" && b !== "Adet") { uyarilar.push(`${ad}: birimi ${k.BIRIM}; teraziye yalnız Kg, Gr ya da Adet kart gider.`); continue; }
    const kasa = tlMi(k.PARA_KODU) ? kasaFiyatiKdvDahil(k.SATIS_FIYATI, k.FIYAT_KDV_DAHIL === true || k.FIYAT_KDV_DAHIL === 1, k.KDV_ORANI) ?? 0 : 0;
    let fiyat = teraziSatisFiyati(k.TERAZI_FIYAT_TURU, k.TERAZI_FIYATI, kasa);
    if (!(fiyat > 0)) {
      uyarilar.push(tlMi(k.PARA_KODU) ? `${ad}: satış fiyatı yok; atlandı.` : `${ad}: döviz fiyatlı; terazi fiyatını elle yazın. Atlandı.`);
      continue;
    }
    // Gr kartında fiyat gram fiyatıdır (elle terazi fiyatı da); terazi kg fiyatı ister
    if (b === "Gr") fiyat = fiyat * 1000;
    const adetli = b === "Adet";
    if (adetli && !adetOnek) uyarilar.push(`${ad}: adet etiketi düzeni (ör. 28) etkin değil; Stok Ayarları › Terazi barkodu'na ekleyin.`);
    satirlar.push({ stokKartId: Number(k.STOK_KART_ID), plu: Number(k.TERAZI_KODU), kod: String(k.KOD ?? "").trim(), ad, birim: adetli ? "Adet" : "Kg", fiyat: y2(fiyat), onek: adetli ? adetOnek : agirlikOnek });
  }
  satirlar.sort((a, b) => a.plu - b.plu);
  return { satirlar, uyarilar };
}

const TR: Record<string, string> = { Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U", ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Â: "A", â: "a", Î: "I", î: "i", Û: "U", û: "u" };
/** Türkçe karakter desteklemeyen terazi için: ş → s, İ → I */
export const sadelestir = (s: string): string => s.replace(/[ÇĞİÖŞÜçğıöşüÂâÎîÛû]/g, (c) => TR[c] ?? c);

/** Ad sınırı (kılavuzlardan): CAS 40, Rongta 36, Mettler 30 (Tiger), diğerleri 40 */
const AD_SINIRI: Record<TeraziSablonu, number> = { genel: 200, cas: 40, rongta: 36, mettler: 30, ishida: 40, aclas: 200, digi: 200, dibal: 200, bizerba: 200 };

/** Şablonun sütun başlıkları ve satır değerleri (saf; test edilir) */
export function sablonTablosu(sablon: TeraziSablonu, satirlar: TeraziSatiri[], secenek: { sadelestir?: boolean } = {}): { baslik: string[]; degerler: (string | number)[][]; uyarilar: string[] } {
  const adYaz = (s: TeraziSatiri) => { const a = secenek.sadelestir ? sadelestir(s.ad) : s.ad; return a.slice(0, AD_SINIRI[sablon]); };
  const uyarilar: string[] = [];
  const uzun = satirlar.filter((s) => s.ad.length > AD_SINIRI[sablon]).length;
  if (uzun) uyarilar.push(`${uzun} ürünün adı ${AD_SINIRI[sablon]} karakterden uzun; kısaltıldı.`);
  switch (sablon) {
    case "cas":
      // CL-Works alan adları (CL-Works kılavuzu, Image 3-3 / Tablo 3-1). PLU Type 1 = tartılı, 2 = adetli (terazi menüsündeki numaralama; dosyadaki değer doğrulanmadı)
      return { baslik: ["Department No", "PLU No", "PLU Type", "ItemCode", "Name", "Prefix", "Price"],
        degerler: satirlar.map((s) => [1, s.plu, s.birim === "Adet" ? 2 : 1, s.plu, adYaz(s), s.onek ? Number(s.onek) : "", s.fiyat]), uyarilar };
    case "rongta":
      // RTPLU PLU Manager sütunları; barkod tipi 17 = "27" + 5 hane kod + 5 hane ağırlık + kontrol; adetli birim PCS(kg) (Quantity type 11)
      return { baslik: ["Hotkey", "PLU name", "LF Code", "Code", "Barcode type", "Unit Price", "Weight", "Quantity type", "Department", "Tare", "Shelf time", "Package type", "Package Weight"],
        degerler: satirlar.map((s) => [s.plu, adYaz(s), s.plu, s.plu, 17, s.fiyat.toFixed(2), s.birim === "Adet" ? "PCS(kg)" : "kg", s.birim === "Adet" ? 11 : 0, 1, 0, 0, 0, 0]), uyarilar };
    case "mettler":
      return { baslik: ["PluNo", "ItemNo", "NameTextA", "UnitPriceA", "PriceUnitA", "DeptNo"],
        degerler: satirlar.map((s) => [s.plu, s.plu, adYaz(s), s.fiyat, s.birim === "Adet" ? "PCS" : "KGM", 1]), uyarilar };
    case "ishida": {
      // SalesMode 0 = tartılı, 1 = sabit fiyat (adetli); UnitPrice kuruş, en çok 99999 (999,99 TL)
      const asan = satirlar.filter((s) => Math.round(s.fiyat * 100) > 99999).length;
      if (asan) uyarilar.push(`${asan} ürünün fiyatı 999,99 TL'yi aşıyor; Ishida dosyasında UnitPrice en çok 99999 (kuruş) olabilir.`);
      return { baslik: ["Plu_No", "SalesMode", "UnitPrice", "PosCode", "Line1"],
        degerler: satirlar.map((s) => [s.plu, s.birim === "Adet" ? 1 : 0, Math.round(s.fiyat * 100), s.plu, adYaz(s)]), uyarilar };
    }
    default:
      return { baslik: ["PLU", "Ürün Kodu", "Ad", "Fiyat", "Birim"], degerler: satirlar.map((s) => [s.plu, s.kod, adYaz(s), s.fiyat, s.birim]), uyarilar };
  }
}

const csvHucre = (v: string | number) => { const t = String(v); return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const sekmeHucre = (v: string | number) => String(v).replace(/[\t\r\n]/g, " ");

/** Dosya içeriği: xlsx (ExcelJS), sekmeli metin (UTF-16LE, BOM'lu "Unicode metin") ya da UTF-8 BOM'lu CSV */
export async function sablonDosyasi(sablon: TeraziSablonu, tablo: { baslik: string[]; degerler: (string | number)[][] }): Promise<{ icerik: Buffer; uzanti: string; tur: string }> {
  const bilgi = TERAZI_SABLONLARI.find((s) => s.sablon === sablon) ?? TERAZI_SABLONLARI[0];
  if (bilgi.dosya === "csv") {
    const metin = [tablo.baslik, ...tablo.degerler].map((r) => r.map(csvHucre).join(",")).join("\r\n") + "\r\n";
    return { icerik: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(metin, "utf8")]), uzanti: "csv", tur: "text/csv; charset=utf-8" };
  }
  if (bilgi.dosya === "xls-sekmeli") {
    const metin = [tablo.baslik, ...tablo.degerler].map((r) => r.map(sekmeHucre).join("\t")).join("\r\n") + "\r\n";
    return { icerik: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(metin, "utf16le")]), uzanti: "xls", tur: "application/vnd.ms-excel" };
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sablon === "cas" ? "PLU" : "Terazi");
  ws.addRow(tablo.baslik).font = { bold: true };
  for (const r of tablo.degerler) ws.addRow(r);
  ws.columns.forEach((c, i) => { c.width = Math.min(45, Math.max(10, tablo.baslik[i]?.length + 2 || 10)); });
  return { icerik: Buffer.from(await wb.xlsx.writeBuffer()), uzanti: "xlsx", tur: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
}

export interface AktarimIstegi { sablon?: string; sadelestir?: boolean; degisenler?: boolean }

const sablonOku = (s: unknown): TeraziSablonu => (TERAZI_SABLONLARI.some((x) => x.sablon === s) ? (s as TeraziSablonu) : "genel");

/** Terazi ürünlerini okur; degisenler: son aktarımdan beri PLU / ad / fiyat / birimi değişen ya da hiç aktarılmamış olanlar */
/** Teraziden kaldırılacak eski PLU: kart silindi / pasif / terazi kodu kalktı ya da kodu değişti (eski kod terazide kalmasın) */
export interface SilinecekPlu { stokKartId: number; plu: number; ad: string; neden: string }

/** Önceki aktarımla karşılaştırma (saf): gidecek satırlar ve teraziden silinecek eski PLU'lar */
export function aktarimFarki(satirlar: TeraziSatiri[], onceki: { STOK_KART_ID: number; PLU: number; AD: string; FIYAT: number; BIRIM: string }[], yalnizDegisenler: boolean) {
  const o = new Map(onceki.map((x) => [Number(x.STOK_KART_ID), x]));
  const degisen = (s: TeraziSatiri) => {
    const e = o.get(s.stokKartId);
    return !e || Number(e.PLU) !== s.plu || String(e.AD) !== s.ad || Math.abs(Number(e.FIYAT) - s.fiyat) > 0.004 || String(e.BIRIM) !== s.birim;
  };
  const simdi = new Map(satirlar.map((s) => [s.stokKartId, s]));
  const silinecek: SilinecekPlu[] = [];
  for (const e of onceki) {
    const s = simdi.get(Number(e.STOK_KART_ID));
    if (!s) silinecek.push({ stokKartId: Number(e.STOK_KART_ID), plu: Number(e.PLU), ad: String(e.AD), neden: "Kart silindi, pasif ya da terazi ürünü değil" });
    else if (s.plu !== Number(e.PLU)) silinecek.push({ stokKartId: s.stokKartId, plu: Number(e.PLU), ad: String(e.AD), neden: `Terazi kodu ${s.plu} oldu` });
  }
  silinecek.sort((x, y) => x.plu - y.plu);
  const degisenSayisi = satirlar.filter(degisen).length;
  return { secilen: yalnizDegisenler ? satirlar.filter(degisen) : satirlar, degisenSayisi, silinecek };
}

async function aktarimVerisi(ctx: DbBaglam | undefined, sablon: TeraziSablonu, g: AktarimIstegi) {
  const pool = await TicariStokSqlRepository.havuz(ctx);
  const r = await pool.request().input("S", sql.VarChar(20), sablon).query(`
    SELECT K.STOK_KART_ID, RTRIM(K.KOD) AS KOD, RTRIM(K.AD) AS AD, RTRIM(K.BIRIM) AS BIRIM, K.SATIS_FIYATI, K.FIYAT_KDV_DAHIL, K.KDV_ORANI, RTRIM(P.KOD) AS PARA_KODU,
      K.TERAZI_KODU, K.TERAZI_FIYAT_TURU, K.TERAZI_FIYATI
    FROM dbo.TODVZ_STOK_KART K LEFT JOIN dbo.TODVZ_PARA P ON P.PARA_ID = K.PARA_ID
    WHERE K.TERAZI_KODU IS NOT NULL AND K.AKTIF = 1 ORDER BY K.TERAZI_KODU;
    SELECT STOK_KART_ID, PLU, AD, FIYAT, RTRIM(BIRIM) AS BIRIM FROM dbo.TODVZ_TERAZI_AKTARIM WHERE SABLON = @S;`);
  const rs = r.recordsets as any[];
  const { satirlar, uyarilar } = teraziSatirlari(rs[0], await TicariStokSqlRepository.teraziDuzenleri(pool));
  const f = aktarimFarki(satirlar, rs[1], !!g.degisenler);
  return { pool, satirlar: f.secilen, toplam: satirlar.length, degisenSayisi: f.degisenSayisi, silinecek: f.silinecek, uyarilar };
}

/** Önizleme: kaç ürün gidecek, teraziden silinecekler, uyarılar, ilk satırlar */
export async function teraziAktarimOnizle(ctx: DbBaglam | undefined, g: AktarimIstegi) {
  const sablon = sablonOku(g.sablon);
  const v = await aktarimVerisi(ctx, sablon, g);
  const t = sablonTablosu(sablon, v.satirlar, { sadelestir: !!g.sadelestir });
  return { sablon, adet: v.satirlar.length, toplam: v.toplam, degisenSayisi: v.degisenSayisi, silinecek: v.silinecek, uyarilar: [...v.uyarilar, ...t.uyarilar], baslik: t.baslik, ornek: t.degerler.slice(0, 20), sablonlar: TERAZI_SABLONLARI };
}

/**
 * Dosya: üretilir; içeriği onay bekleyen taslak olarak saklanır (imza). Ekranda dosya indikten sonra "teraziye aktarıldı" onayıyla
 * (teraziAktarimOnayla) son aktarılan hâl yazılır: indirme yarıda kalırsa ya da teraziye alınmazsa "yalnız değişenler" bozulmaz.
 */
export async function teraziAktarimDosyasi(ctx: DbBaglam | undefined, g: AktarimIstegi) {
  const sablon = sablonOku(g.sablon);
  const v = await aktarimVerisi(ctx, sablon, g);
  const t = sablonTablosu(sablon, v.satirlar, { sadelestir: !!g.sadelestir });
  const d = await sablonDosyasi(sablon, t);
  let imza: string | null = null;
  if (v.satirlar.length || v.silinecek.length) {
    const tx = new sql.Transaction(v.pool);
    await tx.begin();
    try {
      const yeni = await new sql.Request(tx).query(`DELETE FROM dbo.TODVZ_TERAZI_AKTARIM_TASLAK WHERE ZAMAN < DATEADD(DAY, -2, GETDATE()); SELECT CAST(NEWID() AS VARCHAR(36)) AS IMZA;`);
      imza = String(yeni.recordset[0].IMZA);
      const kayit = [
        ...v.satirlar.map((s) => ({ k: s.stokKartId, p: s.plu, a: s.ad, f: s.fiyat as number | null, b: s.birim as string | null, sil: 0 })),
        ...v.silinecek.map((s) => ({ k: s.stokKartId, p: s.plu, a: s.ad, f: null, b: null, sil: 1 })),
      ];
      for (let i = 0; i < kayit.length; i += 300) {
        const req = new sql.Request(tx).input("I", sql.UniqueIdentifier, imza).input("S", sql.VarChar(20), sablon);
        const satir = kayit.slice(i, i + 300).map((x, j) => {
          req.input(`K${j}`, sql.Int, x.k).input(`P${j}`, sql.Int, x.p).input(`A${j}`, sql.NVarChar(200), x.a).input(`F${j}`, sql.Decimal(18, 4), x.f).input(`B${j}`, sql.VarChar(20), x.b).input(`D${j}`, sql.Bit, x.sil);
          return `(@I, @S, @K${j}, @P${j}, @A${j}, @F${j}, @B${j}, @D${j})`;
        });
        await req.query(`INSERT INTO dbo.TODVZ_TERAZI_AKTARIM_TASLAK (IMZA, SABLON, STOK_KART_ID, PLU, AD, FIYAT, BIRIM, SILINECEK) VALUES ${satir.join(",")}`);
      }
      await tx.commit();
    } catch (e) {
      await tx.rollback().catch(() => undefined);
      throw e;
    }
  }
  const tarih = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return { ...d, ad: `terazi-${sablon}-${tarih}.${d.uzanti}`, adet: v.satirlar.length, silinecek: v.silinecek.length, imza };
}

/** Onay: indirilen dosya teraziye alındı; dosyadaki satırlar son aktarılan hâl olur, silinecek PLU'lar izden çıkar */
export async function teraziAktarimOnayla(ctx: DbBaglam | undefined, imza: unknown) {
  const i = String(imza ?? "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(i)) throw ApiError.badRequest("Aktarım imzası geçersiz.");
  const pool = await TicariStokSqlRepository.havuz(ctx);
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const r = await new sql.Request(tx).input("I", sql.UniqueIdentifier, i).query(`
      DECLARE @N INT = (SELECT COUNT(*) FROM dbo.TODVZ_TERAZI_AKTARIM_TASLAK WITH (UPDLOCK, HOLDLOCK) WHERE IMZA = @I);
      IF @N > 0
      BEGIN
        DELETE H FROM dbo.TODVZ_TERAZI_AKTARIM H JOIN dbo.TODVZ_TERAZI_AKTARIM_TASLAK T ON T.SABLON = H.SABLON AND T.STOK_KART_ID = H.STOK_KART_ID
          WHERE T.IMZA = @I AND T.SILINECEK = 1
            AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_TERAZI_AKTARIM_TASLAK Y WHERE Y.IMZA = @I AND Y.SILINECEK = 0 AND Y.STOK_KART_ID = T.STOK_KART_ID);
        MERGE dbo.TODVZ_TERAZI_AKTARIM WITH (HOLDLOCK) AS H
        USING (SELECT SABLON, STOK_KART_ID, PLU, AD, FIYAT, BIRIM FROM dbo.TODVZ_TERAZI_AKTARIM_TASLAK WHERE IMZA = @I AND SILINECEK = 0) AS Y
          ON H.SABLON = Y.SABLON AND H.STOK_KART_ID = Y.STOK_KART_ID
        WHEN MATCHED THEN UPDATE SET PLU = Y.PLU, AD = Y.AD, FIYAT = Y.FIYAT, BIRIM = Y.BIRIM, ZAMAN = GETDATE()
        WHEN NOT MATCHED THEN INSERT (SABLON, STOK_KART_ID, PLU, AD, FIYAT, BIRIM) VALUES (Y.SABLON, Y.STOK_KART_ID, Y.PLU, Y.AD, Y.FIYAT, Y.BIRIM);
        DELETE FROM dbo.TODVZ_TERAZI_AKTARIM_TASLAK WHERE IMZA = @I;
      END
      SELECT @N AS N;`);
    await tx.commit();
    if (!Number(r.recordset[0]?.N)) throw ApiError.notFound("Bu aktarım bulunamadı ya da zaten onaylandı; dosyayı yeniden indirin.");
    return { onaylanan: Number(r.recordset[0].N) };
  } catch (e) {
    await tx.rollback().catch(() => undefined);
    throw e;
  }
}

/* ───── Teraziler (ağ gönderimine hazırlık, K8) ───── */

export const TERAZI_MARKALARI = ["cas", "rongta", "mettler", "ishida", "aclas", "digi", "dibal", "bizerba", "diger"] as const;
export type TeraziMarkasi = (typeof TERAZI_MARKALARI)[number];

export interface TeraziCihazi { teraziId: number; ad: string; marka: TeraziMarkasi; model: string | null; ip: string | null; kapi: number | null; aktif: boolean; sonGonderim: string | null }

/** Ağdan gönderimi yazılmış markalar: henüz yok (markanın protokol belgesi / SDK'sı ve deneme terazisi gerekiyor; belgede §6) */
export const AG_GONDERIMI_HAZIR: readonly TeraziMarkasi[] = [];

/** Varsayılan kapılar (yalnız kılavuzda yazanlar): CAS iletişim kütüphanesi 20304 */
export const VARSAYILAN_KAPI: Partial<Record<TeraziMarkasi, number>> = { cas: 20304 };

const ipGecerli = (ip: string) => /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(ip);
/** Dükkândaki yerel ağ adresi (yazdırma ajanı da yalnız bunlara bağlanır: printercekmeApp/teraziAg.js) */
const yerelAgMi = (ip: string) => { const [a, b] = ip.split(".").map(Number); return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168); };

/** Terazi tanımı denetimi (saf); hata yoksa null */
export function teraziCihaziDenetle(g: Partial<{ ad: string; marka: string; ip: string | null; kapi: number | string | null }>): string | null {
  if (!String(g.ad ?? "").trim()) return "Terazi adı zorunlu.";
  if (String(g.ad).trim().length > 60) return "Terazi adı en çok 60 karakter olabilir.";
  if (!TERAZI_MARKALARI.includes(String(g.marka ?? "") as TeraziMarkasi)) return "Marka seçilmeli.";
  const ip = String(g.ip ?? "").trim();
  if (ip && !ipGecerli(ip)) return "IP adresi 192.168.1.50 gibi olmalı.";
  if (ip && !yerelAgMi(ip)) return "Terazi dükkânın yerel ağında olmalı (192.168.x.x, 10.x.x.x ya da 172.16–31.x.x).";
  const k = String(g.kapi ?? "").trim();
  if (k && !(Number.isInteger(Number(k)) && Number(k) >= 1 && Number(k) <= 65535)) return "Kapı 1 ile 65535 arasında olmalı.";
  return null;
}

const cihazModeli = (r: any): TeraziCihazi => ({
  teraziId: Number(r.TERAZI_ID), ad: String(r.AD ?? "").trim(), marka: (TERAZI_MARKALARI.includes(String(r.MARKA ?? "").trim() as TeraziMarkasi) ? String(r.MARKA).trim() : "diger") as TeraziMarkasi,
  model: r.MODEL ? String(r.MODEL).trim() : null, ip: r.IP ? String(r.IP).trim() : null, kapi: r.KAPI === null || r.KAPI === undefined ? null : Number(r.KAPI),
  aktif: r.AKTIF === true || r.AKTIF === 1, sonGonderim: r.SON_GONDERIM ? new Date(r.SON_GONDERIM).toISOString() : null,
});

export async function teraziler(ctx?: DbBaglam): Promise<{ teraziler: TeraziCihazi[]; agGonderimiHazir: readonly TeraziMarkasi[]; varsayilanKapi: typeof VARSAYILAN_KAPI }> {
  const pool = await TicariStokSqlRepository.havuz(ctx);
  const r = await pool.request().query(`SELECT TERAZI_ID, AD, MARKA, MODEL, IP, KAPI, AKTIF, SON_GONDERIM FROM dbo.TODVZ_TERAZI ORDER BY AD, TERAZI_ID`);
  return { teraziler: r.recordset.map(cihazModeli), agGonderimiHazir: AG_GONDERIMI_HAZIR, varsayilanKapi: VARSAYILAN_KAPI };
}

export async function teraziKaydet(ctx: DbBaglam | undefined, g: Partial<{ teraziId: number | null; ad: string; marka: string; model: string | null; ip: string | null; kapi: number | string | null; aktif: boolean }>): Promise<TeraziCihazi> {
  const h = teraziCihaziDenetle(g);
  if (h) throw ApiError.badRequest(h);
  const pool = await TicariStokSqlRepository.havuz(ctx);
  const k = String(g.kapi ?? "").trim();
  const req = pool.request().input("ID", sql.Int, Number(g.teraziId) || 0).input("AD", sql.NVarChar(60), String(g.ad).trim()).input("M", sql.VarChar(20), String(g.marka))
    .input("MO", sql.NVarChar(40), String(g.model ?? "").trim().slice(0, 40) || null).input("IP", sql.VarChar(45), String(g.ip ?? "").trim() || null)
    .input("K", sql.Int, k ? Number(k) : null).input("A", sql.Bit, g.aktif === false ? 0 : 1);
  const r = await req.query(`
    IF @ID > 0 UPDATE dbo.TODVZ_TERAZI SET AD = @AD, MARKA = @M, MODEL = @MO, IP = @IP, KAPI = @K, AKTIF = @A WHERE TERAZI_ID = @ID
    ELSE BEGIN INSERT INTO dbo.TODVZ_TERAZI (AD, MARKA, MODEL, IP, KAPI, AKTIF) VALUES (@AD, @M, @MO, @IP, @K, @A); SET @ID = SCOPE_IDENTITY(); END
    SELECT TERAZI_ID, AD, MARKA, MODEL, IP, KAPI, AKTIF, SON_GONDERIM FROM dbo.TODVZ_TERAZI WHERE TERAZI_ID = @ID;`);
  if (!r.recordset.length) throw ApiError.notFound("Terazi bulunamadı.");
  return cihazModeli(r.recordset[0]);
}

export async function teraziSil(ctx: DbBaglam | undefined, id: number): Promise<{ silindi: boolean }> {
  const pool = await TicariStokSqlRepository.havuz(ctx);
  const r = await pool.request().input("ID", sql.Int, id).query(`DELETE FROM dbo.TODVZ_TERAZI WHERE TERAZI_ID = @ID; SELECT @@ROWCOUNT AS N;`);
  return { silindi: Number(r.recordset[0]?.N) > 0 };
}
