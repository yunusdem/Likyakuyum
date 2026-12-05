import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { logger } from "../utils/logger.js";
import { ApiError } from "../utils/ApiError.js";
import { paraStokBaglantisiHatasi } from "./paraStokBaglantisi.js";
const toNullableString = (val, maxLen) => {
    if (val === undefined || val === null)
        return null;
    const trimmed = val.trim();
    if (!trimmed)
        return null;
    return maxLen ? trimmed.slice(0, maxLen) : trimmed;
};
const toFloat = (val, defaultVal = 0) => {
    if (val === undefined || val === null || val === "")
        return defaultVal;
    const parsed = parseFloat(String(val));
    return isNaN(parsed) ? defaultVal : parsed;
};
const toInt = (val, defaultVal = 0) => {
    if (val === undefined || val === null || val === "")
        return defaultVal;
    const parsed = parseInt(String(val), 10);
    return isNaN(parsed) ? defaultVal : parsed;
};
const normalizeBirim = (urunTipi, birim) => {
    const type = toInt(urunTipi, 0);
    if (type === 0)
        return null; // CKODVZ_PARA constraint requirement: URUN_TIPI=0 => BIRIM IS NULL
    if (type === 3)
        return 0; // CKODVZ_PARA constraint requirement: URUN_TIPI=3 => BIRIM=0
    // URUN_TIPI=1 or 2 => BIRIM IS NOT NULL
    if (birim === undefined || birim === null || birim === "")
        return 0;
    const parsed = parseInt(String(birim), 10);
    return isNaN(parsed) ? 0 : parsed;
};
/**
 * Bağlı para kodu boş ürünün okumadaki varsayılanı (veritabanına yazılmaz): altın / ziynet (URUN_TIPI 1, 3) → HAS; gümüş (2) → gümüş
 * taban satırı (varsa); döviz (0) → boş. Önceden her okumada bütün boş satırlara 'HAS' UPDATE ediliyordu (gümüş ve döviz dahil;
 * K2016 tetikleyicisiyle eski programa da gidiyordu) (ortak alan denetimi 19.11.2026, #47)
 */
