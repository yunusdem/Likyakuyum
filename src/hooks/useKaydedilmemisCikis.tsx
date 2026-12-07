import React, { useCallback, useEffect, useRef, useState } from "react";
import { SayfaCikisUyarisiModal, useSayfaCikisUyarisi } from "../components/common/SayfaCikisUyarisiModal";
import "./useKaydedilmemisCikis.css";

export interface KaydedilmemisCikis {
  /** Ekranda kaydedilmemiş bilgi var: menüden başka sayfaya geçiş, sekme kapatma / yenileme sorulur */
  kirli: boolean;
  /** Fiş okundu / kaydedildi / temizlendi: bir sonraki çizimdeki hâl "kaydedilmiş" sayılır (aynı anda yapılan state değişiklikleri dahil) */
  kaydedildi: () => void;
  /** Ekran içinden başka belgeye geçiş (dürbün, listeden seçim, önceki / sonraki): kirliyse aynı pencereyle sorulur */
  sor: (f: () => void) => void;
  /** Ekranın kendi geçişi (kayıttan / silmeden sonra başka sayfa): sorulmadan yapılır */
  sormadan: (f: () => void) => void;
  /** Yusuf'un "Sayfadan Çıkış Uyarısı — Vazgeç / Yine de Kapat" penceresi */
  pencere: React.ReactElement;
}

/**
 * Ticari / Restoran ekranlarında kaydetmeden çıkış (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ6, S11–S13): Sarraf / Döviz / Perakende'deki
 * ortak düzen (`useSayfaCikisUyarisi` + `SayfaCikisUyarisiModal`) aynen kullanılır; burada yalnız "ne zaman kaydedilmemiş" ve ekranın kendi
 * geçişleri eklenir.
 *
 * - iz: ekranın kullanıcı girdisinin parmak izi (satırlar, cari, açıklama…; hesaplanan / sunucudan gelen yardımcı alanlar girmez).
 * - dolu: ekranda kaybedilecek bilgi var mı (S13: en az bir satır, cari ya da açıklama). Boş ekranda sorulmaz.
 * - bazli: true ise kirli için son okunan / kaydedilen hâlden (kaydedildi()) farklılık gerekir, o ana kadar kirli sayılmaz (kart düzeltme,
 *   e-Faturadan giriş önizlemesi). false ise baz yokken dolu ekran kirlidir (yeni fiş), kaydedildi() sonrası bazdan farkı aranır.
 * - yonlendirici: false ise menüden geçiş sarılmaz, yalnız sekme kapatma / yenileme uyarısı ve sor() (sayfa içinde açılan pencere: Stok Kartı;
 *   altındaki fiş ekranı da yönlendiriciyi sarıyorsa iki sarmalayıcı iç içe girmesin; açık pencere menüyü zaten örter).
 */
export function useKaydedilmemisCikis(iz: string, dolu: boolean, secenek: { bazli?: boolean; yonlendirici?: boolean } = {}): KaydedilmemisCikis {
  const { bazli = false, yonlendirici = true } = secenek;
  const [baz, setBaz] = useState<string | null>(null);
  // kaydedildi(): çağrıldığı andaki state değişiklikleri bir sonraki çizimde görünür; baz o çizimden alınır (çağrının yapıldığı
  // çizimin etkisinde alınsaydı eski hâl baz olurdu)
  const [nesil, setNesil] = useState(0);
  const nesilRef = useRef(0);
  nesilRef.current = nesil;
  const istenen = useRef(0);
  useEffect(() => {
    if (istenen.current && nesil >= istenen.current) { istenen.current = 0; setBaz(iz); }
  });
  const kirli = dolu && (baz === null ? !bazli : iz !== baz);
  const kirliRef = useRef(kirli);
  kirliRef.current = kirli;

  // sormadan: uyarı bir çizimlik kapatılır (yönlendirici eski hâline döner), geçiş ondan sonra yapılır
  const [serbest, setSerbest] = useState(false);
  const uyari = useSayfaCikisUyarisi(yonlendirici && kirli && !serbest);
  useEffect(() => {
    if (yonlendirici || !kirli) return undefined;
    const f = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; return ""; };
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [yonlendirici, kirli]);
  const bekleyen = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!serbest) return;
    const f = bekleyen.current;
    bekleyen.current = null;
    setSerbest(false);
    f?.();
  }, [serbest]);
  const [yerel, setYerel] = useState<(() => void) | null>(null);

  const kaydedildi = useCallback(() => { istenen.current = nesilRef.current + 1; setNesil((n) => n + 1); }, []);
  const sormadan = useCallback((f: () => void) => {
    if (!kirliRef.current) { f(); return; }
    bekleyen.current = f;
    setSerbest(true);
  }, []);
  const sor = useCallback((f: () => void) => {
    if (!kirliRef.current) { f(); return; }
    setYerel(() => f);
  }, []);

  // Pencere açıkken body sınıfı: başka pencerenin üstündeyse alttakini de karartır (useKaydedilmemisCikis.css)
  const acik = uyari.acik || !!yerel;
  useEffect(() => {
    if (!acik) return undefined;
    document.body.classList.add("kaydedilmemis-cikis-acik");
    return () => document.body.classList.remove("kaydedilmemis-cikis-acik");
  }, [acik]);

  const pencere = (
    <SayfaCikisUyarisiModal
      acik={acik}
      vazgec={() => { uyari.vazgec(); setYerel(null); }}
      yineDeKapat={() => {
        if (yerel) { const f = yerel; setYerel(null); sormadan(f); }
        else uyari.yineDeKapat();
      }}
    />
  );
  return { kirli, kaydedildi, sor, sormadan, pencere };
}
