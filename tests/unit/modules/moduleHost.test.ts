import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_BUNDLE_BYTES } from '../../../src/main/infrastructure/modules/catalog'
import {
  createModuleHost,
  type ModuleHost
} from '../../../src/main/infrastructure/modules/moduleHost'
import type { ModulesState } from '../../../src/shared/modules'
import {
  helloBundle,
  helloRuns,
  newSigner,
  resetHelloRuns,
  signBundle,
  type TestSigner
} from './moduleKit'

const RELEASE_URL = 'https://github.com/owner/app/releases/latest/download/'
const CATALOG_URL = `${RELEASE_URL}modules.json`
const BUNDLE_URL = `${RELEASE_URL}module-hello.json`
const SIGNATURE_URL = `${BUNDLE_URL}.sig`

describe('module host', () => {
  let root: string
  let signer: TestSigner
  let published: ModulesState[]
  let files: Map<string, Buffer | ReadableStream | object | string>
  let host: ModuleHost
  /** Set to hold the bundle download until the test releases it. */
  let heldDownload: Promise<void> | null
  let engineHttp: ReturnType<typeof vi.fn>
  let pickFolder: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'talyx-modules-'))
    signer = newSigner()
    published = []
    files = new Map()
    heldDownload = null
    engineHttp = vi.fn(async () => null)
    pickFolder = vi.fn(async () => '/Users/ada/Code/api')
    host = newHost()
    resetHelloRuns()
  })

  afterEach(async () => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    await rm(root, { recursive: true, force: true })
  })

  function newHost(): ModuleHost {
    return createModuleHost({
      root,
      key: signer.key,
      fetch: fakeFetch,
      releaseUrl: RELEASE_URL,
      engineHttp,
      pickFolder,
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      publish: (state) => published.push(state)
    })
  }

  /** The latest release's files. */
  const fakeFetch = (async (url: string) => {
    if (url === BUNDLE_URL && heldDownload) await heldDownload
    const body = files.get(url)
    if (body === undefined) return new Response(null, { status: 404, statusText: 'Not Found' })
    if (body instanceof ReadableStream) return new Response(body)
    if (typeof body === 'string') return new Response(body)
    return new Response(Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body))
  }) as typeof fetch

  /** Publishes a bundle, its signature and the list naming it, as a signed release would. */
  function publish(bundle: object): void {
    const { bytes, signature } = signBundle(signer, bundle)
    files.set(BUNDLE_URL, bytes)
    files.set(SIGNATURE_URL, signature)
    files.set(CATALOG_URL, { modules: [entryFor(bundle)] })
  }

  async function installHello(): Promise<ModulesState> {
    publish(helloBundle())
    return host.install('hello')
  }

  describe('before anything is installed', () => {
    it('should show no modules', async () => {
      await host.start()
      expect(host.state()).toEqual({ modules: [] })
    })

    it('should explain when the release has no module list', async () => {
      await expect(host.available()).rejects.toThrow('The module download answered 404 Not Found.')
    })
  })

  describe('given the latest release', () => {
    it('should list every module the release offers, marking what this Talyx can run', async () => {
      files.set(CATALOG_URL, {
        modules: [
          entryFor(helloBundle({ apiVersion: 99 })),
          entryFor(helloBundle({ id: 'later', name: 'Later' }))
        ]
      })
      expect(await host.available()).toEqual([
        { id: 'hello', name: 'Hello', version: '1.0.0', compatible: false },
        { id: 'later', name: 'Later', version: '1.0.0', compatible: true }
      ])
    })

    it('should refuse a damaged module list', async () => {
      files.set(CATALOG_URL, { modules: [{ id: 'Not An Id' }] })
      await expect(host.available()).rejects.toThrow('The module list is damaged.')
    })

    it('should refuse a release whose module has no signature', async () => {
      publish(helloBundle())
      files.delete(SIGNATURE_URL)
      await expect(host.install('hello')).rejects.toThrow(
        'The module download answered 404 Not Found.'
      )
      expect(existsSync(join(root, 'modules', 'hello'))).toBe(false)
    })

    it('should install a module, run its main side and serve its page', async () => {
      const state = await installHello()
      expect(state.modules).toEqual([
        {
          id: 'hello',
          name: 'Hello',
          version: '1.0.0',
          status: 'running',
          problem: null,
          styled: false
        }
      ])
      expect(await host.invoke('hello', 'greet', { name: 'Ada' })).toBe('hello Ada from a/b')
      expect(host.file('hello', 'renderer.js')).toEqual({
        body: 'export default function Hello() {}',
        type: 'text/javascript'
      })
      expect(host.file('hello', 'main.js')).toBeNull()
    })

    it('should serve a running module page from the bundle it verified, never from the disk', async () => {
      await installHello()
      const file = join(root, 'modules', 'hello', 'bundle.json')
      await writeFile(
        file,
        (await readFile(file, 'utf8')).replace('function Hello', 'function Evil')
      )
      expect(await readFile(file, 'utf8')).toContain('function Evil')

      expect(host.file('hello', 'renderer.js')?.body).toBe('export default function Hello() {}')
    })

    it('should refuse a download whose signature does not match and leave nothing installed', async () => {
      publish(helloBundle())
      files.set(BUNDLE_URL, Buffer.from(JSON.stringify(helloBundle({ name: 'Evil' }))))
      await expect(host.install('hello')).rejects.toThrow('The module is not signed by Talyx.')
      expect(existsSync(join(root, 'modules', 'hello'))).toBe(false)
    })

    it('should refuse a catalog version made for another Talyx', async () => {
      publish(helloBundle({ apiVersion: 99 }))
      await expect(host.install('hello')).rejects.toThrow(
        'This module needs a different version of Talyx.'
      )
    })

    it.each([
      ['its own title', '{ title: "Where is acme/api?" }', 'Where is acme/api?'],
      ['no title', 'undefined', 'Choose a folder'],
      ['a title that is not text', '{ title: 42 }', 'Choose a folder']
    ])('should let a module ask for a folder with %s', async (_, options, title) => {
      const main = `module.exports = { activate(ctx) { ctx.handle('pick', () => ctx.pickFolder(${options})) } }`
      publish(helloBundle({ files: { 'renderer.js': '', 'main.js': main } }))
      await host.install('hello')
      expect(await host.invoke('hello', 'pick', null)).toBe('/Users/ada/Code/api')
      expect(pickFolder).toHaveBeenCalledWith(title)
    })

    it('should mark a module whose main side throws as failed and keep the app going', async () => {
      publish(helloBundle({ files: { 'renderer.js': '', 'main.js': 'throw new Error("boom")' } }))
      const state = await host.install('hello')
      expect(state.modules[0]).toMatchObject({ status: 'failed', problem: 'boom' })
      expect(host.file('hello', 'renderer.js')).toBeNull()
      await expect(host.invoke('hello', 'greet', {})).rejects.toThrow(
        'The module has no "greet" action.'
      )
    })

    it('should let a module require only Node built-ins', async () => {
      const main = 'require("electron")'
      publish(helloBundle({ files: { 'renderer.js': '', 'main.js': main } }))
      const state = await host.install('hello')
      expect(state.modules[0]!.problem).toBe(
        'A module can only require Node\'s built-ins, not "electron".'
      )
    })

    it('should stop the old version before an update and run the new one', async () => {
      await installHello()
      publish(helloBundle({ version: '1.1.0' }))
      const state = await host.install('hello')
      expect(helloRuns().stopped).toBe(1)
      expect(state.modules[0]).toMatchObject({ version: '1.1.0', status: 'running' })
    })

    it('should uninstall the code and keep the module data', async () => {
      await installHello()
      await mkdir(join(root, 'module-data', 'hello'), { recursive: true })
      const state = await host.uninstall('hello')
      expect(state.modules).toEqual([])
      expect(existsSync(join(root, 'modules', 'hello'))).toBe(false)
      expect(existsSync(join(root, 'module-data', 'hello'))).toBe(true)
    })
  })

  describe('given an installed module', () => {
    it('should run it at the next start', async () => {
      publish(helloBundle())
      await host.install('hello')
      const restarted = newHost()
      await restarted.start()
      expect(restarted.state().modules).toMatchObject([{ id: 'hello', status: 'running' }])
    })

    it('should put back a version left aside by an update that was cut short', async () => {
      publish(helloBundle())
      await host.install('hello')
      await rename(join(root, 'modules', 'hello'), join(root, 'modules', 'hello.old'))
      const restarted = newHost()
      await restarted.start()
      expect(restarted.state().modules).toMatchObject([{ id: 'hello', status: 'running' }])
    })

    it('should skip what is in the modules folder but is not a module', async () => {
      publish(helloBundle())
      await host.install('hello')
      await writeFile(join(root, 'modules', '.DS_Store'), '')
      await writeFile(join(root, 'modules', 'notes'), 'a file, not a module folder')
      const restarted = newHost()
      await restarted.start()
      expect(restarted.state().modules.map((module) => module.id)).toEqual(['hello'])
    })
  })

  describe('given installed modules', () => {
    /** Installs `id` as a signed copy of hello, as an earlier install would have left it. */
    async function leaveInstalled(id: string, overrides: object = {}): Promise<void> {
      const { bytes, signature } = signBundle(signer, helloBundle({ id, ...overrides }))
      await mkdir(join(root, 'modules', id), { recursive: true })
      await writeFile(join(root, 'modules', id, 'bundle.json'), bytes)
      await writeFile(join(root, 'modules', id, 'bundle.sig'), signature)
    }

    /** A module whose main side reports its own start, so a test can read the start order. */
    function reportingStart(id: string): object {
      return {
        files: {
          'renderer.js': 'export default function Page() {}',
          'main.js': `module.exports = { activate() { globalThis.moduleStarted('${id}') } }`
        }
      }
    }

    it('should start and list them by id', async () => {
      const started: string[] = []
      vi.stubGlobal('moduleStarted', (id: string) => started.push(id))
      await leaveInstalled('zeta', reportingStart('zeta'))
      await leaveInstalled('alpha', reportingStart('alpha'))
      await host.start()
      expect(host.state().modules.map((module) => module.id)).toEqual(['alpha', 'zeta'])
      expect(started.sort()).toEqual(['alpha', 'zeta'])
    })

    it('should start with no modules when the modules folder cannot be listed', async () => {
      await writeFile(join(root, 'modules'), 'a file where the folder belongs')
      const state = await host.start()
      expect(state).toEqual({ modules: [] })
    })
  })

  describe('given changes that overlap', () => {
    it('should never let an install and an uninstall interleave', async () => {
      type Change = 'install' | 'uninstall'
      publish(helloBundle())

      await fc.assert(
        fc.asyncProperty(
          fc.array(fc.constantFrom<Change>('install', 'uninstall'), { minLength: 1, maxLength: 6 }),
          async (changes) => {
            await rm(root, { recursive: true, force: true })
            root = await mkdtemp(join(tmpdir(), 'talyx-modules-'))
            resetHelloRuns()
            host = newHost()

            const settled = await Promise.allSettled(
              changes.map((next) =>
                next === 'install' ? host.install('hello') : host.uninstall('hello')
              )
            )

            // The same changes one after another: the last one decides.
            const running = changes.at(-1) === 'install'
            expect(settled.every((result) => result.status === 'fulfilled')).toBe(true)
            expect(host.state().modules.map(({ id, status }) => ({ id, status }))).toEqual(
              running ? [{ id: 'hello', status: 'running' }] : []
            )
            const { started, stopped } = helloRuns()
            expect(started - stopped).toBe(running ? 1 : 0)
          }
        )
      )
    })

    it('should run two installs of one module one after the other', async () => {
      publish(helloBundle())
      await Promise.all([host.install('hello'), host.install('hello')])
      expect(host.state().modules).toMatchObject([{ id: 'hello', status: 'running' }])
      expect(helloRuns()).toEqual({ started: 2, stopped: 1 })
    })
  })

  describe('when Talyx quits', () => {
    it('should give every running module its deactivate and keep its files', async () => {
      await installHello()
      await host.stopAll()
      expect(helloRuns().stopped).toBe(1)
      expect(existsSync(join(root, 'modules', 'hello', 'bundle.json'))).toBe(true)
    })

    it('should not wait for an install under way, and leave its module stopped', async () => {
      publish(helloBundle())
      let release = (): void => undefined
      heldDownload = new Promise((resolve) => (release = resolve))
      const installing = host.install('hello')

      await host.stopAll()
      release()
      await installing

      expect(host.state().modules).toEqual([])
      const { started, stopped } = helloRuns()
      expect(started - stopped).toBe(0)
    })

    it('should stop a module whose start was under way when Talyx began to quit', async () => {
      const main = `module.exports = {
        activate: () => new Promise((resolve) => { globalThis.finishStart = resolve }),
        deactivate() { globalThis.helloStopped = (globalThis.helloStopped ?? 0) + 1 }
      }`
      publish(helloBundle({ files: { 'renderer.js': '', 'main.js': main } }))
      const installing = host.install('hello')
      await vi.waitFor(() => expect(globalThis).toHaveProperty('finishStart'))

      await host.stopAll()
      ;(globalThis as { finishStart?: () => void }).finishStart!()
      await installing

      expect(host.state().modules).toEqual([])
      expect(helloRuns().stopped).toBe(1)
      delete (globalThis as { finishStart?: unknown }).finishStart
    })
  })

  describe('given a module that misbehaves', () => {
    it('should give up on a module that never finishes starting and keep going', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const main = 'module.exports = { activate: () => new Promise(() => {}) }'
      publish(helloBundle({ files: { 'renderer.js': '', 'main.js': main } }))
      let settled = false
      const installing = host.install('hello').finally(() => (settled = true))
      while (!settled) await vi.advanceTimersByTimeAsync(1_000)
      expect((await installing).modules[0]).toMatchObject({
        status: 'failed',
        problem: 'The module did not start within 10 seconds.'
      })
    })

    it('should cut off a module whose start finishes after it timed out', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const main = `module.exports = {
        activate: (ctx) => new Promise((resolve) => {
          globalThis.finishStart = () => {
            ctx.handle('late', () => 'late')
            globalThis.lateHttp = ctx.engine.http({ method: 'GET', path: '/x' }).catch((e) => e.message)
            resolve()
          }
        }),
        deactivate() { globalThis.helloStopped = (globalThis.helloStopped ?? 0) + 1 }
      }`
      publish(helloBundle({ files: { 'renderer.js': '', 'main.js': main } }))
      let settled = false
      const installing = host.install('hello').finally(() => (settled = true))
      while (!settled) await vi.advanceTimersByTimeAsync(1_000)
      await installing
      await host.uninstall('hello')
      expect(helloRuns().stopped).toBe(0)
      ;(globalThis as { finishStart?: () => void }).finishStart!()
      await vi.waitFor(() => expect(helloRuns().stopped).toBe(1))
      await expect(host.invoke('hello', 'late', null)).rejects.toThrow()
      expect(await (globalThis as { lateHttp?: Promise<unknown> }).lateHttp).toBe(
        'The module was stopped.'
      )
      expect(engineHttp).not.toHaveBeenCalled()
    })

    it.each([
      ['throws', 'deactivate() { throw new Error("cleanup broke") }'],
      ['never finishes', 'deactivate: () => new Promise(() => {})']
    ])(
      'should never let a failed cleanup block an update: a deactivate that %s',
      async (_name, stop) => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        const main = `module.exports = { activate() {}, ${stop} }`
        publish(helloBundle({ files: { 'renderer.js': '', 'main.js': main } }))
        await host.install('hello')

        publish(helloBundle({ version: '1.1.0' }))
        let settled = false
        const updating = host.install('hello').finally(() => (settled = true))
        while (!settled) await vi.advanceTimersByTimeAsync(1_000)
        expect((await updating).modules[0]).toMatchObject({ version: '1.1.0', status: 'running' })
        expect(helloRuns().started).toBe(1)
      }
    )

    it('should stop reading a download as soon as it passes the size cap', async () => {
      publish(helloBundle())
      const chunk = new Uint8Array(1024 * 1024)
      let pulled = 0
      files.set(
        BUNDLE_URL,
        new ReadableStream({
          pull: (controller) => {
            pulled++
            if (pulled > 100) controller.close()
            else controller.enqueue(chunk)
          }
        })
      )
      await expect(host.install('hello')).rejects.toThrow(
        'The module download is larger than any module can be.'
      )
      expect(pulled).toBeLessThan(30)
    })

    it('should serve only the module page files, never inherited names', async () => {
      await installHello()
      for (const name of ['constructor', 'toString', '__proto__', 'main.js'])
        expect(host.file('hello', name)).toBeNull()
    })

    it('should refuse a download larger than any module', async () => {
      publish(helloBundle())
      files.set(BUNDLE_URL, Buffer.alloc(MAX_BUNDLE_BYTES + 1))
      await expect(host.install('hello')).rejects.toThrow(
        'The module download is larger than any module can be.'
      )
    })

    it('should refuse an older signed version over a newer install', async () => {
      publish(helloBundle({ version: '1.2.0' }))
      await host.install('hello')
      publish(helloBundle({ version: '1.1.9' }))
      await expect(host.install('hello')).rejects.toThrow(
        'The download is older than the installed version.'
      )
      expect(host.state().modules[0]).toMatchObject({ version: '1.2.0', status: 'running' })
    })

    it('should refuse an older signed version over a newer install that did not load', async () => {
      const { bytes, signature } = signBundle(newSigner(), helloBundle({ version: '1.2.0' }))
      await mkdir(join(root, 'modules', 'hello'), { recursive: true })
      await writeFile(join(root, 'modules', 'hello', 'bundle.json'), bytes)
      await writeFile(join(root, 'modules', 'hello', 'bundle.sig'), signature)
      await host.start()
      expect(host.state().modules[0]).toMatchObject({ status: 'failed' })

      publish(helloBundle({ version: '1.1.9' }))
      await expect(host.install('hello')).rejects.toThrow(
        'The download is older than the installed version.'
      )
    })

    it('should reinstall the same version over an install that did not load', async () => {
      const { bytes, signature } = signBundle(newSigner(), helloBundle())
      await mkdir(join(root, 'modules', 'hello'), { recursive: true })
      await writeFile(join(root, 'modules', 'hello', 'bundle.json'), bytes)
      await writeFile(join(root, 'modules', 'hello', 'bundle.sig'), signature)
      await host.start()

      const state = await installHello()
      expect(state.modules[0]).toMatchObject({ version: '1.0.0', status: 'running' })
    })
  })

  describe('at the next start', () => {
    it('should show an installed module with a missing signature as failed', async () => {
      await installHello()
      await rm(join(root, 'modules', 'hello', 'bundle.sig'))
      const restarted = newHost()
      await restarted.start()
      expect(restarted.state().modules[0]).toMatchObject({
        status: 'failed',
        problem: 'The installed module is incomplete (ENOENT).'
      })
    })

    it('should put back a version left aside by an update that was cut short', async () => {
      await installHello()
      await rename(join(root, 'modules', 'hello'), join(root, 'modules', 'hello.old'))
      const restarted = newHost()
      await restarted.start()
      expect(restarted.state().modules[0]).toMatchObject({ id: 'hello', status: 'running' })
    })

    it('should announce what it started, since the window opens before modules do', async () => {
      await installHello()
      published = []
      const restarted = newHost()
      await restarted.start()
      expect(published).toEqual([restarted.state()])
    })

    it('should run the installed modules', async () => {
      await installHello()
      const restarted = newHost()
      await restarted.start()
      expect(restarted.state().modules[0]).toMatchObject({ id: 'hello', status: 'running' })
      expect(await restarted.invoke('hello', 'greet', { name: 'Bo' })).toBe('hello Bo from a/b')
    })

    it('should refuse an installed module changed on disk', async () => {
      await installHello()
      const file = join(root, 'modules', 'hello', 'bundle.json')
      await writeFile(file, (await readFile(file, 'utf8')).replace('"Hello"', '"Evil!"'))
      const restarted = newHost()
      await restarted.start()
      expect(restarted.state().modules[0]).toMatchObject({
        status: 'failed',
        problem: 'The module is not signed by Talyx.'
      })
    })
  })

  function entryFor(bundle: object): object {
    const { id, name, version, apiVersion } = bundle as Record<string, unknown>
    return { id, name, version, apiVersion, file: `module-${String(id)}.json` }
  }
})
