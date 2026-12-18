import sql from "mssql";
import { KasaHesapSqlRepository } from "../../models/kasaHesapSql.repository.js";
import { VezneTransferiSqlRepository } from "../../models/vezneTransferiSql.repository.js";
import { CariHareketSqlRepository } from "../../models/cariHareketSql.repository.js";
import { CariDekontSqlRepository } from "../../models/cariDekontSql.repository.js";
import { BankaSqlRepository } from "../../models/bankaSql.repository.js";
import { ISCILIK_KAYDI } from "../rapor/kaynak.js";
import { gelenBul, kolonVar, tabloVar, vezneNedeni } from "./fisAktarimOrtak.js";
import { imzaParca as P, kilitKarari } from "./fisAktarimTur.js";
import { isleyici } from "./stokBelgeAktar.js";
/**
 * Kasa hareketi, vezne transferi, cari hareket, emanet / virman dekontu, banka hareketi (docs/ALAN_FIS_AKTARIM.md Faz 7).
 * İstatistik kodları yok: türün bütün belgeleri gider (gayri resmi ayrımı yapılamaz, FA9). Doğal kimlikleri yok: kopya gelen kaydıyla
 * bilinir. Kopya R'nin kayıt işleviyle yazılır; vezne bakiyesi kayıt işlevinin kuralıyla R'de bir kez değişir.
 * Aktarılmayanlar (türev / açılış): fişlerin işçilik ve havale kasa kayıtları (fişle birlikte oluşur), Ticari stok giriş / tedarikçi
 * iadesinin cari hareketi (HT 6 / 7), online sipariş hakedişinin cari hareketi, yıl sonu devir açılışları (LKY_DEVIR_ACILIS, HT 5),
 * iptal edilmiş belgeler, e-Banka'dan gelen banka hareketleri (R kendi e-Banka'sından çekerse ikilenmesin).
 * Kilitli dönem: onay (FA11); "Yine de aktar"da kayıt onay tarihinin hemen sonrasına yapılır, sonra belgenin kendi tarihi yazılır
 * (kayıt yordamı onaylı döneme yazmayı reddeder; döviz fişindeki yolla aynı).
 */
export const TUR_KASA = "KASA";
export const TUR_VEZNE_TRANSFER = "VEZNE_TRANSFER";
export const TUR_CARI_HAREKET = "CARI_HAREKET";
export const TUR_DEKONT = "DEKONT";
export const TUR_BANKA = "BANKA";
const ctxR = (c) => ({ dbServer: c.hedef.dbServer, dbName: c.hedef.dbName });
const metin = (v) => String(v ?? "").trim();
/** Kayıt işlevine gidecek tarih: kilitli dönemde "Yine de aktar"da onay tarihinin hemen sonrası */
const kayitTarihi = (c, tarih, donemKilitli) => donemKilitli && c.zorla && c.donemOnay ? new Date(c.donemOnay.getTime() + 1000) : tarih ?? new Date();
/**
 * Kayıt işlevine giden tarih. Sürücü tarihi UTC okur (duvar saati UTC bileşenlerde); kasa / vezne transferi / cari hareket / dekont işlevleri
 * metni `new Date()` ile okur: saat dilimli (Z) ISO verilir, aynı an yazılır. Banka işlevi metni duvar saati olarak okur (saat dilimsiz).
 */
const an = (d) => d.toISOString();
const duvar = (d) => d.toISOString().slice(0, 19);
/** Devir açılış kaydı mı (göç 006_devir'in listesi): tablo yoksa koşul boş */
const acilisDegil = async (c, tablo, kimlik) => (await tabloVar(c.kaynakPool, "LKY_DEVIR_ACILIS")) ? `NOT EXISTS (SELECT 1 FROM dbo.LKY_DEVIR_ACILIS DA WHERE DA.TABLO='${tablo}' AND DA.KAYIT_ID=${kimlik})` : "1=1";
const tarihiGeriYaz = async (c, tablo, idKolon, id, tarih) => {
    if (!tarih)
        return;
    await c.hedefPool.request().input("I", sql.Int, id).input("T", sql.DateTime, tarih).query(`UPDATE dbo.${tablo} SET TARIH=@T WHERE ${idKolon}=@I`);
};
// ------------------------------------------------------------------------------------------------------------------------------
// Kasa hareketi (TODVZ_HESAP_HAREKETI)
// ------------------------------------------------------------------------------------------------------------------------------
/**
 * Kasa deposunun kaydı (KasaHesapSqlRepository.saveHareket) her çağrıda tabloları ve yordamları yeniden kurar ve kaydı
 * son 5000 hareket içinde arayarak geri okur: kayıt başına ~100 ms (yordamın kendisi ~7 ms). Aktarım aynı hedef alanda
 * ilk kaydı depo üzerinden yapar (kurulum), sonrakileri aynı yordamla, deponun yeni kayıttaki çağrısının birebir aynısıyla yazar:
 * dönem denetimi, vezne bakiyesi ve değişiklik kaydı yordamda (Faz 8 hız ölçümü 17.12: 130 → ~30 ms / kayıt).
 */