const bagliParaVarsayilani = (entity, gumusTabani) => {
    const kayitli = entity.BAGLI_PARA_KODU ? entity.BAGLI_PARA_KODU.trim() : "";
    if (kayitli)
        return kayitli;
    const tip = Number(entity.URUN_TIPI ?? 0);
    if (tip === 1 || tip === 3)
        return "HAS";
    if (tip === 2)
        return gumusTabani || null;
    return null;
};
/** Gümüş taban satırı: tipi Gümüş (2) ve has oranı 1000 (1 ya da 1000 yazılmış), yoksa kodu GUMUS / GÜMÜŞ (Kur Fiyat Listesi'yle aynı kural) */
const gumusTabaniBul = (liste) => {
    const kodu = (e) => (e.KOD || "").trim().toUpperCase();
    const taban = liste.find((e) => Number(e.URUN_TIPI) === 2 && (Number(e.HAS_ORANI) === 1 || Number(e.HAS_ORANI) === 1000)) ||
        liste.find((e) => kodu(e) === "GUMUS" || kodu(e) === "GÜMÜŞ");
    return taban ? (taban.KOD || "").trim() || null : null;
};
export class ParaSqlRepository {
    /** Tek kayıt okumada gümüş taban kodu (yalnız bağlı kodu boş gümüş için sorulur) */
    static async gumusTabaniOku(pool, entity) {
        if (Number(entity.URUN_TIPI) !== 2 || (entity.BAGLI_PARA_KODU && entity.BAGLI_PARA_KODU.trim()))
            return null;
        const r = await pool.request().query(`SELECT [PARA_ID], [KOD], [URUN_TIPI], [HAS_ORANI] FROM [dbo].[TODVZ_PARA] ORDER BY [PARA_ID] ASC`);
        return gumusTabaniBul(r.recordset || []);
    }
    static mapEntityToModel(entity, gumusTabani = null) {
        return {
            id: entity.PARA_ID,
            kod: (entity.KOD || "").trim(),
            ad: (entity.AD || "").trim(),
            pariteIslemi: entity.PARITE_ISLEMI ?? 0,
            siraNo: entity.SIRA_NO ?? 0,
            bagliParaKodu: bagliParaVarsayilani(entity, gumusTabani),
            gramaj: entity.GRAMAJ ?? 0,
            hasOrani: entity.HAS_ORANI ?? 0,
            iscilik: entity.ISCILIK ?? 0,
            dovizAlisHucreOrani: entity.DOVIZ_ALIS_HUCRE_ORANI ?? 1,
            dovizSatisHucreOrani: entity.DOVIZ_SATIS_HUCRE_ORANI ?? 1,
            efektifAlisHucreOrani: entity.EFEKTIF_ALIS_HUCRE_ORANI ?? 1,
            efektifSatisHucreOrani: entity.EFEKTIF_SATIS_HUCRE_ORANI ?? 1,
            efektifAlimHesabi: entity.EFEKTIF_ALIM_HESABI ? entity.EFEKTIF_ALIM_HESABI.trim() : null,
            efektifSatimHesabi: entity.EFEKTIF_SATIM_HESABI ? entity.EFEKTIF_SATIM_HESABI.trim() : null,
            efektifDepoHesabi: entity.EFEKTIF_DEPO_HESABI ? entity.EFEKTIF_DEPO_HESABI.trim() : null,
            efektifVaziyetHesabi: entity.EFEKTIF_VAZIYET_HESABI ? entity.EFEKTIF_VAZIYET_HESABI.trim() : null,
            dovizAlimHesabi: entity.DOVIZ_ALIM_HESABI ? entity.DOVIZ_ALIM_HESABI.trim() : null,
            dovizSatimHesabi: entity.DOVIZ_SATIM_HESABI ? entity.DOVIZ_SATIM_HESABI.trim() : null,
            dovizDepoHesabi: entity.DOVIZ_DEPO_HESABI ? entity.DOVIZ_DEPO_HESABI.trim() : null,
            dovizVaziyetHesabi: entity.DOVIZ_VAZIYET_HESABI ? entity.DOVIZ_VAZIYET_HESABI.trim() : null,
            alimSatimKurFarki: entity.ALIM_SATIM_KUR_FARKI ?? 0,
            xmlParaKodu: entity.XML_PARA_KODU ? entity.XML_PARA_KODU.trim() : null,
            muhasebeSiraNo: entity.MUHASEBE_SIRA_NO ?? null,
            hasAlisKatsayisi: entity.HAS_ALIS_KATSAYISI ?? 0,
            hasSatisKatsayisi: entity.HAS_SATIS_KATSAYISI ?? 0,
            birim: entity.BIRIM ?? 0,
            urunTipi: entity.URUN_TIPI ?? 0,
        };
    }
    static async findAll(dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            // Okuma (GET) veritabanına yazmaz: boş bağlı para kodu yalnız dönen modelde, türüne göre doldurulur (#47)
            const query = `
        SELECT 
          [PARA_ID],
          [KOD],
          [AD],
          [PARITE_ISLEMI],
          [SIRA_NO],
          [BAGLI_PARA_KODU],
          [GRAMAJ],
          [HAS_ORANI],
          [ISCILIK],
          [DOVIZ_ALIS_HUCRE_ORANI],
          [DOVIZ_SATIS_HUCRE_ORANI],
          [EFEKTIF_ALIS_HUCRE_ORANI],
          [EFEKTIF_SATIS_HUCRE_ORANI],
          [EFEKTIF_ALIM_HESABI],
          [EFEKTIF_SATIM_HESABI],
          [EFEKTIF_DEPO_HESABI],
          [EFEKTIF_VAZIYET_HESABI],
          [DOVIZ_ALIM_HESABI],
          [DOVIZ_SATIM_HESABI],
          [DOVIZ_DEPO_HESABI],
          [DOVIZ_VAZIYET_HESABI],
          [ALIM_SATIM_KUR_FARKI],
          [XML_PARA_KODU],
          [MUHASEBE_SIRA_NO],
          [HAS_ALIS_KATSAYISI],
          [HAS_SATIS_KATSAYISI],
          [BIRIM],
          [URUN_TIPI]
        FROM [dbo].[TODVZ_PARA]
        ORDER BY [PARA_ID] ASC;
      `;
            const result = await pool.request().query(query);
            const gumusTabani = gumusTabaniBul(result.recordset);
            return result.recordset.map((e) => ParaSqlRepository.mapEntityToModel(e, gumusTabani));
        }
        catch (error) {
            logger.error("ParaSqlRepository.findAll error:", error);
            throw error;
        }
    }
    static async findById(id, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            const request = pool.request();
            request.input("id", sql.Int, parseInt(String(id), 10));
            const query = `
        SELECT TOP 1
          [PARA_ID],
          [KOD],
          [AD],
          [PARITE_ISLEMI],
          [SIRA_NO],
          [BAGLI_PARA_KODU],
          [GRAMAJ],
          [HAS_ORANI],
          [ISCILIK],
          [DOVIZ_ALIS_HUCRE_ORANI],
          [DOVIZ_SATIS_HUCRE_ORANI],
          [EFEKTIF_ALIS_HUCRE_ORANI],
          [EFEKTIF_SATIS_HUCRE_ORANI],
          [EFEKTIF_ALIM_HESABI],
          [EFEKTIF_SATIM_HESABI],
          [EFEKTIF_DEPO_HESABI],
          [EFEKTIF_VAZIYET_HESABI],
          [DOVIZ_ALIM_HESABI],
          [DOVIZ_SATIM_HESABI],
          [DOVIZ_DEPO_HESABI],
          [DOVIZ_VAZIYET_HESABI],
          [ALIM_SATIM_KUR_FARKI],
          [XML_PARA_KODU],
          [MUHASEBE_SIRA_NO],
          [HAS_ALIS_KATSAYISI],
          [HAS_SATIS_KATSAYISI],
          [BIRIM],
          [URUN_TIPI]
        FROM [dbo].[TODVZ_PARA]
        WHERE [PARA_ID] = @id;
      `;
            const result = await request.query(query);
            if (!result.recordset || result.recordset.length === 0)
                return null;
            const e = result.recordset[0];
            return ParaSqlRepository.mapEntityToModel(e, await ParaSqlRepository.gumusTabaniOku(pool, e));
        }
        catch (error) {
            logger.error(`ParaSqlRepository.findById(${id}) error:`, error);
            throw error;
        }
    }
    static async findByCode(kod, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            const request = pool.request();
            request.input("kod", sql.VarChar(5), (kod || "").trim());
            const query = `
        SELECT TOP 1
          [PARA_ID],
          [KOD],
          [AD],
          [PARITE_ISLEMI],
          [SIRA_NO],
          [BAGLI_PARA_KODU],
          [GRAMAJ],
          [HAS_ORANI],
          [ISCILIK],
          [DOVIZ_ALIS_HUCRE_ORANI],
          [DOVIZ_SATIS_HUCRE_ORANI],
          [EFEKTIF_ALIS_HUCRE_ORANI],
          [EFEKTIF_SATIS_HUCRE_ORANI],
          [EFEKTIF_ALIM_HESABI],
          [EFEKTIF_SATIM_HESABI],
          [EFEKTIF_DEPO_HESABI],
          [EFEKTIF_VAZIYET_HESABI],
          [DOVIZ_ALIM_HESABI],
          [DOVIZ_SATIM_HESABI],
          [DOVIZ_DEPO_HESABI],
          [DOVIZ_VAZIYET_HESABI],
          [ALIM_SATIM_KUR_FARKI],
          [XML_PARA_KODU],
          [MUHASEBE_SIRA_NO],
          [HAS_ALIS_KATSAYISI],
          [HAS_SATIS_KATSAYISI],
          [BIRIM],
          [URUN_TIPI]
        FROM [dbo].[TODVZ_PARA]
        WHERE UPPER(LTRIM(RTRIM([KOD]))) = UPPER(@kod);
      `;
            const result = await request.query(query);
            if (!result.recordset || result.recordset.length === 0)
                return null;
            const e = result.recordset[0];
            return ParaSqlRepository.mapEntityToModel(e, await ParaSqlRepository.gumusTabaniOku(pool, e));
        }
        catch (error) {
            logger.error(`ParaSqlRepository.findByCode(${kod}) error:`, error);
            throw error;
        }
    }
    static async create(data, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            const request = pool.request();
            let calculatedSiraNo = toInt(data.siraNo, 0);
            if (calculatedSiraNo <= 0) {
                const maxResult = await pool.request().query(`SELECT ISNULL(MAX([SIRA_NO]), 0) AS maxSira FROM [dbo].[TODVZ_PARA];`);
                calculatedSiraNo = (maxResult.recordset[0]?.maxSira || 0) + 1;
            }
            request.input("KOD", sql.VarChar(5), (data.kod || "").trim().slice(0, 5));
            request.input("AD", sql.VarChar(200), (data.ad || "").trim().slice(0, 200));
            request.input("PARITE_ISLEMI", sql.TinyInt, toInt(data.pariteIslemi, 0));
            request.input("SIRA_NO", sql.Int, calculatedSiraNo);
            // Girilen yazılır; boşsa boş kalır (varsayılan yalnız okumada, türüne göre — gümüş / döviz HAS olmaz) (#47)
            request.input("BAGLI_PARA_KODU", sql.VarChar(5), toNullableString(data.bagliParaKodu, 5));
            request.input("GRAMAJ", sql.Float, toFloat(data.gramaj, 0));
            request.input("HAS_ORANI", sql.Float, toFloat(data.hasOrani, 0));
            request.input("ISCILIK", sql.Float, toFloat(data.iscilik, 0));
            request.input("DOVIZ_ALIS_HUCRE_ORANI", sql.Float, toFloat(data.dovizAlisHucreOrani, 1));
            request.input("DOVIZ_SATIS_HUCRE_ORANI", sql.Float, toFloat(data.dovizSatisHucreOrani, 1));
            request.input("EFEKTIF_ALIS_HUCRE_ORANI", sql.Float, toFloat(data.efektifAlisHucreOrani, 1));
            request.input("EFEKTIF_SATIS_HUCRE_ORANI", sql.Float, toFloat(data.efektifSatisHucreOrani, 1));
            request.input("EFEKTIF_ALIM_HESABI", sql.Char(20), toNullableString(data.efektifAlimHesabi, 20));
            request.input("EFEKTIF_SATIM_HESABI", sql.Char(20), toNullableString(data.efektifSatimHesabi, 20));
            request.input("EFEKTIF_DEPO_HESABI", sql.Char(20), toNullableString(data.efektifDepoHesabi, 20));
            request.input("EFEKTIF_VAZIYET_HESABI", sql.Char(20), toNullableString(data.efektifVaziyetHesabi, 20));
            request.input("DOVIZ_ALIM_HESABI", sql.Char(20), toNullableString(data.dovizAlimHesabi, 20));
            request.input("DOVIZ_SATIM_HESABI", sql.Char(20), toNullableString(data.dovizSatimHesabi, 20));
            request.input("DOVIZ_DEPO_HESABI", sql.Char(20), toNullableString(data.dovizDepoHesabi, 20));
            request.input("DOVIZ_VAZIYET_HESABI", sql.Char(20), toNullableString(data.dovizVaziyetHesabi, 20));
            request.input("ALIM_SATIM_KUR_FARKI", sql.Float, toFloat(data.alimSatimKurFarki, 0));
            request.input("XML_PARA_KODU", sql.Char(20), toNullableString(data.xmlParaKodu, 20));
            request.input("MUHASEBE_SIRA_NO", sql.Int, data.muhasebeSiraNo !== undefined && data.muhasebeSiraNo !== null ? toInt(data.muhasebeSiraNo) : null);
            request.input("HAS_ALIS_KATSAYISI", sql.Float, toFloat(data.hasAlisKatsayisi, 0));
            request.input("HAS_SATIS_KATSAYISI", sql.Float, toFloat(data.hasSatisKatsayisi, 0));
            request.input("BIRIM", sql.TinyInt, normalizeBirim(data.urunTipi, data.birim));
            request.input("URUN_TIPI", sql.TinyInt, toInt(data.urunTipi, 0));
            const insertQuery = `
        INSERT INTO [dbo].[TODVZ_PARA] (
          [KOD],
          [AD],
          [PARITE_ISLEMI],
          [SIRA_NO],
          [BAGLI_PARA_KODU],
          [GRAMAJ],
          [HAS_ORANI],
          [ISCILIK],
          [DOVIZ_ALIS_HUCRE_ORANI],
          [DOVIZ_SATIS_HUCRE_ORANI],
          [EFEKTIF_ALIS_HUCRE_ORANI],
          [EFEKTIF_SATIS_HUCRE_ORANI],
          [EFEKTIF_ALIM_HESABI],
          [EFEKTIF_SATIM_HESABI],
          [EFEKTIF_DEPO_HESABI],
          [EFEKTIF_VAZIYET_HESABI],
          [DOVIZ_ALIM_HESABI],
          [DOVIZ_SATIM_HESABI],
          [DOVIZ_DEPO_HESABI],
          [DOVIZ_VAZIYET_HESABI],
          [ALIM_SATIM_KUR_FARKI],
          [XML_PARA_KODU],
          [MUHASEBE_SIRA_NO],
          [HAS_ALIS_KATSAYISI],
          [HAS_SATIS_KATSAYISI],
          [BIRIM],
          [URUN_TIPI]
        )
        VALUES (
          @KOD,
          @AD,
          @PARITE_ISLEMI,
          @SIRA_NO,
          @BAGLI_PARA_KODU,
          @GRAMAJ,
          @HAS_ORANI,
          @ISCILIK,
          @DOVIZ_ALIS_HUCRE_ORANI,
          @DOVIZ_SATIS_HUCRE_ORANI,
          @EFEKTIF_ALIS_HUCRE_ORANI,
          @EFEKTIF_SATIS_HUCRE_ORANI,
          @EFEKTIF_ALIM_HESABI,
          @EFEKTIF_SATIM_HESABI,
          @EFEKTIF_DEPO_HESABI,
          @EFEKTIF_VAZIYET_HESABI,
          @DOVIZ_ALIM_HESABI,
          @DOVIZ_SATIM_HESABI,
          @DOVIZ_DEPO_HESABI,
          @DOVIZ_VAZIYET_HESABI,
          @ALIM_SATIM_KUR_FARKI,
          @XML_PARA_KODU,
          @MUHASEBE_SIRA_NO,
          @HAS_ALIS_KATSAYISI,
          @HAS_SATIS_KATSAYISI,
          @BIRIM,
          @URUN_TIPI
        );
        SELECT CAST(SCOPE_IDENTITY() AS INT) AS [PARA_ID];
      `;
            const result = await request.query(insertQuery);
            const newId = result.recordset[0]?.PARA_ID;
            const created = await ParaSqlRepository.findById(newId, dbContext);
            if (!created) {
                throw ApiError.internal("Ürün / Para birimi tanımlandı fakat kayıt bilgisi okunamadı.");
            }
            return created;
        }
        catch (error) {
            logger.error("ParaSqlRepository.create error:", error);
            throw error;
        }
    }
    static async update(id, data, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            const request = pool.request();
            request.input("PARA_ID", sql.Int, parseInt(String(id), 10));
            request.input("KOD", sql.VarChar(5), (data.kod || "").trim().slice(0, 5));
            request.input("AD", sql.VarChar(200), (data.ad || "").trim().slice(0, 200));
            request.input("PARITE_ISLEMI", sql.TinyInt, toInt(data.pariteIslemi, 0));
            request.input("SIRA_NO", sql.Int, toInt(data.siraNo, 0));
            // Girilen yazılır; boşsa boş kalır (varsayılan yalnız okumada, türüne göre — gümüş / döviz HAS olmaz) (#47)
            request.input("BAGLI_PARA_KODU", sql.VarChar(5), toNullableString(data.bagliParaKodu, 5));
            request.input("GRAMAJ", sql.Float, toFloat(data.gramaj, 0));
            request.input("HAS_ORANI", sql.Float, toFloat(data.hasOrani, 0));
            request.input("ISCILIK", sql.Float, toFloat(data.iscilik, 0));
            request.input("DOVIZ_ALIS_HUCRE_ORANI", sql.Float, toFloat(data.dovizAlisHucreOrani, 1));
            request.input("DOVIZ_SATIS_HUCRE_ORANI", sql.Float, toFloat(data.dovizSatisHucreOrani, 1));
            request.input("EFEKTIF_ALIS_HUCRE_ORANI", sql.Float, toFloat(data.efektifAlisHucreOrani, 1));
            request.input("EFEKTIF_SATIS_HUCRE_ORANI", sql.Float, toFloat(data.efektifSatisHucreOrani, 1));
            request.input("EFEKTIF_ALIM_HESABI", sql.Char(20), toNullableString(data.efektifAlimHesabi, 20));
            request.input("EFEKTIF_SATIM_HESABI", sql.Char(20), toNullableString(data.efektifSatimHesabi, 20));
            request.input("EFEKTIF_DEPO_HESABI", sql.Char(20), toNullableString(data.efektifDepoHesabi, 20));
            request.input("EFEKTIF_VAZIYET_HESABI", sql.Char(20), toNullableString(data.efektifVaziyetHesabi, 20));
            request.input("DOVIZ_ALIM_HESABI", sql.Char(20), toNullableString(data.dovizAlimHesabi, 20));
            request.input("DOVIZ_SATIM_HESABI", sql.Char(20), toNullableString(data.dovizSatimHesabi, 20));
            request.input("DOVIZ_DEPO_HESABI", sql.Char(20), toNullableString(data.dovizDepoHesabi, 20));
            request.input("DOVIZ_VAZIYET_HESABI", sql.Char(20), toNullableString(data.dovizVaziyetHesabi, 20));
            request.input("ALIM_SATIM_KUR_FARKI", sql.Float, toFloat(data.alimSatimKurFarki, 0));
            request.input("XML_PARA_KODU", sql.Char(20), toNullableString(data.xmlParaKodu, 20));
            request.input("MUHASEBE_SIRA_NO", sql.Int, data.muhasebeSiraNo !== undefined && data.muhasebeSiraNo !== null ? toInt(data.muhasebeSiraNo) : null);
            request.input("HAS_ALIS_KATSAYISI", sql.Float, toFloat(data.hasAlisKatsayisi, 0));
            request.input("HAS_SATIS_KATSAYISI", sql.Float, toFloat(data.hasSatisKatsayisi, 0));
            request.input("BIRIM", sql.TinyInt, normalizeBirim(data.urunTipi, data.birim));
            request.input("URUN_TIPI", sql.TinyInt, toInt(data.urunTipi, 0));
            const updateQuery = `
        UPDATE [dbo].[TODVZ_PARA]
        SET
          [KOD] = @KOD,
          [AD] = @AD,
          [PARITE_ISLEMI] = @PARITE_ISLEMI,
          [SIRA_NO] = @SIRA_NO,
          [BAGLI_PARA_KODU] = @BAGLI_PARA_KODU,
          [GRAMAJ] = @GRAMAJ,
          [HAS_ORANI] = @HAS_ORANI,
          [ISCILIK] = @ISCILIK,
          [DOVIZ_ALIS_HUCRE_ORANI] = @DOVIZ_ALIS_HUCRE_ORANI,
          [DOVIZ_SATIS_HUCRE_ORANI] = @DOVIZ_SATIS_HUCRE_ORANI,
          [EFEKTIF_ALIS_HUCRE_ORANI] = @EFEKTIF_ALIS_HUCRE_ORANI,
          [EFEKTIF_SATIS_HUCRE_ORANI] = @EFEKTIF_SATIS_HUCRE_ORANI,
          [EFEKTIF_ALIM_HESABI] = @EFEKTIF_ALIM_HESABI,
          [EFEKTIF_SATIM_HESABI] = @EFEKTIF_SATIM_HESABI,
          [EFEKTIF_DEPO_HESABI] = @EFEKTIF_DEPO_HESABI,
          [EFEKTIF_VAZIYET_HESABI] = @EFEKTIF_VAZIYET_HESABI,
          [DOVIZ_ALIM_HESABI] = @DOVIZ_ALIM_HESABI,
          [DOVIZ_SATIM_HESABI] = @DOVIZ_SATIM_HESABI,
          [DOVIZ_DEPO_HESABI] = @DOVIZ_DEPO_HESABI,
          [DOVIZ_VAZIYET_HESABI] = @DOVIZ_VAZIYET_HESABI,
          [ALIM_SATIM_KUR_FARKI] = @ALIM_SATIM_KUR_FARKI,
          [XML_PARA_KODU] = @XML_PARA_KODU,
          [MUHASEBE_SIRA_NO] = @MUHASEBE_SIRA_NO,
          [HAS_ALIS_KATSAYISI] = @HAS_ALIS_KATSAYISI,
          [HAS_SATIS_KATSAYISI] = @HAS_SATIS_KATSAYISI,
          [BIRIM] = @BIRIM,
          [URUN_TIPI] = @URUN_TIPI
        WHERE [PARA_ID] = @PARA_ID;
      `;
            await request.query(updateQuery);
            return ParaSqlRepository.findById(id, dbContext);
        }
        catch (error) {
            logger.error(`ParaSqlRepository.update(${id}) error:`, error);
            throw error;
        }
    }
    static async delete(id, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            const parsedId = parseInt(String(id), 10);
            // 1. Check if movement records exist in TODVZ_HESAP_HAREKETI
            try {
                const hareketCheck = await pool
                    .request()
                    .input("paraId", sql.Int, parsedId)
                    .query("SELECT COUNT(*) as COUNT FROM [dbo].[TODVZ_HESAP_HAREKETI] WHERE [PARA_ID] = @paraId");
                if (hareketCheck.recordset[0]?.COUNT > 0) {
                    throw ApiError.badRequest("Bu ürüne / para birimine ait hesap veya kasa hareketleri bulunmaktadır. Geçmiş hareketleri olan tanımlar sistem bütünlüğü açısından silinemez.");
                }
            }
            catch (checkErr) {
                if (checkErr instanceof ApiError)
                    throw checkErr;
            }
            // 2. Check if product / currency is assigned to any Vezne (TODVZ_VEZNE)
            try {
                const vezneCheck = await pool
                    .request()
                    .input("paraId", sql.Int, parsedId)
                    .query("SELECT COUNT(*) as COUNT FROM [dbo].[TODVZ_VEZNE] WHERE [PARA_ID] = @paraId");
                if (vezneCheck.recordset[0]?.COUNT > 0) {
                    throw ApiError.badRequest("Bu ürüne / para birimine bağlı vezne tanımları bulunmaktadır. Önce ilgili veznelerdeki para birimini değiştiriniz.");
                }
            }
            catch (checkErr) {
                if (checkErr instanceof ApiError)
                    throw checkErr;
            }
            // 3. Check if banknot records exist
            try {
                const banknotCheck = await pool
                    .request()
                    .input("paraId", sql.Int, parsedId)
                    .query("SELECT COUNT(*) as COUNT FROM [dbo].[TODVZ_BANKNOT] WHERE [PARA_ID] = @paraId");
                if (banknotCheck.recordset[0]?.COUNT > 0) {
                    throw ApiError.badRequest("Bu ürüne ait tanımlı banknotlar bulunmaktadır. Önce banknot tanımlarını siliniz.");
                }
            }
            catch (checkErr) {
                if (checkErr instanceof ApiError)
                    throw checkErr;
            }
            // 4. Anahtarsız vezne bağlantıları (barkodlu ürün stoğu, perakende stok satırı, bakiye düzeltmesi): silinirse raporda kodsuz satır kalır
            const stokEngeli = await paraStokBaglantisiHatasi(pool, parsedId);
            if (stokEngeli)
                throw ApiError.badRequest(stokEngeli);
            // 5. Clean up auxiliary tables like TODVZ_KUR and delete from TODVZ_PARA
            const transaction = new sql.Transaction(pool);
            await transaction.begin();
            try {
                const req1 = new sql.Request(transaction);
                req1.input("paraId", sql.Int, parsedId);
                await req1.query("DELETE FROM [dbo].[TODVZ_KUR] WHERE [PARA_ID] = @paraId");
                const req2 = new sql.Request(transaction);
                req2.input("paraId", sql.Int, parsedId);
                const result = await req2.query("DELETE FROM [dbo].[TODVZ_PARA] WHERE [PARA_ID] = @paraId");
                await transaction.commit();
                return (result.rowsAffected[0] || 0) > 0;
            }
            catch (txErr) {
                await transaction.rollback();
                throw txErr;
            }
        }
        catch (error) {
            logger.error(`ParaSqlRepository.delete(${id}) error:`, error);
            if (error instanceof ApiError) {
                throw error;
            }
            const msg = error?.message || "";
            if (error?.number === 547 || msg.includes("REFERENCE constraint") || msg.includes("FOREIGN KEY")) {
                if (msg.includes("TODVZ_HESAP_HAREKETI")) {
                    throw ApiError.badRequest("Bu ürüne / para birimine ait hesap veya kasa hareketleri bulunmaktadır. Geçmiş hareketleri olan ürünler silinemez.");
                }
                if (msg.includes("TODVZ_ALTIN_URUN") || msg.includes("TODVZ_OZEL_URUN")) {
                    throw ApiError.badRequest("Bu ürün tanımına bağlı barkodlu altın veya özel ürünler bulunmaktadır. Önce ilgili ürünleri siliniz.");
                }
                if (msg.includes("TODVZ_VEZNE")) {
                    throw ApiError.badRequest("Bu ürün tanımına bağlı vezneler bulunmaktadır. Önce vezne tanımlarını düzenleyiniz.");
                }
                throw ApiError.badRequest("Bu ürün tanımına bağlı ilişkili hareket veya belge kayıtları bulunduğu için silinemez.");
            }
            throw error;
        }
    }
}
