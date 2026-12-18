import sql from "mssql";
import { SarrafFisSqlRepository } from "../../models/sarrafFisSql.repository.js";
import { EVRAK_TURU_SARRAF, gibeGonderildiMi } from "../../models/ebelgeGonderimKilidi.js";
import { GAYRI_RESMI_DIZAYN_TIPI } from "../../models/ebelgeKaynak.repository.js";
import { logger } from "../../utils/logger.js";
import { ebelgeKayitlariniKopyala, gonderimSuruyor } from "./ebelgeDurumKopya.js";
import { hizliSatisIsaretiKopyala, kolonVar, satirGuncelle, vezneNedeni } from "./fisAktarimOrtak.js";
import { acikKume, adayIstegi, belgeAdi, idSuzgeci } from "./fisAktarimTur.js";
/**
 * Sarraf fişi aktarımı (docs/ALAN_FIS_AKTARIM.md Faz 4).
 * Kimlik: kopya A'nın GUID'ini taşır (SODVZ_SARRAF_FISI_KAYDET GUID'le bulur). Kopya R'nin kendi kayıt işleviyle
 * (SarrafFisSqlRepository.saveFis) yazılır: satır / ödeme satırı, vezne bakiyesi, işçilik ve hesap ödemesi hareketi R'de bir kez işlenir
 * (FA5). F1 / F10 sarmalayıcısı kullanılmaz: o her kayıtta ICE'ye mükellef sorar ve numara ayırır; aktarımda numara A'daki gibi kalır.
 * saveFis numara çakışmasını denetlemediği için çakışma burada aranır (R'nin sarraf fişleri, faturaları, giden kutusu) (FA11).
 */
export const TUR_SARRAF = "SARRAF";
/** Kayıttan sonra A'dan eşitlenmeyen başlık alanları: eşlenerek yazılan kimlikler, numara, tutarlar, iz alanları */
const BASLIK_HARIC = [
    "SARRAF_FISI_ID", "VEZNE_ID", "CARI_KART_ID", "TARIH", "SAAT", "FIS_NO", "IRSALIYE_NO", "TIP", "EKLEYEN_ID", "EKLEME_ZAMANI",
    "GUNCELLEYEN_ID", "GUNCELLEME_ZAMANI", "ALTIN_HAS_KURU", "KDV_ORANI", "KDV", "SUPHELI_ISLEMLER_YETKILI_ID", "YETKILI_KISI_ID", "GUID",
    "SOFOR_ID", "KAYITSIZ_MUSTERI_ID", "FAVORI_PARA_ID", "ISTATISTIK_ID", "BANKA_HESABI_ID", "IPTAL", "IPTAL_TARIHI", "IPTAL_EDEN_ID",
    "ALIS_KURU", "SATIS_KURU", "GUMUS_HAS_KURU",
];
const gayriResmiDegil = (kolon) => `NOT EXISTS (SELECT 1 FROM dbo.TODVZ_ISTATISTIK GRI WHERE GRI.ISTATISTIK_ID=${kolon} AND GRI.FIS_DIZAYN_TIPI=${GAYRI_RESMI_DIZAYN_TIPI})`;
const ADAY_KOSULU = `ISNULL(F.IPTAL,0)=0 AND ${gayriResmiDegil("F.ISTATISTIK_ID")}
  AND EXISTS (SELECT 1 FROM dbo.TODVZ_SARRAF_FISI_SATIRI S WHERE S.SARRAF_FISI_ID=F.SARRAF_FISI_ID)`;
