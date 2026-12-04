import { useEffect } from 'react'
import { Toaster } from 'sonner'
import { AppShell } from '@widgets/app-shell'
import { AgentsPage } from '@pages/agents'
import { SettingsPage } from '@pages/settings'
import { UsagePage } from '@pages/usage'
import { SettingsNav } from '@widgets/settings-nav'
import { UsageNav } from '@widgets/usage'
import { Roster, RosterAdd, RosterRefresh } from '@widgets/roster'
import { TooltipProvider } from '@shared/ui/tooltip'
import { MANAGER } from '@features/bots/details'
import { useRoster } from '@features/bots/store'
import { useNavigation } from '@features/modules/store'
import {
  attachDouble,
  chat,
  providers,
  rosterBackend
} from '../../../tests/fixtures/roster/engineDouble'

export type DemoView = 'chat' | 'cards' | 'details' | 'room'

// Before the first render: the in-memory engine the demo's pages talk to.
attachDouble()

function showScene(scene: DemoView) {
  const { select, editProfile } = useRoster.getState()
  if (scene === 'room') return select({ kind: 'room', id: 'team-room' })
  if (scene === 'cards') return select({ kind: 'bot', id: 'developer' })
  select({ kind: 'bot', id: scene === 'details' ? 'analyst' : MANAGER })
  if (scene === 'details') editProfile('analyst')
}

/**
 * The real app shell on the roster fixture's in-memory engine, opened on a landing-page scene:
 * Agents, Settings and Usage as the app has them with no module installed.
 */
export function DemoApp({ scene }: { scene: DemoView }) {
  const currentView = useNavigation((s) => s.currentView)
  const navigate = useNavigation((s) => s.navigate)
  useEffect(() => showScene(scene), [scene])

  const page =
    currentView === 'settings' ? (
      <SettingsPage providers={providers} roster={rosterBackend} chat={chat} />
    ) : currentView === 'usage' ? (
      <UsagePage providers={providers} />
    ) : (
      <AgentsPage chat={chat} roster={rosterBackend} />
    )
  const sidebar =
    currentView === 'settings' ? (
      <SettingsNav />
    ) : currentView === 'usage' ? (
      <UsageNav />
    ) : undefined

  return (
    <TooltipProvider>
      <AppShell
        titleEnd={sidebar ? null : <RosterAdd />}
        footerEnd={<RosterRefresh backend={rosterBackend} />}
        roster={
          <Roster
            backend={rosterBackend}
            models={chat.models}
            onSelect={() => void navigate('agents')}
          />
        }
        sidebar={sidebar}
      >
        <main key={currentView} className="animate-arrive min-h-0 flex-1 overflow-hidden">
          {page}
        </main>
      </AppShell>
      <Toaster position="top-right" closeButton />
    </TooltipProvider>
  )
}
