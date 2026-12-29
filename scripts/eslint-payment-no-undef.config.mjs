const browserWorkerGlobals=Object.fromEntries([
 "window","document","URL","fetch","crypto","Blob","atob","btoa","TextEncoder","TextDecoder","Uint8Array",
 "Response","Request","Headers","FormData","File","setTimeout","clearTimeout","setInterval","clearInterval",
 "console","navigator","performance","structuredClone","DecompressionStream","AbortController",
 "localStorage","sessionStorage","FileReader","Image","ResizeObserver","MutationObserver",
 "requestAnimationFrame","cancelAnimationFrame","location","history","getComputedStyle","HTMLElement","Element",
 "URLSearchParams","CSS","HTMLCanvasElement","ImageData","CanvasRenderingContext2D","Event","DOMException","AbortSignal",
 "ReadableStream","TransformStream","CompressionStream","caches","WebSocket","WebSocketPair","URLPattern","CacheStorage",
 "process","Buffer"
].map(name=>[name,"readonly"]));
export default [{
 files:["**/*.mjs","**/*.jsx"],
 languageOptions:{
  ecmaVersion:"latest",
  sourceType:"module",
  parserOptions:{ecmaFeatures:{jsx:true}},
  globals:browserWorkerGlobals
 },
 rules:{"no-undef":"error"}
}];
