/**
 * Eski Tip RS-232 Seri Port LED Döviz Panosu Protokol Derleyici, Görsel Oluşturucu ve Arka Plan Göndericisi
 *
 * Desteklenen klasik pano protokol komutları:
 *   :lz<ms>                            → Paket/satır arası gecikme (ms), ör. :lz<15>
 *   :kv / :ky                          → Kuruş Var / Kuruş Yok
 *   :nv / :ny                          → Nokta Var / Nokta Yok
 *   :kr<n>                             → Kuruş (ondalık) hane sayısı, ör. :kr<3>, :kr<4>
 *   :m#com1,9600,8,none,0,none#        → Seri port ayarları (port,baud,dataBits,parity,stopBits,flow)
 *   :d#USD,EUR,CHF,GBP,...#            → Sabit LED pano döviz sırası (yoksa pano satır sırası kullanılır)
 *   :tk<N> ... :ts                     → 1..N arası satır döngüsü
 *   :p#<ascii>#                        → Ham ASCII bayt gönder (ör. :p#13# CR, :p#11# VT, :p#10# LF)
 *   :sn<W>                             → Sıra no (01, 02, ... W hane)
 *   :KA<W>                             → Alış kuru (W karakter genişlik)
 *   :KS<W>                             → Satış kuru (W karakter genişlik)
 *   :KD<W>                             → Döviz kodu (W karakter genişlik)
 *   :T#metin#                          → Sabit ASCII metin
 *   :TRH / :SAAT                       → Tarih (DDMMYY) / Saat (HHMM)
 *   :bs                                → Blok sonu / flush
 *
 * Gönderim yolları:
 *   - webserial : Chrome / Edge Web Serial API (navigator.serial)
 *   - ajan      : Yerel Yazdırma Ajanı (http://127.0.0.1:9100/pano-seri)
 */

import { PanoSatiriModel, PanoService } from "./panoService";

export interface SeriPortAyar {
  port: string;
  baudRate: number;
  dataBits: 7 | 8;
  parity: "none" | "even" | "odd";
  stopBits: 1 | 2;
  flowControl: "none" | "hardware";
  delayMs: number;
  kurusVar: boolean;
  noktaVar: boolean;
  kurusHane: number;
  dovizSirasi: string[];
  satirSayisi: number;
  ciftPaket: boolean;
}

export interface DerlenmisSatirOnizleme {
  siraNo: number;
  kod: string;
  alis: string;
  satis: string;
  ascii: string;
  hex: string;
}

export interface DerlenmisPanoPaketi {
  ayar: SeriPortAyar;
  bytes: Uint8Array;
  satirlar: DerlenmisSatirOnizleme[];
  toplamBayt: number;
  hexTam: string;
  asciiTam: string;
}

export interface HazirSeriPortSablonu {
  id: string;
  ad: string;
  kisaAd: string;
  aciklama: string;
  gorselTip: "dikey-8" | "dikey-12" | "dikey-13" | "yatay-12" | "dikey-6";
  satirSayisi: number;
  ondalik: number;
  ciftPaket: boolean;
  ornekKodlar: string[];
  sablon: string;
}

