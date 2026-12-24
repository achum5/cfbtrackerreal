// How a pasted reply becomes the rows of the entry grid (LocalDataEntry).
//
// A grid with row labels has fixed slots (weeks, awards, seeds). A reply can
// name the slot in its first cell, lead with the slot number, or just list the
// rows in order; all three land in the same place.

import { splitTsvTolerant, splitFixedOrder } from './tsvParse'

const squash = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
export const isBlankRow = (cells) => !(cells || []).some((c) => String(c ?? '').trim() !== '')

// A column-header line the AI added even though the prompt says not to.
export function isHeaderRow(cells, columns, rowLabelHeader = '') {
  const labels = new Set([...(columns || []), rowLabelHeader].map(squash).filter(Boolean))
  const filled = (cells || []).map(squash).filter(Boolean)
  const hits = filled.filter((c) => labels.has(c)).length
  return hits >= 2 && hits * 2 > filled.length
}

// The slot a cell names: its exact label, or the one label it starts or
// extends ("Heisman Trophy" for Heisman).
function slotForLabel(cell, labels) {
  const key = squash(cell)
  if (!key) return -1
  const exact = labels.indexOf(key)
  if (exact !== -1) return exact
  if (key.length < 4) return -1
  const near = labels.map((l, i) => (l.length >= 4 && (l.startsWith(key) || key.startsWith(l)) ? i : -1)).filter((i) => i !== -1)
  return near.length === 1 ? near[0] : -1
}

// ["7", …], ["#7", …] or a lone "7. Georgia" -> [7, …rest]; null otherwise.
function numberedRow(cells) {
  const first = String(cells[0] ?? '').trim()
  const alone = /^#?(\d{1,2})[.):]?$/.exec(first)
  if (alone) return [Number(alone[1]), ...cells.slice(1)]
  const listed = cells.length === 1 ? /^#?(\d{1,2})[.):]\s+(.+)$/.exec(first) : null
  return listed ? [Number(listed[1]), listed[2]] : null
}

function placeInSlots(rows, rowLabels, firstRowNumber) {
  const slots = Array.from({ length: rowLabels.length }, () => [])
  const filled = rows.filter((cells) => !isBlankRow(cells))
  const numbered = filled.map(numberedRow)
  if (filled.length > 0 && numbered.every(Boolean)) {
    // A number past the last slot (a "week 15" line) has nowhere to go.
    for (const [n, ...cells] of numbered) {
      const i = n - firstRowNumber
      if (i >= 0 && i < slots.length) slots[i] = cells
    }
    return slots
  }
  const labels = rowLabels.map(squash)
  const named = rows.map((cells) => (isBlankRow(cells) ? -1 : slotForLabel(cells[0], labels)))
  if (named.filter((i) => i !== -1).length * 2 > filled.length) {
    rows.forEach((cells, r) => { if (named[r] !== -1) slots[named[r]] = cells.slice(1) })
    // A line whose label isn't recognised keeps its place in the order.
    rows.forEach((cells, r) => {
      if (named[r] === -1 && !isBlankRow(cells) && r < slots.length && isBlankRow(slots[r])) slots[r] = cells.slice(1)
    })
    return slots
  }
  rows.forEach((cells, i) => { if (i < slots.length) slots[i] = cells })
  return slots
}

/** Reply text -> grid rows. `rowLabels` makes it a fixed-slot grid. */
export function parsePastedGrid(text, { columns = null, rowLabels = null, rowLabelHeader = '', firstRowNumber = 0, normalizeRows = null } = {}) {
  const labeled = Array.isArray(rowLabels) && rowLabels.length > 0
  let rows = labeled ? splitFixedOrder(text, rowLabels.length) : splitTsvTolerant(text)
  rows = rows.filter((cells) => !isHeaderRow(cells, columns, rowLabelHeader))
  if (typeof normalizeRows === 'function') rows = normalizeRows(rows) || rows
  return labeled ? placeInSlots(rows, rowLabels, firstRowNumber) : rows
}

/**
 * onPaste for a grid's text box. A multi-line paste is a whole AI reply: it goes
 * to `apply` like the Paste button, instead of landing at the cursor in the
 * middle of the current data.
 */
export function pasteWholeReply(e, apply) {
  const clip = e.clipboardData?.getData('text') || ''
  if (clip.split(/\r?\n/).filter((l) => l.trim()).length < 2) return
  e.preventDefault()
  apply(clip)
}

/** Grid rows -> the text an import reads. Fixed-slot rows lead with their number. */
export function serializeGrid(grid, { labeled = false, firstRowNumber = 0 } = {}) {
  if (!labeled) return grid.map((r) => r.join('\t')).join('\n')
  return grid.map((row, i) => [String(i + firstRowNumber), ...row.map((c) => c ?? '')].join('\t')).join('\n')
}
