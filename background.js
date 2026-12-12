const PINNED_KEY = "win11_tab_pinned_targets";
const ICONS_KEY = "win11_tab_captured_icons";
const ALIAS_PREFIX = /^(www|m|ru|en|e)\./;
const tabOriginKeys = new Map();
const inflightDataUrls = new Map();
let storageQueue = Promise.resolve();

function enqueueStorageTask(fn) {
  storageQueue = storageQueue.then(fn).catch(() => {});
  return storageQueue;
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

function getRootDomain(host) {
  const parts = (host || "").toLowerCase().replace(/^www\./, "").split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  return parts.slice(-2).join(".");
}

function isAuthHost(host) {
  const h = (host || "").toLowerCase();
  return (
    h === "accounts.google.com" ||
    h.startsWith("account.") ||
    h.startsWith("accounts.") ||
    h.startsWith("passport.") ||
    h.startsWith("login.") ||
    h.startsWith("auth.") ||
    h.startsWith("id.") ||
    h.startsWith("sso.")
  );
}

function isGenericGoogleIcon(favUrl) {
  return (
    /^https?:\/\/(www\.)?google\.[a-z.]+\/favicon\.ico/i.test(favUrl) ||
    /googleg[_-]/i.test(favUrl)
  );
}

function isUsableFavicon(favUrl) {
  if (!favUrl || typeof favUrl !== "string") return false;
  if (favUrl.length > 65536) return false;
  if (favUrl.startsWith("chrome://") || favUrl.startsWith("edge://")) return false;
  if (/accounts\.google\.com/i.test(favUrl)) return false;
  return favUrl.startsWith("http://") || favUrl.startsWith("https://") || favUrl.startsWith("data:image/");
}

function toDataUrl(favUrl) {
  if (!favUrl || favUrl.startsWith("data:image/")) return Promise.resolve(favUrl);
  if (inflightDataUrls.has(favUrl)) return inflightDataUrls.get(favUrl);

  const task = (async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(favUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) return favUrl;
      const blob = await res.blob();
      if (!blob.type.startsWith("image/") || blob.size > 65536) return favUrl;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 8192) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      }
      return `data:${blob.type};base64,${btoa(bin)}`;
    } catch {
      return favUrl;
    } finally {
      inflightDataUrls.delete(favUrl);
    }
  })();

  inflightDataUrls.set(favUrl, task);
  return task;
}

async function handleTabUpdate(tabId, changeInfo, tab) {
  const url = (tab && tab.url) || changeInfo.url || "";
  if (!url || (!url.startsWith("http://") && !url.startsWith("https://"))) return;

  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return;
  }

  const tabKey = getSiteIconKey(url);
  const tabAlias = host.replace(ALIAS_PREFIX, "");
  const tabRoot = getRootDomain(host);

  const stored = await chrome.storage.local.get(PINNED_KEY);
  const targets = Array.isArray(stored[PINNED_KEY]) ? stored[PINNED_KEY] : [];
  if (!targets.length) return;

  const matchedKeys = new Set();
  for (const t of targets) {
    if (!t || !t.key || !t.host) continue;
    if (t.key === tabKey) {
      matchedKeys.add(t.key);
    } else if (!t.key.includes("/") && t.host.replace(ALIAS_PREFIX, "") === tabAlias) {
      matchedKeys.add(t.key);
    }
  }

  const prevOrigin = tabOriginKeys.get(tabId);
  if (matchedKeys.size > 0) {
    if (!prevOrigin || prevOrigin.root !== tabRoot) {
      tabOriginKeys.set(tabId, { keys: Array.from(matchedKeys), root: tabRoot });
    } else {
      for (const k of matchedKeys) {
        if (!prevOrigin.keys.includes(k)) prevOrigin.keys.push(k);
      }
    }
  } else if (prevOrigin && prevOrigin.root !== tabRoot) {
    tabOriginKeys.delete(tabId);
  }

  let favUrl = changeInfo.favIconUrl || (tab && tab.favIconUrl) || "";
  if (/oaistatic\.com.*favicon-dark/i.test(favUrl)) {
    favUrl = favUrl.replace(/favicon-dark/i, "favicon-light");
  }
  if (!isUsableFavicon(favUrl) || isAuthHost(host)) return;

  const keysToSave = new Set(matchedKeys);
  const activeOrigin = tabOriginKeys.get(tabId);
  if (activeOrigin && activeOrigin.root === tabRoot) {
    for (const k of activeOrigin.keys) keysToSave.add(k);
  }
  if (keysToSave.size === 0) return;

  if (isGenericGoogleIcon(favUrl)) {
    for (const k of Array.from(keysToSave)) {
      if (k !== "google.com") keysToSave.delete(k);
    }
  }
  if (keysToSave.size === 0) return;

  const finalIcon = await toDataUrl(favUrl);

  await enqueueStorageTask(async () => {
    const latest = await chrome.storage.local.get([PINNED_KEY, ICONS_KEY]);
    const validKeys = new Set(
      (Array.isArray(latest[PINNED_KEY]) ? latest[PINNED_KEY] : []).map((t) => t && t.key).filter(Boolean)
    );
    const icons = latest[ICONS_KEY] && typeof latest[ICONS_KEY] === "object" ? { ...latest[ICONS_KEY] } : {};
    let changed = false;

    for (const k of keysToSave) {
      if (validKeys.has(k) && icons[k] !== finalIcon) {
        icons[k] = finalIcon;
        changed = true;
      }
    }
    if (changed) {
      await chrome.storage.local.set({ [ICONS_KEY]: icons });
    }
  });
}

async function pruneOrphanedIcons(pinnedTargets) {
  const validKeys = new Set(
    (Array.isArray(pinnedTargets) ? pinnedTargets : []).map((t) => t && t.key).filter(Boolean)
  );
  await enqueueStorageTask(async () => {
    const latest = await chrome.storage.local.get(ICONS_KEY);
    const icons = latest[ICONS_KEY];
    if (!icons || typeof icons !== "object") return;
    let changed = false;
    for (const k of Object.keys(icons)) {
      if (!validKeys.has(k)) {
        delete icons[k];
        changed = true;
      }
    }
    if (changed) {
      await chrome.storage.local.set({ [ICONS_KEY]: icons });
    }
  });
}

async function scanOpenTabs() {
  try {
    const tabs = await chrome.tabs.query({});
    await Promise.all(
      tabs.map((tab) => (tab && tab.id && tab.url ? handleTabUpdate(tab.id, {}, tab) : Promise.resolve()))
    );
  } catch {}
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.favIconUrl || changeInfo.status === "complete") {
    handleTabUpdate(tabId, changeInfo, tab).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabOriginKeys.delete(tabId);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[PINNED_KEY]) {
    pruneOrphanedIcons(changes[PINNED_KEY].newValue);
    scanOpenTabs();
  }
});

chrome.runtime.onInstalled.addListener(() => { scanOpenTabs(); });
chrome.runtime.onStartup.addListener(() => { scanOpenTabs(); });
scanOpenTabs();
