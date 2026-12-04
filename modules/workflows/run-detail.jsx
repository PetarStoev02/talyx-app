// @ts-check
import { useState } from 'react'
import { draftOf } from './editor.js'
import { criteriaNote, evidenceNote, evidenceShots, pullCriteria } from './github.js'
import { Failure } from './failure.jsx'
import { useCriteria } from './hooks/use-criteria.js'
import { useChanged } from './hooks/use-changed.js'
import { usePull } from './hooks/use-pull.js'
import { useShotImage } from './hooks/use-shot-image.js'
import { Icon } from './icons.jsx'
import {
  NO_BRIEF_YET,
  answerBots,
  askBotToMerge,
  botToMerge,
  hostChat,
  mergeBlocker,
  shownBrief
} from './live.js'
import { noteAnswered, noteMergeAsked, setBoard, usePageState } from './page-state.js'
import {
  CopyBrief,
  EndRunError,
  HandOffFailure,
  RemoveButton,
  SendButton,
  useEndRun
} from './run-panel.jsx'
import { BotMark, stepBot } from './avatar.jsx'
import { CHANNELS } from './channels.js'
import { counted, currentStep, isTask, runChip, runShots, runTag, waitsForOk } from './status.js'
import { KIND_LABELS } from './workflow.js'

/** @typedef {import('./channels.js').Invoke} Invoke */
/** @typedef {import('./page-state.js').Board} Board */
/** @typedef {import('./page-state.js').BoardRun} BoardRun */
/** @typedef {Extract<BoardRun, { source: 'task' }>} TaskBoardRun */
/** @typedef {Exclude<BoardRun, { source: 'task' }>} IssueBoardRun */
/** @typedef {import('./status.js').PageStatus} PageStatus */
/**
 * A status of any state, read for the fields a line may give (absent until a line gives them).
 * @typedef {PageStatus & Partial<Pick<import('./status.js').StatusLine,
 *   'round' | 'pr' | 'head' | 'verdict' | 'reason'>>} ShownStatus
 */
/** @typedef {import('./live.js').KnownStatus} KnownStatus */
/** @typedef {import('./github.js').Pull} Pull */
/** @typedef {import('./github.js').Criterion} Criterion */
/** @typedef {import('./github.js').PanelNote} PanelNote */
/** @typedef {import('talyx-module-host').ModuleBot} Bot */
/** @typedef {ReturnType<typeof usePull>} PullState */
/**
 * The criteria as the panel lists them: the issue's read, or the PR's ticked list.
 * @typedef {import('./page-state.js').Loadable<Criterion[]> & { retry: () => void }} CriteriaRead
 */

const TIME = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })
/** @type {Record<string, string>} */
const FINAL_STEP_NAMES = {
  ready: 'Ready to merge',
  'needs-you': 'Needs you',
  merged: 'Merged',
  done: 'Done',
  stopped: 'Stopped'
}

/**
 * The selected run: issue to PR, where it is, both verdicts, the issue's criteria, the PR's
 * screenshots, the bots' status lines; at the bottom, who merges (or the brief, before it is sent).
 * @param {{ run: BoardRun, status: ShownStatus | undefined, board: Board, invoke: Invoke }} props
 */
export function RunDetail({ run, status, board, invoke }) {
  if (run.source === 'task') return <TaskDetail run={run} status={status} invoke={invoke} />
  return <IssueDetail run={run} status={status} board={board} invoke={invoke} />
}

/**
 * A typed task: what was asked, where it is, the bots' status lines; no repo, PR or merge. At its
 * Approval stop (or Needs you) you tell the bots how to go on.
 * @param {{ run: TaskBoardRun, status: ShownStatus | undefined, invoke: Invoke }} props
 */
