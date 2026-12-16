// Shared by the service worker, the content scripts and the panel. Classic script: defines one global.
globalThis.PMC_PROTOCOL = Object.freeze({
  VERSION: '1.0.0',
  MSG: Object.freeze({
    TOGGLE: 'pmc:toggle',
    PING: 'pmc:ping',
    SCAN: 'pmc:scan',
    LOAD: 'pmc:load',
    STOP: 'pmc:stop',
    DECIDE: 'pmc:decide',
    PROGRESS: 'pmc:progress',
    CLEAR_CACHE: 'pmc:clear-cache',
    TEACH: 'pmc:teach',
    FORGET: 'pmc:forget',
    INSERT: 'pmc:insert',
    FETCH: 'pmc:fetch',
    DIAGNOSE: 'pmc:diagnose',
    JUMP: 'pmc:jump',
    PRINT_READY: 'pmc:print-ready'
  }),
  // Injected on demand (toolbar click / shortcut), in this order.
  CONTENT_FILES: Object.freeze([
    'src/shared/protocol.js',
    'src/content/core.js',
    'src/content/sites.js',
    'src/content/detect.js',
    'src/content/markdown.js',
    'src/content/meta.js',
    'src/content/extract.js',
    'src/content/loader.js',
    'src/content/sitedata.js',
    'src/content/teach.js',
    'src/content/composer.js',
    'src/content/watch.js',
    'src/content/overlay.js',
    'src/content/main.js'
  ]),
  PANEL_PATH: 'src/panel/panel.html',
  PRINT_PATH: 'src/print/print.html',
  LEARNED_KEY_PREFIX: 'pmc_learned_'
});
