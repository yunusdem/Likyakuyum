import { z } from "zod";
export const ebelgeTarihSchema = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((v) => { const d = new Date(v); return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v; }, "Geçerli bir takvim tarihi giriniz (YYYY-AA-GG).");
/**
 * e-Belge (ICE entegratör) istek doğrulama şemaları.
 */
export const ebelgeAyarSchema = z.object({
    ortam: z.enum(["CANLI", "TEST"]).default("CANLI"),
    servisUrl: z
        .string()
        .trim()
        .min(1, "Servis adresi zorunludur.")
        .url("Servis adresi geçerli bir URL olmalıdır.")
        .refine((v) => v.toLowerCase().startsWith("https://"), {
        message: "Servis adresi https:// ile başlamalıdır.",
    })
        .refine((v) => {
        try {
            return new URL(v).hostname.toLowerCase().endsWith(".iceteknoloji.com.tr");
        }
        catch {
            return false;
        }
    }, { message: "Servis adresi yalnızca *.iceteknoloji.com.tr alan adında olabilir." }),
    kullaniciAdi: z.string().trim().min(1, "Entegratör kullanıcı adı zorunludur.").max(100),
    // Boş bırakılırsa mevcut şifre korunur
    sifre: z.string().max(200).optional(),
    uygulamaAdi: z.string().trim().min(1).max(50).default("LikyaKuyumERP"),
    uygulamaSurum: z.string().trim().min(1).max(50).default("1.0"),
    firmaVkn: z
        .string()
        .trim()
        .max(11)
        .refine((v) => v === "" || /^\d{10,11}$/.test(v), {
        message: "Firma VKN/TCKN 10 veya 11 haneli rakam olmalıdır.",
    })
        .default(""),
    firmaAlias: z.string().trim().max(150).default(""),
    firmaIl: z.string().trim().max(50).default(""),
    firmaIlce: z.string().trim().max(50).default(""),
    aktif: z.boolean().default(false),
});
/* ==========================================================================
   Giden belge doğrulama (Faz 5)
   ========================================================================== */