export const HAZIR_SERI_PORT_SABLONLARI: HazirSeriPortSablonu[] = [
  {
    id: "dikey-8-satir-change",
    ad: "8 Satır Dikey LED Change Panosu",
    kisaAd: "Dikey 8 Satır (4 Ondalık)",
    aciklama: "Üstte CHANGE yazısı, alt alta 8 sabit kur (USD, EUR, GBP, CHF, CAD, AUD, JPY, SAR)",
    gorselTip: "dikey-8",
    satirSayisi: 8,
    ondalik: 4,
    ciftPaket: false,
    ornekKodlar: ["USD", "EUR", "GBP", "CHF", "CAD", "AUD", "JPY", "SAR"],
    sablon: `:lz<15>:kv:nv:kr<4>
:m#com1,9600,8,none,0,none#
:d#USD,EUR,GBP,CHF,CAD,AUD,JPY,SAR#:bs
:tk<8>
  :p#13#:p#11#:sn<2>:KA<7>:KS<7>:p#10#
:ts
:bs`,
  },
  {
    id: "yatay-12-satir-exchange",
    ad: "12 Satır Yatay Exchange LED Panosu",
    kisaAd: "Yatay 12 Satır (USD/EUR Büyük)",
    aciklama: "Üstte büyük USD & EUR alış/satış, altta 10 kur tek/çift sütunlu yatay duvar panosu",
    gorselTip: "yatay-12",
    satirSayisi: 12,
    ondalik: 4,
    ciftPaket: false,
    ornekKodlar: ["USD", "EUR", "GBP", "CHF", "CAD", "AUD", "JPY", "SAR", "DKK", "SEK", "NOK", "RUB"],
    sablon: `:lz<15>:kv:nv:kr<4>
:m#com1,9600,8,none,0,none#
:d#USD,EUR,GBP,CHF,CAD,AUD,JPY,SAR,DKK,SEK,NOK,RUB#:bs
:tk<12>
  :p#13#:p#11#:sn<2>:KA<7>:KS<7>:p#10#
:ts
:bs`,
  },
  {
    id: "klasik-12-tek-paket",
    ad: "12 Satır Klasik Tek Paket (4 Ondalık)",
    kisaAd: "Klasik 12 Satır (Pano Sırası)",
    aciklama: "Sabit liste yerine yukarıdaki pano satır sırasına göre 12 satır gönderir (:kv:nv:kr<4>)",
    gorselTip: "dikey-12",
    satirSayisi: 12,
    ondalik: 4,
    ciftPaket: false,
    ornekKodlar: ["USD", "EUR", "GBP", "CHF", "CAD", "AUD", "DKK", "SEK", "NOK", "JPY", "SAR", "RUB"],
    sablon: `:lz<15>:kv:nv:kr<4>
:m#com1,9600,8,none,0,none#
:tk<12>
  :p#13#:p#11#:sn<2>:KA<7>:KS<7>:p#10#
:ts
:bs`,
  },
  {
    id: "klasik-13-cift-paket",
    ad: "13 Satır Klasik Çift Paket (3 Ondalık + Altın)",
    kisaAd: "Klasik 13 Satır (Çift Paket)",
    aciklama: "Döviz + Has/Çeyrek/Ata kodlu eski tip tabelalar için her satırı çift paket gönderir (:kr<3>)",
    gorselTip: "dikey-13",
    satirSayisi: 13,
    ondalik: 3,
    ciftPaket: true,
    ornekKodlar: ["USD", "EUR", "CHF", "GBP", "DKK", "SEK", "NOK", "JPY", "SAR", "AUD", "CAD", "RUB", "HH"],
    sablon: `:lz<15>:kv:kr<3>
:m#com1,9600,8,none,0,none#
:d#USD,EUR,CHF,GBP,DKK,SEK,NOK,JPY,SAR,AUD,CAD,RUB,HH,CH,A2,A5,B,21#:bs
:tk<13>
  :p#13#:p#11#:sn<2>:KA<7>:KS<7>:p#10#
  :p#13#:p#11#:sn<2>:KA<7>:KS<7>:p#10#
:ts
:bs`,
  },
  {
    id: "dikey-6-satir-kompakt",
    ad: "6 Satır Kompakt Vitrin LED Panosu",
    kisaAd: "Kompakt 6 Satır (4 Ondalık)",
    aciklama: "Küçük vitrin LED panoları için 6 temel döviz (USD, EUR, GBP, CHF, SAR, RUB)",
    gorselTip: "dikey-6",
    satirSayisi: 6,
    ondalik: 4,
    ciftPaket: false,
    ornekKodlar: ["USD", "EUR", "GBP", "CHF", "SAR", "RUB"],
    sablon: `:lz<15>:kv:nv:kr<4>
:m#com1,9600,8,none,0,none#
:d#USD,EUR,GBP,CHF,SAR,RUB#:bs
:tk<6>
  :p#13#:p#11#:sn<2>:KA<7>:KS<7>:p#10#
:ts
:bs`,
  },
];

const AJAN_PANO_SERI_URL = "http://127.0.0.1:9100/pano-seri";
const PORT_KIMLIK_STORAGE_KEY = "likya_pano_seri_port_id";

export const webSerialDestekliMi = (): boolean =>
  typeof navigator !== "undefined" &&
  !!(navigator as any).serial &&
  (typeof window === "undefined" || window.isSecureContext !== false);

/**
 * Görsel ayarlardan (COM port, baud, satır sayısı, ondalık, çift paket, satır sırası)
 * standart LED pano protokol şablon metnini üretir.
 */
