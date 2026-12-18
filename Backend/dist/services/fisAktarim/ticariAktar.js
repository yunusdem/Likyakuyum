import sql from "mssql";
import { TicariSatisSqlRepository } from "../../models/ticariSatisSql.repository.js";
import { TicariIadeSqlRepository } from "../../models/ticariIadeSql.repository.js";
import { STOK_BELGE } from "../../models/ticariStokSql.repository.js";
import { EVRAK_TURU_PERAKENDE, gibeGonderildiMi } from "../../models/ebelgeGonderimKilidi.js";
import { GAYRI_RESMI_DIZAYN_TIPI } from "../../models/ebelgeKaynak.repository.js";
import { logger } from "../../utils/logger.js";
import { ebelgeKayitlariniKopyala, gonderimSuruyor } from "./ebelgeDurumKopya.js";
import { gelenBul, hizliSatisIsaretiKopyala, satirGuncelle, vezneNedeni } from "./fisAktarimOrtak.js";
import { acikKume, adayIstegi, belgeAdi, idSuzgeci, kilitKarari } from "./fisAktarimTur.js";
import { numaraHedefte } from "./sarrafAktar.js";
import { verilenNumarayiGeriAl } from "./numaratorEsitle.js";
import { kartlariEsle, sayimKilidi, stokHareketleri } from "./stokOrtak.js";
/**
 * Ticari satış ve satış iadesi aktarımı (docs/ALAN_FIS_AKTARIM.md Faz 6). TODVZ_FATURA'da FIS_KAYNAGI 1 (Hızlı Satış ticari ve Adisyon
 * kapanışının fişleri de bunlardır). Kimlik ETTN: kayıt işlevi yeni ETTN üretir, kopyaya A'nınki aynı işlemde yazılır (satış) ya da
 * hemen ardından (iade). Kopya R'nin kayıt işleviyle: stok çıkışı / reçete tüketimi, vezneden tahsilat, ödeme satırları R'de bir kez.
 * Stok kartı R'de koduyla bulunur, yoksa kopyalanır (FA10). Satış eksi stoğa takılmaz (satış kaynakta yapılmış); kampanya bağı taşınmaz
 * (indirim satırda aynen kalır). Adisyon / masa kayıtları aktarılmaz, fiş R'de sıradan satış fişidir.
 * İade, asıl satışın kopyası R'de yoksa bekler (uyarı; asıl aktarılınca sonraki geçişte gider).
 */
export const TUR_TICARI = "TICARI";
const BASLIK_HARIC = [
    "FATURA_ID", "VEZNE_ID", "FATURA_NO", "ETTN", "TARIH", "FATURA_TIPI", "SENARYO", "CARI_KART_ID", "PARA_ID", "KUR", "ARA_TOPLAM",
    "TOPLAM_KDV", "ISKONTO_ID", "ISKONTO_KODU", "ISKONTO_ORANI", "ISKONTO_TUTARI", "GENEL_TOPLAM", "EKLEYEN_ID", "EKLEME_ZAMANI",
    "GUNCELLEYEN_ID", "GUNCELLEME_ZAMANI", "FIS_KAYNAGI", "FIYAT_LISTESI_ID", "IPTAL", "IPTAL_TARIHI", "IPTAL_EDEN_ID", "ISTATISTIK_ID",
    "ISTATISTIK_KODU",
];
const SATIR_HARIC = [
    "FATURA_SATIR_ID", "FATURA_ID", "SATIR_NO", "ALTIN_URUN_ID", "BARKOD", "URUN_ADI", "AYAR", "MIKTAR", "BIRIM", "GRAM", "HAS_GRAM",
    "BIRIM_FIYAT", "TUTAR", "KDV_ORANI", "KDV_TUTARI", "TOPLAM_TUTAR", "STOK_PARA_ID", "STOK_MIKTAR", "STOK_KART_ID", "KAMPANYA_ID", "ADET",
    "PARA_KODU", "KUR", "KDV_DAHIL_FIYAT", "SATIR_ISKONTO_TURU", "SATIR_ISKONTO_DEGERI", "SATIR_ISKONTO_TUTARI",
];
const ADAY_KOSULU = `ISNULL(F.FIS_KAYNAGI,0)=1 AND ISNULL(F.IPTAL,0)=0 AND F.ETTN IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_ISTATISTIK GRI WHERE GRI.ISTATISTIK_ID=F.ISTATISTIK_ID AND GRI.FIS_DIZAYN_TIPI=${GAYRI_RESMI_DIZAYN_TIPI})
  AND EXISTS (SELECT 1 FROM dbo.TODVZ_FATURA_SATIRI S WHERE S.FATURA_ID=F.FATURA_ID)`;
