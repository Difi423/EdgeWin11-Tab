const STORAGE_KEY = "win11_tab_state_v1";
const WALLPAPER_KEY = "win11_tab_wallpaper_v1";
const PINNED_KEY = "win11_tab_pinned_targets";
const ICONS_KEY = "win11_tab_captured_icons";

const DEFAULT_SETTINGS = {
  theme: "win_desktop",
  uiMode: "auto",
  searchEngine: "google",
  showAddTile: false,
  showFolderLabels: false,
  showClock: true,
  showSeconds: false,
  clockScale: 100,
  openInNewTab: false,
  searchSuggestions: true,
  folderScale: 125,
  maxCols: 4,
  bgDim: 18,
  bgBlur: 4,
  wpBrightness: null,
  wallVer: 1
};

const DEFAULT_STATE = {
  settings: { ...DEFAULT_SETTINGS },
  items: [
    {
      id: "f1",
      type: "folder",
      name: "Медиа",
      sites: [
        { id: "s1", title: "YouTube", url: "https://www.youtube.com", bg: "#ffffff", text: "#111111", mode: "icon" },
        { id: "s2", title: "Pinterest", url: "https://ru.pinterest.com", bg: "#ffffff", text: "#111111", mode: "icon" },
        { id: "s3", title: "Кинопоиск", url: "https://www.kinopoisk.ru/", bg: "#ffffff", text: "#111111", mode: "icon" }
      ]
    },
    {
      id: "f2",
      type: "folder",
      name: "Нейросети и общение",
      sites: [
        { id: "s6", title: "ВКонтакте", url: "https://vk.com", bg: "#ffffff", text: "#111111", mode: "icon" },
        { id: "s7", title: "Переводчик", url: "https://translate.yandex.ru", bg: "#ffffff", text: "#111111", mode: "icon" },
        { id: "s8", title: "ChatGPT", url: "https://chatgpt.com", bg: "#ffffff", text: "#111111", mode: "icon" },
        { id: "s9", title: "Qwen", url: "https://chat.qwen.ai", bg: "#0e1e67", text: "#ffffff", mode: "icon" },
        { id: "s10", title: "Gemini", url: "https://gemini.google.com", bg: "#32548b", text: "#ffffff", mode: "icon" }
      ]
    }
  ]
};

function hasChromeStorage() {
  return typeof chrome !== "undefined" && Boolean(chrome.storage && chrome.storage.local);
}

function normalizeStateObject(raw) {
  const src = raw && raw.state ? raw.state : raw;
  if (!src || !Array.isArray(src.items)) return structuredClone(DEFAULT_STATE);

  const s = src.settings && typeof src.settings === "object" ? src.settings : {};
  const settings = {
    theme: s.theme || "win_desktop",
    uiMode: ["auto", "dark", "light"].includes(s.uiMode || src.themeMode) ? (s.uiMode || src.themeMode) : "auto",
    searchEngine: s.searchEngine || "google",
    showAddTile: Boolean(s.showAddTile),
    showFolderLabels: s.showFolderLabels !== undefined ? Boolean(s.showFolderLabels) : (src.showLabels !== undefined ? Boolean(src.showLabels) : false),
    showClock: s.showClock !== undefined ? Boolean(s.showClock) : (src.showClock !== false),
    showSeconds: Boolean(s.showSeconds),
    clockScale: Math.min(160, Math.max(60, Number(s.clockScale ?? 100) || 100)),
    openInNewTab: Boolean(s.openInNewTab),
    searchSuggestions: s.searchSuggestions !== false,
    folderScale: Math.min(145, Math.max(75, Number(s.folderScale ?? src.iconScale ?? 125) || 125)),
    maxCols: Math.min(8, Math.max(2, Number(s.maxCols ?? 4) || 4)),
    bgDim: Math.min(75, Math.max(0, Number(s.bgDim ?? src.dim ?? 18))),
    bgBlur: Math.min(24, Math.max(0, Number(s.bgBlur ?? src.blur ?? 4))),
    wpBrightness: typeof s.wpBrightness === "number" ? s.wpBrightness : null,
    wallVer: Number(s.wallVer ?? 1)
  };

  const mapSite = (site, idx) => ({
    id: site?.id || generateId("s"),
    title: site?.title || site?.name || `Сайт ${idx + 1}`,
    url: normalizeUrl(site?.url || ""),
    bg: site?.bg || site?.bgColor || "#ffffff",
    text: site?.text || "#111111",
    mode: site?.mode === "text" ? "text" : "icon"
  });

  const items = src.items.map((item, idx) => {
    if (item && (item.type === "folder" || Array.isArray(item.sites) || Array.isArray(item.items))) {
      const list = Array.isArray(item.sites) ? item.sites : (Array.isArray(item.items) ? item.items : []);
      return {
        id: item.id || generateId("f"),
        type: "folder",
        name: item.name || item.title || `Папка ${idx + 1}`,
        sites: list.map(mapSite)
      };
    }
    return {
      ...mapSite(item || {}, idx),
      type: "site"
    };
  });

  return { settings, items };
}

let state = loadState();
let capturedIcons = {};
let activeWallpaperUrl = null;
let decodedWallpaperUrl = null;
let activeFolderId = null;
let dragPayload = null;
let editingTarget = null;
let titleAutoFilled = false;
let contextTarget = null;
let selectedMode = "icon";
let searchSuggestions = [];
let selectedSuggestionIndex = -1;
let suggestTimer = null;
let toastTimer = null;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    return normalizeStateObject(JSON.parse(raw));
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
  syncPinnedTargets();
}

function generateId(prefix = "id") {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeUrl(input) {
  const trimmed = (input || "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function getHostname(url) {
  try {
    return new URL(normalizeUrl(url)).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function isLocalOrIpHost(host) {
  const h = (host || "").toLowerCase();
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".lan")) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true;
  if (h.startsWith("[") || h.includes(":")) return true;
  return false;
}

function openTargetUrl(url, forceNewTab = false) {
  const finalUrl = normalizeUrl(url);
  if (!finalUrl) return;
  if (forceNewTab || state.settings.openInNewTab) {
    if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.create) {
      chrome.tabs.create({ url: finalUrl, active: !forceNewTab });
    } else {
      window.open(finalUrl, "_blank", "noopener");
    }
  } else {
    window.location.href = finalUrl;
  }
}

function openFolderInNewTabs(folder) {
  const list = Array.isArray(folder?.sites) ? folder.sites : [];
  for (const s of list) {
    const u = normalizeUrl(s.url);
    if (!u) continue;
    if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.create) {
      chrome.tabs.create({ url: u, active: false });
    } else {
      window.open(u, "_blank", "noopener");
    }
  }
}

function getSiteIconKey(rawUrl) {
  try {
    const u = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const seg = (u.pathname.split("/").filter(Boolean)[0] || "").toLowerCase();
    if (host === "chat.openai.com") return "chatgpt.com";
    if (host === "twitter.com") return "x.com";
    if (host === "docs.google.com" && seg) return `${host}/${seg}`;
    if (host === "google.com") {
      if (seg === "calendar") return "calendar.google.com";
      if (seg === "mail") return "mail.google.com";
      if (seg === "drive") return "drive.google.com";
      if (seg === "docs") return "docs.google.com/document";
      if (seg === "sheets") return "docs.google.com/spreadsheets";
      if (seg === "slides") return "docs.google.com/presentation";
      if (seg === "forms") return "docs.google.com/forms";
      if (["maps", "photos", "translate"].includes(seg)) return `${host}/${seg}`;
    }
    return host;
  } catch {
    return "";
  }
}

