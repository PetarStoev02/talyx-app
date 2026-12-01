import type { TranslationKey } from '@shared/lib/i18n'
import { AppError, problemOf } from '@shared/lib/problem'
import type { Problem } from '@shared/lib/problem'
import { HOURS_PER_DAY, MINUTES_PER_HOUR, MINUTE_MS, SECOND_MS } from '@shared/lib/time'
import type {
  Bot,
  BotMeta,
  Folder,
  Room,
  RosterItem,
  RosterItemRef,
  RosterRowRef,
  RosterSnapshot,
  Selection
} from './types'
import { deliveryPreview, namedText } from '@shared/lib/delivery'
import { isWorkflowPreview } from '@shared/lib/workflowMarks'
import type { ManagerName } from '@shared/lib/delivery'

export const FOLDERS_KEY = 'talyx-folders'
export const ROOM_FOLDERS_KEY = 'talyx-room-folders'
export const ROOM_PINS_KEY = 'talyx-room-pins'
export const ITEM_ORDER_KEY = 'talyx-item-order'

/** The record of a bot that holds no field Talyx reads. */
export const NO_META: Readonly<BotMeta> = Object.freeze({
  title: null,
  description: null,
  sectionId: null,
  sectionName: null,
  pinned: null,
  pinnedOrder: null,
  hidden: null,
  shape: null,
  color: null,
  faces: null,
  usesDefault: null
})

/** A bot the roster has no record of (a room member whose profile is gone), shown by its name. */
export function unknownBot(profile: string, displayName: string | null = null): Bot {
  return {
    name: profile,
    meta: NO_META,
    display_name: displayName,
    title: null,
    description: null,
    canonical_session: null,
    last_session: null,
    ui_meta: null,
    ui_meta_revisions: null
  }
}

// Thrown for a roster problem the user can act on; `key` is its message in i18n.ts.
export class RosterError extends AppError {
  constructor(key: TranslationKey, detail: string | null = null) {
    super(key, detail)
    this.name = 'RosterError'
  }
}

/** The longest bot or folder name, in UTF-16 units as an input's `maxLength` counts them. */
export const NAME_MAX_LENGTH = 24

/** The name trimmed; one longer than `NAME_MAX_LENGTH` is refused, as an agent can send any. */
export function checkedName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.length > NAME_MAX_LENGTH) throw new RosterError('roster.errorNameTooLong')
  return trimmed
}

export type RosterProblem = Problem
export { problemOf }

/** What the roster calls the manager bot, whatever its profile says. */
export const MANAGER_TITLE = 'Talyx'

export function botTitle(bot: Bot): string {
  return bot.name === 'default'
    ? MANAGER_TITLE
    : bot.meta.title || bot.title || bot.display_name || bot.name
}

// The engine's own words that close a turn the model never answered (the failed-turn rows'
// openings, and its stand-in for an empty answer). The roster names what happened instead.
const FAILED_TURN_PREVIEWS = [
  'Your request was not processed.',
  'This turn did not complete.',
  'An automated delivery was interrupted'
]
const EMPTY_REPLY_PREVIEW = '(empty)'

export function botPreview(
  bot: Bot,
  t: (key: TranslationKey) => string,
  manager: ManagerName
): string {
  const preview = sessionPreview(bot)
  if (preview === EMPTY_REPLY_PREVIEW) return t('roster.previewNoReply')
  if (preview && FAILED_TURN_PREVIEWS.some((opening) => preview.startsWith(opening)))
    return t('roster.previewFailed')
  // Bots address Talyx by the engine's handle for it, which is the engine's own name.
  const words = preview && previewWords(preview)
  const shown = words && !isWorkflowTraffic(bot) ? namedText(words, manager) : null
  return shown || bot.meta.description || bot.description || ''
}

/**
 * Whether the bot's newest message is Workflows traffic, also when another bot delivered it: the
 * Workflows page shows it, so the roster shows neither it nor an unread mark for it.
 */
