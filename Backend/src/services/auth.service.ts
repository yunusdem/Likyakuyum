import { UserSqlRepository } from "../models/userSql.repository.js";
import { ApiError } from "../utils/ApiError.js";
import { comparePassword, hashPassword } from "../utils/password.utils.js";
import { generateAuthTokens, verifyRefreshToken } from "../utils/token.utils.js";
import { LoginInput, RegisterInput, RefreshTokenInput } from "../schemas/auth.schema.js";
import { AuthResponseData, TokenPair } from "../types/auth.types.js";
import { UserModel, UserResponseDto } from "../types/user.types.js";
import { ResponseMessages } from "../constants/responseMessages.js";
import { setDbCredentials } from "../config/mssql.config.js";
import { Istemci, MerkezGirisService } from "./merkezGiris.service.js";
import { ESKI_SIFRE_ISARETI, MerkezOturumBilgisi } from "../types/admin.types.js";
import { sifreDogrula } from "../utils/sifre.utils.js";
import { OturumService } from "./oturum.service.js";
import { env } from "../config/env.config.js";
import { kurulumBaglantisiniKaydet, kurulumDbContext, kurulumHavuzu } from "./kurulum/kurulumDb.js";
import { KurulumLisansService } from "./kurulum/kurulumLisans.service.js";
import { kurulumKartOnbelleginiTemizle, kurulumOturumKimligi, kurulumOturumuAc, sifreDamgasi } from "./kurulum/kurulumKart.js";
import { kullaniciKapalilari } from "./gorunum/kullaniciGorunum.service.js";
import { logger } from "../utils/logger.js";
import { alanKodu } from "../utils/alanKodu.js";
import { FirmaSqlRepository } from "../models/admin/firmaSql.repository.js";

export class AuthService {
  /**
   * Müşteri no ile giriş (docs/GIRIS_VE_EBELGE_DUZENLEME.md G2-G7): firma, müşteri no + seçilen firmaId ile merkezde
   * bulunur; veritabanı bağlantısı firma kaydından sunucuda çözülür. Kullanıcı ve şifre merkezde (ADM_KULLANICI)
   * doğrulanır: kullanıcı o veritabanının firmasında tanımlı değilse giremez.
   */
  public static async login(input: LoginInput, istemci: Istemci = { ip: "", tarayici: "" }): Promise<AuthResponseData> {
    if (env.KURULUM_MODU) return this.kurulumGiris(input.username, input.password);
    const firma = await MerkezGirisService.musteriFirmaKontrol(input.musteriNo, input.firmaId, input.username, istemci);
    const b = await MerkezGirisService.firmaBaglantisi(firma.firmaId);

    await MerkezGirisService.havuzDogrula(b.dbServer, b.dbName, b.dbUser, b.dbSifre);
    setDbCredentials(b.dbServer, b.dbName, b.dbUser, b.dbSifre);

    const dbContext = { dbServer: b.dbServer, dbName: b.dbName };
    const user = await UserSqlRepository.findByUsername(input.username, dbContext);

    const kullanici = await MerkezGirisService.kullaniciDogrula(
      firma,
      input.username,
      input.password,
      user?.passwordHash || user?.password || null,
      istemci
    );
    if (!user) {
      throw ApiError.unauthorized(
        "Kullanıcı firma veritabanında bulunamadı. Lütfen hizmet sağlayıcınızla iletişime geçiniz."
      );
    }
    const sid = await OturumService.ac(kullanici.kullaniciId, firma.firmaId, istemci);
    return this.oturumAc(
      user,
      { ...dbContext, firmaId: firma.firmaId },
      await MerkezGirisService.oturumBilgisi({ firma, kullanici }),
      sid
    );
  }

  // ----------------------------------------------------------- Kurulum (exe) modu ---

