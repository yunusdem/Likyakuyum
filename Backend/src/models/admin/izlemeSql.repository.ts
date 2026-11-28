import sql from "mssql";
import crypto from "crypto";
import { getAdminPool } from "../../config/adminDb.config.js";

export interface OturumDurumu {
  gecerli: boolean;
  /** Geçersizse kullanıcıya gösterilecek neden */
  neden: "OTURUM_KAPALI" | "BASKA_GIRIS" | "SIFRE_DEGISTI" | "KULLANICI_PASIF" | "FIRMA_DONDURULDU" | "FIRMA_PASIF" | "LISANS_BITTI" | null;
  sifreDegismeli: boolean;
}

export interface SayfaIstegi {
  sayfa: number;
  boyut: number;
}

/**
 * ADM_OTURUM.KAPANMA_NEDENI (tek oturum, 28.11.2026) çalışma anında eklenir (adminDb ensureAdminSchema). Eklenemediyse (yetki vb.)
 * her isteğin oturum doğrulaması bozulmasın: kolon bir kez denetlenir, yoksa sorgular nedensiz çalışır.
 */
let nedenKolonu: Promise<boolean> | null = null;
const nedenKolonuVar = (pool: sql.ConnectionPool): Promise<boolean> =>
  (nedenKolonu ??= pool
    .request()
    .query(`SELECT COL_LENGTH('dbo.ADM_OTURUM', 'KAPANMA_NEDENI') AS L`)
    .then((r) => !!r.recordset[0]?.L)
    .catch(() => {
      nedenKolonu = null;
      return false;
    }));

const sayfala = (s: SayfaIstegi) => ({ atla: (Math.max(1, s.sayfa) - 1) * s.boyut, al: s.boyut });

/**
 * Kişi (tek oturum TO1): aynı müşteri no + aynı kullanıcı adı (R ve A alanları tek kişi); müşteri nosuz firmada aynı kullanıcı kaydı.
 * KISI_BUL @kullaniciId girdisinden @mn / @ad'ı doldurur; KISI_KULLANICILARI o kişinin ADM_KULLANICI kimliklerini seçer.
 */
const KISI_BUL = `
  DECLARE @mn VARCHAR(20), @ad NVARCHAR(100);
  SELECT @mn = NULLIF(LTRIM(RTRIM(f.MUSTERI_NO)), ''), @ad = k.KULLANICI_ADI
  FROM dbo.ADM_KULLANICI k INNER JOIN dbo.ADM_FIRMA f ON f.FIRMA_ID = k.FIRMA_ID WHERE k.KULLANICI_ID = @kullaniciId;`;
const KISI_KULLANICILARI = `
  SELECT k2.KULLANICI_ID FROM dbo.ADM_KULLANICI k2 INNER JOIN dbo.ADM_FIRMA f2 ON f2.FIRMA_ID = k2.FIRMA_ID
  WHERE k2.KULLANICI_ID = @kullaniciId OR (@mn IS NOT NULL AND f2.MUSTERI_NO = @mn AND k2.KULLANICI_ADI = @ad)`;
const SID_BICIMI = /^[0-9a-f-]{36}$/i;

/** ADM_OTURUM'un kullanıcı (TUR='KULLANICI') tarafı ve yönetim panelinin izleme listeleri. */
export class IzlemeSqlRepository {
  /**
   * Yeni kullanıcı oturumu açar. Tek oturum (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md TO1–TO4): aynı işlemde kişinin
   * öteki açık oturumları kapanır — kişi = aynı müşteri no + aynı kullanıcı adı (R ve A alanları tek kişi); müşteri nosuz firmada
   * aynı kullanıcı kaydı. Kapanan oturumun nedeni BASKA_GIRIS (alan değiştirmede bırakılan oturum ALAN_DEGISTI). Dönüş: yeni sid +
   * kapanan sid'ler (doğrulama önbelleğinden düşürülür).
   */
  public static async kullaniciOturumuAc(
    kullaniciId: number,
    firmaId: number,
    ip: string,
    tarayici: string,
    oncekiSid: string | null = null
  ): Promise<{ sid: string; kapananlar: string[] }> {
    const pool = await getAdminPool();
    const sid = crypto.randomUUID();
    const onceki = oncekiSid && SID_BICIMI.test(oncekiSid) ? oncekiSid : null;
    const neden = (await nedenKolonuVar(pool))
      ? `, KAPANMA_NEDENI = CASE WHEN @onceki IS NOT NULL AND o.OTURUM_ID = @onceki THEN 'ALAN_DEGISTI' ELSE 'BASKA_GIRIS' END`
      : "";
    const r = await pool
      .request()
      .input("sid", sql.UniqueIdentifier, sid)
      .input("kullaniciId", sql.Int, kullaniciId)
      .input("firmaId", sql.Int, firmaId)
      .input("ip", sql.VarChar(64), ip)
      .input("tarayici", sql.NVarChar(400), tarayici)
      .input("onceki", sql.UniqueIdentifier, onceki).query(`
        SET XACT_ABORT ON;
        BEGIN TRAN;
        ${KISI_BUL}
        DECLARE @kapanan TABLE (SID VARCHAR(36));
        UPDATE o SET BITIS = GETDATE()${neden}
        OUTPUT CAST(INSERTED.OTURUM_ID AS VARCHAR(36)) INTO @kapanan
        FROM dbo.ADM_OTURUM o
        WHERE o.TUR = 'KULLANICI' AND o.BITIS IS NULL
          AND o.KULLANICI_ID IN (${KISI_KULLANICILARI});
        INSERT INTO dbo.ADM_OTURUM (OTURUM_ID, TUR, KULLANICI_ID, FIRMA_ID, IP, TARAYICI) VALUES (@sid, 'KULLANICI', @kullaniciId, @firmaId, @ip, @tarayici);
        COMMIT;
        SELECT SID FROM @kapanan;
      `);
    const kapananlar = ((r.recordset as any[]) || []).map((x) => String(x.SID).toLowerCase());
    return { sid, kapananlar };
  }

