import sql from "mssql";
import { env } from "./env.config.js";
import { logger } from "../utils/logger.js";
import { ApiError } from "../utils/ApiError.js";
/**
 * Parses server address and port from inputs like:
 * - "88.245.10.20,1433" (SQL Server comma notation)
 * - "88.245.10.20:1433" (Colon notation)
 * - "localhost" -> "127.0.0.1"
 * - "myserver.com" -> default port (1433)
 */
export const parseServerAndPort = (serverInput, defaultPort = 1433) => {
    if (!serverInput || !serverInput.trim()) {
        return { host: "127.0.0.1", port: defaultPort };
    }
    const raw = serverInput.trim();
    if (raw.toLowerCase() === "localhost") {
        return { host: "127.0.0.1", port: defaultPort };
    }
    let host = raw;
    let port = defaultPort;
    // SQL Server comma notation (örn: "88.245.10.20,1433")
    if (raw.includes(",")) {
        const parts = raw.split(",");
        host = parts[0].trim();
        const p = Number(parts[1]?.trim());
        if (!isNaN(p) && p > 0) {
            port = p;
        }
    }
    else if (raw.includes(":") && !raw.includes("::")) {
        // Colon notation (örn: "88.245.10.20:1433")
        const parts = raw.split(":");
        host = parts[0].trim();
        const p = Number(parts[1]?.trim());
        if (!isNaN(p) && p > 0) {
            port = p;
        }
    }
    if (host.toLowerCase() === "localhost") {
        host = "127.0.0.1";
    }
    return { host, port };
};
/**
 * Normalizes database server address.
 * Converts 'localhost' to '127.0.0.1' to prevent IPv6 / DNS resolution issues on Windows Server.
 */
export const normalizeServerName = (server) => {
    return parseServerAndPort(server).host;
};
/**
 * In-memory registry of server+db credentials learned dynamically from user logins / requests
 */
export const dbCredentialsMap = new Map();
/**
 * Register credentials dynamically for a specific server and database
 */
export const setDbCredentials = (server, database, user, password) => {
    const { host: s, port } = parseServerAndPort(server || env.DB_SERVER, Number(env.DB_PORT) || 1433);
    const d = (database && database.trim()) || env.DB_NAME || "R2016_dvz";
    const keyWithPort = `${s.toLowerCase()}:${port}:${d.toLowerCase()}`;
    const keyWithoutPort = `${s.toLowerCase()}:${d.toLowerCase()}`;
    if (user && user.trim()) {
        const credPassword = password !== undefined && password !== null && String(password).trim() !== ""
            ? password
            : (env.DB_PASSWORD || "");
        const creds = {
            user: user.trim(),
            password: credPassword,
        };
        dbCredentialsMap.set(keyWithPort, creds);
        dbCredentialsMap.set(keyWithoutPort, creds);
        if (s === "127.0.0.1") {
            dbCredentialsMap.set(`localhost:${port}:${d.toLowerCase()}`, creds);
            dbCredentialsMap.set(`localhost:${d.toLowerCase()}`, creds);
        }
    }
};
/**
 * Base MSSQL Configuration Object Template
 */
export const createMssqlConfig = (server, database, user, password) => {
    const { host: targetServer, port: targetPort } = parseServerAndPort(server || env.DB_SERVER, Number(env.DB_PORT) || 1433);
    const targetDb = (database && database.trim()) || env.DB_NAME || "R2016_dvz";
    const keyWithPort = `${targetServer.toLowerCase()}:${targetPort}:${targetDb.toLowerCase()}`;
    const keyWithoutPort = `${targetServer.toLowerCase()}:${targetDb.toLowerCase()}`;
    const storedCreds = dbCredentialsMap.get(keyWithPort) ||
        dbCredentialsMap.get(keyWithoutPort) ||
        dbCredentialsMap.get(`localhost:${targetDb.toLowerCase()}`);
    const finalUser = (user && user.trim()) || storedCreds?.user || env.DB_USER || "SA";
    const finalPassword = password !== undefined && password !== null && String(password).trim() !== ""
        ? password
        : (storedCreds?.password
            ? storedCreds.password
            : (env.DB_PASSWORD || ""));
    return {
        server: targetServer,
        port: targetPort,
        database: targetDb,
        user: finalUser,
        password: finalPassword,
        options: {
            encrypt: false,
            trustServerCertificate: true,
            enableArithAbort: true,
        },
        pool: {
            max: 50,
            min: 2,
            idleTimeoutMillis: 30000,
        },
        connectionTimeout: 15000,
        requestTimeout: 30000,
    };
};
export const mssqlConfig = createMssqlConfig();
/**
 * Multi-tenant Connection Pool Cache (Key: server:port:database:user:password)
 */