  /** Kurulum modunda oturum bilgisi: firma ve lisans, merkez yerine yerel lisanstan gelir. */
  public static async kurulumOturumBilgisi(user: UserModel): Promise<MerkezOturumBilgisi> {
    const d = await KurulumLisansService.durum();
    const pool = await kurulumHavuzu();
    const sayi = (await pool.request().query(`SELECT COUNT(*) AS N FROM dbo.TODVZ_KULLANICI`)).recordset[0].N as number;
    return {
      firmaKodu: d.firmaKodu || "",
      firmaUnvan: d.firmaUnvan || "",
      firmaYoneticisi: !!user.isSysAdmin,
      sifreDegismeli: false,
      lisansBitis: d.bitis,
      lisansKalanGun: d.kalanGun,
      kullaniciLimiti: d.kullaniciLimiti,
      kullaniciSayisi: sayi,
      moduller: d.moduller,
      urunler: d.urunler ?? [],
      iletisim: d.iletisim,
    };
  }

  /** Kurulum modunda giriş: tek firma veritabanı .env'den; kullanıcı ve şifre firma veritabanındaki TODVZ_KULLANICI. */
  private static async kurulumGiris(username: string, password: string): Promise<AuthResponseData> {
    kurulumBaglantisiniKaydet();
    const dbContext = kurulumDbContext();
    const user = await UserSqlRepository.findByUsername(username, dbContext);
    const dogru = !!user && (await comparePassword(password, user.passwordHash || user.password || ""));
    if (!user || !dogru) throw ApiError.unauthorized(ResponseMessages.INVALID_CREDENTIALS);
    // Limit dışında (ör. veritabanına doğrudan) eklenen kullanıcı girmesin; lisans düşürülmesinde mevcutlar girer
    await KurulumLisansService.girisLimitiDenetle(Number(user.id));
    // Tek oturum (TO1): yeni oturum kimliği karta yazılır, başka yerdeki eski jeton düşer
    const ok = await kurulumOturumuAc(user.id);
    return this.oturumAc(user, { ...dbContext, firmaId: 0 }, await this.kurulumOturumBilgisi(user), undefined, ok);
  }

  /** Kurulumun ilk açılışı: hiç kullanıcı yokken ilk yönetici (sistem yöneticisi) açılır; sonra bu uç kapanır. */
  public static async kurulumIlkYonetici(girdi: { username: string; fullName?: string; password: string }): Promise<AuthResponseData> {
    if (!env.KURULUM_MODU) throw ApiError.notFound("Bu işlem yalnız kurulum sürümünde vardır.");
    MerkezGirisService.sifreKuraliniDenetle(girdi.password);
    kurulumBaglantisiniKaydet();
    const dbContext = kurulumDbContext();
    const { UserService } = await import("./user.service.js");
    // Sayım ve kayıt sırayla: aynı anda gelen iki istek iki ilk yönetici açabiliyordu
    const yeni = await KurulumLisansService.kullaniciKaydiSirasi(async () => {
      const pool = await kurulumHavuzu();
      const sayi = (await pool.request().query(`SELECT COUNT(*) AS N FROM dbo.TODVZ_KULLANICI`)).recordset[0].N as number;
      if (sayi > 0) throw ApiError.conflict("İlk yönetici zaten tanımlı. Kullanıcılar programın içinden açılır.");
      const u = await UserService.createUser(
        { username: girdi.username, fullName: girdi.fullName || girdi.username, password: girdi.password, isSysAdmin: true, role: "admin" } as any,
        dbContext
      );
      await KurulumLisansService.kullaniciEklendi(Number(u.id)).catch(() => undefined);
      return u;
    });
    const user = await UserSqlRepository.findById(String(yeni.id), dbContext);
    if (!user) throw ApiError.internal("İlk yönetici oluşturulamadı.");
    return this.oturumAc(user, { ...dbContext, firmaId: 0 }, await this.kurulumOturumBilgisi(user), undefined, await kurulumOturumuAc(user.id));
  }

