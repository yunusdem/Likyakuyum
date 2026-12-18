import sql from "mssql";
import { DovizFisSqlRepository } from "../../models/dovizFisSql.repository.js";
import { EVRAK_TURU_DOVIZ, gibeGonderildiMi } from "../../models/ebelgeGonderimKilidi.js";
import { GAYRI_RESMI_DIZAYN_TIPI } from "../../models/ebelgeKaynak.repository.js";
import { logger } from "../../utils/logger.js";
import { ebelgeKayitlariniKopyala, gonderimSuruyor } from "./ebelgeDurumKopya.js";
import { gelenBul, hizliSatisIsaretiKopyala, kolonVar, satirGuncelle, vezneNedeni } from "./fisAktarimOrtak.js";
import { acikKume, adayIstegi, belgeAdi, idSuzgeci } from "./fisAktarimTur.js";
/**
 * Döviz fişi aktarımı (docs/ALAN_FIS_AKTARIM.md Faz 1).
 * Kimlik: kopya A'nın GUID'ini taşır (eski program da böyle aktarıyordu; FVC çiftinde 23.272 fiş). Kopya R'nin kendi kayıt işleviyle
 * (DovizFisSqlRepository.saveViaProcedure → SODVZ_FIS_KAYDET) yazılır: vezne bakiyesi, işçilik hareketi ve arbitraj bacakları R'de
 * bir kez işlenir (FA5). Kayıt işlevinin yazmadığı alanlar (kimlik / GM / e-Belge durumu…) kayıttan sonra A'daki satırdan eşitlenir.
 * Numara A'daki gibi kalır (numaratörler iki alanda ortak); R'de aynı numara varsa ya da tarih R'nin onaylı dönemine düşüyorsa
 * onay beklenir, "Yine de aktar" denirse aktarılır: numarası çakışıyorsa yeni numarayla, değilse kendi numarasıyla (FA11, FA11b).
 */
export const TUR_DOVIZ = "DOVIZ";
/**
 * Kayıttan sonra A'dan eşitlenmeyen başlık alanları: kimlikler (eşlenerek yazıldı), numara, vezne etkisi olan tutarlar, iz alanları.
 * KAYNAK_FIS_ID ve AKTARIM_BAKIYE_ISLENDI burada değil: dovizSonrasi onları kendi değeriyle yazar (listede olsalar hiç yazılmazdı).
 */
