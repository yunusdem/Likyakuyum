-- ====================================================================================
-- Migration: 061_cari_milyem_ayarlari.sql
-- Tanım: Cari kartlara ürün bazlı Alış / Satış Milyem ve İşçilik Milyemi tanımlama
--        kolonları (MILYEM, ISCILIK_MILYEM, MILYEM_AYARLARI) ve kayıt prosedürü
--        (SODVZ_CARI_MILYEM_KAYDET).
-- ====================================================================================

IF COL_LENGTH('dbo.TODVZ_CARI_KART', 'MILYEM') IS NULL
    ALTER TABLE [dbo].[TODVZ_CARI_KART] ADD [MILYEM] FLOAT NULL;
GO

IF COL_LENGTH('dbo.TODVZ_CARI_KART', 'ISCILIK_MILYEM') IS NULL
    ALTER TABLE [dbo].[TODVZ_CARI_KART] ADD [ISCILIK_MILYEM] FLOAT NULL;
GO

IF COL_LENGTH('dbo.TODVZ_CARI_KART', 'MILYEM_AYARLARI') IS NULL
    ALTER TABLE [dbo].[TODVZ_CARI_KART] ADD [MILYEM_AYARLARI] NVARCHAR(MAX) NULL;
GO

CREATE OR ALTER PROCEDURE [dbo].[SODVZ_CARI_MILYEM_KAYDET]
    @CARI_KART_ID INT,
    @MILYEM FLOAT = NULL,
    @ISCILIK_MILYEM FLOAT = NULL,
    @MILYEM_AYARLARI NVARCHAR(MAX) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    UPDATE [dbo].[TODVZ_CARI_KART]
    SET
        [MILYEM] = @MILYEM,
        [ISCILIK_MILYEM] = @ISCILIK_MILYEM,
        [MILYEM_AYARLARI] = @MILYEM_AYARLARI
    WHERE [CARI_KART_ID] = @CARI_KART_ID;
END;
GO
