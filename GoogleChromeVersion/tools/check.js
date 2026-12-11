// Static checks for the add-on. Run: node tools/check.js
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const exists = (file) => fs.existsSync(path.join(root, file));

let failed = false;
const fail = (msg) => {
  failed = true;
  console.log("FAIL " + msg);
};
const pass = (msg) => console.log("ok   " + msg);

/* 1. JavaScript syntax */
for (const file of ["defaults.js", "colorcontrol.js", "content.js", "popup.js", "options.js"]) {
  try {
    execFileSync(process.execPath, ["--check", path.join(root, file)], { stdio: "pipe" });
    pass(file + " parses");
  } catch (err) {
    fail(file + " does not parse\n" + err.stderr);
  }
}

/* 2. Manifest and its file references */
let manifest;
try {
  manifest = JSON.parse(read("manifest.json"));
  pass("manifest.json parses");
} catch (err) {
  fail("manifest.json: " + err.message);
  process.exit(1);
}

const refs = [
  ...manifest.content_scripts.flatMap((c) => c.js),
  ...manifest.content_scripts.flatMap((c) => c.css || []),
  manifest.action.default_popup,
  manifest.options_ui.page,
  manifest.side_panel.default_path,
  ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon)
];
const missing = refs.filter((f) => !exists(f));
missing.length ? fail("missing files: " + missing.join(", ")) : pass("all " + refs.length + " manifest files exist");

/* 2b. Settings open in the Chrome side panel, beside the page */
const panel = manifest.side_panel || {};
panel.default_path && exists(panel.default_path)
  ? pass("side panel exists (" + panel.default_path + ")")
  : fail("side_panel.default_path is missing or not a file");

read("popup.js").includes("sidePanel.open")
  ? pass("the popup button opens the side panel")
  : fail("the popup does not open the side panel");

(manifest.permissions || []).includes("sidePanel")
  ? pass("the sidePanel permission is set")
  : fail("the sidePanel permission is missing");

manifest.browser_specific_settings
  ? fail("the manifest still has Firefox-only keys")
  : pass("the manifest has Chrome keys only");

!read("popup.js").includes("sidebarAction")
  ? pass("no Firefox sidebar call is left")
  : fail("popup.js still calls sidebarAction");

/* The same script files must work in Chrome: one shim gives the name browser. */
manifest.content_scripts.every((c) => c.js[0] === "browser-shim.js") &&
read("options.html").indexOf("browser-shim.js") < read("options.html").indexOf("defaults.js") &&
read("popup.html").indexOf("browser-shim.js") < read("popup.html").indexOf("defaults.js")
  ? pass("browser-shim.js loads first on the page, in the panel and in the popup")
  : fail("browser-shim.js must load before the other scripts");

!read("content.js").includes("ghc-settings-panel")
  ? pass("no iframe panel is left in the page")
  : fail("content.js still builds an in-page settings iframe");

/* 2d. A video plays in a small extension page, because GitHub blocks it */
const media = (manifest.web_accessible_resources || []).flatMap((item) => item.resources || []);
media.includes("media.html") && exists("media.html") && exists("media.js")
  ? pass("the video page is web accessible")
  : fail("media.html is missing from web_accessible_resources");

read("content.js").includes('"media.html?kind=" + kind')
  ? pass("the page shows videos in an extension frame")
  : fail("content.js does not use the video page");

/* 2c. The export file carries the song file too */
read("options.js").includes("musicFile: stored.musicFile") &&
read("options.js").includes("data.musicFile")
  ? pass("export and import carry the song file")
  : fail("export or import drops the song file");

/* 3. Defaults vs settings page controls */
const context = vm.createContext({});
vm.runInContext(
  read("defaults.js") + "\nthis.GHC_DEFAULTS = GHC_DEFAULTS;\nthis.ghcMigrate = ghcMigrate;",
  context
);
const DEFAULTS = JSON.parse(JSON.stringify(context.GHC_DEFAULTS));

function leaves(obj, prefix = "", out = []) {
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? prefix + "." + key : key;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) leaves(value, full, out);
    else out.push(full);
  }
  return out;
}

const SKIP = new Set(["version", "hiddenSelectors", "colorRules", "sizeRules", "music.src"]);
const defaults = leaves(DEFAULTS).filter((p) => !SKIP.has(p));

