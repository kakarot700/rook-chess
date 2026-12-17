// Strips files the Sites uploader refuses (hidden files and source maps)
// from the build output, so `deploy.json` can point straight at dist/.
import { readdirSync, rmSync, statSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

function clean(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (name.startsWith('.') || name.endsWith('.map')) {
      rmSync(path, { recursive: true, force: true })
      continue
    }
    if (statSync(path).isDirectory()) clean(path)
    else if (name.endsWith('.js') || name.endsWith('.mjs')) {
      // The build emits sourceMappingURL comments that point at the .map
      // files above. They are gone now, so drop the comments too; otherwise
      // wrangler rejects the upload with "Invalid source map path".
      const text = readFileSync(path, 'utf8')
      const cleaned = text.replace(/\n\/\/[#@] sourceMappingURL=.*$/gm, '')
      if (cleaned !== text) writeFileSync(path, cleaned)
    }
  }
}

clean(new URL('../dist', import.meta.url).pathname)
