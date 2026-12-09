-- ====================================================================================
-- Migration: 058_kullanici_tema_secimi.sql
-- Tanım: Her kullanıcının Header > Hızlı Tema Seçimi üzerinden seçtiği temayı
--        kullanıcıya özel olarak veritabanında saklamak için TEMA_ID kolonu.
-- ====================================================================================

IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'TEMA_ID') IS NULL
BEGIN
    ALTER TABLE dbo.TODVZ_KULLANICI ADD [TEMA_ID] VARCHAR(50) NULL;
END;
GO
