import { sourceName } from './message-source.mjs';
import { appendShadow } from './context/shadow.mjs';
import { TODO_META, TASK_CONTEXT_META, taskContextMeta, latestTaskContext, withoutRuntime, isTaskVerificationReminder } from './task-context.mjs';
import { TODOLIST_EVENT, readTaskSnapshot, normalizeTaskSnapshot, passedTest, textOnly, todosOf } from './task-ledger.mjs';
import { promptText } from './cc-adaptation/texts.mjs';
import { withoutTaskVerification } from './task-verification.mjs';
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { isDeepStrictEqual } from 'node:util'
import { accessSync, constants, realpathSync } from 'node:fs'
import { resolve as resolvePath, extname } from 'node:path'

export const TODO_NUDGE = promptText('runtime/task-nudge.md') + '\n\n'
const RUN_TAIL_CHARS = 2000
const RUN_TIMEOUT_MS = 300_000
// Select optional pytest by its actual installation, never by test output.
// exec replaces the interpreter for plain scripts, preserving their ordinary
// argv/import behavior within the same native cancellation and timeout scope.
const PYTHON_VERIFY = `import importlib.util, os, sys
path = sys.argv[1]
if sys.path and sys.path[0] == '':
    sys.path[0] = os.getcwd()
if importlib.util.find_spec('pytest') is not None:
    import pytest
    status = pytest.main(['-x', '-q', path])
    if status != 5:
        sys.exit(status)
os.execv(sys.executable, [sys.executable, path])`

// Native source references distinguish restored copies from new human input.
// Equal text alone is not identity: two genuine submissions remain distinct.
const isUserInput = (session, event) => event.type === 'user/message' && event.data?.source?.kind === 'user'
  && !event.sourceEventSeqs?.some(seq => {
    const source = session.eventAt(seq)
    return source?.type === 'user/message' && source.data?.source?.kind === 'user'
  })

/** 用户原话清单；保留历史编号（恢复副本留空号），不让已有节选的 msg 指向其他消息。 */
function userMessages(session) {
  const items = []
  let n = 0
  for (const e of session?.snapshotEvents() ?? []) {
    if (e.type !== 'user/message' || e.data?.source?.kind !== 'user') continue
    const text = (Array.isArray(e.data.content) ? e.data.content : []).filter(b => b?.type === 'text').map(b => b.text ?? '').join('\n')
    if (text.trim()) {
      n++
      if (isUserInput(session, e)) items.push({ n, seq: e.seq, text })
    }
  }
  return items
}

// User-message numbering is independent of positional context rewrites.
export function transcriptText(session) {
  const items = userMessages(session)
  return items.length
    ? `Verbatim user messages in this session (newest last):\n${items.map(m => `[${m.n}] ${m.text}`).join('\n')}`
    : '(No user messages in this session yet)'
}

/** 折叠噪音：空白、标点、符号一律去掉；返回折叠文本与「折叠位 → 原文 UTF-16 偏移」映射 */
const NOISE = /[\s\p{P}\p{S}]/u
function fold(text) {
  let out = ''
  const map = []
  let off = 0
  for (const ch of String(text ?? '')) {
    if (!NOISE.test(ch)) { out += ch; for (let j = 0; j < ch.length; j++) map.push(off + j) }
    off += ch.length
  }
  return { out, map }
}
/** needle 在 hay 里的全部起点（允许重叠——重叠命中也算多义） */
function findAll(hay, needle) {
  const out = []
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) out.push(i)
  return out
}
/** 在 text 里按 from/to 引文定位子区间（折叠后比对，区间按原文偏移切出）→ {ok,start,end} | {err:'multi'|'none'|'inverted', field?, count?} */
function locate(text, from, to) {
  const h = fold(text)
  const nf = fold(from).out, nt = fold(to).out
  const f = nf ? findAll(h.out, nf) : []
  if (f.length === 0) return { err: 'none', field: 'from' }
  const t = nt ? findAll(h.out, nt) : []
  if (t.length === 0) return { err: 'none', field: 'to' }
  if (f.length > 1) return { err: 'multi', field: 'from', count: f.length }
  if (t.length > 1) return { err: 'multi', field: 'to', count: t.length }
  const start = h.map[f[0]]
  const end = h.map[t[0] + nt.length - 1] + 1
  if (t[0] < f[0] || t[0] + nt.length < f[0] + nf.length || end <= start) return { err: 'inverted' }
  return { ok: true, start, end }
}
const locateErrText = (r, where) => r.err === 'multi'
  ? `Rejected: "${r.field}" matches ${r.count} places in ${where}. Quote a longer fragment.`
  : r.err === 'none'
    ? `Rejected: no match for "${r.field}" in ${where}.`
    : `Rejected: "to" ends before "from" begins in ${where}.`

