import sql from "mssql";
import { logger } from "../../utils/logger.js";
import { GECICI_GIDEN_DURUMLARI } from "./fisAktarimTur.js";
import { kolonlar, satirEkle } from "./fisAktarimOrtak.js";
/**
 * Aktarılan belgenin e-Belge durumu (docs/ALAN_FIS_AKTARIM.md §4.6, FA3).
 * e-Belge hedef alandan (R) gönderilir. Kaynak alanda (A) GİB'e gönderilmiş belgenin kayıtları — giden kutusu (TODVZ_EBELGE_GIDEN,
 * KAYNAK_FIS_ID = "<evrakTuru>:<belgeId>:…") ve kaynak sonucu (TODVZ_EBELGE_KAYNAK, ANAHTAR aynı biçim) — R'deki kopyanın kimliğiyle
 * R'ye yazılır; R'de de "gönderildi" görünür ve yeniden gönderilemez (ebelgeGonderimKilidi.gibeGonderildiMi).
 */
const tabloVar = async (pool, tablo) => Number((await pool.request().query(`SELECT CASE WHEN OBJECT_ID('dbo.${tablo}','U') IS NULL THEN 0 ELSE 1 END AS V`)).recordset?.[0]?.V) === 1;
/**
 * Belgenin gönderimi sürüyor mu (kuyrukta / sonucu bekleniyor ya da gönderim için ayrılmış: kaynak kaydı GONDERILIYOR): bu sırada
 * aktarılmaz, sonuç kaynak alana yazılacak. Kaynak kaydının ayrılması giden kaydından önce yapıldığı için ikisine de bakılır.
 */
export const gonderimSuruyor = async (pool, evrakTuru, belgeId) => {
    const giden = await tabloVar(pool, "TODVZ_EBELGE_GIDEN");
    const kaynak = await tabloVar(pool, "TODVZ_EBELGE_KAYNAK");
    if (!giden && !kaynak)
        return false;
    const kosullar = [
        giden
            ? `EXISTS (SELECT 1 FROM dbo.TODVZ_EBELGE_GIDEN WHERE KAYNAK_FIS_ID LIKE @K AND GONDERIM_DURUMU IN (${GECICI_GIDEN_DURUMLARI.map((d) => `'${d}'`).join(",")}))`
            : "",
        kaynak ? `EXISTS (SELECT 1 FROM dbo.TODVZ_EBELGE_KAYNAK WHERE ANAHTAR LIKE @K AND DURUM='GONDERILIYOR')` : "",
    ].filter(Boolean);
    const r = await pool
        .request()
        .input("K", sql.VarChar(60), `${evrakTuru}:${belgeId}:%`)
        .query(`SELECT CASE WHEN ${kosullar.join(" OR ")} THEN 1 ELSE 0 END AS V`);
    return Number(r.recordset?.[0]?.V) === 1;
};
const anahtarDegistir = (anahtar, evrakTuru, kaynakId, hedefId) => {
    const onek = `${evrakTuru}:${kaynakId}:`;
    return anahtar.startsWith(onek) ? `${evrakTuru}:${hedefId}:${anahtar.slice(onek.length)}` : anahtar;
};
/**
 * Kaynaktaki e-Belge kayıtlarını hedefteki kopyanın anahtarıyla yazar. Hedefte aynı UUID / belge no / anahtar varsa o kayıt atlanır
 * (hedefin kendi kaydına dokunulmaz; yeniden çalıştırılabilir). Atlanan kayıtların açıklaması döner. Bir kayıt yazılamazsa hata atılır:
 * GİB'e gitmiş belge hedefte "gönderilmedi" görünüp ikinci kez gönderilmesin; aktarım uyarıda kalır, sonraki geçişte tamamlanır.
 */
export const ebelgeKayitlariniKopyala = async (kaynakPool, hedefPool, evrakTuru, kaynakId, hedefId) => {
    const atlanan = [];
    const hatalar = [];
    const desen = `${evrakTuru}:${kaynakId}:%`;
    if ((await tabloVar(kaynakPool, "TODVZ_EBELGE_GIDEN")) && (await tabloVar(hedefPool, "TODVZ_EBELGE_GIDEN"))) {
        const giden = (await kaynakPool.request().input("K", sql.VarChar(60), desen).query(`SELECT * FROM dbo.TODVZ_EBELGE_GIDEN WHERE KAYNAK_FIS_ID LIKE @K`))
            .recordset || [];
        for (const g of giden) {
            const varMi = await hedefPool
                .request()
                .input("U", sql.NVarChar(100), String(g.UUID ?? ""))
                .input("B", sql.NVarChar(100), String(g.BELGE_NO ?? ""))
                .query(`SELECT COUNT(*) AS N FROM dbo.TODVZ_EBELGE_GIDEN WHERE UUID=@U OR (LEN(@B)>0 AND BELGE_NO=@B)`);
            if (Number(varMi.recordset?.[0]?.N) > 0) {
                atlanan.push(`e-Belge ${g.BELGE_NO || g.UUID} hedefte zaten var`);
                continue;
            }
            try {
                await satirEkle(hedefPool, "TODVZ_EBELGE_GIDEN", g, { KAYNAK_FIS_ID: anahtarDegistir(String(g.KAYNAK_FIS_ID ?? ""), evrakTuru, kaynakId, hedefId) });
            }
            catch (err) {
                logger.warn(`[Fiş aktarımı] Giden kaydı hedefe yazılamadı (${g.UUID}): ${err?.message || err}`);
                hatalar.push(`e-Belge ${String(g.BELGE_NO || g.UUID || "").trim()} gönderim kaydı hedefe yazılamadı: ${err?.message || err}`);
            }
        }
    }
    if ((await tabloVar(kaynakPool, "TODVZ_EBELGE_KAYNAK")) && (await tabloVar(hedefPool, "TODVZ_EBELGE_KAYNAK"))) {
        const kaynakK = await kolonlar(hedefPool, "TODVZ_EBELGE_KAYNAK");
        if (kaynakK.some((k) => k.ad === "ANAHTAR")) {
            const satirlar = (await kaynakPool.request().input("K", sql.VarChar(60), desen).query(`SELECT * FROM dbo.TODVZ_EBELGE_KAYNAK WHERE ANAHTAR LIKE @K`))
                .recordset || [];
            for (const s of satirlar) {
                const yeni = anahtarDegistir(String(s.ANAHTAR ?? ""), evrakTuru, kaynakId, hedefId);
                const varMi = await hedefPool.request().input("A", sql.VarChar(200), yeni).query(`SELECT COUNT(*) AS N FROM dbo.TODVZ_EBELGE_KAYNAK WHERE ANAHTAR=@A`);
                if (Number(varMi.recordset?.[0]?.N) > 0)
                    continue;
                try {
                    await satirEkle(hedefPool, "TODVZ_EBELGE_KAYNAK", s, { ANAHTAR: yeni });
                }
                catch (err) {
                    hatalar.push(`e-Belge ${String(s.BELGE_NO || yeni).trim()} durum kaydı hedefe yazılamadı: ${err?.message || err}`);
                }
            }
        }
    }
    if (hatalar.length)
        throw new Error(hatalar.join("; "));
    return atlanan;
};
