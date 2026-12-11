// Copies the Stockfish 19 lite single-threaded WASM build out of node_modules
// so the browser worker and its .wasm are served from the same directory.
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const source = require.resolve('stockfish/bin/stockfish-19-lite-single.js')
const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'engine')
mkdirSync(target, { recursive: true })
for (const extension of ['.js', '.wasm'])
  copyFileSync(
    source.replace(/\.js$/, extension),
    join(target, `stockfish-19-lite-single${extension}`),
  )