function syncPinnedTargets() {
  if (!hasChromeStorage()) return;
  const targets = [];
  const seen = new Set();
  const collect = (site) => {
    if (!site || !site.url) return;
    const key = getSiteIconKey(site.url);
    const host = getHostname(site.url).toLowerCase();
    if (key && host && !seen.has(key)) {
      seen.add(key);
      targets.push({ key, host });
    }
  };
  for (const item of state.items) {
    if (!item) continue;
    if (item.type === "site") collect(item);
    else if (item.type === "folder" && Array.isArray(item.sites)) {
      for (const sub of item.sites) collect(sub);
    }
  }
  chrome.storage.local.set({ [PINNED_KEY]: targets }).catch?.(() => {});
}

function isLightColor(hex) {
  const clean = (hex || "#ffffff").replace("#", "");
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 155;
}

function decodeImageUrl(dataUrl) {
  return new Promise((resolve) => {
    if (!dataUrl) {
      resolve();
      return;
    }
    const img = new Image();
    img.src = dataUrl;
    if (typeof img.decode === "function") {
      img.decode().then(resolve).catch(resolve);
    } else {
      img.onload = () => resolve();
      img.onerror = () => resolve();
    }
  });
}

function measureWallpaperBrightness(dataUrl) {
  return new Promise((resolve) => {
    if (!dataUrl) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) {
          sum += (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
        }
        resolve(Math.round(sum / (24 * 24)));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function saveWallpaperData(dataUrl, themeTag) {
  const brightness = await measureWallpaperBrightness(dataUrl);
  activeWallpaperUrl = dataUrl || null;
  if (activeWallpaperUrl) {
    await decodeImageUrl(activeWallpaperUrl);
    decodedWallpaperUrl = activeWallpaperUrl;
  } else {
    decodedWallpaperUrl = null;
  }
  state.settings.wpBrightness = brightness;
  if (themeTag) state.settings.theme = themeTag;

  if (hasChromeStorage()) {
    try {
      if (dataUrl) {
        await chrome.storage.local.set({ [WALLPAPER_KEY]: dataUrl });
      } else {
        await chrome.storage.local.remove(WALLPAPER_KEY);
      }
      localStorage.removeItem(WALLPAPER_KEY);
      saveState();
      applyVisualSettings();
      return true;
    } catch {}
  }

  try {
    if (dataUrl) localStorage.setItem(WALLPAPER_KEY, dataUrl);
    else localStorage.removeItem(WALLPAPER_KEY);
    saveState();
    applyVisualSettings();
    return true;
  } catch {
    return false;
  }
}

function syncAutoTheme() {
  const mode = state.settings.uiMode;
  const root = document.documentElement;
  if (mode === "light") {
    root.classList.add("theme-light");
    document.body.classList.add("theme-light");
    return;
  }
  if (mode === "dark") {
    root.classList.remove("theme-light");
    document.body.classList.remove("theme-light");
    return;
  }
  if (!activeWallpaperUrl || state.settings.wpBrightness === null) {
    root.classList.remove("theme-light");
    document.body.classList.remove("theme-light");
    return;
  }
  const effective = state.settings.wpBrightness * (1 - state.settings.bgDim / 100);
  const isLight = effective > 142;
  root.classList.toggle("theme-light", isLight);
  document.body.classList.toggle("theme-light", isLight);
}

function fixLowContrastIcon(img, bgColor) {
  try {
    const lightBg = isLightColor(bgColor);
    const canvas = document.createElement("canvas");
    canvas.width = 24;
    canvas.height = 24;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, 24, 24);
    const data = ctx.getImageData(0, 0, 24, 24).data;
    let visiblePixels = 0;
    let lumSum = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 60) {
        visiblePixels++;
        lumSum += (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
      }
    }
    if (visiblePixels > 0 && visiblePixels < 540) {
      const avgLum = lumSum / visiblePixels;
      if ((lightBg && avgLum > 225) || (!lightBg && avgLum < 30)) {
        img.style.filter = "invert(1) hue-rotate(180deg)";
      }
    }
  } catch {}
}

function createAutoFavicon(siteUrl, bgColor, isMini, onFallback) {
  const domain = getHostname(siteUrl);
  const key = getSiteIconKey(siteUrl);
  if (!domain) {
    onFallback();
    return null;
  }

  let origin = `https://${domain}`;
  try {
    origin = new URL(normalizeUrl(siteUrl)).origin;
  } catch {}

  const img = document.createElement("img");
  img.alt = "";
  img.style.borderRadius = isMini ? "5px" : "8px";

  const sources = [];
  if (key && capturedIcons[key]) {
    sources.push({ url: capturedIcons[key], captured: true });
  }
  if (!isLocalOrIpHost(domain)) {
    sources.push(
      { url: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`, captured: false },
      { url: `https://favicon.yandex.net/favicon/${encodeURIComponent(domain)}?size=120`, captured: false },
      { url: `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`, captured: false }
    );
  }
  sources.push({ url: `${origin}/favicon.ico`, captured: false });

  let attempt = 0;
  let loadTimer = null;

  const tryNext = () => {
    clearTimeout(loadTimer);
    attempt++;
    if (attempt < sources.length) startLoad();
    else onFallback();
  };

  const startLoad = () => {
    clearTimeout(loadTimer);
    const current = sources[attempt];
    if (!current.url.startsWith("data:")) {
      loadTimer = setTimeout(tryNext, 2500);
    }
    img.src = current.url;
  };

  img.addEventListener("load", () => {
    clearTimeout(loadTimer);
    const current = sources[attempt];
    if (!current.captured && img.naturalWidth <= 16 && attempt < sources.length - 1) {
      tryNext();
      return;
    }
    if (current.url.startsWith("data:")) {
      fixLowContrastIcon(img, bgColor);
    }
  });

  img.addEventListener("error", tryNext);
  startLoad();
  return img;
}

function showMiniToast(text) {
  const toast = document.getElementById("mini-toast");
  if (!toast) return;
  toast.textContent = text;
  toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add("hidden"), 1600);
}

const clockTimeEl = document.getElementById("clock-time");
const clockDateEl = document.getElementById("clock-date");
const clockBlock = document.getElementById("clock-block");

function updateClock() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  clockTimeEl.textContent = state.settings.showSeconds ? `${hh}:${mm}:${ss}` : `${hh}:${mm}`;
  clockDateEl.textContent = now.toLocaleDateString("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long"
  });
}

clockBlock.title = "Нажмите, чтобы скопировать время и дату";
clockBlock.addEventListener("click", () => {
  const stamp = `${clockTimeEl.textContent}, ${clockDateEl.textContent}`;
  navigator.clipboard?.writeText(stamp).then(() => showMiniToast(`Скопировано: ${stamp}`)).catch(() => {});
});
updateClock();
setInterval(updateClock, 1000);

const searchInput = document.getElementById("search-input");
const suggestionsBox = document.getElementById("search-suggestions");
const searchEngineBadge = document.getElementById("search-engine-badge");

