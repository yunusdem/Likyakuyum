import sql from "mssql";
import { PerakendeSqlRepository } from "../../models/perakendeSql.repository.js";
import { EVRAK_TURU_PERAKENDE, gibeGonderildiMi } from "../../models/ebelgeGonderimKilidi.js";
import { GAYRI_RESMI_DIZAYN_TIPI } from "../../models/ebelgeKaynak.repository.js";
import { logger } from "../../utils/logger.js";
import { ebelgeKayitlariniKopyala, gonderimSuruyor } from "./ebelgeDurumKopya.js";
import { hizliSatisIsaretiKopyala, satirGuncelle, vezneNedeni } from "./fisAktarimOrtak.js";
import { acikKume, adayIstegi, belgeAdi, idSuzgeci } from "./fisAktarimTur.js";
import { numaraHedefte } from "./sarrafAktar.js";
import { verilenNumarayiGeriAl } from "./numaratorEsitle.js";
import { barkodluUrunHedefte } from "./urunAktar.js";
/**
 * Perakende (kuyum) fişi aktarımı (docs/ALAN_FIS_AKTARIM.md Faz 5). TODVZ_FATURA'da FIS_KAYNAGI 0; Ticari (FIS_KAYNAGI 1) Faz 6.
 * Kimlik: kopya A'nın ETTN'ini taşır (kayıt işlevi verilen ETTN'i yazar). Kopya R'nin kendi kayıt işleviyle
 * (PerakendeSqlRepository.createInvoice) yazılır: barkodsuz satırın stoğu, vezneden tahsilat, barkodlu ürünün satıldı işareti ve işçilik
 * hareketi R'de bir kez işlenir (FA5). Barkodlu ürün R'de barkoduyla bulunur; yoksa kartı R'ye kopyalanır (stoğu R'nin veznesinden düşer,
 * FA10); R'de satılmış ürünü satan fiş aktarılmaz. Numara A'daki gibi kalır; çakışma / kilitli dönem onay ister (FA11).
 */
export const TUR_FATURA = "FATURA";
const BASLIK_HARIC = [
    "FATURA_ID", "VEZNE_ID", "FATURA_NO", "ETTN", "TARIH", "FATURA_TIPI", "SENARYO", "CARI_KART_ID", "PARA_ID", "KUR", "ARA_TOPLAM",
    "TOPLAM_KDV", "ISKONTO_ID", "ISKONTO_KODU", "ISKONTO_ORANI", "ISKONTO_TUTARI", "GENEL_TOPLAM", "EKLEYEN_ID", "EKLEME_ZAMANI",
    "GUNCELLEYEN_ID", "GUNCELLEME_ZAMANI", "FIS_KAYNAGI", "FIYAT_LISTESI_ID", "IPTAL", "IPTAL_TARIHI", "IPTAL_EDEN_ID", "ISTATISTIK_ID",
    "ISTATISTIK_KODU",
];
/** Satırda kayıt işlevinin yazmadığı alanlar eşitlenir; kimlik / stok / tutar alanları hedefin hesapladığı gibi kalır */
const SATIR_HARIC = [
    "FATURA_SATIR_ID", "FATURA_ID", "SATIR_NO", "ALTIN_URUN_ID", "BARKOD", "URUN_ADI", "AYAR", "MIKTAR", "BIRIM", "GRAM", "HAS_GRAM",
    "BIRIM_FIYAT", "TUTAR", "KDV_ORANI", "KDV_TUTARI", "TOPLAM_TUTAR", "STOK_PARA_ID", "STOK_MIKTAR", "STOK_KART_ID", "KAMPANYA_ID", "ADET",
    "PARA_KODU", "KUR",
];
const ADAY_KOSULU = `ISNULL(F.FIS_KAYNAGI,0)=0 AND ISNULL(F.IPTAL,0)=0 AND F.ETTN IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM dbo.TODVZ_ISTATISTIK GRI WHERE GRI.ISTATISTIK_ID=F.ISTATISTIK_ID AND GRI.FIS_DIZAYN_TIPI=${GAYRI_RESMI_DIZAYN_TIPI})
  AND EXISTS (SELECT 1 FROM dbo.TODVZ_FATURA_SATIRI S WHERE S.FATURA_ID=F.FATURA_ID)`;
