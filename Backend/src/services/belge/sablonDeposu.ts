import { readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DbContext } from "../../models/belgeSql.repository.js";
import { ApiError } from "../../utils/ApiError.js";
import { logger } from "../../utils/logger.js";
import { firmaKlasoru, firmaKoku, guvenliBirlestir, zamanDamgasi } from "../firmaKlasoru.js";
import { sablonOku } from "./belgeMotor.js";
import { FIS_TURLERI, dizaynBilgisi, type FisTuru } from "./belgeTurleri.js";
import type { BelgeSablon } from "./sablonCekirdek.js";
import { sablonDenetle } from "./sablonDenetim.js";

/**
 * Firmanın fiş şablonları (docs/FIS_TASARIM_YOL_HARITASI.md, K5–K6): firma klasöründe `Sablonlar\{TUR}.json`,
 * önceki sürümler `Sablonlar\eski\{TUR}_{zaman}.json`. Firma şablonu yoksa (ya da bozulmuşsa) bizim varsayılanımız
 * kullanılır. Firma klasörü her firmaya ayrı olduğundan şablon başka firmaya geçmez.
 */

export const SURUM_AZAMI = 30;
/** DIZAYN0: dizayn 1–3 henüz düzenlenmedi, dizayn 0'ın etkin şablonu kullanılıyor (FD2) */
export type SablonKaynagi = "FIRMA" | "VARSAYILAN" | "DIZAYN0";
export interface SablonSurumu { ad: string; tarih: string; boyut: number }

/** Okuma yolları klasör oluşturmaz (her fiş basımında okunur); yazma yolları oluşturur. */
const okunanYol = async (ctx: DbContext | undefined, ...parca: string[]) => guvenliBirlestir((await firmaKoku(ctx)).yol, "Sablonlar", ...parca);
const etkinYol = (ctx: DbContext | undefined, tur: FisTuru) => okunanYol(ctx, `${tur}.json`);
const eskiKlasor = (ctx: DbContext | undefined) => okunanYol(ctx, "eski");
const yazilanEtkinYol = async (ctx: DbContext | undefined, tur: FisTuru) => guvenliBirlestir(await firmaKlasoru(ctx, "Sablonlar"), `${tur}.json`);
const yazilanEskiKlasor = (ctx: DbContext | undefined) => firmaKlasoru(ctx, "Sablonlar", "eski");

export const varsayilanSablon = (tur: FisTuru): BelgeSablon => sablonOku(FIS_TURLERI[tur].varsayilan);

async function dosyaOku(yol: string): Promise<string | null> {
  try { return await readFile(yol, "utf8"); } catch (e: any) { if (e?.code === "ENOENT") return null; throw e; }
}

/**
 * Etkin şablon: firma şablonu geçerliyse o, değilse varsayılan. Bozuk firma dosyası fişi durdurmaz (günlüğe yazılır).
 * Dizayn 1–3 (FD2): firma o dizaynı düzenlemediyse (ya da dosyası bozuksa) dizayn 0'ın etkin şablonu (firmanın bugünkü düzeni).
 */
export async function etkinSablon(tur: FisTuru, ctx?: DbContext): Promise<{ sablon: BelgeSablon; kaynak: SablonKaynagi; uyari?: string }> {
  const { taban, dizayn } = dizaynBilgisi(tur);
  const geriDus = async (uyari?: string): Promise<{ sablon: BelgeSablon; kaynak: SablonKaynagi; uyari?: string }> => {
    if (!dizayn) return { sablon: varsayilanSablon(tur), kaynak: "VARSAYILAN", ...(uyari && { uyari }) };
    const t = await etkinSablon(taban, ctx);
    return { sablon: t.sablon, kaynak: "DIZAYN0", ...((uyari || t.uyari) && { uyari: uyari || t.uyari }) };
  };
  let ham: string | null = null;
  try { ham = await dosyaOku(await etkinYol(ctx, tur)); }
  catch (e: any) { logger.warn(`Şablon: ${tur} firma şablonu okunamadı, varsayılan kullanılıyor. ${e?.message || e}`); }
  if (ham === null) return geriDus();
  const d = sablonDenetle(ham, tur, varsayilanSablon(tur));
  if (!d.gecerli || !d.sablon) {
    const uyari = `Firma şablonu geçersiz, ${dizayn ? "dizayn 0'ın şablonu" : "varsayılan"} kullanıldı: ${d.hatalar.slice(0, 3).map(h => h.mesaj).join(" · ")}`;
    logger.warn(`Şablon: ${tur} ${uyari}`);
    return geriDus(uyari);
  }
  return { sablon: d.sablon, kaynak: "FIRMA" };
}

