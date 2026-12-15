import assert from 'node:assert/strict'
import { endpoint } from './endpoint.mjs'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
assert.equal(endpoint('https://example.test:8383/'), 'https://example.test:8383')
for (const invalid of [
  'http://example.test',
  'https://example.test/path',
  'https://user@example.test',
  'https://example.test/?a=1',
])
  assert.throws(() => endpoint(invalid))
const dir = await mkdtemp(join(tmpdir(), 'soundlab-test-'))
const demo = await mkdtemp(join(tmpdir(), 'soundlab-project-'))
let client = new Client({ name: 'soundlab-test', version: '1.0.0' })
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [
    fileURLToPath(new URL('server.mjs', import.meta.url)),
    dir,
    '--project',
    demo,
    ...process.argv.slice(2),
  ],
})
const links = new Map()
async function call(name, args = {}, expectError = false) {
  const r = await client.callTool({ name: 'soundlab_' + name, arguments: args }, undefined, {
    timeout: 180000,
  })
  assert.equal(!!r.isError, expectError, r.content[0].text.slice(0, 450))
  if (expectError) return
  assert.deepEqual(JSON.parse(r.content[0].text), r.structuredContent)
  for (const item of r.content.slice(1)) {
    assert.equal(item.type, 'resource_link')
    links.set(item.name, item.uri)
  }
  return r.structuredContent
}
const read = (file) => readFile(join(dir, file))
try {
  await writeFile(
    join(demo, 'game.ts'),
    `// function onPickup() {}
throw Error('never execute the game')
const label = "onLanding"
function previewMove(){ board.history.push(1) }
function onFootstep(speed: number){ player.move(speed) }
function onCollisionEnter(){ playSound('hit') }
function run(){ bus.emit("levelComplete") }
`,
  )
  await writeFile(join(demo, 'world.html'), '<script>function openDoor(){ door.open() }</script>')
  await writeFile(join(demo, 'game.spec.js'), 'function onSplash(){}')
  await symlink(join(demo, 'game.ts'), join(demo, 'copy.ts'))
  await client.connect(transport)
  const audit = await call('discover')
  assert.equal(audit.parseWarnings, 0)
  assert.equal(audit.scanned, 2)
  assert.deepEqual(
    audit.candidates.map((x) => x.action),
    ['footstep', 'impact', 'finish', 'door.open'],
  )
  assert.equal(audit.candidates[0].line, 5)
  assert.equal(audit.candidates[1].existingAudioInScope, true)
  assert.equal(audit.candidates[3].column, 9)
  assert.deepEqual((await call('discover', { offset: 1, limit: 1 })).candidates, [
    audit.candidates[1],
  ])
  assert.deepEqual(
    audit.draft.events.map((x) => x.event),
    ['game.footstep', 'game.finish', 'game.door.open'],
  )
  const fromAudit = await call('game', audit.draft)
  const steps = fromAudit.events['game.footstep']
  assert.equal(steps.select, 'cycle')
  assert.deepEqual(
    steps.clips.map((x) => x.seed),
    [42, 43, 44, 45],
  )
  const stepFiles = await Promise.all(
    steps.clips.map((c) => read(fromAudit.files.runtime + '/' + c.file)),
  )
  assert.equal(new Set(stepFiles.map((x) => x.toString('base64'))).size, 4)
  assert(!fromAudit.events['game.impact'])

  await writeFile(
    join(demo, 'hero.cpp'),
    `
// void Hero::OnSplash() {}
void AHero::Landed(const FHitResult& Hit) {
    auto t = TEXT("void OnPickup() { }");
    if (ready) { notify(); }
}
void AHero::OnFootstep() { UGameplayStatics::PlaySoundAtLocation(this, sound, pos); }
`,
  )
  await writeFile(
    join(demo, 'player.cs'),
    `
/* void OnPickup() {} */
private void OnCollisionEnter2D(Collision2D hit) { Apply(hit); }
void OnCollisionStay2D(Collision2D hit) {}
void OnCollisionExit2D(Collision2D hit) {}
void OnPickup() => audioSource.PlayOneShot(coin);
`,
  )
  await writeFile(
    join(demo, 'door.gd'),
    `
# func on_collect():
func _on_door_closed() -> void:
    $AudioStreamPlayer.play()
func _on_enter_water():
    splash()
`,
  )
  await writeFile(
    join(demo, 'world.html'),
    '<script>function openDoor(){ cue("game.door.open") }</script>',
  )
  const second = await call('discover')
  assert.deepEqual(
    second.candidates
      .filter((x) => x.reason === 'callback definition')
      .map((x) => [x.handler, x.action, x.existingAudioInScope]),
    [
      ['_on_door_closed', 'door.close', true],
      ['_on_enter_water', 'water', false],
      ['Landed', 'land', false],
      ['OnFootstep', 'footstep', true],
      ['OnCollisionEnter2D', 'impact', false],
      ['OnPickup', 'collect', true],
    ],
  )
  assert(!second.draft.events.some((x) => x.event === 'game.door.open'))
  assert.equal(second.draft.events.find((x) => x.event === 'game.land').mix_group, 'feet')
  console.log((await client.listTools()).tools.map((t) => t.name))
  const guide = (await client.listResources()).resources.find((x) => x.uri === 'soundlab://guide')
  assert(guide)
  assert(
    (await client.readResource({ uri: guide.uri })).contents[0].text.includes(
      'soundlab_variations',
    ),
  )
  await assert.rejects(client.readResource({ uri: 'soundlab://output/any/other.json' }))
  const { examples } = await call('examples', { query: 'loose bead' })
  assert.equal(examples.length, 1)
  const sample = await call('design', { example: examples[0].id, preview: false })
  assert.equal(sample.settings.striker, 'rattle')
  const revision = await call('design', {
    example: examples[0].id,
    set: { speed: 1.2 },
    preview: false,
  })
  assert.equal(revision.settings.speed, 1.2)
  assert.equal(revision.settings.striker, 'rattle')
  const catalog = await call('catalog')
  assert.equal(catalog.objects.length, 14)
  assert((await call('catalog', { striker: 'rod' })).controls.length)
  await call('design', { preset: 'unknown' }, true)
  await call('design', { preset: 'bar', set: { typo: 1 } }, true)
  await call('design', { recipe: '../outside.json' }, true)
  await symlink(fileURLToPath(new URL('package.json', import.meta.url)), join(dir, 'escape.json'))
  await call('design', { recipe: 'escape.json' }, true)
  const a = await call('design', { preset: 'bar', set: { material: 'brass', striker: 'rod' } })
  assert(!('obj' in a.settings))
  assert(a.diagnostics.first_hz > 0)
  const wav = await read(a.files.wav)
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  const saved = await read(a.files.recipe)
  const b = await call('design', { recipe: a.files.recipe, set: { size_mm: 250 } })
  assert(b.diagnostics.first_hz > a.diagnostics.first_hz)
  assert.deepEqual(await read(a.files.recipe), saved)
  const report = await call('inspect', { recipe: a.files.recipe, limit: 3 })
  assert.equal(report.modes.length, 3)
  assert.equal(report.modes[0].hz, a.diagnostics.first_hz)
  assert(!('positions' in report))
  const variation = await call('variations', {
    base: { recipe: a.files.recipe },
    takes: [
      { label: 'Original' },
      { label: 'Shorter', set: { size_mm: 250 } },
      { label: 'Kitchen', room: 'Kitchen' },
    ],
  })
  assert.deepEqual(await read(variation.results[0].wav), wav)
  assert.deepEqual(await read(variation.results[1].wav), await read(b.files.wav))
  const inRoom = JSON.parse(await read(variation.results[2].recipe))
  assert.equal(inRoom.size_mm, JSON.parse(saved).size_mm)
  assert(inRoom.room)
  assert.equal(JSON.parse(await read(variation.files.manifest)).takes[1].label, 'Shorter')
  const chosen = await call('export', { recipe: variation.results[1].recipe, format: 'wav' })
  assert.deepEqual(await read(chosen.files.wav), await read(b.files.wav))
  await call(
    'variations',
    { base: { preset: 'bar' }, takes: [{ label: 'same' }, { label: 'Same' }] },
    true,
  )
  const low = await call('resize', { recipe: a.files.recipe, first_hz: 880 })
  assert(low.within_one_percent)
  const replay = await call('inspect', { recipe: low.files.recipe })
  assert.equal(replay.modes[0].hz, low.after.first_hz)
  await call('resize', { recipe: a.files.recipe, first_hz: 880, mass_kg: 1 }, true)
  const game = await call('game', {
    events: [
      { event: 'player.land', recipe: a.files.recipe, speeds_m_s: [0.4, 1, 2] },
      { event: 'river.enter', preset: 'splash', takes: 3 },
      { event: 'cart.move', example: '15' },
    ],
  })
  assert(
    (await read(game.files.player)).toString().includes('export function createSoundlabPlayer'),
  )
  assert.equal(game.events['player.land'].select, 'nearest_speed')
  assert.equal(game.events['river.enter'].select, 'cycle')
  assert.equal(game.events['cart.move'].loop, true)
  const ready = JSON.parse(await read(game.files.runtime + '/events.json'))
  assert.deepEqual(ready.events, game.events)
  for (const cue of Object.values(game.events))
    for (const { file } of cue.clips) {
      assert.equal((await read(game.files.runtime + '/' + file)).toString('ascii', 0, 4), 'RIFF')
    }
  const gameReplay = await call('game', { plan: game.files.plan })
  assert.deepEqual(gameReplay.events, game.events)
  assert.deepEqual(await read(gameReplay.files.archive), await read(game.files.archive))
  await call(
    'game',
    {
      events: [
        { event: 'cart.move', preset: 'bar' },
        { event: 'cart_move', preset: 'bar' },
      ],
    },
    true,
  )
  await call('game', { events: [{ event: 'cart.move', preset: 'bar', speeds_m_s: [2, 1] }] }, true)
  await call('game', { events: [{ event: 'cart.move', preset: 'bar', takes: 2 }] }, true)
  const scene = await call('scene', {
    format: 'unreal',
    entries: [
      { path: '/Room/Bar', recipe: a.files.recipe },
      { path: '/Room/Copy', recipe: a.files.recipe, set: { material: 'oak' } },
      { path: '/Room/Unknown', preset: 'unknown' },
    ],
  })
  assert.equal(scene.rendered, 2)
  assert.equal(scene.failed, 1)
  assert.equal(scene.entries[0].folder, 'prop_0000')
  assert.equal(scene.entries[1].folder, 'prop_0001')
  assert.equal(scene.entries[2].path, '/Room/Unknown')
  assert.match(scene.entries[2].error, /Unknown preset/)
  assert.equal((await read(scene.files.archive)).toString('ascii', 0, 2), 'PK')
  assert.deepEqual(JSON.parse(await read(scene.files.index)), scene.entries)
  await call(
    'scene',
    {
      format: 'wav',
      entries: [
        { path: 'A', preset: 'bar' },
        { path: 'A', preset: 'bar' },
      ],
    },
    true,
  )
  const compare = await call('compare', { recipes: [a.files.recipe, b.files.recipe] })
  assert.deepEqual(await read(compare.files.A), wav)
  for (const path of [compare.files.page, compare.files.A, compare.files.A_recipe]) {
    const result = await client.readResource({ uri: links.get(path) })
    assert.deepEqual(Buffer.from(result.contents[0].blob, 'base64'), await read(path))
  }
  await writeFile(join(dir, compare.files.A_recipe), '{}')
  await assert.rejects(client.readResource({ uri: links.get(compare.files.A_recipe) }))
  assert((await read(compare.files.page)).toString().includes('B.wav'))
  const fit = await call('fit', { mode: 'material', recipe: a.files.recipe, first_hz: 1100 })
  assert(fit.settings.properties.young_gpa > 0)
  const adjusted = await call('design', { recipe: fit.files.recipe })
  assert(Math.abs(adjusted.diagnostics.first_hz - 1100) < 1)
  const same = await call('export', { recipe: a.files.recipe, format: 'wav' })
  assert.deepEqual(await read(same.files.wav), wav)
  console.log('Replayed brass bar, changed length', a.diagnostics.first_hz, b.diagnostics.first_hz)
  const peaks = await call('measure', { wav: a.files.wav, recipe: a.files.recipe })
  assert(peaks.peaks.length > 0 && peaks.comparison.rows.length > 0)
  const usd = await call('export', { recipe: a.files.recipe, format: 'usd' })
  const imported = await call('import', { file: usd.files.usd })
  assert.equal(imported.entries[0].settings.material, 'brass')
  await writeFile(join(dir, 'bar.obj'), JSON.parse(saved).obj)
  assert((await call('import', { file: 'bar.obj' })).entries[0].files.recipe)
  const water = await call('design', { preset: 'flow', set: { seconds: 1 }, room: 'Kitchen' })
  const ir = await call('export', { recipe: water.files.recipe, format: 'ir' })
  assert(ir.bytes > 100)
  for (const format of ['bank', 'unreal']) {
    const bank = await call('export', { recipe: a.files.recipe, format })
    assert.equal((await read(bank.files[format])).toString('ascii', 0, 2), 'PK')
  }
  await client.close()
  client = new Client({ name: 'soundlab-restart', version: '1.0.0' })
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [
        fileURLToPath(new URL('server.mjs', import.meta.url)),
        dir,
        '--project',
        demo,
        ...process.argv.slice(2),
      ],
    }),
  )
  const history = await call('history', { query: 'brass shorter' })
  assert.equal(history.total, 1)
  assert.equal(history.runs[0].operation, 'variations')
  const recovered = history.runs[0].files.B_recipe
  assert.equal(recovered, variation.results[1].recipe)
  const chosenAfterRestart = await call('export', { recipe: recovered, format: 'wav' })
  assert.deepEqual(await read(chosenAfterRestart.files.wav), await read(b.files.wav))
  const page = await call('history', { limit: 2, offset: 1 })
  assert.equal(page.runs.length, 2)
  assert(page.runs[0].created >= page.runs[1].created)
  assert.equal((await call('history', { query: 'nothing-matches-here' })).total, 0)
  await rm(join(dir, recovered))
  assert(!(await call('history', { query: 'brass shorter' })).runs[0].files.B_recipe)
  console.log('MCP workspace checks and cross-session take recovery passed')
} finally {
  await client.close()
  await rm(demo, { recursive: true, force: true })
  await rm(dir, { recursive: true, force: true })
}
