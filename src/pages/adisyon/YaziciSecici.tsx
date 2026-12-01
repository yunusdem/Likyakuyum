import React, { useEffect, useState } from "react";
import { Form } from "react-bootstrap";
import { PrinterService } from "../../services/printerService";

/**
 * Yazıcı seçimi (docs/TICARI_ADISYON_YOL_HARITASI.md §15 RD12): yazıcı adı elle yazılmaz; Ayarlar › Yazıcı Tanımları'ndaki yazıcılardan
 * seçilir. Değer, yazdırma ajanına giden Windows yazıcı adıdır (tanımın cihaz adı; yoksa tanımın adı). Kayıtlı ad artık tanımlarda
 * yoksa listede "(tanımlı değil)" olarak kalır, kullanıcı görür ve değiştirir.
 */
export interface YaziciSecenegi { deger: string; etiket: string }

export const yaziciSecenekleri = (l: { ad: string; cihazAdi: string | null }[]): YaziciSecenegi[] => {
  const goruldu = new Set<string>();
  const sonuc: YaziciSecenegi[] = [];
  for (const y of l) {
    const deger = String(y.cihazAdi || y.ad || "").trim();
    if (!deger || goruldu.has(deger.toLocaleLowerCase("tr-TR"))) continue;
    goruldu.add(deger.toLocaleLowerCase("tr-TR"));
    const ad = String(y.ad || "").trim();
    sonuc.push({ deger, etiket: ad && ad !== deger ? `${ad} (${deger})` : deger });
  }
  return sonuc;
};

/** Yazıcı Tanımları (bir kez okunur; sayfa boyunca paylaşılır) */
let onbellek: Promise<YaziciSecenegi[]> | null = null;
export const yaziciTanimlari = (yenile = false): Promise<YaziciSecenegi[]> => {
  if (!onbellek || yenile) onbellek = PrinterService.getYazicilar().then((l) => yaziciSecenekleri(l || [])).catch(() => { onbellek = null; return []; });
  return onbellek;
};
export const useYaziciTanimlari = () => {
  const [l, setL] = useState<YaziciSecenegi[] | null>(null);
  useEffect(() => { let canli = true; void yaziciTanimlari().then((x) => { if (canli) setL(x); }); return () => { canli = false; }; }, []);
  return l;
};

export const YaziciSecici: React.FC<{
  deger: string | null; onChange: (v: string) => void; secenekler: YaziciSecenegi[] | null;
  /** Listenin başındaki özel seçenekler (ör. "" = Varsayılan, "-" = Yazdırma yok) */
  ozel: YaziciSecenegi[]; etiket: string; genislik?: number; disabled?: boolean;
}> = ({ deger, onChange, secenekler, ozel, etiket, genislik, disabled }) => {
  const v = deger ?? "";
  const bilinmeyen = v && !ozel.some((o) => o.deger === v) && secenekler && !secenekler.some((s) => s.deger === v);
  return (
    <Form.Select size="sm" aria-label={etiket} value={v} disabled={disabled || !secenekler} onChange={(e) => onChange(e.target.value)} style={genislik ? { maxWidth: genislik } : undefined}>
      {ozel.map((o) => <option key={`o-${o.deger}`} value={o.deger}>{o.etiket}</option>)}
      {(secenekler || []).map((s) => <option key={s.deger} value={s.deger}>{s.etiket}</option>)}
      {bilinmeyen && <option value={v}>{v} (Yazıcı Tanımları'nda yok)</option>}
    </Form.Select>
  );
};

export default YaziciSecici;
