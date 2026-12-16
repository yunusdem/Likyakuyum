import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useKullaniciYetkisi } from "../../hooks/useKullaniciYetkisi";
import { fisGunu, yerelGun } from "../../utils/fisTarihi";
import { getCalismaTarihi, useCalismaTarihi } from "../../services/calismaTarihiService";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Container, Row, Col, Card, Form, Button, Badge, Alert, Modal, InputGroup } from "react-bootstrap";
import {
  IconBuildingBank,
  IconCheck,
  IconBinoculars,
  IconAlertTriangle,
  IconClock,
} from "@tabler/icons-react";
import ERPToolbar from "../../components/common/ERPToolbar";
import LookupModal, { LookupColumn } from "../../components/common/LookupModal";
import FisDurbunModal from "../../components/common/FisDurbunModal";
import {
  BankaService,
  BankaHareketItem,
  SaveBankaHareketPayload,
  BankaHesapItem,
} from "../../services/bankaService";
import { CariService } from "../../services/cariService";
import { onlyDecimal, onlyDigits, blockNonNumericKeys, parseDecimal, formatTutar } from "../../utils/numericInput";
import useERPAutoFocus from "../../hooks/useERPAutoFocus";

// Varsayılan Standart Bankalar (DovizFisiPage eşleniği)
const DEFAULT_BANKALAR = [
  { id: 102001, kod: "102.01.001", ad: "Garanti BBVA - Ticari TL Hesabı", unvan: "Garanti BBVA - Ticari TL Hesabı", bankaAdi: "Garanti BBVA", iban: "TR33 0006 2000 0001 2345 6789 01", hesapNo: "6200000-1" },
  { id: 102002, kod: "102.01.002", ad: "Akbank - Ana Şube Cari Hesap", unvan: "Akbank - Ana Şube Cari Hesap", bankaAdi: "Akbank", iban: "TR45 0004 6000 0002 3456 7890 12", hesapNo: "4600000-2" },
  { id: 102003, kod: "102.01.003", ad: "İş Bankası - Kapalıçarşı Ticari TL", unvan: "İş Bankası - Kapalıçarşı Ticari TL", bankaAdi: "İş Bankası", iban: "TR64 0006 4000 0003 4567 8901 23", hesapNo: "6400000-3" },
  { id: 102004, kod: "102.01.004", ad: "Yapı Kredi - Döviz & Altın Operasyon", unvan: "Yapı Kredi - Döviz & Altın Operasyon", bankaAdi: "Yapı Kredi", iban: "TR92 0006 7000 0004 5678 9012 34", hesapNo: "6700000-4" },
  { id: 102005, kod: "102.01.005", ad: "Ziraat Bankası - Kurumsal Vadesiz", unvan: "Ziraat Bankası - Kurumsal Vadesiz", bankaAdi: "Ziraat Bankası", iban: "TR10 0001 0000 0005 6789 0123 45", hesapNo: "1000000-5" },
  { id: 102006, kod: "102.01.006", ad: "VakıfBank - Merkez Şube Hesabı", unvan: "VakıfBank - Merkez Şube Hesabı", bankaAdi: "VakıfBank", iban: "TR15 0001 5000 0006 7890 1234 56", hesapNo: "1500000-6" },
  { id: 102007, kod: "102.01.007", ad: "QNB Finansbank - Kurumsal Cari", unvan: "QNB Finansbank - Kurumsal Cari", bankaAdi: "QNB Finansbank", iban: "TR88 0011 1000 0007 8901 2345 67", hesapNo: "1110000-7" },
  { id: 102008, kod: "102.01.008", ad: "Halkbank - Ticari Cari Hesap", unvan: "Halkbank - Ticari Cari Hesap", bankaAdi: "Halkbank", iban: "TR20 0001 2000 0008 9012 3456 78", hesapNo: "1200000-8" },
  { id: 102009, kod: "102.01.009", ad: "DenizBank - Merkez Şube", unvan: "DenizBank - Merkez Şube", bankaAdi: "DenizBank", iban: "TR55 0013 4000 0009 0123 4567 89", hesapNo: "1340000-9" },
  { id: 102010, kod: "102.01.010", ad: "Kuveyt Türk - Katılım Hesabı", unvan: "Kuveyt Türk - Katılım Hesabı", bankaAdi: "Kuveyt Türk", iban: "TR30 0020 5000 0010 1234 5678 90", hesapNo: "2050000-10" },
  { id: 102011, kod: "102.01.011", ad: "Türk Ekonomi Bankası (TEB)", unvan: "Türk Ekonomi Bankası (TEB)", bankaAdi: "Türk Ekonomi Bankası (TEB)", iban: "TR40 0032 0000 0011 1234 5678 90", hesapNo: "3200000-11" },
  { id: 102012, kod: "102.01.012", ad: "Türkiye Finans Katılım", unvan: "Türkiye Finans Katılım", bankaAdi: "Türkiye Finans", iban: "TR80 0020 6000 0012 1234 5678 90", hesapNo: "2060000-12" },
  { id: 102013, kod: "102.01.013", ad: "Albaraka Türk Katılım", unvan: "Albaraka Türk Katılım", bankaAdi: "Albaraka Türk", iban: "TR70 0020 3000 0013 1234 5678 90", hesapNo: "2030000-13" },
  { id: 102014, kod: "102.01.014", ad: "Şekerbank", unvan: "Şekerbank", bankaAdi: "Şekerbank", iban: "TR50 0005 9000 0014 1234 5678 90", hesapNo: "5900000-14" },
  { id: 102015, kod: "102.01.015", ad: "ING Bank", unvan: "ING Bank", bankaAdi: "ING Bank", iban: "TR60 0009 9000 0015 1234 5678 90", hesapNo: "9900000-15" },
];

const ISLEM_TIPLERI = [
  { value: 0, label: "0- Havale / EFT Alma" },
  { value: 1, label: "1- Havale / EFT Gönderme" },
  { value: 4, label: "4- Virman" },
];

