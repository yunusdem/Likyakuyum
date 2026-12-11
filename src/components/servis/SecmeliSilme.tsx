import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Badge, Button, Card, Col, Form, Modal, ProgressBar, Row, Spinner, Table } from "react-bootstrap";
import { IconAlertTriangle, IconCircleCheck, IconLock, IconSearch, IconTrash } from "@tabler/icons-react";

/**
 * Seçerek veri silme ekranı (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V1–V5, V10–V12, V20–V23). Firma tarafında Ayarlar › Servis,
 * admin panelinde Yedek & Silme aynı bileşeni kullanır; yalnız istekler (api) farklıdır.
 * Akış: tür + süzgeç → liste → seçim (sepet) → özet → "Evet, sil" → "Evet, {veritabanı} veritabanından sil" → ilerleme → sonuç.
 */

export type SilmeTur = string;

export interface SilmeTuru {
  tur: SilmeTur;
  ad: string;
  cariVar: boolean;
  /** Türde anlamlı süzgeçler: CARI, ISTATISTIK (dizayn tipi + istatistik kodu), TIP (alış / satış), VEZNE, IPTAL (V28) */
  suzgecler?: string[];
}

export interface SuzgecSecenekleri {
  istatistikler: { id: number; kod: string; ad: string; dizaynTipi: number }[];
  vezneler: { id: number; kod: string; ad: string }[];
}

export interface SilmeSatiri {
  id: number;
  tarih: string | null;
  no: string;
  cari: string;
  tutar: string;
  aciklama: string;
  kilit: string | null;
}

export interface SilmeOnDurumu {
  turler: SilmeTuru[];
  veritabani: string;
  engel: string | null;
  devir: { eskiYil: boolean; kilitli: boolean; yeniYil: number | null; hedefFirmaKodu: string | null };
  suren: SilmeIsDurumu | null;
  secenekler?: SuzgecSecenekleri;
}

export interface SilmeIsDurumu {
  silmeId: number;
  durum: "CALISIYOR" | "TAMAM" | "HATA";
  asama: "YEDEK" | "SILME" | "DEVIR" | "BITTI";
  toplam: number;
  islenen: number;
  veritabani: string;
  hata: string | null;
  sonuc: {
    turlar: { tur: SilmeTur; turAdi: string; secilen: number; silinen: number }[];
    cariyleSilinen: number;
    silinemeyenler: { tur: SilmeTur; turAdi: string; id: number; no: string; neden: string }[];
    devir: { yenilendi: boolean; hata: string | null } | null;
  } | null;
}

export interface SilmeSorgusu {
  tur: SilmeTur;
  baslangic?: string;
  bitis?: string;
  cariAra?: string;
  no?: string;
  /** "" = tümü */
  dizaynTipi?: string;
  istatistikId?: string;
  tip?: "" | "ALIS" | "SATIS";
  vezneId?: string;
  iptal?: "" | "IPTAL" | "IPTALSIZ";
}

export interface SilmeSecimGonder {
  tur: SilmeTur;
  idler: number[];
  nolar: Record<string, string>;
  bilgi: Record<string, { no: string; tarih: string | null; cari: string; tutar: string }>;
  /** Süzgece uyan tümü (V29): sunucu bu süzgece uyan kilitsiz bütün kayıtları ekler */
  suzgec?: Omit<SilmeSorgusu, "tur">;
}

export interface SecmeliSilmeApi {
  onDurum: () => Promise<SilmeOnDurumu>;
  liste: (q: SilmeSorgusu) => Promise<{ satirlar: SilmeSatiri[]; sinir: number; tasma: boolean }>;
  /** Süzgece uyan bütün kayıtların sayısı (V29) */
  tumu: (q: SilmeSorgusu) => Promise<{ adet: number; kilitli: number; tasma: boolean }>;
  cariOzeti: (cariId: number) => Promise<{ altKayitlar: { tur: SilmeTur; turAdi: string; satir: SilmeSatiri }[]; neden: string | null }>;
  sil: (g: { secim: SilmeSecimGonder[]; onayVeritabani: string }) => Promise<SilmeIsDurumu>;
  durum: (silmeId: number) => Promise<SilmeIsDurumu>;
}

