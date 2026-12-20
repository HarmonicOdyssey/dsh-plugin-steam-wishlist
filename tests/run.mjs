// Import test modules into one process. This avoids child-process spawning in
// restricted local sandboxes and works on Node.js 22 and 24 alike.
await import('./steamdb.test.mjs');
await import('./screening.test.mjs');
await import('./pipeline.test.mjs');
await import('./index.test.mjs');