const html = read("options.html");
const controls = new Set([...html.matchAll(/data-path="([^"]+)"/g)].map((m) => m[1]));

const unknown = [...controls].filter((p) => !defaults.includes(p) && p !== "css");
unknown.length ? fail("options.html sets unknown paths: " + unknown.join(", ")) : pass("every data-path exists in defaults");

const uncovered = defaults.filter((p) => !controls.has(p));
uncovered.length ? fail("settings without a control: " + uncovered.join(", ")) : pass("all " + defaults.length + " settings have a control");

/* 4. Element ids used by scripts exist in their pages */
function checkIds(script, page, label) {
  const ids = new Set([...read(page).matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  const code = read(script);
  const used = [
    ...new Set([
      ...[...code.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]),
      ...[...code.matchAll(/\$\("#([\w-]+)"/g)].map((m) => m[1])
    ])
  ];
  const gone = used.filter((id) => !ids.has(id));
  gone.length ? fail(label + " uses missing ids: " + gone.join(", ")) : pass(label + " ids match (" + used.length + ")");
}

checkIds("popup.js", "popup.html", "popup");
checkIds("options.js", "options.html", "options");

/* 5. Every hide key used by the content script exists in the defaults */
const content = read("content.js");
const hideKeys = new Set([
  ...[...content.matchAll(/S\.topbar\.hide\.(\w+)/g)].map((m) => "topbar.hide." + m[1]),
  ...[...content.matchAll(/h\.(\w+)/g)].map((m) => m[1])
]);

const mapKeys = [
  ...[...content.matchAll(/tabsActions: "(\w+)"/g)].map(() => "repo.hide.tabsActions"),
  ...[...content.matchAll(/about: "about"/g)].map(() => "repo.hide.about")
];

const knownLeaves = new Set(leaves(DEFAULTS));
const badKeys = [];
for (const key of hideKeys) {
  if (["hide", "log", "set"].includes(key)) continue;
  if (!key.includes(".")) continue;
  if (!knownLeaves.has(key)) badKeys.push(key);
}
badKeys.length ? fail("content.js uses missing keys: " + [...new Set(badKeys)].join(", ")) : pass("content.js hide keys exist");

/* 6. CSS class names match the html classes the content script sets */
const cssContent = read("content.js");
for (const name of ["ghc-enabled", "ghc-profile", "ghc-repo"]) {
  if (!cssContent.includes("root.classList.toggle(\"" + name + "\"")) fail("class not set: " + name);
}
pass("page classes present");

/* 7. Images named by the pages exist */
for (const page of ["popup.html", "options.html"]) {
  const sources = [...read(page).matchAll(/src="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((src) => !/^https?:/i.test(src));
  const gone = sources.filter((src) => !exists(src));
  gone.length
    ? fail(page + " points at missing files: " + gone.join(", "))
    : pass(page + " images exist (" + sources.length + ")");
}

/* 8. Colour maths keeps the same colour through hex -> hsl -> hex */
const colorContext = vm.createContext({});
vm.runInContext(
  read("colorcontrol.js") +
    "\nthis.api = { ghcHexToRgb, ghcRgbToHsl, ghcHslToHex, ghcNormalizeHex, ghcWithAlpha, ghcAlphaPercent };",
  colorContext
);
const api = colorContext.api;
const samples = ["#8957e5", "#a371f7", "#1d76db", "#000000", "#ffffff", "#2da44e", "#bf8700", "#e5534b"];
const drift = [];
for (const hex of samples) {
  const rgb = api.ghcHexToRgb(hex);
  const hsl = api.ghcRgbToHsl(rgb.r, rgb.g, rgb.b);
  const back = api.ghcHexToRgb(api.ghcHslToHex(hsl.h, hsl.s, hsl.l));
  const moved = Math.max(Math.abs(rgb.r - back.r), Math.abs(rgb.g - back.g), Math.abs(rgb.b - back.b));
  if (moved > 4) drift.push(hex + " -> " + api.ghcHslToHex(hsl.h, hsl.s, hsl.l));
}
drift.length ? fail("colour round trip drifts: " + drift.join(", ")) : pass("colour maths round trips " + samples.length + " colours");

DEFAULTS.banner.gradient === true
  ? pass("banner gradient is on by default")
  : fail("banner gradient default is wrong");

/* old banner settings become the new offset sliders */
const migrated = context.ghcMigrate({ banner: { position: "top", fit: "auto" } });
if (migrated.banner.offsetX === 50 && migrated.banner.offsetY === 0 && migrated.banner.fit === "custom" && !("position" in migrated.banner)) {
  pass("old banner position converts to offsets");
} else {
  fail("old banner position does not convert: " + JSON.stringify(migrated.banner));
}

if (api.ghcNormalizeHex("8957e5") !== "#8957e5") fail("hex without # is not accepted");
if (api.ghcNormalizeHex("zzz") !== null) fail("bad hex is accepted");

/* opacity: 0% makes a colour fully transparent */
if (api.ghcWithAlpha("#b7b7c0", 100) !== "#b7b7c0") fail("100% opacity is not a plain hex");
if (api.ghcWithAlpha("#b7b7c0", 0) !== "#b7b7c000") fail("0% opacity is not fully transparent");
if (api.ghcWithAlpha("#b7b7c0", 50) !== "#b7b7c080") fail("50% opacity is wrong");
if (api.ghcNormalizeHex("#b7b7c080") !== "#b7b7c080") fail("8-digit hex is not accepted");
if (api.ghcAlphaPercent("#b7b7c080") !== 50) fail("8-digit alpha is not read");
if (api.ghcAlphaPercent("#b7b7c0") !== 100) fail("plain hex is not solid");
pass("hex parsing handles short and bad values");

console.log(failed ? "\nCHECKS FAILED" : "\nALL CHECKS PASSED");
process.exit(failed ? 1 : 0);
