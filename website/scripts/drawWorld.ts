// Writes public/worlds/<scene>.svg for every scene in src/shared/lib/voxelWorld.ts. Run after
// changing a world: node scripts/drawWorld.ts
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { SCENES, sceneSvg } from '../src/shared/lib/voxelWorld.ts'

const folder = fileURLToPath(new URL('../public/worlds/', import.meta.url))
mkdirSync(folder, { recursive: true })
for (const [name, biome] of Object.entries(SCENES)) {
  writeFileSync(`${folder}${name}.svg`, sceneSvg(biome))
}
