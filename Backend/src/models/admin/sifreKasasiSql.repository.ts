import sql from "mssql";
import { getAdminPool } from "../../config/adminDb.config.js";

/**
 * ADM_SIFRE_KASASI (Backend/migrations-admin/004_sifre_kasasi.sql) ve admin "Şifreler" listesi
 * (docs/KAYNAK_ALTIN_SIFRELER_YOL_HARITASI.md K8–K10). Şifre bu katmana yalnız şifreli (SIFRE_ENC) gelir/gider.
 */

export type SifreTur = "FIRMA" | "MOBIL" | "DESTEK" | "SERVIS";
export type SifreKaynak = "GIRIS" | "DEGISTIRME" | "SIFIRLAMA" | "OLUSTURMA" | "FIRMA_DB";

export interface SifreKasaKaydi {
  sifreEnc: string;
  kaynak: SifreKaynak;
  guncelleme: Date;
}

export interface SifreListeSatiri {
  tur: SifreTur;
  kayitId: number;
  firmaId: number | null;
  firmaKodu: string | null;
  firmaUnvan: string | null;
  /** Mobil kullanıcının erişimi olan firma sayısı (firma kullanıcısında 1, destekte 0) */
  firmaSayisi: number;
  musteriNo: string | null;
  kullaniciAdi: string;
  adSoyad: string | null;
  durum: string;
  /** Firma yöneticisi / destek admini */
  yonetici: boolean;
  /** Geçici şifre: ilk girişte değiştirilecek */
  sifreDegismeli: boolean;
  sonGiris: Date | null;
  kasada: boolean;
  kaynak: SifreKaynak | null;
  guncelleme: Date | null;
}

export interface SifreHedefi {
  tur: SifreTur;
  kayitId: number;
  firmaId: number | null;
  kullaniciAdi: string;
  /** Hesabın güncel bcrypt özeti (FIRMA'da ESKI olabilir): kasadaki şifrenin hâlâ geçerli olup olmadığını denetlemek için */
  sifreHash: string | null;
}

/** Tablolar sürümle gelen göçle kurulur; kurulmadan önce yakalama sessizce atlanır, liste "kasa yok" der. */
let kasaVar: boolean | null = null;
let kasaBakildi = 0;

const likeKalibi = (arama: string): string => `%${arama.replace(/[[%_]/g, (c) => `[${c}]`)}%`;

export class SifreKasasiSqlRepository {
  public static async kasaVarMi(): Promise<boolean> {
    if (kasaVar === true) return true;
    if (kasaVar === false && Date.now() - kasaBakildi < 60_000) return false;
    const pool = await getAdminPool();
    const r = await pool.request().query(`SELECT CASE WHEN OBJECT_ID('dbo.ADM_SIFRE_KASASI') IS NULL THEN 0 ELSE 1 END AS VAR`);
    kasaVar = Number(r.recordset[0]?.VAR) === 1;
    kasaBakildi = Date.now();
    return kasaVar;
  }

  public static async oku(tur: SifreTur, kayitId: number): Promise<SifreKasaKaydi | null> {
    const pool = await getAdminPool();
    const r = await pool
      .request()
      .input("tur", sql.VarChar(10), tur)
      .input("id", sql.Int, kayitId)
      .query(`SELECT SIFRE_ENC, KAYNAK, GUNCELLEME FROM dbo.ADM_SIFRE_KASASI WHERE TUR = @tur AND KAYIT_ID = @id`);
    const s = r.recordset[0];
    return s ? { sifreEnc: s.SIFRE_ENC, kaynak: s.KAYNAK, guncelleme: s.GUNCELLEME } : null;
  }

  public static async yaz(tur: SifreTur, kayitId: number, sifreEnc: string, kaynak: SifreKaynak): Promise<void> {
    const pool = await getAdminPool();
    await pool
      .request()
      .input("tur", sql.VarChar(10), tur)
      .input("id", sql.Int, kayitId)
      .input("enc", sql.VarChar(1000), sifreEnc)
      .input("kaynak", sql.VarChar(20), kaynak).query(`
        MERGE dbo.ADM_SIFRE_KASASI WITH (HOLDLOCK) AS H
        USING (SELECT @tur AS TUR, @id AS KAYIT_ID) AS K ON H.TUR = K.TUR AND H.KAYIT_ID = K.KAYIT_ID
        WHEN MATCHED THEN UPDATE SET SIFRE_ENC = @enc, KAYNAK = @kaynak, GUNCELLEME = GETDATE()
        WHEN NOT MATCHED THEN INSERT (TUR, KAYIT_ID, SIFRE_ENC, KAYNAK) VALUES (@tur, @id, @enc, @kaynak);
      `);
  }

