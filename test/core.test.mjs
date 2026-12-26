// SPDX-License-Identifier: LicenseRef-OIHS-1.3
// Copyright (c) 2026 HiBer2007. Licensed under the OIHS 1.3 Limited Open-Source License; see LICENSE and LICENSE.CN.

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { Readable } from 'node:stream'

import {
  MODES,
  MAX_ANSWER_IMAGE_BYTES,
  MAX_PROMPT_CHARS,
  MAX_TEXT_ANSWER_CHARS,
  ExamError,
  ExamService,
  buildSubmissionNotice,
  buildWakePrompt,
  detectImageType,
  gradeRound,
  gradingOf,
  readBinaryBody,
  normalizeJudgment,
  normalizeLetters,
  normalizePaper,
  publicRound,
  sanitizeUploadName,
} from '../core.js'

/** Build one valid paper with stable, varied answers. */
function makeQuestions() {
  const questions = []
  for (let index = 0; index < 50; index += 1) {
    questions.push({
      type: 'single',
      stem: `单选题 ${index + 1}：题干`,
      options: ['甲', '乙', '丙', '丁'],
      answer: ['A', 'B', 'C', 'D'][index % 4],
      sourceId: String(10000 + index),
    })
  }
  const multiAnswers = ['AB', 'AC', 'AD', 'BC', 'BD', 'CD', 'ABC', 'ABD', 'ACD', 'BCD', 'ABCD']
  for (let index = 0; index < 30; index += 1) {
    questions.push({
      type: 'multiple',
      stem: `多选题 ${index + 51}：题干`,
      options: ['甲', '乙', '丙', '丁'],
      answer: multiAnswers[index % multiAnswers.length],
      sourceId: String(20000 + index),
    })
  }
  for (let index = 0; index < 20; index += 1) {
    questions.push({
      type: 'judgment',
      stem: `判断题 ${index + 81}：陈述`,
      answer: index % 2 === 0 ? 'Y' : 'N',
      sourceId: String(30000 + index),
    })
  }
  return questions
}

/** The rule set for this particular exam; the plugin itself does not assume it. */
function standardBlueprint() {
  return [
    { type: 'single', label: '单项选择题', mode: 'single', count: 50, points: 1 },
    { type: 'multiple', label: '多项选择题', mode: 'multiple', count: 30, points: 1 },
    { type: 'judgment', label: '判断题', mode: 'boolean', count: 20, points: 1 },
  ]
}

/** Valid tool arguments for the 50 / 30 / 20 regression scenario. */
function makePaper(overrides = {}) {
  return {
    title: '中国近现代史纲要模拟考试',
    weightPercent: 50,
    blueprint: standardBlueprint(),
    questions: makeQuestions(),
    ...overrides,
  }
}

/** A minimal Agent double that records context delivery. */
class FakeAgent {
  constructor(id, status = 'idle') {
    this.id = id
    this.status = status
    this.session = { id }
    this.events = []
  }
  inject(message) {
    this.events.push({ method: 'inject', message, statusBefore: this.status })
  }
  steer(message) {
    this.events.push({ method: 'steer', message, statusBefore: this.status })
    this.status = 'running'
  }
  followup(message) {
    this.events.push({ method: 'followup', message, statusBefore: this.status })
  }
}

/** Shared mock Host context. */
function makeCtx(agent) {
  const live = { agent }
  const ctx = {
    live,
    logs: [],
    logger: { warn: (text) => ctx.logs.push(text) },
    agents: { get: (id) => live.agent !== undefined && live.agent.id === id ? live.agent : undefined },
    get: (name) => name === 'connection' ? ctx.connection : name === 'agents' ? ctx.agents : undefined,
    connection: undefined,
  }
  return ctx
}

/** Create an isolated service and cleanup. */
function setup(t, agent, extraConfig = {}) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dsh-exam-core-'))
  t.after(() => rmSync(dataDir, { recursive: true, force: true }))
  const ctx = makeCtx(agent)
  const service = new ExamService(ctx, {
    dataDir,
    uploadDir: path.join(dataDir, 'exam-uploads'),
    answerImagesDir: path.join(dataDir, 'exam-answer-images'),
    ...extraConfig,
  })
  return { service, ctx, dataDir }
}

/** Readable JSON request for route handlers. */
function request(method, url, body, headers = {}) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
  const req = Readable.from(chunks)
  req.method = method
  req.url = url
  req.headers = headers
  return req
}

/** Response capture compatible with the route handlers. */
class FakeResponse {
  constructor() {
    this.statusCode = 0
    this.headers = {}
    this.body = ''
    this.bytes = Buffer.alloc(0)
  }
  setHeader(name, value) { this.headers[name.toLowerCase()] = value }
  end(chunk) {
    if (Buffer.isBuffer(chunk)) this.bytes = Buffer.concat([this.bytes, chunk])
    else this.body += chunk === undefined ? '' : String(chunk)
  }
  get json() { return JSON.parse(this.body) }
}

/** Build the final answer map with known correct/incorrect/blank counts. */
function mixedAnswers(round) {
  const incoming = {}
  for (const question of round.questions) {
    if (question.type === 'single') incoming[question.id] = question.answer
    else if (question.type === 'multiple' && question.number <= 69) incoming[question.id] = question.answer
    else if (question.type === 'multiple' && question.number === 70) incoming[question.id] = question.answer[0]
    else if (question.type === 'judgment' && question.number <= 90) incoming[question.id] = question.answer
    else if (question.type === 'judgment' && question.number <= 95) incoming[question.id] = question.answer === 'Y' ? 'N' : 'Y'
  }
  return incoming
}

test('the plugin exposes response modes, not a fixed exam blueprint', () => {
  assert.deepEqual(MODES, ['single', 'multiple', 'boolean', 'text'])
})

test('normalizers accept real-bank shapes and reject invalid selections', () => {
  assert.equal(normalizeLetters('ca', 4), 'AC')
  assert.equal(normalizeLetters(['D', 'B', 'A'], 4), 'ABD')
  assert.equal(normalizeLetters('A、C', 4), 'AC')
  assert.equal(normalizeLetters('', 4), '')
  assert.equal(normalizeLetters('AE', 4), undefined)
  assert.equal(normalizeJudgment('Y'), 'Y')
  assert.equal(normalizeJudgment('n'), 'N')
  assert.equal(normalizeJudgment(true), 'Y')
  assert.equal(normalizeJudgment('正确'), 'Y')
  assert.equal(normalizeJudgment('maybe'), undefined)
})

test('normalizePaper enforces 50 / 30 / 20 and canonicalizes answers', () => {
  const input = makePaper()
  input.questions[50].answer = 'ca'
  input.questions[80].answer = false
  const paper = normalizePaper(input)
  assert.equal(paper.questions.length, 100)
  assert.deepEqual(paper.questions.reduce((counts, question) => {
    counts[question.type] += 1
    return counts
  }, { single: 0, multiple: 0, judgment: 0 }), { single: 50, multiple: 30, judgment: 20 })
  assert.equal(paper.questions[50].answer, 'AC')
  assert.equal(paper.questions[80].answer, 'N')
  assert.equal(paper.questions[0].id, 'q1')
  assert.equal(paper.questions[99].id, 'q100')
  assert.equal(paper.rawMax, 100)
  assert.equal(paper.weightPercent, 50)
  assert.equal(paper.weightedMax, 50)
})

test('normalizePaper reports each malformed-paper class clearly', () => {
  const short = makeQuestions().slice(0, 99)
  assert.throws(() => normalizePaper({ blueprint: standardBlueprint(), questions: short }), /题型蓝图合计 100 题，但 questions 提交了 99 题/)

  const skewed = makeQuestions()
  skewed[49] = { ...skewed[49], type: 'multiple', answer: 'AB' }
  assert.throws(() => normalizePaper({ blueprint: standardBlueprint(), questions: skewed }), /题型分布不符合蓝图：要求 50 single、30 multiple、20 judgment；实际为 49 single、31 multiple、20 judgment/)

  const twoSingle = makePaper()
  twoSingle.questions[0].answer = 'AB'
  assert.throws(() => normalizePaper(twoSingle), /第 1 题是单选题，答案必须恰好是一个字母/)

  const oneMulti = makePaper()
  oneMulti.questions[50].answer = 'A'
  assert.throws(() => normalizePaper(oneMulti), /第 51 题是多选题，答案至少包含两个选项字母/)

  const badMulti = makePaper()
  badMulti.questions[50].answer = 'AE'
  assert.throws(() => normalizePaper(badMulti), /第 51 题的答案必须是 A、B、C、D/)

  const badJudge = makePaper()
  badJudge.questions[80].answer = '可能'
  assert.throws(() => normalizePaper(badJudge), /第 81 题的判断题答案必须是 Y 或 N/)

  const missingOptions = makePaper()
  delete missingOptions.questions[1].options
  assert.throws(() => normalizePaper(missingOptions), /第 2 题（单项选择题）必须提供 options 数组/)

  const emptyStem = makePaper()
  emptyStem.questions[2].stem = '   '
  assert.throws(() => normalizePaper(emptyStem), /第 3 题缺少题干 stem/)

  const badWeight = makePaper({ weightPercent: 0.5 })
  assert.throws(() => normalizePaper(badWeight), /weightPercent 必须是 1–100 之间的数字/)
})

test('global all-or-nothing scoring, type breakdown, blanks, and 50% weighting are exact', () => {
  const paper = normalizePaper(makePaper())
  const round = {
    id: 'r1', number: 1, title: paper.title, status: 'ready', createdAt: new Date().toISOString(),
    weightPercent: paper.weightPercent, rawMax: paper.rawMax, weightedMax: paper.weightedMax,
    questions: paper.questions, answers: mixedAnswers(paper),
  }
  const result = gradeRound(round)
  assert.equal(result.correctCount, 79)
  assert.equal(result.incorrectCount, 6)
  assert.equal(result.blankCount, 15)
  assert.equal(result.answeredCount, 85)
  assert.equal(result.rawScore, 79)
  assert.equal(result.rawMax, 100)
  assert.equal(result.weightedScore, 39.5)
  assert.equal(result.weightedMax, 50)
  assert.equal(result.weightPercent, 50)
  assert.equal(result.accuracyPercent, 79)
  assert.deepEqual(result.byType.single, { total: 50, answered: 50, correct: 50, partial: 0, incorrect: 0, blank: 0, pending: 0, earned: 50, max: 50 })
  assert.deepEqual(result.byType.multiple, { total: 30, answered: 20, correct: 19, partial: 0, incorrect: 1, blank: 10, pending: 0, earned: 19, max: 30 })
  assert.deepEqual(result.byType.judgment, { total: 20, answered: 15, correct: 10, partial: 0, incorrect: 5, blank: 5, pending: 0, earned: 10, max: 20 })
  assert.equal(result.items.q70.status, 'incorrect')
  assert.equal(result.items.q70.earned, 0, 'a partial multiple-choice selection earns no points')
  assert.equal(result.items.q100.status, 'blank')
  assert.equal(result.items.q1.status, 'correct')
  assert.equal(result.items.q1.earned, 1)
})

test('custom points and weight remain configurable', () => {
  const input = makePaper({ weightPercent: 60 })
  for (const question of input.questions) question.points = 2
  const paper = normalizePaper(input)
  const round = { questions: paper.questions, answers: {}, weightPercent: 60, rawMax: paper.rawMax, weightedMax: paper.weightedMax }
  assert.equal(paper.rawMax, 200)
  assert.equal(paper.weightedMax, 120)
  round.answers = Object.fromEntries(paper.questions.map((question) => [question.id, question.answer]))
  const result = gradeRound(round)
  assert.equal(result.rawScore, 200)
  assert.equal(result.weightedScore, 120)
})

