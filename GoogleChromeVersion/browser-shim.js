"use strict";

/* Firefox gives the extension API the name `browser`. Chrome gives it the
   name `chrome`. In Manifest V3 both return promises, so the other files
   can keep the name `browser` in Chrome too. */
if (typeof globalThis.browser === "undefined") {
  globalThis.browser = globalThis.chrome;
}
