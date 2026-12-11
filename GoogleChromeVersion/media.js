"use strict";

/* Chrome blocks a video file inside the GitHub page, because GitHub's
   security policy does not allow it. This small extension page plays the
   video instead, and the GitHub page shows this page in a frame. */

const params = new URLSearchParams(location.search);
const kind = params.get("kind") === "banner" ? "banner" : "background";
const video = document.getElementById("video");
let shown = "";

function apply(raw) {
  const settings = ghcMerge(GHC_DEFAULTS, ghcMigrate(raw || {}));
  const part = kind === "banner" ? settings.banner : settings.background;
  const src = settings.enabled && part && part.enabled !== false ? String(part.image || "") : "";

  if (src === shown) return;
  shown = src;

  if (!src) {
    video.removeAttribute("src");
    video.load();
    return;
  }

  video.src = src;
  const attempt = video.play();
  if (attempt && typeof attempt.then === "function") attempt.catch(() => {});
}

browser.storage.local.get(["settings"]).then((stored) => apply(stored.settings));

browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) apply(changes.settings.newValue);
});
