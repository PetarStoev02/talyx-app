import { describe, expect, it } from 'vitest'
import { ModuleBundleError, readBundle } from '../../../src/main/infrastructure/modules/signing'
import { helloBundle, newSigner, signBundle } from './moduleKit'

const signer = newSigner()

describe('readBundle', () => {
  it('should read a module the key signed', () => {
    const { bytes, signature } = signBundle(signer, helloBundle())
    expect(readBundle(bytes, signature, signer.key)).toMatchObject({
      id: 'hello',
      version: '1.0.0'
    })
  })

  it('should refuse a module whose bytes changed after signing', () => {
    const { bytes, signature } = signBundle(signer, helloBundle())
    const changed = Buffer.from(bytes.toString().replace('Hello', 'Evil!'))
    expect(() => readBundle(changed, signature, signer.key)).toThrow(ModuleBundleError)
  })

  it('should refuse a module signed with another key', () => {
    const { bytes, signature } = signBundle(newSigner(), helloBundle())
    expect(() => readBundle(bytes, signature, signer.key)).toThrow(
      new ModuleBundleError('The module is not signed by Talyx.')
    )
  })

  it('should refuse a signed module without a page', () => {
    const { bytes, signature } = signBundle(signer, helloBundle({ files: { 'main.js': '' } }))
    expect(() => readBundle(bytes, signature, signer.key)).toThrow(
      new ModuleBundleError('The module file is damaged.')
    )
  })
})
