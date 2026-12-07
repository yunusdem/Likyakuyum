import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Alert, Badge, Button, Card, Form, Modal, Table } from "react-bootstrap";
import { Link, useSearchParams } from "react-router-dom";
import { EbelgeKaynakDetay, EbelgeKaynakSatiri, ebelgeService, ebelgeTutar } from "../../services/ebelgeService";
import { BelgeService } from "../../services/belgeService";
import { useUrunOzellikleri } from "../../hooks/useUrunOzellikleri";
import './ebelgeKaynak.css';

const bugun = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const tarihYaz = (t: string) => t?.slice(0, 10).split('-').reverse().join('.');
type Kaynak = '' | 'FATURA' | 'IRSALIYE' | 'GIDER' | 'DOVIZ' | 'PERAKENDE_SATIS' | 'PERAKENDE_ALIS' | 'TICARI_SATIS';
const KAYNAKLAR: Kaynak[] = ['FATURA', 'IRSALIYE', 'GIDER', 'DOVIZ', 'PERAKENDE_SATIS', 'PERAKENDE_ALIS', 'TICARI_SATIS'];
// Süzgeç seçenekleri ve ait oldukları ürün özelliği: lisansta kapalı ürünün seçeneği gösterilmez
const KAYNAK_SECENEKLERI: { deger: Exclude<Kaynak, ''>; ad: string; grup: 'sarraf' | 'doviz' | 'perakende' | 'ticari' }[] = [
  { deger: 'FATURA', ad: 'Sarraf Satış', grup: 'sarraf' }, { deger: 'GIDER', ad: 'Sarraf Alış (e-Gider)', grup: 'sarraf' },
  { deger: 'IRSALIYE', ad: 'Sarraf e-İrsaliye', grup: 'sarraf' }, { deger: 'DOVIZ', ad: 'e-Döviz fişi', grup: 'doviz' },
  { deger: 'PERAKENDE_SATIS', ad: 'Perakende Satış', grup: 'perakende' }, { deger: 'PERAKENDE_ALIS', ad: 'Perakende Alış (e-Gider)', grup: 'perakende' },
  { deger: 'TICARI_SATIS', ad: 'Ticari Satış', grup: 'ticari' },
];

const key = (k: { evrakTuru: number; belgeId: number; belgeTuru: number; belgeNo?: string }) => `${k.evrakTuru}:${k.belgeId}:${k.belgeTuru}${k.evrakTuru === 99 && k.belgeNo ? ':' + k.belgeNo.trim() : ''}`;
const turAdi = (k: { kaynak?: string; belgeTuru: number }) =>
  k.kaynak === 'DOVIZ' ? 'e-Döviz'
    // Perakende fişi (docs/PERAKENDE_EBELGE_YOL_HARITASI.md): belgeTuru = fiş tipi
    : k.kaynak === 'PERAKENDE' ? ({ 0: 'Perakende Alış (e-Gider)', 1: 'Perakende Satış', 2: 'Perakende İade' }[k.belgeTuru] || 'Perakende')
    // Ticari satış fişi (docs/TICARI_ISLEMLER_YOL_HARITASI.md): Perakende tablolarından, yalnız satış
    : k.kaynak === 'TICARI' ? 'Ticari Satış'
    // Sarraf fişi: belgeTuru 1 satış, 2 e-İrsaliye seçili satış, 3 alış (e-Gider)
    : k.kaynak === 'SARRAF' ? ({ 1: 'Sarraf Satış', 2: 'Sarraf Satış (e-İrsaliye)', 3: 'Sarraf Alış (e-Gider)' }[k.belgeTuru] || 'Sarraf')
    : ({ 0: 'Fatura', 1: 'Fatura', 2: 'e-İrsaliye', 3: 'e-Gider' }[k.belgeTuru] || `Tür ${k.belgeTuru}`);
