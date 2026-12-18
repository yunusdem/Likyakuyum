import sql from "mssql";
import { TicariGirisSqlRepository } from "../../models/ticariGirisSql.repository.js";
import { TicariTedarikciIadeSqlRepository } from "../../models/ticariTedarikciIadeSql.repository.js";
import { TicariParcalamaSqlRepository } from "../../models/ticariParcalamaSql.repository.js";
import { TicariFireSqlRepository, TicariSayimSqlRepository } from "../../models/ticariSayimFireSql.repository.js";
import { stokIslemKilidi } from "../../models/ticariStokSql.repository.js";
import { gelenBul, satirEkle, tabloVar, vezneNedeni } from "./fisAktarimOrtak.js";
import { Aday, AktarSonucu, CalismaBaglami, IcerikImzasi, TurIsleyici, acikKume, adayIstegi, belgeAdi, gelenIleBagla, icerikleBagla, idSuzgeci, imzaParca as P, kilitKarari } from "./fisAktarimTur.js";
import { kartlariEsle, sayimKilidi } from "./stokOrtak.js";

/**
 * Ticari stok belgeleri (docs/ALAN_FIS_AKTARIM.md Faz 6): stok giriş (e-Faturadan giriş dahil), tedarikçiye iade, parçalama, fire,
 * onaylı sayım. Doğal kimlikleri yok: kopya gelen kaydıyla bilinir (e-Faturadan girişte ayrıca faturanın ETTN'i). Kopya R'nin kayıt
 * işleviyle yazılır; stok hareketi, ortalama maliyet, tedarikçi cari hareketi (giriş HT 6, iade HT 7) R'de bir kez oluşur — o cari
 * hareketler ayrıca aktarılmaz. Numara (SG / TI / PR / FR / SY + yıl) kayıt işlevinde R'nin serisinden verilir; A'daki numara R'de
 * boştaysa geri yazılır, doluysa onay ister (FA11). Eksi stok R'nin ayarına göre (Engelle ise belge aktarılmaz, uyarı).
 */

export const TUR_STOK_GIRIS = "STOK_GIRIS";
export const TUR_TEDARIKCI_IADE = "TEDARIKCI_IADE";
export const TUR_PARCALAMA = "PARCALAMA";
export const TUR_FIRE = "FIRE";
export const TUR_SAYIM = "SAYIM";

