// Wrangler compiles the imported Stockfish build ahead of time (rule
// "CompiledWasm" in wrangler.jsonc) and hands the worker a ready Module.
declare module '*.wasm' {
  const module: WebAssembly.Module
  export default module
}
