import { apiClient, ApiResponse } from "./apiClient";
import { AuthService } from "./authService";

/** Yönetim paneli (merkez) açıkken giriş ve /auth/me yanıtında gelen firma/lisans bilgisi; kapalıyken gelmez. */
export interface MerkezOturumBilgisi {
  firmaKodu: string;
  firmaUnvan: string;
  firmaYoneticisi: boolean;
  sifreDegismeli: boolean;
  lisansBitis: string | null;
  lisansKalanGun: number | null;
  kullaniciLimiti: number | null;
  kullaniciSayisi: number;
  paketAdi?: string | null;
  /** Lisanstaki ürün paketleri ("kuyum", "connector" …; docs/LISANS_URUN_PAKETLERI.md); boş = ürünsüz */
  urunler?: string[];
  /** Firmaya açık modül kodları; null = kısıt yok */
  moduller: string[] | null;
  /** Lisans uyarı bandı / kilit penceresindeki iletişim bilgisi */
  iletisim?: LisansIletisim;
}

export interface LisansIletisim {
  telefon: string;
  eposta: string;
  metin: string;
}

export interface UserProfileDto {
  merkez?: MerkezOturumBilgisi;
  /** Kullanıcı görünümü (docs/KULLANICI_GORUNUM_YOL_HARITASI.md): yöneticinin bu kullanıcıya kapattığı modül kodları */
  gorunumKapali?: string[];
  id: string;
  username: string;
  fullName: string;
  email?: string;
  role: string;
  password?: string;
  cashierCode: string;
  vezneId?: number;
  vezneKod?: string;
  vezneAd?: string;
  isActive: boolean;

  // General Tab - Left Permissions
  isSysAdmin: boolean;
  displayDays: number | string;
  hasWorkspacePerm: boolean;
  hasDateChangePerm: boolean;
  hasCommissionPerm: boolean;
  hasSlipNoChangePerm: boolean;
  hasCashDeskBalanceCheck: boolean;
  canViewAccountBalance: boolean;
  canViewOpenTermTrans: boolean;
  hasSlipBankAccountPerm: boolean;
  hasSlipAmountChangePerm: boolean;
  isSuspiciousTransAuth: boolean;
  noCrossRateCheck: boolean;
  hasVezneLastTransactionsPerm?: boolean;
  hasOnlyOwnRecordsPerm?: boolean;
  cariSinirlamaTipi?: number; // 0: Sınırlama yok, 1: İzin verilen cariler, 2: Yasaklanan cariler
  atananCariIdler?: number[];

  // General Tab - Middle
  printerId: string;
  horizontalZoom: number | string;
  verticalZoom: number | string;
  hasCommissionRate: boolean;
  commissionRate: number | string;
  ratePermType: string;
  ratePermValue: number | string;
  milyemPermType?: string;
  milyemPermValue?: number | string;
  iscilikGirisSekli?: number;
  dovizZiynetGirisSekli?: number;
  altinHesaplamaSekli?: number;
  /** Döviz fişi kayıttan sonra yeni fiş açma: 0 = Devam Et (otomatik yeni fiş), 1 = ESC (ESC / Ctrl+N ile yeni fiş) */
  yeniFisAcmaModu?: number;
  sarrafIscilikSekli?: number;
  paraUstuVar?: boolean;
  dovizFisiSatirModu?: boolean;
  /** Fiş dizaynı (FD3, FD6): null istatistiğe göre, 0–3 sabit, 9 yazdırırken son seçilen */
  dovizFisDizayn?: number | null;
  sarrafFisDizayn?: number | null;
  sadeceDovizFisiGorebilir?: boolean;
  onayAlinacakVezneId?: number | null;
  onayAlinacakIslemler?: string[];

  // General Tab - Right Menu Perms
  menuPerms: {
    mainMenu: string;
    cashier: string;
    safe: string;
    exchange: string;
    accounts: string;
    admin: string;
    accounting: string;
    reports: string;
    consolidatedReports: string;
    techOps: string;
    movementType: string;
  };

  // General Tab - Stat Codes
  buyStatCode: string;
  sellStatCode: string;
  arbitrageBuyStatCode: string;
  arbitrageSellStatCode: string;