interface Props {
  api: SecmeliSilmeApi;
  /** Silme bitince (geçmiş listesini yenilemek için) */
  bitti?: () => void;
  /** Sunucu hata verince (ör. servis oturumu düştü) */
  hataYakala?: (e: any) => boolean;
}

const tarihGoster = (t: string | null) => (t ? new Date(t).toLocaleDateString("tr-TR") : "");
const ayBasi = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
};
const bugun = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const ASAMA: Record<SilmeIsDurumu["asama"], string> = {
  YEDEK: "Silmeden önce tam yedek alınıyor",
  SILME: "Kayıtlar siliniyor",
  DEVIR: "Devir açılışları yenileniyor (Devri Yenile)",
  BITTI: "Bitti",
};

type Sepet = Map<SilmeTur, Map<number, SilmeSatiri>>;
/** Süzgece uyan tümü (tür başına bir süzgeç) */
type TumSecim = Map<SilmeTur, { sorgu: Omit<SilmeSorgusu, "tur">; adet: number; kilitli: number }>;

const DIZAYN_ADI: Record<string, string> = { "0": "0", "1": "1 – Gayri resmi", "2": "2", "3": "3" };
const sayi = (n: number) => n.toLocaleString("tr-TR");

/** Yalnız türde anlamlı ve dolu süzgeçler (başka türden kalan değer gönderilmez) */
const tureGoreSorgu = (t: SilmeTuru | undefined, q: Omit<SilmeSorgusu, "tur">): Omit<SilmeSorgusu, "tur"> => {
  const s = new Set(t?.suzgecler ?? (t?.cariVar ? ["CARI"] : []));
  const r: Omit<SilmeSorgusu, "tur"> = {};
  if (t?.tur !== "CARI_KART") {
    if (q.baslangic) r.baslangic = q.baslangic;
    if (q.bitis) r.bitis = q.bitis;
    if (q.no) r.no = q.no;
  }
  if (s.has("CARI") && q.cariAra) r.cariAra = q.cariAra;
  if (s.has("ISTATISTIK") && q.dizaynTipi) r.dizaynTipi = q.dizaynTipi;
  if (s.has("ISTATISTIK") && q.istatistikId) r.istatistikId = q.istatistikId;
  if (s.has("TIP") && q.tip) r.tip = q.tip;
  if (s.has("VEZNE") && q.vezneId) r.vezneId = q.vezneId;
  if (s.has("IPTAL") && q.iptal) r.iptal = q.iptal;
  return r;
};

