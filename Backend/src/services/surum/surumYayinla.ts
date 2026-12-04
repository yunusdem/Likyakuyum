import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import sql from "mssql";
import { env } from "../../config/env.config.js";
import { getAdminPool } from "../../config/adminDb.config.js";
import { AyarSqlRepository } from "../../models/admin/ayarSql.repository.js";
import { AdminLogSqlRepository } from "../../models/admin/adminLogSql.repository.js";
import { trZaman } from "../../utils/zaman.utils.js";
import { ZipYazici, klasorEkle } from "../../utils/zip.js";
import { klasorKopyala } from "../../utils/dosya.utils.js";
import { enYuksekGoc, gocDosyalari, gocKlasoru, semaGocUygula } from "../semaGoc.service.js";
import { kd, klonIle, klonYapilandirildiMi } from "../admin/klon.service.js";
import { sablonUrunleriniTemizle, urunTemizligiMetni } from "../admin/sablonTemizligi.js";
import { butunlukListesiUret, paketImzala, sha256Dosya } from "./paketImza.js";
import { DestekService } from "../destek/destek.service.js";

/**
 * Sürüm yayınlama (docs/BULUT_VE_EXE_LISANS_YOL_HARITASI.md, 6.6 · K10, K20). Merkez sunucuda her deploy'dan sonra:
 * 1) uygulama paketi hazırlanır: backend (dist, migrations, üretim node_modules, package.json, SURUM, BUTUNLUK.json) + web (arayüz),
 * 2) ZIP'in özeti merkez anahtarıyla imzalanır, ADM_SURUM'a kaydedilir (kurulumlar bir sonraki bildirimde görür),
 * 3) şema göçleri şablona ve tüm bulut firmalarına uygulanır, şablon yedeği yenilenir.
 */

export interface YayinSecenekleri {
  backendKok: string;
  webKok: string;
  surumKlasoru?: string;
  not?: string | null;
  /** npm ci yerine mevcut node_modules kopyalanır (çevrimdışı / deneme) */
  mevcutModuller?: boolean;
  /** Veritabanına yazmadan yalnız paketi üretir (deneme) */
  kuru?: boolean;
  /** Şablon ve bulut firmalarına göç uygulanmaz */
  semaAtla?: boolean;
  log?: (m: string) => void;
}

export interface YayinSonucu {
  surum: string;
  zip: string;
  boyut: number;
  sha256: string;
  imza: string;
  dosyaSayisi: number;
  sema: { hedef: number; sablon?: string; yonetim?: string; firmalar: { firmaKodu: string; sonuc: string }[] };
}

/** 1.0.0+20261006.153012 (Türkiye saati; aynı dakikada iki yayın çakışmasın diye saniyeli) */
export const surumAdi = (pkgSurum: string, an = new Date()): string => {
  const z = trZaman(an);
  const sn = String(an.getUTCSeconds()).padStart(2, "0");
  return `${pkgSurum}+${z.gun.replace(/-/g, "")}.${String(z.saat).padStart(2, "0")}${String(z.dakika).padStart(2, "0")}${sn}`;
};

// fs.cpSync yerine (bkz. utils/dosya.utils.ts); bağlantı klasörlerinin içeriği alınır
const kopyala = (kaynak: string, hedef: string) => klasorKopyala(kaynak, hedef);