export function panoSeriSablonOlustur(ayar: Partial<SeriPortAyar>): string {
  const delayMs = ayar.delayMs ?? 15;
  const kurusVar = ayar.kurusVar ?? true;
  const noktaVar = ayar.noktaVar ?? true;
  const kurusHane = ayar.kurusHane ?? 4;
  const port = (ayar.port || "COM1").toLowerCase();
  const baudRate = ayar.baudRate ?? 9600;
  const dataBits = ayar.dataBits ?? 8;
  const parity = ayar.parity ?? "none";
  const stopBitCode = ayar.stopBits === 2 ? 2 : 0;
  const flowControl = ayar.flowControl ?? "none";
  const satirSayisi = Math.max(1, Math.min(32, ayar.satirSayisi ?? (ayar.dovizSirasi?.length || 8)));
  const ciftPaket = Boolean(ayar.ciftPaket);
  const dovizSirasi = (ayar.dovizSirasi || []).map((c) => c.trim().toUpperCase()).filter(Boolean);

  const headerLine = `:lz<${delayMs}>${kurusVar ? ":kv" : ":ky"}${noktaVar ? ":nv" : ""}:kr<${kurusHane}>`;
  const portLine = `:m#${port},${baudRate},${dataBits},${parity},${stopBitCode},${flowControl}#`;
  const currencyLine = dovizSirasi.length > 0 ? `:d#${dovizSirasi.join(",")}#:bs` : "";
  const rowPacket = "  :p#13#:p#11#:sn<2>:KA<7>:KS<7>:p#10#";
  const bodyLines = ciftPaket ? `${rowPacket}\n${rowPacket}` : rowPacket;

  return [
    headerLine,
    portLine,
    ...(currencyLine ? [currencyLine] : []),
    `:tk<${satirSayisi}>`,
    bodyLines,
    ":ts",
    ":bs",
  ].join("\n");
}

function formatRateForLed(
  val: number | null | undefined,
  width: number,
  kurusVar: boolean,
  kurusHane: number,
  noktaVar: boolean
): string {
  const w = Math.max(1, width);
  const num = val !== null && val !== undefined && Number.isFinite(Number(val)) ? Number(val) : 0;
  let str = kurusVar ? num.toFixed(Math.max(0, kurusHane)) : Math.round(num).toString();
  if (!noktaVar) {
    str = str.replace(/\./g, "");
  }
  if (str.length > w) {
    str = str.slice(0, w);
  }
  return str.padStart(w, " ");
}

function bytesToAsciiPreview(bytes: number[]): string {
  return bytes
    .map((b) => {
      if (b === 13) return "<CR>";
      if (b === 10) return "<LF>";
      if (b === 11) return "<VT>";
      if (b === 2) return "<STX>";
      if (b === 3) return "<ETX>";
      if (b >= 32 && b <= 126) return String.fromCharCode(b);
      return `<0x${b.toString(16).toUpperCase().padStart(2, "0")}>`;
    })
    .join("");
}

function bytesToHex(bytes: number[] | Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).toUpperCase().padStart(2, "0"))
    .join(" ");
}

function pushAsciiString(target: number[], text: string): void {
  for (let i = 0; i < text.length; i++) {
    target.push(text.charCodeAt(i) & 0xff);
  }
}

/**
 * Protokol şablonunu ve canlı kur satırlarını ham RS-232 bayt dizisine derler.
 */
