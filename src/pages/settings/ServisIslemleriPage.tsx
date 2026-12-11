import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Card, Form, Spinner } from "react-bootstrap";
import { IconLock, IconLogout, IconTool } from "@tabler/icons-react";
import { SERVIS_BOS_DAKIKA, ServisDurumu, ServisService, servisBileti } from "../../services/servisService";
import ServisVeriSilme from "./servis/ServisVeriSilme";

/**
 * Ayarlar › Servis İşlemleri (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V11–V13, V16, V17).
 * Yalnız paneldeki Firma Yöneticisi girer; giriş her açılışta servis şifresiyle. Geçici şifre önce değiştirilir.
 * 15 dakika işlem yapılmazsa servis kapanır ve şifre yeniden sorulur.
 */

type Asama = "yukleniyor" | "kapali" | "giris" | "degistir" | "acik";

const YENILEME_MS = 60_000;

const ServisIslemleriPage: React.FC = () => {
  const [durum, setDurum] = useState<ServisDurumu | null>(null);
  const [asama, setAsama] = useState<Asama>("yukleniyor");
  const [sifre, setSifre] = useState("");
  const [yeni, setYeni] = useState("");
  const [yeniTekrar, setYeniTekrar] = useState("");
  const [hata, setHata] = useState<string | null>(null);
  const [bilgi, setBilgi] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const [kilitSn, setKilitSn] = useState(0);
  const sonYenileme = useRef(0);

  const kapat = useCallback((mesaj: string | null) => {
    ServisService.cikis();
    setSifre("");
    setYeni("");
    setYeniTekrar("");
    setAsama("giris");
    setBilgi(mesaj);
  }, []);

  useEffect(() => {
    let iptal = false;
    ServisService.durum()
      .then((d) => {
        if (iptal) return;
        setDurum(d);
        setKilitSn(d.kilitKalanSn);
        setAsama(!d.etkin || !d.yonetici || !d.tanimli ? "kapali" : "giris");
      })
      .catch((e) => {
        if (iptal) return;
        setHata(e?.message || "Servis durumu getirilemedi.");
        setAsama("kapali");
      });
    return () => {
      iptal = true;
      ServisService.cikis(); // ekrandan çıkınca servis kapanır
    };
  }, []);

  // Kilit geri sayımı
  useEffect(() => {
    if (kilitSn <= 0) return;
    const t = setInterval(() => setKilitSn((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [kilitSn > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // Servis açıkken: işlem yapıldıkça bilet yenilenir; 15 dakika işlem yoksa kapanır
  useEffect(() => {
    if (asama !== "acik" && asama !== "degistir") return;
    const dokun = () => servisBileti.dokun();
    const olaylar = ["mousedown", "keydown", "wheel", "touchstart"] as const;
    olaylar.forEach((o) => window.addEventListener(o, dokun, { passive: true }));
    const t = setInterval(async () => {
      const son = servisBileti.sonIslem();
      if (!servisBileti.al()) {
        kapat(`${SERVIS_BOS_DAKIKA} dakika işlem yapılmadığı için servis kapandı. Şifreyi yeniden girin.`);
        return;
      }
      if (son > sonYenileme.current && Date.now() - sonYenileme.current >= YENILEME_MS) {
        sonYenileme.current = Date.now();
        try {
          await ServisService.yenile();
        } catch (e: any) {
          if (e?.kod === "SERVIS_GIRISI" || e?.status === 403) kapat(e?.message || "Servis oturumu kapandı. Şifreyi yeniden girin.");
        }
      }
    }, 15_000);
    return () => {
      olaylar.forEach((o) => window.removeEventListener(o, dokun));
      clearInterval(t);
    };
  }, [asama, kapat]);

  const girisYap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sifre || mesgul) return;
    setMesgul(true);
    setHata(null);
    setBilgi(null);
    try {
      const r = await ServisService.giris(sifre);
      if ("kilitKalanSn" in r) {
        setKilitSn(r.kilitKalanSn);
        setSifre("");
        setHata(`Servis şifresi çok kez yanlış girildi. Giriş ${Math.ceil(r.kilitKalanSn / 60)} dakika kilitli.`);
        return;
      }
      sonYenileme.current = Date.now();
      setAsama(r.sifreDegismeli ? "degistir" : "acik");
      if (!r.sifreDegismeli) setSifre("");
    } catch (err: any) {
      setSifre("");
      setHata(err?.message || "Giriş yapılamadı.");
    } finally {
      setMesgul(false);
    }
  };

  const degistir = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mesgul) return;
    if (yeni !== yeniTekrar) {
      setHata("Yeni şifreler aynı değil.");
      return;
    }
    setMesgul(true);
    setHata(null);
    try {
      await ServisService.sifreDegistir(sifre, yeni);
      setSifre("");
      setYeni("");
      setYeniTekrar("");
      setBilgi("Servis şifresi değiştirildi.");
      setAsama("acik");
    } catch (err: any) {
      setHata(err?.message || "Şifre değiştirilemedi.");
    } finally {
      setMesgul(false);
    }
  };

  const veritabani = durum?.veritabani || "-";

  return (
    <div className="w-100 pb-3">
      <div className="d-flex align-items-center justify-content-between border-bottom bg-white px-3 py-2 mb-3">
        <h5 className="mb-0 d-flex align-items-center gap-2">
          <IconTool size={20} />
          Servis İşlemleri
        </h5>
        {asama === "acik" && (
          <Button size="sm" variant="outline-secondary" onClick={() => kapat(null)}>
            <IconLogout size={16} className="me-1" />
            Servisten Çık
          </Button>
        )}
      </div>

      {asama === "yukleniyor" && (
        <div className="text-center py-5">
          <Spinner animation="border" />
        </div>
      )}

      {asama === "kapali" && (
        <Alert variant={hata ? "danger" : "warning"} className="mx-3">
          {hata ||
            (!durum?.etkin
              ? "Servis bu kurulumda kullanılamaz."
              : !durum.yonetici
                ? "Servis İşlemleri'ne yalnız firma yöneticisi girebilir."
                : "Servis şifresi tanımlı değil. Hizmet sağlayıcınızdan servis şifresi isteyin.")}
        </Alert>
      )}

      {(asama === "giris" || asama === "degistir") && (
        <div className="d-flex justify-content-center px-3">
          <Card className="shadow-sm" style={{ width: 420, maxWidth: "100%" }}>
            <Card.Body className="p-4">
              <div className="text-center mb-3">
                <IconLock size={36} className="text-danger mb-2" />
                <h6 className="mb-1">{asama === "giris" ? "Servis şifresi" : "Geçici şifreyi değiştirin"}</h6>
                <div className="small text-muted">
                  {durum?.firmaUnvan} · Veritabanı: <b>{veritabani}</b>
                </div>
              </div>
              {bilgi && <Alert variant="info" className="small py-2">{bilgi}</Alert>}
              {hata && <Alert variant="danger" className="small py-2">{hata}</Alert>}

              {asama === "giris" ? (
                <Form onSubmit={girisYap}>
                  <Form.Control
                    type="password"
                    autoFocus
                    autoComplete="off"
                    placeholder="Servis şifresi"
                    value={sifre}
                    onChange={(e) => setSifre(e.target.value)}
                    disabled={kilitSn > 0 || mesgul}
                  />
                  {kilitSn > 0 && (
                    <div className="small text-danger mt-2">
                      Giriş kilitli: {Math.floor(kilitSn / 60)}:{String(kilitSn % 60).padStart(2, "0")} sonra yeniden deneyin.
                    </div>
                  )}
                  <Button type="submit" className="w-100 mt-3" disabled={!sifre || kilitSn > 0 || mesgul}>
                    {mesgul && <Spinner animation="border" size="sm" className="me-1" />}
                    Giriş
                  </Button>
                </Form>
              ) : (
                <Form onSubmit={degistir}>
                  <div className="small text-muted mb-2">
                    Hizmet sağlayıcınızın verdiği geçici şifreyle girdiniz. Devam etmek için yeni bir servis şifresi belirleyin (en az 8
                    karakter, harf ve rakam). Bu şifre aynı müşteri numaralı bütün firma kayıtlarınızda geçer.
                  </div>
                  <Form.Control
                    type="password"
                    autoFocus
                    autoComplete="new-password"
                    placeholder="Yeni servis şifresi"
                    value={yeni}
                    onChange={(e) => setYeni(e.target.value)}
                    disabled={mesgul}
                  />
                  <Form.Control
                    type="password"
                    className="mt-2"
                    autoComplete="new-password"
                    placeholder="Yeni servis şifresi (tekrar)"
                    value={yeniTekrar}
                    onChange={(e) => setYeniTekrar(e.target.value)}
                    disabled={mesgul}
                  />
                  <Button type="submit" className="w-100 mt-3" disabled={!yeni || !yeniTekrar || mesgul}>
                    {mesgul && <Spinner animation="border" size="sm" className="me-1" />}
                    Şifreyi Değiştir
                  </Button>
                </Form>
              )}
            </Card.Body>
          </Card>
        </div>
      )}

      {asama === "acik" && (
        <div className="px-3">
          {bilgi && (
            <Alert variant="success" className="small py-2" dismissible onClose={() => setBilgi(null)}>
              {bilgi}
            </Alert>
          )}
          <Alert variant="warning" className="small py-2">
            Girilen veritabanı: <b>{veritabani}</b> ({durum?.firmaUnvan}). Buradaki işlemler yalnız bu veritabanında yapılır.{" "}
            {SERVIS_BOS_DAKIKA} dakika işlem yapılmazsa servis kapanır.
          </Alert>
          <ServisVeriSilme veritabani={veritabani} servisKapandi={(m) => kapat(m)} />
        </div>
      )}
    </div>
  );
};

export default ServisIslemleriPage;