  /** Kurulumda henüz kullanıcı yok mu (giriş ekranı "ilk yönetici" formunu buna göre açar). */
  public static async kurulumKullaniciVarMi(): Promise<boolean> {
    kurulumBaglantisiniKaydet();
    const pool = await kurulumHavuzu();
    return ((await pool.request().query(`SELECT COUNT(*) AS N FROM dbo.TODVZ_KULLANICI`)).recordset[0].N as number) > 0;
  }

  /** Giriş ekranı: müşteri noya bağlı veritabanları. Kurulumda (exe) tek veritabanı vardır, merkeze sorulmaz (503 veriyordu). */
  public static async musteriVeritabanlari(musteriNo: string) {
    if (env.KURULUM_MODU) return [];
    return MerkezGirisService.musteriVeritabanlari(musteriNo);
  }

  /**
   * Alan değiştirme (sol menünün üstü): oturumdaki kullanıcının alanları. gecebilir: kartında "Çalışma alanı işlemleri
   * yetkisi" var ya da yönetici; yoksa yalnız bulunulan alan döner (öteki alanın varlığı gösterilmez). Kurulumda tek alan.
   */
  public static async alanlar(
    oturum: { firmaId?: number; dbName?: string; username: string },
    yetkili: boolean,
    yonetici = false
  ): Promise<{
    gecebilir: boolean;
    yedekIndirebilir: boolean;
    alanlar: { firmaId: number; unvan: string; dbName: string; alanKodu: string; bulunulan: boolean }[];
  }> {
    const firmaId = Number(oturum.firmaId || 0);
    const liste = await this.alanListesi(oturum, firmaId, yetkili);
    // Alan rozetinden yedek indirme (docs/ALAN_YEDEK_INDIRME.md AY2): yalnız Sistem Yöneticisi, bulut firma, yedekleme açık
    // (klon hesabı tanımlı; admin/klon.service klonYapilandirildiMi ile aynı koşul — o modülün geniş bağımlılığı buraya çekilmesin)
    let yedekIndirebilir = false;
    if (yonetici && firmaId && !env.KURULUM_MODU && !!env.KLON_DB_USER && !!env.KLON_DB_PASSWORD) {
      const f = await FirmaSqlRepository.idIleBul(firmaId).catch(() => null);
      yedekIndirebilir = !!f && f.baglantiModu === "cloud";
    }
    return { ...liste, yedekIndirebilir };
  }

  private static async alanListesi(
    oturum: { firmaId?: number; dbName?: string; username: string },
    firmaId: number,
    yetkili: boolean
  ): Promise<{ gecebilir: boolean; alanlar: { firmaId: number; unvan: string; dbName: string; alanKodu: string; bulunulan: boolean }[] }> {
    const yaz = (x: { firmaId: number; unvan: string; dbName: string }) => ({
      firmaId: x.firmaId,
      unvan: String(x.unvan || "").trim(),
      dbName: String(x.dbName || "").trim(),
      alanKodu: alanKodu(x.dbName),
      bulunulan: x.firmaId === firmaId,
    });
    if (env.KURULUM_MODU || !firmaId) {
      const db = String(oturum.dbName || "").trim();
      return { gecebilir: false, alanlar: db ? [yaz({ firmaId, unvan: "", dbName: db })] : [] };
    }
    if (!yetkili) {
      const f = await FirmaSqlRepository.idIleBul(firmaId);
      return { gecebilir: false, alanlar: [yaz(f ? f : { firmaId, unvan: "", dbName: String(oturum.dbName || "") })] };
    }
    const alanlar = (await MerkezGirisService.kullaniciAlanlari(firmaId, oturum.username)).map(yaz);
    return { gecebilir: alanlar.length > 1, alanlar };
  }

