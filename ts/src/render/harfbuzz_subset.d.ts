// HarfBuzz's subsetter in WebAssembly, which the subsetter code bundles as its bytes (esbuild's binary loader).

declare module "harfbuzzjs/dist/harfbuzz-subset.wasm" {
    /** The bytes of the WebAssembly module. */
    const bytes: Uint8Array<ArrayBuffer>;
    export default bytes;
}
