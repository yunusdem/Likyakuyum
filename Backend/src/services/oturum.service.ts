import { env } from "../config/env.config.js";
import { HttpStatus } from "../constants/httpStatusCodes.js";
import { IzlemeSqlRepository, OturumDurumu } from "../models/admin/izlemeSql.repository.js";
import { JwtPayload } from "../types/auth.types.js";
import { ApiError } from "../utils/ApiError.js";
import { sifreDegisimiZorunlu } from "../utils/sifreZorunlulugu.js";

/**
 * Kullanıcı oturumlarının merkezde izlenmesi (docs/ADMIN_PANEL_YOL_HARITASI.md, Faz 5). Token 30 gün geçerli olduğu
 * için dondurma / pasife alma / oturum kapatma ancak her istekte oturumun (token'daki sid) merkezden doğrulanmasıyla
 * anında etkili olur. Sonuç kısa süre önbelleklenir; yönetim panelindeki ilgili her işlem önbelleği temizler.
 * MERKEZ_GIRIS kapalıyken hiçbir şey yapmaz.
 */

const ONBELLEK_MS = 30_000;
const onbellek = new Map<string, { durum: OturumDurumu; zaman: number }>();

const NEDEN_MESAJI: Record<NonNullable<OturumDurumu["neden"]>, string> = {
  OTURUM_KAPALI: "Oturumunuz sonlandırıldı. Lütfen tekrar giriş yapınız.",
  BASKA_GIRIS: "Hesabınıza başka bir yerden giriş yapıldı; bu oturum kapatıldı. Devam etmek için yeniden giriş yapınız.",
  SIFRE_DEGISTI: "Şifreniz değiştirildi, yeniden giriş yapın.",
  KULLANICI_PASIF: "Kullanıcı hesabınız kapatılmış.",
  FIRMA_DONDURULDU: "Hesabınız donduruldu. Lütfen hizmet sağlayıcınızla iletişime geçiniz.",
  FIRMA_PASIF: "Bu hesap kullanımda değil.",
  LISANS_BITTI: "Hesabınız donduruldu: lisans süreniz doldu.",
};

export class OturumService {
  public static aktifMi(): boolean {
    // Kurulumda (exe) merkezdeki oturum kaydı yoktur
    return !env.KURULUM_MODU && env.MERKEZ_GIRIS === "zorunlu";
  }

  public static onbellegiTemizle(): void {
    onbellek.clear();
  }

  /**
   * Yeni oturum; kişinin öteki açık oturumları aynı işlemde kapanır (tek oturum, TO1–TO4). Kapananlar önbellekten hemen düşer:
   * bu süreçte eski cihazın sonraki isteği 30 sn beklemeden reddedilir. oncekiSid: alan değiştirmede bırakılan oturum.
   */
  public static async ac(kullaniciId: number, firmaId: number, istemci: { ip: string; tarayici: string }, oncekiSid: string | null = null): Promise<string> {
    const { sid, kapananlar } = await IzlemeSqlRepository.kullaniciOturumuAc(kullaniciId, firmaId, istemci.ip, istemci.tarayici, oncekiSid);
    for (const k of kapananlar) onbellek.delete(k);
    if (oncekiSid) onbellek.delete(oncekiSid);
    return sid;
  }

  /**
   * Şifre değişti: kişinin açık oturumları SIFRE_DEGISTI nedeniyle kapanır, haricSid (şifreyi kendisi değiştiren oturum) sürer.
   * Önbellek tümüyle temizlenir: kapanan oturumların sonraki isteği 30 sn beklemeden reddedilir, "şifre değişmeli" kilidi hemen kalkar.
   * Kurulumda (exe) yapılmaz: orada eski jetonları şifre damgası düşürür.
   */
  public static async sifreDegisti(kullaniciId: number, haricSid: string | null = null): Promise<void> {
    if (!this.aktifMi()) return;
    try {
      await IzlemeSqlRepository.sifreDegistiOturumlariKapat(kullaniciId, haricSid);
    } finally {
      this.onbellegiTemizle();
    }
  }

  public static async bitir(sid: string | undefined): Promise<void> {
    if (!sid || !this.aktifMi()) return;
    onbellek.delete(sid);
    await IzlemeSqlRepository.oturumuBitir(sid);
  }

  /**
   * authenticate içinden her istekte çağrılır. Geçersizse 401 (istemci "oturum bitti" akışına girer).
   * Geçici şifresini henüz değiştirmemiş kullanıcı yalnızca /auth uçlarını kullanabilir.
   */
  public static async dogrula(oturum: JwtPayload, istekYolu: string): Promise<void> {
    if (!this.aktifMi()) return;
    // Merkez açılmadan önce verilmiş (sid'siz) token'lar geçersizdir: herkes bir kez yeniden giriş yapar
    if (!oturum.sid) throw ApiError.unauthorized("Oturumunuzun yenilenmesi gerekiyor. Lütfen tekrar giriş yapınız.");

    let kayit = onbellek.get(oturum.sid);
    if (!kayit || Date.now() - kayit.zaman > ONBELLEK_MS) {
      kayit = { durum: await IzlemeSqlRepository.oturumDurumu(oturum.sid), zaman: Date.now() };
      onbellek.set(oturum.sid, kayit);
      if (onbellek.size > 5000) onbellek.clear();
    }

    const { durum } = kayit;
    // Neden kodu yanıtta (errors.kod): ön yüz kapanma penceresinde doğru metni gösterir
    if (!durum.gecerli) throw new ApiError(HttpStatus.UNAUTHORIZED, NEDEN_MESAJI[durum.neden!], { kod: durum.neden });
    if (sifreDegisimiZorunlu(durum.sifreDegismeli) && !istekYolu.startsWith(`${env.API_PREFIX}/auth/`)) {
      throw new ApiError(HttpStatus.FORBIDDEN, "Devam etmeden önce şifrenizi belirlemelisiniz.", { kod: "SIFRE_DEGISMELI" });
    }
  }
}
