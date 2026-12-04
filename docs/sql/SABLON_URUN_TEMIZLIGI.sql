/* =====================================================================================================================
   SABLON_URUN_TEMIZLIGI.sql  (04.12.2026)
   Şablondan (LIKYA_SABLON) firmalara geçen barkodlu ürünleri ve raporlarda kodu / adı boş ("tanımsız") çıkan para satırlarını bulur.

   SORUN: LIKYA_SABLON canlı R2016_dvz'den alınırken TODVZ_ALTIN_URUN "tanım" sayılıp korundu. Barkodlu ürün tanım değildir; eklendiği
   anda stoğu vezneden düşülmüştür (STOK_VEZNE_ID / STOK_PARA_ID / STOK_MIKTAR). Şablondan kurulan her firma bu ürünleri fişsiz devraldı:
   Vezne İzleme 0 gösterirken Firma Son Durum ve vezne raporları eksi bakiye gösterir (örn. 22 ayar -14). Ürünün ayarı (para birimi)
   Para Tanımları'ndan silinince satırın kodu ve adı boş kalır (örn. "tanımsız -5").

   @UYGULA = 0 (varsayılan): YALNIZ OKUR, hiçbir veritabanına yazmaz.
     1) Şablondaki ürünlerin parmak izini alır (ürün kimliği + grup + no + barkod + ekleme zamanı birebir).
     2) Sunucudaki her veritabanında bu ürünleri arar; msdb geri yükleme geçmişinden veritabanının şablondan kurulup kurulmadığını bulur.
     3) Her veritabanında TODVZ_PARA'da olmayan para birimine başvuran satırları sayar (raporlardaki kodsuz satırın kaynağı).
   @UYGULA = 1:
     - Şablondan kurulmuş veritabanlarındaki, hiçbir perakende fişinde kullanılmamış şablon ürünlerini düz DELETE ile siler. (Programdaki
       "Ürün Sil" kullanılmaz: o, stoğu Vezne İzleme bakiyesine geri yazar ve bu kez Vezne İzleme fazla gösterir.)
     - Şablondaki ürünleri siler ve şablon yedeğini (sablon.bak) yeniler; bundan sonra açılan firmalar temiz kurulur.
     - Aynı çalıştırmada yeniden tarar; sonuç sekmeleri silmeden SONRAKİ durumu gösterir.
     Kökeni belirsiz ya da fişte kullanılmış ürüne ve tanımsız para satırlarına DOKUNMAZ ("ELLE BAKIN" diye listeler).

   SONUÇ SEKMELERİ: 1 SONUÇ  2 VERİTABANLARI  3 ÜRÜNLER  4 TANIMSIZ PARA  5 ŞABLON ÜRÜNLERİ  (SİLİNEN ve HATALAR yalnız varsa, en sonda)
   SSMS'te sysadmin olarak çalıştırın. Canlıya Geçir'den ÖNCE çalıştırın: yeni sürüm şablonu kendisi temizler; şablon temizlendikten
   sonra parmak izi için @IZ_KAYNAGI'na şablonun alındığı veritabanını (R2016_dvz) yazın.
   ===================================================================================================================== */
SET NOCOUNT ON;

DECLARE @UYGULA       bit           = 0;               -- 0: yalnız okur  |  1: siler (yukarıdaki kurallarla)
DECLARE @YALNIZ       nvarchar(128) = NULL;            -- NULL: tüm firmalar  |  örn. N'ABC%' : yalnız adı LIKE ile eşleşenler (şablon her zaman)
DECLARE @SABLON       sysname       = N'LIKYA_SABLON'; -- firmaların kurulduğu şablon veritabanı
DECLARE @IZ_KAYNAGI   sysname       = NULL;            -- NULL: parmak izi @SABLON'dan  |  şablon temizlendiyse N'R2016_dvz'
DECLARE @SABLON_YEDEK nvarchar(400) = NULL;            -- NULL: LIKYA_ADMIN ayarı SABLON_YEDEK_DOSYASI (yoksa C:\LikyaYedek\Sablon\sablon.bak)

IF ISNULL(IS_SRVROLEMEMBER(N'sysadmin'), 0) <> 1
BEGIN
  RAISERROR(N'Bu betik sysadmin yetkisiyle çalıştırılmalı.', 16, 1);
  RETURN;
END;
SET @IZ_KAYNAGI = ISNULL(NULLIF(@IZ_KAYNAGI, N''), @SABLON);

IF OBJECT_ID(N'tempdb..#iz') IS NOT NULL DROP TABLE #iz;
IF OBJECT_ID(N'tempdb..#gecmis') IS NOT NULL DROP TABLE #gecmis;
IF OBJECT_ID(N'tempdb..#soy') IS NOT NULL DROP TABLE #soy;
IF OBJECT_ID(N'tempdb..#db') IS NOT NULL DROP TABLE #db;
IF OBJECT_ID(N'tempdb..#urun') IS NOT NULL DROP TABLE #urun;
IF OBJECT_ID(N'tempdb..#kolon') IS NOT NULL DROP TABLE #kolon;
IF OBJECT_ID(N'tempdb..#yetim') IS NOT NULL DROP TABLE #yetim;
IF OBJECT_ID(N'tempdb..#hata') IS NOT NULL DROP TABLE #hata;
IF OBJECT_ID(N'tempdb..#silinen') IS NOT NULL DROP TABLE #silinen;