const box4 = (done) => done ? '[done]' : '[    ]'
/** 含节选原文的完整树（op:view 与变更回执共用） */
function renderTree(rec) {
  if (!rec.excerpts.length && !rec.tasks.length) return 'Todo list is empty.'
  const lines = ['Todo list (E = excerpt, T = task):']
  const appendTask = (t, suffix) => {
    lines.push(`  ${t.id} ${box4(t.done)} ${t.title}${suffix}`)
  }
  const groups = Map.groupBy(rec.tasks, task => task.anchor?.excerpt)
  for (const ex of rec.excerpts) {
    lines.push(`${ex.id} [msg ${ex.msg}] "${ex.text}"`)
    for (const t of groups.get(ex.id) ?? []) {
      appendTask(t, ` ← "${ex.text.slice(t.anchor.start, t.anchor.end)}"`)
    }
  }
  for (const t of rec.tasks) if (!t.anchor) appendTask(t, ' — legacy task; add its original-wording anchor with op:edit')
  return lines.join('\n')
}
// Incomplete timed-out runs are distinct from completed failing runs.
const runState = (l) => l.lastRun ? (l.lastRun.timedOut ? 'TIMEOUT' : l.lastRun.pass ? 'PASS' : 'FAIL') : 'not run yet'
/** test 链接的标识：路径 +（有 cmd 时）命令原文，跑了什么留痕 */
const testLabel = (l) => `${l.path}${l.cmd ? ` (${l.cmd})` : ''}`
const linkLine = (l) => l.kind === 'text'
  ? `${l.id} text — "${l.note}" ⚠ text evidence${l.reason ? ` — reason: "${l.reason}"` : ''}`
  : `${l.id} test ${testLabel(l)} — ${runState(l)}`
/** verify_link 的 view 与 run 回执尾部共用验证视图。 */
function renderVerifyView(rec) {
  if (!rec.tasks.length) return 'No tasks yet.'
  const lines = ['Verification view (T = task, L = link):']
  for (const t of rec.tasks) {
    if (!t.links.length) { lines.push(`${t.id} ${box4(t.done)} ${t.title} — no links`); continue }
    lines.push(`${t.id} ${box4(t.done)} ${t.title}`)
    for (const l of t.links) lines.push(`  ${linkLine(l)}`)
  }
  return lines.join('\n')
}
// Original task-completion reminders; shared by the single-model stopping hook.
const qualified = (l) => l.kind === 'text' || l.lastRun?.pass === true
const deficitClause = (l) => l.kind === 'text'
  ? `${l.id} text — "${l.note}"`
  : `${l.id} test ${testLabel(l)}, ${runState(l)}`
const reviewClause = (l) => `${l.id} text — "${l.note}"${l.reason ? ` — your reason no higher rung was runnable: "${l.reason}"` : ''}`
const REVIEW_TAIL = promptText('runtime/evidence-review.md')

/** 按文件扩展名选择运行器；未知扩展名只认可执行文件。 */
export function runnerFor(p) {
  const ext = extname(String(p ?? '')).toLowerCase()
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') return 'node'
  if (ext === '.py') return 'python'
  if (ext === '.sh') return 'bash'
  if (ext === '.ps1') return 'pwsh'
  return null
}
/** Resolve a linked file relative to the session workspace. */
function existingPath(cwd, p) {
  try {
    const real = realpathSync(resolvePath(cwd, p))
    return real
  } catch { return null }
}
// The host owns process execution, sandboxing and cancellation. This layer only
// chooses the repository's runner and interprets a completed execution.
const quoteArg = value => process.platform === 'win32'
  ? "'" + String(value).replaceAll("'", "''") + "'"
  : "'" + String(value).replaceAll("'", "'\"'\"'") + "'"
const commandFor = (command, args) => (process.platform === 'win32' ? '& ' : '') + [command, ...args].map(quoteArg).join(' ')
async function runTestLink(link, real, execute, timeoutMs) {
  const run = (command, args) => execute(commandFor(command, args), timeoutMs)
  if (link.cmd) return execute(link.cmd, timeoutMs)
  const kind = runnerFor(link.path)
  if (kind === 'node') return run(process.execPath, [real])
  if (kind === 'bash') return run('bash', [real])
  if (kind === 'pwsh') return run('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', real])
  if (kind === 'python') {
    const python = process.platform === 'win32' ? 'python' : 'python3'
    return run(python, ['-c', PYTHON_VERIFY, real])
  }
  try { accessSync(real, constants.X_OK) } catch {
    return { ok: false, timedOut: false, out: `No runner for ${link.path} — give cmd (the repository's own test command for this file), or link a .js/.mjs/.cjs/.py/.sh/.ps1 file.` }
  }
  return run(real, [])
}

