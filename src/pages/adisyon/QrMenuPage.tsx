import React, { useEffect, useMemo, useRef, useState } from "react";
import { IconArrowUp, IconEye, IconInfoCircle, IconSearch, IconStarFilled, IconToolsKitchen2, IconX } from "@tabler/icons-react";
import { AcikMenu, AcikUrun, QrMenuAcik, QrMenuService } from "../../services/qrMenuService";
import { acikTon, aramaMetni, basHarf, paraYazisi } from "../../../Backend/src/services/adisyon/qrMenuKural";

/**
 * Genel QR menü sayfası (docs/TICARI_ADISYON_YOL_HARITASI.md §13): /menu?m=<müşteri no>&k=<menü anahtarı>. Girişsiz, siparişsiz.
 * Kapak fotoğrafı + logo, öne çıkanlar şeridi, yapışkan arama + grup şeridi (kaydırınca etkin grup), iki görünüm: liste (tek sütun,
 * görsel sağda; telefonda en kolay taranan) ve kart (iki sütun büyük görsel). Dokununca büyük görünüm. `onizleme=1` yöneticinin
 * önizlemesidir (personel oturumuyla; menü yayında olmasa da görünür).
 */
const SANS = `system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif`;
const SERIF = `Georgia,"Times New Roman",serif`;
const CSS = `
.qm{min-height:100dvh;background:#faf7f2;color:#1c1917;font-family:${SANS};-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent}
.qm *{box-sizing:border-box}
.qm button{font-family:inherit}
.qm-onizleme{background:#1c1917;color:#fff;font-size:13px;padding:8px 14px;display:flex;align-items:center;gap:6px;justify-content:center;text-align:center}
.qm-kapak{position:relative;height:clamp(210px,56vw,340px);overflow:hidden;background:var(--qm-orta)}
.qm-kapak>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.qm-kapak::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.05) 0%,rgba(0,0,0,0) 25%,rgba(0,0,0,.35) 52%,rgba(0,0,0,.82) 100%)}
.qm-kapak-ic{position:absolute;left:0;right:0;bottom:0;z-index:1;max-width:1080px;margin:0 auto;padding:0 18px 18px;display:flex;align-items:flex-end;gap:14px;color:#fff}
.qm-kapak .qm-logo{width:68px;height:68px;border:3px solid #fff;box-shadow:0 6px 18px rgba(0,0,0,.25)}
.qm-kapak .qm-baslik{color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.45),0 2px 18px rgba(0,0,0,.55);font-size:clamp(25px,7vw,36px)}
.qm-kapak .qm-etiket{color:rgba(255,255,255,.85)}
.qm-kapak .qm-masa{background:rgba(255,255,255,.18);border-color:rgba(255,255,255,.45);color:#fff;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.qm-bas{background:radial-gradient(120% 90% at 50% 0%,var(--qm-orta),var(--qm-acik) 45%,#faf7f2 100%);padding:34px 18px 18px;text-align:center}
.qm-bas-ic{max-width:1080px;margin:0 auto;display:flex;flex-direction:column;align-items:center;gap:8px}
.qm-logo{width:82px;height:82px;object-fit:contain;border-radius:22px;background:#fff;box-shadow:0 4px 16px rgba(0,0,0,.08);padding:6px;flex:0 0 auto}
.qm-baslik{font-family:${SERIF};font-size:clamp(28px,8vw,38px);line-height:1.1;margin:0;color:#1c1917;font-weight:700;letter-spacing:.2px}
.qm-etiket{font-size:11px;font-weight:700;letter-spacing:5px;color:var(--qm);margin-top:4px}
.qm-masa{display:inline-flex;align-items:center;margin-top:8px;background:#fff;border:1px solid var(--qm-orta);color:var(--qm);border-radius:999px;padding:3px 12px;font-size:13px;font-weight:650}
.qm-not{max-width:1080px;margin:12px auto 0;padding:0 14px}
.qm-not div{display:flex;gap:8px;align-items:flex-start;background:#fff;border:1px solid #ece4d8;border-radius:14px;padding:10px 12px;font-size:14px;color:#57534e;line-height:1.4}
.qm-not svg{flex:0 0 auto;color:var(--qm);margin-top:1px}
.qm-ust{position:sticky;top:0;z-index:20;background:rgba(250,247,242,.94);-webkit-backdrop-filter:saturate(1.4) blur(10px);backdrop-filter:saturate(1.4) blur(10px);border-bottom:1px solid #ece4d8;padding:10px 0 9px;margin-top:12px}
.qm-ust-ic{max-width:1080px;margin:0 auto;padding:0 14px}
.qm-ara{display:flex;align-items:center;gap:8px;background:#fff;border:1px solid #e3d9cb;border-radius:14px;padding:0 10px 0 12px;height:46px;color:#78716c;transition:border-color .15s,box-shadow .15s}
.qm-ara:focus-within{border-color:var(--qm);box-shadow:0 0 0 3px var(--qm-orta)}
.qm-ara input{flex:1;border:0;outline:0;font-size:16px;background:transparent;color:#1c1917;min-width:0;-webkit-appearance:none;appearance:none}
.qm-ara input::placeholder{color:#78716c}
.qm-ara input::-webkit-search-cancel-button,.qm-ara input::-webkit-search-decoration{-webkit-appearance:none;display:none}
.qm-ara button{border:0;background:#f1ece4;border-radius:999px;width:28px;height:28px;display:grid;place-items:center;color:#57534e;cursor:pointer}
.qm-serit{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;margin-top:10px;padding:1px 1px 2px}
.qm-serit::-webkit-scrollbar{display:none}
.qm-cip{flex:0 0 auto;border:1px solid #e3d9cb;background:#fff;color:#44403c;border-radius:999px;padding:8px 15px;font-size:14px;font-weight:650;white-space:nowrap;cursor:pointer;transition:background .15s,color .15s,border-color .15s}
.qm-cip.aktif{background:var(--qm);border-color:var(--qm);color:#fff;box-shadow:0 3px 10px var(--qm-orta)}
.qm .qm-govde{max-width:1080px;margin:0 auto;padding:4px 14px 28px;background:transparent!important}
.qm-bolum{padding-top:22px}
.qm-grup{font-family:${SERIF};font-size:23px;font-weight:700;margin:2px 2px 12px;color:#1c1917;display:flex;align-items:baseline;gap:8px}
.qm-grup small{font-family:${SANS};font-size:13px;color:#78716c;font-weight:500}
.qm-rozet{display:inline-flex;align-items:center;gap:4px;background:var(--qm);color:#fff;font-size:11px;font-weight:750;letter-spacing:.3px;border-radius:999px;padding:3px 9px 3px 7px;line-height:1.2}
.qm-one{padding-top:18px}
.qm-one-serit{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;padding:2px 2px 6px;margin:0 -14px;padding-left:14px;padding-right:14px;scroll-padding-left:14px}
.qm-one-serit::-webkit-scrollbar{display:none}
.qm-one-kart{all:unset;box-sizing:border-box;cursor:pointer;flex:0 0 min(72%,270px);scroll-snap-align:start;background:#fff;border-radius:18px;overflow:hidden;border:1px solid #ece4d8;box-shadow:0 6px 20px rgba(28,25,23,.07);display:flex;flex-direction:column}
.qm-one-kart .qm-gorsel{aspect-ratio:4/3}
.qm-one-kart .qm-bilgi{padding:11px 13px 13px}
.qm-liste{background:#fff;border:1px solid #ece4d8;border-radius:18px;overflow:hidden;box-shadow:0 1px 2px rgba(28,25,23,.03),0 6px 18px rgba(28,25,23,.04)}
.qm-satir{all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;gap:14px;width:100%;padding:14px 14px 14px 16px;min-height:96px;transition:background .15s}
.qm-satir+.qm-satir{border-top:1px solid #f1eadf}
.qm-satir:active{background:#fbf8f3}
@media(hover:hover){.qm-satir:hover{background:#fcfaf6}}
.qm-satir:focus-visible{outline:3px solid var(--qm-orta);outline-offset:-3px}
.qm-satir-metin{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;align-items:flex-start}
.qm-satir-ad{font-size:16.5px;font-weight:650;line-height:1.28;color:#1c1917;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.qm-aciklama{font-size:13.5px;line-height:1.38;color:#6b635b;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-line;overflow-wrap:anywhere}
.qm-kart .qm-aciklama,.qm-one-kart .qm-aciklama{font-size:12.5px}
.qm-satir-gorsel{position:relative;flex:0 0 auto;width:96px;height:96px;border-radius:14px;overflow:hidden;background:#f3eee6}
@media(min-width:640px){.qm-satir-gorsel{width:116px;height:116px}.qm-liste{display:grid;grid-template-columns:1fr 1fr}.qm-satir+.qm-satir{border-top:0}.qm-satir{border-bottom:1px solid #f1eadf}.qm-satir:nth-child(odd){border-right:1px solid #f1eadf}}
.qm-fiyat{font-size:16.5px;font-weight:800;color:var(--qm);letter-spacing:.1px}
.qm-pcipler{display:flex;flex-wrap:wrap;gap:6px}
.qm-pcip{display:inline-flex;gap:6px;align-items:baseline;background:var(--qm-acik);border:1px solid var(--qm-orta);border-radius:10px;padding:4px 9px;font-size:13px;color:#44403c}
.qm-pcip b{color:var(--qm);font-weight:800;white-space:nowrap}
.qm-izgara{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
@media(min-width:640px){.qm-izgara{grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}}
@media(min-width:960px){.qm-izgara{grid-template-columns:repeat(4,minmax(0,1fr))}}
.qm-kart{all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;background:#fff;border-radius:18px;overflow:hidden;border:1px solid #ece4d8;box-shadow:0 1px 2px rgba(0,0,0,.03),0 6px 16px rgba(28,25,23,.05);transition:transform .15s,box-shadow .15s}
.qm-kart:focus-visible,.qm-one-kart:focus-visible{outline:3px solid var(--qm-orta);outline-offset:2px}
.qm-kart:active,.qm-one-kart:active{transform:scale(.98)}
@media(hover:hover){.qm-kart:hover,.qm-one-kart:hover{transform:translateY(-2px);box-shadow:0 12px 26px rgba(28,25,23,.1)}}
.qm-gorsel{position:relative;aspect-ratio:1/1;background:#f3eee6;overflow:hidden}
.qm-gorsel .qm-rozet{position:absolute;top:8px;left:8px;z-index:2;box-shadow:0 2px 8px rgba(0,0,0,.18)}
.qm-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;opacity:0;transition:opacity .3s}
.qm-img.yuklendi{opacity:1}
.qm-dolgu{position:absolute;inset:0;border-radius:0}
.qm-yer{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;font-family:${SERIF};font-weight:700}
.qm-bilgi{padding:10px 12px 12px;display:flex;flex-direction:column;gap:6px;flex:1}
.qm-ad{font-size:15.5px;font-weight:650;line-height:1.25;color:#1c1917;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.5em}
.qm-bilgi .qm-fiyat,.qm-bilgi .qm-pors{margin-top:auto}
.qm-pors{display:flex;flex-direction:column;gap:3px}
.qm-pors div{display:flex;justify-content:space-between;gap:6px;font-size:13.5px;color:#57534e}
.qm-pors span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.qm-pors b{color:var(--qm);font-weight:800;white-space:nowrap}
.qm-bos{text-align:center;color:#57534e;padding:44px 10px;font-size:15px}
.qm-alt{text-align:center;color:#57534e;font-size:13px;padding:16px 16px 48px;max-width:1080px;margin:8px auto 0;border-top:1px solid #ece4d8;line-height:1.5}
.qm-tarih{font-size:12px;color:#78716c;margin-top:4px}
.qm-yukari{position:fixed;right:16px;bottom:18px;width:48px;height:48px;border-radius:999px;border:0;background:var(--qm);color:#fff;box-shadow:0 6px 18px rgba(0,0,0,.22);display:grid;place-items:center;z-index:30;cursor:pointer}
.qm-perde{position:fixed;inset:0;background:rgba(28,25,23,.72);z-index:50;display:flex;align-items:flex-end;justify-content:center;animation:qmBelir .15s ease-out}
@media(min-width:640px){.qm-perde{align-items:center;padding:24px}}
.qm-buyuk{position:relative;background:#fff;width:100%;max-width:520px;border-radius:24px 24px 0 0;overflow:hidden;animation:qmYuksel .22s ease-out;max-height:92dvh;display:flex;flex-direction:column}
@media(min-width:640px){.qm-buyuk{border-radius:24px}}
.qm-buyuk-gorsel{aspect-ratio:4/3;background:#f3eee6;flex:0 0 auto;position:relative}
.qm-buyuk-bilgi{padding:16px 18px 26px;overflow:auto}
.qm-buyuk-bilgi h3{font-family:${SERIF};font-size:24px;font-weight:700;margin:8px 0 10px;color:#1c1917}
.qm-buyuk-bilgi .qm-fiyat{font-size:22px}
.qm-buyuk-bilgi .qm-pors div{font-size:16px;padding:8px 0;border-bottom:1px dashed #ece4d8}
.qm-buyuk-bilgi .qm-aciklama{display:block;-webkit-line-clamp:unset;font-size:15px;line-height:1.5;color:#57534e;margin:-2px 0 14px}
.qm-tutamac{position:absolute;top:8px;left:50%;transform:translateX(-50%);width:42px;height:5px;border-radius:9px;background:rgba(255,255,255,.85);z-index:2}
@media(min-width:640px){.qm-tutamac{display:none}}
.qm-kapat{position:absolute;top:12px;right:12px;width:40px;height:40px;border-radius:999px;border:0;background:rgba(255,255,255,.95);display:grid;place-items:center;z-index:3;box-shadow:0 2px 8px rgba(0,0,0,.15);cursor:pointer;color:#1c1917}
.qm-iskelet{background:linear-gradient(90deg,#eee6da 25%,#f7f2ea 50%,#eee6da 75%);background-size:200% 100%;animation:qmParilti 1.2s infinite linear;border-radius:10px}
.qm-durum{min-height:100dvh;display:grid;place-items:center;padding:24px;text-align:center;background:#faf7f2;font-family:${SANS}}
.qm-durum-kart{background:#fff;border-radius:22px;padding:30px 24px;max-width:380px;box-shadow:0 10px 30px rgba(0,0,0,.08);color:#44403c}
.qm-durum-kart h1{font-family:${SERIF};font-size:22px;margin:12px 0 6px;color:#1c1917}
@keyframes qmBelir{from{opacity:0}to{opacity:1}}
@keyframes qmYuksel{from{transform:translateY(28px);opacity:.6}to{transform:none;opacity:1}}
@keyframes qmParilti{from{background-position:200% 0}to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){.qm *{animation:none!important;transition:none!important}}
`;