const SEARCH_URLS = {
  google: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  yandex: (q) => `https://ya.ru/search/?text=${encodeURIComponent(q)}`,
  duckduckgo: (q) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
  bing: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`
};

const SEARCH_NAMES = {
  google: "Google",
  yandex: "Яндекс",
  duckduckgo: "DuckDuckGo",
  bing: "Bing"
};

const SEARCH_ORDER = ["google", "yandex", "duckduckgo", "bing"];

const SEARCH_ICONS = {
  google: `<svg viewBox="0 0 24 24" width="18" height="18"><path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"/><path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"/></svg>`,
  yandex: `<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="12" r="11.5" fill="#FC3F1D"/><path fill="#FFFFFF" d="M13.6 6.2h1.7v11.6h-1.8v-4.7h-1.1l-2.4 4.7H8l2.7-5c-1.4-.6-2.2-1.8-2.2-3.4 0-2.1 1.5-3.2 4.1-3.2h1zm-.1 1.5h-.9c-1.4 0-2.2.7-2.2 1.9 0 1.3.8 2 2.2 2h.9V7.7z"/></svg>`,
  duckduckgo: `<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="12" r="11.5" fill="#DE5833"/><path fill="#FFFFFF" d="M13.2 6.2c-2.1 0-3.6 1.4-3.6 3.3 0 .9.4 1.8 1 2.4-.9.7-1.6 1.8-1.6 3.1 0 1.8 1.5 3.1 3.7 3.1h2.7c1.4 0 2.4-.9 2.4-2.1 0-1.1-.8-1.9-1.9-2.1.2-.5.3-1 .3-1.6 0-.4-.1-.8-.2-1.2l2.2-.6c.4-.1.6-.5.5-.9-.1-.4-.5-.6-.9-.5l-2.4.6c-.6-1.4-1.8-2.1-3.2-2.1z"/><circle cx="13.5" cy="9.2" r="0.9" fill="#DE5833"/></svg>`,
  bing: `<svg viewBox="0 0 24 24" width="18" height="18"><path fill="#008373" d="M5.5 3v15.2l3.8 2.3 8.7-5v-3.8l-5.7-2 1.5 3.6 2.3.8-6.8 3.9V4.9L5.5 3z"/></svg>`
};

if (searchEngineBadge) {
  const cycleSearchEngine = () => {
    const cur = SEARCH_ORDER.includes(state.settings.searchEngine) ? state.settings.searchEngine : "google";
    const next = SEARCH_ORDER[(SEARCH_ORDER.indexOf(cur) + 1) % SEARCH_ORDER.length];
    state.settings.searchEngine = next;
    saveState();
    applyVisualSettings();
    showMiniToast(`Поисковик: ${SEARCH_NAMES[next]}`);
    searchInput.focus();
  };
  searchEngineBadge.addEventListener("click", (e) => {
    e.preventDefault();
    cycleSearchEngine();
  });
  searchEngineBadge.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      cycleSearchEngine();
    }
  });
}

function hideSuggestions() {
  suggestionsBox.classList.add("hidden");
  searchSuggestions = [];
  selectedSuggestionIndex = -1;
}

function submitSearchQuery(rawQuery) {
  const query = rawQuery.trim();
  if (!query) return;
  hideSuggestions();
  const looksLikeUrl =
    /^https?:\/\//i.test(query) ||
    (!query.includes(" ") && /\.[a-zа-я]{2,}$/i.test(query));

  if (looksLikeUrl) {
    window.location.href = normalizeUrl(query);
  } else {
    const builder = SEARCH_URLS[state.settings.searchEngine] || SEARCH_URLS.google;
    window.location.href = builder(query);
  }
}

function renderSuggestions(list) {
  searchSuggestions = list;
  selectedSuggestionIndex = -1;
  if (!list.length) {
    suggestionsBox.classList.add("hidden");
    return;
  }
  suggestionsBox.innerHTML = "";
  list.forEach((text, idx) => {
    const row = document.createElement("div");
    row.className = "suggestion-item";
    row.innerHTML = `
      <span class="suggestion-icon">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="11" cy="11" r="7"></circle>
          <line x1="20" y1="20" x2="16.2" y2="16.2"></line>
        </svg>
      </span>
      <span class="suggestion-text"></span>
    `;
    row.querySelector(".suggestion-text").textContent = text;
    row.addEventListener("mousedown", (e) => {
      e.preventDefault();
      submitSearchQuery(text);
    });
    row.addEventListener("mouseenter", () => {
      selectedSuggestionIndex = idx;
      highlightSuggestion();
    });
    suggestionsBox.appendChild(row);
  });
  suggestionsBox.classList.remove("hidden");
}

function highlightSuggestion() {
  suggestionsBox.querySelectorAll(".suggestion-item").forEach((r, i) => {
    r.classList.toggle("active", i === selectedSuggestionIndex);
  });
}

async function fetchSuggestions(query) {
  if (!state.settings.searchSuggestions) return;
  const trimmed = query.trim();
  if (!trimmed) {
    hideSuggestions();
    return;
  }
  try {
    const res = await fetch(
      `https://suggestqueries.google.com/complete/search?client=firefox&hl=ru&q=${encodeURIComponent(trimmed)}`
    );
    const data = await res.json();
    if (searchInput.value.trim() !== trimmed) return;
    renderSuggestions(Array.isArray(data[1]) ? data[1].slice(0, 6) : []);
  } catch {
    hideSuggestions();
  }
}

searchInput.addEventListener("input", () => {
  clearTimeout(suggestTimer);
  if (!state.settings.searchSuggestions || !searchInput.value.trim()) {
    hideSuggestions();
    return;
  }
  suggestTimer = setTimeout(() => fetchSuggestions(searchInput.value), 140);
});

searchInput.addEventListener("keydown", (e) => {
  if (suggestionsBox.classList.contains("hidden") || !searchSuggestions.length) return;
  if (e.key === "ArrowDown") {
    e.preventDefault();
    selectedSuggestionIndex = (selectedSuggestionIndex + 1) % searchSuggestions.length;
    highlightSuggestion();
    searchInput.value = searchSuggestions[selectedSuggestionIndex];
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    selectedSuggestionIndex = (selectedSuggestionIndex - 1 + searchSuggestions.length) % searchSuggestions.length;
    highlightSuggestion();
    searchInput.value = searchSuggestions[selectedSuggestionIndex];
  } else if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    hideSuggestions();
  }
});

searchInput.addEventListener("blur", () => setTimeout(hideSuggestions, 150));

document.getElementById("search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  submitSearchQuery(searchInput.value);
});

const visualSearchModal = document.getElementById("visual-search-modal");
const vsDropzone = document.getElementById("vs-dropzone");
const vsFileInput = document.getElementById("vs-file-input");

