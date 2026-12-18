const express = require("express");
const cors = require("cors");
const http = require("http");
const https = require("https");
const { URL } = require("url");

const CURRENT_VERSION = "1.2.5";
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");
const WebSocket = require("ws");
const { exec, spawn } = require("child_process");
const os = require("os");
const util = require("util");
const { a4PngUret, a4GdiParcasi } = require("./a4Baski");
const cdpRenderer = require("./cdpRenderer");
const gdiWorker = require("./gdiWorker");

let activeTrayProc = null;
const activeConsoleClients = new Set();
const recentLogs = [];
let lastConsoleOpenTime = 0;

function broadcastLog(message) {
  const logEntry = {
    action: "log",
    message: String(message),
    timestamp: Date.now(),
  };
  recentLogs.push(logEntry);
  if (recentLogs.length > 60) recentLogs.shift();
  const payload = JSON.stringify(logEntry);
  for (const client of activeConsoleClients) {
    try {
      if (client.readyState === 1 /* OPEN */) {
        client.send(payload);
      }
    } catch {}
  }
}

function openConsoleWindow() {
  if (os.platform() !== "win32") return;
  const now = Date.now();
  if (now - lastConsoleOpenTime < 2000) return;
  lastConsoleOpenTime = now;

  // Windows'ta bu sürecin konsol penceresini öne getir / restore et (SW_RESTORE = 9)
  const psCmd = `
Add-Type -Name Win32 -Namespace Native -MemberDefinition '
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, Int32 nCmdShow);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
'
try {
    $p = [System.Diagnostics.Process]::GetProcessById(${process.pid})
    if ($p -and $p.MainWindowHandle -ne [IntPtr]::Zero) {
        [Native.Win32]::ShowWindow($p.MainWindowHandle, 9)
        [Native.Win32]::SetForegroundWindow($p.MainWindowHandle)
    }
} catch {}
`;
  runPowerShell(psCmd, 3000).catch(() => {});
}

// Child process çağrılarında Windows'ta konsol penceresinin açılmaması için windowsHide varsayılan olarak true yapılır
const safeExec = (command, options, callback) => {
  if (typeof options === "function") {
    callback = options;
    options = {};
  }
  const opts = { windowsHide: true, ...(options || {}) };
  return exec(command, opts, callback);
};

const execAsync = util.promisify(safeExec);

// Windows GUI modunda (Subsystem = 2) konsol bağlı olmadığında console.log çökmelerini önle
try {
  const noop = () => {};
  if (process.stdout) {
    process.stdout.on("error", noop);
    const origOut = process.stdout.write;
    if (typeof origOut === "function") {
      process.stdout.write = function (...args) {
        try { return origOut.apply(process.stdout, args); } catch { return true; }
      };
    }
  }
  if (process.stderr) {
    process.stderr.on("error", noop);
    const origErr = process.stderr.write;
    if (typeof origErr === "function") {
      process.stderr.write = function (...args) {
        try { return origErr.apply(process.stderr, args); } catch { return true; }
      };
    }
  }
} catch {}

// Windows ortamında IE11/Edge ve varsayılan yazıcı ayarlarını başlangıçta kayıt defterine uygula
function initWindowsPrinterRegistry() {
  if (os.platform() !== "win32") return;
  const regCmds = [
    // Windows 10/11'de "Varsayılan yazıcımı Windows yönetsin" özelliğini kapat (Yazıcı seçimini kalıcı kıl)
    'reg add "HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows" /v "LegacyDefaultPrinterMode" /t REG_DWORD /d 1 /f',
    'reg add "HKCU\\Software\\Microsoft\\Internet Explorer\\Main\\FeatureControl\\FEATURE_BROWSER_EMULATION" /v "powershell.exe" /t REG_DWORD /d 11001 /f',
    'reg add "HKCU\\Software\\Microsoft\\Internet Explorer\\Main\\FeatureControl\\FEATURE_BROWSER_EMULATION" /v "PrinterAgent.exe" /t REG_DWORD /d 11001 /f',
    'reg add "HKCU\\Software\\Microsoft\\Internet Explorer\\Main\\FeatureControl\\FEATURE_BROWSER_EMULATION" /v "node.exe" /t REG_DWORD /d 11001 /f',
    'reg add "HKCU\\Software\\Wow6432Node\\Microsoft\\Internet Explorer\\Main\\FeatureControl\\FEATURE_BROWSER_EMULATION" /v "powershell.exe" /t REG_DWORD /d 11001 /f',
    'reg add "HKCU\\Software\\Wow6432Node\\Microsoft\\Internet Explorer\\Main\\FeatureControl\\FEATURE_BROWSER_EMULATION" /v "PrinterAgent.exe" /t REG_DWORD /d 11001 /f',
    'reg add "HKCU\\Software\\Wow6432Node\\Microsoft\\Internet Explorer\\Main\\FeatureControl\\FEATURE_BROWSER_EMULATION" /v "node.exe" /t REG_DWORD /d 11001 /f',
    'reg add "HKCU\\Software\\Microsoft\\Internet Explorer\\PageSetup" /v "header" /t REG_SZ /d "" /f',
    'reg add "HKCU\\Software\\Microsoft\\Internet Explorer\\PageSetup" /v "footer" /t REG_SZ /d "" /f',
    'reg add "HKCU\\Software\\Microsoft\\Internet Explorer\\PageSetup" /v "margin_left" /t REG_SZ /d "0" /f',
    'reg add "HKCU\\Software\\Microsoft\\Internet Explorer\\PageSetup" /v "margin_right" /t REG_SZ /d "0" /f',
    'reg add "HKCU\\Software\\Microsoft\\Internet Explorer\\PageSetup" /v "margin_top" /t REG_SZ /d "0" /f',
    'reg add "HKCU\\Software\\Microsoft\\Internet Explorer\\PageSetup" /v "margin_bottom" /t REG_SZ /d "0" /f',
    'reg add "HKCU\\Software\\Microsoft\\Internet Explorer\\PageSetup" /v "Shrink_To_Fit" /t REG_SZ /d "no" /f',
    'reg add "HKCU\\Software\\Microsoft\\Internet Explorer\\PageSetup" /v "Print_Background" /t REG_SZ /d "yes" /f',
  ];
  for (const cmd of regCmds) {
    try {
      exec(cmd, { windowsHide: true }, () => {});
    } catch {}
  }
}
initWindowsPrinterRegistry();