export const surumYayinla = async (s: YayinSecenekleri): Promise<YayinSonucu> => {
  const log = s.log ?? (() => undefined);
  if (!env.LISANS_OZEL_ANAHTAR) throw new Error("LISANS_OZEL_ANAHTAR tanımlı değil (npm run lisans-anahtar).");
  if (!fs.existsSync(path.join(s.backendKok, "dist", "server.js"))) throw new Error("Backend derlenmemiş: önce npm run build.");
  if (!fs.existsSync(path.join(s.webKok, "index.html"))) throw new Error(`Arayüz derlenmemiş: ${s.webKok}\\index.html yok (kökte npm run build).`);

  const pkg = JSON.parse(fs.readFileSync(path.join(s.backendKok, "package.json"), "utf8"));
  const surum = surumAdi(String(pkg.version || "1.0.0"));
  const klasor = s.surumKlasoru || (await AyarSqlRepository.oku("SURUM_KLASORU"));
  const hazirlik = path.join(klasor, "hazirlik", surum.replace(/[^A-Za-z0-9.+-]/g, "_"));
  const be = path.join(hazirlik, "backend");
  fs.rmSync(hazirlik, { recursive: true, force: true });
  fs.mkdirSync(be, { recursive: true });

  try {
    log(`Sürüm ${surum} hazırlanıyor…`);
    kopyala(path.join(s.backendKok, "dist"), path.join(be, "dist"));
    kopyala(path.join(s.backendKok, "migrations"), path.join(be, "migrations"));
    // Belge ve rapor şablonları çalışma anında okunur (services/belge/belgeMotor.ts)
    for (const k of ["belge", "rapor"]) {
      if (fs.existsSync(path.join(s.backendKok, k))) {
        klasorKopyala(path.join(s.backendKok, k), path.join(be, k), (f) => !f.toLowerCase().endsWith(".md"));
      }
    }
    fs.copyFileSync(path.join(s.backendKok, "package.json"), path.join(be, "package.json"));
    fs.writeFileSync(path.join(be, "SURUM"), surum, "utf8");

    if (s.mevcutModuller) {
      log("node_modules kopyalanıyor (mevcut)…");
      kopyala(path.join(s.backendKok, "node_modules"), path.join(be, "node_modules"));
    } else {
      log("Üretim bağımlılıkları kuruluyor (npm ci --omit=dev)…");
      fs.copyFileSync(path.join(s.backendKok, "package-lock.json"), path.join(be, "package-lock.json"));
      const r = spawnSync("npm", ["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], {
        cwd: be,
        shell: true,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
      });
      if (r.status !== 0) throw new Error(`npm ci başarısız: ${(r.stderr || r.stdout || "").slice(-800)}`);
      fs.rmSync(path.join(be, "package-lock.json"), { force: true });
    }

    log("Bütünlük listesi imzalanıyor…");
    const liste = await butunlukListesiUret(be, surum, env.LISANS_OZEL_ANAHTAR);
    fs.writeFileSync(path.join(be, "BUTUNLUK.json"), JSON.stringify(liste), "utf8");

    fs.mkdirSync(klasor, { recursive: true });
    const zipYolu = path.join(klasor, `${surum}.zip`);
    log("ZIP yazılıyor…");
    const zip = new ZipYazici(zipYolu);
    let adet = await klasorEkle(zip, be, "backend");
    adet += await klasorEkle(zip, s.webKok, "web", (g) => g.toLowerCase() === "web.config");
    // Kurulum betikleri (güncelleyici, planlayıcı): program açılınca kurulumun araclar klasörüne yazılır
    // (services/kurulum/guncelleyici.ts betikleriEsitle); yoksa betik düzeltmeleri yalnız yeniden kurulumla ulaşıyordu
    const betikler = path.resolve(s.backendKok, "..", "kurulum", "betikler");
    if (fs.existsSync(betikler)) adet += await klasorEkle(zip, betikler, "araclar");
    await zip.bitir();

    const sha256 = await sha256Dosya(zipYolu);
    const imza = paketImzala(surum, sha256, env.LISANS_OZEL_ANAHTAR);
    const boyut = fs.statSync(zipYolu).size;
    const sonuc: YayinSonucu = { surum, zip: zipYolu, boyut, sha256, imza, dosyaSayisi: adet, sema: { hedef: enYuksekGoc(), firmalar: [] } };

    if (!s.kuru && !s.semaAtla) sonuc.sema = await semaYay(log);
    if (!s.kuru) {
      const pool = await getAdminPool();
      await pool
        .request()
        .input("surum", sql.VarChar(30), surum)
        .input("yol", sql.NVarChar(400), zipYolu)
        .input("boyut", sql.BigInt, boyut)
        .input("sha", sql.Char(64), sha256)
        .input("imza", sql.VarChar(200), imza)
        .input("sema", sql.Int, enYuksekGoc())
        .input("not", sql.NVarChar(2000), s.not ?? null)
        .query(`INSERT INTO dbo.ADM_SURUM (SURUM, DOSYA_YOLU, BOYUT, SHA256, IMZA, SEMA_SURUMU, NOTLAR) VALUES (@surum, @yol, @boyut, @sha, @imza, @sema, @not)`);
      await AdminLogSqlRepository.islemLogu({ adminId: null, islem: "SURUM_YAYINLANDI", hedefTur: "SURUM", hedefId: surum, yeni: { boyut, dosya: adet, sema: sonuc.sema } });
      await DestekService.surumTaslagi(surum, s.not ?? null); // K10: admin panelinde taslak bildirim
    }
    return sonuc;
  } finally {
    fs.rmSync(hazirlik, { recursive: true, force: true });
  }
};

/**
 * Şablonu (LIKYA_SABLON) günceller: göçler + şablonda kalmış barkodlu ürünlerin silinmesi (sablonTemizligi.ts; şablon R2016_dvz'den
 * kurulurken ürünler "tanım" sayılıp bırakılmıştı). Biri bir şey değiştirdiyse şablon yedeği (yeni firmalar ve kurulum paketi ondan açılır)
 * yenilenir. Dönen metin dağıtım günlüğüne yazılır.
 */
export const sablonuGuncelle = async (dosyalar = gocDosyalari()): Promise<string> => {
  const r = await klonIle("LIKYA_SABLON", async (pool) => ({ goc: await semaGocUygula(pool, dosyalar), urun: await sablonUrunleriniTemizle(pool) }));
  const degisti = [
    ...(r.goc.uygulanan.length ? [r.goc.uygulanan.join(", ")] : []),
    ...(r.urun.length ? [`şablondan barkodlu ürün silindi: ${urunTemizligiMetni(r.urun)}`] : []),
  ];
  if (!degisti.length) return "güncel";
  const yedek = await AyarSqlRepository.oku("SABLON_YEDEK_DOSYASI");
  await klonIle("master", (pool) =>
    pool.request().input("yol", sql.NVarChar(400), yedek).query(`BACKUP DATABASE ${kd("LIKYA_SABLON")} TO DISK = @yol WITH INIT, FORMAT, CHECKSUM`)
  );
  return `güncellendi (${degisti.join("; ")}), yedek yenilendi`;
};