/** Etkin firma şablonunu sürüm klasörüne taşır (yoksa bir şey yapmaz); en eski sürümler silinir. */
async function surumle(tur: FisTuru, ctx?: DbContext): Promise<string | null> {
  const etkin = await etkinYol(ctx, tur);
  try { await stat(etkin); } catch { return null; }
  const klasor = await yazilanEskiKlasor(ctx);
  let ad = `${tur}_${zamanDamgasi()}.json`;
  for (let i = 2; await stat(path.join(klasor, ad)).then(() => true, () => false); i++) ad = `${tur}_${zamanDamgasi()}_${i}.json`;
  await rename(etkin, guvenliBirlestir(klasor, ad));
  const fazla = (await surumler(tur, ctx)).slice(SURUM_AZAMI);
  for (const s of fazla) await unlink(guvenliBirlestir(klasor, s.ad)).catch(() => undefined);
  return ad;
}

/** Firmanın şablonunu kaydeder (önceki sürüm saklanır). Şablon önceden denetlenmiş olmalı. */
export async function sablonKaydet(tur: FisTuru, sablon: BelgeSablon, ctx?: DbContext): Promise<{ oncekiSurum: string | null }> {
  const oncekiSurum = await surumle(tur, ctx);
  await writeFile(await yazilanEtkinYol(ctx, tur), JSON.stringify(sablon, null, 2), "utf8");
  return { oncekiSurum };
}

/** Varsayılana döner: firma şablonu sürüme taşınır, etkin dosya kalmaz. */
export async function varsayilanaDon(tur: FisTuru, ctx?: DbContext): Promise<{ oncekiSurum: string | null }> {
  return { oncekiSurum: await surumle(tur, ctx) };
}

/** Sürümler, yeniden eskiye. */
export async function surumler(tur: FisTuru, ctx?: DbContext): Promise<SablonSurumu[]> {
  const klasor = await eskiKlasor(ctx);
  // Ön ekten sonra zaman damgası (rakam) gelmeli: DOVIZ_FIS sürümleri DOVIZ_FIS_D1_… dosyalarını kapsamasın (FD2)
  const adlar = (await readdir(klasor).catch(() => [] as string[])).filter(a => a.startsWith(`${tur}_`) && /^\d/.test(a.slice(tur.length + 1)) && a.endsWith(".json"));
  const liste: SablonSurumu[] = [];
  for (const ad of adlar) {
    try { const st = await stat(path.join(klasor, ad)); liste.push({ ad, tarih: st.mtime.toISOString(), boyut: st.size }); } catch { /* atla */ }
  }
  return liste.sort((a, b) => b.ad.localeCompare(a.ad));
}

/**
 * Önceki sürüme döner: verilen sürüm (yoksa en yenisi) etkin olur, şu anki etkin şablon sürümlere taşınır.
 * Geri alınan sürüm de denetlenir (eski kuralla kaydedilmiş geçersiz sürüm etkinleşmez).
 */
export async function surumeDon(tur: FisTuru, surumAdi: string | undefined, ctx?: DbContext): Promise<{ surum: string }> {
  const liste = await surumler(tur, ctx);
  const hedef = surumAdi ? liste.find(s => s.ad === surumAdi) : liste[0];
  if (!hedef) throw ApiError.notFound(surumAdi ? `Sürüm bulunamadı: ${surumAdi}` : "Önceki sürüm yok.");
  const klasor = await eskiKlasor(ctx);
  const ham = await readFile(guvenliBirlestir(klasor, hedef.ad), "utf8");
  const d = sablonDenetle(ham, tur, varsayilanSablon(tur));
  if (!d.gecerli || !d.sablon) throw ApiError.badRequest(`Bu sürüm geçerli değil: ${d.hatalar.slice(0, 3).map(h => h.mesaj).join(" · ")}`);
  await sablonKaydet(tur, d.sablon, ctx);
  await unlink(guvenliBirlestir(klasor, hedef.ad)).catch(() => undefined);
  return { surum: hedef.ad };
}

export async function sablonVarMi(tur: FisTuru, ctx?: DbContext): Promise<{ var: boolean; tarih: string | null }> {
  try { const st = await stat(await etkinYol(ctx, tur)); return { var: true, tarih: st.mtime.toISOString() }; }
  catch { return { var: false, tarih: null }; }
}
