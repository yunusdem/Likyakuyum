export interface PanoTheme {
  id: string;
  name: string;
  shortName: string;
  description: string;
  tag: string;
  category?: "modern" | "classic-led";
  layout: "cyber-exchange" | "sarraf-vitrin" | "card-grid" | "table-ticker" | "led-matrix" | "led-change-office";
  isDefault?: boolean;
  isLight?: boolean;
  badgeBg: "primary" | "warning" | "info" | "light" | "success" | "secondary" | "danger" | "dark";
  bg: string;
  containerBg: string;
  cardBg: string;
  borderColor: string;
  alisBg: string;
  alisBorder: string;
  alisTextColor: string;
  satisBg: string;
  satisBorder: string;
  satisTextColor: string;
  codeColor: string;
  rateColor: string;
  labelColor?: string;
  headerTextColor?: string;
  rateShadow?: string;
  meshOpacity?: number;
  previewColors: string[];
}

export const PANO_TEMPLATES: PanoTheme[] = [
  {
    id: "classic-cyber",
    name: "Borsa & Siber LED (Varsayılan)",
    shortName: "Siber LED",
    description: "Mevcut popüler tasarım; sol sütunda dev USD/EUR, dalgalanan 3D bayraklar, sağ sütunda diğer dövizler ve siber mesh arka plan.",
    tag: "Varsayılan",
    layout: "cyber-exchange",
    isDefault: true,
    badgeBg: "primary",
    bg: "#161920",
    containerBg: "#161920",
    cardBg: "rgba(0, 0, 0, 0.45)",
    borderColor: "rgba(255, 255, 255, 0.25)",
    alisBg: "#8a2428",
    alisBorder: "#ef4444",
    alisTextColor: "#f87171",
    satisBg: "#1b5e32",
    satisBorder: "#22c55e",
    satisTextColor: "#4ade80",
    codeColor: "#facc15",
    rateColor: "#ffffff",
    rateShadow: "0 0 8px rgba(255, 255, 255, 0.3)",
    meshOpacity: 0.18,
    previewColors: ["#161920", "#ef4444", "#22c55e", "#facc15"],
  },
  {
    id: "sarraf-vitrin",
    name: "Kuyumcu & Sarrafiye TV Panosu (Vitrin Ekranı)",
    shortName: "Kuyumcu Vitrin",
    description: "Görseldeki TV vitrin tasarımı: Üstte 24 Ayar ve 22 Ayar büyük altın külçeli satırlar, altta çift sütun altın paralar (Çeyrek, Yarım, Tam, Ata, Gümüş); kırmızı Alış, yeşil Satış değerleri.",
    tag: "Vitrin Görünümü",
    layout: "sarraf-vitrin",
    badgeBg: "warning",
    bg: "linear-gradient(180deg, #181b22 0%, #0d0f14 100%)",
    containerBg: "#0d0f14",
    cardBg: "rgba(22, 26, 35, 0.8)",
    borderColor: "rgba(255, 255, 255, 0.15)",
    alisBg: "transparent",
    alisBorder: "#ef4444",
    alisTextColor: "#f87171",
    satisBg: "transparent",
    satisBorder: "#22c55e",
    satisTextColor: "#4ade80",
    codeColor: "#ffffff",
    rateColor: "#ffffff",
    rateShadow: "0 0 10px rgba(0, 0, 0, 0.6)",
    meshOpacity: 0.05,
    previewColors: ["#0d0f14", "#d4af37", "#f87171", "#4ade80"],
  },
  {
    id: "card-grid",
    name: "Modern Finans Kartları (Glassmorphism Grid)",
    shortName: "Finans Kartları",
    description: "Tüm döviz ve altınların modern 3D buzlu cam kartlar (grid) halinde dizildiği, rozetli, parıltılı ve trend göstergeleri içeren yüksek teknolojili ekran.",
    tag: "Modern Grid",
    layout: "card-grid",
    badgeBg: "info",
    bg: "linear-gradient(135deg, #070c18 0%, #0f172a 50%, #0b1120 100%)",
    containerBg: "#070c18",
    cardBg: "rgba(30, 41, 59, 0.65)",
    borderColor: "rgba(56, 189, 248, 0.25)",
    alisBg: "rgba(239, 68, 68, 0.22)",
    alisBorder: "#f43f5e",
    alisTextColor: "#fda4af",
    satisBg: "rgba(16, 185, 129, 0.2)",
    satisBorder: "#10b981",
    satisTextColor: "#6ee7b7",
    codeColor: "#38bdf8",
    rateColor: "#ffffff",
    rateShadow: "0 0 12px rgba(56, 189, 248, 0.35)",
    meshOpacity: 0.12,
    previewColors: ["#070c18", "#38bdf8", "#10b981", "#f43f5e"],
  },
  {
    id: "table-ticker",
    name: "Kapalıçarşı & LED Borsa Tablosu",
    shortName: "LED Borsa Tablosu",
    description: "Kapalıçarşı ve borsa salonları tipi tam ekran şerit liste; sıra numaralı, yüksek kontrastlı LED satırlar, hızlı tarama ve yüksek okunabilirlik.",
    tag: "Borsa Şerit Tablo",
    layout: "table-ticker",
    badgeBg: "success",
    bg: "#050907",
    containerBg: "#050907",
    cardBg: "rgba(10, 25, 15, 0.8)",
    borderColor: "rgba(34, 197, 94, 0.3)",
    alisBg: "rgba(220, 38, 38, 0.28)",
    alisBorder: "#ef4444",
    alisTextColor: "#f87171",
    satisBg: "rgba(34, 197, 94, 0.25)",
    satisBorder: "#22c55e",
    satisTextColor: "#4ade80",
    codeColor: "#4ade80",
    rateColor: "#86efac",
    rateShadow: "0 0 10px rgba(74, 222, 128, 0.5)",
    meshOpacity: 0.08,
    previewColors: ["#050907", "#22c55e", "#4ade80", "#ef4444"],
  },
  {
    id: "light-vitrin",
    name: "Aydınlık Sarraf Vitrini (Güneş Işığı Uyumlu)",
    shortName: "Açık Vitrin",
    description: "Gündüz ve güneş ışığı alan dış vitrin ekranları için yansımayı önleyen beyaz/platin zemin, yüksek kontrastlı siyah yazılar ve net vitrin görünümü.",
    tag: "Gündüz & Açık",
    layout: "sarraf-vitrin",
    isLight: true,
    badgeBg: "light",
    bg: "linear-gradient(180deg, #f8fafc 0%, #e2e8f0 100%)",
    containerBg: "#f8fafc",
    cardBg: "rgba(255, 255, 255, 0.95)",
    borderColor: "#94a3b8",
    alisBg: "transparent",
    alisBorder: "#b91c1c",
    alisTextColor: "#b91c1c",
    satisBg: "transparent",
    satisBorder: "#15803d",
    satisTextColor: "#15803d",
    codeColor: "#000000",
    rateColor: "#000000",
    labelColor: "#000000",
    headerTextColor: "#000000",
    rateShadow: "none",
    meshOpacity: 0.04,
    previewColors: ["#ffffff", "#000000", "#15803d", "#b91c1c"],
  },
  // ─── ESKİ TİP KLASİK LED TABELALAR ───
  {
    id: "led-matrix-green-red",
    name: "Klasik LED Matrix (Yeşil Başlık / Kırmızı LED)",
    shortName: "LED Matrix (Yeşil/Kırmızı)",
    description: "Eski tip nokta matrisli döviz bürosu LED tabelası: Siyah LED ızgara üzerinde neon yeşil başlık ve para kodları, parlak kırmızı LED alış/satış rakamları.",
    tag: "Eski Tip LED",
    category: "classic-led",
    layout: "led-matrix",
    badgeBg: "danger",
    bg: "#050608",
    containerBg: "#050608",
    cardBg: "#0a0c10",
    borderColor: "#22c55e",
    alisBg: "#090b0f",
    alisBorder: "#ef4444",
    alisTextColor: "#ff3b1f",
    satisBg: "#090b0f",
    satisBorder: "#ef4444",
    satisTextColor: "#ff3b1f",
    codeColor: "#4ade80",
    rateColor: "#ff3b1f",
    labelColor: "#4ade80",
    headerTextColor: "#4ade80",
    rateShadow: "0 0 12px rgba(255, 59, 31, 0.85), 0 0 24px rgba(255, 59, 31, 0.4)",
    meshOpacity: 0,
    previewColors: ["#050608", "#4ade80", "#ff3b1f", "#14532d"],
  },
  {
    id: "led-7seg-change-office",
    name: "Klasik 7-Segment Change Office (Kırmızı Dijital)",
    shortName: "Change Office LED",
    description: "Klasik ₺$€ Change Office panosu: Üstte USD/EUR/GBP büyük 7-segment kırmızı dijital kutular, altta çok sütunlu kırmızı LED kur bölmeleri ve beyaz çerçeve.",
    tag: "7-Segment LED",
    category: "classic-led",
    layout: "led-change-office",
    badgeBg: "dark",
    bg: "#000000",
    containerBg: "#000000",
    cardBg: "#080808",
    borderColor: "#e2e8f0",
    alisBg: "#120404",
    alisBorder: "#3f1111",
    alisTextColor: "#ff1e1e",
    satisBg: "#120404",
    satisBorder: "#3f1111",
    satisTextColor: "#ff1e1e",
    codeColor: "#ffffff",
    rateColor: "#ff1e1e",
    labelColor: "#e2e8f0",
    headerTextColor: "#ffffff",
    rateShadow: "0 0 10px rgba(255, 30, 30, 0.9), 0 0 20px rgba(220, 38, 38, 0.45)",
    meshOpacity: 0,
    previewColors: ["#000000", "#ffffff", "#ff1e1e", "#2b0909"],
  },
  {
    id: "led-classic-buy-sell",
    name: "Klasik Kırmızı-Yeşil LED Tabela (Alış Kırmızı / Satış Yeşil)",
    shortName: "LED Kırmızı/Yeşil",
    description: "Klasik siyah LED tabela üzerinde altın sarısı başlık bandı, beyaz para kodları, parlak kırmızı LED Alış ve neon yeşil LED Satış rakamları.",
    tag: "Klasik Çift Renk",
    category: "classic-led",
    layout: "led-matrix",
    badgeBg: "success",
    bg: "#050505",
    containerBg: "#050505",
    cardBg: "#0c0c0c",
    borderColor: "#eab308",
    alisBg: "#0a0a0a",
    alisBorder: "#ef4444",
    alisTextColor: "#ff2e2e",
    satisBg: "#0a0a0a",
    satisBorder: "#22c55e",
    satisTextColor: "#22ff55",
    codeColor: "#ffffff",
    rateColor: "#22ff55",
    labelColor: "#facc15",
    headerTextColor: "#facc15",
    rateShadow: "0 0 12px rgba(34, 255, 85, 0.75)",
    meshOpacity: 0,
    previewColors: ["#050505", "#facc15", "#ff2e2e", "#22ff55"],
  },
  {
    id: "led-amber-gold",
    name: "Klasik Kehribar / Altın LED Tabela (Retro Sarrafiye)",
    shortName: "Kehribar LED",
    description: "Kapalıçarşı ve klasik kuyumcu tabelası tarzında siyah LED matris üzerinde sıcak kehribar/altın sarısı ışıklı dijital rakamlar.",
    tag: "Retro Altın LED",
    category: "classic-led",
    layout: "led-matrix",
    badgeBg: "warning",
    bg: "#070604",
    containerBg: "#070604",
    cardBg: "#110e08",
    borderColor: "#f59e0b",
    alisBg: "#0c0a06",
    alisBorder: "#d97706",
    alisTextColor: "#fbbf24",
    satisBg: "#0c0a06",
    satisBorder: "#f59e0b",
    satisTextColor: "#fde047",
    codeColor: "#f59e0b",
    rateColor: "#fbbf24",
    labelColor: "#fcd34d",
    headerTextColor: "#fbbf24",
    rateShadow: "0 0 12px rgba(251, 191, 36, 0.8), 0 0 24px rgba(245, 158, 11, 0.35)",
    meshOpacity: 0,
    previewColors: ["#070604", "#f59e0b", "#fbbf24", "#fde047"],
  },
  {
    id: "led-ice-blue",
    name: "Klasik Mavi-Beyaz LED Tabela (Banka / Havaalanı)",
    shortName: "Mavi LED Tabela",
    description: "Klasik koyu lacivert-siyah LED pano üzerinde parlak beyaz para kodları ve buz mavisi / camgöbeği ışıklı dijital kur ekranı.",
    tag: "Klasik Mavi LED",
    category: "classic-led",
    layout: "led-matrix",
    badgeBg: "info",
    bg: "#030712",
    containerBg: "#030712",
    cardBg: "#081020",
    borderColor: "#38bdf8",
    alisBg: "#060d1a",
    alisBorder: "#0284c7",
    alisTextColor: "#38bdf8",
    satisBg: "#060d1a",
    satisBorder: "#22d3ee",
    satisTextColor: "#67e8f9",
    codeColor: "#ffffff",
    rateColor: "#38bdf8",
    labelColor: "#7dd3fc",
    headerTextColor: "#38bdf8",
    rateShadow: "0 0 12px rgba(56, 189, 248, 0.85), 0 0 22px rgba(34, 211, 238, 0.35)",
    meshOpacity: 0,
    previewColors: ["#030712", "#ffffff", "#38bdf8", "#67e8f9"],
  },
];