test('generate persists a private paper and refuses to overwrite an unsubmitted round', (t) => {
  const { service, dataDir } = setup(t)
  const generated = service.generate('s1', makePaper())
  assert.equal(generated.ok, true)
  assert.equal(generated.roundId, 'r1')
  assert.equal(generated.roundNumber, 1)
  assert.equal(generated.questionCount, 100)
  assert.equal(generated.rawMax, 100)
  assert.equal(generated.weightedMax, 50)
  assert.deepEqual(generated.counts, { single: 50, multiple: 30, judgment: 20 })
  assert.match(generated.message, /第 1 轮试卷已生成/)
  assert.match(generated.message, /无法代替用户/)

  const file = service.fileFor('s1')
  assert.ok(existsSync(file))
  assert.ok(file.startsWith(dataDir))
  const stored = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(stored.rounds[0].questions[0].answer, 'A', 'the answer key is stored on the Host')

  const view = service.publicState('s1')
  assert.equal(view.activeRoundId, 'r1')
  assert.equal(view.active.status, 'ready')
  assert.equal(view.active.result, null)
  for (const question of view.active.questions) {
    assert.equal('correctAnswer' in question, false, 'the browser never receives the key before submission')
  }
  assert.equal(JSON.stringify(view).includes('correctAnswer'), false)

  assert.throws(() => service.generate('s1', makePaper({ title: '覆盖尝试' })), (error) => {
    assert.ok(error instanceof ExamError)
    assert.equal(error.status, 409)
    assert.equal(error.code, 'EXAM_ROUND_ACTIVE')
    assert.match(error.message, /尚未交卷，不能覆盖/)
    return true
  })
  const unchanged = service.load('s1')
  assert.equal(unchanged.rounds.length, 1)
  assert.equal(unchanged.rounds[0].title, '中国近现代史纲要模拟考试')
})

test('draft answers validate, persist, replace cleanly, and lock after submission', async (t) => {
  const agent = new FakeAgent('s1', 'idle')
  const { service, dataDir } = setup(t, agent)
  service.generate('s1', makePaper())
  const first = service.recordAnswers('s1', 'r1', { q1: 'B', q51: 'ca', q81: '对' })
  assert.deepEqual(first.exam.active.answers, { q1: 'B', q51: 'AC', q81: 'Y' })
  assert.throws(() => service.recordAnswers('s1', 'r1', { q999: 'A' }), /不存在的题目 id：q999/)
  assert.throws(() => service.recordAnswers('s1', 'r1', { q1: 'AB' }), /单选题，只能选择一个选项/)
  assert.throws(() => service.recordAnswers('s1', 'r1', { q81: '也许' }), /判断题，答案只能是 Y 或 N/)
  assert.throws(() => service.recordAnswers('s1', 'r1', { q51: 'AE' }), /包含无效的选项字母/)
  assert.throws(() => service.recordAnswers('s1', 'r1', { q2: 42 }), (error) => error.code === 'EXAM_INPUT_INVALID')
  assert.equal(service.load('s1').rounds[0].answers.q1, 'B')

  const second = service.recordAnswers('s1', 'r1', { q2: 'A', q52: ['B', 'D'] })
  assert.deepEqual(second.exam.active.answers, { q2: 'A', q52: 'BD' }, 'the page sends the complete selection map')
  assert.throws(() => service.recordAnswers('s1', 'r9', { q1: 'A' }), /当前轮次为 r1/)

  const reloaded = new ExamService(makeCtx(agent), { dataDir })
  assert.deepEqual(reloaded.publicState('s1').active.answers, { q2: 'A', q52: 'BD' })

  await service.submit('s1', 'r1', { q1: 'B' }, 'review')
  assert.throws(() => service.recordAnswers('s1', 'r1', { q1: 'A' }), (error) => {
    assert.equal(error.status, 409)
    assert.equal(error.code, 'EXAM_ALREADY_SUBMITTED')
    assert.match(error.message, /答卷已锁定/)
    return true
  })
})

test('submission grades atomically, injects the end notice, wakes an idle Agent, and is idempotent', async (t) => {
  const agent = new FakeAgent('s1', 'idle')
  const { service, dataDir } = setup(t, agent)
  service.generate('s1', makePaper())
  const round = service.load('s1').rounds[0]
  const incoming = mixedAnswers(round)
  const outcome = await service.submit('s1', 'r1', incoming, 'review')
  assert.equal(outcome.duplicate, false)
  assert.equal(outcome.woken, true)
  assert.equal(outcome.wakeMode, 'start')
  assert.equal(outcome.exam.active.status, 'submitted')
  assert.equal(outcome.exam.active.notified, true)
  assert.equal(outcome.exam.active.intent, 'review')
  assert.equal(outcome.exam.active.result.weightedScore, 39.5)
  assert.equal(outcome.exam.active.questions[0].correctAnswer, 'A')
  assert.equal(agent.events.length, 2)
  const [notice, wake] = agent.events
  assert.equal(notice.method, 'inject')
  assert.equal(notice.message.source.kind, 'dsh-exam')
  assert.equal(notice.message.source.event, 'round-submitted')
  assert.match(notice.message.content[0].text, /交卷结束通知/)
  assert.match(notice.message.content[0].text, /已经结束并交卷/)
  assert.match(notice.message.content[0].text, /39\.5\/50/)
  assert.match(notice.message.content[0].text, /79\/100/)
  assert.match(notice.message.content[0].text, /exam_query_answers/)
  assert.equal(wake.method, 'steer')
  assert.equal(wake.message.source.kind, 'dsh-exam')
  assert.equal(wake.message.source.event, 'wake-after-submit')
  assert.equal(wake.message.source.intent, 'review')
  assert.match(wake.message.content[0].text, /继续讲评/)
  assert.match(wake.message.content[0].text, /exam_query_answers/)
  assert.equal(agent.events.some((event) => event.method === 'followup'), false)
  assert.equal(agent.status, 'running', 'steer from idle wakes the driver into a new turn')
  assert.equal(service.load('s1').rounds[0].notified, true)

  const stored = JSON.parse(readFileSync(service.fileFor('s1'), 'utf8'))
  assert.equal(stored.rounds[0].status, 'submitted')
  assert.equal(stored.rounds[0].notified, true)

  const again = await service.submit('s1', 'r1', { q1: 'A' }, 'new_round')
  assert.equal(again.duplicate, true)
  assert.equal(again.woken, false)
  assert.equal(again.wakeMode, 'already-notified')
  assert.equal(again.exam.active.intent, 'review', 'a duplicate submit cannot change intent')
  assert.equal(again.exam.active.answers.q1, 'A', 'a duplicate submit cannot change answers')
  assert.equal(agent.events.length, 2, 'duplicate submission never re-injects or re-wakes')

  // A fresh service reads the durable notified flag and still does not duplicate.
  const restarted = new ExamService(makeCtx(agent), { dataDir })
  restarted.notifyPending(agent)
  assert.equal(agent.events.length, 2)
})

test('a running Agent is steered to continue the current turn, including new-round intent', async (t) => {
  const agent = new FakeAgent('s2', 'running')
  const { service } = setup(t, agent)
  service.generate('s2', makePaper())
  const round = service.load('s2').rounds[0]
  const incoming = Object.fromEntries(round.questions.map((question) => [question.id, question.answer]))
  const outcome = await service.submit('s2', 'r1', incoming, 'new_round')
  assert.equal(outcome.woken, true)
  assert.equal(outcome.wakeMode, 'steer')
  assert.equal(agent.status, 'running')
  assert.equal(agent.events.length, 2)
  assert.equal(agent.events[0].statusBefore, 'running')
  assert.equal(agent.events[0].method, 'inject')
  assert.equal(agent.events[1].method, 'steer')
  assert.match(agent.events[1].message.content[0].text, /请开启新一轮/)
  assert.match(agent.events[1].message.content[0].text, /exam_generate/)
  assert.equal(outcome.exam.active.intent, 'new_round')
  assert.equal(outcome.exam.active.result.rawScore, 100)
  assert.equal(outcome.exam.active.result.weightedScore, 50)
  const notice = buildSubmissionNotice(round, outcome.exam.active.result)
  const wake = buildWakePrompt(round, outcome.exam.active.result)
  assert.match(notice, /交卷后开启新一轮/)
  assert.match(wake, /exam_query_answers/)
  assert.match(wake, /exam_generate/)
})

test('offline submission is durable and wakes exactly once when the Agent resumes', async (t) => {
  const { service, ctx, dataDir } = setup(t)
  service.generate('s1', makePaper())
  const round = service.load('s1').rounds[0]
  const outcome = await service.submit('s1', 'r1', { q1: 'A' }, 'review')
  assert.equal(outcome.woken, false)
  assert.equal(outcome.wakeMode, 'deferred')
  assert.equal(outcome.exam.active.notified, false)
  assert.equal(outcome.exam.active.status, 'submitted')
  const persisted = JSON.parse(readFileSync(service.fileFor('s1'), 'utf8'))
  assert.equal(persisted.rounds[0].notified, false)

  const agent = new FakeAgent('s1', 'idle')
  ctx.live.agent = agent
  service.notifyPending(agent)
  assert.equal(agent.events.length, 2)
  assert.equal(service.load('s1').rounds[0].notified, true)
  service.notifyPending(agent)
  assert.equal(agent.events.length, 2)

  // A duplicate HTTP-style submit retries a still-pending wake once, then stops.
  const delayed = new FakeAgent('s3', 'idle')
  ctx.live.agent = delayed
  service.generate('s3', makePaper())
  delayed.status = 'idle'
  // Submit while the registry briefly reports offline.
  const saved = ctx.live.agent
  ctx.live.agent = undefined
  const first = await service.submit('s3', 'r1', {}, 'review')
  assert.equal(first.woken, false)
  assert.equal(service.load('s3').rounds[0].notified, false)
  ctx.live.agent = saved
  const retry = await service.submit('s3', 'r1', {}, 'review')
  assert.equal(retry.duplicate, true)
  assert.equal(retry.woken, true)
  assert.equal(retry.wakeMode, 'start')
  assert.equal(delayed.events.length, 2)
  const third = await service.submit('s3', 'r1', {}, 'review')
  assert.equal(third.duplicate, true)
  assert.equal(third.woken, false)
  assert.equal(delayed.events.length, 2)
})

test('exam_query_answers withholds the key before submission and returns authoritative review after it', async (t) => {
  const agent = new FakeAgent('s1', 'idle')
  const { service } = setup(t, agent)
  assert.throws(() => service.queryAnswers('s1'), /尚未生成任何试卷/)
  assert.throws(() => service.queryAnswers('s1', { roundId: 'r9' }), /找不到轮次 r9/)
  service.generate('s1', makePaper())
  const round = service.load('s1').rounds[0]
  service.recordAnswers('s1', 'r1', { q1: 'B', q2: 'A', q81: 'N' })
  const before = service.queryAnswers('s1')
  assert.equal(before.submitted, false)
  assert.equal(before.status, 'ready')
  assert.deepEqual(before.summary, { total: 100, answered: 3, unanswered: 97 })
  assert.equal(before.items[0].userAnswer, 'B')
  assert.equal(before.items[0].status, 'ungraded')
  assert.equal('correctAnswer' in before.items[0], false)
  assert.equal('isCorrect' in before.items[0], false)
  assert.equal('score' in before, false)
  assert.match(before.notes[0], /尚未交卷/)
  assert.throws(() => service.queryAnswers('s1', { onlyIncorrect: true }), /尚未交卷，不能按错题筛选/)

  const incoming = mixedAnswers(round)
  await service.submit('s1', 'r1', incoming, 'review')
  const after = service.queryAnswers('s1')
  assert.equal(after.submitted, true)
  assert.equal(after.items.length, 100)
  assert.equal(after.score.rawScore, 79)
  assert.equal(after.score.weightedScore, 39.5)
  assert.equal(after.score.weightedMax, 50)
  assert.equal(after.score.correctCount, 79)
  assert.equal(after.score.incorrectCount, 6)
  assert.equal(after.score.blankCount, 15)
  assert.equal(after.items[69].number, 70)
  assert.equal(after.items[69].userAnswer, 'A')
  assert.equal(after.items[69].correctAnswer, round.questions[69].answer)
  assert.equal(after.items[69].status, 'incorrect')
  assert.equal(after.items[69].earned, 0)
  assert.equal(after.items[50].status, 'correct')
  assert.equal(after.items[50].earned, 1)
  assert.equal(after.items[99].status, 'blank')
  assert.equal(after.items[99].userAnswer, '')
  assert.equal(after.items[99].earned, 0)
  assert.ok(after.items[0].stem.includes('单选题 1'))

  const wrong = service.queryAnswers('s1', { onlyIncorrect: true })
  assert.equal(wrong.items.length, 6)
  assert.deepEqual(wrong.items.map((item) => item.number), [70, 91, 92, 93, 94, 95])
  assert.ok(wrong.items.every((item) => item.status === 'incorrect'))
  const subset = service.queryAnswers('s1', { questionNumbers: [1, 51, 70, 100], includePrompt: false })
  assert.deepEqual(subset.items.map((item) => item.number), [1, 51, 70, 100])
  assert.equal('stem' in subset.items[0], false)
  assert.equal(subset.items[2].userAnswer, 'A')
  assert.equal(subset.items[2].correctAnswer, round.questions[69].answer)
  assert.throws(() => service.queryAnswers('s1', { questionNumbers: [0] }), /无效题号/)
  assert.throws(() => service.queryAnswers('s1', { questionNumbers: [] }), /非空的题号数组/)
})

