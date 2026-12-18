import { z } from "zod";
import { UserRole } from "../constants/roles.js";

// Giriş = Müşteri No + seçilen veritabanı (firmaId) + kullanıcı adı + şifre. Sunucu / veritabanı / SQL kullanıcısı ve
// şifresi artık istemciden alınmaz; firma kaydından (LIKYA_ADMIN) çözülür (docs/GIRIS_VE_EBELGE_DUZENLEME.md G3-G4).
export const loginSchema = z.object({
  body: z.object({
    musteriNo: z.string().trim().min(1, "Müşteri no girilmelidir").max(20),
    firmaId: z.coerce.number().int().positive("Lütfen veritabanını seçiniz"),
    username: z.string().min(1, "Kullanıcı adı girilmelidir"),
    password: z.string().min(1, "Şifre girilmelidir"),
  }),
});

// Alan değiştirme: geçilecek firma (aynı müşteri noya bağlı veritabanı); müşteri no oturumdaki firmadan alınır
export const alanDegistirSchema = z.object({
  body: z.object({
    firmaId: z.coerce.number().int().positive("Lütfen geçilecek alanı seçiniz"),
  }),
});

/** Alan geçişinde fiş aktarımı (docs/ALAN_FIS_AKTARIM.md §4.7) */
export const alanGecisAktarSchema = z.object({
  body: z.object({
    hedefFirmaId: z.coerce.number().int().positive().optional(),
    baslangic: z.string().max(40).optional(),
    zorla: z.boolean().optional(),
  }),
});

export const lisansYukleSchema = z.object({
  // Kod açık modül listesini taşır (ERP ~6000 karakter, katalog büyüdükçe artar); 8000 sınırı internetsiz müşteriyi kilitliyordu.
  // Kısa olan aktivasyon anahtarı da buradan gelir (tiresiz 18 karakter, docs/BULUT_VE_EXE_LISANS_YOL_HARITASI.md 16)
  body: z.object({ kod: z.string().trim().min(15, "Aktivasyon anahtarını ya da lisans kodunu eksiksiz yazın").max(64000) }),
});

export const ilkYoneticiSchema = z.object({
  body: z.object({
    username: z.string().trim().min(2, "Kullanıcı adı en az 2 karakter olmalıdır").max(30),
    fullName: z.string().trim().max(100).optional(),
    password: z.string().min(1, "Şifre girilmelidir").max(200),
  }),
});

export const musteriVeritabanlariSchema = z.object({
  query: z.object({
    musteriNo: z.string().trim().min(1, "Müşteri no girilmelidir").max(20),
  }),
});

export const registerSchema = z.object({
  body: z.object({
    username: z
      .string()
      .min(3, "Kullanıcı adı en az 3 karakter olmalıdır")
      .max(30, "Kullanıcı adı en fazla 30 karakter olabilir")
      .regex(/^[a-zA-Z0-9_-]+$/, "Kullanıcı adı yalnızca harf, rakam, alt çizgi ve tire içerebilir"),
    fullName: z.string().min(2, "Ad Soyad en az 2 karakter olmalıdır"),
    email: z.string().email("Geçerli bir e-posta adresi giriniz").optional(),
    password: z.string().min(6, "Şifre en az 6 karakter olmalıdır"),
    role: z.enum([UserRole.ADMIN, UserRole.MANAGER, UserRole.CASHIER, UserRole.USER]).default(UserRole.USER),
    cashierCode: z.string().default("00"),
  }),
});

export const refreshTokenSchema = z.object({
  body: z.object({
    refreshToken: z.string().min(1, "Refresh token zorunludur"),
  }),
});

// Şifre kuralı (8+ karakter, harf + rakam) serviste sifreKuralHatasi ile denetlenir.
export const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1, "Mevcut şifre girilmelidir").max(200),
    newPassword: z.string().min(1, "Yeni şifre girilmelidir").max(200),
  }),
});

export type LoginInput = z.infer<typeof loginSchema>["body"];
export type RegisterInput = z.infer<typeof registerSchema>["body"];
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>["body"];
