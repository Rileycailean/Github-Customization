"use strict";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let settings = ghcMerge(GHC_DEFAULTS, {});
let saveTimer = null;
let statusTimer = null;
let firstSync = false;
const colorControls = new Map();

/* ---------------- paths ---------------- */

function getPath(path) {
  return path.split(".").reduce((obj, key) => (obj && obj[key] !== undefined ? obj[key] : undefined), settings);
}

function setPath(path, value) {
  const keys = path.split(".");
  let obj = settings;
  for (let i = 0; i < keys.length - 1; i++) {
    if (!ghcIsObject(obj[keys[i]])) obj[keys[i]] = {};
    obj = obj[keys[i]];
  }
  obj[keys[keys.length - 1]] = value;
}

/* ---------------- status ---------------- */

function setStatus(text, ok) {
  const el = $("#saveStatus");
  el.textContent = text;
  el.style.color = ok === false ? "#f0b0b0" : "#cfcfd8";
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    el.textContent = firstSync ? "All changes saved" : "Saved";
    el.style.color = "#cfcfd8";
  }, 1600);
}

/* ---------------- save ---------------- */

let saveBusy = false;
let saveAgain = false;

async function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;

  /* One write at a time. A quick second click waits for the first write,
     so large images do not pile up and freeze the panel. */
  if (saveBusy) {
    saveAgain = true;
    return;
  }

  saveBusy = true;
  try {
    await browser.storage.local.set({ settings });
    setStatus("Saved");
  } catch (err) {
    setStatus("Could not save: " + err.message, false);
  } finally {
    saveBusy = false;
    if (saveAgain) {
      saveAgain = false;
      saveNow();
    }
  }
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}

/* ---------------- ui sync ---------------- */

function format(value, unit) {
  if (typeof value !== "number") return String(value);
  return value + (unit || "");
}

function syncControls(skipEl) {
  for (const el of $$("[data-path]")) {
    if (el.closest(".image-field")) continue;
    if (el.closest(".ghc-color")) continue;
    if (el === skipEl) continue;
    const value = getPath(el.dataset.path);
    if (el.type === "checkbox") {
      el.checked = Boolean(value);
    } else if (el.type === "range") {
      el.value = String(value);
    } else {
      el.value = value === undefined || value === null ? "" : String(value);
    }
    updateOutputs(el);
  }

  for (const show of $$("[data-show]")) {
    show.textContent = String(getPath(show.dataset.show) || "");
  }

  for (const field of $$(".image-field")) {
    const value = getPath(field.dataset.path) || "";
    const urlInput = $(".url-input", field);
    const preview = $(".preview", field);
    urlInput.value = /^https?:/i.test(value) ? value : "";
    renderImagePreview(preview, value);
  }

  for (const [path, control] of colorControls) {
    control.set(getPath(path) || "#b7b7c0");
  }

  syncGradient();
  renderHidden();
  renderColors();
  renderSizes();
  renderMusicStatus();
}

function syncGradient() {
  const swatch = $("#gradientSwatch");
  if (!swatch) return;
  swatch.style.backgroundImage =
    "linear-gradient(115deg, " + settings.banner.from + ", " + settings.banner.to + ")";
}

function updateOutputs(input) {
  const out = $('[data-for="' + input.dataset.path + '"]');
  if (!out) return;
  out.textContent = format(Number(input.value), input.dataset.unit || "");
}

/* ---------------- hidden selectors ---------------- */

/* ---------------- music ---------------- */

const MUSIC_LIMIT = 25 * 1024 * 1024;
let musicFileData = "";
let musicMeta = null;