const BASLIK_HARIC = [
    "FIS_ID", "VEZNE_ID", "TIP", "TARIH", "ZAMAN", "SERI_NO", "BELGE_NO", "ISTATISTIK_ID", "CARI_KART_ID", "BANKA_HESABI_ID", "ARBITRAJ_ID",
    "IS_ARBITRAJ", "GUID", "TOPLAM_TUTAR", "YUVARLAMA", "ODEME_TUTARI", "IPTAL", "IPTAL_TARIHI", "EKLEYEN_ID", "EKLEME_ZAMANI",
    "GUNCELLEYEN_ID", "GUNCELLEME_ZAMANI", "KAYITSIZ_MUSTERI_ID", "SUPHELI_ISLEMLER_YETKILI_ID", "YETKILI_KISI_ID", "AKTARILDI",
    "AKTARIM_TARIHI", "MESLEK_ID", "ALINAN_PARA", "PARA_USTU",
];
const gayriResmiDegil = (kolon) => `NOT EXISTS (SELECT 1 FROM dbo.TODVZ_ISTATISTIK GRI WHERE GRI.ISTATISTIK_ID=${kolon} AND GRI.FIS_DIZAYN_TIPI=${GAYRI_RESMI_DIZAYN_TIPI})`;
const ADAY_KOSULU = `ISNULL(F.IPTAL,0)=0 AND ${gayriResmiDegil("F.ISTATISTIK_ID")} AND EXISTS (SELECT 1 FROM dbo.TODVZ_FIS_SATIRI S WHERE S.FIS_ID=F.FIS_ID)`;
export const dovizIsleyici = {
    tur: TUR_DOVIZ,
    ad: "Döviz fişi",
    async hazirMi(c) {
        const r = await c.hedefPool.request().query(`SELECT CASE WHEN OBJECT_ID('dbo.TODVZ_FIS','U') IS NULL OR OBJECT_ID('dbo.SODVZ_FIS_KAYDET','P') IS NULL THEN 0 ELSE 1 END AS V`);
        return Number(r.recordset?.[0]?.V) === 1;
    },
    async adaylar(c, adet) {
        const req = adayIstegi(c, TUR_DOVIZ).input("N", sql.Int, adet);
        const ek = idSuzgeci(c, req, "F.FIS_ID");
        const r = await req.query(`${acikKume("dbo.TODVZ_FIS", "FIS_ID")}
      SELECT TOP (@N) F.FIS_ID, F.SERI_NO, F.BELGE_NO, F.TARIH, CAST(F.GUID AS VARCHAR(36)) AS GUID
      FROM #ACIK X JOIN dbo.TODVZ_FIS F ON F.FIS_ID = X.ID
      WHERE ${ADAY_KOSULU}${ek}
      ORDER BY F.TARIH, F.FIS_ID;
      DROP TABLE #ACIK;`);
        return (r.recordset || []).map((x) => ({ id: x.FIS_ID, belge: belgeAdi(x.SERI_NO, x.BELGE_NO), tarih: x.TARIH ?? null, guid: x.GUID }));
    },
    async kalan(c) {
        const req = adayIstegi(c, TUR_DOVIZ);
        const ek = idSuzgeci(c, req, "F.FIS_ID");
        const r = await req.query(`${acikKume("dbo.TODVZ_FIS", "FIS_ID")}
      SELECT COUNT(*) AS N FROM #ACIK X JOIN dbo.TODVZ_FIS F ON F.FIS_ID = X.ID WHERE ${ADAY_KOSULU}${ek};
      DROP TABLE #ACIK;`);
        return Number(r.recordset?.[0]?.N) || 0;
    },
    async bagla(c, adaylar) {
        const sonuc = new Map();
        const guidli = adaylar.filter((a) => a.guid);
        if (!guidli.length)
            return sonuc;
        const xml = guidli.map((a) => `<g>${a.guid}</g>`).join("");
        const r = await c.hedefPool.request().input("X", sql.NVarChar(sql.MAX), xml).query(`
      DECLARE @xd XML = CAST(@X AS XML);
      SELECT CAST(F.GUID AS VARCHAR(36)) AS GUID, MIN(F.FIS_ID) AS FIS_ID
      FROM dbo.TODVZ_FIS F
      WHERE F.GUID IN (SELECT X.g.value('.', 'uniqueidentifier') FROM @xd.nodes('/g') X(g))
      GROUP BY F.GUID`);
        const guidHedef = new Map((r.recordset || []).map((x) => [String(x.GUID).toLowerCase(), Number(x.FIS_ID)]));
        for (const a of guidli) {
            const h = guidHedef.get(String(a.guid).toLowerCase());
            if (h)
                sonuc.set(a.id, h);
        }
        await kaynakFisIdIleBagla(c, adaylar, sonuc);
        return sonuc;
    },
    async aktar(c, aday) {
        return dovizFisiAktar(c, aday);
    },
    tamamla: dovizTamamla,
    async guncelle(c, aday, hedefId) {
        return dovizFisiAktar(c, aday, hedefId);
    },
};
/**
 * Web Fiş Aktarma ekranının eski aktarımıyla (dovizFisSql calistirAktarma) gitmiş fişler: kopya yeni GUID alır, kaynağın FIS_ID'si
 * hedefte KAYNAK_FIS_ID'de durur. GUID'le bulunamayan aday bu kolonla bağlanır; yoksa ilk Ctrl+Alt+Z (geçmiş dahil, FA2) onları
 * ikinci kez yazardı (18.12 denetim). Yanlış eşleşmeye karşı: aynı gün, başka bir alanın aktarımıyla gelmiş kayıt değil, GUID'le
 * başka bir adaya bağlanmış kayıt değil, hedefte bir kaynak kimliğine birden çok fiş varsa en küçüğü.
 */
async function kaynakFisIdIleBagla(c, adaylar, sonuc) {
    const kalanlar = adaylar.filter((a) => !sonuc.has(a.id));
    if (!kalanlar.length || !(await kolonVar(c.hedefPool, "TODVZ_FIS", "KAYNAK_FIS_ID")))
        return;
    const r = await c.hedefPool
        .request()
        .input("X", sql.NVarChar(sql.MAX), kalanlar.map((a) => `<i>${a.id}</i>`).join(""))
        .input("KD", sql.NVarChar(128), c.kaynak.dbName)
        .input("T", sql.VarChar(20), TUR_DOVIZ).query(`
      DECLARE @xd XML = CAST(@X AS XML);
      SELECT F.KAYNAK_FIS_ID AS K, CONVERT(VARCHAR(10), F.TARIH, 120) AS G, MIN(F.FIS_ID) AS FIS_ID
      FROM dbo.TODVZ_FIS F
      WHERE F.KAYNAK_FIS_ID IN (SELECT X.i.value('.', 'int') FROM @xd.nodes('/i') X(i))
        AND NOT EXISTS (SELECT 1 FROM dbo.LKY_FIS_AKTARIM_GELEN L WHERE L.TUR=@T AND L.HEDEF_ID=F.FIS_ID AND L.KAYNAK_DB<>@KD)
      GROUP BY F.KAYNAK_FIS_ID, CONVERT(VARCHAR(10), F.TARIH, 120)`);
    const kullanilan = new Set(sonuc.values());
    const bulunan = new Map((r.recordset || []).map((x) => [`${x.K}|${x.G}`, Number(x.FIS_ID)]));
    const gun = (d) => (d instanceof Date && !isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : "");
    for (const a of kalanlar) {
        const h = bulunan.get(`${a.id}|${gun(a.tarih)}`);
        if (h && !kullanilan.has(h)) {
            sonuc.set(a.id, h);
            kullanilan.add(h);
        }
    }
}
/**
 * Kayıttan sonraki adımlar: kayıt işlevinin yazmadığı alanlar, kilitli dönemde fişin kendi tarihi, satır alanları, e-Belge kayıtları,
 * hızlı satış işareti, eski programın işareti. Hepsi yeniden çalıştırılabilir: yarıda kalan aktarımı tamamlamada da kullanılır.
 */
