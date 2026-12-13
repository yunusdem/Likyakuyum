import React, { useMemo, useState } from "react";
import { Badge, Button, Form } from "react-bootstrap";
import { IconChevronDown, IconChevronRight } from "@tabler/icons-react";
import { DashboardMenu } from "routes/DashboardRoute";
import {
  ANA_MENULER,
  AYRI_MADDELER,
  BAGLI_MADDELER,
  MENU_HARFLERI,
  bagliMaddeYazisi,
  MenuYetkiAlani,
  harfListesi,
  harfListesiYaz,
  maddeHarfi,
} from "../../../Backend/src/services/yetki/kullaniciYetkiKural";

/**
 * Kullanıcı kartı menü yetkileri (docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.1). Eski programla aynı biçim: her kolon bir harf
 * listesidir (ör. 'ABCDEF' → menünün A…F maddeleri). Kutular menünün özgün harfleriyle (DashboardRoute) çizilir;
 * menüde olmayan harfler (eski programın bizde bulunmayan maddeleri) kayıtta korunur.
 * "Ana menü" her bölümün kapısıdır: orada kapalı bölümün maddeleri işlemez. Bu yüzden bölümden madde açılınca ana menüdeki
 * harfi de açılır, ana menüde kapalı bölüm "Kapalı" görünür (12.12.2026: "Ana menü Yok + Vezne 2/16" kartında kullanıcı boş
 * menü görüyor, ekran ise maddeleri açık gösteriyordu).
 */

interface Madde {
  harf: string;
  ad: string;
  /** Kolona sığmayan madde: bağlı olduğu maddenin harfi */
  bagli?: string;
  /**
   * Kendi kutusuyla açılıp kapanan madde (AYRI_MADDELER, ör. "vezne:R"; docs/SARRAF_GERI_BILDIRIM_1312.md K4): seçim kullanıcı
   * görünümü tablosunda. Seçim kaydı yoksa `uyar` harfli maddeye uyar.
   */
  ayri?: string;
  uyar?: string;
}

const AYRI_ANAHTARLAR = new Set(AYRI_MADDELER.map((m) => m.anahtar));

interface Bolum {
  alan: MenuYetkiAlani;
  baslik: string;
  maddeler: Madde[];
  /** Bölümün "Ana menü"deki harfi ("Ana menü" bölümünün kendisinde yok) */
  anaHarf?: string;
}

const harfsiz = (ad?: string) => String(ad || "").replace(/^\s*[A-ZÇĞİÖŞÜ]\s*-\s*/, "");

const bolumler = (): Bolum[] => {
  const anaMaddeler: Madde[] = [];
  const liste: Bolum[] = [];
  for (const ana of DashboardMenu) {
    if (!ana.key || !ANA_MENULER[ana.key]) continue;
    const a = ANA_MENULER[ana.key];
    anaMaddeler.push({ harf: a.harf, ad: harfsiz(ana.title) });
    if (!a.alan) continue;
    const maddeler: Madde[] = [];
    for (const oge of ana.children || []) {
      const h = maddeHarfi(oge.name || oge.title);
      if (!h) continue;
      const bagli = BAGLI_MADDELER[ana.key]?.[h];
      const ayri = `${ana.key}:${h}`;
      if (AYRI_ANAHTARLAR.has(ayri)) {
        maddeler.push({ harf: h, ad: harfsiz(oge.name || oge.title), ayri, uyar: bagli && !bagli.includes(":") ? bagli : undefined });
        continue;
      }
      maddeler.push({ harf: h, ad: harfsiz(oge.name || oge.title), ...(bagli || !MENU_HARFLERI.includes(h) ? { bagli: bagli || "" } : {}) });
    }
    liste.push({ alan: a.alan, baslik: harfsiz(ana.title), maddeler, anaHarf: a.harf });
  }
  return [{ alan: "mainMenu", baslik: "Ana menü", maddeler: anaMaddeler }, ...liste];
};