export const DEFAULT_PANO_TEMPLATE_ID = "classic-cyber";

export function resolvePanoTheme(templateId?: string | null): PanoTheme {
  if (!templateId) {
    const local = localStorage.getItem("pano_active_template");
    const found = PANO_TEMPLATES.find((t) => t.id === local);
    return found || PANO_TEMPLATES[0];
  }
  const match = PANO_TEMPLATES.find((t) => t.id === templateId);
  if (match) return match;
  // If legacy template name or filename was provided, map appropriately
  if (templateId.includes("sarraf") || templateId.includes("gold") || templateId.includes("luxury")) {
    return PANO_TEMPLATES.find((t) => t.id === "sarraf-vitrin") || PANO_TEMPLATES[1];
  }
  if (templateId.includes("grid") || templateId.includes("glass") || templateId.includes("modern")) {
    return PANO_TEMPLATES.find((t) => t.id === "card-grid") || PANO_TEMPLATES[2];
  }
  if (templateId.includes("table") || templateId.includes("ticker") || templateId.includes("terminal") || templateId.includes("matrix")) {
    return PANO_TEMPLATES.find((t) => t.id === "table-ticker") || PANO_TEMPLATES[3];
  }
  if (templateId.includes("light") || templateId.includes("Vitrin") || templateId.includes("acik")) {
    return PANO_TEMPLATES.find((t) => t.id === "light-vitrin") || PANO_TEMPLATES[4];
  }
  return PANO_TEMPLATES[0];
}
