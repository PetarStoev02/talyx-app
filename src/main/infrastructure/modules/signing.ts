import { createPublicKey, verify, type KeyObject } from 'node:crypto'
import { z } from 'zod/v4'

/** An Ed25519 public key from its JWK `x`. */
export function publicKey(x: string): KeyObject {
  return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' })
}

export class ModuleBundleError extends Error {
  override name = 'ModuleBundleError'
}

const MODULE_NAME_MAX = 100

export const ModuleIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/)

const ModuleBundleSchema = z.object({
  id: ModuleIdSchema,
  name: z.string().min(1).max(MODULE_NAME_MAX),
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/),
  apiVersion: z.number().int().positive(),
  files: z.object({
    'renderer.js': z.string(),
    'main.js': z.string().optional(),
    'style.css': z.string().optional()
  })
})

/** A module as one signed JSON file: its manifest and the text of each of its files. */
export type ModuleBundle = z.infer<typeof ModuleBundleSchema>

/** The module a bundle holds, refused unless `key` signed exactly these bytes. */
export function readBundle(bytes: Buffer, signature: string, key: KeyObject): ModuleBundle {
  if (!verify(null, bytes, key, Buffer.from(signature.trim(), 'base64')))
    throw new ModuleBundleError('The module is not signed by Talyx.')
  const parsed = ModuleBundleSchema.safeParse(parseJson(bytes))
  if (!parsed.success) throw new ModuleBundleError('The module file is damaged.')
  return parsed.data
}

function parseJson(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch {
    // Unparseable reads as "no valid payload"; the schema check then names the failure.
    return null
  }
}