export function isWorkflowTraffic(bot: Bot): boolean {
  const preview = sessionPreview(bot)
  return preview !== null && isWorkflowPreview(previewWords(preview))
}

// A message another bot delivered reads as its words, as the chat shows it, without the engine's
// wrapper around them.
function previewWords(preview: string): string {
  return deliveryPreview(preview) ?? preview
}

/** The newest message of the bot's chat as the engine previews it, or null before it has one. */
export function sessionPreview(bot: Bot): string | null {
  return bot.canonical_session?.preview?.trim() || bot.last_session?.preview?.trim() || null
}

/** The bot's chat: the profile's canonical session, at the tip of its compression lineage. */
export function botChatId(bot: Bot): string | null {
  return bot.canonical_session?.resolved_id || bot.canonical_session?.id || null
}

export function botActivityTime(bot: Bot): number {
  return bot.canonical_session?.last_active ?? bot.last_session?.last_active ?? 0
}

export function timeInWords(
  timestamp: number,
  t: (key: TranslationKey) => string,
  now = Date.now()
): string {
  if (!timestamp || !Number.isFinite(timestamp)) return ''
  const minutes = Math.max(0, Math.floor((now - timestamp * SECOND_MS) / MINUTE_MS))
  const hours = Math.floor(minutes / MINUTES_PER_HOUR)
  const days = Math.floor(hours / HOURS_PER_DAY)
  if (minutes < 1) return t('time.justNow')
  if (minutes < MINUTES_PER_HOUR) return ago(minutes, ['time.minute', 'time.minutes'], t)
  if (hours < HOURS_PER_DAY) return ago(hours, ['time.hour', 'time.hours'], t)
  return ago(days, ['time.day', 'time.days'], t)
}

function ago(
  count: number,
  [one, many]: [TranslationKey, TranslationKey],
  t: (key: TranslationKey) => string
): string {
  return count === 1 ? t(one) : t(many).replace('{count}', String(count))
}

export function pinnedBots(bots: Bot[]): Bot[] {
  return bots
    .filter((bot) => bot.meta.pinned && !bot.meta.hidden)
    .sort((a, b) => {
      const order = (a.meta.pinnedOrder ?? Infinity) - (b.meta.pinnedOrder ?? Infinity)
      return (
        (Number.isNaN(order) ? 0 : order) ||
        botActivityTime(b) - botActivityTime(a) ||
        a.name.localeCompare(b.name)
      )
    })
}

export function folderBots(snapshot: RosterSnapshot, folderId: string | null): Bot[] {
  const ids = new Set(snapshot.folders.map((folder) => folder.id))
  return snapshot.bots.filter((bot) => {
    const meta = bot.meta
    const sectionId = meta.sectionId && ids.has(meta.sectionId) ? meta.sectionId : null
    return !meta.hidden && !meta.pinned && sectionId === folderId
  })
}

// A room in a folder that no longer exists shows as unassigned; a pinned room shows with the pins.
export function folderRooms(snapshot: RosterSnapshot, folderId: string | null): Room[] {
  const ids = new Set(snapshot.folders.map((folder) => folder.id))
  return snapshot.rooms.filter((room) => {
    const assigned = snapshot.roomFolders[room.room_id]
    return (
      !snapshot.roomPins.includes(room.room_id) &&
      (assigned && ids.has(assigned) ? assigned : null) === folderId
    )
  })
}

/** Pinned rooms in the order they were pinned; a pin whose room is gone is skipped. */
export function pinnedRooms(snapshot: RosterSnapshot): Room[] {
  return snapshot.roomPins.flatMap((id) => snapshot.rooms.filter((room) => room.room_id === id))
}

// A folder counts the bots and rooms in it and in its subfolders, so the count matches its rows;
// Unassigned counts only its own.
export function folderCount(snapshot: RosterSnapshot, folderId: string | null): number {
  const rows = (id: string | null): number =>
    folderBots(snapshot, id).length + folderRooms(snapshot, id).length
  if (folderId === null) return rows(null)
  return snapshot.folders
    .filter((folder) => isWithin(snapshot.folders, folder.id, folderId))
    .reduce((total, folder) => total + rows(folder.id), 0)
}