test('a submitted round is preserved when exam_generate creates the next round', async (t) => {
  const agent = new FakeAgent('s1', 'idle')
  const { service, dataDir } = setup(t, agent)
  service.generate('s1', makePaper({ title: '第一轮' }))
  const first = service.load('s1').rounds[0]
  const incoming = mixedAnswers(first)
  await service.submit('s1', 'r1', incoming, 'new_round')
  const second = service.generate('s1', makePaper({ title: '第二轮' }))
  assert.equal(second.roundId, 'r2')
  assert.equal(second.roundNumber, 2)
  const view = service.publicState('s1')
  assert.equal(view.roundCount, 2)
  assert.equal(view.activeRoundId, 'r2')
  assert.equal(view.active.title, '第二轮')
  assert.equal(view.active.status, 'ready')
  assert.deepEqual(view.active.answers, {})
  assert.equal('correctAnswer' in view.active.questions[0], false)
  const old = service.queryAnswers('s1', { roundId: 'r1', questionNumbers: [1] })
  assert.equal(old.submitted, true)
  assert.equal(old.score.weightedScore, 39.5)
  assert.equal(old.items[0].correctAnswer, 'A')
  assert.equal(service.load('s1').rounds[0].status, 'submitted')
  assert.equal(service.queryAnswers('s1').roundId, 'r2')
  assert.equal(service.queryAnswers('s1').submitted, false)
  assert.throws(() => service.generate('s1', makePaper()), /第 2 轮试卷已经生成且尚未交卷/)
  const status = service.getStatus('s1')
  assert.equal(status.roundCount, 2)
  assert.equal(status.activeRoundId, 'r2')
  assert.equal(status.rounds[0].weightedScore, 39.5)
  assert.equal(status.rounds[1].status, 'ready')
  assert.match(status.guidance, /第 2 轮正在等待用户作答/)

  const reloaded = new ExamService(makeCtx(agent), { dataDir })
  assert.equal(reloaded.getStatus('s1').roundCount, 2)
  assert.equal(reloaded.publicState('s1').active.id, 'r2')
})

test('ask delivers ordinary user prompts only for valid UI transitions', async (t) => {
  const agent = new FakeAgent('s1', 'idle')
  const { service } = setup(t, agent)
  const started = service.ask('s1', 'start', '请读取 D:/bank.xlsx 并出题')
  assert.equal(started.ok, true)
  assert.equal(started.mode, 'start')
  assert.equal(agent.events.length, 1)
  assert.equal(agent.events[0].method, 'followup')
  assert.equal(agent.events[0].message.source.kind, 'user')
  assert.equal(agent.events[0].message.content[0].text, '请读取 D:/bank.xlsx 并出题')
  assert.throws(() => service.ask('s1', 'other', ''), /mode 只能是 start 或 new_round/)

  service.generate('s1', makePaper())
  assert.throws(() => service.ask('s1', 'start', ''), /当前已有待作答的试卷/)
  assert.throws(() => service.ask('s1', 'new_round'), /当前试卷尚未交卷/)
  assert.equal(agent.events.length, 1)
  const round = service.load('s1').rounds[0]
  await service.submit('s1', 'r1', mixedAnswers(round), 'review')
  const beforeEvents = agent.events.length
  assert.throws(() => service.ask('s1', 'start', ''), /当前轮次已交卷/)
  const asked = service.ask('s1', 'new_round')
  assert.equal(asked.ok, true)
  assert.equal(agent.events.length, beforeEvents + 1)
  const prompt = agent.events.at(-1)
  assert.equal(prompt.method, 'followup')
  assert.equal(prompt.message.source.kind, 'user')
  assert.match(prompt.message.content[0].text, /exam_generate/)
  assert.match(prompt.message.content[0].text, /避免与已提交轮次重复/)

  agent.status = 'idle'
  const offlineService = new ExamService(makeCtx(), { dataDir: setup(t).dataDir })
  offlineService.generate('offline', makePaper())
  assert.throws(() => offlineService.ask('offline', 'start', ''), (error) => error.code === 'EXAM_AGENT_OFFLINE')
})

test('authenticated browser routes reject anonymous calls and enforce methods and validation', async (t) => {
  const agent = new FakeAgent('s1', 'idle')
  const { service, ctx } = setup(t, agent)
  ctx.connection = { requestRejection: (req) => req.headers['x-test-auth'] === 'owner' ? undefined : 401 }
  service.generate('s1', makePaper())

  const denied = request('GET', '/dsh-exam/state?sessionId=s1')
  const deniedRes = new FakeResponse()
  await service.handleState(denied, deniedRes)
  assert.equal(deniedRes.statusCode, 401)
  assert.equal(deniedRes.json.ok, false)
  assert.equal(deniedRes.json.code, 'EXAM_UNAUTHORIZED')
  assert.equal(deniedRes.headers['cache-control'], 'no-store')

  const auth = { 'x-test-auth': 'owner' }
  const stateRes = new FakeResponse()
  await service.handleState(request('GET', '/dsh-exam/state?sessionId=s1', undefined, auth), stateRes)
  assert.equal(stateRes.statusCode, 200)
  assert.equal(stateRes.json.ok, true)
  assert.equal(stateRes.json.exam.active.id, 'r1')
  assert.equal(JSON.stringify(stateRes.json).includes('correctAnswer'), false)

  const wrongMethod = new FakeResponse()
  await service.handleState(request('POST', '/dsh-exam/state?sessionId=s1', {}, auth), wrongMethod)
  assert.equal(wrongMethod.statusCode, 405)

  const missing = new FakeResponse()
  await service.handleState(request('GET', '/dsh-exam/state', undefined, auth), missing)
  assert.equal(missing.statusCode, 400)
  assert.equal(missing.json.code, 'EXAM_SESSION_REQUIRED')

  const saveRes = new FakeResponse()
  await service.handleAnswers(request('POST', '/dsh-exam/answers', { sessionId: 's1', roundId: 'r1', answers: { q1: 'D' } }, auth), saveRes)
  assert.equal(saveRes.statusCode, 200)
  assert.deepEqual(saveRes.json.exam.active.answers, { q1: 'D' })
  assert.equal('correctAnswer' in saveRes.json.exam.active.questions[0], false)

  const badSave = new FakeResponse()
  await service.handleAnswers(request('POST', '/dsh-exam/answers', { sessionId: 's1', roundId: 'r1', answers: { q1: 'Z' } }, auth), badSave)
  assert.equal(badSave.statusCode, 400)
  assert.equal(badSave.json.ok, false)
  assert.equal(badSave.json.code, 'EXAM_INPUT_INVALID')

  const badJson = new FakeResponse()
  const malformed = Readable.from([Buffer.from('{not-json')])
  malformed.method = 'POST'
  malformed.url = '/dsh-exam/answers'
  malformed.headers = auth
  await service.handleAnswers(malformed, badJson)
  assert.equal(badJson.statusCode, 400)
  assert.equal(badJson.json.code, 'EXAM_BODY_INVALID')

  const askRes = new FakeResponse()
  await service.handleAsk(request('POST', '/dsh-exam/ask', { sessionId: 's1', mode: 'start' }, auth), askRes)
  // A ready round already exists, so only the validation path is exercised here.
  assert.equal(askRes.statusCode, 409)
  assert.equal(askRes.json.code, 'EXAM_ROUND_ACTIVE')

  const askTooLong = new FakeResponse()
  const longPrompt = '题'.repeat(MAX_PROMPT_CHARS + 1)
  const originalAgent = ctx.live.agent
  ctx.live.agent = new FakeAgent('other-session', 'idle')
  try {
    await service.handleAsk(request('POST', '/dsh-exam/ask', { sessionId: 'other-session', mode: 'start', prompt: longPrompt }, auth), askTooLong)
  } finally {
    ctx.live.agent = originalAgent
  }
  assert.equal(askTooLong.statusCode, 400)
  assert.equal(askTooLong.json.code, 'EXAM_PROMPT_TOO_LONG')

  const round = service.load('s1').rounds[0]
  const submitRes = new FakeResponse()
  await service.handleSubmit(request('POST', '/dsh-exam/submit', {
    sessionId: 's1', roundId: 'r1', answers: mixedAnswers(round), intent: 'review',
  }, auth), submitRes)
  assert.equal(submitRes.statusCode, 200)
  assert.equal(submitRes.json.ok, true)
  assert.equal(submitRes.json.duplicate, false)
  assert.equal(submitRes.json.woken, true)
  assert.equal(submitRes.json.exam.active.status, 'submitted')
  assert.equal(submitRes.json.exam.active.result.weightedScore, 39.5)
  assert.equal(agent.events.length, 2)

  const dupRes = new FakeResponse()
  await service.handleSubmit(request('POST', '/dsh-exam/submit', { sessionId: 's1', roundId: 'r1', intent: 'review' }, auth), dupRes)
  assert.equal(dupRes.statusCode, 200)
  assert.equal(dupRes.json.duplicate, true)
  assert.equal(agent.events.length, 2)

  const newRoundRes = new FakeResponse()
  await service.handleAsk(request('POST', '/dsh-exam/ask', { sessionId: 's1', mode: 'new_round' }, auth), newRoundRes)
  assert.equal(newRoundRes.statusCode, 200)
  assert.equal(newRoundRes.json.ok, true)
  assert.equal(agent.events.at(-1).method, 'followup')
})

test('publicRound is immutable with respect to stored state and invalid stores fail closed', async (t) => {
  const { service, dataDir } = setup(t)
  service.generate('s1', makePaper())
  const view = publicRound(service.load('s1').rounds[0])
  view.answers.q1 = 'D'
  assert.deepEqual(service.load('s1').rounds[0].answers, {}, 'public view copies answers')
  assert.equal('correctAnswer' in view.questions[0], false)

  const bad = new ExamService(makeCtx(), { dataDir })
  const fs = await import('node:fs')
  fs.writeFileSync(bad.fileFor('s2'), JSON.stringify({ version: 99, sessionId: 's2', rounds: [] }))
  assert.throws(() => bad.publicState('s2'), (error) => {
    assert.equal(error.code, 'EXAM_STORE_INVALID')
    assert.equal(error.status, 500)
    return true
  })
  fs.writeFileSync(bad.fileFor('s3'), '{broken')
  assert.throws(() => bad.publicState('s3'), /读取模考存档失败/)
})