/** Göçleri şablona ve bulut firmalarına uygular, şablon yedeğini yeniler. Bir firmadaki hata diğerlerini durdurmaz. */
export const semaYay = async (log: (m: string) => void = () => undefined): Promise<YayinSonucu["sema"]> => {
  const dosyalar = gocDosyalari();
  const sonuc: YayinSonucu["sema"] = { hedef: enYuksekGoc(dosyalar), firmalar: [] };
  if (!klonYapilandirildiMi()) {
    sonuc.sablon = "atlandı (klonlama hesabı yok)";
    return sonuc;
  }
  // Test ortamı (likyakuyum.com) ortak LIKYA_SABLON'a ve onun .bak yedeğine dokunmaz: şablon canlının yeni firma kaynağıdır,
  // onaylanmamış göç oraya yazılmasın (docs/CANLI_TEST_AYRIMI_YOL_HARITASI.md)
  if (env.ORTAM === "test") {
    sonuc.sablon = "atlandı (test ortamı)";
  } else try {
    sonuc.sablon = await sablonuGuncelle(dosyalar);
  } catch (err: any) {
    sonuc.sablon = `HATA: ${err?.message}`;
  }
  log(`Şablon: ${sonuc.sablon}`);

  // Yönetim veritabanı (LIKYA_ADMIN) göçleri: Backend/migrations-admin, klon hesabıyla (db_owner; docs/sql/LIKYA_ADMIN_DAGITIM.sql).
  // Uygulamanın kendi SQL kullanıcısında DDL yetkisi olmadığından SSMS'te elle yapılan ALTER'lar buraya taşındı (K4).
  try {
    const yonetimDosyalari = gocDosyalari(path.resolve(gocKlasoru(), "..", "migrations-admin"));
    const r = await klonIle(env.ADMIN_DB_NAME, (p) => semaGocUygula(p, yonetimDosyalari));
    sonuc.yonetim = r.uygulanan.length ? `güncellendi (${r.uygulanan.join(", ")})` : "güncel";
  } catch (err: any) {
    sonuc.yonetim = `HATA: ${String(err?.message || err).slice(0, 200)}`;
  }
  log(`Yönetim (${env.ADMIN_DB_NAME}): ${sonuc.yonetim}`);

  const pool = await getAdminPool();
  const firmalar = (
    await pool.request().query(`SELECT FIRMA_ID, FIRMA_KODU, DB_NAME FROM dbo.ADM_FIRMA WHERE BAGLANTI_MODU = 'cloud' AND DURUM IN ('AKTIF','DONDURULMUS','PASIF','SILINECEK')`)
  ).recordset as any[];
  // Kaydı bulutta görünüp veritabanı bu sunucuda hiç olmayan firma (ör. taşınmış / silinmiş) hata değil, atlanır:
  // aksi halde panelden her dağıtım bu firma yüzünden "şema göçü hata verdi" deyip geri dönüyordu.
  // Bağlantı ya da göç hatası olan VAR olan veritabanları yine HATA sayılır.
  const sunucudakiler = new Set<string>(
    await klonIle("master", async (p) =>
      ((await p.request().query(`SELECT name FROM sys.databases`)).recordset as any[]).map((r) => String(r.name).toLowerCase())
    )
  );
  for (const f of firmalar) {
    if (!sunucudakiler.has(String(f.DB_NAME || "").toLowerCase())) {
      sonuc.firmalar.push({ firmaKodu: f.FIRMA_KODU, sonuc: `atlandı (${f.DB_NAME || "-"} veritabanı bu sunucuda yok)` });
      log(`${f.FIRMA_KODU}: ${sonuc.firmalar[sonuc.firmalar.length - 1].sonuc}`);
      continue;
    }
    try {
      const r = await klonIle(f.DB_NAME, (p) => semaGocUygula(p, dosyalar));
      await pool.request().input("id", sql.Int, f.FIRMA_ID).input("s", sql.Int, r.sonraki).query(`UPDATE dbo.ADM_FIRMA SET SEMA_SURUMU = @s WHERE FIRMA_ID = @id`);
      sonuc.firmalar.push({ firmaKodu: f.FIRMA_KODU, sonuc: r.uygulanan.length ? `güncellendi: ${r.uygulanan.join(", ")}` : "güncel" });
    } catch (err: any) {
      sonuc.firmalar.push({ firmaKodu: f.FIRMA_KODU, sonuc: `HATA: ${String(err?.message || err).slice(0, 200)}` });
    }
    log(`${f.FIRMA_KODU}: ${sonuc.firmalar[sonuc.firmalar.length - 1].sonuc}`);
  }
  return sonuc;
};