export const MenuYetkileriAlani: React.FC<{
  deger: Partial<Record<MenuYetkiAlani, string>>;
  degistir: (alan: MenuYetkiAlani, yeni: string) => void;
  kilitli?: boolean;
  /** Kendi kutusuyla açılıp kapanan maddelerin kayıtlı seçimi (anahtar yok: bağlı maddeye uyar) */
  ozel?: Partial<Record<string, boolean>>;
  ozelDegistir?: (anahtar: string, acik: boolean) => void;
}> = ({ deger, degistir, kilitli, ozel, ozelDegistir }) => {
  const liste = useMemo(bolumler, []);
  const [acik, setAcik] = useState<MenuYetkiAlani | null>(null);

  const anaHarfleri = liste[0].maddeler.map((m) => m.harf);
  const anaListe = harfListesi(deger.mainMenu);
  const anaAcik = (h?: string) => !h || anaListe === null || anaListe.has(h);
  const anaAc = (h: string) =>
    degistir("mainMenu", harfListesiYaz(deger.mainMenu, anaHarfleri, anaHarfleri.filter((x) => x === h || anaAcik(x))));

  return (
    <div className="d-flex flex-column gap-1">
      {liste.map((b) => {
        const menuHarfleri = b.maddeler.filter((m) => m.bagli === undefined && !m.ayri).map((m) => m.harf);
        // Ayrı kutulu maddeler yalnız seçimi yazılabiliyorsa kutudur; değilse eskisi gibi bağlı madde yazısı
        const ayrilar = ozelDegistir ? b.maddeler.filter((m) => m.ayri) : [];
        const l = harfListesi(deger[b.alan]);
        const kapali = !anaAcik(b.anaHarf);
        const kayitliHarf = (h: string) => l === null || l.has(h);
        const ayriKayitli = (m: Madde) => ozel?.[m.ayri!] ?? (m.uyar ? kayitliHarf(m.uyar) : false);
        const kayitliSayi = menuHarfleri.filter(kayitliHarf).length + ayrilar.filter(ayriKayitli).length;
        const toplamSayi = menuHarfleri.length + ayrilar.length;
        // Ana menüde kapalı bölümün kayıtlı maddeleri işlemez: kutular gerçek durumu (kapalı) gösterir
        const secili = (h: string) => !kapali && kayitliHarf(h);
        const ayriSecili = (m: Madde) => !kapali && ayriKayitli(m);
        const seciliSayi = kapali ? 0 : kayitliSayi;
        const yaz = (secim: string[]) => {
          degistir(b.alan, harfListesiYaz(deger[b.alan], menuHarfleri, secim));
          if (kapali && b.anaHarf && secim.length) anaAc(b.anaHarf);
        };
        const ayriYaz = (m: Madde, acik: boolean) => {
          ozelDegistir?.(m.ayri!, acik);
          if (acik && kapali && b.anaHarf) {
            // Ana menüyü açarken kapalı bölümdeki kayıtlı harfler de işlemeye başlar; yalnız bu madde açılmak istendi
            degistir(b.alan, harfListesiYaz(deger[b.alan], menuHarfleri, []));
            anaAc(b.anaHarf);
          }
        };
        const tumu = seciliSayi === toplamSayi;
        return (
          <div key={b.alan} className="border rounded bg-white">
            <div className="d-flex align-items-center gap-2 px-2 py-1">
              <Button variant="link" size="sm" className="p-0 text-dark" onClick={() => setAcik((x) => (x === b.alan ? null : b.alan))}
                aria-label={`${b.baslik} maddeleri`}>
                {acik === b.alan ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
              </Button>
              <span className="small fw-semibold flex-grow-1 text-truncate" title={b.baslik}>{b.baslik}</span>
              {/* Kayıtlı maddesi olan kapalı bölüm: seçimi bozmadan ana menüden açar */}
              {kapali && kayitliSayi > 0 && !kilitli && (
                <Button variant="link" size="sm" className="p-0 small" title="Ana menüde kapalı olduğu için işlemiyor; kayıtlı seçimle açar"
                  onClick={() => anaAc(b.anaHarf!)}>
                  Aç ({kayitliSayi === toplamSayi ? "Tümü" : `${kayitliSayi}/${toplamSayi}`})
                </Button>
              )}
              <Badge bg={tumu ? "success" : seciliSayi ? "warning" : "secondary"} text={seciliSayi && !tumu ? "dark" : undefined} className="fw-semibold">
                {tumu ? "Tümü" : seciliSayi ? `${seciliSayi}/${toplamSayi}` : kapali && kayitliSayi ? "Kapalı" : "Yok"}
              </Badge>
              <Form.Check type="checkbox" id={`menu-tumu-${b.alan}`} title="Tümü" checked={tumu} disabled={kilitli}
                onChange={(e) => {
                  yaz(e.target.checked ? menuHarfleri : []);
                  ayrilar.forEach((m) => ozelDegistir?.(m.ayri!, e.target.checked));
                }} />
            </div>
            {acik === b.alan && (
              <div className="border-top px-2 py-1" style={{ maxHeight: 220, overflowY: "auto" }}>
                {b.maddeler.map((m) =>
                  m.ayri && ozelDegistir ? (
                    <Form.Check key={m.harf} type="checkbox" id={`menu-${b.alan}-${m.harf}`} className="small" disabled={kilitli}
                      title="Kendi kutusu: Sarraf Fişi Kayıt kapalıyken de açılabilir"
                      label={`${m.harf}- ${m.ad}`} checked={ayriSecili(m)}
                      onChange={(e) => ayriYaz(m, e.target.checked)} />
                  ) : m.bagli !== undefined || m.ayri ? (
                    <div key={m.harf} className="small text-muted ps-4 py-0.5">
                      {m.harf}- {m.ad} {m.bagli || m.uyar ? <em>({bagliMaddeYazisi((m.bagli || m.uyar)!)} maddesine bağlı)</em> : null}
                    </div>
                  ) : (
                    <Form.Check key={m.harf} type="checkbox" id={`menu-${b.alan}-${m.harf}`} className="small" disabled={kilitli}
                      label={`${m.harf}- ${m.ad}`} checked={secili(m.harf)}
                      onChange={(e) => yaz(menuHarfleri.filter((h) => (h === m.harf ? e.target.checked : secili(h))))} />
                  )
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default MenuYetkileriAlani;
