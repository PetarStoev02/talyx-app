import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MODULE_HOST_DTS, moduleHostDeclarations } from '../../../scripts/module-host.mjs'

// What the modules under modules/ typecheck against (modules/tsconfig.json).
describe('the module host contract', () => {
  it('should match src/shared/moduleHost.ts in contract/module-host.d.ts (npm run module-host)', async () => {
    expect(readFileSync(MODULE_HOST_DTS, 'utf8')).toBe(await moduleHostDeclarations())
  })
})
