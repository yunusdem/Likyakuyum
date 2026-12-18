-- ============================================================================
-- Göç 064: Terazi ürünü (docs/TERAZI_ENTEGRASYON_YOL_HARITASI.md)
-- TODVZ_STOK_KART.TERAZI_FIYAT_TURU: 0 / NULL = terazi fiyatı satış fiyatıyla aynı, 1 = elle (K6); TERAZI_FIYATI: elle yazılan KDV dahil TL fiyat.
--   Etiketle satışta elle fiyat geçer (S5); teraziye / Excel'e de bu fiyat gider.
-- Var olan Kg / Gr kartlarına (K5) kart sırasıyla terazi kodu verilir: yalnız TERAZI_FIYAT_TURU kolonu kurulurken, yani bir kez
--   (sonradan kaldırılan kod geri gelmez). Göç ayar tablosuna satır yazmaz (Yedekten Firma Aktar "firmada kayıt var" saymasın);
--   sıradaki kodun sayacı (TODVZ_STOK_AYAR 'SON_TERAZI_KODU', K3) uygulama kod verdikçe yazılır.
-- TODVZ_TERAZI_BARKOD.DEGER_TURU 'N' (adet, K2) eklendi; varsayılan adet düzeni 28 + kod + adet (28 öneki boşsa). Kod hanesi etkin
--   düzenlerin en kısasıyla aynı (yoksa 5): yeni düzen terazi kodu sınırını daraltmasın.
-- TODVZ_TERAZI_AKTARIM: marka şablonu başına teraziye son aktarılan hâl; TODVZ_TERAZI_AKTARIM_TASLAK: indirilen, onay bekleyen dosya.
-- Yalnız ekleme; tekrar çalıştırılabilir. Uygulama da ilk kullanımda aynı dosyayı çalıştırır (ticariSema.ts).
-- ============================================================================