function formatSize(bytes) {
  if (!bytes) return "";
  if (bytes > 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return Math.max(1, Math.round(bytes / 1024)) + " KB";
}

function renderMusicStatus() {
  const status = $("#musicStatus");
  if (!status) return;

  const urlInput = $("#musicUrl");
  if (urlInput && document.activeElement !== urlInput) {
    urlInput.value = settings.music.src || "";
  }

  if (settings.music.src) {
    status.textContent = "Song link: " + settings.music.src;
    return;
  }

  if (musicFileData) {
    const name = musicMeta && musicMeta.name ? musicMeta.name : "song file";
    const size = musicMeta && musicMeta.size ? " (" + formatSize(musicMeta.size) + ")" : "";
    status.textContent = "Song saved: " + name + size;
    return;
  }

  status.textContent = "No song yet.";
}

async function sendToGithub(type) {
  const tabs = await browser.tabs.query({ url: "https://github.com/*" });
  let sent = 0;
  for (const tab of tabs) {
    try {
      await browser.tabs.sendMessage(tab.id, { type });
      sent++;
    } catch (err) {
      /* tab may still be loading */
    }
  }
  return sent;
}

function renderSizes() {
  const list = $("#sizeList");
  if (!list) return;
  const rules = settings.sizeRules || [];
  list.textContent = "";

  if (!rules.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "No size rules yet.";
    list.appendChild(p);
    return;
  }

  rules.forEach((rule, index) => {
    const row = document.createElement("div");
    row.className = "hidden-item";

    const code = document.createElement("code");
    const size = [rule.width, rule.height].filter(Boolean).join(" x ") || "no size";
    code.textContent = rule.selector + "  (" + size + ")";
    code.title = rule.selector;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.addEventListener("click", async () => {
      settings.sizeRules.splice(index, 1);
      renderSizes();
      await saveNow();
    });

    row.append(code, remove);
    list.appendChild(row);
  });
}

function renderColors() {
  const list = $("#colorList");
  if (!list) return;
  const rules = settings.colorRules || [];
  list.textContent = "";

  if (!rules.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "No colour rules yet.";
    list.appendChild(p);
    return;
  }

  rules.forEach((rule, index) => {
    const row = document.createElement("div");
    row.className = "hidden-item";

    const dot = document.createElement("span");
    dot.className = "color-dot";
    dot.style.background = rule.color;

    const code = document.createElement("code");
    code.textContent = rule.selector + "  (" + rule.property + ")";
    code.title = rule.selector;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.addEventListener("click", async () => {
      settings.colorRules.splice(index, 1);
      renderColors();
      await saveNow();
    });

    row.append(dot, code, remove);
    list.appendChild(row);
  });
}

function renderHidden() {
  const list = $("#hiddenList");
  if (!list) return;
  const items = settings.hiddenSelectors || [];
  list.textContent = "";

  if (!items.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "Nothing hidden with the picker yet.";
    list.appendChild(p);
    return;
  }

  items.forEach((selector, index) => {
    const row = document.createElement("div");
    row.className = "hidden-item";

    const code = document.createElement("code");
    code.textContent = selector;
    code.title = selector;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Show again";
    remove.addEventListener("click", async () => {
      settings.hiddenSelectors.splice(index, 1);
      renderHidden();
      await saveNow();
    });

    row.append(code, remove);
    list.appendChild(row);
  });
}

/* ---------------- image fields ---------------- */

const GIF_LIMIT = 15 * 1024 * 1024;
const VIDEO_LIMIT = 25 * 1024 * 1024;

function isGifFile(file) {
  return file.type === "image/gif" || /\.gif$/i.test(file.name || "");
}

function isVideoFile(file) {
  return /^video\//i.test(file.type || "") || /\.(mp4|webm|ogv|m4v)$/i.test(file.name || "");
}

/* Only the start and the end matter, and a video file can be very long. */
function isVideoSource(value) {
  const text = String(value || "");
  if (text.startsWith("data:video/")) return true;
  return /\.(mp4|webm|ogv|m4v)([?#]|$)/.test(text.slice(-40).toLowerCase());
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the file"));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

function readImageFile(file, maxWidth = 1600) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("That file is not an image"));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/webp", 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* a video file is shown as a small loop, an image as a picture */
function renderImagePreview(preview, value) {
  if (!value) {
    preview.style.backgroundImage = "";
    preview.classList.remove("show");
    preview.innerHTML = "";
    delete preview.dataset.tag;
    return;
  }

  /* A short name for the file. Comparing or copying a whole video file
     on each slider move is what made the panel slow. */
  const text = String(value);
  const tag = text.length + ":" + text.slice(0, 16) + ":" + text.slice(-16);

  preview.classList.add("show");
  if (preview.dataset.tag === tag) return;
  preview.dataset.tag = tag;

  if (isVideoSource(text)) {
    preview.style.backgroundImage = "";
    preview.innerHTML = "";

    const video = document.createElement("video");
    video.muted = true;
    video.loop = true;
    video.autoplay = true;
    video.playsInline = true;
    video.setAttribute("muted", "");
    video.setAttribute("playsinline", "");
    video.src = value;
    preview.appendChild(video);

    const attempt = video.play();
    if (attempt && typeof attempt.then === "function") attempt.catch(() => {});
    return;
  }

  preview.innerHTML = "";
  preview.style.backgroundImage = 'url("' + text.replace(/"/g, "%22") + '")';
}

function initImageField(field) {
  const path = field.dataset.path;
  const urlInput = $(".url-input", field);
  const fileInput = $("input[type='file']", field);
  const clear = $(".clear", field);
  const preview = $(".preview", field);

  const setImage = async (value) => {
    setPath(path, value);
    syncControls();
    await saveNow();
  };

  urlInput.addEventListener("change", () => setImage(urlInput.value.trim()));
  urlInput.addEventListener("input", () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => setImage(urlInput.value.trim()), 700);
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;

    try {
      if (isVideoFile(file)) {
        /* a video is stored as it is, so it keeps its motion */
        if (file.size > VIDEO_LIMIT) {
          setStatus("That video is over 25 MB. Use a video link instead.", false);
          fileInput.value = "";
          return;
        }
        setStatus("Saving video…");
        await setImage(await fileToDataUrl(file));
        setStatus("Video saved");
      } else if (isGifFile(file)) {
        /* a GIF is stored as it is, so the animation survives */
        if (file.size > GIF_LIMIT) {
          setStatus("That GIF is over 15 MB. Use an image link instead.", false);
          fileInput.value = "";
          return;
        }
        setStatus("Saving GIF…");
        await setImage(await fileToDataUrl(file));
        setStatus("GIF saved, animation kept");
      } else {
        setStatus("Reading image…");
        await setImage(await readImageFile(file, 1600));
        setStatus("Image saved");
      }
    } catch (err) {
      setStatus(err.message, false);
    }

    fileInput.value = "";
  });

  clear.addEventListener("click", () => setImage(""));

  /* keep the preview live while a URL is typed */
  preview.addEventListener("error", () => {});
}

/* ---------------- binding ---------------- */

/* own colour control: chip, hex box and sliders */
for (const box of $$(".color-host[data-path]")) {
  const path = box.dataset.path;
  const control = ghcColorControl(getPath(path) || "#b7b7c0", (hex) => {
    setPath(path, hex);
    syncGradient();
    scheduleSave();
  });
  box.appendChild(control.el);
  colorControls.set(path, control);
}

for (const el of $$("[data-path]")) {
  if (el.closest(".image-field")) continue;
  if (el.closest(".ghc-color")) continue;

  const handler = () => {
    const value =
      el.type === "checkbox" ? el.checked : el.type === "range" ? Number(el.value) : el.value;

    try {
      setPath(el.dataset.path, value);
      updateOutputs(el);
      syncControls(el);
    } catch (err) {
      setStatus("Could not apply that change: " + err.message, false);
      return;
    }

    /* switches and drop-downs save at once; sliders and text wait for a pause */
    if (el.type === "checkbox" || el.tagName === "SELECT") saveNow();
    else scheduleSave();
  };

  el.addEventListener("input", handler);
  el.addEventListener("change", handler);
}

for (const field of $$(".image-field")) initImageField(field);

/* ---------------- tabs ---------------- */

for (const button of $$("#tabs button")) {
  button.addEventListener("click", () => {
    for (const other of $$("#tabs button")) other.classList.toggle("active", other === button);
    for (const panel of $$("main [data-panel]")) {
      panel.hidden = panel.dataset.panel !== button.dataset.tab;
    }
    window.scrollTo({ top: 0 });
  });
}

/* ---------------- colour picker ---------------- */

$("#colorPickBtn").addEventListener("click", async () => {
  const tabs = await browser.tabs.query({ url: "https://github.com/*" });
  if (!tabs.length) {
    setStatus("Open github.com in a tab first", false);
    return;
  }
  let sent = 0;
  for (const tab of tabs) {
    try {
      await browser.tabs.sendMessage(tab.id, { type: "start-color-pick" });
      sent++;
    } catch (err) {
      /* tab may still be loading */
    }
  }
  setStatus(sent ? "Click an element on GitHub" : "Reload the GitHub tab, then try again", sent > 0);
});

$("#clearColors").addEventListener("click", async () => {
  settings.colorRules = [];
  renderColors();
  await saveNow();
});

$("#sizePickBtn").addEventListener("click", async () => {
  const tabs = await browser.tabs.query({ url: "https://github.com/*" });
  if (!tabs.length) {
    setStatus("Open github.com in a tab first", false);
    return;
  }
  let sent = 0;
  for (const tab of tabs) {
    try {
      await browser.tabs.sendMessage(tab.id, { type: "start-size-pick" });
      sent++;
    } catch (err) {
      /* tab may still be loading */
    }
  }
  setStatus(sent ? "Click an element on GitHub" : "Reload the GitHub tab, then try again", sent > 0);
});

$("#clearSizes").addEventListener("click", async () => {
  settings.sizeRules = [];
  renderSizes();
  await saveNow();
});

/* ---------------- music buttons ---------------- */

$("#musicFile").addEventListener("change", async (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const looksAudio = /^audio\//.test(file.type) || /\.(mp3|m4a|ogg|oga|wav|flac)$/i.test(file.name);
  if (!looksAudio) {
    setStatus("That is not a sound file", false);
    event.target.value = "";
    return;
  }

  if (file.size > MUSIC_LIMIT) {
    setStatus("That song is over 25 MB", false);
    event.target.value = "";
    return;
  }

  setStatus("Saving song…");
  try {
    const data = await fileToDataUrl(file);
    musicFileData = data;
    musicMeta = { name: file.name, size: file.size };
    settings.music.src = "";
    await browser.storage.local.set({ musicFile: data, musicMeta });
    await saveNow();
    renderMusicStatus();
    setStatus("Song saved");
  } catch (err) {
    setStatus(err.message, false);
  }

  event.target.value = "";
});

$("#musicUrl").addEventListener("change", async () => {
  settings.music.src = $("#musicUrl").value.trim();
  renderMusicStatus();
  await saveNow();
  setStatus(settings.music.src ? "Song link saved" : "Song link removed");
});

$("#musicClear").addEventListener("click", async () => {
  musicFileData = "";
  musicMeta = null;
  settings.music.src = "";
  try {
    await browser.storage.local.remove(["musicFile", "musicMeta"]);
  } catch (err) {
    /* already gone */
  }
  await saveNow();
  renderMusicStatus();
  setStatus("Song removed");
});

$("#musicPlay").addEventListener("click", async () => {
  const sent = await sendToGithub("music-play");
  setStatus(sent ? "Music started" : "Open github.com first", sent > 0);
});

$("#musicPause").addEventListener("click", async () => {
  const sent = await sendToGithub("music-pause");
  setStatus(sent ? "Music paused" : "Open github.com first", sent > 0);
});

/* ---------------- picker ---------------- */

$("#pickBtn").addEventListener("click", async () => {
  const tabs = await browser.tabs.query({ url: "https://github.com/*" });
  if (!tabs.length) {
    setStatus("Open github.com in a tab first", false);
    return;
  }
  let sent = 0;
  for (const tab of tabs) {
    try {
      await browser.tabs.sendMessage(tab.id, { type: "start-pick" });
      sent++;
    } catch (err) {
      /* tab may be loading; skip it */
    }
  }
  setStatus(sent ? "Click an element on GitHub" : "Reload the GitHub tab, then try again", sent > 0);
});

$("#clearHidden").addEventListener("click", async () => {
  settings.hiddenSelectors = [];
  renderHidden();
  await saveNow();
});

/* ---------------- backup ---------------- */

/* The song file lives in its own storage key, so copy it into the file too. */
$("#exportBtn").addEventListener("click", async () => {
  const stored = await browser.storage.local.get(["musicFile", "musicMeta"]);
  const data = {
    app: "github-canvas",
    version: 1,
    settings,
    musicFile: stored.musicFile || "",
    musicMeta: stored.musicMeta || null
  };
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "github-canvas-settings.json";
  link.click();
  URL.revokeObjectURL(url);
  setStatus("Export saved");
});

$("#importFile").addEventListener("change", async (event) => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());

    /* Take the new file with the song, and an older file with settings only. */
    const raw = data && data.settings ? data.settings : data;
    settings = ghcMerge(GHC_DEFAULTS, ghcMigrate(raw));

    if (data && data.musicFile) {
      musicFileData = data.musicFile;
      musicMeta = data.musicMeta || null;
      await browser.storage.local.set({ musicFile: musicFileData, musicMeta });
    }

    syncControls();
    renderMusicStatus();
    await saveNow();
    setStatus("Settings imported");
  } catch (err) {
    setStatus("That file is not a settings export", false);
  }
  event.target.value = "";
});

