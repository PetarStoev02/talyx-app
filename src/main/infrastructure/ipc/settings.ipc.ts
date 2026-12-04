import { UserSettingsPartialSchema } from '@contract/channels'
import { settingsStore } from '../storage/SettingsStore'
import { setLaunchAtLogin, systemLoginItemDeps } from '../system/loginItem'
import { handle } from './handle'
import { validateInput } from './validation'

export function registerSettingsIpc(): void {
  handle('settings:get', () => settingsStore.store)

  handle('settings:set', async (_event, rawPartial: unknown) => {
    const partial = validateInput(UserSettingsPartialSchema, rawPartial)
    // The OS goes first: when it refuses, nothing is saved and the caller sees the failure.
    // What is saved is what the OS reports, which can differ from what was asked for.
    if (partial.launchAtLogin !== undefined) {
      partial.launchAtLogin = await setLaunchAtLogin(partial.launchAtLogin, systemLoginItemDeps())
    }
    settingsStore.set(partial)
    return settingsStore.store
  })
}
