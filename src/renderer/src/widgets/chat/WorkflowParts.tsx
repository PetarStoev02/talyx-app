import { useLanguage, type TranslationKey } from '@shared/lib/i18n'
import { summarizeStatus } from '@features/chat/workflowLines'
import type { FixedStep, WorkflowBrief, WorkflowStatus } from '@features/chat/workflowLines'
import { cn } from '@shared/lib/utils'

const STEP_KEYS: Record<FixedStep, TranslationKey> = {
  ready: 'chat.workflowStep.ready',
  'needs-you': 'chat.workflowStep.needs-you',
  merged: 'chat.workflowStep.merged',
  done: 'chat.workflowStep.done',
  stopped: 'chat.workflowStep.stopped'
}

// The tones a step's dot takes: done and merged finished well, needs-you waits on you.
const STEP_TONES: Partial<Record<FixedStep, string>> = {
  done: 'bg-success',
  merged: 'bg-success',
  ready: 'bg-success',
  'needs-you': 'bg-warning'
}

/**
 * A status line a bot posted for a Workflows task, as one small row: the task, its step and round,
 * and what it came to or why it waits. The line as written shows on request, to read or copy.
 */
export function WorkflowStatusRow({
  status,
  brief
}: {
  status: WorkflowStatus
  brief: WorkflowBrief | undefined
}): React.JSX.Element {
  const t = useLanguage((s) => s.t)
  const summary = summarizeStatus(status, brief)
  const fixed = 'fixed' in summary.step ? summary.step.fixed : null
  const step = fixed ? t(STEP_KEYS[fixed]) : 'name' in summary.step ? summary.step.name : ''
  return (
    <details className="group/status my-1 rounded-2xl bg-background/60 px-3 py-2 text-sm">
      <summary
        title={t('chat.workflowShowLine')}
        className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden"
      >
        <span
          aria-hidden="true"
          className={cn('size-2 shrink-0 rounded-full', (fixed && STEP_TONES[fixed]) || 'bg-info')}
        />
        <span className="min-w-0 truncate font-medium">{summary.task}</span>
        <span className="shrink-0 text-muted-foreground">
          {step}
          {summary.round &&
            ` · ${t('chat.workflowRound').replace('{round}', String(summary.round))}`}
        </span>
      </summary>
      {summary.detail && (
        <p dir="auto" className="mt-1 wrap-anywhere">
          {summary.detail}
        </p>
      )}
      <code className="mt-1 hidden text-xs wrap-anywhere text-muted-foreground group-open/status:block">
        {status.line}
      </code>
    </details>
  )
}