function TaskDetail({ run, status, invoke }) {
  const remover = useEndRun(invoke, run, setBoard)
  const chip = runChip(run, status)
  const known = status?.state === 'known'
  const waitingOnYou = known && (status.step === 'needs-you' || status.step === 'ready')
  return (
    <aside className="wf-detail" aria-label="Task">
      <div className="wf-detail-scroll">
        <header className="wf-detail-head wf-hero">
          <h3>{run.title}</h3>
          <p className="wf-note">Task {run.letter} · typed by you</p>
          <div className="wf-detail-chips">
            <span className={`wf-chip wf-chip-${chip.tone}`}>{chip.label}</span>
          </div>
          {run.sentAt && (
            <p className="wf-note">The brief went out at {TIME.format(new Date(run.sentAt))}.</p>
          )}
          {run.sentAt && <HandOffFailure run={run} />}
        </header>
        <WorkingNow run={run} status={status} />
        {!run.sentAt && <Unsent run={run} invoke={invoke} />}
        {status?.reason && <p className="wf-error">{status.reason}</p>}
        {waitingOnYou && <AnswerBots run={run} status={status} />}
        <TaskText run={run} />
        <Shots pull={NO_PULL} local={runShots(status?.activity)} invoke={invoke} />
        <Activity run={run} status={status} />
        {run.sentAt && <SentBrief brief={shownBrief(run)} />}
      </div>
      <footer className="wf-detail-foot">
        <div className="wf-start-row">
          <RemoveButton remover={remover} />
          <EndRunError remover={remover} />
        </div>
      </footer>
    </aside>
  )
}

/**
 * The task as you typed it, and its links.
 * @param {{ run: TaskBoardRun }} props
 */
