import { HttpStatus } from "../../constants/httpStatusCodes.js";
import { FirmaSqlRepository } from "../../models/admin/firmaSql.repository.js";
import { AdminLogSqlRepository } from "../../models/admin/adminLogSql.repository.js";
import { ServisSifreSqlRepository } from "../../models/admin/servisSifreSql.repository.js";
import type { AdminBaglam } from "../../types/admin.types.js";
import { ApiError } from "../../utils/ApiError.js";
import { geciciSifreUret, sahteSifreDogrula, sifreDogrula, sifreHashle, sifreKuralHatasi } from "../../utils/sifre.utils.js";
import { DestekService } from "../destek/destek.service.js";
import { SifreKasasiService } from "./sifreKasasi.service.js";

/**
 * Ayarlar › Servis şifresi (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V12, V13, V17).
 * Müşteri numarası başına tek şifre: aynı müşterinin R, A, eski ve yeni yıl firma kayıtlarında geçer.
 * Admin oluşturur / sıfırlar (geçici şifre, ilk girişte değişir); şifre Şifreler sayfasında "Servis" türüyle görünür.
 */

export const SERVIS_YANLIS_SINIRI = 5;
export const SERVIS_KILIT_DAKIKA = 15;

export interface ServisSifreDurumu {
  kurulu: boolean;
  musteriNo: string | null;
  tanimli: boolean;
  sifreDegismeli: boolean;
  kilitKalanSn: number;
  sonGiris: Date | null;
  guncelleme: Date | null;
}

export type ServisGirisSonucu =
  | { durum: "TAMAM"; servisSifreId: number; musteriNo: string; sifreDegismeli: boolean }
  | { durum: "KILITLI"; kalanSn: number };

const musteriNoAl = async (firmaId: number): Promise<string> => {
  const firma = await FirmaSqlRepository.idIleBul(firmaId);
  if (!firma) throw ApiError.notFound("Firma bulunamadı.");
  const no = String(firma.musteriNo || "").trim();
  if (!no) throw ApiError.badRequest("Firmanın müşteri numarası yok. Servis şifresi müşteri numarasına bağlıdır; önce Bilgi & Bağlantı'dan girin.");
  return no;
};

const kuruluOlmali = async (): Promise<void> => {
  if (!(await ServisSifreSqlRepository.tabloVarMi())) {
    throw ApiError.conflict("Servis şifresi tablosu kurulu değil. Sürümü yayınlayın (Backend/migrations-admin/007_servis_silme.sql).");
  }
};

export class ServisSifreService {
  public static async durum(firmaId: number): Promise<ServisSifreDurumu> {
    if (!(await ServisSifreSqlRepository.tabloVarMi())) {
      return { kurulu: false, musteriNo: null, tanimli: false, sifreDegismeli: false, kilitKalanSn: 0, sonGiris: null, guncelleme: null };
    }
    const firma = await FirmaSqlRepository.idIleBul(firmaId);
    if (!firma) throw ApiError.notFound("Firma bulunamadı.");
    const no = String(firma.musteriNo || "").trim() || null;
    const k = no ? await ServisSifreSqlRepository.musteriNoIleBul(no) : null;
    return {
      kurulu: true,
      musteriNo: no,
      tanimli: !!k,
      sifreDegismeli: k?.sifreDegismeli ?? false,
      kilitKalanSn: k?.kilitKalanSn ?? 0,
      sonGiris: k?.sonGiris ?? null,
      guncelleme: k?.guncelleme ?? null,
    };
  }

  /** Admin: oluşturur ya da sıfırlar; geçici şifre bir kez döner, kasaya ve İşlem Kaydı'na yazılır. Kilit de kalkar. */
  public static async sifirla(yapan: AdminBaglam, firmaId: number): Promise<{ geciciSifre: string; musteriNo: string }> {
    await kuruluOlmali();
    const musteriNo = await musteriNoAl(firmaId);
    const onceki = await ServisSifreSqlRepository.musteriNoIleBul(musteriNo);
    const geciciSifre = geciciSifreUret();
    const id = await ServisSifreSqlRepository.sifreYaz(musteriNo, await sifreHashle(geciciSifre), true);
    await SifreKasasiService.yakala("SERVIS", id, geciciSifre, onceki ? "SIFIRLAMA" : "OLUSTURMA");
    await AdminLogSqlRepository.islemLogu({
      adminId: yapan.adminId,
      islem: "SERVIS_SIFRESI_SIFIRLANDI",
      hedefTur: "FIRMA",
      hedefId: firmaId,
      yeni: { musteriNo, ilk: !onceki },
    });
    return { geciciSifre, musteriNo };
  }

