"use strict";

/*
 * A small colour control: a chip, a hex box, hue/saturation/light sliders
 * and preset swatches. It does not use <input type="color">, which some
 * systems show badly or not at all.
 */

const GHC_PRESETS = [
  "#ffffff", "#e6e6ea", "#cfcfd6", "#b7b7c0",
  "#9a9aa4", "#80808a", "#666670", "#4d4d56",
  "#36363e", "#26262c", "#16161a", "#0a0a0c"
];

function ghcNormalizeHex(value) {
  let text = String(value || "").trim().toLowerCase();
  if (!text) return null;
  if (text[0] === "#") text = text.slice(1);
  if (/^[0-9a-f]{3,4}$/.test(text)) text = text.split("").map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(text)) return null;
  return "#" + text;
}

function ghcAlphaPercent(hex) {
  const value = ghcNormalizeHex(hex);
  if (!value || value.length !== 9) return 100;
  return Math.round((parseInt(value.slice(7, 9), 16) / 255) * 100);
}

/* 100 = solid, 0 = fully transparent (the colour disappears) */
function ghcWithAlpha(hex, percent) {
  const value = ghcNormalizeHex(hex) || "#b7b7c0";
  const rgb = value.slice(1, 7);
  const alpha = Math.max(0, Math.min(100, Math.round(Number(percent)) || 0));
  if (alpha >= 100) return "#" + rgb;
  return "#" + rgb + Math.round((alpha * 255) / 100).toString(16).padStart(2, "0");
}

function ghcHexToRgb(hex) {
  const value = ghcNormalizeHex(hex) || "#000000";
  return {
    r: parseInt(value.slice(1, 3), 16),
    g: parseInt(value.slice(3, 5), 16),
    b: parseInt(value.slice(5, 7), 16)
  };
}

function ghcRgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }

  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function ghcHslToRgb(h, s, l) {
  h = ((((h % 360) + 360) % 360) / 360);
  s /= 100;
  l /= 100;

  const channel = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  if (s === 0) {
    const grey = Math.round(l * 255);
    return { r: grey, g: grey, b: grey };
  }

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: Math.round(channel(p, q, h + 1 / 3) * 255),
    g: Math.round(channel(p, q, h) * 255),
    b: Math.round(channel(p, q, h - 1 / 3) * 255)
  };
}

function ghcHslToHex(h, s, l) {
  const { r, g, b } = ghcHslToRgb(h, s, l);
  const part = (n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0");
  return "#" + part(r) + part(g) + part(b);
}

function ghcContrastText(hex) {
  const { r, g, b } = ghcHexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? "#111111" : "#ffffff";
}

function ghcColorControl(initialHex, onChange, options) {
  const opts = options || {};
  const notify = typeof onChange === "function" ? onChange : () => {};

  const start = ghcNormalizeHex(initialHex) || "#b7b7c0";
  let hex = "#" + start.slice(1, 7);
  let alpha = ghcAlphaPercent(start);
  let hsl = (() => {
    const rgb = ghcHexToRgb(hex);
    return ghcRgbToHsl(rgb.r, rgb.g, rgb.b);
  })();

  const root = document.createElement("div");
  root.className = "ghc-color" + (opts.compact ? " compact" : "");

  const alphaMarkup =
    '<label class="ghc-slider ghc-alpha-row"><span>Opacity</span>' +
    '<input type="range" class="ghc-alpha" min="0" max="100" step="1" /></label>';

  const popMarkup =
    '<div class="ghc-color-pop"' + (opts.inline ? "" : " hidden") + ">" +
    '<label class="ghc-slider"><span>Hue</span><input type="range" class="ghc-hue" min="0" max="360" step="1" /></label>' +
    '<label class="ghc-slider"><span>Saturation</span><input type="range" class="ghc-sat" min="0" max="100" step="1" /></label>' +
    '<label class="ghc-slider"><span>Light</span><input type="range" class="ghc-light" min="0" max="100" step="1" /></label>' +
    alphaMarkup +
    '<div class="ghc-color-swatches"></div>' +
    "</div>";

  root.innerHTML =
    '<button type="button" class="ghc-color-chip" aria-label="Choose a colour"></button>' +
    '<input type="text" class="ghc-color-hex" maxlength="9" spellcheck="false" aria-label="Colour value" />' +
    (opts.compact ? alphaMarkup : "") +
    (opts.compact ? '<div class="ghc-color-mini"></div>' : "") +
    (opts.compact ? "" : popMarkup);

  const chip = root.querySelector(".ghc-color-chip");
  const hexInput = root.querySelector(".ghc-color-hex");
  const pop = root.querySelector(".ghc-color-pop");
  const hueInput = root.querySelector(".ghc-hue");
  const satInput = root.querySelector(".ghc-sat");
  const lightInput = root.querySelector(".ghc-light");
  const alphaInput = root.querySelector(".ghc-alpha");

  function makeSwatches(container, limit) {
    if (!container) return;
    for (const preset of GHC_PRESETS.slice(0, limit || GHC_PRESETS.length)) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ghc-swatch";
      button.style.background = preset;
      button.title = preset;
      button.setAttribute("aria-label", "Use " + preset);
      button.addEventListener("click", () => {
        alpha = 100;
        setHex(preset, true);
      });
      container.appendChild(button);
    }
  }

  makeSwatches(root.querySelector(".ghc-color-swatches"));
  makeSwatches(root.querySelector(".ghc-color-mini"), 6);

  function paint(shouldNotify) {
    const value = ghcWithAlpha(hex, alpha);
    chip.style.background = value;
    hexInput.value = value;
    if (alphaInput) alphaInput.value = String(alpha);
    if (pop) {
      hueInput.value = String(hsl.h);
      satInput.value = String(hsl.s);
      lightInput.value = String(hsl.l);
      if (!opts.inline) chip.style.setProperty("--ghc-chip-color", value);
    }
    if (shouldNotify) notify(value);
  }

  function setHex(next, shouldNotify) {
    const value = ghcNormalizeHex(next);
    if (!value) return false;
    hex = "#" + value.slice(1, 7);
    if (value.length === 9) alpha = ghcAlphaPercent(value);
    const rgb = ghcHexToRgb(hex);
    hsl = ghcRgbToHsl(rgb.r, rgb.g, rgb.b);
    paint(shouldNotify);
    return true;
  }

  function fromSliders(shouldNotify) {
    hsl = {
      h: Number(hueInput.value),
      s: Number(satInput.value),
      l: Number(lightInput.value)
    };
    hex = ghcHslToHex(hsl.h, hsl.s, hsl.l);
    paint(shouldNotify);
  }

  if (pop && !opts.inline) {
    chip.addEventListener("click", () => {
      pop.hidden = !pop.hidden;
    });
    document.addEventListener("pointerdown", (event) => {
      if (!root.contains(event.target)) pop.hidden = true;
    });
  }

  hexInput.addEventListener("change", () => {
    if (!setHex(hexInput.value, true)) hexInput.value = hex;
  });

  hexInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (!setHex(hexInput.value, true)) hexInput.value = hex;
      hexInput.blur();
    }
  });

  for (const slider of [hueInput, satInput, lightInput]) {
    if (!slider) continue;
    slider.addEventListener("input", () => fromSliders(true));
  }

  if (alphaInput) {
    alphaInput.addEventListener("input", () => {
      alpha = Math.max(0, Math.min(100, Number(alphaInput.value) || 0));
      paint(true);
    });
  }

  paint(false);

  return {
    el: root,
    get: () => ghcWithAlpha(hex, alpha),
    set: (value) => setHex(value, false)
  };
}
