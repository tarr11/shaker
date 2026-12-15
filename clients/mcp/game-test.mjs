import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { mkdtemp, readFile, copyFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const dir = await mkdtemp(join(tmpdir(), 'game-agent-'))
const client = new Client({ name: 'game-integration-test', version: '1' })
try {
  await copyFile('clients/game/soundlab.json', join(dir, 'soundlab.json'))
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [
        resolve('clients/mcp/server.mjs'),
        dir,
        ...(process.env.STUDIO_URL ? ['--url', process.env.STUDIO_URL] : []),
      ],
    }),
  )
  const r = await client.callTool({ name: 'soundlab_game', arguments: { plan: 'soundlab.json' } })
  assert(!r.isError, r.content[0].text)
  const { files, events } = r.structuredContent
  assert.deepEqual(
    await readFile(join(dir, files.player)),
    await readFile('clients/game/soundlab-player.mjs'),
  )
  const game = await readFile('test-artifacts/game.html', 'utf8')
  let n = 0
  for (const event of Object.values(events))
    for (const clip of event.clips) {
      const wav = await readFile(join(dir, files.runtime, clip.file))
      assert(game.includes(wav.toString('base64')), clip.file)
      n++
    }
  assert.equal(n, 9)
  // A silent board game calculates possible moves far more often than it
  // commits them. A cue on the simulation path would play on every preview.
  const source = `
    function simulate(board, move) { return board.apply(move) }
    function previewMove(move) { return simulate(state.board, move) }
    function commit(move) {
      const captured = state.board[move.to]
      simulate(state.board, move)
      state.history.push(move)
    }
  `
  const path = join(dir, 'board.js')
  await writeFile(path, source)
  async function discover() {
    const report = await client.callTool({ name: 'soundlab_discover', arguments: {} })
    assert(!report.isError, report.content[0].text)
    return report.structuredContent
  }
  const initial = await discover()
  assert.deepEqual(
    initial.candidates.map((x) => [x.handler, x.action, x.line]),
    [
      ['commit', 'move', 7],
      ['commit', 'capture', 7],
    ],
  )
  assert(initial.draft.events.every((e) => e.mix_group === 'pieces'))
  const baked = await client.callTool({ name: 'soundlab_game', arguments: initial.draft })
  assert(!baked.isError, baked.content[0].text)
  const pieces = baked.structuredContent.events
  assert.equal(pieces['game.move'].mix_gain, pieces['game.capture'].mix_gain)
  assert(pieces['game.move'].peak_pa < pieces['game.capture'].peak_pa)
  await writeFile(
    path,
    source.replace(
      'state.history.push(move)',
      "state.history.push(move); sfx.play(captured?'game.capture':'game.move')",
    ),
  )
  const updated = await discover()
  assert.equal(updated.draft.events.length, 0)
  assert.equal(updated.candidates.length, 2)
  console.log('Board preview exclusion, shared piece gain and rescan passed')
  console.log('All 9 WAVs in the playable game match the files delivered by MCP')
} finally {
  await client.close()
  await rm(dir, { recursive: true, force: true })
}
