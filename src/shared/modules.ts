// What main tells the page about modules. A module is signed code that adds a page to Talyx; anyone
// can install it from Settings, and it runs only while its signature checks out.
// Must not import 'electron': it compiles in both the node and web tsconfigs.

/** The contract a module is built against. A module with another number is not loaded. */
export const MODULE_API_VERSION = 1

/** The scheme the page imports a module's files from (talyx-module://<id>/renderer.js). */
export const MODULE_SCHEME = 'talyx-module'

export type ModuleStatus = 'running' | 'failed' | 'incompatible'

export interface ModuleSummary {
  id: string
  name: string
  version: string
  status: ModuleStatus
  /** Why a module did not start; null while it runs. */
  problem: string | null
  /** Whether the module ships a stylesheet the page should link. */
  styled: boolean
}

export interface ModulesState {
  /** Installed modules. */
  modules: ModuleSummary[]
}

/** A module the latest release offers. */
export interface AvailableModule {
  id: string
  name: string
  version: string
  /** False when this Talyx cannot run that version. */
  compatible: boolean
}
