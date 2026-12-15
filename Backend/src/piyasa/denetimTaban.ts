// Bu dosya Backend/src/scripts/piyasa-taban-uret.ts ile üretilir; elle düzenlemeyin (docs/PIYASA_YOL_HARITASI.md "Kaynak denetimi").
import type { KaynakTabani } from "./tipler.js";

export const TABAN_URETIM: string | null = "2026-12-15T08:52:46.957Z";

export const DENETIM_TABANI: Record<string, KaynakTabani> = {
  harem: {
    ortak: ["ATA5_ESKI", "ATA5_YENI", "ATA_ESKI", "ATA_YENI", "AUDTRY", "AUDUSD", "AYAR14", "AYAR22", "CADTRY", "CEYREK_ESKI", "CEYREK_YENI", "CHFTRY", "EURKG", "EURTRY", "EURUSD", "GBPTRY", "GBPUSD", "GRAM", "GREMSE_ESKI", "GREMSE_YENI", "GUMUS_ONS", "GUMUS_TL", "GUMUS_USD", "HAS", "JODTRY", "JODUSD", "JPYTRY", "KWDTRY", "KWDUSD", "ONS", "SARTRY", "TAM_ESKI", "TAM_YENI", "USDCAD", "USDCHF", "USDJPY", "USDKG", "USDQAR", "USDSAR", "USDTRY", "XAUXAG", "YARIM_ESKI", "YARIM_YENI"],
    satir: ["ALTIN", "ATA5_ESKI", "ATA5_YENI", "ATA_ESKI", "ATA_YENI", "AUDTRY", "AUDUSD", "AYAR14", "AYAR22", "CADTRY", "CEYREK_ESKI", "CEYREK_YENI", "CHFTRY", "EURKG", "EURTRY", "EURUSD", "GBPTRY", "GBPUSD", "GREMESE_ESKI", "GREMESE_YENI", "GUMUSTRY", "GUMUSUSD", "ISC_ATA", "ISC_ATA5", "ISC_CEYREK", "ISC_GREMESE", "ISC_TEK", "ISC_YARIM", "JODTRY", "JODUSD", "JPYTRY", "KULCEALTIN", "KWDTRY", "KWDUSD", "ONS", "SARTRY", "TEK_ESKI", "TEK_YENI", "USDCAD", "USDCHF", "USDJPY", "USDKG", "USDQAR", "USDSAR", "USDTRY", "XAGUSD", "XAUXAG", "YARIM_ESKI", "YARIM_YENI"],
  },
  kapalicarsi: {
    ortak: ["ATA5_ESKI", "ATA5_YENI", "ATA_ESKI", "ATA_YENI", "AUDTRY", "AYAR14", "AYAR22", "CADTRY", "CEYREK_ESKI", "CEYREK_YENI", "CHFTRY", "DXY", "EURKG", "EURTRY", "EURUSD", "GBPTRY", "GBPUSD", "GRAM", "GREMSE_ESKI", "GREMSE_YENI", "GUMUS_ONS", "GUMUS_TL", "GUMUS_USD", "HAS", "JODTRY", "JPYTRY", "KWDTRY", "NOKTRY", "ONS", "SARTRY", "SEKTRY", "TAM_ESKI", "TAM_YENI", "USDCHF", "USDJPY", "USDKG", "USDRUB", "USDSEK", "USDSGD", "USDTRY", "XAUXAG", "YARIM_ESKI", "YARIM_YENI"],
    satir: ["ATA", "ATA5", "ATA5_ESKI", "ATA_ESKI", "AUDTRY", "AYAR14", "AYAR22", "CADTRY", "CEYREK", "CEYREK_ESKI", "CHFTRY", "EURKG", "EURTRY", "GBPTRY", "GRAM", "GREMSE", "GREMSE_ESKI", "GUMUSTRY", "GUMUSUSD", "HAS", "JODTRY", "JPYTRY", "KWDTRY", "NOKTRY", "ONS", "P_DXYUSD", "P_EURUSD", "P_GBPUSD", "P_USDCHF", "P_USDJPY", "P_USDRUB", "P_USDSEK", "P_USDSGD", "SARTRY", "SEKTRY", "TEK", "TEK_ESKI", "USDKG", "USDTRY", "XAGUSD", "XAUXAG", "YARIM", "YARIM_ESKI"],
  },
  zile: {
    ortak: ["ATA_ESKI", "ATA_YENI", "AUDTRY", "AYAR14", "AYAR18", "AYAR22", "AYAR8", "CADTRY", "CEYREK_ESKI", "CEYREK_YENI", "CHFTRY", "EURTRY", "EURUSD", "GBPTRY", "GRAM", "GREMSE_ESKI", "GREMSE_YENI", "GUMUS_TL", "HAS", "JPYTRY", "ONS", "SARTRY", "TAM_ESKI", "TAM_YENI", "USDTRY", "YARIM_ESKI", "YARIM_YENI"],
    satir: ["14_AYAR", "18_AYAR", "22_AYAR", "8_AYAR", "ATA_ESKI", "ATA_YENI", "AUD_TRY", "CAD_TRY", "CEYREK_ESKI", "CEYREK_YENI", "CHF_TRY", "EUR_TRY", "EUR_USD", "GBP_TRY", "GRAM_1", "GRAM_ALTIN", "GREMSE_ESKI", "GREMSE_YENI", "GUMUS_TL", "HAS_ALTIN", "JPY_TRY", "ONS_USD", "SAR_TRY", "TAM_ESKI", "TAM_YENI", "USD_TRY", "YARIM_ESKI", "YARIM_YENI"],
  },
  ahlatci: {
    ortak: ["AEDTRY", "AUDTRY", "CADTRY", "CHFTRY", "DKKTRY", "EURTRY", "EURUSD", "GBPTRY", "GUMUS_TL", "HAS", "JPYTRY", "NOKTRY", "ONS", "RUBTRY", "SARTRY", "SEKTRY", "USDTRY"],
    satir: ["AED", "AUD", "CAD", "CHF", "DKK", "EUR", "EURUSD", "GBP", "JPY", "NOK", "RUB", "SAR", "SEK", "SEPET", "USD", "XAG", "XAU", "XAUUSD"],
  },
  altinkaynak: {
    ortak: ["AEDTRY", "ATA5_ESKI", "ATA5_YENI", "ATA_ESKI", "ATA_YENI", "AUDTRY", "AUDUSD", "AYAR14", "AYAR18", "AYAR22", "AYAR8", "AZNTRY", "CADTRY", "CEYREK_ESKI", "CEYREK_YENI", "CHFTRY", "CNYTRY", "EURKG", "EURTRY", "EURUSD", "GBPTRY", "GBPUSD", "GRAM", "GREMSE_ESKI", "GREMSE_YENI", "GUMUS_ONS", "GUMUS_TL", "HAS", "JPYTRY", "KWDTRY", "KWDUSD", "ONS", "RONTRY", "RUBTRY", "SARTRY", "TAM_ESKI", "TAM_YENI", "USDAED", "USDAZN", "USDBGN", "USDCAD", "USDCHF", "USDCNY", "USDJPY", "USDKG", "USDRON", "USDRUB", "USDSAR", "USDTRY", "YARIM_ESKI", "YARIM_YENI"],
    satir: ["1000GR", "100GR", "10GR", "14", "18", "20GR", "250GR", "2_5GR", "500GR", "50GR", "5GR", "8", "A5", "AED", "AG", "AG10", "AG100", "AG1KG", "AG20", "AG250", "AG5", "AG50", "AG500", "AUD", "AUDUSD", "AZN", "A_T", "B", "C", "CAD", "CH", "CH1KG", "CHF", "CNY", "EA", "EA5", "EC", "EG", "EG5", "ET", "EUR", "EURKG", "EURUSD", "EY", "G", "G5", "GA", "GA10", "GA100", "GA2", "GA20", "GA250", "GA5", "GA50", "GA500", "GBP", "GBPUSD", "H", "HH", "JPY", "KWD", "KWDUSD", "R", "RON", "RUB", "SAR", "T", "TRYKG", "USD", "USDAED", "USDAZN", "USDBGN", "USDCAD", "USDCHF", "USDCNY", "USDJPY", "USDKG", "USDRON", "USDRUB", "USDSAR", "XAGUSD", "XAUUSD", "Y"],
  },
  dovizcom: {
    ortak: ["ATA_YENI", "AYAR14", "AYAR18", "AYAR22", "CEYREK_YENI", "EURTRY", "GBPTRY", "GRAM", "GREMSE_YENI", "GUMUS_TL", "HAS", "ONS", "TAM_YENI", "USDTRY", "YARIM_YENI"],
    satir: ["14-ayar-altin", "18-ayar-altin", "22-ayar-bilezik", "EUR", "GBP", "USD", "ata-altin", "besli-altin", "ceyrek-altin", "cumhuriyet-altini", "gram-altin", "gram-has-altin", "gremse-altin", "gumus", "hamit-altin", "ikibucuk-altin", "ons", "resat-altin", "tam-altin", "yarim-altin"],
  },
  hakan: {
    ortak: ["AEDTRY", "ATA5_ESKI", "ATA5_YENI", "ATA_ESKI", "ATA_YENI", "AUDTRY", "AUDUSD", "CADTRY", "CEYREK_ESKI", "CEYREK_YENI", "CHFTRY", "EURAED", "EURAUD", "EURCAD", "EURCHF", "EURGBP", "EURJPY", "EURQAR", "EURRUB", "EURSAR", "EURTRY", "EURUSD", "GBPTRY", "GBPUSD", "GREMSE_ESKI", "GREMSE_YENI", "HAS", "JPYTRY", "ONS", "QARTRY", "SARTRY", "TAM_ESKI", "TAM_YENI", "USDAED", "USDCAD", "USDCHF", "USDJPY", "USDQAR", "USDRUB", "USDSAR", "USDSGD", "USDTRY", "XAUEUR", "YARIM_ESKI", "YARIM_YENI"],
    satir: ["454", "455", "456", "457", "458", "459", "460", "461", "462", "463", "464", "465", "466", "467", "468", "469", "470", "471", "472", "477", "478", "479", "480", "481", "482", "483", "484", "485", "486", "487", "488", "489", "490", "491", "492", "493", "494", "495", "496", "497", "498", "499", "500", "501", "502", "503", "504", "505", "506", "507", "508", "509", "512", "570", "692"],
  },
  ozbag: {
    ortak: ["ATA5_ESKI", "ATA5_YENI", "ATA_ESKI", "ATA_YENI", "AUDTRY", "CADTRY", "CEYREK_ESKI", "CEYREK_YENI", "CHFTRY", "EURKG", "EURTRY", "EURUSD", "GBPTRY", "GRAM", "GREMSE_ESKI", "GREMSE_YENI", "GUMUS_TL", "HAS", "ONS", "SARTRY", "TAM_ESKI", "TAM_YENI", "USDKG", "USDTRY", "YARIM_ESKI", "YARIM_YENI"],
    satir: ["100GR.995", "10GR.995", "1GR.995", "20GR.995", "50GR.995", "5GR.995", "AUD", "CAD", "CHF", "ESKİ ATA", "ESKİ ATA 5Lİ", "ESKİ GRAMSE", "ESKİ TAM", "ESKİ YARIM", "ESKİ ÇEYREK", "EURKG", "EURTRY", "EURUSD", "GBPTRY", "HAS", "SAR", "USDKG", "USDTRY", "XAGUSD", "XAUUSD", "YENİ ATA", "YENİ ATA 5Lİ", "YENİ GRAMSE", "YENİ TAM", "YENİ YARIM", "YENİ ÇEYR"],
  },
  didim: {
    ortak: ["ATA5_YENI", "ATA_YENI", "AUDTRY", "CADTRY", "CEYREK_YENI", "CHFTRY", "EURTRY", "GBPTRY", "GRAM", "GREMSE_YENI", "SARTRY", "TAM_YENI", "USDTRY", "YARIM_YENI"],
    satir: ["ATA5", "AUD", "CAD", "CEY", "CHF", "CUM", "EUR", "GA", "GBP", "GRS", "SAR", "TAM", "USD", "YAR"],
    aralikSn: 15,
  },
};
