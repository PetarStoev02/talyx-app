// @ts-check
import { useEffect } from 'react'
import { dropLeaveGuard, leaveFinished } from '../page-state.js'

/**
 * On leaving the page: the finished task left open in it counts as seen, and the page, gone, holds
 * no unsaved work for Talyx to ask about.
 */
export function useLeavePage() {
  useEffect(() => leaveFinished, [])
  useEffect(() => dropLeaveGuard, [])
}
