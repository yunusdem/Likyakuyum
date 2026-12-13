import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button, Spinner } from "react-bootstrap";
import { IconUpload, IconTrash } from "@tabler/icons-react";
import { CompanyService, type EbelgeGorselBilgisi, type EbelgeGorselTuru } from "../../services/companyService";
import { gorselKucult, type Kutu } from "../../utils/gorselKucult";

/**
 * Firma Tanımları › e-Belge: e-Fatura / e-Arşiv / e-Döviz / e-Gider belgelerine basılan logo, imza ve kaşe
 * (docs/EBELGE_LOGO_KASE_YOL_HARITASI.md). Görsel seçilince tarayıcıda küçültülür ve hemen kaydedilir
 * (sayfanın Kaydet düğmesini beklemez). Logo satıcı bilgisinin üstüne, imza GİB logosunun altında sola,
 * kaşe sağa konur.
 */

const TURLER: { tur: EbelgeGorselTuru; ad: string; yer: string; kutu: Kutu }[] = [
  { tur: "logo", ad: "Logo", yer: "Sol üstte, firma bilgilerinin üstünde", kutu: { en: 600, boy: 240 } },
  { tur: "imza", ad: "İmza", yer: "GİB logosunun altında, solda", kutu: { en: 300, boy: 240 } },
  { tur: "kase", ad: "Kaşe", yer: "GİB logosunun altında, sağda", kutu: { en: 300, boy: 240 } },
];

type Durum = Record<EbelgeGorselTuru, EbelgeGorselBilgisi | null>;
const BOS: Durum = { logo: null, imza: null, kase: null };

const kb = (b: number) => `${Math.max(1, Math.round(b / 1024))} KB`;

interface Props {
  /** Sayfanın sağ alt bildirimi */
  bildir?: (tur: "success" | "danger", mesaj: string) => void;
}

