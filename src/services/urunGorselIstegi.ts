/**
 * Garson telefonu / misafir siparişi ürün görseli isteği (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ1): jetonlu (img etiketi
 * Authorization gönderemez). `cache: "no-store"` yok: sürümlü adres tarayıcıda 7 gün önbelleklenir. Hata oturumu düşürmez, görsel boş kalır.
 */
export async function gorselIstegi(adres: string, jeton: string | null): Promise<Blob> {
  const ctrl = new AbortController();
  const sure = setTimeout(() => ctrl.abort(), 30000);
  try {
    const r = await fetch(adres, { headers: { Accept: "image/*", ...(jeton ? { Authorization: `Bearer ${jeton}` } : {}) }, signal: ctrl.signal });
    if (!r.ok) throw new Error(`Görsel alınamadı (HTTP ${r.status}).`);
    return await r.blob();
  } finally { clearTimeout(sure); }
}