function TaskText({ run }) {
  return (
    <section className="wf-detail-section" aria-label="Task">
      <h4 className="wf-section-head">
        <span>Task</span>
      </h4>
      <p className="wf-task-text">{run.text}</p>
      {run.links.length > 0 && (
        <ul className="wf-task-links">
          {run.links.map((link) => (
            <li key={link}>
              <a href={link} target="_blank" rel="noreferrer">
                {link}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** @param {{ run: IssueBoardRun, status: ShownStatus | undefined, board: Board, invoke: Invoke }} props */
function IssueDetail({ run, status, board, invoke }) {
  const [repo, number] = run.issue.split('#')
  const pull = usePull(invoke, repo, status?.pr)
  const criteria = useCriteria(invoke, repo, Number(number))
  const known = status?.state === 'known'
  // Ready with a PR is Ready to merge; an Approval stop before a PR waits for your answer.
  const ok = waitsForOk(run, status)
  const ready = known && status.step === 'ready' && !ok
  const remover = useEndRun(invoke, run, setBoard)
  const needsYou = known && (status.step === 'needs-you' || ok)
  return (
    <aside className="wf-detail" aria-label="Task">
      <div className="wf-detail-scroll">
        <DetailHead run={run} status={status} />
        <WorkingNow run={run} status={status} />
        {!run.sentAt && <Unsent run={run} invoke={invoke} />}
        {status?.reason && <p className="wf-error">{status.reason}</p>}
        {needsYou && <AnswerBots run={run} status={status} />}
        <VerdictCards status={status} />
        <Criteria criteria={criteria} pull={pull} />
        <Shots pull={pull} local={runShots(status?.activity)} invoke={invoke} />
        <Activity run={run} status={status} />
        {run.sentAt && <SentBrief brief={shownBrief(run)} />}
      </div>
      <footer className="wf-detail-foot">
        {ready && (
          <MergeChoice run={run} status={status} pull={pull} board={board} invoke={invoke} />
        )}
        {/* Also at Ready: after you merge on GitHub yourself, no bot reports merged. At Ready,
            Review & merge already opens the PR. */}
        <div className="wf-start-row">
          {status?.thread && (
            <a className="wf-button" href={status.thread} target="_blank" rel="noreferrer">
              Open in T3 Code
            </a>
          )}
          {!ready && (
            <a
              className="wf-button"
              href={pull.state === 'ready' ? pull.value.url : run.url}
              target="_blank"
              rel="noreferrer"
            >
              {pull.state === 'ready' ? 'Open PR' : 'Open issue'}
            </a>
          )}
          <RemoveButton remover={remover} />
          <EndRunError remover={remover} />
        </div>
      </footer>
    </aside>
  )
}

/**
 * Who is on the task now and on which step: the bot's block and its name, as in the roster.
 * @param {{ run: BoardRun, status: ShownStatus | undefined }} props
 */
function WorkingNow({ run, status }) {
  const block = currentStep(run.workflow, status)
  const bot = stepBot(block)
  if (!block || !bot) return null
  const step = block.title || KIND_LABELS[block.kind]
  return (
    <div className="wf-working">
      <BotMark bot={bot} size={32} />
      <p>
        <strong>
          {bot.name} is on {step}
        </strong>
        {(status?.round ?? 0) > 1 && <span className="wf-note">Round {status?.round}</span>}
      </p>
    </div>
  )
}

/**
 * Needs you: tell the bot doing the run what to do, and it carries on. Stop is in the footer.
 * @param {{ run: BoardRun, status: PageStatus }} props
 */
function AnswerBots({ run, status }) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [sentTo, setSentTo] = useState(/** @type {string | null} */ (null))
  const [error, setError] = useState(/** @type {string | null} */ (null))
  if (!hostChat()) return null
  /** @param {React.FormEvent<HTMLFormElement>} event */
  const send = (event) => {
    event.preventDefault()
    setSending(true)
    setError(null)
    answerBots(run, text, status)
      .then(
        (bot) => {
          setSentTo(bot.name)
          setText('')
          noteAnswered(status, Date.now())
        },
        (failure) => setError(failure.message)
      )
      .finally(() => setSending(false))
  }
  return (
    <form className="wf-detail-section" onSubmit={send}>
      <label className="wf-field">
        <span>Tell the bots how to carry on</span>
        <textarea
          rows={3}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="For example: give it two more rounds, or skip the browser check."
        />
      </label>
      <div className="wf-start-row">
        <button
          type="submit"
          className="wf-button wf-button-primary"
          disabled={sending || !text.trim()}
        >
          {sending ? 'Sending…' : 'Send'}
        </button>
      </div>
      {sentTo && (
        <p className="wf-note" role="status">
          Sent to {sentTo}. The task carries on when it posts its next status line.
        </p>
      )}
      {error && (
        <p className="wf-error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

/**
 * The brief Talyx got, folded away, to read or copy again.
 * @param {{ brief: string }} props
 */
function SentBrief({ brief }) {
  return (
    <details className="wf-detail-section wf-brief-details">
      <summary>The brief</summary>
      <CopyBrief brief={brief} primary={false} />
      <pre className="wf-brief">{brief}</pre>
    </details>
  )
}

/** @param {{ run: IssueBoardRun, status: ShownStatus | undefined }} props */
function DetailHead({ run, status }) {
  const chip = runChip(run, status)
  // A new state fades in; the one already there when the panel opened does not.
  const relabeled = useChanged(chip.label, status !== undefined)
  const [repo, number] = run.issue.split('#')
  return (
    <header className="wf-detail-head wf-hero">
      <h3>{run.title}</h3>
      <p className="wf-note">
        Task {run.letter} · {repo.split('/')[1]}#{number}
        {status?.pr && ` → PR #${status.pr}`}
      </p>
      <div className="wf-detail-chips">
        <span
          key={chip.label}
          className={`wf-chip wf-chip-${chip.tone}${relabeled ? ' wf-swap' : ''}`}
        >
          {chip.label}
        </span>
        {status?.head && <span className="wf-chip wf-chip-mono">{status.head}</span>}
      </div>
      {run.sentAt && (
        <p className="wf-note">The brief went out at {TIME.format(new Date(run.sentAt))}.</p>
      )}
      {run.sentAt && <HandOffFailure run={run} />}
    </header>
  )
}

/**
 * Before Talyx has the brief: send it (or copy it, on a Talyx that cannot send).
 * @param {{ run: BoardRun, invoke: Invoke }} props
 */
function Unsent({ run, invoke }) {
  return (
    <section className="wf-detail-section">
      <p className="wf-note">
        {hostChat() ? NO_BRIEF_YET : 'Paste this brief into Talyx’s chat to start the task.'}
      </p>
      <div className="wf-start-row">
        {hostChat() && <SendButton run={run} invoke={invoke} onBoard={setBoard} />}
        <CopyBrief brief={shownBrief(run)} primary={!hostChat()} />
      </div>
    </section>
  )
}

/** @param {{ status: ShownStatus | undefined }} props */
function VerdictCards({ status }) {
  if (!status?.verdict) return null
  const { okToMerge, coversIssue } = status.verdict
  return (
    <section className="wf-detail-section">
      <h4 className="wf-section-head">
        <span>/merge-check verdict</span>
        {status.head && <span>at {status.head}</span>}
      </h4>
      <div className="wf-verdict-cards">
        <VerdictCard title="OK to merge" yes={okToMerge} round={status.round} />
        <VerdictCard title="Covers the issue" yes={coversIssue} round={status.round} />
      </div>
    </section>
  )
}

/** @param {{ title: string, yes: boolean, round: number | undefined }} props */
function VerdictCard({ title, yes, round }) {
  return (
    <div className="wf-verdict-card" data-yes={yes}>
      <strong>{title}</strong>
      <span>
        {yes ? 'YES' : 'NO'}
        {round != null && ` · round ${round}`}
      </span>
    </div>
  )
}

/**
 * The PR's ticked list once the bots wrote one; the issue's until then.
 * @param {{ criteria: CriteriaRead, pull: PullState }} props
 */
function Criteria({ criteria: issue, pull }) {
  const ticked = pull.state === 'ready' ? pullCriteria(pull.value.body) : null
  /** @type {CriteriaRead} */
  const criteria = ticked ? { state: 'ready', value: ticked, retry: issue.retry } : issue
  const note = criteriaNote(criteria)
  // No note means a read with criteria in it.
  const listed = criteria.state === 'ready' ? criteria.value : []
  const evidence = pull.state === 'ready' ? pull.value.url : null
  return (
    <section className="wf-detail-section" aria-label="Acceptance criteria">
      <h4 className="wf-section-head">
        <span>Criteria</span>
        {!note && <span>evidence</span>}
      </h4>
      {note ? (
        <ReadNote note={note} onRetry={criteria.retry} />
      ) : (
        <ul className="wf-criteria">
          {listed.map((criterion) => (
            <li key={criterion.text} data-done={criterion.done}>
              <span className="wf-criterion-mark" aria-hidden="true">
                {criterion.done && <Icon name="check" />}
              </span>
              <span className="wf-sr">{criterion.done ? 'Ticked: ' : 'Not ticked: '}</span>
              <span className="wf-criterion-text">{criterion.text}</span>
              {evidence && (
                <a href={evidence} target="_blank" rel="noreferrer">
                  in PR
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * A read on its way, failed (with Try again), or done with nothing in it.
 * @param {{ note: PanelNote, onRetry?: () => void }} props
 */
function ReadNote({ note, onRetry }) {
  if (note.tone === 'failed') return <Failure title={note.text} onRetry={onRetry} />
  return (
    <p className="wf-note" role={note.tone === 'reading' ? 'status' : undefined}>
      {note.text}
    </p>
  )
}

/**
 * A screenshot tile's face: the picture itself for one on this computer, once main sends it, else
 * the plain frame; the caption names it either way.
 * @param {{ path: string | null, caption: string, invoke: Invoke }} props
 */
function ShotFace({ path, caption, invoke }) {
  const src = useShotImage(invoke, path)
  return (
    <>
      <span className="wf-shot-frame" aria-hidden="true">
        {src ? <img src={src} alt="" /> : <Icon name="eye" />}
      </span>
      <span className="wf-shot-caption">{caption}</span>
    </>
  )
}

/**
 * A merged task's evidence, as the run ended with it: the last verdict, the PR's ticked criteria
 * and the screenshots, so its Done page still shows what was checked.
 * @param {{ entry: import('./runs.js').FinishedRun, invoke: Invoke }} props
 */
export function MergedEvidence({ entry, invoke }) {
  const [repo, number] = entry.issue.split('#')
  const pull = usePull(invoke, repo, entry.pr ?? undefined)
  const criteria = useCriteria(invoke, repo, Number(number))
  /** @type {ShownStatus | undefined} */
  const verdict = entry.verdict
    ? /** @type {ShownStatus} */ ({
        run: entry.issue,
        state: 'known',
        step: 'merged',
        unclear: false,
        verdict: entry.verdict,
        ...(entry.round !== undefined ? { round: entry.round } : {}),
        ...(entry.head ? { head: entry.head } : {})
      })
    : undefined
  return (
    <>
      <VerdictCards status={verdict} />
      <Criteria criteria={criteria} pull={pull} />
      <Shots pull={pull} local={entry.shots ?? []} invoke={invoke} />
    </>
  )
}

/**
 * The screenshots: the ones the bots named in their status lines, opened on this computer, then
 * the ones in the PR, as links: Talyx's page loads no remote images.
 * @param {{ pull: import('./live.js').PullRead & { retry?: () => void },
 *   local: string[], invoke: Invoke }} props
 */
function Shots({ pull, local, invoke }) {
  const [error, setError] = useState(/** @type {string | null} */ (null))
  if (pull.state === 'none' && local.length === 0) return null
  const note = evidenceNote(pull)
  if (note && local.length === 0)
    return (
      <section className="wf-detail-section" aria-label="Browser evidence">
        <h4 className="wf-section-head">
          <span>T3 browser evidence</span>
        </h4>
        <ReadNote note={note} onRetry={pull.retry} />
      </section>
    )
  const remote = pull.state === 'ready' ? evidenceShots(pull.value.body) : []
  /** @type {{ key: string, alt: string | undefined, url?: string, open?: () => void }[]} */
  const shots = [
    ...local.map((path) => ({ key: path, alt: basename(path), open: () => openShot(path) })),
    ...remote.map((shot) => ({ key: shot.url, alt: shot.alt, url: shot.url }))
  ]
  /** @param {string} path */
  const openShot = (path) => {
    setError(null)
    invoke(CHANNELS.OPEN_SHOT, { path }).catch((failure) => setError(failure.message))
  }
  return (
    <section className="wf-detail-section" aria-label="Browser evidence">
      <h4 className="wf-section-head">
        <span>T3 browser evidence</span>
        <span>{counted(shots.length, 'shot')}</span>
      </h4>
      {shots.length === 0 ? (
        <p className="wf-note">No screenshots yet, in the PR or from the bots.</p>
      ) : (
        <ul className="wf-shots">
          {shots.map((shot, index) => {
            const face = (
              <ShotFace
                path={shot.url ? null : shot.key}
                caption={`${index + 1} · ${shot.alt || 'screenshot'}`}
                invoke={invoke}
              />
            )
            return (
              <li key={shot.key}>
                {shot.url ? (
                  <a href={shot.url} target="_blank" rel="noreferrer">
                    {face}
                  </a>
                ) : (
                  <button type="button" onClick={shot.open} title={shot.key}>
                    {face}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {error && (
        <p className="wf-error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

// A typed task has no PR: its screenshots are only the ones its bots name.
/** @type {{ state: 'none' }} */
const NO_PULL = { state: 'none' }

/** @param {string} path */
function basename(path) {
  return path.split('/').at(-1)
}

/**
 * Every status line the bots posted for this run, and the newest one as they wrote it.
 * @param {{ run: BoardRun, status: ShownStatus | undefined }} props
 */
function Activity({ run, status }) {
  const activity = status?.activity ?? []
  if (!run.sentAt) return null
  const titles = new Map(
    run.workflow.blocks.map((block) => [block.id, block.title || KIND_LABELS[block.kind]])
  )
  return (
    <section className="wf-detail-section" aria-label="Activity">
      <h4 className="wf-section-head">
        <span>Activity</span>
      </h4>
      {activity.length === 0 ? (
        <p className="wf-note">No status line from the bots yet.</p>
      ) : (
        <ol className="wf-activity">
          {activity.map((entry, index) => (
            <li key={index}>
              <span className="wf-activity-bot">{entry.bot}</span>{' '}
              {describe(entry.status, titles, run)}
            </li>
          ))}
        </ol>
      )}
      {activity.length > 0 && (
        <pre className="wf-status-raw">
          {/** @type {import('./status.js').ActivityLine} */ (activity.at(-1)).line}
        </pre>
      )}
    </section>
  )
}

/**
 * @param {import('./status.js').ParsedLine} status
 * @param {Map<string, string>} titles
 * @param {BoardRun} run
 */
function describe(status, titles, run) {
  if (status.unclear) return 'posted a line Workflows cannot read'
  const final =
    status.step === 'ready' && isTask(run) ? 'Waiting for your OK' : FINAL_STEP_NAMES[status.step]
  const parts = [titles.get(status.step) ?? final ?? status.step]
  if (status.round != null) parts.push(`round ${status.round}`)
  if (status.pr) parts.push(`PR #${status.pr}`)
  if (status.verdict)
    parts.push(
      `${status.verdict.okToMerge ? 'YES' : 'NO'} / ${status.verdict.coversIssue ? 'YES' : 'NO'}`
    )
  return parts.join(' · ')
}

/**
 * Let the bot merge, or review and merge on GitHub; and whether the bot always merges.
 * @param {{ run: IssueBoardRun, status: KnownStatus, pull: PullState, board: Board,
 *   invoke: Invoke }} props
 */
function MergeChoice({ run, status, pull, board, invoke }) {
  const bot = botToMerge(run)
  const asking = useAskToMerge({ run, status, pull }, invoke)
  const blocker = mergeBlocker(pull, status, run)
  const url =
    pull.state === 'ready'
      ? pull.value.url
      : `${run.url.replace(/\/issues\/\d+$/, '')}/pull/${status.pr}`
  return (
    <div className="wf-merge">
      {blocker && pull.state !== 'loading' && (
        <p className="wf-error" role="alert">
          {blocker}
        </p>
      )}
      {pull.state === 'ready' && (
        <p className="wf-note">
          PR #{pull.value.number}: {pull.value.title}, by {pull.value.author ?? 'an unknown author'}
        </p>
      )}
      {asking.askedAt && (
        <p className="wf-note" role="status">
          Asked {bot?.name ?? 'the bot'} to merge PR #{status.pr} at {TIME.format(asking.askedAt)}.
          The task leaves the list when it reports merged.
        </p>
      )}
      {asking.error && (
        <p className="wf-error" role="alert">
          {asking.error}
        </p>
      )}
      <div className="wf-merge-buttons">
        <a className="wf-button" href={`${url}/files`} target="_blank" rel="noreferrer">
          <Icon name="eye" />
          Review & merge
        </a>
        {bot && (
          <button
            type="button"
            className="wf-button wf-button-primary"
            onClick={asking.ask}
            disabled={asking.sending || asking.askedAt !== null || blocker !== null}
          >
            <Icon name="merge" />
            {asking.sending ? 'Asking…' : `Let ${bot.name} merge`}
          </button>
        )}
      </div>
      {bot && <AlwaysLetBotMerge run={run} bot={bot} board={board} invoke={invoke} />}
    </div>
  )
}

/**
 * @param {{ run: IssueBoardRun, status: KnownStatus, pull: PullState }} merge
 * @param {Invoke} invoke
 */
function useAskToMerge({ run, status, pull }, invoke) {
  const [sending, setSending] = useState(false)
  const askedAt = usePageState().mergeAsked[runTag(run)] ?? null
  const [error, setError] = useState(/** @type {string | null} */ (null))
  const ask = () => {
    setSending(true)
    setError(null)
    // GitHub is read again at the click: the PR on screen can be half a minute old.
    freshPull(invoke, run, status)
      .then(
        (fresh) =>
          askBotToMerge(run, status, fresh.head).then(
            () => noteMergeAsked(runTag(run), new Date()),
            (failure) => setError(failure.message)
          ),
        // GitHub no longer says what the panel shows. The panel reads it again and says why
        // itself, with the button disabled, instead of an error beside a button still enabled.
        () => pull.retry()
      )
      .finally(() => setSending(false))
  }
  return { ask, sending, askedAt, error }
}

/**
 * The PR as GitHub has it now, or the reason the bot must not be asked to merge it.
 * @param {Invoke} invoke
 * @param {IssueBoardRun} run
 * @param {KnownStatus} status
 */
async function freshPull(invoke, run, status) {
  const value = /** @type {Pull} */ (
    await invoke(CHANNELS.PULL, { repo: run.issue.split('#')[0], number: status.pr })
  )
  const blocker = mergeBlocker({ state: 'ready', value }, status, run)
  if (blocker) throw new Error(blocker)
  return value
}

/**
 * Workflow settings' "who merges", here too: ticked, the bot merges this workflow's PRs when green.
 * @param {{ run: BoardRun, bot: Bot, board: Board, invoke: Invoke }} props
 */
function AlwaysLetBotMerge({ run, bot, board, invoke }) {
  const workflow = board.workflows.find((candidate) => candidate.id === run.workflowId)
  const [error, setError] = useState(/** @type {string | null} */ (null))
  const [saving, setSaving] = useState(false)
  if (!workflow) return null
  const always = workflow.merge === 'bot-when-green'
  const toggle = () => {
    setSaving(true)
    setError(null)
    const merge = always ? 'you-decide' : 'bot-when-green'
    invoke(CHANNELS.SAVE_WORKFLOW, { ...draftOf(workflow), merge })
      .then(
        (saved) => setBoard(/** @type {{ board: Board }} */ (saved).board),
        (failure) => setError(failure.message)
      )
      .finally(() => setSaving(false))
  }
  return (
    <>
      <label className="wf-check">
        <input type="checkbox" checked={always} disabled={saving} onChange={toggle} />
        Always let {bot.name} merge in {workflow.name}
      </label>
      {error && (
        <p className="wf-error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