CREATE TABLE #iz      (tur varchar(5) NOT NULL, urunId int NOT NULL, grup nvarchar(100) NULL, urunNo int NULL, barkod nvarchar(200) NULL, ekleme datetime NULL);
CREATE TABLE #gecmis  (hedef sysname NOT NULL, kaynak sysname NOT NULL);
CREATE TABLE #soy     (ad sysname NOT NULL PRIMARY KEY, ust sysname NOT NULL);
CREATE TABLE #db      (dbId int NOT NULL PRIMARY KEY, ad sysname NOT NULL, olusturma datetime NOT NULL, tara bit NOT NULL,
                       sonKaynak sysname NULL, kokeni nvarchar(400) NULL, sablonSoyu bit NOT NULL DEFAULT 0,
                       fP bit NOT NULL DEFAULT 0, fA bit NOT NULL DEFAULT 0, fAS bit NOT NULL DEFAULT 0, fO bit NOT NULL DEFAULT 0,
                       fOS bit NOT NULL DEFAULT 0, fFA bit NOT NULL DEFAULT 0, fFB bit NOT NULL DEFAULT 0, tetik int NOT NULL DEFAULT 0);
CREATE TABLE #urun    (dbId int NOT NULL, tur varchar(5) NOT NULL, urunId int NOT NULL, grup nvarchar(100) NULL, urunNo int NULL,
                       barkod nvarchar(200) NULL, ekleme datetime NULL, satildi bit NULL, stokVezneId int NULL, stokParaId int NULL,
                       stokParaKod nvarchar(50) NULL, stokMiktar float NULL, belgede int NOT NULL, sil bit NOT NULL);
CREATE TABLE #kolon   (dbId int NOT NULL, tablo sysname NOT NULL, kolon sysname NOT NULL);
CREATE TABLE #yetim   (dbId int NOT NULL, tablo sysname NOT NULL, kolon sysname NOT NULL, satir bigint NOT NULL, paraSayisi int NOT NULL,
                       enKucuk bigint NULL, enBuyuk bigint NULL);
CREATE TABLE #hata    (dbId int NULL, asama nvarchar(50) NOT NULL, mesaj nvarchar(2000) NULL);
CREATE TABLE #silinen (dbId int NOT NULL, tablo sysname NOT NULL, adet int NOT NULL);

DECLARE @exec nvarchar(400), @q nvarchar(max), @s nvarchar(max), @sablonKaynak sysname, @sablonAni datetime, @sinir datetime,
        @dbId int, @ad sysname, @fP bit, @fA bit, @fAS bit, @fO bit, @fOS bit, @fFA bit, @fFB bit, @tK int, @sablonTetik int,
        @i int, @tablo sysname, @idk sysname, @turK varchar(5), @var bit, @stokVar bit, @gecis int, @n int, @kosul nvarchar(max);

/* ---------- şablonun kendi kökeni (LIKYA_SABLON_OLUSTUR.sql: R2016_dvz'nin COPY_ONLY yedeğinden açıldı) ---------- */
SELECT TOP (1) @sablonKaynak = bs.database_name, @sablonAni = bs.backup_finish_date
FROM msdb.dbo.restorehistory rh JOIN msdb.dbo.backupset bs ON bs.backup_set_id = rh.backup_set_id
WHERE rh.destination_database_name = @SABLON
ORDER BY rh.restore_date DESC, rh.restore_history_id DESC;

-- Başka bir müşterinin merkez veritabanına (K2016_dvz) yazan açık tetikleyiciler: aktarımda kaldırılıyor (aktarimCift.ts); şablondan
-- kurulan firmada açık kalırsa firma girişiyle kur (TODVZ_KUR / TODVZ_KUR_TABLOSU) ve numaratör (TODVZ_NUMERATOR) yazımı hata verir.
DECLARE @tetikSorgusu nvarchar(max) = N'SELECT @tK = COUNT(*) FROM sys.triggers t JOIN sys.sql_modules m ON m.object_id = t.object_id
  WHERE t.parent_class = 1 AND t.is_disabled = 0 AND m.definition LIKE N''%K2016[_]dvz%'';';
IF DB_ID(@SABLON) IS NOT NULL AND CONVERT(nvarchar(60), DATABASEPROPERTYEX(@SABLON, 'Status')) = N'ONLINE'
BEGIN
  SET @exec = QUOTENAME(@SABLON) + N'.sys.sp_executesql';
  EXEC @exec @tetikSorgusu, N'@tK int OUTPUT', @tK = @sablonTetik OUTPUT;
