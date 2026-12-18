import { PerakendeService } from "../services/perakende.service.js";
import { logger } from "../utils/logger.js";
import { fisVeznesi } from "../services/yetki/fisVeznesi.js";
import { fisKayitYetkisi, gunSiniri, kayitErisimi, sonrakiGun } from "../services/yetki/fisYetkileri.js";
import { kullaniciYetkisi } from "../services/yetki/kullaniciYetkisi.js";
import { bankaHesabiDenetle } from "../services/yetki/fisIcerikYetkisi.js";
import { notifyVezneBakiyeDegisti } from "../services/vezneEventService.js";
import { fisDurbunFiltresiOku } from "../utils/fisDurbunFiltre.js";
import { KuyumFisIptalService } from "../services/kuyumFisIptal.service.js";
export const PerakendeController = {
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
    async createInvoice(req, res, next) {
        try {
            const dbContext = PerakendeController.getDbContext(req);
            const user = req.user;
            const userId = user?.userId || user?.id || req.body?.KULLANICI_ID;
            // Düzeltmede: iptal edilmiş, e-Belge iptali süren ya da GİB'e gönderilmiş fiş değiştirilemez (K13)
            await KuyumFisIptalService.kayitEngeli("perakende", Number(req.body?.faturaId) || null, dbContext);
            // Gün sınırı, tarih ve fatura numarası yetkisi: numara yetkisi yoksa yenide numaratör, düzeltmede kaydın numarası
            const { nolar, yetki } = await fisKayitYetkisi(req, "fatura", req.body?.faturaId, req.body?.tarih);
            // Sınırsız yetkili yönetici istediği vezneyi seçebilir; değilse kart/kayıt veznesi kullanılır
            const vezneId = (yetki.yonetici && req.body?.vezneId && Number(req.body.vezneId) > 0)
                ? Number(req.body.vezneId)
                : await fisVeznesi(userId, dbContext, { tur: "fatura", id: req.body?.faturaId });
            bankaHesabiDenetle(yetki, req.body?.odemeler);
            const result = await PerakendeService.createInvoice({ ...req.body, vezneId, ...(nolar && { faturaNo: nolar.FATURA_NO ?? "" }) }, userId ? Number(userId) : undefined, dbContext);
            notifyVezneBakiyeDegisti({ type: "perakende" });
            res.status(201).json({
                success: true,
                message: "Fatura ve satış başarıyla kaydedildi",
                data: result,
            });
        }
        catch (err) {
            logger.error("PerakendeController.createInvoice error", { error: err.message, stack: err.stack });
            const errorMessage = err.originalError?.info?.message || err.message || "Fatura kaydedilemedi";
            res.status(400).json({
                success: false,
                message: errorMessage,
            });
        }
    },
    async listInvoices(req, res, next) {
        try {
            const dbContext = PerakendeController.getDbContext(req);
            const { baslangicTarihi, bitisTarihi, aliciVknTckn, eBelgeDurumu, search, limit, } = req.query;
            const yetkiler = await kullaniciYetkisi(req);
            const u = req.user;
            const userId = u?.userId ? Number(u.userId) : (u?.id ? Number(u.id) : 1);
            let onlyOwnRecords = false;
            let userVezneId = undefined;
            if (yetkiler.kendiKayitlari) {
                onlyOwnRecords = true;
                userVezneId = (await fisVeznesi(userId, dbContext)) ?? undefined;
            }
            const data = await PerakendeService.listInvoices({
                // Kullanıcının işlem gösterme sınırı istekteki başlangıçtan sonraysa o geçerli (docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.2)
                baslangicTarihi: (sonrakiGun(baslangicTarihi, await gunSiniri(req)) ?? undefined),
                bitisTarihi: bitisTarihi,
                aliciVknTckn: aliciVknTckn,
                eBelgeDurumu: eBelgeDurumu !== undefined ? Number(eBelgeDurumu) : undefined,
                search: search,
                limit: limit ? Number(limit) : 200,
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
    async getInvoiceById(req, res, next) {
        try {
            const dbContext = PerakendeController.getDbContext(req);
            const id = Number(req.params.id);
            if (!id || isNaN(id)) {
                return res.status(400).json({ success: false, message: "Geçersiz fatura ID" });
            }
            await kayitErisimi(req, "fatura", id);
            const data = await PerakendeService.getInvoiceById(id, dbContext);
            if (!data) {
                return res.status(404).json({ success: false, message: "Fatura bulunamadı" });
            }
            // İptal işareti ve e-Belge kilidi (docs/EBELGE_IPTAL_YOL_HARITASI.md K13, K22): ekran rozeti ve düzenleme kilidi
            const durum = await KuyumFisIptalService.ekranDurumu("perakende", id, dbContext);
            res.json({ success: true, data: { ...data, iptal: durum.iptal, ebelgeKilidi: durum.ebelgeKilidi } });
        }
        catch (err) {
            next(err);
        }
    },
    async deleteInvoice(req, res, next) {
        try {
            const dbContext = PerakendeController.getDbContext(req);
            const id = Number(req.params.id);
            if (!id || isNaN(id)) {
                return res.status(400).json({ success: false, message: "Geçersiz fatura ID" });
            }
            await kayitErisimi(req, "fatura", id, { isDelete: true });
            // Fiş silinmez, iptal edilir (docs/EBELGE_IPTAL_YOL_HARITASI.md K8, K22, K23, K26): gönderilmiş e-Arşiv'in iptali GİB'e
            // bildirilir; gönderilmemiş e-Arşiv gönderilip hemen iptal edilir
            const user = req.user;
            const kullaniciId = Number(user?.userId || user?.id) || 0;
            // firmaId: gitmemiş fişin numarası bırakılırken Fiş Aktarma Alanı denetimi (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md NB2)
            const sonuc = await KuyumFisIptalService.iptalEt("perakende", id, { ...dbContext, firmaId: user?.firmaId }, kullaniciId);
            res.json({ success: true, message: sonuc.ebelgeIptal.mesaj, data: sonuc });
        }
        catch (err) {
            logger.error("PerakendeController.deleteInvoice error", { error: err.message });
            const errorMessage = err.originalError?.info?.message || err.message || "Fatura iptal edilemedi";
            // Kilit / sürüyor durumları 409, ICE sorgulanamadı 422; diğerleri eskisi gibi 400
            const durum = [409, 422, 404].includes(Number(err?.statusCode)) ? Number(err.statusCode) : 400;
            res.status(durum).json({
                success: false,
                message: errorMessage,
            });
        }
    },
    async getProductByBarcode(req, res, next) {
        try {
            const dbContext = PerakendeController.getDbContext(req);
            const barkod = (req.params.barkod || req.query.barkod || "").toString().trim();
            if (!barkod) {
                return res.status(400).json({ success: false, message: "Barkod numarası belirtilmedi" });
            }
            const product = await PerakendeService.getProductByBarcode(barkod, dbContext);
            if (!product) {
                return res.status(404).json({
                    success: false,
                    message: `'${barkod}' barkodlu ürün stokta bulunamadı veya daha önce satılmış.`,
                });
            }
            res.json({
                success: true,
                data: product,
            });
        }
        catch (err) {
            logger.error("PerakendeController.getProductByBarcode error", { error: err.message });
            const errorMessage = err.originalError?.info?.message || err.message || "Ürün sorgulanamadı";
            res.status(400).json({
                success: false,
                message: errorMessage,
            });
        }
    },
    async getNextFaturaNo(req, res, next) {
        try {
            const dbContext = PerakendeController.getDbContext(req);
            const prefix = req.query.prefix || "GIB";
            const nextNo = await PerakendeService.getNextFaturaNo(prefix, dbContext);
            res.json({ success: true, faturaNo: nextNo });
        }
        catch (err) {
            next(err);
        }
    },
};