export function createTodoStore({ runTimeoutMs = RUN_TIMEOUT_MS, verificationEnabled = () => true } = {}) {
  const describe = (session, text) => verificationEnabled(session) ? text : withoutTaskVerification(text)
  // Continuation control belongs to one running turn, never to task completion.
  // A restart starts a new turn; the successful tool result retains the reason.
  const turnControls = new WeakMap()
  const turnControl = (session, turn) => {
    const events = session.snapshotEvents()
    const start = events.findLast(e => e.type === 'turn/start')
    // Positional context rewrites can restore an old user message with a new seq.
    const input = events.findLast(e => e.surfaceOp === 'append' && isUserInput(session, e))
    const scope = { turn: turn ?? start?.data.turn, start: start?.seq ?? -1, input: input?.seq ?? -1 }
    let control = turnControls.get(session)
    if (!control || Object.keys(scope).some(key => control[key] !== scope[key])) {
      control = { ...scope, paused: false, reminders: new Set(), checkedThrough: events.length }
      turnControls.set(session, control)
    }
    if (turn === undefined || control.paused) return control
    const progress = tasks => JSON.stringify(tasks.map(t => [t.id, t.title, t.done, t.links.some(qualified)]))
    if (control.reminders.size) {
      for (let i = control.checkedThrough; i < events.length; i++) {
        if (events[i].type !== TODOLIST_EVENT) continue
        if (progress(normalizeTaskSnapshot(events[i].data).tasks) !== control.progress) { control.reminders.clear(); break }
      }
    }
    control.progress = progress(readTaskSnapshot(session).record.tasks)
    control.checkedThrough = events.length
    return control
  }
  const byId = items => new Map(items.map(item => [item.id, item]))
  const getRec = session => readTaskSnapshot(session).record
  // Appending the canonical event is the commit. Concurrent native task edits
  // cannot be overwritten by a verification command that started earlier.
  const commit = (session, r, next, { quiet = false } = {}) => {
    if (getRec(session) !== r) throw Error('任务清单已更新；本次操作未覆盖新任务，请重新查看任务与验证结果。')
    session.append(TODOLIST_EVENT, { todos: todosOf(next.tasks, verificationEnabled(session)), excerpts: next.excerpts, tasks: next.tasks, nextE: next.nextE, nextT: next.nextT, nextL: next.nextL, ...(quiet ? { quiet: true } : {}) })
  }
  const clone = (r) => structuredClone({ excerpts: r.excerpts, tasks: r.tasks, nextE: r.nextE, nextT: r.nextT, nextL: r.nextL })
  const err = (text) => ({ text, isError: true })
  const excerptTaskError = (message, entry, index, ex, source) => {
    const lines = [message, `Failed entry: tasks[${index}] (${JSON.stringify(entry?.title ?? '')}). No excerpt or tasks from this call were saved.`]
    const a = entry?.anchor
    if (!a || typeof a.from !== 'string' || typeof a.to !== 'string') lines.push('Each task needs its own nested anchor: {"title":"...","anchor":{"from":"words inside the excerpt","to":"words inside the excerpt"}}.')
    else if (locate(source.text, a.from, a.to).ok && !locate(ex.text, a.from, a.to).ok) lines.push(`This anchor exists in user message [${source.n}] outside the selected excerpt. Extend the outer from/to so this task is included, or use a separate excerpt for it. Anchor: ${JSON.stringify({from:a.from,to:a.to})}.`)
    lines.push(`Selected excerpt from message [${source.n}]${ex.text.length > 3000 ? ' (first 3000 characters)' : ''}:\n${JSON.stringify(ex.text.slice(0, 3000))}`)
    return err(lines.join('\n'))
  }

  /** 全局 anchor 定位（add/edit）：显式 excerpt id 优先；否则唯一命中的节选；跨节选歧义/多命中/无命中硬拒 */
  const resolveAnchor = (excerpts, anchor, index) => {
    if (!anchor || typeof anchor.from !== 'string' || !anchor.from || typeof anchor.to !== 'string' || !anchor.to) {
      return { error: 'Rejected: every task needs anchor.from and anchor.to.' }
    }
    let pool = excerpts
    if (anchor.excerpt !== undefined && anchor.excerpt !== null && anchor.excerpt !== '') {
      const ex = index.get(anchor.excerpt)
      if (!ex) return { error: `Rejected: unknown excerpt id ${anchor.excerpt}.` }
      pool = [ex]
    }
    const hits = []
    let multi
    for (const ex of pool) {
      const r = locate(ex.text, anchor.from, anchor.to)
      if (r.ok) hits.push({ ex, r })
      else if (r.err === 'multi' && !multi) multi = { ex, r }
    }
    if (hits.length === 1 && !multi) return { excerpt: hits[0].ex.id, start: hits[0].r.start, end: hits[0].r.end }
    if (hits.length > 1) {
      const ids = hits.map(h => h.ex.id)
      const listed = ids.length === 2 ? `both ${ids[0]} and ${ids[1]}` : `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}`
      return { error: `Rejected: the anchor quote appears in ${listed}. Add "excerpt" to specify.` }
    }
    if (multi) return { error: locateErrText(multi.r, `excerpt ${multi.ex.id}`) }
    return { error: `Rejected: the anchor ("${anchor.from}" → "${anchor.to}") matches no excerpt.` }
  }
  /** 建一条任务进 next 账面；返回错误文案或 undefined */
  const taskKey = (title, anchor) => JSON.stringify([title, anchor?.excerpt, anchor?.start, anchor?.end])
  const taskIndex = next => {
    const owners = new Map()
    const add = (key, id) => {
      if (!owners.has(key)) owners.set(key, new Set())
      owners.get(key).add(id)
    }
    for (const t of next.tasks) add(taskKey(t.title, t.anchor), t.id)
    return { add, excerpts: byId(next.excerpts), first: key => owners.get(key)?.values().next().value,
      remove: t => owners.get(taskKey(t.title, t.anchor)).delete(t.id) }
  }
  const buildTask = (next, index, entry, fixedExcerpt) => {
    const title = typeof entry?.title === 'string' ? entry.title.trim() : ''
    if (!title) return 'Rejected: every task needs a one-line title.'
    let a
    if (fixedExcerpt) {
      if (!entry.anchor || typeof entry.anchor.from !== 'string' || !entry.anchor.from || typeof entry.anchor.to !== 'string' || !entry.anchor.to) {
        return 'Rejected: every task needs anchor.from and anchor.to.'
      }
      const r = locate(fixedExcerpt.text, entry.anchor.from, entry.anchor.to)
      if (!r.ok) return locateErrText(r, 'the new excerpt')
      a = { excerpt: fixedExcerpt.id, from: entry.anchor.from, to: entry.anchor.to, start: r.start, end: r.end }
    } else {
      const r = resolveAnchor(next.excerpts, entry.anchor, index.excerpts)
      if (r.error) return r.error
      a = { excerpt: r.excerpt, from: entry.anchor.from, to: entry.anchor.to, start: r.start, end: r.end }
    }
    // The same title and anchor identify an existing task, not a second item.
    const key = taskKey(title, a), dup = index.first(key)
    if (dup) return `Rejected: task "${title}" with the same anchor already exists as ${dup}.`
    if (!Number.isSafeInteger(next.nextT + 1)) return 'Rejected: task ID counter exceeded safe integer limit.'
    index.add(key, `T${next.nextT}`)
    next.tasks.push({ id: `T${next.nextT++}`, title, anchor: a, done: false, links: [] })
    return undefined
  }

  /** 摘录与任务结构操作；整调用原子。 */
  const execTaskMap = (session, args) => {
    const op = args?.op
    if (op === 'transcript') return { text: transcriptText(session) }
    if (op === 'pause_turn') {
      if (typeof args.reason !== 'string' || !args.reason.trim()) return err('Rejected: op:pause_turn requires a reason stating the blocker and what is needed to continue.')
      const events = session.snapshotEvents(), start = events.findLast(e => e.type === 'turn/start')
      if (!start || events.some(e => e.seq > start.seq && e.type === 'turn/end')) return err('Rejected: op:pause_turn requires an active turn.')
      turnControl(session).paused = true
      return { text: describe(session, 'Todo and verification continuation reminders are paused for this turn. Tasks, evidence, and BT settings are unchanged.') + `\nReason: ${args.reason.trim()}\nExplain what remains incomplete and what is needed to continue, then end your response. New user input or the next turn restores the checks. This does not stop background jobs or pause an active goal.` }
    }
    const rec = getRec(session)
    if (op === 'view') return { text: renderTree(rec) }
    if (op === 'excerpt') {
      const msgs = userMessages(session)
      if (typeof args.from !== 'string' || !args.from || typeof args.to !== 'string' || !args.to) {
        return err('Rejected: op:excerpt requires from and to.')
      }
      // A unique quote resolves without a message ID; ambiguous matches require one.
      let m, loc
      if (args.msg !== undefined && args.msg !== null) {
        m = msgs.find(x => x.n === args.msg)
        if (!m) return err(`Rejected: no original user message [${args.msg}] — use op:transcript for available message numbers.`)
      } else {
        const hits = []
        let multi
        for (const x of msgs) {
          const r = locate(x.text, args.from, args.to)
          if (r.ok) hits.push({ m: x, r })
          else if (r.err === 'multi' && !multi) multi = { m: x, r }
        }
        if (hits.length === 1 && !multi) { m = hits[0].m; loc = hits[0].r }
        else if (hits.length > 1) {
          const ns = hits.map(h => `[${h.m.n}]`)
          const listed = ns.length === 2 ? `both ${ns[0]} and ${ns[1]}` : `${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}`
          return err(`Rejected: the quote appears in ${listed}. Add "msg" to specify.`)
        } else if (multi) {
          return err(locateErrText(multi.r, `message [${multi.m.n}]`))
        } else {
          return err(`Rejected: the quote ("${args.from}" → "${args.to}") matches no user message.`)
        }
      }
      // Reject an already recorded excerpt without partially changing the ledger.
      const dupEx = rec.excerpts.find(x => x.msg === m.n && x.from === args.from && x.to === args.to)
      if (dupEx) return err(`Rejected: this excerpt is already recorded as ${dupEx.id} — the todo list already covers it. Use op:add/edit/remove to change tasks, or op:view to see it.`)
      if (!loc) {
        loc = locate(m.text, args.from, args.to)
        if (!loc.ok) return err(locateErrText(loc, `message [${m.n}]`))
      }
      const next = clone(rec)
      if (!Number.isSafeInteger(next.nextE + 1)) return err('Rejected: excerpt ID counter exceeded safe integer limit.')
      const ex = { id: `E${next.nextE++}`, msg: m.n, from: args.from, to: args.to, text: m.text.slice(loc.start, loc.end) }
      next.excerpts.push(ex)
      const entries = Array.isArray(args.tasks) ? args.tasks : []
      const firstT = next.nextT, existing = taskIndex(next)
      for (const [index, entry] of entries.entries()) {
        const e = buildTask(next, existing, entry, ex)
        if (e) return excerptTaskError(e, entry, index, ex, m)
      }
      commit(session, rec, next)
      const ids = entries.length ? (entries.length === 1 ? `T${firstT}` : `T${firstT}–T${next.nextT - 1}`) : 'none'
      const head = `Excerpt ${ex.id} recorded (msg ${ex.msg}, "${ex.from}"→"${ex.to}") with ${entries.length} task${entries.length === 1 ? '' : 's'} (${ids}).`
      return { text: `${head}\n\n${renderTree(next)}` }
    }
    if (op === 'add' || op === 'edit') {
      const entries = Array.isArray(args.tasks) ? args.tasks : []
      if (!entries.length) return err(`Rejected: op:${op} requires tasks.`)
      const next = clone(rec)
      const echo = [], index = taskIndex(next)
      if (op === 'add') {
        const firstT = next.nextT
        for (const entry of entries) {
          const e = buildTask(next, index, entry)
          if (e) return err(e)
        }
        echo.push(`Tasks added: ${Array.from({ length: next.nextT - firstT }, (_, i) => `T${firstT + i}`).join(', ')}.`)
      } else {
        const tasks = byId(next.tasks)
        for (const entry of entries) {
          if (typeof entry?.id !== 'string' || !entry.id) return err('Rejected: op:edit requires an id on every task entry.')
          const t = tasks.get(entry.id)
          if (!t) return err(`Rejected: unknown task id ${entry.id}.`)
          const hasTitle = typeof entry.title === 'string' && entry.title.trim()
          const hasAnchor = entry.anchor !== undefined && entry.anchor !== null
          if (!hasTitle && !hasAnchor) return err('Rejected: op:edit entries need title or anchor.')
          const title = hasTitle ? entry.title.trim() : t.title
          let anchor = t.anchor
          if (hasAnchor) {
            const r = resolveAnchor(next.excerpts, entry.anchor, index.excerpts)
            if (r.error) return err(r.error)
            anchor = { excerpt: r.excerpt, from: entry.anchor.from, to: entry.anchor.to, start: r.start, end: r.end }
          }
          // Compare resolved ranges, not alternate quotes of the same user text.
          if (title === t.title && anchor?.excerpt === t.anchor?.excerpt && anchor?.start === t.anchor?.start && anchor?.end === t.anchor?.end) {
            echo.push(describe(session, `Task ${t.id} unchanged — its checkmark and verification links were preserved.`))
            continue
          }
          const lookup = taskKey(title, anchor), dup = index.first(lookup)
          if (dup) return err(`Rejected: task "${title}" with the same anchor already exists as ${dup}.`)
          index.remove(t)
          index.add(lookup, t.id)
          t.title = title; t.anchor = anchor
          // Only a changed task invalidates its completion and evidence, not the files.
          t.done = false
          t.links = []
          delete t.legacyVerification; delete t.legacySource
          echo.push(describe(session, `Task ${t.id} updated — its checkmark and verification links were cleared.`))
        }
      }
      commit(session, rec, next)
      return { text: `${echo.join('\n')}\n\n${renderTree(next)}` }
    }
    if (op === 'remove') {
      const ids = Array.isArray(args.ids) ? args.ids : []
      if (!ids.length) return err('Rejected: op:remove requires ids.')
      const next = clone(rec), remaining = byId(next.tasks)
      for (const id of ids) if (!remaining.delete(id)) return err(`Rejected: unknown task id ${id}.`)
      next.tasks = [...remaining.values()]
      commit(session, rec, next)
      return { text: `Tasks removed: ${ids.join(', ')}.\n\n${renderTree(next)}` }
    }
    return err(`Rejected: unknown op "${String(op)}".`)
  }

  /** 更新完成状态；删除任务由 op:remove 处理。 */
  const execCheck = (session, updates) => {
    const rec = getRec(session)
    const ups = Array.isArray(updates) ? updates : []
    if (!ups.length) return err('Rejected: op:check requires updates.')
    const next = clone(rec)
    const seen = [], tasks = byId(next.tasks)
    for (const u of ups) {
      if (typeof u?.id !== 'string' || typeof u?.done !== 'boolean') return err('Rejected: every update needs id and done.')
      const t = tasks.get(u.id)
      if (!t) return err(`Rejected: unknown task id ${u.id}.`)
      delete t.inProgress
      t.done = u.done
      seen.push([t.id, u.done])
    }
    commit(session, rec, next)
    return { text: `Updated: ${seen.map(([id, d]) => `${id} → ${d ? 'done' : 'open'}`).join(', ')}. Tasks: ${next.tasks.filter(t => t.done).length}/${next.tasks.length} done.` }
  }

  /** 验证证据操作：link/run/unlink/view。 */
  const execVerifyLink = async (session, args, cwd, signal, execute) => {
    if (!verificationEnabled(session)) return err('Task verification is disabled for this conversation.')
    const rec = getRec(session)
    const op = args?.op
    if (op === 'view') return { text: renderVerifyView(rec) }
    if (op === 'link') {
      const next = clone(rec)
      const entries = Array.isArray(args.links) ? args.links : []
      if (!entries.length) return err('Rejected: op:link requires links.')
      const staged = [], tasks = byId(next.tasks)
      for (const [index, e] of entries.entries()) {
        if (typeof e?.task !== 'string' || !e.task) return err(`Rejected: links[${index}].task is required. ${next.tasks.length ? `Use an existing task ID: ${next.tasks.map(t => t.id).join(', ')}.` : 'No tasks have been recorded; correct the rejected todo_write call before linking evidence.'} No links were saved.`)
        const t = tasks.get(e.task)
        if (!t) return err(`Rejected: unknown task id ${e?.task}.`)
        if (e.kind !== 'test' && e.kind !== 'text') return err('Rejected: kind must be "test" or "text".')
        if (e.kind === 'test' && (typeof e.path !== 'string' || !e.path.trim())) return err('Rejected: kind "test" requires path.')
        if (e.kind === 'text' && (typeof e.note !== 'string' || !e.note.trim())) return err('Rejected: kind "text" requires note.')
        // Text-only evidence retains the reason executable verification is unavailable.
        if (e.kind === 'text' && (typeof e.reason !== 'string' || !e.reason.trim())) return err('Rejected: kind "text" requires reason — why no higher rung on the evidence ladder is runnable here.')
        if (typeof e.path === 'string' && e.path.trim() && !existingPath(cwd, e.path.trim())) return err(`Rejected: no such file ${e.path.trim()}.`)
        const cmd = e.kind === 'test' && typeof e.cmd === 'string' && e.cmd.trim() ? e.cmd.trim() : null
        staged.push({ task: t, kind: e.kind, path: typeof e.path === 'string' && e.path.trim() ? e.path.trim() : null, note: typeof e.note === 'string' && e.note.trim() ? e.note.trim() : null, reason: e.kind === 'text' ? e.reason.trim() : null, cmd })
      }
      const made = []
      for (const s of staged) {
        if (!Number.isSafeInteger(next.nextL + 1)) return err('Rejected: link ID counter exceeded safe integer limit.')
        const link = { id: `L${next.nextL++}`, kind: s.kind, path: s.path, note: s.note, reason: s.reason, lastRun: null, ...(s.kind === 'test' ? { cmd: s.cmd } : { asked: false }) }
        s.task.links.push(link)
        made.push({ link, task: s.task })
      }
      commit(session, rec, next)
      const pending = made.filter(m => m.link.kind === 'test')
      const head = `Linked: ${made.map(m => m.link.kind === 'test' ? `${m.link.id} (test ${m.link.path} → ${m.task.id})` : `${m.link.id} (text → ${m.task.id})`).join(', ')}.`
      return { text: pending.length ? `${head} Pending run: ${pending.map(m => m.link.id).join(', ')}.` : head }
    }
    if (op === 'run') {
      const next = clone(rec)
      let targets = next.tasks
      if (Array.isArray(args.tasks) && args.tasks.length) {
        const tasks = byId(next.tasks)
        targets = []
        for (const id of new Set(args.tasks)) {
          const t = tasks.get(id)
          if (!t) return err(`Rejected: unknown task id ${id}.`)
          targets.push(t)
        }
      }
      const jobs = targets.flatMap(t => t.links.filter(l => l.kind === 'test').map(l => ({ t, l })))
      if (!jobs.length) return { text: 'Nothing to run: no test links on the given tasks.' }
      if (typeof execute !== 'function') return err('Native shell execution is unavailable; previous verification results are unchanged.')
      const results = []
      let current = rec
      let aborted = false
      for (const { t, l } of jobs) {
        // Cancellation is not a test result; preserve unfinished and unstarted evidence.
        if (signal?.aborted) { aborted = true; break }
        if (!verificationEnabled(session)) throw Error('Task verification was disabled; completed results were preserved and remaining checks were not started.')
        if (getRec(session) !== current) throw Error('任务清单已更新；未继续执行旧任务的验证命令，请重新查看任务。')
        const real = existingPath(cwd, l.path)
        const startedAt = Date.now(), started = performance.now()
        const r = real ? await runTestLink(l, real, execute, runTimeoutMs) : { ok: false, timedOut: false, out: `no such file ${l.path}` }
        if (r.aborted) { aborted = true; break }
        l.lastRun = { pass: r.ok, timedOut: Boolean(r.timedOut), tail: (r.out ?? '').slice(-RUN_TAIL_CHARS),
          startedAt, finishedAt: Date.now(), durationMs: Math.max(0, Math.round(performance.now() - started)),
          // Only the native runner can supply execution identity. Old evidence
          // and results without a completed native call retain unknown provenance.
          execution: r.execution ?? null }
        // Each independent result follows the ordinary native persistence path
        // before another command starts. A later cancellation, denial or edit
        // needs no special partial-batch save and cannot erase completed work.
        commit(session, current, next)
        current = getRec(session)
        // A synchronous native observer may publish a new task snapshot while
        // append notifies listeners. Never adopt that edit as our own revision.
        if (!isDeepStrictEqual(current, next)) throw Error('任务清单已更新；本次结果已留在历史中，未继续执行旧任务。')
        results.push({ t, l, pass: r.ok, timedOut: l.lastRun.timedOut, timeoutMs: r.timeoutMs ?? runTimeoutMs, tail: l.lastRun.tail })
      }
      // Completed failure is a valid result, not a broken tool. Always retain
      // command/output evidence, and distinguish timeout from a completed failure.
      const ran = results.length ? `Ran ${results.length} linked test${results.length === 1 ? '' : 's'}: ${results.map(r =>
        r.timedOut ? `${testLabel(r.l)} TIMEOUT after ${Math.round(r.timeoutMs / 1000)}s (${r.t.id} — did not finish; this is not a test failure. Narrow the command to the tests that cover this task.)`
          : `${testLabel(r.l)} ${r.pass ? 'PASS' : 'FAIL'} (${r.t.id}, output tail: "${r.tail}")`).join(' · ')}` : ''
      const head = !aborted ? ran
        : ran ? `${ran} · Run aborted: ${jobs.length - results.length} not finished — their previous results are unchanged.`
          : 'Run aborted before any linked test finished — previous results are unchanged.'
      return { text: `${head}\n\n${renderVerifyView(next)}` }
    }
    if (op === 'unlink') {
      const next = clone(rec)
      const ids = Array.isArray(args.ids) ? args.ids : []
      if (!ids.length) return err('Rejected: op:unlink requires ids.')
      const found = [], owners = new Map(), removed = new Set(ids)
      for (const task of next.tasks) for (const link of task.links) owners.set(link.id, task)
      for (const id of ids) {
        const t = owners.get(id)
        if (!t) return err(`Rejected: unknown link id ${id}.`)
        found.push([t, id])
      }
      for (const t of new Set(found.map(([task]) => task))) t.links = t.links.filter(l => !removed.has(l.id))
      commit(session, rec, next)
      return { text: `Unlinked: ${found.map(([t, id]) => `${id} (${t.id})`).join(', ')}.` }
    }
    return err(`Rejected: unknown op "${String(op)}".`)
  }

  const gateState = (session) => {
    const rec = getRec(session)
    const undone = rec.tasks.filter(t => !t.done).length
    const unqualified = verificationEnabled(session) ? rec.tasks.filter(t => !t.links.some(qualified)).length : 0
    return { pass: rec.tasks.length === 0 || (undone === 0 && unqualified === 0), undone, unqualified, total: rec.tasks.length }
  }
  const blockingLines = (rec, { todo = true, verification = true } = {}) => rec.tasks
    .filter(t => (todo && !t.done) || (verification && !t.links.some(qualified)))
    .map(t => `${t.id} ${box4(t.done)} ${t.title}${verification ? ` — ${t.links.length ? t.links.map(deficitClause).join(' · ') : 'no link to real, valid evidence that the task is done'}` : ''}`)
  const unresolvedText = (session, options) => `[todo list] Unresolved tasks remain:\n${blockingLines(getRec(session), { ...options, verification: verificationEnabled(session) && options?.verification !== false }).join('\n')}\nContinue the permitted work that remains. A summary of progress is not completion of these tasks.`
  const unqualifiedText = (session) => {
    if (!verificationEnabled(session)) return undefined
    const rec = getRec(session), heading = rec.tasks.every(t => t.done)
      ? '[todo list] Every task is checked off, but these lack qualifying evidence:'
      : '[todo list] These tasks lack qualifying evidence:'
    return `${heading}\n${blockingLines(rec, { todo: false }).join('\n')}\nLink real evidence, or uncheck what is not actually done.`
  }
  const reviewTargets = (rec) => rec.tasks.filter(t => textOnly(t) && t.links.some(l => l.kind === 'text' && l.asked !== true))
  const releaseSummary = (session) => {
    const rec = getRec(session)
    return { total: rec.tasks.length, done: rec.tasks.filter(t => t.done).length, tested: rec.tasks.filter(passedTest).length, textOnly: rec.tasks.filter(textOnly).length }
  }
  const textReviewLinkIds = (session) => reviewTargets(getRec(session)).flatMap(t => t.links.filter(l => l.kind === 'text' && l.asked !== true).map(l => l.id))
  const textReviewText = (session) => {
    if (!verificationEnabled(session)) return undefined
    const targets = reviewTargets(getRec(session))
    if (!targets.length) return undefined
    const lines = targets.map(t => `${t.id} ${box4(t.done)} ${t.title} — ${t.links.filter(l => l.kind === 'text').map(reviewClause).join(' · ')}`)
    return `[todo list] Tasks whose only evidence is a text record:\n${lines.join('\n')}\n${REVIEW_TAIL}`
  }
  // Mark only links included in the delivered review; newly linked evidence gets its own review.
  const markTextReviewed = (session, ids) => {
    const rec = getRec(session), next = clone(rec), included = new Set(ids)
    let n = 0
    for (const t of reviewTargets(next)) for (const l of t.links) {
      if (l.kind === 'text' && l.asked !== true && included.has(l.id)) { l.asked = true; n++ }
    }
    if (n) commit(session, rec, next, { quiet: true })
    return n
  }

  // Compare the live Todo/runtime block with the current ledger at request boundaries.
  const retireVerificationReminders = session => {
    for (const seq of [...session.surface.nodes]) {
      const event = session.eventAt(seq)
      if (event.type === 'user/message' && isTaskVerificationReminder(event.data)) appendShadow(session, [seq])
    }
  }
  const maintainInjection = (session, options = {}) => {
    let live = session.surface.nodes.map(seq => session.eventAt(seq)).filter(e => e.type === 'user/message' && (sourceName(e.data?.source) === 'oh-my-dsh:tasks' || e.data?.[TODO_META]));
    const desired = latestTaskContext(session, options.runtime);
    // Disabling removes only our state section, including compressed carriers.
    if (!desired?.meta.runtime) {
      for (const e of live.filter(e => taskContextMeta(e.data)?.runtime)) {
        const restored = withoutRuntime(e.data);
        if (restored) session.append('user/message', { ...restored, id: crypto.randomUUID() },
          { surfaceOp: { op: 'replace', startSeq: e.seq, endSeq: e.seq }, sourceEventSeqs: [e.seq] });
        else appendShadow(session, [e.seq]);
      }
      live = session.surface.nodes.map(seq => session.eventAt(seq)).filter(e => e.type === 'user/message' && (sourceName(e.data?.source) === 'oh-my-dsh:tasks' || e.data?.[TODO_META]));
    }
    if (!desired) return undefined;
    // Budget-only updates share the existing summary exclusion and compaction
    // cleanup, but never replace the baseline for full Todo/state delivery.
    const last = live.findLast(e => !taskContextMeta(e.data)?.budgetOnly), meta = taskContextMeta(last?.data);
    const text = last?.data.content[last.data[TODO_META]?.index ?? 0]?.text;
    // The full block always follows the original node-based cadence.
    const same = meta ? meta.todoText === desired.meta.todoText && (meta.runtime?.key ?? null) === (desired.meta.runtime?.key ?? null) : text === desired.text;
    if (same) {
      const budget = desired.meta.runtime?.budget;
      const previous = taskContextMeta(live.findLast(e => taskContextMeta(e.data)?.runtime?.budget)?.data)?.runtime.budget;
      if (!budget?.every || !previous || budget.rounds - previous.rounds < budget.every) return undefined;
      const runtime = { ...desired.meta.runtime, text: budget.text };
      return session.append('user/message', { ...createUserMessage({ content: [{ type: 'text', text: budget.text }], source: { kind: 'plugin:oh-my-dsh:tasks' } }),
        [TASK_CONTEXT_META]: { todoText: null, runtime, budgetOnly: true } }, { surfaceOp: 'append' });
    }
    const msg = { ...createUserMessage({ content: [{ type: 'text', text: desired.text }], source: { kind: 'plugin:oh-my-dsh:tasks' } }), [TASK_CONTEXT_META]: desired.meta };
    return session.append('user/message', msg, { surfaceOp: 'append' });
  }

  return { execTaskMap, execCheck, execVerifyLink, releaseSummary, gateState, unresolvedText, unqualifiedText, textReviewText, textReviewLinkIds, markTextReviewed, retireVerificationReminders, maintainInjection, turnControl, resetTurnControl: session => turnControls.delete(session), snapshot: session => clone(getRec(session)) }
}
