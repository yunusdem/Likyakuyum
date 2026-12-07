/* LIKYA_ADMIN göçü 004 — Admin paneli "Şifreler" bölümü: kullanıcı şifrelerinin çözülebilir saklanması
   (docs/KAYNAK_ALTIN_SIFRELER_YOL_HARITASI.md K8–K10). Tekrar çalıştırılabilir yazılır.
   Şifre AES-256-GCM ile şifreli durur (anahtar sunucudaki ADMIN_DB_ENC_KEY'den türetilir); veritabanı tek başına ele
   geçse şifreler okunamaz. Giriş hâlâ SIFRE_HASH / SIFRE_OZET ile doğrulanır; bu tablo yalnız admin panelinde gösterim içindir.
   Kayıt; başarılı girişte, şifre değişiminde, sıfırlamada ve hesap açılışında yazılır. */
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.ADM_SIFRE_KASASI') IS NULL
BEGIN
  CREATE TABLE dbo.ADM_SIFRE_KASASI (
    TUR        VARCHAR(10)   NOT NULL,  -- FIRMA (ADM_KULLANICI) | MOBIL (ADM_MOBIL_KULLANICI) | DESTEK (ADM_DESTEK_PERSONEL)
    KAYIT_ID   INT           NOT NULL,  -- KULLANICI_ID | MOBIL_KULLANICI_ID | PERSONEL_ID
    SIFRE_ENC  VARCHAR(1000) NOT NULL,  -- v1:<iv>:<etiket>:<şifreli metin>
    KAYNAK     VARCHAR(20)   NOT NULL,  -- GIRIS | DEGISTIRME | SIFIRLAMA | OLUSTURMA | FIRMA_DB
    GUNCELLEME DATETIME      NOT NULL CONSTRAINT DF_ADM_SIFRE_KASASI_GUNCELLEME DEFAULT GETDATE(),
    CONSTRAINT PK_ADM_SIFRE_KASASI PRIMARY KEY (TUR, KAYIT_ID),
    CONSTRAINT CK_ADM_SIFRE_KASASI_TUR CHECK (TUR IN ('FIRMA','MOBIL','DESTEK'))
  );
END
GO
