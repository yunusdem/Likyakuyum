import sql from "mssql";
import { kesimSonrasiKayitlar, tumBakiyeler } from "./devirBakiye.js";
import { beklenenBakiyeler, kilitliKartlar } from "./devirMotoru.js";
const ORNEK_SINIRI = 50;
const varMi = async (pool, tablo, kolon) => {
    const r = await pool.request().input("t", sql.NVarChar(200), `dbo.${tablo}`).input("k", sql.NVarChar(128), kolon ?? null).query(`
    SELECT CASE WHEN OBJECT_ID(@t,'U') IS NULL THEN 0 WHEN @k IS NULL THEN 1 WHEN COL_LENGTH(@t,@k) IS NULL THEN 0 ELSE 1 END v`);
    return Number(r.recordset[0]?.v) === 1;
};
const say = async (pool, sorgu) => Number((await pool.request().query(sorgu)).recordset[0]?.n) || 0;
/** Açık işin satırları metin olarak (kolon `t`); okunamazsa boş — örnek listesi ön kontrolü bozmaz */
const ornekOku = async (pool, sorgu) => {
    try {
        return (await pool.request().query(sorgu)).recordset.map((r) => String(r.t ?? "").trim()).filter(Boolean);
    }
    catch {
        return [];
    }
};
/** Örnek satır metni: boş parçalar atlanır, kalanlar " · " ile birleşir (ilk parça ayraçsız) */
const metin = (...parcalar) => {
    const p = parcalar.map((x) => `ISNULL(N' · ' + NULLIF(LTRIM(RTRIM(CAST(${x} AS nvarchar(200)))), ''), '')`);
    return `STUFF(${p.join(" + ")}, 1, 3, '')`;
};
const zaman = (kolon) => `CONVERT(varchar(16), ${kolon}, 120)`;
/** e-Belge'de sonucu beklenen gönderim durumları (ebelgeGonderimKilidi ile aynı küme, gönderilmiş / iptal edilmiş hariç) */
const ASKIDA = ["KUYRUKTA", "GONDERILIYOR", "BELIRSIZ", "ONAYLANIYOR", "IPTAL_EDILIYOR", "IPTAL_BELIRSIZ"];
export async function acikIsler(pool, gun) {
    const liste = [];
    /** adet > 0 ise listeye girer; örnek sorgusu (TOP + WHERE aynı koşul) yalnız o zaman çalışır */
    const ekle = async (kod, ad, adet, engel, aciklama, ornekSorgusu) => {
        if (adet > 0)
            liste.push({ kod, ad, adet, engel, aciklama, ornekler: ornekSorgusu ? await ornekOku(pool, ornekSorgusu) : [] });
    };
    const T = `TOP ${ORNEK_SINIRI}`;
    if (await varMi(pool, "TODVZ_EBELGE_KUYRUK", "DURUM"))
        await ekle("EBELGE_KUYRUK", "Gönderim kuyruğunda bekleyen e-Belge", await say(pool, `SELECT COUNT(*) n FROM dbo.TODVZ_EBELGE_KUYRUK WHERE DURUM IN ('BEKLIYOR','ISLENIYOR')`), true, "Kuyruk boşalmadan devir yapılamaz: e-Belge Kaynak ekranında gönderimin bitmesini bekleyin.", `SELECT ${T} ${metin("BELGE_TURU", "ISLEM", "DURUM", zaman("OLUSTURMA_TARIHI"))} t
       FROM dbo.TODVZ_EBELGE_KUYRUK WHERE DURUM IN ('BEKLIYOR','ISLENIYOR') ORDER BY OLUSTURMA_TARIHI`);
    if (await varMi(pool, "TODVZ_EBELGE_GIDEN", "GONDERIM_DURUMU"))
        await ekle("EBELGE_ASKIDA", "Sonucu beklenen e-Belge gönderimi", await say(pool, `SELECT COUNT(*) n FROM dbo.TODVZ_EBELGE_GIDEN WHERE GONDERIM_DURUMU IN (${ASKIDA.map((d) => `'${d}'`).join(",")})`), true, "GİB sonucu gelmeden devir yapılamaz: e-Belge ekranında durumu sorgulayın.", `SELECT ${T} ${metin("ISNULL(CAST(BELGE_NO AS nvarchar(40)), N'(numarasız)')", "ALICI_UNVAN", "GONDERIM_DURUMU")} t
       FROM dbo.TODVZ_EBELGE_GIDEN WHERE GONDERIM_DURUMU IN (${ASKIDA.map((d) => `'${d}'`).join(",")}) ORDER BY BELGE_NO`);
    if (await varMi(pool, "TODVZ_VEZNE_TRANSFER_ONAY_TALEP", "DURUM"))
        await ekle("VEZNE_TRANSFER_ONAY", "Onay bekleyen vezne transferi", await say(pool, `SELECT COUNT(*) n FROM dbo.TODVZ_VEZNE_TRANSFER_ONAY_TALEP WHERE DURUM = 'BEKLIYOR'`), true, "Transfer onaylanmadan ya da reddedilmeden devir yapılamaz: para iki vezne arasında askıda kalır.", `SELECT ${T} ${metin("ISNULL(VEREN_VEZNE_AD, N'?') + N' → ' + ISNULL(ALAN_VEZNE_AD, N'?')", "TALEP_EDEN_AD", zaman("OLUSTURMA_ZAMANI"))} t
       FROM dbo.TODVZ_VEZNE_TRANSFER_ONAY_TALEP WHERE DURUM = 'BEKLIYOR' ORDER BY OLUSTURMA_ZAMANI`);
    if (await varMi(pool, "LKY_MOBIL_EMIR", "DURUM"))
        await ekle("MOBIL_EMIR", "Bekleyen mobil emir", await say(pool, `SELECT COUNT(*) n FROM dbo.LKY_MOBIL_EMIR WHERE DURUM IN ('BEKLIYOR','ISLENIYOR')`), false, "Yeni yıla taşınmaz; eski yılda işlenmezse cariye bildirin.", `SELECT ${T} ${metin("'#' + CAST(EMIR_ID AS varchar(12))", "MOBIL_KULLANICI_ADI", "TUR + ' ' + YON", "CONVERT(varchar(30), TOPLAM_TL) + ' TL'", zaman("OLUSTURMA_TARIHI"))} t
       FROM dbo.LKY_MOBIL_EMIR WHERE DURUM IN ('BEKLIYOR','ISLENIYOR') ORDER BY EMIR_ID`);
    if (await varMi(pool, "TODVZ_ADISYON", "DURUM"))
        await ekle("ADISYON", "Açık adisyon (masa)", await say(pool, `SELECT COUNT(*) n FROM dbo.TODVZ_ADISYON WHERE DURUM IN (0,1)`), false, "Yeni yıla taşınmaz; kapatılmazsa yeni yılda masa boş açılır.", `SELECT ${T} ${metin("N'Adisyon ' + a.ADISYON_NO", "N'Masa ' + m.AD", "a.MUSTERI_AD", zaman("a.ACILIS_ZAMANI"))} t
       FROM dbo.TODVZ_ADISYON a LEFT JOIN dbo.TODVZ_ADISYON_MASA m ON m.MASA_ID = a.MASA_ID WHERE a.DURUM IN (0,1) ORDER BY a.ACILIS_ZAMANI`);
    if (await varMi(pool, "TODVZ_HIZLI_SATIS_BEKLEYEN"))
        await ekle("HIZLI_BEKLEYEN", "Bekletilen hızlı satış", await say(pool, `SELECT COUNT(*) n FROM dbo.TODVZ_HIZLI_SATIS_BEKLEYEN`), false, "Yeni yıla taşınmaz.", `SELECT ${T} ${metin("MODUL", "MUSTERI", "CONVERT(varchar(30), CAST(TOPLAM AS decimal(18,2)))", zaman("EKLEME_ZAMANI"))} t
       FROM dbo.TODVZ_HIZLI_SATIS_BEKLEYEN ORDER BY EKLEME_ZAMANI`);
    if (await varMi(pool, "TODVZ_POS_ISLEM", "DURUM"))
        await ekle("POS_ISLEM", "Sonucu belirsiz POS işlemi", await say(pool, `SELECT COUNT(*) n FROM dbo.TODVZ_POS_ISLEM WHERE DURUM IN ('BEKLIYOR','BELIRSIZ')`), false, "Yeni yıla taşınmaz; POS İşlemleri ekranında eski yılda sonuçlandırın.", `SELECT ${T} ${metin("ISNULL(BELGE_NO, N'(belgesiz)')", "CONVERT(varchar(30), TUTAR) + ' TL'", "DURUM", zaman("OLUSTURMA"))} t
       FROM dbo.TODVZ_POS_ISLEM WHERE DURUM IN ('BEKLIYOR','BELIRSIZ') ORDER BY POS_ISLEM_ID`);
    if (await varMi(pool, "TODVZ_ONLINE_SIPARIS", "YEREL_DURUM"))
        await ekle("ONLINE_SIPARIS", "Kapanmamış online sipariş", await say(pool, `SELECT COUNT(*) n FROM dbo.TODVZ_ONLINE_SIPARIS WHERE YEREL_DURUM IN (0,1)`), false, "Yeni yıla taşınmaz; eski yılda teslim edin ya da kapatın.", `SELECT ${T} ${metin("PLATFORM + ' ' + ISNULL(SIPARIS_NO, PAKET_ID)", "MUSTERI_AD")} t
       FROM dbo.TODVZ_ONLINE_SIPARIS WHERE YEREL_DURUM IN (0,1) ORDER BY OS_ID`);
    if (await varMi(pool, "TODVZ_ISLEM_ONAY", "DURUM"))
        await ekle("ISLEM_ONAY", "Onay bekleyen işlem", await say(pool, `SELECT COUNT(*) n FROM dbo.TODVZ_ISLEM_ONAY WHERE DURUM = 'BEKLIYOR'`), false, "Yeni yıla taşınmaz.", `SELECT ${T} ${metin("ISLEM_ADI", "TALEP_EDEN_AD", zaman("OLUSTURMA_ZAMANI"))} t
       FROM dbo.TODVZ_ISLEM_ONAY WHERE DURUM = 'BEKLIYOR' ORDER BY OLUSTURMA_ZAMANI`);
    for (const k of await kesimSonrasiKayitlar(pool, gun))
        await ekle(`KESIM_SONRASI_${k.tur}`, `Kesimden sonra: ${k.tur}`, k.adet, false, "Eski yılda kalır, yeni yıla devretmez (K5). Yeni yılda yeniden girilmesi gerekebilir.");
    return liste;
}
/** Bir firmanın seçim ekranı: kesim bakiyeleri, kart listeleri, açık işler. `pool` eski yılın veritabanı. */
export async function devirKalemleri(pool, gun, mobilCariler) {
    const bakiyeler = await tumBakiyeler(pool, gun);
    const bakiyeli = kilitliKartlar(bakiyeler); // her şey seçiliyken bakiyesi olanlar
    const mobil = new Set(mobilCariler);
    const aktifCari = (await varMi(pool, "TODVZ_CARI_KART", "AKTIF")) ? "CAST(ISNULL(AKTIF,1) AS int)" : (await varMi(pool, "TODVZ_CARI_KART", "PASIF")) ? "CASE WHEN ISNULL(PASIF,0)=1 THEN 0 ELSE 1 END" : "1";
    const cariler = (await pool.request().query(`SELECT CARI_KART_ID id, RTRIM(ISNULL(KOD,'')) kod, RTRIM(ISNULL(AD,'')) ad, ${aktifCari} aktif FROM dbo.TODVZ_CARI_KART ORDER BY KOD`)).recordset;
    const cariKartlar = cariler.map((x) => {
        const id = Number(x.id);
        const bakiyeVar = bakiyeli.cari.has(id);
        const kilitNedeni = bakiyeVar ? "Bakiyesi devrediyor" : mobil.has(id) ? "Mobil erişimi var" : null;
        return { id, kod: x.kod, ad: x.ad, aktif: Number(x.aktif) === 1, bakiyeVar, kilitli: !!kilitNedeni, kilitNedeni };
    });
    const stokKartlar = bakiyeler.stok.map((s) => {
        const bakiyeVar = Math.abs(s.miktar) > 0.0000005;
        return { id: s.stokKartId, kod: s.kod, ad: s.ad, aktif: s.aktif, bakiyeVar, kilitli: bakiyeVar, kilitNedeni: bakiyeVar ? "Stoğu devrediyor" : null };
    });
    const kayitsizMusteri = (await varMi(pool, "TODVZ_KAYITSIZ_MUSTERI")) ? await say(pool, `SELECT COUNT(*) n FROM dbo.TODVZ_KAYITSIZ_MUSTERI`) : 0;
    return { gun, bakiyeler, cariKartlar, stokKartlar, kayitsizMusteri, acikIsler: await acikIsler(pool, gun) };
}
/**
 * Seçimin tutarlılığı (K21): bakiyesi devreden kart çıkarılamaz. Dönen: kullanıcıya gösterilecek hatalar (boşsa seçim geçerli).
 * Bakiye satırı çıkarılmışsa kart artık serbesttir: aynı seçimde kartı da çıkarmak geçerlidir.
 */
export function secimHatalari(hedef, secim) {
    const kilit = kilitliKartlar(beklenenBakiyeler(hedef, secim));
    const h = secim.haric || {};
    const hatalar = [];
    const cariAd = new Map(hedef.cari.map((c) => [c.cariKartId, `${c.kod} ${c.ad}`]));
    for (const e of hedef.emanet)
        cariAd.set(e.cariKartId, `${e.kod} ${e.ad}`);
    for (const id of h.cariKart || [])
        if (kilit.cari.has(Number(id)))
            hatalar.push(`${cariAd.get(Number(id)) || `Cari ${id}`}: bakiyesi devrederken kartı çıkarılamaz.`);
    const stokAd = new Map(hedef.stok.map((s) => [s.stokKartId, `${s.kod} ${s.ad}`]));
    for (const id of h.stokKart || [])
        if (kilit.stok.has(Number(id)))
            hatalar.push(`${stokAd.get(Number(id)) || `Stok ${id}`}: stoğu devrederken kartı çıkarılamaz.`);
    return hatalar;
}
