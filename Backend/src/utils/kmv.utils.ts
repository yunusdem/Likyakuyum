/**
 * KMV uygulama şekli — fişe yazılan değer.
 *
 * Firma tanımındaki (TODVZ_TANIM.KMV_UYGULAMA_SEKLI) ve ekranlardaki anlam: 1 uygulanmasın, 2 kura dahil, 3 kurdan hariç.
 *
 * Fişteki (TODVZ_FIS.KMV_UYGULAMA_SEKLI) değeri ise sağlayıcının e-Döviz belge görünümleri (VODVZ_E_DOVIZ_BELGESI,
 * VODVZ_E_DOVIZ_BELGESI_XSLT, VODVZ_E_DOVIZ_BELGESI_NOTE) eski sürümün KMV_KURA_DAHIL biti gibi okur: yalnız 1 iken "K.M.V. Kura
 * dahildir" der ve ödenecek tutara KMV eklemez; 0 / 2 / 3 / boş iken KMV'yi ödenecek tutara ekler (19.11.2026'da aynı fişe sırayla
 * bu değerler yazılıp görünüm okunarak doğrulandı). e-Döviz gönderimi (ebelgeKaynak.service dovizGirdisi) ve belge çıktısı (belgeVeri)
 * tutarı bu görünümden alır.
 *
 * Bu yüzden "kura dahil" kaydedilen fişe 1 yazılır: 2 yazıldığında belgedeki ödenecek tutar, fişin ödeme tutarından KMV kadar fazla
 * çıkıyordu. "Uygulanmasın" (KMV tutarı 0) ve "kurdan hariç" değerleri olduğu gibi kalır.
 *
 * Şekil istekte gelmezse (Döviz Fişi ana kaydı, satır ekranı, Hızlı Satış, mobil onay göndermiyor) kayıt firma tanımındakini kullanır
 * (dovizFisSql.repository saveViaProcedure). Önceden fişe 0 yazılıyordu: "kura dahil" firmada fiş 2.560 TL iken e-Döviz belgesi
 * 2.565,12 TL çıkıyordu (01.12.2026, DVS2026000000050); yanlış yazılmış kayıtları göç 054 düzeltir.
 */
export const fisKmvKodu = (ekranSekli: number | null | undefined): number => {
  const s = Number(ekranSekli);
  if (s === 2) return 1;
  return s === 1 || s === 3 ? s : 0;
};

/** Ekran anlamıyla geçerli KMV şekli (1 / 2 / 3); başka her değer (boş, 0) için 0 — çağıran firma tanımına ya da 3'e düşer. */
export const gecerliKmvSekli = (v: unknown): 0 | 1 | 2 | 3 => {
  const s = Number(v);
  return s === 1 || s === 2 || s === 3 ? s : 0;
};
