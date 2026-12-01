import { useEffect } from 'react'
import { useLanguage } from '@shared/lib/i18n'
import { MANAGER } from '@features/bots/details'
import { lookOf } from '@features/bots/look'
import { botTitle } from '@features/bots/roster'
import { useRoster } from '@features/bots/store'
import { useChat } from '@features/chat/store'
import type { ChatActions } from '@features/chat/chat'
import type { ModuleChat, ModuleReply } from '@contract/moduleHost'
import { provideModuleChat } from '@features/modules/host'
import { problemText } from '@shared/lib/problem'
import type { Problem } from '@shared/lib/problem'

export class ModuleChatError extends Error {
  override name = 'ModuleChatError'
}

// Far above any brief; a page cannot flood a chat.
const MAX_TEXT = 20_000
const DEFAULT_REPLIES = 40
const MAX_REPLIES = 200
const NO_REPLY = 'The bot ended its turn without a reply.'

// The app's chat right now; the module chat reads it on every call, so a reconnect needs no new host.
let current: ChatActions | null = null
// One count for the app: a second module chat (React's dev double effect) adds no listener.
let turns: ReturnType<typeof turnCounter> | null = null

/** Gives module pages the bots' chats, on whichever chat the app has now. */
export function useModuleChat(chat: ChatActions | null): void {
  useEffect(() => provideModuleChat(moduleChat(() => current)), [])
  useEffect(() => {
    current = chat
  }, [chat])
}

export function moduleChat(actions: () => ChatActions | null): Required<ModuleChat> {
  const connected = (): ChatActions => {
    const chat = actions()
    if (!chat) throw new ModuleChatError('Talyx is not connected to its engine yet.')
    return chat
  }
  const count = (turns ??= turnCounter())
  // Per bot, how many turns had started when the page's last message to it went: the turn that
  // answers it is the next to start, also when it waited behind a turn under way.
  const sent = new Map<string, number>()
  return {
    bots: () =>
      useRoster.getState().snapshot.bots.map((bot) => ({
        id: bot.name,
        name: botTitle(bot),
        manager: bot.name === MANAGER,
        // As the roster draws it: Talyx is its own block, the others their saved look.
        look: bot.name === MANAGER ? { shape: 'talyx', hue: 0, faces: true } : lookOf(bot)
      })),
    send: async (bot, text) => {
      const chat = connected()
      knownBot(bot)
      if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT)
        throw new ModuleChatError(`A message is 1 to ${MAX_TEXT} characters.`)
      // Opened first: opening a busy bot's chat starts counting the turn under way, which must
      // not pass for the turn that answers this message.
      await openChat(chat, bot)
      const before = count.of(bot).started
      const problem = await sendToBot(chat, bot, text)
      if (problem) throw new ModuleChatError(problemText(useLanguage.getState().t, problem))
      sent.set(bot, before)
    },
    replies: async (bot, limit = DEFAULT_REPLIES) => {
      const chat = connected()
      knownBot(bot)
      return chat.recent(bot, Math.min(Math.max(1, Math.floor(limit)), MAX_REPLIES))
    },
    watch: (bot, onUpdate) => {
      knownBot(bot)
      // One watch follows one send; a watch with no send of its own follows the newest message. A
      // send no watch took is followed by the next watch on that bot.
      const after = sent.get(bot) ?? null
      sent.delete(bot)
      let last = ''
      const report = (): void => {
        const reply = after === null ? replyToNewest(bot) : replyToSent(bot, count.of(bot), after)
        // By what it says, not its id: a reload gives the same reply a new id.
        const seen = JSON.stringify(reply)
        if (!reply || seen === last) return
        last = seen
        onUpdate(reply)
      }
      report()
      return useChat.subscribe(report)
    }
  }
}

// How many turns each bot's chat started and ended while Talyx watched it.
interface TurnCount {
  started: number
  ended: number
  running: boolean
}

// Counted on every change of the chats, so a turn that starts and ends between a send and its
// watch still counts. It lives as long as the module chat, which is the app's.
function turnCounter(): { of: (bot: string) => TurnCount } {
  const counts = new Map<string, TurnCount>()
  const of = (bot: string): TurnCount => {
    const running = useChat.getState().chats[bot]?.transcript?.running === true
    const was = counts.get(bot) ?? { started: 0, ended: 0, running: false }
    if (running === was.running) return was
    const now = running
      ? { ...was, started: was.started + 1, running }
      : { ...was, ended: was.ended + 1, running }
    counts.set(bot, now)
    return now
  }
  useChat.subscribe((state) => Object.keys(state.chats).forEach(of))
  return { of }
}

/**
 * The reply to the message sent after `after` turns had started: nothing until the turn that
 * answers it starts, so the end of a turn it waited behind is never taken for it. A turn that
 * ended with no words says so, so a page waits no longer.
 */
// ponytail: a turn under way when the message went can leave its last words after the message;
// while the answering turn streams, or when it ends with no words of its own, those words show.
// Marking where each turn's items begin would close it, if a page ever reads a wrong answer.
function replyToSent(bot: string, count: TurnCount, after: number): ModuleReply | null {
  if (count.started <= after) return null
  const reply = replyToNewest(bot)
  if (count.ended <= after || reply?.text.trim() || reply?.error || reply?.stopped) return reply
  return { text: '', streaming: false, error: NO_REPLY, stopped: false }
}

/**
 * The bot's own newest reply to the newest message in its chat, as Talyx holds it, or null while
 * that message has none. It streams while its turn runs: a turn's text before a tool call is not
 * its answer.
 */
function replyToNewest(bot: string): ModuleReply | null {
  const transcript = useChat.getState().chats[bot]?.transcript
  const items = transcript?.items ?? []
  // Not findLast: the website builds this file for ES2022.
  const asked = items.map((item) => item.kind).lastIndexOf('user')
  const reply = items
    .slice(asked + 1)
    .reverse()
    .find((item) => item.kind === 'bot' && item.sender === null)
  if (reply?.kind !== 'bot') return null
  const streaming = reply.streaming || transcript?.running === true
  return { text: reply.text, streaming, error: reply.error, stopped: reply.stopped }
}

/**
 * Sends `text` to the bot's chat for a caller that has no composer (a module's page, an agent):
 * behind an answer under way, never cutting into it. The chat's problem when it did not go.
 */
export async function sendToBot(
  chat: ChatActions,
  bot: string,
  text: string
): Promise<Problem | null> {
  await openChat(chat, bot)
  if (await chat.send(bot, { text, images: [], whenBusy: 'queue', replaces: null })) return null
  return useChat.getState().chats[bot]?.error ?? { key: 'chat.errorSend', detail: null }
}

// As the chat page does: find the bot's chat first, so a send goes there, not to a new one.
async function openChat(chat: ChatActions, bot: string): Promise<void> {
  if (!useChat.getState().chats[bot]?.sessionId) await chat.open(bot, null)
}

function knownBot(bot: unknown): void {
  if (!useRoster.getState().snapshot.bots.some((known) => known.name === bot))
    throw new ModuleChatError(`There is no bot named "${String(bot)}".`)
}