/** A folder's subfolders. Unassigned (null) holds none: a top-level folder's null parent is not it. */
export function childFolders(folders: Folder[], folderId: string | null): Folder[] {
  return folderId === null ? [] : folders.filter((folder) => folder.parentId === folderId)
}

export function isWithin(folders: Folder[], id: string, ancestorId: string): boolean {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  let cursor: string | null = id
  for (let hops = 0; cursor && hops <= byId.size; hops++) {
    if (cursor === ancestorId) return true
    cursor = byId.get(cursor)?.parentId ?? null
  }
  return false
}

// Ported folder normalization: malformed parents must never hide a folder or loop rendering.
export function normalizeFolders(value: unknown): Folder[] {
  if (!Array.isArray(value)) return []
  const folders: Folder[] = []
  for (const entry of value as unknown[]) {
    if (!entry || typeof entry !== 'object') continue
    const { id, name, parentId } = entry as Record<string, unknown>
    if (typeof id !== 'string' || !id.trim() || typeof name !== 'string' || !name.trim()) continue
    if (folders.some((folder) => folder.id === id.trim())) continue
    folders.push({
      id: id.trim(),
      name: name.trim(),
      parentId: (typeof parentId === 'string' && parentId.trim()) || null
    })
  }
  for (const folder of folders) {
    if (
      folder.parentId &&
      (!folders.some((item) => item.id === folder.parentId) ||
        isWithin(folders, folder.parentId, folder.id))
    )
      folder.parentId = null
  }
  return folders
}

/** The folders as the layout stores them: a top-level folder has no parentId field. */
export function folderRecords(folders: Folder[]): Record<string, string>[] {
  return folders.map(
    ({ id, name, parentId }): Record<string, string> =>
      parentId ? { id, name, parentId } : { id, name }
  )
}

/** A folder's name with its parents, for a folder picker. */
export function folderPath(folders: Folder[], folder: Folder): string {
  const parent = folders.find((item) => item.id === folder.parentId)
  return parent ? `${folderPath(folders, parent)} / ${folder.name}` : folder.name
}

export function recoverFolders(bots: Bot[]): Folder[] {
  return normalizeFolders(
    bots.map((bot) => {
      const meta = bot.meta
      return { id: meta.sectionId, name: meta.sectionName || meta.sectionId }
    })
  )
}

export function moveFolder(folders: Folder[], id: string, parentId: string | null): Folder[] {
  if (!folders.some((folder) => folder.id === id)) throw new RosterError('roster.errorFolderGone')
  if (
    parentId &&
    (!folders.some((folder) => folder.id === parentId) || isWithin(folders, parentId, id))
  )
    throw new RosterError('roster.errorFolderCycle')
  return folders.map((folder) =>
    folder.id === id ? { id, name: folder.name, parentId: parentId || null } : folder
  )
}

export function itemRef(item: RosterItem): RosterItemRef {
  return item.kind === 'bot'
    ? { kind: 'bot', id: item.bot.name }
    : { kind: 'room', id: item.room.room_id }
}

/** The key of a bot or room in `itemOrder`, and of any row among the picked ones. */
export function itemKey(ref: RosterRowRef): string {
  return `${ref.kind}:${ref.id}`
}

/** The row an `itemKey` names. */
export function rowOf(key: string): RosterRowRef {
  const at = key.indexOf(':')
  return { kind: key.slice(0, at) as RosterRowRef['kind'], id: key.slice(at + 1) }
}

/** The folder a bot or room shows in: null for Unassigned or a folder that no longer exists. */
export function itemFolder(snapshot: RosterSnapshot, ref: RosterItemRef): string | null {
  const assigned =
    ref.kind === 'bot'
      ? snapshot.bots.find((bot) => bot.name === ref.id)?.meta.sectionId
      : snapshot.roomFolders[ref.id]
  return assigned && snapshot.folders.some((folder) => folder.id === assigned) ? assigned : null
}

