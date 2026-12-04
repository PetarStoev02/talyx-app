// @ts-check
import { StepMark } from './avatar.jsx'
import { hostChat } from './live.js'
import { useTip } from './tip.jsx'
import { KIND_LABELS } from './workflow.js'

/** @typedef {import('./live.js').Bot} Bot */

/**
 * A block in the palette: a kind, or a bot from the roster already set to run as that bot.
 * @typedef {{ key: string, kind: string, title: string, hint: string, botId?: string }} PaletteEntry
 */

export const DRAG_TYPE = 'application/x-workflows-block'

const STEP_KINDS = ['thread', 'command', 'evidence', 'approval', 'notify', 'merge']
/** @type {Record<string, string>} */
const KIND_HINTS = {
  'start-github': 'Yours, across repos',
  'start-task': 'Research, writing, anything',
  bot: 'Type the bot’s name',
  thread: 'Worktree, opens a PR',
  command: '/merge-check and others',
  evidence: 'Test in the T3 browser',
  approval: 'Waits for you',
  notify: 'Unread mark and a message',
  merge: 'Closes the issue'
}

/**
 * The palette's groups as the mockup has them: where a run starts, the bots from your roster
 * (each a Bot block already set to run as that bot), then the steps.
 * @param {Bot[]} bots
 */
function paletteGroups(bots) {
  /** @param {string} kind @returns {PaletteEntry} */
  const kindItem = (kind) => ({ key: kind, kind, title: KIND_LABELS[kind], hint: KIND_HINTS[kind] })
  return [
    { heading: 'Start from', items: [kindItem('start-github'), kindItem('start-task')] },
    {
      heading: 'Bots',
      aside: bots.length > 0 ? 'from your roster' : null,
      items: [
        ...bots.map((bot) => ({
          key: `bot:${bot.id}`,
          kind: 'bot',
          title: bot.name,
          botId: bot.name,
          hint: bot.manager ? 'Reads, routes, briefs you' : 'Any bot can be a step'
        })),
        { ...kindItem('bot'), title: bots.length > 0 ? 'Another bot' : KIND_LABELS.bot }
      ]
    },
    { heading: 'Steps', items: STEP_KINDS.map(kindItem) }
  ]
}

/**
 * The blocks to drag onto the canvas (or click to add).
 * @param {{ onAdd: (item: PaletteEntry) => void }} props
 */
export function Palette({ onAdd }) {
  const groups = paletteGroups(hostChat()?.bots() ?? [])
  return (
    <aside className="wf-palette" aria-label="Blocks">
      <p className="wf-note">
        Drag a block onto the canvas, or click to add it. Drop it on a line to add it in between.
      </p>
      {groups.map((group) => (
        <section key={group.heading}>
          <h3 className="wf-heading">
            <span>{group.heading}</span>
            {group.aside && <span>{group.aside}</span>}
          </h3>
          <ul>
            {group.items.map((item) => (
              <li key={item.key}>
                <PaletteItem item={item} onAdd={onAdd} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </aside>
  )
}

/**
 * One block to drag or click; its full name and hint show in a tooltip, as the row may cut them.
 * @param {{ item: PaletteEntry, onAdd: (item: PaletteEntry) => void }} props
 */
function PaletteItem({ item, onAdd }) {
  const { id, trigger, tip } = useTip(
    <>
      <strong>{item.title}</strong> {item.hint}
    </>
  )
  return (
    <>
      <button
        type="button"
        className="wf-palette-item"
        draggable
        aria-describedby={id}
        {...trigger}
        onDragStart={(event) => {
          trigger.onPointerDown()
          event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(item))
        }}
        onClick={() => onAdd(item)}
      >
        <span className="wf-flow-icon">
          <StepMark block={item} />
        </span>
        <span className="wf-flow-text">
          <span className="wf-block-title">{item.title}</span>
          <span className="wf-block-text">{item.hint}</span>
        </span>
      </button>
      {tip}
    </>
  )
}

/**
 * What was dragged from the palette; anything else dropped on the canvas is ignored.
 * @param {string} data
 * @returns {PaletteEntry | null}
 */
export function paletteItem(data) {
  try {
    const item = JSON.parse(data)
    return typeof item?.kind === 'string' ? item : null
  } catch {
    return null
  }
}
