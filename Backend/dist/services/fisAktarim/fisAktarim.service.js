import sql from "mssql";
import { getDbPool } from "../../config/mssql.config.js";
import { logger } from "../../utils/logger.js";
import { dovizIsleyici } from "./dovizAktar.js";
import { faturaIsleyici } from "./faturaAktar.js";
import { sarrafIsleyici } from "./sarrafAktar.js";
import { ticariIsleyici } from "./ticariAktar.js";
import { fireIsleyici, parcalamaIsleyici, sayimIsleyici, stokGirisIsleyici, tedarikciIadeIsleyici } from "./stokBelgeAktar.js";
import { bankaIsleyici, cariHareketIsleyici, dekontIsleyici, kasaIsleyici, vezneTransferIsleyici } from "./finansAktar.js";
import { DURUM, TanimEsleme, XML_IDLER, donemOnayTarihi, durumYaz, gelenYaz, idXml, kilitAl, kisalt, tablolarVarMi, tarihMetni, topluBagla } from "./fisAktarimOrtak.js";
import { numaratorIleriAl } from "./numaratorEsitle.js";
import { aktarimYonu, tersYon } from "./fisAktarimYon.js";
/**
 * Alan geçişinde fiş aktarımı (docs/ALAN_FIS_AKTARIM.md): işaretli alandan (A) Fiş Aktarma Alanı'na (R) aktarılmamış belgeler.
 * Bir çağrı en çok `sureMs` çalışır; istemci (Ctrl+Alt+Z bekleme ekranı) `bitti` olana kadar yeniden çağırır. Vezne › Fiş Aktarma ekranı
 * kendi aktarımıyla çalışır (dovizFisSql calistirAktarma; 18.12 kararı); onun kopyaları KAYNAK_FIS_ID ile tanınır (dovizAktar).
 * Uyarı alan belge bu çalışmada yeniden denenmez (FA4: uyarıp geç), sonraki geçişte yeniden denenir.
 */
/** Sıra: döviz → sarraf → perakende / ticari → kasa, vezne, cari, banka (sonraki fazlar burada eklenir) */
/**
 * Sıra: stok belgelerinde ortalama maliyet ve sayımın sistem miktarı tarih sırasındaki hareketlerden hesaplanır — girişler (ve
 * tedarikçi iadesi, girişe bağlı) önce, parçalama, satış / iade, fire, sayım en son. Finans belgeleri birbirinden bağımsız.
 */