async function dovizSonrasi(c, aday, fis, satirlar, hedefId, o) {
    const { kaynakPool: A, hedefPool: R, esleme } = c;
    // Kayıt işlevinin yazmadığı alanlar A'daki gibi (kimlik, GM, e-Belge durumu, not…); kilitli dönemde fişin kendi tarihi
    const degistir = {};
    if (await kolonVar(R, "TODVZ_FIS", "KAYNAK_FIS_ID"))
        degistir.KAYNAK_FIS_ID = aday.id;
    // Vezne › Fiş Aktarma ekranının işareti (kolonu ekran açar): kopya R'nin kayıt işleviyle yazıldı, bakiye işlendi. Ekran bu fişi sonradan
    // güncellerse önceki etkiyi geri alır, çift bakiye olmaz. A'daki değer (A da bir aktarımın hedefi olmuşsa) kopyaya taşınmaz.
    if (await kolonVar(R, "TODVZ_FIS", "AKTARIM_BAKIYE_ISLENDI"))
        degistir.AKTARIM_BAKIYE_ISLENDI = 1;
    if (o.tarihGeriYaz) {
        degistir.TARIH = fis.TARIH;
        degistir.ZAMAN = fis.ZAMAN;
    }
    await satirGuncelle(R, "TODVZ_FIS", { FIS_ID: hedefId }, fis, BASLIK_HARIC, degistir);
    if (o.tarihGeriYaz) {
        await R.request().input("I", sql.Int, hedefId).input("T", sql.DateTime, fis.TARIH).input("Z", sql.DateTime, fis.ZAMAN ?? fis.TARIH).query(`
      UPDATE dbo.TODVZ_FIS SET TARIH=@T, ZAMAN=@Z WHERE FIS_ID=@I;
      UPDATE H SET H.TARIH=@T FROM dbo.TODVZ_HESAP_HAREKETI H JOIN dbo.TODVZ_FIS F ON F.FIS_ID=@I
      WHERE H.ACIKLAMA = 'Döviz Fişi İşçilik - Fiş No: ' + LTRIM(RTRIM(F.SERI_NO));`);
    }
    for (let i = 0; i < satirlar.length; i++) {
        const s = satirlar[i];
        const sd = { FIYAT_PARA_ID: s.FIYAT_PARA_ID ? await esleme.para(s.FIYAT_PARA_ID) : null };
        await satirGuncelle(R, "TODVZ_FIS_SATIRI", { FIS_ID: hedefId, SATIR_NO: i }, s, ["FIS_ID", "SATIR_NO", "PARA_ID", "MIKTAR", "KUR", "TUTAR", "BANKA_HESABI_ID", "SERI_NO", "BELGE_NO", "ETTN"], sd);
    }
    // Tutar denetimi: kayıt işlevi ödemeyi yeniden hesaplamış olabilir (A'da 0 ödenen fiş); vezne etkisi R'de yazılan tutarladır
    const kontrol = (await R.request().input("I", sql.Int, hedefId).query(`SELECT TOPLAM_TUTAR, ODEME_TUTARI FROM dbo.TODVZ_FIS WHERE FIS_ID=@I`)).recordset?.[0];
    if (kontrol && Math.abs((Number(kontrol.ODEME_TUTARI) || 0) - (Number(fis.ODEME_TUTARI) || 0)) > 0.005) {
        logger.warn(`[Fiş aktarımı] Döviz fişi ${aday.belge}: ödeme tutarı kaynakta ${fis.ODEME_TUTARI}, hedefte ${kontrol.ODEME_TUTARI}.`);
    }
    // GİB'e gönderilmiş belgenin kayıtları R'ye (FA3; güncellemede ilk aktarımda yazıldı)
    if (o.ilk) {
        const atlanan = await ebelgeKayitlariniKopyala(A, R, EVRAK_TURU_DOVIZ, aday.id, hedefId);
        if (atlanan.length)
            logger.warn(`[Fiş aktarımı] Döviz fişi ${aday.belge}: ${atlanan.join("; ")}`);
    }
    if (o.ilk)
        await hizliSatisIsaretiKopyala(A, R, "doviz", aday.id, hedefId, o.kullaniciId);
    // Eski programın işareti (Fiş Aktarma ekranı "daha önce aktarıldı" gösterir)
    await A.request().input("I", sql.Int, aday.id).query(`
    IF COL_LENGTH('dbo.TODVZ_FIS','AKTARILDI') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_FIS','AKTARIM_TARIHI') IS NOT NULL
      EXEC sp_executesql N'UPDATE dbo.TODVZ_FIS SET AKTARILDI=1, AKTARIM_TARIHI=GETDATE() WHERE FIS_ID=@I', N'@I INT', @I=@I;`);
}
/**
 * Yarıda kalmış aktarımın tamamlanması: kopya R'ye kaydedilmiş ama sonraki adımlar (e-Belge kayıtları, kilitli dönemde tarih…)
 * yapılamamış olabilir. Kaynak fiş yeniden okunur, adımlar yeniden çalışır (kayıt yeniden yapılmaz).
 */
