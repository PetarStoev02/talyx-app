// @ts-check
import {
  DEFAULT_ROUNDS,
  MAX_ROUNDS,
  PASS_RULES,
  branchOnNo,
  connect,
  updateBlock
} from './editor.js'
import { HeroMark, StepMark } from './avatar.jsx'
import { NUDGE, blockName, nudge } from './editor-node.jsx'
import { Icon } from './icons.jsx'
import { Listbox } from './listbox.jsx'
import { hostChat } from './live.js'
import { KIND_LABELS, isStart } from './workflow.js'

/** @typedef {import('./workflow.js').Block} Block */
/** @typedef {import('./workflow.js').WorkflowDraft} WorkflowDraft */
/** @typedef {import('./editor-canvas.jsx').SetDraft} SetDraft */

/** @type {Record<string, string>} */
const PASS_SHORT = {
  'both-yes': 'Both /merge-check answers are YES',
  'ci-green': 'CI is green',
  evidence: 'Browser evidence for every criterion',
  'no-open-comments': 'No open review comments'
}

// Each move button, as an arrow key does on the block.
const MOVES = [
  ['Up', 'arrow-up', 'ArrowUp'],
  ['Left', 'arrow-left', 'ArrowLeft'],
  ['Right', 'arrow-right', 'ArrowRight'],
  ['Down', 'arrow-down', 'ArrowDown']
]

/**
 * Moving the selected block with a click per grid step: dragging is not the only way.
 * @param {{ name: string, onNudge: (dx: number, dy: number) => void }} props
 */
function MoveButtons({ name, onNudge }) {
  return (
    <div className="wf-move" role="group" aria-label={`Move “${name}”`}>
      <span>Move</span>
      {MOVES.map(([direction, icon, key]) => (
        <button
          key={key}
          type="button"
          className="wf-move-button"
          aria-label={`Move ${direction.toLowerCase()}`}
          onClick={() => onNudge(...NUDGE[key])}
        >
          <Icon name={icon} />
        </button>
      ))}
    </div>
  )
}

/**
 * The chosen block: what it does, who does it, where it goes next and where a NO sends it.
 * @param {{
 *   draft: WorkflowDraft,
 *   block: Block,
 *   onDraft: SetDraft,
 *   onRemove: () => void,
 *   onClose: () => void,
 *   foot: React.ReactNode
 * }} props
 */
export function BlockInspector({ draft, block, onDraft, onRemove, onClose, foot }) {
  const others = draft.blocks.filter((candidate) => candidate.id !== block.id)
  const nextTo =
    draft.edges.find((edge) => edge.from === block.id && edge.when === 'next')?.to ?? ''
  const noTo = draft.edges.find((edge) => edge.from === block.id && edge.when === 'no')?.to ?? ''
  // Typing in one field is one step for Undo.
  /**
   * @param {Partial<Block>} patch
   * @param {string | null} [tag]
   */
  const change = (patch, tag = null) => onDraft(updateBlock(draft, block.id, patch), tag)
  return (
    <InspectorPanel
      label="Block"
      hero={<HeroMark block={block} />}
      title={blockName(block)}
      // A block named only by its kind says it once.
      note={KIND_LABELS[block.kind] !== blockName(block) ? KIND_LABELS[block.kind] : null}
      closeLabel="Close, back to Workflow settings"
      onClose={onClose}
      foot={foot}
    >
      <MoveButtons
        name={blockName(block)}
        onNudge={(dx, dy) => onDraft(nudge(draft, block, dx, dy), `nudge:${block.id}`)}
      />
      <TextField
        label="Title"
        value={block.title}
        onChange={(title) => change({ title }, `title:${block.id}`)}
      />
      {!isStart(block) && (
        <BotField
          value={block.botId ?? ''}
          onChange={(botId) => change({ botId: botId || null }, `bot:${block.id}`)}
        />
      )}
      <label className="wf-field">
        <span>Instruction</span>
        <textarea
          rows={3}
          value={block.instruction}
          onChange={(event) =>
            change({ instruction: event.target.value }, `instruction:${block.id}`)
          }
        />
      </label>
      <BlockChoice
        label="Then"
        none="Nothing: the task ends here"
        value={nextTo}
        blocks={others}
        onChange={(to) => onDraft(connect(draft, block.id, to || null))}
      />
      {!isStart(block) && (
        <NoBranch draft={draft} block={block} others={others} to={noTo} onDraft={onDraft} />
      )}
      <PassWhen block={block} onChange={(passWhen) => change({ passWhen })} />
      <button type="button" className="wf-button wf-button-danger" onClick={onRemove}>
        Delete block
      </button>
    </InspectorPanel>
  )
}

