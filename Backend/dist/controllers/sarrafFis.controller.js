import { SarrafFisService } from "../services/sarrafFis.service.js";
import { fisVeznesi } from "../services/yetki/fisVeznesi.js";
import { fisKayitYetkisi, gunSiniri, kayitErisimi } from "../services/yetki/fisYetkileri.js";
import { kullaniciYetkisi } from "../services/yetki/kullaniciYetkisi.js";
import { bankaHesabiDenetle, sarrafKurDenetle, sarrafMilyemDenetle } from "../services/yetki/fisIcerikYetkisi.js";
import { notifyVezneBakiyeDegisti } from "../services/vezneEventService.js";
import { fisDurbunFiltresiOku } from "../utils/fisDurbunFiltre.js";
import { sarrafDetayKimlikEngeli, sarrafF1BelgeTuruKaydet, sarrafF10Kaydet } from "../services/sarrafF10Belge.js";
import { KuyumFisIptalService, fisKilidiyle } from "../services/kuyumFisIptal.service.js";
import { SarrafFisSqlRepository } from "../models/sarrafFisSql.repository.js";
import { SarrafFisSilService, kaydirilmisNumarayiKoru } from "../services/sarrafFisSil.service.js";
export const SarrafFisController = {
    getDbContext(req) {
        return {
            dbServer: req.user?.dbServer ||
                req.headers["x-db-server"] ||
                req.query.dbServer ||
                req.body?.dbServer,
            dbName: req.user?.dbName ||
                req.headers["x-db-name"] ||
                req.query.dbName ||
                req.body?.dbName,
        };
    },
    async list(req, res, next) {
        try {
            const dbContext = SarrafFisController.getDbContext(req);
            const { search, tip, vezneId, limit } = req.query;
            const yetkiler = await kullaniciYetkisi(req);
            const u = req.user;
            const userId = u?.userId ? Number(u.userId) : (u?.id ? Number(u.id) : 1);
            let onlyOwnRecords = false;
            let userVezneId = undefined;
            if (yetkiler.kendiKayitlari) {
                onlyOwnRecords = true;
                userVezneId = (await fisVeznesi(userId, dbContext)) ?? undefined;
            }
            const data = await SarrafFisService.getFisList({
                search: search,
                tip: tip !== undefined ? Number(tip) : undefined,
                vezneId: vezneId ? Number(vezneId) : undefined,
                limit: limit ? Number(limit) : 200,
                baslangic: await gunSiniri(req),
                onlyOwnRecords,
                userId,
                userVezneId,
                // Dürbün gelişmiş filtresi (docs/FIS_TARIH_VE_DURBUN_YOL_HARITASI.md D1–D4)
                durbun: fisDurbunFiltresiOku(req.query),
            }, dbContext);
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async getById(req, res, next) {
        try {
            const dbContext = SarrafFisController.getDbContext(req);
            const id = Number(req.params.id);
            if (!id)
                return res.status(400).json({ success: false, message: "Geçersiz ID" });
            await kayitErisimi(req, "sarraf", id);
            const data = await SarrafFisService.getFisById(id, dbContext);
            if (!data)
                return res.status(404).json({ success: false, message: "Fiş bulunamadı" });
            // İptal işareti ve e-Belge kilidi (docs/EBELGE_IPTAL_YOL_HARITASI.md K8, K13): ekran rozeti ve düzenleme kilidi
            const durum = await KuyumFisIptalService.ekranDurumu("sarraf", id, dbContext);
            res.json({ success: true, data: { ...data, iptal: durum.iptal, ebelgeKilidi: durum.ebelgeKilidi, gibeGonderildi: durum.gibeGonderildi } });
        }
        catch (err) {
            next(err);
        }
    },
    async getUrunler(req, res, next) {
        try {
            const dbContext = SarrafFisController.getDbContext(req);
            const data = await SarrafFisService.getUrunler(dbContext);
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async getVezneBakiye(req, res, next) {
        try {
            const dbContext = SarrafFisController.getDbContext(req);
            const vezneId = Number(req.query.vezneId || req.params.vezneId);
            if (!vezneId)
                return res.status(400).json({ success: false, message: "vezneId gerekli" });
            const data = await SarrafFisService.getVezneBakiye(vezneId, dbContext);
            res.json({ success: true, data });
        }
        catch (err) {
            next(err);
        }
    },
    async save(req, res, next) {
        try {
            const dbContext = SarrafFisController.getDbContext(req);
            const dto = req.body;
            if (dto.tip === undefined) {
                return res.status(400).json({ success: false, message: "tip gerekli" });
            }
            // Fişi kaydeden oturumdaki kullanıcıdır (istekteki kullaniciId'ye bakılmaz)
            if (req.user?.userId)
                dto.kullaniciId = Number(req.user.userId);
            // İptal edilmiş, e-Belge iptali süren ya da GİB'e gönderilmiş fiş değiştirilemez (K13)
            await KuyumFisIptalService.kayitEngeli("sarraf", Number(dto.sarrafFisiId) || null, dbContext);
            // Gün sınırı, tarih ve fiş numarası yetkisi: numara yetkisi yoksa yenide numaratör, düzeltmede kaydın numarası
            const { nolar, yetki } = await fisKayitYetkisi(req, "sarraf", dto.sarrafFisiId, dto.tarih);
            // Sınırsız yetkili yönetici istediği vezneyi seçebilir; değilse kart/kayıt veznesi kullanılır
            if (yetki.yonetici && dto.vezneId && Number(dto.vezneId) > 0) {
                dto.vezneId = Number(dto.vezneId);
            }
            else {
                dto.vezneId = await fisVeznesi(dto.kullaniciId, dbContext, { tur: "sarraf", id: dto.sarrafFisiId });
            }
            // Banka hesabı ödemesi ve kur / milyem yetkisi (docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.2)
            bankaHesabiDenetle(yetki, dto.odemeSatirlari);
            await sarrafKurDenetle(req, yetki, dto);
            await sarrafMilyemDenetle(req, yetki, dto);
            if (nolar) {
                dto.seriNo = nolar.FIS_NO ?? null;
                dto.fisNo = dto.belgeNo = dto.irsaliyeNo = nolar.IRSALIYE_NO ?? null;
                delete dto.kayitliBelgeNo;
            }
            else {
                // Shift+F2 silmesi numarayı kaydırdıysa eski ekrandaki numara geri yazılmaz (docs/NUMARATOR_YOL_HARITASI.md §5d)
                await kaydirilmisNumarayiKoru(dto, dbContext);
            }
            // Numara kararları yalnız sunucuda verilir
            const { f10, ...kayit } = dto;
            delete kayit.belgeNoKesin;
            delete kayit.belgeNoBos;
            delete kayit.gayriResmiNumara;
            // F1 (ve Hızlı Satış) da F10 gibi mükellefiyeti ICE'ye sorar (docs/NUMARATOR_YOL_HARITASI.md §5e)
            const kullanici = String(req.user?.username || req.user?.userId || "bilinmiyor");
            const result = f10 === true
                ? await sarrafF10Kaydet(kayit, kullanici, dbContext)
                : await sarrafF1BelgeTuruKaydet(kayit, dbContext, kullanici);
            notifyVezneBakiyeDegisti({ type: "sarraf", id: result?.sarrafFisiId });
            res.json({ success: true, data: result });
        }
        catch (err) {
            next(err);
        }
    },
    async delete(req, res, next) {
        try {
            const dbContext = SarrafFisController.getDbContext(req);
            const id = Number(req.params.id);
            const kullaniciId = Number(req.user?.userId || req.body.kullaniciId || req.query.kullaniciId);
            if (!id)
                return res.status(400).json({ success: false, message: "Geçersiz ID" });
            await kayitErisimi(req, "sarraf", id, { isDelete: true });
            // Fiş silinmez, iptal edilir (docs/EBELGE_IPTAL_YOL_HARITASI.md K8, K11): gönderilmiş e-Arşiv'in iptali GİB'e bildirilir
            // firmaId: gitmemiş fişin numarası bırakılırken Fiş Aktarma Alanı denetimi (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md NB1)
            const sonuc = await KuyumFisIptalService.iptalEt("sarraf", id, { ...dbContext, firmaId: req.user?.firmaId }, kullaniciId);
            // iade bekleyen POS çekimi varsa ekran uyarır (POS K14); ebelgeIptal.mesaj ekranda gösterilir
            res.json({ success: true, data: sonuc, message: sonuc.ebelgeIptal.mesaj });
        }
        catch (err) {
            next(err);
        }
    },
    /** Henüz GİB'e gönderilmemiş iptal fişini tekrar normal fişe çevirir */
    async iptaliGeriAl(req, res, next) {
        try {
            const dbContext = SarrafFisController.getDbContext(req);
            const id = Number(req.params.id);
            const kullaniciId = Number(req.user?.userId || req.body?.kullaniciId || req.query.kullaniciId);
            if (!id)
                return res.status(400).json({ success: false, message: "Geçersiz ID" });
            await kayitErisimi(req, "sarraf", id, { isDelete: true });
            await fisKilidiyle(dbContext, "sarraf", id, () => SarrafFisSqlRepository.iptaliGeriAl(id, kullaniciId, dbContext));
            notifyVezneBakiyeDegisti({ type: "sarraf", id });
            res.json({ success: true, message: "Fiş iptali geri alındı; fiş tekrar normal (aktif) duruma çevrildi." });
        }
        catch (err) {
            next(err);
        }
    },
    /** Shift+F2 (docs/NUMARATOR_YOL_HARITASI.md §5d): GİB'e gitmemiş fiş kalıcı silinir, sonraki gönderilmemiş fişlerin numarası kayar */
    async kaliciSil(req, res, next) {
        try {
            const dbContext = SarrafFisController.getDbContext(req);
            const id = Number(req.params.id);
            const kullaniciId = Number(req.user?.userId || req.body?.kullaniciId || req.query.kullaniciId);
            if (!id)
                return res.status(400).json({ success: false, message: "Geçersiz ID" });
            await kayitErisimi(req, "sarraf", id, { isDelete: true });
            const sonuc = await SarrafFisSilService.sil(id, { ...dbContext, firmaId: req.user?.firmaId }, kullaniciId);
            notifyVezneBakiyeDegisti({ type: "sarraf", id });
            res.json({ success: true, data: sonuc, message: sonuc.mesaj });
        }
        catch (err) {
            next(err);
        }
    },
    async saveDetay(req, res, next) {
        try {
            const dbContext = SarrafFisController.getDbContext(req);
            const sarrafFisiId = Number(req.params.id);
            await kayitErisimi(req, "sarraf", sarrafFisiId);
            await KuyumFisIptalService.kayitEngeli("sarraf", sarrafFisiId, dbContext);
            const dto = {
                ...req.body,
                sarrafFisiId,
                kullaniciId: Number(req.body.kullaniciId || req.user?.userId) || 1,
            };
            // Numaralı fişin müşterisi değişince numaranın türü değişmesin (docs/NUMARATOR_YOL_HARITASI.md §5g, K4)
            await sarrafDetayKimlikEngeli(dto, String(req.user?.username || req.user?.userId || "bilinmiyor"), dbContext);
            await SarrafFisService.saveDetay(dto, dbContext);
            res.json({ success: true });
        }
        catch (err) {
            next(err);
        }
    },
    async getUserVezne(req, res, next) {
        try {
            const dbContext = SarrafFisController.getDbContext(req);
            const kullaniciId = Number(req.query.kullaniciId || req.params.kullaniciId || req.user?.userId);
            if (!kullaniciId)
                return res.status(400).json({ success: false, message: "kullaniciId gerekli" });
            const vezneId = await SarrafFisService.getUserVezneId(kullaniciId, dbContext);
            res.json({ success: true, data: { vezneId } });
        }
        catch (err) {
            next(err);
        }
    },
    async numaraKontrol(req, res, next) {
        try {
            const dbContext = SarrafFisController.getDbContext(req);
            const seriNo = String(req.query.seriNo || "").trim();
            const belgeNo = String(req.query.belgeNo || "").trim();
            const excludeId = Number(req.query.excludeId) || 0;
            if (!seriNo && !belgeNo) {
                return res.json({ success: true, data: { exists: false, seriVar: false, belgeVar: false, mesaj: "" } });
            }
            const { getDbPool } = await import("../config/mssql.config.js");
            const sql = (await import("mssql")).default;
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            let seriVar = false;
            let belgeVar = false;
            if (seriNo) {
                const r = await pool.request()
                    .input("SERI", sql.VarChar(50), seriNo)
                    .input("EXCL", sql.Int, excludeId)
                    .query(`SELECT TOP 1 SARRAF_FISI_ID FROM dbo.TODVZ_SARRAF_FISI WITH (NOLOCK) WHERE RTRIM(FIS_NO) = @SERI AND (@EXCL = 0 OR SARRAF_FISI_ID <> @EXCL)`);
                seriVar = (r.recordset?.length || 0) > 0;
            }
            if (belgeNo) {
                const r = await pool.request()
                    .input("BELGE", sql.VarChar(50), belgeNo)
                    .input("EXCL", sql.Int, excludeId)
                    .query(`SELECT TOP 1 SARRAF_FISI_ID FROM dbo.TODVZ_SARRAF_FISI WITH (NOLOCK) WHERE RTRIM(IRSALIYE_NO) = @BELGE AND (@EXCL = 0 OR SARRAF_FISI_ID <> @EXCL)`);
                belgeVar = (r.recordset?.length || 0) > 0;
            }
            const parcalar = [];
            if (seriVar)
                parcalar.push(`Seri No (${seriNo})`);
            if (belgeVar)
                parcalar.push(`Belge No (${belgeNo})`);
            const mesaj = parcalar.length > 0
                ? `Girilen ${parcalar.join(" ve ")} sistemde başka bir sarraf fişinde zaten kayıtlı!`
                : "";
            res.json({ success: true, data: { exists: seriVar || belgeVar, seriVar, belgeVar, mesaj } });
        }
        catch (err) {
            next(err);
        }
    },
};
