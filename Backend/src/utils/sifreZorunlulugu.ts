import { env } from "../config/env.config.js";

/**
 * Geçici şifreyle giren kullanıcı ilk girişte şifresini değiştirmeye zorlanır mı? Test ortamında (developer, ORTAM=test) hayır:
 * test kopyası (LIKYA_ADMIN_TEST) canlıdan alınırken işaretli kalan ya da testte başkasının yazdığı şifre girişten sonra
 * "Şifrenizi Belirleyin" ekranına düşürmesin (docs/KAYNAK_ALTIN_SIFRELER_YOL_HARITASI.md K7). Canlıda kural aynen.
 */
export const sifreDegisimiZorunlu = (sifreDegismeli: boolean | null | undefined): boolean => !!sifreDegismeli && env.ORTAM !== "test";