export const BankaHareketiPage: React.FC = () => {
  // Tarih değiştirme yetkisi yoksa tarih alanı kilitli (docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.2; sunucu da denetler)
  const tarihYetkisi = useKullaniciYetkisi().tarihDegistirme;
  const [searchParams] = useSearchParams();
  const queryId = searchParams.get("id");

  // ─── Form State (Banka Hesap Kartları UI İle Birebir Uyumlu) ────────────────
  const [hareketId, setHareketId] = useState<number | null>(null);
  const [islemTipi, setIslemTipi] = useState<number>(0);
  const [hesapNo, setHesapNo] = useState<string>("");
  const [hesapAdi, setHesapAdi] = useState<string>("");
  const [bankaId, setBankaId] = useState<number | null>(null);
  const [hedefBankaId, setHedefBankaId] = useState<number | null>(null);
  const [hedefHesapNo, setHedefHesapNo] = useState<string>("");
  const [hedefHesapAdi, setHedefHesapAdi] = useState<string>("");
  const [bankaLookupTarget, setBankaLookupTarget] = useState<"kaynak" | "hedef">("kaynak");
  const isVirman = islemTipi === 4;
  const [cariAdi, setCariAdi] = useState<string>("");
  const [cariKartId, setCariKartId] = useState<number | null>(null);
  const calismaTarihi = useCalismaTarihi();
  const [tarih, setTarih] = useState<string>(() => getCalismaTarihi().tarih);
  const [aciklama, setAciklama] = useState<string>("");
  const [meblag, setMeblag] = useState<string>("");
  const [paraId, setParaId] = useState<number>(1);
  const [paraKodu, setParaKodu] = useState<string>("TL");
  const [paraList, setParaList] = useState<{ id: number; kod: string; ad: string }[]>([]);
  const [showParaLookup, setShowParaLookup] = useState<boolean>(false);

  useEffect(() => {
    if (!hareketId && calismaTarihi.tarih) {
      setTarih(calismaTarihi.tarih);
    }
  }, [calismaTarihi.tarih, hareketId]);

  // ─── Input Refs (Enter İle Gezinme) ─────────────────────────────────────────
  const islemTipiRef = useRef<HTMLSelectElement | null>(null);
  const hesapNoRef = useRef<HTMLInputElement | null>(null);
  const hesapAdiRef = useRef<HTMLInputElement | null>(null);
  const hedefHesapNoRef = useRef<HTMLInputElement | null>(null);
  const hedefHesapAdiRef = useRef<HTMLInputElement | null>(null);
  const cariAdiRef = useRef<HTMLInputElement | null>(null);
  const tarihRef = useRef<HTMLInputElement | null>(null);
  const meblagRef = useRef<HTMLInputElement | null>(null);
  const aciklamaRef = useRef<HTMLInputElement | null>(null);

  // ─── Lookups & Lists ───────────────────────────────────────────────────────
  const [bankaList, setBankaList] = useState<any[]>([]);
  const [cariList, setCariList] = useState<any[]>([]);
  const [hareketList, setHareketList] = useState<BankaHareketItem[]>([]);
  // Dürbün filtresinin seçenekleri: gerçek banka hesap kartları ve para birimleri
  const [durbunBankalar, setDurbunBankalar] = useState<{ deger: string; ad: string }[]>([]);
  const [durbunParalar, setDurbunParalar] = useState<{ deger: string; ad: string }[]>([]);
  // Listede fişlerin Hesap (banka) satırları da var (salt okunur, docs/EBANKA_MUHASEBELESTIRME_YOL_HARITASI.md M17);
  // form, dolaşım ve adresle açılış yalnız banka fişlerinde
  const bankaFisleri = useMemo(() => hareketList.filter((h) => !h.kaynak), [hareketList]);
  const navigate = useNavigate();
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const [notification, setNotification] = useState<{ type: "success" | "danger" | "warning"; message: string } | null>(null);

  // Canlı Tarih & Saat
  const [currentDateTime, setCurrentDateTime] = useState<string>("");
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentDateTime(
        now.toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" }) +
          " " +
          now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  useERPAutoFocus({ dependencies: [queryId] });

  // Modals
  const [showHareketLookup, setShowHareketLookup] = useState(false);
  const [showBankaLookup, setShowBankaLookup] = useState(false);
  const [showCariLookup, setShowCariLookup] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [bankaInitialSearch, setBankaInitialSearch] = useState<string>("");
  const [cariInitialSearch, setCariInitialSearch] = useState<string>("");
  const [hareketInitialSearch, setHareketInitialSearch] = useState<string>("");

  const showNotif = (type: "success" | "danger" | "warning", msg: string) => {
    setNotification({ type, message: msg });
    setTimeout(() => setNotification(null), 4000);
  };

  // ─── Load Initial Lookups & Movements ───────────────────────────────────────
  const loadData = useCallback(async () => {
    try {
      const [bankalar, hareketler, cariLk, lookups] = await Promise.all([
        BankaService.getBankalar().catch(() => []),
        BankaService.getHareketler({ fisSatirlari: true }).catch(() => []),
        CariService.getLookups().catch(() => null),
        BankaService.getLookups().catch(() => null),
      ]);

      const combinedBankalar: any[] = [];
      const seen = new Set<string>();

      // 1. TODVZ_BANKA hesap kartları
      (bankalar || []).forEach((b: BankaHesapItem) => {
        const key = `b-${b.bankaId}`;
        if (!seen.has(key)) {
          seen.add(key);
          combinedBankalar.push({
            id: b.bankaId,
            bankaId: b.bankaId,
            kod: b.hesapNo,
            ad: b.hesapAdi,
            unvan: b.hesapAdi,
            bankaAdi: b.bankaAdi || b.hesapAdi,
            iban: b.iban || "",
            hesapNo: b.hesapNo || "",
            subeAdi: b.subeAdi || "",
          });
        }
      });

      // Yalnızca I- Banka Hesap Kartları (TODVZ_BANKA) içindeki gerçek kayıtlar listelenir
      setBankaList(combinedBankalar);
      setDurbunBankalar((bankalar || []).map((b: BankaHesapItem) => ({ deger: String(b.bankaId), ad: `${b.hesapNo || ""} - ${b.hesapAdi || b.bankaAdi || ""}` })));
      const mappedParalar = (lookups?.paralar || []).map((p: any) => ({
        id: Number(p.id),
        kod: String(p.kod || "").trim(),
        ad: String(p.ad || "").trim(),
      }));
      setParaList(mappedParalar);
      const tlItem = mappedParalar.find((p) => ["TL", "TRY"].includes(p.kod.toUpperCase()));
      if (tlItem) {
        setParaId((prev) => (prev === 1 ? tlItem.id : prev));
      }
      setDurbunParalar(mappedParalar.map((p) => ({ deger: String(p.id), ad: `${p.kod} - ${p.ad}` })));
      setHareketList(hareketler || []);
      if (lookups?.cariler && lookups.cariler.length > 0) {
        setCariList(lookups.cariler);
      }
    } catch (err: any) {
      showNotif("danger", err?.message || "Veriler yüklenirken hata oluştu.");
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // ─── Query ID ile açılma ───────────────────────────────────────────────────
  useEffect(() => {
    if (queryId && bankaFisleri.length > 0) {
      const found = bankaFisleri.find((h) => h.bankaHareketId === Number(queryId));
      if (found) {
        handleSelectHareket(found);
      }
    }
  }, [queryId, bankaFisleri]);

  // ─── Seçilen Hareketi Forma Yükle (Görüntüleme / Düzenleme / Silme) ─────────
  const handleSelectHareket = useCallback((h: BankaHareketItem) => {
    setHareketId(h.bankaHareketId);
    setIslemTipi(h.islemTipi);
    setBankaId(h.bankaId);
    setHesapNo(h.bankaHesapNo || "");
    setHesapAdi(h.bankaHesapAdi || "");
    setHedefBankaId(h.hedefBankaId || null);
    setHedefHesapNo(h.hedefBankaHesapNo || "");
    setHedefHesapAdi(h.hedefBankaHesapAdi || "");
    setCariKartId(h.islemTipi === 4 ? null : (h.cariKartId || null));
    setCariAdi(h.islemTipi === 4 ? "" : (h.cariUnvan || ""));
    setTarih(h.tarih ? h.tarih.split("T")[0] : yerelGun());
    setAciklama(h.aciklama || "");

    const firstLine = h.satirlar?.[0];
    const tutar = Number(h.toplamMeblag || firstLine?.meblag || 0);
    setMeblag(tutar > 0 ? formatTutar(tutar, 2) : "");
    setParaId(Number(firstLine?.paraId) || 1);
    setParaKodu((firstLine?.paraKodu || "TL").trim());
  }, []);

  // ─── Formu Tamamen Temizle (F4 / Yeni Butonu) ──────────────────────────────
  const handleNew = useCallback(() => {
    setHareketId(null);
    setIslemTipi(0);
    setHesapNo("");
    setHesapAdi("");
    setBankaId(null);
    setHedefHesapNo("");
    setHedefHesapAdi("");
    setHedefBankaId(null);
    setCariAdi("");
    setCariKartId(null);
    setTarih(getCalismaTarihi().tarih);
    setAciklama("");
    setMeblag("");
    const tlItem = paraList.find((p) => ["TL", "TRY"].includes(p.kod.toUpperCase()));
    setParaId(tlItem ? tlItem.id : 1);
    setParaKodu(tlItem ? tlItem.kod : "TL");
    hesapNoRef.current?.focus();
  }, [paraList]);

  // ─── İlk, Önceki, Sonraki, Son Kayıt Dolaşımı ───────────────────────────────
  const currentIndex = bankaFisleri.findIndex((h) => h.bankaHareketId === hareketId);
  const handleFirst = () => { if (bankaFisleri.length) handleSelectHareket(bankaFisleri[0]); };
  const handlePrev = () => {
    if (currentIndex > 0) handleSelectHareket(bankaFisleri[currentIndex - 1]);
    else if (bankaFisleri.length) handleSelectHareket(bankaFisleri[0]);
  };
  const handleNext = () => {
    if (currentIndex >= 0 && currentIndex < bankaFisleri.length - 1) handleSelectHareket(bankaFisleri[currentIndex + 1]);
    else if (bankaFisleri.length) handleSelectHareket(bankaFisleri[bankaFisleri.length - 1]);
  };
  const handleLast = () => { if (bankaFisleri.length) handleSelectHareket(bankaFisleri[bankaFisleri.length - 1]); };

  /** Fiş satırı seçilince fişin kendi düzeltme ekranı açılır (banka fişi gibi düzenlenmez) */
  const FIS_DUZELTME: Record<NonNullable<BankaHareketItem["kaynak"]>, string> = {
    sarraf: "/vezne/sarraf-fisi-duzeltme",
    perakende: "/vezne/perakende-fisi-duzeltme",
    ticari: "/ticari/satis-fisi-duzeltme",
  };

  // ─── Kaydet / Güncelle ─────────────────────────────────────────────────────
  const handleSave = async () => {
    if (isSavingRef.current) return;
    if (!bankaId && !hesapNo.trim()) {
      showNotif("warning", isVirman ? "Lütfen gönderen banka hesabını seçiniz." : "Lütfen bir banka hesabı seçiniz.");
      hesapNoRef.current?.focus();
      return;
    }

    if (isVirman && !hedefBankaId && !hedefHesapNo.trim()) {
      showNotif("warning", "Lütfen alan banka hesabını seçiniz.");
      hedefHesapNoRef.current?.focus();
      return;
    }

    const numMeblag = parseDecimal(meblag);
    if (isNaN(numMeblag) || numMeblag <= 0) {
      showNotif("warning", "Lütfen geçerli bir meblağ giriniz.");
      meblagRef.current?.focus();
      return;
    }

    isSavingRef.current = true;
    setIsSaving(true);
    try {
      let effectiveBankaId = bankaId;
      if (!effectiveBankaId) {
        const found = bankaList.find(
          (b) => String(b.kod || "").trim() === hesapNo.trim() || String(b.hesapNo || "").trim() === hesapNo.trim()
        );
        if (found) effectiveBankaId = found.bankaId || found.id;
      }

      if (!effectiveBankaId) {
        effectiveBankaId = bankaList[0]?.bankaId || bankaList[0]?.id || 1;
      }

      let effectiveHedefBankaId: number | null = null;
      if (isVirman) {
        effectiveHedefBankaId = hedefBankaId;
        if (!effectiveHedefBankaId) {
          const foundHedef = bankaList.find(
            (b) => String(b.kod || "").trim() === hedefHesapNo.trim() || String(b.hesapNo || "").trim() === hedefHesapNo.trim()
          );
          if (foundHedef) effectiveHedefBankaId = foundHedef.bankaId || foundHedef.id;
        }
        if (!effectiveHedefBankaId) {
          showNotif("warning", "Lütfen geçerli bir alan banka hesabı seçiniz.");
          hedefHesapNoRef.current?.focus();
          return;
        }
        if (Number(effectiveHedefBankaId) === Number(effectiveBankaId)) {
          showNotif("warning", "Virman için gönderen ve alan banka hesabı farklı olmalıdır.");
          hedefHesapNoRef.current?.focus();
          return;
        }
      }

      const ct = getCalismaTarihi();
      const gun = fisGunu(tarih, !hareketId, tarihYetkisi);
      const saatStr = (ct.saat || "").trim().slice(0, 5);
      const tarihSaat = saatStr ? `${gun} ${saatStr}:00` : gun;

      const payload: SaveBankaHareketPayload = {
        bankaHareketId: hareketId,
        islemTipi,
        bankaId: effectiveBankaId,
        bankaHesapNo: hesapNo.trim() || undefined,
        bankaHesapAdi: hesapAdi.trim() || undefined,
        hedefBankaId: isVirman ? effectiveHedefBankaId : null,
        cariKartId: isVirman ? null : (cariKartId || null),
        tarih: tarihSaat,
        aciklama: aciklama.trim() || null,
        meblag: numMeblag,
        paraId: paraId || 1,
        satirlar: [
          {
            satirNo: 1,
            paraId: paraId || 1,
            meblag: numMeblag,
            kur: 1,
            giseKuru: 1,
            tutarTl: numMeblag,
            aciklama: aciklama.trim() || null,
          },
        ],
      };

      const isUpdate = Boolean(hareketId);
      await BankaService.saveHareket(payload);
      handleNew();
      showNotif("success", isUpdate ? "Banka hareketi güncellendi." : "Banka hareketi başarıyla kaydedildi.");

      const updatedList = await BankaService.getHareketler({ fisSatirlari: true });
      setHareketList(updatedList);
    } catch (err: any) {
      showNotif("danger", err?.message || "Banka hareketi kaydedilemedi.");
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  // ─── Sil (Delete) ──────────────────────────────────────────────────────────
  const handleDelete = async () => {
    if (!hareketId) return;
    try {
      await BankaService.deleteHareket(hareketId);
      showNotif("success", "Banka hareketi silindi.");
      setShowDeleteConfirm(false);
      handleNew();
      const updatedList = await BankaService.getHareketler({ fisSatirlari: true });
      setHareketList(updatedList);
    } catch (err: any) {
      showNotif("danger", err?.message || "Banka hareketi silinemedi.");
    }
  };

  // ─── Klavye Kısayolları (Global & Form İçi) ────────────────────────────────
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F1") {
        e.preventDefault();
        handleSave();
      } else if (e.key === "F2") {
        e.preventDefault();
        if (hareketId) setShowDeleteConfirm(true);
      } else if (e.key === "F3") {
        e.preventDefault();
        setShowHareketLookup(true);
      } else if (e.key === "F4") {
        if (!showBankaLookup && !showCariLookup && !showHareketLookup && !showParaLookup) {
          e.preventDefault();
          handleNew();
        }
      } else if (e.key === "F5") {
        e.preventDefault();
        loadData();
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  });

  const handleHesapNoKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const val = hesapNo.trim().toLowerCase();
      if (!val) {
        setBankaLookupTarget("kaynak");
        setBankaInitialSearch("");
        setShowBankaLookup(true);
        return;
      }
      // Banka listesinde ara
      const matches = bankaList.filter((b) => {
        const k = String(b.kod || b.hesapNo || "").toLowerCase();
        const a = String(b.ad || b.unvan || b.bankaAdi || "").toLowerCase();
        const ib = String(b.iban || "").toLowerCase();
        return k.includes(val) || a.includes(val) || ib.includes(val);
      });
      if (matches.length === 1) {
        const selected = matches[0];
        setBankaId(selected.bankaId || selected.id);
        setHesapNo(selected.hesapNo || selected.kod || "");
        setHesapAdi(selected.ad || selected.unvan || selected.bankaAdi || "");
        (isVirman ? hedefHesapNoRef : cariAdiRef).current?.focus();
      } else {
        setBankaLookupTarget("kaynak");
        setBankaInitialSearch(hesapNo.trim());
        setShowBankaLookup(true);
      }
    } else if (e.key === "F4") {
      e.preventDefault();
      setBankaLookupTarget("kaynak");
      setBankaInitialSearch(hesapNo.trim());
      setShowBankaLookup(true);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      islemTipiRef.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      hesapAdiRef.current?.focus();
    }
  };

  const handleHesapAdiKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const val = hesapAdi.trim().toLowerCase();
      if (!val) {
        setBankaInitialSearch("");
        setShowBankaLookup(true);
        return;
      }
      const matches = bankaList.filter((b) => {
        const a = String(b.ad || b.unvan || b.bankaAdi || "").toLowerCase();
        const k = String(b.kod || b.hesapNo || "").toLowerCase();
        return a.includes(val) || k.includes(val);
      });
      if (matches.length === 1) {
        const selected = matches[0];
        setBankaId(selected.bankaId || selected.id);
        setHesapNo(selected.hesapNo || selected.kod || "");
        setHesapAdi(selected.ad || selected.unvan || selected.bankaAdi || "");
        (isVirman ? hedefHesapNoRef : cariAdiRef).current?.focus();
      } else {
        setBankaLookupTarget("kaynak");
        setBankaInitialSearch(hesapAdi.trim());
        setShowBankaLookup(true);
      }
    } else if (e.key === "F4") {
      e.preventDefault();
      setBankaLookupTarget("kaynak");
      setBankaInitialSearch(hesapAdi.trim());
      setShowBankaLookup(true);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      hesapNoRef.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      (isVirman ? hedefHesapNoRef : cariAdiRef).current?.focus();
    }
  };

  const handleHedefHesapNoKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "F4") {
      e.preventDefault();
      const val = hedefHesapNo.trim().toLowerCase();
      if (e.key === "Enter" && val) {
        const matches = bankaList.filter((b) => {
          const k = String(b.kod || "").toLowerCase();
          const hn = String(b.hesapNo || "").toLowerCase();
          const ad = String(b.ad || b.unvan || b.bankaAdi || "").toLowerCase();
          return k.includes(val) || hn.includes(val) || ad.includes(val);
        });
        if (matches.length === 1) {
          const selected = matches[0];
          setHedefBankaId(selected.bankaId || selected.id);
          setHedefHesapNo(selected.hesapNo || selected.kod || "");
          setHedefHesapAdi(selected.ad || selected.unvan || selected.bankaAdi || "");
          tarihRef.current?.focus();
          return;
        }
      }
      setBankaLookupTarget("hedef");
      setBankaInitialSearch(hedefHesapNo.trim());
      setShowBankaLookup(true);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      hesapAdiRef.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      hedefHesapAdiRef.current?.focus();
    }
  };

  const handleHedefHesapAdiKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "F4") {
      e.preventDefault();
      const val = hedefHesapAdi.trim().toLowerCase();
      if (e.key === "Enter" && val) {
        const matches = bankaList.filter((b) => {
          const ad = String(b.ad || b.unvan || b.bankaAdi || "").toLowerCase();
          const k = String(b.kod || "").toLowerCase();
          return ad.includes(val) || k.includes(val);
        });
        if (matches.length === 1) {
          const selected = matches[0];
          setHedefBankaId(selected.bankaId || selected.id);
          setHedefHesapNo(selected.hesapNo || selected.kod || "");
          setHedefHesapAdi(selected.ad || selected.unvan || selected.bankaAdi || "");
          tarihRef.current?.focus();
          return;
        }
      }
      setBankaLookupTarget("hedef");
      setBankaInitialSearch(hedefHesapAdi.trim());
      setShowBankaLookup(true);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      hedefHesapNoRef.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      tarihRef.current?.focus();
    }
  };

  const handleCariAdiKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const val = cariAdi.trim().toLowerCase();
      if (!val) {
        setCariInitialSearch("");
        setShowCariLookup(true);
        return;
      }
      const matches = cariList.filter((c) => {
        const u = String(c.unvan || c.ad || "").toLowerCase();
        const k = String(c.kod || c.id || "").toLowerCase();
        const t = String(c.telefon || "").toLowerCase();
        const tc = String(c.vergiKimlikNo || c.tcKimlikNo || "").toLowerCase();
        return u.includes(val) || k.includes(val) || t.includes(val) || tc.includes(val);
      });
      if (matches.length === 1) {
        const selected = matches[0];
        setCariKartId(selected.id || selected.cariKartId);
        setCariAdi(selected.unvan || selected.ad || "");
        tarihRef.current?.focus();
      } else {
        setCariInitialSearch(cariAdi.trim());
        setShowCariLookup(true);
      }
    } else if (e.key === "F4") {
      e.preventDefault();
      setCariInitialSearch(cariAdi.trim());
      setShowCariLookup(true);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      hesapAdiRef.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      tarihRef.current?.focus();
    }
  };

  const handleInputKeyDown = (
    e: React.KeyboardEvent,
    nextRef?: React.RefObject<any>,
    prevRef?: React.RefObject<any>
  ) => {
    if (e.key === "Enter") {
      e.preventDefault();
      nextRef?.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      nextRef?.current?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      prevRef?.current?.focus();
    }
  };

  // ─── Modallar İçin Lookup Kolonları ────────────────────────────────────────
  // 1. Banka Hesabı Seçimi Kolonları (DovizFisiPage ile birebir aynı)
  const bankaLookupColumns: LookupColumn<any>[] = [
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
  ];

  // 2. Cari Kart Seçimi Kolonları
  const cariLookupColumns: LookupColumn<any>[] = [
    {
      header: "Cari Kodu",
      width: "120px",
      render: (it) => <span className="font-monospace fw-bold text-primary">{it.kod || it.id}</span>,
    },
    {
      header: "Cari Ünvanı / Adı",
      render: (it) => <span className="fw-semibold">{it.unvan || it.ad}</span>,
    },
    {
      header: "Telefon",
      width: "130px",
      render: (it) => <span>{it.telefon || "-"}</span>,
    },
    {
      header: "Vergi / TC No",
      width: "140px",
      render: (it) => <span>{it.vergiKimlikNo || it.tcKimlikNo || "-"}</span>,
    },
  ];

  // 3. Mevcut Banka Hareketleri Seçimi (F3 Dürbün)
  const hareketLookupColumns: LookupColumn<BankaHareketItem>[] = [
    {
      header: "#",
      width: "60px",
      render: (it) => <span className="font-monospace text-muted">{it.kaynak ? it.belgeNo || `#${it.kaynakFisId}` : it.bankaHareketId}</span>,
    },
    {
      header: "Tarih",
      width: "100px",
      render: (it) => (
        <span className="font-monospace">
          {new Date(it.tarih).toLocaleDateString("tr-TR")}
        </span>
      ),
    },
    {
      header: "İşlem Tipi",
      width: "150px",
      render: (it) => {
        if (it.kaynak) {
          return (
            <span title="Fişin Hesap (banka) satırı; fiş ekranında açılır">
              <Badge bg="info" text="dark" className="me-1">Fiş</Badge>
              <span className="fw-semibold">{it.islemTipi === 0 ? "Giriş" : "Çıkış"}</span>
            </span>
          );
        }
        const matched = ISLEM_TIPLERI.find((t) => t.value === it.islemTipi);
        return <span className="fw-semibold">{matched?.label || it.islemTipi}</span>;
      },
    },
    {
      header: "Hesap No",
      width: "120px",
      render: (it) => <span className="font-monospace text-primary">{it.bankaHesapNo || "-"}</span>,
    },
    {
      header: "Hesap Adı",
      render: (it) => <span className="fw-semibold">{it.bankaHesapAdi || "-"}</span>,
    },
    {
      header: "Cari Adı",
      render: (it) => <span>{it.cariUnvan || "-"}</span>,
    },
    {
      header: "Meblağ",
      width: "130px",
      align: "right",
      render: (it) => (
        <span className="fw-bold font-monospace text-dark">
          {Number(it.toplamMeblag || 0).toLocaleString("tr-TR", { minimumFractionDigits: 2 })} TL
        </span>
      ),
    },
    {
      header: "Açıklama",
      render: (it) => <span className="small text-muted">{it.aciklama || "-"}</span>,
    },
  ];

  return (
    <div className="banka-hareketi-page w-100 pb-3" style={{ overflowX: "hidden" }}>
      {/* ─── 1. ÜST ERP AKSİYON ŞERİDİ (Banka Hesap Kartları İle Birebir Aynı) ── */}
      <ERPToolbar
        pageTitle="K- Banka Hesap Hareketleri"
        hideSearch={false}
        hideDelete={false}
        disableShortcuts={true}
        saveDisabled={isSaving}
        onSave={handleSave}
        onDelete={() => {
          if (hareketId) setShowDeleteConfirm(true);
          else showNotif("warning", "Silinecek bir hareket seçilmedi.");
        }}
        onNew={handleNew}
        onRefresh={loadData}
        onSearch={() => setShowHareketLookup(true)}
        onPrint={() => window.print()}
        onFirst={handleFirst}
        onPrev={handlePrev}
        onNext={handleNext}
        onLast={handleLast}
        modeText={hareketId ? `Düzenleme: #${hareketId}` : "Yeni Kayıt Modu"}
        rightContent={
          <div className="d-flex align-items-center gap-2">
            <div className="d-flex align-items-center text-muted small bg-light px-2 py-1 rounded border font-monospace">
              <IconClock size={14} className="me-1 text-primary" />
              <span>{currentDateTime}</span>
            </div>
          </div>
        }
      />

      {/* Bildirim: Sağ altta toast */}
      {notification && (
        <div className="erp-toast-container">
          <Alert
            variant={notification.type}
            dismissible
            onClose={() => setNotification(null)}
            className="erp-toast-item d-flex align-items-center mb-0 shadow py-2 px-3 border-0"
          >
            {notification.type === "success" ? (
              <IconCheck size={18} className="me-2 text-success flex-shrink-0" />
            ) : (
              <IconAlertTriangle size={18} className="me-2 text-danger flex-shrink-0" />
            )}
            <span style={{ fontSize: "13px" }}>{notification.message}</span>
          </Alert>
        </div>
      )}

      {/* ─── 2. HAREKET GİRİŞ FORMU (Banka Hesap Kartları UI Düzeninde) ──────── */}
      <Card className="border shadow-sm mb-2 w-100 bg-white">
        <Card.Body className="p-2">
          <Row className="g-2">
            {/* ─── SOL SÜTUN ──────────────────────────────────────────────── */}
            <Col lg={5} md={12}>
              {/* İşlem Tipi */}
              <Form.Group as={Row} className="mb-1 align-items-center g-1">
                <Form.Label column style={{ width: isVirman ? "128px" : "86px", flex: isVirman ? "0 0 128px" : "0 0 86px", maxWidth: isVirman ? "128px" : "86px" }} className="small fw-bold text-secondary text-start text-nowrap py-0 pe-1">
                  İşlem Tipi <span className="text-danger">*</span> :
                </Form.Label>
                <Col>
                  <div style={{ maxWidth: "195px" }}>
                    <Form.Select
                      ref={islemTipiRef}
                      size="sm"
                      value={islemTipi}
                      onChange={(e) => {
                        const nextTip = Number(e.target.value);
                        setIslemTipi(nextTip);
                        if (nextTip === 4) {
                          setCariKartId(null);
                          setCariAdi("");
                        } else {
                          setHedefBankaId(null);
                          setHedefHesapNo("");
                          setHedefHesapAdi("");
                        }
                      }}
                      onKeyDown={(e) => handleInputKeyDown(e, hesapNoRef, undefined)}
                      className="fw-semibold bg-white text-dark shadow-none"
                    >
                      {ISLEM_TIPLERI.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </Form.Select>
                  </div>
                </Col>
              </Form.Group>

              {/* Hesap No / Gönderen Banka No */}
              <Form.Group as={Row} className="mb-1 align-items-center g-1">
                <Form.Label column style={{ width: isVirman ? "128px" : "86px", flex: isVirman ? "0 0 128px" : "0 0 86px", maxWidth: isVirman ? "128px" : "86px" }} className="small fw-bold text-secondary text-start text-nowrap py-0 pe-1">
                  {isVirman ? "Gönderen Banka No" : "Hesap No"} <span className="text-danger">*</span> :
                </Form.Label>
                <Col>
                  <div style={{ maxWidth: "260px" }}>
                    <InputGroup size="sm">
                      <Form.Control
                        ref={hesapNoRef}
                        type="text"
                        size="sm"
                        value={hesapNo}
                        onChange={(e) => setHesapNo(e.target.value)}
                        onKeyDown={handleHesapNoKeyDown}
                        className="fw-bold text-primary font-monospace shadow-none"
                      />
                      <Button
                        variant="outline-primary"
                        onClick={() => {
                          setBankaLookupTarget("kaynak");
                          setBankaInitialSearch(hesapNo.trim());
                          setShowBankaLookup(true);
                        }}
                        title={isVirman ? "Gönderen Banka Hesabı Seçimi (F4)" : "Banka Hesabı Seçimi (F4)"}
                      >
                        <IconBinoculars size={15} />
                      </Button>
                    </InputGroup>
                  </div>
                </Col>
              </Form.Group>

              {/* Hesap Adı / Gönderen Banka Adı */}
              <Form.Group as={Row} className="mb-1 align-items-center g-1">
                <Form.Label column style={{ width: isVirman ? "128px" : "86px", flex: isVirman ? "0 0 128px" : "0 0 86px", maxWidth: isVirman ? "128px" : "86px" }} className="small fw-bold text-secondary text-start text-nowrap py-0 pe-1">
                  {isVirman ? "Gönderen Banka Adı" : "Hesap Adı"} <span className="text-danger">*</span> :
                </Form.Label>
                <Col>
                  <div style={{ maxWidth: "260px" }}>
                    <InputGroup size="sm">
                      <Form.Control
                        ref={hesapAdiRef}
                        type="text"
                        size="sm"
                        value={hesapAdi}
                        onChange={(e) => setHesapAdi(e.target.value)}
                        onKeyDown={handleHesapAdiKeyDown}
                        className="fw-semibold shadow-none"
                      />
                      <Button
                        variant="outline-primary"
                        onClick={() => {
                          setBankaLookupTarget("kaynak");
                          setBankaInitialSearch(hesapAdi.trim());
                          setShowBankaLookup(true);
                        }}
                        title={isVirman ? "Gönderen Banka Hesabı Seçimi (F4)" : "Banka Hesabı Seçimi (F4)"}
                      >
                        <IconBinoculars size={15} />
                      </Button>
                    </InputGroup>
                  </div>
                </Col>
              </Form.Group>

              {/* Virman ise: Alan Banka (Cari seçilmez); değilse: Cari Adı */}
              {isVirman ? (
                <>
                  <Form.Group as={Row} className="mb-1 align-items-center g-1">
                    <Form.Label column style={{ width: "128px", flex: "0 0 128px", maxWidth: "128px" }} className="small fw-bold text-secondary text-start text-nowrap py-0 pe-1">
                      Alan Banka No <span className="text-danger">*</span> :
                    </Form.Label>
                    <Col>
                      <div style={{ maxWidth: "260px" }}>
                        <InputGroup size="sm">
                          <Form.Control
                            ref={hedefHesapNoRef}
                            type="text"
                            size="sm"
                            value={hedefHesapNo}
                            onChange={(e) => {
                              setHedefHesapNo(e.target.value);
                              if (!e.target.value.trim()) setHedefBankaId(null);
                            }}
                            onKeyDown={handleHedefHesapNoKeyDown}
                            className="fw-bold text-success font-monospace shadow-none"
                          />
                          <Button
                            variant="outline-success"
                            onClick={() => {
                              setBankaLookupTarget("hedef");
                              setBankaInitialSearch(hedefHesapNo.trim());
                              setShowBankaLookup(true);
                            }}
                            title="Alan Banka Hesabı Seçimi (F4)"
                          >
                            <IconBinoculars size={15} />
                          </Button>
                        </InputGroup>
                      </div>
                    </Col>
                  </Form.Group>
                  <Form.Group as={Row} className="mb-1 align-items-center g-1">
                    <Form.Label column style={{ width: "128px", flex: "0 0 128px", maxWidth: "128px" }} className="small fw-bold text-secondary text-start text-nowrap py-0 pe-1">
                      Alan Banka Adı <span className="text-danger">*</span> :
                    </Form.Label>
                    <Col>
                      <div style={{ maxWidth: "260px" }}>
                        <InputGroup size="sm">
                          <Form.Control
                            ref={hedefHesapAdiRef}
                            type="text"
                            size="sm"
                            value={hedefHesapAdi}
                            onChange={(e) => {
                              setHedefHesapAdi(e.target.value);
                              if (!e.target.value.trim()) setHedefBankaId(null);
                            }}
                            onKeyDown={handleHedefHesapAdiKeyDown}
                            className="fw-semibold shadow-none"
                          />
                          <Button
                            variant="outline-success"
                            onClick={() => {
                              setBankaLookupTarget("hedef");
                              setBankaInitialSearch(hedefHesapAdi.trim());
                              setShowBankaLookup(true);
                            }}
                            title="Alan Banka Hesabı Seçimi (F4)"
                          >
                            <IconBinoculars size={15} />
                          </Button>
                        </InputGroup>
                      </div>
                    </Col>
                  </Form.Group>
                </>
              ) : (
                <Form.Group as={Row} className="mb-1 align-items-center g-1">
                  <Form.Label column style={{ width: "86px", flex: "0 0 86px", maxWidth: "86px" }} className="small fw-bold text-secondary text-start text-nowrap py-0 pe-1">
                    Cari Adı :
                  </Form.Label>
                  <Col>
                    <div style={{ maxWidth: "260px" }}>
                      <InputGroup size="sm">
                        <Form.Control
                          ref={cariAdiRef}
                          type="text"
                          size="sm"
                          value={cariAdi}
                          onChange={(e) => {
                            setCariAdi(e.target.value);
                            if (!e.target.value.trim()) setCariKartId(null);
                          }}
                          onKeyDown={handleCariAdiKeyDown}
                          className="fw-semibold shadow-none"
                        />
                        <Button
                          variant="outline-primary"
                          onClick={() => {
                            setCariInitialSearch(cariAdi.trim());
                            setShowCariLookup(true);
                          }}
                          title="Cari Kart Seçimi (F4)"
                        >
                          <IconBinoculars size={15} />
                        </Button>
                      </InputGroup>
                    </div>
                  </Col>
                </Form.Group>
              )}
            </Col>

            {/* ─── SAĞ SÜTUN ──────────────────────────────────────────────── */}
            <Col lg={5} md={12}>
              {/* Tarih */}
              <Form.Group as={Row} className="mb-1 align-items-center g-1">
                <Form.Label column style={{ width: "78px", flex: "0 0 78px", maxWidth: "78px" }} className="small fw-bold text-secondary text-start text-nowrap py-0 pe-1">
                  Tarih <span className="text-danger">*</span> :
                </Form.Label>
                <Col>
                  <div style={{ maxWidth: "165px" }}>
                    <Form.Control
                      ref={tarihRef}
                      type="date"
                      size="sm"
                      value={tarih}
                      onChange={(e) => setTarih(e.target.value)}
                      disabled={!tarihYetkisi}
                      title={tarihYetkisi ? undefined : "Tarih değiştirme yetkiniz yok"}
                      onKeyDown={(e) => handleInputKeyDown(e, meblagRef, cariAdiRef)}
                      className="font-monospace shadow-none"
                    />
                  </div>
                </Col>
              </Form.Group>

              {/* Meblağ */}
              <Form.Group as={Row} className="mb-1 align-items-center g-1">
                <Form.Label column style={{ width: "78px", flex: "0 0 78px", maxWidth: "78px" }} className="small fw-bold text-secondary text-start text-nowrap py-0 pe-1">
                  Meblağ <span className="text-danger">*</span> :
                </Form.Label>
                <Col>
                  <div style={{ maxWidth: "200px" }}>
                    <InputGroup size="sm">
                      <Form.Control
                        ref={meblagRef}
                        type="text"
                        inputMode="decimal"
                        data-decimal="true"
                        size="sm"
                        value={meblag}
                        onFocus={(e) => {
                          const el = e.currentTarget;
                          const prevVal = el.value;
                          const selStart = el.selectionStart;
                          const selEnd = el.selectionEnd;
                          const rawStr = prevVal.replace(/\./g, "");
                          if (rawStr !== prevVal) {
                            setMeblag(rawStr);
                            if (selStart !== null && selEnd !== null) {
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
                          let s = String(e.target.value ?? "").replace(/[^0-9,]/g, "");
                          const firstComma = s.indexOf(",");
                          if (firstComma !== -1) {
                            s = s.slice(0, firstComma + 1) + s.slice(firstComma + 1).replace(/,/g, "");
                          }
                          if (s.length > 1 && s.startsWith("0") && !s.startsWith("0,")) {
                            s = s.replace(/^0+/, "") || "0";
                          }
                          setMeblag(s);
                        }}
                        onBlur={() => {
                          const val = meblag.trim();
                          if (val !== "") {
                            const num = parseDecimal(val);
                            if (!isNaN(num) && num > 0) {
                              setMeblag(formatTutar(num, 2));
                            }
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "F4") {
                            e.preventDefault();
                            e.stopPropagation();
                            setShowParaLookup(true);
                            return;
                          }
                          blockNonNumericKeys(e, true);
                          if (e.key === "Enter") {
                            const val = meblag.trim();
                            if (val !== "") {
                              const num = parseDecimal(val);
                              if (!isNaN(num) && num > 0) {
                                setMeblag(formatTutar(num, 2));
                              }
                            }
                          }
                          handleInputKeyDown(e, aciklamaRef, tarihRef);
                        }}
                        className="text-end fw-bold font-monospace shadow-none"
                      />
                      <InputGroup.Text className="small fw-bold font-monospace px-2">{paraKodu || "TL"}</InputGroup.Text>
                      <Button
                        variant="outline-primary"
                        onClick={() => setShowParaLookup(true)}
                        title="Para Birimi / Döviz Seçimi (F4)"
                      >
                        <IconBinoculars size={15} />
                      </Button>
                    </InputGroup>
                  </div>
                </Col>
              </Form.Group>

              {/* Açıklama */}
              <Form.Group as={Row} className="mb-1 align-items-center g-1">
                <Form.Label column style={{ width: "78px", flex: "0 0 78px", maxWidth: "78px" }} className="small fw-bold text-secondary text-start text-nowrap py-0 pe-1">
                  Açıklama :
                </Form.Label>
                <Col>
                  <div style={{ maxWidth: "260px" }}>
                    <Form.Control
                      ref={aciklamaRef}
                      type="text"
                      size="sm"
                      value={aciklama}
                      onChange={(e) => setAciklama(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleSave();
                        } else if (e.key === "ArrowUp") {
                          e.preventDefault();
                          meblagRef.current?.focus();
                        }
                      }}
                      className="shadow-none"
                    />
                  </div>
                </Col>
              </Form.Group>
            </Col>
          </Row>
        </Card.Body>
      </Card>

      {/* ─── MODALLAR ────────────────────────────────────────────────────────── */}

      {/* 1. Banka Hesabı Seçimi (DovizFisiPage ile Birebir Aynı) */}
      <LookupModal<any>
        show={showBankaLookup}
        title="Banka Hesabı Seçimi (F4)"
        initialSearchTerm={bankaInitialSearch}
        columns={bankaLookupColumns}
        items={bankaList}
        filterFn={(it, term) => {
          const t = term.toLowerCase();
          return (
            (it.kod ? it.kod.toLowerCase().includes(t) : false) ||
            (it.ad ? it.ad.toLowerCase().includes(t) : false) ||
            (it.unvan ? it.unvan.toLowerCase().includes(t) : false) ||
            (it.iban ? it.iban.toLowerCase().includes(t) : false) ||
            (it.bankaAdi ? it.bankaAdi.toLowerCase().includes(t) : false) ||
            (it.hesapNo ? it.hesapNo.toLowerCase().includes(t) : false) ||
            (it.subeAdi ? it.subeAdi.toLowerCase().includes(t) : false)
          );
        }}
        onSelect={(selected: any) => {
          if (bankaLookupTarget === "hedef") {
            setHedefBankaId(selected.bankaId || selected.id);
            setHedefHesapNo(selected.hesapNo || selected.kod || "");
            setHedefHesapAdi(selected.ad || selected.unvan || selected.bankaAdi || "");
            setShowBankaLookup(false);
            tarihRef.current?.focus();
          } else {
            setBankaId(selected.bankaId || selected.id);
            setHesapNo(selected.hesapNo || selected.kod || "");
            setHesapAdi(selected.ad || selected.unvan || selected.bankaAdi || "");
            setShowBankaLookup(false);
            (isVirman ? hedefHesapNoRef : cariAdiRef).current?.focus();
          }
        }}
        onHide={() => setShowBankaLookup(false)}
      />

      {/* 2. Cari Kart Seçimi (TODVZ_CARI_KART) */}
      <LookupModal<any>
        show={showCariLookup}
        title="Cari Kart Seçimi (F4)"
        initialSearchTerm={cariInitialSearch}
        columns={cariLookupColumns}
        items={cariList}
        filterFn={(it, term) => {
          const t = term.toLowerCase();
          return (
            (it.kod ? it.kod.toLowerCase().includes(t) : false) ||
            (it.ad ? it.ad.toLowerCase().includes(t) : false) ||
            (it.unvan ? it.unvan.toLowerCase().includes(t) : false) ||
            (it.telefon ? it.telefon.toLowerCase().includes(t) : false) ||
            (it.vergiKimlikNo ? it.vergiKimlikNo.toLowerCase().includes(t) : false) ||
            (it.tcKimlikNo ? it.tcKimlikNo.toLowerCase().includes(t) : false)
          );
        }}
        onSelect={(selected: any) => {
          setCariKartId(selected.id || selected.cariKartId);
          setCariAdi(selected.unvan || selected.ad || "");
          setShowCariLookup(false);
          tarihRef.current?.focus();
        }}
        onHide={() => setShowCariLookup(false)}
      />

      {/* 2b. Para Birimi / Döviz Seçimi */}
      <LookupModal<{ id: number; kod: string; ad: string }>
        show={showParaLookup}
        title="Para Birimi / Döviz Seçimi (F4)"
        columns={[
          { header: "Kod", width: "110px", render: (p) => <span className="fw-bold font-monospace text-primary">{p.kod}</span> },
          { header: "Para / Döviz Adı", render: (p) => <span className="fw-semibold">{p.ad}</span> },
        ]}
        items={paraList}
        filterFn={(it, term) => {
          const t = term.toLowerCase();
          return it.kod.toLowerCase().includes(t) || it.ad.toLowerCase().includes(t);
        }}
        onSelect={(selected) => {
          setParaId(selected.id);
          setParaKodu(selected.kod || "TL");
          setShowParaLookup(false);
          meblagRef.current?.focus();
        }}
        onHide={() => setShowParaLookup(false)}
      />

      {/* 3. Banka Hareketi Arama (F3 Dürbün - Mevcut Kayıtlar) */}
      <FisDurbunModal<BankaHareketItem>
        show={showHareketLookup}
        title="Banka Hareketi Arama (F3)"
        initialSearchTerm={hareketInitialSearch}
        columns={hareketLookupColumns}
        getir={(parametreler, limit) => BankaService.getHareketler({ ...parametreler, limit, fisSatirlari: true })}
        alanlar={{ tarih: true, vezne: true, urun: true, tip: true, cari: true, tutar: true, belgeNo: true }}
        vezneler={durbunBankalar}
        urunler={durbunParalar}
        tipler={[{ deger: "0", ad: "Giriş" }, { deger: "1", ad: "Çıkış" }]}
        etiketler={{ vezne: "Banka hesabı", urun: "Para birimi", tutar: "Tutar (TL)", belgeNo: "Belge / işlem no" }}
        filterFn={(it, term) => {
          const t = term.toLowerCase();
          return (
            (it.bankaHareketId ? String(it.bankaHareketId).includes(t) : false) ||
            (it.bankaHesapNo ? it.bankaHesapNo.toLowerCase().includes(t) : false) ||
            (it.bankaHesapAdi ? it.bankaHesapAdi.toLowerCase().includes(t) : false) ||
            (it.cariUnvan ? it.cariUnvan.toLowerCase().includes(t) : false) ||
            (it.aciklama ? it.aciklama.toLowerCase().includes(t) : false)
          );
        }}
        onSelect={(selected: BankaHareketItem) => {
          setShowHareketLookup(false);
          if (selected.kaynak && selected.kaynakFisId) {
            navigate(`${FIS_DUZELTME[selected.kaynak]}?id=${selected.kaynakFisId}`);
            return;
          }
          handleSelectHareket(selected);
        }}
        onHide={() => setShowHareketLookup(false)}
      />

      {/* 4. Silme Onay Modalı */}
      <Modal show={showDeleteConfirm} onHide={() => setShowDeleteConfirm(false)} centered size="sm">
        <Modal.Header closeButton className="py-2">
          <Modal.Title className="fs-6 fw-bold text-danger d-flex align-items-center gap-2">
            <IconAlertTriangle size={18} /> Hareketi Sil
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="py-3 text-center" style={{ fontSize: "13px" }}>
          <p className="mb-2">
            Bu banka hareketini (<strong>#{hareketId}</strong>) silmek istediğinize emin misiniz?
          </p>
          <p className="mb-0 fw-semibold text-danger">Yine de silinsin mi?</p>
        </Modal.Body>
        <Modal.Footer className="py-2 bg-light">
          <Button variant="secondary" size="sm" onClick={() => setShowDeleteConfirm(false)}>
            Vazgeç
          </Button>
          <Button variant="danger" size="sm" onClick={handleDelete}>
            Evet, Sil
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

export default BankaHareketiPage;