  /**
   * Alan değiştirme: aynı müşteri noya bağlı başka bir firmaya (veritabanına) şifre sormadan geçiş. Kullanıcının orada aynı
   * adla açık kaydı olmalı (merkezde ve firma veritabanında); yetki denetimi denetleyicide (Çalışma alanı işlemleri yetkisi).
   * Yeni merkez oturumu açılır, eskisi kapatılır; yanıt girişle aynıdır.
   */
  public static async alanDegistir(
    oturum: { username: string; firmaId?: number; sid?: string },
    hedefFirmaId: number,
    istemci: Istemci = { ip: "", tarayici: "" }
  ): Promise<AuthResponseData> {
    if (env.KURULUM_MODU) throw ApiError.notFound("Alan değiştirme yalnız bulut sürümünde vardır.");
    const mevcutFirmaId = Number(oturum.firmaId || 0);
    if (!mevcutFirmaId) {
      throw ApiError.badRequest("Oturumunuz alan değiştirmeye uygun değil. Lütfen çıkış yapıp yeniden giriş yapınız.");
    }
    if (mevcutFirmaId === hedefFirmaId) throw ApiError.badRequest("Zaten bu alandasınız.");

    const baglam = await MerkezGirisService.alanFirmaKontrol(mevcutFirmaId, hedefFirmaId, oturum.username, istemci);
    const b = await MerkezGirisService.firmaBaglantisi(baglam.firma.firmaId);
    await MerkezGirisService.havuzDogrula(b.dbServer, b.dbName, b.dbUser, b.dbSifre);
    setDbCredentials(b.dbServer, b.dbName, b.dbUser, b.dbSifre);

    const dbContext = { dbServer: b.dbServer, dbName: b.dbName };
    const user = await UserSqlRepository.findByUsername(oturum.username, dbContext);
    if (!user) {
      throw ApiError.forbidden("Kullanıcınız bu alanın veritabanında bulunamadı. Lütfen firma yöneticinize başvurunuz.");
    }
    await MerkezGirisService.alanGecisiKaydet(baglam, istemci);
    // Önce yeni oturum açılır: kapatma başarısız olsa da kullanıcı oturumsuz kalmaz
    // Tek oturum (TO4): yeni oturum açılırken kişinin bütün açık oturumları kapanır; bırakılan bu oturum "ALAN_DEGISTI" yazılır
    const sid = await OturumService.ac(baglam.kullanici.kullaniciId, baglam.firma.firmaId, istemci, oturum.sid ?? null);
    await OturumService.bitir(oturum.sid).catch((err) => logger.warn(`Alan değiştirmede eski oturum kapatılamadı:`, err?.message));
    return this.oturumAc(
      user,
      { ...dbContext, firmaId: baglam.firma.firmaId },
      await MerkezGirisService.oturumBilgisi(baglam),
      sid
    );
  }

  /** Kurulumda kartın şifre damgası (kurulumKart.kurulumKarti ile aynı hesap: kırpılmış SIFRE) */
  private static kurulumSifreDamgasi(user: UserModel): string {
    return sifreDamgasi(String(user.passwordHash || user.password || "").trim());
  }

  /**
   * Kurulum: şifresi değişen kullanıcının kendi oturumu için yeni jeton. Eski jeton şifre damgası yüzünden reddedilir;
   * şifreyi değiştiren kişi ekranda kalsın diye yanıtla yenisi verilir.
   */
  public static async kurulumJetonu(userId: string): Promise<TokenPair> {
    const ctx = kurulumDbContext();
    kurulumKartOnbelleginiTemizle(userId);
    const user = await UserSqlRepository.findById(userId, ctx);
    if (!user) throw ApiError.unauthorized("Kullanıcı kartınız bulunamadı. Lütfen yeniden giriş yapın.");
    // Şifreyi değiştiren oturum sürer: yeni jeton kartın şu anki oturum kimliğiyle (tek oturum, TO1)
    return (await this.oturumAc(user, { ...ctx, firmaId: 0 }, undefined, undefined, await kurulumOturumKimligi(userId))).tokens;
  }