const tarafSchema = z.object({
    vknTckn: z.string().trim().regex(/^\d{10}$|^\d{11}$/, "VKN 10, TCKN 11 haneli rakam olmalıdır."),
    unvan: z.string().trim().max(300).optional(),
    ad: z.string().trim().max(100).optional(),
    soyad: z.string().trim().max(100).optional(),
    vergiDairesi: z.string().trim().max(150).optional(),
    /** Mahalle / cadde / sokak */
    adres: z.string().trim().max(300).optional(),
    binaAdi: z.string().trim().max(150).optional(),
    binaNo: z.string().trim().max(50).optional(),
    kapiNo: z.string().trim().max(50).optional(),
    postaKodu: z.string().trim().max(10).optional(),
    ilce: z.string().trim().max(100).optional(),
    il: z.string().trim().max(100).optional(),
    ulke: z.string().trim().max(100).optional(),
    telefon: z.string().trim().max(50).optional(),
    faks: z.string().trim().max(50).optional(),
    eposta: z.string().trim().max(150).optional(),
    webAdresi: z.string().trim().max(200).optional(),
});
const satirSchema = z.object({
    ad: z.string().trim().min(1, "Mal/hizmet adı zorunludur.").max(300),
    aciklama: z.string().trim().max(500).optional(),
    miktar: z.number().positive("Miktar sıfırdan büyük olmalıdır."),
    birimKodu: z.string().trim().max(10).optional(),
    birimFiyat: z.number().min(0, "Birim fiyat negatif olamaz."),
    iskontoOrani: z.number().min(0).max(99.99).optional(),
    iskontoTutari: z.number().min(0).optional(),
    /** Senaryoya özel satır alanları */
    gtip: z.string().trim().max(20).optional(),
    teslimSarti: z.string().trim().max(50).optional(),
    kapCinsi: z.string().trim().max(50).optional(),
    kapNo: z.string().trim().max(50).optional(),
    kapAdet: z.number().min(0).optional(),
    kunyeNo: z.string().trim().max(50).optional(),
    malSahibi: z.string().trim().max(300).optional(),
    malSahibiVkn: z.string().trim().max(11).optional(),
    ilacTibbiCihaz: z.string().trim().max(100).optional(),
    etiketNo: z.string().trim().max(50).optional(),
    harcamaTipi: z.string().trim().max(100).optional(),
    makinaAdi: z.string().trim().max(150).optional(),
    makinaId: z.string().trim().max(50).optional(),
    makineTesvikSiraNo: z.string().trim().max(50).optional(),
    hizmetKodu: z.string().trim().max(50).optional(),
    not: z.string().trim().max(500).optional(),
    kdvOrani: z.number().min(0).max(100),
    /** KDV istisnası — kdvOrani 0 ile birlikte kullanılır (GİB istisna kodu) */
    istisnaKodu: z.string().trim().max(10).optional(),
    istisnaGerekcesi: z.string().trim().max(300).optional(),
    /** KDV tevkifatı — oran KDV tutarı üzerinden uygulanır */
    tevkifatKodu: z.string().trim().max(10).optional(),
    tevkifatOrani: z.number().min(0).max(100).optional(),
    /** Özel matrah — yalnızca OZELMATRAH tipinde; KDV bu tutar üzerinden hesaplanır */
    ozelMatrahKodu: z.string().trim().max(10).optional(),
    ozelMatrahGerekcesi: z.string().trim().max(300).optional(),
    ozelMatrahTutari: z.number().min(0).optional(),
});
const belgeRefSchema = z.object({
    no: z.string().trim().min(1).max(50),
    tarih: ebelgeTarihSchema.optional(),
    ad: z.string().trim().max(200).optional(),
    tur: z.string().trim().max(100).optional(),
    turKodu: z.string().trim().max(50).optional(),
});
export const ebelgeDogrulaSchema = z.object({
    belgeNo: z.string().trim().min(1, "Fatura numarası zorunludur."),
    uuid: z.string().trim().uuid().optional(),
    tarih: ebelgeTarihSchema.optional(),
    saat: z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/).optional(),
    senaryo: z.enum(["TEMELFATURA", "TICARIFATURA", "EARSIVFATURA", "YATIRIMTESVIK", "KAMU",
        "YOLCUBERABERFATURA", "IHRACAT", "HKS", "ILACTIBBICIHAZ", "IDIS"]),
    faturaTipi: z.enum(["SATIS", "IADE", "TEVKIFAT", "ISTISNA", "OZELMATRAH", "IHRACKAYITLI", "TEKNOLOJIDESTEK",
        "TEVKIFATIADE", "SGK", "HALTIPISATIS", "HALTIPIKOMISYONCU", "YTBSATIS", "YTBISTISNA", "YTBIADE"]),
    paraBirimi: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
    notlar: z.array(z.string().max(1000)).max(10).optional(),
    /** Boş bırakılırsa ayar + TODVZ_TANIM'dan tamamlanır */
    gonderici: tarafSchema.partial({ vknTckn: true }).optional(),
    alici: tarafSchema,
    satirlar: z.array(satirSchema).min(1, "Faturada en az bir satır bulunmalıdır.").max(500),
    /** IADE tipinde zorunlu: iade edilen asıl faturalar */
    iadeFaturalar: z
        .array(z.object({
        belgeNo: z.string().trim().min(1).max(40),
        tarih: z
            .string()
            .trim()
            .regex(/^\d{4}-\d{2}-\d{2}$/, "İade referans tarihi YYYY-AA-GG olmalıdır."),
    }))
        .max(50)
        .optional(),
    /** Sipariş / irsaliye / ÖKC / ek belge / IBAN — docs/ebelge-revizyon.md 2. tur Faz 8 */
    siparis: z.object({ no: z.string().trim().min(1).max(50), tarih: ebelgeTarihSchema.optional() }).optional(),
    irsaliyeler: z.array(belgeRefSchema).max(50).optional(),
    ekBelgeler: z.array(belgeRefSchema).max(50).optional(),
    okc: z.object({
        fisNo: z.string().trim().max(50).optional(),
        fisTipi: z.string().trim().max(50).optional(),
        fisTarihi: ebelgeTarihSchema.optional(),
        fisSaati: z.string().trim().max(8).optional(),
        okcNo: z.string().trim().max(50).optional(),
        zNo: z.string().trim().max(50).optional(),
    }).optional(),
    iban: z.object({ iban: z.string().trim().max(34), paraBirimi: z.string().trim().max(3).optional() }).optional(),
    /** Senaryoya özel bloklar — docs/ebelge-revizyon.md 2. tur Faz 10-12 */
    ihracat: z.object({
        firmaUnvani: z.string().trim().max(300).optional(),
        vkn: z.string().trim().max(11).optional(),
        ulke: z.string().trim().max(100).optional(),
        sehir: z.string().trim().max(100).optional(),
        ilce: z.string().trim().max(100).optional(),
        teslimSarti: z.string().trim().max(50).optional(),
        gonderimSekli: z.string().trim().max(50).optional(),
    }).optional(),
    turist: z.object({
        ad: z.string().trim().max(100).optional(),
        soyad: z.string().trim().max(100).optional(),
        ulke: z.string().trim().max(100).optional(),
        uyruk: z.string().trim().max(100).optional(),
        sehir: z.string().trim().max(100).optional(),
        ilce: z.string().trim().max(100).optional(),
        pasaportNo: z.string().trim().max(50).optional(),
        pasaportTarihi: ebelgeTarihSchema.optional(),
        bankaAdi: z.string().trim().max(150).optional(),
        subeAdi: z.string().trim().max(150).optional(),
        hesapNo: z.string().trim().max(50).optional(),
        hesapParaBirimi: z.string().trim().max(3).optional(),
        odemeNotu: z.string().trim().max(300).optional(),
    }).optional(),
    araciKurum: z.object({
        vknTckn: z.string().trim().max(11).optional(),
        pk: z.string().trim().max(150).optional(),
        unvan: z.string().trim().max(300).optional(),
        ulke: z.string().trim().max(100).optional(),
        sehir: z.string().trim().max(100).optional(),
        ilce: z.string().trim().max(100).optional(),
    }).optional(),
    idisSevkiyatNo: z.string().trim().max(50).optional(),
    ytb: z.object({ no: z.string().trim().max(50).optional(), tarih: ebelgeTarihSchema.optional() }).optional(),
    muafiyetSebebi: z.string().trim().max(300).optional(),
    halMasraflari: z.array(z.object({
        ad: z.string().trim().min(1).max(100),
        tutar: z.number().min(0),
        kdvOrani: z.number().min(0).max(100).optional(),
    })).max(20).optional(),
    earsiv: z.object({
        tip: z.enum(["NORMAL", "INTERNET"]).optional(),
        gonderimSekli: z.enum(["KAGIT", "ELEKTRONIK"]).optional(),
    }).optional(),
    /** Kuyum lisansında Kütükçü düzenindeki görünüm şablonu (docs/EBANKA_FATURALANDIRMA_YOL_HARITASI.md EF27) */
    gorunum: z.enum(["KUYUM"]).optional(),
    /** TRY dışı belgelerde TL karşılığı kur */
    dovizKuru: z
        .object({
        kur: z.number().positive("Kur sıfırdan büyük olmalıdır."),
        tarih: z
            .string()
            .trim()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional(),
    })
        .optional(),
    /** HTML önizleme istenip istenmediği */
    onizleme: z.boolean().default(true),
});
/** Taslak gönderimi — doğrulama şemasının aynısı + alıcı etiketi */
export const ebelgeTaslakSchema = ebelgeDogrulaSchema
    .omit({ onizleme: true })
    .extend({ aliciAlias: z.string().trim().max(150).optional() });