// PowerShell scriptlerini gizli pencere ile (windowsHide: true) doğrudan bellek üzerinden çalıştıran fonksiyon
function runPowerShell(script, timeoutMs = 12000) {
  return new Promise((resolve) => {
    if (os.platform() !== "win32") {
      return resolve({ stdout: "", stderr: "win32 değil", code: 1 });
    }

    const systemRoot = process.env.SystemRoot || "C:\\Windows";
    const psPath = `${systemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
    // PowerShell -EncodedCommand UTF-16LE Base64 bekler
    const b64 = Buffer.from(script, "utf16le").toString("base64");

    const ps = spawn(psPath, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-STA", "-WindowStyle", "Hidden", "-EncodedCommand", b64], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let finished = false;

    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      try { ps.kill(); } catch {}
      resolve({ stdout: stdout.trim(), stderr: stderr.trim() || "PowerShell işlem zaman aşımına uğradı.", code: 1 });
    }, timeoutMs);

    ps.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
    ps.stderr.on("data", (d) => { stderr += d.toString("utf8"); });

    ps.on("close", (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ stdout: stdout.trim(), stderr: stderr.trim(), code: code || 0 });
    });

    ps.on("error", (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ stdout: "", stderr: err ? err.message : "", code: 1 });
    });
  });
}

// ─── Windows Tamamen Sessiz PowerShell Çalıştırıcı (Zero-Console Runner) ────────
// windowsHide: true ile doğrudan OS pipe üzerinden çalışır; dosya yazma gecikmesi veya konsol penceresi ASLA oluşmaz.
function runPowerShellHidden(script, timeoutMs = 12000) {
  return runPowerShell(script, timeoutMs);
}

const app = express();
const PORT = process.env.PORT || 9100;
const HOST = "0.0.0.0";

// ─── CORS ve Chrome Private Network Access Ayarları ─────────────────────────
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS, PUT, DELETE");
  res.setHeader("Access-Control-Allow-Headers", "*");
  // Chrome / Web standardı Private Network Access (Yerel ağ / localhost izni)
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

app.use(cors({ origin: "*" }));
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// Global yazıcı durum önbelleği (PowerShell Get-Printer gecikmesini 0 ms'ye indirir)
const printerCache = {
  list: [],
  lastUpdated: 0,
};

// ─── Sistem Yazıcılarını Algılama Fonksiyonu ────────────────────────────────
async function getSystemPrinters(forceRefresh = false) {
  // Önbellek geçerliyse (son 60 saniye içinde taranmışsa) PowerShell çalıştırmadan anında döndür (0 ms)
  const now = Date.now();
  if (!forceRefresh && printerCache.list && printerCache.list.length > 0 && (now - printerCache.lastUpdated < 60000)) {
    return printerCache.list;
  }

  const printers = [];

  try {
    const platform = os.platform();

    // 1. Windows Ortamı: Registry -> WMIC -> Get-Printer -> Get-CimInstance -> .NET PrinterSettings
    if (platform === "win32") {
      // 0. Aşama: Windows Registry (HKCU Devices & Windows Device) — 5 ms, sıfır gecikme, her ortamda garantili
      try {
        const { stdout: regDevOut } = await execAsync('reg query "HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Devices"', { timeout: 3000, windowsHide: true });
        let defaultPrinter = "";
        try {
          const { stdout: regDefOut } = await execAsync('reg query "HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows" /v Device', { timeout: 2000, windowsHide: true });
          const defMatch = regDefOut.match(/Device\s+REG_SZ\s+([^,]+)/i);
          if (defMatch && defMatch[1]) {
            defaultPrinter = defMatch[1].trim();
          }
        } catch {}

        if (regDevOut && regDevOut.trim()) {
          const lines = regDevOut.split(/\r?\n/);
          for (const line of lines) {
            const m = line.match(/^\s*([^\t]+?)\s+REG_SZ\s+/i);
            if (m && m[1]) {
              const name = m[1].trim();
              if (name && !printers.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
                const isDef = Boolean(defaultPrinter && defaultPrinter.toLowerCase() === name.toLowerCase());
                printers.push({
                  name,
                  isDefault: isDef,
                  status: "Hazır",
                });
              }
            }
          }
        }
      } catch (regErr) {}

      // 1. Aşama: WMIC Fallback — Hızlı ve servis bağımsız
      if (printers.length === 0) {
        try {
          const { stdout: wmicOut } = await execAsync('wmic printer get name,default /format:csv', { timeout: 4000, windowsHide: true });
          if (wmicOut && wmicOut.trim()) {
            const lines = wmicOut.split(/\r?\n/);
            for (const line of lines) {
              const parts = line.split(",");
              if (parts.length >= 3 && parts[1] && parts[2]) {
                const isDef = parts[1].trim().toUpperCase() === "TRUE";
                const name = parts[2].trim();
                if (name && !printers.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
                  printers.push({
                    name,
                    isDefault: isDef,
                    status: "Hazır",
                  });
                }
              }
            }
          }
        } catch (wmicErr) {}
      }

      // 2. Aşama: PowerShell Get-Printer (Güvenli UTF8 ve hata yakalama ile)
      if (printers.length === 0) {
        try {
          const psCmd = `$OutputEncoding = [System.Text.Encoding]::UTF8; try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}; Get-Printer | Select-Object Name, Default, PrinterStatus | ConvertTo-Json -Compress`;
          const { stdout } = await runPowerShellHidden(psCmd, 8000);
          if (stdout && stdout.trim()) {
            const parsed = JSON.parse(stdout.trim());
            const list = Array.isArray(parsed) ? parsed : [parsed];
            for (const item of list) {
              if (!item) continue;
              const name = String(item.Name || "").trim();
              if (!name) continue;
              const isDef = Boolean(item.Default);
              let statusText = "Hazır";
              if (item.PrinterStatus === 1 || item.PrinterStatus === "Paused") statusText = "Duraklatıldı";
              else if (item.PrinterStatus === 2 || item.PrinterStatus === "Error") statusText = "Hata";
              else if (item.PrinterStatus === 7 || item.PrinterStatus === "Offline") statusText = "Çevrimdışı";

              if (!printers.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
                printers.push({
                  name,
                  isDefault: isDef,
                  status: statusText,
                });
              }
            }
          }
        } catch (psErr) {
          console.warn("[printercekmeApp] Get-Printer çağrısı başarısız, CIM fallback deneniyor:", psErr.message);
        }
      }

      // 3. Aşama: Get-CimInstance Fallback
      if (printers.length === 0) {
        try {
          const cimCmd = `$OutputEncoding = [System.Text.Encoding]::UTF8; try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}; Get-CimInstance Win32_Printer | Select-Object Name, Default | ConvertTo-Json -Compress`;
          const { stdout: cimOut } = await runPowerShellHidden(cimCmd, 6000);
          if (cimOut && cimOut.trim()) {
            const parsed = JSON.parse(cimOut.trim());
            const list = Array.isArray(parsed) ? parsed : [parsed];
            for (const item of list) {
              if (!item) continue;
              const name = String(item.Name || "").trim();
              if (name && !printers.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
                printers.push({
                  name,
                  isDefault: Boolean(item.Default),
                  status: "Hazır",
                });
              }
            }
          }
        } catch (cimErr) {
          console.warn("[printercekmeApp] CIM fallback hatası:", cimErr.message);
        }
      }

      // 4. Aşama: .NET InstalledPrinters Fallback (Hafif ve evrensel)
      if (printers.length === 0) {
        try {
          const netCmd = `$OutputEncoding = [System.Text.Encoding]::UTF8; try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}; [System.Drawing.Printing.PrinterSettings]::InstalledPrinters | ConvertTo-Json -Compress`;
          const { stdout: netOut } = await runPowerShellHidden(netCmd, 5000);
          if (netOut && netOut.trim()) {
            const parsed = JSON.parse(netOut.trim());
            const list = Array.isArray(parsed) ? parsed : [parsed];
            for (const name of list) {
              const cleanName = String(name || "").trim();
              if (cleanName && !printers.some((p) => p.name.toLowerCase() === cleanName.toLowerCase())) {
                printers.push({
                  name: cleanName,
                  isDefault: false,
                  status: "Hazır",
                });
              }
            }
          }
        } catch (netErr) {
          console.warn("[printercekmeApp] .NET fallback hatası:", netErr.message);
        }
      }
    } else {
      // 2. macOS / Linux Ortamı: lpstat -p, lpstat -a ve lpstat -d
      try {
        let defaultPrinter = "";
        try {
          const { stdout: defOut } = await execAsync("lpstat -d", { timeout: 4000 });
          const defMatch = defOut.match(/(?:system default destination|varsayılan hedef):\s*([^\s]+)/i);
          if (defMatch && defMatch[1]) {
            defaultPrinter = defMatch[1].trim();
          }
        } catch {}

        const { stdout } = await execAsync("lpstat -p", { timeout: 6000 });
        const lines = stdout.split(/\r?\n/);
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          const cleanLine = trimmed.replace(/^printer\s+/i, "");
          const parts = cleanLine.split(/[\s,]+/);
          const name = parts[0]?.trim();
          if (name) {
            const lower = trimmed.toLowerCase();
            let statusText = "Hazır";
            if (lower.includes("disabled") || lower.includes("devre dışı")) statusText = "Devre Dışı";
            else if (lower.includes("offline") || lower.includes("çevrimdışı")) statusText = "Çevrimdışı";
            else if (lower.includes("printing") || lower.includes("yazdırıyor")) statusText = "Yazdırıyor";

            const isDef = defaultPrinter && defaultPrinter.toLowerCase() === name.toLowerCase();
            if (!printers.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
              printers.push({
                name,
                isDefault: Boolean(isDef),
                status: statusText,
              });
            }
          }
        }
      } catch (unixErr) {
        console.warn("[printercekmeApp] lpstat hatası:", unixErr.message);
      }
    }

    // Varsayılan olanları en başa, sonra alfabetik sırala
    printers.sort((a, b) => {
      if (a.isDefault && !b.isDefault) return -1;
      if (!a.isDefault && b.isDefault) return 1;
      return a.name.localeCompare(b.name, "tr");
    });
  } catch (globalErr) {
    console.error("[printercekmeApp] getSystemPrinters genel yakalama:", globalErr.message);
  }

  printerCache.list = printers;
  printerCache.lastUpdated = Date.now();
  return printers;
}

// ─── Otomatik Güncelleme Motoru (Auto-Updater) ───────────────────────────────
function downloadFile(urlStr, destPath, maxRedirects = 5) {
  return new Promise((resolve, reject) => {
    if (maxRedirects < 0) return reject(new Error("Çok fazla yönlendirme"));

    let client = http;
    try {
      if (urlStr.startsWith("https:")) client = https;
    } catch {}

    const req = client.get(urlStr, { timeout: 45000, rejectUnauthorized: false }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        let redirectUrl = res.headers.location;
        if (!redirectUrl.startsWith("http")) {
          const parsed = new URL(urlStr);
          redirectUrl = new URL(redirectUrl, parsed.origin).href;
        }
        res.resume();
        return downloadFile(redirectUrl, destPath, maxRedirects - 1).then(resolve).catch(reject);
      }

      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`İndirme başarısız, HTTP ${res.statusCode}`));
      }

      const fileStream = fs.createWriteStream(destPath);
      res.pipe(fileStream);

      fileStream.on("finish", () => {
        fileStream.close(() => resolve(destPath));
      });

      fileStream.on("error", (err) => {
        try { fs.unlinkSync(destPath); } catch {}
        reject(err);
      });
    });

    req.on("error", (err) => {
      try { fs.unlinkSync(destPath); } catch {}
      reject(err);
    });

    req.on("timeout", () => {
      req.destroy();
      try { fs.unlinkSync(destPath); } catch {}
      reject(new Error("İndirme zaman aşımına uğradı"));
    });
  });
}

function fetchJson(urlStr, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const client = urlStr.startsWith("https") ? https : http;
    const req = client.get(urlStr, { timeout: timeoutMs, rejectUnauthorized: false }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        let redirectUrl = res.headers.location;
        if (!redirectUrl.startsWith("http")) {
          const parsed = new URL(urlStr);
          redirectUrl = new URL(redirectUrl, parsed.origin).href;
        }
        res.resume();
        return fetchJson(redirectUrl, timeoutMs).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      let rawData = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { rawData += chunk; });
      res.on("end", () => {
        try {
          resolve(JSON.parse(rawData));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("Timeout")); });
  });
}

function isNewerVersion(remote, local) {
  const parse = (v) => String(v || "").replace(/[^0-9.]/g, "").split(".").map(Number);
  const r = parse(remote);
  const l = parse(local);
  for (let i = 0; i < Math.max(r.length, l.length); i++) {
    const rv = r[i] || 0;
    const lv = l[i] || 0;
    if (rv > lv) return true;
    if (rv < lv) return false;
  }
  return false;
}

let isUpdating = false;

async function performSelfUpdate(downloadUrl, targetVersion = "") {
  if (isUpdating) {
    return { success: false, message: "Güncelleme zaten devam ediyor, lütfen bekleyiniz." };
  }
  isUpdating = true;

  const currentExec = process.pkg ? process.execPath : process.argv[1];
  console.log(`[printercekmeApp] Otomatik güncelleme isteği alındı. Sürüm: ${targetVersion || 'Son Sürüm'}, URL: ${downloadUrl}, Mevcut Dosya: ${currentExec}`);

  if (!process.pkg && !currentExec.endsWith(".exe")) {
    console.log("[printercekmeApp] Geliştirme (node) ortamında çalışıyor, ikili dosya değişimi atlandı.");
    isUpdating = false;
    return { success: true, message: "Geliştirme ortamında çalışıldığı için exe değişimi simüle edildi." };
  }

  const tmpFolder = path.join(os.tmpdir(), "LikyaPrintTemp");

  if (!fs.existsSync(tmpFolder)) {
    try { fs.mkdirSync(tmpFolder, { recursive: true }); } catch {}
  }

  const updateNewExe = path.join(tmpFolder, `PrinterAgent_new_${Date.now()}.exe`);

  try {
    console.log(`[printercekmeApp] Yeni sürüm indiriliyor: ${downloadUrl} -> ${updateNewExe}`);
    await downloadFile(downloadUrl, updateNewExe);

    const stats = fs.statSync(updateNewExe);
    if (stats.size < 5 * 1024 * 1024) {
      throw new Error(`İndirilen dosya boyutu beklenenden küçük (${Math.round(stats.size / 1024)} KB), güncelleme iptal edildi.`);
    }

    if (os.platform() === "win32") {
      const fd = fs.openSync(updateNewExe, "r");
      const buffer = Buffer.alloc(2);
      fs.readSync(fd, buffer, 0, 2, 0);
      fs.closeSync(fd);
      if (buffer.toString("ascii") !== "MZ") {
        throw new Error("İndirilen dosya geçerli bir Windows çalıştırılabilir dosyası (.exe) değil.");
      }
    }

    console.log(`[printercekmeApp] Yeni sürüm doğrulandı (${(stats.size / (1024 * 1024)).toFixed(1)} MB). Değiştirme ve yeniden başlatma hazırlanıyor...`);

    // Sistem tepsisi nöbetçi sürecini (activeTrayProc) ve sıcak işçileri kapat ki eski süreci yeniden başlatmasın / dosya kilidi kalmasın!
    try { cdpRenderer.shutdown(); } catch {}
    try { gdiWorker.shutdown(); } catch {}
    try {
      if (activeTrayProc) {
        activeTrayProc.kill();
        activeTrayProc = null;
      }
    } catch {}

    if (os.platform() === "win32") {
      const exeDir = path.dirname(currentExec);
      const batPath = path.join(tmpFolder, `likya_updater_${Date.now()}.bat`);
      const batContent = `@echo off
chcp 65001 >nul
set "EXE_DIR=${exeDir}"
set "OLD_EXE=${currentExec}"
set "NEW_EXE=${updateNewExe}"

echo ================================================================
echo Likya ERP Yazici Servisi Guncelleniyor...
echo ================================================================
timeout /t 1 /nobreak >nul