END;

/* ---------- 1) parmak izi ---------- */
IF DB_ID(@IZ_KAYNAGI) IS NULL OR CONVERT(nvarchar(60), DATABASEPROPERTYEX(@IZ_KAYNAGI, 'Status')) <> N'ONLINE'
  RAISERROR(N'UYARI: parmak izi veritabanı %s yok ya da açık değil; şablon ürünü taraması yapılamaz, yalnız tanımsız para taranır.', 0, 1, @IZ_KAYNAGI) WITH NOWAIT;
ELSE
BEGIN
  -- Şablon dışı bir kaynaktan (R2016_dvz) alınıyorsa yalnız şablonun alındığı andan önce eklenmiş ürünler
  SET @sinir = CASE WHEN @IZ_KAYNAGI = @SABLON THEN NULL ELSE @sablonAni END;
  SET @exec = QUOTENAME(@IZ_KAYNAGI) + N'.sys.sp_executesql';
  SET @q = N'
    IF OBJECT_ID(N''dbo.TODVZ_ALTIN_URUN'', N''U'') IS NOT NULL
      INSERT #iz (tur, urunId, grup, urunNo, barkod, ekleme)
      SELECT ''ALTIN'', ALTIN_URUN_ID, GRUP_KODU, URUN_NO, BARKOD, EKLEME_ZAMANI FROM dbo.TODVZ_ALTIN_URUN
      WHERE @sinir IS NULL OR EKLEME_ZAMANI <= @sinir;
    IF OBJECT_ID(N''dbo.TODVZ_OZEL_URUN'', N''U'') IS NOT NULL
      INSERT #iz (tur, urunId, grup, urunNo, barkod, ekleme)
      SELECT ''OZEL'', OZEL_URUN_ID, GRUP_KODU, URUN_NO, BARKOD, EKLEME_ZAMANI FROM dbo.TODVZ_OZEL_URUN
      WHERE @sinir IS NULL OR EKLEME_ZAMANI <= @sinir;';
  EXEC @exec @q, N'@sinir datetime', @sinir = @sinir;
END;

/* ---------- 2) veritabanları ve kökenleri (msdb geri yükleme geçmişi) ---------- */
INSERT #db (dbId, ad, olusturma, tara)
SELECT d.database_id, d.name, d.create_date,
       CASE WHEN d.state = 0 AND d.source_database_id IS NULL AND d.name <> @SABLON AND ISNULL(HAS_DBACCESS(d.name), 0) = 1
                 AND (@YALNIZ IS NULL OR d.name LIKE @YALNIZ) THEN 1 ELSE 0 END
FROM sys.databases d
WHERE d.database_id > 4;

INSERT #gecmis (hedef, kaynak)
SELECT DISTINCT rh.destination_database_name, bs.database_name
FROM msdb.dbo.restorehistory rh JOIN msdb.dbo.backupset bs ON bs.backup_set_id = rh.backup_set_id
WHERE rh.destination_database_name IS NOT NULL AND bs.database_name IS NOT NULL;