export const ebelgeArsivSenkronizeSchema = z.object({
    baslangic: ebelgeTarihSchema,
    bitis: ebelgeTarihSchema,
    limit: z.number().int().min(1).max(500).default(250),
}).refine((v) => v.baslangic <= v.bitis &&
    new Date(v.bitis).getTime() - new Date(v.baslangic).getTime() <= 366 * 86400000, "Tarih aralığı sıralı ve en fazla 366 gün olmalıdır.");
export const ebelgeArsivListeSchema = z.object({
    sayfa: z.coerce.number().int().min(1).max(100000).default(1),
    arama: z.string().trim().max(200).default(""),
});
export const ebelgeArsivStatuSchema = z.object({
    uuid: z.string().uuid(),
    statu: z.enum(["Okunmadı", "Okundu", "Islendi", "Islenmedi"]),
});
/* ==========================================================================
   e-İrsaliye (Faz 9)

   Alan adları UBL-TR şema sınıfından doğrulandı:
   ICE_INTAGRATION_v1.0.3/.../UBL/UBLTR-Delivery-2_1.cs
   ========================================================================== */
const irsTarafSchema = z.object({
    vknTckn: z.string().trim().regex(/^\d{10}$|^\d{11}$/, "VKN 10, TCKN 11 haneli rakam olmalıdır."),
    unvan: z.string().trim().max(300).optional(),
    ad: z.string().trim().max(100).optional(),
    soyad: z.string().trim().max(100).optional(),
    vergiDairesi: z.string().trim().max(150).optional(),
    adres: z.string().trim().max(300).optional(),
    ilce: z.string().trim().max(100).optional(),
    il: z.string().trim().max(100).optional(),
    telefon: z.string().trim().max(50).optional(),
    eposta: z.string().trim().max(150).optional(),
});
const irsSatirSchema = z.object({
    ad: z.string().trim().min(1, "Mal adı zorunludur.").max(300),
    aciklama: z.string().trim().max(500).optional(),
    miktar: z.number().positive("Sevk miktarı sıfırdan büyük olmalıdır."),
    birimKodu: z.string().trim().max(10).optional(),
    stokKodu: z.string().trim().max(60).optional(),
    marka: z.string().trim().max(150).optional(),
    not: z.string().trim().max(300).optional(),
});
const TARIH = /^\d{4}-\d{2}-\d{2}$/;
const PLAKA = /^[A-Z0-9 -]+$/i;
export const ebelgeIrsaliyeSchema = z.object({
    belgeNo: z.string().trim().min(1, "İrsaliye numarası zorunludur."),
    uuid: z.string().trim().max(60).optional(),
    tarih: z.string().trim().regex(TARIH, "Tarih YYYY-AA-GG biçiminde olmalıdır.").optional(),
    saat: z.string().trim().regex(/^\d{2}:\d{2}:\d{2}$/).optional(),
    senaryo: z.literal("TEMELIRSALIYE").optional(),
    irsaliyeTipi: z.enum(["SEVK", "MATBUDAN"]),
    notlar: z.array(z.string().max(1000)).max(10).optional(),
    gonderici: irsTarafSchema.partial({ vknTckn: true }).optional(),
    alici: irsTarafSchema,
    satirlar: z.array(irsSatirSchema).min(1, "İrsaliyede en az bir satır bulunmalıdır.").max(500),
    sevkiyat: z.object({
        sevkTarihi: z.string().trim().regex(TARIH, "Fiili sevk tarihi YYYY-AA-GG olmalıdır."),
        sevkSaati: z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/, "Geçerli fiili sevk saati zorunludur (SS:DD:SS)."),
        plaka: z.string().trim().min(1, "Plaka/dorse bilgisi zorunludur.").max(50)
            .regex(PLAKA, "Plaka/dorse yalnızca harf, rakam, boşluk ve tire içerebilir."),
        /** 14.09.2026 GİB Schematron plaka/dorse schemeID değeri. */
        plakaTuru: z.enum([
            "PLAKA", "DORSE", "DORSEPLAKA",
            "YABANCIPLAKA", "YABANCIDORSE", "YABANCIDORSEPLAKA",
        ]).default("PLAKA"),
        soforler: z
            .array(z.object({
            ad: z.string().trim().min(1).max(100),
            soyad: z.string().trim().min(1).max(100),
            tckn: z.string().trim().regex(/^\d{11}$/, "Şoför TCKN 11 haneli olmalıdır.").optional(),
        }))
            .max(5)
            .optional(),
        tasiyici: z
            .object({
            vknTckn: z.string().trim().regex(/^\d{10}$|^\d{11}$/),
            unvan: z.string().trim().min(1).max(300),
        })
            .optional(),
        teslimatAdresi: z
            .object({
            postaKodu: z.string().trim().regex(/^\d{5}$/, "Teslimat posta kodu 5 haneli olmalıdır."),
            adres: z.string().trim().max(300).optional(),
            ilce: z.string().trim().max(100).optional(),
            il: z.string().trim().max(100).optional(),
            ulke: z.string().trim().max(100).optional(),
        }),
    }),
    siparisNo: z.string().trim().max(60).optional(),
    siparisTarihi: z.string().trim().regex(TARIH).optional(),
    aliciAlias: z.string().trim().max(150).optional(),
    /** Sarraf satış fişinden oluşturulan irsaliye (docs/NUMARATOR_YOL_HARITASI.md N3) */
    sarrafFisId: z.number().int().positive().optional(),
    onizleme: z.boolean().default(true),
});
/* ==========================================================================
   e-Gider Pusulası (Faz 8d)

   Alan adları ve enum değerleri GİB'in resmî paketinden alınmıştır:
   docs/ice/gib-faz8/gider-paketi/ (eArsiv.xsd + 4 örnek XML)
   ========================================================================== */
