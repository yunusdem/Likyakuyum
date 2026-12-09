/**
 * Likya ERP - Eski Tip RS-232 Seri Port LED Pano Veri Gönderimi
 *
 * Web Serial kullanılamadığında veya doğrudan Windows COM1/COM2/... portuna yazılmak istendiğinde
 * yerel Yazdırma Ajanı (PrinterAgent) derlenmiş ham bayt dizisini .NET System.IO.Ports.SerialPort
 * üzerinden LED panoya iletir.
 */
"use strict";

const BAUDLAR = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];
const PARITELER = { none: "None", even: "Even", odd: "Odd" };
const DUR_BITLERI = { 1: "One", 2: "Two" };

function panoSeriParametreleri(b) {
  const port = String(b.port || "COM1").trim().toUpperCase();
  if (!/^COM\d{1,3}$/.test(port)) return { hata: "Port COM1, COM2 gibi olmalı." };
  const baud = Number(b.baud || 9600);
  if (!BAUDLAR.includes(baud)) return { hata: "Baud hızı geçersiz." };
  const veriBit = Number(b.veriBit || 8);
  if (veriBit !== 7 && veriBit !== 8) return { hata: "Veri biti 7 ya da 8 olmalı." };
  const parite = PARITELER[String(b.parite || "none").toLowerCase()];
  if (!parite) return { hata: "Parite none, even ya da odd olmalı." };
  const durBit = DUR_BITLERI[String(b.durBit || "1")];
  if (!durBit) return { hata: "Dur biti 1 ya da 2 olmalı." };
  const gecikmeMs = Math.min(500, Math.max(0, Number(b.gecikmeMs || 0) || 0));
  const veriHex = String(b.veriHex || "").replace(/\s+/g, "").toUpperCase();
  if (!veriHex || veriHex.length % 2 !== 0 || !/^[0-9A-F]+$/.test(veriHex)) {
    return { hata: "Gönderilecek veri geçerli onaltılık (hex) bayt dizisi olmalı." };
  }
  if (veriHex.length > 32768) {
    return { hata: "Gönderilecek paket boyutu çok büyük (en fazla 16 KB)." };
  }
  return { port, baud, veriBit, parite, durBit, gecikmeMs, veriHex };
}

function panoSeriBetigi(p) {
  const bytes = Buffer.from(p.veriHex, "hex");
  const base64 = bytes.toString("base64");
  return `
$ErrorActionPreference = 'Stop'
$p = New-Object System.IO.Ports.SerialPort '${p.port}', ${p.baud}, ([System.IO.Ports.Parity]::${p.parite}), ${p.veriBit}, ([System.IO.Ports.StopBits]::${p.durBit})
$p.WriteTimeout = 3000
$raw = [Convert]::FromBase64String('${base64}')
try {
  $p.Open()
  ${
    p.gecikmeMs > 0
      ? `
  $start = 0
  for ($i = 0; $i -lt $raw.Length; $i++) {
    if ($raw[$i] -eq 10 -or $i -eq ($raw.Length - 1)) {
      $len = $i - $start + 1
      $p.Write($raw, $start, $len)
      $start = $i + 1
      if ($start -lt $raw.Length) { Start-Sleep -Milliseconds ${p.gecikmeMs} }
    }
  }`
      : `$p.Write($raw, 0, $raw.Length)`
  }
  [Console]::Out.Write("OK:" + $raw.Length)
} catch {
  [Console]::Error.Write($_.Exception.Message)
  exit 1
} finally {
  if ($p.IsOpen) { $p.Close() }
}
`;
}

async function panoSeriGonder(runPowerShell, body) {
  const p = panoSeriParametreleri(body || {});
  if (p.hata) return { success: false, message: p.hata };
  const byteCount = p.veriHex.length / 2;
  const timeoutMs = Math.max(8000, byteCount * 5 + 5000);
  const r = await runPowerShell(panoSeriBetigi(p), timeoutMs);
  if (r.code !== 0) {
    return {
      success: false,
      message: (r.stderr || "Seri porta veri gönderilemedi.").replace(/\s+/g, " ").trim(),
    };
  }
  return { success: true, port: p.port, bayt: byteCount };
}

module.exports = { panoSeriGonder, panoSeriParametreleri, panoSeriBetigi };
