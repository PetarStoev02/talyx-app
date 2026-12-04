// @ts-check
// The five workflow icons (paths after Lucide, ISC licence), drawn in the current text colour.
/** @type {Record<string, string[]>} */
const PATHS = {
  flow: ['M3 3h6v6H3z', 'M15 15h6v6h-6z', 'M6 9v3a3 3 0 0 0 3 3h6'],
  bug: [
    'M8 6a4 4 0 0 1 8 0v2H8z',
    'M6 10h12v4a6 6 0 0 1-12 0z',
    'M12 20v-6',
    'M2 13h4',
    'M18 13h4',
    'M3 19l3-2',
    'M21 19l-3-2'
  ],
  globe: [
    'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20',
    'M2 12h20',
    'M12 2a15 15 0 0 1 0 20a15 15 0 0 1 0-20'
  ],
  tag: ['M12 2H2v10l9.3 9.3a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z', 'M7 7h.01'],
  term: ['M4 17l6-6-6-6', 'M12 19h8'],
  pencil: ['M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z', 'M15 5l4 4'],
  github: [
    'M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4',
    'M9 18c-4.51 2-5-2-7-2'
  ],
  bot: ['M12 8V4H8', 'M4 8h16v12H4z', 'M2 14h2', 'M20 14h2', 'M15 13v2', 'M9 13v2'],
  thread: ['M3 4h18v16H3z', 'M7 10l3 2-3 2', 'M12 15h5'],
  command: ['M3 3h18v18H3z', 'M15 7l-6 10'],
  eye: [
    'M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0',
    'M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6'
  ],
  hand: [
    'M18 11V6a2 2 0 0 0-4 0v5',
    'M14 10V4a2 2 0 0 0-4 0v6',
    'M10 10.5V6a2 2 0 0 0-4 0v8',
    'M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15'
  ],
  bell: [
    'M10.27 21a2 2 0 0 0 3.46 0',
    'M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33'
  ],
  merge: [
    'M18 15a3 3 0 1 0 0 6 3 3 0 1 0 0-6',
    'M6 3a3 3 0 1 0 0 6 3 3 0 1 0 0-6',
    'M6 21V9a9 9 0 0 0 9 9'
  ],
  check: ['M20 6 9 17l-5-5'],
  external: [
    'M15 3h6v6',
    'M10 14 21 3',
    'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'
  ],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  undo: ['M9 14 4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11'],
  redo: ['m15 14 5-5-5-5', 'M20 9H9.5a5.5 5.5 0 0 0 0 11H13'],
  milestone: ['M12 13v8', 'M12 3v3', 'M4 6h13l4 3.5-4 3.5H4z'],
  plus: ['M5 12h14', 'M12 5v14'],
  minus: ['M5 12h14'],
  locate: ['M12 2v4', 'M12 18v4', 'M2 12h4', 'M18 12h4', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8'],
  flask: ['M9 3h6', 'M10 3v6L4 19a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-10V3'],
  report: [
    'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z',
    'M14 2v6h6',
    'M8 13h8',
    'M8 17h8'
  ],
  stop: ['M6 6h12v12H6z'],
  'chevron-down': ['m6 9 6 6 6-6'],
  'chevron-right': ['m9 18 6-6-6-6'],
  refresh: [
    'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8',
    'M21 3v5h-5',
    'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16',
    'M8 16H3v5'
  ],
  'arrow-up': ['m5 12 7-7 7 7', 'M12 19V5'],
  'arrow-down': ['M12 5v14', 'm19 12-7 7-7-7'],
  'arrow-left': ['m12 19-7-7 7-7', 'M19 12H5'],
  'arrow-right': ['M5 12h14', 'm12 5 7 7-7 7'],
  search: ['M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0', 'm21 21-4.3-4.3'],
  filter: [
    'M10 20a1 1 0 0 0 .55.9l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .52-1.34L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.74 1.67l7.22 7.99A2 2 0 0 1 10 14z'
  ],
  inbox: [
    'M22 12h-6l-2 3h-4l-2-3H2',
    'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z'
  ]
}

/** @param {{ name: string }} props */
export function Icon({ name }) {
  return (
    <svg className="wf-icon" viewBox="0 0 24 24" aria-hidden="true">
      {(PATHS[name] ?? PATHS.flow).map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}

// Talyx's mark, as Talyx draws it at 32px and under (talyx-app's shared/ui/talyxMark.ts): a
// rounded hexagon and the three cuts that make its stripes.
const TALYX_MARK = [
  'M97.89 4.05A30.22 30.22 0 0 1 128.11 4.05L210.63 51.69A30.22 30.22 0 0 1 225.73 77.86L225.73 173.14A30.22 30.22 0 0 1 210.63 199.31L128.11 246.95A30.22 30.22 0 0 1 97.89 246.95L15.37 199.31A30.22 30.22 0 0 1 0.27 173.14L0.27 77.86A30.22 30.22 0 0 1 15.37 51.69Z',
  'M30.46 173.15L115.01 221.97L115.01 124.34L30.46 75.52Z',
  'M125.08 181.29L155.28 198.72L155.28 101.09L70.72 52.28L70.72 87.14L125.08 118.53Z',
  'M165.34 158.04L195.54 175.48L195.54 77.85L110.99 29.03L110.99 63.9L165.34 95.28Z'
].join(' ')

/** Talyx's mark, 16px, where Talyx speaks or is asked. */
export function TalyxMark() {
  return (
    <svg className="wf-talyx-mark" viewBox="0 0 226 251" width={16} height={16} aria-hidden="true">
      <path d={TALYX_MARK} fill="currentColor" fillRule="evenodd" />
    </svg>
  )
}

/** Each block kind's picture, on the canvas, in the palette and on the run's pipeline. */
/** @type {Record<string, string>} */
const KIND_ICONS = {
  'start-github': 'github',
  'start-task': 'pencil',
  bot: 'bot',
  thread: 'thread',
  command: 'command',
  evidence: 'eye',
  approval: 'hand',
  notify: 'bell',
  merge: 'merge'
}

/** @param {{ kind: string }} props */
export function KindIcon({ kind }) {
  return <Icon name={KIND_ICONS[kind]} />
}