  /** Gösterim için hedef hesabın kimliği; yoksa (silinmiş, admine bağlı destek personeli) null. */
  public static async hedef(tur: SifreTur, kayitId: number): Promise<SifreHedefi | null> {
    const pool = await getAdminPool();
    const req = pool.request().input("id", sql.Int, kayitId);
    let s: any;
    if (tur === "FIRMA") {
      s = (await req.query(`SELECT FIRMA_ID, KULLANICI_ADI, SIFRE_HASH FROM dbo.ADM_KULLANICI WHERE KULLANICI_ID = @id`)).recordset[0];
    } else if (tur === "MOBIL") {
      s = (await req.query(`SELECT NULL AS FIRMA_ID, KULLANICI_ADI, SIFRE_OZET AS SIFRE_HASH FROM dbo.ADM_MOBIL_KULLANICI WHERE MOBIL_KULLANICI_ID = @id`)).recordset[0];
    } else if (tur === "SERVIS") {
      // Müşteri numarası başına tek servis şifresi (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V12, V17)
      s = (
        await req.query(`
          SELECT (SELECT TOP 1 F.FIRMA_ID FROM dbo.ADM_FIRMA F WHERE F.MUSTERI_NO = S.MUSTERI_NO AND F.DURUM <> 'SILINDI' ORDER BY F.FIRMA_ID DESC) AS FIRMA_ID,
                 'Servis şifresi' AS KULLANICI_ADI, S.SIFRE_HASH
          FROM dbo.ADM_SERVIS_SIFRE S WHERE S.SERVIS_SIFRE_ID = @id`)
      ).recordset[0];
    } else {
      s = (
        await req.query(`SELECT NULL AS FIRMA_ID, KULLANICI_ADI, SIFRE_HASH FROM dbo.ADM_DESTEK_PERSONEL WHERE PERSONEL_ID = @id AND ADMIN_ID IS NULL`)
      ).recordset[0];
    }
    if (!s) return null;
    return { tur, kayitId, firmaId: s.FIRMA_ID ?? null, kullaniciAdi: String(s.KULLANICI_ADI), sifreHash: s.SIFRE_HASH ?? null };
  }

