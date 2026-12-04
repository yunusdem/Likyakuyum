-- Migration 057: Cari kart / döviz fişinde il yerine plaka, uyrukta serbest bölge yazılmış kayıtlar (04.12.2026)
--
-- Cari Kart, il listesinde adıyla bulamadığı ilde ("Istanbul" ile "İSTANBUL" eşleşmiyordu) plakayı kayıt numarası diye IL_ID'ye
-- yazıyordu; şablon veritabanlarında 34 numaralı satır TAVAS vergi dairesi → e-Döviz belgesinde "BEYKOZ/ TAVAS". Ülke / uyruk
-- Türkiye seçilince kodu TR olan ilk satır yazılıyordu; ada göre sıralı listede o "Ahl Serbest Bölge" → belgede "Uyruk : Ahl
-- Serbest Bölge" (DVS2026000000095). Kod düzeltildi (src/utils/ilUlkeEslesme.ts, CariCardRegistrationPage, DovizFisiPage,
-- cariSql / dovizFisSql il-ilçe tür denetimi); bu göç bozulmuş kayıtları onarır. Eski programın verisinde bu iz yok.
--
-- İl: IL_ID bir il (TUR=3) satırı değil, 1..81 arasında ve kaydın ülkesi boş ya da TR kodluysa değer plakadır → o plakanın il
--   satırı (adı eşleşen, yoksa KOD'u plaka olan TUR=3 satırı); listede hiç yoksa il satırı eklenir (Cari Kart da adla ekler).
-- Uyruk: TR kodlu ama Türkiye olmayan satır (serbest bölge) uyruk olamaz → Türkiye. Ülke de aynı satırsa (hata ikisini birlikte
--   yazar) o da Türkiye; ülke tek başına serbest bölgeyse dokunulmaz (serbest bölgedeki firma olabilir).
-- Dokunulmayan: e-Döviz belgesi gönderilmiş ya da gönderimi süren döviz fişi; belge o bilgiyle gitti, kayıt değişirse bizdeki kopya
--   gönderilenle uyuşmaz.
IF OBJECT_ID('dbo.TODVZ_TABLO_MADDESI', 'U') IS NOT NULL AND OBJECT_ID('dbo.TODVZ_ULKE', 'U') IS NOT NULL
   AND OBJECT_ID('dbo.TODVZ_CARI_KART', 'U') IS NOT NULL AND OBJECT_ID('dbo.TODVZ_FIS', 'U') IS NOT NULL
BEGIN
    -- Kodu TR olan ülke satırları (Türkiye + serbest bölgeler) ve içlerinden Türkiye
    CREATE TABLE #trUlke (ULKE_ID int NOT NULL PRIMARY KEY);
    INSERT INTO #trUlke (ULKE_ID)
    SELECT ULKE_ID FROM dbo.TODVZ_ULKE WHERE UPPER(LTRIM(RTRIM(ISNULL(KOD, '')))) = 'TR';

    DECLARE @TR int = (
        SELECT TOP 1 U.ULKE_ID FROM dbo.TODVZ_ULKE U
        WHERE U.ULKE_ID IN (SELECT ULKE_ID FROM #trUlke)
          AND REPLACE(CAST(LTRIM(RTRIM(U.AD)) AS nvarchar(200)), N' ', N'') COLLATE Latin1_General_CI_AI
              IN (N'TURKIYE', N'TURKEY', N'TURKIYECUMHURIYETI')
        ORDER BY U.ULKE_ID);

    -- Plaka → il adı (karşılaştırma Türkçe harf ve büyük/küçük harf farkı olmadan, boşluklar atılarak yapılır)
    DECLARE @il TABLE (PLAKA int NOT NULL PRIMARY KEY, AD nvarchar(30) NOT NULL);
    INSERT INTO @il (PLAKA, AD) VALUES
        (1, N'ADANA'), (2, N'ADIYAMAN'), (3, N'AFYONKARAHİSAR'), (4, N'AĞRI'), (5, N'AMASYA'), (6, N'ANKARA'), (7, N'ANTALYA'),
        (8, N'ARTVİN'), (9, N'AYDIN'), (10, N'BALIKESİR'), (11, N'BİLECİK'), (12, N'BİNGÖL'), (13, N'BİTLİS'), (14, N'BOLU'),
        (15, N'BURDUR'), (16, N'BURSA'), (17, N'ÇANAKKALE'), (18, N'ÇANKIRI'), (19, N'ÇORUM'), (20, N'DENİZLİ'),
        (21, N'DİYARBAKIR'), (22, N'EDİRNE'), (23, N'ELAZIĞ'), (24, N'ERZİNCAN'), (25, N'ERZURUM'), (26, N'ESKİŞEHİR'),
        (27, N'GAZİANTEP'), (28, N'GİRESUN'), (29, N'GÜMÜŞHANE'), (30, N'HAKKARİ'), (31, N'HATAY'), (32, N'ISPARTA'),
        (33, N'MERSİN'), (34, N'İSTANBUL'), (35, N'İZMİR'), (36, N'KARS'), (37, N'KASTAMONU'), (38, N'KAYSERİ'),
        (39, N'KIRKLARELİ'), (40, N'KIRŞEHİR'), (41, N'KOCAELİ'), (42, N'KONYA'), (43, N'KÜTAHYA'), (44, N'MALATYA'),
        (45, N'MANİSA'), (46, N'KAHRAMANMARAŞ'), (47, N'MARDİN'), (48, N'MUĞLA'), (49, N'MUŞ'), (50, N'NEVŞEHİR'),
        (51, N'NİĞDE'), (52, N'ORDU'), (53, N'RİZE'), (54, N'SAKARYA'), (55, N'SAMSUN'), (56, N'SİİRT'), (57, N'SİNOP'),
        (58, N'SİVAS'), (59, N'TEKİRDAĞ'), (60, N'TOKAT'), (61, N'TRABZON'), (62, N'TUNCELİ'), (63, N'ŞANLIURFA'),
        (64, N'UŞAK'), (65, N'VAN'), (66, N'YOZGAT'), (67, N'ZONGULDAK'), (68, N'AKSARAY'), (69, N'BAYBURT'), (70, N'KARAMAN'),
        (71, N'KIRIKKALE'), (72, N'BATMAN'), (73, N'ŞIRNAK'), (74, N'BARTIN'), (75, N'ARDAHAN'), (76, N'IĞDIR'),
        (77, N'YALOVA'), (78, N'KARABÜK'), (79, N'KİLİS'), (80, N'OSMANİYE'), (81, N'DÜZCE');

    -- Onarılacak döviz fişleri; e-Döviz belgesi gönderilmiş / gönderimi sürenler aşağıda çıkarılır
    CREATE TABLE #fis (FIS_ID int NOT NULL PRIMARY KEY);
    INSERT INTO #fis (FIS_ID)
    SELECT F.FIS_ID FROM dbo.TODVZ_FIS F
    WHERE (F.IL_ID BETWEEN 1 AND 81
           AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_TABLO_MADDESI T WHERE T.TABLO_MADDESI_ID = F.IL_ID AND T.TUR = 3)
           AND (F.ULKE_ID IS NULL OR F.ULKE_ID IN (SELECT ULKE_ID FROM #trUlke)))
       OR (@TR IS NOT NULL AND F.UYRUK_ID IN (SELECT ULKE_ID FROM #trUlke) AND F.UYRUK_ID <> @TR);

    IF OBJECT_ID('dbo.TODVZ_EBELGE_KAYNAK', 'U') IS NOT NULL
       AND COL_LENGTH('dbo.TODVZ_EBELGE_KAYNAK', 'ANAHTAR') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_EBELGE_KAYNAK', 'DURUM') IS NOT NULL
        EXEC sys.sp_executesql N'
        DELETE A FROM #fis A
        WHERE EXISTS (SELECT 1 FROM dbo.TODVZ_EBELGE_KAYNAK K
                      WHERE K.ANAHTAR LIKE N''99:'' + CAST(A.FIS_ID AS nvarchar(20)) + N'':%''
                        AND ISNULL(K.DURUM, '''') NOT IN (''GONDERILMEDI'', ''HATA''))';

    IF OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN', 'U') IS NOT NULL
       AND COL_LENGTH('dbo.TODVZ_EBELGE_GIDEN', 'KAYNAK_FIS_ID') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_EBELGE_GIDEN', 'GONDERIM_DURUMU') IS NOT NULL
       AND COL_LENGTH('dbo.TODVZ_EBELGE_GIDEN', 'BELGE_NO') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_FIS', 'BELGE_NO') IS NOT NULL
        EXEC sys.sp_executesql N'
        DELETE A FROM #fis A
        WHERE EXISTS (SELECT 1 FROM dbo.TODVZ_EBELGE_GIDEN G
                      WHERE G.KAYNAK_FIS_ID LIKE N''99:'' + CAST(A.FIS_ID AS nvarchar(20)) + N'':%''
                        AND ISNULL(G.GONDERIM_DURUMU, '''') <> ''HATA'')
           OR EXISTS (SELECT 1 FROM dbo.TODVZ_FIS F
                      JOIN dbo.TODVZ_EBELGE_GIDEN G ON G.BELGE_NO = RTRIM(F.BELGE_NO)
                      WHERE F.FIS_ID = A.FIS_ID AND NULLIF(RTRIM(F.BELGE_NO), '''') IS NOT NULL
                        AND ISNULL(G.GONDERIM_DURUMU, '''') <> ''HATA'')';

    -- 1. İl: plaka yazılmış kayıtlar (ülke değişmeden önce, TR kodlu ülkeye bakarak)
    CREATE TABLE #ilAday (TABLO char(1) NOT NULL, ID int NOT NULL, PLAKA int NOT NULL);
    INSERT INTO #ilAday (TABLO, ID, PLAKA)
    SELECT 'C', C.CARI_KART_ID, C.IL_ID FROM dbo.TODVZ_CARI_KART C
    WHERE C.IL_ID BETWEEN 1 AND 81
      AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_TABLO_MADDESI T WHERE T.TABLO_MADDESI_ID = C.IL_ID AND T.TUR = 3)
      AND (C.ULKE_ID IS NULL OR C.ULKE_ID IN (SELECT ULKE_ID FROM #trUlke));
    INSERT INTO #ilAday (TABLO, ID, PLAKA)
    SELECT 'F', F.FIS_ID, F.IL_ID FROM dbo.TODVZ_FIS F
    JOIN #fis A ON A.FIS_ID = F.FIS_ID
    WHERE F.IL_ID BETWEEN 1 AND 81
      AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_TABLO_MADDESI T WHERE T.TABLO_MADDESI_ID = F.IL_ID AND T.TUR = 3)
      AND (F.ULKE_ID IS NULL OR F.ULKE_ID IN (SELECT ULKE_ID FROM #trUlke));

    CREATE TABLE #hedef (PLAKA int NOT NULL PRIMARY KEY, IL_ID int NULL);
    INSERT INTO #hedef (PLAKA) SELECT DISTINCT PLAKA FROM #ilAday;

    -- Adı eşleşen il satırı önce, yoksa KOD'u plaka olan
    UPDATE H SET IL_ID = (
        SELECT TOP 1 T.TABLO_MADDESI_ID FROM dbo.TODVZ_TABLO_MADDESI T
        WHERE T.TUR = 3
          AND (REPLACE(CAST(LTRIM(RTRIM(T.AD)) AS nvarchar(200)), N' ', N'') COLLATE Latin1_General_CI_AI = I.AD COLLATE Latin1_General_CI_AI
               OR TRY_CAST(LTRIM(RTRIM(T.KOD)) AS int) = H.PLAKA)
        ORDER BY CASE WHEN REPLACE(CAST(LTRIM(RTRIM(T.AD)) AS nvarchar(200)), N' ', N'') COLLATE Latin1_General_CI_AI
                           = I.AD COLLATE Latin1_General_CI_AI THEN 0 ELSE 1 END,
                 T.TABLO_MADDESI_ID)
    FROM #hedef H JOIN @il I ON I.PLAKA = H.PLAKA;

    -- Listede olmayan il eklenir (Cari Kart da kayıtta il adından ekler)
    INSERT INTO dbo.TODVZ_TABLO_MADDESI (TUR, KOD, AD)
    SELECT 3, RIGHT('0' + CAST(H.PLAKA AS varchar(2)), 2), I.AD
    FROM #hedef H JOIN @il I ON I.PLAKA = H.PLAKA
    WHERE H.IL_ID IS NULL;

    UPDATE H SET IL_ID = (
        SELECT TOP 1 T.TABLO_MADDESI_ID FROM dbo.TODVZ_TABLO_MADDESI T
        WHERE T.TUR = 3
          AND REPLACE(CAST(LTRIM(RTRIM(T.AD)) AS nvarchar(200)), N' ', N'') COLLATE Latin1_General_CI_AI = I.AD COLLATE Latin1_General_CI_AI
        ORDER BY T.TABLO_MADDESI_ID)
    FROM #hedef H JOIN @il I ON I.PLAKA = H.PLAKA
    WHERE H.IL_ID IS NULL;

    UPDATE C SET IL_ID = H.IL_ID
    FROM dbo.TODVZ_CARI_KART C
    JOIN #ilAday A ON A.TABLO = 'C' AND A.ID = C.CARI_KART_ID
    JOIN #hedef H ON H.PLAKA = A.PLAKA
    WHERE H.IL_ID IS NOT NULL;

    UPDATE F SET IL_ID = H.IL_ID
    FROM dbo.TODVZ_FIS F
    JOIN #ilAday A ON A.TABLO = 'F' AND A.ID = F.FIS_ID
    JOIN #hedef H ON H.PLAKA = A.PLAKA
    WHERE H.IL_ID IS NOT NULL;

    -- 2. Uyruk (ve aynı satırı taşıyan ülke): serbest bölge → Türkiye
    IF @TR IS NOT NULL
    BEGIN
        UPDATE C SET
            ULKE_ID = CASE WHEN C.ULKE_ID = C.UYRUK_ID THEN @TR ELSE C.ULKE_ID END,
            UYRUK_ID = @TR
        FROM dbo.TODVZ_CARI_KART C
        WHERE C.UYRUK_ID IN (SELECT ULKE_ID FROM #trUlke) AND C.UYRUK_ID <> @TR;

        UPDATE F SET
            ULKE_ID = CASE WHEN F.ULKE_ID = F.UYRUK_ID THEN @TR ELSE F.ULKE_ID END,
            UYRUK_ID = @TR
        FROM dbo.TODVZ_FIS F
        JOIN #fis A ON A.FIS_ID = F.FIS_ID
        WHERE F.UYRUK_ID IN (SELECT ULKE_ID FROM #trUlke) AND F.UYRUK_ID <> @TR;
    END;

    DROP TABLE #hedef;
    DROP TABLE #ilAday;
    DROP TABLE #fis;
    DROP TABLE #trUlke;
END;
