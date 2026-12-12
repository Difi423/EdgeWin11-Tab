(() => {
  const root = document.documentElement;
  root.classList.add("is-booting");
  try {
    const raw = localStorage.getItem("win11_tab_state_v1");
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const src = parsed && parsed.state ? parsed.state : parsed;
    const s = src && src.settings && typeof src.settings === "object" ? src.settings : {};

    const scale = Math.min(145, Math.max(75, Number(s.folderScale ?? src?.iconScale ?? 125) || 125));
    const cols = Math.min(8, Math.max(2, Number(s.maxCols ?? 4) || 4));
    const clockScale = Math.min(160, Math.max(60, Number(s.clockScale ?? 100) || 100));
    const blur = Math.min(24, Math.max(0, Number(s.bgBlur ?? src?.blur ?? 4)));
    const dim = Math.min(75, Math.max(0, Number(s.bgDim ?? src?.dim ?? 18)));
    const showLabels = s.showFolderLabels !== undefined ? Boolean(s.showFolderLabels) : Boolean(src?.showLabels);
    const showClock = s.showClock !== undefined ? Boolean(s.showClock) : (src?.showClock !== false);
    const uiMode = s.uiMode || src?.themeMode || "auto";
    const theme = s.theme || "win_desktop";

    root.style.setProperty("--scale", String(scale / 100));
    root.style.setProperty("--cols", String(cols));
    root.style.setProperty("--clock-scale", String(clockScale / 100));
    root.style.setProperty("--wp-blur", `${blur}px`);
    root.style.setProperty("--wp-dim", String(dim / 100));

    if (!showLabels) root.classList.add("hide-labels");
    if (!showClock) root.classList.add("hide-clock");
    if (theme && theme !== "default") root.classList.add("has-custom-wp");

    if (uiMode === "light") {
      root.classList.add("theme-light");
    } else if (uiMode === "auto" && typeof s.wpBrightness === "number") {
      const effective = s.wpBrightness * (1 - dim / 100);
      if (effective > 142) root.classList.add("theme-light");
    }
  } catch {}
})();
