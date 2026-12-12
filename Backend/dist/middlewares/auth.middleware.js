import { ApiError } from "../utils/ApiError.js";
import { verifyAccessToken } from "../utils/token.utils.js";
import { ResponseMessages } from "../constants/responseMessages.js";
import { setDbCredentials, normalizeServerName } from "../config/mssql.config.js";
import { OturumService } from "../services/oturum.service.js";
import { MerkezGirisService } from "../services/merkezGiris.service.js";
import { env } from "../config/env.config.js";
import { HttpStatus } from "../constants/httpStatusCodes.js";
import { kurulumBaglantisiniKaydet, kurulumDbContext } from "../services/kurulum/kurulumDb.js";
import { kurulumKarti } from "../services/kurulum/kurulumKart.js";
import { SilmeDuraklama } from "../services/servis/silmeDuraklama.js";
/**
 * Middleware to authenticate requests via JWT Bearer token in Authorization header or cookie.
 */
export const authenticate = (req, res, next) => {
    try {
        let token;
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith("Bearer ")) {
            token = authHeader.substring(7);
        }
        else if (req.cookies && req.cookies.accessToken) {
            token = req.cookies.accessToken;
        }
        else if (req.query && typeof req.query.token === "string") {
            token = req.query.token;
        }
        if (!token) {
            if (env.KURULUM_MODU)
                throw ApiError.unauthorized("Kimlik doğrulama tokenı bulunamadı. Lütfen giriş yapınız.");
            // In development mode, auto-provide default admin user context if no token is supplied
            if (process.env.NODE_ENV === "development" || !process.env.NODE_ENV) {
                req.user = {
                    userId: "1",
                    username: "admin",
                    role: "admin",
                    cashierCode: "00",
                    dbServer: process.env.DB_SERVER || "localhost",
                    dbName: process.env.DB_NAME || "R2016_dvz",
                };
                return next();
            }
            throw ApiError.unauthorized("Kimlik doğrulama tokenı bulunamadı. Lütfen giriş yapınız.");
        }
        const decoded = verifyAccessToken(token);
        req.user = decoded;
        req.accessToken = token;
        // Kurulum modu: tek veritabanı .env'den; token ya da istek başlığındaki bağlantı bilgisine hiç bakılmaz.
        // Kullanıcı kartı hâlâ var mı ve şifre jeton verildiğinden beri değişmedi mi (kısa önbellekle): silinen ya da şifresi
        // değiştirilen kullanıcının jetonu süresi dolana (30 gün) kadar geçerli kalıyordu. Damgasız eski jetonlar yalnız kartla denetlenir.
        if (env.KURULUM_MODU) {
            kurulumBaglantisiniKaydet();
            Object.assign(req.user, kurulumDbContext(), { dbUser: undefined, dbPassword: undefined });
            kurulumKarti(decoded.userId)
                // Damga uyuşmuyorsa önbelleğe güvenilmez, kart bir kez veritabanından okunur (şifre değişirken yarışta önbellekte
                // eski damga kalıp yeni jeton 60 sn reddediliyordu)
                // Tek oturum (TO1): kartta başka bir oturum kimliği varsa aynı kullanıcı başka yerden girmiştir (önce taze okunur)
                .then((kart) => kart && ((decoded.sd && decoded.sd !== kart.damga) || (kart.oturum && decoded.ok !== kart.oturum)) ? kurulumKarti(decoded.userId, true) : kart)
                .then((kart) => {
                if (!kart)
                    return next(ApiError.unauthorized("Kullanıcı kartınız bulunamadı (silinmiş olabilir). Lütfen yeniden giriş yapın."));
                if (decoded.sd && decoded.sd !== kart.damga)
                    return next(ApiError.unauthorized("Şifreniz değiştirildi. Lütfen yeniden giriş yapın."));
                if (kart.oturum && decoded.ok !== kart.oturum) {
                    return next(new ApiError(HttpStatus.UNAUTHORIZED, "Hesabınıza başka bir yerden giriş yapıldı; bu oturum kapatıldı. Devam etmek için yeniden giriş yapınız.", { kod: "BASKA_GIRIS" }));
                }
                next();
            })
                .catch(next);
            return;
        }
        // Müşteri no ile açılan oturum: bağlantı firma kaydından sunucuda çözülür, istemci başlıklarına bakılmaz
        if (decoded.firmaId) {
            MerkezGirisService.firmaBaglantisi(decoded.firmaId)
                .then((b) => {
                setDbCredentials(b.dbServer, b.dbName, b.dbUser, b.dbSifre);
                if (req.user) {
                    req.user.dbServer = b.dbServer;
                    req.user.dbName = b.dbName;
                    req.user.firmaId = Number(decoded.firmaId);
                }
                return OturumService.dogrula(decoded, req.originalUrl);
            })
                // Seçerek silme sürerken o veritabanına kayıt yapılmaz (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V24)
                .then(() => next(SilmeDuraklama.engel(req.method, req.originalUrl, req.user?.dbServer, req.user?.dbName)), next);
            return;
        }
        // Eski token (firmaId'siz): header ve token üzerinden veritabanı bilgilerini havuza kaydet
        const rawSrv = decoded.dbServer || req.headers["x-db-server"] || "localhost";
        const srv = normalizeServerName(rawSrv);
        const db = decoded.dbName || req.headers["x-db-name"] || "R2016_dvz";
        const u = decoded.dbUser || req.headers["x-db-user"] || "SA";
        const p = decoded.dbPassword !== undefined ? decoded.dbPassword : req.headers["x-db-password"];
        if (srv && db && u) {
            setDbCredentials(srv, db, u, p);
            if (rawSrv !== srv) {
                setDbCredentials(rawSrv, db, u, p);
            }
        }
        // Merkez açıksa oturum (sid) her istekte doğrulanır: dondurma / pasife alma / oturum kapatma anında etkili olur
        const duraklama = SilmeDuraklama.engel(req.method, req.originalUrl, srv, db);
        if (OturumService.aktifMi()) {
            OturumService.dogrula(decoded, req.originalUrl).then(() => next(duraklama), next);
            return;
        }
        next(duraklama);
    }
    catch (error) {
        if (error.name === "TokenExpiredError") {
            next(ApiError.unauthorized("Oturum süreniz doldu, lütfen tekrar giriş yapın veya token yenileyin."));
        }
        else if (error.name === "JsonWebTokenError") {
            next(ApiError.unauthorized("Geçersiz kimlik doğrulama tokenı."));
        }
        else {
            next(error);
        }
    }
};
/**
 * Middleware to authorize access based on user role(s).
 */
export const authorizeRoles = (...allowedRoles) => {
    return (req, res, next) => {
        if (!req.user) {
            return next(ApiError.unauthorized(ResponseMessages.UNAUTHORIZED));
        }
        if (!allowedRoles.includes(req.user.role)) {
            return next(ApiError.forbidden(`Yetkisiz işlem: Bu kaynağa erişim yetkiniz (${req.user.role}) bulunmamaktadır.`));
        }
        next();
    };
};