const metin = (v: unknown): string => String(v ?? "").trim();
const gun = (d: unknown): string | null => (d instanceof Date ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const ctxR = (c: CalismaBaglami) => ({ dbServer: c.hedef.dbServer, dbName: c.hedef.dbName });

export interface BasitTur {
  tur: string;
  ad: string;
  tablo: string;
  idKolon: string;
  noKolon: string;
  /** İki alanda da olması gereken tablolar */
  tablolar: string[];
  /** Ek aday koşulu (takma ad B); işlev: kaynak alanın tablolarına göre kurulur */
  kosul?: string | ((c: CalismaBaglami) => Promise<string>);
  aktar: (c: CalismaBaglami, aday: Aday) => Promise<AktarSonucu>;
  /** Gelen kaydından başka bağlama (e-Faturadan girişin ETTN'i) */
  ekBagla?: (c: CalismaBaglami, adaylar: Aday[]) => Promise<Map<number, number>>;
  /** İçerikle eşleme (FA13): hedefte aynı içerikli kayıt kopyası sayılır */
  imza?: IcerikImzasi;
}

/** Doğal kimliği olmayan, tek tablolu belge türünün aday / kalan / bağlama işleri (stok belgeleri, kasa, cari, banka…) */
export const isleyici = (t: BasitTur): TurIsleyici => ({
  tur: t.tur,
  ad: t.ad,
  async hazirMi(c) {
    const q = `SELECT CASE WHEN ${t.tablolar.map((x) => `OBJECT_ID('dbo.${x}','U') IS NULL`).join(" OR ")} THEN 0 ELSE 1 END AS V`;
    const [a, r] = await Promise.all([c.kaynakPool.request().query(q), c.hedefPool.request().query(q)]);
    return Number(a.recordset?.[0]?.V) === 1 && Number(r.recordset?.[0]?.V) === 1;
  },
  async adaylar(c, adet) {
    const req = adayIstegi(c, t.tur).input("N", sql.Int, adet);
    const ek = idSuzgeci(c, req, `B.${t.idKolon}`);
    const kosul = typeof t.kosul === "function" ? await t.kosul(c) : t.kosul;
    const r = await req.query(`${acikKume(`dbo.${t.tablo}`, t.idKolon)}
      SELECT TOP (@N) B.${t.idKolon} AS ID, B.${t.noKolon} AS NO, B.TARIH FROM #ACIK X JOIN dbo.${t.tablo} B ON B.${t.idKolon} = X.ID
      WHERE 1=1${kosul ? ` AND ${kosul}` : ""}${ek}
      ORDER BY B.TARIH, B.${t.idKolon};
      DROP TABLE #ACIK;`);
    return (r.recordset || []).map((x: any) => ({ id: Number(x.ID), belge: belgeAdi(x.NO), tarih: x.TARIH ?? null }));
  },
  async kalan(c) {
    const req = adayIstegi(c, t.tur);
    const ek = idSuzgeci(c, req, `B.${t.idKolon}`);
    const kosul = typeof t.kosul === "function" ? await t.kosul(c) : t.kosul;
    const r = await req.query(`${acikKume(`dbo.${t.tablo}`, t.idKolon)}
      SELECT COUNT(*) AS N FROM #ACIK X JOIN dbo.${t.tablo} B ON B.${t.idKolon} = X.ID WHERE 1=1${kosul ? ` AND ${kosul}` : ""}${ek};
      DROP TABLE #ACIK;`);
    return Number(r.recordset?.[0]?.N) || 0;
  },
  async bagla(c, adaylar) {
    const m = await gelenIleBagla(c, t.tur, adaylar);
    if (t.ekBagla) for (const [k, v] of await t.ekBagla(c, adaylar.filter((a) => !m.has(a.id)))) m.set(k, v);
    if (t.imza) for (const [k, v] of await icerikleBagla(c, t.tur, t, t.imza, adaylar.filter((a) => !m.has(a.id)))) m.set(k, v);
    return m;
  },
  aktar: t.aktar,
});

/** Numara R'deki aynı türden başka belgede var mı */
const numaraDolu = async (R: sql.ConnectionPool | sql.Transaction, tablo: string, noKolon: string, no: string): Promise<boolean> => {
  if (!no) return false;
  const r = await new sql.Request(R as any).input("N", sql.VarChar(50), no).query(`SELECT TOP 1 1 AS V FROM dbo.${tablo} WHERE RTRIM(${noKolon})=@N`);
  return !!r.recordset?.length;
};

/**
 * Kayıttan sonra A'daki numarayı kopyaya yazar (R'de boştaysa); tedarikçi cari hareketinin açıklamasındaki numara da değişir.
 * Yeni numaralı aktarımda (onaydan sonra) R'nin verdiği numara kalır.
 */
const numarayiGeriYaz = async (
  R: sql.ConnectionPool | sql.Transaction,
  t: { tablo: string; idKolon: string; noKolon: string },
  id: number,
  no: string,
  cariHareket?: { onEk: string }
): Promise<void> => {
  if (!no) return;
  await new sql.Request(R as any).input("I", sql.Int, id).input("N", sql.VarChar(50), no).query(`
    DECLARE @ESKI VARCHAR(50) = (SELECT RTRIM(${t.noKolon}) FROM dbo.${t.tablo} WHERE ${t.idKolon}=@I);
    IF @ESKI IS NOT NULL AND @ESKI<>@N AND NOT EXISTS (SELECT 1 FROM dbo.${t.tablo} WHERE RTRIM(${t.noKolon})=@N AND ${t.idKolon}<>@I)
    BEGIN
      UPDATE dbo.${t.tablo} SET ${t.noKolon}=@N WHERE ${t.idKolon}=@I;
      ${
        cariHareket
          ? `UPDATE H SET ACIKLAMA='${cariHareket.onEk}' + @N FROM dbo.TODVZ_CARI_HAREKET H JOIN dbo.${t.tablo} B ON B.CARI_HAREKET_ID=H.CARI_HAREKET_ID
             WHERE B.${t.idKolon}=@I AND H.ACIKLAMA='${cariHareket.onEk}' + @ESKI;`
          : ""
      }
    END`);
};

/** Ortak ön denetim: kartlar eşlenir, kilit + numara kararı */
async function hazirla(c: CalismaBaglami, o: { kartIdler: unknown[]; tarih: Date | null; no: string; tablo: string; noKolon: string }) {
  const kartlar = await kartlariEsle(c.esleme, o.kartIdler as number[]);
  if ("neden" in kartlar) return { sonuc: kartlar as AktarSonucu };
  const cakisan = (await numaraDolu(c.hedefPool, o.tablo, o.noKolon, o.no)) ? o.no : null;
  const karar = kilitKarari(c, { tarih: o.tarih, cakisan, sayimKilidi: await sayimKilidi(c.hedefPool, [...kartlar.map.values()], o.tarih) });
  if ("sonuc" in karar) return { sonuc: karar.sonuc };
  return { kartlar: kartlar.map, yeniNumara: karar.yeniNumara };
}

// ------------------------------------------------------------------------------------------------------------------------------
// Stok giriş (e-Faturadan giriş: faturanın alım kaydı da)
// ------------------------------------------------------------------------------------------------------------------------------
const GIRIS = { tablo: "TODVZ_STOK_GIRIS", idKolon: "STOK_GIRIS_ID", noKolon: "FIS_NO" };

export const stokGirisIsleyici = isleyici({
  tur: TUR_STOK_GIRIS,
  ad: "Stok giriş fişi",
  ...GIRIS,
  imza: {
    from: "dbo.TODVZ_STOK_GIRIS B",
    ifade: P.birlestir([P.kod("B.FIS_NO"), P.tarih("B.TARIH"), P.satirlar("TODVZ_STOK_GIRIS_SATIRI", "STOK_GIRIS_ID", `${P.kod("K.KOD")} + N':' + ${P.sayi("S.MIKTAR")}`, "LEFT JOIN dbo.TODVZ_STOK_KART K ON K.STOK_KART_ID=S.STOK_KART_ID")]),
  },
  tablolar: ["TODVZ_STOK_GIRIS", "TODVZ_STOK_GIRIS_SATIRI", "TODVZ_STOK_KART", "TODVZ_STOK_HAREKET"],
  kosul: "EXISTS (SELECT 1 FROM dbo.TODVZ_STOK_GIRIS_SATIRI S WHERE S.STOK_GIRIS_ID=B.STOK_GIRIS_ID)",
  async ekBagla(c, adaylar) {
    const m = new Map<number, number>();
    if (!adaylar.length || !(await tabloVar(c.kaynakPool, "TODVZ_STOK_EFATURA_ALIM")) || !(await tabloVar(c.hedefPool, "TODVZ_STOK_EFATURA_ALIM"))) return m;
    const a = await c.kaynakPool.request().input("X", sql.NVarChar(sql.MAX), adaylar.map((x) => `<i>${x.id}</i>`).join("")).query(`
      DECLARE @xd XML = CAST(@X AS XML);
      SELECT STOK_GIRIS_ID, CAST(ETTN AS VARCHAR(36)) AS E FROM dbo.TODVZ_STOK_EFATURA_ALIM WHERE STOK_GIRIS_ID IN (SELECT X.i.value('.', 'INT') FROM @xd.nodes('/i') X(i))`);
    for (const x of a.recordset || []) {
      const h = await c.hedefPool.request().input("E", sql.UniqueIdentifier, x.E).query(`SELECT TOP 1 STOK_GIRIS_ID FROM dbo.TODVZ_STOK_EFATURA_ALIM WHERE ETTN=@E`);
      if (h.recordset?.[0]) m.set(Number(x.STOK_GIRIS_ID), Number(h.recordset[0].STOK_GIRIS_ID));
    }
    return m;
  },
  async aktar(c, aday) {
    const { kaynakPool: A, hedefPool: R, esleme } = c;
    const g = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_STOK_GIRIS WHERE STOK_GIRIS_ID=@I`)).recordset?.[0];
    if (!g) return { neden: "Fiş kaynak alanda bulunamadı (silinmiş olabilir)." };
    const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_STOK_GIRIS_SATIRI WHERE STOK_GIRIS_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    const alim = (await tabloVar(A, "TODVZ_STOK_EFATURA_ALIM"))
      ? (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_STOK_EFATURA_ALIM WHERE STOK_GIRIS_ID=@I`)).recordset?.[0]
      : null;
    if (alim && !(await tabloVar(R, "TODVZ_STOK_EFATURA_ALIM"))) return { neden: "Hedef alanda e-Faturadan giriş tablosu yok." };
    const h = await hazirla(c, { kartIdler: satirlar.map((s: any) => s.STOK_KART_ID), tarih: g.TARIH ?? null, no: metin(g.FIS_NO), ...GIRIS });
    if ("sonuc" in h) return h.sonuc!;
    // Kayıt işlevi 0 kimlikli vezneyi 1'e yazar: hedefte 0 kimlikli vezneye düşen fiş aktarılmaz
    const vezneId = g.VEZNE_ID != null ? await esleme.vezne(g.VEZNE_ID) : null;
    if (vezneId === 0) return { neden: vezneNedeni(0) };
    const cariKartId = g.CARI_KART_ID ? await esleme.cari(g.CARI_KART_ID) : null;
    if (g.CARI_KART_ID && !cariKartId) return { neden: "Fişin tedarikçisi (cari) kaynak alanda bulunamadı." };
    const kullaniciId = (await esleme.kullanici(g.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? undefined;
    const tx = new sql.Transaction(R);
    await tx.begin();
    try {
      await stokIslemKilidi(tx);
      const r = await TicariGirisSqlRepository.yaz(
        tx,
        {
          tarih: (g.TARIH ?? new Date()) as any,
          cariKartId,
          belgeNo: g.BELGE_NO ?? null,
          aciklama: g.ACIKLAMA ?? null,
          vezneId,
          eksiStokOnay: true,
          satirlar: satirlar.map((s: any) => ({
            stokKartId: h.kartlar!.get(Number(s.STOK_KART_ID))!,
            miktar: Number(s.MIKTAR) || 0,
            birimFiyat: Number(s.BIRIM_FIYAT) || 0,
            kdvOrani: Number(s.KDV_ORANI) || 0,
            skt: gun(s.SKT),
            partiNo: s.PARTI_NO ?? null,
          })),
        },
        kullaniciId,
        { sktZorunlu: false }
      );
      if (!h.yeniNumara) await numarayiGeriYaz(tx, GIRIS, r.id, metin(g.FIS_NO), { onEk: "Stok Giriş Fişi No: " });
      if (alim) {
        await satirEkle(R, "TODVZ_STOK_EFATURA_ALIM", alim, { STOK_GIRIS_ID: r.id, CARI_KART_ID: cariKartId ?? (await esleme.cari(alim.CARI_KART_ID)), EKLEYEN_ID: kullaniciId ?? null }, tx);
      }
      await tx.commit();
      return { hedefId: r.id };
    } catch (e) {
      await tx.rollback().catch(() => undefined);
      throw e;
    }
  },
});

// ------------------------------------------------------------------------------------------------------------------------------
// Tedarikçiye iade (girişe bağlıysa giriş önce aktarılmış olmalı)
// ------------------------------------------------------------------------------------------------------------------------------
const TIADE = { tablo: "TODVZ_STOK_TEDARIKCI_IADE", idKolon: "IADE_ID", noKolon: "IADE_NO" };

export const tedarikciIadeIsleyici = isleyici({
  tur: TUR_TEDARIKCI_IADE,
  ad: "Tedarikçiye iade",
  ...TIADE,
  imza: {
    from: "dbo.TODVZ_STOK_TEDARIKCI_IADE B",
    ifade: P.birlestir([P.kod("B.IADE_NO"), P.tarih("B.TARIH"), P.satirlar("TODVZ_STOK_TEDARIKCI_IADE_SATIR", "IADE_ID", `${P.kod("K.KOD")} + N':' + ${P.sayi("S.MIKTAR")}`, "LEFT JOIN dbo.TODVZ_STOK_KART K ON K.STOK_KART_ID=S.STOK_KART_ID")]),
  },
  tablolar: ["TODVZ_STOK_TEDARIKCI_IADE", "TODVZ_STOK_TEDARIKCI_IADE_SATIR", "TODVZ_STOK_KART", "TODVZ_STOK_HAREKET"],
  kosul: "EXISTS (SELECT 1 FROM dbo.TODVZ_STOK_TEDARIKCI_IADE_SATIR S WHERE S.IADE_ID=B.IADE_ID)",
  async aktar(c, aday) {
    const { kaynakPool: A, esleme } = c;
    const f = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_STOK_TEDARIKCI_IADE WHERE IADE_ID=@I`)).recordset?.[0];
    if (!f) return { neden: "Belge kaynak alanda bulunamadı (silinmiş olabilir)." };
    const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_STOK_TEDARIKCI_IADE_SATIR WHERE IADE_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    let girisR: number | null = null;
    if (f.STOK_GIRIS_ID) {
      girisR = await gelenBul(c.hedefPool, c.kaynak.dbName, TUR_STOK_GIRIS, Number(f.STOK_GIRIS_ID));
      if (!girisR) {
        const no = (await A.request().input("I", sql.Int, f.STOK_GIRIS_ID).query(`SELECT RTRIM(FIS_NO) AS N FROM dbo.TODVZ_STOK_GIRIS WHERE STOK_GIRIS_ID=@I`)).recordset?.[0]?.N;
        return { neden: `İadenin stok giriş fişi (${no || f.STOK_GIRIS_ID}) henüz hedef alana aktarılmadı; o aktarılınca bu iade de aktarılır.` };
      }
    }
    const h = await hazirla(c, { kartIdler: satirlar.map((s: any) => s.STOK_KART_ID), tarih: f.TARIH ?? null, no: metin(f.IADE_NO), ...TIADE });
    if ("sonuc" in h) return h.sonuc!;
    const cariKartId = f.CARI_KART_ID ? await esleme.cari(f.CARI_KART_ID) : null;
    if (f.CARI_KART_ID && !cariKartId) return { neden: "Tedarikçi (cari) kaynak alanda bulunamadı." };
    const vezneId = f.VEZNE_ID != null ? await esleme.vezne(f.VEZNE_ID) : null;
    if (vezneId === 0) return { neden: vezneNedeni(0, "Belgenin") };
    const kullaniciId = (await esleme.kullanici(f.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? undefined;
    const r: any = await TicariTedarikciIadeSqlRepository.kaydet(
      {
        stokGirisId: girisR,
        cariKartId: girisR ? undefined : cariKartId,
        tarih: (f.TARIH ?? new Date()) as any,
        belgeNo: f.BELGE_NO ?? null,
        aciklama: f.ACIKLAMA ?? null,
        vezneId,
        eksiStokOnay: true,
        satirlar: satirlar.map((s: any) =>
          girisR && s.GIRIS_SATIR_NO
            ? { girisSatirNo: Number(s.GIRIS_SATIR_NO), miktar: Number(s.MIKTAR) || 0 }
            : { stokKartId: h.kartlar!.get(Number(s.STOK_KART_ID))!, miktar: Number(s.MIKTAR) || 0, birimFiyat: Number(s.BIRIM_FIYAT) || 0, kdvOrani: Number(s.KDV_ORANI) || 0 }
        ),
      } as any,
      kullaniciId,
      ctxR(c)
    );
    const id = Number(r?.fis?.iadeId) || 0;
    if (!id) throw new Error("Tedarikçiye iade hedef alana kaydedildi ama kimliği okunamadı.");
    if (!h.yeniNumara) await numarayiGeriYaz(c.hedefPool, TIADE, id, metin(f.IADE_NO), { onEk: "Tedarikçiye İade No: " });
    return { hedefId: id };
  },
});

// ------------------------------------------------------------------------------------------------------------------------------
// Parçalama
// ------------------------------------------------------------------------------------------------------------------------------
const PARCA = { tablo: "TODVZ_STOK_PARCALAMA", idKolon: "PARCALAMA_ID", noKolon: "PARCALAMA_NO" };

export const parcalamaIsleyici = isleyici({
  tur: TUR_PARCALAMA,
  ad: "Parçalama fişi",
  ...PARCA,
  imza: {
    from: "dbo.TODVZ_STOK_PARCALAMA B",
    ifade: P.birlestir([P.kod("B.PARCALAMA_NO"), P.tarih("B.TARIH"), P.sayi("B.GIRDI_MIKTAR"), P.satirlar("TODVZ_STOK_PARCALAMA_SATIR", "PARCALAMA_ID", `${P.kod("K.KOD")} + N':' + ${P.sayi("S.MIKTAR")}`, "LEFT JOIN dbo.TODVZ_STOK_KART K ON K.STOK_KART_ID=S.STOK_KART_ID")]),
  },
  tablolar: ["TODVZ_STOK_PARCALAMA", "TODVZ_STOK_PARCALAMA_SATIR", "TODVZ_STOK_KART", "TODVZ_STOK_HAREKET"],
  async aktar(c, aday) {
    const { kaynakPool: A, esleme } = c;
    const p = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_STOK_PARCALAMA WHERE PARCALAMA_ID=@I`)).recordset?.[0];
    if (!p) return { neden: "Fiş kaynak alanda bulunamadı (silinmiş olabilir)." };
    const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_STOK_PARCALAMA_SATIR WHERE PARCALAMA_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    const h = await hazirla(c, { kartIdler: [p.GIRDI_KART_ID, ...satirlar.map((s: any) => s.STOK_KART_ID)], tarih: p.TARIH ?? null, no: metin(p.PARCALAMA_NO), ...PARCA });
    if ("sonuc" in h) return h.sonuc!;
    const sablonId = p.SABLON_ID ? await esleme.parcalamaSablon(p.SABLON_ID) : null;
    const kullaniciId = (await esleme.kullanici(p.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? undefined;
    const r: any = await TicariParcalamaSqlRepository.kaydet(
      {
        tarih: (p.TARIH ?? new Date()) as any,
        girdiKartId: h.kartlar!.get(Number(p.GIRDI_KART_ID))!,
        girdiMiktar: Number(p.GIRDI_MIKTAR) || 0,
        fireMiktar: p.FIRE_MIKTAR ?? null,
        sablonId,
        aciklama: p.ACIKLAMA ?? null,
        eksiStokOnay: true,
        satirlar: satirlar.map((s: any) => ({ stokKartId: h.kartlar!.get(Number(s.STOK_KART_ID))!, miktar: Number(s.MIKTAR) || 0, birimMaliyet: Number(s.BIRIM_MALIYET) || 0 })),
      },
      kullaniciId,
      ctxR(c)
    );
    const id = Number(r?.fis?.parcalamaId) || 0;
    if (!id) throw new Error("Parçalama fişi hedef alana kaydedildi ama kimliği okunamadı.");
    if (!h.yeniNumara) await numarayiGeriYaz(c.hedefPool, PARCA, id, metin(p.PARCALAMA_NO));
    return { hedefId: id };
  },
});

// ------------------------------------------------------------------------------------------------------------------------------
// Fire / zayi
// ------------------------------------------------------------------------------------------------------------------------------
const FIRE = { tablo: "TODVZ_STOK_FIRE", idKolon: "FIRE_ID", noKolon: "FIRE_NO" };

export const fireIsleyici = isleyici({
  tur: TUR_FIRE,
  ad: "Fire fişi",
  ...FIRE,
  imza: {
    from: "dbo.TODVZ_STOK_FIRE B",
    ifade: P.birlestir([P.kod("B.FIRE_NO"), P.tarih("B.TARIH"), P.satirlar("TODVZ_STOK_FIRE_SATIR", "FIRE_ID", `${P.kod("K.KOD")} + N':' + ${P.sayi("S.MIKTAR")}`, "LEFT JOIN dbo.TODVZ_STOK_KART K ON K.STOK_KART_ID=S.STOK_KART_ID")]),
  },
  tablolar: ["TODVZ_STOK_FIRE", "TODVZ_STOK_FIRE_SATIR", "TODVZ_STOK_KART", "TODVZ_STOK_HAREKET"],
  kosul: "EXISTS (SELECT 1 FROM dbo.TODVZ_STOK_FIRE_SATIR S WHERE S.FIRE_ID=B.FIRE_ID)",
  async aktar(c, aday) {
    const { kaynakPool: A, esleme } = c;
    const f = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_STOK_FIRE WHERE FIRE_ID=@I`)).recordset?.[0];
    if (!f) return { neden: "Fiş kaynak alanda bulunamadı (silinmiş olabilir)." };
    const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_STOK_FIRE_SATIR WHERE FIRE_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    const h = await hazirla(c, { kartIdler: satirlar.map((s: any) => s.STOK_KART_ID), tarih: f.TARIH ?? null, no: metin(f.FIRE_NO), ...FIRE });
    if ("sonuc" in h) return h.sonuc!;
    const kullaniciId = (await esleme.kullanici(f.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? undefined;
    const r: any = await TicariFireSqlRepository.kaydet(
      {
        tarih: (f.TARIH ?? new Date()) as any,
        aciklama: f.ACIKLAMA ?? null,
        eksiStokOnay: true,
        satirlar: satirlar.map((s: any) => ({ stokKartId: h.kartlar!.get(Number(s.STOK_KART_ID))!, miktar: Number(s.MIKTAR) || 0, neden: s.NEDEN ?? null })),
      },
      kullaniciId,
      ctxR(c)
    );
    const id = Number(r?.fis?.fireId) || 0;
    if (!id) throw new Error("Fire fişi hedef alana kaydedildi ama kimliği okunamadı.");
    if (!h.yeniNumara) await numarayiGeriYaz(c.hedefPool, FIRE, id, metin(f.FIRE_NO));
    return { hedefId: id };
  },
});

// ------------------------------------------------------------------------------------------------------------------------------
// Sayım: yalnız onaylı (taslak stoğa dokunmaz); R'de taslak yazılıp onaylanır, sistem miktarı R'nin o anki stoğu
// ------------------------------------------------------------------------------------------------------------------------------
const SAYIM = { tablo: "TODVZ_STOK_SAYIM", idKolon: "SAYIM_ID", noKolon: "SAYIM_NO" };

export const sayimIsleyici = isleyici({
  tur: TUR_SAYIM,
  ad: "Sayım fişi",
  ...SAYIM,
  imza: {
    from: "dbo.TODVZ_STOK_SAYIM B",
    ifade: P.birlestir([P.kod("B.SAYIM_NO"), P.tarih("B.TARIH"), P.satirlar("TODVZ_STOK_SAYIM_SATIR", "SAYIM_ID", `${P.kod("K.KOD")} + N':' + ${P.sayi("S.SAYILAN")}`, "LEFT JOIN dbo.TODVZ_STOK_KART K ON K.STOK_KART_ID=S.STOK_KART_ID")]),
  },
  tablolar: ["TODVZ_STOK_SAYIM", "TODVZ_STOK_SAYIM_SATIR", "TODVZ_STOK_KART", "TODVZ_STOK_HAREKET"],
  kosul: "B.DURUM=1",
  async aktar(c, aday) {
    const { kaynakPool: A, esleme } = c;
    const s = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_STOK_SAYIM WHERE SAYIM_ID=@I`)).recordset?.[0];
    if (!s) return { neden: "Sayım kaynak alanda bulunamadı (silinmiş olabilir)." };
    if (Number(s.DURUM) !== 1) return { neden: "Sayım onaylanmamış; onaylanınca aktarılır." };
    const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_STOK_SAYIM_SATIR WHERE SAYIM_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    const h = await hazirla(c, { kartIdler: satirlar.map((x: any) => x.STOK_KART_ID), tarih: s.TARIH ?? null, no: metin(s.SAYIM_NO), ...SAYIM });
    if ("sonuc" in h) return h.sonuc!;
    const kullaniciId = (await esleme.kullanici(s.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? undefined;
    const taslak: any = await TicariSayimSqlRepository.kaydet(
      {
        tarih: (s.TARIH ?? new Date()) as any,
        stokGrupId: s.STOK_GRUP_ID ? await esleme.stokGrup(s.STOK_GRUP_ID) : null,
        aciklama: s.ACIKLAMA ?? null,
        satirlar: satirlar.map((x: any) => ({ stokKartId: h.kartlar!.get(Number(x.STOK_KART_ID))!, sayilan: Number(x.SAYILAN) || 0 })),
      },
      kullaniciId,
      ctxR(c)
    );
    const id = Number(taslak?.sayimId) || 0;
    if (!id) throw new Error("Sayım hedef alana kaydedildi ama kimliği okunamadı.");
    try {
      await TicariSayimSqlRepository.onayla(id, { sayilmayanSifir: false }, (await esleme.kullanici(s.ONAYLAYAN_ID)) ?? kullaniciId, ctxR(c));
    } catch (e: any) {
      // Onaylanamayan taslak R'de kalmasın (sonraki geçişte yeniden denenir)
      await c.hedefPool.request().input("I", sql.Int, id).query(`
        DELETE FROM dbo.TODVZ_STOK_SAYIM_SATIR WHERE SAYIM_ID=@I AND EXISTS (SELECT 1 FROM dbo.TODVZ_STOK_SAYIM WHERE SAYIM_ID=@I AND DURUM=0);
        DELETE FROM dbo.TODVZ_STOK_SAYIM WHERE SAYIM_ID=@I AND DURUM=0;`).catch(() => undefined);
      return { neden: `Sayım hedef alanda onaylanamadı: ${e?.message || e}` };
    }
    if (!h.yeniNumara) await numarayiGeriYaz(c.hedefPool, SAYIM, id, metin(s.SAYIM_NO));
    return { hedefId: id };
  },
});
