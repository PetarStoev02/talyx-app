// @ts-check
import { useRef } from 'react'
import { useOverlay } from './hooks/use-overlay.js'
import { useRefocusOnClose } from './hooks/use-refocus-on-close.js'
import { useSideWidth } from './hooks/use-side-width.js'
import { Icon } from './icons.jsx'
import { useLastValue, useStayMounted } from './motion.jsx'
import { hidePanel } from './page-state.js'
import { ResizeHandle, useColumnWidths, widthVars } from './resize.jsx'

// The panel's width limits while you drag its edge: px, and the list's room beside it in rem, as
// style.css `.wf-panel` keeps them.
const PANEL_MIN = 320
const PANEL_MAX = 1200
const LIST_MIN_REM = 22

/**
 * What a SplitPage's panel shows: its name, how it closes, and its content. Panels of one `kind`
 * (else of one label) share a remembered width.
 * @typedef {{ label: string, kind?: string, close: () => void, content: React.ReactNode }} Panel
 */

/**
 * A page with a panel beside it, as Talyx's Agents page with a bot's details: the content (its
 * header on top) on the left, and while something is open, the panel on the right at the full
 * height, half the width until you drag the line between. Each kind of panel keeps its width.
 * @param {{ head: React.ReactNode, panel: Panel | null, children?: React.ReactNode }} props
 */
export function SplitPage({ head, panel: current, children }) {
  const columns = useColumnWidths()
  const panelRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const mainRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const open = Boolean(current)
  // While it slides out, the panel keeps what it last showed (style.css `.wf-panel`).
  const mounted = useStayMounted(open)
  const panel = /** @type {Panel | null} */ (useLastValue(current))
  // Read only while a panel is mounted, so there is always one to name the width after.
  const key = panel ? `panel-${panel.kind ?? panel.label}` : ''
  const over = useOverlay(current, panelRef, mainRef)
  return (
    <div className="wf-split-page" data-panel={open ? 'open' : undefined}>
      <div
        className="wf-page-main"
        ref={mainRef}
        onClick={(event) =>
          open && !(/** @type {Element} */ (event.target).closest(CONTROLS)) && hidePanel()
        }
      >
        {head}
        {children}
      </div>
      {mounted && panel && (
        <>
          {/* Seen only while the panel lies over the page: a press beside it hides it. */}
          <div className="wf-panel-scrim" data-open={open} aria-hidden="true" onClick={hidePanel} />
          <ResizeHandle
            label={`Resize the ${panel.label.toLowerCase()} panel`}
            side="right"
            columnRef={panelRef}
            min={PANEL_MIN}
            max={() => panelMax(mainRef.current?.parentElement)}
            onWidth={(px) => columns.setWidth(key, px)}
            onReset={() => columns.reset(key)}
          />
          <div
            ref={panelRef}
            className="wf-panel"
            data-open={open}
            inert={!open}
            role={over ? 'dialog' : 'region'}
            aria-modal={over || undefined}
            aria-label={panel.label}
            style={widthVars(columns.widths, { [key]: '--wf-panel-w' })}
            onKeyDown={(event) => {
              const element = /** @type {HTMLDivElement} */ (panelRef.current)
              if (over && event.key === 'Tab') return keepTabInside(event, element)
              if (event.key !== 'Escape' || event.defaultPrevented) return
              event.preventDefault()
              panel.close()
            }}
          >
            <button
              type="button"
              className="wf-close-icon wf-panel-close"
              aria-label={`Close ${panel.label.toLowerCase()}`}
              onClick={panel.close}
            >
              <Icon name="x" />
            </button>
            {panel.content}
          </div>
        </>
      )}
    </div>
  )
}

// A press on one of these does its own thing (another issue switches the panel, a box ticks); a
// press anywhere else on the page hides the panel, as the pill does, keeping what it showed.
const CONTROLS =
  'button, a, input, label, select, textarea, summary, [role="button"], [role="option"], [tabindex]:not([tabindex="-1"]), .wf-resize'

/**
 * The widest the panel may be: the page's width less the list's minimum, at most PANEL_MAX.
 * @param {HTMLElement | null | undefined} page
 */
function panelMax(page) {
  if (!page) return PANEL_MAX
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
  return Math.max(PANEL_MIN, Math.min(PANEL_MAX, page.clientWidth - LIST_MIN_REM * rem))
}