const metin = (v) => String(v ?? "").trim();
export const faturaIsleyici = {
    tur: TUR_FATURA,
    ad: "Perakende fişi",
    async hazirMi(c) {
        const q = `SELECT CASE WHEN OBJECT_ID('dbo.TODVZ_FATURA','U') IS NULL OR OBJECT_ID('dbo.TODVZ_FATURA_SATIRI','U') IS NULL
      OR COL_LENGTH('dbo.TODVZ_FATURA','IPTAL') IS NULL OR COL_LENGTH('dbo.TODVZ_FATURA','FIS_KAYNAGI') IS NULL
      OR COL_LENGTH('dbo.TODVZ_FATURA','ISTATISTIK_ID') IS NULL THEN 0 ELSE 1 END AS V`;
        const [a, r] = await Promise.all([c.kaynakPool.request().query(q), c.hedefPool.request().query(q)]);
        return Number(a.recordset?.[0]?.V) === 1 && Number(r.recordset?.[0]?.V) === 1;
    },
    async adaylar(c, adet) {
        const req = adayIstegi(c, TUR_FATURA).input("N", sql.Int, adet);
        const ek = idSuzgeci(c, req, "F.FATURA_ID");
        const r = await req.query(`${acikKume("dbo.TODVZ_FATURA", "FATURA_ID")}
      SELECT TOP (@N) F.FATURA_ID, F.FATURA_NO, F.TARIH, CAST(F.ETTN AS VARCHAR(36)) AS ETTN
      FROM #ACIK X JOIN dbo.TODVZ_FATURA F ON F.FATURA_ID = X.ID
      WHERE ${ADAY_KOSULU}${ek}
      ORDER BY F.TARIH, F.FATURA_ID;
      DROP TABLE #ACIK;`);
        return (r.recordset || []).map((x) => ({ id: x.FATURA_ID, belge: belgeAdi(x.FATURA_NO), tarih: x.TARIH ?? null, guid: x.ETTN }));
    },
    async kalan(c) {
        const req = adayIstegi(c, TUR_FATURA);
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
    aktar: (c, aday) => perakendeFisiAktar(c, aday),
    tamamla: perakendeTamamla,
};
/**
 * Kayıttan sonraki adımlar: A'daki numaranın korunması (kayıt işlevinin harcadığı numara geri verilir), kayıt işlevinin yazmadığı
 * alanlar, hızlı satış işareti, e-Belge kayıtları. Yeniden çalıştırılabilir: yarıda kalan aktarımı tamamlamada da kullanılır.
 * no: kopyada olması gereken numara (null: R'nin verdiği kalır).
 */
async function perakendeSonrasi(c, aday, fis, satirlar, kopyaId, o) {
    const { kaynakPool: A, hedefPool: R } = c;
    // Numara: kayıt işlevi seriyi R'nin numaratör ayarıyla başka türün sayıp yeni numara vermiş olabilir; çakışma yoktu, A'daki geri yazılır
    const yeni = (await R.request().input("I", sql.Int, kopyaId).query(`SELECT RTRIM(FATURA_NO) AS NO FROM dbo.TODVZ_FATURA WHERE FATURA_ID=@I`)).recordset?.[0];
    const no = o.no;
    if (yeni && no && metin(yeni.NO) !== no) {
        logger.warn(`[Fiş aktarımı] Perakende fişi ${aday.belge}: hedefte ${yeni.NO} numarası verildi; kaynaktaki numara geri yazılıyor.`);
        await R.request().input("I", sql.Int, kopyaId).input("N", sql.VarChar(50), no).input("E", sql.VarChar(50), metin(yeni.NO)).query(`
      UPDATE dbo.TODVZ_FATURA SET FATURA_NO=@N WHERE FATURA_ID=@I;
      UPDATE dbo.TODVZ_HESAP_HAREKETI SET ACIKLAMA='Perakende Fişi İşçilik - Fatura No: ' + @N WHERE ACIKLAMA='Perakende Fişi İşçilik - Fatura No: ' + @E;`);
        // Kayıt işlevinin harcadığı numara geri verilir (numara yanmaz)
        if (metin(yeni.NO) && !(await verilenNumarayiGeriAl(R, metin(yeni.NO)))) {
            logger.warn(`[Fiş aktarımı] Perakende fişi ${aday.belge}: hedefte verilen ${yeni.NO} numarası geri verilemedi (sonrasında başka numara alınmış).`);
        }
    }
    // Kayıt işlevinin yazmadığı alanlar A'daki gibi (e-Belge durumu, açıklama, kimlik belgesi…)
    await satirGuncelle(R, "TODVZ_FATURA", { FATURA_ID: kopyaId }, fis, BASLIK_HARIC);
    // Kayıt işlevi satırları sırayla 1'den numaralar
    for (let i = 0; i < satirlar.length; i++) {
        await satirGuncelle(R, "TODVZ_FATURA_SATIRI", { FATURA_ID: kopyaId, SATIR_NO: i + 1 }, satirlar[i], SATIR_HARIC);
    }
    await hizliSatisIsaretiKopyala(A, R, "perakende", aday.id, kopyaId, o.kullaniciId);
    // GİB'e gönderilmiş belgenin kayıtları R'ye (FA3)
    const atlanan = await ebelgeKayitlariniKopyala(A, R, EVRAK_TURU_PERAKENDE, aday.id, kopyaId);
    if (atlanan.length)
        logger.warn(`[Fiş aktarımı] Perakende fişi ${aday.belge}: ${atlanan.join("; ")}`);
}
/** Yarıda kalmış aktarımın tamamlanması: kayıt yeniden yapılmaz; A'daki numara R'de boştaysa kopyaya yazılır */
async function perakendeTamamla(c, aday, hedefId) {
    const { kaynakPool: A, hedefPool: R, esleme } = c;
    const fis = (await A.request().input("I", sql.Int, aday.id).query(`SELECT *, CAST(ETTN AS VARCHAR(36)) AS ETTN_METIN FROM dbo.TODVZ_FATURA WHERE FATURA_ID=@I`)).recordset?.[0];
    if (!fis)
        return;
    const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_FATURA_SATIRI WHERE FATURA_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    const no = metin(fis.FATURA_NO);
    const bos = !!no && !(await numaraHedefte(R, { belge: no, haricFaturaEttn: fis.ETTN_METIN }));
    await perakendeSonrasi(c, aday, fis, satirlar, hedefId, { no: bos ? no : null, kullaniciId: (await esleme.kullanici(fis.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? null });
}
async function perakendeFisiAktar(c, aday) {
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
    const odemeler = (await A.request().input("I", sql.Int, aday.id).query(`
      IF OBJECT_ID('dbo.TODVZ_FATURA_ODEME','U') IS NULL SELECT TOP 0 1 AS X ELSE SELECT * FROM dbo.TODVZ_FATURA_ODEME WHERE FATURA_ID=@I ORDER BY SATIR_NO`))
        .recordset || [];
    if (await gonderimSuruyor(A, EVRAK_TURU_PERAKENDE, aday.id)) {
        return { neden: "e-Belge gönderimi sürüyor; sonuç gelince sonraki geçişte aktarılır." };
    }
    const gonderildi = await gibeGonderildiMi(A, EVRAK_TURU_PERAKENDE, aday.id);
    const tip = Number(fis.FATURA_TIPI ?? 1);
    // Tanımlar (FA10)
    const vezneId = await esleme.vezne(fis.VEZNE_ID);
    if (vezneId == null || vezneId === 0)
        return { neden: vezneNedeni(vezneId) };
    const cariKartId = fis.CARI_KART_ID ? await esleme.cari(fis.CARI_KART_ID) : null;
    if (fis.CARI_KART_ID && !cariKartId)
        return { neden: "Fişin carisi kaynak alanda bulunamadı." };
    const istatistikId = fis.ISTATISTIK_ID ? await esleme.istatistik(fis.ISTATISTIK_ID) : null;
    if (fis.ISTATISTIK_ID && !istatistikId)
        return { neden: "Fişin istatistik kodu kaynak alanda bulunamadı." };
    const paraId = fis.PARA_ID ? await esleme.para(fis.PARA_ID) : null;
    if (fis.PARA_ID && !paraId)
        return { neden: "Fişin para birimi kaynak alanda bulunamadı." };
    const iskontoId = fis.ISKONTO_ID ? await esleme.iskonto(fis.ISKONTO_ID) : null;
    const kullaniciId = (await esleme.kullanici(fis.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? undefined;
    // Barkodlu satırların ürünü R'de (yoksa kart kopyalanır; R'de satılmışsa satış aktarılmaz)
    const dtoSatirlar = [];
    for (const s of satirlar) {
        const barkodlu = !!(s.ALTIN_URUN_ID || metin(s.BARKOD));
        let altinUrunId = null;
        if (barkodlu) {
            const u = await barkodluUrunHedefte(c, { altinUrunId: s.ALTIN_URUN_ID ?? null, barkod: metin(s.BARKOD) || null }, tip === 1);
            if ("neden" in u)
                return { neden: `Satır ${s.SATIR_NO}: ${u.neden}` };
            altinUrunId = u.altinUrunId;
        }
        dtoSatirlar.push({
            altinUrunId,
            barkod: metin(s.BARKOD) || null,
            urunAdi: s.URUN_ADI ?? "",
            ayar: s.AYAR ?? null,
            adet: s.ADET ?? null,
            miktar: Number(s.MIKTAR) || 0,
            birim: s.BIRIM ?? undefined,
            gram: Number(s.GRAM) || 0,
            hasGram: Number(s.HAS_GRAM) || 0,
            birimFiyat: Number(s.BIRIM_FIYAT) || 0,
            paraKodu: s.PARA_KODU ?? null,
            kur: s.KUR ?? null,
            tutar: Number(s.TUTAR) || 0,
            kdvOrani: Number(s.KDV_ORANI) || 0,
        });
    }
    const dtoOdemeler = [];
    for (const o of odemeler) {
        const oat = Number(o.ODEME_ARACI_TURU) || 0;
        const satir = `Ödeme satırı ${o.SATIR_NO}`;
        let odemeCari = null;
        let posId = null;
        if (oat === 1) {
            if (o.CARI_KART_ID) {
                odemeCari = await esleme.cari(o.CARI_KART_ID);
                if (!odemeCari)
                    return { neden: `${satir}: cari kaynak alanda bulunamadı.` };
            }
        }
        else if (oat === 3) {
            // Havale / banka ödemesi: CARI_KART_ID banka hesabının (TODVZ_BANKA) kimliğidir (Banka Hareketleri raporu böyle okur)
            if (o.CARI_KART_ID) {
                odemeCari = await esleme.banka(o.CARI_KART_ID);
                if (!odemeCari)
                    return { neden: `${satir}: banka hesabı kaynak alanda bulunamadı.` };
            }
        }
        else if (oat === 2 && o.POS_CIHAZI_ID) {
            posId = await esleme.pos(o.POS_CIHAZI_ID);
            if (!posId)
                return { neden: `${satir}: POS cihazı kaynak alanda bulunamadı.` };
        }
        const oParaId = o.PARA_ID ? await esleme.para(o.PARA_ID) : null;
        if (o.PARA_ID && !oParaId)
            return { neden: `${satir}: para birimi kaynak alanda bulunamadı.` };
        dtoOdemeler.push({
            satirNo: Number(o.SATIR_NO),
            odemeAraciTuru: oat,
            islemeYeri: o.ISLEME_YERI ?? undefined,
            cariKartId: odemeCari,
            posCihaziId: posId,
            cariKod: o.CARI_KOD ?? null,
            cariUnvan: o.CARI_UNVAN ?? null,
            paraId: oParaId,
            paraKodu: metin(o.PARA_KODU) || "TL",
            paraAdi: o.PARA_ADI ?? null,
            adet: o.ADET ?? null,
            miktar: o.MIKTAR ?? null,
            milyem: o.MILYEM ?? null,
            hasGram: o.HAS_GRAM ?? null,
            kur: Number(o.KUR) || 1,
            tutar: Number(o.TUTAR) || 0,
        });
    }
    // Numara ve dönem kilidi (FA11)
    const no = metin(fis.FATURA_NO);
    const cakisan = no ? await numaraHedefte(R, { belge: no, haricFaturaEttn: fis.ETTN_METIN }) : null;
    const tarih = fis.TARIH instanceof Date ? fis.TARIH : null;
    const kilitli = !!(c.donemOnay && tarih && tarih.getTime() <= c.donemOnay.getTime());
    if (cakisan && gonderildi) {
        return { neden: `Numara (${cakisan}) hedef alanda başka bir belgede kullanılmış; GİB'e gönderilmiş belge yeniden numaralanamaz.` };
    }
    if ((cakisan || kilitli) && !c.zorla) {
        const nedenler = [];
        if (cakisan)
            nedenler.push(`numara (${cakisan}) hedef alanda başka bir belgede kullanılmış`);
        if (kilitli)
            nedenler.push(`tarih hedef alanın onaylanmış dönemine düşüyor (${c.donemOnay.toLocaleDateString("tr-TR")})`);
        return { neden: `${nedenler.join("; ")}. "Yine de aktar" denirse ${cakisan ? "yeni numarayla" : "kendi numarasıyla"} aktarılır.`, onayGerekir: true };
    }
    // Yeni numara yalnız çakışmada (FA11b): kilitli dönemdeki belge kendi numarasıyla aktarılır, numarası yanmaz
    const yeniNumara = c.zorla && !!cakisan && !gonderildi;
    const dto = {
        faturaId: null,
        vezneId,
        faturaNo: yeniNumara ? undefined : no || undefined,
        ettn: fis.ETTN_METIN,
        tarih: (fis.TARIH ?? new Date()),
        faturaTipi: tip,
        senaryo: fis.SENARYO ?? undefined,
        cariKartId,
        aliciVknTckn: fis.ALICI_VKN_TCKN ?? undefined,
        aliciUnvan: fis.ALICI_UNVAN ?? undefined,
        adres: fis.ADRES ?? null,
        ilce: fis.ILCE ?? null,
        il: fis.IL ?? null,
        vergiDairesi: fis.VERGI_DAIRESI ?? null,
        eposta: fis.EPOSTA ?? null,
        telefon: fis.TELEFON ?? null,
        paraId: paraId ?? undefined,
        kur: Number(fis.KUR) || 1,
        iskontoId,
        iskontoKodu: fis.ISKONTO_KODU ?? null,
        iskontoOrani: fis.ISKONTO_ORANI ?? null,
        iskontoTutari: fis.ISKONTO_TUTARI ?? null,
        istatistikId,
        istatistikKodu: fis.ISTATISTIK_KODU ?? null,
        bankaAciklama: fis.BANKA_ACIKLAMA ?? null,
        kimlikDegistirmeNedeni: fis.KIMLIK_DEGISTIRME_NEDENI ?? null,
        kimlikBelgeMime: fis.KIMLIK_BELGE_MIME ?? null,
        kimlikBelgeDosyaAdi: fis.KIMLIK_BELGE_DOSYA_ADI ?? null,
        satirlar: dtoSatirlar,
        odemeler: dtoOdemeler,
    };
    const kayit = await PerakendeSqlRepository.createInvoice(dto, kullaniciId, { dbServer: c.hedef.dbServer, dbName: c.hedef.dbName });
    const hedefId = Number(kayit?.faturaId ?? kayit?.id);
    const yeni = (await R.request().input("E", sql.UniqueIdentifier, fis.ETTN_METIN).query(`SELECT TOP 1 FATURA_ID, RTRIM(FATURA_NO) AS NO FROM dbo.TODVZ_FATURA WHERE ETTN=@E ORDER BY FATURA_ID`))
        .recordset?.[0];
    if (!yeni)
        throw new Error("Fiş hedef alana kaydedildi ama kopyası bulunamadı.");
    const kopyaId = Number(yeni.FATURA_ID);
    if (hedefId && hedefId !== kopyaId)
        logger.warn(`[Fiş aktarımı] Perakende fişi ${aday.belge}: kayıt ${hedefId}, ETTN ile bulunan ${kopyaId}.`);
    await perakendeSonrasi(c, aday, fis, satirlar, kopyaId, { no: !yeniNumara && no ? no : null, kullaniciId: kullaniciId ?? null });
    return { hedefId: kopyaId };
}
