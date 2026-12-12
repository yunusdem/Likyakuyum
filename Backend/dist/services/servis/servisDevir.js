import sql from "mssql";
import { getAdminPool } from "../../config/adminDb.config.js";
import { AdminLogSqlRepository } from "../../models/admin/adminLogSql.repository.js";
import { DevirSqlRepository } from "../../models/admin/devirSql.repository.js";
import { ApiError } from "../../utils/ApiError.js";
import { logger } from "../../utils/logger.js";
import { DevirService } from "../devir/devir.service.js";
import { DestekService } from "../destek/destek.service.js";
let kolonVar = null;
const kolonVarMi = async () => {
    if (kolonVar)
        return true;
    const pool = await getAdminPool();
    const r = await pool.request().query(`SELECT CASE WHEN COL_LENGTH('dbo.ADM_DEVIR', 'SILME_ACIK') IS NULL THEN 0 ELSE 1 END AS VAR`);
    kolonVar = Number(r.recordset[0]?.VAR) === 1;
    return kolonVar;
};
/** Kaynak (eski yıl) firmanın geçerli, bitmiş devri ve eşi */
const eskiYilGrubu = async (firmaId) => {
    const d = await DevirSqlRepository.kaynaktanGecerli(firmaId);
    if (!d || d.durum !== "TAMAM")
        return [];
    const grup = [d];
    if (d.esDevirId) {
        const e = await DevirSqlRepository.getir(d.esDevirId);
        if (e && e.durum === "TAMAM")
            grup.push(e);
    }
    return grup;
};
const silmeAcikligi = async (devirId) => {
    if (!(await kolonVarMi()))
        return { acik: null, acan: null };
    const pool = await getAdminPool();
    const r = await pool.request().input("id", sql.Int, devirId).query(`SELECT SILME_ACIK, SILME_ACAN FROM dbo.ADM_DEVIR WHERE DEVIR_ID = @id`);
    return { acik: r.recordset[0]?.SILME_ACIK ?? null, acan: r.recordset[0]?.SILME_ACAN ?? null };
};
const trGun = (d) => new Date(d.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
export const ServisDevir = {
    async durum(firmaId) {
        const grup = await eskiYilGrubu(firmaId);
        const d = grup[0];
        if (!d)
            return { eskiYil: false, kilitli: false, devirId: null, yeniYil: null, hedefFirmaKodu: null, hedefDbName: null, silmeAcik: null, silmeAcan: null };
        const a = await silmeAcikligi(d.devirId);
        return {
            eskiYil: true,
            kilitli: !a.acik,
            devirId: d.devirId,
            yeniYil: d.yeniYil,
            hedefFirmaKodu: d.hedefFirmaKodu,
            hedefDbName: d.hedefDbName,
            silmeAcik: a.acik,
            silmeAcan: a.acan,
        };
    },
    /** Silme başlamadan: eski yılda kilit açık değilse durdurur */
    async kilitliyseEngelle(firmaId) {
        const d = await this.durum(firmaId);
        if (d.eskiYil && d.kilitli) {
            throw ApiError.forbidden(`Bu veritabanının ${d.yeniYil} yılına devri yapılmış; devredilmiş geçmişte silme kilitli. Silme için Likya destek ekibinin kilidi açması gerekir.`);
        }
        return d;
    },
    /** Admin: "Devredilmiş geçmişi aç / kapat" — eş alanların (R + A) devirleri birlikte */
    async kilitYaz(adminId, adminAd, firmaId, ac) {
        if (!(await kolonVarMi()))
            throw ApiError.badRequest("Merkez veritabanı güncel değil (göç 007_servis_silme çalıştırılmamış).");
        const grup = await eskiYilGrubu(firmaId);
        if (!grup.length)
            throw ApiError.badRequest("Bu firma devri yapılmış bir eski yıl değil; kilit yok.");
        const pool = await getAdminPool();
        for (const d of grup) {
            await pool
                .request()
                .input("id", sql.Int, d.devirId)
                .input("acan", sql.NVarChar(100), ac ? adminAd.slice(0, 100) : null)
                .query(`UPDATE dbo.ADM_DEVIR SET SILME_ACIK = ${ac ? "GETDATE()" : "NULL"}, SILME_ACAN = @acan WHERE DEVIR_ID = @id`);
            await AdminLogSqlRepository.islemLogu({
                adminId,
                islem: ac ? "DEVIR_SILME_KILIDI_ACILDI" : "DEVIR_SILME_KILIDI_KAPATILDI",
                hedefTur: "FIRMA",
                hedefId: d.kaynakFirmaId,
                yeni: { devirId: d.devirId, yeniYil: d.yeniYil, hedef: d.hedefFirmaKodu },
            });
        }
        return this.durum(firmaId);
    },
    /**
     * Eski yılda silme bittikten sonra Devri Yenile (V16): devrin kayıtlı seçimleriyle, eş alanlar birlikte. İş bitene kadar beklenir.
     * Hata fırlatmaz; yenilenemediyse nedeni döner ve bildirimi gönderir (V17).
     */
    async yenile(firmaId, yapan, bilgi) {
        const grup = await eskiYilGrubu(firmaId);
        if (!grup.length)
            return { yenilendi: false, hata: null };
        const ilk = grup[0];
        const s = (ilk.secenekler || {});
        let hata = null;
        try {
            const is = await DevirService.yenile(yapan, firmaId, {
                kesim: typeof s.kesim === "string" && s.kesim ? s.kesim.slice(0, 10) : trGun(new Date(ilk.kesim)),
                maliyetYontemi: s.maliyetYontemi,
                numaratorYontemi: s.numaratorYontemi,
                ticariMaliyet: s.ticariMaliyet,
                firmalar: grup.map((d) => ({
                    firmaId: d.kaynakFirmaId,
                    haric: d.secenekler?.haric || {},
                    kayitsizMusteri: d.secenekler?.kayitsizMusteri !== false,
                })),
            });
            // İş arka planda koşar; 30 dakikaya kadar beklenir
            const son = Date.now() + 30 * 60_000;
            let durum = DevirService.isDurumu(is.isId);
            while (durum.durum === "CALISIYOR" && Date.now() < son) {
                await bekle(2000);
                durum = DevirService.isDurumu(is.isId);
            }
            if (durum.durum === "CALISIYOR")
                hata = "Devri Yenile 30 dakikada bitmedi; panelden durumunu izleyin.";
            else if (durum.durum === "HATA")
                hata = durum.hata || "Devri Yenile hata verdi.";
        }
        catch (err) {
            hata = String(err?.message || err).slice(0, 1500);
        }
        if (hata) {
            logger.error(`[SERVIS] Silme #${bilgi.silmeId} sonrası Devri Yenile yapılamadı (firma ${firmaId}): ${hata}`);
            void DestekService.sistemOlayi({
                firmaId,
                olay: "DEVIR_YENILEME",
                baslik: "Silmeden sonra devir yenilenemedi",
                metin: `${bilgi.veritabani} veritabanında seçerek silme yapıldı (silme no ${bilgi.silmeId}); silinenler geri alınmadı. ` +
                    `Ardından ${ilk.yeniYil} yılı açılışlarını yenilemek için çalışan Devri Yenile tamamlanamadı: ${hata} ` +
                    `Neden giderildikten sonra Devir ekranından Devri Yenile çalıştırılmalı.`,
                onemli: true,
            });
        }
        return { yenilendi: !hata, hata };
    },
};
