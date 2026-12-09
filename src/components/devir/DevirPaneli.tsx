import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Accordion, Alert, Badge, Button, Card, Col, Form, Modal, ProgressBar, Row, Spinner, Tab, Table, Tabs } from "react-bootstrap";
import {
  MALIYET_ADI,
  NUMARATOR_ADI,
  TICARI_ADI,
  type DevirApi,
  type DevirDurumu,
  type DevirHaric,
  type DevirIsi,
  type DevirIstegi,
  type DevirKaydi,
  type DevirRaporu,
  type FirmaKalemleri,
  type MaliyetYontemi,
  type NumaratorYontemi,
  type TicariMaliyet,
} from "./devirTipleri";
import { devirBandiniYenile } from "./devirBandiOlayi";

/**
 * Yıl sonu devri paneli (docs/DEVIR_YOL_HARITASI.md): firma tarafında Firma Tanımları › Devir (Sistem Yöneticisi), adminde Firma
 * detay › Devir. Kalem kalem seçim (K9, K20–K22), maliyet / numaratör / ticari maliyet seçimi (K12, K14, K26), ilerleme, devir raporu
 * (K27), Devri Yenile (K24) ve Devri Geri Al (K3, K25). Admin yeni veritabanı adını ve firma kodunu değiştirebilir (K1).
 */

// ------------------------------------------------------------------ yardımcılar

const sayi = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 4 });
const gunYaz = (g?: string | null) => (g ? g.slice(0, 10).split("-").reverse().join(".") : "-");
/** Merkezdeki devir zamanları UTC tutulur; yerel saatle gösterilir */
const zamanYaz = (z?: string | null) => (z ? new Date(z).toLocaleString("tr-TR") : "-");
const hataMetni = (e: any) => String(e?.message || e || "Bilinmeyen hata");

type Kategori = "vezne" | "cariBakiye" | "emanet" | "hesap" | "banka" | "pos" | "stokBakiye" | "urun" | "cariKart" | "stokKart";
const SAYISAL: Kategori[] = ["banka", "pos", "stokBakiye", "cariKart", "stokKart"];
type Secim = Record<Kategori, Set<string>>;
const bosSecim = (): Secim => ({
  vezne: new Set(), cariBakiye: new Set(), emanet: new Set(), hesap: new Set(), banka: new Set(), pos: new Set(),
  stokBakiye: new Set(), urun: new Set(), cariKart: new Set(), stokKart: new Set(),
});
const harictenSecim = (h?: DevirHaric | null): Secim => {
  const s = bosSecim();
  if (!h) return s;
  for (const k of Object.keys(s) as Kategori[]) for (const v of ((h as any)[k] || []) as (string | number)[]) s[k].add(String(v));
  return s;
};
const secimdenHaric = (s: Secim): DevirHaric => {
  const h: any = {};
  for (const k of Object.keys(s) as Kategori[]) if (s[k].size) h[k] = [...s[k]].map((v) => (SAYISAL.includes(k) ? Number(v) : v));
  return h;
};

interface Satir {
  anahtar: string;
  kod: string;
  ad: string;
  ek?: string;
  deger?: number | null;
  birim?: string;
  aktif?: boolean;
  bakiyeli?: boolean;
  kilit?: string | null;
}

