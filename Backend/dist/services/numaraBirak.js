import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { sarrafNumarasiGeriVer, seriBoslugunuKapat } from "../models/ebelgeNumarator.js";
import { EbelgeSeriRepository } from "../models/ebelgeSeri.repository.js";
import { FATURA_NO_BICIMI } from "../utils/faturaNo.utils.js";
import { logger } from "../utils/logger.js";
import { EbelgeService } from "./ebelge.service.js";
import { VARSAYILAN_ON_EK } from "./ebelgePerakende.js";
import { hedefteSonrakiNumara } from "./fisAktarim/aktarimNumaraEngeli.js";
import { sirayla, sureli } from "./sarrafF10Belge.js";
const ICE_SURESI_MS = 10_000;
const SERI_TURLERI = ["EArsiv", "EFatura", "EGider"];
/** GİB numarası: 16 hane biçim ve sıranın ilk hanesi 0 (ilk hanesi Fiş Dizayn Tipi olan F1 numarası değil) */
export const gibNumarasi = (v) => {
    const no = String(v ?? "").trim().toUpperCase();
    return FATURA_NO_BICIMI.test(no) && no[7] === "0" ? no : null;
};
/** Belge no programın e-Arşiv / e-Fatura / e-Gider serilerinden birinden mi; hangisinden (tanımlı seriler önce, sonra varsayılan ön ekler) */
async function seriTuru(no, ctx) {
    const seri = no.slice(0, 3);
    for (const t of SERI_TURLERI) {
        const liste = await EbelgeSeriRepository.gecerli(t, ctx).catch(() => []);
        if (liste.some((s) => String(s.seri || "").trim().toUpperCase() === seri))
            return t;
    }
    return SERI_TURLERI.find((t) => VARSAYILAN_ON_EK[t] === seri) ?? null;
}
export async function seriOnBilgisi(no, ctx, tur) {
    const t = tur ?? (await seriTuru(no, ctx));
    if (!t)
        return { no, tur: null, disSon: 0 };
    const disSon = await sureli(EbelgeService.seriIceSonSira(t, no.slice(0, 3), Number(no.slice(3, 7)), ctx), ICE_SURESI_MS).catch((e) => {
        logger.warn(`[Numara bırak] ICE ${no.slice(0, 7)} son numarası alınamadı, yerel kayıtlarla devam: ${e?.message}`);
        return 0;
    });
    return { no, tur: t, disSon };
}
/**
 * Sıranın İÇİNDE çağrılır (`sirayla` tutuluyorken; iç içe `sirayla` kilitlenir). Numara artık hiçbir fişte değilken: aktarım engeli,
 * sonra `seriBoslugunuKapat`. `on` başka bir numara içinse (sıra beklenirken kaydı) seri aynıysa türü ve ICE son numarası kullanılır.
 */