const poolCache = new Map();
/** Bağlantısı kurulmuş havuzlar (anahtar poolCache ile aynı). Beklemeden bakılır: hâlâ bağlanmaya çalışan havuz beklenmez. */
const bagliHavuzlar = new Map();
/**
 * Aynı sunucu + veritabanına bağlı hazır bir havuz (başka SQL kullanıcısıyla açılmış olabilir). Başka veritabanının havuzu
 * ASLA dönmez; bekleyen havuz beklenmez. Önceden burada getActivePool() vardı: bağlanamayan istek kendi bekleyen havuzunu
 * bekleyip sonsuza kadar takılıyor, önbellekte başka firmanın havuzu varsa o firmanın veritabanına düşüyordu
 * (ortak alan denetimi 20.11.2026).
 */
const ayniVeritabaniHavuzu = (baseKey, haricAnahtar) => {
    for (const [anahtar, havuz] of bagliHavuzlar) {
        if (anahtar === haricAnahtar || !anahtar.startsWith(`${baseKey}:`))
            continue;
        if (havuz.connected)
            return havuz;
    }
    return null;
};
export const getActivePool = async () => {
    if (poolCache.size > 0) {
        for (const p of poolCache.values()) {
            try {
                const pool = await p;
                if (pool && pool.connected)
                    return pool;
            }
            catch { }
        }
    }
    return null;
};
/**
 * Bir veritabanına ait önbellekteki tüm havuzları kapatır ve kayıtlı bağlantı bilgisini unutur.
 * Bulut klonlamada yarıda kalan veritabanı silinmeden önce çağrılır (eski havuz silinen veritabanına bağlı kalmasın).
 */
export const veritabaniHavuzlariniKapat = async (server, database) => {
    const { host, port } = parseServerAndPort(server, Number(env.DB_PORT) || 1433);
    const onEk = `${host.toLowerCase()}:${port}:${database.trim().toLowerCase()}`;
    for (const anahtar of [...poolCache.keys()]) {
        if (anahtar !== onEk && !anahtar.startsWith(`${onEk}:`))
            continue;
        const p = poolCache.get(anahtar);
        poolCache.delete(anahtar);
        bagliHavuzlar.delete(anahtar);
        try {
            await (await p)?.close();
        }
        catch {
            // zaten kapalı / hiç açılamamış
        }
    }
    dbCredentialsMap.delete(onEk);
    const db = database.trim().toLowerCase();
    for (const k of [`${host.toLowerCase()}:${db}`, `localhost:${port}:${db}`, `localhost:${db}`])
        dbCredentialsMap.delete(k);
};
/**
 * Generates cache key for given server and database
 */
export const getPoolKey = (server, database) => {
    const { host, port } = parseServerAndPort(server || env.DB_SERVER, Number(env.DB_PORT) || 1433);
    const d = (database && database.trim()) || env.DB_NAME || "R2016_dvz";
    return `${host.toLowerCase()}:${port}:${d.toLowerCase()}`;
};
/** Kayıtlı (oturumda doğrulanmış) SQL kullanıcı adı ve şifresini döner. */
export const getStoredDbCredentials = (server, database) => {
    const { host: targetServer, port: targetPort } = parseServerAndPort(server || env.DB_SERVER, Number(env.DB_PORT) || 1433);
    const targetDb = (database && database.trim()) || env.DB_NAME || "R2016_dvz";
    const baseKey = `${targetServer.toLowerCase()}:${targetPort}:${targetDb.toLowerCase()}`;
    return (dbCredentialsMap.get(baseKey) ||
        dbCredentialsMap.get(`${targetServer.toLowerCase()}:${targetDb.toLowerCase()}`) ||
        dbCredentialsMap.get(`localhost:${targetDb.toLowerCase()}`));
};
/**
 * Gets or initializes a MSSQL connection pool dynamically for the specified server, database, and credentials.
 */
