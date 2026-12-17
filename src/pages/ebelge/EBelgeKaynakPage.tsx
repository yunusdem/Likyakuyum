import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Alert, Badge, Button, Card, Form, Modal, Table } from "react-bootstrap";
import { Link, useSearchParams } from "react-router-dom";
import { EbelgeKaynakBelgeTuru, EbelgeKaynakDetay, EbelgeKaynakSatiri, ebelgeService, ebelgeTutar } from "../../services/ebelgeService";
import { BelgeService } from "../../services/belgeService";
import { useUrunOzellikleri } from "../../hooks/useUrunOzellikleri";
import { useSayfaErisimi } from "../../hooks/useSayfaErisimi";
import { kaynakGonderimSirasi, onceMetni, siraEngelleri } from "./kaynakSira";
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
// Belge türü süzgeci (docs/KAYNAK_BELGE_TURU_FILTRE.md B1): türü taşıyan fiş grubu lisansta yoksa seçenek gösterilmez
const BELGE_TURU_SECENEKLERI: { deger: EbelgeKaynakBelgeTuru; ad: string; gruplar: ('sarraf' | 'doviz' | 'perakende' | 'ticari')[] }[] = [
  { deger: 'EFATURA', ad: 'e-Fatura', gruplar: ['sarraf', 'perakende', 'ticari'] }, { deger: 'EARSIV', ad: 'e-Arşiv', gruplar: ['sarraf', 'perakende', 'ticari'] },
  { deger: 'EIRSALIYE', ad: 'e-İrsaliye', gruplar: ['sarraf'] }, { deger: 'EGIDER', ad: 'e-Gider Pusulası', gruplar: ['sarraf', 'perakende'] },
  { deger: 'EDOVIZ', ad: 'e-Döviz', gruplar: ['doviz'] },
];
/** Satırın belge numarası; numarası olmayan (gönderimde verilecek) satırda "—" (B5) */
const noYaz = (k: { belgeNo?: string | null }) => String(k.belgeNo || '').trim() || '—';
/** Belge no'ya basınca açılan fiş düzeltme ekranı (docs/EBELGE_RAPOR_ONIZLEME.md Ö2; Cari Hareket listesiyle aynı yollar); yoksa boş → fiş detayı */
const duzeltmeYolu = (k: { kaynak?: string; belgeId: number }) =>
  k.kaynak === 'DOVIZ' ? `/vezne/doviz-fisi-duzeltme?id=${k.belgeId}`
    : k.kaynak === 'SARRAF' ? `/vezne/sarraf-fisi-duzeltme?id=${k.belgeId}`
    : k.kaynak === 'PERAKENDE' ? `/vezne/perakende-fisi-duzeltme?id=${k.belgeId}`
    : k.kaynak === 'TICARI' ? `/ticari/satis-fisi-duzeltme?id=${k.belgeId}` : '';

const key = (k: { evrakTuru: number; belgeId: number; belgeTuru: number; belgeNo?: string }) => `${k.evrakTuru}:${k.belgeId}:${k.belgeTuru}${k.evrakTuru === 99 && k.belgeNo ? ':' + k.belgeNo.trim() : ''}`;
// Aynı belge listede birden çok satırla gelebilir (döviz fişinin para satırları aynı belge no'yu taşır): belge bir kez sayılır ve gönderilir
const tekil = <T extends Parameters<typeof key>[0]>(l: T[]) => l.filter((k, i) => l.findIndex(x => key(x) === key(k)) === i);
const turAdi = (k: { kaynak?: string; belgeTuru: number }) =>
  k.kaynak === 'DOVIZ' ? 'e-Döviz'
    // Perakende fişi (docs/PERAKENDE_EBELGE_YOL_HARITASI.md): belgeTuru = fiş tipi
    : k.kaynak === 'PERAKENDE' ? ({ 0: 'Perakende Alış (e-Gider)', 1: 'Perakende Satış', 2: 'Perakende İade' }[k.belgeTuru] || 'Perakende')
    // Ticari satış fişi (docs/TICARI_ISLEMLER_YOL_HARITASI.md): Perakende tablolarından, yalnız satış
    : k.kaynak === 'TICARI' ? 'Ticari Satış'
    // Sarraf fişi: belgeTuru 1 satış, 2 satışın e-İrsaliyesi (faturaya ek), 3 alış (e-Gider)
    : k.kaynak === 'SARRAF' ? ({ 1: 'Sarraf Satış', 2: 'Sarraf e-İrsaliye', 3: 'Sarraf Alış (e-Gider)' }[k.belgeTuru] || 'Sarraf')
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
/** Sonucu entegratörden beklenen belge (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md T2): Gönderildi sekmesinde kalır (yeniden seçilmez), rozeti ayrı */
const ASKIDA_ROZET = { bg: 'warning-subtle', text: 'warning-emphasis', etiket: 'Entegratör cevabı bekleniyor' };
const rozetiSec = (k: EbelgeKaynakSatiri, g: GorunenDurum) => (g === 'GONDERILDI' && Number(k.askida) === 1 ? ASKIDA_ROZET : GORUNEN_ROZET[g]);
const gorunenDurum = (k: EbelgeKaynakSatiri): GorunenDurum => k.gorunenDurum || (
  k.durum === 'ESKI_DONEM' ? 'ESKI_DONEM' : String(k.durum || '').startsWith('IPTAL') || Number(k.fisIptal) === 1 ? 'IPTAL'
    : k.durum === 'GONDERILDI' ? 'GONDERILDI' : k.secilebilir && !String(k.hata || '').trim() ? 'HAZIR' : 'GONDERILMEDI');
