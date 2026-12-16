import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { AuthService, LoginCredentials } from "../services/authService";
import { calismaTarihiSifirla } from "../services/calismaTarihiService";
import { UserProfileDto } from "../services/userService";
import { SessionExpiredModal } from "../components/auth/SessionExpiredModal";
import { profiliGorunumeGoreHazirla } from "../config/kullaniciGorunum";
// §17 İ5 S9-a (Yavuz): garson / mutfak / misafir / menü adreslerinde ana programın oturum penceresi, alan yönlendirmesi ve yoklaması çalışmaz
import { personelOturumsuzSayfa, personelOturumsuzYol } from "../utils/personelOturumsuz";

/** Profildeki kart yetkisi alanları (yetkiProfilden): değişince profil yenilenir */
const YETKI_ALANLARI = [
  "ratePermType", "ratePermValue", "milyemPermType", "milyemPermValue", "displayDays", "hasDateChangePerm", "hasSlipNoChangePerm",
  "hasSlipAmountChangePerm", "hasSlipBankAccountPerm", "hasCommissionPerm", "commissionRate", "canViewAccountBalance",
  "canViewOpenTermTrans", "isSuspiciousTransAuth", "noCrossRateCheck", "canBeOutsideCounterRate", "noDeviationWarning",
  "hasMasakWarning", "hasWorkspacePerm",
  // Sonradan eklenen kart yetkileri (göç 026/028/031, giriş şekilleri): açık oturuma yansımıyordu (Y12)
  // (ortak alan denetimi 19.11.2026, #45)
  "hasVezneLastTransactionsPerm", "hasOnlyOwnRecordsPerm", "cariSinirlamaTipi", "atananCariIdler", "iscilikGirisSekli",
  "dovizZiynetGirisSekli", "altinHesaplamaSekli", "yeniFisAcmaModu", "sarrafIscilikSekli", "paraUstuVar", "dovizFisiSatirModu", "sadeceDovizFisiGorebilir", "onayAlinacakVezneId", "onayAlinacakIslemler",
  // Fiş dizaynı (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md FD3)
  "dovizFisDizayn", "sarrafFisDizayn",
];