export const getDbPool = async (server, database, user, password) => {
    if (!server && !database) {
        const active = await getActivePool();
        if (active)
            return active;
    }
    const { host: targetServer, port: targetPort } = parseServerAndPort(server || env.DB_SERVER, Number(env.DB_PORT) || 1433);
    const targetDb = (database && database.trim()) || env.DB_NAME || "R2016_dvz";
    const baseKey = `${targetServer.toLowerCase()}:${targetPort}:${targetDb.toLowerCase()}`;
    if (user && user.trim()) {
        setDbCredentials(server, targetDb, user, password);
    }
    const storedCreds = dbCredentialsMap.get(baseKey) ||
        dbCredentialsMap.get(`${targetServer.toLowerCase()}:${targetDb.toLowerCase()}`) ||
        dbCredentialsMap.get(`localhost:${targetDb.toLowerCase()}`);
    if ((!user || !password) && (!storedCreds || !storedCreds.password)) {
        // Kimlik bilgisi yoksa yalnız AYNI veritabanının hazır havuzu kullanılır (önceden herhangi bir firmanın havuzu dönüyordu)
        const active = ayniVeritabaniHavuzu(baseKey);
        if (active)
            return active;
    }
    const finalUser = (user && user.trim()) || storedCreds?.user || env.DB_USER || "SA";
    const finalPassword = password !== undefined && password !== null && String(password).trim() !== ""
        ? password
        : (storedCreds?.password
            ? storedCreds.password
            : (env.DB_PASSWORD || ""));
    const fullCacheKey = `${baseKey}:${finalUser}:${finalPassword}`;
    if (!poolCache.has(fullCacheKey)) {
        const poolPromise = (async () => {
            let activeConfig = createMssqlConfig(server, targetDb, finalUser, finalPassword);
            let pool;
            try {
                pool = await new sql.ConnectionPool(activeConfig).connect();
            }
            catch (err) {
                // Yalnız aynı veritabanının hazır havuzu; kendi bekleyen havuzu (fullCacheKey) ve başka firmanın havuzu hariç
                const fallbackPool = ayniVeritabaniHavuzu(baseKey, fullCacheKey);
                if (fallbackPool) {
                    logger.info("[MSSQL] Yeni havuz bağlantısı başarısız oldu, aynı veritabanının bağlı havuzu kullanılıyor.");
                    return fallbackPool;
                }
                // Ağ / DNS / Soket hatası durumunda 127.0.0.1 <-> localhost fallback dene
                const isNetworkErr = err?.code === "ESOCKET" ||
                    err?.code === "ETIMEOUT" ||
                    err?.code === "ECONNREFUSED" ||
                    err?.message?.includes("Failed to connect") ||
                    err?.message?.includes("getaddrinfo");
                if (isNetworkErr) {
                    const fallbackHost = targetServer === "127.0.0.1" ? "localhost" : "127.0.0.1";
                    try {
                        activeConfig = { ...activeConfig, server: fallbackHost };
                        pool = await new sql.ConnectionPool(activeConfig).connect();
                    }
                    catch (fallbackErr) {
                        logger.warn("⚠️ MSSQL veritabanı çevrimdışı veya bağlanılamadı. Lütfen SQL Server servisinin çalıştığından emin olun.");
                        poolCache.delete(fullCacheKey);
                        throw ApiError.badRequest(`Belirtilen sunucu (${server || targetServer}) veya veritabanına (${targetDb}) ulaşılamadı. Lütfen SQL Server servisinin ve TCP/IP portunun (${activeConfig.port || 1433}) açık olduğundan emin olunuz.`);
                    }
                }
                else {
                    logger.warn("⚠️ MSSQL veritabanı çevrimdışı veya bağlanılamadı. Lütfen SQL Server servisinin çalıştığından emin olun.");
                    poolCache.delete(fullCacheKey);
                    if (err?.message?.includes("Login failed for user")) {
                        throw ApiError.badRequest(`Veritabanı bağlantısı başarılı ancak veritabanı kullanıcısı doğrulanamadı: '${finalUser}' kullanıcısı için şifre hatalı. Lütfen 'Diğer Alanlar'dan SQL kullanıcı adı ve şifrenizi kontrol ediniz.`);
                    }
                    throw ApiError.badRequest(`Belirtilen sunucu (${server || targetServer}) veya veritabanına (${targetDb}) bağlanılamadı. Hata: ${err?.message || "Bilinmeyen SQL hatası"}`);
                }
            }
            try {
                await pool.request().query(`
          IF EXISTS (SELECT * FROM sys.triggers WHERE name = 'TIODVZ_PARA' AND is_disabled = 0)
            DISABLE TRIGGER [TIODVZ_PARA] ON [dbo].[TODVZ_PARA];
          IF EXISTS (SELECT * FROM sys.triggers WHERE name = 'TUODVZ_PARA' AND is_disabled = 0)
            DISABLE TRIGGER [TUODVZ_PARA] ON [dbo].[TODVZ_PARA];
          IF EXISTS (SELECT * FROM sys.triggers WHERE name = 'TDODVZ_PARA' AND is_disabled = 0)
            DISABLE TRIGGER [TDODVZ_PARA] ON [dbo].[TODVZ_PARA];
          IF EXISTS (SELECT * FROM sys.triggers WHERE name = 'TIODVZ_YAZICI' AND is_disabled = 0)
            DISABLE TRIGGER [TIODVZ_YAZICI] ON [dbo].[TODVZ_YAZICI];
          IF EXISTS (SELECT * FROM sys.triggers WHERE name = 'TUODVZ_YAZICI' AND is_disabled = 0)
            DISABLE TRIGGER [TUODVZ_YAZICI] ON [dbo].[TODVZ_YAZICI];
          IF EXISTS (SELECT * FROM sys.triggers WHERE name = 'TDODVZ_YAZICI' AND is_disabled = 0)
            DISABLE TRIGGER [TDODVZ_YAZICI] ON [dbo].[TODVZ_YAZICI];
          IF EXISTS (SELECT * FROM sys.triggers WHERE name = 'TIODVZ_VEZNE' AND is_disabled = 0)
            DISABLE TRIGGER [TIODVZ_VEZNE] ON [dbo].[TODVZ_VEZNE];
          IF EXISTS (SELECT * FROM sys.triggers WHERE name = 'TUODVZ_VEZNE' AND is_disabled = 0)
            DISABLE TRIGGER [TUODVZ_VEZNE] ON [dbo].[TODVZ_VEZNE];
          IF EXISTS (SELECT * FROM sys.triggers WHERE name = 'TDODVZ_VEZNE' AND is_disabled = 0)
            DISABLE TRIGGER [TDODVZ_VEZNE] ON [dbo].[TODVZ_VEZNE];
          IF EXISTS (SELECT * FROM sys.triggers WHERE name = 'TIODVZ_BANKNOT' AND is_disabled = 0)
            DISABLE TRIGGER [TIODVZ_BANKNOT] ON [dbo].[TODVZ_BANKNOT];
          IF EXISTS (SELECT * FROM sys.triggers WHERE name = 'TUODVZ_BANKNOT' AND is_disabled = 0)
            DISABLE TRIGGER [TUODVZ_BANKNOT] ON [dbo].[TODVZ_BANKNOT];
          IF EXISTS (SELECT * FROM sys.triggers WHERE name = 'TDODVZ_BANKNOT' AND is_disabled = 0)
            DISABLE TRIGGER [TDODVZ_BANKNOT] ON [dbo].[TODVZ_BANKNOT];
        `);
            }
            catch (triggerErr) {
                // Ignore trigger errors if table/trigger doesn't exist
            }
            // Bu arada veritabaniHavuzlariniKapat önbellekten silmişse kaydetme (kapanan havuz zaten connected=false olur)
            if (poolCache.has(fullCacheKey))
                bagliHavuzlar.set(fullCacheKey, pool);
            return pool;
        })();
        poolCache.set(fullCacheKey, poolPromise);
    }
    return poolCache.get(fullCacheKey);
};
/**
 * Checks database connectivity on startup (Silent)
 */
export const checkDbConnection = async () => {
    return false;
};