type Kaynak = { tur: "adres"; src: string } | { tur: "personel"; yukle: () => Promise<string>; anahtar: string } | null;

/** Görsel: yüklenene dek parıltılı zemin; yoksa / bozuksa baş harfli yer tutucu (ad her zaman kartta yazılı) */
const Gorsel: React.FC<{ kaynak: Kaynak; ad: string; renk: string; buyuk?: boolean; kucuk?: boolean }> = ({ kaynak, ad, renk, buyuk, kucuk }) => {
  const [adres, setAdres] = useState<string | null>(kaynak?.tur === "adres" ? kaynak.src : null);
  const [bozuk, setBozuk] = useState(false);
  const [yuklendi, setYuklendi] = useState(false);
  const panahtar = kaynak?.tur === "personel" ? kaynak.anahtar : "";
  useEffect(() => {
    if (kaynak?.tur !== "personel") return;
    let iptal = false;
    kaynak.yukle().then((a) => { if (!iptal) setAdres(a); }).catch(() => { if (!iptal) setBozuk(true); });
    return () => { iptal = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panahtar]);
  if (!kaynak || bozuk) {
    return (
      <div className="qm-yer" style={{ background: acikTon(renk, 0.1), color: acikTon(renk, 0.55), fontSize: buyuk ? 84 : kucuk ? 34 : 46 }} aria-hidden>
        {basHarf(ad)}
        {!kucuk && <IconToolsKitchen2 size={buyuk ? 26 : 16} stroke={1.6} />}
      </div>
    );
  }
  return (
    <>
      {!yuklendi && <div className="qm-iskelet qm-dolgu" aria-hidden />}
      {adres && <img src={adres} alt={ad} loading={buyuk ? "eager" : "lazy"} decoding="async" className={yuklendi ? "qm-img yuklendi" : "qm-img"} onLoad={() => setYuklendi(true)} onError={() => setBozuk(true)} />}
    </>
  );
};

const Rozet: React.FC = () => <span className="qm-rozet"><IconStarFilled size={11} />Öne çıkan</span>;
const fiyatEtiketi = (u: AcikUrun) => (u.porsiyonlar.length ? u.porsiyonlar.map((p) => `${p.ad} ${paraYazisi(p.fiyat)}`).join(", ") : paraYazisi(u.fiyat));

/** Kartta: tek fiyat ya da porsiyon satırları */
const Fiyatlar: React.FC<{ u: AcikUrun }> = ({ u }) =>
  u.porsiyonlar.length ? (
    <div className="qm-pors">{u.porsiyonlar.map((p, i) => <div key={i}><span>{p.ad}</span><b>{paraYazisi(p.fiyat)}</b></div>)}</div>
  ) : <div className="qm-fiyat">{paraYazisi(u.fiyat)}</div>;

/** Listede: tek fiyat ya da porsiyon çipleri */
const ListeFiyat: React.FC<{ u: AcikUrun }> = ({ u }) =>
  u.porsiyonlar.length ? (
    <div className="qm-pcipler">{u.porsiyonlar.map((p, i) => <span key={i} className="qm-pcip">{p.ad}<b>{paraYazisi(p.fiyat)}</b></span>)}</div>
  ) : <div className="qm-fiyat">{paraYazisi(u.fiyat)}</div>;

export const QrMenuPage: React.FC = () => {
  const arama = useMemo(() => new URLSearchParams(window.location.search), []);
  const m = arama.get("m") || "";
  const k = arama.get("k") || "";
  const onizleme = arama.get("onizleme") === "1";
  const masa = (arama.get("masa") || "").slice(0, 60);
  const [menu, setMenu] = useState<AcikMenu | null>(null);
  const [hata, setHata] = useState<{ mesaj: string; kapali: boolean } | null>(null);
  const [ara, setAra] = useState("");
  const [aktif, setAktif] = useState(0);
  const [secili, setSecili] = useState<AcikUrun | null>(null);
  const [yukari, setYukari] = useState(false);
  const [kapakYok, setKapakYok] = useState(false);
  const bolumler = useRef<(HTMLElement | null)[]>([]);
  const serit = useRef<HTMLDivElement>(null);
  const ust = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!onizleme && (!m || !k)) { setHata({ mesaj: "Menü adresi eksik. Masadaki QR kodu yeniden okutun.", kapali: false }); return; }
    (onizleme ? QrMenuService.onizleme() : QrMenuAcik.menu(m, k)).then(setMenu)
      .catch((e: any) => setHata({ mesaj: e?.kod === "KAPALI" ? "Menü şu an yayında değil." : e?.message || "Menü alınamadı.", kapali: e?.kod === "KAPALI" }));
  }, [m, k, onizleme]);

  // Sekme başlığı + tarayıcı çubuğu rengi
  useEffect(() => {
    if (!menu) return;
    const eski = document.title;
    document.title = `${menu.baslik} · Menü`;
    let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
    const eskiRenk = meta?.content;
    if (!meta) { meta = document.createElement("meta"); meta.name = "theme-color"; document.head.appendChild(meta); }
    meta.content = "#faf7f2";
    return () => { document.title = eski; if (meta) meta.content = eskiRenk || ""; };
  }, [menu]);

  const sorgu = aramaMetni(ara);
  const gruplar = useMemo(() => {
    if (!menu) return [];
    if (!sorgu) return menu.gruplar;
    // Arama ad ve açıklamada (§19 QA2)
    return menu.gruplar.map((g) => ({ ...g, urunler: g.urunler.filter((u) => aramaMetni(u.ad).includes(sorgu) || (!!u.aciklama && aramaMetni(u.aciklama).includes(sorgu))) })).filter((g) => g.urunler.length);
  }, [menu, sorgu]);
  const oneCikanlar = useMemo(() => (menu ? menu.gruplar.flatMap((g) => g.urunler.filter((u) => u.one)) : []), [menu]);

  // Kaydırınca etkin grup (yapışkan üst çubuğun altına gelen son bölüm) + başa dön düğmesi
  useEffect(() => {
    let kare = 0;
    const bak = () => {
      kare = 0;
      setYukari(window.scrollY > 700);
      if (sorgu) return;
      const sinir = (ust.current?.getBoundingClientRect().bottom || 0) + 24;
      let i = 0;
      bolumler.current.forEach((b, j) => { if (b && b.getBoundingClientRect().top <= sinir) i = j; });
      setAktif(i);
    };
    const f = () => { if (!kare) kare = requestAnimationFrame(bak); };
    window.addEventListener("scroll", f, { passive: true });
    bak();
    return () => { window.removeEventListener("scroll", f); if (kare) cancelAnimationFrame(kare); };
  }, [gruplar, sorgu]);

  // Etkin çip şeridin ortasına
  useEffect(() => {
    const s = serit.current;
    const c = s?.children[aktif] as HTMLElement | undefined;
    if (s && c) s.scrollTo({ left: c.offsetLeft - s.clientWidth / 2 + c.clientWidth / 2, behavior: "smooth" });
  }, [aktif]);

  // Büyük görünüm: Esc kapatır, arka sayfa kaymaz
  useEffect(() => {
    if (!secili) return;
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") setSecili(null); };
    window.addEventListener("keydown", f);
    const eski = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", f); document.body.style.overflow = eski; };
  }, [secili]);

  const gruba = (i: number) => {
    const b = bolumler.current[i];
    if (!b) return;
    const ustH = ust.current?.getBoundingClientRect().height || 0;
    window.scrollTo({ top: b.getBoundingClientRect().top + window.scrollY - ustH - 4, behavior: "smooth" });
  };
  const kaynak = (u: AcikUrun): Kaynak => {
    if (!u.resim) return null;
    if (m && k) return { tur: "adres", src: QrMenuAcik.resimAdresi(m, k, u.id, u.resim) };
    const v = u.resim;
    return onizleme ? { tur: "personel", anahtar: `${u.id}:${v}`, yukle: () => QrMenuService.resimBlob(u.id, v) } : null;
  };

  if (hata) {
    return (
      <div className="qm-durum"><style>{CSS}</style>
        <div className="qm-durum-kart">
          <IconToolsKitchen2 size={40} color="#9a3412" stroke={1.5} />
          <h1>{hata.kapali ? "Menü yayında değil" : "Menü açılamadı"}</h1>
          <div>{hata.kapali ? "İşletme menüsünü şu an yayınlamıyor. Lütfen personelden menüyü isteyin." : hata.mesaj}</div>
        </div>
      </div>
    );
  }

  const renk = menu?.renk || "#9a3412";
  const stil = { ["--qm" as any]: renk, ["--qm-acik" as any]: acikTon(renk, 0.07), ["--qm-orta" as any]: acikTon(renk, 0.18) } as React.CSSProperties;

  if (!menu) {
    return (
      <div className="qm" style={stil} aria-busy="true"><style>{CSS}</style>
        <div className="qm-bas"><div className="qm-bas-ic"><div className="qm-iskelet" style={{ width: 82, height: 82, borderRadius: 22 }} /><div className="qm-iskelet" style={{ width: 210, height: 32 }} /><div className="qm-iskelet" style={{ width: 70, height: 12 }} /></div></div>
        <div className="qm-govde"><div className="qm-liste" style={{ marginTop: 24 }}>
          {Array.from({ length: 5 }).map((_, i) => <div key={i} className="qm-satir" style={{ cursor: "default" }}>
            <div className="qm-satir-metin"><div className="qm-iskelet" style={{ height: 16, width: "70%" }} /><div className="qm-iskelet" style={{ height: 16, width: "35%" }} /></div>
            <div className="qm-satir-gorsel qm-iskelet" /></div>)}
        </div></div>
      </div>
    );
  }

  const liste = menu.gorunum !== "kart";
  const logo = menu.logo ? (m && k ? QrMenuAcik.logoAdresi(m, k, menu.logo) : null) : null;
  const kapak = menu.kapak && !kapakYok ? (m && k ? QrMenuAcik.kapakAdresi(m, k, menu.kapak) : null) : null;
  const logoOge = logo ? <img className="qm-logo" src={logo} alt="" /> : onizleme && menu.logo ? <BlobGorsel yukle={() => QrMenuService.logoBlob(menu.logo!)} anahtar={`l${menu.logo}`} className="qm-logo" /> : null;
  const kapakVar = !!kapak || (onizleme && !!menu.kapak && !(m && k) && !kapakYok);
  const guncel = new Date(menu.guncel).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const urunSayisi = menu.gruplar.reduce((t, g) => t + g.urunler.length, 0);

  const urunDugmesi = (u: AcikUrun) => liste ? (
    <button key={u.id} type="button" className="qm-satir" onClick={() => setSecili(u)} aria-label={`${u.ad}, ${fiyatEtiketi(u)}`}>
      <div className="qm-satir-metin">
        {u.one && <Rozet />}
        <div className="qm-satir-ad">{u.ad}</div>
        {u.aciklama && <div className="qm-aciklama">{u.aciklama}</div>}
        <ListeFiyat u={u} />
      </div>
      {u.resim ? <div className="qm-satir-gorsel"><Gorsel kaynak={kaynak(u)} ad={u.ad} renk={renk} kucuk /></div> : null}
    </button>
  ) : (
    <button key={u.id} type="button" className="qm-kart" onClick={() => setSecili(u)} aria-label={`${u.ad}, ${fiyatEtiketi(u)}`}>
      <div className="qm-gorsel">{u.one && <Rozet />}<Gorsel kaynak={kaynak(u)} ad={u.ad} renk={renk} /></div>
      <div className="qm-bilgi"><div className="qm-ad">{u.ad}</div>{u.aciklama && <div className="qm-aciklama">{u.aciklama}</div>}<Fiyatlar u={u} /></div>
    </button>
  );

  return (
    <div className="qm" style={stil}>
      <style>{CSS}</style>
      {onizleme && <div className="qm-onizleme"><IconEye size={16} />Önizleme{menu.acik ? " · menü yayında" : " · menü yayında değil, yalnız siz görüyorsunuz"}</div>}

      {kapakVar ? (
        <header className="qm-kapak">
          {kapak ? <img src={kapak} alt="" onError={() => setKapakYok(true)} /> : <BlobGorsel yukle={() => QrMenuService.kapakBlob(menu.kapak!)} anahtar={`k${menu.kapak}`} />}
          <div className="qm-kapak-ic">
            {logoOge}
            <div style={{ minWidth: 0 }}>
              <h1 className="qm-baslik">{menu.baslik}</h1>
              <div className="qm-etiket">MENÜ</div>
              {masa && <div className="qm-masa">{masa}</div>}
            </div>
          </div>
        </header>
      ) : (
        <header className="qm-bas">
          <div className="qm-bas-ic">
            {logoOge}
            <h1 className="qm-baslik">{menu.baslik}</h1>
            <div className="qm-etiket">MENÜ</div>
            {masa && <div className="qm-masa">{masa}</div>}
          </div>
        </header>
      )}
      {menu.not && <div className="qm-not"><div><IconInfoCircle size={17} />{menu.not}</div></div>}

      <div className="qm-ust" ref={ust}>
        <div className="qm-ust-ic">
          <label className="qm-ara">
            <IconSearch size={18} />
            <input type="search" placeholder={`Menüde ara (${urunSayisi} ürün)`} aria-label="Menüde ara" value={ara} onChange={(e) => setAra(e.target.value)} enterKeyHint="search" spellCheck={false} autoComplete="off" />
            {ara && <button type="button" aria-label="Aramayı temizle" onClick={() => setAra("")}><IconX size={15} /></button>}
          </label>
          {!sorgu && gruplar.length > 1 && (
            <div className="qm-serit" ref={serit} role="tablist" aria-label="Menü grupları">
              {gruplar.map((g, i) => <button key={g.ad + i} type="button" role="tab" aria-selected={i === aktif} className={i === aktif ? "qm-cip aktif" : "qm-cip"} onClick={() => gruba(i)}>{g.ad}</button>)}
            </div>
          )}
        </div>
      </div>

      {/* <main> değil: uygulama teması main etiketine zemin rengi veriyor */}
      <div className="qm-govde" role="main">
        {!sorgu && oneCikanlar.length > 0 && (
          <section className="qm-one" aria-label="Öne çıkanlar">
            <h2 className="qm-grup"><IconStarFilled size={18} color={renk} style={{ alignSelf: "center" }} />Öne çıkanlar</h2>
            <div className="qm-one-serit">
              {oneCikanlar.map((u) => (
                <button key={u.id} type="button" className="qm-one-kart" onClick={() => setSecili(u)} aria-label={`Öne çıkan: ${u.ad}, ${fiyatEtiketi(u)}`}>
                  <div className="qm-gorsel"><Gorsel kaynak={kaynak(u)} ad={u.ad} renk={renk} /></div>
                  <div className="qm-bilgi"><div className="qm-ad" style={{ minHeight: 0 }}>{u.ad}</div>{u.aciklama && <div className="qm-aciklama">{u.aciklama}</div>}<ListeFiyat u={u} /></div>
                </button>
              ))}
            </div>
          </section>
        )}
        {gruplar.map((g, i) => (
          <section key={g.ad + i} ref={(el) => { bolumler.current[i] = el; }} className="qm-bolum" aria-label={g.ad}>
            <h2 className="qm-grup">{g.ad}<small>{g.urunler.length} ürün</small></h2>
            <div className={liste ? "qm-liste" : "qm-izgara"}>{g.urunler.map(urunDugmesi)}</div>
          </section>
        ))}
        {sorgu && !gruplar.length && <div className="qm-bos">“{ara}” için ürün bulunamadı.</div>}
        {!menu.gruplar.length && <div className="qm-bos">Menü hazırlanıyor. Lütfen personelden menüyü isteyin.</div>}
      </div>

      <footer className="qm-alt">
        {menu.not && <div>{menu.not}</div>}
        <div className="qm-tarih">Son güncelleme {guncel}</div>
      </footer>

      {yukari && !secili && <button type="button" className="qm-yukari" aria-label="Başa dön" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}><IconArrowUp size={20} /></button>}

      {secili && (
        <div className="qm-perde" onClick={() => setSecili(null)}>
          <div className="qm-buyuk" role="dialog" aria-modal="true" aria-label={secili.ad} onClick={(e) => e.stopPropagation()}>
            <div className="qm-tutamac" aria-hidden />
            <button type="button" className="qm-kapat" aria-label="Kapat" onClick={() => setSecili(null)}><IconX size={20} /></button>
            <div className="qm-buyuk-gorsel"><Gorsel key={secili.id} kaynak={kaynak(secili)} ad={secili.ad} renk={renk} buyuk /></div>
            <div className="qm-buyuk-bilgi">{secili.one && <Rozet />}<h3>{secili.ad}</h3>{secili.aciklama && <p className="qm-aciklama">{secili.aciklama}</p>}<Fiyatlar u={secili} /></div>
          </div>
        </div>
      )}
    </div>
  );
};

/** Önizlemede (müşteri no bilinmiyorsa) logo / kapak personel ucundan */
const BlobGorsel: React.FC<{ yukle: () => Promise<string>; anahtar: string; className?: string }> = ({ yukle, anahtar, className }) => {
  const [a, setA] = useState<string | null>(null);
  useEffect(() => {
    let iptal = false;
    yukle().then((x) => { if (!iptal) setA(x); }).catch(() => undefined);
    return () => { iptal = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anahtar]);
  return a ? <img className={className} src={a} alt="" /> : null;
};

export default QrMenuPage;
