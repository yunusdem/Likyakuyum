import React, { useEffect } from "react";
import { useAuth } from "../../context/AuthContext";
import { sanitizeSidebarStyle, isHeaderNavStyle } from "../../hooks/useSidebarStyle";

/**
 * Calculates readable contrast text color (dark or light) based on background luminance
 */
export function getContrastColor(hex?: string, fallback = "#0f172a"): string {
  if (!hex) return fallback;
  const str = hex.replace("#", "").trim();
  if (str.length === 6) {
    const r = parseInt(str.substring(0, 2), 16) || 0;
    const g = parseInt(str.substring(2, 4), 16) || 0;
    const b = parseInt(str.substring(4, 6), 16) || 0;
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 140 ? "#0f172a" : "#f8fafc";
  }
  return fallback;
}

/**
 * Directly writes CSS custom properties to document.documentElement (instant, 0ms lag, zero React state re-render conflicts)
 */
export function applyAppearanceToDOM(appearance?: any) {
  const root = document.documentElement;

  // 0. Sidebar Layout Style Mode (Kullanıcı seçmemişse veya tanımsızsa daima 2. Klasik Sabit Menü "classic" gelir)
  let rawStyle = appearance?.sidebarStyle;
  if (!rawStyle) {
    try {
      const cached = localStorage.getItem("kuyumcu_active_appearance");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.sidebarStyle) rawStyle = parsed.sidebarStyle;
      }
    } catch {}
  }
  const sidebarStyle = rawStyle ? sanitizeSidebarStyle(rawStyle) : "classic";
  const navOrientation = isHeaderNavStyle(sidebarStyle) ? "horizontal" : "vertical";
  root.setAttribute("data-sidebar-style", sidebarStyle);
  document.body.setAttribute("data-sidebar-style", sidebarStyle);
  root.setAttribute("data-nav-orientation", navOrientation);
  document.body.setAttribute("data-nav-orientation", navOrientation);

  if (!appearance) return;

  // 1. Program & Typography
  if (appearance.programBgColor) {
    root.style.setProperty("--user-program-bg", appearance.programBgColor);
    document.body.style.backgroundColor = appearance.programBgColor;
  }
  if (appearance.programTextColor) {
    root.style.setProperty("--user-program-text", appearance.programTextColor);
    document.body.style.color = appearance.programTextColor;
  }
  if (appearance.programFont) {
    root.style.setProperty("--user-program-font", appearance.programFont);
    document.body.style.fontFamily = appearance.programFont;
  }

  // 2. Windows & Panels
  if (appearance.windowBgColor) {
    root.style.setProperty("--user-window-bg", appearance.windowBgColor);
  }
  if (appearance.windowTextColor) {
    root.style.setProperty("--user-window-text", appearance.windowTextColor);
  }
  if (appearance.windowFocusColor) {
    root.style.setProperty("--user-window-focus", appearance.windowFocusColor);
  }

  // 3. Grid & Data Tables
  if (appearance.gridHeaderBgColor) {
    root.style.setProperty("--user-grid-header-bg", appearance.gridHeaderBgColor);
    root.style.setProperty("--user-grid-header-text", getContrastColor(appearance.gridHeaderBgColor, "#0f172a"));
  }
  if (appearance.gridBgColor) {
    root.style.setProperty("--user-grid-bg", appearance.gridBgColor);
    root.style.setProperty("--user-grid-text", appearance.programTextColor || getContrastColor(appearance.gridBgColor, "#0f172a"));
  }
  if (appearance.gridFont) {
    root.style.setProperty("--user-grid-font", appearance.gridFont);
  }

  // 4. Menu & Sidebar
  if (appearance.menuBgColor) {
    root.style.setProperty("--user-menu-bg", appearance.menuBgColor);
    root.style.setProperty("--user-menu-text", getContrastColor(appearance.menuBgColor, "#0f172a"));
  }
  if (appearance.menuSelectedBgColor) {
    root.style.setProperty("--user-menu-selected-bg", appearance.menuSelectedBgColor);
    root.style.setProperty("--user-menu-selected-text", getContrastColor(appearance.menuSelectedBgColor, "#ffffff"));
    root.style.setProperty("--bs-primary", appearance.menuSelectedBgColor);
  }
  if (appearance.menuFont) {
    root.style.setProperty("--user-menu-font", appearance.menuFont);
  }
  if (appearance.menuHeaderBgColor) {
    root.style.setProperty("--user-menu-header-bg", appearance.menuHeaderBgColor);
    root.style.setProperty("--user-menu-header-text", getContrastColor(appearance.menuHeaderBgColor, "#ffffff"));
  }
  if (appearance.menuHeaderFont) {
    root.style.setProperty("--user-menu-header-font", appearance.menuHeaderFont);
  }
  if (appearance.menuBackdropColor) {
    root.style.setProperty("--user-menu-backdrop", appearance.menuBackdropColor);
  }

  // 5. Buy & Sell Headers
  if (appearance.buyHeaderBgColor) {
    root.style.setProperty("--user-buy-header-bg", appearance.buyHeaderBgColor);
  }
  if (appearance.buyHeaderTextColor) {
    root.style.setProperty("--user-buy-header-text", appearance.buyHeaderTextColor);
  }
  if (appearance.sellHeaderBgColor) {
    root.style.setProperty("--user-sell-header-bg", appearance.sellHeaderBgColor);
  }
  if (appearance.sellHeaderTextColor) {
    root.style.setProperty("--user-sell-header-text", appearance.sellHeaderTextColor);
  }
}