export function panoSeriProtokolDerle(
  sablon: string,
  satirlar: PanoSatiriModel[]
): DerlenmisPanoPaketi {
  const src = String(sablon || "");

  const ayar: SeriPortAyar = {
    port: "COM1",
    baudRate: 9600,
    dataBits: 8,
    parity: "none",
    stopBits: 1,
    flowControl: "none",
    delayMs: 15,
    kurusVar: true,
    noktaVar: true,
    kurusHane: 4,
    dovizSirasi: [],
    satirSayisi: 8,
    ciftPaket: false,
  };

  const lzMatch = src.match(/:lz<(\d+)>/i);
  if (lzMatch) ayar.delayMs = Math.max(0, Math.min(2000, Number(lzMatch[1]) || 0));

  if (/:ky\b/i.test(src)) ayar.kurusVar = false;
  if (/:kv\b/i.test(src)) ayar.kurusVar = true;

  // Klasik pano protokolünde :nv (Nokta Var) açıkça yazılır; yazılmamışsa (ör. :lz<15>:kv:kr<3>) nokta gönderilmez
  if (/:nv\b/i.test(src)) {
    ayar.noktaVar = true;
  } else if (/:ny\b/i.test(src) || /:kv\b/i.test(src)) {
    ayar.noktaVar = false;
  }

  const krMatch = src.match(/:kr<(\d+)>/i);
  if (krMatch) ayar.kurusHane = Math.max(0, Math.min(6, Number(krMatch[1]) || 0));

  const mMatch = src.match(/:m#([^#]+)#/i);
  if (mMatch) {
    const parts = mMatch[1].split(",").map((s) => s.trim());
    if (parts[0]) ayar.port = parts[0].toUpperCase();
    const baud = Number(parts[1]);
    if (Number.isFinite(baud) && baud > 0) ayar.baudRate = baud;
    const db = Number(parts[2]);
    if (db === 7 || db === 8) ayar.dataBits = db;
    const par = (parts[3] || "none").toLowerCase();
    if (par === "even" || par === "odd" || par === "none") ayar.parity = par;
    const sb = Number(parts[4]);
    ayar.stopBits = sb === 2 ? 2 : 1;
    const fc = (parts[5] || "none").toLowerCase();
    ayar.flowControl = fc === "hardware" || fc === "rtscts" ? "hardware" : "none";
  }

  const dMatch = src.match(/:d#([^#]+)#/i);
  if (dMatch) {
    ayar.dovizSirasi = dMatch[1]
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
  }

  const visibleRows = (satirlar || [])
    .filter((s) => s.gorunur !== false)
    .sort((a, b) => (a.siraNo ?? 0) - (b.siraNo ?? 0));

  const byCode = new Map<string, PanoSatiriModel>();
  for (const r of satirlar || []) {
    const k = String(r.kod || "").trim().toUpperCase();
    if (k && !byCode.has(k)) byCode.set(k, r);
  }

  const getRowForSlot = (slotIndex0: number): { kod: string; alis: number | null; satis: number | null } => {
    if (ayar.dovizSirasi.length > 0) {
      const code = ayar.dovizSirasi[slotIndex0] || "";
      const found = code ? byCode.get(code) : undefined;
      return {
        kod: code || `S${slotIndex0 + 1}`,
        alis: found?.dovizAlis ?? 0,
        satis: found?.dovizSatis ?? 0,
      };
    }
    const found = visibleRows[slotIndex0];
    return {
      kod: found ? String(found.kod || found.gorunecekAd || "").trim().toUpperCase() : `S${slotIndex0 + 1}`,
      alis: found?.dovizAlis ?? 0,
      satis: found?.dovizSatis ?? 0,
    };
  };

  const allBytes: number[] = [];
  const satirOnizleme: DerlenmisSatirOnizleme[] = [];

  const now = new Date();
  const dd = String(now.getDate()).padStart(2, "0");
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const yy = String(now.getFullYear()).slice(-2);
  const hh = String(now.getHours()).padStart(2, "0");
  const mi = String(now.getMinutes()).padStart(2, "0");

  const evalBodyForRow = (
    body: string,
    slotIndex1: number,
    row: { kod: string; alis: number | null; satis: number | null }
  ): number[] => {
    const out: number[] = [];
    const tokenRe = /:p#(\d+)#|:sn<(\d+)>|:KA<(\d+)>|:KS<(\d+)>|:KD<(\d+)>|:T#([^#]*)#|:TRH|:SAAT/gi;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(body)) !== null) {
      const full = m[0];
      if (m[1] !== undefined) {
        out.push(Number(m[1]) & 0xff);
      } else if (m[2] !== undefined) {
        const w = Math.max(1, Number(m[2]) || 2);
        pushAsciiString(out, String(slotIndex1).padStart(w, "0").slice(-w));
      } else if (m[3] !== undefined) {
        const w = Math.max(1, Number(m[3]) || 7);
        const s = formatRateForLed(row.alis, w, ayar.kurusVar, ayar.kurusHane, ayar.noktaVar);
        pushAsciiString(out, s);
      } else if (m[4] !== undefined) {
        const w = Math.max(1, Number(m[4]) || 7);
        const s = formatRateForLed(row.satis, w, ayar.kurusVar, ayar.kurusHane, ayar.noktaVar);
        pushAsciiString(out, s);
      } else if (m[5] !== undefined) {
        const w = Math.max(1, Number(m[5]) || 3);
        pushAsciiString(out, row.kod.padEnd(w, " ").slice(0, w));
      } else if (m[6] !== undefined) {
        pushAsciiString(out, m[6]);
      } else if (/^:TRH$/i.test(full)) {
        pushAsciiString(out, `${dd}${mm}${yy}`);
      } else if (/^:SAAT$/i.test(full)) {
        pushAsciiString(out, `${hh}${mi}`);
      }
    }
    return out;
  };

  const tkBlockRe = /:tk<(\d+)>([\s\S]*?):ts/gi;
  let blockMatch: RegExpExecArray | null;
  let foundAnyBlock = false;
  while ((blockMatch = tkBlockRe.exec(src)) !== null) {
    foundAnyBlock = true;
    const count = Math.max(0, Math.min(99, Number(blockMatch[1]) || 0));
    const body = blockMatch[2] || "";
    ayar.satirSayisi = count;
    const snOccurrences = (body.match(/:sn<\d+>/gi) || []).length;
    ayar.ciftPaket = snOccurrences >= 2;
    for (let i = 1; i <= count; i++) {
      const row = getRowForSlot(i - 1);
      const rowBytes = evalBodyForRow(body, i, row);
      for (const b of rowBytes) allBytes.push(b);
      satirOnizleme.push({
        siraNo: i,
        kod: row.kod,
        alis: formatRateForLed(row.alis, 7, ayar.kurusVar, ayar.kurusHane, ayar.noktaVar).trim(),
        satis: formatRateForLed(row.satis, 7, ayar.kurusVar, ayar.kurusHane, ayar.noktaVar).trim(),
        ascii: bytesToAsciiPreview(rowBytes),
        hex: bytesToHex(rowBytes),
      });
    }
  }

  if (!foundAnyBlock && src.trim()) {
    const row0 = getRowForSlot(0);
    const rawBytes = evalBodyForRow(src, 1, row0);
    for (const b of rawBytes) allBytes.push(b);
  }

  const bytes = new Uint8Array(allBytes);
  return {
    ayar,
    bytes,
    satirlar: satirOnizleme,
    toplamBayt: bytes.length,
    hexTam: bytesToHex(bytes),
    asciiTam: bytesToAsciiPreview(allBytes),
  };
}

let selectedWebSerialPort: any = null;
let webSerialBusy = false;

/** Web Serial ile kullanıcıya COM / USB-Serial port seçtirir ve kimliğini tarayıcıda saklar */
export async function panoSeriPortSec(): Promise<{ usbVendorId?: number; usbProductId?: number }> {
  if (!webSerialDestekliMi()) {
    throw new Error(
      'Bu tarayıcıda Web Serial desteklenmiyor. Chrome / Edge kullanın veya bağlantı yolunu "Yazdırma Ajanı (COM Port)" seçin.'
    );
  }
  let port: any;
  try {
    port = await (navigator as any).serial.requestPort();
  } catch (e: any) {
    if (e?.name === "NotFoundError") {
      throw new Error("Seri port seçimi iptal edildi.");
    }
    throw e;
  }
  selectedWebSerialPort = port;
  const info = port.getInfo?.() || {};
  try {
    localStorage.setItem(
      PORT_KIMLIK_STORAGE_KEY,
      JSON.stringify({ usbVendorId: info.usbVendorId ?? null, usbProductId: info.usbProductId ?? null })
    );
  } catch {
    // ignore storage errors
  }
  return info;
}

async function izinliPortBul(): Promise<any> {
  if (!webSerialDestekliMi()) {
    throw new Error("Bu tarayıcıda Web Serial yok.");
  }
  if (selectedWebSerialPort) {
    return selectedWebSerialPort;
  }
  const portlar: any[] = await (navigator as any).serial.getPorts();
  let saved: { usbVendorId?: number | null; usbProductId?: number | null } | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(PORT_KIMLIK_STORAGE_KEY) || "null");
  } catch {
    saved = null;
  }
  if (saved?.usbVendorId != null) {
    const matched = portlar.find((p) => {
      const b = p.getInfo?.() || {};
      return (
        b.usbVendorId === saved!.usbVendorId &&
        (saved!.usbProductId == null || b.usbProductId === saved!.usbProductId)
      );
    });
    if (matched) {
      selectedWebSerialPort = matched;
      return matched;
    }
  }
  if (portlar.length > 0) {
    selectedWebSerialPort = portlar[0];
    return portlar[0];
  }
  throw new Error('Seri port seçilmemiş. Önce "Port Seç" butonundan LED panonun bağlı olduğu COM portu seçin.');
}

