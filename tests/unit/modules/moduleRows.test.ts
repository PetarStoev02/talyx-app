import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { moduleRows } from '../../../src/renderer/src/features/modules/rows'
import type { AvailableModule, ModulesState } from '../../../src/shared/modules'

const installed = (version: string): ModulesState => ({
  modules: [
    { id: 'hello', name: 'Hello', version, status: 'running', problem: null, styled: false }
  ]
})
const offered = (version: string, compatible = true): AvailableModule[] => [
  { id: 'hello', name: 'Hello', version, compatible }
]

describe('module rows', () => {
  it('should offer Install for a module that is not installed', () => {
    expect(moduleRows({ modules: [] }, offered('1.0.0'))[0]).toMatchObject({
      installed: null,
      action: 'install',
      offered: '1.0.0'
    })
  })

  it('should offer Update when the catalog has another version', () => {
    expect(moduleRows(installed('1.0.0'), offered('1.1.0'))[0]).toMatchObject({
      action: 'update',
      offered: '1.1.0'
    })
  })

  it.each([
    ['the installed version is current', offered('1.0.0')],
    ['the newer version needs another Talyx', offered('1.1.0', false)],
    ['the catalog is still loading', null]
  ])('should offer nothing when %s', (_case, available) => {
    expect(moduleRows(installed('1.0.0'), available)[0]).toMatchObject({
      installed: '1.0.0',
      action: null
    })
  })

  it('should leave out a module that is neither installed nor offered', () => {
    expect(moduleRows({ modules: [] }, [])).toEqual([])
  })
})

describe('module rows for several modules', () => {
  it('should show the installed modules and the ones the catalog offers', () => {
    const state = installed('1.0.0')
    const available = [...offered('1.0.0'), { ...offered('2.0.0')[0]!, id: 'later', name: 'Later' }]

    expect(moduleRows(state, available)).toMatchObject([
      { id: 'hello', installed: '1.0.0', action: null },
      { id: 'later', installed: null, action: 'install', offered: '2.0.0' }
    ])
  })
})

describe('module rows when a module is installed', () => {
  const catalog: AvailableModule[] = [
    { id: 'workflows', name: 'Workflows', version: '1.0.0', compatible: true },
    { id: 'hello', name: 'Hello', version: '1.0.0', compatible: true },
    { id: 'atlas', name: 'Atlas', version: '1.0.0', compatible: true }
  ]
  const installing = (...ids: string[]): ModulesState => ({
    modules: catalog
      .filter((module) => ids.includes(module.id))
      .map(({ id, name, version }) => ({
        id,
        name,
        version,
        status: 'running',
        problem: null,
        styled: false
      }))
  })

  it.each([
    ['none is installed', installing()],
    ['the last one is installed', installing('workflows')],
    ['two are installed', installing('workflows', 'hello')],
    ['all are installed', installing('workflows', 'hello', 'atlas')]
  ])('should keep the rows in name order when %s', (_case, state) => {
    expect(moduleRows(state, catalog).map((row) => row.name)).toEqual([
      'Atlas',
      'Hello',
      'Workflows'
    ])
  })

  it('should never move the rows when a module is installed, whatever the catalog', () => {
    const id = fc.constantFrom('atlas', 'hello', 'workflows', 'zeta')
    const name = fc.constantFrom('Atlas', 'Hello', 'Workflows', 'aardvark')
    const version = fc.constantFrom('1.0.0', '1.1.0', '2.0.0')
    const listed = fc.uniqueArray(fc.record({ id, name, version, compatible: fc.boolean() }), {
      selector: (module) => module.id
    })
    // The installed ones, each maybe naming itself otherwise and at another version.
    const world = listed.chain((available) =>
      fc.record({
        available: fc.constant(available),
        installed: fc.subarray(available).chain((picked) =>
          fc.tuple(
            ...picked.map((module) =>
              fc.record({
                id: fc.constant(module.id),
                name: fc.oneof(fc.constant(module.name), name),
                version: fc.oneof(fc.constant(module.version), version)
              })
            )
          )
        )
      })
    )
    fc.assert(
      fc.property(world, ({ available, installed }) => {
        const rows = (state: ModulesState): string[] =>
          moduleRows(state, available).map((row) => row.id)
        const before = rows({ modules: [] })
        const after = rows({
          modules: installed.map(({ id, name, version }) => ({
            id,
            name,
            version,
            status: 'running',
            problem: null,
            styled: false
          }))
        })
        expect(after).toEqual(before)
      })
    )
  })

  it('should keep the catalog order when the installed module names itself otherwise', () => {
    const state = installing('workflows')
    state.modules[0] = { ...state.modules[0]!, name: 'Aardvark' }

    expect(moduleRows(state, catalog).map((row) => row.id)).toEqual(['atlas', 'hello', 'workflows'])
  })
})
