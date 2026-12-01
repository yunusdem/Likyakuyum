-- Migration 055: Restoran düzeni (docs/TICARI_ADISYON_YOL_HARITASI.md §15, 01.12.2026)
--
--   TODVZ_STOK_KART (RD20–RD23): ürünün masadaki fiyatı ve porsiyon ölçüsü kartın kendisinde
--     MASADA_SATILIR    1 = masa menüsünde (kasa, garson, misafir, QR menü) görünür; boş / 0 görünmez
--     MASA_FIYAT_TURU   1 doğrudan fiyat, 2 satış (kasa) fiyatı + %, 3 satış fiyatı + TL (2 / 3 kasa fiyatına bağlı: o değişince masa fiyatı da değişir)
--     MASA_FIYAT_DEGERI doğrudan fiyat (KDV dahil, porsiyon başına) / yüzde / TL
--     PORSIYON_OLCU     1 gram (Kg / Gr kart), 2 adet
--     PORSIYON_MIKTARI  1 porsiyonun kartın birimindeki miktarı: Kg kartında 0,25; Gr kartında 250; Adet kartında 1 porsiyon = N adet
--   TODVZ_ADISYON_MASA (RD17): PLAN_X, PLAN_Y — masa planındaki yer (piksel; boşsa sıraya göre kendiliğinden)
--
--   Aktarım (bir kez; TODVZ_ADISYON_AYAR 'GOC_055_AKTARIM' işaretiyle, Adisyon tabloları olan veritabanında):
--     1) Tek porsiyon tanımlı ve fiyatlı ürün (tartılı ürünün restoran porsiyonu; adetli üründe çarpanı 1 olan sabit fiyat) kartın masa
--        fiyatına "doğrudan fiyat" olarak taşınır, porsiyon satırı silinir (RD25). Adisyon kalemleri porsiyon satırına bağlı değildir.
--     2) Bugün masada görünen ürünler "Masada satılır" olur (RD23, hiçbir ürün kaybolmaz): etkin; tartılıda restoran fiyatı var,
--        adetlide satış fiyatı ya da porsiyon fiyatı var.
--     3) Fiyatı kartın satış fiyatından gelen adetli ürün: masa fiyatı = satış fiyatı + 0 TL (bağlı), 1 porsiyon = 1 adet.
--   Bölgeye bağlı fiyat listesi (TODVZ_ADISYON_BOLGE.FIYAT_LISTESI_ID) silinmez, kullanımdan kalkar (RD24).
IF OBJECT_ID('dbo.TODVZ_STOK_KART', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_STOK_KART', 'MASADA_SATILIR') IS NULL
  ALTER TABLE dbo.TODVZ_STOK_KART ADD MASADA_SATILIR BIT NULL;
IF OBJECT_ID('dbo.TODVZ_STOK_KART', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_STOK_KART', 'MASA_FIYAT_TURU') IS NULL
  ALTER TABLE dbo.TODVZ_STOK_KART ADD MASA_FIYAT_TURU TINYINT NULL;
IF OBJECT_ID('dbo.TODVZ_STOK_KART', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_STOK_KART', 'MASA_FIYAT_DEGERI') IS NULL
  ALTER TABLE dbo.TODVZ_STOK_KART ADD MASA_FIYAT_DEGERI DECIMAL(18,4) NULL;
IF OBJECT_ID('dbo.TODVZ_STOK_KART', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_STOK_KART', 'PORSIYON_OLCU') IS NULL
  ALTER TABLE dbo.TODVZ_STOK_KART ADD PORSIYON_OLCU TINYINT NULL;
IF OBJECT_ID('dbo.TODVZ_STOK_KART', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_STOK_KART', 'PORSIYON_MIKTARI') IS NULL
  ALTER TABLE dbo.TODVZ_STOK_KART ADD PORSIYON_MIKTARI DECIMAL(18,4) NULL;
GO

IF OBJECT_ID('dbo.TODVZ_ADISYON_MASA', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_ADISYON_MASA', 'PLAN_X') IS NULL
  ALTER TABLE dbo.TODVZ_ADISYON_MASA ADD PLAN_X INT NULL, PLAN_Y INT NULL;
GO

IF OBJECT_ID('dbo.TODVZ_ADISYON_AYAR', 'U') IS NOT NULL AND OBJECT_ID('dbo.TODVZ_ADISYON_PORSIYON', 'U') IS NOT NULL
   AND OBJECT_ID('dbo.TODVZ_STOK_KART', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_STOK_KART', 'MASADA_SATILIR') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_ADISYON_AYAR WHERE ANAHTAR = 'GOC_055_AKTARIM')
BEGIN
  SET XACT_ABORT ON;
  BEGIN TRAN;
  -- Kolonlar aynı batch'te eklenmiş olabilir: güncellemeler dinamik SQL ile (derleme anında kolon aranmasın)
  EXEC (N'
    ;WITH TEK AS (SELECT STOK_KART_ID, MAX(PORSIYON_ID) AS PID FROM dbo.TODVZ_ADISYON_PORSIYON GROUP BY STOK_KART_ID HAVING COUNT(*) = 1)
    UPDATE K SET
      MASA_FIYAT_TURU = 1, MASA_FIYAT_DEGERI = P.FIYAT,
      PORSIYON_OLCU = CASE WHEN UPPER(RTRIM(ISNULL(K.BIRIM, ''''))) IN (''KG'', ''GR'') THEN 1 ELSE 2 END,
      PORSIYON_MIKTARI = CASE WHEN UPPER(RTRIM(ISNULL(K.BIRIM, ''''))) IN (''KG'', ''GR'') THEN P.CARPAN ELSE 1 END
    FROM dbo.TODVZ_STOK_KART K JOIN TEK T ON T.STOK_KART_ID = K.STOK_KART_ID JOIN dbo.TODVZ_ADISYON_PORSIYON P ON P.PORSIYON_ID = T.PID
    WHERE K.MASA_FIYAT_TURU IS NULL AND ISNULL(P.FIYAT, 0) > 0 AND P.CARPAN > 0
      AND (UPPER(RTRIM(ISNULL(K.BIRIM, ''''))) IN (''KG'', ''GR'') OR P.CARPAN = 1);

    DELETE P FROM dbo.TODVZ_ADISYON_PORSIYON P JOIN dbo.TODVZ_STOK_KART K ON K.STOK_KART_ID = P.STOK_KART_ID
    WHERE K.MASA_FIYAT_TURU = 1 AND K.MASA_FIYAT_DEGERI = P.FIYAT
      AND (SELECT COUNT(*) FROM dbo.TODVZ_ADISYON_PORSIYON P2 WHERE P2.STOK_KART_ID = P.STOK_KART_ID) = 1;

    UPDATE K SET MASADA_SATILIR = 1 FROM dbo.TODVZ_STOK_KART K
    WHERE K.MASADA_SATILIR IS NULL AND K.AKTIF = 1 AND (
      (UPPER(RTRIM(ISNULL(K.BIRIM, ''''))) IN (''KG'', ''GR'')
        AND (K.MASA_FIYAT_TURU IS NOT NULL OR EXISTS (SELECT 1 FROM dbo.TODVZ_ADISYON_PORSIYON P WHERE P.STOK_KART_ID = K.STOK_KART_ID AND ISNULL(P.FIYAT, 0) > 0)))
      OR (UPPER(RTRIM(ISNULL(K.BIRIM, ''''))) NOT IN (''KG'', ''GR'')
        AND (ISNULL(K.SATIS_FIYATI, 0) > 0 OR K.MASA_FIYAT_TURU IS NOT NULL OR EXISTS (SELECT 1 FROM dbo.TODVZ_ADISYON_PORSIYON P WHERE P.STOK_KART_ID = K.STOK_KART_ID))));

    UPDATE K SET MASA_FIYAT_TURU = 3, MASA_FIYAT_DEGERI = 0, PORSIYON_OLCU = 2, PORSIYON_MIKTARI = 1 FROM dbo.TODVZ_STOK_KART K
    WHERE K.MASADA_SATILIR = 1 AND K.MASA_FIYAT_TURU IS NULL AND UPPER(RTRIM(ISNULL(K.BIRIM, ''''))) NOT IN (''KG'', ''GR'')
      AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_ADISYON_PORSIYON P WHERE P.STOK_KART_ID = K.STOK_KART_ID);
  ');
  INSERT INTO dbo.TODVZ_ADISYON_AYAR (ANAHTAR, DEGER) VALUES ('GOC_055_AKTARIM', CONVERT(varchar(19), GETDATE(), 120));
  COMMIT;
END
GO
