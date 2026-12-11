import React from "react";

/**
 * Metinden sadece rakamları ayıklar (isteğe bağlı maksimum uzunluk sınırı ile).
 * VKN, TCKN, Telefon, Posta Kodu, Sıra No vb. için kullanılır.
 */
export function onlyDigits(val: string | number | undefined | null, maxLength?: number): string {
  if (val === undefined || val === null) return "";
  const digits = String(val).replace(/\D/g, "");
  return maxLength ? digits.slice(0, maxLength) : digits;
}

/**
 * Sayısal ve ondalıklı değerler için sadece rakam, nokta ve virgül izin verir.
 * Miktar, tutar, kur, fiyat alanları için uygundur.
 */
export function onlyDecimal(val: string | number | undefined | null): string {
  if (val === undefined || val === null) return "";
  return String(val).replace(/[^0-9.,\-]/g, "");
}

/**
 * Değer girildikten sonra tüm binlik basamakları (yüzler, binler, milyonlar, milyarlar) nokta '.' ile ayırır.
 * Örnek: "1000000" -> "1.000.000", "500000" -> "500.000", "5000" -> "5.000"
 * Kesinlikle binlik ayracı olarak virgül koymaz; sadece kullanıcı virgül girerse kuruş/ondalık olarak korur.
 * Örnek: "5000000,50" -> "5.000.000,50"
 */
