import { CariService, CariKartItem, CariLookups } from "../services/cariService";
import { CompanyService, TodvzTanimDto } from "../services/companyService";
import { PrinterService } from "../services/printerService";
import { BelgeService } from "../services/belgeService";
import { triggerSilentPrint } from "../services/silentPrintService";

export type MusteriTaniFormTipi = "gercek" | "tuzel" | "dernek";

export interface MusteriTaniInput {
  cariKartId?: number | null;
  unvan?: string | null;
  vergiKimlikNo?: string | null;
  kisilikTipi?: number | null; // 0: Gerçek, 1: Tüzel
  hukukiYapiId?: number | null;
  hukukiYapiAdi?: string | null;
  dernekAmaci?: string | null;
  sicilNo?: string | null;
  vergiDairesi?: string | null;
  yetkiliKisiId?: number | null;
  yetkiliKisi?: string | null;
  adres?: string | null;
  ilce?: string | null;
  il?: string | null;
  telefon?: string | null;
  eposta?: string | null;
  dogumTarihi?: string | null;
  dogumYeri?: string | null;
  anneAdi?: string | null;
  babaAdi?: string | null;
  uyruk?: string | null;
  kimlikTuru?: string | null;
  kimlikSeriNo?: string | null;
  pasaportNo?: string | null;
  cinsiyet?: string | null;
  meslek?: string | null;
  meslekUnvani?: string | null;
  calistigiKurum?: string | null;
  companyDefinitions?: TodvzTanimDto | null;
  tarih?: string | null;
}

export interface MusteriTaniVerisi {
  formTipi: MusteriTaniFormTipi;
  firmaAdi: string;
  firmaLogoUrl: string | null;
  tarihStr: string;
  // Ortak / Kuruluş
  unvan: string;
  amaci: string;
  sicilNo: string;
  vergiKimlikNo: string;
  vergiDairesi: string;
  adres: string;
  telefon: string;
  eposta: string;
  // Gerçek kişi / Yetkili kişi
  yetkiliAdSoyad: string;
  dogumYeri: string;
  dogumTarihi: string;
  tcKimlikNo: string;
  anneAdi: string;
  babaAdi: string;
  uyruk: string;
  kimlikTuru: string;
  cinsiyet: string;
  meslek: string;
  meslekUnvani: string;
  calistigiKurum: string;
  yetkiliAdres: string;
  yetkiliTelefon: string;
  yetkiliEposta: string;
}

const DERNEK_REGEX = /vak[ıi]f|dernek|birlik|sendika|konfederasyon|siyasi\s*parti/i;

const clean = (v?: string | number | null): string => {
  if (v === null || v === undefined) return "";
  const s = String(v).trim();
  const u = s.toUpperCase();
  if (
    !s ||
    u === "NULL" ||
    u === "UNDEFINED" ||
    u.includes("İSİM BEYAN EDİLMEMİŞTİR") ||
    u.includes("ISIM BEYAN EDILMEMISTIR")
  ) {
    return "";
  }
  return s;
};

const fmtDateTr = (v?: string | null): string => {
  const s = clean(v);
  if (!s) return "";
  if (/^\d{2}\.\d{2}\.\d{4}$/.test(s)) return s;
  const iso = s.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split("-");
    return `${d}.${m}.${y}`;
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    return dt.toLocaleDateString("tr-TR");
  }
  return s;
};