  /**
   * Şifre değişince kişinin (tek oturumdaki gibi: aynı müşteri no + aynı kullanıcı adı) açık oturumlarını kapatır; nedeni
   * SIFRE_DEGISTI (ön yüz "Şifreniz değiştirildi, yeniden giriş yapın" der). haricSid: şifreyi kendisi değiştiren oturum, sürer.
   * Alan değiştirme şifresiz olduğundan öbür alandaki oturum da eski şifreyle açılmış olabilir: kişinin hepsi kapanır.
   * Dönüş: kapanan sid'ler.
   */
  public static async sifreDegistiOturumlariKapat(kullaniciId: number, haricSid: string | null): Promise<string[]> {
    const pool = await getAdminPool();
    const haric = haricSid && SID_BICIMI.test(haricSid) ? haricSid : null;
    const neden = (await nedenKolonuVar(pool)) ? `, KAPANMA_NEDENI = 'SIFRE_DEGISTI'` : "";
    const r = await pool.request().input("kullaniciId", sql.Int, kullaniciId).input("haric", sql.UniqueIdentifier, haric).query(`
      ${KISI_BUL}
      DECLARE @kapanan TABLE (SID VARCHAR(36));
      UPDATE o SET BITIS = GETDATE()${neden}
      OUTPUT CAST(INSERTED.OTURUM_ID AS VARCHAR(36)) INTO @kapanan
      FROM dbo.ADM_OTURUM o
      WHERE o.TUR = 'KULLANICI' AND o.BITIS IS NULL AND (@haric IS NULL OR o.OTURUM_ID <> @haric)
        AND o.KULLANICI_ID IN (${KISI_KULLANICILARI});
      SELECT SID FROM @kapanan;
    `);
    return ((r.recordset as any[]) || []).map((x) => String(x.SID).toLowerCase());
  }

