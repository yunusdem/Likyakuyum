/* =============================================================================
   LIKYA_ADMIN — Üst çubuğa Stok Kartı / Stok Giriş / Gün Sonu kısayolları
   (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ4, kararlar S19–S21)

   Yeni kodlar:
     ust:stok-karti   (Stok Kartı  → Ticari › Stok Kartları listesi, /ticari/stok-kartlari)
     ust:stok-giris   (Stok Giriş  → Ticari › Stok Giriş Fişi, /ticari/stok-giris-fisi)
     ust:gun-sonu     (Gün Sonu    → Ticari Gün Sonu Raporu, /ticari/gun-sonu)

   Yönetim panelinde "Üst Kısayol Çubuğu" altında her biri ayrı açılıp kapanır. Düğme ancak kısayol kodu firmaya açıksa ve
   sayfa kullanıcının menü yetkisinde (Ticari ya da Restorant menüsündeki maddesi) açıksa görünür.

   Modül ayarı yapılmış firmaların listesinde bu kodlar olmadığı için deploy sonrası düğmeler görünmezdi. Bu betik:
     1) ADM_MODUL'e kayıtları ekler (panel sekmesi açılınca katalog zaten eşitlenir, sıra / başlık orada düzelir)
     2) İçeriği yüklenmiş Ticari, Restorant (adisyon) ve Ticari + Restorant paketlerine ekler (Kuyum'da panelden açılır)
     3) Modül ayarı yapılmış firmalarda, firma Ticari / Restorant lisanslıysa (ya da ürünsüz ve Vezne menüsü kapalıysa) ve
        hedef sayfanın Ticari ya da Restorant menüsündeki maddesi AÇIKSA kısayolu açar. Üst kısayol çubuğunu hiç
        kullanmayan (açık ust:… kodu olmayan) firmaya dokunmaz.

   Kurulum: sunucuda SSMS'te, deploy ile birlikte bir kez. Tekrar çalıştırılabilir; ikinci çalıştırmada panelden
   kapatılmış kodları yeniden AÇMAZ (yalnız eksik satır ekler).
   ============================================================================= */

USE [LIKYA_ADMIN];
GO

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

-- 1) Katalog
DECLARE @k TABLE (KOD varchar(200), BASLIK nvarchar(200));
INSERT @k VALUES
  ('ust:stok-karti', N'Stok Kartı'),
  ('ust:stok-giris', N'Stok Giriş'),
  ('ust:gun-sonu', N'Gün Sonu');

INSERT INTO dbo.ADM_MODUL (MODUL_KODU, UST_KODU, BASLIK, TUR, SIRA)
SELECT k.KOD, 'ust', k.BASLIK, 'UST_KISAYOL', (SELECT ISNULL(MAX(SIRA), 0) FROM dbo.ADM_MODUL) + ROW_NUMBER() OVER (ORDER BY k.KOD)
FROM @k k
WHERE NOT EXISTS (SELECT 1 FROM dbo.ADM_MODUL m WHERE m.MODUL_KODU = k.KOD);
GO

-- 2) Ürün paketleri (tablolar yoksa atlanır; içeriği henüz yüklenmemiş paketi panel menüden doldurur)
IF OBJECT_ID('dbo.ADM_PAKET_MODUL') IS NOT NULL
BEGIN
  INSERT INTO dbo.ADM_PAKET_MODUL (PAKET_KODU, MODUL_KODU)
  SELECT p.PAKET_KODU, k.MODUL_KODU
  FROM dbo.ADM_PAKET p
  CROSS JOIN (VALUES ('ust'), ('ust:stok-karti'), ('ust:stok-giris'), ('ust:gun-sonu')) AS k (MODUL_KODU)
  WHERE p.PAKET_KODU IN ('ticari', 'adisyon', 'ticari_restorant')
    AND p.ILK_ICERIK = 1
    AND NOT EXISTS (SELECT 1 FROM dbo.ADM_PAKET_MODUL x WHERE x.PAKET_KODU = p.PAKET_KODU AND x.MODUL_KODU = k.MODUL_KODU);
END
GO

-- 3) Modül ayarı yapılmış firmalar
DECLARE @eslesme TABLE (YENI varchar(200), KAYNAK varchar(200));
INSERT @eslesme VALUES
  ('ust:stok-karti', 'ticari:ticari/stok-kartlari'),
  ('ust:stok-karti', 'adisyon:ticari/stok-kartlari'),
  ('ust:stok-giris', 'ticari:ticari/stok-giris-fisi'),
  ('ust:stok-giris', 'adisyon:ticari/stok-giris-fisi'),
  ('ust:gun-sonu', 'ticari:ticari/gun-sonu'),
  ('ust:gun-sonu', 'adisyon:ticari/gun-sonu');