const metin = (v) => String(v ?? "").trim();
export const ticariIsleyici = {
    tur: TUR_TICARI,
    ad: "Ticari satış fişi",
    async hazirMi(c) {
        const q = `SELECT CASE WHEN OBJECT_ID('dbo.TODVZ_FATURA','U') IS NULL OR COL_LENGTH('dbo.TODVZ_FATURA','FIS_KAYNAGI') IS NULL
      OR OBJECT_ID('dbo.TODVZ_STOK_KART','U') IS NULL OR OBJECT_ID('dbo.TODVZ_STOK_HAREKET','U') IS NULL
      OR COL_LENGTH('dbo.TODVZ_FATURA','ISTATISTIK_ID') IS NULL OR COL_LENGTH('dbo.TODVZ_FATURA','IPTAL') IS NULL THEN 0 ELSE 1 END AS V`;
        const [a, r] = await Promise.all([c.kaynakPool.request().query(q), c.hedefPool.request().query(q)]);
        return Number(a.recordset?.[0]?.V) === 1 && Number(r.recordset?.[0]?.V) === 1;
    },
    async adaylar(c, adet) {
        const req = adayIstegi(c, TUR_TICARI).input("N", sql.Int, adet);
        const ek = idSuzgeci(c, req, "F.FATURA_ID");
        const r = await req.query(`${acikKume("dbo.TODVZ_FATURA", "FATURA_ID")}
      SELECT TOP (@N) F.FATURA_ID, F.FATURA_NO, F.TARIH, CAST(F.ETTN AS VARCHAR(36)) AS ETTN
      FROM #ACIK X JOIN dbo.TODVZ_FATURA F ON F.FATURA_ID = X.ID
      WHERE ${ADAY_KOSULU}${ek}
      ORDER BY F.TARIH, CASE WHEN F.FATURA_TIPI=2 THEN 1 ELSE 0 END, F.FATURA_ID;
      DROP TABLE #ACIK;`);
        return (r.recordset || []).map((x) => ({ id: x.FATURA_ID, belge: belgeAdi(x.FATURA_NO), tarih: x.TARIH ?? null, guid: x.ETTN }));
    },
    async kalan(c) {
        const req = adayIstegi(c, TUR_TICARI);
        const ek = idSuzgeci(c, req, "F.FATURA_ID");
        const r = await req.query(`${acikKume("dbo.TODVZ_FATURA", "FATURA_ID")}
      SELECT COUNT(*) AS N FROM #ACIK X JOIN dbo.TODVZ_FATURA F ON F.FATURA_ID = X.ID WHERE ${ADAY_KOSULU}${ek};
      DROP TABLE #ACIK;`);
        return Number(r.recordset?.[0]?.N) || 0;
    },
    async bagla(c, adaylar) {
        const sonuc = new Map();
        const ettnli = adaylar.filter((a) => a.guid);
        if (!ettnli.length)
            return sonuc;
        const r = await c.hedefPool
            .request()
            .input("X", sql.NVarChar(sql.MAX), ettnli.map((a) => `<g>${a.guid}</g>`).join(""))
            .query(`
        DECLARE @xd XML = CAST(@X AS XML);
        SELECT CAST(F.ETTN AS VARCHAR(36)) AS G, MIN(F.FATURA_ID) AS ID FROM dbo.TODVZ_FATURA F
        WHERE F.ETTN IN (SELECT X.g.value('.', 'uniqueidentifier') FROM @xd.nodes('/g') X(g)) GROUP BY F.ETTN`);
        const m = new Map((r.recordset || []).map((x) => [String(x.G).toLowerCase(), Number(x.ID)]));
        for (const a of ettnli) {
            const h = m.get(String(a.guid).toLowerCase());
            if (h)
                sonuc.set(a.id, h);
        }
        return sonuc;
    },
    aktar: (c, aday) => ticariFisiAktar(c, aday),
    tamamla: ticariTamamla,
};
/** Ödeme satırları (satış ve iade): cari / banka hesabı (CARI_KART_ID'de) / POS / para koduyla */
async function odemeleriEsle(esleme, odemeler) {
    const liste = [];
    for (const o of odemeler) {
        const oat = Number(o.ODEME_ARACI_TURU) || 0;
        const satir = `Ödeme satırı ${o.SATIR_NO}`;
        let cari = null;
        let pos = null;
        if (oat === 1 && o.CARI_KART_ID) {
            cari = await esleme.cari(o.CARI_KART_ID);
            if (!cari)
                return { neden: `${satir}: cari kaynak alanda bulunamadı.` };
        }
        else if (oat === 3 && o.CARI_KART_ID) {
            cari = await esleme.banka(o.CARI_KART_ID);
            if (!cari)
                return { neden: `${satir}: banka hesabı kaynak alanda bulunamadı.` };
        }
        else if (oat === 2 && o.POS_CIHAZI_ID) {
            pos = await esleme.pos(o.POS_CIHAZI_ID);
            if (!pos)
                return { neden: `${satir}: POS cihazı kaynak alanda bulunamadı.` };
        }
        const paraId = o.PARA_ID ? await esleme.para(o.PARA_ID) : null;
        if (o.PARA_ID && !paraId)
            return { neden: `${satir}: para birimi kaynak alanda bulunamadı.` };
        liste.push({
            satirNo: Number(o.SATIR_NO),
            odemeAraciTuru: oat,
            cariKartId: cari,
            posCihaziId: pos,
            cariKod: o.CARI_KOD ?? null,
            cariUnvan: o.CARI_UNVAN ?? null,
            paraId,
            paraKodu: metin(o.PARA_KODU) || "TL",
            paraAdi: o.PARA_ADI ?? null,
            miktar: o.MIKTAR ?? null,
            kur: Number(o.KUR) || 1,
            tutar: Number(o.TUTAR) || 0,
        });
    }
    return { liste };
}
/**
 * Kayıttan sonraki adımlar: kayıt işlevinin yazmadığı alanlar, hızlı satış işareti, e-Belge kayıtları. Yeniden çalıştırılabilir:
 * yarıda kalan aktarımı tamamlamada da kullanılır.
 */
