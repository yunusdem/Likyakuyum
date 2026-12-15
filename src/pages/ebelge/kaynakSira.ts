/**
 * e-Belge › Kaynak sırası (docs/EBELGE_SIRA_VE_HIZ.md S2): önce gün eski → yeni, gün içinde belge no küçük → büyük, numarasız satır
 * günün sonunda. Sunucunun liste sırasıyla (ebelgeKaynak.repository list ORDER BY) aynı; toplu Gönder seçilenleri bu sırayla gönderir.
 */
type SiraSatiri = { tarih: string; belgeNo?: string | null; evrakTuru: number; belgeId: number; belgeTuru: number };
/** Satırın günü (sunucu duvar saatini UTC olarak verir: ilk 10 karakter yerel gündür; ekrandaki tarih de böyle yazılır) */
export const kaynakGunu = (t: string) => String(t || '').slice(0, 10);
const no = (k: SiraSatiri) => String(k.belgeNo || '').trim();
export function kaynakSiraKarsilastir(a: SiraSatiri, b: SiraSatiri): number {
  const ga = kaynakGunu(a.tarih), gb = kaynakGunu(b.tarih);
  if (ga !== gb) return ga < gb ? -1 : 1;
  const na = no(a), nb = no(b);
  if (!na !== !nb) return na ? -1 : 1;
  if (na !== nb) return na < nb ? -1 : 1;
  return a.evrakTuru - b.evrakTuru || a.belgeId - b.belgeId || a.belgeTuru - b.belgeTuru;
}
export const kaynakGonderimSirasi = <T extends SiraSatiri>(liste: T[]): T[] => [...liste].sort(kaynakSiraKarsilastir);
/** "Önce EFA2026000005589, 5590 gönderilmeli": ilk numara tam, sonrakiler yalnız sıra (sunucudaki onceMetni ile aynı) */
export function onceMetni(nolar: string[], enCok = 12): string {
  if (!nolar.length) return '';
  const kisa = nolar.slice(0, enCok).map((n, i) => (i ? String(Number(n.slice(7))) : n));
  return `Önce ${kisa.join(', ')}${nolar.length > enCok ? ` … (toplam ${nolar.length} belge)` : ''} gönderilmeli`;
}
type EngelSatiri = SiraSatiri & { siraCakismasi?: string | null; oncekiBekleyenler?: string[] | null; oncekiBekleyenSayisi?: number | null };
/**
 * Gönderim sırasına dizilmiş seçimin engelleri; biri bile varsa gönderim hiç başlamaz (numara yakılmaz):
 * - numara / tarih sırası çakışan satır (S1),
 * - aynı seri + yılda kendisinden küçük numaralı gitmemiş Sarraf / Perakende / Ticari fişi seçimde yoksa ya da seçimde ondan sonra geliyorsa.
 *   Seçim küçükten büyüğe hepsini kapsıyorsa engel yok.
 */
export function siraEngelleri<T extends EngelSatiri>(sirali: T[]): { no: string; metin: string }[] {
  const engel: { no: string; metin: string }[] = [];
  const onceGiden = new Set<string>();
  for (const k of sirali) {
    const n = no(k);
    const cakisma = String(k.siraCakismasi || '').trim();
    if (cakisma) engel.push({ no: n || '—', metin: cakisma });
    const once = (k.oncekiBekleyenler || []).map(x => String(x).trim().toUpperCase());
    const eksik = once.filter(x => !onceGiden.has(x));
    // Sunucu listeyi sınırladıysa (çok sayıda küçük numara) hepsi doğrulanamaz: gönderilmez
    const tamDegil = Number(k.oncekiBekleyenSayisi || 0) > once.length;
    if (eksik.length || tamDegil) engel.push({ no: n || '—', metin: `${onceMetni(eksik.length ? eksik : once)}${tamDegil ? ` (toplam ${k.oncekiBekleyenSayisi} küçük numaralı belge bekliyor)` : ''}; küçük numaralılar seçimde bu belgeden önce olmalı.` });
    if (n) onceGiden.add(n.toUpperCase());
  }
  return engel;
}