const metin = (v) => String(v ?? "").trim();
export const sarrafIsleyici = {
    tur: TUR_SARRAF,
    ad: "Sarraf fişi",
    async hazirMi(c) {
        const q = `SELECT CASE WHEN OBJECT_ID('dbo.TODVZ_SARRAF_FISI','U') IS NULL OR OBJECT_ID('dbo.TODVZ_SARRAF_FISI_SATIRI','U') IS NULL
      OR COL_LENGTH('dbo.TODVZ_SARRAF_FISI','GUID') IS NULL OR COL_LENGTH('dbo.TODVZ_SARRAF_FISI','IPTAL') IS NULL THEN 0 ELSE 1 END AS V`;
        const [a, r] = await Promise.all([c.kaynakPool.request().query(q), c.hedefPool.request().query(q)]);
        return Number(a.recordset?.[0]?.V) === 1 && Number(r.recordset?.[0]?.V) === 1;
    },
    async adaylar(c, adet) {
        const req = adayIstegi(c, TUR_SARRAF).input("N", sql.Int, adet);
        const ek = idSuzgeci(c, req, "F.SARRAF_FISI_ID");
        const r = await req.query(`${acikKume("dbo.TODVZ_SARRAF_FISI", "SARRAF_FISI_ID")}
      SELECT TOP (@N) F.SARRAF_FISI_ID, F.FIS_NO, F.IRSALIYE_NO, F.TARIH, CAST(F.GUID AS VARCHAR(36)) AS GUID
      FROM #ACIK X JOIN dbo.TODVZ_SARRAF_FISI F ON F.SARRAF_FISI_ID = X.ID
      WHERE ${ADAY_KOSULU}${ek}
      ORDER BY F.TARIH, F.SAAT, F.SARRAF_FISI_ID;
      DROP TABLE #ACIK;`);
        return (r.recordset || []).map((x) => ({
            id: x.SARRAF_FISI_ID,
            belge: belgeAdi(x.FIS_NO, x.IRSALIYE_NO),
            tarih: x.TARIH ?? null,
            guid: x.GUID,
        }));
    },
    async kalan(c) {
        const req = adayIstegi(c, TUR_SARRAF);
        const ek = idSuzgeci(c, req, "F.SARRAF_FISI_ID");
        const r = await req.query(`${acikKume("dbo.TODVZ_SARRAF_FISI", "SARRAF_FISI_ID")}
      SELECT COUNT(*) AS N FROM #ACIK X JOIN dbo.TODVZ_SARRAF_FISI F ON F.SARRAF_FISI_ID = X.ID WHERE ${ADAY_KOSULU}${ek};
      DROP TABLE #ACIK;`);
        return Number(r.recordset?.[0]?.N) || 0;
    },
    async bagla(c, adaylar) {
        const sonuc = new Map();
        const guidli = adaylar.filter((a) => a.guid);
        if (!guidli.length)
            return sonuc;
        const r = await c.hedefPool
            .request()
            .input("X", sql.NVarChar(sql.MAX), guidli.map((a) => `<g>${a.guid}</g>`).join(""))
            .query(`
        DECLARE @xd XML = CAST(@X AS XML);
        SELECT CAST(F.GUID AS VARCHAR(36)) AS GUID, MIN(F.SARRAF_FISI_ID) AS ID FROM dbo.TODVZ_SARRAF_FISI F
        WHERE F.GUID IN (SELECT X.g.value('.', 'uniqueidentifier') FROM @xd.nodes('/g') X(g)) GROUP BY F.GUID`);
        const m = new Map((r.recordset || []).map((x) => [String(x.GUID).toLowerCase(), Number(x.ID)]));
        for (const a of guidli) {
            const h = m.get(String(a.guid).toLowerCase());
            if (h)
                sonuc.set(a.id, h);
        }
        return sonuc;
    },
    aktar: (c, aday) => sarrafFisiAktar(c, aday),
    tamamla: sarrafTamamla,
};
/** Numara hedefte başka bir belgede var mı (sarraf fişinin seri / belge no'su; belge no faturada ve giden kutusunda da aranır) */
export async function numaraHedefte(R, n) {
    const r = await R.request()
        .input("S", sql.VarChar(50), n.seri || "")
        .input("B", sql.VarChar(50), n.belge || "")
        .input("SG", sql.VarChar(40), n.haricSarrafGuid || null)
        .input("FE", sql.VarChar(40), n.haricFaturaEttn || null).query(`
      DECLARE @N VARCHAR(50) = NULL;
      IF OBJECT_ID('dbo.TODVZ_SARRAF_FISI','U') IS NOT NULL
        SELECT TOP 1 @N = CASE WHEN LEN(@S)>0 AND RTRIM(FIS_NO)=@S THEN @S ELSE @B END FROM dbo.TODVZ_SARRAF_FISI
        WHERE ((LEN(@S)>0 AND FIS_NO=@S) OR (LEN(@B)>0 AND IRSALIYE_NO=@B)) AND (@SG IS NULL OR GUID IS NULL OR GUID<>CAST(@SG AS UNIQUEIDENTIFIER));
      IF @N IS NULL AND LEN(@B)>0 AND OBJECT_ID('dbo.TODVZ_FATURA','U') IS NOT NULL
        SELECT TOP 1 @N = @B FROM dbo.TODVZ_FATURA WHERE FATURA_NO=@B AND (@FE IS NULL OR ETTN IS NULL OR ETTN<>CAST(@FE AS UNIQUEIDENTIFIER));
      IF @N IS NULL AND LEN(@B)>0 AND OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') IS NOT NULL
        EXEC sp_executesql N'SELECT TOP 1 @n = @b FROM dbo.TODVZ_EBELGE_GIDEN WHERE BELGE_NO=@b', N'@n VARCHAR(50) OUTPUT, @b VARCHAR(50)', @n=@N OUTPUT, @b=@B;
      SELECT @N AS N;`);
    return r.recordset?.[0]?.N ?? null;
}
/**
 * Kayıttan sonraki adımlar: kayıt işlevinin yazmadığı alanlar, A'daki numaranın korunması, hızlı satış işareti, e-Belge kayıtları.
 * Hepsi yeniden çalıştırılabilir: yarıda kalan aktarımı tamamlamada da kullanılır. seri / belge: kopyada olması gereken numara (null:
 * R'nin verdiği kalır).
 */