// Ekranda yalnızca Gönderildi / Gönderilmedi / Hatalı gösterilir; arka plandaki kilit durumları
// (KONTROL_GEREKLI, BELIRSIZ, GONDERILIYOR…) "Hatalı" rozetiyle görünür. Bkz. docs/ebelge-revizyon.md K6
// İptal edilen fişler (docs/EBELGE_IPTAL_YOL_HARITASI.md K2, 4.2e): iptal durumları kendi rozetiyle görünür. IPTAL_PORTAL: kuyum
// fişi iptal edildi ama e-Fatura / e-İrsaliye GİB'de duruyor (portaldan iptal / ret); IPTAL_FIS: belgesi gönderilmemiş fiş iptal edildi
const IPTAL_ROZETLERI: Record<string, { bg: string; text: string; etiket: string }> = {
  IPTAL_PORTAL: { bg: 'warning-subtle', text: 'warning', etiket: 'Portaldan iptal edilmeli' },
  IPTAL_FIS: { bg: 'secondary-subtle', text: 'secondary', etiket: 'Fiş iptal edildi' },
  IPTAL_GONDERILECEK: { bg: 'warning-subtle', text: 'warning', etiket: 'İptal — gönderilecek' },
  IPTAL_EDILIYOR: { bg: 'info-subtle', text: 'info', etiket: 'İptal ediliyor' },
  IPTAL: { bg: 'secondary-subtle', text: 'secondary', etiket: 'İptal edildi' },
  IPTAL_BELIRSIZ: { bg: 'danger-subtle', text: 'danger', etiket: 'İptal sonucu alınamadı' },
  // Veri aktarımı (docs/VERITABANI_TASIMA_YOL_HARITASI.md §14.6 S2): eski programla e-Döviz gönderilmemiş müşterinin aktarılan fişleri
  ESKI_DONEM: { bg: 'secondary-subtle', text: 'secondary', etiket: 'Eski program dönemi' },
};
// Ekrandaki dört durum (docs/KAYNAK_ALTIN_SIFRELER_YOL_HARITASI.md K1): Hazır / Gönderilmedi / Gönderildi / İptal (+ Eski program dönemi).
// Sunucu gorunenDurum'u verir; eski sunucu yanıtında (alan yoksa) aynı kural burada uygulanır.
type GorunenDurum = NonNullable<EbelgeKaynakSatiri['gorunenDurum']>;
const GORUNEN_ROZET: Record<GorunenDurum, { bg: string; text: string; etiket: string }> = {
  HAZIR: { bg: 'primary-subtle', text: 'primary', etiket: 'Hazır' },
  GONDERILMEDI: { bg: 'danger-subtle', text: 'danger', etiket: 'Gönderilmedi' },
  GONDERILDI: { bg: 'info-subtle', text: 'info', etiket: 'Gönderildi' },
  IPTAL: { bg: 'secondary-subtle', text: 'secondary', etiket: 'İptal' },
  ESKI_DONEM: IPTAL_ROZETLERI.ESKI_DONEM,
};
const gorunenDurum = (k: EbelgeKaynakSatiri): GorunenDurum => k.gorunenDurum || (
  k.durum === 'ESKI_DONEM' ? 'ESKI_DONEM' : String(k.durum || '').startsWith('IPTAL') || Number(k.fisIptal) === 1 ? 'IPTAL'
    : k.durum === 'GONDERILDI' ? 'GONDERILDI' : k.secilebilir && !String(k.hata || '').trim() ? 'HAZIR' : 'GONDERILMEDI');
/** İptal rozetinin altındaki ayrıntı ("Portaldan iptal edilmeli" …); düz "İptal edildi" tekrar yazılmaz */
const iptalAyrinti = (k: EbelgeKaynakSatiri) => IPTAL_ROZETLERI[k.durum] && k.durum !== 'IPTAL' && k.durum !== 'ESKI_DONEM' ? IPTAL_ROZETLERI[k.durum].etiket
  : Number(k.fisIptal) === 1 && !String(k.durum || '').startsWith('IPTAL') ? 'Fiş iptal edildi' : '';