-- Şablondan açılanlar, sonra onların yedeğinden açılanlar (test kopyaları vb.) — zincir boyunca
INSERT #soy (ad, ust) SELECT DISTINCT hedef, @SABLON FROM #gecmis WHERE kaynak = @SABLON AND hedef <> @SABLON;
SET @i = 0;
WHILE @i < 20
BEGIN
  INSERT #soy (ad, ust)
  SELECT g.hedef, MIN(g.kaynak) FROM #gecmis g JOIN #soy s ON s.ad = g.kaynak
  WHERE g.hedef <> @SABLON AND g.hedef <> g.kaynak AND NOT EXISTS (SELECT 1 FROM #soy x WHERE x.ad = g.hedef)
  GROUP BY g.hedef;
  IF @@ROWCOUNT = 0 BREAK;
  SET @i = @i + 1;
END;

;WITH r AS (
  SELECT rh.destination_database_name AS ad, bs.database_name AS kaynak,
         ROW_NUMBER() OVER (PARTITION BY rh.destination_database_name ORDER BY rh.restore_date DESC, rh.restore_history_id DESC) AS sira
  FROM msdb.dbo.restorehistory rh JOIN msdb.dbo.backupset bs ON bs.backup_set_id = rh.backup_set_id)
UPDATE d SET sonKaynak = r.kaynak FROM #db d JOIN r ON r.ad = d.ad AND r.sira = 1;

UPDATE d SET sablonSoyu = 1,
             kokeni = CASE WHEN s.ust = @SABLON THEN N'şablondan kuruldu' ELSE N'şablondan kurulmuş ' + s.ust + N' veritabanının kopyası' END
FROM #db d JOIN #soy s ON s.ad = d.ad;
UPDATE #db SET kokeni = N'şablonun alındığı veritabanı' WHERE sablonSoyu = 0 AND ad = @sablonKaynak;
UPDATE #db SET kokeni = N'parmak izi kaynağı (taranmaz)' WHERE ad = @IZ_KAYNAGI AND @IZ_KAYNAGI <> @SABLON;
UPDATE #db SET kokeni = ISNULL(N'şablondan değil (son geri yükleme: ' + sonKaynak + N')', N'şablondan değil (geri yükleme kaydı yok)')
WHERE kokeni IS NULL;

/* ---------- 3) tarama (UYGULA = 1 iken: tara, sil, yeniden tara) ---------- */
SET @gecis = 1;
WHILE @gecis <= CASE WHEN @UYGULA = 1 THEN 2 ELSE 1 END
BEGIN
  DELETE FROM #urun; DELETE FROM #kolon; DELETE FROM #yetim; DELETE FROM #hata WHERE asama = N'tarama';

  DECLARE dbk CURSOR LOCAL FAST_FORWARD FOR SELECT dbId, ad FROM #db WHERE tara = 1 ORDER BY ad;
  OPEN dbk;
  FETCH NEXT FROM dbk INTO @dbId, @ad;
  WHILE @@FETCH_STATUS = 0
  BEGIN
    SET @exec = QUOTENAME(@ad) + N'.sys.sp_executesql';
    BEGIN TRY
      SET @q = N'SELECT
        @fP  = CASE WHEN (SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID(N''dbo.TODVZ_PARA'', N''U'') AND name IN (N''PARA_ID'', N''KOD'')) = 2 THEN 1 ELSE 0 END,
        @fA  = CASE WHEN (SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID(N''dbo.TODVZ_ALTIN_URUN'', N''U'')
                          AND name IN (N''ALTIN_URUN_ID'', N''GRUP_KODU'', N''URUN_NO'', N''BARKOD'', N''EKLEME_ZAMANI'', N''SATILDI'')) = 6 THEN 1 ELSE 0 END,
        @fAS = CASE WHEN (SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID(N''dbo.TODVZ_ALTIN_URUN'', N''U'')
                          AND name IN (N''STOK_VEZNE_ID'', N''STOK_PARA_ID'', N''STOK_MIKTAR'')) = 3 THEN 1 ELSE 0 END,
        @fO  = CASE WHEN (SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID(N''dbo.TODVZ_OZEL_URUN'', N''U'')
                          AND name IN (N''OZEL_URUN_ID'', N''GRUP_KODU'', N''URUN_NO'', N''BARKOD'', N''EKLEME_ZAMANI'', N''SATILDI'')) = 6 THEN 1 ELSE 0 END,
        @fOS = CASE WHEN (SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID(N''dbo.TODVZ_OZEL_URUN'', N''U'')
                          AND name IN (N''STOK_VEZNE_ID'', N''STOK_PARA_ID'', N''STOK_MIKTAR'')) = 3 THEN 1 ELSE 0 END,
        @fFA = CASE WHEN COL_LENGTH(N''dbo.TODVZ_FATURA_SATIRI'', N''ALTIN_URUN_ID'') IS NULL THEN 0 ELSE 1 END,
        @fFB = CASE WHEN COL_LENGTH(N''dbo.TODVZ_FATURA_SATIRI'', N''BARKOD'') IS NULL THEN 0 ELSE 1 END;';
      EXEC @exec @q, N'@fP bit OUTPUT, @fA bit OUTPUT, @fAS bit OUTPUT, @fO bit OUTPUT, @fOS bit OUTPUT, @fFA bit OUTPUT, @fFB bit OUTPUT',
           @fP = @fP OUTPUT, @fA = @fA OUTPUT, @fAS = @fAS OUTPUT, @fO = @fO OUTPUT, @fOS = @fOS OUTPUT, @fFA = @fFA OUTPUT, @fFB = @fFB OUTPUT;
      SET @tK = 0;
      EXEC @exec @tetikSorgusu, N'@tK int OUTPUT', @tK = @tK OUTPUT;
      UPDATE #db SET fP = @fP, fA = @fA, fAS = @fAS, fO = @fO, fOS = @fOS, fFA = @fFA, fFB = @fFB, tetik = ISNULL(@tK, 0) WHERE dbId = @dbId;

      -- a) şablon ürünleri (parmak izi birebir)
      SET @i = 0;
      WHILE @i < 2 AND @fP = 1 AND @ad <> @IZ_KAYNAGI AND EXISTS (SELECT 1 FROM #iz)
      BEGIN
        SELECT @tablo   = CASE @i WHEN 0 THEN N'TODVZ_ALTIN_URUN' ELSE N'TODVZ_OZEL_URUN' END,
               @idk     = CASE @i WHEN 0 THEN N'ALTIN_URUN_ID' ELSE N'OZEL_URUN_ID' END,
               @turK    = CASE @i WHEN 0 THEN 'ALTIN' ELSE 'OZEL' END,
               @var     = CASE @i WHEN 0 THEN @fA ELSE @fO END,
               @stokVar = CASE @i WHEN 0 THEN @fAS ELSE @fOS END;
        SET @i = @i + 1;
        IF @var = 0 CONTINUE;
        SET @q = N'INSERT #urun (dbId, tur, urunId, grup, urunNo, barkod, ekleme, satildi, stokVezneId, stokParaId, stokParaKod, stokMiktar, belgede, sil)
          SELECT DB_ID(), ''' + @turK + N''', U.' + @idk + N', U.GRUP_KODU, U.URUN_NO, U.BARKOD, U.EKLEME_ZAMANI, U.SATILDI, '
          + CASE WHEN @stokVar = 1
                 THEN N'U.STOK_VEZNE_ID, U.STOK_PARA_ID, (SELECT TOP (1) RTRIM(P.KOD) FROM dbo.TODVZ_PARA P WITH (NOLOCK) WHERE P.PARA_ID = U.STOK_PARA_ID), U.STOK_MIKTAR, '
                 ELSE N'NULL, NULL, NULL, NULL, ' END
          + CASE WHEN @fFA = 1 OR @fFB = 1
                 THEN N'(SELECT COUNT(*) FROM dbo.TODVZ_FATURA_SATIRI F WITH (NOLOCK) WHERE '
                      + CASE WHEN @fFA = 1 AND @turK = 'ALTIN' THEN N'F.ALTIN_URUN_ID = U.ALTIN_URUN_ID' ELSE N'1 = 0' END
                      + CASE WHEN @fFB = 1 THEN N' OR (NULLIF(RTRIM(U.BARKOD), '''') IS NOT NULL AND F.BARKOD = U.BARKOD)' ELSE N'' END + N')'
                 ELSE N'0' END
          + N', 0
          FROM dbo.' + @tablo + N' U WITH (NOLOCK)
          JOIN #iz I ON I.tur = ''' + @turK + N''' AND I.urunId = U.' + @idk + N'
           AND ISNULL(I.urunNo, -1) = ISNULL(U.URUN_NO, -1)
           AND ISNULL(I.grup COLLATE DATABASE_DEFAULT, N'''') = ISNULL(U.GRUP_KODU, '''')
           AND ISNULL(I.barkod COLLATE DATABASE_DEFAULT, N'''') = ISNULL(U.BARKOD, '''')
           AND (I.ekleme = U.EKLEME_ZAMANI OR (I.ekleme IS NULL AND U.EKLEME_ZAMANI IS NULL));';
        EXEC @exec @q;
      END;

      -- b) TODVZ_PARA'da olmayan para birimine başvuran satırlar (adı ..PARA_ID ile biten her kolon + sarraf satırı URUN_ID)
      IF @fP = 1
      BEGIN
        SET @q = N'INSERT #kolon (dbId, tablo, kolon)
          SELECT DB_ID(), t.name, c.name FROM sys.columns c JOIN sys.tables t ON t.object_id = c.object_id
          WHERE t.schema_id = SCHEMA_ID(N''dbo'') AND t.is_ms_shipped = 0 AND t.name <> N''TODVZ_PARA''
            AND c.system_type_id IN (48, 52, 56, 127)
            AND (c.name LIKE N''%PARA[_]ID'' OR (t.name = N''TODVZ_SARRAF_FISI_SATIRI'' AND c.name = N''URUN_ID''));';
        EXEC @exec @q;
        SET @s = N'';
        SELECT @s = @s + N'INSERT #yetim (dbId, tablo, kolon, satir, paraSayisi, enKucuk, enBuyuk) SELECT DB_ID(), N' + QUOTENAME(tablo, '''')
          + N', N' + QUOTENAME(kolon, '''') + N', COUNT_BIG(*), COUNT(DISTINCT X.' + QUOTENAME(kolon) + N'), MIN(X.' + QUOTENAME(kolon)
          + N'), MAX(X.' + QUOTENAME(kolon) + N') FROM dbo.' + QUOTENAME(tablo) + N' X WITH (NOLOCK) WHERE X.' + QUOTENAME(kolon)
          + N' > 0 AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_PARA P WITH (NOLOCK) WHERE P.PARA_ID = X.' + QUOTENAME(kolon)
          + N') HAVING COUNT_BIG(*) > 0;' + NCHAR(13) + NCHAR(10)
        FROM #kolon WHERE dbId = @dbId;
        IF @s <> N'' EXEC @exec @s;
      END;
    END TRY
    BEGIN CATCH
      INSERT #hata (dbId, asama, mesaj) VALUES (@dbId, N'tarama', ERROR_MESSAGE());
    END CATCH;
    FETCH NEXT FROM dbk INTO @dbId, @ad;
  END;
  CLOSE dbk;
  DEALLOCATE dbk;

  -- Silinebilir: şablon soyundan, fişte kullanılmamış, veritabanından önce eklenmiş (yani devralınmış)
  UPDATE u SET sil = 1
  FROM #urun u JOIN #db d ON d.dbId = u.dbId
  WHERE d.sablonSoyu = 1 AND u.belgede = 0 AND (u.ekleme IS NULL OR u.ekleme < d.olusturma);

  /* ---------- 4) silme (yalnız @UYGULA = 1, ilk geçişte) ---------- */
  IF @UYGULA = 1 AND @gecis = 1
  BEGIN
    DECLARE silk CURSOR LOCAL FAST_FORWARD FOR
      SELECT d.dbId, d.ad, d.fFA, d.fFB FROM #db d WHERE EXISTS (SELECT 1 FROM #urun u WHERE u.dbId = d.dbId AND u.sil = 1) ORDER BY d.ad;
    OPEN silk;
    FETCH NEXT FROM silk INTO @dbId, @ad, @fFA, @fFB;
    WHILE @@FETCH_STATUS = 0
    BEGIN
      SET @exec = QUOTENAME(@ad) + N'.sys.sp_executesql';
      -- fiş kontrolü silme anında yeniden yapılır
      SET @kosul = CASE WHEN @fFB = 1 THEN N' AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_FATURA_SATIRI F WHERE NULLIF(RTRIM(U.BARKOD), '''') IS NOT NULL AND F.BARKOD = U.BARKOD)' ELSE N'' END;
      SET @q = N'SET XACT_ABORT ON;
        DECLARE @n int;
        BEGIN TRAN;'
        + CASE WHEN EXISTS (SELECT 1 FROM #urun WHERE dbId = @dbId AND tur = 'ALTIN' AND sil = 1) THEN N'
        DELETE U FROM dbo.TODVZ_ALTIN_URUN U
        JOIN #urun S ON S.dbId = DB_ID() AND S.tur = ''ALTIN'' AND S.sil = 1 AND S.urunId = U.ALTIN_URUN_ID
         AND (S.ekleme = U.EKLEME_ZAMANI OR (S.ekleme IS NULL AND U.EKLEME_ZAMANI IS NULL))
        WHERE 1 = 1' + @kosul
          + CASE WHEN @fFA = 1 THEN N' AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_FATURA_SATIRI F WHERE F.ALTIN_URUN_ID = U.ALTIN_URUN_ID)' ELSE N'' END + N';
        SET @n = @@ROWCOUNT;
        INSERT #silinen (dbId, tablo, adet) VALUES (DB_ID(), N''TODVZ_ALTIN_URUN'', @n);' ELSE N'' END
        + CASE WHEN EXISTS (SELECT 1 FROM #urun WHERE dbId = @dbId AND tur = 'OZEL' AND sil = 1) THEN N'
        DELETE U FROM dbo.TODVZ_OZEL_URUN U
        JOIN #urun S ON S.dbId = DB_ID() AND S.tur = ''OZEL'' AND S.sil = 1 AND S.urunId = U.OZEL_URUN_ID
         AND (S.ekleme = U.EKLEME_ZAMANI OR (S.ekleme IS NULL AND U.EKLEME_ZAMANI IS NULL))
        WHERE 1 = 1' + @kosul + N';
        SET @n = @@ROWCOUNT;
        INSERT #silinen (dbId, tablo, adet) VALUES (DB_ID(), N''TODVZ_OZEL_URUN'', @n);' ELSE N'' END + N'
        COMMIT;';
      BEGIN TRY
        EXEC @exec @q;
      END TRY
      BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK;
        INSERT #hata (dbId, asama, mesaj) VALUES (@dbId, N'silme', ERROR_MESSAGE());
      END CATCH;
      FETCH NEXT FROM silk INTO @dbId, @ad, @fFA, @fFB;
    END;
    CLOSE silk;
    DEALLOCATE silk;

    -- şablonun kendisi: ürün kalmaz, yedeği yenilenir (yeni firmalar bu yedekten açılır)
    IF DB_ID(@SABLON) IS NOT NULL AND CONVERT(nvarchar(60), DATABASEPROPERTYEX(@SABLON, 'Status')) = N'ONLINE'
    BEGIN
      BEGIN TRY
        SET @exec = QUOTENAME(@SABLON) + N'.sys.sp_executesql';
        SET @q = N'SET XACT_ABORT ON;
          DECLARE @k int;
          SET @n = 0;
          BEGIN TRAN;
          IF OBJECT_ID(N''dbo.TODVZ_ALTIN_URUN'', N''U'') IS NOT NULL
          BEGIN
            DELETE FROM dbo.TODVZ_ALTIN_URUN; SET @k = @@ROWCOUNT; SET @n = @n + @k;
            IF @k > 0 INSERT #silinen (dbId, tablo, adet) VALUES (DB_ID(), N''TODVZ_ALTIN_URUN'', @k);
          END;
          IF OBJECT_ID(N''dbo.TODVZ_OZEL_URUN'', N''U'') IS NOT NULL
          BEGIN
            DELETE FROM dbo.TODVZ_OZEL_URUN; SET @k = @@ROWCOUNT; SET @n = @n + @k;
            IF @k > 0 INSERT #silinen (dbId, tablo, adet) VALUES (DB_ID(), N''TODVZ_OZEL_URUN'', @k);
          END;
          COMMIT;';
        SET @n = 0;
        EXEC @exec @q, N'@n int OUTPUT', @n = @n OUTPUT;
        IF @n > 0
        BEGIN
          IF @SABLON_YEDEK IS NULL AND DB_ID(N'LIKYA_ADMIN') IS NOT NULL
            EXEC sp_executesql N'IF OBJECT_ID(N''LIKYA_ADMIN.dbo.ADM_AYAR'', N''U'') IS NOT NULL
                SELECT @y = DEGER FROM LIKYA_ADMIN.dbo.ADM_AYAR WHERE ANAHTAR = N''SABLON_YEDEK_DOSYASI'';',
              N'@y nvarchar(400) OUTPUT', @y = @SABLON_YEDEK OUTPUT;
          SET @SABLON_YEDEK = ISNULL(NULLIF(LTRIM(RTRIM(@SABLON_YEDEK)), N''), N'C:\LikyaYedek\Sablon\sablon.bak');
          SET @q = N'BACKUP DATABASE ' + QUOTENAME(@SABLON) + N' TO DISK = @yol WITH INIT, FORMAT, CHECKSUM;';
          EXEC sp_executesql @q, N'@yol nvarchar(400)', @yol = @SABLON_YEDEK;
          RAISERROR(N'Şablondan %d ürün silindi, yedek yenilendi: %s', 0, 1, @n, @SABLON_YEDEK) WITH NOWAIT;
        END;
      END TRY
      BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK;
        INSERT #hata (dbId, asama, mesaj) VALUES (DB_ID(@SABLON), N'şablon', ERROR_MESSAGE());
      END CATCH;
    END;
  END;
  SET @gecis = @gecis + 1;
END;

/* ---------- 5) sonuç ---------- */
DECLARE @izSay int = (SELECT COUNT(*) FROM #iz);
SELECT CASE WHEN @UYGULA = 1 THEN N'UYGULANDI (aşağıdakiler silmeden sonraki durum)' ELSE N'YALNIZ OKUMA' END AS [Kip],
       (SELECT COUNT(*) FROM #db WHERE tara = 1) AS [Taranan veritabanı],
       (SELECT COUNT(*) FROM #db WHERE tara = 1 AND sablonSoyu = 1) AS [Şablondan kurulmuş],
       (SELECT COUNT(DISTINCT dbId) FROM #urun) AS [Şablon ürünü olan],
       (SELECT COUNT(*) FROM #urun WHERE sil = 1) AS [Silinebilir ürün],
       (SELECT COUNT(*) FROM #urun WHERE sil = 0) AS [Elle bakılacak ürün],
       (SELECT COUNT(DISTINCT dbId) FROM #yetim) AS [Tanımsız para olan],
       (SELECT ISNULL(SUM(adet), 0) FROM #silinen) AS [Silinen],
       (SELECT COUNT(*) FROM #hata) AS [Hata],
       CASE WHEN @izSay = 0
            THEN N'UYARI: ' + @IZ_KAYNAGI + N' içinde ürün yok, şablon ürünü TARANMADI. Şablon temizlendiyse @IZ_KAYNAGI = N'''
                 + ISNULL(@sablonKaynak, N'R2016_dvz') + N''' ile yeniden çalıştırın.'
            ELSE @IZ_KAYNAGI + N' içinde ' + CAST(@izSay AS nvarchar(10)) + N' ürün (parmak izi)' END AS [Parmak izi],
       ISNULL(@sablonKaynak, N'-') AS [Şablonun alındığı veritabanı],
       @sablonTetik AS [Şablonda K2016_dvz'ye yazan açık tetikleyici],
       (SELECT COUNT(*) FROM #db WHERE tara = 1 AND sablonSoyu = 1 AND tetik > 0) AS [K2016 tetikleyicisi açık firma];

SELECT d.ad AS [Veritabanı], d.kokeni AS [Kökeni], d.olusturma AS [Oluşturma / geri yükleme],
       (SELECT COUNT(*) FROM #urun u WHERE u.dbId = d.dbId) AS [Şablon ürünü],
       (SELECT COUNT(*) FROM #urun u WHERE u.dbId = d.dbId AND u.sil = 1) AS [Silinebilir],
       (SELECT COUNT(*) FROM #urun u WHERE u.dbId = d.dbId AND u.belgede > 0) AS [Fişte kullanılmış],
       ISNULL(STUFF((
         SELECT N', V' + CAST(x.v AS nvarchar(10)) + N' ' + x.kod + N': ' + CONVERT(nvarchar(40), CAST(x.m AS decimal(19, 3)))
         FROM (SELECT u.stokVezneId AS v, ISNULL(u.stokParaKod, N'TANIMSIZ(' + CAST(u.stokParaId AS nvarchar(10)) + N')') AS kod, -SUM(u.stokMiktar) AS m
               FROM #urun u WHERE u.dbId = d.dbId AND u.stokVezneId IS NOT NULL AND u.stokParaId IS NOT NULL AND u.stokMiktar > 0
               GROUP BY u.stokVezneId, u.stokParaId, u.stokParaKod) x
         ORDER BY x.v, x.kod FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, N''), N'') AS [Raporlara etkisi (fişsiz stok)],
       (SELECT ISNULL(SUM(y.satir), 0) FROM #yetim y WHERE y.dbId = d.dbId) AS [Tanımsız para satırı],
       d.tetik AS [K2016_dvz'ye yazan açık tetikleyici],
       STUFF(
         CASE WHEN EXISTS (SELECT 1 FROM #hata h WHERE h.dbId = d.dbId) THEN N' + HATA (HATALAR sekmesi)' ELSE N'' END
         + CASE WHEN NOT EXISTS (SELECT 1 FROM #urun u WHERE u.dbId = d.dbId) THEN N''
                WHEN NOT EXISTS (SELECT 1 FROM #urun u WHERE u.dbId = d.dbId AND u.sil = 0) THEN N' + şablon ürünü var: @UYGULA = 1 siler'
                WHEN EXISTS (SELECT 1 FROM #urun u WHERE u.dbId = d.dbId AND u.sil = 1) THEN N' + şablon ürünü var: bir kısmını @UYGULA = 1 siler, kalanına ELLE BAKIN'
                ELSE N' + şablon ürünü var: ELLE BAKIN (3. sekme)' END
         + CASE WHEN EXISTS (SELECT 1 FROM #yetim y WHERE y.dbId = d.dbId) THEN N' + tanımsız paraya başvuran satır var (4. sekme)' ELSE N'' END
         + CASE WHEN d.sablonSoyu = 1 AND d.tetik > 0 THEN N' + K2016_dvz''ye yazan açık tetikleyici (kur / numaratör kaydı hata verir)' ELSE N'' END,
         1, 3, N'') AS [Durum]
FROM #db d
WHERE d.tara = 1 AND (EXISTS (SELECT 1 FROM #urun u WHERE u.dbId = d.dbId) OR EXISTS (SELECT 1 FROM #yetim y WHERE y.dbId = d.dbId)
                      OR EXISTS (SELECT 1 FROM #hata h WHERE h.dbId = d.dbId) OR (d.sablonSoyu = 1 AND d.tetik > 0))
ORDER BY d.ad;

SELECT d.ad AS [Veritabanı], u.tur AS [Tür], u.urunId AS [Ürün ID], u.grup AS [Grup], u.urunNo AS [No], u.barkod AS [Barkod],
       u.ekleme AS [Ekleme], u.satildi AS [Satıldı], u.stokVezneId AS [Stok vezne], u.stokParaId AS [Stok para ID],
       ISNULL(u.stokParaKod, CASE WHEN u.stokParaId IS NULL THEN N'' ELSE N'TANIMSIZ' END) AS [Stok para], u.stokMiktar AS [Stok miktar],
       u.belgede AS [Fişte],
       CASE WHEN u.sil = 1 THEN N'SİLİNEBİLİR'
            WHEN u.belgede > 0 THEN N'ELLE BAKIN: perakende fişinde kullanılmış'
            WHEN d.sablonSoyu = 0 THEN N'ELLE BAKIN: şablondan kurulduğu msdb geçmişinde görünmüyor'
            ELSE N'ELLE BAKIN: veritabanı oluşturulduktan sonra eklenmiş' END AS [İşlem]
FROM #urun u JOIN #db d ON d.dbId = u.dbId
ORDER BY d.ad, u.tur, u.urunId;

SELECT d.ad AS [Veritabanı], y.tablo AS [Tablo], y.kolon AS [Kolon], y.satir AS [Satır], y.paraSayisi AS [Farklı para],
       y.enKucuk AS [En küçük para ID], y.enBuyuk AS [En büyük para ID]
FROM #yetim y JOIN #db d ON d.dbId = y.dbId
ORDER BY d.ad, y.tablo, y.kolon;

SELECT tur AS [Tür], urunId AS [Ürün ID], grup AS [Grup], urunNo AS [No], barkod AS [Barkod], ekleme AS [Ekleme]
FROM #iz ORDER BY tur, urunId;

IF EXISTS (SELECT 1 FROM #silinen)
  SELECT ISNULL(d.ad, DB_NAME(s.dbId)) AS [Veritabanı], s.tablo AS [Tablo], s.adet AS [Silinen]
  FROM #silinen s LEFT JOIN #db d ON d.dbId = s.dbId
  ORDER BY 1, 2;

IF EXISTS (SELECT 1 FROM #hata)
  SELECT ISNULL(d.ad, DB_NAME(h.dbId)) AS [Veritabanı], h.asama AS [Aşama], h.mesaj AS [Hata]
  FROM #hata h LEFT JOIN #db d ON d.dbId = h.dbId
  ORDER BY 1, 2;