const VISUAL_SEARCH_CONFIG = {
  google: {
    title: "Поиск по картинке (Google Объектив)",
    modalTitle: "Поиск по картинке — Google Объектив",
    action: () => `https://lens.google.com/v3/upload?hl=ru&re=df&st=${Date.now()}`,
    mode: "file",
    fieldName: "encoded_image",
    icon: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path stroke="#4285F4" d="M7 3H5a2 2 0 0 0-2 2v2"/><path stroke="#EA4335" d="M17 3h2a2 2 0 0 1 2 2v2"/><path stroke="#34A853" d="M21 17v2a2 2 0 0 1-2 2h-2"/><path stroke="#FBBC05" d="M3 17v2a2 2 0 0 0 2 2h2"/><circle stroke="#4285F4" cx="12" cy="12" r="3"/><circle fill="#34A853" cx="17.5" cy="17.5" r="1.5"/></svg>`
  },
  yandex: {
    title: "Поиск по картинке (Яндекс Картинки)",
    modalTitle: "Поиск по картинке — Яндекс Картинки",
    action: () => "https://yandex.ru/images/search?rpt=imageview",
    mode: "file",
    fieldName: "upfile",
    icon: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#FC3F1D" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3H5a2 2 0 0 0-2 2v2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M3 17v2a2 2 0 0 0 2 2h2"/><circle cx="12" cy="12" r="3"/><circle fill="#FC3F1D" stroke="none" cx="17.5" cy="17.5" r="1.5"/></svg>`
  },
  bing: {
    title: "Поиск по картинке (Bing Visual Search)",
    modalTitle: "Поиск по картинке — Bing Visual Search",
    action: () => "https://www.bing.com/images/search?view=detailv2&iss=sbiupload&FORM=SBIIRP",
    mode: "base64",
    fieldName: "imageBin",
    icon: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#008373" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3H5a2 2 0 0 0-2 2v2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M3 17v2a2 2 0 0 0 2 2h2"/><circle cx="12" cy="12" r="3"/><circle fill="#008373" stroke="none" cx="17.5" cy="17.5" r="1.5"/></svg>`
  },
  duckduckgo: {
    title: "Поиск по картинке (Google Объектив — у DuckDuckGo нет своего поиска по фото)",
    modalTitle: "Поиск по картинке — Google Объектив",
    action: () => `https://lens.google.com/v3/upload?hl=ru&re=df&st=${Date.now()}`,
    mode: "file",
    fieldName: "encoded_image",
    icon: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#DE5833" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3H5a2 2 0 0 0-2 2v2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M3 17v2a2 2 0 0 0 2 2h2"/><circle cx="12" cy="12" r="3"/><circle fill="#DE5833" stroke="none" cx="17.5" cy="17.5" r="1.5"/></svg>`
  }
};

function imageFileToBase64Payload(file, maxDim = 1600) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const ratio = Math.min(maxDim / width, maxDim / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
          resolve(dataUrl.split(",")[1] || "");
        } catch {
          resolve(String(reader.result || "").split(",")[1] || "");
        }
      };
      img.onerror = () => resolve(String(reader.result || "").split(",")[1] || "");
      img.src = reader.result;
    };
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

async function sendImageToVisualSearch(file) {
  if (!file || !file.type.startsWith("image/")) return;
  const engine = VISUAL_SEARCH_CONFIG[state.settings.searchEngine] ? state.settings.searchEngine : "google";
  const cfg = VISUAL_SEARCH_CONFIG[engine];

  const form = document.createElement("form");
  form.method = "POST";
  form.action = cfg.action();
  form.enctype = "multipart/form-data";
  form.style.display = "none";

  const input = document.createElement("input");
  input.name = cfg.fieldName;

  if (cfg.mode === "base64") {
    const b64 = await imageFileToBase64Payload(file);
    if (!b64) return;
    input.type = "hidden";
    input.value = b64;
  } else {
    input.type = "file";
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
  }

  form.appendChild(input);
  document.body.appendChild(form);
  form.submit();
}

document.addEventListener("paste", (e) => {
  if (e.defaultPrevented) return;
  if (!siteModal.classList.contains("hidden") || !settingsModal.classList.contains("hidden")) return;
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type && item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) {
        e.preventDefault();
        sendImageToVisualSearch(file);
        return;
      }
    }
  }
});

document.getElementById("btn-visual-search").addEventListener("click", () => {
  visualSearchModal.classList.remove("hidden");
  setTimeout(() => vsDropzone.focus(), 50);
});

document.getElementById("btn-close-vs").addEventListener("click", () => visualSearchModal.classList.add("hidden"));
visualSearchModal.addEventListener("click", (e) => {
  if (e.target === visualSearchModal) visualSearchModal.classList.add("hidden");
});
document.getElementById("btn-vs-choose").addEventListener("click", () => vsFileInput.click());
vsFileInput.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (file) sendImageToVisualSearch(file);
  vsFileInput.value = "";
});
vsDropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  vsDropzone.classList.add("dragover");
});
vsDropzone.addEventListener("dragleave", () => vsDropzone.classList.remove("dragover"));
vsDropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  vsDropzone.classList.remove("dragover");
  const file = e.dataTransfer?.files?.[0];
  if (file) sendImageToVisualSearch(file);
});

function renderSiteIconContent(container, site, isMini = false) {
  container.innerHTML = "";
  const bg = site.bg || "#ffffff";
  const textColor = site.text || (isLightColor(bg) ? "#111111" : "#ffffff");
  container.style.backgroundColor = bg;

  const renderFallback = () => {
    container.innerHTML = "";
    const letter = document.createElement("span");
    letter.className = "site-fallback-letter";
    letter.textContent = (site.title || "?").trim().slice(0, 2);
    letter.style.color = textColor;
    container.appendChild(letter);
  };

  if (site.mode === "text") {
    renderFallback();
    return;
  }

  const faviconImg = createAutoFavicon(site.url, bg, isMini, renderFallback);
  if (faviconImg) container.appendChild(faviconImg);
}

const mainGrid = document.getElementById("main-grid");