const ISLEYICILER = [
    dovizIsleyici,
    sarrafIsleyici,
    faturaIsleyici,
    stokGirisIsleyici,
    tedarikciIadeIsleyici,
    parcalamaIsleyici,
    ticariIsleyici,
    fireIsleyici,
    sayimIsleyici,
    kasaIsleyici,
    vezneTransferIsleyici,
    cariHareketIsleyici,
    dekontIsleyici,
    bankaIsleyici,
];
const VARSAYILAN_SURE_MS = 8000;
const PARCA = 500;
const bos = (baslangic) => ({
    baslangic: baslangic.toISOString(),
    aktarilan: 0,
    baglanan: 0,
    kalan: 0,
    onayBekleyen: 0,
    bitti: true,
    uyarilar: [],
    kopyalananTanimlar: [],
});
const sunucuSaati = async (pool) => {
    const r = await pool.request().query(`SELECT GETDATE() AS T`);
    return new Date(r.recordset?.[0]?.T ?? Date.now());
};
/** Kaynakta durumu işleniyor (0) ya da uyarı (2) olanlar: kendi aktarımımız kayıttan sonra yarıda kalmış olabilir */
const yarimKalanlar = async (A, tur, hedefDb, idler) => {
    if (!idler.length)
        return [];
    const r = await A.request().input("T", sql.VarChar(20), tur).input("H", sql.NVarChar(128), hedefDb).input("X", sql.NVarChar(sql.MAX), idXml(idler)).query(`
    DECLARE @xd XML = CAST(@X AS XML);
    SELECT KAYNAK_ID FROM dbo.LKY_FIS_AKTARIM WHERE TUR=@T AND HEDEF_DB=@H AND DURUM IN (${DURUM.ISLENIYOR}, ${DURUM.UYARI})
      AND KAYNAK_ID IN ${XML_IDLER("@xd")}`);
    return (r.recordset || []).map((x) => Number(x.KAYNAK_ID));
};
const hataMetni = (err) => kisalt(err?.message || err?.originalError?.message || String(err), 380);
export class FisAktarimService {
    /** Yalnız yön: bu alandan aktarım var mı, hedefi ne (Ctrl+Alt+Z bekleme ekranını açmadan önce) */
    static async yon(kaynak) {
        const y = await aktarimYonu(kaynak);
        return {
            yon: !!y.yon,
            hedefDb: y.yon?.hedef.dbName,
            hedefFirmaId: y.yon?.hedef.firmaId,
            hedefAd: y.yon?.hedef.unvan,
            uyari: y.uyari,
        };
    }
    /**
     * R → A geçişinde numaratör eşitleme (FA14): A'nın Fiş Aktarma Alanı bu alansa (R) iki alanın ortak serilerinde geride kalan sayaç
     * ileri alınır; fiş aktarılmaz. Geçişi hiçbir durumda durdurmaz; yalnız eşitleme yapılamadıysa uyarı döner.
     */
    static async tersNumaratorEsitle(bu, secilenFirmaId) {
        try {
            const ty = await tersYon(bu, secilenFirmaId);
            if (!ty)
                return undefined;
            const kaynakPool = await getDbPool(ty.kaynak.dbServer, ty.kaynak.dbName);
            const hedefPool = await getDbPool(ty.hedef.dbServer, ty.hedef.dbName);
            const r = await numaratorIleriAl({ kaynakPool, hedefPool, kaynak: ty.kaynak, hedef: ty.hedef });
            return r.uyari;
        }
        catch (err) {
            logger.warn(`[Fiş aktarımı] ${bu.dbName} → seçilen alan (${secilenFirmaId}) geçişinde numaratör eşitlenemedi: ${hataMetni(err)}`);
            return undefined;
        }
    }
    /**
     * Çalışma bağlamı: yön, hedef, göç, kilit, tanım eşleme. Aktarım yapılamıyorsa `sonuc` (yön yok / uyarı / meşgul) döner;
     * yapılabiliyorsa bağlam ve kilidi bırakma işlevi (çağıran finally'de bırakır).
     */
    static async hazirla(kaynak, s) {
        const kaynakPool = await getDbPool(kaynak.dbServer, kaynak.dbName);
        const baslangicIlk = s.baslangic && !isNaN(new Date(s.baslangic).getTime()) ? new Date(s.baslangic) : await sunucuSaati(kaynakPool);
        const y = await aktarimYonu(kaynak, kaynakPool);
        if (!y.yon) {
            // R → A geçişi: fiş aktarılmaz; seçilen alan bu alana aktarıyorsa yalnız numaratörler eşitlenir (FA14)
            const tersUyari = s.hedefFirmaId ? await FisAktarimService.tersNumaratorEsitle(kaynak, s.hedefFirmaId) : undefined;
            return { sonuc: { yon: false, ...bos(baslangicIlk), uyari: y.uyari ?? tersUyari } };
        }
        const hedef = y.yon.hedef;
        // Ctrl+Alt+Z başka bir alana geçiyorsa aktarım yapılmaz (yalnız Fiş Aktarma Alanı'na geçişte)
        if ((s.hedefFirmaId && hedef.firmaId && s.hedefFirmaId !== hedef.firmaId) || (s.hedefDb && s.hedefDb.toLowerCase() !== hedef.dbName.toLowerCase())) {
            return { sonuc: { yon: false, ...bos(baslangicIlk) } };
        }
        const ortak = { yon: true, hedefDb: hedef.dbName, hedefFirmaId: hedef.firmaId, hedefAd: hedef.unvan };
        const hedefPool = await getDbPool(hedef.dbServer, hedef.dbName);
        if (!(await tablolarVarMi(kaynakPool)) || !(await tablolarVarMi(hedefPool, true))) {
            return {
                sonuc: {
                    ...ortak,
                    ...bos(baslangicIlk),
                    uyari: "Fiş aktarımı için veritabanı güncellemesi (göç 063) iki alanda da uygulanmamış; fişler aktarılmadı.",
                },
            };
        }
        const birak = await kilitAl(kaynakPool, hedef.dbName);
        if (!birak)
            return { sonuc: { ...ortak, ...bos(baslangicIlk), bitti: false, mesgul: true } };
        try {
            const esleme = new TanimEsleme(kaynakPool, hedefPool, kaynak.dbName);
            const hedefKullaniciId = s.kullaniciAdi
                ? (await hedefPool
                    .request()
                    .input("A", sql.NVarChar(100), s.kullaniciAdi)
                    .query(`SELECT TOP 1 KULLANICI_ID FROM dbo.TODVZ_KULLANICI WHERE LTRIM(RTRIM(AD))=@A`)).recordset?.[0]?.KULLANICI_ID ?? null
                : null;
            const c = {
                kaynakPool,
                hedefPool,
                kaynak,
                hedef,
                esleme,
                zorla: !!s.zorla,
                baslangic: baslangicIlk,
                donemOnay: await donemOnayTarihi(hedefPool),
                hedefKullaniciId,
                idler: s.idler?.length ? s.idler : undefined,
                elle: !!s.elle,
            };
            return { c, birak, ortak };
        }
        catch (err) {
            await birak();
            throw err;
        }
    }
    /**
     * Elle aktarmada "Güncellenecek" (docs/ALAN_FIS_AKTARIM.md FA6, §4.8; 18.12'den beri Fiş Aktarma ekranına bağlı değil): fişin hedef alandaki KENDİ kopyası (aynı GUID /
     * eşleme) kaynaktaki son haliyle yeniden kaydedilir; R'nin kendi fişine dokunulmaz. Kopyanın e-Belgesi hedefte gönderilmişse ya da
     * kopya hedefin onaylanmış dönemindeyse güncellenmez (uyarı). Otomatik aktarım (Ctrl+Alt+Z) kopya güncellemez (FA1).
     */
    static async guncelle(kaynak, s) {
        const h = await this.hazirla(kaynak, { kullaniciAdi: s.kullaniciAdi, elle: true });
        if ("sonuc" in h)
            return { ...h.sonuc, guncellenen: 0 };
        const { c, birak, ortak } = h;
        const sonuc = { ...ortak, ...bos(c.baslangic), guncellenen: 0 };
        try {
            const is = ISLEYICILER.find((i) => i.tur === s.tur);
            if (!is?.guncelle || !(await is.hazirMi(c)))
                throw new Error("Bu belge türünün kopyası güncellenemiyor.");
            for (const cift of s.ciftler) {
                let neden = null;
                try {
                    const r = await is.guncelle(c, { id: cift.kaynakId, belge: cift.belge, tarih: cift.tarih }, cift.hedefId);
                    if ("hedefId" in r) {
                        await gelenYaz(c.hedefPool, { kaynakDb: kaynak.dbName, tur: is.tur, kaynakId: cift.kaynakId, hedefId: r.hedefId });
                        await durumYaz(c.kaynakPool, { tur: is.tur, kaynakId: cift.kaynakId, hedefDb: c.hedef.dbName, durum: DURUM.AKTARILDI, hedefId: r.hedefId, elle: true });
                        sonuc.guncellenen++;
                        continue;
                    }
                    neden = r.neden;
                }
                catch (err) {
                    neden = hataMetni(err);
                    logger.warn(`[Fiş aktarımı] ${is.ad} ${cift.belge} (${cift.kaynakId}) kopyası güncellenemedi: ${neden}`);
                }
                sonuc.uyarilar.push({ tur: is.tur, turAd: is.ad, kaynakId: cift.kaynakId, belge: cift.belge, tarih: tarihMetni(cift.tarih), neden: neden || "", onayGerekir: false });
            }
            sonuc.kopyalananTanimlar = c.esleme.kopyalanan;
            if (sonuc.guncellenen || sonuc.uyarilar.length) {
                logger.info(`[Fiş aktarımı] ${kaynak.dbName} → ${c.hedef.dbName}: ${sonuc.guncellenen} kopya güncellendi, ${sonuc.uyarilar.length} uyarı (elle).`);
            }
            return sonuc;
        }
        finally {
            await birak();
        }
    }
    static async calistir(kaynak, s = {}) {
        const h = await this.hazirla(kaynak, s);
        if ("sonuc" in h)
            return h.sonuc;
        const { c, birak, ortak } = h;
        const { kaynakPool, hedefPool, hedef, esleme } = c;
        const baslangicIlk = c.baslangic;
        const sonuc = { ...ortak, ...bos(baslangicIlk), bitti: false };
        // Hedefin numaratörü kaynağınkine (yalnız ileri, yalnız aktarılan seriler): kopyalar kaynağın numarasını taşır, hedefte sonra
        // kesilen belge kaldığı yerden sürer (FA14). Önce: kopyaların kayıt işlevi sayacı geri çekmez; sonra: çalışma sırasında kesilenler.
        const numaratorUyarisi = new Set();
        const numaratorEsitle = async () => {
            try {
                const n = await numaratorIleriAl(c);
                if (n.uyari)
                    numaratorUyarisi.add(n.uyari);
            }
            catch (err) {
                logger.warn(`[Fiş aktarımı] ${kaynak.dbName} → ${hedef.dbName}: numaratör ileri alınamadı: ${hataMetni(err)}`);
            }
        };
        try {
            await numaratorEsitle();
            const bitis = Date.now() + Math.max(1000, Math.min(s.sureMs ?? VARSAYILAN_SURE_MS, 60000));
            const isleyiciler = s.tur ? ISLEYICILER.filter((i) => i.tur === s.tur) : ISLEYICILER;
            let sureDoldu = false;
            // Hazır türler ve bu çağrıda adayı tükenen türler (son parti eksik doldu): bunlar için yeniden tarama / sayım yapılmaz
            const hazir = new Set();
            const tukendi = new Set();
            const tamamlanamayan = new Set();
            for (const is of isleyiciler) {
                if (sureDoldu)
                    break;
                if (!(await is.hazirMi(c)))
                    continue;
                hazir.add(is.tur);
                for (;;) {
                    if (Date.now() >= bitis) {
                        sureDoldu = true;
                        break;
                    }
                    const adaylar = await is.adaylar(c, PARCA);
                    if (!adaylar.length) {
                        tukendi.add(is.tur);
                        break;
                    }
                    // Hedefte kopyası olanlar kaydedilmeden bağlanır (eski programın aktardıkları, yarıda kalmış çalışma)
                    const bagli = await is.bagla(c, adaylar);
                    // Yarıda kalmış kendi aktarımımız (kaynakta işleniyor / uyarı): kayıttan sonraki adımlar tamamlanır, tamamlanamazsa bağlanmaz
                    if (bagli.size && is.tamamla) {
                        const yarim = await yarimKalanlar(kaynakPool, is.tur, hedef.dbName, [...bagli.keys()]);
                        for (const kaynakId of yarim) {
                            const aday = adaylar.find((a) => a.id === kaynakId);
                            try {
                                await is.tamamla(c, aday, bagli.get(kaynakId));
                            }
                            catch (err) {
                                const neden = `Hedefteki kopyanın aktarımı tamamlanamadı: ${hataMetni(err)}`;
                                logger.warn(`[Fiş aktarımı] ${is.ad} ${aday.belge} (${kaynakId}) ${kaynak.dbName} → ${hedef.dbName}: ${neden}`);
                                bagli.delete(kaynakId);
                                tamamlanamayan.add(`${is.tur}:${kaynakId}`);
                                await durumYaz(kaynakPool, { tur: is.tur, kaynakId, hedefDb: hedef.dbName, durum: DURUM.UYARI, neden });
                                sonuc.uyarilar.push({ tur: is.tur, turAd: is.ad, kaynakId, belge: aday.belge, tarih: tarihMetni(aday.tarih), neden, onayGerekir: false });
                            }
                        }
                    }
                    if (bagli.size) {
                        await topluBagla(kaynakPool, hedefPool, {
                            tur: is.tur,
                            kaynakDb: kaynak.dbName,
                            hedefDb: hedef.dbName,
                            ciftler: [...bagli].map(([kaynakId, hedefId]) => ({ kaynakId, hedefId })),
                        });
                        sonuc.baglanan += bagli.size;
                    }
                    for (const aday of adaylar) {
                        // Tamamlanamayan belgenin kopyası hedefte var: yeniden kaydedilmez
                        if (bagli.has(aday.id) || tamamlanamayan.has(`${is.tur}:${aday.id}`))
                            continue;
                        if (Date.now() >= bitis) {
                            sureDoldu = true;
                            break;
                        }
                        await durumYaz(kaynakPool, { tur: is.tur, kaynakId: aday.id, hedefDb: hedef.dbName, durum: DURUM.ISLENIYOR, elle: c.elle });
                        let neden = null;
                        let onay = false;
                        try {
                            const r = await is.aktar(c, aday);
                            if ("hedefId" in r) {
                                await gelenYaz(hedefPool, { kaynakDb: kaynak.dbName, tur: is.tur, kaynakId: aday.id, hedefId: r.hedefId });
                                await durumYaz(kaynakPool, { tur: is.tur, kaynakId: aday.id, hedefDb: hedef.dbName, durum: DURUM.AKTARILDI, hedefId: r.hedefId });
                                sonuc.aktarilan++;
                                continue;
                            }
                            neden = r.neden;
                            onay = !!r.onayGerekir;
                        }
                        catch (err) {
                            neden = hataMetni(err);
                            logger.warn(`[Fiş aktarımı] ${is.ad} ${aday.belge} (${aday.id}) ${kaynak.dbName} → ${hedef.dbName} aktarılamadı: ${neden}`);
                        }
                        await durumYaz(kaynakPool, {
                            tur: is.tur,
                            kaynakId: aday.id,
                            hedefDb: hedef.dbName,
                            durum: onay ? DURUM.ONAY_BEKLIYOR : DURUM.UYARI,
                            neden,
                        });
                        sonuc.uyarilar.push({ tur: is.tur, turAd: is.ad, kaynakId: aday.id, belge: aday.belge, tarih: tarihMetni(aday.tarih), neden: neden || "", onayGerekir: onay });
                    }
                    if (sureDoldu)
                        break;
                    if (adaylar.length < PARCA) {
                        tukendi.add(is.tur);
                        break;
                    }
                }
            }
            // Kalan: normal çalışmada bekleyenler (zorlada da: onaylananlar bittikten sonra kalan yoktur)
            const normal = { ...c, zorla: false };
            for (const is of isleyiciler) {
                if (!hazir.has(is.tur) && !(sureDoldu && (await is.hazirMi(normal))))
                    continue;
                if (!c.zorla && tukendi.has(is.tur))
                    continue;
                sonuc.kalan += await is.kalan(normal);
            }
            const ob = await kaynakPool
                .request()
                .input("H", sql.NVarChar(128), hedef.dbName)
                .input("BAS", sql.DateTime, baslangicIlk)
                .query(`SELECT COUNT(*) AS N FROM dbo.LKY_FIS_AKTARIM WHERE HEDEF_DB=@H AND DURUM=3 AND TARIH>=@BAS`);
            sonuc.onayBekleyen = Number(ob.recordset?.[0]?.N) || 0;
            if (c.zorla) {
                const zorlaKalan = await Promise.all(isleyiciler.map(async (is) => (tukendi.has(is.tur) || !(hazir.has(is.tur) || (sureDoldu && (await is.hazirMi(c)))) ? 0 : is.kalan(c))));
                sonuc.bitti = !sureDoldu && zorlaKalan.every((n) => n === 0) && sonuc.kalan === 0;
            }
            else {
                sonuc.bitti = !sureDoldu && sonuc.kalan === 0;
            }
            sonuc.kopyalananTanimlar = esleme.kopyalanan;
            if (sonuc.aktarilan)
                await numaratorEsitle();
            // Uyarı listesine (genel uyarı istemcide aktarımı durdurur; bu uyarı aktarımı durdurmaz)
            for (const neden of numaratorUyarisi) {
                sonuc.uyarilar.push({ tur: "NUMARATOR", turAd: "Numaratör", kaynakId: 0, belge: "—", tarih: null, neden, onayGerekir: false });
            }
            if (sonuc.aktarilan || sonuc.baglanan || sonuc.uyarilar.length) {
                logger.info(`[Fiş aktarımı] ${kaynak.dbName} → ${hedef.dbName}: ${sonuc.aktarilan} aktarıldı, ${sonuc.baglanan} bağlandı, ${sonuc.uyarilar.length} uyarı, ${sonuc.kalan} kaldı${c.zorla ? " (yine de aktar)" : ""}${c.elle ? " (elle)" : ""}.`);
            }
            return sonuc;
        }
        finally {
            await birak();
        }
    }
}
