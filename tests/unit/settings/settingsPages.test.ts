import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openSettings } from '../../../src/renderer/src/features/settings/sections'
import { useSettingsSection } from '../../../src/renderer/src/features/settings/store'

describe('Settings pages', () => {
  describe('opening Settings from elsewhere', () => {
    beforeEach(() => useSettingsSection.setState({ section: 'general' }))

    it('should open Settings on the page asked for', () => {
      const navigate = vi.fn(async () => true)

      openSettings('providers', navigate)

      expect(useSettingsSection.getState().section).toBe('providers')
      expect(navigate).toHaveBeenCalledWith('settings')
    })
  })
})
