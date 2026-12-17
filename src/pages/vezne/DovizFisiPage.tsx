import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { AuthService } from "../../services/authService";
import { useKullaniciYetkisi } from "../../hooks/useKullaniciYetkisi";
import { dovizGiseKuru, kurDegistirilebilir, kurDenetle, kurDegeriniSinirla } from "../../../Backend/src/services/yetki/kullaniciYetkiKural";
import { kurOnayi } from "../../utils/kurYetkiDenetimi";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  Card,
  Row,
  Col,
  Form,
  Button,
  Table,
  Badge,
  Alert,
  InputGroup,
  Modal,
  Dropdown,
  Spinner,
} from "react-bootstrap";
import {
  IconFileText,
  IconCheck,
  IconTrash,
  IconUser,
  IconBinoculars,
  IconPaperclip,
  IconWorld,
  IconLock,
  IconAlertTriangle,
  IconShieldCheck,
  IconShieldExclamation,
  IconShield,
  IconSearch,
  IconAlertCircle,
  IconArrowsExchange,
  IconPrinter,
  IconBuildingBank,
  IconArrowsLeftRight,
  IconCash,
  IconBan,
  IconHistory,
} from "@tabler/icons-react";
import ERPToolbar from "../../components/common/ERPToolbar";
import { yerelGun } from "../../utils/fisTarihi";
import { getCalismaTarihi, useCalismaTarihi } from "../../services/calismaTarihiService";
import { SayfaCikisUyarisiModal, useSayfaCikisUyarisi } from "../../components/common/SayfaCikisUyarisiModal";
import { isCtrlNEvent } from "../../utils/keyboardShortcuts";
import LookupModal, { LookupColumn } from "../../components/common/LookupModal";
import FisDurbunModal from "../../components/common/FisDurbunModal";
import { MasakService, MasakEslesme, masakYineDeDevamEdilebilirMi } from "../../services/masakService";
import { MasakSonucModal } from "../../components/masak/MasakSonucModal";
import MasakModal from "../../components/masak/MasakModal";
import { DovizFisiPrintModal } from "./DovizFisiPrintModal";
import { DovizTeklifTaniModal } from "./DovizTeklifTaniModal";
import { MusteriTaniYaziciModal, MusteriTaniYaziciSecimSonucu } from "../../components/vezne/MusteriTaniYaziciModal";
import { CerceveSozlesmeModal } from "../../components/vezne/CerceveSozlesmeModal";
import { printMusteriTaniFormu } from "../../utils/musteriTaniFormu";
import { vezneSync } from "../../services/vezneSyncService";
import { PrinterService, YaziciItem } from "../../services/printerService";
import { resolveEffectivePrinter } from "../../utils/printerResolver";
import { IstatistikSecimModal } from "./IstatistikSecimModal";
import { MusteriSecimModal, SelectedCustomerResult, CustomerSearchField } from "./MusteriSecimModal";
import { KurListesiModal } from "./KurListesiModal";
import { VezneBakiyeModal } from "./VezneBakiyeModal";
import { VezneTransferiPage } from "./VezneTransferiPage";
import { CashDeskService } from "../../services/cashDeskService";
import { kullaniciVeznesi } from "../../utils/kullaniciVeznesi";
import { FastLookupCache } from "../../services/fastLookupCache";
import { TlHesabiModal } from "./TlHesabiModal";
import { BankaTlHesabiModal, BankaTlHesabiApplyPayload } from "./BankaTlHesabiModal";
import { ArbitrajModal, ArbitrajApplyResult } from "./ArbitrajModal";
import { ParaSaymaModal, ParaSaymaCurrencyItem } from "./ParaSaymaModal";
import { ParaUstuModal } from "./ParaUstuModal";
import { CompanyService, TodvzTanimDto } from "../../services/companyService";
import { CariService, CariKartItem } from "../../services/cariService";
import { KimlikDegistirmeNedeniBelgeSection } from "../../components/cari/KimlikDegistirmeNedeniBelgeSection";
import { apiClient } from "../../services/apiClient";
import { KurService, KurRowItem } from "../../services/kurService";
import { StatisticService, StatisticItem } from "../../services/statisticService";
import {
  DovizFisService,
  DovizFisModel,
  DovizFisListItem,
  SaveDovizFisPayload,
  VezneBakiyeDetailItem,
  IstatistikSecimItem,
  KayitsizMusteriItem,
} from "../../services/dovizFisService";
import { useAuth } from "../../context/AuthContext";
import { getUrunTipiInfo } from "./SarrafFisiPage";
import { triggerSilentPrint, checkAndAutoUpdatePrinterAgent } from "../../services/silentPrintService";
import { dovizFisHtml, dovizFisleriHtml, incrementDocNo } from "../../utils/belgeSablon/fisCikti";
import { extractPlainTextFromFis, fisiYazdir } from "../../utils/belgeSablon/yazdir";
import { onlyDecimal, blockNonNumericKeys, parseDecimal, parseKur, formatMiktar, formatTutar, formatTutarInput, hesaplaKurTutardan, hesaplaMiktarVeKurTutardan, findFormattedCursorPos } from "../../utils/numericInput";
import { useFisKolonAyarlari, FisKolonDropdown } from "../../components/vezne/FisKolonSecici";
import { useEBankaFisKesimi } from "../ebanka/useEBankaFisKesimi";
import { ebelgeService } from "../../services/ebelgeService";
import { gibService } from "../../services/gibService";
import { GibFisDugmesi } from "../../components/common/GibSorguButonu";
import { vergiDairesiBul } from "../../utils/gibSorgu";
import { gibAdi, uzakSorguYapilir } from "./musteriGibAd";
import { triggerAdjacentBinoculars } from "../../utils/shortcutUtils";

interface VezneItem {
  id: number;
  kod: string;
  ad: string;
  musteriTaniFormuYaziciId?: number | null;
  musteriTaniFormuYaziciVar?: boolean;
}

export interface ParaItem {
  id: number;
  kod: string;
  ad: string;
  parite?: number;
  dovizAlis?: number;
  dovizSatis?: number;
  efektifAlis?: number;
  efektifSatis?: number;
  urunTipi?: number;
  hasOrani?: number;
  gramaj?: number;
}

// Dürbün modalında her zaman en son yapılan işlem en üstte, en eski işlem en altta (Tarih ve son işlem azalan sırada)
const dovizDurbunSirasi = (a: any, b: any): number => {
  // 1. Tarih karşılaştırması (En yeni tarih en üstte)
  const dateAStr = a.tarih ? String(a.tarih).split("T")[0] : "";
  const dateBStr = b.tarih ? String(b.tarih).split("T")[0] : "";
  if (dateAStr !== dateBStr) {
    return dateBStr.localeCompare(dateAStr);
  }

  // 2. Aynı gün içinde siralama / işlem zamanı (Son yapılan işlem en üstte)
  if (a.siralama && b.siralama) {
    const timeA = new Date(a.siralama).getTime();
    const timeB = new Date(b.siralama).getTime();
    if (timeA !== timeB && !isNaN(timeA) && !isNaN(timeB)) {
      return timeB - timeA;
    }
  }

  if (a.zaman && b.zaman && a.zaman !== b.zaman) {
    return String(b.zaman).localeCompare(String(a.zaman));
  }

  // 3. Fiş ID azalan (En son oluşturulan ID en üstte); aynı arbitraj fişinin iki bacağı yan yana
  const idDiff = (Number(b.fisId) || 0) - (Number(a.fisId) || 0);
  if (idDiff !== 0) return idDiff;
  return Number(a.isArbitrajLeg ? 1 : 0) - Number(b.isArbitrajLeg ? 1 : 0);
};

const DOVIZ_DURBUN_TIPLERI = [
  { deger: "0", ad: "Alış" },
  { deger: "1", ad: "Satış" },
  { deger: "arb", ad: "Arbitraj" },
];

interface GridLineItem {
  id: string;
  satirNo: number;
  paraId: number;
  paraKodu: string;
  paraAdi: string;
  urunTipi?: number;
  hasOrani?: number;
  gramaj?: number;
  adet?: number | string;
  miktar: number | string;
  kur: number | string;
  komisyonOrani: number | string;
  komisyon: number | string;
  bmvOrani: number | string;
  bmv: number | string;
  kmvOrani: number | string;
  kmv: number | string;
  tutar: number | string;
  seriNo?: string;
  belgeNo?: string;
  ettn?: string;
}

const parseMiktar = (val: any): number => parseDecimal(val);

const DEFAULT_POSTA_KODLARI = [
  { id: 34110, kod: "34110", ad: "Kapalıçarşı / Fatih", il: "İstanbul", ilce: "Fatih" },
  { id: 34000, kod: "34000", ad: "Merkez / Eminönü", il: "İstanbul", ilce: "Fatih" },
  { id: 34380, kod: "34380", ad: "Mecidiyeköy / Şişli", il: "İstanbul", ilce: "Şişli" },
  { id: 34710, kod: "34710", ad: "Moda / Kadıköy", il: "İstanbul", ilce: "Kadıköy" },
  { id: 34149, kod: "34149", ad: "Yeşilköy / Bakırköy", il: "İstanbul", ilce: "Bakırköy" },
  { id: 34330, kod: "34330", ad: "Levent / Beşiktaş", il: "İstanbul", ilce: "Beşiktaş" },
  { id: 34430, kod: "34430", ad: "Beyoğlu / Taksim", il: "İstanbul", ilce: "Beyoğlu" },
  { id: 34660, kod: "34660", ad: "Üsküdar Merkez", il: "İstanbul", ilce: "Üsküdar" },
  { id: 6000, kod: "06000", ad: "Ulus / Altındağ", il: "Ankara", ilce: "Altındağ" },
  { id: 6680, kod: "06680", ad: "Kızılay / Çankaya", il: "Ankara", ilce: "Çankaya" },
  { id: 6370, kod: "06370", ad: "Ostim / Yenimahalle", il: "Ankara", ilce: "Yenimahalle" },
  { id: 35000, kod: "35000", ad: "Alsancak / Konak", il: "İzmir", ilce: "Konak" },
  { id: 35100, kod: "35100", ad: "Bornova Merkez", il: "İzmir", ilce: "Bornova" },
  { id: 35530, kod: "35530", ad: "Karşıyaka Çarşı", il: "İzmir", ilce: "Karşıyaka" },
  { id: 7000, kod: "07000", ad: "Kaleiçi / Muratpaşa", il: "Antalya", ilce: "Muratpaşa" },
  { id: 7100, kod: "07100", ad: "Konyaaltı Sahil", il: "Antalya", ilce: "Konyaaltı" },
  { id: 16010, kod: "16010", ad: "Heykel / Osmangazi", il: "Bursa", ilce: "Osmangazi" },
  { id: 16130, kod: "16130", ad: "Nilüfer Merkez", il: "Bursa", ilce: "Nilüfer" },
  { id: 1000, kod: "01000", ad: "Seyhan Merkez", il: "Adana", ilce: "Seyhan" },
  { id: 27000, kod: "27000", ad: "Şahinbey Merkez", il: "Gaziantep", ilce: "Şahinbey" },
  { id: 42000, kod: "42000", ad: "Selçuklu Merkez", il: "Konya", ilce: "Selçuklu" },
  { id: 48000, kod: "48000", ad: "Menteşe / Muğla", il: "Muğla", ilce: "Menteşe" },
  { id: 48400, kod: "48400", ad: "Bodrum Merkez", il: "Muğla", ilce: "Bodrum" },
  { id: 48300, kod: "48300", ad: "Fethiye Merkez", il: "Muğla", ilce: "Fethiye" },
  { id: 61000, kod: "61000", ad: "Ortahisar Merkez", il: "Trabzon", ilce: "Ortahisar" },
];

const DEFAULT_ILCELER = [
  // İstanbul
  { id: 1001, kod: "FAT", ad: "Fatih", ilAdi: "İstanbul", ustId: 34 },
  { id: 1002, kod: "KAD", ad: "Kadıköy", ilAdi: "İstanbul", ustId: 34 },
  { id: 1003, kod: "SIS", ad: "Şişli", ilAdi: "İstanbul", ustId: 34 },
  { id: 1004, kod: "BES", ad: "Beşiktaş", ilAdi: "İstanbul", ustId: 34 },
  { id: 1005, kod: "BAK", ad: "Bakırköy", ilAdi: "İstanbul", ustId: 34 },
  { id: 1006, kod: "BEY", ad: "Beyoğlu", ilAdi: "İstanbul", ustId: 34 },
  { id: 1007, kod: "USK", ad: "Üsküdar", ilAdi: "İstanbul", ustId: 34 },
  { id: 1008, kod: "MAL", ad: "Maltepe", ilAdi: "İstanbul", ustId: 34 },
  { id: 1009, kod: "ATA", ad: "Ataşehir", ilAdi: "İstanbul", ustId: 34 },
  { id: 1010, kod: "PEN", ad: "Pendik", ilAdi: "İstanbul", ustId: 34 },
  { id: 1011, kod: "KART", ad: "Kartal", ilAdi: "İstanbul", ustId: 34 },
  { id: 1012, kod: "UMR", ad: "Ümraniye", ilAdi: "İstanbul", ustId: 34 },
  { id: 1013, kod: "SAR", ad: "Sarıyer", ilAdi: "İstanbul", ustId: 34 },
  { id: 1014, kod: "EYU", ad: "Eyüpsultan", ilAdi: "İstanbul", ustId: 34 },
  { id: 1015, kod: "ZEY", ad: "Zeytinburnu", ilAdi: "İstanbul", ustId: 34 },
  { id: 1016, kod: "BAH", ad: "Bahçelievler", ilAdi: "İstanbul", ustId: 34 },
  { id: 1017, kod: "BAGC", ad: "Bağcılar", ilAdi: "İstanbul", ustId: 34 },
  { id: 1018, kod: "KUC", ad: "Küçükçekmece", ilAdi: "İstanbul", ustId: 34 },
  { id: 1019, kod: "BUY", ad: "Büyükçekmece", ilAdi: "İstanbul", ustId: 34 },
  { id: 1020, kod: "BAS", ad: "Başakşehir", ilAdi: "İstanbul", ustId: 34 },
  { id: 1021, kod: "ESY", ad: "Esenyurt", ilAdi: "İstanbul", ustId: 34 },
  { id: 1022, kod: "BEYL", ad: "Beylikdüzü", ilAdi: "İstanbul", ustId: 34 },
  // Ankara
  { id: 2001, kod: "CAN", ad: "Çankaya", ilAdi: "Ankara", ustId: 6 },
  { id: 2002, kod: "ALT", ad: "Altındağ", ilAdi: "Ankara", ustId: 6 },
  { id: 2003, kod: "YEN", ad: "Yenimahalle", ilAdi: "Ankara", ustId: 6 },
  { id: 2004, kod: "KEC", ad: "Keçiören", ilAdi: "Ankara", ustId: 6 },
  { id: 2005, kod: "MAM", ad: "Mamak", ilAdi: "Ankara", ustId: 6 },
  { id: 2006, kod: "ETI", ad: "Etimesgut", ilAdi: "Ankara", ustId: 6 },
  { id: 2007, kod: "SIN", ad: "Sincan", ilAdi: "Ankara", ustId: 6 },
  // İzmir
  { id: 3001, kod: "KON", ad: "Konak", ilAdi: "İzmir", ustId: 35 },
  { id: 3002, kod: "BOR", ad: "Bornova", ilAdi: "İzmir", ustId: 35 },
  { id: 3003, kod: "KSY", ad: "Karşıyaka", ilAdi: "İzmir", ustId: 35 },
  { id: 3004, kod: "BUC", ad: "Buca", ilAdi: "İzmir", ustId: 35 },
  { id: 3005, kod: "BAY", ad: "Bayraklı", ilAdi: "İzmir", ustId: 35 },
  { id: 3006, kod: "CIG", ad: "Çiğli", ilAdi: "İzmir", ustId: 35 },
  { id: 3007, kod: "CES", ad: "Çeşme", ilAdi: "İzmir", ustId: 35 },
  // Bursa
  { id: 4001, kod: "OSM", ad: "Osmangazi", ilAdi: "Bursa", ustId: 16 },
  { id: 4002, kod: "NIL", ad: "Nilüfer", ilAdi: "Bursa", ustId: 16 },
  { id: 4003, kod: "YIL", ad: "Yıldırım", ilAdi: "Bursa", ustId: 16 },
  // Antalya
  { id: 5001, kod: "MUR", ad: "Muratpaşa", ilAdi: "Antalya", ustId: 7 },
  { id: 5002, kod: "KNY", ad: "Konyaaltı", ilAdi: "Antalya", ustId: 7 },
  { id: 5003, kod: "KRP", ad: "Kepez", ilAdi: "Antalya", ustId: 7 },
  { id: 5004, kod: "ALN", ad: "Alanya", ilAdi: "Antalya", ustId: 7 },
  // Adana
  { id: 6001, kod: "SEY", ad: "Seyhan", ilAdi: "Adana", ustId: 1 },
  { id: 6002, kod: "CUR", ad: "Çukurova", ilAdi: "Adana", ustId: 1 },
  { id: 6003, kod: "YUR", ad: "Yüreğir", ilAdi: "Adana", ustId: 1 },
  // Gaziantep
  { id: 7001, kod: "SHB", ad: "Şahinbey", ilAdi: "Gaziantep", ustId: 27 },
  { id: 7002, kod: "SKM", ad: "Şehitkamil", ilAdi: "Gaziantep", ustId: 27 },
  // Konya
  { id: 8001, kod: "SLC", ad: "Selçuklu", ilAdi: "Konya", ustId: 42 },
  { id: 8002, kod: "MRL", ad: "Meram", ilAdi: "Konya", ustId: 42 },
  { id: 8003, kod: "KRT", ad: "Karatay", ilAdi: "Konya", ustId: 42 },
  // Muğla
  { id: 9001, kod: "BOD", ad: "Bodrum", ilAdi: "Muğla", ustId: 48 },
  { id: 9002, kod: "FET", ad: "Fethiye", ilAdi: "Muğla", ustId: 48 },
  { id: 9003, kod: "MAR", ad: "Marmaris", ilAdi: "Muğla", ustId: 48 },
  { id: 9004, kod: "MEN", ad: "Menteşe", ilAdi: "Muğla", ustId: 48 },
  // Trabzon
  { id: 10001, kod: "ORT", ad: "Ortahisar", ilAdi: "Trabzon", ustId: 61 },
  { id: 10002, kod: "AKC", ad: "Akçaabat", ilAdi: "Trabzon", ustId: 61 },
];

const DEFAULT_BANKALAR = [
  { id: 102001, kod: "102.01.001", ad: "Garanti BBVA - Ticari TL Hesabı", unvan: "Garanti BBVA - Ticari TL Hesabı", bankaAdi: "Garanti BBVA", iban: "TR33 0006 2000 0001 2345 6789 01", hesapNo: "6200000-1" },
  { id: 102002, kod: "102.01.002", ad: "Akbank - Ana Şube Cari Hesap", unvan: "Akbank - Ana Şube Cari Hesap", bankaAdi: "Akbank", iban: "TR45 0004 6000 0002 3456 7890 12", hesapNo: "4600000-2" },
  { id: 102003, kod: "102.01.003", ad: "İş Bankası - Kapalıçarşı Ticari TL", unvan: "İş Bankası - Kapalıçarşı Ticari TL", bankaAdi: "İş Bankası", iban: "TR64 0006 4000 0003 4567 8901 23", hesapNo: "6400000-3" },
  { id: 102004, kod: "102.01.004", ad: "Yapı Kredi - Döviz & Altın Operasyon", unvan: "Yapı Kredi - Döviz & Altın Operasyon", bankaAdi: "Yapı Kredi", iban: "TR92 0006 7000 0004 5678 9012 34", hesapNo: "6700000-4" },
  { id: 102005, kod: "102.01.005", ad: "Ziraat Bankası - Kurumsal Vadesiz", unvan: "Ziraat Bankası - Kurumsal Vadesiz", bankaAdi: "Ziraat Bankası", iban: "TR10 0001 0000 0005 6789 0123 45", hesapNo: "1000000-5" },
  { id: 102006, kod: "102.01.006", ad: "VakıfBank - Merkez Şube Hesabı", unvan: "VakıfBank - Merkez Şube Hesabı", bankaAdi: "VakıfBank", iban: "TR15 0001 5000 0006 7890 1234 56", hesapNo: "1500000-6" },
  { id: 102007, kod: "102.01.007", ad: "QNB Finansbank - Kurumsal Cari", unvan: "QNB Finansbank - Kurumsal Cari", bankaAdi: "QNB Finansbank", iban: "TR88 0011 1000 0007 8901 2345 67", hesapNo: "1110000-7" },
];

const DEFAULT_ULKELER = [
  { id: 1, kod: "TR", ad: "TÜRKİYE" },
  { id: 2, kod: "DE", ad: "ALMANYA" },
  { id: 3, kod: "US", ad: "AMERİKA BİRLEŞİK DEVLETLERİ" },
  { id: 4, kod: "GB", ad: "BİRLEŞİK KRALLIK" },
  { id: 5, kod: "FR", ad: "FRANSA" },
  { id: 6, kod: "NL", ad: "HOLLANDA" },
  { id: 7, kod: "RU", ad: "RUSYA FEDERASYONU" },
  { id: 8, kod: "AZ", ad: "AZERBAYCAN" },
  { id: 9, kod: "IR", ad: "İRAN" },
  { id: 10, kod: "IQ", ad: "IRAK" },
  { id: 11, kod: "SA", ad: "SUUDİ ARABİSTAN" },
  { id: 12, kod: "AE", ad: "BİRLEŞİK ARAP EMİRLİKLERİ" },
];

const DEFAULT_HUKUKI_YAPILAR = [
  { id: 1, kod: "01", ad: "01 - Gerçek Kişi" },
  { id: 2, kod: "02", ad: "02 - Tüzel Kişi" },
];

const findTurkiyeItem = (list?: { id: number; kod?: string; ad: string }[]) => {
  if (!list || !Array.isArray(list) || list.length === 0) return null;

  // 1. Öncelik: Tanım / Açıklama (AD) birebir "TÜRKİYE" veya "TURKIYE" olan satır
  const exactName = list.find((u) => {
    const rawAd = (u.ad || "").toLocaleLowerCase("tr-TR").trim();
    const rawAdEn = (u.ad || "").toLowerCase().trim();
    return rawAd === "türkiye" || rawAdEn === "turkiye" || rawAdEn === "turkey";
  });
  if (exactName) return exactName;

  // 2. Öncelik: Tanımı "TÜRKİYE" ile başlayan (örn. "TÜRKİYE CUMHURİYETİ") satır
  const startsWithTurkiye = list.find((u) => {
    const rawAd = (u.ad || "").toLocaleLowerCase("tr-TR").trim();
    const rawAdEn = (u.ad || "").toLowerCase().trim();
    return (
      (rawAd.startsWith("türkiye") || rawAdEn.startsWith("turkiye")) &&
      !rawAd.includes("türkmen") &&
      !rawAd.includes("turkmen")
    );
  });
  if (startsWithTurkiye) return startsWithTurkiye;

  // 3. Öncelik: Tanımı içinde "TÜRKİYE" geçen satır
  const containsTurkiye = list.find((u) => {
    const rawAd = (u.ad || "").toLocaleLowerCase("tr-TR").trim();
    const rawAdEn = (u.ad || "").toLowerCase().trim();
    return (
      (rawAd.includes("türkiye") || rawAdEn.includes("turkiye")) &&
      !rawAd.includes("türkmen") &&
      !rawAd.includes("turkmen")
    );
  });
  if (containsTurkiye) return containsTurkiye;

  // 4. Öncelik: Kodu TR veya TUR olup tanımı TÜRK ile başlayan satır (Trinidad vb. hariç)
  const codeTrAndTurk = list.find((u) => {
    const rawAd = (u.ad || "").toLocaleLowerCase("tr-TR").trim();
    const rawKod = (u.kod || "").toUpperCase().trim();
    return (
      (rawKod === "TR" || rawKod === "TUR") &&
      (rawAd.startsWith("türk") || rawAd.startsWith("turk")) &&
      !rawAd.includes("türkmen") &&
      !rawAd.includes("turkmen") &&
      !rawAd.includes("trinidad") &&
      !rawAd.includes("tobago") &&
      !rawAd.includes("caicos")
    );
  });
  if (codeTrAndTurk) return codeTrAndTurk;

  return null;
};

// F8 ülke/uyruk kutusuna yazılan ad / kod / numara. "TR" yazılınca Türkiye: kodu TR olan ilk satır ada göre sıralı listede
// "Ahl Serbest Bölge"dir (serbest bölgeler de TR kodlu), e-Döviz belgesine o yazılıyordu.
const findUlkeByText = <T extends { id: number; kod?: string; ad: string }>(list: T[], text: string): T | undefined => {
  const t = text.trim();
  if (t === "TR") {
    const tr = findTurkiyeItem(list);
    if (tr) return tr as T;
  }
  return list.find(
    (u) => u.ad.toLowerCase().trim() === t.toLowerCase() || String(u.kod || "").trim() === t || String(u.id) === t
  );
};

// 11 Grid Nav Columns in sequential order
const GRID_COLUMNS = [
  "kod",
  "adet",
  "miktar",
  "kur",
  "komisyonOrani",
  "komisyon",
  "bmvOrani",
  "bmv",
  "kmvOrani",
  "kmv",
  "tutar",
] as const;
type GridColumnKey = (typeof GRID_COLUMNS)[number];

export const DEFAULT_CUSTOMER_NAME = "İsim beyan edilmemiştir";

export const isZiynetItem = (kod?: string, ad?: string, urunTipi?: number): boolean => {
  if (urunTipi === 3) return true;
  const upperKod = (kod || "").trim().toUpperCase();
  const upperAd = (ad || "").trim().toUpperCase();
  const ziynetWords = ["CEYREK", "ÇEYREK", "YARIM", "TAM", "GREMSE", "ZIYNET", "ATA", "RESAT", "REŞAT", "HAMIT", "HAMİT"];
  return ziynetWords.some((w) => upperKod.includes(w) || upperAd.includes(w));
};

export const isMadenItem = (kod?: string, ad?: string, urunTipi?: number): boolean => {
  if (urunTipi === 1 || urunTipi === 2) return true;
  const upperKod = (kod || "").trim().toUpperCase();
  const upperAd = (ad || "").trim().toUpperCase();
  if (isZiynetItem(kod, ad, urunTipi)) return false;
  return (
    ["HAS", "GA", "GUMUS", "GÜMÜŞ", "22", "14", "18", "24", "22AYAR", "14AYAR", "18AYAR", "24AYAR"].includes(upperKod) ||
    upperKod.includes("ALTIN") || upperKod.includes("GUMUS") || upperKod.includes("GÜMÜŞ") || upperKod.endsWith("AYAR") ||
    upperAd.includes("ALTIN") || upperAd.includes("AYAR") || upperAd.includes("BİLEZİK") || upperAd.includes("BILEZIK") || upperAd.includes("HAS") || upperAd.includes("GÜMÜŞ") || upperAd.includes("GUMUS")
  );
};

export const isDovizOrZiynetItem = (kod?: string, ad?: string, urunTipi?: number): boolean => {
  if (isMadenItem(kod, ad, urunTipi)) return false;
  return true;
};

/** e-Döviz iptal kilidinin kullanıcı yazısı (docs/EBELGE_IPTAL_YOL_HARITASI.md K3) */
export const ebelgeIptalKilidiYazisi = (k: "IPTAL_EDILIYOR" | "IPTAL_BELIRSIZ" | "KISMI"): string =>
  k === "IPTAL_EDILIYOR"
    ? "e-Döviz iptal bildirimi GİB'e gönderildi, sonucu bekleniyor. Kabul edilince fiş kendiliğinden iptal edilir; o zamana kadar fiş değiştirilemez."
    : k === "IPTAL_BELIRSIZ"
      ? "e-Döviz iptal sonucu GİB'den alınamadı; fiş değiştirilemez. İptal Et ile yeniden deneyin (önce GİB'deki durum sorulur)."
      : "Fişin bazı e-Döviz belgeleri GİB'de iptal edildi, bazıları edilmedi; fiş değiştirilemez. İptal Et ile kalan belgeleri iptal edin.";

export const DovizFisiPage: React.FC = () => {
  const { user } = useAuth();
  const userDovizZiynetGirisSekli = Number(user?.dovizZiynetGirisSekli ?? AuthService.getUser()?.dovizZiynetGirisSekli ?? 0);
  // Yeni Fiş Açma modu: 0 = Devam Et (kayıttan sonra otomatik yeni fiş), 1 = ESC (kayıttan sonra ekranda kal, ESC / Ctrl+N ile yeni fişe geç)
  const userYeniFisAcmaModu = Number(user?.yeniFisAcmaModu ?? AuthService.getUser()?.yeniFisAcmaModu ?? 0);
  const isEscYeniFisModu = userYeniFisAcmaModu === 1;
  const [escIslemTamamlandi, setEscIslemTamamlandi] = useState<number>(0);
  // Kullanıcı kartı yetkileri: tarih, seri/belge no, kur, komisyon, banka hesabı, MASAK uyarısı
  // (docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.2; sunucu da denetler). Geri çağrılarda güncel değer için ref.
  const kYetki = useKullaniciYetkisi();
  const kYetkiRef = useRef(kYetki);
  kYetkiRef.current = kYetki;
  const kurAcik = kurDegistirilebilir(kYetki);
  /** Satır komisyon oranı: yetkisizde komisyon alınmaz (0); yetkilide kullanıcı kartındaki oran (> 0) yoksa istatistik oranı */
  const komisyonOraniBul = (stat: { komisyonOrani?: number | string | null } | null | undefined): number => {
    const y = kYetkiRef.current;
    if (!y.komisyonAlma) return 0;
    if (y.komisyonOrani > 0) return y.komisyonOrani;
    const r = Number(stat?.komisyonOrani);
    return r > 0 ? r : 0;
  };
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryId = searchParams.get("id") || searchParams.get("fisId");
  const isDuzeltmeMode = location.pathname.includes("duzeltme");

  // Sayfa açıldığında yerel PrinterAgent güncelleme kontrolünü arka plana ertele (açılış gecikmesi yaratmasın)
  useEffect(() => {
    const timer = setTimeout(() => {
      checkAndAutoUpdatePrinterAgent(false).catch(() => {});
    }, 2000);
    return () => clearTimeout(timer);
  }, []);

  // Notification state
  const [notification, setNotification] = useState<{
    type: "success" | "danger" | "warning" | "info";
    message: string;
  } | null>(null);
  const [isRecordLockedByUser, setIsRecordLockedByUser] = useState<boolean>(false);

  // Lookups (FastLookupCache senkron ön-dolum ile 0ms ilk render)
  const [cariList, setCariList] = useState<CariKartItem[]>(() => FastLookupCache.getSync<CariKartItem[]>("cariKartlar") || []);
  const [vezneList, setVezneList] = useState<VezneItem[]>(() => FastLookupCache.getSync<VezneItem[]>("vezneler") || []);
  const [paraList, setParaList] = useState<ParaItem[]>(() => FastLookupCache.getSync<ParaItem[]>("paralar") || []);
  const [statisticList, setStatisticList] = useState<StatisticItem[]>(() => FastLookupCache.getSync<StatisticItem[]>("statistics") || []);
  const [selectedStatistic, setSelectedStatistic] = useState<StatisticItem | IstatistikSecimItem | null>(null);
  const [istatistikFisDizaynTipi, setIstatistikFisDizaynTipi] = useState<number | null>(null);
  const [kurSatirlar, setKurSatirlar] = useState<KurRowItem[]>([]);
  const [isLoadingLookups, setIsLoadingLookups] = useState<boolean>(() => !(FastLookupCache.getSync<ParaItem[]>("paralar")?.length));

  // ─── Grid Kolon Görünürlük ────────────────────────────────────────────────
  // Kullanıcı bazında localStorage'a kaydedilir (Otomatik / Manuel)
  const GRID_COL_STORAGE_KEY = `doviz_fis_grid_cols_${user?.id || "default"}`;

  const defaultColVisibility = useMemo(() => ({
    ad: true,
    adet: true,
    miktar: true,
    kur: true,
    komisyonOrani: true,
    komisyon: true,
    bmvOrani: true,
    bmv: true,
    kmvOrani: true,
    kmv: true,
    tutar: true,
  }), []);

  // Modals
  const [showSearchModal, setShowSearchModal] = useState<boolean>(false);
  const [mukerrerNoModalMsg, setMukerrerNoModalMsg] = useState<string | null>(null);
  const [mukerrerNoAlanlar, setMukerrerNoAlanlar] = useState<{ seri: boolean; belge: boolean }>({ seri: false, belge: false });
  const [showDeleteConfirmModal, setShowDeleteConfirmModal] = useState<boolean>(false);
  const [deleteModalMode, setDeleteModalMode] = useState<"delete" | "iptal" | "choose">("iptal");
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);
  const [showCerceveSozlesmeModal, setShowCerceveSozlesmeModal] = useState<boolean>(false);
  const [taniYaziciPrompt, setTaniYaziciPrompt] = useState<{
    defaultFisYaziciId: number | null;
    defaultMusteriTaniYaziciId: number | null;
    musteriUnvan?: string;
    resolve: (res: MusteriTaniYaziciSecimSonucu | null) => void;
  } | null>(null);
  const [showTeklifTaniModal, setShowTeklifTaniModal] = useState<boolean>(false);
  const [printSnapshot, setPrintSnapshot] = useState<any>(null);
  const [isPendingDirectPrint, setIsPendingDirectPrint] = useState<boolean>(false);
  const [companyDefinitions, setCompanyDefinitions] = useState<TodvzTanimDto | null>(() => CompanyService.cachedDefinitions);
  const [printers, setPrinters] = useState<YaziciItem[]>(() => FastLookupCache.getSync<YaziciItem[]>("yazicilar") || []);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  // Çift kayıt engeli (F1 / F10 / Kaydet art arda): ref anında kilitler, state düğmeyi pasif gösterir (ortak alan denetimi 19.11.2026, #35)
  const kayitKilidiRef = useRef<boolean>(false);
  const [pendingPrinter, setPendingPrinter] = useState<YaziciItem | null>(null);
  const [pendingCopies, setPendingCopies] = useState<number>(1);

  useEffect(() => {
    FastLookupCache.get("yazicilar", () => PrinterService.getYazicilar()).then(setPrinters).catch(() => { });
  }, []);

  // Kuruş ve ondalık basamak sayıları (Firma Tanımlarından alınır, TL kuruşu her zaman en az 2 basamak)
  const tlKurusSayisi = useMemo(() => {
    return companyDefinitions?.TL_KURUS_SAYISI !== undefined && companyDefinitions?.TL_KURUS_SAYISI !== null
      ? Math.max(2, Number(companyDefinitions.TL_KURUS_SAYISI))
      : 2;
  }, [companyDefinitions]);

  const dovizKurusSayisi = useMemo(() => {
    return companyDefinitions?.DOVIZ_KURUS_SAYISI !== undefined && companyDefinitions?.DOVIZ_KURUS_SAYISI !== null
      ? Number(companyDefinitions.DOVIZ_KURUS_SAYISI)
      : 2;
  }, [companyDefinitions]);

  const kurKurusSayisi = useMemo(() => {
    return companyDefinitions?.KUR_KURUS_SAYISI !== undefined && companyDefinitions?.KUR_KURUS_SAYISI !== null
      ? Number(companyDefinitions.KUR_KURUS_SAYISI)
      : 4;
  }, [companyDefinitions]);

  const isCokluSatirIzinli = useMemo(() => {
    const raw =
      companyDefinitions?.FISTE_COKLU_SATIR ??
      CompanyService.cachedDefinitions?.FISTE_COKLU_SATIR;
    if (raw !== undefined && raw !== null) {
      return (
        raw === true ||
        (raw as any) === 1 ||
        (raw as any) === "1" ||
        (raw as any) === "true" ||
        (raw as any) === "True"
      );
    }
    const fromStorage =
      typeof window !== "undefined" ? localStorage.getItem("kuyumcu_erp_fiste_coklu_satir") : null;
    return fromStorage === "1" || fromStorage === "true";
  }, [companyDefinitions]);

  const [showCariModal, setShowCariModal] = useState<boolean>(false);
  const [cariSearchTerm, setCariSearchTerm] = useState<string>("");
  const [cariSearchField, setCariSearchField] = useState<CustomerSearchField>("all");
  const [showVezneModal, setShowVezneModal] = useState<boolean>(false);
  const [showParaModal, setShowParaModal] = useState<boolean>(false);
  const [paraModalRowId, setParaModalRowId] = useState<string | null>(null);
  const [paraSearchTerm, setParaSearchTerm] = useState<string>("");
  const [showDetayModal, setShowDetayModal] = useState<boolean>(false);
  const [showGumrukModal, setShowGumrukModal] = useState<boolean>(false);
  const [showArbitrajModal, setShowArbitrajModal] = useState<boolean>(false);
  const [arbitrajActiveInfo, setArbitrajActiveInfo] = useState<{ girisKod: string; cikisKod: string; parite: number; islemYonu: string } | null>(null);
  const [savedArbitrajInfo, setSavedArbitrajInfo] = useState<{
    fisId: number;
    mainFisId?: number;
    seriNo?: string;
    belgeNo?: string;
    tutar?: number;
    tip?: number;
    result?: ArbitrajApplyResult;
  } | null>(null);
  const [istatistikSearchTerm, setIstatistikSearchTerm] = useState<string>("");
  const [tcknDogrulandi, setTcknDogrulandi] = useState<boolean | null>(null);
  const tipSelectRef = useRef<HTMLSelectElement | null>(null);
  const cariKodRef = useRef<HTMLInputElement | null>(null);
  const vknRef = useRef<HTMLInputElement | null>(null);
  const unvanRef = useRef<HTMLInputElement | null>(null);
  const istatistikRef = useRef<HTMLInputElement | null>(null);

  const lastFocusedCariKodRef = useRef<string>("");
  const lastFocusedUnvanRef = useRef<string>("");
  const lastFocusedVknRef = useRef<string>("");
  const lastFocusedIstatistikKodRef = useRef<string>("");
  const hasUserSelectedStatRef = useRef<boolean>(false);
  const lastModalCallerRef = useRef<"cariKod" | "unvan" | "vkn" | "istatistik" | "paraGrid" | null>(null);
  const lastParaModalRowIndexRef = useRef<number | null>(null);
  const isOpeningIstatistikModalRef = useRef<boolean>(false);
  const hasEditedIstatistikSinceConfirmRef = useRef<boolean>(false);
  const hasUserTypedIstatistikRef = useRef<boolean>(false);
  const warnedKurRowMapRef = useRef<Record<string, string>>({});

  // Common Search Lookup Modal State for Detay fields
  type DetayLookupType =
    | "ulke"
    | "uyruk"
    | "il"
    | "ilce"
    | "postaKodu"
    | "vergiDairesi"
    | "meslek"
    | "bankaHesabi"
    | "hukukiYapi"
    | "yetkiliKisi";

  const [activeLookupType, setActiveLookupType] = useState<DetayLookupType | null>(null);
  const [lookupData, setLookupData] = useState<{
    ulkeList: { id: number; kod?: string; ad: string }[];
    uyrukList: { id: number; kod?: string; ad: string }[];
    ilList: { id: number; kod?: string; ad: string }[];
    ilceList: { id: number; kod?: string; ad: string; ustId?: number; ilAdi?: string }[];
    postaKoduList: { id: number; kod?: string; ad: string; il?: string; ilce?: string }[];
    vergiDairesiList: { id: number; kod?: string; ad: string }[];
    meslekList: { id: number; kod?: string; ad: string }[];
    hukukiYapiList: { id: number; kod?: string; ad: string }[];
    bankaList: { id: number; kod?: string; ad: string; iban?: string; hesapNo?: string; bankaAdi?: string; subeAdi?: string; unvan?: string; kaynak?: "banka" | "cari" | "hesap" }[];
  }>({
    ulkeList: DEFAULT_ULKELER,
    uyrukList: DEFAULT_ULKELER,
    ilList: [],
    ilceList: [],
    postaKoduList: DEFAULT_POSTA_KODLARI,
    vergiDairesiList: [],
    meslekList: [],
    hukukiYapiList: DEFAULT_HUKUKI_YAPILAR,
    bankaList: DEFAULT_BANKALAR,
  });

  const lookupDataRef = useRef(lookupData);
  lookupDataRef.current = lookupData;
  const companyDefinitionsRef = useRef(companyDefinitions);
  companyDefinitionsRef.current = companyDefinitions;

  const [savedFisList, setSavedFisList] = useState<DovizFisListItem[]>([]);
  const [isLoadingFisList, setIsLoadingFisList] = useState<boolean>(false);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const detayContainerRef = useRef<HTMLDivElement | null>(null);
  const headerRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Active Doviz Fis Form State
  const [fisId, setFisId] = useState<number | null>(null);
  const [isLocked, setIsLocked] = useState<boolean>(false); // Read-only if sent to GIB
  const [gibeGonderildi, setGibeGonderildi] = useState<boolean>(false); // GİB'e gönderilmiş fiş
  const [iptal, setIptal] = useState<boolean>(false); // İptal edilmiş fiş
  const [iptalTarihi, setIptalTarihi] = useState<string | null>(null);
  // e-Döviz iptali sürüyor / yarım kaldı: fiş değiştirilemez (docs/EBELGE_IPTAL_YOL_HARITASI.md K3, Y3)
  const [ebelgeIptalKilidi, setEbelgeIptalKilidi] = useState<"IPTAL_EDILIYOR" | "IPTAL_BELIRSIZ" | "KISMI" | null>(null);
  const [isGonderildi, setIsGonderildi] = useState<boolean>(false);
  const [vezneId, setVezneId] = useState<number>(1);
  // undefined: vezneler henüz yüklenmedi; null: kullanıcının kartında vezne yok (sunucu da kaydı reddeder)
  const kullaniciVezneRef = useRef<VezneItem | null | undefined>(undefined);
  const [vezneKod, setVezneKod] = useState<string>("01");
  const [vezneAd, setVezneAd] = useState<string>("Ana Vezne");
  const [tip, setTip] = useState<number>(0); // 0: Alış, 1: Satış (Varsayılan olarak ALIŞ)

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
    if (tip === 0) {
      return buyBg || "var(--user-buy-header-bg, #e2e8f0)";
    } else {
      return sellBg || "var(--user-sell-header-bg, #e2e8f0)";
    }
  }, [tip, user?.appearance?.buyHeaderBgColor, user?.appearance?.sellHeaderBgColor]);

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
    if (tip === 0) {
      return buyText || "var(--user-buy-header-text, #0f172a)";
    } else {
      return sellText || "var(--user-sell-header-text, #0f172a)";
    }
  }, [tip, user?.appearance?.buyHeaderTextColor, user?.appearance?.sellHeaderTextColor]);
  const calismaTarihi = useCalismaTarihi();
  const [tarih, setTarih] = useState<string>(() => getCalismaTarihi().tarih);
  const [saat, setSaat] = useState<string>(() => getCalismaTarihi().saat);
  const manualTimeEditedRef = useRef<boolean>(false);

  // Üst başlıkta (Header) seçili çalışma tarih ve saatini kayıt modunda senkronize tut
  useEffect(() => {
    if (isDuzeltmeMode) return;
    setTarih(calismaTarihi.tarih);
    setSaat(calismaTarihi.saat);
    manualTimeEditedRef.current = calismaTarihi.isManual;
  }, [isDuzeltmeMode, calismaTarihi.tarih, calismaTarihi.saat, calismaTarihi.isManual]);

  // Empty inputs by default
  const [seriNo, setSeriNo] = useState<string>("");
  const [belgeNo, setBelgeNo] = useState<string>("");
  const resetNumbersFlagRef = useRef<boolean>(false);
  const [unvan, setUnvan] = useState<string>(DEFAULT_CUSTOMER_NAME);
  const [cariKod, setCariKod] = useState<string>("");
  const [cariKartId, setCariKartId] = useState<number | null>(null);
  const [kayitsizMusteriList, setKayitsizMusteriList] = useState<KayitsizMusteriItem[]>([]);
  const [vergiKimlikNo, setVergiKimlikNo] = useState<string>("");
  const [gelisNedeni, setGelisNedeni] = useState<string>("");
  const [isArbitrajState, setIsArbitrajState] = useState<boolean>(false);
  const isArbitrajActive = Boolean(
    isArbitrajState ||
    savedArbitrajInfo !== null
  );
  const [kurTuru, setKurTuru] = useState<number>(0); // 0: Efektif, 1: Döviz
  const [istatistikId, setIstatistikId] = useState<number | null>(null);
  const [istatistikKodu, setIstatistikKodu] = useState<string>("9249");

  // Fiş Dizayn Tipi 1 ise MASAK kontrolleri çalışmaz; 0, 2 veya 3 ise MASAK çalışır (firma tanımıyla birlikte)
  const isMasakKontroluVar = useMemo(() => {
    const statKod = (istatistikKodu || "").trim();
    const activeStat = statKod ? (selectedStatistic || statisticList.find((s) => (istatistikId && s.id === istatistikId) || (s.kod && s.kod === statKod))) : null;
    const dizaynTipi = activeStat?.fisDizaynTipi ?? (activeStat as any)?.FIS_DIZAYN_TIPI ?? (activeStat as any)?.fis_dizayn_tipi ?? istatistikFisDizaynTipi;
    if (dizaynTipi !== undefined && dizaynTipi !== null && String(dizaynTipi).trim() !== "") {
      if (Number(dizaynTipi) === 1) {
        return false;
      }
    }
    if (!companyDefinitions) return true;
    const val = companyDefinitions.FIS_MASAK_KONTROLU_VAR;
    if (val === false || (val as any) === 0 || (val as any) === "0" || (val as any) === "false") {
      return false;
    }
    return true;
  }, [companyDefinitions, istatistikKodu, selectedStatistic, statisticList, istatistikId, istatistikFisDizaynTipi]);

  // İstatistik Kodu ve Fiş Tipi (0: Alış, 1: Satış) Uyumluluk Doğrulaması
  // Alış fişinde (0): Sadece 0 (Alış) ve 2 (Alış-Satış)
  // Satış fişinde (1): Sadece 1 (Satış) ve 2 (Alış-Satış)
  const istatistikValidation = useMemo(() => {
    const val = (istatistikKodu || "").trim();
    if (!val) {
      return {
        isValid: false,
        errorType: "EMPTY" as const,
        errorMessage: "İstatistik kodu boş bırakılamaz!",
        item: null as StatisticItem | null,
      };
    }
    const q = val.toLowerCase();
    const found = statisticList.find(
      (s) => (s.kod || "").toLowerCase() === q || String(s.id) === q
    );
    if (!found) {
      return {
        isValid: false,
        errorType: "NOT_FOUND" as const,
        errorMessage: `Tanımsız istatistik kodu: "${val}" bulunamadı!`,
        item: null as StatisticItem | null,
      };
    }
    const fType = Number(found.fisTipi);
    const isAllowed = tip === 0 ? (fType === 0 || fType === 2) : (fType === 1 || fType === 2);
    if (!isAllowed) {
      const currentTypeText = tip === 0 ? "Alış" : "Satış";
      const allowedText = tip === 0 ? "Alış (0) ve Alış-Satış (2)" : "Satış (1) ve Alış-Satış (2)";
      const foundTypeText = fType === 0 ? "Alış (0)" : fType === 1 ? "Satış (1)" : "Alış-Satış (2)";
      return {
        isValid: false,
        errorType: "TYPE_MISMATCH" as const,
        errorMessage: `${currentTypeText} fişinde "${found.kod}" (${foundTypeText}) kullanılamaz! Sadece ${allowedText} girilebilir.`,
        item: found,
      };
    }
    return {
      isValid: true,
      errorType: null,
      errorMessage: null,
      item: found,
    };
  }, [istatistikKodu, statisticList, tip]);

  // MASAK Sorgulama ve Limit Takip Durumu
  const [isSearchingMasak, setIsSearchingMasak] = useState<boolean>(false);
  const [masakModalOpen, setMasakModalOpen] = useState<boolean>(false);
  const [masakOverrideKey, setMasakOverrideKey] = useState<string>("");
  const [masakManagementOpen, setMasakManagementOpen] = useState<boolean>(false);
  const [showMasakConfirmModal, setShowMasakConfirmModal] = useState<boolean>(false);
  const [showMasakCustomerWarningModal, setShowMasakCustomerWarningModal] = useState<boolean>(false);
  const [showMasakMissingModal, setShowMasakMissingModal] = useState<boolean>(false);
  const [masakMissingFields, setMasakMissingFields] = useState<string[]>([]);
  const [masakResult, setMasakResult] = useState<{
    queriedName?: string;
    queriedId?: string;
    matches: MasakEslesme[];
    searched: boolean;
  }>({ matches: [], searched: false });

  // Detailed Customer Information (Detay Modal State) with IDs - Defaults to TÜRKİYE / 01 Gerçek Kişi
  const [detayCariTipi, setDetayCariTipi] = useState<string>("Şahıs");
  const [detayYetkiliKisi, setDetayYetkiliKisi] = useState<string>("");
  const [detayYetkiliKisiId, setDetayYetkiliKisiId] = useState<number | null>(null);
  const [detaySirketTuru, setDetaySirketTuru] = useState<string>("");
  const [detayUlke, setDetayUlke] = useState<string>("TÜRKİYE");
  const [detayUlkeId, setDetayUlkeId] = useState<number | null>(1);
  const [detayUyruk, setDetayUyruk] = useState<string>("TÜRKİYE");
  const [detayUyrukId, setDetayUyrukId] = useState<number | null>(1);
  const [detayPasaportNo, setDetayPasaportNo] = useState<string>("");
  const [detayHukukiYapi, setDetayHukukiYapi] = useState<string>("01 - Gerçek Kişi");
  const [detayHukukiYapiId, setDetayHukukiYapiId] = useState<number | null>(1);
  const [detayGecerlilikTarihi, setDetayGecerlilikTarihi] = useState<string>("");
  const [detayDogumTarihi, setDetayDogumTarihi] = useState<string>("");
  const [gecerlilikFocused, setGecerlilikFocused] = useState<boolean>(false);
  const [dogumFocused, setDogumFocused] = useState<boolean>(false);
  const [detayDogumYeri, setDetayDogumYeri] = useState<string>("");
  const [detayKimlikBelgeTuru, setDetayKimlikBelgeTuru] = useState<number>(0);
  const [detayKimlikDegistirmeNedeni, setDetayKimlikDegistirmeNedeni] = useState<string>("");
  const [detayKimlikBelgeData, setDetayKimlikBelgeData] = useState<string | null>(null);
  const [detayKimlikBelgeMime, setDetayKimlikBelgeMime] = useState<string | null>(null);
  const [detayKimlikBelgeDosyaAdi, setDetayKimlikBelgeDosyaAdi] = useState<string | null>(null);
  const [detayKimlikKaynagi, setDetayKimlikKaynagi] = useState<string>("");
  const [detayKimlikSeriNo, setDetayKimlikSeriNo] = useState<string>("");
  const [detayBabaAdi, setDetayBabaAdi] = useState<string>("");
  const [detayAnneAdi, setDetayAnneAdi] = useState<string>("");
  const [detayVergiDairesi, setDetayVergiDairesi] = useState<string>("");
  const [detayVergiDairesiId, setDetayVergiDairesiId] = useState<number | null>(null);
  const [detayAdres, setDetayAdres] = useState<string>("");
  const [detayPostaKodu, setDetayPostaKodu] = useState<string>("");
  const [detayPostaKoduId, setDetayPostaKoduId] = useState<number | null>(null);
  const [detayIlce, setDetayIlce] = useState<string>("");
  const [detayIlceId, setDetayIlceId] = useState<number | null>(null);
  const [detayIl, setDetayIl] = useState<string>("");
  const [detayIlId, setDetayIlId] = useState<number | null>(null);
  /** F8 Detay: İl, İlçe, Adres alanlarından yalnızca 1'i dolu diğer 2'si boşsa üçünü de o bilgiyle doldurur. */
  const syncTekIlIlceAdres = (ilVal?: string, ilceVal?: string, adresVal?: string) => {
    const ilT = (ilVal !== undefined ? ilVal : detayIl || "").trim();
    const ilceT = (ilceVal !== undefined ? ilceVal : detayIlce || "").trim();
    const adrT = (adresVal !== undefined ? adresVal : detayAdres || "").trim();
    const doluSayisi = (ilT ? 1 : 0) + (ilceT ? 1 : 0) + (adrT ? 1 : 0);
    if (doluSayisi !== 1) return;
    const tek = ilT || ilceT || adrT;
    const lk = lookupDataRef.current || lookupData;
    if (!ilT) {
      setDetayIl(tek);
      const matchIl = lk.ilList.find((i) => i.ad.toLocaleLowerCase("tr-TR").trim() === tek.toLocaleLowerCase("tr-TR"));
      if (matchIl) setDetayIlId(matchIl.id);
    }
    if (!ilceT) {
      setDetayIlce(tek);
      const ilceSrc = lk.ilceList?.length ? lk.ilceList : DEFAULT_ILCELER;
      const matchIlce = ilceSrc.find((c) => c.ad.toLocaleLowerCase("tr-TR").trim() === tek.toLocaleLowerCase("tr-TR"));
      if (matchIlce) setDetayIlceId(matchIlce.id);
    }
    if (!adrT) {
      setDetayAdres(tek);
    }
  };
  const [detayEposta, setDetayEposta] = useState<string>("");
  const [detayTelefon, setDetayTelefon] = useState<string>("");
  const [detayVekil, setDetayVekil] = useState<string>("Yok");
  const [detayVekilTipi, setDetayVekilTipi] = useState<string>("Firma");
  const [detayVekilAdi, setDetayVekilAdi] = useState<string>("");
  const [detayVekilKimlikNo, setDetayVekilKimlikNo] = useState<string>("");
  const [detayCinsiyet, setDetayCinsiyet] = useState<string>("");
  const [detayMeslek, setDetayMeslek] = useState<string>("");
  const [detayMeslekUnvani, setDetayMeslekUnvani] = useState<string>("");
  const [detayCalistigiKurum, setDetayCalistigiKurum] = useState<string>("");
  const [detayMeslekId, setDetayMeslekId] = useState<number | null>(null);
  const [merkezKurSatirlar, setMerkezKurSatirlar] = useState<KurRowItem[]>([]);
  const [detayDernekAmaci, setDetayDernekAmaci] = useState<string>("");
  // e-Döviz "e-Belge Not" (F8 Detay → belgenin Notlar kısmı; docs/EDOVIZ_SURUM2_YOL_HARITASI.md K8)
  const [detayEBelgeNot, setDetayEBelgeNot] = useState<string>("");
  const [detayBankaHesabi, setDetayBankaHesabi] = useState<string>("");
  const [detayBankaHesabiId, setDetayBankaHesabiId] = useState<number | null>(null);

  // Gümrük Modal State
  const [gmBeyannameNo, setGmBeyannameNo] = useState<string>("");
  const [gmBeyannameTarih, setGmBeyannameTarih] = useState<string>("");
  const [gmDovizSayi, setGmDovizSayi] = useState<string>("");
  const [gmDovizTarih, setGmDovizTarih] = useState<string>("");
  const [gmTeyitSayi, setGmTeyitSayi] = useState<string>("");
  const [gmTeyitTarih, setGmTeyitTarih] = useState<string>("");
  const [gmFaturaNo, setGmFaturaNo] = useState<string>("");

  const getEffectiveKmvMode = (def?: TodvzTanimDto | null): number => {
    const val = def?.KMV_UYGULAMA_SEKLI;
    if (val === 1 || val === 2 || val === 3) return Number(val);
    return 3; // Varsayılan: 3 - Kurdan Hariç
  };

  // Table Lines: Starts with EXACTLY 1 row if no data
  const createEmptyRow = (satirNo: number): GridLineItem => {
    const compDef = companyDefinitionsRef?.current || companyDefinitions;
    const kmvMode = getEffectiveKmvMode(compDef);
    const statKod = (istatistikKodu || "").trim();
    const activeStat = statKod ? (selectedStatistic || statisticList.find((s) => (istatistikId && s.id === istatistikId) || (s.kod && s.kod === statKod))) : null;
    const bmvRate = activeStat?.bmvOrani !== undefined && activeStat?.bmvOrani !== null && Number(activeStat.bmvOrani) > 0
      ? Number(activeStat.bmvOrani)
      : 0;
    const rawStatKmv = activeStat?.kmvOrani !== undefined && activeStat?.kmvOrani !== null && Number(activeStat.kmvOrani) > 0
      ? Number(activeStat.kmvOrani)
      : 0;
    const kmvRate = kmvMode !== 1 ? rawStatKmv : 0;
    const komRate = komisyonOraniBul(activeStat);

    return {
      id: `row-${Date.now()}-${Math.random()}`,
      satirNo,
      paraId: 0,
      paraKodu: "",
      paraAdi: "",
      adet: "",
      miktar: "",
      kur: "",
      komisyonOrani: komRate > 0 ? komRate.toString() : "",
      komisyon: "",
      bmvOrani: bmvRate > 0 ? bmvRate.toString() : "",
      bmv: "",
      kmvOrani: kmvRate > 0 ? kmvRate.toString() : "",
      kmv: "",
      tutar: "",
    };
  };

  const [lines, setLines] = useState<GridLineItem[]>([createEmptyRow(1)]);
  const [activeRowIndex, setActiveRowIndex] = useState<number>(0);
  const [invalidRowIds, setInvalidRowIds] = useState<Record<string, boolean>>({});

  // Tablo grid'inde pasif / veri girilemeyen ve içinde veri bulunmayan kolonları otomatik gizle
  const activeGridCols = useMemo<Record<keyof typeof defaultColVisibility, boolean>>(() => {
    const hasActiveAdet = lines.some(
      (r) => isDovizOrZiynetItem(r.paraKodu, r.paraAdi, r.urunTipi) && userDovizZiynetGirisSekli === 0
    );
    const hasActiveMiktar = lines.some(
      (r) => !isDovizOrZiynetItem(r.paraKodu, r.paraAdi, r.urunTipi) || userDovizZiynetGirisSekli === 1
    );
    const hasKomisyonOrani = Boolean(kYetki.komisyonAlma) || lines.some((r) => parseDecimal(r.komisyonOrani) > 0);
    const hasKomisyon = Boolean(kYetki.komisyonAlma) || lines.some((r) => parseDecimal(r.komisyon) > 0);
    const hasBmvOrani = lines.some((r) => parseDecimal(r.bmvOrani) > 0);
    const hasBmv = lines.some((r) => parseDecimal(r.bmv) > 0);
    const hasKmvOrani = lines.some((r) => parseDecimal(r.kmvOrani) > 0);
    const hasKmv = lines.some((r) => parseDecimal(r.kmv) > 0);

    return {
      ad: true,
      adet: hasActiveAdet,
      miktar: hasActiveMiktar,
      kur: true,
      komisyonOrani: hasKomisyonOrani,
      komisyon: hasKomisyon,
      bmvOrani: hasBmvOrani,
      bmv: hasBmv,
      kmvOrani: hasKmvOrani,
      kmv: hasKmv,
      tutar: true,
    };
  }, [lines, userDovizZiynetGirisSekli, kYetki.komisyonAlma]);

  const {
    autoMode: gridColAutoMode,
    effectiveCols: effectiveColVisibility,
    toggleAutoMode: toggleGridColAutoMode,
    toggleCol,
  } = useFisKolonAyarlari(GRID_COL_STORAGE_KEY, defaultColVisibility, activeGridCols);

  const hasSayfaVerisi = useMemo(() => {
    if (fisId !== null && fisId > 0) return true;
    if (cariKartId !== null && cariKartId > 0) return true;
    if ((cariKod || "").trim() !== "") return true;
    if ((unvan || "").trim() !== "" && (unvan || "").trim() !== DEFAULT_CUSTOMER_NAME) return true;
    if ((vergiKimlikNo || "").trim() !== "") return true;
    if ((detayPasaportNo || "").trim() !== "") return true;
    if ((detayTelefon || "").trim() !== "") return true;
    if ((detayAdres || "").trim() !== "") return true;
    if ((gelisNedeni || "").trim() !== "") return true;
    if (isArbitrajActive) return true;
    return lines.some(
      (r) =>
        Boolean((r.paraKodu || "").trim()) ||
        Boolean((r.paraAdi || "").trim()) ||
        Number(r.paraId) > 0 ||
        parseDecimal(r.miktar) > 0 ||
        parseDecimal(r.tutar) > 0
    );
  }, [fisId, cariKartId, cariKod, unvan, vergiKimlikNo, detayPasaportNo, detayTelefon, detayAdres, gelisNedeni, isArbitrajActive, lines]);

  const cikisUyarisi = useSayfaCikisUyarisi(hasSayfaVerisi);

  // Dynamic Vezne Balances fetched from backend
  const [topBalances, setTopBalances] = useState<{ tl: number; usd: number; eur: number }>({
    tl: 0,
    usd: 0,
    eur: 0,
  });
  const [vezneBakiyeler, setVezneBakiyeler] = useState<VezneBakiyeDetailItem[]>([]);

  // F3, F4, F5, F6, F9 Modalları State'leri
  const [showIstatistikModal, setShowIstatistikModal] = useState<boolean>(false);
  const [showKurListesiModal, setShowKurListesiModal] = useState<boolean>(false);
  const [showVezneBakiyeModal, setShowVezneBakiyeModal] = useState<boolean>(false);
  const [showVezneTransferModal, setShowVezneTransferModal] = useState<boolean>(false);
  const [showBankaTlHesabiModal, setShowBankaTlHesabiModal] = useState<boolean>(false);
  const [showSonIslemlerModal, setShowSonIslemlerModal] = useState<boolean>(false);
  const [sonIslemlerList, setSonIslemlerList] = useState<DovizFisListItem[]>([]);
  const [sonIslemlerLoading, setSonIslemlerLoading] = useState<boolean>(false);
  const [sonIslemlerSearch, setSonIslemlerSearch] = useState<string>("");

  const openSonIslemlerModal = useCallback(async () => {
    setShowSonIslemlerModal(true);
    setSonIslemlerSearch("");
    setSonIslemlerLoading(true);
    try {
      const targetVezneId = Number(user?.vezneId || vezneId || 0);
      const raw = await DovizFisService.getFisList({
        vezneId: targetVezneId > 0 ? targetVezneId : undefined,
        limit: 50,
      });
      const filtered = targetVezneId > 0
        ? raw.filter((f: any) => !f.vezneId || Number(f.vezneId) === targetVezneId)
        : raw;
      const sorted = [...filtered].sort(dovizDurbunSirasi).slice(0, 50);
      setSonIslemlerList(sorted);
    } catch {
      setSonIslemlerList([]);
    } finally {
      setSonIslemlerLoading(false);
    }
  }, [user?.vezneId, vezneId]);

  const refreshBankaList = useCallback(async () => {
    try {
      const lk = await CariService.getLookups(true);
      setLookupData((prev) => ({ ...prev, bankaList: lk?.bankaList || [] }));
    } catch {
      // ignore
    }
  }, []);

  // Shift+F5 (Banka TL Hesabı) açıldığında veya I- Banka Hesap Kartları'nda kayıt eklendiğinde/silindiğinde listeyi anında tazele
  useEffect(() => {
    if (!showBankaTlHesabiModal) return;
    void refreshBankaList();
  }, [showBankaTlHesabiModal, refreshBankaList]);

  useEffect(() => {
    const onLocalUpdate = () => void refreshBankaList();
    const onStorageUpdate = (e: StorageEvent) => {
      if (e.key === "likya_banka_kartlari_updated") {
        void refreshBankaList();
      }
    };
    window.addEventListener("likya-banka-kartlari-updated", onLocalUpdate);
    window.addEventListener("storage", onStorageUpdate);
    return () => {
      window.removeEventListener("likya-banka-kartlari-updated", onLocalUpdate);
      window.removeEventListener("storage", onStorageUpdate);
    };
  }, [refreshBankaList]);
  const [bankaAciklama, setBankaAciklama] = useState<string>("");
  const [bankaDagitimSatirlari, setBankaDagitimSatirlari] = useState<Array<{ bankaId: number; bankaAdi: string; tutar: number; aciklama: string }>>([]);
  const [vezneNakitTutari, setVezneNakitTutari] = useState<number | null>(null);
  const [showTlHesabiModal, setShowTlHesabiModal] = useState<boolean>(false);
  const tlHesabiTargetRowRef = useRef<number | "new">("new");
  const [showParaSaymaModal, setShowParaSaymaModal] = useState<boolean>(false);
  const [banknotSaymaCounts, setBanknotSaymaCounts] = useState<Record<string, Record<number, number>>>({});
  const [paraUstuPrompt, setParaUstuPrompt] = useState<{
    resolve: (res: { alinanPara: number; paraUstu: number } | null) => void;
  } | null>(null);
  const [alinanPara, setAlinanPara] = useState<number>(0);
  const [paraUstu, setParaUstu] = useState<number>(0);
  const [kurSapmaPopup, setKurSapmaPopup] = useState<{
    uyarilar: string[];
    resolve: (onay: boolean) => void;
  } | null>(null);

  // Helper to reliably focus grid cells and set proper cursor position
  const focusCell = useCallback(
    (
      rowIdx: number,
      field: GridColumnKey,
      cursorPos: "start" | "end" | "select" = "select"
    ) => {
      let attempts = 0;
      const tryFocus = () => {
        const input = document.getElementById(`grid-input-${rowIdx}-${field}`) as HTMLInputElement | null;
        if (input) {
          input.focus();
          if (cursorPos === "select") {
            input.select();
          } else if (cursorPos === "start") {
            input.setSelectionRange(0, 0);
          } else if (cursorPos === "end") {
            const len = input.value ? input.value.length : 0;
            input.setSelectionRange(len, len);
          }
          input.scrollIntoView({ block: "nearest", behavior: "smooth" });
        } else if (attempts < 25) {
          attempts++;
          setTimeout(tryFocus, 25);
        }
      };
      tryFocus();
    },
    []
  );

  // Focus Geliş Nedeni input
  const focusGelisNedeni = useCallback(() => {
    let attempts = 0;
    const tryFocus = () => {
      const el = document.getElementById("header-input-gelis-nedeni") as HTMLInputElement | null;
      if (el) {
        el.focus();
        el.select();
      } else if (attempts < 25) {
        attempts++;
        setTimeout(tryFocus, 25);
      }
    };
    tryFocus();
  }, []);

  const linesRef = useRef(lines);
  linesRef.current = lines;
  const hasInitialFocusedRef = useRef(false);

  // Auto-focus handler: Focus on Alış / Satış selection on initial open, after save, or on new record
  const focusTipSelect = useCallback(() => {
    const focusNow = () => {
      const el = tipSelectRef.current || (document.getElementById("doviz-fis-tip-select") as HTMLSelectElement | null);
      if (el) {
        el.focus({ preventScroll: true });
      }
    };
    focusNow();
    setTimeout(focusNow, 50);
    setTimeout(focusNow, 150);
    setTimeout(focusNow, 300);
  }, []);

  const focusInitialInput = useCallback(() => {
    focusTipSelect();
  }, [focusTipSelect]);

  // Fetch dynamic balances for current vezne
  const fetchVezneBalances = useCallback(async (vId: number) => {
    // Vezne seçilmemişse (Tanımsız) bakiye sorulmaz: sunucu 0'ı vezne 1 sayıp başka veznenin bakiyesini gösteriyordu
    if (!(vId > 0)) {
      setTopBalances({ tl: 0, usd: 0, eur: 0 });
      setVezneBakiyeler([]);
      return;
    }
    try {
      const res = await DovizFisService.getVezneBakiye(vId);
      setTopBalances({ tl: res.tl, usd: res.usd, eur: res.eur });
      setVezneBakiyeler(res.bakiyeler || []);
    } catch (e) {
      console.error("Vezne bakiye getirme hatası:", e);
    }
  }, []);

  // Drag & drop state for row reordering
  const [draggedRowIndex, setDraggedRowIndex] = useState<number | null>(null);
  const [dragOverRowIndex, setDragOverRowIndex] = useState<number | null>(null);

  // Set default values for Customer Detail (F8 Detay Modal):
  // Ülke: "TÜRKİYE", Uyruk: "TÜRKİYE", Hukuki Yapı: "01 - Gerçek Kişi",
  // Posta Kodu, İlçe, İl from Firma Tanımları (TODVZ_TANIM)
  const applyDefaultF8Detay = useCallback(
    (lookupsParam?: typeof lookupData, compDefParam?: TodvzTanimDto | null) => {
      const lk = lookupsParam || lookupDataRef.current;
      const def = compDefParam !== undefined ? compDefParam : companyDefinitionsRef.current;

      // 1. Ülke: Türkiye
      const ulkeList = (lk?.ulkeList && lk.ulkeList.length > 0) ? lk.ulkeList : DEFAULT_ULKELER;
      const trUlke = findTurkiyeItem(ulkeList);
      if (trUlke) {
        setDetayUlke(trUlke.ad);
        setDetayUlkeId(trUlke.id);
      } else {
        setDetayUlke("TÜRKİYE");
        setDetayUlkeId(null);
      }

      // 2. Uyruk: Türkiye
      const uyrukList = (lk?.uyrukList && lk.uyrukList.length > 0) ? lk.uyrukList : (lk?.ulkeList && lk.ulkeList.length > 0 ? lk.ulkeList : DEFAULT_ULKELER);
      const trUyruk = findTurkiyeItem(uyrukList) || trUlke;
      if (trUyruk) {
        setDetayUyruk(trUyruk.ad);
        setDetayUyrukId(trUyruk.id);
      } else {
        setDetayUyruk("TÜRKİYE");
        setDetayUyrukId(null);
      }

      // 3. Hukuki Yapı: 01 Gerçek Kişi
      const hyList = (lk?.hukukiYapiList && lk.hukukiYapiList.length > 0) ? lk.hukukiYapiList : DEFAULT_HUKUKI_YAPILAR;
      const matchH = hyList.find(
        (h) =>
          String(h.kod || "").trim() === "01" ||
          String(h.kod || "").trim() === "1" ||
          (h.ad && h.ad.toLowerCase().includes("gerçek"))
      );
      if (matchH) {
        setDetayHukukiYapi(matchH.ad || "01 - Gerçek Kişi");
        setDetayHukukiYapiId(matchH.id);
      } else {
        setDetayHukukiYapi("01 - Gerçek Kişi");
        setDetayHukukiYapiId(1);
      }

      // 4. Posta Kodu, İlçe, İl -> Firma Tanımları (TODVZ_TANIM)
      if (def) {
        // İl
        if (def.IL_ID) {
          setDetayIlId(def.IL_ID);
          const matchIl = (lk?.ilList || []).find((i) => i.id === def.IL_ID || String(i.kod) === String(def.IL_ID));
          setDetayIl(matchIl ? matchIl.ad : (def as any).IL || "");
        } else if ((def as any).IL) {
          setDetayIl((def as any).IL);
          const matchIl = (lk?.ilList || []).find((i) => i.ad?.toLowerCase().trim() === (def as any).IL.toLowerCase().trim());
          setDetayIlId(matchIl ? matchIl.id : null);
        } else {
          setDetayIl("");
          setDetayIlId(null);
        }

        // İlçe
        if (def.ILCE_ID) {
          setDetayIlceId(def.ILCE_ID);
          const ilceSource = lk?.ilceList && lk.ilceList.length > 0 ? lk.ilceList : DEFAULT_ILCELER;
          const matchIlce = ilceSource.find((i) => i.id === def.ILCE_ID);
          setDetayIlce(matchIlce ? matchIlce.ad : (def as any).ILCE || "");
        } else if ((def as any).ILCE) {
          setDetayIlce((def as any).ILCE);
          const ilceSource = lk?.ilceList && lk.ilceList.length > 0 ? lk.ilceList : DEFAULT_ILCELER;
          const matchIlce = ilceSource.find((i) => i.ad?.toLowerCase().trim() === (def as any).ILCE.toLowerCase().trim());
          setDetayIlceId(matchIlce ? matchIlce.id : null);
        } else {
          setDetayIlce("");
          setDetayIlceId(null);
        }

        // Posta Kodu
        if (def.POSTA_KODU_ID) {
          setDetayPostaKoduId(def.POSTA_KODU_ID);
          const pList = lk?.postaKoduList && lk.postaKoduList.length > 0 ? lk.postaKoduList : DEFAULT_POSTA_KODLARI;
          const matchPk = pList.find(
            (p) => p.id === def.POSTA_KODU_ID || String(p.kod).trim() === String(def.POSTA_KODU_ID).trim()
          );
          setDetayPostaKodu(matchPk ? (matchPk.kod || matchPk.ad) : String(def.POSTA_KODU_ID));
        } else if ((def as any).POSTA_KODU) {
          setDetayPostaKodu(String((def as any).POSTA_KODU));
          setDetayPostaKoduId(null);
        } else {
          setDetayPostaKodu("");
          setDetayPostaKoduId(null);
        }
      } else {
        setDetayIl("");
        setDetayIlId(null);
        setDetayIlce("");
        setDetayIlceId(null);
        setDetayPostaKodu("");
        setDetayPostaKoduId(null);
      }
    },
    []
  );

  // Function to open F8 Detay Modal with guaranteed defaults (Türkiye, 01 - Gerçek Kişi, Firma Tanımları)
  const handleOpenDetayModal = useCallback(() => {
    const lk = lookupDataRef.current || lookupData;
    const def = companyDefinitionsRef.current || companyDefinitions;

    const ulkeList = (lk?.ulkeList && lk.ulkeList.length > 0) ? lk.ulkeList : DEFAULT_ULKELER;
    const trUlke = findTurkiyeItem(ulkeList);

    if (!detayUlke || !detayUlke.trim()) {
      setDetayUlke(trUlke?.ad || "TÜRKİYE");
      setDetayUlkeId(trUlke ? trUlke.id : null);
    } else if (trUlke && (!detayUlkeId || detayUlke.toLowerCase().trim() === "türkiye" || detayUlke.toLowerCase().trim() === "turkiye")) {
      setDetayUlke(trUlke.ad);
      setDetayUlkeId(trUlke.id);
    }

    const uyrukList = (lk?.uyrukList && lk.uyrukList.length > 0) ? lk.uyrukList : ulkeList;
    const trUyruk = findTurkiyeItem(uyrukList) || trUlke;
    if (!detayUyruk || !detayUyruk.trim()) {
      setDetayUyruk(trUyruk?.ad || "TÜRKİYE");
      setDetayUyrukId(trUyruk ? trUyruk.id : null);
    } else if (trUyruk && (!detayUyrukId || detayUyruk.toLowerCase().trim() === "türkiye" || detayUyruk.toLowerCase().trim() === "turkiye")) {
      setDetayUyruk(trUyruk.ad);
      setDetayUyrukId(trUyruk.id);
    }

    if (!detayHukukiYapi || !detayHukukiYapi.trim()) {
      const hyList = (lk?.hukukiYapiList && lk.hukukiYapiList.length > 0) ? lk.hukukiYapiList : DEFAULT_HUKUKI_YAPILAR;
      const matchH = hyList.find(
        (h) =>
          String(h.kod || "").trim() === "01" ||
          String(h.kod || "").trim() === "1" ||
          (h.ad && h.ad.toLowerCase().includes("gerçek"))
      );
      setDetayHukukiYapi(matchH?.ad || "01 - Gerçek Kişi");
      setDetayHukukiYapiId(matchH ? matchH.id : 1);
    }
    if (def) {
      if (!detayIl && def.IL_ID) {
        setDetayIlId(def.IL_ID);
        const matchIl = (lk?.ilList || []).find((i) => i.id === def.IL_ID || String(i.kod) === String(def.IL_ID));
        setDetayIl(matchIl ? matchIl.ad : (def as any).IL || "");
      }
      if (!detayIlce && def.ILCE_ID) {
        setDetayIlceId(def.ILCE_ID);
        const ilceSource = lk?.ilceList && lk.ilceList.length > 0 ? lk.ilceList : DEFAULT_ILCELER;
        const matchIlce = ilceSource.find((i) => i.id === def.ILCE_ID);
        setDetayIlce(matchIlce ? matchIlce.ad : (def as any).ILCE || "");
      }
      if (!detayPostaKodu && def.POSTA_KODU_ID) {
        setDetayPostaKoduId(def.POSTA_KODU_ID);
        const pList = lk?.postaKoduList && lk.postaKoduList.length > 0 ? lk.postaKoduList : DEFAULT_POSTA_KODLARI;
        const matchPk = pList.find((p) => p.id === def.POSTA_KODU_ID || String(p.kod).trim() === String(def.POSTA_KODU_ID).trim());
        setDetayPostaKodu(matchPk ? (matchPk.kod || matchPk.ad) : String(def.POSTA_KODU_ID));
      }
    }
    setShowDetayModal(true);
  }, [detayUlke, detayUyruk, detayHukukiYapi, detayIl, detayIlce, detayPostaKodu, lookupData, companyDefinitions]);

  // Clear form for fresh new entry (Registration mode)
  const resetForm = useCallback((lookupsParam?: typeof lookupData, compDefParam?: TodvzTanimDto | null) => {
    setEscIslemTamamlandi(0);
    setIsRecordLockedByUser(false);
    setFisId(null);
    setIsLocked(false);
    setGibeGonderildi(false);
    setIptal(false);
    setIptalTarihi(null);
    setEbelgeIptalKilidi(null);
    setIsGonderildi(false);
    const ct = getCalismaTarihi();
    setTarih(ct.tarih);
    setSaat(ct.saat);
    manualTimeEditedRef.current = ct.isManual;
    setSeriNo("");
    setBelgeNo("");
    resetNumbersFlagRef.current = false;
    setUnvan(DEFAULT_CUSTOMER_NAME);
    setCariKod("");
    setCariKartId(null);
    setVergiKimlikNo("");
    setGelisNedeni("");
    setIsArbitrajState(false);
    setSavedArbitrajInfo(null);
    setTip(0);
    setKurTuru(0);
    setIstatistikId(null);
    setIstatistikKodu("");
    setSelectedStatistic(null);
    hasUserSelectedStatRef.current = false;
    lastFocusedCariKodRef.current = "";
    lastFocusedUnvanRef.current = DEFAULT_CUSTOMER_NAME;
    lastFocusedVknRef.current = "";
    setDetayCariTipi("Şahıs");
    setDetayYetkiliKisi("");
    setDetayYetkiliKisiId(null);
    setDetaySirketTuru("");
    setDetayPasaportNo("");
    setDetayGecerlilikTarihi("");
    setDetayDogumTarihi("");
    setGecerlilikFocused(false);
    setDogumFocused(false);
    setDetayDogumYeri("");
    setDetayKimlikBelgeTuru(0);
    setDetayKimlikDegistirmeNedeni("");
    setDetayKimlikBelgeData(null);
    setDetayKimlikBelgeMime(null);
    setDetayKimlikBelgeDosyaAdi(null);
    setDetayKimlikKaynagi("");
    setDetayKimlikSeriNo("");
    setDetayBabaAdi("");
    setDetayAnneAdi("");
    setDetayVergiDairesi("");
    setDetayVergiDairesiId(null);
    setDetayAdres("");
    setDetayEposta("");
    setDetayTelefon("");
    setDetayVekil("Yok");
    setDetayVekilTipi("Firma");
    setDetayVekilAdi("");
    setDetayVekilKimlikNo("");
    setDetayCinsiyet("");
    setDetayMeslek("");
    setDetayMeslekUnvani("");
    setDetayCalistigiKurum("");
    setDetayMeslekId(null);
    setDetayDernekAmaci("");
    setDetayEBelgeNot("");
    setDetayBankaHesabi("");
    setDetayBankaHesabiId(null);
    setTcknDogrulandi(null);
    setGmBeyannameNo("");
    setGmBeyannameTarih("");
    setGmDovizSayi("");
    setGmDovizTarih("");
    setGmTeyitSayi("");
    setGmTeyitTarih("");
    setGmFaturaNo("");
    setLines([createEmptyRow(1)]);
    setActiveRowIndex(0);
    setShowDetayModal(false);
    setShowGumrukModal(false);
    setShowSearchModal(false);
    setShowCariModal(false);
    setShowVezneModal(false);
    setShowParaModal(false);
    setShowKurListesiModal(false);
    setShowVezneBakiyeModal(false);
    setShowTlHesabiModal(false);
    setShowBankaTlHesabiModal(false);
    setShowSonIslemlerModal(false);
    setBankaAciklama("");
    setBankaDagitimSatirlari([]);
    setVezneNakitTutari(null);
    setParaUstuPrompt(null);
    setAlinanPara(0);
    setParaUstu(0);
    setCurrentIndex(-1);
    // Yeni fişte vezne kullanıcının veznesine döner (düzeltmede açılan fişin veznesi kalmasın)
    if (kullaniciVezneRef.current !== undefined) {
      const uv = kullaniciVezneRef.current;
      setVezneId(uv?.id ?? 0);
      setVezneKod(uv ? uv.kod || "01" : "");
      setVezneAd(uv ? uv.ad || "Ana Vezne" : "Tanımsız");
    }

    // Apply default F8 Detay values
    applyDefaultF8Detay(lookupsParam, compDefParam);
  }, [applyDefaultF8Detay]);

  // Load Lookups (Instant Load with FastLookupCache)
  const loadLookupsAndList = useCallback(async () => {
    const needFisListNow = isDuzeltmeMode || Boolean(queryId);
    if (!paraList.length) setIsLoadingLookups(true);
    try {
      const fisListPromise = needFisListNow
        ? DovizFisService.getFisList({ limit: 500 }).catch(() => [] as DovizFisListItem[])
        : Promise.resolve([] as DovizFisListItem[]);

      const kayitsizPromise = needFisListNow
        ? DovizFisService.getKayitsizMusteriler().catch(() => [] as KayitsizMusteriItem[])
        : Promise.resolve([] as KayitsizMusteriItem[]);

      if (!needFisListNow) {
        DovizFisService.getKayitsizMusteriler()
          .then((bgKayitsiz) => {
            if (bgKayitsiz && bgKayitsiz.length > 0) setKayitsizMusteriList(bgKayitsiz);
          })
          .catch(() => {});
      }

      const [cariler, vezneler, paralar, kurTabloRes, gunlukKurTabloRes, istatistikler, fisler, cariLk, compDef, kayitsizlar] = await Promise.all([
        CariService.getCariKartlar().catch(() => [] as CariKartItem[]),
        CashDeskService.getVezneler().catch(() => [] as VezneItem[]),
        FastLookupCache.get("paralar", () => apiClient.get<ParaItem[]>("/para").then((r) => r.data || [])),
        KurService.getKurTablosu({ tur: 0 }).catch(() => null),
        KurService.getKurTablosu({ tur: 1 }).catch(() => null),
        StatisticService.getStatistics().catch(() => [] as StatisticItem[]),
        fisListPromise,
        CariService.getLookups().catch(() => null),
        CompanyService.getDefinitions(true).catch(() => null),
        kayitsizPromise,
      ]);

      if (kayitsizlar && kayitsizlar.length > 0) {
        setKayitsizMusteriList(kayitsizlar);
      }

      if (compDef) {
        setCompanyDefinitions(compDef);
        companyDefinitionsRef.current = compDef;
      }

      const curLookups = {
        ulkeList: cariLk?.ulkeList && cariLk.ulkeList.length > 0 ? cariLk.ulkeList : DEFAULT_ULKELER,
        uyrukList: cariLk?.ulkeList && cariLk.ulkeList.length > 0 ? cariLk.ulkeList : DEFAULT_ULKELER,
        ilList: cariLk?.ilList || [],
        ilceList: cariLk?.ilceList && cariLk.ilceList.length > 0 ? (cariLk.ilceList as any) : DEFAULT_ILCELER,
        postaKoduList:
          cariLk?.postaKoduList && cariLk.postaKoduList.length > 0
            ? (cariLk.postaKoduList as any)
            : DEFAULT_POSTA_KODLARI,
        vergiDairesiList: cariLk?.vergiDairesiList || [],
        meslekList: cariLk?.meslekList || [],
        hukukiYapiList: cariLk?.hukukiYapiList && cariLk.hukukiYapiList.length > 0 ? cariLk.hukukiYapiList : DEFAULT_HUKUKI_YAPILAR,
        bankaList: cariLk?.bankaList || [],
      };

      if (cariLk) {
        setLookupData(curLookups);
        lookupDataRef.current = curLookups;
        applyDefaultF8Detay(curLookups, compDef);
      }

      if (cariler && cariler.length > 0) {
        const trimmedCariler = cariler.map((c) => ({
          ...c,
          kod: (c.kod || "").replace(/\s+/g, " ").trim(),
          ad: (c.ad || "").replace(/\s+/g, " ").trim(),
          telefon: (c.telefon || "").trim(),
        }));
        setCariList(trimmedCariler);
      }

      let currentVezneId = 1;
      if (vezneler && vezneler.length > 0) {
        setVezneList(vezneler);
        // Vezne giriş yapan kullanıcının kasası (önceden her zaman ilk vezne alınıyordu); sunucu da kart veznesini yazar.
        // Kartta vezne yoksa ilk vezneye düşülmez: ekran başka bir veznenin bakiyesini gösteriyor, sunucu kaydı reddediyordu.
        const uv = kullaniciVeznesi(vezneler, user as any);
        kullaniciVezneRef.current = uv;
        currentVezneId = uv?.id ?? 0;
        setVezneId(currentVezneId);
        setVezneKod(uv ? uv.kod || "01" : "");
        setVezneAd(uv ? uv.ad || "Ana Vezne" : "Tanımsız");
      }

      setStatisticList(istatistikler);
      const curUserId = Number(user?.id) || 1;
      const curVezneId = user?.vezneId ? Number(user.vezneId) : 0;
      const hasOnlyOwn = !user?.isSysAdmin && (user?.hasOnlyOwnRecordsPerm || kYetki.kendiKayitlari);
      const allowedFisler = (fisler || []).filter((f: any) => {
        if (!hasOnlyOwn) return true;
        const kId = Number(f.kullaniciId || f.ekleyenId || 0);
        const vId = Number(f.vezneId || 0);
        return kId === curUserId || (curVezneId > 0 && vId === curVezneId);
      });
      setSavedFisList(allowedFisler);

      // Lazily populate search list in background in Kayıt mode
      if (!isDuzeltmeMode && fisler.length === 0) {
        DovizFisService.getFisList({ limit: 100 })
          .then((bgFisler) => {
            if (bgFisler && bgFisler.length > 0) {
              const allowedBg = bgFisler.filter((f: any) => {
                if (!hasOnlyOwn) return true;
                const kId = Number(f.kullaniciId || f.ekleyenId || 0);
                const vId = Number(f.vezneId || 0);
                return kId === curUserId || (curVezneId > 0 && vId === curVezneId);
              });
              setSavedFisList(allowedBg);
            }
          })
          .catch(() => {});
      }

      if (currentVezneId > 0) fetchVezneBalances(currentVezneId).catch(() => { });

      const anlikKurSatirlari = kurTabloRes?.satirlar || [];
      const gunlukKurSatirlari = gunlukKurTabloRes?.satirlar || [];
      setMerkezKurSatirlar(gunlukKurSatirlari);

      // Combine anlık and günlük rates (anlık takes priority, günlük fills missing rates)
      const mergedKurMap = new Map<string, KurRowItem>();
      gunlukKurSatirlari.forEach((k: KurRowItem) => {
        const cCode = (k.kod || "").toUpperCase().trim();
        if (cCode) mergedKurMap.set(cCode, k);
      });
      anlikKurSatirlari.forEach((k) => {
        const cCode = (k.kod || "").toUpperCase().trim();
        if (cCode) {
          const existing = mergedKurMap.get(cCode);
          mergedKurMap.set(cCode, {
            ...existing,
            ...k,
            efektifAlis: k.efektifAlis ?? existing?.efektifAlis ?? null,
            efektifSatis: k.efektifSatis ?? existing?.efektifSatis ?? null,
            dovizAlis: k.dovizAlis ?? existing?.dovizAlis ?? null,
            dovizSatis: k.dovizSatis ?? existing?.dovizSatis ?? null,
            parite: k.parite ?? existing?.parite ?? null,
          });
        }
      });
      const kurSatirlari = Array.from(mergedKurMap.values());
      setKurSatirlar(kurSatirlari);

      const combinedParalar: ParaItem[] = [];
      const codeSet = new Set<string>();

      paralar.forEach((p) => {
        const cCode = (p.kod || "").toUpperCase().trim();
        const kurMatch = kurSatirlari.find(
          (k) => (k.paraId && Number(k.paraId) === Number(p.id)) || (k.kod || "").toUpperCase().trim() === cCode
        );
        combinedParalar.push({
          id: p.id,
          kod: cCode,
          ad: p.ad || cCode,
          parite: parseRate(kurMatch?.parite) || parseRate(p.parite) || 1,
          dovizAlis: parseRate(kurMatch?.dovizAlis) || parseRate(p.dovizAlis) || undefined,
          dovizSatis: parseRate(kurMatch?.dovizSatis) || parseRate(p.dovizSatis) || undefined,
          efektifAlis: parseRate(kurMatch?.efektifAlis) || parseRate(p.efektifAlis) || undefined,
          efektifSatis: parseRate(kurMatch?.efektifSatis) || parseRate(p.efektifSatis) || undefined,
          urunTipi: p.urunTipi ?? (kurMatch as any)?.urunTipi ?? (p as any)?.URUN_TIPI,
          hasOrani: p.hasOrani ?? (kurMatch as any)?.hasOrani,
          gramaj: p.gramaj ?? (kurMatch as any)?.gramaj,
        });
        codeSet.add(cCode);
      });

      kurSatirlari.forEach((k) => {
        const cCode = (k.kod || "").toUpperCase().trim();
        if (!codeSet.has(cCode)) {
          combinedParalar.push({
            id: k.paraId || Math.floor(Math.random() * 1000) + 1,
            kod: cCode,
            ad: k.ad || cCode,
            parite: parseRate(k.parite) || 1,
            dovizAlis: parseRate(k.dovizAlis) || undefined,
            dovizSatis: parseRate(k.dovizSatis) || undefined,
            efektifAlis: parseRate(k.efektifAlis) || undefined,
            efektifSatis: parseRate(k.efektifSatis) || undefined,
            urunTipi: (k as any)?.urunTipi,
            hasOrani: (k as any)?.hasOrani,
            gramaj: (k as any)?.gramaj,
          });
          codeSet.add(cCode);
        }
      });

      if (combinedParalar.length === 0) {
        combinedParalar.push(
          { id: 1, kod: "USD", ad: "Amerikan Doları", efektifAlis: 47.2, efektifSatis: 47.5, dovizAlis: 47.1, dovizSatis: 47.6, parite: 1 },
          { id: 2, kod: "EUR", ad: "Euro", efektifAlis: 54.7, efektifSatis: 56.4, dovizAlis: 54.5, dovizSatis: 56.6, parite: 1.08 },
          { id: 3, kod: "GBP", ad: "İngiliz Sterlini", efektifAlis: 62.1, efektifSatis: 63.8, dovizAlis: 62.0, dovizSatis: 64.0, parite: 1.25 },
          { id: 4, kod: "CHF", ad: "İsviçre Frangı", efektifAlis: 55.0, efektifSatis: 56.5, dovizAlis: 54.8, dovizSatis: 56.8, parite: 1.1 }
        );
      }
      combinedParalar.sort((a, b) => Number(a.id || 0) - Number(b.id || 0));
      setParaList(combinedParalar);

      if (isDuzeltmeMode) {
        if (queryId) {
          await loadFisById(Number(queryId));
        } else {
          // D- Döviz Fişi Düzeltme ekranı ilk açılışta boş gelir
          resetForm(curLookups, compDef);
          setCurrentIndex(-1);
        }
      } else {
        // [E- Döviz Fişi Kayıt] sayfasında temiz yeni fiş modu açılır
        resetForm(curLookups, compDef);
        applyDefaultIstatistik(tip, istatistikler, compDef, user);
      }
    } catch (err: any) {
      setNotification({
        type: "danger",
        message: "Veriler yüklenirken hata oluştu: " + (err?.message || err),
      });
    } finally {
      setIsLoadingLookups(false);
    }
  }, [fetchVezneBalances, isDuzeltmeMode, queryId]);

  useEffect(() => {
    loadLookupsAndList();
  }, [loadLookupsAndList]);

  // Sekmeler arası veya pencere odağında güncel firma limit tanımlarını otomatik tazele
  useEffect(() => {
    const refreshCompanyDefs = async () => {
      try {
        const freshDef = await CompanyService.getDefinitions(true);
        if (freshDef) {
          setCompanyDefinitions(freshDef);
          companyDefinitionsRef.current = freshDef;
        }
      } catch {}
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

  useEffect(() => {
    hasInitialFocusedRef.current = false;
  }, [location.pathname]);

  // Auto-focus first input ONLY ONCE on screen load / route navigation
  useEffect(() => {
    if (!isLoadingLookups && !hasInitialFocusedRef.current) {
      hasInitialFocusedRef.current = true;
      const timer = setTimeout(() => {
        focusInitialInput();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [isLoadingLookups, location.pathname, focusInitialInput]);

  // Load single Doviz Fis into form
  const loadFisById = async (id: number) => {
    setEscIslemTamamlandi(0);
    try {
      const fis = await DovizFisService.getFisById(id);
      if (!fis) return;
      setFisId(fis.fisId);
      setIsGonderildi(true);
      setMasakResult({ matches: [], searched: false });
      setMasakModalOpen(false);

      const gonderildi = Boolean(fis.gibeGonderildi); // sunucu Kaynak ekranıyla aynı kuralla belirler
      setGibeGonderildi(gonderildi);
      setIptal(Boolean(fis.iptal));
      setIptalTarihi(fis.iptalTarihi || null);
      const iptalKilidi = fis.ebelgeIptalKilidi ?? null;
      setEbelgeIptalKilidi(iptalKilidi);

      // Kendi kayıtları yetkisi denetimi: Sınırsız yetkili olmayan kullanıcılar fiş düzeltme ekranında vezne kayıtlarını pasif olarak görür, düzenleyemez
      const hasOnlyOwn = !user?.isSysAdmin && (user?.hasOnlyOwnRecordsPerm || kYetki.kendiKayitlari);
      const isOwner = !hasOnlyOwn;
      const lockedByUser = !isOwner;
      setIsRecordLockedByUser(lockedByUser);

      const isGibLocked = isDuzeltmeMode ? false : gonderildi;
      setIsLocked(isGibLocked || lockedByUser || Boolean(iptalKilidi));
      if (lockedByUser) {
        setNotification({
          type: "warning",
          message: "Kayıt Kilitli (Pasif Mod): Yetkiniz doğrultusunda vezne kayıtlarını yalnızca pasif olarak görüntüleyebilirsiniz; düzenleme ve silme yetkiniz bulunmamaktadır.",
        });
      } else if (iptalKilidi) {
        setNotification({ type: "warning", message: ebelgeIptalKilidiYazisi(iptalKilidi) });
      } else if (isGibLocked) {
        setNotification({
          type: "warning",
          message: "Bu fiş GİB'e gönderilmiştir ve üzerinde değişiklik yapılamaz (Salt Okunur).",
        });
      }

      setVezneId(fis.vezneId);
      if (fis.vezneKod) setVezneKod(fis.vezneKod);
      if (fis.vezneAd) setVezneAd(fis.vezneAd);
      setTip(fis.tip);
      setTarih(fis.tarih ? fis.tarih.split("T")[0] : yerelGun());
      setSaat(fis.zaman || "17:50");
      manualTimeEditedRef.current = false;
      setSeriNo(fis.seriNo || "");
      setBelgeNo(fis.belgeNo || "");
      resetNumbersFlagRef.current = false;
      setUnvan(fis.unvan || DEFAULT_CUSTOMER_NAME);
      setCariKartId(fis.cariKartId);
      const matchedCari = (fis as any).cariKod || (cariList.find((c) => c.id === fis.cariKartId)?.kod) || "";
      setCariKod(matchedCari);
      setVergiKimlikNo(fis.vergiKimlikNo || "");
      const rawGelisNedeni = (fis.gelisNedeni || "").trim();
      setGelisNedeni(rawGelisNedeni.toLowerCase() === "arbitraj" ? "" : rawGelisNedeni);
      const isArbitrajFis = Boolean(
        fis.isArbitraj ||
        (fis as any).IS_ARBITRAJ ||
        (fis.arbitrajSatirlar && fis.arbitrajSatirlar.length > 0) ||
        (fis.arbitrajId && Number(fis.arbitrajId) > 0)
      );

      if (isArbitrajFis) {
        setIsArbitrajState(true);
      setLines((prev) => (prev.length > 1 ? prev.slice(0, 1) : prev));

        // 1. Müstakil TODVZ_FIS_ARBITRAJ tablosundan gelen satırlar (Normal ürünlerle asla karışmaz)
        if (fis.arbitrajSatirlar && fis.arbitrajSatirlar.length > 0) {
          const firstArb = fis.arbitrajSatirlar[0];
          const arbDir: "alis" | "satis" = (firstArb.islemYonu === "alis" || firstArb.islemYonu === "satis")
            ? firstArb.islemYonu
            : (fis.tip === 0 ? "satis" : "alis");

          const arbLines = fis.arbitrajSatirlar.map((a: any, idx: number) => ({
            id: String(a.arbitrajId || `arb-${idx + 1}-${Date.now()}`),
            satirNo: a.satirNo || (idx + 1),
            paraId: a.paraId || 1,
            kod: a.paraKodu || "",
            ad: a.paraAdi || a.paraKodu || "",
            miktar: String(a.miktar ?? ""),
            kur: String(a.kur ?? ""),
            tutar: String(a.tutar ?? ""),
            komisyonOrani: String(a.komisyonOrani ?? ""),
            komisyon: String(a.komisyon ?? ""),
            bmvOrani: String(a.bmvOrani ?? ""),
            bmv: String(a.bmv ?? ""),
            kmvOrani: String(a.kmvOrani ?? ""),
            kmv: String(a.kmv ?? ""),
            isMaden: Boolean(a.isMaden),
            milyem: Number(a.milyem) || 1000,
            seriNo: a.seriNo || "",
            belgeNo: a.belgeNo || "",
            ettn: a.ettn || "",
          }));

          const totalArbTl = fis.arbitrajSatirlar.reduce((acc: number, r: any) => acc + (parseDecimal(r.tutar) || 0), 0);

          const loadedArbitrajApply: ArbitrajApplyResult = {
            toplamTl: totalArbTl,
            seriNo: firstArb.seriNo || "",
            belgeNo: firstArb.belgeNo || "",
            lines: arbLines,
            allLines: arbLines,
            islemYonu: arbDir,
            cariId: firstArb.cariId || fis.cariKartId || null,
            cariUnvan: firstArb.cariUnvan || fis.unvan || "",
            cariKodu: firstArb.cariKodu || (fis as any).cariKod || matchedCari || "",
            vknTckn: firstArb.vknTckn || fis.vergiKimlikNo || "",
            istatistikKodu: firstArb.istatistikKodu || "",
            detay: firstArb.detay || {
              adres: fis.adres || "",
              ilce: fis.ilce || "",
              il: fis.il || "",
              postaKodu: fis.postaKodu || "",
              telefon: fis.telefonNo || "",
              eposta: fis.eposta || "",
              babaAdi: fis.babaAdi || "",
              anneAdi: (fis as any).anneAdi || "",
              pasaportNo: fis.pasaportNo || "",
              yetkiliKisi: fis.yetkiliKisi || "",
              yetkiliKisiId: fis.yetkiliKisiId || null,
            },
          };

          setSavedArbitrajInfo({
            fisId: fis.fisId,
            mainFisId: fis.fisId,
            seriNo: firstArb.seriNo || "",
            belgeNo: firstArb.belgeNo || String(fis.fisId),
            tutar: totalArbTl,
            tip: arbDir === "satis" ? 1 : 0,
            result: loadedArbitrajApply,
          });
        } else {
          // Geriye dönük uyumluluk: Eski fişlerde karşı bacak fişi varsa
          let counterpartFis: any = null;
          let counterpartId: number | null = (fis.arbitrajId && Number(fis.arbitrajId) > 0) ? Number(fis.arbitrajId) : null;

          if (!counterpartId && savedFisList && savedFisList.length > 0) {
            const revMatch = savedFisList.find((f: any) => f.arbitrajId === fis.fisId);
            if (revMatch) counterpartId = revMatch.fisId;
          }

          if (counterpartId) {
            try {
              counterpartFis = await DovizFisService.getFisById(counterpartId);
            } catch (e) {
              console.warn("Karşı arbitraj fişi getirilemedi:", e);
            }
          }

          if (counterpartFis) {
            const sourceLines = (counterpartFis.satirlar || []).map((s: any, idx: number) => ({
              id: String(idx + 1),
              satirNo: idx + 1,
              paraId: s.paraId || 0,
              kod: s.paraKodu || "",
              ad: s.paraAdi || "",
              miktar: String(s.miktar || 0),
              kur: String(s.kur || 0),
              tutar: String(s.tutar || 0),
              bmv: String(s.bmv || 0),
              kmv: String(s.kmv || 0),
              komisyon: String(s.komisyon || 0),
              komisyonOrani: String(s.komisyonOrani || 0),
              bmvOrani: String(s.bmvOrani || 0),
              kmvOrani: String(s.kmvOrani || 0),
            }));

            const loadedArbitrajApply: ArbitrajApplyResult = {
              toplamTl: counterpartFis.toplamTutar || 0,
              seriNo: counterpartFis.seriNo || "",
              belgeNo: counterpartFis.belgeNo || String(counterpartFis.fisId),
              lines: sourceLines,
              allLines: sourceLines,
              islemYonu: counterpartFis.tip === 1 ? "satis" : "alis",
              cariId: counterpartFis.cariKartId || null,
              cariUnvan: counterpartFis.unvan || "",
              cariKodu: (counterpartFis as any).cariKod || matchedCari || "",
              vknTckn: counterpartFis.vergiKimlikNo || "",
              istatistikKodu: counterpartFis.istatistikKodu || "",
              detay: {
                adres: counterpartFis.adres || "",
                ilce: counterpartFis.ilce || "",
                il: counterpartFis.il || "",
                postaKodu: counterpartFis.postaKodu || "",
                telefon: counterpartFis.telefonNo || "",
                eposta: counterpartFis.eposta || "",
                babaAdi: counterpartFis.babaAdi || "",
                anneAdi: counterpartFis.anneAdi || "",
                pasaportNo: counterpartFis.pasaportNo || "",
                yetkiliKisi: counterpartFis.yetkiliKisi || "",
                yetkiliKisiId: counterpartFis.yetkiliKisiId || null,
              },
            };

            setSavedArbitrajInfo({
              fisId: counterpartFis.fisId,
              mainFisId: fis.fisId,
              seriNo: counterpartFis.seriNo || "",
              belgeNo: counterpartFis.belgeNo || String(counterpartFis.fisId),
              tutar: counterpartFis.toplamTutar,
              tip: counterpartFis.tip,
              result: loadedArbitrajApply,
            });
          } else {
            setSavedArbitrajInfo(null);
          }
        }
      } else {
        setIsArbitrajState(false);
        setSavedArbitrajInfo(null);
      }
      if (fis.istatistikId || fis.istatistikKodu) {
        setIstatistikId(fis.istatistikId);
        const loadedStatKod = fis.istatistikKodu || (fis.tip === 1 ? "10285" : "9249");
        setIstatistikKodu(loadedStatKod);
        const matchedLoadedStat = statisticList.find(
          (s) =>
            (fis.istatistikId != null && Number(s.id) === Number(fis.istatistikId)) ||
            (loadedStatKod && String(s.kod || "").trim().toLowerCase() === String(loadedStatKod).trim().toLowerCase())
        );
        if (matchedLoadedStat) {
          setSelectedStatistic(matchedLoadedStat);
          setIstatistikFisDizaynTipi(Number(matchedLoadedStat.fisDizaynTipi ?? 0));
        } else {
          setSelectedStatistic(null);
          setIstatistikFisDizaynTipi(null);
        }
        hasUserSelectedStatRef.current = true;
        hasEditedIstatistikSinceConfirmRef.current = false;
      } else {
        applyDefaultIstatistik(fis.tip, statisticList, companyDefinitions, user);
      }

      lastFocusedCariKodRef.current = matchedCari;
      lastFocusedUnvanRef.current = fis.unvan || DEFAULT_CUSTOMER_NAME;
      lastFocusedVknRef.current = fis.vergiKimlikNo || "";

      if (fis.pasaportNo) setDetayPasaportNo(fis.pasaportNo);
      if (fis.babaAdi) setDetayBabaAdi(fis.babaAdi);
      if (fis.adres) setDetayAdres(fis.adres);
      if (fis.telefonNo) setDetayTelefon(fis.telefonNo);
      if ((fis as any).anneAdi) setDetayAnneAdi((fis as any).anneAdi);
      if ((fis as any).dogumTarihi) setDetayDogumTarihi((fis as any).dogumTarihi.split("T")[0]);
      if ((fis as any).dogumYeri) setDetayDogumYeri((fis as any).dogumYeri);
      if ((fis as any).kimlikSeriNo) setDetayKimlikSeriNo((fis as any).kimlikSeriNo);
      if ((fis as any).kimlikGecerlilikTarihi) setDetayGecerlilikTarihi((fis as any).kimlikGecerlilikTarihi.split("T")[0]);
      if (fis.ulkeId) {
        setDetayUlkeId(fis.ulkeId);
        const matchUlke = lookupData.ulkeList.find((u) => u.id === fis.ulkeId);
        if (matchUlke) setDetayUlke(matchUlke.ad);
        else setDetayUlke(String(fis.ulkeId));
      } else {
        const trUlke = findTurkiyeItem(lookupData.ulkeList);
        setDetayUlkeId(trUlke ? trUlke.id : null);
        setDetayUlke(trUlke?.ad || "Türkiye");
      }
      if (fis.uyrukId) {
        setDetayUyrukId(fis.uyrukId);
        const matchUyruk = lookupData.uyrukList.find((u) => u.id === fis.uyrukId);
        if (matchUyruk) setDetayUyruk(matchUyruk.ad);
        else setDetayUyruk(String(fis.uyrukId));
      } else {
        const trUyruk = findTurkiyeItem(lookupData.uyrukList);
        setDetayUyrukId(trUyruk ? trUyruk.id : null);
        setDetayUyruk(trUyruk?.ad || "Türkiye");
      }
      if ((fis as any).hukukiYapiId) {
        setDetayHukukiYapiId((fis as any).hukukiYapiId);
        const matchH = lookupData.hukukiYapiList.find((h) => h.id === (fis as any).hukukiYapiId);
        if (matchH) {
          setDetayHukukiYapi(matchH.ad || matchH.kod || String((fis as any).hukukiYapiId));
        } else {
          setDetayHukukiYapi(String((fis as any).hukukiYapiId));
        }
      } else {
        const matchH = lookupData.hukukiYapiList.find(
          (h) => String(h.kod || "").trim() === "01" || String(h.id) === "1" || (h.ad && h.ad.toLowerCase().includes("gerçek"))
        );
        setDetayHukukiYapiId(matchH ? matchH.id : 1);
        setDetayHukukiYapi(matchH?.ad || "01 - Gerçek Kişi");
      }
      if (fis.vergiDairesiId) {
        setDetayVergiDairesiId(fis.vergiDairesiId);
        const matchVd = lookupData.vergiDairesiList.find((v) => v.id === fis.vergiDairesiId);
        if (matchVd) setDetayVergiDairesi(matchVd.ad);
      } else {
        setDetayVergiDairesiId(null);
        setDetayVergiDairesi("");
      }
      if ((fis as any).ilId) {
        setDetayIlId((fis as any).ilId);
      } else {
        setDetayIlId(null);
      }
      if ((fis as any).il) {
        setDetayIl((fis as any).il);
      } else if ((fis as any).ilId) {
        const matchIl = lookupData.ilList.find((i) => i.id === (fis as any).ilId);
        if (matchIl) setDetayIl(matchIl.ad);
        else setDetayIl("");
      } else {
        setDetayIl("");
      }

      if ((fis as any).ilceId) {
        setDetayIlceId((fis as any).ilceId);
      } else {
        setDetayIlceId(null);
      }
      if ((fis as any).ilce) {
        setDetayIlce((fis as any).ilce);
      } else if ((fis as any).ilceId) {
        const ilceSource = (lookupData.ilceList && lookupData.ilceList.length > 0) ? lookupData.ilceList : DEFAULT_ILCELER;
        const matchIlce = ilceSource.find((i) => i.id === (fis as any).ilceId);
        if (matchIlce) {
          setDetayIlce(matchIlce.ad);
        } else {
          setDetayIlce("");
        }
      } else {
        setDetayIlce("");
      }

      if ((fis as any).postaKoduId) {
        setDetayPostaKoduId((fis as any).postaKoduId);
      } else {
        setDetayPostaKoduId(null);
      }
      if ((fis as any).postaKodu) {
        setDetayPostaKodu(String((fis as any).postaKodu));
      } else if ((fis as any).postaKoduId) {
        const pList = (lookupData.postaKoduList && lookupData.postaKoduList.length > 0) ? lookupData.postaKoduList : DEFAULT_POSTA_KODLARI;
        const matchPk = pList.find((p) => p.id === (fis as any).postaKoduId || String(p.kod).trim() === String((fis as any).postaKoduId).trim());
        if (matchPk) {
          setDetayPostaKodu(matchPk.kod || matchPk.ad);
        } else {
          setDetayPostaKodu(String((fis as any).postaKoduId));
        }
      } else {
        setDetayPostaKodu("");
      }
      if ((fis as any).cinsiyet) {
        setDetayCinsiyet(String((fis as any).cinsiyet));
      } else {
        setDetayCinsiyet("");
      }
      if ((fis as any).meslekUnvani) {
        setDetayMeslekUnvani(String((fis as any).meslekUnvani));
      } else {
        setDetayMeslekUnvani("");
      }
      if ((fis as any).calistigiKurum) {
        setDetayCalistigiKurum(String((fis as any).calistigiKurum));
      } else {
        setDetayCalistigiKurum("");
      }
      if ((fis as any).meslekId) {
        setDetayMeslekId((fis as any).meslekId);
        const matchM = lookupData.meslekList.find((m) => m.id === (fis as any).meslekId);
        if (matchM) setDetayMeslek(matchM.ad);
      } else if ((fis as any).meslek) {
        setDetayMeslek(String((fis as any).meslek));
      }
      if ((fis as any).bankaHesabiId) {
        const bId = Number((fis as any).bankaHesabiId);
        setDetayBankaHesabiId(bId);
        const matchB = (lookupData.bankaList && lookupData.bankaList.length > 0 ? lookupData.bankaList : cariList).find((c) => c.id === bId);
        const bAd = matchB ? (matchB.ad || matchB.kod || "") : "";
        if (matchB) setDetayBankaHesabi(bAd);
        const totTutar = Number((fis as any).toplamTutar) || 0;
        const vezneTut = Number((fis as any).odemeTutari) || 0;
        const bTutar = Math.max(0, totTutar - vezneTut);
        setBankaDagitimSatirlari([
          {
            bankaId: bId,
            bankaAdi: bAd,
            tutar: bTutar > 0 ? bTutar : totTutar,
            aciklama: String((fis as any).bankaAciklama || "").trim(),
          },
        ]);
        setVezneNakitTutari((fis as any).odemeTutari !== undefined && (fis as any).odemeTutari !== null ? Number((fis as any).odemeTutari) : null);
      } else {
        setBankaDagitimSatirlari([]);
        setVezneNakitTutari(null);
      }
      setAlinanPara(Number((fis as any).alinanPara) || 0);
      setParaUstu(Number((fis as any).paraUstu) || 0);
      if ((fis as any).bankaAciklama) {
        setBankaAciklama(String((fis as any).bankaAciklama).trim());
      } else {
        setBankaAciklama("");
      }
      if ((fis as any).yetkiliKisi) {
        setDetayYetkiliKisi((fis as any).yetkiliKisi);
      } else if ((fis as any).yetkiliKisiId) {
        const matchC = cariList.find((c) => c.id === (fis as any).yetkiliKisiId);
        if (matchC) setDetayYetkiliKisi(matchC.yetkiliKisi || matchC.ad || "");
      }
      if ((fis as any).yetkiliKisiId) {
        setDetayYetkiliKisiId(Number((fis as any).yetkiliKisiId));
      }
      if ((fis as any).kimlikBelgeTuru !== undefined && (fis as any).kimlikBelgeTuru !== null) {
        setDetayKimlikBelgeTuru(Number((fis as any).kimlikBelgeTuru));
      }
      setDetayKimlikDegistirmeNedeni((fis as any).kimlikDegistirmeNedeni || "");
      setDetayKimlikBelgeData((fis as any).kimlikBelgeData || null);
      setDetayKimlikBelgeMime((fis as any).kimlikBelgeMime || null);
      setDetayKimlikBelgeDosyaAdi((fis as any).kimlikBelgeDosyaAdi || null);
      if ((fis as any).kimlikKaynagi) {
        setDetayKimlikKaynagi((fis as any).kimlikKaynagi);
      }
      if ((fis as any).sirketTuru !== undefined && (fis as any).sirketTuru !== null) {
        setDetaySirketTuru(String((fis as any).sirketTuru));
      }
      if ((fis as any).dernekAmaci) {
        setDetayDernekAmaci((fis as any).dernekAmaci);
      }
      setDetayEBelgeNot(String((fis as any).eBelgeNot || ""));
      if ((fis as any).eposta) {
        setDetayEposta((fis as any).eposta);
      }
      if ((fis as any).vekilAdi) {
        setDetayVekilAdi((fis as any).vekilAdi);
        setDetayVekil("Var");
      }
      if ((fis as any).vekilKimlikNo) {
        setDetayVekilKimlikNo((fis as any).vekilKimlikNo);
      }

      // Gümrük Beyanname Bilgileri
      setGmBeyannameNo(fis.gmBeyannameNo || (fis as any).GM_BEYANNAME_NO || "");
      setGmBeyannameTarih(
        fis.gmBeyannameTarih
          ? String(fis.gmBeyannameTarih).split("T")[0]
          : ((fis as any).GM_BEYANNAME_TARIH
            ? String((fis as any).GM_BEYANNAME_TARIH).split("T")[0]
            : "")
      );
      setGmDovizSayi(fis.gmDovizSayi || (fis as any).GM_DOVIZ_SAYI || "");
      setGmDovizTarih(
        fis.gmDovizTarih
          ? String(fis.gmDovizTarih).split("T")[0]
          : ((fis as any).GM_DOVIZ_TARIH
            ? String((fis as any).GM_DOVIZ_TARIH).split("T")[0]
            : "")
      );
      setGmTeyitSayi(fis.gmTeyitSayi || (fis as any).GM_TEYIT_SAYI || "");
      setGmTeyitTarih(
        fis.gmTeyitTarih
          ? String(fis.gmTeyitTarih).split("T")[0]
          : ((fis as any).GM_TEYIT_TARIH
            ? String((fis as any).GM_TEYIT_TARIH).split("T")[0]
            : "")
      );
      setGmFaturaNo(fis.gmFaturaNo || (fis as any).GM_FATURA_NO || "");

      if (fis.satirlar && fis.satirlar.length > 0) {
        const rawSatirlar = isArbitrajFis ? [fis.satirlar[0]] : fis.satirlar;
        setLines(
          rawSatirlar.map((s, idx) => {
            let rawKmvOrani = s.kmvOrani ?? (s as any).KMV_ORANI;
            let rawKmv = s.kmv ?? (s as any).KMV;
            let rawBmvOrani = s.bmvOrani ?? (s as any).BMV_ORANI;
            let rawBmv = s.bmv ?? (s as any).BMV;
            const rawKomOrani = s.komisyonOrani ?? (s as any).KOMISYON_ORANI;
            const rawKom = s.komisyon ?? (s as any).KOMISYON;

            // Fiş satırlarında kayıtlı gerçek KMV ve BMV oranları korunur

            const parsedBmv = rawBmv != null && Number(rawBmv) > 0 ? parseFloat(Number(rawBmv).toFixed(2)).toFixed(2) : "";
            const parsedKmv = rawKmv != null && Number(rawKmv) > 0 ? parseFloat(Number(rawKmv).toFixed(2)).toFixed(2) : "";

            const rawAdet = (s as any).adet;
            const rowMiktar = s.miktar != null && String(s.miktar).trim() !== ""
              ? formatMiktar(s.miktar)
              : (rawAdet != null && String(rawAdet).trim() !== "" ? formatMiktar(rawAdet) : "");

            return {
              id: `row-${idx}-${Date.now()}`,
              satirNo: s.satirNo || idx + 1,
              paraId: s.paraId,
              paraKodu: s.paraKodu || "",
              paraAdi: s.paraAdi || "",
              adet: rowMiktar,
              miktar: rowMiktar,
              kur: s.kur ? Number(s.kur).toFixed(kurKurusSayisi) : "",
              komisyonOrani: rawKomOrani != null && Number(rawKomOrani) > 0 ? String(rawKomOrani) : "",
              komisyon: rawKom != null && Number(rawKom) > 0 ? parseFloat(Number(rawKom).toFixed(2)).toFixed(2) : "",
              bmvOrani: rawBmvOrani != null && Number(rawBmvOrani) > 0 ? String(rawBmvOrani) : "",
              bmv: parsedBmv,
              kmvOrani: rawKmvOrani != null && Number(rawKmvOrani) > 0 ? String(rawKmvOrani) : "",
              kmv: parsedKmv,
              tutar: s.tutar != null && parseDecimal(s.tutar) > 0 ? formatTutar(s.tutar, tlKurusSayisi) : "",
              seriNo: s.seriNo || "",
              belgeNo: s.belgeNo || "",
              ettn: s.ettn || "",
            };
          })
        );
      } else {
        setLines([createEmptyRow(1)]);
      }

      await fetchVezneBalances(fis.vezneId);

      // Auto-focus initial field after loading receipt
      setTimeout(() => {
        focusInitialInput();
      }, 80);
    } catch (err: any) {
      setNotification({
        type: "danger",
        message: "Fiş detayları yüklenirken hata oluştu: " + (err?.message || err),
      });
    }
  };

  // Dürbün listesini pencere kendisi sunucudan filtreli çeker (FisDurbunModal; docs/FIS_TARIH_VE_DURBUN_YOL_HARITASI.md D1–D4)
  const openFisSecimModal = async () => {
    setShowSearchModal(true);
  };

  const durbunFisGetir = async (parametreler: Record<string, string | number>, limit: number): Promise<DovizFisListItem[]> => {
    const rawFisler = await DovizFisService.getFisList({ ...parametreler, limit });
    const curUserId = Number(user?.id) || 1;
    const curVezneId = user?.vezneId ? Number(user.vezneId) : 0;
    const hasOnlyOwn = !user?.isSysAdmin && (user?.hasOnlyOwnRecordsPerm || kYetki.kendiKayitlari);
    const allowedFisler = (rawFisler || []).filter((f: any) => {
      if (!hasOnlyOwn) return true;
      const kId = Number(f.kullaniciId || f.ekleyenId || 0);
      const vId = Number(f.vezneId || 0);
      return kId === curUserId || (curVezneId > 0 && vId === curVezneId);
    });
    return [...allowedFisler].sort(dovizDurbunSirasi);
  };

  const parseRate = (val: any): number => {
    if (val === null || val === undefined) return 0;
    if (typeof val === "number") return isNaN(val) ? 0 : val;
    const num = parseFloat(String(val).replace(/,/g, "."));
    return isNaN(num) ? 0 : num;
  };

  const resolveCurrencyRate = useCallback(
    (para: ParaItem, currentTip: number, currentKurTuru: number): number => {
      // currentKurTuru: 0 => Efektif, 1 => Döviz
      // currentTip: 0 => Alış, 1 => Satış
      const efAlis = parseRate(para.efektifAlis);
      const efSatis = parseRate(para.efektifSatis);
      const dvzAlis = parseRate(para.dovizAlis);
      const dvzSatis = parseRate(para.dovizSatis);
      const parite = parseRate(para.parite) || 1;

      if (Number(currentKurTuru) === 0) {
        // Efektif seçili
        if (Number(currentTip) === 0) {
          // ALIŞ -> Efektif Alış Kuru
          if (efAlis > 0) return efAlis;
          if (dvzAlis > 0) return dvzAlis;
          return parite;
        } else {
          // SATIŞ -> Efektif Satış Kuru
          if (efSatis > 0) return efSatis;
          if (dvzSatis > 0) return dvzSatis;
          return parite;
        }
      } else {
        // Döviz seçili
        if (Number(currentTip) === 0) {
          // ALIŞ -> Döviz Alış Kuru
          if (dvzAlis > 0) return dvzAlis;
          if (efAlis > 0) return efAlis;
          return parite;
        } else {
          // SATIŞ -> Döviz Satış Kuru
          if (dvzSatis > 0) return dvzSatis;
          if (efSatis > 0) return efSatis;
          return parite;
        }
      }
    },
    []
  );

  // VERGİ SINIR KONTROLLERİ VE XML/RAPOR HESAPLAMALARI:
  // Fiş kaydedildiği anda merkez bankası kuru fişe, ilgili paranın gişe kuru fiş satırına yazılıyor.
  // Kur türü “Efektif” ve Fiş tipi “Alış” ise anlık merkez bankası ve gişe efektif alış kurları
  // Kur türü “Efektif” ve Fiş tipi “Satış” ise anlık merkez bankası ve gişe efektif satış kurları
  // Kur türü “Döviz” ve Fiş tipi “Alış” ise anlık merkez bankası ve gişe döviz alış kurları
  // Kur türü “Döviz” ve Fiş tipi “Satış” ise anlık merkez bankası ve gişe döviz satış kurları
  const getMerkezUsdKuru = useCallback(
    (curTip: number, curKurTuru: number): number => {
      const mbList = (merkezKurSatirlar && merkezKurSatirlar.length > 0) ? merkezKurSatirlar : kurSatirlar;
      const mbUsdRow = mbList.find((k) => (k.kod || "").toUpperCase().trim() === "USD");
      if (mbUsdRow) {
        if (Number(curKurTuru) === 0) {
          // Efektif
          const r = Number(curTip) === 0
            ? parseRate(mbUsdRow.efektifAlis || mbUsdRow.dovizAlis)
            : parseRate(mbUsdRow.efektifSatis || mbUsdRow.dovizSatis);
          if (r > 0) return r;
        } else {
          // Döviz
          const r = Number(curTip) === 0
            ? parseRate(mbUsdRow.dovizAlis)
            : parseRate(mbUsdRow.dovizSatis);
          if (r > 0) return r;
        }
      }
      const usdP = paraList.find((p) => p.kod?.toUpperCase() === "USD");
      const r = usdP ? resolveCurrencyRate(usdP, curTip, curKurTuru) : 0;
      return r > 0 ? r : 35;
    },
    [merkezKurSatirlar, kurSatirlar, paraList, resolveCurrencyRate]
  );

  const getGiseUsdKuru = useCallback(
    (curTip: number, curKurTuru: number): number => {
      const usdP = paraList.find((p) => p.kod?.toUpperCase() === "USD");
      const r = usdP ? resolveCurrencyRate(usdP, curTip, curKurTuru) : 0;
      return r > 0 ? r : getMerkezUsdKuru(curTip, curKurTuru);
    },
    [paraList, resolveCurrencyRate, getMerkezUsdKuru]
  );

  const handleSearchAndLoadFis = useCallback(
    async (query: string) => {
      const q = query.trim();
      if (!q) return;
      const found = savedFisList.find(
        (f) =>
          (f.seriNo && f.seriNo.toLowerCase() === q.toLowerCase()) ||
          (f.belgeNo && f.belgeNo.toLowerCase() === q.toLowerCase()) ||
          String(f.fisId) === q
      );
      if (found) {
        const idx = savedFisList.findIndex((f) => f.fisId === found.fisId);
        if (idx >= 0) setCurrentIndex(idx);
        await loadFisById(found.fisId);
      } else {
        try {
          const results = await DovizFisService.getFisList({ search: q, limit: 10 });
          if (results && results.length > 0) {
            await loadFisById(results[0].fisId);
          } else {
            setNotification({ type: "warning", message: `"${q}" numaralı fiş bulunamadı.` });
          }
        } catch {
          setNotification({ type: "danger", message: "Fiş aranırken hata oluştu." });
        }
      }
    },
    [savedFisList, loadFisById]
  );

  // Anlık Kur Değişikliklerini Canlı / Otomatik Dinleme ve Tablo Satırlarına Senkronize Etme
  useEffect(() => {
    const unsubscribe = KurService.onKurUpdated((updatedTablo) => {
      if (!updatedTablo || !updatedTablo.satirlar) return;

      const newSatirlar = updatedTablo.satirlar;
      setKurSatirlar((prev) => {
        const mergedKurMap = new Map<string, KurRowItem>();
        prev.forEach((k) => {
          const cCode = (k.kod || "").toUpperCase().trim();
          if (cCode) mergedKurMap.set(cCode, k);
        });
        newSatirlar.forEach((k) => {
          const cCode = (k.kod || "").toUpperCase().trim();
          if (cCode) {
            const existing = mergedKurMap.get(cCode);
            mergedKurMap.set(cCode, {
              ...existing,
              ...k,
              efektifAlis: k.efektifAlis ?? existing?.efektifAlis ?? null,
              efektifSatis: k.efektifSatis ?? existing?.efektifSatis ?? null,
              dovizAlis: k.dovizAlis ?? existing?.dovizAlis ?? null,
              dovizSatis: k.dovizSatis ?? existing?.dovizSatis ?? null,
              parite: k.parite ?? existing?.parite ?? null,
            });
          }
        });
        const kurSatirlari = Array.from(mergedKurMap.values());

        // Para listesini de güncel kurlarla senkronize et
        setParaList((prevParalar) => {
          return prevParalar.map((p) => {
            const cCode = (p.kod || "").toUpperCase().trim();
            const kurMatch = kurSatirlari.find(
              (k) => (k.paraId && Number(k.paraId) === Number(p.id)) || (k.kod || "").toUpperCase().trim() === cCode
            );
            if (!kurMatch) return p;
            return {
              ...p,
              parite: parseRate(kurMatch.parite) || p.parite || 1,
              dovizAlis: parseRate(kurMatch.dovizAlis) || p.dovizAlis,
              dovizSatis: parseRate(kurMatch.dovizSatis) || p.dovizSatis,
              efektifAlis: parseRate(kurMatch.efektifAlis) || p.efektifAlis,
              efektifSatis: parseRate(kurMatch.efektifSatis) || p.efektifSatis,
            };
          });
        });

        // Tablo satırlarındaki döviz kurlarını ve tutarları da güncel kurlara göre güncelle
        if (!isDuzeltmeMode) {
          setLines((prevLines) =>
            prevLines.map((row) => {
              const code = (row.paraKodu || "").toUpperCase().trim();
              if (!code || code === "TL" || code === "TRY" || code === "TRL") return row;
              const kurMatch = kurSatirlari.find(
                (k) =>
                  (row.paraId && Number(k.paraId) === Number(row.paraId)) ||
                  (k.kod || "").toUpperCase().trim() === code ||
                  (row.paraAdi && (k.ad || "").toUpperCase().trim() === (row.paraAdi || "").toUpperCase().trim())
              );
              if (!kurMatch) return row;
              const paraItem: ParaItem = {
                id: kurMatch.paraId || row.paraId,
                kod: code,
                ad: kurMatch.ad || row.paraAdi,
                parite: parseRate(kurMatch.parite) || 1,
                dovizAlis: parseRate(kurMatch.dovizAlis),
                dovizSatis: parseRate(kurMatch.dovizSatis),
                efektifAlis: parseRate(kurMatch.efektifAlis),
                efektifSatis: parseRate(kurMatch.efektifSatis),
              };
              const newRate = resolveCurrencyRate(paraItem, tip, kurTuru);
              if (newRate > 0) {
                const miktarNum = parseMiktar(row.miktar);
                const newTutar = miktarNum > 0 ? formatTutar(parseFloat((miktarNum * newRate).toFixed(2)), tlKurusSayisi) : row.tutar;
                return {
                  ...row,
                  kur: newRate,
                  tutar: newTutar,
                };
              }
              return row;
            })
          );
        }

        return kurSatirlari;
      });
    });

    return () => unsubscribe();
  }, [tip, kurTuru, isDuzeltmeMode, resolveCurrencyRate]);

  // Satırda eksik olan ilk zorunlu kolonu döndürür (eksik yoksa null)
  const getDovizRowMissingCol = useCallback((row?: GridLineItem): "kod" | "adet" | "miktar" | "kur" | null => {
    if (!row) return "kod";
    const hasPara = Boolean(
      row.paraKodu &&
      row.paraKodu.trim() !== "" &&
      (row.paraId || (row.paraAdi && row.paraAdi.trim() !== ""))
    );
    if (!hasPara) return "kod";

    const isPZ = isDovizOrZiynetItem(row.paraKodu, row.paraAdi, row.urunTipi);
    if (isPZ) {
      if (userDovizZiynetGirisSekli === 0) {
        if (!row.adet || parseMiktar(row.adet) <= 0) return "adet";
      } else {
        if (!row.miktar || parseMiktar(row.miktar) <= 0) return "miktar";
      }
    } else {
      if (!row.miktar || parseMiktar(row.miktar) <= 0) return "miktar";
    }

    const isTL = row.paraKodu?.trim().toUpperCase() === "TL" || row.paraKodu?.trim().toUpperCase() === "TRY" || row.paraKodu?.trim().toUpperCase() === "TRL";
    const kurNum = parseKur(row.kur);
    if (!isTL && kurNum <= 0) return "kur";

    return null;
  }, [userDovizZiynetGirisSekli]);

  // Satırın dolu olup olmadığını kontrol eder (Para seçilmiş, aktif miktar/adet > 0 ve kur > 0 olmalıdır; TL için kur aranmaz)
  const isRowFilled = useCallback((row?: GridLineItem): boolean => {
    return getDovizRowMissingCol(row) === null;
  }, [getDovizRowMissingCol]);

  // Satırın tamamen boş olup olmadığını kontrol eder
  const isRowCompletelyEmpty = useCallback((row?: GridLineItem): boolean => {
    if (!row) return true;
    const hasCode = Boolean((row.paraKodu && row.paraKodu.trim() !== "") || row.paraId || (row.paraAdi && row.paraAdi.trim() !== ""));
    const hasMiktar = Boolean(row.miktar !== "" && row.miktar !== null && row.miktar !== undefined && parseMiktar(row.miktar) > 0);
    const hasAdet = Boolean(row.adet !== "" && row.adet !== null && row.adet !== undefined && parseMiktar(row.adet) > 0);
    const hasKur = Boolean(row.kur !== "" && row.kur !== null && row.kur !== undefined && parseKur(row.kur) > 0);
    const hasTutar = Boolean(row.tutar !== "" && row.tutar !== null && row.tutar !== undefined && parseDecimal(row.tutar) > 0);
    return !hasCode && !hasMiktar && !hasAdet && !hasKur && !hasTutar;
  }, []);

  // Boş ve odakta olmayan satırları otomatik temizler (İlk satır daima korunur)
  const cleanupEmptyRows = useCallback((keepActiveIndex?: number | null) => {
    setLines((prev) => {
      if (prev.length <= 1) return prev;
      const filtered = prev.filter((r, idx) => {
        if (idx === 0) return true; // İlk satır daima korunur
        if (keepActiveIndex !== undefined && keepActiveIndex !== null && idx === keepActiveIndex) return true;
        return !isRowCompletelyEmpty(r);
      });
      if (filtered.length === prev.length) return prev;
      const finalLines = filtered.length > 0 ? filtered : [createEmptyRow(1)];
      return finalLines.map((r, i) => ({ ...r, satirNo: i + 1 }));
    });
  }, [isRowCompletelyEmpty]);

  // Dinamik sütun genişliği
  const linesMiktarColWidth = useMemo(() => {
    let maxLen = 6;
    for (const r of lines) {
      const valStr = (r.miktar != null ? String(r.miktar) : "").trim();
      const len = valStr.length;
      if (len > maxLen) {
        maxLen = len;
      }
    }
    return Math.max(120, Math.ceil(maxLen * 9.5 + 24));
  }, [lines]);

  const calculateRowTutar = useCallback((miktar: number | string, kur: number | string, paraKodu?: string): number => {
    const m = parseMiktar(miktar);
    const isTL = (paraKodu || "").toUpperCase().trim() === "TL" || (paraKodu || "").toUpperCase().trim() === "TRY" || (paraKodu || "").toUpperCase().trim() === "TRL";
    if (isTL) return parseFloat(m.toFixed(2));
    const k = parseKur(kur);
    return parseFloat((m * k).toFixed(2));
  }, []);

  const calculateRowValues = useCallback(
    (params: {
      miktar: number | string;
      kur: number | string;
      paraKodu?: string;
      kmvOrani?: number | string;
      bmvOrani?: number | string;
      komisyonOrani?: number | string;
      customTip?: number;
      customKmvMode?: number;
    }) => {
      const currentTip = params.customTip !== undefined ? params.customTip : tip;
      const compDef = companyDefinitionsRef.current || companyDefinitions;
      const kmvMode = params.customKmvMode !== undefined
        ? params.customKmvMode
        : getEffectiveKmvMode(compDef);

      const m = parseMiktar(params.miktar);
      const k = parseKur(params.kur);
      const isTL =
        (params.paraKodu || "").toUpperCase().trim() === "TL" ||
        (params.paraKodu || "").toUpperCase().trim() === "TRY" ||
        (params.paraKodu || "").toUpperCase().trim() === "TRL";

      const brutTutar = m > 0 ? (isTL ? m : parseFloat((m * k).toFixed(2))) : 0;

      let bmvVal = "";
      let kmvVal = "";
      let komVal = "";
      let tutarVal: string = "";
      let kmvOraniVal = params.kmvOrani !== undefined && params.kmvOrani !== null ? String(params.kmvOrani) : "";

      const bmvRate = parseDecimal(params.bmvOrani || "0");
      const kmvRate = parseDecimal(kmvOraniVal || "0");
      const komRate = parseDecimal(params.komisyonOrani || "0");

      if (komRate > 0 && brutTutar > 0) {
        komVal = parseFloat((brutTutar * (komRate / 100)).toFixed(2)).toFixed(2);
      }

      if (bmvRate > 0 && brutTutar > 0) {
        bmvVal = parseFloat((brutTutar * (bmvRate / 100)).toFixed(2)).toFixed(2);
      }

      // KMV Oran Çarpanı: Binde 2 (%0.2) için 0.2 / 100 = 0.002.
      // Eğer oran tam sayı olarak 2 girilmişse (Binde 2), 2 / 1000 = 0.002 olarak değerlendirilir.
      const effectiveKmvFactor = kmvRate >= 1 && kmvRate <= 10 ? (kmvRate / 1000) : (kmvRate / 100);

      const formattedTutar = brutTutar > 0 ? formatTutar(brutTutar, tlKurusSayisi) : "";

      if (kmvMode === 1) {
        // 1 - Uygulanmasın
        tutarVal = formattedTutar;
        kmvVal = "";
      } else if (kmvMode === 2) {
        // 2 - Kura Dahil: Tutar = Miktar * Kur sabit kalır; KMV hücresinde bilgi amaçlı gösterilir (Masraf kutusuna eklenmez)
        tutarVal = formattedTutar;
        if (kmvRate > 0 && brutTutar > 0) {
          const calculatedKmv = parseFloat((brutTutar * effectiveKmvFactor).toFixed(2));
          kmvVal = calculatedKmv > 0 ? calculatedKmv.toFixed(2) : "";
        } else {
          kmvVal = "";
        }
      } else {
        // 3 - Kurdan Hariç: Tutar = Miktar * Kur; KMV Tutarı = Tutar * KMV_Orani / 100
        tutarVal = formattedTutar;
        if (kmvRate > 0 && brutTutar > 0) {
          const calculatedKmv = parseFloat((brutTutar * effectiveKmvFactor).toFixed(2));
          kmvVal = calculatedKmv > 0 ? calculatedKmv.toFixed(2) : "";
        } else {
          kmvVal = "";
        }
      }

      return {
        brutTutar,
        tutar: tutarVal,
        bmv: bmvVal,
        kmvOrani: kmvOraniVal,
        kmv: kmvVal,
        komisyon: komVal,
      };
    },
    [companyDefinitions, tip, tlKurusSayisi]
  );

  const handleAddRow = () => {
    if (isLocked) return;
    const cokluSatirAcik = isCokluSatirIzinli || (isDuzeltmeMode && lines.length > 1);
    if ((!cokluSatirAcik || isArbitrajActive) && lines.length >= 1) {
      if (!cokluSatirAcik && !isArbitrajActive) {
        setNotification({
          type: "warning",
          message: "Fişte çoklu satır girişi kapalıdır. Firma Tanımları > Sistem sekmesinden 'Fişte Çoklu Satır Girişine İzin Ver' seçeneğini açabilirsiniz.",
        });
      }
      focusGelisNedeni();
      return;
    }
    const incompleteIdx = lines.findIndex((r) => getDovizRowMissingCol(r) !== null);
    if (incompleteIdx !== -1) {
      const targetRow = lines[incompleteIdx];
      const missingCol = getDovizRowMissingCol(targetRow) || "kod";
      setInvalidRowIds((prev) => ({ ...prev, [targetRow.id]: true }));
      setActiveRowIndex(incompleteIdx);
      requestAnimationFrame(() => {
        focusCell(incompleteIdx, missingCol, "select");
      });
      return;
    }
    setLines((prev) => [...prev, createEmptyRow(prev.length + 1)]);
    const nextIdx = lines.length;
    setActiveRowIndex(nextIdx);
    requestAnimationFrame(() => {
      focusCell(nextIdx, "kod", "select");
    });
  };

  const handleRemoveLine = (id: string) => {
    if (isLocked) return;
    setLines((prev) => {
      const filtered = prev.filter((r) => r.id !== id);
      return filtered.length > 0
        ? filtered.map((r, i) => ({ ...r, satirNo: i + 1 }))
        : [createEmptyRow(1)];
    });
  };

  const handleDragStart = (e: React.DragEvent<HTMLTableRowElement>, index: number) => {
    if (isLocked) return;
    setDraggedRowIndex(index);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", `${index}`);
  };

  const handleDragOver = (e: React.DragEvent<HTMLTableRowElement>, index: number) => {
    if (isLocked) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverRowIndex !== index) {
      setDragOverRowIndex(index);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLTableRowElement>, targetIndex: number) => {
    if (isLocked) return;
    e.preventDefault();
    if (draggedRowIndex === null || draggedRowIndex === targetIndex) {
      setDraggedRowIndex(null);
      setDragOverRowIndex(null);
      return;
    }

    setLines((prev) => {
      const updated = [...prev];
      const [moved] = updated.splice(draggedRowIndex, 1);
      updated.splice(targetIndex, 0, moved);
      return updated.map((r, i) => ({ ...r, satirNo: i + 1 }));
    });

    setActiveRowIndex(targetIndex);
    setDraggedRowIndex(null);
    setDragOverRowIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedRowIndex(null);
    setDragOverRowIndex(null);
  };

  // Sağ tık menüsü eylemleri (Kalanı Kapat, Satırı Sil & Yeni Satır Ekle)
  useEffect(() => {
    const handleGridKapat = (e: any) => {
      if (isLocked) return;
      const rowId = e.detail?.rowId;
      if (ebHedefRef.current) {
        const targetRow = lines.find((r) => r.id === rowId) || lines[lines.length - 1];
        if (targetRow) {
          const kurVal = parseKur(targetRow.kur);
          const autoM = ebMiktar(lines, targetRow.id, targetRow.paraKodu || "TL", kurVal);
          if (autoM) {
            handleLineFieldChange(targetRow.id, "miktar", autoM);
            setNotification({
              type: "success",
              message: `Kalan tutar (${autoM} ${targetRow.paraKodu || "TL"}) otomatik kapatıldı.`,
            });
          }
        }
      } else {
        setNotification({
          type: "info",
          message: "Döviz fişinde kapatılacak açık bakiye bulunmamaktadır.",
        });
      }
    };
    const handleGridDelete = (e: any) => {
      if (isLocked) return;
      const rowId = e.detail?.rowId;
      if (rowId) {
        handleRemoveLine(rowId);
      }
    };
    const handleGridAdd = () => {
      if (isLocked) return;
      handleAddRow();
    };
    const handleResetNumbers = () => {
      if (!isDuzeltmeMode) return;
      if (isLocked) {
        setNotification({
          type: "warning",
          message: "Kilitli / GİB'e gönderilmiş fişte numaralar sıfırlanamaz.",
        });
        return;
      }
      resetNumbersFlagRef.current = true;
      setSeriNo("");
      setBelgeNo("");
      setLines((prev) => prev.map((r) => ({ ...r, seriNo: "", belgeNo: "", ettn: "" })));
      setSavedArbitrajInfo((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          seriNo: "",
          belgeNo: "",
          result: prev.result
            ? {
                ...prev.result,
                seriNo: "",
                belgeNo: "",
                lines: (prev.result.lines || []).map((s) => ({
                  ...s,
                  seriNo: "",
                  belgeNo: "",
                  ettn: "",
                })),
              }
            : prev.result,
        };
      });
      setNotification({
        type: "info",
        message: "Seri No, Belge No ve GUID (ETTN) sıfırlandı. Kaydettiğinizde yeni numaralar ve yeni GUID atanacaktır.",
      });
    };
    window.addEventListener("erp-grid-row-kapat", handleGridKapat);
    window.addEventListener("erp-grid-row-delete", handleGridDelete);
    window.addEventListener("erp-grid-row-add", handleGridAdd);
    window.addEventListener("erp-doviz-reset-numbers", handleResetNumbers);
    return () => {
      window.removeEventListener("erp-grid-row-kapat", handleGridKapat);
      window.removeEventListener("erp-grid-row-delete", handleGridDelete);
      window.removeEventListener("erp-grid-row-add", handleGridAdd);
      window.removeEventListener("erp-doviz-reset-numbers", handleResetNumbers);
    };
  }, [isLocked, isDuzeltmeMode, handleRemoveLine, handleAddRow, lines]);

  // Bildirimlerin belli süre sonra otomatik kaybolması ve odağın Fiş Tipinde kalması
  useEffect(() => {
    if (notification) {
      const timer = setTimeout(() => {
        setNotification(null);
        focusTipSelect();
      }, 1750);
      return () => clearTimeout(timer);
    }
  }, [notification, focusTipSelect]);

  // e-Banka'dan fiş kesiliyorsa banka tutarı: döviz seçilince miktar boşsa kalan tutardan kurla hesaplanır (satışta BSMV dahil)
  const ebHedefRef = useRef<{ tutarTl: number; paraKodu: string; tutar: number } | null>(null);
  const ebMiktar = (rows: GridLineItem[], rowId: string, paraKodu: string, kur: number): string | null => {
    const h = ebHedefRef.current;
    if (!h || !(kur > 0)) return null;
    const hesapDovizi = h.paraKodu.toUpperCase();
    if (!["TL", "TRY"].includes(hesapDovizi) && paraKodu.toUpperCase() === hesapDovizi) return String(h.tutar);
    const carpan = tip === 1 ? 1.002 : 1;
    const kalan = h.tutarTl - rows.filter((r) => r.id !== rowId).reduce((t, r) => t + parseDecimal(r.tutar) * carpan, 0);
    return kalan > 0 ? (kalan / (kur * carpan)).toFixed(2) : null;
  };

  const tutarEditBaseKurRef = useRef<{ rowId: string; kur: number } | null>(null);
  const [editingTutar, setEditingTutar] = useState<{ rowId: string; value: string } | null>(null);
  const sanitizeRawTutarInput = (val: string): string => {
    let s = String(val ?? "").replace(/[^0-9,]/g, "");
    const firstComma = s.indexOf(",");
    if (firstComma !== -1) {
      s = s.slice(0, firstComma + 1) + s.slice(firstComma + 1).replace(/,/g, "");
    }
    if (s.length > 1 && s.startsWith("0") && !s.startsWith("0,")) {
      s = s.replace(/^0+/, "") || "0";
    }
    return s;
  };

  const handleLineFieldChange = (
    id: string,
    field: keyof GridLineItem,
    value: string,
    snapTutarOnCommit = false
  ) => {
    if (isLocked) return;
    if (field === "bmv" || field === "bmvOrani" || field === "kmv" || field === "kmvOrani") return;
    if (field === "kur" && tutarEditBaseKurRef.current?.rowId === id) {
      tutarEditBaseKurRef.current = null;
    }
    if (field === "miktar" || field === "adet") {
      value = formatMiktar(value);
    } else if (
      field === "kur" ||
      field === "komisyon" ||
      field === "komisyonOrani" ||
      field === "tutar"
    ) {
      value = onlyDecimal(value);
    }

    let roundingNotice: string | null = null;
    if (field === "tutar" && snapTutarOnCommit) {
      const targetRow = lines.find((r) => r.id === id);
      if (targetRow) {
        const tutarNumCheck = parseDecimal(value);
        const mValCheck = parseMiktar(targetRow.miktar) > 0 ? parseMiktar(targetRow.miktar) : parseMiktar(targetRow.adet);
        if (tutarNumCheck > 0 && mValCheck > 0) {
          const { kur: checkedKur, clamped } = hesaplaKurTutardan(tutarNumCheck, mValCheck, kurKurusSayisi);
          const snappedNum = parseFloat((mValCheck * checkedKur).toFixed(tlKurusSayisi));
          const snappedStr = formatTutar(snappedNum, tlKurusSayisi);
          if (clamped === "min") {
            roundingNotice = `Girilen tutar çok küçük olduğu için hesaplanabilecek en düşük kura (${checkedKur.toFixed(kurKurusSayisi)}) ve tutara (${snappedStr}) yuvarlama yapıldı.`;
          } else if (clamped === "max") {
            roundingNotice = `Girilen tutar çok büyük olduğu için hesaplanabilecek en yüksek kura (${checkedKur.toFixed(kurKurusSayisi)}) ve tutara (${snappedStr}) yuvarlama yapıldı.`;
          } else if (Math.abs(snappedNum - tutarNumCheck) >= 0.005) {
            roundingNotice = `Kur basamağına göre en yakın tutara (${snappedStr}) yuvarlama yapıldı.`;
          }
        }
      }
    }

    setLines((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const updated = { ...row, [field]: value };
        if (field === "adet") {
          updated.miktar = value;
        } else if (field === "miktar") {
          updated.adet = value;
        }

        if (field === "paraKodu") {
          const upper = (value || "").toUpperCase().trim();
          const isTL = upper === "TL" || upper === "TRY" || upper === "TRL";
          if (isTL) {
            setNotification({
              message: "Döviz fişinde TL seçilemez. Lütfen döviz veya maden seçiniz.",
              type: "warning",
            });
            updated.paraKodu = "";
            updated.paraId = 0;
            updated.paraAdi = "";
            updated.kur = "";
            return updated;
          }
          const matched = paraList.find((p) => p.kod.toUpperCase() === upper);
          if (matched) {
            updated.paraId = matched.id;
            updated.paraAdi = matched.ad;
            updated.urunTipi = matched.urunTipi;
            updated.hasOrani = matched.hasOrani;
            updated.gramaj = matched.gramaj;
            const autoKur = resolveCurrencyRate(matched, tip, kurTuru);
            if (autoKur > 0) {
              updated.kur = autoKur.toFixed(kurKurusSayisi);
            }
            const em = parseMiktar(updated.miktar) > 0 ? null : ebMiktar(prev, id, matched.kod, parseKur(updated.kur));
            if (em) {
              const formattedEm = formatMiktar(em);
              updated.miktar = formattedEm;
              updated.adet = formattedEm;
            }
          } else if (upper === "") {
            updated.paraId = 0;
            updated.paraAdi = "";
            updated.urunTipi = undefined;
            updated.hasOrani = undefined;
            updated.gramaj = undefined;
          }
        }

        if (field === "tutar") {
          const tutarNum = parseDecimal(value);
          const mVal = parseMiktar(updated.miktar) > 0 ? parseMiktar(updated.miktar) : parseMiktar(updated.adet);
          let snappedTutarStr = value;
          if (tutarNum > 0 && mVal > 0) {
            const { kur: newRate, clamped } = hesaplaKurTutardan(tutarNum, mVal, kurKurusSayisi);
            updated.kur = newRate.toFixed(kurKurusSayisi);
            if (snapTutarOnCommit) {
              const snappedNum = parseFloat((mVal * newRate).toFixed(tlKurusSayisi));
              if (clamped !== null || Math.abs(snappedNum - tutarNum) >= 0.005) {
                snappedTutarStr = formatTutar(snappedNum, tlKurusSayisi);
              }
            }
          } else if (tutarNum === 0 || value === "") {
            updated.kur = "";
          }
          updated.tutar = snappedTutarStr;

          const effectiveMiktarStr = parseMiktar(updated.miktar) > 0 ? updated.miktar : updated.adet;
          const calculated = calculateRowValues({
            miktar: effectiveMiktarStr,
            kur: updated.kur,
            paraKodu: updated.paraKodu,
            kmvOrani: updated.kmvOrani,
            bmvOrani: updated.bmvOrani,
            komisyonOrani: updated.komisyonOrani,
          });
          updated.tutar = snappedTutarStr;
          updated.bmv = calculated.bmv;
          updated.kmv = calculated.kmv;
          updated.kmvOrani = calculated.kmvOrani;
          updated.komisyon = calculated.komisyon;

          return updated;
        }

        const m = (field === "miktar" || field === "adet") ? value : updated.miktar;
        const k = field === "kur" ? value : updated.kur;
        const compDef = companyDefinitionsRef.current || companyDefinitions;
        const kmvMode = getEffectiveKmvMode(compDef);
        const factor = Math.pow(10, tlKurusSayisi);

        if (field === "komisyon") {
          updated.komisyon = value;
          const komVal = parseDecimal(value);
          const brut = calculateRowTutar(m, k, updated.paraKodu);
          if (brut > 0 && komVal > 0) {
            updated.komisyonOrani = parseFloat(((komVal / brut) * 100).toFixed(2)).toString();
          } else if (!value) {
            updated.komisyonOrani = "";
          }
        } else if (field === "komisyonOrani") {
          updated.komisyonOrani = value;
        }

        if (field !== "komisyon") {
          const calculated = calculateRowValues({
            miktar: m,
            kur: k,
            paraKodu: updated.paraKodu,
            kmvOrani: updated.kmvOrani,
            bmvOrani: updated.bmvOrani,
            komisyonOrani: updated.komisyonOrani,
          });
          updated.tutar = calculated.tutar;
          updated.bmv = calculated.bmv;
          updated.kmv = calculated.kmv;
          updated.kmvOrani = calculated.kmvOrani;
          updated.komisyon = calculated.komisyon;
        }

        return updated;
      })
    );
    if (roundingNotice) {
      setNotification({ type: "info", message: roundingNotice });
    }
  };

  const applyStatisticToLines = useCallback((stat: StatisticItem | IstatistikSecimItem | null, currentTip: number = tip) => {
    const compDef = companyDefinitionsRef.current || companyDefinitions;
    const kmvMode = getEffectiveKmvMode(compDef);

    if (!stat) {
      setLines((prev) =>
        prev.map((row) => {
          const calculated = calculateRowValues({
            miktar: row.miktar,
            kur: row.kur,
            paraKodu: row.paraKodu,
            bmvOrani: "",
            kmvOrani: "",
            komisyonOrani: "",
            customTip: currentTip,
          });
          return {
            ...row,
            bmvOrani: "",
            bmv: "",
            kmvOrani: "",
            kmv: "",
            komisyonOrani: "",
            komisyon: "",
            tutar: calculated.tutar,
          };
        })
      );
      return;
    }

    const bmvRate = stat?.bmvOrani !== undefined && stat?.bmvOrani !== null && Number(stat.bmvOrani) > 0
      ? Number(stat.bmvOrani)
      : 0;
    const rawStatKmv = stat?.kmvOrani !== undefined && stat?.kmvOrani !== null && Number(stat.kmvOrani) > 0
      ? Number(stat.kmvOrani)
      : 0;
    const kmvRate = kmvMode !== 1 ? rawStatKmv : 0;
    const komRate = komisyonOraniBul(stat);

    setLines((prev) =>
      prev.map((row) => {
        const calculated = calculateRowValues({
          miktar: row.miktar,
          kur: row.kur,
          paraKodu: row.paraKodu,
          bmvOrani: bmvRate > 0 ? bmvRate.toString() : "",
          kmvOrani: kmvRate > 0 ? kmvRate.toString() : "",
          komisyonOrani: komRate > 0 ? komRate.toString() : "",
          customTip: currentTip,
        });

        return {
          ...row,
          bmvOrani: bmvRate > 0 ? bmvRate.toString() : "",
          bmv: calculated.bmv,
          kmvOrani: kmvRate > 0 ? kmvRate.toString() : "",
          kmv: calculated.kmv,
          komisyonOrani: komRate > 0 ? komRate.toString() : "",
          komisyon: calculated.komisyon,
          tutar: calculated.tutar,
        };
      })
    );
  }, [calculateRowValues, companyDefinitions, tip]);

  const handleSelectCurrency = (rowId: string, para: ParaItem) => {
    if (isLocked) return;
    const isTL = para.kod?.toUpperCase() === "TL" || para.kod?.toUpperCase() === "TRY" || para.kod?.toUpperCase() === "TRL";
    if (isTL) {
      setNotification({
        message: "Döviz fişinde TL seçilemez. Lütfen döviz veya maden seçiniz.",
        type: "warning",
      });
      return;
    }
    const autoKur = resolveCurrencyRate(para, tip, kurTuru);
    const statKod = (istatistikKodu || "").trim();
    const activeStat = statKod ? (selectedStatistic || statisticList.find((s) => (istatistikId && s.id === istatistikId) || (s.kod && s.kod === statKod))) : null;
    const compDef = companyDefinitionsRef.current || companyDefinitions;
    const kmvMode = getEffectiveKmvMode(compDef);

    const defaultBmvRate = activeStat?.bmvOrani !== undefined && activeStat?.bmvOrani !== null && Number(activeStat.bmvOrani) > 0 ? Number(activeStat.bmvOrani) : 0;
    const rawStatKmv = activeStat?.kmvOrani !== undefined && activeStat?.kmvOrani !== null && Number(activeStat.kmvOrani) > 0 ? Number(activeStat.kmvOrani) : 0;
    const defaultKmvRate = kmvMode !== 1 ? rawStatKmv : 0;
    const defaultKomRate = komisyonOraniBul(activeStat);

    setLines((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const m = row.miktar || row.adet || "";
        const k = autoKur > 0 ? autoKur.toFixed(kurKurusSayisi) : "";
        const bmvOrani = defaultBmvRate > 0 ? defaultBmvRate.toString() : "";
        const kmvOrani = defaultKmvRate > 0 ? defaultKmvRate.toString() : "";
        const komOrani = defaultKomRate > 0 ? defaultKomRate.toString() : "";

        const calculated = calculateRowValues({
          miktar: m,
          kur: k,
          paraKodu: para.kod,
          bmvOrani,
          kmvOrani,
          komisyonOrani: komOrani,
        });

        return {
          ...row,
          paraId: para.id,
          paraKodu: para.kod,
          paraAdi: para.ad,
          urunTipi: para.urunTipi,
          hasOrani: para.hasOrani,
          gramaj: para.gramaj,
          adet: row.adet || m,
          miktar: row.miktar || m,
          kur: k,
          tutar: calculated.tutar,
          bmvOrani,
          bmv: calculated.bmv,
          kmvOrani,
          kmv: calculated.kmv,
          komisyonOrani: komOrani,
          komisyon: calculated.komisyon,
        };
      })
    );

    requestAnimationFrame(() => {
      const idx = lines.findIndex((r) => r.id === rowId);
      if (idx >= 0) {
        const miktarEl = document.getElementById(`grid-input-${idx}-miktar`) as HTMLInputElement | null;
        if (miktarEl) {
          miktarEl.focus();
          miktarEl.select();
        }
      }
    });
  };

  const handleSelectIstatistik = (item: IstatistikSecimItem | StatisticItem) => {
    if (isLocked) return;
    const fType = Number(item.fisTipi);
    const isAllowed = tip === 0 ? (fType === 0 || fType === 2) : (fType === 1 || fType === 2);
    if (!isAllowed) {
      const currentTypeText = tip === 0 ? "Alış" : "Satış";
      const allowedText = tip === 0 ? "Alış (0) ve Alış-Satış (2)" : "Satış (1) ve Alış-Satış (2)";
      const foundTypeText = fType === 0 ? "Alış (0)" : fType === 1 ? "Satış (1)" : "Alış-Satış (2)";
      setNotification({
        type: "danger",
        message: `⛔ GEÇERSİZ İSTATİSTİK KODU: "${item.kod}" (${foundTypeText}) kodu ${currentTypeText} fişine uygun değildir! ${currentTypeText} fişinde sadece ${allowedText} istatistik kodları kullanılabilir.`,
      });
      return;
    }
    hasUserSelectedStatRef.current = true;
    hasUserTypedIstatistikRef.current = false;
    hasEditedIstatistikSinceConfirmRef.current = false;
    isOpeningIstatistikModalRef.current = false;
    setIstatistikId(item.id);
    setIstatistikKodu(item.kod);
    setSelectedStatistic(item as any);
    const dizaynTipi = Number(item.fisDizaynTipi ?? (item as any).tip ?? 0);
    setIstatistikFisDizaynTipi(dizaynTipi);
    lastFocusedIstatistikKodRef.current = item.kod;
    applyStatisticToLines(item, tip);
    setShowIstatistikModal(false);
    requestAnimationFrame(() => {
      focusCell(0, "kod");
    });
  };

  const openIstatistikModalWithTerm = useCallback((term: string) => {
    isOpeningIstatistikModalRef.current = true;
    lastModalCallerRef.current = "istatistik";
    setIstatistikSearchTerm(term);
    setShowIstatistikModal(true);
  }, []);

  const handleSelectCustomer = (result: SelectedCustomerResult) => {
    const nextUnvan = result.unvan || DEFAULT_CUSTOMER_NAME;
    setUnvan(nextUnvan);
    const raw = result.raw as any;
    const resolvedKod = result.kod || (raw && (raw.kod || raw.cariKodu)) || "";
    setCariKod(resolvedKod);
    if (result.type === "registered") {
      setCariKartId(result.id);
    } else {
      setCariKartId(null);
    }
    const nextVkn = result.vergiKimlikNo || "";
    if (nextVkn) {
      setVergiKimlikNo(nextVkn);
    }
    if (result.adres) setDetayAdres(result.adres);
    if (result.telefon) setDetayTelefon(result.telefon);
    if (result.eposta || result.eFaturaPostaKutusu) setDetayEposta(result.eFaturaPostaKutusu || result.eposta || "");
    if (result.vergiDairesi) setDetayVergiDairesi(result.vergiDairesi);
    if (result.il) setDetayIl(result.il);
    if (result.ilce) setDetayIlce(result.ilce);

    if (raw) {
      if (raw.cinsiyet) setDetayCinsiyet(String(raw.cinsiyet));
      if (raw.meslekUnvani) setDetayMeslekUnvani(String(raw.meslekUnvani));
      if (raw.calistigiKurum) setDetayCalistigiKurum(String(raw.calistigiKurum));
      if (raw.meslek) setDetayMeslek(String(raw.meslek));
      if (raw.meslekId) {
        setDetayMeslekId(Number(raw.meslekId));
        const matchM = lookupData.meslekList.find((m) => m.id === Number(raw.meslekId));
        if (matchM) setDetayMeslek(matchM.ad);
      }
      if (raw.yetkiliKisi) setDetayYetkiliKisi(raw.yetkiliKisi);
      if (raw.yetkiliKisiId) setDetayYetkiliKisiId(Number(raw.yetkiliKisiId));
      else if (raw.id && result.type === "registered") setDetayYetkiliKisiId(Number(raw.id));

      if (raw.vergiDairesi) setDetayVergiDairesi(raw.vergiDairesi);
      if (raw.eposta) setDetayEposta(raw.eposta);
      if (raw.eFaturaPostaKutusu || raw.eFaturaPosta) setDetayEposta(raw.eFaturaPostaKutusu || raw.eFaturaPosta || raw.eposta || "");
      if (raw.telefon) setDetayTelefon(raw.telefon);
      if (raw.adres) setDetayAdres(raw.adres);
      if (raw.pasaportNo) setDetayPasaportNo(raw.pasaportNo);
      if (raw.kimlikBelgeTuru !== undefined && raw.kimlikBelgeTuru !== null) {
        setDetayKimlikBelgeTuru(Number(raw.kimlikBelgeTuru));
      }
      if (raw.kimlikDegistirmeNedeni) setDetayKimlikDegistirmeNedeni(raw.kimlikDegistirmeNedeni);
      if (raw.kimlikBelgeData) {
        setDetayKimlikBelgeData(raw.kimlikBelgeData);
        setDetayKimlikBelgeMime(raw.kimlikBelgeMime || null);
        setDetayKimlikBelgeDosyaAdi(raw.kimlikBelgeDosyaAdi || null);
      }

      if (raw.ilId) {
        const mIl = lookupData.ilList.find((l) => l.id === Number(raw.ilId));
        // Yalnız il listesindeki kimlik taşınır: hatalı eski cari kaydında IL_ID plaka (34 = TAVAS vergi dairesi) olabilir;
        // ekranda firmanın ili yazarken belgeye o satır gidiyordu.
        if (mIl || !lookupData.ilList.length) setDetayIlId(Number(raw.ilId));
        if (mIl) setDetayIl(mIl.ad);
      }
      if (raw.il) setDetayIl(raw.il);

      const ilceSource = (lookupData.ilceList && lookupData.ilceList.length > 0) ? lookupData.ilceList : DEFAULT_ILCELER;
      if (raw.ilceId) {
        setDetayIlceId(Number(raw.ilceId));
        const mIlce = ilceSource.find((c) => c.id === Number(raw.ilceId));
        if (mIlce) setDetayIlce(mIlce.ad);
      }
      if (raw.ilce) setDetayIlce(raw.ilce);

      if (raw.ulkeId) {
        setDetayUlkeId(Number(raw.ulkeId));
        const mUlke = lookupData.ulkeList.find((u) => u.id === Number(raw.ulkeId));
        if (mUlke) setDetayUlke(mUlke.ad);
      } else if (raw.ulke) {
        setDetayUlke(raw.ulke);
        const mUlke = lookupData.ulkeList.find((u) => u.ad.toLowerCase() === String(raw.ulke).toLowerCase());
        if (mUlke) setDetayUlkeId(mUlke.id);
      } else if (!detayUlke || !detayUlke.trim()) {
        const trUlke = findTurkiyeItem(lookupData.ulkeList);
        setDetayUlke(trUlke?.ad || "Türkiye");
        setDetayUlkeId(trUlke ? trUlke.id : null);
      }

      if (raw.uyrukId) {
        setDetayUyrukId(Number(raw.uyrukId));
        const mUyruk = lookupData.uyrukList.find((u) => u.id === Number(raw.uyrukId));
        if (mUyruk) setDetayUyruk(mUyruk.ad);
      } else if (raw.uyruk) {
        setDetayUyruk(raw.uyruk);
        const mUyruk = lookupData.uyrukList.find((u) => u.ad.toLowerCase() === String(raw.uyruk).toLowerCase());
        if (mUyruk) setDetayUyrukId(mUyruk.id);
      } else if (!detayUyruk || !detayUyruk.trim()) {
        const trUyruk = findTurkiyeItem(lookupData.uyrukList);
        setDetayUyruk(trUyruk?.ad || "Türkiye");
        setDetayUyrukId(trUyruk ? trUyruk.id : null);
      }

      const pkSource = (lookupData.postaKoduList && lookupData.postaKoduList.length > 0) ? lookupData.postaKoduList : DEFAULT_POSTA_KODLARI;
      if (raw.postaKoduId) {
        setDetayPostaKoduId(Number(raw.postaKoduId));
        const mPk = pkSource.find((p) => p.id === Number(raw.postaKoduId));
        if (mPk) setDetayPostaKodu(mPk.kod || mPk.ad);
      }
      if (raw.postaKodu) setDetayPostaKodu(String(raw.postaKodu));
      if (raw.bankaHesabiId) setDetayBankaHesabiId(Number(raw.bankaHesabiId));
    }
    const secilenIlTxt = raw?.il || (raw?.ilId ? lookupData.ilList.find((l) => l.id === Number(raw.ilId))?.ad : "") || result.il || "";
    const secilenIlceTxt = raw?.ilce || (raw?.ilceId ? ((lookupData.ilceList?.length ? lookupData.ilceList : DEFAULT_ILCELER).find((c) => c.id === Number(raw.ilceId))?.ad) : "") || result.ilce || "";
    const secilenAdresTxt = raw?.adres || result.adres || "";
    syncTekIlIlceAdres(secilenIlTxt, secilenIlceTxt, secilenAdresTxt);

    // Eğer VKN varsa ve adres/detay eksikse arka planda GİB & adres sorgula
    const cleanVknForCheck = (result.vergiKimlikNo || (raw && raw.vergiKimlikNo) || "").replace(/\D/g, "");
    if (cleanVknForCheck.length === 10 || cleanVknForCheck.length === 11) {
      ebelgeService.mukellefSorgula(cleanVknForCheck).then((mRes) => {
        if (mRes && mRes.mukellefMi) {
          const firstUser = mRes.kullanicilar?.[0];
          if (firstUser?.Alias) {
            setDetayEposta((prev) => prev || firstUser.Alias);
          }
        }
      }).catch(() => { });

      if (!result.adres && (!raw || !raw.adres)) {
        ebelgeService.aliciAdresleri(cleanVknForCheck).then((adrRes) => {
          if (Array.isArray(adrRes) && adrRes.length > 0) {
            const first = adrRes[0];
            const comb = [first.adres, first.ilce, first.il].filter(Boolean).join(" ");
            if (comb) setDetayAdres((prev) => prev || comb);
            if (first.telefon) setDetayTelefon((prev) => prev || first.telefon);
            if (first.vergiDairesi) setDetayVergiDairesi((prev) => prev || first.vergiDairesi);
            if (first.il) setDetayIl((prev) => prev || first.il);
            if (first.ilce) setDetayIlce((prev) => prev || first.ilce);
          }
        }).catch(() => { });
      }
    }

    setShowCariModal(false);

    // Müşteri seçildiğinde otomatik MASAK yaptırım / dondurulanlar kontrolü (Fiş Dizayn Tipi = 1 ise çalışmaz)
    const activeStat = selectedStatistic || statisticList.find((s) => (istatistikId && s.id === istatistikId) || (s.kod && s.kod === istatistikKodu));
    const isGayriResmi = (istatistikFisDizaynTipi === 1) || (activeStat && Number(activeStat.fisDizaynTipi) === 1);

    const selectedCustomerName = (result.unvan || "").trim();
    const selectedCustomerVkn = (result.vergiKimlikNo || (raw && raw.vergiKimlikNo) || "").trim();
    const hasValidName = Boolean(selectedCustomerName && !selectedCustomerName.toLocaleUpperCase("tr-TR").includes("BEYAN"));
    const cleanSelectedVkn = selectedCustomerVkn.replace(/\D/g, "");
    const hasValidVkn = cleanSelectedVkn.length >= 10;
    // "MASAK uyarısı versin" işaretsizse müşteri seçilirken otomatik sorgu / uyarı açılmaz; kayıttaki kontrol sürer
    if ((isMasakKontroluVar || hasValidVkn) && kYetkiRef.current.masakUyarisi && !isGayriResmi && (hasValidName || hasValidVkn)) {
      handleSearchMasak(hasValidName ? selectedCustomerName : "", selectedCustomerVkn || undefined);
    } else {
      setMasakResult({ matches: [], searched: false });
    }

    if (isMasakLimitExceeded || (!isGayriResmi && hasValidVkn)) {
      setShowMasakCustomerWarningModal(true);
    }
  };

  const isAnonymousCustomerName = (val?: string | null): boolean => {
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

  const findMatchingCustomers = (
    field: "kod" | "unvan" | "vkn",
    query: string
  ): { cariler: CariKartItem[]; kayitsizlar: KayitsizMusteriItem[]; totalCount: number } => {
    const q = query.toLowerCase().trim();
    if (!q) return { cariler: [], kayitsizlar: [], totalCount: 0 };

    const matchedCariler = cariList.filter((c) => {
      if (field === "kod") {
        return (c.kod || "").toLowerCase().includes(q);
      }
      if (field === "unvan") {
        return (c.ad || (c as any).unvan || "").toLowerCase().includes(q);
      }
      if (field === "vkn") {
        return (c.vergiKimlikNo || "").toLowerCase().includes(q);
      }
      return false;
    });

    const matchedKayitsizlar = kayitsizMusteriList.filter((k) => {
      if (field === "kod") return false;
      if (field === "unvan") {
        return (k.ad || k.unvan || "").toLowerCase().includes(q);
      }
      if (field === "vkn") {
        return (k.vergiKimlikNo || "").toLowerCase().includes(q);
      }
      return false;
    });

    return {
      cariler: matchedCariler,
      kayitsizlar: matchedKayitsizlar,
      totalCount: matchedCariler.length + matchedKayitsizlar.length,
    };
  };

  const findMatchingStatistics = useCallback(
    (query: string) => {
      const q = query.toLowerCase().trim();
      if (!q) return { matches: [] as StatisticItem[], totalCount: 0 };

      // Bu fiş tipine uygun olanlar (Alış: 0 ve 2, Satış: 1 ve 2):
      const allowed = statisticList.filter((s) => {
        const fType = Number(s.fisTipi);
        return tip === 0 ? (fType === 0 || fType === 2) : (fType === 1 || fType === 2);
      });

      // 1. Tam kod veya ID eşleşmesi:
      const exact = allowed.filter(
        (s) => (s.kod || "").trim().toLowerCase() === q || String(s.id) === q
      );
      if (exact.length === 1) {
        return { matches: exact, totalCount: 1 };
      }

      // 2. Kısmi kod veya ad / açıklama eşleşmesi:
      const partial = allowed.filter((s) => {
        const kod = (s.kod || "").toLowerCase();
        const ad = ((s as any).ad || (s as any).AD || s.aciklama || "").toLowerCase();
        const aciklama = (s.aciklama || "").toLowerCase();
        return kod.includes(q) || ad.includes(q) || aciklama.includes(q) || String(s.id) === q;
      });

      return { matches: partial, totalCount: partial.length };
    },
    [statisticList, tip]
  );

  /**
   * GİB sorgusu (docs/GIB_BUTON_IL_ILCE_YOL_HARITASI.md): e-Fatura listesinde de yoksa ad; boşsa vergi dairesi,
   * il, ilçe (liste kayıtlarıyla) dolar. Ref'te durur ki handleVknLookup güncel liste ve değerleri görsün.
   */
  const gibdenDoldurRef = useRef<(no: string) => Promise<void>>(async () => {});
  gibdenDoldurRef.current = async (no: string) => {
    if (!uzakSorguYapilir(no)) {
      setNotification({ type: "warning", message: `${no} numarasının kontrol hanesi tutmuyor; GİB'e sorulmadı.` });
      return;
    }
    try {
      const s = await gibService.vknSorgu(no);
      if (vergiKimlikNoRef.current.replace(/\D/g, "") !== no) return;
      const ad = gibAdi(s);
      if (s.sonuc !== "BULUNDU" || !ad) {
        setNotification({ type: "warning", message: `${no} numarası GİB'de kayıtlı değil. Numarayı kontrol edin.` });
        return;
      }
      setUnvan(ad);
      lastFocusedUnvanRef.current = ad;
      // Bu adım yalnız kayıtlı cari / e-Fatura listesinde bulunamayınca çalışır (adres vb. az önce temizlendi):
      // önceki müşteriden kalan vergi dairesi / il / ilçe GİB'inkiyle değişir, GİB'de olmayan alan boşalır
      const tr = (x: string) => x.toLocaleUpperCase("tr-TR").trim();
      const vd = (s.vergiDairesi || "").trim();
      setDetayVergiDairesi(vd);
      setDetayVergiDairesiId(vd ? vergiDairesiBul(vd, lookupData.vergiDairesiList)?.id ?? null : null);
      const gIl = (s.il || "").trim();
      const ilKaydi = gIl ? lookupData.ilList.find((x) => tr(x.ad) === tr(gIl)) : undefined;
      setDetayIl(gIl);
      setDetayIlId(ilKaydi?.id ?? null);
      const gIlce = (s.ilce || "").trim();
      const adaylar = gIlce ? lookupData.ilceList.filter((x) => tr(x.ad) === tr(gIlce)) : [];
      const ildeki = adaylar.filter((x) => ilKaydi && x.ustId === ilKaydi.id);
      setDetayIlce(gIlce);
      setDetayIlceId((ildeki.length === 1 ? ildeki[0] : adaylar.length === 1 ? adaylar[0] : undefined)?.id ?? null);
      syncTekIlIlceAdres(gIl, gIlce, "");
      setNotification({
        type: s.ilIlceUyari ? "warning" : "success",
        message: `Müşteri adı GİB'den alındı: ${ad}${s.ilIlceUyari ? ` · ${s.ilIlceUyari}` : ""}`,
      });
    } catch (err: any) {
      if (vergiKimlikNoRef.current.replace(/\D/g, "") !== no) return;
      setNotification({ type: "warning", message: err?.message || "GİB sorgusu yapılamadı." });
    }
  };
  const vergiKimlikNoRef = useRef(vergiKimlikNo);
  vergiKimlikNoRef.current = vergiKimlikNo;
  const [gibSorgulaniyor, setGibSorgulaniyor] = useState(false);

  // TC / VKN: sorgu yalnız GİB düğmesiyle; yerel cari → kayıtsız müşteri → e-Fatura listesi → GİB
  const handleVknLookup = useCallback(async (inputVal: string, isEnterOrBlur = false) => {
    const cleanVal = (inputVal || "").replace(/\D/g, "").slice(0, 11);
    if (!cleanVal) {
      setVergiKimlikNo("");
      setCariKod("");
      setUnvan(DEFAULT_CUSTOMER_NAME);
      setCariKartId(null);
      lastFocusedCariKodRef.current = "";
      lastFocusedUnvanRef.current = "";
      lastFocusedVknRef.current = "";
      setDetayAdres("");
      setDetayTelefon("");
      setDetayEposta("");
      setDetayBabaAdi("");
      setDetayAnneAdi("");
      return;
    }

    // 1. 10 veya 11 hane ise Birebir Eşleşme Kontrolü
    if (cleanVal.length === 10 || cleanVal.length === 11) {
      const exactCari = cariList.find((c) => (c.vergiKimlikNo || "").replace(/\D/g, "") === cleanVal);
      if (exactCari) {
        handleSelectCustomer({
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

      const exactKayitsiz = kayitsizMusteriList.find((k) => (k.vergiKimlikNo || "").replace(/\D/g, "") === cleanVal);
      if (exactKayitsiz) {
        handleSelectCustomer({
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

      // GİB / GİP Mukellef Sorgulama (10 veya 11 hane ise)
      try {
        const res = await ebelgeService.mukellefSorgula(cleanVal);
        if (res && res.mukellefMi && res.kullanicilar && res.kullanicilar.length > 0) {
          const title = (res.kullanicilar[0].Title || "").trim();
          if (title) {
            setUnvan(title);
            setCariKod("");
            setCariKartId(null);
            lastFocusedCariKodRef.current = "";
            lastFocusedUnvanRef.current = title;
            lastFocusedVknRef.current = cleanVal;
            if (res.kullanicilar[0].Alias) {
              setDetayEposta(res.kullanicilar[0].Alias);
            }
            try {
              const adrRes = await ebelgeService.aliciAdresleri(cleanVal);
              if (Array.isArray(adrRes) && adrRes.length > 0) {
                const first = adrRes[0];
                const comb = [first.adres, first.ilce, first.il].filter(Boolean).join(" ");
                if (comb) setDetayAdres(comb);
                if (first.telefon) setDetayTelefon(first.telefon);
              }
            } catch { }
            return;
          }
        }
      } catch { }

      // Hem DB'de hem GİP'te yoksa
      setCariKod("");
      setUnvan(DEFAULT_CUSTOMER_NAME);
      setCariKartId(null);
      lastFocusedCariKodRef.current = "";
      lastFocusedUnvanRef.current = "";
      lastFocusedVknRef.current = cleanVal;
      setDetayAdres("");
      setDetayTelefon("");
      setDetayEposta("");
      // GİB'den ad, vergi dairesi, il, ilçe (docs/GIB_BUTON_IL_ILCE_YOL_HARITASI.md)
      await gibdenDoldurRef.current(cleanVal);
      return;
    }

    // 2. 10 haneden kısa ise ve Enter / Blur yapılmışsa arama modalı aç
    if (isEnterOrBlur && cleanVal.length >= 2) {
      const { cariler, kayitsizlar, totalCount } = findMatchingCustomers("vkn", cleanVal);
      if (totalCount === 1) {
        if (cariler.length === 1) {
          const single = cariler[0];
          handleSelectCustomer({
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
        } else if (kayitsizlar.length === 1) {
          const singleK = kayitsizlar[0];
          handleSelectCustomer({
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
        setCariSearchTerm(cleanVal);
        setCariSearchField("vkn");
        setShowCariModal(true);
        return;
      }
    }

    // Kullanıcı yazmaya / silmeye devam ediyor (10 haneden az), arama yapmadan eski cariyi temizle
    setCariKod("");
    setUnvan(DEFAULT_CUSTOMER_NAME);
    setCariKartId(null);
    lastFocusedCariKodRef.current = "";
    lastFocusedUnvanRef.current = "";
  }, [cariList, kayitsizMusteriList, findMatchingCustomers, handleSelectCustomer]);

  // Cari Kodu Girişi / Değişiminde Otomatik Eşleşme veya Sıfırlama
  const handleCariKodLookup = useCallback((inputVal: string) => {
    const val = (inputVal || "").trim();
    if (!val) {
      setCariKod("");
      setUnvan(DEFAULT_CUSTOMER_NAME);
      setCariKartId(null);
      lastFocusedCariKodRef.current = "";
      return;
    }
    const { cariler, totalCount } = findMatchingCustomers("kod", val);
    if (totalCount === 1 && cariler.length === 1) {
      const single = cariler[0];
      handleSelectCustomer({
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
    } else if (totalCount === 0) {
      // Bulunamadıysa cari kodunu sıfırla / eski cariyi temizle
      setCariKod("");
      setUnvan(DEFAULT_CUSTOMER_NAME);
      setCariKartId(null);
      lastFocusedCariKodRef.current = "";
    }
  }, [findMatchingCustomers, handleSelectCustomer]);

  const handleSelectFromKurListesi = (para: ParaItem) => {
    if (isLocked) return;
    setShowKurListesiModal(false);

    let targetIdx = activeRowIndex >= 0 && activeRowIndex < lines.length ? activeRowIndex : 0;
    const currentRow = lines[targetIdx];
    const isCurrentEmpty =
      !currentRow ||
      (!currentRow.paraId &&
        (!currentRow.paraKodu || currentRow.paraKodu.trim() === "") &&
        (!currentRow.miktar || currentRow.miktar === ""));

    let rowIdToUse = currentRow?.id;
    if (!isCurrentEmpty) {
      const emptyRow = lines.find(
        (r) =>
          !r.paraId &&
          (!r.paraKodu || r.paraKodu.trim() === "") &&
          (!r.miktar || r.miktar === "")
      );
      if (emptyRow) {
        rowIdToUse = emptyRow.id;
        targetIdx = lines.findIndex((r) => r.id === emptyRow.id);
      } else if ((!isCokluSatirIzinli || isArbitrajActive) && lines.length >= 1) {
        rowIdToUse = lines[0].id;
        targetIdx = 0;
      } else {
        const newRow = createEmptyRow(lines.length + 1);
        setLines((prev) => [...prev, newRow]);
        rowIdToUse = newRow.id;
        targetIdx = lines.length;
      }
    }

    setActiveRowIndex(targetIdx);
    if (rowIdToUse) {
      handleSelectCurrency(rowIdToUse, para);
    }
  };

  const handleOpenTlHesabi = useCallback(() => {
    if (isLocked) return;
    const activeEl = document.activeElement as HTMLElement | null;
    const gridMatch = activeEl?.id ? activeEl.id.match(/^grid-input-(\d+)-(\w+)$/) : null;

    if (gridMatch) {
      // Kullanıcı herhangi bir grid satırına odaklıyken F6'ya bastı:
      // Doluysa mevcut satırı günceller, boş yeni satırsa o satıra ekler.
      const rowIdx = parseInt(gridMatch[1], 10);
      if (rowIdx >= 0 && rowIdx < lines.length) {
        tlHesabiTargetRowRef.current = rowIdx;
        setActiveRowIndex(rowIdx);
      } else {
        tlHesabiTargetRowRef.current = "new";
      }
    } else {
      // Grid dışından F6'ya basıldı: boş satır varsa onu doldur, yoksa yeni satır aç
      const emptyIdx = lines.findIndex((r) => {
        const hasCode = Boolean(r?.paraKodu && r.paraKodu.trim() !== "");
        const hasMiktar = Boolean(r?.miktar && String(r.miktar).trim() !== "" && String(r.miktar).trim() !== "0");
        return !hasCode && !hasMiktar;
      });

      if (emptyIdx >= 0) {
        tlHesabiTargetRowRef.current = emptyIdx;
        setActiveRowIndex(emptyIdx);
      } else {
        tlHesabiTargetRowRef.current = "new";
      }
    }

    setShowTlHesabiModal(true);
  }, [isLocked, lines]);

  const handleApplyTlHesabi = (data: {
    para: ParaItem;
    miktar: number;
    kur: number;
    tutar: number;
  }) => {
    if (isLocked) return;
    setShowTlHesabiModal(false);

    const targetMode = tlHesabiTargetRowRef.current;
    let targetIdx: number;

    const statKod = (istatistikKodu || "").trim();
    const activeStat = statKod ? (selectedStatistic || statisticList.find((s) => (istatistikId && s.id === istatistikId) || (s.kod && s.kod === statKod))) : null;
    const compDef = companyDefinitionsRef.current || companyDefinitions;
    const kmvMode = getEffectiveKmvMode(compDef);

    const bmvRate = activeStat?.bmvOrani !== undefined && activeStat?.bmvOrani !== null && Number(activeStat.bmvOrani) > 0 ? Number(activeStat.bmvOrani) : 0;
    const kmvRate = (kmvMode !== 1 && activeStat?.kmvOrani !== undefined && activeStat?.kmvOrani !== null && Number(activeStat.kmvOrani) > 0) ? Number(activeStat.kmvOrani) : 0;
    const komRate = komisyonOraniBul(activeStat);

    const bmvOrani = bmvRate > 0 ? bmvRate.toString() : "";
    const kmvOrani = kmvRate > 0 ? kmvRate.toString() : "";
    const komOrani = komRate > 0 ? komRate.toString() : "";

    const calculated = calculateRowValues({
      miktar: data.miktar,
      kur: data.kur,
      paraKodu: data.para.kod,
      bmvOrani,
      kmvOrani,
      komisyonOrani: komOrani,
    });

    const firstEmptyRowIdx = lines.findIndex((r) => {
      const hasCode = Boolean(r.paraKodu && r.paraKodu.trim() !== "");
      const hasMiktar = Boolean(r.miktar && String(r.miktar).trim() !== "" && String(r.miktar).trim() !== "0");
      return !hasCode && !hasMiktar;
    });

    const formattedMiktarVal = formatMiktar(data.miktar);
    const applyValuesToRow = (r: GridLineItem): GridLineItem => ({
      ...r,
      paraId: data.para.id,
      paraKodu: data.para.kod,
      paraAdi: data.para.ad,
      urunTipi: data.para.urunTipi ?? r.urunTipi,
      adet: formattedMiktarVal,
      miktar: formattedMiktarVal,
      kur: data.kur.toFixed(kurKurusSayisi),
      tutar: calculated.tutar,
      bmvOrani,
      bmv: calculated.bmv,
      kmvOrani: calculated.kmvOrani,
      kmv: calculated.kmv,
      komisyonOrani: komOrani,
      komisyon: calculated.komisyon,
    });

    const cokluSatirAcik = isCokluSatirIzinli || (isDuzeltmeMode && lines.length > 1);

    if (typeof targetMode === "number" && targetMode >= 0 && targetMode < lines.length) {
      // Odaklanılan satırı (doluysa doğrudan günceller, yeni boş satırsa doldurur)
      targetIdx = targetMode;
      setLines((prev) => prev.map((r, i) => (i === targetIdx ? applyValuesToRow(r) : r)));
    } else if (firstEmptyRowIdx >= 0) {
      // Tabloda boş satır varsa o boş satırı doldur
      targetIdx = firstEmptyRowIdx;
      setLines((prev) => prev.map((r, i) => (i === targetIdx ? applyValuesToRow(r) : r)));
    } else if ((!cokluSatirAcik || isArbitrajActive) && lines.length >= 1) {
      targetIdx = 0;
      setLines((prev) => prev.map((r, i) => (i === 0 ? applyValuesToRow(r) : r)));
    } else {
      const newRow: GridLineItem = applyValuesToRow(createEmptyRow(lines.length + 1));
      setLines((prev) => [...prev, newRow]);
      targetIdx = lines.length;
    }

    setActiveRowIndex(targetIdx);
    const isAppliedPZ = isDovizOrZiynetItem(data.para.kod, data.para.ad, data.para.urunTipi);
    const targetQtyField = isAppliedPZ && userDovizZiynetGirisSekli === 0 ? "adet" : "miktar";
    requestAnimationFrame(() => {
      const qtyEl = (document.getElementById(`grid-input-${targetIdx}-${targetQtyField}`) ||
        document.getElementById(`grid-input-${targetIdx}-miktar`)) as HTMLInputElement | null;
      if (qtyEl) {
        qtyEl.focus();
        qtyEl.select();
      }
    });
  };

  // Calculations for summary boxes
  const totalTutar = useMemo(() => {
    return lines.reduce((acc, row) => {
      const t = parseDecimal(row.tutar);
      return acc + t;
    }, 0);
  }, [lines]);

  const calculatedBsmv = useMemo(() => {
    return lines.reduce((acc, row) => {
      const b = parseDecimal(row.bmv);
      return acc + b;
    }, 0);
  }, [lines]);

  const totalKmv = useMemo(() => {
    return lines.reduce((acc, row) => {
      const k = parseDecimal(row.kmv);
      return acc + k;
    }, 0);
  }, [lines]);

  const totalKomisyon = useMemo(() => {
    return lines.reduce((acc, row) => {
      const k = parseDecimal(row.komisyon);
      return acc + k;
    }, 0);
  }, [lines]);

  // Toplam Masraf:
  // 1 - Uygulanmasın: Toplam Masraf = Komisyon + BMV (KMV = 0)
  // 2 - Kura Dahil: Toplam Masraf = Komisyon + BMV (KMV kura dahil olduğu için masraf kutusuna eklenmez)
  // 3 - Kurdan Hariç: Toplam Masraf = Komisyon + BMV + KMV
  const totalMasraf = useMemo(() => {
    const compDef = companyDefinitionsRef.current || companyDefinitions;
    const kmvMode = getEffectiveKmvMode(compDef);
    const effectiveKmv = kmvMode === 3 ? totalKmv : 0;
    return parseFloat((calculatedBsmv + effectiveKmv + totalKomisyon).toFixed(2));
  }, [calculatedBsmv, totalKmv, totalKomisyon, companyDefinitions]);

  // Son Toplam:
  // ALIŞ fişinde (tip === 0): Ödenecek TL = Toplam Tutar - Toplam Masraf
  // SATIŞ fişinde (tip === 1): Alınacak TL = Toplam Tutar + Toplam Masraf
  const sonToplam = useMemo(() => {
    if (tip === 1) {
      return parseFloat((totalTutar + totalMasraf).toFixed(2));
    } else {
      return parseFloat((totalTutar - totalMasraf).toFixed(2));
    }
  }, [totalTutar, totalMasraf, tip]);

  // Firma Tanımlarındaki Limit sekmesinden dinamik MASAK Sınır Kontrolü (Önce TL Fiş Bazında, Sonra USD Satır Bazında)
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
      type: null as null | "altin" | "doviz" | "tl" | "kimlik",
      limitLabel: `TL: ${tlLimit.toLocaleString("tr-TR")} ₺ | Döviz: ${dovizLimit.toLocaleString("tr-TR")} ${limitParaKodu} | Altın: ${altinLimit.toLocaleString("tr-TR")} ${altinParaKodu}`,
      limitTitle: "MASAK Yasal Bildirim Sınırı Uyarısı",
    };

    const cleanVkn = (vergiKimlikNo || "").replace(/\D/g, "");
    const hasTcVkn = cleanVkn.length >= 10;
    const activeStatForMasak = (istatistikKodu || "").trim()
      ? (selectedStatistic || statisticList.find((s) => (istatistikId && s.id === istatistikId) || (s.kod && s.kod === (istatistikKodu || "").trim())))
      : null;
    const rawDizaynForMasak = activeStatForMasak?.fisDizaynTipi ?? (activeStatForMasak as any)?.FIS_DIZAYN_TIPI ?? (activeStatForMasak as any)?.fis_dizayn_tipi ?? istatistikFisDizaynTipi;
    const isGayriResmiFis = rawDizaynForMasak !== undefined && rawDizaynForMasak !== null && String(rawDizaynForMasak).trim() !== "" && Number(rawDizaynForMasak) === 1;

    if (!isMasakKontroluVar) {
      if (hasTcVkn && !isGayriResmiFis) {
        return {
          isExceeded: true,
          type: "kimlik" as const,
          limitLabel: "TC / VKN Beyanı (Tutar Bağımsız MASAK Sınırı)",
          limitTitle: "MASAK Kimlik / VKN Bildirim Sınırı Uyarısı",
        };
      }
      return fallback;
    }

    const effectiveMerkezUsdKuru = getMerkezUsdKuru(tip, kurTuru);

    // 1) ÖNCE TL LİMİT KONTROLÜ (Fiş bazında kontrol yapılıyor, fiş toplam tutarı + arbitraj toplam tutarı esas alınır)
    const rawArb = (savedArbitrajInfo?.result?.allLines && savedArbitrajInfo.result.allLines.length > 0)
      ? savedArbitrajInfo.result.allLines
      : (savedArbitrajInfo?.result?.lines || []);
    const arbitrajEkTutar = rawArb.length > 0
      ? rawArb.reduce((acc: number, a: any) => acc + (Number(a.tutar) || (parseMiktar(a.miktar) * parseKur(a.kur)) || 0), 0)
      : (Number(savedArbitrajInfo?.result?.toplamTl) || 0);
    const effectiveFisToplamTl = Math.max(Math.abs(sonToplam), Math.abs(totalTutar)) + arbitrajEkTutar;

    if (effectiveFisToplamTl >= tlLimit) {
      return {
        isExceeded: true,
        type: "tl" as const,
        limitLabel: `TL Vergi Sınırını (${tlLimit.toLocaleString("tr-TR")} ₺ / Fiş Toplamı: ${Math.round(effectiveFisToplamTl).toLocaleString("tr-TR")} ₺)`,
        limitTitle: "MASAK TL Bildirim Sınırı Uyarısı",
      };
    }

    // 2) USD LİMİT KONTROLÜ (Satır bazında kontrol yapılıyor)
    const validLines = lines.filter((l) => {
      const m = parseMiktar(l.miktar);
      return (l.paraId || (l.paraKodu && l.paraKodu.trim() !== "")) && m > 0;
    });

    const isGoldItem = (paraId?: number, kod?: string, ad?: string, uTipi?: number) => {
      const upperKod = (kod || "").toUpperCase().trim();
      const upperAd = (ad || "").toUpperCase().trim();
      if (["USD", "EUR", "GBP", "CHF", "CAD", "AUD", "JPY", "SAR", "AED", "RUB", "KWD", "$", "€", "£"].includes(upperKod)) {
        return false;
      }
      if (isTlItem(kod)) return false;
      if (altinParaId && paraId && Number(paraId) === Number(altinParaId)) return true;
      if (uTipi === 1 || uTipi === 2 || uTipi === 3) return true;
      const matched = paraList.find((x) => (paraId && Number(x.id) === Number(paraId)) || (x.kod && kod && x.kod.toUpperCase().trim() === upperKod));
      if (matched && (matched.urunTipi === 1 || matched.urunTipi === 2 || matched.urunTipi === 3)) return true;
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

    for (const l of validLines) {
      const m = parseMiktar(l.miktar);
      const k = parseKur(l.kur);
      const kod = (l.paraKodu || "").trim().toUpperCase();
      const ad = (l.paraAdi || "").trim();
      const paraId = l.paraId;
      const satirTutar = parseDecimal(l.tutar) > 0 ? parseDecimal(l.tutar) : (m * k);

      if (isGoldItem(paraId, kod, ad, l.urunTipi)) {
        // Altın işlemlerinde: USD karşılık = satır tutarı / merkez bankası USD kuru
        const lineUsdEquivalent = effectiveMerkezUsdKuru > 0 ? (satirTutar / effectiveMerkezUsdKuru) : 0;
        if (lineUsdEquivalent >= altinLimit) {
          return {
            isExceeded: true,
            type: "altin" as const,
            limitLabel: `Altın Vergi Sınırını (${altinLimit.toLocaleString("tr-TR")} USD / Karşılık: $${Math.round(lineUsdEquivalent).toLocaleString("tr-TR")})`,
            limitTitle: "MASAK Altın Bildirim Sınırı Uyarısı",
          };
        }
      } else if (!isTlItem(kod)) {
        // Döviz satırı
        // Döviz işlemlerinde: Satırda USD varsa satırdaki miktar; satırda USD dışı döviz varsa USD karşılık = Miktar * gişe kuru / merkez bankası USD kuru
        let lineUsdEquivalent = 0;
        if (kod === "USD" || kod === "$" || (limitParaKodu === "USD" && (kod.includes("DOLAR") || ad.toUpperCase().includes("DOLAR")))) {
          lineUsdEquivalent = m;
        } else {
          const giseKuru = k > 0 ? k : ((l as any).giseKuru ? parseDecimal((l as any).giseKuru) : 1);
          lineUsdEquivalent = effectiveMerkezUsdKuru > 0 ? (m * giseKuru) / effectiveMerkezUsdKuru : m;
        }

        if (lineUsdEquivalent >= dovizLimit) {
          return {
            isExceeded: true,
            type: "doviz" as const,
            limitLabel: `Döviz Vergi Sınırını (${dovizLimit.toLocaleString("tr-TR")} USD / Karşılık: $${Math.round(lineUsdEquivalent).toLocaleString("tr-TR")})`,
            limitTitle: "MASAK Döviz Bildirim Sınırı Uyarısı",
          };
        }
      }
    }

    // 3) TC / VKN girilmişse tutara bakmaksızın MASAK sınırı devreye girer
    if (hasTcVkn) {
      return {
        isExceeded: true,
        type: "kimlik" as const,
        limitLabel: "TC / VKN Beyanı (Tutar Bağımsız MASAK Sınırı)",
        limitTitle: "MASAK Kimlik / VKN Bildirim Sınırı Uyarısı",
      };
    }

    return fallback;
  }, [
    isMasakKontroluVar,
    sonToplam,
    totalTutar,
    savedArbitrajInfo,
    lines,
    paraList,
    tip,
    kurTuru,
    companyDefinitions,
    getMerkezUsdKuru,
    vergiKimlikNo,
    istatistikKodu,
    istatistikId,
    selectedStatistic,
    statisticList,
    istatistikFisDizaynTipi,
  ]);

  const isMasakLimitExceeded = masakStatus.isExceeded;
  const masakLimitLabel = masakStatus.limitLabel;
  const masakLimitTitle = masakStatus.limitTitle;

  // MASAK Malvarlığı Dondurulanlar Bloke Durumu (İsim benzerliği + farklı TC durumunda "Yine de Devam Et" onayı varsa blok kalkar)
  const effectiveMasakQueriedId = (masakResult.queriedId || vergiKimlikNo || "").trim();
  const currentMasakOverrideKey = `${(masakResult.queriedName || unvan || "").trim().toLowerCase()}|${effectiveMasakQueriedId.toLowerCase()}`;
  const canContinueMasak = masakYineDeDevamEdilebilirMi(masakResult.matches, effectiveMasakQueriedId);
  const isMasakOverridden = Boolean(canContinueMasak && masakOverrideKey && masakOverrideKey === currentMasakOverrideKey);
  const isMasakBlocked = Boolean(
    (isMasakKontroluVar || isMasakLimitExceeded) &&
    masakResult.searched &&
    masakResult.matches &&
    masakResult.matches.length > 0 &&
    !isMasakOverridden
  );

  // VKN / TCKN elle girildiğinde (10-11 hane) otomatik MASAK yaptırım / dondurulanlar sorgusu
  const lastAutoMasakVknRef = useRef<string>("");
  useEffect(() => {
    const cleanVkn = (vergiKimlikNo || "").replace(/\D/g, "");
    const hasTc = cleanVkn.length >= 10;
    if (!hasTc) {
      if (!cleanVkn) {
        lastAutoMasakVknRef.current = "";
        setMasakResult({ matches: [], searched: false });
      }
      return;
    }
    if (lastAutoMasakVknRef.current === cleanVkn) return;
    const timer = setTimeout(() => {
      lastAutoMasakVknRef.current = cleanVkn;
      void handleSearchMasak(unvan, cleanVkn);
    }, 350);
    return () => clearTimeout(timer);
  }, [vergiKimlikNo]);

  // MASAK Listelerinden İsim veya TC/VKN ile Sorgulama
  const handleSearchMasak = async (explicitName?: string, explicitId?: string) => {
    const rawName = explicitName !== undefined ? explicitName : unvan;
    const rawId = explicitId !== undefined ? explicitId : vergiKimlikNo;
    const isAnon = isAnonymousCustomerName(rawName);

    const cleanName = isAnon ? "" : rawName.trim();
    const cleanId = (rawId || "").trim();

    if (!cleanName && !cleanId) {
      setNotification({
        type: "warning",
        message: "MASAK sorgusu yapabilmek için lütfen bir Müşteri Adı / Ünvan veya T.C. Kimlik / VKN giriniz.",
      });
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
        setNotification({
          type: "danger",
          message: `🚨 DİKKAT: "${cleanName || cleanId}" için MASAK listelerinde ${matches.length} eşleşme bulundu!`,
        });
      } else {
        setMasakModalOpen(false);
      }
    } catch (err: any) {
      setNotification({
        type: "danger",
        message: `MASAK sorgusu yapılamadı: ${err?.message || "Sunucu bağlantı hatası"}`,
      });
    } finally {
      setIsSearchingMasak(false);
    }
  };

  // F9) Banknot Say (Para Sayma) Açılış Kontrolü
  const handleOpenBanknotSay = useCallback(() => {
    // Fiş gridindeki geçerli döviz satırlarını kontrol et
    const validLines = lines.filter((l) => {
      const m = parseMiktar(l.miktar);
      return (l.paraId || (l.paraKodu && l.paraKodu.trim() !== "")) && m > 0;
    });

    if (validLines.length === 0) {
      alert("İşlem yapılacak döviz kalemi bulunamadı");
      return;
    }

    setShowParaSaymaModal(true);
  }, [lines]);

  // F9 Para Sayma Modalı için Fiş Özeti (Dövizler + Türk Lirası)
  const getParaSaymaCurrencies = useCallback((): ParaSaymaCurrencyItem[] => {
    const validLines = lines.filter((l) => {
      const m = parseMiktar(l.miktar);
      return (l.paraId || (l.paraKodu && l.paraKodu.trim() !== "")) && m > 0;
    });

    const map = new Map<string, ParaSaymaCurrencyItem>();

    validLines.forEach((l) => {
      const kod = (l.paraKodu || "").trim().toUpperCase();
      const miktar = parseMiktar(l.miktar);
      if (!kod || miktar <= 0) return;

      if (map.has(kod)) {
        const existing = map.get(kod)!;
        existing.sayilacak += miktar;
      } else {
        map.set(kod, {
          paraId: l.paraId,
          kod: kod,
          ad: l.paraAdi || kod,
          sayilacak: miktar,
        });
      }
    });

    const list = Array.from(map.values());

    // Türk Lirası satırı ekle (Net ödenecek / alınacak TL tutarı)
    const tlTutar = Math.abs(sonToplam);
    list.push({
      kod: "TRY",
      ad: "Türk lirası",
      sayilacak: tlTutar,
    });

    return list;
  }, [lines, sonToplam]);

  /**
   * Fiş tipine göre varsayılan istatistiği belirler:
   * 1. Firma Tanımları (Alış: ALIS_ISTATISTIK_ID, Satış: SATIS_ISTATISTIK_ID)
   * 2. Kullanıcı Tanımları (buyStatCode / sellStatCode)
   * 3. Fiş tipine uygun ilk kayıt (Alış: 0 veya 2, Satış: 1 veya 2)
   * 4. Sabit varsayılan kodlar (Alış: 9249, Satış: 10285)
   */
  const applyDefaultIstatistik = (
    fisTipi: number,
    istatistikler: StatisticItem[],
    compDef: TodvzTanimDto | null,
    currentUser: typeof user
  ) => {
    if (!istatistikler || istatistikler.length === 0) {
      const fallbackKod = fisTipi === 0 ? "9249" : "10285";
      setIstatistikId(null);
      setIstatistikKodu(fallbackKod);
      lastFocusedIstatistikKodRef.current = fallbackKod;
      applyStatisticToLines(null, fisTipi);
      return;
    }

    const setMatched = (item: StatisticItem) => {
      setIstatistikId(item.id);
      setIstatistikKodu(item.kod || "");
      setSelectedStatistic(item);
      hasEditedIstatistikSinceConfirmRef.current = false;
      setIstatistikFisDizaynTipi(Number(item.fisDizaynTipi ?? 0));
      lastFocusedIstatistikKodRef.current = item.kod || "";
      applyStatisticToLines(item, fisTipi);
    };

    // 1. Kullanıcı Tanımları Kontrolü (Öncelikli)
    const userStatCode = fisTipi === 0 ? currentUser?.buyStatCode : currentUser?.sellStatCode;
    if (userStatCode && userStatCode.trim()) {
      const cleanUserCode = userStatCode.trim().toLowerCase();
      const foundUser = istatistikler.find(
        (s) =>
          (s.kod && s.kod.toLowerCase() === cleanUserCode) ||
          String(s.id) === cleanUserCode
      );
      if (foundUser) {
        setMatched(foundUser);
        return;
      }
      setIstatistikId(null);
      setIstatistikKodu(userStatCode.trim());
      lastFocusedIstatistikKodRef.current = userStatCode.trim();
      applyStatisticToLines(null, fisTipi);
      return;
    }

    // 2. Firma Tanımları Kontrolü (Kullanıcıda yoksa)
    if (compDef) {
      const companyStatId =
        fisTipi === 0 ? compDef.ALIS_ISTATISTIK_ID : compDef.SATIS_ISTATISTIK_ID;
      if (companyStatId) {
        const cleanCompanyId = String(companyStatId).trim().toLowerCase();
        const foundCompany = istatistikler.find(
          (s) =>
            String(s.id).trim() === cleanCompanyId ||
            (s.kod && s.kod.trim().toLowerCase() === cleanCompanyId)
        );
        if (foundCompany) {
          setMatched(foundCompany);
          return;
        }
      }
    }

    // 3. Fiş tipine göre filtrelenmiş listedeki İLK VERİ (Alış ise ilk alış/ortak verisi, Satış ise ilk satış/ortak verisi)
    const matchingList = istatistikler.filter((s) => {
      const fType = Number(s.fisTipi);
      if (fisTipi === 0) {
        return fType === 0 || fType === 2;
      } else {
        return fType === 1 || fType === 2;
      }
    });

    if (matchingList.length > 0) {
      setMatched(matchingList[0]);
      return;
    }

    // 4. Fallback: sabit varsayılan kodlar (Alış→9249, Satış→10285)
    const fallbackKod = fisTipi === 0 ? "9249" : "10285";
    const fallbackMatched = istatistikler.find(
      (s) => (s.kod || "").trim() === fallbackKod
    );
    if (fallbackMatched) {
      const fType = Number(fallbackMatched.fisTipi);
      const isAllowed = fisTipi === 0 ? (fType === 0 || fType === 2) : (fType === 1 || fType === 2);
      if (isAllowed) {
        setMatched(fallbackMatched);
        return;
      }
    }

    // 5. Hiçbiri yoksa varsayılan kodu direkt yaz
    setIstatistikId(null);
    setIstatistikKodu(fallbackKod);
    lastFocusedIstatistikKodRef.current = fallbackKod;
    applyStatisticToLines(null, fisTipi);
  };

  // Tip, İstatistik Listesi veya Firma Tanımları değiştiğinde varsayılan istatistik seç
  useEffect(() => {
    if (!isDuzeltmeMode && statisticList.length > 0 && !hasUserSelectedStatRef.current) {
      applyDefaultIstatistik(tip, statisticList, companyDefinitions, user);
    }
  }, [tip, statisticList, companyDefinitions, isDuzeltmeMode, user]);

  const handleTipChange = (newTip: number) => {
    setTip(newTip);
    // Tip değişince mevcut istatistiğin yeni tipe uygun olup olmadığını kontrol et
    const currentStat = selectedStatistic || statisticList.find((s) => (istatistikId && s.id === istatistikId) || (s.kod && s.kod.toLowerCase() === (istatistikKodu || "").trim().toLowerCase()));
    const curFType = currentStat ? Number(currentStat.fisTipi) : null;
    const isStillAllowed = curFType !== null && (newTip === 0 ? (curFType === 0 || curFType === 2) : (curFType === 1 || curFType === 2));

    if (!isStillAllowed) {
      hasUserSelectedStatRef.current = false;
      applyDefaultIstatistik(newTip, statisticList, companyDefinitions, user);
    }
    setLines((prev) =>
      prev.map((row) => {
        let rate = parseFloat(String(row.kur).replace(/,/g, ".")) || 0;
        if (row.paraId || (row.paraKodu && row.paraKodu.trim() !== "")) {
          const found = paraList.find(
            (p) =>
              (row.paraId && p.id === row.paraId) ||
              (row.paraKodu && p.kod.toUpperCase() === row.paraKodu.trim().toUpperCase())
          );
          if (found) {
            rate = resolveCurrencyRate(found, newTip, kurTuru);
          }
        }
        const kurStr = rate > 0 ? rate.toFixed(kurKurusSayisi) : row.kur;
        const bmvOraniToUse = row.bmvOrani;
        const kmvOraniToUse = row.kmvOrani;
        const calculated = calculateRowValues({
          miktar: row.miktar,
          kur: kurStr,
          paraKodu: row.paraKodu,
          bmvOrani: bmvOraniToUse,
          kmvOrani: kmvOraniToUse,
          komisyonOrani: row.komisyonOrani,
          customTip: newTip,
        });
        return {
          ...row,
          kur: kurStr,
          tutar: calculated.tutar,
          bmvOrani: row.bmvOrani ? row.bmvOrani : "",
          bmv: calculated.bmv,
          kmv: calculated.kmv,
          kmvOrani: row.kmvOrani ? row.kmvOrani : "",
          komisyon: calculated.komisyon,
        };
      })
    );
  };

  const handleKurTuruChange = (newKurTuru: number) => {
    if (isLocked) return;
    setKurTuru(newKurTuru);
    setLines((prev) =>
      prev.map((row) => {
        let rate = parseFloat(String(row.kur).replace(/,/g, ".")) || 0;
        if (row.paraId || (row.paraKodu && row.paraKodu.trim() !== "")) {
          const found = paraList.find(
            (p) =>
              (row.paraId && p.id === row.paraId) ||
              (row.paraKodu && p.kod.toUpperCase() === row.paraKodu.trim().toUpperCase())
          );
          if (found) {
            rate = resolveCurrencyRate(found, tip, newKurTuru);
          }
        }
        const kurStr = rate > 0 ? rate.toFixed(kurKurusSayisi) : row.kur;
        const bmvOraniToUse = row.bmvOrani;
        const kmvOraniToUse = row.kmvOrani;
        const calculated = calculateRowValues({
          miktar: row.miktar,
          kur: kurStr,
          paraKodu: row.paraKodu,
          bmvOrani: bmvOraniToUse,
          kmvOrani: kmvOraniToUse,
          komisyonOrani: row.komisyonOrani,
          customTip: tip,
        });
        return {
          ...row,
          kur: kurStr,
          tutar: calculated.tutar,
          bmvOrani: row.bmvOrani ? row.bmvOrani : "",
          bmv: calculated.bmv,
          kmv: calculated.kmv,
          kmvOrani: row.kmvOrani ? row.kmvOrani : "",
          komisyon: calculated.komisyon,
        };
      })
    );
  };

  // Keyboard navigation across all grid cells
  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIndex: number,
    field: GridColumnKey
  ) => {
    // F-tuşları global key listener tarafından yönetilir
    if (["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10"].includes(e.key)) {
      return;
    }

    // ESC altındaki " tuşuna basınca üst satırdaki hücre değerini kopyala (Sadece tablolarda geçerli)
    if (e.key === '"' || e.key === '“' || e.key === '”' || e.key === '„' || e.key === '«' || e.key === '»' || e.key === 'é' || e.key === 'É' || e.key === '`' || e.key === '´' || e.key === '§' || e.code === "Backquote" || (e.code === "Digit2" && e.shiftKey) || e.keyCode === 222 || e.keyCode === 192) {
      e.preventDefault();
      e.stopPropagation();
      if (rowIndex > 0) {
        const prevRow = lines[rowIndex - 1];
        const currentRow = lines[rowIndex];
        if (field === "kod") {
          const prevCode = (prevRow.paraKodu || "").trim();
          handleLineFieldChange(currentRow.id, "paraKodu", prevCode);
        } else if (field === "adet") {
          handleLineFieldChange(currentRow.id, "adet", prevRow.adet ? String(prevRow.adet) : (prevRow.miktar ? String(prevRow.miktar) : ""));
        } else if (field === "miktar") {
          handleLineFieldChange(currentRow.id, "miktar", prevRow.miktar ? String(prevRow.miktar) : (prevRow.adet ? String(prevRow.adet) : ""));
        } else if (field === "kur") {
          handleLineFieldChange(currentRow.id, "kur", prevRow.kur ? String(prevRow.kur) : "");
        } else if (field === "komisyonOrani") {
          handleLineFieldChange(currentRow.id, "komisyonOrani", prevRow.komisyonOrani ? String(prevRow.komisyonOrani) : "");
        } else if (field === "komisyon") {
          handleLineFieldChange(currentRow.id, "komisyon", prevRow.komisyon ? String(prevRow.komisyon) : "");
        } else if (field === "kmvOrani") {
          handleLineFieldChange(currentRow.id, "kmvOrani", prevRow.kmvOrani ? String(prevRow.kmvOrani) : "");
        } else if (field === "kmv") {
          handleLineFieldChange(currentRow.id, "kmv", prevRow.kmv ? String(prevRow.kmv) : "");
        } else if (field === "tutar") {
          handleLineFieldChange(currentRow.id, "tutar", prevRow.tutar ? String(prevRow.tutar) : "");
        }
        requestAnimationFrame(() => focusCell(rowIndex, field, "select"));
      }
      return;
    }

    if (field !== "kod") {
      blockNonNumericKeys(e, true);
    }

    const el = e.currentTarget;
    const maxRow = lines.length - 1;

    // Görünür olan navigasyon sütunlarının dinamik sırası (% BMV, BMV, % KMV ve KMV salt okunur olduğundan atlanır)
    const currentRow = lines[rowIndex];
    const isRowTL = currentRow?.paraKodu?.trim().toUpperCase() === "TL" || currentRow?.paraKodu?.trim().toUpperCase() === "TRY" || currentRow?.paraKodu?.trim().toUpperCase() === "TRL";
    const isPZ = isDovizOrZiynetItem(currentRow?.paraKodu, currentRow?.paraAdi, currentRow?.urunTipi);
    const isAdetActive = isPZ && userDovizZiynetGirisSekli === 0;
    const isMiktarActive = !isPZ || userDovizZiynetGirisSekli === 1;

    const visibleCols: GridColumnKey[] = ["kod"];
    if (isAdetActive && effectiveColVisibility.adet) visibleCols.push("adet");
    if (isMiktarActive && effectiveColVisibility.miktar) visibleCols.push("miktar");
    if (!isRowTL && kurAcik && effectiveColVisibility.kur) visibleCols.push("kur");
    if (effectiveColVisibility.komisyonOrani) visibleCols.push("komisyonOrani");
    if (effectiveColVisibility.komisyon) visibleCols.push("komisyon");
    if (effectiveColVisibility.tutar && kurAcik) visibleCols.push("tutar");

    const currentVisIdx = visibleCols.indexOf(field);
    const isLastVisibleCol = currentVisIdx === visibleCols.length - 1;

    // Ctrl+Enter veya Alt+Enter: Hangi hücrede olursa olsun satırı tamamlayıp bir alt satıra geç (veya satır doluysa yeni satır aç)
    if (e.key === "Enter" && (e.ctrlKey || e.altKey)) {
      e.preventDefault();
      if (rowIndex >= lines.length - 1) {
        handleAddRow();
      } else {
        const targetIdx = rowIndex + 1;
        cleanupEmptyRows(targetIdx);
        setActiveRowIndex(targetIdx);
        focusCell(targetIdx, "kod", "select");
      }
      return;
    }

    // 1. Enter Tuşu: Bir sonraki alana geçiş, son görünür alanda ise ancak satır DOLUYSA yeni satır açıp yeni satırın kod alanına geçiş
    if (e.key === "Enter") {
      e.preventDefault();
      if (field === "kod") {
        const currentCode = (lines[rowIndex]?.paraKodu || "").trim();

        if (!currentCode) {
          // Boş ise dürbün açılmaz, bir sonraki alana geçilir
          const targetCol = isPZ && userDovizZiynetGirisSekli === 0 ? "adet" : "miktar";
          focusCell(rowIndex, targetCol, "select");
          return;
        }

        const upperCode = currentCode.toUpperCase();
        if (upperCode === "TL" || upperCode === "TRY" || upperCode === "TRL") {
          setNotification({
            message: "Döviz fişinde TL seçilemez. Lütfen döviz veya maden seçiniz.",
            type: "warning",
          });
          setLines((prev) =>
            prev.map((r, i) =>
              i === rowIndex ? { ...r, paraKodu: "", paraId: 0, paraAdi: "", kur: "", tutar: "" } : r
            )
          );
          return;
        }

        const t = currentCode.toLowerCase();
        // Arama yap: Sadece Para kodu ile eşleşenler (TL hariç)
        const matched = paraList.filter((p) => {
          const k = (p.kod || "").toUpperCase().trim();
          if (k === "TL" || k === "TRY" || k === "TRL") return false;
          return (p.kod || "").toLowerCase().includes(t);
        });

        // Yazılana göre tek veri var ise doğrudan seç ve miktar/adet alanına geç
        if (matched.length === 1) {
          lastModalCallerRef.current = null;
          lastParaModalRowIndexRef.current = null;
          handleSelectCurrency(currentRow.id, matched[0]);
          const targetIsPZ = isDovizOrZiynetItem(matched[0].kod, matched[0].ad, matched[0].urunTipi);
          const targetCol = targetIsPZ && userDovizZiynetGirisSekli === 0 ? "adet" : "miktar";
          focusCell(rowIndex, targetCol, "select");
          return;
        }

        // Birden fazla veri varsa veya hiç eşleşme yoksa modalı girilen terimle aç
        lastModalCallerRef.current = "paraGrid";
        lastParaModalRowIndexRef.current = rowIndex;
        setParaModalRowId(currentRow.id);
        setParaSearchTerm(currentCode);
        setShowParaModal(true);
        return;
      }

      if (field === "kur") {
        const row = lines[rowIndex];
        if (row && !isRowTL && kurAcik) {
          const inputElem = document.getElementById(`grid-input-${rowIndex}-kur`) as HTMLInputElement | null;
          const rawVal = inputElem ? inputElem.value : String(row.kur || "");
          const val = rawVal.trim();
          let num = parseFloat(val.replace(/,/g, "."));
          if (val === "" || isNaN(num) || num <= 0) {
            setNotification({ type: "warning", message: "Lütfen geçerli bir kur oranı giriniz." });
            const refocusKur = () => focusCell(rowIndex, "kur", "select");
            refocusKur();
            requestAnimationFrame(refocusKur);
            setTimeout(refocusKur, 50);
            return;
          }

          const p = paraList.find((x) =>
            (row.paraId && x.id === row.paraId) ||
            (x.kod && row.paraKodu && x.kod.toUpperCase().trim() === String(row.paraKodu).toUpperCase().trim())
          );
          let hasWarning = false;
          let hasError = false;
          if (p) {
            const alis = resolveCurrencyRate(p, 0, kurTuru);
            const satis = resolveCurrencyRate(p, 1, kurTuru);
            const ref = resolveCurrencyRate(p, tip, kurTuru);
            const gise = { kur: ref || alis || satis, alis: alis || null, satis: satis || null };
            const res = kurDegeriniSinirla(kYetki, gise, num, kurKurusSayisi);
            if (res.degisti) {
              num = res.kur;
            }
            const denetim = kurDenetle(kYetki, gise, num, `${rowIndex + 1}. satır kuru`);
            if (denetim.sinirKur) {
              num = denetim.sinirKur;
            }
            if (denetim.hata) {
              setNotification({ type: "danger", message: denetim.hata });
              hasError = true;
            } else if (denetim.uyari) {
              setNotification({ type: "warning", message: denetim.uyari });
              hasWarning = true;
            }
          }
          const formattedKur = num.toFixed(kurKurusSayisi);
          if (inputElem) inputElem.value = formattedKur;
          handleLineFieldChange(row.id, "kur", formattedKur);

          if (hasError) {
            focusCell(rowIndex, "kur", "select");
            return;
          }

          if (hasWarning) {
            if (warnedKurRowMapRef.current[row.id] !== formattedKur) {
              // İlk uyarı anında: kur sınırlandı veya sapma uyarısı var.
              // Kur hücresinde kal ve değeri bir kez seç
              warnedKurRowMapRef.current[row.id] = formattedKur;
              focusCell(rowIndex, "kur", "select");
              return;
            }
          }
          // İkinci kez entera basıldığında (uyarı onaylanıp) devam edilir
          delete warnedKurRowMapRef.current[row.id];
        }
      }

      if (field === "tutar") {
        const row = lines[rowIndex];
        if (row && kurAcik) {
          const inputElem = document.getElementById(`grid-input-${rowIndex}-tutar`) as HTMLInputElement | null;
          const rawVal = inputElem ? inputElem.value : String(row.tutar || "");
          const val = rawVal.trim();
          setEditingTutar((prev) => (prev?.rowId === row.id ? null : prev));
          if (val !== "") {
            const num = parseDecimal(val);
            if (!isNaN(num) && num > 0) {
              handleLineFieldChange(row.id, "tutar", formatTutar(num, tlKurusSayisi), true);
            }
          }
        }
      }

      if (isLastVisibleCol) {
        // Satırın son alanında Enter'a basıldı: zorunlu alan eksikse yeni satır açma, o alana odaklan
        const currentMissingCol = getDovizRowMissingCol(lines[rowIndex]);
        if (currentMissingCol) {
          const curRow = lines[rowIndex];
          if (curRow) setInvalidRowIds((prev) => ({ ...prev, [curRow.id]: true }));
          setActiveRowIndex(rowIndex);
          requestAnimationFrame(() => {
            focusCell(rowIndex, currentMissingCol, "select");
          });
          return;
        }
        if (rowIndex >= lines.length - 1) {
          const cokluSatirAcik = isCokluSatirIzinli || (isDuzeltmeMode && lines.length > 1);
          if (!cokluSatirAcik || isArbitrajActive) {
            if (!cokluSatirAcik && !isArbitrajActive) {
              setNotification({
                type: "warning",
                message: "Fişte çoklu satır girişi kapalıdır. Firma Tanımları > Sistem sekmesinden 'Fişte Çoklu Satır Girişine İzin Ver' seçeneğini açabilirsiniz.",
              });
            }
            focusGelisNedeni();
            return;
          }
          setLines((prev) => [...prev, createEmptyRow(prev.length + 1)]);
          const nextIdx = rowIndex + 1;
          setActiveRowIndex(nextIdx);
          requestAnimationFrame(() => {
            focusCell(nextIdx, "kod", "select");
          });
        } else {
          // Altında zaten satır varsa bir alt satırın kod alanına geç
          const targetIdx = rowIndex + 1;
          cleanupEmptyRows(targetIdx);
          setActiveRowIndex(targetIdx);
          focusCell(targetIdx, "kod", "select");
        }
        return;
      } else {
        // Sıradaki görünür sütuna geç (örn: kod -> miktar -> kur)
        const nextCol = visibleCols[currentVisIdx + 1];
        if (nextCol) {
          focusCell(rowIndex, nextCol, "select");
        }
        return;
      }
    }

    // Tab Tuşu: Son görünür sütunda basıldığında satır doluysa yeni satır açıp kod hücresine geçsin
    if (e.key === "Tab" && !e.shiftKey) {
      if (field === "kur") {
        const row = lines[rowIndex];
        if (row && !isRowTL && kurAcik) {
          const inputElem = document.getElementById(`grid-input-${rowIndex}-kur`) as HTMLInputElement | null;
          const rawVal = inputElem ? inputElem.value : String(row.kur || "");
          const val = rawVal.trim();
          let num = parseFloat(val.replace(/,/g, "."));
          if (val === "" || isNaN(num) || num <= 0) {
            e.preventDefault();
            setNotification({ type: "warning", message: "Lütfen geçerli bir kur oranı giriniz." });
            const refocusKur = () => focusCell(rowIndex, "kur", "select");
            refocusKur();
            requestAnimationFrame(refocusKur);
            setTimeout(refocusKur, 50);
            return;
          }
          const p = paraList.find((x) =>
            (row.paraId && x.id === row.paraId) ||
            (x.kod && row.paraKodu && x.kod.toUpperCase().trim() === String(row.paraKodu).toUpperCase().trim())
          );
          let hasWarning = false;
          let hasError = false;
          if (p) {
            const alis = resolveCurrencyRate(p, 0, kurTuru);
            const satis = resolveCurrencyRate(p, 1, kurTuru);
            const ref = resolveCurrencyRate(p, tip, kurTuru);
            const gise = { kur: ref || alis || satis, alis: alis || null, satis: satis || null };
            const res = kurDegeriniSinirla(kYetki, gise, num, kurKurusSayisi);
            if (res.degisti) {
              num = res.kur;
            }
            const denetim = kurDenetle(kYetki, gise, num, `${rowIndex + 1}. satır kuru`);
            if (denetim.sinirKur) {
              num = denetim.sinirKur;
            }
            if (denetim.hata) {
              setNotification({ type: "danger", message: denetim.hata });
              hasError = true;
            } else if (denetim.uyari) {
              setNotification({ type: "warning", message: denetim.uyari });
              hasWarning = true;
            }
          }
          const formattedKur = num.toFixed(kurKurusSayisi);
          if (inputElem) inputElem.value = formattedKur;
          handleLineFieldChange(row.id, "kur", formattedKur);
          if (hasError) {
            e.preventDefault();
            focusCell(rowIndex, "kur", "select");
            return;
          }
          if (hasWarning) {
            if (warnedKurRowMapRef.current[row.id] !== formattedKur) {
              warnedKurRowMapRef.current[row.id] = formattedKur;
              e.preventDefault();
              focusCell(rowIndex, "kur", "select");
              return;
            }
          }
          delete warnedKurRowMapRef.current[row.id];
        }
      }

      if (field === "tutar") {
        const row = lines[rowIndex];
        if (row && kurAcik) {
          const inputElem = document.getElementById(`grid-input-${rowIndex}-tutar`) as HTMLInputElement | null;
          const rawVal = inputElem ? inputElem.value : String(row.tutar || "");
          const val = rawVal.trim();
          setEditingTutar((prev) => (prev?.rowId === row.id ? null : prev));
          if (val !== "") {
            const num = parseDecimal(val);
            if (!isNaN(num) && num > 0) {
              handleLineFieldChange(row.id, "tutar", formatTutar(num, tlKurusSayisi), true);
            }
          }
        }
      }

      if (isLastVisibleCol) {
        e.preventDefault();
        const currentMissingCol = getDovizRowMissingCol(lines[rowIndex]);
        if (currentMissingCol) {
          const curRow = lines[rowIndex];
          if (curRow) setInvalidRowIds((prev) => ({ ...prev, [curRow.id]: true }));
          setActiveRowIndex(rowIndex);
          requestAnimationFrame(() => {
            focusCell(rowIndex, currentMissingCol, "select");
          });
          return;
        }
        if (rowIndex >= lines.length - 1) {
          const cokluSatirAcik = isCokluSatirIzinli || (isDuzeltmeMode && lines.length > 1);
          if (!cokluSatirAcik || isArbitrajActive) {
            if (!cokluSatirAcik && !isArbitrajActive) {
              setNotification({
                type: "warning",
                message: "Fişte çoklu satır girişi kapalıdır. Firma Tanımları > Sistem sekmesinden 'Fişte Çoklu Satır Girişine İzin Ver' seçeneğini açabilirsiniz.",
              });
            }
            focusGelisNedeni();
            return;
          }
          setLines((prev) => [...prev, createEmptyRow(prev.length + 1)]);
          const nextIdx = rowIndex + 1;
          setActiveRowIndex(nextIdx);
          requestAnimationFrame(() => {
            focusCell(nextIdx, "kod", "select");
          });
        } else {
          const targetIdx = rowIndex + 1;
          cleanupEmptyRows(targetIdx);
          setActiveRowIndex(targetIdx);
          focusCell(targetIdx, "kod", "select");
        }
        return;
      }
    }

    // 2. Sağ Yön Oku: Yazı varsa sonuna kadar ilerler, sonundaysa bir sonraki sütuna / satıra kayar
    if (e.key === "ArrowRight") {
      delete warnedKurRowMapRef.current[lines[rowIndex]?.id];
      const len = el.value ? el.value.length : 0;
      const isAllSelected = len > 0 && el.selectionStart === 0 && el.selectionEnd === len;
      const isAtEnd = (el.selectionStart === len && el.selectionEnd === len) || isAllSelected;
      if (!isAtEnd) {
        return;
      }

      e.preventDefault();
      if (!isLastVisibleCol) {
        const nextCol = visibleCols[currentVisIdx + 1];
        if (nextCol) focusCell(rowIndex, nextCol, "start");
        return;
      } else {
        // Satırın son sütunundayken sağa basınca bir sonraki satıra geçsin (eğer satır doluysa ve son satırsa yeni satır açsın)
        if (rowIndex < maxRow) {
          const nextIdx = rowIndex + 1;
          cleanupEmptyRows(nextIdx);
          setActiveRowIndex(nextIdx);
          focusCell(nextIdx, "kod", "start");
        } else {
          handleAddRow();
        }
        return;
      }
    }

    // 3. Sol Yön Oku: Yazı varsa başına kadar geriler, başındaysa bir önceki sütuna / satıra kayar
    if (e.key === "ArrowLeft") {
      delete warnedKurRowMapRef.current[lines[rowIndex]?.id];
      const len = el.value ? el.value.length : 0;
      const isAllSelected = len > 0 && el.selectionStart === 0 && el.selectionEnd === len;
      const isAtStart = (el.selectionStart === 0 && el.selectionEnd === 0) || isAllSelected;
      if (!isAtStart) {
        return;
      }

      e.preventDefault();
      if (currentVisIdx > 0) {
        const prevCol = visibleCols[currentVisIdx - 1];
        if (prevCol) focusCell(rowIndex, prevCol, "end");
        return;
      } else {
        // İlk sütunda (kod) sola basınca bir önceki satırın son görünür sütununa geçsin
        if (rowIndex > 0) {
          const prevIdx = rowIndex - 1;
          cleanupEmptyRows(prevIdx);
          const lastVisible = visibleCols[visibleCols.length - 1];
          setActiveRowIndex(prevIdx);
          focusCell(prevIdx, lastVisible, "end");
        }
        return;
      }
    }

    // 4. Aşağı Yön Oku: Aynı sütunda alt satıra geçer, son satırdaysa ancak satır DOLUYSA yeni satır açar
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (rowIndex < maxRow) {
        const targetIdx = rowIndex + 1;
        cleanupEmptyRows(targetIdx);
        setActiveRowIndex(targetIdx);
        let targetField = field;
        if (field === "adet" || field === "miktar") {
          const targetRow = lines[targetIdx];
          const targetIsPZ = isDovizOrZiynetItem(targetRow?.paraKodu, targetRow?.paraAdi, targetRow?.urunTipi);
          targetField = targetIsPZ && userDovizZiynetGirisSekli === 0 ? "adet" : "miktar";
        }
        focusCell(targetIdx, targetField, "select");
      } else {
        handleAddRow();
      }
      return;
    }

    // 5. Yukarı Yön Oku: Aynı sütunda üst satıra geçer
    if (e.key === "ArrowUp" && rowIndex > 0) {
      e.preventDefault();
      const targetIdx = rowIndex - 1;
      cleanupEmptyRows(targetIdx);
      setActiveRowIndex(targetIdx);
      let targetField = field;
      if (field === "adet" || field === "miktar") {
        const targetRow = lines[targetIdx];
        const targetIsPZ = isDovizOrZiynetItem(targetRow?.paraKodu, targetRow?.paraAdi, targetRow?.urunTipi);
        targetField = targetIsPZ && userDovizZiynetGirisSekli === 0 ? "adet" : "miktar";
      }
      focusCell(targetIdx, targetField, "select");
      return;
    }
  };

  const handleToolbarNew = () => {
    if (location.search) {
      navigate(location.pathname, { replace: true });
    }
    resetForm();
    setArbitrajActiveInfo(null);
    applyDefaultIstatistik(tip, statisticList, companyDefinitions, user);
    setNotification({ type: "info", message: "Form temizlendi." });
    focusTipSelect();
  };

  // Asıl kayıt; dışarıdan her zaman çift kayıt kilitli handleToolbarSave ile çağrılır (#35)
  const handleToolbarSaveIc = async (
    forceMasakApprove = false,
    andDirectPrint = false,
    targetPrinter?: YaziciItem | null,
    targetCopies?: number
  ) => {
    if (isDuzeltmeMode && isRecordLockedByUser) {
      setNotification({
        type: "danger",
        message: "Bu fiş başka bir kullanıcıya aittir; yalnızca kendi kayıtlarınızı görüntüleyebilir veya düzeltebilirsiniz.",
      });
      return;
    }

    if (iptal) {
      setNotification({
        type: "warning",
        message: "İptal edilmiş döviz fişi değiştirilemez.",
      });
      return;
    }
    if (fisId && ebelgeIptalKilidi) {
      setNotification({ type: "warning", message: ebelgeIptalKilidiYazisi(ebelgeIptalKilidi) });
      return;
    }

    // MASAK Malvarlığı Dondurulanlar Bloke Kontrolü (Kesinlikle Kayıt Yapılamaz!)
    if (isMasakKontroluVar && isMasakBlocked) {
      setNotification({
        type: "danger",
        message: `⛔ İŞLEM ENGELLENDİ: "${masakResult.queriedName || unvan}" MASAK Malvarlığı Dondurulanlar listesindedir! Bu kişi/kuruluş için fiş kaydedilemez.`,
      });
      setMasakModalOpen(true);
      return;
    }

    if (isLocked && !isDuzeltmeMode) {
      setNotification({
        type: "warning",
        message: "GİB'e gönderilmiş olan bu fiş değiştirilemez.",
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    // 1. Header validations
    if (!tarih || !tarih.trim()) {
      setNotification({
        type: "warning",
        message: "Lütfen fiş tarihini giriniz.",
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (!saat || !saat.trim()) {
      setNotification({
        type: "warning",
        message: "Lütfen işlem saatini giriniz.",
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (!vezneId || Number(vezneId) <= 0) {
      setNotification({
        type: "warning",
        message: "Kullanıcı kartınızda vezne tanımlı değil. Kullanıcı Tanımları'ndan veznenizi seçtirin.",
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (!istatistikValidation.isValid) {
      setNotification({
        type: "danger",
        message: `⛔ İSTATİSTİK KODU HATASI: ${istatistikValidation.errorMessage || "Geçerli bir istatistik kodu seçiniz."}`,
      });
      istatistikRef.current?.focus();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const activeVezneId = (vezneId && Number(vezneId) > 0) ? Number(vezneId) : 1;

    // 2. Line validations
    const hasAnyInput = lines.some(
      (r) =>
        r.paraKodu.trim() !== "" ||
        r.paraAdi.trim() !== "" ||
        parseMiktar(r.miktar) > 0
    );

    const validLines = lines.filter((row) => {
      const isTL = (row.paraKodu || "").toUpperCase().trim() === "TL" || (row.paraKodu || "").toUpperCase().trim() === "TRY" || (row.paraKodu || "").toUpperCase().trim() === "TRL";
      const m = parseMiktar(row.miktar);
      const k = parseKur(row.kur);
      return (row.paraId > 0 || row.paraKodu.trim() !== "") && m > 0 && (isTL || k > 0);
    });

    if (!hasAnyInput || validLines.length === 0) {
      return;
    }

    for (let i = 0; i < lines.length; i++) {
      const row = lines[i];
      const hasCode = row.paraId > 0 || row.paraKodu.trim() !== "" || row.paraAdi.trim() !== "";
      const isTL = (row.paraKodu || "").toUpperCase().trim() === "TL" || (row.paraKodu || "").toUpperCase().trim() === "TRY" || (row.paraKodu || "").toUpperCase().trim() === "TRL";
      const m = parseMiktar(row.miktar);
      const k = parseKur(row.kur);

      // If user typed some information in this row
      if (hasCode || m > 0 || k > 0) {
        if (!hasCode) {
          setNotification({
            type: "warning",
            message: `${i + 1}. satırda miktar veya kur girilmiş ancak döviz cinsi seçilmemiştir. Lütfen para birimini seçiniz.`,
          });
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        if (m <= 0) {
          const isPZ = isDovizOrZiynetItem(row.paraKodu, row.paraAdi, row.urunTipi);
          const fieldLabel = isPZ && userDovizZiynetGirisSekli === 0 ? "adet" : "miktar";
          setNotification({
            type: "warning",
            message: `${i + 1}. satırdaki (${row.paraKodu || row.paraAdi || "Döviz"}) için ${fieldLabel} 0 veya boş olamaz. Lütfen geçerli bir ${fieldLabel} giriniz.`,
          });
          window.scrollTo({ top: 0, behavior: "smooth" });
          setTimeout(() => focusCell(i, fieldLabel, "select"), 60);
          return;
        }
        if (!isTL && k <= 0) {
          setNotification({
            type: "warning",
            message: `${i + 1}. satırdaki (${row.paraKodu || row.paraAdi || "Döviz"}) için kur 0 veya boş olamaz. Lütfen geçerli bir kur oranı giriniz.`,
          });
          window.scrollTo({ top: 0, behavior: "smooth" });
          setTimeout(() => focusCell(i, "kur", "select"), 60);
          return;
        }
      }
    }

    // Kur yetkisi, gişe kuru aralığı ve sapma uyarısı (docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.2; sunucu da denetler)
    if (!forceMasakApprove) {
      const kurSatirlari = validLines
        .filter((l) => !["TL", "TRY", "TRL"].includes((l.paraKodu || "").toUpperCase().trim()))
        .map((l, i) => {
          const p = paraList.find((x) => x.id === l.paraId);
          const gise = p
            ? dovizGiseKuru(
                { efektifAlis: parseRate(p.efektifAlis), efektifSatis: parseRate(p.efektifSatis), dovizAlis: parseRate(p.dovizAlis), dovizSatis: parseRate(p.dovizSatis) },
                tip,
                kurTuru
              )
            : null;
          return { etiket: `${i + 1}. satırın kuru`, gise, kur: parseKur(l.kur), rowId: l.id };
        });

      let errRowId: string | null = null;
      let errMsg: string | null = null;
      for (const s of kurSatirlari) {
        const sinirli = kurDegeriniSinirla(kYetki, s.gise, s.kur, kurKurusSayisi);
        if (sinirli.degisti) {
          handleLineFieldChange(s.rowId, "kur", sinirli.kur.toFixed(kurKurusSayisi));
          s.kur = sinirli.kur;
        }
        const d = kurDenetle(kYetki, s.gise, s.kur, s.etiket);
        if (d.sinirKur) {
          handleLineFieldChange(s.rowId, "kur", d.sinirKur.toFixed(kurKurusSayisi));
          s.kur = d.sinirKur;
        }
        if (d.hata) {
          errRowId = s.rowId;
          errMsg = d.hata;
          break;
        }
      }
      if (errRowId && errMsg) {
        setNotification({ type: "danger", message: errMsg });
        const rIdx = lines.findIndex((l) => l.id === errRowId);
        if (rIdx >= 0) {
          setTimeout(() => focusCell(rIdx, "kur", "select"), 60);
        }
        return;
      }

      const uyarilar: { satir: (typeof kurSatirlari)[0]; uyari: string }[] = [];
      for (const s of kurSatirlari) {
        const d = kurDenetle(kYetki, s.gise, s.kur, s.etiket);
        if (d.uyari) uyarilar.push({ satir: s, uyari: d.uyari });
      }
      if (uyarilar.length > 0) {
        const onay = await new Promise<boolean>((resolve) => {
          setKurSapmaPopup({ uyarilar: uyarilar.map((u) => u.uyari), resolve });
        });
        if (!onay) {
          const rIdx = lines.findIndex((l) => l.id === uyarilar[0].satir.rowId);
          if (rIdx >= 0) {
            setTimeout(() => focusCell(rIdx, "kur", "select"), 60);
          }
          return;
        }
      }
    }

    // MASAK Yasal Sınır Kontrolleri (Kaydetmede Kontrol)
    if (isMasakLimitExceeded) {
      const isAnon = isAnonymousCustomerName(unvan);

      // 1) Önce MASAK yaptırım / malvarlığı dondurulanlar sorgusunu çalıştır (eksik alan olsa dahi yasaklı kişi anında engellenir)
      try {
        const cleanName = isAnon ? "" : unvan.trim();
        const cleanId = (vergiKimlikNo || "").trim();
        const currentTargetName = cleanName || cleanId;
        if (masakResult.searched && masakResult.queriedId === cleanId && masakResult.queriedName === currentTargetName) {
          const matchedKey = `${currentTargetName.trim().toLowerCase()}|${cleanId.trim().toLowerCase()}`;
          const canBypassHere = masakYineDeDevamEdilebilirMi(masakResult.matches, cleanId) && masakOverrideKey === matchedKey;
          if (masakResult.matches && masakResult.matches.length > 0 && !canBypassHere) {
            setMasakModalOpen(true);
            setNotification({
              type: "danger",
              message: `🚨 DİKKAT: "${currentTargetName}" için MASAK listelerinde ${masakResult.matches.length} eşleşme bulundu!`,
            });
            return;
          }
        } else if (cleanName || cleanId) {
          const res = await MasakService.sorgula({
            ad: cleanName || undefined,
            kimlikNo: cleanId || undefined,
            limit: 15,
          });
          const matches = res?.kayitlar || [];
          setMasakResult({
            queriedName: currentTargetName,
            queriedId: cleanId,
            matches,
            searched: true,
          });
          const matchedKey = `${currentTargetName.trim().toLowerCase()}|${cleanId.trim().toLowerCase()}`;
          const canBypassHere = masakYineDeDevamEdilebilirMi(matches, cleanId) && masakOverrideKey === matchedKey;
          if (matches.length > 0 && !canBypassHere) {
            setMasakModalOpen(true);
            setNotification({
              type: "danger",
              message: `🚨 DİKKAT: "${currentTargetName}" için MASAK listelerinde ${matches.length} eşleşme bulundu!`,
            });
            return;
          }
        }
      } catch (err) {
        console.error("Auto MASAK check error:", err);
      }

      const missingFields: string[] = [];
      if (isAnon) missingFields.push("İsim / Ünvan");
      if (!vergiKimlikNo || !vergiKimlikNo.trim()) missingFields.push("T.C. Kimlik / VKN");
      if (!detayAdres || !detayAdres.trim()) missingFields.push("Müşteri Adresi");
      if (!detayHukukiYapi && !detayHukukiYapiId) missingFields.push("Hukuki Yapı");
      if (!detayCinsiyet || !detayCinsiyet.trim()) missingFields.push("Cinsiyet");
      if (!detayMeslek && !detayMeslekId && !detayMeslekUnvani.trim()) missingFields.push("Meslek / Meslek Ünvanı");

      // MASAK sınırı (5000 USD / döviz / TL / altın / TC-VKN) aşıldığında eksik detay bilgileri varsa
      // "Yine de Kaydet" yapılamaz; tüm zorunlu detay bilgilerinin girilmesi gerekir.
      if (missingFields.length > 0) {
        setMasakMissingFields(missingFields);
        setIsPendingDirectPrint(false);
        setShowMasakMissingModal(true);
        return;
      }

      setMasakMissingFields([]);

      // Tüm zorunlu detaylar doldurulduğunda kullanıcıdan MASAK limit onayı al
      if (!forceMasakApprove) {
        setIsPendingDirectPrint(andDirectPrint);
        setPendingPrinter(targetPrinter || null);
        setPendingCopies(targetCopies || 1);
        setShowMasakConfirmModal(true);
        return;
      }
    }

    try {
      // F10 ile Satış fişi kaydedilirken (arbitrajlı satış dahil) Para Üstü modalını aç:
      // Kullanıcı isterse alınan parayı girer, isterse tamamı nakit ödendiyse Enter ile geçer.
      const isSatisFisi = Number(tip) === 1;
      const paraUstuAktif = (user?.paraUstuVar ?? AuthService.getUser()?.paraUstuVar) !== false;
      let effectiveAlinanPara = isSatisFisi ? (Number(alinanPara) || 0) : 0;
      let effectiveParaUstu = isSatisFisi ? (Number(paraUstu) || 0) : 0;
      if (andDirectPrint && isSatisFisi && paraUstuAktif) {
        const puResult = await new Promise<{ alinanPara: number; paraUstu: number } | null>((resolve) => {
          setParaUstuPrompt({ resolve });
        });
        if (!puResult) {
          return;
        }
        effectiveAlinanPara = puResult.alinanPara;
        effectiveParaUstu = puResult.paraUstu;
        setAlinanPara(effectiveAlinanPara);
        setParaUstu(effectiveParaUstu);
      }

      setIsSaving(true);
      let finalIlId = (detayIlId && Number(detayIlId) > 0) ? Number(detayIlId) : undefined;
      if (!finalIlId && detayIl.trim()) {
        const matchIl = lookupData.ilList.find(
          (i) => i.ad.toLowerCase().trim() === detayIl.toLowerCase().trim() ||
            String(i.kod || "").trim() === detayIl.trim() ||
            String(i.id) === detayIl.trim()
        );
        if (matchIl) finalIlId = Number(matchIl.id);
      }

      let finalIlceId = (detayIlceId && Number(detayIlceId) > 0) ? Number(detayIlceId) : undefined;
      if (!finalIlceId && detayIlce.trim()) {
        const ilceSource = (lookupData.ilceList && lookupData.ilceList.length > 0) ? lookupData.ilceList : DEFAULT_ILCELER;
        const found = ilceSource.find(
          (x) => x.ad.toLowerCase().trim() === detayIlce.toLowerCase().trim() ||
            String(x.kod || "").trim() === detayIlce.trim() ||
            String(x.id) === detayIlce.trim()
        );
        if (found) finalIlceId = Number(found.id);
      }

      let finalPostaKoduId = (detayPostaKoduId && Number(detayPostaKoduId) > 0) ? Number(detayPostaKoduId) : undefined;
      if (!finalPostaKoduId && detayPostaKodu.trim()) {
        const pList = (lookupData.postaKoduList && lookupData.postaKoduList.length > 0) ? lookupData.postaKoduList : DEFAULT_POSTA_KODLARI;
        const foundPk = pList.find(
          (x) => String(x.kod).trim() === detayPostaKodu.trim() ||
            String(x.id) === detayPostaKodu.trim() ||
            x.ad.toLowerCase().includes(detayPostaKodu.toLowerCase().trim())
        );
        if (foundPk) finalPostaKoduId = Number(foundPk.id);
      }

      let finalBankaHesabiId = (detayBankaHesabiId && Number(detayBankaHesabiId) > 0) ? Number(detayBankaHesabiId) : undefined;
      // "Fiş banka hesabı seçme" yetkisi yoksa (müşteri kartından gelse de) banka hesabı kullanılmaz, TL vezneye girer
      if (!kYetki.bankaHesabiSecme) finalBankaHesabiId = undefined;
      else if (!finalBankaHesabiId && detayBankaHesabi.trim()) {
        const bList = (lookupData.bankaList && lookupData.bankaList.length > 0) ? lookupData.bankaList : cariList;
        const foundB = bList.find(
          (x) => String(x.kod || "").trim() === detayBankaHesabi.trim() ||
            (x.ad || "").toLowerCase().includes(detayBankaHesabi.toLowerCase().trim()) ||
            ((x as any).unvan || "").toLowerCase().includes(detayBankaHesabi.toLowerCase().trim()) ||
            String(x.id) === detayBankaHesabi.trim()
        );
        if (foundB) finalBankaHesabiId = Number(foundB.id);
      }

      let finalHukukiYapiId = (detayHukukiYapiId && Number(detayHukukiYapiId) > 0) ? Number(detayHukukiYapiId) : undefined;
      if (!finalHukukiYapiId && detayHukukiYapi.trim()) {
        const matchH = lookupData.hukukiYapiList.find(
          (h) => h.ad.toLowerCase().trim() === detayHukukiYapi.toLowerCase().trim() ||
            String(h.kod || "").trim() === detayHukukiYapi.trim() ||
            String(h.id) === detayHukukiYapi.trim()
        );
        if (matchH) finalHukukiYapiId = Number(matchH.id);
      }

      let finalYetkiliKisiId = (detayYetkiliKisiId && Number(detayYetkiliKisiId) > 0) ? Number(detayYetkiliKisiId) : undefined;
      if (!finalYetkiliKisiId && detayYetkiliKisi.trim()) {
        const foundY = cariList.find(
          (x) => (x.yetkiliKisi || "").toLowerCase().trim() === detayYetkiliKisi.toLowerCase().trim() ||
            (x.ad || "").toLowerCase().trim() === detayYetkiliKisi.toLowerCase().trim() ||
            String(x.kod || "").trim() === detayYetkiliKisi.trim()
        );
        if (foundY) finalYetkiliKisiId = Number(foundY.id);
      }

      let finalVergiDairesiId = (detayVergiDairesiId && Number(detayVergiDairesiId) > 0) ? Number(detayVergiDairesiId) : undefined;
      if (!finalVergiDairesiId && detayVergiDairesi.trim()) {
        const matchVd = lookupData.vergiDairesiList.find(
          (v) => v.ad.toLowerCase().trim() === detayVergiDairesi.toLowerCase().trim() ||
            String(v.kod || "").trim() === detayVergiDairesi.trim() ||
            String(v.id) === detayVergiDairesi.trim()
        );
        if (matchVd) finalVergiDairesiId = Number(matchVd.id);
      }

      let finalMeslekId = (detayMeslekId && Number(detayMeslekId) > 0) ? Number(detayMeslekId) : undefined;
      if (!finalMeslekId && detayMeslek.trim()) {
        const matchM = lookupData.meslekList.find(
          (m) => m.ad.toLowerCase().trim() === detayMeslek.toLowerCase().trim() ||
            String(m.kod || "").trim() === detayMeslek.trim() ||
            String(m.id) === detayMeslek.trim()
        );
        if (matchM) finalMeslekId = Number(matchM.id);
      }

      let finalUlkeId = (detayUlkeId && Number(detayUlkeId) > 0) ? Number(detayUlkeId) : undefined;
      if (!finalUlkeId && detayUlke.trim()) {
        const matchU = findUlkeByText(lookupData.ulkeList, detayUlke);
        if (matchU) finalUlkeId = Number(matchU.id);
      }

      let finalUyrukId = (detayUyrukId && Number(detayUyrukId) > 0) ? Number(detayUyrukId) : undefined;
      if (!finalUyrukId && detayUyruk.trim()) {
        const matchUy = findUlkeByText(lookupData.uyrukList, detayUyruk);
        if (matchUy) finalUyrukId = Number(matchUy.id);
      }

      const isAnonymous = isAnonymousCustomerName(unvan);

      const finalUnvan = isAnonymous ? DEFAULT_CUSTOMER_NAME : unvan.trim();

      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const liveTarih = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const liveSaat = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
      const formatIsoDate = (dStr?: string) => {
        if (!dStr) return liveTarih;
        const s = dStr.trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
        if (/^\d{1,2}\.\d{1,2}\.\d{4}/.test(s)) {
          const parts = s.split(/[. :]/);
          return `${parts[2]}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
        }
        const dt = new Date(s);
        if (!isNaN(dt.getTime())) {
          return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
        }
        return liveTarih;
      };

      // Gezinmeyle açılmış kayıtlı fiş veya elle tarih/saat değiştirilmiş yeni fiş kendi tarih/saatini korur
      const useFormTime = isDuzeltmeMode || !!fisId || manualTimeEditedRef.current;
      const finalTarih = useFormTime ? formatIsoDate(tarih) : liveTarih;
      const finalZaman = (useFormTime ? (saat || liveSaat) : liveSaat).trim().slice(0, 8);

        // Arbitraj Satırları (TODVZ_FIS_ARBITRAJ tablosu için ayrılmış liste)
        const rawArb = (savedArbitrajInfo?.result?.allLines && savedArbitrajInfo.result.allLines.length > 0)
          ? savedArbitrajInfo.result.allLines
          : (savedArbitrajInfo?.result?.lines || []);
        const validArbToSave = rawArb.filter((l: any) => {
          const hasKod = (l.kod || l.paraKodu) && String(l.kod || l.paraKodu).trim() !== "";
          const m = Number(parseDecimal(String(l.miktar || "0"))) || 0;
          const t = Number(parseDecimal(String(l.tutar || "0"))) || 0;
          return hasKod && (m > 0 || t > 0);
        }).map((l: any, idx: number) => {
          let pId = Number(l.paraId);
          if (!pId || pId <= 0) {
            const match = paraList.find((p) => p.kod.toUpperCase() === String(l.kod || l.paraKodu || "").toUpperCase());
            pId = match ? match.id : 1;
          }
          const m = Number(parseDecimal(String(l.miktar || "0"))) || 0;
          const k = Number(parseDecimal(String(l.kur || "0"))) || 0;
          const tutarVal = Number(parseDecimal(String(l.tutar || "0"))) || (m * k);
          return {
            satirNo: idx + 1,
            islemYonu: savedArbitrajInfo?.result?.islemYonu || (tip === 0 ? "satis" : "alis"),
            paraId: pId,
            paraKodu: l.kod || l.paraKodu || "",
            paraAdi: l.ad || l.paraAdi || l.kod || "",
            miktar: m,
            kur: k,
            tutar: tutarVal,
            komisyonOrani: Number(parseDecimal(String(l.komisyonOrani || "0"))) || 0,
            komisyon: Number(parseDecimal(String(l.komisyon || "0"))) || 0,
            bmvOrani: Number(parseDecimal(String(l.bmvOrani || "0"))) || 0,
            bmv: Number(parseDecimal(String(l.bmv || "0"))) || 0,
            kmvOrani: Number(parseDecimal(String(l.kmvOrani || "0"))) || 0,
            kmv: Number(parseDecimal(String(l.kmv || "0"))) || 0,
            isMaden: Boolean(l.isMaden),
            milyem: Number(l.milyem) || 1000,
            seriNo: l.seriNo || savedArbitrajInfo?.result?.seriNo || undefined,
            belgeNo: l.belgeNo || savedArbitrajInfo?.result?.belgeNo || undefined,
            ettn: l.ettn || undefined,
            girisKod: savedArbitrajInfo?.result?.girisPara?.kod || undefined,
            girisMiktar: savedArbitrajInfo?.result?.girisMiktar || undefined,
            cikisKod: savedArbitrajInfo?.result?.cikisPara?.kod || undefined,
            cikisMiktar: savedArbitrajInfo?.result?.cikisMiktar || undefined,
            parite: savedArbitrajInfo?.result?.parite || undefined,
            hedefTlTutar: savedArbitrajInfo?.result?.toplamTl || undefined,
            cariId: savedArbitrajInfo?.result?.cariId || cariKartId || null,
            cariKodu: savedArbitrajInfo?.result?.cariKodu || undefined,
            cariUnvan: savedArbitrajInfo?.result?.cariUnvan || undefined,
            vknTckn: savedArbitrajInfo?.result?.vknTckn || undefined,
            istatistikKodu: savedArbitrajInfo?.result?.istatistikKodu || undefined,
            detay: savedArbitrajInfo?.result?.detay || undefined,
          };
        });

        const effectiveMerkezUsdKuru = getMerkezUsdKuru(tip, kurTuru);
        const effectiveGiseUsdKuru = getGiseUsdKuru(tip, kurTuru);

        // Aynı Seri No veya Belge No başka bir fişte kayıtlı ise popup uyarısı göster ve kaydı durdur
        if (!resetNumbersFlagRef.current && (seriNo.trim() || belgeNo.trim())) {
          try {
            const chk = await DovizFisService.numaraKontrol({
              seriNo: seriNo.trim() || undefined,
              belgeNo: belgeNo.trim() || undefined,
              excludeId: fisId,
            });
            if (chk?.exists) {
              setMukerrerNoAlanlar({ seri: Boolean(chk.seriVar), belge: Boolean(chk.belgeVar) });
              setMukerrerNoModalMsg(chk.mesaj || "Girilen Seri No veya Belge No sistemde zaten kayıtlı!");
              setIsSaving(false);
              kayitKilidiRef.current = false;
              return;
            }
          } catch {
            // kontrol hatası kaydı engellemez
          }
        }

        const payload: SaveDovizFisPayload = {
          fisId: fisId || undefined,
          vezneId: activeVezneId,
          tip,
          tarih: finalTarih,
          zaman: finalZaman,
          merkezUsdKuru: effectiveMerkezUsdKuru,
          giseUsdKuru: effectiveGiseUsdKuru,
          seriNo: seriNo.trim() || undefined,
          belgeNo: belgeNo.trim() || undefined,
          gelisNedeni: gelisNedeni.trim() || undefined,
          isArbitraj: isArbitrajActive || validArbToSave.length > 0,
          arbitrajId: savedArbitrajInfo?.fisId || undefined,
          kurTuru,
          istatistikId: istatistikId || undefined,
          cariKartId: (cariKartId && Number(cariKartId) > 0) ? Number(cariKartId) : null,
          unvan: finalUnvan,
          kisilikTipi: isAnonymous ? 0 : (detayCariTipi === "Firma" ? 2 : 1),
          ulkeId: finalUlkeId,
          uyrukId: finalUyrukId,
          hukukiYapiId: finalHukukiYapiId,
          vergiDairesiId: finalVergiDairesiId,
          ilId: finalIlId,
          il: detayIl.trim() || undefined,
          ilceId: finalIlceId,
          ilce: detayIlce.trim() || undefined,
          postaKoduId: finalPostaKoduId,
          postaKodu: detayPostaKodu.trim() || undefined,
          cinsiyet: detayCinsiyet.trim() || undefined,
          meslekId: finalMeslekId,
          meslek: (detayMeslek.trim() || detayMeslekUnvani.trim()) || undefined,
          meslekUnvani: detayMeslekUnvani.trim() || undefined,
          calistigiKurum: detayCalistigiKurum.trim() || undefined,
          bankaHesabiId: finalBankaHesabiId,
          vergiKimlikNo: vergiKimlikNo.trim() || undefined,
          pasaportNo: detayPasaportNo.trim() || undefined,
          babaAdi: detayBabaAdi.trim() || undefined,
          anneAdi: detayAnneAdi.trim() || undefined,
          adres: detayAdres.trim() || undefined,
          telefonNo: detayTelefon.trim() || undefined,
          eposta: detayEposta.trim() || undefined,
          vekilTuru: detayVekil === "Var" ? 1 : 0,
          vekilKisilikTipi: detayVekilTipi === "Firma" ? 2 : 1,
          vekilAdi: detayVekilAdi.trim() || undefined,
          vekilKimlikNo: detayVekilKimlikNo.trim() || undefined,
          dogumTarihi: detayDogumTarihi.trim() ? formatIsoDate(detayDogumTarihi) : undefined,
          dogumYeri: detayDogumYeri.trim() || undefined,
          kimlikSeriNo: detayKimlikSeriNo.trim() || undefined,
          kimlikGecerlilikTarihi: detayGecerlilikTarihi.trim() ? formatIsoDate(detayGecerlilikTarihi) : undefined,
          sirketTuru: detaySirketTuru ? Number(detaySirketTuru) || undefined : undefined,
          dernekAmaci: detayDernekAmaci.trim() || undefined,
          // Boş da gönderilir: notu silmek kayıtta da silsin
          eBelgeNot: detayEBelgeNot.trim(),
          yetkiliKisi: detayYetkiliKisi.trim() || undefined,
          yetkiliKisiId: finalYetkiliKisiId,
          kimlikBelgeTuru: detayKimlikBelgeTuru || undefined,
          kimlikDegistirmeNedeni: detayKimlikDegistirmeNedeni.trim() || undefined,
          kimlikBelgeData: detayKimlikBelgeData || undefined,
          kimlikBelgeMime: detayKimlikBelgeMime || undefined,
          kimlikBelgeDosyaAdi: detayKimlikBelgeDosyaAdi || undefined,
          kimlikKaynagi: detayKimlikKaynagi.trim() || undefined,
          masakListesindeVar: (masakResult.matches && masakResult.matches.length > 0) ? true : false,
          gmBeyannameNo: gmBeyannameNo.trim() || undefined,
          gmBeyannameTarih: (gmBeyannameTarih.trim() && !gmBeyannameTarih.startsWith("1899") && !gmBeyannameTarih.startsWith("1900") && !gmBeyannameTarih.startsWith("0001")) ? formatIsoDate(gmBeyannameTarih) : undefined,
          gmDovizSayi: gmDovizSayi.trim() || undefined,
          gmDovizTarih: (gmDovizTarih.trim() && !gmDovizTarih.startsWith("1899") && !gmDovizTarih.startsWith("1900") && !gmDovizTarih.startsWith("0001")) ? formatIsoDate(gmDovizTarih) : undefined,
          gmTeyitSayi: gmTeyitSayi.trim() || undefined,
          gmTeyitTarih: (gmTeyitTarih.trim() && !gmTeyitTarih.startsWith("1899") && !gmTeyitTarih.startsWith("1900") && !gmTeyitTarih.startsWith("0001")) ? formatIsoDate(gmTeyitTarih) : undefined,
          gmFaturaNo: gmFaturaNo.trim() || undefined,
          toplamTutar: Number(totalTutar) || 0,
          odemeTutari: (bankaDagitimSatirlari.length > 0 && vezneNakitTutari !== null) ? vezneNakitTutari : (Number(sonToplam) || 0),
          alinanPara: effectiveAlinanPara,
          paraUstu: effectiveParaUstu,
          bankaAciklama: bankaAciklama.trim() || undefined,
          yuvarlama: 0,
          satirlar: validLines.map((l, idx) => {
            let pId = Number(l.paraId);
            if (!pId || pId <= 0) {
              const match = paraList.find((p) => p.kod.toUpperCase() === (l.paraKodu || "").toUpperCase());
              pId = match ? match.id : 1;
            }
            const m = parseMiktar(l.miktar);
            const k = parseKur(l.kur);
            const tutarNum = parseDecimal(l.tutar || "0");
            return {
              satirNo: idx,
              paraId: pId,
              paraKodu: l.paraKodu || "",
              paraAdi: l.paraAdi || "",
              miktar: m,
              kur: k,
              iscilik: 0,
              giseKuru: k,
              tutar: tutarNum > 0 ? tutarNum : (m * k),
              komisyonOrani: Number(parseDecimal(l.komisyonOrani || "0")) || 0,
              komisyon: Number(parseDecimal(l.komisyon || "0")) || 0,
              bmvOrani: Number(parseDecimal(l.bmvOrani || "0")) || 0,
              bmv: Number(parseDecimal(l.bmv || "0")) || 0,
              kmvOrani: Number(parseDecimal(l.kmvOrani || "0")) || 0,
              kmv: Number(parseDecimal(l.kmv || "0")) || 0,
              kdvOrani: 0,
              kdv: 0,
              seriNo: resetNumbersFlagRef.current ? undefined : (l.seriNo || undefined),
              belgeNo: resetNumbersFlagRef.current ? undefined : (l.belgeNo || undefined),
              ettn: resetNumbersFlagRef.current ? undefined : (l.ettn || undefined),
            };
          }),
          arbitrajSatirlar: validArbToSave,
          ...(resetNumbersFlagRef.current ? { resetNumbers: true } : {}),
        };

        const saved = await DovizFisService.saveFis(payload);
        resetNumbersFlagRef.current = false;
        vezneSync.notifyVezneChanged({ source: "doviz", fisId: saved.fisId });

      await fetchVezneBalances(vezneId);
      const rawFresh = await DovizFisService.getFisList({ limit: 500 });
      setSavedFisList(rawFresh);

      const usdPara = paraList.find((p) => p.kod?.toUpperCase() === "USD");
      const baseMainList = (saved.satirlar && saved.satirlar.length > 0 ? saved.satirlar : lines);
      const validMainList = baseMainList.filter((l: any) => {
        const hasKod = (l.paraKodu || l.kod) && String(l.paraKodu || l.kod).trim() !== "";
        const m = parseDecimal(l.miktar);
        const t = parseDecimal(l.tutar);
        return hasKod && (m > 0 || t > 0);
      });

      const singleArbSnapshot = (validArbToSave || []).slice(0, 1);
      const arbKod = String(singleArbSnapshot[0]?.paraKodu || (singleArbSnapshot[0] as any)?.kod || "").toUpperCase();
      const filteredMainList = isArbitrajActive
        ? validMainList.filter((l: any) => String(l.paraKodu || l.kod || "").toUpperCase() !== arbKod).slice(0, 1)
        : validMainList;

      const baseMainToUse = filteredMainList.length > 0 ? filteredMainList : validMainList.slice(0, isArbitrajActive ? 1 : undefined);

      const mappedMainSnapshotLines = baseMainToUse.map((l: any, idx: number) => ({
        paraKodu: l.paraKodu || l.kod,
        paraAdi: l.paraAdi || l.ad || l.kod,
        miktar: l.miktar,
        kur: l.kur,
        tutar: l.tutar,
        bmv: l.bmv,
        kmv: l.kmv,
        kmvOrani: l.kmvOrani,
        komisyon: l.komisyon,
        seriNo: (l.seriNo && l.seriNo !== (saved.seriNo || "")) ? l.seriNo : (saved.seriNo ? incrementDocNo(saved.seriNo, idx) : ""),
        belgeNo: (l.belgeNo && l.belgeNo !== (saved.belgeNo || "")) ? l.belgeNo : (saved.belgeNo ? incrementDocNo(saved.belgeNo, idx) : ""),
        ettn: l.ettn,
        tip: tip,
        islemYonu: tip === 1 ? "satis" : "alis",
        isArbitraj: false,
      }));

      const arbTip = savedArbitrajInfo?.tip !== undefined ? savedArbitrajInfo.tip : (tip === 0 ? 1 : 0);
      const mappedArbSnapshotLines = singleArbSnapshot.map((a: any, idx: number) => {
        const actualIdx = mappedMainSnapshotLines.length + idx;
        const rowSeriNo = (a.seriNo && a.seriNo !== (saved.seriNo || "")) ? a.seriNo : (saved.seriNo ? incrementDocNo(saved.seriNo, actualIdx) : "");
        const rowBelgeNo = (a.belgeNo && a.belgeNo !== (saved.belgeNo || "")) ? a.belgeNo : (saved.belgeNo ? incrementDocNo(saved.belgeNo, actualIdx) : "");
        const rowTip = a.tip !== undefined && a.tip !== null
          ? Number(a.tip)
          : (a.islemYonu ? (a.islemYonu === "satis" ? 1 : 0) : arbTip);
        return {
          paraKodu: a.paraKodu || a.kod,
          paraAdi: a.paraAdi || a.ad || a.paraKodu || a.kod,
          miktar: a.miktar,
          kur: a.kur,
          tutar: a.tutar,
          bmv: a.bmv,
          kmv: a.kmv,
          kmvOrani: a.kmvOrani,
          komisyon: a.komisyon,
          seriNo: rowSeriNo,
          belgeNo: rowBelgeNo,
          ettn: a.ettn,
          tip: rowTip,
          islemYonu: rowTip === 1 ? "satis" : "alis",
          isArbitraj: true,
        };
      });

      const currentSnapshot = {
        fisId: saved.fisId || fisId,
        tip,
        tarih: finalTarih,
        saat: finalZaman,
        seriNo: saved.seriNo || seriNo,
        belgeNo: saved.belgeNo || belgeNo,
        unvan: finalUnvan,
        vergiKimlikNo,
        detayIl,
        detayIlce,
        detayUyruk,
        detayPasaportNo,
        detayMeslek,
        detayCariTipi,
        gelisNedeni: saved.gelisNedeni || payload.gelisNedeni || gelisNedeni || undefined,
        isArbitraj: isArbitrajActive || validArbToSave.length > 0,
        vezneKod,
        istatistikId: saved.istatistikId ?? istatistikId,
        istatistikKodu,
        lines: [...mappedMainSnapshotLines, ...mappedArbSnapshotLines],
        toplamTutar: totalTutar,
        totalMasraf: totalMasraf,
        sonToplam: sonToplam,
        odemeTutari: sonToplam,
        alinanPara: effectiveAlinanPara,
        paraUstu: effectiveParaUstu,
        bsmvTutari: calculatedBsmv,
        kmvTutari: totalKmv,
        komisyonTutari: totalKomisyon,
        giseUsdKuru: usdPara ? resolveCurrencyRate(usdPara, tip, kurTuru) : 1,
      };
      setPrintSnapshot(currentSnapshot);

      let yazdirmaHatasi: string | null = null;
      if (andDirectPrint) {
        let printerToUse: YaziciItem | null = targetPrinter || null;
        let copiesToUse: number = targetCopies || 1;
        let isPos = true;
        let resolvedEffectiveName: string | null = null;

        // Kullanıcının modalda daha önce seçtiği veya bilgisayara tanımlı yerel yazıcı
        const termUUID = PrinterService.getTerminalUUID();
        const savedTermPrinter =
          localStorage.getItem(`likya_terminal_printer_${termUUID}`) ||
          localStorage.getItem("likya_last_selected_printer") ||
          localStorage.getItem("likya_terminal_last_printer");

        if (printerToUse) {
          isPos = true;
          resolvedEffectiveName = printerToUse.cihazAdi || printerToUse.ad || null;
          if (!targetCopies && printerToUse.kopyaSayisi && Number(printerToUse.kopyaSayisi) > 0) {
            copiesToUse = Number(printerToUse.kopyaSayisi);
          }
        } else if (savedTermPrinter) {
          resolvedEffectiveName = savedTermPrinter;
        } else {
          const resolved = resolveEffectivePrinter({
            pageType: "doviz",
            tip,
            vezne: vezneList.find((v) => v.id === vezneId) || (vezneList.length > 0 ? vezneList[0] : null),
            user,
            printers,
          });
          printerToUse = resolved.printer;
          resolvedEffectiveName = resolved.printer?.cihazAdi || resolved.printer?.ad || resolved.printerName || null;
          copiesToUse = resolved.kopyaSayisi || 1;
        }

        // Fiş firmanın şablonundan basılır (önizlemeyle aynı düzen; docs/FIS_TASARIM_YOL_HARITASI.md).
        // Vezne tanımlarında "Müşteri tanı formu yazıcısı" seçiliyse F10'da 2 yazıcılı "Yazıcı sorma" ekranı açılır.
        const activeVezneObj = vezneList.find((v) => v.id === vezneId) || (vezneList.length > 0 ? vezneList[0] : null);
        const hasMusteriTaniPrinter = Boolean(
          activeVezneObj?.musteriTaniFormuYaziciVar && activeVezneObj?.musteriTaniFormuYaziciId
        );

        let selectedTaniPrinterId: number | null = null;
        let shouldPrintFis = true;
        if (hasMusteriTaniPrinter) {
          const defaultFisPrinterId =
            printerToUse?.id ??
            (resolvedEffectiveName
              ? printers.find((p) => p.cihazAdi === resolvedEffectiveName || p.ad === resolvedEffectiveName)?.id ?? null
              : null);
          const secim = await new Promise<MusteriTaniYaziciSecimSonucu | null>((resolve) => {
            setTaniYaziciPrompt({
              defaultFisYaziciId: defaultFisPrinterId,
              defaultMusteriTaniYaziciId: Number(activeVezneObj!.musteriTaniFormuYaziciId),
              musteriUnvan:
                unvan && !unvan.toUpperCase().includes("İSİM BEYAN EDİLMEMİŞTİR") && !unvan.toUpperCase().includes("ISIM BEYAN EDILMEMISTIR")
                  ? unvan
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
                printerToUse = pObj;
                resolvedEffectiveName = pObj.cihazAdi || pObj.ad || resolvedEffectiveName;
              }
            }
            selectedTaniPrinterId = secim.musteriTaniYaziciId;
          }
        }

        if (shouldPrintFis) {
          try {
            const fisCikti = await dovizFisleriHtml({ ...currentSnapshot, dovizKurusSayisi, kurKurusSayisi, tlKurusSayisi });
            const sonuc = await fisiYazdir(fisCikti, {
              printerName: resolvedEffectiveName || printerToUse?.cihazAdi || printerToUse?.ad || null,
              copies: copiesToUse,
              isPos: true,
            });
            if (!sonuc.success) yazdirmaHatasi = sonuc.message;
          } catch (printErr: any) {
            yazdirmaHatasi = printErr?.message || "Fiş yazdırılamadı.";
          }
        }

        // 2. Yazıcı: Müşteri Tanı Formu (Gerçek / Tüzel / Dernek-Vakıf-Sendika otomatik)
        if (shouldPrintFis && selectedTaniPrinterId) {
          try {
            await printMusteriTaniFormu({
              input: {
                cariKartId,
                unvan,
                vergiKimlikNo,
                kisilikTipi: detayCariTipi === "Firma" ? 1 : 0,
                hukukiYapiId: detayHukukiYapiId,
                hukukiYapiAdi: detayHukukiYapi,
                dernekAmaci: detayDernekAmaci,
                yetkiliKisi: detayYetkiliKisi,
                adres: detayAdres,
                ilce: detayIlce,
                il: detayIl,
                telefon: detayTelefon,
                eposta: detayEposta,
                dogumTarihi: detayDogumTarihi,
                dogumYeri: detayDogumYeri,
                anneAdi: detayAnneAdi,
                babaAdi: detayBabaAdi,
                uyruk: detayUyruk || detayUlke,
                pasaportNo: detayPasaportNo,
                cinsiyet: detayCinsiyet,
                meslek: detayMeslek,
                meslekUnvani: detayMeslekUnvani,
                calistigiKurum: detayCalistigiKurum,
                vergiDairesi: lookupData.vergiDairesiList?.find((v: any) => v.id === detayVergiDairesiId)?.ad || "",
                companyDefinitions,
                tarih,
              },
              printerId: selectedTaniPrinterId,
            });
          } catch {
            // Müşteri tanı formu yazdırma hatası fiş kaydını geri almaz
          }
        }
      }
      if (andDirectPrint && yazdirmaHatasi) {
        setNotification({
          type: "warning",
          message: `⚠️ Döviz Fişi (${saved.seriNo || saved.belgeNo || saved.fisId}) ${isDuzeltmeMode ? "güncellendi" : "kaydedildi"} ANCAK YAZICIDAN ÇIKTI ALINAMADI: ${yazdirmaHatasi}`,
        });
      } else {
        setNotification({
          type: "success",
          message: isEscYeniFisModu
            ? (isDuzeltmeMode
                ? `✅ Döviz Fişi (${saved.seriNo || saved.belgeNo || saved.fisId}) Başarıyla Güncellendi.${andDirectPrint ? " Doğrudan yazıcıya iletildi." : ""} Yeni fiş için ESC veya Ctrl+N tuşuna basınız.`
                : `✅ Döviz Fişi (${saved.seriNo || saved.belgeNo || saved.fisId}) Başarıyla Kaydedildi.${andDirectPrint ? " Doğrudan yazıcıya iletildi." : ""} Yeni fiş için ESC veya Ctrl+N tuşuna basınız.`)
            : (isDuzeltmeMode
                ? `✅ Döviz Fişi (${saved.seriNo || saved.belgeNo || saved.fisId}) Başarıyla Güncellendi.${andDirectPrint ? " Doğrudan yazıcıya iletildi." : ""}`
                : `✅ Döviz Fişi (${saved.seriNo || saved.belgeNo || saved.fisId}) Başarıyla Kaydedildi.${andDirectPrint ? " Doğrudan yazıcıya iletildi." : ""} Yeni fiş kaydına geçildi.`),
        });
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
      if (await ebFis.kaydedildi(saved.fisId)) return;
      if (isEscYeniFisModu || (isDuzeltmeMode && andDirectPrint)) {
        // ESC modunda veya düzeltme sayfasında F10 ile kaydedilip yazdırılınca aynı fişte kalınır, sayfa sıfırlanmaz
        if (isEscYeniFisModu) {
          setEscIslemTamamlandi(Date.now());
        }
        if (saved.fisId) {
          setFisId(saved.fisId);
        }
        if (saved.belgeNo) {
          setBelgeNo(saved.belgeNo);
        }
        if (saved.seriNo) {
          setSeriNo(saved.seriNo);
        }
      } else {
        // Kayıt sayfasında veya normal kayıtta (Devam Et modu) sayfa sıfırlansın / temizlensin
        resetForm();
        setArbitrajActiveInfo(null);
        applyDefaultIstatistik(tip, statisticList, companyDefinitions, user);
        focusTipSelect();
      }
    } catch (err: any) {
      console.error("Döviz Fişi Kaydetme Hatası:", err);
      let userFriendlyMsg = "Fiş kaydedilirken bir hata oluştu.";

      if (err?.response?.data?.message) {
        userFriendlyMsg = err.response.data.message;
      } else if (err?.message) {
        userFriendlyMsg = err.message;
      }

      // Convert any leftover technical database/code jargon to friendly messages
      if (userFriendlyMsg.includes("ISKELE") || userFriendlyMsg.includes("Invalid object name") || userFriendlyMsg.includes("TODVZ_")) {
        userFriendlyMsg = "Veritabanı kayıt işlemi sırasında bir tablo hatası oluştu. Lütfen satırları kontrol edip tekrar deneyiniz.";
      } else if (userFriendlyMsg.includes("Network Error") || userFriendlyMsg.includes("Failed to fetch") || userFriendlyMsg.includes("ECONNREFUSED")) {
        userFriendlyMsg = "Sunucu bağlantısı kurulamadı. Lütfen sunucunun ve internet bağlantınızın açık olduğunu kontrol ediniz.";
      }

      setNotification({
        type: "danger",
        message: userFriendlyMsg,
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setIsSaving(false);
    }
  };

  // Çift kayıt engeli: ilk kayıt (yazdırma dahil) bitene kadar ikinci çağrı yok sayılır; kilit finally'de mutlaka bırakılır
  // (PerakendeFisiPage isSubmittingRef gibi; ortak alan denetimi 19.11.2026, #35)
  const handleToolbarSave = async (...args: Parameters<typeof handleToolbarSaveIc>) => {
    if (kayitKilidiRef.current) return;
    kayitKilidiRef.current = true;
    setIsSaving(true);
    try {
      await handleToolbarSaveIc(...args);
    } finally {
      kayitKilidiRef.current = false;
      setIsSaving(false);
    }
  };

  // Seçili istatistik kodunun fiş dizayn tipi 1 (Gayri Resmi) ise F- Döviz Fişi Düzeltme'de F2/buton Silme olarak çalışır; değilse İptal olarak çalışır.
  const activeStatForF2 =
    statisticList.find(
      (s) =>
        (istatistikId != null && Number(s.id) === Number(istatistikId)) ||
        (istatistikKodu.trim() !== "" &&
          String(s.kod || "").trim().toLowerCase() === istatistikKodu.trim().toLowerCase())
    ) || selectedStatistic;
  const activeFisDizaynTipiForF2 = Number(
    activeStatForF2?.fisDizaynTipi ??
      (activeStatForF2 as any)?.FIS_DIZAYN_TIPI ??
      istatistikFisDizaynTipi ??
      0
  );
  const isSilmeModeForFis = isDuzeltmeMode && activeFisDizaynTipiForF2 === 1;

  const handleOpenDeleteOrIptal = (requestedMode: "delete" | "iptal" | "choose") => {
    if (isRecordLockedByUser) {
      setNotification({
        type: "warning",
        message: requestedMode === "delete"
          ? "Bu fiş başka bir kullanıcıya aittir; silinemez."
          : "Bu fiş başka bir kullanıcıya aittir; iptal edilemez.",
      });
      return;
    }
    if (!fisId) {
      setNotification({
        type: "warning",
        message: requestedMode === "delete" ? "Silinecek kayıt seçili değil." : "İptal edilecek kayıt seçili değil.",
      });
      return;
    }
    if (requestedMode === "iptal") {
      if (iptal) {
        setNotification({
          type: "warning",
          message: "Bu döviz fişi zaten iptal edilmiş.",
        });
        return;
      }
      if (ebelgeIptalKilidi === "IPTAL_EDILIYOR") {
        setNotification({ type: "warning", message: ebelgeIptalKilidiYazisi(ebelgeIptalKilidi) });
        return;
      }
    }
    setDeleteModalMode(requestedMode);
    setShowDeleteConfirmModal(true);
  };

  const confirmExecuteAction = async (action: "delete" | "iptal") => {
    setShowDeleteConfirmModal(false);
    if (!fisId) return;

    if (action === "delete") {
      try {
        await DovizFisService.deleteFis(fisId);
        setNotification({
          type: "success",
          message: iptal
            ? "İptal edilmiş döviz fişi kalıcı olarak silindi."
            : "Döviz fişi kalıcı olarak silindi ve tutarları vezneden düşüldü.",
        });
        vezneSync.notifyVezneChanged({ source: "doviz_sil", fisId });
        await fetchVezneBalances(vezneId);
        const rawFresh = await DovizFisService.getFisList({ limit: 100 });
        setSavedFisList(rawFresh);
        if (rawFresh && rawFresh.length > 0) {
          const nextIdx = Math.min(Math.max(currentIndex, 0), rawFresh.length - 1);
          setCurrentIndex(nextIdx);
          await loadFisById(rawFresh[nextIdx].fisId);
        } else {
          setCurrentIndex(-1);
          resetForm();
        }
      } catch (err: any) {
        setNotification({
          type: "danger",
          message: "Fiş silinirken hata oluştu: " + (err?.message || err),
        });
      }
      return;
    }

    if (iptal) {
      setNotification({
        type: "warning",
        message: "Bu döviz fişi zaten iptal edilmiş.",
      });
      return;
    }

    try {
      const updated = await DovizFisService.iptalFis(fisId);
      const e = updated?.ebelgeIptal;
      if (e?.durum === "IPTAL_EDILIYOR") {
        // Önce ICE, sonra fiş (K3): sonuç gelince fiş kendiliğinden iptal edilir; o zamana kadar kilitli
        setEbelgeIptalKilidi("IPTAL_EDILIYOR");
        setIsLocked(true);
        setNotification({ type: "warning", message: e.mesaj });
        return;
      }
      setIptal(true);
      setEbelgeIptalKilidi(null);
      setIptalTarihi(updated?.iptalTarihi || new Date().toISOString());
      setNotification({
        type: "success",
        message: e?.mesaj && e.mesaj !== "Fiş iptal edildi."
          ? `${e.mesaj} Tutarları vezneden düşüldü.`
          : "Döviz fişi iptal edildi ve tutarları vezneden düşüldü.",
      });
      vezneSync.notifyVezneChanged({ source: "doviz_iptal", fisId });
      await fetchVezneBalances(vezneId);
      const rawFresh = await DovizFisService.getFisList({ limit: 100 });
      setSavedFisList(rawFresh);
    } catch (err: any) {
      setNotification({
        type: "danger",
        message: "Fiş iptal edilirken hata oluştu: " + (err?.message || err),
      });
    }
  };

  const handleFirst = async () => {
    try {
      const rawFresh = await DovizFisService.getFisList({ limit: 500 });
      if (rawFresh && rawFresh.length > 0) {
        setSavedFisList(rawFresh);
        const idx = 0;
        setCurrentIndex(idx);
        await loadFisById(rawFresh[idx].fisId);
        return;
      }
    } catch {
      // fallback
    }
    if (savedFisList.length === 0) return;
    const idx = 0;
    setCurrentIndex(idx);
    await loadFisById(savedFisList[idx].fisId);
  };

  const handlePrev = async () => {
    let list = savedFisList;
    if (list.length === 0) {
      try {
        const fresh = await DovizFisService.getFisList({ limit: 500 });
        if (fresh && fresh.length > 0) {
          setSavedFisList(fresh);
          list = fresh;
        }
      } catch {
        // ignore
      }
    }
    if (list.length === 0) return;
    const nextIdx = currentIndex < 0 ? list.length - 1 : Math.max(0, currentIndex - 1);
    setCurrentIndex(nextIdx);
    await loadFisById(list[nextIdx].fisId);
  };

  const handleNext = async () => {
    let list = savedFisList;
    if (list.length === 0) {
      try {
        const fresh = await DovizFisService.getFisList({ limit: 500 });
        if (fresh && fresh.length > 0) {
          setSavedFisList(fresh);
          list = fresh;
        }
      } catch {
        // ignore
      }
    }
    if (list.length === 0) return;
    const nextIdx = currentIndex < 0 ? 0 : Math.min(list.length - 1, currentIndex + 1);
    setCurrentIndex(nextIdx);
    await loadFisById(list[nextIdx].fisId);
  };

  const handleLast = async () => {
    try {
      const rawFresh = await DovizFisService.getFisList({ limit: 500 });
      if (rawFresh && rawFresh.length > 0) {
        setSavedFisList(rawFresh);
        const idx = rawFresh.length - 1;
        setCurrentIndex(idx);
        await loadFisById(rawFresh[idx].fisId);
        return;
      }
    } catch {
      // fallback
    }
    if (savedFisList.length === 0) return;
    const idx = savedFisList.length - 1;
    setCurrentIndex(idx);
    await loadFisById(savedFisList[idx].fisId);
  };

  // ─── Arbitraj Sonucunu Döviz Fişine Aktarma (F7) ──────────────────────────
  const handleApplyArbitrajToDovizFis = useCallback(
    (result: ArbitrajApplyResult) => {
      setIsArbitrajState(true);
      setLines((prev) => (prev.length > 1 ? prev.slice(0, 1) : prev));
      if (result.gelisNedeni !== undefined) {
        const cleanGn = (result.gelisNedeni || "").trim();
        setGelisNedeni(cleanGn.toLowerCase() === "arbitraj" ? "" : cleanGn);
      }
      setTip(result.islemYonu === "alis" ? 0 : 1);
      setSavedArbitrajInfo({
        fisId: null,
        seriNo: "ARB",
        belgeNo: "",
        tutar: result.toplamTl || 0,
        tip: result.islemYonu === "alis" ? 0 : 1,
        result: result,
      });

      setNotification({
        type: "success",
        message: `Arbitraj işlemi (${result.girisPara?.kod || ""} -> ${result.cikisPara?.kod || ""}) fişe aktarıldı.`,
      });
    },
    []
  );

  // ─── Arbitraj Fişini Doğrudan Kaydet ve Yazdır (F10) ──────────────────────
  const handleSaveArbitrajDirectAndPrint = useCallback(
    async (result: ArbitrajApplyResult, shouldPrint: boolean = true) => {
      const isAlis = result.islemYonu === "alis";
      const arbitrajTip = isAlis ? 0 : 1;

      // Arbitraj satırlarını oluştur - yalnızca geçerli ve dolu satırlar
      const rawLines = (result.allLines && result.allLines.length > 0 ? result.allLines : result.lines) || [];
      const validArbLines = rawLines.filter((l: any) => {
        const hasKod = l.kod && String(l.kod).trim() !== "";
        const m = Number(parseDecimal(String(l.miktar || "0"))) || 0;
        const t = Number(parseDecimal(String(l.tutar || "0"))) || 0;
        return hasKod && (m > 0 || t > 0);
      });

      if (validArbLines.length === 0) {
        throw new Error("Lütfen geçerli en az bir döviz/maden satırı giriniz.");
      }

      const arbSatirlar = validArbLines.map((l: any, idx: number) => {
        let pId = l.paraId;
        if (!pId || pId <= 0) {
          const matched = paraList.find((p) => p.kod.toUpperCase() === (l.kod || "").toUpperCase());
          pId = matched ? matched.id : 1;
        }
        const m = Number(parseDecimal(String(l.miktar || "0"))) || 0;
        const k = Number(parseDecimal(String(l.kur || "0"))) || 0;
        const tutarVal = Number(parseDecimal(String(l.tutar || "0"))) || m * k;

        return {
          satirNo: idx + 1,
          islemYonu: l.islemYonu || result.islemYonu || (isAlis ? "alis" : "satis"),
          paraId: pId,
          paraKodu: l.kod,
          paraAdi: l.ad || l.kod,
          miktar: m,
          kur: k,
          tutar: tutarVal,
          komisyonOrani: Number(parseDecimal(String(l.komisyonOrani || "0"))) || 0,
          komisyon: Number(parseDecimal(String(l.komisyon || "0"))) || 0,
          bmvOrani: Number(parseDecimal(String(l.bmvOrani || "0"))) || 0,
          bmv: Number(parseDecimal(String(l.bmv || "0"))) || 0,
          kmvOrani: Number(parseDecimal(String(l.kmvOrani || "0"))) || 0,
          kmv: Number(parseDecimal(String(l.kmv || "0"))) || 0,
          kdvOrani: 0,
          kdv: 0,
          seriNo: l.seriNo,
          belgeNo: l.belgeNo,
          ettn: l.ettn,
        };
      });

      const totalT = arbSatirlar.reduce((acc, r) => acc + r.tutar, 0);
      const totalKom = arbSatirlar.reduce((acc, r) => acc + (r.komisyon || 0), 0);
      const totalB = arbSatirlar.reduce((acc, r) => acc + (r.bmv || 0), 0);
      const totalK = arbSatirlar.reduce((acc, r) => acc + (r.kmv || 0), 0);
      const totalM = totalB + totalK + totalKom;
      const sonT = isAlis ? totalT - totalM : totalT + totalM;

      const now = new Date();
      const arbLiveTarih = yerelGun(now);
      const arbLiveSaat = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const useArbFormTime = isDuzeltmeMode || !!fisId || manualTimeEditedRef.current;
      const finalTarih = useArbFormTime ? (tarih || arbLiveTarih) : arbLiveTarih;
      const finalZaman = (useArbFormTime ? (saat || arbLiveSaat) : arbLiveSaat).trim().slice(0, 8);

      let effectiveMainFisId: number | undefined = (fisId && fisId > 0) ? fisId : undefined;

      // Ana fiş ürün satırlarını hazırla (Normal ürünler kesinlikle TODVZ_FIS_SATIRI tablosunda kalır)
      const validMainLines = lines.filter((l) => {
        const hasKod = l.paraKodu && String(l.paraKodu).trim() !== "";
        const m = Number(parseDecimal(String(l.miktar || "0"))) || 0;
        const t = Number(parseDecimal(String(l.tutar || "0"))) || 0;
        return hasKod && (m > 0 || t > 0);
      });

      const finalMainSatirlar = validMainLines.map((l, idx) => {
        let pId = Number(l.paraId);
        if (!pId || pId <= 0) {
          const match = paraList.find((p) => p.kod.toUpperCase() === (l.paraKodu || "").toUpperCase());
          pId = match ? match.id : 1;
        }
        const m = parseMiktar(l.miktar);
        const k = parseKur(l.kur);
        const tutarNum = parseDecimal(l.tutar || "0");
        return {
          satirNo: idx,
          paraId: pId,
          paraKodu: l.paraKodu || "",
          paraAdi: l.paraAdi || "",
          miktar: m,
          kur: k,
          iscilik: 0,
          giseKuru: k,
          tutar: tutarNum > 0 ? tutarNum : m * k,
          komisyonOrani: Number(parseDecimal(l.komisyonOrani || "0")) || 0,
          komisyon: Number(parseDecimal(l.komisyon || "0")) || 0,
          bmvOrani: Number(parseDecimal(l.bmvOrani || "0")) || 0,
          bmv: Number(parseDecimal(l.bmv || "0")) || 0,
          kmvOrani: Number(parseDecimal(l.kmvOrani || "0")) || 0,
          kmv: Number(parseDecimal(l.kmv || "0")) || 0,
          kdvOrani: 0,
          kdv: 0,
          seriNo: l.seriNo || undefined,
          belgeNo: l.belgeNo || undefined,
          ettn: l.ettn || undefined,
        };
      });

      let mainYetkiliId = (detayYetkiliKisiId && Number(detayYetkiliKisiId) > 0) ? Number(detayYetkiliKisiId) : undefined;
      if (!mainYetkiliId && detayYetkiliKisi.trim()) {
        const foundY = cariList.find(
          (x) => (x.yetkiliKisi || "").toLowerCase().trim() === detayYetkiliKisi.toLowerCase().trim() ||
            (x.ad || "").toLowerCase().trim() === detayYetkiliKisi.toLowerCase().trim() ||
            String(x.kod || "").trim() === detayYetkiliKisi.trim()
        );
        if (foundY) mainYetkiliId = Number(foundY.id);
      }

      const targetGelisNedeni = (result.gelisNedeni !== undefined && result.gelisNedeni !== null)
        ? String(result.gelisNedeni).trim()
        : gelisNedeni.trim();
      const cleanGelisNedeni = targetGelisNedeni.toLowerCase() === "arbitraj" ? undefined : (targetGelisNedeni || undefined);

      const payload: SaveDovizFisPayload = {
        fisId: fisId || undefined,
        vezneId,
        tip,
        tarih: finalTarih,
        zaman: finalZaman,
        seriNo: seriNo.trim() || undefined,
        belgeNo: belgeNo.trim() || undefined,
        gelisNedeni: cleanGelisNedeni,
        isArbitraj: true,
        kurTuru: 0,
        istatistikId: istatistikId || undefined,
        cariKartId: cariKartId || null,
        unvan: unvan.trim() || DEFAULT_CUSTOMER_NAME,
        vergiKimlikNo: vergiKimlikNo.trim() || "",
        kisilikTipi: 0,
        toplamTutar: Number(totalTutar) || 0,
        odemeTutari: Number(sonToplam) || 0,
        kmvUygulamaSekli: companyDefinitions?.KMV_UYGULAMA_SEKLI ?? 3,
        kullaniciId: user?.id ? Number(user.id) || undefined : undefined,
        satirlar: finalMainSatirlar, // Normal ürünler TODVZ_FIS_SATIRI tablosunda kalır
        arbitrajSatirlar: arbSatirlar, // Arbitraj satırları TODVZ_FIS_ARBITRAJ tablosunda tutulur
        adres: result.detay?.adres || detayAdres.trim() || undefined,
        ilce: result.detay?.ilce || detayIlce.trim() || undefined,
        il: result.detay?.il || detayIl.trim() || undefined,
        postaKodu: result.detay?.postaKodu || detayPostaKodu.trim() || undefined,
        telefonNo: result.detay?.telefon || detayTelefon.trim() || undefined,
        eposta: result.detay?.eposta || detayEposta.trim() || undefined,
        babaAdi: result.detay?.babaAdi || detayBabaAdi.trim() || undefined,
        anneAdi: result.detay?.anneAdi || detayAnneAdi.trim() || undefined,
        pasaportNo: result.detay?.pasaportNo || detayPasaportNo.trim() || undefined,
        yetkiliKisi: result.detay?.yetkiliKisi || detayYetkiliKisi.trim() || undefined,
        yetkiliKisiId: result.detay?.yetkiliKisiId || mainYetkiliId,
        meslekId: result.detay?.meslekId || detayMeslekId,
      };

      // 1) Backend'e kaydet (Normal ürünler ve arbitraj satırları ayrı ayrı saklanır)
      const saved = await DovizFisService.saveFis(payload);
      vezneSync.notifyVezneChanged({ source: "doviz_arbitraj", fisId: saved.fisId });
      setFisId(saved.fisId);
      if (saved.seriNo) setSeriNo(saved.seriNo);
      if (saved.belgeNo) setBelgeNo(saved.belgeNo);



      // 2) Vezne bakiyeleri ve fiş listesini güncelle
      await fetchVezneBalances(vezneId);
      const freshList = await DovizFisService.getFisList({ limit: 500 });
      setSavedFisList(freshList);
      const targetId = effectiveMainFisId || saved.fisId;
      const foundIdx = freshList.findIndex((f) => f.fisId === targetId);
      if (foundIdx >= 0) setCurrentIndex(foundIdx);

      // Ana fişi veya arbitraj kaydını form üzerine yükle
      await loadFisById(targetId);

      // 3) Yazıcıya gönder (Eğer kullanıcı F10 ile kaydet & yazdır seçtiyse)
      if (shouldPrint) {
        const usdPara = paraList.find((p) => p.kod?.toUpperCase() === "USD");
        const baseBelgeNo = saved.belgeNo || String(saved.fisId);
        const baseSeriNo = saved.seriNo || "";

        // Ana fiş satırları (varsa) ve arbitraj satırları birleştirilir; her biri kendi işlem yönünü taşır
        const singleArb = ((saved.arbitrajSatirlar && saved.arbitrajSatirlar.length > 0) ? saved.arbitrajSatirlar : arbSatirlar).slice(0, 1);
        const arbKod = String(singleArb[0]?.paraKodu || (singleArb[0] as any)?.kod || "").toUpperCase();

        const mainRows = (saved.satirlar && saved.satirlar.length > 0)
          ? saved.satirlar
          : (lines && lines.length > 0 && lines.some((l: any) => parseDecimal(l.miktar) > 0 || parseDecimal(l.tutar) > 0) ? lines : []);
        
        const validMainRows = mainRows.filter((l: any) => {
          const kod = String(l.paraKodu || l.kod || "").toUpperCase();
          const hasKod = kod !== "";
          const m = parseDecimal(l.miktar);
          const t = parseDecimal(l.tutar);
          return hasKod && (m > 0 || t > 0) && kod !== arbKod;
        });

        const mappedMain = validMainRows.slice(0, 1).map((l: any, idx: number) => {
          const rowBelgeNo = (l.belgeNo && l.belgeNo !== baseBelgeNo) ? l.belgeNo : (baseBelgeNo ? incrementDocNo(baseBelgeNo, idx) : "");
          const rowSeriNo = (l.seriNo && l.seriNo !== baseSeriNo) ? l.seriNo : (baseSeriNo ? incrementDocNo(baseSeriNo, idx) : "");
          return {
            paraKodu: l.paraKodu || l.kod,
            paraAdi: l.paraAdi || l.ad || l.kod,
            miktar: l.miktar,
            kur: l.kur,
            tutar: l.tutar,
            bmv: l.bmv,
            kmv: l.kmv,
            kmvOrani: l.kmvOrani,
            komisyon: l.komisyon,
            seriNo: rowSeriNo,
            belgeNo: rowBelgeNo,
            ettn: l.ettn,
            tip: tip,
            islemYonu: tip === 1 ? "satis" : "alis",
            isArbitraj: false,
          };
        });

        if (mappedMain.length === 0) {
          const otherLegPara = isAlis ? result.cikisPara : result.girisPara;
          const otherLegMiktar = isAlis ? result.cikisMiktar : result.girisMiktar;
          const otherLegKur = isAlis ? result.cikisKur : result.girisKur;
          if (otherLegPara && Number(otherLegMiktar) > 0) {
            const m = Number(otherLegMiktar);
            const k = Number(otherLegKur) || 1;
            mappedMain.push({
              paraKodu: otherLegPara.kod,
              paraAdi: otherLegPara.ad || otherLegPara.kod,
              miktar: m,
              kur: k,
              tutar: m * k,
              bmv: 0,
              kmv: 0,
              kmvOrani: 0,
              komisyon: 0,
              seriNo: baseSeriNo,
              belgeNo: baseBelgeNo,
              ettn: undefined,
              tip: isAlis ? 1 : 0,
              islemYonu: isAlis ? "satis" : "alis",
              isArbitraj: false,
            });
          }
        }

        const startIdxArb = mappedMain.length;
        const mappedArb = singleArb.map((l: any, idx: number) => {
          const actualIdx = startIdxArb + idx;
          const rowBelgeNo = (l.belgeNo && l.belgeNo !== baseBelgeNo) ? l.belgeNo : (baseBelgeNo ? incrementDocNo(baseBelgeNo, actualIdx) : "");
          const rowSeriNo = (l.seriNo && l.seriNo !== baseSeriNo) ? l.seriNo : (baseSeriNo ? incrementDocNo(baseSeriNo, actualIdx) : "");
          return {
            paraKodu: l.paraKodu,
            paraAdi: l.paraAdi,
            miktar: l.miktar,
            kur: l.kur,
            tutar: l.tutar,
            bmv: l.bmv,
            kmv: l.kmv,
            kmvOrani: l.kmvOrani,
            komisyon: l.komisyon,
            seriNo: rowSeriNo,
            belgeNo: rowBelgeNo,
            ettn: l.ettn,
            tip: arbitrajTip,
            islemYonu: arbitrajTip === 1 ? "satis" : "alis",
            isArbitraj: true,
          };
        });

        const mappedLines = [...mappedMain, ...mappedArb];

        const snapshot = {
          fisId: saved.fisId,
          tip: arbitrajTip,
          tarih: finalTarih,
          saat: finalZaman,
          seriNo: baseSeriNo,
          belgeNo: baseBelgeNo,
          isArbitraj: true,
          gelisNedeni: cleanGelisNedeni,
          unvan: payload.unvan,
          vergiKimlikNo: payload.vergiKimlikNo,
          detayIl: payload.il,
          detayIlce: payload.ilce,
          detayUyruk: result.detay?.uyruk,
          detayPasaportNo: payload.pasaportNo,
          detayMeslek: result.detay?.meslek,
          detayCariTipi: result.detay?.cariTipi,
          vezneKod,
          istatistikKodu: result.istatistikKodu,
          lines: mappedLines,
          toplamTutar: totalT,
          totalMasraf: totalM,
          sonToplam: sonT,
          odemeTutari: sonT,
          bsmvTutari: totalB,
          kmvTutari: totalK,
          komisyonTutari: totalKom,
          giseUsdKuru: usdPara ? resolveCurrencyRate(usdPara, arbitrajTip, 0) : 1,
        };

        try {
          const resolved = resolveEffectivePrinter({
            pageType: "doviz",
            tip: arbitrajTip,
            vezne: vezneList.find((v) => v.id === vezneId) || (vezneList.length > 0 ? vezneList[0] : null),
            user,
            printers,
          });
          const fisCikti = await dovizFisleriHtml({ ...snapshot, dovizKurusSayisi, kurKurusSayisi, tlKurusSayisi });
          await fisiYazdir(fisCikti, {
            printerName: resolved.printer?.cihazAdi || resolved.printer?.ad || null,
            copies: resolved.kopyaSayisi || 1,
            isPos: true,
          });
        } catch (printErr: any) {
          console.warn("Arbitraj fişi yazdırma hatası:", printErr);
        }
      }

      // 4) Arbitraj modalı kapatılır
      setShowArbitrajModal(false);

      // Arbitraj verileri döviz fişine aktarılmaz; yalnızca Arbitraj modalı tekrar açıldığında görünmesi için saklanır
      setSavedArbitrajInfo({
        fisId: saved.fisId,
        mainFisId: effectiveMainFisId || saved.fisId,
        seriNo: saved.seriNo || "",
        belgeNo: saved.belgeNo || String(saved.fisId),
        tutar: totalT,
        tip: arbitrajTip,
        result: {
          ...result,
          seriNo: saved.seriNo || result.seriNo || "",
          belgeNo: saved.belgeNo || result.belgeNo || String(saved.fisId),
        },
      });

      // 5) Kullanıcıya bildirim ver
      setNotification({
        type: "success",
        message: shouldPrint
          ? `✅ Arbitraj Fişi (${saved.seriNo || saved.belgeNo || saved.fisId}) başarıyla kaydedildi ve yazdırıldı.`
          : `✅ Arbitraj Fişi (${saved.seriNo || saved.belgeNo || saved.fisId}) başarıyla kaydedildi.`,
      });
    },
    [
      vezneId,
      vezneKod,
      vezneList,
      paraList,
      statisticList,
      companyDefinitions,
      user,
      printers,
      dovizKurusSayisi,
      kurKurusSayisi,
      tlKurusSayisi,
      fisId,
      lines,
      tip,
      seriNo,
      belgeNo,
      gelisNedeni,
      istatistikId,
      cariKartId,
      unvan,
      vergiKimlikNo,
      totalTutar,
      sonToplam,
      detayAdres,
      detayIlce,
      detayIl,
      detayPostaKodu,
      detayTelefon,
      detayEposta,
      detayBabaAdi,
      detayAnneAdi,
      detayPasaportNo,
      detayYetkiliKisi,
      detayYetkiliKisiId,
      lookupData,
      detayMeslekId,
    ]
  );

  // Arbitraj modalından doğrudan kayıt da ana kayıtla aynı çift kayıt kilidine bağlı: çift tıklamada iki fiş açılmasın (ortak alan denetimi 19.11.2026, #35)
  const handleSaveArbitrajKilitli = async (...args: Parameters<typeof handleSaveArbitrajDirectAndPrint>) => {
    // Kayıt sürerken ikinci basış: hata olarak döner ki arbitraj penceresi "kaydedildi" deyip kapanmasın
    if (kayitKilidiRef.current) throw new Error("Kayıt sürüyor; lütfen bekleyin.");
    kayitKilidiRef.current = true;
    setIsSaving(true);
    try {
      return await handleSaveArbitrajDirectAndPrint(...args);
    } finally {
      kayitKilidiRef.current = false;
      setIsSaving(false);
    }
  };

  const closeAllModals = useCallback(() => {
    setShowDeleteConfirmModal(false);
    setShowKurListesiModal(false);
    setShowVezneBakiyeModal(false);
    setShowTlHesabiModal(false);
    setShowBankaTlHesabiModal(false);
    setShowDetayModal(false);
    setShowParaSaymaModal(false);
    setShowIstatistikModal(false);
    setShowArbitrajModal(false);
    setShowSearchModal(false);
    setShowCariModal(false);
    setShowVezneModal(false);
    setShowParaModal(false);
    setShowGumrukModal(false);
    setShowPrintModal(false);
    setShowTeklifTaniModal(false);
    setActiveLookupType(null);
  }, []);

  const handleApplyBankaTlHesabi = useCallback((data: BankaTlHesabiApplyPayload) => {
    setBankaAciklama(data.bankaAciklama);
    setBankaDagitimSatirlari(data.bankaSatirlari);
    setVezneNakitTutari(data.vezneTutari);
    if (data.bankaSatirlari.length > 0) {
      // bankaId pencerenin cari kipinde banka CARİ kartı kimliğidir (BANKA_HESABI_ID → TODVZ_CARI_KART; #14)
      setDetayBankaHesabiId(data.bankaSatirlari[0].bankaId);
      setDetayBankaHesabi(data.bankaSatirlari[0].bankaAdi);
    }
    if (data.vezneId) {
      setVezneId(data.vezneId);
      if (data.vezneKodu) setVezneKod(data.vezneKodu);
      if (data.vezneAdi) setVezneAd(data.vezneAdi);
    }
  }, []);

  const handleTriggerF10 = useCallback(() => {
    // MASAK Malvarlığı Dondurulanlar Bloke Kontrolü
    if (isMasakBlocked) {
      setNotification({
        type: "danger",
        message: `⛔ İŞLEM ENGELLENDİ: "${masakResult.queriedName || unvan}" MASAK Malvarlığı Dondurulanlar listesindedir! Bu kişi/kuruluş için fiş kaydedilemez.`,
      });
      setMasakModalOpen(true);
      return;
    }

    if (isLocked && !isDuzeltmeMode) {
      setNotification({
        type: "warning",
        message: "GİB'e gönderilmiş olan bu fiş değiştirilemez.",
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    // 1. Header validations
    if (!tarih || !tarih.trim()) {
      setNotification({
        type: "warning",
        message: "Lütfen fiş tarihini giriniz.",
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (!saat || !saat.trim()) {
      setNotification({
        type: "warning",
        message: "Lütfen işlem saatini giriniz.",
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (!vezneId || Number(vezneId) <= 0) {
      setNotification({
        type: "warning",
        message: "Kullanıcı kartınızda vezne tanımlı değil. Kullanıcı Tanımları'ndan veznenizi seçtirin.",
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (!istatistikValidation.isValid) {
      setNotification({
        type: "danger",
        message: `⛔ İSTATİSTİK KODU HATASI: ${istatistikValidation.errorMessage || "Geçerli bir istatistik kodu seçiniz."}`,
      });
      istatistikRef.current?.focus();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const validLines = lines.filter((l) => {
      const m = parseDecimal(l.miktar);
      return (l.paraId || (l.paraKodu && l.paraKodu.trim() !== "")) && m > 0;
    });

    if (validLines.length === 0) {
      setNotification({
        type: "warning",
        message: "Lütfen en az bir geçerli döviz satırı ekleyiniz.",
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    closeAllModals();
    handleToolbarSave(false, true);
  }, [
    isMasakBlocked,
    masakResult.queriedName,
    unvan,
    isLocked,
    isDuzeltmeMode,
    tarih,
    saat,
    vezneId,
    istatistikValidation.isValid,
    istatistikValidation.errorMessage,
    lines,
    closeAllModals,
    handleToolbarSave,
  ]);

  const handleDirectPrintF9 = useCallback(async () => {
    const validLines = lines.filter((l) => {
      const m = parseDecimal(l.miktar);
      return (l.paraId || (l.paraKodu && l.paraKodu.trim() !== "")) && m > 0;
    });

    if (validLines.length === 0) {
      setNotification({
        type: "warning",
        message: "Fişte herhangi bir veri bulunmamaktadır. Boş fiş yazdırılamaz!",
      });
      return;
    }

    const usdPara = paraList.find((p) => p.kod?.toUpperCase() === "USD");

    const rawArb = (savedArbitrajInfo?.result?.allLines && savedArbitrajInfo.result.allLines.length > 0)
      ? savedArbitrajInfo.result.allLines
      : (savedArbitrajInfo?.result?.lines || []);
    const validArb = rawArb.filter((l: any) => {
      const hasKod = (l.kod || l.paraKodu) && String(l.kod || l.paraKodu).trim() !== "";
      const m = parseDecimal(l.miktar);
      const t = parseDecimal(l.tutar);
      return hasKod && (m > 0 || t > 0);
    });
    const singleArbList = validArb.slice(0, 1);
    const arbKod = String(singleArbList[0]?.kod || singleArbList[0]?.paraKodu || "").toUpperCase();

    const filteredMain = isArbitrajActive
      ? validLines.filter((l: any) => String(l.paraKodu || l.kod || "").toUpperCase() !== arbKod).slice(0, 1)
      : validLines;

    const baseMainToUse = filteredMain.length > 0 ? filteredMain : validLines.slice(0, isArbitrajActive ? 1 : undefined);

    const mappedMain = baseMainToUse.map((l: any, idx: number) => ({
      paraKodu: l.paraKodu || l.kod,
      paraAdi: l.paraAdi || l.ad || l.kod,
      miktar: l.miktar,
      kur: l.kur,
      tutar: l.tutar,
      bmv: l.bmv,
      kmv: l.kmv,
      kmvOrani: l.kmvOrani,
      komisyon: l.komisyon,
      seriNo: (l.seriNo && l.seriNo !== (seriNo || "")) ? l.seriNo : (seriNo ? incrementDocNo(seriNo, idx) : ""),
      belgeNo: (l.belgeNo && l.belgeNo !== (belgeNo || "")) ? l.belgeNo : (belgeNo ? incrementDocNo(belgeNo, idx) : ""),
      ettn: l.ettn,
      tip: tip,
      islemYonu: tip === 1 ? "satis" : "alis",
      isArbitraj: false,
    }));

    const arbTip = savedArbitrajInfo?.tip !== undefined ? savedArbitrajInfo.tip : (tip === 0 ? 1 : 0);
    const mappedArb = (isArbitrajActive && singleArbList.length > 0)
      ? singleArbList.map((a: any, idx: number) => {
          const actualIdx = mappedMain.length + idx;
          const rowSeriNo = (a.seriNo && a.seriNo !== (seriNo || "")) ? a.seriNo : (seriNo ? incrementDocNo(seriNo, actualIdx) : "");
          const rowBelgeNo = (a.belgeNo && a.belgeNo !== (belgeNo || "")) ? a.belgeNo : (belgeNo ? incrementDocNo(belgeNo, actualIdx) : "");
          const rowTip = a.tip !== undefined && a.tip !== null
            ? Number(a.tip)
            : (a.islemYonu ? (a.islemYonu === "satis" ? 1 : 0) : arbTip);
          return {
            paraKodu: a.paraKodu || a.kod,
            paraAdi: a.paraAdi || a.ad || a.paraKodu || a.kod,
            miktar: a.miktar,
            kur: a.kur,
            tutar: a.tutar,
            bmv: a.bmv,
            kmv: a.kmv,
            kmvOrani: a.kmvOrani,
            komisyon: a.komisyon,
            seriNo: rowSeriNo,
            belgeNo: rowBelgeNo,
            ettn: a.ettn,
            tip: rowTip,
            islemYonu: rowTip === 1 ? "satis" : "alis",
            isArbitraj: true,
          };
        })
      : [];

    const printLines = [...mappedMain, ...mappedArb];

    const currentSnapshot = {
      fisId: fisId || undefined,
      tip,
      tarih: tarih || yerelGun(),
      saat: (saat || "12:00").slice(0, 8),
      seriNo: seriNo || "",
      belgeNo: belgeNo || "",
      unvan: unvan || "NİHAİ TÜKETİCİ",
      vergiKimlikNo: vergiKimlikNo || "",
      detayIl,
      detayIlce,
      detayUyruk,
      detayPasaportNo,
      detayMeslek,
      detayCariTipi,
      gelisNedeni: gelisNedeni || undefined,
      isArbitraj: isArbitrajActive || mappedArb.length > 0,
      vezneKod,
      istatistikKodu,
      lines: printLines,
      toplamTutar: totalTutar,
      totalMasraf: totalMasraf,
      sonToplam: sonToplam,
      odemeTutari: sonToplam,
      alinanPara: alinanPara,
      paraUstu: paraUstu,
      bsmvTutari: calculatedBsmv,
      kmvTutari: totalKmv,
      komisyonTutari: totalKomisyon,
      giseUsdKuru: usdPara ? resolveCurrencyRate(usdPara, tip, kurTuru) : 1,
    };

    const resolved = resolveEffectivePrinter({
      pageType: "doviz",
      tip,
      vezne: vezneList.find((v) => v.id === vezneId) || (vezneList.length > 0 ? vezneList[0] : null),
      user,
      printers,
    });

    try {
      const fisCikti = await dovizFisleriHtml({ ...currentSnapshot, dovizKurusSayisi, kurKurusSayisi, tlKurusSayisi });
      const sonuc = await fisiYazdir(fisCikti, {
        printerName: resolved.printer?.cihazAdi || resolved.printer?.ad || resolved.printerName || null,
        copies: resolved.kopyaSayisi || 1,
        isPos: true,
      });
      if (sonuc.success) {
        setNotification({
          type: "success",
          message: "✅ Fiş doğrudan yazıcıya gönderildi.",
        });
      } else {
        setNotification({
          type: "warning",
          message: `⚠️ Fiş yazdırılamadı: ${sonuc.message}`,
        });
      }
    } catch (printErr: any) {
      setNotification({
        type: "warning",
        message: `⚠️ Fiş yazdırılamadı: ${printErr?.message || "bilinmeyen hata"}`,
      });
    }
  }, [lines, paraList, fisId, tip, tarih, saat, seriNo, belgeNo, unvan, vergiKimlikNo, detayIl, detayIlce, detayUyruk, detayPasaportNo, detayMeslek, detayCariTipi, vezneKod, istatistikKodu, totalTutar, sonToplam, alinanPara, paraUstu, calculatedBsmv, totalKmv, totalKomisyon, kurTuru, vezneList, vezneId, user, printers, dovizKurusSayisi, kurKurusSayisi, tlKurusSayisi, savedArbitrajInfo, isArbitrajActive]);

  const handleOpenPrintPreview = useCallback(() => {
    const usdPara = paraList.find((p) => p.kod?.toUpperCase() === "USD");
    const baseBelgeNo = belgeNo || (fisId ? String(fisId) : (seriNo || "TEKLİF"));
    const baseSeriNo = seriNo || "";

    const rawArb = (savedArbitrajInfo?.result?.allLines && savedArbitrajInfo.result.allLines.length > 0)
      ? savedArbitrajInfo.result.allLines
      : (savedArbitrajInfo?.result?.lines || []);
    const validArb = rawArb.filter((l: any) => {
      const hasKod = (l.kod || l.paraKodu) && String(l.kod || l.paraKodu).trim() !== "";
      const m = parseDecimal(l.miktar);
      const t = parseDecimal(l.tutar);
      return hasKod && (m > 0 || t > 0);
    });
    const singleArbList = validArb.slice(0, 1);
    const arbKod = String(singleArbList[0]?.kod || singleArbList[0]?.paraKodu || "").toUpperCase();

    const validMain = lines.filter((l: any) => {
      const hasKod = (l.paraKodu || l.kod) && String(l.paraKodu || l.kod).trim() !== "";
      const m = parseDecimal(l.miktar);
      const t = parseDecimal(l.tutar);
      return hasKod && (m > 0 || t > 0);
    });

    const filteredMain = isArbitrajActive
      ? validMain.filter((l: any) => String(l.paraKodu || l.kod || "").toUpperCase() !== arbKod).slice(0, 1)
      : validMain;

    const baseMainToUse = filteredMain.length > 0 ? filteredMain : validMain.slice(0, isArbitrajActive ? 1 : undefined);

    const mappedMain = baseMainToUse.map((l: any, idx: number) => {
      const rowBelgeNo = (l.belgeNo && l.belgeNo !== baseBelgeNo) ? l.belgeNo : (baseBelgeNo ? incrementDocNo(baseBelgeNo, idx) : "");
      const rowSeriNo = (l.seriNo && l.seriNo !== baseSeriNo) ? l.seriNo : (baseSeriNo ? incrementDocNo(baseSeriNo, idx) : "");
      return {
        paraKodu: l.paraKodu || l.kod,
        paraAdi: l.paraAdi || l.ad || l.kod,
        miktar: l.miktar,
        kur: l.kur,
        tutar: l.tutar,
        bmv: l.bmv,
        kmv: l.kmv,
        kmvOrani: l.kmvOrani,
        komisyon: l.komisyon,
        seriNo: rowSeriNo,
        belgeNo: rowBelgeNo,
        ettn: l.ettn,
        tip: tip,
        islemYonu: tip === 1 ? "satis" : "alis",
        isArbitraj: false,
      };
    });

    const arbTip = savedArbitrajInfo?.tip !== undefined ? savedArbitrajInfo.tip : (tip === 0 ? 1 : 0);
    const mappedArb = (isArbitrajActive && singleArbList.length > 0)
      ? singleArbList.map((a: any, idx: number) => {
          const actualIdx = mappedMain.length + idx;
          const rowSeriNo = (a.seriNo && a.seriNo !== (seriNo || "")) ? a.seriNo : (seriNo ? incrementDocNo(seriNo, actualIdx) : "");
          const rowBelgeNo = (a.belgeNo && a.belgeNo !== (belgeNo || "")) ? a.belgeNo : (belgeNo ? incrementDocNo(belgeNo, actualIdx) : "");
          const rowTip = a.tip !== undefined && a.tip !== null
            ? Number(a.tip)
            : (a.islemYonu ? (a.islemYonu === "satis" ? 1 : 0) : arbTip);
          return {
            paraKodu: a.paraKodu || a.kod,
            paraAdi: a.paraAdi || a.ad || a.paraKodu || a.kod,
            miktar: a.miktar,
            kur: a.kur,
            tutar: a.tutar,
            bmv: a.bmv,
            kmv: a.kmv,
            kmvOrani: a.kmvOrani,
            komisyon: a.komisyon,
            seriNo: rowSeriNo,
            belgeNo: rowBelgeNo,
            ettn: a.ettn,
            tip: rowTip,
            islemYonu: rowTip === 1 ? "satis" : "alis",
            isArbitraj: true,
          };
        })
      : [];

    const previewLines = [...mappedMain, ...mappedArb];

    if (previewLines.length === 0) {
      setNotification({
        type: "warning",
        message: "Fişte herhangi bir veri bulunmamaktadır. Boş fiş yazdırılamaz!",
      });
      return;
    }

    setPrintSnapshot({
      fisId,
      tip,
      tarih,
      saat,
      seriNo: baseSeriNo,
      belgeNo: baseBelgeNo,
      isArbitraj: isArbitrajActive || mappedArb.length > 0,
      gelisNedeni,
      unvan,
      vergiKimlikNo,
      detayIl,
      detayIlce,
      detayUyruk,
      detayPasaportNo,
      detayMeslek,
      detayCariTipi,
      vezneKod,
      istatistikKodu,
      lines: previewLines,
      toplamTutar: totalTutar,
      totalMasraf: totalMasraf,
      sonToplam: sonToplam,
      odemeTutari: sonToplam,
      alinanPara: alinanPara,
      paraUstu: paraUstu,
      bsmvTutari: calculatedBsmv,
      kmvTutari: totalKmv,
      komisyonTutari: totalKomisyon,
      giseUsdKuru: usdPara ? resolveCurrencyRate(usdPara, tip, kurTuru) : 1,
    });
    setShowPrintModal(true);
  }, [
    paraList,
    fisId,
    tip,
    tarih,
    saat,
    seriNo,
    belgeNo,
    unvan,
    vergiKimlikNo,
    detayIl,
    detayIlce,
    detayUyruk,
    detayPasaportNo,
    detayMeslek,
    detayCariTipi,
    vezneKod,
    istatistikKodu,
    lines,
    totalTutar,
    totalMasraf,
    sonToplam,
    alinanPara,
    paraUstu,
    calculatedBsmv,
    totalKmv,
    totalKomisyon,
    resolveCurrencyRate,
    kurTuru,
    isArbitrajActive,
    savedArbitrajInfo,
    gelisNedeni,
  ]);

  const handleOpenTeklifTaniModal = useCallback((): boolean => {
    const hasValidLine = lines.some((l: any) => {
      const hasKod = (l.paraKodu || l.kod) && String(l.paraKodu || l.kod).trim() !== "";
      const m = parseDecimal(l.miktar);
      const t = parseDecimal(l.tutar);
      const a = parseDecimal(l.adet);
      return hasKod && (m > 0 || t > 0 || a > 0);
    });
    const trimmedUnvan = (unvan || "").trim();
    const hasCustomerData =
      Boolean(cariKartId) ||
      (trimmedUnvan !== "" && trimmedUnvan.toUpperCase() !== DEFAULT_CUSTOMER_NAME.toUpperCase()) ||
      Boolean((vergiKimlikNo || "").trim()) ||
      Boolean((detayPasaportNo || "").trim()) ||
      Boolean((detayTelefon || "").trim()) ||
      Boolean((detayAdres || "").trim());

    if (!fisId && !hasValidLine && !hasCustomerData) {
      setNotification({
        type: "warning",
        message: "Fişte herhangi bir veri bulunmamaktadır. Boş fiş için Müşteri Tanı Formu açılamaz!",
      });
      return false;
    }
    setShowTeklifTaniModal(true);
    return true;
  }, [lines, unvan, cariKartId, vergiKimlikNo, detayPasaportNo, detayTelefon, detayAdres, fisId]);

  // Arbitraj Modalı içinden F9 ile çağrılan önizleme ve yazdırma modalı
  const handleOpenArbitrajPrintModal = useCallback(
    (result: ArbitrajApplyResult) => {
      const isAlis = result.islemYonu === "alis";
      const arbitrajTip = isAlis ? 0 : 1;

      const rawLines = (result.allLines && result.allLines.length > 0 ? result.allLines : result.lines) || [];
      const validArbLines = rawLines.filter((l: any) => {
        const hasKod = l.kod && String(l.kod).trim() !== "";
        const m = Number(parseDecimal(String(l.miktar || "0"))) || 0;
        const t = Number(parseDecimal(String(l.tutar || "0"))) || 0;
        return hasKod && (m > 0 || t > 0);
      });

      if (validArbLines.length === 0) return;

      const singleArbLine = validArbLines.slice(0, 1);
      const arbKod = String(singleArbLine[0]?.kod || "").toUpperCase();

      const usdPara = paraList.find((p) => p.kod?.toUpperCase() === "USD");
      const baseBelgeNo = savedArbitrajInfo?.belgeNo || (belgeNo && !isDuzeltmeMode ? belgeNo : "ARB00000001");
      const baseSeriNo = savedArbitrajInfo?.seriNo || (seriNo && !isDuzeltmeMode ? seriNo : "ARB");

      const validMainLines = (lines || []).filter((l: any) => {
        const kod = String(l.paraKodu || l.kod || "").toUpperCase();
        const hasKod = kod !== "";
        const m = parseDecimal(l.miktar);
        const t = parseDecimal(l.tutar);
        return hasKod && (m > 0 || t > 0) && kod !== arbKod;
      });

      const singleMainLine = validMainLines.slice(0, 1);
      const mappedMain = singleMainLine.map((l: any, idx: number) => {
        const rowBelgeNo = (l.belgeNo && l.belgeNo !== baseBelgeNo) ? l.belgeNo : (baseBelgeNo ? incrementDocNo(baseBelgeNo, idx) : "");
        const rowSeriNo = (l.seriNo && l.seriNo !== baseSeriNo) ? l.seriNo : (baseSeriNo ? incrementDocNo(baseSeriNo, idx) : "");
        return {
          paraKodu: l.paraKodu || l.kod,
          paraAdi: l.paraAdi || l.ad || l.kod,
          miktar: l.miktar,
          kur: l.kur,
          tutar: l.tutar,
          bmv: l.bmv,
          kmv: l.kmv,
          kmvOrani: l.kmvOrani,
          komisyon: l.komisyon,
          seriNo: rowSeriNo,
          belgeNo: rowBelgeNo,
          ettn: l.ettn,
          tip: tip,
          islemYonu: tip === 1 ? "satis" : "alis",
          isArbitraj: false,
        };
      });

      if (mappedMain.length === 0) {
        const otherLegPara = isAlis ? result.cikisPara : result.girisPara;
        const otherLegMiktar = isAlis ? result.cikisMiktar : result.girisMiktar;
        const otherLegKur = isAlis ? result.cikisKur : result.girisKur;
        if (otherLegPara && Number(otherLegMiktar) > 0) {
          const m = Number(otherLegMiktar);
          const k = Number(otherLegKur) || 1;
          mappedMain.push({
            paraKodu: otherLegPara.kod,
            paraAdi: otherLegPara.ad || otherLegPara.kod,
            miktar: m,
            kur: k,
            tutar: m * k,
            bmv: 0,
            kmv: 0,
            kmvOrani: 0,
            komisyon: 0,
            seriNo: baseSeriNo,
            belgeNo: baseBelgeNo,
            ettn: undefined,
            tip: isAlis ? 1 : 0,
            islemYonu: isAlis ? "satis" : "alis",
            isArbitraj: false,
          });
        }
      }

      const startIdxArb = mappedMain.length;
      const arbSatirlar = singleArbLine.map((l: any, idx: number) => {
        let pId = l.paraId;
        if (!pId || pId <= 0) {
          const matched = paraList.find((p) => p.kod.toUpperCase() === (l.kod || "").toUpperCase());
          pId = matched ? matched.id : 1;
        }
        const m = Number(parseDecimal(String(l.miktar || "0"))) || 0;
        const k = Number(parseDecimal(String(l.kur || "0"))) || 0;
        const tutarVal = Number(parseDecimal(String(l.tutar || "0"))) || m * k;
        const actualIdx = startIdxArb + idx;
        const rowBelgeNo = (l.belgeNo && l.belgeNo !== baseBelgeNo) ? l.belgeNo : (baseBelgeNo ? incrementDocNo(baseBelgeNo, actualIdx) : "");
        const rowSeriNo = (l.seriNo && l.seriNo !== baseSeriNo) ? l.seriNo : (baseSeriNo ? incrementDocNo(baseSeriNo, actualIdx) : "");

        return {
          satirNo: idx + 1,
          paraId: pId,
          paraKodu: l.kod,
          paraAdi: l.ad || l.kod,
          miktar: m,
          kur: k,
          tutar: tutarVal,
          komisyonOrani: Number(parseDecimal(String(l.komisyonOrani || "0"))) || 0,
          komisyon: Number(parseDecimal(String(l.komisyon || "0"))) || 0,
          bmvOrani: isAlis ? 0 : Number(parseDecimal(String(l.bmvOrani || "0"))) || 0,
          bmv: isAlis ? 0 : Number(parseDecimal(String(l.bmv || "0"))) || 0,
          kmvOrani: isAlis ? 0 : Number(parseDecimal(String(l.kmvOrani || "0"))) || 0,
          kmv: isAlis ? 0 : Number(parseDecimal(String(l.kmv || "0"))) || 0,
          kdvOrani: 0,
          kdv: 0,
          seriNo: rowSeriNo,
          belgeNo: rowBelgeNo,
          ettn: l.ettn,
          tip: arbitrajTip,
          islemYonu: isAlis ? "alis" : "satis",
          isArbitraj: true,
        };
      });

      const combinedArbitrajLines = [...mappedMain, ...arbSatirlar];

      const totalT = arbSatirlar.reduce((acc, r) => acc + r.tutar, 0);
      const totalKom = arbSatirlar.reduce((acc, r) => acc + (r.komisyon || 0), 0);
      const totalB = arbSatirlar.reduce((acc, r) => acc + (r.bmv || 0), 0);
      const totalK = arbSatirlar.reduce((acc, r) => acc + (r.kmv || 0), 0);
      const totalM = isAlis ? totalKom : totalB + totalK + totalKom;
      const sonT = isAlis ? totalT - totalM : totalT + totalM;

      const now = new Date();
      const arbLiveTarih = yerelGun(now);
      const arbLiveSaat = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const useArbFormTime = isDuzeltmeMode || !!fisId || manualTimeEditedRef.current;
      const finalTarih = useArbFormTime ? (tarih || arbLiveTarih) : arbLiveTarih;
      const finalZaman = (useArbFormTime ? (saat || arbLiveSaat) : arbLiveSaat).trim().slice(0, 8);

      const snapshot = {
        fisId: fisId || savedArbitrajInfo?.fisId || undefined,
        tip: arbitrajTip,
        tarih: finalTarih,
        saat: finalZaman,
        seriNo: baseSeriNo,
        belgeNo: baseBelgeNo,
        isArbitraj: true,
        gelisNedeni: gelisNedeni || undefined,
        unvan: result.cariUnvan || unvan || "İSİM BEYAN EDİLMEMİŞTİR",
        vergiKimlikNo: result.vknTckn || vergiKimlikNo || "",
        detayIl: result.detay?.il || detayIl,
        detayIlce: result.detay?.ilce || detayIlce,
        detayUyruk: result.detay?.uyruk || detayUyruk,
        detayPasaportNo: result.detay?.pasaportNo || detayPasaportNo,
        detayMeslek: result.detay?.meslek || detayMeslek,
        detayCariTipi: result.detay?.cariTipi || detayCariTipi,
        vezneKod,
        istatistikKodu: result.istatistikKodu || istatistikKodu,
        lines: combinedArbitrajLines,
        toplamTutar: totalT,
        totalMasraf: totalM,
        sonToplam: sonT,
        odemeTutari: sonT,
        bsmvTutari: totalB,
        kmvTutari: totalK,
        komisyonTutari: totalKom,
        giseUsdKuru: usdPara ? resolveCurrencyRate(usdPara, arbitrajTip, 0) : 1,
      };

      setPrintSnapshot(snapshot);
      setShowPrintModal(true);
    },
    [paraList, savedArbitrajInfo, belgeNo, seriNo, isDuzeltmeMode, unvan, vergiKimlikNo, detayIl, detayIlce, detayUyruk, detayPasaportNo, detayMeslek, detayCariTipi, vezneKod, istatistikKodu, resolveCurrencyRate, lines, tip]
  );

  // Keyboard shortcut listener (F1..F10, ESC)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isShiftF3 = (e.key === "F3" || e.code === "F3" || e.keyCode === 114 || e.which === 114) && e.shiftKey;
      if (isShiftF3) {
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        void openSonIslemlerModal();
        return;
      }

      const isShiftF5 = (e.key === "F5" || e.code === "F5" || e.keyCode === 116 || e.which === 116) && e.shiftKey;
      if (isShiftF5) {
        e.preventDefault();
        e.stopPropagation();
        setShowBankaTlHesabiModal(true);
        return;
      }

      const key = e.key ? e.key.toUpperCase() : "";
      const isEscape = key === "ESCAPE" || e.code === "Escape" || e.keyCode === 27;
      const isF1 = key === "F1" || e.code === "F1" || e.keyCode === 112;
      const isF2 = key === "F2" || e.code === "F2" || e.keyCode === 113;
      const isF3 = key === "F3" || e.code === "F3" || e.keyCode === 114;
      const isF4 = key === "F4" || e.code === "F4" || e.keyCode === 115;
      const isF5 = key === "F5" || e.code === "F5" || e.keyCode === 116;
      const isF6 = key === "F6" || e.code === "F6" || e.keyCode === 117;
      const isF7 = key === "F7" || e.code === "F7" || e.keyCode === 118;
      const isF8 = key === "F8" || e.code === "F8" || e.keyCode === 119;
      const isF9 = key === "F9" || e.code === "F9" || e.keyCode === 120;
      const isF10 = key === "F10" || e.code === "F10" || e.keyCode === 121;
      const isF12 = key === "F12" || e.code === "F12" || e.keyCode === 123;

      // Eğer ekranda açık bir modal varsa kısayolları çalıştırma (Escape ve Shift+F10 hariç)
      if (document.querySelector(".modal.show")) {
        if (isF10 && e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          closeAllModals();
          handleOpenTeklifTaniModal();
          return;
        }
        if (!isEscape) return;
      }

      if (isF12) {
        const activeEl = document.activeElement as HTMLElement | null;
        if (triggerAdjacentBinoculars(activeEl)) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }

      // F8 Detay Modalı açar
      if (isF8) {
        e.preventDefault();
        e.stopPropagation();
        handleOpenDetayModal();
        return;
      }

      if (isEscape) {
        if (showDetayModal) {
          e.preventDefault();
          setShowDetayModal(false);
          return;
        }
        if (activeLookupType !== null) {
          e.preventDefault();
          setActiveLookupType(null);
          return;
        }
        if (showKurListesiModal) {
          e.preventDefault();
          setShowKurListesiModal(false);
          return;
        }
        if (showVezneBakiyeModal) {
          e.preventDefault();
          setShowVezneBakiyeModal(false);
          return;
        }
        if (showSonIslemlerModal) {
          e.preventDefault();
          setShowSonIslemlerModal(false);
          return;
        }
        if (showBankaTlHesabiModal) {
          e.preventDefault();
          setShowBankaTlHesabiModal(false);
          return;
        }
        if (showTlHesabiModal) {
          e.preventDefault();
          setShowTlHesabiModal(false);
          return;
        }
        if (showParaSaymaModal) {
          e.preventDefault();
          setShowParaSaymaModal(false);
          return;
        }
        if (showIstatistikModal) {
          e.preventDefault();
          setShowIstatistikModal(false);
          return;
        }
        if (showArbitrajModal) {
          // ArbitrajModal kendi alt modallarını (Döviz Arama, Cari Seçim, F8 Detay) ve ESC kapanışını doğrudan yönetir
          return;
        }
        if (showGumrukModal) {
          e.preventDefault();
          setShowGumrukModal(false);
          return;
        }
        if (showPrintModal) {
          e.preventDefault();
          setShowPrintModal(false);
          return;
        }
        if (showTeklifTaniModal) {
          e.preventDefault();
          setShowTeklifTaniModal(false);
          return;
        }
        if (showCariModal) {
          e.preventDefault();
          setShowCariModal(false);
          return;
        }
        if (showSearchModal) {
          e.preventDefault();
          setShowSearchModal(false);
          return;
        }
        // Yeni Fiş Açma = ESC seçiliyse ve ekranda açık modal yoksa ESC ile yeni boş fişe geç
        if (isEscYeniFisModu && !document.querySelector(".modal.show")) {
          e.preventDefault();
          e.stopPropagation();
          handleToolbarNew();
          return;
        }
        return;
      }

      // F6 TL Hesabı modalı açıkken ana sayfa kısayolları (F1-F12, Ctrl+N vb.) devre dışı kalır; yalnızca modalın kendi F1/ESC tuşları çalışır
      if (showTlHesabiModal) {
        return;
      }

      const isCtrlN = isCtrlNEvent(e);
      if (isCtrlN) {
        if (!isDuzeltmeMode || isEscYeniFisModu) {
          e.preventDefault();
          e.stopPropagation();
          closeAllModals();
          handleToolbarNew();
        }
        return;
      }

      if (isF1) {
        if (showArbitrajModal || showTlHesabiModal || showBankaTlHesabiModal) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        handleToolbarSave();
      } else if (isF2) {
        e.preventDefault();
        e.stopPropagation();
        if (isDuzeltmeMode && !isRecordLockedByUser) {
          closeAllModals();
          handleOpenDeleteOrIptal(isSilmeModeForFis ? "choose" : "iptal");
        }
      } else if (isF3) {
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        const currentConfirmed = (selectedStatistic?.kod || istatistikKodu || "").trim();
        const rawVal = istatistikRef.current?.value ?? istatistikKodu ?? "";
        const val = (rawVal || "").trim();
        const searchTerm = (hasUserTypedIstatistikRef.current && val.toLowerCase() !== currentConfirmed.toLowerCase()) ? val : "";
        openIstatistikModalWithTerm(searchTerm);
      } else if (isF4) {
        if (showTlHesabiModal || showBankaTlHesabiModal) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        setShowKurListesiModal(true);
      } else if (isF5) {
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        if (e.shiftKey) {
          setShowBankaTlHesabiModal(true);
        } else {
          fetchVezneBalances(vezneId);
          setShowVezneBakiyeModal(true);
        }
      } else if (isF6) {
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        handleOpenTlHesabi();
      } else if (isF7) {
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        setShowArbitrajModal(true);
      } else if (isF9) {
        if (showArbitrajModal) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        handleOpenPrintPreview();
      } else if (isF10) {
        if (showArbitrajModal) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        closeAllModals();
        if (e.shiftKey) {
          handleOpenTeklifTaniModal();
        } else {
          handleTriggerF10();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [
    handleToolbarSave,
    handleToolbarNew,
    isEscYeniFisModu,
    handleOpenPrintPreview,
    handleOpenTeklifTaniModal,
    handleTriggerF10,
    isDuzeltmeMode,
    vezneId,
    showDetayModal,
    activeLookupType,
    showKurListesiModal,
    showVezneBakiyeModal,
    showTlHesabiModal,
    showBankaTlHesabiModal,
    showSonIslemlerModal,
    openSonIslemlerModal,
    closeAllModals,
    handleOpenTlHesabi,
    showParaSaymaModal,
    showIstatistikModal,
    showArbitrajModal,
    showPrintModal,
    showTeklifTaniModal,
    showCariModal,
    showSearchModal,
    showVezneModal,
    showParaModal,
    handleOpenDetayModal,
    handleOpenBanknotSay,
    fetchVezneBalances,
  ]);

  // Detay Modal Field KeyDown Navigation (Enter, ArrowDown, ArrowUp, F4)
  const handleDetayFieldKeyDown = (
    e: React.KeyboardEvent<HTMLElement>,
    currentIdx: number,
    lookupType?: DetayLookupType
  ) => {
    if (e.key === "F4" || (e.altKey && e.key === "ArrowDown")) {
      if (lookupType) {
        e.preventDefault();
        setActiveLookupType(lookupType);
        return;
      }
    }

    if (e.key === "Enter") {
      e.preventDefault();
      const nextIdx = currentIdx + 1;
      const nextEl = document.querySelector<HTMLElement>(`[data-detay-idx="${nextIdx}"]`);
      if (nextEl) {
        nextEl.focus();
        if (
          nextEl instanceof HTMLInputElement &&
          (nextEl.type === "text" || nextEl.type === "email" || nextEl.type === "number")
        ) {
          nextEl.select();
        }
      } else {
        // Last field: close Detay modal
        setShowDetayModal(false);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      if (e.currentTarget instanceof HTMLSelectElement) {
        const sel = e.currentTarget;
        if (sel.selectedIndex < sel.options.length - 1) {
          return;
        }
      }
      e.preventDefault();
      const nextIdx = currentIdx + 1;
      const nextEl = document.querySelector<HTMLElement>(`[data-detay-idx="${nextIdx}"]`);
      if (nextEl) {
        nextEl.focus();
        if (
          nextEl instanceof HTMLInputElement &&
          (nextEl.type === "text" || nextEl.type === "email" || nextEl.type === "number")
        ) {
          nextEl.select();
        }
      }
      return;
    }

    if (e.key === "ArrowUp") {
      if (e.currentTarget instanceof HTMLSelectElement) {
        const sel = e.currentTarget;
        if (sel.selectedIndex > 0) {
          return;
        }
      }
      e.preventDefault();
      const prevIdx = currentIdx - 1;
      const prevEl = document.querySelector<HTMLElement>(`[data-detay-idx="${prevIdx}"]`);
      if (prevEl) {
        prevEl.focus();
        if (
          prevEl instanceof HTMLInputElement &&
          (prevEl.type === "text" || prevEl.type === "email" || prevEl.type === "number")
        ) {
          prevEl.select();
        }
      }
      return;
    }
  };

  const handleGumrukDateMouseDown = (e: React.MouseEvent<HTMLElement>) => {
    if (e.detail >= 2) {
      e.preventDefault();
    }
  };

  const handleGumrukDateClick = (e: React.MouseEvent<HTMLElement>) => {
    if (e.detail >= 2) {
      e.preventDefault();
      e.stopPropagation();
      const el = e.currentTarget as HTMLInputElement;
      try {
        (el as any).showPicker?.();
      } catch {}
    }
  };

  const handleGumrukDateDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLInputElement;
    try {
      (el as any).showPicker?.();
    } catch {}
  };

  // Gümrük Modal Field KeyDown Navigation (Enter, ArrowDown, ArrowUp)
  const handleGumrukFieldKeyDown = (
    e: React.KeyboardEvent<HTMLElement>,
    currentIdx: number
  ) => {
    if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      const nextIdx = currentIdx + 1;
      const nextEl = document.querySelector<HTMLElement>(`[data-gumruk-idx="${nextIdx}"]`);
      if (nextEl) {
        nextEl.focus();
        if (
          nextEl instanceof HTMLInputElement &&
          (nextEl.type === "text" || nextEl.type === "number" || nextEl.type === "date")
        ) {
          nextEl.select();
        }
      } else if (e.key === "Enter") {
        setShowGumrukModal(false);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prevIdx = currentIdx - 1;
      const prevEl = document.querySelector<HTMLElement>(`[data-gumruk-idx="${prevIdx}"]`);
      if (prevEl) {
        prevEl.focus();
        if (
          prevEl instanceof HTMLInputElement &&
          (prevEl.type === "text" || prevEl.type === "number" || prevEl.type === "date")
        ) {
          prevEl.select();
        }
      }
    }
  };

  // Auto-focus first field when Detay Modal opens
  useEffect(() => {
    if (showDetayModal) {
      const timer = setTimeout(() => {
        const firstInput = document.querySelector<HTMLElement>('[data-detay-idx="0"]');
        if (firstInput) {
          firstInput.focus();
          if (firstInput instanceof HTMLInputElement) firstInput.select();
        }
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [showDetayModal]);

  // Auto-focus first field when Gümrük Modal opens
  useEffect(() => {
    if (showGumrukModal) {
      const timer = setTimeout(() => {
        const firstInput = document.querySelector<HTMLElement>('[data-gumruk-idx="0"]');
        if (firstInput) {
          firstInput.focus();
          if (firstInput instanceof HTMLInputElement) firstInput.select();
        }
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [showGumrukModal]);

  const fisColumns: LookupColumn<DovizFisListItem>[] = [
    {
      header: "Tip",
      width: "160px",
      render: (item) => {
        const isArb = Boolean(
          item.isArbitraj ||
          (item.gelisNedeni && item.gelisNedeni.toLowerCase().includes("arbitraj")) ||
          item.arbitrajId
        );
        const isIptal = Boolean(item.iptal);
        return (
          <div className="d-flex align-items-center gap-1 flex-wrap">
            <Badge bg={isIptal ? "secondary" : (item.tip === 1 ? "success" : "danger")}>
              {isArb ? `ARBİTRAJ (${item.tip === 1 ? "SATIŞ" : "ALIŞ"})` : (item.tip === 1 ? "SATIŞ" : "ALIŞ")}
            </Badge>
            {isIptal && (
              <Badge bg="danger" className="fw-bold">
                İPTAL
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      header: "Tarih",
      width: "100px",
      render: (item) => (item.tarih ? item.tarih.split("T")[0] : ""),
    },
    {
      header: "Seri No",
      width: "120px",
      render: (item) => (
        <span className={item.iptal ? "text-decoration-line-through text-danger fw-semibold" : undefined}>
          {item.seriNo || "-"}
        </span>
      ),
    },
    {
      header: "Belge No",
      width: "150px",
      render: (item) => (
        <span className={item.iptal ? "text-decoration-line-through text-danger fw-semibold" : undefined}>
          {item.belgeNo || "-"}
        </span>
      ),
    },
    {
      header: "Ünvan",
      render: (item) => (
        <span className={item.iptal ? "text-danger fw-semibold" : undefined}>
          {item.unvan || "-"}
          {item.iptal ? " (İPTAL)" : ""}
        </span>
      ),
    },
    {
      header: "Toplam Tutar",
      align: "right",
      width: "130px",
      render: (item) => (
        <span className={item.iptal ? "text-decoration-line-through text-danger fw-semibold" : undefined}>
          {item.toplamTutar != null ? `${Number(item.toplamTutar).toLocaleString("tr-TR", { minimumFractionDigits: 2 })} TL` : "-"}
        </span>
      ),
    },
  ];

  const cariColumns: LookupColumn<CariKartItem>[] = [
    { header: "Kod", width: "120px", render: (c) => c.kod },
    { header: "Ünvan / Ad", render: (c) => c.ad },
    { header: "VKN / TCKN", width: "140px", render: (c) => c.vergiKimlikNo || "-" },
  ];

  const paraColumns: LookupColumn<ParaItem>[] = [
    {
      header: "Kod",
      width: "85px",
      render: (p) => {
        const isTL = (p.kod || "").toUpperCase().trim() === "TL" || (p.kod || "").toUpperCase().trim() === "TRY" || (p.kod || "").toUpperCase().trim() === "TRL";
        return <span className={`font-monospace fw-bold ${isTL ? "text-muted text-decoration-line-through" : "text-primary"}`}>{p.kod}</span>;
      },
    },
    {
      header: "Para / Döviz Adı",
      render: (p) => {
        const isTL = (p.kod || "").toUpperCase().trim() === "TL" || (p.kod || "").toUpperCase().trim() === "TRY" || (p.kod || "").toUpperCase().trim() === "TRL";
        return (
          <div className="d-flex align-items-center gap-2">
            <span className={isTL ? "text-muted" : "fw-medium"}>{p.ad}</span>
            {isTL && (
              <Badge bg="secondary" style={{ fontSize: "10px", opacity: 0.8 }}>
                Pasif (Seçilemez)
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      header: "Tip",
      width: "80px",
      align: "center",
      render: (p) => {
        const info = getUrunTipiInfo(p as any);
        return (
          <Badge
            bg={info.bg}
            text={info.textColor as any}
            className={info.isBorder ? "border" : undefined}
            style={{ fontSize: "11px", fontWeight: 600, minWidth: "50px", display: "inline-block", textAlign: "center" }}
          >
            {info.label}
          </Badge>
        );
      },
    },
    {
      header: tip === 0 ? (kurTuru === 0 ? "Efektif Alış" : "Döviz Alış") : (kurTuru === 0 ? "Efektif Satış" : "Döviz Satış"),
      align: "right",
      width: "125px",
      render: (p) => {
        const rate = resolveCurrencyRate(p, tip, kurTuru);
        return rate > 0 ? rate.toFixed(kurKurusSayisi) : "-";
      },
    },
  ];

  const vezneColumns: LookupColumn<VezneItem>[] = [
    { header: "Kod", width: "90px", render: (v) => v.kod },
    { header: "Vezne Adı", render: (v) => v.ad },
  ];

  // Üst başlık input/select alanlarında sağ/sol/yukarı/aşağı yön okları ile gezinme
  const handleHeaderArrowKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
    const target = e.target as HTMLElement | null;
    if (!target || !["INPUT", "SELECT"].includes(target.tagName)) return;

    // Text input'ta sağ/sol ok: imleç metin ortasındaysa normal imleç hareketi çalışsın; uçtaysa veya tümü seçiliyse komşu alana geçsin
    if (target.tagName === "INPUT" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const inp = target as HTMLInputElement;
      if (inp.type === "text") {
        const len = inp.value.length;
        const start = inp.selectionStart ?? 0;
        const end = inp.selectionEnd ?? 0;
        const allSelected = len > 0 && start === 0 && end === len;
        if (!allSelected) {
          if (e.key === "ArrowLeft" && start > 0) return;
          if (e.key === "ArrowRight" && end < len) return;
        }
      }
    }

    const container = e.currentTarget;
    const fields = Array.from(
      container.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        'input:not([disabled]):not([type="hidden"]), select:not([disabled])'
      )
    ).filter((el) => el.offsetParent !== null);

    if (fields.length === 0) return;
    const curRect = target.getBoundingClientRect();
    const curCx = curRect.left + curRect.width / 2;
    const curCy = curRect.top + curRect.height / 2;

    let best: HTMLInputElement | HTMLSelectElement | null = null;
    let bestScore = Infinity;

    for (const el of fields) {
      if (el === target) continue;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = cx - curCx;
      const dy = cy - curCy;

      if (e.key === "ArrowRight") {
        if (dx <= 10 || Math.abs(dy) > 22) continue;
        const score = dx + Math.abs(dy) * 4;
        if (score < bestScore) { bestScore = score; best = el; }
      } else if (e.key === "ArrowLeft") {
        if (dx >= -10 || Math.abs(dy) > 22) continue;
        const score = -dx + Math.abs(dy) * 4;
        if (score < bestScore) { bestScore = score; best = el; }
      } else if (e.key === "ArrowDown") {
        if (dy <= 10) continue;
        const score = dy * 2 + Math.abs(dx) * 3;
        if (score < bestScore) { bestScore = score; best = el; }
      } else if (e.key === "ArrowUp") {
        if (dy >= -10) continue;
        const score = -dy * 2 + Math.abs(dx) * 3;
        if (score < bestScore) { bestScore = score; best = el; }
      }
    }

    // Aynı satırda sağ/sol komşu bulunamazsa DOM sırasına göre sonraki/önceki alana geç
    if (!best && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      const idx = fields.indexOf(target as HTMLInputElement | HTMLSelectElement);
      if (e.key === "ArrowRight" && idx >= 0 && idx < fields.length - 1) best = fields[idx + 1];
      if (e.key === "ArrowLeft" && idx > 0) best = fields[idx - 1];
    }

    if (best) {
      e.preventDefault();
      e.stopPropagation();
      best.focus();
      if (best.tagName === "INPUT" && (best as HTMLInputElement).type === "text") {
        (best as HTMLInputElement).select();
      }
    } else if (e.key === "ArrowDown") {
      // En alt başlık satırından aşağı ok ile tablo ilk satırına geç
      e.preventDefault();
      e.stopPropagation();
      focusCell(0, "kod", "select");
    }
  }, [focusCell]);

  // e-Banka mutabakatından "Fiş kes" ile gelindiyse cari / tarih / yön dolu açılır
  // Döviz hesabından gelen parada ilk satır o dövizle dolu gelir; tip değişikliği işlendikten sonra (güncel kurla) uygulanır
  const ebDovizSatiriRef = useRef<() => void>(() => { });
  ebDovizSatiriRef.current = () => {
    const h = ebHedefRef.current;
    if (!h || ["TL", "TRY"].includes(h.paraKodu.toUpperCase())) return;
    const para = paraList.find((p) => (p.kod || "").toUpperCase() === h.paraKodu.toUpperCase());
    if (para && lines[0] && !lines[0].paraId) handleSelectCurrency(lines[0].id, para);
  };
  const ebFis = useEBankaFisKesimi("doviz", !isLoadingLookups && !isDuzeltmeMode, (b) => {
    handleTipChange(b.tip);
    if (b.musteri) handleSelectCustomer(b.musteri);
    setTarih(b.tarih);
    ebHedefRef.current = { tutarTl: b.tutarTl, paraKodu: b.paraKodu, tutar: b.tutar };
    setTimeout(() => ebDovizSatiriRef.current(), 100);
  });

  useEffect(() => {
    const sVal = (seriNo || "").trim();
    const bVal = (belgeNo || "").trim();
    if (!sVal && !bVal) {
      setMukerrerNoAlanlar({ seri: false, belge: false });
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      DovizFisService.numaraKontrol({
        seriNo: sVal || undefined,
        belgeNo: bVal || undefined,
        excludeId: fisId,
      })
        .then((chk) => {
          if (!cancelled) {
            setMukerrerNoAlanlar({ seri: Boolean(chk?.seriVar), belge: Boolean(chk?.belgeVar) });
          }
        })
        .catch(() => {});
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [seriNo, belgeNo, fisId]);

  return (
    <div
      className="doviz-fisi-page w-100 pb-3"
      style={{
        backgroundColor: isMasakBlocked ? "#fff5f5" : "#f8fafc",
        minHeight: "100vh",
        overflowX: "hidden",
        border: isMasakBlocked ? "4px solid #dc2626" : "none",
        boxShadow: isMasakBlocked ? "inset 0 0 16px rgba(220, 38, 38, 0.4)" : "none",
        transition: "all 0.3s ease",
        '--active-fis-theme-bg': activeFisThemeBg,
      } as React.CSSProperties}
    >
      {ebFis.bant}
      {isDuzeltmeMode && isRecordLockedByUser && (
        <Alert variant="warning" className="d-flex align-items-center mb-2 mx-1 py-1.5 px-3">
          <div>
            <strong>Kayıt Kilitli (Pasif Mod):</strong> Yetkiniz doğrultusunda vezne kayıtlarını yalnızca pasif olarak görüntüleyebilirsiniz; düzenleme ve silme yetkiniz bulunmamaktadır.
          </div>
        </Alert>
      )}
      {/* Top ERP Toolbar with Refresh Icon on right and Dynamic Balances */}
      <ERPToolbar
        disableShortcuts={true}
        disabled={isSaving} // kayıt sürerken Kaydet dahil düğmeler pasif (çift kayıt engeli, #35)
        pageTitle={isDuzeltmeMode ? "F- Döviz Fişi Düzeltme" : "E- Döviz Fişi Kayıt"}
        onNew={!isDuzeltmeMode || isEscYeniFisModu ? handleToolbarNew : undefined}
        hideNew={isDuzeltmeMode && !isEscYeniFisModu}
        onSave={isRecordLockedByUser || isLocked ? undefined : () => handleToolbarSave()} // tıklama olayı forceMasakApprove sayılıp MASAK onayı ve kur denetimi atlanıyordu (ortak alan denetimi 19.11.2026)
        saveDisabled={isRecordLockedByUser || isLocked}
        onSaveAndPrint={isRecordLockedByUser ? undefined : handleTriggerF10}
        onDirectPrint={handleOpenPrintPreview}
        onPreview={handleOpenPrintPreview}
        onSearch={isDuzeltmeMode ? openFisSecimModal : undefined}
        onDelete={
          isDuzeltmeMode && !isRecordLockedByUser
            ? () => handleOpenDeleteOrIptal(isSilmeModeForFis ? "delete" : "iptal")
            : undefined
        }
        onCancel={
          isDuzeltmeMode && !isRecordLockedByUser && isSilmeModeForFis
            ? () => handleOpenDeleteOrIptal("iptal")
            : undefined
        }
        onF2={
          isDuzeltmeMode && !isRecordLockedByUser
            ? () => handleOpenDeleteOrIptal(isSilmeModeForFis ? "choose" : "iptal")
            : undefined
        }
        hideSearch={!isDuzeltmeMode}
        hideDelete={!isDuzeltmeMode || isRecordLockedByUser}
        deleteTitle={isSilmeModeForFis ? "Fişi Sil" : "Fişi İptal Et (F2)"}
        deleteIcon={isSilmeModeForFis ? undefined : <IconBan size={20} color="#dc2626" stroke={2} />}
        cancelTitle="Fişi İptal Et"
        cancelIcon={<IconBan size={20} color="#d97706" stroke={2} />}
        onFirst={handleFirst}
        onPrev={handlePrev}
        onNext={handleNext}
        onLast={handleLast}
        centerContent={
          <div className="d-flex align-items-center gap-2">
            <div
              style={{
                position: "relative",
                border: tip === 0 ? "2px solid #16a34a" : "2px solid #dc2626",
                backgroundColor: activeFisThemeBg,
                color: activeFisThemeText,
                fontWeight: 800,
                fontSize: "14px",
                letterSpacing: "3px",
                minWidth: "320px",
                padding: "4px 96px",
                borderRadius: "6px",
                height: "30px",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: tip === 0 ? "0 1px 3px rgba(22, 163, 74, 0.15)" : "0 1px 3px rgba(220, 38, 38, 0.15)",
                textAlign: "center",
                textTransform: "uppercase",
              }}
            >
              <span>
                {isArbitrajActive ? `ARBİTRAJ ${tip === 0 ? "ALIŞ" : "SATIŞ"}` : (tip === 0 ? "ALIŞ" : "SATIŞ")}
              </span>
              {(iptal || gibeGonderildi || ebelgeIptalKilidi) && (
                <div
                  className="d-flex flex-column justify-content-center align-items-end"
                  style={{
                    position: "absolute",
                    right: "8px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    lineHeight: 1.05,
                    gap: "1px",
                    letterSpacing: "0.2px",
                    textTransform: "none",
                  }}
                >
                  {iptal && (
                    <span
                      style={{
                        fontSize: "9.5px",
                        fontWeight: 800,
                        color: "#dc2626",
                        whiteSpace: "nowrap",
                      }}
                      title={iptalTarihi ? `İptal Tarihi: ${new Date(iptalTarihi).toLocaleString("tr-TR")}` : "İptal Edilmiş Fiş"}
                    >
                      İPTAL
                    </span>
                  )}
                  {!iptal && ebelgeIptalKilidi && (
                    <span
                      style={{
                        fontSize: "9.5px",
                        fontWeight: 800,
                        color: "#b45309",
                        whiteSpace: "nowrap",
                      }}
                      title={ebelgeIptalKilidiYazisi(ebelgeIptalKilidi)}
                    >
                      {ebelgeIptalKilidi === "IPTAL_EDILIYOR" ? "İptal ediliyor" : ebelgeIptalKilidi === "IPTAL_BELIRSIZ" ? "İptal sonucu alınamadı" : "Kısmen iptal"}
                    </span>
                  )}
                  {gibeGonderildi && (
                    <span
                      style={{
                        fontSize: "9.5px",
                        fontWeight: 700,
                        color: "#15803d",
                        whiteSpace: "nowrap",
                      }}
                      title="Bu fiş GİB'e gönderilmiştir"
                    >
                      GİB'e Gönderildi
                    </span>
                  )}
                </div>
              )}
            </div>
            {(arbitrajActiveInfo || isArbitrajActive) && (
              <Badge
                bg="primary"
                className="text-white fw-bold px-2 py-1 d-inline-flex align-items-center gap-1 shadow-2xs"
                style={{ fontSize: "11px", cursor: "pointer" }}
                onClick={() => setShowArbitrajModal(true)}
                title="Arbitraj fişi açmak veya detayları görmek için tıklayın"
              >
                <IconArrowsExchange size={14} /> ARBİTRAJ
              </Badge>
            )}
            {/* Vezne: Giriş yapan kullanıcının veznesi */}
            <div
              className="d-inline-flex align-items-center gap-1 px-2 py-0.5 rounded border bg-white shadow-2xs font-monospace ms-1"
              style={{ fontSize: "11.5px", height: "26px", cursor: "default" }}
              title="Giriş yapan kullanıcının veznesi (Değiştirilemez)"
            >
              <span className="text-primary fw-bold" style={{ fontSize: "10.5px" }}>VEZNE:</span>
              <strong className="text-dark" style={{ fontSize: "11.5px" }}>{vezneKod || "01"}</strong>
              {vezneAd && <span className="text-muted ms-1" style={{ fontSize: "11px" }}>({vezneAd})</span>}
            </div>
          </div>
        }
        onPrint={handleOpenPrintPreview}
        onRefresh={loadLookupsAndList}
        rightContent={
          <div className="d-flex align-items-center gap-2">
            <div className="d-flex align-items-center gap-2 px-2 py-0.5 bg-white rounded border shadow-2xs small font-monospace" style={{ fontSize: "11px" }}>
              <span className="text-muted" style={{ fontSize: "10.5px" }}>TL:</span>
              <strong className="text-dark" style={{ fontSize: "11px" }}>
                {topBalances.tl.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
              <span className="text-secondary opacity-50">|</span>
              <span className="text-muted" style={{ fontSize: "10.5px" }}>USD:</span>
              <strong className="text-dark" style={{ fontSize: "11px" }}>
                {topBalances.usd.toLocaleString("tr-TR")}
              </strong>
              <span className="text-secondary opacity-50">|</span>
              <span className="text-muted" style={{ fontSize: "10.5px" }}>EUR:</span>
              <strong className="text-dark" style={{ fontSize: "11px" }}>
                {topBalances.eur.toLocaleString("tr-TR")}
              </strong>
            </div>
          </div>
        }
      />

      {/* GİB Kilit Uyarısı */}
      {isLocked && (
        <Alert variant="warning" className="d-flex align-items-center gap-2 my-1 py-1.5 px-3 shadow-2xs">
          <IconLock size={16} className="text-danger" />
          <span className="fw-bold small">
            {!iptal && ebelgeIptalKilidi ? ebelgeIptalKilidiYazisi(ebelgeIptalKilidi) : "GİB'e gönderilen fişler değiştirilemez. (Salt Okunur)"}
          </span>
        </Alert>
      )}

      {/* Notifications Alert: Sağ altta beliren ve 3.5 sn sonra yok olan toast */}
      {notification && (
        <div
          className="erp-toast-container"
          onMouseDown={(e) => {
            // Bildirime veya kapat (X) butonuna tıklandığında odağın Fiş Tipinden çalınmasını engelle
            e.preventDefault();
          }}
        >
          <Alert
            variant={notification.type}
            dismissible
            onClose={() => {
              setNotification(null);
              focusTipSelect();
            }}
            className="erp-toast-item d-flex align-items-center justify-content-between py-2.5 px-3 mb-0 border-0 shadow"
          >
            <span>{notification.message}</span>
          </Alert>
        </div>
      )}

      {/* MASAK Malvarlığı Dondurulanlar Kırmızı Bloke Uyarısı */}
      {isMasakBlocked && (
        <Alert variant="danger" className="d-flex align-items-center justify-content-between my-2 py-2.5 px-3 shadow border-2 border-danger bg-danger text-white">
          <div className="d-flex align-items-center gap-2">
            <IconShieldExclamation size={28} className="text-white flex-shrink-0" />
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

      {/* ─── 1. Üst Giriş Alanları Kartı (Ayrı Dış Dikdörtgen Kutu) ─── */}
      <Card
        className={`shadow-sm rounded-2 overflow-hidden mt-1 mb-1 border fis-theme-card ${isMasakBlocked ? "border-2 border-danger" : ""}`}
        data-fis-theme="active"
        style={
          isMasakBlocked
            ? { boxShadow: "0 0 0 4px rgba(220, 53, 69, 0.4)", backgroundColor: "#fff5f5" }
            : { borderColor: "#cbd5e1", backgroundColor: activeFisThemeBg }
        }
      >
        <Card.Body className="p-0 fis-theme-card-body" data-fis-theme="active">
          {/* En Üstteki 3 Alan */}
          <div className="py-1.5 px-2 fis-theme-panel" data-fis-theme="active" style={{ backgroundColor: activeFisThemeBg }}>
            <Row className="g-2" onKeyDown={handleHeaderArrowKeyDown}>
              {/* Sol Sütun: Tarih, Saat, Geliş Nedeni / Satış Dayanağı, Kur Türü */}
              <Col xs={12} md={4}>
                <div
                  className="border rounded-2 shadow-sm h-100 d-flex flex-column gap-1.5 fis-theme-panel"
                  data-fis-theme="active"
                  style={{
                    borderColor: "#cbd5e1",
                    padding: "8px 12px",
                    backgroundColor: activeFisThemeBg,
                  }}
                >
                  {/* Düzeltme modunda fişin kendi tarih ve saati görünür ve yetki varsa düzenlenebilir */}
                  {isDuzeltmeMode && (
                    <div className="d-flex flex-row align-items-center gap-2">
                      <div className="d-flex flex-row align-items-center gap-1.5">
                        <label
                          className="small fw-semibold mb-0 text-nowrap"
                          style={{ minWidth: "42px", width: "42px", flexShrink: 0, fontSize: "12.5px", color: "#334155" }}
                        >
                          Tarih
                        </label>
                        <Form.Control
                          type="date"
                          size="sm"
                          disabled={isLocked || !kYetki.tarihDegistirme}
                          value={tarih}
                          onChange={(e) => {
                            manualTimeEditedRef.current = true;
                            setTarih(e.target.value);
                          }}
                          className="font-monospace px-1.5 py-1"
                          style={{ width: "122px", flexShrink: 0, height: "30px", fontSize: "12px", borderColor: "#cbd5e1" }}
                          title={kYetki.tarihDegistirme ? "Kayıtlı Fiş Tarihi (Düzenlenebilir)" : "Tarih değiştirme yetkiniz yok"}
                        />
                      </div>
                      <div className="d-flex flex-row align-items-center gap-1.5">
                        <label
                          className="small fw-semibold mb-0 text-nowrap"
                          style={{ fontSize: "12.5px", color: "#334155" }}
                        >
                          Saat
                        </label>
                        <Form.Control
                          type="time"
                          size="sm"
                          autoComplete="off"
                          disabled={isLocked || !kYetki.tarihDegistirme}
                          value={saat ? saat.slice(0, 5) : ""}
                          onChange={(e) => {
                            manualTimeEditedRef.current = true;
                            setSaat(e.target.value);
                          }}
                          className="font-monospace text-center px-1 py-1"
                          style={{ minWidth: "84px", width: "84px", flex: "0 0 84px", height: "30px", fontSize: "12px", borderColor: "#cbd5e1" }}
                          title={kYetki.tarihDegistirme ? "Kayıtlı Fiş Saati (Düzenlenebilir)" : "Saat değiştirme yetkiniz yok"}
                        />
                      </div>
                    </div>
                  )}

                  <div className="d-flex flex-row align-items-center gap-1.5">
                    <label
                      className="small fw-semibold mb-0 text-nowrap"
                      style={{ minWidth: "82px", width: "82px", flexShrink: 0, fontSize: "12px", color: "#334155" }}
                      title={tip === 1 ? "Satışın dayanağı" : "Geliş nedeni"}
                    >
                      {tip === 1 ? "Satış dayanağı" : "Geliş nedeni"}
                    </label>
                    <div className="flex-grow-1" style={{ minWidth: 0 }}>
                      <Form.Control
                        id="header-input-gelis-nedeni"
                        type="text"
                        size="sm"
                        autoComplete="off"
                        disabled={isLocked}
                        value={gelisNedeni}
                        maxLength={100}
                        onChange={(e) => setGelisNedeni(e.target.value.slice(0, 100))}
                        className="px-2.5 py-1"
                        style={{ minWidth: 0, width: "100%", height: "30px", fontSize: "12.5px", borderColor: "#cbd5e1" }}
                      />
                    </div>
                  </div>

                  <div className="d-flex flex-row align-items-center gap-1.5">
                    <label
                      className="small fw-semibold mb-0 text-nowrap"
                      style={{ minWidth: "82px", width: "82px", flexShrink: 0, fontSize: "12.5px", color: "#334155" }}
                    >
                      Kur türü
                    </label>
                    <div className="flex-grow-1" style={{ minWidth: 0 }}>
                      <Form.Select
                        size="sm"
                        disabled={isLocked}
                        value={kurTuru}
                        onChange={(e) => handleKurTuruChange(Number(e.target.value))}
                        onKeyDown={(e) => {
                          if (e.key === " " || e.code === "Space" || e.keyCode === 32) {
                            e.preventDefault();
                            e.stopPropagation();
                            handleKurTuruChange(kurTuru === 0 ? 1 : 0);
                          }
                        }}
                        className="fw-semibold px-2.5 py-1"
                        style={{ minWidth: 0, maxWidth: "180px", width: "100%", height: "30px", fontSize: "12.5px", borderColor: "#cbd5e1" }}
                      >
                        <option value={0}>Efektif Kurları</option>
                        <option value={1}>Döviz Kurları</option>
                      </Form.Select>
                    </div>
                  </div>
                </div>
              </Col>

              {/* Orta Sütun: Seri No + Cari Kodu (Yan Yana), Ünvan, Fiş Tipi */}
              <Col xs={12} md={4}>
                <div
                  className="border rounded-2 shadow-sm h-100 d-flex flex-column gap-1.5 fis-theme-panel"
                  data-fis-theme="active"
                  style={{
                    borderColor: "#cbd5e1",
                    padding: "8px 12px",
                    backgroundColor: activeFisThemeBg,
                  }}
                >
                  {/* Seri No ve Cari Kodu Yan Yana Tek Satırda */}
                  <div className="d-flex flex-row align-items-center gap-1.5" style={{ height: "30px" }}>
                    <label
                      className="small fw-semibold mb-0 text-nowrap"
                      style={{ minWidth: "54px", width: "54px", flexShrink: 0, fontSize: "12.5px", color: "#334155" }}
                    >
                      Seri no
                    </label>
                    <div style={{ width: "95px", flexShrink: 0 }}>
                      {isDuzeltmeMode ? (
                        <InputGroup size="sm" style={{ height: "30px" }}>
                          <Form.Control
                            type="text"
                            autoComplete="off"
                            disabled={isLocked}
                            value={seriNo}
                            maxLength={20}
                            onChange={(e) => setSeriNo(e.target.value.slice(0, 20))}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleSearchAndLoadFis(e.currentTarget.value);
                              }
                            }}
                            className={`font-monospace fw-bold px-2 py-1 ${mukerrerNoAlanlar.seri ? "erp-mukerrer-input border-danger bg-danger-subtle text-danger" : ""}`}
                            style={{ minWidth: 0, height: "30px", fontSize: "12px", borderColor: mukerrerNoAlanlar.seri ? "#dc2626" : "#cbd5e1", ...(mukerrerNoAlanlar.seri ? { backgroundColor: "#fee2e2", color: "#b91c1c" } : {}) }}
                          />
                          <Button
                            variant="outline-secondary"
                            className="px-1.5 py-0 d-flex align-items-center justify-content-center"
                            style={{ height: "30px", borderColor: "#cbd5e1" }}
                            onClick={() => {
                              openFisSecimModal();
                            }}
                            title="Seri No ile Fiş Ara / Seç"
                          >
                            <IconBinoculars size={13} />
                          </Button>
                        </InputGroup>
                      ) : (
                        <Form.Control
                          type="text"
                          size="sm"
                          autoComplete="off"
                          disabled={isLocked}
                          value={seriNo}
                          maxLength={20}
                          onChange={(e) => setSeriNo(e.target.value.slice(0, 20))}
                          className={`font-monospace fw-bold px-2 py-1 ${mukerrerNoAlanlar.seri ? "erp-mukerrer-input border-danger bg-danger-subtle text-danger" : ""}`}
                          style={{ minWidth: 0, width: "100%", height: "30px", fontSize: "12px", borderColor: mukerrerNoAlanlar.seri ? "#dc2626" : "#cbd5e1", ...(mukerrerNoAlanlar.seri ? { backgroundColor: "#fee2e2", color: "#b91c1c" } : {}) }}
                          placeholder="Otomatik"
                          title="Fiş Seri No (Boş bırakılırsa numaradörden otomatik atanır)"
                        />
                      )}
                    </div>

                    <label
                      className="small fw-semibold mb-0 text-nowrap text-secondary ms-1"
                      style={{ flexShrink: 0, fontSize: "12px", fontWeight: 600 }}
                    >
                      Cari Kodu
                    </label>
                    <div className="flex-grow-1" style={{ minWidth: 0 }}>
                      <InputGroup size="sm" style={{ height: "30px", maxWidth: "155px" }}>
                        <Form.Control
                          ref={cariKodRef}
                          type="text"
                          autoComplete="off"
                          disabled={isLocked}
                          value={cariKod}
                          maxLength={30}
                          onFocus={() => {
                            lastFocusedCariKodRef.current = cariKod;
                          }}
                          onChange={(e) => {
                            const v = e.target.value;
                            setCariKod(v);
                            if (!v) {
                              setUnvan(DEFAULT_CUSTOMER_NAME);
                              setCariKartId(null);
                            }
                          }}
                          onBlur={() => {
                            if (!cariKod.trim()) {
                              setCariKod("");
                              setUnvan(DEFAULT_CUSTOMER_NAME);
                              setCariKartId(null);
                            } else {
                              handleCariKodLookup(cariKod);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              const val = cariKod.trim();
                              if (!val) {
                                setCariKod("");
                                setUnvan(DEFAULT_CUSTOMER_NAME);
                                setCariKartId(null);
                                unvanRef.current?.focus();
                                unvanRef.current?.select();
                                return;
                              }
                              const { cariler, totalCount } = findMatchingCustomers("kod", val);
                              if (totalCount === 1 && cariler.length === 1) {
                                const single = cariler[0];
                                handleSelectCustomer({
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
                                unvanRef.current?.focus();
                                unvanRef.current?.select();
                                return;
                              }
                              if (totalCount === 0) {
                                setCariKod("");
                                setUnvan(DEFAULT_CUSTOMER_NAME);
                                setCariKartId(null);
                                unvanRef.current?.focus();
                                unvanRef.current?.select();
                                return;
                              }
                              lastModalCallerRef.current = "cariKod";
                              setCariSearchTerm(val);
                              setCariSearchField("kod");
                              setShowCariModal(true);
                            }
                          }}
                          className="font-monospace px-2 py-1"
                          style={{ minWidth: 0, height: "30px", fontSize: "12px", borderColor: "#cbd5e1" }}
                          placeholder="Cari Kodu"
                        />
                        <Button
                          variant="outline-secondary"
                          className="px-1.5 py-0 d-flex align-items-center justify-content-center"
                          style={{ height: "30px", borderColor: "#cbd5e1" }}
                          onClick={() => {
                            const val = cariKod.trim();
                            lastModalCallerRef.current = "cariKod";
                            setCariSearchTerm(val);
                            setCariSearchField("kod");
                            setShowCariModal(true);
                          }}
                          title="Cari Seç"
                        >
                          <IconBinoculars size={13} />
                        </Button>
                      </InputGroup>
                    </div>
                  </div>

                  <div className="d-flex flex-row align-items-center gap-1.5">
                    <label
                      className="small fw-semibold mb-0 text-nowrap"
                      style={{ minWidth: "54px", width: "54px", flexShrink: 0, fontSize: "12.5px", color: "#334155" }}
                    >
                      Ünvan
                    </label>
                    <div className="flex-grow-1" style={{ minWidth: 0 }}>
                      <InputGroup size="sm" style={{ height: "30px", maxWidth: "260px", width: "100%" }}>
                        <Form.Control
                          ref={unvanRef}
                          type="text"
                          autoComplete="off"
                          disabled={isLocked}
                          value={unvan}
                          maxLength={100}
                          onFocus={() => {
                            lastFocusedUnvanRef.current = unvan;
                          }}
                          onChange={(e) => {
                            setUnvan(e.target.value.slice(0, 100));
                            if (cariKartId) setCariKartId(null);
                          }}
                          onBlur={() => {
                            if (!unvan || !unvan.trim() || isAnonymousCustomerName(unvan)) {
                              setUnvan(DEFAULT_CUSTOMER_NAME);
                              setCariKod("");
                              setCariKartId(null);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              const raw = unvan.trim();
                              if (isAnonymousCustomerName(raw)) {
                                setUnvan(DEFAULT_CUSTOMER_NAME);
                                setCariKod("");
                                setCariKartId(null);
                                tipSelectRef.current?.focus();
                                return;
                              }
                              const val = raw;
                              const prevVal = (lastFocusedUnvanRef.current || "").trim();
                              if (val && val.toLowerCase() === prevVal.toLowerCase()) {
                                tipSelectRef.current?.focus();
                                return;
                              }
                              const { cariler, kayitsizlar, totalCount } = findMatchingCustomers("unvan", val);
                              if (totalCount === 1) {
                                if (cariler.length === 1) {
                                  const single = cariler[0];
                                  handleSelectCustomer({
                                    type: "registered",
                                    id: single.id,
                                    kod: single.kod,
                                    unvan: single.ad || (single as any).unvan || "",
                                    vergiKimlikNo: single.vergiKimlikNo || "",
                                    adres: single.adres || "",
                                    telefon: single.telefon || "",
                                    raw: single,
                                  });
                                } else if (kayitsizlar.length === 1) {
                                  const singleK = kayitsizlar[0];
                                  handleSelectCustomer({
                                    type: "unregistered",
                                    id: null,
                                    kod: "",
                                    unvan: singleK.ad || singleK.unvan || "",
                                    vergiKimlikNo: singleK.vergiKimlikNo || "",
                                    adres: singleK.adres || "",
                                    telefon: singleK.telefon || "",
                                    raw: singleK,
                                  });
                                }
                                tipSelectRef.current?.focus();
                                return;
                              }
                              lastModalCallerRef.current = "unvan";
                              setCariSearchTerm(val);
                              setCariSearchField("unvan");
                              setShowCariModal(true);
                            }
                          }}
                          className="fw-semibold px-2.5 py-1"
                          style={{ minWidth: 0, height: "30px", fontSize: "12.5px", borderColor: "#cbd5e1" }}
                          placeholder={DEFAULT_CUSTOMER_NAME}
                          title="Ünvan (Enter ile arama yapabilirsiniz)"
                        />
                        <Button
                          variant="outline-secondary"
                          className="px-2 py-0 d-flex align-items-center justify-content-center"
                          style={{ height: "30px", borderColor: "#cbd5e1" }}
                          onClick={() => {
                            const raw = unvan.trim();
                            const term = isAnonymousCustomerName(raw) ? "" : raw;
                            lastModalCallerRef.current = "unvan";
                            setCariSearchTerm(term);
                            setCariSearchField("unvan");
                            setShowCariModal(true);
                          }}
                          title="Cari / Müşteri Seç (F4)"
                        >
                          <IconBinoculars size={14} />
                        </Button>
                        <Button
                          variant="outline-danger"
                          className="px-2 py-0 d-flex align-items-center justify-content-center gap-1"
                          style={{ height: "30px", fontSize: "11px", fontWeight: 600, borderColor: "#cbd5e1" }}
                          onClick={() => handleSearchMasak()}
                          disabled={isSearchingMasak}
                          title="İsim ve TC ile MASAK Listelerinde Sorgula"
                        >
                          {isSearchingMasak ? <Spinner animation="border" size="sm" /> : <IconShieldExclamation size={14} color="#dc2626" />}
                          <span className="d-none d-xl-inline text-danger"></span>
                        </Button>
                      </InputGroup>
                    </div>
                  </div>

                  <div className="d-flex flex-row align-items-center gap-1.5">
                    <label
                      htmlFor="doviz-fis-tip-select"
                      className="small fw-semibold mb-0 text-nowrap"
                      style={{ minWidth: "54px", width: "54px", flexShrink: 0, fontSize: "12.5px", color: "#334155" }}
                    >
                      Fiş tipi
                    </label>
                    <div className="flex-grow-1 d-flex align-items-center gap-1.5" style={{ minWidth: 0 }}>
                      <Form.Select
                        id="doviz-fis-tip-select"
                        ref={tipSelectRef}
                        size="sm"
                        value={String(tip)}
                        onChange={(e) => {
                          handleTipChange(Number(e.target.value));
                        }}
                        onKeyDown={(e) => {
                          if (e.key === " " || e.code === "Space" || e.keyCode === 32) {
                            e.preventDefault();
                            e.stopPropagation();
                            handleTipChange(tip === 0 ? 1 : 0);
                          } else if (e.key === "Enter") {
                            e.preventDefault();
                            e.stopPropagation();
                            lastFocusedIstatistikKodRef.current = (istatistikKodu || "").trim();
                            hasUserTypedIstatistikRef.current = false;
                            istatistikRef.current?.focus();
                            istatistikRef.current?.select();
                          }
                        }}
                        className="fw-bold text-uppercase px-2 py-1"
                        style={{ minWidth: 0, maxWidth: "135px", width: "100%", height: "30px", fontSize: "12px", borderColor: "#cbd5e1" }}
                      >
                        <option value="0">ALIŞ</option>
                        <option value="1">SATIŞ</option>
                      </Form.Select>
                    </div>
                  </div>
                </div>
              </Col>

              {/* Sağ Sütun: Belge No, VKN/TCKN, İstatistik Kodu */}
              <Col xs={12} md={4}>
                <div
                  className="border rounded-2 shadow-sm h-100 d-flex flex-column gap-1.5 fis-theme-panel"
                  data-fis-theme="active"
                  style={{
                    borderColor: "#cbd5e1",
                    padding: "8px 12px",
                    backgroundColor: activeFisThemeBg,
                  }}
                >
                  {/* Belge no */}
                  <div className="d-flex flex-row align-items-center gap-1.5">
                    <label
                      className="small fw-semibold mb-0 text-nowrap"
                      style={{ minWidth: "86px", width: "86px", flexShrink: 0, fontSize: "12.5px", color: "#334155" }}
                    >
                      Belge no
                    </label>
                    <div className="flex-grow-1" style={{ minWidth: 0 }}>
                      {isDuzeltmeMode ? (
                        <InputGroup size="sm" style={{ height: "30px", maxWidth: "185px" }}>
                          <Form.Control
                            type="text"
                            autoComplete="off"
                            disabled={isLocked}
                            value={belgeNo}
                            maxLength={30}
                            onChange={(e) => setBelgeNo(e.target.value.slice(0, 30))}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleSearchAndLoadFis(e.currentTarget.value);
                              }
                            }}
                            className={`font-monospace fw-bold px-2.5 py-1 ${mukerrerNoAlanlar.belge ? "erp-mukerrer-input border-danger bg-danger-subtle text-danger" : ""}`}
                            style={{ minWidth: 0, height: "30px", fontSize: "12.5px", borderColor: mukerrerNoAlanlar.belge ? "#dc2626" : "#cbd5e1", ...(mukerrerNoAlanlar.belge ? { backgroundColor: "#fee2e2", color: "#b91c1c" } : {}) }}
                          />
                          <Button
                            variant="outline-secondary"
                            className="px-2 py-0 d-flex align-items-center justify-content-center"
                            style={{ height: "30px", borderColor: "#cbd5e1" }}
                            onClick={() => {
                              openFisSecimModal();
                            }}
                            title="Belge No ile Fiş Ara / Seç"
                          >
                            <IconBinoculars size={14} />
                          </Button>
                        </InputGroup>
                      ) : (
                        <Form.Control
                          type="text"
                          size="sm"
                          autoComplete="off"
                          disabled={isLocked}
                          value={belgeNo}
                          maxLength={30}
                          onChange={(e) => setBelgeNo(e.target.value.slice(0, 30))}
                          className={`font-monospace fw-bold px-2.5 py-1 ${mukerrerNoAlanlar.belge ? "erp-mukerrer-input border-danger bg-danger-subtle text-danger" : ""}`}
                          style={{ minWidth: 0, maxWidth: "185px", width: "100%", height: "30px", fontSize: "12.5px", borderColor: mukerrerNoAlanlar.belge ? "#dc2626" : "#cbd5e1", ...(mukerrerNoAlanlar.belge ? { backgroundColor: "#fee2e2", color: "#b91c1c" } : {}) }}
                          placeholder="Otomatik (Boş ise atanır)"
                          title="Belge No (Boş bırakılırsa numaradörden otomatik atanır)"
                        />
                      )}
                    </div>
                  </div>

                  <div className="d-flex flex-row align-items-center gap-1.5">
                    <label
                      className="small fw-semibold mb-0 text-nowrap"
                      style={{ minWidth: "86px", width: "86px", flexShrink: 0, fontSize: "12.5px", color: "#334155" }}
                    >
                      VKN / TCKN
                    </label>
                    <div className="flex-grow-1" style={{ minWidth: 0 }}>
                      <InputGroup size="sm" style={{ height: "30px", maxWidth: "220px" }}>
                        <Form.Control
                          ref={vknRef}
                          type="text"
                          size="sm"
                          autoComplete="off"
                          disabled={isLocked}
                          value={vergiKimlikNo}
                          maxLength={11}
                          onFocus={() => {
                            lastFocusedVknRef.current = vergiKimlikNo;
                          }}
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D/g, "").slice(0, 11);
                            setVergiKimlikNo(v);
                            // Yazınca sorgu yapılmaz; GİB düğmesiyle (docs/GIB_BUTON_IL_ILCE_YOL_HARITASI.md K2)
                            if (!v) {
                              void handleVknLookup("", false);
                            } else if (v !== lastFocusedVknRef.current) {
                              setCariKod("");
                              setUnvan(DEFAULT_CUSTOMER_NAME);
                              setCariKartId(null);
                              lastFocusedCariKodRef.current = "";
                              lastFocusedUnvanRef.current = "";
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              const val = vergiKimlikNo.trim();
                              const prevVal = (lastFocusedVknRef.current || "").trim();
                              if (!val || val === prevVal) {
                                istatistikRef.current?.focus();
                                istatistikRef.current?.select();
                                return;
                              }
                              const { cariler, kayitsizlar, totalCount } = findMatchingCustomers("vkn", val);
                              if (totalCount === 1) {
                                if (cariler.length === 1) {
                                  const single = cariler[0];
                                  handleSelectCustomer({
                                    type: "registered",
                                    id: single.id,
                                    kod: single.kod,
                                    unvan: single.ad || (single as any).unvan || "",
                                    vergiKimlikNo: single.vergiKimlikNo || "",
                                    adres: single.adres || "",
                                    telefon: single.telefon || "",
                                    raw: single,
                                  });
                                } else if (kayitsizlar.length === 1) {
                                  const singleK = kayitsizlar[0];
                                  handleSelectCustomer({
                                    type: "unregistered",
                                    id: null,
                                    kod: "",
                                    unvan: singleK.ad || singleK.unvan || "",
                                    vergiKimlikNo: singleK.vergiKimlikNo || "",
                                    adres: singleK.adres || "",
                                    telefon: singleK.telefon || "",
                                    raw: singleK,
                                  });
                                }
                                lastFocusedVknRef.current = val;
                                istatistikRef.current?.focus();
                                istatistikRef.current?.select();
                                return;
                              }
                              lastModalCallerRef.current = "vkn";
                              setCariSearchTerm(val);
                              setCariSearchField("vkn");
                              setShowCariModal(true);
                            }
                          }}
                          className="font-monospace px-2.5 py-1"
                          style={{ minWidth: 0, height: "30px", fontSize: "12.5px", borderColor: "#cbd5e1" }}
                          placeholder="TCKN / VKN"
                        />
                        <Button
                          variant="outline-secondary"
                          className="px-2 py-0 d-flex align-items-center justify-content-center"
                          style={{ height: "30px", borderColor: "#cbd5e1" }}
                          onClick={() => {
                            const val = vergiKimlikNo.trim();
                            lastModalCallerRef.current = "vkn";
                            setCariSearchTerm(val);
                            setCariSearchField("vkn");
                            setShowCariModal(true);
                          }}
                          title="Cari / Müşteri Ara (VKN / TCKN ile)"
                        >
                          <IconBinoculars size={14} />
                        </Button>
                        <Button
                          variant="outline-danger"
                          className="px-2 py-0 d-flex align-items-center justify-content-center gap-1"
                          style={{ height: "30px", fontSize: "11px", fontWeight: 600, borderColor: "#cbd5e1" }}
                          onClick={() => handleSearchMasak()}
                          disabled={isSearchingMasak}
                          title="TC/VKN ile MASAK Listelerinde Sorgula"
                        >
                          {isSearchingMasak ? <Spinner animation="border" size="sm" /> : <IconShieldExclamation size={14} color="#dc2626" />}
                          <span className="d-none d-xl-inline text-danger"></span>
                        </Button>
                        <GibFisDugmesi
                          no={vergiKimlikNo}
                          bekliyor={gibSorgulaniyor}
                          disabled={isLocked}
                          onClick={async () => {
                            setGibSorgulaniyor(true);
                            try { await handleVknLookup(vergiKimlikNo, true); } finally { setGibSorgulaniyor(false); }
                          }}
                        />
                      </InputGroup>
                    </div>
                  </div>

                  <div className="d-flex flex-row align-items-center gap-1.5">
                    <label
                      className="small fw-semibold mb-0 text-nowrap"
                      style={{ minWidth: "86px", width: "86px", flexShrink: 0, fontSize: "12.5px", color: "#334155" }}
                    >
                      İstatistik kodu
                    </label>
                    <div className="flex-grow-1" style={{ minWidth: 0 }}>
                      <InputGroup size="sm" style={{ height: "30px", maxWidth: "185px", width: "185px" }}>
                        <Form.Control
                          ref={istatistikRef}
                          type="text"
                          size="sm"
                          autoComplete="off"
                          disabled={isLocked}
                          value={istatistikKodu}
                          maxLength={20}
                          onFocus={() => {
                            hasUserTypedIstatistikRef.current = false;
                            lastFocusedIstatistikKodRef.current = (istatistikKodu || "").trim();
                          }}
                          onChange={(e) => {
                            hasUserTypedIstatistikRef.current = true;
                            const nextVal = e.target.value.slice(0, 20);
                            setIstatistikKodu(nextVal);
                            const curConfirmedKod = (selectedStatistic ? (selectedStatistic.kod || "") : "").trim();
                            if (nextVal.trim().toLowerCase() !== curConfirmedKod.toLowerCase()) {
                              setSelectedStatistic(null);
                              setIstatistikId(null);
                            }
                            if (!nextVal.trim()) {
                              hasUserSelectedStatRef.current = true;
                              setIstatistikId(null);
                              setSelectedStatistic(null);
                              setIstatistikFisDizaynTipi(0);
                              lastFocusedIstatistikKodRef.current = "";
                              applyStatisticToLines(null, tip);
                            }
                          }}
                          onBlur={(e) => {
                            if (showIstatistikModal || isOpeningIstatistikModalRef.current) return;
                            const related = e.relatedTarget as HTMLElement | null;
                            if (
                              related &&
                              (related.getAttribute("title")?.includes("İstatistik") ||
                                related.closest("[data-istatistik-trigger]") ||
                                related.closest(".modal"))
                            ) {
                              return;
                            }
                            // Güvenlik gecikmesi: Modal açılıyorsa (Enter veya dürbün tıklaması) inputu sıfırlama!
                            setTimeout(() => {
                              if (showIstatistikModal || isOpeningIstatistikModalRef.current) return;
                              const rawVal = istatistikRef.current?.value ?? "";
                              const val = (rawVal || istatistikKodu || "").trim();
                              if (!val) {
                                setIstatistikKodu("");
                                setIstatistikId(null);
                                setSelectedStatistic(null);
                                setIstatistikFisDizaynTipi(0);
                                lastFocusedIstatistikKodRef.current = "";
                                applyStatisticToLines(null, tip);
                                return;
                              }

                              // Alış ise (tip === 0): fisTipi 0 veya 2
                              // Satış ise (tip === 1): fisTipi 1 veya 2
                              const valLower = val.toLowerCase();
                              const validStat = statisticList.find((s) => {
                                const fType = Number(s.fisTipi);
                                const isTypeAllowed = tip === 0 ? (fType === 0 || fType === 2) : (fType === 1 || fType === 2);
                                if (!isTypeAllowed) return false;
                                const kod = (s.kod || "").trim().toLowerCase();
                                const idStr = String(s.id);
                                return kod === valLower || idStr === valLower;
                              });

                              if (validStat) {
                                handleSelectIstatistik(validStat);
                                lastFocusedIstatistikKodRef.current = validStat.kod || "";
                              } else {
                                // Alışsa alış, satışsa satış değerlerinden biri değilse otomatik boşalt:
                                setIstatistikKodu("");
                                setIstatistikId(null);
                                setSelectedStatistic(null);
                                setIstatistikFisDizaynTipi(0);
                                lastFocusedIstatistikKodRef.current = "";
                                applyStatisticToLines(null, tip);
                              }
                            }, 100);
                          }}
                          id="doviz-fis-istatistik-kodu"
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              e.stopPropagation();
                              const rawVal = istatistikRef.current?.value ?? (e.currentTarget as HTMLInputElement)?.value ?? "";
                              const val = (rawVal || istatistikKodu || "").trim();
                              const prevVal = (lastFocusedIstatistikKodRef.current || "").trim();

                              // SADECE BU SENARYODA modal açılmayacak:
                              // İstatistik kodu bölümü öncesinde dolu ise ve değiştirilmeden enter tuşlanırsa (veya tam eşleşen geçerli kod yazıldıysa):
                              const wasFilledBefore = prevVal !== "";
                              const isUnchanged = wasFilledBefore && val.toLowerCase() === prevVal.toLowerCase() && !hasUserTypedIstatistikRef.current;

                              const valLower = val.toLowerCase();
                              const matched = statisticList.filter((s) => {
                                const fType = Number(s.fisTipi);
                                const isTypeAllowed = tip === 0 ? (fType === 0 || fType === 2) : (fType === 1 || fType === 2);
                                if (!isTypeAllowed) return false;
                                const kod = (s.kod || "").trim().toLowerCase();
                                const idStr = String(s.id);
                                const aciklama = (s.aciklama || (s as any).ad || "").trim().toLowerCase();
                                return kod.includes(valLower) || idStr === valLower || aciklama.includes(valLower);
                              });

                              if (!val || isUnchanged) {
                                isOpeningIstatistikModalRef.current = false;
                                focusCell(0, "kod", "select");
                                return;
                              }

                              if (matched.length === 1) {
                                handleSelectIstatistik(matched[0]);
                                isOpeningIstatistikModalRef.current = false;
                                focusCell(0, "kod", "select");
                                return;
                              }

                              // Bunun dışındaki tüm durumlarda modal açılacak:
                              isOpeningIstatistikModalRef.current = true;
                              openIstatistikModalWithTerm(val);
                            } else if (e.key === "Tab") {
                              const rawVal = istatistikRef.current?.value ?? "";
                              const val = (rawVal || istatistikKodu || "").trim();
                              if (!val) return;
                              const valLower = val.toLowerCase();
                              const validStat = statisticList.find((s) => {
                                const fType = Number(s.fisTipi);
                                const isTypeAllowed = tip === 0 ? (fType === 0 || fType === 2) : (fType === 1 || fType === 2);
                                if (!isTypeAllowed) return false;
                                const kod = (s.kod || "").trim().toLowerCase();
                                const idStr = String(s.id);
                                return kod === valLower || idStr === valLower;
                              });

                              if (validStat) {
                                handleSelectIstatistik(validStat);
                                lastFocusedIstatistikKodRef.current = validStat.kod || "";
                              } else {
                                setIstatistikKodu("");
                                setIstatistikId(null);
                                setSelectedStatistic(null);
                                setIstatistikFisDizaynTipi(0);
                                lastFocusedIstatistikKodRef.current = "";
                                applyStatisticToLines(null, tip);
                              }
                            } else if (e.key === "F3") {
                              e.preventDefault();
                              e.stopPropagation();
                              isOpeningIstatistikModalRef.current = true;
                              const currentConfirmed = (selectedStatistic?.kod || istatistikKodu || "").trim();
                              const rawVal = istatistikRef.current?.value ?? "";
                              const val = (rawVal || istatistikKodu || "").trim();
                              const searchTerm = (hasUserTypedIstatistikRef.current && val.toLowerCase() !== currentConfirmed.toLowerCase()) ? val : "";
                              openIstatistikModalWithTerm(searchTerm);
                            }
                          }}
                          className={`font-monospace text-center px-2.5 py-1 ${
                            !istatistikValidation.isValid && istatistikKodu ? "is-invalid erp-mukerrer-input border-danger bg-danger-subtle text-danger fw-bold" : ""
                          }`}
                          title="İstatistik Kodu (Enter veya F3 ile seçebilirsiniz)"
                          style={{
                            minWidth: 0,
                            height: "30px",
                            fontSize: "12.5px",
                            borderColor: !istatistikValidation.isValid && istatistikKodu ? "#dc2626" : "#cbd5e1",
                            backgroundColor: !istatistikValidation.isValid && istatistikKodu ? "#fef2f2" : "#ffffff",
                          }}
                        />
                        <Button
                          data-istatistik-trigger="true"
                          variant={!istatistikValidation.isValid && istatistikKodu ? "outline-danger" : "outline-secondary"}
                          className="px-2 py-0 d-flex align-items-center justify-content-center"
                          style={{ height: "30px", borderColor: !istatistikValidation.isValid && istatistikKodu ? "#dc2626" : "#cbd5e1" }}
                          disabled={isLocked}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            isOpeningIstatistikModalRef.current = true;
                          }}
                          onClick={() => {
                            const currentConfirmed = (selectedStatistic?.kod || istatistikKodu || "").trim();
                            const rawVal = istatistikRef.current?.value ?? "";
                            const val = (rawVal || istatistikKodu || "").trim();
                            const searchTerm = (hasUserTypedIstatistikRef.current && val.toLowerCase() !== currentConfirmed.toLowerCase()) ? val : "";
                            isOpeningIstatistikModalRef.current = true;
                            openIstatistikModalWithTerm(searchTerm);
                          }}
                          title="F3) İstatistik Kodu Seçimi"
                        >
                          <IconBinoculars size={14} />
                        </Button>
                      </InputGroup>
                    </div>
                  </div>
                </div>
              </Col>
            </Row>
          </div>
        </Card.Body>
      </Card>

      {/* ─── 2. Döviz Kalemleri Tablo ve Toplam Kartı (Ayrı Dış Dikdörtgen Kutu) ─── */}
      <Card className="shadow-sm rounded-2 mb-2 border fis-theme-card" data-fis-theme="active" style={{ borderColor: "#cbd5e1", backgroundColor: activeFisThemeBg }}>
        <Card.Body className="px-2 pt-1 pb-2 fis-theme-card-body" data-fis-theme="active" style={{ backgroundColor: activeFisThemeBg }}>
          {/* Kolon Görünürlük Kontrol Şeridi */}
          <div className="d-flex align-items-center justify-content-between gap-1" style={{ marginBottom: "2px", lineHeight: 1, minHeight: "24px" }}>
            <div style={{ flex: 1 }} />
            <div className="text-center" style={{ flex: 1 }}>
              {isEscYeniFisModu && escIslemTamamlandi > 0 && (
                <>
                  <style>{`@keyframes escIslemBlink { 0%, 100% { opacity: 1; } 50% { opacity: 0.15; } }`}</style>
                  <span
                    className="fw-bold"
                    style={{
                      color: "#ff0000",
                      fontSize: "15px",
                      fontWeight: 900,
                      letterSpacing: "0.6px",
                      animation: "escIslemBlink 0.85s ease-in-out infinite",
                      display: "inline-block",
                    }}
                  >
                    İŞLEM TAMAMLANDI!
                  </span>
                </>
              )}
            </div>
            <div className="d-flex align-items-center justify-content-end gap-1" style={{ flex: 1 }}>
            <FisKolonDropdown
              id="grid-col-toggle"
              autoMode={gridColAutoMode}
              onToggleAuto={toggleGridColAutoMode}
              onToggleCol={toggleCol}
              effectiveCols={effectiveColVisibility}
              columns={[
                { key: "ad", label: "Ad" },
                { key: "adet", label: "Adet" },
                { key: "miktar", label: "Miktar" },
                { key: "kur", label: tip === 1 ? "Satış Kuru" : "Alış Kuru" },
                { key: "komisyonOrani", label: "Komisyon %" },
                { key: "komisyon", label: "Komisyon" },
                { key: "bmvOrani", label: "BMV %" },
                { key: "bmv", label: "BMV" },
                { key: "kmvOrani", label: "KMV %" },
                { key: "kmv", label: "KMV" },
                { key: "tutar", label: "Tutar" },
              ]}
            />
            </div>
          </div>

          <div
            className="table-responsive border rounded bg-white shadow-2xs"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                cleanupEmptyRows(null);
              }
            }}
            style={{
              minHeight: "110px",
              maxHeight: "255px",
              overflowY: "auto",
              borderColor: "#cbd5e1",
            }}
          >
            <Table size="sm" className="mb-0 align-middle" style={{ borderCollapse: "collapse" }}>
              <thead className="position-sticky top-0" style={{ backgroundColor: "#dbeafe", color: "#1e293b", zIndex: 5 }}>
                <tr style={{ height: "30px", borderBottom: "1px solid #94a3b8", fontSize: "12.5px" }}>
                  <th style={{ width: "45px", textAlign: "center", borderRight: "1px solid #cbd5e1" }}>#</th>
                  <th style={{ width: "100px", textAlign: "center", borderRight: "1px solid #cbd5e1" }}>Kod</th>
                  {effectiveColVisibility.ad && <th style={{ width: "170px", textAlign: "center", borderRight: "1px solid #cbd5e1" }}>Ad</th>}
                  {effectiveColVisibility.adet && <th style={{ width: "95px", textAlign: "center", borderRight: "1px solid #cbd5e1" }}>Adet</th>}
                  {effectiveColVisibility.miktar && <th style={{ width: linesMiktarColWidth, minWidth: linesMiktarColWidth, textAlign: "center", borderRight: "1px solid #cbd5e1" }}>Miktar</th>}
                  {effectiveColVisibility.kur && (
                    <th style={{ width: "120px", textAlign: "center", borderRight: "1px solid #cbd5e1" }}>
                      {tip === 1 ? "Satış kuru" : "Alış kuru"}
                    </th>
                  )}
                  {effectiveColVisibility.komisyonOrani && <th style={{ width: "55px", textAlign: "center", borderRight: "1px solid #cbd5e1" }}>%</th>}
                  {effectiveColVisibility.komisyon && <th style={{ width: "90px", textAlign: "center", borderRight: "1px solid #cbd5e1" }}>Komisyon</th>}
                  {effectiveColVisibility.bmvOrani && <th style={{ width: "55px", textAlign: "center", borderRight: "1px solid #cbd5e1" }}>%</th>}
                  {effectiveColVisibility.bmv && <th style={{ width: "90px", textAlign: "center", borderRight: "1px solid #cbd5e1" }}>BMV</th>}
                  {effectiveColVisibility.kmvOrani && <th style={{ width: "55px", textAlign: "center", borderRight: "1px solid #cbd5e1" }}>%</th>}
                  {effectiveColVisibility.kmv && <th style={{ width: "90px", textAlign: "center", borderRight: "1px solid #cbd5e1" }}>KMV</th>}
                  {effectiveColVisibility.tutar && <th style={{ width: "110px", textAlign: "center" }}>Tutar</th>}
                </tr>
              </thead>
              <tbody>
                {lines.map((row, idx) => {
                  const isRowEmpty = isRowCompletelyEmpty(row);
                  const isRowValid = isRowFilled(row);
                  const isAttempted = Boolean(invalidRowIds[row.id]);
                  const shouldValidate = (!isRowEmpty && !isRowValid) || (isAttempted && !isRowValid);

                  const hasPara = Boolean(row.paraId || (row.paraKodu && row.paraKodu.trim() !== "") || (row.paraAdi && row.paraAdi.trim() !== "") || (row.kur && parseKur(row.kur) > 0));
                  const isTL = row.paraKodu?.trim().toUpperCase() === "TL" || row.paraKodu?.trim().toUpperCase() === "TRY" || row.paraKodu?.trim().toUpperCase() === "TRL";
                  const isPZ = isDovizOrZiynetItem(row.paraKodu, row.paraAdi, row.urunTipi);
                  const isAdetPassive = !isPZ || userDovizZiynetGirisSekli === 1;
                  const isMiktarPassive = isPZ && userDovizZiynetGirisSekli === 0;

                  const isMiktarFilled = Boolean(
                    (row.miktar && String(row.miktar).trim() !== "" && parseMiktar(row.miktar) > 0) ||
                    (row.adet && String(row.adet).trim() !== "" && parseMiktar(row.adet) > 0)
                  );

                  const isAdetMissing = hasPara && isPZ && userDovizZiynetGirisSekli === 0 && !isMiktarFilled;
                  const isMiktarMissing = hasPara && !isMiktarPassive && !isMiktarFilled;
                  const isKurMissing = hasPara && !isTL && (!row.kur || String(row.kur).trim() === "" || parseKur(row.kur) <= 0);

                  return (
                    <tr
                      key={row.id}
                      data-row-id={row.id}
                      draggable={!isLocked}
                      onDragStart={(e) => handleDragStart(e, idx)}
                      onDragOver={(e) => handleDragOver(e, idx)}
                      onDrop={(e) => handleDrop(e, idx)}
                      onDragEnd={handleDragEnd}
                      style={{
                        height: "32px",
                        backgroundColor: dragOverRowIndex === idx
                          ? "#e0f2fe"
                          : activeRowIndex === idx
                            ? "#f8fafc"
                            : "transparent",
                        borderTop: dragOverRowIndex === idx ? "2px solid #0284c7" : undefined,
                        borderBottom: "1px solid #e2e8f0",
                        opacity: draggedRowIndex === idx ? 0.4 : 1,
                        transition: "background-color 0.15s ease",
                      }}
                    >
                      {/* # (Sürükleme Tutamacı & Sıra No) */}
                      <td
                        className="text-center text-secondary small fw-semibold user-select-none"
                        style={{ borderRight: "1px solid #e2e8f0", cursor: isLocked ? "default" : "grab", width: "45px" }}
                        title="Satırı basılı tutarak yukarı/aşağı sürükleyebilirsiniz"
                      >
                        <div className="d-flex align-items-center justify-content-center gap-1">
                          {!isLocked && <span style={{ fontSize: "11px", color: "#94a3b8", cursor: "grab" }}>⋮⋮</span>}
                          <span>{idx + 1}</span>
                        </div>
                      </td>

                      {/* Kod with Oklu Dürbün */}
                      <td className="p-0" style={{ borderRight: "1px solid #e2e8f0" }}>
                        <div
                          className="d-flex align-items-center w-100 px-1"
                        >
                          <input
                            id={`grid-input-${idx}-kod`}
                            type="text"
                            disabled={isLocked}
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="characters"
                            spellCheck={false}
                            className="form-control form-control-sm border-0 p-0 shadow-none font-monospace fw-bold text-uppercase"
                            style={{ height: "26px", fontSize: "13px", backgroundColor: "transparent" }}
                            value={row.paraKodu}
                            onFocus={() => {
                              setActiveRowIndex(idx);
                              cleanupEmptyRows(idx);
                            }}
                            onChange={(e) => {
                              const val = e.target.value.toUpperCase();
                              handleLineFieldChange(row.id, "paraKodu", val);
                            }}
                            onDoubleClick={(e) => {
                              e.currentTarget.select();
                            }}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, "kod")}
                          />
                          <Button
                            variant="link"
                            className="p-0 px-1 text-secondary text-decoration-none"
                            onClick={() => {
                              const term = (row.paraKodu || "").trim();
                              lastModalCallerRef.current = "paraGrid";
                              lastParaModalRowIndexRef.current = idx;
                              setParaModalRowId(row.id);
                              setParaSearchTerm(term);
                              if (paraList.length === 0) {
                                apiClient.get<ParaItem[]>("/para")
                                  .then((r) => {
                                    if (r.data && r.data.length > 0) setParaList(r.data);
                                  })
                                  .catch(() => { });
                              }
                              setShowParaModal(true);
                            }}
                            title="Para / Maden Seç (Dürbün)"
                          >
                            <IconBinoculars size={13} />
                          </Button>
                        </div>
                      </td>

                      {/* Ad */}
                      {effectiveColVisibility.ad && (
                        <td className="p-0 px-2 text-dark small" style={{ borderRight: "1px solid #e2e8f0" }}>
                          {row.paraAdi || "-"}
                        </td>
                      )}

                      {/* Adet */}
                      {effectiveColVisibility.adet && (
                        <td
                          className="p-0"
                          style={{
                            width: "95px",
                            minWidth: "95px",
                            borderRight: "1px solid #e2e8f0",
                            backgroundColor: isAdetPassive ? "#e9ecef" : (isAdetMissing ? "#fee2e2" : undefined),
                          }}
                        >
                          <input
                            id={`grid-input-${idx}-adet`}
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            disabled={isLocked || isAdetPassive}
                            readOnly={isAdetPassive}
                            tabIndex={isAdetPassive ? -1 : undefined}
                            className={`form-control form-control-sm border-0 p-0 px-2 shadow-none font-monospace text-end ${
                              isAdetPassive ? "text-muted" : (isAdetMissing ? "is-invalid border-danger border-2 text-danger fw-bold" : "")
                            }`}
                            style={{
                              height: "26px",
                              fontSize: "13px",
                              backgroundColor: isAdetPassive ? "#e9ecef" : (isAdetMissing ? "#fee2e2" : "transparent"),
                              border: isAdetMissing ? "2px solid #dc2626" : "none",
                              borderRadius: isAdetMissing ? "3px" : undefined,
                              boxShadow: isAdetMissing ? "0 0 0 2px rgba(220, 38, 38, 0.4)" : undefined,
                              cursor: isAdetPassive ? "not-allowed" : undefined,
                            }}
                            value={isAdetPassive ? "" : (row.adet ?? (row.miktar || ""))}
                            onFocus={() => {
                              setActiveRowIndex(idx);
                              cleanupEmptyRows(idx);
                            }}
                            onChange={(e) => {
                              if (isAdetPassive) return;
                              const input = e.target;
                              let rawVal = input.value;
                              if (rawVal.length > 1 && rawVal.startsWith("0") && !rawVal.startsWith("0,") && !rawVal.startsWith("0.")) {
                                rawVal = rawVal.replace(/^0+/, "") || "0";
                              }
                              const isAtEnd = (input.selectionStart ?? rawVal.length) >= rawVal.length - 1;
                              const formatted = formatMiktar(rawVal);
                              handleLineFieldChange(row.id, "adet", formatted);
                              if (isAtEnd) {
                                requestAnimationFrame(() => {
                                  input.setSelectionRange(formatted.length, formatted.length);
                                });
                              }
                            }}
                            onBlur={(e) => {
                              if (isAdetPassive) return;
                              const val = e.target.value.trim();
                              if (val !== "") {
                                handleLineFieldChange(row.id, "adet", formatMiktar(val));
                              }
                            }}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, "adet")}
                            title={isAdetMissing ? "Lütfen geçerli bir adet giriniz" : undefined}
                          />
                        </td>
                      )}

                      {/* Miktar */}
                      {effectiveColVisibility.miktar && (
                      <td
                        className="p-0"
                        style={{
                          width: linesMiktarColWidth,
                          minWidth: linesMiktarColWidth,
                          borderRight: "1px solid #e2e8f0",
                          backgroundColor: isMiktarPassive ? "#e9ecef" : (isMiktarMissing ? "#fee2e2" : undefined),
                        }}
                      >
                        <input
                          id={`grid-input-${idx}-miktar`}
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          disabled={isLocked || isMiktarPassive}
                          readOnly={isMiktarPassive}
                          tabIndex={isMiktarPassive ? -1 : undefined}
                          className={`form-control form-control-sm border-0 p-0 px-2 shadow-none font-monospace text-end ${
                            isMiktarPassive ? "text-muted" : (isMiktarMissing ? "is-invalid border-danger border-2 text-danger fw-bold" : "")
                          }`}
                          style={{
                            height: "26px",
                            fontSize: "13px",
                            backgroundColor: isMiktarPassive ? "#e9ecef" : (isMiktarMissing ? "#fee2e2" : "transparent"),
                            border: isMiktarMissing ? "2px solid #dc2626" : "none",
                            borderRadius: isMiktarMissing ? "3px" : undefined,
                            boxShadow: isMiktarMissing ? "0 0 0 2px rgba(220, 38, 38, 0.4)" : undefined,
                            cursor: isMiktarPassive ? "not-allowed" : undefined,
                          }}
                          value={isMiktarPassive ? "" : (row.miktar ?? (row.adet || ""))}
                          onFocus={() => {
                            setActiveRowIndex(idx);
                            cleanupEmptyRows(idx);
                          }}
                          onChange={(e) => {
                            if (isMiktarPassive) return;
                            const input = e.target;
                            let rawVal = input.value;
                            if (rawVal.length > 1 && rawVal.startsWith("0") && !rawVal.startsWith("0,") && !rawVal.startsWith("0.")) {
                              rawVal = rawVal.replace(/^0+/, "") || "0";
                            }
                            const isAtEnd = (input.selectionStart ?? rawVal.length) >= rawVal.length - 1;
                            const formatted = formatMiktar(rawVal);
                            handleLineFieldChange(row.id, "miktar", formatted);
                            if (isAtEnd) {
                              requestAnimationFrame(() => {
                                input.setSelectionRange(formatted.length, formatted.length);
                              });
                            }
                          }}
                          onBlur={(e) => {
                            if (isMiktarPassive) return;
                            const val = e.target.value.trim();
                            if (val !== "") {
                              handleLineFieldChange(row.id, "miktar", formatMiktar(val));
                            }
                          }}
                          onKeyDown={(e) => handleCellKeyDown(e, idx, "miktar")}
                          title={isMiktarMissing ? "Lütfen geçerli bir miktar giriniz" : undefined}
                        />
                      </td>
                      )}

                      {/* Kur */}
                      {effectiveColVisibility.kur && (
                      <td className="p-0" style={{ borderRight: "1px solid #e2e8f0" }}>
                        <input
                          id={`grid-input-${idx}-kur`}
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          disabled={isLocked || isTL || !kurAcik}
                          readOnly={isTL || !kurAcik}
                          tabIndex={isTL || !kurAcik ? -1 : undefined}
                          className={`form-control form-control-sm border-0 p-0 px-2 shadow-none font-monospace text-end ${isTL ? "text-muted" : (isKurMissing ? "text-danger fw-bold" : "")
                            }`}
                          style={{
                            height: "26px",
                            fontSize: "13px",
                            backgroundColor: (isTL || !kurAcik) ? "#e9ecef" : (isKurMissing ? "#fee2e2" : "transparent"),
                            border: isKurMissing ? "1.5px solid #dc2626" : "none",
                            borderRadius: isKurMissing ? "3px" : undefined,
                            cursor: (isTL || !kurAcik) ? "not-allowed" : undefined,
                          }}
                          value={isTL ? "" : row.kur}
                          onFocus={() => {
                            setActiveRowIndex(idx);
                            cleanupEmptyRows(idx);
                          }}
                          onChange={(e) => {
                            if (!isTL && kurAcik) {
                              delete warnedKurRowMapRef.current[row.id];
                              handleLineFieldChange(row.id, "kur", e.target.value);
                            }
                          }}
                          onBlur={(e) => {
                            if (isTL || !kurAcik) return;
                            const val = e.target.value.trim();
                            if (val !== "") {
                              let num = parseFloat(val.replace(/,/g, "."));
                              if (!isNaN(num) && num > 0) {
                                const p = paraList.find((x) =>
                                  (row.paraId && x.id === row.paraId) ||
                                  (x.kod && row.paraKodu && x.kod.toUpperCase().trim() === String(row.paraKodu).toUpperCase().trim())
                                );
                                let hasWarning = false;
                                let hasError = false;
                                if (p) {
                                  const alis = resolveCurrencyRate(p, 0, kurTuru);
                                  const satis = resolveCurrencyRate(p, 1, kurTuru);
                                  const ref = resolveCurrencyRate(p, tip, kurTuru);
                                  const gise = { kur: ref || alis || satis, alis: alis || null, satis: satis || null };
                                  const res = kurDegeriniSinirla(kYetki, gise, num, kurKurusSayisi);
                                  if (res.degisti) {
                                    num = res.kur;
                                  }
                                  const denetim = kurDenetle(kYetki, gise, num, `${idx + 1}. satır kuru`);
                                  if (denetim.sinirKur) {
                                    num = denetim.sinirKur;
                                  }
                                  if (denetim.hata) {
                                    setNotification({ type: "danger", message: denetim.hata });
                                    hasError = true;
                                  } else if (denetim.uyari) {
                                    setNotification({ type: "warning", message: denetim.uyari });
                                    hasWarning = true;
                                  }
                                }
                                const formattedKur = num.toFixed(kurKurusSayisi);
                                handleLineFieldChange(row.id, "kur", formattedKur);
                              }
                            }
                          }}
                          onKeyDown={(e) => handleCellKeyDown(e, idx, "kur")}
                          title={isTL ? "TL için kur girilmez" : !kurAcik ? "Kur değiştirme yetkiniz yok" : isKurMissing ? "Lütfen geçerli bir kur giriniz" : undefined}
                        />
                      </td>
                      )}

                      {/* % (Komisyon %) */}
                      {effectiveColVisibility.komisyonOrani && (
                        <td className="p-0" style={{ borderRight: "1px solid #e2e8f0" }}>
                          <input
                            id={`grid-input-${idx}-komisyonOrani`}
                            readOnly={!kYetki.komisyonAlma}
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            disabled={isLocked}
                            className="form-control form-control-sm border-0 p-0 px-1 shadow-none text-center font-monospace"
                            style={{ height: "26px", fontSize: "12px", backgroundColor: "transparent" }}
                            value={row.komisyonOrani}
                            onFocus={() => {
                              setActiveRowIndex(idx);
                              cleanupEmptyRows(idx);
                            }}
                            onChange={(e) => handleLineFieldChange(row.id, "komisyonOrani", e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, "komisyonOrani")}
                          />
                        </td>
                      )}

                      {/* Komisyon */}
                      {effectiveColVisibility.komisyon && (
                        <td className="p-0" style={{ borderRight: "1px solid #e2e8f0" }}>
                          <input
                            id={`grid-input-${idx}-komisyon`}
                            readOnly={!kYetki.komisyonAlma}
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            disabled={isLocked}
                            className="form-control form-control-sm border-0 p-0 px-2 shadow-none text-end font-monospace"
                            style={{ height: "26px", fontSize: "12px", backgroundColor: "transparent" }}
                            value={row.komisyon}
                            onFocus={() => {
                              setActiveRowIndex(idx);
                              cleanupEmptyRows(idx);
                            }}
                            onChange={(e) => handleLineFieldChange(row.id, "komisyon", e.target.value)}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, "komisyon")}
                          />
                        </td>
                      )}

                      {/* % (BMV %) - Read-Only (Müdahale edilemez) */}
                      {effectiveColVisibility.bmvOrani && (
                        <td className="p-0" style={{ borderRight: "1px solid #e2e8f0" }}>
                          <input
                            id={`grid-input-${idx}-bmvOrani`}
                            type="text"
                            readOnly
                            tabIndex={-1}
                            disabled={isLocked}
                            className="form-control form-control-sm border-0 p-0 px-1 shadow-none text-center font-monospace"
                            style={{ height: "26px", fontSize: "12px", backgroundColor: "#f8fafc", cursor: "default" }}
                            value={row.bmvOrani ? String(row.bmvOrani).replace(".", ",") : ""}
                          />
                        </td>
                      )}

                      {/* BMV - Read-Only (Müdahale edilemez) */}
                      {effectiveColVisibility.bmv && (
                        <td className="p-0" style={{ borderRight: "1px solid #e2e8f0" }}>
                          <input
                            id={`grid-input-${idx}-bmv`}
                            type="text"
                            readOnly
                            tabIndex={-1}
                            disabled={isLocked}
                            className="form-control form-control-sm border-0 p-0 px-2 shadow-none text-end font-monospace"
                            style={{ height: "26px", fontSize: "12px", backgroundColor: "#f8fafc", cursor: "default" }}
                            value={row.bmv !== "" && row.bmv !== undefined && row.bmv !== null && parseDecimal(row.bmv) > 0
                              ? parseDecimal(row.bmv).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                              : ""}
                          />
                        </td>
                      )}

                      {/* % (KMV %) - Read-Only (Müdahale edilemez, doğrudan istatistikten gelir) */}
                      {effectiveColVisibility.kmvOrani && (
                        <td className="p-0" style={{ borderRight: "1px solid #e2e8f0" }}>
                          <input
                            id={`grid-input-${idx}-kmvOrani`}
                            type="text"
                            readOnly
                            tabIndex={-1}
                            disabled={isLocked}
                            className="form-control form-control-sm border-0 p-0 px-1 shadow-none text-center font-monospace"
                            style={{ height: "26px", fontSize: "12px", backgroundColor: "#f8fafc", cursor: "default", userSelect: "none" }}
                            value={row.kmvOrani ? String(row.kmvOrani).replace(".", ",") : ""}
                          />
                        </td>
                      )}

                      {/* KMV - Read-Only (Müdahale edilemez, doğrudan istatistikten gelir) */}
                      {effectiveColVisibility.kmv && (
                        <td className="p-0" style={{ borderRight: "1px solid #e2e8f0" }}>
                          <input
                            id={`grid-input-${idx}-kmv`}
                            type="text"
                            readOnly
                            tabIndex={-1}
                            disabled={isLocked}
                            className="form-control form-control-sm border-0 p-0 px-2 shadow-none text-end font-monospace"
                            style={{ height: "26px", fontSize: "12px", backgroundColor: "#f8fafc", cursor: "default", userSelect: "none" }}
                            value={row.kmv !== "" && row.kmv !== undefined && row.kmv !== null && parseDecimal(row.kmv) > 0
                              ? parseDecimal(row.kmv).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                              : ""}
                          />
                        </td>
                      )}

                      {/* Tutar */}
                      {effectiveColVisibility.tutar && (
                        <td className="p-0">
                          <input
                            id={`grid-input-${idx}-tutar`}
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            disabled={isLocked || !kurAcik}
                            readOnly={!kurAcik}
                            tabIndex={!kurAcik ? -1 : undefined}
                            className="form-control form-control-sm border-0 p-0 px-2 shadow-none text-end font-monospace fw-bold text-dark"
                            style={{
                              height: "26px",
                              fontSize: "13px",
                              backgroundColor: (isLocked || !kurAcik) ? "#e9ecef" : "transparent",
                              cursor: (isLocked || !kurAcik) ? "not-allowed" : undefined,
                            }}
                            value={
                              editingTutar?.rowId === row.id
                                ? editingTutar.value
                                : row.tutar !== "" && row.tutar !== undefined && row.tutar !== null
                                  ? (typeof row.tutar === "number" ? formatTutar(row.tutar, tlKurusSayisi) : row.tutar)
                                  : ""
                            }
                            onFocus={(e) => {
                              setActiveRowIndex(idx);
                              cleanupEmptyRows(idx);
                              const curKur = parseKur(row.kur);
                              tutarEditBaseKurRef.current = curKur > 0 ? { rowId: row.id, kur: curKur } : null;
                              if (kurAcik) {
                                const el = e.currentTarget;
                                const prevVal = el.value;
                                const selStart = el.selectionStart;
                                const selEnd = el.selectionEnd;
                                // Düzenlemeye girerken binlik noktaları kaldır; yazma bitince (blur/Enter/Tab) basamaklama yapılır
                                const rawStr = sanitizeRawTutarInput(prevVal);
                                setEditingTutar({ rowId: row.id, value: rawStr });
                                if (rawStr !== prevVal && selStart !== null && selEnd !== null) {
                                  const dotsBeforeStart = (prevVal.slice(0, selStart).match(/\./g) || []).length;
                                  const dotsBeforeEnd = (prevVal.slice(0, selEnd).match(/\./g) || []).length;
                                  const nextStart = Math.max(0, selStart - dotsBeforeStart);
                                  const nextEnd = Math.max(0, selEnd - dotsBeforeEnd);
                                  requestAnimationFrame(() => {
                                    if (document.activeElement === el) {
                                      el.setSelectionRange(nextStart, nextEnd);
                                    }
                                  });
                                }
                              }
                            }}
                            onChange={(e) => {
                              if (kurAcik) {
                                const input = e.target;
                                const rawVal = input.value;
                                const selStart = input.selectionStart ?? rawVal.length;
                                const cleaned = sanitizeRawTutarInput(rawVal);
                                setEditingTutar({ rowId: row.id, value: cleaned });
                                handleLineFieldChange(row.id, "tutar", cleaned);
                                if (cleaned !== rawVal) {
                                  const diff = rawVal.length - cleaned.length;
                                  const nextPos = Math.max(0, selStart - diff);
                                  requestAnimationFrame(() => {
                                    if (document.activeElement === input) {
                                      input.setSelectionRange(nextPos, nextPos);
                                    }
                                  });
                                }
                              }
                            }}
                            onBlur={(e) => {
                              setEditingTutar((prev) => (prev?.rowId === row.id ? null : prev));
                              if (!kurAcik) return;
                              const val = e.target.value.trim();
                              if (val !== "") {
                                const num = parseDecimal(val);
                                if (!isNaN(num) && num > 0) {
                                  handleLineFieldChange(row.id, "tutar", formatTutar(num, tlKurusSayisi), true);
                                }
                              }
                              tutarEditBaseKurRef.current = null;
                            }}
                            onKeyDown={(e) => {
                              handleCellKeyDown(e, idx, "tutar");
                            }}
                            title={!kurAcik ? "Kur değiştirme yetkiniz yok" : undefined}
                          />
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>

          {/* Calculations & Totals Area */}
          <Row className="mt-3 g-3 align-items-center">
            {/* Sol Alt: Toplam tutar & Toplam masraf */}
            <Col md={3}>
              <div className="d-flex align-items-center mb-2">
                <span className="small fw-semibold text-secondary text-nowrap" style={{ minWidth: "100px" }}>
                  Toplam tutar
                </span>
                <input
                  type="text"
                  readOnly
                  className="form-control form-control-sm text-end font-monospace fw-bold bg-light"
                  style={{ maxWidth: "140px" }}
                  value={totalTutar.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                />
              </div>
              <div className="d-flex align-items-center">
                <span className="small fw-semibold text-secondary text-nowrap" style={{ minWidth: "100px" }}>
                  Toplam masraf
                </span>
                <input
                  type="text"
                  readOnly
                  className="form-control form-control-sm text-end font-monospace fw-bold bg-light"
                  style={{ maxWidth: "140px" }}
                  value={totalMasraf.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                />
              </div>
            </Col>

            {/* Orta Alt: Fonksiyon Tuşları Şeridi */}
            <Col md={6}>
              <div
                className="p-1.5 rounded d-flex flex-wrap align-items-center justify-content-center gap-1.5 border shadow-2xs"
                style={{ backgroundColor: "#e0f2fe", color: "#0369a1" }}
              >
                <Button size="sm" variant="light" className="px-2 py-0.5 border text-dark fw-bold text-nowrap flex-shrink-0" style={{ fontSize: "11.5px" }} onClick={() => openIstatistikModalWithTerm("")}>
                  F3) İst.
                </Button>
                <Button size="sm" variant="light" className="px-2 py-0.5 border text-dark fw-bold text-nowrap flex-shrink-0" style={{ fontSize: "11.5px" }} onClick={() => setShowKurListesiModal(true)}>
                  F4) Kur
                </Button>
                <Button size="sm" variant="light" className="px-2 py-0.5 border text-dark fw-bold text-nowrap flex-shrink-0" style={{ fontSize: "11.5px" }} onClick={() => { fetchVezneBalances(vezneId); setShowVezneBakiyeModal(true); }}>
                  F5) Vezne
                </Button>
                <Button size="sm" variant="light" className="px-2 py-0.5 border text-dark fw-bold text-nowrap flex-shrink-0" style={{ fontSize: "11.5px" }} onClick={() => setShowBankaTlHesabiModal(true)} title="Banka TL Hesabı (Shift+F5)">
                  Shift+F5) Banka TL Hesabı
                </Button>
                <Button size="sm" variant="light" className="px-2 py-0.5 border text-dark fw-bold text-nowrap flex-shrink-0" style={{ fontSize: "11.5px" }} onMouseDown={(e) => e.preventDefault()} onClick={handleOpenTlHesabi}>
                  F6) TL Hesabı
                </Button>
                <Button size="sm" variant="light" className="px-2 py-0.5 border text-dark fw-bold text-nowrap flex-shrink-0" style={{ fontSize: "11.5px" }} onClick={() => setShowArbitrajModal(true)}>
                  F7) Arbitraj
                </Button>
                <Button size="sm" variant="light" className="px-2 py-0.5 border text-dark fw-bold text-nowrap flex-shrink-0" style={{ fontSize: "11.5px" }} onClick={handleOpenDetayModal}>
                  F8) Detay
                </Button>
                <Button size="sm" variant="light" className="px-2 py-0.5 border text-dark fw-bold text-nowrap flex-shrink-0" style={{ fontSize: "11.5px" }} onClick={handleOpenBanknotSay}>
                  F9) Banknot Say
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  className="px-2.5 py-0.5 border text-white fw-bold shadow-xs d-inline-flex align-items-center gap-1 text-nowrap flex-shrink-0"
                  style={{ fontSize: "11.5px", backgroundColor: "#2563eb", borderColor: "#1d4ed8" }}
                  onClick={handleOpenPrintPreview}
                  title="Fişi kaydetmeden standart döviz fişi olarak yazdır / önizle (Teklif)"
                >
                  <IconPrinter size={14} /> Teklif Yazdır
                </Button>
                <Button
                  size="sm"
                  variant="info"
                  className="px-2.5 py-0.5 border text-white fw-bold shadow-xs d-inline-flex align-items-center gap-1 text-nowrap flex-shrink-0"
                  style={{ fontSize: "11.5px", backgroundColor: "#0284c7", borderColor: "#0369a1" }}
                  onClick={handleOpenTeklifTaniModal}
                  title="Müşteri Tanı Formu ve Döviz Fişi (A4 - Shift+F10)"
                >
                  <IconFileText size={14} /> Shift+F10) Müşteri Tanı Formu
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="px-2.5 py-0.5 border text-white fw-bold shadow-xs d-inline-flex align-items-center gap-1 text-nowrap flex-shrink-0"
                  style={{ fontSize: "11.5px", backgroundColor: "#475569", borderColor: "#334155" }}
                  onClick={() => void openSonIslemlerModal()}
                  title="Bu veznenin son 50 işlemi (Shift+F3)"
                >
                  <IconHistory size={14} /> Shift+F3) Son İşlemler
                </Button>
                {Boolean(cariKartId && Number(cariKartId) > 0) && (
                  <Button
                    size="sm"
                    variant="dark"
                    className="px-2.5 py-0.5 border text-white fw-bold shadow-xs d-inline-flex align-items-center gap-1 text-nowrap flex-shrink-0"
                    style={{ fontSize: "11.5px", backgroundColor: "#334155", borderColor: "#1e293b" }}
                    onClick={() => setShowCerceveSozlesmeModal(true)}
                    title="Yabancı Para Alım – Satım Çerçeve Sözleşmesi (A4 / PDF)"
                  >
                    <IconFileText size={14} /> Çerçeve Sözleşme
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="light"
                  className="px-2 py-0.5 border text-success fw-bold text-nowrap flex-shrink-0"
                  style={{ fontSize: "11.5px" }}
                  onClick={handleToolbarNew}
                  title="Yeni Fiş / Kayıt (Ctrl+N)"
                >
                  Ctrl+N) Yeni Kayıt
                </Button>
                {isDuzeltmeMode && (
                  <>
                    <Button size="sm" variant="light" className="px-2 py-0.5 border text-secondary fw-semibold text-nowrap flex-shrink-0" style={{ fontSize: "11px" }} onClick={handleFirst} title="İlk Kayıt (Ctrl+PageUp)">
                      Ctrl+PgUp) İlk
                    </Button>
                    <Button size="sm" variant="light" className="px-2 py-0.5 border text-secondary fw-semibold text-nowrap flex-shrink-0" style={{ fontSize: "11px" }} onClick={handlePrev} title="Önceki Kayıt (PageUp)">
                      PgUp) Önceki
                    </Button>
                    <Button size="sm" variant="light" className="px-2 py-0.5 border text-secondary fw-semibold text-nowrap flex-shrink-0" style={{ fontSize: "11px" }} onClick={handleNext} title="Sonraki Kayıt (PageDown)">
                      PgDn) Sonraki
                    </Button>
                    <Button size="sm" variant="light" className="px-2 py-0.5 border text-secondary fw-semibold text-nowrap flex-shrink-0" style={{ fontSize: "11px" }} onClick={handleLast} title="Son Kayıt (Ctrl+PageDown)">
                      Ctrl+PgDn) Son
                    </Button>
                  </>
                )}
                {isMasakLimitExceeded && (
                  <span
                    className="d-inline-flex align-items-center gap-1 px-2 py-0.5 rounded border erp-mukerrer-input border-danger bg-danger-subtle text-danger fw-bold"
                    style={{ fontSize: "11.5px", cursor: "pointer" }}
                    onClick={() => setShowMasakCustomerWarningModal(true)}
                    title={`MASAK Bildirim Sınırı Aşıldı: ${masakLimitLabel}`}
                  >
                    <IconAlertTriangle size={14} className="text-danger" />
                    <span>MASAK Sınırı ({masakStatus.type === "altin" ? "Altın" : masakStatus.type === "doviz" ? "Döviz" : masakStatus.type === "kimlik" ? "TC/VKN" : "TL"})</span>
                  </span>
                )}
              </div>
            </Col>

            {/* Sağ Alt: Son toplam & Ödenecek / Alınacak TL */}
            <Col md={3}>
              <div className="d-flex align-items-center mb-2">
                <span className="small fw-semibold text-secondary text-nowrap" style={{ minWidth: "100px" }}>
                  Son toplam
                </span>
                <input
                  type="text"
                  readOnly
                  className="form-control form-control-sm text-end font-monospace fw-bold bg-light"
                  style={{ maxWidth: "140px" }}
                  value={sonToplam.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                />
              </div>
              <div className="d-flex align-items-center">
                <span className="small fw-bold text-dark text-nowrap" style={{ minWidth: "100px" }}>
                  {tip === 1 ? "Alınacak TL" : "Ödenecek TL"}
                </span>
                <input
                  type="text"
                  readOnly
                  className="form-control form-control-sm text-end font-monospace fw-bold text-primary bg-light"
                  style={{ maxWidth: "140px" }}
                  value={sonToplam.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                />
              </div>
            </Col>
          </Row>
        </Card.Body>
      </Card>



      {/* DETAY MODAL (F8) matching Screenshot 3 */}
      {showDetayModal && (
      <Modal
        show={showDetayModal}
        onHide={() => setShowDetayModal(false)}
        size="lg"
        centered
        backdrop="static"
      >
        <Modal.Header closeButton className="py-2 bg-light">
          <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2">
            <IconUser size={18} className="text-primary" />
            Detay (Müşteri & Kimlik Formu)
          </Modal.Title>
        </Modal.Header>
        <Modal.Body ref={detayContainerRef} className="p-3" style={{ fontSize: "13px" }}>
          <div className="d-flex align-items-center gap-2 mb-3 pb-2 border-bottom">
            <span className="fw-semibold text-secondary text-nowrap" style={{ minWidth: "80px" }}>
              Ünvan
            </span>
            <Form.Control
              type="text"
              size="sm"
              className="fw-semibold"
              data-detay-idx={0}
              onKeyDown={(e) => handleDetayFieldKeyDown(e, 0)}
              value={unvan}
              onChange={(e) => setUnvan(e.target.value)}
              onBlur={() => {
                if (!unvan || !unvan.trim() || isAnonymousCustomerName(unvan)) {
                  setUnvan(DEFAULT_CUSTOMER_NAME);
                }
              }}
              placeholder={DEFAULT_CUSTOMER_NAME}
            />
            <Button variant="link" size="sm" className="p-0 text-secondary" title="Ek Bilgiler">
              <IconPaperclip size={18} />
            </Button>
            <Button
              variant="outline-success"
              size="sm"
              className="d-flex align-items-center gap-1 text-nowrap px-2 py-1"
              onClick={() => {
                setNotification({ type: "info", message: "Kayıtsız müşteri bilgileri geçici olarak kaydedildi." });
              }}
            >
              <IconCheck size={16} /> Kayıtsız müşteri kaydet
            </Button>
          </div>

          <Row className="g-3">
            {/* Left Column */}
            <Col md={6}>
              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Cari tipi</span>
                <Form.Select
                  size="sm"
                  data-detay-idx={1}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 1)}
                  value={detayCariTipi}
                  onChange={(e) => setDetayCariTipi(e.target.value)}
                >
                  <option value="Şahıs">Şahıs</option>
                  <option value="Firma">Firma / Şirket</option>
                </Form.Select>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Yetkili kişi</span>
                <InputGroup size="sm">
                  <Form.Control
                    data-detay-idx={2}
                    onKeyDown={(e) => handleDetayFieldKeyDown(e, 2, "yetkiliKisi")}
                    value={detayYetkiliKisi}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDetayYetkiliKisi(val);
                      if (!val.trim()) {
                        setDetayYetkiliKisiId(undefined);
                      } else {
                        const found = cariList.find(
                          (c) => (c.yetkiliKisi || "").toLowerCase().trim() === val.toLowerCase().trim() ||
                            (c.ad || "").toLowerCase().trim() === val.toLowerCase().trim() ||
                            String(c.kod || "").trim() === val.trim()
                        );
                        setDetayYetkiliKisiId(found ? Number(found.id) : undefined);
                      }
                    }}
                  />
                  <Button
                    variant="outline-secondary"
                    title="Yetkili Kişi Seçimi (F4)"
                    onClick={() => setActiveLookupType("yetkiliKisi")}
                  >
                    <IconBinoculars size={13} />
                  </Button>
                </InputGroup>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Ülke</span>
                <InputGroup size="sm">
                  <Form.Control
                    data-detay-idx={3}
                    onKeyDown={(e) => handleDetayFieldKeyDown(e, 3, "ulke")}
                    value={detayUlke}
                    maxLength={50}
                    onChange={(e) => {
                      const val = e.target.value.slice(0, 50);
                      setDetayUlke(val);
                      if (!val.trim()) {
                        setDetayUlkeId(undefined);
                      } else {
                        const found = findUlkeByText(lookupData.ulkeList, val);
                        setDetayUlkeId(found ? Number(found.id) : undefined);
                      }
                    }}
                  />
                  <Button
                    variant="outline-secondary"
                    title="Ülke Seçimi (F4)"
                    onClick={() => setActiveLookupType("ulke")}
                  >
                    <IconBinoculars size={13} />
                  </Button>
                </InputGroup>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Uyruk</span>
                <InputGroup size="sm">
                  <Form.Control
                    data-detay-idx={4}
                    onKeyDown={(e) => handleDetayFieldKeyDown(e, 4, "uyruk")}
                    value={detayUyruk}
                    maxLength={50}
                    onChange={(e) => {
                      const val = e.target.value.slice(0, 50);
                      setDetayUyruk(val);
                      if (!val.trim()) {
                        setDetayUyrukId(undefined);
                      } else {
                        const found = findUlkeByText(lookupData.uyrukList, val);
                        setDetayUyrukId(found ? Number(found.id) : undefined);
                      }
                    }}
                  />
                  <Button
                    variant="outline-secondary"
                    title="Uyruk Seçimi (F4)"
                    onClick={() => setActiveLookupType("uyruk")}
                  >
                    <IconBinoculars size={13} />
                  </Button>
                </InputGroup>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Pasaport no</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={5}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 5)}
                  value={detayPasaportNo}
                  maxLength={30}
                  onChange={(e) => setDetayPasaportNo(e.target.value.slice(0, 30))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Hukuki yapı</span>
                <InputGroup size="sm">
                  <Form.Control
                    data-detay-idx={6}
                    onKeyDown={(e) => handleDetayFieldKeyDown(e, 6, "hukukiYapi")}
                    value={detayHukukiYapi}
                    maxLength={50}
                    onChange={(e) => {
                      const val = e.target.value.slice(0, 50);
                      setDetayHukukiYapi(val);
                      if (!val) {
                        setDetayHukukiYapiId(undefined);
                      } else {
                        const found = lookupData.hukukiYapiList.find((x) => x.ad.toLowerCase().trim() === val.toLowerCase().trim() || String(x.kod || "") === val.trim() || String(x.id) === val.trim());
                        setDetayHukukiYapiId(found ? found.id : undefined);
                      }
                    }}
                  />
                  <Button
                    variant="outline-secondary"
                    title="Hukuki Yapı Seçimi (F4)"
                    onClick={() => setActiveLookupType("hukukiYapi")}
                  >
                    <IconBinoculars size={13} />
                  </Button>
                </InputGroup>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Cinsiyet</span>
                <Form.Select
                  size="sm"
                  data-detay-idx={7}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 7)}
                  value={detayCinsiyet}
                  onChange={(e) => setDetayCinsiyet(e.target.value)}
                >
                  <option value="">Seçiniz...</option>
                  <option value="Erkek">Erkek</option>
                  <option value="Kadın">Kadın</option>
                </Form.Select>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>T.C.Kimlik no</span>
                <InputGroup size="sm">
                  <Form.Control
                    data-detay-idx={8}
                    onKeyDown={(e) => handleDetayFieldKeyDown(e, 8)}
                    className={`font-monospace ${tcknDogrulandi === true ? "is-valid" : tcknDogrulandi === false ? "is-invalid" : ""}`}
                    value={vergiKimlikNo}
                    maxLength={11}
                    onChange={(e) => {
                      setVergiKimlikNo(e.target.value.replace(/\D/g, "").slice(0, 11));
                      setTcknDogrulandi(null);
                    }}
                  />
                  <Button
                    variant={tcknDogrulandi === true ? "success" : tcknDogrulandi === false ? "danger" : "outline-secondary"}
                    title="Kimlik Doğrulama Simülasyonu"
                    onClick={() => {
                      const t = (vergiKimlikNo || "").trim();
                      if (t.length === 11 && /^\d+$/.test(t)) {
                        setTcknDogrulandi(true);
                        setNotification({
                          type: "success",
                          message: `T.C. Kimlik No (${t}) doğrulaması başarılı. Nüfus ve Vatandaşlık İşleri kaydı teyit edildi.`,
                        });
                      } else {
                        setTcknDogrulandi(false);
                        setNotification({
                          type: "warning",
                          message: "Geçersiz T.C. Kimlik Numarası! Lütfen 11 haneli nüfus kimlik numaranızı kontrol ediniz.",
                        });
                      }
                    }}
                  >
                    {tcknDogrulandi === true ? <IconCheck size={13} /> : tcknDogrulandi === false ? <IconAlertTriangle size={13} /> : <IconWorld size={13} />}
                  </Button>
                  <Button
                    variant="outline-danger"
                    className="px-2 py-0 d-flex align-items-center justify-content-center gap-1"
                    style={{ fontSize: "11px", fontWeight: 600 }}
                    onClick={() => handleSearchMasak(unvan, vergiKimlikNo)}
                    disabled={isSearchingMasak}
                    title="Bu TC/VKN ile MASAK Listelerinde Sorgula"
                  >
                    {isSearchingMasak ? <Spinner animation="border" size="sm" /> : <IconShieldExclamation size={13} color="#dc2626" />}
                    <span>MASAK</span>
                  </Button>
                </InputGroup>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Geçerlilik tarihi</span>
                <Form.Control
                  data-detay-idx={9}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 9)}
                  type={gecerlilikFocused || detayGecerlilikTarihi ? "date" : "text"}
                  size="sm"
                  placeholder=""
                  value={detayGecerlilikTarihi}
                  onChange={(e) => setDetayGecerlilikTarihi(e.target.value)}
                  onFocus={() => setGecerlilikFocused(true)}
                  onBlur={() => setGecerlilikFocused(false)}
                  className="font-monospace"
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Doğum tarihi</span>
                <Form.Control
                  data-detay-idx={10}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 10)}
                  type={dogumFocused || detayDogumTarihi ? "date" : "text"}
                  size="sm"
                  placeholder=""
                  value={detayDogumTarihi}
                  onChange={(e) => setDetayDogumTarihi(e.target.value)}
                  onFocus={() => setDogumFocused(true)}
                  onBlur={() => setDogumFocused(false)}
                  className="font-monospace"
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Doğum yeri</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={11}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 11)}
                  value={detayDogumYeri}
                  maxLength={100}
                  onChange={(e) => setDetayDogumYeri(e.target.value.slice(0, 100))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Belge türü</span>
                <Form.Select
                  size="sm"
                  data-detay-idx={12}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 12)}
                  value={detayKimlikBelgeTuru}
                  onChange={(e) => setDetayKimlikBelgeTuru(Number(e.target.value))}
                >
                  <option value={0}>T.C. Kimlik</option>
                  <option value={1}>Pasaport</option>
                  <option value={2}>Ehliyet</option>
                  <option value={3}>Vergi Levhası</option>
                </Form.Select>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Kimlik kaynağı</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={13}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 13)}
                  value={detayKimlikKaynagi}
                  maxLength={50}
                  onChange={(e) => setDetayKimlikKaynagi(e.target.value.slice(0, 50))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Kimlik seri no</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={14}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 14)}
                  value={detayKimlikSeriNo}
                  maxLength={30}
                  onChange={(e) => setDetayKimlikSeriNo(e.target.value.slice(0, 30))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Baba adı</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={15}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 15)}
                  value={detayBabaAdi}
                  maxLength={50}
                  onChange={(e) => setDetayBabaAdi(e.target.value.slice(0, 50))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Anne adı</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={16}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 16)}
                  value={detayAnneAdi}
                  maxLength={50}
                  onChange={(e) => setDetayAnneAdi(e.target.value.slice(0, 50))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Vergi dairesi</span>
                <InputGroup size="sm">
                  <Form.Control
                    data-detay-idx={17}
                    onKeyDown={(e) => handleDetayFieldKeyDown(e, 17, "vergiDairesi")}
                    value={detayVergiDairesi}
                    maxLength={100}
                    onChange={(e) => {
                      const val = e.target.value.slice(0, 100);
                      setDetayVergiDairesi(val);
                      if (!val.trim()) {
                        setDetayVergiDairesiId(undefined);
                      } else {
                        const matchVd = lookupData.vergiDairesiList.find(
                          (v) => v.ad.toLowerCase().trim() === val.toLowerCase().trim() ||
                            String(v.kod || "").trim() === val.trim() ||
                            String(v.id) === val.trim()
                        );
                        setDetayVergiDairesiId(matchVd ? matchVd.id : undefined);
                      }
                    }}
                  />
                  <Button
                    variant="outline-secondary"
                    title="Vergi Dairesi Seçimi (F4)"
                    onClick={() => setActiveLookupType("vergiDairesi")}
                  >
                    <IconBinoculars size={13} />
                  </Button>
                </InputGroup>
              </div>
            </Col>

            {/* Right Column */}
            <Col md={6}>
              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Adres</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={18}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 18)}
                  value={detayAdres}
                  maxLength={250}
                  onChange={(e) => setDetayAdres(e.target.value.slice(0, 250))}
                  onBlur={() => syncTekIlIlceAdres()}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Posta kodu</span>
                <InputGroup size="sm">
                  <Form.Control
                    data-detay-idx={19}
                    onKeyDown={(e) => handleDetayFieldKeyDown(e, 19, "postaKodu")}
                    value={detayPostaKodu}
                    maxLength={20}
                    onChange={(e) => {
                      const v = e.target.value.slice(0, 20);
                      setDetayPostaKodu(v);
                      if (!v.trim()) {
                        setDetayPostaKoduId(undefined);
                      } else {
                        const pList = (lookupData.postaKoduList && lookupData.postaKoduList.length > 0) ? lookupData.postaKoduList : DEFAULT_POSTA_KODLARI;
                        const matchPk = pList.find(
                          (p) =>
                            String(p.kod).trim().toLowerCase() === v.trim().toLowerCase() ||
                            String(p.id).trim() === v.trim() ||
                            (p.ad && p.ad.toLowerCase().trim() === v.toLowerCase().trim())
                        );
                        setDetayPostaKoduId(matchPk ? matchPk.id : undefined);
                        if (matchPk) {
                          if (!detayIlce && matchPk.ilce) {
                            setDetayIlce(matchPk.ilce);
                            const ilceSource = (lookupData.ilceList && lookupData.ilceList.length > 0) ? lookupData.ilceList : DEFAULT_ILCELER;
                            const foundIlce = ilceSource.find((c) => c.ad?.toLowerCase().trim() === matchPk.ilce?.toLowerCase().trim());
                            if (foundIlce) setDetayIlceId(foundIlce.id);
                          }
                          if (!detayIl && matchPk.il) {
                            setDetayIl(matchPk.il);
                            const foundIl = lookupData.ilList.find((l) => l.ad?.toLowerCase().trim() === matchPk.il?.toLowerCase().trim());
                            if (foundIl) setDetayIlId(foundIl.id);
                          }
                        }
                      }
                    }}
                    placeholder="Posta kodu"
                  />
                  <Button
                    variant="outline-secondary"
                    title="Posta Kodu Seçimi (F4)"
                    onClick={() => setActiveLookupType("postaKodu")}
                  >
                    <IconBinoculars size={13} />
                  </Button>
                </InputGroup>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>İlçe</span>
                <InputGroup size="sm">
                  <Form.Control
                    data-detay-idx={20}
                    onKeyDown={(e) => handleDetayFieldKeyDown(e, 20, "ilce")}
                    value={detayIlce}
                    maxLength={50}
                    onChange={(e) => {
                      const val = e.target.value.slice(0, 50);
                      setDetayIlce(val);
                      if (!val) {
                        setDetayIlceId(undefined);
                      } else {
                        const ilceSource = (lookupData.ilceList && lookupData.ilceList.length > 0) ? lookupData.ilceList : DEFAULT_ILCELER;
                        const found = ilceSource.find((x) => x.ad.toLowerCase().trim() === val.toLowerCase().trim() || String(x.kod || "") === val.trim() || String(x.id) === val.trim());
                        setDetayIlceId(found ? found.id : undefined);
                      }
                    }}
                    onBlur={() => syncTekIlIlceAdres()}
                  />
                  <Button
                    variant="outline-secondary"
                    title="İlçe Seçimi (F4)"
                    onClick={() => setActiveLookupType("ilce")}
                  >
                    <IconBinoculars size={13} />
                  </Button>
                </InputGroup>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>İl</span>
                <InputGroup size="sm">
                  <Form.Control
                    data-detay-idx={21}
                    onKeyDown={(e) => handleDetayFieldKeyDown(e, 21, "il")}
                    value={detayIl}
                    maxLength={50}
                    onChange={(e) => {
                      const val = e.target.value.slice(0, 50);
                      setDetayIl(val);
                      if (!val.trim()) {
                        setDetayIlId(undefined);
                      } else {
                        const matchIl = lookupData.ilList.find(
                          (i) => i.ad.toLowerCase().trim() === val.toLowerCase().trim() ||
                            String(i.kod || "").trim() === val.trim() ||
                            String(i.id) === val.trim()
                        );
                        setDetayIlId(matchIl ? matchIl.id : undefined);
                      }
                    }}
                    onBlur={() => syncTekIlIlceAdres()}
                  />
                  <Button
                    variant="outline-secondary"
                    title="İl / Şehir Seçimi (F4)"
                    onClick={() => setActiveLookupType("il")}
                  >
                    <IconBinoculars size={13} />
                  </Button>
                </InputGroup>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>E-Posta</span>
                <Form.Control
                  type="email"
                  size="sm"
                  data-detay-idx={22}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 22)}
                  value={detayEposta}
                  maxLength={100}
                  onChange={(e) => setDetayEposta(e.target.value.slice(0, 100))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Telefon</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={23}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 23)}
                  value={detayTelefon}
                  maxLength={20}
                  onChange={(e) => setDetayTelefon(e.target.value.replace(/[^0-9+\s-]/g, "").slice(0, 20))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Vekil</span>
                <Form.Select
                  size="sm"
                  data-detay-idx={24}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 24)}
                  value={detayVekil}
                  onChange={(e) => setDetayVekil(e.target.value)}
                >
                  <option value="Yok">Yok</option>
                  <option value="Var">Var</option>
                </Form.Select>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Vekil tipi</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={25}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 25)}
                  value={detayVekilTipi}
                  maxLength={30}
                  onChange={(e) => setDetayVekilTipi(e.target.value.slice(0, 30))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Vekil adı</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={26}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 26)}
                  value={detayVekilAdi}
                  maxLength={50}
                  onChange={(e) => setDetayVekilAdi(e.target.value.slice(0, 50))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Vergi kimlik no</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={27}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 27)}
                  value={detayVekilKimlikNo}
                  maxLength={11}
                  onChange={(e) => setDetayVekilKimlikNo(e.target.value.replace(/\D/g, "").slice(0, 11))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Meslek</span>
                <InputGroup size="sm">
                  <Form.Control
                    data-detay-idx={28}
                    onKeyDown={(e) => handleDetayFieldKeyDown(e, 28, "meslek")}
                    value={detayMeslek}
                    maxLength={50}
                    onChange={(e) => {
                      const val = e.target.value.slice(0, 50);
                      setDetayMeslek(val);
                      if (!val.trim()) {
                        setDetayMeslekId(undefined);
                      } else {
                        const matchM = lookupData.meslekList.find(
                          (m) => m.ad.toLowerCase().trim() === val.toLowerCase().trim() ||
                            String(m.kod || "").trim() === val.trim() ||
                            String(m.id) === val.trim()
                        );
                        setDetayMeslekId(matchM ? matchM.id : undefined);
                      }
                    }}
                  />
                  <Button
                    variant="outline-secondary"
                    title="Meslek Seçimi (F4)"
                    onClick={() => setActiveLookupType("meslek")}
                  >
                    <IconBinoculars size={13} />
                  </Button>
                </InputGroup>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Meslek ünvanı</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={29}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 29)}
                  value={detayMeslekUnvani}
                  maxLength={100}
                  placeholder="Meslek / ünvan"
                  onChange={(e) => setDetayMeslekUnvani(e.target.value.slice(0, 100))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Çalıştığı kurum</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={30}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 30)}
                  value={detayCalistigiKurum}
                  maxLength={150}
                  placeholder="Çalıştığı kurum / iş yeri"
                  onChange={(e) => setDetayCalistigiKurum(e.target.value.slice(0, 150))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Dernek Amacı</span>
                <Form.Control
                  size="sm"
                  data-detay-idx={31}
                  onKeyDown={(e) => handleDetayFieldKeyDown(e, 31)}
                  value={detayDernekAmaci}
                  maxLength={100}
                  onChange={(e) => setDetayDernekAmaci(e.target.value.slice(0, 100))}
                />
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>Banka hesabı</span>
                <InputGroup size="sm">
                  <Form.Control
                    data-detay-idx={32}
                    onKeyDown={(e) => handleDetayFieldKeyDown(e, 32, "bankaHesabi")}
                    value={detayBankaHesabi}
                    disabled={!kYetki.bankaHesabiSecme}
                    title={kYetki.bankaHesabiSecme ? undefined : "Fiş banka hesabı seçme yetkiniz yok"}
                    maxLength={100}
                    onChange={(e) => {
                      const val = e.target.value.slice(0, 100);
                      setDetayBankaHesabi(val);
                      if (!val.trim()) {
                        setDetayBankaHesabiId(undefined);
                      } else {
                        const bList = (lookupData.bankaList && lookupData.bankaList.length > 0) ? lookupData.bankaList : cariList;
                        const foundB = bList.find(
                          (x) => String(x.kod || "").trim() === val.trim() ||
                            (x.ad || "").toLowerCase().includes(val.toLowerCase().trim()) ||
                            ((x as any).unvan || "").toLowerCase().includes(val.toLowerCase().trim()) ||
                            String(x.id) === val.trim()
                        );
                        setDetayBankaHesabiId(foundB ? Number(foundB.id) : undefined);
                      }
                    }}
                    placeholder="Banka / IBAN seçiniz"
                  />
                  <Button
                    variant="outline-secondary"
                    title="Banka Hesabı Seçimi (F4)"
                    disabled={!kYetki.bankaHesabiSecme}
                    onClick={() => setActiveLookupType("bankaHesabi")}
                  >
                    <IconBinoculars size={13} />
                  </Button>
                  <Button
                    variant="outline-secondary"
                    size="sm"
                    onClick={() => {
                      if (detayBankaHesabiId) {
                        alert(`Banka Hesabı Bakiye sorgulama (ID: ${detayBankaHesabiId})`);
                      } else {
                        alert("Lütfen önce bir banka hesabı seçiniz.");
                      }
                    }}
                  >
                    Bakiye
                  </Button>
                </InputGroup>
              </div>

              <div className="d-flex align-items-center mb-2">
                <span className="text-secondary small text-nowrap" style={{ width: "110px" }}>e-Belge Not</span>
                <Form.Control
                  size="sm"
                  value={detayEBelgeNot}
                  maxLength={500}
                  title="e-Döviz belgesinin Notlar kısmına yazılır"
                  onChange={(e) => setDetayEBelgeNot(e.target.value.slice(0, 500))}
                />
              </div>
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
              labelWidth="165px"
              detayIdx={33}
              onKeyDown={(e) => handleDetayFieldKeyDown(e, 33)}
            />
          </div>
        </Modal.Body>
        <Modal.Footer className="py-2 bg-light d-flex justify-content-between">
          <Button
            variant="outline-secondary"
            size="sm"
            onClick={() => setShowGumrukModal(true)}
          >
            Gümrük
          </Button>
          <div className="d-flex align-items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              className="d-flex align-items-center gap-1 fw-bold shadow-xs"
              style={{ backgroundColor: "#0284c7", borderColor: "#0369a1" }}
              onClick={() => {
                if (handleOpenTeklifTaniModal()) {
                  setShowDetayModal(false);
                }
              }}
              title="Gerçek Kişiler İçin Müşteri Tanı Formu (A4 - Shift+F10)"
            >
              <IconFileText size={16} /> Shift+F10) Müşteri Tanı Formu
            </Button>
            <Button
              variant="success"
              size="sm"
              className="d-flex align-items-center gap-1"
              onClick={() => {
                syncTekIlIlceAdres();
                setShowDetayModal(false);
              }}
            >
              <IconCheck size={16} /> Tamam
            </Button>
          </div>
        </Modal.Footer>
      </Modal>
      )}

      {/* Dürbün / Search Modal */}
      {showSearchModal && (
      <FisDurbunModal<DovizFisListItem>
        show={showSearchModal}
        onHide={() => setShowSearchModal(false)}
        title="Döviz Fişi Listesi (Dürbün)"
        columns={fisColumns}
        getir={durbunFisGetir}
        sunucuArama
        alanlar={{ tarih: true, vezne: true, urun: true, tip: true, cari: true, tutar: true, belgeNo: true }}
        vezneler={vezneList.map((v) => ({ deger: String(v.id), ad: `${v.kod} - ${v.ad}` }))}
        urunler={paraList
          .filter((p) => !["TL", "TRY", "TRL"].includes((p.kod || "").toUpperCase().trim()))
          .map((p) => ({ deger: String(p.id), ad: `${p.kod} - ${p.ad}` }))}
        tipler={DOVIZ_DURBUN_TIPLERI}
        etiketler={{ urun: "Döviz / maden", tutar: "Toplam tutar (TL)" }}
        searchPlaceholder="Seri / belge no, ünvan veya VKN ile arayın..."
        getRowClassName={(item) => (Boolean(item.iptal) ? "lookup-danger-row" : "")}
        onSelect={(item) => {
          setShowSearchModal(false);
          if (!isDuzeltmeMode) {
            navigate(`/vezne/doviz-fisi-duzeltme?id=${item.fisId}`);
          }
          loadFisById(item.fisId);
        }}
      />
      )}

      {/* Cari / Müşteri Seçim Modalı (Kayıtlı Cariler & Kayıtsız Müşteriler) */}
      {showCariModal && (
      <MusteriSecimModal
        show={showCariModal}
        onClose={() => {
          setShowCariModal(false);
          setCariSearchTerm("");
          setCariSearchField("all");
          const caller = lastModalCallerRef.current;
          lastModalCallerRef.current = null;
          if (caller === "cariKod") {
            setTimeout(() => {
              cariKodRef.current?.focus();
              cariKodRef.current?.select();
            }, 50);
          } else if (caller === "unvan") {
            setTimeout(() => {
              unvanRef.current?.focus();
              unvanRef.current?.select();
            }, 50);
          } else if (caller === "vkn") {
            setTimeout(() => {
              vknRef.current?.focus();
              vknRef.current?.select();
            }, 50);
          }
        }}
        cariler={cariList}
        kayitsizMusteriler={kayitsizMusteriList}
        onSelectCustomer={(res) => {
          const caller = lastModalCallerRef.current;
          lastModalCallerRef.current = null;
          handleSelectCustomer(res);
          setShowCariModal(false);
          setCariSearchTerm("");
          setCariSearchField("all");
          setTimeout(() => {
            if (caller === "vkn") {
              istatistikRef.current?.focus();
              istatistikRef.current?.select();
            } else if (caller === "cariKod") {
              unvanRef.current?.focus();
              unvanRef.current?.select();
            } else if (caller === "unvan") {
              vknRef.current?.focus();
              vknRef.current?.select();
            } else {
              istatistikRef.current?.focus();
              istatistikRef.current?.select();
            }
          }, 60);
        }}
        currentUnvan={unvan}
        initialSearchTerm={cariSearchTerm}
        initialSearchField={cariSearchField}
      />
      )}

      {/* Para / Currency Lookup Modal */}
      {showParaModal && (
      <LookupModal<ParaItem>
        show={showParaModal}
        selectOnDoubleClick={true}
        onHide={() => {
          setShowParaModal(false);
          setParaModalRowId(null);
          setParaSearchTerm("");
          const caller = lastModalCallerRef.current;
          const rIdx = lastParaModalRowIndexRef.current;
          lastModalCallerRef.current = null;
          lastParaModalRowIndexRef.current = null;
          if (caller === "paraGrid" && rIdx !== null && rIdx !== undefined) {
            setTimeout(() => {
              focusCell(rIdx, "kod", "select");
            }, 50);
          }
        }}
        title="Para / Maden Seçimi"
        items={paraList}
        columns={paraColumns}
        initialSearchTerm={paraSearchTerm}
        isItemDisabled={(item) => {
          const k = (item.kod || "").toUpperCase().trim();
          return k === "TL" || k === "TRY" || k === "TRL";
        }}
        filterFn={(item, term) => {
          const t = term.toLowerCase().trim();
          if (!t) return true;
          const info = getUrunTipiInfo(item as any);
          return (
            (item.kod || "").toLowerCase().includes(t) ||
            (item.ad || "").toLowerCase().includes(t) ||
            info.label.toLowerCase().includes(t)
          );
        }}
        onSelect={(item) => {
          const k = (item.kod || "").toUpperCase().trim();
          if (k === "TL" || k === "TRY" || k === "TRL") {
            setNotification({
              message: "Döviz fişinde TL seçilemez. Lütfen döviz veya maden seçiniz.",
              type: "warning",
            });
            return;
          }
          lastModalCallerRef.current = null;
          lastParaModalRowIndexRef.current = null;
          if (paraModalRowId) {
            handleSelectCurrency(paraModalRowId, item);
            const rIdx = lines.findIndex((r) => r.id === paraModalRowId);
            if (rIdx !== -1) {
              const isPZ = isDovizOrZiynetItem(item.kod, item.ad, item.urunTipi);
              const targetCol = isPZ && userDovizZiynetGirisSekli === 0 ? "adet" : "miktar";
              setTimeout(() => {
                focusCell(rIdx, targetCol, "select");
              }, 60);
            }
          }
          setShowParaModal(false);
          setParaModalRowId(null);
          setParaSearchTerm("");
        }}
      />
      )}

      {/* Vezne Lookup Modal */}
      {showVezneModal && (
      <LookupModal<VezneItem>
        show={showVezneModal}
        onHide={() => setShowVezneModal(false)}
        title="Vezne Seçimi"
        items={vezneList}
        columns={vezneColumns}
        filterFn={(item, term) => {
          const t = term.toLowerCase();
          return (
            (item.kod || "").toLowerCase().includes(t) ||
            (item.ad || "").toLowerCase().includes(t)
          );
        }}
        onSelect={(item) => {
          setVezneId(item.id);
          setVezneKod(item.kod || "01");
          setVezneAd(item.ad || "Ana Vezne");
          fetchVezneBalances(item.id);
          setShowVezneModal(false);
        }}
      />
      )}

      {/* Detay Generic SearchLookupModal for All Binoculars */}
      {activeLookupType !== null && (
      <LookupModal<any>
        show={activeLookupType !== null}
        onHide={() => setActiveLookupType(null)}
        title={
          activeLookupType === "ulke"
            ? "Ülke Seçimi"
            : activeLookupType === "uyruk"
              ? "Uyruk Seçimi"
              : activeLookupType === "hukukiYapi"
                ? "Hukuki Yapı Seçimi"
                : activeLookupType === "yetkiliKisi"
                  ? "Yetkili Kişi Seçimi"
                  : activeLookupType === "il"
                    ? "İl / Şehir Seçimi"
                    : activeLookupType === "ilce"
                      ? "İlçe Seçimi"
                      : activeLookupType === "postaKodu"
                        ? "Posta Kodu Seçimi"
                        : activeLookupType === "vergiDairesi"
                          ? "Vergi Dairesi Seçimi"
                          : activeLookupType === "meslek"
                            ? "Meslek Seçimi"
                            : "Banka Hesabı Seçimi"
        }
        items={
          activeLookupType === "ulke"
            ? lookupData.ulkeList
            : activeLookupType === "uyruk"
              ? lookupData.uyrukList
              : activeLookupType === "hukukiYapi"
                ? lookupData.hukukiYapiList
                : activeLookupType === "yetkiliKisi"
                  ? cariList
                  : activeLookupType === "il"
                    ? lookupData.ilList
                    : activeLookupType === "ilce"
                      ? (() => {
                        const source = (lookupData.ilceList && lookupData.ilceList.length > 0) ? lookupData.ilceList : DEFAULT_ILCELER;
                        if (!detayIlId && !detayIl) return source;
                        const matchIl = lookupData.ilList.find((i) => i.id === detayIlId || i.ad.toLowerCase() === detayIl.toLowerCase());
                        const ilName = matchIl?.ad || detayIl;
                        const ilId = matchIl?.id || detayIlId;
                        const filtered = source.filter((i) => (ilId && i.ustId === ilId) || (ilName && i.ilAdi?.toLowerCase() === ilName.toLowerCase()));
                        return filtered.length > 0 ? filtered : source;
                      })()
                      : activeLookupType === "postaKodu"
                        ? lookupData.postaKoduList && lookupData.postaKoduList.length > 0
                          ? lookupData.postaKoduList
                          : DEFAULT_POSTA_KODLARI
                        : activeLookupType === "vergiDairesi"
                          ? lookupData.vergiDairesiList
                          : activeLookupType === "meslek"
                            ? lookupData.meslekList
                            : activeLookupType === "bankaHesabi"
                              ? lookupData.bankaList && lookupData.bankaList.length > 0
                                ? lookupData.bankaList
                                : DEFAULT_BANKALAR
                              : cariList
        }
        columns={
          activeLookupType === "postaKodu"
            ? [
              {
                header: "Posta Kodu",
                width: "110px",
                render: (it) => <span className="font-monospace fw-bold text-primary">{it.kod || it.id}</span>,
              },
              {
                header: "Semt / Mahalle",
                render: (it) => <span>{it.ad}</span>,
              },
              {
                header: "İlçe",
                width: "130px",
                render: (it) => <span>{it.ilce || "-"}</span>,
              },
              {
                header: "İl",
                width: "120px",
                render: (it) => <span className="fw-semibold">{it.il || "-"}</span>,
              },
            ]
            : activeLookupType === "ilce"
              ? [
                {
                  header: "İlçe Kodu",
                  width: "100px",
                  render: (it) => <span className="font-monospace fw-bold">{it.kod || it.id}</span>,
                },
                {
                  header: "İlçe Adı",
                  render: (it) => <span className="fw-semibold">{it.ad}</span>,
                },
                {
                  header: "Bağlı İl",
                  width: "140px",
                  render: (it) => {
                    const ilName =
                      it.ilAdi || lookupData.ilList.find((l) => l.id === it.ustId)?.ad || (detayIl || "-");
                    return <span className="text-secondary">{ilName}</span>;
                  },
                },
              ]
              : activeLookupType === "bankaHesabi"
                ? [
                  {
                    header: "Hesap Kodu",
                    width: "120px",
                    render: (it) => <span className="font-monospace fw-bold text-primary">{it.kod || it.id}</span>,
                  },
                  {
                    header: "Banka / Hesap Ünvanı",
                    render: (it) => <span className="fw-semibold">{it.ad || it.unvan || it.bankaAdi}</span>,
                  },
                  {
                    header: "IBAN",
                    width: "230px",
                    render: (it) => <span className="font-monospace small text-muted">{it.iban || "-"}</span>,
                  },
                  {
                    header: "Hesap / Şube No",
                    width: "140px",
                    render: (it) => <span>{it.hesapNo || it.subeAdi || "-"}</span>,
                  },
                ]
                : activeLookupType === "yetkiliKisi"
                  ? [
                    {
                      header: "Cari Kod",
                      width: "110px",
                      render: (it) => <span className="font-monospace fw-bold">{it.kod}</span>,
                    },
                    {
                      header: "Yetkili Kişi / Ünvan",
                      render: (it) => <span>{it.yetkiliKisi || it.ad}</span>,
                    },
                    {
                      header: "Telefon",
                      width: "120px",
                      render: (it) => <span>{it.telefon || "-"}</span>,
                    },
                  ]
                  : [
                    {
                      header: "Kod",
                      width: "100px",
                      render: (it) => <span className="font-monospace fw-bold">{it.kod || it.id}</span>,
                    },
                    {
                      header: "Tanım / Açıklama",
                      render: (it) => <span>{it.ad}</span>,
                    },
                  ]
        }
        filterFn={(it, term) => {
          const t = term.toLowerCase();
          if (activeLookupType === "postaKodu") {
            return (
              String(it.kod || it.id || "").toLowerCase().includes(t) ||
              String(it.ad || "").toLowerCase().includes(t) ||
              String(it.ilce || "").toLowerCase().includes(t) ||
              String(it.il || "").toLowerCase().includes(t)
            );
          }
          if (activeLookupType === "ilce") {
            const ilName = it.ilAdi || lookupData.ilList.find((l) => l.id === it.ustId)?.ad || "";
            return (
              String(it.kod || it.id || "").toLowerCase().includes(t) ||
              String(it.ad || "").toLowerCase().includes(t) ||
              ilName.toLowerCase().includes(t)
            );
          }
          if (activeLookupType === "bankaHesabi") {
            return (
              String(it.kod || "").toLowerCase().includes(t) ||
              String(it.ad || it.unvan || "").toLowerCase().includes(t) ||
              String(it.iban || "").toLowerCase().includes(t) ||
              String(it.hesapNo || "").toLowerCase().includes(t) ||
              String(it.bankaAdi || "").toLowerCase().includes(t)
            );
          }
          if (activeLookupType === "yetkiliKisi") {
            return (
              (it.kod || "").toLowerCase().includes(t) ||
              (it.ad || "").toLowerCase().includes(t) ||
              (it.yetkiliKisi || "").toLowerCase().includes(t)
            );
          }
          return (
            (String(it.kod || "")).toLowerCase().includes(t) ||
            (String(it.ad || "")).toLowerCase().includes(t) ||
            (String(it.id || "")).includes(t)
          );
        }}
        onSelect={(it) => {
          if (activeLookupType === "ulke") {
            setDetayUlkeId(it.id);
            setDetayUlke(it.ad);
          } else if (activeLookupType === "uyruk") {
            setDetayUyrukId(it.id);
            setDetayUyruk(it.ad);
          } else if (activeLookupType === "hukukiYapi") {
            setDetayHukukiYapiId(it.id);
            setDetayHukukiYapi(it.ad);
          } else if (activeLookupType === "yetkiliKisi") {
            setDetayYetkiliKisi(it.yetkiliKisi || it.ad || "");
            if (it.id) setDetayYetkiliKisiId(Number(it.id));
          } else if (activeLookupType === "il") {
            setDetayIlId(it.id);
            setDetayIl(it.ad);
            syncTekIlIlceAdres(it.ad, detayIlce, detayAdres);
          } else if (activeLookupType === "ilce") {
            setDetayIlceId(it.id);
            setDetayIlce(it.ad);
            let resolvedIl = detayIl;
            if (it.ustId && !detayIlId) {
              setDetayIlId(it.ustId);
              const matchedIl = lookupData.ilList.find((l) => l.id === it.ustId);
              if (matchedIl) {
                setDetayIl(matchedIl.ad);
                resolvedIl = matchedIl.ad;
              } else if (it.ilAdi) {
                setDetayIl(it.ilAdi);
                resolvedIl = it.ilAdi;
              }
            } else if (it.ilAdi && !detayIl) {
              setDetayIl(it.ilAdi);
              resolvedIl = it.ilAdi;
            }
            syncTekIlIlceAdres(resolvedIl, it.ad, detayAdres);
          } else if (activeLookupType === "postaKodu") {
            setDetayPostaKoduId(it.id);
            setDetayPostaKodu(it.kod || String(it.id));
            if (it.il) {
              setDetayIl(it.il);
              const matchedIl = lookupData.ilList.find((l) => l.ad?.toLowerCase() === it.il?.toLowerCase());
              if (matchedIl) setDetayIlId(matchedIl.id);
            }
            if (it.ilce) {
              setDetayIlce(it.ilce);
              const ilceSource = (lookupData.ilceList && lookupData.ilceList.length > 0) ? lookupData.ilceList : DEFAULT_ILCELER;
              const matchedIlce = ilceSource.find((c) => c.ad?.toLowerCase() === it.ilce?.toLowerCase());
              if (matchedIlce) setDetayIlceId(matchedIlce.id);
            }
          } else if (activeLookupType === "vergiDairesi") {
            setDetayVergiDairesiId(it.id);
            setDetayVergiDairesi(it.ad);
          } else if (activeLookupType === "meslek") {
            setDetayMeslekId(it.id);
            setDetayMeslek(it.ad);
          } else if (activeLookupType === "bankaHesabi") {
            setDetayBankaHesabiId(it.id);
            setDetayBankaHesabi(it.ad || it.unvan || it.kod);
          }
          setActiveLookupType(null);
        }}
      />
      )}

      {/* F7) Arbitraj Modalı */}
      {showArbitrajModal && (
      <ArbitrajModal
        show={showArbitrajModal}
        onClose={() => setShowArbitrajModal(false)}
        paralar={paraList}
        kurSatirlar={kurSatirlar}
        vezneId={vezneId}
        vezneKod={vezneKod}
        vezneAd={vezneAd}
        selectedCariId={cariKartId}
        selectedUnvan={unvan}
        selectedCariKod={cariKod}
        vknTckn={vergiKimlikNo}
        istatistikKodu={istatistikKodu}
        hedefTlTutar={sonToplam || 0}
        cariList={cariList}
        statisticList={statisticList}
        companyDefinitions={companyDefinitions}
        initialDetay={{
          cariTipi: detayCariTipi,
          yetkiliKisi: detayYetkiliKisi,
          yetkiliKisiId: detayYetkiliKisiId,
          sirketTuru: detaySirketTuru,
          dernekAmaci: detayDernekAmaci,
          pasaportNo: detayPasaportNo,
          gecerlilikTarihi: detayGecerlilikTarihi,
          dogumTarihi: detayDogumTarihi,
          dogumYeri: detayDogumYeri,
          kimlikBelgeTuru: detayKimlikBelgeTuru,
          kimlikDegistirmeNedeni: detayKimlikDegistirmeNedeni,
          kimlikBelgeData: detayKimlikBelgeData,
          kimlikBelgeMime: detayKimlikBelgeMime,
          kimlikBelgeDosyaAdi: detayKimlikBelgeDosyaAdi,
          kimlikKaynagi: detayKimlikKaynagi,
          kimlikSeriNo: detayKimlikSeriNo,
          babaAdi: detayBabaAdi,
          anneAdi: detayAnneAdi,
          vergiDairesi: detayVergiDairesi,
          vergiDairesiId: detayVergiDairesiId,
          adres: detayAdres,
          eposta: detayEposta,
          telefon: detayTelefon,
          vekil: detayVekil,
          vekilTipi: detayVekilTipi,
          vekilAdi: detayVekilAdi,
          vekilKimlikNo: detayVekilKimlikNo,
          meslek: detayMeslek,
          meslekId: detayMeslekId,
          ulke: detayUlke,
          uyruk: detayUyruk,
          hukukiYapi: detayHukukiYapi,
          il: detayIl,
          ilce: detayIlce,
          postaKodu: detayPostaKodu,
        }}
        currentUser={user}
        pageType="doviz"
        fisTip={tip}
        savedArbitraj={savedArbitrajInfo ? (savedArbitrajInfo.result || null) : null}
        initialGelisNedeni={gelisNedeni}
        onSaveDirect={handleSaveArbitrajKilitli}
        onApplyToFis={handleApplyArbitrajToDovizFis}
        onOpenPrintModal={handleOpenArbitrajPrintModal}
      />
      )}

      {/* Gümrük Beyanname Modal */}
      {showGumrukModal && (
      <Modal
        show={showGumrukModal}
        onHide={() => setShowGumrukModal(false)}
        centered
        backdrop="static"
      >
        <Modal.Header closeButton className="py-2 bg-light">
          <Modal.Title className="fs-6 fw-bold">Gümrük Beyanname Bilgileri</Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3" style={{ fontSize: "13px" }}>
          <div className="d-flex align-items-center mb-2">
            <span className="text-secondary small text-nowrap" style={{ width: "130px" }}>
              Beyanname No
            </span>
            <Form.Control
              size="sm"
              data-gumruk-idx={0}
              onKeyDown={(e) => handleGumrukFieldKeyDown(e, 0)}
              value={gmBeyannameNo}
              maxLength={30}
              onChange={(e) => setGmBeyannameNo(e.target.value.slice(0, 30))}
              placeholder="Örn: 24340000EX000000"
            />
          </div>

          <div className="d-flex align-items-center mb-2">
            <span className="text-secondary small text-nowrap" style={{ width: "130px" }}>
              Beyanname Tarihi
            </span>
            <Form.Control
              type="date"
              size="sm"
              data-gumruk-idx={1}
              onKeyDown={(e) => handleGumrukFieldKeyDown(e, 1)}
              onMouseDown={handleGumrukDateMouseDown}
              onClick={handleGumrukDateClick}
              onDoubleClick={handleGumrukDateDoubleClick}
              value={gmBeyannameTarih}
              onChange={(e) => setGmBeyannameTarih(e.target.value)}
            />
          </div>

          <div className="d-flex align-items-center mb-2">
            <span className="text-secondary small text-nowrap" style={{ width: "130px" }}>
              Döviz Tarih / Sayı
            </span>
            <div className="d-flex gap-2 w-100">
              <Form.Control
                type="date"
                size="sm"
                data-gumruk-idx={2}
                onKeyDown={(e) => handleGumrukFieldKeyDown(e, 2)}
                onMouseDown={handleGumrukDateMouseDown}
                onClick={handleGumrukDateClick}
                onDoubleClick={handleGumrukDateDoubleClick}
                value={gmDovizTarih}
                onChange={(e) => setGmDovizTarih(e.target.value)}
              />
              <Form.Control
                size="sm"
                data-gumruk-idx={3}
                onKeyDown={(e) => handleGumrukFieldKeyDown(e, 3)}
                value={gmDovizSayi}
                maxLength={30}
                onChange={(e) => setGmDovizSayi(e.target.value.slice(0, 30))}
                placeholder="Sayı"
              />
            </div>
          </div>

          <div className="d-flex align-items-center mb-2">
            <span className="text-secondary small text-nowrap" style={{ width: "130px" }}>
              Teyit Tarih / Sayı
            </span>
            <div className="d-flex gap-2 w-100">
              <Form.Control
                type="date"
                size="sm"
                data-gumruk-idx={4}
                onKeyDown={(e) => handleGumrukFieldKeyDown(e, 4)}
                onMouseDown={handleGumrukDateMouseDown}
                onClick={handleGumrukDateClick}
                onDoubleClick={handleGumrukDateDoubleClick}
                value={gmTeyitTarih}
                onChange={(e) => setGmTeyitTarih(e.target.value)}
              />
              <Form.Control
                size="sm"
                data-gumruk-idx={5}
                onKeyDown={(e) => handleGumrukFieldKeyDown(e, 5)}
                value={gmTeyitSayi}
                maxLength={30}
                onChange={(e) => setGmTeyitSayi(e.target.value.slice(0, 30))}
                placeholder="Sayı"
              />
            </div>
          </div>

          <div className="d-flex align-items-center mb-2">
            <span className="text-secondary small text-nowrap" style={{ width: "130px" }}>
              Fatura No
            </span>
            <Form.Control
              size="sm"
              data-gumruk-idx={6}
              onKeyDown={(e) => handleGumrukFieldKeyDown(e, 6)}
              value={gmFaturaNo}
              maxLength={30}
              onChange={(e) => setGmFaturaNo(e.target.value.slice(0, 30))}
              placeholder="Fatura No"
            />
          </div>
        </Modal.Body>
        <Modal.Footer className="py-2 bg-light d-flex justify-content-end">
          <Button
            variant="primary"
            size="sm"
            className="d-flex align-items-center gap-1"
            onClick={() => {
              setShowGumrukModal(false);
            }}
          >
            <IconCheck size={16} /> Kaydet
          </Button>
        </Modal.Footer>
      </Modal>
      )}

      {/* 80mm Termal e-Döviz Fişi Yazdırma Modalı */}
      {showPrintModal && (
      <DovizFisiPrintModal
        show={showPrintModal}
        autoPrint={isPendingDirectPrint}
        onHide={() => {
          setShowPrintModal(false);
          setIsPendingDirectPrint(false);
          setPrintSnapshot(null);
        }}
        fisId={printSnapshot?.fisId ?? fisId}
        tip={printSnapshot?.tip ?? tip}
        tarih={printSnapshot?.tarih ?? tarih}
        saat={printSnapshot?.saat ?? saat}
        seriNo={printSnapshot?.seriNo ?? seriNo}
        belgeNo={printSnapshot?.belgeNo ?? belgeNo}
        unvan={printSnapshot?.unvan ?? unvan}
        vergiKimlikNo={printSnapshot?.vergiKimlikNo ?? vergiKimlikNo}
        detayIl={printSnapshot?.detayIl ?? detayIl}
        detayIlce={printSnapshot?.detayIlce ?? detayIlce}
        detayUyruk={printSnapshot?.detayUyruk ?? detayUyruk}
        detayPasaportNo={printSnapshot?.detayPasaportNo ?? detayPasaportNo}
        detayMeslek={printSnapshot?.detayMeslek ?? detayMeslek}
        detayCariTipi={printSnapshot?.detayCariTipi ?? detayCariTipi}
        detayTelefonNo={printSnapshot?.detayTelefonNo ?? detayTelefon}
        vezneKod={printSnapshot?.vezneKod ?? vezneKod}
        vezne={vezneList.find((v) => v.id === vezneId) || (vezneList.length > 0 ? vezneList[0] : null)}
        istatistikId={printSnapshot?.istatistikId ?? istatistikId}
        istatistikKodu={printSnapshot?.istatistikKodu ?? istatistikKodu}
        isArbitraj={printSnapshot?.isArbitraj ?? isArbitrajActive}
        gelisNedeni={printSnapshot?.gelisNedeni ?? gelisNedeni}
        lines={printSnapshot?.lines ?? lines.map((l: any, idx: number) => ({
          paraKodu: l.paraKodu,
          paraAdi: l.paraAdi,
          miktar: l.miktar,
          kur: l.kur,
          tutar: l.tutar,
          bmv: l.bmv,
          kmv: l.kmv,
          kmvOrani: l.kmvOrani,
          komisyon: l.komisyon,
          seriNo: l.seriNo || (seriNo ? incrementDocNo(seriNo, idx) : ""),
          belgeNo: l.belgeNo || (belgeNo ? incrementDocNo(belgeNo, idx) : ""),
          ettn: l.ettn,
        }))}
        toplamTutar={printSnapshot?.toplamTutar ?? totalTutar}
        totalMasraf={printSnapshot?.totalMasraf ?? totalMasraf}
        sonToplam={printSnapshot?.sonToplam ?? sonToplam}
        odemeTutari={printSnapshot?.odemeTutari ?? sonToplam}
        alinanPara={printSnapshot?.alinanPara ?? alinanPara}
        paraUstu={printSnapshot?.paraUstu ?? paraUstu}
        bsmvTutari={printSnapshot?.bsmvTutari ?? calculatedBsmv}
        kmvTutari={printSnapshot?.kmvTutari ?? totalKmv}
        komisyonTutari={printSnapshot?.komisyonTutari ?? totalKomisyon}
        giseUsdKuru={printSnapshot?.giseUsdKuru ?? (() => {
          const usdPara = paraList.find((p) => p.kod?.toUpperCase() === "USD");
          return usdPara ? resolveCurrencyRate(usdPara, tip, kurTuru) : 1;
        })()}
        dovizKurusSayisi={dovizKurusSayisi}
        kurKurusSayisi={kurKurusSayisi}
        tlKurusSayisi={tlKurusSayisi}
      />
      )}

      {/* Çerçeve Sözleşme (A4 / PDF) Modalı */}
      {showCerceveSozlesmeModal && (
        <CerceveSozlesmeModal
          show={showCerceveSozlesmeModal}
          onHide={() => setShowCerceveSozlesmeModal(false)}
          musteri={{
            cariKartId,
            cariKodu: cariKod || (cariKartId ? (cariList.find((c) => c.id === cariKartId)?.kod || "") : ""),
            unvan,
            adres: detayAdres,
            ilce: detayIlce,
            il: detayIl,
            telefon: detayTelefon,
            vergiDairesi: lookupData.vergiDairesiList?.find((v: any) => v.id === detayVergiDairesiId)?.ad || "",
            vergiKimlikNo: vergiKimlikNo || (cariKartId ? (cariList.find((c) => c.id === cariKartId)?.vergiKimlikNo || "") : ""),
            tarih,
            companyDefinitions,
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

      {/* A4 Teklif & Müşteri Tanı Formu Modalı (Kayıt etmeden çıkartır) */}
      {showTeklifTaniModal && (
      <DovizTeklifTaniModal
        show={showTeklifTaniModal}
        onHide={() => setShowTeklifTaniModal(false)}
        fisId={fisId}
        tip={tip}
        tarih={tarih}
        saat={saat}
        seriNo={seriNo}
        belgeNo={belgeNo || (fisId ? String(fisId) : "TEKLİF")}
        unvan={unvan}
        vergiKimlikNo={vergiKimlikNo || (cariKartId ? (cariList.find((c) => c.id === cariKartId)?.vergiKimlikNo || "") : "")}
        cariKartId={cariKartId}
        kisilikTipi={detayCariTipi === "Firma" ? 1 : 0}
        hukukiYapiId={detayHukukiYapiId}
        hukukiYapiAdi={detayHukukiYapi}
        dernekAmaci={detayDernekAmaci}
        yetkiliKisi={detayYetkiliKisi}
        detayEposta={detayEposta}
        detayUyruk={detayUyruk || detayUlke}
        detayDogumTarihi={detayDogumTarihi}
        detayDogumYeri={detayDogumYeri}
        detayBabaAdi={detayBabaAdi}
        detayAnneAdi={detayAnneAdi}
        detayCinsiyet={detayCinsiyet}
        detayMeslek={detayMeslek}
        detayMeslekUnvani={detayMeslekUnvani}
        detayCalistigiKurum={detayCalistigiKurum}
        detayTelefon={detayTelefon}
        detayIlce={detayIlce}
        detayIl={detayIl}
        detayAdres={detayAdres}
        detayPasaportNo={detayPasaportNo}
        detayCariTipi={detayHukukiYapi}
        detayVergiDairesi={lookupData.vergiDairesiList?.find((v: any) => v.id === detayVergiDairesiId)?.ad || ""}
        lines={lines.map((l: any) => ({
          paraKodu: l.paraKodu,
          paraAdi: l.paraAdi,
          miktar: l.miktar,
          kur: l.kur,
          tutar: l.tutar,
          usdKarsiligi: l.usdKarsiligi,
          bmv: l.bmv,
          kmv: l.kmv,
          ettn: l.ettn || (l as any).guid,
        }))}
        toplamTutar={totalTutar}
        totalMasraf={totalMasraf}
        sonToplam={sonToplam}
        bsmvTutari={calculatedBsmv}
        totalKmv={totalKmv}
        komisyonTutari={totalKomisyon}
        giseUsdKuru={(() => {
          const usdPara = paraList.find((p) => p.kod?.toUpperCase() === "USD");
          return usdPara ? resolveCurrencyRate(usdPara, tip, kurTuru) : 1;
        })()}
        istatistikKodu={istatistikKodu}
        gelisNedeni={gelisNedeni}
        geldigiUlke={detayUyruk || detayUlke || ""}
        vezneKod={vezneKod || vezneList.find((v) => v.id === vezneId)?.kod || ""}
        vezneAd={vezneList.find((v) => v.id === vezneId)?.ad || vezneAd || ""}
        vezne={vezneList.find((v) => v.id === vezneId) || (vezneList.length > 0 ? vezneList[0] : null)}
        kullaniciAdi={user?.fullName || user?.username || "Kasiyer"}
        companyDefinitions={companyDefinitions}
        firmaVergiDairesi={
          lookupData.vergiDairesiList?.find((v: any) => v.id === companyDefinitions?.VERGI_DAIRESI_ID)?.ad ||
          (companyDefinitions as any)?.VERGI_DAIRESI_ADI ||
          ""
        }
        firmaIlce={
          lookupData.ilceList?.find((i: any) => i.id === companyDefinitions?.ILCE_ID)?.ad ||
          (companyDefinitions as any)?.ILCE_ADI ||
          ""
        }
        firmaIl={
          lookupData.ilList?.find((i: any) => i.id === companyDefinitions?.IL_ID)?.ad ||
          (companyDefinitions as any)?.IL_ADI ||
          ""
        }
        ettn={lines?.[0]?.ettn || (lines?.[0] as any)?.guid || ""}
      />
      )}

      {/* F3) İstatistik Kodu Seçim Modalı */}
      {showIstatistikModal && (
      <IstatistikSecimModal
        show={showIstatistikModal}
        onClose={() => {
          isOpeningIstatistikModalRef.current = false;
          setShowIstatistikModal(false);
          setIstatistikSearchTerm("");
          const caller = lastModalCallerRef.current;
          lastModalCallerRef.current = null;
          if (caller === "istatistik") {
            setTimeout(() => {
              istatistikRef.current?.focus();
              istatistikRef.current?.select();
            }, 50);
          }
        }}
        tip={tip}
        allStatistics={statisticList}
        onSelect={(item) => {
          isOpeningIstatistikModalRef.current = false;
          setIstatistikSearchTerm("");
          lastModalCallerRef.current = null;
          handleSelectIstatistik(item);
        }}
        currentKod={istatistikKodu}
        initialSearchTerm={istatistikSearchTerm}
      />
      )}

      {/* F4) Kur Listesi (Gişe Kurları) Modalı */}
      {showKurListesiModal && (
      <KurListesiModal
        show={showKurListesiModal}
        onClose={() => setShowKurListesiModal(false)}
        paralar={paraList}
        onSelect={handleSelectFromKurListesi}
        kurKurusSayisi={kurKurusSayisi}
        tip={tip}
        kurTuru={kurTuru}
      />
      )}

      {/* F5) Vezne Bakiye Modalı */}
      {showVezneBakiyeModal && (
      <VezneBakiyeModal
        show={showVezneBakiyeModal}
        onClose={() => setShowVezneBakiyeModal(false)}
        vezneAd={vezneAd}
        vezneKod={vezneKod}
        bakiyeler={vezneBakiyeler}
        tlKurusSayisi={tlKurusSayisi}
      />
      )}

      {/* G- Vezne Transferi Kayıt Modalı */}
      {showVezneTransferModal && (
        <Modal
          show={showVezneTransferModal}
          onHide={() => {
            setShowVezneTransferModal(false);
            loadLookupsAndList();
            if (vezneId) fetchVezneBalances(vezneId);
          }}
          dialogClassName="modal-95w"
          size="xl"
          centered
          backdrop="static"
          keyboard={false}
          style={{ zIndex: 1055 }}
        >
          <Modal.Header closeButton className="py-2 px-3 bg-light border-bottom">
            <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2 mb-0">
              <IconCash size={18} className="text-primary" />
              <span>G- Vezne Transferi Kayıt</span>
            </Modal.Title>
          </Modal.Header>
          <Modal.Body className="p-3" style={{ maxHeight: "calc(90vh - 65px)", overflowY: "auto", backgroundColor: "#f8fafc" }}>
            <VezneTransferiPage
              isModal={true}
              forcedMode="kayit"
              initialVezneId={vezneId}
              onClose={() => {
                setShowVezneTransferModal(false);
                loadLookupsAndList();
                if (vezneId) fetchVezneBalances(vezneId);
              }}
            />
          </Modal.Body>
        </Modal>
      )}

      {/* Shift+F5) Banka TL Hesabı Modalı */}
      {showBankaTlHesabiModal && (
      <BankaTlHesabiModal
        show={showBankaTlHesabiModal}
        onClose={() => setShowBankaTlHesabiModal(false)}
        toplamTutar={sonToplam}
        islemTipi={tip === 0 ? "odeme" : "tahsilat"}
        initialBankaSatirlari={bankaDagitimSatirlari}
        initialVezneTutari={vezneNakitTutari !== null ? vezneNakitTutari : 0}
        initialVezneId={vezneId}
        currentVezneId={vezneId}
        currentVezneKod={vezneKod}
        currentVezneAd={vezneAd}
        initialBankaAciklama={bankaAciklama}
        onApply={handleApplyBankaTlHesabi}
        // BANKA_HESABI_ID cari karta FK'li: TODVZ_BANKA değil, F8'deki banka cari kartları listelenir (KOD 102… / AD …BANK…);
        // örnek (DEFAULT_BANKALAR) kimlikleri gerçek kart değil, verilmez (ortak alan denetimi 19.11.2026, #14)
        cariBankalar={lookupData.bankaList === DEFAULT_BANKALAR ? [] : lookupData.bankaList}
        onRefreshCariBankalar={refreshBankaList}
      />
      )}

      {/* F6) TL Hesabı Modalı */}
      {showTlHesabiModal && (
      <TlHesabiModal
        show={showTlHesabiModal}
        onClose={() => setShowTlHesabiModal(false)}
        paralar={paraList}
        tip={tip}
        kurTuru={kurTuru}
        resolveCurrencyRate={resolveCurrencyRate}
        onApply={handleApplyTlHesabi}
        kurKurusSayisi={kurKurusSayisi}
        dovizKurusSayisi={dovizKurusSayisi}
        tlKurusSayisi={tlKurusSayisi}
        initialParaKod={
          typeof tlHesabiTargetRowRef.current === "number"
            ? lines[tlHesabiTargetRowRef.current]?.paraKodu
            : lines[activeRowIndex]?.paraKodu
        }
        initialKur={
          typeof tlHesabiTargetRowRef.current === "number"
            ? lines[tlHesabiTargetRowRef.current]?.kur
            : lines[activeRowIndex]?.kur
        }
      />
      )}

      {/* F9) Para Sayma (Banknot Say) Modalı */}
      {paraUstuPrompt !== null && (
      <ParaUstuModal
        show={paraUstuPrompt !== null}
        onClose={() => {
          const r = paraUstuPrompt?.resolve;
          setParaUstuPrompt(null);
          r?.(null);
        }}
        fisToplamTutar={sonToplam}
        isDuzeltmeMode={isDuzeltmeMode}
        initialAlinanPara={alinanPara}
        initialParaUstu={paraUstu}
        tlKurusSayisi={tlKurusSayisi}
        onApply={({ alinanPara: ap, paraUstu: pu }) => {
          const r = paraUstuPrompt?.resolve;
          setParaUstuPrompt(null);
          r?.({ alinanPara: ap, paraUstu: pu });
        }}
      />
      )}

      {/* Kur Sapma Onay Popup Modalı */}
      {kurSapmaPopup !== null && (
      <Modal
        show={kurSapmaPopup !== null}
        onHide={() => {
          const r = kurSapmaPopup?.resolve;
          setKurSapmaPopup(null);
          r?.(false);
        }}
        centered
        backdrop="static"
        style={{ zIndex: 1080 }}
      >
        <Modal.Header closeButton className="bg-warning-subtle py-2 px-3">
          <Modal.Title className="fs-6 fw-bold text-dark d-flex align-items-center gap-2 mb-0">
            <IconAlertTriangle size={18} className="text-warning" />
            <span>Kur Farkı Onayı</span>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-3">
          <div className="mb-2" style={{ whiteSpace: "pre-line", fontSize: "13.5px" }}>
            {kurSapmaPopup?.uyarilar.join("\n")}
          </div>
          <div className="fw-semibold text-dark mt-2" style={{ fontSize: "13.5px" }}>
            Yine de kaydedilsin mi?
          </div>
        </Modal.Body>
        <Modal.Footer className="py-2 px-3 bg-light d-flex justify-content-end gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              const r = kurSapmaPopup?.resolve;
              setKurSapmaPopup(null);
              r?.(false);
            }}
          >
            İptal
          </Button>
          <Button
            size="sm"
            variant="primary"
            autoFocus
            className="fw-bold px-3"
            onClick={() => {
              const r = kurSapmaPopup?.resolve;
              setKurSapmaPopup(null);
              r?.(true);
            }}
          >
            Tamam
          </Button>
        </Modal.Footer>
      </Modal>
      )}
      {showParaSaymaModal && (
      <ParaSaymaModal
        show={showParaSaymaModal}
        onClose={() => setShowParaSaymaModal(false)}
        currencies={getParaSaymaCurrencies()}
        counts={banknotSaymaCounts}
        onCountsChange={setBanknotSaymaCounts}
        tlKurusSayisi={tlKurusSayisi}
        dovizKurusSayisi={dovizKurusSayisi}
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
        onOpenMasakManagement={() => setMasakManagementOpen(true)}
        canContinueAnyway={canContinueMasak}
        onContinueAnyway={() => {
          setMasakOverrideKey(currentMasakOverrideKey);
          setMasakModalOpen(false);
          setNotification({
            type: "warning",
            message: "İsim benzerliği onaylandı (T.C. Kimlik / VKN farklı). İşleme devam edebilirsiniz.",
          });
        }}
      />
      )}

      {/* 1) Kişi Seçildiğinde MASAK Sınırı Uyarısı Modalı (Sayfa Ortasında) */}
      {showMasakCustomerWarningModal && (
      <Modal show={showMasakCustomerWarningModal} onHide={() => setShowMasakCustomerWarningModal(false)} centered>
        <Modal.Header closeButton className="py-2 bg-warning-subtle text-warning-emphasis">
          <Modal.Title className="h6 mb-0 d-flex align-items-center gap-2">
            <IconAlertTriangle size={20} className="text-warning" />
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
              <p className="small text-muted mb-0">
                5549 sayılı yasa gereğince işlem yapılan müşterinin <strong>İsim / Ünvan, T.C. Kimlik / VKN, Adres ve Hukuki Yapı</strong> bilgilerinin eksiksiz girilmesi zorunludur.
              </p>
            </div>
          </div>
        </Modal.Body>
        <Modal.Footer className="py-2">
          <Button size="sm" variant="outline-secondary" onClick={() => {
            setShowMasakCustomerWarningModal(false);
            setShowDetayModal(true);
          }}>
            Detay Bilgileri Aç (F8)
          </Button>
          <Button size="sm" variant="primary" onClick={() => setShowMasakCustomerWarningModal(false)}>
            Tamam
          </Button>
        </Modal.Footer>
      </Modal>
      )}

      {/* 2a) Kaydederken Zorunlu MASAK Bilgileri Eksik Modalı (Sayfa Ortasında) */}
      {showMasakMissingModal && (
      <Modal show={showMasakMissingModal} onHide={() => setShowMasakMissingModal(false)} centered>
        <Modal.Header closeButton className="py-2 bg-danger-subtle text-danger">
          <Modal.Title className="h6 mb-0 d-flex align-items-center gap-2">
            <IconAlertTriangle size={20} className="text-danger" />
            MASAK Zorunlu Bilgi Eksikliği
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3">
          <p className="mb-2">
            İşlem toplam tutarı <strong>MASAK {masakLimitLabel}</strong> aşmaktadır.
          </p>
          <div className="alert alert-danger py-2 px-3 small mb-2">
            <strong>Eksik Alanlar:</strong>
            <ul className="mb-0 ps-3 mt-1">
              {masakMissingFields.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          </div>
          <div className="small text-muted">
            Mevzuat gereği bu bilgiler olmadan fiş kaydedilemez. Lütfen detay penceresinden eksik bilgileri doldurunuz.
          </div>
        </Modal.Body>
        <Modal.Footer className="py-2">
          <Button size="sm" variant="secondary" onClick={() => setShowMasakMissingModal(false)}>
            Vazgeç
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              setShowMasakMissingModal(false);
              setShowDetayModal(true);
            }}
          >
            Detay Bilgilerini Doldur (F8)
          </Button>
        </Modal.Footer>
      </Modal>
      )}

      {/* 2b) Kaydederken MASAK Sınırı Onay Modalı (Sayfa Ortasında: Yine de Kaydedeyim mi / Vazgeç) */}
      {/* Pencere kapanınca "doğrudan yazdır" bayrağı sıfırlanır: açık kalırsa sonraki F9 önizlemesi kendiliğinden yazdırıyordu (ortak alan denetimi 20.11.2026) */}
      {showMasakConfirmModal && (
      <Modal show={showMasakConfirmModal} onHide={() => { setShowMasakConfirmModal(false); setIsPendingDirectPrint(false); }} centered>
        <Modal.Header closeButton className="py-2 bg-warning-subtle text-warning-emphasis">
          <Modal.Title className="h6 mb-0 d-flex align-items-center gap-2">
            <IconAlertTriangle size={20} className="text-warning" />
            MASAK Yasal Sınırı - Kayıt Onayı
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3 text-center">
          <div className="mb-3">
            <IconAlertTriangle size={48} className="text-warning animate-bounce" />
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
          <Button size="sm" variant="secondary" className="px-3" onClick={() => { setShowMasakConfirmModal(false); setIsPendingDirectPrint(false); }}>
            Vazgeç
          </Button>
          <Button
            size="sm"
            variant="warning"
            className="fw-bold px-3"
            onClick={() => {
              setShowMasakConfirmModal(false);
              const dogrudanYazdir = isPendingDirectPrint;
              setIsPendingDirectPrint(false);
              handleToolbarSave(true, dogrudanYazdir, pendingPrinter, pendingCopies);
            }}
          >
            Onayla ve Kaydet
          </Button>
        </Modal.Footer>
      </Modal>
      )}

      {/* Silme / İptal Onay Modalı */}
      {showDeleteConfirmModal && (
      <Modal show={showDeleteConfirmModal} onHide={() => setShowDeleteConfirmModal(false)} centered size="sm">
        <Modal.Header closeButton className="py-2.5 bg-light">
          <Modal.Title className="fs-6 fw-bold text-danger d-flex align-items-center gap-2">
            <IconAlertTriangle size={18} />
            {deleteModalMode === "choose"
              ? "Fiş İşlemi Seçin (F2)"
              : deleteModalMode === "delete"
                ? "Fiş Silme Onayı"
                : "Fiş İptal Onayı"}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3 text-center">
          {deleteModalMode === "choose" ? (
            <>
              <p className="mb-2">
                <strong>#{belgeNo || fisId}</strong> numaralı döviz fişi için hangi işlemi yapmak istiyorsunuz?
              </p>
              {iptal && (
                <p className="mb-2 small text-danger fw-semibold">
                  Bu fiş zaten iptal edilmiş; isterseniz kalıcı olarak silebilirsiniz.
                </p>
              )}
              <p className="mb-0 small text-muted">
                <strong>İptal Et</strong> fişi kayıtlı tutar ve iptal işaretler; <strong>Kalıcı Sil</strong> fişi tamamen siler.
              </p>
            </>
          ) : (
            <>
              <p className="mb-2">
                <strong>#{belgeNo || fisId}</strong> numaralı döviz fişi{" "}
                <strong>{deleteModalMode === "delete" ? "kalıcı olarak silinecek" : "iptal edilecek"}</strong>
                {deleteModalMode === "delete" && iptal
                  ? " (fiş zaten iptal olduğu için bakiye tekrar düşülmez)."
                  : " ve tutarları vezne bakiyesinden düşülecektir."}
              </p>
              {deleteModalMode === "iptal" && (gibeGonderildi || ebelgeIptalKilidi) && (
                <p className="mb-2 small text-muted">
                  Fişin e-Döviz belgesi GİB'e gönderildiği için önce GİB'e iptal bildirimi gider; kabul edilince fiş iptal edilir.
                </p>
              )}
              <p className="mb-0 fw-semibold text-danger">
                {deleteModalMode === "delete" ? "Fiş kalıcı olarak silinsin mi?" : "Fiş iptal edilsin mi?"}
              </p>
            </>
          )}
        </Modal.Body>
        <Modal.Footer className="py-2 bg-light d-flex justify-content-between gap-2">
          <Button variant="secondary" size="sm" onClick={() => setShowDeleteConfirmModal(false)}>
            Vazgeç
          </Button>
          {deleteModalMode === "choose" ? (
            <div className="d-flex gap-2">
              {!iptal && (
                <Button variant="warning" size="sm" className="fw-semibold" onClick={() => confirmExecuteAction("iptal")}>
                  İptal Et
                </Button>
              )}
              <Button variant="danger" size="sm" className="fw-semibold" onClick={() => confirmExecuteAction("delete")}>
                Kalıcı Sil
              </Button>
            </div>
          ) : (
            <Button
              variant={deleteModalMode === "delete" ? "danger" : "warning"}
              size="sm"
              className="fw-semibold"
              onClick={() => confirmExecuteAction(deleteModalMode)}
            >
              {deleteModalMode === "delete" ? "Evet, Sil" : "Evet, İptal Et"}
            </Button>
          )}
        </Modal.Footer>
      </Modal>
      )}

      {/* MASAK Resmi Listeleri Yönetme / Güncelleme Modalı */}
      {masakManagementOpen && (
      <MasakModal
        show={masakManagementOpen}
        onHide={() => setMasakManagementOpen(false)}
      />
      )}
      {/* SON İŞLEMLER MODALI (Shift+F3 — Aktif Veznenin Son 50 İşlemi) */}
      {showSonIslemlerModal && (
        <Modal
          show={showSonIslemlerModal}
          onHide={() => setShowSonIslemlerModal(false)}
          size="xl"
          centered
        >
          <Modal.Header closeButton className="py-2 bg-light">
            <Modal.Title className="fs-6 fw-bold d-flex align-items-center gap-2">
              <IconHistory size={18} className="text-primary" />
              <span>Son İşlemler (Shift+F3)</span>
              <Badge bg="primary" className="fw-semibold" style={{ fontSize: "11px" }}>
                {vezneList.find((v) => v.id === Number(user?.vezneId || vezneId))?.ad ||
                  vezneList.find((v) => v.id === Number(user?.vezneId || vezneId))?.kod ||
                  vezneKod ||
                  ("Vezne #" + Number(user?.vezneId || vezneId))}
              </Badge>
              <Badge bg="secondary" className="fw-normal" style={{ fontSize: "11px" }}>
                Son {sonIslemlerList.length} / 50 işlem
              </Badge>
            </Modal.Title>
          </Modal.Header>
          <Modal.Body className="p-2">
            <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
              <InputGroup size="sm" style={{ maxWidth: "340px" }}>
                <InputGroup.Text className="bg-white">
                  <IconSearch size={14} className="text-muted" />
                </InputGroup.Text>
                <Form.Control
                  placeholder="Seri no, belge no, ünvan, tarih ara..."
                  value={sonIslemlerSearch}
                  onChange={(e) => setSonIslemlerSearch(e.target.value)}
                  autoFocus
                />
              </InputGroup>
              <div className="d-flex align-items-center gap-2">
                {isDuzeltmeMode && (
                  <span className="small text-muted">Fişi açmak için satıra çift tıklayın</span>
                )}
                <Button
                  size="sm"
                  variant="outline-primary"
                  disabled={sonIslemlerLoading}
                  onClick={() => void openSonIslemlerModal()}
                >
                  Yenile
                </Button>
              </div>
            </div>
            <div style={{ maxHeight: "62vh", overflowY: "auto" }} className="border rounded">
              {sonIslemlerLoading ? (
                <div className="p-4 text-center text-muted small d-flex align-items-center justify-content-center gap-2">
                  <Spinner size="sm" /> Son işlemler yükleniyor...
                </div>
              ) : (
                <Table hover bordered size="sm" className="mb-0 align-middle" style={{ fontSize: "12px" }}>
                  <thead className="table-light sticky-top">
                    <tr>
                      <th style={{ width: "38px" }} className="text-center">#</th>
                      <th style={{ width: "130px" }}>Tarih / Saat</th>
                      <th style={{ width: "120px" }}>Seri No</th>
                      <th style={{ width: "155px" }}>Belge No</th>
                      <th style={{ width: "110px" }}>İşlem</th>
                      <th>Ünvan</th>
                      <th style={{ width: "135px" }} className="text-end">Toplam Tutar</th>
                      {isDuzeltmeMode && <th style={{ width: "60px" }} className="text-center">Aç</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const q = sonIslemlerSearch.trim().toLocaleLowerCase("tr-TR");
                      const rows = sonIslemlerList.filter((item) => {
                        if (!q) return true;
                        const hay = [
                          item.seriNo,
                          item.belgeNo,
                          item.unvan,
                          item.tarih,
                          item.zaman,
                          item.tipLabel,
                          item.vergiKimlikNo,
                        ]
                          .filter(Boolean)
                          .join(" ")
                          .toLocaleLowerCase("tr-TR");
                        return hay.includes(q);
                      });
                      if (rows.length === 0) {
                        return (
                          <tr>
                            <td colSpan={isDuzeltmeMode ? 8 : 7} className="text-center text-muted py-4">
                              Bu vezneye ait işlem kaydı bulunamadı.
                            </td>
                          </tr>
                        );
                      }
                      return rows.map((item, i) => {
                        const isAlis = Number(item.tip) === 0;
                        const isIptal = Boolean(item.iptal);
                        return (
                          <tr
                            key={String(item.fisId) + "-" + i}
                            className={isIptal ? "table-danger text-decoration-line-through" : ""}
                            style={{ cursor: isDuzeltmeMode ? "pointer" : "default" }}
                            onDoubleClick={() => {
                              if (isDuzeltmeMode && item.fisId) {
                                setShowSonIslemlerModal(false);
                                void loadFisById(item.fisId);
                              }
                            }}
                          >
                            <td className="text-center text-muted">{i + 1}</td>
                            <td className="font-monospace text-nowrap">
                              {item.tarih ? String(item.tarih).split("T")[0].split("-").reverse().join(".") : "-"}
                              {item.zaman ? (" " + String(item.zaman).slice(0, 5)) : ""}
                            </td>
                            <td className="font-monospace">{item.seriNo || "-"}</td>
                            <td className="font-monospace">{item.belgeNo || "-"}</td>
                            <td className="text-nowrap">
                              <Badge bg={item.isArbitraj ? "info" : isAlis ? "success" : "danger"} className="me-1">
                                {item.isArbitraj ? "Arbitraj" : isAlis ? "Alış" : "Satış"}
                              </Badge>
                              {isIptal && <Badge bg="dark">İPTAL</Badge>}
                            </td>
                            <td className="text-truncate" style={{ maxWidth: "240px" }} title={item.unvan || ""}>
                              {item.unvan || "-"}
                            </td>
                            <td className="text-end font-monospace fw-semibold text-nowrap">
                              {Number(item.toplamTutar || 0).toLocaleString("tr-TR", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}{" "}
                              TL
                            </td>
                            {isDuzeltmeMode && (
                              <td className="text-center">
                                <Button
                                  size="sm"
                                  variant="outline-primary"
                                  className="py-0 px-2"
                                  style={{ fontSize: "11px" }}
                                  onClick={() => {
                                    setShowSonIslemlerModal(false);
                                    void loadFisById(item.fisId);
                                  }}
                                >
                                  Aç
                                </Button>
                              </td>
                            )}
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </Table>
              )}
            </div>
          </Modal.Body>
          <Modal.Footer className="py-1 px-2 bg-light">
            <Button size="sm" variant="secondary" onClick={() => setShowSonIslemlerModal(false)}>
              Kapat (ESC)
            </Button>
          </Modal.Footer>
        </Modal>
      )}

      <Modal
        show={Boolean(mukerrerNoModalMsg)}
        onHide={() => setMukerrerNoModalMsg(null)}
        centered
        size="sm"
      >
        <Modal.Header closeButton className="py-2 bg-warning-subtle border-bottom">
          <Modal.Title className="fs-6 fw-bold text-warning-emphasis d-flex align-items-center gap-2">
            <IconAlertTriangle size={18} />
            Kayıtlı Numara Uyarısı
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3 text-dark" style={{ fontSize: "13px" }}>
          {mukerrerNoModalMsg}
        </Modal.Body>
        <Modal.Footer className="py-2">
          <Button variant="primary" size="sm" autoFocus onClick={() => setMukerrerNoModalMsg(null)}>
            Tamam
          </Button>
        </Modal.Footer>
      </Modal>

      <SayfaCikisUyarisiModal
        acik={cikisUyarisi.acik}
        vazgec={cikisUyarisi.vazgec}
        yineDeKapat={cikisUyarisi.yineDeKapat}
      />
    </div>
  );
};

export default DovizFisiPage;
