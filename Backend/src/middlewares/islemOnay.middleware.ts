import { Request, Response, NextFunction } from "express";
import { UserSqlRepository } from "../models/userSql.repository.js";
import { IslemOnaySqlRepository, IslemOnayOzet } from "../models/islemOnaySql.repository.js";
import { notifyVezneBakiyeDegisti } from "../services/vezneEventService.js";
import { logger } from "../utils/logger.js";

/**
 * Onay bekleyen isteklerin orijinal başlık (Authorization + DB context) önbelleği.
 * Onaylayıcı "Kabul Et" dediğinde istek talep eden kullanıcının kimliğiyle çalıştırılır.
 */
interface StoredRequestContext {
  authorization?: string;
  dbServer?: string;
  dbName?: string;
  dbUser?: string;
  dbPassword?: string;
  createdAt: number;
}

const requestContextCache = new Map<number, StoredRequestContext>();

export function getStoredApprovalRequestContext(onayId: number): StoredRequestContext | undefined {
  // 2 saatten eski kayıtları temizle
  const now = Date.now();
  for (const [k, v] of requestContextCache.entries()) {
    if (now - v.createdAt > 2 * 60 * 60 * 1000) requestContextCache.delete(k);
  }
  return requestContextCache.get(onayId);
}

export function clearStoredApprovalRequestContext(onayId: number): void {
  requestContextCache.delete(onayId);
}

interface MatchedOperation {
  islemTuru: string;
  islemAdi: string;
  islemTipi: "KAYIT" | "DUZELTME";
}

function matchApprovalOperation(method: string, path: string, body: any): MatchedOperation | null {
  const m = method.toUpperCase();
  const p = path.split("?")[0].replace(/\/+$/, "");

  if (m === "POST" && (/^\/(vezne\/)?doviz-fis\/kaydet$/i.test(p))) {
    const isEdit = Boolean(body?.fisId && Number(body.fisId) > 0);
    const tipLabel = Number(body?.tip) === 1 ? "Döviz Satış Fişi" : "Döviz Alış Fişi";
    return { islemTuru: "DOVIZ_FIS", islemAdi: tipLabel, islemTipi: isEdit ? "DUZELTME" : "KAYIT" };
  }
  if (m === "POST" && (/^\/(vezne\/)?sarraf-fis$/i.test(p))) {
    const isEdit = Boolean(body?.sarrafFisiId && Number(body.sarrafFisiId) > 0);
    const tipLabel = Number(body?.tip) === 1 ? "Sarraf Satış Fişi" : "Sarraf Alış Fişi";
    return { islemTuru: "SARRAF_FIS", islemAdi: tipLabel, islemTipi: isEdit ? "DUZELTME" : "KAYIT" };
  }
  if (m === "POST" && (/^\/(vezne\/)?perakende(\/fatura)?$/i.test(p))) {
    const isEdit = Boolean(body?.faturaId && Number(body.faturaId) > 0);
    return { islemTuru: "PERAKENDE_FIS", islemAdi: "Perakende Fişi", islemTipi: isEdit ? "DUZELTME" : "KAYIT" };
  }
  if ((m === "POST" && /^\/(cari|accounts)$/i.test(p)) || (m === "PUT" && /^\/(cari|accounts)\/\d+$/i.test(p))) {
    return { islemTuru: "CARI_KART", islemAdi: "Cari Kart", islemTipi: m === "PUT" ? "DUZELTME" : "KAYIT" };
  }
  if ((m === "POST" && /^\/cari-hareket(ler)?$/i.test(p)) || (m === "PUT" && /^\/cari-hareket(ler)?\/\d+$/i.test(p))) {
    return { islemTuru: "CARI_HAREKET", islemAdi: "Cari Hareket", islemTipi: m === "PUT" ? "DUZELTME" : "KAYIT" };
  }
  if (m === "POST" && /^\/(cari-dekont|cari\/dekont)\/kaydet$/i.test(p)) {
    const isEdit = Boolean(body?.cariDekontId && Number(body.cariDekontId) > 0);
    return { islemTuru: "CARI_DEKONT", islemAdi: "Cari Emanet / Dekont", islemTipi: isEdit ? "DUZELTME" : "KAYIT" };
  }
  if (m === "POST" && /^\/kasa\/hareketler$/i.test(p)) {
    const isEdit = Boolean(body?.hesapHareketiId && Number(body.hesapHareketiId) > 0);
    return { islemTuru: "KASA_HAREKET", islemAdi: "Kasa / Hesap Hareketi", islemTipi: isEdit ? "DUZELTME" : "KAYIT" };
  }
  if (m === "POST" && /^\/banka\/hareketler$/i.test(p)) {
    const isEdit = Boolean(body?.bankaHareketId && Number(body.bankaHareketId) > 0);
    return { islemTuru: "BANKA_HAREKET", islemAdi: "Banka Hareketi", islemTipi: isEdit ? "DUZELTME" : "KAYIT" };
  }
  if (
    (m === "POST" && /^\/ticari\/(satis|iade)$/i.test(p)) ||
    (m === "PUT" && /^\/ticari\/satis\/\d+$/i.test(p))
  ) {
    return {
      islemTuru: "TICARI_SATIS",
      islemAdi: /\/iade$/i.test(p) ? "Ticari İade Fişi" : "Ticari Satış Fişi",
      islemTipi: m === "PUT" ? "DUZELTME" : "KAYIT",
    };
  }
  return null;
}