async function webSerialGonder(paket: DerlenmisPanoPaketi): Promise<void> {
  if (webSerialBusy) {
    throw new Error("Seri porta önceki gönderim henüz sürüyor, lütfen 1 saniye bekleyin.");
  }
  webSerialBusy = true;
  try {
    const port = await izinliPortBul();
    const { baudRate, dataBits, parity, stopBits, flowControl, delayMs } = paket.ayar;

    try {
      await port.open({ baudRate, dataBits, parity, stopBits, flowControl });
    } catch (e: any) {
      if (!/already open|InvalidState/i.test(String(e?.message || e?.name))) {
        throw new Error(`Seri port açılamadı (${paket.ayar.port}): ${e?.message || e}`);
      }
    }

    const writer = port.writable.getWriter();
    try {
      if (delayMs > 0 && paket.satirlar.length > 0) {
        let chunk: number[] = [];
        for (let i = 0; i < paket.bytes.length; i++) {
          const b = paket.bytes[i];
          chunk.push(b);
          if (b === 10 || i === paket.bytes.length - 1) {
            await writer.write(new Uint8Array(chunk));
            chunk = [];
            if (i < paket.bytes.length - 1) {
              await new Promise((r) => setTimeout(r, delayMs));
            }
          }
        }
      } else {
        await writer.write(paket.bytes);
      }
    } finally {
      writer.releaseLock();
      await port.close().catch(() => undefined);
    }
  } finally {
    webSerialBusy = false;
  }
}