  private static async oturumAc(
    user: UserModel,
    dbContext: { dbServer: string; dbName: string; firmaId: number },
    merkez?: MerkezOturumBilgisi,
    sid?: string,
    kurulumOturum?: string | null
  ): Promise<AuthResponseData> {
    // DB kullanıcı adı / şifresi token'a yazılmaz; authenticate bağlantıyı firmaId'den çözer.
    // Kurulumda şifre damgası: şifre değişince bu jeton reddedilir (services/kurulum/kurulumKart.ts)
    const tokens = generateAuthTokens({
      userId: user.id,
      username: user.username,
      role: user.role,
      cashierCode: user.cashierCode,
      dbServer: dbContext.dbServer,
      dbName: dbContext.dbName,
      firmaId: dbContext.firmaId,
      ...(sid && { sid }),
      ...(env.KURULUM_MODU && { sd: AuthService.kurulumSifreDamgasi(user) }),
      ...(env.KURULUM_MODU && kurulumOturum && { ok: kurulumOturum }),
    });

    // Kullanıcı görünümü (docs/KULLANICI_GORUNUM_YOL_HARITASI.md, G2/G5): yöneticiye kapalı kod yok
    const gorunumKapali = await kullaniciKapalilari(user.id, AuthService.gorunumYoneticisi(user, merkez), dbContext).catch(() => []);
    return {
      user: { ...UserSqlRepository.toDto(user), ...(merkez && { merkez }), gorunumKapali },
      tokens,
      baglanti: { dbServer: dbContext.dbServer, dbName: dbContext.dbName },
    };
  }


  public static async register(input: RegisterInput): Promise<AuthResponseData> {
    const existingUser = await UserSqlRepository.findByUsername(input.username);
    if (existingUser) {
      throw ApiError.conflict(`'${input.username}' kullanıcı adı zaten kullanılıyor.`);
    }

    const newUser = await UserSqlRepository.create({
      username: input.username,
      fullName: input.fullName || input.username,
      email: input.email || undefined,
      password: input.password,
      passwordHash: input.password,
      role: input.role,
      cashierCode: input.cashierCode,
      isActive: true,

      isSysAdmin: input.role === "admin",
      displayDays: 0,
      hasWorkspacePerm: true,
      hasDateChangePerm: false,
      hasCommissionPerm: false,
      hasSlipNoChangePerm: false,
      hasCashDeskBalanceCheck: false,
      canViewAccountBalance: true,
      canViewOpenTermTrans: false,
      hasSlipBankAccountPerm: false,
      hasSlipAmountChangePerm: false,
      isSuspiciousTransAuth: false,
      noCrossRateCheck: false,

      printerId: "1",
      horizontalZoom: 0,
      verticalZoom: 0,
      hasCommissionRate: false,
      commissionRate: 0,
      ratePermType: "Var",
      ratePermValue: 0,
      milyemPermType: "Var",
      milyemPermValue: 0,

      menuPerms: {
        mainMenu: "Tam Yetki",
        cashier: "Tam Yetki",
        safe: "Tam Yetki",
        exchange: "Tam Yetki",
        accounts: "Tam Yetki",
        admin: input.role === "admin" ? "Tam Yetki" : "Yetki Yok",
        accounting: input.role === "admin" ? "Tam Yetki" : "Yetki Yok",
        reports: "Tam Yetki",
        consolidatedReports: input.role === "admin" ? "Tam Yetki" : "Yetki Yok",
        techOps: input.role === "admin" ? "Tam Yetki" : "Yetki Yok",
        movementType: "Tam Yetki",
      },

      buyStatCode: "",
      sellStatCode: "",
      arbitrageBuyStatCode: "",
      arbitrageSellStatCode: "",

      appearance: {
        enableProgramTheme: true,
        programBgColor: "#f8fafc",
        programTextColor: "#0f172a",
        programFont: "Segoe UI, sans-serif",
        gridHeaderBgColor: "#cbe5ff",
        gridBgColor: "#ffffff",
        gridFont: "Segoe UI, sans-serif",
        windowBgColor: "#ffffff",
        windowTextColor: "#000000",
        windowFocusColor: "#e2e8f0",

        enableMenuTheme: true,
        menuBgColor: "#bfe0ff",
        menuSelectedBgColor: "#ff80ff",
        menuFont: "Segoe UI, sans-serif",
        menuHeaderBgColor: "#000080",
        menuHeaderFont: "Segoe UI, sans-serif",
        menuBackdropColor: "#ff8080",

        enableBuyHeaderTheme: false,
        buyHeaderBgColor: "#e2e8f0",
        buyHeaderTextColor: "#000000",

        enableSellHeaderTheme: false,
        sellHeaderBgColor: "#e2e8f0",
        sellHeaderTextColor: "#000000",
        sidebarStyle: "classic",
      },
    });

    const tokens = generateAuthTokens({
      userId: newUser.id,
      username: newUser.username,
      role: newUser.role,
      cashierCode: newUser.cashierCode,
    });

    return {
      user: UserSqlRepository.toDto(newUser),
      tokens,
    };
  }