function buildOzet(islemTuru: string, body: any): IslemOnayOzet {
  const unvan = String(body?.unvan || body?.aliciUnvan || body?.ad || body?.cariAdi || "").trim();
  const tarih = String(body?.tarih || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const toplamTutar = Number(
    body?.odemeTutari ?? body?.genelToplam ?? body?.toplamTutar ?? body?.tutar ?? body?.meblag ?? 0
  ) || 0;
  const aciklama = String(body?.aciklama || body?.gelisNedeni || body?.bankaAciklama || "").trim();

  const satirlar: IslemOnayOzet["satirlar"] = [];
  const rawSatirlar = Array.isArray(body?.satirlar) ? body.satirlar : [];
  for (const s of rawSatirlar.slice(0, 10)) {
    satirlar.push({
      ad: String(s.urunAdi || s.paraAdi || s.paraKodu || s.urunKodu || s.kod || "-").trim(),
      miktar: s.miktar ?? s.adet ?? "",
      birim: String(s.paraKodu || s.birim || "").trim(),
      kur: s.kur ?? s.birimFiyat ?? "",
      tutar: s.tutar ?? s.toplamTutar ?? "",
    });
  }

  if (islemTuru === "CARI_KART") {
    return {
      baslik: `${body?.kod ? `[${body.kod}] ` : ""}${body?.ad || unvan || "Cari Kart"}`,
      tarih,
      unvan: body?.ad || unvan,
      aciklama: [
        body?.vergiKimlikNo ? `VKN/TCKN: ${body.vergiKimlikNo}` : "",
        body?.telefonNo || body?.telefon ? `Tel: ${body.telefonNo || body.telefon}` : "",
      ].filter(Boolean).join(" · "),
    };
  }

  return {
    tarih,
    unvan: unvan || undefined,
    toplamTutar: toplamTutar || undefined,
    aciklama: aciklama || undefined,
    satirlar: satirlar.length > 0 ? satirlar : undefined,
  };
}

/**
 * Seçili işlemlerde kullanıcının "Onay alınacak vezne" ve "Onay alınacak işlemler" ayarına göre
 * işlemi doğrudan kaydetmeden onay kuyruğuna (TODVZ_ISLEM_ONAY) alır ve onay veznesine SSE ile anında iletir.
 */
export const islemOnayKapisi = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Onaylandıktan sonraki iç çalıştırma isteğini atla
    if (req.headers["x-onay-bypass"] === "1") return next();
    if (req.method !== "POST" && req.method !== "PUT") return next();

    const fullPath = `${req.baseUrl || ""}${req.path || ""}`.replace(/^\/api\/v1/i, "");
    const matched = matchApprovalOperation(req.method, fullPath, req.body);
    if (!matched) return next();

    const u = req.user as any;
    const userId = Number(u?.userId || u?.id || 0);
    if (!userId) return next();

    const dbContext = {
      dbServer: u?.dbServer || (req.headers["x-db-server"] as string),
      dbName: u?.dbName || (req.headers["x-db-name"] as string),
    };

    const dbUser = await UserSqlRepository.findById(String(userId), dbContext).catch(() => null);
    // Sistem yöneticisi hiçbir işlemde onay almaz
    if (dbUser?.isSysAdmin) return next();
    const onayVezneId = Number(dbUser?.onayAlinacakVezneId || 0);
    const onayIslemler = Array.isArray(dbUser?.onayAlinacakIslemler) ? dbUser!.onayAlinacakIslemler : [];

    if (!onayVezneId || !onayIslemler.includes(matched.islemTuru)) {
      return next();
    }

    const talepEdenAd = String(dbUser?.fullName || dbUser?.username || u?.name || u?.username || `Kullanıcı #${userId}`).trim();
    const ozet = buildOzet(matched.islemTuru, req.body);

    const created = await IslemOnaySqlRepository.create(
      {
        islemTuru: matched.islemTuru,
        islemAdi: matched.islemAdi,
        islemTipi: matched.islemTipi,
        talepEdenId: userId,
        talepEdenAd,
        onayVezneId,
        ozet,
        requestMethod: req.method,
        requestPath: req.originalUrl,
        payloadJson: JSON.stringify(req.body ?? {}),
      },
      dbContext
    );

    requestContextCache.set(created.onayId, {
      authorization: req.headers.authorization,
      dbServer: dbContext.dbServer,
      dbName: dbContext.dbName,
      dbUser: req.headers["x-db-user"] as string | undefined,
      dbPassword: req.headers["x-db-password"] as string | undefined,
      createdAt: Date.now(),
    });

    // Onaylayacak vezneye SSE üzerinden anında bildirim gönder
    notifyVezneBakiyeDegisti({
      source: "islem_onay",
      event: "ISLEM_ONAY_YENI",
      onayId: created.onayId,
      onayVezneId: created.onayVezneId,
      talepEdenId: created.talepEdenId,
    });

    return res.status(202).json({
      success: true,
      message: `${matched.islemAdi} onay için "${created.onayVezneAd}" veznesine iletildi.`,
      data: {
        pendingApproval: true,
        onayId: created.onayId,
        islemTuru: created.islemTuru,
        islemAdi: created.islemAdi,
        islemTipi: created.islemTipi,
        onayVezneId: created.onayVezneId,
        onayVezneAd: created.onayVezneAd,
      },
    });
  } catch (err) {
    logger.warn("[islemOnayKapisi] Hata, işlem normal akışta devam ediyor:", err);
    return next();
  }
};