async function ajanIleGonder(paket: DerlenmisPanoPaketi): Promise<void> {
  const { port, baudRate, dataBits, parity, stopBits, delayMs } = paket.ayar;
  const hexData = Array.from(paket.bytes)
    .map((b) => b.toString(16).toUpperCase().padStart(2, "0"))
    .join("");

  let r: Response;
  try {
    r = await fetch(AJAN_PANO_SERI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        port,
        baud: baudRate,
        veriBit: dataBits,
        parite: parity,
        durBit: stopBits,
        gecikmeMs: delayMs,
        veriHex: hexData,
      }),
    });
  } catch {
    throw new Error(
      "Yerel Yazdırma Ajanına (127.0.0.1:9100) ulaşılamadı. PrinterAgent çalışıyor mu kontrol edin veya Tarayıcı (Web Serial) yolunu seçin."
    );
  }

  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.success) {
    throw new Error(
      j?.message ||
        (r.status === 404
          ? "Yazdırma Ajanı seri port pano gönderimini desteklemiyor; ajanı güncelleyin veya Web Serial kullanın."
          : "Seri porta veri gönderilemedi.")
    );
  }
}

/**
 * Derlenmiş LED pano paketini seçili yoldan (webserial veya ajan) seri porta gönderir.
 */
export async function panoSeriPortaGonder(
  sablon: string,
  satirlar: PanoSatiriModel[],
  yol: "webserial" | "ajan" = "webserial"
): Promise<DerlenmisPanoPaketi> {
  const paket = panoSeriProtokolDerle(sablon, satirlar);
  if (paket.toplamBayt === 0) {
    throw new Error("Gönderilecek veri üretilemedi. Şablon içinde :tk<N> ... :ts ve :p#...# komutlarını kontrol edin.");
  }
  if (yol === "ajan") {
    await ajanIleGonder(paket);
  } else {
    await webSerialGonder(paket);
  }
  return paket;
}

/**
 * Otomatik Tanı / Test Sihirbazı için: Her satıra kolay ayırt edilebilir test rakamları
 * (1. Satır: 1.1111 / 1.2222, 2. Satır: 2.1111 / 2.2222, ...) göndererek kullanıcının
 * panoda kaç satırın düzgün yandığını gözle doğrulamasını sağlar.
 */
