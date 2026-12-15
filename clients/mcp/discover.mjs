// Local static analysis only. Never load the project as a module or run its build.
import { readdir, open, realpath, stat } from 'node:fs/promises'
import { join, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const board = { preset: 'board', set: { striker: 'peg', speed: 0.48 } }
const impact = { preset: 'board', set: { striker: 'mallet' } }
const rules = [
  [
    'footstep',
    /\b(footstep|footfall|foot step|step sound|foot down|foot strike)\b/,
    { preset: 'board', set: { striker: 'gait', speed: 0.82 } },
  ],
  [
    'land',
    /\b(land|landed|landing|touch ground)\b/,
    { preset: 'board', set: { striker: 'step', speed: 1.2 } },
  ],
  ['water', /\b(splash|water enter|enter water)\b/, { preset: 'splash' }],
  [
    'collect',
    /\b(pickup|pick up|collect|collected|coin taken)\b/,
    { preset: 'bell', set: { striker: 'rod', speed: 0.45 } },
  ],
  ['impact', /\b(hit|bounce|collision|collide|impact|bounced)\b/, impact],
  [
    'door.close',
    /\bdoor\b.*\b(close|shut|slam|closed)\b|\b(close|shut|slam) door\b/,
    { preset: 'board', set: { striker: 'latch', speed: 0.8 } },
  ],
  ['door.open', /\bdoor\b.*\b(open|opened)\b|\bopen door\b/, impact],
  [
    'move',
    /\b(make|play|commit|execute|submit|confirm) move\b|\b(place|drop) (piece|tile)\b/,
    board,
  ],
  ['undo', /\bundo\b/, { preset: 'board', set: { striker: 'peg', speed: 0.24 } }],
  [
    'reset',
    /\b(reset|restart|new game)\b/,
    { preset: 'case', set: { striker: 'rattle', speed: 0.5 } },
  ],
  [
    'finish',
    /\b(victory|level complete|win game|game over|round end|finish level)\b/,
    { preset: 'bowl', set: { striker: 'rod', speed: 0.6 } },
  ],
]
const words = (name) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([a-zA-Z])([0-9])/g, '$1 $2')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .toLowerCase()
const literal = (node) => (node && ts.isStringLiteralLike(node) ? node.text : '')
const id = (node) => (node && ts.isIdentifier(node) ? node.text : '')
const member = (node) => (node && ts.isPropertyAccessExpression(node) ? id(node.name) : id(node))
function named(node) {
  if (!node) return ''
  if (ts.isCallExpression(node) && member(node.expression) === 'getElementById')
    return literal(node.arguments[0])
  if (ts.isPropertyAccessExpression(node) && member(node) === 'onclick')
    return named(node.expression)
  return member(node)
}
function label(fn) {
  const p = fn.parent
  if (fn.name) return id(fn.name)
  if (ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p)) return id(p.name)
  if (ts.isBinaryExpression(p)) return named(p.left)
  if (ts.isCallExpression(p) && ['on', 'once', 'addEventListener'].includes(member(p.expression))) {
    const event = literal(p.arguments[0])
    return event === 'click' && ts.isPropertyAccessExpression(p.expression)
      ? named(p.expression.expression)
      : event
  }
  return ''
}
const classify = (name) => rules.find(([, pattern]) => pattern.test(words(name)))
const ignoreHandler = (name) =>
  /\b(collision stay|collision exit|can|should|is|would|test|predict|simulate|preview|render|draw|check|validate|find|calculate)\b/.test(
    words(name),
  )
