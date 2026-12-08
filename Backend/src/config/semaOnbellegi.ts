/**
 * Firma veritabanı başına "tablolar hazırlandı" önbellekleri (docs/FIRMA_SIFIRLAMA_YOL_HARITASI.md).
 *
 * Birçok depo, tembel kurulan tablolarını (IF OBJECT_ID … CREATE TABLE) her veritabanında bir kez denetler ve sonucu veritabanı adıyla
 * anahtarlanmış bir kümede tutar. Firma panelden sıfırlanınca (şablondan yeniden açılınca) AYNI ADLA yeni bir veritabanı gelir; küme
 * eskisinden kalırsa tembel tablolar hiç kurulmaz ve ekran "Invalid object name" verir. Bu yüzden kümeler buradan alınır ve sıfırlamada
 * o veritabanının anahtarları silinir.
 *
 * Anahtar biçimleri depolara göre değişir: `sunucu|db`, `sunucu:db`, `host:port:db` (getPoolKey). Veritabanı adı her zaman sondadır;
 * firma veritabanı adı `:` ya da `|` içeremez (klon.service AD_KURALI).
 */

const kumeler: Set<string>[] = [];

/** Depo için "hazırlandı" kümesi; sıfırlamada temizlenebilsin diye kayda geçer. */
export const hazirlikKumesi = (): Set<string> => {
  const kume = new Set<string>();
  kumeler.push(kume);
  return kume;
};

/** Anahtarın sonundaki veritabanı adı (küçük harf). */
export const anahtarVeritabani = (anahtar: string): string => {
  const i = Math.max(anahtar.lastIndexOf("|"), anahtar.lastIndexOf(":"));
  return anahtar.slice(i + 1).trim().toLowerCase();
};

/** Verilen veritabanının bütün "hazırlandı" kayıtlarını siler; silinen kayıt sayısını döner. */
export const veritabaniHazirliklariniUnut = (dbName: string): number => {
  const ad = dbName.trim().toLowerCase();
  if (!ad) return 0;
  let silinen = 0;
  for (const kume of kumeler) {
    for (const anahtar of [...kume]) {
      if (anahtarVeritabani(anahtar) === ad) {
        kume.delete(anahtar);
        silinen++;
      }
    }
  }
  return silinen;
};

/** Testler için: kayıtlı küme sayısı. */
export const kayitliKumeSayisi = (): number => kumeler.length;
