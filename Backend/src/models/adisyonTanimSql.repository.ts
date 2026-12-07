import sql from "mssql";
import { ApiError } from "../utils/ApiError.js";
import { DbBaglam, TicariStokSqlRepository } from "./ticariStokSql.repository.js";
import { adisyonSemaHazirla } from "../services/adisyon/adisyonSema.js";
import { firmaDbAnahtari } from "../services/admin/firmaBaglanti.service.js";
import { FirmaSqlRepository } from "./admin/firmaSql.repository.js";
import { LisansSqlRepository } from "./admin/lisansSql.repository.js";
import { logger } from "../utils/logger.js";
import { mutfakUyarisiTemizle } from "../services/adisyon/mutfakYonlendirme.js";

/**
 * Adisyon tanımları (docs/TICARI_ADISYON_YOL_HARITASI.md, D1–D2): ayarlar; bölge / masa, hazırlık yeri, seçenek / porsiyon, garson
 * tanımları D2'de bu depoya eklenir. Ürünler Ticari stok kartlarıdır (TA20): havuz önce Ticari şemasını kurar.
 */
const temiz = (v: unknown): string => String(v ?? "").trim();

export interface AdisyonAyarlari {
  /** Masada KDV varsayılanı (TA32); kartta "Adisyon KDV oranı" yoksa bu, o da boşsa kartın KDV'si */
  kdvVarsayilan: number | null;
  /** Servis ücreti (TA29, yalnız İş K. 51): varsayılan kapalı */
  servisAcik: boolean;
  servisOrani: number;
  /** Tek başına kullanımda stok takibi kapatılabilir (TA20) */
  stokTakibi: boolean;
  /** Adisyon no ön eki (TA38): en çok 3 harf / rakam */
  birimKodu: string;
  /** Tahsilat veznesi (D7): adisyon kapanınca satış fişi bu vezneye yazılır; boşsa 1 (ana vezne) */
  vezneId: number | null;
  /** Varsayılan POS hesabı (karar K4, 26.11.2026): POS hesabı seçilmeden alınan kart ödemesi (garson telefonu, ara ödeme) bu hesaba yazılır */
  posCihaziId: number | null;
  /** Masadan misafir siparişi (§11 M5): QR / masa PIN'iyle misafir menüyü görür, sipariş verir; varsayılan kapalı */
  misafirSiparis: boolean;
  /**
   * Yazıcılar (§15 RD12–RD14; Ayarlar › Yazıcı Tanımları'ndaki yazıcının Windows adı): grubunda yazıcı seçilmemiş ürünün sipariş fişi
   * siparisYazici'ya, Adisyon Al fişi adisyonYazici'ya basılır. Boş = yok (adisyon fişinde kasanın fiş yazıcısı).
   */
  siparisYazici: string | null;
  adisyonYazici: string | null;
  /**
   * Varsayılan mutfak ekranı (§17 İ7, S6): ürün grubu hiçbir hazırlık yerine bağlı değilse (ve grupta "hiçbir ekrana gitmez" seçilmemişse)
   * sipariş bu yerin mutfak ekranına düşer. Fişin yazıcısı değişmez (eski kural: grup yazıcısı → varsayılan sipariş yazıcısı). Boş = yok.
   */
  varsayilanMutfakYeri: number | null;
  /**
   * Ürün görselleri (§17 İ1, S25): masa ekranının ürün düğmelerinde, garson telefonunda ve misafir siparişinde stok kartı görseli
   * gösterilir. Varsayılan açık; kapalıyken menü görsel sürümü vermez (ekranlar bugünkü gibi yazılı).
   */
  urunGorseli: boolean;
}

/** Ürün grubunun sipariş yazıcısı ayar satırı (§15 RD13; şema eklenmedi): "GRUP_YAZICI:<grup>" = yazıcı adı, "-" = yazdırma yok, satır yoksa varsayılan */
export const GRUP_YAZICI_ONEKI = "GRUP_YAZICI:";
export const YAZDIRMA_YOK = "-";
/** Ürün grubu bilerek hiçbir mutfak ekranına gitmez (§17 İ7; içecek gibi): "GRUP_YER_YOK:<grup>" = EVET. Varsayılan mutfak ekranı bu grubu almaz. */
export const GRUP_YER_YOK_ONEKI = "GRUP_YER_YOK:";
/** Kasada paket / gel-al açabilen kullanıcı (§16 PK6): "PAKET_KULLANICI:<kullanıcı>" = EVET; liste kurulunca "PAKET_KULLANICI_KURULDU" (PK7) */
export const PAKET_KULLANICI_ONEKI = "PAKET_KULLANICI:";
const PAKET_KURULDU = "PAKET_KULLANICI_KURULDU";

