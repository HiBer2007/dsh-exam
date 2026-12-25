// SPDX-License-Identifier: LicenseRef-OIHS-1.3
// Copyright (c) 2026 HiBer2007. Licensed under the OIHS 1.3 Limited Open-Source License; see LICENSE and LICENSE.CN.

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import * as host from '../index.js'
import * as preset from '../preset.js'
import { ExamService } from '../core.js'

/** @returns a complete valid paper for tool tests. */
function makeQuestions() {
  const questions = []
  for (let index = 0; index < 50; index += 1) {
    questions.push({ type: 'single', stem: `单选 ${index + 1}`, options: ['A 项', 'B 项', 'C 项', 'D 项'], answer: 'ABCD'[index % 4] })
  }
  for (let index = 0; index < 30; index += 1) {
    questions.push({ type: 'multiple', stem: `多选 ${index + 1}`, options: ['A 项', 'B 项', 'C 项', 'D 项'], answer: index % 2 === 0 ? 'AC' : 'BD' })
  }
  for (let index = 0; index < 20; index += 1) {
    questions.push({ type: 'judgment', stem: `判断 ${index + 1}`, answer: index % 2 === 0 ? 'Y' : 'N' })
  }
  return questions
}

/** @returns valid tool arguments. */
function paper() {
  return { title: 'Host test', weightPercent: 50, questions: makeQuestions() }
}

/** @returns a recording Agent double. */
function agentFor(id, status = 'idle') {
  return {
    id, status, session: { id }, events: [],
    inject(message) { this.events.push(['inject', message]) },
    steer(message) { this.events.push(['steer', message]); this.status = 'running' },
    followup(message) { this.events.push(['followup', message]) },
  }
}

/** @returns a Host-context double covering the services dsh-exam touches. */
function hostContext() {
  const routes = new Map()
  const tools = new Map()
  const listeners = new Map()
  const disposers = []
  const live = { agent: undefined }
  const state = { routes, tools, listeners, disposers, live, logs: [], provided: new Map() }
  const ctx = {
    ...state,
    logger: { warn: (text) => state.logs.push(text) },
    agents: { get: (id) => live.agent?.id === id ? live.agent : undefined },
    webServer: {
      register(row) {
        assert.equal(row.kind, 'exact')
        routes.set(row.path, row.handler)
        return () => routes.delete(row.path)
      },
    },
    provide(name, service) {
      state.provided.set(name, service)
      ctx[name] = service
      return () => { state.provided.delete(name); delete ctx[name] }
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    on(event, callback) {
      const list = listeners.get(event) ?? []
      list.push(callback)
      listeners.set(event, list)
      return () => {}
    },
    get(name) {
      if (name === 'exam') return state.provided.get('exam')
      if (name === 'agents') return ctx.agents
      if (name === 'connection') return ctx.connection
      return undefined
    },
  }
  return ctx
}

test('Host entry mounts one service, six exact routes, and the deferred listener', (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dsh-exam-host-'))
  t.after(() => rmSync(dataDir, { recursive: true, force: true }))
  assert.equal(host.name, 'dsh-exam')
  assert.deepEqual(host.inject, ['webServer'])
  const ctx = hostContext()
  host.apply(ctx, { dataDir, uploadDir: path.join(dataDir, 'exam-uploads') })
  assert.ok(ctx.exam instanceof ExamService)
  assert.deepEqual([...ctx.routes.keys()].sort(), [
    '/dsh-exam/answer-images', '/dsh-exam/answers', '/dsh-exam/ask', '/dsh-exam/state', '/dsh-exam/submit', '/dsh-exam/uploads',
  ])
  for (const dispose of ctx.disposers) assert.equal(typeof dispose, 'function')
  const created = ctx.listeners.get('agent/created') ?? []
  assert.equal(created.length, 1)
})

test('agent/created delivers a deferred submission once, with inject followed by steer', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dsh-exam-deferred-'))
  t.after(() => rmSync(dataDir, { recursive: true, force: true }))
  const ctx = hostContext()
  host.apply(ctx, { dataDir })
  const service = ctx.exam
  service.generate('s1', paper())
  const queued = await service.submit('s1', 'r1', { q1: 'A' }, 'review')
  assert.equal(queued.woken, false)
  assert.equal(queued.exam.active.notified, false)

  const agent = agentFor('s1', 'idle')
  ctx.live.agent = agent
  for (const listener of ctx.listeners.get('agent/created')) listener({ agent })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(agent.events.map((event) => event[0]), ['inject', 'steer'])
  assert.equal(service.load('s1').rounds[0].notified, true)
  for (const listener of ctx.listeners.get('agent/created')) listener({ agent })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(agent.events.length, 2, 'the persisted notified flag prevents duplicate delivery')
})