-- Üst çubuğu kullanan (açık ust:… kodu olan) firmalardan: ürünsüz (eski usul elle ayar) ve kuyum / döviz firması değil
-- (Vezne menüsü kapalı) ya da Ticari / Restorant lisanslı (ADM_LISANS.URUNLER virgüllü liste; kolon yoksa ürünlü firma yoktur)
IF OBJECT_ID('tempdb..#hedef') IS NOT NULL DROP TABLE #hedef;
CREATE TABLE #hedef (FIRMA_ID int PRIMARY KEY);
INSERT #hedef (FIRMA_ID)
SELECT DISTINCT f.FIRMA_ID
FROM dbo.ADM_FIRMA_MODUL f
WHERE f.MODUL_KODU LIKE 'ust:%' AND f.ACIK = 1
  AND NOT EXISTS (SELECT 1 FROM dbo.ADM_FIRMA_MODUL v WHERE v.FIRMA_ID = f.FIRMA_ID AND v.MODUL_KODU = 'vezne' AND v.ACIK = 1);

IF COL_LENGTH('dbo.ADM_LISANS', 'URUNLER') IS NOT NULL
  EXEC sp_executesql N'
    -- Ürünlü firmada Vezne menüsü değil lisanstaki ürün belirler
    DELETE h FROM #hedef h
    WHERE EXISTS (SELECT 1 FROM dbo.ADM_LISANS l WHERE l.FIRMA_ID = h.FIRMA_ID AND l.AKTIF = 1 AND ISNULL(l.URUNLER, '''') <> '''');
    INSERT #hedef (FIRMA_ID)
    SELECT DISTINCT f.FIRMA_ID
    FROM dbo.ADM_FIRMA_MODUL f
    JOIN dbo.ADM_LISANS l ON l.FIRMA_ID = f.FIRMA_ID AND l.AKTIF = 1
    WHERE f.MODUL_KODU LIKE ''ust:%'' AND f.ACIK = 1
      AND ('','' + REPLACE(ISNULL(l.URUNLER, ''''), '' '', '''') + '','' LIKE ''%,ticari,%''
        OR '','' + REPLACE(ISNULL(l.URUNLER, ''''), '' '', '''') + '','' LIKE ''%,adisyon,%''
        OR '','' + REPLACE(ISNULL(l.URUNLER, ''''), '' '', '''') + '','' LIKE ''%,ticari[_]restorant,%'')
      AND NOT EXISTS (SELECT 1 FROM #hedef x WHERE x.FIRMA_ID = f.FIRMA_ID);';

INSERT INTO dbo.ADM_FIRMA_MODUL (FIRMA_ID, MODUL_KODU, ACIK)
SELECT DISTINCT h.FIRMA_ID, e.YENI, 1
FROM #hedef h
JOIN @eslesme e ON EXISTS (SELECT 1 FROM dbo.ADM_FIRMA_MODUL p WHERE p.FIRMA_ID = h.FIRMA_ID AND p.MODUL_KODU = e.KAYNAK AND p.ACIK = 1)
WHERE NOT EXISTS (SELECT 1 FROM dbo.ADM_FIRMA_MODUL x WHERE x.FIRMA_ID = h.FIRMA_ID AND x.MODUL_KODU = e.YENI);

-- Grup kapalıysa ağaç kuralı (modulAgaci.ts) çocukları da kapalı sayar: kısayol açılan firmada grubu aç
UPDATE g SET ACIK = 1, DEGISTIRME_TARIHI = GETDATE()
FROM dbo.ADM_FIRMA_MODUL g
WHERE g.MODUL_KODU = 'ust' AND g.ACIK = 0
  AND EXISTS (SELECT 1 FROM dbo.ADM_FIRMA_MODUL p WHERE p.FIRMA_ID = g.FIRMA_ID AND p.ACIK = 1
              AND p.MODUL_KODU IN ('ust:stok-karti', 'ust:stok-giris', 'ust:gun-sonu'));

INSERT INTO dbo.ADM_FIRMA_MODUL (FIRMA_ID, MODUL_KODU, ACIK)
SELECT DISTINCT p.FIRMA_ID, 'ust', 1
FROM dbo.ADM_FIRMA_MODUL p
WHERE p.MODUL_KODU IN ('ust:stok-karti', 'ust:stok-giris', 'ust:gun-sonu') AND p.ACIK = 1
  AND NOT EXISTS (SELECT 1 FROM dbo.ADM_FIRMA_MODUL x WHERE x.FIRMA_ID = p.FIRMA_ID AND x.MODUL_KODU = 'ust');
GO

-- Kontrol
SELECT MODUL_KODU, BASLIK, TUR FROM dbo.ADM_MODUL WHERE MODUL_KODU IN ('ust:stok-karti', 'ust:stok-giris', 'ust:gun-sonu');
SELECT MODUL_KODU, COUNT(*) AS ACIK_FIRMA
FROM dbo.ADM_FIRMA_MODUL
WHERE ACIK = 1 AND MODUL_KODU IN ('ust:stok-karti', 'ust:stok-giris', 'ust:gun-sonu')
GROUP BY MODUL_KODU;
GO