  /**
   * Oturum hâlâ geçerli mi: kapatılmamış/iptal edilmemiş, kullanıcı aktif, firma aktif, lisans bitmemiş.
   * SON_ISLEM en fazla dakikada bir güncellenir ("çevrimiçi" listesi bunu kullanır).
   */
  public static async oturumDurumu(sid: string): Promise<OturumDurumu> {
    const pool = await getAdminPool();
    const nedenAlani = (await nedenKolonuVar(pool)) ? "o.KAPANMA_NEDENI" : "CAST(NULL AS VARCHAR(30)) AS KAPANMA_NEDENI";
    const res = await pool.request().input("sid", sql.UniqueIdentifier, sid).query(`
      UPDATE dbo.ADM_OTURUM SET SON_ISLEM = GETDATE()
      WHERE OTURUM_ID = @sid AND BITIS IS NULL AND SON_ISLEM < DATEADD(SECOND, -60, GETDATE());

      SELECT o.BITIS, o.IPTAL_EDILDI, ${nedenAlani}, k.DURUM AS KULLANICI_DURUM, k.SIFRE_DEGISMELI, f.DURUM AS FIRMA_DURUM,
             CASE WHEN l.LISANS_ID IS NOT NULL AND l.BITIS < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END AS LISANS_BITTI
      FROM dbo.ADM_OTURUM o
      INNER JOIN dbo.ADM_KULLANICI k ON k.KULLANICI_ID = o.KULLANICI_ID
      INNER JOIN dbo.ADM_FIRMA f ON f.FIRMA_ID = o.FIRMA_ID
      LEFT JOIN dbo.ADM_LISANS l ON l.FIRMA_ID = f.FIRMA_ID AND l.AKTIF = 1
      WHERE o.OTURUM_ID = @sid AND o.TUR = 'KULLANICI';
    `);
    const r = res.recordset[0];
    const sonuc = (neden: OturumDurumu["neden"]): OturumDurumu => ({
      gecerli: neden === null,
      neden,
      sifreDegismeli: !!r?.SIFRE_DEGISMELI,
    });
    // Başka yerden giriş yapıldığı için kapanan oturum ayrı nedenle döner (ön yüz "başka bir yerden giriş yapıldı" der; TO3)
    if (r && r.BITIS !== null && !r.IPTAL_EDILDI && r.KAPANMA_NEDENI === "BASKA_GIRIS") return sonuc("BASKA_GIRIS");
    // Şifre değişince kapanan oturum: kullanıcı neden düştüğünü bilsin ("Şifreniz değiştirildi, yeniden giriş yapın")
    if (r && r.BITIS !== null && !r.IPTAL_EDILDI && r.KAPANMA_NEDENI === "SIFRE_DEGISTI") return sonuc("SIFRE_DEGISTI");
    if (!r || r.BITIS !== null || r.IPTAL_EDILDI) return sonuc("OTURUM_KAPALI");
    if (r.FIRMA_DURUM === "PASIF") return sonuc("FIRMA_PASIF");
    if (r.FIRMA_DURUM === "DONDURULMUS") return sonuc("FIRMA_DONDURULDU");
    if (r.LISANS_BITTI) return sonuc("LISANS_BITTI");
    if (r.KULLANICI_DURUM !== "AKTIF") return sonuc("KULLANICI_PASIF");
    return sonuc(null);
  }

  /** Kullanıcının kendi çıkışı */
  public static async oturumuBitir(sid: string): Promise<void> {
    const pool = await getAdminPool();
    await pool
      .request()
      .input("sid", sql.UniqueIdentifier, sid)
      .query(`UPDATE dbo.ADM_OTURUM SET BITIS = GETDATE() WHERE OTURUM_ID = @sid AND BITIS IS NULL`);
  }

  /** Açık oturumları iptal eder. Ölçütlerden biri verilir: tek oturum, bir kullanıcının ya da bir firmanın tümü. */
  public static async oturumlariIptalEt(
    olcut: { sid?: string; kullaniciId?: number; firmaId?: number },
    adminId: number | null
  ): Promise<number> {
    const pool = await getAdminPool();
    const res = await pool
      .request()
      .input("sid", sql.UniqueIdentifier, olcut.sid ?? null)
      .input("kullaniciId", sql.Int, olcut.kullaniciId ?? null)
      .input("firmaId", sql.Int, olcut.firmaId ?? null)
      .input("adminId", sql.Int, adminId).query(`
        UPDATE dbo.ADM_OTURUM
        SET BITIS = GETDATE(), IPTAL_EDILDI = 1, IPTAL_EDEN_ADMIN_ID = @adminId
        WHERE TUR = 'KULLANICI' AND BITIS IS NULL
          AND (@sid IS NOT NULL OR @kullaniciId IS NOT NULL OR @firmaId IS NOT NULL)
          AND (@sid IS NULL OR OTURUM_ID = @sid)
          AND (@kullaniciId IS NULL OR KULLANICI_ID = @kullaniciId)
          AND (@firmaId IS NULL OR FIRMA_ID = @firmaId);
      `);
    return res.rowsAffected?.[0] || 0;
  }

  /** Son `dakika` içinde işlem yapmış açık oturumlar (adminler dahil). */
  public static async cevrimici(dakika: number): Promise<any[]> {
    const pool = await getAdminPool();
    const res = await pool.request().input("dakika", sql.Int, dakika).query(`
      SELECT CAST(o.OTURUM_ID AS VARCHAR(36)) AS sid, o.TUR AS tur, o.IP AS ip, o.TARAYICI AS tarayici,
             o.BASLANGIC AS baslangic, o.SON_ISLEM AS sonIslem,
             o.FIRMA_ID AS firmaId, f.FIRMA_KODU AS firmaKodu, f.UNVAN AS firmaUnvan,
             -- ADM_ADMIN.KULLANICI_ADI özel sıralamalıdır (Latin1_General_CI_AS); birleştirirken çakışmasın
             COALESCE(k.KULLANICI_ADI, a.KULLANICI_ADI COLLATE DATABASE_DEFAULT) AS kullaniciAdi,
             COALESCE(k.AD_SOYAD, a.AD_SOYAD) AS adSoyad
      FROM dbo.ADM_OTURUM o
      LEFT JOIN dbo.ADM_KULLANICI k ON k.KULLANICI_ID = o.KULLANICI_ID
      LEFT JOIN dbo.ADM_ADMIN a ON a.ADMIN_ID = o.ADMIN_ID
      LEFT JOIN dbo.ADM_FIRMA f ON f.FIRMA_ID = o.FIRMA_ID
      WHERE o.BITIS IS NULL AND o.SON_ISLEM >= DATEADD(MINUTE, -@dakika, GETDATE())
      ORDER BY o.SON_ISLEM DESC
    `);
    return res.recordset;
  }