const VARSAYILAN: AdisyonAyarlari = { kdvVarsayilan: 10, servisAcik: false, servisOrani: 10, stokTakibi: true, birimKodu: "AD", vezneId: null, posCihaziId: null, misafirSiparis: false, siparisYazici: null, adisyonYazici: null, varsayilanMutfakYeri: null, urunGorseli: true };
const GECERLI_KDV = [0, 1, 10, 20];

export class AdisyonTanimSqlRepository {
  /** Firma veritabanı: Ticari (stok kartı, satış fişi) + Adisyon şeması */
  static async havuz(ctx?: DbBaglam): Promise<sql.ConnectionPool> {
    const pool = await TicariStokSqlRepository.havuz(ctx);
    await adisyonSemaHazirla(pool);
    return pool;
  }

  static async ayarlar(ctx?: DbBaglam, havuz?: sql.ConnectionPool | sql.Transaction): Promise<AdisyonAyarlari> {
    const pool = havuz ?? (await this.havuz(ctx));
    const r = await new sql.Request(pool as any).query(`SELECT ANAHTAR, DEGER FROM dbo.TODVZ_ADISYON_AYAR`);
    const m = new Map<string, string>(r.recordset.map((x: any) => [temiz(x.ANAHTAR), temiz(x.DEGER)]));
    const sayi = (k: string, v: number | null) => { const t = m.get(k); if (t === undefined) return v; if (t === "") return null; const n = Number(t); return Number.isFinite(n) ? n : v; };
    const evet = (k: string, v: boolean) => { const t = m.get(k); return t === undefined ? v : t.toUpperCase() === "EVET"; };
    return {
      kdvVarsayilan: sayi("KDV_VARSAYILAN", VARSAYILAN.kdvVarsayilan),
      servisAcik: evet("SERVIS_ACIK", VARSAYILAN.servisAcik),
      servisOrani: sayi("SERVIS_ORANI", VARSAYILAN.servisOrani) ?? VARSAYILAN.servisOrani,
      stokTakibi: evet("STOK_TAKIBI", VARSAYILAN.stokTakibi),
      birimKodu: m.get("BIRIM_KODU") || VARSAYILAN.birimKodu,
      vezneId: sayi("VEZNE_ID", VARSAYILAN.vezneId),
      posCihaziId: sayi("POS_CIHAZI_ID", VARSAYILAN.posCihaziId),
      misafirSiparis: evet("MISAFIR_SIPARIS", VARSAYILAN.misafirSiparis),
      siparisYazici: m.get("SIPARIS_YAZICI") || null,
      adisyonYazici: m.get("ADISYON_YAZICI") || null,
      varsayilanMutfakYeri: sayi("VARSAYILAN_MUTFAK_YERI", VARSAYILAN.varsayilanMutfakYeri),
      urunGorseli: evet("URUN_GORSELI", VARSAYILAN.urunGorseli),
    };
  }

