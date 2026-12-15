import zlib from "node:zlib";
/**
 * Büyük JSON yanıtını gzip'le gönderir (tarayıcı "Accept-Encoding: gzip" diyorsa ve gövde eşikten büyükse). Uygulamada sıkıştırma ara katmanı yok;
 * IIS vekili yanıtı olduğu gibi geçirir. Cari listesi (GET /cari) RARE'de 18.993 kart = 23,3 MB düz JSON'du; gzip ile ~0,8 MB (15.12.2026).
 * Sıkıştırma iş parçacığı havuzunda yapılır (olay döngüsü beklemez). Hata olursa yanıt eskisi gibi düz gider. Yalnız bağlandığı uçlarda çalışır.
 */
export const jsonSikistir = (esikBayt = 32 * 1024) => (req, res, next) => {
    if (!/\bgzip\b/i.test(String(req.headers["accept-encoding"] || "")))
        return next();
    const asilJson = res.json.bind(res);
    res.json = ((govde) => {
        const metin = JSON.stringify(govde);
        if (metin === undefined || metin.length < esikBayt || res.headersSent || res.getHeader("Content-Encoding"))
            return asilJson(govde);
        zlib.gzip(metin, { level: 4 }, (hata, sikisik) => {
            if (res.headersSent || res.writableEnded)
                return;
            if (hata) {
                res.setHeader("Content-Type", "application/json; charset=utf-8");
                res.end(metin);
                return;
            }
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.setHeader("Content-Encoding", "gzip");
            res.setHeader("Vary", "Accept-Encoding");
            res.setHeader("Content-Length", String(sikisik.length));
            res.end(sikisik);
        });
        return res;
    });
    next();
};