  public static async girisLoglari(
    filtre: { firmaId?: number; tur?: "ADMIN" | "KULLANICI" | "MOBIL"; basarili?: boolean; arama?: string } & SayfaIstegi
  ): Promise<{ satirlar: any[]; toplam: number }> {
    const pool = await getAdminPool();
    const { atla, al } = sayfala(filtre);
    const res = await pool
      .request()
      .input("firmaId", sql.Int, filtre.firmaId ?? null)
      .input("tur", sql.VarChar(10), filtre.tur ?? null)
      .input("basarili", sql.Bit, filtre.basarili ?? null)
      .input("arama", sql.NVarChar(100), filtre.arama ? `%${filtre.arama}%` : null)
      .input("atla", sql.Int, atla)
      .input("al", sql.Int, al).query(`
        SELECT COUNT(*) AS TOPLAM FROM dbo.ADM_GIRIS_LOG g
        WHERE (@firmaId IS NULL OR g.FIRMA_ID = @firmaId) AND (@tur IS NULL OR g.TUR = @tur)
          AND (@basarili IS NULL OR g.BASARILI = @basarili)
          AND (@arama IS NULL OR g.KULLANICI_ADI LIKE @arama OR g.IP LIKE @arama);

        SELECT g.LOG_ID AS logId, g.TARIH AS tarih, g.TUR AS tur, g.FIRMA_ID AS firmaId, f.FIRMA_KODU AS firmaKodu,
               f.UNVAN AS firmaUnvan, g.KULLANICI_ADI AS kullaniciAdi, g.BASARILI AS basarili, g.RED_NEDENI AS redNedeni,
               g.IP AS ip, g.TARAYICI AS tarayici
        FROM dbo.ADM_GIRIS_LOG g
        LEFT JOIN dbo.ADM_FIRMA f ON f.FIRMA_ID = g.FIRMA_ID
        WHERE (@firmaId IS NULL OR g.FIRMA_ID = @firmaId) AND (@tur IS NULL OR g.TUR = @tur)
          AND (@basarili IS NULL OR g.BASARILI = @basarili)
          AND (@arama IS NULL OR g.KULLANICI_ADI LIKE @arama OR g.IP LIKE @arama)
        ORDER BY g.LOG_ID DESC
        OFFSET @atla ROWS FETCH NEXT @al ROWS ONLY;
      `);
    const kumeler = res.recordsets as any[];
    return { toplam: kumeler[0][0].TOPLAM, satirlar: kumeler[1] };
  }

  public static async islemLoglari(filtre: { arama?: string } & SayfaIstegi): Promise<{ satirlar: any[]; toplam: number }> {
    const pool = await getAdminPool();
    const { atla, al } = sayfala(filtre);
    const res = await pool
      .request()
      .input("arama", sql.NVarChar(100), filtre.arama ? `%${filtre.arama}%` : null)
      .input("atla", sql.Int, atla)
      .input("al", sql.Int, al).query(`
        SELECT COUNT(*) AS TOPLAM FROM dbo.ADM_ISLEM_LOG i LEFT JOIN dbo.ADM_ADMIN a ON a.ADMIN_ID = i.ADMIN_ID
        WHERE (@arama IS NULL OR i.ISLEM LIKE @arama OR a.KULLANICI_ADI LIKE @arama OR i.YENI_DEGER LIKE @arama);

        SELECT i.LOG_ID AS logId, i.TARIH AS tarih, a.KULLANICI_ADI AS admin, i.ISLEM AS islem, i.HEDEF_TUR AS hedefTur,
               i.HEDEF_ID AS hedefId, i.ESKI_DEGER AS eskiDeger, i.YENI_DEGER AS yeniDeger
        FROM dbo.ADM_ISLEM_LOG i
        LEFT JOIN dbo.ADM_ADMIN a ON a.ADMIN_ID = i.ADMIN_ID
        WHERE (@arama IS NULL OR i.ISLEM LIKE @arama OR a.KULLANICI_ADI LIKE @arama OR i.YENI_DEGER LIKE @arama)
        ORDER BY i.LOG_ID DESC
        OFFSET @atla ROWS FETCH NEXT @al ROWS ONLY;
      `);
    const kumeler = res.recordsets as any[];
    return { toplam: kumeler[0][0].TOPLAM, satirlar: kumeler[1] };
  }
}