test('arbitrary types, counts, section points and weight are driven by the blueprint', async (t) => {
  const agent = new FakeAgent('generic', 'idle')
  const { service } = setup(t, agent)
  const blueprint = [
    { type: 'vocab', label: '词汇单选', mode: 'single', count: 2, points: 3 },
    { type: 'cloze', label: '语境填空', mode: 'text', count: 2, points: 2 },
    { type: 'truefalse', label: '正误判断', mode: 'boolean', count: 1, points: 1 },
    { type: 'multi', label: '多项选择', mode: 'multiple', count: 1, points: 4 },
  ]
  const input = {
    title: '通用英语测验',
    weightPercent: 40,
    blueprint,
    questions: [
      { type: 'vocab', stem: 'Choose B', options: ['a', 'b', 'c'], answer: 'b' },
      { type: 'vocab', stem: 'Choose wrong', options: ['a', 'b', 'c'], answer: 'C' },
      { type: 'cloze', stem: 'Greeting', answer: '  Hello   World  ' },
      { type: 'cloze', stem: 'Process', answer: 'Photosynthesis' },
      { type: 'truefalse', stem: 'False statement', answer: false },
      { type: 'multi', stem: 'Choose C and D', options: ['a', 'b', 'c', 'd'], answer: 'DC' },
    ],
  }
  const paper = normalizePaper(input)
  assert.equal(paper.questions.length, 6)
  assert.deepEqual(paper.blueprint.map((section) => [section.type, section.mode, section.count]), [
    ['vocab', 'single', 2], ['cloze', 'text', 2], ['truefalse', 'boolean', 1], ['multi', 'multiple', 1],
  ])
  assert.equal(paper.questions[0].points, 3, 'section points are the default for each question')
  assert.equal(paper.questions[2].answer, 'Hello World')
  assert.equal(paper.questions[5].answer, 'CD')
  assert.equal(paper.questions[3].options.length, 0)
  assert.equal(paper.rawMax, 15)
  assert.equal(paper.weightedMax, 6)

  const generated = service.generate('generic', input)
  assert.equal(generated.questionCount, 6)
  assert.equal(generated.rawMax, 15)
  assert.equal(generated.weightedMax, 6)
  assert.deepEqual(generated.counts, { vocab: 2, cloze: 2, truefalse: 1, multi: 1 })
  assert.match(generated.message, /共 6 题（2 道词汇单选、2 道语境填空、1 道正误判断、1 道多项选择）/)
  for (const section of service.publicState('generic').active.blueprint) assert.equal('correctAnswer' in section, false)

  const saved = service.recordAnswers('generic', 'r1', {
    q1: 'B', q2: 'A', q3: ' hello   WORLD ', q4: 'photosynthesis', q5: 'N', q6: 'C',
  })
  assert.deepEqual(saved.exam.active.answers, { q1: 'B', q2: 'A', q3: 'hello WORLD', q4: 'photosynthesis', q5: 'N', q6: 'C' })
  assert.throws(() => service.recordAnswers('generic', 'r1', { q3: 123 }), /文本答案必须是不超过/)
  assert.throws(() => service.recordAnswers('generic', 'r1', { q3: 'x'.repeat(MAX_TEXT_ANSWER_CHARS + 1) }), /文本答案必须是不超过/)
  assert.throws(() => service.recordAnswers('generic', 'r1', { q6: 'E' }), /包含无效的选项字母/)

  const outcome = await service.submit('generic', 'r1', saved.exam.active.answers, 'review')
  const result = outcome.exam.active.result
  assert.equal(result.rawScore, 8, '3 + 0 + 2 + 2 + 1 + 0')
  assert.equal(result.weightedScore, 3.2)
  assert.equal(result.weightedMax, 6)
  assert.equal(result.correctCount, 4)
  assert.equal(result.incorrectCount, 2)
  assert.equal(result.blankCount, 0)
  assert.deepEqual(result.byType.vocab, { total: 2, answered: 2, correct: 1, partial: 0, incorrect: 1, blank: 0, pending: 0, earned: 3, max: 6 })
  assert.deepEqual(result.byType.cloze, { total: 2, answered: 2, correct: 2, partial: 0, incorrect: 0, blank: 0, pending: 0, earned: 4, max: 4 })
  assert.deepEqual(result.byType.truefalse, { total: 1, answered: 1, correct: 1, partial: 0, incorrect: 0, blank: 0, pending: 0, earned: 1, max: 1 })
  assert.deepEqual(result.byType.multi, { total: 1, answered: 1, correct: 0, partial: 0, incorrect: 1, blank: 0, pending: 0, earned: 0, max: 4 })
  assert.equal(result.items.q3.status, 'correct', 'text grading ignores case and repeated whitespace')
  assert.equal(result.items.q5.status, 'correct')
  assert.equal(result.items.q6.earned, 0, 'partially selected multiple-choice earns zero')

  const report = service.queryAnswers('generic')
  assert.equal(report.blueprint.length, 4)
  assert.equal(report.items[0].typeLabel, '词汇单选')
  assert.equal(report.items[0].mode, 'single')
  assert.equal(report.items[2].mode, 'text')
  assert.equal(report.items[2].correctAnswer, 'Hello World')
  assert.equal(report.items[2].isCorrect, true)
  assert.match(report.notes[0], /填空题按规范化文本精确匹配/)
  const wrong = service.queryAnswers('generic', { onlyIncorrect: true })
  assert.deepEqual(wrong.items.map((item) => item.number), [2, 6])
  assert.match(agent.events[0].message.content[0].text, /2 道词汇单选、2 道语境填空、1 道正误判断、1 道多项选择/)
  assert.match(agent.events[0].message.content[0].text, /原始分 8\/15/)
  assert.match(agent.events[0].message.content[0].text, /3\.2\/6/)

  const status = service.getStatus('generic')
  assert.equal(status.rounds[0].blueprint.length, 4)
})

test('blueprint declaration is validated: counts, missing modes, conflicts, limits, and unknown types', () => {
  assert.throws(() => normalizePaper({
    blueprint: [{ type: 'essay', label: '论述', count: 1 }],
    questions: [{ type: 'essay', stem: 'Discuss', answer: 'x' }],
  }), /无法推断作答模式，请提供 mode/)
  assert.throws(() => normalizePaper({
    blueprint: [{ type: 'single', mode: 'multiple', count: 1 }],
    questions: [{ type: 'single', stem: 'Q', options: ['a', 'b'], answer: 'A' }],
  }), /与题型 "single" 的默认模式 "single" 冲突/)
  assert.throws(() => normalizePaper({
    blueprint: [{ type: 'single', mode: 'single', count: 2 }],
    questions: [{ type: 'single', stem: 'Q', options: ['a', 'b'], answer: 'A' }],
  }), /题型蓝图合计 2 题，但 questions 提交了 1 题/)
  assert.throws(() => normalizePaper({
    blueprint: [{ type: 'single', mode: 'single', count: 1 }, { type: 'multiple', mode: 'multiple', count: 1 }],
    questions: [
      { type: 'single', stem: 'Q1', options: ['a', 'b'], answer: 'A' },
      { type: 'judgment', stem: 'Q2', answer: 'Y' },
    ],
  }), /第 2 题的题型 "judgment" 未在 blueprint 中声明/)
  assert.throws(() => normalizePaper({
    blueprint: [{ type: 'single', mode: 'single', count: 1 }, { type: 'single', mode: 'single', count: 1 }],
    questions: [{ type: 'single', stem: 'Q', options: ['a', 'b'], answer: 'A' }],
  }), /题型 "single" 出现了多次/)
  assert.throws(() => normalizePaper({
    blueprint: [{ type: '__proto__', mode: 'single', count: 1 }],
    questions: [{ type: '__proto__', stem: 'Q', options: ['a', 'b'], answer: 'A' }],
  }), /type "__proto__" 无效/)
  assert.throws(() => normalizePaper({
    blueprint: [{ type: 'single', mode: 'single', count: 501 }],
    questions: [{ type: 'single', stem: 'Q', options: ['a', 'b'], answer: 'A' }],
  }), /count 必须是 1–500 的整数/)
  assert.throws(() => normalizePaper({
    blueprint: [{ type: 'single', label: '单项选择题', mode: 'single', count: 1, points: 2 }],
    questions: [{ type: 'single', mode: 'multiple', stem: 'Q', options: ['a', 'b'], answer: 'A' }],
  }), /第 1 题的 mode "multiple" 与蓝图对题型 "single" 规定的 "single" 不一致/)
  assert.throws(() => normalizePaper({
    blueprint: [{ type: 'judgment', label: '判断题', mode: 'boolean', count: 1 }],
    questions: [{ type: 'judgment', stem: 'Q', options: ['yes', 'no'], answer: 'Y' }],
  }), /使用 boolean 模式，不提供 options/)
  assert.throws(() => normalizePaper({
    blueprint: [{ type: 'fill', label: '填空题', mode: 'text', count: 1 }],
    questions: [{ type: 'fill', stem: 'Q', answer: '   ' }],
  }), /自动评分填空题答案必须是非空字符串/)
  assert.throws(() => normalizePaper({ questions: [] }), /必须包含 1–500 道题/)
})

test('legacy rounds without a persisted blueprint still render and can be submitted', async (t) => {
  const agent = new FakeAgent('legacy', 'idle')
  const { service } = setup(t, agent)
  const paper = normalizePaper(makePaper())
  const legacyRound = {
    id: 'r1', number: 1, title: 'Legacy', status: 'ready', createdAt: new Date().toISOString(),
    weightPercent: 50, rawMax: 100, weightedMax: 50,
    questions: paper.questions.map(({ blueprint, ...rest }) => rest),
    // deliberately drop mode/label too, as the first implementation did not store them
    answers: {}, submittedAt: null, notified: false, intent: null, result: null,
  }
  for (const question of legacyRound.questions) {
    delete question.mode
    delete question.label
  }
  service.persist('legacy', { version: 1, sessionId: 'legacy', activeRoundId: 'r1', rounds: [legacyRound] })
  const view = service.publicState('legacy').active
  assert.equal(view.blueprint.length, 3)
  assert.deepEqual(view.blueprint.map((section) => [section.type, section.mode, section.count]), [
    ['single', 'single', 50], ['multiple', 'multiple', 30], ['judgment', 'boolean', 20],
  ])
  assert.equal(view.questions[80].mode, 'boolean')
  const outcome = await service.submit('legacy', 'r1', { q1: view.questions[0].correctAnswer ?? 'A' }, 'review')
  assert.equal(outcome.exam.active.status, 'submitted')
  assert.equal(outcome.exam.active.result.byType.single.total, 50)
})

test('upload names are safe Windows basenames while keeping readable Unicode question-bank names', () => {
  assert.equal(sanitizeUploadName('题库/2026 近代史.xlsx'), '2026 近代史.xlsx')
  assert.equal(sanitizeUploadName('..\\..\\evil.docx'), 'evil.docx')
  assert.equal(sanitizeUploadName('CON.txt'), '_CON.txt')
  assert.equal(sanitizeUploadName('lpt1'), '_lpt1')
  assert.equal(sanitizeUploadName('a<b>c:"d|e?f*.xlsx'), 'a_b_c__d_e_f_.xlsx')
  assert.equal(sanitizeUploadName('...'), 'upload.bin')
  assert.equal(sanitizeUploadName(''), 'upload.bin')
  assert.ok(sanitizeUploadName('题'.repeat(300) + '.xlsx').length <= 150)
  assert.ok(sanitizeUploadName('题'.repeat(300) + '.xlsx').endsWith('.xlsx'))
})

test('uploads persist per Session, keep duplicates separate, and remove only their own safe basename', async (t) => {
  const agent = new FakeAgent('uploads-owner', 'idle')
  const { service, dataDir } = setup(t, agent)
  const first = service.saveUpload('uploads-owner', '中国近现代史 题库.xlsx', Buffer.from('first-bank'))
  const duplicate = service.saveUpload('uploads-owner', '中国近现代史 题库.xlsx', Buffer.from('second-bank'))
  assert.equal(first.storedName, '中国近现代史 题库.xlsx')
  assert.equal(duplicate.storedName, '中国近现代史 题库-2.xlsx')
  assert.equal(first.path, path.join(service.uploadsDirFor('uploads-owner'), first.storedName))
  assert.ok(first.path.startsWith(path.join(dataDir, 'exam-uploads') + path.sep))
  assert.equal(existsSync(first.path), true)
  assert.equal(existsSync(duplicate.path), true)
  assert.equal(service.listUploads('uploads-owner').files.length, 2)
  assert.deepEqual(service.listUploads('another-session').files, [])
  assert.equal(service.removeUpload('uploads-owner', first.storedName), true)
  assert.equal(existsSync(first.path), false)
  assert.equal(existsSync(duplicate.path), true)
  assert.deepEqual(service.listUploads('uploads-owner').files.map((file) => file.storedName), [duplicate.storedName])
  assert.equal(service.removeUpload('uploads-owner', duplicate.storedName), true)
  assert.equal(service.listUploads('uploads-owner').files.length, 0)
  assert.throws(() => service.removeUpload('uploads-owner', '../outside.xlsx'), /无效的上传文件名/)
  assert.throws(() => service.removeUpload('', 'x.xlsx'), /有效的 sessionId/)
  const oddSession = service.saveUpload('../outside-session', 'x.xlsx', Buffer.from('isolated'))
  assert.ok(oddSession.path.startsWith(path.join(dataDir, 'exam-uploads') + path.sep))
  assert.notEqual(path.dirname(oddSession.path), service.uploadsDirFor('uploads-owner'))
  assert.throws(() => service.saveUpload('uploads-owner', 'empty.xlsx', Buffer.alloc(0)), /上传的文件为空/)
})