/** A folder's key in `itemOrder`: its id, or '' for Unassigned. */
export function orderKey(folderId: string | null): string {
  return folderId ?? ''
}

/** A folder's bots and rooms as one list, in their dragged order. */
export function folderItems(snapshot: RosterSnapshot, folderId: string | null): RosterItem[] {
  const items: RosterItem[] = [
    ...folderBots(snapshot, folderId).map((bot) => ({ kind: 'bot' as const, bot })),
    ...folderRooms(snapshot, folderId).map((room) => ({ kind: 'room' as const, room }))
  ]
  const order = snapshot.itemOrder[orderKey(folderId)] ?? []
  const rank = (item: RosterItem): number => {
    const index = order.indexOf(itemKey(itemRef(item)))
    return index < 0 ? order.length : index
  }
  // Array.sort is stable, so unlisted items keep the engine's order after the listed ones.
  return items.sort((a, b) => rank(a) - rank(b))
}

/** `keys` with `key` moved in front of `before`, or to the end when `before` is null or absent. */
export function placeKey(keys: string[], key: string, before: string | null): string[] {
  const rest = keys.filter((item) => item !== key)
  const at = before === null ? -1 : rest.indexOf(before)
  return at < 0 ? [...rest, key] : [...rest.slice(0, at), key, ...rest.slice(at)]
}

/**
 * The folder moved under `parentId` (null: top level), in front of the sibling `beforeId`, or
 * last among its siblings. Siblings take their order from the layout array.
 */
export function placeFolder(
  folders: Folder[],
  move: { id: string; parentId: string | null; beforeId: string | null }
): Folder[] {
  const moved = moveFolder(folders, move.id, move.parentId)
  const folder = moved.find((item) => item.id === move.id)!
  const rest = moved.filter((item) => item.id !== move.id)
  const at = move.beforeId === null ? -1 : rest.findIndex((item) => item.id === move.beforeId)
  return at < 0 ? [...rest, folder] : [...rest.slice(0, at), folder, ...rest.slice(at)]
}

/** The layout without the folder; its subfolders move up to its parent. */
export function removeFolder(folders: Folder[], id: string): Folder[] {
  const gone = folders.find((folder) => folder.id === id)
  if (!gone) throw new RosterError('roster.errorFolderGone')
  return folders
    .filter((folder) => folder.id !== id)
    .map((folder) =>
      folder.parentId === id
        ? { id: folder.id, name: folder.name, parentId: gone.parentId }
        : folder
    )
}

/**
 * What the Agents page opens: the saved bot or room while it is still in the roster, else Talyx
 * (the default profile), else any bot; null only for a roster with no bots to show.
 */
export function startSelection(snapshot: RosterSnapshot, saved: Selection): Selection {
  const visible = snapshot.bots.filter((bot) => !bot.meta.hidden)
  if (saved?.kind === 'bot' && visible.some((bot) => bot.name === saved.id)) return saved
  if (saved?.kind === 'room' && snapshot.rooms.some((room) => room.room_id === saved.id))
    return saved
  const fallback = visible.find((bot) => bot.name === 'default') ?? visible[0]
  return fallback ? { kind: 'bot', id: fallback.name } : null
}

/**
 * The bot or room `step` rows from the open one among the rows the roster shows (`itemKey`s, top
 * to bottom; folder rows are skipped). With nothing open, or the open one hidden in a closed
 * folder, down starts at the top and up at the bottom. Null past either end.
 */
export function stepChat(shown: string[], open: string | null, step: 1 | -1): string | null {
  const chats = shown.filter((key) => rowOf(key).kind !== 'folder')
  const at = open === null ? -1 : chats.indexOf(open)
  const next = at < 0 ? (step === 1 ? 0 : chats.length - 1) : at + step
  return chats[next] ?? null
}