const KASA_YORDAMI_HAZIR = new WeakSet();
async function kasaYordamiylaKaydet(R, d, kullaniciId) {
    const r = await R.request()
        .input("HESAP_ID", sql.Int, d.hesapId)
        .input("TARIH", sql.DateTime, new Date(d.tarih))
        .input("ACIKLAMA", sql.VarChar(250), d.aciklama ? String(d.aciklama).trim() : null)
        .input("PARA_ID", sql.Int, d.paraId)
        .input("MEBLAG", sql.Float, d.meblag)
        .input("MIKTAR", sql.Float, d.miktar)
        .input("HAS_TUTARI", sql.Float, d.hasTutari)
        .input("KUR", sql.Float, d.kur)
        .input("KDV_ORANI", sql.Float, d.kdvOrani)
        .input("KDV", sql.Float, d.kdv)
        .input("TIP", sql.TinyInt, d.tip)
        .input("VEZNE_ID", sql.Int, d.vezneId)
        .input("KULLANICI_ID", sql.Int, kullaniciId)
        .input("DEGISIKLIK_TAKIP_VAR", sql.Bit, 0).query(`
      SET NOCOUNT ON;
      DECLARE @OUT_ID INT = 0;
      EXEC [dbo].[SODVZ_HESAP_HAREKETI_KAYDET]
        @HESAP_HAREKETI_ID = @OUT_ID OUTPUT, @HESAP_ID = @HESAP_ID, @TARIH = @TARIH, @ACIKLAMA = @ACIKLAMA, @PARA_ID = @PARA_ID,
        @MEBLAG = @MEBLAG, @KDV_ORANI = @KDV_ORANI, @KDV = @KDV, @TIP = @TIP, @VEZNE_ID = @VEZNE_ID, @KULLANICI_ID = @KULLANICI_ID,
        @DEGISIKLIK_TAKIP_VAR = @DEGISIKLIK_TAKIP_VAR, @MIKTAR = @MIKTAR, @HAS_TUTARI = @HAS_TUTARI, @KUR = @KUR;
      SELECT @OUT_ID AS RESULT_ID;`);
    return Number(r.recordset?.[0]?.RESULT_ID) || 0;
}
export const kasaIsleyici = isleyici({
    tur: TUR_KASA,
    ad: "Kasa hareketi",
    tablo: "TODVZ_HESAP_HAREKETI",
    idKolon: "HESAP_HAREKETI_ID",
    noKolon: "ACIKLAMA",
    tablolar: ["TODVZ_HESAP_HAREKETI", "TODVZ_HESAP"],
    imza: {
        from: `dbo.TODVZ_HESAP_HAREKETI B LEFT JOIN dbo.TODVZ_HESAP H ON H.HESAP_ID=B.HESAP_ID LEFT JOIN dbo.TODVZ_VEZNE V ON V.VEZNE_ID=B.VEZNE_ID
      LEFT JOIN dbo.TODVZ_PARA PP ON PP.PARA_ID=B.PARA_ID`,
        ifade: P.birlestir([P.tarih("B.TARIH"), P.kod("H.KOD"), P.kod("V.KOD"), P.kod("PP.KOD"), P.sayi("B.MEBLAG"), P.kod("ISNULL(B.TIP,0)"), P.metin("B.ACIKLAMA")]),
    },
    kosul: async (c) => `NOT ${ISCILIK_KAYDI("B")} AND ISNULL(B.ACIKLAMA,'') NOT LIKE 'Sarraf Fişi Ödeme - %' AND ${await acilisDegil(c, "TODVZ_HESAP_HAREKETI", "B.HESAP_HAREKETI_ID")}`,
    async aktar(c, aday) {
        const { kaynakPool: A, hedefPool: R, esleme } = c;
        const h = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_HESAP_HAREKETI WHERE HESAP_HAREKETI_ID=@I`)).recordset?.[0];
        if (!h)
            return { neden: "Hareket kaynak alanda bulunamadı (silinmiş olabilir)." };
        const tarih = h.TARIH ?? null;
        const karar = kilitKarari(c, { tarih, numarasiz: true });
        if ("sonuc" in karar)
            return karar.sonuc;
        const hesapId = await esleme.hesap(h.HESAP_ID);
        if (!hesapId)
            return { neden: "Hareketin kasa hesabı kaynak alanda bulunamadı." };
        // Kasa yordamı 0 kimlikli vezneyi olduğu gibi yazar (bakiye o vezneye işlenir)
        const vezneId = await esleme.vezne(h.VEZNE_ID);
        if (vezneId == null)
            return { neden: vezneNedeni(vezneId, "Hareketin") };
        const paraId = await esleme.para(h.PARA_ID);
        if (!paraId)
            return { neden: "Hareketin para birimi kaynak alanda bulunamadı." };
        const kullaniciId = (await esleme.kullanici(h.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? 1;
        const dto = {
            hesapId,
            tarih: an(kayitTarihi(c, tarih, karar.donemKilitli)),
            aciklama: h.ACIKLAMA ?? null,
            paraId,
            meblag: Number(h.MEBLAG) || 0,
            miktar: Number(h.MIKTAR) || 0,
            hasTutari: Number(h.HAS_TUTARI) || 0,
            kur: Number(h.KUR) || 0,
            kdvOrani: Number(h.KDV_ORANI) || 0,
            kdv: Number(h.KDV) || 0,
            tip: (Number(h.TIP) === 0 ? 0 : 1),
            vezneId,
        };
        let id = 0;
        let once = 0;
        if (KASA_YORDAMI_HAZIR.has(R)) {
            id = await kasaYordamiylaKaydet(R, dto, kullaniciId);
        }
        else {
            // Bu hedef alanda ilk kayıt: kasa deposu tabloları ve kayıt yordamını kurar
            once = Number((await R.request().query(`SELECT ISNULL(MAX(HESAP_HAREKETI_ID),0) AS M FROM dbo.TODVZ_HESAP_HAREKETI`)).recordset?.[0]?.M) || 0;
            try {
                const k = await KasaHesapSqlRepository.saveHareket(dto, kullaniciId, ctxR(c));
                id = Number(k?.hesapHareketiId) || 0;
            }
            catch (e) {
                // Kayıt işlevi kaydı son 5000 hareket içinde arar; daha eskisi "kaydedildi ancak okunamadı" der (kayıt yazılmıştır)
                if (!/okunamad/i.test(String(e?.message)))
                    throw e;
            }
            KASA_YORDAMI_HAZIR.add(R);
        }
        if (!id && once) {
            id = Number((await R.request().input("O", sql.Int, once).input("H", sql.Int, hesapId).input("M", sql.Float, Number(h.MEBLAG) || 0).input("V", sql.Int, vezneId)
                .query(`SELECT MAX(HESAP_HAREKETI_ID) AS I FROM dbo.TODVZ_HESAP_HAREKETI WHERE HESAP_HAREKETI_ID>@O AND HESAP_ID=@H AND VEZNE_ID=@V AND ABS(MEBLAG-@M)<0.0001`)).recordset?.[0]?.I) || 0;
        }
        if (!id)
            throw new Error("Kasa hareketi hedef alana kaydedildi ama kimliği okunamadı.");
        if (karar.donemKilitli && c.zorla)
            await tarihiGeriYaz(c, "TODVZ_HESAP_HAREKETI", "HESAP_HAREKETI_ID", id, tarih);
        return { hedefId: id };
    },
});
// ------------------------------------------------------------------------------------------------------------------------------
// Vezne transferi: numara R'nin serisinden (REF_NO numaratörü iki alanda ayrı işler; A'nın numarası R'nin sırasındaki numarayla çakışırdı)
// ------------------------------------------------------------------------------------------------------------------------------
export const vezneTransferIsleyici = isleyici({
    tur: TUR_VEZNE_TRANSFER,
    ad: "Vezne transferi",
    tablo: "TODVZ_VEZNE_TRANSFERI",
    idKolon: "VEZNE_TRANSFERI_ID",
    noKolon: "REF_NO",
    tablolar: ["TODVZ_VEZNE_TRANSFERI", "TODVZ_VEZNE_TRANSFERI_SATIRI"],
    imza: {
        from: "dbo.TODVZ_VEZNE_TRANSFERI B LEFT JOIN dbo.TODVZ_VEZNE VA ON VA.VEZNE_ID=B.ALAN_VEZNE_ID LEFT JOIN dbo.TODVZ_VEZNE VV ON VV.VEZNE_ID=B.VEREN_VEZNE_ID",
        ifade: P.birlestir([P.tarih("B.TARIH"), P.kod("VA.KOD"), P.kod("VV.KOD"), P.metin("B.ACIKLAMA"), P.satirlar("TODVZ_VEZNE_TRANSFERI_SATIRI", "VEZNE_TRANSFERI_ID", `${P.kod("PS.KOD")} + N':' + ${P.sayi("S.MIKTAR")}`, "LEFT JOIN dbo.TODVZ_PARA PS ON PS.PARA_ID=S.PARA_ID")]),
    },
    // Kayıt işlevi yalnız tutarı olan satırı yazar; tutarsız (0) transferin vezne etkisi yok, R'de reddedilirdi → aday değil
    kosul: "EXISTS (SELECT 1 FROM dbo.TODVZ_VEZNE_TRANSFERI_SATIRI S WHERE S.VEZNE_TRANSFERI_ID=B.VEZNE_TRANSFERI_ID AND S.PARA_ID>0 AND S.MIKTAR>0)",
    async aktar(c, aday) {
        const { kaynakPool: A, esleme } = c;
        const t = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_VEZNE_TRANSFERI WHERE VEZNE_TRANSFERI_ID=@I`)).recordset?.[0];
        if (!t)
            return { neden: "Transfer kaynak alanda bulunamadı (silinmiş olabilir)." };
        const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_VEZNE_TRANSFERI_SATIRI WHERE VEZNE_TRANSFERI_ID=@I ORDER BY SATIR_NO`)).recordset || [];
        const tarih = t.TARIH ?? null;
        const karar = kilitKarari(c, { tarih, numarasiz: true });
        if ("sonuc" in karar)
            return karar.sonuc;
        const alan = await esleme.vezne(t.ALAN_VEZNE_ID);
        const veren = await esleme.vezne(t.VEREN_VEZNE_ID);
        if (alan == null || alan === 0)
            return { neden: vezneNedeni(alan, "Transferin") };
        if (veren == null || veren === 0)
            return { neden: vezneNedeni(veren, "Transferin") };
        const dtoSatirlar = [];
        for (const s of satirlar) {
            const paraId = await esleme.para(s.PARA_ID);
            if (!paraId)
                return { neden: `Satır ${Number(s.SATIR_NO) + 1}: para birimi kaynak alanda bulunamadı.` };
            dtoSatirlar.push({ paraId, miktar: Number(s.MIKTAR) || 0 });
        }
        const kullaniciId = (await esleme.kullanici(t.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? 1;
        const k = await VezneTransferiSqlRepository.saveViaProcedure({
            tarih: an(kayitTarihi(c, tarih, karar.donemKilitli)),
            refNo: null,
            alanVezneId: alan,
            verenVezneId: veren,
            aciklama: t.ACIKLAMA ?? null,
            kullaniciId,
            satirlar: dtoSatirlar,
        }, ctxR(c));
        const id = Number(k?.id) || 0;
        if (!id)
            throw new Error("Vezne transferi hedef alana kaydedildi ama kimliği okunamadı.");
        if (karar.donemKilitli && c.zorla)
            await tarihiGeriYaz(c, "TODVZ_VEZNE_TRANSFERI", "VEZNE_TRANSFERI_ID", id, tarih);
        return { hedefId: id };
    },
});
// ------------------------------------------------------------------------------------------------------------------------------
// Cari hareket (nakit / havale / POS / dekont / virman; HT 5 devir, 6 stok girişi, 7 tedarikçi iadesi ve online hakediş hariç)
// ------------------------------------------------------------------------------------------------------------------------------
export const cariHareketIsleyici = isleyici({
    tur: TUR_CARI_HAREKET,
    ad: "Cari hareket",
    tablo: "TODVZ_CARI_HAREKET",
    idKolon: "CARI_HAREKET_ID",
    noKolon: "ACIKLAMA",
    tablolar: ["TODVZ_CARI_HAREKET", "TODVZ_CARI_HAREKET_SATIRI"],
    imza: {
        from: "dbo.TODVZ_CARI_HAREKET B LEFT JOIN dbo.TODVZ_CARI_KART C ON C.CARI_KART_ID=B.CARI_KART_ID LEFT JOIN dbo.TODVZ_VEZNE V ON V.VEZNE_ID=B.VEZNE_ID",
        ifade: P.birlestir([P.tarih("B.TARIH"), P.kod("C.KOD"), P.kod("ISNULL(B.HAREKET_TIPI,0)"), P.kod("ISNULL(B.TIP,0)"), P.kod("V.KOD"), P.metin("B.ACIKLAMA"), P.satirlar("TODVZ_CARI_HAREKET_SATIRI", "CARI_HAREKET_ID", `${P.kod("PS.KOD")} + N':' + ${P.sayi("S.MEBLAG")}`, "LEFT JOIN dbo.TODVZ_PARA PS ON PS.PARA_ID=S.PARA_ID")]),
    },
    kosul: async (c) => {
        const k = [
            "ISNULL(B.HAREKET_TIPI,0) NOT IN (5,6,7)",
            "EXISTS (SELECT 1 FROM dbo.TODVZ_CARI_HAREKET_SATIRI S WHERE S.CARI_HAREKET_ID=B.CARI_HAREKET_ID)",
            await acilisDegil(c, "TODVZ_CARI_HAREKET", "B.CARI_HAREKET_ID"),
        ];
        for (const [tablo, kolon] of [["TODVZ_ONLINE_HAKEDIS_CARI", "CARI_HAREKET_ID"], ["TODVZ_STOK_GIRIS", "CARI_HAREKET_ID"], ["TODVZ_STOK_TEDARIKCI_IADE", "CARI_HAREKET_ID"]]) {
            if (await kolonVar(c.kaynakPool, tablo, kolon))
                k.push(`NOT EXISTS (SELECT 1 FROM dbo.${tablo} TV WHERE TV.${kolon}=B.CARI_HAREKET_ID)`);
        }
        return k.join(" AND ");
    },
    async aktar(c, aday) {
        const { kaynakPool: A, esleme } = c;
        const h = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_CARI_HAREKET WHERE CARI_HAREKET_ID=@I`)).recordset?.[0];
        if (!h)
            return { neden: "Hareket kaynak alanda bulunamadı (silinmiş olabilir)." };
        const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_CARI_HAREKET_SATIRI WHERE CARI_HAREKET_ID=@I ORDER BY SATIR_NO`)).recordset || [];
        const tarih = h.TARIH ?? null;
        const karar = kilitKarari(c, { tarih, numarasiz: true });
        if ("sonuc" in karar)
            return karar.sonuc;
        const cariKartId = await esleme.cari(h.CARI_KART_ID);
        if (!cariKartId)
            return { neden: "Hareketin carisi kaynak alanda bulunamadı." };
        // Cari hareket kaydı 0 kimlikli vezneyi olduğu gibi yazar (nakit etkisi VEZNE_ID IS NOT NULL ile o vezneye)
        const vezneId = await esleme.vezne(h.VEZNE_ID);
        if (vezneId == null)
            return { neden: vezneNedeni(vezneId, "Hareketin") };
        const posCihaziId = h.POS_CIHAZI_ID ? await esleme.pos(h.POS_CIHAZI_ID) : null;
        if (h.POS_CIHAZI_ID && !posCihaziId)
            return { neden: "Hareketin POS cihazı kaynak alanda bulunamadı." };
        const dtoSatirlar = [];
        for (const s of satirlar) {
            const paraId = await esleme.para(s.PARA_ID);
            if (!paraId)
                return { neden: `Satır ${s.SATIR_NO}: para birimi kaynak alanda bulunamadı.` };
            dtoSatirlar.push({ paraId, meblag: Number(s.MEBLAG) || 0 });
        }
        const kullaniciId = (await esleme.kullanici(h.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? 1;
        const k = await CariHareketSqlRepository.create({ cariKartId, tarih: an(tarih ?? new Date()), hareketTipi: Number(h.HAREKET_TIPI) || 0, aciklama: h.ACIKLAMA ?? null, tip: Number(h.TIP) || 0, vezneId, posCihaziId, satirlar: dtoSatirlar }, kullaniciId, ctxR(c));
        const id = Number(k?.id) || 0;
        if (!id)
            throw new Error("Cari hareket hedef alana kaydedildi ama kimliği okunamadı.");
        return { hedefId: id };
    },
});
// ------------------------------------------------------------------------------------------------------------------------------
// Emanet / virman dekontu: iptal edilmişler hariç. "Önceki belge" (ONCEKI_ID) kullanıcının bağladığı dekont numarasıdır (düzeltme aynı kaydı
// günceller): kopyada R'deki kopyasına bağlanır; önceki belge R'ye aktarılmamışsa boş kalır
// ------------------------------------------------------------------------------------------------------------------------------
export const dekontIsleyici = isleyici({
    tur: TUR_DEKONT,
    ad: "Emanet / virman dekontu",
    tablo: "TODVZ_CARI_DEKONT",
    idKolon: "CARI_DEKONT_ID",
    noKolon: "ACIKLAMA",
    tablolar: ["TODVZ_CARI_DEKONT", "TODVZ_CARI_DEKONT_SATIRI"],
    imza: {
        from: `dbo.TODVZ_CARI_DEKONT B LEFT JOIN dbo.TODVZ_CARI_KART CB ON CB.CARI_KART_ID=B.BORCLU_ID LEFT JOIN dbo.TODVZ_CARI_KART CA ON CA.CARI_KART_ID=B.ALACAKLI_ID
      LEFT JOIN dbo.TODVZ_VEZNE V ON V.VEZNE_ID=B.VEZNE_ID`,
        ifade: P.birlestir([P.tarih("B.TARIH"), P.kod("ISNULL(B.TIP,0)"), P.kod("CB.KOD"), P.kod("CA.KOD"), P.kod("V.KOD"), P.metin("B.ACIKLAMA"), P.satirlar("TODVZ_CARI_DEKONT_SATIRI", "CARI_DEKONT_ID", `${P.kod("ISNULL(S.TIP,0)")} + N':' + ${P.kod("PS.KOD")} + N':' + ${P.sayi("S.MEBLAG")}`, "LEFT JOIN dbo.TODVZ_PARA PS ON PS.PARA_ID=S.PARA_ID")]),
        hedefKosul: "B.IPTAL_TARIHI IS NULL",
    },
    kosul: async (c) => [
        "B.IPTAL_TARIHI IS NULL",
        "EXISTS (SELECT 1 FROM dbo.TODVZ_CARI_DEKONT_SATIRI S WHERE S.CARI_DEKONT_ID=B.CARI_DEKONT_ID AND S.PARA_ID>0 AND S.MEBLAG>0)",
        await acilisDegil(c, "TODVZ_CARI_DEKONT", "B.CARI_DEKONT_ID"),
    ].join(" AND "),
    async aktar(c, aday) {
        const { kaynakPool: A, hedefPool: R, esleme } = c;
        const d = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_CARI_DEKONT WHERE CARI_DEKONT_ID=@I`)).recordset?.[0];
        if (!d)
            return { neden: "Dekont kaynak alanda bulunamadı (silinmiş olabilir)." };
        if (d.IPTAL_TARIHI)
            return { neden: "Dekont iptal edilmiş; aktarılmaz." };
        const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_CARI_DEKONT_SATIRI WHERE CARI_DEKONT_ID=@I ORDER BY SATIR_NO`)).recordset || [];
        const tarih = d.TARIH ?? null;
        const karar = kilitKarari(c, { tarih, numarasiz: true });
        if ("sonuc" in karar)
            return karar.sonuc;
        const borcluId = await esleme.cari(d.BORCLU_ID);
        const alacakliId = await esleme.cari(d.ALACAKLI_ID);
        if (!borcluId || !alacakliId)
            return { neden: "Dekontun carisi kaynak alanda bulunamadı." };
        const vezneId = await esleme.vezne(d.VEZNE_ID);
        if (vezneId == null || vezneId === 0)
            return { neden: vezneNedeni(vezneId, "Dekontun") };
        const oncekiId = d.ONCEKI_ID ? await gelenBul(R, c.kaynak.dbName, TUR_DEKONT, Number(d.ONCEKI_ID)) : null;
        const dtoSatirlar = [];
        for (const s of satirlar) {
            const paraId = await esleme.para(s.PARA_ID);
            if (!paraId)
                return { neden: `Satır ${s.SATIR_NO}: para birimi kaynak alanda bulunamadı.` };
            dtoSatirlar.push({
                satirNo: Number(s.SATIR_NO),
                tip: Number(s.TIP) || 0,
                paraId,
                meblag: Number(s.MEBLAG) || 0,
                hasOrani: s.HAS_ORANI ?? undefined,
                kur: s.KUR ?? undefined,
                giseKuru: s.GISE_KURU ?? undefined,
                aciklama: s.ACIKLAMA ?? undefined,
            });
        }
        const kullaniciId = (await esleme.kullanici(d.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? 1;
        const k = await CariDekontSqlRepository.saveViaProcedure({
            tip: Number(d.TIP) || 0,
            tarih: an(kayitTarihi(c, tarih, karar.donemKilitli)),
            aciklama: d.ACIKLAMA ?? null,
            kurCinsi: Number(d.KUR_CINSI) || 0,
            borcluId,
            alacakliId,
            kullaniciId,
            vezneId,
            satirDurumu: Number(d.SATIR_DURUMU) || 0,
            evrakTuru: Number(d.EVRAK_TURU) || 0,
            vade: d.VADE ?? null,
            oncekiId,
            satirlar: dtoSatirlar,
        }, ctxR(c));
        const id = Number(k?.cariDekontId) || 0;
        if (!id)
            throw new Error("Dekont hedef alana kaydedildi ama kimliği okunamadı.");
        if (karar.donemKilitli && c.zorla)
            await tarihiGeriYaz(c, "TODVZ_CARI_DEKONT", "CARI_DEKONT_ID", id, tarih);
        return { hedefId: id };
    },
});
// ------------------------------------------------------------------------------------------------------------------------------
// Banka hareketi (iptaller ve e-Banka'dan gelenler hariç); vezne bakiyesine kayıt işlevi dokunmaz
// ------------------------------------------------------------------------------------------------------------------------------
const EBANKA_BAGLARI = [
    ["TODVZ_EBANKA_HAREKET", "BANKA_HAREKET_ID"],
    ["TODVZ_EBANKA_POS_HAREKET", "BANKA_HAREKET_ID"],
    ["TODVZ_EBANKA_VPOS_LINK", "BANKA_HAREKET_ID"],
    ["TODVZ_EBANKA_VPOS_ISLEM", "BANKA_HAREKET_ID"],
    ["TODVZ_EBANKA_VPOS_ISLEM", "IADE_BANKA_HAREKET_ID"],
];
export const bankaIsleyici = isleyici({
    tur: TUR_BANKA,
    ad: "Banka hareketi",
    tablo: "TODVZ_BANKA_HAREKET",
    idKolon: "BANKA_HAREKET_ID",
    noKolon: "BELGE_NO",
    tablolar: ["TODVZ_BANKA_HAREKET", "TODVZ_BANKA_HAREKET_SATIRI", "TODVZ_BANKA"],
    imza: {
        from: "dbo.TODVZ_BANKA_HAREKET B LEFT JOIN dbo.TODVZ_BANKA K ON K.BANKA_ID=B.BANKA_ID LEFT JOIN dbo.TODVZ_CARI_KART C ON C.CARI_KART_ID=B.CARI_KART_ID",
        ifade: P.birlestir([P.tarih("B.TARIH"), P.kod("ISNULL(B.ISLEM_TIPI,0)"), P.kod("ISNULL(NULLIF(RTRIM(K.IBAN),''), K.HESAP_NO)"), P.kod("C.KOD"), P.metin("B.BELGE_NO"), P.metin("B.ACIKLAMA"), P.satirlar("TODVZ_BANKA_HAREKET_SATIRI", "BANKA_HAREKET_ID", `${P.kod("PS.KOD")} + N':' + ${P.sayi("S.MEBLAG")}`, "LEFT JOIN dbo.TODVZ_PARA PS ON PS.PARA_ID=S.PARA_ID")]),
        hedefKosul: "ISNULL(B.IPTAL,0)=0",
    },
    kosul: async (c) => {
        const k = ["ISNULL(B.IPTAL,0)=0", "EXISTS (SELECT 1 FROM dbo.TODVZ_BANKA_HAREKET_SATIRI S WHERE S.BANKA_HAREKET_ID=B.BANKA_HAREKET_ID AND S.PARA_ID>0 AND S.MEBLAG>0)"];
        for (const [tablo, kolon] of EBANKA_BAGLARI) {
            if (await kolonVar(c.kaynakPool, tablo, kolon))
                k.push(`NOT EXISTS (SELECT 1 FROM dbo.${tablo} EB WHERE EB.${kolon}=B.BANKA_HAREKET_ID)`);
        }
        return k.join(" AND ");
    },
    async aktar(c, aday) {
        const { kaynakPool: A, esleme } = c;
        const h = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_BANKA_HAREKET WHERE BANKA_HAREKET_ID=@I`)).recordset?.[0];
        if (!h)
            return { neden: "Hareket kaynak alanda bulunamadı (silinmiş olabilir)." };
        if (h.IPTAL)
            return { neden: "Hareket iptal edilmiş; aktarılmaz." };
        const satirlar = (await A.request().input("I", sql.Int, aday.id).query(`SELECT * FROM dbo.TODVZ_BANKA_HAREKET_SATIRI WHERE BANKA_HAREKET_ID=@I ORDER BY SATIR_NO`)).recordset || [];
        const tarih = h.TARIH ?? null;
        const karar = kilitKarari(c, { tarih, numarasiz: true });
        if ("sonuc" in karar)
            return karar.sonuc;
        const bankaId = await esleme.banka(h.BANKA_ID);
        if (!bankaId)
            return { neden: "Hareketin banka hesabı kaynak alanda bulunamadı." };
        const islemTipi = Number(h.ISLEM_TIPI) || 0;
        const hedefBankaId = islemTipi === 4 && h.HEDEF_BANKA_ID ? await esleme.banka(h.HEDEF_BANKA_ID) : null;
        if (islemTipi === 4 && h.HEDEF_BANKA_ID && !hedefBankaId)
            return { neden: "Virmanın hedef banka hesabı kaynak alanda bulunamadı." };
        const cariKartId = h.CARI_KART_ID ? await esleme.cari(h.CARI_KART_ID) : null;
        if (h.CARI_KART_ID && !cariKartId)
            return { neden: "Hareketin carisi kaynak alanda bulunamadı." };
        // Vezne isteğe bağlı (bakiyeye dokunmaz). 0 kimlikli vezne de eşlenir; kayıt işlevi hedefteki 0'ı boş yazar (öncekiyle aynı)
        const vezneId = h.VEZNE_ID != null ? await esleme.vezne(h.VEZNE_ID) : null;
        if (Number(h.VEZNE_ID) > 0 && vezneId == null)
            return { neden: vezneNedeni(null, "Hareketin") };
        const dtoSatirlar = [];
        for (const s of satirlar) {
            const paraId = await esleme.para(s.PARA_ID);
            if (!paraId)
                return { neden: `Satır ${s.SATIR_NO}: para birimi kaynak alanda bulunamadı.` };
            dtoSatirlar.push({ paraId, meblag: Number(s.MEBLAG) || 0, kur: Number(s.KUR) || 1, giseKuru: Number(s.GISE_KURU) || Number(s.KUR) || 1, tutarTl: Number(s.TUTAR_TL) || 0, aciklama: s.ACIKLAMA ?? null });
        }
        const kullaniciId = (await esleme.kullanici(h.EKLEYEN_ID)) ?? c.hedefKullaniciId ?? 1;
        const k = await BankaSqlRepository.saveHareket({ islemTipi, bankaId, hedefBankaId, cariKartId, vezneId, tarih: duvar(tarih ?? new Date()), belgeNo: metin(h.BELGE_NO) || null, aciklama: h.ACIKLAMA ?? null, satirlar: dtoSatirlar }, kullaniciId, ctxR(c));
        const id = Number(k?.bankaHareketId) || 0;
        if (!id)
            throw new Error("Banka hareketi hedef alana kaydedildi ama kimliği okunamadı.");
        return { hedefId: id };
    },
});