function renderMainGrid() {
  mainGrid.innerHTML = "";
  const frag = document.createDocumentFragment();

  state.items.forEach((item, index) => {
    if (!item) return;
    const el = document.createElement("div");
    el.className = "grid-item";
    el.draggable = true;
    el.dataset.id = item.id;
    el.dataset.index = index;

    if (item.type === "site") {
      const box = document.createElement("div");
      box.className = "site-card-box item-surface";
      renderSiteIconContent(box, item, false);

      const label = document.createElement("div");
      label.className = "item-title";
      label.textContent = item.title;

      el.append(box, label);
      el.addEventListener("click", () => openTargetUrl(item.url));
      el.addEventListener("auxclick", (e) => {
        if (e.button === 1) {
          e.preventDefault();
          openTargetUrl(item.url, true);
        }
      });
    } else if (item.type === "folder") {
      const folderBox = document.createElement("div");
      folderBox.className = "folder-card-box item-surface";

      const sites = Array.isArray(item.sites) ? item.sites : [];
      item.sites = sites;
      const previewSites = sites.slice(0, 4);

      for (let i = 0; i < 4; i++) {
        const mini = document.createElement("div");
        mini.className = "folder-mini-tile";
        if (previewSites[i]) {
          renderSiteIconContent(mini, previewSites[i], true);
        } else {
          mini.style.background = "rgba(255, 255, 255, 0.08)";
          mini.style.boxShadow = "none";
        }
        folderBox.appendChild(mini);
      }

      const label = document.createElement("div");
      label.className = "item-title";
      label.textContent = item.name;

      el.append(folderBox, label);
      el.addEventListener("click", () => openFolderModal(item.id));
      el.addEventListener("auxclick", (e) => {
        if (e.button === 1) {
          e.preventDefault();
          openFolderInNewTabs(item);
        }
      });
    }

    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      openContextMenu(e.clientX, e.clientY, { scope: "root", itemId: item.id });
    });

    attachRootDragEvents(el, item, index);
    frag.appendChild(el);
  });

  if (state.settings.showAddTile) {
    const addEl = document.createElement("div");
    addEl.className = "grid-item";
    const box = document.createElement("div");
    box.className = "site-card-box add-tile-box";
    box.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>`;
    const label = document.createElement("div");
    label.className = "item-title";
    label.textContent = "Добавить";
    addEl.append(box, label);
    addEl.addEventListener("click", () => openSiteModal(null));
    frag.appendChild(addEl);
  }

  mainGrid.appendChild(frag);
}

function clearDropIndicators() {
  document.querySelectorAll(".grid-item").forEach((node) => {
    node.classList.remove("drop-merge", "drop-before", "drop-after");
  });
  folderModalCard?.classList.remove("extract-ready");
}

mainGrid.addEventListener("dragover", (e) => {
  if (dragPayload && dragPayload.source === "root" && e.target === mainGrid) {
    e.preventDefault();
  }
});

mainGrid.addEventListener("drop", (e) => {
  if (dragPayload && dragPayload.source === "root" && e.target === mainGrid) {
    e.preventDefault();
    clearDropIndicators();
    const [moved] = state.items.splice(dragPayload.index, 1);
    if (moved) {
      state.items.push(moved);
      saveState();
      renderMainGrid();
    }
  }
});

function attachRootDragEvents(el, targetItem, targetIndex) {
  el.addEventListener("dragstart", (e) => {
    dragPayload = { source: "root", index: targetIndex, id: targetItem.id };
    el.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
  });

  el.addEventListener("dragend", () => {
    el.classList.remove("dragging");
    clearDropIndicators();
    dragPayload = null;
  });

  el.addEventListener("dragover", (e) => {
    e.preventDefault();
    if (!dragPayload || dragPayload.id === targetItem.id) return;

    const rect = el.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    clearDropIndicators();

    if (dragPayload.source === "root") {
      const draggedItem = state.items[dragPayload.index];
      const canMerge = draggedItem && draggedItem.type === "site" && relX > 0.28 && relX < 0.72;
      if (canMerge) el.classList.add("drop-merge");
      else el.classList.add(relX <= 0.5 ? "drop-before" : "drop-after");
    } else if (dragPayload.source === "folder") {
      el.classList.add(relX <= 0.5 ? "drop-before" : "drop-after");
    }
  });

  el.addEventListener("dragleave", () => {
    el.classList.remove("drop-merge", "drop-before", "drop-after");
  });

  el.addEventListener("drop", (e) => {
    e.preventDefault();
    if (!dragPayload || dragPayload.id === targetItem.id) return;

    const rect = el.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    clearDropIndicators();

    if (dragPayload.source === "root") {
      const fromIdx = dragPayload.index;
      const draggedItem = state.items[fromIdx];
      if (!draggedItem) return;

      const isMerge = draggedItem.type === "site" && relX > 0.28 && relX < 0.72;

      if (isMerge && targetItem.type === "folder") {
        state.items.splice(fromIdx, 1);
        targetItem.sites.push(draggedItem);
      } else if (isMerge && targetItem.type === "site") {
        const newFolder = {
          id: generateId("f"),
          type: "folder",
          name: "Папка",
          sites: [targetItem, draggedItem]
        };
        const firstIdx = Math.min(fromIdx, targetIndex);
        const secondIdx = Math.max(fromIdx, targetIndex);
        state.items.splice(secondIdx, 1);
        state.items.splice(firstIdx, 1, newFolder);
      } else {
        state.items.splice(fromIdx, 1);
        let insertIdx = state.items.findIndex((x) => x.id === targetItem.id);
        if (relX > 0.5) insertIdx += 1;
        state.items.splice(insertIdx, 0, draggedItem);
      }
    } else if (dragPayload.source === "folder") {
      const folder = state.items.find((f) => f.id === dragPayload.folderId);
      if (!folder || !Array.isArray(folder.sites)) return;
      const [extractedSite] = folder.sites.splice(dragPayload.index, 1);
      if (!extractedSite) return;

      cleanupEmptyOrSingleFolder(folder.id);

      let insertIdx = state.items.findIndex((x) => x.id === targetItem.id);
      if (insertIdx === -1) insertIdx = state.items.length;
      else if (relX > 0.5) insertIdx += 1;

      state.items.splice(insertIdx, 0, { ...extractedSite, type: "site" });
    }

    saveState();
    renderMainGrid();
  });
}

const folderOverlay = document.getElementById("folder-overlay");
const folderModalCard = document.getElementById("folder-modal-card");
const folderTitleInput = document.getElementById("folder-title-input");
const folderItemsGrid = document.getElementById("folder-items-grid");

function openFolderModal(folderId) {
  const folder = state.items.find((f) => f && f.id === folderId && f.type === "folder");
  if (!folder) return;
  activeFolderId = folderId;
  folderTitleInput.value = folder.name;
  renderFolderModal();
  folderOverlay.classList.remove("hidden");
}

function closeFolderModal() {
  activeFolderId = null;
  folderOverlay.classList.add("hidden");
  renderMainGrid();
}

function cleanupEmptyOrSingleFolder(folderId) {
  const idx = state.items.findIndex((f) => f && f.id === folderId);
  if (idx === -1) return;
  const folder = state.items[idx];
  const sites = Array.isArray(folder.sites) ? folder.sites : [];
  if (sites.length === 0) {
    state.items.splice(idx, 1);
    if (activeFolderId === folderId) closeFolderModal();
  } else if (sites.length === 1) {
    state.items.splice(idx, 1, { ...sites[0], type: "site" });
    if (activeFolderId === folderId) closeFolderModal();
  }
}

function renderFolderModal() {
  const folder = state.items.find((f) => f && f.id === activeFolderId);
  if (!folder) {
    closeFolderModal();
    return;
  }

  const sites = Array.isArray(folder.sites) ? folder.sites : [];
  folder.sites = sites;
  folderItemsGrid.innerHTML = "";
  const frag = document.createDocumentFragment();

  sites.forEach((site, idx) => {
    const el = document.createElement("div");
    el.className = "grid-item";
    el.draggable = true;

    const box = document.createElement("div");
    box.className = "site-card-box item-surface";
    renderSiteIconContent(box, site, false);

    const label = document.createElement("div");
    label.className = "item-title";
    label.textContent = site.title;

    el.append(box, label);
    el.addEventListener("click", () => openTargetUrl(site.url));
    el.addEventListener("auxclick", (e) => {
      if (e.button === 1) {
        e.preventDefault();
        openTargetUrl(site.url, true);
      }
    });

    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      openContextMenu(e.clientX, e.clientY, {
        scope: "folder",
        folderId: folder.id,
        itemId: site.id
      });
    });

    el.addEventListener("dragstart", (e) => {
      dragPayload = { source: "folder", folderId: folder.id, index: idx, id: site.id };
      el.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
    });

    el.addEventListener("dragend", () => {
      el.classList.remove("dragging");
      clearDropIndicators();
      dragPayload = null;
    });

    el.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (!dragPayload || dragPayload.source !== "folder" || dragPayload.id === site.id) return;
      const rect = el.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / rect.width;
      clearDropIndicators();
      el.classList.add(relX <= 0.5 ? "drop-before" : "drop-after");
    });

    el.addEventListener("dragleave", () => {
      el.classList.remove("drop-before", "drop-after");
    });

    el.addEventListener("drop", (e) => {
      e.preventDefault();
      if (!dragPayload || dragPayload.source !== "folder" || dragPayload.id === site.id) return;
      const rect = el.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / rect.width;
      clearDropIndicators();

      const [moved] = folder.sites.splice(dragPayload.index, 1);
      let insertIdx = folder.sites.findIndex((s) => s.id === site.id);
      if (relX > 0.5) insertIdx += 1;
      folder.sites.splice(insertIdx, 0, moved);

      saveState();
      renderFolderModal();
      renderMainGrid();
    });

    frag.appendChild(el);
  });

  folderItemsGrid.appendChild(frag);
}

folderTitleInput.addEventListener("input", () => {
  const folder = state.items.find((f) => f && f.id === activeFolderId);
  if (!folder) return;
  folder.name = folderTitleInput.value.trim() || "Папка";
  saveState();
  renderMainGrid();
});

document.getElementById("btn-rename-folder").addEventListener("click", () => {
  folderTitleInput.focus();
  folderTitleInput.select();
});

document.getElementById("btn-close-folder").addEventListener("click", closeFolderModal);
folderOverlay.addEventListener("click", (e) => {
  if (e.target === folderOverlay) closeFolderModal();
});

folderOverlay.addEventListener("dragover", (e) => {
  if (dragPayload && dragPayload.source === "folder" && e.target === folderOverlay) {
    e.preventDefault();
    clearDropIndicators();
    folderModalCard?.classList.add("extract-ready");
  }
});

folderOverlay.addEventListener("dragleave", (e) => {
  if (e.target === folderOverlay) {
    folderModalCard?.classList.remove("extract-ready");
  }
});

folderOverlay.addEventListener("drop", (e) => {
  if (dragPayload && dragPayload.source === "folder" && e.target === folderOverlay) {
    e.preventDefault();
    clearDropIndicators();
    const folder = state.items.find((f) => f && f.id === dragPayload.folderId);
    if (!folder || !Array.isArray(folder.sites)) return;
    const [extractedSite] = folder.sites.splice(dragPayload.index, 1);
    if (extractedSite) {
      cleanupEmptyOrSingleFolder(folder.id);
      state.items.push({ ...extractedSite, type: "site" });
      saveState();
      if (activeFolderId) renderFolderModal();
      renderMainGrid();
      showMiniToast("Вынесено на рабочий стол");
    }
  }
});

document.getElementById("btn-delete-folder").addEventListener("click", () => {
  const idx = state.items.findIndex((f) => f && f.id === activeFolderId);
  if (idx === -1) return;
  const folder = state.items[idx];
  const sites = (Array.isArray(folder.sites) ? folder.sites : []).map((s) => ({ ...s, type: "site" }));
  state.items.splice(idx, 1, ...sites);
  saveState();
  closeFolderModal();
});

const siteModal = document.getElementById("site-modal");
const siteForm = document.getElementById("site-form");
const siteNameInput = document.getElementById("site-name-input");
const siteUrlInput = document.getElementById("site-url-input");
const siteBgColor = document.getElementById("site-bg-color");
const siteTextColor = document.getElementById("site-text-color");

function setModeChips(mode) {
  selectedMode = mode === "text" ? "text" : "icon";
  document.querySelectorAll(".mode-chip").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === selectedMode);
  });
}

document.querySelectorAll(".mode-chip").forEach((btn) => {
  btn.addEventListener("click", () => setModeChips(btn.dataset.mode));
});

function findSiteByTarget(target) {
  if (target.scope === "root") return state.items.find((i) => i && i.id === target.itemId);
  const folder = state.items.find((f) => f && f.id === target.folderId);
  return folder && Array.isArray(folder.sites) ? folder.sites.find((s) => s.id === target.itemId) : null;
}

function openSiteModal(target = null) {
  editingTarget = target;
  if (!target) {
    document.getElementById("site-modal-title").textContent = "Добавить ярлык";
    siteNameInput.value = "";
    siteUrlInput.value = "";
    siteBgColor.value = "#ffffff";
    siteTextColor.value = "#111111";
    titleAutoFilled = true;
    setModeChips("icon");
  } else {
    document.getElementById("site-modal-title").textContent = "Изменить ярлык";
    const site = findSiteByTarget(target);
    if (!site) return;
    siteNameInput.value = site.title || "";
    siteUrlInput.value = site.url || "";
    siteBgColor.value = site.bg || "#ffffff";
    siteTextColor.value = site.text || "#111111";
    titleAutoFilled = false;
    setModeChips(site.mode || "icon");
  }
  siteModal.classList.remove("hidden");
  siteNameInput.focus();
}

document.getElementById("btn-add-site").addEventListener("click", () => openSiteModal(null));
document.getElementById("btn-cancel-site").addEventListener("click", () => siteModal.classList.add("hidden"));
siteModal.addEventListener("click", (e) => {
  if (e.target === siteModal) siteModal.classList.add("hidden");
});

document.querySelectorAll(".preset-dot").forEach((btn) => {
  btn.addEventListener("click", () => {
    siteBgColor.value = btn.dataset.color;
    siteTextColor.value = isLightColor(btn.dataset.color) ? "#111111" : "#ffffff";
  });
});

siteNameInput.addEventListener("input", () => {
  titleAutoFilled = siteNameInput.value.trim() === "";
});

siteUrlInput.addEventListener("input", () => {
  if (!titleAutoFilled) return;
  const host = getHostname(siteUrlInput.value);
  if (host) {
    const clean = host.split(".")[0];
    siteNameInput.value = clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : "";
  }
});

siteForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const title = siteNameInput.value.trim();
  const url = normalizeUrl(siteUrlInput.value);
  const bg = siteBgColor.value;
  const text = siteTextColor.value;
  if (!title || !url) return;

  if (!editingTarget) {
    state.items.push({
      id: generateId("s"),
      type: "site",
      title,
      url,
      bg,
      text,
      mode: selectedMode
    });
  } else {
    const item = findSiteByTarget(editingTarget);
    if (item && item.type !== "folder") {
      item.title = title;
      item.url = url;
      item.bg = bg;
      item.text = text;
      item.mode = selectedMode;
    }
  }

  saveState();
  siteModal.classList.add("hidden");
  renderMainGrid();
  if (activeFolderId) renderFolderModal();
});

const contextMenu = document.getElementById("context-menu");
const ctxOpenAll = document.getElementById("ctx-open-all");
const ctxEdit = document.getElementById("ctx-edit");
const ctxExtract = document.getElementById("ctx-extract");
const ctxDelete = document.getElementById("ctx-delete");

function openContextMenu(x, y, target) {
  contextTarget = target;
  const item = findSiteByTarget(target);
  if (!item) return;

  ctxOpenAll.classList.toggle("hidden", item.type !== "folder");
  ctxEdit.textContent = item.type === "folder" ? "Переименовать папку" : "Изменить";
  ctxExtract.classList.toggle("hidden", target.scope !== "folder");

  contextMenu.classList.remove("hidden");
  contextMenu.style.left = `${Math.min(x, window.innerWidth - 190)}px`;
  contextMenu.style.top = `${Math.min(y, window.innerHeight - 150)}px`;
}

document.addEventListener("click", () => contextMenu.classList.add("hidden"));
window.addEventListener("scroll", () => contextMenu.classList.add("hidden"), { passive: true });

ctxOpenAll.addEventListener("click", () => {
  if (!contextTarget) return;
  const item = findSiteByTarget(contextTarget);
  if (item && item.type === "folder") openFolderInNewTabs(item);
});

ctxEdit.addEventListener("click", () => {
  if (!contextTarget) return;
  const item = findSiteByTarget(contextTarget);
  if (item && item.type === "folder") {
    openFolderModal(item.id);
    setTimeout(() => folderTitleInput.select(), 50);
  } else {
    openSiteModal(contextTarget);
  }
});

ctxExtract.addEventListener("click", () => {
  if (!contextTarget || contextTarget.scope !== "folder") return;
  const folder = state.items.find((f) => f && f.id === contextTarget.folderId);
  if (!folder || !Array.isArray(folder.sites)) return;
  const idx = folder.sites.findIndex((s) => s.id === contextTarget.itemId);
  if (idx === -1) return;
  const [site] = folder.sites.splice(idx, 1);
  cleanupEmptyOrSingleFolder(folder.id);
  state.items.push({ ...site, type: "site" });
  saveState();
  renderMainGrid();
  if (activeFolderId) renderFolderModal();
});

ctxDelete.addEventListener("click", () => {
  if (!contextTarget) return;
  if (contextTarget.scope === "root") {
    const idx = state.items.findIndex((i) => i && i.id === contextTarget.itemId);
    if (idx !== -1) state.items.splice(idx, 1);
  } else if (contextTarget.scope === "folder") {
    const folder = state.items.find((f) => f && f.id === contextTarget.folderId);
    if (folder && Array.isArray(folder.sites)) {
      const idx = folder.sites.findIndex((s) => s.id === contextTarget.itemId);
      if (idx !== -1) folder.sites.splice(idx, 1);
      cleanupEmptyOrSingleFolder(folder.id);
    }
  }
  saveState();
  renderMainGrid();
  if (activeFolderId) renderFolderModal();
});

const wallpaperLayer = document.getElementById("wallpaper-layer");
const wallpaperDim = document.getElementById("wallpaper-dim");
const settingsModal = document.getElementById("settings-modal");
const wallpaperInput = document.getElementById("wallpaper-input");

const dimSlider = document.getElementById("dim-slider");
const dimValue = document.getElementById("dim-value");
const blurSlider = document.getElementById("blur-slider");
const blurValue = document.getElementById("blur-value");
const scaleSlider = document.getElementById("scale-slider");
const scaleValue = document.getElementById("scale-value");
const colsSlider = document.getElementById("cols-slider");
const colsValue = document.getElementById("cols-value");
const clockScaleSlider = document.getElementById("clock-scale-slider");
const clockScaleValue = document.getElementById("clock-scale-value");
const selSearchEngine = document.getElementById("sel-search-engine");

const chkShowClock = document.getElementById("chk-show-clock");
const chkShowSeconds = document.getElementById("chk-show-seconds");
const chkShowLabels = document.getElementById("chk-show-labels");
const chkShowAddTile = document.getElementById("chk-show-add-tile");
const chkSuggestions = document.getElementById("chk-suggestions");
const chkNewTab = document.getElementById("chk-new-tab");

async function syncWinWallpaper(silent = false) {
  try {
    const res = await fetch(`win-wallpaper.jpg?t=${Date.now()}`);
    if (!res.ok) throw new Error("not found");
    const blob = await res.blob();
    const reader = new FileReader();
    reader.onload = async () => {
      const ok = await saveWallpaperData(reader.result, "win_desktop");
      if (ok && !silent) showMiniToast("Обои Windows применены");
      else if (!ok && !silent) alert("Файл обоев Windows слишком большой для сохранения.");
    };
    reader.readAsDataURL(blob);
  } catch {
    if (!silent) {
      showMiniToast("Выберите файл обоев вручную");
      wallpaperInput.click();
    }
  }
}

function applyVisualSettings() {
  const s = state.settings;
  const root = document.documentElement;
  const hasWp = Boolean(decodedWallpaperUrl || activeWallpaperUrl);

  root.classList.toggle("has-custom-wp", hasWp);
  wallpaperLayer.style.backgroundImage = hasWp ? `url("${decodedWallpaperUrl || activeWallpaperUrl}")` : "";

  root.style.setProperty("--wp-dim", String(s.bgDim / 100));
  wallpaperDim.style.background = `rgba(8, 10, 16, ${s.bgDim / 100})`;
  dimSlider.value = s.bgDim;
  dimValue.textContent = `${s.bgDim}%`;

  root.style.setProperty("--wp-blur", `${s.bgBlur}px`);
  blurSlider.value = s.bgBlur;
  blurValue.textContent = `${s.bgBlur} px`;

  root.style.setProperty("--scale", String((s.folderScale || 125) / 100));
  scaleSlider.value = s.folderScale || 125;
  scaleValue.textContent = `${s.folderScale || 125}%`;

  root.style.setProperty("--cols", String(s.maxCols || 4));
  colsSlider.value = s.maxCols || 4;
  colsValue.textContent = `${s.maxCols || 4}`;

  const clockScaleVal = Number(s.clockScale) || 100;
  root.style.setProperty("--clock-scale", String(clockScaleVal / 100));
  if (clockScaleSlider) clockScaleSlider.value = String(clockScaleVal);
  if (clockScaleValue) clockScaleValue.textContent = `${clockScaleVal}%`;

  const currentEngine = SEARCH_NAMES[s.searchEngine] ? s.searchEngine : "google";
  selSearchEngine.value = currentEngine;
  const engineName = SEARCH_NAMES[currentEngine];
  searchInput.placeholder = `Поиск в ${engineName}, адрес или Ctrl+V для поиска по фото`;
  if (searchEngineBadge) {
    searchEngineBadge.innerHTML = SEARCH_ICONS[currentEngine] || SEARCH_ICONS.google;
    searchEngineBadge.title = `Поисковик: ${engineName} (нажмите, чтобы сменить)`;
  }

  const vsBtn = document.getElementById("btn-visual-search");
  const vsCfg = VISUAL_SEARCH_CONFIG[currentEngine] || VISUAL_SEARCH_CONFIG.google;
  if (vsBtn) {
    vsBtn.innerHTML = vsCfg.icon;
    vsBtn.title = vsCfg.title;
  }
  const vsHeader = document.getElementById("vs-modal-title");
  if (vsHeader) vsHeader.textContent = vsCfg.modalTitle;

  chkShowClock.checked = Boolean(s.showClock);
  if (chkShowSeconds) chkShowSeconds.checked = Boolean(s.showSeconds);
  chkShowLabels.checked = Boolean(s.showFolderLabels);
  chkShowAddTile.checked = Boolean(s.showAddTile);
  chkSuggestions.checked = Boolean(s.searchSuggestions);
  chkNewTab.checked = Boolean(s.openInNewTab);

  root.classList.toggle("hide-clock", !s.showClock);
  clockBlock.classList.toggle("hidden", !s.showClock);
  root.classList.toggle("hide-labels", !s.showFolderLabels);
  document.body.classList.toggle("hide-labels", !s.showFolderLabels);

  document.querySelectorAll(".theme-chip").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.theme === s.uiMode);
  });

  updateClock();
  syncAutoTheme();
}

document.getElementById("btn-settings").addEventListener("click", () => settingsModal.classList.remove("hidden"));
document.getElementById("btn-close-settings").addEventListener("click", () => settingsModal.classList.add("hidden"));
settingsModal.addEventListener("click", (e) => {
  if (e.target === settingsModal) settingsModal.classList.add("hidden");
});

document.getElementById("btn-sync-win-wp").addEventListener("click", () => syncWinWallpaper(false));
document.getElementById("btn-upload-wp").addEventListener("click", () => wallpaperInput.click());

wallpaperInput.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const ok = await saveWallpaperData(reader.result, "custom");
    if (ok) showMiniToast("Обои установлены");
    else alert("Не удалось сохранить изображение.");
  };
  reader.readAsDataURL(file);
  wallpaperInput.value = "";
});

document.getElementById("btn-reset-wp").addEventListener("click", async () => {
  await saveWallpaperData(null, "default");
  showMiniToast("Установлен стандартный фон");
});

selSearchEngine.addEventListener("change", () => {
  state.settings.searchEngine = selSearchEngine.value;
  saveState();
  applyVisualSettings();
});

dimSlider.addEventListener("input", () => {
  state.settings.bgDim = Number(dimSlider.value);
  saveState();
  applyVisualSettings();
});

blurSlider.addEventListener("input", () => {
  state.settings.bgBlur = Number(blurSlider.value);
  saveState();
  applyVisualSettings();
});

scaleSlider.addEventListener("input", () => {
  state.settings.folderScale = Number(scaleSlider.value);
  saveState();
  applyVisualSettings();
});

colsSlider.addEventListener("input", () => {
  state.settings.maxCols = Number(colsSlider.value);
  saveState();
  applyVisualSettings();
});

if (clockScaleSlider) {
  clockScaleSlider.addEventListener("input", () => {
    const val = Number(clockScaleSlider.value) || 100;
    state.settings.clockScale = val;
    document.documentElement.style.setProperty("--clock-scale", String(val / 100));
    if (clockScaleValue) clockScaleValue.textContent = `${val}%`;
    saveState();
  });
}

chkShowClock.addEventListener("change", () => {
  state.settings.showClock = chkShowClock.checked;
  saveState();
  applyVisualSettings();
});

if (chkShowSeconds) {
  chkShowSeconds.addEventListener("change", () => {
    state.settings.showSeconds = chkShowSeconds.checked;
    saveState();
    updateClock();
  });
}

chkShowLabels.addEventListener("change", () => {
  state.settings.showFolderLabels = chkShowLabels.checked;
  saveState();
  applyVisualSettings();
});

chkShowAddTile.addEventListener("change", () => {
  state.settings.showAddTile = chkShowAddTile.checked;
  saveState();
  renderMainGrid();
});

chkSuggestions.addEventListener("change", () => {
  state.settings.searchSuggestions = chkSuggestions.checked;
  if (!chkSuggestions.checked) hideSuggestions();
  saveState();
});

chkNewTab.addEventListener("change", () => {
  state.settings.openInNewTab = chkNewTab.checked;
  saveState();
});

document.querySelectorAll(".theme-chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.settings.uiMode = btn.dataset.theme;
    saveState();
    applyVisualSettings();
  });
});

document.getElementById("btn-export-cfg").addEventListener("click", () => {
  const payload = {
    app: "Win11Tab",
    version: 3.81,
    exportedAt: new Date().toISOString(),
    state,
    capturedIcons,
    wallpaper: activeWallpaperUrl || null
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `win11-tab-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

const importCfgInput = document.getElementById("import-cfg-input");
document.getElementById("btn-import-cfg").addEventListener("click", () => importCfgInput.click());

importCfgInput.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const parsed = JSON.parse(reader.result);
      const raw = parsed && parsed.state ? parsed.state : parsed;
      if (!raw || !Array.isArray(raw.items)) throw new Error("invalid");
      state = normalizeStateObject(parsed);
      if (parsed.capturedIcons && typeof parsed.capturedIcons === "object") {
        capturedIcons = { ...capturedIcons, ...parsed.capturedIcons };
        if (hasChromeStorage()) {
          chrome.storage.local.set({ [ICONS_KEY]: capturedIcons }).catch?.(() => {});
        }
      }
      if (typeof parsed.wallpaper === "string" && parsed.wallpaper.startsWith("data:")) {
        await saveWallpaperData(parsed.wallpaper, state.settings.theme);
      } else {
        saveState();
        applyVisualSettings();
      }
      renderMainGrid();
      showMiniToast("Резервная копия импортирована");
    } catch {
      alert("Не удалось прочитать файл конфигурации.");
    }
  };
  reader.readAsText(file);
  importCfgInput.value = "";
});