const FOCUSABLE = 'button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])'

/**
 * Tab past either end of a modal panel wraps to its other end, so focus never leaves it.
 * @param {React.KeyboardEvent} event
 * @param {HTMLElement} panel
 */
export function keepTabInside(event, panel) {
  /** @type {NodeListOf<HTMLElement & { disabled?: boolean }>} */
  const focusable = panel.querySelectorAll(FOCUSABLE)
  const stops = [...focusable].filter(
    (element) => !element.disabled && element.getClientRects().length > 0
  )
  if (stops.length === 0) return
  const [first, last] = [stops[0], stops[stops.length - 1]]
  const leaving = event.shiftKey
    ? document.activeElement === first
    : document.activeElement === last
  if (!leaving) return
  event.preventDefault()
  ;(event.shiftKey ? last : first).focus()
}

/**
 * The page's header, as the Agents page's: its name in a pill in the middle, actions on the right.
 * With `toggle` ({ open, onToggle }) the pill is a button with a chevron that shows and hides the
 * page's panel, as the bot pill does; when the panel closes with focus in it, the pill takes it.
 * @param {{
 *   mark: React.ReactNode,
 *   name: string,
 *   badge?: string | null,
 *   toggle?: { open: boolean, onToggle: () => void },
 *   children?: React.ReactNode
 * }} props
 */
export function PillHead({ mark, name, badge = null, toggle, children }) {
  const pill = useRef(/** @type {HTMLButtonElement | null} */ (null))
  useRefocusOnClose(toggle?.open, pill)
  const { headRef, sideRef } = useSideWidth(Boolean(children))
  return (
    <header className="wf-pill-head" ref={headRef}>
      <h2 className="wf-pill-title">
        {toggle ? (
          <button
            ref={pill}
            type="button"
            className="wf-pill"
            aria-expanded={toggle.open}
            aria-label={`${name}, side panel`}
            onClick={toggle.onToggle}
          >
            {mark}
            <span>{name}</span>
            <Icon name="chevron-right" />
          </button>
        ) : (
          <span className="wf-pill">
            {mark}
            <span>{name}</span>
            {badge && <span className="wf-badge wf-badge-draft">{badge}</span>}
          </span>
        )}
      </h2>
      {children && (
        <div className="wf-head-actions" ref={sideRef}>
          {children}
        </div>
      )}
    </header>
  )
}

/**
 * A row of tabs, one stop in the Tab order: Left and Right move between them (wrapping), Home and
 * End go to the ends, and each tab controls the one panel under it (tabPanel).
 * @template {string | number} K
 * @param {{
 *   id: string,
 *   label: string,
 *   className: string,
 *   tabs: { key: K, label: React.ReactNode }[],
 *   selected: K,
 *   onSelect: (key: K) => void
 * }} props
 */
export function TabList({ id, label, className, tabs, selected, onSelect }) {
  const at = tabs.findIndex((tab) => tab.key === selected)
  /** @param {React.KeyboardEvent<HTMLDivElement>} event */
  const move = (event) => {
    const keys = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: tabs.length - 1 }
    const to = keys[/** @type {keyof typeof keys} */ (event.key)]
    if (to === undefined) return
    event.preventDefault()
    const index = (to + tabs.length) % tabs.length
    const next = tabs[index]
    if (!next) return
    const button = /** @type {HTMLElement | undefined} */ (event.currentTarget.children[index])
    onSelect(next.key)
    button?.focus()
  }
  return (
    <div className={className} role="tablist" aria-label={label} onKeyDown={move}>
      {tabs.map((tab, index) => (
        <button
          key={tab.key}
          id={`${id}-tab-${index}`}
          type="button"
          role="tab"
          className="wf-tab"
          aria-selected={index === at}
          aria-controls={`${id}-panel`}
          tabIndex={index === at ? 0 : -1}
          onClick={() => onSelect(tab.key)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

/**
 * The panel a TabList's selected tab shows.
 * @template {string | number} K
 * @param {string} id
 * @param {{ key: K }[]} tabs
 * @param {K} selected
 */
export function tabPanel(id, tabs, selected) {
  const at = tabs.findIndex((tab) => tab.key === selected)
  return {
    id: `${id}-panel`,
    role: 'tabpanel',
    'aria-labelledby': `${id}-tab-${at}`
  }
}