// Top-level pre-hydration execution: immediately apply saved theme from cache before any component mounts
if (typeof window !== "undefined") {
  try {
    const cached = localStorage.getItem("kuyumcu_active_appearance");
    if (cached) {
      applyAppearanceToDOM(JSON.parse(cached));
    } else {
      const storedUser = localStorage.getItem("kuyumcu_erp_user");
      if (storedUser) {
        const parsed = JSON.parse(storedUser);
        applyAppearanceToDOM(parsed?.appearance);
      } else {
        applyAppearanceToDOM();
      }
    }
  } catch {
    applyAppearanceToDOM();
  }
}

/**
 * Enterprise Theme Applier for Kuyumcu ERP
 * Dynamically applies the logged-in user's Appearance (colors, fonts, grids, menus, headers)
 * configured in /ayarlar/kullanici-tanimlari (TODVZ_KULLANICI) across the entire application.
 */
export const UserThemeApplier: React.FC = () => {
  const { user } = useAuth();

  useEffect(() => {
    // 1. Initial mount check: yalnız aynı kullanıcının önbelleğini uygula (başka kullanıcının teması karışmasın)
    try {
      const storedUserRaw = localStorage.getItem("kuyumcu_erp_user");
      const storedUid = storedUserRaw ? String(JSON.parse(storedUserRaw)?.id || "") : "";
      const cachedUid = localStorage.getItem("kuyumcu_active_appearance_user_id") || "";
      const cached = localStorage.getItem("kuyumcu_active_appearance");
      if (cached && storedUid && cachedUid === storedUid) {
        applyAppearanceToDOM(JSON.parse(cached));
        return;
      }
    } catch {}

    applyAppearanceToDOM(user?.appearance);
    if (user?.appearance && user?.id != null) {
      try {
        localStorage.setItem("kuyumcu_active_appearance", JSON.stringify(user.appearance));
        localStorage.setItem("kuyumcu_active_appearance_user_id", String(user.id));
        if (user.appearance.themeId) {
          localStorage.setItem("kuyumcu_active_theme_id", user.appearance.themeId);
        } else {
          localStorage.removeItem("kuyumcu_active_theme_id");
        }
      } catch {}
    }
  }, []);

  useEffect(() => {
    // 2. Oturum açan kullanıcı değiştiğinde veya profil güncellendiğinde veritabanındaki kullanıcıya özel temayı uygula
    if (!user) {
      try {
        localStorage.removeItem("kuyumcu_active_appearance");
        localStorage.removeItem("kuyumcu_active_theme_id");
        localStorage.removeItem("kuyumcu_active_appearance_user_id");
      } catch {}
      applyAppearanceToDOM(undefined);
      return;
    }

    if (user.appearance) {
      applyAppearanceToDOM(user.appearance);
      try {
        localStorage.setItem("kuyumcu_active_appearance", JSON.stringify(user.appearance));
        localStorage.setItem("kuyumcu_active_appearance_user_id", String(user.id));
        if (user.appearance.themeId) {
          localStorage.setItem("kuyumcu_active_theme_id", user.appearance.themeId);
        } else {
          localStorage.removeItem("kuyumcu_active_theme_id");
        }
      } catch {}
    }
  }, [user?.id, user?.appearance]);

  useEffect(() => {
    // 3. Global listener for live theme events (direct DOM manipulation, no React state conflict)
    const handlePreview = (e: CustomEvent) => {
      if (e.detail) {
        applyAppearanceToDOM(e.detail);
        try {
          localStorage.setItem("kuyumcu_active_appearance", JSON.stringify(e.detail));
          if (user?.id != null) {
            localStorage.setItem("kuyumcu_active_appearance_user_id", String(user.id));
          }
          if (e.detail.themeId) {
            localStorage.setItem("kuyumcu_active_theme_id", e.detail.themeId);
          }
        } catch {}
      }
    };
    window.addEventListener("kuyumcu_preview_appearance" as any, handlePreview);
    return () => {
      window.removeEventListener("kuyumcu_preview_appearance" as any, handlePreview);
    };
  }, [user?.id]);

  return (
    <style>{`
      /* ─────────────────────────────────────────────────────────────
         COMPREHENSIVE DYNAMIC THEME STYLES (TODVZ_KULLANICI)
         ───────────────────────────────────────────────────────────── */

      /* 1. Global Typography & Base Body */
      html:not(.tv-katalog-active),
      body:not(.tv-katalog-active), 
      .dashboard-layout-root, 
      #content, 
      .custom-container, 
      main:not(.tv-katalog-main):not(.tv-katalog-container *),
      .company-definitions-container,
      .user-definitions-container {
        font-family: var(--user-program-font, "Segoe UI", "Inter", -apple-system, BlinkMacSystemFont, sans-serif) !important;
        background-color: var(--user-program-bg, #f8fafc) !important;
        color: var(--user-program-text, #0f172a) !important;
      }

      /* 2. Top Header / Navbar */
      #content > nav.navbar,
      .navbar,
      .top-header,
      header:not(.tv-katalog-header):not(.tv-katalog-container *) {
        background-color: var(--user-window-bg, #ffffff) !important;
        color: var(--user-window-text, #0f172a) !important;
        border-color: rgba(128, 128, 128, 0.15) !important;
      }
      #content > nav.navbar .nav-link,
      #content > nav.navbar .btn,
      #content > nav.navbar .text-dark,
      #content > nav.navbar span {
        color: var(--user-window-text, #0f172a) !important;
      }

      /* 3. Cards, Windows, Panels & Modals */
      .card:not(.fis-theme-card):not([data-fis-theme="active"]),
      .card-body:not(.fis-theme-card-body):not([data-fis-theme="active"]),
      .modal-content, 
      .modal-body,
      .modal-header,
      .modal-footer,
      .offcanvas,
      .dropdown-menu,
      .bg-white:not(.fis-theme-panel):not([data-fis-theme="active"]),
      .bg-body {
        background-color: var(--user-window-bg, #ffffff) !important;
        color: var(--user-window-text, #0f172a) !important;
        font-family: var(--user-program-font, inherit) !important;
      }

      /* Fiş Alış & Satış Kartları ve Dış Dikdörtgen Alanları */
      .fis-theme-card,
      .fis-theme-card-body,
      .fis-theme-panel,
      [data-fis-theme="active"] {
        background-color: var(--active-fis-theme-bg) !important;
      }

      /* Headings & Text within Windows */
      .card h1, .card h2, .card h3, .card h4, .card h5, .card h6,
      .card .h1, .card .h2, .card .h3, .card .h4, .card .h5, .card .h6,
      .card .text-dark,
      .modal h1, .modal h2, .modal h3, .modal h4, .modal h5, .modal h6,
      .modal .text-dark,
      .form-label,
      .form-check-label {
        color: var(--user-window-text, #0f172a) !important;
      }

      /* Secondary/Muted Text */
      .text-secondary,
      .text-muted {
        opacity: 0.85;
      }

      /* 4. Form Inputs & Selects */
      .form-control, 
      .form-select,
      .input-group-text {
        background-color: var(--user-window-bg, #ffffff) !important;
        color: var(--user-window-text, #0f172a) !important;
        border-color: rgba(128, 128, 128, 0.25) !important;
        font-family: var(--user-program-font, inherit) !important;
      }

      /* Input Focus Color */
      .form-control:focus, 
      .form-select:focus {
        border-color: var(--user-window-focus, #3b82f6) !important;
        box-shadow: 0 0 0 0.2rem rgba(59, 130, 246, 0.25) !important;
      }

      /* 5. Grids & Data Tables */
      table, 
      .table {
        background-color: var(--user-grid-bg, #ffffff) !important;
        font-family: var(--user-grid-font, var(--user-program-font, inherit)) !important;
        color: var(--user-grid-text, inherit) !important;
      }

      table th, 
      .table th, 
      table thead th, 
      .table thead th, 
      .table-light th,
      .table thead tr {
        background-color: var(--user-grid-header-bg, #cbe5ff) !important;
        color: var(--user-grid-header-text, #0f172a) !important;
        font-family: var(--user-grid-font, var(--user-program-font, inherit)) !important;
        font-weight: 600 !important;
        border-color: rgba(128, 128, 128, 0.2) !important;
      }

      table td, 
      .table td, 
      table tbody td, 
      .table tbody td,
      .table-striped > tbody > tr:nth-of-type(odd) > * {
        background-color: var(--user-grid-bg, #ffffff) !important;
        color: var(--user-grid-text, #0f172a) !important;
        font-family: var(--user-grid-font, var(--user-program-font, inherit)) !important;
        border-color: rgba(128, 128, 128, 0.15) !important;
      }

      /* 6. Sidebar & Menu Theme */
      #miniSidebar {
        background-color: var(--user-menu-bg, #ffffff) !important;
        font-family: var(--user-menu-font, var(--user-program-font, inherit)) !important;
        color: var(--user-menu-text, #0f172a) !important;
        border-color: rgba(128, 128, 128, 0.15) !important;
      }

      #miniSidebar .brand-logo {
        background-color: var(--user-menu-header-bg, var(--user-menu-bg, #ffffff)) !important;
        border-bottom: 1px solid rgba(128, 128, 128, 0.15);
      }

      #miniSidebar .brand-logo .site-logo-text:not(.gold-logo-text) {
        font-family: var(--user-menu-header-font, var(--user-menu-font, inherit)) !important;
        color: var(--user-menu-header-text, var(--user-menu-text, #0f172a)) !important;
      }

      #miniSidebar .nav-link,
      #miniSidebar .dropdown-toggle,
      #miniSidebar .accordion-button,
      #miniSidebar .nav-heading {
        font-family: var(--user-menu-font, var(--user-program-font, inherit)) !important;
        color: var(--user-menu-text, #0f172a) !important;
      }

      #miniSidebar .nav-link:hover,
      #miniSidebar .dropdown-toggle:hover {
        background-color: rgba(128, 128, 128, 0.08) !important;
      }

      #miniSidebar .nav-link.active,
      #miniSidebar .nav-link.active .text,
      #miniSidebar .nav-link.active span,
      #miniSidebar .nav-link.active svg,
      #miniSidebar .dropdown-item.active {
        background-color: var(--user-menu-selected-bg, #0284c7) !important;
        color: var(--user-menu-selected-text, #ffffff) !important;
        border-radius: 6px !important;
        outline: none !important;
        border: none !important;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.12) !important;
      }

      #miniSidebar .dropdown-menu {
        background-color: transparent !important;
      }

      #miniSidebar .upgrade-ui,
      #miniSidebar .upgrade-ui > div {
        background-color: var(--user-menu-bg, #ffffff) !important;
        color: var(--user-menu-text, #0f172a) !important;
      }

      #miniSidebar .upgrade-ui h6,
      #miniSidebar .upgrade-ui span {
        color: var(--user-menu-text, #0f172a) !important;
      }

      .sidebar-backdrop {
        background-color: rgba(255, 255, 255, 0.12) !important;
        backdrop-filter: blur(4px) !important;
        -webkit-backdrop-filter: blur(4px) !important;
      }

      /* 7. Definition Pages (Ürün, Vezne, Yazıcı Tanımları) Theme Integration */
      .list-group-item.active,
      .list-group-item.active.bg-primary {
        background-color: var(--user-menu-selected-bg, var(--user-window-focus, #0284c7)) !important;
        border-color: var(--user-menu-selected-bg, var(--user-window-focus, #0284c7)) !important;
        color: var(--user-menu-selected-text, #ffffff) !important;
      }

      .list-group-item.active div,
      .list-group-item.active span:not(.badge),
      .list-group-item.active strong {
        color: var(--user-menu-selected-text, #ffffff) !important;
      }

      .nav-pills .nav-link.active {
        background-color: var(--user-menu-selected-bg, var(--user-window-focus, #0284c7)) !important;
        color: var(--user-menu-selected-text, #ffffff) !important;
      }

      .text-primary,
      h6.text-primary,
      h5.text-primary {
        color: var(--user-menu-selected-bg, var(--user-window-focus, #0284c7)) !important;
      }

      .badge.bg-primary {
        background-color: var(--user-menu-selected-bg, var(--user-window-focus, #0284c7)) !important;
        color: var(--user-menu-selected-text, #ffffff) !important;
      }

      /* 8. Action Toolbar & Tabs */
      .erp-action-toolbar-wrapper,
      .erp-action-toolbar-wrapper .card {
        background-color: var(--user-window-bg, #ffffff) !important;
        border-color: rgba(128, 128, 128, 0.2) !important;
      }

      .nav-tabs {
        border-color: rgba(128, 128, 128, 0.2) !important;
      }
      .nav-tabs .nav-link {
        color: var(--user-window-text, inherit) !important;
      }
      .nav-tabs .nav-link.active {
        background-color: var(--user-window-bg, #ffffff) !important;
        color: var(--user-window-focus, #0284c7) !important;
        border-color: rgba(128, 128, 128, 0.2) rgba(128, 128, 128, 0.2) var(--user-window-bg, #ffffff) !important;
      }

      /* 9. Buy & Sell Slip Headers */
      .buy-header, 
      [data-theme-role="buy-header"] {
        background-color: var(--user-buy-header-bg, #f0fdf4) !important;
        color: var(--user-buy-header-text, #166534) !important;
      }

      .sell-header, 
      [data-theme-role="sell-header"] {
        background-color: var(--user-sell-header-bg, #fef3c7) !important;
        color: var(--user-sell-header-text, #92400e) !important;
      }

      /* Mükerrer Seri No / Belge No kırmızı vurgusu (tema background !important kuralını ezer) */
      input.form-control.erp-mukerrer-input,
      input.form-control.erp-mukerrer-input:focus {
        background-color: #fecaca !important;
        border: 2px solid #dc2626 !important;
        color: #991b1b !important;
        font-weight: 700 !important;
        box-shadow: 0 0 0 2px rgba(220, 38, 38, 0.25) !important;
      }

      /* ─────────────────────────────────────────────────────────────
         10. 6 FARKLI SIDEBAR YERLEŞİM DÜZENİ VE SAYFA UYUMLULUĞU
         ───────────────────────────────────────────────────────────── */

      /* 1. HOVER MODU: Mouse gelince açılır, gidince mini olur */
      @media (min-width: 1200px) {
        html[data-sidebar-style="hover"] #miniSidebar {
          width: 68px !important;
          overflow: visible !important;
          transition: width 0.22s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.22s ease !important;
          z-index: 1045 !important;
        }
        html[data-sidebar-style="hover"] #content {
          margin-left: 68px !important;
          width: calc(100% - 68px) !important;
          transition: margin-left 0.22s ease !important;
        }
        html[data-sidebar-style="hover"] #miniSidebar:not(:hover) .site-logo-text,
        html[data-sidebar-style="hover"] #miniSidebar:not(:hover) .sidebar-menu-title,
        html[data-sidebar-style="hover"] #miniSidebar:not(:hover) .accordion-button::after,
        html[data-sidebar-style="hover"] #miniSidebar:not(:hover) .sidebar-submenu-list,
        html[data-sidebar-style="hover"] #miniSidebar:not(:hover) .bottom-user-details,
        html[data-sidebar-style="hover"] #miniSidebar:not(:hover) .nav-heading {
          display: none !important;
        }
        html[data-sidebar-style="hover"] #miniSidebar:not(:hover) .brand-logo {
          justify-content: center !important;
          padding: 0.5rem 0.25rem !important;
        }
        html[data-sidebar-style="hover"] #miniSidebar:not(:hover) .sidebar-parent-item .nav-link,
        html[data-sidebar-style="hover"] #miniSidebar:not(:hover) .accordion-button {
          justify-content: center !important;
          padding: 0.65rem 0.25rem !important;
        }
        html[data-sidebar-style="hover"] #miniSidebar:hover {
          width: 270px !important;
          z-index: 1060 !important;
          box-shadow: 6px 0 25px rgba(0, 0, 0, 0.18) !important;
        }
        html[data-sidebar-style="hover"] #miniSidebar:hover .site-logo-text,
        html[data-sidebar-style="hover"] #miniSidebar:hover .sidebar-menu-title,
        html[data-sidebar-style="hover"] #miniSidebar:hover .text,
        html[data-sidebar-style="hover"] #miniSidebar:hover .accordion-button::after,
        html[data-sidebar-style="hover"] #miniSidebar:hover .sidebar-submenu-list,
        html[data-sidebar-style="hover"] #miniSidebar:hover .bottom-user-details,
        html[data-sidebar-style="hover"] #miniSidebar:hover .nav-heading,
        html[data-sidebar-style="hover"] #miniSidebar:hover .sidebar-chevron,
        html[data-sidebar-style="hover"] #miniSidebar:hover .badge {
          display: inline-block !important;
        }
        html[data-sidebar-style="hover"] #miniSidebar:hover .sidebar-menu-title {
          display: block !important;
          text-align: left !important;
        }
        html[data-sidebar-style="hover"] #miniSidebar:hover .brand-logo {
          justify-content: flex-start !important;
          padding: 0.75rem 1rem !important;
        }
        html[data-sidebar-style="hover"] #miniSidebar:hover .sidebar-parent-item .nav-link,
        html[data-sidebar-style="hover"] #miniSidebar:hover .accordion-button,
        html[data-sidebar-style="hover"] #miniSidebar:hover .sidebar-menu-btn {
          justify-content: flex-start !important;
          text-align: left !important;
          padding: 0.65rem 0.85rem !important;
        }
        html[data-sidebar-style="hover"] #miniSidebar:hover .sidebar-flyout-trigger {
          justify-content: flex-start !important;
          padding: 10px 1rem !important;
        }
        html[data-sidebar-style="hover"] #miniSidebar:hover .sidebar-flyout-trigger > div {
          justify-content: flex-start !important;
        }
      }

      /* 2. KLASİK MOD: Mevcut Standart Dikey Akordeon (Açıkken 270px, Kapatınca 60px) - Varsayılan Güvenli Mod */
      @media (min-width: 1200px) {
        html:not([data-sidebar-style]):not(.collapsed) #miniSidebar,
        html[data-sidebar-style="classic"]:not(.collapsed) #miniSidebar,
        html:not([data-sidebar-style]).expanded #miniSidebar,
        html[data-sidebar-style="classic"].expanded #miniSidebar {
          width: 270px !important;
          transform: translateX(0) !important;
        }
        html:not([data-sidebar-style]):not(.collapsed) #content,
        html[data-sidebar-style="classic"]:not(.collapsed) #content,
        html:not([data-sidebar-style]).expanded #content,
        html[data-sidebar-style="classic"].expanded #content {
          margin-left: 270px !important;
          width: calc(100% - 270px) !important;
        }

        html:not([data-sidebar-style]).collapsed #miniSidebar,
        html[data-sidebar-style="classic"].collapsed #miniSidebar {
          width: 60px !important;
          transform: translateX(0) !important;
        }
        html:not([data-sidebar-style]).collapsed #content,
        html[data-sidebar-style="classic"].collapsed #content {
          margin-left: 60px !important;
          width: calc(100% - 60px) !important;
        }
      }

      /* 3. FLYOUT MODU: Yan Açılır Bağımsız Kart (Açıkken 270px, Kapatınca 60px) */
      @media (min-width: 1200px) {
        html[data-sidebar-style="flyout"]:not(.collapsed) #miniSidebar,
        html[data-sidebar-style="flyout"].expanded #miniSidebar {
          width: 270px !important;
          transform: translateX(0) !important;
          overflow: visible !important;
          z-index: 1045 !important;
        }
        html[data-sidebar-style="flyout"]:not(.collapsed) #content,
        html[data-sidebar-style="flyout"].expanded #content {
          margin-left: 270px !important;
          width: calc(100% - 270px) !important;
        }

        html[data-sidebar-style="flyout"].collapsed #miniSidebar {
          width: 60px !important;
          transform: translateX(0) !important;
          overflow: visible !important;
          z-index: 1045 !important;
        }
        html[data-sidebar-style="flyout"].collapsed #content {
          margin-left: 60px !important;
          width: calc(100% - 60px) !important;
        }
        html[data-sidebar-style="flyout"] .sidebar-menu-wrapper {
          overflow-y: auto !important;
          overflow-x: visible !important;
        }
      }

      html[data-sidebar-style="flyout"].collapsed #miniSidebar .sidebar-menu-title,
      html[data-sidebar-style="flyout"].collapsed #miniSidebar .sidebar-chevron {
        display: none !important;
      }
      html[data-sidebar-style="flyout"].collapsed #miniSidebar .sidebar-flyout-trigger {
        padding: 8px 0 !important;
        justify-content: center !important;
      }
      html[data-sidebar-style="flyout"].collapsed #miniSidebar .sidebar-flyout-trigger > div {
        justify-content: center !important;
      }

      /* Flyout Menü Kartı Stilleri (Sayfaların altında kalmayan yüksek z-index, tam kaydırılabilir) */
      .sidebar-flyout-card {
        background-color: #ffffff !important;
        border: 1.5px solid #cbd5e1 !important;
        border-radius: 12px !important;
        box-shadow: 0 18px 45px rgba(0, 0, 0, 0.26), 0 6px 18px rgba(0, 0, 0, 0.12) !important;
        padding: 8px 6px 16px 6px !important;
        min-width: 250px !important;
        max-width: 340px !important;
        z-index: 1350 !important;
        overflow-y: auto !important;
        overflow-x: hidden !important;
        scrollbar-width: thin !important;
        scrollbar-color: #94a3b8 #f1f5f9 !important;
        animation: flyoutFadeIn 0.15s ease-out;
      }
      .sidebar-flyout-card::-webkit-scrollbar {
        width: 6px !important;
      }
      .sidebar-flyout-card::-webkit-scrollbar-track {
        background: #f8fafc !important;
        border-radius: 4px !important;
      }
      .sidebar-flyout-card::-webkit-scrollbar-thumb {
        background-color: #94a3b8 !important;
        border-radius: 4px !important;
      }
      .sidebar-flyout-card::-webkit-scrollbar-thumb:hover {
        background-color: #64748b !important;
      }
      .sidebar-flyout-card::before {
        content: "";
        position: absolute;
        top: 0;
        bottom: 0;
        left: -12px;
        width: 12px;
      }
      @keyframes flyoutFadeIn {
        from {
          opacity: 0;
          transform: translateX(-6px) scale(0.98);
        }
        to {
          opacity: 1;
          transform: translateX(0) scale(1);
        }
      }
      .sidebar-flyout-item {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px 10px;
        border-radius: 8px;
        color: #1e293b;
        font-size: 0.84rem;
        font-weight: 500;
        text-decoration: none;
        transition: all 0.15s ease;
      }
      .sidebar-flyout-item:hover {
        background-color: #f1f5f9;
        color: #0284c7;
      }
      .sidebar-flyout-item.active {
        background-color: #e2e8f0;
        color: #0f172a;
        font-weight: 600;
      }

      /* TÜM YATAY HEADER MODLARI: Masaüstünde (>=1200px) Dikey Sidebar ASLA Açılmaz, Üst Menü Görünür */
      @media (min-width: 1200px) {
        html[data-nav-orientation="horizontal"] #miniSidebar,
        html.expanded[data-nav-orientation="horizontal"] #miniSidebar {
          display: none !important;
          width: 0 !important;
          transform: translateX(-100%) !important;
        }
        html[data-nav-orientation="horizontal"] .sidebar-backdrop,
        html.expanded[data-nav-orientation="horizontal"] .sidebar-backdrop {
          display: none !important;
        }
        html[data-nav-orientation="horizontal"] #content,
        html.expanded[data-nav-orientation="horizontal"] #content {
          margin-left: 0 !important;
          margin-right: 0 !important;
          width: 100% !important;
          min-width: 100% !important;
        }
        html[data-nav-orientation="horizontal"] .sidebar-toggle-btn,
        body[data-nav-orientation="horizontal"] .sidebar-toggle-btn {
          display: none !important;
        }
      }

      /* Küçük ekranlarda (< 1200px) üst menü seçili olsa bile sol menü oku KESİNLİKLE görünür ve tıklanabilir */
      @media (max-width: 1199.98px) {
        .sidebar-toggle-btn,
        html[data-nav-orientation="horizontal"] .sidebar-toggle-btn,
        body[data-nav-orientation="horizontal"] .sidebar-toggle-btn {
          display: inline-flex !important;
          visibility: visible !important;
          opacity: 1 !important;
          pointer-events: auto !important;
          width: 32px !important;
          height: 32px !important;
        }
      }

      .navbar-glass,
      html[data-nav-orientation="horizontal"] .navbar-glass {
        left: 0 !important;
        right: 0 !important;
        width: 100% !important;
        margin-left: 0 !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        -webkit-font-smoothing: antialiased !important;
        -moz-osx-font-smoothing: grayscale !important;
        text-rendering: optimizeLegibility !important;
      }

      /* 7. ULTRA KOMPAKT DAR MENÜ (Küçük Sidebar: 215px / 54px) */
      @media (min-width: 1200px) {
        html[data-sidebar-style="compact"]:not(.collapsed) #miniSidebar,
        html[data-sidebar-style="compact"].expanded #miniSidebar {
          width: 215px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="compact"]:not(.collapsed) #content,
        html[data-sidebar-style="compact"].expanded #content {
          margin-left: 215px !important;
          width: calc(100% - 215px) !important;
        }
        html[data-sidebar-style="compact"].collapsed #miniSidebar {
          width: 54px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="compact"].collapsed #content {
          margin-left: 54px !important;
          width: calc(100% - 54px) !important;
        }
        html[data-sidebar-style="compact"] #miniSidebar .brand-logo {
          min-height: 44px !important;
          padding: 0.35rem 0.6rem !important;
        }
        html[data-sidebar-style="compact"] #miniSidebar .brand-logo .site-logo-img {
          width: 26px !important;
          height: 26px !important;
        }
        html[data-sidebar-style="compact"] #miniSidebar .brand-logo .site-logo-text {
          font-size: 0.96rem !important;
        }
        html[data-sidebar-style="compact"] #miniSidebar .nav-link,
        html[data-sidebar-style="compact"] #miniSidebar .accordion-button,
        html[data-sidebar-style="compact"] #miniSidebar .sidebar-menu-btn {
          padding: 0.34rem 0.6rem !important;
          font-size: 0.78rem !important;
        }
        html[data-sidebar-style="compact"] #miniSidebar .sidebar-menu-title {
          font-size: 0.79rem !important;
        }
        html[data-sidebar-style="compact"] #miniSidebar .sidebar-icon-pill {
          width: 22px !important;
          height: 22px !important;
          padding: 2px !important;
        }
        html[data-sidebar-style="compact"] #miniSidebar .sidebar-submenu-list .nav-link {
          padding: 0.25rem 0.55rem !important;
          font-size: 0.75rem !important;
        }
      }

      /* 8. GENİŞ KONFORLU MENÜ (Büyük Sidebar: 320px / 72px) */
      @media (min-width: 1200px) {
        html[data-sidebar-style="wide"]:not(.collapsed) #miniSidebar,
        html[data-sidebar-style="wide"].expanded #miniSidebar {
          width: 320px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="wide"]:not(.collapsed) #content,
        html[data-sidebar-style="wide"].expanded #content {
          margin-left: 320px !important;
          width: calc(100% - 320px) !important;
        }
        html[data-sidebar-style="wide"].collapsed #miniSidebar {
          width: 72px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="wide"].collapsed #content {
          margin-left: 72px !important;
          width: calc(100% - 72px) !important;
        }
        html[data-sidebar-style="wide"] #miniSidebar .brand-logo {
          min-height: 62px !important;
          padding: 0.85rem 1.2rem !important;
        }
        html[data-sidebar-style="wide"] #miniSidebar .brand-logo .site-logo-img {
          width: 40px !important;
          height: 40px !important;
        }
        html[data-sidebar-style="wide"] #miniSidebar .brand-logo .site-logo-text {
          font-size: 1.32rem !important;
        }
        html[data-sidebar-style="wide"]:not(.collapsed) #miniSidebar .sidebar-menu-section {
          padding: 2px 8px !important;
        }
        html[data-sidebar-style="wide"]:not(.collapsed) #miniSidebar .accordion-button,
        html[data-sidebar-style="wide"]:not(.collapsed) #miniSidebar .sidebar-menu-btn {
          padding: 0.72rem 0.95rem !important;
          border-radius: 12px !important;
          border: 1px solid rgba(15, 23, 42, 0.07) !important;
          box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04) !important;
          margin-bottom: 3px !important;
        }
        html[data-sidebar-style="wide"] #miniSidebar .sidebar-icon-pill {
          width: 34px !important;
          height: 34px !important;
          border-radius: 10px !important;
        }
        html[data-sidebar-style="wide"] #miniSidebar .sidebar-menu-title {
          font-size: 0.96rem !important;
          font-weight: 700 !important;
        }
        html[data-sidebar-style="wide"] #miniSidebar .sidebar-submenu-list .nav-link {
          padding: 0.5rem 0.85rem !important;
          font-size: 0.88rem !important;
          border-radius: 8px !important;
        }
      }

      /* 9. YÜZEN ADA MENÜ (Floating Rounded Card: 256px / 64px) */
      @media (min-width: 1200px) {
        html[data-sidebar-style="floating"] #miniSidebar {
          top: 10px !important;
          left: 10px !important;
          bottom: 10px !important;
          height: calc(100vh - 20px) !important;
          border-radius: 16px !important;
          border: 1px solid rgba(15, 23, 42, 0.1) !important;
          box-shadow: 0 12px 32px rgba(15, 23, 42, 0.14), 0 2px 8px rgba(15, 23, 42, 0.06) !important;
          overflow: hidden !important;
          z-index: 1045 !important;
        }
        html[data-sidebar-style="floating"] #miniSidebar .brand-logo {
          border-top-left-radius: 15px !important;
          border-top-right-radius: 15px !important;
        }
        html[data-sidebar-style="floating"]:not(.collapsed) #miniSidebar,
        html[data-sidebar-style="floating"].expanded #miniSidebar {
          width: 256px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="floating"]:not(.collapsed) #content,
        html[data-sidebar-style="floating"].expanded #content {
          margin-left: 276px !important;
          width: calc(100% - 276px) !important;
        }
        html[data-sidebar-style="floating"].collapsed #miniSidebar {
          width: 64px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="floating"].collapsed #content {
          margin-left: 84px !important;
          width: calc(100% - 84px) !important;
        }
      }

      /* 10. SAĞ SABİT MENÜ (Right-Anchored Sidebar: 270px / 60px) */
      @media (min-width: 1200px) {
        html[data-sidebar-style="right"] #miniSidebar {
          left: auto !important;
          right: 0 !important;
          border-right: none !important;
          border-left: 1px solid #e2e8f0 !important;
          box-shadow: -4px 0 18px rgba(15, 23, 42, 0.07) !important;
        }
        html[data-sidebar-style="right"]:not(.collapsed) #miniSidebar,
        html[data-sidebar-style="right"].expanded #miniSidebar {
          width: 270px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="right"]:not(.collapsed) #content,
        html[data-sidebar-style="right"].expanded #content {
          margin-left: 0 !important;
          margin-right: 270px !important;
          width: calc(100% - 270px) !important;
        }
        html[data-sidebar-style="right"].collapsed #miniSidebar {
          width: 60px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="right"].collapsed #content {
          margin-left: 0 !important;
          margin-right: 60px !important;
          width: calc(100% - 60px) !important;
        }
      }

      /* 13. İKONLU KUTU GRİD MENÜ (RailGrid: 268px / 68px) */
      .railgrid-tiles-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }
      .railgrid-tile-card {
        min-height: 82px;
        transition: transform 0.14s ease, box-shadow 0.14s ease !important;
      }
      .railgrid-tile-card:hover {
        transform: translateY(-2px);
        box-shadow: 0 6px 14px rgba(15, 23, 42, 0.08) !important;
      }
      @media (min-width: 1200px) {
        html[data-sidebar-style="railgrid"]:not(.collapsed) #miniSidebar,
        html[data-sidebar-style="railgrid"].expanded #miniSidebar {
          width: 268px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="railgrid"]:not(.collapsed) #content,
        html[data-sidebar-style="railgrid"].expanded #content {
          margin-left: 268px !important;
          width: calc(100% - 268px) !important;
        }
        html[data-sidebar-style="railgrid"].collapsed #miniSidebar {
          width: 68px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="railgrid"].collapsed #content {
          margin-left: 68px !important;
          width: calc(100% - 68px) !important;
        }
        html[data-sidebar-style="railgrid"].collapsed .railgrid-tiles-grid {
          grid-template-columns: 1fr !important;
          gap: 6px !important;
        }
        html[data-sidebar-style="railgrid"].collapsed .railgrid-tile-card {
          min-height: 46px !important;
          padding: 4px !important;
        }
        html[data-sidebar-style="railgrid"].collapsed .railgrid-tile-title,
        html[data-sidebar-style="railgrid"].collapsed .railgrid-tile-count,
        html[data-sidebar-style="railgrid"].collapsed .railgrid-footer-time {
          display: none !important;
        }
      }

      /* 14. KLASÖR AĞACI (TREE) MENÜ (Tree: 268px / 62px) */
      .tree-branch-children {
        margin-left: 14px;
        padding-left: 10px;
        border-left: 1.5px dashed #cbd5e1;
      }
      .tree-node-link {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px 8px;
        border-radius: 6px;
        font-size: 0.78rem;
        font-weight: 500;
        color: #1e293b;
        text-decoration: none;
        transition: background-color 0.12s ease, color 0.12s ease;
      }
      .tree-node-link:hover {
        background-color: #f1f5f9;
        color: #0284c7;
      }
      .tree-node-link.active {
        background-color: #e0f2fe;
        color: #0369a1;
        font-weight: 700;
      }
      @media (min-width: 1200px) {
        html[data-sidebar-style="tree"]:not(.collapsed) #miniSidebar,
        html[data-sidebar-style="tree"].expanded #miniSidebar {
          width: 268px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="tree"]:not(.collapsed) #content,
        html[data-sidebar-style="tree"].expanded #content {
          margin-left: 268px !important;
          width: calc(100% - 268px) !important;
        }
        html[data-sidebar-style="tree"].collapsed #miniSidebar {
          width: 62px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="tree"].collapsed #content {
          margin-left: 62px !important;
          width: calc(100% - 62px) !important;
        }
        html[data-sidebar-style="tree"].collapsed .tree-toolbar,
        html[data-sidebar-style="tree"].collapsed .tree-branch-children,
        html[data-sidebar-style="tree"].collapsed .tree-node-title,
        html[data-sidebar-style="tree"].collapsed .tree-plus-box {
          display: none !important;
        }
      }

      /* 15. ARAMA ODAKLI AKILLI MENÜ (Command: 285px / 64px) */
      @media (min-width: 1200px) {
        html[data-sidebar-style="command"]:not(.collapsed) #miniSidebar,
        html[data-sidebar-style="command"].expanded #miniSidebar {
          width: 285px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="command"]:not(.collapsed) #content,
        html[data-sidebar-style="command"].expanded #content {
          margin-left: 285px !important;
          width: calc(100% - 285px) !important;
        }
        html[data-sidebar-style="command"].collapsed #miniSidebar {
          width: 64px !important;
          transform: translateX(0) !important;
        }
        html[data-sidebar-style="command"].collapsed #content {
          margin-left: 64px !important;
          width: calc(100% - 64px) !important;
        }
        html[data-sidebar-style="command"].collapsed .sidebar-command-search-wrap {
          display: none !important;
        }
      }

      /* 5. DUAL MODU: Çift Kademeli İkon Şeridi + Yan Panel */
      @media (min-width: 1200px) {
        /* Açık Durum (Expanded): 270px (64px ikon şeridi + 206px sağ panel) */
        html[data-sidebar-style="dual"]:not(.collapsed) #miniSidebar {
          width: 270px !important;
          transition: width 0.2s cubic-bezier(0.4, 0, 0.2, 1) !important;
        }
        html[data-sidebar-style="dual"]:not(.collapsed) #content {
          margin-left: 270px !important;
          width: calc(100% - 270px) !important;
          transition: margin-left 0.2s cubic-bezier(0.4, 0, 0.2, 1), width 0.2s cubic-bezier(0.4, 0, 0.2, 1) !important;
        }
        html[data-sidebar-style="dual"] .navbar-glass {
          left: 0 !important;
          right: 0 !important;
          width: 100% !important;
          margin-left: 0 !important;
        }

        /* Kapalı Durum (Collapsed): Kapatma butonuna basıldığında sağ panel kapanır, sadece 64px ikon şeridi kalır */
        html[data-sidebar-style="dual"].collapsed #miniSidebar {
          width: 64px !important;
          overflow: hidden !important;
          transition: width 0.2s cubic-bezier(0.4, 0, 0.2, 1) !important;
        }
        html[data-sidebar-style="dual"].collapsed #miniSidebar .sidebar-dual-subpanel {
          display: none !important;
        }
        html[data-sidebar-style="dual"].collapsed #miniSidebar .brand-logo {
          padding-left: 6px !important;
          padding-right: 6px !important;
          justify-content: center !important;
        }
        html[data-sidebar-style="dual"].collapsed #miniSidebar .brand-logo .site-logo-text {
          display: none !important;
        }
        html[data-sidebar-style="dual"].collapsed #miniSidebar .brand-logo img {
          margin-right: 0 !important;
        }
        html[data-sidebar-style="dual"].collapsed #content {
          margin-left: 64px !important;
          width: calc(100% - 64px) !important;
          transition: margin-left 0.2s cubic-bezier(0.4, 0, 0.2, 1), width 0.2s cubic-bezier(0.4, 0, 0.2, 1) !important;
        }
      }

      /* Mobil / Tablet Ekranlar için Genel Uyum (< 1200px): TÜM Stillerde Sidebar Yandan Çekmece Olarak Açılır */
      @media (max-width: 1199.98px) {
        #miniSidebar {
          width: 280px !important;
          max-width: 85vw !important;
          position: fixed !important;
          top: 0 !important;
          bottom: 0 !important;
          left: 0 !important;
          height: 100vh !important;
          display: block !important;
          z-index: 1065 !important;
          box-shadow: 0 0 35px rgba(0, 0, 0, 0.35) !important;
          transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1) !important;
          overflow-y: auto !important;
        }
        html.collapsed #miniSidebar,
        html:not(.expanded) #miniSidebar {
          transform: translateX(-100%) !important;
        }
        html.expanded #miniSidebar {
          transform: translateX(0) !important;
        }
        #content {
          margin-left: 0 !important;
          width: 100% !important;
          min-width: 100% !important;
        }
        .navbar-glass {
          left: 0 !important;
          right: 0 !important;
          width: 100% !important;
          margin-left: 0 !important;
        }
      }

    `}</style>
  );
};

export default UserThemeApplier;