document.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName;
  const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

  if (e.key === "Escape") {
    if (!contextMenu.classList.contains("hidden")) contextMenu.classList.add("hidden");
    else if (!visualSearchModal.classList.contains("hidden")) visualSearchModal.classList.add("hidden");
    else if (!siteModal.classList.contains("hidden")) siteModal.classList.add("hidden");
    else if (!settingsModal.classList.contains("hidden")) settingsModal.classList.add("hidden");
    else if (!folderOverlay.classList.contains("hidden")) closeFolderModal();
    return;
  }

  if (!isTyping && e.key === "/" && siteModal.classList.contains("hidden") && settingsModal.classList.contains("hidden")) {
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
    return;
  }

  if (!isTyping && !folderOverlay.classList.contains("hidden") && /^[1-9]$/.test(e.key)) {
    const folder = state.items.find((f) => f && f.id === activeFolderId);
    const targetSite = folder?.sites?.[Number(e.key) - 1];
    if (targetSite) {
      e.preventDefault();
      openTargetUrl(targetSite.url);
    }
    return;
  }

  if (!isTyping && e.altKey && /^[1-9]$/.test(e.key) && folderOverlay.classList.contains("hidden")) {
    const targetItem = state.items[Number(e.key) - 1];
    if (targetItem) {
      e.preventDefault();
      if (targetItem.type === "folder") openFolderModal(targetItem.id);
      else openTargetUrl(targetItem.url);
    }
  }
});