:: Eski surecleri zorla sonlandir (dosya kilidi kalmasin)
taskkill /f /im PrinterAgent.exe >nul 2>&1
timeout /t 1 /nobreak >nul

set /a attempts=0
:loop
set /a attempts+=1
del /f /q "%OLD_EXE%.old" >nul 2>&1
move /y "%OLD_EXE%" "%OLD_EXE%.old" >nul 2>&1
if not exist "%OLD_EXE%" goto moved
if %attempts% geq 25 goto fail
timeout /t 1 /nobreak >nul
goto loop

:moved
move /y "%NEW_EXE%" "%OLD_EXE%" >nul 2>&1
if exist "%OLD_EXE%" goto start

:start
timeout /t 1 /nobreak >nul
start "" /d "%EXE_DIR%" "%OLD_EXE%"
timeout /t 2 /nobreak >nul
del /f /q "%OLD_EXE%.old" >nul 2>&1
del /f /q "%NEW_EXE%" >nul 2>&1
del "%~f0" >nul 2>&1
exit

:fail
if exist "%OLD_EXE%" (
  start "" /d "%EXE_DIR%" "%OLD_EXE%"
)
del /f /q "%NEW_EXE%" >nul 2>&1
del "%~f0" >nul 2>&1
exit
`;
      fs.writeFileSync(batPath, batContent, "utf8");

      const updaterProc = spawn("cmd.exe", ["/c", batPath], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      updaterProc.unref();

      console.log("[printercekmeApp] Güncelleyici batch scripti başlatıldı, eski süreç kapatılıyor...");
      setTimeout(() => {
        process.exit(0);
      }, 400);

      return {
        success: true,
        message: "Yeni sürüm başarıyla indirildi. Uygulama kendini 2 saniye içinde güncelleyip yeniden başlatacaktır.",
      };
    } else {
      fs.copyFileSync(updateNewExe, currentExec);
      fs.chmodSync(currentExec, 0o755);
      const child = spawn(currentExec, [], { detached: true, stdio: "ignore" });
      child.unref();
      setTimeout(() => process.exit(0), 800);
      return { success: true, message: "Güncelleme uygulandı ve yeniden başlatılıyor." };
    }
  } catch (err) {
    isUpdating = false;
    console.error("[printercekmeApp] Otomatik güncelleme hatası:", err);
    try { if (fs.existsSync(updateNewExe)) fs.unlinkSync(updateNewExe); } catch {}
    return { success: false, message: `Güncelleme başarısız: ${err.message}` };
  }
}

const REMOTE_VERSION_ENDPOINTS = [
  "https://developer.likyakuyum.com/printer-version.json",
  "https://likyakuyum.com/printer-version.json",
  "https://likyaerp.com/printer-version.json",
];

async function checkRemoteUpdates() {
  if (!process.pkg && !process.execPath.endsWith(".exe")) {
    return;
  }

  let bestData = null;
  let bestEndpoint = "";

  for (const endpoint of REMOTE_VERSION_ENDPOINTS) {
    try {
      const data = await fetchJson(`${endpoint}?_t=${Date.now()}`, 6000);
      if (data && data.version) {
        if (!bestData || isNewerVersion(data.version, bestData.version)) {
          bestData = data;
          bestEndpoint = endpoint;
        }
      }
    } catch {}
  }

  if (bestData && isNewerVersion(bestData.version, CURRENT_VERSION)) {
    console.log(`[printercekmeApp] Yeni sürüm tespit edildi: v${bestData.version} (Mevcut: v${CURRENT_VERSION}). Otomatik güncelleniyor...`);
    let downloadUrl = bestData.downloadUrl || "/PrinterAgent.exe";
    if (!downloadUrl.startsWith("http")) {
      const parsed = new URL(bestEndpoint);
      downloadUrl = new URL(downloadUrl, parsed.origin).href;
    }
    await performSelfUpdate(downloadUrl, bestData.version);
  }
}

// Uygulama açıldıktan 8 saniye sonra ve her 20 dakikada bir otomatik kontrol
setTimeout(() => {
  checkRemoteUpdates().catch(() => {});
  setInterval(() => {
    checkRemoteUpdates().catch(() => {});
  }, 20 * 60 * 1000);
}, 8000);



// ─── HTTP Endpoints ─────────────────────────────────────────────────────────

// HTML Durum Ekranı & Ajan Paneli (Kullanıcı dostu web arayüzü)
app.get(["/", "/gui", "/status-page"], async (_req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Likya ERP - Yazıcı Servisi (v${CURRENT_VERSION})</title>
  <style>
    :root {
      --bg: #0f172a;
      --card-bg: #1e293b;
      --card-border: #334155;
      --text: #f8fafc;
      --text-muted: #94a3b8;
      --gold: #d4af37;
      --gold-hover: #b8860b;
      --gold-light: rgba(212, 175, 55, 0.15);
      --green: #10b981;
      --green-light: rgba(16, 185, 129, 0.15);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background-color: var(--bg);
      color: var(--text);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 32px 16px;
    }
    .container { width: 100%; max-width: 760px; }
    .header {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 16px;
      padding: 24px 28px;
      margin-bottom: 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.3);
    }
    .brand { display: flex; align-items: center; gap: 16px; }
    .logo-badge {
      width: 52px;
      height: 52px;
      background: linear-gradient(135deg, #d4af37, #fef08a);
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 26px;
      box-shadow: 0 4px 12px rgba(212, 175, 55, 0.3);
    }
    .brand-title { font-size: 20px; font-weight: 700; color: #fff; }
    .brand-sub { font-size: 13px; color: var(--gold); margin-top: 2px; }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: var(--green-light);
      border: 1px solid rgba(16, 185, 129, 0.4);
      color: #34d399;
      padding: 6px 14px;
      border-radius: 9999px;
      font-size: 13px;
      font-weight: 600;
    }
    .pulse-dot {
      width: 8px;
      height: 8px;
      background: #10b981;
      border-radius: 50%;
      box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.7);
      animation: pulse 2s infinite;
    }
    @keyframes pulse {
      0% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.7); }
      70% { transform: scale(1); box-shadow: 0 0 0 8px rgba(16, 185, 129, 0); }
      100% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(16, 185, 129, 0); }
    }
    .info-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 16px;
      margin-bottom: 20px;
    }
    .info-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 12px;
      padding: 16px 20px;
    }
    .info-card-label {
      font-size: 12px;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 6px;
    }
    .info-card-value { font-size: 15px; font-weight: 600; color: var(--text); }
    .section-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 16px;
      padding: 24px;
      margin-bottom: 20px;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.3);
    }
    .section-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 18px;
    }
    .section-title {
      font-size: 16px;
      font-weight: 600;
      color: #fff;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .btn {
      background: var(--gold);
      color: #0f172a;
      border: none;
      border-radius: 8px;
      padding: 8px 16px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .btn:hover { background: #fef08a; transform: translateY(-1px); }
    .btn-secondary { background: #334155; color: #fff; }
    .btn-secondary:hover { background: #475569; }
    .btn-sm { padding: 5px 10px; font-size: 12px; border-radius: 6px; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th {
      text-align: left;
      font-size: 12px;
      color: var(--text-muted);
      padding: 10px 12px;
      border-bottom: 1px solid var(--card-border);
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    td {
      padding: 14px 12px;
      border-bottom: 1px solid rgba(51, 65, 85, 0.5);
      font-size: 14px;
    }
    tr:last-child td { border-bottom: none; }
    .badge-default {
      background: var(--gold-light);
      border: 1px solid rgba(212, 175, 55, 0.4);
      color: #fef08a;
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 9999px;
      font-weight: 600;
    }
    .badge-ready {
      background: var(--green-light);
      color: #34d399;
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 9999px;
      font-weight: 600;
    }
    .notice {
      background: rgba(30, 41, 59, 0.7);
      border: 1px dashed var(--gold);
      border-radius: 12px;
      padding: 16px 20px;
      font-size: 13px;
      line-height: 1.6;
      color: #cbd5e1;
      display: flex;
      gap: 12px;
      align-items: flex-start;
    }
    .notice-icon { font-size: 20px; flex-shrink: 0; margin-top: -2px; }
    #toast {
      position: fixed;
      bottom: 24px;
      right: 24px;
      background: #10b981;
      color: #fff;
      padding: 12px 20px;
      border-radius: 10px;
      font-size: 14px;
      font-weight: 500;
      box-shadow: 0 10px 25px rgba(0,0,0,0.4);
      display: none;
      z-index: 9999;
      animation: fadeIn 0.3s;
    }
    @keyframes fadeIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="brand">
        <div class="logo-badge">🖨️</div>
        <div>
          <div class="brand-title">Likya ERP Yazıcı Servisi</div>
          <div class="brand-sub">Yerel Yazıcı Köprüsü • v${CURRENT_VERSION}</div>
        </div>
      </div>
      <div class="status-pill">
        <span class="pulse-dot"></span>
        <span>Servis Aktif</span>
      </div>
    </div>

    <div class="info-grid">
      <div class="info-card">
        <div class="info-card-label">Port & Bağlantı</div>
        <div class="info-card-value">http://127.0.0.1:${PORT}</div>
      </div>
      <div class="info-card">
        <div class="info-card-label">Çalışma Konumu</div>
        <div class="info-card-value">Windows Sistem Tepsisi (Arka Plan)</div>
      </div>
      <div class="info-card">
        <div class="info-card-label">Başlangıç Durumu</div>
        <div class="info-card-value" style="color: #34d399;">✔ Otomatik Başlatma Aktif</div>
      </div>
    </div>

    <div class="section-card">
      <div class="section-header">
        <div class="section-title">
          <span>📋 Algılanan Yazıcılar</span>
        </div>
        <div style="display:flex; gap: 8px;">
          <button class="btn btn-secondary" onclick="loadPrinters()">🔄 Yenile</button>
          <button class="btn" onclick="sendTestPrint()">📄 Test Sayfası Yazdır</button>
        </div>
      </div>

      <div style="overflow-x: auto;">
        <table>
          <thead>
            <tr>
              <th>Yazıcı Adı</th>
              <th>Durum</th>
              <th>Varsayılan</th>
              <th style="text-align: right;">İşlem</th>
            </tr>
          </thead>
          <tbody id="printerList">
            <tr><td colspan="4" style="text-align:center; color: var(--text-muted); padding: 24px;">Yazıcılar taranıyor...</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="notice">
      <div class="notice-icon">💡</div>
      <div>
        <b>Bu ekranı güvenle kapatabilirsiniz:</b><br/>
        Likya ERP Yazıcı Servisi bilgisayarınızın sağ alt köşesinde bulunan <b>sistem tepsisinde (açılır yukarı ok menüsünde)</b> arka planda sessizce çalışmaya devam eder. Likya ERP üzerinden yapacağınız tüm etiket ve fiş yazdırma işlemleri otomatik olarak bu servis üzerinden yazıcılara iletilir.
      </div>
    </div>
  </div>

  <div id="toast"></div>

  <script>
    function showToast(msg, isError = false) {
      const toast = document.getElementById("toast");
      toast.textContent = msg;
      toast.style.background = isError ? "#ef4444" : "#10b981";
      toast.style.display = "block";
      setTimeout(() => { toast.style.display = "none"; }, 3500);
    }

    async function loadPrinters() {
      const tbody = document.getElementById("printerList");
      try {
        const res = await fetch("/api/printers");
        const list = await res.json();
        if (!Array.isArray(list) || list.length === 0) {
          tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color: var(--text-muted); padding: 20px;">Kayıtlı yazıcı bulunamadı.</td></tr>';
          return;
        }
        tbody.innerHTML = list.map(p => \`
          <tr>
            <td style="font-weight: 500;">\${p.name}</td>
            <td><span class="badge-ready">\${p.status || 'Hazır'}</span></td>
            <td>\${p.isDefault ? '<span class="badge-default">★ Varsayılan</span>' : '<span style="color:var(--text-muted);font-size:12px;">Hayır</span>'}</td>
            <td style="text-align: right;">
              \${!p.isDefault ? \`<button class="btn btn-secondary btn-sm" onclick="setDefaultPrinter('\${encodeURIComponent(p.name)}')">Varsayılan Yap</button>\` : ''}
              <button class="btn btn-sm" style="margin-left: 6px;" onclick="sendTestPrint('\${encodeURIComponent(p.name)}')">Test Yazdır</button>
            </td>
          </tr>
        \`).join("");
      } catch (err) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color: #ef4444; padding: 20px;">Yazıcılar listelenirken hata oluştu.</td></tr>';
      }
    }

    async function setDefaultPrinter(name) {
      try {
        const res = await fetch("/api/set-default", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ printerName: decodeURIComponent(name) })
        });
        const data = await res.json();
        if (data.success) {
          showToast("Varsayılan yazıcı güncellendi.");
          loadPrinters();
        } else {
          showToast(data.message || "Hata oluştu", true);
        }
      } catch (e) {
        showToast("İşlem başarısız: " + e.message, true);
      }
    }

    async function sendTestPrint(name) {
      try {
        showToast("Test sayfası gönderiliyor...");
        const res = await fetch("/api/test-print", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ printerName: name ? decodeURIComponent(name) : undefined })
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message || "Test çıktısı başarıyla gönderildi!");
        } else {
          showToast(data.message || "Test yazdırma başarısız oldu.", true);
        }
      } catch (e) {
        showToast("Test yazdırma hatası: " + e.message, true);
      }
    }

    loadPrinters();
  </script>
</body>
</html>`);
});