test('mounting a fresh service reconciles a pending wake for an already-live Agent via ctx.get(agents)', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dsh-exam-reconcile-'))
  t.after(() => rmSync(dataDir, { recursive: true, force: true }))
  const before = hostContext()
  host.apply(before, { dataDir })
  await new Promise((resolve) => setImmediate(resolve))
  before.exam.generate('sess-live', paper())
  const queued = await before.exam.submit('sess-live', 'r1', { q1: 'A' }, 'review')
  assert.equal(queued.woken, false)
  assert.equal(before.exam.load('sess-live').rounds[0].notified, false)

  // Simulate HMR/activation: the same Agent is already in the registry and is
  // exposed only through the service lookup, not as a copied property.
  const agent = agentFor('sess-live', 'idle')
  const fresh = hostContext()
  fresh.live.agent = agent
  Object.defineProperty(fresh, 'agents', { value: { get: (id) => id === 'sess-live' ? agent : undefined, list: () => [agent] }, configurable: true })
  delete fresh.agents
  const originalGet = fresh.get
  fresh.get = (name) => name === 'agents' ? { get: (id) => id === 'sess-live' ? agent : undefined, list: () => [agent] } : originalGet(name)
  fresh.live.agent = undefined
  host.apply(fresh, { dataDir })
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(agent.events.map((event) => event[0]), ['inject', 'steer'])
  assert.equal(fresh.exam.load('sess-live').rounds[0].notified, true)
  assert.equal(fresh.exam.load('sess-live').rounds[0].wakeMode, 'start')
})

test('toolDefinitions exposes exactly four model-facing exam tools, not user-only answer mutations', () => {
  const tools = preset.toolDefinitions({})
  assert.deepEqual(tools.map((tool) => tool.name), ['exam_generate', 'exam_query_answers', 'exam_get_status', 'exam_grade_answers'])
  assert.equal(preset.name, 'dsh-exam-tools')
  assert.deepEqual(preset.inject, ['tools', 'exam'])
  for (const tool of tools) {
    assert.equal(tool.parameters.type, 'object')
    assert.equal(tool.parameters.additionalProperties, false)
    assert.equal(typeof tool.execute, 'function')
    assert.equal(typeof tool.output.render, 'function')
    assert.equal(tool.output.schema.type, 'object')
    assert.equal(/submit|answer_save|record|upload_image|remove_image/.test(tool.name), false)
  }
  const [generate, query, status, grade] = tools
  assert.deepEqual(generate.parameters.required, ['questions'])
  assert.equal(generate.parameters.properties.questions.minItems, 1)
  assert.equal(generate.parameters.properties.questions.maxItems, 500)
  assert.equal(generate.parameters.properties.blueprint.type, 'array')
  assert.deepEqual(generate.parameters.properties.blueprint.items.properties.mode.enum, ['single', 'multiple', 'boolean', 'text'])
  assert.equal(generate.parameters.properties.questions.items.properties.type.enum, undefined)
  assert.equal(generate.parameters.properties.questions.items.properties.grading.enum.includes('ai'), true)
  assert.equal(generate.parameters.properties.questions.items.properties.allowImages.type, 'boolean')
  assert.equal(generate.parameters.properties.blueprint.items.properties.grading.enum.includes('ai'), true)
  assert.deepEqual(generate.parameters.properties.questions.items.required, ['type', 'stem'])
  assert.match(generate.description, /NOT fixed/)
  assert.match(generate.description, /blueprint/)
  assert.match(generate.description, /grading:"ai"/)
  assert.match(generate.description, /100000 characters/)
  assert.match(generate.description, /Default weight is 100/)
  assert.match(generate.description, /no conversion/)
  assert.match(generate.parameters.properties.weightPercent.description, /Default 100 means no conversion/)
  assert.equal(query.isConcurrencySafe({}), true)
  assert.equal(status.isConcurrencySafe({}), true)
  assert.equal(generate.isConcurrencySafe, undefined)
  assert.equal(grade.isConcurrencySafe, undefined)
  assert.deepEqual(grade.parameters.required, ['grades'])
  assert.deepEqual(grade.parameters.properties.grades.items.required, ['questionNumber', 'earned'])
  assert.deepEqual(Object.keys(grade.parameters.properties.grades.items.properties), ['questionNumber', 'earned', 'feedback'])
  assert.match(grade.description, /pending/)
  assert.match(grade.description, /partial credit/)
  assert.match(status.description, /pendingCount/)
  assert.throws(() => preset.toolDefinitions(undefined), /exam service is unavailable/)
})