const SecmeliSilme: React.FC<Props> = ({ api, bitti, hataYakala }) => {
  const [on, setOn] = useState<SilmeOnDurumu | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [tur, setTur] = useState<SilmeTur>("");
  const [sorgu, setSorgu] = useState<Omit<SilmeSorgusu, "tur">>({ baslangic: ayBasi(), bitis: bugun(), cariAra: "", no: "" });
  const [satirlar, setSatirlar] = useState<SilmeSatiri[] | null>(null);
  const [tasma, setTasma] = useState(false);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [sepet, setSepet] = useState<Sepet>(new Map());
  const [tumSecim, setTumSecim] = useState<TumSecim>(new Map());
  /** Son listelemenin süzgeci ("süzgece uyan tümü" bununla sayılır) */
  const [sonSorgu, setSonSorgu] = useState<Omit<SilmeSorgusu, "tur"> | null>(null);
  const [tumSayiliyor, setTumSayiliyor] = useState(false);
  const [onay, setOnay] = useState<0 | 1 | 2>(0);
  const [cariOzet, setCariOzet] = useState<Record<number, { adet: number; neden: string | null }>>({});
  const [is, setIs] = useState<SilmeIsDurumu | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const izleyici = useRef<number | null>(null);

  const yakala = useCallback(
    (e: any) => {
      if (hataYakala?.(e)) return;
      setHata(e?.message || "İşlem yapılamadı.");
    },
    [hataYakala]
  );

  const yukleOn = useCallback(async () => {
    try {
      const d = await api.onDurum();
      setOn(d);
      setTur((t) => t || d.turler[0]?.tur || "");
      if (d.suren) setIs(d.suren);
    } catch (e) {
      yakala(e);
    }
  }, [api, yakala]);

  useEffect(() => {
    void yukleOn();
  }, [yukleOn]);

  // Süren işi izle
  useEffect(() => {
    if (!is || is.durum !== "CALISIYOR") return;
    izleyici.current = window.setInterval(async () => {
      try {
        const d = await api.durum(is.silmeId);
        setIs(d);
        if (d.durum !== "CALISIYOR") {
          setSepet(new Map());
          setTumSecim(new Map());
          setSatirlar(null);
          bitti?.();
        }
      } catch {
        /* geçici ağ hatası: sonraki turda */
      }
    }, 1500);
    return () => {
      if (izleyici.current) window.clearInterval(izleyici.current);
    };
  }, [is?.silmeId, is?.durum]); // eslint-disable-line react-hooks/exhaustive-deps

  const turAdi = useCallback((t: SilmeTur) => on?.turler.find((x) => x.tur === t)?.ad || t, [on]);
  const seciliTur = on?.turler.find((x) => x.tur === tur);
  const turSuzgeci = useMemo(() => new Set(seciliTur?.suzgecler ?? (seciliTur?.cariVar ? ["CARI"] : [])), [seciliTur]);
  const istatistikler = on?.secenekler?.istatistikler ?? [];
  const vezneler = on?.secenekler?.vezneler ?? [];

  /** Süzgecin okunur hâli (özet ve sepet) */
  const suzgecYazisi = useCallback(
    (q: Omit<SilmeSorgusu, "tur">): string => {
      const p: string[] = [];
      const tr = (d?: string) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString("tr-TR") : "");
      if (q.baslangic || q.bitis) p.push(`${tr(q.baslangic) || "…"} – ${tr(q.bitis) || "…"}`);
      if (q.cariAra) p.push(`cari "${q.cariAra}"`);
      if (q.no) p.push(`no "${q.no}"`);
      if (q.dizaynTipi) p.push(`dizayn tipi ${DIZAYN_ADI[q.dizaynTipi] ?? q.dizaynTipi}`);
      if (q.istatistikId) {
        const i = istatistikler.find((x) => String(x.id) === q.istatistikId);
        p.push(`istatistik ${i ? `${i.kod} ${i.ad}`.trim() : q.istatistikId}`);
      }
      if (q.tip) p.push(q.tip === "SATIS" ? "satış" : "alış");
      if (q.vezneId) {
        const v = vezneler.find((x) => String(x.id) === q.vezneId);
        p.push(`vezne ${v ? `${v.kod} ${v.ad}`.trim() : q.vezneId}`);
      }
      if (q.iptal) p.push(q.iptal === "IPTAL" ? "yalnız iptal edilmiş" : "iptal edilmemiş");
      return p.join(", ") || "süzgeçsiz";
    },
    [istatistikler, vezneler]
  );

  const listele = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!tur) return;
    setYukleniyor(true);
    setHata(null);
    try {
      const q = tureGoreSorgu(seciliTur, sorgu);
      const r = await api.liste({ tur, ...q });
      setSatirlar(r.satirlar);
      setTasma(r.tasma);
      setSonSorgu(q);
    } catch (err) {
      yakala(err);
    } finally {
      setYukleniyor(false);
    }
  };

  const turSepeti = sepet.get(tur) ?? new Map<number, SilmeSatiri>();
  const secilebilir = (satirlar || []).filter((s) => !s.kilit);
  const hepsiSecili = secilebilir.length > 0 && secilebilir.every((s) => turSepeti.has(s.id));

  const degistir = (s: SilmeSatiri, ekle: boolean) => {
    setSepet((eski) => {
      const yeni = new Map(eski);
      const m = new Map(yeni.get(tur) ?? []);
      if (ekle) m.set(s.id, s);
      else m.delete(s.id);
      if (m.size) yeni.set(tur, m);
      else yeni.delete(tur);
      return yeni;
    });
  };

  const hepsini = (ekle: boolean) => {
    setSepet((eski) => {
      const yeni = new Map(eski);
      const m = new Map(yeni.get(tur) ?? []);
      for (const s of secilebilir) {
        if (ekle) m.set(s.id, s);
        else m.delete(s.id);
      }
      if (m.size) yeni.set(tur, m);
      else yeni.delete(tur);
      return yeni;
    });
  };

  /** Süzgece uyan tümünü sepete ekle (V29): sunucu sayar, silmede yeniden bulur */
  const tumunuSec = async () => {
    if (!tur || !sonSorgu) return;
    setTumSayiliyor(true);
    setHata(null);
    try {
      const r = await api.tumu({ tur, ...sonSorgu });
      if (!r.adet) {
        setHata("Süzgece uyan silinebilir kayıt yok.");
        return;
      }
      setTumSecim((eski) => new Map(eski).set(tur, { sorgu: sonSorgu, adet: r.adet, kilitli: r.kilitli }));
      if (r.tasma) setHata(`Süzgece uyan kayıt çok (${sayi(r.adet + r.kilitli)}+); bir silmede en çok bu kadarı alınır, kalanı için yeniden silin.`);
    } catch (e) {
      yakala(e);
    } finally {
      setTumSayiliyor(false);
    }
  };

  const turlerSirali = useMemo(() => {
    const t = new Set<SilmeTur>([...sepet.keys(), ...tumSecim.keys()]);
    return (on?.turler ?? []).map((x) => x.tur).filter((x) => t.has(x));
  }, [sepet, tumSecim, on]);
  const turAdedi = (t: SilmeTur) => (sepet.get(t)?.size ?? 0) + (tumSecim.get(t)?.adet ?? 0);
  // Süzgece uyan tümü tek tek seçilenleri de kapsayabilir: üst sınır olarak gösterilir, sunucu tekrarları ayıklar
  const toplam = useMemo(() => turlerSirali.reduce((a, t) => a + turAdedi(t), 0), [turlerSirali, sepet, tumSecim]); // eslint-disable-line react-hooks/exhaustive-deps
  const tumVar = tumSecim.size > 0;

  // Özet açılınca: seçilen carilerin kartla birlikte silinecek kayıtları ve engelleri
  const ozetAc = async () => {
    setOnay(1);
    const cariler = [...(sepet.get("CARI_KART")?.keys() ?? [])].filter((id) => !cariOzet[id]);
    for (const id of cariler.slice(0, 50)) {
      try {
        const o = await api.cariOzeti(id);
        setCariOzet((x) => ({ ...x, [id]: { adet: o.altKayitlar.length, neden: o.neden } }));
      } catch (e) {
        yakala(e);
        return;
      }
    }
  };

  const sil = async () => {
    if (!on) return;
    setMesgul(true);
    setHata(null);
    try {
      const secim: SilmeSecimGonder[] = turlerSirali.map((t) => {
        const m = sepet.get(t) ?? new Map<number, SilmeSatiri>();
        const tum = tumSecim.get(t);
        return {
          tur: t,
          idler: [...m.keys()],
          nolar: Object.fromEntries([...m.values()].map((s) => [String(s.id), s.no])),
          bilgi: Object.fromEntries([...m.values()].map((s) => [String(s.id), { no: s.no, tarih: s.tarih, cari: s.cari, tutar: s.tutar }])),
          ...(tum ? { suzgec: tum.sorgu } : {}),
        };
      });
      const d = await api.sil({ secim, onayVeritabani: on.veritabani });
      setIs(d);
      setOnay(0);
    } catch (e) {
      setOnay(0);
      yakala(e);
    } finally {
      setMesgul(false);
    }
  };

  if (!on) {
    return hata ? <Alert variant="danger">{hata}</Alert> : <div className="text-muted small"><Spinner size="sm" animation="border" /> Yükleniyor…</div>;
  }

  // ── Süren / biten iş ──
  if (is) {
    const oran = is.toplam > 0 ? Math.round((is.islenen / is.toplam) * 100) : 0;
    const s = is.sonuc;
    return (
      <Card className="border">
        <Card.Body>
          {is.durum === "CALISIYOR" ? (
            <>
              <div className="d-flex align-items-center gap-2 mb-2">
                <Spinner size="sm" animation="border" />
                <b>{ASAMA[is.asama]}</b>
                {is.asama === "SILME" && <span className="text-muted small">{is.islenen} / {is.toplam}</span>}
              </div>
              <ProgressBar now={is.asama === "SILME" ? oran : 100} animated striped={is.asama !== "SILME"} />
              <div className="small text-muted mt-2">
                <b>{is.veritabani}</b> veritabanında silme sürüyor; firmanın açık ekranlarında uyarı görünüyor ve kayıt yapılamıyor.
              </div>
            </>
          ) : (
            <>
              <div className="d-flex align-items-center gap-2 mb-2">
                {is.durum === "TAMAM" ? <IconCircleCheck className="text-success" /> : <IconAlertTriangle className="text-danger" />}
                <b>{is.durum === "TAMAM" ? "Silme tamamlandı" : "Silme yarıda kaldı"}</b>
                <span className="text-muted small">silme no {is.silmeId} · {is.veritabani}</span>
              </div>
              {is.hata && <Alert variant="danger" className="small py-2">{is.hata}</Alert>}
              {s && (
                <>
                  <Table size="sm" className="small mb-2">
                    <thead>
                      <tr><th>Tür</th><th className="text-end">Seçilen</th><th className="text-end">Silinen</th></tr>
                    </thead>
                    <tbody>
                      {s.turlar.map((t) => (
                        <tr key={t.tur}><td>{t.turAdi}</td><td className="text-end">{t.secilen}</td><td className="text-end">{t.silinen}</td></tr>
                      ))}
                    </tbody>
                  </Table>
                  {s.cariyleSilinen > 0 && <div className="small mb-2">Carilerle birlikte silinen fiş / hareket: <b>{s.cariyleSilinen}</b></div>}
                  {s.devir && (
                    <Alert variant={s.devir.yenilendi ? "success" : "warning"} className="small py-2">
                      {s.devir.yenilendi ? "Yeni yılın devir açılışları yenilendi." : `Devri Yenile yapılamadı: ${s.devir.hata} (bildirim gönderildi)`}
                    </Alert>
                  )}
                  {s.silinemeyenler.length > 0 && (
                    <>
                      <div className="small fw-semibold text-danger mb-1">Silinemeyenler ({s.silinemeyenler.length})</div>
                      <Table size="sm" bordered className="small">
                        <thead><tr><th>Tür</th><th>No</th><th>Neden</th></tr></thead>
                        <tbody>
                          {s.silinemeyenler.map((x) => (
                            <tr key={`${x.tur}:${x.id}`}><td>{x.turAdi}</td><td>{x.no}</td><td>{x.neden}</td></tr>
                          ))}
                        </tbody>
                      </Table>
                    </>
                  )}
                </>
              )}
              <Button size="sm" onClick={() => { setIs(null); void yukleOn(); }}>Tamam</Button>
            </>
          )}
        </Card.Body>
      </Card>
    );
  }

  const kilitli = !!on.engel;

  return (
    <Card className="border">
      <Card.Body>
        <Alert variant="warning" className="small py-2 mb-3">
          <IconAlertTriangle size={16} className="me-1" />
          Silme <b>{on.veritabani}</b> veritabanında yapılır. Her silmeden önce tam yedek alınır (30 gün saklanır). GİB'e gönderilmiş belgeler
          silinemez; numaratör değişmez, sıradaki numara kaldığı yerden devam eder.
        </Alert>
        {on.devir.eskiYil && (
          <Alert variant={on.devir.kilitli ? "secondary" : "info"} className="small py-2">
            <IconLock size={16} className="me-1" />
            Bu veritabanının {on.devir.yeniYil} yılına devri yapılmış ({on.devir.hedefFirmaKodu}).{" "}
            {on.devir.kilitli
              ? "Devredilmiş geçmişte silme kilitli; açılması için Likya destek ekibine başvurun."
              : "Silme açık; silmeden sonra yeni yılın devir açılışları kendiliğinden yenilenir (Devri Yenile)."}
          </Alert>
        )}
        {on.engel && !on.devir.kilitli && <Alert variant="danger" className="small py-2">{on.engel}</Alert>}
        {hata && <Alert variant="danger" className="small py-2" dismissible onClose={() => setHata(null)}>{hata}</Alert>}

        <Form onSubmit={listele}>
          <Row className="g-2 align-items-end">
            <Col md={3}>
              <Form.Label className="small mb-1">Kayıt türü</Form.Label>
              <Form.Select size="sm" value={tur} disabled={kilitli} onChange={(e) => { setTur(e.target.value); setSatirlar(null); setTasma(false); }}>
                {on.turler.map((t) => (
                  <option key={t.tur} value={t.tur}>
                    {t.ad}
                    {tumSecim.has(t.tur) ? " (süzgece uyan tümü)" : sepet.get(t.tur)?.size ? ` (${sepet.get(t.tur)!.size} seçili)` : ""}
                  </option>
                ))}
              </Form.Select>
            </Col>
            {tur !== "CARI_KART" && (
              <>
                <Col md={2}>
                  <Form.Label className="small mb-1">Başlangıç</Form.Label>
                  <Form.Control size="sm" type="date" value={sorgu.baslangic || ""} onChange={(e) => setSorgu({ ...sorgu, baslangic: e.target.value })} />
                </Col>
                <Col md={2}>
                  <Form.Label className="small mb-1">Bitiş</Form.Label>
                  <Form.Control size="sm" type="date" value={sorgu.bitis || ""} onChange={(e) => setSorgu({ ...sorgu, bitis: e.target.value })} />
                </Col>
              </>
            )}
            {seciliTur?.cariVar && (
              <Col md={2}>
                <Form.Label className="small mb-1">Cari (kod / ad)</Form.Label>
                <Form.Control size="sm" value={sorgu.cariAra || ""} onChange={(e) => setSorgu({ ...sorgu, cariAra: e.target.value })} />
              </Col>
            )}
            {tur !== "CARI_KART" && (
              <Col md={2}>
                <Form.Label className="small mb-1">Fiş / belge no</Form.Label>
                <Form.Control size="sm" value={sorgu.no || ""} onChange={(e) => setSorgu({ ...sorgu, no: e.target.value })} />
              </Col>
            )}
            {turSuzgeci.has("ISTATISTIK") && (
              <>
                <Col md={2}>
                  <Form.Label className="small mb-1">Fiş dizayn tipi</Form.Label>
                  <Form.Select size="sm" value={sorgu.dizaynTipi || ""} onChange={(e) => setSorgu({ ...sorgu, dizaynTipi: e.target.value })}>
                    <option value="">Tümü</option>
                    {Object.entries(DIZAYN_ADI).map(([v, ad]) => (
                      <option key={v} value={v}>{ad}</option>
                    ))}
                  </Form.Select>
                </Col>
                <Col md={3}>
                  <Form.Label className="small mb-1">İstatistik kodu</Form.Label>
                  <Form.Select size="sm" value={sorgu.istatistikId || ""} onChange={(e) => setSorgu({ ...sorgu, istatistikId: e.target.value })}>
                    <option value="">Tümü</option>
                    {istatistikler.map((i) => (
                      <option key={i.id} value={String(i.id)}>
                        {`${i.kod} ${i.ad}`.trim()} (dizayn {i.dizaynTipi})
                      </option>
                    ))}
                  </Form.Select>
                </Col>
              </>
            )}
            {turSuzgeci.has("TIP") && (
              <Col md={2}>
                <Form.Label className="small mb-1">Alış / Satış</Form.Label>
                <Form.Select size="sm" value={sorgu.tip || ""} onChange={(e) => setSorgu({ ...sorgu, tip: e.target.value as SilmeSorgusu["tip"] })}>
                  <option value="">Tümü</option>
                  <option value="ALIS">Alış</option>
                  <option value="SATIS">Satış</option>
                </Form.Select>
              </Col>
            )}
            {turSuzgeci.has("VEZNE") && (
              <Col md={2}>
                <Form.Label className="small mb-1">Vezne</Form.Label>
                <Form.Select size="sm" value={sorgu.vezneId || ""} onChange={(e) => setSorgu({ ...sorgu, vezneId: e.target.value })}>
                  <option value="">Tümü</option>
                  {vezneler.map((v) => (
                    <option key={v.id} value={String(v.id)}>{`${v.kod} ${v.ad}`.trim()}</option>
                  ))}
                </Form.Select>
              </Col>
            )}
            {turSuzgeci.has("IPTAL") && (
              <Col md={2}>
                <Form.Label className="small mb-1">İptal</Form.Label>
                <Form.Select size="sm" value={sorgu.iptal || ""} onChange={(e) => setSorgu({ ...sorgu, iptal: e.target.value as SilmeSorgusu["iptal"] })}>
                  <option value="">Tümü</option>
                  <option value="IPTAL">Yalnız iptal edilmiş</option>
                  <option value="IPTALSIZ">İptal edilmemiş</option>
                </Form.Select>
              </Col>
            )}
            <Col md="auto">
              <Button size="sm" type="submit" disabled={kilitli || yukleniyor || !tur}>
                {yukleniyor ? <Spinner size="sm" animation="border" /> : <IconSearch size={16} />} Listele
              </Button>
            </Col>
          </Row>
        </Form>

        {satirlar && (
          <div className="mt-3">
            {tasma && (
              <Alert variant="info" className="small py-2 d-flex align-items-center gap-2 flex-wrap">
                <span>
                  İlk {sayi(satirlar.length)} kayıt gösteriliyor. Süzgeci daraltın ya da listelenmeyenler dahil süzgece uyan bütün kilitsiz kayıtları seçin.
                </span>
                <Button size="sm" variant="outline-danger" className="ms-auto" disabled={kilitli || tumSayiliyor || !sonSorgu} onClick={() => void tumunuSec()}>
                  {tumSayiliyor && <Spinner size="sm" animation="border" className="me-1" />}Süzgece uyan tümünü seç
                </Button>
              </Alert>
            )}
            {satirlar.length === 0 ? (
              <div className="small text-muted">Kayıt yok.</div>
            ) : (
              <div style={{ maxHeight: 420, overflowY: "auto" }}>
                <Table size="sm" hover className="small mb-0">
                  <thead className="sticky-top bg-body">
                    <tr>
                      <th style={{ width: 32 }}>
                        <Form.Check checked={hepsiSecili} disabled={!secilebilir.length} onChange={(e) => hepsini(e.target.checked)} aria-label="Hepsini seç" />
                      </th>
                      {tur !== "CARI_KART" && <th>Tarih</th>}
                      <th>No</th>
                      <th>{tur === "KASA" ? "Hesap" : tur === "VEZNE_TRANSFER" ? "Vezne" : "Cari"}</th>
                      <th className="text-end">Tutar</th>
                      <th>Açıklama</th>
                    </tr>
                  </thead>
                  <tbody>
                    {satirlar.map((s) => (
                      <tr key={s.id} className={s.kilit ? "text-muted" : ""} style={s.kilit ? { background: "var(--bs-tertiary-bg)" } : undefined}>
                        <td>
                          {s.kilit ? (
                            <span title={s.kilit}><IconLock size={14} /></span>
                          ) : (
                            <Form.Check checked={turSepeti.has(s.id)} onChange={(e) => degistir(s, e.target.checked)} aria-label="Seç" />
                          )}
                        </td>
                        {tur !== "CARI_KART" && <td className="text-nowrap">{tarihGoster(s.tarih)}</td>}
                        <td>{s.no}</td>
                        <td>{s.cari}</td>
                        <td className="text-end text-nowrap">{s.tutar}</td>
                        <td>
                          {s.aciklama}
                          {s.kilit && <div className="text-danger">{s.kilit}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            )}
          </div>
        )}

        <div className="d-flex align-items-center gap-2 mt-3 flex-wrap">
          {turlerSirali.map((t) => (
            <Badge key={t} bg="light" text="dark" className="border" title={tumSecim.get(t) ? suzgecYazisi(tumSecim.get(t)!.sorgu) : undefined}>
              {turAdi(t)}: {tumSecim.get(t) ? `süzgece uyan tümü ${sayi(tumSecim.get(t)!.adet)}${sepet.get(t)?.size ? ` + ${sepet.get(t)!.size} seçili` : ""}` : sayi(turAdedi(t))}
            </Badge>
          ))}
          <Button variant="danger" size="sm" className="ms-auto" disabled={!toplam || kilitli} onClick={() => void ozetAc()}>
            <IconTrash size={16} /> Seçilenleri sil ({sayi(toplam)})
          </Button>
          {toplam > 0 && (
            <Button variant="outline-secondary" size="sm" onClick={() => { setSepet(new Map()); setTumSecim(new Map()); }}>Seçimi temizle</Button>
          )}
        </div>
      </Card.Body>

      <Modal show={onay > 0} onHide={() => !mesgul && setOnay(0)} centered>
        <Modal.Header closeButton={!mesgul}>
          <Modal.Title className="fs-6">{onay === 1 ? "Silinecekler" : "Son onay"}</Modal.Title>
        </Modal.Header>
        <Modal.Body className="small">
          {onay === 1 ? (
            <>
              <Table size="sm" className="mb-2">
                <tbody>
                  {turlerSirali.map((t) => {
                    const tum = tumSecim.get(t);
                    return (
                      <tr key={t}>
                        <td>
                          {turAdi(t)}
                          {tum && (
                            <div className="text-muted">
                              Süzgece uyan tümü ({suzgecYazisi(tum.sorgu)}){tum.kilitli ? `; ${sayi(tum.kilitli)} kilitli kayıt silinmez` : ""}
                              {sepet.get(t)?.size ? `; ayrıca ${sayi(sepet.get(t)!.size)} tek tek seçili` : ""}
                            </div>
                          )}
                        </td>
                        <td className="text-end fw-semibold">{tum ? `en çok ${sayi(turAdedi(t))}` : sayi(turAdedi(t))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
              {tumSecim.has("CARI_KART") && (
                <div className="mb-2 text-muted">Süzgece uyan cari kartların her biri gönderilmemiş fişleri ve hareketleriyle birlikte silinir; silinemeyenler sonunda nedeniyle listelenir.</div>
              )}
              {sepet.get("CARI_KART")?.size ? (
                <div className="mb-2">
                  <div className="fw-semibold mb-1">Cari kartlar</div>
                  {[...sepet.get("CARI_KART")!.values()].map((c) => {
                    const o = cariOzet[c.id];
                    return (
                      <div key={c.id}>
                        {c.no} {c.cari}:{" "}
                        {!o ? <Spinner size="sm" animation="border" /> : o.neden ? <span className="text-danger">silinmeyecek — {o.neden}</span> : <span>{o.adet} fiş / hareketiyle birlikte silinecek</span>}
                      </div>
                    );
                  })}
                </div>
              ) : null}
              <div>
                Silmeden önce <b>{on.veritabani}</b> veritabanının tam yedeği alınır. Silme sürerken firmanın açık ekranlarında uyarı çıkar, kayıt
                yapılamaz. Silinemeyen kayıtlar sonunda nedeniyle listelenir.
              </div>
            </>
          ) : (
            <div className="text-danger">
              <IconAlertTriangle size={18} className="me-1" />
              {tumVar ? "En çok " : ""}<b>{sayi(toplam)}</b> kayıt <b>{on.veritabani}</b> veritabanından silinecek. Bu işlem yalnız yedekten geri yüklenerek geri
              alınabilir.
            </div>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" size="sm" disabled={mesgul} onClick={() => setOnay(0)}>Vazgeç</Button>
          {onay === 1 ? (
            <Button variant="danger" size="sm" onClick={() => setOnay(2)}>Evet, sil</Button>
          ) : (
            <Button variant="danger" size="sm" disabled={mesgul} onClick={() => void sil()}>
              {mesgul && <Spinner size="sm" animation="border" className="me-1" />}Evet, {on.veritabani} veritabanından sil
            </Button>
          )}
        </Modal.Footer>
      </Modal>
    </Card>
  );
};

export default SecmeliSilme;
