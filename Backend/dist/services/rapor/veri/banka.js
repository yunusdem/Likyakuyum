import sql from "mssql";
import { ApiError } from "../../../utils/ApiError.js";
import { tarihTr, sinirla, aralikOzeti, idFiltre, adetOzeti, ek, ozetEk, TL_PARA_SQL, } from "../raporOrtak.js";
import { iptalsizVe, kuyumIptalKolonlari } from "../../../utils/kuyumIptal.js";
const prm = (p, ad) => ek(p, ad) || String(p[ad] ?? "").trim();
const onay = (p, ad) => ["1", "true", "evet"].includes(prm(p, ad).toLowerCase());
export const BANKA_SORGULARI = {
    /**
     * BNKEKS1 — Banka Hesap Ekstresi:
     *  - Banka açılış devri (TODVZ_BANKA.DEVIR, TL)
     *  - TODVZ_BANKA_HAREKET + TODVZ_BANKA_HAREKET_SATIRI (IPTAL = 0; 0/2 giriş, 1/3 çıkış, 4 virman: gönderenden çıkış + alana giriş)
     *  - Sarraf fişi Hesap (banka) ödeme satırları (ODEME_ARACI_TURU = 3, IPTAL = 0)
     *  - Perakende / Ticari fiş Hesap (banka) ödeme satırları (ODEME_ARACI_TURU = 3, IPTAL = 0)
     */
    async BNKEKS1(pool, p, t) {
        if (!p.baslangic || !p.bitis)
            throw ApiError.badRequest("Tarih aralığı zorunludur.");
        const islemYonu = prm(p, "islemYonu") || "hepsi";
        const devirGizle = onay(p, "devirGizle");
        const yapi = (await pool.request().query(`
      SELECT
        CASE WHEN OBJECT_ID('dbo.TODVZ_BANKA', 'U') IS NOT NULL THEN 1 ELSE 0 END AS banka,
        CASE WHEN OBJECT_ID('dbo.TODVZ_BANKA_HAREKET', 'U') IS NOT NULL AND OBJECT_ID('dbo.TODVZ_BANKA_HAREKET_SATIRI', 'U') IS NOT NULL THEN 1 ELSE 0 END AS hareket,
        CASE WHEN COL_LENGTH('dbo.TODVZ_BANKA_HAREKET', 'HEDEF_BANKA_ID') IS NOT NULL THEN 1 ELSE 0 END AS hedefBanka,
        CASE WHEN OBJECT_ID('dbo.TODVZ_SARRAF_FISI', 'U') IS NOT NULL AND OBJECT_ID('dbo.TODVZ_ODEME_SATIRI', 'U') IS NOT NULL
          AND COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'CARI_KART_ID') IS NOT NULL THEN 1 ELSE 0 END AS sarraf,
        CASE WHEN OBJECT_ID('dbo.TODVZ_FATURA', 'U') IS NOT NULL AND OBJECT_ID('dbo.TODVZ_FATURA_ODEME', 'U') IS NOT NULL
          AND COL_LENGTH('dbo.TODVZ_FATURA_ODEME', 'ODEME_ARACI_TURU') IS NOT NULL THEN 1 ELSE 0 END AS fatura;
    `)).recordset[0] || {};
        if (!yapi.banka) {
            return sinirla([], t, aralikOzeti(p), "Banka hesap tablosu bulunamadı.");
        }
        const iptalKolonu = await kuyumIptalKolonlari(pool);
        const req = pool.request().input("bas", sql.Date, p.baslangic).input("bit", sql.Date, p.bitis);
        const bankaFiltre = idFiltre(req, p.bankaIdler, "B.BANKA_ID", "bnk");
        const paraFiltre = idFiltre(req, p.paraIdler, "M.paraId", "pr");
        const parcalar = [];
        // 1. TODVZ_BANKA_HAREKET (Gönderen / ana banka bacağı)
        if (yapi.hareket) {
            parcalar.push(`
        SELECT
          H.BANKA_ID AS bankaId,
          S.PARA_ID AS paraId,
          H.TARIH AS tarih,
          H.EKLEME_ZAMANI AS eklemeZamani,
          CONVERT(varchar(5), CASE WHEN CAST(H.TARIH AS time) = '00:00' THEN CAST(H.EKLEME_ZAMANI AS time) ELSE CAST(H.TARIH AS time) END, 108) AS saat,
          COALESCE(NULLIF(RTRIM(H.BELGE_NO), ''), 'BH-' + CAST(H.BANKA_HAREKET_ID AS varchar(20))) AS belgeNo,
          CASE H.ISLEM_TIPI
            WHEN 0 THEN 'Havale / EFT Alma'
            WHEN 1 THEN 'Havale / EFT Gönderme'
            WHEN 2 THEN 'Kasadan Bankaya Nakit'
            WHEN 3 THEN 'Bankadan Kasaya Nakit'
            WHEN 4 THEN 'Virman (Çıkış)'
            ELSE 'Banka Hareketi'
          END AS islemTuru,
          CASE
            WHEN H.ISLEM_TIPI = 4 THEN ${yapi.hedefBanka ? "COALESCE(RTRIM(B2.HESAP_ADI), '')" : "''"}
            ELSE COALESCE(RTRIM(C.AD), '')
          END AS cariAd,
          RTRIM(ISNULL(H.ACIKLAMA, '')) AS aciklama,
          CASE WHEN H.ISLEM_TIPI IN (0, 2) THEN ISNULL(S.MEBLAG, 0) ELSE 0 END AS giris,
          CASE WHEN H.ISLEM_TIPI IN (1, 3, 4) THEN ISNULL(S.MEBLAG, 0) ELSE 0 END AS cikis,
          H.BANKA_HAREKET_ID AS siraId
        FROM dbo.TODVZ_BANKA_HAREKET H WITH (NOLOCK)
        JOIN dbo.TODVZ_BANKA_HAREKET_SATIRI S WITH (NOLOCK) ON S.BANKA_HAREKET_ID = H.BANKA_HAREKET_ID
        LEFT JOIN dbo.TODVZ_CARI_KART C WITH (NOLOCK) ON C.CARI_KART_ID = H.CARI_KART_ID
        ${yapi.hedefBanka ? "LEFT JOIN dbo.TODVZ_BANKA B2 WITH (NOLOCK) ON B2.BANKA_ID = H.HEDEF_BANKA_ID" : ""}
        WHERE ISNULL(H.IPTAL, 0) = 0
      `);
            // 2. Virman hedef (alan) banka bacağı -> Giriş
            if (yapi.hedefBanka) {
                parcalar.push(`
          SELECT
            H.HEDEF_BANKA_ID AS bankaId,
            S.PARA_ID AS paraId,
            H.TARIH AS tarih,
            H.EKLEME_ZAMANI AS eklemeZamani,
            CONVERT(varchar(5), CASE WHEN CAST(H.TARIH AS time) = '00:00' THEN CAST(H.EKLEME_ZAMANI AS time) ELSE CAST(H.TARIH AS time) END, 108) AS saat,
            COALESCE(NULLIF(RTRIM(H.BELGE_NO), ''), 'BH-' + CAST(H.BANKA_HAREKET_ID AS varchar(20))) AS belgeNo,
            'Virman (Giriş)' AS islemTuru,
            COALESCE(RTRIM(B1.HESAP_ADI), '') AS cariAd,
            RTRIM(ISNULL(H.ACIKLAMA, '')) AS aciklama,
            ISNULL(S.MEBLAG, 0) AS giris,
            0 AS cikis,
            H.BANKA_HAREKET_ID AS siraId
          FROM dbo.TODVZ_BANKA_HAREKET H WITH (NOLOCK)
          JOIN dbo.TODVZ_BANKA_HAREKET_SATIRI S WITH (NOLOCK) ON S.BANKA_HAREKET_ID = H.BANKA_HAREKET_ID
          LEFT JOIN dbo.TODVZ_BANKA B1 WITH (NOLOCK) ON B1.BANKA_ID = H.BANKA_ID
          WHERE ISNULL(H.IPTAL, 0) = 0 AND H.ISLEM_TIPI = 4 AND H.HEDEF_BANKA_ID IS NOT NULL
        `);
            }
        }
        // 3. Sarraf fişi banka ödeme satırları
        if (yapi.sarraf) {
            parcalar.push(`
        SELECT
          COALESCE(OS.CARI_KART_ID, OS.POS_CIHAZI_ID) AS bankaId,
          COALESCE(OS.PARA_ID, ${TL_PARA_SQL}) AS paraId,
          SF.TARIH AS tarih,
          SF.EKLEME_ZAMANI AS eklemeZamani,
          CONVERT(varchar(5), CASE WHEN CAST(SF.TARIH AS time) = '00:00' THEN CAST(SF.EKLEME_ZAMANI AS time) ELSE CAST(SF.TARIH AS time) END, 108) AS saat,
          RTRIM(ISNULL(SF.FIS_NO, '')) AS belgeNo,
          CASE WHEN SF.TIP = 1 THEN 'Sarraf Satış (Banka)' ELSE 'Sarraf Alış (Banka)' END AS islemTuru,
          RTRIM(ISNULL(SF.UNVAN, '')) AS cariAd,
          RTRIM(ISNULL(SF.UNVAN, '')) AS aciklama,
          CASE WHEN SF.TIP = 1 THEN ISNULL(NULLIF(OS.TUTAR, 0), ISNULL(OS.MIKTAR, 0)) ELSE 0 END AS giris,
          CASE WHEN SF.TIP = 0 THEN ISNULL(NULLIF(OS.TUTAR, 0), ISNULL(OS.MIKTAR, 0)) ELSE 0 END AS cikis,
          SF.SARRAF_FISI_ID AS siraId
        FROM dbo.TODVZ_ODEME_SATIRI OS WITH (NOLOCK)
        JOIN dbo.TODVZ_SARRAF_FISI SF WITH (NOLOCK) ON SF.SARRAF_FISI_ID = OS.SARRAF_FISI_ID
        WHERE OS.ODEME_ARACI_TURU = 3 AND COALESCE(OS.CARI_KART_ID, OS.POS_CIHAZI_ID) IS NOT NULL${iptalsizVe(iptalKolonu.sarraf, "SF")}
      `);
        }
        // 4. Perakende / Ticari fiş banka ödeme satırları
        if (yapi.fatura) {
            parcalar.push(`
        SELECT
          COALESCE(FO.CARI_KART_ID, FO.POS_CIHAZI_ID) AS bankaId,
          COALESCE(FO.PARA_ID, ${TL_PARA_SQL}) AS paraId,
          FAT.TARIH AS tarih,
          FAT.EKLEME_ZAMANI AS eklemeZamani,
          CONVERT(varchar(5), CASE WHEN CAST(FAT.TARIH AS time) = '00:00' THEN CAST(FAT.EKLEME_ZAMANI AS time) ELSE CAST(FAT.TARIH AS time) END, 108) AS saat,
          RTRIM(ISNULL(FAT.FATURA_NO, '')) AS belgeNo,
          CASE WHEN FAT.FATURA_TIPI = 2 THEN 'Fiş İade (Banka)' ELSE 'Fiş Tahsilat (Banka)' END AS islemTuru,
          RTRIM(ISNULL(FAT.ALICI_UNVAN, '')) AS cariAd,
          RTRIM(ISNULL(FAT.ALICI_UNVAN, '')) AS aciklama,
          CASE WHEN FAT.FATURA_TIPI = 1 THEN ISNULL(FO.TUTAR, 0) ELSE 0 END AS giris,
          CASE WHEN FAT.FATURA_TIPI = 2 THEN ISNULL(FO.TUTAR, 0) ELSE 0 END AS cikis,
          FAT.FATURA_ID AS siraId
        FROM dbo.TODVZ_FATURA_ODEME FO WITH (NOLOCK)
        JOIN dbo.TODVZ_FATURA FAT WITH (NOLOCK) ON FAT.FATURA_ID = FO.FATURA_ID
        WHERE FO.ODEME_ARACI_TURU = 3 AND COALESCE(FO.CARI_KART_ID, FO.POS_CIHAZI_ID) IS NOT NULL${iptalsizVe(iptalKolonu.fatura, "FAT")}
      `);
        }
        if (parcalar.length === 0) {
            return sinirla([], t, aralikOzeti(p), "Banka hareket tablosu bulunamadı.");
        }
        const res = await req.query(`
      ;WITH M AS (
        ${parcalar.join("\nUNION ALL\n")}
      )
      SELECT
        B.BANKA_ID AS bankaId,
        RTRIM(ISNULL(B.HESAP_NO, '')) AS hesapNo,
        RTRIM(ISNULL(B.HESAP_ADI, '')) AS hesapAdi,
        RTRIM(ISNULL(B.IBAN, '')) AS iban,
        RTRIM(ISNULL(B.SUBE_ADI, '')) AS subeAdi,
        ISNULL(B.DEVIR, 0) AS kartDevir,
        ${TL_PARA_SQL} AS tlParaId,
        M.paraId,
        ISNULL(RTRIM(P.KOD), 'TL') AS paraKod,
        ISNULL(P.SIRA_NO, 99) AS siraNo,
        M.tarih,
        M.eklemeZamani,
        M.saat,
        M.belgeNo,
        M.islemTuru,
        M.cariAd,
        M.aciklama,
        M.giris,
        M.cikis,
        M.siraId,
        CASE WHEN CAST(M.tarih AS date) < @bas THEN 1 ELSE 0 END AS onceki
      FROM M
      JOIN dbo.TODVZ_BANKA B WITH (NOLOCK) ON B.BANKA_ID = M.bankaId
      LEFT JOIN dbo.TODVZ_PARA P WITH (NOLOCK) ON P.PARA_ID = M.paraId
      WHERE CAST(M.tarih AS date) <= @bit ${bankaFiltre} ${paraFiltre}
      ORDER BY B.HESAP_NO, B.HESAP_ADI, ISNULL(P.SIRA_NO, 99), P.KOD, M.tarih, M.eklemeZamani, M.siraId;

      SELECT
        B.BANKA_ID AS bankaId,
        RTRIM(ISNULL(B.HESAP_NO, '')) AS hesapNo,
        RTRIM(ISNULL(B.HESAP_ADI, '')) AS hesapAdi,
        RTRIM(ISNULL(B.IBAN, '')) AS iban,
        RTRIM(ISNULL(B.SUBE_ADI, '')) AS subeAdi,
        ISNULL(B.DEVIR, 0) AS kartDevir,
        ${TL_PARA_SQL} AS tlParaId,
        ISNULL((SELECT TOP 1 RTRIM(KOD) FROM dbo.TODVZ_PARA WHERE PARA_ID = ${TL_PARA_SQL}), 'TL') AS tlKod
      FROM dbo.TODVZ_BANKA B WITH (NOLOCK)
      WHERE ISNULL(B.DEVIR, 0) <> 0 ${bankaFiltre};
    `);
        const sets = res.recordsets;
        const rows = sets[0] || [];
        const devirliBankalar = sets[1] || [];
        const gruplar = new Map();
        const alGrup = (b) => {
            const k = `${b.bankaId}|${b.paraId}`;
            if (!gruplar.has(k)) {
                gruplar.set(k, { ...b, devir: 0, hareketler: [] });
            }
            return gruplar.get(k);
        };
        const seciliParalar = new Set((p.paraIdler || []).map(Number).filter(Boolean));
        for (const db of devirliBankalar) {
            const tlId = Number(db.tlParaId) || 1;
            if (seciliParalar.size > 0 && !seciliParalar.has(tlId))
                continue;
            const g = alGrup({
                bankaId: Number(db.bankaId),
                hesapNo: db.hesapNo || "",
                hesapAdi: db.hesapAdi || "",
                iban: db.iban || "",
                subeAdi: db.subeAdi || "",
                paraId: tlId,
                paraKod: db.tlKod || "TL",
                siraNo: 0,
            });
            g.devir += Number(db.kartDevir) || 0;
        }
        for (const r of rows) {
            const g = alGrup({
                bankaId: Number(r.bankaId),
                hesapNo: r.hesapNo || "",
                hesapAdi: r.hesapAdi || "",
                iban: r.iban || "",
                subeAdi: r.subeAdi || "",
                paraId: Number(r.paraId) || 1,
                paraKod: r.paraKod || "TL",
                siraNo: Number(r.siraNo) || 99,
            });
            const giris = Number(r.giris) || 0;
            const cikis = Number(r.cikis) || 0;
            if (Number(r.onceki) === 1) {
                g.devir += giris - cikis;
            }
            else {
                if (islemYonu === "giris" && !(giris > 0))
                    continue;
                if (islemYonu === "cikis" && !(cikis > 0))
                    continue;
                g.hareketler.push(r);
            }
        }
        const sirali = [...gruplar.values()].sort((a, b) => a.hesapNo.localeCompare(b.hesapNo, "tr") ||
            a.hesapAdi.localeCompare(b.hesapAdi, "tr") ||
            a.siraNo - b.siraNo ||
            a.paraKod.localeCompare(b.paraKod, "tr"));
        const satirlar = [];
        const ozetSatirlar = [];
        for (const g of sirali) {
            if (g.hareketler.length === 0 && Math.abs(g.devir) < 1e-9)
                continue;
            const bankaBaslik = g.hesapNo ? `${g.hesapNo} — ${g.hesapAdi}` : g.hesapAdi;
            const bankaAltBaslik = [g.iban ? `IBAN: ${g.iban}` : "", g.subeAdi ? `Şube: ${g.subeAdi}` : ""]
                .filter(Boolean)
                .join(" · ");
            const ortak = {
                bankaAnahtar: String(g.bankaId),
                bankaBaslik,
                bankaAltBaslik,
                grupAnahtar: `${g.bankaId}|${g.paraId}`,
                paraKod: g.paraKod,
            };
            let bakiye = devirGizle ? 0 : g.devir;
            let tGiris = !devirGizle && g.devir > 0 ? g.devir : 0;
            let tCikis = !devirGizle && g.devir < 0 ? -g.devir : 0;
            if (!devirGizle) {
                satirlar.push({
                    ...ortak,
                    tarih: p.baslangic,
                    saat: "",
                    belgeNo: "",
                    islemTuru: "Devir",
                    cariAd: "",
                    aciklama: `${tarihTr(p.baslangic)} öncesi devir`,
                    giris: g.devir > 0 ? g.devir : 0,
                    cikis: g.devir < 0 ? -g.devir : 0,
                    bakiye,
                });
            }
            for (const h of g.hareketler) {
                const giris = Number(h.giris) || 0;
                const cikis = Number(h.cikis) || 0;
                bakiye += giris - cikis;
                tGiris += giris;
                tCikis += cikis;
                satirlar.push({
                    ...ortak,
                    tarih: h.tarih,
                    saat: h.saat || "",
                    belgeNo: h.belgeNo || "",
                    islemTuru: h.islemTuru || "Banka Hareketi",
                    cariAd: h.cariAd || "",
                    aciklama: h.aciklama || "",
                    giris,
                    cikis,
                    bakiye,
                });
            }
            ozetSatirlar.push({
                banka: bankaBaslik,
                paraKod: g.paraKod,
                giris: tGiris,
                cikis: tCikis,
                bakiye,
            });
        }
        const yonOzeti = islemYonu === "giris" ? " · Sadece Giriş" : islemYonu === "cikis" ? " · Sadece Çıkış" : "";
        return sinirla(satirlar, t, `${aralikOzeti(p)}${adetOzeti(p.bankaIdler, "banka") || " · Tüm banka hesapları"}${ozetEk(p)}${yonOzeti}`, "Her banka hesabı ve para birimi ayrı gruplanır. Banka açılış devri, Havale / EFT alma-gönderme, nakit yatırma/çekme, bankalar arası virmanlar ve fişlerin banka ödeme satırları dahildir. Yürüyen bakiye = Devir + Giriş − Çıkış.", ozetSatirlar);
    },
};