IF OBJECT_ID('dbo.TODVZ_STOK_KART', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_STOK_KART', 'TERAZI_FIYAT_TURU') IS NULL
BEGIN
  SET XACT_ABORT ON;
  BEGIN TRAN;
  IF COL_LENGTH('dbo.TODVZ_STOK_KART', 'TERAZI_KODU') IS NOT NULL
  BEGIN
    -- Sınır: etkin düzenlerin en kısa ürün kodu hanesi (düzen tablosu yoksa 040'ın varsayılanı 5 hane)
    EXEC(N'
      DECLARE @HANE INT = 5;
      IF OBJECT_ID(''dbo.TODVZ_TERAZI_BARKOD'', ''U'') IS NOT NULL
        SELECT @HANE = ISNULL(MIN(KOD_HANE), 6) FROM dbo.TODVZ_TERAZI_BARKOD WHERE AKTIF = 1 AND KOD_HANE >= 3;
      DECLARE @SINIR INT = POWER(10, @HANE) - 1;
      DECLARE @SON INT = ISNULL((SELECT MAX(TERAZI_KODU) FROM dbo.TODVZ_STOK_KART), 0);
      ;WITH ADAY AS (
        SELECT STOK_KART_ID, ROW_NUMBER() OVER (ORDER BY STOK_KART_ID) AS SIRA
        FROM dbo.TODVZ_STOK_KART
        WHERE TERAZI_KODU IS NULL AND RTRIM(ISNULL(BIRIM, '''')) IN (''Kg'', ''Gr'', ''KGM'', ''GRM'', ''Kilo'', ''Kilogram'', ''Gram'')
      )
      UPDATE K SET TERAZI_KODU = @SON + A.SIRA
      FROM dbo.TODVZ_STOK_KART K JOIN ADAY A ON A.STOK_KART_ID = K.STOK_KART_ID
      WHERE @SON + A.SIRA <= @SINIR;
      IF @@ROWCOUNT > 0 PRINT ''Var olan Kg / Gr kartlarına terazi kodu verildi.'';');
  END
  ALTER TABLE [dbo].[TODVZ_STOK_KART] ADD [TERAZI_FIYAT_TURU] TINYINT NULL;
  COMMIT;
  PRINT 'TODVZ_STOK_KART tablosuna TERAZI_FIYAT_TURU kolonu eklendi.';
END
GO

IF OBJECT_ID('dbo.TODVZ_STOK_KART', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_STOK_KART', 'TERAZI_FIYATI') IS NULL
BEGIN
  ALTER TABLE [dbo].[TODVZ_STOK_KART] ADD [TERAZI_FIYATI] DECIMAL(18, 4) NULL;
  PRINT 'TODVZ_STOK_KART tablosuna TERAZI_FIYATI kolonu eklendi.';
END
GO

-- Adet değer türü: eski denetim kısıtı ('A', 'F') yerine ('A', 'F', 'N'); 28 öneki boşsa varsayılan adet düzeni
IF OBJECT_ID('dbo.TODVZ_TERAZI_BARKOD', 'U') IS NOT NULL
  AND EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_TODVZ_TERAZI_BARKOD_TUR' AND definition NOT LIKE '%''N''%')
BEGIN
  SET XACT_ABORT ON;
  BEGIN TRAN;
  ALTER TABLE dbo.TODVZ_TERAZI_BARKOD DROP CONSTRAINT CK_TODVZ_TERAZI_BARKOD_TUR;
  ALTER TABLE dbo.TODVZ_TERAZI_BARKOD ADD CONSTRAINT CK_TODVZ_TERAZI_BARKOD_TUR CHECK (DEGER_TURU IN ('A', 'F', 'N'));
  IF NOT EXISTS (SELECT 1 FROM dbo.TODVZ_TERAZI_BARKOD WHERE ONEK = '28')
    EXEC(N'DECLARE @H INT = ISNULL((SELECT MIN(KOD_HANE) FROM dbo.TODVZ_TERAZI_BARKOD WHERE AKTIF = 1 AND KOD_HANE BETWEEN 3 AND 7), 5);
      INSERT INTO dbo.TODVZ_TERAZI_BARKOD (ONEK, KOD_HANE, DEGER_TURU, ONDALIK, AKTIF, ACIKLAMA)
      VALUES (''28'', @H, ''N'', 0, 1, N''Varsayılan: 28 + '' + CAST(@H AS NVARCHAR(2)) + N'' hane ürün kodu + '' + CAST(10 - @H AS NVARCHAR(2)) + N'' hane adet'')');
  COMMIT;
  PRINT 'TODVZ_TERAZI_BARKOD değer türüne adet (N) eklendi.';
END
GO

-- Teraziler (ağ gönderimine hazırlık, K8): ad, marka, model, IP, kapı. Gönderim markanın protokolü / SDK'sı gelince yazılacak.
IF OBJECT_ID('dbo.TODVZ_TERAZI', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.TODVZ_TERAZI (
    TERAZI_ID INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_TODVZ_TERAZI PRIMARY KEY,
    AD NVARCHAR(60) NOT NULL,
    MARKA VARCHAR(20) NOT NULL,
    MODEL NVARCHAR(40) NULL,
    IP VARCHAR(45) NULL,
    KAPI INT NULL,
    AKTIF BIT NOT NULL CONSTRAINT DF_TODVZ_TERAZI_AKTIF DEFAULT 1,
    SON_GONDERIM DATETIME NULL,
    EKLEME_ZAMANI DATETIME NOT NULL CONSTRAINT DF_TODVZ_TERAZI_EKLEME DEFAULT GETDATE()
  );
  PRINT 'TODVZ_TERAZI tablosu kuruldu.';
END
GO

-- Teraziye son aktarılan hâl (S6 "yalnız değişenler"): marka şablonu (dosya biçimi) ve kart başına PLU, ad, fiyat, birim.
-- Dosya indirilince değil, ekranda "teraziye aktarıldı" onaylanınca yazılır (indirme yarıda kalırsa değişenler kaybolmasın).
IF OBJECT_ID('dbo.TODVZ_TERAZI_AKTARIM', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.TODVZ_TERAZI_AKTARIM (
    SABLON VARCHAR(20) NOT NULL,
    STOK_KART_ID INT NOT NULL,
    PLU INT NOT NULL,
    AD NVARCHAR(200) NOT NULL,
    FIYAT DECIMAL(18, 4) NOT NULL,
    BIRIM VARCHAR(20) NOT NULL,
    ZAMAN DATETIME NOT NULL CONSTRAINT DF_TODVZ_TERAZI_AKTARIM_ZAMAN DEFAULT GETDATE(),
    CONSTRAINT PK_TODVZ_TERAZI_AKTARIM PRIMARY KEY (SABLON, STOK_KART_ID)
  );
  PRINT 'TODVZ_TERAZI_AKTARIM tablosu kuruldu.';
END
GO

-- İndirilen dosyanın içeriği (onay bekler): onaylanınca TODVZ_TERAZI_AKTARIM'a geçer; SILINECEK = teraziden kaldırılacak eski PLU
IF OBJECT_ID('dbo.TODVZ_TERAZI_AKTARIM_TASLAK', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.TODVZ_TERAZI_AKTARIM_TASLAK (
    IMZA UNIQUEIDENTIFIER NOT NULL,
    SABLON VARCHAR(20) NOT NULL,
    STOK_KART_ID INT NOT NULL,
    PLU INT NOT NULL,
    AD NVARCHAR(200) NOT NULL,
    FIYAT DECIMAL(18, 4) NULL,
    BIRIM VARCHAR(20) NULL,
    SILINECEK BIT NOT NULL CONSTRAINT DF_TODVZ_TERAZI_AKTARIM_TASLAK_SIL DEFAULT 0,
    ZAMAN DATETIME NOT NULL CONSTRAINT DF_TODVZ_TERAZI_AKTARIM_TASLAK_ZAMAN DEFAULT GETDATE(),
    CONSTRAINT PK_TODVZ_TERAZI_AKTARIM_TASLAK PRIMARY KEY (IMZA, STOK_KART_ID, SILINECEK)
  );
  PRINT 'TODVZ_TERAZI_AKTARIM_TASLAK tablosu kuruldu.';
END
GO
