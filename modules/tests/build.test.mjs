import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildModules } from '../build.mjs'

const MODULES_DIR = join(import.meta.dirname, '..')

describe('npm run build:modules', () => {
  it('writes each module as module-<id>.json and lists it in modules.json', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'talyx-modules-'))
    await buildModules({ modulesDir: MODULES_DIR, outDir })
    const catalog = JSON.parse(readFileSync(join(outDir, 'modules.json'), 'utf8'))
    const manifest = JSON.parse(readFileSync(join(MODULES_DIR, 'workflows/module.json'), 'utf8'))
    assert.deepEqual(catalog.modules, [
      {
        id: 'workflows',
        name: manifest.name,
        version: manifest.version,
        apiVersion: manifest.apiVersion,
        file: 'module-workflows.json'
      }
    ])
    const bundle = JSON.parse(readFileSync(join(outDir, 'module-workflows.json'), 'utf8'))
    assert.equal(bundle.id, 'workflows')
    assert.deepEqual(Object.keys(bundle.files).sort(), ['main.js', 'renderer.js', 'style.css'])
    // React comes from the host, never bundled.
    assert.match(bundle.files['renderer.js'], /window\.talyxModuleHost\.React/)
  })
})
