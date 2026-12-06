import React, { useEffect, useState } from "react";
import { Alert, Button, Card, Form, Spinner } from "react-bootstrap";
import { IconDeviceFloppy } from "@tabler/icons-react";
import { useToast } from "../../context/ToastContext";
import { AdisyonService, PaketKullanicisi } from "../../services/adisyonService";

/**
 * Restorant › Ayarlar › Kasada paket açabilecek kullanıcılar (docs/TICARI_ADISYON_YOL_HARITASI.md §16 PK6–PK7). Kullanıcı Tanımları'ndaki
 * kullanıcılar işaretlenir; Sistem Yöneticisi her zaman açar. İlk açılışta (güncellemeden sonra) o anki bütün kullanıcılar işaretli gelir;
 * sonradan eklenen kullanıcı işaretsiz. Garson telefonunda yetki garson kartından (Tanımlar › Garsonlar › "Paket / gel-al açma").
 * Ayrı kaydedilir (sayfanın Kaydet'i bu listeyi kaydetmez).
 */
export const PaketKullaniciKarti: React.FC = () => {
  const { showSuccess, showError } = useToast();
  const [liste, setListe] = useState<PaketKullanicisi[] | null>(null);
  const [secili, setSecili] = useState<Set<number>>(new Set());
  const [hata, setHata] = useState<string | null>(null);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const doldur = (l: PaketKullanicisi[]) => { setListe(l); setSecili(new Set(l.filter((x) => x.secili).map((x) => x.kullaniciId))); };
  useEffect(() => { AdisyonService.paketKullanicilari().then(doldur).catch((e) => setHata(e?.message || "Liste alınamadı.")); }, []);
  const degisti = !!liste && (liste.some((x) => x.secili !== secili.has(x.kullaniciId)));
  const kaydet = async () => {
    setKaydediliyor(true);
    try { doldur(await AdisyonService.paketKullanicilariKaydet([...secili])); showSuccess("Paket açabilecek kullanıcılar kaydedildi."); }
    catch (e: any) { showError(e?.message || "Kaydedilemedi."); }
    finally { setKaydediliyor(false); }
  };
  const isaretle = (id: number, v: boolean) => setSecili((s) => { const y = new Set(s); if (v) y.add(id); else y.delete(id); return y; });
  return (
    <Card className="border shadow-xs">
      <Card.Header className="bg-light py-2 fw-bold small d-flex align-items-center">
        Kasada paket / gel-al açabilecek kullanıcılar
        {liste && liste.length > 0 && (
          <span className="ms-auto d-flex gap-2 fw-normal">
            <Button size="sm" variant="link" className="p-0" onClick={() => setSecili(new Set(liste.map((x) => x.kullaniciId)))}>Hepsi</Button>
            <Button size="sm" variant="link" className="p-0" onClick={() => setSecili(new Set())}>Hiçbiri</Button>
          </span>
        )}
      </Card.Header>
      <Card.Body>
        {hata ? <Alert variant="warning" className="py-2 small mb-0">{hata}</Alert> : !liste ? <Spinner size="sm" /> : (
          <>
            {!liste.length ? <div className="small text-muted">Kullanıcı Tanımları'nda kullanıcı yok.</div> : (
              <div className="d-grid gap-1" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))" }} role="group" aria-label="Paket açabilecek kullanıcılar">
                {liste.map((u) => (
                  <Form.Check key={u.kullaniciId} id={`paket-kullanici-${u.kullaniciId}`} label={u.ad} checked={secili.has(u.kullaniciId)} onChange={(e) => isaretle(u.kullaniciId, e.target.checked)} />
                ))}
              </div>
            )}
            <Form.Text className="d-block mt-2">
              İşaretli kullanıcılar kasada (Masalar › Paket / Gel-al) yeni paket servis ve gel-al siparişi açar; Sistem Yöneticisi her zaman açar.
              Süren pakete ürün eklemek, durum değiştirmek ve ödeme almak bu listeden etkilenmez. Garson telefonunda bu yetki garson kartından verilir
              (Tanımlar › Garsonlar › "Paket / gel-al açma").
            </Form.Text>
            <div className="d-flex justify-content-end mt-2">
              <Button size="sm" variant="success" disabled={!degisti || kaydediliyor} onClick={() => void kaydet()}>
                {kaydediliyor ? <Spinner size="sm" /> : <IconDeviceFloppy size={15} className="me-1" />}Listeyi kaydet
              </Button>
            </div>
          </>
        )}
      </Card.Body>
    </Card>
  );
};