test('binary upload reader and authenticated upload routes validate size, bytes, listing, and deletion', async (t) => {
  const agent = new FakeAgent('route-uploads', 'idle')
  const { service, ctx, dataDir } = setup(t, agent)
  ctx.connection = { requestRejection: (req) => req.headers['x-test-auth'] === 'owner' ? undefined : 401 }
  const auth = { 'x-test-auth': 'owner' }

  const raw = Readable.from([Buffer.from('hello '), Buffer.from('题库')])
  raw.headers = { 'content-length': String(Buffer.byteLength('hello 题库')) }
  assert.deepEqual(await readBinaryBody(raw, 64), Buffer.from('hello 题库'))
  const tooLarge = Readable.from([Buffer.from('1234'), Buffer.from('5678')])
  tooLarge.headers = {}
  await assert.rejects(readBinaryBody(tooLarge, 6), (error) => error.code === 'EXAM_UPLOAD_TOO_LARGE' && error.status === 413)

  const denied = new FakeResponse()
  const deniedReq = request('GET', '/dsh-exam/uploads?sessionId=route-uploads')
  await service.handleUploads(deniedReq, denied)
  assert.equal(denied.statusCode, 401)
  assert.equal(denied.json.code, 'EXAM_UNAUTHORIZED')

  const postReq = Readable.from([Buffer.from('binary-bank-bytes')])
  postReq.method = 'POST'
  postReq.url = '/dsh-exam/uploads?sessionId=route-uploads&name=' + encodeURIComponent('近代史题库.xlsx')
  postReq.headers = { ...auth, 'content-length': '17' }
  const posted = new FakeResponse()
  await service.handleUploads(postReq, posted)
  assert.equal(posted.statusCode, 201)
  assert.equal(posted.json.ok, true)
  assert.equal(posted.json.file.name, '近代史题库.xlsx')
  assert.equal(posted.json.file.size, 17)
  assert.equal(existsSync(posted.json.file.path), true)
  assert.ok(posted.json.file.path.startsWith(path.join(dataDir, 'exam-uploads') + path.sep))

  const listed = new FakeResponse()
  await service.handleUploads(request('GET', '/dsh-exam/uploads?sessionId=route-uploads', undefined, auth), listed)
  assert.equal(listed.statusCode, 200)
  assert.deepEqual(listed.json.files.map((file) => [file.storedName, file.size]), [['近代史题库.xlsx', 17]])

  const badMethod = new FakeResponse()
  await service.handleUploads(request('PUT', '/dsh-exam/uploads?sessionId=route-uploads', undefined, auth), badMethod)
  assert.equal(badMethod.statusCode, 405)

  const badDelete = new FakeResponse()
  await service.handleUploads(request('DELETE', '/dsh-exam/uploads?sessionId=route-uploads&storedName=' + encodeURIComponent('../state.json'), undefined, auth), badDelete)
  assert.equal(badDelete.statusCode, 400)
  assert.equal(badDelete.json.code, 'EXAM_UPLOAD_NAME')

  const removed = new FakeResponse()
  await service.handleUploads(request('DELETE', '/dsh-exam/uploads?sessionId=route-uploads&storedName=' + encodeURIComponent(posted.json.file.storedName), undefined, auth), removed)
  assert.equal(removed.statusCode, 200)
  assert.equal(removed.json.removed, true)
  assert.equal(existsSync(posted.json.file.path), false)

  const empty = new FakeResponse()
  const emptyReq = request('POST', '/dsh-exam/uploads?sessionId=route-uploads&name=empty.xlsx', undefined, auth)
  await service.handleUploads(emptyReq, empty)
  assert.equal(empty.statusCode, 400)
  assert.equal(empty.json.code, 'EXAM_UPLOAD_EMPTY')
})

test('upload limits are enforced by the service and oversized declared requests are rejected', async (t) => {
  const agent = new FakeAgent('limited-uploads', 'idle')
  const { service, ctx } = setup(t, agent)
  ctx.connection = { requestRejection: () => undefined }
  const auth = {}
  const small = new ExamService(ctx, { dataDir: service.dataDir, uploadDir: service.uploadsRoot, maxUploadBytes: 8 })
  assert.throws(() => small.saveUpload('limited-uploads', 'big.xlsx', Buffer.from('123456789')), (error) => error.code === 'EXAM_UPLOAD_TOO_LARGE' && error.status === 413)
  const declared = Readable.from([Buffer.from('123456789')])
  declared.method = 'POST'
  declared.url = '/dsh-exam/uploads?sessionId=limited-uploads&name=big.xlsx'
  declared.headers = { ...auth, 'content-length': '9' }
  const response = new FakeResponse()
  await small.handleUploads(declared, response)
  assert.equal(response.statusCode, 413)
  assert.equal(response.json.code, 'EXAM_UPLOAD_TOO_LARGE')
})

/** A real 1×1 PNG header/body used for magic-byte and binary route tests. */
const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')

/** One mixed paper with deterministic and AI-graded fill/long-text sections. */
function aiPaper(overrides = {}) {
  return {
    title: 'AI 批改能力测试',
    weightPercent: 50,
    blueprint: [
      { type: 'single', label: '客观选择', mode: 'single', count: 1, points: 2 },
      { type: 'cloze_ai', label: '材料填空', mode: 'text', grading: 'ai', count: 2, points: 10 },
      { type: 'exact', label: '固定填空', mode: 'text', count: 1, points: 2 },
    ],
    questions: [
      { type: 'single', stem: '客观题：请选择一个正确答案。', options: ['甲', '乙'], answer: 'A' },
      { type: 'cloze_ai', stem: '兼爱非攻出自哪一学派？请结合材料说明理由并谈谈现实意义。', points: 10 },
      {
        type: 'cloze_ai', stem: '阅读图文材料，分点写出你的结论。', points: 10,
        referenceAnswer: '参考要点：\n1. 结论正确；\n2. 能结合材料说明依据。',
        rubric: '结论 4 分；论证 4 分；语言表达与结构 2 分，合理等价表达均可。',
      },
      { type: 'exact', stem: '固定答案填空：填出标准英文词组。', answer: 'Hello World' },
    ],
    ...overrides,
  }
}

