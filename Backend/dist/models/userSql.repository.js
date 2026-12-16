import sql from "mssql";
import { kurYetkisiKoda, kurYetkisiKoddan, milyemYetkisiKoda, milyemYetkisiKoddan, menuDegeriYaz } from "../services/yetki/kullaniciYetkiKural.js";
import { getDbPool } from "../config/mssql.config.js";
import { logger } from "../utils/logger.js";
import { ApiError } from "../utils/ApiError.js";
import { UserRole } from "../constants/roles.js";
import { kartAyariOku } from "../services/belge/fisDizayn.js";
/**
 * Converts Hex color string (#RRGGBB) to Delphi/Windows COLORREF integer.
 * Windows COLORREF format is 0x00BBGGRR: R + (G << 8) + (B << 16)
 */
export const colorToDb = (color, defaultInt = 16777215) => {
    if (!color)
        return defaultInt;
    const str = color.trim().replace(/^#/, "");
    if (str.length === 6) {
        const r = parseInt(str.substring(0, 2), 16) || 0;
        const g = parseInt(str.substring(2, 4), 16) || 0;
        const b = parseInt(str.substring(4, 6), 16) || 0;
        return r + (g << 8) + (b << 16);
    }
    const parsed = parseInt(str, 10);
    return isNaN(parsed) ? defaultInt : parsed;
};
/**
 * Converts Delphi/Windows COLORREF integer back to Hex color string (#RRGGBB).
 */
export const colorFromDb = (val, defaultHex = "#ffffff") => {
    if (val === undefined || val === null)
        return defaultHex;
    const num = typeof val === "number" ? val : parseInt(String(val), 10);
    if (!isNaN(num)) {
        const positive = num < 0 ? (0xffffffff + num + 1) : num;
        const r = (positive & 0xff).toString(16).padStart(2, "0");
        const g = ((positive >> 8) & 0xff).toString(16).padStart(2, "0");
        const b = ((positive >> 16) & 0xff).toString(16).padStart(2, "0");
        return `#${r}${g}${b}`;
    }
    return defaultHex;
};
export const parseMenuFont = (raw) => {
    if (!raw)
        return { font: "Segoe UI, sans-serif", selectedBgColor: "#ff80ff" };
    if (raw.includes("|")) {
        const parts = raw.split("|");
        return {
            font: parts[0] || "Segoe UI, sans-serif",
            selectedBgColor: parts[1] || "#ff80ff",
        };
    }
    const match = raw.match(/(\d{7,10})$/);
    if (match) {
        const colorNum = parseInt(match[1], 10);
        const selectedBg = colorFromDb(colorNum, "#ff80ff");
        const cleanFont = raw.replace(/[^\x20-\x7E]/g, "").replace(/\d+$/, "").trim();
        return {
            font: cleanFont || "Segoe UI, sans-serif",
            selectedBgColor: selectedBg,
        };
    }
    return { font: raw, selectedBgColor: "#ff80ff" };
};
export const parseMenuHeaderFont = (raw) => {
    if (!raw)
        return { font: "Segoe UI, sans-serif", headerBgColor: "#000080" };
    if (raw.includes("|")) {
        const parts = raw.split("|");
        return {
            font: parts[0] || "Segoe UI, sans-serif",
            headerBgColor: parts[1] || "#000080",
        };
    }
    const match = raw.match(/(\d{7,10})$/);
    if (match) {
        const colorNum = parseInt(match[1], 10);
        const headerBg = colorFromDb(colorNum, "#000080");
        const cleanFont = raw.replace(/[^\x20-\x7E]/g, "").replace(/\d+$/, "").trim();
        return {
            font: cleanFont || "Segoe UI, sans-serif",
            headerBgColor: headerBg,
        };
    }
    return { font: raw, headerBgColor: "#000080" };
};
export const encodeMenuFont = (font, selectedBgColor) => {
    const f = font || "Segoe UI, sans-serif";
    const c = selectedBgColor || "#ff80ff";
    return `${f}|${c}`;
};
export const encodeMenuHeaderFont = (font, headerBgColor) => {
    const f = font || "Segoe UI, sans-serif";
    const c = headerBgColor || "#000080";
    return `${f}|${c}`;
};
const toBool = (val) => {
    return val === true || val === 1 || val === "1" || val === "true";
};
const toBit = (val) => {
    return toBool(val) ? 1 : 0;
};
const toInt = (val, defaultVal = 0) => {
    if (val === undefined || val === null || val === "")
        return defaultVal;
    const parsed = parseInt(String(val), 10);
    return isNaN(parsed) ? defaultVal : parsed;
};
const toFloat = (val, defaultVal = 0.0) => {
    if (val === undefined || val === null || val === "")
        return defaultVal;
    const clean = String(val).replace(/,/g, ".");
    const parsed = parseFloat(clean);
    return isNaN(parsed) ? defaultVal : parsed;
};
const toStatId = (val) => {
    if (val === undefined || val === null || val === "")
        return null;
    const cleaned = String(val).replace(/\D/g, "");
    if (!cleaned)
        return null;
    const parsed = parseInt(cleaned, 10);
    return isNaN(parsed) ? null : parsed;
};
// KUR_YETKISI kodu: 0 Var, 1 Yok, 2 Esnek (gişe alış–satış aralığı), 3 Yüzde (gişe kurundan ± tolerans). Eski programın
// 2 "Limitli" değerleri göç 020 ile bir kez 3'e çevrildi; çeviri kullaniciYetkiKural.ts kurYetkisiKoddan / kurYetkisiKoda'dadır.
// (ortak alan denetimi 19.11.2026, #19 — kullanıcı kararı: bu kodlama kalır; K8'in 2 = Limitli okuması geçersiz)
const kurYetkisiToDb = (val) => kurYetkisiKoda(val);
const kurYetkisiFromDb = (val) => kurYetkisiKoddan(val);
const milyemYetkisiToDb = (val) => milyemYetkisiKoda(val);
const milyemYetkisiFromDb = (val) => milyemYetkisiKoddan(val);
/**
 * Menü yetkisi kolonu: kartta NULL olan menü ekrana "" gelir ve dokunulmadan geri gelirse NULL kalır (NULL tam yetkidir,
 * docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.1); menuDegeriYaz("") A–P yazıp eski programın NULL değerini değiştiriyordu.
 * Gönderilmeyen alan varsayılanı alır.
 */
export const menuKolonu = (v, varsayilan) => typeof v === "string" && !v.trim() ? null : menuDegeriYaz(v ?? varsayilan);
export class UserSqlRepository {
    static async ensureSidebarColumn(pool) {
        try {
            await pool.request().query(`
        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'SIDEBAR_GORUNUM') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [SIDEBAR_GORUNUM] VARCHAR(30) NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_SIDEBAR_GORUNUM DEFAULT 'classic';
        END;
        UPDATE dbo.TODVZ_KULLANICI SET [SIDEBAR_GORUNUM] = 'classic' WHERE [SIDEBAR_GORUNUM] IS NULL OR LTRIM(RTRIM([SIDEBAR_GORUNUM])) = '';

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'TEMA_ID') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [TEMA_ID] VARCHAR(50) NULL;
        END;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'ISCILIK_GIRIS_SEKLI') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [ISCILIK_GIRIS_SEKLI] TINYINT NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_ISCILIK_GIRIS_SEKLI DEFAULT 0;
        END;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'KUR_TOLERANS_ORANI') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [KUR_TOLERANS_ORANI] FLOAT NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_KUR_TOLERANS_ORANI DEFAULT 0;
        END;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'MILYEM_YETKISI') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [MILYEM_YETKISI] TINYINT NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_MILYEM_YETKISI DEFAULT 0;
        END;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'MILYEM_TOLERANS_ORANI') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [MILYEM_TOLERANS_ORANI] FLOAT NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_MILYEM_TOLERANS_ORANI DEFAULT 0;
        END;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'DOVIZ_ZIYNET_GIRIS_SEKLI') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [DOVIZ_ZIYNET_GIRIS_SEKLI] TINYINT NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_DOVIZ_ZIYNET_GIRIS_SEKLI DEFAULT 0;
        END;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'ALTIN_HESAPLAMA_SEKLI') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [ALTIN_HESAPLAMA_SEKLI] TINYINT NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_ALTIN_HESAPLAMA_SEKLI DEFAULT 0;
        END;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'YENI_FIS_ACMA_MODU') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [YENI_FIS_ACMA_MODU] TINYINT NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_YENI_FIS_ACMA_MODU DEFAULT 0;
        END;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'SARRAF_ISCILIK_SEKLI') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [SARRAF_ISCILIK_SEKLI] TINYINT NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_SARRAF_ISCILIK_SEKLI DEFAULT 0;
        END;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'PARA_USTU_VAR') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [PARA_USTU_VAR] BIT NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_PARA_USTU_VAR DEFAULT 1;
        END;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'DOVIZ_FISI_SATIR_MODU') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [DOVIZ_FISI_SATIR_MODU] BIT NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_DOVIZ_FISI_SATIR_MODU DEFAULT 0;
        END;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'SADECE_DOVIZ_FISI_GOREBILIR') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [SADECE_DOVIZ_FISI_GOREBILIR] BIT NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_SADECE_DOVIZ_FISI_GOREBILIR DEFAULT 0;
        END;

        -- Fiş dizaynı (göç 053; docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md FD6)
        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'DOVIZ_FIS_DIZAYN') IS NULL
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [DOVIZ_FIS_DIZAYN] TINYINT NULL;
        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'SARRAF_FIS_DIZAYN') IS NULL
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [SARRAF_FIS_DIZAYN] TINYINT NULL;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'ONAY_ALINACAK_VEZNE_ID') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [ONAY_ALINACAK_VEZNE_ID] INT NULL;
        END;
        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'ONAY_ALINACAK_ISLEMLER') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [ONAY_ALINACAK_ISLEMLER] NVARCHAR(MAX) NULL;
        END;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'VEZNE_SON_ISLEMLER_YETKISI') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [VEZNE_SON_ISLEMLER_YETKISI] BIT NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_VEZNE_SON_ISLEMLER_YETKISI DEFAULT 0;
        END;

        IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'KENDI_KAYITLARI_YETKISI') IS NULL
        BEGIN
          ALTER TABLE dbo.TODVZ_KULLANICI ADD [KENDI_KAYITLARI_YETKISI] BIT NOT NULL CONSTRAINT DF_TODVZ_KULLANICI_KENDI_KAYITLARI_YETKISI DEFAULT 0;
        END;
      `);
        }
        catch (e) {
            logger.warn("TODVZ_KULLANICI kolon kontrolü sırasında uyarı:", e);
        }
    }
    /**
     * Transforms raw TODVZ_KULLANICI SQL row into UserModel DTO
     */
    static mapEntityToModel(entity) {
        const isSysAdmin = toBool(entity.SISTEM_YONETICISI);
        const id = String(entity.KULLANICI_ID);
        const username = (entity.AD || "").trim();
        const vezneId = (entity.VEZNE_ID !== undefined && entity.VEZNE_ID !== null) ? Number(entity.VEZNE_ID) : undefined;
        const vezneKod = entity.VEZNE_KOD ? String(entity.VEZNE_KOD).trim() : (vezneId !== undefined ? String(vezneId) : "00");
        const vezneAd = entity.VEZNE_AD ? String(entity.VEZNE_AD).trim() : undefined;
        return {
            id,
            username,
            fullName: username || "Kullanıcı",
            email: `${username ? username.toLowerCase() : "user"}@kuyumcuerp.local`,
            password: entity.SIFRE || "",
            passwordHash: entity.SIFRE || "",
            role: isSysAdmin ? UserRole.ADMIN : UserRole.CASHIER,
            cashierCode: vezneId !== undefined ? String(vezneId) : vezneKod,
            vezneId,
            vezneKod,
            vezneAd,
            isActive: true,
            // Left column permissions
            isSysAdmin,
            displayDays: entity.FIS_GOSTERME_GUN_SAYISI ?? 0,
            hasWorkspacePerm: toBool(entity.ALAN_ISLEMLERI_YETKISI),
            hasDateChangePerm: toBool(entity.TARIH_DEGISTIRME_YETKISI),
            hasCommissionPerm: toBool(entity.KOMISYON_ALMA_YETKISI),
            hasSlipNoChangePerm: toBool(entity.FIS_NO_DEGISTIRME_YETKISI),
            hasCashDeskBalanceCheck: toBool(entity.VEZNE_BAKIYE_KONTROLU),
            canViewAccountBalance: isSysAdmin || (entity.CARI_BAKIYE_GOREBILIR != null ? toBool(entity.CARI_BAKIYE_GOREBILIR) : true),
            canViewOpenTermTrans: toBool(entity.ACIK_VADELI_ISLEM_GOREBILIR),
            hasSlipBankAccountPerm: toBool(entity.FIS_BANKA_HESABI_SECME_YETKISI),
            hasSlipAmountChangePerm: toBool(entity.FIS_TUTAR_DEGISTIRME_YETKISI),
            isSuspiciousTransAuth: toBool(entity.SUPHELI_ISLEMLER_YETKILISI),
            noCrossRateCheck: toBool(entity.CAPRAZ_KUR_KONTROLU_YOK),
            hasVezneLastTransactionsPerm: toBool(entity.VEZNE_SON_ISLEMLER_YETKISI),
            hasOnlyOwnRecordsPerm: toBool(entity.KENDI_KAYITLARI_YETKISI),
            // Middle hardware & rates
            printerId: String(entity.YAZICI_ID ?? "1"),
            horizontalZoom: entity.YATAY_ZOOM ?? 0,
            verticalZoom: entity.DIKEY_ZOOM ?? 0,
            hasCommissionRate: toBool(entity.HAREKET_TIPI_VAR),
            commissionRate: entity.KOMISYON_ORANI ?? 0,
            ratePermType: kurYetkisiFromDb(entity.KUR_YETKISI),
            ratePermValue: entity.KUR_TOLERANS_ORANI ?? 0,
            milyemPermType: milyemYetkisiFromDb(entity.MILYEM_YETKISI),
            milyemPermValue: entity.MILYEM_TOLERANS_ORANI ?? 0,
            iscilikGirisSekli: Number(entity.ISCILIK_GIRIS_SEKLI ?? 0),
            dovizZiynetGirisSekli: Number(entity.DOVIZ_ZIYNET_GIRIS_SEKLI ?? 0),
            altinHesaplamaSekli: Number(entity.ALTIN_HESAPLAMA_SEKLI ?? 0),
            yeniFisAcmaModu: Number(entity.YENI_FIS_ACMA_MODU ?? 0),
            sarrafIscilikSekli: Number(entity.SARRAF_ISCILIK_SEKLI ?? 0),
            paraUstuVar: entity.PARA_USTU_VAR != null ? toBool(entity.PARA_USTU_VAR) : true,
            dovizFisiSatirModu: toBool(entity.DOVIZ_FISI_SATIR_MODU),
            dovizFisDizayn: kartAyariOku(entity.DOVIZ_FIS_DIZAYN),
            sarrafFisDizayn: kartAyariOku(entity.SARRAF_FIS_DIZAYN),
            sadeceDovizFisiGorebilir: toBool(entity.SADECE_DOVIZ_FISI_GOREBILIR),
            onayAlinacakVezneId: entity.ONAY_ALINACAK_VEZNE_ID != null && Number(entity.ONAY_ALINACAK_VEZNE_ID) > 0 ? Number(entity.ONAY_ALINACAK_VEZNE_ID) : null,
            onayAlinacakIslemler: (() => {
                const raw = entity.ONAY_ALINACAK_ISLEMLER;
                if (!raw)
                    return [];
                try {
                    const parsed = JSON.parse(String(raw));
                    return Array.isArray(parsed) ? parsed.map((x) => String(x).trim()).filter(Boolean) : [];
                }
                catch {
                    return String(raw).split(",").map((x) => x.trim()).filter(Boolean);
                }
            })(),
            cariSinirlamaTipi: Number(entity.CARI_SINIRLAMA_TIPI ?? 0),
            atananCariIdler: entity.atananCariIdler || [],
            // Right menu permissions
            menuPerms: {
                // Eski programın harf listeleri olduğu gibi; boş = tam yetki (services/yetki/kullaniciYetkiKural.ts harfListesi)
                mainMenu: String(entity.ANA_MENU_YETKISI ?? ""),
                cashier: String(entity.VEZNE_ISLEMLERI_YETKISI ?? ""),
                safe: String(entity.KASA_ISLEMLERI_YETKISI ?? ""),
                exchange: String(entity.KUR_ISLEMLERI_YETKISI ?? ""),
                accounts: String(entity.CARI_ISLEMLER_YETKISI ?? ""),
                admin: String(entity.YONETICI_ISLEMLERI_YETKISI ?? ""),
                accounting: String(entity.MUHASEBE_YETKISI ?? ""),
                reports: String(entity.RAPORLAR_YETKISI ?? ""),
                consolidatedReports: String(entity.KONSOLIDE_RAPORLAR_YETKISI ?? ""),
                techOps: String(entity.TEKNIK_ISLEMLER_YETKISI ?? ""),
                movementType: String(entity.HAREKET_TIPI ?? "1"),
            },
            // Stat codes (Prefer JOINed KOD if available, else string ID)
            buyStatCode: entity.ALIS_ISTATISTIK_KOD ? String(entity.ALIS_ISTATISTIK_KOD).trim() : (entity.ALIS_ISTATISTIK_ID != null ? String(entity.ALIS_ISTATISTIK_ID) : ""),
            sellStatCode: entity.SATIS_ISTATISTIK_KOD ? String(entity.SATIS_ISTATISTIK_KOD).trim() : (entity.SATIS_ISTATISTIK_ID != null ? String(entity.SATIS_ISTATISTIK_ID) : ""),
            arbitrageBuyStatCode: entity.ARBITRAJ_ALIS_ISTATISTIK_KOD ? String(entity.ARBITRAJ_ALIS_ISTATISTIK_KOD).trim() : (entity.ARBITRAJ_ALIS_ISTATISTIK_ID != null ? String(entity.ARBITRAJ_ALIS_ISTATISTIK_ID) : ""),
            arbitrageSellStatCode: entity.ARBITRAJ_SATIS_ISTATISTIK_KOD ? String(entity.ARBITRAJ_SATIS_ISTATISTIK_KOD).trim() : (entity.ARBITRAJ_SATIS_ISTATISTIK_ID != null ? String(entity.ARBITRAJ_SATIS_ISTATISTIK_ID) : ""),
            // E-Document & Masak
            integratorUsername: entity.ENTEGRATOR_KULLANICI_ADI || "",
            integratorPassword: entity.ENTEGRATOR_KULLANICI_SIFRESI || "",
            isEDocumentActive: toBool(entity.E_BELGE_KULLANILIYOR),
            masakUsername: entity.MASAK_KULLANICI_ADI || "",
            masakPassword: entity.MASAK_KULLANICI_SIFRESI || "",
            hasMasakWarning: toBool(entity.MASAK_UYARISI_VERSIN),
            noDeviationWarning: toBool(entity.SAPMA_UYARISI_VERILMESIN),
            canBeOutsideCounterRate: toBool(entity.GISE_KURU_DISINDA_OLABILIR),
            // Appearance Tab
            appearance: {
                enableProgramTheme: true,
                programBgColor: colorFromDb(entity.PROGRAM_ZEMIN_RENGI, "#f8fafc"),
                programTextColor: colorFromDb(entity.PROGRAM_YAZI_RENGI, "#0f172a"),
                programFont: entity.DIALOG_FONTU || "Segoe UI, sans-serif",
                gridHeaderBgColor: colorFromDb(entity.PROGRAM_GRID_BASLIK_RENGI, "#cbe5ff"),
                gridBgColor: colorFromDb(entity.PROGRAM_GRID_ZEMIN_RENGI, "#ffffff"),
                gridFont: entity.GRID_FONTU || "Segoe UI, sans-serif",
                windowBgColor: colorFromDb(entity.PROGRAM_PENCERE_ZEMIN_RENGI, "#ffffff"),
                windowTextColor: colorFromDb(entity.PROGRAM_PENCERE_YAZI_RENGI, "#000000"),
                windowFocusColor: colorFromDb(entity.PROGRAM_PENCERE_FOKUS_RENGI, "#e2e8f0"),
                enableMenuTheme: true,
                menuBgColor: colorFromDb(entity.MENU_ARKA_PLAN_RENGI, "#bfe0ff"),
                menuSelectedBgColor: parseMenuFont(entity.MENU_FONTU).selectedBgColor,
                menuFont: parseMenuFont(entity.MENU_FONTU).font,
                menuHeaderBgColor: parseMenuHeaderFont(entity.MENU_BASLIK_FONTU).headerBgColor,
                menuHeaderFont: parseMenuHeaderFont(entity.MENU_BASLIK_FONTU).font,
                menuBackdropColor: colorFromDb(entity.MENU_ARKA_PLAN_RENGI, "#ff8080"),
                enableBuyHeaderTheme: true,
                buyHeaderBgColor: colorFromDb(entity.ALIS_FISI_BASLIK_ZEMIN_RENGI, "#e2e8f0"),
                buyHeaderTextColor: colorFromDb(entity.ALIS_FISI_BASLIK_YAZI_RENGI, "#000000"),
                enableSellHeaderTheme: true,
                sellHeaderBgColor: colorFromDb(entity.SATIS_FISI_BASLIK_ZEMIN_RENGI, "#e2e8f0"),
                sellHeaderTextColor: colorFromDb(entity.SATIS_FISI_BASLIK_YAZI_RENGI, "#000000"),
                sidebarStyle: (entity.SIDEBAR_GORUNUM && String(entity.SIDEBAR_GORUNUM).trim()) ? String(entity.SIDEBAR_GORUNUM).trim() : "classic",
                themeId: (entity.TEMA_ID && String(entity.TEMA_ID).trim()) ? String(entity.TEMA_ID).trim() : null,
            },
            createdAt: new Date(),
            updatedAt: new Date(),
        };
    }
    static BASE_SELECT = `
    SELECT 
      U.*,
      I_ALIS.KOD AS ALIS_ISTATISTIK_KOD,
      I_SATIS.KOD AS SATIS_ISTATISTIK_KOD,
      I_ARB_ALIS.KOD AS ARBITRAJ_ALIS_ISTATISTIK_KOD,
      I_ARB_SATIS.KOD AS ARBITRAJ_SATIS_ISTATISTIK_KOD,
      V.KOD AS VEZNE_KOD,
      V.AD AS VEZNE_AD
    FROM [dbo].[TODVZ_KULLANICI] U
    LEFT JOIN [dbo].[TODVZ_ISTATISTIK] I_ALIS ON I_ALIS.ISTATISTIK_ID = U.ALIS_ISTATISTIK_ID
    LEFT JOIN [dbo].[TODVZ_ISTATISTIK] I_SATIS ON I_SATIS.ISTATISTIK_ID = U.SATIS_ISTATISTIK_ID
    LEFT JOIN [dbo].[TODVZ_ISTATISTIK] I_ARB_ALIS ON I_ARB_ALIS.ISTATISTIK_ID = U.ARBITRAJ_ALIS_ISTATISTIK_ID
    LEFT JOIN [dbo].[TODVZ_ISTATISTIK] I_ARB_SATIS ON I_ARB_SATIS.ISTATISTIK_ID = U.ARBITRAJ_SATIS_ISTATISTIK_ID
    LEFT JOIN [dbo].[TODVZ_VEZNE] V ON V.VEZNE_ID = U.VEZNE_ID
  `;
    static async getAtananCariler(pool, kullaniciId) {
        try {
            if (await pool.request().query("SELECT OBJECT_ID('dbo.TODVZ_KULLANICI_CARI') AS V").then(r => !r.recordset[0]?.V)) {
                return [];
            }
            const res = await pool.request()
                .input("uid", sql.Int, kullaniciId)
                .query("SELECT CARI_KART_ID FROM dbo.TODVZ_KULLANICI_CARI WITH (NOLOCK) WHERE KULLANICI_ID = @uid");
            return (res.recordset || []).map((r) => Number(r.CARI_KART_ID));
        }
        catch {
            return [];
        }
    }
    static async syncAtananCariler(pool, kullaniciId, cariler) {
        if (!cariler || !Array.isArray(cariler))
            return;
        try {
            if (await pool.request().query("SELECT OBJECT_ID('dbo.TODVZ_KULLANICI_CARI') AS V").then(r => !r.recordset[0]?.V)) {
                return;
            }
            await pool.request()
                .input("uid", sql.Int, kullaniciId)
                .query("DELETE FROM dbo.TODVZ_KULLANICI_CARI WHERE KULLANICI_ID = @uid");
            for (const cid of cariler) {
                const numId = Number(cid);
                if (numId > 0) {
                    await pool.request()
                        .input("uid", sql.Int, kullaniciId)
                        .input("cid", sql.Int, numId)
                        .query("IF NOT EXISTS (SELECT 1 FROM dbo.TODVZ_KULLANICI_CARI WHERE KULLANICI_ID = @uid AND CARI_KART_ID = @cid) INSERT INTO dbo.TODVZ_KULLANICI_CARI (KULLANICI_ID, CARI_KART_ID) VALUES (@uid, @cid)");
                }
            }
        }
        catch (err) {
            logger.error("syncAtananCariler error:", err);
        }
    }
    /**
     * Resolves a valid ISTATISTIK_ID from [dbo].[TODVZ_ISTATISTIK] by kod or id
     */
    static async resolveValidStatId(pool, inputStat) {
        if (inputStat === undefined || inputStat === null || String(inputStat).trim() === "") {
            return null;
        }
        const rawStr = String(inputStat).trim();
        const rawId = parseInt(rawStr, 10);
        // 1. Önce KOD olarak tam eşleşme ara
        const checkKod = await pool.request()
            .input("chkKod", sql.VarChar(50), rawStr)
            .query("SELECT TOP 1 [ISTATISTIK_ID] FROM [dbo].[TODVZ_ISTATISTIK] WHERE UPPER(LTRIM(RTRIM([KOD]))) = UPPER(LTRIM(RTRIM(@chkKod)))");
        if (checkKod.recordset && checkKod.recordset.length > 0) {
            return checkKod.recordset[0].ISTATISTIK_ID;
        }
        // 2. ID olarak eşleşme ara
        if (!isNaN(rawId) && rawId > 0) {
            const checkId = await pool.request()
                .input("chkId", sql.Int, rawId)
                .query("SELECT TOP 1 [ISTATISTIK_ID] FROM [dbo].[TODVZ_ISTATISTIK] WHERE [ISTATISTIK_ID] = @chkId");
            if (checkId.recordset && checkId.recordset.length > 0) {
                return rawId;
            }
        }
        return null;
    }
    /**
     * Fetches all users from [dbo].[TODVZ_KULLANICI] in the target database
     */
    static async findAll(dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            await UserSqlRepository.ensureSidebarColumn(pool);
            const result = await pool.request().query(`
        ${UserSqlRepository.BASE_SELECT}
        ORDER BY U.[KULLANICI_ID] ASC
      `);
            return result.recordset.map(UserSqlRepository.mapEntityToModel);
        }
        catch (error) {
            logger.error("UserSqlRepository.findAll error:", error);
            throw error;
        }
    }
    /**
     * Finds a user by ID using parameterized query in the target database
     */
    static async findById(id, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            await UserSqlRepository.ensureSidebarColumn(pool);
            const request = pool.request();
            request.input("userId", sql.Int, toInt(id));
            const result = await request.query(`
        ${UserSqlRepository.BASE_SELECT}
        WHERE U.[KULLANICI_ID] = @userId
      `);
            if (!result.recordset || result.recordset.length === 0) {
                return null;
            }
            const model = UserSqlRepository.mapEntityToModel(result.recordset[0]);
            model.atananCariIdler = await UserSqlRepository.getAtananCariler(pool, toInt(model.id));
            return model;
        }
        catch (error) {
            logger.error(`UserSqlRepository.findById(${id}) error:`, error);
            throw error;
        }
    }
    /**
     * Finds a user by Username using parameterized query in the target database
     */
    static async findByUsername(username, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            await UserSqlRepository.ensureSidebarColumn(pool);
            const request = pool.request();
            request.input("username", sql.VarChar(50), username.trim());
            const result = await request.query(`
        ${UserSqlRepository.BASE_SELECT}
        WHERE LTRIM(RTRIM(U.[AD])) = @username
      `);
            if (!result.recordset || result.recordset.length === 0) {
                return null;
            }
            const model = UserSqlRepository.mapEntityToModel(result.recordset[0]);
            model.atananCariIdler = await UserSqlRepository.getAtananCariler(pool, toInt(model.id));
            return model;
        }
        catch (error) {
            if (error?.statusCode === 400 || error?.statusCode === 401 || error?.message?.includes("bağlanılamadı")) {
                throw error;
            }
            logger.error(`UserSqlRepository.findByUsername(${username}) error:`, error?.message || error);
            throw error;
        }
    }
    /**
     * Fetches all registered cashiers (Vezneler) from [dbo].[TODVZ_VEZNE] in the target database
     */
    static async getCashiers(dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            const result = await pool.request().query(`
        SELECT [VEZNE_ID], ISNULL([KOD], '') AS [KOD], ISNULL([AD], 'Vezne ' + CAST([VEZNE_ID] AS VARCHAR(10))) AS [AD]
        FROM [dbo].[TODVZ_VEZNE]
        ORDER BY [VEZNE_ID] ASC
      `);
            return result.recordset.map((r) => ({
                id: r.VEZNE_ID,
                kod: (r.KOD || "").trim() || String(r.VEZNE_ID),
                name: r.AD || `Vezne ${r.VEZNE_ID}`,
            }));
        }
        catch (e) {
            logger.warn("Could not fetch TODVZ_VEZNE:", e);
            return [];
        }
    }
    /**
     * Geçerli bir YAZICI_ID (TODVZ_KULLANICI.YAZICI_ID yabancı anahtarı): istenen yazıcı varsa o, yoksa sıradaki ilk yazıcı.
     * Panelden açılan kullanıcı yazıcı seçilmeden 1 ile gelir; firma 1 numaralı yazıcıyı silmişse kayıt FK hatasıyla
     * reddediliyor, panelde yalnız "Sunucu tarafında bir hata oluştu" görünüyordu (OZKAN001, 01.12.2026).
     */
    static async resolveValidYaziciId(pool, inputYaziciId) {
        const istenen = toInt(inputYaziciId, 1); // boş gelen eskisi gibi 1 sayılır
        if (istenen > 0) {
            const var_ = await pool.request()
                .input("yId", sql.Int, istenen)
                .query("SELECT TOP 1 [YAZICI_ID] FROM [dbo].[TODVZ_YAZICI] WHERE [YAZICI_ID] = @yId");
            if (var_.recordset && var_.recordset.length > 0)
                return istenen;
        }
        const ilk = await pool.request().query("SELECT TOP 1 [YAZICI_ID] FROM [dbo].[TODVZ_YAZICI] ORDER BY [SIRA_NO], [YAZICI_ID]");
        if (ilk.recordset && ilk.recordset.length > 0)
            return ilk.recordset[0].YAZICI_ID;
        throw ApiError.badRequest("Firmada tanımlı yazıcı yok; önce Yazıcı Tanımları'ndan bir yazıcı ekleyin.");
    }
    /**
     * Resolves a valid VEZNE_ID from [dbo].[TODVZ_VEZNE] to satisfy foreign key constraint
     */
    static async resolveValidVezneId(pool, inputVezneId) {
        const rawStr = String(inputVezneId || "").trim();
        const rawNum = parseInt(rawStr, 10);
        // Vezne seçilmeden açılan kart (kurulumun ilk yöneticisi, panelden açılan kullanıcı) ilk vezneyi alır: fiş ekranları
        // kart veznesini zorunlu tutar (services/yetki/fisVeznesi.ts), VEZNE_ID 0 kalırsa kullanıcı hiçbir fişi kaydedemiyordu
        if (!rawStr) {
            const ilk = await pool.request().query("SELECT TOP 1 [VEZNE_ID] FROM [dbo].[TODVZ_VEZNE] ORDER BY [VEZNE_ID] ASC");
            return ilk.recordset?.[0]?.VEZNE_ID ?? 0;
        }
        // 1. Önce VEZNE_ID olarak doğrudan eşleşme ara (ID birincil anahtar ve benzersizdir)
        if (!isNaN(rawNum) && rawNum >= 0) {
            const checkId = await pool.request()
                .input("chkId", sql.Int, rawNum)
                .query("SELECT TOP 1 [VEZNE_ID] FROM [dbo].[TODVZ_VEZNE] WHERE [VEZNE_ID] = @chkId");
            if (checkId.recordset && checkId.recordset.length > 0) {
                return checkId.recordset[0].VEZNE_ID;
            }
        }
        // 2. KOD olarak tam eşleşme ara (örn: "MERKEZ", "01")
        const checkKod = await pool.request()
            .input("chkKod", sql.VarChar(50), rawStr)
            .query("SELECT TOP 1 [VEZNE_ID] FROM [dbo].[TODVZ_VEZNE] WHERE UPPER(LTRIM(RTRIM([KOD]))) = UPPER(LTRIM(RTRIM(@chkKod)))");
        if (checkKod.recordset && checkKod.recordset.length > 0) {
            return checkKod.recordset[0].VEZNE_ID;
        }
        // 3. Fallback to first available vezne in TODVZ_VEZNE
        const firstVezne = await pool.request().query("SELECT TOP 1 [VEZNE_ID] FROM [dbo].[TODVZ_VEZNE] ORDER BY [VEZNE_ID] ASC");
        if (firstVezne.recordset && firstVezne.recordset.length > 0) {
            return firstVezne.recordset[0].VEZNE_ID;
        }
        return rawNum >= 0 ? rawNum : 0;
    }
    /**
     * Creates a new user in [dbo].[TODVZ_KULLANICI] with safe parameterized inputs in the target database
     */
    static async create(user, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            const request = pool.request();
            const username = (user.username || user.fullName || "Yeni_Kullanici").replace(/\s+/g, "").trim();
            const isSysAdmin = toBit(user.isSysAdmin);
            const app = user.appearance;
            const menu = user.menuPerms;
            const validVezneId = await UserSqlRepository.resolveValidVezneId(pool, user.cashierCode);
            request.input("AD", sql.VarChar(50), username);
            request.input("SIFRE", sql.VarChar(30), (user.password || "").slice(0, 30));
            request.input("SISTEM_YONETICISI", sql.Bit, isSysAdmin);
            request.input("YAZICI_ID", sql.Int, await UserSqlRepository.resolveValidYaziciId(pool, user.printerId));
            request.input("VEZNE_ID", sql.Int, validVezneId);
            request.input("KUR_YETKISI", sql.TinyInt, kurYetkisiToDb(user.ratePermType));
            request.input("KUR_TOLERANS_ORANI", sql.Float, (kurYetkisiKoddan(user.ratePermType) === "Yüzde") ? toFloat(user.ratePermValue, 0.0) : 0.0);
            request.input("MILYEM_YETKISI", sql.TinyInt, milyemYetkisiToDb(user.milyemPermType));
            request.input("MILYEM_TOLERANS_ORANI", sql.Float, (milyemYetkisiKoddan(user.milyemPermType) === "Yüzde") ? toFloat(user.milyemPermValue, 0.0) : 0.0);
            request.input("KOMISYON_ALMA_YETKISI", sql.Bit, toBit(user.hasCommissionPerm));
            request.input("PROGRAM_ZEMIN_RENGI", sql.Int, colorToDb(app?.programBgColor, 16316664));
            request.input("PROGRAM_YAZI_RENGI", sql.Int, colorToDb(app?.programTextColor, 0));
            request.input("MENU_FONTU", sql.VarChar(200), encodeMenuFont(app?.menuFont, app?.menuSelectedBgColor).slice(0, 200));
            request.input("MENU_BASLIK_FONTU", sql.VarChar(200), encodeMenuHeaderFont(app?.menuHeaderFont, app?.menuHeaderBgColor).slice(0, 200));
            request.input("PROGRAM_GRID_BASLIK_RENGI", sql.Int, colorToDb(app?.gridHeaderBgColor, 16768459));
            request.input("MENU_ARKA_PLAN_RENGI", sql.Int, colorToDb(app?.menuBgColor || app?.menuBackdropColor, 16744575));
            request.input("ANA_MENU_YETKISI", sql.VarChar(16), menuKolonu(menu?.mainMenu, "Tam Yetki"));
            request.input("VEZNE_ISLEMLERI_YETKISI", sql.VarChar(16), menuKolonu(menu?.cashier, "Tam Yetki"));
            request.input("KASA_ISLEMLERI_YETKISI", sql.VarChar(16), menuKolonu(menu?.safe, "Tam Yetki"));
            request.input("KUR_ISLEMLERI_YETKISI", sql.VarChar(16), menuKolonu(menu?.exchange, "Tam Yetki"));
            request.input("CARI_ISLEMLER_YETKISI", sql.VarChar(16), menuKolonu(menu?.accounts, "Tam Yetki"));
            request.input("YONETICI_ISLEMLERI_YETKISI", sql.VarChar(16), menuKolonu(menu?.admin, isSysAdmin ? "Tam Yetki" : "Yetki Yok"));
            request.input("MUHASEBE_YETKISI", sql.VarChar(16), menuKolonu(menu?.accounting, isSysAdmin ? "Tam Yetki" : "Yetki Yok"));
            request.input("RAPORLAR_YETKISI", sql.VarChar(16), menuKolonu(menu?.reports, "Tam Yetki"));
            request.input("TEKNIK_ISLEMLER_YETKISI", sql.VarChar(16), menuKolonu(menu?.techOps, isSysAdmin ? "Tam Yetki" : "Yetki Yok"));
            request.input("ALAN_ISLEMLERI_YETKISI", sql.Bit, toBit(user.hasWorkspacePerm));
            request.input("TARIH_DEGISTIRME_YETKISI", sql.Bit, toBit(user.hasDateChangePerm));
            request.input("PROGRAM_GRID_ZEMIN_RENGI", sql.Int, colorToDb(app?.gridBgColor, 16777215));
            request.input("PROGRAM_PENCERE_ZEMIN_RENGI", sql.Int, colorToDb(app?.windowBgColor, 16777215));
            request.input("PROGRAM_PENCERE_YAZI_RENGI", sql.Int, colorToDb(app?.windowTextColor, 0));
            request.input("PROGRAM_PENCERE_FOKUS_RENGI", sql.Int, colorToDb(app?.windowFocusColor, 15724527));
            request.input("DIALOG_FONTU", sql.VarChar(200), (app?.programFont || "Segoe UI, sans-serif").slice(0, 200));
            request.input("GRID_FONTU", sql.VarChar(200), (app?.gridFont || "Segoe UI, sans-serif").slice(0, 200));
            request.input("DIKEY_ZOOM", sql.Int, toInt(user.verticalZoom, 0));
            request.input("YATAY_ZOOM", sql.Int, toInt(user.horizontalZoom, 0));
            request.input("ALIS_FISI_BASLIK_ZEMIN_RENGI", sql.Int, colorToDb(app?.buyHeaderBgColor, 14803424));
            request.input("ALIS_FISI_BASLIK_YAZI_RENGI", sql.Int, colorToDb(app?.buyHeaderTextColor, 0));
            request.input("SATIS_FISI_BASLIK_ZEMIN_RENGI", sql.Int, colorToDb(app?.sellHeaderBgColor, 14803424));
            request.input("SATIS_FISI_BASLIK_YAZI_RENGI", sql.Int, colorToDb(app?.sellHeaderTextColor, 0));
            request.input("FIS_NO_DEGISTIRME_YETKISI", sql.Bit, toBit(user.hasSlipNoChangePerm));
            request.input("VEZNE_BAKIYE_KONTROLU", sql.Bit, toBit(user.hasCashDeskBalanceCheck));
            request.input("KOMISYON_ORANI", sql.Float, toFloat(user.commissionRate, 0.0));
            request.input("HAREKET_TIPI_VAR", sql.Bit, toBit(user.hasCommissionRate));
            request.input("HAREKET_TIPI", sql.TinyInt, toInt(menu?.movementType, 1));
            request.input("CARI_BAKIYE_GOREBILIR", sql.Bit, toBit(user.canViewAccountBalance));
            request.input("ACIK_VADELI_ISLEM_GOREBILIR", sql.Bit, toBit(user.canViewOpenTermTrans));
            request.input("FIS_BANKA_HESABI_SECME_YETKISI", sql.Bit, toBit(user.hasSlipBankAccountPerm));
            request.input("FIS_TUTAR_DEGISTIRME_YETKISI", sql.Bit, toBit(user.hasSlipAmountChangePerm));
            request.input("FIS_GOSTERME_GUN_SAYISI", sql.Int, toInt(user.displayDays, 0));
            request.input("KONSOLIDE_RAPORLAR_YETKISI", sql.VarChar(16), menuKolonu(menu?.consolidatedReports, isSysAdmin ? "Tam Yetki" : "Yetki Yok"));
            const alisStatId = await UserSqlRepository.resolveValidStatId(pool, user.buyStatCode);
            const satisStatId = await UserSqlRepository.resolveValidStatId(pool, user.sellStatCode);
            const arbAlisStatId = await UserSqlRepository.resolveValidStatId(pool, user.arbitrageBuyStatCode);
            const arbSatisStatId = await UserSqlRepository.resolveValidStatId(pool, user.arbitrageSellStatCode);
            request.input("ALIS_ISTATISTIK_ID", sql.Int, alisStatId);
            request.input("SATIS_ISTATISTIK_ID", sql.Int, satisStatId);
            request.input("ARBITRAJ_ALIS_ISTATISTIK_ID", sql.Int, arbAlisStatId);
            request.input("ARBITRAJ_SATIS_ISTATISTIK_ID", sql.Int, arbSatisStatId);
            request.input("ENTEGRATOR_KULLANICI_ADI", sql.VarChar(200), (user.integratorUsername || "").slice(0, 200));
            request.input("ENTEGRATOR_KULLANICI_SIFRESI", sql.VarChar(30), (user.integratorPassword || "").slice(0, 30));
            request.input("E_BELGE_KULLANILIYOR", sql.Bit, toBit(user.isEDocumentActive));
            request.input("MASAK_KULLANICI_ADI", sql.VarChar(200), (user.masakUsername || "").slice(0, 200));
            request.input("MASAK_KULLANICI_SIFRESI", sql.VarChar(200), (user.masakPassword || "").slice(0, 200));
            request.input("MASAK_UYARISI_VERSIN", sql.Bit, toBit(user.hasMasakWarning));
            request.input("SUPHELI_ISLEMLER_YETKILISI", sql.Bit, toBit(user.isSuspiciousTransAuth));
            request.input("SAPMA_UYARISI_VERILMESIN", sql.Bit, toBit(user.noDeviationWarning));
            request.input("GISE_KURU_DISINDA_OLABILIR", sql.Bit, toBit(user.canBeOutsideCounterRate));
            request.input("CAPRAZ_KUR_KONTROLU_YOK", sql.Bit, toBit(user.noCrossRateCheck));
            request.input("ISCILIK_GIRIS_SEKLI", sql.TinyInt, toInt(user.iscilikGirisSekli, 0));
            request.input("DOVIZ_ZIYNET_GIRIS_SEKLI", sql.TinyInt, toInt(user.dovizZiynetGirisSekli, 0));
            request.input("ALTIN_HESAPLAMA_SEKLI", sql.TinyInt, toInt(user.altinHesaplamaSekli, 0));
            request.input("YENI_FIS_ACMA_MODU", sql.TinyInt, toInt(user.yeniFisAcmaModu, 0));
            request.input("SARRAF_ISCILIK_SEKLI", sql.TinyInt, toInt(user.sarrafIscilikSekli, 0));
            request.input("PARA_USTU_VAR", sql.Bit, toBit(user.paraUstuVar ?? true));
            request.input("DOVIZ_FISI_SATIR_MODU", sql.Bit, toBit(user.dovizFisiSatirModu));
            request.input("SADECE_DOVIZ_FISI_GOREBILIR", sql.Bit, toBit(user.sadeceDovizFisiGorebilir));
            request.input("ONAY_ALINACAK_VEZNE_ID", sql.Int, user.onayAlinacakVezneId && Number(user.onayAlinacakVezneId) > 0 ? Number(user.onayAlinacakVezneId) : null);
            request.input("ONAY_ALINACAK_ISLEMLER", sql.NVarChar(sql.MAX), Array.isArray(user.onayAlinacakIslemler) && user.onayAlinacakIslemler.length > 0 ? JSON.stringify(user.onayAlinacakIslemler) : null);
            request.input("VEZNE_SON_ISLEMLER_YETKISI", sql.Bit, toBit(user.hasVezneLastTransactionsPerm));
            request.input("KENDI_KAYITLARI_YETKISI", sql.Bit, toBit(user.hasOnlyOwnRecordsPerm));
            request.input("CARI_SINIRLAMA_TIPI", sql.TinyInt, toInt(user.cariSinirlamaTipi, 0));
            await UserSqlRepository.ensureSidebarColumn(pool);
            request.input("SIDEBAR_GORUNUM", sql.VarChar(30), (app?.sidebarStyle || "classic").slice(0, 30));
            request.input("TEMA_ID", sql.VarChar(50), app?.themeId ? String(app.themeId).trim().slice(0, 50) : null);
            const insertQuery = `
        INSERT INTO [dbo].[TODVZ_KULLANICI] (
          [AD], [SIFRE], [SISTEM_YONETICISI], [YAZICI_ID], [VEZNE_ID], [KUR_YETKISI],
          [KUR_TOLERANS_ORANI], [KOMISYON_ALMA_YETKISI], [PROGRAM_ZEMIN_RENGI], [PROGRAM_YAZI_RENGI],
          [MENU_FONTU], [MENU_BASLIK_FONTU], [PROGRAM_GRID_BASLIK_RENGI], [MENU_ARKA_PLAN_RENGI],
          [ANA_MENU_YETKISI], [VEZNE_ISLEMLERI_YETKISI], [KASA_ISLEMLERI_YETKISI], [KUR_ISLEMLERI_YETKISI],
          [CARI_ISLEMLER_YETKISI], [YONETICI_ISLEMLERI_YETKISI], [MUHASEBE_YETKISI], [RAPORLAR_YETKISI],
          [TEKNIK_ISLEMLER_YETKISI], [ALAN_ISLEMLERI_YETKISI], [TARIH_DEGISTIRME_YETKISI], [PROGRAM_GRID_ZEMIN_RENGI],
          [PROGRAM_PENCERE_ZEMIN_RENGI], [PROGRAM_PENCERE_YAZI_RENGI], [PROGRAM_PENCERE_FOKUS_RENGI],
          [DIALOG_FONTU], [GRID_FONTU], [DIKEY_ZOOM], [YATAY_ZOOM], [ALIS_FISI_BASLIK_ZEMIN_RENGI],
          [ALIS_FISI_BASLIK_YAZI_RENGI], [SATIS_FISI_BASLIK_ZEMIN_RENGI], [SATIS_FISI_BASLIK_YAZI_RENGI],
          [FIS_NO_DEGISTIRME_YETKISI], [VEZNE_BAKIYE_KONTROLU], [KOMISYON_ORANI], [HAREKET_TIPI_VAR],
          [HAREKET_TIPI], [CARI_BAKIYE_GOREBILIR], [ACIK_VADELI_ISLEM_GOREBILIR], [FIS_BANKA_HESABI_SECME_YETKISI],
          [FIS_TUTAR_DEGISTIRME_YETKISI], [FIS_GOSTERME_GUN_SAYISI], [KONSOLIDE_RAPORLAR_YETKISI],
          [ALIS_ISTATISTIK_ID], [SATIS_ISTATISTIK_ID], [ARBITRAJ_ALIS_ISTATISTIK_ID], [ARBITRAJ_SATIS_ISTATISTIK_ID],
          [ENTEGRATOR_KULLANICI_ADI], [ENTEGRATOR_KULLANICI_SIFRESI], [E_BELGE_KULLANILIYOR],
          [MASAK_KULLANICI_ADI], [MASAK_KULLANICI_SIFRESI], [MASAK_UYARISI_VERSIN], [SUPHELI_ISLEMLER_YETKILISI],
          [SAPMA_UYARISI_VERILMESIN], [GISE_KURU_DISINDA_OLABILIR], [CAPRAZ_KUR_KONTROLU_YOK], [SIDEBAR_GORUNUM], [TEMA_ID],
          [ISCILIK_GIRIS_SEKLI], [MILYEM_YETKISI], [MILYEM_TOLERANS_ORANI], [DOVIZ_ZIYNET_GIRIS_SEKLI], [ALTIN_HESAPLAMA_SEKLI], [YENI_FIS_ACMA_MODU], [SARRAF_ISCILIK_SEKLI], [PARA_USTU_VAR], [DOVIZ_FISI_SATIR_MODU], [SADECE_DOVIZ_FISI_GOREBILIR], [ONAY_ALINACAK_VEZNE_ID], [ONAY_ALINACAK_ISLEMLER],
          [VEZNE_SON_ISLEMLER_YETKISI], [KENDI_KAYITLARI_YETKISI], [CARI_SINIRLAMA_TIPI]
        )
        VALUES (
          @AD, @SIFRE, @SISTEM_YONETICISI, @YAZICI_ID, @VEZNE_ID, @KUR_YETKISI,
          @KUR_TOLERANS_ORANI, @KOMISYON_ALMA_YETKISI, @PROGRAM_ZEMIN_RENGI, @PROGRAM_YAZI_RENGI,
          @MENU_FONTU, @MENU_BASLIK_FONTU, @PROGRAM_GRID_BASLIK_RENGI, @MENU_ARKA_PLAN_RENGI,
          @ANA_MENU_YETKISI, @VEZNE_ISLEMLERI_YETKISI, @KASA_ISLEMLERI_YETKISI, @KUR_ISLEMLERI_YETKISI,
          @CARI_ISLEMLER_YETKISI, @YONETICI_ISLEMLERI_YETKISI, @MUHASEBE_YETKISI, @RAPORLAR_YETKISI,
          @TEKNIK_ISLEMLER_YETKISI, @ALAN_ISLEMLERI_YETKISI, @TARIH_DEGISTIRME_YETKISI, @PROGRAM_GRID_ZEMIN_RENGI,
          @PROGRAM_PENCERE_ZEMIN_RENGI, @PROGRAM_PENCERE_YAZI_RENGI, @PROGRAM_PENCERE_FOKUS_RENGI,
          @DIALOG_FONTU, @GRID_FONTU, @DIKEY_ZOOM, @YATAY_ZOOM, @ALIS_FISI_BASLIK_ZEMIN_RENGI,
          @ALIS_FISI_BASLIK_YAZI_RENGI, @SATIS_FISI_BASLIK_ZEMIN_RENGI, @SATIS_FISI_BASLIK_YAZI_RENGI,
          @FIS_NO_DEGISTIRME_YETKISI, @VEZNE_BAKIYE_KONTROLU, @KOMISYON_ORANI, @HAREKET_TIPI_VAR,
          @HAREKET_TIPI, @CARI_BAKIYE_GOREBILIR, @ACIK_VADELI_ISLEM_GOREBILIR, @FIS_BANKA_HESABI_SECME_YETKISI,
          @FIS_TUTAR_DEGISTIRME_YETKISI, @FIS_GOSTERME_GUN_SAYISI, @KONSOLIDE_RAPORLAR_YETKISI,
          @ALIS_ISTATISTIK_ID, @SATIS_ISTATISTIK_ID, @ARBITRAJ_ALIS_ISTATISTIK_ID, @ARBITRAJ_SATIS_ISTATISTIK_ID,
          @ENTEGRATOR_KULLANICI_ADI, @ENTEGRATOR_KULLANICI_SIFRESI, @E_BELGE_KULLANILIYOR,
          @MASAK_KULLANICI_ADI, @MASAK_KULLANICI_SIFRESI, @MASAK_UYARISI_VERSIN, @SUPHELI_ISLEMLER_YETKILISI,
          @SAPMA_UYARISI_VERILMESIN, @GISE_KURU_DISINDA_OLABILIR, @CAPRAZ_KUR_KONTROLU_YOK, @SIDEBAR_GORUNUM, @TEMA_ID,
          @ISCILIK_GIRIS_SEKLI, @MILYEM_YETKISI, @MILYEM_TOLERANS_ORANI, @DOVIZ_ZIYNET_GIRIS_SEKLI, @ALTIN_HESAPLAMA_SEKLI, @YENI_FIS_ACMA_MODU, @SARRAF_ISCILIK_SEKLI, @PARA_USTU_VAR, @DOVIZ_FISI_SATIR_MODU, @SADECE_DOVIZ_FISI_GOREBILIR, @ONAY_ALINACAK_VEZNE_ID, @ONAY_ALINACAK_ISLEMLER,
          @VEZNE_SON_ISLEMLER_YETKISI, @KENDI_KAYITLARI_YETKISI, @CARI_SINIRLAMA_TIPI
        );

        DECLARE @NEW_ID INT = SCOPE_IDENTITY();
        ${UserSqlRepository.BASE_SELECT}
        WHERE U.[KULLANICI_ID] = @NEW_ID;
      `;
            const result = await request.query(insertQuery);
            if (!result.recordset || result.recordset.length === 0) {
                throw new Error("Kullanıcı kaydı oluşturuldu fakat yeni kayıt geri alınamadı.");
            }
            const model = UserSqlRepository.mapEntityToModel(result.recordset[0]);
            if (user.atananCariIdler !== undefined) {
                await UserSqlRepository.syncAtananCariler(pool, toInt(model.id), user.atananCariIdler);
            }
            model.atananCariIdler = await UserSqlRepository.getAtananCariler(pool, toInt(model.id));
            return model;
        }
        catch (error) {
            logger.error("UserSqlRepository.create error:", error);
            throw error;
        }
    }
    /**
     * Updates an existing user in [dbo].[TODVZ_KULLANICI] in the target database
     */
    static async update(id, user, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            const request = pool.request();
            const username = (user.username || user.fullName || "").replace(/\s+/g, "").trim();
            const isSysAdmin = toBit(user.isSysAdmin);
            const app = user.appearance;
            const menu = user.menuPerms;
            const validVezneId = await UserSqlRepository.resolveValidVezneId(pool, user.cashierCode);
            request.input("userId", sql.Int, toInt(id));
            request.input("AD", sql.VarChar(50), username);
            request.input("SIFRE", sql.VarChar(30), (user.password || "").slice(0, 30));
            request.input("SISTEM_YONETICISI", sql.Bit, isSysAdmin);
            request.input("YAZICI_ID", sql.Int, await UserSqlRepository.resolveValidYaziciId(pool, user.printerId));
            request.input("VEZNE_ID", sql.Int, validVezneId);
            request.input("KUR_YETKISI", sql.TinyInt, kurYetkisiToDb(user.ratePermType));
            request.input("KUR_TOLERANS_ORANI", sql.Float, (kurYetkisiKoddan(user.ratePermType) === "Yüzde") ? toFloat(user.ratePermValue, 0.0) : 0.0);
            request.input("MILYEM_YETKISI", sql.TinyInt, milyemYetkisiToDb(user.milyemPermType));
            request.input("MILYEM_TOLERANS_ORANI", sql.Float, (milyemYetkisiKoddan(user.milyemPermType) === "Yüzde") ? toFloat(user.milyemPermValue, 0.0) : 0.0);
            request.input("KOMISYON_ALMA_YETKISI", sql.Bit, toBit(user.hasCommissionPerm));
            request.input("PROGRAM_ZEMIN_RENGI", sql.Int, colorToDb(app?.programBgColor, 16316664));
            request.input("PROGRAM_YAZI_RENGI", sql.Int, colorToDb(app?.programTextColor, 0));
            request.input("MENU_FONTU", sql.VarChar(200), encodeMenuFont(app?.menuFont, app?.menuSelectedBgColor).slice(0, 200));
            request.input("MENU_BASLIK_FONTU", sql.VarChar(200), encodeMenuHeaderFont(app?.menuHeaderFont, app?.menuHeaderBgColor).slice(0, 200));
            request.input("PROGRAM_GRID_BASLIK_RENGI", sql.Int, colorToDb(app?.gridHeaderBgColor, 16768459));
            request.input("MENU_ARKA_PLAN_RENGI", sql.Int, colorToDb(app?.menuBgColor || app?.menuBackdropColor, 16744575));
            request.input("ANA_MENU_YETKISI", sql.VarChar(16), menuKolonu(menu?.mainMenu, "Tam Yetki"));
            request.input("VEZNE_ISLEMLERI_YETKISI", sql.VarChar(16), menuKolonu(menu?.cashier, "Tam Yetki"));
            request.input("KASA_ISLEMLERI_YETKISI", sql.VarChar(16), menuKolonu(menu?.safe, "Tam Yetki"));
            request.input("KUR_ISLEMLERI_YETKISI", sql.VarChar(16), menuKolonu(menu?.exchange, "Tam Yetki"));
            request.input("CARI_ISLEMLER_YETKISI", sql.VarChar(16), menuKolonu(menu?.accounts, "Tam Yetki"));
            request.input("YONETICI_ISLEMLERI_YETKISI", sql.VarChar(16), menuKolonu(menu?.admin, isSysAdmin ? "Tam Yetki" : "Yetki Yok"));
            request.input("MUHASEBE_YETKISI", sql.VarChar(16), menuKolonu(menu?.accounting, isSysAdmin ? "Tam Yetki" : "Yetki Yok"));
            request.input("RAPORLAR_YETKISI", sql.VarChar(16), menuKolonu(menu?.reports, "Tam Yetki"));
            request.input("TEKNIK_ISLEMLER_YETKISI", sql.VarChar(16), menuKolonu(menu?.techOps, isSysAdmin ? "Tam Yetki" : "Yetki Yok"));
            request.input("ALAN_ISLEMLERI_YETKISI", sql.Bit, toBit(user.hasWorkspacePerm));
            request.input("TARIH_DEGISTIRME_YETKISI", sql.Bit, toBit(user.hasDateChangePerm));
            request.input("PROGRAM_GRID_ZEMIN_RENGI", sql.Int, colorToDb(app?.gridBgColor, 16777215));
            request.input("PROGRAM_PENCERE_ZEMIN_RENGI", sql.Int, colorToDb(app?.windowBgColor, 16777215));
            request.input("PROGRAM_PENCERE_YAZI_RENGI", sql.Int, colorToDb(app?.windowTextColor, 0));
            request.input("PROGRAM_PENCERE_FOKUS_RENGI", sql.Int, colorToDb(app?.windowFocusColor, 15724527));
            request.input("DIALOG_FONTU", sql.VarChar(200), (app?.programFont || "Segoe UI, sans-serif").slice(0, 200));
            request.input("GRID_FONTU", sql.VarChar(200), (app?.gridFont || "Segoe UI, sans-serif").slice(0, 200));
            request.input("DIKEY_ZOOM", sql.Int, toInt(user.verticalZoom, 0));
            request.input("YATAY_ZOOM", sql.Int, toInt(user.horizontalZoom, 0));
            request.input("ALIS_FISI_BASLIK_ZEMIN_RENGI", sql.Int, colorToDb(app?.buyHeaderBgColor, 14803424));
            request.input("ALIS_FISI_BASLIK_YAZI_RENGI", sql.Int, colorToDb(app?.buyHeaderTextColor, 0));
            request.input("SATIS_FISI_BASLIK_ZEMIN_RENGI", sql.Int, colorToDb(app?.sellHeaderBgColor, 14803424));
            request.input("SATIS_FISI_BASLIK_YAZI_RENGI", sql.Int, colorToDb(app?.sellHeaderTextColor, 0));
            request.input("FIS_NO_DEGISTIRME_YETKISI", sql.Bit, toBit(user.hasSlipNoChangePerm));
            request.input("VEZNE_BAKIYE_KONTROLU", sql.Bit, toBit(user.hasCashDeskBalanceCheck));
            request.input("KOMISYON_ORANI", sql.Float, toFloat(user.commissionRate, 0.0));
            request.input("HAREKET_TIPI_VAR", sql.Bit, toBit(user.hasCommissionRate));
            request.input("HAREKET_TIPI", sql.TinyInt, toInt(menu?.movementType, 1));
            request.input("CARI_BAKIYE_GOREBILIR", sql.Bit, toBit(user.canViewAccountBalance));
            request.input("ACIK_VADELI_ISLEM_GOREBILIR", sql.Bit, toBit(user.canViewOpenTermTrans));
            request.input("FIS_BANKA_HESABI_SECME_YETKISI", sql.Bit, toBit(user.hasSlipBankAccountPerm));
            request.input("FIS_TUTAR_DEGISTIRME_YETKISI", sql.Bit, toBit(user.hasSlipAmountChangePerm));
            request.input("FIS_GOSTERME_GUN_SAYISI", sql.Int, toInt(user.displayDays, 0));
            request.input("KONSOLIDE_RAPORLAR_YETKISI", sql.VarChar(16), menuKolonu(menu?.consolidatedReports, isSysAdmin ? "Tam Yetki" : "Yetki Yok"));
            const updateAlisStatId = await UserSqlRepository.resolveValidStatId(pool, user.buyStatCode);
            const updateSatisStatId = await UserSqlRepository.resolveValidStatId(pool, user.sellStatCode);
            const updateArbAlisStatId = await UserSqlRepository.resolveValidStatId(pool, user.arbitrageBuyStatCode);
            const updateArbSatisStatId = await UserSqlRepository.resolveValidStatId(pool, user.arbitrageSellStatCode);
            request.input("ALIS_ISTATISTIK_ID", sql.Int, updateAlisStatId);
            request.input("SATIS_ISTATISTIK_ID", sql.Int, updateSatisStatId);
            request.input("ARBITRAJ_ALIS_ISTATISTIK_ID", sql.Int, updateArbAlisStatId);
            request.input("ARBITRAJ_SATIS_ISTATISTIK_ID", sql.Int, updateArbSatisStatId);
            request.input("ENTEGRATOR_KULLANICI_ADI", sql.VarChar(200), (user.integratorUsername || "").slice(0, 200));
            request.input("ENTEGRATOR_KULLANICI_SIFRESI", sql.VarChar(30), (user.integratorPassword || "").slice(0, 30));
            request.input("E_BELGE_KULLANILIYOR", sql.Bit, toBit(user.isEDocumentActive));
            request.input("MASAK_KULLANICI_ADI", sql.VarChar(200), (user.masakUsername || "").slice(0, 200));
            request.input("MASAK_KULLANICI_SIFRESI", sql.VarChar(200), (user.masakPassword || "").slice(0, 200));
            request.input("MASAK_UYARISI_VERSIN", sql.Bit, toBit(user.hasMasakWarning));
            request.input("SUPHELI_ISLEMLER_YETKILISI", sql.Bit, toBit(user.isSuspiciousTransAuth));
            request.input("SAPMA_UYARISI_VERILMESIN", sql.Bit, toBit(user.noDeviationWarning));
            request.input("GISE_KURU_DISINDA_OLABILIR", sql.Bit, toBit(user.canBeOutsideCounterRate));
            request.input("CAPRAZ_KUR_KONTROLU_YOK", sql.Bit, toBit(user.noCrossRateCheck));
            request.input("ISCILIK_GIRIS_SEKLI", sql.TinyInt, toInt(user.iscilikGirisSekli, 0));
            request.input("DOVIZ_ZIYNET_GIRIS_SEKLI", sql.TinyInt, toInt(user.dovizZiynetGirisSekli, 0));
            request.input("ALTIN_HESAPLAMA_SEKLI", sql.TinyInt, toInt(user.altinHesaplamaSekli, 0));
            request.input("YENI_FIS_ACMA_MODU", sql.TinyInt, toInt(user.yeniFisAcmaModu, 0));
            request.input("SARRAF_ISCILIK_SEKLI", sql.TinyInt, toInt(user.sarrafIscilikSekli, 0));
            request.input("PARA_USTU_VAR", sql.Bit, toBit(user.paraUstuVar ?? true));
            request.input("DOVIZ_FISI_SATIR_MODU", sql.Bit, toBit(user.dovizFisiSatirModu));
            request.input("SADECE_DOVIZ_FISI_GOREBILIR", sql.Bit, toBit(user.sadeceDovizFisiGorebilir));
            request.input("ONAY_ALINACAK_VEZNE_ID", sql.Int, user.onayAlinacakVezneId && Number(user.onayAlinacakVezneId) > 0 ? Number(user.onayAlinacakVezneId) : null);
            request.input("ONAY_ALINACAK_ISLEMLER", sql.NVarChar(sql.MAX), Array.isArray(user.onayAlinacakIslemler) && user.onayAlinacakIslemler.length > 0 ? JSON.stringify(user.onayAlinacakIslemler) : null);
            request.input("VEZNE_SON_ISLEMLER_YETKISI", sql.Bit, toBit(user.hasVezneLastTransactionsPerm));
            request.input("KENDI_KAYITLARI_YETKISI", sql.Bit, toBit(user.hasOnlyOwnRecordsPerm));
            request.input("CARI_SINIRLAMA_TIPI", sql.TinyInt, toInt(user.cariSinirlamaTipi, 0));
            await UserSqlRepository.ensureSidebarColumn(pool);
            request.input("SIDEBAR_GORUNUM", sql.VarChar(30), (app?.sidebarStyle || "classic").slice(0, 30));
            request.input("TEMA_ID", sql.VarChar(50), app?.themeId ? String(app.themeId).trim().slice(0, 50) : null);
            const updateQuery = `
        UPDATE [dbo].[TODVZ_KULLANICI]
        SET 
          [AD] = @AD,
          [SIFRE] = CASE WHEN @SIFRE <> '' THEN @SIFRE ELSE [SIFRE] END,
          [SISTEM_YONETICISI] = @SISTEM_YONETICISI,
          [YAZICI_ID] = @YAZICI_ID,
          [VEZNE_ID] = @VEZNE_ID,
          [KUR_YETKISI] = @KUR_YETKISI,
          [KUR_TOLERANS_ORANI] = @KUR_TOLERANS_ORANI,
          [KOMISYON_ALMA_YETKISI] = @KOMISYON_ALMA_YETKISI,
          [PROGRAM_ZEMIN_RENGI] = @PROGRAM_ZEMIN_RENGI,
          [PROGRAM_YAZI_RENGI] = @PROGRAM_YAZI_RENGI,
          [MENU_FONTU] = @MENU_FONTU,
          [MENU_BASLIK_FONTU] = @MENU_BASLIK_FONTU,
          [PROGRAM_GRID_BASLIK_RENGI] = @PROGRAM_GRID_BASLIK_RENGI,
          [MENU_ARKA_PLAN_RENGI] = @MENU_ARKA_PLAN_RENGI,
          [ANA_MENU_YETKISI] = @ANA_MENU_YETKISI,
          [VEZNE_ISLEMLERI_YETKISI] = @VEZNE_ISLEMLERI_YETKISI,
          [KASA_ISLEMLERI_YETKISI] = @KASA_ISLEMLERI_YETKISI,
          [KUR_ISLEMLERI_YETKISI] = @KUR_ISLEMLERI_YETKISI,
          [CARI_ISLEMLER_YETKISI] = @CARI_ISLEMLER_YETKISI,
          [YONETICI_ISLEMLERI_YETKISI] = @YONETICI_ISLEMLERI_YETKISI,
          [MUHASEBE_YETKISI] = @MUHASEBE_YETKISI,
          [RAPORLAR_YETKISI] = @RAPORLAR_YETKISI,
          [TEKNIK_ISLEMLER_YETKISI] = @TEKNIK_ISLEMLER_YETKISI,
          [ALAN_ISLEMLERI_YETKISI] = @ALAN_ISLEMLERI_YETKISI,
          [TARIH_DEGISTIRME_YETKISI] = @TARIH_DEGISTIRME_YETKISI,
          [PROGRAM_GRID_ZEMIN_RENGI] = @PROGRAM_GRID_ZEMIN_RENGI,
          [PROGRAM_PENCERE_ZEMIN_RENGI] = @PROGRAM_PENCERE_ZEMIN_RENGI,
          [PROGRAM_PENCERE_YAZI_RENGI] = @PROGRAM_PENCERE_YAZI_RENGI,
          [PROGRAM_PENCERE_FOKUS_RENGI] = @PROGRAM_PENCERE_FOKUS_RENGI,
          [DIALOG_FONTU] = @DIALOG_FONTU,
          [GRID_FONTU] = @GRID_FONTU,
          [DIKEY_ZOOM] = @DIKEY_ZOOM,
          [YATAY_ZOOM] = @YATAY_ZOOM,
          [ALIS_FISI_BASLIK_ZEMIN_RENGI] = @ALIS_FISI_BASLIK_ZEMIN_RENGI,
          [ALIS_FISI_BASLIK_YAZI_RENGI] = @ALIS_FISI_BASLIK_YAZI_RENGI,
          [SATIS_FISI_BASLIK_ZEMIN_RENGI] = @SATIS_FISI_BASLIK_ZEMIN_RENGI,
          [SATIS_FISI_BASLIK_YAZI_RENGI] = @SATIS_FISI_BASLIK_YAZI_RENGI,
          [FIS_NO_DEGISTIRME_YETKISI] = @FIS_NO_DEGISTIRME_YETKISI,
          [VEZNE_BAKIYE_KONTROLU] = @VEZNE_BAKIYE_KONTROLU,
          [KOMISYON_ORANI] = @KOMISYON_ORANI,
          [HAREKET_TIPI_VAR] = @HAREKET_TIPI_VAR,
          [HAREKET_TIPI] = @HAREKET_TIPI,
          [CARI_BAKIYE_GOREBILIR] = @CARI_BAKIYE_GOREBILIR,
          [ACIK_VADELI_ISLEM_GOREBILIR] = @ACIK_VADELI_ISLEM_GOREBILIR,
          [FIS_BANKA_HESABI_SECME_YETKISI] = @FIS_BANKA_HESABI_SECME_YETKISI,
          [FIS_TUTAR_DEGISTIRME_YETKISI] = @FIS_TUTAR_DEGISTIRME_YETKISI,
          [FIS_GOSTERME_GUN_SAYISI] = @FIS_GOSTERME_GUN_SAYISI,
          [KONSOLIDE_RAPORLAR_YETKISI] = @KONSOLIDE_RAPORLAR_YETKISI,
          [ALIS_ISTATISTIK_ID] = @ALIS_ISTATISTIK_ID,
          [SATIS_ISTATISTIK_ID] = @SATIS_ISTATISTIK_ID,
          [ARBITRAJ_ALIS_ISTATISTIK_ID] = @ARBITRAJ_ALIS_ISTATISTIK_ID,
          [ARBITRAJ_SATIS_ISTATISTIK_ID] = @ARBITRAJ_SATIS_ISTATISTIK_ID,
          [ENTEGRATOR_KULLANICI_ADI] = @ENTEGRATOR_KULLANICI_ADI,
          [ENTEGRATOR_KULLANICI_SIFRESI] = @ENTEGRATOR_KULLANICI_SIFRESI,
          [E_BELGE_KULLANILIYOR] = @E_BELGE_KULLANILIYOR,
          [MASAK_KULLANICI_ADI] = @MASAK_KULLANICI_ADI,
          [MASAK_KULLANICI_SIFRESI] = @MASAK_KULLANICI_SIFRESI,
          [MASAK_UYARISI_VERSIN] = @MASAK_UYARISI_VERSIN,
          [SUPHELI_ISLEMLER_YETKILISI] = @SUPHELI_ISLEMLER_YETKILISI,
          [SAPMA_UYARISI_VERILMESIN] = @SAPMA_UYARISI_VERILMESIN,
          [GISE_KURU_DISINDA_OLABILIR] = @GISE_KURU_DISINDA_OLABILIR,
          [CAPRAZ_KUR_KONTROLU_YOK] = @CAPRAZ_KUR_KONTROLU_YOK,
          [SIDEBAR_GORUNUM] = @SIDEBAR_GORUNUM,
          [TEMA_ID] = COALESCE(@TEMA_ID, [TEMA_ID]),
          [ISCILIK_GIRIS_SEKLI] = @ISCILIK_GIRIS_SEKLI,
          [MILYEM_YETKISI] = @MILYEM_YETKISI,
          [MILYEM_TOLERANS_ORANI] = @MILYEM_TOLERANS_ORANI,
          [DOVIZ_ZIYNET_GIRIS_SEKLI] = @DOVIZ_ZIYNET_GIRIS_SEKLI,
          [ALTIN_HESAPLAMA_SEKLI] = @ALTIN_HESAPLAMA_SEKLI,
          [YENI_FIS_ACMA_MODU] = @YENI_FIS_ACMA_MODU,
          [SARRAF_ISCILIK_SEKLI] = @SARRAF_ISCILIK_SEKLI,
          [PARA_USTU_VAR] = @PARA_USTU_VAR,
          [DOVIZ_FISI_SATIR_MODU] = @DOVIZ_FISI_SATIR_MODU,
          [SADECE_DOVIZ_FISI_GOREBILIR] = @SADECE_DOVIZ_FISI_GOREBILIR,
          [ONAY_ALINACAK_VEZNE_ID] = @ONAY_ALINACAK_VEZNE_ID,
          [ONAY_ALINACAK_ISLEMLER] = @ONAY_ALINACAK_ISLEMLER,
          [VEZNE_SON_ISLEMLER_YETKISI] = @VEZNE_SON_ISLEMLER_YETKISI,
          [KENDI_KAYITLARI_YETKISI] = @KENDI_KAYITLARI_YETKISI,
          [CARI_SINIRLAMA_TIPI] = @CARI_SINIRLAMA_TIPI
        WHERE [KULLANICI_ID] = @userId;

        ${UserSqlRepository.BASE_SELECT}
        WHERE U.[KULLANICI_ID] = @userId;
      `;
            const result = await request.query(updateQuery);
            if (!result.recordset || result.recordset.length === 0) {
                return null;
            }
            if (user.atananCariIdler !== undefined) {
                await UserSqlRepository.syncAtananCariler(pool, toInt(id), user.atananCariIdler);
            }
            const model = UserSqlRepository.mapEntityToModel(result.recordset[0]);
            model.atananCariIdler = await UserSqlRepository.getAtananCariler(pool, toInt(model.id));
            return model;
        }
        catch (error) {
            logger.error(`UserSqlRepository.update(${id}) error:`, error);
            throw error;
        }
    }
    /**
     * Directly updates appearance colors and fonts for a user in [dbo].[TODVZ_KULLANICI]
     */
    static async updateAppearance(id, appearance, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            const request = pool.request();
            await UserSqlRepository.ensureSidebarColumn(pool);
            request.input("userId", sql.Int, toInt(id));
            request.input("PROGRAM_ZEMIN_RENGI", sql.Int, colorToDb(appearance?.programBgColor, 16316664));
            request.input("PROGRAM_YAZI_RENGI", sql.Int, colorToDb(appearance?.programTextColor, 0));
            request.input("PROGRAM_GRID_BASLIK_RENGI", sql.Int, colorToDb(appearance?.gridHeaderBgColor, 16768459));
            request.input("PROGRAM_GRID_ZEMIN_RENGI", sql.Int, colorToDb(appearance?.gridBgColor, 16777215));
            request.input("PROGRAM_PENCERE_ZEMIN_RENGI", sql.Int, colorToDb(appearance?.windowBgColor, 16777215));
            request.input("PROGRAM_PENCERE_YAZI_RENGI", sql.Int, colorToDb(appearance?.windowTextColor, 0));
            request.input("PROGRAM_PENCERE_FOKUS_RENGI", sql.Int, colorToDb(appearance?.windowFocusColor, 15724527));
            request.input("MENU_ARKA_PLAN_RENGI", sql.Int, colorToDb(appearance?.menuBgColor || appearance?.menuBackdropColor, 16744575));
            request.input("DIALOG_FONTU", sql.VarChar(200), (appearance?.programFont || "Segoe UI, sans-serif").slice(0, 200));
            request.input("GRID_FONTU", sql.VarChar(200), (appearance?.gridFont || "Segoe UI, sans-serif").slice(0, 200));
            request.input("MENU_FONTU", sql.VarChar(200), encodeMenuFont(appearance?.menuFont, appearance?.menuSelectedBgColor).slice(0, 200));
            request.input("MENU_BASLIK_FONTU", sql.VarChar(200), encodeMenuHeaderFont(appearance?.menuHeaderFont, appearance?.menuHeaderBgColor).slice(0, 200));
            request.input("ALIS_FISI_BASLIK_ZEMIN_RENGI", sql.Int, colorToDb(appearance?.buyHeaderBgColor, 14803424));
            request.input("ALIS_FISI_BASLIK_YAZI_RENGI", sql.Int, colorToDb(appearance?.buyHeaderTextColor, 0));
            request.input("SATIS_FISI_BASLIK_ZEMIN_RENGI", sql.Int, colorToDb(appearance?.sellHeaderBgColor, 14803424));
            request.input("SATIS_FISI_BASLIK_YAZI_RENGI", sql.Int, colorToDb(appearance?.sellHeaderTextColor, 0));
            request.input("SIDEBAR_GORUNUM", sql.VarChar(30), (appearance?.sidebarStyle || "classic").slice(0, 30));
            const hasThemeId = appearance && Object.prototype.hasOwnProperty.call(appearance, "themeId");
            request.input("HAS_TEMA_ID", sql.Bit, hasThemeId ? 1 : 0);
            request.input("TEMA_ID", sql.VarChar(50), appearance?.themeId ? String(appearance.themeId).trim().slice(0, 50) : null);
            const query = `
        UPDATE [dbo].[TODVZ_KULLANICI]
        SET 
          [PROGRAM_ZEMIN_RENGI] = @PROGRAM_ZEMIN_RENGI,
          [PROGRAM_YAZI_RENGI] = @PROGRAM_YAZI_RENGI,
          [PROGRAM_GRID_BASLIK_RENGI] = @PROGRAM_GRID_BASLIK_RENGI,
          [PROGRAM_GRID_ZEMIN_RENGI] = @PROGRAM_GRID_ZEMIN_RENGI,
          [PROGRAM_PENCERE_ZEMIN_RENGI] = @PROGRAM_PENCERE_ZEMIN_RENGI,
          [PROGRAM_PENCERE_YAZI_RENGI] = @PROGRAM_PENCERE_YAZI_RENGI,
          [PROGRAM_PENCERE_FOKUS_RENGI] = @PROGRAM_PENCERE_FOKUS_RENGI,
          [MENU_ARKA_PLAN_RENGI] = @MENU_ARKA_PLAN_RENGI,
          [DIALOG_FONTU] = @DIALOG_FONTU,
          [GRID_FONTU] = @GRID_FONTU,
          [MENU_FONTU] = @MENU_FONTU,
          [MENU_BASLIK_FONTU] = @MENU_BASLIK_FONTU,
          [ALIS_FISI_BASLIK_ZEMIN_RENGI] = @ALIS_FISI_BASLIK_ZEMIN_RENGI,
          [ALIS_FISI_BASLIK_YAZI_RENGI] = @ALIS_FISI_BASLIK_YAZI_RENGI,
          [SATIS_FISI_BASLIK_ZEMIN_RENGI] = @SATIS_FISI_BASLIK_ZEMIN_RENGI,
          [SATIS_FISI_BASLIK_YAZI_RENGI] = @SATIS_FISI_BASLIK_YAZI_RENGI,
          [SIDEBAR_GORUNUM] = @SIDEBAR_GORUNUM,
          [TEMA_ID] = CASE WHEN @HAS_TEMA_ID = 1 THEN @TEMA_ID ELSE [TEMA_ID] END
        WHERE [KULLANICI_ID] = @userId;

        ${UserSqlRepository.BASE_SELECT}
        WHERE U.[KULLANICI_ID] = @userId;
      `;
            const result = await request.query(query);
            if (!result.recordset || result.recordset.length === 0) {
                return null;
            }
            return UserSqlRepository.mapEntityToModel(result.recordset[0]);
        }
        catch (error) {
            logger.error(`UserSqlRepository.updateAppearance(${id}) error:`, error);
            throw error;
        }
    }
    /**
     * Deletes a user by ID using parameterized query in the target database
     */
    static async delete(id, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            const request = pool.request();
            request.input("userId", sql.Int, toInt(id));
            const result = await request.query(`
        DELETE FROM [dbo].[TODVZ_KULLANICI]
        WHERE [KULLANICI_ID] = @userId
      `);
            return (result.rowsAffected && result.rowsAffected[0] > 0) || false;
        }
        catch (error) {
            logger.error(`UserSqlRepository.delete(${id}) error:`, error);
            throw error;
        }
    }
    /**
     * Yalnızca SIFRE alanını yazar (şifre değiştirme / sıfırlama). Değer, password.utils hashPassword özetidir.
     */
    static async updatePassword(id, sifreOzeti, dbContext) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        const result = await pool
            .request()
            .input("userId", sql.Int, toInt(id))
            .input("SIFRE", sql.VarChar(30), (sifreOzeti || "").slice(0, 30))
            .query(`UPDATE [dbo].[TODVZ_KULLANICI] SET [SIFRE] = @SIFRE WHERE [KULLANICI_ID] = @userId`);
        return (result.rowsAffected?.[0] || 0) > 0;
    }
    /**
     * Converts a UserModel into safe UserResponseDto
     */
    /**
     * Fiş dizaynı ayarı (FD6): kullanıcı kaydından sonra ayrı yazılır (kayıt sorgusu / yordamı değişmez). undefined alan dokunulmaz.
     * Kolon yoksa (göç 053 uygulanmamış ve çalışma anı ekleme yapılamamışsa) sessizce geçer.
     */
    static async fisDizaynKaydet(id, g, dbContext) {
        const alanlar = [];
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        const request = pool.request().input("id", sql.Int, toInt(id));
        if (g.dovizFisDizayn !== undefined) {
            alanlar.push("DOVIZ_FIS_DIZAYN = @d");
            request.input("d", sql.TinyInt, kartAyariOku(g.dovizFisDizayn));
        }
        if (g.sarrafFisDizayn !== undefined) {
            alanlar.push("SARRAF_FIS_DIZAYN = @s");
            request.input("s", sql.TinyInt, kartAyariOku(g.sarrafFisDizayn));
        }
        if (!alanlar.length)
            return;
        await request.query(`IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'DOVIZ_FIS_DIZAYN') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_KULLANICI', 'SARRAF_FIS_DIZAYN') IS NOT NULL
      EXEC sp_executesql N'UPDATE dbo.TODVZ_KULLANICI SET ${alanlar.join(", ")} WHERE KULLANICI_ID = @id', N'@id INT, @d TINYINT = NULL, @s TINYINT = NULL', @id = @id${g.dovizFisDizayn !== undefined ? ", @d = @d" : ""}${g.sarrafFisDizayn !== undefined ? ", @s = @s" : ""};`);
    }
    static async ensureFisKolonAyarlariColumn(pool) {
        await pool.request().query(`
      IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'FIS_KOLON_AYARLARI') IS NULL
      BEGIN
        ALTER TABLE [dbo].[TODVZ_KULLANICI] ADD [FIS_KOLON_AYARLARI] NVARCHAR(MAX) NULL;
      END
    `);
    }
    static async getFisKolonAyarlari(id, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            await UserSqlRepository.ensureFisKolonAyarlariColumn(pool);
            const res = await pool
                .request()
                .input("userId", sql.Int, toInt(id))
                .query(`SELECT [FIS_KOLON_AYARLARI] FROM [dbo].[TODVZ_KULLANICI] WITH (NOLOCK) WHERE [KULLANICI_ID] = @userId`);
            const raw = res.recordset?.[0]?.FIS_KOLON_AYARLARI;
            if (!raw || typeof raw !== "string")
                return {};
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object" ? parsed : {};
        }
        catch (error) {
            logger.warn("[UserSqlRepository.getFisKolonAyarlari] Warning:", error);
            return {};
        }
    }
    static async updateFisKolonAyarlari(id, key, state, dbContext) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        await UserSqlRepository.ensureFisKolonAyarlariColumn(pool);
        const current = await UserSqlRepository.getFisKolonAyarlari(id, dbContext);
        const cleanKey = String(key || "").trim().slice(0, 100);
        if (!cleanKey)
            return current;
        const next = {
            ...current,
            [cleanKey]: {
                autoMode: Boolean(state?.autoMode),
                cols: state?.cols && typeof state.cols === "object" ? state.cols : {},
            },
        };
        await pool
            .request()
            .input("userId", sql.Int, toInt(id))
            .input("JSON_VAL", sql.NVarChar(sql.MAX), JSON.stringify(next))
            .query(`UPDATE [dbo].[TODVZ_KULLANICI] SET [FIS_KOLON_AYARLARI] = @JSON_VAL WHERE [KULLANICI_ID] = @userId`);
        return next;
    }
    static toDto(user) {
        // Entegratör ve MASAK şifreleri de yanıta konmaz (kullanıcı listesi, kart ve oturum profili hepsi buradan geçer); boş
        // gelen alan kayıtta mevcut değeri korur (UserService.updateUser) (ortak alan denetimi 19.11.2026, #23)
        const { password, passwordHash, integratorPassword, masakPassword, ...safeUser } = user;
        return safeUser;
    }
}
