"use strict";

const enabledBox = document.getElementById("enabled");
const bannerBox = document.getElementById("banner");
const swatch = document.getElementById("swatch");
const statusEl = document.getElementById("status");
const noteEl = document.getElementById("footerNote");

let settings = ghcMerge(GHC_DEFAULTS, {});
let saveTimer = null;
let statusTimer = null;

const accentControl = ghcColorControl(
  "#b7b7c0",
  (hex) => {
    settings.accent = hex;
    scheduleSave();
  },
  { compact: true }
);
document.getElementById("accent").appendChild(accentControl.el);

function showStatus(text, ok) {
  statusEl.textContent = text;
  statusEl.classList.toggle("saved", ok !== false);
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    statusEl.textContent = "Changes save as you edit";
    statusEl.classList.remove("saved");
  }, 1400);
}

function paint() {
  enabledBox.checked = Boolean(settings.enabled);
  accentControl.set(settings.accent);
  bannerBox.checked = Boolean(settings.banner.enabled);
  swatch.style.backgroundImage =
    "linear-gradient(115deg, " + settings.banner.from + ", " + settings.banner.to + ")";
  document.body.style.opacity = settings.enabled ? "1" : "0.75";
}

async function save() {
  clearTimeout(saveTimer);
  try {
    await browser.storage.local.set({ settings });
    showStatus("Saved");
  } catch (err) {
    showStatus("Could not save", false);
  }
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 350);
}

enabledBox.addEventListener("change", () => {
  settings.enabled = enabledBox.checked;
  paint();
  save();
});

bannerBox.addEventListener("change", () => {
  settings.banner.enabled = bannerBox.checked;
  paint();
  save();
});

document.getElementById("openOptions").addEventListener("click", async () => {
  /* Chrome opens the side panel only from a click, and only on Chrome 116
     or newer. Otherwise open the settings in a tab. */
  try {
    const win = await browser.windows.getCurrent();
    await browser.sidePanel.open({ windowId: win.id });
  } catch (err) {
    try {
      browser.runtime.openOptionsPage();
    } catch (err2) {
      /* no way to open the settings: keep the popup open */
    }
  }
  window.close();
});

document.getElementById("pick").addEventListener("click", async () => {
  const tabs = await browser.tabs.query({ url: "https://github.com/*" });
  const tab = tabs.find((t) => t.active) || tabs[0];
  if (!tab) {
    showStatus("Open github.com first", false);
    return;
  }
  try {
    await browser.tabs.sendMessage(tab.id, { type: "start-pick" });
    showStatus("Click an element on GitHub");
  } catch (err) {
    showStatus("Reload the GitHub tab first", false);
  }
});

browser.storage.local.get("settings").then(async (stored) => {
  if (!stored.settings) {
    const old = await browser.storage.sync.get({
      enabled: true,
      accent: "#b7b7c0",
      bannerEnabled: true,
      bannerFrom: "#16161a",
      bannerTo: "#3e3e46",
      customCss: ""
    });
    settings = ghcMerge(GHC_DEFAULTS, {
      enabled: old.enabled,
      accent: old.accent,
      banner: { enabled: old.bannerEnabled, from: old.bannerFrom, to: old.bannerTo },
      css: old.customCss
    });
  } else {
    settings = ghcMerge(GHC_DEFAULTS, ghcMigrate(stored.settings));
  }
  paint();
});