interface AuthContextType {
  user: UserProfileDto | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (credentials: LoginCredentials) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  triggerSessionExpired: (neden?: OturumKapanmaNedeni | null) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** Oturumun kapanma nedeni (apiClient 401'de yazar; öteki sekmeler buradan okur) */
const NEDEN_ANAHTARI = "kuyumcu_erp_oturum_nedeni";
export interface OturumKapanmaNedeni { kod: string | null; mesaj: string | null }
const sonNeden = (): OturumKapanmaNedeni | null => {
  try {
    const n = JSON.parse(localStorage.getItem(NEDEN_ANAHTARI) || "null");
    return n && Date.now() - Number(n.zaman || 0) < 5 * 60_000 ? { kod: n.kod ?? null, mesaj: n.mesaj ?? null } : null;
  } catch {
    return null;
  }
};

/**
 * Tek oturum yoklaması (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md TO3): görünür sekme 15 sn'de bir sunucuya sorar; aynı
 * kullanıcı başka yerden girdiyse 401 gelir ve "başka bir yerden giriş yapıldı" penceresi açılır (boştaki ekran da düşer).
 * Gizli sekme sormaz; öne gelince hemen sorar. Personel oturumu taşımayan sayfalarda (giriş, garson, misafir, mutfak) sorulmaz.
 */
const YOKLAMA_MS = 15_000;
const YOKLAMA_DISI = ["/login", "/sign-in"];

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Kullanıcı görünümü (docs/KULLANICI_GORUNUM_YOL_HARITASI.md, G2): profil ekrana her gelişinde etkin modül listesine indirilir
  const [user, setUserHam] = useState<UserProfileDto | null>(() => profiliGorunumeGoreHazirla(AuthService.getUser()));
  const setUser = useCallback(
    (u: UserProfileDto | null | ((eski: UserProfileDto | null) => UserProfileDto | null)) =>
      setUserHam((eski) => profiliGorunumeGoreHazirla(typeof u === "function" ? u(eski) : u)),
    []
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSessionExpiredModalOpen, setIsSessionExpiredModalOpen] = useState<boolean>(false);
  const [kapanmaNedeni, setKapanmaNedeni] = useState<OturumKapanmaNedeni | null>(null);

  const triggerSessionExpired = useCallback((neden?: OturumKapanmaNedeni | null) => {
    // Only show if not already on the login page
    if (!window.location.pathname.includes("/login") && !personelOturumsuzSayfa()) {
      setKapanmaNedeni(neden ?? sonNeden());
      setIsSessionExpiredModalOpen(true);
    }
  }, []);

  const handleSessionExpiredConfirm = () => {
    setIsSessionExpiredModalOpen(false);
    try { localStorage.removeItem(NEDEN_ANAHTARI); } catch { /* yok */ }
    AuthService.clearSession();
    setUser(null);
    window.location.href = "/login";
  };

  useEffect(() => {
    const initAuth = async () => {
      const token = AuthService.getToken();
      // §17 İ5: garson / mutfak sayfası ana programın jetonunu sunucuya sormaz (düşmüş oturum giriş ekranına atmasın)
      if (personelOturumsuzSayfa()) {
        setUser(token ? AuthService.getUser() : null);
        setIsLoading(false);
        return;
      }
      if (!token) {
        setUser(null);
        setIsLoading(false);
        return;
      }

      try {
        const profile = await AuthService.getMe();
        setUser(profile);
      } catch (err: any) {
        console.warn("JWT Token doğrulaması başarısız oldu veya süresi doldu:", err);
        if (err?.status === 401 || err?.message?.includes("Oturum süreniz doldu") || err?.name === "TokenExpiredError") {
          AuthService.clearSession();
          setUser(null);
          triggerSessionExpired();
        } else {
          const localUser = AuthService.getUser();
          if (localUser) {
            setUser(localUser);
          }
        }
      } finally {
        setIsLoading(false);
      }
    };

    initAuth();
  }, [triggerSessionExpired]);

  // Global listeners for Session Expiration & Token Removal
  useEffect(() => {
    const handleSessionExpiredEvent = (e: Event) => {
      const d = (e as CustomEvent).detail;
      triggerSessionExpired(d ? { kod: d.kod ?? null, mesaj: d.mesaj ?? null } : null);
    };

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === "kuyumcu_erp_access_token" && !e.newValue && user) {
        // Token was removed externally or cleared
        triggerSessionExpired();
      } else if (e.key === "kuyumcu_erp_active_db" && e.oldValue && e.newValue && e.oldValue !== e.newValue && user && !personelOturumsuzSayfa()) {
        // Başka sekmede alan değiştirildi (ya da başka alana girildi): jeton ortak olduğu için bu sekme artık o alanda
        // çalışır. Eski alanın ekranı açık kalıp yeni alana kayıt yazmasın diye sekme yeni alanda baştan açılır.
        window.location.assign("/dashboard");
      } else if (e.key === "kuyumcu_erp_user" && e.newValue) {
        try {
          setUser(JSON.parse(e.newValue));
        } catch { }
      }
    };

    const handleLocalUserSync = () => {
      const localUser = AuthService.getUser();
      if (localUser) {
        setUser(localUser);
      }
    };

    window.addEventListener("kuyumcu_session_expired", handleSessionExpiredEvent);
    window.addEventListener("storage", handleStorageChange);
    window.addEventListener("likya_kullanici_yetki_degisti", handleLocalUserSync);

    return () => {
      window.removeEventListener("kuyumcu_session_expired", handleSessionExpiredEvent);
      window.removeEventListener("storage", handleStorageChange);
      window.removeEventListener("likya_kullanici_yetki_degisti", handleLocalUserSync);
    };
  }, [triggerSessionExpired, user, setUser]);

  // Açık modül listesi değişmiş olabilir (sunucu MODUL_KAPALI döndü / lisans yüklendi): profil sorulur, yalnız modül ya da
  // ürün listesi gerçekten değiştiyse kullanıcı güncellenir (her yenilemede açık fiş ekranlarının formu etkilenmesin)
  useEffect(() => {
    let son = 0;
    const yenile = async () => {
      if (!AuthService.isAuthenticated() || personelOturumsuzSayfa() || Date.now() - son < 10_000) return;
      son = Date.now();
      try {
        const profil = await AuthService.getMe();
        setUser((eski) => {
          // Kart yetkileri de anahtarda: yönetici Kullanıcı Tanımları'nda değiştirince açık oturuma yansısın
          // (docs/YETKI_DASHBOARD_ISCILIK_YOL_HARITASI.md Y12)
          const anahtar = (u: any) => JSON.stringify([
            u?.merkez?.moduller ?? null,
            u?.merkez?.urunler ?? null,
            u?.merkez?.firmaYoneticisi ?? null,
            u?.gorunumKapali ?? [],
            u?.isSysAdmin ?? null,
            u?.role ?? null,
            u?.menuPerms ?? null,
            ...YETKI_ALANLARI.map((k) => u?.[k] ?? null),
          ]);
          return eski && anahtar(eski) === anahtar(profiliGorunumeGoreHazirla(profil)) ? eski : profil;
        });
      } catch {
        /* oturum düşmüşse ayrı olay işler */
      }
    };
    const dinle = () => void yenile();
    window.addEventListener("likya_moduller_degisti", dinle);
    // Yetki değişikliği için: pencereye dönünce ve dakikada bir (Y12)
    window.addEventListener("focus", dinle);
    const zamanlayici = window.setInterval(dinle, 60_000);
    return () => {
      window.removeEventListener("likya_moduller_degisti", dinle);
      window.removeEventListener("focus", dinle);
      window.clearInterval(zamanlayici);
    };
  }, [setUser]);

  // Tek oturum yoklaması (TO3)
  useEffect(() => {
    const yokla = () => {
      if (document.visibilityState !== "visible" || !AuthService.isAuthenticated()) return;
      const yol = window.location.pathname.toLowerCase();
      if (YOKLAMA_DISI.some((d) => yol === d || yol.startsWith(`${d}/`)) || personelOturumsuzYol(yol)) return;
      AuthService.oturumYokla().catch(() => undefined); // 401 apiClient'ta işlenir; ağ hatası sessiz
    };
    const gorunurluk = () => { if (document.visibilityState === "visible") yokla(); };
    const zamanlayici = window.setInterval(yokla, YOKLAMA_MS);
    document.addEventListener("visibilitychange", gorunurluk);
    return () => {
      window.clearInterval(zamanlayici);
      document.removeEventListener("visibilitychange", gorunurluk);
    };
  }, []);

  const login = async (credentials: LoginCredentials) => {
    setIsLoading(true);
    try {
      const res = await AuthService.login(credentials);
      calismaTarihiSifirla();
      setUser(res.user);
      setIsSessionExpiredModalOpen(false);
      try { localStorage.removeItem(NEDEN_ANAHTARI); } catch { /* yok */ }
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    setIsLoading(true);
    try {
      await AuthService.logout();
      calismaTarihiSifirla();
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  };

  const refreshUser = useCallback(async () => {
    if (AuthService.isAuthenticated()) {
      try {
        const profile = await AuthService.getMe();
        setUser(profile);
      } catch (err) {
        console.warn("Kullanıcı profili yenilenemedi:", err);
      }
    }
  }, [setUser]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user && AuthService.isAuthenticated(),
        isLoading,
        login,
        logout,
        refreshUser,
        triggerSessionExpired,
      }}
    >
      {children}

      {/* Global Session Expired Modal */}
      <SessionExpiredModal
        show={isSessionExpiredModalOpen}
        onConfirm={handleSessionExpiredConfirm}
        kod={kapanmaNedeni?.kod ?? null}
        mesaj={kapanmaNedeni?.mesaj ?? null}
      />
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
