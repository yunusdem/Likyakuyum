-- Migration 054: "KMV kura dahil" firmada fişe KMV şekli 0 / boş yazılmış satış fişleri (01.12.2026)
--
-- Döviz Fişi ana kaydı, satır ekranı, Hızlı Satış ve mobil onay KMV şeklini kayda göndermiyordu; kayıt fişe 0 yazıyordu (artık firma
-- tanımındakini yazar, utils/kmv.utils.ts). Sağlayıcının e-Döviz belge görünümleri fişteki değeri eski KMV_KURA_DAHIL biti gibi okur:
-- yalnız 1 iken ödenecek tutara KMV eklemez. Bu yüzden "2 - Kura Dahil" firmada fiş 2.560 TL iken e-Döviz belgesi (önizleme ve
-- gönderilecek belge) 2.565,12 TL çıkıyordu (DVS2026000000050).
--
-- Düzeltilen: firma tanımı 2 (kura dahil), fişte 0 / boş, satış, KMV'si olan ve KMV'si ödeme tutarına EKLENMEMİŞ fiş → 1.
-- Dokunulmayanlar (göç 033 ile aynı):
--   - KMV'si ödeme tutarına eklenmiş (gerçekten kurdan hariç tahsil edilmiş) fiş: belge tahsil edilen tutarla kalır;
--   - BİZİM SİSTEMİMİZLE (ICE) GÖNDERİLMİŞ e-Döviz belgesi olan fiş: belge o tutarla gitti, kayıt değişirse bizdeki kopya gönderilenle
--     uyuşmaz.
IF OBJECT_ID('dbo.TODVZ_FIS', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_FIS', 'KMV_UYGULAMA_SEKLI') IS NOT NULL
   AND OBJECT_ID('dbo.TODVZ_FIS_SATIRI', 'U') IS NOT NULL
   AND OBJECT_ID('dbo.TODVZ_TANIM', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_TANIM', 'KMV_UYGULAMA_SEKLI') IS NOT NULL
BEGIN
    DECLARE @gonderimKosulu nvarchar(max) = N'';
    IF OBJECT_ID('dbo.TODVZ_EBELGE_KAYNAK', 'U') IS NOT NULL
        SET @gonderimKosulu = N'
      AND NOT EXISTS (
            SELECT 1 FROM dbo.TODVZ_EBELGE_KAYNAK K
            WHERE K.ANAHTAR LIKE N''99:'' + CAST(F.FIS_ID AS nvarchar(20)) + N'':%''
              AND K.DURUM NOT IN (''GONDERILMEDI'', ''HATA'')
              AND ISNULL(K.HATA, N'''') NOT LIKE N''Eski programla%'')';
    DECLARE @komut nvarchar(max) = N'
    IF (SELECT TOP 1 KMV_UYGULAMA_SEKLI FROM dbo.TODVZ_TANIM) = 2
    UPDATE F
    SET KMV_UYGULAMA_SEKLI = 1
    FROM dbo.TODVZ_FIS F
    CROSS APPLY (
        SELECT SUM(ISNULL(S.KMV, 0)) AS KMV, SUM(ISNULL(S.BMV, 0) + ISNULL(S.KOMISYON, 0)) AS DIGER
        FROM dbo.TODVZ_FIS_SATIRI S WHERE S.FIS_ID = F.FIS_ID
    ) X
    WHERE ISNULL(F.KMV_UYGULAMA_SEKLI, 0) = 0
      AND F.TIP = 1
      AND ISNULL(X.KMV, 0) > 0
      -- ödeme - toplam - (BSMV + komisyon): 0''a yakınsa KMV ödemede yok (kura dahil), KMV''ye yakınsa ödemeye eklenmiş (kurdan hariç)
      AND NOT (
            ABS((ISNULL(F.ODEME_TUTARI, 0) - ISNULL(F.TOPLAM_TUTAR, 0)) - ISNULL(X.DIGER, 0) - X.KMV)
          < ABS((ISNULL(F.ODEME_TUTARI, 0) - ISNULL(F.TOPLAM_TUTAR, 0)) - ISNULL(X.DIGER, 0))
      )' + @gonderimKosulu + N';';
    EXEC sys.sp_executesql @komut;
END;