  /**
   * Firma tarafı giriş. Kilitliyken şifreye bakılmaz. Yanlış şifre sayılır; sınırda kilitlenir ve panele sistem kaydı düşer.
   * Tanımsız şifrede de aynı süre harcanır (kullanıcı adı / şifre tahminine ipucu vermesin).
   */
  public static async giris(firmaId: number, sifre: string, kim: string): Promise<ServisGirisSonucu> {
    await kuruluOlmali();
    const musteriNo = await musteriNoAl(firmaId);
    const k = await ServisSifreSqlRepository.musteriNoIleBul(musteriNo);
    if (!k) {
      await sahteSifreDogrula(sifre);
      throw ApiError.badRequest("Servis şifresi tanımlı değil. Hizmet sağlayıcınızdan servis şifresi isteyin.");
    }
    if (k.kilitKalanSn > 0) return { durum: "KILITLI", kalanSn: k.kilitKalanSn };

    if (!(await sifreDogrula(sifre || "", k.sifreHash))) {
      const kilitlendi = await ServisSifreSqlRepository.yanlisDeneme(k.servisSifreId, SERVIS_YANLIS_SINIRI, SERVIS_KILIT_DAKIKA);
      if (kilitlendi) {
        await AdminLogSqlRepository.islemLogu({
          adminId: null,
          islem: "SERVIS_GIRISI_KILITLENDI",
          hedefTur: "FIRMA",
          hedefId: firmaId,
          yeni: { musteriNo, kim },
        });
        void DestekService.sistemOlayi({
          firmaId,
          olay: "SERVIS_KILIT",
          baslik: "Servis girişi kilitlendi",
          metin: `Ayarlar › Servis şifresi ${SERVIS_YANLIS_SINIRI} kez yanlış girildi (son deneyen: ${kim}). Giriş ${SERVIS_KILIT_DAKIKA} dakika kilitlendi.`,
          onemli: true,
        });
        return { durum: "KILITLI", kalanSn: SERVIS_KILIT_DAKIKA * 60 };
      }
      throw ApiError.badRequest("Servis şifresi yanlış."); // 401 uygulamanın oturumunu kapatır
    }
    await ServisSifreSqlRepository.basariliGiris(k.servisSifreId);
    return { durum: "TAMAM", servisSifreId: k.servisSifreId, musteriNo, sifreDegismeli: k.sifreDegismeli };
  }

  /** Firma tarafı: geçici şifreyi (ya da kendi şifresini) değiştirir. Mevcut şifre yeniden doğrulanır. */
  public static async degistir(firmaId: number, mevcutSifre: string, yeniSifre: string, kim: string): Promise<void> {
    const kural = sifreKuralHatasi(yeniSifre);
    if (kural) throw ApiError.badRequest(kural);
    if (mevcutSifre === yeniSifre) throw ApiError.badRequest("Yeni şifre eskisiyle aynı olamaz.");
    const g = await this.giris(firmaId, mevcutSifre, kim);
    if (g.durum === "KILITLI") throw new ApiError(HttpStatus.TOO_MANY_REQUESTS, `Servis girişi kilitli. ${Math.ceil(g.kalanSn / 60)} dakika sonra deneyin.`);
    await ServisSifreSqlRepository.sifreYaz(g.musteriNo, await sifreHashle(yeniSifre), false);
    await SifreKasasiService.yakala("SERVIS", g.servisSifreId, yeniSifre, "DEGISTIRME");
    await AdminLogSqlRepository.islemLogu({
      adminId: null,
      islem: "SERVIS_SIFRESI_DEGISTI",
      hedefTur: "FIRMA",
      hedefId: firmaId,
      yeni: { musteriNo: g.musteriNo, kim },
    });
  }
}