async function ticariSonrasi(c, aday, fis, satirlar, kopyaId, kullaniciId) {
    const { kaynakPool: A, hedefPool: R, esleme } = c;
    // Kayıt işlevinin yazmadığı alanlar A'daki gibi (e-Belge durumu, istatistik…); satırlar 1'den sıralı
    await satirGuncelle(R, "TODVZ_FATURA", { FATURA_ID: kopyaId }, fis, BASLIK_HARIC, {
        ISTATISTIK_ID: fis.ISTATISTIK_ID ? await esleme.istatistik(fis.ISTATISTIK_ID) : null,
        ISTATISTIK_KODU: fis.ISTATISTIK_KODU ?? null,
    });
    for (let i = 0; i < satirlar.length; i++) {
        await satirGuncelle(R, "TODVZ_FATURA_SATIRI", { FATURA_ID: kopyaId, SATIR_NO: i + 1 }, satirlar[i], SATIR_HARIC);
    }
    await hizliSatisIsaretiKopyala(A, R, "ticari", aday.id, kopyaId, kullaniciId);
    const atlanan = await ebelgeKayitlariniKopyala(A, R, EVRAK_TURU_PERAKENDE, aday.id, kopyaId);
    if (atlanan.length)
        logger.warn(`[Fiş aktarımı] Ticari fiş ${aday.belge}: ${atlanan.join("; ")}`);
}
/**
 * Yarıda kalmış aktarımın tamamlanması: kayıt yeniden yapılmaz. A'daki numara R'de boştaysa kopyaya yazılır (kayıt işlevinin verdiği
 * numara geri verilir), ardından kayıttan sonraki adımlar.
 */