test('AI-graded text accepts optional reference answers and rubrics, long formatted answers, images, partial credit and regrading', async (t) => {
  const agent = new FakeAgent('ai-grade', 'idle')
  const { service, dataDir } = setup(t, agent)
  const paper = normalizePaper(aiPaper())
  assert.deepEqual(paper.blueprint.map((section) => [section.type, section.mode, section.grading ?? 'auto']), [
    ['single', 'single', 'auto'], ['cloze_ai', 'text', 'ai'], ['exact', 'text', 'auto'],
  ])
  assert.equal(paper.questions[0].grading, undefined)
  assert.equal(gradingOf(paper.questions[1]), 'ai')
  assert.equal('answer' in paper.questions[1], false, 'AI-graded fill may have no fixed answer')
  assert.equal(paper.questions[2].referenceAnswer.includes('\n'), true)
  assert.match(paper.questions[2].rubric, /合理等价表达/)
  assert.equal(paper.rawMax, 24)
  assert.equal(paper.weightedMax, 12)

  // Text grading flags are validated instead of silently falling back to auto.
  assert.throws(() => normalizePaper({
    blueprint: [{ type: 'vocab', mode: 'single', grading: 'ai', count: 1 }],
    questions: [{ type: 'vocab', stem: 'Q', options: ['a', 'b'], answer: 'A' }],
  }), /只有 text（填空\/长文本）模式可以由 AI 批改/)
  assert.throws(() => normalizePaper({
    blueprint: [{ type: 'near', mode: 'text', count: 1 }],
    questions: [{ type: 'near', stem: 'Q', answer: 'x', rubric: '仅 AI 可用' }],
  }), /只有 grading: "ai" 的 text 题由 AI 批改/)
  const perQuestionAI = normalizePaper({
    blueprint: [{ type: 'mixed', mode: 'text', count: 1 }],
    questions: [{ type: 'mixed', grading: 'ai', stem: '开放问题', allowImages: false, points: 5 }],
  })
  assert.equal(perQuestionAI.questions[0].grading, 'ai')
  assert.equal(perQuestionAI.questions[0].allowImages, false)

  service.generate('ai-grade', aiPaper())
  const before = service.publicState('ai-grade').active
  assert.equal(before.questions[1].grading, 'ai')
  assert.equal(before.questions[1].allowImages, true)
  assert.equal('answer' in before.questions[1], false)
  assert.equal('referenceAnswer' in before.questions[1], false)
  assert.equal('rubric' in before.questions[1], false)
  assert.equal(JSON.stringify(before).includes('参考要点'), false)
  assert.equal(service.publicState('ai-grade').limits.textAnswerChars, MAX_TEXT_ANSWER_CHARS)

  const longAnswer = '第一段：' + '兼爱非攻与尚贤节用。'.repeat(600) + '\n\n第二段：结合材料说明其现实意义。'
  assert.ok(longAnswer.length > 4000, 'AI-graded fill supports a genuinely long response')
  const saved = service.recordAnswers('ai-grade', 'r1', {
    q1: 'A', q2: '  ' + longAnswer + '  ', q4: '  hello    WORLD  ',
  })
  assert.equal(saved.exam.active.answers.q2, longAnswer, 'line breaks and internal spacing are preserved for AI')
  assert.equal(saved.exam.active.answers.q4, 'hello WORLD')
  assert.throws(() => service.recordAnswers('ai-grade', 'r1', { q2: '字'.repeat(MAX_TEXT_ANSWER_CHARS + 1) }), /文本答案必须是不超过/)
  assert.throws(() => service.recordAnswers('ai-grade', 'r1', { q2: 42 }), /文本答案必须是不超过/)

  const attached = service.addAnswerImage('ai-grade', 'r1', 'q3', '手写答案.PNG', TINY_PNG)
  assert.equal(attached.image.mime, 'image/png')
  assert.equal(attached.image.name, '手写答案.PNG')
  assert.equal('path' in attached.exam.active.answerImages.q3[0], false, 'browser preview does not need the Host path')
  const storedImage = service.load('ai-grade').rounds[0].answerImages.q3[0]
  assert.ok(path.isAbsolute(storedImage.path) && storedImage.path.startsWith(path.join(dataDir, 'exam-answer-images') + path.sep))
  assert.equal(existsSync(storedImage.path), true)
  assert.throws(() => service.addAnswerImage('ai-grade', 'r1', 'q1', 'not-allowed.png', TINY_PNG), (error) => error.code === 'EXAM_IMAGE_NOT_SUPPORTED')
  assert.throws(() => service.addAnswerImage('ai-grade', 'r1', 'q2', 'fake.png', Buffer.from('not an image at all')), (error) => error.code === 'EXAM_IMAGE_TYPE')
  assert.throws(() => service.addAnswerImage('ai-grade', 'r1', 'q2', 'empty.png', Buffer.alloc(0)), (error) => error.code === 'EXAM_IMAGE_EMPTY')
  assert.equal(detectImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])).mime, 'image/jpeg')
  assert.equal(detectImageType(Buffer.from('GIF89a')).mime, 'image/gif')
  assert.equal(detectImageType(Buffer.from('not-an-image')), undefined)

  const outcome = await service.submit('ai-grade', 'r1', undefined, 'review')
  const pending = outcome.exam.active.result
  assert.equal(outcome.exam.active.answers.q3 ?? '', '', 'q3 is answered by an image only')
  assert.equal(pending.answeredCount, 4)
  assert.equal(pending.rawScore, 4, 'only objective answers are provisionally counted')
  assert.equal(pending.weightedScore, 2)
  assert.equal(pending.correctCount, 2)
  assert.equal(pending.partialCount, 0)
  assert.equal(pending.incorrectCount, 0)
  assert.equal(pending.blankCount, 0)
  assert.equal(pending.pendingCount, 2)
  assert.equal(pending.gradedCount, 2)
  assert.equal(pending.gradingStatus, 'pending')
  assert.deepEqual(pending.byType.cloze_ai, { total: 2, answered: 2, correct: 0, partial: 0, incorrect: 0, blank: 0, pending: 2, earned: 0, max: 20 })
  assert.equal(pending.items.q2.status, 'pending')
  assert.equal(pending.items.q2.userAnswer, longAnswer)
  assert.equal(pending.items.q2.earned, 0)
  assert.equal('correctAnswer' in pending.items.q2, false)
  assert.equal(pending.items.q2.referenceAnswer, undefined)
  assert.equal(pending.items.q3.status, 'pending')
  assert.equal(pending.items.q3.images.length, 1)
  assert.equal(pending.items.q3.referenceAnswer.includes('参考要点'), true)
  assert.equal('correctAnswer' in pending.items.q3, false)
  assert.equal(outcome.exam.active.questions[2].referenceAnswer.includes('参考要点'), true)
  assert.equal('correctAnswer' in outcome.exam.active.questions[2], false)
  const notice = buildSubmissionNotice(service.load('ai-grade').rounds[0], pending)
  const wake = buildWakePrompt(service.load('ai-grade').rounds[0], pending)
  assert.match(notice, /2 道已作答的 AI 批改/)
  assert.match(notice, /exam_grade_answers/)
  assert.match(notice, /images 的本地路径/)
  assert.match(wake, /请先批改 AI 题目/)
  assert.match(wake, /exam_query_answers/)
  assert.match(wake, /exam_grade_answers/)

  const waiting = service.queryAnswers('ai-grade')
  assert.equal(waiting.score.pendingCount, 2)
  assert.equal(waiting.score.gradingStatus, 'pending')
  assert.equal(waiting.items.find((item) => item.number === 2).status, 'pending')
  assert.equal(waiting.items.find((item) => item.number === 2).userAnswer, longAnswer)
  const withImage = waiting.items.find((item) => item.number === 3)
  assert.equal(withImage.grading, 'ai')
  assert.equal(withImage.referenceAnswer.includes('参考要点'), true)
  assert.equal(withImage.rubric.includes('合理等价表达'), true)
  assert.equal(withImage.images.length, 1)
  assert.equal(withImage.images[0].mime, 'image/png')
  assert.equal(withImage.images[0].path, service.load('ai-grade').rounds[0].answerImages.q3[0].path)
  assert.equal(existsSync(withImage.images[0].path), true)
  assert.equal(service.queryAnswers('ai-grade', { onlyIncorrect: true }).items.length, 0, 'pending is not an incorrect answer')
  const pendingStatus = service.getStatus('ai-grade')
  assert.equal(pendingStatus.rounds[0].pendingCount, 2)
  assert.equal(pendingStatus.rounds[0].gradingStatus, 'pending')
  assert.match(pendingStatus.guidance, /exam_grade_answers/)
  assert.match(pendingStatus.guidance, /pending/)
  assert.throws(() => service.generate('ai-grade', aiPaper()), (error) => error.code === 'EXAM_GRADING_PENDING')

  assert.throws(() => service.gradeAnswers('ai-grade', { grades: [{ questionNumber: 1, earned: 1 }] }), (error) => error.code === 'EXAM_NOT_AI_GRADED')
  assert.throws(() => service.gradeAnswers('ai-grade', { grades: [{ questionNumber: 4, earned: 1 }] }), (error) => error.code === 'EXAM_NOT_AI_GRADED')
  assert.throws(() => service.gradeAnswers('ai-grade', { grades: [{ questionNumber: 2, earned: 10.01 }] }), /earned 必须是 0–10/)
  assert.throws(() => service.gradeAnswers('ai-grade', { grades: [{ questionNumber: 2, earned: -1 }] }), /earned 必须是 0–10/)
  assert.throws(() => service.gradeAnswers('ai-grade', { grades: [{ questionNumber: 2, earned: '7' }] }), /earned 必须是 0–10/)
  assert.throws(() => service.gradeAnswers('ai-grade', { grades: [{ questionNumber: 99, earned: 1 }] }), /questionNumber/)
  assert.throws(() => service.gradeAnswers('ai-grade', { grades: [] }), /grades 必须是/)
  assert.throws(() => service.gradeAnswers('ai-grade', { grades: [{ questionNumber: 2, earned: 1 }, { questionNumber: 2, earned: 2 }] }), /重复提交/)
  assert.throws(() => service.gradeAnswers('ai-grade', { grades: [{ questionNumber: 3, earned: 10, feedback: 'x'.repeat(8001) }] }), /feedback 不能超过/)

  const partial = service.gradeAnswers('ai-grade', { grades: [
    { questionNumber: 2, earned: 7.5, feedback: '  学派判断正确；对现实意义的论证略简略。\n建议补充具体例证。  ' },
    { questionNumber: 3, earned: 10, feedback: '结论与材料结合紧密，论证完整。' },
  ] })
  assert.equal(partial.gradingStatus, 'complete')
  assert.equal(partial.pendingCount, 0)
  assert.deepEqual(partial.pendingQuestionNumbers, [])
  assert.equal(partial.graded.length, 2)
  assert.equal(partial.score.rawScore, 21.5)
  assert.equal(partial.score.weightedScore, 10.75)
  assert.equal(partial.score.correctCount, 3)
  assert.equal(partial.score.partialCount, 1)
  assert.equal(partial.score.incorrectCount, 0)
  assert.equal(partial.score.pendingCount, 0)
  assert.equal(partial.graded[0].status, 'partial')
  assert.equal(partial.graded[0].earned, 7.5)
  assert.equal(partial.graded[0].feedback, '学派判断正确；对现实意义的论证略简略。\n建议补充具体例证。')
  const gradedView = service.publicState('ai-grade').active
  assert.equal(gradedView.result.gradingStatus, 'complete')
  assert.equal(gradedView.result.rawScore, 21.5)
  assert.equal(gradedView.result.byType.cloze_ai.partial, 1)
  assert.equal(gradedView.result.byType.cloze_ai.correct, 1)
  assert.equal(gradedView.result.byType.cloze_ai.pending, 0)
  assert.equal(gradedView.result.byType.cloze_ai.earned, 17.5)
  assert.equal(gradedView.result.items.q2.feedback.includes('建议补充'), true)

  const reviewed = service.queryAnswers('ai-grade')
  const q2 = reviewed.items.find((item) => item.number === 2)
  assert.equal(q2.status, 'partial')
  assert.equal(q2.earned, 7.5)
  assert.equal(q2.feedback.includes('建议补充'), true)
  assert.equal(q2.isCorrect, false)
  assert.equal(reviewed.score.rawScore, 21.5)
  assert.equal(reviewed.score.gradingStatus, 'complete')
  const wrong = service.queryAnswers('ai-grade', { onlyIncorrect: true })
  assert.deepEqual(wrong.items.map((item) => item.number), [2], 'partial credit is included in graded incorrect review')
  const completeStatus = service.getStatus('ai-grade')
  assert.equal(completeStatus.rounds[0].pendingCount, 0)
  assert.equal(completeStatus.rounds[0].gradingStatus, 'complete')
  assert.match(completeStatus.guidance, /已交卷/)

  // The same AI grader may revise its own score; revision is persisted and totals recompute.
  const revised = service.gradeAnswers('ai-grade', { roundId: 'r1', grades: [{ questionNumber: 2, earned: 8, feedback: '复核后补足论证分。' }] })
  assert.equal(revised.score.rawScore, 22)
  assert.equal(revised.score.weightedScore, 11)
  const stored = JSON.parse(readFileSync(service.fileFor('ai-grade'), 'utf8'))
  assert.equal(stored.rounds[0].aiGrades.q2.earned, 8)
  assert.equal(stored.rounds[0].answerImages.q3.length, 1)
  assert.equal(service.readAnswerImage('ai-grade', 'r1', 'q3', stored.rounds[0].answerImages.q3[0].id).bytes.equals(TINY_PNG), true)

  const next = service.generate('ai-grade', aiPaper())
  assert.equal(next.roundId, 'r2')
  assert.equal(service.publicState('ai-grade').active.answerImages && Object.keys(service.publicState('ai-grade').active.answerImages).length, 0)
  assert.equal(service.getStatus('ai-grade').rounds[0].rawScore, 22)
  assert.equal(service.getStatus('ai-grade').rounds[0].gradingStatus, 'complete')
})

test('answer-image HTTP routes require auth, stream original bytes, enforce limits and lock after submission', async (t) => {
  const agent = new FakeAgent('image-routes', 'idle')
  const { service, ctx, dataDir } = setup(t, agent, { maxAnswerImageBytes: 128 })
  ctx.connection = { requestRejection: (req) => req.headers['x-test-auth'] === 'owner' ? undefined : 401 }
  const auth = { 'x-test-auth': 'owner' }
  service.generate('image-routes', aiPaper())
  const raw = (method, url, bytes, headers = {}) => {
    const req = Readable.from(bytes === undefined ? [] : [bytes])
    req.method = method
    req.url = url
    req.headers = { ...headers }
    return req
  }
  const uploadUrl = (qid, name = '答案.png') => '/dsh-exam/answer-images?sessionId=image-routes&roundId=r1&questionId=' + qid + '&name=' + encodeURIComponent(name)

  const denied = new FakeResponse()
  await service.handleAnswerImages(raw('POST', uploadUrl('q2'), TINY_PNG), denied)
  assert.equal(denied.statusCode, 401)
  assert.equal(denied.json.code, 'EXAM_UNAUTHORIZED')

  const posted = new FakeResponse()
  await service.handleAnswerImages(raw('POST', uploadUrl('q2'), TINY_PNG, { ...auth, 'content-length': String(TINY_PNG.length) }), posted)
  assert.equal(posted.statusCode, 201)
  assert.equal(posted.json.ok, true)
  assert.equal(posted.json.exam.active.answerImages.q2.length, 1)
  const image = service.load('image-routes').rounds[0].answerImages.q2[0]
  assert.equal(image.path.startsWith(path.join(dataDir, 'exam-answer-images') + path.sep), true)

  const fetched = new FakeResponse()
  await service.handleAnswerImages(request('GET', '/dsh-exam/answer-images?sessionId=image-routes&roundId=r1&questionId=q2&imageId=' + image.id, undefined, auth), fetched)
  assert.equal(fetched.statusCode, 200)
  assert.equal(fetched.headers['content-type'], 'image/png')
  assert.equal(fetched.headers['x-content-type-options'], 'nosniff')
  assert.equal(fetched.headers['cache-control'], 'private, no-store')
  assert.equal(fetched.bytes.equals(TINY_PNG), true)

  const noId = new FakeResponse()
  await service.handleAnswerImages(request('GET', '/dsh-exam/answer-images?sessionId=image-routes', undefined, auth), noId)
  assert.equal(noId.statusCode, 400)
  assert.equal(noId.json.code, 'EXAM_IMAGE_REQUIRED')

  const invalid = new FakeResponse()
  await service.handleAnswerImages(raw('POST', uploadUrl('q3', '冒充.png'), Buffer.from('plain text is not an image'), auth), invalid)
  assert.equal(invalid.statusCode, 415)
  assert.equal(invalid.json.code, 'EXAM_IMAGE_TYPE')

  const tooBig = Buffer.concat([TINY_PNG, Buffer.alloc(200)])
  const oversized = new FakeResponse()
  await service.handleAnswerImages(raw('POST', uploadUrl('q3', 'too-big.png'), tooBig, { ...auth, 'content-length': String(tooBig.length) }), oversized)
  assert.equal(oversized.statusCode, 413)
  assert.equal(oversized.json.code, 'EXAM_IMAGE_TOO_LARGE')
  assert.equal(MAX_ANSWER_IMAGE_BYTES, 10 * 1024 * 1024)

  const wrongQuestion = new FakeResponse()
  await service.handleAnswerImages(raw('POST', uploadUrl('q1', 'objective.png'), TINY_PNG, auth), wrongQuestion)
  assert.equal(wrongQuestion.statusCode, 400)
  assert.equal(wrongQuestion.json.code, 'EXAM_IMAGE_NOT_SUPPORTED')

  const wrongMethod = new FakeResponse()
  await service.handleAnswerImages(raw('PATCH', uploadUrl('q2'), undefined, auth), wrongMethod)
  assert.equal(wrongMethod.statusCode, 405)

  const removed = new FakeResponse()
  await service.handleAnswerImages(request('DELETE', '/dsh-exam/answer-images?sessionId=image-routes&roundId=r1&questionId=q2&imageId=' + image.id, undefined, auth), removed)
  assert.equal(removed.statusCode, 200)
  assert.equal(removed.json.removed, true)
  assert.equal(existsSync(image.path), false)
  assert.equal(service.publicState('image-routes').active.answerImages.q2, undefined)

  const afterRemove = new FakeResponse()
  await service.handleAnswerImages(request('GET', '/dsh-exam/answer-images?sessionId=image-routes&roundId=r1&questionId=q2&imageId=' + image.id, undefined, auth), afterRemove)
  assert.equal(afterRemove.statusCode, 404)
  assert.equal(afterRemove.json.code, 'EXAM_IMAGE_NOT_FOUND')

  // Eight images are allowed per AI-graded question; the ninth is rejected.
  for (let index = 0; index < 8; index += 1) service.addAnswerImage('image-routes', 'r1', 'q3', `page-${index + 1}.png`, TINY_PNG)
  assert.equal(service.publicState('image-routes').active.answerImages.q3.length, 8)
  assert.throws(() => service.addAnswerImage('image-routes', 'r1', 'q3', 'page-9.png', TINY_PNG), (error) => error.code === 'EXAM_IMAGE_LIMIT' && error.status === 409)
  service.recordAnswers('image-routes', 'r1', { q1: 'A', q2: '图片题参考答案文字' })
  await service.submit('image-routes', 'r1', undefined, 'review')
  assert.throws(() => service.addAnswerImage('image-routes', 'r1', 'q2', 'late.png', TINY_PNG), (error) => error.code === 'EXAM_ALREADY_SUBMITTED')
  assert.throws(() => service.removeAnswerImage('image-routes', 'r1', 'q3', service.load('image-routes').rounds[0].answerImages.q3[0].id), (error) => error.code === 'EXAM_ALREADY_SUBMITTED')
  const afterSubmit = new FakeResponse()
  const kept = service.load('image-routes').rounds[0].answerImages.q3[0]
  await service.handleAnswerImages(request('GET', '/dsh-exam/answer-images?sessionId=image-routes&roundId=r1&questionId=q3&imageId=' + kept.id, undefined, auth), afterSubmit)
  assert.equal(afterSubmit.statusCode, 200)
  assert.equal(afterSubmit.bytes.equals(TINY_PNG), true, 'submitted answer images stay available for AI review')
})