  // E-Document & Masak Settings
  integratorUsername?: string;
  integratorPassword?: string;
  isEDocumentActive?: boolean;
  masakUsername?: string;
  masakPassword?: string;
  hasMasakWarning?: boolean;
  noDeviationWarning?: boolean;
  canBeOutsideCounterRate?: boolean;

  // Appearance Tab
  appearance: {
    enableProgramTheme: boolean;
    programBgColor: string;
    programTextColor: string;
    programFont: string;
    gridHeaderBgColor: string;
    gridBgColor: string;
    gridFont: string;
    windowBgColor: string;
    windowTextColor: string;
    windowFocusColor: string;

    enableMenuTheme: boolean;
    menuBgColor: string;
    menuSelectedBgColor: string;
    menuFont: string;
    menuHeaderBgColor: string;
    menuHeaderFont: string;
    menuBackdropColor: string;

    enableBuyHeaderTheme: boolean;
    buyHeaderBgColor: string;
    buyHeaderTextColor: string;

    enableSellHeaderTheme: boolean;
    sellHeaderBgColor: string;
    sellHeaderTextColor: string;
    sidebarStyle?: string;
    themeId?: string | null;
  };
}

export const UserService = {
  /**
   * Fetches all users from MSSQL TODVZ_KULLANICI via backend
   */
  async listUsers(params?: { search?: string; role?: string; isActive?: boolean; page?: number; limit?: number }) {
    const res = await apiClient.get<UserProfileDto[]>("/users", params);
    return res;
  },

  /**
   * Fetches a single user by ID
   */
  async getUserById(id: string) {
    const res = await apiClient.get<UserProfileDto>(`/users/${id}`);
    return res.data;
  },

  /**
   * Creates a new user in MSSQL TODVZ_KULLANICI
   */
  async createUser(payload: Partial<UserProfileDto>) {
    const res = await apiClient.post<UserProfileDto>("/users", payload);
    return res.data;
  },

  /**
   * Updates an existing user in MSSQL TODVZ_KULLANICI
   */
  async updateUser(id: string, payload: Partial<UserProfileDto>) {
    const res = await apiClient.put<UserProfileDto & { oturumJetonu?: string }>(`/users/${id}`, payload);
    // Kurulumda (exe) kendi şifresini değiştiren kullanıcının eski jetonu reddedilir; sunucunun verdiği yenisi saklanır
    const { oturumJetonu, ...kart } = (res.data || {}) as UserProfileDto & { oturumJetonu?: string };
    if (oturumJetonu) AuthService.jetonuYenile(oturumJetonu);
    return (res.data ? kart : res.data) as UserProfileDto;
  },

  /**
   * Deletes a user from MSSQL TODVZ_KULLANICI
   */
  /** Firma yöneticisinin kullanıcıya geçici şifre vermesi (yalnızca yönetim paneli/merkez açıkken) */
  async sifreSifirla(id: string): Promise<{ geciciSifre: string }> {
    const res = await apiClient.post<{ geciciSifre: string }>(`/users/${id}/sifre-sifirla`);
    return res.data;
  },

  async deleteUser(id: string) {
    const res = await apiClient.delete(`/users/${id}`);
    return res;
  },

  /**
   * Directly updates appearance colors and fonts in SQL for authenticated user
   */
  async updateMyAppearance(appearance: any) {
    const res = await apiClient.put<UserProfileDto>("/users/appearance", { appearance });
    return res.data;
  },

  /**
   * Fetches valid cashiers list from MSSQL TODVZ_VEZNE
   */
  async getCashiers() {
    const res = await apiClient.get<{ id: number; kod?: string; name: string }[]>("/users/cashiers");
    return res.data || [];
  },

  /**
   * Var olan kullanıcının şifresini doğrular (Kullanıcı Tanımları güncelleme kontrolü)
   */
  async verifyPassword(payload: { userId?: string; username?: string; password: string }): Promise<boolean> {
    try {
      const res = await apiClient.post<{ matched: boolean }>("/users/verify-password", payload);
      return res.data?.matched === true;
    } catch {
      return false;
    }
  },
};


