const bulunan = new WeakMap();
export async function kuyumIptalKolonlari(pool) {
    const saklanan = bulunan.get(pool);
    if (saklanan)
        return saklanan;
    const r = (await pool.request().query(`SELECT
    CASE WHEN COL_LENGTH('dbo.TODVZ_SARRAF_FISI','IPTAL') IS NULL THEN 0 ELSE 1 END sarraf,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA','IPTAL') IS NULL THEN 0 ELSE 1 END fatura`)).recordset[0] || {};
    const k = { sarraf: Number(r.sarraf) === 1, fatura: Number(r.fatura) === 1 };
    if (k.sarraf && k.fatura)
        bulunan.set(pool, k);
    return k;
}
/** `ISNULL(<takma ad>.[IPTAL],0)=0` koşulu (kolon yoksa boş). Önüne " AND " eklenmiş hâli için `iptalsizVe`. Saf fonksiyon. */
export const iptalsiz = (kolonVar, takmaAd) => (kolonVar ? `ISNULL(${takmaAd}.[IPTAL], 0) = 0` : "1=1");
export const iptalsizVe = (kolonVar, takmaAd) => (kolonVar ? ` AND ISNULL(${takmaAd}.[IPTAL], 0) = 0` : "");
