(() => {
  "use strict";

  /* Paths that belong to GitHub itself, not to a user profile. */
  const SITE = new Set([
    "settings", "notifications", "explore", "pulls", "issues", "marketplace",
    "sponsors", "new", "codespaces", "search", "topics", "trending",
    "collections", "events", "orgs", "users", "login", "logout", "signup",
    "join", "about", "pricing", "features", "enterprise", "apps", "dashboard",
    "account", "organizations", "contact", "security", "readme", "nonprofit",
    "customer-stories", "team", "mobile", "education", "resources",
    "solutions", "case-studies", "support", "api", "graphql", "status",
    "sitemap", "site", "premium-support", "git-guides", "stars", "watching",
    "followers", "following", "projects", "repositories", "packages", "wiki"
  ]);

  let S = ghcMerge(GHC_DEFAULTS, {});
  let styleEl = null;
  const tracked = new Set();
  let framePending = false;
  let bannerSig = "";
  let settingsRev = 0;
  let cssDirty = true;
  let picking = false;
  let pickCleanup = null;

  const COLOR_PROPS = new Set([
    "color",
    "background-color",
    "border-color",
    "border",
    "fill",
    "stroke",
    "outline-color"
  ]);

  /* ---------------- helpers ---------------- */

  const norm = (text) => String(text || "").replace(/\s+/g, " ").trim().toLowerCase();
  const isYear = (text) => /^(19|20)\d{2}$/.test(norm(text));
  const cssUrl = (url) => String(url || "").replace(/["\\\n\r]/g, "");

  function pageKind() {
    const parts = location.pathname.split("/").filter(Boolean);
    if (!parts.length) return "other";
    if (SITE.has(parts[0].toLowerCase())) return "other";
    return parts.length === 1 ? "profile" : "repo";
  }

  function headerEl() {
    return (
      document.querySelector("header.AppHeader") ||
      document.getElementById("AppHeader") ||
      document.querySelector("header[role='banner']") ||
      document.querySelector(".Header") ||
      document.querySelector("header")
    );
  }

  function closestItem(el) {
    if (!el || el.nodeType !== 1) return null;
    return el.closest("li") || el.closest("details") || el;
  }

  function hide(el) {
    if (!el || el.nodeType !== 1) return;
    if (el.id === "gh-canvas-banner" || el.closest("#ghc-picker-bar")) return;
    el.setAttribute("data-ghc-hidden", "");
    tracked.add(el);
  }

  function restoreTracked() {
    for (const el of tracked) {
      if (el.isConnected) el.removeAttribute("data-ghc-hidden");
    }
    tracked.clear();
  }

  function findIn(scope, selectors) {
    for (const sel of selectors) {
      try {
        const el = scope.querySelector(sel);
        if (el) return el;
      } catch (err) {
        /* bad selector from a stored value: skip */
      }
    }
    return null;
  }

  function findByAria(scope, prefixes) {
    const list = scope.querySelectorAll("[aria-label]");
    for (const el of list) {
      const label = norm(el.getAttribute("aria-label"));
      if (prefixes.some((p) => label.startsWith(p) || label === p)) return closestItem(el);
    }
    return null;
  }

  function findByText(scope, text) {
    const want = norm(text);
    for (const el of scope.querySelectorAll("a, button, summary")) {
      if (norm(el.textContent) === want) return closestItem(el);
    }
    return null;
  }

  function findByHeading(labels) {
    const found = [];
    const wants = labels.map(norm);
    for (const h of document.querySelectorAll("main h2, main h3, main h4")) {
      const text = norm(h.textContent);
      if (!wants.some((w) => text === w || text.startsWith(w))) continue;
      const block =
        h.closest("section, article, .BorderGrid-row, .js-yearly-contributions, li, .mb-4") ||
        h.parentElement;
      if (block) found.push(block);
    }
    return found;
  }

  /* ---------------- CSS ---------------- */

  /* Only look at the start and the end: a video file can be very long,
     and reading all of it on every render is slow. */
  function isVideoSource(src) {
    const text = String(src || "");
    if (text.startsWith("data:video/")) return true;
    return /\.(mp4|webm|ogv|m4v)([?#]|$)/.test(text.slice(-40).toLowerCase());
  }

  /* The banner image is a real <img>, so it can be placed and zoomed freely. */
  function bannerImageCss(b) {
    const clamp = (value, fallback, min, max) => {
      const number = Number(value);
      if (!Number.isFinite(number)) return fallback;
      return Math.min(max, Math.max(min, number));
    };

    const fit = ["cover", "contain", "stretch", "custom"].includes(b.fit) ? b.fit : "cover";
    const x = clamp(b.offsetX, 50, 0, 100);
    const y = clamp(b.offsetY, 50, 0, 100);
    const scale = clamp(b.scale, 100, 25, 400);

    const lines = [
      "#gh-canvas-banner .ghc-banner-img {",
      "  position: absolute;",
      "  z-index: 0;",
      "  max-width: none;",
      "  pointer-events: none;",
      "  border: 0;",
      b.blur ? "  filter: blur(" + Number(b.blur) + "px);" : ""
    ];

    if (fit === "custom") {
      lines.push(
        "  left: " + x + "%;",
        "  top: " + y + "%;",
        "  width: " + scale + "%;",
        "  height: auto;",
        "  transform: translate(-" + x + "%, -" + y + "%);",
        "  object-fit: fill;"
      );
    } else {
      lines.push(
        "  inset: 0;",
        "  width: 100%;",
        "  height: 100%;",
        "  object-fit: " + (fit === "stretch" ? "fill" : fit) + ";",
        "  object-position: " + x + "% " + y + "%;"
      );
    }

    lines.push("}");
    return lines.filter(Boolean).join("\n");
  }

  function buildCss() {
    const a = S.accent;
    const r = Number(S.radius) || 0;
    const out = [];

    out.push(
      [
        ":root {",
        "  --ghc-accent: " + a + ";",
        "  --color-accent-fg: " + a + " !important;",
        "  --color-accent-emphasis: " + a + " !important;",
        "  --color-accent-muted: color-mix(in srgb, " + a + " 45%, transparent) !important;",
        "  --color-accent-subtle: color-mix(in srgb, " + a + " 16%, transparent) !important;",
        "  --color-fg-accent: " + a + " !important;",
        "  --color-btn-primary-bg: " + a + " !important;",
        "  --color-btn-primary-border: color-mix(in srgb, " + a + " 85%, #000) !important;",
        "  --color-btn-primary-hover-bg: color-mix(in srgb, " + a + " 85%, #000) !important;",
        "  --color-btn-primary-hover-border: color-mix(in srgb, " + a + " 80%, #000) !important;",
        "  --color-btn-primary-selected-bg: color-mix(in srgb, " + a + " 75%, #000) !important;",
        "  --color-primer-border-active: " + a + " !important;",
        "  --color-selection: color-mix(in srgb, " + a + " 30%, transparent) !important;",
        "  --focus-outlineColor: " + a + " !important;",
        "  --color-focus-outline: " + a + " !important;",
        "  /* the token names that current GitHub uses */",
        "  --fgColor-accent: " + a + " !important;",
        "  --bgColor-accent-emphasis: " + a + " !important;",
        "  --bgColor-accent-muted: color-mix(in srgb, " + a + " 42%, transparent) !important;",
        "  --bgColor-accent-subtle: color-mix(in srgb, " + a + " 14%, transparent) !important;",
        "  --borderColor-accent-emphasis: " + a + " !important;",
        "  --borderColor-accent-muted: color-mix(in srgb, " + a + " 55%, transparent) !important;",
        "  --button-primary-bgColor-rest: " + a + " !important;",
        "  --button-primary-bgColor-hover: color-mix(in srgb, " + a + " 85%, #000) !important;",
        "  --button-primary-bgColor-active: color-mix(in srgb, " + a + " 75%, #000) !important;",
        "  --button-primary-borderColor-rest: color-mix(in srgb, " + a + " 85%, #000) !important;",
        "  --button-primary-borderColor-hover: color-mix(in srgb, " + a + " 80%, #000) !important;",
        "  --button-primary-borderColor-active: color-mix(in srgb, " + a + " 75%, #000) !important;",
        "  --control-checked-bgColor-rest: " + a + " !important;",
        "  --control-checked-bgColor-hover: color-mix(in srgb, " + a + " 88%, #000) !important;",
        "  --control-checked-bgColor-active: color-mix(in srgb, " + a + " 80%, #000) !important;",
        "  --control-checked-borderColor-rest: " + a + " !important;",
        "  --borderRadius-small: " + Math.max(0, r - 2) + "px !important;",
        "  --borderRadius-medium: " + r + "px !important;",
        "  --borderRadius-large: " + (r + 2) + "px !important;",
        "}",
        "::selection { background: color-mix(in srgb, " + a + " 35%, transparent) !important; }",
        ".markdown-body a { color: " + a + " !important; }",
        "[data-ghc-hidden] { display: none !important; }"
      ].join("\n")
    );

    if (S.font) {
      out.push(
        "body, .markdown-body, button, input, select, textarea, .Header, header {" +
          " font-family: " + String(S.font).replace(/[;{}"]/g, "") + ", -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif !important; }"
      );
    }

    if (S.hideFooter) out.push("footer, .footer { display: none !important; }");
    if (S.hideScrollbars) {
      out.push("* { scrollbar-width: none !important; } *::-webkit-scrollbar { display: none !important; }");
    }
    if (S.compact) {
      out.push(
        ".Box-body, .BorderGrid-cell, .Layout-sidebar .BorderGrid-cell { padding: 10px 12px !important; }" +
          " .js-pinned-items-reorder-container .p-3 { padding: 10px !important; }"
      );
    }

    /* page background: one fixed layer above the page colour, so the image shows */
    if (S.background.enabled) {
      const bg = S.background;
      const overlay = Number(bg.overlay) || 0;

      out.push(
        "html { background-color: " + bg.color + " !important; }" +
          " body { background-color: transparent !important; }" +
          " .application-main, main, .container-xl, .container-lg { background-color: transparent !important; }"
      );

      /* GitHub's own panel colours would sit on top of the background.
         Clear the fill only: borders and shadows stay as they are. */
      if (bg.clearSurfaces) {
        out.push(
          [
            ":root {",
            "  --bgColor-muted: transparent !important;",
            "  --bgColor-inset: transparent !important;",
            "}",
            "html.ghc-bg :is(",
            "  header.AppHeader, .AppHeader-globalBar, .AppHeader-context,",
            "  .UnderlineNav, .UnderlineNav-body, .js-selected-navigation-item,",
            "  .Box, .Box-header, .Box-body, .Box-footer, .Box-row,",
            "  .Box-row--gray, .Box-row--hover-gray, .BorderGrid-cell,",
            "  .TimelineItem, .TimelineItem-body, .discussion-sidebar-item,",
            "  .markdown-body table, .markdown-body thead, .markdown-body tbody,",
            "  .markdown-body tr, .markdown-body th, .markdown-body td,",
            "  .file-header, .repository-content, .js-repo-pjax-container,",
            "  .pagehead, .gh-header, .subnav, .blankslate,",
            "  .Layout-main, .Layout-sidebar, .react-directory-row,",
            "  .js-navigation-item, .table-list, .table-list-item",
            ") { background-color: transparent !important; }"
          ].join("\n")
        );
      }

      if (bg.image && isVideoSource(bg.image)) {
        /* a video wallpaper is a real <video> layer behind the page */
        out.push(
          [
            "#gh-canvas-video {",
            "  position: fixed;",
            "  inset: -40px;",
            "  width: calc(100% + 80px);",
            "  height: calc(100% + 80px);",
            "  z-index: -1;",
            "  object-fit: cover;",
            "  pointer-events: none;",
            "  border: 0;",
            "  background: transparent;",
            bg.blur ? "  filter: blur(" + Number(bg.blur) + "px);" : "",
            "}"
          ].join("\n")
        );
      } else if (bg.image) {
        out.push(
          [
            "html::before {",
            '  content: "";',
            "  position: fixed;",
            "  inset: -40px;",
            "  z-index: -1;",
            "  pointer-events: none;",
            '  background-image: url("' + cssUrl(bg.image) + '");',
            "  background-size: cover;",
            "  background-position: center;",
            "  background-repeat: no-repeat;",
            bg.blur ? "  filter: blur(" + Number(bg.blur) + "px);" : "",
            "}"
          ].join("\n")
        );
      }

      if (overlay > 0) {
        out.push(
          "html::after { content: \"\"; position: fixed; inset: 0; z-index: -1; pointer-events: none;" +
            " background: rgba(0,0,0," + overlay + "); }"
        );
      }
    }

    /* banner */
    if (S.banner.enabled) {
      const b = S.banner;
      const hasImage = Boolean(b.image);
      const showGradient = b.gradient !== false;
      out.push(
        [
          "#gh-canvas-banner {",
          "  position: relative;",
          "  height: " + Number(b.height) + "px;",
          "  margin: 24px 0 0;",
          "  max-width: 100%;",
          "  border-radius: 12px;",
          "  overflow: hidden;",
          "  isolation: isolate;",
          showGradient
            ? "  background-image: linear-gradient(115deg, " + b.from + ", " + b.to + ", " + b.from + ");"
            : "  background-image: none;",
          showGradient ? "  background-size: 220% 220%;" : "  background-color: #000;",
          showGradient
            ? "  box-shadow: inset 0 0 0 1px rgba(255,255,255,0.08), 0 18px 48px -24px " + b.to + ";"
            : "  box-shadow: inset 0 0 0 1px rgba(255,255,255,0.08);",
          hasImage || !showGradient
            ? "  animation: none;"
            : "  animation: gh-canvas-drift 18s ease-in-out infinite;",
          "}",
          hasImage ? bannerImageCss(b) : "",
          "#gh-canvas-banner::after { content: \"\"; position: absolute; inset: 0; z-index: 1;" +
            " background: rgba(0,0,0," + Number(b.overlay) + "); }",
          "#gh-canvas-banner .ghc-caption { position: absolute; z-index: 2; left: 22px; bottom: 16px;" +
            " margin: 0; font-weight: 600; line-height: 1.25; letter-spacing: -0.01em;" +
            " color: " + b.captionColor + "; font-size: " + Number(b.captionSize) + "px;" +
            " text-shadow: 0 1px 16px rgba(0,0,0,0.5); }",
          "@keyframes gh-canvas-drift { 0%, 100% { background-position: 0% 50%; } 50% { background-position: 100% 50%; } }",
          "@media (prefers-reduced-motion: reduce) { #gh-canvas-banner { animation: none !important; } }"
        ].join("\n")
      );
    }

    /* profile */
    if (S.profile.avatarShape === "rounded") {
      out.push(".avatar-user, img.avatar { border-radius: 22% !important; }");
    } else if (S.profile.avatarShape === "square") {
      out.push(".avatar-user, img.avatar { border-radius: 0 !important; }");
    }
    if (S.profile.avatarRing) {
      out.push(
        "html.ghc-profile .avatar-user { box-shadow: 0 0 0 3px " +
          "color-mix(in srgb, " + a + " 65%, transparent), 0 0 28px color-mix(in srgb, " + a + " 45%, transparent) !important; }"
      );
    }
    if (S.profile.hide.graph) {
      out.push("html.ghc-profile .js-yearly-contributions, html.ghc-profile .ContributionCalendar { display: none !important; }");
    }
    if (S.profile.hide.years) {
      out.push(
        "html.ghc-hide-years .js-yearly-contributions .js-year-link," +
          " html.ghc-hide-years .js-yearly-contributions .js-year-link-checkbox," +
          " html.ghc-hide-years .js-yearly-contributions .js-year-link-selector," +
          " html.ghc-hide-years .js-yearly-contributions [data-year]" +
          " { display: none !important; }"
      );
    }
    if (S.profile.hide.readme) {
      out.push(
        "html.ghc-profile [class*='profile-readme'], html.ghc-profile .js-profile-readme-card," +
          " html.ghc-profile article.markdown-body.entry-content { display: none !important; }"
      );
    }
    if (S.profile.sidebarSide !== "right") {
      out.push(
        "html.ghc-profile .Layout-sidebar, html.ghc-profile .Layout--sidebarPosition-end .Layout-sidebar {" +
          (S.profile.sidebarSide === "hidden" ? " display: none !important; }" : " order: -1; }")
      );
      out.push(
        "html.ghc-profile .Layout--sidebarPosition-end { display: flex !important; flex-wrap: wrap !important; gap: 24px; }" +
          " html.ghc-profile .Layout-main { flex: 1 1 0; min-width: 0; }" +
          " html.ghc-profile .Layout-sidebar { flex: 0 0 296px; }"
      );
    }

    /* repo */
    if (S.repo.fullWidth) {
      out.push(".container-xl, .container-lg, .container-md { max-width: 100% !important; }");
    }

    if (S.topbar.hide.bar) {
      out.push(
        "html.ghc-hide-topbar header.AppHeader, html.ghc-hide-topbar #AppHeader," +
          " html.ghc-hide-topbar header[role='banner'], html.ghc-hide-topbar .Header" +
          " { display: none !important; }"
      );
    }
    if (S.repo.sidebarSide === "hidden") {
      out.push("html.ghc-repo .Layout-sidebar { display: none !important; }");
      out.push("html.ghc-repo .Layout { display: block !important; }");
    } else if (S.repo.sidebarSide === "left") {
      out.push(
        "html.ghc-repo .Layout { display: flex !important; flex-flow: row wrap !important; gap: 24px; }" +
          " html.ghc-repo .Layout-main { flex: 1 1 0; min-width: 0; }" +
          " html.ghc-repo .Layout-sidebar { order: -1; flex: 0 0 296px; }"
      );
    }

    if (S.sizeRules && S.sizeRules.length) out.push(sizeRulesCss());

    if (S.colorRules && S.colorRules.length) out.push(colorRulesCss());

    if (S.hiddenSelectors.length) {
      out.push(S.hiddenSelectors.map((sel) => sel + " { display: none !important; }").join("\n"));
    }

    if (S.css) out.push(S.css);

    return out.filter(Boolean).join("\n");
  }

  function applyStyles() {
    if (!S.enabled) {
      if (styleEl) {
        styleEl.remove();
        styleEl = null;
      }
      cssDirty = true;
      return;
    }

    /* The CSS can hold a large image, so build it only when settings change. */
    if (!cssDirty && styleEl && styleEl.isConnected) return;

    if (!styleEl || !styleEl.isConnected) {
      styleEl = document.createElement("style");
      styleEl.id = "gh-canvas-style";
      (document.head || document.documentElement).appendChild(styleEl);
    }

    styleEl.textContent = buildCss();
    cssDirty = false;
  }

  /* ---------------- hiding rules that need the DOM ---------------- */

  function topbarItem(el) {
    if (!el) return null;
    /* only a small named wrapper; never a whole group of links */
    return (
      el.closest(
        ".AppHeader-item, .AppHeader-globalBar-item, li, details, [role='listitem']"
      ) || el
    );
  }

  function itemLabel(el) {
    return norm(
      (el.getAttribute("aria-label") || "") +
        " " +
        (el.textContent || "") +
        " " +
        (el.getAttribute("href") || "") +
        " " +
        (el.getAttribute("data-target") || "")
    );
  }

  function matchTopbarItem(items, patterns) {
    for (const el of items) {
      const label = itemLabel(el);
      if (!label) continue;
      if (patterns.some((pattern) => label.includes(pattern))) return el;
    }
    return null;
  }

  function applyTopbar() {
    const header = headerEl();
    if (!header) return;
    const h = S.topbar.hide;

    const items = [...header.querySelectorAll("a, button, summary, [role='button']")];

    if (h.bar) {
      hide(header);
      return;
    }

    const pick = (patterns, selectors) => {
      const found = selectors ? findIn(header, selectors) : null;
      return found || matchTopbarItem(items, patterns);
    };

    if (h.logo) {
      hide(topbarItem(pick(["appheader-logo", "home"], ["a.AppHeader-logo", ".AppHeader-logo", "a[href='/']"])));
    }
    if (h.search) {
      hide(
        topbarItem(
          pick(
            ["search or jump", "search"],
            [
              "[role='search']",
              "#searchform",
              "[data-target*='qbsearch']",
              ".AppHeader-search",
              "button[aria-label*='search' i]"
            ]
          )
        )
      );
    }
    if (h.create) {
      hide(
        topbarItem(
          pick(
            ["create new", "new repository", "create"],
            ["[data-target*='create-menu']", "details#global-create-menu", "[aria-label*='create' i]"]
          )
        )
      );
    }
    if (h.notifications) {
      hide(
        topbarItem(
          pick(
            ["notifications", "/notifications", "unread"],
            ["a[href*='/notifications']", "#notification-indicator"]
          )
        )
      );
    }
    if (h.issues) hide(topbarItem(pick(["issues", "/issues"], ["a[href$='/issues']"])));
    if (h.pulls) hide(topbarItem(pick(["pull requests", "/pulls"], ["a[href$='/pulls']"])));
    if (h.explore) hide(topbarItem(pick(["explore", "/explore"], [])));
    if (h.marketplace) hide(topbarItem(pick(["marketplace", "/marketplace"], [])));
    if (h.sponsors) hide(topbarItem(pick(["sponsors", "/sponsors"], [])));
    if (h.copilot) hide(topbarItem(pick(["copilot", "/copilot"], [])));
    if (h.codespaces) hide(topbarItem(pick(["codespaces", "/codespaces"], [])));
    if (h.avatar) {
      hide(
        topbarItem(
          pick(
            ["view profile", "profile and more", "your account", "account menu"],
            ["[data-target='header.user-menu']", "summary[aria-label*='profile' i]", ".AppHeader-user"]
          )
        )
      );
    }
  }

  function applyRepo() {
    const h = S.repo.hide;

    /* repository tabs */
    const tabMap = {
      tabsActions: "actions",
      tabsProjects: "projects",
      tabsWiki: "wiki",
      tabsSecurity: "security",
      tabsInsights: "insights",
      tabsDiscussions: "discussions"
    };
    const tabs = [...document.querySelectorAll(".UnderlineNav-item, .UnderlineNav-body a")];
    for (const [key, label] of Object.entries(tabMap)) {
      if (!h[key]) continue;
      for (const tab of tabs) {
        if (norm(tab.textContent) === label) hide(tab.closest("li") || tab);
      }
    }

    /* star / fork / watch / sponsor */
    const headerBox =
      document.querySelector("#repository-container-header") ||
      document.querySelector("#repo-title-component") ||
      document.querySelector("#repository-container-header .pagehead-actions");
    if (headerBox) {
      if (h.star) hide(findByAria(headerBox, ["star this repository", "unstar this repository"]));
      if (h.fork) hide(findByAria(headerBox, ["fork your own copy"]));
      if (h.watch) hide(findByAria(headerBox, ["watch this repository", "unwatch this repository", "notifications settings"]));
      if (h.sponsor) {
        hide(findByAria(headerBox, ["sponsor"]));
        for (const link of headerBox.querySelectorAll("a[href*='/sponsors']")) hide(closestItem(link));
      }
    }

    /* sidebar rows, matched by their heading text */
    const rowMap = {
      about: "about",
      releases: "releases",
      packages: "packages",
      contributors: "contributors",
      languages: "languages",
      topics: "topics",
      deployments: "deployments",
      usedby: "used by"
    };
    const rows = [...document.querySelectorAll(".BorderGrid-row")];
    for (const [key, label] of Object.entries(rowMap)) {
      if (!h[key]) continue;
      for (const row of rows) {
        const heading = row.querySelector("h2, h3, summary");
        const text = norm(heading && heading.textContent);
        if (text && (text === label || text.startsWith(label))) hide(row);
      }
    }
  }

  function applyProfile() {
    const h = S.profile.hide;

    const blocks = [];
    if (h.activity) blocks.push("contribution activity");
    if (h.achievements) blocks.push("achievements");
    if (h.orgs) blocks.push("organizations");
    if (h.highlights) blocks.push("highlights");
    if (h.sponsors) blocks.push("sponsors");
    if (h.pinned) blocks.push("pinned");
    for (const block of findByHeading(blocks)) hide(block);

    /* the year buttons beside the graph, for example 2026 and 2025 */
    if (h.years) {
      const scope =
        document.querySelector(".js-yearly-contributions") || document.querySelector("main");
      if (scope) {
        for (const node of scope.querySelectorAll(
          "a, button, label, summary, [role='radio'], input[type='radio']"
        )) {
          if (node.tagName === "INPUT") {
            const text = node.id
              ? norm(
                  (scope.querySelector('label[for="' + CSS.escape(node.id) + '"]') || {}).textContent
                )
              : "";
            if (!isYear(text)) continue;
            hide(node);
            hide(scope.querySelector('label[for="' + CSS.escape(node.id) + '"]'));
            continue;
          }
          if (isYear(node.textContent)) hide(node.closest("li") || node);
        }
      }
    }

    if (h.followers) {
      for (const label of ["followers", "following"]) {
        for (const heading of document.querySelectorAll("main a[href$='?tab=followers'], main a[href$='?tab=following']")) {
          if (norm(heading.textContent).includes(label)) hide(closestItem(heading));
        }
      }
    }

    const header = document.querySelector("main .js-profile-editable-replace, main");
    if (!header) return;
    if (h.follow) hide(findByText(header, "follow"));
    if (h.edit) {
      hide(findByText(header, "edit profile"));
      for (const btn of header.querySelectorAll("a[href$='/settings/profile'], a[href*='settings/profile']")) {
        hide(closestItem(btn));
      }
    }
  }

  let hideSig = "";
  let hideLast = 0;

  function anyOn(obj) {
    if (!obj) return false;
    for (const key in obj) if (obj[key]) return true;
    return false;
  }

  /* With no hiding switches on, skip the slow text search. */
  function hideWanted() {
    if (!S.enabled) return false;
    return (
      anyOn(S.topbar && S.topbar.hide) ||
      anyOn(S.profile && S.profile.hide) ||
      anyOn(S.repo && S.repo.hide)
    );
  }

  /* Hiding uses text matching, which is slow. Run it when a setting or the
     page changes, and now and then for content that loads later. */
  function applyHiding() {
    const sig = settingsRev + "|" + Boolean(S.enabled) + "|" + location.href;
    const now = performance.now();
    if (sig === hideSig && now - hideLast < 1500) return;
    hideSig = sig;
    hideLast = now;

    restoreTracked();
    if (!hideWanted()) return;
    applyTopbar();
    const kind = pageKind();
    if (kind === "repo") applyRepo();
    if (kind === "profile") applyProfile();
  }

  /* ---------------- banner element ---------------- */

  function bannerSignature() {
    return settingsRev + "|" + pageKind();
  }

  /* Chrome blocks a video file inside the GitHub page: GitHub's security
     policy lets no video through. A small extension page plays the video,
     and the GitHub page shows that page in a frame. */
  function mediaFrame(kind) {
    const path = "media.html?kind=" + kind;
    const frame = document.createElement("iframe");
    frame.className = "ghc-media-frame";
    frame.src = browser.runtime.getURL ? browser.runtime.getURL(path) : path;
    frame.setAttribute("aria-hidden", "true");
    frame.setAttribute("tabindex", "-1");
    frame.setAttribute("scrolling", "no");
    frame.setAttribute("frameborder", "0");
    return frame;
  }

  function makeBannerVideo() {
    const frame = mediaFrame("banner");
    frame.className = "ghc-banner-img ghc-media-frame";
    return frame;
  }

  /* The wallpaper video lives on <html>, so a page swap keeps it running. */
  let bgVideoRev = -1;
  let bgVideoWant = "";
  let bgVideoAppliedRev = -1;

  function ensureBackgroundVideo() {
    /* Reading a big data URL on every render is slow, so only look
       at the settings when they changed. */
    if (bgVideoRev !== settingsRev) {
      bgVideoRev = settingsRev;
      const bg = S.background;
      bgVideoWant =
        S.enabled && bg.enabled && bg.image && isVideoSource(bg.image) ? bg.image : "";
    }

    const existing = document.getElementById("gh-canvas-video");

    if (!bgVideoWant) {
      if (existing) existing.remove();
      bgVideoAppliedRev = -1;
      return;
    }

    if (existing) return;

    bgVideoAppliedRev = settingsRev;
    const frame = mediaFrame("background");
    frame.id = "gh-canvas-video";
    document.documentElement.appendChild(frame);
  }

  function ensureBanner() {
    const kind = pageKind();
    const show =
      S.enabled &&
      S.banner.enabled &&
      (kind === "profile" || (kind === "repo" && S.banner.showOnRepos));

    const existing = document.getElementById("gh-canvas-banner");
    const sig = bannerSignature();

    if (!show) {
      if (existing) existing.remove();
      bannerSig = "";
      return;
    }

    if (existing && sig === bannerSig && document.contains(existing)) return;
    if (existing) existing.remove();

    const host =
      document.querySelector("main .container-xl") || document.querySelector("main");
    if (!host) return;

    const el = document.createElement("div");
    el.id = "gh-canvas-banner";

    if (S.banner.image && isVideoSource(S.banner.image)) {
      el.appendChild(makeBannerVideo(S.banner.image));
    } else if (S.banner.image) {
      const img = document.createElement("img");
      img.className = "ghc-banner-img";
      img.alt = "";
      img.decoding = "async";
      img.src = S.banner.image;
      el.appendChild(img);
    }

    if (S.banner.caption) {
      const caption = document.createElement("p");
      caption.className = "ghc-caption";
      caption.textContent = S.banner.caption;
      el.appendChild(caption);
    } else {
      el.setAttribute("aria-hidden", "true");
    }

    host.prepend(el);
    bannerSig = sig;
  }

  /* ---------------- render ---------------- */

  function render() {
    if (framePending) return;
    framePending = true;
    requestAnimationFrame(() => {
      framePending = false;
      const root = document.documentElement;
      root.classList.toggle("ghc-enabled", Boolean(S.enabled));
      root.classList.toggle("ghc-profile", pageKind() === "profile");
      root.classList.toggle("ghc-repo", pageKind() === "repo");
      root.classList.toggle(
        "ghc-bg",
        Boolean(S.enabled && S.background.enabled && S.background.clearSurfaces)
      );
      root.classList.toggle(
        "ghc-hide-years",
        Boolean(S.enabled && S.profile && S.profile.hide && S.profile.hide.years)
      );
      root.classList.toggle(
        "ghc-hide-topbar",
        Boolean(S.enabled && S.topbar && S.topbar.hide && S.topbar.hide.bar)
      );
      applyStyles();
      applyHiding();
      ensureBanner();
      ensureBackgroundVideo();
    });
  }

  /* GitHub changes its page many times a second. Do the work at most
     about eight times a second, and skip our own elements. */
  let renderTimer = null;
  let renderLast = 0;

  function scheduleRender() {
    if (renderTimer) return;
    const wait = Math.max(0, 120 - (performance.now() - renderLast));
    renderTimer = setTimeout(() => {
      renderTimer = null;
      renderLast = performance.now();
      render();
    }, wait);
  }

  function oursChanged(node) {
    if (!node) return true;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || el === styleEl) return true;
    return Boolean(
      el.closest(
        "#gh-canvas-banner, #ghc-picker-bar, .ghc-panel, #ghc-music-btn, #gh-canvas-audio, #gh-canvas-video"
      )
    );
  }

  /* ---------------- element picker ---------------- */

  function cssPath(node) {
    if (node.id && /^[A-Za-z][\w-]*$/.test(node.id)) return "#" + node.id;
    const parts = [];
    let el = node;
    while (el && el.nodeType === 1 && parts.length < 7) {
      let part = el.tagName.toLowerCase();
      const classes = [...el.classList]
        .filter((c) => /^[A-Za-z][\w-]*$/.test(c) && !/\d{4,}/.test(c))
        .slice(0, 2);
      if (classes.length) part += "." + classes.map((c) => CSS.escape(c)).join(".");
      const parent = el.parentElement;
      if (parent) {
        const same = [...parent.children].filter((c) => c.tagName === el.tagName);
        if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(el) + 1) + ")";
      }
      parts.unshift(part);
      const candidate = parts.join(" > ");
      try {
        if (document.querySelectorAll(candidate).length === 1) return candidate;
      } catch (err) {
        /* keep walking up */
      }
      el = parent;
    }
    return parts.join(" > ");
  }

  function pickerBar(text) {
    let bar = document.getElementById("ghc-picker-bar");
    if (!bar) return null;
    bar.querySelector(".ghc-pick-text").textContent = text;
    return bar;
  }

  function stopPick() {
    if (!picking) return;
    picking = false;
    if (pickCleanup) pickCleanup();
    pickCleanup = null;
  }

  function startPick(mode) {
    if (picking) return;
    picking = true;

    const style = document.createElement("style");
    style.id = "ghc-pick-style";
    style.textContent =
      ".ghc-pick-hover { outline: 2px dashed #d2d2da !important; outline-offset: -2px !important;" +
      " background: rgba(210,210,218,0.14) !important; cursor: crosshair !important; }";
    document.documentElement.appendChild(style);

    const bar = document.createElement("div");
    bar.id = "ghc-picker-bar";
    bar.innerHTML =
      '<span class="ghc-pick-text">' +
      (mode === "color"
        ? "Click an element to colour it. Press Esc to stop."
        : mode === "size"
          ? "Click an element to resize it. Press Esc to stop."
          : "Click an element to hide it. Press Esc to stop.") +
      "</span>" +
      '<button type="button" id="ghc-pick-done">Done</button>';
    document.body.appendChild(bar);

    let hovered = null;

    const onMove = (e) => {
      if (!bar.contains(e.target)) {
        if (hovered) hovered.classList.remove("ghc-pick-hover");
        hovered = e.target;
        hovered.classList.add("ghc-pick-hover");
      }
    };

    const onClick = (e) => {
      if (bar.contains(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      const target = e.target;
      const selector = cssPath(target);
      target.classList.remove("ghc-pick-hover");

      if (mode === "color") {
        stopPick();
        openColorPanel(target);
        return;
      }

      if (mode === "size") {
        stopPick();
        openSizePanel(target);
        return;
      }

      addHidden(selector);
      pickerBar("Hidden: " + selector + " — click another element, or press Esc.");
    };

    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        stopPick();
      }
    };

    const done = bar.querySelector("#ghc-pick-done");
    done.addEventListener("click", stopPick);

    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);

    pickCleanup = () => {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey, true);
      if (hovered) hovered.classList.remove("ghc-pick-hover");
      bar.remove();
      style.remove();
    };
  }

  function touchSettings() {
    settingsRev++;
    cssDirty = true;
  }

  async function addHidden(selector) {
    S = ghcMerge(S, { hiddenSelectors: [...S.hiddenSelectors || [], selector] });
    touchSettings();
    await browser.storage.local.set({ settings: S });
    render();
  }

  function colorRulesCss() {
    const out = [];
    for (const rule of S.colorRules || []) {
      if (!rule || !rule.selector || !rule.color) continue;
      const color = ghcNormalizeHex(rule.color);
      if (!color) continue;
      const property = COLOR_PROPS.has(rule.property) ? rule.property : "color";
      const selector = String(rule.selector).replace(/[{}<>]/g, "").trim();
      if (!selector) continue;
      out.push(selector + " { " + property + ": " + color + " !important; }");
    }
    return out.join("\n");
  }

  async function addColorRule(rule) {
    const rules = (S.colorRules || []).filter(
      (item) => !(item.selector === rule.selector && item.property === rule.property)
    );
    rules.push(rule);
    S = ghcMerge(S, { colorRules: rules });
    touchSettings();
    await browser.storage.local.set({ settings: S });
    render();
  }

  function openColorPanel(target) {
    const old = document.getElementById("ghc-color-panel");
    if (old) old.remove();

    const selector = cssPath(target);
    const originalStyle = target.getAttribute("style");

    const panel = document.createElement("div");
    panel.id = "ghc-color-panel";
    panel.className = "ghc-panel";
    panel.innerHTML =
      '<div class="ghc-cp-head"><strong>Colour this element</strong>' +
      '<button type="button" class="ghc-cp-close" aria-label="Close">×</button></div>' +
      '<code class="ghc-cp-selector"></code>' +
      '<label class="ghc-cp-row">What to colour' +
      '<select class="ghc-cp-prop">' +
      '<option value="color">Text</option>' +
      '<option value="background-color">Background</option>' +
      '<option value="border-color">Border</option>' +
      "</select></label>" +
      '<div class="ghc-cp-actions">' +
      '<button type="button" class="ghc-cp-save">Save colour</button>' +
      '<button type="button" class="ghc-cp-cancel">Cancel</button>' +
      "</div>";

    panel.querySelector(".ghc-cp-selector").textContent = selector;
    document.body.appendChild(panel);

    const propSelect = panel.querySelector(".ghc-cp-prop");
    const actions = panel.querySelector(".ghc-cp-actions");
    let previewProp = propSelect.value;
    let currentHex = ghcNormalizeHex(S.accent) || "#b7b7c0";

    const control = ghcColorControl(
      currentHex,
      (hex) => {
        currentHex = hex;
        target.style.setProperty(previewProp, hex, "important");
      },
      { inline: true }
    );

    panel.insertBefore(control.el, actions);
    target.style.setProperty(previewProp, currentHex, "important");

    const restore = () => {
      if (originalStyle === null) target.removeAttribute("style");
      else target.setAttribute("style", originalStyle);
    };

    propSelect.addEventListener("change", () => {
      target.style.removeProperty(previewProp);
      previewProp = propSelect.value;
      target.style.setProperty(previewProp, currentHex, "important");
    });

    const close = () => {
      restore();
      panel.remove();
    };

    panel.querySelector(".ghc-cp-save").addEventListener("click", async () => {
      const rule = { selector, property: propSelect.value, color: control.get() };
      restore();
      panel.remove();
      await addColorRule(rule);
    });

    panel.querySelector(".ghc-cp-cancel").addEventListener("click", close);
    panel.querySelector(".ghc-cp-close").addEventListener("click", close);
  }

  function cleanSize(value) {
    const text = String(value || "").trim();
    return /^\d+(\.\d+)?(px|%|em|rem|vw|vh)$/.test(text) ? text : "";
  }

  function sizeRulesCss() {
    const out = [];
    for (const rule of S.sizeRules || []) {
      if (!rule || !rule.selector) continue;
      const selector = String(rule.selector).replace(/[{}<>]/g, "").trim();
      if (!selector) continue;

      const width = cleanSize(rule.width);
      const height = cleanSize(rule.height);
      const parts = [];

      if (width) parts.push("width: " + width + " !important;", "max-width: none !important;");
      if (height) parts.push("height: " + height + " !important;");
      if (!parts.length) continue;

      out.push(selector + " { " + parts.join(" ") + " }");
    }
    return out.join("\n");
  }

  async function addSizeRule(rule) {
    const rules = (S.sizeRules || []).filter((item) => item.selector !== rule.selector);
    if (rule.width || rule.height) rules.push(rule);
    S = ghcMerge(S, { sizeRules: rules });
    touchSettings();
    await browser.storage.local.set({ settings: S });
    render();
  }

  function openSizePanel(target) {
    const oldColor = document.getElementById("ghc-color-panel");
    if (oldColor) oldColor.remove();
    const old = document.getElementById("ghc-size-panel");
    if (old) old.remove();

    const selector = cssPath(target);
    const originalStyle = target.getAttribute("style");
    const rect = target.getBoundingClientRect();

    const panel = document.createElement("div");
    panel.id = "ghc-size-panel";
    panel.className = "ghc-panel";
    panel.innerHTML =
      '<div class="ghc-cp-head"><strong>Resize this element</strong>' +
      '<button type="button" class="ghc-cp-close" aria-label="Close">×</button></div>' +
      '<code class="ghc-cp-selector"></code>' +
      '<label class="ghc-cp-row">Width' +
      '<span class="ghc-cp-size">' +
      '<input type="number" class="ghc-size-w" min="0" step="10" />' +
      '<select class="ghc-unit-w"><option value="px">px</option><option value="%">%</option></select>' +
      "</span></label>" +
      '<label class="ghc-cp-row">Height' +
      '<span class="ghc-cp-size">' +
      '<input type="number" class="ghc-size-h" min="0" step="10" />' +
      '<select class="ghc-unit-h"><option value="px">px</option><option value="%">%</option></select>' +
      "</span></label>" +
      '<div class="ghc-cp-actions">' +
      '<button type="button" class="ghc-cp-save">Save size</button>' +
      '<button type="button" class="ghc-cp-cancel">Cancel</button>' +
      "</div>";

    panel.querySelector(".ghc-cp-selector").textContent = selector;
    document.body.appendChild(panel);

    const widthInput = panel.querySelector(".ghc-size-w");
    const widthUnit = panel.querySelector(".ghc-unit-w");
    const heightInput = panel.querySelector(".ghc-size-h");
    const heightUnit = panel.querySelector(".ghc-unit-h");

    if (rect.width) widthInput.value = String(Math.round(rect.width));
    if (rect.height) heightInput.value = String(Math.round(rect.height));

    const readSize = (input, unit) => {
      const value = Number(input.value);
      if (!Number.isFinite(value) || value <= 0) return "";
      return value + unit.value;
    };

    const preview = () => {
      const width = readSize(widthInput, widthUnit);
      const height = readSize(heightInput, heightUnit);
      target.style.removeProperty("width");
      target.style.removeProperty("height");
      if (width) {
        target.style.setProperty("width", width, "important");
        target.style.setProperty("max-width", "none", "important");
      }
      if (height) target.style.setProperty("height", height, "important");
    };

    for (const field of [widthInput, widthUnit, heightInput, heightUnit]) {
      field.addEventListener("input", preview);
      field.addEventListener("change", preview);
    }

    const restore = () => {
      if (originalStyle === null) target.removeAttribute("style");
      else target.setAttribute("style", originalStyle);
    };

    const close = () => {
      restore();
      panel.remove();
    };

    panel.querySelector(".ghc-cp-save").addEventListener("click", async () => {
      const rule = {
        selector,
        width: readSize(widthInput, widthUnit),
        height: readSize(heightInput, heightUnit)
      };
      restore();
      panel.remove();
      await addSizeRule(rule);
    });

    panel.querySelector(".ghc-cp-cancel").addEventListener("click", close);
    panel.querySelector(".ghc-cp-close").addEventListener("click", close);
  }

  /* ---------------- background music ---------------- */

  const MUSIC_TAB = Math.random().toString(36).slice(2) + Date.now().toString(36);

  /* A short name for the song source. Comparing or storing a whole
     song file on every tick would make the page slow. */
  function musicTag(src) {
    const text = String(src || "");
    if (!text) return "";
    return text.length + ":" + text.slice(0, 16) + ":" + text.slice(-16);
  }

  let audioEl = null;
  let musicFileData = "";
  let musicSeek = null;
  let musicTimer = null;
  let musicWatch = null;
  let musicChannel = null;
  let musicBlocked = false;
  let musicPaused = false;
  let musicStartAt = 0;
  let musicOwner = "";
  let musicOwnerBeat = 0;
  let musicDone = false;
  let musicSrcTag = "";
  let musicSrcApplied = "";

  function musicSource() {
    if (!S.music || !S.music.enabled) return "";
    return S.music.src || musicFileData || "";
  }

  /* Tabs talk to each other, so only one tab plays and the song moves
     to another tab when the first one closes. */
  function musicLink() {
    if (musicChannel || typeof BroadcastChannel !== "function") return;
    try {
      musicChannel = new BroadcastChannel("gh-canvas-music");
      musicChannel.onmessage = (event) => {
        const beat = event.data || {};
        if (!beat || beat.id === MUSIC_TAB) return;

        if (beat.type === "playing") {
          musicOwner = beat.id;
          musicOwnerBeat = Date.now();
          if (audioEl && !audioEl.paused && musicLoses(beat)) {
            audioEl.pause();
            hideMusicButton();
          }
          return;
        }

        if (beat.type === "paused") {
          musicPaused = true;
          if (audioEl) audioEl.pause();
          hideMusicButton();
          return;
        }

        if (beat.type === "stopped" && musicOwner === beat.id) {
          musicOwner = "";
          musicOwnerBeat = 0;
        }
      };
    } catch (err) {
      musicChannel = null;
    }
  }

  function musicLoses(beat) {
    const theirs = Number(beat.startedAt) || 0;
    if (!theirs) return false;
    if (!musicStartAt) return true;
    if (theirs !== musicStartAt) return theirs < musicStartAt;
    return String(beat.id) < MUSIC_TAB;
  }

  function musicBeat() {
    musicLink();
    if (!musicChannel || !audioEl) return;
    try {
      musicChannel.postMessage({
        type: "playing",
        id: MUSIC_TAB,
        startedAt: musicStartAt,
        tag: musicSrcTag,
        time: Number(audioEl.currentTime) || 0,
        at: Date.now()
      });
    } catch (err) {
      /* no other tab to tell */
    }
  }

  function musicTell(type) {
    musicLink();
    if (!musicChannel) return;
    try {
      musicChannel.postMessage({ type, id: MUSIC_TAB, at: Date.now() });
    } catch (err) {
      /* ignore */
    }
  }

  function musicOwnedElsewhere() {
    return Boolean(musicOwner) && musicOwner !== MUSIC_TAB && Date.now() - musicOwnerBeat < 6000;
  }

  async function saveMusicState() {
    if (!audioEl) return;
    const state = {
      tag: musicSrcTag,
      time: Number(audioEl.currentTime) || 0,
      playing: !audioEl.paused,
      paused: musicPaused,
      savedAt: Date.now()
    };
    try {
      await browser.storage.local.set({ musicState: state });
    } catch (err) {
      /* not important enough to report */
    }
  }

  async function readMusicState() {
    try {
      const found = await browser.storage.local.get("musicState");
      return (found && found.musicState) || null;
    } catch (err) {
      return null;
    }
  }

  function hideMusicButton() {
    const button = document.getElementById("ghc-music-btn");
    if (button) button.remove();
  }

  function showMusicButton(label) {
    let button = document.getElementById("ghc-music-btn");
    if (!button) {
      button = document.createElement("button");
      button.id = "ghc-music-btn";
      button.type = "button";
      button.addEventListener("click", () => {
        playMusic(true);
      });
      document.documentElement.appendChild(button);
    }
    button.textContent = label || "Play music";
  }

  function applyMusic() {
    const src = musicSource();

    if (!src) {
      if (audioEl) {
        try {
          audioEl.pause();
        } catch (err) {
          /* ignore */
        }
        audioEl.remove();
        audioEl = null;
      }
      hideMusicButton();
      if (musicTimer) {
        clearInterval(musicTimer);
        musicTimer = null;
      }
      if (musicWatch) {
        clearInterval(musicWatch);
        musicWatch = null;
      }
      return;
    }

    if (!audioEl || !audioEl.isConnected) {
      audioEl = document.createElement("audio");
      audioEl.id = "gh-canvas-audio";
      audioEl.preload = "auto";
      audioEl.style.display = "none";

      audioEl.addEventListener("loadedmetadata", () => {
        if (musicSeek === null) return;
        try {
          audioEl.currentTime = musicSeek;
        } catch (err) {
          /* the position will stay at the start */
        }
        musicSeek = null;
      });
      audioEl.addEventListener("play", () => {
        hideMusicButton();
        saveMusicState();
      });
      audioEl.addEventListener("pause", saveMusicState);
      audioEl.addEventListener("ended", () => {
        saveMusicState();
        if (S.music && S.music.loop) {
          if (S.music.enabled && !musicPaused) playMusic(false);
        } else {
          musicDone = true;
        }
      });
      audioEl.addEventListener("error", () => {
        musicBlocked = true;
        showMusicButton("Could not play the song");
      });

      /* attached to <html>, so a page swap does not remove it */
      document.documentElement.appendChild(audioEl);

      if (!musicTimer) musicTimer = setInterval(saveMusicState, 5000);
      startMusicWatch();
      window.addEventListener("pagehide", () => saveMusicState());
    }

    if (musicSrcApplied !== src) {
      musicSrcApplied = src;
      musicSrcTag = musicTag(src);
      audioEl.setAttribute("src", src);
      musicSeek = 0;
      musicStartAt = 0;
      musicDone = false;
      try {
        audioEl.currentTime = 0;
      } catch (err) {
        /* new source, starts at zero */
      }
    }

    audioEl.loop = Boolean(S.music.loop);
    const volume = Math.min(1, Math.max(0, (Number(S.music.volume) || 0) / 100));
    if (audioEl.volume !== volume) audioEl.volume = volume;
  }

  /* The browser lets a silent song start on its own. Turn the sound on after it starts. */
  function musicUnmute() {
    if (!audioEl || !audioEl.muted) return;
    audioEl.muted = false;
    if (audioEl.paused) {
      musicBlocked = true;
      showMusicButton("Play music");
    }
  }

  async function musicAttempt(silent) {
    audioEl.muted = Boolean(silent);
    const result = audioEl.play();
    if (result && typeof result.then === "function") await result;
  }

  async function playMusic(explicit) {
    applyMusic();
    if (!audioEl) return;

    if (explicit) {
      musicPaused = false;
      musicBlocked = false;
      musicDone = false;
      if (audioEl.ended) {
        musicStartAt = 0;
        musicSeek = 0;
      }
    }
    if (musicPaused || musicDone) return;

    musicLink();

    try {
      if (musicSeek !== null) {
        try {
          audioEl.currentTime = musicSeek;
        } catch (err) {
          /* loadedmetadata will place it */
        }
      }
      await musicAttempt(false);
    } catch (err) {
      /* Chrome may stop a song with sound before a click.
         A silent start is allowed, so start silent and turn the sound on. */
      try {
        await musicAttempt(true);
        setTimeout(musicUnmute, 400);
      } catch (err2) {
        if (audioEl) audioEl.muted = false;
        musicBlocked = true;
        showMusicButton("Play music");
        return;
      }
    }

    musicBlocked = false;
    if (!musicStartAt) musicStartAt = Date.now();
    hideMusicButton();
    musicBeat();
  }

  async function resumeMusic() {
    applyMusic();
    if (!audioEl) return;
    musicLink();

    const state = await readMusicState();
    if (state) {
      if (state.paused) {
        musicPaused = true;
        return;
      }
      if (state.tag && state.tag === musicSrcTag && Number(state.time) > 0) {
        const waited = state.playing
          ? Math.max(0, (Date.now() - Number(state.savedAt || 0)) / 1000)
          : 0;
        musicSeek = Number(state.time) + waited;
        try {
          audioEl.currentTime = musicSeek;
        } catch (err) {
          /* loadedmetadata will place it */
        }
      }
    }

    await playMusic(false);
  }

  /* If the song stops for any reason, start it again. */
  function startMusicWatch() {
    if (musicWatch) return;
    musicWatch = setInterval(() => {
      if (!S.music || !S.music.enabled) return;
      if (!audioEl || musicPaused || musicBlocked || musicDone) return;

      if (musicOwnedElsewhere()) {
        if (!audioEl.paused) {
          audioEl.pause();
          hideMusicButton();
        }
        return;
      }

      if (!audioEl.paused) {
        musicBeat();
        return;
      }

      if (!musicStartAt) {
        resumeMusic();
        return;
      }

      playMusic(false);
    }, 2500);
  }

  function musicWake() {
    if (!musicBlocked) return;
    musicBlocked = false;
    if (S.music && S.music.enabled && !musicPaused) playMusic(false);
  }

  document.addEventListener("pointerdown", musicWake, true);
  document.addEventListener("keydown", musicWake, true);
  document.addEventListener("touchend", musicWake, true);
  window.addEventListener("focus", musicWake);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) musicWake();
  });

  function pauseMusic() {
    musicPaused = true;
    if (audioEl) audioEl.pause();
    saveMusicState();
    musicTell("paused");
  }

  /* ---------------- storage ---------------- */

  async function loadSettings() {
    const stored = await browser.storage.local.get(["settings", "musicFile"]);
    musicFileData = stored.musicFile || "";
    let saved = stored.settings;

    if (!saved) {
      /* import settings from the first version, which used storage.sync */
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

    S = ghcMerge(GHC_DEFAULTS, ghcMigrate(saved || {}));
    settingsRev++;
    cssDirty = true;
  }

  /* ---------------- start ---------------- */

  loadSettings().then(() => {
    render();
    if (S.music && S.music.enabled) resumeMusic();
    startMusicWatch();
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (!oursChanged(record.target)) {
          scheduleRender();
          return;
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });

    const pageChanged = () => {
      hideSig = "";
      render();
    };
    document.addEventListener("turbo:load", pageChanged);
    document.addEventListener("pjax:end", pageChanged);
    window.addEventListener("popstate", render);
    window.addEventListener("resize", render);
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;

    if (changes.musicFile) {
      musicFileData = changes.musicFile.newValue || "";
      musicSeek = null;
      musicStartAt = 0;
      musicDone = false;
      applyMusic();
      if (S.music && S.music.enabled) playMusic(true);
    }

    if (!changes.settings) return;

    const wasOn = Boolean(S.music && S.music.enabled);
    S = ghcMerge(GHC_DEFAULTS, ghcMigrate(changes.settings.newValue || {}));
    settingsRev++;
    cssDirty = true;

    const isOn = Boolean(S.music && S.music.enabled);
    applyMusic();
    if (isOn && !wasOn) {
      musicPaused = false;
      playMusic(true);
    }

    render();
  });

  /* Chrome answers with sendResponse and a return of true. Firefox accepts
     this form too, so the same code works in both browsers. */
  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !message.type) return false;
    if (message.type === "start-pick") {
      startPick("hide");
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === "start-color-pick") {
      startPick("color");
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === "start-size-pick") {
      startPick("size");
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === "music-play") {
      playMusic(true).then(
        () => sendResponse({ ok: true }),
        () => sendResponse({ ok: false })
      );
      return true;
    }
    if (message.type === "music-pause") {
      pauseMusic();
      sendResponse({ ok: true });
      return true;
    }

    if (message.type === "stop-pick") {
      stopPick();
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === "status") {
      sendResponse({ page: pageKind(), picking });
      return true;
    }
    return false;
  });
})();