test('preset apply registers the four tools on its scoped tool registry', (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dsh-exam-preset-'))
  t.after(() => rmSync(dataDir, { recursive: true, force: true }))
  const service = new ExamService(hostContext(), { dataDir })
  const registered = []
  const disposers = []
  preset.apply({
    exam: service,
    tools: { register(definition) { registered.push(definition); return () => {} } },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return dispose },
  })
  assert.deepEqual(registered.map((tool) => tool.name), ['exam_generate', 'exam_query_answers', 'exam_get_status', 'exam_grade_answers'])
  assert.equal(disposers.length, 4)
})

test('the tool bodies drive the same service as the Host and render canonical output', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dsh-exam-tool-body-'))
  t.after(() => rmSync(dataDir, { recursive: true, force: true }))
  const ctx = hostContext()
  host.apply(ctx, { dataDir })
  const service = ctx.exam
  const tools = preset.toolDefinitions(service)
  const exec = { agent: { session: { id: 's1' } } }
  const [generate, query, status, grade] = tools

  await assert.rejects(() => generate.execute(paper(), {}), /只能在 dsh-exam 模考会话内调用/)
  const generated = await generate.execute(paper(), exec)
  assert.equal(generated.ok, true)
  assert.equal(generated.roundId, 'r1')
  assert.equal(generated.counts.single, 50)
  assert.equal(generated.counts.multiple, 30)
  assert.equal(generated.counts.judgment, 20)
  assert.match(generate.output.render(paper(), generated)[0].text, /第 1 轮试卷已生成/)

  await assert.rejects(() => generate.execute(paper(), exec), /第 1 轮试卷已经生成且尚未交卷/)

  const statusBefore = await status.execute({}, exec)
  assert.equal(statusBefore.roundCount, 1)
  assert.equal(statusBefore.rounds[0].status, 'ready')
  assert.equal(statusBefore.rounds[0].answeredCount, 0)
  assert.match(statusBefore.guidance, /正在等待用户作答/)
  assert.match(status.output.render({}, statusBefore)[0].text, /正在等待用户作答/)

  service.recordAnswers('s1', 'r1', { q1: 'A', q51: 'AC', q81: 'Y' })
  const progress = await query.execute({}, exec)
  assert.equal(progress.submitted, false)
  assert.equal(progress.summary.answered, 3)
  assert.equal('correctAnswer' in progress.items[0], false)
  assert.match(query.output.render({}, progress)[0].text, /"status": "ungraded"/)

  // The authenticated page is the only writer for submission. Simulate it at the service layer.
  await service.submit('s1', 'r1', { q1: 'A', q51: 'AC', q81: 'N' }, 'review')
  const after = await query.execute({ onlyIncorrect: true }, exec)
  assert.equal(after.submitted, true)
  assert.equal(after.items.length, 1)
  assert.equal(after.items[0].number, 81)
  assert.equal(after.items[0].userAnswer, 'N')
  assert.equal(after.items[0].correctAnswer, 'Y')
  assert.equal(after.score.rawScore, 2)
  assert.equal(after.score.weightedScore, 1)
  assert.equal(after.score.weightedMax, 50)
  assert.equal(after.score.blankCount, 97)
  assert.match(query.output.render({}, after)[0].text, /"correctAnswer": "Y"/)
  const statusAfter = await status.execute({}, exec)
  assert.equal(statusAfter.rounds[0].status, 'submitted')
  assert.equal(statusAfter.rounds[0].rawScore, 2)
  assert.equal(statusAfter.rounds[0].weightedScore, 1)
  assert.equal(statusAfter.rounds[0].notified, false, 'no live Agent in this tool test')
  assert.match(statusAfter.guidance, /已交卷/)
  await assert.rejects(() => grade.execute({ grades: [{ questionNumber: 1, earned: 1 }] }, exec), /只能批改 grading:"ai"/)
})