// Test Sayfası Yazdırma Endpoint'i
app.post(["/api/test-print", "/test-print"], async (req, res) => {
  try {
    const printers = await getSystemPrinters();
    const defaultPrinter = printers.find((p) => p.isDefault) || printers[0];
    const printerName = (req.body && req.body.printerName) || (defaultPrinter ? defaultPrinter.name : "");
    if (!printerName) {
      return res.status(400).json({ success: false, message: "Sistemde kurulu yazıcı bulunamadı." });
    }
    const testHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Segoe UI', Arial, sans-serif; margin: 20px; text-align: center; color: #111; }
          .card { border: 2px solid #d4af37; border-radius: 12px; padding: 24px; max-width: 380px; margin: 0 auto; }
          h2 { color: #b8860b; margin-top: 0; font-size: 20px; }
          .divider { border-top: 1px dashed #bbb; margin: 16px 0; }
          .info { text-align: left; font-size: 13px; line-height: 1.6; }
          .badge { background: #10b981; color: white; padding: 4px 10px; border-radius: 12px; font-weight: bold; font-size: 11px; display: inline-block; margin-top: 10px; }
        </style>
      </head>
      <body>
        <div class="card">
          <h2>Likya ERP</h2>
          <div style="font-weight: bold; font-size: 14px; margin-bottom: 6px;">YAZICI TEST ÇIKTISI</div>
          <div class="divider"></div>
          <div class="info">
            <div><b>Yazıcı:</b> ${printerName}</div>
            <div><b>Tarih & Saat:</b> ${new Date().toLocaleString("tr-TR")}</div>
            <div><b>Servis:</b> Likya Printer Agent v${CURRENT_VERSION}</div>
            <div><b>Durum:</b> Arka Plan Servisi Aktif</div>
          </div>
          <div class="divider"></div>
          <div style="font-size: 12px; color: #555;">Bu çıktı Likya ERP Yazıcı Servisi bağlantı ve yazdırma testidir.</div>
          <div class="badge">BAŞARILI</div>
        </div>
      </body>
      </html>
    `;
    const result = await executePrintJob({
      printerName,
      htmlContent: testHtml,
      widthMm: 80,
      jobTitle: "Likya ERP Test Ciktisi",
    });
    return res.json({ success: true, message: `Test çıktısı "${printerName}" yazıcısına gönderildi.`, details: result });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Sağlık kontrolü
app.get(["/health", "/status", "/api/version", "/version"], (_req, res) => {
  res.json({
    status: "ok",
    service: "printercekmeApp",
    version: CURRENT_VERSION,
    platform: os.platform(),
    execPath: process.pkg ? process.execPath : process.argv[1],
    time: new Date().toISOString(),
  });
});

// Kasaya bağlı terazi: seri porttan ham yanıt (docs/TICARI_ADISYON_YOL_HARITASI.md, TA4; kod terazi.js'te)
app.get(["/api/terazi", "/terazi"], async (req, res) => {
  const r = await require("./terazi").teraziOku(runPowerShell, req.query);
  res.status(r.success ? 200 : 400).json(r);
});

// Ağdaki terazi: bağlantı denemesi (docs/TERAZI_ENTEGRASYON_YOL_HARITASI.md K8; kod teraziAg.js'te)
app.get(["/api/terazi-ag/dene", "/terazi-ag/dene"], async (req, res) => {
  const teraziAg = require("./teraziAg");
  // Yalnız programın kendi sayfaları dener (başka site dükkânın ağını yoklayamasın)
  if (!teraziAg.kaynakIzinli(req.headers.origin)) return res.status(403).json({ success: false, message: "Bu sayfa terazi bağlantısı deneyemez." });
  const r = await teraziAg.baglantiDene(req.query);
  res.status(r.success ? 200 : 400).json(r);
});

// Eski tip RS-232 seri port LED döviz panosu veri gönderimi (kod panoSeri.js'te)
app.post(["/api/pano-seri", "/pano-seri"], async (req, res) => {
  const r = await require("./panoSeri").panoSeriGonder(runPowerShell, req.body);
  res.status(r.success ? 200 : 400).json(r);
});

// Güvenli kapatma endpoint'i (Sistem tepsisi çıkış menüsü için)
app.all(["/api/exit", "/exit"], (_req, res) => {
  res.json({ success: true, message: "Likya ERP Yazıcı Servisi kapatılıyor..." });
  try { cdpRenderer.shutdown(); } catch {}
  try { gdiWorker.shutdown(); } catch {}
  setTimeout(() => {
    process.exit(0);
  }, 400);
});

// Protokol / dış tetikleyici uyandırma endpoint'i
app.all(["/api/wake", "/wake"], (_req, res) => {
  openConsoleWindow();
  res.json({ success: true, message: "PrinterAgent aktif ve hazır." });
});

app.post(["/api/update", "/update"], async (req, res) => {
  const { downloadUrl, version } = req.body || {};
  const url = downloadUrl || "https://likyakuyum.com/PrinterAgent.exe";
  const result = await performSelfUpdate(url, version);
  res.json(result);
});

// Yazıcıları listeleme endpoint'i (Hata verse bile 500 dönmeyip daima [] veya listeyi döner)
app.get(["/api/printers", "/printers"], async (_req, res) => {
  try {
    const list = await getSystemPrinters();
    res.json(list || []);
  } catch (err) {
    console.error("[printercekmeApp] API Hata:", err);
    res.json([]);
  }
});

// Windows üzerinde kurulu Chromium (Edge veya Chrome) yürütülebilir dosyasını bulur (önbellekli)
let cachedChromiumPath = undefined;
function findChromiumPath() {
  if (cachedChromiumPath !== undefined) return cachedChromiumPath;
  if (os.platform() !== "win32") {
    cachedChromiumPath = null;
    return null;
  }
  const sysDrive = process.env.SystemDrive || "C:";
  const localAppData = process.env.LOCALAPPDATA || `${sysDrive}\\Users\\Default\\AppData\\Local`;
  const progFilesX86 = process.env["ProgramFiles(x86)"] || `${sysDrive}\\Program Files (x86)`;
  const progFiles = process.env["ProgramFiles"] || `${sysDrive}\\Program Files`;
  const candidates = [
    path.join(progFilesX86, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(progFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(localAppData, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(progFiles, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(progFilesX86, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
    `${sysDrive}\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe`,
    `${sysDrive}\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe`,
    `${sysDrive}\\Program Files\\Google\\Chrome\\Application\\chrome.exe`,
    `${sysDrive}\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe`,
  ];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) {
        cachedChromiumPath = c;
        return c;
      }
    } catch {}
  }
  cachedChromiumPath = null;
  return null;
}

// Windows varsayılan yazıcısını ayarlama endpoint'i (Tarayıcı çıktısının doğru yazıcıya gitmesini sağlar)
app.post(["/api/set-default", "/set-default"], async (req, res) => {
  const { printerName } = req.body || {};
  if (!printerName) {
    return res.json({ success: false, message: "printerName belirtilmedi." });
  }

  const platform = os.platform();
  if (platform === "win32") {
    try {
      const systemRoot = process.env.SystemRoot || "C:\\Windows";
      const psPath = `${systemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
      const safeTarget = printerName.replace(/'/g, "''");
      const psCmd = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows' -Name 'LegacyDefaultPrinterMode' -Value 1 -ErrorAction SilentlyContinue
} catch {}

$target = '${safeTarget}'
$installed = [System.Drawing.Printing.PrinterSettings]::InstalledPrinters
$matched = $null
foreach ($p in $installed) {
  if ($p.Equals($target, [System.StringComparison]::OrdinalIgnoreCase)) { $matched = $p; break }
}
if (-not $matched) {
  foreach ($p in $installed) {
    if ($p.IndexOf($target, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or $target.IndexOf($p, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
      $matched = $p; break
    }
  }
}
if ($matched) {
  try {
    (New-Object -ComObject WScript.Network).SetDefaultPrinter($matched)
  } catch {}
  Write-Output "SUCCESS: $matched"
} else {
  Write-Output "NOT_FOUND"
}
`;
      const { stdout } = await runPowerShellHidden(psCmd, 4000);
      console.log(`[printercekmeApp] Varsayılan yazıcı "${printerName}" ayarlandı. Çıktı: ${(stdout || "").trim()}`);
      return res.json({ success: true, printerName });
    } catch (err) {
      console.warn("[printercekmeApp] Varsayılan yazıcı ayarlama hatası:", err.message);
      return res.json({ success: false, error: err.message });
    }
  }

  return res.json({ success: true, printerName });
});

// HTML'den temiz düz metin çıkaran yardımcı fonksiyon
function extractTextFromHtmlSimple(html) {
  if (!html) return "";
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*[\/]?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<\/tr>/gi, "\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n/g, "\n")
    .trim();
}

// ─── Doğrudan Sessiz Yazdırma İşi (Windows & macOS/Linux) ─────────────────────
// Mükerrer yazdırmayı önleyen geçici önbellek (aynı jobId veya içerik 10 saniye içinde tekrar basılmaz)
const recentPrintJobs = new Map();

async function executePrintJobInternal(job) {
  const { html, text, printerName, targetDevice, isPos = true, copies = 1, title = "Likya_Fis", jobId = "" } = job || {};

  if (!html && !text) {
    return { success: false, message: "Yazdırılacak içerik (html veya text) bulunamadı." };
  }

  const targetPrinter = (printerName || targetDevice || "").trim();
  const platform = os.platform();
  const timestamp = Date.now();

  // Deduplication Kontrolü: 10 saniye içinde aynı istek tekrar geldiyse mükerrer basımı engelle
  for (const [k, t] of recentPrintJobs.entries()) {
    if (timestamp - t > 15000) recentPrintJobs.delete(k);
  }

  if (jobId && recentPrintJobs.has(jobId)) {
    console.log(`[printercekmeApp] ⚠️ Mükerrer yazdırma isteği engellendi (JobId: ${jobId})`);
    return { success: true, message: "Fiş zaten yazdırılıyor (mükerrer istek engellendi)." };
  }

  // Deduplication: Aynı başlık ve içerik 2 saniye içinde tekrar geldiyse mükerrer basımı engelle
  const cleanContent = (text || html || "")
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const contentSnippet = cleanContent.slice(0, 100);
  const contentSig = `${targetPrinter}__${(title || "").trim()}__${contentSnippet}`;
  if (contentSig.length > 10 && recentPrintJobs.has(contentSig) && (timestamp - recentPrintJobs.get(contentSig) < 2000)) {
    console.log(`[printercekmeApp] ⚠️ Mükerrer yazdırma isteği engellendi (İçerik: ${contentSig.slice(0, 40)}...)`);
    return { success: true, message: "Fiş zaten yazdırılıyor (mükerrer istek engellendi)." };
  }

  if (jobId) recentPrintJobs.set(jobId, timestamp);
  recentPrintJobs.set(contentSig, timestamp);

  // Windows'ta kullanıcı adındaki boşluklardan ("Yusuf ARAS") etkilenmemek için C:\ProgramData kullan
  let tmpDir = "";
  if (platform === "win32") {
    const systemDrive = process.env.SystemDrive || "C:";
    tmpDir = path.join(systemDrive, "ProgramData", "LikyaPrintTemp");
  } else {
    tmpDir = path.join(os.tmpdir(), "likya-print-temp");
  }

  try {
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
  } catch {
    tmpDir = path.join(os.tmpdir(), "likya-print-temp");
    try { if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true }); } catch {}
  }

  console.log(`[printercekmeApp] Yazdırma isteği alındı. Hedef Yazıcı: "${targetPrinter || 'Varsayılan'}", isPos: ${isPos}, Kopya: ${copies}`);

  try {
    if (platform === "win32") {
      const safeTarget = targetPrinter.replace(/'/g, "''").replace(/"/g, '""');

      let printed = false;
      let printErrorMessage = "";

      // Dosyaları hazırla
      const textContent = text || (html ? extractTextFromHtmlSimple(html) : "");
      const textFile = path.join(tmpDir, `print_${timestamp}.txt`);
      if (textContent) {
        fs.writeFileSync(textFile, "\ufeff" + textContent, "utf8");
      }

      let htmlFile = "";
      let pngFile = "";
      let a4Sayfa = 0;
      if (html) {
        htmlFile = path.join(tmpDir, `print_${timestamp}.html`);
        const isFullDoc = html.trim().startsWith("<!DOCTYPE") || html.trim().startsWith("<html");

        const printStyle = `
  <style>
    @page {
      margin: 0mm !important;
      size: ${isPos ? "80mm auto" : "A4 portrait"};
    }
    *, *::before, *::after {
      box-sizing: border-box !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      color-adjust: exact !important;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: 100% !important;
      background: #ffffff !important;
      color: #000000 !important;
      -webkit-font-smoothing: antialiased;
    }
    ${isPos ? `
    .pos-print-root {
      width: 304px !important;
      max-width: 304px !important;
      margin: 0 !important;
      padding: 0 !important;
      box-sizing: border-box !important;
      text-align: left !important;
    }
    .belge-sablon {
      margin: 0 !important;
      box-sizing: border-box !important;
      page-break-inside: avoid !important;
      text-align: left !important;
    }
    ` : `
    .belge-sablon {
      margin: 0 auto !important;
      box-sizing: border-box !important;
      page-break-inside: avoid !important;
    }
    `}
  </style>`;

        const syncImageScript = `<script>try { document.querySelectorAll('img').forEach(function(img){ img.loading='eager'; img.decoding='sync'; }); } catch(e){}</script>`;
        let fullHtml = "";
        if (isFullDoc) {
          if (html.includes("</head>")) {
            fullHtml = html.replace("</head>", `${printStyle}${syncImageScript}</head>`);
          } else {
            fullHtml = printStyle + syncImageScript + html;
          }
        } else {
          fullHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>${title}</title>
  ${printStyle}
  ${syncImageScript}
</head>
<body style="margin:0;padding:0;background:#ffffff;">
  ${isPos ? `<div class="pos-print-root">${html}</div>` : html}
</body>
</html>`;
        }

        // Edge/Chromium ile piksel piksel birebir önizleme görüntüsü oluştur (80mm POS ve A4 için görsel motor)
        const chromiumPath = findChromiumPath();
        let chromeProfileDir = "";
        if (chromiumPath && isPos) {
          try {
            pngFile = path.join(tmpDir, `print_${timestamp}.png`);

            // Şablonun gerçek yüksekliğini HTML içinden dinamik olarak hesapla (boş beyaz fazlalığı önler)
            let calculatedHeight = 1200;
            const matchH = html.match(/height:\s*([\d.]+)pt/i);
            if (matchH) {
              calculatedHeight = Math.ceil(parseFloat(matchH[1]) * (96 / 72)) + 15;
            } else {
              const matchPx = html.match(/height:\s*([\d.]+)px/i);
              if (matchPx) {
                calculatedHeight = Math.ceil(parseFloat(matchPx[1])) + 15;
              }
            }
            calculatedHeight = Math.max(200, Math.min(3500, calculatedHeight));

            // 1. ÖNCELİK (HIZLI MOTOR): Sürekli açık sıcak Chromium CDP (~40-90 ms)
            const cdpOk = await cdpRenderer.renderPosPng(chromiumPath, fullHtml, calculatedHeight, pngFile);

            // 2. YEDEK: Sıcak CDP üretmediyse mevcut tek seferlik headless Chromium yoluna düş
            if (!cdpOk || !fs.existsSync(pngFile) || fs.statSync(pngFile).size < 1000) {
              fs.writeFileSync(htmlFile, "\ufeff" + fullHtml, "utf8");
              chromeProfileDir = path.join(tmpDir, `chrome_prof_${timestamp}`);
              const fileUrl = "file:///" + path.resolve(htmlFile).replace(/\\/g, "/");

              const runChromiumShot = (headlessFlag) => new Promise((resolve) => {
                const args = [
                  headlessFlag,
                  `--user-data-dir=${chromeProfileDir}`,
                  "--disable-gpu",
                  "--no-sandbox",
                  "--allow-file-access-from-files",
                  "--hide-scrollbars",
                  `--window-size=304,${calculatedHeight}`,
                  "--force-device-scale-factor=2",
                  "--disable-extensions",
                  "--disable-background-networking",
                  "--disable-component-update",
                  "--disable-default-apps",
                  "--disable-sync",
                  "--no-first-run",
                  "--no-default-browser-check",
                  "--mute-audio",
                  "--run-all-compositor-stages-before-draw",
                  "--virtual-time-budget=2000",
                  `--screenshot=${pngFile}`,
                  fileUrl,
                ];
                const child = spawn(chromiumPath, args, {
                  windowsHide: true,
                  stdio: "ignore",
                });
                const timer = setTimeout(() => {
                  try { child.kill(); } catch {}
                  resolve();
                }, 10000);
                child.on("close", () => {
                  clearTimeout(timer);
                  resolve();
                });
                child.on("error", () => {
                  clearTimeout(timer);
                  resolve();
                });
              });

              await runChromiumShot("--headless=new");
              if (!fs.existsSync(pngFile) || fs.statSync(pngFile).size < 1000) {
                await runChromiumShot("--headless");
              }
              try { fs.rmSync(chromeProfileDir, { recursive: true, force: true }); } catch {}
              if (!fs.existsSync(pngFile) || fs.statSync(pngFile).size < 1000) {
                console.warn("[printercekmeApp] Uyarı: POS PNG çıktısı üretilemedi, boyut yetersiz.");
                pngFile = "";
              }
            }
          } catch (e) {
            console.warn("[printercekmeApp] POS PNG oluşturma hatası:", e.message);
            try { if (chromeProfileDir) fs.rmSync(chromeProfileDir, { recursive: true, force: true }); } catch {}
            pngFile = "";
          }
        } else if (chromiumPath && !isPos) {
          // A4: Önce sıcak Chromium CDP (tek oturumda ~150 ms), olmazsa mevcut a4PngUret yedeği
          try {
            const a4PngPath = path.join(tmpDir, `print_${timestamp}_a4.png`);
            let sonuc = await cdpRenderer.renderA4Png(chromiumPath, fullHtml, a4PngPath);
            if (!sonuc) {
              fs.writeFileSync(htmlFile, "\ufeff" + fullHtml, "utf8");
              sonuc = await a4PngUret(chromiumPath, htmlFile, a4PngPath);
            }
            if (sonuc) {
              pngFile = sonuc.png;
              a4Sayfa = sonuc.sayfa;
            }
          } catch {
            pngFile = "";
          }
        } else {
          fs.writeFileSync(htmlFile, "\ufeff" + fullHtml, "utf8");
        }
      }

      const escapedHtmlPath = htmlFile ? htmlFile.replace(/'/g, "''") : "";
      const escapedTextPath = textFile && fs.existsSync(textFile) ? textFile.replace(/'/g, "''") : "";
      const escapedPngPath = pngFile && fs.existsSync(pngFile) ? pngFile.replace(/'/g, "''") : "";
      const numCopies = Math.max(1, Number(copies) || 1);

      const cleanupTempFiles = () => {
        setTimeout(() => {
          if (htmlFile) { try { fs.unlinkSync(htmlFile); } catch {} }
          if (textFile) { try { fs.unlinkSync(textFile); } catch {} }
          if (pngFile) { try { fs.unlinkSync(pngFile); } catch {} }
        }, 5000);
      };

      console.log(`[printercekmeApp] Yerel yazdırma işlemi başlatılıyor: "${targetPrinter || 'Varsayılan'}" (PNG: ${Boolean(pngFile)})`);

      // 1. ÖNCELİK (HIZLI MOTOR): Kalıcı PowerShell GDI İşçisi (~20-60 ms, sıfır cold-start)
      try {
        const workerRes = await gdiWorker.print({
          target: targetPrinter,
          pngPath: pngFile && fs.existsSync(pngFile) ? pngFile : "",
          textPath: textFile && fs.existsSync(textFile) ? textFile : "",
          copies: numCopies,
          isPos,
          a4Sayfa,
          timeoutMs: a4Sayfa > 0 ? 45000 : 12000,
        });
        if (workerRes && workerRes.success) {
          const matchName = (workerRes.printerName || targetPrinter || "Varsayılan Yazıcı").trim();
          const elapsed = Date.now() - timestamp;
          console.log(`[printercekmeApp] ⚡ Hızlı yazdırma BAŞARILI (${elapsed} ms): "${matchName}"`);
          cleanupTempFiles();
          return {
            success: true,
            message: `Fiş "${matchName}" cihazına başarıyla gönderildi.`,
            printerName: matchName,
            elapsedMs: elapsed,
          };
        } else if (workerRes && workerRes.message && workerRes.message.includes("bulunamadı")) {
          cleanupTempFiles();
          return {
            success: false,
            message: workerRes.message,
          };
        }
      } catch (workerErr) {
        console.warn("[printercekmeApp] Kalıcı GDI işçisi yedeğe düşüyor:", workerErr.message);
      }

      // 2. YEDEK: Tek seferlik PowerShell GDI Yazdırma Scripti (eski motor)
      const psScript = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

# Parametreler
$rawTarget = '${safeTarget}'
$htmlPath = '${escapedHtmlPath}'
$textPath = '${escapedTextPath}'
$pngPath = '${escapedPngPath}'
$copies = ${numCopies}
$isPos = ${isPos ? "$true" : "$false"}
$script:a4Sayfa = ${a4Sayfa}

# 1. Hızlı Doğrudan Hedef Yazıcı Doğrulaması (Ağ taraması yapmadan < 1ms)
$exactPrinter = $null
if ($rawTarget -and $rawTarget.Trim() -ne '') {
  try {
    $quickDoc = New-Object System.Drawing.Printing.PrintDocument
    $quickDoc.PrinterSettings.PrinterName = $rawTarget
    if ($quickDoc.PrinterSettings.IsValid) {
      $exactPrinter = $rawTarget
    }
  } catch {}
}

# 2. Eğer hedef doğrudan doğrulanmadıysa sistem yazıcılarını tara
if (-not $exactPrinter) {
  $installed = [System.Drawing.Printing.PrinterSettings]::InstalledPrinters

  function Clean-PName($str) {
    if (-not $str) { return "" }
    $s = $str -replace '\\s*\\([0-9]+\\s*yönlendirildi\\)', ''
    $s = $s -replace '\\s*\\(yönlendirildi\\s*[0-9]+\\)', ''
    $s = $s -replace '\\s*\\([^\\)]*redirected[^\\)]*\\)', ''
    $s = $s -replace '\\s*\\([^\\)]*session[^\\)]*\\)', ''
    $s = $s -replace '[^a-zA-Z0-9]', ''
    return $s.ToLower().Trim()
  }

  function Test-IsVirtual($str) {
    if (-not $str) { return $true }
    $low = $str.ToLower()
    $virts = @("onenote", "pdf", "xps", "fax", "document writer", "root print queue", "anydesk", "teamviewer")
    foreach ($v in $virts) {
      if ($low.IndexOf($v) -ge 0) { return $true }
    }
    return $false
  }

  function Test-IsPos($str) {
    if (-not $str) { return $false }
    if (Test-IsVirtual $str) { return $false }
    $low = $str.ToLower()
    $posKeys = @("pos", "thermal", "termal", "receipt", "fis", "fiş", "80", "58", "xp-", "xprinter", "epson", "bixolon", "hprt", "rp80", "rp-80", "citizen", "star", "sam4s", "zj-", "argox", "zebra", "tsc", "godex", "kuveyt", "hugin", "inter")
    foreach ($k in $posKeys) {
      if ($low.IndexOf($k) -ge 0) { return $true }
    }
    return $false
  }

  if ($rawTarget -and $rawTarget.Trim() -ne '') {
    foreach ($p in $installed) {
      if ($p.Equals($rawTarget, [System.StringComparison]::OrdinalIgnoreCase)) {
        $exactPrinter = $p
        break
      }
    }
    if (-not $exactPrinter) {
      foreach ($p in $installed) {
        if (-not (Test-IsVirtual $p)) {
          if ($p.IndexOf($rawTarget, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or $rawTarget.IndexOf($p, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
            $exactPrinter = $p
            break
          }
        }
      }
    }
    if (-not $exactPrinter) {
      $cleanRaw = Clean-PName $rawTarget
      if ($cleanRaw.Length -ge 3) {
        foreach ($p in $installed) {
          if (-not (Test-IsVirtual $p)) {
            $cleanP = Clean-PName $p
            if ($cleanP -eq $cleanRaw -or $cleanP.IndexOf($cleanRaw) -ge 0 -or $cleanRaw.IndexOf($cleanP) -ge 0) {
              $exactPrinter = $p
              break
            }
          }
        }
      }
    }
  }

  # POS cihazlarını tara
  if ((-not $exactPrinter -or (Test-IsVirtual $exactPrinter)) -and $isPos) {
    foreach ($p in $installed) {
      if (Test-IsPos $p) {
        $exactPrinter = $p
        break
      }
    }
  }

  # İlk fiziksel yazıcıyı seç
  if (-not $exactPrinter) {
    foreach ($p in $installed) {
      if (-not (Test-IsVirtual $p)) {
        $exactPrinter = $p
        break
      }
    }
  }

  if (-not $exactPrinter -or (Test-IsVirtual $exactPrinter)) {
    $allPrintersStr = ($installed -join ', ')
    Write-Output "ERROR: Hedef yazıcı ('$rawTarget') bu bilgisayarda bulunamadı ve fiziksel yazıcı algılanamadı. Sistemdeki yazıcılar: [$allPrintersStr]"
    exit 1
  }
}

# 3. Gerekirse Varsayılan Yazıcı Yap (Eğer zaten varsayılansa bekleme yapma)
try {
  $currentDef = (New-Object System.Drawing.Printing.PrinterSettings).PrinterName
  if ($currentDef -ne $exactPrinter) {
    (New-Object -ComObject WScript.Network).SetDefaultPrinter($exactPrinter)
  }
} catch {}

$spooledSuccess = $false

# 4. YÖNTEM 1: GDI PrintDocument (Chromium PNG veya Metin çıktısı ile doğrudan donanıma baskı)
try {
  $doc = New-Object System.Drawing.Printing.PrintDocument
  $doc.PrinterSettings.PrinterName = $exactPrinter
  if ($doc.PrinterSettings.IsValid) {
    $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController
    $doc.OriginAtMargins = $false
    $doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)

    if ($pngPath -and (Test-Path $pngPath) -and (-not $isPos) -and ($script:a4Sayfa -gt 0)) {
      # A4: tarayıcıda çizilmiş sayfa görüntüsü kâğıda birebir (kenar boşlukları HTML'den)
${a4GdiParcasi()}
    } elseif ($pngPath -and (Test-Path $pngPath)) {
      # Chromium ile render edilmiş birebir fiş görseli (Logo, Çizgi, QR, Bold)
      $script:pngImg = [System.Drawing.Image]::FromFile($pngPath)

      $doc.add_PrintPage({
        param($s, $ev)
        $g = $ev.Graphics
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

        # 80mm fiş kâğıdı: soldan ~2mm (8.0) boşluk bırakarak başlar ve sağdan taşmadan sığar
        $leftOffset = 8.0
        $availW = [float]$ev.PageBounds.Width
        if ($availW -le 50 -or $availW -gt 320) { $availW = 283.0 }
        $targetW = [float]($availW - $leftOffset)
        $scale = $targetW / [float]$script:pngImg.Width
        $targetH = [float]($script:pngImg.Height * $scale)

        # Fiş soldan ~2mm (8.0) ve kesim payı için üstten (2.0) başlar
        $destRect = New-Object System.Drawing.RectangleF($leftOffset, 2.0, $targetW, $targetH)
        $srcRect = New-Object System.Drawing.RectangleF(0.0, 0.0, [float]$script:pngImg.Width, [float]$script:pngImg.Height)

        $g.DrawImage($script:pngImg, $destRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
        $ev.HasMorePages = $false
      })
      for ($c = 0; $c -lt $copies; $c++) {
        $doc.Print()
      }
      $script:pngImg.Dispose()
      $doc.Dispose()
      $spooledSuccess = $true
    } elseif ($textPath -and (Test-Path $textPath)) {
      # GDI Doğrudan Metin Baskısı
      $script:lines = [System.IO.File]::ReadAllLines($textPath, [System.Text.Encoding]::UTF8)
      if ($script:lines.Count -gt 0) {
        $script:font = New-Object System.Drawing.Font("Consolas", 8.5, [System.Drawing.FontStyle]::Bold)
        $script:brush = [System.Drawing.Brushes]::Black
        $script:lineIdx = 0
        $doc.add_PrintPage({
          param($sender, $ev)
          $g = $ev.Graphics
          $lineHeight = $script:font.GetHeight($g) + 1.2
          $y = 8.0
          $x = 14.0
          while ($script:lineIdx -lt $script:lines.Count) {
            $curLine = $script:lines[$script:lineIdx]
            if ($curLine -ne $null) {
              $g.DrawString($curLine, $script:font, $script:brush, $x, $y)
            }
            $y += $lineHeight
            $script:lineIdx++
          }
          $ev.HasMorePages = $false
        })
        for ($c = 0; $c -lt $copies; $c++) {
          $script:lineIdx = 0
          $doc.Print()
        }
        $doc.Dispose()
        $script:font.Dispose()
        $spooledSuccess = $true
      }
    }
  }
} catch {
  Write-Warning ("GDI PrintDocument hatası: " + $_.Exception.Message)
}

# 5. YÖNTEM 2 (Yedek): Out-Printer doğrudan spooler
if (-not $spooledSuccess -and $textPath -and (Test-Path $textPath)) {
  try {
    Get-Content -Raw -Encoding UTF8 $textPath | Out-Printer -Name $exactPrinter
    $spooledSuccess = $true
  } catch {}
}

if ($spooledSuccess) {
  Write-Output "SUCCESS: $exactPrinter"
  exit 0
}

Write-Output "ERROR: '$exactPrinter' yazıcısına yazdırma komutu gönderilemedi."
exit 1
`;

      try {
        const { stdout, stderr } = await runPowerShellHidden(psScript, a4Sayfa > 0 ? 45000 : 10000);
        const combined = (stdout || "") + "\n" + (stderr || "");
        if (combined.includes("SUCCESS")) {
          printed = true;
          const matchName = combined.match(/SUCCESS:\s*(.+)/)?.[1]?.trim() || targetPrinter;
          console.log(`[printercekmeApp] Yazdırma BAŞARILI: "${matchName || 'Varsayılan'}"`);
          return {
            success: true,
            message: `Fiş "${matchName || targetPrinter || 'Varsayılan Yazıcı'}" cihazına başarıyla gönderildi.`,
            printerName: matchName || targetPrinter,
          };
        } else if (combined.includes("ERROR")) {
          printed = false;
          printErrorMessage = combined.match(/ERROR:\s*(.+)/)?.[1]?.trim() || stderr.trim() || stdout.trim() || "Yazıcı hatası";
          console.warn(`[printercekmeApp] Yazdırma BAŞARISIZ: ${printErrorMessage}`);
          return {
            success: false,
            message: printErrorMessage,
          };
        } else {
          printed = false;
          printErrorMessage = stderr ? stderr.trim() : (stdout ? stdout.trim() : "Yazıcıdan yanıt alınamadı.");
          console.warn(`[printercekmeApp] Beklenmeyen çıktı: ${printErrorMessage}`);
          return {
            success: false,
            message: printErrorMessage,
          };
        }
      } catch (runErr) {
        console.warn("[printercekmeApp] PowerShell yazdırma hatası:", runErr.message);
        printErrorMessage = runErr.message;
        return {
          success: false,
          message: printErrorMessage,
        };
      } finally {
        setTimeout(() => {
          if (htmlFile) { try { fs.unlinkSync(htmlFile); } catch {} }
          if (textFile) { try { fs.unlinkSync(textFile); } catch {} }
          if (pngFile) { try { fs.unlinkSync(pngFile); } catch {} }
        }, 5000);
      }
    } else {
      // macOS / Linux Ortamı
      const targetArg = targetPrinter ? `-d "${targetPrinter.split(/[\\/]/).pop()}"` : "";
      const textContent = text || (html ? extractTextFromHtmlSimple(html) : "");
      const tmpFile = path.join(tmpDir, `print_${timestamp}.${html ? "html" : "txt"}`);
      fs.writeFileSync(tmpFile, html || textContent, "utf8");

      await execAsync(`lp ${targetArg} -n ${Number(copies) || 1} "${tmpFile}"`, { timeout: 10000 });
      setTimeout(() => { try { fs.unlinkSync(tmpFile); } catch {} }, 6000);

      return {
        success: true,
        message: `Fiş "${targetPrinter || 'Varsayılan Yazıcı'}" cihazına başarıyla gönderildi.`,
        printerName: targetPrinter,
      };
    }
  } catch (err) {
    console.error("[printercekmeApp] Yazdırma hatası:", err);
    return { success: false, message: `Yazıcı hatası: ${err.message}` };
  }
}

let printQueue = Promise.resolve();
let queuedJobCount = 0;

async function executePrintJob(job) {
  queuedJobCount++;
  const runJob = async () => {
    const { title = "Fiş", printerName, targetDevice, copies = 1 } = job || {};
    const targetPrinter = (printerName || targetDevice || "").trim();
    broadcastLog(`📄 Fiş yazdırma başlatıldı: "${title}" -> Hedef Yazıcı: "${targetPrinter || 'Varsayılan Yazıcı'}" (Kopya: ${copies})`);

    const result = await executePrintJobInternal(job);
    if (result.success) {
      const msInfo = result.elapsedMs ? ` (${result.elapsedMs} ms)` : "";
      broadcastLog(`✅ Fiş başarıyla yazdırıldı${msInfo} -> Yazıcı: "${result.printerName || targetPrinter || 'Varsayılan Yazıcı'}"`);
    } else {
      broadcastLog(`❌ Yazdırma hatası: ${result.message}`);
    }
    queuedJobCount = Math.max(0, queuedJobCount - 1);
    return result;
  };

  // Sonucu kullanıcıya 0 ms gecikmeyle anında döndür; yalnızca kuyrukta bekleyen başka bir fiş varsa
  // bir sonraki iş başlamadan önce yazıcının kesim payı için 100 ms nefes bırak
  const jobPromise = printQueue.then(runJob, runJob);
  printQueue = jobPromise.then(
    () => (queuedJobCount > 0 ? new Promise((r) => setTimeout(r, 100)) : undefined),
    () => undefined
  );
  return jobPromise;
}

// ─── HTTP Endpoints ─────────────────────────────────────────────────────────
app.post(["/api/print", "/print"], async (req, res) => {
  const result = await executePrintJob(req.body);
  if (result.success) {
    return res.json(result);
  } else {
    return res.status(500).json(result);
  }
});

// ─── HTTP & WebSocket Sunucusu ──────────────────────────────────────────────
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  console.log("[printercekmeApp] Yeni WebSocket istemcisi bağlandı.");

  // İlk bağlantıda sürüm bilgisini bildir
  try {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({
        action: "agent_info",
        service: "printercekmeApp",
        version: CURRENT_VERSION,
        platform: os.platform(),
      }));
    }
  } catch {}

  let isPrinting = false;

  const sendPrinters = async (force = false) => {
    try {
      // Önbellekte liste varsa HEMEN ANINDA gönder (PowerShell beklemesi 0 ms)
      if (printerCache.list && printerCache.list.length > 0 && ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(printerCache.list));
      }
      // Yazdırma işlemi devam ediyorsa veya önbellek yeniyse gereksiz arka plan taraması yapma
      const now = Date.now();
      if (!isPrinting && (force || !printerCache.list || printerCache.list.length === 0 || (now - printerCache.lastUpdated >= 60000))) {
        const list = await getSystemPrinters(force);
        if (ws.readyState === ws.OPEN && !isPrinting) {
          ws.send(JSON.stringify(list || []));
        }
      }
    } catch (err) {
      if (ws.readyState === ws.OPEN && !isPrinting && (!printerCache.list || printerCache.list.length === 0)) {
        ws.send(JSON.stringify([]));
      }
    }
  };

  // 1. ÖNCELİKLE MESAJ DİNLENİR (Bağlantı anında gönderilen print isteğini ASLA kaçırmamak için!)
  ws.on("message", async (data) => {
    try {
      const text = data ? (Buffer.isBuffer(data) ? data.toString("utf8") : String(data)).trim() : "";
      if (text.startsWith("{")) {
        const msg = JSON.parse(text);
        if (msg.action === "console_registered") {
          ws.isConsoleWindow = true;
          activeConsoleClients.add(ws);
          try {
            ws.send(JSON.stringify({ action: "logs_history", logs: recentLogs }));
            if (printerCache.list && printerCache.list.length > 0) {
              ws.send(JSON.stringify(printerCache.list));
            }
          } catch {}
          return;
        }

        if (msg.action === "get_printers") {
          await sendPrinters(true);
          return;
        }

        if (msg.action === "update" || msg.type === "UPDATE") {
          console.log(`[printercekmeApp] WebSocket üzerinden güncelleme komutu alındı: ${msg.downloadUrl || 'Varsayılan URL'}`);
          const url = msg.downloadUrl || "https://developer.likyakuyum.com/PrinterAgent.exe";
          const updateRes = await performSelfUpdate(url, msg.version);
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ action: "update_result", ...updateRes }));
          }
          return;
        }

        if (msg.action === "get_version" || msg.action === "version") {
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ action: "agent_info", version: CURRENT_VERSION, service: "printercekmeApp" }));
          }
          return;
        }

        if (msg.action === "print" || msg.type === "PRINT") {
          isPrinting = true;
          console.log(`[printercekmeApp] WebSocket üzerinden yazdırma komutu alındı: "${msg.printerName || msg.targetDevice || 'Varsayılan'}"`);
          const result = await executePrintJob(msg);
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ action: "print_result", jobId: msg.jobId || "", ...result }));
          }
          for (const client of activeConsoleClients) {
            try {
              if (client !== ws && client.readyState === 1) {
                client.send(JSON.stringify({ action: "print_result", ...result }));
              }
            } catch {}
          }
          return;
        }
      }
    } catch (msgErr) {
      console.warn("[printercekmeApp] Gelen mesaj ayrıştırılamadı:", msgErr.message);
    }
    await sendPrinters();
  });

  ws.on("close", () => {
    if (ws.isConsoleWindow) {
      activeConsoleClients.delete(ws);
      console.log("[printercekmeApp] Konsol penceresi kapatıldı. Arka plan servisi kesintisiz çalışmaya devam ediyor.");
    } else {
      console.log("[printercekmeApp] WebSocket istemcisi ayrıldı.");
    }
  });

  // 2. İlk yazıcı listesini arka planda asenkron gönder (await etmeden, listener aktifken)
  sendPrinters();
});

// ─── Windows Özel Protokol Kaydı (likyaprint://) ───────────────────────────
// Web sitesinde fiş yazdır butonuna basıldığında eğer servis kapalıysa tarayıcının servisi anında açmasını sağlar
function registerProtocolHandler() {
  if (os.platform() !== "win32") return;
  try {
    const currentExec = process.pkg ? process.execPath : process.argv[1];
    if (!currentExec || (!currentExec.endsWith(".exe") && !process.pkg)) return;
    const escaped = currentExec.replace(/"/g, '\\"');
    const cmds = [
      `reg add "HKCU\\Software\\Classes\\likyaprint" /ve /t REG_SZ /d "URL:Likya Print Protocol" /f`,
      `reg add "HKCU\\Software\\Classes\\likyaprint" /v "URL Protocol" /t REG_SZ /d "" /f`,
      `reg add "HKCU\\Software\\Classes\\likyaprint\\shell\\open\\command" /ve /t REG_SZ /d "\\"${escaped}\\"" /f`,
    ];
    for (const c of cmds) {
      exec(c, { windowsHide: true }, () => {});
    }
  } catch {}
}

// ─── Windows Otomatik Başlangıç (Startup) Ayarı ───────────────────────────
function setupWindowsAutoStart() {
  if (os.platform() !== "win32") return;
  try {
    const currentExec = process.pkg ? process.execPath : process.argv[1];
    if (!currentExec || (!currentExec.endsWith(".exe") && !process.pkg)) {
      return;
    }
    const exeDir = path.dirname(currentExec);

    // 1. Kayıt defteri (Registry HKCU Run key)
    const regCmd = `reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v "LikyaPrinterAgent" /t REG_SZ /d "\\"${currentExec}\\"" /f`;
    exec(regCmd, { windowsHide: true }, (err) => {
      if (err) {
        console.warn("[printercekmeApp] Otomatik başlangıç kayıt defteri uyarısı:", err.message);
      } else {
        console.log(`[printercekmeApp] Otomatik başlangıç kayıt defterine eklendi: ${currentExec}`);
      }
    });

    // 2. Windows Başlangıç Klasörüne .bat başlatıcı (%APPDATA%\...\Startup)
    const appData = process.env.APPDATA;
    if (appData) {
      const startupDir = path.join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
      if (fs.existsSync(startupDir)) {
        const batPath = path.join(startupDir, "LikyaPrinterAgent.bat");
        const batContent = `@echo off\r\nstart "Likya ERP - Yazici Servisi" /d "${exeDir}" "${currentExec}"\r\n`;
        try {
          fs.writeFileSync(batPath, batContent, "utf8");
          console.log(`[printercekmeApp] Başlangıç klasörü başlatıcısı oluşturuldu: ${batPath}`);
        } catch (batErr) {
          console.warn("[printercekmeApp] Başlangıç bat oluşturulamadı:", batErr.message);
        }
      }
    }

    // 3. Windows Görev Zamanlayıcısı (Logon anında en yüksek yetkiyle açılması için)
    const schCmd = `schtasks /create /tn "LikyaPrinterAgent" /tr "\\"${currentExec}\\"" /sc onlogon /f /rl highest`;
    exec(schCmd, { windowsHide: true }, () => {});

    // 4. Özel Protokol Kaydı (likyaprint://)
    registerProtocolHandler();
  } catch (e) {
    console.warn("[printercekmeApp] Başlangıç ayarı hatası:", e.message);
  }
}

// ─── Windows Sistem Tepsisi (System Tray / Bildirim Alanı) Entegrasyonu ──────
function startSystemTray() {
  if (os.platform() !== "win32") return;

  const currentExec = process.pkg ? process.execPath : process.argv[1];
  const exeDir = path.dirname(currentExec);

  const psScript = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$win32 = Add-Type -Name Win32 -Namespace Native -PassThru -MemberDefinition '
    [DllImport("Kernel32.dll")] public static extern IntPtr GetConsoleWindow();
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, Int32 nCmdShow);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
'

# Find parent console window handle (konsolu gizlemiyoruz, açık kalır)
$parentPid = ${process.pid}
$hwnd = [IntPtr]::Zero
try {
    $parentProc = [System.Diagnostics.Process]::GetProcessById($parentPid)
    $hwnd = $parentProc.MainWindowHandle
} catch {}
if ($hwnd -eq [IntPtr]::Zero) {
    $hwnd = [Native.Win32]::GetConsoleWindow()
}

# Create NotifyIcon
$notify = New-Object System.Windows.Forms.NotifyIcon

# Gold Likya Kuyum printer badge icon in memory (32x32)
try {
    $bmp = New-Object System.Drawing.Bitmap 32, 32
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

    # Gold circle background
    $brushGold = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(212, 175, 55))
    $g.FillEllipse($brushGold, 1, 1, 30, 30)

    # Dark printer body
    $brushDark = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(15, 23, 42))
    $g.FillRectangle($brushDark, 7, 12, 18, 12)

    # Top paper sheet (white)
    $brushWhite = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
    $g.FillRectangle($brushWhite, 10, 6, 12, 7)

    # Printed paper output slot
    $g.FillRectangle($brushWhite, 9, 21, 14, 5)

    # Status LED dot (green)
    $brushGreen = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(16, 185, 129))
    $g.FillEllipse($brushGreen, 20, 14, 3, 3)

    $hIcon = $bmp.GetHicon()
    $notify.Icon = [System.Drawing.Icon]::FromHandle($hIcon)
} catch {
    $notify.Icon = [System.Drawing.SystemIcons]::Application
}

$notify.Text = "Likya ERP - Yazıcı Servisi (v${CURRENT_VERSION})"
$notify.Visible = $true

# Context Menu
$menu = New-Object System.Windows.Forms.ContextMenuStrip

$itemHeader = $menu.Items.Add("Likya ERP - Yazıcı Servisi (v${CURRENT_VERSION})")
$itemHeader.Enabled = $false
try {
    $itemHeader.Font = New-Object System.Drawing.Font($menu.Font, [System.Drawing.FontStyle]::Bold)
} catch {}

$itemStatus = $menu.Items.Add("● Durum: Aktif (Port: ${PORT})")
$itemStatus.Enabled = $false

$menu.Items.Add("-") | Out-Null

$itemConsole = $menu.Items.Add("🖥️ Konsol Ekranını Öne Getir")
$itemConsole.add_Click({
    try {
        $p = [System.Diagnostics.Process]::GetProcessById($parentPid)
        if ($p -and $p.MainWindowHandle -ne [IntPtr]::Zero) {
            [Native.Win32]::ShowWindow($p.MainWindowHandle, 9)
            [Native.Win32]::SetForegroundWindow($p.MainWindowHandle)
        }
    } catch {}
})

$itemOpen = $menu.Items.Add("🖨️ Yazıcı Paneli (Web)")
$itemOpen.add_Click({
    try {
        [System.Diagnostics.Process]::Start("http://127.0.0.1:${PORT}") | Out-Null
    } catch {}
})

$itemTest = $menu.Items.Add("📄 Test Çıktısı Al")
$itemTest.add_Click({
    try {
        $wc = New-Object System.Net.WebClient
        $wc.Headers.Add("Content-Type", "application/json")
        $wc.UploadString("http://127.0.0.1:${PORT}/api/test-print", "{}") | Out-Null
        $notify.ShowBalloonTip(3000, "Likya ERP", "Test çıktısı varsayılan yazıcıya gönderildi.", [System.Windows.Forms.ToolTipIcon]::Info)
    } catch {
        $notify.ShowBalloonTip(3000, "Likya ERP", "Test çıktısı alınamadı.", [System.Windows.Forms.ToolTipIcon]::Warning)
    }
})

$menu.Items.Add("-") | Out-Null

$itemAutostart = $menu.Items.Add("✔ Bilgisayar Açılışında Otomatik Başlat (Aktif)")
$itemAutostart.Enabled = $false

$menu.Items.Add("-") | Out-Null

$script:isManualExit = $false

$itemExit = $menu.Items.Add("Çıkış (Servisi Kapat)")
$itemExit.add_Click({
    $script:isManualExit = $true
    $notify.Visible = $false
    $notify.Dispose()
    try {
        $wc = New-Object System.Net.WebClient
        $wc.DownloadString("http://127.0.0.1:${PORT}/api/exit") | Out-Null
    } catch {}
    try { [System.Diagnostics.Process]::GetProcessById($parentPid).Kill() } catch {}
    [System.Windows.Forms.Application]::Exit()
})

$notify.ContextMenuStrip = $menu

# Double click brings console to front
$notify.add_DoubleClick({
    try {
        $p = [System.Diagnostics.Process]::GetProcessById($parentPid)
        if ($p -and $p.MainWindowHandle -ne [IntPtr]::Zero) {
            [Native.Win32]::ShowWindow($p.MainWindowHandle, 9)
            [Native.Win32]::SetForegroundWindow($p.MainWindowHandle)
        }
    } catch {}
    try {
        [System.Diagnostics.Process]::Start("http://127.0.0.1:${PORT}") | Out-Null
    } catch {}
})

# Show balloon tip on startup
try {
    $notify.BalloonTipTitle = "Likya ERP Yazıcı Servisi"
    $notify.BalloonTipText = "Yazıcı servisi Port ${PORT}'da aktif. Fişler kesintisiz yazdırılır."
    $notify.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::Info
    $notify.ShowBalloonTip(3000)
} catch {}

# Parent process watchdog timer: Ana konsol kapandığında tepsiyi temizle ve çık
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.add_Tick({
    $isRunning = $false
    try {
        $p = [System.Diagnostics.Process]::GetProcessById($parentPid)
        if (-not $p.HasExited) {
            $isRunning = $true
        }
    } catch {
        $isRunning = $false
    }

    if (-not $isRunning) {
        $notify.Visible = $false
        $notify.Dispose()
        [System.Windows.Forms.Application]::Exit()
    }
})
$timer.Start()

[System.Windows.Forms.Application]::Run()
`;

  const b64 = Buffer.from(psScript, "utf16le").toString("base64");
  const systemRoot = process.env.SystemRoot || "C:\\Windows";
  const psPath = `${systemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;

  const trayProc = spawn(psPath, ["-NoProfile", "-NonInteractive", "-STA", "-WindowStyle", "Hidden", "-EncodedCommand", b64], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"],
  });
  activeTrayProc = trayProc;

  trayProc.stdout.on("data", (data) => {
    const msg = data.toString("utf8").trim();
    if (msg.includes("ACTION:EXIT")) {
      console.log("[printercekmeApp] Sistem tepsisinden çıkış komutu alındı. Kapatılıyor...");
      process.exit(0);
    }
  });

  trayProc.on("error", (err) => {
    console.warn("[printercekmeApp] Sistem tepsisi başlatma uyarısı:", err.message);
  });

  process.on("exit", () => {
    try { cdpRenderer.shutdown(); } catch {}
    try { gdiWorker.shutdown(); } catch {}
    try { trayProc.kill(); } catch {}
  });
}

function checkExistingService() {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${PORT}/status`, { timeout: 600 }, (res) => {
      if (res.statusCode === 200) {
        resolve(true);
      } else {
        resolve(false);
      }
    });
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      try { req.destroy(); } catch {}
      resolve(false);
    });
  });
}

function startServer() {
  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.log(`[printercekmeApp] Port ${PORT} kullanımda (zaten çalışan aktif bir servis var). Bu kopya sessizce kapanıyor.`);
      process.exit(0);
      return;
    }
    console.error("[printercekmeApp] Sunucu hatası:", err);
  });

  server.listen(PORT, HOST, () => {
    console.log(`================================================================`);
    console.log(`🖨️  Likya ERP - Yerel Yazıcı Köprüsü Aktif! (v${CURRENT_VERSION})`);
    console.log(`📡 HTTP Endpoint : http://${HOST}:${PORT}/api/printers`);
    console.log(`🔌 WebSocket     : ws://${HOST}:${PORT}`);
    console.log(`💻 İşletim Sistemi: ${os.platform()} (${os.arch()})`);
    console.log(`🔄 Otomatik Başlangıç: Aktif (Windows açılışında otomatik başlar)`);
    console.log(`🔄 Otomatik Güncelleme: Aktif (v${CURRENT_VERSION} - likyakuyum.com / likyaerp.com)`);
    console.log(`================================================================`);
    // Başlangıçta yazıcı listesini ve durumlarını arka planda ısıt (cache warm-up)
    getSystemPrinters(true).then((list) => {
      console.log(`📋 Algılanan Sistem Yazıcıları (${list.length} adet):`);
      list.forEach((p, idx) => {
        const def = p.isDefault ? " [VARSAYILAN]" : "";
        console.log(`   ${idx + 1}. ${p.name || p}${def} (Durum: ${p.status || 'Hazır'})`);
      });
      console.log("================================================================");
      console.log("🟢 Servis hazır. Yazdırma istekleri canlı olarak dinleniyor...\n");
    }).catch(() => {});
    // Windows başlangıç ve sistem tepsisi (System Tray) entegrasyonu
    setupWindowsAutoStart();
    startSystemTray();

    // Hızlı baskı motorlarını (kalıcı GDI işçisi + sıcak Chromium CDP) arka planda önceden ısıt
    if (os.platform() === "win32") {
      setTimeout(() => {
        gdiWorker.ensureStarted().catch(() => {});
        const chr = findChromiumPath();
        if (chr) {
          cdpRenderer.ensureStarted(chr).catch(() => {});
        }
      }, 600);
    }
  });
}

async function main() {
  // 1. Zaten arka planda çalışan ve yanıt veren bir PrinterAgent var mı?
  const isAlreadyRunning = await checkExistingService();
  if (isAlreadyRunning) {
    // Port 9100'da servis zaten aktif ve yanıt veriyor!
    // Asla taskkill çağırma, port çakışması yaratma.
    // Mevcut servise konsolunu öne getirmesi için /api/wake sinyali gönder.
    try {
      const wakeReq = http.request({
        hostname: "127.0.0.1",
        port: PORT,
        path: "/api/wake",
        method: "GET",
        timeout: 1000,
      });
      wakeReq.on("error", () => {});
      wakeReq.end();
    } catch {}
    // İkinci kopya pencere açıp kapatmadan veya çakışmadan sessizce çıkar
    setTimeout(() => {
      process.exit(0);
    }, 150);
    return;
  }

  // 2. Servis çalışmıyorsa başlat
  startServer();
}

main();

