/**
 * Piyasa kaynak denetiminin tabanını (src/piyasa/denetimTaban.ts) canlı sitelerden yeniden üretir
 * (docs/PIYASA_YOL_HARITASI.md "Kaynak denetimi" › "Site değişince izlenecek yol").
 *
 * Backend klasöründen:
 *   npx tsx src/scripts/piyasa-taban-uret.ts                   → tüm siteler
 *   npx tsx src/scripts/piyasa-taban-uret.ts --kaynak=didim    → yalnız Didim (diğerlerinin tabanı aynen kalır)
 *
 * Siteler 30 sn'ye kadar beklenir, sonra 8 sn arayla 5 örnek alınır:
 * - ortak: her örnekte gelen ortak kodlar (kesişim) → aralıklı gelen kalem "eksik" diye uyarı üretmez
 * - satir: görülen tüm satır kodları (birleşim) → aralıklı gelen satır "yeni" sayılmaz
 * En az 3 örnekte canlı olmayan sitenin eski tabanı korunur. Değişen her şey ekrana yazılır; dosyayı gözden geçirip commitleyin.
 */
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { KAYNAKLAR } from "../piyasa/kaynaklar/index.js";
import { DENETIM_TABANI } from "../piyasa/denetimTaban.js";
import type { KaynakTabani } from "../piyasa/tipler.js";

const HEDEF = path.resolve("src/piyasa/denetimTaban.ts");
const ILK_BEKLEME_MS = 30_000;
const ORNEK = 5;
const ORNEK_ARALIGI_MS = 8_000;
const EN_AZ_ORNEK = 3;

const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));

const secim = process.argv.find((a) => a.startsWith("--kaynak="))?.slice("--kaynak=".length).split(",").map((s) => s.trim()).filter(Boolean);
if (!existsSync(HEDEF)) {
  console.error(`Bulunamadı: ${HEDEF} (Backend klasöründen çalıştırın)`);
  process.exit(2);
}
const bilinmeyen = (secim ?? []).filter((k) => !KAYNAKLAR.some((x) => x.kod === k));
if (bilinmeyen.length) {
  console.error(`Bilinmeyen kaynak: ${bilinmeyen.join(", ")} (geçerli: ${KAYNAKLAR.map((k) => k.kod).join(", ")})`);
  process.exit(2);
}
const hedefler = KAYNAKLAR.filter((k) => !secim || secim.includes(k.kod));

for (const k of hedefler) k.baslat();
const t0 = Date.now();
while (Date.now() - t0 < ILK_BEKLEME_MS && hedefler.some((k) => k.anlik().durum !== "canli")) await bekle(500);
// İtmeli kaynaklar (Özbağ, Kapalıçarşı) ilk anda yalnız değişen sembolleri gönderebilir; birkaç saniye daha dolsun
await bekle(5_000);

const birikim = new Map<string, { ortak: Set<string> | null; satir: Set<string>; aralikSn?: number; ornek: number }>();
for (let i = 0; i < ORNEK; i++) {
  if (i) await bekle(ORNEK_ARALIGI_MS);
  for (const k of hedefler) {
    const a = k.anlik();
    if (a.durum !== "canli") continue;
    const satirlar = a.gruplar.flatMap((g) => g.satirlar);
    // Bayat kalem (site gönderiyor, günlerdir güncellemiyor; kaynak atıyor) tabana girer: güncellenince "yeni" sayılmaz,
    // bayatken denetim "bilgi" verir, site gerçekten kaldırırsa "eksik" uyarısı çıkar
    const bayat = k.bayatKalemler?.() ?? [];
    const ortak = new Set([...satirlar, ...bayat].map((s) => s.ortakKod).filter((x): x is string => !!x));
    const b = birikim.get(k.kod) ?? { ortak: null, satir: new Set<string>(), ornek: 0 };
    b.ortak = b.ortak ? new Set([...b.ortak].filter((x) => ortak.has(x))) : ortak;
    for (const s of [...satirlar, ...bayat]) b.satir.add(s.kod);
    if (k.bildirilenAralikSn) b.aralikSn = k.bildirilenAralikSn;
    b.ornek++;
    birikim.set(k.kod, b);
  }
  process.stdout.write(`örnek ${i + 1}/${ORNEK} `);
}
console.log();
for (const k of hedefler) k.durdur();

const fark = (eski: string[] = [], yeni: string[]) => ({
  eklenen: yeni.filter((x) => !eski.includes(x)),
  cikan: eski.filter((x) => !yeni.includes(x)),
});

const sonuc: Record<string, KaynakTabani> = {};
let korunan = 0;
for (const k of KAYNAKLAR) {
  const eski = DENETIM_TABANI[k.kod];
  if (!hedefler.includes(k)) {
    if (eski) sonuc[k.kod] = eski;
    continue;
  }
  const b = birikim.get(k.kod);
  if (!b || b.ornek < EN_AZ_ORNEK || !b.ortak) {
    korunan++;
    console.warn(`! ${k.kod}: yeterli canlı örnek yok (${b?.ornek ?? 0}/${ORNEK}, durum ${k.anlik().durum} ${k.anlik().hata ?? ""}); ${eski ? "eski taban korundu" : "tabanı yok"}`);
    if (eski) sonuc[k.kod] = eski;
    continue;
  }
  const yeni: KaynakTabani = {
    ortak: [...b.ortak].sort(),
    satir: [...b.satir].sort(),
    ...(b.aralikSn ? { aralikSn: b.aralikSn } : {}),
  };
  sonuc[k.kod] = yeni;
  const o = fark(eski?.ortak, yeni.ortak);
  const s = fark(eski?.satir, yeni.satir);
  const aralik = eski?.aralikSn !== yeni.aralikSn ? ` aralık ${eski?.aralikSn ?? "-"} → ${yeni.aralikSn ?? "-"} sn` : "";
  console.log(
    `${k.kod.padEnd(12)} ortak ${String(yeni.ortak.length).padStart(3)}  satır ${String(yeni.satir.length).padStart(3)}  (${b.ornek} örnek)` +
      (!eski ? "  [yeni taban]" : "") +
      (o.eklenen.length ? `\n   + ortak: ${o.eklenen.join(", ")}` : "") +
      (o.cikan.length ? `\n   - ortak: ${o.cikan.join(", ")}` : "") +
      (s.eklenen.length ? `\n   + satır: ${s.eklenen.join(", ")}` : "") +
      (s.cikan.length ? `\n   - satır: ${s.cikan.join(", ")}` : "") +
      aralik
  );
}

const dizi = (d: string[]) => JSON.stringify(d).replace(/","/g, '", "');
const govde = Object.entries(sonuc)
  .map(
    ([kod, t]) =>
      `  ${kod}: {\n    ortak: ${dizi(t.ortak)},\n    satir: ${dizi(t.satir)},${t.aralikSn ? `\n    aralikSn: ${t.aralikSn},` : ""}\n  },`
  )
  .join("\n");
const uretim = new Date().toISOString();
writeFileSync(
  HEDEF,
  `// Bu dosya Backend/src/scripts/piyasa-taban-uret.ts ile üretilir; elle düzenlemeyin (docs/PIYASA_YOL_HARITASI.md "Kaynak denetimi").
import type { KaynakTabani } from "./tipler.js";

export const TABAN_URETIM: string | null = "${uretim}";

export const DENETIM_TABANI: Record<string, KaynakTabani> = {
${govde}
};
`,
  "utf8"
);
console.log(`Yazıldı: ${HEDEF}${korunan ? ` (${korunan} site eski tabanla)` : ""}`);
process.exit(0);
