// Runs the add-on UI in jsdom. Needs jsdom installed outside the add-on:
//   npm install jsdom --prefix C:/tmp/ghc-jsdom
// Run: node tools/dom-test.js
const fs = require("fs");
const path = require("path");
const JSDOM_PATH = process.env.JSDOM_PATH || "C:/tmp/ghc-jsdom/node_modules/jsdom";
const { JSDOM, VirtualConsole } = require(JSDOM_PATH);

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

let failures = 0;
const check = (name, ok, detail) => {
  if (ok) {
    console.log("ok   " + name);
  } else {
    failures++;
    console.log("FAIL " + name + (detail ? " — " + detail : ""));
  }
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ---------- 1. colour control ---------- */

(async () => {
  const page = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "https://example.com/",
    runScripts: "outside-only",
    pretendToBeVisual: true
  });
  const api = page.window.eval(
    "(function(){" + read("colorcontrol.js") + "\nreturn { ghcColorControl, ghcNormalizeHex };})()"
  );

  let last = null;
  const control = api.ghcColorControl("#8957e5", (hex) => {
    last = hex;
  });
  page.window.document.body.appendChild(control.el);

  const el = control.el;
  check("control builds a chip", Boolean(el.querySelector(".ghc-color-chip")));
  check(
    "control starts on the given colour",
    el.querySelector(".ghc-color-hex").value === "#8957e5",
    el.querySelector(".ghc-color-hex").value
  );

  const hexInput = el.querySelector(".ghc-color-hex");
  hexInput.value = "#ff0000";
  hexInput.dispatchEvent(new page.window.Event("change", { bubbles: true }));
  check("typing a hex value notifies", last === "#ff0000", String(last));

  const hue = el.querySelector(".ghc-hue");
  hue.value = "120";
  el.querySelector(".ghc-sat").value = "100";
  el.querySelector(".ghc-light").value = "50";
  hue.dispatchEvent(new page.window.Event("input", { bubbles: true }));
  check("sliders produce a colour", last === "#00ff00", String(last));

  const swatches = el.querySelectorAll(".ghc-swatch");
  check("presets are drawn", swatches.length >= 8, String(swatches.length));
  swatches[2].click();
  check("preset click notifies", last === swatches[2].title, String(last));

  /* opacity slider: 0% hides the colour */
  const alphaSlider = el.querySelector(".ghc-alpha");
  check("opacity slider exists", Boolean(alphaSlider));

  const solid = control.get();
  alphaSlider.value = "0";
  alphaSlider.dispatchEvent(new page.window.Event("input", { bubbles: true }));
  check("0% opacity is fully transparent", last === solid.slice(0, 7) + "00", last);
  check("transparent colour is reported", control.get() === solid.slice(0, 7) + "00", control.get());

  alphaSlider.value = "50";
  alphaSlider.dispatchEvent(new page.window.Event("input", { bubbles: true }));
  check("half opacity is honoured", last === solid.slice(0, 7) + "80", last);

  hexInput.value = "#12345640";
  hexInput.dispatchEvent(new page.window.Event("change", { bubbles: true }));
  check("typed alpha is used", last === "#12345640", last);

  swatches[2].click();
  check("preset makes the colour solid again", last === swatches[2].title, String(last));

  const compactControl = api.ghcColorControl("#b7b7c0", () => {}, { compact: true });
  check("compact control keeps the opacity slider", Boolean(compactControl.el.querySelector(".ghc-alpha")));
  check("compact control has no separate popover", !compactControl.el.querySelector(".ghc-color-pop"));

  const pop = el.querySelector(".ghc-color-pop");
  check("popover starts closed", pop.hidden === true);
  el.querySelector(".ghc-color-chip").click();
  check("chip opens the popover", pop.hidden === false);

  last = null;
  control.set("#20c997");
  check("set() updates without notifying", control.get() === "#20c997" && last === null, String(last));

  const compact = api.ghcColorControl("#2da44e", () => {}, { compact: true });
  check("compact control has no popover", compact.el.querySelector(".ghc-color-pop") === null);
  check("compact control has preset dots", compact.el.querySelectorAll(".ghc-swatch").length === 6);

  /* ---------- 2. settings page ---------- */

  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (err) => {
    if (!/Not implemented/.test(err.message)) errors.push(err.message);
  });

  const saved = {
    accent: "#ff8800",
    banner: { from: "#123456", to: "#abcdef" },
    colorRules: [{ selector: ".Box", property: "background-color", color: "#123456" }]
  };

  const optionsPage = await JSDOM.fromFile(path.join(root, "options.html"), {
    runScripts: "dangerously",
    resources: "usable",
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(win) {
      win.browser = {
        storage: {
          local: {
            get: async () => ({ settings: saved }),
            set: async (value) => {
              win.__saved = value;
              if (value && value.settings) win.__savedSettings = value.settings;
              if (value && value.musicFile !== undefined) win.__savedMusic = value.musicFile;
              if (value && value.musicMeta) win.__savedMusicMeta = value.musicMeta;
            }
          },
          sync: { get: async () => ({}) },
          onChanged: { addListener() {} }
        },
        tabs: { query: async () => [], sendMessage: async () => ({}) },
        runtime: { openOptionsPage() {} }
      };
    }
  });

  await new Promise((resolve) => optionsPage.window.addEventListener("load", resolve));
  await sleep(250);

  const doc = optionsPage.window.document;
  const colorBoxes = doc.querySelectorAll(".ghc-color");
  check("options page draws every colour control", colorBoxes.length === 5, String(colorBoxes.length));
  check(
    "accent control shows the saved colour",
    colorBoxes[0].querySelector(".ghc-color-hex").value === "#ff8800",
    colorBoxes[0].querySelector(".ghc-color-hex").value
  );
  check(
    "banner 'from' colour loads",
    colorBoxes[2].querySelector(".ghc-color-hex").value === "#123456",
    colorBoxes[2].querySelector(".ghc-color-hex").value
  );
  check("banner 'to' colour loads", colorBoxes[3].querySelector(".ghc-color-hex").value === "#abcdef");

  const gradient = doc.getElementById("gradientSwatch");
  check(
    "gradient preview follows the colours",
    /123456|rgb\(18, 52, 86\)/i.test(gradient.style.backgroundImage) &&
      /abcdef|rgb\(171, 205, 239\)/i.test(gradient.style.backgroundImage),
    gradient.style.backgroundImage
  );

  /* every colour option in the settings page carries an opacity slider */
  const colorHosts = doc.querySelectorAll(".color-host");
  check(
    "every settings colour has an opacity slider",
    colorHosts.length > 0 &&
      Array.from(colorHosts).every((host) => Boolean(host.querySelector(".ghc-alpha"))),
    colorHosts.length + " colours"
  );

  /* banner switches must save when clicked */
  const bannerSwitch = doc.querySelector('[data-path="banner.enabled"]');
  check("banner switch starts on", Boolean(bannerSwitch) && bannerSwitch.checked === true);
  bannerSwitch.click();
  await sleep(150);
  check(
    "banner switch saves when clicked",
    optionsPage.window.__saved && optionsPage.window.__saved.settings.banner.enabled === false,
    String(optionsPage.window.__saved && optionsPage.window.__saved.settings.banner.enabled)
  );

  const gradientSwitch = doc.querySelector('[data-path="banner.gradient"]');
  gradientSwitch.click();
  await sleep(150);
  check(
    "gradient switch saves when clicked",
    optionsPage.window.__saved && optionsPage.window.__saved.settings.banner.gradient === false,
    String(optionsPage.window.__saved && optionsPage.window.__saved.settings.banner.gradient)
  );

  const colorList = doc.getElementById("colorList");
  check("saved colour rule is listed", /\.Box/.test(colorList.textContent), colorList.textContent.trim());

  doc.querySelector('[data-tab="colors"]').click();
  const colorsPanel = doc.querySelector('[data-panel="colors"]');
  check("Colours tab opens", colorsPanel.hidden === false);
  check("colour pick button exists", Boolean(doc.getElementById("colorPickBtn")));

  /* a GIF upload must stay a GIF, not a still picture */
  const gifBytes = new Uint8Array([
    71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 128, 0, 0, 0, 0, 0, 255, 255, 255, 33, 249, 4, 0, 0, 0,
    0, 0, 44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0, 59
  ]);
  const gifFile = new optionsPage.window.File([gifBytes], "anim.gif", { type: "image/gif" });
  const bannerFile = doc.querySelector('.image-field[data-path="banner.image"] input[type="file"]');
  Object.defineProperty(bannerFile, "files", { value: [gifFile], configurable: true });
  bannerFile.dispatchEvent(new optionsPage.window.Event("change", { bubbles: true }));
  await sleep(600);

  const savedImage = optionsPage.window.__saved && optionsPage.window.__saved.settings.banner.image;
  check(
    "GIF upload keeps the GIF data",
    typeof savedImage === "string" && savedImage.startsWith("data:image/gif;base64,"),
    String(savedImage).slice(0, 30)
  );
  check(
    "GIF preview is shown",
    doc.querySelector('.image-field[data-path="banner.image"] .preview').classList.contains("show")
  );

  /* an MP4 upload is stored as a video */
  const mp4Bytes = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 109, 112, 52, 50, 0, 0, 0, 0]);
  const mp4File = new optionsPage.window.File([mp4Bytes], "clip.mp4", { type: "video/mp4" });
  const bgFile = doc.querySelector('.image-field[data-path="background.image"] input[type="file"]');
  Object.defineProperty(bgFile, "files", { value: [mp4File], configurable: true });
  bgFile.dispatchEvent(new optionsPage.window.Event("change", { bubbles: true }));
  await sleep(600);

  const savedVideo = optionsPage.window.__savedSettings && optionsPage.window.__savedSettings.background.image;
  check(
    "MP4 upload is stored as a video",
    String(savedVideo || "").startsWith("data:video/mp4;base64,"),
    String(savedVideo || "").slice(0, 30)
  );
  check(
    "MP4 preview plays the video",
    Boolean(doc.querySelector('.image-field[data-path="background.image"] .preview video'))
  );

  /* a song file is stored as an audio file */
  const mp3Bytes = new Uint8Array([73, 68, 51, 4, 0, 0, 0, 0, 0, 0, 255, 251, 144, 100, 0, 0]);
  const mp3File = new optionsPage.window.File([mp3Bytes], "song.mp3", { type: "audio/mpeg" });
  const musicInput = doc.getElementById("musicFile");
  Object.defineProperty(musicInput, "files", { value: [mp3File], configurable: true });
  musicInput.dispatchEvent(new optionsPage.window.Event("change", { bubbles: true }));
  await sleep(600);

  check(
    "song upload is saved as audio",
    String(optionsPage.window.__savedMusic || "").startsWith("data:audio/mpeg;base64,"),
    String(optionsPage.window.__savedMusic || "").slice(0, 30)
  );
  check(
    "song name is kept",
    Boolean(optionsPage.window.__savedMusicMeta) && optionsPage.window.__savedMusicMeta.name === "song.mp3"
  );
  check(
    "song status text updates",
    /song\.mp3/i.test(doc.getElementById("musicStatus").textContent),
    doc.getElementById("musicStatus").textContent
  );

  check("no script errors on the settings page", errors.length === 0, errors.join(" | "));

  /* ---------- 3. content script CSS ---------- */

  const stylePage = new JSDOM(
    "<!doctype html><html><head></head><body><main class='container-xl'>" +
      "<div class='js-yearly-contributions'><h2>96 contributions in the last year</h2>" +
      "<div class='js-year-link-selector'>" +
      "<label for='year-2026'>2026</label>" +
      "<input type='radio' id='year-2026' class='js-year-link' checked>" +
      "<label for='year-2025'>2025</label>" +
      "<input type='radio' id='year-2025' class='js-year-link'>" +
      "</div></div></main></body></html>",
    {
      url: "https://github.com/someuser",
      runScripts: "outside-only",
      pretendToBeVisual: true
    }
  );

  let messageListener = null;

  stylePage.window.browser = {
    storage: {
      local: {
        get: async () => ({
          settings: {
            accent: "#8b5cf6",
            background: { enabled: true, image: "https://example.com/bg.jpg", color: "#101018", overlay: 0.5, blur: 8 },
            banner: {
              enabled: true,
              image: "https://example.com/ban.jpg",
              height: 200,
              blur: 4,
              caption: "Hello",
              gradient: false
            },
            colorRules: [{ selector: ".Box", property: "background-color", color: "#123456" }],
            profile: { hide: { years: true } }
          }
        }),
        set: async () => {}
      },
      onChanged: { addListener() {} }
    },
    runtime: {
      getURL: (file) => "chrome-extension://test/" + file,
      onMessage: {
        addListener(fn) {
          messageListener = fn;
        }
      }
    }
  };

  stylePage.window.eval(
    "(function(){" + read("defaults.js") + "\n" + read("colorcontrol.js") + "\n" + read("content.js") + "\n})()"
  );
  await sleep(200);

  const styleTag = stylePage.window.document.getElementById("gh-canvas-style");
  check("content script adds its styles", Boolean(styleTag));
  const css = styleTag ? styleTag.textContent : "";

  check("accent sets the new GitHub token", css.includes("--fgColor-accent: #8b5cf6"));
  check("accent keeps the old token too", css.includes("--color-accent-fg: #8b5cf6"));
  check("background image layer is added", /html::before\s*\{[^}]*url\("https:\/\/example.com\/bg.jpg"\)/.test(css));
  check("background blur is added", css.includes("filter: blur(8px)"));
  check("background overlay is added", /html::after[^}]*rgba\(0,0,0,0.5\)/.test(css));
  check("banner image rules are written", css.includes("#gh-canvas-banner .ghc-banner-img"));
  check("banner image uses cover fit", /object-fit: cover/.test(css));
  check("banner image uses the centre position", /object-position: 50% 50%/.test(css));
  check("banner height is applied", css.includes("height: 200px"));
  check("banner drops the gradient", !/#gh-canvas-banner \{[^}]*linear-gradient/.test(css));
  check("banner keeps a plain base", css.includes("background-color: #000"));

  /* gradient still appears when the switch is on */
  const gradientPage = new JSDOM(
    "<!doctype html><html><head></head><body><main class='container-xl'><p>x</p></main></body></html>",
    { url: "https://github.com/someuser", runScripts: "outside-only", pretendToBeVisual: true }
  );
  gradientPage.window.browser = {
    storage: {
      local: {
        get: async () => ({
          settings: {
            background: {
              enabled: true,
              image: "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
              blur: 6,
              overlay: 0.4
            },
            banner: {
              enabled: true,
              height: 120,
              image: "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
              blur: 4,
              fit: "custom",
              offsetX: 10,
              offsetY: 90,
              scale: 150
            }
          }
        }),
        set: async () => {}
      },
      onChanged: { addListener() {} }
    },
    runtime: { onMessage: { addListener() {} } }
  };
  gradientPage.window.eval(
    "(function(){" + read("defaults.js") + "\n" + read("colorcontrol.js") + "\n" + read("content.js") + "\n})()"
  );
  await sleep(180);
  const gradientCss = gradientPage.window.document.getElementById("gh-canvas-style").textContent;
  check(
    "gradient stays on by default",
    /#gh-canvas-banner \{[^}]*linear-gradient/.test(gradientCss)
  );
  check(
    "custom position across is used",
    gradientCss.includes("left: 10%")
  );
  check("custom position down is used", gradientCss.includes("top: 90%"));
  check("custom zoom is used", gradientCss.includes("width: 150%"));
  check("custom offsets shift the image", gradientCss.includes("translate(-10%, -90%)"));
  check(
    "custom banner image is on the page",
    Boolean(gradientPage.window.document.querySelector("#gh-canvas-banner .ghc-banner-img"))
  );
  check(
    "GIF banner keeps its blur",
    /#gh-canvas-banner \.ghc-banner-img \{[\s\S]*?filter: blur\(4px\)/.test(gradientCss)
  );
  check(
    "GIF background is used",
    gradientCss.includes('url("data:image/gif;base64,R0lGODlhAQABAAAAACw=")')
  );
  check(
    "GIF background keeps its blur",
    /html::before \{[\s\S]*?filter: blur\(6px\)/.test(gradientCss)
  );
  check("colour rule is added", css.includes(".Box { background-color: #123456 !important; }"));
  check("muted panels are cleared", css.includes("--bgColor-muted: transparent"));
  check(
    "table cells are cleared",
    /html\.ghc-bg :is\([^)]*\.markdown-body th[^)]*\.markdown-body td/.test(css)
  );
  check("the top bar is cleared", /html\.ghc-bg :is\([^)]*header\.AppHeader/.test(css));
  check("borders are not reset", !/border\s*:\s*none/.test(css));
    check("background class is set",
    stylePage.window.document.documentElement.classList.contains("ghc-bg")
  );

  const yearDoc = stylePage.window.document;
  const year2026 = yearDoc.querySelector('label[for="year-2026"]');
  const year2025 = yearDoc.querySelector('label[for="year-2025"]');
  check("year button 2026 is hidden", Boolean(year2026) && year2026.hasAttribute("data-ghc-hidden"));
  check("year button 2025 is hidden", Boolean(year2025) && year2025.hasAttribute("data-ghc-hidden"));
  check(
    "year radio is hidden",
    yearDoc.getElementById("year-2026").hasAttribute("data-ghc-hidden")
  );
  check("year class is set", yearDoc.documentElement.classList.contains("ghc-hide-years"));
  check("year css fallback exists", /html\.ghc-hide-years \.js-yearly-contributions \.js-year-link/.test(css));
  check("contribution heading is still shown", /96 contributions/.test(yearDoc.querySelector("h2").textContent));

  const banner = stylePage.window.document.getElementById("gh-canvas-banner");
  check("banner element is on the page", Boolean(banner));
  check("banner caption is shown", banner && banner.textContent === "Hello");
  const bannerImg = banner && banner.querySelector(".ghc-banner-img");
  check(
    "banner has the image element",
    Boolean(bannerImg) && bannerImg.getAttribute("src") === "https://example.com/ban.jpg",
    bannerImg ? bannerImg.getAttribute("src") : "missing"
  );

  const html = stylePage.window.document.documentElement;
  check("profile page is marked", html.classList.contains("ghc-profile"));

  check("content script listens for messages", typeof messageListener === "function");
  check("page content is still there", Boolean(stylePage.window.document.querySelector("main")));

  /* ---------- 4. top bar hiding ---------- */

  const topMarkup =
    "<!doctype html><html><head></head><body>" +
    "<header class='AppHeader'>" +
    "<a class='AppHeader-logo' href='/' aria-label='Homepage'>logo</a>" +
    "<button aria-label='Search or jump to'><span>Search</span></button>" +
    "<a href='/issues'>Issues</a>" +
    "<a href='/pulls'>Pull requests</a>" +
    "<a href='/explore'>Explore</a>" +
    "<a href='/notifications' aria-label='You have unread notifications'>bell</a>" +
    "<details><summary aria-label='View profile and more'>me</summary></details>" +
    "</header><main class='container-xl'><p>x</p></main></body></html>";

  async function runPage(markup, setup, settings, url) {
    const quiet = new VirtualConsole();
    quiet.on("jsdomError", (err) => {
      if (!/Not implemented/.test(err.message)) console.log("PAGE ERROR:", err.message);
    });
    const page = new JSDOM(markup, {
      url: url || "https://github.com/",
      runScripts: "outside-only",
      pretendToBeVisual: true,
      virtualConsole: quiet
    });
    page.window.browser = {
      storage: {
        local: {
          get: async () => ({ settings }),
          set: async () => {}
        },
        onChanged: {
          addListener(fn) {
            page.window.__onChanged = fn;
          }
        }
      },
      runtime: {
        onMessage: {
          addListener(fn) {
            page.window.__listener = fn;
          }
        }
      }
    };
    page.window.eval(
      "(function(){" + read("defaults.js") + "\n" + read("colorcontrol.js") + "\n" + read("content.js") + "\n})()"
    );
    await sleep(200);
    return page;
  }

  const topPage = await runPage(topMarkup, null, {
    topbar: {
      hide: {
        logo: true,
        search: true,
        issues: true,
        pulls: true,
        notifications: true,
        avatar: true
      }
    }
  });
  const topDoc = topPage.window.document;
  const hidden = (selector) => {
    const el = topDoc.querySelector(selector);
    return Boolean(el) && (el.hasAttribute("data-ghc-hidden") || Boolean(el.closest("[data-ghc-hidden]")));
  };

  check("top bar logo hides", hidden("a.AppHeader-logo"));
  check("top bar search hides", hidden("button[aria-label='Search or jump to']"));
  check("top bar Issues hides", hidden("a[href='/issues']"));
  check("top bar Pull requests hides", hidden("a[href='/pulls']"));
  check("top bar bell hides", hidden("a[href='/notifications']"));
  check("top bar avatar hides", hidden("summary[aria-label='View profile and more']"));
  check("top bar Explore stays", !hidden("a[href='/explore']"));

  const barPage = await runPage(topMarkup, null, { topbar: { hide: { bar: true } } });
  const barDoc = barPage.window.document;
  const barCss = barDoc.getElementById("gh-canvas-style").textContent;
  check("whole bar hides", barDoc.querySelector("header.AppHeader").hasAttribute("data-ghc-hidden"));
  check("whole bar class is set", barDoc.documentElement.classList.contains("ghc-hide-topbar"));
  check("whole bar css is written", /html\.ghc-hide-topbar header\.AppHeader/.test(barCss));

  /* ---------- 5. banner switches reach the page ---------- */

  const bannerPage = await runPage(
    "<!doctype html><html><head></head><body><main class='container-xl'><p>x</p></main></body></html>",
    null,
    { banner: { enabled: true, height: 120 } },
    "https://github.com/someuser"
  );
  const bannerDoc = bannerPage.window.document;
  check("banner shows at start", Boolean(bannerDoc.getElementById("gh-canvas-banner")));

  bannerPage.window.__onChanged(
    { settings: { newValue: { banner: { enabled: false, height: 120 } } } },
    "local"
  );
  await sleep(240);
  check("banner hides when the switch goes off", !bannerDoc.getElementById("gh-canvas-banner"));

  bannerPage.window.__onChanged(
    { settings: { newValue: { banner: { enabled: true, height: 120 } } } },
    "local"
  );
  await sleep(240);
  check("banner returns when the switch goes on", Boolean(bannerDoc.getElementById("gh-canvas-banner")));

  bannerPage.window.__onChanged(
    { settings: { newValue: { banner: { enabled: true, height: 120, gradient: false } } } },
    "local"
  );
  await sleep(240);
  check(
    "gradient switch reaches the page",
    !/#gh-canvas-banner \{[^}]*linear-gradient/.test(
      bannerDoc.getElementById("gh-canvas-style").textContent
    )
  );

  /* ---------- 6. resize tool ---------- */

  const sizePage = await runPage(
    "<!doctype html><html><head></head><body><div id='sizeme'>x</div>" +
      "<main class='container-xl'><p>y</p></main></body></html>",
    null,
    {}
  );
  const sizeDoc = sizePage.window.document;
  const sizeTarget = sizeDoc.getElementById("sizeme");

  sizePage.window.__listener({ type: "start-size-pick" }, {}, () => {});
  check("resize picker starts", Boolean(sizeDoc.getElementById("ghc-picker-bar")));

  sizeTarget.dispatchEvent(
    new sizePage.window.MouseEvent("click", { bubbles: true, cancelable: true })
  );
  await sleep(60);

  const sizePanel = sizeDoc.getElementById("ghc-size-panel");
  check("size panel opens", Boolean(sizePanel));
  check("size panel names the element", Boolean(sizePanel) && sizePanel.textContent.includes("#sizeme"));

  if (sizePanel) {
    const widthBox = sizePanel.querySelector(".ghc-size-w");
    widthBox.value = "300";
    widthBox.dispatchEvent(new sizePage.window.Event("input", { bubbles: true }));
    check("size preview applies", sizeTarget.style.width === "300px", sizeTarget.style.width);

    sizePanel.querySelector(".ghc-cp-save").click();
    await sleep(220);

    const sizeCss = sizeDoc.getElementById("gh-canvas-style").textContent;
    check(
      "size rule is written",
      sizeCss.includes("#sizeme { width: 300px !important; max-width: none !important; }"),
      (sizeCss.match(/#sizeme[^}]*}/) || ["missing"])[0]
    );
    check("size panel closes after save", !sizeDoc.getElementById("ghc-size-panel"));
  }

  /* ---------- 7. background music ---------- */

  const musicPage = await runPage(
    "<!doctype html><html><head></head><body><main class='container-xl'><p>x</p></main></body></html>",
    null,
    { music: { enabled: true, src: "https://example.com/song.mp3", volume: 60, loop: true } },
    "https://github.com/someuser"
  );
  const musicDoc = musicPage.window.document;
  const audio = musicDoc.getElementById("gh-canvas-audio");
  check("music element is added", Boolean(audio));
  check(
    "music source is set",
    Boolean(audio) && audio.getAttribute("src") === "https://example.com/song.mp3",
    audio ? audio.getAttribute("src") : "none"
  );
  check("music volume is applied", Boolean(audio) && Math.abs(audio.volume - 0.6) < 0.01, String(audio && audio.volume));
  check("music loop is applied", Boolean(audio) && audio.loop === true);
  check("music sits on the page root", Boolean(audio) && audio.parentElement === musicDoc.documentElement);

  musicDoc.body.innerHTML = "<main class='container-xl'><p>new page</p></main>";
  check("music survives a page swap", Boolean(musicDoc.getElementById("gh-canvas-audio")));

  musicPage.window.__onChanged(
    { settings: { newValue: { music: { enabled: false, src: "https://example.com/song.mp3" } } } },
    "local"
  );
  await sleep(220);
  check("music stops when switched off", !musicDoc.getElementById("gh-canvas-audio"));

  musicPage.window.close();

  /* a blocked start must leave a button instead of failing silently */
  const blockedPage = await runPage(
    "<!doctype html><html><head></head><body><main class='container-xl'><p>x</p></main></body></html>",
    null,
    { music: { enabled: true, src: "https://example.com/song.mp3" } },
    "https://github.com/someuser"
  );
  blockedPage.window.HTMLMediaElement.prototype.play = () => Promise.reject(new Error("blocked"));
  blockedPage.window.__listener({ type: "music-play" }, {}, () => {});
  await sleep(900);

  const blockedAudio = blockedPage.window.document.getElementById("gh-canvas-audio");
  check(
    "a blocked start shows a play button",
    Boolean(blockedPage.window.document.getElementById("ghc-music-btn"))
  );
  check("a blocked start leaves the song unmuted", Boolean(blockedAudio) && blockedAudio.muted === false);
  blockedPage.window.close();

  /* ---------- 8. video wallpapers and banners ---------- */

  const videoPage = await runPage(
    "<!doctype html><html><head></head><body><main class='container-xl'><p>x</p></main></body></html>",
    null,
    {
      background: { enabled: true, image: "https://example.com/bg.mp4", blur: 6 },
      banner: { enabled: true, image: "data:video/mp4;base64,AAAA", height: 160 }
    },
    "https://github.com/someuser"
  );
  const videoDoc = videoPage.window.document;
  const wallpaper = videoDoc.getElementById("gh-canvas-video");
  const videoCss = videoDoc.getElementById("gh-canvas-style").textContent;

  check("video wallpaper is added", Boolean(wallpaper));
  check(
    "video wallpaper is an extension frame",
    Boolean(wallpaper) && wallpaper.tagName === "IFRAME" && wallpaper.className.includes("ghc-media-frame")
  );
  check(
    "video wallpaper frame loads the video page",
    Boolean(wallpaper) && String(wallpaper.getAttribute("src")).indexOf("media.html?kind=background") !== -1
  );
  check(
    "video wallpaper sits on the page root",
    Boolean(wallpaper) && wallpaper.parentElement === videoDoc.documentElement
  );
  check("video wallpaper rules are written", videoCss.includes("#gh-canvas-video"));
  check(
    "video wallpaper keeps the blur",
    /#gh-canvas-video \{[\s\S]*?filter: blur\(6px\)/.test(videoCss)
  );
  check("video wallpaper skips the image layer", !videoCss.includes("html::before"));

  const bannerMedia = videoDoc.querySelector("#gh-canvas-banner .ghc-banner-img");
  check(
    "banner plays a video",
    Boolean(bannerMedia) && bannerMedia.tagName === "IFRAME",
    bannerMedia ? bannerMedia.tagName : "none"
  );
  check(
    "banner frame loads the video page",
    Boolean(bannerMedia) && String(bannerMedia.getAttribute("src")).indexOf("media.html?kind=banner") !== -1
  );

  videoPage.window.__onChanged({ settings: { newValue: { background: { enabled: false } } } }, "local");
  await sleep(220);
  check("video wallpaper goes when the background is off", !videoDoc.getElementById("gh-canvas-video"));
  videoPage.window.close();

  /* ---------- 9. popup ---------- */

  const popupErrors = [];
  const popupConsole = new VirtualConsole();
  popupConsole.on("jsdomError", (err) => {
    if (!/Not implemented/.test(err.message)) popupErrors.push(err.message);
  });

  const popupPage = await JSDOM.fromFile(path.join(root, "popup.html"), {
    runScripts: "dangerously",
    resources: "usable",
    pretendToBeVisual: true,
    virtualConsole: popupConsole,
    beforeParse(win) {
      win.browser = {
        storage: {
          local: {
            get: async () => ({ settings: { accent: "#22cc88", enabled: false } }),
            set: async (value) => {
              win.__saved = value;
            }
          },
          sync: { get: async () => ({}) },
          onChanged: { addListener() {} }
        },
        tabs: { query: async () => [], sendMessage: async () => ({}) },
        runtime: { openOptionsPage() {} }
      };
    }
  });

  await new Promise((resolve) => popupPage.window.addEventListener("load", resolve));
  await sleep(200);

  const popupDoc = popupPage.window.document;
  const popupHex = popupDoc.querySelector("#accent .ghc-color-hex");
  check("popup draws the colour control", Boolean(popupHex));
  check("popup shows the saved accent", popupHex && popupHex.value === "#22cc88", popupHex && popupHex.value);
  check("popup shows the master switch off", popupDoc.getElementById("enabled").checked === false);

  const enabledBox = popupDoc.getElementById("enabled");
  enabledBox.checked = true;
  enabledBox.dispatchEvent(new popupPage.window.Event("change", { bubbles: true }));
  await sleep(50);
  check("popup switch saves", Boolean(popupPage.window.__saved) && popupPage.window.__saved.settings.enabled === true);

  popupHex.value = "#abcdef";
  popupHex.dispatchEvent(new popupPage.window.Event("change", { bubbles: true }));
  await sleep(500);
  check(
    "popup colour saves",
    Boolean(popupPage.window.__saved) && popupPage.window.__saved.settings.accent === "#abcdef",
    popupPage.window.__saved && popupPage.window.__saved.settings.accent
  );
  check("no script errors in the popup", popupErrors.length === 0, popupErrors.join(" | "));

  console.log(failures ? "\nDOM TEST FAILED (" + failures + ")" : "\nDOM TEST PASSED");
  process.exit(failures ? 1 : 0);
})();
