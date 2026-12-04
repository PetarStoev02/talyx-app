// @ts-check
import { useState } from 'react'
import { useTimeout } from './hooks/use-timeout.js'

// As Talyx's own skeleton.tsx: a load quicker than this shows nothing, so nothing flashes.
const SKELETON_DELAY_MS = 300

/**
 * Something on its way: screen readers hear `label` at once; the shapes show once it is slow.
 * @param {{ label: string, className?: string, children?: React.ReactNode }} props
 */
export function Loading({ label, className, children }) {
  const [shown, setShown] = useState(false)
  useTimeout(true, SKELETON_DELAY_MS, () => setShown(true))
  return (
    <div role="status" className={className}>
      <span className="wf-sr">{label}</span>
      {shown && children}
    </div>
  )
}

/** @param {{ className?: string }} props */
export function Skeleton({ className }) {
  return <div aria-hidden="true" className={`wf-skeleton ${className ?? ''}`} />
}

/**
 * Rows like a list's: an icon, then a line of text.
 * @param {{ count: number }} props
 */
export function SkeletonRows({ count }) {
  return (
    <div className="wf-skeleton-rows">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="wf-skeleton-row">
          <Skeleton className="wf-skeleton-icon" />
          <Skeleton
            className={index % 2 ? 'wf-skeleton-line wf-skeleton-narrow' : 'wf-skeleton-line'}
          />
        </div>
      ))}
    </div>
  )
}

/** The inbox on its way: the search, the filters, then two repo groups. */
export function InboxSkeleton() {
  return (
    <Loading label="Reading your GitHub issues…">
      <InboxShapes />
    </Loading>
  )
}

function InboxShapes() {
  return (
    <>
      <Skeleton className="wf-skeleton-field" />
      <div className="wf-skeleton-chips">
        <Skeleton className="wf-skeleton-chip" />
        <Skeleton className="wf-skeleton-chip" />
        <Skeleton className="wf-skeleton-chip" />
      </div>
      <SkeletonRows count={4} />
      <SkeletonRows count={3} />
    </>
  )
}

/** The workflows on their way, drawn where the Inbox lands: the header's pill, then its column. */
export function BoardSkeleton() {
  return (
    <div className="wf-root">
      <Loading label="Loading workflows…" className="wf-page">
        <div className="wf-page-main">
          <div className="wf-pill-head">
            <Skeleton className="wf-skeleton-pill" />
          </div>
          <div className="wf-inbox-body">
            <div className="wf-column">
              <InboxShapes />
            </div>
          </div>
        </div>
      </Loading>
    </div>
  )
}

/**
 * Workflows in the sidebar on their way: as their rows, a 28px mark and two lines.
 * @param {{ count: number }} props
 */
export function SidebarSkeleton({ count }) {
  return (
    <div className="wf-skeleton-rows">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="wf-skeleton-row">
          <Skeleton className="wf-skeleton-icon wf-skeleton-mark" />
          <div className="wf-skeleton-lines">
            <Skeleton className="wf-skeleton-line" />
            <Skeleton className="wf-skeleton-line wf-skeleton-narrow" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** An issue's text on its way: meta, a label, then paragraph lines. */
export function IssueSkeleton() {
  return (
    <Loading label="Reading the issue…" className="wf-issue-body">
      <Skeleton className="wf-skeleton-line-short" />
      <Skeleton className="wf-skeleton-chip" />
      {[0, 1, 2, 3, 4].map((index) => (
        <Skeleton
          key={index}
          className={index === 4 ? 'wf-skeleton-line-short' : 'wf-skeleton-text'}
        />
      ))}
    </Loading>
  )
}