async function dovizTamamla(c, aday, hedefId) {
    const { kaynakPool: A, hedefPool: R, esleme } = c;
    const fis = (await A.request().input("I", sql.Int, aday.id).query(`SELECT *, CAST(GUID AS VARCHAR(36)) AS GUID_METIN FROM dbo.TODVZ_FIS WHERE FIS_ID=@I`)).recordset?.[0];
    if (!fis)
        return;
    const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_FIS_SATIRI WHERE FIS_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    const kopya = (await R.request().input("I", sql.Int, hedefId).query(`SELECT TARIH FROM dbo.TODVZ_FIS WHERE FIS_ID=@I`)).recordset?.[0];
    if (!kopya)
        return;
    const kaynakTarih = fis.TARIH instanceof Date ? fis.TARIH : null;
    const kopyaTarih = kopya.TARIH instanceof Date ? kopya.TARIH : null;
    // Kilitli dönemdeki fiş dönemin hemen sonrasıyla kaydedilir; tarihi kaynaktakinden farklı kaldıysa geri yazılır
    const tarihGeriYaz = !!(c.donemOnay && kaynakTarih && kopyaTarih && kaynakTarih.getTime() <= c.donemOnay.getTime() && kopyaTarih.getTime() !== kaynakTarih.getTime());
    const kullaniciId = (await esleme.kullanici(fis.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? null;
    await dovizSonrasi(c, aday, fis, satirlar, hedefId, { tarihGeriYaz, ilk: true, kullaniciId });
}
/**
 * mevcutId verilirse (elle aktarmada "Güncellenecek", FA6) fişin hedefteki KENDİ kopyası (aynı GUID) yeniden kaydedilir: kopyanın
 * numarası korunur, e-Belgesi hedefte gitmişse / kopya ya da fişin tarihi hedefin onaylı dönemindeyse güncellenmez.
 */
async function dovizFisiAktar(c, aday, mevcutId) {
    const { kaynakPool: A, hedefPool: R, esleme } = c;
    const fis = (await A.request().input("I", sql.Int, aday.id).query(`SELECT *, CAST(GUID AS VARCHAR(36)) AS GUID_METIN FROM dbo.TODVZ_FIS WHERE FIS_ID=@I`))
        .recordset?.[0];
    if (!fis)
        return { neden: "Fiş kaynak alanda bulunamadı (silinmiş olabilir)." };
    if (fis.IPTAL)
        return { neden: "Fiş iptal edilmiş; aktarılmaz." };
    const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_FIS_SATIRI WHERE FIS_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    if (!satirlar.length)
        return { neden: "Fişin satırı yok; aktarılmaz." };
    // Tutar: kayıt işlevi bankasız fişte 0 / eksi ödemeyi yeniden hesaplar; kopyanın tutarı ve vezne etkisi kaynaktakinden ayrışırdı
    if (!fis.BANKA_HESABI_ID && (Number(fis.ODEME_TUTARI) || 0) <= 0 && (Number(fis.TOPLAM_TUTAR) || 0) !== 0) {
        return { neden: `Fişin ödeme tutarı ${Number(fis.ODEME_TUTARI) || 0}; hedef alanda yeniden hesaplanır ve tutar tutmaz. Fişi kaynak alanda düzeltin.` };
    }
    const arbitraj = (await A.request().input("I", sql.Int, aday.id).query(`
    IF OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ','U') IS NULL SELECT TOP 0 1 AS X
    ELSE SELECT * FROM dbo.TODVZ_FIS_ARBITRAJ WHERE FIS_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    // e-Belge: gönderimi süren belge beklenir; gönderilmiş belgenin numarası hiçbir durumda değişmez
    if (await gonderimSuruyor(A, EVRAK_TURU_DOVIZ, aday.id)) {
        return { neden: "e-Belge gönderimi sürüyor; sonuç gelince sonraki geçişte aktarılır." };
    }
    const gonderildi = await gibeGonderildiMi(A, EVRAK_TURU_DOVIZ, aday.id);
    // Güncelleme: yalnız bu fişin kopyası, hedefte gönderilmemiş ve onaylı dönem dışındaysa
    let mevcut = null;
    const mevcutSatirNo = new Map();
    if (mevcutId) {
        mevcut = (await R.request().input("I", sql.Int, mevcutId).query(`
      SELECT FIS_ID, RTRIM(SERI_NO) AS S, RTRIM(BELGE_NO) AS B, TARIH, CAST(GUID AS VARCHAR(36)) AS G, CAST(ISNULL(IPTAL,0) AS INT) AS IPTAL
      FROM dbo.TODVZ_FIS WHERE FIS_ID=@I`)).recordset?.[0];
        if (!mevcut)
            return { neden: "Hedef alandaki kopya bulunamadı." };
        if (String(mevcut.G || "").toLowerCase() !== String(fis.GUID_METIN || "").toLowerCase()) {
            return { neden: "Hedef alandaki fiş bu fişin kopyası değil; dokunulmaz." };
        }
        if (Number(mevcut.IPTAL) === 1)
            return { neden: "Hedef alandaki kopya iptal edilmiş; güncellenmez." };
        if (await gibeGonderildiMi(R, EVRAK_TURU_DOVIZ, mevcutId))
            return { neden: "Kopyanın e-Belgesi hedef alanda gönderilmiş; güncellenmez." };
        if (c.donemOnay && mevcut.TARIH instanceof Date && mevcut.TARIH.getTime() <= c.donemOnay.getTime()) {
            return { neden: "Kopya hedef alanın onaylanmış dönemine düşüyor; güncellenmez." };
        }
        for (const x of (await R.request().input("I", sql.Int, mevcutId).query(`SELECT SATIR_NO, RTRIM(SERI_NO) AS S, RTRIM(BELGE_NO) AS B FROM dbo.TODVZ_FIS_SATIRI WHERE FIS_ID=@I`)).recordset || []) {
            mevcutSatirNo.set(Number(x.SATIR_NO), { s: x.S ?? null, b: x.B ?? null });
        }
    }
    // Tanımlar: koduyla eşlenir, R'de yoksa kopyalanır (FA10)
    const istatistikId = await esleme.istatistik(fis.ISTATISTIK_ID);
    if (!istatistikId)
        return { neden: "Fişin istatistik kodu kaynak alanda bulunamadı." };
    const vezneId = await esleme.vezne(fis.VEZNE_ID);
    if (vezneId == null || vezneId === 0)
        return { neden: vezneNedeni(vezneId) };
    const cariId = fis.CARI_KART_ID ? await esleme.cari(fis.CARI_KART_ID) : null;
    const bankaId = fis.BANKA_HESABI_ID ? await esleme.cari(fis.BANKA_HESABI_ID) : null;
    if (fis.BANKA_HESABI_ID && !bankaId)
        return { neden: "Fişin banka hesabı kaynak alanda bulunamadı." };
    const kullaniciId = (await esleme.kullanici(fis.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? undefined;
    const arbitrajId = fis.ARBITRAJ_ID ? await gelenBul(R, c.kaynak.dbName, TUR_DOVIZ, Number(fis.ARBITRAJ_ID)) : null;
    const dtoSatirlar = [];
    for (const s of satirlar) {
        const paraId = await esleme.para(s.PARA_ID);
        if (!paraId)
            return { neden: `Satır ${Number(s.SATIR_NO) + 1}: para birimi kaynak alanda bulunamadı.` };
        const satirBanka = s.BANKA_HESABI_ID ? await esleme.cari(s.BANKA_HESABI_ID) : null;
        if (s.BANKA_HESABI_ID && !satirBanka)
            return { neden: `Satır ${Number(s.SATIR_NO) + 1}: banka hesabı kaynak alanda bulunamadı.` };
        dtoSatirlar.push({ s, paraId, satirBanka });
    }
    const dtoArbitraj = [];
    for (const a of arbitraj) {
        const paraId = await esleme.para(a.PARA_ID);
        if (!paraId)
            return { neden: `Arbitraj satırı ${a.SATIR_NO}: para birimi kaynak alanda bulunamadı.` };
        dtoArbitraj.push({ a, paraId, cariId: a.CARI_ID ? await esleme.cari(a.CARI_ID) : null });
    }
    // Numara ve dönem kilidi (FA11, FA11b). Güncellemede kopyanın numarası korunur (yeni numarayla aktarılmış olabilir); A'da sonradan
    // eklenen satır A'daki kendi numarasını alır (numarası ortak sayaçtan alınmıştır, R'de yeni numara verilirse A'nınki yanardı).
    const seri = mevcut ? String(mevcut.S ?? "").trim() : String(fis.SERI_NO ?? "").trim();
    const belge = mevcut ? String(mevcut.B ?? "").trim() : String(fis.BELGE_NO ?? "").trim();
    const metin = (v) => String(v ?? "").trim();
    const satirNumarasi = dtoSatirlar.map(({ s }, i) => {
        const m = mevcut ? mevcutSatirNo.get(i) : undefined;
        return { s: metin(m?.s) || metin(s.SERI_NO), b: metin(m?.b) || metin(s.BELGE_NO) };
    });
    // Çakışma: başlık ve satırların (bir satır bir e-Döviz belgesi olabilir) seri / belge numaraları R'nin başka fişinde, satırında,
    // arbitraj satırında ya da giden kutusunda (R'den gönderilmiş belge) var mı
    const seriler = [...new Set([seri, ...satirNumarasi.map((x) => x.s), ...arbitraj.map((a) => metin(a.SERI_NO))].filter(Boolean))];
    const belgeler = [...new Set([belge, ...satirNumarasi.map((x) => x.b), ...arbitraj.map((a) => metin(a.BELGE_NO))].filter(Boolean))];
    // Numaralar doğrudan parametreyle (eşitlik karşılaştırması sondaki boşluğu yok sayar; SERI_NO dizini kullanılır). Tablo değişkeniyle
    // birleştirme FVC büyüklüğünde fiş başına ~100 ms tutuyordu, bu yolla ~25 ms (18.12 ölçüm).
    const istek = R.request().input("M", sql.Int, mevcutId ?? 0).input("GK", sql.VarChar(40), `${EVRAK_TURU_DOVIZ}:${mevcutId ?? 0}:%`);
    const liste = (on, l) => {
        l.forEach((x, k) => istek.input(`${on}${k}`, sql.VarChar(50), x.slice(0, 50)));
        return { ic: l.map((_, k) => `@${on}${k}`).join(", "), tip: l.map((_, k) => `@${on}${k} VARCHAR(50)`).join(", "), ver: l.map((_, k) => `@${on}${k} = @${on}${k}`).join(", ") };
    };
    const S = liste("S", seriler);
    const B = liste("B", belgeler);
    /** Kolonu olmayan eski şemada derleme hatası olmasın: arbitraj ve giden kutusu sp_executesql ile */
    const dinamik = (cikti, tablo, kolon, l, ek = "", ekTip = "", ekVer = "") => `EXEC sp_executesql N'SELECT TOP 1 @c = RTRIM(${kolon}) FROM dbo.${tablo} WHERE ${kolon} IN (${l.ic})${ek}',
            N'@c VARCHAR(50) OUTPUT${ekTip}, ${l.tip}', @c = ${cikti} OUTPUT${ekVer}, ${l.ver};`;
    const cakisma = (await istek.query(`
        DECLARE @SC VARCHAR(50) = NULL, @BC VARCHAR(50) = NULL;
        ${seriler.length ? `SELECT TOP 1 @SC = RTRIM(SERI_NO) FROM dbo.TODVZ_FIS WHERE FIS_ID <> @M AND SERI_NO IN (${S.ic});
        IF @SC IS NULL SELECT TOP 1 @SC = RTRIM(SERI_NO) FROM dbo.TODVZ_FIS_SATIRI WHERE FIS_ID <> @M AND SERI_NO IN (${S.ic});
        IF @SC IS NULL AND OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ','U') IS NOT NULL
          ${dinamik("@SC", "TODVZ_FIS_ARBITRAJ", "SERI_NO", S, " AND FIS_ID <> @m", ", @m INT", ", @m = @M")}` : ""}
        ${belgeler.length ? `SELECT TOP 1 @BC = RTRIM(BELGE_NO) FROM dbo.TODVZ_FIS WHERE FIS_ID <> @M AND BELGE_NO IN (${B.ic});
        IF @BC IS NULL SELECT TOP 1 @BC = RTRIM(BELGE_NO) FROM dbo.TODVZ_FIS_SATIRI WHERE FIS_ID <> @M AND BELGE_NO IN (${B.ic});
        IF @BC IS NULL AND OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ','U') IS NOT NULL
          ${dinamik("@BC", "TODVZ_FIS_ARBITRAJ", "BELGE_NO", B, " AND FIS_ID <> @m", ", @m INT", ", @m = @M")}
        IF @BC IS NULL AND OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') IS NOT NULL
          ${dinamik("@BC", "TODVZ_EBELGE_GIDEN", "BELGE_NO", B, " AND ISNULL(KAYNAK_FIS_ID, '''') NOT LIKE @gk", ", @gk VARCHAR(40)", ", @gk = @GK")}` : ""}
        SELECT @SC AS SC, @BC AS BC;`)).recordset?.[0];
    const seriCakisan = cakisma?.SC ?? null;
    const belgeCakisan = cakisma?.BC ?? null;
    const numaraCakisiyor = !!(seriCakisan || belgeCakisan);
    const cakisanMetin = [seriCakisan, belgeCakisan].filter(Boolean).join(" / ");
    const tarih = fis.TARIH instanceof Date ? fis.TARIH : null;
    const kilitli = !!(c.donemOnay && tarih && tarih.getTime() <= c.donemOnay.getTime());
    if (mevcut && (numaraCakisiyor || kilitli)) {
        return { neden: kilitli ? "Fişin tarihi hedef alanın onaylanmış dönemine düşüyor; kopya güncellenmez." : `Kopyanın numarası (${cakisanMetin}) hedef alanda başka bir fişte de var; güncellenmez.` };
    }
    // GİB'e gönderilmiş belgenin belge no'su (e-Döviz numarası) değişemez; seri no (iç numara) değişebilir
    if (belgeCakisan && gonderildi) {
        return { neden: `Belge no (${belgeCakisan}) hedef alanda başka bir belgede kullanılmış; GİB'e gönderilmiş belge yeniden numaralanamaz.` };
    }
    if ((numaraCakisiyor || kilitli) && !c.zorla) {
        const nedenler = [];
        if (numaraCakisiyor)
            nedenler.push(`numara (${cakisanMetin}) hedef alanda başka bir belgede kullanılmış`);
        if (kilitli)
            nedenler.push(`tarih hedef alanın onaylanmış dönemine düşüyor (${c.donemOnay.toLocaleDateString("tr-TR")})`);
        const nasil = !numaraCakisiyor
            ? "kendi numarasıyla"
            : seriCakisan && belgeCakisan
                ? "yeni numarayla"
                : seriCakisan
                    ? "yeni seri no ile (belge no kendisinin)"
                    : "yeni belge no ile (seri no kendisinin)";
        return { neden: `${nedenler.join("; ")}. "Yine de aktar" denirse ${nasil} aktarılır.`, onayGerekir: true };
    }
    // Zorla: yalnız çakışan numara yenilenir (FA11b): seri no çakışıyorsa seri no, belge no çakışıyorsa belge no; çakışmayan kendisinin
    // kalır, numarası yanmaz. Kilitli dönemde kayıt dönemin hemen sonrasıyla yapılır, ardından fişin kendi tarihi yazılır (kayıt işlevi
    // onaylı döneme kaydı reddeder).
    const yeniSeri = c.zorla && !!seriCakisan;
    const yeniBelge = c.zorla && !!belgeCakisan && !gonderildi;
    const kayitTarihi = kilitli && c.zorla ? new Date(c.donemOnay.getTime() + 1000) : (tarih ?? new Date());
    const dto = {
        fisId: mevcutId ?? null,
        vezneId,
        tip: Number(fis.TIP) === 1 ? 1 : 0,
        tarih: kayitTarihi,
        zaman: (kilitli && c.zorla ? kayitTarihi : fis.ZAMAN ?? kayitTarihi),
        seriNo: yeniSeri ? undefined : seri || undefined,
        belgeNo: yeniBelge ? undefined : belge || undefined,
        gelisNedeni: fis.GELIS_NEDENI ?? undefined,
        kurTuru: fis.KUR_TURU ?? 0,
        istatistikId,
        cariKartId: cariId,
        unvan: fis.UNVAN ?? undefined,
        kisilikTipi: fis.KISILIK_TIPI ?? 0,
        uyrukId: fis.UYRUK_ID ?? null,
        ulkeId: fis.ULKE_ID ?? null,
        pasaportNo: fis.PASAPORT_NO ?? undefined,
        hukukiYapiId: fis.HUKUKI_YAPI_ID ?? null,
        vergiDairesiId: fis.VERGI_DAIRESI_ID ?? null,
        vergiKimlikNo: fis.VERGI_KIMLIK_NO ?? undefined,
        babaAdi: fis.BABA_ADI ?? undefined,
        adres: fis.ADRES ?? undefined,
        ilceId: fis.ILCE_ID ?? null,
        postaKoduId: fis.POSTA_KODU_ID ?? null,
        ilId: fis.IL_ID ?? null,
        vekilTuru: fis.VEKIL_TURU ?? 0,
        vekilKisilikTipi: fis.VEKIL_KISILIK_TIPI ?? 0,
        vekilAdi: fis.VEKIL_ADI ?? undefined,
        vekilKimlikNo: fis.VEKIL_KIMLIK_NO ?? undefined,
        toplamTutar: Number(fis.TOPLAM_TUTAR) || 0,
        yuvarlama: Number(fis.YUVARLAMA) || 0,
        odemeTutari: Number(fis.ODEME_TUTARI) || 0,
        bankaHesabiId: bankaId,
        kmvUygulamaSekli: fis.KMV_UYGULAMA_SEKLI ?? undefined,
        eposta: fis.EPOSTA ?? undefined,
        merkezUsdKuru: fis.MERKEZ_USD_KURU ?? undefined,
        giseUsdKuru: fis.GISE_USD_KURU ?? undefined,
        arbitrajId,
        telefonNo: fis.TELEFON_NO ?? undefined,
        meslekId: fis.MESLEK_ID ?? null,
        supheliIslemlerYetkiliId: fis.SUPHELI_ISLEMLER_YETKILI_ID ? await esleme.kullanici(fis.SUPHELI_ISLEMLER_YETKILI_ID) : null,
        yetkiliKisiId: fis.YETKILI_KISI_ID ? await esleme.cari(fis.YETKILI_KISI_ID) : null,
        masakListesindeVar: !!fis.MASAK_LISTESINDE_VAR,
        yuvarlamaAraligi: fis.YUVARLAMA_ARALIGI ?? undefined,
        yuvarlamaEsigi: fis.YUVARLAMA_ESIGI ?? undefined,
        eFaturaPostaKutusu: fis.E_FATURA_POSTA_KUTUSU ?? undefined,
        belgeTuru: fis.BELGE_TURU ?? undefined,
        kimlikBelgeTuru: fis.KIMLIK_BELGE_TURU ?? undefined,
        kullaniciId: kullaniciId ?? undefined,
        yaziciId: null,
        guid: fis.GUID_METIN,
        satirlar: dtoSatirlar.map(({ s, paraId, satirBanka }, i) => ({
            satirNo: i,
            paraId,
            miktar: Number(s.MIKTAR) || 0,
            kur: Number(s.KUR) || 0,
            iscilik: Number(s.ISCILIK) || 0,
            giseKuru: Number(s.GISE_KURU) || 0,
            tutar: Number(s.TUTAR) || 0,
            komisyonOrani: Number(s.KOMISYON_ORANI) || 0,
            komisyon: Number(s.KOMISYON) || 0,
            bmvOrani: Number(s.BMV_ORANI) || 0,
            bmv: Number(s.BMV) || 0,
            kmvOrani: Number(s.KMV_ORANI) || 0,
            kmv: Number(s.KMV) || 0,
            kdvOrani: Number(s.KDV_ORANI) || 0,
            kdv: Number(s.KDV) || 0,
            bankaHesabiId: satirBanka,
            seriNo: yeniSeri ? undefined : satirNumarasi[i].s || undefined,
            belgeNo: yeniBelge ? undefined : satirNumarasi[i].b || undefined,
            ettn: s.ETTN ? String(s.ETTN) : undefined,
        })),
        arbitrajSatirlar: dtoArbitraj.length
            ? dtoArbitraj.map(({ a, paraId, cariId: arbCari }) => ({
                satirNo: a.SATIR_NO,
                islemYonu: a.ISLEM_YONU,
                paraId,
                kod: a.PARA_KODU,
                ad: a.PARA_ADI,
                miktar: a.MIKTAR,
                kur: a.KUR,
                tutar: a.TUTAR,
                komisyonOrani: a.KOMISYON_ORANI,
                komisyon: a.KOMISYON,
                bmvOrani: a.BMV_ORANI,
                bmv: a.BMV,
                kmvOrani: a.KMV_ORANI,
                kmv: a.KMV,
                isMaden: !!a.IS_MADEN,
                milyem: a.MILYEM,
                seriNo: yeniSeri ? undefined : a.SERI_NO,
                belgeNo: yeniBelge ? undefined : a.BELGE_NO,
                ettn: a.ETTN,
                girisKod: a.GIRIS_KOD,
                girisMiktar: a.GIRIS_MIKTAR,
                cikisKod: a.CIKIS_KOD,
                cikisMiktar: a.CIKIS_MIKTAR,
                parite: a.PARITE,
                hedefTlTutar: a.HEDEF_TL_TUTAR,
                cariId: arbCari,
                cariKodu: a.CARI_KODU,
                cariUnvan: a.CARI_UNVAN,
                vknTckn: a.VKN_TCKN,
                istatistikKodu: a.ISTATISTIK_KODU,
                detay: (() => {
                    try {
                        return a.DETAY_JSON ? JSON.parse(a.DETAY_JSON) : undefined;
                    }
                    catch {
                        return undefined;
                    }
                })(),
            }))
            : undefined,
    };
    await DovizFisSqlRepository.saveViaProcedure(dto, { dbServer: c.hedef.dbServer, dbName: c.hedef.dbName });
    const yeni = (await R.request().input("G", sql.UniqueIdentifier, fis.GUID_METIN).query(`SELECT TOP 1 FIS_ID, TARIH, ZAMAN FROM dbo.TODVZ_FIS WHERE GUID=@G ORDER BY FIS_ID`))
        .recordset?.[0];
    if (!yeni)
        throw new Error("Fiş hedef alana kaydedildi ama kopyası bulunamadı.");
    const hedefId = Number(yeni.FIS_ID);
    await dovizSonrasi(c, aday, fis, dtoSatirlar.map((x) => x.s), hedefId, { tarihGeriYaz: kilitli && c.zorla, ilk: !mevcut, kullaniciId: kullaniciId ?? null });
    return { hedefId };
}