test('the default weight is 100% (no conversion), while an explicit lower weight still converts as configured', async (t) => {
  const input = makePaper()
  delete input.weightPercent
  const paper = normalizePaper(input)
  assert.equal(paper.weightPercent, 100)
  assert.equal(paper.rawMax, 100)
  assert.equal(paper.weightedMax, 100, 'omitting weightPercent keeps the full raw total')

  const agent = new FakeAgent('default-weight', 'idle')
  const { service } = setup(t, agent)
  service.generate('default-weight', input)
  const saved = service.recordAnswers('default-weight', 'r1', { q1: 'A' })
  const outcome = await service.submit('default-weight', 'r1', saved.exam.active.answers, 'review')
  assert.equal(outcome.exam.active.weightPercent, 100)
  assert.equal(outcome.exam.active.result.weightedMax, 100)
  assert.equal(outcome.exam.active.result.rawScore, 1)
  assert.equal(outcome.exam.active.result.weightedScore, 1, 'one earned raw point equals one final point at 100%')
  assert.match(buildSubmissionNotice(service.load('default-weight').rounds[0], outcome.exam.active.result), /折算后的最终成绩为 1\/100/)

  const legacy = gradeRound({ questions: paper.questions, answers: { q1: 'A' }, rawMax: paper.rawMax })
  assert.equal(legacy.weightPercent, 100)
  assert.equal(legacy.weightedMax, 100)
  assert.equal(legacy.weightedScore, 1)

  const explicit = normalizePaper(makePaper())
  assert.equal(explicit.weightPercent, 50, 'an explicitly supplied rule still overrides the default')
  assert.equal(explicit.weightedMax, 50)
  const nullWeight = normalizePaper({ ...input, weightPercent: null })
  assert.equal(nullWeight.weightPercent, 100, 'null is treated as unspecified')
  assert.throws(() => normalizePaper({ ...input, weightPercent: 0 }), /weightPercent 必须是 1–100/)
})

test('targeted explanations: automatic wrong-item requests, validation, persistence, manual wake and retry delivery', async (t) => {
  const agent = new FakeAgent('explain-objective', 'idle')
  const { service, ctx } = setup(t, agent)
  ctx.connection = { requestRejection: (req) => req.headers['x-test-auth'] === 'owner' ? undefined : 401 }
  const auth = { 'x-test-auth': 'owner' }
  const paper = {
    title: '逐题解析测试',
    weightPercent: 100,
    blueprint: [
      { type: 'single', mode: 'single', count: 1, points: 2 },
      { type: 'judge', mode: 'boolean', count: 1, points: 1 },
      { type: 'multi', mode: 'multiple', count: 1, points: 2 },
      { type: 'exact', mode: 'text', count: 2, points: 2 },
    ],
    questions: [
      { type: 'single', stem: '单选：选甲', options: ['甲', '乙'], answer: 'A' },
      { type: 'judge', stem: '判断：此陈述正确', answer: 'Y' },
      { type: 'multi', stem: '多选：选择甲乙', options: ['甲', '乙', '丙'], answer: 'AB' },
      { type: 'exact', stem: '固定填空一', answer: '填四' },
      { type: 'exact', stem: '固定填空二', answer: '填五' },
    ],
  }
  service.generate('explain-objective', paper)
  service.recordAnswers('explain-objective', 'r1', { q1: 'A', q2: 'N', q3: 'A', q4: '填四' })
  const submitted = await service.submit('explain-objective', 'r1', undefined, 'review')
  assert.equal(submitted.woken, true)
  let stored = service.load('explain-objective').rounds[0]
  assert.deepEqual(Object.keys(stored.explanationRequests).sort(), ['q2', 'q3'], 'only wrong answered objective items are auto-requested; correct and blank items are not')
  assert.equal(stored.explanationRequests.q2.source, 'wrong')
  assert.equal(stored.explanationRequests.q2.notified, true)
  assert.deepEqual(stored.explanations, {})
  const pub = service.publicState('explain-objective').active
  assert.deepEqual(Object.keys(pub.explanationRequests).sort(), ['q2', 'q3'])
  assert.equal(pub.explanationRequests.q2.notified, undefined, 'internal delivery receipt is not exposed to the page')
  for (const number of [2, 3]) {
    assert.equal(service.queryAnswers('explain-objective', { questionNumbers: [number] }).items[0].explanationPending, true)
  }
  const q1 = service.queryAnswers('explain-objective', { questionNumbers: [1] }).items[0]
  const q5 = service.queryAnswers('explain-objective', { questionNumbers: [5] }).items[0]
  assert.equal(q1.explanationPending, false)
  assert.equal(q5.explanationPending, false)
  const report = service.queryAnswers('explain-objective')
  assert.match(report.notes.join('\n'), /exam_add_explanations/)
  assert.match(report.notes.join('\n'), /explanationPending=true/)
  const notice = buildSubmissionNotice(stored, stored.result)
  assert.match(notice, /exam_add_explanations/)
  assert.match(notice, /incorrect 或 partial/)
  assert.match(agent.events.at(-1).message.content[0].text, /exam_add_explanations/)
  assert.match(agent.events.at(-1).message.content[0].text, /explanationPending=true/)
  let status = service.getStatus('explain-objective')
  assert.equal(status.rounds[0].explanationPendingCount, 2)
  assert.equal(status.rounds[0].explanationCount, 0)
  assert.match(status.guidance, /第 2、3 题/)
  assert.match(status.guidance, /exam_add_explanations/)

  // Unknown, correct-without-request, blank, pending and malformed inputs never partially write.
  assert.throws(() => service.addExplanations('explain-objective', { explanations: [{ questionNumber: 1, explanation: '主动给正确题写解析' }] }), (error) => error.code === 'EXAM_EXPLANATION_NOT_REQUESTED')
  assert.throws(() => service.addExplanations('explain-objective', { explanations: [{ questionNumber: 5, explanation: '主动给未答题写解析' }] }), (error) => error.code === 'EXAM_EXPLANATION_NOT_REQUESTED')
  assert.throws(() => service.addExplanations('explain-objective', { explanations: [{ questionNumber: 2, explanation: '有效但同批有非法项' }, { questionNumber: 1, explanation: '未请求的正确题' }] }), (error) => error.code === 'EXAM_EXPLANATION_NOT_REQUESTED')
  assert.throws(() => service.addExplanations('explain-objective', { explanations: [{ questionNumber: 2, explanation: '   \n  ' }] }), /explanation 不能为空/)
  assert.throws(() => service.addExplanations('explain-objective', { explanations: [{ questionNumber: 2, explanation: '超'.repeat(16001) }] }), /不能超过 16000 字符/)
  assert.throws(() => service.addExplanations('explain-objective', { explanations: [{ questionNumber: 2, explanation: 'a' }, { questionNumber: 2, explanation: 'b' }] }), /重复提交/)
  assert.throws(() => service.addExplanations('explain-objective', { explanations: [] }), /explanations 必须是/)
  assert.throws(() => service.addExplanations('explain-objective', { explanations: [{ questionNumber: 99, explanation: 'x' }] }), /questionNumber/)
  assert.throws(() => service.addExplanations('explain-objective', { explanations: [{ questionNumber: 2, explanation: 3 }] }), /explanation 必须是字符串/)
  stored = service.load('explain-objective').rounds[0]
  assert.deepEqual(stored.explanations, {}, 'a rejected batch is atomic')
  assert.deepEqual(Object.keys(stored.explanationRequests).sort(), ['q2', 'q3'])

  const explainTwo = '你把正确判断记反了：题干说“此陈述正确”，所以应选 Y（正确），而不是 N（错误）。做题时先把陈述改写成“如果……那么……”再判断，可以避免把“是否正确”误解成“是否错误”。'
  const firstSave = service.addExplanations('explain-objective', { roundId: 'r1', explanations: [{ questionNumber: 2, explanation: `  ${explainTwo}\r\n\r\n第二段：先圈出题干中的“正确”。  ` }] })
  assert.equal(firstSave.savedCount, 1)
  assert.equal(firstSave.saved[0].source, 'wrong')
  assert.deepEqual(firstSave.remainingRequestNumbers, [3])
  assert.match(firstSave.message, /仍有 1 道题/)
  let active = service.load('explain-objective').rounds[0]
  assert.equal(active.explanations.q2.text, explainTwo + '\n\n第二段：先圈出题干中的“正确”。', 'CRLF and outer whitespace are normalized while paragraphs are preserved')
  assert.equal(active.explanations.q2.updatedAt, firstSave.saved[0].updatedAt)
  assert.equal(active.explanationRequests.q2, undefined)
  assert.equal(active.explanationRequests.q3 !== undefined, true)
  let q2 = service.queryAnswers('explain-objective', { questionNumbers: [2] }).items[0]
  assert.equal(q2.explanation, active.explanations.q2.text)
  assert.equal(q2.explanationSource, 'wrong')
  assert.equal(q2.explanationPending, false)
  assert.equal(service.getStatus('explain-objective').rounds[0].explanationPendingCount, 1)
  assert.match(service.getStatus('explain-objective').guidance, /第 3 题/)

  const explainThree = '你把多选题当成了单选：正确答案是 AB。甲的表述正确，乙也正确；多选必须把两个正确选项都选上，少选不得分。建议用逐项排除法，先判断每个选项本身对不对，再确定是否有多个正确项。'
  const secondSave = service.addExplanations('explain-objective', { explanations: [{ questionNumber: 3, explanation: explainThree }] })
  assert.equal(secondSave.savedCount, 1)
  assert.deepEqual(secondSave.remainingRequestNumbers, [])
  assert.match(secondSave.message, /解析已保存/)
  status = service.getStatus('explain-objective')
  assert.equal(status.rounds[0].explanationCount, 2)
  assert.equal(status.rounds[0].explanationPendingCount, 0)
  assert.match(status.guidance, /已交卷/)
  assert.equal(service.queryAnswers('explain-objective', { questionNumbers: [3] }).items[0].explanation, explainThree)

  const revised = '多选题 AB 正确，但你只选了 A，属于少选。每个选项都要独立判断：甲、乙均符合题意，丙不符合，所以应同时选 A、B。以后可以用“逐项判断再合并”的方法。'
  const revisedSave = service.addExplanations('explain-objective', { explanations: [{ questionNumber: 3, explanation: revised }] })
  assert.equal(revisedSave.savedCount, 1)
  active = service.load('explain-objective').rounds[0]
  assert.equal(active.explanations.q3.text, revised)
  assert.equal(Object.keys(active.explanations).length, 2, 'one question keeps exactly one explanation')

  // Cookie-only manual request for a correct question. The Agent is running from the initial wake, so it is steered in place.
  const denied = new FakeResponse()
  await service.handleExplain(request('POST', '/dsh-exam/explain', { sessionId: 'explain-objective', roundId: 'r1', questionNumber: 1 }), denied)
  assert.equal(denied.statusCode, 401)
  const wrongMethod = new FakeResponse()
  await service.handleExplain(request('GET', '/dsh-exam/explain', undefined, auth), wrongMethod)
  assert.equal(wrongMethod.statusCode, 405)
  const beforeManual = agent.events.length
  const manualResponse = new FakeResponse()
  await service.handleExplain(request('POST', '/dsh-exam/explain', { sessionId: 'explain-objective', roundId: 'r1', questionNumber: 1 }, auth), manualResponse)
  assert.equal(manualResponse.statusCode, 200)
  assert.equal(manualResponse.json.requested, true)
  assert.equal(manualResponse.json.woken, true)
  assert.equal(manualResponse.json.wakeMode, 'steer')
  assert.equal(manualResponse.json.exam.active.explanationRequests.q1.source, 'manual')
  assert.equal(agent.events.length, beforeManual + 1)
  const manualEvent = agent.events.at(-1)
  assert.equal(manualEvent.method, 'steer')
  assert.equal(manualEvent.message.source.event, 'explanation-requested')
  assert.deepEqual(manualEvent.message.source.questionNumbers, [1])
  assert.match(manualEvent.message.content[0].text, /用户请求生成针对性解析/)
  assert.match(manualEvent.message.content[0].text, /第 1 题/)
  assert.match(manualEvent.message.content[0].text, /exam_add_explanations/)
  assert.equal(service.load('explain-objective').rounds[0].explanationRequests.q1.notified, true)
  assert.equal(service.requestExplanation('explain-objective', 'r1', 1).alreadyRequested, true)
  assert.equal(agent.events.length, beforeManual + 1, 'repeating a pending request does not duplicate the steer')
  const manualText = '甲的说法正确，因此选 A。乙偏离了题意，不选。可以先把关键词代入题干逐项验证，再确认最后只有一个选项符合。'
  const manualSave = service.addExplanations('explain-objective', { explanations: [{ questionNumber: 1, explanation: manualText }] })
  assert.equal(manualSave.saved[0].source, 'manual')
  assert.equal(service.load('explain-objective').rounds[0].explanationRequests.q1, undefined)
  const already = service.requestExplanation('explain-objective', 'r1', 1)
  assert.equal(already.alreadyExplained, true)
  assert.equal(already.requested, false)

  // Offline manual request persists and is delivered exactly once when the Agent comes back.
  ctx.live.agent = undefined
  const offlineRequest = service.requestExplanation('explain-objective', 'r1', 5)
  assert.equal(offlineRequest.requested, true)
  assert.equal(offlineRequest.woken, false)
  assert.equal(offlineRequest.wakeMode, 'deferred')
  stored = service.load('explain-objective').rounds[0]
  assert.equal(stored.explanationRequests.q5.source, 'manual')
  assert.equal(stored.explanationRequests.q5.notified, false)
  ctx.live.agent = agent
  const beforeResume = agent.events.length
  service.notifyPending(agent)
  assert.equal(agent.events.length, beforeResume + 1, 'resume dispatches the queued manual request')
  assert.deepEqual(agent.events.at(-1).message.source.questionNumbers, [5])
  assert.equal(service.load('explain-objective').rounds[0].explanationRequests.q5.notified, true)
  service.notifyPending(agent)
  assert.equal(agent.events.length, beforeResume + 1, 'already delivered requests are not re-sent')
  const blankRequested = service.addExplanations('explain-objective', { explanations: [{ questionNumber: 5, explanation: '这题考查第二个固定答案“填五”。你当时没有填写；可以先抓题干关键词，再回忆对应知识点。即使不会，也应先写下已知的相关步骤，便于获得过程反馈。' }] })
  assert.equal(blankRequested.saved[0].source, 'manual', 'a blank question explicitly requested by the user is allowed')
  assert.equal(service.getStatus('explain-objective').rounds[0].explanationPendingCount, 0)

  const reloaded = new ExamService(ctx, { dataDir: path.dirname(service.fileFor('explain-objective')) })
  const persisted = reloaded.publicState('explain-objective').active
  assert.equal(persisted.explanations.q1.text, manualText)
  assert.equal(persisted.explanations.q5.text, '这题考查第二个固定答案“填五”。你当时没有填写；可以先抓题干关键词，再回忆对应知识点。即使不会，也应先写下已知的相关步骤，便于获得过程反馈。')
  assert.deepEqual(persisted.explanationRequests, {})
})