/** Bir kategorinin listesi: arama, süzgeçler (K20), toplu seç / çıkar, kilitli satırlar (K21) */
const KalemListesi: React.FC<{
  satirlar: Satir[];
  haric: Set<string>;
  degistir: (anahtarlar: string[], cikar: boolean) => void;
  bakiyeSuzgeci?: boolean;
  pasifDugmesi?: boolean;
  degerBasligi?: string;
}> = ({ satirlar, haric, degistir, bakiyeSuzgeci, pasifDugmesi, degerBasligi = "Bakiye" }) => {
  const [ara, setAra] = useState("");
  const [yalnizBakiyeli, setYalnizBakiyeli] = useState(false);
  const GOSTER = 300;
  const suzulen = useMemo(() => {
    const a = ara.trim().toLocaleUpperCase("tr-TR");
    return satirlar.filter(
      (s) => (!a || `${s.kod} ${s.ad} ${s.ek || ""}`.toLocaleUpperCase("tr-TR").includes(a)) && (!yalnizBakiyeli || s.bakiyeli)
    );
  }, [satirlar, ara, yalnizBakiyeli]);
  const acik = suzulen.filter((s) => !s.kilit).map((s) => s.anahtar);
  const pasifler = satirlar.filter((s) => s.aktif === false && !s.kilit).map((s) => s.anahtar);
  const degerVar = satirlar.some((s) => s.deger !== undefined && s.deger !== null);
  return (
    <div>
      <div className="d-flex flex-wrap gap-2 align-items-center mb-2">
        <Form.Control size="sm" placeholder="Ara (kod, ad)" value={ara} onChange={(e) => setAra(e.target.value)} style={{ maxWidth: 220 }} />
        {bakiyeSuzgeci && (
          <Form.Check type="switch" id={`bk-${satirlar.length}-${degerBasligi}`} label="Yalnız bakiyesi olanlar" checked={yalnizBakiyeli} onChange={(e) => setYalnizBakiyeli(e.target.checked)} className="small" />
        )}
        <div className="ms-auto d-flex gap-1">
          <Button size="sm" variant="outline-secondary" disabled={!acik.length} onClick={() => degistir(acik, false)}>
            Görünenleri seç
          </Button>
          <Button size="sm" variant="outline-secondary" disabled={!acik.length} onClick={() => degistir(acik, true)}>
            Görünenleri çıkar
          </Button>
          {pasifDugmesi && (
            <Button size="sm" variant="outline-warning" disabled={!pasifler.length} onClick={() => degistir(pasifler, true)} title="Pasif ve kilitli olmayan kartları çıkarır">
              Pasifleri çıkar ({pasifler.length})
            </Button>
          )}
        </div>
      </div>
      <div style={{ maxHeight: 320, overflowY: "auto" }} className="border rounded">
        <Table size="sm" hover className="mb-0 small align-middle">
          <thead className="table-light" style={{ position: "sticky", top: 0, zIndex: 1 }}>
            <tr>
              <th style={{ width: 32 }} />
              <th>Kod</th>
              <th>Ad</th>
              {degerVar && <th className="text-end">{degerBasligi}</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {suzulen.slice(0, GOSTER).map((s) => {
              const cikti = haric.has(s.anahtar);
              return (
                <tr key={s.anahtar} className={cikti ? "text-muted" : ""}>
                  <td>
                    <Form.Check
                      type="checkbox"
                      checked={!cikti}
                      disabled={!!s.kilit}
                      title={s.kilit || undefined}
                      onChange={(e) => degistir([s.anahtar], !e.target.checked)}
                      aria-label={`${s.kod} ${s.ad}`}
                    />
                  </td>
                  <td className="text-nowrap">{s.kod}</td>
                  <td>
                    {s.ad}
                    {s.ek && <span className="text-muted"> · {s.ek}</span>}
                    {s.aktif === false && <Badge bg="secondary" className="ms-1">pasif</Badge>}
                  </td>
                  {degerVar && (
                    <td className="text-end text-nowrap">
                      {s.deger !== undefined && s.deger !== null ? `${sayi(s.deger)} ${s.birim || ""}` : ""}
                    </td>
                  )}
                  <td className="text-nowrap">
                    {s.kilit && <Badge bg="light" text="dark" title={s.kilit}>kilitli</Badge>}
                    {cikti && s.bakiyeli && <Badge bg="danger">devretmeyecek</Badge>}
                  </td>
                </tr>
              );
            })}
            {!suzulen.length && (
              <tr>
                <td colSpan={5} className="text-center text-muted py-2">Kayıt yok.</td>
              </tr>
            )}
          </tbody>
        </Table>
      </div>
      {suzulen.length > GOSTER && <div className="small text-muted mt-1">İlk {GOSTER} satır gösteriliyor ({suzulen.length}); aramayla daraltın. Toplu düğmeler görünen bütün satırlara uygulanır.</div>}
    </div>
  );
};

// ------------------------------------------------------------------ rapor

const raporHtml = (r: DevirRaporu): string => {
  const e = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const kat = r.kategoriler
    .map(
      (k) => `<tr><td>${e(k.ad)}</td><td class="s">${k.satirSayisi}</td><td>${k.toplamlar.map((t) => `${e(t.para)}: ${sayi(t.kapanis)} → ${sayi(t.acilis)}`).join("<br>")}</td><td class="s">${k.farkliSatir}</td></tr>`
    )
    .join("");
  const farklar = r.kategoriler.flatMap((k) => k.farklar.map((f) => `<tr><td>${e(k.ad)}</td><td>${e(f.ad)}</td><td>${e(f.para)}</td><td class="s">${sayi(f.kapanis)}</td><td class="s">${sayi(f.acilis)}</td><td class="s">${sayi(f.fark)}</td></tr>`)).join("");
  const dev = Object.entries(r.devretmeyen || {}).filter(([, n]) => n).map(([k, n]) => `${e(k)}: ${n}`).join(", ");
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>Devir Raporu ${e(r.firmaKodu)}</title>
<style>body{font:12px Arial,sans-serif;margin:16px}table{border-collapse:collapse;width:100%;margin:8px 0}td,th{border:1px solid #999;padding:3px 6px;text-align:left;vertical-align:top}.s{text-align:right}h2{margin:0 0 4px}</style></head><body>
<h2>Yıl Sonu Devir Raporu — ${e(r.firmaKodu)}</h2>
<div>${e(r.eskiDb)} → ${e(r.yeniDb)} · Kesim: ${gunYaz(r.kesim)} · Oluşturma: ${zamanYaz(r.olusturma)} · Sonuç: <b>${r.farkVar ? "FARK VAR" : "Fark yok (eski kapanış = yeni açılış)"}</b></div>
<table><thead><tr><th>Kalem</th><th class="s">Satır</th><th>Kapanış → Açılış</th><th class="s">Farklı</th></tr></thead><tbody>${kat}</tbody></table>
${farklar ? `<h3>Farklar</h3><table><thead><tr><th>Kalem</th><th>Ad</th><th>Para</th><th class="s">Kapanış</th><th class="s">Açılış</th><th class="s">Fark</th></tr></thead><tbody>${farklar}</tbody></table>` : ""}
${dev ? `<div>Devretmeyen (seçimden çıkarılan) bakiye satırları: ${dev}</div>` : ""}
${r.notlar?.length ? `<h3>Notlar</h3><ul>${r.notlar.map((n) => `<li>${e(n)}</li>`).join("")}</ul>` : ""}
</body></html>`;
};

const raporYazdir = (r: DevirRaporu) => {
  const w = window.open("", "_blank", "width=900,height=700");
  if (!w) return;
  w.document.write(raporHtml(r));
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
};

const RaporGorunumu: React.FC<{ r: DevirRaporu }> = ({ r }) => (
  <div className="mb-3">
    <div className="d-flex align-items-center gap-2 mb-2">
      <strong>{r.firmaKodu}</strong>
      <span className="text-muted small">
        {r.eskiDb} → {r.yeniDb} · kesim {gunYaz(r.kesim)}
      </span>
      <Badge bg={r.farkVar ? "danger" : "success"}>{r.farkVar ? "Fark var" : "Fark yok"}</Badge>
      <Button size="sm" variant="outline-secondary" className="ms-auto" onClick={() => raporYazdir(r)}>
        Yazdır
      </Button>
    </div>
    <Table size="sm" bordered className="small mb-2">
      <thead className="table-light">
        <tr>
          <th>Kalem</th>
          <th className="text-end">Satır</th>
          <th>Eski kapanış → Yeni açılış</th>
          <th className="text-end">Farklı</th>
        </tr>
      </thead>
      <tbody>
        {r.kategoriler.map((k) => (
          <tr key={k.kod} className={k.farkliSatir ? "table-danger" : ""}>
            <td>{k.ad}</td>
            <td className="text-end">{k.satirSayisi}</td>
            <td>
              {k.toplamlar.map((t) => (
                <div key={t.para}>
                  {t.para}: {sayi(t.kapanis)} → {sayi(t.acilis)}
                </div>
              ))}
            </td>
            <td className="text-end">{k.farkliSatir}</td>
          </tr>
        ))}
      </tbody>
    </Table>
    {r.notlar?.length > 0 && (
      <ul className="small mb-0">
        {r.notlar.map((n, i) => (
          <li key={i}>{n}</li>
        ))}
      </ul>
    )}
  </div>
);

// ------------------------------------------------------------------ panel

const SECIM_KATEGORILERI: { k: Kategori; ad: string }[] = [
  { k: "vezne", ad: "Vezne bakiyeleri" },
  { k: "cariBakiye", ad: "Cari bakiyeleri" },
  { k: "emanet", ad: "Emanetler" },
  { k: "hesap", ad: "Kasa hesapları (sermaye vb.)" },
  { k: "banka", ad: "Banka hesapları" },
  { k: "pos", ad: "POS cihazları" },
  { k: "stokBakiye", ad: "Ticari stok" },
  { k: "urun", ad: "Barkodlu ürünler" },
  { k: "cariKart", ad: "Cari kartları" },
  { k: "stokKart", ad: "Stok kartları" },
];

const DevirPaneli: React.FC<{ api: DevirApi; admin: boolean }> = ({ api, admin }) => {
  const [durum, setDurum] = useState<DevirDurumu | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  /** Devir / Yenile / Geri Al isteği gönderildi, iş numarası bekleniyor (sunucu ön denetimleri birkaç saniye sürebilir): düğmeler kilitli */
  const [baslatiliyor, setBaslatiliyor] = useState(false);
  const [mod, setMod] = useState<"DEVIR" | "YENILE" | null>(null);
  const [kesim, setKesim] = useState("");
  const [maliyet, setMaliyet] = useState<MaliyetYontemi | "">("");
  const [numarator, setNumarator] = useState<NumaratorYontemi | "">("");
  const [ticari, setTicari] = useState<TicariMaliyet | "">("");
  const [kalemler, setKalemler] = useState<FirmaKalemleri[] | null>(null);
  const [secim, setSecim] = useState<Record<number, Secim>>({});
  const [kayitsiz, setKayitsiz] = useState<Record<number, boolean>>({});
  const [adlar, setAdlar] = useState<Record<number, { db: string; kod: string }>>({});
  const [is, setIs] = useState<DevirIsi | null>(null);
  const [raporlar, setRaporlar] = useState<DevirRaporu[] | null>(null);
  const [onay, setOnay] = useState<"BASLAT" | "GERI_AL" | null>(null);
  const [sekme, setSekme] = useState<string>("");
  const yenileKaynak = useRef<DevirKaydi[]>([]);

  const yukle = useCallback(async () => {
    setHata(null);
    try {
      const d = await api.durum();
      setDurum(d);
      if (d.calisanIs && d.calisanIs.durum === "CALISIYOR") setIs(d.calisanIs);
    } catch (e) {
      setHata(hataMetni(e));
    }
  }, [api]);

  useEffect(() => {
    void yukle();
  }, [yukle]);

  // Çalışan iş: ilerleme sorgusu
  useEffect(() => {
    if (!is || is.durum !== "CALISIYOR") return;
    let hataSayisi = 0;
    let bitti = false;
    const t = setInterval(async () => {
      if (bitti) return;
      try {
        const s = await api.isDurumu(is.isId);
        if (bitti) return;
        hataSayisi = 0;
        if (s.durum === "CALISIYOR") setIs(s);
        else {
          bitti = true;
          clearInterval(t);
          // Önce durum yeniden okunur, sonra sonuç gösterilir: arada eski durum (ör. geri alınmış devir "Tamam") ve düğmeleri görünmesin
          await yukle();
          setIs(s);
          if (s.durum === "BITTI") {
            setMod(null);
            setKalemler(null);
            const r = s.sonuc.map((x) => x.rapor).filter(Boolean) as DevirRaporu[];
            if (r.length) setRaporlar(r);
          }
          devirBandiniYenile();
        }
      } catch (e) {
        // İş sunucuda yoksa (sunucu yeniden başladı) ya da uzun süre yanıt yoksa sorgu durur, durum yeniden okunur
        hataSayisi++;
        if ((e as { status?: number })?.status === 404 || hataSayisi >= 40) {
          bitti = true;
          clearInterval(t);
          setIs({
            ...is,
            durum: "HATA",
            hata: "İşin durumu sunucudan alınamadı (sunucu yeniden başlamış olabilir). Sonuç aşağıdaki devir durumundadır; yarım kalan devir birkaç dakika içinde kendiliğinden geri alınır.",
          });
          void yukle();
        }
      }
    }, 1500);
    return () => {
      bitti = true;
      clearInterval(t);
    };
  }, [is, api, yukle]);

  const devir = durum?.devir && durum.devir.durum === "TAMAM" ? durum.devir : null;
  // Kesim en geç eski yılın sonu; yılbaşından sonra (geç devir) bugün
  const bugunYerel = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  const yilSonu = durum ? `${durum.eskiYil}-12-31` : "";
  const kesimSonu = durum ? (bugunYerel > yilSonu ? [bugunYerel, `${durum.eskiYil + 1}-12-31`].sort()[0] : yilSonu) : "";
  const acanDevir = durum?.acanDevir && durum.acanDevir.durum === "TAMAM" ? durum.acanDevir : null;
  const surenDevir = durum?.devir && durum.devir.durum === "CALISIYOR" ? durum.devir : null;
  const calisiyor = baslatiliyor || (!!is && is.durum === "CALISIYOR");

  const secenekleriAl = (d: DevirKaydi | null) => {
    const s = d?.secenekler;
    if (!s) return;
    if (s.maliyetYontemi) setMaliyet(s.maliyetYontemi);
    if (s.numaratorYontemi) setNumarator(s.numaratorYontemi);
    if (s.ticariMaliyet) setTicari(s.ticariMaliyet);
  };

  const devirBaslat = () => {
    if (!durum) return;
    setMod("DEVIR");
    setKesim(durum.varsayilanKesim);
    setKalemler(null);
    setSecim({});
    setKayitsiz({});
    setAdlar(Object.fromEntries(durum.grup.map((g) => [g.firmaId, { db: g.yeniDbAdi, kod: g.yeniFirmaKodu }])));
  };

  /** Devri Yenile: önceki seçim ve seçenekler gelir (K24); eş alanın kaydı rapor ucundan */
  const yenileBaslat = async () => {
    const d = devir || acanDevir;
    if (!d) return;
    setHata(null);
    try {
      const grup = [d];
      if (d.esDevirId) grup.push(await api.rapor(d.esDevirId));
      yenileKaynak.current = grup;
      setSecim(Object.fromEntries(grup.map((x) => [x.kaynakFirmaId, harictenSecim(x.secenekler?.haric)])));
      setKayitsiz(Object.fromEntries(grup.map((x) => [x.kaynakFirmaId, x.secenekler?.kayitsizMusteri !== false])));
      secenekleriAl(d);
      setKesim(String(d.kesim).slice(0, 10));
      setKalemler(null);
      setMod("YENILE");
    } catch (e) {
      setHata(hataMetni(e));
    }
  };

  const kalemleriGetir = async () => {
    setHata(null);
    setMesgul(true);
    try {
      const k = await api.kalemler(kesim);
      setKalemler(k);
      setSecim((s) => Object.fromEntries(k.map((f) => [f.firmaId, s[f.firmaId] || bosSecim()])));
      setKayitsiz((s) => Object.fromEntries(k.map((f) => [f.firmaId, s[f.firmaId] ?? true])));
      setSekme(String(k[0]?.firmaId ?? ""));
    } catch (e) {
      setHata(hataMetni(e));
    } finally {
      setMesgul(false);
    }
  };

  const degistir = (firmaId: number, k: Kategori, anahtarlar: string[], cikar: boolean) =>
    setSecim((s) => {
      const f = { ...(s[firmaId] || bosSecim()) };
      const yeni = new Set(f[k]);
      for (const a of anahtarlar) (cikar ? yeni.add(a) : yeni.delete(a));
      f[k] = yeni;
      return { ...s, [firmaId]: f };
    });

  /** Bir firmanın kalem satırları; kart kilitleri seçimden hesaplanır (K21: bakiyesi devreden kart çıkarılamaz) */
  const satirlar = (f: FirmaKalemleri, s: Secim): Record<Kategori, Satir[]> => {
    const b = f.kalemler.bakiyeler;
    const cariBakiyeli = new Set<number>();
    for (const x of b.cari) if (!s.cariBakiye.has(`${x.cariKartId}:${x.paraId}`) && Math.abs(x.bakiye) > 0.0000005) cariBakiyeli.add(x.cariKartId);
    for (const x of b.emanet) if (!s.emanet.has(`${x.cariKartId}:${x.paraId}`) && Math.abs(x.miktar) > 0.0000005) cariBakiyeli.add(x.cariKartId);
    const stokBakiyeli = new Set(b.stok.filter((x) => !s.stokBakiye.has(String(x.stokKartId)) && Math.abs(x.miktar) > 0.0000005).map((x) => x.stokKartId));
    const sifirDegil = (n: number) => Math.abs(n) > 0.0000005;
    return {
      vezne: b.vezne.map((x) => ({ anahtar: `${x.vezneId}:${x.paraId}`, kod: x.vezneKod, ad: x.vezneAd, deger: x.miktar, birim: x.paraKod, bakiyeli: sifirDegil(x.miktar) })),
      cariBakiye: b.cari.map((x) => ({ anahtar: `${x.cariKartId}:${x.paraId}`, kod: x.kod, ad: x.ad, deger: x.bakiye, birim: x.paraKod, bakiyeli: sifirDegil(x.bakiye) })),
      emanet: b.emanet.map((x) => ({ anahtar: `${x.cariKartId}:${x.paraId}`, kod: x.kod, ad: x.ad, deger: x.miktar, birim: x.paraKod, bakiyeli: sifirDegil(x.miktar) })),
      hesap: b.hesap.map((x) => ({ anahtar: `${x.hesapId}:${x.paraId}`, kod: x.kod, ad: x.ad, deger: x.bakiye, birim: x.paraKod, bakiyeli: sifirDegil(x.bakiye) })),
      banka: b.banka.map((x) => ({ anahtar: String(x.bankaId), kod: x.hesapNo, ad: x.hesapAdi, deger: x.bakiye, birim: "TL", bakiyeli: sifirDegil(x.bakiye) })),
      pos: b.pos.map((x) => ({ anahtar: String(x.posCihaziId), kod: x.kod, ad: x.ad, deger: x.bakiye, birim: "TL", bakiyeli: sifirDegil(x.bakiye) })),
      stokBakiye: b.stok
        .filter((x) => sifirDegil(x.miktar))
        .map((x) => ({ anahtar: String(x.stokKartId), kod: x.kod, ad: x.ad, deger: x.miktar, ek: `maliyet ${sayi(ticari === "SON_ALIS" ? x.sonAlis : x.ortalamaMaliyet)} ${x.paraKod}`, aktif: x.aktif, bakiyeli: true })),
      urun: b.urun.map((x) => ({ anahtar: `${x.tur}:${x.id}`, kod: x.barkod, ad: x.ad, ek: x.tur === "ALTIN" ? "altın" : "özel", deger: x.miktar, bakiyeli: true })),
      cariKart: f.kalemler.cariKartlar.map((x) => ({
        anahtar: String(x.id), kod: x.kod, ad: x.ad, aktif: x.aktif, bakiyeli: x.bakiyeVar,
        kilit: cariBakiyeli.has(x.id) ? "Bakiyesi devrediyor" : x.kilitNedeni && !x.bakiyeVar ? x.kilitNedeni : null,
      })),
      stokKart: f.kalemler.stokKartlar.map((x) => ({
        anahtar: String(x.id), kod: x.kod, ad: x.ad, aktif: x.aktif, bakiyeli: x.bakiyeVar,
        kilit: stokBakiyeli.has(x.id) ? "Stoğu devrediyor" : null,
      })),
    };
  };

  /** Kilitli olduğu hâlde çıkarılmış kart kalmasın (bakiye satırı yeniden seçilince kart da geri gelir) */
  const tutarliSecim = (f: FirmaKalemleri, s: Secim): Secim => {
    const sat = satirlar(f, s);
    const c = { ...s, cariKart: new Set(s.cariKart), stokKart: new Set(s.stokKart) };
    for (const x of sat.cariKart) if (x.kilit) c.cariKart.delete(x.anahtar);
    for (const x of sat.stokKart) if (x.kilit) c.stokKart.delete(x.anahtar);
    return c;
  };

  const engelVar = !!kalemler?.some((f) => f.kalemler.acikIsler.some((x) => x.engel));
  const seceneklerTamam = !!(maliyet && numarator && ticari && /^\d{4}-\d{2}-\d{2}$/.test(kesim));
  const devredilemez = mod === "DEVIR" ? durum?.grup.find((g) => g.devredilemezNedeni) : null;

  const istekHazirla = (): DevirIstegi => ({
    kesim,
    maliyetYontemi: maliyet as MaliyetYontemi,
    numaratorYontemi: numarator as NumaratorYontemi,
    ticariMaliyet: ticari as TicariMaliyet,
    firmalar: (mod === "YENILE"
      ? yenileKaynak.current.map((d) => d.kaynakFirmaId)
      : (durum?.grup || []).map((g) => g.firmaId)
    ).map((firmaId) => {
      const f = kalemler?.find((x) => x.firmaId === firmaId);
      const s = f ? tutarliSecim(f, secim[firmaId] || bosSecim()) : secim[firmaId] || bosSecim();
      return {
        firmaId,
        haric: secimdenHaric(s),
        kayitsizMusteri: kayitsiz[firmaId] !== false,
        ...(admin && mod === "DEVIR" && adlar[firmaId] ? { yeniDbAdi: adlar[firmaId].db.trim(), yeniFirmaKodu: adlar[firmaId].kod.trim() } : {}),
      };
    }),
  });

  const baslat = async () => {
    setOnay(null);
    setHata(null);
    setRaporlar(null);
    setBaslatiliyor(true);
    try {
      const i = mod === "YENILE" ? await api.yenile(istekHazirla()) : await api.baslat(istekHazirla());
      setIs(i);
    } catch (e) {
      setHata(hataMetni(e));
    } finally {
      setBaslatiliyor(false);
    }
  };

  const geriAl = async () => {
    setOnay(null);
    setHata(null);
    setBaslatiliyor(true);
    try {
      setIs(await api.geriAl());
    } catch (e) {
      setHata(hataMetni(e));
    } finally {
      setBaslatiliyor(false);
    }
  };

  const raporGoster = async (d: DevirKaydi) => {
    setHata(null);
    try {
      const grup = [await api.rapor(d.devirId)];
      if (d.esDevirId) grup.push(await api.rapor(d.esDevirId));
      const r = grup.map((x) => x.rapor).filter((x): x is DevirRaporu => !!x && "kategoriler" in x);
      setRaporlar(r.length ? r : []);
    } catch (e) {
      setHata(hataMetni(e));
    }
  };

  // ---------------------------------------------------------------- çizim

  if (!durum) {
    return hata ? <Alert variant="danger">{hata}</Alert> : <div className="text-center py-4"><Spinner animation="border" size="sm" /> Yükleniyor…</div>;
  }
  if (!durum.kurulu) return <Alert variant="warning">Devir kayıt tablosu kurulu değil (merkez göçü uygulanmalı).</Alert>;

  const yilBasligi = `${durum.eskiYil} → ${durum.yeniYil}`;
  /** Yeni yıl oturumundan yenileme: kalem listesi eski yıldan gelir, burada önceki seçim kullanılır */
  const yeniYildan = mod === "YENILE" && !!acanDevir;
  const devirIsiGoster = is && (is.durum === "CALISIYOR" || is.durum === "HATA");

  return (
    <div className="devir-paneli">
      {/* Kullanıcı temasında odak rengi zeminle aynı olabilir (beyaz üstüne beyaz): etkin alan sekmesi her temada okunur kalsın */}
      <style>{`.devir-paneli .nav-tabs.devir-alanlar .nav-link.active{color:#6f42c1 !important;font-weight:600}`}</style>
      {hata && (
        <Alert variant="danger" dismissible onClose={() => setHata(null)} className="py-2 small">
          {hata}
        </Alert>
      )}

      {devirIsiGoster && (
        <Card className="mb-3 border-primary">
          <Card.Body className="py-2">
            <div className="d-flex justify-content-between small mb-1">
              <strong>{is!.tur === "DEVIR" ? "Devir" : is!.tur === "YENILE" ? "Devri yenileme" : "Devri geri alma"}</strong>
              <span>{is!.mesaj}</span>
            </div>
            {is!.durum === "CALISIYOR" ? (
              <ProgressBar now={is!.yuzde} label={`%${is!.yuzde}`} animated striped />
            ) : (
              <Alert variant="danger" className="mb-0 py-2 small">
                İşlem yapılamadı{is!.tur === "DEVIR" ? "; hiçbir şey değişmedi" : ""}. {is!.hata}
              </Alert>
            )}
          </Card.Body>
        </Card>
      )}
      {is?.durum === "BITTI" && (
        <Alert variant="success" dismissible onClose={() => setIs(null)} className="py-2 small">
          {is.tur === "DEVIR"
            ? `Devir tamamlandı: ${is.sonuc.map((x) => `${x.firmaKodu} → ${x.yeniFirmaKodu} (${x.yeniDb})`).join(", ")}.`
            : is.tur === "YENILE"
              ? "Devir yenilendi; açılışlar eski yılın kapanışıyla yeniden yazıldı."
              : "Devir geri alındı; yeni yıl veritabanları yedeklenip silindi."}
        </Alert>
      )}

      {surenDevir && !calisiyor && <Alert variant="info" className="py-2 small">Bu firmanın {surenDevir.yeniYil} devri şu anda sürüyor ({surenDevir.yapan}).</Alert>}

      {/* ---- Devredilmiş eski yıl (K2) ya da devirle açılmış yeni yıl */}
      {(devir || acanDevir) && !mod && (
        <Card className="mb-3">
          <Card.Body className="small">
            {devir ? (
              <>
                <h6 className="mb-2">
                  {devir.eskiYil} yılı {devir.yeniYil} yılına devredildi <Badge bg="success">Tamam</Badge>
                </h6>
                <Row className="g-1">
                  <Col sm={6}>Yeni yıl: <strong>{devir.hedefFirmaKodu}</strong> ({devir.hedefDbName})</Col>
                  <Col sm={6}>Kesim: <strong>{gunYaz(devir.kesim)}</strong></Col>
                  <Col sm={6}>Yapan: {devir.yapan || "-"} · {zamanYaz(devir.bitis)}</Col>
                  <Col sm={6}>Son yenileme: {zamanYaz(devir.sonYenileme)}</Col>
                  <Col sm={12}>
                    {devir.gecisYapildi
                      ? `Girişler ve bağlantılar ${zamanYaz(devir.gecisYapildi)} itibarıyla yeni yılda.`
                      : `Girişler ve bağlantılar (pano, mobil) ${zamanYaz(devir.gecisZamani)} anında kendiliğinden yeni yıla geçecek.`}
                  </Col>
                </Row>
                <div className="text-muted mt-2">
                  Bu yıla kesimden ({gunYaz(devir.kesim)}) önceki bir tarihle fiş girilir ya da düzeltilirse açılışların güncellenmesi için Devri Yenile kullanın.
                </div>
              </>
            ) : (
              <>
                <h6 className="mb-2">
                  Bu veritabanı {acanDevir!.eskiYil} yılından devirle açıldı <Badge bg="info">{acanDevir!.yeniYil}</Badge>
                </h6>
                <div>
                  Kesim: <strong>{gunYaz(acanDevir!.kesim)}</strong> · Yapan: {acanDevir!.yapan || "-"} · {zamanYaz(acanDevir!.bitis)} · Son yenileme: {zamanYaz(acanDevir!.sonYenileme)}
                </div>
              </>
            )}
            <div className="d-flex flex-wrap gap-2 mt-3">
              <Button size="sm" variant="outline-primary" onClick={() => void raporGoster((devir || acanDevir)!)}>
                Devir raporu
              </Button>
              <Button size="sm" variant="outline-secondary" disabled={calisiyor} onClick={() => void yenileBaslat()}>
                Devri Yenile
              </Button>
              <Button size="sm" variant="outline-danger" disabled={calisiyor} onClick={() => setOnay("GERI_AL")}>
                Devri Geri Al
              </Button>
            </div>
          </Card.Body>
        </Card>
      )}

      {/* ---- Devir yapılmamış */}
      {!devir && !acanDevir && !surenDevir && !mod && (
        <Card className="mb-3">
          <Card.Body className="small">
            <h6 className="mb-2">Yıl sonu devri {yilBasligi}</h6>
            <p className="mb-2">
              {durum.yeniYil} yılı için yeni veritabanı açılır; tanımlar aynı kalır, seçtiğiniz bakiyeler kesim tarihindeki tutarlarıyla 01.01.{durum.yeniYil} tarihli açılış ("{durum.eskiYil} yılından devir") olarak yazılır.{" "}
              {durum.eskiYil} yılı açık kalır.
            </p>
            {durum.grup.length > 1 && <div className="mb-2">Eş alanlar birlikte devredilir: {durum.grup.map((g) => `${g.firmaKodu} (${g.alan})`).join(" + ")}.</div>}
            {durum.grupUyarisi && <Alert variant="warning" className="py-2">{durum.grupUyarisi}</Alert>}
            {durum.grup.filter((g) => g.devredilemezNedeni).map((g) => (
              <Alert key={g.firmaId} variant="warning" className="py-2 mb-2">
                {g.firmaKodu}: {g.devredilemezNedeni}
              </Alert>
            ))}
            <Button size="sm" disabled={calisiyor || durum.grup.some((g) => g.devredilemezNedeni)} onClick={devirBaslat}>
              Devir hazırlığına başla
            </Button>
          </Card.Body>
        </Card>
      )}

      {/* ---- Seçim ekranı (devir / yenileme) */}
      {mod && (
        <Card className="mb-3">
          <Card.Header className="d-flex align-items-center py-2">
            <strong className="small">{mod === "DEVIR" ? `Devir ${yilBasligi}` : "Devri Yenile"}</strong>
            <Button size="sm" variant="link" className="ms-auto" onClick={() => { setMod(null); setKalemler(null); }}>
              Vazgeç
            </Button>
          </Card.Header>
          <Card.Body className="small">
            <Row className="g-3 mb-2">
              <Col md={4}>
                <Form.Label className="mb-1 fw-semibold">Kesim tarihi</Form.Label>
                <Form.Control size="sm" type="date" value={kesim} min={`${durum.eskiYil}-01-01`} max={kesimSonu} onChange={(e) => { setKesim(e.target.value); setKalemler(null); }} />
                <div className="text-muted mt-1">Bakiyeler bu günün sonundaki tutarlarıyla devreder. Sonraki fişler {durum.eskiYil} yılında kalır.</div>
                {kesimSonu > `${durum.eskiYil}-12-31` && (
                  <div className="text-muted mt-1">Geç devir: {durum.eskiYil + 1} fişleri bu yıla girildiyse kesim olarak bugünü seçin; o fişlerin etkisi açılışa girer.</div>
                )}
              </Col>
              <Col md={8}>
                <Row className="g-2">
                  <Col sm={4}>
                    <div className="fw-semibold mb-1">Kuyum açılış maliyeti</div>
                    {(Object.keys(MALIYET_ADI) as MaliyetYontemi[]).map((v) => (
                      <Form.Check key={v} type="radio" id={`m-${v}`} name="maliyet" label={MALIYET_ADI[v]} checked={maliyet === v} onChange={() => setMaliyet(v)} />
                    ))}
                  </Col>
                  <Col sm={4}>
                    <div className="fw-semibold mb-1">Fiş numaraları</div>
                    {(Object.keys(NUMARATOR_ADI) as NumaratorYontemi[]).map((v) => (
                      <Form.Check key={v} type="radio" id={`n-${v}`} name="numarator" label={NUMARATOR_ADI[v]} checked={numarator === v} onChange={() => setNumarator(v)} />
                    ))}
                    <div className="text-muted">Önekinde yıl olanlar (e-Döviz) her durumda yeni yıla geçip 1'den başlar.</div>
                  </Col>
                  <Col sm={4}>
                    <div className="fw-semibold mb-1">Ticari stok maliyeti</div>
                    {(Object.keys(TICARI_ADI) as TicariMaliyet[]).map((v) => (
                      <Form.Check key={v} type="radio" id={`t-${v}`} name="ticari" label={TICARI_ADI[v]} checked={ticari === v} onChange={() => setTicari(v)} />
                    ))}
                  </Col>
                </Row>
              </Col>
            </Row>
            {yeniYildan && (
              <Alert variant="info" className="py-2">
                Yeni yıldan yenilemede önceki seçim aynen kullanılır; kalemleri değiştirmek için {acanDevir!.eskiYil} yılında Firma Tanımları › Devir › Devri Yenile'yi açın.
              </Alert>
            )}
            {!yeniYildan && <Button size="sm" variant="outline-primary" disabled={mesgul || !/^\d{4}-\d{2}-\d{2}$/.test(kesim)} onClick={() => void kalemleriGetir()}>
              {mesgul ? <><Spinner animation="border" size="sm" /> Bakiyeler hesaplanıyor…</> : kalemler ? "Kalemleri yeniden getir" : "Kalemleri getir"}
            </Button>}

            {kalemler && (
              <Tabs activeKey={sekme} onSelect={(k) => setSekme(k || "")} className="mt-3 mb-2 devir-alanlar">
                {kalemler.map((f) => {
                  const s = secim[f.firmaId] || bosSecim();
                  const sat = satirlar(f, s);
                  const g = durum.grup.find((x) => x.firmaId === f.firmaId);
                  const cikanBakiyeli = (["vezne", "cariBakiye", "emanet", "hesap", "banka", "pos", "stokBakiye", "urun"] as Kategori[]).reduce(
                    (t, k) => t + sat[k].filter((x) => x.bakiyeli && s[k].has(x.anahtar)).length,
                    0
                  );
                  return (
                    <Tab key={f.firmaId} eventKey={String(f.firmaId)} title={`${f.firmaKodu}${g ? ` (${g.alan})` : ""}`}>
                      {f.kalemler.acikIsler.map((a) => (
                        <Alert key={a.kod} variant={a.engel ? "danger" : "warning"} className="py-1 px-2 mb-1">
                          <strong>{a.ad}: {a.adet}</strong> — {a.aciklama}
                          {!!a.ornekler?.length && (
                            <details className="small mt-1">
                              <summary>Tek tek göster</summary>
                              <ul className="mb-0 ps-3" style={{ maxHeight: 200, overflowY: "auto" }}>
                                {a.ornekler.map((o, i) => (
                                  <li key={i}>{o}</li>
                                ))}
                                {a.adet > a.ornekler.length && <li className="text-muted">… ve {a.adet - a.ornekler.length} kayıt daha</li>}
                              </ul>
                            </details>
                          )}
                        </Alert>
                      ))}
                      {admin && mod === "DEVIR" && adlar[f.firmaId] && (
                        <Row className="g-2 my-2">
                          <Col sm={7}>
                            <Form.Label className="mb-0">Yeni veritabanı adı</Form.Label>
                            <Form.Control size="sm" value={adlar[f.firmaId].db} onChange={(e) => setAdlar((a) => ({ ...a, [f.firmaId]: { ...a[f.firmaId], db: e.target.value } }))} />
                          </Col>
                          <Col sm={5}>
                            <Form.Label className="mb-0">Yeni firma kodu</Form.Label>
                            <Form.Control size="sm" value={adlar[f.firmaId].kod} onChange={(e) => setAdlar((a) => ({ ...a, [f.firmaId]: { ...a[f.firmaId], kod: e.target.value } }))} />
                          </Col>
                        </Row>
                      )}
                      {!admin && mod === "DEVIR" && g && (
                        <div className="text-muted my-2">Yeni yıl: {g.yeniFirmaKodu} ({g.yeniDbAdi})</div>
                      )}
                      {f.kalemler.kayitsizMusteri > 0 && (
                        <Form.Check
                          type="checkbox"
                          id={`ks-${f.firmaId}`}
                          className="my-2"
                          label={`Kayıtsız müşteriler (kimlikli, cari kartı olmayan): ${f.kalemler.kayitsizMusteri}`}
                          checked={kayitsiz[f.firmaId] !== false}
                          onChange={(e) => setKayitsiz((k) => ({ ...k, [f.firmaId]: e.target.checked }))}
                        />
                      )}
                      {cikanBakiyeli > 0 && (
                        <Alert variant="warning" className="py-1 px-2 my-2">
                          Bakiyesi olan {cikanBakiyeli} kalem seçimden çıkarıldı: bu bakiyeler {durum.yeniYil} yılına devretmeyecek.
                        </Alert>
                      )}
                      <Accordion alwaysOpen className="mt-2">
                        {SECIM_KATEGORILERI.filter((c) => sat[c.k].length).map((c) => {
                          const toplam = sat[c.k].length, cikan = sat[c.k].filter((x) => s[c.k].has(x.anahtar)).length;
                          return (
                            <Accordion.Item key={c.k} eventKey={c.k}>
                              <Accordion.Header>
                                <span className="small">
                                  {c.ad} <Badge bg={cikan ? "warning" : "light"} text="dark">{toplam - cikan} / {toplam}</Badge>
                                </span>
                              </Accordion.Header>
                              <Accordion.Body className="p-2">
                                <KalemListesi
                                  satirlar={sat[c.k]}
                                  haric={s[c.k]}
                                  degistir={(a, cikar) => degistir(f.firmaId, c.k, a, cikar)}
                                  bakiyeSuzgeci={c.k === "cariKart" || c.k === "stokKart"}
                                  pasifDugmesi={c.k === "cariKart" || c.k === "stokKart"}
                                  degerBasligi={c.k === "stokBakiye" || c.k === "urun" ? "Miktar" : "Bakiye"}
                                />
                                {(c.k === "cariKart" || c.k === "stokKart") && (
                                  <div className="text-muted mt-1">Çıkarılan kart yeni yılda silinir; başka kayıtta kullanılıyorsa kalır. Bakiyesi devreden kart çıkarılamaz.</div>
                                )}
                              </Accordion.Body>
                            </Accordion.Item>
                          );
                        })}
                      </Accordion>
                    </Tab>
                  );
                })}
              </Tabs>
            )}

            {(kalemler || yeniYildan) && (
              <div className="d-flex align-items-center gap-2 mt-3">
                {engelVar && <span className="text-danger">Engelleyen açık iş var; önce tamamlayın.</span>}
                {!seceneklerTamam && <span className="text-muted">Maliyet, fiş numarası ve ticari maliyet seçeneklerini seçin.</span>}
                {devredilemez && <span className="text-danger">{devredilemez.firmaKodu}: {devredilemez.devredilemezNedeni}</span>}
                <Button className="ms-auto" disabled={!seceneklerTamam || engelVar || !!devredilemez || calisiyor} onClick={() => setOnay("BASLAT")}>
                  {mod === "DEVIR" ? "Devret" : "Devri Yenile"}
                </Button>
              </div>
            )}
          </Card.Body>
        </Card>
      )}

      {/* ---- Geçmiş */}
      {durum.gecmis.length > 0 && (
        <details className="small">
          <summary>Devir geçmişi ({durum.gecmis.length})</summary>
          <Table size="sm" className="small mt-2">
            <thead>
              <tr>
                <th>Yıl</th>
                <th>Yeni yıl</th>
                <th>Durum</th>
                <th>Kesim</th>
                <th>Yapan</th>
                <th>Başlangıç</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {durum.gecmis.map((d) => (
                <tr key={d.devirId}>
                  <td>{d.eskiYil} → {d.yeniYil}</td>
                  <td>{d.hedefFirmaKodu}</td>
                  <td>
                    <Badge bg={d.durum === "TAMAM" ? "success" : d.durum === "HATA" ? "danger" : d.durum === "CALISIYOR" ? "info" : "secondary"}>{d.durum}</Badge>
                    {d.hata && <div className="text-danger" style={{ maxWidth: 360 }}>{d.hata.slice(0, 200)}</div>}
                  </td>
                  <td>{gunYaz(d.kesim)}</td>
                  <td>{d.yapan}</td>
                  <td>{zamanYaz(d.baslangic)}</td>
                  <td>{d.rapor && <Button size="sm" variant="link" className="p-0" onClick={() => void raporGoster(d)}>Rapor</Button>}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </details>
      )}

      {/* ---- Onay pencereleri */}
      <Modal show={onay === "BASLAT"} onHide={() => setOnay(null)} centered>
        <Modal.Header closeButton>
          <Modal.Title as="h5">{mod === "YENILE" ? "Devri yenile" : `${durum.yeniYil} yılına devret`}</Modal.Title>
        </Modal.Header>
        <Modal.Body className="small">
          <div>Kesim: <strong>{gunYaz(kesim)}</strong></div>
          <div>Kuyum maliyeti: {maliyet ? MALIYET_ADI[maliyet] : "-"} · Fiş numaraları: {numarator ? NUMARATOR_ADI[numarator] : "-"} · Ticari maliyet: {ticari ? TICARI_ADI[ticari] : "-"}</div>
          {mod === "DEVIR" ? (
            <ul className="mt-2 mb-0">
              <li>{durum.eskiYil} yılının yedeği alınır; yeni yıl bu yedekten açılır.</li>
              <li>Açılış, eski yılın kapanışıyla karşılaştırılır; tek kuruş fark çıkarsa devir kendiliğinden geri alınır.</li>
              <li>Girişler ve bağlantılar 01.01.{durum.yeniYil} 00:00'da yeni yıla geçer.</li>
            </ul>
          ) : (
            <ul className="mt-2 mb-0">
              <li>Önceki açılış kayıtları silinip eski yılın kapanışından yeniden yazılır.</li>
              <li>Yeni yılda girilen fişlere ve yeni yılda değiştirilen tanımlara dokunulmaz.</li>
            </ul>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setOnay(null)}>Vazgeç</Button>
          <Button onClick={() => void baslat()}>{mod === "YENILE" ? "Yenile" : "Devret"}</Button>
        </Modal.Footer>
      </Modal>

      <Modal show={onay === "GERI_AL"} onHide={() => setOnay(null)} centered>
        <Modal.Header closeButton>
          <Modal.Title as="h5">Devri geri al</Modal.Title>
        </Modal.Header>
        <Modal.Body className="small">
          <p className="mb-2">
            {(devir || acanDevir)?.yeniYil} yılı veritabanı ({(devir || acanDevir)?.hedefDbName}{(devir || acanDevir)?.esDevirId ? " ve eşi" : ""}) yedeklenip silinir, yeni yıl firma
            kaydı kaldırılır. {(devir || acanDevir)?.eskiYil} yılı olduğu gibi kalır.
          </p>
          <p className="mb-0">Yeni yılda fiş girildiyse geri alınamaz.{acanDevir ? " Şu an bulunduğunuz veritabanı silineceği için işlem bitince çıkış yapıp eski yıla girin." : ""}</p>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setOnay(null)}>Vazgeç</Button>
          <Button variant="danger" onClick={() => void geriAl()}>Geri al</Button>
        </Modal.Footer>
      </Modal>

      <Modal show={!!raporlar} onHide={() => setRaporlar(null)} size="lg" scrollable>
        <Modal.Header closeButton>
          <Modal.Title as="h5">Devir raporu</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {raporlar && raporlar.length === 0 && <div className="text-muted">Rapor bulunamadı.</div>}
          {raporlar?.map((r) => <RaporGorunumu key={r.firmaKodu} r={r} />)}
        </Modal.Body>
      </Modal>
    </div>
  );
};

export default DevirPaneli;
