"use strict";

/*
 * Shared defaults for GitHub Canvas.
 * Loaded by the content script and by the settings page.
 */

const GHC_DEFAULTS = {
  version: 2,
  enabled: true,
  accent: "#b7b7c0",
  radius: 6,
  font: "",
  compact: false,
  hideFooter: false,
  hideScrollbars: false,

  background: {
    enabled: false,
    image: "",
    color: "#0a0a0c",
    overlay: 0.55,
    blur: 0,
    clearSurfaces: true
  },

  banner: {
    enabled: true,
    image: "",
    gradient: true,
    from: "#16161a",
    to: "#3e3e46",
    height: 150,
    fit: "cover",
    offsetX: 50,
    offsetY: 50,
    scale: 100,
    overlay: 0.2,
    blur: 0,
    caption: "",
    captionColor: "#ffffff",
    captionSize: 18,
    showOnRepos: false
  },

  profile: {
    avatarShape: "circle",
    avatarRing: true,
    sidebarSide: "right",
    hide: {
      graph: false,
      years: false,
      activity: false,
      pinned: false,
      readme: false,
      achievements: false,
      orgs: false,
      highlights: false,
      sponsors: false,
      followers: false,
      follow: false,
      edit: false
    }
  },

  repo: {
    sidebarSide: "right",
    fullWidth: false,
    hide: {
      about: false,
      releases: false,
      packages: false,
      contributors: false,
      languages: false,
      topics: false,
      deployments: false,
      usedby: false,
      tabsActions: false,
      tabsProjects: false,
      tabsWiki: false,
      tabsSecurity: false,
      tabsInsights: false,
      tabsDiscussions: false,
      star: false,
      fork: false,
      watch: false,
      sponsor: false
    }
  },

  topbar: {
    hide: {
      bar: false,
      logo: false,
      search: false,
      create: false,
      notifications: false,
      issues: false,
      pulls: false,
      explore: false,
      marketplace: false,
      sponsors: false,
      copilot: false,
      codespaces: false,
      avatar: false
    }
  },

  music: {
    enabled: false,
    src: "",
    volume: 60,
    loop: true
  },

  css: "",
  hiddenSelectors: [],
  colorRules: [],
  sizeRules: []
};

function ghcIsObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/* Deep merge saved values on top of the defaults, so new keys always exist. */
/* Converts settings from older versions to the current shape. */
function ghcMigrate(saved) {
  if (!ghcIsObject(saved)) return saved;
  const banner = saved.banner;
  if (ghcIsObject(banner)) {
    if (banner.position && banner.offsetX === undefined) {
      const map = { top: [50, 0], bottom: [50, 100], left: [0, 50], right: [100, 50], center: [50, 50] };
      const pair = map[banner.position] || [50, 50];
      banner.offsetX = pair[0];
      banner.offsetY = pair[1];
    }
    if (banner.fit === "auto") banner.fit = "custom";
    delete banner.position;
  }
  return saved;
}

function ghcMerge(base, extra) {
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  if (!ghcIsObject(extra)) return out;
  for (const key of Object.keys(extra)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    if (ghcIsObject(base[key]) && ghcIsObject(extra[key])) {
      out[key] = ghcMerge(base[key], extra[key]);
    } else if (extra[key] !== undefined) {
      out[key] = Array.isArray(extra[key]) ? extra[key].slice() : extra[key];
    }
  }
  return out;
}