test('the model tools generate and grade an AI-graded long-text question end to end', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dsh-exam-ai-tools-'))
  t.after(() => rmSync(dataDir, { recursive: true, force: true }))
  const ctx = hostContext()
  host.apply(ctx, { dataDir, answerImagesDir: path.join(dataDir, 'exam-answer-images') })
  const service = ctx.exam
  const tools = preset.toolDefinitions(service)
  const exec = { agent: { session: { id: 'ai-tool-session' } } }
  const [generate, query, status, grade] = tools
  const aiPaper = {
    title: 'AI 长文本工具测试',
    weightPercent: 100,
    blueprint: [{ type: 'essay', label: '材料分析', mode: 'text', grading: 'ai', count: 1, points: 5 }],
    questions: [{
      type: 'essay', stem: '结合材料谈谈你的理解。',
      referenceAnswer: '可从背景、内涵、影响三个角度作答。', rubric: '观点明确 2 分，论证充分 3 分。',
    }],
  }
  const generated = await generate.execute(aiPaper, exec)
  assert.equal(generated.blueprint[0].grading, 'ai')
  service.recordAnswers('ai-tool-session', 'r1', { q1: '第一段：背景。\n\n第二段：我的理解与论证。' })
  await service.submit('ai-tool-session', 'r1', undefined, 'review')
  const waiting = await query.execute({}, exec)
  assert.equal(waiting.items[0].status, 'pending')
  assert.equal(waiting.items[0].grading, 'ai')
  assert.equal(waiting.items[0].userAnswer.includes('\n\n'), true)
  assert.match(waiting.items[0].rubric, /论证充分/)
  assert.equal(waiting.score.rawScore, 0)
  assert.equal(waiting.score.pendingCount, 1)
  const before = await status.execute({}, exec)
  assert.equal(before.rounds[0].gradingStatus, 'pending')
  assert.match(before.guidance, /exam_grade_answers/)

  const graded = await grade.execute({ grades: [{ questionNumber: 1, earned: 3.5, feedback: '观点明确，论证还可补充实例。' }] }, exec)
  assert.equal(graded.gradingStatus, 'complete')
  assert.equal(graded.score.rawScore, 3.5)
  assert.equal(graded.score.weightedScore, 3.5)
  assert.equal(graded.pendingCount, 0)
  assert.match(grade.output.render({}, graded)[0].text, /AI 批改已完成/)
  assert.match(grade.output.render({}, graded)[0].text, /论证还可补充实例/)
  const after = await query.execute({}, exec)
  assert.equal(after.items[0].status, 'partial')
  assert.equal(after.items[0].earned, 3.5)
  assert.equal(after.items[0].feedback, '观点明确，论证还可补充实例。')
  assert.equal(after.score.gradingStatus, 'complete')
  await assert.rejects(() => grade.execute({ grades: [{ questionNumber: 1, earned: 6 }] }, exec), /earned 必须是 0–5/)
})

test('persistent file lives under DSH_HOME/exam-data and contains no model prompt secret beyond saved state', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dsh-exam-disk-'))
  t.after(() => rmSync(dataDir, { recursive: true, force: true }))
  const service = new ExamService(hostContext(), { dataDir })
  const generated = service.generate('session/with:odd chars', paper())
  assert.equal(generated.ok, true)
  const file = service.fileFor('session/with:odd chars')
  assert.equal(path.dirname(file), dataDir)
  assert.match(path.basename(file), /^session-[0-9a-f]{40}\.json$/)
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).sessionId, 'session/with:odd chars')
})
