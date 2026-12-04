import { useEffect, useRef, useState } from "react";
import { Alert, Badge, Button, Card, Form, Modal, Table } from "react-bootstrap";
import { Link, useSearchParams } from "react-router-dom";
import { EbelgeKaynakDetay, EbelgeKaynakSatiri, ebelgeService, ebelgeTutar, ebelgeGidenDurumRozet } from "../../services/ebelgeService";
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
const durumRozet = (durum: string) => IPTAL_ROZETLERI[durum] || ebelgeGidenDurumRozet(['GONDERILDI', 'GONDERILMEDI', 'TASLAK'].includes(durum) ? durum : 'HATA');
const iptalDurumuMu = (durum: string) => String(durum || '').startsWith('IPTAL');
/** Gönder cevabının sonuç yazısı: iptal fişte belge + iptal ya da yalnız iptal gider */
const gonderSonucu = (durum?: string) => durum === 'IPTAL' ? 'İptal edildi' : durum === 'IPTAL_EDILIYOR' ? 'İptal ediliyor' : 'Gönderildi';
export default function EBelgeKaynakPage() {
  const ozellik = useUrunOzellikleri();
  const secenekler = KAYNAK_SECENEKLERI.filter(s => ozellik[s.grup]);
  // "Tümü" seçiliyken sunucu yalnız lisanstaki fiş gruplarını listeler; hepsi açıksa parametre gönderilmez
  const gruplar = (['sarraf', 'doviz', 'perakende', 'ticari'] as const).filter(g => ozellik[g]);
  const [kayitlar, setKayitlar] = useState<EbelgeKaynakSatiri[]>([]);
  const [sayfa, setSayfa] = useState(1); const [toplam, setToplam] = useState(0);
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
  const yukle = async (p = 1) => {
    const id = ++requestId.current;
    setSecili([]);
    if (ilk && son && ilk > son) { setBusy(false); setHata('İlk tarih, son tarihten sonra olamaz.'); return; }
    setBusy(true); setHata(''); setListelendi(true);
    try { const data = await ebelgeService.kaynakListe({ sayfa: p, arama: arama.trim() || undefined, durum: durum || undefined,
      kaynak: kaynak || undefined, gruplar: !kaynak && gruplar.length < 4 ? gruplar.join(',') || 'yok' : undefined, belgeTuru: kaynak === 'DOVIZ' && dovizTipi ? Number(dovizTipi) : undefined,
      // Tam belge numarası (3 harf + 13 hane) yazıldıysa tarih aralığına bakılmadan doğrudan bulunur.
      ...(/^[A-Za-z0-9]{3}\d{13}$/.test(arama.trim()) ? {} : { baslangicTarihi: ilk || undefined, bitisTarihi: son || undefined }) });
      if (id === requestId.current) { setKayitlar(data.kayitlar); setToplam(data.toplam); setSayfa(p);
        if (pSec && !secUygulandi.current) { secUygulandi.current = true;
          const k = data.kayitlar.find(r => `${r.evrakTuru}:${r.belgeId}` === pSec);
          if (k && k.secilebilir) { setSecili([key(k)]); setSecBilgi({ tur: 'info', metin: `${k.belgeNo} fişi seçildi (${k.unvan}, ${ebelgeTutar(k.tutar, k.paraBirimi)}). Fatura fişin bilgileriyle oluşturulur; kontrol edip Gönder'e basın.` }); }
          else setSecBilgi({ tur: 'warning', metin: k ? `${k.belgeNo} fişi gönderilemez: ${k.engel || k.hata || 'seçilemiyor'}` : 'Banka hareketinin fişi bu listede bulunamadı; tarih ve kaynak süzgecini kontrol edin.' }); } }
    } catch (e: any) { if (id === requestId.current) { setKayitlar([]); setToplam(0); setHata(e.message || 'Kaynak belgeler alınamadı.'); } }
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
    for (const k of gidecekler) {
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
    await yukle(sayfa);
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
    for (const k of silinecekler) {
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
    await yukle(sayfa);
  };
  const secilebilir = kayitlar.filter(k => k.secilebilir);
  const isaretlenebilir = kayitlar.filter(k => k.secilebilir || silinebilir(k));
  const seciliGidecek = secilebilir.filter(k => secili.includes(key(k))).length;
  const seciliSilinecek = kayitlar.filter(k => silinebilir(k) && secili.includes(key(k))).length;
  return <div className="w-100 pb-3 ebelge-kaynak">
    {hata && <Alert variant="danger">{hata}</Alert>}
    {secBilgi && <Alert variant={secBilgi.tur} className="py-2">{secBilgi.metin}</Alert>}
    <Card className="mb-3"><Card.Body className="p-3"><Form onSubmit={e => { e.preventDefault(); void yukle(); }}><fieldset disabled={busy} className="kaynak-filtre">
      <Form.Group controlId="kaynak-arama"><Form.Label>Belge no / ünvan</Form.Label><Form.Control size="sm" value={arama} onChange={e => setArama(e.target.value)} /></Form.Group>
      <Form.Group controlId="kaynak-ilk"><Form.Label>İlk tarih</Form.Label><Form.Control size="sm" type="date" value={ilk} onChange={e => setIlk(e.target.value)} /></Form.Group>
      <Form.Group controlId="kaynak-son"><Form.Label>Son tarih</Form.Label><Form.Control size="sm" type="date" value={son} onChange={e => setSon(e.target.value)} /></Form.Group>
      <Form.Group controlId="kaynak-tur"><Form.Label>Kaynak</Form.Label><Form.Select size="sm" value={kaynak} onChange={e => setKaynak(e.target.value as Kaynak)}><option value="">Tümü</option>{secenekler.map(s => <option key={s.deger} value={s.deger}>{s.ad}</option>)}</Form.Select></Form.Group>
      <Form.Group controlId="kaynak-durum"><Form.Label>Durum</Form.Label><Form.Select size="sm" value={durum} onChange={e => setDurum(e.target.value)}><option value="">Tümü</option><option value="GONDERILMEDI">Gönderilmedi</option><option value="GONDERILDI">Gönderildi</option><option value="HATA">Gönderilemedi</option><option value="IPTAL">İptal</option><option value="ESKI_DONEM">Eski program dönemi</option></Form.Select></Form.Group>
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
      </div>
      <Table responsive size="sm" hover className="kaynak-tablo"><thead><tr><th>Seç</th><th>Belge no</th><th>Tarih</th><th>Ünvan</th><th>Tutar</th><th>Tür</th><th>Durum / hata açıklaması</th></tr></thead>
        <tbody>{kayitlar.map(k => { const rozet=durumRozet(k.durum); return <tr key={key(k)}>
          <td title={k.engel || undefined}><Form.Check aria-label={`${k.belgeNo} seç`} disabled={busy || !(k.secilebilir || silinebilir(k))} checked={secili.includes(key(k))} onChange={e => {
            setSecili(o => e.target.checked ? [...o,key(k)] : o.filter(id => id!==key(k)));
          }} /></td><td>{k.kaynak === 'DOVIZ' ? <Link to={`/vezne/doviz-fisi-duzeltme?id=${k.belgeId}`} title="Döviz fişini aç">{k.belgeNo}</Link> : <Button className="p-0 text-start" variant="link" disabled={busy} onClick={() => detayAc(k)}>{k.belgeNo}</Button>}</td><td><Button className="p-0 text-nowrap" variant="link" disabled={busy} title="PDF önizlemesini aç" onClick={() => pdfAc(k)}>{tarihYaz(k.tarih)}</Button></td><td>{k.unvan}</td><td className="text-nowrap">{ebelgeTutar(k.tutar,k.paraBirimi)}</td><td>{turAdi(k)}</td>
          <td className="kaynak-aciklama"><Badge bg={rozet.bg} text={rozet.text}>{rozet.etiket}</Badge>{k.hata && <div className="mt-1">{k.hata}</div>}
            {Number(k.fisIptal) === 1 && !iptalDurumuMu(k.durum) && <div className="mt-1">Fiş iptal edildi.</div>}
            {k.engel && k.engel !== k.hata && <div className="mt-1">{k.engel}</div>}
            {Number(k.eskiDurum) !== 0 && <div>Kaynak durum kodu: {k.eskiDurum}</div>}
            {k.eskiEttn && <div className="mt-1">ETTN: <span className="kaynak-ettn">{k.eskiEttn}</span></div>}
            {sonuclar[key(k)] && <div className="mt-2" role="status"><strong>{sonuclar[key(k)].durum}:</strong> {sonuclar[key(k)].mesaj}</div>}</td>
        </tr>; })}{!kayitlar.length && <tr><td colSpan={7}>{busy ? 'Yükleniyor…' : listelendi ? 'Seçilen tarih ve filtrelerde kayıt bulunamadı.' : 'Filtreleri seçip Listele düğmesine basın.'}</td></tr>}</tbody>
      </Table>
      <div className="d-flex gap-2 align-items-center"><Button size="sm" disabled={busy || sayfa<=1} onClick={() => yukle(sayfa-1)}>Önceki</Button><span>{toplam} kayıt · Sayfa {sayfa}</span><Button size="sm" disabled={busy || sayfa*50>=toplam} onClick={() => yukle(sayfa+1)}>Sonraki</Button></div>
    </Card.Body></Card>
    {!!Object.keys(sonuclar).length && <Card className="mt-3"><Card.Body><h6>İşlem sonuçları</h6><Table responsive size="sm"><thead><tr><th>Belge no</th><th>Sonuç</th><th>Açıklama</th></tr></thead><tbody>{Object.entries(sonuclar).map(([id,s]) => <tr key={id}><td>{s.no}</td><td>{s.durum}</td><td className="kaynak-aciklama">{s.mesaj}</td></tr>)}</tbody></Table></Card.Body></Card>}
    <Modal show={!!pdf} onHide={() => setPdf(null)} size="xl"><Modal.Header closeButton><Modal.Title>{pdf?.no} — PDF önizleme</Modal.Title></Modal.Header><Modal.Body className="p-0">{pdf && (pdf.html
        ? <iframe title="Belge önizlemesi" srcDoc={pdf.html} sandbox="allow-scripts allow-modals" referrerPolicy="no-referrer" style={{ width: '100%', height: '75vh', border: 0, background: '#fff' }} />
        : <iframe title="Belge PDF önizlemesi" src={pdf.url} style={{ width: '100%', height: '75vh', border: 0 }} />)}</Modal.Body><Modal.Footer>{pdf && !pdf.html && <a className="btn btn-primary btn-sm" href={pdf.url} download={`${pdf.no}.pdf`}>PDF indir</a>}</Modal.Footer></Modal>
    <Modal show={!!detay} onHide={() => setDetay(null)} size="lg"><Modal.Header closeButton><Modal.Title>{detay?.belgeNo} — Fiş detayı</Modal.Title></Modal.Header><Modal.Body>{detay && <><p>{detay.unvan} · {tarihYaz(detay.tarih)} · {detay.tur}</p><Table responsive><thead><tr><th>Açıklama</th><th>Miktar</th><th>Tutar</th><th>KDV</th></tr></thead><tbody>{detay.satirlar.map((s, i) => <tr key={i}><td>{s.ad}</td><td>{s.miktar}</td><td>{ebelgeTutar(s.tutar, detay.paraBirimi)}</td><td>{ebelgeTutar(s.kdv || 0, detay.paraBirimi)}</td></tr>)}</tbody></Table><strong>Toplam: {ebelgeTutar(detay.tutar, detay.paraBirimi)}</strong></>}</Modal.Body></Modal>
  </div>;
}
