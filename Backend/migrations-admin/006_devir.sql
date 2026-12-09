/* LIKYA_ADMIN göçü 006 — Yıl sonu devri (docs/DEVIR_YOL_HARITASI.md). Tekrar çalıştırılabilir yazılır.
   Her satır bir firmanın (eski yıl) yeni yıla devridir: R2026_dvz → R2027_dvz. Yeni yıl ayrı bir ADM_FIRMA kaydıdır (aynı müşteri no, K7);
   eski yıl açık kalır (K2). R + A çifti birlikte devredilir (K8): iki satır, birbirini ES_DEVIR_ID ile gösterir.
   DURUM: CALISIYOR (iş sürüyor) | TAMAM | HATA (yarım kalan iş geri alındı) | GERI_ALINDI (Devri Geri Al, K3).
   Bir firmanın aynı anda tek geçerli devri olur (CALISIYOR / TAMAM); uygulama bunu kilitle denetler.
   GECIS_ZAMANI: yeni yılın başı (01.01 00:00, K23). Bu an geçince pano anahtarı, mobil erişim gibi adres / anahtar kayıtlarının firma bağı
   yeni yıla taşınır (adresler değişmez); taşındığı an GECIS_YAPILDI'ya yazılır. */
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.ADM_DEVIR') IS NULL
BEGIN
  CREATE TABLE dbo.ADM_DEVIR (
    DEVIR_ID          INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_ADM_DEVIR PRIMARY KEY,
    KAYNAK_FIRMA_ID   INT            NOT NULL CONSTRAINT FK_ADM_DEVIR_KAYNAK REFERENCES dbo.ADM_FIRMA (FIRMA_ID),
    HEDEF_FIRMA_ID    INT            NULL     CONSTRAINT FK_ADM_DEVIR_HEDEF REFERENCES dbo.ADM_FIRMA (FIRMA_ID),
    ES_DEVIR_ID       INT            NULL,              -- R + A çiftinde eşin devri
    ESKI_YIL          INT            NOT NULL,
    YENI_YIL          INT            NOT NULL,
    HEDEF_DB_NAME     NVARCHAR(128)  NOT NULL,
    HEDEF_FIRMA_KODU  VARCHAR(20)    NOT NULL,
    KESIM             DATETIME       NOT NULL,          -- bakiyelerin alındığı an (K4)
    GECIS_ZAMANI      DATETIME       NOT NULL,          -- yeni yılın başı (K23)
    GECIS_YAPILDI     DATETIME       NULL,
    DURUM             VARCHAR(12)    NOT NULL CONSTRAINT DF_ADM_DEVIR_DURUM DEFAULT 'CALISIYOR',
    SECENEKLER        NVARCHAR(MAX)  NULL,              -- JSON: seçilen kalemler, maliyet / numaratör yöntemi
    RAPOR             NVARCHAR(MAX)  NULL,              -- JSON: devir raporu (eski kapanış ↔ yeni açılış, K27)
    YEDEK_DOSYASI     NVARCHAR(400)  NULL,              -- devir öncesi eski yılın yedeği (K15)
    YAPAN             NVARCHAR(100)  NULL,              -- 'admin:<kullanıcı adı>' | 'firma:<kullanıcı adı>'
    BASLANGIC         DATETIME       NOT NULL CONSTRAINT DF_ADM_DEVIR_BASLANGIC DEFAULT GETUTCDATE(),
    BITIS             DATETIME       NULL,
    SON_YENILEME      DATETIME       NULL,              -- Devri Yenile (K3, K24)
    HATA              NVARCHAR(2000) NULL,
    GERI_ALMA_YEDEGI  NVARCHAR(400)  NULL,              -- Devri Geri Al öncesi yeni yılın yedeği (K3)
    GERI_ALINDI       DATETIME       NULL,
    SON_SINYAL        DATETIME       NULL,              -- iş sürerken dakikada bir yazılır; eskiyen CALISIYOR kayıt yarım kalmıştır
    CONSTRAINT CK_ADM_DEVIR_DURUM CHECK (DURUM IN ('CALISIYOR','TAMAM','HATA','GERI_ALINDI'))
  );
  CREATE INDEX IX_ADM_DEVIR_KAYNAK ON dbo.ADM_DEVIR (KAYNAK_FIRMA_ID, DURUM);
  CREATE INDEX IX_ADM_DEVIR_HEDEF ON dbo.ADM_DEVIR (HEDEF_FIRMA_ID);
END
GO

-- Sonradan eklenen kolon (bu göçün önceki hâli uygulanmış veritabanları için)
IF OBJECT_ID('dbo.ADM_DEVIR') IS NOT NULL AND COL_LENGTH('dbo.ADM_DEVIR', 'SON_SINYAL') IS NULL
  ALTER TABLE dbo.ADM_DEVIR ADD SON_SINYAL DATETIME NULL;
GO