  static async ayarKaydet(g: Partial<AdisyonAyarlari>, ctx?: DbBaglam): Promise<AdisyonAyarlari> {
    const yaz: [string, string][] = [];
    if (g.kdvVarsayilan !== undefined) {
      if (g.kdvVarsayilan !== null && !GECERLI_KDV.includes(Number(g.kdvVarsayilan))) throw ApiError.badRequest(`KDV varsayılanı ${GECERLI_KDV.map((x) => `%${x}`).join(", ")} ya da boş olmalı.`);
      yaz.push(["KDV_VARSAYILAN", g.kdvVarsayilan === null ? "" : String(Number(g.kdvVarsayilan))]);
    }
    if (g.servisAcik !== undefined) yaz.push(["SERVIS_ACIK", g.servisAcik ? "EVET" : "HAYIR"]);
    if (g.servisOrani !== undefined) {
      const o = Number(g.servisOrani);
      if (!Number.isFinite(o) || o < 0 || o > 30 || Math.round(o * 100) !== o * 100) throw ApiError.badRequest("Servis ücreti oranı 0 ile 30 arasında, en çok 2 ondalık olmalı.");
      yaz.push(["SERVIS_ORANI", String(o)]);
    }
    if (g.stokTakibi !== undefined) yaz.push(["STOK_TAKIBI", g.stokTakibi ? "EVET" : "HAYIR"]);
    if (g.misafirSiparis !== undefined) yaz.push(["MISAFIR_SIPARIS", g.misafirSiparis ? "EVET" : "HAYIR"]);
    if (g.urunGorseli !== undefined) yaz.push(["URUN_GORSELI", g.urunGorseli ? "EVET" : "HAYIR"]);
    // Yazıcı adı (Windows yazıcı adı; boş = yok). Denetim: en çok 200 karakter, denetim karakteri yok
    for (const [alan, anahtar] of [["siparisYazici", "SIPARIS_YAZICI"], ["adisyonYazici", "ADISYON_YAZICI"]] as const) {
      if (g[alan] === undefined) continue;
      const y = temiz(g[alan]);
      if (y.length > 200 || /[\u0000-\u001f]/.test(y)) throw ApiError.badRequest("Yazıcı adı geçersiz.");
      yaz.push([anahtar, y]);
    }
    if (g.birimKodu !== undefined) {
      const b = temiz(g.birimKodu).toUpperCase();
      if (!/^[A-Z0-9]{1,3}$/.test(b)) throw ApiError.badRequest("Birim kodu 1–3 büyük harf ya da rakam olmalı (adisyon numarasının ön eki).");
      yaz.push(["BIRIM_KODU", b]);
    }
    if (g.vezneId !== undefined) {
      const v = g.vezneId === null || String(g.vezneId) === "" ? null : Number(g.vezneId);
      if (v !== null && (!Number.isInteger(v) || v <= 0)) throw ApiError.badRequest("Tahsilat veznesi geçersiz.");
      yaz.push(["VEZNE_ID", v === null ? "" : String(v)]);
    }
    const pool = await this.havuz(ctx);
    if (g.posCihaziId !== undefined) {
      const v = g.posCihaziId === null || String(g.posCihaziId) === "" ? null : Number(g.posCihaziId);
      if (v !== null) {
        if (!Number.isInteger(v) || v <= 0) throw ApiError.badRequest("Varsayılan POS hesabı geçersiz.");
        const r = await pool.request().input("P", sql.Int, v).query(`IF OBJECT_ID('dbo.TODVZ_POS_CIHAZI', 'U') IS NULL SELECT 0 AS V ELSE SELECT COUNT(*) AS V FROM dbo.TODVZ_POS_CIHAZI WHERE POS_CIHAZI_ID = @P`);
        if (!Number(r.recordset[0]?.V)) throw ApiError.badRequest("Seçilen POS hesabı bulunamadı.");
      }
      yaz.push(["POS_CIHAZI_ID", v === null ? "" : String(v)]);
    }
    if (g.varsayilanMutfakYeri !== undefined) {
      const v = g.varsayilanMutfakYeri === null || String(g.varsayilanMutfakYeri) === "" ? null : Number(g.varsayilanMutfakYeri);
      if (v !== null) {
        if (!Number.isInteger(v) || v <= 0) throw ApiError.badRequest("Varsayılan mutfak ekranı geçersiz.");
        const r = await pool.request().input("Y", sql.Int, v).query(`SELECT AKTIF, EKRAN FROM dbo.TODVZ_ADISYON_HAZIRLIK WHERE YER_ID = @Y;
          SELECT DEGER FROM dbo.TODVZ_ADISYON_AYAR WHERE ANAHTAR = 'VARSAYILAN_MUTFAK_YERI';`);
        const rs = r.recordsets as any[];
        const y = rs[0][0];
        // Değişmediyse denetlenmez: yer sonradan pasif olduysa öbür ayarların kaydı engellenmesin (sipariş zaten geçersiz yeri yok sayar)
        const ayni = temiz(rs[1][0]?.DEGER) === String(v);
        if (!y && !ayni) throw ApiError.badRequest("Seçilen hazırlık yeri bulunamadı.");
        if (y && (!y.AKTIF || !y.EKRAN) && !ayni) throw ApiError.badRequest("Varsayılan mutfak ekranı, mutfak ekranı açık ve etkin bir hazırlık yeri olmalı.");
      }
      yaz.push(["VARSAYILAN_MUTFAK_YERI", v === null ? "" : String(v)]);
    }
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      for (const [k, v] of yaz) {
        await new sql.Request(tx).input("K", sql.VarChar(50), k).input("D", sql.NVarChar(400), v).query(`
          IF EXISTS (SELECT 1 FROM dbo.TODVZ_ADISYON_AYAR WITH (UPDLOCK, HOLDLOCK) WHERE ANAHTAR = @K) UPDATE dbo.TODVZ_ADISYON_AYAR SET DEGER = @D WHERE ANAHTAR = @K
          ELSE INSERT INTO dbo.TODVZ_ADISYON_AYAR (ANAHTAR, DEGER) VALUES (@K, @D);`);
      }
      await tx.commit();
    } catch (e) {
      await tx.rollback().catch(() => undefined);
      throw e;
    }
    if (g.varsayilanMutfakYeri !== undefined) mutfakUyarisiTemizle();
    return this.ayarlar(ctx);
  }

  // ───────────── Kasada paket açabilecek kullanıcılar (§16 PK6–PK7) ─────────────
  /**
   * Liste ilk kez gerektiğinde kurulur (PK7 "kasada açık başlar"): o anda Kullanıcı Tanımları'nda adı olan bütün kullanıcılar işaretli.
   * Kurulum işareti satırı (PAKET_KULLANICI_KURULDU) bir kez yazılır; eşzamanlı iki ilk istek aynı satırı kilitler (UPDLOCK + HOLDLOCK),
   * ikincisi kurulu bulur. Yönetici sonra listeyi boşaltsa da yeniden kurulmaz.
   */
  static async paketKullanicilariKur(pool: sql.ConnectionPool): Promise<void> {
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input("KUR", sql.VarChar(50), PAKET_KURULDU).input("ON", sql.VarChar(50), PAKET_KULLANICI_ONEKI).query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.TODVZ_ADISYON_AYAR WITH (UPDLOCK, HOLDLOCK) WHERE ANAHTAR = @KUR)
        BEGIN
          INSERT INTO dbo.TODVZ_ADISYON_AYAR (ANAHTAR, DEGER)
            SELECT @ON + CAST(U.KULLANICI_ID AS VARCHAR(12)), N'EVET' FROM dbo.TODVZ_KULLANICI U
            WHERE LTRIM(RTRIM(ISNULL(U.AD, ''))) <> ''
              AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_ADISYON_AYAR X WHERE X.ANAHTAR = @ON + CAST(U.KULLANICI_ID AS VARCHAR(12)));
          INSERT INTO dbo.TODVZ_ADISYON_AYAR (ANAHTAR, DEGER) VALUES (@KUR, CONVERT(VARCHAR(19), GETDATE(), 120));
        END`);
      await tx.commit();
    } catch (e) {
      await tx.rollback().catch(() => undefined);
      // Eşzamanlı kurulumda birincil anahtar çakışması: öbür istek kurdu, sonuç aynı
      if (Number((e as any)?.number) === 2627 || Number((e as any)?.number) === 2601) return;
      throw e;
    }
  }

  /** Kasa kullanıcısı (Sistem Yöneticisi değil) paket / gel-al açabilir mi: Ayarlar listesinde işaretli mi (liste yoksa önce kurulur) */
  static async kasaPaketAcabilir(ctx: DbBaglam | undefined, kullaniciId: number | null | undefined): Promise<boolean> {
    const id = Number(kullaniciId);
    if (!Number.isInteger(id) || id <= 0) return false;
    const pool = await this.havuz(ctx);
    const oku = async () => (await pool.request().input("KUR", sql.VarChar(50), PAKET_KURULDU).input("K", sql.VarChar(50), `${PAKET_KULLANICI_ONEKI}${id}`).query(`
      SELECT (SELECT COUNT(*) FROM dbo.TODVZ_ADISYON_AYAR WHERE ANAHTAR = @KUR) AS KUR,
        (SELECT COUNT(*) FROM dbo.TODVZ_ADISYON_AYAR WHERE ANAHTAR = @K AND DEGER = N'EVET') AS VAR`)).recordset[0];
    let r = await oku();
    if (!Number(r?.KUR)) { await this.paketKullanicilariKur(pool); r = await oku(); }
    return Number(r?.VAR) > 0;
  }

  /** Ayarlar ekranı: Kullanıcı Tanımları'ndaki kullanıcılar + kasada paket açabiliyor mu (yalnız yönetici) */
  static async paketKullanicilari(ctx?: DbBaglam): Promise<{ kullaniciId: number; ad: string; secili: boolean }[]> {
    const pool = await this.havuz(ctx);
    await this.paketKullanicilariKur(pool);
    const r = await pool.request().input("ON", sql.VarChar(50), PAKET_KULLANICI_ONEKI).query(`
      SELECT U.KULLANICI_ID, RTRIM(U.AD) AS AD, CASE WHEN A.ANAHTAR IS NULL THEN 0 ELSE 1 END AS SECILI
      FROM dbo.TODVZ_KULLANICI U
      LEFT JOIN dbo.TODVZ_ADISYON_AYAR A ON A.ANAHTAR = @ON + CAST(U.KULLANICI_ID AS VARCHAR(12)) AND A.DEGER = N'EVET'
      WHERE LTRIM(RTRIM(ISNULL(U.AD, ''))) <> '' ORDER BY U.AD, U.KULLANICI_ID`);
    return r.recordset.map((x: any) => ({ kullaniciId: Number(x.KULLANICI_ID), ad: temiz(x.AD), secili: !!Number(x.SECILI) }));
  }

  /** Listeyi kaydet (yalnız yönetici): verilen kullanıcılar işaretli, öbürleri değil; bilinmeyen kullanıcı reddedilir */
  static async paketKullanicilariKaydet(kullaniciIdler: unknown, ctx?: DbBaglam) {
    if (!Array.isArray(kullaniciIdler)) throw ApiError.badRequest("Kullanıcı listesi geçersiz.");
    const idler = [...new Set(kullaniciIdler.map((x) => Number(x)))];
    if (idler.some((x) => !Number.isInteger(x) || x <= 0)) throw ApiError.badRequest("Kullanıcı listesi geçersiz.");
    if (idler.length > 1000) throw ApiError.badRequest("Kullanıcı listesi çok uzun.");
    const pool = await this.havuz(ctx);
    await this.paketKullanicilariKur(pool);
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      if (idler.length) {
        const r = await new sql.Request(tx).query(`SELECT KULLANICI_ID FROM dbo.TODVZ_KULLANICI WHERE KULLANICI_ID IN (${idler.join(",")}) AND LTRIM(RTRIM(ISNULL(AD, ''))) <> ''`);
        const var_ = new Set(r.recordset.map((x: any) => Number(x.KULLANICI_ID)));
        const yok = idler.filter((x) => !var_.has(x));
        if (yok.length) throw ApiError.badRequest(`Kullanıcı bulunamadı (Kullanıcı Tanımları): ${yok.join(", ")}.`);
      }
      // LIKE kalıbında "_" tek karakter eşler: önek karşılaştırması LEFT ile (yanlışlıkla başka anahtar silinmesin)
      await new sql.Request(tx).input("ON", sql.VarChar(50), PAKET_KULLANICI_ONEKI).query(`DELETE FROM dbo.TODVZ_ADISYON_AYAR WITH (HOLDLOCK) WHERE LEFT(ANAHTAR, LEN(@ON)) = @ON`);
      for (const id of idler) {
        await new sql.Request(tx).input("K", sql.VarChar(50), `${PAKET_KULLANICI_ONEKI}${id}`).query(`INSERT INTO dbo.TODVZ_ADISYON_AYAR (ANAHTAR, DEGER) VALUES (@K, N'EVET')`);
      }
      await tx.commit();
    } catch (e) {
      await tx.rollback().catch(() => undefined);
      throw e;
    }
    return this.paketKullanicilari(ctx);
  }

  /**
   * Lisanstaki garson sınırı (TA24): firma merkezde kayıtlı değilse ya da sınır boşsa null (sınırsız). Merkeze ulaşılamazsa
   * kayıt engellenmez (uyarı loglanır): yerel kurulumda merkez bağlantısı olmayabilir.
   */
  static async garsonLimiti(ctx?: DbBaglam): Promise<number | null> {
    try {
      if (!ctx?.dbServer || !ctx?.dbName) return null;
      const firma = await FirmaSqlRepository.anahtarIleBul(firmaDbAnahtari(ctx.dbServer, ctx.dbName).anahtar);
      if (!firma) return null;
      return await LisansSqlRepository.aktifGarsonLimiti(firma.firmaId);
    } catch (e: any) {
      logger.warn(`[Adisyon] Garson sınırı okunamadı: ${e?.message || e}`);
      return null;
    }
  }
}