const gpTarafSchema = z.object({
    vknTckn: z.string().trim().regex(/^\d{10}$|^\d{11}$/, "VKN 10, TCKN 11 haneli rakam olmalıdır."),
    unvan: z.string().trim().max(300).optional(),
    ad: z.string().trim().max(100).optional(),
    soyad: z.string().trim().max(100).optional(),
    vergiDairesi: z.string().trim().max(150).optional(),
    adres: z.string().trim().max(300).optional(),
    ilce: z.string().trim().max(100).optional(),
    il: z.string().trim().max(100).optional(),
    telefon: z.string().trim().max(50).optional(),
    eposta: z.string().trim().max(150).optional(),
});
const gpSatirSchema = z.object({
    ad: z.string().trim().min(1, "Mal/hizmet adı zorunludur.").max(300),
    aciklama: z.string().trim().max(500).optional(),
    miktar: z.number().positive("Miktar sıfırdan büyük olmalıdır."),
    birimKodu: z.string().trim().max(10).optional(),
    birimFiyat: z.number().min(0, "Birim fiyat negatif olamaz."),
    vergiOrani: z.number().min(0).max(100),
});
export const ebelgeGiderPusulasiSchema = z.object({
    belgeNo: z.string().trim().min(1, "Belge numarası zorunludur."),
    uuid: z.string().trim().max(60).optional(),
    tarih: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır.")
        .optional(),
    saat: z.string().trim().regex(/^\d{2}:\d{2}:\d{2}$/).optional(),
    belgeTipi: z.enum(["SATIS", "IADE"]),
    paraBirimi: z.string().trim().length(3).optional(),
    notlar: z.array(z.string().max(1000)).max(10).optional(),
    gonderici: gpTarafSchema.partial({ vknTckn: true }).optional(),
    alici: gpTarafSchema,
    satirlar: z.array(gpSatirSchema).min(1, "En az bir satır bulunmalıdır.").max(500),
    // Boş bırakılan kod "verilmedi" sayılır (üreteç 0015 kullanır); "" eskiden şemada reddediliyordu (docs/E_GIDER_YOL_HARITASI.md K20)
    vergiTuruKodu: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().regex(/^\d{4}$/, "Vergi türü kodu 4 haneli olmalıdır.").optional()),
    iadeDayanak: z
        .object({
        belgeTipi: z.enum(["EARSIV_FATURA", "BELGESIZ", "SATIS_FISI"]),
        belgeNo: z.string().trim().max(60).optional(),
        belgeTarihi: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Dayanak belge tarihi YYYY-AA-GG olmalıdır."),
    })
        .optional(),
    iadeKanali: z
        .object({
        tip: z.enum(["IADEKODU", "SMS"]),
        saglayiciAdi: z.string().trim().max(150),
        saglayiciVkn: z.string().trim().max(11),
        kod: z.string().trim().max(60).optional(),
        telefon: z.string().trim().max(20).optional(),
    })
        .optional(),
    kargo: z
        .object({
        vkn: z.string().trim().regex(/^\d{10}$/, "Kargo firması VKN 10 haneli olmalıdır."),
        unvan: z.string().trim().min(1).max(300),
        yetkiBelgeNo: z.string().trim().max(60).optional(),
        il: z.string().trim().max(100).optional(),
        ilce: z.string().trim().max(100).optional(),
    })
        .optional(),
});
/**
 * Gider pusulası şema hatalarını kullanıcının okuyacağı metne çevirir: hangi alan, ne sorun (K20). Eskiden yalnız
 * "Gider pusulası bilgileri geçersiz." dönüyordu, hatalı alan görünmüyordu.
 */