const EbelgeGorselAlani: React.FC<Props> = ({ bildir }) => {
  const [gorseller, setGorseller] = useState<Durum>(BOS);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [islem, setIslem] = useState<EbelgeGorselTuru | null>(null);
  const [hata, setHata] = useState<Partial<Record<EbelgeGorselTuru, string>>>({});
  const dosyaRef = useRef<Partial<Record<EbelgeGorselTuru, HTMLInputElement | null>>>({});
  // Sayfa her çizimde yeni işlev verebilir; yenileme döngüsü olmasın diye ref'te tutulur
  const bildirRef = useRef(bildir);
  bildirRef.current = bildir;

  const yenile = useCallback(async () => {
    try {
      const d = await CompanyService.getEbelgeGorselleri();
      setGorseller({ logo: d?.logo ?? null, imza: d?.imza ?? null, kase: d?.kase ?? null });
    } catch (e: any) {
      bildirRef.current?.("danger", e?.message || "e-Belge görselleri okunamadı.");
    } finally {
      setYukleniyor(false);
    }
  }, []);

  useEffect(() => {
    void yenile();
  }, [yenile]);

  const sec = async (tur: EbelgeGorselTuru, kutu: Kutu, dosya: File | undefined) => {
    if (!dosya) return;
    setHata((h) => ({ ...h, [tur]: undefined }));
    setIslem(tur);
    try {
      const k = await gorselKucult(dosya, kutu);
      await CompanyService.kaydetEbelgeGorseli(tur, k.dataUrl);
      await yenile();
      bildirRef.current?.("success", `${TURLER.find((t) => t.tur === tur)?.ad} kaydedildi; bundan sonra kesilen e-Belgelere basılır.`);
    } catch (e: any) {
      const mesaj = e?.message || "Görsel kaydedilemedi.";
      setHata((h) => ({ ...h, [tur]: mesaj }));
    } finally {
      setIslem(null);
      const girdi = dosyaRef.current[tur];
      if (girdi) girdi.value = "";
    }
  };

  const sil = async (tur: EbelgeGorselTuru) => {
    const ad = TURLER.find((t) => t.tur === tur)?.ad || "Görsel";
    if (!window.confirm(`${ad} silinsin mi? Bundan sonra kesilen e-Belgelerde ${ad.toLocaleLowerCase("tr-TR")} yeri boş kalır.`)) return;
    // Önceki başarısız seçimin uyarısı silinen görselle birlikte kalkar
    setHata((h) => ({ ...h, [tur]: undefined }));
    setIslem(tur);
    try {
      await CompanyService.silEbelgeGorseli(tur);
      await yenile();
      bildirRef.current?.("success", `${ad} silindi.`);
    } catch (e: any) {
      setHata((h) => ({ ...h, [tur]: e?.message || "Silinemedi." }));
    } finally {
      setIslem(null);
    }
  };

  // Belgedeki yerleşimin küçük örneği (kuyum faturası düzeni, yarı ölçek)
  const ornekGorsel = (g: EbelgeGorselBilgisi | null, en: number, boy: number, hiza: "left" | "right" | "center") => (
    <div style={{ width: en, height: boy, display: "flex", alignItems: "flex-start", justifyContent: hiza === "left" ? "flex-start" : hiza === "right" ? "flex-end" : "center" }}>
      {g ? (
        <img src={g.dataUrl} alt="" style={{ maxWidth: en, maxHeight: boy, objectFit: "contain" }} />
      ) : (
        <div className="border border-secondary-subtle rounded-1 w-100 h-100" style={{ borderStyle: "dashed" }} />
      )}
    </div>
  );

  return (
    <div className="p-3 bg-light rounded-3 border" data-testid="ebelge-gorsel-alani">
      <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-2">
        <div>
          <div className="fw-semibold small">e-Belge Logo, İmza ve Kaşe</div>
          <div className="text-muted" style={{ fontSize: 12 }}>
            e-Fatura, e-Arşiv, e-Döviz ve e-Gider belgelerine basılır. Görsel ne kadar büyük olursa olsun küçültülüp yerine
            sığdırılır; seçince hemen kaydedilir. Yüklenmeyen yer boş kalır. Gönderilmiş belgeler değişmez.
          </div>
        </div>
      </div>

      {yukleniyor ? (
        <div className="small text-muted d-flex align-items-center gap-2"><Spinner size="sm" /> Yükleniyor…</div>
      ) : (
        <div className="d-flex flex-wrap gap-3 align-items-stretch">
          {TURLER.map(({ tur, ad, yer, kutu }) => {
            const g = gorseller[tur];
            const mesgul = islem === tur;
            return (
              <div key={tur} className="bg-white border rounded-2 p-2 d-flex flex-column" style={{ width: 220 }} data-testid={`ebelge-gorsel-${tur}`}>
                <div className="fw-semibold small">{ad}</div>
                <div className="text-muted" style={{ fontSize: 11 }}>{yer}</div>
                <div
                  className="my-2 d-flex align-items-center justify-content-center border rounded-1"
                  style={{ height: 110, background: "repeating-conic-gradient(#f1f3f5 0% 25%, #fff 0% 50%) 50% / 16px 16px" }}
                >
                  {g ? (
                    <img src={g.dataUrl} alt={ad} style={{ maxWidth: 200, maxHeight: 100, objectFit: "contain" }} data-testid={`ebelge-gorsel-${tur}-resim`} />
                  ) : (
                    <span className="text-muted small">Yüklenmedi</span>
                  )}
                </div>
                <div className="text-muted" style={{ fontSize: 11, minHeight: 16 }} data-testid={`ebelge-gorsel-${tur}-bilgi`}>
                  {g ? `${g.en} × ${g.boy} px · ${kb(g.boyut)}` : `En çok ${kutu.en} × ${kutu.boy} px'e sığdırılır`}
                </div>
                {hata[tur] && <div className="text-danger mt-1" style={{ fontSize: 11 }} data-testid={`ebelge-gorsel-${tur}-hata`}>{hata[tur]}</div>}
                <div className="d-flex gap-1 mt-auto pt-2">
                  <input
                    ref={(el) => { dosyaRef.current[tur] = el; }}
                    type="file"
                    accept="image/*"
                    className="d-none"
                    data-testid={`ebelge-gorsel-${tur}-dosya`}
                    onChange={(e) => void sec(tur, kutu, e.target.files?.[0])}
                  />
                  <Button size="sm" variant="outline-primary" className="flex-grow-1 py-0" disabled={!!islem} onClick={() => dosyaRef.current[tur]?.click()}>
                    {mesgul ? <Spinner size="sm" /> : <><IconUpload size={14} className="me-1" />{g ? "Değiştir" : "Seç"}</>}
                  </Button>
                  {g && (
                    <Button size="sm" variant="outline-danger" className="py-0" disabled={!!islem} onClick={() => void sil(tur)} title={`${ad} sil`}>
                      <IconTrash size={14} />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}

          <div className="bg-white border rounded-2 p-2" style={{ width: 300 }} data-testid="ebelge-gorsel-ornek">
            <div className="fw-semibold small mb-1">Belgedeki yeri</div>
            <div className="d-flex gap-2" style={{ fontSize: 9 }}>
              <div style={{ width: 120 }}>
                {ornekGorsel(gorseller.logo, 120, 48, "left")}
                <div className="border-top border-dark mt-1 pt-1 text-muted lh-sm">FİRMA UNVANI<br />Adres<br />Vergi Dairesi / VKN</div>
              </div>
              <div style={{ width: 80 }} className="text-center">
                <div className="mx-auto rounded-circle border border-danger-subtle" style={{ width: 30, height: 30 }} />
                <div className="fw-bold" style={{ fontSize: 9 }}>e-Fatura</div>
                <div className="d-flex gap-1">
                  {ornekGorsel(gorseller.imza, 38, 36, "left")}
                  {ornekGorsel(gorseller.kase, 38, 36, "right")}
                </div>
              </div>
              <div style={{ width: 60 }} className="text-center">
                <div className="border mx-auto" style={{ width: 44, height: 44 }} />
                <div className="text-muted">QR</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EbelgeGorselAlani;