async function bootstrapPage() {
  syncPinnedTargets();
  let revealed = false;

  const reveal = () => {
    if (revealed) return;
    revealed = true;
    applyVisualSettings();
    renderMainGrid();
    document.documentElement.classList.remove("is-booting");
  };

  // Гарантированный показ интерфейса не позднее 160 мс при любом размере обоев
  const fallbackTimer = setTimeout(reveal, 160);

  if (hasChromeStorage()) {
    try {
      const res = await chrome.storage.local.get([WALLPAPER_KEY, ICONS_KEY]);
      if (res && res[ICONS_KEY] && typeof res[ICONS_KEY] === "object") {
        capturedIcons = res[ICONS_KEY];
      }
      if (res && typeof res[WALLPAPER_KEY] === "string" && res[WALLPAPER_KEY]) {
        activeWallpaperUrl = res[WALLPAPER_KEY];
        if (state.settings.wpBrightness === null) {
          state.settings.wpBrightness = await measureWallpaperBrightness(activeWallpaperUrl);
          saveState();
        }
        await decodeImageUrl(activeWallpaperUrl);
        decodedWallpaperUrl = activeWallpaperUrl;
      } else {
        const legacyWp = localStorage.getItem(WALLPAPER_KEY);
        if (legacyWp) {
          await saveWallpaperData(legacyWp, state.settings.theme);
        }
      }
    } catch {}

    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area !== "local") return;
      if (changes[ICONS_KEY]) {
        capturedIcons = changes[ICONS_KEY].newValue || {};
        renderMainGrid();
        if (activeFolderId) renderFolderModal();
      }
      if (changes[WALLPAPER_KEY]) {
        activeWallpaperUrl = changes[WALLPAPER_KEY].newValue || null;
        if (activeWallpaperUrl) {
          await decodeImageUrl(activeWallpaperUrl);
          decodedWallpaperUrl = activeWallpaperUrl;
        } else {
          decodedWallpaperUrl = null;
        }
        applyVisualSettings();
      }
    });
  } else {
    const legacyWp = localStorage.getItem(WALLPAPER_KEY);
    if (legacyWp) {
      activeWallpaperUrl = legacyWp;
      await decodeImageUrl(activeWallpaperUrl);
      decodedWallpaperUrl = activeWallpaperUrl;
    }
  }

  clearTimeout(fallbackTimer);
  reveal();
}

bootstrapPage();
