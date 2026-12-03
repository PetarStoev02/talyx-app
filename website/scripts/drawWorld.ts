// Writes public/world.svg from src/shared/lib/voxelWorld.ts. Run after changing the world:
// node scripts/drawWorld.ts
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { worldSvg } from '../src/shared/lib/voxelWorld.ts'

writeFileSync(fileURLToPath(new URL('../public/world.svg', import.meta.url)), worldSvg())