/** Satırın nedeni (kısa satırda, tamamı tıklayınca): kayıtlı hata, yoksa engel; gönderilmiş belgenin "gönderilmiş" engeli yazılmaz */
const satirNedeni = (k: EbelgeKaynakSatiri, g: GorunenDurum) => g === 'GONDERILDI' ? '' : String(k.hata || k.engel || '').trim();
const iptalDurumuMu = (durum: string) => String(durum || '').startsWith('IPTAL');
/** Tablo yüksekliği ilk 10 satıra göre (K2): daha fazlası içeride kayar, başlık sabit kalır */
const GORUNEN_SATIR = 10;
function useOnSatirYuksekligi(deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  const [yukseklik, setYukseklik] = useState<number | undefined>();
  useLayoutEffect(() => {
    const olc = () => {
      const kutu = ref.current; if (!kutu) return;
      const satirlar = kutu.querySelectorAll<HTMLTableRowElement>('tbody > tr');
      if (satirlar.length <= GORUNEN_SATIR) { setYukseklik(undefined); return; }
      let h = kutu.querySelector('thead')?.getBoundingClientRect().height || 0;
      for (let i = 0; i < GORUNEN_SATIR; i++) h += satirlar[i].getBoundingClientRect().height;
      // Kenarlık ve dar ekranda tablo taşınca çıkan yatay kaydırma çubuğu da yükseklikten yer (10. satır kesilmesin)
      setYukseklik(Math.ceil(h + kutu.offsetHeight - kutu.clientHeight));
    };
    olc();
    // Yazı tipi yüklenince / satır kaydırılınca satır boyu değişir: tabloyu izleyip yeniden ölç
    const izleyici = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(olc) : null;
    const tablo = ref.current?.querySelector('table');
    if (izleyici && tablo) izleyici.observe(tablo);
    window.addEventListener('resize', olc);
    return () => { izleyici?.disconnect(); window.removeEventListener('resize', olc); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return { ref, style: yukseklik ? { maxHeight: yukseklik } : undefined };
}
/** Aynı yazıyı taşıyan satırları sayısıyla gruplar (K3: uzun nedenler üstte bir kez) */
const grupla = <T,>(dizi: T[], anahtar: (x: T) => string) => {
  const m = new Map<string, number>();
  for (const x of dizi) { const a = anahtar(x); if (a) m.set(a, (m.get(a) || 0) + 1); }
  return [...m.entries()].map(([metin, adet]) => ({ metin, adet })).sort((a, b) => b.adet - a.adet);
};
/** Gönder cevabının sonuç yazısı: iptal fişte belge + iptal ya da yalnız iptal gider */
const gonderSonucu = (durum?: string) => durum === 'IPTAL' ? 'İptal edildi' : durum === 'IPTAL_EDILIYOR' ? 'İptal ediliyor' : 'Gönderildi';
export default function EBelgeKaynakPage() {
  const ozellik = useUrunOzellikleri();
  const secenekler = KAYNAK_SECENEKLERI.filter(s => ozellik[s.grup]);
  // "Tümü" seçiliyken sunucu yalnız lisanstaki fiş gruplarını listeler; hepsi açıksa parametre gönderilmez
  const gruplar = (['sarraf', 'doviz', 'perakende', 'ticari'] as const).filter(g => ozellik[g]);
  const [kayitlar, setKayitlar] = useState<EbelgeKaynakSatiri[]>([]);
  // Sayfalama yok (K2): süzgece uyan bütün fişler (sunucu en çok 2.000 verir; kesildi ise tarih aralığı daraltılmalı)
  const [toplam, setToplam] = useState(0); const [kesildi, setKesildi] = useState(false);
  // Gönder / Sil ilerlemesi (K2: "12 / 50") ve tıklanıp tamamı açılan nedenler (K3)
  const [ilerleme, setIlerleme] = useState<{ islem: string; bitti: number; toplam: number } | null>(null);
  const [acik, setAcik] = useState<Record<string, boolean>>({});
  // e-Banka > Tahsilat / Ödeme Mutabakatı'ndaki "Fatura kes" bu ekranı ?kaynak=&tarih=&ara= ile açar; parametre yoksa davranış değişmez
  const [parametreler] = useSearchParams();
  const pKaynakHam = (KAYNAKLAR.includes((parametreler.get('kaynak') || '') as Kaynak) ? parametreler.get('kaynak') : '') as Kaynak;
  // Döviz ürününde (sarraf fişleri lisansta yok) Kaynak "e-Döviz fişi" seçili açılır; adres parametresi varsa o öncelikli
  const pKaynak: Kaynak = secenekler.some(s => s.deger === pKaynakHam) ? pKaynakHam : (ozellik.doviz && !ozellik.sarraf ? 'DOVIZ' : '');
  const pTarih = /^\d{4}-\d{2}-\d{2}$/.test(parametreler.get('tarih') || '') ? parametreler.get('tarih')! : '';
  const [arama, setArama] = useState(parametreler.get('ara') || ''); const [durum, setDurum] = useState('');
  const [kaynak, setKaynak] = useState<Kaynak>(pKaynak); const [ilk, setIlk] = useState(pTarih || bugun); const [son, setSon] = useState(pTarih || bugun);
  const [busy, setBusy] = useState(false); const [hata, setHata] = useState('');
  const [secili, setSecili] = useState<string[]>([]);
  const [dovizTipi, setDovizTipi] = useState(''); const [listelendi, setListelendi] = useState(false);
  const [sonuclar, setSonuclar] = useState<Record<string, { no: string; durum: string; mesaj: string }>>({});
  const [detay, setDetay] = useState<EbelgeKaynakDetay | null>(null);
  const [pdf, setPdf] = useState<{ url: string; no: string; html?: string | null } | null>(null);
  const requestId = useRef(0);
  // ?sec=<evrakTuru>:<belgeId>: mutabakattan gelinen fiş listede bulunup seçili gelir (bir kez)
  const pSec = /^\d+:\d+$/.test(parametreler.get('sec') || '') ? parametreler.get('sec')! : '';
  const secUygulandi = useRef(false); const [secBilgi, setSecBilgi] = useState<{ tur: 'info' | 'warning'; metin: string } | null>(null);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf.url); }, [pdf]);
  // Dışarıdan süzgeçle açıldıysa liste kendiliğinden gelir
  useEffect(() => { if (pKaynak || pTarih || parametreler.get('ara')) void yukle(); /* yalnızca açılışta */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const yukle = async () => {
    const id = ++requestId.current;
    setSecili([]); setAcik({});
    if (ilk && son && ilk > son) { setBusy(false); setHata('İlk tarih, son tarihten sonra olamaz.'); return; }
    setBusy(true); setHata(''); setListelendi(true);
    try { const data = await ebelgeService.kaynakListe({ arama: arama.trim() || undefined, durum: durum || undefined,
      kaynak: kaynak || undefined, gruplar: !kaynak && gruplar.length < 4 ? gruplar.join(',') || 'yok' : undefined, belgeTuru: kaynak === 'DOVIZ' && dovizTipi ? Number(dovizTipi) : undefined,
      // Tam belge numarası (3 harf + 13 hane) yazıldıysa tarih aralığına bakılmadan doğrudan bulunur.
      ...(/^[A-Za-z0-9]{3}\d{13}$/.test(arama.trim()) ? {} : { baslangicTarihi: ilk || undefined, bitisTarihi: son || undefined }) });
      if (id === requestId.current) { setKayitlar(data.kayitlar); setToplam(data.toplam); setKesildi(!!data.kesildi);
        if (pSec && !secUygulandi.current) { secUygulandi.current = true;
          const k = data.kayitlar.find(r => `${r.evrakTuru}:${r.belgeId}` === pSec);
          if (k && k.secilebilir) { setSecili([key(k)]); setSecBilgi({ tur: 'info', metin: `${k.belgeNo} fişi seçildi (${k.unvan}, ${ebelgeTutar(k.tutar, k.paraBirimi)}). Fatura fişin bilgileriyle oluşturulur; kontrol edip Gönder'e basın.` }); }
          else setSecBilgi({ tur: 'warning', metin: k ? `${k.belgeNo} fişi gönderilemez: ${k.engel || k.hata || 'seçilemiyor'}` : 'Banka hareketinin fişi bu listede bulunamadı; tarih ve kaynak süzgecini kontrol edin.' }); } }
    } catch (e: any) { if (id === requestId.current) { setKayitlar([]); setToplam(0); setKesildi(false); setHata(e.message || 'Kaynak belgeler alınamadı.'); } }
    finally { if (id === requestId.current) setBusy(false); }
  };
  const detayAc = async (k: EbelgeKaynakSatiri) => {
    setBusy(true); setHata('');
    try { setDetay(await ebelgeService.kaynakDetay(k)); }
    catch (e: any) { setHata(e.message || 'Fiş açılamadı.'); }
    finally { setBusy(false); }
  };
  const pdfAc = async (k: EbelgeKaynakSatiri) => {
    setBusy(true); setHata('');
    try {
      // e-Döviz fişi: Belge modülünün GİB düzenindeki PDF'i (ETTN'li ve gönderilmişse ICE resmî PDF'i). Bkz. docs/belgeverapor.md
      if (k.kaynak === 'DOVIZ') { setPdf({ url: (await BelgeService.pdfBlobUrl({ fisId: k.belgeId, belgeNo: k.belgeNo })).url, no: k.belgeNo }); return; }
      // Gönderilmiş belgede ICE'deki belgenin kendisi (Giden kutusundaki önizleme); gönderilmemişte faturanın ön görüntüsü
      const g = k.uuid && k.durum === 'GONDERILDI' ? await ebelgeService.getGidenOnizleme(k.uuid) : await ebelgeService.kaynakPdf(k);
      setPdf({ url: g.url, no: k.belgeNo, html: g.html });
    }
    catch (e: any) { setHata(e.message || 'PDF önizlemesi açılamadı.'); }
    finally { setBusy(false); }
  };
  // Tek adım: her belge arka planda önce test edilir (mükellefiyet + doğrulama + parmak izi),
  // test geçerse aynı parmak iziyle gönderilir. Kullanıcıya ara adım gösterilmez.
  const gonder = async () => {
    setBusy(true); setHata(''); setSonuclar({});
    // ICE bir seride numarayı sırayla kabul eder (büyük numara gidince küçüğü bir daha gönderilemez): küçük numaradan büyüğe gönderilir
    const gidecekler = kayitlar.filter(r => r.secilebilir && secili.includes(key(r))).sort((a, b) => a.belgeNo.localeCompare(b.belgeNo));
    setIlerleme({ islem: 'Gönderiliyor', bitti: 0, toplam: gidecekler.length });
    for (const [i, k] of gidecekler.entries()) {
      setIlerleme({ islem: 'Gönderiliyor', bitti: i, toplam: gidecekler.length });
      setSonuclar(o => ({ ...o, [key(k)]: { no: k.belgeNo, durum: 'Gönderiliyor', mesaj: '' } }));
      try { const hazir = await ebelgeService.kaynakHazirla(k);
        // KDV'li sarraf alışı: kullanıcı onaylarsa KDV 0 olarak gönderilir (docs/E_GIDER_YOL_HARITASI.md K9)
        if (hazir.uyari && !window.confirm(`${hazir.belgeNo || k.belgeNo}: ${hazir.uyari}\n\nYine de gönderilsin mi?`)) {
          setSonuclar(o => ({ ...o, [key(k)]: { no: k.belgeNo, durum: 'Atlandı', mesaj: 'Gönderilmedi (KDV uyarısı onaylanmadı).' } }));
          continue;
        }
        const cevap = await ebelgeService.kaynakGonder(hazir.uyari ? { ...hazir, kdvSifir: true } : hazir);
        setSonuclar(o => ({ ...o, [key(k)]: { no: k.belgeNo, durum: gonderSonucu(cevap.durum), mesaj: cevap.mesaj } }));
      } catch (e: any) { setSonuclar(o => ({ ...o, [key(k)]: { no: k.belgeNo, durum: 'Hatalı', mesaj: e.message || 'Gönderim sonucu alınamadı; giden kutusunu kontrol edin.' } })); }
    }
    setIlerleme(null);
    await yukle();
  };
  // GİB'e gitmemiş (Gönderildi rozeti olmayan) fiş listeden silinebilir; kesin karar sunucuda (gönderilmiş / kuyruktaki fiş reddedilir).
  // Döviz, sarraf ve perakende fişi silinmez, iptal edilir: zaten iptal edilmiş ya da e-Belge iptali süren fiş seçilemez
  // (docs/EBELGE_IPTAL_YOL_HARITASI.md K14: GİB'e iptal bildirimi gereken fiş kendi ekranından iptal edilir; sunucu reddeder)
  const silinebilir = (k: EbelgeKaynakSatiri) => k.kaynak === 'DOVIZ'
    ? Number(k.fisIptal) !== 1 && ['GONDERILMEDI', 'HATA'].includes(k.durum)
    : Number(k.fisIptal) !== 1 && !iptalDurumuMu(k.durum) && k.durum !== 'GONDERILDI';
  const sil = async () => {
    const silinecekler = kayitlar.filter(r => silinebilir(r) && secili.includes(key(r)));
    if (!silinecekler.length) return;
    const dovizVar = silinecekler.some(r => r.kaynak === 'DOVIZ');
    const kuyumVar = silinecekler.some(r => r.kaynak === 'SARRAF' || r.kaynak === 'PERAKENDE');
    if (!window.confirm(`${silinecekler.length} fiş silinecek (${silinecekler.map(r => r.belgeNo).slice(0, 5).join(', ')}${silinecekler.length > 5 ? ', …' : ''}). Fişler kaynak kayıtlarıyla birlikte silinir; GİB'e gönderilmiş fiş silinmez.${dovizVar ? ' Döviz fişleri silinmez, iptal edilir; numaraları listede "İptal — gönderilecek" olarak kalır.' : ''}${kuyumVar ? ' Sarraf ve perakende fişleri silinmez, iptal edilir; listede "Fiş iptal edildi" olarak kalır. e-Arşiv gönderimi gereken perakende satışı fişin kendi ekranından İptal Et ile iptal edilir.' : ''} Devam edilsin mi?`)) return;
    setBusy(true); setHata(''); setSonuclar({});
    for (const [i, k] of silinecekler.entries()) {
      setIlerleme({ islem: 'Siliniyor', bitti: i, toplam: silinecekler.length });
      setSonuclar(o => ({ ...o, [key(k)]: { no: k.belgeNo, durum: 'Siliniyor', mesaj: '' } }));
      try {
        const sonuc = await ebelgeService.kaynakSil(k);
        // POS ile tahsil edilmiş sarraf fişi: çekim "iade bekliyor" oldu, tutar cihazdan iade edilmeli (POS K14; fiş ekranındaki uyarıyla aynı)
        const iade = sonuc?.iade;
        const mesaj = iade && iade.iadeBekleyenAdet > 0
          ? `POS ile tahsil edilen ${Number(iade.iadeBekleyenTutar || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL (${iade.iadeBekleyenAdet} işlem) cihazdan iade edilmeli; kayıt POS'ta "iade bekliyor" olarak işaretlendi.`
          : '';
        setSonuclar(o => ({ ...o, [key(k)]: sonuc?.iptal
          ? { no: k.belgeNo, durum: 'İptal edildi', mesaj: sonuc.ebelgeIptal?.mesaj && sonuc.ebelgeIptal.mesaj !== 'Fiş iptal edildi.' ? sonuc.ebelgeIptal.mesaj : k.kaynak === 'DOVIZ' ? 'Döviz fişi iptal edildi.' : 'Fiş iptal edildi.' }
          : { no: k.belgeNo, durum: 'Silindi', mesaj } }));
      }
      catch (e: any) { setSonuclar(o => ({ ...o, [key(k)]: { no: k.belgeNo, durum: 'Silinemedi', mesaj: e.message || 'Fiş silinemedi.' } })); }
    }
    setIlerleme(null);
    await yukle();
  };
  const secilebilir = kayitlar.filter(k => k.secilebilir);
  const isaretlenebilir = kayitlar.filter(k => k.secilebilir || silinebilir(k));
  const seciliGidecek = secilebilir.filter(k => secili.includes(key(k))).length;
  const seciliSilinecek = kayitlar.filter(k => silinebilir(k) && secili.includes(key(k))).length;
  // Üstteki özet (K3): son Gönder / Sil sonuçları ve gönderilmeyen fişlerin nedenleri, aynı yazılar bir kez ve sayısıyla
  const sonucGruplari = useMemo(() => grupla(Object.values(sonuclar).filter(x => x.durum !== 'Gönderiliyor' && x.durum !== 'Siliniyor'),
    // Başarılı sonuçların yazısı belgeye göre değişebilir: yalnız sonuca göre sayılır
    x => ['Gönderildi', 'Silindi', 'İptal edildi', 'İptal ediliyor'].includes(x.durum) && !x.mesaj.includes('cihazdan iade') ? `${x.durum}\u0001` : `${x.durum}\u0001${x.mesaj}`)
    .map(g => { const [durum, mesaj] = g.metin.split('\u0001'); return { durum, mesaj, adet: g.adet }; }), [sonuclar]);
  const gonderilmeyenler = useMemo(() => kayitlar.filter(k => gorunenDurum(k) === 'GONDERILMEDI'), [kayitlar]);
  const nedenGruplari = useMemo(() => grupla(gonderilmeyenler, k => satirNedeni(k, 'GONDERILMEDI')), [gonderilmeyenler]);
  const liste = useOnSatirYuksekligi([kayitlar, sonuclar]);
  const sonucTablosu = useOnSatirYuksekligi([sonuclar]);
  const ac = (a: string) => setAcik(o => ({ ...o, [a]: !o[a] }));
  const neden = (a: string, metin: string, ek?: ReactNode) => <div className={`kaynak-neden${acik[a] ? ' acik' : ''}`} role="button" tabIndex={0}
    title={acik[a] ? 'Kısalt' : metin} onClick={() => ac(a)} onKeyDown={e => { if (e.key === 'Enter') ac(a); }}>{ek}{metin}</div>;
  return <div className="w-100 pb-3 ebelge-kaynak">
    {hata && <Alert variant="danger">{hata}</Alert>}
    {secBilgi && <Alert variant={secBilgi.tur} className="py-2">{secBilgi.metin}</Alert>}
    <Card className="mb-3"><Card.Body className="p-3"><Form onSubmit={e => { e.preventDefault(); void yukle(); }}><fieldset disabled={busy} className="kaynak-filtre">
      <Form.Group controlId="kaynak-arama"><Form.Label>Belge no / ünvan</Form.Label><Form.Control size="sm" value={arama} onChange={e => setArama(e.target.value)} /></Form.Group>
      <Form.Group controlId="kaynak-ilk"><Form.Label>İlk tarih</Form.Label><Form.Control size="sm" type="date" value={ilk} onChange={e => setIlk(e.target.value)} /></Form.Group>
      <Form.Group controlId="kaynak-son"><Form.Label>Son tarih</Form.Label><Form.Control size="sm" type="date" value={son} onChange={e => setSon(e.target.value)} /></Form.Group>
      <Form.Group controlId="kaynak-tur"><Form.Label>Kaynak</Form.Label><Form.Select size="sm" value={kaynak} onChange={e => setKaynak(e.target.value as Kaynak)}><option value="">Tümü</option>{secenekler.map(s => <option key={s.deger} value={s.deger}>{s.ad}</option>)}</Form.Select></Form.Group>
      <Form.Group controlId="kaynak-durum"><Form.Label>Durum</Form.Label><Form.Select size="sm" value={durum} onChange={e => setDurum(e.target.value)}><option value="">Tümü</option><option value="HAZIR">Hazır</option><option value="GONDERILMEDI">Gönderilmedi</option><option value="GONDERILDI">Gönderildi</option><option value="IPTAL">İptal</option><option value="ESKI_DONEM">Eski program dönemi</option></Form.Select></Form.Group>
      {kaynak === 'DOVIZ' && <Form.Group controlId="kaynak-doviz-tipi"><Form.Label>Alış / Satış</Form.Label><Form.Select size="sm" value={dovizTipi} onChange={e => setDovizTipi(e.target.value)}><option value="">Tümü</option><option value="0">Alış</option><option value="1">Satış</option></Form.Select></Form.Group>}
      <Button size="sm" type="submit">{busy ? 'Bekleyin…' : 'Listele'}</Button><Link className="text-nowrap pb-1" to="/e-belge/giden">Giden Kutusu</Link>
    </fieldset></Form></Card.Body></Card>
    <Card><Card.Body>
      <div className="d-flex flex-wrap gap-2 align-items-center mb-2">
        <Button size="sm" disabled={busy || !isaretlenebilir.length} onClick={() => setSecili(isaretlenebilir.map(key))}>Tümünü seç</Button>
        <Button size="sm" variant="outline-secondary" disabled={busy || !secili.length} onClick={() => setSecili([])}>Seçimi kaldır</Button>
        <Button size="sm" disabled={busy || !seciliGidecek} onClick={gonder}>Gönder</Button>
        <Button size="sm" variant="danger" disabled={busy || !seciliSilinecek} onClick={sil} title="Seçili fişlerden GİB'e gönderilmemiş olanları siler; döviz, sarraf ve perakende fişlerini iptal eder">Seçilenleri sil</Button>
        <span className="small">{secili.length} seçili{secili.length ? ` · ${seciliGidecek} gönderilebilir · ${seciliSilinecek} silinebilir` : ''}</span>
        {ilerleme && <span className="small fw-semibold kaynak-ilerleme" role="status">{ilerleme.islem}… {ilerleme.bitti} / {ilerleme.toplam}</span>}
      </div>
      {kesildi && <Alert variant="warning" className="py-2 small">Süzgece uyan {toplam.toLocaleString('tr-TR')} kayıt var; en yeni {kayitlar.length.toLocaleString('tr-TR')} kayıt gösteriliyor. Hepsini görmek için tarih aralığını daraltın.</Alert>}
      {(sonucGruplari.length > 0 || nedenGruplari.length > 0) && <div className="kaynak-ozet mb-2">
        {sonucGruplari.length > 0 && <div><div className="fw-semibold">Son işlem</div><ul>{sonucGruplari.map(g => <li key={`${g.durum}|${g.mesaj}`}><strong>{g.durum}</strong> · {g.adet} belge{g.mesaj ? (nedenGruplari.some(n => n.metin.includes(g.mesaj)) ? ' (nedeni aşağıda)' : `: ${g.mesaj}`) : ''}</li>)}</ul></div>}
        {nedenGruplari.length > 0 && <div><div className="fw-semibold">Gönderilmeyen {gonderilmeyenler.length} belgenin nedeni</div><ul>{nedenGruplari.map(g => <li key={g.metin}><strong>{g.adet} belge:</strong> {g.metin}</li>)}</ul></div>}
      </div>}
      <div ref={liste.ref} style={liste.style} className="kaynak-kaydir">
      <Table size="sm" hover className="kaynak-tablo mb-0"><thead><tr><th>Seç</th><th>Belge no</th><th>Tarih</th><th>Ünvan</th><th>Tutar</th><th>Tür</th><th>Durum / açıklama</th></tr></thead>
        <tbody>{kayitlar.map(k => { const g = gorunenDurum(k); const rozet = GORUNEN_ROZET[g]; const ayrinti = g === 'IPTAL' ? iptalAyrinti(k) : ''; const metin = satirNedeni(k, g); const sonuc = sonuclar[key(k)];
          // Son işlemin yazısı satırın kalıcı nedeninde zaten varsa (ön kontrol hatası) ikinci kez yazılmaz
          const sonucMesaji = sonuc && sonuc.mesaj && !metin.includes(sonuc.mesaj) ? sonuc.mesaj : ''; return <tr key={key(k)}>
          <td title={k.engel || undefined}><Form.Check aria-label={`${k.belgeNo} seç`} disabled={busy || !(k.secilebilir || silinebilir(k))} checked={secili.includes(key(k))} onChange={e => {
            setSecili(o => e.target.checked ? [...o,key(k)] : o.filter(id => id!==key(k)));
          }} /></td><td>{k.kaynak === 'DOVIZ' ? <Link to={`/vezne/doviz-fisi-duzeltme?id=${k.belgeId}`} title="Döviz fişini aç">{k.belgeNo}</Link> : <Button className="p-0 text-start" variant="link" disabled={busy} onClick={() => detayAc(k)}>{k.belgeNo}</Button>}</td><td><Button className="p-0 text-nowrap" variant="link" disabled={busy} title="PDF önizlemesini aç" onClick={() => pdfAc(k)}>{tarihYaz(k.tarih)}</Button></td><td>{k.unvan}</td><td className="text-nowrap">{ebelgeTutar(k.tutar,k.paraBirimi)}</td><td>{turAdi(k)}</td>
          <td className="kaynak-aciklama"><div className="d-flex flex-wrap align-items-center column-gap-2">
              <Badge bg={rozet.bg} text={rozet.text}>{rozet.etiket}</Badge>{ayrinti && <span className="small text-muted">{ayrinti}</span>}
              {k.eskiEttn && <span className="small text-nowrap">ETTN: <span className="kaynak-ettn">{k.eskiEttn}</span></span>}
              {Number(k.eskiDurum) !== 0 && <span className="small">Kaynak durum kodu: {k.eskiDurum}</span>}
            </div>
            {metin && neden(`n:${key(k)}`, metin)}
            {sonuc && neden(`s:${key(k)}`, sonucMesaji, <strong>{sonuc.durum}{sonucMesaji ? ': ' : ''}</strong>)}</td>
        </tr>; })}{!kayitlar.length && <tr><td colSpan={7}>{busy ? 'Yükleniyor…' : listelendi ? 'Seçilen tarih ve filtrelerde kayıt bulunamadı.' : 'Filtreleri seçip Listele düğmesine basın.'}</td></tr>}</tbody>
      </Table>
      </div>
      {listelendi && <div className="small mt-2">{kesildi ? `${kayitlar.length.toLocaleString('tr-TR')} / ${toplam.toLocaleString('tr-TR')}` : toplam.toLocaleString('tr-TR')} kayıt</div>}
    </Card.Body></Card>
    {!!Object.keys(sonuclar).length && <Card className="mt-3"><Card.Body><h6>İşlem sonuçları</h6><div ref={sonucTablosu.ref} style={sonucTablosu.style} className="kaynak-kaydir"><Table size="sm" className="mb-0"><thead><tr><th>Belge no</th><th>Sonuç</th><th>Açıklama</th></tr></thead><tbody>{Object.entries(sonuclar).map(([id,s]) => <tr key={id}><td className="text-nowrap">{s.no}</td><td className="text-nowrap">{s.durum}</td><td className="kaynak-aciklama">{s.mesaj && neden(`t:${id}`, s.mesaj)}</td></tr>)}</tbody></Table></div></Card.Body></Card>}
    <Modal show={!!pdf} onHide={() => setPdf(null)} size="xl"><Modal.Header closeButton><Modal.Title>{pdf?.no} — PDF önizleme</Modal.Title></Modal.Header><Modal.Body className="p-0">{pdf && (pdf.html
        ? <iframe title="Belge önizlemesi" srcDoc={pdf.html} sandbox="allow-scripts allow-modals" referrerPolicy="no-referrer" style={{ width: '100%', height: '75vh', border: 0, background: '#fff' }} />
        : <iframe title="Belge PDF önizlemesi" src={pdf.url} style={{ width: '100%', height: '75vh', border: 0 }} />)}</Modal.Body><Modal.Footer>{pdf && !pdf.html && <a className="btn btn-primary btn-sm" href={pdf.url} download={`${pdf.no}.pdf`}>PDF indir</a>}</Modal.Footer></Modal>
    <Modal show={!!detay} onHide={() => setDetay(null)} size="lg"><Modal.Header closeButton><Modal.Title>{detay?.belgeNo} — Fiş detayı</Modal.Title></Modal.Header><Modal.Body>{detay && <><p>{detay.unvan} · {tarihYaz(detay.tarih)} · {detay.tur}</p><Table responsive><thead><tr><th>Açıklama</th><th>Miktar</th><th>Tutar</th><th>KDV</th></tr></thead><tbody>{detay.satirlar.map((s, i) => <tr key={i}><td>{s.ad}</td><td>{s.miktar}</td><td>{ebelgeTutar(s.tutar, detay.paraBirimi)}</td><td>{ebelgeTutar(s.kdv || 0, detay.paraBirimi)}</td></tr>)}</tbody></Table><strong>Toplam: {ebelgeTutar(detay.tutar, detay.paraBirimi)}</strong></>}</Modal.Body></Modal>
  </div>;
}
