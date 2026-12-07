import React, { useEffect, useRef, useState } from "react";
import "./urunResim.css";

/**
 * Masa ekranı / garson telefonu / misafir siparişindeki ürün görseli (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ1, S24–S25).
 * Görsel jetonlu uçtan gelir (img etiketi Authorization gönderemez): indirilir, 320×240'a küçültülüp nesne adresine çevrilir
 * (yüzlerce 1000×750 görseli telefonda çözülmüş tutmamak için). Aynı ürün + sürüm oturum boyunca bir kez indirilir; tarayıcı da
 * sürümlü adresi 7 gün önbellekte tutar. Görünür olunca yüklenir, aynı anda en çok 4 istek; başarısız görsel bir dakika denenmez.
 */
export type GorselGetir = (stokKartId: number, surum: number) => Promise<Blob>;

const KUCUK_G = 320;
const KUCUK_Y = 240;
const AYNI_ANDA = 4;
const HATA_BEKLE_MS = 60_000;

const adresler = new Map<string, Promise<string>>();
const hatalar = new Map<string, number>();
const kuyruk: (() => void)[] = [];
let suren = 0;

const sirala = <T,>(is: () => Promise<T>): Promise<T> => new Promise<T>((coz, red) => {
  const calis = () => {
    suren++;
    is().then(coz, red).finally(() => { suren--; const s = kuyruk.shift(); if (s) s(); });
  };
  if (suren < AYNI_ANDA) calis(); else kuyruk.push(calis);
});

/** Blob → küçük JPEG nesne adresi (çözülemezse asıl blob) */
async function kucult(b: Blob): Promise<string> {
  const asil = URL.createObjectURL(b);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = asil;
    await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h || (w <= KUCUK_G && h <= KUCUK_Y)) return asil;
    const k = Math.min(KUCUK_G / w, KUCUK_Y / h);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const g = c.getContext("2d");
    if (!g) return asil;
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, c.width, c.height);
    const kucuk = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
    if (!kucuk) return asil;
    URL.revokeObjectURL(asil);
    return URL.createObjectURL(kucuk);
  } catch {
    URL.revokeObjectURL(asil);
    throw new Error("Görsel çözülemedi.");
  }
}

/** Ürün görselinin nesne adresi (önbellekli); `onek` kaynağı ayırır (kasa / garson / misafir) */
export function gorselAdresi(onek: string, stokKartId: number, surum: number, getir: GorselGetir): Promise<string> {
  const a = `${onek}:${stokKartId}:${surum}`;
  const v = adresler.get(a);
  if (v) return v;
  const h = hatalar.get(a);
  if (h && Date.now() - h < HATA_BEKLE_MS) return Promise.reject(new Error("Görsel alınamadı."));
  const p = sirala(() => getir(stokKartId, surum)).then(kucult);
  adresler.set(a, p);
  p.catch(() => { adresler.delete(a); hatalar.set(a, Date.now()); });
  return p;
}

interface Ozellik {
  onek: string;
  stokKartId: number;
  surum: number;
  getir: GorselGetir;
  className?: string;
}

/** Görsel kutusu: yüklenene kadar açık zemin (yer tutar, düğme zıplamaz); alınamazsa boş kalır */
export const UrunGorseli: React.FC<Ozellik> = ({ onek, stokKartId, surum, getir, className }) => {
  const kutu = useRef<HTMLDivElement>(null);
  const [adres, setAdres] = useState<string | null>(null);
  const [gorunur, setGorunur] = useState(false);

  useEffect(() => {
    const el = kutu.current;
    if (!el || gorunur) return;
    if (typeof IntersectionObserver === "undefined") { setGorunur(true); return; }
    const io = new IntersectionObserver((g) => { if (g.some((x) => x.isIntersecting)) { setGorunur(true); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [gorunur]);

  useEffect(() => {
    if (!gorunur) return;
    let canli = true;
    setAdres(null);
    gorselAdresi(onek, stokKartId, surum, getir).then((u) => { if (canli) setAdres(u); }).catch(() => { /* boş kalır */ });
    return () => { canli = false; };
  }, [gorunur, onek, stokKartId, surum, getir]);

  return (
    <div ref={kutu} className={`urun-gorseli${className ? ` ${className}` : ""}`} data-urun-gorseli={stokKartId} data-yuklendi={adres ? "1" : "0"} aria-hidden="true">
      {adres && <img src={adres} alt="" draggable={false} />}
    </div>
  );
};
