import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { MODULE_API_VERSION } from '../../../src/shared/modules'

/** A throwaway keypair standing in for the key the owner signs modules with. */
export interface TestSigner {
  key: KeyObject
  privateKey: KeyObject
}

export function newSigner(): TestSigner {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return { key: publicKey, privateKey }
}

export const HELLO_MAIN = `
const { join } = require('node:path')
module.exports = {
  activate(ctx) {
    globalThis.helloStarted = (globalThis.helloStarted ?? 0) + 1
    ctx.handle('greet', (input) => 'hello ' + input.name + ' from ' + join('a', 'b'))
  },
  deactivate() {
    globalThis.helloStopped = (globalThis.helloStopped ?? 0) + 1
  }
}
`

export function helloBundle(overrides: object = {}): object {
  return {
    id: 'hello',
    name: 'Hello',
    version: '1.0.0',
    apiVersion: MODULE_API_VERSION,
    files: { 'renderer.js': 'export default function Hello() {}', 'main.js': HELLO_MAIN },
    ...overrides
  }
}

/** The bundle's bytes and their signature, as scripts/sign-feed.mjs writes it (base64 + newline). */
export function signBundle(
  signer: TestSigner,
  bundle: object
): { bytes: Buffer; signature: string } {
  const bytes = Buffer.from(JSON.stringify(bundle))
  return { bytes, signature: `${sign(null, bytes, signer.privateKey).toString('base64')}\n` }
}

/** How often the hello module started and stopped in this test. */
export function helloRuns(): { started: number; stopped: number } {
  const counters = globalThis as { helloStarted?: number; helloStopped?: number }
  return { started: counters.helloStarted ?? 0, stopped: counters.helloStopped ?? 0 }
}

export function resetHelloRuns(): void {
  Object.assign(globalThis, { helloStarted: 0, helloStopped: 0 })
}