const escapeHtml = (v: string): string =>
  String(v || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const KIMLIK_BELGE_TURU_MAP: Record<number, string> = {
  0: "T.C. Kimlik Kartı / Nüfus Cüzdanı",
  1: "Pasaport",
  2: "Sürücü Belgesi",
  3: "Diğer Resmi Kimlik",
};

/**
 * MASAK Müşteri Tanı Formu tipini belirler:
 * - Hukuki yapısı Vakıf / Dernek / Birlik / Sendika / Konfederasyon / Siyasi Parti ise -> "dernek"
 * - Kişilik tipi Tüzel Kişi (1) ise -> "tuzel"
 * - Kişilik tipi Gerçek Kişi (0) ise -> "gercek"
 */
export function detectMusteriTaniFormTipi(params: {
  kisilikTipi?: number | null;
  hukukiYapiAdi?: string | null;
  dernekAmaci?: string | null;
}): MusteriTaniFormTipi {
  const hy = clean(params.hukukiYapiAdi);
  if (hy && DERNEK_REGEX.test(hy)) {
    return "dernek";
  }
  if (clean(params.dernekAmaci)) {
    return "dernek";
  }
  if (Number(params.kisilikTipi) === 1) {
    return "tuzel";
  }
  return "gercek";
}

export function musteriTaniFormTipiEtiket(tip: MusteriTaniFormTipi): string {
  if (tip === "dernek") return "Dernek / Vakıf / Sendika";
  if (tip === "tuzel") return "Tüzel Kişi";
  return "Gerçek Kişi";
}

let cachedLookups: CariLookups | null = null;
let cachedLogoUrl: string | null | undefined = undefined;

async function getLookupsCached(): Promise<CariLookups | null> {
  if (cachedLookups) return cachedLookups;
  try {
    cachedLookups = await CariService.getLookups();
    return cachedLookups;
  } catch {
    return null;
  }
}

async function getFirmaLogoCached(): Promise<string | null> {
  if (cachedLogoUrl !== undefined) return cachedLogoUrl;
  try {
    const list = await BelgeService.gorseller();
    const logo = list.find((g) => String(g.tur || "").toUpperCase() === "LOGO" || String(g.ad || "").toUpperCase() === "LOGO") || list[0];
    cachedLogoUrl = logo?.dataUrl || null;
  } catch {
    cachedLogoUrl = null;
  }
  return cachedLogoUrl;
}

const findLookupName = (
  list: Array<{ id: number; ad: string }> | undefined,
  id?: number | null
): string => {
  if (!id || !Array.isArray(list)) return "";
  return clean(list.find((x) => Number(x.id) === Number(id))?.ad);
};

const joinAddress = (adres?: string | null, ilce?: string | null, il?: string | null): string => {
  const line1 = clean(adres);
  const line2 = [clean(ilce), clean(il)].filter(Boolean).join("  ");
  return [line1, line2].filter(Boolean).join("\n");
};

export async function resolveMusteriTaniVerisi(input: MusteriTaniInput): Promise<MusteriTaniVerisi> {
  const [cariDetail, lookups, compDef, firmaLogoUrl] = await Promise.all([
    input.cariKartId ? CariService.getCariKartById(Number(input.cariKartId)).catch(() => null) : Promise.resolve(null),
    getLookupsCached(),
    input.companyDefinitions
      ? Promise.resolve(input.companyDefinitions)
      : CompanyService.getDefinitions().catch(() => null),
    getFirmaLogoCached(),
  ]);

  const effectiveYetkiliId = input.yetkiliKisiId ?? cariDetail?.yetkiliKisiId ?? null;
  let yetkiliDetail: CariKartItem | null = null;
  if (effectiveYetkiliId && Number(effectiveYetkiliId) !== Number(input.cariKartId)) {
    yetkiliDetail = await CariService.getCariKartById(Number(effectiveYetkiliId)).catch(() => null);
  }

  const kisilikTipi =
    cariDetail?.kisilikTipi !== undefined && cariDetail?.kisilikTipi !== null
      ? Number(cariDetail.kisilikTipi)
      : Number(input.kisilikTipi ?? 0);

  const hukukiYapiId = cariDetail?.hukukiYapiId ?? input.hukukiYapiId ?? null;
  const hukukiYapiAdi =
    clean(input.hukukiYapiAdi) || findLookupName(lookups?.hukukiYapiList, hukukiYapiId);
  const dernekAmaci = clean(cariDetail?.dernekAmaci) || clean(input.dernekAmaci);

  const formTipi = detectMusteriTaniFormTipi({
    kisilikTipi,
    hukukiYapiAdi,
    dernekAmaci,
  });

  const cariIlce = clean(cariDetail?.ilce) || findLookupName(lookups?.ilceList, cariDetail?.ilceId) || clean(input.ilce);
  const cariIl = clean(cariDetail?.il) || findLookupName(lookups?.ilList, cariDetail?.ilId) || clean(input.il);
  const cariVd = findLookupName(lookups?.vergiDairesiList, cariDetail?.vergiDairesiId) || clean(input.vergiDairesi);
  const cariUyruk = findLookupName(lookups?.ulkeList, cariDetail?.uyrukId) || clean(input.uyruk);
  const cariMeslek = findLookupName(lookups?.meslekList, cariDetail?.meslekId) || clean(input.meslek);

  const ySrc = yetkiliDetail || cariDetail;
  const yIlce = clean(ySrc?.ilce) || findLookupName(lookups?.ilceList, ySrc?.ilceId) || clean(input.ilce);
  const yIl = clean(ySrc?.il) || findLookupName(lookups?.ilList, ySrc?.ilId) || clean(input.il);
  const yUyruk = findLookupName(lookups?.ulkeList, ySrc?.uyrukId) || cariUyruk || "Türkiye";

  const kimlikTuruFromNum = (v?: number | null, pasaport?: string | null): string => {
    if (clean(pasaport)) return `Pasaport (${clean(pasaport)})`;
    if (v !== null && v !== undefined && KIMLIK_BELGE_TURU_MAP[Number(v)]) {
      return KIMLIK_BELGE_TURU_MAP[Number(v)];
    }
    return "";
  };

  const unvan = clean(cariDetail?.ad) || clean(input.unvan);
  const yetkiliAdSoyad =
    clean(yetkiliDetail?.ad) ||
    clean(cariDetail?.yetkiliKisi) ||
    clean(input.yetkiliKisi) ||
    (formTipi === "gercek" ? unvan : "");

  const tcNo =
    formTipi === "gercek"
      ? clean(cariDetail?.vergiKimlikNo) || clean(input.vergiKimlikNo)
      : clean(yetkiliDetail?.vergiKimlikNo) || clean(cariDetail?.vekilKimlikNo);

  const vkn =
    clean(cariDetail?.vergiKimlikNo) || clean(input.vergiKimlikNo);

  const firmaAdi = clean(compDef?.FIRMA_ADI) || "YETKİLİ MÜESSESE";
  const tarihStr = fmtDateTr(input.tarih) || new Date().toLocaleDateString("tr-TR");

  return {
    formTipi,
    firmaAdi,
    firmaLogoUrl,
    tarihStr,
    unvan,
    amaci: dernekAmaci,
    sicilNo: clean(input.sicilNo) || clean((cariDetail as any)?.sicilNo) || clean(cariDetail?.kod),
    vergiKimlikNo: vkn,
    vergiDairesi: cariVd,
    adres: joinAddress(cariDetail?.adres || input.adres, cariIlce, cariIl),
    telefon: clean(cariDetail?.telefonNo) || clean(input.telefon),
    eposta: clean(cariDetail?.eposta) || clean(input.eposta),
    yetkiliAdSoyad,
    dogumYeri: clean(ySrc?.dogumYeri) || clean(input.dogumYeri),
    dogumTarihi: fmtDateTr(ySrc?.dogumTarihi || input.dogumTarihi),
    tcKimlikNo: tcNo,
    anneAdi: clean(ySrc?.anneAdi) || clean(input.anneAdi),
    babaAdi: clean(ySrc?.babaAdi) || clean(input.babaAdi),
    uyruk: yUyruk,
    kimlikTuru:
      clean(input.kimlikTuru) ||
      kimlikTuruFromNum(ySrc?.kimlikBelgeTuru, ySrc?.pasaportNo || input.pasaportNo),
    cinsiyet: clean(input.cinsiyet),
    meslek: cariMeslek,
    meslekUnvani: clean(input.meslekUnvani),
    calistigiKurum: clean(input.calistigiKurum),
    yetkiliAdres: joinAddress(ySrc?.adres || input.adres, yIlce, yIl),
    yetkiliTelefon: clean(ySrc?.telefonNo) || clean(input.telefon),
    yetkiliEposta: clean(ySrc?.eposta) || clean(input.eposta),
  };
}

/**
 * MASAK Müşteri Tanı Formu A4 HTML çıktısı üretir (Gerçek / Tüzel / Dernek-Vakıf-Sendika).
 */
export function buildMusteriTaniFormuHtml(
  v: MusteriTaniVerisi,
  options?: { editable?: boolean }
): string {
  const editable = Boolean(options?.editable);
  const editAttr = editable ? ` contenteditable="true" spellcheck="false"` : "";
  const logoHtml = v.firmaLogoUrl
    ? `<img src="${v.firmaLogoUrl}" alt="Logo" style="max-height:46px;max-width:140px;object-fit:contain;" />`
    : "";

  const headerHtml = `
    <div style="display:flex;align-items:center;gap:18px;margin-bottom:14px;">
      ${logoHtml}
      <div style="font-size:17px;font-weight:800;letter-spacing:0.3px;color:#000;">${escapeHtml(v.firmaAdi)}</div>
    </div>
  `;

  const nl2br = (s: string) => escapeHtml(s).replace(/\n/g, "<br/>");
  const dogumYeriTarihi = [v.dogumYeri, v.dogumTarihi].filter(Boolean).join("  /  ");
  const telEposta = [v.telefon, v.eposta].filter(Boolean).join("  /  ");
  const yetkiliTelEposta = [v.yetkiliTelefon, v.yetkiliEposta].filter(Boolean).join("  /  ");

  const row = (label: string, val: string, minH = 21) => `
    <tr>
      <td class="lbl" style="height:${minH}px;">${escapeHtml(label)}</td>
      <td class="val"${editAttr} style="height:${minH}px;">${nl2br(val)}</td>
    </tr>
  `;

  let formTitle = "";
  let bodyRows = "";
  let declarationHtml = "";
  let footerSignaturesHtml = "";
  let attachmentsHtml = "";

  if (v.formTipi === "dernek") {
    formTitle = "DERNEK-VAKIF-SENDİKA-KONFEDERASYON - SİYASİ PARTİLER İÇİN<br/>MÜŞTERİ TANI FORMU";
    bodyRows = `
      ${row("Ünvanı", v.unvan)}
      ${row("Amacı", v.amaci)}
      ${row("Sicil Numarası", v.sicilNo)}
      ${row("Vergi Kimlik Numarası", v.vergiKimlikNo)}
      ${row("Yazışma Adresi", v.adres, 34)}
      ${row("Telefon / e-Posta", telEposta || " / ")}
      <tr>
        <td colspan="2" class="sec-hdr">YETKİLİ KİŞİNİN</td>
      </tr>
      ${row("Adı Soyadı", v.yetkiliAdSoyad)}
      ${row("Doğum Yeri ve Tarihi", dogumYeriTarihi)}
      ${row("T.C.Kimlik Numarası", v.tcKimlikNo)}
      ${row("Anne Adı", v.anneAdi)}
      ${row("Baba Adı", v.babaAdi)}
      ${row("Uyruğu", v.uyruk)}
      ${row("Kimlik Belgesinin Türü", v.kimlikTuru)}
      ${row("Adresi", v.yetkiliAdres, 34)}
      ${row("Telefon / e-Posta", yetkiliTelEposta || " / ")}
      ${row("İmza", "", 28)}
    `;
    const kurulusAd = escapeHtml(v.unvan || "........................................");
    declarationHtml = `
      <p class="decl"${editAttr}>
        &nbsp;&nbsp;&nbsp;&nbsp;${kurulusAd} Kuruluşunun yapısı ve/veya imza yetkilileri ile ilgili aksi karar alınıncaya kadar yukarıdaki bilgilerin
        doğru olduğunu, aksine karar alınması durumunda ilgili değişikliğin tarafınıza derhal bildirileceğini ${kurulusAd} Kuruluşu
        adına kabul, beyan ve taahhüt ederim.
      </p>
    `;
    footerSignaturesHtml = `
      <table class="sig-tbl">
        <tr>
          <td style="width:58%;vertical-align:top;">
            <div style="font-weight:700;">Müşteri</div>
            <div${editAttr} style="min-height:18px;">${escapeHtml(v.unvan)}</div>
            <div class="dots"></div>
            <div style="font-weight:700;margin-top:6px;">Temsilcisi</div>
            <div${editAttr} style="min-height:18px;">${escapeHtml(v.yetkiliAdSoyad)}</div>
            <div class="dots"></div>
          </td>
          <td style="width:42%;vertical-align:top;text-align:center;padding-top:18px;">
            <div style="font-weight:700;">Tarih , Kaşe , İmza</div>
            <div${editAttr} style="margin-top:6px;font-size:11px;">${escapeHtml(v.tarihStr)}</div>
          </td>
        </tr>
      </table>
    `;
    attachmentsHtml = `
      <div class="ekler">
        <div style="font-weight:700;margin-bottom:3px;">EKLENECEK BELGELER</div>
        <div>1. GİB'in İlgili Birimi Tarafından Düzenlenen Belgeler</div>
        <div>2. Yetkili Kişi Kimlik Fotokopisi</div>
        <div>3. Temsile Yetkili Olduğuna Dair Belgeler</div>
      </div>
    `;
  } else if (v.formTipi === "tuzel") {
    formTitle = "TÜZEL KİŞİLER İÇİN<br/>MÜŞTERİ TANI FORMU";
    bodyRows = `
      ${row("Ticaret Ünvanı", v.unvan)}
      ${row("Ticaret Sicil Numarası", v.sicilNo)}
      ${row("Vergi Kimlik Numarası", v.vergiKimlikNo)}
      ${row("Vergi Dairesi", v.vergiDairesi)}
      ${row("Faaliyet Konusu", v.amaci || v.meslek)}
      ${row("Açık Adresi", v.adres, 34)}
      ${row("Telefon / e-Posta", telEposta || " / ")}
      <tr>
        <td colspan="2" class="sec-hdr">YETKİLİ KİŞİNİN</td>
      </tr>
      ${row("Adı Soyadı", v.yetkiliAdSoyad)}
      ${row("Doğum Yeri ve Tarihi", dogumYeriTarihi)}
      ${row("T.C.Kimlik Numarası", v.tcKimlikNo)}
      ${row("Anne Adı", v.anneAdi)}
      ${row("Baba Adı", v.babaAdi)}
      ${row("Uyruğu", v.uyruk)}
      ${row("Kimlik Belgesinin Türü", v.kimlikTuru)}
      ${row("Adresi", v.yetkiliAdres, 34)}
      ${row("Telefon / e-Posta", yetkiliTelEposta || " / ")}
      ${row("İmza", "", 28)}
    `;
    const kurulusAd = escapeHtml(v.unvan || "........................................");
    declarationHtml = `
      <p class="decl"${editAttr}>
        &nbsp;&nbsp;&nbsp;&nbsp;${kurulusAd} firmasının ortaklık yapısı ve/veya imza yetkilileri ile ilgili aksi karar alınıncaya kadar yukarıdaki
        bilgilerin doğru olduğunu, değişiklik olması halinde tarafınıza derhal bildirileceğini firma adına kabul, beyan ve taahhüt ederim.
      </p>
    `;
    footerSignaturesHtml = `
      <table class="sig-tbl">
        <tr>
          <td style="width:58%;vertical-align:top;">
            <div style="font-weight:700;">Müşteri (Firma Ünvanı)</div>
            <div${editAttr} style="min-height:18px;">${escapeHtml(v.unvan)}</div>
            <div class="dots"></div>
            <div style="font-weight:700;margin-top:6px;">Yetkili / Temsilci</div>
            <div${editAttr} style="min-height:18px;">${escapeHtml(v.yetkiliAdSoyad)}</div>
            <div class="dots"></div>
          </td>
          <td style="width:42%;vertical-align:top;text-align:center;padding-top:18px;">
            <div style="font-weight:700;">Tarih , Kaşe , İmza</div>
            <div${editAttr} style="margin-top:6px;font-size:11px;">${escapeHtml(v.tarihStr)}</div>
          </td>
        </tr>
      </table>
    `;
    attachmentsHtml = `
      <div class="ekler">
        <div style="font-weight:700;margin-bottom:3px;">EKLENECEK BELGELER</div>
        <div>1. Ticaret Sicil Gazetesi / Faaliyet Belgesi</div>
        <div>2. Vergi Levhası Fotokopisi</div>
        <div>3. İmza Sirküleri ve Yetkili Kişi Kimlik Fotokopisi</div>
      </div>
    `;
  } else {
    formTitle = "GERÇEK KİŞİLER İÇİN<br/>MÜŞTERİ TANI FORMU";
    bodyRows = `
      ${row("Adı Soyadı", v.unvan || v.yetkiliAdSoyad)}
      ${row("Doğum Yeri ve Tarihi", dogumYeriTarihi)}
      ${row("T.C.Kimlik Numarası", v.tcKimlikNo || v.vergiKimlikNo)}
      ${row("Anne Adı", v.anneAdi)}
      ${row("Baba Adı", v.babaAdi)}
      ${row("Uyruğu", v.uyruk)}
      ${row("Kimlik Belgesinin Türü", v.kimlikTuru)}
      ${row("Cinsiyeti", v.cinsiyet)}
      ${row("Mesleği / Ünvanı", [v.meslek, v.meslekUnvani].filter(Boolean).join(" / "))}
      ${row("Çalıştığı Kurum", v.calistigiKurum)}
      ${row("Adresi", v.adres, 34)}
      ${row("Telefon / e-Posta", telEposta || " / ")}
      ${row("İmza", "", 30)}
    `;
    declarationHtml = `
      <p class="decl">
        &nbsp;&nbsp;&nbsp;&nbsp;Yukarıda belirtilen kimlik, adres, iletişim ve meslek bilgilerimin doğru ve güncel olduğunu,
        herhangi bir değişiklik olması durumunda tarafınıza derhal bildireceğimi kabul, beyan ve taahhüt ederim.
      </p>
    `;
    footerSignaturesHtml = `
      <table class="sig-tbl">
        <tr>
          <td style="width:58%;vertical-align:top;">
            <div style="font-weight:700;">Müşteri Adı Soyadı</div>
            <div style="min-height:18px;">${escapeHtml(v.unvan || v.yetkiliAdSoyad)}</div>
            <div class="dots"></div>
          </td>
          <td style="width:42%;vertical-align:top;text-align:center;padding-top:10px;">
            <div style="font-weight:700;">Tarih , İmza</div>
            <div style="margin-top:6px;font-size:11px;">${escapeHtml(v.tarihStr)}</div>
          </td>
        </tr>
      </table>
    `;
    attachmentsHtml = `
      <div class="ekler">
        <div style="font-weight:700;margin-bottom:3px;">EKLENECEK BELGELER</div>
        <div>1. T.C. Kimlik Kartı / Pasaport / Sürücü Belgesi Fotokopisi</div>
        <div>2. Adres Teyit Belgesi (Gerektiğinde)</div>
      </div>
    `;
  }

  return `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <title>MASAK Müşteri Tanı Formu</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #000;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .a4-page {
      width: 210mm;
      height: 296mm;
      max-height: 296mm;
      padding: 16mm 18mm 14mm 18mm;
      margin: 0 auto;
      background: #fff;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 11px;
      color: #000;
      overflow: hidden;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    table.form-tbl {
      width: 100%;
      border-collapse: collapse;
      border: 2px solid #000;
    }
    table.form-tbl td, table.form-tbl th {
      border: 1.2px solid #000;
      padding: 3.5px 8px;
      vertical-align: middle;
    }
    .form-title {
      text-align: center;
      font-size: 13px;
      font-weight: 800;
      padding: 6px 6px !important;
      line-height: 1.35;
    }
    .sec-hdr {
      text-align: center;
      font-size: 12px;
      font-weight: 800;
      padding: 4.5px 6px !important;
    }
    .lbl {
      width: 30%;
      font-weight: 600;
      font-size: 11px;
    }
    .val {
      width: 70%;
      font-size: 11px;
      font-weight: 500;
      word-break: break-word;
    }
    [contenteditable="true"] {
      cursor: text;
      outline: none;
      transition: background-color 0.12s ease;
    }
    [contenteditable="true"]:hover {
      background-color: #f8fafc;
    }
    [contenteditable="true"]:focus {
      background-color: #eff6ff;
      box-shadow: inset 0 0 0 1px #3b82f6;
    }
    @media print {
      [contenteditable="true"] {
        background: transparent !important;
        box-shadow: none !important;
      }
    }
    .decl {
      margin: 11px 2px 12px 2px;
      font-size: 10px;
      line-height: 1.45;
      text-align: justify;
    }
    .sig-tbl {
      width: 100%;
      border-collapse: collapse;
      margin: 8px 0 14px 0;
      font-size: 10.5px;
    }
    .dots {
      border-bottom: 1px dotted #000;
      width: 82%;
      margin-top: 6px;
    }
    .ekler {
      margin: 8px 0 12px 22px;
      font-size: 10px;
      line-height: 1.48;
    }
    .footnote {
      font-size: 8.5px;
      color: #111;
      margin-top: 10px;
      line-height: 1.35;
    }
  </style>
</head>
<body>
  <div class="a4-page">
    ${headerHtml}
    <table class="form-tbl">
      <tr>
        <th colspan="2" class="form-title">${formTitle}</th>
      </tr>
      ${bodyRows}
    </table>
    ${declarationHtml}
    ${footerSignaturesHtml}
    ${attachmentsHtml}
    <div class="footnote">
      * Bu Formdaki bilgiler ve ekli belgeler; 5549 Sayılı Suç Gelirlerinin Aklanması ve Terörün Finansmanının Önlenmesine Dair Tedbirler
      Hakkında Yönetmeliğin ilgili maddeleri kapsamında talep edilmektedir.
    </div>
  </div>
</body>
</html>`;
}

/**
 * Verilen müşteri bilgileri için doğru MASAK Müşteri Tanı Formunu (Gerçek / Tüzel / Dernek)
 * belirlenen yazıcıya (A4) gönderir.
 */
export async function printMusteriTaniFormu(params: {
  input: MusteriTaniInput;
  printerId?: number | null;
  printerName?: string | null;
  copies?: number;
}): Promise<{ success: boolean; formTipi: MusteriTaniFormTipi; message?: string }> {
  const veri = await resolveMusteriTaniVerisi(params.input);
  const html = buildMusteriTaniFormuHtml(veri);

  let targetPrinterName = clean(params.printerName) || null;
  if (!targetPrinterName && params.printerId) {
    try {
      const yazicilar = await PrinterService.getYazicilar();
      const found = yazicilar.find((y) => Number(y.id) === Number(params.printerId));
      if (found) {
        targetPrinterName = clean(found.cihazAdi) || clean(found.ad) || null;
      }
    } catch {
      // ignore
    }
  }

  const res = await triggerSilentPrint({
    html,
    printerName: targetPrinterName,
    title: `MASAK Müşteri Tanı Formu (${musteriTaniFormTipiEtiket(veri.formTipi)})`,
    isPos: false,
    copies: params.copies ?? 1,
  });

  return {
    success: res.success,
    formTipi: veri.formTipi,
    message: res.message,
  };
}
