// @ts-check
import { KindIcon } from './icons.jsx'
import { botNamed, hostChat } from './live.js'
import { hostAvatars, lookHues, newWorkflowLook, savedLook, workflowLooks } from './looks.js'
import { shapeFaces, shapeTones } from './workflow-shapes.js'
import { usePageState } from './page-state.js'

/**
 * @typedef {import('./workflow.js').Block} Block
 * @typedef {import('./workflow.js').WorkflowDraft} WorkflowDraft
 * @typedef {import('./workflow.js').WorkflowLook} WorkflowLook
 * @typedef {import('talyx-module-host').ModuleBot} Bot
 * @typedef {Pick<Block, 'kind'> & { botId?: string | null }} StepLike A block, or a palette entry
 *   that becomes one: all a step's mark reads.
 */

// The blocks that are not a bot's work keep their icon: where a task starts, waits and merges.
const ICON_KINDS = ['start-github', 'start-task', 'approval', 'merge']

/**
 * One of Talyx's block avatars, plain (no face); null on a Talyx without them.
 * @param {{ look: Bot['look'], size: number }} props
 */
function Block({ look, size }) {
  const avatars = hostAvatars()
  if (!avatars) return null
  const { BlockAvatar } = avatars
  return <BlockAvatar shape={look.shape} hue={look.hue} size={size} face={false} />
}

/**
 * A workflow's mark: its shape in its hue, among all the workflows' looks.
 * @param {{ workflow: Pick<WorkflowDraft, 'id' | 'look'>, size?: number }} props
 */
export function WorkflowMark({ workflow, size = 18 }) {
  return <WorkflowShape look={useWorkflowLook(workflow)} size={size} />
}

/**
 * The look a workflow shows, among all of them (so default colors never repeat).
 * @param {Pick<WorkflowDraft, 'id' | 'look'>} workflow
 * @returns {WorkflowLook}
 */
export function useWorkflowLook(workflow) {
  const { board } = usePageState()
  const hueCount = lookHues().length
  const workflows = board.state === 'ready' ? board.value.workflows : []
  const known = workflows.some((candidate) => candidate.id === workflow.id)
  // A draft's own look, while you pick it; a saved workflow's as it stands among the others.
  return (
    savedLook(workflow.look, hueCount) ??
    (known ? workflowLooks(workflows, hueCount).get(workflow.id) : null) ??
    newWorkflowLook(workflows, hueCount)
  )
}

/**
 * A workflow's shape as an inline drawing in the bots' three tones of its hue.
 * @param {{ look: WorkflowLook, size: number }} props
 */
export function WorkflowShape({ look, size }) {
  const { viewBox, faces } = shapeFaces(look.shape)
  const tones = shapeTones(lookHues()[look.hue] ?? lookHues()[0])
  return (
    <svg className="wf-shape" width={size} height={size} viewBox={viewBox} aria-hidden="true">
      {faces.map((face, index) => (
        <polygon
          key={index}
          points={face.points}
          fill={tones[face.tone]}
          stroke={tones[face.tone]}
          strokeWidth="0.04"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  )
}

/**
 * The bot a step names, as Talyx shows it; null when it is not among your bots.
 * @param {StepLike | null | undefined} block
 */
export function stepBot(block) {
  if (!block?.botId) return null
  return botNamed(hostChat()?.bots() ?? [], block.botId)
}

/**
 * A bot's block; null without one (no host avatars, or a bot from an older Talyx).
 * @param {{ bot: Bot | null | undefined, size?: number }} props
 */
export function BotMark({ bot, size = 18 }) {
  if (!bot?.look) return null
  return <Block look={bot.look} size={size} />
}

/**
 * The name a step's bot goes by, as in Talyx's roster; the name the step gives when it is not one.
 * @param {Block} block
 */
export function botLabel(block) {
  return stepBot(block)?.name ?? block.botId
}

const HERO_SIZE = 64

/**
 * The large mark at the top of a step's or a task's panel, as a bot's details show the bot: the
 * block of the bot doing it (with its face, if it has one), else the step kind's icon.
 * @param {{ block: Block | null | undefined }} props
 */
export function HeroMark({ block }) {
  const avatars = hostAvatars()
  const bot = block && !ICON_KINDS.includes(block.kind) ? stepBot(block) : null
  if (bot?.look && avatars) {
    const { BlockAvatar } = avatars
    return (
      <BlockAvatar
        shape={bot.look.shape}
        hue={bot.look.hue}
        size={HERO_SIZE}
        face={bot.look.faces}
      />
    )
  }
  return <span className="wf-hero-icon">{block && <KindIcon kind={block.kind} />}</span>
}

/**
 * A step's mark on a card: the bot doing it, or the block kind's icon when no bot is drawn.
 * @param {{ block: StepLike, size?: number }} props
 */
export function StepMark({ block, size = 20 }) {
  const bot = ICON_KINDS.includes(block.kind) ? null : stepBot(block)
  return bot && hostAvatars() ? <BotMark bot={bot} size={size} /> : <KindIcon kind={block.kind} />
}
