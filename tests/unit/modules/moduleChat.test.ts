import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useRoster } from '../../../src/renderer/src/features/bots/store'
import { useChat } from '../../../src/renderer/src/features/chat/store'
import type { ChatActions } from '../../../src/renderer/src/features/chat/chat'
import { ModuleChatError, moduleChat } from '../../../src/renderer/src/app/providers/moduleChat'
import { matchName } from '../../../src/renderer/src/features/bots/look'

const bot = (name: string, display_name?: string): object => ({ meta: {}, name, display_name })

describe('a module page talking to the bots', () => {
  let send: ReturnType<typeof vi.fn>
  let recent: ReturnType<typeof vi.fn>
  let open: ReturnType<typeof vi.fn>
  let connected: boolean
  const chat = moduleChat(() =>
    connected ? ({ send, recent, open } as unknown as ChatActions) : null
  )

  beforeEach(() => {
    connected = true
    send = vi.fn(async () => true)
    recent = vi.fn(async () => ['[run acme/api#7] step=plan'])
    open = vi.fn(async () => undefined)
    useRoster.setState({
      snapshot: {
        bots: [bot('default', 'Talyx'), bot('t3-tots', 'T3 Tots')],
        folders: [],
        rooms: [],
        roomFolders: {},
        roomPins: [],
        itemOrder: {}
      } as never
    })
    useChat.setState({ chats: {} } as never)
  })

  it('should list the bots by the names you know them by, marking Talyx', () => {
    expect(chat.bots().map(({ id, name, manager }) => ({ id, name, manager }))).toEqual([
      { id: 'default', name: 'Talyx', manager: true },
      { id: 't3-tots', name: 'T3 Tots', manager: false }
    ])
  })

  it("should give each bot its avatar's look: Talyx its own block, the others their saved one", () => {
    useRoster.setState({
      snapshot: {
        ...useRoster.getState().snapshot,
        bots: [bot('default', 'Talyx'), { ...bot('t3-tots'), meta: { shape: 'slab', color: 3 } }]
      } as never
    })
    expect(chat.bots().map((known) => known.look)).toEqual([
      { shape: 'talyx', hue: 0, faces: true },
      { shape: 'slab', hue: 3, faces: true }
    ])
  })

  it('should give a bot with no saved look the one its name picks, as the roster shows it', () => {
    const [, plain] = chat.bots()
    expect(plain.look).toEqual({ ...matchName('t3-tots'), faces: true })
  })

  it("should send through the bot's chat, waiting behind a turn the bot is in", async () => {
    await chat.send('default', 'Start a Workflows run for acme/api#7')
    expect(send).toHaveBeenCalledWith('default', {
      text: 'Start a Workflows run for acme/api#7',
      images: [],
      whenBusy: 'queue',
      replaces: null
    })
  })

  it("should find the bot's existing chat before the first send, and not again after", async () => {
    await chat.send('default', 'first')
    expect(open).toHaveBeenCalledWith('default', null)
    expect(open.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0])
    useChat.setState({ chats: { default: { sessionId: 's1' } } } as never)
    open.mockClear()
    await chat.send('default', 'second')
    expect(open).not.toHaveBeenCalled()
  })

  it('should read the bot’s newest replies, with the limit kept in bounds', async () => {
    expect(await chat.replies('t3-tots', 10_000)).toEqual(['[run acme/api#7] step=plan'])
    expect(recent).toHaveBeenCalledWith('t3-tots', 200)
  })

  describe('following a reply as it streams', () => {
    const reply = (
      id: string,
      text: string,
      streaming = false,
      sender: object | null = null
    ): object => ({
      kind: 'bot',
      id,
      text,
      streaming,
      error: null,
      stopped: false,
      sender
    })
    const hold = (profile: string, items: object[], running = false): void =>
      useChat.setState({
        chats: { ...useChat.getState().chats, [profile]: { transcript: { items, running } } }
      } as never)

    const asked = (id: string, text = 'Build a workflow'): object => ({
      kind: 'user',
      id,
      text,
      images: []
    })
    const earlier = [asked('u0', 'earlier'), reply('r0', 'old answer')]

    it('should report the reply to the message sent each time it grows, and when it ends', () => {
      hold('default', [...earlier, asked('u1')])
      const seen: unknown[] = []
      const stop = chat.watch('default', (update) => seen.push(update))
      hold('default', [...earlier, asked('u1'), reply('r1', '**Intake**', true)], true)
      hold(
        'default',
        [...earlier, asked('u1'), reply('r1', '**Intake** then **Build**', true)],
        true
      )
      hold('default', [...earlier, asked('u1'), reply('r1', '**Intake** then **Build**')])
      stop()
      expect(seen).toEqual([
        { text: '**Intake**', streaming: true, error: null, stopped: false },
        { text: '**Intake** then **Build**', streaming: true, error: null, stopped: false },
        { text: '**Intake** then **Build**', streaming: false, error: null, stopped: false }
      ])
    })

    it('should never take the answer to an earlier message for it, even after a reload', () => {
      hold('default', [...earlier, asked('local-1')])
      const onUpdate = vi.fn()
      const stop = chat.watch('default', onUpdate)
      // The reload gives every row its stored id.
      hold('default', [asked('s0', 'earlier'), reply('s1', 'old answer'), asked('s2')])
      stop()
      expect(onUpdate).not.toHaveBeenCalled()
    })

    it('should report at once a reply that began before watching started', () => {
      hold('default', [...earlier, asked('u1'), reply('r1', 'Here is', true)], true)
      const onUpdate = vi.fn()
      chat.watch('default', onUpdate)()
      expect(onUpdate).toHaveBeenCalledWith({
        text: 'Here is',
        streaming: true,
        error: null,
        stopped: false
      })
    })

    it('should report the turn still streaming while it runs, past text before a tool call', () => {
      hold('default', [asked('u1')])
      const seen: unknown[] = []
      const stop = chat.watch('default', (update) => seen.push(update))
      hold('default', [asked('u1'), reply('r1', 'Let me look.')], true)
      hold('default', [asked('u1'), reply('r1', 'Let me look.'), reply('r2', 'Done.')], true)
      hold('default', [asked('u1'), reply('r1', 'Let me look.'), reply('r2', 'Done.')])
      stop()
      expect(seen).toEqual([
        { text: 'Let me look.', streaming: true, error: null, stopped: false },
        { text: 'Done.', streaming: true, error: null, stopped: false },
        { text: 'Done.', streaming: false, error: null, stopped: false }
      ])
    })

    it('should report only the turn that answers a message sent while the bot was busy', async () => {
      const busy = [...earlier, asked('u1', 'still going'), reply('r1', 'Working', true)]
      hold('default', busy, true)
      await chat.send('default', 'Build a workflow')
      const queued = [...busy, asked('u2')]
      hold('default', queued, true)
      const seen: unknown[] = []
      const stop = chat.watch('default', (update) => seen.push(update))
      // The busy turn's last words land after the message waiting behind it.
      hold('default', [...queued, reply('r2', 'Working, done.', true)], true)
      const ended = [...queued, reply('r2', 'Working, done.')]
      hold('default', ended)
      hold('default', [...ended, reply('r3', '**Intake**', true)], true)
      hold('default', [...ended, reply('r3', '**Intake** then **Build**')])
      stop()
      expect(seen).toEqual([
        { text: '**Intake**', streaming: true, error: null, stopped: false },
        { text: '**Intake** then **Build**', streaming: false, error: null, stopped: false }
      ])
    })

    it('should report only the answering turn when opening the chat found the bot busy', async () => {
      const busy = [...earlier, asked('u1', 'a task'), reply('r1', 'Working', true)]
      open.mockImplementation(async () => hold('t3-tots', busy, true))
      await chat.send('t3-tots', 'Build a workflow')
      const queued = [...busy, asked('u2')]
      hold('t3-tots', queued, true)
      const seen: unknown[] = []
      const stop = chat.watch('t3-tots', (update) => seen.push(update))
      const ended = [...queued, reply('r2', 'Working, done.')]
      hold('t3-tots', ended)
      hold('t3-tots', [...ended, reply('r3', 'Planned', true)], true)
      hold('t3-tots', [...ended, reply('r3', 'Planned.')])
      stop()
      expect(seen).toEqual([
        { text: 'Planned', streaming: true, error: null, stopped: false },
        { text: 'Planned.', streaming: false, error: null, stopped: false }
      ])
    })

    it('should end the watch of a turn that ended with no words, saying so', async () => {
      await chat.send('default', 'Build a workflow')
      hold('default', [asked('u1')], true)
      const onUpdate = vi.fn()
      const stop = chat.watch('default', onUpdate)
      hold('default', [asked('u1')])
      stop()
      expect(onUpdate).toHaveBeenCalledExactlyOnceWith({
        text: '',
        streaming: false,
        error: 'The bot ended its turn without a reply.',
        stopped: false
      })
    })

    it('should say a reply was stopped before it finished', async () => {
      await chat.send('default', 'Build a workflow')
      const onUpdate = vi.fn()
      const stop = chat.watch('default', onUpdate)
      hold('default', [asked('u1'), reply('r1', 'Half')], true)
      hold('default', [asked('u1'), { ...reply('r1', 'Half'), stopped: true }])
      stop()
      expect(onUpdate).toHaveBeenLastCalledWith({
        text: 'Half',
        streaming: false,
        error: null,
        stopped: true
      })
    })

    it("should leave out other bots' chats and room members' replies", () => {
      hold('default', [asked('u1')])
      const onUpdate = vi.fn()
      const stop = chat.watch('default', onUpdate)
      hold('t3-tots', [asked('u9'), reply('r1', 'hello')])
      hold('default', [
        asked('u1'),
        reply('r2', 'from a member', false, { name: 'Ann', profile: 'ann' })
      ])
      stop()
      expect(onUpdate).not.toHaveBeenCalled()
    })

    it('should stop reporting once the page stops watching', () => {
      hold('default', [asked('u1')])
      const onUpdate = vi.fn()
      chat.watch('default', onUpdate)()
      hold('default', [asked('u1'), reply('r1', 'late')])
      expect(onUpdate).not.toHaveBeenCalled()
    })
  })

  it.each([
    [
      'watching a bot that does not exist',
      async () => chat.watch('nobody', () => undefined),
      'There is no bot named "nobody".'
    ],
    [
      'a bot that does not exist',
      () => chat.send('nobody', 'hi'),
      'There is no bot named "nobody".'
    ],
    ['an empty message', () => chat.send('default', '  '), 'A message is 1 to 20000 characters.'],
    [
      'a message far too long',
      () => chat.send('default', 'x'.repeat(20_001)),
      'A message is 1 to 20000 characters.'
    ],
    [
      'replies from a bot that does not exist',
      () => chat.replies('nobody'),
      'There is no bot named "nobody".'
    ]
  ])('should refuse %s', async (_, act, message) => {
    await expect(act()).rejects.toThrow(new ModuleChatError(message))
    expect(send).not.toHaveBeenCalled()
  })

  it('should say the engine is not there yet instead of sending nowhere', async () => {
    connected = false
    await expect(chat.send('default', 'hi')).rejects.toThrow(
      'Talyx is not connected to its engine yet.'
    )
  })

  it("should pass on the chat's own reason when a send fails", async () => {
    send = vi.fn(async () => {
      useChat.setState({
        chats: { default: { error: { key: 'chat.errorSend', detail: 'The engine is busy' } } }
      } as never)
      return false
    })
    await expect(chat.send('default', 'hi')).rejects.toThrow(ModuleChatError)
  })
})
