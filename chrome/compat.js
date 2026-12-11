"use strict";

/* Cross-browser shim: Firefox exposes promise APIs as `browser.*`,
   Chrome exposes the same MV3 promise APIs as `chrome.*`. Point
   `browser` at Chrome's namespace so the shared code runs unchanged. */
globalThis.browser = globalThis.browser || globalThis.chrome;
