/**
 * Devir / Devri Yenile / Devri Geri Al işi süren firmalar (bu süreçte). Ayrı dosyada: sıfırlama, veri aktarımı ve kalıcı silme bunu
 * denetler; devir servisini içe aktarsalar döngüsel bağımlılık olurdu.
 */
export const devirdekiFirmalar = new Set<number>();

/** Firma şu an bir devir / yenileme / geri alma işinde mi */
export const devirSuruyorMu = (firmaId: number): boolean => devirdekiFirmalar.has(firmaId);