async function sarrafSonrasi(c, aday, fis, odemeler, hedefId, o) {
    const { kaynakPool: A, hedefPool: R } = c;
    // Kayıt işlevinin yazmadığı alanlar A'daki gibi (e-Belge ETTN / durumu, kimlik belgesi…)
    await satirGuncelle(R, "TODVZ_SARRAF_FISI", { SARRAF_FISI_ID: hedefId }, fis, BASLIK_HARIC);
    if (await kolonVar(R, "TODVZ_ODEME_SATIRI", "BANKA_ACIKLAMA")) {
        for (const o of odemeler) {
            if (o.BANKA_ACIKLAMA == null)
                continue;
            await R.request().input("I", sql.Int, hedefId).input("S", sql.Int, o.SATIR_NO).input("B", sql.VarChar(250), o.BANKA_ACIKLAMA)
                .query(`UPDATE dbo.TODVZ_ODEME_SATIRI SET BANKA_ACIKLAMA=@B WHERE SARRAF_FISI_ID=@I AND SATIR_NO=@S`);
        }
    }
    // Numara denetimi: kayıt işlevi verilen numarayı değiştirmemeli (gönderilmiş belgede hiç değişmez)
    const kayitli = (await R.request().input("I", sql.Int, hedefId).query(`SELECT RTRIM(FIS_NO) AS S, RTRIM(ISNULL(IRSALIYE_NO,'')) AS B FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID=@I`))
        .recordset?.[0];
    if (kayitli && ((o.seri && metin(kayitli.S) !== o.seri) || (o.belge && metin(kayitli.B) !== o.belge))) {
        logger.warn(`[Fiş aktarımı] Sarraf fişi ${aday.belge}: hedefte numara ${kayitli.S} / ${kayitli.B} yazıldı; kaynaktaki numara geri yazılıyor.`);
        await R.request().input("I", sql.Int, hedefId).input("S", sql.Char(20), o.seri).input("B", sql.Char(20), o.belge)
            .query(`UPDATE dbo.TODVZ_SARRAF_FISI SET FIS_NO=COALESCE(@S, FIS_NO), IRSALIYE_NO=COALESCE(@B, IRSALIYE_NO) WHERE SARRAF_FISI_ID=@I`);
    }
    await hizliSatisIsaretiKopyala(A, R, "sarraf", aday.id, hedefId, o.kullaniciId);
    // GİB'e gönderilmiş belgenin kayıtları R'ye, R'deki kopyanın kimliğiyle (FA3)
    const atlanan = await ebelgeKayitlariniKopyala(A, R, EVRAK_TURU_SARRAF, aday.id, hedefId);
    if (atlanan.length)
        logger.warn(`[Fiş aktarımı] Sarraf fişi ${aday.belge}: ${atlanan.join("; ")}`);
}
/** Yarıda kalmış aktarımın tamamlanması: kayıt yeniden yapılmaz; A'daki numara R'de boştaysa kopyaya yazılır */
async function sarrafTamamla(c, aday, hedefId) {
    const { kaynakPool: A, hedefPool: R, esleme } = c;
    const fis = (await A.request().input("I", sql.Int, aday.id).query(`SELECT *, CAST(GUID AS VARCHAR(36)) AS GUID_METIN FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID=@I`)).recordset?.[0];
    if (!fis)
        return;
    const odemeler = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_ODEME_SATIRI WHERE SARRAF_FISI_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    const seri = metin(fis.FIS_NO);
    const belge = metin(fis.IRSALIYE_NO);
    const seriBos = !!seri && !(await numaraHedefte(R, { seri, haricSarrafGuid: fis.GUID_METIN }));
    const belgeBos = !!belge && !(await numaraHedefte(R, { belge, haricSarrafGuid: fis.GUID_METIN }));
    await sarrafSonrasi(c, aday, fis, odemeler, hedefId, {
        seri: seriBos ? seri : null,
        belge: belgeBos ? belge : null,
        kullaniciId: (await esleme.kullanici(fis.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? null,
    });
}
async function sarrafFisiAktar(c, aday) {
    const { kaynakPool: A, hedefPool: R, esleme } = c;
    const fis = (await A.request().input("I", sql.Int, aday.id).query(`SELECT *, CAST(GUID AS VARCHAR(36)) AS GUID_METIN FROM dbo.TODVZ_SARRAF_FISI WHERE SARRAF_FISI_ID=@I`)).recordset?.[0];
    if (!fis)
        return { neden: "Fiş kaynak alanda bulunamadı (silinmiş olabilir)." };
    if (fis.IPTAL)
        return { neden: "Fiş iptal edilmiş; aktarılmaz." };
    if (!fis.GUID_METIN)
        return { neden: "Fişin kimliği (GUID) yok; aktarılamaz." };
    const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_SARRAF_FISI_SATIRI WHERE SARRAF_FISI_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    if (!satirlar.length)
        return { neden: "Fişin satırı yok; aktarılmaz." };
    const odemeler = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_ODEME_SATIRI WHERE SARRAF_FISI_ID=@I ORDER BY SATIR_NO`)).recordset || [];
    if (await gonderimSuruyor(A, EVRAK_TURU_SARRAF, aday.id)) {
        return { neden: "e-Belge gönderimi sürüyor; sonuç gelince sonraki geçişte aktarılır." };
    }
    const gonderildi = await gibeGonderildiMi(A, EVRAK_TURU_SARRAF, aday.id);
    // Tanımlar: koduyla eşlenir, R'de yoksa kopyalanır (FA10)
    const vezneId = await esleme.vezne(fis.VEZNE_ID);
    if (vezneId == null || vezneId === 0)
        return { neden: vezneNedeni(vezneId) };
    const istatistikId = fis.ISTATISTIK_ID ? await esleme.istatistik(fis.ISTATISTIK_ID) : null;
    if (fis.ISTATISTIK_ID && !istatistikId)
        return { neden: "Fişin istatistik kodu kaynak alanda bulunamadı." };
    let cariKartId = null;
    if (fis.CARI_KART_ID) {
        cariKartId = await esleme.cari(fis.CARI_KART_ID);
        if (!cariKartId)
            return { neden: "Fişin carisi kaynak alanda bulunamadı." };
    }
    else if (fis.KAYITSIZ_MUSTERI_ID) {
        const km = await esleme.kayitsizMusteri(fis.KAYITSIZ_MUSTERI_ID);
        if (!km)
            return { neden: "Fişin kayıtsız müşterisi kaynak alanda bulunamadı." };
        cariKartId = -km; // saveFis: eksi değer kayıtsız müşteridir
    }
    const kullaniciId = (await esleme.kullanici(fis.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? 1;
    const dtoSatirlar = [];
    for (const s of satirlar) {
        const urunId = await esleme.para(s.URUN_ID);
        if (!urunId)
            return { neden: `Satır ${s.SATIR_NO}: ürün (para birimi) kaynak alanda bulunamadı.` };
        dtoSatirlar.push({
            satirId: null,
            satirNo: Number(s.SATIR_NO),
            urunId,
            miktar: Number(s.MIKTAR) || 0,
            milyem: Number(s.MILYEM) || 0,
            hasGram: Number(s.HAS_GRAM) || 0,
            adet: Number(s.ADET) || 0,
            iscilikiMiktari: Number(s.ISCILIK_MIKTARI) || 0,
            iscilikHasGram: Number(s.ISCILIK_HAS_GRAM) || 0,
            iscilikTutari: s.ISCILIK_TUTARI ?? null,
            aciklama: s.ACIKLAMA ?? null,
            iscilikHesaplamaSekli: s.ISCILIK_HESAPLAMA_SEKLI ?? null,
            kur: Number(s.KUR) || 0,
            tutar: Number(s.TUTAR) || 0,
            urunTipi: Number(s.URUN_TIPI) || 0,
            urunOgesiParaId: s.URUN_OGESI_PARA_ID ? await esleme.para(s.URUN_OGESI_PARA_ID) : null,
            karat: s.KARAT ?? null,
        });
    }
    // Ödeme: 0 vezne, 1 cari, 2 POS, 3 hesap / banka. Eşlenemeyen cari / POS saveFis'te sessizce vezneye döner → aktarılmaz.
    const dtoOdemeler = [];
    for (const o of odemeler) {
        const oat = Number(o.ODEME_ARACI_TURU) || 0;
        const satir = `Ödeme satırı ${o.SATIR_NO}`;
        let odemeCari = null;
        let posId = null;
        let bankaId = null;
        if (oat === 1) {
            if (o.CARI_KART_ID) {
                odemeCari = await esleme.cari(o.CARI_KART_ID);
                if (!odemeCari)
                    return { neden: `${satir}: cari kaynak alanda bulunamadı.` };
            }
            else if (!cariKartId || cariKartId < 0)
                return { neden: `${satir}: cariye ödemenin carisi yok.` };
        }
        else if (oat === 2) {
            posId = await esleme.pos(o.POS_CIHAZI_ID);
            if (!posId)
                return { neden: `${satir}: POS cihazı kaynak alanda bulunamadı.` };
        }
        else if (oat === 3) {
            if (o.CARI_KART_ID) {
                odemeCari = await esleme.banka(o.CARI_KART_ID);
                if (!odemeCari)
                    return { neden: `${satir}: banka hesabı kaynak alanda bulunamadı.` };
            }
        }
        if (o.BANKA_ID) {
            bankaId = await esleme.banka(o.BANKA_ID);
            if (!bankaId)
                return { neden: `${satir}: banka hesabı kaynak alanda bulunamadı.` };
        }
        const paraId = o.PARA_ID ? await esleme.para(o.PARA_ID) : null;
        if (o.PARA_ID && !paraId)
            return { neden: `${satir}: para birimi kaynak alanda bulunamadı.` };
        const iskontoId = o.ISKONTO_ID ? await esleme.iskonto(o.ISKONTO_ID) : null;
        dtoOdemeler.push({
            satirNo: Number(o.SATIR_NO),
            islemeYeri: Number(o.ISLEME_YERI) || 0,
            odemeAraciTuru: oat,
            cariKartId: odemeCari,
            paraId,
            paraKodu: o.PARA_KODU ?? null,
            paraAdi: o.PARA_ADI ?? null,
            iskontoId,
            posCihaziId: posId,
            bankaId,
            adet: o.ADET ?? null,
            miktar: Number(o.MIKTAR) || 0,
            milyem: Number(o.MILYEM) || 0,
            hasGram: Number(o.HAS_GRAM) || 0,
            kur: Number(o.KUR) || 0,
            tutar: Number(o.TUTAR) || 0,
            aciklama: o.ACIKLAMA ?? null,
            degistirildi: !!o.DEGISTIRILDI,
        });
    }
    // Numara ve dönem kilidi (FA11, FA11b). Seri no (iç numara) ile belge no (GİB numarası) ayrı denetlenir; yalnız çakışan yenilenir.
    const seri = metin(fis.FIS_NO);
    const belge = metin(fis.IRSALIYE_NO);
    const seriCakisan = seri ? await numaraHedefte(R, { seri, haricSarrafGuid: fis.GUID_METIN }) : null;
    const belgeCakisan = belge ? await numaraHedefte(R, { belge, haricSarrafGuid: fis.GUID_METIN }) : null;
    const cakisan = [seriCakisan, belgeCakisan].filter(Boolean).join(" / ") || null;
    const tarih = fis.TARIH instanceof Date ? fis.TARIH : null;
    const kilitli = !!(c.donemOnay && tarih && tarih.getTime() <= c.donemOnay.getTime());
    if (belgeCakisan && gonderildi) {
        return { neden: `Belge no (${belgeCakisan}) hedef alanda başka bir belgede kullanılmış; GİB'e gönderilmiş belge yeniden numaralanamaz.` };
    }
    if ((cakisan || kilitli) && !c.zorla) {
        const nedenler = [];
        if (cakisan)
            nedenler.push(`numara (${cakisan}) hedef alanda başka bir belgede kullanılmış`);
        if (kilitli)
            nedenler.push(`tarih hedef alanın onaylanmış dönemine düşüyor (${c.donemOnay.toLocaleDateString("tr-TR")})`);
        const nasil = !cakisan
            ? "kendi numarasıyla"
            : belgeCakisan
                ? `${seriCakisan ? "yeni seri no ile, " : ""}belge no'suz (GİB numarası hedefte F10'da verilir)`
                : "yeni seri no ile (belge no kendisinin)";
        return { neden: `${nedenler.join("; ")}. "Yine de aktar" denirse ${nasil} aktarılır.`, onayGerekir: true };
    }
    // Zorla: yalnız çakışan numara yenilenir (FA11b). Seri no çakışırsa R'nin serisinden yeni seri no. Belge no çakışırsa belge no boş
    // kalır: GİB numarası R'de F10'da mükellefiyete göre verilir (kayıtta numara harcanmaz; yanlış türden numara alınıp yanmaz).
    const yeniSeri = c.zorla && !!seriCakisan;
    const belgesiz = c.zorla && !!belgeCakisan && !gonderildi;
    const dto = {
        sarrafFisiId: null,
        vezneId,
        cariKartId,
        tarih: (fis.TARIH ?? new Date()),
        saat: (fis.SAAT ?? fis.TARIH ?? null),
        seriNo: yeniSeri ? null : seri || null,
        belgeNo: belgesiz ? null : belge || null,
        fisNo: null,
        // A'da belge no'su boş fiş R'de de boş kalır (belge no fiş no'dan doldurulmaz); belge no'su çakışan da (F10'da verilir)
        belgeNoBos: !belge || belgesiz,
        tip: Number(fis.TIP) === 1 ? 1 : 0,
        altinHasKuru: Number(fis.ALTIN_HAS_KURU) || 0,
        kdvOrani: fis.KDV_ORANI ?? null,
        kdv: fis.KDV ?? 0,
        istisnaKodu: fis.E_BELGE_ISTISNA_KODU ?? null,
        eFaturaPosta: fis.E_FATURA_POSTA_KUTUSU ?? null,
        eIrsaliyePosta: fis.E_IRSALIYE_POSTA_KUTUSU ?? null,
        irsaliyeZamani: fis.IRSALIYE_ZAMANI ?? null,
        kisilikTipi: fis.KISILIK_TIPI ?? 0,
        uyrukId: fis.UYRUK_ID ?? null,
        ulkeId: fis.ULKE_ID ?? null,
        pasaportNo: fis.PASAPORT_NO ?? null,
        hukukiYapiId: fis.HUKUKI_YAPI_ID ?? null,
        vergiDairesiId: fis.VERGI_DAIRESI_ID ?? null,
        vergiKimlikNo: fis.VERGI_KIMLIK_NO ?? null,
        babaAdi: fis.BABA_ADI ?? null,
        adres: fis.ADRES ?? null,
        ilceId: fis.ILCE_ID ?? null,
        postaKoduId: fis.POSTA_KODU_ID ?? null,
        ilId: fis.IL_ID ?? null,
        vekilTuru: fis.VEKIL_TURU ?? null,
        vekilKisilikTipi: fis.VEKIL_KISILIK_TIPI ?? null,
        vekilAdi: fis.VEKIL_ADI ?? null,
        vekilKimlikNo: fis.VEKIL_KIMLIK_NO ?? null,
        eposta: fis.EPOSTA ?? null,
        telefonNo: fis.TELEFON_NO ?? null,
        meslekId: fis.MESLEK_ID ?? null,
        dogumTarihi: fis.DOGUM_TARIHI ?? null,
        dogumYeri: fis.DOGUM_YERI ?? null,
        kimlikSeriNo: fis.KIMLIK_SERI_NO ?? null,
        anneAdi: fis.ANNE_ADI ?? null,
        masakListesindeVar: !!fis.MASAK_LISTESINDE_VAR,
        supheliIslemlerYetkiliId: fis.SUPHELI_ISLEMLER_YETKILI_ID ? await esleme.kullanici(fis.SUPHELI_ISLEMLER_YETKILI_ID) : null,
        yetkiliKisiId: fis.YETKILI_KISI_ID ? await esleme.cari(fis.YETKILI_KISI_ID) : null,
        sirketTuru: fis.SIRKET_TURU ?? null,
        kimlikGecerlilikTarihi: fis.KIMLIK_GECERLILIK_TARIHI ?? null,
        kimlikBelgeTuru: fis.KIMLIK_BELGE_TURU ?? null,
        dernekAmaci: fis.DERNEK_AMACI ?? null,
        yetkiliKisi: fis.YETKILI_KISI ?? null,
        cinsiyet: fis.CINSIYET ?? null,
        kimlikKaynagi: fis.KIMLIK_KAYNAGI ?? null,
        meslekUnvani: fis.MESLEK_UNVANI ?? null,
        calistigiKurum: fis.CALISTIGI_KURUM ?? null,
        vekilTipi: fis.VEKIL_TIPI ?? null,
        bankaHesabiId: fis.BANKA_HESABI_ID ? await esleme.cari(fis.BANKA_HESABI_ID) : null,
        eBelgeNot: fis.E_BELGE_NOT ?? null,
        belgeTuru: Number(fis.BELGE_TURU) || 0,
        // Şoför tanımı alanlar arasında eşlenmiyor: boş kalır (irsaliye bilgisi)
        soforId: null,
        unvan: fis.UNVAN ?? null,
        favoriParaId: fis.FAVORI_PARA_ID ? await esleme.para(fis.FAVORI_PARA_ID) : null,
        alisKuru: Number(fis.ALIS_KURU) || 0,
        satisKuru: Number(fis.SATIS_KURU) || 0,
        gumusHasKuru: Number(fis.GUMUS_HAS_KURU) || 0,
        kullaniciId,
        guid: fis.GUID_METIN,
        istatistikId,
        bankaAciklama: fis.BANKA_ACIKLAMA ?? null,
        // Kimlik belgesinin kendisi (ikili) kayıttan sonra satır eşitlemesiyle yazılır
        kimlikDegistirmeNedeni: fis.KIMLIK_DEGISTIRME_NEDENI ?? null,
        kimlikBelgeMime: fis.KIMLIK_BELGE_MIME ?? null,
        kimlikBelgeDosyaAdi: fis.KIMLIK_BELGE_DOSYA_ADI ?? null,
        satirlar: dtoSatirlar,
        odemeSatirlari: dtoOdemeler,
    };
    if (fis.SOFOR_ID)
        logger.info(`[Fiş aktarımı] Sarraf fişi ${aday.belge}: şoför tanımı hedefe taşınmadı.`);
    await SarrafFisSqlRepository.saveFis(dto, { dbServer: c.hedef.dbServer, dbName: c.hedef.dbName });
    const yeni = (await R.request().input("G", sql.UniqueIdentifier, fis.GUID_METIN).query(`SELECT TOP 1 SARRAF_FISI_ID FROM dbo.TODVZ_SARRAF_FISI WHERE GUID=@G ORDER BY SARRAF_FISI_ID`))
        .recordset?.[0];
    if (!yeni)
        throw new Error("Fiş hedef alana kaydedildi ama kopyası bulunamadı.");
    const hedefId = Number(yeni.SARRAF_FISI_ID);
    await sarrafSonrasi(c, aday, fis, odemeler, hedefId, {
        seri: !yeniSeri && seri ? seri : null,
        belge: !belgesiz && belge ? belge : null,
        kullaniciId: kullaniciId ?? null,
    });
    return { hedefId };
}