test('AI-graded wrong answers request explanations after grading; regrading correct removes only automatic explanations', async (t) => {
  const agent = new FakeAgent('explain-ai', 'idle')
  const { service } = setup(t, agent)
  service.generate('explain-ai', aiPaper())
  service.recordAnswers('explain-ai', 'r1', {
    q1: 'A', q2: '我对这一学派的理解是重视兼爱。', q3: '结论正确，并结合材料说明了两点依据。', q4: 'Hello World',
  })
  await service.submit('explain-ai', 'r1', undefined, 'review')
  let active = service.load('explain-ai').rounds[0]
  assert.deepEqual(active.explanationRequests, {}, 'pending AI-graded items are not yet known to be wrong')
  assert.throws(() => service.requestExplanation('explain-ai', 'r1', 2), (error) => error.code === 'EXAM_EXPLANATION_AFTER_GRADING')
  assert.throws(() => service.addExplanations('explain-ai', { explanations: [{ questionNumber: 2, explanation: '还在批改时抢写解析' }] }), (error) => error.code === 'EXAM_EXPLANATION_NOT_REQUESTED')

  const graded = service.gradeAnswers('explain-ai', { grades: [{ questionNumber: 2, earned: 0, feedback: '未答出核心内容。' }, { questionNumber: 3, earned: 10, feedback: '论证完整。' }] })
  assert.equal(graded.gradingStatus, 'complete')
  active = service.load('explain-ai').rounds[0]
  assert.deepEqual(Object.keys(active.explanationRequests), ['q2'], 'only the AI item graded wrong is queued; the correct AI item is not')
  assert.equal(active.explanationRequests.q2.source, 'wrong')
  let status = service.getStatus('explain-ai')
  assert.equal(status.rounds[0].explanationPendingCount, 1)
  assert.match(status.guidance, /第 2 题/)
  assert.match(status.guidance, /exam_add_explanations/)
  const stats = service.queryAnswers('explain-ai', { questionNumbers: [2, 3] }).items
  assert.equal(stats[0].explanationPending, true)
  assert.equal(stats[1].explanationPending, false)
  const autoText = '你只写了“重视兼爱”，没有说明兼爱非攻所属的墨家学派，也没有结合材料解释兼相爱、交相利与反对不义战争的关系。建议按“学派—主张—材料依据—现实意义”四步展开：先点明墨家，再说兼爱非攻，接着引用材料中的具体观点，最后谈对和平互利的启示。'
  const saved = service.addExplanations('explain-ai', { explanations: [{ questionNumber: 2, explanation: autoText }] })
  assert.equal(saved.saved[0].source, 'wrong')
  assert.deepEqual(saved.remainingRequestNumbers, [])
  assert.equal(service.getStatus('explain-ai').rounds[0].explanationPendingCount, 0)

  // Still wrong after a partial-credit revision: keep the targeted explanation and do not re-request it.
  service.gradeAnswers('explain-ai', { grades: [{ questionNumber: 2, earned: 4, feedback: '能答出学派，理由不足。' }] })
  active = service.load('explain-ai').rounds[0]
  assert.equal(active.result.items.q2.status, 'partial')
  assert.equal(active.explanations.q2.text, autoText)
  assert.deepEqual(active.explanationRequests, {})

  // Regraded to full credit: remove the automatic explanation that was only requested because it was wrong.
  service.gradeAnswers('explain-ai', { grades: [{ questionNumber: 2, earned: 10, feedback: '复核后认定表达等价，给满分。' }] })
  active = service.load('explain-ai').rounds[0]
  assert.equal(active.result.items.q2.status, 'correct')
  assert.equal(active.explanations.q2, undefined)
  assert.deepEqual(active.explanationRequests, {})
  assert.equal(service.publicState('explain-ai').active.explanations.q2, undefined)

  // Regraded wrong again: queue a fresh automatic request and allow a new explanation.
  service.gradeAnswers('explain-ai', { grades: [{ questionNumber: 2, earned: 0, feedback: '更正：没有命中关键学派。' }] })
  active = service.load('explain-ai').rounds[0]
  assert.equal(active.explanationRequests.q2.source, 'wrong')
  const freshText = '这次扣分的关键是没有指明墨家学派。即使提到兼爱，也要把主张放回墨家“兼相爱、交相利”的语境，并用材料中的反战观点作依据。建议答题时先写结论再解释理由。'
  service.addExplanations('explain-ai', { explanations: [{ questionNumber: 2, explanation: freshText }] })
  assert.equal(service.queryAnswers('explain-ai', { questionNumbers: [2] }).items[0].explanation, freshText)

  // User explicitly requests a correct AI item. Its manual explanation survives later regrading.
  agent.status = 'idle'
  const manual = service.requestExplanation('explain-ai', 'r1', 3)
  assert.equal(manual.requested, true)
  assert.equal(manual.woken, true)
  assert.equal(manual.wakeMode, 'start')
  assert.equal(service.publicState('explain-ai').active.explanationRequests.q3.source, 'manual')
  assert.equal(agent.events.at(-1).message.source.event, 'explanation-requested')
  assert.deepEqual(agent.events.at(-1).message.source.questionNumbers, [3])
  const manualText = '你的结论与材料对应得很好。可以进一步把“结论—依据—现实意义”分成三段，并在每段开头写主题句，使阅卷者更快找到得分点。这道题即使答对，也值得总结这种结构化的表达方式。'
  const manualSaved = service.addExplanations('explain-ai', { explanations: [{ questionNumber: 3, explanation: manualText }] })
  assert.equal(manualSaved.saved[0].source, 'manual')
  service.gradeAnswers('explain-ai', { grades: [{ questionNumber: 3, earned: 2, feedback: '复核后认定论证未结合材料，调整分数。' }] })
  active = service.load('explain-ai').rounds[0]
  assert.equal(active.result.items.q3.status, 'partial')
  assert.equal(active.explanations.q3.text, manualText, 'a user-requested explanation is not deleted by an automatic wrong/correct sync')
  assert.equal(active.explanations.q3.source, 'manual')
  assert.deepEqual(active.explanationRequests, {})
  status = service.getStatus('explain-ai')
  assert.equal(status.rounds[0].explanationCount, 2)
  assert.equal(status.rounds[0].explanationPendingCount, 0)
  assert.doesNotMatch(status.guidance, /exam_add_explanations/)
})