const GIDER_ALAN_ADLARI = {
    belgeNo: "Belge no",
    tarih: "Tarih",
    saat: "Saat",
    belgeTipi: "İşlem",
    vergiTuruKodu: "Vergi türü kodu",
    alici: "Satıcı",
    vknTckn: "TC / VKN",
    unvan: "Ünvan",
    ad: "Ad",
    soyad: "Soyad",
    il: "İl",
    ilce: "İlçe",
    adres: "Adres",
    satirlar: "Satırlar",
    aciklama: "Açıklama",
    miktar: "Miktar",
    birimKodu: "Birim",
    birimFiyat: "Birim fiyat",
    vergiOrani: "Vergi %",
    iadeDayanak: "İade dayanağı",
    belgeTarihi: "Dayanak tarihi",
    notlar: "Not",
};
const ZOD_KOD_METNI = {
    invalid_type: "girilmeli ya da geçersiz",
    too_small: "çok kısa ya da çok küçük",
    too_big: "çok uzun ya da çok büyük",
    invalid_enum_value: "geçersiz seçim",
    invalid_string: "biçimi hatalı",
};
export const giderHataMetni = (issues) => {
    const parcalar = issues.slice(0, 6).map((i) => {
        const yol = i.path
            .map((p, idx) => (typeof p === "number" ? (i.path[idx - 1] === "satirlar" ? `${p + 1}. satır` : `${p + 1}.`) : GIDER_ALAN_ADLARI[p] || p))
            .filter((p) => p !== "Satırlar" || i.path.length === 1)
            .join(" › ");
        // Şemadaki Türkçe mesaj varsa o; zod'un İngilizce varsayılanı yerine kısa Türkçe karşılık
        const mesaj = /[çğıöşüÇĞİÖŞÜ]|zorunlu|olmalı/.test(i.message) ? i.message.replace(/\.$/, "") : ZOD_KOD_METNI[i.code] || "geçersiz";
        return yol ? `${yol}: ${mesaj}` : mesaj;
    });
    const fazla = issues.length > 6 ? ` (+${issues.length - 6} hata daha)` : "";
    return `Gider pusulası bilgileri geçersiz — ${parcalar.join(" · ")}${fazla}`;
};
export const ebelgeMustahsilSchema = z.object({
    belgeNo: z.string().trim().regex(/^[A-Za-z0-9]{3}\d{13}$/),
    uuid: z.string().uuid().optional(), tarih: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    saat: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/).optional(),
    paraBirimi: z.literal("TRY").optional(), notlar: z.array(z.string().trim().max(1000)).max(10).optional(),
    gonderici: gpTarafSchema.partial({ vknTckn: true }).optional(), uretici: gpTarafSchema,
    smsKodu: z.string().trim().min(1).max(60), smsSaglayiciAdi: z.string().trim().min(1).max(150),
    smsSaglayiciVkn: z.string().regex(/^\d{10}$/),
    satirlar: z.array(z.object({ ad: z.string().trim().min(1).max(300), aciklama: z.string().trim().max(1000).optional(),
        miktar: z.number().positive(), birimKodu: z.string().trim().max(10).optional(), birimFiyat: z.number().nonnegative(),
        stopajOrani: z.number().min(0).max(100), stopajKodu: z.string().regex(/^\d{4}$/), stopajAdi: z.string().trim().max(150).optional() })).min(1).max(500),
});
// evrakTuru 0 = fatura görünümü, 99 = e-Döviz fişi (DOVIZ_EVRAK_TURU).
// e-Döviz'de belgeTuru alanı FIS_TIPI'dir; fatura türlerinden daha geniş olabilir.
export const ebelgeKaynakKimlikSchema = z.union([
    z.object({
        evrakTuru: z.literal(0), belgeId: z.number().int().positive(), belgeTuru: z.number().int().min(0).max(3),
    }),
    z.object({
        evrakTuru: z.literal(99), belgeId: z.number().int().positive(), belgeTuru: z.number().int().min(0).max(255),
        belgeNo: z.string().trim().min(1).max(40).optional(),
    }),
    // Perakende fişi (docs/PERAKENDE_EBELGE_YOL_HARITASI.md P11): belgeTuru = fiş tipi (0 alış, 1 satış, 2 iade)
    z.object({
        evrakTuru: z.literal(98), belgeId: z.number().int().positive(), belgeTuru: z.number().int().min(0).max(2),
    }),
]);
export const ebelgeKaynakGonderSchema = z.intersection(ebelgeKaynakKimlikSchema, z.object({
    parmakizi: z.string().regex(/^[a-f0-9]{64}$/),
    // e-Döviz'de senaryo yerine CreditNoteTypeCode taşınır; fatura senaryoları sabit kalır.
    senaryo: z.union([z.enum(["TICARIFATURA", "EARSIVFATURA"]), z.string().trim().min(1).max(40)]),
    // KDV'li sarraf alışını "KDV 0" olarak göndermeye onay (docs/E_GIDER_YOL_HARITASI.md K9)
    kdvSifir: z.boolean().optional(),
}));
// Kaynak'tan toplu gönderim (docs/EBELGE_SIRA_VE_HIZ.md S3): seçilen fişler tek istekte; KDV onayı (kdvSifir) belge başına
export const ebelgeKaynakTopluGonderSchema = z.object({
    // listeNo: listede görünen belge no (yalnız sıralama: hazırlaması geçmeyen belge de serisindeki yerinde kalsın, sonrakiler bekletilsin)
    belgeler: z.array(z.intersection(ebelgeKaynakKimlikSchema, z.object({ kdvSifir: z.boolean().optional(), listeNo: z.string().trim().max(40).optional() }))).min(1).max(500),
    // Varsayılan açık: seride gönderilemeyen belgeden sonraki numaralar gönderilmez (seride boşluk kalmasın)
    siraKorunsun: z.boolean().optional(),
    // Önceki parçada duran seriler (docs/EBELGE_HATADA_DURMA_VE_NUMARA.md D3): bu parçada o serilerin belgeleri gönderilmez
    onceDuranlar: z.array(z.object({
        seri: z.string().trim().regex(/^[A-Z0-9]{3}\d{4}$/),
        belgeNo: z.string().trim().max(40),
        sebep: z.string().max(2000),
        belirsiz: z.boolean().optional(),
    })).max(100).optional(),
});
const kaynakTarih = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v, "Geçersiz tarih");
export const ebelgeKaynakListeSchema = z.object({
    arama: z.string().trim().max(150).optional(), durum: z.string().max(30).optional(),
    belgeTuru: z.coerce.number().int().min(0).max(255).optional(),
    kaynak: z.enum(["FATURA", "IRSALIYE", "GIDER", "DOVIZ", "PERAKENDE_SATIS", "PERAKENDE_ALIS", "TICARI_SATIS"]).optional(),
    // Lisanstaki fiş grupları ("sarraf,doviz"); "yok" hiçbiri. Verilmezse hepsi listelenir. ticari: Ticari satış fişi (docs/TICARI_ISLEMLER_YOL_HARITASI.md)
    gruplar: z.string().regex(/^(yok|(sarraf|doviz|perakende|ticari)(,(sarraf|doviz|perakende|ticari))*)$/).transform(v => v === 'yok' ? [] : v.split(',')).optional(),
    // Belge türü süzgeci (docs/KAYNAK_BELGE_TURU_FILTRE.md B1); Kaynak süzgeciyle birlikte uygulanır
    eBelgeTuru: z.enum(["EFATURA", "EARSIV", "EIRSALIYE", "EGIDER", "EDOVIZ"]).optional(),
    sayfa: z.coerce.number().int().min(1).max(100000).default(1),
    baslangicTarihi: kaynakTarih.optional(), bitisTarihi: kaynakTarih.optional(),
}).refine(v => !v.baslangicTarihi || !v.bitisTarihi || v.baslangicTarihi <= v.bitisTarihi, "Tarih aralığı geçersiz.");
/** Kod dürbünü (istisna / tevkifat / özel matrah / ihraç kayıtlı) — docs/ebelge-revizyon.md K8 */
const ebelgeKodTuru = z.enum(["ISTISNA", "TEVKIFAT", "OZELMATRAH", "IHRACKAYITLI"]);
export const ebelgeKodListeSchema = z.object({ tur: ebelgeKodTuru.optional() });
export const ebelgeKodEkleSchema = z.object({
    tur: ebelgeKodTuru,
    kod: z.string().trim().regex(/^\d{3,4}$/, "Kod 3-4 haneli sayı olmalıdır."),
    ad: z.string().trim().min(3, "Açıklama en az 3 karakter olmalıdır.").max(300),
    oran: z.coerce.number().min(0).max(100).nullish(),
});
/** Yerel taslak — docs/ebelge-revizyon.md K3. ICERIK formun hâlidir; gönderimde asıl şemalar yeniden doğrular. */
const yerelTaslakTuru = z.enum(["EArsiv", "EFatura", "EIrsaliye", "EGiderPusulasi", "EMustahsil"]);
export const ebelgeYerelTaslakListeSchema = z.object({ belgeTuru: yerelTaslakTuru.optional() });
export const ebelgeYerelTaslakKaydetSchema = z.object({
    id: z.coerce.number().int().positive().optional(),
    belgeTuru: yerelTaslakTuru,
    belgeNo: z.string().trim().max(40).nullish(),
    aliciVkn: z.string().trim().max(11).nullish(),
    aliciUnvan: z.string().trim().max(300).nullish(),
    tutar: z.coerce.number().finite().nullish(),
    paraBirimi: z.string().trim().max(10).nullish(),
    icerik: z.record(z.string(), z.unknown()),
}).refine((v) => JSON.stringify(v.icerik).length <= 500_000, "Taslak içeriği çok büyük.");
/** Fatura serileri — E-Belge Ayarları (docs/GIRIS_VE_EBELGE_DUZENLEME.md R3) */
export const ebelgeSeriKaydetSchema = z.object({
    liste: z.array(z.object({
        belgeTuru: z.enum(["EFatura", "EArsiv", "EGider", "EIrsaliye"]),
        seri: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3}$/, "Seri 3 karakter (harf/rakam) olmalıdır."),
        varsayilan: z.boolean().default(false),
    })).max(30, "En fazla 30 seri tanımlanabilir."),
});
/** Firma NACE kodları ve izin verilen KDV oranları — docs/GIRIS_VE_EBELGE_DUZENLEME.md N1 */
export const EBELGE_KDV_ORANLARI = [0, 1, 8, 10, 18, 20];
export const ebelgeNaceKaydetSchema = z.object({
    liste: z.array(z.object({
        kod: z.string().trim().regex(/^\d{2}(\.\d{1,2}){0,2}$/, "NACE kodu 47.77.01 biçiminde olmalıdır."),
        aciklama: z.string().trim().max(200).default(""),
        oranlar: z.array(z.number().int().refine((o) => EBELGE_KDV_ORANLARI.includes(o), "Geçersiz KDV oranı."))
            .min(1, "Her NACE kodu için en az bir KDV oranı seçilmelidir.").max(6),
    })).max(20, "En fazla 20 NACE kodu girilebilir."),
});
/** KNSK (kamu nüfuzuna sahip kişi) — docs/ebelge-revizyon.md K9 */
const knskVkn = z.string().trim().regex(/^\d{10,11}$/, "VKN 10, TCKN 11 haneli olmalıdır.");
export const ebelgeKnskVknSchema = z.object({ vkn: knskVkn });
export const ebelgeKnskListeSchema = z.object({ yaklasan: z.enum(["0", "1"]).optional() });
export const ebelgeKnskOnaySchema = z.object({
    vknTckn: knskVkn,
    ad: z.string().trim().max(300).nullish(),
    aciklama: z.string().trim().max(500).nullish(),
});