/** İptal rozetinin altındaki ayrıntı ("Portaldan iptal edilmeli" …); düz "İptal edildi" tekrar yazılmaz */
const iptalAyrinti = (k: EbelgeKaynakSatiri) => IPTAL_ROZETLERI[k.durum] && k.durum !== 'IPTAL' && k.durum !== 'ESKI_DONEM' ? IPTAL_ROZETLERI[k.durum].etiket
  : Number(k.fisIptal) === 1 && !String(k.durum || '').startsWith('IPTAL') ? 'Fiş iptal edildi' : '';
/** Satırın nedeni (kısa satırda, tamamı tıklayınca): kayıtlı hata, yoksa engel; gönderilmiş belgenin "gönderilmiş" engeli yazılmaz */
const satirNedeni = (k: EbelgeKaynakSatiri, g: GorunenDurum) => g === 'GONDERILDI' ? '' : String(k.hata || k.engel || '').trim();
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
/**
 * Toplu gönderim sonucunun ekran yazısı. Toplu gönderim her belgenin entegratör sonucunu bekler: sonunda KUYRUKTA kalan belgenin sonucu
 * alınamamıştır, "Gönderildi" değil "Entegratör cevabı bekleniyor" yazar (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md T2)
 */
const topluSonucu = (durum: string) => durum === 'IPTAL' ? 'İptal edildi' : durum === 'IPTAL_EDILIYOR' ? 'İptal ediliyor'
  : durum === 'GONDERILDI' ? 'Gönderildi' : durum === 'KUYRUKTA' ? 'Entegratör cevabı bekleniyor' : durum === 'HATA' ? 'Hatalı' : durum === 'ONAY_GEREKLI' ? 'Atlandı' : 'Gönderilmedi';