  public static async refreshToken(input: RefreshTokenInput): Promise<TokenPair> {
    try {
      const decoded = verifyRefreshToken(input.refreshToken);
      if (env.KURULUM_MODU) {
        kurulumBaglantisiniKaydet();
        Object.assign(decoded, kurulumDbContext());
      } else if (decoded.firmaId) {
        const b = await MerkezGirisService.firmaBaglantisi(decoded.firmaId);
        setDbCredentials(b.dbServer, b.dbName, b.dbUser, b.dbSifre);
      }
      const dbContext = { dbServer: decoded.dbServer, dbName: decoded.dbName };
      const user = await UserSqlRepository.findById(decoded.userId, dbContext);

      if (!user || !user.isActive) {
        throw ApiError.unauthorized("Geçersiz veya iptal edilmiş oturum tokenı.");
      }
      // Kurulum: şifre jeton verildiğinden beri değiştiyse yenilenmez (eski oturum yeni jeton alıp sürmesin)
      if (env.KURULUM_MODU && decoded.sd && decoded.sd !== AuthService.kurulumSifreDamgasi(user)) {
        throw ApiError.unauthorized("Şifreniz değiştirildi. Lütfen yeniden giriş yapın.");
      }
      // Tek oturum (TO1): başka yerden girişle kapanmış oturum yenilenmez
      const kurulumOturum = env.KURULUM_MODU ? await kurulumOturumKimligi(user.id) : null;
      if (kurulumOturum && decoded.ok !== kurulumOturum) throw ApiError.unauthorized("Hesabınıza başka bir yerden giriş yapıldı.");
      if (!env.KURULUM_MODU) await OturumService.dogrula(decoded, `${env.API_PREFIX}/auth/refresh-token`);

      const newTokens = generateAuthTokens({
        userId: user.id,
        username: user.username,
        role: user.role,
        cashierCode: user.cashierCode,
        dbServer: decoded.dbServer,
        dbName: decoded.dbName,
        ...(decoded.firmaId && { firmaId: decoded.firmaId }),
        ...(decoded.sid && { sid: decoded.sid }),
        ...(env.KURULUM_MODU && { sd: AuthService.kurulumSifreDamgasi(user) }),
        ...(kurulumOturum && { ok: kurulumOturum }),
      });

      return newTokens;
    } catch (error) {
      throw ApiError.unauthorized("Oturum yenileme başarısız. Lütfen tekrar giriş yapınız.");
    }
  }

  public static async logout(userId: string, sid?: string): Promise<void> {
    // JWT durumsuzdur; merkez açıksa oturum kaydı kapatılır ve token bir daha kabul edilmez
    await OturumService.bitir(sid);
  }