$("#resetBannerPos").addEventListener("click", async () => {
  setPath("banner.offsetX", 50);
  setPath("banner.offsetY", 50);
  setPath("banner.scale", 100);
  syncControls();
  await saveNow();
  setStatus("Image position reset");
});

$("#resetAll").addEventListener("click", async () => {
  settings = ghcMerge(GHC_DEFAULTS, {});
  syncControls();
  await saveNow();
  setStatus("Reset to defaults");
});

/* ---------------- load ---------------- */

async function load() {
  const stored = await browser.storage.local.get(["settings", "musicFile", "musicMeta"]);
  musicFileData = stored.musicFile || "";
  musicMeta = stored.musicMeta || null;
  let saved = stored.settings;

  if (!saved) {
    const old = await browser.storage.sync.get({
      enabled: true,
      accent: "#b7b7c0",
      bannerEnabled: true,
      bannerFrom: "#16161a",
      bannerTo: "#3e3e46",
      customCss: ""
    });
    saved = {
      enabled: old.enabled,
      accent: old.accent,
      banner: { enabled: old.bannerEnabled, from: old.bannerFrom, to: old.bannerTo },
      css: old.customCss
    };
  }

  settings = ghcMerge(GHC_DEFAULTS, ghcMigrate(saved || {}));
  syncControls();
  firstSync = true;
  $("#saveStatus").textContent = "All changes saved";
}

load();

/* the page picker can add selectors while this page is open */
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.settings || !changes.settings.newValue) return;
  settings = ghcMerge(GHC_DEFAULTS, ghcMigrate(changes.settings.newValue));
  syncControls();
  setStatus("Updated from the page");
});

window.addEventListener("beforeunload", () => {
  if (saveTimer) saveNow();
});