/** Toplu gönderimde duran seri (docs/EBELGE_HATADA_DURMA_VE_NUMARA.md D1–D3): ilk gönderilemeyen belge, sebebi, gönderilmeyen sonrakiler */
type SeriDurmasi = { seri: string | null; belgeNo: string | null; sebep: string; belirsiz: boolean; bekletilen: number };
export default function EBelgeKaynakPage({ raporModu = false }: { raporModu?: boolean } = {}) {
  const ozellik = useUrunOzellikleri();
  const sayfaAcik = useSayfaErisimi();
  const secenekler = KAYNAK_SECENEKLERI.filter(s => ozellik[s.grup]);
  const turSecenekleri = BELGE_TURU_SECENEKLERI.filter(s => s.gruplar.some(g => ozellik[g]));
  const [eBelgeTuru, setEBelgeTuru] = useState<'' | EbelgeKaynakBelgeTuru>('');
  // "Tümü" seçiliyken sunucu yalnız lisanstaki fiş gruplarını listeler; hepsi açıksa parametre gönderilmez
  const gruplar = (['sarraf', 'doviz', 'perakende', 'ticari'] as const).filter(g => ozellik[g]);
  const [kayitlar, setKayitlar] = useState<EbelgeKaynakSatiri[]>([]);
  // Sayfalama yok (K2): süzgece uyan bütün fişler (sunucu en çok 2.000 verir; kesildi ise tarih aralığı daraltılmalı)
  const [toplam, setToplam] = useState(0); const [kesildi, setKesildi] = useState(false);
  // Gönder ilerlemesi (K2: "12 / 50") ve tıklanıp tamamı açılan nedenler (K3)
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
  const [faturaNoSira, setFaturaNoSira] = useState<'yok' | 'asc' | 'desc'>('yok');
  // Gönder'e basıldığında seçilenlerde numara / tarih sırası çakışanlar (S1): gönderim başlamadı
  const [siraEngeli, setSiraEngeli] = useState<{ no: string; metin: string }[]>([]);
  // Son Gönder'de hata çıkan seriler: o seride durulan belge ve sebebi (sonrakiler gönderilmedi, numara harcanmadı)
  const [duranSeriler, setDuranSeriler] = useState<SeriDurmasi[]>([]);
  const [detay, setDetay] = useState<EbelgeKaynakDetay | null>(null);
  const [pdf, setPdf] = useState<{ url: string; no: string; baslik?: string; html?: string | null } | null>(null);
  const requestId = useRef(0);
  // ?sec=<evrakTuru>:<belgeId>: mutabakattan gelinen fiş listede bulunup seçili gelir (bir kez)
  const pSec = /^\d+:\d+$/.test(parametreler.get('sec') || '') ? parametreler.get('sec')! : '';
  const secUygulandi = useRef(false); const [secBilgi, setSecBilgi] = useState<{ tur: 'info' | 'warning'; metin: string } | null>(null);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf.url); }, [pdf]);
  // Dışarıdan süzgeçle açıldıysa veya ana sayfa rapor modalından açıldıysa liste kendiliğinden gelir
  useEffect(() => { if (raporModu || pKaynak || pTarih || parametreler.get('ara')) void yukle(); /* yalnızca açılışta */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const yukle = async () => {
    const id = ++requestId.current;
    setSecili([]); setAcik({}); setSiraEngeli([]);
    if (ilk && son && ilk > son) { setBusy(false); setHata('İlk tarih, son tarihten sonra olamaz.'); return; }
    setBusy(true); setHata(''); setListelendi(true);
    try { const data = await ebelgeService.kaynakListe({ arama: arama.trim() || undefined, durum: durum || undefined,
      kaynak: kaynak || undefined, gruplar: !kaynak && gruplar.length < 4 ? gruplar.join(',') || 'yok' : undefined, belgeTuru: kaynak === 'DOVIZ' && dovizTipi ? Number(dovizTipi) : undefined,
      eBelgeTuru: eBelgeTuru || undefined,
      // Tam belge numarası (3 harf + 13 hane) yazıldıysa tarih aralığına bakılmadan doğrudan bulunur.
      ...(/^[A-Za-z0-9]{3}\d{13}$/.test(arama.trim()) ? {} : { baslangicTarihi: ilk || undefined, bitisTarihi: son || undefined }) });
      if (id === requestId.current) { setKayitlar(data.kayitlar); setToplam(data.toplam); setKesildi(!!data.kesildi);
        if (pSec && !secUygulandi.current) { secUygulandi.current = true;
          const adaylar = data.kayitlar.filter(r => `${r.evrakTuru}:${r.belgeId}` === pSec); const k = adaylar.find(r => r.secilebilir) || adaylar[0];
          if (k && k.secilebilir) { setSecili([key(k)]); setSecBilgi({ tur: 'info', metin: `${noYaz(k)} fişi seçildi (${k.unvan}, ${ebelgeTutar(k.tutar, k.paraBirimi)}). Fatura fişin bilgileriyle oluşturulur; kontrol edip Gönder'e basın.` }); }
          else setSecBilgi({ tur: 'warning', metin: k ? `${noYaz(k)} fişi gönderilemez: ${k.engel || k.hata || 'seçilemiyor'}` : 'Banka hareketinin fişi bu listede bulunamadı; tarih ve kaynak süzgecini kontrol edin.' }); } }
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
      setPdf({ url: g.url, no: k.belgeNo || `fis-${k.belgeId}`, baslik: k.belgeNo, html: g.html });
    }
    catch (e: any) { setHata(e.message || 'PDF önizlemesi açılamadı.'); }
    finally { setBusy(false); }
  };
  // Tek adım: her belge arka planda önce test edilir (mükellefiyet + doğrulama + parmak izi),
  // test geçerse aynı parmak iziyle gönderilir. Kullanıcıya ara adım gösterilmez.
  const gonder = async () => {
    setHata(''); setSonuclar({}); setSiraEngeli([]); setDuranSeriler([]);
    // Liste sırasıyla (docs/EBELGE_SIRA_VE_HIZ.md S2): gün eski → yeni, gün içinde belge no küçükten büyüğe, numarasız fiş günün sonunda.
    // Çakışma yoksa bir serinin numaraları bu sırada küçükten büyüğe gider (ICE büyük numaradan sonra küçüğü kabul etmez)
    const gidecekler = kaynakGonderimSirasi(tekil(kayitlar.filter(r => r.secilebilir && secili.includes(key(r)))));
    // Numara / tarih sırası çakışan belge varsa hiçbiri gönderilmez, numara yakılmaz (S1); sunucu da aynı denetimle durdurur
    const engeller = siraEngelleri(gidecekler);
    if (engeller.length) { setSiraEngeli(engeller); return; }
    setBusy(true);
    try {
      // KDV uyarısı (KDV'li sarraf / perakende alışı → KDV 0; docs/E_GIDER_YOL_HARITASI.md K9) yalnız e-Gider pusulasında çıkar: o belgeler
      // önce hazırlanır, uyarılar gönderimden önce tek soruda toplanır. Onaylanmayan belge gönderilmez; serisinde ondan büyük numaralar
      // sunucunun "önce küçük numara" denetiminde durur.
      const adaylar = gidecekler.filter(k => k.eBelgeTuru === 'EGIDER');
      const uyarili: { k: EbelgeKaynakSatiri; no: string; uyari: string }[] = [];
      for (const [i, k] of adaylar.entries()) {
        setIlerleme({ islem: 'Hazırlanıyor', bitti: i, toplam: adaylar.length });
        try { const h = await ebelgeService.kaynakHazirla(k); if (h.uyari) uyarili.push({ k, no: h.belgeNo || noYaz(k), uyari: h.uyari }); }
        catch { /* hazırlama hatası toplu gönderimin sonucunda belge belge görünür */ }
      }
      const onayli = new Set<string>();
      if (uyarili.length) {
        const gruplu = grupla(uyarili, x => x.uyari).map(g => `${g.metin}\n  ${uyarili.filter(x => x.uyari === g.metin).map(x => x.no).join(', ')}`);
        if (window.confirm(`${uyarili.length} belgede uyarı var:\n\n${gruplu.join('\n\n')}\n\nBu belgeler de gönderilsin mi? (İptal: bunlar gönderilmez; öteki belgeler gider, ama aynı seride bunlardan büyük numaralılar sıra korunarak gönderilmez)`)) uyarili.forEach(x => onayli.add(key(x.k)));
      }
      const atlanan = new Set(uyarili.filter(x => !onayli.has(key(x.k))).map(x => key(x.k)));
      if (atlanan.size) setSonuclar(o => { const n = { ...o }; for (const x of uyarili) if (atlanan.has(key(x.k))) n[key(x.k)] = { no: x.no, durum: 'Atlandı', mesaj: 'Gönderilmedi (KDV uyarısı onaylanmadı).' }; return n; });
      const gonderilecek = gidecekler.filter(k => !atlanan.has(key(k)));
      // Toplu gönderim (docs/EBELGE_SIRA_VE_HIZ.md S3): sunucu seri başına numara sırasıyla kuyruğa yazar, ICE'ye sınırlı paralel gönderir,
      // son numara / mükellef / kontör sorgularını bir kez yapar. Parçalar liste sırasıyla gider: küçük numaralar önceki parçada.
      // Bir seride hata çıkınca o seri durur (D1); duran seri sonraki parçalara da bildirilir, orada da o serinin belgesi gönderilmez (D3)
      const PARCA = 100;
      const duranlar: SeriDurmasi[] = [];
      for (let i = 0; i < gonderilecek.length; i += PARCA) {
        const parca = gonderilecek.slice(i, i + PARCA);
        setIlerleme({ islem: 'Gönderiliyor', bitti: i, toplam: gonderilecek.length });
        setSonuclar(o => { const n = { ...o }; for (const k of parca) n[key(k)] = { no: noYaz(k), durum: 'Gönderiliyor', mesaj: '' }; return n; });
        let cevap;
        try {
          cevap = await ebelgeService.kaynakTopluGonder(parca.map(k => ({ evrakTuru: k.evrakTuru, belgeId: k.belgeId, belgeTuru: k.belgeTuru,
            ...(k.evrakTuru === 99 && k.belgeNo ? { belgeNo: k.belgeNo } : {}), ...(k.belgeNo ? { listeNo: k.belgeNo } : {}), ...(onayli.has(key(k)) ? { kdvSifir: true } : {}) })),
            { onceDuranlar: duranlar.filter(d => d.seri).map(d => ({ seri: d.seri!, belgeNo: d.belgeNo || '', sebep: d.sebep.slice(0, 2000), belirsiz: d.belirsiz })) });
        } catch (e: any) {
          // Cevap alınamadı: bu parçanın bir kısmı gitmiş olabilir; kalan parçalar başlatılmaz (numara harcanmaz), liste yenilenince durum görünür
          const mesaj = e.message || 'Gönderim sonucu alınamadı; giden kutusunu kontrol edin.';
          setSonuclar(o => { const n = { ...o }; for (const k of parca) n[key(k)] = { no: noYaz(k), durum: 'Hatalı', mesaj }; for (const k of gonderilecek.slice(i + PARCA)) n[key(k)] = { no: noYaz(k), durum: 'Gönderilmedi', mesaj: 'Önceki belgelerin sonucu alınamadığı için başlatılmadı.' }; return n; });
          break;
        }
        for (const d of cevap.duranSeriler || []) {
          const onceki = d.seri ? duranlar.find(x => x.seri === d.seri) : undefined;
          if (onceki) onceki.bekletilen += d.bekletilen;
          else duranlar.push({ seri: d.seri, belgeNo: d.belgeNo, sebep: d.sebep, belirsiz: d.belirsiz, bekletilen: d.bekletilen });
        }
        setDuranSeriler(duranlar.map(d => ({ ...d })));
        // Sonuçlar gönderilen sırayla döner (döviz arbitraj bacakları aynı fiş kimliğini taşır: sıra + kimlik birlikte eşlenir)
        const satirlar = cevap.sonuclar;
        setSonuclar(o => { const n = { ...o }; parca.forEach((k, j) => { const s = satirlar[j]?.evrakTuru === k.evrakTuru && satirlar[j]?.belgeId === k.belgeId && satirlar[j]?.belgeTuru === k.belgeTuru ? satirlar[j]
          : satirlar.find(x => x.evrakTuru === k.evrakTuru && x.belgeId === k.belgeId && x.belgeTuru === k.belgeTuru);
          n[key(k)] = s ? { no: s.belgeNo || noYaz(k), durum: topluSonucu(s.durum), mesaj: s.mesaj } : { no: noYaz(k), durum: 'Hatalı', mesaj: 'Gönderim sonucu alınamadı; giden kutusunu kontrol edin.' }; }); return n; });
      }
    } finally {
      setIlerleme(null);
      setBusy(false);
    }
    await yukle();
  };
  // "Seçilenleri sil" kaldırıldı (docs/KAYNAK_GAYRI_RESMI.md G5): fiş silme / iptal fişin kendi ekranından; burada yalnız gönderilebilir fiş seçilir
  const secilebilir = kayitlar.filter(k => k.secilebilir);
  const seciliGidecek = tekil(secilebilir.filter(k => secili.includes(key(k)))).length;
  const gorunenKayitlar = useMemo(() => {
    if (!raporModu || faturaNoSira === 'yok') return kayitlar;
    return [...kayitlar].sort((a, b) => {
      const na = String(a.belgeNo || '').trim();
      const nb = String(b.belgeNo || '').trim();
      if (!na && !nb) return 0;
      if (!na) return 1;
      if (!nb) return -1;
      const cmp = na.localeCompare(nb, 'tr-TR', { numeric: true, sensitivity: 'base' });
      return faturaNoSira === 'asc' ? cmp : -cmp;
    });
  }, [kayitlar, raporModu, faturaNoSira]);
  // Satır anahtarı: aynı belgenin ikinci satırı sırasıyla ayrılır (aynı anahtar React'te eski satırı ekranda bırakıyordu)
  const satirAnahtari = useMemo(() => { const say = new Map<string, number>();
    return gorunenKayitlar.map(k => { const a = key(k); const n = say.get(a) ?? 0; say.set(a, n + 1); return n ? `${a}#${n}` : a; }); }, [gorunenKayitlar]);
  // Üstteki özet (K3): son Gönder sonuçları ve gönderilmeyen fişlerin nedenleri, aynı yazılar bir kez ve sayısıyla
  const sonucGruplari = useMemo(() => grupla(Object.values(sonuclar).filter(x => x.durum !== 'Gönderiliyor'),
    // Başarılı sonuçların yazısı belgeye göre değişebilir: yalnız sonuca göre sayılır
    x => ['Gönderildi', 'İptal edildi', 'İptal ediliyor'].includes(x.durum) ? `${x.durum}\u0001` : `${x.durum}\u0001${x.mesaj}`)
    .map(g => { const [durum, mesaj] = g.metin.split('\u0001'); return { durum, mesaj, adet: g.adet }; }), [sonuclar]);
  const gonderilmeyenler = useMemo(() => kayitlar.filter(k => gorunenDurum(k) === 'GONDERILMEDI'), [kayitlar]);
  const durumSayilari = useMemo(() => {
    const s = { HAZIR: 0, GONDERILDI: 0, GONDERILMEDI: 0, IPTAL: 0, ESKI_DONEM: 0 };
    for (const k of kayitlar) {
      const g = gorunenDurum(k);
      if (g in s) s[g as keyof typeof s]++;
    }
    return s;
  }, [kayitlar]);
  const nedenGruplari = useMemo(() => grupla(gonderilmeyenler, k => satirNedeni(k, 'GONDERILMEDI')), [gonderilmeyenler]);
  const liste = useOnSatirYuksekligi([gorunenKayitlar, sonuclar]);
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
      <Form.Group controlId="kaynak-belge-turu"><Form.Label>Belge türü</Form.Label><Form.Select size="sm" value={eBelgeTuru} onChange={e => setEBelgeTuru(e.target.value as '' | EbelgeKaynakBelgeTuru)}><option value="">Tümü</option>{turSecenekleri.map(s => <option key={s.deger} value={s.deger}>{s.ad}</option>)}</Form.Select></Form.Group>
      {kaynak === 'DOVIZ' && <Form.Group controlId="kaynak-doviz-tipi"><Form.Label>Alış / Satış</Form.Label><Form.Select size="sm" value={dovizTipi} onChange={e => setDovizTipi(e.target.value)}><option value="">Tümü</option><option value="0">Alış</option><option value="1">Satış</option></Form.Select></Form.Group>}
      <Button size="sm" type="submit">{busy ? 'Bekleyin…' : 'Listele'}</Button>
      {raporModu
        ? <Link className="text-nowrap pb-1" to="/e-belge/kaynak">Gönderim Ekranı</Link>
        : <Link className="text-nowrap pb-1" to="/e-belge/giden">Giden Kutusu</Link>}
    </fieldset></Form></Card.Body></Card>
    <Card><Card.Body>
      {raporModu ? (
        <div className="d-flex flex-wrap gap-2 align-items-center mb-2 small">
          <Badge bg="dark">Toplam: {kayitlar.length}</Badge>
          <Badge bg="info-subtle" text="info">Gönderildi: {durumSayilari.GONDERILDI}</Badge>
          <Badge bg="primary-subtle" text="primary">Hazır: {durumSayilari.HAZIR}</Badge>
          <Badge bg="danger-subtle" text="danger">Gönderilmedi: {durumSayilari.GONDERILMEDI}</Badge>
          {durumSayilari.IPTAL > 0 && <Badge bg="secondary-subtle" text="secondary">İptal: {durumSayilari.IPTAL}</Badge>}
          <Button
            size="sm"
            variant={faturaNoSira === 'yok' ? 'outline-secondary' : 'primary'}
            className="ms-auto py-0 px-2"
            disabled={busy || kayitlar.length < 2}
            onClick={() => setFaturaNoSira(s => (s === 'yok' ? 'asc' : s === 'asc' ? 'desc' : 'yok'))}
            title="Fatura / Belge numarasına göre sırala (Artan / Azalan / Varsayılan)"
          >
            {faturaNoSira === 'asc' ? 'Fatura No Sırala ↑' : faturaNoSira === 'desc' ? 'Fatura No Sırala ↓' : 'Fatura No Sırala'}
          </Button>
        </div>
      ) : (
        <div className="d-flex flex-wrap gap-2 align-items-center mb-2">
          <Button size="sm" disabled={busy || !secilebilir.length} onClick={() => setSecili(tekil(secilebilir).map(key))}>Tümünü seç</Button>
          <Button size="sm" variant="outline-secondary" disabled={busy || !secili.length} onClick={() => setSecili([])}>Seçimi kaldır</Button>
          <Button size="sm" disabled={busy || !seciliGidecek} onClick={gonder}>Gönder</Button>
          <span className="small">{secili.length} seçili</span>
          {ilerleme && <span className="small fw-semibold kaynak-ilerleme" role="status">{ilerleme.islem}… {ilerleme.bitti} / {ilerleme.toplam}</span>}
        </div>
      )}
      {kesildi && <Alert variant="warning" className="py-2 small">Süzgece uyan {toplam.toLocaleString('tr-TR')} kayıt var; en yeni {kayitlar.length.toLocaleString('tr-TR')} kayıt gösteriliyor. Hepsini görmek için tarih aralığını daraltın.</Alert>}
      {siraEngeli.length > 0 && <div className="kaynak-ozet kaynak-sira-engeli mb-2" role="alert"><div className="fw-semibold">Gönderim başlamadı: seçilen {new Set(siraEngeli.map(x => x.no)).size} belgede numara sırası uygun değil (numara / tarih çakışması ya da önce gönderilmesi gereken küçük numara). Hiçbir belge gönderilmedi, numara kullanılmadı.</div>
        <ul>{siraEngeli.map(x => <li key={x.no + x.metin}><strong>{x.no}:</strong> {x.metin}</li>)}</ul></div>}
      {duranSeriler.length > 0 && <div className="kaynak-ozet kaynak-sira-engeli mb-2" role="alert"><div className="fw-semibold">Gönderim {duranSeriler.length === 1 ? 'bir seride' : `${duranSeriler.length} seride`} durdu: durulan belgeden sonraki belgeler gönderilmedi, numaraları harcanmadı. Öteki seriler etkilenmedi.</div>
        <ul>{duranSeriler.map(d => <li key={`${d.seri}|${d.belgeNo}`}><strong>{d.belgeNo}</strong>{d.seri ? ` (${d.seri} serisi)` : ''}: {d.belirsiz
          ? 'entegratörden sonuç alınamadı; belge giden kutusunda kontrol ediliyor. Sonuç kesinleşince kalanları yeniden gönderin.'
          : <>gönderilemedi. <strong>Sebep:</strong> {d.sebep.trim()}{/[.!?]$/.test(d.sebep.trim()) ? '' : '.'}</>}{d.bekletilen > 0 ? ` Bu seride sonraki ${d.bekletilen} belge gönderilmedi.` : ''}</li>)}</ul></div>}
      {(sonucGruplari.length > 0 || nedenGruplari.length > 0) && <div className="kaynak-ozet mb-2">
        {sonucGruplari.length > 0 && <div><div className="fw-semibold">Son işlem</div><ul>{sonucGruplari.map(g => <li key={`${g.durum}|${g.mesaj}`}><strong>{g.durum}</strong> · {g.adet} belge{g.mesaj ? (nedenGruplari.some(n => n.metin.includes(g.mesaj)) ? ' (nedeni aşağıda)' : `: ${g.mesaj}`) : ''}</li>)}</ul></div>}
        {nedenGruplari.length > 0 && <div><div className="fw-semibold">Gönderilmeyen {gonderilmeyenler.length} belgenin nedeni</div><ul>{nedenGruplari.map(g => <li key={g.metin}><strong>{g.adet} belge:</strong> {g.metin}</li>)}</ul></div>}
      </div>}
      <div ref={liste.ref} style={liste.style} className="kaynak-kaydir">
      <Table size="sm" hover className="kaynak-tablo mb-0"><thead><tr>{!raporModu && <th>Seç</th>}<th>Belge no</th><th>Tarih</th><th>Ünvan</th><th>Tutar</th><th>Tür</th><th>Durum / açıklama</th></tr></thead>
        <tbody>{gorunenKayitlar.map((k, sira) => { const g = gorunenDurum(k); const rozet = rozetiSec(k, g); const ayrinti = g === 'IPTAL' ? iptalAyrinti(k) : ''; const metin = satirNedeni(k, g); const sonuc = sonuclar[key(k)];
          // Son işlemin yazısı satırın kalıcı nedeninde zaten varsa (ön kontrol hatası) ikinci kez yazılmaz
          const sonucMesaji = sonuc && sonuc.mesaj && !metin.includes(sonuc.mesaj) ? sonuc.mesaj : '';
          // Numara / tarih sırası çakışan gitmemiş satır kırmızı (S1)
          const cakisma = String(k.siraCakismasi || '').trim(); return <tr key={satirAnahtari[sira]} className={cakisma ? 'table-danger kaynak-sira-cakisma' : undefined}>
          {!raporModu && <td title={k.engel || undefined}><Form.Check aria-label={`${noYaz(k)} seç`} disabled={busy || !k.secilebilir} checked={secili.includes(key(k))} onChange={e => {
            setSecili(o => e.target.checked ? [...o,key(k)] : o.filter(id => id!==key(k)));
          }} /></td>}<td>{(() => { const yol = duzeltmeYolu(k);
            // Düzeltme ekranı lisansta / kullanıcı yetkisinde kapalıysa eskisi gibi fiş detayı açılır
            return yol && sayfaAcik(yol.split('?')[0])
              ? <Link to={yol} title={k.kaynak === 'DOVIZ' ? 'Döviz fişini aç' : 'Fişi düzeltme ekranında aç'}>{noYaz(k)}</Link>
              : <Button className="p-0 text-start" variant="link" disabled={busy} title={k.belgeNo ? undefined : 'Belge no gönderimde verilir'} onClick={() => detayAc(k)}>{noYaz(k)}</Button>; })()}</td><td><Button className="p-0 text-nowrap" variant="link" disabled={busy} title="PDF önizlemesini aç" onClick={() => pdfAc(k)}>{tarihYaz(k.tarih)}</Button></td><td>{k.unvan}</td><td className="text-nowrap">{ebelgeTutar(k.tutar,k.paraBirimi)}</td>
          <td>{turAdi(k)}{(k.eBelgeTuru === 'EFATURA' || k.eBelgeTuru === 'EARSIV') && <div className="small text-muted">{k.eBelgeTuru === 'EFATURA' ? 'e-Fatura' : 'e-Arşiv'}</div>}</td>
          <td className="kaynak-aciklama"><div className="d-flex flex-wrap align-items-center column-gap-2">
              <Badge bg={rozet.bg} text={rozet.text}>{rozet.etiket}</Badge>{ayrinti && <span className="small text-muted">{ayrinti}</span>}
              {k.eskiEttn && <span className="small text-nowrap">ETTN: <span className="kaynak-ettn">{k.eskiEttn}</span></span>}
              {Number(k.eskiDurum) !== 0 && <span className="small">Kaynak durum kodu: {k.eskiDurum}</span>}
            </div>
            {cakisma && <div className="text-danger fw-semibold">{neden(`c:${key(k)}`, cakisma)}</div>}
            {metin && neden(`n:${key(k)}`, metin)}
            {/* Önce küçük numara (sarı): seçimde bunlar bu belgeden önce olmalı; numarası entegratörün son sırasının altında (sarı) */}
            {!!k.oncekiBekleyenler?.length && <div className="kaynak-sira-uyari">{neden(`o:${key(k)}`, `${onceMetni(k.oncekiBekleyenler)}${Number(k.oncekiBekleyenSayisi || 0) > k.oncekiBekleyenler.length ? ` (toplam ${k.oncekiBekleyenSayisi})` : ''}; birlikte seçilirse sırayla gider.`)}</div>}
            {k.siraUyarisi && <div className="kaynak-sira-uyari">{neden(`u:${key(k)}`, k.siraUyarisi)}</div>}
            {k.siraBoslugu && <div className="small text-muted kaynak-bosluk" title="Aynı seride bir önceki numaradan atlanan sıralar (bilgi amaçlı)">boşluk: {k.siraBoslugu}</div>}
            {k.irsaliyeBekliyor && <Link className="btn btn-sm btn-outline-primary py-0 mt-1" to={`/e-belge/irsaliye?sarraf=${k.belgeId}`}>e-İrsaliye oluştur</Link>}
            {sonuc && neden(`s:${key(k)}`, sonucMesaji, <strong>{sonuc.durum}{sonucMesaji ? ': ' : ''}</strong>)}</td>
        </tr>; })}{!kayitlar.length && <tr><td colSpan={raporModu ? 6 : 7}>{busy ? 'Yükleniyor…' : listelendi ? 'Seçilen tarih ve filtrelerde kayıt bulunamadı.' : 'Filtreleri seçip Listele düğmesine basın.'}</td></tr>}</tbody>
      </Table>
      </div>
      {listelendi && <div className="small mt-2">{kesildi ? `${kayitlar.length.toLocaleString('tr-TR')} / ${toplam.toLocaleString('tr-TR')}` : toplam.toLocaleString('tr-TR')} kayıt</div>}
    </Card.Body></Card>
    {!!Object.keys(sonuclar).length && <Card className="mt-3"><Card.Body><h6>İşlem sonuçları</h6><div ref={sonucTablosu.ref} style={sonucTablosu.style} className="kaynak-kaydir"><Table size="sm" className="mb-0"><thead><tr><th>Belge no</th><th>Sonuç</th><th>Açıklama</th></tr></thead><tbody>{Object.entries(sonuclar).map(([id,s]) => <tr key={id}><td className="text-nowrap">{s.no}</td><td className="text-nowrap">{s.durum}</td><td className="kaynak-aciklama">{s.mesaj && neden(`t:${id}`, s.mesaj)}</td></tr>)}</tbody></Table></div></Card.Body></Card>}
    <Modal show={!!pdf} onHide={() => setPdf(null)} size="xl"><Modal.Header closeButton><Modal.Title>{(pdf?.baslik ?? pdf?.no) ? `${pdf?.baslik ?? pdf?.no} — ` : ''}PDF önizleme</Modal.Title></Modal.Header><Modal.Body className="p-0">{pdf && (pdf.html
        ? <iframe title="Belge önizlemesi" srcDoc={pdf.html} sandbox="allow-scripts allow-modals" referrerPolicy="no-referrer" style={{ width: '100%', height: '75vh', border: 0, background: '#fff' }} />
        : <iframe title="Belge PDF önizlemesi" src={pdf.url} style={{ width: '100%', height: '75vh', border: 0 }} />)}</Modal.Body><Modal.Footer>{pdf && !pdf.html && <a className="btn btn-primary btn-sm" href={pdf.url} download={`${pdf.no}.pdf`}>PDF indir</a>}</Modal.Footer></Modal>
    <Modal show={!!detay} onHide={() => setDetay(null)} size="lg"><Modal.Header closeButton><Modal.Title>{detay?.belgeNo ? `${detay.belgeNo} — ` : ''}Fiş detayı</Modal.Title></Modal.Header><Modal.Body>{detay && <><p>{detay.unvan} · {tarihYaz(detay.tarih)} · {detay.tur}</p><Table responsive><thead><tr><th>Açıklama</th><th>Miktar</th><th>Tutar</th><th>KDV</th></tr></thead><tbody>{detay.satirlar.map((s, i) => <tr key={i}><td>{s.ad}</td><td>{s.miktar}</td><td>{ebelgeTutar(s.tutar, detay.paraBirimi)}</td><td>{ebelgeTutar(s.kdv || 0, detay.paraBirimi)}</td></tr>)}</tbody></Table><strong>Toplam: {ebelgeTutar(detay.tutar, detay.paraBirimi)}</strong></>}</Modal.Body></Modal>
  </div>;
}