export function formatWithThousandDot(val: string | number | undefined | null): string {
  if (val === undefined || val === null || val === "") return "";
  let s: string;
  if (typeof val === "number") {
    if (isNaN(val)) return "";
    s = String(val);
    if (s.includes(".")) {
      const [intPart, decPart] = s.split(".");
      const formattedInt = intPart.replace(/\D/g, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
      const formattedDec = decPart && decPart.length === 1 ? `${decPart}0` : decPart;
      return formattedDec ? `${formattedInt},${formattedDec}` : formattedInt;
    }
    return s.replace(/\D/g, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }
  s = String(val).trim().replace(/\s/g, "");
  if (!s) return "";

  // 1. Kullanıcı virgül girmişse (ondalık ayracı: 5000000,50 -> 5.000.000,50)
  if (s.includes(",")) {
    const parts = s.split(",");
    const intDigits = parts[0].replace(/\D/g, "");
    const formattedInt = intDigits ? intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ".") : "0";
    const decPart = parts.slice(1).join("").replace(/[^0-9]/g, "");
    return parts.length > 1 ? `${formattedInt},${decPart}` : formattedInt;
  }

  // 2. Başında , olan ondalık girişler (,50 -> 0,50)
  if (s.startsWith(",")) {
    const decPart = s.slice(1).replace(/[^0-9]/g, "");
    return `0,${decPart}`;
  }

  // 3. Normal tamsayı veya nokta içeren binlik girişler:
  // Sadece rakamları al ve her 3 basamakta bir nokta (.) koy (kesinlikle virgül yapma)
  const rawDigits = s.replace(/\D/g, "");
  if (!rawDigits) return "";
  return rawDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/**
 * Miktar alanları için temizleme ve metin yönetimi.
 * Binlik basamakları (yüzler, binler, milyonlar) nokta '.' ile ayırır.
 * Örnek: "5000000" -> "5.000.000", "5000000,50" -> "5.000.000,50", "5000" -> "5.000"
 */
export function formatMiktar(val: string | number | undefined | null): string {
  return formatWithThousandDot(val);
}

/**
 * Tutar alanları için temizleme ve anlık metin yönetimi.
 * Binlik basamakları nokta '.' ile ayırır, ondalık kısmını virgül ',' ile korur.
 * Kullanıcı klavyeden veya numpad'den nokta bastığında bunu ondalık ayracı olarak virgüle dönüştürür.
 */
export function formatTutarInput(val: string | number | undefined | null): string {
  if (val === undefined || val === null || val === "") return "";
  let s = String(val).trim().replace(/\s/g, "");
  if (!s) return "";

  // Eğer kullanıcı sonda nokta basmışsa ondalık virgülü olarak değerlendir (örn: "15000." -> "15000,")
  if (s.endsWith(".")) {
    s = s.slice(0, -1) + ",";
  } else if (!s.includes(",")) {
    // Sadece nokta içeren durumlarda (örn: numpadden veya yapıştırma "1500.5" veya "1500.50"):
    const parts = s.split(".");
    // Eğer 1 nokta varsa ve noktadan sonraki basamak sayısı 1 veya 2 ise bu ondalıktır (3 basamak ise binlik ayracıdır)
    if (parts.length === 2 && parts[1].length <= 2) {
      s = `${parts[0]},${parts[1]}`;
    }
  }

  return formatWithThousandDot(s);
}

/**
 * Sayı veya string tutar değerini standart Türkçe para formatına çevirir (örn: 15000 -> "15.000,00").
 */
export function formatTutar(val: string | number | undefined | null, decimals: number = 2): string {
  if (val === undefined || val === null || val === "") return "";
  const num = parseDecimal(val);
  if (isNaN(num) || num === 0) {
    if (typeof val === "number" && val === 0) return "0," + "0".repeat(decimals);
    if (typeof val === "string" && (val.trim() === "0" || val.trim() === "0,00")) return "0," + "0".repeat(decimals);
    return "";
  }
  return num.toLocaleString("tr-TR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * Döviz ve altın kurlarını doğru ondalıklı sayıya çevirir.
 * Kurlar binlik ayracı içermez; nokta ve virgül her zaman ondalık ayracı olarak kabul edilir.
 * 24.545 -> 24.545, 34,50 -> 34.50, 1.0850 -> 1.085
 */
export function parseKur(val: any): number {
  if (val === null || val === undefined || val === "") return 0;
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  const str = String(val).trim().replace(/\s/g, "").replace(",", ".");
  const num = parseFloat(str);
  return isNaN(num) ? 0 : num;
}

/**
 * Binlik basamaklı ve/veya virgüllü metinleri doğru sayıya çevirir.
 * 1.000.000 -> 1000000, 5.000 -> 5000, 4.800 -> 4800, 5000 -> 5000, 2454.5 -> 2454.5, 2454,5 -> 2454.5
 */
export function parseDecimal(val: any): number {
  if (val === null || val === undefined || val === "") return 0;
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  const str = String(val).trim().replace(/\s/g, "");
  if (!str) return 0;

  // 1. Hem nokta hem virgül içeriyorsa
  if (str.includes(",") && str.includes(".")) {
    const lastComma = str.lastIndexOf(",");
    const lastDot = str.lastIndexOf(".");
    if (lastComma > lastDot) {
      // Türkçe: "500.000,50" veya "2.454,50" -> noktalar binlik, virgül ondalık
      const clean = str.replace(/\./g, "").replace(",", ".");
      const num = parseFloat(clean);
      return isNaN(num) ? 0 : num;
    } else {
      // İngilizce: "500,000.50" veya "2,454.50" -> virgüller binlik, nokta ondalık
      const clean = str.replace(/,/g, "");
      const num = parseFloat(clean);
      return isNaN(num) ? 0 : num;
    }
  }

  // 2. Sadece virgül içeriyorsa
  if (str.includes(",")) {
    const parts = str.split(",");
    if (parts.length > 2) {
      // Çoklu virgül ("1,000,000") -> binlik
      const clean = str.replace(/,/g, "");
      const num = parseFloat(clean);
      return isNaN(num) ? 0 : num;
    }
    // Tek virgül ("2454,5", "34,50", "0,25", "4800,00") -> ondalık
    const clean = str.replace(",", ".");
    const num = parseFloat(clean);
    return isNaN(num) ? 0 : num;
  }

  // 3. Sadece nokta içeriyorsa
  if (str.includes(".")) {
    const dotParts = str.split(".");
    // Birden fazla nokta varsa ("1.000.000" veya "23.000.000") kesinlikle binlik ayracıdır
    if (dotParts.length > 2) {
      const clean = str.replace(/\./g, "");
      const num = parseFloat(clean);
      return isNaN(num) ? 0 : num;
    }
    // Tek nokta: Binlik formatı ise (örn: "1.000", "1.111", "5.000", "50.000", "500.000" - noktadan sonra tam 3 basamak var ve başı 0 değil) binlik ayracıdır.
    if (dotParts[0].length >= 1 && dotParts[0].length <= 3 && dotParts[0] !== "0" && dotParts[1].length === 3) {
      const clean = str.replace(/\./g, "");
      const num = parseFloat(clean);
      return isNaN(num) ? 0 : num;
    }
    // Aksi halde JS ondalık formatıdır (örn: "2454.5", "34.50", "0.25", "1234.56", "0.5")
    const num = parseFloat(str);
    return isNaN(num) ? 0 : num;
  }

  const num = parseFloat(str);
  return isNaN(num) ? 0 : num;
}

/**
 * Başında nokta veya virgül olan ondalık sayıların başına 0 ekler (,35 -> 0,35)
 */
export function normalizeDecimalInput(val: string | number | undefined | null): string {
  if (val === undefined || val === null) return "";
  const str = String(val).trim();
  if (str.startsWith(",") || str.startsWith(".")) {
    return "0" + str;
  }
  return str;
}

export const isDittoKey = (e: KeyboardEvent | React.KeyboardEvent): boolean => {
  const k = e.key;
  if (
    k === '"' ||
    k === '“' ||
    k === '”' ||
    k === '„' ||
    k === '«' ||
    k === '»' ||
    k === 'é' ||
    k === 'É' ||
    k === '`' ||
    k === '´' ||
    k === '§'
  ) {
    return true;
  }
  const code = (e as any).code;
  if (code === "Backquote") return true;
  if (code === "Digit2" && e.shiftKey) return true;
  const kc = (e as any).keyCode;
  if ((kc === 222 || kc === 192) && !e.ctrlKey && !e.altKey && !e.metaKey) {
    return true;
  }
  return false;
};

/**
 * onKeyDown olayında harf girilmesini doğrudan engeller.
 * Sadece rakam, Backspace, Tab, Delete, Arrow, Enter ve Ctrl/Cmd kombinasyonlarına izin verir.
 */
export function blockNonNumericKeys(
  e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
  allowDecimal: boolean = false
) {
  if (isDittoKey(e)) return;

  const allowedControlKeys = [
    "Backspace",
    "Tab",
    "Enter",
    "Escape",
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "Delete",
    "Home",
    "End",
    "PageUp",
    "PageDown",
    "F1",
    "F2",
    "F3",
    "F4",
    "F5",
    "F6",
    "F7",
    "F8",
    "F9",
    "F10",
    "F11",
    "F12",
  ];

  if (allowedControlKeys.includes(e.key)) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  if (allowDecimal && (e.key === "." || e.key === "," || e.key === "-")) {
    return;
  }

  if (!/^[0-9]$/.test(e.key)) {
    e.preventDefault();
  }
}

/**
 * Global input & keydown interceptor.
 * Intercepts any inputs that are designated as numeric (type="number", inputMode="numeric"|"decimal", data-numeric, data-decimal)
 * to strictly prevent any letter or invalid character from being typed or pasted.
 */
export function initGlobalNumericInputInterceptor() {
  if (typeof window === "undefined" || (window as any).__numericInterceptorInitialized) {
    return;
  }
  (window as any).__numericInterceptorInitialized = true;

  const isNumericTarget = (el: HTMLElement | null): { isNumeric: boolean; allowDecimal: boolean } => {
    if (!el || !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
      return { isNumeric: false, allowDecimal: false };
    }

    const type = el.getAttribute("type")?.toLowerCase();
    const inputMode = el.getAttribute("inputmode")?.toLowerCase();
    const isDecimalAttr = el.getAttribute("data-decimal") === "true";
    const isNumericAttr = el.getAttribute("data-numeric") === "true";
    const className = el.className || "";

    const isClassNumeric =
      className.includes("banknot-amount-input") ||
      className.includes("numeric-only") ||
      className.includes("decimal-only");

    if (type === "number" || inputMode === "decimal" || isDecimalAttr || className.includes("decimal-only")) {
      return { isNumeric: true, allowDecimal: true };
    }

    if (inputMode === "numeric" || isNumericAttr || isClassNumeric) {
      return { isNumeric: true, allowDecimal: false };
    }

    return { isNumeric: false, allowDecimal: false };
  };

  const isVezneFisPage = (): boolean => {
    if (typeof window === "undefined") return false;
    const p = (window.location.pathname || "").toLowerCase();
    return (
      p.includes("/vezne/sarraf-fisi") ||
      p.includes("/vezne/genel-sarraf-fisi") ||
      p.includes("/vezne/doviz-fisi") ||
      p.includes("/vezne/doviz-fis") ||
      p.includes("/vezne/perakende") ||
      p.includes("/perakende/perakende-fisi") ||
      p.includes("/perakende/satis")
    );
  };

  const appendTripleZeroToNumericInput = (input: HTMLInputElement | HTMLTextAreaElement) => {
    if (input.readOnly || input.disabled) return;

    const currentVal = input.value ?? "";
    let start: number | null = null;
    let end: number | null = null;
    try {
      start = input.selectionStart;
      end = input.selectionEnd;
    } catch {
      start = null;
      end = null;
    }

    let newVal: string;
    let newCursorPos: number;

    if (start === null || end === null) {
      newVal = (currentVal.trim() === "0" ? "" : currentVal) + "000";
      newCursorPos = newVal.length;
    } else if (start === 0 && end === currentVal.length && currentVal.trim().length > 0) {
      newVal = currentVal.trim() === "0" ? "000" : currentVal + "000";
      newCursorPos = newVal.length;
    } else {
      newVal = currentVal.slice(0, start) + "000" + currentVal.slice(end);
      newCursorPos = start + 3;
    }

    const proto =
      input instanceof HTMLTextAreaElement
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    const tracker = (input as any)._valueTracker;
    if (tracker) {
      tracker.setValue(currentVal);
    }
    if (setter) {
      setter.call(input, newVal);
    } else {
      input.value = newVal;
    }

    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));

    try {
      if (!(input instanceof HTMLInputElement && input.type === "number")) {
        input.setSelectionRange(newCursorPos, newCursorPos);
      }
    } catch {
      // selection not supported on some input types
    }
  };

  // 1. Keydown listener (Capture phase for early prevention)
  window.addEventListener(
    "keydown",
    (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isSpaceKey = (e.key === " " || e.code === "Space") && !e.ctrlKey && !e.metaKey && !e.altKey;
      const { isNumeric, allowDecimal } = isNumericTarget(target);

      if (!isNumeric) {
        if (isSpaceKey && isVezneFisPage()) {
          if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
            if (target.readOnly || target.disabled) {
              e.preventDefault();
            }
          } else if (
            !(target instanceof HTMLSelectElement) &&
            !(target instanceof HTMLButtonElement) &&
            !target?.isContentEditable
          ) {
            e.preventDefault();
          }
        }
        return;
      }

      if (isSpaceKey) {
        e.preventDefault();
        e.stopPropagation();
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
          appendTripleZeroToNumericInput(target);
        }
        return;
      }

      // Allow ditto key in tables without blocking
      if (isDittoKey(e)) return;

      const allowedControlKeys = [
        "Backspace",
        "Tab",
        "Enter",
        "Escape",
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        "Delete",
        "Home",
        "End",
        "PageUp",
        "PageDown",
        "F1",
        "F2",
        "F3",
        "F4",
        "F5",
        "F6",
        "F7",
        "F8",
        "F9",
        "F10",
        "F11",
        "F12",
      ];

      if (allowedControlKeys.includes(e.key)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (allowDecimal && (e.key === "." || e.key === "," || e.key === "-")) {
        return;
      }

      if (!/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true
  );

  // 2. Paste listener
  window.addEventListener(
    "paste",
    (e: ClipboardEvent) => {
      const target = e.target as HTMLElement;
      const { isNumeric, allowDecimal } = isNumericTarget(target);
      if (!isNumeric) return;

      const pastedText = e.clipboardData?.getData("text") || "";
      if (!pastedText) return;

      const cleanText = allowDecimal ? onlyDecimal(pastedText) : onlyDigits(pastedText);
      if (cleanText !== pastedText) {
        e.preventDefault();
        const input = target as HTMLInputElement;
        const start = input.selectionStart || 0;
        const end = input.selectionEnd || 0;
        const currentVal = input.value || "";
        const newVal = currentVal.substring(0, start) + cleanText + currentVal.substring(end);
        input.value = allowDecimal ? onlyDecimal(newVal) : onlyDigits(newVal);
        input.setSelectionRange(start + cleanText.length, start + cleanText.length);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
    },
    true
  );

  // 3. Blur listener (e.g. ,35 or .35 becomes 0,35 or 0.35 when leaving the field)
  window.addEventListener(
    "blur",
    (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      if (!target || !(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
        return;
      }
      const { isNumeric, allowDecimal } = isNumericTarget(target);
      if (!isNumeric || !allowDecimal) return;

      const val = target.value;
      if (!val) return;

      const trimmed = val.trim();
      if (trimmed.startsWith(",") || trimmed.startsWith(".")) {
        const newVal = "0" + trimmed;
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        const tracker = (target as any)._valueTracker;
        if (tracker) tracker.setValue("");
        if (setter) setter.call(target, newVal);
        else target.value = newVal;

        target.dispatchEvent(new Event("input", { bubbles: true }));
        target.dispatchEvent(new Event("change", { bubbles: true }));
      }
    },
    true
  );
}

export const MAX_HESAP_KURU = 999_999_999;

/**
 * Tutar / Miktar bölümünden Kur hesaplar.
 * - Tutar pozitif fakat kur basamağında 0'a yuvarlanacak kadar küçükse (ör. 1 / 100.000 = 0.00001 -> 4 basamakta 0)
 *   hesaplanabilecek en küçük pozitif kura (10^-kurBasamak, ör. 0.0001) yuvarlar (clamped: "min").
 * - Tutar aşırı büyükse MAX_HESAP_KURU'ya yuvarlar (clamped: "max").
 * - Normal aralıkta en yakın kurBasamak ondalığa yuvarlar (clamped: null).
 */
export function hesaplaKurTutardan(
  tutarNum: number,
  divisor: number,
  kurBasamak: number = 4
): { kur: number; clamped: "min" | "max" | null } {
  const decimals = Math.max(0, Math.min(8, Math.floor(kurBasamak)));
  const minRate = decimals > 0 ? Number((1 / Math.pow(10, decimals)).toFixed(decimals)) : 1;
  if (!Number.isFinite(tutarNum) || tutarNum <= 0 || !Number.isFinite(divisor) || divisor <= 0) {
    return { kur: 0, clamped: null };
  }
  const raw = tutarNum / divisor;
  if (!Number.isFinite(raw) || raw > MAX_HESAP_KURU) {
    return { kur: MAX_HESAP_KURU, clamped: "max" };
  }
  const rounded = parseFloat(raw.toFixed(decimals));
  if (rounded < minRate) {
    return { kur: minRate, clamped: "min" };
  }
  return { kur: rounded, clamped: null };
}

export interface TutarDegisimSonucu {
  miktar: number;
  kur: number;
  degisenAlan: "miktar" | "kur" | "none";
  clamped: "min" | "max" | null;
}

/**
 * Tutar değiştiğinde önce Kur'u sabit tutup Miktar'ı günceller (Miktar = Tutar / Kur).
 * Hesaplanan Miktar 1'in altına düşecekse Miktar 1'e sabitlenir ve bundan sonra Kur güncellenir (Kur = Tutar / 1).
 * Kur 0 veya geçersizse mevcut Miktar (yoksa 1) üzerinden Kur hesaplanır.
 */
export function hesaplaMiktarVeKurTutardan(
  tutarNum: number,
  mevcutMiktar: number,
  mevcutKur: number,
  miktarBasamak: number = 2,
  kurBasamak: number = 4
): TutarDegisimSonucu {
  if (!Number.isFinite(tutarNum) || tutarNum <= 0) {
    return {
      miktar: Number.isFinite(mevcutMiktar) && mevcutMiktar > 0 ? mevcutMiktar : 0,
      kur: Number.isFinite(mevcutKur) && mevcutKur > 0 ? mevcutKur : 0,
      degisenAlan: "none",
      clamped: null,
    };
  }

  const mDec = Math.max(0, Math.min(6, Math.floor(miktarBasamak)));

  if (Number.isFinite(mevcutKur) && mevcutKur > 0) {
    const rawMiktar = tutarNum / mevcutKur;
    if (Number.isFinite(rawMiktar) && rawMiktar >= 1) {
      const clampedMaxMiktar = rawMiktar > MAX_HESAP_KURU ? MAX_HESAP_KURU : rawMiktar;
      const roundedMiktar = parseFloat(clampedMaxMiktar.toFixed(mDec));
      return {
        miktar: Math.max(1, roundedMiktar),
        kur: mevcutKur,
        degisenAlan: "miktar",
        clamped: rawMiktar > MAX_HESAP_KURU ? "max" : null,
      };
    }
    // Miktar 1'in altına düşeceği için miktar 1'e sabitlenir, kur değişir
    const { kur: nextKur, clamped } = hesaplaKurTutardan(tutarNum, 1, kurBasamak);
    return {
      miktar: 1,
      kur: nextKur,
      degisenAlan: "kur",
      clamped,
    };
  }

  // Kur 0 veya tanımsızsa mevcut miktar (yoksa 1) ile kur hesapla
  const effMiktar = Number.isFinite(mevcutMiktar) && mevcutMiktar > 0 ? mevcutMiktar : 1;
  const { kur: nextKur, clamped } = hesaplaKurTutardan(tutarNum, effMiktar, kurBasamak);
  return {
    miktar: effMiktar,
    kur: nextKur,
    degisenAlan: "kur",
    clamped,
  };
}

/**
 * Binlik nokta (.) eklenip çıkarıldığında imlecin (caret) kullanıcının tıklayıp düzenlediği yerde kalmasını sağlar.
 * rawBeforeCursor içindeki anlamlı karakter sayısını (rakamlar + ondalık virgül) sayar ve formatted içinde aynı noktayı döner.
 */
export function findFormattedCursorPos(rawBeforeCursor: string, formatted: string): number {
  const sigBefore = rawBeforeCursor.replace(/[^0-9,]/g, "").length;
  if (sigBefore === 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (/[0-9,]/.test(formatted[i])) {
      seen++;
      if (seen === sigBefore) {
        return i + 1;
      }
    }
  }
  return formatted.length;
}
