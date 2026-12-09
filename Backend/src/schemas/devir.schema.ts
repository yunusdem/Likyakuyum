import { z } from "zod";

// Yıl sonu devri (docs/DEVIR_YOL_HARITASI.md). Firma tarafı (/company/devir) ve admin (/firmalar/:id/devir) aynı gövdeyi kullanır.
const gun = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Kesim tarihi YYYY-AA-GG olmalı.");
const kimlik = z.coerce.number().int().positive();
const ciftKimlik = z.string().trim().regex(/^\d+:\d+$/, "Geçersiz kalem.");
const liste = <T extends z.ZodTypeAny>(t: T) => z.array(t).max(100_000).optional();

const haric = z
  .object({
    vezne: liste(ciftKimlik),
    cariKart: liste(kimlik),
    cariBakiye: liste(ciftKimlik),
    emanet: liste(ciftKimlik),
    hesap: liste(ciftKimlik),
    banka: liste(kimlik),
    pos: liste(kimlik),
    stokKart: liste(kimlik),
    stokBakiye: liste(kimlik),
    urun: liste(z.string().trim().regex(/^(ALTIN|OZEL):\d+$/, "Geçersiz ürün.")),
  })
  .strict();

const devirGovdesi = z.object({
  kesim: gun,
  maliyetYontemi: z.enum(["ORTALAMA", "KAPANIS_KURU"]),
  numaratorYontemi: z.enum(["SIFIRLA", "DEVAM"]),
  ticariMaliyet: z.enum(["ORTALAMA", "SON_ALIS"]),
  firmalar: z
    .array(
      z.object({
        firmaId: kimlik,
        haric: haric.optional(),
        kayitsizMusteri: z.boolean().optional(),
        // Yalnız admin (K1, K7); firma tarafında yok sayılır
        yeniDbAdi: z.string().trim().max(64).optional(),
        yeniFirmaKodu: z.string().trim().max(20).optional(),
      })
    )
    .min(1)
    .max(2),
});

const adminFirma = z.object({ id: kimlik });

// ---- firma tarafı (firma oturumdan)
export const devirKalemSchema = z.object({ query: z.object({ kesim: gun }) });
export const devirBaslatSchema = z.object({ body: devirGovdesi });
export const devirIsSchema = z.object({ params: z.object({ isId: z.string().regex(/^[a-f0-9]{16}$/, "Geçersiz iş.") }) });
export const devirRaporSchema = z.object({ params: z.object({ devirId: kimlik }) });
export const devirGeriAlSchema = z.object({ body: z.object({ onay: z.literal(true, { errorMap: () => ({ message: "Geri almayı onaylayın." }) }) }) });

// ---- admin
export const adminDevirSchema = z.object({ params: adminFirma });
export const adminDevirKalemSchema = z.object({ params: adminFirma, query: z.object({ kesim: gun }) });
export const adminDevirBaslatSchema = z.object({ params: adminFirma, body: devirGovdesi });
export const adminDevirIsSchema = z.object({ params: adminFirma.extend({ isId: z.string().regex(/^[a-f0-9]{16}$/, "Geçersiz iş.") }) });
export const adminDevirRaporSchema = z.object({ params: adminFirma.extend({ devirId: kimlik }) });
export const adminDevirGeriAlSchema = z.object({ params: adminFirma, body: z.object({ onay: z.literal(true, { errorMap: () => ({ message: "Geri almayı onaylayın." }) }) }) });