export async function seriBosluguKapatIcinde(no, on, ctx, silinen) {
    const ayniSeri = on.no.slice(0, 7) === no.slice(0, 7);
    const bilgi = ayniSeri ? on : await seriOnBilgisi(no, ctx);
    if (!bilgi.tur)
        return { durum: "YOK", no, kayanlar: [] };
    // Alan geçişi aktarımı (docs/ALAN_FIS_AKTARIM.md): bu alan fişlerini başka alana aktarıyorsa ve orada serinin bu ya da sonraki numarası varsa kaydırılmaz
    const engel = ctx?.dbServer && ctx?.dbName
        ? await hedefteSonrakiNumara({ firmaId: ctx.firmaId, dbServer: ctx.dbServer, dbName: ctx.dbName }, no).catch((e) => `denetlenemedi: ${e?.message || e}`)
        : null;
    if (engel) {
        logger.info(`[Numara bırak] ${no} kaydırılmadı: ${engel}.`);
        return { durum: "AKTARILMIS_FIS", no, kayanlar: [] };
    }
    try {
        const k = await seriBoslugunuKapat(no, bilgi.disSon, ctx, silinen);
        logger.info(`[Numara bırak] ${no}: ${k.sonuc}, GİB son sıra ${k.gibSon}`
            + (k.kayanlar.length ? `, kayanlar: ${k.kayanlar.map((x) => `${x.tur}#${x.id} ${x.eski}→${x.yeni}`).join(", ")}` : ""));
        return { durum: k.sonuc, no, kayanlar: k.kayanlar };
    }
    catch (e) {
        logger.error(`[Numara bırak] ${no} sonrası numaralar kaydırılamadı:`, e);
        return { durum: "HATA", no, kayanlar: [], hata: String(e?.message || e) };
    }
}
/** Ekrandaki iletinin numara kısmı (iptal / silme iletisinin sonuna eklenir); YOK'ta boş */
export function numaraMesaji(s) {
    const no = s.no ?? "";
    const k = s.kayanlar;
    switch (s.durum) {
        case "KAYDIRILDI":
            if (!k.length)
                return `${no} numarası serbest kaldı; sıradaki belgeye verilecek.`;
            return `${no} numarası serbest kaldı; GİB'e gitmemiş ${k.length} fişin numarası birer geri kaydı (${k[0].eski} → ${k[0].yeni}${k.length > 1 ? ` … ${k[k.length - 1].eski} → ${k[k.length - 1].yeni}` : ""}).`;
        case "GIB_SIRASI":
            return `${no} numarası ya da serinin daha büyük bir numarası GİB'e gönderildiği için numaralar kaydırılmadı; seride boşluk kalır.`;
        case "NUMARA_KULLANIMDA":
            return `${no} numarası başka bir fişte de kayıtlı; numaralar kaydırılmadı.`;
        case "AKTARILMIS_FIS":
            return `${no}: fiş ya da sonraki fişlerden biri Fiş Aktarma Alanı ile ortak numaralı; numaralar kaydırılmadı, seride boşluk kalır.`;
        case "GONDERILMIS_FIS":
            return `${no}: sonraki fişlerden biri GİB'e gönderilmiş ya da gönderiliyor; numaralar kaydırılmadı, seride boşluk kalır.`;
        case "HATA":
            return `${no} sonrası fişlerin numarası kaydırılamadı${s.hata ? ` (${s.hata})` : ""}; seride boşluk kalabilir.`;
        default:
            return "";
    }
}
/**
 * Sarraf kaydı hata verdi, ayrılan numara fişe yazılmadı (NB3). Sıranın İÇİNDE çağrılır. Önce sayaç geri verilir; araya başka numara girdiği
 * için verilemezse boşluk kaydırmayla kapatılır (fiş aslında yazıldıysa sonuç NUMARA_KULLANIMDA olur, hiçbir şey kaymaz). Hata fırlatmaz.
 */
export async function ayrilanNumarayiBirakIcinde(belgeTuru, no, disSon, ctx) {
    const n = gibNumarasi(no);
    if (!n)
        return { durum: "YOK", no: null, kayanlar: [] };
    if (await sarrafNumarasiGeriVer(belgeTuru, n, ctx))
        return { durum: "KAYDIRILDI", no: n, kayanlar: [] };
    const s = await seriBosluguKapatIcinde(n, { no: n, tur: belgeTuru, disSon }, ctx);
    logger.info(`[Numara bırak] Kaydedilemeyen Sarraf fişinin numarası ${n} sayaca geri verilemedi (araya başka numara girdi); kaydırma: ${s.durum}.`);
    return s;
}
/**
 * Ticari satış fişinin silinmesi + numarasının bırakılması (NB2). Numara silmeden önce okunur; silme ve kaydırma F10 numara ayırmasıyla
 * aynı sırada yapılır. Silme hata verirse hiçbir şey değişmez; kaydırma olmazsa fiş yine silinmiştir (ileti sebebi yazar).
 */
export async function silerekNumarayiBirak(fisId, sil, ctx) {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    const oku = async () => gibNumarasi((await pool.request().input("ID", sql.Int, fisId)
        .query(`SELECT RTRIM(FATURA_NO) AS NO FROM dbo.TODVZ_FATURA WHERE FATURA_ID = @ID`)).recordset[0]?.NO);
    const ilk = await oku().catch(() => null);
    const on = ilk ? await seriOnBilgisi(ilk, ctx) : { no: "", tur: null, disSon: 0 };
    return sirayla(ctx, async () => {
        const no = await oku();
        const sonuc = await sil();
        const numara = no ? await seriBosluguKapatIcinde(no, on, ctx, { tur: "F", id: fisId }) : { durum: "YOK", no: null, kayanlar: [] };
        return { sonuc, numara };
    });
}
/** Fişin numara kolonu ve Kaynak anahtarının başı */
const FIS = {
    sarraf: { tablo: "dbo.TODVZ_SARRAF_FISI", id: "SARRAF_FISI_ID", kolon: "IRSALIYE_NO", bos: "NULL", anahtar: "0", silinen: "S" },
    // FATURA_NO NOT NULL
    perakende: { tablo: "dbo.TODVZ_FATURA", id: "FATURA_ID", kolon: "FATURA_NO", bos: "''", anahtar: "98", silinen: "F" },
};
/**
 * İptal edilmiş fişin numarasını bırakır (NB1, NB2). Fiş iptal olarak durur; numarası boşalır, serinin sonraki gitmemiş fişleri birer geri
 * kayar. Kaydırma olmazsa (GİB sırası, gönderilmiş sonraki fiş, aktarım…) numara fişe geri yazılır. Hata fırlatmaz: iptal zaten yapılmıştır.
 * Numara önce sıraya girmeden (seri + ICE son numarası için), sonra sırada yeniden okunur (beklerken Shift+F2 kaydırmış olabilir).
 */
export async function iptalFisininNumarasiniBirak(tur, fisId, ctx) {
    const f = FIS[tur];
    let ilk = null;
    try {
        const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
        const oku = async () => {
            const x = (await pool.request().input("ID", sql.Int, fisId).query(`SELECT RTRIM(ISNULL(${f.kolon}, '')) AS NO, CAST(ISNULL(IPTAL, 0) AS INT) AS IPTAL FROM ${f.tablo} WHERE ${f.id} = @ID`)).recordset[0];
            return x && Number(x.IPTAL) === 1 ? gibNumarasi(x.NO) : null;
        };
        ilk = await oku();
        if (!ilk)
            return { durum: "YOK", no: null, kayanlar: [] };
        const on = await seriOnBilgisi(ilk, ctx);
        if (!on.tur)
            return { durum: "YOK", no: ilk, kayanlar: [] };
        return await sirayla(ctx, async () => {
            const no = await oku();
            if (!no)
                return { durum: "YOK", no: null, kayanlar: [] };
            const yaz = (yeni) => pool.request().input("ID", sql.Int, fisId).input("NO", sql.VarChar(16), no)
                .query(yeni === null
                ? `UPDATE ${f.tablo} SET ${f.kolon} = ${f.bos} WHERE ${f.id} = @ID AND ISNULL(IPTAL, 0) = 1 AND RTRIM(${f.kolon}) = @NO`
                : `UPDATE ${f.tablo} SET ${f.kolon} = @NO WHERE ${f.id} = @ID AND ISNULL(IPTAL, 0) = 1 AND RTRIM(ISNULL(${f.kolon}, '')) = ''`);
            await yaz(null);
            const s = await seriBosluguKapatIcinde(no, on, ctx, { tur: f.silinen, id: fisId });
            if (s.durum === "KAYDIRILDI") {
                // Gönderilmemiş Kaynak kaydı eski numarayı taşımasın (listede iptal satırının numarası olarak görünürdü)
                await pool.request().input("K", sql.VarChar(60), `${f.anahtar}:${fisId}:%`).query(`
          IF OBJECT_ID('dbo.TODVZ_EBELGE_KAYNAK','U') IS NOT NULL
            EXEC sp_executesql N'DELETE FROM dbo.TODVZ_EBELGE_KAYNAK WHERE ANAHTAR LIKE @K AND DURUM IN (''GONDERILMEDI'', ''HATA'')', N'@K VARCHAR(60)', @K = @K;`)
                    .catch((e) => logger.warn(`[Numara bırak] ${tur} #${fisId} Kaynak kaydı temizlenemedi: ${e?.message}`));
                logger.info(`[Numara bırak] İptal edilen ${tur} fişi #${fisId}: ${no} serbest bırakıldı.`);
            }
            else {
                await yaz(no).catch((e) => logger.error(`[Numara bırak] ${tur} #${fisId} numarası (${no}) fişe geri yazılamadı:`, e));
            }
            return s;
        });
    }
    catch (e) {
        logger.error(`[Numara bırak] İptal edilen ${tur} fişi #${fisId} (${ilk}) numarası bırakılamadı:`, e);
        return { durum: "HATA", no: ilk, kayanlar: [], hata: String(e?.message || e) };
    }
}
