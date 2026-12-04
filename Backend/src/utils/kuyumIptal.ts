import sql from "mssql";

/**
 * Kuyum fişi iptal kolonları (göç 056; docs/EBELGE_IPTAL_YOL_HARITASI.md K8, K22). Sarraf / perakende fişi artık silinmez, IPTAL=1 olur; fiş
 * tablolarından bakiye ya da hareket hesaplayan her ekran iptal fişini silinmiş gibi dışlar (iptal ≡ silme). Göç çalışmamış ve ensure'ı henüz
 * koşmamış veritabanında kolon yoktur: koşul boş kalır.
 *
 * Var olan kolon kaybolmaz: ikisi de bulununca havuz başına saklanır; eksikse her çağrıda yeniden bakılır (ensure çalışma anında ekleyebilir).
 */
export type KuyumIptalKolonlari = { sarraf: boolean; fatura: boolean };

const bulunan = new WeakMap<sql.ConnectionPool, KuyumIptalKolonlari>();

export async function kuyumIptalKolonlari(pool: sql.ConnectionPool): Promise<KuyumIptalKolonlari> {
  const saklanan = bulunan.get(pool);
  if (saklanan) return saklanan;
  const r = (await pool.request().query(`SELECT
    CASE WHEN COL_LENGTH('dbo.TODVZ_SARRAF_FISI','IPTAL') IS NULL THEN 0 ELSE 1 END sarraf,
    CASE WHEN COL_LENGTH('dbo.TODVZ_FATURA','IPTAL') IS NULL THEN 0 ELSE 1 END fatura`)).recordset[0] || {};
  const k = { sarraf: Number(r.sarraf) === 1, fatura: Number(r.fatura) === 1 };
  if (k.sarraf && k.fatura) bulunan.set(pool, k);
  return k;
}

/** `ISNULL(<takma ad>.[IPTAL],0)=0` koşulu (kolon yoksa boş). Önüne " AND " eklenmiş hâli için `iptalsizVe`. Saf fonksiyon. */
export const iptalsiz = (kolonVar: boolean, takmaAd: string): string => (kolonVar ? `ISNULL(${takmaAd}.[IPTAL], 0) = 0` : "1=1");
export const iptalsizVe = (kolonVar: boolean, takmaAd: string): string => (kolonVar ? ` AND ISNULL(${takmaAd}.[IPTAL], 0) = 0` : "");