  public static async getProfile(
    userId: string,
    dbContext?: { dbServer?: string; dbName?: string; firmaId?: number; username?: string }
  ): Promise<UserResponseDto> {
    let user = await UserSqlRepository.findById(userId, dbContext);
    const oturumUsername = String(dbContext?.username || "").trim();
    if (
      oturumUsername &&
      (!user || String(user.username || "").trim().toLowerCase() !== oturumUsername.toLowerCase())
    ) {
      const byUsername = await UserSqlRepository.findByUsername(oturumUsername, dbContext);
      if (byUsername) user = byUsername;
    }
    if (!user) {
      throw ApiError.notFound(ResponseMessages.USER_NOT_FOUND);
    }
    const merkez = env.KURULUM_MODU
      ? await this.kurulumOturumBilgisi(user)
      : await MerkezGirisService.baglam({ ...dbContext, username: user.username, firmaId: dbContext?.firmaId })
          .then((b) => (b ? MerkezGirisService.oturumBilgisi(b) : undefined))
          .catch((err) => {
            logger.warn(`Merkez oturum bilgisi alınamadı (${user.username}):`, err?.message);
            return undefined;
          });
    // Kullanıcı görünümü (docs/KULLANICI_GORUNUM_YOL_HARITASI.md, G2/G5)
    const gorunumKapali = await kullaniciKapalilari(user.id, AuthService.gorunumYoneticisi(user, merkez), dbContext).catch(() => []);
    return { ...UserSqlRepository.toDto(user), ...(merkez && { merkez }), gorunumKapali } as any;
  }

  /** Görünümden muaf / görünümü yöneten kullanıcı: kartta Sistem Yöneticisi (yetki kuralıyla aynı; Firma Yöneticisi muaf değil, 26.11.2026) */
  private static gorunumYoneticisi(user: UserModel, _merkez?: MerkezOturumBilgisi): boolean {
    return !!user.isSysAdmin || user.role === "admin";
  }

  /**
   * Kullanıcının kendi şifresini değiştirmesi. Merkez açıksa şifre merkezde (bcrypt) doğrulanır ve yazılır,
   * ilk girişteki zorunlu değişim de buradan geçer; kapalıysa yalnızca firma veritabanındaki alan güncellenir.
   */
  public static async changePassword(
    oturum: { userId: string; dbServer?: string; dbName?: string; sid?: string },
    girdi: { currentPassword: string; newPassword: string }
  ): Promise<TokenPair | null> {
    const dbContext = { dbServer: oturum.dbServer, dbName: oturum.dbName };
    const user = await UserSqlRepository.findById(oturum.userId, dbContext);
    if (!user) throw ApiError.notFound(ResponseMessages.USER_NOT_FOUND);

    MerkezGirisService.sifreKuraliniDenetle(girdi.newPassword);
    if (girdi.newPassword === girdi.currentPassword) {
      throw ApiError.badRequest("Yeni şifre mevcut şifreyle aynı olamaz.");
    }

    const baglam = await MerkezGirisService.baglam({ ...dbContext, username: user.username });
    const mevcutDogru =
      baglam && baglam.kullanici.sifreHash !== ESKI_SIFRE_ISARETI
        ? await sifreDogrula(girdi.currentPassword, baglam.kullanici.sifreHash)
        : await comparePassword(girdi.currentPassword, user.passwordHash || user.password || "");
    if (!mevcutDogru) throw ApiError.badRequest("Mevcut şifre hatalı.");

    const ozet = baglam
      ? await MerkezGirisService.sifreYaz(baglam.kullanici.kullaniciId, girdi.newPassword, false)
      : await hashPassword(girdi.newPassword);
    await UserSqlRepository.updatePassword(user.id, ozet, dbContext);
    // Bulut: kişinin öteki oturumları "şifre değişti" nedeniyle kapanır, şifreyi değiştiren bu oturum (jetondaki sid) sürer
    if (baglam && !env.KURULUM_MODU) await OturumService.sifreDegisti(baglam.kullanici.kullaniciId, oturum.sid ?? null);
    OturumService.onbellegiTemizle(); // "şifre değişmeli" kilidi hemen kalksın
    // Kurulum: diğer cihazlardaki eski oturumlar düşer; şifreyi değiştiren bu oturum yeni jetonla sürer
    return env.KURULUM_MODU ? this.kurulumJetonu(String(user.id)) : null;
  }
}