  /**
   * Firma kullanıcıları + mobil cari kullanıcıları + destek personeli (admine bağlı olanlar hariç), kasada olup olmadıkları ile.
   * Şifrenin kendisi dönmez. Mobil / destek tabloları kurulmamışsa o kısım atlanır.
   */
  public static async liste(f: { tur?: SifreTur | null; firmaId?: number | null; arama?: string | null }): Promise<{ satirlar: SifreListeSatiri[]; kasaVar: boolean }> {
    const pool = await getAdminPool();
    const v = (
      await pool.request().query(`
        SELECT CASE WHEN OBJECT_ID('dbo.ADM_MOBIL_KULLANICI') IS NULL OR OBJECT_ID('dbo.ADM_MOBIL_ERISIM') IS NULL THEN 0 ELSE 1 END AS MOBIL,
               CASE WHEN OBJECT_ID('dbo.ADM_DESTEK_PERSONEL') IS NULL THEN 0 ELSE 1 END AS DESTEK,
               CASE WHEN OBJECT_ID('dbo.ADM_SIFRE_KASASI') IS NULL THEN 0 ELSE 1 END AS KASA,
               CASE WHEN OBJECT_ID('dbo.ADM_SERVIS_SIFRE') IS NULL THEN 0 ELSE 1 END AS SERVIS`)
    ).recordset[0];
    const kasa = Number(v?.KASA) === 1;
    if (kasa) {
      kasaVar = true;
      kasaBakildi = Date.now();
    }

    // UNION'da farklı harmanlamalı kolonlar çakışmasın diye metinler DATABASE_DEFAULT'a çekilir
    const m = (kolon: string, uz = 200) => `CAST(${kolon} AS NVARCHAR(${uz})) COLLATE DATABASE_DEFAULT`;
    const parcalar: string[] = [];
    if (!f.tur || f.tur === "FIRMA") {
      parcalar.push(`
        SELECT CAST('FIRMA' AS VARCHAR(10)) AS TUR, K.KULLANICI_ID AS KAYIT_ID, K.FIRMA_ID, ${m("F.FIRMA_KODU", 20)} AS FIRMA_KODU,
               ${m("F.UNVAN")} AS FIRMA_UNVAN, 1 AS FIRMA_SAYISI, ${m("F.MUSTERI_NO", 20)} AS MUSTERI_NO, ${m("K.KULLANICI_ADI", 50)} AS KULLANICI_ADI,
               ${m("K.AD_SOYAD", 100)} AS AD_SOYAD, CAST(K.DURUM AS VARCHAR(12)) AS DURUM, CAST(K.FIRMA_YONETICISI AS INT) AS YONETICI,
               CAST(K.SIFRE_DEGISMELI AS INT) AS SIFRE_DEGISMELI, K.SON_GIRIS
        FROM dbo.ADM_KULLANICI K
        JOIN dbo.ADM_FIRMA F ON F.FIRMA_ID = K.FIRMA_ID
        WHERE F.DURUM <> 'SILINDI' AND (@firmaId IS NULL OR K.FIRMA_ID = @firmaId)`);
    }
    if (Number(v?.MOBIL) === 1 && (!f.tur || f.tur === "MOBIL")) {
      parcalar.push(`
        SELECT CAST('MOBIL' AS VARCHAR(10)), M.MOBIL_KULLANICI_ID, E1.FIRMA_ID, ${m("F1.FIRMA_KODU", 20)}, ${m("F1.UNVAN")},
               (SELECT COUNT(DISTINCT E.FIRMA_ID) FROM dbo.ADM_MOBIL_ERISIM E WHERE E.MOBIL_KULLANICI_ID = M.MOBIL_KULLANICI_ID),
               ${m("M.MUSTERI_NO", 20)}, ${m("M.KULLANICI_ADI", 50)}, ${m("M.AD_SOYAD", 100)}, CAST(M.DURUM AS VARCHAR(12)), 0,
               CAST(M.SIFRE_DEGISMELI AS INT), M.SON_GIRIS
        FROM dbo.ADM_MOBIL_KULLANICI M
        OUTER APPLY (SELECT TOP 1 E.FIRMA_ID FROM dbo.ADM_MOBIL_ERISIM E WHERE E.MOBIL_KULLANICI_ID = M.MOBIL_KULLANICI_ID
                     ORDER BY CASE WHEN E.FIRMA_ID = @firmaId THEN 0 ELSE 1 END, E.ERISIM_ID) E1
        LEFT JOIN dbo.ADM_FIRMA F1 ON F1.FIRMA_ID = E1.FIRMA_ID
        WHERE @firmaId IS NULL OR EXISTS (SELECT 1 FROM dbo.ADM_MOBIL_ERISIM E WHERE E.MOBIL_KULLANICI_ID = M.MOBIL_KULLANICI_ID AND E.FIRMA_ID = @firmaId)`);
    }
    if (Number(v?.DESTEK) === 1 && (!f.tur || f.tur === "DESTEK") && !f.firmaId) {
      parcalar.push(`
        SELECT CAST('DESTEK' AS VARCHAR(10)), P.PERSONEL_ID, NULL, NULL, NULL, 0, NULL, ${m("P.KULLANICI_ADI", 50)}, ${m("P.AD_SOYAD", 100)},
               CAST(P.DURUM AS VARCHAR(12)), CASE WHEN P.ROL = 'ADMIN' THEN 1 ELSE 0 END, CAST(P.SIFRE_DEGISMELI AS INT), P.SON_GIRIS
        FROM dbo.ADM_DESTEK_PERSONEL P
        WHERE P.ADMIN_ID IS NULL`);
    }
    if (Number(v?.SERVIS) === 1 && (!f.tur || f.tur === "SERVIS")) {
      // Firma süzgecinde: o firmanın müşteri numarasının şifresi (R, A ve yıllar ortak)
      parcalar.push(`
        SELECT CAST('SERVIS' AS VARCHAR(10)), S.SERVIS_SIFRE_ID, F1.FIRMA_ID, ${m("F1.FIRMA_KODU", 20)}, ${m("F1.UNVAN")},
               (SELECT COUNT(*) FROM dbo.ADM_FIRMA F WHERE F.MUSTERI_NO = S.MUSTERI_NO AND F.DURUM <> 'SILINDI'),
               ${m("S.MUSTERI_NO", 20)}, CAST(N'Servis şifresi' AS NVARCHAR(50)) COLLATE DATABASE_DEFAULT, NULL, CAST('AKTIF' AS VARCHAR(12)), 0,
               CAST(S.SIFRE_DEGISMELI AS INT), S.SON_GIRIS
        FROM dbo.ADM_SERVIS_SIFRE S
        OUTER APPLY (SELECT TOP 1 F.FIRMA_ID, F.FIRMA_KODU, F.UNVAN FROM dbo.ADM_FIRMA F
                     WHERE F.MUSTERI_NO = S.MUSTERI_NO AND F.DURUM <> 'SILINDI'
                     ORDER BY CASE WHEN F.FIRMA_ID = @firmaId THEN 0 ELSE 1 END, F.FIRMA_ID DESC) F1
        WHERE @firmaId IS NULL OR S.MUSTERI_NO = (SELECT F.MUSTERI_NO FROM dbo.ADM_FIRMA F WHERE F.FIRMA_ID = @firmaId)`);
    }
    if (!parcalar.length) return { satirlar: [], kasaVar: kasa };

    const arama = (f.arama || "").trim();
    const r = await pool
      .request()
      .input("firmaId", sql.Int, f.firmaId ?? null)
      .input("arama", sql.NVarChar(210), arama ? likeKalibi(arama) : null).query(`
        SELECT TOP 5000 X.*, ${kasa ? "S.KAYNAK, S.GUNCELLEME, CASE WHEN S.KAYIT_ID IS NULL THEN 0 ELSE 1 END" : "NULL AS KAYNAK, NULL AS GUNCELLEME, 0"} AS KASADA
        FROM (${parcalar.join("\n        UNION ALL")}) X
        ${kasa ? "LEFT JOIN dbo.ADM_SIFRE_KASASI S ON S.TUR = X.TUR AND S.KAYIT_ID = X.KAYIT_ID" : ""}
        WHERE @arama IS NULL OR X.KULLANICI_ADI LIKE @arama OR X.AD_SOYAD LIKE @arama OR X.FIRMA_UNVAN LIKE @arama
              OR X.FIRMA_KODU LIKE @arama OR X.MUSTERI_NO LIKE @arama
        ORDER BY CASE X.TUR WHEN 'FIRMA' THEN 0 WHEN 'SERVIS' THEN 1 WHEN 'MOBIL' THEN 2 ELSE 3 END, X.FIRMA_UNVAN, X.KULLANICI_ADI
      `);
    const satirlar: SifreListeSatiri[] = (r.recordset as any[]).map((s) => ({
      tur: s.TUR,
      kayitId: s.KAYIT_ID,
      firmaId: s.FIRMA_ID ?? null,
      firmaKodu: s.FIRMA_KODU ?? null,
      firmaUnvan: s.FIRMA_UNVAN ?? null,
      firmaSayisi: Number(s.FIRMA_SAYISI) || 0,
      musteriNo: s.MUSTERI_NO ?? null,
      kullaniciAdi: s.KULLANICI_ADI,
      adSoyad: s.AD_SOYAD ?? null,
      durum: s.DURUM,
      yonetici: Number(s.YONETICI) === 1,
      sifreDegismeli: Number(s.SIFRE_DEGISMELI) === 1,
      sonGiris: s.SON_GIRIS ?? null,
      kasada: Number(s.KASADA) === 1,
      kaynak: s.KAYNAK ?? null,
      guncelleme: s.GUNCELLEME ?? null,
    }));
    return { satirlar, kasaVar: kasa };
  }
}