function scan(source, file, start, report, columnOffset = 0) {
  const tree = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  if (tree.parseDiagnostics.length) report.parseWarnings++
  const root = { name: '', hits: [], audio: false }
  const scopes = [root]
  function visit(node, scope) {
    if (ts.isFunctionLike(node) && node.body) {
      const name = label(node).slice(0, 80)
      scope = { name, hits: [], audio: false }
      scopes.push(scope)
      scope.ignore = ignoreHandler(name)
      if (!scope.ignore) {
        const rule = classify(name)
        if (rule) scope.hits.push([node, rule, 'handler'])
      }
    }
    if (ts.isIdentifier(node)) {
      if (['board', 'pieces', 'tiles'].includes(node.text)) scope.board = true
      if (['capture', 'captured', 'isCapture'].includes(node.text)) scope.capture = node.text
    }
    if (ts.isCallExpression(node)) {
      const method = member(node.expression)
      const receiver = ts.isPropertyAccessExpression(node.expression)
        ? node.expression.expression
        : null
      if (
        /^(cue|playCue|playSound|playSfx|playAudio|playOneShot|emitSound|sound|sfx|triggerSound)$/i.test(
          method,
        ) ||
        (method === 'play' &&
          (/audio|sound|sfx|music/i.test(member(receiver)) ||
            literal(node.arguments[0]).startsWith('game.')))
      )
        scope.audio = true
      if (method === 'push' && ['history', 'moveHistory', 'movesPlayed'].includes(member(receiver)))
        scope.committed = node
      if (['emit', 'trigger', 'dispatch', 'publish', 'dispatchEvent'].includes(method)) {
        const arg = node.arguments[0]
        const event =
          literal(arg) ||
          (arg && ts.isNewExpression(arg) && ['Event', 'CustomEvent'].includes(id(arg.expression))
            ? literal(arg.arguments?.[0])
            : '')
        const rule = classify(event)
        if (rule && !scope.ignore) scope.hits.push([node, rule, 'signal', event.slice(0, 80)])
      }
    }
    ts.forEachChild(node, (child) => visit(child, scope))
  }
  visit(tree, root)
  for (const scope of scopes) {
    if (scope.audio) report.audioScopes++
    if (scope.board && scope.committed && !scope.ignore) {
      scope.hits.push([scope.committed, rules.find((r) => r[0] === 'move'), 'history update'])
      if (scope.capture)
        scope.hits.push([
          scope.committed,
          ['capture', null, { preset: 'board', set: { striker: 'peg', speed: 0.95 } }],
          'branch on ' + scope.capture,
        ])
    }
    for (const [node, [action, , design], reason, event] of scope.hits) {
      const { line, character } = tree.getLineAndCharacterOfPosition(node.getStart(tree))
      const location = {
        file,
        line: line + start,
        column: character + 1 + (line === 0 ? columnOffset : 0),
        handler: scope.name || '(inline)',
        reason,
      }
      if (event) location.signal = event
      const existing = scope.audio
      if (report.candidates.length < 250)
        report.candidates.push({ action, ...location, existingAudioInScope: existing, design })
      else report.truncated = true
    }
  }
}
// Native projects use a narrower pass over conventional callback definitions.
// Preserve character positions while masking comments and literal contents.
function nativeScan(text, file, report) {
  const gd = file.endsWith('.gd')
  const ignored = gd
    ? /#[^\n]*|"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g
    : /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|@"(?:""|[^"])*"|"(?:(?:\\.)|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g
  const code = text.replace(ignored, (m) => m.replace(/[^\n]/g, ' '))
  const index = ts.computeLineStarts(code)
  const defs = gd
    ? /^[ \t]*(?:static[ \t]+)?func[ \t]+([A-Za-z_]\w*)[ \t]*\(/gm
    : /\bvoid\s+(?:[A-Za-z_]\w*::)*([A-Za-z_]\w*)\s*\([^;{}]*\)\s*(?:(?:const|override|final|noexcept)\s*)*(?:\{|=>)/g
  for (const match of code.matchAll(defs)) {
    const name = match[1]
    const rule = classify(name)
    if (!rule || ignoreHandler(name)) continue
    const pos = match.index + match[0].slice(0, match[0].indexOf('(')).lastIndexOf(name)
    const { line, character } = ts.computeLineAndCharacterOfPosition(index, pos)
    const begin = match.index + match[0].length
    let end = begin
    if (gd) {
      const next = /^[^\s]/gm
      next.lastIndex = begin
      end = next.exec(code)?.index ?? code.length
    } else if (match[0].endsWith('=>')) {
      const semi = code.indexOf(';', begin)
      end = semi === -1 ? code.length : semi
    } else {
      let depth = 1
      while (depth && end < code.length) {
        if (code[end] === '{') depth++
        if (code[end] === '}') depth--
        end++
      }
      if (depth) report.parseWarnings++
    }
    const body = code.slice(begin, end)
    const existing =
      /\b(?:PlaySound\w*|SpawnSound\w*|PlayOneShot|PlayClipAtPoint|PlaySfx|play_sound|play_sfx|cue)\s*\(|\b\w*(?:audio|sound|sfx|speaker|music)\w*\s*(?:\.|->)\s*play\s*\(/i.test(
        body,
      )
    if (existing) report.audioScopes++
    const [action, , design] = rule
    if (report.candidates.length >= 250) {
      report.truncated = true
      break
    }
    report.candidates.push({
      action,
      file,
      line: line + 1,
      column: character + 1,
      handler: name.slice(0, 80),
      reason: 'callback definition',
      existingAudioInScope: existing,
      design,
    })
  }
}
const excluded = new Set([
  'Binaries',
  'Intermediate',
  'Saved',
  'DerivedDataCache',
  'ThirdParty',
  'obj',
  'bin',
  'Logs',
  'Packages',
  'addons',
  'node_modules',
  'vendor',
  'dist',
  'build',
  'coverage',
  'target',
  'third_party',
  'test',
  'tests',
  '__tests__',
  'generated',
  'out',
  'Library',
  'Temp',
])
export async function discover(folder) {
  const root = await realpath(folder)
  if (!(await stat(root)).isDirectory()) throw Error('Expected a game project directory')
  const report = {
    scanned: 0,
    skipped: 0,
    parseWarnings: 0,
    audioScopes: 0,
    truncated: false,
    candidates: [],
  }
  let bytes = 0,
    visited = 0
  async function walk(relative, depth) {
    if (depth > 12) {
      report.truncated = true
      return
    }
    let list
    try {
      list = await readdir(join(root, relative), { withFileTypes: true })
    } catch (err) {
      if (!relative) throw err
      report.skipped++
      return
    }
    for (const item of list.sort((a, b) => a.name.localeCompare(b.name))) {
      if (
        ++visited > 10000 ||
        report.scanned >= 400 ||
        bytes >= 12 * 1024 * 1024 ||
        report.candidates.length >= 250
      ) {
        report.truncated = true
        break
      }
      if (item.name.startsWith('.') || item.isSymbolicLink()) continue
      const file = relative ? relative + '/' + item.name : item.name
      if (item.isDirectory()) {
        if (!excluded.has(item.name) && !/^sound-[a-zA-Z0-9]{6}$/.test(item.name))
          await walk(file, depth + 1)
        continue
      }
      if (
        !item.isFile() ||
        ![
          '.ts',
          '.tsx',
          '.js',
          '.jsx',
          '.mjs',
          '.cjs',
          '.html',
          '.htm',
          '.gd',
          '.cs',
          '.cpp',
          '.cc',
        ].includes(extname(file)) ||
        /\.(test|spec|min|d|bundle)\./.test(file)
      )
        continue
      let text
      try {
        const handle = await open(join(root, file), 'r')
        try {
          const size = (await handle.stat()).size
          if (size > 1024 * 1024 || bytes + size > 12 * 1024 * 1024) {
            report.skipped++
            continue
          }
          bytes += size
          text = await handle.readFile('utf8')
        } finally {
          await handle.close()
        }
        report.scanned++
        if (/\.html?$/.test(file)) {
          for (const m of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
            if (/\bsrc\s*=|\btype\s*=\s*["'](?:application\/json|importmap)/i.test(m[1])) continue
            const before = text.slice(0, m.index + m[0].indexOf('>') + 1)
            scan(
              m[2],
              file,
              before.split('\n').length,
              report,
              before.length - before.lastIndexOf('\n') - 1,
            )
          }
        } else if (/\.(gd|cs|cpp|cc)$/.test(file)) nativeScan(text, file, report)
        else scan(text, file, 1, report)
      } catch {
        report.skipped++
      }
    }
  }
  await walk('', 0)
  const actions = new Map()
  for (const candidate of report.candidates) {
    if (candidate.existingAudioInScope) continue
    if (!actions.has(candidate.action)) {
      const cue = { event: 'game.' + candidate.action, design: candidate.design }
      if (['move', 'capture', 'undo'].includes(candidate.action)) cue.mix_group = 'pieces'
      if (candidate.action === 'footstep') cue.takes = 4
      if (['land', 'footstep'].includes(candidate.action)) cue.mix_group = 'feet'
      actions.set(candidate.action, cue)
    }
  }
  report.draft = { format: 'wav', events: [...actions.values()] }
  report.review =
    'Review each candidate against actual game state changes. Avoid duplicate handler and signal hooks. Existing audio detection is approximate. Draft events are suggestions.'
  return report
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw Error('Usage: node discover.mjs /path/to/game')
  console.log(JSON.stringify(await discover(process.argv[2]), null, 2))
}