export async function panoSeriTestNumarasiGonder(
  sablon: string,
  yol: "webserial" | "ajan" = "webserial"
): Promise<DerlenmisPanoPaketi> {
  const parsed = panoSeriProtokolDerle(sablon, []);
  const count = Math.max(1, parsed.ayar.satirSayisi || 13);
  const testRows: PanoSatiriModel[] = [];
  for (let i = 0; i < count; i++) {
    const code = parsed.ayar.dovizSirasi[i] || `TEST${i + 1}`;
    const n = (i % 9) + 1;
    testRows.push({
      paraId: -(i + 1),
      kod: code,
      ad: code,
      gorunecekAd: code,
      siraNo: i + 1,
      gorunur: true,
      carpan: 1,
      dovizAlis: Number(`${n}.${n}${n}${n}${n}`),
      dovizSatis: Number(`${n}.${n}${n}${n}${Math.min(9, n + 1)}`),
    });
  }
  return panoSeriPortaGonder(sablon, testRows, yol);
}

// =============================================================================
// GLOBAL ARKA PLAN OTOMATİK GÖNDERİM SERVİSİ (Sayfa değişse bile çalışmaya devam eder)
// =============================================================================

export interface SeriAutoDurum {
  aktif: boolean;
  panoId: number | null;
  panoNo: string;
  aralikSn: number;
  sonGonderimZamani: string | null;
  sonMesaj: string | null;
  hata: string | null;
  gonderimSayisi: number;
}

let autoState: SeriAutoDurum = {
  aktif: false,
  panoId: null,
  panoNo: "",
  aralikSn: 5,
  sonGonderimZamani: null,
  sonMesaj: null,
  hata: null,
  gonderimSayisi: 0,
};

let autoTimer: ReturnType<typeof setInterval> | null = null;
let autoConfig: {
  panoId: number;
  panoNo: string;
  sablon: string;
  yol: "webserial" | "ajan";
  fallbackSatirlar: PanoSatiriModel[];
  aralikSn: number;
} | null = null;
let autoSendingNow = false;
const listeners = new Set<(durum: SeriAutoDurum) => void>();

function notifyAutoListeners() {
  const snap = { ...autoState };
  listeners.forEach((fn) => {
    try {
      fn(snap);
    } catch {
      // ignore
    }
  });
}

async function runAutoTick() {
  if (!autoConfig || autoSendingNow) return;
  autoSendingNow = true;
  try {
    let rows = autoConfig.fallbackSatirlar;
    if (autoConfig.panoId > 0) {
      try {
        const live = await PanoService.getLiveBoardData(autoConfig.panoId);
        if (live?.satirlar?.length) rows = live.satirlar;
      } catch {
        // fallback
      }
    }
    const paket = await panoSeriPortaGonder(autoConfig.sablon, rows, autoConfig.yol);
    autoState = {
      ...autoState,
      sonGonderimZamani: new Date().toLocaleTimeString("tr-TR"),
      sonMesaj: `${paket.ayar.port} (${paket.ayar.baudRate} baud) • ${paket.satirlar.length} satır / ${paket.toplamBayt} bayt gönderildi`,
      hata: null,
      gonderimSayisi: autoState.gonderimSayisi + 1,
    };
  } catch (err: any) {
    autoState = {
      ...autoState,
      hata: err?.message || "Seri port gönderim hatası",
    };
  } finally {
    autoSendingNow = false;
    notifyAutoListeners();
  }
}

export function panoSeriAutoBaslat(params: {
  panoId: number;
  panoNo: string;
  sablon: string;
  yol: "webserial" | "ajan";
  fallbackSatirlar: PanoSatiriModel[];
  aralikSn: number;
}): void {
  panoSeriAutoDurdur();
  const sec = Math.max(2, Number(params.aralikSn) || 5);
  autoConfig = { ...params, aralikSn: sec };
  autoState = {
    aktif: true,
    panoId: params.panoId,
    panoNo: params.panoNo,
    aralikSn: sec,
    sonGonderimZamani: null,
    sonMesaj: "Arka plan otomatik gönderim başlatıldı...",
    hata: null,
    gonderimSayisi: 0,
  };
  notifyAutoListeners();
  void runAutoTick();
  autoTimer = setInterval(() => {
    void runAutoTick();
  }, sec * 1000);
}

export function panoSeriAutoDurdur(): void {
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
  }
  autoConfig = null;
  autoState = {
    ...autoState,
    aktif: false,
  };
  notifyAutoListeners();
}

export function panoSeriAutoDurumOku(): SeriAutoDurum {
  return { ...autoState };
}

export function panoSeriAutoAboneOl(listener: (durum: SeriAutoDurum) => void): () => void {
  listeners.add(listener);
  listener({ ...autoState });
  return () => {
    listeners.delete(listener);
  };
}