async function ticariTamamla(c, aday, hedefId) {
    const { kaynakPool: A, hedefPool: R, esleme } = c;
    const fis = (await A.request().input("I", sql.Int, aday.id).query(`SELECT *, CAST(ETTN AS VARCHAR(36)) AS ETTN_METIN FROM dbo.TODVZ_FATURA WHERE FATURA_ID=@I`)).recordset?.[0];
    if (!fis)
        return;
    const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_FATURA_SATIRI WHERE FATURA_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    const no = metin(fis.FATURA_NO);
    const kopya = (await R.request().input("I", sql.Int, hedefId).query(`SELECT RTRIM(FATURA_NO) AS NO FROM dbo.TODVZ_FATURA WHERE FATURA_ID=@I`)).recordset?.[0];
    if (!kopya)
        return;
    const verilen = metin(kopya.NO);
    if (no && verilen !== no && !(await numaraHedefte(R, { belge: no, haricFaturaEttn: fis.ETTN_METIN }))) {
        await R.request().input("I", sql.Int, hedefId).input("N", sql.VarChar(50), no).query(`UPDATE dbo.TODVZ_FATURA SET FATURA_NO=@N WHERE FATURA_ID=@I`);
        logger.warn(`[Fiş aktarımı] Ticari fiş ${aday.belge}: yarıda kalan aktarım tamamlanırken kaynaktaki numara geri yazıldı (${verilen} → ${no}).`);
        if (verilen)
            await verilenNumarayiGeriAl(R, verilen);
    }
    await ticariSonrasi(c, aday, fis, satirlar, hedefId, (await esleme.kullanici(fis.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? null);
}
async function ticariFisiAktar(c, aday) {
    const { kaynakPool: A, hedefPool: R, esleme } = c;
    const fis = (await A.request().input("I", sql.Int, aday.id).query(`SELECT *, CAST(ETTN AS VARCHAR(36)) AS ETTN_METIN FROM dbo.TODVZ_FATURA WHERE FATURA_ID=@I`))
        .recordset?.[0];
    if (!fis)
        return { neden: "Fiş kaynak alanda bulunamadı (silinmiş olabilir)." };
    if (fis.IPTAL)
        return { neden: "Fiş iptal edilmiş; aktarılmaz." };
    const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_FATURA_SATIRI WHERE FATURA_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    if (!satirlar.length)
        return { neden: "Fişin satırı yok; aktarılmaz." };
    const odemeler = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_FATURA_ODEME WHERE FATURA_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    const tip = Number(fis.FATURA_TIPI ?? 1);
    if (await gonderimSuruyor(A, EVRAK_TURU_PERAKENDE, aday.id))
        return { neden: "e-Belge gönderimi sürüyor; sonuç gelince sonraki geçişte aktarılır." };
    const gonderildi = await gibeGonderildiMi(A, EVRAK_TURU_PERAKENDE, aday.id);
    const vezneId = await esleme.vezne(fis.VEZNE_ID);
    if (vezneId == null || vezneId === 0)
        return { neden: vezneNedeni(vezneId) };
    const cariKartId = fis.CARI_KART_ID ? await esleme.cari(fis.CARI_KART_ID) : null;
    if (fis.CARI_KART_ID && !cariKartId)
        return { neden: "Fişin carisi kaynak alanda bulunamadı." };
    const kullaniciId = (await esleme.kullanici(fis.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? undefined;
    const kartlar = await kartlariEsle(esleme, satirlar.map((s) => s.STOK_KART_ID));
    if ("neden" in kartlar)
        return kartlar;
    const od = await odemeleriEsle(esleme, odemeler);
    if ("neden" in od)
        return od;
    const no = metin(fis.FATURA_NO);
    const tarih = fis.TARIH instanceof Date ? fis.TARIH : null;
    const cakisan = no ? await numaraHedefte(R, { belge: no, haricFaturaEttn: fis.ETTN_METIN }) : null;
    const karar = kilitKarari(c, { tarih, cakisan, gonderildi, sayimKilidi: await sayimKilidi(R, [...kartlar.map.values()], tarih) });
    if ("sonuc" in karar)
        return karar.sonuc;
    const ctxR = { dbServer: c.hedef.dbServer, dbName: c.hedef.dbName };
    let kopyaId;
    if (tip === 2) {
        // Satış iadesi: asıl satışın kopyası R'de olmalı (satır numaraları kayıt işlevinde ikisinde de 1'den)
        const bag = (await A.request().input("I", sql.Int, aday.id).query(`
      SELECT I.ASIL_FATURA_ID, I.NEDEN, RTRIM(F.FATURA_NO) AS ASIL_NO, CAST(F.ETTN AS VARCHAR(36)) AS ASIL_ETTN
      FROM dbo.TODVZ_TICARI_IADE I JOIN dbo.TODVZ_FATURA F ON F.FATURA_ID=I.ASIL_FATURA_ID WHERE I.IADE_FATURA_ID=@I`)).recordset?.[0];
        if (!bag)
            return { neden: "İadenin asıl satış fişi kaynak alanda bulunamadı." };
        let asilR = await gelenBul(R, c.kaynak.dbName, TUR_TICARI, Number(bag.ASIL_FATURA_ID));
        if (!asilR && bag.ASIL_ETTN) {
            asilR = (await R.request().input("E", sql.UniqueIdentifier, bag.ASIL_ETTN).query(`SELECT TOP 1 FATURA_ID FROM dbo.TODVZ_FATURA WHERE ETTN=@E ORDER BY FATURA_ID`))
                .recordset?.[0]?.FATURA_ID ?? null;
        }
        if (!asilR)
            return { neden: `İadesi alınan satış fişi (${bag.ASIL_NO}) henüz hedef alana aktarılmadı; o aktarılınca bu iade de aktarılır.` };
        const iadeSatir = (await A.request().input("I", sql.Int, aday.id).query(`SELECT IADE_SATIR_NO, ASIL_SATIR_NO FROM dbo.TODVZ_TICARI_IADE_SATIR WHERE IADE_FATURA_ID=@I`))
            .recordset || [];
        const asilNo = new Map(iadeSatir.map((x) => [Number(x.IADE_SATIR_NO), Number(x.ASIL_SATIR_NO)]));
        const kayit = await TicariIadeSqlRepository.kaydet({
            asilFaturaId: Number(asilR),
            vezneId,
            tarih: (fis.TARIH ?? new Date()),
            neden: bag.NEDEN ?? null,
            satirlar: satirlar.map((s) => ({ asilSatirNo: asilNo.get(Number(s.SATIR_NO)) ?? Number(s.SATIR_NO), miktar: Number(s.MIKTAR) || 0 })),
            odemeler: od.liste,
        }, kullaniciId, ctxR);
        kopyaId = Number(kayit?.faturaId ?? kayit?.fis?.faturaId ?? kayit?.id) || 0;
        if (!kopyaId) {
            kopyaId = Number((await R.request().input("A", sql.Int, asilR).query(`SELECT MAX(IADE_FATURA_ID) AS I FROM dbo.TODVZ_TICARI_IADE WHERE ASIL_FATURA_ID=@A`)).recordset?.[0]?.I) || 0;
        }
        if (!kopyaId)
            throw new Error("İade hedef alana kaydedildi ama kopyası bulunamadı.");
        await R.request().input("I", sql.Int, kopyaId).input("E", sql.UniqueIdentifier, fis.ETTN_METIN).input("N", sql.VarChar(50), karar.yeniNumara ? null : no || null)
            .query(`UPDATE dbo.TODVZ_FATURA SET ETTN=@E, FATURA_NO=COALESCE(@N, FATURA_NO) WHERE FATURA_ID=@I`);
    }
    else {
        // Satış: stok A'da yazıldıysa (adisyonda stok takibi kapalı olabilir) R'de de; porsiyon çarpanı A'daki stok çıkışından
        const hareket = await stokHareketleri(A, STOK_BELGE.SATIS, aday.id);
        const recete = await stokHareketleri(A, STOK_BELGE.RECETE, aday.id);
        const kartliSatirVar = satirlar.some((s) => s.STOK_KART_ID);
        const stokYazma = !kartliSatirVar || hareket.length > 0 || recete.length > 0;
        const iskOran = Number(fis.ISKONTO_ORANI) || 0;
        const iskTutar = Number(fis.ISKONTO_TUTARI) || 0;
        const girdi = {
            vezneId,
            faturaNo: karar.yeniNumara ? null : no || null,
            tarih: (fis.TARIH ?? new Date()),
            senaryo: fis.SENARYO ?? null,
            cariKartId,
            aliciVknTckn: fis.ALICI_VKN_TCKN ?? null,
            aliciUnvan: fis.ALICI_UNVAN ?? null,
            adres: fis.ADRES ?? null,
            ilce: fis.ILCE ?? null,
            il: fis.IL ?? null,
            vergiDairesi: fis.VERGI_DAIRESI ?? null,
            eposta: fis.EPOSTA ?? null,
            telefon: fis.TELEFON ?? null,
            iskontoId: fis.ISKONTO_ID ? await esleme.iskonto(fis.ISKONTO_ID) : null,
            iskontoKodu: fis.ISKONTO_KODU ?? null,
            iskontoTuru: iskOran > 0 ? 1 : iskTutar > 0 ? 2 : 0,
            iskontoDegeri: iskOran > 0 ? iskOran : iskTutar > 0 ? iskTutar : 0,
            fiyatListesiId: fis.FIYAT_LISTESI_ID ? await esleme.fiyatListesi(fis.FIYAT_LISTESI_ID) : null,
            eksiStokOnay: true,
            satirlar: satirlar.map((s) => {
                const h = hareket.find((x) => Number(x.SATIR_NO) === Number(s.SATIR_NO) && Number(x.CIKIS) > 0);
                const m = Number(s.MIKTAR) || 0;
                return {
                    stokKartId: s.STOK_KART_ID ? kartlar.map.get(Number(s.STOK_KART_ID)) : null,
                    miktar: m,
                    urunAdi: s.URUN_ADI ?? null,
                    birim: s.BIRIM ?? null,
                    kdvOrani: Number(s.KDV_ORANI) || 0,
                    kdvDahilFiyat: Number(s.KDV_DAHIL_FIYAT) || 0,
                    iskontoTuru: s.SATIR_ISKONTO_TURU ?? null,
                    iskontoDegeri: s.SATIR_ISKONTO_DEGERI ?? null,
                    kampanyaId: null,
                    stokCarpani: h && m > 0 ? Math.round((Number(h.CIKIS) / m) * 10000) / 10000 : null,
                };
            }),
            odemeler: od.liste,
        };
        // Kayıt ve ETTN tek işlemde: yarıda kesilirse kopya ETTN'siz kalmaz (ikinci geçişte ETTN ile bulunur ya da hiç yazılmamıştır)
        const tx = new sql.Transaction(R);
        await tx.begin();
        try {
            const k = await TicariSatisSqlRepository.kaydetIslemde(girdi, kullaniciId, ctxR, {
                tx,
                satirKdv: true,
                satirAdi: true,
                pasifKart: true,
                eksiStokSerbest: true,
                stokYazma,
            });
            kopyaId = Number(k.faturaId);
            await new sql.Request(tx).input("I", sql.Int, kopyaId).input("E", sql.UniqueIdentifier, fis.ETTN_METIN)
                .input("N", sql.VarChar(50), !karar.yeniNumara && no && metin(k.faturaNo) !== no ? no : null)
                .query(`UPDATE dbo.TODVZ_FATURA SET ETTN=@E, FATURA_NO=COALESCE(@N, FATURA_NO) WHERE FATURA_ID=@I`);
            const verilen = !karar.yeniNumara && no && metin(k.faturaNo) !== no ? metin(k.faturaNo) : "";
            if (verilen)
                logger.warn(`[Fiş aktarımı] Ticari fiş ${aday.belge}: hedefte ${verilen} numarası verildi; kaynaktaki numara geri yazıldı.`);
            await tx.commit();
            // Kayıt işlevinin harcadığı numara geri verilir (numara yanmaz)
            if (verilen && !(await verilenNumarayiGeriAl(R, verilen))) {
                logger.warn(`[Fiş aktarımı] Ticari fiş ${aday.belge}: hedefte verilen ${verilen} numarası geri verilemedi (sonrasında başka numara alınmış).`);
            }
        }
        catch (e) {
            await tx.rollback().catch(() => undefined);
            throw e;
        }
    }
    await ticariSonrasi(c, aday, fis, satirlar, kopyaId, kullaniciId ?? null);
    return { hedefId: kopyaId };
}
