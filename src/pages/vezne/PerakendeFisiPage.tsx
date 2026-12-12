import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { AuthService } from "../../services/authService";
import { useKullaniciYetkisi } from "../../hooks/useKullaniciYetkisi";
import { GiseKuru, kurDegistirilebilir, kurDenetle, kurDegeriniSinirla } from "../../../Backend/src/services/yetki/kullaniciYetkiKural";
import { kurOnayi } from "../../utils/kurYetkiDenetimi";
import { useLocation, useNavigate } from "react-router-dom";
import { yerelGun } from "../../utils/fisTarihi";
import FisDurbunFiltre from "../../components/common/FisDurbunFiltre";
import { DURBUN_SINIRI, FisDurbunFiltreDegeri, durbunSorguParametreleri, sinirUygula, varsayilanDurbunFiltresi } from "../../utils/fisDurbunFiltre";
import {
  Table,
  Button,
  Badge,
  Modal,
  Form,
  InputGroup,
  Card,
  Row,
  Col,
  Spinner,
  Alert,
} from "react-bootstrap";
import {
  IconBarcode,
  IconSearch,
  IconPrinter,
  IconPlus,
  IconTrash,
  IconRefresh,
  IconBinoculars,
  IconEdit,
  IconX,
  IconHistory,
  IconCheck,
  IconShieldCheck,
  IconAlertTriangle,
  IconReportMoney,
  IconClock,
  IconDiscount,
  IconCoins,
  IconBuildingBank,
  IconBuildingStore,
  IconPercentage,
  IconBan,
} from "@tabler/icons-react";
import { BankaTlHesabiModal, BankaTlHesabiApplyPayload } from "./BankaTlHesabiModal";
import { useFisKolonAyarlari, FisKolonDropdown } from "../../components/vezne/FisKolonSecici";
import { ERPToolbar } from "../../components/common/ERPToolbar";
import { SayfaCikisUyarisiModal, useSayfaCikisUyarisi } from "../../components/common/SayfaCikisUyarisiModal";
import { isCtrlNEvent, isCtrlKEvent } from "../../utils/keyboardShortcuts";
import { useEBankaFisKesimi } from "../ebanka/useEBankaFisKesimi";
import { PosKarti, usePosTahsilat } from "../../components/pos/PosTahsilat";
import { LookupModal, LookupColumn } from "../../components/common/LookupModal";
import { ProductDefinitionsPage } from "../settings/ProductDefinitionsPage";
import { onProductChanged } from "../../services/productSyncService";
import { CashDeskDefinitionsPage } from "../settings/CashDeskDefinitionsPage";
import { IskontoDefinitionsPage } from "../settings/IskontoDefinitionsPage";
import {
  CariKartItem,
  CariLookups,
  CariService,
} from "../../services/cariService";
import { KimlikDegistirmeNedeniBelgeSection } from "../../components/cari/KimlikDegistirmeNedeniBelgeSection";
import { ebelgeService } from "../../services/ebelgeService";
import { gibService } from "../../services/gibService";
import { adYazilabilir, gibAdi, uzakSorguYapilir } from "./musteriGibAd";
import { GibFisDugmesi } from "../../components/common/GibSorguButonu";
import {
  DovizFisService,
  KayitsizMusteriItem,
} from "../../services/dovizFisService";
import {
  EtiketService,
  AltinUrunItem,
  OzelUrunItem,
} from "../../services/etiketService";
import { CashDeskService, VezneItem } from "../../services/cashDeskService";
import { PosCihaziService, PosCihaziItem } from "../../services/posCihaziService";
import { BankaService, BankaHesapItem } from "../../services/bankaService";
import {
  PerakendeService,
  PerakendeFaturaModel,
  PerakendeFaturaListItem,
  PerakendeFaturaSatiriItem,
  SavePerakendeFaturaPayload,
  SavePerakendeFaturaSatiriPayload,
  SavePerakendeFaturaOdemePayload,
  PerakendeFaturaOdemeItem,
} from "../../services/perakendeService";
import {
  IskontoService,
  IskontoItem,
} from "../../services/iskontoService";
import { AyarSecimModal } from "../../components/common/AyarSecimModal";
import { AyarItem, AyarService } from "../../services/ayarService";
import {
  MusteriSecimModal,
  SelectedCustomerResult,
  CustomerSearchField,
} from "./MusteriSecimModal";
import { PerakendeFisiPrintModal } from "./PerakendeFisiPrintModal";
import { DovizTeklifTaniModal } from "./DovizTeklifTaniModal";
import { MusteriTaniYaziciModal, MusteriTaniYaziciSecimSonucu } from "../../components/vezne/MusteriTaniYaziciModal";
import { CerceveSozlesmeModal } from "../../components/vezne/CerceveSozlesmeModal";
import { printMusteriTaniFormu } from "../../utils/musteriTaniFormu";
import { PrinterService, YaziciItem } from "../../services/printerService";
import { CompanyService } from "../../services/companyService";
import { resolveEffectivePrinter } from "../../utils/printerResolver";
import { perakendeFisHtml } from "../../utils/belgeSablon/fisCikti";
import { extractPlainTextFromFis, fisiYazdir } from "../../utils/belgeSablon/yazdir";
import { checkAndAutoUpdatePrinterAgent } from "../../services/silentPrintService";
import { SarrafFisService, UrunItem } from "../../services/sarrafFisService";
import { KurService } from "../../services/kurService";
import { triggerAdjacentBinoculars } from "../../utils/shortcutUtils";
import { MasakService, MasakEslesme, masakYineDeDevamEdilebilirMi } from "../../services/masakService";
import { MasakSonucModal } from "../../components/masak/MasakSonucModal";
import { StatisticService, StatisticItem } from "../../services/statisticService";
import { IstatistikSecimModal } from "./IstatistikSecimModal";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { formatMiktar, parseDecimal, onlyDecimal, onlyDigits, blockNonNumericKeys, formatTutar, formatTutarInput } from "../../utils/numericInput";
import { apiClient } from "../../services/apiClient";
import { FastLookupCache } from "../../services/fastLookupCache";
import { ParaItem } from "./DovizFisiPage";

interface CartLineItem {
  id: string;
  altinUrunId?: number | null;
  barkod: string;
  urunAdi: string;
  ayar: string;
  adet?: number | string;
  miktar: number | string;
  birim: string;
  gram: number | string;
  hasGram: number | string;
  birimFiyat: number | string;
  paraKodu?: string;
  kur?: number | string;
  tutar: number | string;
  kdvOrani: number | string;
  kdvTutari: number | string;
  toplamTutar: number | string;
  urunTipi?: number;
  isBarkodlu?: boolean;
}

export interface OdemeRow {
  id: string;
  odemeAraciTuru?: number; // 0: Vezne, 1: Cari, 2: POS, 3: Hesap
  paraId?: number | null;
  paraKodu: string;
  paraAdi: string;
  adet: number | string;
  miktar: number | string;
  milyem: number | string;
  hasGram: number | string;
  kur: number | string;
  tutar: number | string;
  cariKartId?: number | null;
  cariUnvan?: string | null;
  cariKod?: string | null;
  bankaId?: number | null;
  posCihaziId?: number | null;
  iskontoId?: number | null;
  urunTipi?: number;
  birimFiyat?: number | string;
  aciklama?: string | null;
}

/** Önizleme fişinin ödeme satırları (kayıtlı fişte sunucudan gelir); POS satırı fişte "POS TL" yazar. */
const fisOdemeSatirlari = (rows: OdemeRow[]): PerakendeFaturaOdemeItem[] =>
  rows.filter((r) => parseDecimal(r.tutar) > 0).map((r, i) => ({
    satirNo: i + 1, odemeAraciTuru: r.odemeAraciTuru || 0, paraId: r.paraId ?? null, paraKodu: r.paraKodu || "TL", paraAdi: r.paraAdi || null,
    cariUnvan: r.cariUnvan || null, adet: parseDecimal(r.adet) || null, miktar: parseDecimal(r.miktar) || null, kur: parseDecimal(r.kur) || 1, tutar: parseDecimal(r.tutar),
  }));

const DEFAULT_ODEME_URUNLER: UrunItem[] = [
  { id: 1, paraId: 1, kod: "TL", ad: "TÜRK LİRASI", urunTipi: 0, gramaj: 0, hasOrani: 0, alisMilyem: 0, satisMilyem: 0 },
  { id: 2, paraId: 2, kod: "USD", ad: "AMERİKAN DOLARI", urunTipi: 0, gramaj: 0, hasOrani: 0, alisMilyem: 0, satisMilyem: 0 },
  { id: 3, paraId: 3, kod: "EUR", ad: "EURO", urunTipi: 0, gramaj: 0, hasOrani: 0, alisMilyem: 0, satisMilyem: 0 },
  { id: 4, paraId: 4, kod: "HAS", ad: "HAS ALTIN (24 AYAR)", urunTipi: 1, gramaj: 1, hasOrani: 1000, alisMilyem: 1000, satisMilyem: 1000 },
  { id: 5, paraId: 5, kod: "CEYREK", ad: "ÇEYREK ALTIN", urunTipi: 3, gramaj: 1.75, hasOrani: 916, alisMilyem: 916, satisMilyem: 916 },
  { id: 6, paraId: 6, kod: "YARIM", ad: "YARIM ALTIN", urunTipi: 3, gramaj: 3.5, hasOrani: 916, alisMilyem: 916, satisMilyem: 916 },
  { id: 7, paraId: 7, kod: "TAM", ad: "TAM ALTIN", urunTipi: 3, gramaj: 7.0, hasOrani: 916, alisMilyem: 916, satisMilyem: 916 },
  { id: 8, paraId: 8, kod: "ATA", ad: "ATA LİRA", urunTipi: 3, gramaj: 7.216, hasOrani: 916, alisMilyem: 916, satisMilyem: 916 },
  { id: 9, paraId: 9, kod: "22AYAR", ad: "22 AYAR HURDA / BİLEZİK", urunTipi: 1, gramaj: 1, hasOrani: 916, alisMilyem: 916, satisMilyem: 916 },
  { id: 10, paraId: 10, kod: "18AYAR", ad: "18 AYAR HURDA / ZİYNET", urunTipi: 1, gramaj: 1, hasOrani: 750, alisMilyem: 750, satisMilyem: 750 },
  { id: 11, paraId: 11, kod: "14AYAR", ad: "14 AYAR HURDA / ZİYNET", urunTipi: 1, gramaj: 1, hasOrani: 585, alisMilyem: 585, satisMilyem: 585 },
  { id: 12, paraId: 12, kod: "8AYAR", ad: "8 AYAR HURDA", urunTipi: 1, gramaj: 1, hasOrani: 333, alisMilyem: 333, satisMilyem: 333 },
  { id: 13, paraId: 13, kod: "POS", ad: "KREDİ KARTI / POS", urunTipi: 0, gramaj: 0, hasOrani: 0, alisMilyem: 0, satisMilyem: 0 },
  { id: 14, paraId: 14, kod: "HAVALE", ad: "HAVALE / EFT", urunTipi: 0, gramaj: 0, hasOrani: 0, alisMilyem: 0, satisMilyem: 0 },
  { id: 15, paraId: 15, kod: "GUMUS", ad: "GÜMÜŞ (999/925)", urunTipi: 2, gramaj: 1, hasOrani: 1000, alisMilyem: 1000, satisMilyem: 1000 },
];

const GRID_COLS = [
  "barkod",
  "urunAdi",
  "ayar",
  "adet",
  "miktar",
  "gram",
  "hasGram",
  "birimFiyat",
  "paraKodu",
  "kur",
] as const;
type GridColKey = typeof GRID_COLS[number];

const ODEME_GRID_COLS = [
  "odemeAraciTuru",
  "cariKod",
  "paraAdi",
  "paraKodu",
  "adet",
  "miktar",
  "milyem",
  "hasGram",
  "kur",
  "tutar",
] as const;
type OdemeGridColKey = typeof ODEME_GRID_COLS[number];

const makeId = () => `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const createEmptyRow = (): CartLineItem => ({
  id: makeId(),
  altinUrunId: null,
  barkod: "",
  urunAdi: "",
  ayar: "14K",
  adet: 1,
  miktar: 1,
  birim: "Adet",
  gram: "",
  hasGram: "",
  birimFiyat: "",
  paraKodu: "",
  kur: "",
  tutar: "",
  kdvOrani: 0,
  kdvTutari: "",
  toplamTutar: "",
  isBarkodlu: false,
});

const createEmptyOdemeRow = (index: number = 1): OdemeRow => ({
  id: `odeme-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
  odemeAraciTuru: 0,
  paraKodu: "",
  paraAdi: "",
  adet: "",
  miktar: "",
  milyem: "",
  hasGram: "",
  kur: "",
  tutar: "",
  cariKartId: null,
  bankaId: null,
});

export const isZiynetRowOrProduct = (
  p?: { urunTipi?: number | string | null; kod?: string; ad?: string; paraKodu?: string; paraAdi?: string; id?: any; paraId?: any } | null,
  customList?: UrunItem[]
): boolean => {
  if (!p) return false;
  const code = (p.paraKodu || p.kod || "").toUpperCase().trim();
  const exactZiynetCodes = [
    "CEYREK", "ÇEYREK", "YARIM", "TAM", "ATA", "GREMSE", "BESLI", "BEŞLİ", "RESAT", "REŞAT", "HAMIT", "HAMİT", "CUMHURIYET", "CUMHURİYET"
  ];
  if (code && exactZiynetCodes.includes(code)) return true;

  // 1. [A- Ürün Tanımları] önceliği: urunTipi 3 ise Ziynet'tir, 0, 1, 2 veya 99 ise KESİNLİKLE Ziynet DEĞİLDİR
  if (p.urunTipi !== undefined && p.urunTipi !== null && String(p.urunTipi).trim() !== "") {
    return Number(p.urunTipi) === 3;
  }

  // 2. Satır nesnesinde urunTipi yoksa, Ürün Tanımlarından (odemeUrunList) koda / id'ye göre eşleştir
  const idVal = p.paraId ?? p.id;
  const list = customList && customList.length > 0 ? customList : DEFAULT_ODEME_URUNLER;
  const found = list.find((u) => (idVal && (u.paraId === idVal || u.id === idVal)) || (code && u.kod?.toUpperCase().trim() === code));
  if (found && found.urunTipi !== undefined && found.urunTipi !== null && String(found.urunTipi).trim() !== "") {
    return Number(found.urunTipi) === 3;
  }

  return false;
};

export const isDovizRowOrProduct = (
  p?: { urunTipi?: number | string | null; kod?: string; ad?: string; paraKodu?: string; paraAdi?: string; id?: any; paraId?: any } | null,
  customList?: UrunItem[]
): boolean => {
  if (!p) return false;
  const code = (p.paraKodu || p.kod || "").toUpperCase().trim();
  const dovizCodes = ["TL", "TRY", "USD", "EUR", "GBP", "CHF", "CAD", "AUD", "SAR", "AED", "RUB", "JPY"];
  if (code && dovizCodes.includes(code)) return true;
  if (p.urunTipi !== undefined && p.urunTipi !== null && String(p.urunTipi).trim() !== "") {
    return Number(p.urunTipi) === 0;
  }
  const idVal = p.paraId ?? p.id;
  const list = customList && customList.length > 0 ? customList : DEFAULT_ODEME_URUNLER;
  const found = list.find((u) => (idVal && (u.paraId === idVal || u.id === idVal)) || (code && u.kod?.toUpperCase().trim() === code));
  if (found && found.urunTipi !== undefined && found.urunTipi !== null && String(found.urunTipi).trim() !== "") {
    return Number(found.urunTipi) === 0;
  }
  const name = (p.paraAdi || p.ad || "").toUpperCase().trim();
  const dovizWords = ["DOLAR", "EURO", "POUND", "STERLİN", "STERLIN", "FRANG", "LİRA", "LIRA", "DÖVİZ", "DOVIZ"];
  return dovizWords.some((w) => name.includes(w));
};

export const isKalemZiynetOrDoviz = (item?: Partial<CartLineItem> | null): boolean => {
  if (!item) return false;
  if (item.isBarkodlu || item.altinUrunId) return false;
  if (item.urunTipi !== undefined && item.urunTipi !== null && String(item.urunTipi).trim() !== "") {
    return Number(item.urunTipi) === 0 || Number(item.urunTipi) === 3;
  }
  const name = (item.urunAdi || "").toUpperCase();
  const barkod = (item.barkod || "").toUpperCase();
  const ayar = (item.ayar || "").toUpperCase();
  const ziynetKeywords = [
    "CEYREK", "ÇEYREK", "YARIM", "TAM", "ATA", "GREMSE", "RESAT", "REŞAT", "HAMIT", "HAMİT", "CUMHURIYET", "CUMHURİYET"
  ];
  if (ziynetKeywords.some((w) => name.includes(w) || barkod.includes(w) || ayar.includes(w))) return true;
  const dovizKeywords = ["USD", "EUR", "DOLAR", "EURO", "POUND", "STERLIN", "STERLİN", "TL", "TRY", "DÖVİZ", "DOVIZ"];
  if (dovizKeywords.some((w) => name.includes(w) || barkod.includes(w) || ayar.includes(w))) return true;
  return false;
};

const isRowEmpty = (row?: CartLineItem): boolean => {
  if (!row) return true;
  const hasBarkod = Boolean(row.barkod && String(row.barkod).trim());
  const hasUrunAdi = Boolean(row.urunAdi && String(row.urunAdi).trim());
  const hasAdet = Boolean(row.adet !== "" && row.adet !== null && Number(row.adet) > 0);
  const hasMiktar = Boolean(row.miktar !== "" && row.miktar !== null && Number(row.miktar) > 0);
  const hasGram = Boolean(row.gram !== "" && row.gram !== null && Number(row.gram) > 0);
  const hasHasGram = Boolean(row.hasGram !== "" && row.hasGram !== null && Number(row.hasGram) > 0);
  const hasBirimFiyat = Boolean(row.birimFiyat !== "" && row.birimFiyat !== null && Number(row.birimFiyat) > 0);
  const hasTutar = Boolean(row.tutar !== "" && row.tutar !== null && Number(row.tutar) > 0);

  return !hasBarkod && !hasUrunAdi && !hasBirimFiyat && !hasTutar;
};

const isItemFilled = (row?: CartLineItem): boolean => {
  if (!row) return false;
  const hasCodeOrName = Boolean((row.barkod && String(row.barkod).trim()) || (row.urunAdi && String(row.urunAdi).trim()));
  const hasCount = Boolean((row.adet !== "" && Number(row.adet) > 0) || (row.miktar !== "" && Number(row.miktar) > 0));
  const hasPriceOrTotal = Boolean((row.birimFiyat !== "" && Number(row.birimFiyat) > 0) || (row.tutar !== "" && Number(row.tutar) > 0));
  return hasCodeOrName && hasCount && hasPriceOrTotal;
};

export const isAltinOrGumusRow = (row?: Partial<OdemeRow> | null, customList?: UrunItem[]): boolean => {
  if (!row) return false;
  if (isZiynetRowOrProduct(row) || isDovizRowOrProduct(row)) return false;
  const code = (row.paraKodu || "").toUpperCase().trim();
  const name = (row.paraAdi || "").toUpperCase().trim();
  if (!code && !name) return false;

  const nonMetalCodes = [
    "TL", "TRY", "USD", "EUR", "GBP", "CHF", "CAD", "AUD", "SAR", "AED", "RUB", "JPY",
    "POS", "HAVALE", "EFT", "VERESIYE", "ACIKHESAP", "AÇIK HESAP"
  ];
  if (nonMetalCodes.includes(code)) {
    return false;
  }
  if (
    code.startsWith("ISK") ||
    name.includes("İSKONTO") ||
    name.includes("ISKONTO") ||
    name.includes("AÇIK HESAP") ||
    name.includes("VERESİYE") ||
    name.includes("KREDİ KARTI") ||
    name.includes("HAVALE") ||
    name.includes("EFT") ||
    name.includes("DOLAR") ||
    name.includes("EURO") ||
    name.includes("POUND") ||
    name.includes("STERLİN") ||
    name.includes("FRANG")
  ) {
    return false;
  }

  const listToCheck = customList && customList.length > 0 ? customList : DEFAULT_ODEME_URUNLER;
  const found = listToCheck.find((u) => u.kod.toUpperCase().trim() === code);
  if (found) {
    if (found.urunTipi === 1 || found.urunTipi === 2 || (found.hasOrani && Number(found.hasOrani) > 0) || (found.alisMilyem && Number(found.alisMilyem) > 0)) {
      return true;
    }
    if (found.urunTipi === 0 || found.urunTipi === 3 || found.urunTipi === 99) {
      return false;
    }
  }

  const metalKeywords = [
    "HAS", "ALTIN", "22AYAR", "18AYAR", "14AYAR", "8AYAR", "24AYAR", "22 AYAR", "18 AYAR", "14 AYAR", "8 AYAR", "24 AYAR",
    "GUMUS", "GÜMÜŞ", "BILEZIK", "BİLEZİK", "HURDA", "KULCE", "KÜLÇE"
  ];
  return metalKeywords.some((k) => code.includes(k) || name.includes(k));
};

const isOdemeRowEmpty = (row?: OdemeRow): boolean => {
  if (!row) return true;
  const hasParaKodu = Boolean(row.paraKodu && String(row.paraKodu).trim());
  const hasParaAdi = Boolean(row.paraAdi && String(row.paraAdi).trim());
  const hasCariKod = Boolean(row.cariKod && String(row.cariKod).trim());
  const hasAdet = Boolean(row.adet !== "" && row.adet !== null && Number(row.adet) > 0);
  const hasMiktar = Boolean(row.miktar !== "" && row.miktar !== null && Number(row.miktar) > 0);
  const hasMilyem = Boolean(row.milyem !== "" && row.milyem !== null && Number(row.milyem) > 0);
  const hasHasGram = Boolean(row.hasGram !== "" && row.hasGram !== null && Number(row.hasGram) > 0);
  const hasKur = Boolean(row.kur !== "" && row.kur !== null && Number(row.kur) > 0);
  const hasTutar = Boolean(row.tutar !== "" && row.tutar !== null && Number(row.tutar) > 0);
  const hasCari = Boolean(row.cariKartId);
  const hasBanka = Boolean(row.bankaId);
  const hasParaId = Boolean(row.paraId);
  const hasModifiedTur = row.odemeAraciTuru !== 0 && row.odemeAraciTuru !== undefined;

  return !hasParaKodu && !hasParaAdi && !hasCariKod && !hasAdet && !hasMiktar && !hasMilyem && !hasHasGram && !hasKur && !hasTutar && !hasCari && !hasBanka && !hasParaId && !hasModifiedTur;
};

const isPerakendeRowFilled = (row?: CartLineItem): boolean => {
  if (!row) return false;
  const hasCodeOrName = Boolean((row.barkod && String(row.barkod).trim()) || (row.urunAdi && String(row.urunAdi).trim()));
  const hasMiktarOrGram = Boolean((row.miktar !== "" && Number(row.miktar) > 0) || (row.adet !== "" && Number(row.adet) > 0) || (row.gram !== "" && Number(row.gram) > 0));
  const hasFiyatOrTutar = Boolean((row.birimFiyat !== "" && Number(row.birimFiyat) > 0) || (row.tutar !== "" && Number(row.tutar) > 0));
  return hasCodeOrName && hasMiktarOrGram && hasFiyatOrTutar;
};

export const isAnonymousCustomerName = (val?: string | null): boolean => {
  if (!val) return true;
  const s = val.trim().toLocaleUpperCase("tr-TR")
    .replace(/İ/g, "I")
    .replace(/Ğ/g, "G")
    .replace(/Ü/g, "U")
    .replace(/Ş/g, "S")
    .replace(/Ö/g, "O")
    .replace(/Ç/g, "C");
  return (
    s === "" ||
    s === "ISIM BEYAN EDILMEMISTIR" ||
    s === "ISIM BEYAN EDILMEDI" ||
    s === "NIHAI TUKETICI" ||
    s.includes("BEYAN EDILME")
  );
};

export const DEFAULT_CUSTOMER_NAME = "İsim beyan edilmemiştir";

export function detectScenario(
  identValue: string,
  rawCustomer?: any,
  unvan?: string
): string {
  const clean = (identValue || "").trim();
  const raw = rawCustomer || {};
  const passport = (raw.pasaportNo || "").trim();
  const unvanUpper = (unvan || raw.unvan || raw.aliciUnvan || "").toUpperCase();

  // Müşteride kayıtlı senaryo varsa önceliklidir
  if (raw.senaryo) return raw.senaryo;

  // 1. Kamu Kurumu Kontrolü (Kamu Faturası)
  const isKamu =
    raw.isKamu ||
    raw.kamuKurumu ||
    raw.kamu ||
    unvanUpper.includes("BELEDİYE") ||
    unvanUpper.includes("BELEDIYE") ||
    unvanUpper.includes("BAKANLIĞI") ||
    unvanUpper.includes("BAKANLIGI") ||
    unvanUpper.includes("MÜDÜRLÜĞÜ") ||
    unvanUpper.includes("MUDURLUGU") ||
    unvanUpper.includes("KAYMAKAMLIĞI") ||
    unvanUpper.includes("VALİLİĞİ") ||
    unvanUpper.includes("VALILIGI") ||
    unvanUpper.includes("DEVLET HASTANESİ") ||
    unvanUpper.includes("ÜNİVERSİTESİ") ||
    unvanUpper.includes("UNIVERSITESI") ||
    unvanUpper.includes("İL ÖZEL İDARESİ") ||
    unvanUpper.includes("GENEL MÜDÜRLÜK") ||
    unvanUpper.includes("REKTÖRLÜĞÜ") ||
    unvanUpper.includes("EMNİYET") ||
    unvanUpper.includes("DEFTERDARLIĞI") ||
    unvanUpper.includes("MALMÜDÜRLÜĞÜ") ||
    unvanUpper.includes("KAMU");

  if (isKamu) {
    return "KAMU";
  }

  // 2. Yabancı / Pasaport Kontrolü (Yolcu Beraberi Fatura)
  const isPassportOrForeigner =
    Boolean(passport) ||
    raw.kisilikTipi === 2 ||
    raw.uyruk === "YABANCI" ||
    clean.toUpperCase().startsWith("P:") ||
    clean.toUpperCase().startsWith("PAS:") ||
    clean.replace(/\D/g, "") === "2222222222" ||
    (clean.length >= 6 && clean.length <= 9 && /[A-Za-z]/.test(clean));

  if (isPassportOrForeigner) {
    return "YOLCUBERABERFATURA";
  }

  // 3. İhracat Kontrolü
  if (
    raw.isIhracat ||
    unvanUpper.includes("EXPORT") ||
    unvanUpper.includes("İHRACAT") ||
    unvanUpper.includes("IHRACAT")
  ) {
    return "IHRACAT";
  }

  const digits = clean.replace(/\D/g, "");

  // 4. 10 Haneli VKN -> Kurumsal / Tüzel Kişi
  if (digits.length === 10) {
    if (raw.eFaturaKullanicisi || raw.ticariFatura || raw.eFaturaSenaryosu === "TICARIFATURA") {
      return "TICARIFATURA";
    }
    return "EARSIVFATURA";
  }

  // 5. 11 Haneli TCKN -> Şahıs / Gerçek Kişi
  if (digits.length === 11) {
    if (digits === "11111111111") {
      return "EARSIVFATURA";
    }
    if (raw.eFaturaKullanicisi || raw.eFaturaPostaKutusu || raw.ticariFatura || raw.eFaturaSenaryosu === "TICARIFATURA") {
      return "TICARIFATURA";
    }
    return "EARSIVFATURA";
  }

  return "EARSIVFATURA";
}

/**
 * Bu terminalde seçilmiş yerel yazıcı (localStorage; Döviz F10 ile aynı anahtar sırası, 7b568d1ad). Tanımlarda aynı adlı yazıcı
 * varsa modu (80 / A4) için o da döner (ortak alan denetimi 19.11.2026, #54).
 */
const terminalYazicisiCoz = (printers: YaziciItem[]): { ad: string | null; tanim: YaziciItem | null } => {
  let ad: string | null = null;
  try {
    const termUUID = PrinterService.getTerminalUUID();
    ad =
      localStorage.getItem(`likya_terminal_printer_${termUUID}`) ||
      localStorage.getItem("likya_last_selected_printer") ||
      localStorage.getItem("likya_terminal_last_printer");
  } catch {
    ad = null;
  }
  const temiz = (ad || "").trim();
  if (!temiz) return { ad: null, tanim: null };
  const tanim = printers.find((p) => (p.cihazAdi || "").trim() === temiz || (p.ad || "").trim() === temiz) || null;
  return { ad: temiz, tanim };
};

/** Dürbün listesi eskiden yeniye gösterilir; sınır aşılınca sunucunun sırasıyla (FATURA_ID yeni→eski) en yeniler kalsın (ortak alan denetimi 19.11.2026, #36) */
const perakendeDurbunYeniOnce = <T extends { faturaId: number }>(a: T, b: T): number => (Number(b.faturaId) || 0) - (Number(a.faturaId) || 0);

export interface PerakendeFisiPageProps {
  isDuzeltme?: boolean;
}

export const PerakendeFisiPage: React.FC<PerakendeFisiPageProps> = ({ isDuzeltme = false }) => {
  const { user } = useAuth();
  const userDovizZiynetGirisSekli = Number(user?.dovizZiynetGirisSekli ?? AuthService.getUser()?.dovizZiynetGirisSekli ?? 0);
  // Kullanıcı kartı yetkileri: tarih, fatura no, fiyat, has kuru, banka hesabı, MASAK uyarısı
  // (docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.2; sunucu da denetler). Geri çağrılarda güncel değer için ref.
  const kYetki = useKullaniciYetkisi();
  const kYetkiRef = useRef(kYetki);
  kYetkiRef.current = kYetki;
  const location = useLocation();
  const navigate = useNavigate();
  const { showSuccess, showError, showWarning, showInfo } = useToast();
  const isDuzeltmeMode = Boolean(isDuzeltme || location.pathname.includes("duzeltme"));

  // Sayfa açıldığında yerel PrinterAgent güncelleme kontrolünü arka plana ertele (açılış gecikmesi yaratmasın)
  useEffect(() => {
    const timer = setTimeout(() => {
      checkAndAutoUpdatePrinterAgent(false).catch(() => {});
    }, 2000);
    return () => clearTimeout(timer);
  }, []);

  // Active Loaded Invoice State
  const [currentFaturaId, setCurrentFaturaId] = useState<number | null>(null);
  const [, setCurrentIndex] = useState<number>(0);

  // Header State
  const [faturaNo, setFaturaNo] = useState<string>("");
  const [tarih, setTarih] = useState<string>(
    yerelGun()
  );
  const [saat, setSaat] = useState<string>(
    new Date().toTimeString().substring(0, 5)
  );

  // Kayıt modunda anlık saati canlı güncelle
  useEffect(() => {
    if (isDuzeltmeMode) return;
    const updateTime = () => {
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      setTarih((g) => (!g || g === yerelGun(new Date(now.getTime() - 15000)) ? yerelGun(now) : g)); // T1: elle seçilen gün korunur, bugünse gece yarısında ilerler
      setSaat(`${pad(now.getHours())}:${pad(now.getMinutes())}`);
    };
    updateTime();
    const timer = setInterval(updateTime, 10000);
    return () => clearInterval(timer);
  }, [isDuzeltmeMode]);

  const [vezneler, setVezneler] = useState<VezneItem[]>(() => FastLookupCache.getSync<VezneItem[]>("vezneler") || []);
  const [selectedVezne, setSelectedVezne] = useState<VezneItem | null>(null);
  const [posCihazlari, setPosCihazlari] = useState<PosCihaziItem[]>(() => FastLookupCache.getSync<PosCihaziItem[]>("poslar") || []);
  const [showPosModal, setShowPosModal] = useState<boolean>(false);
  const [pendingPosRowId, setPendingPosRowId] = useState<string | null>(null);
  const [posSearchTerm, setPosSearchTerm] = useState<string>("");

  const [bankaHesaplari, setBankaHesaplari] = useState<BankaHesapItem[]>(() => FastLookupCache.getSync<BankaHesapItem[]>("bankalar") || []);
  const [showBankaModal, setShowBankaModal] = useState<boolean>(false);
  const [pendingBankaRowId, setPendingBankaRowId] = useState<string | null>(null);
  const [bankaSearchTerm, setBankaSearchTerm] = useState<string>("");

  const [printers, setPrinters] = useState<YaziciItem[]>(() => FastLookupCache.getSync<YaziciItem[]>("yazicilar") || []);
  const [companyDefinitions, setCompanyDefinitions] = useState<any>(() => CompanyService.cachedDefinitions);
  const companyDefinitionsRef = useRef(companyDefinitions);
  companyDefinitionsRef.current = companyDefinitions;
  const [paraList, setParaList] = useState<ParaItem[]>(() => FastLookupCache.getSync<ParaItem[]>("paralar") || []);
  const [ayarList, setAyarList] = useState<AyarItem[]>(() => FastLookupCache.getSync<AyarItem[]>("ayarlar") || []);

  const isCokluSatirIzinli = useMemo(() => {
    return (
      companyDefinitions?.FISTE_COKLU_SATIR === true ||
      companyDefinitions?.FISTE_COKLU_SATIR === 1 ||
      (companyDefinitions?.FISTE_COKLU_SATIR as any) === "1" ||
      (companyDefinitions?.FISTE_COKLU_SATIR as any) === "true"
    );
  }, [companyDefinitions]);

  const isMasakKontroluVar = useMemo(() => {
    if (!companyDefinitions) return true;
    const val = companyDefinitions.FIS_MASAK_KONTROLU_VAR;
    if (val === false || (val as any) === 0 || (val as any) === "0" || (val as any) === "false") {
      return false;
    }
    return true;
  }, [companyDefinitions]);
  const [statisticList, setStatisticList] = useState<StatisticItem[]>([]);
  const [faturaTipi, setFaturaTipi] = useState<number>(1); // 0: Alış, 1: Satış
  const [isRecordLockedByUser, setIsRecordLockedByUser] = useState<boolean>(false);
  const [senaryo, setSenaryo] = useState<string>("EARSIVFATURA");

  // İstatistik Kodu State'leri (Kullanıcı Tanımları öncelikli, yoksa Firma Tanımları)
  const [istatistikId, setIstatistikId] = useState<number | null>(null);
  const [istatistikKodu, setIstatistikKodu] = useState<string>("");
  const [selectedStatistic, setSelectedStatistic] = useState<StatisticItem | null>(null);
  const [showIstatistikModal, setShowIstatistikModal] = useState<boolean>(false);
  const [istatistikSearchTerm, setIstatistikSearchTerm] = useState<string>("");
  const istatistikRef = useRef<HTMLInputElement | null>(null);
  const initialStatLoadedRef = useRef<boolean>(false);

  // Varsayılan İstatistik Belirleme Fonksiyonu (1. Kullanıcı Tanımları [Öncelikli], 2. Firma Tanımları, 3. İlk Kayıt)
  const getDefaultStatistic = useCallback(
    (tipValue: 0 | 1, customList?: StatisticItem[], customDefs?: any): StatisticItem | undefined => {
      const list = customList || statisticList;
      const defs = customDefs !== undefined ? customDefs : companyDefinitions;
      if (!list || list.length === 0) return undefined;

      // 1. Kullanıcı Tanımları Kontrolü (Öncelikli)
      const userStatCode = tipValue === 0 ? user?.buyStatCode : user?.sellStatCode;
      if (userStatCode && userStatCode.trim()) {
        const cleanUserCode = userStatCode.trim().toLowerCase();
        const foundUser = list.find(
          (s) =>
            (s.kod && s.kod.toLowerCase() === cleanUserCode) ||
            String(s.id) === cleanUserCode
        );
        if (foundUser) return foundUser;
        return {
          id: null as any,
          kod: userStatCode.trim(),
          aciklama: userStatCode.trim(),
          fisTipi: tipValue,
          fisDizaynTipi: 0,
        } as StatisticItem;
      }

      // 2. Firma Tanımları Kontrolü (Kullanıcıda yoksa)
      if (defs) {
        const companyStatId =
          tipValue === 0 ? defs.ALIS_ISTATISTIK_ID : defs.SATIS_ISTATISTIK_ID;
        if (companyStatId) {
          const cleanCompanyId = String(companyStatId).trim().toLowerCase();
          const foundCompany = list.find(
            (s) =>
              String(s.id).trim() === cleanCompanyId ||
              (s.kod && s.kod.trim().toLowerCase() === cleanCompanyId)
          );
          if (foundCompany) return foundCompany;
        }
      }

      // 3. Fiş tipine uygun ilk kayıt
      const foundFirst =
        list.find((s) => {
          const fType = Number(s.fisTipi);
          if (tipValue === 0) {
            return fType === 0 || fType === 2;
          } else {
            return fType === 1 || fType === 2;
          }
        }) || list[0];

      return foundFirst;
    },
    [statisticList, user?.buyStatCode, user?.sellStatCode, companyDefinitions]
  );

  // Alış / Satış başlığı renk teması
  const activeFisThemeBg = useMemo(() => {
    let buyBg = user?.appearance?.buyHeaderBgColor;
    let sellBg = user?.appearance?.sellHeaderBgColor;
    if (!buyBg || !sellBg) {
      try {
        const cached = localStorage.getItem("kuyumcu_active_appearance");
        if (cached) {
          const parsed = JSON.parse(cached);
          if (!buyBg && parsed.buyHeaderBgColor) buyBg = parsed.buyHeaderBgColor;
          if (!sellBg && parsed.sellHeaderBgColor) sellBg = parsed.sellHeaderBgColor;
        }
      } catch { }
    }
    if (faturaTipi === 0) {
      return buyBg || "var(--user-buy-header-bg, #e2e8f0)";
    } else {
      return sellBg || "var(--user-sell-header-bg, #e2e8f0)";
    }
  }, [faturaTipi, user?.appearance?.buyHeaderBgColor, user?.appearance?.sellHeaderBgColor]);

  const activeFisThemeText = useMemo(() => {
    let buyText = user?.appearance?.buyHeaderTextColor;
    let sellText = user?.appearance?.sellHeaderTextColor;
    if (!buyText || !sellText) {
      try {
        const cached = localStorage.getItem("kuyumcu_active_appearance");
        if (cached) {
          const parsed = JSON.parse(cached);
          if (!buyText && parsed.buyHeaderTextColor) buyText = parsed.buyHeaderTextColor;
          if (!sellText && parsed.sellHeaderTextColor) sellText = parsed.sellHeaderTextColor;
        }
      } catch { }
    }
    if (faturaTipi === 0) {
      return buyText || "var(--user-buy-header-text, #0f172a)";
    } else {
      return sellText || "var(--user-sell-header-text, #0f172a)";
    }
  }, [faturaTipi, user?.appearance?.buyHeaderTextColor, user?.appearance?.sellHeaderTextColor]);

  useEffect(() => {
    FastLookupCache.get("paralar", () => apiClient.get<ParaItem[]>("/para").then((r) => r.data || []))
      .then((p) => {
        if (p && p.length > 0) setParaList(p);
      })
      .catch(() => { });

    FastLookupCache.get("yazicilar", () => PrinterService.getYazicilar()).then(setPrinters).catch(() => { });
    FastLookupCache.get("ayarlar", () => AyarService.getAyarlar(false)).then(setAyarList).catch(() => { });
    CompanyService.getDefinitions(true).then((defs) => {
      companyDefinitionsRef.current = defs;
      setCompanyDefinitions(defs);
    }).catch(() => { });
    FastLookupCache.get("statistics", () => StatisticService.getStatistics()).then(setStatisticList).catch(() => { });
    FastLookupCache.get("poslar", () => PosCihaziService.getPosCihazlari()).then(setPosCihazlari).catch(() => { });
    FastLookupCache.get("bankalar", () => BankaService.getBankalar()).then(setBankaHesaplari).catch(() => { });
  }, []);

  // Sekmeler arası veya pencere odağında güncel firma limit tanımlarını otomatik tazele
  useEffect(() => {
    const refreshCompanyDefs = async () => {
      try {
        const freshDef = await CompanyService.getDefinitions(true);
        if (freshDef) {
          companyDefinitionsRef.current = freshDef;
          setCompanyDefinitions(freshDef);
        }
      } catch { }
    };

    window.addEventListener("company_definitions_updated", refreshCompanyDefs);
    const storageHandler = (e: StorageEvent) => {
      if (e.key === "company_definitions_version") {
        refreshCompanyDefs();
      }
    };
    window.addEventListener("storage", storageHandler);
    window.addEventListener("focus", refreshCompanyDefs);

    return () => {
      window.removeEventListener("company_definitions_updated", refreshCompanyDefs);
      window.removeEventListener("storage", storageHandler);
      window.removeEventListener("focus", refreshCompanyDefs);
    };
  }, []);

  // İlk açılışta veya kullanıcı/firma/istatistik listesi hazır olduğunda varsayılan istatistiği uygula
  useEffect(() => {
    if (!initialStatLoadedRef.current && (statisticList.length > 0 || user?.buyStatCode || user?.sellStatCode || companyDefinitions)) {
      if (!isDuzeltmeMode || !currentFaturaId) {
        const def = getDefaultStatistic(faturaTipi as 0 | 1);
        if (def) {
          setIstatistikId(def.id);
          setIstatistikKodu(def.kod);
          setSelectedStatistic(def);
          initialStatLoadedRef.current = true;
        }
      }
    }
  }, [statisticList, companyDefinitions, user, faturaTipi, isDuzeltmeMode, currentFaturaId, getDefaultStatistic]);

  // POS ve Banka cihazları/hesapları yüklendiğinde ödeme tablosundaki satırların kodlarını tamamla (sadece kod boşsa)
  useEffect(() => {
    if (posCihazlari.length > 0 || bankaHesaplari.length > 0) {
      setOdemeRows((prev) =>
        (prev || []).filter(Boolean).map((r) => {
          if (r.odemeAraciTuru === 2 && posCihazlari.length > 0 && r.bankaId && !r.cariKod) {
            const match = posCihazlari.find((p) => p.posCihaziId === r.bankaId);
            if (match) {
              return {
                ...r,
                cariKod: match.kod,
                paraAdi: r.paraAdi && r.paraAdi !== "KREDİ KARTI / POS" ? r.paraAdi : (match.ad || "KREDİ KARTI / POS"),
              };
            }
          } else if (r.odemeAraciTuru === 3 && bankaHesaplari.length > 0 && r.bankaId && !r.cariKod) {
            const match = bankaHesaplari.find((b) => b.bankaId === r.bankaId);
            if (match) {
              return {
                ...r,
                cariKod: match.hesapNo,
                paraAdi: r.paraAdi && r.paraAdi !== "BANKA HAVALE / EFT" ? r.paraAdi : (match.hesapAdi || "BANKA HAVALE / EFT"),
              };
            }
          }
          return r;
        })
      );
    }
  }, [posCihazlari, bankaHesaplari]);

  // Customer State
  const [aliciVknTckn, setAliciVknTckn] = useState<string>("");
  const [cariKod, setCariKod] = useState<string>("");
  const [aliciUnvan, setAliciUnvan] = useState<string>(DEFAULT_CUSTOMER_NAME);
  const [cariKartId, setCariKartId] = useState<number | null>(null);
  const [adres, setAdres] = useState<string>("");
  const [ilce, setIlce] = useState<string>("");
  const [il, setIl] = useState<string>("");
  const [vergiDairesi, setVergiDairesi] = useState<string>("");
  const [telefon, setTelefon] = useState<string>("");
  const [eposta, setEposta] = useState<string>("");

  // Cart & Grid State
  const [items, setItems] = useState<CartLineItem[]>([createEmptyRow()]);
  const [activeRowIndex, setActiveRowIndex] = useState<number>(0);
  const [invalidRowIds, setInvalidRowIds] = useState<Record<string, boolean>>({});

  // Payment Rows State
  const [odemeRows, setOdemeRows] = useState<OdemeRow[]>([createEmptyOdemeRow(1)]);
  const [showBankaTlHesabiModal, setShowBankaTlHesabiModal] = useState<boolean>(false);
  const [bankaAciklama, setBankaAciklama] = useState<string>("");
  const [activeOdemeRowIndex, setActiveOdemeRowIndex] = useState<number>(0);
  const [activeOdemeRowIdForUrun, setActiveOdemeRowIdForUrun] = useState<string | null>(null);
  const [showOdemeUrunModal, setShowOdemeUrunModal] = useState<boolean>(false);
  const [odemeUrunList, setOdemeUrunList] = useState<UrunItem[]>(DEFAULT_ODEME_URUNLER);
  const [altinHasKuru, setAltinHasKuru] = useState<number>(3000);
  const [kurMap, setKurMap] = useState<Map<string, any>>(new Map());

  // Iskonto (TODVZ_ISKONTO)
  const [iskontolar, setIskontolar] = useState<IskontoItem[]>([]);
  const [selectedIskontoId, setSelectedIskontoId] = useState<number | null>(null);
  const [iskontoOrani, setIskontoOrani] = useState<number>(0);
  const [iskontoTutari, setIskontoTutari] = useState<number>(0);
  const [iskontoKodu, setIskontoKodu] = useState<string>("");
  const [iskontoSearchTerm, setIskontoSearchTerm] = useState<string>("");
  const [showIskontoModal, setShowIskontoModal] = useState<boolean>(false);

  // Tahsilat/Ödeme tablosu için Para ve Ürünler (İskonto içermez; İskonto sadece Hesap seçildiğinde kullanılır)
  const allOdemeUrunler = useMemo<UrunItem[]>(() => {
    return odemeUrunList.filter((u) => {
      const k = (u.kod || "").toUpperCase().trim();
      return k !== "VERESIYE" && k !== "VERESİYE" && k !== "ACIKHESAP" && k !== "AÇIK HESAP";
    });
  }, [odemeUrunList]);

  const hasCariInOdeme = useMemo(() => {
    return (odemeRows || []).some((r) => Boolean(r && (r.odemeAraciTuru === 1 || r.cariKartId)));
  }, [odemeRows]);

  const currencyOptions = useMemo(() => {
    const result: { kod: string; ad: string; paraId: number }[] = [];
    result.push({ kod: "TL", ad: "TÜRK LİRASI", paraId: 1 });
    (odemeUrunList || []).forEach((u) => {
      const k = (u.kod || "").trim().toUpperCase();
      if (!k || k === "TL" || k === "TRY") return;
      if (
        u.urunTipi === 0 ||
        k === "USD" ||
        k === "EUR" ||
        k === "HAS" ||
        k === "CHF" ||
        k === "GBP" ||
        (u.ad || "").toUpperCase().includes("LİRA") ||
        (u.ad || "").toUpperCase().includes("DOLAR") ||
        (u.ad || "").toUpperCase().includes("EURO") ||
        (u.ad || "").toUpperCase().includes("ALTIN")
      ) {
        if (!result.some((r) => r.kod === k)) {
          result.push({ kod: k, ad: u.ad || k, paraId: u.paraId || u.id });
        }
      }
    });
    return result;
  }, [odemeUrunList]);

  const pendingVeresiyeRowIdRef = useRef<string | null>(null);

  const applySelectedIskonto = useCallback(
    (item: IskontoItem | null) => {
      if (item) {
        setSelectedIskontoId(item.iskontoId);
        setIskontoKodu(item.kod || item.tanim || "");
        if (item.iskontoTipi === 1) {
          setIskontoOrani(Number(item.oran) || 0);
          setIskontoTutari(0);
        } else if (item.iskontoTipi === 2) {
          setIskontoTutari(Number(item.tutar) || 0);
          setIskontoOrani(0);
        } else if (item.iskontoTipi === 3) {
          const hasVal = Number(item.hasTutar) || 0;
          const hasKur = Number(altinHasKuru) || 0;
          setIskontoTutari(Math.round(hasVal * hasKur * 100) / 100);
          setIskontoOrani(0);
        } else {
          if (item.oran) setIskontoOrani(Number(item.oran));
          if (item.tutar) setIskontoTutari(Number(item.tutar));
        }
      } else {
        setSelectedIskontoId(null);
        setIskontoKodu("");
        setIskontoOrani(0);
        setIskontoTutari(0);
      }
    },
    [altinHasKuru]
  );

  // Refs for grid keyboard navigation
  const rowInputRefs = useRef<Record<string, HTMLElement | null>>({});
  const odemeInputRefs = useRef<Record<string, HTMLElement | null>>({});

  // Submitting State & Mutex Ref
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const isSubmittingRef = useRef<boolean>(false);

  const vknRef = useRef<HTMLInputElement | null>(null);
  const cariKodRef = useRef<HTMLInputElement | null>(null);
  const aliciUnvanRef = useRef<HTMLInputElement | null>(null);
  const tarihRef = useRef<HTMLInputElement | null>(null);
  const saatRef = useRef<HTMLInputElement | null>(null);
  const faturaNoRef = useRef<HTMLInputElement | null>(null);
  const senaryoRef = useRef<HTMLSelectElement | null>(null);
  const faturaTipiRef = useRef<HTMLSelectElement | null>(null);
  const altinHasKuruRef = useRef<HTMLInputElement | null>(null);
  const vergiDairesiRef = useRef<HTMLInputElement | null>(null);
  const ilRef = useRef<HTMLInputElement | null>(null);
  const ilceRef = useRef<HTMLInputElement | null>(null);
  const telefonRef = useRef<HTMLInputElement | null>(null);
  const epostaRef = useRef<HTMLInputElement | null>(null);
  const adresRef = useRef<HTMLInputElement | null>(null);
  const initialFocusDoneRef = useRef<boolean>(false);

  const lastFocusedCariKodRef = useRef<string>("");
  const lastFocusedUnvanRef = useRef<string>("");
  // TC / VKN'den uzak sorgu (e-Fatura listesi + GİB, musteriGibAd.ts): numara değişince eski sorgunun yanıtı yok sayılır
  const uzakSorguSiraRef = useRef(0);
  const aliciUnvanDegerRef = useRef(aliciUnvan);
  aliciUnvanDegerRef.current = aliciUnvan;
  const aliciVknDegerRef = useRef(aliciVknTckn);
  aliciVknDegerRef.current = aliciVknTckn;
  const gibSonrasiRef = useRef<(ad: string, no: string) => void>(() => { });
  const lastFocusedVknRef = useRef<string>("");
  const lastModalCallerRef = useRef<"cariKod" | "unvan" | "vkn" | "productLookup" | "odemeLookup" | null>(null);
  const lastProductRowIdRef = useRef<string | null>(null);
  const activeProductRowIdRef = useRef<string | null>(null);
  const lastOdemeRowIdRef = useRef<string | null>(null);
  const lastFocusedParaKoduRef = useRef<{ rowId: string; val: string } | null>(null);

  // Modals State
  const hasSayfaVerisi = useMemo(() => {
    if (currentFaturaId !== null && currentFaturaId > 0) return true;
    if (cariKartId !== null && cariKartId > 0) return true;
    if ((cariKod || "").trim() !== "") return true;
    if ((aliciUnvan || "").trim() !== "" && (aliciUnvan || "").trim() !== DEFAULT_CUSTOMER_NAME) return true;
    if ((aliciVknTckn || "").trim() !== "") return true;
    if ((telefon || "").trim() !== "") return true;
    if ((adres || "").trim() !== "") return true;
    if (selectedIskontoId !== null || (iskontoKodu || "").trim() !== "" || iskontoOrani > 0 || iskontoTutari > 0) return true;
    const hasItemData = items.some(
      (r) =>
        Boolean((r.barkod || "").trim()) ||
        Boolean((r.urunAdi || "").trim()) ||
        Boolean(r.altinUrunId) ||
        parseDecimal(r.gram) > 0 ||
        parseDecimal(r.birimFiyat) > 0 ||
        parseDecimal(r.tutar) > 0 ||
        parseDecimal(r.toplamTutar) > 0
    );
    if (hasItemData) return true;
    return (odemeRows || []).some(
      (r) =>
        Boolean(
          r && (
            (r.paraKodu || "").trim() ||
            (r.paraAdi || "").trim() ||
            (r.cariKod || "").trim() ||
            r.cariKartId ||
            r.bankaId ||
            parseDecimal(r.adet) > 0 ||
            parseDecimal(r.miktar) > 0 ||
            parseDecimal(r.tutar) > 0
          )
        )
    );
  }, [currentFaturaId, cariKartId, cariKod, aliciUnvan, aliciVknTckn, telefon, adres, selectedIskontoId, iskontoKodu, iskontoOrani, iskontoTutari, items, odemeRows]);

  const cikisUyarisi = useSayfaCikisUyarisi(hasSayfaVerisi);
  const [showVezneModal, setShowVezneModal] = useState<boolean>(false);
  const [showNewVezneModal, setShowNewVezneModal] = useState<boolean>(false);
  const [showNewProductModal, setShowNewProductModal] = useState<boolean>(false);
  const [showNewIskontoModal, setShowNewIskontoModal] = useState<boolean>(false);
  const [showMusteriModal, setShowMusteriModal] = useState<boolean>(false);
  const [musteriSearchTerm, setMusteriSearchTerm] = useState<string>("");
  const [cariSearchField, setCariSearchField] = useState<CustomerSearchField>("all");
  const [showProductLookup, setShowProductLookup] = useState<boolean>(false);
  const [activeProductRowId, setActiveProductRowId] = useState<string | null>(null);
  const [productSearchTerm, setProductSearchTerm] = useState<string>("");
  const [odemeSearchTerm, setOdemeSearchTerm] = useState<string>("");
  const [showAyarModal, setShowAyarModal] = useState<boolean>(false);
  const [activeAyarRowId, setActiveAyarRowId] = useState<string | null>(null);
  const [cariler, setCariler] = useState<CariKartItem[]>([]);
  const [cariLookups, setCariLookups] = useState<CariLookups | null>(null);
  const [kayitsizMusteriler, setKayitsizMusteriler] = useState<KayitsizMusteriItem[]>([]);
  const [altinList, setAltinList] = useState<AltinUrunItem[]>([]);
  const [ozelList, setOzelList] = useState<OzelUrunItem[]>([]);
  const [isProductLoading, setIsProductLoading] = useState<boolean>(false);

  // MASAK States
  const [masakModalOpen, setMasakModalOpen] = useState<boolean>(false);
  const [masakOverrideKey, setMasakOverrideKey] = useState<string>("");
  const [masakResult, setMasakResult] = useState<{
    queriedName?: string;
    queriedId?: string;
    matches: MasakEslesme[];
    searched: boolean;
  }>({ matches: [], searched: false });
  const [showMasakLimitWarningModal, setShowMasakLimitWarningModal] = useState<boolean>(false);
  const [showMasakConfirmModal, setShowMasakConfirmModal] = useState<boolean>(false);
  const [showOdemeFarkConfirmModal, setShowOdemeFarkConfirmModal] = useState<{ show: boolean; andPrint: boolean; rawDiffTL: number }>({ show: false, andPrint: false, rawDiffTL: 0 });
  const [isSearchingMasak, setIsSearchingMasak] = useState<boolean>(false);
  const [pendingSaveWithPrint, setPendingSaveWithPrint] = useState<boolean>(false);

  // Müşteri & MASAK Detay Bilgileri Modalı State
  const [showMusteriDetayModal, setShowMusteriDetayModal] = useState<boolean>(false);
  const [detayKimlikBelgeTuru, setDetayKimlikBelgeTuru] = useState<number>(0);
  const [detayKimlikDegistirmeNedeni, setDetayKimlikDegistirmeNedeni] = useState<string>("");
  const [detayKimlikBelgeData, setDetayKimlikBelgeData] = useState<string | null>(null);
  const [detayKimlikBelgeMime, setDetayKimlikBelgeMime] = useState<string | null>(null);
  const [detayKimlikBelgeDosyaAdi, setDetayKimlikBelgeDosyaAdi] = useState<string | null>(null);
  const [detayUnvan, setDetayUnvan] = useState<string>("");
  const [detayVknTckn, setDetayVknTckn] = useState<string>("");
  const [detayAdres, setDetayAdres] = useState<string>("");
  const [detayIl, setDetayIl] = useState<string>("");
  const [detayIlce, setDetayIlce] = useState<string>("");
  const [detayVergiDairesi, setDetayVergiDairesi] = useState<string>("");
  const [detayTelefon, setDetayTelefon] = useState<string>("");
  const [detayEposta, setDetayEposta] = useState<string>("");

  const effectiveMasakQueriedId = (masakResult.queriedId || aliciVknTckn || detayVknTckn || "").trim();
  const currentMasakOverrideKey = `${(masakResult.queriedName || aliciUnvan || detayUnvan || "").trim().toLowerCase()}|${effectiveMasakQueriedId.toLowerCase()}`;
  const canContinueMasak = masakYineDeDevamEdilebilirMi(masakResult.matches, effectiveMasakQueriedId);
  const isMasakOverridden = Boolean(canContinueMasak && masakOverrideKey && masakOverrideKey === currentMasakOverrideKey);
  const isMasakBlocked = Boolean(
    isMasakKontroluVar &&
    masakResult.searched &&
    masakResult.matches &&
    masakResult.matches.length > 0 &&
    !isMasakOverridden
  );

  // Print Preview Modal
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);
  const [showTeklifTaniModal, setShowTeklifTaniModal] = useState<boolean>(false);
  const [showCerceveSozlesmeModal, setShowCerceveSozlesmeModal] = useState<boolean>(false);
  const [taniYaziciPrompt, setTaniYaziciPrompt] = useState<{
    defaultFisYaziciId: number | null;
    defaultMusteriTaniYaziciId: number | null;
    musteriUnvan?: string;
    resolve: (res: MusteriTaniYaziciSecimSonucu | null) => void;
  } | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState<boolean>(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; no: string } | null>(null);
  // Fiş iptali (docs/EBELGE_IPTAL_YOL_HARITASI.md K8, K13): iptal edilmiş, e-Belge iptali süren ya da GİB'e gönderilmiş fiş değiştirilemez.
  // Kısayol dinleyicisi eski kapanışla çalışabildiği için denetim ref'lerden okunur.
  const [fisIptal, setFisIptal] = useState(false);
  const [ebelgeKilidi, setEbelgeKilidi] = useState<string | null>(null);
  const fisIptalRef = useRef(false);
  const fisKilidiRef = useRef<string | null>(null);
  const [isIptalEdiliyor, setIsIptalEdiliyor] = useState(false);
  const [isPendingDirectPrint, setIsPendingDirectPrint] = useState<boolean>(false);
  const [printedFatura, setPrintedFatura] = useState<PerakendeFaturaModel | null>(null);

  // Invoices History Search Modal
  const [showHistoryModal, setShowHistoryModal] = useState<boolean>(false);
  const [historyList, setHistoryList] = useState<PerakendeFaturaListItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historySearch, setHistorySearch] = useState<string>("");
  // Gelişmiş dürbün filtresi; tarih aralığı yerel günle, açılışta bu ay (docs/FIS_TARIH_VE_DURBUN_YOL_HARITASI.md T2, D1–D4).
  // Önceki toISOString (UTC) varsayılanı 00:00–03:00 arası dünü veriyordu.
  const [historyFiltre, setHistoryFiltre] = useState<FisDurbunFiltreDegeri>(() => varsayilanDurbunFiltresi());
  const [historyTasti, setHistoryTasti] = useState<boolean>(false);
  const historyAcilisRef = useRef<boolean>(false);

  // Safe selection bounds helper
  const getSelectionBounds = (el: any): { isAtStart: boolean; isAtEnd: boolean } => {
    if (!el || !(el instanceof HTMLInputElement)) {
      return { isAtStart: true, isAtEnd: true };
    }
    try {
      const len = el.value ? el.value.length : 0;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (typeof start === "number" && typeof end === "number") {
        return {
          isAtStart: start === 0,
          isAtEnd: end === len,
        };
      }
    } catch { }
    return { isAtStart: true, isAtEnd: true };
  };

  // Focus Grid Cell Helper (Items Table)
  const focusGridCell = (
    rowId: string,
    field: GridColKey,
    mode: "select" | "start" | "end" = "select"
  ) => {
    const el = rowInputRefs.current[`${rowId}_${field}`];
    if (el) {
      el.focus();
      if (el instanceof HTMLInputElement) {
        try {
          if (mode === "select") {
            el.select();
          } else if (mode === "start") {
            el.setSelectionRange(0, 0);
          } else if (mode === "end") {
            const len = el.value ? el.value.length : 0;
            el.setSelectionRange(len, len);
          }
        } catch { }
      }
    }
  };

  // Focus Payment Grid Cell Helper
  const focusOdemeGridCell = (
    rowId: string,
    field: OdemeGridColKey,
    mode: "select" | "start" | "end" = "select"
  ) => {
    requestAnimationFrame(() => {
      let targetField = field;
      const row = odemeRows.find((r) => r.id === rowId);
      const isRowParaOrZiynet = row ? (
        isZiynetRowOrProduct(row) ||
        isDovizRowOrProduct(row) ||
        (row.paraKodu || "").toUpperCase() === "TL" ||
        (row.paraKodu || "").toUpperCase() === "TRY" ||
        row.odemeAraciTuru === 2 ||
        row.urunTipi === 0 ||
        row.urunTipi === 3
      ) : true;

      // Para/Döviz/Ziynet/Kart satırlarında miktar daima kapalıdır, asla miktara atma, adete at!
      if (targetField === "miktar" && isRowParaOrZiynet) {
        targetField = "adet";
      }

      let el = odemeInputRefs.current[`${rowId}_${targetField}`];
      const isClosed = (targetEl: any) =>
        Boolean(!targetEl || targetEl.disabled || targetEl.readOnly || targetEl.tabIndex === -1);

      // Eğer hedeflenen hücre pasif/kapalıysa açık olan alana yönlendir
      if (!el || isClosed(el)) {
        if (targetField === "paraKodu") {
          const adetEl = odemeInputRefs.current[`${rowId}_adet`];
          const miktarEl = odemeInputRefs.current[`${rowId}_miktar`];
          const tutarEl = odemeInputRefs.current[`${rowId}_tutar`];
          if (isRowParaOrZiynet && adetEl && !isClosed(adetEl)) {
            targetField = "adet";
            el = adetEl;
          } else if (!isRowParaOrZiynet && miktarEl && !isClosed(miktarEl)) {
            targetField = "miktar";
            el = miktarEl;
          } else if (adetEl && !isClosed(adetEl)) {
            targetField = "adet";
            el = adetEl;
          } else if (miktarEl && !isClosed(miktarEl)) {
            targetField = "miktar";
            el = miktarEl;
          } else if (tutarEl && !isClosed(tutarEl)) {
            targetField = "tutar";
            el = tutarEl;
          }
        } else if (targetField === "miktar") {
          const adetEl = odemeInputRefs.current[`${rowId}_adet`];
          const tutarEl = odemeInputRefs.current[`${rowId}_tutar`];
          if (adetEl && !isClosed(adetEl)) {
            targetField = "adet";
            el = adetEl;
          } else if (tutarEl && !isClosed(tutarEl)) {
            targetField = "tutar";
            el = tutarEl;
          }
        } else if (targetField === "adet") {
          const miktarEl = odemeInputRefs.current[`${rowId}_miktar`];
          const tutarEl = odemeInputRefs.current[`${rowId}_tutar`];
          if (!isRowParaOrZiynet && miktarEl && !isClosed(miktarEl)) {
            targetField = "miktar";
            el = miktarEl;
          } else if (tutarEl && !isClosed(tutarEl)) {
            targetField = "tutar";
            el = tutarEl;
          }
        }
      }
      if (el && !isClosed(el)) {
        el.focus();
        if (el instanceof HTMLInputElement) {
          try {
            if (mode === "select") {
              el.select();
            } else if (mode === "start") {
              el.setSelectionRange(0, 0);
            } else if (mode === "end") {
              const len = el.value ? el.value.length : 0;
              el.setSelectionRange(len, len);
            }
          } catch { }
        }
      }
    });
  };

  const focusNextOdemeCell = (
    rowId: string,
    currentField: OdemeGridColKey,
    mode: "select" | "start" | "end" = "select"
  ) => {
    const isClosed = (targetEl: any) =>
      Boolean(!targetEl || targetEl.disabled || targetEl.readOnly || targetEl.tabIndex === -1);

    const fromIdx = ODEME_GRID_COLS.indexOf(currentField);
    for (let i = fromIdx + 1; i < ODEME_GRID_COLS.length; i++) {
      const col = ODEME_GRID_COLS[i];
      const el = odemeInputRefs.current[`${rowId}_${col}`];
      if (el && !isClosed(el)) {
        el.focus();
        if (el instanceof HTMLInputElement) {
          try {
            if (mode === "select") el.select();
            else if (mode === "start") el.setSelectionRange(0, 0);
            else if (mode === "end") {
              const len = el.value ? el.value.length : 0;
              el.setSelectionRange(len, len);
            }
          } catch { }
        }
        return true;
      }
    }
    return false;
  };

  // Initial Next Number
  const loadNextNo = useCallback(async () => {
    try {
      const prefix = senaryo === "EARSIVFATURA" ? "EAR" : "GIB";
      const nextNo = await PerakendeService.getNextFaturaNo(prefix);
      setFaturaNo(nextNo);
    } catch {
      const year = new Date().getFullYear();
      setFaturaNo(`GIB${year}000000001`);
    }
  }, [senaryo]);

  // Load products list for dropdown / modal lookup
  const loadProductsForLookup = useCallback(async () => {
    setIsProductLoading(true);
    try {
      const [altinlar, ozeller] = await Promise.all([
        EtiketService.getAltinUrunler().catch(() => [] as AltinUrunItem[]),
        EtiketService.getOzelUrunler().catch(() => [] as OzelUrunItem[]),
      ]);
      setAltinList(altinlar);
      setOzelList(ozeller);
    } catch (err) {
      console.error("loadProductsForLookup error:", err);
    } finally {
      setIsProductLoading(false);
    }
  }, []);

  const loadVezneler = useCallback(async () => {
    try {
      const data = await CashDeskService.getVezneler();
      const list = data || [];
      setVezneler(list);
      return list;
    } catch (err) {
      console.error("loadVezneler error:", err);
      return [];
    }
  }, []);

  const loadOdemeUrunler = useCallback(async () => {
    try {
      const res = await SarrafFisService.getUrunler(true);
      if (res && res.length > 0) {
        const defaultMap = new Map(DEFAULT_ODEME_URUNLER.map((d) => [d.kod.toUpperCase(), d]));
        const list = res.map((r) => {
          const code = (r.kod || "").toUpperCase().trim();
          const def = defaultMap.get(code);
          return {
            ...def,
            ...r,
            alisMilyem: Number(r.alisMilyem) > 0 ? Number(r.alisMilyem) : (Number(def?.alisMilyem) || Number(r.hasOrani) || 0),
            satisMilyem: Number(r.satisMilyem) > 0 ? Number(r.satisMilyem) : (Number(def?.satisMilyem) || Number(r.hasOrani) || 0),
          };
        });
        setOdemeUrunList(list);
      }
    } catch (err) {
      console.error("loadOdemeUrunler error:", err);
    }
  }, []);

  const loadIskontolar = useCallback(async () => {
    try {
      const data = await IskontoService.getIskontolar({ aktif: true }, true);
      setIskontolar(data || []);
    } catch (err) {
      console.error("loadIskontolar error:", err);
    }
  }, []);

  // Determine user's active cashier vezne on mount
  const resolveUserVezne = useCallback(
    async (list: VezneItem[]): Promise<VezneItem | undefined> => {
      if (!list || list.length === 0) return undefined;

      if (user?.id) {
        try {
          const userVezneId = await SarrafFisService.getUserVezneId(Number(user.id));
          if (userVezneId) {
            const uv = list.find((v) => v.id === userVezneId);
            if (uv) return uv;
          }
        } catch { }
      }

      if ((user as any)?.vezneId) {
        const uv = list.find((v) => v.id === Number((user as any).vezneId));
        if (uv) return uv;
      }

      if (user?.cashierCode) {
        const target = String(user.cashierCode).toLowerCase().trim();
        const uv = list.find(
          (v) =>
            String(v.id) === target ||
            String(v.kod).toLowerCase() === target
        );
        if (uv) return uv;
      }

      return list[0];
    },
    [user?.id, user?.cashierCode]
  );

  useEffect(() => {
    // Instant Parallel Load with FastLookupCache
    Promise.all([
      loadVezneler().then(async (list) => {
        if (list && list.length > 0) {
          const uv = await resolveUserVezne(list);
          if (uv) setSelectedVezne(uv);
        }
      }),
      CariService.getCariKartlar().then(setCariler).catch(() => []),
      CariService.getLookups().then(setCariLookups).catch(() => null),
      DovizFisService.getKayitsizMusteriler().then(setKayitsizMusteriler).catch(() => []),
      loadOdemeUrunler(),
      loadIskontolar(),
      loadProductsForLookup(),
      KurService.getKurTablosu({ tur: 0 }).catch(() => null),
      KurService.getKurTablosu({ tur: 1 }).catch(() => null),
    ]).then(([_, __, ___, ____, _____, ______, _______, anlikRes, gunlukRes]) => {
      const mergedKurMap = new Map<string, any>();
      const pickPos = (...vals: any[]): number | null => {
        for (const v of vals) {
          const n = Number(v);
          if (!isNaN(n) && n > 0) return n;
        }
        return null;
      };
      (gunlukRes?.satirlar || []).forEach((k) => {
        const cCode = (k.kod || "").toUpperCase().trim();
        if (cCode) mergedKurMap.set(cCode, k);
        if (k.paraId) mergedKurMap.set(String(k.paraId), k);
        if (k.ad) mergedKurMap.set(k.ad.toUpperCase().trim(), k);
      });
      (anlikRes?.satirlar || []).forEach((k) => {
        const cCode = (k.kod || "").toUpperCase().trim();
        if (cCode) {
          const existing = mergedKurMap.get(cCode);
          const mergedItem = {
            ...existing,
            ...k,
            efektifAlis: pickPos(k.efektifAlis, existing?.efektifAlis),
            efektifSatis: pickPos(k.efektifSatis, existing?.efektifSatis),
            dovizAlis: pickPos(k.dovizAlis, existing?.dovizAlis),
            dovizSatis: pickPos(k.dovizSatis, existing?.dovizSatis),
            parite: pickPos(k.parite, existing?.parite),
          };
          mergedKurMap.set(cCode, mergedItem);
          if (k.paraId) mergedKurMap.set(String(k.paraId), mergedItem);
          if (k.ad) mergedKurMap.set(k.ad.toUpperCase().trim(), mergedItem);
        }
      });
      setKurMap(mergedKurMap);
      const allKurList = Array.from(mergedKurMap.values());
      const hasKurItem = allKurList.find((k) => ["HAS", "ALTIN", "HAS ALTIN", "HASALTIN"].includes((k.kod || "").toUpperCase().trim()));
      const rate = hasKurItem
        ? (faturaTipi === 0
          ? (pickPos(hasKurItem.efektifAlis, hasKurItem.dovizAlis, hasKurItem.efektifSatis, hasKurItem.dovizSatis) || 0)
          : (pickPos(hasKurItem.efektifSatis, hasKurItem.dovizSatis, hasKurItem.efektifAlis, hasKurItem.dovizAlis) || 0))
        : 0;
      if (rate > 0) {
        setAltinHasKuru(rate);
      }
      setItems((prevItems) =>
        prevItems.map((it) => {
          const pKod = (it.paraKodu || "").toUpperCase().trim();
          if (!pKod || pKod === "TL" || pKod === "TRY" || pKod === "TRL") return it;
          if (parseDecimal(it.kur) > 1) return it;
          const foundK = allKurList.find(
            (k) =>
              (k.kod && k.kod.toUpperCase().trim() === pKod) ||
              (pKod === "USD" && (k.paraId === 2 || (k.ad || "").toUpperCase().includes("DOLAR"))) ||
              (pKod === "EUR" && (k.paraId === 3 || (k.ad || "").toUpperCase().includes("EURO")))
          );
          if (!foundK) return it;
          const itemRate = faturaTipi === 0
            ? (pickPos(foundK.efektifAlis, foundK.dovizAlis, foundK.efektifSatis, foundK.dovizSatis) || 0)
            : (pickPos(foundK.efektifSatis, foundK.dovizSatis, foundK.efektifAlis, foundK.dovizSatis) || 0);
          if (itemRate > 0) {
            return recalculateLine({ ...it, kur: itemRate });
          }
          return it;
        })
      );
    }).catch(console.error);

    if (isDuzeltmeMode) {
      PerakendeService.listInvoices({ limit: 500 })
        .then(async (res: any) => {
          const rawList = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
          if (rawList.length > 0) {
            const mappedList: PerakendeFaturaListItem[] = rawList.map((f: any) => ({
              faturaId: Number(f.faturaId ?? f.FATURA_ID) || 0,
              vezneId: f.vezneId ?? f.VEZNE_ID ?? null,
              vezneKod: f.vezneKod || f.VEZNE_KOD || "",
              vezneAd: f.vezneAd || f.VEZNE_AD || "",
              faturaNo: f.faturaNo || f.FATURA_NO || "",
              ettn: f.ettn || f.ETTN || "",
              tarih: f.tarih || f.TARIH || new Date().toISOString(),
              faturaTipi: Number(f.faturaTipi ?? f.FATURA_TIPI) === 0 ? 0 : 1,
              senaryo: f.senaryo || f.SENARYO || "EARSIVFATURA",
              cariKartId: f.cariKartId ?? f.CARI_KART_ID ?? null,
              cariKod: f.cariKod || f.CARI_KOD || null,
              cariUnvan: f.cariUnvan || f.CARI_UNVAN || null,
              aliciVknTckn: f.aliciVknTckn || f.ALICI_VKN_TCKN || "",
              aliciUnvan: f.aliciUnvan || f.ALICI_UNVAN || "",
              adres: f.adres || f.ADRES || "",
              ilce: f.ilce || f.ILCE || "",
              il: f.il || f.IL || "",
              vergiDairesi: f.vergiDairesi || f.VERGI_DAIRESI || "",
              eposta: f.eposta || f.EPOSTA || "",
              telefon: f.telefon || f.TELEFON || "",
              paraId: Number(f.paraId ?? f.PARA_ID) || 1,
              paraKodu: f.paraKodu || f.PARA_KODU || "TL",
              kur: Number(f.kur ?? f.KUR) || 1.0,
              araToplam: Number(f.araToplam ?? f.ARA_TOPLAM) || 0,
              toplamKdv: Number(f.toplamKdv ?? f.TOPLAM_KDV) || 0,
              iskontoId: f.iskontoId ?? f.ISKONTO_ID ?? null,
              iskontoKodu: f.iskontoKodu || f.ISKONTO_KODU || null,
              iskontoOrani: Number(f.iskontoOrani ?? f.ISKONTO_ORANI) || 0,
              iskontoTutari: Number(f.iskontoTutari ?? f.ISKONTO_TUTARI) || 0,
              genelToplam: Number(f.genelToplam ?? f.GENEL_TOPLAM) || 0,
              eBelgeDurumu: Number(f.eBelgeDurumu ?? f.E_BELGE_DURUMU) || 0,
              iptal: Boolean(f.iptal),
              gibStatuKodu: f.gibStatuKodu || f.GIB_STATU_KODU || null,
              ekleyenId: f.ekleyenId ?? f.EKLEYEN_ID ?? null,
              eklemeZamani: f.eklemeZamani || f.EKLEME_ZAMANI || null,
            })).sort((a, b) => (Number(a.faturaId) || 0) - (Number(b.faturaId) || 0));

            const curUserId = Number(user?.id) || 1;
            const curVezneId = user?.vezneId ? Number(user.vezneId) : 0;
            const hasOnlyOwn = !user?.isSysAdmin && (user?.hasOnlyOwnRecordsPerm || kYetki.kendiKayitlari);
            const filteredMappedList = mappedList.filter((f) => {
              if (!hasOnlyOwn) return true;
              const kId = Number(f.ekleyenId || 0);
              const vId = Number(f.vezneId || 0);
              return kId === curUserId || (curVezneId > 0 && vId === curVezneId);
            });

            setHistoryList(filteredMappedList);
            const queryParams = new URLSearchParams(location.search);
            const qId = queryParams.get("id");
            if (qId) {
              const matchedIdx = mappedList.findIndex((x) => x.faturaId === Number(qId));
              if (matchedIdx >= 0) {
                setCurrentIndex(matchedIdx);
                await handleSelectInvoiceForEdit(Number(qId));
              }
            } else {
              // D- Perakende Fişi Düzeltme sayfası ilk açılışta boş gelir
              setCurrentIndex(-1);
              setCurrentFaturaId(null);
            }
          }
        })
        .catch(console.error);
    }

  }, [loadProductsForLookup, resolveUserVezne, isDuzeltmeMode]);

  // Sayfa ilk açıldığında doğrudan ürün tablosundaki barkod hücresine odaklan
  useEffect(() => {
    if (initialFocusDoneRef.current) return;
    let attempts = 0;
    const interval = setInterval(() => {
      attempts++;
      if (items.length > 0 && items[0]) {
        const el = rowInputRefs.current[`${items[0].id}_barkod`];
        if (el) {
          el.focus();
          if (el instanceof HTMLInputElement) el.select();
          initialFocusDoneRef.current = true;
          clearInterval(interval);
          return;
        }
      }
      if (attempts >= 25) {
        clearInterval(interval);
      }
    }, 80);
    return () => clearInterval(interval);
  }, [items]);

  // Anlık Kur Değişikliklerini Canlı / Otomatik Dinleme ve Senkronize Etme
  useEffect(() => {
    const unsubscribe = KurService.onKurUpdated((updatedTablo) => {
      if (!updatedTablo || !updatedTablo.satirlar) return;
      setKurMap((prev) => {
        const pickPos = (...vals: any[]): number | null => {
          for (const v of vals) {
            const n = Number(v);
            if (!isNaN(n) && n > 0) return n;
          }
          return null;
        };
        const mergedKurMap = new Map<string, any>(prev);
        (updatedTablo.satirlar || []).forEach((k) => {
          const cCode = (k.kod || "").toUpperCase().trim();
          if (cCode) {
            const existing = mergedKurMap.get(cCode);
            const mergedItem = {
              ...existing,
              ...k,
              efektifAlis: pickPos(k.efektifAlis, existing?.efektifAlis),
              efektifSatis: pickPos(k.efektifSatis, existing?.efektifSatis),
              dovizAlis: pickPos(k.dovizAlis, existing?.dovizAlis),
              dovizSatis: pickPos(k.dovizSatis, existing?.dovizSatis),
              parite: pickPos(k.parite, existing?.parite),
            };
            mergedKurMap.set(cCode, mergedItem);
            if (k.paraId) mergedKurMap.set(String(k.paraId), mergedItem);
            if (k.ad) mergedKurMap.set(k.ad.toUpperCase().trim(), mergedItem);
          }
        });

        const allKurList = Array.from(mergedKurMap.values());
        const hasKurItem = allKurList.find((k) =>
          ["HAS", "ALTIN", "HAS ALTIN", "HASALTIN"].includes((k.kod || "").toUpperCase().trim())
        );
        const rate = hasKurItem
          ? (faturaTipi === 0
            ? (pickPos(hasKurItem.efektifAlis, hasKurItem.dovizAlis, hasKurItem.efektifSatis, hasKurItem.dovizSatis) || 0)
            : (pickPos(hasKurItem.efektifSatis, hasKurItem.dovizSatis, hasKurItem.efektifAlis, hasKurItem.dovizAlis) || 0))
          : 0;

        if (rate > 0 && !isDuzeltmeMode) {
          setAltinHasKuru(rate);

          // Ödeme satırlarının (odemeRows) kurlarını ve tutarlarını canlı güncelle
          setOdemeRows((prevOdeme) =>
            prevOdeme.map((r) => {
              const code = (r.paraKodu || "").toUpperCase().trim();
              if (!code || code === "TL" || code === "VERESIYE") return r;
              const curKurItem = allKurList.find(
                (k) =>
                  (r.paraId && k.paraId === r.paraId) ||
                  (code && k.kod && k.kod.toUpperCase().trim() === code) ||
                  (r.paraAdi && k.ad && k.ad.toUpperCase().trim() === r.paraAdi.toUpperCase().trim())
              );
              let newKur = r.kur;
              if (curKurItem) {
                const odemeRate = faturaTipi === 0
                  ? (pickPos(curKurItem.efektifSatis, curKurItem.dovizSatis, curKurItem.efektifAlis, curKurItem.dovizAlis) || 0)
                  : (pickPos(curKurItem.efektifAlis, curKurItem.dovizAlis, curKurItem.efektifSatis, curKurItem.dovizSatis) || 0);
                if (Number(odemeRate) > 0) newKur = Number(odemeRate);
              }
              return recomputeOdemeRow({ ...r, kur: newKur }, rate);
            })
          );
        }

        return mergedKurMap;
      });
    });

    return () => unsubscribe();
  }, [faturaTipi, isDuzeltmeMode]);

  // Anlık Ürün Değişikliklerini Canlı / Otomatik Dinleme ve Senkronize Etme (Sayfa yenilemesi olmadan Ürün Seçimi)
  useEffect(() => {
    const unsubscribe = onProductChanged((event) => {
      if (event.type === "all" || event.type === "altin" || event.type === "ozel") {
        loadProductsForLookup();
      }
      if (event.type === "all" || event.type === "para") {
        loadOdemeUrunler();
      }
    });
    return () => unsubscribe();
  }, [loadProductsForLookup, loadOdemeUrunler]);

  // Recalculate Totals for single Cart line item
  const recalculateLine = (line: Partial<CartLineItem>): CartLineItem => {
    const isBarkodlu = Boolean(
      line.isBarkodlu ||
      line.altinUrunId ||
      (line.barkod && String(line.barkod).trim() && line.urunTipi === undefined)
    );
    const isZD = !isBarkodlu && isKalemZiynetOrDoviz(line);
    const effAdet = parseDecimal(line.adet) > 0 ? parseDecimal(line.adet) : 1;
    const effMiktar = parseDecimal(line.miktar) > 0 ? parseDecimal(line.miktar) : 1;
    const miktar = isZD
      ? (userDovizZiynetGirisSekli === 1 ? (line.miktar !== "" && line.miktar !== undefined ? line.miktar : effAdet) : "")
      : (line.miktar === "" ? "" : (parseDecimal(line.miktar) > 0 ? parseDecimal(line.miktar) : (parseDecimal(line.gram) > 0 ? parseDecimal(line.gram) : 1)));

    const hasContent = Boolean((line.barkod && String(line.barkod).trim()) || (line.urunAdi && String(line.urunAdi).trim()) || parseDecimal(line.birimFiyat) > 0);
    const paraKodu = line.paraKodu !== undefined && line.paraKodu !== ""
      ? String(line.paraKodu).trim().toUpperCase()
      : (hasContent ? (isBarkodlu ? "USD" : "TL") : "");
    const isForeignPara = paraKodu !== "" && paraKodu !== "TL" && paraKodu !== "TRY" && paraKodu !== "TRL";
    const effKur = parseDecimal(line.kur) > 0 ? parseDecimal(line.kur) : 1;

    const baseCount = isBarkodlu
      ? (Number(effAdet) || 1)
      : isZD
        ? (userDovizZiynetGirisSekli === 1 ? (Number(effMiktar) || 1) : (Number(effAdet) || 1))
        : (parseDecimal(line.miktar) > 0 ? parseDecimal(line.miktar) : (Number(effAdet) || 1));
    const birimFiyat = parseDecimal(line.birimFiyat);
    const unitTlPrice = isForeignPara ? birimFiyat * effKur : birimFiyat;
    const tutar = Math.round(baseCount * unitTlPrice * 100) / 100;
    const kdvOrani = 0;
    const kdvTutari = 0;
    const toplamTutar = tutar;

    return {
      id: line.id || makeId(),
      altinUrunId: line.altinUrunId ?? null,
      barkod: line.barkod || "",
      urunAdi: line.urunAdi || "",
      ayar: line.ayar || "14K",
      adet: isZD ? (userDovizZiynetGirisSekli === 1 ? "" : (line.adet !== undefined && line.adet !== null ? line.adet : 1)) : (line.adet !== undefined && line.adet !== null ? line.adet : 1),
      miktar: isZD ? (userDovizZiynetGirisSekli === 1 ? (line.miktar !== "" && line.miktar !== undefined ? line.miktar : 1) : "") : (line.miktar === "" ? "" : (line.miktar !== undefined && line.miktar !== null ? line.miktar : (miktar || 1))),
      birim: line.birim || (isZD ? "Adet" : "Gram"),
      gram: line.gram === "" ? "" : (parseDecimal(line.gram) || 0),
      hasGram: line.hasGram === "" ? "" : (parseDecimal(line.hasGram) || 0),
      birimFiyat: line.birimFiyat === "" ? "" : birimFiyat,
      paraKodu,
      kur: line.kur === "" ? "" : (line.kur !== undefined && line.kur !== null ? line.kur : ""),
      tutar: tutar > 0 ? tutar : (line.tutar === "" ? "" : 0),
      kdvOrani,
      kdvTutari,
      toplamTutar: toplamTutar > 0 ? toplamTutar : (line.toplamTutar === "" ? "" : 0),
      urunTipi: line.urunTipi,
      isBarkodlu,
    };
  };

  // Recompute single Payment Row
  const recomputeOdemeRow = (row: OdemeRow, hasKuru: number): OdemeRow => {
    const isTL =
      row.paraKodu?.trim().toUpperCase() === "TL" ||
      row.paraKodu?.trim().toUpperCase() === "TRY" ||
      row.paraKodu?.trim().toUpperCase() === "TRL" ||
      row.odemeAraciTuru === 2;

    const isZiynet = isZiynetRowOrProduct(row);
    const isForeignDoviz = !isTL && isDovizRowOrProduct(row);
    const isZiynetOrForeignDoviz = isZiynet || isForeignDoviz;
    const isMetal = !isZiynetOrForeignDoviz && !isTL && isAltinOrGumusRow(row, odemeUrunList);

    const isIskonto =
      row.paraKodu?.trim().toUpperCase().startsWith("ISK") ||
      row.paraAdi?.toUpperCase().includes("İSKONTO") ||
      row.paraAdi?.toUpperCase().includes("ISKONTO") ||
      (row.paraId !== undefined && row.paraId !== null && Number(row.paraId) >= 100000);

    const kur = parseDecimal(row.kur);
    let effectiveKur = kur;
    if (!isTL && effectiveKur <= 0) {
      effectiveKur = Number(hasKuru) || 1;
    }

    if (isIskonto) {
      const miktar = parseDecimal(row.miktar);
      let tutar = parseDecimal(row.tutar);
      const matchedIsk = iskontolar.find(
        (x) =>
          (x.kod && x.kod.toUpperCase() === row.paraKodu?.toUpperCase()) ||
          row.paraId === 100000 + Number(x.iskontoId)
      );

      if (matchedIsk?.iskontoTipi === 1 || (!matchedIsk && kur > 0 && kur <= 100)) {
        tutar = Math.round(((brutToplam * kur) / 100) * 100) / 100;
      } else if (matchedIsk?.iskontoTipi === 3) {
        const hasVal = Number(matchedIsk.hasTutar) || miktar;
        tutar = Math.round(hasVal * (hasKuru > 0 ? hasKuru : kur) * 100) / 100;
      } else if (miktar > 0 && kur > 0 && kur !== 1) {
        tutar = Number((miktar * kur).toFixed(2));
      } else if (miktar > 0) {
        tutar = miktar;
      }

      return {
        ...row,
        adet: "",
        milyem: "",
        hasGram: "",
        tutar: tutar > 0 ? Number(tutar.toFixed(2)) : (row.tutar === "" ? "" : 0),
      };
    }

    if (isTL) {
      // TL, POS, Banka TL: POS ise adet, diğerlerinde miktar/adet çalışır
      const isPos = row.odemeAraciTuru === 2;
      const rawVal = isPos ? (parseDecimal(row.adet) || parseDecimal(row.miktar)) : (parseDecimal(row.miktar) || parseDecimal(row.adet));
      return {
        ...row,
        adet: isPos ? (row.adet !== "" && row.adet !== null && row.adet !== undefined ? row.adet : (rawVal > 0 ? String(rawVal) : "")) : "",
        miktar: isPos ? "" : (row.miktar !== "" && row.miktar !== null && row.miktar !== undefined ? row.miktar : (rawVal > 0 ? String(rawVal) : "")),
        milyem: "",
        hasGram: "",
        kur: "",
        tutar: rawVal > 0 ? Number(rawVal.toFixed(2)) : (row.adet === "" && row.miktar === "" ? "" : 0),
      };
    }

    if (isZiynetOrForeignDoviz) {
      // Ziynet ve Dövizde miktar değil adet çalışır, miktar pasiftir
      const adet = parseDecimal(row.adet);
      let tutar = 0;
      if (adet > 0) {
        tutar = effectiveKur > 0 ? adet * effectiveKur : adet;
      }
      let hasGram = 0;
      const milyem = parseDecimal(row.milyem);
      if (isZiynet && adet > 0) {
        const found = (odemeUrunList || []).find((u) => u.kod?.toUpperCase().trim() === row.paraKodu?.toUpperCase().trim());
        const gr = Number(found?.gramaj) || 0;
        const mil = milyem > 0 ? (milyem > 1 ? (milyem <= 100 ? milyem / 100 : milyem / 1000) : milyem) : (Number(found?.hasOrani) ? Number(found.hasOrani) / 1000 : 0.916);
        if (gr > 0 && mil > 0) {
          hasGram = parseFloat((adet * gr * mil).toFixed(4));
        } else if (hasKuru > 0 && tutar > 0) {
          hasGram = parseFloat((tutar / hasKuru).toFixed(4));
        }
      }

      return {
        ...row,
        adet: row.adet === "" ? "" : (row.adet ?? (adet || "")),
        miktar: "",
        milyem: isZiynet ? (row.milyem || "") : "",
        hasGram: hasGram > 0 ? hasGram : (row.hasGram === "" ? "" : 0),
        kur: row.kur ? row.kur : (effectiveKur > 0 ? effectiveKur : ""),
        tutar: tutar > 0 ? Number(tutar.toFixed(2)) : (row.tutar === "" ? "" : 0),
      };
    } else {
      // Altın / Gümüş: Miktar (gramaj) çalışır, adet de saklanır
      const miktar = parseDecimal(row.miktar);
      const milyem = parseDecimal(row.milyem);
      let tutar = 0;
      let hasGram = 0;

      if (miktar > 0) {
        if (milyem > 0) {
          const effMil = milyem > 1 ? (milyem <= 100 ? milyem / 100 : milyem / 1000) : milyem;
          hasGram = miktar * effMil;
          tutar = kur > 0 ? miktar * kur : (hasKuru > 0 ? hasGram * hasKuru : 0);
        } else {
          tutar = kur > 0 ? miktar * kur : (hasKuru > 0 ? miktar * hasKuru : 0);
          hasGram = hasKuru > 0 && tutar > 0 ? tutar / hasKuru : 0;
        }
      }

      return {
        ...row,
        adet: row.adet ?? "",
        kur: row.kur ? row.kur : (hasKuru > 0 ? hasKuru : ""),
        hasGram: hasGram > 0 ? Number(hasGram.toFixed(4)) : (row.miktar === "" ? "" : 0),
        tutar: tutar > 0 ? Number(tutar.toFixed(2)) : (row.miktar === "" ? "" : 0),
      };
    }
  };

  // Altın & Özel Ürün tanımlama sayfalarıyla (AltinUrunTanimlamaPage & OzelUrunTanimlamaPage) birebir aynı Ayar -> Milyem çözücü
  const getMilyemFromAyar = useCallback((ayarStr?: string | null): number => {
    const effectiveAyar = ayarStr && String(ayarStr).trim() ? String(ayarStr).trim() : "22";
    const raw = effectiveAyar.toUpperCase().trim();
    const normalized = raw
      .replace(/İ/g, "I")
      .replace(/Ş/g, "S")
      .replace(/Ğ/g, "G")
      .replace(/Ü/g, "U")
      .replace(/Ö/g, "O")
      .replace(/Ç/g, "C");

    if (ayarList && ayarList.length > 0) {
      // 1.a: Önce tam ayarKodu / ayarAdi eşleşmesi ("22" ile "22 FANTAZI" karışmasın)
      const foundExact = ayarList.find((a) => {
        const aKod = (a.ayarKodu || "").toUpperCase().trim();
        const aAdi = (a.ayarAdi || "").toUpperCase().trim();
        const aKodNorm = aKod.replace(/İ/g, "I").replace(/Ş/g, "S").replace(/Ğ/g, "G").replace(/Ü/g, "U").replace(/Ö/g, "O").replace(/Ç/g, "C");
        const aAdiNorm = aAdi.replace(/İ/g, "I").replace(/Ş/g, "S").replace(/Ğ/g, "G").replace(/Ü/g, "U").replace(/Ö/g, "O").replace(/Ç/g, "C");
        return (
          aKod === raw ||
          aAdi === raw ||
          aKodNorm === normalized ||
          aAdiNorm === normalized ||
          `${aKod} AYAR` === raw ||
          `${aKodNorm} AYAR` === normalized
        );
      });
      if (foundExact && Number(foundExact.milyem) > 0) {
        return Number(foundExact.milyem);
      }

      if (normalized.includes("FANTAZI") || raw.includes("FANTAZİ")) {
        const foundFantazi = ayarList.find((a) => {
          const aKodNorm = (a.ayarKodu || "").toUpperCase().replace(/İ/g, "I");
          const aAdiNorm = (a.ayarAdi || "").toUpperCase().replace(/İ/g, "I");
          return aKodNorm.includes("FANTAZI") || aAdiNorm.includes("FANTAZI");
        });
        if (foundFantazi && Number(foundFantazi.milyem) > 0) {
          return Number(foundFantazi.milyem);
        }
        return 956;
      }

      // 1.b: Standart Ayar eşleşmesi (FANTAZI olmayan standart satırı önceliklendir)
      const foundByStandart =
        ayarList.find(
          (a) =>
            (`${a.standartAyar}` === raw || `${a.standartAyar} AYAR` === raw) &&
            !(a.ayarKodu || "").toUpperCase().includes("FANTAZ")
        ) ||
        ayarList.find((a) => `${a.standartAyar}` === raw || `${a.standartAyar} AYAR` === raw);
      if (foundByStandart && Number(foundByStandart.milyem) > 0) {
        return Number(foundByStandart.milyem);
      }
    }

    if (paraList && paraList.length > 0) {
      const foundPara = paraList.find((p) => {
        const pKod = (p.kod || "").toUpperCase().trim();
        const pAd = (p.ad || "").toUpperCase().trim();
        return pKod === raw || pAd === raw || `${pKod} AYAR` === raw;
      });
      if (foundPara && Number((foundPara as any).hasOrani) > 0) {
        return Number((foundPara as any).hasOrani);
      }
    }

    if (normalized.includes("FANTAZI") || raw.includes("FANTAZİ")) return 956;
    if (normalized.includes("925") || normalized.includes("GUMUS")) return 925;
    if (normalized.includes("950") || normalized.includes("PLATIN")) return 950;
    if (raw.startsWith("24") || raw === "995") return 995;
    if (raw.startsWith("22") || raw === "916") return 916;
    if (raw.startsWith("18") || raw === "750") return 750;
    if (raw.startsWith("14") || raw === "585") return 585;
    if (raw.startsWith("8") || raw === "333") return 333;

    const num = parseFloat(raw.replace(/[^0-9.]/g, ""));
    if (!isNaN(num) && num >= 100 && num <= 1000) return num;
    return 916;
  }, [ayarList, paraList]);

  // Para / Döviz kodu için gerçek TL kurunu getir (parite asla kur olarak kullanılmaz!)
  const getParaKuru = useCallback((paraKoduStr?: string | null, mode?: "alis" | "satis"): number => {
    const code = (paraKoduStr || "USD").toUpperCase().trim();
    if (!code || code === "TL" || code === "TRY" || code === "TRL") return 1;

    const isAlis = mode ? mode === "alis" : faturaTipi === 0;
    const pickPos = (...vals: any[]): number => {
      for (const v of vals) {
        const n = Number(v);
        if (!isNaN(n) && n > 0) return n;
      }
      return 0;
    };

    const allKurList = Array.from(kurMap.values());
    if (code === "HAS" || code === "ALTIN" || code === "HAS ALTIN") {
      const hasK = allKurList.find((k) => ["HAS", "ALTIN", "HAS ALTIN", "HASALTIN"].includes((k.kod || "").toUpperCase().trim()));
      if (hasK) {
        const r = isAlis
          ? pickPos(hasK.efektifAlis, hasK.dovizAlis, hasK.efektifSatis, hasK.dovizSatis)
          : pickPos(hasK.efektifSatis, hasK.dovizSatis, hasK.efektifAlis, hasK.dovizAlis);
        if (r > 0) return r;
      }
      return Number(altinHasKuru) > 0 ? Number(altinHasKuru) : 0;
    }

    const foundKur = allKurList.find(
      (k) =>
        (k.kod && k.kod.toUpperCase().trim() === code) ||
        (code === "USD" && (k.paraId === 2 || (k.ad || "").toUpperCase().includes("DOLAR") || (k.tanim || "").toUpperCase().includes("DOLAR"))) ||
        (code === "EUR" && (k.paraId === 3 || (k.ad || "").toUpperCase().includes("EURO") || (k.tanim || "").toUpperCase().includes("EURO")))
    );
    if (foundKur) {
      const r = isAlis
        ? pickPos(foundKur.efektifAlis, foundKur.dovizAlis, foundKur.efektifSatis, foundKur.dovizSatis)
        : pickPos(foundKur.efektifSatis, foundKur.dovizSatis, foundKur.efektifAlis, foundKur.dovizAlis);
      if (r > 0) return r;
    }

    if (paraList && paraList.length > 0) {
      const foundPara = paraList.find(
        (p) =>
          (p.kod && p.kod.toUpperCase().trim() === code) ||
          (code === "USD" && (p.id === 2 || (p as any).paraId === 2 || (p.ad || "").toUpperCase().includes("DOLAR"))) ||
          (code === "EUR" && (p.id === 3 || (p as any).paraId === 3 || (p.ad || "").toUpperCase().includes("EURO")))
      );
      if (foundPara) {
        const r = isAlis
          ? pickPos(foundPara.efektifAlis, foundPara.dovizAlis, foundPara.efektifSatis, foundPara.dovizSatis)
          : pickPos(foundPara.efektifSatis, foundPara.dovizSatis, foundPara.efektifAlis, foundPara.dovizAlis);
        if (r > 0) return r;
      }
    }

    if (odemeUrunList && odemeUrunList.length > 0) {
      const foundOdeme = odemeUrunList.find((u) => (u.kod || "").toUpperCase().trim() === code);
      if (foundOdeme) {
        const r = isAlis
          ? pickPos((foundOdeme as any).alisFiyati, (foundOdeme as any).satisFiyati)
          : pickPos((foundOdeme as any).satisFiyati, (foundOdeme as any).alisFiyati);
        if (r > 0) return r;
      }
    }

    if (code === "USD" && altinList && altinList.length > 0) {
      for (const a of altinList) {
        const u1 = Number(a.usdKuru1);
        const u2 = Number(a.usdKuru2);
        if (isAlis && u1 > 1 && u1 < 500) return u1;
        if (!isAlis && u2 > 1 && u2 < 500) return u2;
        if (u1 > 1 && u1 < 500) return u1;
        if (u2 > 1 && u2 < 500) return u2;
      }
    }

    return 0;
  }, [kurMap, paraList, odemeUrunList, altinList, altinHasKuru, faturaTipi]);

  // B- Altın Ürün Barkodlama / C- Altın Ürün Düzeltme (AltinUrunTanimlamaPage) ile birebir aynı ürün verisi çözücü
  const resolveAltinUrunValues = useCallback((it: AltinUrunItem) => {
    const paddedNo = String(it.urunNo || "").padStart(3, "0");
    const barkod = (it.barkod || "").trim() || `${(it.grupKodu || "").trim()}${paddedNo}`;
    const urunAdi = (it.model || "").trim() || (it.ureticiFirma || "").trim() || "Altın Takı / Ziynet";
    const ayar = (it.ayar || "").trim() || "22";
    const itMiktar = parseDecimal(it.miktar) || 0;
    const rawMilyem = getMilyemFromAyar(ayar);
    const milyemRatio = rawMilyem > 1 ? rawMilyem / 1000 : (rawMilyem > 0 ? rawMilyem : 0.916);
    const calcHasNum = itMiktar > 0 ? itMiktar * milyemRatio : 0;
    const itHasGram = parseDecimal(it.hasGram) > 0 ? parseDecimal(it.hasGram) : calcHasNum;

    const mIscBirim = parseDecimal(it.maliyetIscilik);
    const mIscTutar = parseDecimal(it.maliyetIscilikTutari);
    const itIscilikBirim = it.maliyetIscilikBirim || (it as any).maliyetIscilikBirimi || "Gram";
    const isMIscGram = !itIscilikBirim || itIscilikBirim === "Gram";
    const effectiveMaliyetIscHas =
      mIscTutar > 0
        ? mIscTutar
        : mIscBirim > 0
          ? isMIscGram
            ? itMiktar > 0
              ? itMiktar * mIscBirim
              : mIscBirim
            : mIscBirim
          : 0;

    const sIscBirim = parseDecimal(it.satisIscilik);
    const sIscTutar = parseDecimal(it.satisIscilikTutari);
    const effectiveSatisIscHas =
      sIscTutar > 0
        ? sIscTutar
        : sIscBirim > 0
          ? isMIscGram
            ? itMiktar > 0
              ? itMiktar * sIscBirim
              : sIscBirim
            : sIscBirim
          : 0;

    const calcMaliyetTot = itHasGram + effectiveMaliyetIscHas;
    let mHasVal = parseDecimal(it.maliyet) > 0 ? parseDecimal(it.maliyet) : calcMaliyetTot;
    let sHasVal = parseDecimal(it.satisFiyati) > 0 ? parseDecimal(it.satisFiyati) : (calcMaliyetTot + effectiveSatisIscHas);

    if (mHasVal > 0 && sHasVal > 0 && Math.abs(mHasVal - sHasVal) < 0.0001) {
      if (calcMaliyetTot > 0 && Math.abs(calcMaliyetTot - sHasVal) >= 0.0001) {
        mHasVal = calcMaliyetTot;
      } else if (effectiveSatisIscHas > 0) {
        sHasVal = mHasVal + effectiveSatisIscHas;
      } else {
        const karOran = parseDecimal(it.satisKariYuzde) > 0 ? parseDecimal(it.satisKariYuzde) : 20;
        sHasVal = mHasVal * (1 + karOran / 100);
      }
    }

    const hasGram = sHasVal > 0 ? Number(sHasVal.toFixed(5)) : Number(itHasGram.toFixed(5));
    const rawPKod = (it.satisParaKodu || "").trim().toUpperCase();
    const paraKodu = rawPKod && rawPKod !== "HAS" ? rawPKod : "USD";
    const isTL = paraKodu === "TL" || paraKodu === "TRY" || paraKodu === "TRL";

    const liveParaKuru = isTL ? 1 : getParaKuru(paraKodu);
    const savedUsd1 = Number(it.usdKuru1) > 1 && Number(it.usdKuru1) < 500 ? Number(it.usdKuru1) : 0;
    const savedUsd2 = Number(it.usdKuru2) > 1 && Number(it.usdKuru2) < 500 ? Number(it.usdKuru2) : 0;
    const kur = isTL ? 1 : (liveParaKuru > 0 ? liveParaKuru : (savedUsd2 || savedUsd1 || 1));

    let birimFiyat = 0;
    if (parseDecimal(it.satisDoviz) > 0) {
      birimFiyat = Number(parseDecimal(it.satisDoviz).toFixed(2));
    } else if (sHasVal > 0) {
      const activeHas1 = parseDecimal(it.hasKuru1) > 0 ? parseDecimal(it.hasKuru1) : (getParaKuru("HAS", "alis") || Number(altinHasKuru) || 0);
      const activeParaAlis = isTL
        ? 1
        : paraKodu === "USD" && savedUsd1 > 0
          ? savedUsd1
          : (getParaKuru(paraKodu, "alis") || kur);
      if (activeHas1 > 0 && activeParaAlis > 0) {
        birimFiyat = Number(((sHasVal * activeHas1) / activeParaAlis).toFixed(2));
      } else {
        birimFiyat = Number(sHasVal.toFixed(2));
      }
    }

    return {
      altinUrunId: it.altinUrunId ?? null,
      barkod,
      urunAdi,
      ayar,
      miktar: itMiktar,
      birim: "Gram",
      gram: itMiktar,
      hasGram,
      birimFiyat,
      paraKodu,
      kur,
    };
  }, [getMilyemFromAyar, getParaKuru, altinHasKuru]);

  // D- Özel Ürün Barkodlama / E- Özel Ürün Düzeltme (OzelUrunTanimlamaPage) ile birebir aynı ürün verisi çözücü
  const resolveOzelUrunValues = useCallback((it: OzelUrunItem) => {
    const paddedNo = String(it.urunNo || "").padStart(3, "0");
    const barkod = (it.barkod || "").trim() || `${(it.grupKodu || "").trim()}${paddedNo}`;
    const urunAdi = (it.mamulTipi || "").trim() || (it.modelOzellik1 || "").trim() || "Özel Ürün";
    const ayar = (it.ayar || "").trim() || "14";

    let loadedMonturGram = parseDecimal(it.miktar) || 0;
    let loadedMonturHas = 0;
    let loadedMonturIscilik = 0;
    let loadedMonturIscilikBirim = "Gram";
    let loadedMonturIscilikPara = "USD";
    let loadedTaslar: any[] = [];

    if (it.modelOzellik2) {
      try {
        const extra = JSON.parse(it.modelOzellik2);
        if (extra.monturGram !== undefined && parseDecimal(extra.monturGram) > 0) {
          loadedMonturGram = parseDecimal(extra.monturGram);
        }
        if (extra.monturHas !== undefined && parseDecimal(extra.monturHas) > 0) {
          loadedMonturHas = parseDecimal(extra.monturHas);
        }
        if (extra.monturIscilik !== undefined) {
          loadedMonturIscilik = parseDecimal(extra.monturIscilik);
        }
        if (extra.monturIscilikBirim !== undefined) {
          loadedMonturIscilikBirim = String(extra.monturIscilikBirim);
        }
        if (extra.monturIscilikParaKodu !== undefined) {
          loadedMonturIscilikPara = String(extra.monturIscilikParaKodu).trim().toUpperCase() || "USD";
        }
        if (Array.isArray(extra.taslar) && extra.taslar.length > 0) {
          loadedTaslar = extra.taslar;
        }
      } catch {
        // fallback
      }
    }

    if (loadedTaslar.length === 0 && parseDecimal(it.tasTutar) > 0) {
      loadedTaslar = [
        {
          tutar: it.tasTutar,
          paraKodu: it.tasTutarBirimi || "USD",
        },
      ];
    }

    const rawMilyem = getMilyemFromAyar(ayar);
    const ayarMilyem = rawMilyem > 1 ? rawMilyem / 1000 : (rawMilyem > 0 ? rawMilyem : 0.916);
    const calcMonturHasNum = loadedMonturGram > 0 ? loadedMonturGram * ayarMilyem : 0;
    const hasGram = loadedMonturHas > 0
      ? Number(loadedMonturHas.toFixed(5))
      : (calcMonturHasNum > 0 ? Number(calcMonturHasNum.toFixed(5)) : 0);

    const rawMaliyet = parseDecimal(it.maliyet);
    const rawSatis = parseDecimal(it.satisFiyati);
    let effectiveMaliyet = rawMaliyet;
    let effectiveSatis = rawSatis;
    let effectiveKar = it.karYuzdesi !== undefined && it.karYuzdesi !== null ? parseDecimal(it.karYuzdesi) : 100;

    if (effectiveMaliyet > 0 && effectiveSatis > 0 && Math.abs(effectiveMaliyet - effectiveSatis) < 0.01) {
      if (effectiveKar > 0) {
        effectiveMaliyet = Number((effectiveSatis / (1 + effectiveKar / 100)).toFixed(2));
      } else {
        effectiveKar = 50;
        effectiveSatis = Number((effectiveMaliyet * 1.5).toFixed(2));
      }
    }

    const rawPKod = (it.satisParaKodu || "USD").trim().toUpperCase();
    const paraKodu = rawPKod && rawPKod !== "HAS" ? rawPKod : "USD";
    const maliyetParaKodu = (it.maliyetParaKodu || "USD").trim().toUpperCase();
    const isTL = paraKodu === "TL" || paraKodu === "TRY" || paraKodu === "TRL";
    const liveParaKuru = isTL ? 1 : getParaKuru(paraKodu);
    const kur = isTL ? 1 : (liveParaKuru > 0 ? liveParaKuru : 1);

    // OzelUrunTanimlamaPage recalculateAll ile birebir aynı hesaplama:
    const activeHas = getParaKuru("HAS", "alis") || Number(altinHasKuru) || 0;
    const activeUsd = getParaKuru("USD", "alis") || getParaKuru("USD") || 1;
    const activeEur = getParaKuru("EUR", "alis") || getParaKuru("EUR") || 0;

    const convertToUSD = (amount: number, fromPara: string): number => {
      if (!amount || amount <= 0) return 0;
      const p = (fromPara || "USD").trim().toUpperCase();
      if (p === "USD") return amount;
      const uRate = activeUsd > 0 ? activeUsd : 1;
      if (p === "TL" || p === "TRY") return uRate > 0 ? amount / uRate : amount;
      if (p === "EUR") return activeEur > 0 && uRate > 0 ? (amount * activeEur) / uRate : amount;
      if (p === "HAS") return activeHas > 0 && uRate > 0 ? (amount * activeHas) / uRate : amount;
      const pRate = getParaKuru(p, "alis") || getParaKuru(p);
      if (pRate > 0 && uRate > 0) return (amount * pRate) / uRate;
      return amount;
    };

    const convertFromUSD = (usdAmount: number, toPara: string): number => {
      if (!usdAmount || usdAmount <= 0) return 0;
      const p = (toPara || "USD").trim().toUpperCase();
      if (p === "USD") return usdAmount;
      const uRate = activeUsd > 0 ? activeUsd : 1;
      if (p === "TL" || p === "TRY") return usdAmount * uRate;
      if (p === "EUR") return activeEur > 0 ? (usdAmount * uRate) / activeEur : usdAmount;
      if (p === "HAS") return activeHas > 0 ? (usdAmount * uRate) / activeHas : usdAmount;
      const pRate = getParaKuru(p, "alis") || getParaKuru(p);
      if (pRate > 0) return (usdAmount * uRate) / pRate;
      return usdAmount;
    };

    const hasGramUsd = activeHas > 0 && activeUsd > 0 ? activeHas / activeUsd : 0;
    const monturAltinUSD = hasGram * hasGramUsd;
    const isGramBirim = loadedMonturIscilikBirim === "Gram";
    const rawMonturIscilikTutari = loadedMonturIscilik > 0
      ? (isGramBirim ? (loadedMonturGram > 0 ? loadedMonturGram * loadedMonturIscilik : loadedMonturIscilik) : loadedMonturIscilik)
      : 0;
    const monturIscilikUSD = convertToUSD(rawMonturIscilikTutari, loadedMonturIscilikPara || "USD");
    const toplamMonturUSD = monturAltinUSD + monturIscilikUSD;
    const targetMonturMaliyet = convertFromUSD(toplamMonturUSD, maliyetParaKodu);

    let toplamTasUSD = 0;
    loadedTaslar.forEach((t) => {
      const tTutar = parseDecimal(t?.tutar);
      if (tTutar > 0) {
        toplamTasUSD += convertToUSD(tTutar, t?.paraKodu || "USD");
      }
    });
    const targetTaslarMaliyet = convertFromUSD(toplamTasUSD, maliyetParaKodu);
    const calcToplamMaliyet = targetMonturMaliyet + targetTaslarMaliyet;

    // Özel ürünlerde kayıtlı satış fiyatı (USD/döviz) varsa doğrudan onu kullan; sadece yoksa maliyetten hesapla
    let birimFiyat = 0;
    if (rawSatis > 0) {
      birimFiyat = Number(rawSatis.toFixed(2));
    } else if (effectiveMaliyet > 0) {
      const effectiveKarY = effectiveKar >= 0 ? effectiveKar : 0;
      const calcSatisInMaliyetPara = effectiveMaliyet * (1 + effectiveKarY / 100);
      const calcSatisInTarget = maliyetParaKodu === paraKodu
        ? calcSatisInMaliyetPara
        : convertFromUSD(convertToUSD(calcSatisInMaliyetPara, maliyetParaKodu), paraKodu);
      birimFiyat = Number(calcSatisInTarget.toFixed(2));
    } else if (calcToplamMaliyet > 0) {
      const effectiveKarY = effectiveKar >= 0 ? effectiveKar : 0;
      const calcSatisInMaliyetPara = calcToplamMaliyet * (1 + effectiveKarY / 100);
      const calcSatisInTarget = maliyetParaKodu === paraKodu
        ? calcSatisInMaliyetPara
        : convertFromUSD(convertToUSD(calcSatisInMaliyetPara, maliyetParaKodu), paraKodu);
      if (calcSatisInTarget > 0) {
        birimFiyat = Number(calcSatisInTarget.toFixed(2));
      }
    }

    return {
      altinUrunId: null,
      barkod,
      urunAdi,
      ayar,
      miktar: loadedMonturGram,
      birim: "Gram",
      gram: loadedMonturGram,
      hasGram,
      birimFiyat,
      paraKodu,
      kur,
    };
  }, [getMilyemFromAyar, getParaKuru, altinHasKuru]);

  // Add Product to Cart with automatic focus on adet
  const addProductToCart = (product: {
    altinUrunId?: number | null;
    barkod: string;
    urunAdi: string;
    ayar?: string | null;
    miktar?: number;
    birim?: string;
    gram?: number;
    hasGram?: number;
    satisFiyati?: number;
    satisDoviz?: number | null;
    satisParaKodu?: string;
    kdvOrani?: number;
    isBarkodlu?: boolean;
  }) => {
    const isBarkodlu = Boolean(product.isBarkodlu ?? (product.altinUrunId || product.barkod));
    const rawPKod = (product.satisParaKodu || "").trim().toUpperCase();
    const paraKodu = isBarkodlu ? (rawPKod && rawPKod !== "HAS" ? rawPKod : "USD") : (rawPKod || "TL");
    const isTL = paraKodu === "TL" || paraKodu === "TRY" || paraKodu === "TRL";
    const autoKur = isTL ? 1 : (getParaKuru(paraKodu) || getKurForProduct({ kod: paraKodu, urunTipi: 0 }, faturaTipi === 0 ? 0 : 1) || 1);
    const isZD = !isBarkodlu && isKalemZiynetOrDoviz(product);
    const birimFiyat = Number(product.satisDoviz) > 0 ? Number(product.satisDoviz) : (Number(product.satisFiyati) || 0);
    const populated = recalculateLine({
      altinUrunId: product.altinUrunId ?? null,
      barkod: product.barkod,
      urunAdi: product.urunAdi || "Altın Ürün",
      ayar: product.ayar || "14K",
      adet: 1,
      miktar: isZD ? "" : (parseDecimal(product.miktar) > 0 ? parseDecimal(product.miktar) : (parseDecimal(product.gram) > 0 ? parseDecimal(product.gram) : 1)),
      birim: product.birim || (isZD ? "Adet" : "Gram"),
      gram: parseDecimal(product.gram) || parseDecimal(product.miktar) || 0,
      hasGram: parseDecimal(product.hasGram) || 0,
      birimFiyat,
      paraKodu,
      kur: autoKur,
      kdvOrani: 0,
      isBarkodlu,
    });

    setItems((prev) => {
      const emptyIdx = prev.findIndex(
        (r) => !r.barkod?.trim() && !r.urunAdi?.trim() && (!r.birimFiyat || Number(r.birimFiyat) === 0)
      );

      if (emptyIdx >= 0) {
        const next = [...prev];
        next[emptyIdx] = { ...populated, id: prev[emptyIdx].id };
        if (isBarkodlu && isCokluSatirIzinli) {
          if (emptyIdx === next.length - 1) {
            const newEmptyRow = createEmptyRow();
            next.push(newEmptyRow);
            setActiveRowIndex(next.length - 1);
            requestAnimationFrame(() => focusGridCell(newEmptyRow.id, "barkod", "select"));
          } else {
            const nextRowId = next[emptyIdx + 1].id;
            setActiveRowIndex(emptyIdx + 1);
            requestAnimationFrame(() => focusGridCell(nextRowId, "barkod", "select"));
          }
        } else {
          setActiveRowIndex(emptyIdx);
          requestAnimationFrame(() => focusGridCell(prev[emptyIdx].id, "adet", "select"));
        }
        return next;
      } else if (!isCokluSatirIzinli && prev.length >= 1) {
        const next = [...prev];
        next[0] = { ...populated, id: prev[0].id };
        setActiveRowIndex(0);
        requestAnimationFrame(() => focusGridCell(prev[0].id, "adet", "select"));
        return next;
      } else {
        const newRow = { ...populated, id: makeId() };
        const next = [...prev, newRow];
        if (isBarkodlu && isCokluSatirIzinli) {
          const newEmptyRow = createEmptyRow();
          next.push(newEmptyRow);
          setActiveRowIndex(next.length - 1);
          requestAnimationFrame(() => focusGridCell(newEmptyRow.id, "barkod", "select"));
        } else {
          setActiveRowIndex(next.length - 1);
          requestAnimationFrame(() => focusGridCell(newRow.id, "adet", "select"));
        }
        return next;
      }
    });
  };

  // Open Product Lookup Modal Helper
  const openProductLookup = (rowId: string, initialTerm?: string, forceModal?: boolean) => {
    const row = items.find((r) => r.id === rowId);
    const rawSearch = initialTerm !== undefined ? initialTerm.trim() : (String(row?.barkod || "")).trim();
    const isRowAlreadyPopulated = Boolean(
      (row?.urunAdi && String(row.urunAdi).trim() !== "") || row?.altinUrunId
    );
    const search = forceModal && isRowAlreadyPopulated ? "" : rawSearch;

    if (!forceModal && search && combinedLookupItems.length > 0) {
      const t = search.toLowerCase();
      const matches = combinedLookupItems.filter((it) => {
        if (it.tip === "para") {
          const p = it.item as UrunItem;
          return (p.kod || "").toLowerCase().includes(t) || (p.ad || "").toLowerCase().includes(t);
        }
        const raw = it.item as AltinUrunItem | OzelUrunItem;
        const paddedNo = String(raw.urunNo || "").padStart(3, "0");
        const barkod = (raw.barkod || `${raw.grupKodu || ""}${paddedNo}`).toLowerCase();
        const grupNo = `${raw.grupKodu || ""}-${paddedNo}`.toLowerCase();
        const model = ((it.tip === "altin" ? (raw as AltinUrunItem).model : (raw as OzelUrunItem).mamulTipi) || "").toLowerCase();
        const ayar = (raw.ayar || "").toLowerCase();
        const grupKodu = (raw.grupKodu || "").toLowerCase();
        return barkod.includes(t) || grupNo.includes(t) || model.includes(t) || ayar.includes(t) || grupKodu.includes(t);
      });
      if (matches.length === 1) {
        lastModalCallerRef.current = null;
        lastProductRowIdRef.current = null;
        activeProductRowIdRef.current = rowId;
        setActiveProductRowId(rowId);
        handleSelectFromProductLookup(matches[0]);
        return;
      }
    }
    lastModalCallerRef.current = "productLookup";
    lastProductRowIdRef.current = rowId;
    activeProductRowIdRef.current = rowId;
    setActiveProductRowId(rowId);
    setProductSearchTerm(search);
    setShowProductLookup(true);
    loadProductsForLookup();
    loadOdemeUrunler();
  };

  // Product Selection from Dürbün (LookupModal)
  type ProductLookupType = "altin" | "ozel" | "para";
  type ProductLookupEntry = { tip: ProductLookupType; item: AltinUrunItem | OzelUrunItem | UrunItem };

  const handleSelectFromProductLookup = async (
    item: ProductLookupEntry
  ) => {
    let barcode = "";
    let urunAdi = "";
    let ayar = "14K";
    let miktar = 1;
    let birim = "Adet";
    let gram = 0;
    let hasGram = 0;
    let birimFiyat = 0;
    let paraKodu = "USD";
    let itemKur: number | string = 1;
    let isBarkodlu = true;

    if (item.tip === "para") {
      const rawPara = item.item as UrunItem;
      isBarkodlu = false;
      barcode = rawPara.kod || "";
      urunAdi = rawPara.ad || rawPara.kod;
      ayar = rawPara.kod;
      const isZD = isZiynetRowOrProduct(rawPara, odemeUrunList) || isDovizRowOrProduct(rawPara, odemeUrunList);
      const isDoviz = isDovizRowOrProduct(rawPara, odemeUrunList);
      const isGramType = !isZD;
      birim = isGramType ? "Gram" : "Adet";
      miktar = isZD ? 1 : (Number(rawPara.gramaj) > 0 ? Number(rawPara.gramaj) : 1);
      gram = Number(rawPara.gramaj) || (isGramType ? 1 : 0);

      const rawMil = faturaTipi === 0
        ? (Number(rawPara.alisMilyem) || Number(rawPara.hasOrani) || 0)
        : (Number(rawPara.satisMilyem) || Number(rawPara.hasOrani) || 0);
      const effMil = rawMil > 1 ? (rawMil <= 100 ? rawMil / 100 : rawMil / 1000) : rawMil;
      hasGram = isDoviz
        ? 0
        : (effMil > 0 ? Number((((isZD && Number(rawPara.gramaj) > 0 ? Number(rawPara.gramaj) : miktar)) * effMil).toFixed(4)) : 0);

      const isTL = (rawPara.kod || "").toUpperCase() === "TL" || (rawPara.kod || "").toUpperCase() === "TRY";
      if (isTL) {
        itemKur = 1;
      } else {
        const k = getKurForProduct(rawPara, faturaTipi === 0 ? 0 : 1);
        itemKur = k > 0 ? k : 1;
      }
      paraKodu = "TL";
      birimFiyat = Number(rawPara.satisFiyati) || (Number(itemKur) > 0 ? Number(itemKur) : 0);
    } else if (item.tip === "altin") {
      const resolved = resolveAltinUrunValues(item.item as AltinUrunItem);
      isBarkodlu = true;
      barcode = resolved.barkod;
      urunAdi = resolved.urunAdi;
      ayar = resolved.ayar;
      miktar = resolved.miktar;
      gram = resolved.gram;
      birim = resolved.birim;
      hasGram = resolved.hasGram;
      paraKodu = resolved.paraKodu;
      itemKur = resolved.kur;
      birimFiyat = resolved.birimFiyat;
    } else {
      const resolved = resolveOzelUrunValues(item.item as OzelUrunItem);
      isBarkodlu = true;
      barcode = resolved.barkod;
      urunAdi = resolved.urunAdi;
      ayar = resolved.ayar;
      miktar = resolved.miktar;
      gram = resolved.gram;
      birim = resolved.birim;
      hasGram = resolved.hasGram;
      paraKodu = resolved.paraKodu;
      itemKur = resolved.kur;
      birimFiyat = resolved.birimFiyat;
    }

    const targetRowId = activeProductRowIdRef.current || activeProductRowId || lastProductRowIdRef.current;

    setItems((prev) => {
      let targetIdx = -1;
      if (targetRowId) {
        targetIdx = prev.findIndex((r) => r.id === targetRowId);
      }
      if (targetIdx === -1 && typeof activeRowIndex === "number" && activeRowIndex >= 0 && activeRowIndex < prev.length) {
        targetIdx = activeRowIndex;
      }
      if (targetIdx === -1) {
        targetIdx = prev.findIndex(
          (r) => !r.barkod?.trim() && !r.urunAdi?.trim() && (!r.birimFiyat || Number(r.birimFiyat) === 0)
        );
      }
      if (targetIdx === -1) {
        targetIdx = prev.length > 0 ? prev.length - 1 : 0;
      }

      const isZD = !isBarkodlu && isKalemZiynetOrDoviz({
        urunAdi,
        barkod: barcode,
        ayar,
        urunTipi: item.tip === "para" ? (item.item as UrunItem).urunTipi : undefined,
        isBarkodlu,
      });

      const existingRow = prev[targetIdx] || createEmptyRow();
      const populated = recalculateLine({
        ...existingRow,
        altinUrunId: item.tip === "para" ? null : ((item.item as any).altinUrunId ?? null),
        barkod: barcode,
        urunAdi,
        ayar,
        adet: 1,
        miktar: isZD ? "" : (miktar > 0 ? miktar : 1),
        birim,
        gram,
        hasGram,
        birimFiyat,
        paraKodu,
        kur: itemKur,
        kdvOrani: 0,
        urunTipi: item.tip === "para" ? (item.item as UrunItem).urunTipi : undefined,
        isBarkodlu,
      });

      const next = prev.length > 0 ? [...prev] : [existingRow];
      next[targetIdx] = { ...populated, id: existingRow.id };

      // Altın veya Özel ürün seçildiyse yeni satır açıp yeni satıra odaklan; Para/Sarraf seçildiyse aynı satırda Adet alanına odaklan
      if ((item.tip === "altin" || item.tip === "ozel") && isCokluSatirIzinli) {
        if (targetIdx < next.length - 1 && isRowEmpty(next[targetIdx + 1])) {
          const nextRowId = next[targetIdx + 1].id;
          setActiveRowIndex(targetIdx + 1);
          requestAnimationFrame(() => {
            requestAnimationFrame(() => focusGridCell(nextRowId, "barkod", "select"));
          });
          setTimeout(() => focusGridCell(nextRowId, "barkod", "select"), 50);
        } else {
          const newRow = createEmptyRow();
          next.push(newRow);
          const newIdx = next.length - 1;
          setActiveRowIndex(newIdx);
          requestAnimationFrame(() => {
            requestAnimationFrame(() => focusGridCell(newRow.id, "barkod", "select"));
          });
          setTimeout(() => focusGridCell(newRow.id, "barkod", "select"), 50);
        }
      } else {
        setActiveRowIndex(targetIdx);
        requestAnimationFrame(() => {
          requestAnimationFrame(() => focusGridCell(existingRow.id, "adet", "select"));
        });
        setTimeout(() => focusGridCell(existingRow.id, "adet", "select"), 50);
      }
      return next;
    });

    setShowProductLookup(false);
    setActiveProductRowId(null);
    activeProductRowIdRef.current = null;
    lastProductRowIdRef.current = null;
    setProductSearchTerm("");
  };

  // Merchandise para/döviz/sarrafiye listesi (TL / Nakit para ve banka/pos ödeme araçları hariç)
  const paraMerchandiseList = (odemeUrunList || []).filter(
    (u) =>
      u.kod &&
      !["TL", "TRY", "TRL", "TÜRK LİRASI", "TURK LIRASI", "POS", "HAVALE", "EFT", "KREDİ KARTI", "KREDI KARTI"].includes(
        u.kod.toUpperCase().trim()
      )
  );

  // Combined Lookup Items for Product Search Modal (Barkodlu Altın, Özel Ürün ve Barkodsuz Para/Döviz/Sarrafiye)
  const combinedLookupItems: ProductLookupEntry[] = [
    ...altinList.map((it) => ({ tip: "altin" as const, item: it })),
    ...ozelList.map((it) => ({ tip: "ozel" as const, item: it })),
    ...paraMerchandiseList.map((it) => ({ tip: "para" as const, item: it })),
  ];

  const productLookupColumns: LookupColumn<ProductLookupEntry>[] = [
    {
      header: "Tip",
      width: "85px",
      align: "center",
      render: (it) => (
        <Badge
          bg={it.tip === "altin" ? "warning" : it.tip === "ozel" ? "info" : "success"}
          className="text-dark fw-bold"
        >
          {it.tip === "altin" ? "Altın" : it.tip === "ozel" ? "Özel" : "Para/Sarraf"}
        </Badge>
      ),
    },
    {
      header: "Barkod / Kod",
      width: "125px",
      render: (it) => {
        if (it.tip === "para") {
          return (
            <span className="font-monospace fw-bold text-success">
              {(it.item as UrunItem).kod || "-"}
            </span>
          );
        }
        return (
          <span className="font-monospace fw-bold text-primary">
            {(it.item as AltinUrunItem | OzelUrunItem).barkod || "-"}
          </span>
        );
      },
    },
    {
      header: "Açıklama / Model / Tanım",
      render: (it) => {
        if (it.tip === "para") {
          const p = it.item as UrunItem;
          return p.ad || p.kod || "-";
        }
        return (
          (it.tip === "altin"
            ? (it.item as AltinUrunItem).model
            : (it.item as OzelUrunItem).mamulTipi) || "-"
        );
      },
    },
    {
      header: "Ayar",
      width: "85px",
      align: "center",
      render: (it) => {
        if (it.tip === "para") {
          const p = it.item as UrunItem;
          return (
            <Badge bg="light" text="dark" className="border">
              {p.hasOrani ? `${p.hasOrani} Has` : p.kod}
            </Badge>
          );
        }
        return <Badge bg="light" text="dark" className="border">{(it.item as any).ayar || "-"}</Badge>;
      },
    },
    {
      header: "Gram / Miktar",
      width: "100px",
      align: "right",
      render: (it) => {
        if (it.tip === "para") {
          const p = it.item as UrunItem;
          return (
            <span className="font-monospace">
              {Number(p.gramaj) > 0
                ? `${Number(p.gramaj).toFixed(2)} gr`
                : (p.urunTipi === 0 ? "1.00 gr" : "1 Adet")}
            </span>
          );
        }
        const m = it.tip === "altin"
          ? resolveAltinUrunValues(it.item as AltinUrunItem).miktar
          : resolveOzelUrunValues(it.item as OzelUrunItem).miktar;
        return (
          <span className="font-monospace">
            {m > 0 ? m : "-"}
          </span>
        );
      },
    },
    {
      header: "Has",
      width: "95px",
      align: "right",
      render: (it) => {
        if (it.tip === "para") {
          return <span className="text-muted font-monospace">-</span>;
        }
        const h = it.tip === "altin"
          ? resolveAltinUrunValues(it.item as AltinUrunItem).hasGram
          : resolveOzelUrunValues(it.item as OzelUrunItem).hasGram;
        return (
          <span className="font-monospace">
            {h > 0 ? h.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : "-"}
          </span>
        );
      },
    },
    {
      header: "Fiyat",
      width: "115px",
      align: "right",
      render: (it) => {
        let price = 0;
        let sym = "₺";
        if (it.tip === "para") {
          const p = it.item as UrunItem;
          const kur = getKurForProduct(p, faturaTipi === 0 ? 0 : 1);
          price = Number(p.satisFiyati) || (kur > 0 ? kur : 0);
          sym = "₺";
        } else if (it.tip === "altin") {
          const resAltin = resolveAltinUrunValues(it.item as AltinUrunItem);
          price = resAltin.birimFiyat;
          sym = resAltin.paraKodu;
        } else {
          const resOzel = resolveOzelUrunValues(it.item as OzelUrunItem);
          price = resOzel.birimFiyat;
          sym = resOzel.paraKodu;
        }
        return (
          <strong className="text-success font-monospace">
            {price > 0 ? `${price.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ${sym}` : "-"}
          </strong>
        );
      },
    },
  ];

  // Valid non-empty items
  const validItems = items.filter(
    (i) => (i.barkod && i.barkod.trim()) || (i.urunAdi && i.urunAdi.trim()) || Number(i.birimFiyat) > 0
  );

  // Grand totals calculation
  const totalQuantity = validItems.reduce((acc, i) => {
    const isZD = isKalemZiynetOrDoviz(i);
    const q = isZD ? (parseDecimal(i.adet) || 0) : (parseDecimal(i.miktar) || 0);
    return acc + q;
  }, 0);
  const totalGrams = validItems.reduce((acc, i) => acc + (Number(i.gram) || 0), 0);
  const totalHasGrams = validItems.reduce((acc, i) => acc + (Number(i.hasGram) || 0), 0);
  const araToplam = validItems.reduce((acc, i) => acc + (Number(i.tutar) || 0), 0);
  const toplamKdv = validItems.reduce((acc, i) => acc + (Number(i.kdvTutari) || 0), 0);
  const brutToplam = araToplam + toplamKdv;

  // Selected iskonto calculation & limits
  const selectedIskonto =
    iskontolar.find((x) => x.iskontoId === selectedIskontoId) ||
    (iskontoKodu.trim()
      ? iskontolar.find(
        (x) =>
          (x.kod && x.kod.toLowerCase() === iskontoKodu.trim().toLowerCase()) ||
          (x.tanim && x.tanim.toLowerCase() === iskontoKodu.trim().toLowerCase())
      )
      : null) ||
    null;

  let calculatedIskontoTutari = 0;
  let calculatedIskontoOrani = 0;

  if (selectedIskonto) {
    const minReq = Number(selectedIskonto.minTutar) || 0;
    if (minReq <= 0 || brutToplam >= minReq) {
      if (selectedIskonto.iskontoTipi === 1) {
        // Yüzde (%)
        const oranVal = Number(selectedIskonto.oran) || 0;
        calculatedIskontoOrani = oranVal;
        calculatedIskontoTutari = Math.round(((brutToplam * oranVal) / 100) * 100) / 100;
      } else if (selectedIskonto.iskontoTipi === 2) {
        // Sabit Tutar (TL)
        const tutarVal = Number(selectedIskonto.tutar) || 0;
        calculatedIskontoTutari = Math.min(brutToplam, tutarVal);
        calculatedIskontoOrani = brutToplam > 0 ? Math.round((calculatedIskontoTutari / brutToplam) * 10000) / 100 : 0;
      } else if (selectedIskonto.iskontoTipi === 3) {
        // Has Gram
        const hasVal = Number(selectedIskonto.hasTutar) || 0;
        const hasKur = Number(altinHasKuru) || 0;
        const tutarVal = Math.round(hasVal * hasKur * 100) / 100;
        calculatedIskontoTutari = Math.min(brutToplam, tutarVal);
        calculatedIskontoOrani = brutToplam > 0 ? Math.round((calculatedIskontoTutari / brutToplam) * 10000) / 100 : 0;
      } else {
        // Serbest / Diğer
        calculatedIskontoTutari = Number(iskontoTutari) || 0;
        calculatedIskontoOrani =
          Number(iskontoOrani) ||
          (brutToplam > 0 ? Math.round((calculatedIskontoTutari / brutToplam) * 10000) / 100 : 0);
      }

      // Max Iskonto Tutari Cap Check
      const maxCap = Number(selectedIskonto.maxIskontoTutari) || 0;
      if (maxCap > 0 && calculatedIskontoTutari > maxCap) {
        calculatedIskontoTutari = maxCap;
      }
    }
  } else if (iskontoTutari > 0 || iskontoOrani > 0) {
    // Serbest / manual entry or loaded from existing invoice
    if (iskontoOrani > 0) {
      calculatedIskontoOrani = Number(iskontoOrani);
      calculatedIskontoTutari = Math.round(((brutToplam * iskontoOrani) / 100) * 100) / 100;
    } else {
      calculatedIskontoTutari = Math.min(brutToplam, Number(iskontoTutari) || 0);
      calculatedIskontoOrani =
        brutToplam > 0 ? Math.round((calculatedIskontoTutari / brutToplam) * 10000) / 100 : 0;
    }
  }

  const genelToplam = Math.max(0, Math.round((brutToplam - calculatedIskontoTutari) * 100) / 100);

  const totalOdemeAdet = (odemeRows || []).reduce((s, r) => s + (r ? (parseDecimal(r.adet) || 0) : 0), 0);
  const totalOdemeMiktar = (odemeRows || []).reduce((s, r) => {
    if (!r) return s;
    const isMetal = isAltinOrGumusRow(r, odemeUrunList);
    if (!isMetal) return s;
    return s + (parseDecimal(r.miktar) || 0);
  }, 0);
  const totalOdemeHas = (odemeRows || []).reduce((s, r) => s + (r ? (parseDecimal(r.hasGram) || 0) : 0), 0);
  const totalOdemeTutar = (odemeRows || []).reduce((s, r) => s + (r ? (parseDecimal(r.tutar) || 0) : 0), 0);

  const alisHas = useMemo(() => {
    if (totalHasGrams > 0) return totalHasGrams;
    const goldKur = Number(altinHasKuru) || 0;
    if (genelToplam > 0 && goldKur > 0) {
      return parseFloat((genelToplam / goldKur).toFixed(4));
    }
    return 0;
  }, [totalHasGrams, genelToplam, altinHasKuru]);

  const farkTL = genelToplam - totalOdemeTutar;

  const odemeHas = useMemo(() => {
    const explicitOdemeHas = (odemeRows || []).reduce((s, r) => s + (r ? (parseDecimal(r.hasGram) || 0) : 0), 0);
    if (explicitOdemeHas > 0 && Math.abs(totalOdemeTutar) < 0.01) {
      return explicitOdemeHas;
    }
    if (genelToplam > 0 && alisHas > 0) {
      if (Math.abs(farkTL) < 0.01) {
        return alisHas;
      }
      const ratio = totalOdemeTutar / genelToplam;
      return parseFloat((alisHas * ratio).toFixed(4));
    }
    if (explicitOdemeHas > 0) return explicitOdemeHas;
    const goldKur = Number(altinHasKuru) || 0;
    if (totalOdemeTutar > 0 && goldKur > 0) {
      return parseFloat((totalOdemeTutar / goldKur).toFixed(4));
    }
    return 0;
  }, [odemeRows, genelToplam, alisHas, farkTL, totalOdemeTutar, altinHasKuru]);

  const farkHas = useMemo(() => {
    if (Math.abs(farkTL) < 0.01) {
      return 0;
    }
    const diff = alisHas - odemeHas;
    if (Math.abs(diff) < 0.0001) return 0;
    return parseFloat(diff.toFixed(4));
  }, [farkTL, alisHas, odemeHas]);

  const masakStatus = useMemo(() => {
    const compDef = companyDefinitionsRef.current || companyDefinitions || CompanyService.cachedDefinitions;
    const tlLimit = Number(compDef?.TL_VERGI_SINIRI) > 0 ? Number(compDef.TL_VERGI_SINIRI) : 100000;
    const dovizLimit = Number(compDef?.DOVIZ_VERGI_SINIRI) > 0 ? Number(compDef.DOVIZ_VERGI_SINIRI) : 5000;
    const dovizParaId = compDef?.DOVIZ_VERGI_SINIRI_PARA_ID ? Number(compDef.DOVIZ_VERGI_SINIRI_PARA_ID) : 2;
    const limitPara =
      paraList.find((p) => Number(p.id) === dovizParaId) ||
      paraList.find((p) => p.kod?.toUpperCase() === (dovizParaId === 3 ? "EUR" : "USD")) ||
      paraList.find((p) => p.kod?.toUpperCase() === "USD");
    const limitParaKodu = (limitPara?.kod || (dovizParaId === 3 ? "EUR" : "USD")).toUpperCase().trim();

    const altinLimit = Number(compDef?.ALTIN_VERGI_SINIRI) > 0 ? Number(compDef.ALTIN_VERGI_SINIRI) : 5000;
    const altinParaId = compDef?.ALTIN_VERGI_SINIRI_PARA_ID ? Number(compDef.ALTIN_VERGI_SINIRI_PARA_ID) : 2;
    const altinPara =
      paraList.find((p) => Number(p.id) === altinParaId) ||
      paraList.find((p) => p.kod?.toUpperCase() === "USD") ||
      paraList.find((p) => p.kod?.toUpperCase() === "22");
    const altinParaKodu = (altinPara?.kod || "USD").toUpperCase().trim();

    const fallback = {
      isExceeded: false,
      type: null as null | "altin" | "doviz" | "tl",
      limitLabel: `TL: ${tlLimit.toLocaleString("tr-TR")} ₺ | Döviz: ${dovizLimit.toLocaleString("tr-TR")} ${limitParaKodu} | Altın: ${altinLimit.toLocaleString("tr-TR")} ${altinParaKodu}`,
      limitTitle: "MASAK Yasal Bildirim Sınırı Uyarısı",
    };

    const usdRate = (() => {
      const kurItem = kurMap.get("USD") || kurMap.get("2");
      const r = Number(kurItem?.efektifAlis || kurItem?.dovizAlis || kurItem?.alisFiyati) || 0;
      return r > 0 ? r : 35;
    })();

    const activeLimitParaRate = (() => {
      const kurItem = kurMap.get(limitParaKodu) || kurMap.get(String(dovizParaId));
      const r = Number(kurItem?.efektifAlis || kurItem?.dovizAlis || kurItem?.alisFiyati) || 0;
      return r > 0 ? r : (limitParaKodu === "USD" ? usdRate : 38);
    })();

    const activeAltinParaRate = (() => {
      if (altinParaKodu === "TL" || altinParaKodu === "TRY") return 1;
      const kurItem = kurMap.get(altinParaKodu) || (altinParaId ? kurMap.get(String(altinParaId)) : null);
      const directRate = Number(kurItem?.efektifAlis || kurItem?.dovizAlis || kurItem?.alisFiyati) || 0;
      if (directRate > 0) return directRate;
      if (altinParaKodu === "USD" || altinParaKodu === "$") return usdRate;
      if (altinParaKodu === "EUR" || altinParaKodu === "€") return (activeLimitParaRate > 0 && limitParaKodu === "EUR" ? activeLimitParaRate : 38);
      const hasRate = Number(altinHasKuru) || 3200;
      const hasRatio = (altinPara as any)?.hasOrani ? Number((altinPara as any).hasOrani) : (altinParaKodu === "22" ? 0.916 : (altinParaKodu === "14" ? 0.585 : (altinParaKodu === "18" ? 0.75 : 1)));
      return hasRate * hasRatio;
    })();

    const isGoldItem = (paraId?: number | null, kod?: string, ad?: string, uTipi?: number | null, isOdeme?: boolean) => {
      const upperKod = (kod || "").toUpperCase().trim();
      const upperAd = (ad || "").toUpperCase().trim();
      // Döviz birimleri kesinlikle altın sayılmaz
      if (["USD", "EUR", "GBP", "CHF", "CAD", "AUD", "JPY", "SAR", "AED", "RUB", "KWD", "$", "€", "£"].includes(upperKod)) {
        return false;
      }
      if (isTlItem(kod)) return false;
      if (altinParaId && paraId && Number(paraId) === Number(altinParaId)) return true;
      if (uTipi === 1 || uTipi === 2 || uTipi === 3) return true;
      // Satış sepetindeki perakende kuyum ürünleri (döviz veya TL olmayanlar) altındır
      if (!isOdeme) return true;

      const matched = odemeUrunList.find((x) => (paraId && Number(x.id) === Number(paraId)) || (x.kod && kod && x.kod.toUpperCase().trim() === upperKod));
      if (matched && (matched.urunTipi === 1 || matched.urunTipi === 2 || matched.urunTipi === 3)) return true;
      const matchedPara = paraList.find((x) => (paraId && Number(x.id) === Number(paraId)) || (x.kod && kod && x.kod.toUpperCase().trim() === upperKod));
      if (matchedPara && (matchedPara.urunTipi === 1 || matchedPara.urunTipi === 2 || matchedPara.urunTipi === 3 || ["HAS", "22", "14", "18", "24", "GA", "ATA", "CEYREK", "YARIM", "TAM", "GREMSE", "ZIYNET"].includes((matchedPara.kod || "").toUpperCase().trim()))) return true;
      return (
        ["HAS", "GA", "ATA", "CEYREK", "YARIM", "TAM", "GREMSE", "ZIYNET", "22", "14", "18", "24", "22AYAR", "14AYAR", "18AYAR", "24AYAR"].includes(upperKod) ||
        upperKod.includes("ALTIN") || upperKod.includes("GUMUS") || upperKod.endsWith("AYAR") ||
        upperAd.includes("ALTIN") || upperAd.includes("AYAR") || upperAd.includes("ZIYNET") || upperAd.includes("BİLEZİK") || upperAd.includes("BILEZIK") || upperAd.includes("ÇEYREK") || upperAd.includes("CEYREK") || upperAd.includes("YARIM") || upperAd.includes("ATA") || upperAd.includes("HAS") || upperAd.includes("GÜMÜŞ") || upperAd.includes("GUMUS")
      );
    };

    const isTlItem = (kod?: string) => {
      const upper = (kod || "").toUpperCase().trim();
      return upper === "TL" || upper === "TRY" || upper === "TRL" || upper === "POS" || upper === "HAVALE" || upper === "";
    };

    const rawItems: {
      paraId?: number | null;
      kod: string;
      ad: string;
      uTipi?: number;
      miktar: number;
      kur: number;
      tutar: number;
      hasGram: number;
      isOdeme: boolean;
    }[] = [];

    validItems.forEach((i: any) => {
      const kod = (i.barkod || "").trim().toUpperCase();
      const ad = (i.urunAdi || "").trim();
      const m = parseDecimal(i.miktar);
      const a = parseDecimal(i.adet);
      const g = parseDecimal(i.gram);
      const h = parseDecimal(i.hasGram);
      const k = parseDecimal(i.birimFiyat);
      const t = parseDecimal(i.tutar);
      const qty = m > 0 ? m : (g > 0 ? g : (h > 0 ? h : a));
      if ((kod !== "" || ad !== "") && (qty > 0 || t > 0)) {
        rawItems.push({
          paraId: (i as any).urunId || (i as any).paraId,
          kod,
          ad,
          uTipi: (i as any).urunTipi !== undefined ? (i as any).urunTipi : (i.altinUrunId || i.ayar || g > 0 || h > 0 ? 1 : undefined),
          miktar: qty,
          kur: k,
          tutar: t > 0 ? t : (qty * (k > 0 ? k : 1)),
          hasGram: h,
          isOdeme: false,
        });
      }
    });

    (odemeRows || []).forEach((o) => {
      if (!o) return;
      const kod = (o.paraKodu || "").trim().toUpperCase();
      const ad = (o.paraAdi || "").trim();
      const m = parseDecimal(o.miktar);
      const a = parseDecimal(o.adet);
      const h = parseDecimal(o.hasGram);
      const k = parseDecimal(o.kur);
      const t = parseDecimal(o.tutar);
      const qty = m > 0 ? m : (h > 0 ? h : a);
      if ((kod !== "" || ad !== "" || (o.paraId && o.paraId > 0)) && (qty > 0 || t > 0)) {
        rawItems.push({
          paraId: o.paraId,
          kod,
          ad,
          uTipi: o.urunTipi,
          miktar: qty,
          kur: k,
          tutar: t > 0 ? t : (qty * (k > 0 ? k : 1)),
          hasGram: h,
          isOdeme: true,
        });
      }
    });

    if (rawItems.length === 0) {
      if (Math.max(Math.abs(genelToplam), Math.abs(totalOdemeTutar)) >= tlLimit) {
        return {
          isExceeded: true,
          type: "tl" as const,
          limitLabel: `TL Vergi Sınırını (${tlLimit.toLocaleString("tr-TR")} ₺)`,
          limitTitle: "MASAK TL Bildirim Sınırı Uyarısı",
        };
      }
      return fallback;
    }

    let totalDovizEquivalent = 0;
    let hasDovizLimitDirect = false;
    let hasDoviz = false;

    let totalGoldTl = 0;
    let totalGoldGram = 0;
    let hasGold = false;

    let totalTlAmount = 0;

    rawItems.forEach((item) => {
      const m = item.miktar;
      const k = item.kur;
      const t = item.tutar;
      const kod = item.kod;
      const ad = item.ad;
      const paraId = item.paraId;
      const uTipi = item.uTipi;
      const isOdeme = item.isOdeme;

      if (isGoldItem(paraId, kod, ad, uTipi, isOdeme)) {
        hasGold = true;
        const lineTl = t > 0 ? t : m * (k > 0 ? k : (activeAltinParaRate > 0 ? activeAltinParaRate : 3000));
        totalGoldTl += lineTl;
        totalGoldGram += (item.hasGram > 0 ? item.hasGram : m);
      } else if (!isTlItem(kod)) {
        // Döviz satırı (USD, EUR, GBP, vb.)
        hasDoviz = true;
        const isTargetLimitCurrency =
          kod === limitParaKodu ||
          (dovizParaId && Number(paraId) === Number(dovizParaId)) ||
          (limitParaKodu === "USD" && (kod === "$" || kod === "USD" || kod.includes("DOLAR") || ad.toUpperCase().includes("DOLAR"))) ||
          (limitParaKodu === "EUR" && (kod === "€" || kod === "EUR" || kod.includes("EURO") || ad.toUpperCase().includes("EURO")));

        if (isTargetLimitCurrency) {
          totalDovizEquivalent += m;
          if (m >= dovizLimit) hasDovizLimitDirect = true;
        } else {
          const lineTl = t > 0 ? t : m * (k > 0 ? k : 1);
          const activeRate = activeLimitParaRate > 0 ? activeLimitParaRate : usdRate;
          const eq = activeRate > 0 ? lineTl / activeRate : m;
          totalDovizEquivalent += eq;
          if (eq >= dovizLimit) hasDovizLimitDirect = true;
        }
      } else {
        // TL satırı veya ödemesi
        const lineTl = t > 0 ? t : m;
        totalTlAmount += lineTl;
      }
    });

    // 1) Altın kontrolü:
    // Firma Tanımları Limit sekmesindeki Altın Vergi Sınırı (örn. 5.000) ve Altın Sınır Para (örn. USD, 22 Ayar vb.) baz alınır.
    // Altın Sınır Para ne seçilmişse o para biriminin kuruna göre sınır hesaplanır (Miktar * Kur).
    const altinLimitInTl = altinLimit * (activeAltinParaRate > 0 ? activeAltinParaRate : 1);
    const altinValInPara = activeAltinParaRate > 0 ? totalGoldTl / activeAltinParaRate : totalGoldTl;
    const isAltinExceeded = hasGold && (totalGoldTl >= altinLimitInTl || altinValInPara >= altinLimit);

    // 2) Döviz kontrolü:
    const isDovizExceeded = hasDoviz && (hasDovizLimitDirect || totalDovizEquivalent >= dovizLimit);

    // 3) TL kontrolü: Saf TL işlemi (altın ve döviz harici saf TL tutarı) TL Vergi Sınırını aştığında tetiklenir
    // Altın veya döviz içeren işlemlerde genel tutar TL sınırına sokulmaz!
    const isPureTl = !hasGold && !hasDoviz;
    const isTlExceeded = (isPureTl ? Math.max(Math.abs(genelToplam), Math.abs(totalOdemeTutar)) >= tlLimit : false) || totalTlAmount >= tlLimit;

    if (isAltinExceeded) {
      return {
        isExceeded: true,
        type: "altin" as const,
        limitLabel: `Altın Vergi Sınırını (${altinLimit.toLocaleString("tr-TR")} ${altinParaKodu})`,
        limitTitle: "MASAK Altın Bildirim Sınırı Uyarısı",
      };
    }
    if (isDovizExceeded) {
      return {
        isExceeded: true,
        type: "doviz" as const,
        limitLabel: `Döviz Vergi Sınırını (${dovizLimit.toLocaleString("tr-TR")} ${limitParaKodu})`,
        limitTitle: "MASAK Döviz Bildirim Sınırı Uyarısı",
      };
    }
    if (isTlExceeded) {
      return {
        isExceeded: true,
        type: "tl" as const,
        limitLabel: `TL Vergi Sınırını (${tlLimit.toLocaleString("tr-TR")} ₺)`,
        limitTitle: "MASAK TL Bildirim Sınırı Uyarısı",
      };
    }

    return fallback;
  }, [
    isMasakKontroluVar,
    companyDefinitions,
    selectedStatistic,
    statisticList,
    istatistikId,
    istatistikKodu,
    faturaTipi,
    getDefaultStatistic,
    validItems,
    odemeRows,
    genelToplam,
    totalOdemeTutar,
    altinHasKuru,
    odemeUrunList,
    kurMap,
    paraList,
  ]);

  const isMasakLimitExceeded = masakStatus.isExceeded;
  const masakLimitLabel = masakStatus.limitLabel;
  const masakLimitTitle = masakStatus.limitTitle;

  // Dinamik sütun genişlikleri
  const odemeAdetColWidth = useMemo(() => {
    let maxLen = 4;
    for (const r of odemeRows) {
      const valStr = (r.adet != null ? String(r.adet) : "").trim();
      if (valStr.length > maxLen) {
        maxLen = valStr.length;
      }
    }
    const totalStr = totalOdemeAdet > 0 ? String(totalOdemeAdet) : "";
    if (totalStr.length > maxLen) {
      maxLen = totalStr.length;
    }
    return Math.max(55, Math.ceil(maxLen * 9.5 + 24));
  }, [odemeRows, totalOdemeAdet]);

  const odemeMiktarColWidth = useMemo(() => {
    let maxLen = 6;
    for (const r of odemeRows) {
      const valStr = (r.miktar != null ? String(r.miktar) : "").trim();
      const fmtStr = formatMiktar(r.miktar) || "";
      const len = Math.max(valStr.length, fmtStr.length);
      if (len > maxLen) {
        maxLen = len;
      }
    }
    return Math.max(75, Math.ceil(maxLen * 9.5 + 24));
  }, [odemeRows]);

  const linesMiktarColWidth = useMemo(() => {
    let maxLen = 6;
    for (const r of items) {
      const valStr = (r.miktar != null ? String(r.miktar) : "").trim();
      const fmtStr = formatMiktar(r.miktar) || "";
      const len = Math.max(valStr.length, fmtStr.length);
      if (len > maxLen) {
        maxLen = len;
      }
    }
    return Math.max(75, Math.ceil(maxLen * 9.5 + 24));
  }, [items]);

  // ─── Kalemler & Ödeme Tablosu Kolon Görünürlükleri (Kullanıcı Bazlı, Otomatik / Manuel) ───
  const PERAKENDE_KALEM_COL_KEY = `perakende_fis_grid_cols_${user?.id || "default"}`;
  const PERAKENDE_ODEME_COL_KEY = `perakende_fis_odeme_cols_${user?.id || "default"}`;

  const defaultKalemColVisibility = useMemo(() => ({
    urunAdi: true,
    ayar: true,
    adet: true,
    miktar: true,
    hasGram: true,
    fiyat: true,
    para: true,
    kur: true,
    tutar: true,
  }), []);

  const activeKalemGridCols = useMemo<Record<keyof typeof defaultKalemColVisibility, boolean>>(() => {
    let hasAyar = false;
    let hasAdet = userDovizZiynetGirisSekli === 0;
    let hasMiktar = userDovizZiynetGirisSekli === 1;
    let hasHas = false;
    let hasPara = false;
    let hasKur = false;

    for (const item of items) {
      if (!item) continue;
      const isBarkodlu = Boolean(
        item.isBarkodlu ||
        item.altinUrunId ||
        (item.barkod && String(item.barkod).trim() && item.urunTipi === undefined)
      );
      const isZD = !isBarkodlu && isKalemZiynetOrDoviz(item);
      const pk = (item.paraKodu || "").trim().toUpperCase();
      const isNonTlPara = Boolean(pk && pk !== "TL" && pk !== "TRY" && pk !== "TRL");

      if (isBarkodlu || !isZD || (item.ayar && String(item.ayar).trim() !== "")) hasAyar = true;
      if (isBarkodlu || parseDecimal(item.adet) > 0) hasAdet = true;
      if (!isZD || parseDecimal(item.miktar) > 0) hasMiktar = true;
      if (isBarkodlu || !isZD || parseDecimal(item.hasGram) > 0) hasHas = true;
      if (isBarkodlu || isNonTlPara) {
        hasPara = true;
        hasKur = true;
      }
      if (parseDecimal(item.kur) > 0 && parseDecimal(item.kur) !== 1) hasKur = true;
    }

    return {
      urunAdi: true,
      ayar: hasAyar,
      adet: hasAdet,
      miktar: hasMiktar,
      hasGram: hasHas,
      fiyat: true,
      para: hasPara,
      kur: hasKur,
      tutar: true,
    };
  }, [items, userDovizZiynetGirisSekli]);

  const {
    autoMode: kalemColAutoMode,
    effectiveCols: effectiveKalemColVisibility,
    toggleAutoMode: toggleKalemColAutoMode,
    toggleCol: toggleKalemCol,
  } = useFisKolonAyarlari(PERAKENDE_KALEM_COL_KEY, defaultKalemColVisibility, activeKalemGridCols);

  const defaultOdemeColVisibility = useMemo(() => ({
    kod: true,
    aciklama: true,
    para: true,
    adet: true,
    miktar: true,
    milyem: true,
    hasGram: true,
    kur: true,
    tutar: true,
  }), []);

  const activeOdemeGridCols = useMemo<Record<keyof typeof defaultOdemeColVisibility, boolean>>(() => {
    let hasKod = false;
    let hasAciklama = false;
    let hasAdet = userDovizZiynetGirisSekli === 0;
    let hasMiktar = userDovizZiynetGirisSekli === 1;
    let hasMilyem = false;
    let hasHas = false;
    let hasKur = false;

    for (const oRow of odemeRows || []) {
      if (!oRow) continue;
      const pk = (oRow.paraKodu || "").trim().toUpperCase();
      const isTL = pk === "TL" || pk === "TRY" || pk === "TRL" || (!pk && (oRow.odemeAraciTuru === 0 || oRow.odemeAraciTuru === 2 || oRow.odemeAraciTuru === 3));
      const isIskonto = Boolean(oRow.iskontoId || pk.startsWith("ISK") || pk.startsWith("İSK"));
      const isZiynet = isZiynetRowOrProduct(oRow);
      const isForeignDoviz = !isTL && isDovizRowOrProduct(oRow);
      const isMetal = !isIskonto && !isZiynet && !isForeignDoviz && !isTL && (oRow.urunTipi === 1 || oRow.urunTipi === 2 || isAltinOrGumusRow(oRow, odemeUrunList));

      if (oRow.odemeAraciTuru === 1 || oRow.odemeAraciTuru === 2 || oRow.odemeAraciTuru === 3 || isIskonto || (oRow.cariKod && oRow.cariKod.trim() !== "")) {
        hasKod = true;
        hasAciklama = true;
      }
      if (oRow.cariUnvan && oRow.cariUnvan.trim() !== "") hasAciklama = true;
      if (parseDecimal(oRow.adet) > 0) hasAdet = true;
      if (isMetal || parseDecimal(oRow.miktar) > 0) hasMiktar = true;
      if (isMetal || parseDecimal(oRow.milyem) > 0) hasMilyem = true;
      if (isMetal || parseDecimal(oRow.hasGram) > 0) hasHas = true;
      if (!isTL && !isIskonto && pk !== "") hasKur = true;
      if (parseDecimal(oRow.kur) > 0 && !isTL) hasKur = true;
    }

    return {
      kod: hasKod,
      aciklama: hasAciklama,
      para: true,
      adet: hasAdet,
      miktar: hasMiktar,
      milyem: hasMilyem,
      hasGram: hasHas,
      kur: hasKur,
      tutar: true,
    };
  }, [odemeRows, odemeUrunList, userDovizZiynetGirisSekli]);

  const {
    autoMode: odemeColAutoMode,
    effectiveCols: effectiveOdemeColVisibility,
    toggleAutoMode: toggleOdemeColAutoMode,
    toggleCol: toggleOdemeCol,
  } = useFisKolonAyarlari(PERAKENDE_ODEME_COL_KEY, defaultOdemeColVisibility, activeOdemeGridCols);

  const iskontoLookupColumns: LookupColumn<IskontoItem>[] = [
    {
      header: "İskonto Kodu",
      width: "110px",
      render: (item) => {
        const minReq = Number(item.minTutar) || 0;
        const isEligible = minReq === 0 || brutToplam >= minReq;
        return (
          <span className={`font-monospace fw-bold ${isEligible ? "text-dark" : "text-muted opacity-50"}`}>
            {item.kod || "-"}
          </span>
        );
      },
    },
    {
      header: "İskonto Tanımı",
      render: (item) => {
        const minReq = Number(item.minTutar) || 0;
        const isEligible = minReq === 0 || brutToplam >= minReq;
        return (
          <span className={isEligible ? "fw-semibold" : "text-muted opacity-50"}>
            {item.tanim}
          </span>
        );
      },
    },
    {
      header: "Tipi",
      width: "110px",
      align: "center",
      render: (item) => {
        const minReq = Number(item.minTutar) || 0;
        const isEligible = minReq === 0 || brutToplam >= minReq;
        const opacityClass = isEligible ? "" : "opacity-50";
        if (item.iskontoTipi === 1) return <Badge bg="info" className={`text-dark ${opacityClass}`}>Yüzde (%)</Badge>;
        if (item.iskontoTipi === 2) return <Badge bg="primary" className={opacityClass}>Sabit Tutar</Badge>;
        if (item.iskontoTipi === 3) return <Badge bg="warning" className={`text-dark ${opacityClass}`}>Has Gram</Badge>;
        return <Badge bg="secondary" className={opacityClass}>Serbest</Badge>;
      },
    },
    {
      header: "Değer / Oran",
      width: "110px",
      align: "right",
      render: (item) => {
        const minReq = Number(item.minTutar) || 0;
        const isEligible = minReq === 0 || brutToplam >= minReq;
        if (!isEligible) {
          if (item.iskontoTipi === 1) return <span className="font-monospace text-muted opacity-50">%{item.oran}</span>;
          if (item.iskontoTipi === 2) return <span className="font-monospace text-muted opacity-50">{item.tutar?.toLocaleString("tr-TR")} ₺</span>;
          if (item.iskontoTipi === 3) return <span className="font-monospace text-muted opacity-50">{item.hasTutar} Gr</span>;
          return "-";
        }
        if (item.iskontoTipi === 1) return <span className="font-monospace fw-bold text-primary">%{item.oran}</span>;
        if (item.iskontoTipi === 2) return <span className="font-monospace fw-bold text-success">{item.tutar?.toLocaleString("tr-TR")} ₺</span>;
        if (item.iskontoTipi === 3) return <span className="font-monospace fw-bold text-warning">{item.hasTutar} Gr Has</span>;
        return "-";
      },
    },
    {
      header: "Min. Fiş Tutarı",
      width: "120px",
      align: "right",
      render: (item) => {
        const minReq = Number(item.minTutar) || 0;
        const isEligible = minReq === 0 || brutToplam >= minReq;
        return minReq ? (
          <span className={`font-monospace ${isEligible ? "text-dark" : "text-danger opacity-75"}`}>
            {minReq.toLocaleString("tr-TR")} ₺
          </span>
        ) : (
          <span className="text-muted">-</span>
        );
      },
    },
    {
      header: "Durum",
      width: "110px",
      align: "center",
      render: (item) => {
        const minReq = Number(item.minTutar) || 0;
        const isEligible = minReq === 0 || brutToplam >= minReq;
        return isEligible ? (
          <Badge bg="success-subtle" className="text-success border border-success-subtle">
            Uygun
          </Badge>
        ) : (
          <Badge bg="secondary" className="opacity-50">
            Yetersiz Tutar
          </Badge>
        );
      },
    },
  ];

  // Boş kalem satırlarını otomatik temizleme (İlk satır - index 0 daima korunur)
  const cleanupEmptyRows = useCallback((keepActiveIndex?: number | null) => {
    setItems((prev) => {
      if (prev.length <= 1) return prev;
      const filtered = prev.filter((r, idx) => {
        if (idx === 0) return true; // İlk satır daima korunur
        if (typeof keepActiveIndex === "number" && idx === keepActiveIndex) return true;
        return !isRowEmpty(r);
      });
      if (filtered.length === prev.length) return prev;
      return filtered.length > 0 ? filtered : [createEmptyRow()];
    });
  }, []);

  // Boş ödeme satırlarını otomatik temizleme
  const cleanupEmptyOdemeRows = useCallback((keepActiveIndex?: number | null) => {
    setOdemeRows((prev) => {
      if (prev.length <= 1) return prev;
      const filtered = prev.filter((r, idx) => {
        if (typeof keepActiveIndex === "number" && idx === keepActiveIndex) return true;
        return !isOdemeRowEmpty(r);
      });
      if (filtered.length === prev.length) return prev;
      const result = filtered.length > 0 ? filtered : [createEmptyOdemeRow(1)];
      return result.map((r, idx) => ({ ...r, satirNo: idx + 1 }));
    });
  }, []);

  const isAnyModalOpen = Boolean(
    showMusteriModal ||
    showHistoryModal ||
    showOdemeUrunModal ||
    showIskontoModal ||
    showPrintModal ||
    showMusteriDetayModal ||
    showVezneModal ||
    showProductLookup ||
    showAyarModal ||
    showMasakLimitWarningModal ||
    showNewProductModal ||
    showNewVezneModal ||
    showNewIskontoModal ||
    masakModalOpen
  );

  // Tablolardan farklı bir yere tıklandığında tamamen boş satırları otomatik temizle (İlk satır korunur)
  useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (isAnyModalOpen) return;

      const isInsideKalemler = Boolean(target.closest('[data-table-type="kalemler"]'));
      const isInsideOdeme = Boolean(target.closest('[data-table-type="odeme"]'));

      if (!isInsideKalemler) {
        cleanupEmptyRows(null);
      }
      if (!isInsideOdeme) {
        cleanupEmptyOdemeRows(null);
      }
    };

    document.addEventListener("mousedown", handleGlobalClick);
    return () => document.removeEventListener("mousedown", handleGlobalClick);
  }, [cleanupEmptyRows, cleanupEmptyOdemeRows, isAnyModalOpen]);

  // Table Grid Cell Modification Handler
  const handleUpdateItem = (rowId: string, field: keyof CartLineItem, value: any) => {
    setItems((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const isBarkodlu = Boolean(
          r.isBarkodlu ||
          r.altinUrunId ||
          (r.barkod && String(r.barkod).trim() && r.urunTipi === undefined)
        );
        const isZD = !isBarkodlu && isKalemZiynetOrDoviz(r);
        // Barkodlu üründe fiyat, miktar, adet ve kur değiştirilebilir; kimlik alanları sabittir
        if (isBarkodlu && (field === "gram" || field === "hasGram" || field === "ayar" || field === "birim" || field === "urunAdi" || field === "paraKodu" || field === "kdvOrani")) {
          return r;
        }
        let valToSet = value;
        if (field === "adet") {
          valToSet = onlyDigits(String(value));
        } else if (field === "miktar" || field === "birimFiyat" || field === "kur") {
          valToSet = onlyDecimal(String(value));
        }
        const updated = { ...r, [field]: valToSet };
        if (field === "adet" && isZD) {
          updated.miktar = "";
        }
        if (field === "kur" && !isBarkodlu && (!r.paraKodu || r.paraKodu === "TL" || r.paraKodu === "TRY")) {
          const newKurNum = parseDecimal(valToSet);
          if (newKurNum > 0) {
            updated.birimFiyat = newKurNum;
          }
        }
        if (field === "barkod" && !String(value).trim()) {
          updated.altinUrunId = null;
          updated.isBarkodlu = false;
        }
        return recalculateLine(updated);
      })
    );
  };

  // Insert Row Handler
  const handleAddPerakendeRow = useCallback((afterIndex?: number) => {
    setItems((prev) => {
      if (!isCokluSatirIzinli && prev.length >= 1) {
        return prev;
      }
      if (prev.length > 0) {
        const lastRow = prev[prev.length - 1];
        if (!isItemFilled(lastRow)) {
          setActiveRowIndex(prev.length - 1);
          requestAnimationFrame(() => {
            if (!lastRow.barkod && !lastRow.urunAdi) {
              focusGridCell(lastRow.id, "barkod", "select");
            } else if (!lastRow.birimFiyat || Number(lastRow.birimFiyat) <= 0) {
              focusGridCell(lastRow.id, "birimFiyat", "select");
            } else {
              focusGridCell(lastRow.id, "barkod", "select");
            }
          });
          return prev;
        }
      }
      const newRow = createEmptyRow();
      if (typeof afterIndex === "number" && afterIndex >= 0) {
        const next = [...prev];
        next.splice(afterIndex + 1, 0, newRow);
        requestAnimationFrame(() => focusGridCell(newRow.id, "barkod", "select"));
        return next;
      }
      requestAnimationFrame(() => focusGridCell(newRow.id, "barkod", "select"));
      return [...prev, newRow];
    });
    return true;
  }, [focusGridCell, isCokluSatirIzinli]);

  // Helper to determine navigable columns for cart line items (Ziynet/Döviz vs Altın/Gümüş)
  const getNavigableKalemCols = useCallback((item?: CartLineItem): GridColKey[] => {
    const isBarkodlu = Boolean(
      item?.isBarkodlu ||
      item?.altinUrunId ||
      (item?.barkod && String(item?.barkod).trim() && item?.urunTipi === undefined)
    );
    const isZD = !isBarkodlu && isKalemZiynetOrDoviz(item);
    if (isZD) {
      const qCol = userDovizZiynetGirisSekli === 1 ? "miktar" : "adet";
      if (isBarkodlu) {
        return ["barkod", qCol, "birimFiyat"];
      }
      return ["barkod", "urunAdi", "ayar", qCol, "birimFiyat", "kur"];
    } else {
      if (isBarkodlu) {
        return ["barkod", "adet", "miktar", "birimFiyat"];
      }
      return ["barkod", "urunAdi", "ayar", "miktar", "birimFiyat", "kur"];
    }
  }, [userDovizZiynetGirisSekli]);

  // Keyboard Navigation across Table Grid Cells
  const handleGridKeyDown = (
    e: React.KeyboardEvent<HTMLElement>,
    rowIndex: number,
    colKey: GridColKey,
    rowId: string
  ) => {
    const currentRow = items[rowIndex];
    const navCols = getNavigableKalemCols(currentRow);
    let colIdx = navCols.indexOf(colKey);
    if (colIdx === -1) {
      colIdx = 0;
    }
    const totalCols = navCols.length;
    const { isAtStart, isAtEnd } = getSelectionBounds(e.currentTarget);

    // ESC altındaki " tuşuna basınca üst satırdaki hücre değerini kopyala (Sadece tablolarda geçerli)
    if (e.key === '"' || e.key === '“' || e.key === '”' || e.key === '„' || e.key === '«' || e.key === '»' || e.key === 'é' || e.key === 'É' || e.key === '`' || e.key === '´' || e.key === '§' || e.code === "Backquote" || (e.code === "Digit2" && e.shiftKey) || e.keyCode === 222 || e.keyCode === 192) {
      e.preventDefault();
      e.stopPropagation();
      if (rowIndex > 0) {
        const prevRow = items[rowIndex - 1];
        const prevVal = prevRow[colKey as keyof CartLineItem];
        handleUpdateItem(rowId, colKey as keyof CartLineItem, prevVal !== undefined && prevVal !== null ? prevVal : "");
        requestAnimationFrame(() => focusGridCell(rowId, colKey, "select"));
      }
      return;
    }

    // F6 veya Shift+Delete ile satırı sil
    if (e.key === "F6" || (e.key === "Delete" && e.shiftKey)) {
      e.preventDefault();
      e.stopPropagation();
      handleDeleteRow(rowId);
      const nextIdx = Math.max(0, rowIndex - 1);
      setTimeout(() => {
        const remaining = items.filter((r) => r.id !== rowId);
        const targetRow = remaining[nextIdx] || remaining[0];
        if (targetRow) {
          focusGridCell(targetRow.id, colKey, "select");
        }
      }, 50);
      return;
    }

    if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) {
      e.preventDefault();

      // If user typed a barcode/code in the barcode cell and pressed enter, resolve it or open lookup
      if (colKey === "barkod") {
        const row = items[rowIndex];
        const inputVal = (e.currentTarget instanceof HTMLInputElement ? e.currentTarget.value : (row.barkod || "")).trim();
        const val = inputVal || (String(row.barkod) || "").trim();

        // 1. Zaten ürün bilgisi yüklü olan satırda barkod hücresinde Enter'a basıldıysa aynı satırın Adet alanına geç:
        if (row.altinUrunId || (row.barkod && row.urunAdi)) {
          requestAnimationFrame(() => focusGridCell(rowId, "adet", "select"));
          return;
        }

        if (val) {
          const cleanLower = val.toLowerCase();
          const matchBarkodOrGrupNo = (u: AltinUrunItem | OzelUrunItem) => {
            const b = (u.barkod || "").trim().toLowerCase();
            const g = (u.grupKodu || "").trim().toLowerCase();
            const n = String(u.urunNo || "");
            const nPad = n.padStart(3, "0");
            const ok = (u.orjinalKod || "").trim().toLowerCase();
            return (
              (b && b === cleanLower) ||
              (g && n && (`${g}${n}` === cleanLower || `${g}${nPad}` === cleanLower || `${g}-${n}` === cleanLower || `${g}-${nPad}` === cleanLower)) ||
              (ok && ok === cleanLower)
            );
          };

          const exactAltin = altinList.find(matchBarkodOrGrupNo);
          if (exactAltin) {
            activeProductRowIdRef.current = rowId;
            setActiveProductRowId(rowId);
            void handleSelectFromProductLookup({ tip: "altin", item: exactAltin });
            return;
          }

          const exactOzel = ozelList.find(matchBarkodOrGrupNo);
          if (exactOzel) {
            activeProductRowIdRef.current = rowId;
            setActiveProductRowId(rowId);
            void handleSelectFromProductLookup({ tip: "ozel", item: exactOzel });
            return;
          }

          PerakendeService.getProductByBarcode(val)
            .then((product) => {
              if (product) {
                const rawProd: any = product;
                const isBarkodlu = Boolean(rawProd.isBarkodlu ?? (rawProd.altinUrunId || rawProd.ozelUrunId || rawProd.barkod));
                let populated: CartLineItem;
                if (isBarkodlu) {
                  const isOzelProd = rawProd.tip === "ozel" || Boolean(rawProd.ozelUrunId);
                  const resolved = isOzelProd
                    ? resolveOzelUrunValues(rawProd as OzelUrunItem)
                    : resolveAltinUrunValues(rawProd as AltinUrunItem);
                  populated = recalculateLine({
                    ...row,
                    altinUrunId: resolved.altinUrunId,
                    barkod: resolved.barkod || val,
                    urunAdi: resolved.urunAdi,
                    ayar: resolved.ayar,
                    adet: 1,
                    miktar: resolved.miktar > 0 ? resolved.miktar : 1,
                    birim: resolved.birim,
                    gram: resolved.gram,
                    hasGram: resolved.hasGram,
                    birimFiyat: resolved.birimFiyat,
                    paraKodu: resolved.paraKodu,
                    kur: resolved.kur,
                    kdvOrani: 0,
                    isBarkodlu: true,
                  });
                } else {
                  const searchCode = (product.kod || product.ayar || val).toUpperCase().trim();
                  const matchedPara = odemeUrunList.find(
                    (u) =>
                      (product.paraId && u.paraId === product.paraId) ||
                      (u.kod && u.kod.toUpperCase().trim() === searchCode) ||
                      (u.ad && u.ad.toUpperCase().trim() === (product.urunAdi || "").toUpperCase().trim())
                  );
                  const targetPara = matchedPara || {
                    paraId: product.paraId,
                    kod: searchCode,
                    ad: product.urunAdi,
                    urunTipi: product.urunTipi,
                    hasOrani: product.hasOrani ?? product.hasGram,
                  };
                  const isZD = isZiynetRowOrProduct(targetPara, odemeUrunList) || isDovizRowOrProduct(targetPara, odemeUrunList);
                  const isDoviz = isDovizRowOrProduct(targetPara, odemeUrunList);
                  const autoKur = getKurForProduct(targetPara as any, faturaTipi === 0 ? 0 : 1) || 1;
                  const birimFiyat = Number((targetPara as any).satisFiyati) || (autoKur > 0 ? autoKur : 0);
                  const rawMil = faturaTipi === 0
                    ? (Number((targetPara as any).alisMilyem) || Number(targetPara.hasOrani) || 0)
                    : (Number((targetPara as any).satisMilyem) || Number(targetPara.hasOrani) || 0);
                  const effMil = rawMil > 1 ? (rawMil <= 100 ? rawMil / 100 : rawMil / 1000) : rawMil;
                  const regMiktar = isZD ? "" : (Number((targetPara as any).gramaj) > 0 ? Number((targetPara as any).gramaj) : 1);
                  const calcHas = isDoviz
                    ? 0
                    : (effMil > 0 ? Number((((isZD && Number((targetPara as any).gramaj) > 0 ? Number((targetPara as any).gramaj) : (Number(regMiktar) || 1))) * effMil).toFixed(4)) : 0);
                  populated = recalculateLine({
                    ...row,
                    altinUrunId: null,
                    barkod: searchCode || val,
                    urunAdi: product.urunAdi || targetPara.ad || searchCode,
                    ayar: product.ayar || searchCode,
                    adet: 1,
                    miktar: regMiktar,
                    birim: isZD ? "Adet" : "Gram",
                    gram: Number((targetPara as any).gramaj) || (!isZD ? 1 : 0),
                    hasGram: calcHas,
                    birimFiyat,
                    paraKodu: "TL",
                    kur: autoKur,
                    kdvOrani: 0,
                    urunTipi: targetPara.urunTipi,
                    isBarkodlu: false,
                  });
                }

                setItems((prev) => {
                  const next = prev.map((r, i) => (i === rowIndex ? populated : r));
                  if (isBarkodlu && isCokluSatirIzinli) {
                    if (rowIndex < next.length - 1 && isRowEmpty(next[rowIndex + 1])) {
                      const nextRowId = next[rowIndex + 1].id;
                      setActiveRowIndex(rowIndex + 1);
                      requestAnimationFrame(() => focusGridCell(nextRowId, "barkod", "select"));
                    } else {
                      const newRow = createEmptyRow();
                      next.push(newRow);
                      setActiveRowIndex(next.length - 1);
                      requestAnimationFrame(() => focusGridCell(newRow.id, "barkod", "select"));
                    }
                  } else {
                    setActiveRowIndex(rowIndex);
                    requestAnimationFrame(() => focusGridCell(row.id, "adet", "select"));
                  }
                  return next;
                });
              } else {
                openProductLookup(rowId, val);
              }
            })
            .catch(() => {
              openProductLookup(rowId, val);
            });
          return;
        } else {
          // Boş ise dürbün açılmaz, bir sonraki alana geçilir
          focusGridCell(rowId, "urunAdi", "select");
          return;
        }
      }

      if (colKey === "ayar") {
        const row = items[rowIndex];
        const val = (String(row.ayar) || "").trim();
        if (!val) {
          setActiveAyarRowId(rowId);
          setShowAyarModal(true);
          return;
        }
      }

      // Next column in same row
      if (colIdx + 1 < totalCols) {
        const nk = navCols[colIdx + 1];
        focusGridCell(rowId, nk, "select");
      } else {
        // Last column in row -> eğer boş satırdaysa satırı kapat ve Ödeme Tablosuna geç
        const isCurrentEmpty = isRowEmpty(currentRow);
        if (isCurrentEmpty) {
          if (items.length > 1) {
            setItems((prev) => prev.filter((r) => r.id !== rowId));
          }
          setActiveOdemeRowIndex(0);
          const firstOdeme = odemeRows[0];
          if (firstOdeme) {
            requestAnimationFrame(() => {
              focusOdemeGridCell(firstOdeme.id, "odemeAraciTuru", "select");
            });
            setTimeout(() => {
              focusOdemeGridCell(firstOdeme.id, "odemeAraciTuru", "select");
            }, 30);
          }
          return;
        }

        if (rowIndex < items.length - 1) {
          const nr = items[rowIndex + 1];
          cleanupEmptyRows(rowIndex + 1);
          setActiveRowIndex(rowIndex + 1);
          focusGridCell(nr.id, "barkod", "select");
        } else {
          handleAddPerakendeRow();
        }
      }
    } else if (e.key === "Tab" && e.shiftKey) {
      e.preventDefault();
      if (colIdx > 0) {
        const pk = navCols[colIdx - 1];
        focusGridCell(rowId, pk, "select");
      } else if (rowIndex > 0) {
        const pr = items[rowIndex - 1];
        cleanupEmptyRows(rowIndex - 1);
        setActiveRowIndex(rowIndex - 1);
        const prevNavCols = getNavigableKalemCols(pr);
        focusGridCell(pr.id, prevNavCols[prevNavCols.length - 1], "select");
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (rowIndex < items.length - 1) {
        const nr = items[rowIndex + 1];
        cleanupEmptyRows(rowIndex + 1);
        setActiveRowIndex(rowIndex + 1);
        focusGridCell(nr.id, colKey, "select");
      } else {
        handleAddPerakendeRow();
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (rowIndex > 0) {
        const pr = items[rowIndex - 1];
        cleanupEmptyRows(rowIndex - 1);
        setActiveRowIndex(rowIndex - 1);
        focusGridCell(pr.id, colKey, "select");
      }
    } else if (e.key === "ArrowRight") {
      if (isAtEnd) {
        e.preventDefault();
        if (colIdx + 1 < totalCols) {
          focusGridCell(rowId, navCols[colIdx + 1], "select");
        } else if (rowIndex < items.length - 1) {
          const nr = items[rowIndex + 1];
          cleanupEmptyRows(rowIndex + 1);
          setActiveRowIndex(rowIndex + 1);
          focusGridCell(nr.id, "barkod", "select");
        } else {
          handleAddPerakendeRow();
        }
      }
    } else if (e.key === "ArrowLeft") {
      if (isAtStart) {
        e.preventDefault();
        if (colIdx > 0) {
          focusGridCell(rowId, navCols[colIdx - 1], "select");
        } else if (rowIndex > 0) {
          const pr = items[rowIndex - 1];
          cleanupEmptyRows(rowIndex - 1);
          setActiveRowIndex(rowIndex - 1);
          const prevNavCols = getNavigableKalemCols(pr);
          focusGridCell(pr.id, prevNavCols[prevNavCols.length - 1], "select");
        }
      }
    } else if (e.key === "F4" || e.key === "F3" || (e.key === "Enter" && colKey === "barkod" && !items[rowIndex]?.barkod)) {
      e.preventDefault();
      if (colKey === "barkod") {
        openProductLookup(rowId, (String(items[rowIndex]?.barkod) || "").trim(), true);
      } else if (colKey === "ayar") {
        setActiveAyarRowId(rowId);
        setShowAyarModal(true);
      }
    }
  };

  // Payment Grid Update Handler
  const updateOdemeRow = useCallback((rowId: string, field: keyof OdemeRow, value: any) => {
    setOdemeRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        let sanitizedValue = value;
        if (field === "adet") {
          sanitizedValue = value.replace(/\D/g, "");
        } else if (field === "miktar" || field === "kur") {
          sanitizedValue = onlyDecimal(String(value));
        }
        const updated = { ...r, [field]: sanitizedValue };
        const isZD = isZiynetRowOrProduct(r) || isDovizRowOrProduct(r);
        if (isZD && field === "adet") {
          updated.miktar = "";
        } else if (!isZD && field === "miktar") {
          updated.adet = "";
          if (!sanitizedValue || parseDecimal(sanitizedValue) <= 0) {
            updated.hasGram = "";
            updated.tutar = "";
          }
        }
        if (field === "tutar") {
          const tVal = parseDecimal(sanitizedValue);
          const kVal = parseDecimal(r.kur) || 1;
          const isMetal = !isZD && isAltinOrGumusRow(r, odemeUrunList);
          if (!isMetal && tVal > 0 && kVal > 0) {
            updated.miktar = String(Number((tVal / kVal).toFixed(4)));
          }
        }
        return recomputeOdemeRow(updated, altinHasKuru);
      })
    );
  }, [altinHasKuru, odemeUrunList]);

  const handleAltinHasKuruChange = useCallback((val: string) => {
    const num = parseFloat(val);
    const cleanVal = isNaN(num) ? 0 : num;
    setAltinHasKuru(cleanVal);
    setOdemeRows((prev) => prev.map((r) => recomputeOdemeRow(r, cleanVal)));
  }, [odemeUrunList]);

  const handleFaturaTipiChange = useCallback((newTip: number) => {
    setFaturaTipi(newTip);
    const def = getDefaultStatistic(newTip as 0 | 1);
    if (def) {
      setIstatistikId(def.id);
      setIstatistikKodu(def.kod);
      setSelectedStatistic(def);
    }
    const allKurList = Array.from(kurMap.values());
    const hasKurItem = allKurList.find((k) => ["HAS", "ALTIN", "HAS ALTIN", "HASALTIN"].includes((k.kod || "").toUpperCase().trim()));
    let newHasRate = altinHasKuru;
    if (hasKurItem) {
      const rate = newTip === 0
        ? Number(hasKurItem.efektifAlis ?? hasKurItem.dovizAlis ?? hasKurItem.efektifSatis ?? hasKurItem.dovizSatis) || 0
        : Number(hasKurItem.efektifSatis ?? hasKurItem.dovizSatis ?? hasKurItem.efektifAlis ?? hasKurItem.dovizAlis) || 0;
      if (rate > 0) {
        newHasRate = rate;
        setAltinHasKuru(rate);
      }
    }
    setOdemeRows((prev) => prev.map((r) => {
      if (!r.paraKodu || r.paraKodu === "TL" || r.paraKodu === "VERESIYE") return recomputeOdemeRow(r, newHasRate);
      const found = odemeUrunList.find((u) => u.kod.toUpperCase() === r.paraKodu.toUpperCase());
      if (!found) return recomputeOdemeRow(r, newHasRate);
      const effAlis = Number(found.alisMilyem) > 0 ? Number(found.alisMilyem) : (Number((found as any).hasAlisKatsayisi) > 0 ? Number((found as any).hasAlisKatsayisi) : (Number(found.hasOrani) || 1000));
      const effSatis = Number(found.satisMilyem) > 0 ? Number(found.satisMilyem) : (Number((found as any).hasSatisKatsayisi) > 0 ? Number((found as any).hasSatisKatsayisi) : (Number(found.hasOrani) || 1000));
      const milyemVal = newTip === 1 ? String(effAlis) : String(effSatis);
      return recomputeOdemeRow({ ...r, milyem: milyemVal }, newHasRate);
    }));
  }, [kurMap, altinHasKuru, odemeUrunList, getDefaultStatistic]);

  // Helper: Ürün / Döviz / Maden için Güncel Alış/Satış Kurunu Çek
  const getKurForProduct = useCallback((
    urun: { paraId?: number | null; kod?: string; ad?: string; urunTipi?: number; alisFiyati?: number; satisFiyati?: number; gramaj?: number; hasOrani?: number; alisMilyem?: number; satisMilyem?: number },
    islemTip: 0 | 1 // 0: Alış, 1: Satış
  ): number => {
    const code = (urun.kod || "").toUpperCase().trim();
    if (code === "TL" || code === "TRY" || code === "TRL") return 1;

    const pickRate = (...vals: any[]): number => {
      for (const v of vals) {
        const n = Number(v);
        if (!isNaN(n) && n > 0) return n;
      }
      return 0;
    };

    const allList = Array.from(kurMap.values());
    const found = allList.find((k) =>
      (urun.paraId && k.paraId === urun.paraId) ||
      (code && k.kod && k.kod.toUpperCase().trim() === code) ||
      (urun.ad && ((k.ad && k.ad.toUpperCase().trim() === urun.ad.toUpperCase().trim()) || (k.tanim && k.tanim.toUpperCase().trim() === urun.ad.toUpperCase().trim()))) ||
      (code === "USD" && (k.paraId === 2 || (k.ad || "").toUpperCase().includes("DOLAR") || (k.tanim || "").toUpperCase().includes("DOLAR"))) ||
      (code === "EUR" && (k.paraId === 3 || (k.ad || "").toUpperCase().includes("EURO") || (k.tanim || "").toUpperCase().includes("EURO")))
    );

    if (found) {
      const rate = islemTip === 0
        ? pickRate(found.efektifAlis, found.dovizAlis, found.efektifSatis, found.dovizSatis)
        : pickRate(found.efektifSatis, found.dovizSatis, found.efektifAlis, found.dovizAlis);
      if (rate > 0) return rate;
    }

    if (paraList && paraList.length > 0) {
      const foundPara = paraList.find((p) =>
        (urun.paraId && (p.id === urun.paraId || (p as any).paraId === urun.paraId)) ||
        (code && p.kod && p.kod.toUpperCase().trim() === code) ||
        (urun.ad && p.ad && p.ad.toUpperCase().trim() === urun.ad.toUpperCase().trim())
      );
      if (foundPara) {
        const rate = islemTip === 0
          ? pickRate(foundPara.efektifAlis, foundPara.dovizAlis, foundPara.efektifSatis, foundPara.dovizSatis)
          : pickRate(foundPara.efektifSatis, foundPara.dovizSatis, foundPara.efektifAlis, foundPara.dovizAlis);
        if (rate > 0 && (!isAltinOrGumusRow({ paraKodu: code, paraAdi: urun.ad || "" }, odemeUrunList) || rate > 1)) {
          return rate;
        }
      }
    }

    const isGumus = code.includes("GUMUS") || code.includes("GÜMÜŞ") || (urun.ad || "").toUpperCase().includes("GÜMÜŞ") || (urun.ad || "").toUpperCase().includes("GUMUS") || urun.urunTipi === 2;
    if (isGumus) {
      const gKur = allList.find((k) => ["GUMUS", "GÜMÜŞ", "HAS GÜMÜŞ", "HAS GUMUS"].includes((k.kod || "").toUpperCase().trim()));
      if (gKur) {
        const rate = islemTip === 0
          ? pickRate(gKur.efektifAlis, gKur.dovizAlis, gKur.efektifSatis, gKur.dovizSatis)
          : pickRate(gKur.efektifSatis, gKur.dovizSatis, gKur.efektifAlis, gKur.dovizAlis);
        if (rate > 0) return rate;
      }
      return 1;
    }

    const isZiynet = isZiynetRowOrProduct(urun, odemeUrunList);
    const isAltin = isZiynet || isAltinOrGumusRow({ paraKodu: code, paraAdi: urun.ad || "" }, odemeUrunList) || urun.urunTipi === 1 || urun.urunTipi === 3;
    if (isAltin) {
      const hasKur = allList.find((k) => ["HAS", "ALTIN", "HAS ALTIN", "HASALTIN"].includes((k.kod || "").toUpperCase().trim()));
      let baseHasRate = 0;
      if (hasKur) {
        baseHasRate = islemTip === 0
          ? pickRate(hasKur.efektifAlis, hasKur.dovizAlis, hasKur.efektifSatis, hasKur.dovizSatis)
          : pickRate(hasKur.efektifSatis, hasKur.dovizSatis, hasKur.efektifAlis, hasKur.dovizAlis);
      }
      if (baseHasRate <= 0 && Number(altinHasKuru) > 0) {
        baseHasRate = Number(altinHasKuru);
      }
      if (baseHasRate > 0) {
        if (isZiynet) {
          const matchedU = odemeUrunList.find((u) => (urun.paraId && u.paraId === urun.paraId) || (code && u.kod?.toUpperCase().trim() === code));
          const gr = Number(urun.gramaj ?? matchedU?.gramaj) || 0;
          const rawMil = islemTip === 0
            ? (Number(urun.alisMilyem ?? matchedU?.alisMilyem ?? urun.hasOrani ?? matchedU?.hasOrani) || 916)
            : (Number(urun.satisMilyem ?? matchedU?.satisMilyem ?? urun.hasOrani ?? matchedU?.hasOrani) || 916);
          const effMil = rawMil > 1 ? (rawMil <= 100 ? rawMil / 100 : rawMil / 1000) : rawMil;
          if (gr > 0 && effMil > 0) {
            return Number((gr * effMil * baseHasRate).toFixed(2));
          }
        }
        return baseHasRate;
      }
    }

    if (code) {
      const curKur = allList.find((k) => (k.kod && k.kod.toUpperCase().trim() === code) || (urun.paraId && k.paraId === urun.paraId));
      if (curKur) {
        const rate = islemTip === 0
          ? pickRate(curKur.efektifAlis, curKur.dovizAlis, curKur.efektifSatis, curKur.dovizSatis)
          : pickRate(curKur.efektifSatis, curKur.dovizSatis, curKur.efektifAlis, curKur.dovizAlis);
        if (rate > 0) return rate;
      }
    }

    if (Number(urun.satisFiyati) > 0 || Number(urun.alisFiyati) > 0) {
      return islemTip === 0 ? (Number(urun.alisFiyati) || Number(urun.satisFiyati) || 1) : (Number(urun.satisFiyati) || Number(urun.alisFiyati) || 1);
    }

    return 1;
  }, [kurMap, paraList, odemeUrunList, altinHasKuru]);

  // Helper: Ödeme satırı için gişe kurunu ({ kur, alis, satis }) hesaplar
  const getGiseForOdemeRow = useCallback((r: OdemeRow): GiseKuru | null => {
    const isTL =
      r.paraKodu?.trim().toUpperCase() === "TL" ||
      r.paraKodu?.trim().toUpperCase() === "TRY" ||
      r.paraKodu?.trim().toUpperCase() === "TRL" ||
      r.odemeAraciTuru === 2;
    if (isTL) return null;

    const u = { paraId: r.paraId, kod: r.paraKodu, ad: r.paraAdi, urunTipi: r.urunTipi };
    const islemTip: 0 | 1 = faturaTipi === 1 ? 1 : 0;
    const alis = getKurForProduct(u, 0);
    const satis = getKurForProduct(u, 1);
    const kur = getKurForProduct(u, islemTip) || (Number(altinHasKuru) > 0 ? Number(altinHasKuru) : 0);
    return {
      kur: kur > 0 ? kur : (alis > 0 ? alis : satis),
      alis: alis > 0 ? alis : (satis > 0 ? satis : null),
      satis: satis > 0 ? satis : (alis > 0 ? alis : null),
    };
  }, [faturaTipi, getKurForProduct, altinHasKuru]);

  // Apply selected Currency / Product / Iskonto to Payment Row
  const applyProductToOdemeRow = useCallback((rowId: string, item: UrunItem) => {
    setOdemeRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const isTL = item.kod.toUpperCase() === "TL" || item.kod.toUpperCase() === "TRY";
        const isVeresiye =
          item.kod.toUpperCase() === "VERESIYE" ||
          item.kod.toUpperCase() === "ACIKHESAP" ||
          item.kod.toUpperCase() === "VERESİYE" ||
          item.kod.toUpperCase() === "AÇIK HESAP";

        const rawIsk =
          (item as any).rawIskonto ||
          iskontolar.find((x) => x.kod && x.kod.toLowerCase() === item.kod.trim().toLowerCase());
        const isIskonto = Boolean(rawIsk || (item as any).isIskonto || item.urunTipi === 99 || item.kod.toUpperCase().startsWith("ISK"));

        // İskonto seçildiyse: tutarı hesapla ve ödeme satırına aktar
        if (isIskonto && rawIsk) {
          let discountAmount = 0;
          if (rawIsk.iskontoTipi === 1) {
            // Yüzde (%)
            const oranVal = Number(rawIsk.oran) || 0;
            discountAmount = Math.round(((brutToplam * oranVal) / 100) * 100) / 100;
          } else if (rawIsk.iskontoTipi === 2) {
            // Sabit Tutar (TL)
            const tutarVal = Number(rawIsk.tutar) || 0;
            discountAmount = Math.min(brutToplam, tutarVal);
          } else if (rawIsk.iskontoTipi === 3) {
            // Altın / Has Gram
            const hasVal = Number(rawIsk.hasTutar) || 0;
            const hasKur = Number(altinHasKuru) || 1;
            discountAmount = Math.min(brutToplam, Math.round(hasVal * hasKur * 100) / 100);
          } else {
            discountAmount = Number(rawIsk.tutar) || 0;
          }

          const maxCap = Number(rawIsk.maxIskontoTutari) || 0;
          if (maxCap > 0 && discountAmount > maxCap) {
            discountAmount = maxCap;
          }

          let iskKurVal: number | string = 1;
          if (rawIsk.iskontoTipi === 1) {
            iskKurVal = Number(rawIsk.oran) || 0;
          } else if (rawIsk.iskontoTipi === 2) {
            iskKurVal = Number(rawIsk.tutar) || 0;
          } else if (rawIsk.iskontoTipi === 3) {
            iskKurVal = Number(altinHasKuru) || 1;
          } else if (rawIsk.oran) {
            iskKurVal = Number(rawIsk.oran) || 0;
          } else if (rawIsk.tutar) {
            iskKurVal = Number(rawIsk.tutar) || 0;
          }

          return {
            ...r,
            paraId: item.paraId || item.id,
            paraKodu: item.kod,
            paraAdi: item.ad,
            adet: "",
            miktar: discountAmount > 0 ? discountAmount : "",
            milyem: "",
            kur: iskKurVal,
            tutar: discountAmount > 0 ? discountAmount : "",
            hasGram: "",
          };
        }

        const isZD = isZiynetRowOrProduct(item) || isDovizRowOrProduct(item);
        const isMetal = !isZD && isAltinOrGumusRow({ paraKodu: item.kod, paraAdi: item.ad, urunTipi: item.urunTipi }, odemeUrunList);

        let milyemVal = "";
        let kurVal = 1;

        if (isMetal) {
          const effAlis = Number(item.alisMilyem) > 0 ? Number(item.alisMilyem) : (Number((item as any).hasAlisKatsayisi) > 0 ? Number((item as any).hasAlisKatsayisi) : (Number(item.hasOrani) || 1000));
          const effSatis = Number(item.satisMilyem) > 0 ? Number(item.satisMilyem) : (Number((item as any).hasSatisKatsayisi) > 0 ? Number((item as any).hasSatisKatsayisi) : (Number(item.hasOrani) || 1000));
          if (faturaTipi === 1) {
            milyemVal = String(effSatis);
          } else {
            milyemVal = String(effAlis);
          }

          kurVal = getKurForProduct(item, faturaTipi === 1 ? 1 : 0);
        } else if (isTL || isVeresiye) {
          kurVal = 1;
        } else {
          kurVal = getKurForProduct(item, faturaTipi === 1 ? 1 : 0);
        }

        let updated: OdemeRow = {
          ...r,
          paraId: item.paraId || item.id,
          paraKodu: item.kod,
          paraAdi: item.ad,
          adet: isZD ? (r.adet || 1) : "",
          miktar: isZD ? "" : (r.miktar || (isMetal && item.gramaj && Number(item.gramaj) > 0 ? item.gramaj : "")),
          milyem: isZD && isZiynetRowOrProduct(item) ? (item.hasOrani ? String(Number(item.hasOrani)) : (item.alisMilyem ? String(item.alisMilyem) : "")) : milyemVal,
          urunTipi: item.urunTipi || 0,
          kur: (isTL || isVeresiye) ? "" : (kurVal > 0 ? kurVal : 1),
        };

        // Eğer veresiye seçildiyse ve kalan tutar varsa otomatik tutara ve miktara aktar
        if (isVeresiye) {
          if (!r.cariKartId && (!cariKartId || aliciUnvan.trim() === "NİHAİ TÜKETİCİ")) {
            pendingVeresiyeRowIdRef.current = rowId;
            showWarning("Veresiye / Açık Hesap yazabilmek için lütfen Cari Kart seçiniz.");
            setMusteriSearchTerm(r.cariUnvan || r.cariKod || (aliciUnvan !== "NİHAİ TÜKETİCİ" ? aliciUnvan : cariKod));
            setShowMusteriModal(true);
          }
          if (r.cariUnvan) {
            updated.paraAdi = `AÇIK HESAP (${r.cariUnvan})`;
          }
          const otherPaid = prev
            .filter((x) => x.id !== rowId && x.paraKodu?.trim().toUpperCase() !== "VERESIYE" && !x.paraAdi?.toUpperCase().includes("VERESİYE") && !x.paraAdi?.toUpperCase().includes("AÇIK HESAP"))
            .reduce((acc, curr) => acc + (Number(curr.tutar) || 0), 0);
          const rem = Math.max(0, parseFloat((genelToplam - otherPaid).toFixed(2)));
          if (rem > 0) {
            updated.adet = "";
            updated.miktar = rem;
            updated.kur = 1;
            updated.tutar = rem;
            updated.hasGram = "";
          } else {
            updated.adet = "";
            updated.kur = 1;
          }
        }

        return recomputeOdemeRow(updated, altinHasKuru);
      })
    );
  }, [altinHasKuru, faturaTipi, genelToplam, brutToplam, iskontolar, kurMap, odemeUrunList, cariKartId, aliciUnvan, cariKod, showWarning]);

  // Otomatik Kalan Tutarı Cari Karta Veresiye / Açık Hesap Yazma (F7)
  const handleAutoVeresiye = useCallback((amountToAdd?: number, explicitCariId?: number | null, explicitCariUnvan?: string | null, explicitCariKod?: string | null) => {
    const hasExplicit = explicitCariId !== undefined || explicitCariUnvan !== undefined;
    const hasHeaderCari = Boolean(cariKartId || (aliciUnvan && aliciUnvan.trim() !== "" && aliciUnvan.trim().toUpperCase() !== "NİHAİ TÜKETİCİ"));

    // Eğer ne parametre olarak bir cari verildi, ne de fiş başlığında kayıtlı bir cari varsa -> Cari seçim modalını aç
    if (!hasExplicit && !hasHeaderCari) {
      pendingVeresiyeRowIdRef.current = "auto";
      setMusteriSearchTerm("");
      setShowMusteriModal(true);
      return;
    }

    const effCariId = explicitCariId !== undefined ? explicitCariId : (cariKartId || null);
    const effCariUnvan = explicitCariUnvan !== undefined ? (explicitCariUnvan || "") : (aliciUnvan && aliciUnvan.trim().toUpperCase() !== "NİHAİ TÜKETİCİ" ? aliciUnvan : "");
    const effCariKod = explicitCariKod !== undefined ? (explicitCariKod || "") : (cariKod || "");

    const nonVeresiyePaid = odemeRows
      .filter((r) => r.paraKodu?.trim().toUpperCase() !== "VERESIYE" && !r.paraAdi?.toUpperCase().includes("VERESİYE") && !r.paraAdi?.toUpperCase().includes("AÇIK HESAP") && !r.cariKartId)
      .reduce((s, r) => s + (Number(r.tutar) || 0), 0);
    const rawDiff = typeof amountToAdd === "number" ? amountToAdd : (genelToplam - nonVeresiyePaid);
    const diff = Math.max(0, parseFloat(rawDiff.toFixed(2)));

    let targetRowId = "";
    setOdemeRows((prev) => {
      const existingIdx = prev.findIndex(
        (r) =>
          r.paraKodu?.trim().toUpperCase() === "VERESIYE" ||
          r.paraAdi?.toUpperCase().includes("VERESİYE") ||
          r.paraAdi?.toUpperCase().includes("AÇIK HESAP") ||
          Boolean(r.cariKartId)
      );

      if (existingIdx >= 0) {
        const next = [...prev];
        targetRowId = next[existingIdx].id;
        const rowUnvan = effCariUnvan || next[existingIdx].cariUnvan || "";
        next[existingIdx] = {
          ...next[existingIdx],
          paraId: 1,
          paraKodu: effCariKod || "VERESIYE",
          paraAdi: rowUnvan || "VERESİYE",
          cariKartId: effCariId !== null ? effCariId : next[existingIdx].cariKartId,
          cariUnvan: rowUnvan,
          cariKod: effCariKod || next[existingIdx].cariKod,
          adet: "",
          miktar: diff > 0 ? diff : (next[existingIdx].miktar || ""),
          kur: 1,
          tutar: diff > 0 ? diff : (next[existingIdx].tutar || ""),
          hasGram: "",
        };
        return next;
      }

      const emptyIdx = prev.findIndex(
        (r) => !r.paraKodu && (!r.tutar || Number(r.tutar) === 0)
      );

      if (emptyIdx >= 0) {
        const next = [...prev];
        targetRowId = next[emptyIdx].id;
        next[emptyIdx] = {
          ...next[emptyIdx],
          paraId: 1,
          paraKodu: effCariKod || "VERESIYE",
          paraAdi: effCariUnvan || "VERESİYE",
          cariKartId: effCariId,
          cariUnvan: effCariUnvan,
          cariKod: effCariKod,
          adet: "",
          miktar: diff > 0 ? diff : "",
          milyem: "",
          kur: 1,
          tutar: diff > 0 ? diff : "",
          hasGram: "",
        };
        return next;
      }

      const newId = `odeme-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      targetRowId = newId;
      const newRow: OdemeRow = {
        id: newId,
        paraId: 1,
        paraKodu: effCariKod || "VERESIYE",
        paraAdi: effCariUnvan || "VERESİYE",
        cariKartId: effCariId,
        cariUnvan: effCariUnvan,
        cariKod: effCariKod,
        adet: "",
        miktar: diff > 0 ? diff : "",
        milyem: "",
        hasGram: "",
        kur: 1,
        tutar: diff > 0 ? diff : "",
      };
      return [...prev, newRow];
    });

    if (diff > 0) {
      showSuccess(`Kalan tutar (${diff.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} TL) veresiye olarak eklendi.`);
    }

    setTimeout(() => {
      if (targetRowId) {
        focusOdemeGridCell(targetRowId, "miktar", "select");
      }
    }, 50);
  }, [genelToplam, odemeRows, cariKartId, aliciUnvan, cariKod, showSuccess, focusOdemeGridCell]);

  // İskonto Seçildiğinde Ödeme Satırı Olarak Ekleme
  const handleAddIskontoToOdeme = useCallback(
    (isk: IskontoItem) => {
      const minReq = Number(isk.minTutar) || 0;
      if (minReq > 0 && brutToplam < minReq) {
        showError(`Bu iskonto için minimum fiş tutarı ${minReq.toLocaleString("tr-TR")} ₺ olmalıdır.`);
        return;
      }

      let discountAmount = 0;
      if (isk.iskontoTipi === 1) {
        // Yüzde (%)
        const oranVal = Number(isk.oran) || 0;
        discountAmount = Math.round(((brutToplam * oranVal) / 100) * 100) / 100;
      } else if (isk.iskontoTipi === 2) {
        // Sabit Tutar (TL)
        discountAmount = Math.min(brutToplam, Number(isk.tutar) || 0);
      } else if (isk.iskontoTipi === 3) {
        // Has Gram
        const hasVal = Number(isk.hasTutar) || 0;
        const hasKur = Number(altinHasKuru) || 1;
        discountAmount = Math.min(brutToplam, Math.round(hasVal * hasKur * 100) / 100);
      } else {
        discountAmount = Number(isk.tutar) || 0;
      }

      const maxCap = Number(isk.maxIskontoTutari) || 0;
      if (maxCap > 0 && discountAmount > maxCap) {
        discountAmount = maxCap;
      }

      const iskKod = (isk.kod || `ISK-${isk.iskontoId}`).toUpperCase().trim();
      const iskAd = isk.tanim
        ? isk.tanim.toUpperCase().includes("İSKONTO") || isk.tanim.toUpperCase().includes("ISKONTO")
          ? isk.tanim
          : `İskonto: ${isk.tanim}`
        : "İskonto";
      const calcHas = altinHasKuru > 0 && discountAmount > 0 ? Number((discountAmount / altinHasKuru).toFixed(4)) : "";

      let iskKurVal: number | string = 1;
      if (isk.iskontoTipi === 1) {
        iskKurVal = Number(isk.oran) || 0;
      } else if (isk.iskontoTipi === 2) {
        iskKurVal = Number(isk.tutar) || 0;
      } else if (isk.iskontoTipi === 3) {
        iskKurVal = Number(altinHasKuru) || 1;
      } else if (isk.oran) {
        iskKurVal = Number(isk.oran) || 0;
      } else if (isk.tutar) {
        iskKurVal = Number(isk.tutar) || 0;
      }

      let targetRowId = "";
      setOdemeRows((prev) => {
        // 1. Aynı iskonto zaten varsa güncelle
        const existingIdx = prev.findIndex(
          (r) => r.paraKodu?.toUpperCase() === iskKod || r.paraId === 100000 + isk.iskontoId
        );
        if (existingIdx >= 0) {
          const next = [...prev];
          targetRowId = next[existingIdx].id;
          next[existingIdx] = {
            ...next[existingIdx],
            paraId: 100000 + isk.iskontoId,
            paraKodu: iskKod,
            paraAdi: iskAd,
            adet: "",
            miktar: discountAmount,
            milyem: "",
            kur: iskKurVal,
            tutar: discountAmount,
            hasGram: "",
          };
          return next;
        }

        // 2. Boş bir satır varsa üzerine yaz
        const emptyIdx = prev.findIndex((r) => !r.paraKodu && (!r.tutar || Number(r.tutar) === 0));
        if (emptyIdx >= 0) {
          const next = [...prev];
          targetRowId = next[emptyIdx].id;
          next[emptyIdx] = {
            ...next[emptyIdx],
            paraId: 100000 + isk.iskontoId,
            paraKodu: iskKod,
            paraAdi: iskAd,
            adet: "",
            miktar: discountAmount,
            milyem: "",
            kur: iskKurVal,
            tutar: discountAmount,
            hasGram: "",
          };
          return next;
        }

        // 3. Yeni satır olarak ekle
        const newId = `odeme-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        targetRowId = newId;
        return [
          ...prev,
          {
            id: newId,
            satirNo: prev.length + 1,
            paraId: 100000 + isk.iskontoId,
            paraKodu: iskKod,
            paraAdi: iskAd,
            adet: "",
            miktar: discountAmount,
            milyem: "",
            kur: iskKurVal,
            tutar: discountAmount,
            hasGram: "",
          },
        ];
      });

      showSuccess(`${iskAd} (${discountAmount.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} TL) başarıyla eklendi.`);
      if (targetRowId) {
        requestAnimationFrame(() => focusOdemeGridCell(targetRowId, "tutar", "select"));
      }
    },
    [brutToplam, altinHasKuru, showError, showSuccess, focusOdemeGridCell]
  );

  const defaultIskonto = useMemo<IskontoItem | null>(() => {
    const defId = companyDefinitions?.ISKONTO_ID || companyDefinitionsRef.current?.ISKONTO_ID;
    if (defId && iskontolar.length > 0) {
      const match = iskontolar.find((x) => x.iskontoId === defId || Number(x.iskontoId) === Number(defId));
      if (match) return match;
    }
    return iskontolar[0] || null;
  }, [companyDefinitions?.ISKONTO_ID, iskontolar]);

  const applyIskontoToOdemeRow = useCallback((rowId: string, item: IskontoItem) => {
    const curHasKuru = Number(altinHasKuru) || 0;
    const baseTotal = genelToplam > 0 ? genelToplam : brutToplam;
    let discountAmount = 0;
    if (item.iskontoTipi === 1) {
      const oranVal = Number(item.oran) || 0;
      discountAmount = Math.round(((baseTotal * oranVal) / 100) * 100) / 100;
    } else if (item.iskontoTipi === 2) {
      const tutarVal = Number(item.tutar) || 0;
      discountAmount = baseTotal > 0 ? Math.min(baseTotal, tutarVal) : tutarVal;
    } else if (item.iskontoTipi === 3) {
      const hasVal = Number(item.hasTutar) || 0;
      const hasKur = curHasKuru > 0 ? curHasKuru : 1;
      discountAmount = Math.round(hasVal * hasKur * 100) / 100;
      if (baseTotal > 0) discountAmount = Math.min(baseTotal, discountAmount);
    } else {
      discountAmount = Number(item.tutar) || 0;
    }

    const maxCap = Number(item.maxIskontoTutari) || 0;
    if (maxCap > 0 && discountAmount > maxCap) {
      discountAmount = maxCap;
    }

    const iskKod = (item.kod || `ISK-${item.iskontoId}`).toUpperCase().trim();
    const iskAd = item.tanim ? (item.tanim.toUpperCase().includes("İSKONTO") || item.tanim.toUpperCase().includes("ISKONTO") ? item.tanim : `İSKONTO - ${item.tanim}`) : "İSKONTO";
    const finalAmount = discountAmount > 0 ? discountAmount : (item.tutar || item.oran || "");

    setOdemeRows((prev) => prev.map((r) => {
      if (r.id !== rowId) return r;
      const iskAdet = r.adet && parseDecimal(r.adet) > 0 ? formatMiktar(r.adet) : "1";
      const unitPrice = typeof finalAmount === "number" ? finalAmount : (parseDecimal(finalAmount) || 0);
      const totalAmount = unitPrice > 0 ? Math.round(unitPrice * parseDecimal(iskAdet) * 100) / 100 : finalAmount;
      const updated: OdemeRow = {
        ...r,
        odemeAraciTuru: 3,
        cariKod: iskKod,
        cariUnvan: iskAd,
        iskontoId: item.iskontoId || null,
        bankaId: null,
        posCihaziId: null,
        cariKartId: null,
        paraId: null,
        paraKodu: iskKod,
        paraAdi: iskAd,
        adet: iskAdet,
        miktar: "",
        milyem: "",
        hasGram: "",
        kur: "",
        tutar: totalAmount,
        urunTipi: 0,
        birimFiyat: unitPrice > 0 ? unitPrice : undefined,
      };
      return updated;
    }));
  }, [genelToplam, brutToplam, altinHasKuru]);

  const applyHesapToOdemeRow = useCallback((rowId: string, item: BankaHesapItem) => {
    const desc = item.hesapAdi ? `${item.bankaAdi ? item.bankaAdi + " - " : ""}${item.hesapAdi}` : (item.bankaAdi || "BANKA HAVALE / EFT");
    setOdemeRows((prev) => prev.map((r) => {
      if (r.id !== rowId) return r;
      const updated: OdemeRow = {
        ...r,
        odemeAraciTuru: 3,
        bankaId: item.bankaId || null,
        cariKartId: null,
        cariKod: item.hesapNo || "",
        cariUnvan: desc,
        paraAdi: desc,
        iskontoId: null,
        paraId: r.paraId ?? null,
        paraKodu: r.paraKodu || "TL",
        kur: r.kur || 1,
      };
      return updated;
    }));
  }, []);

  const odemeHesapVeIskontoColumns: LookupColumn<any>[] = [
    {
      header: "Tür",
      render: (i) => (
        <span className="badge bg-warning text-dark" style={{ fontSize: "10px" }}>
          {i.tur}
        </span>
      ),
      width: "80px",
      highlight: false,
    },
    { header: "İskonto Kodu", render: (i) => <strong className="text-primary font-monospace">{i.kod}</strong>, width: "130px", highlight: true },
    { header: "İskonto Tanımı", render: (i) => <span className="fw-semibold">{i.ad}</span>, highlight: false },
    { header: "Detay / Oran", render: (i) => <span className="text-muted small">{i.detay || "-"}</span>, width: "160px", highlight: false },
  ];

  const odemeHesapVeIskontoItems = useMemo<any[]>(() => {
    const list: any[] = [];
    (iskontolar || []).forEach((isk) => {
      let detay = "Serbest İskonto";
      if (isk.iskontoTipi === 1) detay = `%${isk.oran || 0} İskonto`;
      else if (isk.iskontoTipi === 2) detay = `${(isk.tutar || 0).toLocaleString("tr-TR")} TL İskonto`;
      else if (isk.iskontoTipi === 3) detay = `${isk.hasTutar || 0} Has Gr İskonto`;
      else if (isk.oran) detay = `%${isk.oran} İskonto`;
      else if (isk.tutar) detay = `${(isk.tutar || 0).toLocaleString("tr-TR")} TL İskonto`;

      list.push({
        id: `isk-${isk.iskontoId}`,
        tur: "İskonto",
        kod: (isk.kod || `ISK-${isk.iskontoId}`).toUpperCase().trim(),
        ad: isk.tanim,
        detay,
        rawIskonto: isk,
      });
    });

    if (list.length === 0) {
      list.push({
        id: "isk-default",
        tur: "İskonto",
        kod: "İSKONTO",
        ad: "Genel İskonto",
        detay: "Serbest İskonto",
        rawIskonto: {
          iskontoId: 0,
          kod: "İSKONTO",
          tanim: "Genel İskonto",
          iskontoTipi: null,
          oran: null,
          tutar: null,
        },
      });
    }

    const defId = companyDefinitions?.ISKONTO_ID || companyDefinitionsRef.current?.ISKONTO_ID;
    if (defId) {
      list.sort((a, b) => {
        const aIsDef = a.rawIskonto && (a.rawIskonto.iskontoId === defId || Number(a.rawIskonto.iskontoId) === Number(defId));
        const bIsDef = b.rawIskonto && (b.rawIskonto.iskontoId === defId || Number(b.rawIskonto.iskontoId) === Number(defId));
        if (aIsDef && !bIsDef) return -1;
        if (!aIsDef && bIsDef) return 1;
        return 0;
      });
    }

    return list;
  }, [iskontolar, companyDefinitions?.ISKONTO_ID]);

  // Helper to determine navigable columns for payment rows (Kur & Tutar are readOnly/calculated)
  // Helper to determine navigable columns for payment rows (Kur & Tutar are readOnly/calculated)
  const getNavigableOdemeCols = useCallback((row?: OdemeRow): OdemeGridColKey[] => {
    const isHasCodeCol = row?.odemeAraciTuru === 1 || row?.odemeAraciTuru === 2 || row?.odemeAraciTuru === 3 || Boolean(row?.cariKartId);
    const cols: OdemeGridColKey[] = ["odemeAraciTuru"];
    if (isHasCodeCol) {
      cols.push("cariKod");
    }
    cols.push("paraKodu");
    const isTL = (row?.paraKodu || "").toUpperCase() === "TL" || (row?.paraKodu || "").toUpperCase() === "TRY" || (row?.paraKodu || "").toUpperCase() === "TRL" || row?.odemeAraciTuru === 2;
    const isZiynet = isZiynetRowOrProduct(row);
    const isForeignDoviz = !isTL && isDovizRowOrProduct(row);
    if (isZiynet || isForeignDoviz || row?.odemeAraciTuru === 2) {
      cols.push(userDovizZiynetGirisSekli === 1 ? "miktar" : "adet");
      if (!isTL && kurDegistirilebilir(kYetkiRef.current)) {
        cols.push("kur");
      }
      return cols;
    }
    if (isAltinOrGumusRow(row, odemeUrunList)) {
      cols.push("miktar", "milyem");
      if (!isTL && kurDegistirilebilir(kYetkiRef.current)) {
        cols.push("kur");
      }
      return cols;
    }
    cols.push("miktar");
    if (!isTL && kurDegistirilebilir(kYetkiRef.current)) {
      cols.push("kur");
    }
    return cols;
  }, [odemeUrunList, userDovizZiynetGirisSekli]);

  // Keyboard navigation for Payment Grid
  const handleOdemeGridKeyDown = (
    e: React.KeyboardEvent<HTMLElement>,
    rowIndex: number,
    colKey: OdemeGridColKey,
    rowId: string
  ) => {
    // Ctrl+K veya Cmd+K ile bu ödeme satırında kalanı kapat
    if (isCtrlKEvent(e.nativeEvent)) {
      e.preventDefault();
      e.stopPropagation();
      window.dispatchEvent(new CustomEvent("erp-grid-row-kapat", { detail: { rowId } }));
      return;
    }

    const currentRow = odemeRows[rowIndex];
    const navCols = getNavigableOdemeCols(currentRow);
    let colIdx = navCols.indexOf(colKey);
    if (colIdx === -1) {
      colIdx = 0;
    }
    const totalCols = navCols.length;
    const { isAtStart, isAtEnd } = getSelectionBounds(e.currentTarget);

    // ESC altındaki " tuşuna basınca üst satırdaki hücre değerini kopyala (Sadece tablolarda geçerli)
    if (e.key === '"' || e.key === '“' || e.key === '”' || e.key === '„' || e.key === '«' || e.key === '»' || e.key === 'é' || e.key === 'É' || e.key === '`' || e.key === '´' || e.key === '§' || e.code === "Backquote" || (e.code === "Digit2" && e.shiftKey) || e.keyCode === 222 || e.keyCode === 192) {
      e.preventDefault();
      e.stopPropagation();
      if (rowIndex > 0) {
        const prevRow = odemeRows[rowIndex - 1];
        const prevVal = prevRow[colKey as keyof OdemeRow];
        updateOdemeRow(rowId, colKey as keyof OdemeRow, prevVal !== undefined && prevVal !== null ? prevVal : "");
        requestAnimationFrame(() => focusOdemeGridCell(rowId, colKey, "select"));
      }
      return;
    }

    // F6 veya Shift+Delete ile satırı sil
    if (e.key === "F6" || (e.key === "Delete" && e.shiftKey)) {
      e.preventDefault();
      e.stopPropagation();
      handleDeleteOdemeRow(rowId);
      const nextIdx = Math.max(0, rowIndex - 1);
      setTimeout(() => {
        const remaining = odemeRows.filter((r) => r.id !== rowId);
        const targetRow = remaining[nextIdx] || remaining[0];
        if (targetRow) {
          focusOdemeGridCell(targetRow.id, colKey, "select");
        }
      }, 50);
      return;
    }

    if (colKey === "odemeAraciTuru") {
      if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) {
        e.preventDefault();
        const tur = currentRow?.odemeAraciTuru ?? 0;
        if (tur === 1 || tur === 2 || tur === 3) {
          focusOdemeGridCell(rowId, "cariKod", "select");
        } else {
          focusOdemeGridCell(rowId, "paraKodu", "select");
        }
        return;
      }
    }

    if (colKey === "cariKod") {
      const typed = (String(odemeRows[rowIndex]?.cariKod) || "").trim();
      const isPos = currentRow?.odemeAraciTuru === 2;
      const isHesap = currentRow?.odemeAraciTuru === 3;

      if (isPos) {
        if (e.key === "Enter" || e.key === "F4" || e.key === "F3" || (e.key === "Tab" && !e.shiftKey)) {
          e.preventDefault();
          e.stopPropagation();
          const cleanTyped = (typed.toUpperCase() === "TL" || typed.toUpperCase() === "TRY" || typed.toUpperCase() === "TRL") ? "" : typed;
          if (!cleanTyped && e.key !== "F4" && e.key !== "F3") {
            focusNextOdemeCell(rowId, "cariKod");
            return;
          }
          const matches = cleanTyped ? posCihazlari.filter(
            (p) =>
              (p.kod || "").toLowerCase().includes(cleanTyped.toLowerCase()) ||
              (p.ad || "").toLowerCase().includes(cleanTyped.toLowerCase())
          ) : [];
          if (matches.length === 1 && e.key !== "F4" && e.key !== "F3") {
            const match = matches[0];
            setOdemeRows((prev) =>
              prev.map((r) =>
                r.id === rowId
                  ? {
                    ...r,
                    cariKod: match.kod,
                    paraAdi: match.ad || "KREDİ KARTI / POS",
                    bankaId: match.posCihaziId,
                    paraKodu: "TL",
                    kur: 1,
                  }
                  : r
              )
            );
            setTimeout(() => focusNextOdemeCell(rowId, "cariKod"), 30);
            return;
          }
          setPendingPosRowId(rowId);
          setPosSearchTerm(cleanTyped);
          setShowPosModal(true);
          return;
        }
      } else if (isHesap) {
        if (e.key === "Enter" || e.key === "F4" || e.key === "F3" || (e.key === "Tab" && !e.shiftKey)) {
          e.preventDefault();
          e.stopPropagation();
          if (!typed && e.key !== "F4" && e.key !== "F3") {
            focusNextOdemeCell(rowId, "cariKod");
            return;
          }
          const matches = bankaHesaplari.filter(
            (b) =>
              (b.hesapNo || "").toLowerCase().includes(typed.toLowerCase()) ||
              (b.hesapAdi || "").toLowerCase().includes(typed.toLowerCase()) ||
              (b.iban || "").toLowerCase().includes(typed.toLowerCase())
          );
          if (matches.length === 1 && e.key !== "F4" && e.key !== "F3") {
            const match = matches[0];
            setOdemeRows((prev) =>
              prev.map((r) =>
                r.id === rowId
                  ? {
                    ...r,
                    cariKod: match.hesapNo,
                    paraAdi: match.hesapAdi || "BANKA HAVALE / EFT",
                    bankaId: match.bankaId,
                  }
                  : r
              )
            );
            setTimeout(() => focusNextOdemeCell(rowId, "cariKod"), 30);
            return;
          }
          setPendingBankaRowId(rowId);
          setBankaSearchTerm(typed);
          setShowBankaModal(true);
          return;
        }
      } else {
        if (e.key === "Enter" || e.key === "F4" || e.key === "F3" || (e.key === "Tab" && !e.shiftKey)) {
          e.preventDefault();
          e.stopPropagation();
          if (!typed && e.key !== "F4" && e.key !== "F3") {
            focusNextOdemeCell(rowId, "cariKod");
            return;
          }
          const matches = cariler.filter((c) => (c.kod || "").toLowerCase().includes(typed.toLowerCase()) || (c.ad || "").toLowerCase().includes(typed.toLowerCase()));
          if (matches.length === 1 && e.key !== "F4" && e.key !== "F3") {
            const match = matches[0];
            setOdemeRows((prev) => prev.map((r) => r.id === rowId ? {
              ...r,
              odemeAraciTuru: 1,
              cariKartId: match.id,
              cariKod: match.kod,
              cariUnvan: match.ad || "",
              paraId: null,
              paraKodu: "",
              paraAdi: match.ad || "",
              adet: "",
              miktar: "",
              milyem: "",
              hasGram: "",
              kur: "",
              tutar: "",
            } : r));
            setTimeout(() => focusNextOdemeCell(rowId, "cariKod"), 30);
            return;
          }
          pendingVeresiyeRowIdRef.current = rowId;
          setMusteriSearchTerm(typed);
          setCariSearchField("kod");
          setShowMusteriModal(true);
          return;
        }
      }
    }

    if (colKey === "paraKodu") {
      const inputEl = e.currentTarget instanceof HTMLInputElement ? e.currentTarget : null;
      const rawTyped = (inputEl ? inputEl.value : (currentRow?.paraKodu || "")).trim();
      const isPos = currentRow?.odemeAraciTuru === 2;
      const isCari = currentRow?.odemeAraciTuru === 1 || Boolean(currentRow?.cariKartId);

      if (e.key === "Enter" || e.key === "F4" || e.key === "F3" || (e.key === "Tab" && !e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();

        const cleanTyped = (rawTyped.toUpperCase() === "TL" || rawTyped.toUpperCase() === "TRY" || rawTyped.toUpperCase() === "TRL")
          ? ""
          : rawTyped;

        // F3 veya F4 basıldıysa direkt modal aç
        if (e.key === "F4" || e.key === "F3") {
          lastModalCallerRef.current = "odemeLookup";
          lastOdemeRowIdRef.current = rowId;
          openOdemeUrunModal(rowId, cleanTyped);
          return;
        }

        // Eğer daha önce dolu ise ve değişiklik yapılmamışsa entera basınca bir sonraki inputa geçmeli
        const focusedEntry = lastFocusedParaKoduRef.current;
        const isPreviouslyFilled = Boolean(
          (focusedEntry?.rowId === rowId && focusedEntry.val) ||
          (currentRow?.paraKodu && (currentRow.paraAdi || currentRow.paraId || (currentRow.kur && Number(currentRow.kur) > 0)))
        );
        const isUnchanged = Boolean(
          (focusedEntry?.rowId === rowId && focusedEntry.val.toLowerCase() === rawTyped.toLowerCase()) ||
          (currentRow?.paraKodu && (currentRow.paraKodu || "").trim().toLowerCase() === rawTyped.toLowerCase() && (currentRow.paraAdi || currentRow.paraId))
        );

        if (isPreviouslyFilled && isUnchanged) {
          focusNextOdemeCell(rowId, "paraKodu");
          return;
        }

        // Eğer kullanıcı hiçbir şey yazmadıysa (veya sadece TL/TRY yazdıysa):
        if (!cleanTyped) {
          if (isPos) {
            focusOdemeGridCell(rowId, "adet", "select");
            return;
          }
          if (isCari) {
            const isTLMatch = (currentRow?.paraKodu || "").toUpperCase() === "TL" || (currentRow?.paraKodu || "").toUpperCase() === "TRY";
            const isZD = !isTLMatch && (isZiynetRowOrProduct(currentRow) || isDovizRowOrProduct(currentRow));
            focusOdemeGridCell(rowId, isZD ? "adet" : "miktar", "select");
            return;
          }
          setOdemeRows((prev) =>
            prev.map((r) =>
              r.id === rowId
                ? { ...r, paraKodu: "TL", paraAdi: "TÜRK LİRASI", kur: 1, milyem: "", adet: "", hasGram: "" }
                : r
            )
          );
          focusOdemeGridCell(rowId, "miktar", "select");
          return;
        }

        // Kullanıcı bir şeyler yazdı (cleanTyped dolu)
        // Uygun ödeme ürünleri ve iskontolar listesi (Veresiye hariç)
        const availableItems = allOdemeUrunler.filter((u) => {
          const k = (u.kod || "").toUpperCase().trim();
          return k !== "VERESIYE" && k !== "VERESİYE" && k !== "ACIKHESAP" && k !== "AÇIK HESAP";
        });

        const tLower = cleanTyped.toLowerCase();

        // 1. Tam kod eşleşmesi (Exact Code Match)
        const exactMatch = availableItems.find(
          (u) => (u.kod || "").trim().toLowerCase() === tLower
        );
        if (exactMatch) {
          lastModalCallerRef.current = null;
          lastOdemeRowIdRef.current = null;
          applyProductToOdemeRow(rowId, exactMatch);
          const isTLMatch = (exactMatch.kod || "").toUpperCase() === "TL" || (exactMatch.kod || "").toUpperCase() === "TRY";
          const isZD = !isTLMatch && (isZiynetRowOrProduct(exactMatch) || isDovizRowOrProduct(exactMatch));
          setTimeout(() => {
            focusOdemeGridCell(rowId, isZD ? "adet" : "miktar", "select");
          }, 30);
          return;
        }

        // 2. Kod veya Ad içeren filtreleme (Kod bölümündeki gibi hem kod hem ad)
        const matches = availableItems.filter(
          (u) =>
            (u.kod || "").toLowerCase().includes(tLower) ||
            (u.ad || "").toLowerCase().includes(tLower)
        );

        if (matches.length === 1) {
          lastModalCallerRef.current = null;
          lastOdemeRowIdRef.current = null;
          applyProductToOdemeRow(rowId, matches[0]);
          const isTLMatch = (matches[0].kod || "").toUpperCase() === "TL" || (matches[0].kod || "").toUpperCase() === "TRY";
          const isZD = !isTLMatch && (isZiynetRowOrProduct(matches[0]) || isDovizRowOrProduct(matches[0]));
          setTimeout(() => {
            focusOdemeGridCell(rowId, isZD ? "adet" : "miktar", "select");
          }, 30);
          return;
        }

        // 3. Eşleşme yoksa veya birden çok eşleşme varsa MODALI AÇ! (Tıpkı Kod bölümündeki gibi)
        lastModalCallerRef.current = "odemeLookup";
        lastOdemeRowIdRef.current = rowId;
        openOdemeUrunModal(rowId, cleanTyped);
        return;
      }
    }

    if (colKey === "kur" && (e.key === "Enter" || e.key === "Tab" || e.key === "ArrowDown" || e.key === "ArrowUp")) {
      const val = currentRow?.kur;
      if (val !== "" && val !== null && val !== undefined) {
        const num = parseDecimal(val);
        if (num > 0) {
          const gise = getGiseForOdemeRow(currentRow);
          if (gise) {
            const res = kurDegeriniSinirla(kYetki, gise, num, 4);
            if (res.degisti) {
              updateOdemeRow(rowId, "kur", res.kur);
              if (res.mesaj) showWarning(res.mesaj);
            }
          }
        }
      }
    }

    if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) {
      e.preventDefault();
      if (colIdx + 1 < totalCols) {
        focusOdemeGridCell(rowId, navCols[colIdx + 1], "select");
      } else {
        if (rowIndex < odemeRows.length - 1) {
          const nr = odemeRows[rowIndex + 1];
          setActiveOdemeRowIndex(rowIndex + 1);
          const nextNavCols = getNavigableOdemeCols(nr);
          focusOdemeGridCell(nr.id, nextNavCols[0] || "paraKodu", "select");
        } else {
          handleAddOdemeRow();
        }
      }
    } else if (e.key === "Tab" && e.shiftKey) {
      e.preventDefault();
      if (colIdx > 0) {
        focusOdemeGridCell(rowId, navCols[colIdx - 1], "select");
      } else if (rowIndex > 0) {
        const pr = odemeRows[rowIndex - 1];
        setActiveOdemeRowIndex(rowIndex - 1);
        const prevNavCols = getNavigableOdemeCols(pr);
        focusOdemeGridCell(pr.id, prevNavCols[prevNavCols.length - 1] || "kur", "select");
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (rowIndex < odemeRows.length - 1) {
        const nr = odemeRows[rowIndex + 1];
        setActiveOdemeRowIndex(rowIndex + 1);
        const nextCols = getNavigableOdemeCols(nr);
        const targetCol = nextCols.includes(colKey) ? colKey : (nextCols[Math.min(colIdx, nextCols.length - 1)] || "miktar");
        focusOdemeGridCell(nr.id, targetCol, "select");
      } else {
        handleAddOdemeRow();
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (rowIndex > 0) {
        const pr = odemeRows[rowIndex - 1];
        setActiveOdemeRowIndex(rowIndex - 1);
        const prevCols = getNavigableOdemeCols(pr);
        const targetCol = prevCols.includes(colKey) ? colKey : (prevCols[Math.min(colIdx, prevCols.length - 1)] || "miktar");
        focusOdemeGridCell(pr.id, targetCol, "select");
      }
    } else if (e.key === "ArrowRight") {
      if (isAtEnd) {
        e.preventDefault();
        if (colIdx + 1 < totalCols) {
          focusOdemeGridCell(rowId, navCols[colIdx + 1], "select");
        } else if (rowIndex < odemeRows.length - 1) {
          const nr = odemeRows[rowIndex + 1];
          setActiveOdemeRowIndex(rowIndex + 1);
          const nextNavCols = getNavigableOdemeCols(nr);
          focusOdemeGridCell(nr.id, nextNavCols[0] || "paraKodu", "select");
        } else {
          handleAddOdemeRow();
        }
      }
    } else if (e.key === "ArrowLeft") {
      if (isAtStart) {
        e.preventDefault();
        if (colIdx > 0) {
          focusOdemeGridCell(rowId, navCols[colIdx - 1], "select");
        } else if (rowIndex > 0) {
          const pr = odemeRows[rowIndex - 1];
          setActiveOdemeRowIndex(rowIndex - 1);
          const prevNavCols = getNavigableOdemeCols(pr);
          focusOdemeGridCell(pr.id, prevNavCols[prevNavCols.length - 1] || "kur", "select");
        }
      }
    }
  };

  const openOdemeUrunModal = (rowId: string, initialTerm?: string) => {
    lastOdemeRowIdRef.current = rowId;
    setActiveOdemeRowIdForUrun(rowId);
    const row = odemeRows.find((r) => r.id === rowId);
    if (row?.odemeAraciTuru === 3) {
      // Hesap seçili: Sadece İskonto modalı açılır!
      setPendingBankaRowId(rowId);
      setBankaSearchTerm(initialTerm || row.cariKod || "");
      setShowBankaModal(true);
      return;
    }
    const term = initialTerm !== undefined ? initialTerm : "";
    const cleanTerm = (term.toUpperCase() === "TL" || term.toUpperCase() === "TRY" || term.toUpperCase() === "TRL") ? "" : term;
    setOdemeSearchTerm(cleanTerm);
    setShowOdemeUrunModal(true);
    loadOdemeUrunler();
  };

  // Insert Row at specific index (Items Table)
  const handleAddRow = useCallback((afterIndex?: number) => {
    handleAddPerakendeRow(afterIndex);
  }, [handleAddPerakendeRow]);

  // Insert Row at specific index (Payment Table)
  const handleAddOdemeRow = useCallback((afterIndex?: number) => {
    if (odemeRows.length > 0) {
      const lastRow = odemeRows[odemeRows.length - 1];
      const hasPayment = Boolean(
        (lastRow.paraKodu && lastRow.paraKodu.trim() !== "" && lastRow.paraKodu.trim().toUpperCase() !== "TL") ||
        (lastRow.paraAdi && lastRow.paraAdi.trim() !== "" && lastRow.paraAdi.trim().toUpperCase() !== "TÜRK LİRASI") ||
        (lastRow.cariKod && lastRow.cariKod.trim() !== "") ||
        (lastRow.tutar && Number(lastRow.tutar) > 0) ||
        (lastRow.miktar && Number(lastRow.miktar) > 0) ||
        (lastRow.adet && Number(lastRow.adet) > 0)
      );
      if (!hasPayment) {
        setActiveOdemeRowIndex(odemeRows.length - 1);
        setTimeout(() => {
          focusOdemeGridCell(lastRow.id, "odemeAraciTuru", "select");
        }, 30);
        return false;
      }
    }
    const newRow = createEmptyOdemeRow(odemeRows.length + 1);
    const newIdx = typeof afterIndex === "number" && afterIndex >= 0 ? afterIndex + 1 : odemeRows.length;
    setOdemeRows((prev) => {
      if (typeof afterIndex === "number" && afterIndex >= 0) {
        const next = [...prev];
        next.splice(afterIndex + 1, 0, newRow);
        return next;
      }
      return [...prev, newRow];
    });

    setActiveOdemeRowIndex(newIdx);

    setTimeout(() => {
      focusOdemeGridCell(newRow.id, "odemeAraciTuru", "select");
    }, 20);
    return true;
  }, [odemeRows, focusOdemeGridCell]);

  // Delete Item Row
  const handleDeleteRow = useCallback((rowId: string) => {
    setItems((prev) => {
      const filtered = prev.filter((r, idx) => r.id !== rowId && String(idx) !== String(rowId));
      if (filtered.length === 0) {
        return [createEmptyRow()];
      }
      return filtered;
    });
  }, []);

  // Delete Payment Row
  const handleDeleteOdemeRow = useCallback((rowId: string) => {
    setOdemeRows((prev) => {
      const filtered = prev.filter((r, idx) => r.id !== rowId && String(idx) !== String(rowId));
      if (filtered.length === 0) {
        return [createEmptyOdemeRow(1)];
      }
      return filtered.map((r, idx) => ({ ...r, satirNo: idx + 1 }));
    });
  }, []);

  const handleCompleteSaleRef = useRef<((withPrint?: boolean, bypassMasakWarning?: boolean, forceOdemeFarkApprove?: boolean) => Promise<void>) | null>(null);

  // Müşteri / MASAK Detay Modalını Aç
  const openMusteriDetayModal = useCallback(() => {
    setDetayUnvan(aliciUnvan !== "NİHAİ TÜKETİCİ" ? aliciUnvan : "");
    setDetayVknTckn(aliciVknTckn !== "11111111111" ? aliciVknTckn : "");
    setDetayAdres(adres || "");
    setDetayIl(il || "");
    setDetayIlce(ilce || "");
    setDetayVergiDairesi(vergiDairesi || "");
    setDetayTelefon(telefon || "");
    setDetayEposta(eposta || "");
    setShowMusteriDetayModal(true);
  }, [aliciUnvan, aliciVknTckn, adres, il, ilce, vergiDairesi, telefon, eposta]);

  // Müşteri / MASAK Detay Bilgilerini Kaydet ve Uygula
  const handleSaveMusteriDetay = useCallback(
    (andCompleteSale: boolean = false) => {
      if (!detayUnvan.trim()) {
        showWarning("Lütfen Müşteri Adı / Ünvanını giriniz.");
        return;
      }
      const cleanTc = detayVknTckn.trim();
      if (!cleanTc || cleanTc === "11111111111") {
        showWarning("Lütfen geçerli bir TCKN (11 hane), VKN (10 hane) veya Pasaport No giriniz.");
        return;
      }
      if (!detayAdres.trim()) {
        showWarning("MASAK yasal mevzuatı uyarınca Adres bilgisi zorunludur.");
        return;
      }

      setAliciUnvan(detayUnvan.trim());
      setAliciVknTckn(cleanTc);
      setAdres(detayAdres.trim());
      setIl(detayIl.trim());
      setIlce(detayIlce.trim());
      setVergiDairesi(detayVergiDairesi.trim());
      setTelefon(detayTelefon.trim());
      setEposta(detayEposta.trim());
      const newSenaryo = detectScenario(cleanTc, undefined, detayUnvan.trim());
      setSenaryo(newSenaryo);

      setShowMusteriDetayModal(false);
      showSuccess("Müşteri ve adres bilgileri güncellendi.");

      if (andCompleteSale) {
        setTimeout(() => {
          handleCompleteSaleRef.current?.(pendingSaveWithPrint, true, true);
        }, 120);
      }
    },
    [
      detayUnvan,
      detayVknTckn,
      detayAdres,
      detayIl,
      detayIlce,
      detayVergiDairesi,
      detayTelefon,
      detayEposta,
      pendingSaveWithPrint,
      showWarning,
      showSuccess,
    ]
  );

  // Global Keyboard Shortcuts
  const handleApplyBankaTlHesabi = useCallback((data: BankaTlHesabiApplyPayload) => {
    setBankaAciklama(data.bankaAciklama);

    const newRows: OdemeRow[] = [];
    let sNo = 1;

    data.bankaSatirlari.forEach((b) => {
      const hesap = bankaHesaplari.find((x) => x.bankaId === b.bankaId);
      const row: OdemeRow = {
        ...createEmptyOdemeRow(sNo++),
        odemeAraciTuru: 3,
        bankaId: b.bankaId,
        cariKartId: b.bankaId,
        cariKod: b.hesapNo || hesap?.hesapNo || "",
        cariUnvan: b.bankaAdi || hesap?.hesapAdi || "BANKA HAVALE / EFT",
        aciklama: b.aciklama || data.bankaAciklama || hesap?.hesapAdi || "",
        paraKodu: "TL",
        paraAdi: "TÜRK LİRASI",
        kur: 1,
        miktar: b.tutar,
        tutar: b.tutar,
      };
      newRows.push(row);
    });

    if (data.vezneTutari > 0) {
      const nakitRow: OdemeRow = {
        ...createEmptyOdemeRow(sNo++),
        odemeAraciTuru: 0,
        paraKodu: "TL",
        paraAdi: "TÜRK LİRASI",
        kur: 1,
        miktar: data.vezneTutari,
        tutar: data.vezneTutari,
        aciklama: data.vezneAdi ? `Vezne Nakit (${data.vezneAdi})` : "Vezne Nakit",
      };
      newRows.push(nakitRow);
    }

    if (data.vezneId && vezneler.length > 0) {
      const targetV = vezneler.find((v) => v.id === data.vezneId);
      if (targetV) setSelectedVezne(targetV);
    }

    if (newRows.length > 0) {
      setOdemeRows(newRows);
    } else {
      setOdemeRows([createEmptyOdemeRow(1)]);
    }
  }, [bankaHesaplari]);

  const closeAllModals = useCallback(() => {
    setShowMusteriModal(false);
    setShowHistoryModal(false);
    setShowOdemeUrunModal(false);
    setShowIskontoModal(false);
    setShowPrintModal(false);
    setShowBankaTlHesabiModal(false);
    setShowMusteriDetayModal(false);
    setShowVezneModal(false);
    setShowProductLookup(false);
    setShowAyarModal(false);
    setMasakModalOpen(false);
    setShowMasakLimitWarningModal(false);
    setShowOdemeFarkConfirmModal({ show: false, andPrint: false, rawDiffTL: 0 });
  }, []);

  // Global Keyboard Shortcuts (F1, F2, F3, F4, F8, F9, F10, Ctrl+N)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCtrlN = isCtrlNEvent(e);
      if (isCtrlN) {
        if (!isDuzeltmeMode) {
          e.preventDefault();
          e.stopPropagation();
          closeAllModals();
          handleNew();
        }
        return;
      }

      // Ctrl+K veya Cmd+K: Ödeme / Tahsilat Tablosunda kalanı kapat
      if (isCtrlKEvent(e)) {
        e.preventDefault();
        e.stopPropagation();
        const focusedTr = (document.activeElement as HTMLElement | null)?.closest("tr[data-table-type='odeme']");
        const focusedRowId = focusedTr?.getAttribute("data-row-id");
        window.dispatchEvent(new CustomEvent("erp-grid-row-kapat", { detail: { rowId: focusedRowId } }));
        return;
      }

      // Shift+F5: Banka TL Hesabı Modalı
      const isShiftF5 = (e.key === "F5" || e.code === "F5" || e.keyCode === 116 || e.which === 116) && e.shiftKey;
      if (isShiftF5) {
        e.preventDefault();
        e.stopPropagation();
        setShowBankaTlHesabiModal(true);
        return;
      }

      // Escape: Banka TL Hesabı Modalı kapat
      if (e.key === "Escape" && showBankaTlHesabiModal) {
        e.preventDefault();
        setShowBankaTlHesabiModal(false);
        return;
      }

      // Eğer ekranda açık bir modal varsa diğer kısayolları çalıştırma (Shift+F5 hariç)
      if (document.querySelector(".modal.show")) {
        if (e.key === "F5" && e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          closeAllModals();
          setShowBankaTlHesabiModal(true);
          return;
        }
        return;
      }

      const activeEl = document.activeElement as HTMLElement | null;
      const isInput =
        activeEl &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.tagName === "SELECT");

      const key = e.key;
      const isF10 = key === "F10" || e.code === "F10" || e.keyCode === 121;
      const isF1 = key === "F1" || e.code === "F1" || e.keyCode === 112;
      const isF2 = key === "F2" || e.code === "F2" || e.keyCode === 113;
      const isF3 = key === "F3" || e.code === "F3" || e.keyCode === 114;
      const isF4 = key === "F4" || e.code === "F4" || e.keyCode === 115;
      const isF8 = key === "F8" || e.code === "F8" || e.keyCode === 119;
      const isF9 = key === "F9" || e.code === "F9" || e.keyCode === 120;
      const isF12 = key === "F12" || e.code === "F12" || e.keyCode === 123;

      if (isF12) {
        if (triggerAdjacentBinoculars(activeEl)) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }

      if (isF1) {
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        handleCompleteSale(false);
      } else if (isF2) {
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        if (isDuzeltmeMode && currentFaturaId) {
          handleDeleteCurrent();
        }
      } else if (isF3) {
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        if (isDuzeltmeMode) {
          handleOpenHistory();
        }
      } else if (isF4) {
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        setMusteriSearchTerm(aliciUnvan !== "NİHAİ TÜKETİCİ" ? aliciUnvan : cariKod);
        setShowMusteriModal(true);
      } else if (isF8) {
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        openMusteriDetayModal();
      } else if (isF9) {
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        handleOpenPrintPreview();
      } else if (isF10 && e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        setShowTeklifTaniModal(true);
      } else if (isF10) {
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        handleCompleteSale(true);
      } else if (e.key === "Insert" && !isInput) {
        e.preventDefault();
        e.stopPropagation();
        handleAddRow();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  });

  // Reset / New (Toolbar onNew)
  const handleNew = () => {
    if (location.search) {
      navigate(location.pathname, { replace: true });
    }
    void handleReset();
    showInfo("Form temizlendi.");
  };

  const handleReset = async () => {
    setIsRecordLockedByUser(false);
    setFisIptal(false);
    setEbelgeKilidi(null);
    fisIptalRef.current = false;
    fisKilidiRef.current = null;
    setCurrentFaturaId(null);
    setCurrentIndex(0);
    setItems([createEmptyRow()]);
    setOdemeRows([createEmptyOdemeRow(1)]);
    setActiveRowIndex(0);
    setAliciVknTckn("11111111111");
    setCariKod("");
    setAliciUnvan("NİHAİ TÜKETİCİ");
    setCariKartId(null);
    setAdres("");
    setIlce("");
    setIl("");
    setVergiDairesi("");
    setTelefon("");
    setEposta("");
    setFaturaTipi(1);
    setSenaryo("EARSIVFATURA");
    setFaturaNo("");
    setSelectedIskontoId(null);
    setBankaAciklama("");
    setIskontoOrani(0);
    setIskontoTutari(0);
    setIskontoKodu("");
    setIskontoSearchTerm("");
    setMusteriSearchTerm("");
    setProductSearchTerm("");
    setOdemeSearchTerm("");
    setMasakResult({ matches: [], searched: false });
    const def = getDefaultStatistic(1);
    if (def) {
      setIstatistikId(def.id);
      setIstatistikKodu(def.kod);
      setSelectedStatistic(def);
    } else {
      setIstatistikId(null);
      setIstatistikKodu("");
      setSelectedStatistic(null);
    }

    if (vezneler.length > 0) {
      const uv = await resolveUserVezne(vezneler);
      if (uv) setSelectedVezne(uv);
    }

    setTimeout(() => {
      if (items[0]) {
        focusGridCell(items[0].id, "barkod", "select");
      }
    }, 50);
  };

  // Quick Nihai Tüketici
  const handleSetNihaiTuketici = () => {
    setAliciVknTckn("11111111111");
    setCariKod("");
    setAliciUnvan("NİHAİ TÜKETİCİ");
    setCariKartId(null);
    setAdres("");
    setIlce("");
    setIl("");
    setVergiDairesi("");
    setTelefon("");
    setEposta("");
    setSenaryo("EARSIVFATURA");
    setMasakResult({ matches: [], searched: false });
  };

  // MASAK Sorgulama Fonksiyonu
  const handleMasakQuery = async (nameToQuery?: string, idToQuery?: string) => {
    const cleanName = (nameToQuery !== undefined ? nameToQuery : aliciUnvan || "").trim();
    const cleanId = (idToQuery !== undefined ? idToQuery : aliciVknTckn || "").replace(/\D/g, "");

    if (!cleanName && !cleanId) {
      showWarning("MASAK sorgusu yapabilmek için Müşteri Adı veya TCKN/VKN giriniz.");
      return;
    }

    try {
      setIsSearchingMasak(true);
      const res = await MasakService.sorgula({
        ad: cleanName || undefined,
        kimlikNo: cleanId || undefined,
        limit: 30,
      });

      const matches = res?.kayitlar || [];
      setMasakResult({
        queriedName: cleanName || cleanId,
        queriedId: cleanId,
        matches,
        searched: true,
      });

      if (matches.length > 0) {
        setMasakModalOpen(true);
        showError(`🚨 DİKKAT: "${cleanName || cleanId}" için MASAK listelerinde ${matches.length} eşleşme bulundu!`);
      }
    } catch (err: any) {
      showError("MASAK sorgulama sırasında hata oluştu: " + (err.message || "Bilinmeyen hata"));
    } finally {
      setIsSearchingMasak(false);
    }
  };

  const findMatchingCustomers = (
    field: "kod" | "unvan" | "vkn",
    query: string
  ): { cariler: CariKartItem[]; kayitsizlar: KayitsizMusteriItem[]; totalCount: number } => {
    const q = query.toLowerCase().trim();
    if (!q) return { cariler: [], kayitsizlar: [], totalCount: 0 };

    const matchedCariler = cariler.filter((c) => {
      if (field === "kod") {
        return (c.kod || "").toLowerCase().includes(q);
      } else if (field === "unvan") {
        return (c.ad || (c as any).unvan || "").toLowerCase().includes(q);
      } else if (field === "vkn") {
        return (c.vergiKimlikNo || "").replace(/\s+/g, "").toLowerCase().includes(q.replace(/\s+/g, ""));
      }
      return false;
    });

    const matchedKayitsizlar = kayitsizMusteriler.filter((k) => {
      if (field === "kod") {
        return false;
      } else if (field === "unvan") {
        return (k.ad || k.unvan || "").toLowerCase().includes(q);
      } else if (field === "vkn") {
        return (k.vergiKimlikNo || "").replace(/\s+/g, "").toLowerCase().includes(q.replace(/\s+/g, ""));
      }
      return false;
    });

    return {
      cariler: matchedCariler,
      kayitsizlar: matchedKayitsizlar,
      totalCount: matchedCariler.length + matchedKayitsizlar.length,
    };
  };

  // Customer selection from Modal
  const handleSelectCustomer = async (res: SelectedCustomerResult) => {
    lastModalCallerRef.current = null;

    // Eğer veresiye satırından veya veresiye işleminden müşteri seçimine gelindiyse SADECE o ödeme satırına ata, üstteki başlık cariyi ASLA DEĞİŞTİRME!
    if (pendingVeresiyeRowIdRef.current) {
      const targetRowId = pendingVeresiyeRowIdRef.current;
      pendingVeresiyeRowIdRef.current = null;
      setShowMusteriModal(false);
      setMusteriSearchTerm("");

      const rawData = res.raw as any;
      const cariKodVal = res.kod || rawData?.kod || rawData?.cariKodu || "";
      const cariUnvanVal = res.unvan || "";
      const cariIdVal = res.id || (res.type === "registered" ? res.id : null);

      let activeIdx = 0;
      let targetRowIdToFocus = "";

      setOdemeRows((prev) => {
        let found = false;
        const next = prev.map((r, idx) => {
          if (
            r.id === targetRowId ||
            (targetRowId === "auto" &&
              (r.paraKodu?.trim().toUpperCase() === "VERESIYE" ||
                r.paraAdi?.toUpperCase().includes("VERESİYE") ||
                r.paraAdi?.toUpperCase().includes("AÇIK HESAP") ||
                Boolean(r.cariKartId)))
          ) {
            found = true;
            activeIdx = idx;
            targetRowIdToFocus = r.id;
            const otherPaid = prev
              .filter(
                (x) =>
                  x.id !== r.id &&
                  x.paraKodu?.trim().toUpperCase() !== "VERESIYE" &&
                  !x.paraAdi?.toUpperCase().includes("VERESİYE") &&
                  !x.paraAdi?.toUpperCase().includes("AÇIK HESAP") &&
                  !x.cariKartId
              )
              .reduce((acc, curr) => acc + (Number(curr.tutar) || 0), 0);
            const rem = Math.max(0, parseFloat((genelToplam - otherPaid).toFixed(2)));
            const effMiktar = r.miktar && Number(r.miktar) > 0 ? r.miktar : (rem > 0 ? rem : "");
            const effTutar = r.tutar && Number(r.tutar) > 0 ? r.tutar : (rem > 0 ? rem : "");

            if (targetRowId !== "auto") {
              return {
                ...r,
                odemeAraciTuru: 1,
                cariKartId: cariIdVal,
                cariUnvan: cariUnvanVal,
                cariKod: cariKodVal,
                paraId: null,
                paraKodu: "",
                paraAdi: "",
                adet: "",
                miktar: "",
                milyem: "",
                hasGram: "",
                kur: "",
                tutar: "",
              };
            }

            return {
              ...r,
              odemeAraciTuru: 1,
              paraId: 1,
              paraKodu: cariKodVal || "VERESIYE",
              paraAdi: cariUnvanVal || "VERESİYE",
              cariKartId: cariIdVal,
              cariUnvan: cariUnvanVal,
              cariKod: cariKodVal,
              adet: "",
              miktar: effMiktar,
              milyem: "",
              hasGram: "",
              kur: 1,
              tutar: effTutar,
            };
          }
          return r;
        });

        if (!found) {
          const otherPaid = prev
            .filter(
              (x) =>
                x.paraKodu?.trim().toUpperCase() !== "VERESIYE" &&
                !x.paraAdi?.toUpperCase().includes("VERESİYE") &&
                !x.paraAdi?.toUpperCase().includes("AÇIK HESAP") &&
                !x.cariKartId
            )
            .reduce((acc, curr) => acc + (Number(curr.tutar) || 0), 0);
          const rem = Math.max(0, parseFloat((genelToplam - otherPaid).toFixed(2)));
          const emptyIdx = prev.findIndex((r) => !r.paraKodu && !r.miktar && !r.tutar);

          if (emptyIdx >= 0) {
            const copy = [...prev];
            const existingId = copy[emptyIdx].id;
            targetRowIdToFocus = existingId;
            copy[emptyIdx] = {
              ...copy[emptyIdx],
              paraId: 1,
              paraKodu: cariKodVal || "VERESIYE",
              paraAdi: cariUnvanVal || "VERESİYE",
              cariKartId: cariIdVal,
              cariUnvan: cariUnvanVal,
              cariKod: cariKodVal,
              adet: "",
              miktar: rem > 0 ? rem : "",
              milyem: "",
              hasGram: "",
              kur: 1,
              tutar: rem > 0 ? rem : "",
            };
            activeIdx = emptyIdx;
            return copy;
          }

          const newId = targetRowId !== "auto" && targetRowId ? targetRowId : `odeme-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          targetRowIdToFocus = newId;
          const newRow: OdemeRow = {
            id: newId,
            paraId: 1,
            paraKodu: cariKodVal || "VERESIYE",
            paraAdi: cariUnvanVal || "VERESİYE",
            cariKartId: cariIdVal,
            cariUnvan: cariUnvanVal,
            cariKod: cariKodVal,
            adet: "",
            miktar: rem > 0 ? rem : "",
            milyem: "",
            hasGram: "",
            kur: 1,
            tutar: rem > 0 ? rem : "",
          };
          activeIdx = prev.length;
          return [...prev, newRow];
        }

        return next;
      });

      setActiveOdemeRowIndex(activeIdx);
      if (targetRowIdToFocus) {
        requestAnimationFrame(() => focusNextOdemeCell(targetRowIdToFocus, "cariKod"));
      }

      return;
    }

    setAliciUnvan(res.unvan);
    const rawData = res.raw as any;
    const passportNo = rawData?.pasaportNo || "";
    const identVal = res.vergiKimlikNo || passportNo || "";
    setAliciVknTckn(identVal || "");
    setDetayVknTckn(identVal || "");
    const resolvedKod = res.kod || rawData?.kod || rawData?.cariKodu || "";
    setCariKod(resolvedKod);
    setAdres(res.adres || "");
    setTelefon(res.telefon || "");

    lastFocusedCariKodRef.current = resolvedKod;
    lastFocusedUnvanRef.current = res.unvan;
    lastFocusedVknRef.current = identVal;

    const autoSenaryo = (res.isMukellef || res.eFaturaPostaKutusu || rawData?.eFatura) ? "TICARIFATURA" : detectScenario(identVal, rawData, res.unvan);
    setSenaryo(autoSenaryo);
    if (identVal && identVal !== "11111111111") {
      ebelgeService.mukellefSorgula(identVal).then((mRes) => {
        if (mRes && mRes.mukellefMi) {
          setSenaryo("TICARIFATURA");
          const firstUser = mRes.kullanicilar?.[0];
          if (firstUser?.Alias) {
            setEposta((prev) => prev || firstUser.Alias);
          }
        }
      }).catch(() => { });
    }

    setOdemeRows((prev) =>
      prev.map((r) => {
        if (r.odemeAraciTuru === 1) {
          return {
            ...r,
            paraKodu: resolvedKod || "VERESIYE",
            paraAdi: res.unvan || "VERESİYE / AÇIK HESAP",
            cariKartId: res.type === "registered" ? res.id : null,
            cariUnvan: res.unvan,
            cariKod: resolvedKod,
          };
        }
        return r;
      })
    );

    let lookups = cariLookups;
    if (!lookups) {
      try {
        lookups = await CariService.getLookups();
        setCariLookups(lookups);
      } catch { }
    }

    const resolvedVd =
      res.vergiDairesi ||
      rawData?.vergiDairesi ||
      lookups?.vergiDairesiList?.find((x) => x.id === rawData?.vergiDairesiId)?.ad ||
      "";
    const resolvedIl =
      res.il ||
      rawData?.il ||
      lookups?.ilList?.find((x) => x.id === rawData?.ilId)?.ad ||
      "";
    const resolvedIlce =
      res.ilce ||
      rawData?.ilce ||
      lookups?.ilceList?.find((x) => x.id === rawData?.ilceId)?.ad ||
      "";
    const resolvedAdres = res.adres || rawData?.adres || "";
    const resolvedTelefon = res.telefon || rawData?.telefon || "";
    const resolvedEposta = res.eFaturaPostaKutusu || res.eposta || rawData?.eposta || "";

    setVergiDairesi(resolvedVd);
    setDetayVergiDairesi(resolvedVd);
    setIl(resolvedIl);
    setDetayIl(resolvedIl);
    setIlce(resolvedIlce);
    setDetayIlce(resolvedIlce);
    setAdres(resolvedAdres);
    setDetayAdres(resolvedAdres);
    setTelefon(resolvedTelefon);
    setDetayTelefon(resolvedTelefon);
    setEposta(resolvedEposta);
    setDetayEposta(resolvedEposta);
    setDetayUnvan(res.unvan);
    setDetayVknTckn(identVal);
    if ((res as any).kimlikBelgeTuru !== undefined && (res as any).kimlikBelgeTuru !== null) {
      setDetayKimlikBelgeTuru(Number((res as any).kimlikBelgeTuru));
    } else if (passportNo) {
      setDetayKimlikBelgeTuru(1);
    } else {
      setDetayKimlikBelgeTuru(0);
    }
    if ((res as any).kimlikDegistirmeNedeni) {
      setDetayKimlikDegistirmeNedeni((res as any).kimlikDegistirmeNedeni);
    }
    if ((res as any).kimlikBelgeData) {
      setDetayKimlikBelgeData((res as any).kimlikBelgeData);
      setDetayKimlikBelgeMime((res as any).kimlikBelgeMime || null);
      setDetayKimlikBelgeDosyaAdi((res as any).kimlikBelgeDosyaAdi || null);
    }

    if (res.type === "registered" && res.id) {
      setCariKartId(res.id);
    } else {
      setCariKartId(null);
    }

    setShowMusteriModal(false);
    setMusteriSearchTerm("");

    // MASAK Kontrolü (1. Kontrol Noktası: Kişi Seçildiğinde / Sorgulandığında)
    const activeStat = selectedStatistic || statisticList.find((s) => (istatistikId && s.id === istatistikId) || (istatistikKodu && s.kod === istatistikKodu)) || getDefaultStatistic(faturaTipi as 0 | 1);
    const isGayriResmi = activeStat && Number(activeStat.fisDizaynTipi) === 1;

    // "MASAK uyarısı versin" işaretsizse müşteri seçilirken otomatik sorgu / uyarı açılmaz; kayıttaki kontrol sürer
    if (isMasakKontroluVar && kYetkiRef.current.masakUyarisi && !isGayriResmi && res.unvan && !isAnonymousCustomerName(res.unvan)) {
      void handleMasakQuery(res.unvan, res.vergiKimlikNo);
    } else {
      setMasakResult({ matches: [], searched: false });
    }

    if (isMasakLimitExceeded) {
      const cleanVkn = (res.vergiKimlikNo || "").trim();
      const isMissingInfo =
        !cleanVkn ||
        cleanVkn === "11111111111" ||
        isAnonymousCustomerName(res.unvan) ||
        !res.adres?.trim();
      if (isMissingInfo) {
        setShowMasakLimitWarningModal(true);
      }
    }
  };

  // GİB'den ad gelince müşteri seçilmiş gibi otomatik MASAK kontrolü (handleSelectCustomer ile aynı koşullar)
  gibSonrasiRef.current = (ad: string, no: string) => {
    const activeStat = selectedStatistic || statisticList.find((s) => (istatistikId && s.id === istatistikId) || (istatistikKodu && s.kod === istatistikKodu)) || getDefaultStatistic(faturaTipi as 0 | 1);
    const isGayriResmi = activeStat && Number(activeStat.fisDizaynTipi) === 1;
    if (isMasakKontroluVar && kYetkiRef.current.masakUyarisi && !isGayriResmi && ad && !isAnonymousCustomerName(ad)) {
      void handleMasakQuery(ad, no);
    } else {
      setMasakResult({ matches: [], searched: false });
    }
    if (isMasakLimitExceeded && !adres.trim()) {
      setShowMasakLimitWarningModal(true);
    }
  };

  /**
   * e-Fatura listesinde ad yoksa GİB'den (e-Belge'deki sorgu, musteriGibAd.ts): ad; boşsa vergi dairesi, il, ilçe dolar
   * (docs/GIB_BUTON_IL_ILCE_YOL_HARITASI.md). Ad yalnız boşken ya da önceki seçimden / sorgudan kalmışken yazılır;
   * kasiyerin elle yazdığı ada dokunulmaz.
   */
  const gibdenAdDoldur = async (no: string, sira: number) => {
    const guncelMi = () => sira === uzakSorguSiraRef.current && aliciVknDegerRef.current.replace(/\D/g, "") === no;
    try {
      const sonuc = await gibService.vknSorgu(no);
      if (!guncelMi()) return;
      const ad = gibAdi(sonuc);
      if (sonuc.sonuc !== "BULUNDU" || !ad) {
        showWarning(`${no} numarası GİB'de kayıtlı değil. Numarayı kontrol edin.`);
        return;
      }
      const vd = (sonuc.vergiDairesi || "").trim();
      if (vd) {
        setVergiDairesi((v) => v || vd);
        setDetayVergiDairesi((v) => v || vd);
      }
      const gIl = (sonuc.il || "").trim();
      const gIlce = (sonuc.ilce || "").trim();
      if (gIl) {
        setIl((v) => v || gIl);
        setDetayIl((v) => v || gIl);
      }
      if (gIlce) {
        setIlce((v) => v || gIlce);
        setDetayIlce((v) => v || gIlce);
      }
      const ilUyari = sonuc.ilIlceUyari ? ` · ${sonuc.ilIlceUyari}` : "";
      // Kasiyer ad yazdıysa ona dokunulmaz; diğer bilgiler yine dolar
      if (!adYazilabilir(aliciUnvanDegerRef.current, lastFocusedUnvanRef.current, isAnonymousCustomerName)) {
        showSuccess(`GİB kaydı bulundu: ${ad} (yazdığınız ad korundu)${ilUyari}`);
        return;
      }
      setAliciUnvan(ad);
      setDetayUnvan(ad);
      lastFocusedUnvanRef.current = ad;
      if (ilUyari) showWarning(`Müşteri adı GİB'den alındı: ${ad}${ilUyari}`);
      else showSuccess(`Müşteri adı GİB'den alındı: ${ad}`);
      gibSonrasiRef.current(ad, no);
    } catch (err: any) {
      if (!guncelMi()) return;
      showWarning(err?.message || "GİB sorgusu yapılamadı.");
    }
  };

  // GİB düğmesi (TC kutusunda MASAK'ın yanında): sorgu yalnız buna basınca yapılır (docs/GIB_BUTON_IL_ILCE_YOL_HARITASI.md K2)
  const [gibSorgulaniyor, setGibSorgulaniyor] = useState(false);
  const gibDugmesineBasildi = async () => {
    setGibSorgulaniyor(true);
    try {
      await handleVknLookup(aliciVknDegerRef.current, true);
    } finally {
      setGibSorgulaniyor(false);
    }
  };

  // E-Belge / GİB / Cari / Kayıtsız Müşteri TCKN/VKN Sorgulama
  const handleVknLookup = useCallback(async (inputVal: string, isEnterOrBlur = false) => {
    const cleanVal = (inputVal || "").replace(/\D/g, "").slice(0, 11);
    if (!cleanVal) {
      setAliciVknTckn("");
      setDetayVknTckn("");
      setCariKod("");
      setAliciUnvan(DEFAULT_CUSTOMER_NAME);
      setDetayUnvan(DEFAULT_CUSTOMER_NAME);
      setCariKartId(null);
      lastFocusedCariKodRef.current = "";
      lastFocusedUnvanRef.current = "";
      lastFocusedVknRef.current = "";
      setAdres("");
      setDetayAdres("");
      setTelefon("");
      setDetayTelefon("");
      setEposta("");
      setDetayEposta("");
      setVergiDairesi("");
      setDetayVergiDairesi("");
      setIl("");
      setDetayIl("");
      setIlce("");
      setDetayIlce("");
      setSenaryo("EARSIVFATURA");
      return;
    }

    // 1. 10 veya 11 hane ise Birebir Eşleşme Kontrolü
    if (cleanVal.length === 10 || cleanVal.length === 11) {
      const exactCari = cariler.find((c) => (c.vergiKimlikNo || "").replace(/\D/g, "") === cleanVal);
      if (exactCari) {
        void handleSelectCustomer({
          type: "registered",
          id: exactCari.id,
          kod: exactCari.kod,
          unvan: exactCari.ad || (exactCari as any).unvan || "",
          vergiKimlikNo: exactCari.vergiKimlikNo || cleanVal,
          adres: exactCari.adres || "",
          telefon: exactCari.telefon || "",
          isMukellef: Boolean((exactCari as any).eFatura || (exactCari as any).eFaturaPostaKutusu || (exactCari as any).isMukellef),
          raw: exactCari,
        });
        lastFocusedVknRef.current = cleanVal;
        return;
      }

      const exactKayitsiz = kayitsizMusteriler.find((k) => (k.vergiKimlikNo || "").replace(/\D/g, "") === cleanVal);
      if (exactKayitsiz) {
        void handleSelectCustomer({
          type: "unregistered",
          id: null,
          kod: "",
          unvan: exactKayitsiz.ad || exactKayitsiz.unvan || "",
          vergiKimlikNo: exactKayitsiz.vergiKimlikNo || cleanVal,
          adres: exactKayitsiz.adres || "",
          telefon: exactKayitsiz.telefon || "",
          raw: exactKayitsiz,
        });
        lastFocusedVknRef.current = cleanVal;
        return;
      }

      // Uzak sorgu (GİB düğmesiyle) yalnız kontrol hanesi tutan numarayla yapılır;
      // bu arada numara değiştiyse eski sorgunun yanıtı yok sayılır
      const sira = ++uzakSorguSiraRef.current;
      const guncelMi = () => sira === uzakSorguSiraRef.current && aliciVknDegerRef.current.replace(/\D/g, "") === cleanVal;
      const uzak = uzakSorguYapilir(cleanVal);
      if (!uzak) showWarning(`${cleanVal} numarasının kontrol hanesi tutmuyor; GİB'e sorulmadı. Numarayı kontrol edin.`);
      if (uzak) {
        // GİB / GİP Mukellef Sorgulama (10 veya 11 hane ise)
        try {
          const res = await ebelgeService.mukellefSorgula(cleanVal);
          if (!guncelMi()) return;
          if (res && res.mukellefMi && res.kullanicilar && res.kullanicilar.length > 0) {
            const title = (res.kullanicilar[0].Title || "").trim();
            if (title) {
              setAliciUnvan(title);
              setDetayUnvan(title);
              setDetayVknTckn(cleanVal);
              setAliciVknTckn(cleanVal);
              setCariKod("");
              setCariKartId(null);
              lastFocusedCariKodRef.current = "";
              lastFocusedUnvanRef.current = title;
              lastFocusedVknRef.current = cleanVal;
              setSenaryo("TICARIFATURA"); // GİP'te kayıtlı e-Fatura mükellefi ise otomatik e-Fatura
              if (res.kullanicilar[0].Alias) {
                setEposta(res.kullanicilar[0].Alias);
                setDetayEposta(res.kullanicilar[0].Alias);
              }
              try {
                const adrRes = await ebelgeService.aliciAdresleri(cleanVal);
                if (guncelMi() && Array.isArray(adrRes) && adrRes.length > 0) {
                  const first = adrRes[0];
                  const comb = [first.adres, first.ilce, first.il].filter(Boolean).join(" ");
                  if (comb) {
                    setAdres(comb);
                    setDetayAdres(comb);
                  }
                  if (first.telefon) {
                    setTelefon(first.telefon);
                    setDetayTelefon(first.telefon);
                  }
                  if (first.vergiDairesi) {
                    setVergiDairesi(first.vergiDairesi);
                    setDetayVergiDairesi(first.vergiDairesi);
                  }
                  if (first.il) {
                    setIl(first.il);
                    setDetayIl(first.il);
                  }
                  if (first.ilce) {
                    setIlce(first.ilce);
                    setDetayIlce(first.ilce);
                  }
                }
              } catch { }
              return;
            }
          }
        } catch { }

        if (!guncelMi()) return;
      }

      // Hem DB'de hem GİP'te yoksa
      setCariKod("");
      setAliciUnvan(DEFAULT_CUSTOMER_NAME);
      setDetayUnvan(DEFAULT_CUSTOMER_NAME);
      setCariKartId(null);
      lastFocusedCariKodRef.current = "";
      lastFocusedUnvanRef.current = "";
      lastFocusedVknRef.current = cleanVal;
      setAdres("");
      setDetayAdres("");
      setTelefon("");
      setDetayTelefon("");
      setEposta("");
      setDetayEposta("");
      setVergiDairesi("");
      setDetayVergiDairesi("");
      setIl("");
      setDetayIl("");
      setIlce("");
      setDetayIlce("");
      setSenaryo("EARSIVFATURA");
      // e-Fatura listesinde ad yoksa GİB'den (şahıs TCKN'leri dahil); düğme dönerken beklenir
      if (uzak) await gibdenAdDoldur(cleanVal, sira);
      return;
    }

    // 2. 10 haneden kısa ise ve Enter / Blur yapılmışsa arama modalı aç
    if (isEnterOrBlur && cleanVal.length >= 2) {
      const { cariler: mc, kayitsizlar: mk, totalCount } = findMatchingCustomers("vkn", cleanVal);
      if (totalCount === 1) {
        if (mc.length === 1) {
          const single = mc[0];
          void handleSelectCustomer({
            type: "registered",
            id: single.id,
            kod: single.kod,
            unvan: single.ad || (single as any).unvan || "",
            vergiKimlikNo: single.vergiKimlikNo || cleanVal,
            adres: single.adres || "",
            telefon: single.telefon || "",
            isMukellef: Boolean((single as any).eFatura || (single as any).eFaturaPostaKutusu || (single as any).isMukellef),
            raw: single,
          });
          lastFocusedVknRef.current = single.vergiKimlikNo || cleanVal;
          return;
        } else if (mk.length === 1) {
          const singleK = mk[0];
          void handleSelectCustomer({
            type: "unregistered",
            id: null,
            kod: "",
            unvan: singleK.ad || singleK.unvan || "",
            vergiKimlikNo: singleK.vergiKimlikNo || cleanVal,
            adres: singleK.adres || "",
            telefon: singleK.telefon || "",
            raw: singleK,
          });
          lastFocusedVknRef.current = singleK.vergiKimlikNo || cleanVal;
          return;
        }
      } else if (totalCount > 1) {
        lastModalCallerRef.current = "vkn";
        setMusteriSearchTerm(cleanVal);
        setCariSearchField("vkn");
        setShowMusteriModal(true);
        return;
      }
    }

    // Kullanıcı yazmaya / silmeye devam ediyor (10 haneden az), arama yapmadan eski cariyi temizle
    setCariKod("");
    setAliciUnvan(DEFAULT_CUSTOMER_NAME);
    setDetayUnvan(DEFAULT_CUSTOMER_NAME);
    setCariKartId(null);
    lastFocusedCariKodRef.current = "";
    lastFocusedUnvanRef.current = "";
  }, [cariler, kayitsizMusteriler, findMatchingCustomers, handleSelectCustomer, gibdenAdDoldur]);

  // Cari Kodu Arama / Doğrulama
  const handleCariKodLookup = useCallback((inputVal: string, isEnterOrBlur = false) => {
    const val = (inputVal || "").trim();
    if (!val) {
      setCariKod("");
      setAliciUnvan(DEFAULT_CUSTOMER_NAME);
      setDetayUnvan(DEFAULT_CUSTOMER_NAME);
      setCariKartId(null);
      lastFocusedCariKodRef.current = "";
      return;
    }
    const exact = cariler.find((c) => (c.kod || "").toLowerCase() === val.toLowerCase());
    if (exact) {
      void handleSelectCustomer({
        type: "registered",
        id: exact.id,
        kod: exact.kod,
        unvan: exact.ad || (exact as any).unvan || "",
        vergiKimlikNo: exact.vergiKimlikNo || "",
        adres: exact.adres || "",
        telefon: exact.telefon || "",
        raw: exact,
      });
      lastFocusedCariKodRef.current = exact.kod || "";
      return;
    }
    const { cariler: mc, totalCount } = findMatchingCustomers("kod", val);
    if (totalCount === 1 && mc.length === 1) {
      const single = mc[0];
      void handleSelectCustomer({
        type: "registered",
        id: single.id,
        kod: single.kod,
        unvan: single.ad || (single as any).unvan || "",
        vergiKimlikNo: single.vergiKimlikNo || "",
        adres: single.adres || "",
        telefon: single.telefon || "",
        raw: single,
      });
      lastFocusedCariKodRef.current = single.kod || "";
      return;
    }
    if (isEnterOrBlur) {
      if (totalCount > 1) {
        lastModalCallerRef.current = "cariKod";
        setMusteriSearchTerm(val);
        setCariSearchField("kod");
        setShowMusteriModal(true);
      } else {
        // Yoksa boşalt
        setCariKod("");
        setAliciUnvan(DEFAULT_CUSTOMER_NAME);
        setDetayUnvan(DEFAULT_CUSTOMER_NAME);
        setCariKartId(null);
        lastFocusedCariKodRef.current = "";
      }
    }
  }, [cariler, findMatchingCustomers, handleSelectCustomer]);

  // F9: Doğrudan Fiş Yazdırma (Önizlemesiz ve Chrome dialogsuz)
  const handleDirectPrintF9 = async () => {
    if (!validItems || validItems.length === 0) {
      showWarning("Fişte herhangi bir veri bulunmamaktadır. Boş fiş yazdırılamaz!");
      return;
    }
    const previewSatirlar: PerakendeFaturaSatiriItem[] = validItems.map((r, idx) => {
      const isZD = isKalemZiynetOrDoviz(r);
      const effMiktar = isZD ? (parseDecimal(r.adet) || parseDecimal(r.miktar) || 1) : (parseDecimal(r.miktar) || 1);
      return {
        satirNo: idx + 1,
        altinUrunId: r.altinUrunId || null,
        barkod: r.barkod || null,
        urunAdi: r.urunAdi || "",
        ayar: r.ayar || null,
        miktar: effMiktar,
        birim: r.birim || (isZD ? "Adet" : "Gr"),
        gram: Number(r.gram) || 0,
        hasGram: Number(r.hasGram) || 0,
        birimFiyat: Number(r.birimFiyat) || 0,
        tutar: Number(r.tutar) || 0,
        kdvOrani: Number(r.kdvOrani) || 0,
        kdvTutari: Number(r.kdvTutari) || 0,
        toplamTutar: Number(r.toplamTutar) || 0,
      };
    });

    const previewFatura: PerakendeFaturaModel = {
      faturaId: currentFaturaId || 1,
      vezneId: selectedVezne?.id || 1,
      vezneKod: selectedVezne?.kod || user?.cashierCode || "01",
      vezneAd: selectedVezne?.ad || "Ana Vezne",
      faturaNo: faturaNo || `PRF-${new Date().getFullYear()}-00001`,
      ettn: "FD5AA22A-A68D-4B2E-87CF-E958E3800001",
      tarih: `${tarih}T${saat}:00`,
      faturaTipi: faturaTipi || 1,
      senaryo: senaryo || "EARSIVFATURA",
      cariKartId: cariKartId || null,
      cariKod: cariKod || null,
      cariUnvan: aliciUnvan || null,
      aliciVknTckn: (aliciVknTckn || "").replace(/\D/g, "") || "11111111111",
      aliciUnvan: aliciUnvan || "NİHAİ TÜKETİCİ",
      adres: adres || "",
      ilce: ilce || "",
      il: il || "",
      vergiDairesi: vergiDairesi || "",
      eposta: eposta || "",
      telefon: telefon || "",
      paraId: 1,
      paraKodu: "TL",
      kur: 1,
      araToplam: araToplam,
      toplamKdv: toplamKdv,
      iskontoId: selectedIskonto?.iskontoId || null,
      iskontoKodu: selectedIskonto?.kod || selectedIskonto?.tanim || null,
      iskontoOrani: iskontoOrani,
      iskontoTutari: iskontoTutari,
      genelToplam: genelToplam,
      istatistikId: istatistikId || null,
      istatistikKodu: (istatistikKodu || "").trim() || null,
      eBelgeDurumu: 0,
      satirlar: previewSatirlar,
      odemeler: fisOdemeSatirlari(odemeRows),
    };

    const resolved = resolveEffectivePrinter({
      pageType: "perakende",
      tip: faturaTipi,
      vezne: selectedVezne,
      user,
      printers,
    });
    // Bu terminalde seçilmiş yerel yazıcı tanımlardan önce gelir (Döviz F10 sırası; ortak alan denetimi 19.11.2026, #54)
    const yerel = terminalYazicisiCoz(printers);
    const isPos = yerel.tanim ? yerel.tanim.belgeYaziciModu !== 0 : resolved.recommendedPrintType === "POS";
    try {
      const fisCikti = await perakendeFisHtml(previewFatura, isPos ? "80" : "A4");
      const sonuc = await fisiYazdir(fisCikti, {
        printerName: yerel.ad || resolved.printer?.cihazAdi || resolved.printer?.ad || resolved.printerName || null,
        copies: yerel.ad ? 1 : resolved.kopyaSayisi || 1,
        isPos,
      });
      if (sonuc.success) {
        showSuccess("✅ Fiş doğrudan yazıcıya gönderildi.");
      } else {
        showWarning(`⚠️ Fiş yazdırılamadı: ${sonuc.message}`);
      }
    } catch (err: any) {
      showWarning(`⚠️ Fiş yazdırılamadı: ${err?.message || "bilinmeyen hata"}`);
    }
  };

  // Toolbar Yazdır / İncele: Fiş / Fatura Önizleme Modalı Aç
  const handleOpenPrintPreview = () => {
    if (printedFatura) {
      const hasLines = printedFatura.satirlar && printedFatura.satirlar.length > 0;
      if (!hasLines) {
        showWarning("Fişte herhangi bir veri bulunmamaktadır. Boş fiş yazdırılamaz!");
        return;
      }
      setIsPendingDirectPrint(false);
      setShowPrintModal(true);
      return;
    }
    if (!validItems || validItems.length === 0) {
      showWarning("Fişte herhangi bir veri bulunmamaktadır. Boş fiş yazdırılamaz!");
      return;
    }
    const previewSatirlar: PerakendeFaturaSatiriItem[] = validItems.map((r, idx) => {
      const isZD = isKalemZiynetOrDoviz(r);
      const effMiktar = isZD ? (parseDecimal(r.adet) || parseDecimal(r.miktar) || 1) : (parseDecimal(r.miktar) || 1);
      return {
        satirNo: idx + 1,
        altinUrunId: r.altinUrunId || null,
        barkod: r.barkod || null,
        urunAdi: r.urunAdi || "",
        ayar: r.ayar || null,
        miktar: effMiktar,
        birim: r.birim || (isZD ? "Adet" : "Gr"),
        gram: Number(r.gram) || 0,
        hasGram: Number(r.hasGram) || 0,
        birimFiyat: Number(r.birimFiyat) || 0,
        tutar: Number(r.tutar) || 0,
        kdvOrani: Number(r.kdvOrani) || 0,
        kdvTutari: Number(r.kdvTutari) || 0,
        toplamTutar: Number(r.toplamTutar) || 0,
      };
    });

    const previewFatura: PerakendeFaturaModel = {
      faturaId: currentFaturaId || 1,
      vezneId: selectedVezne?.id || 1,
      vezneKod: selectedVezne?.kod || user?.cashierCode || "01",
      vezneAd: selectedVezne?.ad || "Ana Vezne",
      faturaNo: faturaNo || `PRF-${new Date().getFullYear()}-00001`,
      ettn: "FD5AA22A-A68D-4B2E-87CF-E958E3800001",
      tarih: `${tarih}T${saat}:00`,
      faturaTipi: faturaTipi || 1,
      senaryo: senaryo || "EARSIVFATURA",
      cariKartId: cariKartId || null,
      cariKod: cariKod || null,
      cariUnvan: aliciUnvan || null,
      aliciVknTckn: (aliciVknTckn || "").replace(/\D/g, "") || "11111111111",
      aliciUnvan: aliciUnvan || "NİHAİ TÜKETİCİ",
      adres: adres || "",
      ilce: ilce || "",
      il: il || "",
      vergiDairesi: vergiDairesi || "",
      eposta: eposta || "",
      telefon: telefon || "",
      paraId: 1,
      paraKodu: "TL",
      kur: 1,
      araToplam: araToplam,
      toplamKdv: toplamKdv,
      iskontoId: selectedIskonto?.iskontoId || null,
      iskontoKodu: selectedIskonto?.kod || selectedIskonto?.tanim || null,
      iskontoOrani: iskontoOrani,
      iskontoTutari: iskontoTutari,
      genelToplam: genelToplam,
      istatistikId: istatistikId || null,
      istatistikKodu: (istatistikKodu || "").trim() || null,
      eBelgeDurumu: 0,
      satirlar: previewSatirlar,
      odemeler: fisOdemeSatirlari(odemeRows),
    };
    setPrintedFatura(previewFatura);
    setIsPendingDirectPrint(false);
    setShowPrintModal(true);
  };

  // Complete Sale & Save Invoice
  const handleCompleteSale = async (
    withPrint: boolean = false,
    bypassMasakWarning: boolean = false,
    forceOdemeFarkApprove: boolean = false
  ) => {
    handleCompleteSaleRef.current = handleCompleteSale;
    if (isSubmittingRef.current) return;
    if (isDuzeltmeMode && fisKilidiRef.current) {
      showWarning(fisKilidiRef.current);
      return;
    }

    if (isDuzeltmeMode && isRecordLockedByUser) {
      showError("Bu fiş başka bir kullanıcıya aittir; yalnızca kendi kayıtlarınızı görüntüleyebilir veya düzeltebilirsiniz.");
      return;
    }

    // MASAK Malvarlığı Dondurulanlar Bloke Kontrolü (Kesinlikle Kayıt Yapılamaz!)
    if (isMasakKontroluVar && isMasakBlocked) {
      showError(
        `⛔ İŞLEM ENGELLENDİ: "${masakResult.queriedName || aliciUnvan}" MASAK Malvarlığı Dondurulanlar listesindedir! Bu kişi/kuruluş için fatura/fiş kaydedilemez.`
      );
      setMasakModalOpen(true);
      return;
    }

    if (validItems.length === 0) {
      return;
    }

    const cleanVkn = (aliciVknTckn || "").replace(/\D/g, "");

    if (!aliciUnvan.trim()) {
      showError("Alıcı Ünvanı / Müşteri Adı boş bırakılamaz!");
      return;
    }

    const missingBankaRow = (odemeRows || []).find(
      (r) => r && r.odemeAraciTuru === 3 && !r.bankaId && (!r.cariKod || !r.cariKod.trim())
    );
    if (missingBankaRow) {
      showWarning("Banka / Hesap türü seçilen satırda lütfen bir banka hesabı seçiniz!");
      focusOdemeGridCell(missingBankaRow.id, "cariKod", "select");
      return;
    }

    // Fiş Toplamı ve Ödeme Kontrolü:
    const rawDiffTL = parseFloat((genelToplam - totalOdemeTutar).toFixed(2));
    const hasVeresiye = (odemeRows || []).some(
      (r) =>
        r && (
          r.paraKodu?.trim().toUpperCase() === "VERESIYE" ||
          r.paraAdi?.toUpperCase().includes("VERESİYE") ||
          r.paraAdi?.toUpperCase().includes("AÇIK HESAP")
        )
    );

    if (rawDiffTL < -0.05) {
      showError(
        `⛔ Ödeme / tahsilat tutarı (${totalOdemeTutar.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ₺), fiş genel toplamından (${genelToplam.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ₺) fazladır! Aradaki ${(Math.abs(rawDiffTL)).toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ₺ eksi (-) farkı lütfen düzeltiniz.`
      );
      return;
    }

    // Veresiye varsa Cari Kart zorunluluğu: satırda veya başlıkta kayıtlı bir cari kart olmalıdır
    const anonymousVeresiye = (odemeRows || []).find(
      (r) =>
        r && (
          (r.paraKodu?.trim().toUpperCase() === "VERESIYE" ||
            r.paraAdi?.toUpperCase().includes("VERESİYE") ||
            r.paraAdi?.toUpperCase().includes("AÇIK HESAP")) &&
          !r.cariKartId &&
          (!cariKartId || aliciUnvan.trim() === "NİHAİ TÜKETİCİ")
        )
    );

    if (anonymousVeresiye) {
      showWarning("Veresiye / Açık hesap tutarı kaydedebilmek için lütfen satıra veya başlığa ait kayıtlı bir Müşteri / Cari seçiniz!");
      pendingVeresiyeRowIdRef.current = anonymousVeresiye.id;
      setMusteriSearchTerm(aliciUnvan !== "NİHAİ TÜKETİCİ" ? aliciUnvan : cariKod);
      setShowMusteriModal(true);
      return;
    }

    // MASAK Kontrolü (2. Kontrol Noktası: Kaydederken limit aşıyorsa uyarır, Fiş Dizayn Tipi = 1 ise gayriresmi işlem olduğundan sınır ve kontrol çalışmaz)
    const activeStat = selectedStatistic || statisticList.find((s) => (istatistikId && s.id === istatistikId) || (istatistikKodu && s.kod === istatistikKodu)) || getDefaultStatistic(faturaTipi as 0 | 1);
    const isGayriResmi = activeStat && Number(activeStat.fisDizaynTipi) === 1;

    if (isMasakLimitExceeded) {
      const isMissingInfo =
        !cleanVkn ||
        cleanVkn === "11111111111" ||
        isAnonymousCustomerName(aliciUnvan) ||
        !adres.trim();

      if (isMissingInfo) {
        setPendingSaveWithPrint(withPrint);
        setShowMasakLimitWarningModal(true);
        return;
      }

      if (!bypassMasakWarning) {
        setPendingSaveWithPrint(withPrint);
        setShowMasakConfirmModal(true);
        return;
      }
    }

    // POS cihazı tahsilatı (docs/POS_ENTEGRASYON_YOL_HARITASI.md, K28): satışta fiş ÖNCE kaydedilir (numara oluşur),
    // POS satırları SONRA cihazdan çekilir; bilgi fişine fatura numarası böyle gider. Ret / vazgeçmede fiş kayıtlı kalır (K29).
    // Entegrasyon kapalıysa ya da veznenin cihazı yoksa hiçbir şey sormadan geçer.
    const posIstegi = (belgeId: number | null, belgeNo: string | null) => ({
      belgeTuru: "perakende" as const,
      belgeNo,
      belgeTipi: senaryo === "EARSIVFATURA" ? ("earsiv" as const) : ("efatura" as const),
      belgeId,
      kayitSonrasi: !currentFaturaId,
      vezneId: selectedVezne?.id ?? null,
      aliciAd: aliciUnvan.trim(),
      aliciVkn: cleanVkn || null,
      // Nakit / havale / cari satırları cihaza "ödenmiş" gider; cihaz yalnız kart tutarını çeker
      pesinOdemeler: odemeRows
        .filter((r) => r.odemeAraciTuru !== 2 && (parseDecimal(r.tutar) || 0) > 0)
        .map((r) => ({ tur: r.odemeAraciTuru === 1 ? ("cari" as const) : r.odemeAraciTuru === 3 ? ("havale" as const) : ("nakit" as const), tutar: parseDecimal(r.tutar) || 0 })),
      satirlar: odemeRows
        .filter((r) => r.odemeAraciTuru === 2)
        .map((r) => ({ kimlik: r.id, tutar: parseDecimal(r.tutar) || 0, posCihaziId: r.posCihaziId || r.bankaId || null })),
      // Cihazdaki bilgi fişinde kalemler: ürün adı, miktar, KDV dahil satır toplamı
      kalemler: validItems.map((item) => {
        const isZD = isKalemZiynetOrDoviz(item);
        const miktar = isZD ? (parseDecimal(item.adet) || parseDecimal(item.miktar) || 1) : (parseDecimal(item.miktar) || 1);
        const tutar = Math.round(miktar * (parseDecimal(item.birimFiyat) || 0) * 100) / 100;
        const kdvOrani = parseDecimal(item.kdvOrani) || 0;
        return { ad: [item.urunAdi || "Ürün", item.ayar ? `${item.ayar} ayar` : ""].filter(Boolean).join(" "), miktar, tutar: Math.round((tutar + tutar * kdvOrani / 100) * 100) / 100, kdvOrani };
      }),
    });

    // Ödeme tablosu satır kurlarının kur yetkisine (Var, Yok, Esnek, Yüzde) göre denetimi
    const kurSatirlari = odemeRows
      .filter((r) => {
        const isTL = (r.paraKodu || "").trim().toUpperCase() === "TL" || (r.paraKodu || "").trim().toUpperCase() === "TRY" || r.odemeAraciTuru === 2;
        return !isTL && (parseDecimal(r.tutar) > 0 || parseDecimal(r.miktar) > 0 || parseDecimal(r.adet) > 0);
      })
      .map((r, i) => {
        const gise = getGiseForOdemeRow(r);
        return {
          etiket: `Ödeme ${i + 1}. satır (${r.paraKodu || "Döviz"}) kuru`,
          gise,
          kur: parseDecimal(r.kur) || (gise?.kur ?? 1),
        };
      });

    if (kurSatirlari.length > 0) {
      const devam = kurOnayi(kYetkiRef.current, kurSatirlari, (m) => showError(m));
      if (!devam) return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const payloadSatirlar: SavePerakendeFaturaSatiriPayload[] = validItems.map((item) => {
        const isBarkodlu = Boolean(item.isBarkodlu || item.altinUrunId || (item.barkod && String(item.barkod).trim() && item.urunTipi === undefined));
        const isZD = !isBarkodlu && isKalemZiynetOrDoviz(item);
        const effectiveAdet = parseDecimal(item.adet) || 1;
        const effectiveMiktar = isZD
          ? (parseDecimal(item.adet) || parseDecimal(item.miktar) || 1)
          : (parseDecimal(item.miktar) || 1);
        return {
          altinUrunId: item.altinUrunId,
          barkod: item.barkod,
          urunAdi: item.urunAdi || "Altın Ürün",
          ayar: item.ayar,
          adet: effectiveAdet,
          miktar: effectiveMiktar,
          birim: item.birim,
          gram: parseDecimal(item.gram) || 0,
          hasGram: parseDecimal(item.hasGram) || 0,
          birimFiyat: parseDecimal(item.birimFiyat) || 0,
          paraKodu: (item.paraKodu || (isBarkodlu ? "USD" : "TL")).trim().toUpperCase(),
          kur: parseDecimal(item.kur) || 1,
          tutar: parseDecimal(item.tutar) || parseDecimal(item.toplamTutar) || 0,
          kdvOrani: 0,
        };
      });

      // kartlar: cihazdan dönen bankaya göre belirlenen muhasebe POS kartı (yalnızca seçili olandan farklıysa dolu gelir)
      const odemeleriHazirla = (kartlar: Record<string, PosKarti>): SavePerakendeFaturaOdemePayload[] => odemeRows
        .filter((r) => parseDecimal(r.tutar) > 0 || parseDecimal(r.miktar) > 0 || parseDecimal(r.adet) > 0 || r.cariKartId || (r.cariKod && r.cariKod.trim() !== ""))
        .map((r, idx) => {
          const posKarti = kartlar[r.id];
          const isZD = isZiynetRowOrProduct(r) || isDovizRowOrProduct(r);
          const effectiveAdet = isZD ? (parseDecimal(r.adet) || parseDecimal(r.miktar) || 0) : null;
          const effectiveMiktar = isZD ? (parseDecimal(r.adet) || parseDecimal(r.miktar) || 0) : (r.miktar !== "" && r.miktar !== null && r.miktar !== undefined ? parseDecimal(r.miktar) : null);
          return {
            satirNo: idx + 1,
            odemeAraciTuru: r.odemeAraciTuru || 0,
            cariKartId: r.odemeAraciTuru === 1 ? (r.cariKartId || null) : null,
            posCihaziId: r.odemeAraciTuru === 2 ? (posKarti?.posCihaziId || r.posCihaziId || r.bankaId || null) : null,
            cariKod: posKarti?.kod || r.cariKod || null,
            cariUnvan: r.cariUnvan || null,
            paraId: r.paraId ?? null,
            paraKodu: r.paraKodu || "TL",
            paraAdi: posKarti?.ad || r.paraAdi || (r.paraKodu === "TL" ? "TÜRK LİRASI" : ""),
            adet: effectiveAdet,
            miktar: effectiveMiktar,
            milyem: !isZD && r.milyem !== "" && r.milyem !== null && r.milyem !== undefined ? parseDecimal(r.milyem) : null,
            hasGram: r.hasGram !== "" && r.hasGram !== null && r.hasGram !== undefined ? parseDecimal(r.hasGram) : null,
            kur: parseDecimal(r.kur) || 1,
            tutar: parseDecimal(r.tutar) || 0,
          };
        });
      let payloadOdemeler = odemeleriHazirla({});

      if (payloadOdemeler.length === 0 && genelToplam > 0) {
        payloadOdemeler = [{
          satirNo: 1,
          odemeAraciTuru: 0,
          cariKartId: null,
          posCihaziId: null,
          cariKod: null,
          cariUnvan: null,
          paraId: 1,
          paraKodu: "TL",
          paraAdi: "TÜRK LİRASI",
          adet: null,
          miktar: genelToplam,
          milyem: null,
          hasGram: null,
          kur: 1,
          tutar: genelToplam,
        }];
      }

      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const liveTarih = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const liveSaat = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
      const finalTarihStr = isDuzeltmeMode ? `${tarih}T${saat}:00` : `${liveTarih}T${liveSaat}:00`;

      const payload: SavePerakendeFaturaPayload = {
        faturaId: currentFaturaId,
        vezneId: selectedVezne?.id || 1,
        faturaNo: faturaNo.trim(),
        tarih: finalTarihStr,
        faturaTipi,
        senaryo,
        cariKartId,
        aliciVknTckn: cleanVkn || "11111111111",
        aliciUnvan: aliciUnvan.trim(),
        adres: adres.trim() || undefined,
        ilce: ilce.trim() || undefined,
        il: il.trim() || undefined,
        vergiDairesi: vergiDairesi.trim() || undefined,
        telefon: telefon.trim() || undefined,
        eposta: eposta.trim() || undefined,
        paraId: 1, // TL
        kur: 1.0,
        istatistikId: istatistikId || null,
        istatistikKodu: (istatistikKodu || "").trim() || null,
        bankaAciklama: bankaAciklama.trim() || undefined,
        kimlikDegistirmeNedeni: detayKimlikDegistirmeNedeni.trim() || undefined,
        kimlikBelgeData: detayKimlikBelgeData || undefined,
        kimlikBelgeMime: detayKimlikBelgeMime || undefined,
        kimlikBelgeDosyaAdi: detayKimlikBelgeDosyaAdi || undefined,
        iskontoId: selectedIskontoId,
        iskontoKodu: iskontoKodu || (selectedIskonto ? selectedIskonto.kod || "" : ""),
        iskontoOrani: calculatedIskontoOrani,
        iskontoTutari: calculatedIskontoTutari,
        satirlar: payloadSatirlar,
        odemeler: payloadOdemeler,
      };

      const result = await PerakendeService.createInvoice(payload);
      const kayitliId: number | null = result?.faturaId ?? currentFaturaId ?? null;
      const kayitliNo: string | null = result?.faturaNo || payload.faturaNo || null;

      // Kart, fiş kaydedildikten sonra çekilir (K28)
      const posSonuc = faturaTipi === 1 ? await pos.tahsilEt(posIstegi(kayitliId, kayitliNo)) : { tamam: true, kartlar: {} as Record<string, PosKarti> };
      if (Object.keys(posSonuc.kartlar).length > 0) {
        // Cihazdan dönen banka başka bir muhasebe POS kartına eşliyse fiş o kartla güncellenir (K15)
        await PerakendeService.createInvoice({ ...payload, faturaId: kayitliId, faturaNo: kayitliNo || payload.faturaNo, odemeler: odemeleriHazirla(posSonuc.kartlar) });
      }
      await pos.kaydedildi("perakende", kayitliId, kayitliNo);
      if (!posSonuc.tamam) {
        // Fiş kayıtlı kalır; ödeme satırı düzeltilip yeniden kaydedilir (K29). e-Belge bu haliyle gönderilmez (K30).
        showWarning(`Fiş ${kayitliNo || ""} kaydedildi ancak POS tahsilatı alınmadı. Ödeme satırını düzeltip yeniden kaydedin.`);
        if (kayitliId) await handleSelectInvoiceForEdit(kayitliId);
        return;
      }

      let printSuccess = true;
      let printErrorMessage = "";
      if (withPrint) {
        // Önizlemesiz doğrudan yerel sessiz yazdırma servisine (localhost:5050) gönder
        const resolved = resolveEffectivePrinter({
          pageType: "perakende",
          tip: faturaTipi,
          vezne: selectedVezne,
          user,
          printers,
        });
        // Bu terminalde seçilmiş yerel yazıcı tanımlardan önce gelir (Döviz F10 sırası; ortak alan denetimi 19.11.2026, #54)
        const yerel = terminalYazicisiCoz(printers);
        const isPos = yerel.tanim ? yerel.tanim.belgeYaziciModu !== 0 : resolved.recommendedPrintType === "POS";
        // Fiş firmanın şablonundan basılır; vezne tanımlarında Müşteri Tanı Formu Yazıcısı seçiliyse F10'da Yazıcı sorma açılır.
        const hasMusteriTaniPrinter = Boolean(
          selectedVezne?.musteriTaniFormuYaziciVar && selectedVezne?.musteriTaniFormuYaziciId
        );

        let finalPrinterName = yerel.ad || resolved.printer?.cihazAdi || resolved.printer?.ad || resolved.printerName || null;
        let selectedTaniPrinterId: number | null = null;
        let shouldPrintFis = true;
        if (hasMusteriTaniPrinter) {
          const secim = await new Promise<MusteriTaniYaziciSecimSonucu | null>((resolve) => {
            setTaniYaziciPrompt({
              defaultFisYaziciId: yerel.tanim?.id ?? resolved.printer?.id ?? null,
              defaultMusteriTaniYaziciId: Number(selectedVezne!.musteriTaniFormuYaziciId),
              musteriUnvan:
                aliciUnvan &&
                aliciUnvan.trim() !== "" &&
                aliciUnvan.trim().toUpperCase() !== "NİHAİ TÜKETİCİ" &&
                !aliciUnvan.toUpperCase().includes("İSİM BEYAN EDİLMEMİŞTİR")
                  ? aliciUnvan
                  : undefined,
              resolve,
            });
          });
          if (!secim) {
            shouldPrintFis = false;
          } else {
            if (secim.fisYaziciId) {
              const pObj = printers.find((p) => Number(p.id) === Number(secim.fisYaziciId));
              if (pObj) {
                finalPrinterName = pObj.cihazAdi || pObj.ad || finalPrinterName;
              }
            }
            selectedTaniPrinterId = secim.musteriTaniYaziciId;
          }
        }

        if (shouldPrintFis) {
          try {
            const fisCikti = await perakendeFisHtml(result || payload, isPos ? "80" : "A4");
            const sonuc = await fisiYazdir(fisCikti, {
              printerName: finalPrinterName,
              copies: yerel.ad ? 1 : resolved.kopyaSayisi || 1,
              isPos,
            });
            if (!sonuc.success) {
              printSuccess = false;
              printErrorMessage = sonuc.message;
              showWarning(`⚠️ Fiş veritabanına kaydedildi ANCAK YAZICIDAN ÇIKTI ALINAMADI: ${sonuc.message}`);
            }
          } catch (printErr: any) {
            printSuccess = false;
            printErrorMessage = printErr?.message || "bilinmeyen hata";
            showWarning(`⚠️ Fiş veritabanına kaydedildi ANCAK YAZICIDAN ÇIKTI ALINAMADI: ${printErrorMessage}`);
          }
        }

        // 2. Yazıcı: Müşteri Tanı Formu (Gerçek / Tüzel / Dernek-Vakıf-Sendika otomatik)
        if (shouldPrintFis && selectedTaniPrinterId) {
          try {
            await printMusteriTaniFormu({
              input: {
                cariKartId,
                unvan: aliciUnvan,
                vergiKimlikNo: aliciVknTckn,
                adres,
                ilce,
                il,
                telefon,
                eposta,
                vergiDairesi,
                tarih,
              },
              printerId: selectedTaniPrinterId,
            });
          } catch {
            // Müşteri tanı formu yazdırma hatası fiş kaydını geri almaz
          }
        }
      }

      if (isDuzeltmeMode) {
        // Fiş düzenlenince otomatik son kayıt açılsın
        const res: any = await PerakendeService.listInvoices({ limit: 500 });
        const rawList = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
        if (rawList.length > 0) {
          const mappedList: PerakendeFaturaListItem[] = rawList.map((f: any) => ({
            faturaId: Number(f.faturaId ?? f.FATURA_ID) || 0,
            vezneId: f.vezneId ?? f.VEZNE_ID ?? null,
            vezneKod: f.vezneKod || f.VEZNE_KOD || "",
            vezneAd: f.vezneAd || f.VEZNE_AD || "",
            faturaNo: f.faturaNo || f.FATURA_NO || "",
            ettn: f.ettn || f.ETTN || "",
            tarih: f.tarih || f.TARIH || new Date().toISOString(),
            faturaTipi: Number(f.faturaTipi ?? f.FATURA_TIPI) === 0 ? 0 : 1,
            senaryo: f.senaryo || f.SENARYO || "EARSIVFATURA",
            cariKartId: f.cariKartId ?? f.CARI_KART_ID ?? null,
            cariKod: f.cariKod || f.CARI_KOD || null,
            cariUnvan: f.cariUnvan || f.CARI_UNVAN || null,
            aliciVknTckn: f.aliciVknTckn || f.ALICI_VKN_TCKN || "",
            aliciUnvan: f.aliciUnvan || f.ALICI_UNVAN || "",
            adres: f.adres || f.ADRES || "",
            ilce: f.ilce || f.ILCE || "",
            il: f.il || f.IL || "",
            vergiDairesi: f.vergiDairesi || f.VERGI_DAIRESI || "",
            eposta: f.eposta || f.EPOSTA || "",
            telefon: f.telefon || f.TELEFON || "",
            paraId: Number(f.paraId ?? f.PARA_ID) || 1,
            paraKodu: f.paraKodu || f.PARA_KODU || "TL",
            kur: Number(f.kur ?? f.KUR) || 1.0,
            araToplam: Number(f.araToplam ?? f.ARA_TOPLAM) || 0,
            toplamKdv: Number(f.toplamKdv ?? f.TOPLAM_KDV) || 0,
            iskontoId: f.iskontoId ?? f.ISKONTO_ID ?? null,
            iskontoKodu: f.iskontoKodu || f.ISKONTO_KODU || null,
            iskontoOrani: Number(f.iskontoOrani ?? f.ISKONTO_ORANI) || 0,
            iskontoTutari: Number(f.iskontoTutari ?? f.ISKONTO_TUTARI) || 0,
            genelToplam: Number(f.genelToplam ?? f.GENEL_TOPLAM) || 0,
            eBelgeDurumu: Number(f.eBelgeDurumu ?? f.E_BELGE_DURUMU) || 0,
            iptal: Boolean(f.iptal),
            gibStatuKodu: f.gibStatuKodu || f.GIB_STATU_KODU || null,
            ekleyenId: f.ekleyenId ?? f.EKLEYEN_ID ?? null,
            eklemeZamani: f.eklemeZamani || f.EKLEME_ZAMANI || null,
          })).sort((a, b) => (Number(a.faturaId) || 0) - (Number(b.faturaId) || 0));

          const curUserId = Number(user?.id) || 1;
      const curVezneId = user?.vezneId ? Number(user.vezneId) : 0;
      const hasOnlyOwn = !user?.isSysAdmin && (user?.hasOnlyOwnRecordsPerm || kYetki.kendiKayitlari);
      const filteredList = mappedList.filter((f) => {
        if (!hasOnlyOwn) return true;
        const kId = Number(f.ekleyenId || 0);
        const vId = Number(f.vezneId || 0);
        return kId === curUserId || (curVezneId > 0 && vId === curVezneId);
      });
      setHistoryList(filteredList);
        }
        if (await ebFis.kaydedildi(result?.faturaId, true)) return;
        if (withPrint) {
          // Düzeltme modunda F10 ile yazdırılınca aynı fişte kalınır, sayfa sıfırlanmaz
          if (result?.faturaId) {
            setCurrentFaturaId(Number(result.faturaId));
          }
          if (result?.faturaNo) {
            setFaturaNo(result.faturaNo);
          }
          if (printSuccess) {
            showSuccess("✅ Fiş başarıyla güncellendi ve doğrudan yazıcıya gönderildi.");
          }
        } else {
          handleReset();
          showSuccess("Fiş düzeltmesi başarıyla kaydedildi.");
        }
      } else {
        if (await ebFis.kaydedildi(result?.faturaId, true)) return;
        if (withPrint) {
          handleReset();
          if (printSuccess) {
            showSuccess("✅ Fiş başarıyla kaydedildi ve doğrudan yazıcıya gönderildi.");
          }
        } else {
          handleReset();
          showSuccess("Satış başarıyla kaydedildi.");
        }
      }
    } catch (err: any) {
      const msg =
        err.response?.data?.message || err.message || "Fatura ve satış kaydedilirken bir hata oluştu.";
      showError(msg);
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };
  handleCompleteSaleRef.current = handleCompleteSale;

  // Invoices History (Toolbar onSearch / F3)
  const handleOpenHistory = async () => {
    const ilkFiltre = varsayilanDurbunFiltresi();
    historyAcilisRef.current = true;
    setHistoryFiltre(ilkFiltre);
    setShowHistoryModal(true);
    setHistoryLoading(true);
    try {
      const res: any = await PerakendeService.listInvoices({
        ...durbunSorguParametreleri(ilkFiltre),
        search: historySearch.trim() || undefined,
        limit: DURBUN_SINIRI + 1,
      });
      const rawList = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
      const mappedList: PerakendeFaturaListItem[] = rawList.map((f: any) => ({
        faturaId: Number(f.faturaId ?? f.FATURA_ID) || 0,
        vezneId: f.vezneId ?? f.VEZNE_ID ?? null,
        vezneKod: f.vezneKod || f.VEZNE_KOD || "",
        vezneAd: f.vezneAd || f.VEZNE_AD || "",
        faturaNo: f.faturaNo || f.FATURA_NO || "",
        ettn: f.ettn || f.ETTN || "",
        tarih: f.tarih || f.TARIH || new Date().toISOString(),
        faturaTipi: Number(f.faturaTipi ?? f.FATURA_TIPI) === 0 ? 0 : 1,
        senaryo: f.senaryo || f.SENARYO || "EARSIVFATURA",
        cariKartId: f.cariKartId ?? f.CARI_KART_ID ?? null,
        cariKod: f.cariKod || f.CARI_KOD || null,
        cariUnvan: f.cariUnvan || f.CARI_UNVAN || null,
        aliciVknTckn: f.aliciVknTckn || f.ALICI_VKN_TCKN || "",
        aliciUnvan: f.aliciUnvan || f.ALICI_UNVAN || "",
        adres: f.adres || f.ADRES || "",
        ilce: f.ilce || f.ILCE || "",
        il: f.il || f.IL || "",
        vergiDairesi: f.vergiDairesi || f.VERGI_DAIRESI || "",
        eposta: f.eposta || f.EPOSTA || "",
        telefon: f.telefon || f.TELEFON || "",
        paraId: Number(f.paraId ?? f.PARA_ID) || 1,
        paraKodu: f.paraKodu || f.PARA_KODU || "TL",
        kur: Number(f.kur ?? f.KUR) || 1.0,
        araToplam: Number(f.araToplam ?? f.ARA_TOPLAM) || 0,
        toplamKdv: Number(f.toplamKdv ?? f.TOPLAM_KDV) || 0,
        iskontoId: f.iskontoId ?? f.ISKONTO_ID ?? null,
        iskontoKodu: f.iskontoKodu || f.ISKONTO_KODU || null,
        iskontoOrani: Number(f.iskontoOrani ?? f.ISKONTO_ORANI) || 0,
        iskontoTutari: Number(f.iskontoTutari ?? f.ISKONTO_TUTARI) || 0,
        genelToplam: Number(f.genelToplam ?? f.GENEL_TOPLAM) || 0,
        eBelgeDurumu: Number(f.eBelgeDurumu ?? f.E_BELGE_DURUMU) || 0,
        iptal: Boolean(f.iptal),
        gibStatuKodu: f.gibStatuKodu || f.GIB_STATU_KODU || null,
        ekleyenId: f.ekleyenId ?? f.EKLEYEN_ID ?? null,
        eklemeZamani: f.eklemeZamani || f.EKLEME_ZAMANI || null,
      })).sort((a, b) => (Number(a.faturaId) || 0) - (Number(b.faturaId) || 0));

      const curUserId = Number(user?.id) || 1;
      const curVezneId = user?.vezneId ? Number(user.vezneId) : 0;
      const hasOnlyOwn = !user?.isSysAdmin && (user?.hasOnlyOwnRecordsPerm || kYetki.kendiKayitlari);
      const filteredList = mappedList.filter((f) => {
        if (!hasOnlyOwn) return true;
        const kId = Number(f.ekleyenId || 0);
        const vId = Number(f.vezneId || 0);
        return kId === curUserId || (curVezneId > 0 && vId === curVezneId);
      });
      const sinirli = sinirUygula(filteredList, DURBUN_SINIRI, perakendeDurbunYeniOnce);
      setHistoryList(sinirli.liste);
      setHistoryTasti(sinirli.tasti);
    } catch (err: any) {
      showError("Faturalar aranırken hata oluştu: " + (err.message || ""));
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleSearchHistory = async () => {
    setHistoryLoading(true);
    try {
      const res: any = await PerakendeService.listInvoices({
        ...durbunSorguParametreleri(historyFiltre),
        search: historySearch.trim() || undefined,
        limit: DURBUN_SINIRI + 1,
      });
      const rawList = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
      const mappedList: PerakendeFaturaListItem[] = rawList.map((f: any) => ({
        faturaId: Number(f.faturaId ?? f.FATURA_ID) || 0,
        vezneId: f.vezneId ?? f.VEZNE_ID ?? null,
        vezneKod: f.vezneKod || f.VEZNE_KOD || "",
        vezneAd: f.vezneAd || f.VEZNE_AD || "",
        faturaNo: f.faturaNo || f.FATURA_NO || "",
        ettn: f.ettn || f.ETTN || "",
        tarih: f.tarih || f.TARIH || new Date().toISOString(),
        faturaTipi: Number(f.faturaTipi ?? f.FATURA_TIPI) === 0 ? 0 : 1,
        senaryo: f.senaryo || f.SENARYO || "EARSIVFATURA",
        cariKartId: f.cariKartId ?? f.CARI_KART_ID ?? null,
        aliciVknTckn: f.aliciVknTckn || f.ALICI_VKN_TCKN || "",
        aliciUnvan: f.aliciUnvan || f.ALICI_UNVAN || "",
        adres: f.adres || f.ADRES || "",
        ilce: f.ilce || f.ILCE || "",
        il: f.il || f.IL || "",
        vergiDairesi: f.vergiDairesi || f.VERGI_DAIRESI || "",
        eposta: f.eposta || f.EPOSTA || "",
        telefon: f.telefon || f.TELEFON || "",
        paraId: Number(f.paraId ?? f.PARA_ID) || 1,
        paraKodu: f.paraKodu || f.PARA_KODU || "TL",
        kur: Number(f.kur ?? f.KUR) || 1.0,
        araToplam: Number(f.araToplam ?? f.ARA_TOPLAM) || 0,
        toplamKdv: Number(f.toplamKdv ?? f.TOPLAM_KDV) || 0,
        iskontoId: f.iskontoId ?? f.ISKONTO_ID ?? null,
        iskontoKodu: f.iskontoKodu || f.ISKONTO_KODU || null,
        iskontoOrani: Number(f.iskontoOrani ?? f.ISKONTO_ORANI) || 0,
        iskontoTutari: Number(f.iskontoTutari ?? f.ISKONTO_TUTARI) || 0,
        genelToplam: Number(f.genelToplam ?? f.GENEL_TOPLAM) || 0,
        eBelgeDurumu: Number(f.eBelgeDurumu ?? f.E_BELGE_DURUMU) || 0,
        iptal: Boolean(f.iptal),
        gibStatuKodu: f.gibStatuKodu || f.GIB_STATU_KODU || null,
        ekleyenId: f.ekleyenId ?? f.EKLEYEN_ID ?? null,
        eklemeZamani: f.eklemeZamani || f.EKLEME_ZAMANI || null,
      })).sort((a, b) => (Number(a.faturaId) || 0) - (Number(b.faturaId) || 0));

      const curUserId = Number(user?.id) || 1;
      const curVezneId = user?.vezneId ? Number(user.vezneId) : 0;
      const hasOnlyOwn = !user?.isSysAdmin && (user?.hasOnlyOwnRecordsPerm || kYetki.kendiKayitlari);
      const filteredList = mappedList.filter((f) => {
        if (!hasOnlyOwn) return true;
        const kId = Number(f.ekleyenId || 0);
        const vId = Number(f.vezneId || 0);
        return kId === curUserId || (curVezneId > 0 && vId === curVezneId);
      });
      const sinirli = sinirUygula(filteredList, DURBUN_SINIRI, perakendeDurbunYeniOnce);
      setHistoryList(sinirli.liste);
      setHistoryTasti(sinirli.tasti);
    } catch (err: any) {
      showError("Filtreleme hatası: " + (err.message || ""));
    } finally {
      setHistoryLoading(false);
    }
  };

  // Filtre değişince gecikmeli sunucu araması (açılıştaki sıfırlama zaten yüklüyor, onu atla)
  useEffect(() => {
    if (!showHistoryModal) return;
    if (historyAcilisRef.current) {
      historyAcilisRef.current = false;
      return;
    }
    const t = setTimeout(() => { void handleSearchHistory(); }, 350);
    return () => clearTimeout(t);
  }, [historyFiltre]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load single invoice by ID
  const handleSelectInvoiceForEdit = async (id: number) => {
    try {
      const inv: any = await PerakendeService.getInvoiceById(id);
      if (!inv) {
        showError("Fatura detayları getirilemedi.");
        return;
      }

      setCurrentFaturaId(inv.faturaId);
      setFaturaNo(inv.faturaNo || "");
      // İptal işareti ve e-Belge kilidi (sunucu getInvoiceById: iptal, ebelgeKilidi)
      const iptalMi = Boolean(inv.iptal);
      const kilit: string | null = iptalMi ? "Bu perakende fişi iptal edilmiş; değiştirilemez." : (inv.ebelgeKilidi || null);
      setFisIptal(iptalMi);
      setEbelgeKilidi(kilit);
      fisIptalRef.current = iptalMi;
      fisKilidiRef.current = kilit;
      if (kilit) showWarning(kilit);

      // Kendi kayıtları yetkisi denetimi
      // Kendi kayıtları yetkisi denetimi: Sınırsız yetkili olmayan kullanıcılar fiş düzeltme ekranında vezne kayıtlarını pasif olarak görür, düzenleyemez
      const hasOnlyOwn = !user?.isSysAdmin && (user?.hasOnlyOwnRecordsPerm || kYetki.kendiKayitlari);
      const isOwner = !hasOnlyOwn;
      const lockedByUser = !isOwner;
      setIsRecordLockedByUser(lockedByUser);
      if (lockedByUser) {
        showError("Kayıt Kilitli (Pasif Mod): Yetkiniz doğrultusunda vezne kayıtlarını yalnızca pasif olarak görüntüleyebilirsiniz; düzenleme ve silme yetkiniz bulunmamaktadır.");
      }
      // Düzeltmede fişin kendi veznesi (sunucu da kaydın veznesini korur); yeni fişte kullanıcının veznesine döner
      if (inv.vezneId) {
        setSelectedVezne(vezneler.find((v) => v.id === Number(inv.vezneId)) ?? ({ id: Number(inv.vezneId), kod: inv.vezneKod || String(inv.vezneId), ad: inv.vezneAd || "" } as VezneItem));
      }
      if (inv.tarih) {
        setTarih(inv.tarih.substring(0, 10));
        setSaat(inv.tarih.substring(11, 16) || "12:00");
      }
      setFaturaTipi(Number(inv.faturaTipi ?? inv.FATURA_TIPI) === 0 ? 0 : 1);
      setSenaryo(inv.senaryo || "EARSIVFATURA");
      setAliciVknTckn(inv.aliciVknTckn || "11111111111");
      setAliciUnvan(inv.aliciUnvan || "NİHAİ TÜKETİCİ");
      setCariKartId(inv.cariKartId || null);
      setAdres(inv.adres || "");
      setIlce(inv.ilce || "");
      setIl(inv.il || "");
      setVergiDairesi(inv.vergiDairesi || "");
      setTelefon(inv.telefon || "");
      setEposta(inv.eposta || "");
      if (inv.kimlikBelgeTuru !== undefined && inv.kimlikBelgeTuru !== null) {
        setDetayKimlikBelgeTuru(Number(inv.kimlikBelgeTuru));
      }
      setDetayKimlikDegistirmeNedeni(inv.kimlikDegistirmeNedeni || "");
      setDetayKimlikBelgeData(inv.kimlikBelgeData || null);
      setDetayKimlikBelgeMime(inv.kimlikBelgeMime || null);
      setDetayKimlikBelgeDosyaAdi(inv.kimlikBelgeDosyaAdi || null);
      setBankaAciklama(inv.bankaAciklama || "");
      setSelectedIskontoId(inv.iskontoId ?? inv.ISKONTO_ID ?? null);
      setIskontoKodu(inv.iskontoKodu || inv.ISKONTO_KODU || "");
      setIskontoOrani(Number(inv.iskontoOrani ?? inv.ISKONTO_ORANI) || 0);
      setIskontoTutari(Number(inv.iskontoTutari ?? inv.ISKONTO_TUTARI) || 0);

      const invTip = Number(inv.faturaTipi ?? inv.FATURA_TIPI) === 0 ? 0 : 1;
      const loadedStatId = inv.istatistikId ?? inv.ISTATISTIK_ID ?? null;
      const loadedStatKod = inv.istatistikKodu || inv.ISTATISTIK_KODU || "";
      if (loadedStatId || loadedStatKod) {
        setIstatistikId(loadedStatId);
        setIstatistikKodu(loadedStatKod);
        const st = statisticList.find((s) => (loadedStatId && s.id === loadedStatId) || (loadedStatKod && s.kod === loadedStatKod));
        if (st) setSelectedStatistic(st);
      } else {
        const def = getDefaultStatistic(invTip);
        if (def) {
          setIstatistikId(def.id);
          setIstatistikKodu(def.kod);
          setSelectedStatistic(def);
        }
      }

      if (inv.cariKod || inv.CARI_KOD) {
        setCariKod(inv.cariKod || inv.CARI_KOD);
      } else if (inv.cariKartId) {
        try {
          const c = cariler.find((x) => x.id === inv.cariKartId) || (await CariService.getCariKartById(inv.cariKartId));
          if (c?.kod) setCariKod(c.kod);
          else if ((c as any)?.cariKodu) setCariKod((c as any).cariKodu);
        } catch {
          setCariKod("");
        }
      } else {
        setCariKod("");
      }

      let finalLoadedItems: CartLineItem[] = [];
      const rawSatirlar: any[] = inv.satirlar || inv.SATIRLAR || [];
      if (rawSatirlar && rawSatirlar.length > 0) {
        finalLoadedItems = rawSatirlar.map((s: any) => {
          const isBarkodlu = Boolean((s.altinUrunId ?? s.ALTIN_URUN_ID) || (s.barkod || s.BARKOD));
          const rawMiktar = s.miktar ?? s.MIKTAR;
          const rawGram = s.gram ?? s.GRAM;
          const miktar = parseDecimal(rawMiktar) || parseDecimal(rawGram) || 1;
          const birimFiyat = parseDecimal(s.birimFiyat ?? s.BIRIM_FIYAT) || 0;
          const loadedParaKodu = (s.paraKodu || s.PARA_KODU || (isBarkodlu ? "USD" : "TL")).trim().toUpperCase();
          const loadedKur = parseDecimal(s.kur ?? s.KUR) || (loadedParaKodu === "TL" || loadedParaKodu === "TRY" ? 1 : (getKurForProduct({ kod: loadedParaKodu, urunTipi: 0 }, invTip) || 1));
          const isForeign = loadedParaKodu !== "" && loadedParaKodu !== "TL" && loadedParaKodu !== "TRY" && loadedParaKodu !== "TRL";
          const rawAdet = s.adet ?? s.ADET;
          const isZD = !isBarkodlu && isKalemZiynetOrDoviz({
            urunAdi: s.urunAdi || s.URUN_ADI,
            barkod: s.barkod || s.BARKOD,
            ayar: s.ayar || s.AYAR,
            birim: s.birim || s.BIRIM,
            urunTipi: s.urunTipi ?? s.URUN_TIPI,
            isBarkodlu,
          });
          const effectiveAdet = rawAdet != null && rawAdet !== "" ? rawAdet : (isZD && rawMiktar != null && rawMiktar !== "" ? rawMiktar : 1);
          const effectiveMiktar = isZD
            ? ""
            : (isBarkodlu && parseDecimal(rawGram) > 0 && (!rawMiktar || Number(rawMiktar) === 1)
              ? String(parseDecimal(rawGram))
              : (rawMiktar != null ? String(rawMiktar) : (miktar != null ? String(miktar) : "")));

          const baseCnt = isBarkodlu ? (parseDecimal(effectiveAdet) || 1) : (isZD ? (parseDecimal(effectiveAdet) || 1) : (parseDecimal(effectiveMiktar) || 1));
          const calcTutar = isForeign ? Math.round(baseCnt * birimFiyat * loadedKur * 100) / 100 : Math.round(baseCnt * birimFiyat * 100) / 100;
          const tutar = parseDecimal(s.tutar ?? s.TUTAR) || calcTutar;
          const kdvOrani = 0;
          const kdvTutari = 0;
          const toplamTutar = parseDecimal(s.toplamTutar ?? s.TOPLAM_TUTAR ?? s.grandTotal) || tutar;

          return {
            id: makeId(),
            altinUrunId: s.altinUrunId ?? s.ALTIN_URUN_ID ?? null,
            barkod: s.barkod || s.BARKOD || "",
            urunAdi: s.urunAdi || s.URUN_ADI || "Altın Ürün",
            ayar: s.ayar || s.AYAR || "14K",
            adet: effectiveAdet,
            miktar: effectiveMiktar,
            birim: s.birim || s.BIRIM || (isZD ? "Adet" : "Gram"),
            gram: parseDecimal(s.gram ?? s.GRAM) || 0,
            hasGram: parseDecimal(s.hasGram ?? s.HAS_GRAM) || 0,
            birimFiyat,
            paraKodu: loadedParaKodu,
            kur: loadedKur,
            tutar,
            kdvOrani,
            kdvTutari,
            toplamTutar,
            isBarkodlu,
          };
        });
        setItems(finalLoadedItems);
      } else {
        const invGenelToplam = Number(inv.genelToplam ?? inv.GENEL_TOPLAM) || 0;
        const invAraToplam = Number(inv.araToplam ?? inv.ARA_TOPLAM) || invGenelToplam;
        const invToplamKdv = Number(inv.toplamKdv ?? inv.TOPLAM_KDV) || 0;

        if (invGenelToplam > 0 || invAraToplam > 0) {
          finalLoadedItems = [
            {
              id: makeId(),
              altinUrunId: null,
              barkod: "",
              urunAdi: "Perakende Satış",
              ayar: "14K",
              miktar: 1,
              birim: "Adet",
              gram: 0,
              hasGram: 0,
              birimFiyat: invAraToplam,
              tutar: invAraToplam,
              kdvOrani: invAraToplam > 0 && invToplamKdv > 0 ? Math.round((invToplamKdv / invAraToplam) * 100) : 0,
              kdvTutari: invToplamKdv,
              toplamTutar: invGenelToplam || invAraToplam,
            },
          ];
          setItems(finalLoadedItems);
        } else {
          finalLoadedItems = [createEmptyRow()];
          setItems(finalLoadedItems);
        }
      }

      // Ödeme Satırlarını Yükle (ODEMELER)
      const rawOdemeler: any[] = inv.odemeler || inv.ODEMELER || inv.odemeSatirlari || [];
      if (rawOdemeler && rawOdemeler.length > 0) {
        const loadedOdemeler: OdemeRow[] = rawOdemeler.map((o: any, idx: number) => {
          const rawKod = (o.paraKodu || o.PARA_KODU || "").trim();
          let rowParaAdi = (o.paraAdi || o.PARA_ADI || "").trim();
          const rowCariId = o.cariKartId ?? o.CARI_KART_ID ?? null;
          const rowPosId = o.posCihaziId ?? o.POS_CIHAZI_ID ?? o.bankaId ?? o.BANKA_ID ?? null;
          let rowCariKod = (o.cariKod || o.CARI_KOD || "").trim();
          let rowCariUnvan = (o.cariUnvan || o.CARI_UNVAN || "").trim();

          const oat = o.odemeAraciTuru !== undefined && o.odemeAraciTuru !== null
            ? Number(o.odemeAraciTuru)
            : (rowPosId ? 2 : (rowCariId ? 1 : (rowParaAdi?.toUpperCase().includes("POS") || rowParaAdi?.toUpperCase().includes("KREDİ KARTI") ? 2 : 0)));

          if (oat === 2) {
            if (posCihazlari && posCihazlari.length > 0) {
              const matchedPos = posCihazlari.find((p) =>
                (rowPosId && p.posCihaziId === rowPosId) ||
                (rowCariKod && (p.kod || "").trim().toLowerCase() === rowCariKod.toLowerCase()) ||
                (rowParaAdi && (p.ad || "").trim().toLowerCase() === rowParaAdi.toLowerCase())
              );
              if (matchedPos) {
                if (!rowCariKod) rowCariKod = matchedPos.kod || "";
                if (!rowParaAdi || rowParaAdi === "KREDİ KARTI / POS") rowParaAdi = matchedPos.ad || "KREDİ KARTI / POS";
              }
            }
          } else if (rowCariId && (!rowCariKod || !rowCariUnvan) && cariler.length > 0) {
            const matchedC = cariler.find((c) => c.id === rowCariId);
            if (matchedC) {
              if (!rowCariKod) rowCariKod = matchedC.kod || "";
              if (!rowCariUnvan) rowCariUnvan = matchedC.ad || "";
            }
          }

          const rawMiktar = o.miktar !== null && o.miktar !== undefined && o.miktar !== "" ? o.miktar : (o.MIKTAR !== null && o.MIKTAR !== undefined ? o.MIKTAR : "");

          return {
            id: `odeme-${Date.now()}-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
            satirNo: idx + 1,
            odemeAraciTuru: oat,
            bankaId: oat === 3 ? (o.bankaId || rowCariId || rowPosId || null) : (rowPosId || (oat === 2 ? rowCariId : null)),
            paraId: o.paraId ?? o.PARA_ID ?? null,
            paraKodu: rawKod || "TL",
            paraAdi: rowParaAdi || (rawKod === "TL" ? "TÜRK LİRASI" : ""),
            cariKartId: oat === 1 ? rowCariId : (oat === 3 ? (o.bankaId || rowCariId || null) : null),
            cariKod: rowCariKod,
            cariUnvan: rowCariUnvan,
            adet: (() => {
              const isZD = isZiynetRowOrProduct({ paraKodu: rawKod, paraAdi: rowParaAdi }) || isDovizRowOrProduct({ paraKodu: rawKod, paraAdi: rowParaAdi });
              const rawA = o.adet !== null && o.adet !== undefined && o.adet !== "" ? o.adet : (o.ADET !== null && o.ADET !== undefined ? o.ADET : "");
              return isZD ? (rawA !== "" ? rawA : (rawMiktar !== "" ? rawMiktar : 1)) : "";
            })(),
            miktar: (() => {
              const isZD = isZiynetRowOrProduct({ paraKodu: rawKod, paraAdi: rowParaAdi }) || isDovizRowOrProduct({ paraKodu: rawKod, paraAdi: rowParaAdi });
              return isZD ? "" : (rawMiktar !== "" && rawMiktar != null ? String(rawMiktar) : "");
            })(),
            milyem: o.milyem !== null && o.milyem !== undefined && o.milyem !== "" ? o.milyem : (o.MILYEM !== null && o.MILYEM !== undefined ? o.MILYEM : ""),
            hasGram: o.hasGram !== null && o.hasGram !== undefined && o.hasGram !== "" ? o.hasGram : (o.HAS_GRAM !== null && o.HAS_GRAM !== undefined ? o.HAS_GRAM : ""),
            kur: parseDecimal(o.kur ?? o.KUR) || 1,
            tutar: parseDecimal(o.tutar ?? o.TUTAR) || 0,
          };
        });
        setOdemeRows(loadedOdemeler);
      } else {
        const invGenelToplam = Number(inv.genelToplam ?? inv.GENEL_TOPLAM) || 0;
        setOdemeRows([
          {
            id: makeId(),
            paraId: 1,
            paraKodu: "TL",
            paraAdi: "TÜRK LİRASI",
            adet: "",
            miktar: "",
            milyem: "",
            hasGram: "",
            kur: 1,
            tutar: invGenelToplam > 0 ? invGenelToplam : "",
          },
        ]);
      }

      if (finalLoadedItems.length > 0) {
        setTimeout(() => {
          focusGridCell(finalLoadedItems[0].id, "barkod", "select");
        }, 100);
      }

      setShowHistoryModal(false);
    } catch (err) {
      console.error("handleSelectInvoiceForEdit error:", err);
      showError("Fatura yüklenirken hata oluştu.");
    }
  };

  // İptal (Toolbar onDelete / F2). Perakende fişi silinmez, iptal edilir (docs/EBELGE_IPTAL_YOL_HARITASI.md K8, K23, K26)
  const handleDeleteInvoice = async (id: number, no: string) => {
    if (isRecordLockedByUser) {
      showError("Bu fiş başka bir kullanıcıya aittir; iptal edilemez.");
      return;
    }
    if (fisIptalRef.current) {
      showWarning("Bu perakende fişi zaten iptal edilmiş.");
      return;
    }
    setDeleteTarget({ id, no });
    setShowDeleteModal(true);
  };

  const confirmExecuteDelete = async () => {
    if (!deleteTarget || isIptalEdiliyor) return;
    const { id } = deleteTarget;
    setIsIptalEdiliyor(true);
    try {
      const sonuc = await PerakendeService.iptalInvoice(id);
      setShowDeleteModal(false);
      setDeleteTarget(null);
      const mesaj = sonuc.ebelgeIptal.mesaj || "Fiş iptal edildi.";
      if (sonuc.iptal && !sonuc.iadeBekleyenAdet) showSuccess(mesaj);
      else showWarning(mesaj);
      // Fiş listede ve ekranda kalır: İPTAL rozeti ya da "iptal ediliyor" kilidi görünsün
      if (sonuc.iptal) setHistoryList((prev) => prev.map((f) => (f.faturaId === id ? { ...f, iptal: true } : f)));
      if (currentFaturaId === id) await handleSelectInvoiceForEdit(id);
    } catch (err: any) {
      setShowDeleteModal(false);
      setDeleteTarget(null);
      showError("Fiş iptal edilemedi: " + (err?.message || ""));
    } finally {
      setIsIptalEdiliyor(false);
    }
  };

  const handleDeleteCurrent = async () => {
    if (!currentFaturaId) return;
    await handleDeleteInvoice(currentFaturaId, faturaNo);
  };

  // Navigation handlers
  const handleFirst = async () => {
    if (historyList.length === 0) return;
    const sorted = [...historyList].sort((a, b) => a.faturaId - b.faturaId);
    setCurrentIndex(0);
    await handleSelectInvoiceForEdit(sorted[0].faturaId);
  };

  const handlePrev = async () => {
    if (historyList.length === 0) return;
    const sorted = [...historyList].sort((a, b) => a.faturaId - b.faturaId);
    const currIdx = sorted.findIndex((f) => f.faturaId === currentFaturaId);
    const nextIdx = currIdx > 0 ? currIdx - 1 : 0;
    setCurrentIndex(nextIdx);
    await handleSelectInvoiceForEdit(sorted[nextIdx].faturaId);
  };

  const handleNext = async () => {
    if (historyList.length === 0) return;
    const sorted = [...historyList].sort((a, b) => a.faturaId - b.faturaId);
    const currIdx = sorted.findIndex((f) => f.faturaId === currentFaturaId);
    const nextIdx = currIdx >= 0 && currIdx < sorted.length - 1 ? currIdx + 1 : sorted.length - 1;
    setCurrentIndex(nextIdx);
    await handleSelectInvoiceForEdit(sorted[nextIdx].faturaId);
  };

  const handleLast = async () => {
    if (historyList.length === 0) return;
    const sorted = [...historyList].sort((a, b) => a.faturaId - b.faturaId);
    const lastIdx = sorted.length - 1;
    setCurrentIndex(lastIdx);
    await handleSelectInvoiceForEdit(sorted[lastIdx].faturaId);
  };

  const handleViewInvoiceDetail = async (id: number) => {
    try {
      const inv = await PerakendeService.getInvoiceById(id);
      if (inv) {
        setPrintedFatura(inv);
        setShowPrintModal(true);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Sağ tık kalanı kapat
  const handleKapatRow = useCallback((rowId: string) => {
    const otherPaidTL = odemeRows
      .filter((r, idx) => r.id !== rowId && String(idx) !== String(rowId))
      .reduce((s, r) => s + (parseDecimal(r.tutar) || 0), 0);
    const kalanTL = Math.max(0, parseFloat((genelToplam - otherPaidTL).toFixed(2)));
    const hasKuruVal = Number(altinHasKuru) || 0;

    setOdemeRows((prev) =>
      prev.map((r, idx) => {
        if (r.id !== rowId && String(idx) !== String(rowId)) return r;

        // 1. İskonto Satırı Kontrolü
        const isIskonto = Boolean(
          r.iskontoId ||
          (r.paraId && r.paraId >= 100000) ||
          (r.paraKodu && (r.paraKodu.trim().toUpperCase().startsWith("ISK") || r.paraKodu.trim().toUpperCase().startsWith("İSK") || iskontolar.some((i) => (i.kod || "").trim().toLowerCase() === r.paraKodu?.trim().toLowerCase()))) ||
          (r.paraAdi && (r.paraAdi.toUpperCase().includes("İSKONTO") || r.paraAdi.toUpperCase().includes("ISKONTO")))
        );

        if (isIskonto) {
          const rawIskId = r.iskontoId || (r.paraId && r.paraId >= 100000 ? r.paraId - 100000 : null);
          const matchedIsk = iskontolar.find((i) =>
            (rawIskId && i.iskontoId === rawIskId) ||
            (r.paraKodu && i.kod && i.kod.trim().toLowerCase() === r.paraKodu.trim().toLowerCase()) ||
            (r.paraKodu && `ISK-${i.iskontoId}`.toLowerCase() === r.paraKodu.trim().toLowerCase())
          );

          let iskTut = 0;
          let iskOran: number | undefined = undefined;
          let iskHas: number | undefined = undefined;

          if (matchedIsk) {
            if (matchedIsk.minTutar && brutToplam < Number(matchedIsk.minTutar)) {
              showWarning?.(`Bu iskonto için asgari fiş tutarı (${Number(matchedIsk.minTutar).toLocaleString("tr-TR")} TL) sağlanmalıdır.`);
            }

            if (matchedIsk.iskontoTipi === 1) {
              const oranVal = Number(matchedIsk.oran) || 0;
              iskOran = oranVal;
              if (oranVal > 0) {
                const calcByOran = parseFloat(((brutToplam * oranVal) / 100).toFixed(2));
                iskTut = Math.min(calcByOran, kalanTL);
              } else {
                iskTut = kalanTL;
              }
            } else if (matchedIsk.iskontoTipi === 2) {
              const tutarVal = Number(matchedIsk.tutar) || 0;
              iskTut = tutarVal > 0 ? Math.min(tutarVal, kalanTL) : kalanTL;
            } else if (matchedIsk.iskontoTipi === 3) {
              const hasVal = Number(matchedIsk.hasTutar) || 0;
              const effHasKur = hasKuruVal > 0 ? hasKuruVal : 1;
              const calcByHas = parseFloat((hasVal * effHasKur).toFixed(2));
              iskTut = calcByHas > 0 ? Math.min(calcByHas, kalanTL) : kalanTL;
              iskHas = parseFloat((iskTut / effHasKur).toFixed(4));
            } else {
              if (matchedIsk.oran && Number(matchedIsk.oran) > 0) {
                const oranVal = Number(matchedIsk.oran);
                iskOran = oranVal;
                const calcByOran = parseFloat(((brutToplam * oranVal) / 100).toFixed(2));
                iskTut = Math.min(calcByOran, kalanTL);
              } else if (matchedIsk.tutar && Number(matchedIsk.tutar) > 0) {
                iskTut = Math.min(Number(matchedIsk.tutar), kalanTL);
              } else {
                iskTut = kalanTL;
              }
            }

            const maxCap = Number(matchedIsk.maxIskontoTutari) || 0;
            if (maxCap > 0 && iskTut > maxCap) {
              iskTut = maxCap;
            }
          } else {
            iskTut = kalanTL;
          }

          iskTut = Math.max(0, parseFloat(iskTut.toFixed(2)));
          const iskKod = (matchedIsk?.kod || r.paraKodu || "İSKONTO").toUpperCase().trim();
          const iskAd = matchedIsk?.tanim || r.paraAdi || "İSKONTO";
          const desc = iskOran ? `${iskAd} (%${iskOran})` : iskAd;

          return {
            ...r,
            paraId: matchedIsk?.iskontoId ? 100000 + matchedIsk.iskontoId : (r.paraId || 100000),
            iskontoId: matchedIsk?.iskontoId || r.iskontoId || null,
            paraKodu: iskKod,
            paraAdi: desc,
            adet: "1",
            miktar: iskTut,
            milyem: "",
            hasGram: iskHas !== undefined ? iskHas : "",
            kur: iskOran !== undefined ? iskOran : 1,
            tutar: iskTut,
            birimFiyat: iskTut,
          };
        }

        // 2. Vezne / Para Satırı
        const pk = r.paraKodu ? r.paraKodu.trim().toUpperCase() : "";
        const isTL = pk === "TL" || pk === "TRY" || pk === "TRL" || !pk;

        if (isTL) {
          const hasVal = hasKuruVal > 0 && kalanTL > 0 ? parseFloat((kalanTL / hasKuruVal).toFixed(4)) : "";
          return {
            ...r,
            paraKodu: "TL",
            paraAdi: "TÜRK LİRASI",
            adet: userDovizZiynetGirisSekli === 1 ? "" : (kalanTL > 0 ? 1 : ""),
            miktar: userDovizZiynetGirisSekli === 1 ? (kalanTL > 0 ? kalanTL : "") : "",
            kur: 1,
            tutar: kalanTL > 0 ? kalanTL : "",
            hasGram: hasVal,
          };
        }

        // Para seçilmiş (USD, EUR, HAS, ÇEYREK vb.)
        const foundUrun = (odemeUrunList || []).find((u) => u.kod?.trim().toLowerCase() === pk.toLowerCase());
        const uTipi = foundUrun?.urunTipi !== undefined ? foundUrun.urunTipi : (r.urunTipi ?? 0);
        const isDoviz = uTipi === 0 || pk === "USD" || pk === "EUR" || pk === "GBP" || pk === "CHF";
        const isZiynet = uTipi === 3 || pk.includes("CEY") || pk.includes("ÇEY") || pk.includes("YARIM") || pk.includes("TAM");
        const isMaden = !isDoviz && !isZiynet;

        let rowKur = parseDecimal(r.kur) || 0;
        if (rowKur <= 0) {
          if (isMaden) {
            rowKur = hasKuruVal > 0 ? hasKuruVal : 1;
          } else if (foundUrun?.satisFiyati && Number(foundUrun.satisFiyati) > 0) {
            rowKur = Number(foundUrun.satisFiyati);
          } else if (kurMap && kurMap[pk]) {
            rowKur = Number(kurMap[pk].satis || kurMap[pk].alis || 1);
          }
        }
        if (rowKur <= 0) rowKur = 1;

        if (isMaden) {
          const hasVal = rowKur > 0 && kalanTL > 0 ? parseFloat((kalanTL / rowKur).toFixed(4)) : "";
          const rawM = parseDecimal(r.milyem) > 0 ? parseDecimal(r.milyem) : (Number(foundUrun?.hasOrani) > 0 ? Number(foundUrun.hasOrani) : 1000);
          const effM = rawM > 1 ? (rawM <= 100 ? rawM / 100 : rawM / 1000) : (rawM > 0 ? rawM : 1);
          const miktarVal = effM > 0 && hasVal ? parseFloat((Number(hasVal) / effM).toFixed(4)) : (hasVal || "");
          return {
            ...r,
            adet: "",
            miktar: miktarVal,
            tutar: kalanTL > 0 ? kalanTL : "",
            hasGram: hasVal,
            kur: rowKur,
          };
        } else if (isZiynet) {
          const adetVal = rowKur > 0 && kalanTL > 0 ? Math.round(kalanTL / rowKur) || 1 : 1;
          const tutarVal = parseFloat((adetVal * rowKur).toFixed(2));
          const hasVal = hasKuruVal > 0 && tutarVal > 0 ? parseFloat((tutarVal / hasKuruVal).toFixed(4)) : "";
          return {
            ...r,
            adet: userDovizZiynetGirisSekli === 1 ? "" : adetVal,
            miktar: userDovizZiynetGirisSekli === 1 ? adetVal : "",
            tutar: tutarVal,
            hasGram: hasVal,
            kur: rowKur,
          };
        } else {
          // Döviz
          const miktarVal = rowKur > 0 && kalanTL > 0 ? parseFloat((kalanTL / rowKur).toFixed(2)) : 0;
          const hasVal = hasKuruVal > 0 && kalanTL > 0 ? parseFloat((kalanTL / hasKuruVal).toFixed(4)) : "";
          return {
            ...r,
            adet: userDovizZiynetGirisSekli === 1 ? "" : (miktarVal > 0 ? miktarVal : ""),
            miktar: userDovizZiynetGirisSekli === 1 ? (miktarVal > 0 ? miktarVal : "") : "",
            tutar: kalanTL > 0 ? kalanTL : "",
            hasGram: hasVal,
            kur: rowKur,
          };
        }
      })
    );
  }, [odemeRows, genelToplam, brutToplam, altinHasKuru, iskontolar, odemeUrunList, kurMap, showWarning, userDovizZiynetGirisSekli]);

  // Sağ tık ERP Menüsü Olayları (Kalanı Kapat, Satırı Sil & Satır Ekle)
  useEffect(() => {
    const handleGridKapat = (e: any) => {
      let rowId = e.detail?.rowId;
      if (!rowId) {
        const focusedTr = (document.activeElement as HTMLElement | null)?.closest("tr[data-table-type='odeme']");
        const focusedRowId = focusedTr?.getAttribute("data-row-id");
        if (focusedRowId) rowId = focusedRowId;
      }
      const isOdeme = rowId && odemeRows.some((o, idx) => o.id === rowId || String(idx) === String(rowId));
      if (isOdeme) {
        handleKapatRow(rowId);
      } else {
        const targetRow = (activeOdemeRowIndex >= 0 && odemeRows[activeOdemeRowIndex])
          || odemeRows.find((o) => isOdemeRowEmpty(o))
          || (odemeRows.length > 0 ? odemeRows[odemeRows.length - 1] : null);
        if (targetRow) {
          handleKapatRow(targetRow.id);
        } else {
          const newRow = createEmptyOdemeRow(odemeRows.length + 1);
          setOdemeRows((prev) => [...prev, newRow]);
          setTimeout(() => handleKapatRow(newRow.id), 50);
        }
      }
    };

    const handleGridDelete = (e: any) => {
      const rowId = e.detail?.rowId;
      const tableType = e.detail?.tableType;
      if (!rowId) return;

      if (tableType === "odeme" || odemeRows.some((o, idx) => o.id === rowId || String(idx) === String(rowId))) {
        handleDeleteOdemeRow(rowId);
      } else {
        handleDeleteRow(rowId);
      }
    };

    const handleGridAdd = (e: any) => {
      const tableType = e.detail?.tableType;
      const rowId = e.detail?.rowId;

      if (tableType === "odeme" || (rowId && odemeRows.some((o, idx) => o.id === rowId || String(idx) === String(rowId)))) {
        setOdemeRows((prev) => [...prev, createEmptyOdemeRow(prev.length + 1)]);
      } else {
        handleAddPerakendeRow();
      }
    };

    window.addEventListener("erp-grid-row-kapat", handleGridKapat);
    window.addEventListener("erp-grid-row-delete", handleGridDelete);
    window.addEventListener("erp-grid-row-add", handleGridAdd);
    return () => {
      window.removeEventListener("erp-grid-row-kapat", handleGridKapat);
      window.removeEventListener("erp-grid-row-delete", handleGridDelete);
      window.removeEventListener("erp-grid-row-add", handleGridAdd);
    };
  }, [handleDeleteRow, handleDeleteOdemeRow, handleKapatRow, odemeRows, handleAddPerakendeRow, activeOdemeRowIndex]);



  // Vezne Lookup Columns
  const vezneLookupColumns: LookupColumn<VezneItem>[] = [
    { header: "Kod", width: "100px", align: "center", render: (v) => <span className="fw-bold">{v.kod}</span> },
    { header: "Vezne Adı", render: (v) => <span>{v.ad}</span> },
  ];

  // Payment Product Lookup Columns
  const odemeLookupColumns: LookupColumn<UrunItem>[] = [
    {
      header: "Kod",
      width: "110px",
      render: (u) => {
        const isZiynet = isZiynetRowOrProduct(u, odemeUrunList);
        return (
          <span className={`fw-bold font-monospace ${isZiynet ? "text-danger" : "text-primary"}`}>
            {u.kod}
          </span>
        );
      },
      highlight: true,
    },
    {
      header: "Para / Ürün Tanımı",
      render: (u) => {
        const isZiynet = isZiynetRowOrProduct(u, odemeUrunList);
        return (
          <span className={`fw-semibold ${isZiynet ? "text-danger fw-bold" : "text-dark"}`}>
            {u.ad}
          </span>
        );
      },
      highlight: false,
    },
    {
      header: "Tip",
      width: "105px",
      align: "center",
      highlight: false,
      render: (u) => {
        const kod = (u.kod || "").toUpperCase().trim();
        const ad = (u.ad || "").toUpperCase().trim();

        // İskonto kontrolü (en önce)
        const isIskontoItem =
          (u as any).isIskonto === true ||
          u.urunTipi === 99 ||
          kod.startsWith("ISK") ||
          ad.includes("İSKONTO") ||
          ad.includes("ISKONTO");

        const isZiynet = isZiynetRowOrProduct(u, odemeUrunList);

        if (isIskontoItem) {
          return (
            <span
              style={{
                backgroundColor: "#f0fdf4",
                color: "#15803d",
                border: "1px solid #86efac",
                fontWeight: 600,
                fontSize: "11px",
                padding: "3px 8px",
                borderRadius: "4px",
                display: "inline-block",
              }}
            >
              İskonto
            </span>
          );
        }

        if (isZiynet) {
          return (
            <span
              style={{
                backgroundColor: "#fef2f2",
                color: "#dc2626",
                border: "1px solid #fecaca",
                fontWeight: 700,
                fontSize: "11px",
                padding: "3px 8px",
                borderRadius: "4px",
                display: "inline-block",
              }}
            >
              Ziynet
            </span>
          );
        }

        if (kod === "VERESIYE" || kod === "VERESİYE" || kod === "ACIKHESAP" || kod === "AÇIK HESAP") {
          return (
            <span
              style={{
                backgroundColor: "#fef2f2",
                color: "#dc2626",
                border: "1px solid #fecaca",
                fontWeight: 600,
                fontSize: "11px",
                padding: "3px 8px",
                borderRadius: "4px",
                display: "inline-block",
              }}
            >
              Açık Hesap
            </span>
          );
        }

        // 2: Gümüş
        if (
          u.urunTipi === 2 ||
          kod.includes("GUMUS") ||
          kod.includes("GÜMÜŞ") ||
          ad.includes("GÜMÜŞ") ||
          ad.includes("GUMUS")
        ) {
          return (
            <span
              style={{
                backgroundColor: "#f8fafc",
                color: "#475569",
                border: "1px solid #cbd5e1",
                fontWeight: 600,
                fontSize: "11px",
                padding: "3px 8px",
                borderRadius: "4px",
                display: "inline-block",
              }}
            >
              Gümüş
            </span>
          );
        }

        // 1: Altın
        if (
          u.urunTipi === 1 ||
          kod === "HAS" ||
          kod.includes("ALTIN") ||
          kod.includes("AYAR") ||
          ad.includes("ALTIN") ||
          ad.includes("AYAR") ||
          ad.includes("BİLEZİK") ||
          ad.includes("BILEZIK")
        ) {
          return (
            <span
              style={{
                backgroundColor: "#fefce8",
                color: "#854d0e",
                border: "1px solid #fef08a",
                fontWeight: 600,
                fontSize: "11px",
                padding: "3px 8px",
                borderRadius: "4px",
                display: "inline-block",
              }}
            >
              Altın
            </span>
          );
        }

        // 0: Döviz / Nakit
        const isTL = kod === "TL" || kod === "TRY" || kod === "TRL";
        return (
          <span
            style={{
              backgroundColor: isTL ? "#f3f4f6" : "#eff6ff",
              color: isTL ? "#374151" : "#1d4ed8",
              border: isTL ? "1px solid #e5e7eb" : "1px solid #bfdbfe",
              fontWeight: 600,
              fontSize: "11px",
              padding: "3px 8px",
              borderRadius: "4px",
              display: "inline-block",
            }}
          >
            {isTL ? "Nakit" : "Döviz"}
          </span>
        );
      },
    },
    {
      header: "Alış Milyem",
      width: "100px",
      align: "right",
      render: (u) => {
        if ((u as any).isIskonto || u.urunTipi === 99) {
          const rawIsk = (u as any).rawIskonto;
          if (rawIsk?.iskontoTipi === 1) return <span className="badge bg-success-subtle text-success">%{rawIsk.oran}</span>;
          if (rawIsk?.iskontoTipi === 2) return <span className="badge bg-success-subtle text-success">{rawIsk.tutar} ₺</span>;
          if (rawIsk?.iskontoTipi === 3) return <span className="badge bg-success-subtle text-success">{rawIsk.hasTutar} Has</span>;
          return <span className="text-muted">-</span>;
        }
        const isZiynet = isZiynetRowOrProduct(u, odemeUrunList);
        return (
          <span className={`font-monospace fw-bold ${isZiynet ? "text-danger" : "text-success"}`}>
            {u.alisMilyem ? `${u.alisMilyem} ‰` : (u.hasOrani ? `${u.hasOrani} ‰` : "-")}
          </span>
        );
      },
    },
    {
      header: "Satış Milyem",
      width: "100px",
      align: "right",
      render: (u) => {
        if ((u as any).isIskonto || u.urunTipi === 99) {
          const rawIsk = (u as any).rawIskonto;
          if (rawIsk?.iskontoTipi === 1) return <span className="badge bg-success-subtle text-success">%{rawIsk.oran}</span>;
          if (rawIsk?.iskontoTipi === 2) return <span className="badge bg-success-subtle text-success">{rawIsk.tutar} ₺</span>;
          if (rawIsk?.iskontoTipi === 3) return <span className="badge bg-success-subtle text-success">{rawIsk.hasTutar} Has</span>;
          return <span className="text-muted">-</span>;
        }
        const isZiynet = isZiynetRowOrProduct(u, odemeUrunList);
        return (
          <span className={`font-monospace fw-bold ${isZiynet ? "text-danger" : "text-primary"}`}>
            {u.satisMilyem ? `${u.satisMilyem} ‰` : (u.hasOrani ? `${u.hasOrani} ‰` : "-")}
          </span>
        );
      },
    },
  ];

  // e-Banka mutabakatından "Fiş kes" ile gelindiyse cari / tarih / yön dolu açılır
  const ebFis = useEBankaFisKesimi("perakende", cariler.length > 0 && !isDuzeltmeMode, (b) => {
    setFaturaTipi(b.tip);
    if (b.musteri) void handleSelectCustomer(b.musteri);
    setTarih(b.tarih);
  });

  // POS cihazı tahsilatı: handleCompleteSale içinde kullanılır (docs/POS_ENTEGRASYON_YOL_HARITASI.md)
  const pos = usePosTahsilat();

  return (
    <div
      className="perakende-fisi-page w-100 pb-3"
      style={{
        fontFamily: "'Segoe UI', sans-serif",
        fontSize: "12.5px",
        minHeight: "100vh",
        border: isMasakBlocked ? "4px solid #dc2626" : "none",
        boxShadow: isMasakBlocked ? "inset 0 0 16px rgba(220, 38, 38, 0.4)" : "none",
        backgroundColor: isMasakBlocked ? "#fff5f5" : undefined,
        transition: "all 0.3s ease",
        "--active-fis-theme-bg": activeFisThemeBg,
      } as React.CSSProperties}
    >
      {ebFis.bant}
      {pos.pencere}

      {/* MASAK Malvarlığı Dondurulanlar Kırmızı Bloke Uyarısı */}
      {isMasakBlocked && (
        <Alert variant="danger" className="d-flex align-items-center justify-content-between my-2 py-2.5 px-3 shadow border-2 border-danger bg-danger text-white">
          <div className="d-flex align-items-center gap-2">
            <IconShieldCheck size={28} className="text-white flex-shrink-0" />
            <div>
              <div className="fw-bold fs-6">🚨 DİKKAT: BU KİŞİ / KURULUŞ MASAK MALVARLIĞI DONDURULANLAR LİSTESİNDEDİR!</div>
              <div style={{ fontSize: "12px", opacity: 0.95 }}>
                “{masakResult.queriedName}” için {masakResult.matches.length} adet yaptırım kaydı tespit edildi. Yasal mevzuat gereği <strong>KESİNLİKLE İŞLEM VE KAYIT YAPILAMAZ</strong>.
              </div>
            </div>
          </div>
          <Button
            size="sm"
            variant="light"
            className="text-danger fw-bold py-1 px-3 flex-shrink-0 ms-2 shadow-sm"
            onClick={() => setMasakModalOpen(true)}
          >
            Detayları Göster
          </Button>
        </Alert>
      )}

      {isDuzeltmeMode && isRecordLockedByUser && (
        <Alert variant="warning" className="d-flex align-items-center mb-2 mx-1 py-1.5 px-3">
          <div>
            <strong>Kayıt Kilitli (Pasif Mod):</strong> Yetkiniz doğrultusunda vezne kayıtlarını yalnızca pasif olarak görüntüleyebilirsiniz; düzenleme ve silme yetkiniz bulunmamaktadır.
          </div>
        </Alert>
      )}

      {/* ─── 1. Top ERP Toolbar ────────────────────────────────────────── */}
      <ERPToolbar
        disableShortcuts
        hideBottomBar={true}
        pageTitle={isDuzeltmeMode ? "D- Perakende Fişi Düzeltme" : "C- Perakende Fişi Kayıt"}
        pageIcon={<IconBarcode size={20} />}
        onNew={isDuzeltmeMode ? undefined : handleNew}
        hideNew={isDuzeltmeMode}
        onSave={isRecordLockedByUser || ebelgeKilidi ? undefined : () => handleCompleteSale(false)}
        hideSave={isRecordLockedByUser || Boolean(ebelgeKilidi)}
        onSaveAndPrint={isRecordLockedByUser || ebelgeKilidi ? undefined : () => handleCompleteSale(true)}
        onDirectPrint={handleDirectPrintF9}
        onPreview={handleOpenPrintPreview}
        onDetailSearch={openMusteriDetayModal}
        onSearch={isDuzeltmeMode ? handleOpenHistory : undefined}
        onDelete={isDuzeltmeMode && currentFaturaId && !isRecordLockedByUser && !fisIptal ? handleDeleteCurrent : undefined}
        hideSearch={!isDuzeltmeMode}
        hideDelete={!isDuzeltmeMode || !currentFaturaId || isRecordLockedByUser || fisIptal}
        deleteTitle="Fişi İptal Et"
        deleteIcon={<IconBan size={20} color="#dc2626" stroke={2} />}
        hideNavigation={!isDuzeltmeMode}
        onFirst={isDuzeltmeMode ? handleFirst : undefined}
        onPrev={isDuzeltmeMode ? handlePrev : undefined}
        onNext={isDuzeltmeMode ? handleNext : undefined}
        onLast={isDuzeltmeMode ? handleLast : undefined}
        centerContent={
          <div className="d-flex align-items-center gap-2">
            <div
              style={{
                border: faturaTipi === 1 ? "2px solid #dc2626" : "2px solid #16a34a",
                backgroundColor: activeFisThemeBg,
                color: activeFisThemeText,
                fontWeight: 800,
                fontSize: "14px",
                letterSpacing: "3px",
                minWidth: "320px",
                padding: "4px 48px",
                borderRadius: "6px",
                height: "30px",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: faturaTipi === 1 ? "0 1px 3px rgba(220, 38, 38, 0.15)" : "0 1px 3px rgba(22, 163, 74, 0.15)",
                textAlign: "center",
                textTransform: "uppercase",
              }}
            >
              {faturaTipi === 1 ? "SATIŞ" : "ALIŞ"}
            </div>
            {/* İptal / e-Belge kilidi rozeti (docs/EBELGE_IPTAL_YOL_HARITASI.md K8, K13) */}
            {Boolean(currentFaturaId) && (fisIptal || Boolean(ebelgeKilidi)) && (
              <Badge bg={fisIptal ? "danger" : "warning"} text={fisIptal ? undefined : "dark"} className="px-2 py-1" style={{ fontSize: "11px", letterSpacing: "0.5px" }} title={ebelgeKilidi || "İptal edilmiş fiş"}>
                {fisIptal ? "İPTAL" : /iptal bildirimi sürüyor/i.test(ebelgeKilidi || "") ? "İPTAL EDİLİYOR" : /alınamadı/i.test(ebelgeKilidi || "") ? "İPTAL SONUCU ALINAMADI" : /GİB'de iptal/i.test(ebelgeKilidi || "") ? "e-BELGE İPTAL" : "GİB'E GÖNDERİLDİ"}
              </Badge>
            )}
            <Badge bg="primary" className="ms-1 px-2 py-1" style={{ fontSize: "11px" }}>
              {senaryo === "EARSIVFATURA"
                ? "e-Arşiv"
                : senaryo === "TEMELFATURA"
                  ? "Temel Fatura"
                  : "e-Fatura"}
            </Badge>

            {/* Vezne: Giriş yapan kullanıcının veznesi */}
            <div
              className="d-inline-flex align-items-center gap-1 px-2 py-0.5 rounded border bg-white shadow-2xs font-monospace ms-1"
              style={{ fontSize: "11.5px", height: "26px", cursor: "default" }}
              title="Giriş yapan kullanıcının veznesi (Değiştirilemez)"
            >
              <span className="text-primary fw-bold" style={{ fontSize: "10.5px" }}>VEZNE:</span>
              <strong className="text-dark" style={{ fontSize: "11.5px" }}>{selectedVezne?.kod || user?.cashierCode || "01"}</strong>
              {selectedVezne?.ad && <span className="text-muted ms-1" style={{ fontSize: "11px" }}>({selectedVezne.ad})</span>}
            </div>
          </div>
        }
        rightContent={
          <div className="d-flex align-items-center gap-2">
            {/* Üstteki kompakt tarih ve saat bölümü (Refresh butonunun hemen solunda) */}
            {isDuzeltmeMode ? (
              <div className="d-flex align-items-center gap-1 bg-white px-2 py-0.5 border rounded shadow-2xs font-monospace" style={{ height: "28px" }}>
                <span className="text-secondary fw-bold" style={{ fontSize: "11px" }}>TARİH</span>
                <input
                  ref={tarihRef}
                  type="date"
                  className="form-control form-control-sm border-0 p-0 text-center fw-semibold text-dark bg-transparent"
                  style={{ width: "110px", fontSize: "11.5px", height: "22px" }}
                  value={tarih}
                  onChange={(e) => setTarih(e.target.value)}
                  disabled={!kYetki.tarihDegistirme}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      saatRef.current?.focus();
                      saatRef.current?.select();
                    }
                  }}
                  title="Kayıtlı Fiş Tarihi (Düzenlenebilir)"
                />
                <input
                  ref={saatRef}
                  type="time"
                  className="form-control form-control-sm border-0 p-0 text-center text-secondary bg-transparent"
                  style={{ width: "55px", fontSize: "11px", height: "22px" }}
                  value={saat}
                  onChange={(e) => setSaat(e.target.value)}
                  disabled={!kYetki.tarihDegistirme}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      faturaNoRef.current?.focus();
                      faturaNoRef.current?.select();
                    }
                  }}
                  title="Kayıtlı Fiş Saati (Düzenlenebilir)"
                />
              </div>
            ) : (
              <div
                className="d-flex align-items-center gap-1 px-2 py-0.5 rounded border bg-white shadow-2xs font-monospace text-dark"
                style={{ height: "28px", fontSize: "11px", cursor: "default", color: "#000000" }}
                title="Fiş Kayıt Tarihi ve Saati (Otomatik / Değiştirilemez)"
              >
                <IconClock size={13} className="text-dark" style={{ color: "#000000" }} />
                <span className="fw-semibold text-dark" style={{ color: "#000000" }}>
                  {tarih ? tarih.split("-").reverse().join(".") : ""}
                </span>
                <strong className="text-dark" style={{ color: "#000000" }}>
                  {saat}
                </strong>
              </div>
            )}
          </div>
        }
      />

      <fieldset disabled={isDuzeltmeMode && isRecordLockedByUser} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, ...(isDuzeltmeMode && isRecordLockedByUser ? { opacity: 0.95 } : {}) }}>
      {/* ─── 2. Top Vezne & Fatura Parametreleri Barı (Responsive) ───── */}
      <div
        className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2 p-1.5 border rounded bg-light"
        style={{ fontSize: "12px" }}
      >
        <div className="d-flex align-items-center flex-wrap gap-2">
          {/* Fatura No */}
          <div className="d-flex align-items-center gap-1">
            <span className="fw-bold text-secondary" style={{ minWidth: 65 }}>
              FATURA NO
            </span>
            <input
              ref={faturaNoRef}
              type="text"
              className="form-control form-control-sm font-monospace fw-bold text-primary bg-white"
              value={faturaNo}
              onChange={(e) => setFaturaNo(e.target.value)}
              readOnly={!kYetki.fisNoDegistirme}
              title={kYetki.fisNoDegistirme ? undefined : "Fiş numarası değiştirme yetkiniz yok; numara numaratörden verilir"}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  senaryoRef.current?.focus();
                }
              }}
              placeholder="Otomatik (Numaratör)"
              style={{ width: 160, fontSize: "11.5px" }}
            />
          </div>

          {/* Senaryo */}
          <div className="d-flex align-items-center gap-1">
            <span className="fw-bold text-secondary">SENARYO</span>
            <Form.Select
              ref={senaryoRef}
              size="sm"
              style={{ width: 145, fontSize: "12px", fontWeight: 600 }}
              value={senaryo}
              onChange={(e) => {
                const newSenaryo = e.target.value;
                setSenaryo(newSenaryo);
                if (faturaNo) {
                  const pfx = (newSenaryo === "TEMELFATURA" || newSenaryo === "TICARIFATURA") ? "GIB" : "EAR";
                  PerakendeService.getNextFaturaNo(pfx).then(setFaturaNo).catch(console.error);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  istatistikRef.current?.focus();
                  istatistikRef.current?.select();
                  return;
                }
                if (e.key === " " || e.code === "Space" || e.keyCode === 32) {
                  e.preventDefault();
                  e.stopPropagation();
                  const order = ["EARSIVFATURA", "TICARIFATURA", "TEMELFATURA"];
                  const curIdx = order.indexOf(senaryo);
                  const nextSenaryo = order[(curIdx + 1) % order.length];
                  setSenaryo(nextSenaryo);
                  if (faturaNo) {
                    const pfx = (nextSenaryo === "TEMELFATURA" || nextSenaryo === "TICARIFATURA") ? "GIB" : "EAR";
                    PerakendeService.getNextFaturaNo(pfx).then(setFaturaNo).catch(console.error);
                  }
                }
              }}
            >
              <option value="EARSIVFATURA">e-Arşiv</option>
              <option value="TICARIFATURA">e-Fatura</option>
              <option value="TEMELFATURA">Temel Fatura</option>
            </Form.Select>
          </div>

          {/* İstatistik */}
          <div className="d-flex align-items-center gap-1">
            <span className="fw-bold text-secondary" style={{ minWidth: 65 }}>
              İSTATİSTİK
            </span>
            <InputGroup size="sm" style={{ width: "135px" }}>
              <Form.Control
                ref={istatistikRef}
                type="text"
                size="sm"
                autoComplete="off"
                value={istatistikKodu}
                maxLength={20}
                onChange={(e) => {
                  const val = e.target.value.slice(0, 20);
                  setIstatistikKodu(val);
                  if (!val.trim()) {
                    setIstatistikId(null);
                    setSelectedStatistic(null);
                  } else {
                    const match = statisticList.find((s) => s.kod?.toLowerCase() === val.trim().toLowerCase() || String(s.id) === val.trim());
                    if (match) {
                      setIstatistikId(match.id);
                      setSelectedStatistic(match);
                    }
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const val = (istatistikKodu || "").trim();
                    if (val) {
                      const q = val.toLowerCase();
                      const matched = statisticList.filter((s) => {
                        const fType = Number(s.fisTipi);
                        const isTypeAllowed = Number(faturaTipi) === 0 ? (fType === 0 || fType === 2) : (fType === 1 || fType === 2);
                        return isTypeAllowed && ((s.kod || "").toLowerCase().includes(q) || (s.aciklama || (s as any).ad || "").toLowerCase().includes(q) || String(s.id) === q);
                      });
                      if (matched.length === 1) {
                        const single = matched[0];
                        setIstatistikId(single.id);
                        setIstatistikKodu(single.kod);
                        setSelectedStatistic(single);
                        faturaTipiRef.current?.focus();
                        return;
                      }
                      setIstatistikSearchTerm(val);
                      setShowIstatistikModal(true);
                      return;
                    }
                    faturaTipiRef.current?.focus();
                    return;
                  }
                  if (e.key === "F3") {
                    e.preventDefault();
                    e.stopPropagation();
                    const val = (istatistikKodu || "").trim();
                    if (val) {
                      const q = val.toLowerCase();
                      const matched = statisticList.filter((s) => {
                        const fType = Number(s.fisTipi);
                        const isTypeAllowed = Number(faturaTipi) === 0 ? (fType === 0 || fType === 2) : (fType === 1 || fType === 2);
                        return isTypeAllowed && ((s.kod || "").toLowerCase().includes(q) || (s.aciklama || (s as any).ad || "").toLowerCase().includes(q) || String(s.id) === q);
                      });
                      if (matched.length === 1) {
                        const single = matched[0];
                        setIstatistikId(single.id);
                        setIstatistikKodu(single.kod);
                        setSelectedStatistic(single);
                        faturaTipiRef.current?.focus();
                        return;
                      }
                    }
                    setIstatistikSearchTerm(val);
                    setShowIstatistikModal(true);
                  }
                }}
                className="font-monospace text-center px-1 fw-bold text-dark bg-white"
                style={{ fontSize: "11.5px" }}
                title="İstatistik Kodu (F3 ile seçebilirsiniz)"
                placeholder="Kod"
              />
              <Button
                type="button"
                tabIndex={-1}
                variant="outline-secondary"
                className="px-2 py-0 d-flex align-items-center justify-content-center"
                onClick={() => {
                  setIstatistikSearchTerm("");
                  setShowIstatistikModal(true);
                }}
                title="F3) İstatistik Kodu Seçimi"
              >
                <IconBinoculars size={13} />
              </Button>
            </InputGroup>
          </div>
        </div>

        {/* Fatura Tipi / İşlem: Sadece Alış (0) ve Satış (1) */}
        <div className="d-flex align-items-center gap-1">
          <span className="fw-bold text-secondary small">İŞLEM:</span>
          <Form.Select
            ref={faturaTipiRef}
            size="sm"
            style={{ width: 100, fontSize: "12px", fontWeight: 700 }}
            className={faturaTipi === 1 ? "text-success border-success" : "text-primary border-primary"}
            value={faturaTipi}
            onChange={(e) => {
              handleFaturaTipiChange(Number(e.target.value));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                vknRef.current?.focus();
                vknRef.current?.select();
                return;
              }
              if (e.key === " " || e.code === "Space" || e.keyCode === 32) {
                e.preventDefault();
                e.stopPropagation();
                const newTip = (faturaTipi === 1 ? 0 : 1);
                handleFaturaTipiChange(newTip);
              }
            }}
          >
            <option value={0}>ALIŞ</option>
            <option value={1}>SATIŞ</option>
          </Form.Select>
        </div>
      </div>

      {/* ─── 3. Header Panel: Müşteri & Cari Bilgileri (2 Düzenli Satır) ─── */}
      <Card className="shadow-sm mb-2 border fis-theme-card" data-fis-theme="active" style={{ backgroundColor: activeFisThemeBg }}>
        <Card.Body className="p-2 fis-theme-card-body" data-fis-theme="active" style={{ backgroundColor: activeFisThemeBg }}>
          {/* 1. Satır: TCKN / VKN / Pasaport | Cari Kodu | Müşteri Adı (+ Dürbün + Nihai Tüketici) */}
          <div className="d-flex align-items-center gap-2 mb-2 flex-wrap">
            {/* TCKN / VKN / Pasaport (+ Dürbün + MASAK Butonu) */}
            <div className="d-flex align-items-center gap-1" style={{ minWidth: "245px" }}>
              <label style={{ width: 75, minWidth: 75, fontSize: "12px", fontWeight: 600 }} className="mb-0 text-secondary">
                TCKN / VKN
              </label>
              <InputGroup size="sm" style={{ width: "175px" }}>
                <Form.Control
                  ref={vknRef}
                  size="sm"
                  value={aliciVknTckn}
                  onChange={(e) => {
                    const rawVal = e.target.value.replace(/\D/g, "").slice(0, 11);
                    setAliciVknTckn(rawVal);
                    setDetayVknTckn(rawVal);
                    // Yazınca sorgu yapılmaz; GİB düğmesine basınca yapılır (docs/GIB_BUTON_IL_ILCE_YOL_HARITASI.md K2).
                    // Numara değişince seçilmiş / sorgudan gelmiş müşteri adı silinir ki yanlış kişiye fiş kesilmesin;
                    // kasiyerin elle yazdığı ada dokunulmaz.
                    if (!rawVal) {
                      void handleVknLookup("", false);
                    } else if ((lastFocusedVknRef.current || lastFocusedUnvanRef.current || cariKartId) && rawVal !== lastFocusedVknRef.current) {
                      ++uzakSorguSiraRef.current;
                      lastFocusedVknRef.current = "";
                      setCariKod("");
                      setAliciUnvan(DEFAULT_CUSTOMER_NAME);
                      setDetayUnvan(DEFAULT_CUSTOMER_NAME);
                      setCariKartId(null);
                      lastFocusedCariKodRef.current = "";
                      lastFocusedUnvanRef.current = "";
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      cariKodRef.current?.focus();
                      cariKodRef.current?.select();
                    }
                  }}
                  placeholder="TCKN / VKN / Pasaport"
                  title="TCKN (11 hane), VKN (10 hane) veya Pasaport No"
                  style={{ fontSize: "12px", fontFamily: "monospace", fontWeight: 600 }}
                />
                <Button
                  variant="outline-secondary"
                  className="px-1.5 py-0 d-flex align-items-center"
                  onClick={() => {
                    const val = (aliciVknTckn && aliciVknTckn !== "11111111111" ? aliciVknTckn : "").trim();
                    if (val) {
                      const { cariler: mc, kayitsizlar: mk, totalCount } = findMatchingCustomers("vkn", val);
                      if (totalCount === 1) {
                        if (mc.length === 1) {
                          void handleSelectCustomer({
                            type: "registered",
                            id: mc[0].id,
                            kod: mc[0].kod,
                            unvan: mc[0].ad || (mc[0] as any).unvan || "",
                            vergiKimlikNo: mc[0].vergiKimlikNo || "",
                            adres: mc[0].adres || "",
                            telefon: mc[0].telefon || "",
                            raw: mc[0],
                          });
                        } else if (mk.length === 1) {
                          void handleSelectCustomer({
                            type: "unregistered",
                            id: null,
                            kod: "",
                            unvan: mk[0].ad || mk[0].unvan || "",
                            vergiKimlikNo: mk[0].vergiKimlikNo || "",
                            adres: mk[0].adres || "",
                            telefon: mk[0].telefon || "",
                            raw: mk[0],
                          });
                        }
                        cariKodRef.current?.focus();
                        cariKodRef.current?.select();
                        return;
                      }
                    }
                    lastModalCallerRef.current = "vkn";
                    setMusteriSearchTerm(val);
                    setCariSearchField("vkn");
                    setShowMusteriModal(true);
                  }}
                  title="Cari / Müşteri Seç (F4 / Dürbün)"
                >
                  <IconBinoculars size={13} />
                </Button>
                <Button
                  variant="outline-danger"
                  size="sm"
                  className="px-1.5 py-0 d-flex align-items-center justify-content-center border border-danger text-danger bg-white"
                  onClick={() => handleMasakQuery()}
                  disabled={isSearchingMasak}
                  title="MASAK Malvarlığı Dondurulanlar Listesinde Sorgula"
                  style={{ height: "26px", minWidth: "28px" }}
                >
                  {isSearchingMasak ? (
                    <Spinner size="sm" animation="border" style={{ width: 12, height: 12 }} />
                  ) : (
                    <IconShieldCheck size={15} className="text-danger" />
                  )}
                </Button>
                <GibFisDugmesi no={aliciVknTckn} bekliyor={gibSorgulaniyor} onClick={() => void gibDugmesineBasildi()} />
              </InputGroup>
            </div>

            {/* Cari Kodu */}
            <div className="d-flex align-items-center gap-1" style={{ minWidth: "180px" }}>
              <label style={{ width: 65, minWidth: 65, fontSize: "12px", fontWeight: 600 }} className="mb-0 text-secondary">
                Cari Kodu
              </label>
              <InputGroup size="sm" style={{ width: "120px" }}>
                <Form.Control
                  ref={cariKodRef}
                  size="sm"
                  value={cariKod}
                  onChange={(e) => setCariKod(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleCariKodLookup(cariKod, true);
                      aliciUnvanRef.current?.focus();
                      aliciUnvanRef.current?.select();
                    }
                  }}
                  onBlur={(e) => {
                    handleCariKodLookup(e.target.value, false);
                  }}
                  placeholder="Cari Kodu"
                  style={{ fontSize: "12px", fontFamily: "monospace", fontWeight: 600 }}
                />
                <Button
                  variant="outline-secondary"
                  className="px-1.5 py-0 d-flex align-items-center"
                  onClick={() => {
                    const val = (cariKod || "").trim();
                    if (val) {
                      const { cariler: mc, totalCount } = findMatchingCustomers("kod", val);
                      if (totalCount === 1 && mc.length === 1) {
                        void handleSelectCustomer({
                          type: "registered",
                          id: mc[0].id,
                          kod: mc[0].kod,
                          unvan: mc[0].ad || (mc[0] as any).unvan || "",
                          vergiKimlikNo: mc[0].vergiKimlikNo || "",
                          adres: mc[0].adres || "",
                          telefon: mc[0].telefon || "",
                          raw: mc[0],
                        });
                        aliciUnvanRef.current?.focus();
                        aliciUnvanRef.current?.select();
                        return;
                      }
                    }
                    lastModalCallerRef.current = "cariKod";
                    setMusteriSearchTerm(val);
                    setCariSearchField("kod");
                    setShowMusteriModal(true);
                  }}
                  title="Cari Seç"
                >
                  <IconBinoculars size={13} />
                </Button>
              </InputGroup>
            </div>

            {/* Müşteri Adı (+ Dürbün + MASAK Butonu + Nihai Tüketici) */}
            <div className="d-flex align-items-center gap-1">
              <label style={{ width: 75, minWidth: 75, fontSize: "12px", fontWeight: 600 }} className="mb-0 text-secondary">
                Müşteri Adı
              </label>
              <InputGroup size="sm" style={{ width: "240px", maxWidth: "260px" }}>
                <Form.Control
                  ref={aliciUnvanRef}
                  value={aliciUnvan}
                  onFocus={(e) => {
                    e.target.select();
                  }}
                  onChange={(e) => {
                    const newUnvan = e.target.value;
                    setAliciUnvan(newUnvan);
                    if (cariKartId) setCariKartId(null);
                    const newSenaryo = detectScenario(aliciVknTckn, undefined, newUnvan);
                    setSenaryo(newSenaryo);
                  }}
                  onBlur={() => {
                    if (!aliciUnvan || !aliciUnvan.trim() || isAnonymousCustomerName(aliciUnvan)) {
                      setAliciUnvan(DEFAULT_CUSTOMER_NAME);
                      setCariKod("");
                      setCariKartId(null);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const raw = (aliciUnvan || "").trim();
                      if (!raw || isAnonymousCustomerName(raw)) {
                        setAliciUnvan(DEFAULT_CUSTOMER_NAME);
                        setCariKod("");
                        setCariKartId(null);
                        altinHasKuruRef.current?.focus();
                        altinHasKuruRef.current?.select();
                        return;
                      }

                      // Eğer cari zaten seçilmiş ve unvan değiştirilmemişse doğrudan sonraki alana geç
                      if (cariKartId && lastFocusedUnvanRef.current && lastFocusedUnvanRef.current.toLowerCase() === raw.toLowerCase()) {
                        altinHasKuruRef.current?.focus();
                        altinHasKuruRef.current?.select();
                        return;
                      }

                      // Cariler listesinde tek eşleşme varsa doğrudan seç ve sonraki alana geç
                      const { cariler: mc, kayitsizlar: mk, totalCount } = findMatchingCustomers("unvan", raw);
                      if (totalCount === 1) {
                        if (mc.length === 1) {
                          void handleSelectCustomer({
                            type: "registered",
                            id: mc[0].id,
                            kod: mc[0].kod,
                            unvan: mc[0].ad || (mc[0] as any).unvan || "",
                            vergiKimlikNo: mc[0].vergiKimlikNo || "",
                            adres: mc[0].adres || "",
                            telefon: mc[0].telefon || "",
                            raw: mc[0],
                          });
                        } else if (mk.length === 1) {
                          void handleSelectCustomer({
                            type: "unregistered",
                            id: null,
                            kod: "",
                            unvan: mk[0].ad || mk[0].unvan || "",
                            vergiKimlikNo: mk[0].vergiKimlikNo || "",
                            adres: mk[0].adres || "",
                            telefon: mk[0].telefon || "",
                            raw: mk[0],
                          });
                        }
                        altinHasKuruRef.current?.focus();
                        altinHasKuruRef.current?.select();
                        return;
                      }

                      lastModalCallerRef.current = "unvan";
                      setMusteriSearchTerm(raw);
                      setCariSearchField("unvan");
                      setShowMusteriModal(true);
                    }
                  }}
                />
                <Button
                  variant="outline-secondary"
                  className="px-1.5 py-0 d-flex align-items-center"
                  onClick={() => {
                    const raw = (aliciUnvan || "").trim();
                    const val = isAnonymousCustomerName(raw) ? "" : raw;
                    if (val) {
                      const { cariler: mc, kayitsizlar: mk, totalCount } = findMatchingCustomers("unvan", val);
                      if (totalCount === 1) {
                        if (mc.length === 1) {
                          void handleSelectCustomer({
                            type: "registered",
                            id: mc[0].id,
                            kod: mc[0].kod,
                            unvan: mc[0].ad || (mc[0] as any).unvan || "",
                            vergiKimlikNo: mc[0].vergiKimlikNo || "",
                            adres: mc[0].adres || "",
                            telefon: mc[0].telefon || "",
                            raw: mc[0],
                          });
                        } else if (mk.length === 1) {
                          void handleSelectCustomer({
                            type: "unregistered",
                            id: null,
                            kod: "",
                            unvan: mk[0].ad || mk[0].unvan || "",
                            vergiKimlikNo: mk[0].vergiKimlikNo || "",
                            adres: mk[0].adres || "",
                            telefon: mk[0].telefon || "",
                            raw: mk[0],
                          });
                        }
                        altinHasKuruRef.current?.focus();
                        altinHasKuruRef.current?.select();
                        return;
                      }
                    }
                    lastModalCallerRef.current = "unvan";
                    setMusteriSearchTerm(val);
                    setCariSearchField("unvan");
                    setShowMusteriModal(true);
                  }}
                  title="Cari / Müşteri Seç (F4)"
                >
                  <IconBinoculars size={13} />
                </Button>
                <Button
                  variant="outline-danger"
                  size="sm"
                  className="px-1.5 py-0 d-flex align-items-center justify-content-center border border-danger text-danger bg-white"
                  onClick={() => handleMasakQuery(aliciUnvan, aliciVknTckn)}
                  disabled={isSearchingMasak}
                  title="Müşteri Adı ile MASAK Listelerinde Sorgula"
                  style={{ height: "26px", minWidth: "28px" }}
                >
                  {isSearchingMasak ? (
                    <Spinner size="sm" animation="border" style={{ width: 12, height: 12 }} />
                  ) : (
                    <IconShieldCheck size={15} className="text-danger" />
                  )}
                </Button>
              </InputGroup>
              <Button
                variant="outline-primary"
                size="sm"
                className="px-1.5 py-0"
                onClick={handleSetNihaiTuketici}
                title="Nihai Tüketici Olarak Doldur"
                style={{ fontSize: "11px", whiteSpace: "nowrap" }}
              >
                Nihai
              </Button>
            </div>

            {/* Has Kuru */}
            <div className="d-flex align-items-center gap-1" style={{ minWidth: "140px" }}>
              <label style={{ fontSize: "12px", fontWeight: 600, whiteSpace: "nowrap" }} className="mb-0 text-secondary">
                Has Kuru
              </label>
              <Form.Control
                ref={altinHasKuruRef}
                type="number"
                size="sm"
                value={altinHasKuru}
                onFocus={(e) => e.target.select()}
                onChange={(e) => handleAltinHasKuruChange(e.target.value)}
                disabled={!kurDegistirilebilir(kYetki)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    vergiDairesiRef.current?.focus();
                    vergiDairesiRef.current?.select();
                  }
                }}
                className="font-monospace text-end"
                style={{ width: "95px" }}
              />
            </div>
          </div>

          {/* 2. Satır: Vergi Dairesi | İl / İlçe | Telefon | E-Posta | Adres */}
          <div className="d-flex align-items-center gap-2 flex-wrap">
            {/* Vergi Dairesi */}
            <div className="d-flex align-items-center gap-1">
              <label style={{ width: 75, minWidth: 75, fontSize: "12px", fontWeight: 600 }} className="mb-0 text-secondary">
                Vergi Dairesi
              </label>
              <Form.Control
                ref={vergiDairesiRef}
                size="sm"
                value={vergiDairesi}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setVergiDairesi(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    ilRef.current?.focus();
                    ilRef.current?.select();
                  }
                }}
                style={{ width: "135px", fontSize: "12px" }}
              />
            </div>

            {/* İl / İlçe */}
            <div className="d-flex align-items-center gap-1">
              <label style={{ width: 55, minWidth: 55, fontSize: "12px", fontWeight: 600 }} className="mb-0 text-secondary">
                İl / İlçe
              </label>
              <div className="d-flex gap-1">
                <Form.Control
                  ref={ilRef}
                  size="sm"
                  placeholder="İl"
                  value={il}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setIl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      ilceRef.current?.focus();
                      ilceRef.current?.select();
                    }
                  }}
                  style={{ width: "85px", fontSize: "12px" }}
                />
                <Form.Control
                  ref={ilceRef}
                  size="sm"
                  placeholder="İlçe"
                  value={ilce}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setIlce(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      telefonRef.current?.focus();
                      telefonRef.current?.select();
                    }
                  }}
                  style={{ width: "95px", fontSize: "12px" }}
                />
              </div>
            </div>

            {/* Telefon */}
            <div className="d-flex align-items-center gap-1">
              <label style={{ width: 50, minWidth: 50, fontSize: "12px", fontWeight: 600 }} className="mb-0 text-secondary">
                Telefon
              </label>
              <Form.Control
                ref={telefonRef}
                size="sm"
                value={telefon}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setTelefon(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    epostaRef.current?.focus();
                    epostaRef.current?.select();
                  }
                }}
                style={{ width: "120px", fontSize: "12px" }}
              />
            </div>

            {/* E-Posta */}
            <div className="d-flex align-items-center gap-1">
              <label style={{ width: 50, minWidth: 50, fontSize: "12px", fontWeight: 600 }} className="mb-0 text-secondary">
                E-Posta
              </label>
              <Form.Control
                ref={epostaRef}
                size="sm"
                type="email"
                value={eposta}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setEposta(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    adresRef.current?.focus();
                    adresRef.current?.select();
                  }
                }}
                style={{ width: "155px", fontSize: "12px" }}
              />
            </div>

            {/* Adres */}
            <div className="d-flex align-items-center gap-1">
              <label style={{ width: 45, minWidth: 45, fontSize: "12px", fontWeight: 600 }} className="mb-0 text-secondary">
                Adres
              </label>
              <Form.Control
                ref={adresRef}
                size="sm"
                value={adres}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setAdres(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (items.length > 0) {
                      focusGridCell(items[0].id, "barkod", "select");
                    }
                  }
                }}
                style={{ width: "220px", fontSize: "12px" }}
              />
            </div>
          </div>
        </Card.Body>
      </Card>

      {/* ─── 4. Satış Kalemleri Grid Tablosu (Ayrı Dış Dikdörtgen Kutu) ─── */}
      <Card className="shadow-sm mb-2 border rounded-2 fis-theme-card" data-fis-theme="active" style={{ backgroundColor: activeFisThemeBg }}>
        <Card.Body className="p-2 fis-theme-card-body" data-fis-theme="active" style={{ backgroundColor: activeFisThemeBg }}>
          {/* Kolon Görünürlük Kontrol Şeridi */}
          <div className="d-flex align-items-center justify-content-end gap-1" style={{ marginBottom: "2px", lineHeight: 1 }}>
            <FisKolonDropdown
              id="perakende-grid-col-toggle"
              autoMode={kalemColAutoMode}
              onToggleAuto={toggleKalemColAutoMode}
              onToggleCol={toggleKalemCol}
              effectiveCols={effectiveKalemColVisibility}
              columns={[
                { key: "urunAdi", label: "Ürün Açıklaması / Model" },
                { key: "ayar", label: "Ayar" },
                { key: "adet", label: "Adet" },
                { key: "miktar", label: "Miktar" },
                { key: "hasGram", label: "Has" },
                { key: "fiyat", label: "Fiyat" },
                { key: "para", label: "Para" },
                { key: "kur", label: "Kur" },
                { key: "tutar", label: "Tutar" },
              ]}
            />
          </div>
          <div
            className="table-responsive w-100"
            style={{ minHeight: "160px", overflowX: "auto" }}
          >
            <Table
              bordered
              size="sm"
              hover
              className="mb-0 align-middle text-nowrap w-100"
              style={{ fontSize: "11.5px" }}
            >
              <thead style={{ background: "#d9e8fb", color: "#000" }}>
                <tr className="text-center align-middle">
                  <th style={{ width: "3%", minWidth: "28px" }} className="text-center">#</th>
                  <th style={{ width: "14%", minWidth: "120px" }} className="text-center">Barkod</th>
                  {effectiveKalemColVisibility.urunAdi && <th style={{ width: "28%", minWidth: "180px" }} className="text-center">Ürün Açıklaması / Model</th>}
                  {effectiveKalemColVisibility.ayar && <th style={{ width: "7%", minWidth: "60px" }} className="text-center">Ayar</th>}
                  {effectiveKalemColVisibility.adet && <th style={{ width: "6%", minWidth: "55px" }} className="text-center">Adet</th>}
                  {effectiveKalemColVisibility.miktar && <th style={{ width: linesMiktarColWidth, minWidth: linesMiktarColWidth }} className="text-center">Miktar</th>}
                  {effectiveKalemColVisibility.hasGram && <th style={{ width: "9%", minWidth: "75px" }} className="text-center">Has</th>}
                  {effectiveKalemColVisibility.fiyat && <th style={{ width: "10%", minWidth: "85px" }} className="text-center">Fiyat</th>}
                  {effectiveKalemColVisibility.para && <th style={{ width: "6%", minWidth: "55px" }} className="text-center">Para</th>}
                  {effectiveKalemColVisibility.kur && <th style={{ width: "9%", minWidth: "75px" }} className="text-center">Kur</th>}
                  {effectiveKalemColVisibility.tutar && <th style={{ width: "10%", minWidth: "85px" }} className="text-center">Tutar</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => {
                  const isBarkodlu = Boolean(
                    item.isBarkodlu ||
                    item.altinUrunId ||
                    (item.barkod && String(item.barkod).trim() && item.urunTipi === undefined)
                  );
                  const hasProduct = Boolean((item.barkod && String(item.barkod).trim()) || (item.urunAdi && String(item.urunAdi).trim()) || item.altinUrunId || (item.birimFiyat && Number(item.birimFiyat) > 0));
                  const isZD = !isBarkodlu && isKalemZiynetOrDoviz(item);
                  const isKalemFilled = Boolean(
                    (item.miktar && String(item.miktar).trim() !== "" && (Number(item.miktar) > 0 || parseDecimal(item.miktar) > 0)) ||
                    (item.adet && String(item.adet).trim() !== "" && (Number(item.adet) > 0 || parseDecimal(item.adet) > 0))
                  );
                  const isAdetMissing = hasProduct && isZD && (userDovizZiynetGirisSekli === 0) && !isKalemFilled;
                  const isMiktarMissing = hasProduct && (!isZD || (isZD && userDovizZiynetGirisSekli === 1)) && (!isZD ? (!item.miktar || String(item.miktar).trim() === "" || Number(item.miktar) <= 0 || parseDecimal(item.miktar) <= 0) : !isKalemFilled);

                  return (
                    <tr
                      key={item.id}
                      data-row-id={item.id}
                      data-table-type="kalemler"
                      style={{
                        backgroundColor: idx % 2 === 0 ? "#ffffff" : "#fdfdfd",
                      }}
                    >
                      {/* Satır Sıra No */}
                      <td className="text-center text-muted fw-bold" style={{ fontSize: "11px", verticalAlign: "middle" }}>
                        <div className="d-flex align-items-center justify-content-center gap-1">
                          <span>{idx + 1}</span>
                          <Button
                            variant="link"
                            size="sm"
                            className="p-0 text-danger opacity-50 hover-opacity-100"
                            onClick={() => handleDeleteRow(item.id)}
                            title="Satırı Sil (F6)"
                            style={{ lineHeight: 1 }}
                          >
                            <IconTrash size={12} />
                          </Button>
                        </div>
                      </td>

                      {/* Barkod (+ Dürbün) */}
                      <td style={{ padding: "2px 4px" }}>
                        <div className="input-group input-group-sm">
                          <input
                            ref={(el) => {
                              rowInputRefs.current[`${item.id}_barkod`] = el;
                            }}
                            type="text"
                            className="form-control form-control-sm font-monospace fw-bold p-1 text-primary"
                            style={{ fontSize: "12px" }}
                            value={item.barkod}
                            onChange={(e) => handleUpdateItem(item.id, "barkod", e.target.value)}
                            onKeyDown={(e) => handleGridKeyDown(e, idx, "barkod", item.id)}
                            onFocus={() => {
                              setActiveRowIndex(idx);
                              cleanupEmptyRows(idx);
                              cleanupEmptyOdemeRows(null);
                            }}
                            placeholder="Barkod Okut..."
                          />
                          <Button
                            variant="outline-secondary"
                            size="sm"
                            className="px-1.5 py-0 d-flex align-items-center"
                            onClick={() => {
                              openProductLookup(item.id, (String(item.barkod) || "").trim(), true);
                            }}
                            title="Barkod Listesinden Seç (F4)"
                          >
                            <IconBinoculars size={13} />
                          </Button>
                        </div>
                      </td>

                      {/* Ürün Adı */}
                      {effectiveKalemColVisibility.urunAdi && (
                      <td style={{ padding: "2px 4px" }}>
                        <input
                          ref={(el) => {
                            rowInputRefs.current[`${item.id}_urunAdi`] = el;
                          }}
                          type="text"
                          readOnly={isBarkodlu}
                          tabIndex={isBarkodlu ? -1 : 0}
                          className="form-control form-control-sm p-1"
                          style={{
                            fontSize: "12px",
                            backgroundColor: isBarkodlu ? "#f8fafc" : undefined,
                            cursor: isBarkodlu ? "not-allowed" : undefined,
                            color: isBarkodlu ? "#475569" : undefined,
                          }}
                          value={item.urunAdi}
                          onChange={(e) => handleUpdateItem(item.id, "urunAdi", e.target.value)}
                          onKeyDown={(e) => handleGridKeyDown(e, idx, "urunAdi", item.id)}
                          onFocus={() => {
                            setActiveRowIndex(idx);
                            cleanupEmptyRows(idx);
                            cleanupEmptyOdemeRows(null);
                          }}
                          placeholder="Ürün adı..."
                        />
                      </td>
                      )}

                      {/* Ayar */}
                      {effectiveKalemColVisibility.ayar && (
                      <td style={{ padding: "2px 4px" }}>
                        <div className="input-group input-group-sm">
                          <input
                            ref={(el) => {
                              rowInputRefs.current[`${item.id}_ayar`] = el;
                            }}
                            type="text"
                            readOnly={isBarkodlu}
                            tabIndex={isBarkodlu ? -1 : 0}
                            className="form-control form-control-sm text-center fw-bold p-1"
                            style={{
                              fontSize: "11.5px",
                              backgroundColor: isBarkodlu ? "#f8fafc" : undefined,
                              cursor: isBarkodlu ? "not-allowed" : undefined,
                              color: isBarkodlu ? "#475569" : undefined,
                            }}
                            value={item.ayar}
                            onChange={(e) => handleUpdateItem(item.id, "ayar", e.target.value)}
                            onKeyDown={(e) => {
                              if (!isBarkodlu && (e.key === "F4" || (e.key === "Enter" && !item.ayar))) {
                                e.preventDefault();
                                setActiveAyarRowId(item.id);
                                setShowAyarModal(true);
                                return;
                              }
                              handleGridKeyDown(e, idx, "ayar", item.id);
                            }}
                            onFocus={() => {
                              setActiveRowIndex(idx);
                              cleanupEmptyRows(idx);
                              cleanupEmptyOdemeRows(null);
                            }}
                          />
                          <Button
                            variant="outline-secondary"
                            size="sm"
                            disabled={isBarkodlu}
                            className="px-1 py-0 d-flex align-items-center"
                            onClick={() => {
                              if (!isBarkodlu) {
                                setActiveAyarRowId(item.id);
                                setShowAyarModal(true);
                              }
                            }}
                            title={isBarkodlu ? "Barkodlu üründe ayar sabittir" : "Ayar Seç (F4)"}
                          >
                            <IconBinoculars size={12} />
                          </Button>
                        </div>
                      </td>
                      )}

                      {/* Adet */}
                      {effectiveKalemColVisibility.adet && (
                      <td style={{ padding: "2px 4px" }}>
                        <input
                          ref={(el) => {
                            rowInputRefs.current[`${item.id}_adet`] = el;
                          }}
                          type="text"
                          inputMode="numeric"
                          readOnly={(!isBarkodlu && !isZD) || (isZD && userDovizZiynetGirisSekli === 1)}
                          tabIndex={((!isBarkodlu && !isZD) || (isZD && userDovizZiynetGirisSekli === 1)) ? -1 : 0}
                          className={`form-control form-control-sm text-center font-monospace p-1 ${isAdetMissing ? "is-invalid border-danger border-2 text-danger fw-bold" : isBarkodlu ? "fw-bold text-primary" : ""}`}
                          style={{
                            fontSize: "12px",
                            backgroundColor: isAdetMissing ? "#fee2e2" : ((!isBarkodlu && !isZD) || (isZD && userDovizZiynetGirisSekli === 1)) ? "#e9ecef" : (isBarkodlu ? "#f0f9ff" : undefined),
                            cursor: ((!isBarkodlu && !isZD) || (isZD && userDovizZiynetGirisSekli === 1)) ? "not-allowed" : undefined,
                            border: isAdetMissing ? "2px solid #dc2626" : undefined,
                            boxShadow: isAdetMissing ? "0 0 0 2px rgba(220, 38, 38, 0.4)" : undefined,
                          }}
                          value={((!isBarkodlu && !isZD) || (isZD && userDovizZiynetGirisSekli === 1)) ? "" : (item.adet ?? "")}
                          onChange={(e) => {
                            if (!((!isBarkodlu && !isZD) || (isZD && userDovizZiynetGirisSekli === 1))) {
                              handleUpdateItem(item.id, "adet", e.target.value);
                            }
                          }}
                          onBlur={() => {
                            if (!((!isBarkodlu && !isZD) || (isZD && userDovizZiynetGirisSekli === 1))) {
                              if (!item.adet || parseDecimal(item.adet) <= 0) {
                                handleUpdateItem(item.id, "adet", 1);
                              } else {
                                handleUpdateItem(item.id, "adet", item.adet);
                              }
                            }
                          }}
                          onKeyDown={(e) => handleGridKeyDown(e, idx, "adet", item.id)}
                          onFocus={() => {
                            setActiveRowIndex(idx);
                            cleanupEmptyRows(idx);
                            cleanupEmptyOdemeRows(null);
                          }}
                          title={((!isBarkodlu && !isZD) || (isZD && userDovizZiynetGirisSekli === 1)) ? "Adet pasiftir" : (isAdetMissing ? "Lütfen adet giriniz" : undefined)}
                        />
                      </td>
                      )}

                      {/* Miktar */}
                      {effectiveKalemColVisibility.miktar && (
                      <td style={{ padding: "2px 4px" }}>
                        <input
                          ref={(el) => {
                            rowInputRefs.current[`${item.id}_miktar`] = el;
                          }}
                          type="text"
                          inputMode="decimal"
                          readOnly={isZD && userDovizZiynetGirisSekli === 0}
                          tabIndex={(isZD && userDovizZiynetGirisSekli === 0) ? -1 : 0}
                          className={`form-control form-control-sm text-center font-monospace p-1 ${isMiktarMissing ? "is-invalid border-danger border-2 text-danger fw-bold" : isBarkodlu && !isZD ? "fw-bold text-primary" : ""}`}
                          style={{
                            fontSize: "12px",
                            backgroundColor: (isZD && userDovizZiynetGirisSekli === 0) ? "#e9ecef" : (isMiktarMissing ? "#fee2e2" : isBarkodlu ? "#f0f9ff" : undefined),
                            cursor: (isZD && userDovizZiynetGirisSekli === 0) ? "not-allowed" : undefined,
                            color: (isZD && userDovizZiynetGirisSekli === 0) ? "#6c757d" : undefined,
                            border: isMiktarMissing ? "2px solid #dc2626" : isBarkodlu && !isZD ? "1.5px solid #bae6fd" : undefined,
                            boxShadow: isMiktarMissing ? "0 0 0 2px rgba(220, 38, 38, 0.4)" : undefined,
                          }}
                          value={(isZD && userDovizZiynetGirisSekli === 0) ? "" : (item.miktar ?? "")}
                          onChange={(e) => {
                            if (!(isZD && userDovizZiynetGirisSekli === 0)) {
                              handleUpdateItem(item.id, "miktar", e.target.value);
                            }
                          }}
                          onBlur={() => {
                            if (!(isZD && userDovizZiynetGirisSekli === 0)) {
                              handleUpdateItem(item.id, "miktar", item.miktar);
                            }
                          }}
                          onKeyDown={(e) => handleGridKeyDown(e, idx, "miktar", item.id)}
                          onFocus={() => {
                            setActiveRowIndex(idx);
                            cleanupEmptyRows(idx);
                            cleanupEmptyOdemeRows(null);
                          }}
                          title={(isZD && userDovizZiynetGirisSekli === 0) ? "Ziynet/Döviz ürünlerinde adet kullanılır" : isMiktarMissing ? "Lütfen miktar giriniz" : isBarkodlu ? "Barkodlu üründe tanımlı miktar" : undefined}
                        />
                      </td>
                      )}

                      {/* Has (Satıştaki Has) */}
                      {effectiveKalemColVisibility.hasGram && (
                      <td style={{ padding: "2px 4px" }}>
                        <input
                          ref={(el) => {
                            rowInputRefs.current[`${item.id}_hasGram`] = el;
                          }}
                          type="text"
                          readOnly={true}
                          tabIndex={-1}
                          className="form-control form-control-sm text-end font-monospace p-1"
                          style={{
                            fontSize: "12px",
                            backgroundColor: "#f8fafc",
                            cursor: "default",
                            color: "#475569",
                          }}
                          value={
                            parseDecimal(item.hasGram) > 0
                              ? parseDecimal(item.hasGram).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })
                              : ""
                          }
                          onFocus={() => {
                            setActiveRowIndex(idx);
                            cleanupEmptyRows(idx);
                            cleanupEmptyOdemeRows(null);
                          }}
                          title={parseDecimal(item.hasGram) > 0 ? `Satıştaki Has: ${item.hasGram}` : undefined}
                        />
                      </td>
                      )}

                      {/* Fiyat */}
                      {effectiveKalemColVisibility.fiyat && (
                      <td style={{ padding: "2px 4px" }}>
                        <input
                          ref={(el) => {
                            rowInputRefs.current[`${item.id}_birimFiyat`] = el;
                          }}
                          type="number"
                          step="0.01"
                          readOnly={!kYetki.tutarDegistirme && Number(item.birimFiyat) > 0}
                          title={!kYetki.tutarDegistirme && Number(item.birimFiyat) > 0 ? "Fişte tutar değiştirme yetkiniz yok" : undefined}
                          tabIndex={0}
                          className="form-control form-control-sm text-end font-monospace fw-bold p-1 text-success"
                          style={{
                            fontSize: "12px",
                          }}
                          value={item.birimFiyat}
                          onChange={(e) => handleUpdateItem(item.id, "birimFiyat", e.target.value)}
                          onKeyDown={(e) => handleGridKeyDown(e, idx, "birimFiyat", item.id)}
                          onFocus={() => {
                            setActiveRowIndex(idx);
                            cleanupEmptyRows(idx);
                            cleanupEmptyOdemeRows(null);
                          }}
                          placeholder="0.00"
                        />
                      </td>
                      )}

                      {/* Para (Ürünün Fiyat Döviz Kodu: USD, TL vb.) */}
                      {effectiveKalemColVisibility.para && (
                      <td style={{ padding: "2px 4px" }}>
                        <input
                          ref={(el) => {
                            rowInputRefs.current[`${item.id}_paraKodu`] = el;
                          }}
                          type="text"
                          readOnly={true}
                          tabIndex={-1}
                          className="form-control form-control-sm text-center font-monospace fw-bold p-1"
                          style={{
                            fontSize: "11.5px",
                            backgroundColor: "#f8fafc",
                            cursor: "default",
                            color: "#0f172a",
                          }}
                          value={hasProduct ? (item.paraKodu || (isBarkodlu ? "USD" : "TL")) : ""}
                          onFocus={() => {
                            setActiveRowIndex(idx);
                            cleanupEmptyRows(idx);
                            cleanupEmptyOdemeRows(null);
                          }}
                        />
                      </td>
                      )}

                      {/* Kur */}
                      {effectiveKalemColVisibility.kur && (
                      <td style={{ padding: "2px 4px" }}>
                        <input
                          ref={(el) => {
                            rowInputRefs.current[`${item.id}_kur`] = el;
                          }}
                          type="number"
                          step="0.0001"
                          readOnly={isBarkodlu}
                          tabIndex={isBarkodlu ? -1 : 0}
                          className="form-control form-control-sm text-end font-monospace p-1"
                          style={{
                            fontSize: "12px",
                            backgroundColor: isBarkodlu ? "#f8fafc" : undefined,
                            cursor: isBarkodlu ? "not-allowed" : undefined,
                            color: isBarkodlu ? "#475569" : undefined,
                          }}
                          value={item.kur ?? ""}
                          onChange={(e) => handleUpdateItem(item.id, "kur", e.target.value)}
                          onKeyDown={(e) => handleGridKeyDown(e, idx, "kur", item.id)}
                          onFocus={() => {
                            setActiveRowIndex(idx);
                            cleanupEmptyRows(idx);
                            cleanupEmptyOdemeRows(null);
                          }}
                          placeholder="1.00"
                          title={isBarkodlu ? "Barkodlu üründe kur sabittir" : undefined}
                        />
                      </td>
                      )}

                      {/* Satır Toplamı */}
                      {effectiveKalemColVisibility.tutar && (
                      <td className="text-end font-monospace fw-bold text-dark px-2" style={{ fontSize: "12px" }}>
                        {parseDecimal(item.toplamTutar || item.tutar) > 0
                          ? `${parseDecimal(item.toplamTutar || item.tutar).toLocaleString("tr-TR", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })} ₺`
                          : "-"}
                      </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
        </Card.Body>
      </Card>

      {/* ─── 5. Bottom Sections: ÖDEME TABLOSU (Solda) | TL/HAS Özet (Sağda) ─── */}
      <Card className="shadow-sm mb-2 border rounded-2 fis-theme-card" data-fis-theme="active" style={{ backgroundColor: activeFisThemeBg }}>
        <Card.Body className="p-2 fis-theme-card-body" data-fis-theme="active" style={{ backgroundColor: activeFisThemeBg }}>
          <Row className="g-2 align-items-start mb-0">
            {/* SOLDA: Ödeme / Tahsilat Tablosu (Sarraf Fişi ile Birebir Aynı Tasarım) */}
            <Col xs={12} lg={8} md={7}>
              <div className="border rounded bg-white shadow-sm overflow-hidden">
                <div className="bg-light px-2 py-1 border-bottom d-flex justify-content-between align-items-center">
                  <span className="fw-bold text-secondary" style={{ fontSize: "12px" }}>
                    ÖDEME / TAHSİLAT TABLOSU
                  </span>
                  <FisKolonDropdown
                    id="perakende-odeme-col-toggle"
                    autoMode={odemeColAutoMode}
                    onToggleAuto={toggleOdemeColAutoMode}
                    onToggleCol={toggleOdemeCol}
                    effectiveCols={effectiveOdemeColVisibility}
                    columns={[
                      { key: "kod", label: "Kod" },
                      { key: "aciklama", label: "Açıklama" },
                      { key: "para", label: "Para / İskonto" },
                      { key: "adet", label: "Adet" },
                      { key: "miktar", label: "Miktar" },
                      { key: "milyem", label: "Milyem" },
                      { key: "hasGram", label: "Has Gr" },
                      { key: "kur", label: "Kur / Oran" },
                      { key: "tutar", label: "Tutar (TL)" },
                    ]}
                  />
                </div>
                <div style={{ overflowX: "auto" }}>
                  <Table bordered size="sm" hover className="mb-0 align-middle text-nowrap" style={{ fontSize: "11.5px" }}>
                    <thead style={{ background: "#d9e8fb", color: "#000" }}>
                      <tr className="text-center align-middle">
                        <th style={{ width: 25 }} className="text-center">#</th>
                        <th style={{ width: 85 }} className="text-center">Tür</th>
                        {effectiveOdemeColVisibility.kod && <th style={{ width: 110 }} className="text-center">Kod</th>}
                        {effectiveOdemeColVisibility.aciklama && <th style={{ width: 140 }} className="text-center">Açıklama</th>}
                        {effectiveOdemeColVisibility.para && <th style={{ width: 110 }} className="text-center">Para / İskonto</th>}
                        {effectiveOdemeColVisibility.adet && <th style={{ width: odemeAdetColWidth, minWidth: odemeAdetColWidth }} className="text-center">Adet</th>}
                        {effectiveOdemeColVisibility.miktar && <th style={{ width: odemeMiktarColWidth, minWidth: odemeMiktarColWidth }} className="text-center">Miktar</th>}
                        {effectiveOdemeColVisibility.milyem && <th style={{ width: 70 }} className="text-center">Milyem</th>}
                        {effectiveOdemeColVisibility.hasGram && <th style={{ width: 85 }} className="text-center">Has Gr</th>}
                        {effectiveOdemeColVisibility.kur && <th style={{ width: 95 }} className="text-center">Kur / Oran</th>}
                        {effectiveOdemeColVisibility.tutar && <th style={{ width: 110 }} className="text-center">Tutar (TL)</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {(odemeRows || []).filter(Boolean).map((oRow, rowIndex) => {
                        const isTLRow =
                          (oRow.paraKodu || "").trim().toUpperCase() === "TL" ||
                          (oRow.paraKodu || "").trim().toUpperCase() === "TRY" ||
                          (oRow.paraKodu || "").trim().toUpperCase() === "TRL" ||
                          oRow.odemeAraciTuru === 2;
                        const isZiynet = isZiynetRowOrProduct(oRow);
                        const isForeignDoviz = !isTLRow && isDovizRowOrProduct(oRow);
                        const isOdemeZD = isZiynet || isForeignDoviz;
                        const isMetal = !isOdemeZD && isAltinOrGumusRow(oRow, odemeUrunList);
                        const isPosRow = oRow.odemeAraciTuru === 2;
                        const isHesapRow = oRow.odemeAraciTuru === 3;
                        const isVeresiyeRow =
                          oRow.odemeAraciTuru === 1 ||
                          (!isPosRow &&
                            !isHesapRow &&
                            (oRow.paraKodu?.trim().toUpperCase() === "VERESIYE" ||
                              oRow.paraAdi?.toUpperCase().includes("VERESİYE") ||
                              oRow.paraAdi?.toUpperCase().includes("AÇIK HESAP")));

                        const isIskontoRow =
                          Boolean(oRow.iskontoId) ||
                          oRow.paraKodu?.trim().toUpperCase().startsWith("ISK") ||
                          oRow.paraAdi?.toUpperCase().includes("İSKONTO") ||
                          oRow.paraAdi?.toUpperCase().includes("ISKONTO") ||
                          (oRow.odemeAraciTuru === 3 && (oRow.cariKod?.toUpperCase().startsWith("ISK") || oRow.cariUnvan?.toUpperCase().includes("İSKONTO") || oRow.cariUnvan?.toUpperCase().includes("ISKONTO"))) ||
                          (oRow.paraId !== undefined && oRow.paraId !== null && Number(oRow.paraId) >= 100000);

                        const isOverpaidVeresiye = farkTL < -0.01 && isVeresiyeRow;
                        const isOdemeRowTL = !isIskontoRow && !isMetal && (
                          (oRow.paraKodu || "").trim().toUpperCase() === "TL" ||
                          (oRow.paraKodu || "").trim().toUpperCase() === "TRY" ||
                          (oRow.paraKodu || "").trim().toUpperCase() === "TRL" ||
                          (!oRow.paraKodu && (oRow.odemeAraciTuru === 0 || oRow.odemeAraciTuru === 2 || oRow.odemeAraciTuru === 3))
                        );

                        // Veresiye satırları açık kırmızı (#fee2e2 / #991b1b)
                        // İskonto satırları açık yeşil (#dcfce7 / #166534)
                        const rowBg = isVeresiyeRow
                          ? "#fee2e2"
                          : isIskontoRow
                            ? "#dcfce7"
                            : rowIndex === activeOdemeRowIndex
                              ? "#edf5ff"
                              : "#ffffff";

                        const rowTextColor = isVeresiyeRow
                          ? "#991b1b"
                          : isIskontoRow
                            ? "#166534"
                            : undefined;

                        const rowBorderColor = isVeresiyeRow
                          ? "#fca5a5"
                          : isIskontoRow
                            ? "#86efac"
                            : undefined;

                        const hasPayment = Boolean((oRow.paraKodu && oRow.paraKodu.trim() !== "") || (oRow.paraAdi && oRow.paraAdi.trim() !== "") || (oRow.odemeAraciTuru !== 0 && oRow.odemeAraciTuru !== undefined) || (oRow.cariKod && oRow.cariKod.trim() !== "") || (oRow.kur && Number(oRow.kur) > 0));
                        const isAltinOrGumus = !isIskontoRow && !isZiynet && !isForeignDoviz && !isTLRow && (oRow.urunTipi === 1 || oRow.urunTipi === 2 || isAltinOrGumusRow(oRow, odemeUrunList));
                        const isZD = isZiynet || isForeignDoviz || isTLRow;
                        const isAdetOpen = !isAltinOrGumus && (!isZD || userDovizZiynetGirisSekli === 0);
                        const isMiktarOpen = isAltinOrGumus || (isZD && userDovizZiynetGirisSekli === 1);
                        const isOdemeAdetMissing = hasPayment && isAdetOpen && (!oRow.adet || String(oRow.adet).trim() === "" || parseDecimal(oRow.adet) <= 0);
                        const isOdemeMiktarMissing = hasPayment && isMiktarOpen && (!oRow.miktar || String(oRow.miktar).trim() === "" || parseDecimal(oRow.miktar) <= 0);

                        return (
                          <tr
                            key={oRow.id}
                            data-row-id={oRow.id}
                            data-table-type="odeme"
                            className={isVeresiyeRow ? "table-danger" : isIskontoRow ? "table-success" : (rowIndex === activeOdemeRowIndex ? "table-primary" : "")}
                            style={{
                              backgroundColor: rowBg,
                              "--bs-table-bg": rowBg,
                              "--bs-table-accent-bg": rowBg,
                              "--bs-table-hover-bg": isVeresiyeRow ? "#fecaca" : isIskontoRow ? "#bbf7d0" : "#dbeafe",
                            } as any}
                          >
                            <td className="text-muted text-center" style={{ padding: "2px", fontSize: "10px", verticalAlign: "middle", backgroundColor: rowBg, color: rowTextColor, borderColor: rowBorderColor }}>
                              <div className="d-flex align-items-center justify-content-center gap-1">
                                <span>{rowIndex + 1}</span>
                                <Button
                                  variant="link"
                                  size="sm"
                                  className="p-0 text-danger opacity-50 hover-opacity-100"
                                  onClick={() => handleDeleteOdemeRow(oRow.id)}
                                  title="Ödeme Satırını Sil (F6)"
                                  style={{ lineHeight: 1 }}
                                >
                                  <IconTrash size={12} />
                                </Button>
                              </div>
                            </td>

                            {/* Tür Seçimi (Vezne, Cari, POS, Hesap) */}
                            <td style={{ padding: "2px 4px", backgroundColor: rowBg, borderColor: rowBorderColor, verticalAlign: "middle" }}>
                              <Form.Select
                                ref={(el) => { odemeInputRefs.current[`${oRow.id}_odemeAraciTuru`] = el; }}
                                size="sm"
                                value={oRow.odemeAraciTuru ?? 0}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setOdemeRows((prev) => prev.map((r) => {
                                    if (r.id !== oRow.id) return r;
                                    let defKod = "TL";
                                    let defAd = "TÜRK LİRASI";
                                    let defCariId = null;
                                    let defCariKod = "";
                                    let defCariUnvan = "";
                                    if (val === 1) {
                                      defCariKod = (cariKod && cariKod.trim()) ? cariKod.trim() : "";
                                      defCariUnvan = (aliciUnvan && aliciUnvan !== "NİHAİ TÜKETİCİ" && aliciUnvan !== "VERESİYE / AÇIK HESAP") ? aliciUnvan : "";
                                      defKod = "";
                                      defAd = "";
                                      defCariId = cariKartId || null;
                                    } else if (val === 2) {
                                      defKod = "TL";
                                      defAd = "KREDİ KARTI / POS";
                                    } else if (val === 3) {
                                      if (defaultIskonto) {
                                        applyIskontoToOdemeRow(oRow.id, defaultIskonto);
                                        return;
                                      }
                                      defKod = "TL";
                                      defAd = "BANKA HAVALE / EFT";
                                    }
                                    return {
                                      ...r,
                                      odemeAraciTuru: val,
                                      paraKodu: val === 1 ? "" : (val === 0 ? (r.paraKodu || "TL") : defKod),
                                      paraAdi: val === 1 ? "" : defAd,
                                      paraId: null,
                                      cariKartId: defCariId,
                                      cariKod: defCariKod,
                                      cariUnvan: defCariUnvan,
                                      bankaId: null,
                                      iskontoId: null,
                                      adet: "",
                                      miktar: val === 1 ? "" : r.miktar,
                                      milyem: "",
                                      hasGram: "",
                                      kur: val === 1 ? "" : 1,
                                      tutar: val === 1 ? "" : r.tutar,
                                    };
                                  }));
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === " " || e.code === "Space" || e.keyCode === 32) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    let nextVal = ((oRow.odemeAraciTuru ?? 0) + 1) % 4;
                                    if (nextVal === 3 && defaultIskonto) {
                                      applyIskontoToOdemeRow(oRow.id, defaultIskonto);
                                      return;
                                    }
                                    setOdemeRows((prev) => prev.map((r) => {
                                      if (r.id !== oRow.id) return r;
                                      let defKod = "TL";
                                      let defAd = "TÜRK LİRASI";
                                      let defCariId = null;
                                      let defCariKod = "";
                                      let defCariUnvan = "";
                                      if (nextVal === 1) {
                                        defCariKod = (cariKod && cariKod.trim()) ? cariKod.trim() : "";
                                        defCariUnvan = (aliciUnvan && aliciUnvan !== "NİHAİ TÜKETİCİ" && aliciUnvan !== "VERESİYE / AÇIK HESAP") ? aliciUnvan : "";
                                        defKod = "";
                                        defAd = "";
                                        defCariId = cariKartId || null;
                                      } else if (nextVal === 2) {
                                        defKod = "TL";
                                        defAd = "KREDİ KARTI / POS";
                                      } else if (nextVal === 3) {
                                        defKod = "TL";
                                        defAd = "BANKA HAVALE / EFT";
                                      }
                                      return {
                                        ...r,
                                        odemeAraciTuru: nextVal,
                                        paraKodu: nextVal === 1 ? "" : (nextVal === 0 ? (r.paraKodu || "TL") : defKod),
                                        paraAdi: nextVal === 1 ? "" : defAd,
                                        paraId: null,
                                        cariKartId: defCariId,
                                        cariKod: defCariKod,
                                        cariUnvan: defCariUnvan,
                                        bankaId: null,
                                        iskontoId: null,
                                        adet: "",
                                        miktar: nextVal === 1 ? "" : r.miktar,
                                        milyem: "",
                                        hasGram: "",
                                        kur: nextVal === 1 ? "" : 1,
                                        tutar: nextVal === 1 ? "" : r.tutar,
                                      };
                                    }));
                                    return;
                                  }
                                  handleOdemeGridKeyDown(e, rowIndex, "odemeAraciTuru", oRow.id);
                                }}
                                onFocus={() => {
                                  setActiveOdemeRowIndex(rowIndex);
                                  cleanupEmptyOdemeRows(rowIndex);
                                  cleanupEmptyRows(null);
                                }}
                                style={{ fontSize: "11px", padding: "1px 2px", fontWeight: 600 }}
                              >
                                <option value={0}>Vezne</option>
                                <option value={1}>Cari</option>
                                <option value={2}>POS</option>
                                <option value={3}>Hesap</option>
                              </Form.Select>
                            </td>

                            {/* Kod (+ Dürbün / Seç) */}
                            {effectiveOdemeColVisibility.kod && (
                            <td style={{ padding: "2px 4px", backgroundColor: rowBg, borderColor: rowBorderColor, verticalAlign: "middle" }}>
                              {isVeresiyeRow ? (
                                <InputGroup size="sm">
                                  <Form.Control
                                    ref={(el) => { odemeInputRefs.current[`${oRow.id}_cariKod`] = el; }}
                                    value={oRow.cariKod ?? ""}
                                    placeholder="Cari Kod / Dürbün"
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      if (!val) {
                                        setOdemeRows((prev) => prev.map((r) => r.id === oRow.id ? { ...r, cariKod: "", cariKartId: null, cariUnvan: "" } : r));
                                        return;
                                      }
                                      setOdemeRows((prev) => prev.map((r) => r.id === oRow.id ? { ...r, cariKod: val } : r));
                                      const match = cariler.find((c) => (c.kod || "").trim().toLowerCase() === val.trim().toLowerCase());
                                      if (match) {
                                        setOdemeRows((prev) => prev.map((r) => r.id === oRow.id ? { ...r, cariKartId: match.id, cariKod: match.kod, cariUnvan: match.ad || "" } : r));
                                      }
                                    }}
                                    onBlur={(e) => {
                                      const val = e.target.value.trim();
                                      if (val) {
                                        const cMatch = cariler.find((c) => (c.kod || "").toLowerCase() === val.toLowerCase());
                                        if (cMatch) {
                                          setOdemeRows((prev) => prev.map((r) => r.id === oRow.id ? { ...r, cariKartId: cMatch.id, cariKod: cMatch.kod, cariUnvan: cMatch.ad || "" } : r));
                                        }
                                      }
                                    }}
                                    onDoubleClick={() => {
                                      pendingVeresiyeRowIdRef.current = oRow.id;
                                      setCariSearchField("kod");
                                      setMusteriSearchTerm(oRow.cariKod || "");
                                      setShowMusteriModal(true);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === "F4" || e.key === "F3") {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        pendingVeresiyeRowIdRef.current = oRow.id;
                                        setCariSearchField("kod");
                                        setMusteriSearchTerm(oRow.cariKod || "");
                                        setShowMusteriModal(true);
                                        return;
                                      }
                                      handleOdemeGridKeyDown(e, rowIndex, "cariKod", oRow.id);
                                    }}
                                    onFocus={() => {
                                      setActiveOdemeRowIndex(rowIndex);
                                      cleanupEmptyOdemeRows(rowIndex);
                                      cleanupEmptyRows(null);
                                    }}
                                    style={{
                                      fontSize: "11px",
                                      padding: "1px 4px",
                                      backgroundColor: rowBg,
                                      color: rowTextColor,
                                      borderColor: rowBorderColor,
                                    }}
                                  />
                                  <Button
                                    type="button"
                                    tabIndex={-1}
                                    variant={isVeresiyeRow ? "outline-danger" : "outline-secondary"}
                                    className="px-1 py-0 d-flex align-items-center"
                                    onClick={() => {
                                      pendingVeresiyeRowIdRef.current = oRow.id;
                                      setCariSearchField("kod");
                                      setMusteriSearchTerm(oRow.cariKod || "");
                                      setShowMusteriModal(true);
                                    }}
                                    title="Cari Kart Seç (F3/F4)"
                                    style={{
                                      borderColor: isVeresiyeRow ? "#fca5a5" : undefined,
                                      color: isVeresiyeRow ? "#dc2626" : undefined,
                                      backgroundColor: rowBg,
                                    }}
                                  >
                                    <IconBinoculars size={12} />
                                  </Button>
                                </InputGroup>
                              ) : isIskontoRow ? (
                                <InputGroup size="sm">
                                  <Form.Control
                                    ref={(el) => { odemeInputRefs.current[`${oRow.id}_cariKod`] = el; }}
                                    value={oRow.paraKodu || "ISKONTO"}
                                    readOnly
                                    onDoubleClick={() => setShowIskontoModal(true)}
                                    onKeyDown={(e) => {
                                      if (e.key === "F4" || e.key === "F3") {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setShowIskontoModal(true);
                                        return;
                                      }
                                      handleOdemeGridKeyDown(e, rowIndex, "cariKod", oRow.id);
                                    }}
                                    style={{
                                      fontSize: "11px",
                                      padding: "1px 4px",
                                      backgroundColor: rowBg,
                                      color: rowTextColor,
                                      borderColor: rowBorderColor,
                                    }}
                                  />
                                  <Button
                                    type="button"
                                    tabIndex={-1}
                                    variant="outline-success"
                                    className="px-1 py-0 d-flex align-items-center"
                                    onClick={() => setShowIskontoModal(true)}
                                    title="İskonto Seç (F3/F4)"
                                  >
                                    <IconBinoculars size={12} />
                                  </Button>
                                </InputGroup>
                              ) : isPosRow ? (
                                <InputGroup size="sm">
                                  <Form.Control
                                    ref={(el) => { odemeInputRefs.current[`${oRow.id}_cariKod`] = el; }}
                                    value={oRow.cariKod ?? ""}
                                    placeholder="POS Kodu / Dürbün"
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      if (!val) {
                                        setOdemeRows((prev) => prev.map((r) => r.id === oRow.id ? { ...r, cariKod: "", bankaId: null, paraAdi: "" } : r));
                                        return;
                                      }
                                      setOdemeRows((prev) => prev.map((r) => r.id === oRow.id ? { ...r, cariKod: val } : r));
                                      const match = posCihazlari.find((p) => (p.kod || "").trim().toLowerCase() === val.trim().toLowerCase());
                                      if (match) {
                                        setOdemeRows((prev) => prev.map((r) => r.id === oRow.id ? {
                                          ...r,
                                          cariKod: match.kod,
                                          paraAdi: match.ad || "KREDİ KARTI / POS",
                                          bankaId: match.posCihaziId,
                                        } : r));
                                      }
                                    }}
                                    onBlur={(e) => {
                                      const val = e.target.value.trim();
                                      if (val) {
                                        const match = posCihazlari.find((p) => (p.kod || "").toLowerCase() === val.toLowerCase());
                                        if (match) {
                                          setOdemeRows((prev) => prev.map((r) => r.id === oRow.id ? {
                                            ...r,
                                            cariKod: match.kod,
                                            paraAdi: match.ad || "KREDİ KARTI / POS",
                                            bankaId: match.posCihaziId,
                                          } : r));
                                        }
                                      }
                                    }}
                                    onDoubleClick={(e) => {
                                      e.currentTarget.select();
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === "F4" || e.key === "F3") {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setPendingPosRowId(oRow.id);
                                        const s = (oRow.cariKod || "").trim();
                                        setPosSearchTerm((s.toUpperCase() === "TL" || s.toUpperCase() === "TRY" || s.toUpperCase() === "TRL") ? "" : s);
                                        setShowPosModal(true);
                                        return;
                                      }
                                      handleOdemeGridKeyDown(e, rowIndex, "cariKod", oRow.id);
                                    }}
                                    onFocus={() => {
                                      setActiveOdemeRowIndex(rowIndex);
                                      cleanupEmptyOdemeRows(rowIndex);
                                      cleanupEmptyRows(null);
                                    }}
                                    style={{
                                      fontSize: "11px",
                                      padding: "1px 4px",
                                      backgroundColor: rowBg,
                                      color: rowTextColor,
                                      borderColor: rowBorderColor,
                                    }}
                                  />
                                  <Button
                                    type="button"
                                    tabIndex={-1}
                                    variant="outline-secondary"
                                    className="px-1 py-0 d-flex align-items-center"
                                    onClick={() => {
                                      setPendingPosRowId(oRow.id);
                                      const s = (oRow.cariKod || "").trim();
                                      setPosSearchTerm((s.toUpperCase() === "TL" || s.toUpperCase() === "TRY" || s.toUpperCase() === "TRL") ? "" : s);
                                      setShowPosModal(true);
                                    }}
                                    title="POS Cihazı Seç (F3/F4)"
                                    style={{
                                      backgroundColor: rowBg,
                                    }}
                                  >
                                    <IconBinoculars size={12} />
                                  </Button>
                                </InputGroup>
                              ) : isHesapRow ? (
                                <InputGroup size="sm">
                                  <Form.Control
                                    ref={(el) => { odemeInputRefs.current[`${oRow.id}_cariKod`] = el; }}
                                    value={oRow.cariKod ?? ""}
                                    placeholder="İskonto / Hesap / Dürbün"
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      if (!val) {
                                        setOdemeRows((prev) => prev.map((r) => r.id === oRow.id ? { ...r, cariKod: "", bankaId: null, iskontoId: null, paraAdi: "" } : r));
                                        return;
                                      }
                                      setOdemeRows((prev) => prev.map((r) => r.id === oRow.id ? { ...r, cariKod: val } : r));
                                      const exactIsk = (iskontolar || []).find((isk) =>
                                        (isk.kod && isk.kod.trim().toLowerCase() === val.trim().toLowerCase()) ||
                                        (isk.tanim && isk.tanim.trim().toLowerCase() === val.trim().toLowerCase())
                                      );
                                      if (exactIsk) {
                                        applyIskontoToOdemeRow(oRow.id, exactIsk);
                                        return;
                                      }
                                      const match = bankaHesaplari.find((b) =>
                                        (b.hesapNo || "").trim().toLowerCase() === val.trim().toLowerCase() ||
                                        (b.hesapAdi || "").trim().toLowerCase() === val.trim().toLowerCase()
                                      );
                                      if (match) {
                                        applyHesapToOdemeRow(oRow.id, match);
                                      }
                                    }}
                                    onBlur={(e) => {
                                      const val = e.target.value.trim();
                                      if (val) {
                                        const exactIsk = (iskontolar || []).find((isk) =>
                                          (isk.kod && isk.kod.toLowerCase() === val.toLowerCase()) ||
                                          (isk.tanim && isk.tanim.toLowerCase() === val.toLowerCase())
                                        );
                                        if (exactIsk) {
                                          applyIskontoToOdemeRow(oRow.id, exactIsk);
                                          return;
                                        }
                                        const iskMatches = (iskontolar || []).filter((isk) =>
                                          (isk.kod && isk.kod.toLowerCase().includes(val.toLowerCase())) ||
                                          (isk.tanim && isk.tanim.toLowerCase().includes(val.toLowerCase()))
                                        );
                                        if (iskMatches.length === 1) {
                                          applyIskontoToOdemeRow(oRow.id, iskMatches[0]);
                                          return;
                                        }
                                        const match = bankaHesaplari.find((b) =>
                                          (b.hesapNo || "").toLowerCase() === val.toLowerCase() ||
                                          (b.hesapAdi || "").toLowerCase() === val.toLowerCase()
                                        );
                                        if (match) {
                                          applyHesapToOdemeRow(oRow.id, match);
                                        }
                                      }
                                    }}
                                    onDoubleClick={() => {
                                      setPendingBankaRowId(oRow.id);
                                      setBankaSearchTerm(oRow.cariKod || "");
                                      setShowBankaModal(true);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === "F4" || e.key === "F3") {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setPendingBankaRowId(oRow.id);
                                        setBankaSearchTerm(oRow.cariKod || "");
                                        setShowBankaModal(true);
                                        return;
                                      }
                                      handleOdemeGridKeyDown(e, rowIndex, "cariKod", oRow.id);
                                    }}
                                    onFocus={() => {
                                      setActiveOdemeRowIndex(rowIndex);
                                      cleanupEmptyOdemeRows(rowIndex);
                                      cleanupEmptyRows(null);
                                    }}
                                    style={{
                                      fontSize: "11px",
                                      padding: "1px 4px",
                                      backgroundColor: rowBg,
                                      color: rowTextColor,
                                      borderColor: rowBorderColor,
                                    }}
                                  />
                                  <Button
                                    type="button"
                                    tabIndex={-1}
                                    variant="outline-secondary"
                                    className="px-1 py-0 d-flex align-items-center"
                                    onClick={() => {
                                      setPendingBankaRowId(oRow.id);
                                      setBankaSearchTerm(oRow.cariKod || "");
                                      setShowBankaModal(true);
                                    }}
                                    title="Hesap / İskonto Seç (F3/F4)"
                                    style={{
                                      backgroundColor: rowBg,
                                    }}
                                  >
                                    <IconBinoculars size={12} />
                                  </Button>
                                </InputGroup>
                              ) : (
                                <Form.Control
                                  ref={(el) => { odemeInputRefs.current[`${oRow.id}_cariKod`] = el; }}
                                  size="sm"
                                  value="-"
                                  readOnly
                                  disabled
                                  tabIndex={-1}
                                  style={{ fontSize: "11px", padding: "1px 4px", backgroundColor: "#e9ecef", cursor: "not-allowed", textAlign: "center" }}
                                />
                              )}
                            </td>
                            )}

                            {/* Para Adı / Cari Hesap Adı */}
                            {effectiveOdemeColVisibility.aciklama && (
                            <td style={{ padding: "2px 4px", backgroundColor: rowBg, borderColor: rowBorderColor, verticalAlign: "middle" }}>
                              <Form.Control
                                ref={(el) => { odemeInputRefs.current[`${oRow.id}_paraAdi`] = el; }}
                                size="sm"
                                value={
                                  isVeresiyeRow
                                    ? (oRow.cariUnvan || aliciUnvan || "VERESİYE / AÇIK HESAP")
                                    : (oRow.paraAdi || (oRow.paraKodu === "TL" ? "TÜRK LİRASI" : ""))
                                }
                                readOnly
                                tabIndex={-1}
                                onKeyDown={(e) => handleOdemeGridKeyDown(e, rowIndex, "paraAdi", oRow.id)}
                                style={{
                                  fontSize: "11px",
                                  padding: "1px 4px",
                                  backgroundColor: rowBg,
                                  color: rowTextColor || undefined,
                                  fontWeight: (isVeresiyeRow || isIskontoRow) ? 600 : undefined,
                                  borderColor: rowBorderColor,
                                }}
                              />
                            </td>
                            )}

                            {/* Para Kodu (+ Dürbün) */}
                            {effectiveOdemeColVisibility.para && (
                            <td style={{ padding: "2px 4px", backgroundColor: rowBg, borderColor: rowBorderColor, verticalAlign: "middle" }}>
                              <InputGroup size="sm">
                                <Form.Control
                                  ref={(el) => { odemeInputRefs.current[`${oRow.id}_paraKodu`] = el; }}
                                  value={oRow.paraKodu || (oRow.odemeAraciTuru === 2 ? "TL" : "")}
                                  placeholder={oRow.odemeAraciTuru === 2 ? "TL" : "Para Kod / Dürbün"}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    updateOdemeRow(oRow.id, "paraKodu", val);
                                    const upper = val.trim().toUpperCase();
                                    if (upper === "TL" || upper === "TRY" || upper === "TRL") {
                                      setOdemeRows((prev) =>
                                        prev.map((r) =>
                                          r.id === oRow.id
                                            ? { ...r, paraKodu: "TL", paraAdi: "TÜRK LİRASI", kur: 1, milyem: "", adet: "", hasGram: "" }
                                            : r
                                        )
                                      );
                                    } else {
                                      const match = allOdemeUrunler.find((u) => u.kod.trim().toLowerCase() === val.trim().toLowerCase());
                                      if (match) {
                                        applyProductToOdemeRow(oRow.id, match);
                                      }
                                    }
                                  }}
                                  onBlur={(e) => {
                                    const val = e.target.value.trim();
                                    if (val.toUpperCase() === "TL" || val.toUpperCase() === "TRY" || val.toUpperCase() === "TRL") {
                                      setOdemeRows((prev) =>
                                        prev.map((r) =>
                                          r.id === oRow.id
                                            ? { ...r, paraKodu: "TL", paraAdi: "TÜRK LİRASI", kur: 1, milyem: "", adet: "", hasGram: "" }
                                            : r
                                        )
                                      );
                                    } else if (val) {
                                      const match = allOdemeUrunler.find((u) => u.kod.trim().toLowerCase() === val.toLowerCase());
                                      if (match) {
                                        applyProductToOdemeRow(oRow.id, match);
                                      }
                                    }
                                  }}
                                  onDoubleClick={() => {
                                    openOdemeUrunModal(oRow.id, oRow.paraKodu || "");
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "F4" || e.key === "F3") {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      const currentVal = (e.currentTarget.value || oRow.paraKodu || "").trim();
                                      openOdemeUrunModal(oRow.id, currentVal);
                                      return;
                                    }
                                    handleOdemeGridKeyDown(e, rowIndex, "paraKodu", oRow.id);
                                  }}
                                  onFocus={(e) => {
                                    setActiveOdemeRowIndex(rowIndex);
                                    lastFocusedParaKoduRef.current = {
                                      rowId: oRow.id,
                                      val: (e.currentTarget.value || oRow.paraKodu || "").trim(),
                                    };
                                    cleanupEmptyOdemeRows(rowIndex);
                                    cleanupEmptyRows(null);
                                  }}
                                  style={{
                                    fontSize: "11px",
                                    padding: "1px 4px",
                                    textTransform: "uppercase",
                                    fontWeight: 600,
                                    backgroundColor: rowBg,
                                    color: rowTextColor,
                                    borderColor: rowBorderColor,
                                  }}
                                />
                                <Button
                                  type="button"
                                  tabIndex={-1}
                                  variant="outline-secondary"
                                  className="px-1 py-0 d-flex align-items-center"
                                  onClick={() => {
                                    openOdemeUrunModal(oRow.id, oRow.paraKodu || "");
                                  }}
                                  title="Para / Ürün Seç (F3/F4)"
                                  style={{
                                    borderColor: isVeresiyeRow ? "#fca5a5" : isIskontoRow ? "#86efac" : undefined,
                                    backgroundColor: rowBg,
                                  }}
                                >
                                  <IconBinoculars size={12} />
                                </Button>
                              </InputGroup>
                            </td>
                            )}

                            {/* Adet */}
                            {effectiveOdemeColVisibility.adet && (
                            <td style={{ width: odemeAdetColWidth, minWidth: odemeAdetColWidth, padding: "2px 4px", backgroundColor: isAltinOrGumus ? "#e9ecef" : (isOdemeAdetMissing ? "#fee2e2" : rowBg), borderColor: isOdemeAdetMissing ? "#dc2626" : rowBorderColor, verticalAlign: "middle" }}>
                              <Form.Control
                                ref={(el) => { odemeInputRefs.current[`${oRow.id}_adet`] = el; }}
                                inputMode="numeric"
                                size="sm"
                                className={`text-end font-monospace ${isOdemeAdetMissing ? "is-invalid border-danger border-2 text-danger fw-bold" : ""}`}
                                value={isAltinOrGumus ? "" : (oRow.adet || "")}
                                placeholder={isAltinOrGumus ? "-" : undefined}
                                readOnly={isAltinOrGumus}
                                disabled={isAltinOrGumus}
                                tabIndex={isAltinOrGumus ? -1 : undefined}
                                onChange={(e) => !isAltinOrGumus && updateOdemeRow(oRow.id, "adet", e.target.value)}
                                onKeyDown={(e) => handleOdemeGridKeyDown(e, rowIndex, "adet", oRow.id)}
                                onFocus={() => {
                                  setActiveOdemeRowIndex(rowIndex);
                                  cleanupEmptyOdemeRows(rowIndex);
                                  cleanupEmptyRows(null);
                                }}
                                style={{
                                  fontSize: "11px",
                                  padding: "1px 4px",
                                  backgroundColor: isAltinOrGumus ? "#e9ecef" : (isOdemeAdetMissing ? "#fee2e2" : rowBg),
                                  color: isAltinOrGumus ? "#6c757d" : (isOdemeAdetMissing ? "#dc2626" : rowTextColor),
                                  cursor: isAltinOrGumus ? "not-allowed" : undefined,
                                  border: isOdemeAdetMissing ? "2px solid #dc2626" : undefined,
                                  boxShadow: isOdemeAdetMissing ? "0 0 0 2px rgba(220, 38, 38, 0.4)" : undefined,
                                }}
                                title={isAltinOrGumus ? "Altın ve gümüş ödemelerinde miktar (gram) kullanılır, adet pasiftir" : isOdemeAdetMissing ? "Lütfen adet giriniz" : undefined}
                              />
                            </td>
                            )}

                            {/* Miktar */}
                            {effectiveOdemeColVisibility.miktar && (
                            <td style={{ padding: "2px 4px", backgroundColor: !isMiktarOpen ? "#e9ecef" : (isOdemeMiktarMissing ? "#fee2e2" : rowBg), borderColor: isOdemeMiktarMissing ? "#dc2626" : rowBorderColor, verticalAlign: "middle" }}>
                              <Form.Control
                                ref={(el) => { odemeInputRefs.current[`${oRow.id}_miktar`] = el; }}
                                inputMode="decimal"
                                size="sm"
                                className={`text-end font-monospace fw-semibold ${isOdemeMiktarMissing ? "is-invalid border-danger border-2 text-danger" : ""}`}
                                value={!isMiktarOpen ? "" : (oRow.miktar ?? "")}
                                placeholder={!isMiktarOpen ? "-" : undefined}
                                readOnly={!isMiktarOpen}
                                disabled={!isMiktarOpen}
                                tabIndex={!isMiktarOpen ? -1 : undefined}
                                onChange={(e) => isMiktarOpen && updateOdemeRow(oRow.id, "miktar", e.target.value)}
                                onBlur={() => updateOdemeRow(oRow.id, "miktar", oRow.miktar)}
                                onKeyDown={(e) => handleOdemeGridKeyDown(e, rowIndex, "miktar", oRow.id)}
                                onFocus={() => {
                                  setActiveOdemeRowIndex(rowIndex);
                                  cleanupEmptyOdemeRows(rowIndex);
                                  cleanupEmptyRows(null);
                                }}
                                style={{
                                  fontSize: "11px",
                                  padding: "1px 4px",
                                  backgroundColor: !isMiktarOpen ? "#e9ecef" : (isOdemeMiktarMissing ? "#fee2e2" : rowBg),
                                  color: !isMiktarOpen ? "#6c757d" : (isOdemeMiktarMissing ? "#dc2626" : rowTextColor),
                                  cursor: !isMiktarOpen ? "not-allowed" : undefined,
                                  border: isOdemeMiktarMissing ? "2px solid #dc2626" : undefined,
                                  boxShadow: isOdemeMiktarMissing ? "0 0 0 2px rgba(220, 38, 38, 0.4)" : undefined,
                                }}
                                title={!isMiktarOpen ? "Para, döviz, ziynet ve POS işlemlerinde adet kullanılır" : isOdemeMiktarMissing ? "Lütfen miktar giriniz" : undefined}
                              />
                            </td>
                            )}

                            {/* Milyem */}
                            {effectiveOdemeColVisibility.milyem && (
                            <td style={{ padding: "2px 4px", backgroundColor: rowBg, borderColor: rowBorderColor, verticalAlign: "middle" }}>
                              <Form.Control
                                ref={(el) => { odemeInputRefs.current[`${oRow.id}_milyem`] = el; }}
                                inputMode="decimal"
                                size="sm"
                                className="text-end font-monospace"
                                value={oRow.milyem}
                                readOnly={!isMetal}
                                disabled={!isMetal}
                                tabIndex={!isMetal ? -1 : undefined}
                                onChange={(e) => updateOdemeRow(oRow.id, "milyem", e.target.value)}
                                onKeyDown={(e) => handleOdemeGridKeyDown(e, rowIndex, "milyem", oRow.id)}
                                onFocus={() => {
                                  setActiveOdemeRowIndex(rowIndex);
                                  cleanupEmptyOdemeRows(rowIndex);
                                  cleanupEmptyRows(null);
                                }}
                                style={{
                                  fontSize: "11px",
                                  padding: "1px 4px",
                                  backgroundColor: rowBg,
                                  color: rowTextColor || (!isMetal ? "#94a3b8" : undefined),
                                  borderColor: rowBorderColor,
                                }}
                              />
                            </td>
                            )}

                            {/* Has Gr */}
                            {effectiveOdemeColVisibility.hasGram && (
                            <td style={{ padding: "2px 4px", backgroundColor: rowBg, borderColor: rowBorderColor, verticalAlign: "middle" }}>
                              <Form.Control
                                ref={(el) => { odemeInputRefs.current[`${oRow.id}_hasGram`] = el; }}
                                inputMode="decimal"
                                size="sm"
                                className="text-end font-monospace"
                                value={isMetal ? (oRow.hasGram || "") : ""}
                                readOnly={!isMetal}
                                disabled={!isMetal}
                                tabIndex={!isMetal ? -1 : undefined}
                                onChange={(e) => updateOdemeRow(oRow.id, "hasGram", e.target.value)}
                                onKeyDown={(e) => handleOdemeGridKeyDown(e, rowIndex, "hasGram", oRow.id)}
                                onFocus={() => {
                                  setActiveOdemeRowIndex(rowIndex);
                                  cleanupEmptyOdemeRows(rowIndex);
                                  cleanupEmptyRows(null);
                                }}
                                style={{
                                  fontSize: "11px",
                                  padding: "1px 4px",
                                  backgroundColor: rowBg,
                                  color: rowTextColor || (!isMetal ? "#94a3b8" : undefined),
                                  borderColor: rowBorderColor,
                                }}
                              />
                            </td>
                            )}

                            {/* Kur */}
                            {effectiveOdemeColVisibility.kur && (
                            <td style={{ padding: "2px 4px", backgroundColor: isOdemeRowTL || !kurDegistirilebilir(kYetki) ? "#e9ecef" : "#ffffff", borderColor: rowBorderColor, verticalAlign: "middle" }}>
                              <Form.Control
                                ref={(el) => { odemeInputRefs.current[`${oRow.id}_kur`] = el; }}
                                inputMode="decimal"
                                size="sm"
                                readOnly={isOdemeRowTL || !kurDegistirilebilir(kYetki)}
                                disabled={isOdemeRowTL || !kurDegistirilebilir(kYetki)}
                                tabIndex={isOdemeRowTL || !kurDegistirilebilir(kYetki) ? -1 : undefined}
                                className={`text-end font-monospace ${isOdemeRowTL ? "text-muted" : "fw-bold text-dark"}`}
                                value={isOdemeRowTL ? "" : (oRow.kur !== "" && oRow.kur !== null && oRow.kur !== undefined ? oRow.kur : (getKurForProduct({ paraId: oRow.paraId, kod: oRow.paraKodu, ad: oRow.paraAdi, urunTipi: oRow.urunTipi }, faturaTipi === 1 ? 0 : 1) || (Number(altinHasKuru) > 0 ? altinHasKuru : "")))}
                                placeholder={isOdemeRowTL ? "-" : "Kur"}
                                onChange={(e) => !isOdemeRowTL && updateOdemeRow(oRow.id, "kur", e.target.value)}
                                onKeyDown={(e) => handleOdemeGridKeyDown(e, rowIndex, "kur", oRow.id)}
                                onBlur={() => {
                                  if (isOdemeRowTL || !kurDegistirilebilir(kYetki)) return;
                                  const val = oRow.kur;
                                  if (val !== "" && val !== null && val !== undefined) {
                                    const num = parseDecimal(val);
                                    if (num > 0) {
                                      const gise = getGiseForOdemeRow(oRow);
                                      if (gise) {
                                        const res = kurDegeriniSinirla(kYetki, gise, num, 4);
                                        if (res.degisti) {
                                          updateOdemeRow(oRow.id, "kur", res.kur);
                                          if (res.mesaj) showWarning(res.mesaj);
                                        }
                                      }
                                    }
                                  }
                                }}
                                onFocus={() => {
                                  setActiveOdemeRowIndex(rowIndex);
                                  cleanupEmptyOdemeRows(rowIndex);
                                  cleanupEmptyRows(null);
                                }}
                                style={{
                                  fontSize: "11px",
                                  padding: "1px 4px",
                                  backgroundColor: isOdemeRowTL || !kurDegistirilebilir(kYetki) ? "#e9ecef" : "#ffffff",
                                  cursor: isOdemeRowTL || !kurDegistirilebilir(kYetki) ? "not-allowed" : undefined,
                                  borderColor: rowBorderColor,
                                }}
                                title={isOdemeRowTL ? "TL için kur girilmez" : (!kurDegistirilebilir(kYetki) ? "Kur değiştirme yetkiniz yok" : undefined)}
                              />
                            </td>
                            )}

                            {/* Tutar (TL) - Pasif / Salt Okunur */}
                            {effectiveOdemeColVisibility.tutar && (
                            <td style={{ padding: "2px 4px", backgroundColor: rowBg, borderColor: rowBorderColor, verticalAlign: "middle" }}>
                              <Form.Control
                                ref={(el) => { odemeInputRefs.current[`${oRow.id}_tutar`] = el; }}
                                size="sm"
                                className="text-end font-monospace fw-bold"
                                value={
                                  oRow.tutar !== "" && parseDecimal(oRow.tutar) > 0
                                    ? parseDecimal(oRow.tutar).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                                    : (oRow.tutar || "")
                                }
                                readOnly
                                tabIndex={-1}
                                onKeyDown={(e) => handleOdemeGridKeyDown(e, rowIndex, "kur", oRow.id)}
                                style={{
                                  fontSize: "11px",
                                  padding: "1px 4px",
                                  backgroundColor: rowBg,
                                  color: rowTextColor || (isOverpaidVeresiye ? "#b91c1c" : isVeresiyeRow ? "#991b1b" : "#166534"),
                                  borderColor: rowBorderColor,
                                  cursor: "default",
                                }}
                              />
                            </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot style={{ background: "#f2f4f7", fontWeight: 600, fontSize: "11px" }}>
                      <tr>
                        <td
                          colSpan={
                            2 +
                            (effectiveOdemeColVisibility.kod ? 1 : 0) +
                            (effectiveOdemeColVisibility.aciklama ? 1 : 0) +
                            (effectiveOdemeColVisibility.para ? 1 : 0)
                          }
                          className="text-end small"
                        >
                          Toplam
                        </td>
                        {effectiveOdemeColVisibility.adet && <td style={{ width: odemeAdetColWidth, minWidth: odemeAdetColWidth, textAlign: "right" }}>{totalOdemeAdet > 0 ? totalOdemeAdet : ""}</td>}
                        {effectiveOdemeColVisibility.miktar && <td style={{ width: odemeMiktarColWidth, minWidth: odemeMiktarColWidth, textAlign: "right" }}>{totalOdemeMiktar > 0.0001 ? Number(totalOdemeMiktar).toLocaleString("tr-TR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : ""}</td>}
                        {effectiveOdemeColVisibility.milyem && <td></td>}
                        {effectiveOdemeColVisibility.hasGram && <td style={{ textAlign: "right" }}>{totalOdemeHas > 0.00001 ? Number(totalOdemeHas).toFixed(4) : ""}</td>}
                        {effectiveOdemeColVisibility.kur && <td></td>}
                        {effectiveOdemeColVisibility.tutar && (
                          <td style={{ textAlign: "right" }}>
                            {totalOdemeTutar > 0.001 ? totalOdemeTutar.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " TL" : ""}
                          </td>
                        )}
                      </tr>
                    </tfoot>
                  </Table>
                </div>
              </div>
            </Col>

            {/* SAĞDA: TL / HAS Özet Tablosu */}
            <Col xs={12} lg={4} md={5}>
              <div className="d-flex flex-column gap-2">
                {/* TL / HAS Karşılığı ve Fark Tablosu */}
                <div className="border rounded bg-white overflow-hidden shadow-sm">
                  <Table bordered size="sm" className="mb-0 align-middle" style={{ fontSize: "11.5px" }}>
                    <thead style={{ background: "#eef2f6" }}>
                      <tr>
                        <th></th>
                        <th className="text-center" style={{ width: "42%" }}>TL</th>
                        <th className="text-center" style={{ width: "42%" }}>HAS</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="fw-semibold text-secondary">{faturaTipi === 0 ? "Alış" : "Satış"}</td>
                        <td className="text-end font-monospace">{genelToplam.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺</td>
                        <td className="text-end font-monospace">{alisHas.toFixed(4)}</td>
                      </tr>
                      <tr>
                        <td className="fw-semibold text-secondary">{faturaTipi === 0 ? "Ödeme" : "Tahsilat"}</td>
                        <td className="text-end font-monospace">{totalOdemeTutar.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺</td>
                        <td className="text-end font-monospace">{odemeHas.toFixed(4)}</td>
                      </tr>
                      <tr style={{ background: farkTL < -0.01 ? "#fee2e2" : (Math.abs(farkTL) > 0.01 || Math.abs(farkHas) > 0.0001) ? "#fff5f5" : "#f8f9fa" }}>
                        <td className="fw-bold" style={{ color: farkTL < -0.01 ? "#991b1b" : "inherit" }}>Fark</td>
                        <td className="text-end fw-bold font-monospace" style={{ color: farkTL < -0.01 ? "#991b1b" : Math.abs(farkTL) > 0.01 ? "#dc3545" : "inherit" }}>
                          {farkTL < -0.01 ? (
                            <span className="badge bg-danger text-white px-2 py-1 shadow-2xs" style={{ fontSize: "11.5px" }}>
                              {farkTL.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺
                            </span>
                          ) : (
                            <span>{farkTL.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺</span>
                          )}
                        </td>
                        <td className="text-end fw-bold font-monospace" style={{ color: Math.abs(farkHas) > 0.0001 ? "#dc3545" : "inherit" }}>
                          {farkHas.toFixed(4)}
                        </td>
                      </tr>
                      {farkTL < -0.01 && (
                        <tr>
                          <td colSpan={3} className="p-1.5 text-center" style={{ background: "#fef2f2" }}>
                            <div className="text-danger small fw-bold d-flex align-items-center justify-content-center gap-1">
                              <i className="bi bi-exclamation-triangle-fill"></i>
                              <span>Ödeme fiş toplamından {(Math.abs(farkTL)).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺ fazladır!</span>
                            </div>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </Table>
                </div>

                {/* Alt Toplam Özeti Kutusu */}
                <div className="p-2 border rounded bg-light" style={{ fontSize: "11.5px" }}>
                  <div className="d-flex justify-content-between mb-1">
                    <span className="text-muted">Toplam Kalem:</span>
                    <strong className="font-monospace">{validItems.length}</strong>
                  </div>
                  <div className="d-flex justify-content-between mb-1">
                    <span className="text-muted">Toplam Gram / Adet:</span>
                    <strong className="font-monospace">{totalGrams.toFixed(2)} gr ({totalQuantity} ad)</strong>
                  </div>
                  <div className="d-flex justify-content-between mb-1">
                    <span className="text-muted">Ara Toplam:</span>
                    <strong className="font-monospace">{araToplam.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺</strong>
                  </div>
                  <div className="d-flex justify-content-between mb-1">
                    <span className="text-muted">Toplam KDV:</span>
                    <strong className="font-monospace">{toplamKdv.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺</strong>
                  </div>

                  {/* İskonto & İndirim Özeti */}
                  {calculatedIskontoTutari > 0 && (
                    <div className="d-flex justify-content-between text-danger fw-semibold my-1 pt-1 border-top">
                      <span>
                        İskonto{" "}
                        {selectedIskonto
                          ? `(${selectedIskonto.kod ? `${selectedIskonto.kod} - ` : ""}${selectedIskonto.tanim})`
                          : iskontoKodu
                            ? `(${iskontoKodu})`
                            : ""}{" "}
                        {calculatedIskontoOrani > 0 ? `(%${calculatedIskontoOrani})` : ""}:
                      </span>
                      <strong className="font-monospace">
                        -{calculatedIskontoTutari.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺
                      </strong>
                    </div>
                  )}

                  <div className="d-flex justify-content-between pt-1 fw-bold text-success" style={{ fontSize: "13px" }}>
                    <span>GENEL TOPLAM:</span>
                    <span className="font-monospace">{genelToplam.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺</span>
                  </div>
                </div>
              </div>
            </Col>
          </Row>
        </Card.Body>
      </Card>

      {/* ─── 6. Kısayol Bilgilendirme Çubuğu (Footer Notu) ────────────── */}
      <div
        className="d-flex align-items-center justify-content-between flex-wrap gap-2 px-3 py-1.5 rounded border bg-white text-muted shadow-sm"
        style={{ fontSize: "11px" }}
      >
        <div className="d-flex align-items-center flex-wrap gap-2 gap-md-3">
          <span>
            <kbd className="bg-primary text-white px-1.5 py-0.5 rounded me-1 fw-bold">F1</kbd>
            <strong className="text-dark">Kaydet</strong>
          </span>
          {isDuzeltmeMode && (
            <>
              <span className="text-secondary">•</span>
              <span>
                <kbd className="bg-danger text-white px-1.5 py-0.5 rounded me-1 fw-bold">F2</kbd>
                <strong className="text-dark">İptal</strong>
              </span>
              <span className="text-secondary">•</span>
              <span>
                <kbd className="bg-info text-white px-1.5 py-0.5 rounded me-1 fw-bold">F3</kbd>
                <strong className="text-dark">Fatura Ara</strong>
              </span>
            </>
          )}
          <span className="text-secondary">•</span>
          <span
            className="user-select-none"
            onClick={() => {
              setMusteriSearchTerm(aliciUnvan !== "NİHAİ TÜKETİCİ" ? aliciUnvan : cariKod);
              setShowMusteriModal(true);
            }}
            style={{ cursor: "pointer" }}
            title="Cari / Müşteri Seçimi (F4)"
          >
            <kbd className="bg-secondary text-white px-1.5 py-0.5 rounded me-1 fw-bold">F4</kbd>
            <strong className="text-dark">Cari Seç</strong>
          </span>
          <span className="text-secondary">•</span>
          <span
            className="user-select-none"
            onClick={openMusteriDetayModal}
            style={{ cursor: "pointer" }}
            title="Müşteri Detayı ve Adres Bilgileri Formunu Aç (F8)"
          >
            <kbd className="bg-warning text-dark px-1.5 py-0.5 rounded me-1 fw-bold">F8</kbd>
            <strong className="text-dark">Müşteri Detayı</strong>
          </span>
          <span className="text-secondary">•</span>
          <span
            className="user-select-none"
            onClick={() => setShowBankaTlHesabiModal(true)}
            style={{ cursor: "pointer" }}
            title="Banka TL Hesabı ve Dağıtımı (Shift+F5)"
          >
            <kbd className="bg-primary text-white px-1.5 py-0.5 rounded me-1 fw-bold">Shift+F5</kbd>
            <strong className="text-dark">Banka TL Hesabı</strong>
          </span>
          <span className="text-secondary">•</span>
          <span>
            <kbd className="bg-success text-white px-1.5 py-0.5 rounded me-1 fw-bold">F10</kbd>
            <strong className="text-dark">Kaydet / Yazdır</strong>
          </span>
          <span className="text-secondary">•</span>
          <span
            className="user-select-none"
            onClick={handleNew}
            style={{ cursor: "pointer" }}
            title="Yeni Fiş / Kayıt (Ctrl+N)"
          >
            <kbd className="bg-success text-white px-1.5 py-0.5 rounded me-1 fw-bold">Ctrl+N</kbd>
            <strong className="text-dark">Yeni Kayıt</strong>
          </span>
          <span className="text-secondary">•</span>
          <span
            className="user-select-none"
            onClick={() => window.dispatchEvent(new CustomEvent("erp-grid-row-kapat"))}
            style={{ cursor: "pointer" }}
            title="Ödeme / Tahsilat Kalanını Kapat (Ctrl+K)"
          >
            <kbd className="bg-warning text-dark px-1.5 py-0.5 rounded me-1 fw-bold">Ctrl+K</kbd>
            <strong className="text-dark">Kalanı Kapat</strong>
          </span>
          <span className="text-secondary">•</span>
          <Button
            size="sm"
            variant="info"
            className="px-2 py-0 border text-white fw-bold d-inline-flex align-items-center gap-1 text-nowrap flex-shrink-0"
            style={{ fontSize: "11px", backgroundColor: "#0284c7", borderColor: "#0369a1" }}
            onClick={() => setShowTeklifTaniModal(true)}
            title="Müşteri Tanı Formu (A4 - Shift+F10)"
          >
            Shift+F10) Müşteri Tanı Formu
          </Button>
          {Boolean(cariKartId && Number(cariKartId) > 0) && (
            <Button
              size="sm"
              variant="dark"
              className="px-2 py-0 border text-white fw-bold d-inline-flex align-items-center gap-1 text-nowrap flex-shrink-0"
              style={{ fontSize: "11px", backgroundColor: "#334155", borderColor: "#1e293b" }}
              onClick={() => setShowCerceveSozlesmeModal(true)}
              title="Yabancı Para Alım – Satım Çerçeve Sözleşmesi (A4 / PDF)"
            >
              Çerçeve Sözleşme
            </Button>
          )}

          {isMasakLimitExceeded && (
            <>
              <span className="text-secondary">•</span>
              <span
                className="user-select-none badge bg-danger text-white px-2 py-1 d-inline-flex align-items-center gap-1 fw-bold"
                onClick={() => setShowMasakLimitWarningModal(true)}
                style={{ cursor: "pointer", fontSize: "11px" }}
                title={`MASAK Bildirim Sınırı Aşıldı: ${masakLimitLabel}`}
              >
                <IconAlertTriangle size={13} />
                <span>MASAK Sınırı Aşıldı ({masakStatus.type === "altin" ? "Altın" : masakStatus.type === "doviz" ? "Döviz" : "TL"})</span>
              </span>
            </>
          )}
        </div>
        <div className="text-muted small d-none d-lg-block">
          Likya Kuyumculuk ERP
        </div>
      </div>
      </fieldset>

      {/* ─── MODALS ───────────────────────────────────────────────────── */}

      {/* İskonto Seçim Modalı (LookupModal) */}
      {showIskontoModal && (
      <LookupModal<IskontoItem>
        show={showIskontoModal}
        selectOnDoubleClick={true}
        onHide={() => {
          setShowIskontoModal(false);
          setIskontoSearchTerm("");
        }}
        title="Ödeme Tablosuna İskonto Seçiniz"
        items={iskontolar}
        columns={iskontoLookupColumns}
        initialSearchTerm={iskontoSearchTerm}
        onAddNew={() => setShowNewIskontoModal(true)}
        addNewLabel="Yeni Kayıt"
        filterFn={(it, term) => {
          const t = term.toLowerCase();
          return (
            (it.kod ? it.kod.toLowerCase().includes(t) : false) ||
            (it.tanim ? it.tanim.toLowerCase().includes(t) : false)
          );
        }}
        onSelect={(selected) => {
          if (selected) {
            handleAddIskontoToOdeme(selected);
          }
          setShowIskontoModal(false);
          setIskontoSearchTerm("");
        }}
      />
      )}

      {/* Barkodlu Altın / Özel Ürün Seçim Modalı (LookupModal) */}
      {showProductLookup && (
      <LookupModal
        show={showProductLookup}
        selectOnDoubleClick={true}
        onHide={() => {
          setShowProductLookup(false);
          setProductSearchTerm("");
          const caller = lastModalCallerRef.current;
          const pRowId = lastProductRowIdRef.current;
          lastModalCallerRef.current = null;
          lastProductRowIdRef.current = null;
          if (caller === "productLookup" && pRowId) {
            setTimeout(() => {
              focusGridCell(pRowId, "barkod", "select");
            }, 50);
          }
        }}
        title="Barkodlu / Barkodsuz Ürün ve Para Tablosu Seçimi"
        items={combinedLookupItems}
        isLoading={isProductLoading}
        columns={productLookupColumns}
        initialSearchTerm={productSearchTerm}
        filterFn={(it, term) => {
          const t = (term || "").toLowerCase().trim();
          if (!t) return true;
          if (it.tip === "para") {
            const p = it.item as UrunItem;
            const kod = (p.kod || "").toLowerCase();
            const ad = (p.ad || "").toLowerCase();
            return kod.includes(t) || ad.includes(t);
          }
          const raw = it.item as AltinUrunItem | OzelUrunItem;
          const barkod = (raw.barkod || `${raw.grupKodu || ""}${raw.urunNo || ""}`).toLowerCase();
          const model = (
            (it.tip === "altin"
              ? (raw as AltinUrunItem).model
              : (raw as OzelUrunItem).mamulTipi) || ""
          ).toLowerCase();
          const ayar = (raw.ayar || "").toLowerCase();
          const grupKodu = (raw.grupKodu || "").toLowerCase();
          const urunNo = String(raw.urunNo || "").toLowerCase();
          const aciklama = ((raw as any).aciklama || (raw as any).ad || "").toLowerCase();
          const bankoKodu = ((raw as any).bankoKodu || "").toLowerCase();
          return (
            barkod.includes(t) ||
            model.includes(t) ||
            ayar.includes(t) ||
            grupKodu.includes(t) ||
            urunNo.includes(t) ||
            aciklama.includes(t) ||
            bankoKodu.includes(t)
          );
        }}
        onSelect={(item) => {
          lastModalCallerRef.current = null;
          lastProductRowIdRef.current = null;
          handleSelectFromProductLookup(item);
        }}
      />
      )}

      {/* Ödeme / Para ve İskonto Seçim Modalı */}
      {showOdemeUrunModal && (
      <LookupModal
        show={showOdemeUrunModal}
        selectOnDoubleClick={true}
        searchByCodeOnly={false}
        onHide={() => {
          setShowOdemeUrunModal(false);
          const caller = lastModalCallerRef.current;
          const oRowId = lastOdemeRowIdRef.current;
          lastModalCallerRef.current = null;
          lastOdemeRowIdRef.current = null;
          setActiveOdemeRowIdForUrun(null);
          setOdemeSearchTerm("");
          if (caller === "odemeLookup" && oRowId) {
            setTimeout(() => {
              focusOdemeGridCell(oRowId, "paraKodu", "select");
            }, 50);
          }
        }}
        title="Para / Döviz Seç"
        items={allOdemeUrunler.filter((u) => {
          const k = (u.kod || "").toUpperCase().trim();
          return k !== "VERESIYE" && k !== "VERESİYE" && k !== "ACIKHESAP" && k !== "AÇIK HESAP";
        })}
        columns={odemeLookupColumns}
        getRowClassName={(u) => (isZiynetRowOrProduct(u, odemeUrunList) ? "lookup-danger-row" : "")}
        initialSearchTerm={odemeSearchTerm}
        onAddNew={() => setShowNewProductModal(true)}
        addNewLabel="Yeni Kayıt"
        filterFn={(u, term) => {
          const t = term.toLowerCase().trim();
          if (!t) return true;
          return (u.kod || "").toLowerCase().includes(t) || (u.ad || "").toLowerCase().includes(t);
        }}
        onSelect={(selectedUrun) => {
          const targetRowId = activeOdemeRowIdForUrun || lastOdemeRowIdRef.current;
          lastModalCallerRef.current = null;
          lastOdemeRowIdRef.current = null;
          if (targetRowId) {
            applyProductToOdemeRow(targetRowId, selectedUrun);
            const isTLMatch = (selectedUrun.kod || "").toUpperCase() === "TL" || (selectedUrun.kod || "").toUpperCase() === "TRY";
            const isZD = !isTLMatch && (isZiynetRowOrProduct(selectedUrun) || isDovizRowOrProduct(selectedUrun));
            setTimeout(() => {
              focusOdemeGridCell(targetRowId, isZD ? "adet" : "miktar", "select");
            }, 50);
          }
          setShowOdemeUrunModal(false);
          setActiveOdemeRowIdForUrun(null);
          setOdemeSearchTerm("");
        }}
      />
      )}

      {/* Vezne Seçim Modalı (LookupModal) */}
      {showVezneModal && (
      <LookupModal
        show={showVezneModal}
        onHide={() => setShowVezneModal(false)}
        title="Vezne / Kasa Seçimi"
        items={vezneler}
        columns={vezneLookupColumns}
        onAddNew={() => setShowNewVezneModal(true)}
        addNewLabel="Yeni Kayıt"
        filterFn={(v, term) =>
          v.kod.toLowerCase().includes(term.toLowerCase()) ||
          v.ad.toLowerCase().includes(term.toLowerCase())
        }
        onSelect={(v) => {
          setSelectedVezne(v);
          setShowVezneModal(false);
        }}
      />
      )}

      {/* POS Cihazı Seçim Modalı */}
      {showPosModal && (
      <LookupModal<PosCihaziItem>
        show={showPosModal}
        onHide={() => {
          setShowPosModal(false);
          setPosSearchTerm("");
          if (pendingPosRowId) {
            focusOdemeGridCell(pendingPosRowId, "cariKod", "select");
          }
          setPendingPosRowId(null);
        }}
        title="POS Cihazı Seç (Tahsilat / Ödeme)"
        items={posCihazlari}
        initialSearchTerm={posSearchTerm}
        selectedId={
          posSearchTerm
            ? posSearchTerm
            : (odemeRows.find((r) => r.id === pendingPosRowId)?.bankaId ||
              odemeRows.find((r) => r.id === pendingPosRowId)?.cariKod ||
              undefined)
        }
        columns={[
          { header: "Kod", width: "120px", render: (p) => <span className="fw-bold font-monospace text-primary">{p.kod}</span>, highlight: true },
          { header: "POS Cihazı Adı", render: (p) => <span className="fw-semibold text-dark">{p.ad}</span>, highlight: false },
        ]}
        filterFn={(p, term) => {
          const t = term.toLowerCase().trim();
          return (p.kod || "").toLowerCase().includes(t) || (p.ad || "").toLowerCase().includes(t);
        }}
        onSelect={(pos) => {
          if (pos && pendingPosRowId) {
            const targetRowId = pendingPosRowId;
            setOdemeRows((prev) => prev.map((r) => r.id === targetRowId ? {
              ...r,
              cariKod: pos.kod,
              paraAdi: pos.ad || "KREDİ KARTI / POS",
              bankaId: pos.posCihaziId,
              paraKodu: "TL",
              kur: 1,
            } : r));
            setTimeout(() => {
              focusNextOdemeCell(targetRowId, "cariKod");
            }, 50);
          }
          setShowPosModal(false);
          setPosSearchTerm("");
          setPendingPosRowId(null);
        }}
      />
      )}

      {/* İskonto Seçim Modalı (Hesap) */}
      {showBankaModal && (
      <LookupModal<any>
        show={showBankaModal}
        onHide={() => {
          setShowBankaModal(false);
          setBankaSearchTerm("");
          if (pendingBankaRowId) {
            focusOdemeGridCell(pendingBankaRowId, "cariKod", "select");
          }
          setPendingBankaRowId(null);
        }}
        title="İskonto Seç (Hesap)"
        items={odemeHesapVeIskontoItems}
        initialSearchTerm={bankaSearchTerm}
        columns={odemeHesapVeIskontoColumns}
        filterFn={(item, term) => {
          const t = (term || "").toLowerCase().trim();
          if (!t) return true;
          return (
            (item.kod || "").toLowerCase().includes(t) ||
            (item.ad || "").toLowerCase().includes(t) ||
            (item.detay || "").toLowerCase().includes(t)
          );
        }}
        onSelect={(item) => {
          if (item && pendingBankaRowId) {
            const targetRowId = pendingBankaRowId;
            if (item.rawIskonto) {
              applyIskontoToOdemeRow(targetRowId, item.rawIskonto);
            } else if (item.rawBanka) {
              applyHesapToOdemeRow(targetRowId, item.rawBanka);
            }
            setTimeout(() => {
              focusNextOdemeCell(targetRowId, "cariKod");
            }, 50);
          }
          setShowBankaModal(false);
          setBankaSearchTerm("");
          setPendingBankaRowId(null);
        }}
      />
      )}

      {/* Müşteri / Cari Seçim Modalı (MusteriSecimModal) */}
      {showMusteriModal && (
        <MusteriSecimModal
          show={showMusteriModal}
          onClose={() => {
            setShowMusteriModal(false);
            setMusteriSearchTerm("");
            setCariSearchField("all");
            const caller = lastModalCallerRef.current;
            const targetOdemeRowId = pendingVeresiyeRowIdRef.current;
            lastModalCallerRef.current = null;
            pendingVeresiyeRowIdRef.current = null;
            if (targetOdemeRowId) {
              setTimeout(() => {
                focusOdemeGridCell(targetOdemeRowId, "cariKod", "select");
              }, 50);
            } else if (caller === "cariKod") {
              setTimeout(() => {
                cariKodRef.current?.focus();
                cariKodRef.current?.select();
              }, 50);
            } else if (caller === "unvan") {
              setTimeout(() => {
                aliciUnvanRef.current?.focus();
                aliciUnvanRef.current?.select();
              }, 50);
            } else if (caller === "vkn") {
              setTimeout(() => {
                vknRef.current?.focus();
                vknRef.current?.select();
              }, 50);
            }
          }}
          cariler={cariler}
          kayitsizMusteriler={kayitsizMusteriler}
          onSelectCustomer={(res) => {
            const caller = lastModalCallerRef.current;
            const targetOdemeRowId = pendingVeresiyeRowIdRef.current;
            lastModalCallerRef.current = null;
            void handleSelectCustomer(res);
            setShowMusteriModal(false);
            setMusteriSearchTerm("");
            setCariSearchField("all");
            setTimeout(() => {
              if (targetOdemeRowId) {
                // Ödeme tablosu cari seçiminde sadece o satırda bir sağa geç, üstlere falan asla atlama!
                focusNextOdemeCell(targetOdemeRowId, "cariKod");
              } else if (caller === "vkn") {
                cariKodRef.current?.focus();
                cariKodRef.current?.select();
              } else if (caller === "cariKod") {
                aliciUnvanRef.current?.focus();
                aliciUnvanRef.current?.select();
              } else {
                altinHasKuruRef.current?.focus();
                altinHasKuruRef.current?.select();
              }
            }, 60);
          }}
          currentUnvan={aliciUnvan}
          initialSearchTerm={musteriSearchTerm}
          initialSearchField={cariSearchField}
        />
      )}

      {/* MASAK Sorgulama Sonuç Modalı */}
      {masakModalOpen && (
      <MasakSonucModal
        show={masakModalOpen}
        onHide={() => setMasakModalOpen(false)}
        queriedName={masakResult.queriedName}
        queriedId={effectiveMasakQueriedId || masakResult.queriedId}
        matches={masakResult.matches}
        searched={masakResult.searched}
        canContinueAnyway={canContinueMasak}
        onContinueAnyway={() => {
          setMasakOverrideKey(currentMasakOverrideKey);
          setMasakModalOpen(false);
          showWarning("İsim benzerliği onaylandı (T.C. Kimlik / VKN farklı). İşleme devam edebilirsiniz.");
        }}
      />
      )}

      {/* MASAK Limit Uyarı & Onay Modalı */}
      {showMasakLimitWarningModal && (
      <Modal
        show={showMasakLimitWarningModal}
        onHide={() => setShowMasakLimitWarningModal(false)}
        centered
        backdrop="static"
      >
        <Modal.Header closeButton className="py-2 bg-warning text-dark">
          <Modal.Title className="h6 mb-0 d-flex align-items-center gap-2 fw-bold">
            <IconAlertTriangle size={20} />
            {masakLimitTitle}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3">
          <div className="d-flex align-items-start gap-3">
            <div className="p-2 bg-warning bg-opacity-10 rounded-circle text-warning flex-shrink-0">
              <IconAlertTriangle size={32} />
            </div>
            <div>
              <p className="mb-2 fw-semibold">
                İşlem tutarı <strong>MASAK {masakLimitLabel}</strong> aşmaktadır.
              </p>
              <p className="small text-muted mb-2">
                5549 sayılı Kanun uyarınca bildirim sınırını aşan işlemlerde müşterinin gerçek <strong>İsim/Ünvan, T.C. Kimlik No / VKN ve Adres</strong> bilgilerinin eksiksiz girilmesi yasal zorunluluktur.
              </p>
              <div className="alert alert-warning py-1.5 px-2.5 small mb-0">
                Lütfen <strong>Detaya Git</strong> butonuna tıklayarak müşterinin kimlik ve adres bilgilerini doldurunuz.
              </div>
            </div>
          </div>
        </Modal.Body>
        <Modal.Footer className="py-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setShowMasakLimitWarningModal(false)}
          >
            Vazgeç
          </Button>
          <Button
            size="sm"
            variant="warning"
            className="fw-bold d-flex align-items-center gap-1 text-dark"
            onClick={() => {
              setShowMasakLimitWarningModal(false);
              openMusteriDetayModal();
            }}
          >
            <IconEdit size={16} />
            <span>Detay Bilgilerini Doldur (F8)</span>
          </Button>
        </Modal.Footer>
      </Modal>
      )}

      {/* MASAK Yasal Sınırı Kayıt Onay Modalı */}
      {showMasakConfirmModal && (
      <Modal
        show={showMasakConfirmModal}
        onHide={() => setShowMasakConfirmModal(false)}
        centered
        backdrop="static"
      >
        <Modal.Header closeButton className="py-2 bg-warning-subtle text-warning-emphasis">
          <Modal.Title className="h6 mb-0 d-flex align-items-center gap-2">
            <IconAlertTriangle size={20} className="text-warning" />
            MASAK Yasal Sınırı - Kayıt Onayı
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3 text-center">
          <div className="mb-3">
            <IconAlertTriangle size={48} className="text-warning" />
          </div>
          <h6 className="fw-bold mb-2">
            İşlem MASAK {masakLimitLabel} Aşmaktadır!
          </h6>
          <p className="small text-muted mb-3">
            Müşteri kimlik ve adres bilgileri mevzuat gereğince işlemle birlikte kayıt altına alınacaktır.
          </p>
          <div className="alert alert-warning py-2 small mb-0 fw-semibold">
            Bilgiler eksiksiz doldurulmuştur. Fişi onaylayıp kaydetmek istiyor musunuz?
          </div>
        </Modal.Body>
        <Modal.Footer className="py-2 justify-content-center">
          <Button size="sm" variant="secondary" className="px-3" onClick={() => setShowMasakConfirmModal(false)}>
            Vazgeç
          </Button>
          <Button
            size="sm"
            variant="warning"
            className="fw-bold px-3"
            onClick={() => {
              setShowMasakConfirmModal(false);
              void handleCompleteSale(pendingSaveWithPrint, true, true);
            }}
          >
            Onayla ve Kaydet
          </Button>
        </Modal.Footer>
      </Modal>
      )}

      {/* Müşteri & MASAK Detay Bilgileri Modalı */}
      {showMusteriDetayModal && (
      <Modal
        show={showMusteriDetayModal}
        onHide={() => setShowMusteriDetayModal(false)}
        centered
        size="lg"
      >
        <Modal.Header closeButton className="py-2 bg-light border-bottom">
          <Modal.Title className="h6 mb-0 d-flex align-items-center gap-2 fw-bold text-dark">
            <IconBinoculars size={18} className="text-primary" />
            Müşteri / MASAK Detay Bilgileri (F8)
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3">
          <Row className="g-3">
            <Col xs={12} md={6}>
              <Form.Group className="mb-2">
                <Form.Label className="small fw-bold text-secondary mb-1">
                  Kimlik Belge Türü
                </Form.Label>
                <Form.Select
                  size="sm"
                  value={detayKimlikBelgeTuru}
                  onChange={(e) => setDetayKimlikBelgeTuru(Number(e.target.value))}
                >
                  <option value={0}>T.C. Kimlik</option>
                  <option value={1}>Pasaport</option>
                  <option value={2}>Ehliyet</option>
                  <option value={3}>Vergi Levhası</option>
                </Form.Select>
              </Form.Group>

              <Form.Group className="mb-2">
                <Form.Label className="small fw-bold text-secondary mb-1">
                  Müşteri Adı / Ünvanı <span className="text-danger">*</span>
                </Form.Label>
                <Form.Control
                  size="sm"
                  value={detayUnvan}
                  onChange={(e) => setDetayUnvan(e.target.value)}
                  placeholder="Müşteri Adı Soyadı veya Ünvanı"
                  style={{ fontWeight: 600 }}
                />
              </Form.Group>

              <Form.Group className="mb-2">
                <Form.Label className="small fw-bold text-secondary mb-1">
                  TCKN / VKN / Pasaport No <span className="text-danger">*</span>
                </Form.Label>
                <InputGroup size="sm">
                  <Form.Control
                    value={detayVknTckn}
                    onChange={(e) => setDetayVknTckn(e.target.value)}
                    placeholder="11 haneli TCKN veya 10 haneli VKN"
                    style={{ fontFamily: "monospace", fontWeight: 600 }}
                  />
                  <Button
                    variant="outline-danger"
                    size="sm"
                    className="d-flex align-items-center gap-1 fw-semibold"
                    onClick={() => handleMasakQuery(detayUnvan, detayVknTckn)}
                    disabled={isSearchingMasak}
                    title="MASAK Listelerinde Sorgula"
                  >
                    {isSearchingMasak ? (
                      <Spinner size="sm" animation="border" style={{ width: 12, height: 12 }} />
                    ) : (
                      <IconShieldCheck size={14} className="text-danger" />
                    )}
                    <span>MASAK</span>
                  </Button>
                </InputGroup>
              </Form.Group>

              <Form.Group className="mb-2">
                <Form.Label className="small fw-bold text-secondary mb-1">Vergi Dairesi</Form.Label>
                <Form.Control
                  size="sm"
                  value={detayVergiDairesi}
                  onChange={(e) => setDetayVergiDairesi(e.target.value)}
                  placeholder="Vergi Dairesi Adı"
                />
              </Form.Group>

              <Row className="g-2">
                <Col xs={6}>
                  <Form.Group className="mb-2">
                    <Form.Label className="small fw-bold text-secondary mb-1">İl</Form.Label>
                    <Form.Control
                      size="sm"
                      value={detayIl}
                      onChange={(e) => setDetayIl(e.target.value)}
                      placeholder="İl"
                    />
                  </Form.Group>
                </Col>
                <Col xs={6}>
                  <Form.Group className="mb-2">
                    <Form.Label className="small fw-bold text-secondary mb-1">İlçe</Form.Label>
                    <Form.Control
                      size="sm"
                      value={detayIlce}
                      onChange={(e) => setDetayIlce(e.target.value)}
                      placeholder="İlçe"
                    />
                  </Form.Group>
                </Col>
              </Row>
            </Col>

            <Col xs={12} md={6}>
              <Form.Group className="mb-2">
                <Form.Label className="small fw-bold text-secondary mb-1">
                  Adres <span className="text-danger">*</span>
                </Form.Label>
                <Form.Control
                  as="textarea"
                  rows={3}
                  size="sm"
                  value={detayAdres}
                  onChange={(e) => setDetayAdres(e.target.value)}
                  placeholder="Mahalle, cadde, sokak, bina ve kapı no..."
                  style={{ fontSize: "12px" }}
                />
              </Form.Group>

              <Form.Group className="mb-2">
                <Form.Label className="small fw-bold text-secondary mb-1">Telefon</Form.Label>
                <Form.Control
                  size="sm"
                  value={detayTelefon}
                  onChange={(e) => setDetayTelefon(e.target.value)}
                  placeholder="05XX XXX XX XX"
                />
              </Form.Group>

              <Form.Group className="mb-2">
                <Form.Label className="small fw-bold text-secondary mb-1">E-Posta</Form.Label>
                <Form.Control
                  size="sm"
                  type="email"
                  value={detayEposta}
                  onChange={(e) => setDetayEposta(e.target.value)}
                  placeholder="ornek@alanadi.com"
                />
              </Form.Group>
            </Col>
          </Row>

          {/* Kimlik Değiştirme Nedeni ve Doğrudan SQL'de Saklanan Belge / Fotoğraf (En altta ve sayfa düzenini bozmayacak tam genişlikte) */}
          <div className="border-top pt-2 mt-2 w-100">
            <KimlikDegistirmeNedeniBelgeSection
              neden={detayKimlikDegistirmeNedeni}
              onNedenChange={(val) => setDetayKimlikDegistirmeNedeni(val)}
              belgeData={detayKimlikBelgeData}
              belgeMime={detayKimlikBelgeMime}
              belgeDosyaAdi={detayKimlikBelgeDosyaAdi}
              onBelgeChange={(p) => {
                setDetayKimlikBelgeData(p.belgeData);
                setDetayKimlikBelgeMime(p.belgeMime);
                setDetayKimlikBelgeDosyaAdi(p.belgeDosyaAdi);
              }}
              layout="horizontal"
              labelWidth="160px"
            />
          </div>
        </Modal.Body>
        <Modal.Footer className="py-2 bg-light border-top d-flex justify-content-between">
          <Button
            size="sm"
            variant="outline-secondary"
            onClick={() => {
              setShowMusteriDetayModal(false);
              setMusteriSearchTerm(detayUnvan || aliciUnvan !== "NİHAİ TÜKETİCİ" ? detayUnvan || aliciUnvan : "");
              setShowMusteriModal(true);
            }}
          >
            Cari Listesinden Seç (F4)
          </Button>
          <div className="d-flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setShowMusteriDetayModal(false)}
            >
              Vazgeç
            </Button>
            <Button
              size="sm"
              variant="success"
              className="fw-bold d-flex align-items-center gap-1"
              onClick={() => handleSaveMusteriDetay(true)}
            >
              <IconCheck size={16} />
              <span>Kaydet ve Fişi Tamamla</span>
            </Button>
          </div>
        </Modal.Footer>
      </Modal>
      )}

      {/* Ayar Seçim Modalı (AyarSecimModal) */}
      {showAyarModal && (
        <AyarSecimModal
          show={showAyarModal}
          onHide={() => {
            setShowAyarModal(false);
            setActiveAyarRowId(null);
          }}
          selectedAyarKodu={
            items.find((it) => it.id === activeAyarRowId)?.ayar || undefined
          }
          onSelect={(selectedAyar: AyarItem) => {
            if (activeAyarRowId) {
              setItems((prev) =>
                prev.map((r) => {
                  if (r.id !== activeAyarRowId) return r;
                  const gram = Number(r.gram) || 0;
                  const milyem = Number(selectedAyar.milyem) || 0;
                  const hasGram =
                    gram > 0 && milyem > 0
                      ? parseFloat(((gram * milyem) / 1000).toFixed(3))
                      : r.hasGram;

                  return recalculateLine({
                    ...r,
                    ayar: selectedAyar.ayarKodu,
                    hasGram,
                  });
                })
              );
              const targetCol = isKalemZiynetOrDoviz(items.find((it) => it.id === activeAyarRowId)) ? (userDovizZiynetGirisSekli === 1 ? "miktar" : "adet") : "miktar";
              setTimeout(() => {
                focusGridCell(activeAyarRowId, targetCol, "select");
              }, 50);
            }
            setShowAyarModal(false);
            setActiveAyarRowId(null);
          }}
        />
      )}

      {/* Yazdırma Önizleme Modalı (PerakendeFisiPrintModal) */}
      {showPrintModal && (
        <PerakendeFisiPrintModal
          show={showPrintModal}
          autoPrint={isPendingDirectPrint}
          onHide={() => {
            setShowPrintModal(false);
            setIsPendingDirectPrint(false);
          }}
          fatura={printedFatura}
          vezne={selectedVezne}
        />
      )}

      {/* Geçmiş Faturalar Arama ve İptal Modalı */}
      {showHistoryModal && (
      <Modal
        show={showHistoryModal}
        onHide={() => setShowHistoryModal(false)}
        size="xl"
        centered
        backdrop="static"
      >
        <Modal.Header closeButton className="bg-light py-2 px-3 border-bottom">
          <div className="d-flex align-items-center gap-2">
            <IconHistory size={20} className="text-primary" />
            <h6 className="mb-0 fw-bold">Geçmiş Perakende Satışları & Faturalar</h6>
          </div>
        </Modal.Header>

        <Modal.Body className="p-3 bg-light">
          {/* Filtreleme Alanı */}
          {/* Gelişmiş dürbün filtresi (docs/FIS_TARIH_VE_DURBUN_YOL_HARITASI.md D1–D4); değişince sunucudan yeniden çekilir */}
          <FisDurbunFiltre
            deger={historyFiltre}
            onChange={setHistoryFiltre}
            alanlar={{ tarih: true, vezne: true, urun: true, tip: true, cari: true, tutar: true, belgeNo: true }}
            vezneler={vezneler.map((v) => ({ deger: String(v.id), ad: `${v.kod} - ${v.ad}` }))}
            tipler={[{ deger: "1", ad: "Satış" }, { deger: "2", ad: "Alış" }]}
            etiketler={{ urun: "Ürün adı / barkod", cari: "Alıcı / VKN / cari", tutar: "Genel toplam", belgeNo: "Fatura no" }}
          />
          <div className="row g-2 mb-3 bg-white p-2 rounded border">
            <div className="col-12 col-md-10">
              <Form.Label className="small text-muted mb-1">Arama</Form.Label>
              <Form.Control
                size="sm"
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-2 d-flex align-items-end">
              <Button
                variant="primary"
                size="sm"
                className="w-100 d-flex align-items-center justify-content-center gap-1"
                onClick={handleSearchHistory}
                disabled={historyLoading}
              >
                {historyLoading ? (
                  <Spinner size="sm" animation="border" />
                ) : (
                  <>
                    <IconSearch size={14} />
                    <span>Filtrele</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Fatura Listesi Tablosu */}
          <div className="table-responsive bg-white rounded border" style={{ maxHeight: "400px" }}>
            <Table hover size="sm" className="align-middle mb-0 text-nowrap" style={{ fontSize: "12px" }}>
              <thead style={{ background: "#d9e8fb" }} className="sticky-top small">
                <tr>
                  <th>Fatura No</th>
                  <th>Tarih</th>
                  <th>Senaryo</th>
                  <th>Alıcı / Müşteri</th>
                  <th>TCKN / VKN</th>
                  <th className="text-end">Ara Toplam</th>
                  <th className="text-end">KDV</th>
                  <th className="text-end">Genel Toplam</th>
                  <th className="text-center">E-Belge</th>
                  <th className="text-center">İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {historyLoading ? (
                  <tr>
                    <td colSpan={10} className="text-center py-4">
                      <Spinner size="sm" animation="border" className="me-2" />
                      Faturalar yükleniyor...
                    </td>
                  </tr>
                ) : historyList.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="text-center py-4 text-muted">
                      Kriterlere uygun kayıt bulunamadı.
                    </td>
                  </tr>
                ) : (
                  historyList.map((f) => (
                    <tr
                      key={f.faturaId}
                      onDoubleClick={() => handleSelectInvoiceForEdit(f.faturaId)}
                      style={{ cursor: "pointer" }}
                      className="user-select-none"
                      title="Forma aktarmak ve düzenlemek için çift tıklayın"
                    >
                      <td className="fw-bold font-monospace text-primary">{f.faturaNo || "-"}</td>
                      <td className="small">
                        {f.tarih ? new Date(f.tarih).toLocaleDateString("tr-TR") : "-"}
                      </td>
                      <td>
                        <Badge bg="light" text="dark" className="border">
                          {f.senaryo || "EARSIVFATURA"}
                        </Badge>
                      </td>
                      <td className="fw-bold">{f.aliciUnvan || "-"}</td>
                      <td className="font-monospace small">{f.aliciVknTckn || "-"}</td>
                      <td className="text-end font-monospace">
                        {(Number(f.araToplam) || 0).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺
                      </td>
                      <td className="text-end font-monospace">
                        {(Number(f.toplamKdv) || 0).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺
                      </td>
                      <td className="text-end fw-bold font-monospace text-success">
                        {(Number(f.genelToplam) || 0).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺
                      </td>
                      <td className="text-center">
                        {f.iptal ? (
                          <Badge bg="danger">İPTAL</Badge>
                        ) : f.eBelgeDurumu === 2 ? (
                          <Badge bg="success">GİB Onaylı</Badge>
                        ) : f.eBelgeDurumu === 1 ? (
                          <Badge bg="info">İletildi</Badge>
                        ) : (
                          <Badge bg="secondary">Taslak</Badge>
                        )}
                      </td>
                      <td className="text-center" onClick={(e) => e.stopPropagation()}>
                        <div className="btn-group btn-group-sm">
                          <Button
                            variant="primary"
                            size="sm"
                            className="py-0 px-2 fw-semibold"
                            onClick={() => handleSelectInvoiceForEdit(f.faturaId)}
                            title="Forma Aktar ve Düzenle"
                          >
                            <IconEdit size={14} className="me-1" />
                            Aç
                          </Button>
                          <Button
                            variant="outline-primary"
                            size="sm"
                            className="py-0 px-2"
                            onClick={() => handleViewInvoiceDetail(f.faturaId)}
                            title="İncele ve Yazdır"
                          >
                            <IconPrinter size={14} className="me-1" />
                            Yazdır
                          </Button>
                          <Button
                            variant="outline-danger"
                            size="sm"
                            className="py-0 px-2"
                            onClick={() => handleDeleteInvoice(f.faturaId, f.faturaNo)}
                            title="Faturayı Sil ve Stoğa İade Et"
                          >
                            <IconX size={14} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </Table>
          </div>
          {historyTasti && (
            <div className="small text-warning-emphasis fw-semibold mt-1">İlk {DURBUN_SINIRI} kayıt gösteriliyor, filtreleri daraltın.</div>
          )}
        </Modal.Body>

        <Modal.Footer className="bg-light py-2 px-3 border-top">
          <Button variant="secondary" size="sm" onClick={() => setShowHistoryModal(false)}>
            Kapat
          </Button>
        </Modal.Footer>
      </Modal>
      )}

      {/* Yeni Ürün / Para Tanımı Modalı */}
      {showNewProductModal && (
        <Modal
          show={showNewProductModal}
          onHide={() => setShowNewProductModal(false)}
          size="xl"
          centered
          backdrop="static"
          dialogClassName="modal-95w"
        >
          <Modal.Header closeButton className="py-2 px-3 bg-light">
            <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2">
              <IconCoins size={20} className="text-primary" />
              <span>Yeni Ürün / Para Tanımı</span>
            </Modal.Title>
          </Modal.Header>
          <Modal.Body className="p-3" style={{ maxHeight: "80vh", overflowY: "auto" }}>
            <ProductDefinitionsPage
              isModal={true}
              onSuccess={async () => {
                setShowNewProductModal(false);
                setShowProductLookup(false);
                setShowOdemeUrunModal(false);
                try {
                  await Promise.all([loadProductsForLookup(), loadOdemeUrunler()]);
                } catch (err) {
                  console.error("Ürün listesi yenilenirken hata:", err);
                }
              }}
              onCancel={() => setShowNewProductModal(false)}
            />
          </Modal.Body>
        </Modal>
      )}

      {/* Yeni Vezne / Kasa Tanımı Modalı */}
      {showNewVezneModal && (
        <Modal
          show={showNewVezneModal}
          onHide={() => setShowNewVezneModal(false)}
          size="xl"
          centered
          backdrop="static"
          dialogClassName="modal-95w"
        >
          <Modal.Header closeButton className="py-2 px-3 bg-light">
            <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2">
              <IconBuildingStore size={20} className="text-primary" />
              <span>Yeni Vezne / Kasa Tanımı</span>
            </Modal.Title>
          </Modal.Header>
          <Modal.Body className="p-3" style={{ maxHeight: "80vh", overflowY: "auto" }}>
            <CashDeskDefinitionsPage
              isModal={true}
              onSuccess={async (createdVezne) => {
                setShowNewVezneModal(false);
                setShowVezneModal(false);
                try {
                  const data = await CashDeskService.getVezneler();
                  if (data && data.length > 0) {
                    setVezneler(data);
                    if (createdVezne) {
                      const matched = data.find((v) => v.id === createdVezne.id || v.kod === createdVezne.kod);
                      if (matched) setSelectedVezne(matched);
                    }
                  }
                } catch (err) {
                  console.error("Vezne listesi yenilenirken hata:", err);
                }
              }}
              onCancel={() => setShowNewVezneModal(false)}
            />
          </Modal.Body>
        </Modal>
      )}

      {/* Yeni İskonto Tanımı Modalı */}
      {showNewIskontoModal && (
        <Modal
          show={showNewIskontoModal}
          onHide={() => setShowNewIskontoModal(false)}
          size="xl"
          centered
          backdrop="static"
          dialogClassName="modal-95w"
        >
          <Modal.Header closeButton className="py-2 px-3 bg-light">
            <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2">
              <IconPercentage size={20} className="text-primary" />
              <span>Yeni İskonto Tanımı</span>
            </Modal.Title>
          </Modal.Header>
          <Modal.Body className="p-3" style={{ maxHeight: "80vh", overflowY: "auto" }}>
            <IskontoDefinitionsPage
              isModal={true}
              onSuccess={async (createdIskonto) => {
                setShowNewIskontoModal(false);
                setShowIskontoModal(false);
                try {
                  const data = await IskontoService.getIskontolar({ aktif: true });
                  if (data) {
                    setIskontolar(data);
                    if (createdIskonto) {
                      const matched = data.find((i) => i.iskontoId === createdIskonto.iskontoId || i.kod === createdIskonto.kod);
                      if (matched) handleAddIskontoToOdeme(matched);
                    }
                  }
                } catch (err) {
                  console.error("İskonto listesi yenilenirken hata:", err);
                }
              }}
              onCancel={() => setShowNewIskontoModal(false)}
            />
          </Modal.Body>
        </Modal>
      )}

      {/* Ödeme / Tahsilat Farkı Onay Modalı */}
      {showOdemeFarkConfirmModal.show && (
      <Modal
        show={showOdemeFarkConfirmModal.show}
        onHide={() => setShowOdemeFarkConfirmModal({ show: false, andPrint: false, rawDiffTL: 0 })}
        centered
        backdrop="static"
      >
        <Modal.Header closeButton className="bg-warning-subtle text-dark py-2">
          <Modal.Title style={{ fontSize: "15px", fontWeight: 700 }}>
            ⚠️ Dikkat / Uyarı: Ödeme Tutarı Uyarısı
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3">
          <div className="alert alert-warning mb-3 p-2.5" style={{ fontSize: "13px" }}>
            <div className="fw-bold mb-1">
              Fiş genel toplamı ({genelToplam.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ₺) ile ödeme / tahsilat tutarı ({totalOdemeTutar.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ₺) eşit değil!
            </div>
            <div className="mt-1">
              Aradaki <strong>{showOdemeFarkConfirmModal.rawDiffTL.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} ₺</strong> fark kapatılmadı.
            </div>
          </div>
          <p className="mb-0" style={{ fontSize: "13.5px" }}>
            Fişi bu haliyle <strong>yine de kaydetmek istiyor musunuz?</strong>
          </p>
        </Modal.Body>
        <Modal.Footer className="py-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowOdemeFarkConfirmModal({ show: false, andPrint: false, rawDiffTL: 0 })}
          >
            Vazgeç / Düzenle
          </Button>
          <Button
            variant="warning"
            size="sm"
            className="fw-bold text-dark"
            onClick={() => {
              const andPrint = showOdemeFarkConfirmModal.andPrint;
              setShowOdemeFarkConfirmModal({ show: false, andPrint: false, rawDiffTL: 0 });
              void handleCompleteSale(andPrint, true, true);
            }}
          >
            Yine de Kaydet
          </Button>
        </Modal.Footer>
      </Modal>
      )}

      {/* İstatistik Kodu Seçim Modalı */}
      {showIstatistikModal && (
      <IstatistikSecimModal
        show={showIstatistikModal}
        onClose={() => setShowIstatistikModal(false)}
        tip={faturaTipi === 0 ? 0 : 1}
        currentKod={istatistikKodu}
        initialSearchTerm={istatistikSearchTerm}
        allStatistics={statisticList}
        onSelect={(item) => {
          setIstatistikId(item.id);
          setIstatistikKodu(item.kod);
          setSelectedStatistic(item as any);
          setShowIstatistikModal(false);
        }}
      />
      )}
      {/* Shift+F5) Banka TL Hesabı Modalı */}
      {showBankaTlHesabiModal && (
      <BankaTlHesabiModal
        show={showBankaTlHesabiModal}
        onClose={() => setShowBankaTlHesabiModal(false)}
        toplamTutar={genelToplam}
        islemTipi={faturaTipi === 1 ? "tahsilat" : "odeme"}
        initialBankaSatirlari={odemeRows
          .filter((o) => o.odemeAraciTuru === 3 && (o.bankaId || (o.cariKartId && o.cariKartId > 0) || Number(o.tutar) > 0))
          .map((o) => ({
            bankaId: o.bankaId || o.cariKartId || 0,
            bankaAdi: o.cariUnvan || "",
            hesapNo: o.cariKod || "",
            tutar: parseDecimal(o.tutar) || 0,
            aciklama: o.aciklama || "",
          }))}
        initialVezneTutari={(() => {
          const nakitRow = odemeRows.find((o) => o.odemeAraciTuru === 0 && parseDecimal(o.tutar) > 0);
          return nakitRow ? parseDecimal(nakitRow.tutar) : 0;
        })()}
        initialVezneId={selectedVezne?.id ?? (user?.vezneId ? Number(user.vezneId) : undefined)}
        currentVezneId={selectedVezne?.id ?? (user?.vezneId ? Number(user.vezneId) : undefined)}
        currentVezneKod={selectedVezne?.kod || user?.cashierCode || "01"}
        currentVezneAd={selectedVezne?.ad || "Ana Vezne"}
        initialBankaAciklama={bankaAciklama}
        onApply={handleApplyBankaTlHesabi}
      />
      )}

      {/* Çerçeve Sözleşme (A4 / PDF) Modalı */}
      {showCerceveSozlesmeModal && (
        <CerceveSozlesmeModal
          show={showCerceveSozlesmeModal}
          onHide={() => setShowCerceveSozlesmeModal(false)}
          musteri={{
            cariKartId,
            cariKodu: cariKod,
            unvan: aliciUnvan,
            adres,
            ilce,
            il,
            telefon: telefon || detayTelefon,
            vergiDairesi,
            vergiKimlikNo: aliciVknTckn,
            tarih,
          }}
        />
      )}

      {/* F10 Yazıcı Sorma Modalı (1. Fiş Yazıcısı + 2. Müşteri Tanı Formu Yazıcısı) */}
      {taniYaziciPrompt && (
        <MusteriTaniYaziciModal
          show={true}
          defaultFisYaziciId={taniYaziciPrompt.defaultFisYaziciId}
          defaultMusteriTaniYaziciId={taniYaziciPrompt.defaultMusteriTaniYaziciId}
          musteriUnvan={taniYaziciPrompt.musteriUnvan}
          onCancel={() => {
            const r = taniYaziciPrompt.resolve;
            setTaniYaziciPrompt(null);
            r(null);
          }}
          onConfirm={(res) => {
            const r = taniYaziciPrompt.resolve;
            setTaniYaziciPrompt(null);
            r(res);
          }}
        />
      )}

      {/* Shift+F10 MASAK Müşteri Tanı Formu Modalı */}
      {showTeklifTaniModal && (
        <DovizTeklifTaniModal
          pageType="perakende"
          show={showTeklifTaniModal}
          onHide={() => setShowTeklifTaniModal(false)}
          fisId={currentFaturaId}
          tip={faturaTipi}
          tarih={tarih}
          belgeNo={faturaNo || "TEKLİF"}
          unvan={aliciUnvan}
          vergiKimlikNo={aliciVknTckn}
          cariKartId={cariKartId}
          detayAdres={adres}
          detayIlce={ilce}
          detayIl={il}
          detayTelefon={telefon}
          detayEposta={eposta}
          detayVergiDairesi={vergiDairesi}
          vezne={selectedVezne}
          lines={[]}
        />
      )}

      {/* Silme Onay Modalı */}
      {showDeleteModal && (
      <Modal show={showDeleteModal} onHide={() => { setShowDeleteModal(false); setDeleteTarget(null); }} centered size="sm">
        <Modal.Header closeButton className="py-2.5 bg-light">
          <Modal.Title className="fs-6 fw-bold text-danger d-flex align-items-center gap-2">
            <IconBan size={18} />
            Fişi İptal Et
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3 text-center">
          <p className="mb-2">
            <strong>#{deleteTarget?.no || deleteTarget?.id}</strong> numaralı perakende fişi <strong>iptal edilecek</strong>; ürünler stoğa döner, vezne ve cari etkileri geri alınır, fiş listede İPTAL olarak kalır.
          </p>
          <p className="mb-2 small text-muted">
            e-Arşiv belgesi GİB'e gönderildiyse önce GİB'e iptal bildirimi gider; gönderilmediyse belge gönderilip hemen iptal edilir (numara seride boş kalmaz).
          </p>
          <p className="mb-0 fw-semibold text-danger">Fiş iptal edilsin mi?</p>
        </Modal.Body>
        <Modal.Footer className="py-2 bg-light d-flex justify-content-between">
          <Button variant="secondary" size="sm" disabled={isIptalEdiliyor} onClick={() => { setShowDeleteModal(false); setDeleteTarget(null); }}>
            Vazgeç
          </Button>
          <Button variant="danger" size="sm" disabled={isIptalEdiliyor} onClick={confirmExecuteDelete}>
            {isIptalEdiliyor ? <Spinner animation="border" size="sm" /> : "Evet, İptal Et"}
          </Button>
        </Modal.Footer>
      </Modal>
      )}

      <SayfaCikisUyarisiModal
        acik={cikisUyarisi.acik}
        vazgec={cikisUyarisi.vazgec}
        yineDeKapat={cikisUyarisi.yineDeKapat}
      />
    </div>
  );
};

export default PerakendeFisiPage;