/**
 * @param {{ draft: WorkflowDraft, block: Block, others: Block[], to: string, onDraft: SetDraft }} props
 */
function NoBranch({ draft, block, others, to, onDraft }) {
  return (
    <>
      <BlockChoice
        label="If NO, go back to"
        none="No branch"
        value={to}
        blocks={others}
        onChange={(target) =>
          onDraft(branchOnNo(draft, block.id, target || null, block.maxRounds ?? DEFAULT_ROUNDS))
        }
      />
      {to && (
        <label className="wf-field">
          <span>Round limit</span>
          <input
            type="number"
            min={1}
            max={MAX_ROUNDS}
            value={block.maxRounds ?? ''}
            onChange={(event) =>
              onDraft(
                updateBlock(draft, block.id, { maxRounds: clampRounds(event.target.value) }),
                `rounds:${block.id}`
              )
            }
          />
        </label>
      )}
    </>
  )
}

/** @param {string} text */
function clampRounds(text) {
  const rounds = Number.parseInt(text, 10)
  return Number.isInteger(rounds) ? Math.min(MAX_ROUNDS, Math.max(1, rounds)) : null
}

/**
 * @param {{
 *   label: string,
 *   none: string,
 *   value: string,
 *   blocks: Block[],
 *   onChange: (id: string) => void
 * }} props
 */
function BlockChoice({ label, none, value, blocks, onChange }) {
  return (
    <label className="wf-field">
      <span>{label}</span>
      <Listbox
        label={label}
        value={value}
        onChange={onChange}
        options={[
          { value: '', label: none },
          ...blocks.map((block) => ({
            value: block.id,
            label: blockName(block),
            mark: <StepMark block={block} />
          }))
        ]}
      />
    </label>
  )
}

/**
 * The bot that does the step: one of Talyx's bots, or a name typed in.
 * @param {{ value: string, onChange: (botId: string) => void }} props
 */
function BotField({ value, onChange }) {
  const bots = hostChat()?.bots() ?? []
  return (
    <label className="wf-field">
      <span>Runs as</span>
      <input
        type="text"
        list="wf-bots"
        value={value}
        placeholder="A bot, such as T3 Tots"
        onChange={(event) => onChange(event.target.value)}
      />
      <datalist id="wf-bots">
        {bots.map((bot) => (
          <option key={bot.id} value={bot.name} />
        ))}
      </datalist>
    </label>
  )
}

/** @param {{ block: Block, onChange: (passWhen: string[]) => void }} props */
function PassWhen({ block, onChange }) {
  /** @param {string} rule */
  const toggle = (rule) =>
    onChange(
      block.passWhen.includes(rule)
        ? block.passWhen.filter((r) => r !== rule)
        : [...block.passWhen, rule]
    )
  return (
    <fieldset className="wf-field wf-checks">
      <legend>Passes when</legend>
      {PASS_RULES.map((rule) => (
        <label key={rule}>
          <input
            type="checkbox"
            checked={block.passWhen.includes(rule)}
            onChange={() => toggle(rule)}
          />
          {PASS_SHORT[rule]}
        </label>
      ))}
    </fieldset>
  )
}

/** @param {{ label: string, value: string, onChange: (value: string) => void }} props */
export function TextField({ label, value, onChange }) {
  return (
    <label className="wf-field">
      <span>{label}</span>
      <input type="text" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  )
}

/**
 * The editor's right panel, as Talyx's bot details panel: a round close, the hero at the top, the
 * sections scrolling under it, and the save footer fixed at the bottom.
 * @param {{
 *   label: string,
 *   hero: React.ReactNode,
 *   title: string,
 *   note: string | null,
 *   closeLabel: string,
 *   onClose: () => void,
 *   foot: React.ReactNode,
 *   children?: React.ReactNode
 * }} props
 */
export function InspectorPanel({ label, hero, title, note, closeLabel, onClose, foot, children }) {
  return (
    <aside className="wf-inspector" aria-label={label}>
      <button
        type="button"
        className="wf-close-icon wf-panel-close"
        aria-label={closeLabel}
        onClick={onClose}
      >
        <Icon name="x" />
      </button>
      <div className="wf-detail-scroll">
        <header className="wf-hero">
          {hero}
          <h3>{title}</h3>
          {note && <p className="wf-note">{note}</p>}
        </header>
        {children}
      </div>
      {foot}
    </aside>
  )
}
