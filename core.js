// SPDX-License-Identifier: LicenseRef-OIHS-1.3
// Copyright (c) 2026 HiBer2007. Licensed under the OIHS 1.3 Limited Open-Source License; see LICENSE and LICENSE.CN.

/**
 * dsh-exam — durable mock-exam state, validation, grading and wake-up delivery.
 *
 * The exam blueprint is data supplied for each exam (question types, counts,
 * labels, response modes, points and weight), not a fixed plugin constant.
 * This module deliberately depends on no Harness package, so tests and other
 * Hosts can drive the same service.
 */

import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** Answer-entry/grading modes the page and grader know how to handle. */
export const MODES = Object.freeze(['single', 'multiple', 'boolean', 'text'])

/** Maximum questions in one round and maximum sections in one blueprint. */
export const MAX_QUESTIONS = 500
export const MAX_SECTIONS = 30

/** Option keys supported by the answer normalizer. */
export const OPTION_KEYS = 'ABCDEFGH'

/** Built-in labels for common type keys; arbitrary keys use their blueprint label. */
export const DEFAULT_TYPE_LABELS = Object.freeze({
  single: '单选题',
  multiple: '多选题',
  judgment: '判断题',
  boolean: '判断题',
  true_false: '判断题',
  text: '填空题',
  fill: '填空题',
  fill_blank: '填空题',
})

/** Friendly aliases accepted when a blueprint omits `mode`. */
const MODE_ALIASES = new Map([
  ['single', 'single'], ['single-choice', 'single'], ['single_choice', 'single'],
  ['单选', 'single'], ['单选题', 'single'], ['单项选择', 'single'], ['单项选择题', 'single'],
  ['multiple', 'multiple'], ['multiple-choice', 'multiple'], ['multiple_choice', 'multiple'],
  ['多选', 'multiple'], ['多选题', 'multiple'], ['多项选择', 'multiple'], ['多项选择题', 'multiple'],
  ['judgment', 'boolean'], ['judgement', 'boolean'], ['judge', 'boolean'], ['boolean', 'boolean'],
  ['true_false', 'boolean'], ['true-false', 'boolean'], ['truefalse', 'boolean'], ['判断', 'boolean'], ['判断题', 'boolean'],
  ['text', 'text'], ['fill', 'text'], ['fill_blank', 'text'], ['fill-in-the-blank', 'text'],
  ['short_answer', 'text'], ['blank', 'text'], ['填空', 'text'], ['填空题', 'text'], ['简答', 'text'], ['简答题', 'text'],
])

/** The two intents a person can choose when submitting. */
export const SUBMIT_INTENTS = Object.freeze(['review', 'new_round'])

/** Maximum request body accepted by the browser routes. */
export const MAX_BODY_BYTES = 2 * 1024 * 1024

/** Maximum incoming prompt accepted by the browser prompt route. */
export const MAX_PROMPT_CHARS = 64000

/** Maximum bytes accepted for one uploaded question-bank file. */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024

/** Maximum files kept in one Session's upload directory. */
export const MAX_UPLOAD_FILES = 50

/** Maximum text answer length. */
export const MAX_TEXT_ANSWER_CHARS = 4000

/** Generic initial prompt: this plugin never hardcodes the exam's types or counts. */
export const DEFAULT_START_PROMPT =
  '请读取我提供的考试规则和题库，按当次规则使用 exam_generate 工具为我生成一套模考。' +
  '题型、各题型题量、题目顺序、分值和折算权重都以我提供的规则为准，并在调用时传入 blueprint。' +
  '题目必须来自题库、答案准确。生成后请告诉我在模考页面作答。'

/** Error carrying the HTTP status the browser route should use. */
export class ExamError extends Error {
  /**
   * @param message - actionable explanation.
   * @param status - HTTP status for the browser route.
   * @param code - stable machine-readable code.
   */
  constructor(message, status = 400, code = 'EXAM_BAD_REQUEST') {
    super(message)
    this.name = 'ExamError'
    this.status = status
    this.code = code
  }
}

/** @param value - any candidate. @returns whether it is a plain JSON-like object. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** @param value - any candidate. @returns a finite number, or undefined. */
function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** @param value - any number. @param digits - decimal places. @returns rounded number. */
function roundTo(value, digits = 2) {
  const factor = 10 ** digits
  return Math.round((value + Number.EPSILON) * factor) / factor
}

/** @param message - validation failure. @returns never. */
function reject(message) {
  throw new ExamError(message, 400, 'EXAM_INPUT_INVALID')
}

/** @param value - candidate type key. @returns whether it is safe to store as an object key. */
function isSafeTypeKey(value) {
  return typeof value === 'string'
    && /^[\p{L}\p{N}_-]{1,40}$/u.test(value)
    && !['__proto__', 'constructor', 'prototype'].includes(value)
}

/** @param value - candidate. @param where - error context. @returns normalized type key. */
function normalizeType(value, where = '题型') {
  if (typeof value !== 'string' || value.trim() === '') reject(`${where}缺少 type（题型标识）`)
  const type = value.trim()
  if (!isSafeTypeKey(type)) reject(`${where}的 type "${type}" 无效：需为 1–40 个字母、数字、下划线、连字符或汉字`)
  return type
}

/** @param value - candidate mode. @param where - error context. @returns mode, or undefined. */
function normalizeMode(value, where = '模式') {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string' || !MODES.includes(value.trim())) {
    reject(`${where}的 mode 必须是 ${MODES.join('、')} 之一`)
  }
  return value.trim()
}

/** @param type - type key. @returns inferred entry mode, or undefined. */
export function inferMode(type) {
  if (typeof type !== 'string') return undefined
  const key = type.trim()
  return MODE_ALIASES.get(key) ?? MODE_ALIASES.get(key.toLowerCase())
}

/** @param type - type key. @param mode - resolved mode. @returns display label. */
export function defaultLabelFor(type, mode) {
  return DEFAULT_TYPE_LABELS[type] ?? DEFAULT_TYPE_LABELS[String(type).toLowerCase()] ?? type ?? mode
}

/**
 * Parse a set of option letters from a string or string array.
 * @param raw - e.g. "AC", "A,C", or ["A", "C"].
 * @param optionCount - number of offered options.
 * @returns sorted canonical letters, or an empty string for an empty selection.
 */
export function normalizeLetters(raw, optionCount) {
  let letters = ''
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry !== 'string') return undefined
      letters += entry
    }
  } else if (typeof raw === 'string') {
    letters = raw
  } else if (raw === null || raw === undefined) {
    return ''
  } else {
    return undefined
  }
  const compact = letters.replace(/[\s,，、;；|/]+/gu, '').toUpperCase()
  if (compact === '') return ''
  const allowed = OPTION_KEYS.slice(0, optionCount)
  if (!/^[A-H]+$/.test(compact)) return undefined
  const unique = new Set(compact.split(''))
  for (const letter of unique) {
    if (!allowed.includes(letter)) return undefined
  }
  return [...unique].sort().join('')
}

/**
 * Normalize a true/false answer to "Y" or "N".
 * @param raw - boolean, Y/N, true/false, or Chinese equivalents.
 * @returns "Y", "N", or undefined when unsupported.
 */
export function normalizeJudgment(raw) {
  if (raw === true) return 'Y'
  if (raw === false) return 'N'
  if (typeof raw !== 'string') return undefined
  const value = raw.trim().toUpperCase().replace(/[。.!！\s]+/gu, '')
  if (['Y', 'YES', 'TRUE', 'T', '对', '正确'].includes(value)) return 'Y'
  if (['N', 'NO', 'FALSE', 'F', '错', '错误'].includes(value)) return 'N'
  return undefined
}

/** @param raw - text answer. @returns trimmed text, "" for blank, or undefined for invalid. */
export function normalizeTextAnswer(raw) {
  if (raw === null || raw === undefined) return ''
  if (typeof raw !== 'string') return undefined
  const text = raw.trim().replace(/\s+/gu, ' ')
  if (text === '') return ''
  if (text.length > MAX_TEXT_ANSWER_CHARS) return undefined
  return text
}

/** @param value - text. @returns comparison-normalized text for exact-match grading. */
export function comparableText(value) {
  return String(value).normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
}

/**
 * Resolve blueprint sections from the model-supplied `blueprint` argument.
 * @param raw - blueprint array.
 * @returns normalized sections.
 */
function normalizeBlueprint(raw) {
  if (!Array.isArray(raw) || raw.length === 0) reject('blueprint 必须是非空的题型分区数组')
  if (raw.length > MAX_SECTIONS) reject(`blueprint 最多包含 ${MAX_SECTIONS} 个题型分区`)
  const sections = []
  const seen = new Set()
  let total = 0
  for (let index = 0; index < raw.length; index += 1) {
    const entry = raw[index]
    const where = `blueprint 第 ${index + 1} 项`
    if (!isRecord(entry)) reject(`${where}必须是对象`)
    const type = normalizeType(entry.type, where)
    if (seen.has(type)) reject(`blueprint 中题型 "${type}" 出现了多次`)
    seen.add(type)
    const inferred = inferMode(type)
    const declared = normalizeMode(entry.mode, where)
    if (declared !== undefined && inferred !== undefined && declared !== inferred) {
      reject(`${where}的 mode "${declared}" 与题型 "${type}" 的默认模式 "${inferred}" 冲突`)
    }
    const mode = declared ?? inferred
    if (mode === undefined) {
      reject(`${where}的题型 "${type}" 无法推断作答模式，请提供 mode: ${MODES.join(' | ')}`)
    }
    if (!Number.isInteger(entry.count) || entry.count < 1 || entry.count > MAX_QUESTIONS) {
      reject(`${where}的 count 必须是 1–${MAX_QUESTIONS} 的整数`)
    }
    total += entry.count
    if (total > MAX_QUESTIONS) reject(`一份试卷最多 ${MAX_QUESTIONS} 题，blueprint 合计超过上限`)
    let label = defaultLabelFor(type, mode)
    if (entry.label !== undefined && entry.label !== null) {
      if (typeof entry.label !== 'string' || entry.label.trim() === '') reject(`${where}的 label 必须是非空字符串`)
      label = entry.label.trim()
      if (label.length > 80) reject(`${where}的 label 不能超过 80 个字符`)
    }
    const section = { type, label, mode, count: entry.count }
    if (entry.points !== undefined && entry.points !== null) {
      const points = finiteNumber(entry.points)
      if (points === undefined || points <= 0 || points > 100) reject(`${where}的 points 必须是 0–100 之间的正数`)
      section.points = roundTo(points, 2)
    }
    sections.push(section)
  }
  return sections
}

/**
 * When no blueprint is supplied, derive one from the submitted questions in
 * first-appearance order. This keeps the tool convenient for simple papers;
 * an explicit blueprint is still required to enforce a particular rule set.
 * @param rawQuestions - question arguments.
 * @returns derived sections.
 */
function deriveBlueprint(rawQuestions) {
  const sections = []
  const byType = new Map()
  for (let index = 0; index < rawQuestions.length; index += 1) {
    const raw = rawQuestions[index]
    const where = `第 ${index + 1} 题`
    if (!isRecord(raw)) continue // normalizeQuestion reports the shape error later
    const type = normalizeType(raw.type, where)
    const declared = normalizeMode(raw.mode, where)
    const inferred = inferMode(type)
    if (declared !== undefined && inferred !== undefined && declared !== inferred) {
      reject(`${where}的 mode "${declared}" 与题型 "${type}" 的默认模式 "${inferred}" 冲突`)
    }
    const mode = declared ?? inferred
    if (mode === undefined) {
      reject(`${where}的题型 "${type}" 无法推断作答模式；请在 blueprint 中声明该题型的 mode`)
    }
    let section = byType.get(type)
    if (section === undefined) {
      section = { type, label: defaultLabelFor(type, mode), mode, count: 0 }
      byType.set(type, section)
      sections.push(section)
    } else if (section.mode !== mode) {
      reject(`${where}的 mode "${mode}" 与同题型 "${type}" 之前使用的 "${section.mode}" 不一致`)
    }
    section.count += 1
  }
  return sections
}

/**
 * Validate one question against its resolved blueprint section.
 * @param raw - model-supplied question object.
 * @param index - zero-based position in the paper.
 * @param section - resolved section.
 * @returns canonical stored question.
 */
function normalizeQuestion(raw, index, section) {
  const number = index + 1
  const where = `第 ${number} 题`
  if (!isRecord(raw)) reject(`${where}必须是对象`)
  const type = section.type
  const mode = section.mode
  if (raw.mode !== undefined && raw.mode !== null) {
    const declared = normalizeMode(raw.mode, where)
    if (declared !== mode) reject(`${where}的 mode "${declared}" 与蓝图对题型 "${type}" 规定的 "${mode}" 不一致`)
  }
  const stem = typeof raw.stem === 'string' ? raw.stem.trim() : ''
  if (stem === '') reject(`${where}缺少题干 stem`)
  if (stem.length > 8000) reject(`${where}题干过长`)

  let options = []
  if (mode === 'single' || mode === 'multiple') {
    if (!Array.isArray(raw.options)) reject(`${where}（${section.label}）必须提供 options 数组`)
    if (raw.options.length < 2 || raw.options.length > OPTION_KEYS.length) {
      reject(`${where}的选项数量必须在 2–${OPTION_KEYS.length} 之间`)
    }
    options = raw.options.map((entry, optionIndex) => {
      const text = typeof entry === 'string' ? entry.trim() : ''
      if (text === '') reject(`${where}的选项 ${OPTION_KEYS[optionIndex]} 必须是非空字符串`)
      if (text.length > 4000) reject(`${where}的选项 ${OPTION_KEYS[optionIndex]} 过长`)
      return text
    })
  } else if (Array.isArray(raw.options) ? raw.options.length > 0 : (raw.options !== undefined && raw.options !== null)) {
    reject(`${where}的题型 "${type}" 使用 ${mode} 模式，不提供 options`)
  }

  let answer
  if (mode === 'boolean') {
    answer = normalizeJudgment(raw.answer)
    if (answer === undefined) reject(`${where}的判断题答案必须是 Y 或 N（也接受 true/false、对/错）`)
  } else if (mode === 'text') {
    const text = normalizeTextAnswer(raw.answer)
    if (text === undefined || text === '') reject(`${where}的填空题/文本题答案必须是非空字符串（不超过 ${MAX_TEXT_ANSWER_CHARS} 字符）`)
    answer = text
  } else {
    const letters = normalizeLetters(raw.answer, options.length)
    if (letters === undefined || letters === '') {
      reject(`${where}的答案必须是 ${OPTION_KEYS.slice(0, options.length).split('').join('、')} 中的一个或多个字母`)
    }
    if (mode === 'single' && letters.length !== 1) reject(`${where}是单选题，答案必须恰好是一个字母`)
    if (mode === 'multiple' && letters.length < 2) {
      reject(`${where}是多选题，答案至少包含两个选项字母；若只有一项正确请改为 single 模式`)
    }
    answer = letters
  }

  let points = section.points ?? 1
  if (raw.points !== undefined && raw.points !== null) {
    const candidate = finiteNumber(raw.points)
    if (candidate === undefined || candidate <= 0 || candidate > 100) {
      reject(`${where}的 points 必须是 0–100 之间的正数`)
    }
    points = roundTo(candidate, 2)
  }

  const question = {
    id: `q${number}`,
    number,
    type,
    mode,
    label: section.label,
    stem,
    options,
    answer,
    points,
  }
  if (typeof raw.sourceId === 'string' && raw.sourceId.trim() !== '') {
    question.sourceId = raw.sourceId.trim().slice(0, 80)
  } else if (typeof raw.sourceId === 'number' && Number.isFinite(raw.sourceId)) {
    question.sourceId = String(raw.sourceId)
  }
  return question
}

/**
 * Validate a model-generated paper against its own rule/blueprint. No question
 * type, count, total, fixed point value or weight is hardcoded by the plugin.
 * @param input - arguments to `exam_generate`.
 * @returns canonical paper { title, weightPercent, blueprint, questions, rawMax, weightedMax }.
 */
export function normalizePaper(input) {
  if (!isRecord(input)) reject('exam_generate 的参数必须是对象')
  if (!Array.isArray(input.questions)) reject('questions 必须是题目数组')
  const rawQuestions = input.questions
  if (rawQuestions.length < 1 || rawQuestions.length > MAX_QUESTIONS) {
    reject(`questions 必须包含 1–${MAX_QUESTIONS} 道题，当前为 ${rawQuestions.length} 道`)
  }
  const explicit = input.blueprint !== undefined && input.blueprint !== null
  const blueprint = explicit ? normalizeBlueprint(input.blueprint) : deriveBlueprint(rawQuestions)
  const expectedTotal = blueprint.reduce((sum, section) => sum + section.count, 0)
  if (expectedTotal !== rawQuestions.length) {
    reject(`题型蓝图合计 ${expectedTotal} 题，但 questions 提交了 ${rawQuestions.length} 题`)
  }

  let weightPercent = 50
  if (input.weightPercent !== undefined && input.weightPercent !== null) {
    const candidate = finiteNumber(input.weightPercent)
    if (candidate === undefined || candidate < 1 || candidate > 100) {
      reject('weightPercent 必须是 1–100 之间的数字（50 表示乘以 50%，不要传 0.5）')
    }
    weightPercent = roundTo(candidate, 4)
  }
  let title = '模拟考试'
  if (input.title !== undefined && input.title !== null) {
    if (typeof input.title !== 'string') reject('title 必须是字符串')
    if (input.title.trim() !== '') title = input.title.trim()
    if (title.length > 120) reject('title 不能超过 120 个字符')
  }

  const byType = new Map(blueprint.map((section) => [section.type, section]))
  const actual = Object.fromEntries(blueprint.map((section) => [section.type, 0]))
  const questions = rawQuestions.map((raw, index) => {
    const where = `第 ${index + 1} 题`
    if (!isRecord(raw)) reject(`${where}必须是对象`)
    const type = normalizeType(raw.type, where)
    const section = byType.get(type)
    if (section === undefined) reject(`${where}的题型 "${type}" 未在 blueprint 中声明`)
    actual[type] += 1
    return normalizeQuestion(raw, index, section)
  })
  const mismatches = blueprint.filter((section) => actual[section.type] !== section.count)
  if (mismatches.length > 0) {
    const rules = blueprint.map((section) => `${section.count} ${section.type}`).join('、')
    const got = blueprint.map((section) => `${actual[section.type]} ${section.type}`).join('、')
    reject(`题型分布不符合蓝图：要求 ${rules}；实际为 ${got}`)
  }

  const rawMax = roundTo(questions.reduce((sum, question) => sum + question.points, 0), 2)
  return {
    title,
    weightPercent,
    blueprint: blueprint.map((section) => ({ ...section })),
    questions,
    rawMax,
    weightedMax: roundTo(rawMax * weightPercent / 100, 2),
  }
}

/**
 * Resolve the blueprint of a stored round, including legacy round files that
 * predate persisted blueprints, without mutating the round.
 * @param round - stored round.
 * @returns blueprint sections.
 */
export function blueprintForRound(round) {
  if (Array.isArray(round.blueprint) && round.blueprint.length > 0) {
    return round.blueprint.map((section) => ({ ...section }))
  }
  const sections = []
  const byType = new Map()
  for (const question of round.questions ?? []) {
    const type = typeof question.type === 'string' && question.type !== '' ? question.type : 'single'
    const mode = question.mode ?? inferMode(type) ?? 'single'
    let section = byType.get(type)
    if (section === undefined) {
      section = { type, label: question.label ?? defaultLabelFor(type, mode), mode, count: 0 }
      byType.set(type, section)
      sections.push(section)
    }
    section.count += 1
  }
  return sections
}

/** @param question - stored question. @returns its response/grading mode. */
function modeOf(question) {
  return question.mode ?? inferMode(question.type) ?? 'single'
}

/** @param round - stored round. @returns whether it accepts answers. */
function assertOpen(round) {
  if (round.status !== 'ready') {
    throw new ExamError(
      `第 ${round.number} 轮已经交卷，答卷已锁定，不能再修改或重复交卷`,
      409,
      'EXAM_ALREADY_SUBMITTED',
    )
  }
}

/**
 * Normalize one answer value against a stored question and its mode.
 * @param question - stored question.
 * @param raw - selected letters, boolean, text, or canonical string.
 * @returns canonical answer string, or "" for blank.
 */
export function normalizeAnswerValue(question, raw) {
  const mode = modeOf(question)
  if (mode === 'boolean') {
    if (raw === null || raw === undefined || raw === '') return ''
    const answer = normalizeJudgment(raw)
    if (answer === undefined) reject(`第 ${question.number} 题是判断题，答案只能是 Y 或 N`)
    return answer
  }
  if (mode === 'text') {
    const answer = normalizeTextAnswer(raw)
    if (answer === undefined) reject(`第 ${question.number} 题的文本答案必须是不超过 ${MAX_TEXT_ANSWER_CHARS} 字符的字符串`)
    return answer
  }
  const answer = normalizeLetters(raw, question.options.length)
  if (answer === undefined) reject(`第 ${question.number} 题包含无效的选项字母`)
  if (mode === 'single' && answer.length > 1) reject(`第 ${question.number} 题是单选题，只能选择一个选项`)
  return answer
}

/**
 * Validate an incoming answer map and return the selected entries.
 * Empty selections remove an existing saved draft on replacement.
 * @param round - stored round.
 * @param incoming - map of qid to selected answer.
 * @returns canonical non-empty answers.
 */
export function normalizeAnswerMap(round, incoming) {
  if (!isRecord(incoming)) reject('answers 必须是“题目 id → 所选答案”的对象')
  const byId = new Map(round.questions.map((question) => [question.id, question]))
  const selected = {}
  for (const [qid, raw] of Object.entries(incoming)) {
    const question = byId.get(qid)
    if (question === undefined) reject(`answers 包含不存在的题目 id：${qid}`)
    const value = normalizeAnswerValue(question, raw)
    if (value !== '') selected[qid] = value
  }
  return selected
}

/**
 * Grade one round using all-or-nothing scoring per question. Single, multiple
 * and true/false compare canonical letters; text compares normalized trimmed
 * text (Unicode NFKC, collapsed whitespace, case-insensitive).
 * @param round - stored round.
 * @returns canonical result summary.
 */
export function gradeRound(round) {
  let rawScore = 0
  let correctCount = 0
  let incorrectCount = 0
  let blankCount = 0
  const byType = {}
  const items = {}
  const blueprint = blueprintForRound(round)
  for (const section of blueprint) {
    byType[section.type] = { total: 0, answered: 0, correct: 0, incorrect: 0, blank: 0, earned: 0, max: 0 }
  }
  const answeredQuestions = []
  for (const question of round.questions) {
    const type = question.type ?? 'single'
    if (byType[type] === undefined) {
      byType[type] = { total: 0, answered: 0, correct: 0, incorrect: 0, blank: 0, earned: 0, max: 0 }
    }
    const bucket = byType[type]
    const mode = modeOf(question)
    const userAnswer = round.answers[question.id] ?? ''
    const isAnswered = userAnswer !== ''
    const isCorrect = isAnswered && (mode === 'text'
      ? comparableText(userAnswer) === comparableText(question.answer)
      : userAnswer === question.answer)
    const status = !isAnswered ? 'blank' : isCorrect ? 'correct' : 'incorrect'
    items[question.id] = {
      status,
      mode,
      userAnswer,
      correctAnswer: question.answer,
      earned: isCorrect ? question.points : 0,
      points: question.points,
    }
    bucket.total += 1
    bucket.max = roundTo(bucket.max + question.points, 2)
    if (isAnswered) {
      bucket.answered += 1
      answeredQuestions.push(question.number)
    }
    if (isCorrect) {
      bucket.correct += 1
      bucket.earned = roundTo(bucket.earned + question.points, 2)
      rawScore = roundTo(rawScore + question.points, 2)
      correctCount += 1
    } else if (isAnswered) {
      bucket.incorrect += 1
      incorrectCount += 1
    } else {
      bucket.blank += 1
      blankCount += 1
    }
  }
  const weightPercent = round.weightPercent ?? 50
  const rawMax = round.rawMax ?? roundTo(round.questions.reduce((sum, question) => sum + question.points, 0), 2)
  return {
    rawScore,
    rawMax,
    weightedScore: roundTo(rawScore * weightPercent / 100, 2),
    weightedMax: round.weightedMax ?? roundTo(rawMax * weightPercent / 100, 2),
    weightPercent,
    correctCount,
    incorrectCount,
    blankCount,
    answeredCount: round.questions.length - blankCount,
    total: round.questions.length,
    accuracyPercent: rawMax > 0 ? roundTo(rawScore / rawMax * 100, 1) : 0,
    byType,
    items,
    answeredQuestions,
  }
}

/**
 * Produce the browser-safe view of one round. Correct answers and grading
 * details never reach the browser while the paper is still answerable.
 * @param round - stored round.
 * @returns public round view.
 */
export function publicRound(round) {
  const submitted = round.status === 'submitted'
  const blueprint = blueprintForRound(round)
  const questions = round.questions.map((question) => {
    const mode = modeOf(question)
    const view = {
      id: question.id,
      number: question.number,
      type: question.type,
      mode,
      label: question.label ?? defaultLabelFor(question.type, mode),
      stem: question.stem,
      options: question.options.map((text, index) => ({ key: OPTION_KEYS[index], text })),
      points: question.points,
    }
    if (typeof question.sourceId === 'string') view.sourceId = question.sourceId
    if (submitted) view.correctAnswer = question.answer
    return view
  })
  const view = {
    id: round.id,
    number: round.number,
    title: round.title,
    status: round.status,
    createdAt: round.createdAt,
    submittedAt: submitted ? round.submittedAt : null,
    weightPercent: round.weightPercent,
    rawMax: round.rawMax,
    weightedMax: round.weightedMax,
    scoring: 'all-or-nothing',
    blueprint,
    questions,
    answers: { ...round.answers },
    result: submitted ? round.result : null,
    notified: submitted && round.notified === true,
  }
  if (submitted) view.intent = round.intent
  return view
}

/** @param blueprint - sections. @returns "50 道单选题、30 道多选题…" */
function describeBlueprint(blueprint) {
  return blueprint.map((section) => `${section.count} 道${section.label}`).join('、')
}

/**
 * Build the injected context that announces the end of the round.
 * @param round - submitted round.
 * @param result - graded result.
 * @returns text for agent.inject().
 */
export function buildSubmissionNotice(round, result) {
  const mode = round.intent === 'new_round' ? '交卷后开启新一轮' : '交卷后讲评本轮'
  return [
    '[dsh-exam · 交卷结束通知]',
    `本轮模考（第 ${round.number} 轮，roundId=${round.id}，标题：${round.title}）已经结束并交卷。`,
    `状态：已交卷，答卷已锁定，不能再修改答案。用户交卷后的意图：${mode}。`,
    `题型结构：${describeBlueprint(blueprintForRound(round))}。`,
    `作答统计：共 ${result.total} 题，已答 ${result.answeredCount} 题，未答 ${result.blankCount} 题；` +
      `答对 ${result.correctCount} 题，答错 ${result.incorrectCount} 题，未答 ${result.blankCount} 题。`,
    `分数：原始分 ${result.rawScore}/${result.rawMax}，按 ${result.weightPercent}% 折算后的最终成绩为 ` +
      `${result.weightedScore}/${result.weightedMax}。`,
    '请调用 exam_query_answers 工具读取用户答案明细（交卷后才会返回正确答案与逐题判定）。' +
      '已提交轮次会保留在历史中，不能被覆盖；如需开启新一轮，请调用 exam_generate 并按当次规则传入 blueprint。',
  ].join('\n')
}

/**
 * Build the steering message that wakes the agent and states the next intent.
 * @param round - submitted round.
 * @param result - graded result.
 * @returns text for agent.steer().
 */
export function buildWakePrompt(round, result) {
  if (round.intent === 'new_round') {
    return [
      `【dsh-exam 已交卷 · 请开启新一轮】第 ${round.number} 轮已提交（最终成绩 ` +
        `${result.weightedScore}/${result.weightedMax}），结束上下文已经注入。`,
      '请继续工作：先调用 exam_query_answers 核对本轮用户答案，然后立即调用 exam_generate 生成并发布新一轮模考。',
      `上一轮结构为：${describeBlueprint(blueprintForRound(round))}，共 ${round.questions.length} 题，原始满分 ${round.rawMax}，权重 ${round.weightPercent}%。` +
        '新一轮沿用该结构，除非用户提出了新的规则；调用 exam_generate 时请传入新的 blueprint。' +
        '题目必须来自题库且避免与刚提交的这一轮重复。不要修改已提交轮次；生成成功后等待用户作答。',
    ].join('\n')
  }
  return [
    `【dsh-exam 已交卷 · 请继续讲评】第 ${round.number} 轮已提交（最终成绩 ` +
      `${result.weightedScore}/${result.weightedMax}），结束上下文已经注入。`,
    '请继续当前工作：调用 exam_query_answers 查询本轮用户答案，根据得分、错题和未答题进行简明讲评并给出复习建议。',
    '不要修改已提交的答卷。若用户随后明确要求开始新一轮，再按当次规则调用 exam_generate 生成新的轮次。',
  ].join('\n')
}

/**
 * Prompt asking AI to generate another round, reusing the previous
 * blueprint unless the user has supplied new rules.
 * @param round - previous submitted round, if available.
 * @returns ordinary user-role prompt.
 */
export function buildNewRoundPrompt(round) {
  if (round === undefined || round === null) {
    return '请开始新一轮模考：读取题库并按当次考试规则调用 exam_generate 发布新试卷，在 blueprint 中写明题型、题量、分值与权重；生成后等待我作答，不要提前公布答案。'
  }
  const blueprint = blueprintForRound(round)
  return (
    '请开始新一轮模考：沿用上一轮的考试规则与权重，使用 exam_generate 工具重新生成一套试卷。' +
    `上一轮结构：${describeBlueprint(blueprint)}，共 ${round.questions.length} 题，原始满分 ${round.rawMax}，最终成绩按原始分的 ${round.weightPercent}% 折算（折后满分 ${round.weightedMax}）。` +
    '请把相同结构的 blueprint 传给 exam_generate；如果我随后给出了不同规则，以新规则为准。题目必须来自题库，避免与已提交轮次重复；生成后等待我作答，不要提前公布答案。'
  )
}

/** @param value - arbitrary thrown value. @returns readable text. */
export function errorText(value) {
  return value instanceof Error ? value.message : String(value)
}

/**
 * Make an uploaded file name safe on Windows while keeping its readable stem
 * and extension (including Chinese names).
 * @param raw - client-supplied file name.
 * @returns safe basename without directories or reserved-device names.
 */
export function sanitizeUploadName(raw) {
  const leaf = String(raw ?? '').normalize('NFC').split(/[\\/]/).pop() ?? ''
  let name = leaf
    .replace(/[\u0000-\u001f<>:"|?*]/gu, '_')
    .replace(/[. ]+$/gu, '')
    .trim()
  if (name === '' || name === '.' || name === '..') name = 'upload.bin'
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/iu.test(name)) name = '_' + name
  if (name.length > 150) {
    const ext = path.extname(name)
    const safeExt = ext.length <= 20 ? ext : ''
    name = name.slice(0, 150 - safeExt.length) + safeExt
  }
  return name
}

/**
 * Service behind the Host routes and the three model-facing tools.
 */
export class ExamService {
  /**
   * @param ctx - Cordis Host context or a compatible test double.
   * @param config - optional `{ dataDir?: string }`.
   */
  constructor(ctx, config = {}) {
    this.ctx = ctx
    this.config = isRecord(config) ? config : {}
    const root = typeof this.config.dataDir === 'string' && this.config.dataDir.trim() !== ''
      ? path.resolve(this.config.dataDir)
      : path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'exam-data')
    this.dataDir = root
    this.uploadsRoot = typeof this.config.uploadDir === 'string' && this.config.uploadDir.trim() !== ''
      ? path.resolve(this.config.uploadDir)
      : path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'exam-uploads')
    this.maxUploadBytes = finiteNumber(this.config.maxUploadBytes) !== undefined && this.config.maxUploadBytes > 0
      ? Math.min(this.config.maxUploadBytes, 512 * 1024 * 1024)
      : MAX_UPLOAD_BYTES
    /** @type {Map<string, any>} */
    this.states = new Map()
  }

  /** @param sessionId - owning Session id. @returns absolute state file path. */
  fileFor(sessionId) {
    const digest = createHash('sha256').update(sessionId).digest('hex').slice(0, 40)
    return path.join(this.dataDir, `session-${digest}.json`)
  }

  /** @param sessionId - owning Session id. @returns its private upload directory. */
  uploadsDirFor(sessionId) {
    const digest = createHash('sha256').update(sessionId).digest('hex').slice(0, 40)
    return path.join(this.uploadsRoot, digest)
  }

  /**
   * List saved uploads for one Session without exposing the root directory path.
   * @param sessionId - validated owning Session id.
   * @returns upload descriptors.
   */
  listUploads(sessionId) {
    this.requireSessionId(sessionId)
    const dir = this.uploadsDirFor(sessionId)
    let entries = []
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch (error) {
      if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return { files: [], maxBytes: this.maxUploadBytes }
      throw new ExamError(`读取上传题库失败：${errorText(error)}`, 500, 'EXAM_UPLOAD_LIST')
    }
    const files = []
    for (const entry of entries) {
      if (!entry.isFile()) continue
      const info = fs.statSync(path.join(dir, entry.name))
      files.push({ name: entry.name, storedName: entry.name, path: path.join(dir, entry.name), size: info.size, uploadedAt: info.mtime.toISOString() })
    }
    files.sort((left, right) => left.uploadedAt.localeCompare(right.uploadedAt) || left.name.localeCompare(right.name))
    return { files, maxBytes: this.maxUploadBytes }
  }

  /**
   * Store one uploaded question-bank file under the Session's upload directory.
   * Existing files are never overwritten; a numeric suffix is added instead.
   * @param sessionId - validated owning Session id.
   * @param rawName - original client file name.
   * @param buffer - raw bytes.
   * @returns stored upload descriptor.
   */
  saveUpload(sessionId, rawName, buffer) {
    this.requireSessionId(sessionId)
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new ExamError('上传的文件为空', 400, 'EXAM_UPLOAD_EMPTY')
    }
    if (buffer.length > this.maxUploadBytes) {
      throw new ExamError(`单个文件不能超过 ${Math.round(this.maxUploadBytes / 1024 / 1024)} MiB`, 413, 'EXAM_UPLOAD_TOO_LARGE')
    }
    const dir = this.uploadsDirFor(sessionId)
    fs.mkdirSync(dir, { recursive: true })
    if (fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile()).length >= MAX_UPLOAD_FILES) {
      throw new ExamError(`每个会话最多保留 ${MAX_UPLOAD_FILES} 个上传文件，请先移除不用的题库`, 409, 'EXAM_UPLOAD_LIMIT')
    }
    const original = String(rawName ?? '').trim() || 'upload.bin'
    const safe = sanitizeUploadName(original)
    const ext = path.extname(safe)
    const stem = safe.slice(0, safe.length - ext.length)
    let storedName = safe
    let target = path.join(dir, storedName)
    let serial = 2
    while (fs.existsSync(target)) {
      storedName = `${stem}-${serial}${ext}`
      target = path.join(dir, storedName)
      serial += 1
    }
    const temporary = `${target}.${process.pid}.${randomUUID()}.upload`
    try {
      fs.writeFileSync(temporary, buffer)
      fs.renameSync(temporary, target)
    } catch (error) {
      try { fs.rmSync(temporary, { force: true }) } catch { /* best-effort cleanup */ }
      throw new ExamError(`保存上传题库失败：${errorText(error)}`, 500, 'EXAM_UPLOAD_WRITE')
    }
    const info = fs.statSync(target)
    return { name: original, storedName, path: target, size: info.size, uploadedAt: info.mtime.toISOString() }
  }

  /**
   * Remove one stored upload from a Session's own directory only.
   * @param sessionId - validated owning Session id.
   * @param storedName - exact basename returned by saveUpload/listUploads.
   * @returns whether a file was removed.
   */
  removeUpload(sessionId, storedName) {
    this.requireSessionId(sessionId)
    if (typeof storedName !== 'string' || storedName === '' || path.basename(storedName) !== storedName) {
      throw new ExamError('无效的上传文件名', 400, 'EXAM_UPLOAD_NAME')
    }
    const dir = path.resolve(this.uploadsDirFor(sessionId))
    const target = path.resolve(dir, storedName)
    if (path.dirname(target) !== dir || !fs.existsSync(target)) return false
    fs.rmSync(target, { force: true })
    return true
  }

  /** @param sessionId - owning Session id. @returns fresh empty state. */
  emptyState(sessionId) {
    return { version: 1, sessionId, rounds: [] }
  }

  /**
   * Load state from memory or disk; malformed data fails closed instead of
   * silently overwriting a saved answer sheet.
   * @param sessionId - owning Session id.
   * @returns mutable state owned by this process.
   */
  load(sessionId) {
    const cached = this.states.get(sessionId)
    if (cached !== undefined) return cached
    let state
    try {
      const raw = fs.readFileSync(this.fileFor(sessionId), 'utf8')
      state = JSON.parse(raw)
    } catch (error) {
      if (error !== null && typeof error === 'object' && error.code === 'ENOENT') {
        state = this.emptyState(sessionId)
        this.states.set(sessionId, state)
        return state
      }
      throw new ExamError(`读取模考存档失败：${errorText(error)}`, 500, 'EXAM_STORE_READ')
    }
    if (!isRecord(state) || state.version !== 1 || state.sessionId !== sessionId || !Array.isArray(state.rounds)) {
      throw new ExamError('模考存档格式无效或不属于此会话，已拒绝覆盖', 500, 'EXAM_STORE_INVALID')
    }
    this.states.set(sessionId, state)
    return state
  }

  /**
   * Atomically write the state file and update the process cache.
   * @param sessionId - owning Session id.
   * @param state - complete state object.
   */
  persist(sessionId, state) {
    fs.mkdirSync(this.dataDir, { recursive: true })
    const target = this.fileFor(sessionId)
    const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
    try {
      fs.writeFileSync(temporary, JSON.stringify(state, null, 2), 'utf8')
      fs.renameSync(temporary, target)
    } catch (error) {
      try { fs.rmSync(temporary, { force: true }) } catch { /* best-effort cleanup */ }
      throw new ExamError(`写入模考存档失败：${errorText(error)}`, 500, 'EXAM_STORE_WRITE')
    }
    this.states.set(sessionId, state)
  }

  /** @param state - session state. @returns active (latest) round, or undefined. */
  activeRound(state) {
    const id = state.activeRoundId ?? state.rounds[state.rounds.length - 1]?.id
    return state.rounds.find((round) => round.id === id)
  }

  /** @param sessionId - validated session id. @returns session state. */
  requireSessionId(sessionId) {
    if (typeof sessionId !== 'string' || sessionId.trim() === '' || sessionId.length > 240) {
      throw new ExamError('需要有效的 sessionId', 400, 'EXAM_SESSION_REQUIRED')
    }
    return sessionId
  }

  /**
   * Browser-safe snapshot of a session's current round.
   * @param sessionId - owning Session id.
   * @returns public exam state.
   */
  publicState(sessionId) {
    this.requireSessionId(sessionId)
    const state = this.load(sessionId)
    const active = this.activeRound(state)
    return {
      sessionId,
      activeRoundId: active?.id ?? null,
      roundCount: state.rounds.length,
      active: active === undefined ? null : publicRound(active),
    }
  }

  /**
   * `exam_generate`: install a freshly model-generated paper as a new round.
   * Its blueprint is validated against the model's own questions; no fixed
   * type list or 50/30/20 distribution is assumed. A ready round is never
   * replaced.
   * @param sessionId - calling Agent's Session id.
   * @param input - paper arguments from the model.
   * @returns concise tool result.
   */
  generate(sessionId, input) {
    this.requireSessionId(sessionId)
    const state = this.load(sessionId)
    const active = this.activeRound(state)
    if (active !== undefined && active.status === 'ready') {
      throw new ExamError(
        `第 ${active.number} 轮试卷已经生成且尚未交卷，不能覆盖或重复生成。请等待用户作答并交卷后再开启新一轮。`,
        409,
        'EXAM_ROUND_ACTIVE',
      )
    }
    const paper = normalizePaper(input)
    const number = state.rounds.length + 1
    const now = new Date().toISOString()
    const round = {
      id: `r${number}`,
      number,
      title: paper.title,
      status: 'ready',
      createdAt: now,
      weightPercent: paper.weightPercent,
      rawMax: paper.rawMax,
      weightedMax: paper.weightedMax,
      blueprint: paper.blueprint,
      questions: paper.questions,
      answers: {},
      submittedAt: null,
      notified: false,
      intent: null,
      result: null,
    }
    state.rounds.push(round)
    state.activeRoundId = round.id
    this.persist(sessionId, state)
    const counts = Object.fromEntries(paper.blueprint.map((section) => [section.type, section.count]))
    return {
      ok: true,
      roundId: round.id,
      roundNumber: round.number,
      status: round.status,
      title: round.title,
      questionCount: round.questions.length,
      blueprint: paper.blueprint,
      counts,
      rawMax: round.rawMax,
      weightPercent: round.weightPercent,
      weightedMax: round.weightedMax,
      message:
        `第 ${round.number} 轮试卷已生成并发布到模考页面：共 ${round.questions.length} 题（${describeBlueprint(paper.blueprint)}），` +
        `原始满分 ${round.rawMax}，按 ${round.weightPercent}% 折算后满分 ${round.weightedMax}。` +
        '请等待用户在模考页面作答并交卷；你现在无法代替用户保存或提交答案。',
    }
  }

  /**
   * `exam_get_status`: bounded overview of rounds in one Session.
   * @param sessionId - calling Agent's Session id.
   * @returns round summaries and guidance.
   */
  getStatus(sessionId) {
    this.requireSessionId(sessionId)
    const state = this.load(sessionId)
    const active = this.activeRound(state)
    const rounds = state.rounds.map((round) => {
      const row = {
        roundId: round.id,
        roundNumber: round.number,
        status: round.status,
        title: round.title,
        questionCount: round.questions.length,
        blueprint: blueprintForRound(round),
        rawMax: round.rawMax,
        weightPercent: round.weightPercent,
        weightedMax: round.weightedMax,
        createdAt: round.createdAt,
        answeredCount: Object.keys(round.answers).length,
        notified: round.notified === true,
      }
      if (round.status === 'submitted') {
        row.submittedAt = round.submittedAt
        row.rawScore = round.result.rawScore
        row.weightedScore = round.result.weightedScore
        row.intent = round.intent
      }
      return row
    })
    let guidance
    if (active === undefined) {
      guidance = '尚未生成任何试卷。请读取当次规则与题库后调用 exam_generate 生成第 1 轮，并传入符合规则的 blueprint。'
    } else if (active.status === 'ready') {
      guidance = `第 ${active.number} 轮正在等待用户作答，不能重复生成；交卷后会自动通知你。`
    } else if (active.intent === 'new_round') {
      guidance = `第 ${active.number} 轮已交卷，用户希望开启新一轮；请按当次规则调用 exam_generate，历史轮次会保留。`
    } else {
      guidance = `第 ${active.number} 轮已交卷，可调用 exam_query_answers 查看答案并讲评；用户要求新一轮时再调用 exam_generate。`
    }
    return {
      sessionId,
      activeRoundId: active?.id ?? '',
      roundCount: rounds.length,
      rounds,
      guidance,
    }
  }

  /**
   * Save a draft selection from the authenticated exam page.
   * @param sessionId - owning Session id.
   * @param roundId - round shown on the page.
   * @param incoming - complete selection map from the page.
   * @returns `{exam}` after persistence.
   */
  recordAnswers(sessionId, roundId, incoming) {
    this.requireSessionId(sessionId)
    const state = this.load(sessionId)
    const active = this.activeRound(state)
    if (active === undefined) throw new ExamError('尚未生成试卷，无法保存答案', 404, 'EXAM_NO_ROUND')
    if (roundId !== active.id) {
      throw new ExamError(`试卷已更新，当前轮次为 ${active.id}，请刷新页面`, 409, 'EXAM_ROUND_CHANGED')
    }
    assertOpen(active)
    const selected = normalizeAnswerMap(active, incoming)
    active.answers = selected
    this.persist(sessionId, state)
    return { exam: this.publicState(sessionId) }
  }

  /**
   * Submit one round, grade it, persist it, then inject the end notice and
   * wake the live Agent. Submitting again is idempotent and never re-wakes.
   * @param sessionId - owning Session id.
   * @param roundId - round being submitted.
   * @param incoming - final answer map from the page, optional.
   * @param intent - "review" or "new_round".
   * @returns `{exam, duplicate, woken, wakeMode}`.
   */
  async submit(sessionId, roundId, incoming, intent) {
    this.requireSessionId(sessionId)
    const desiredIntent = intent === undefined || intent === null ? 'review' : intent
    if (!SUBMIT_INTENTS.includes(desiredIntent)) {
      throw new ExamError('intent 只能是 review（交卷讲评）或 new_round（交卷并开启新一轮）', 400, 'EXAM_INTENT_INVALID')
    }
    const state = this.load(sessionId)
    const active = this.activeRound(state)
    if (active === undefined) throw new ExamError('尚未生成试卷，无法交卷', 404, 'EXAM_NO_ROUND')
    if (typeof roundId !== 'string' || roundId.trim() === '') {
      throw new ExamError('需要 roundId', 400, 'EXAM_ROUND_REQUIRED')
    }
    const round = state.rounds.find((entry) => entry.id === roundId)
    if (round === undefined) throw new ExamError(`找不到轮次 ${roundId}`, 404, 'EXAM_ROUND_NOT_FOUND')
    if (round.status === 'submitted') {
      let woken = false
      let wakeMode = 'already-notified'
      if (round.notified !== true) {
        const wake = this.wakeRound(sessionId, round.id)
        woken = wake.woken
        wakeMode = wake.wakeMode
      }
      return { exam: this.publicState(sessionId), duplicate: true, woken, wakeMode }
    }
    if (round.id !== active.id) throw new ExamError('只能提交当前进行中的试卷', 409, 'EXAM_ROUND_CHANGED')
    if (incoming !== undefined && incoming !== null) {
      round.answers = normalizeAnswerMap(round, incoming)
    }
    round.status = 'submitted'
    round.submittedAt = new Date().toISOString()
    round.intent = desiredIntent
    round.notified = false
    round.result = gradeRound(round)
    this.persist(sessionId, state)
    const wake = this.wakeRound(sessionId, round.id)
    return {
      exam: this.publicState(sessionId),
      duplicate: false,
      woken: wake.woken,
      wakeMode: wake.wakeMode,
    }
  }

  /**
   * Deliver the end notice and wake-up prompt to a live Agent if present.
   * @param sessionId - owning Session id.
   * @param roundId - submitted round.
   * @returns dispatch result.
   */
  wakeRound(sessionId, roundId) {
    const state = this.load(sessionId)
    const round = state.rounds.find((entry) => entry.id === roundId)
    if (round === undefined || round.status !== 'submitted') return { woken: false, wakeMode: 'not-submitted' }
    if (round.notified === true) return { woken: false, wakeMode: 'already-notified' }
    const agent = this.liveAgent(sessionId)
    if (agent === undefined) return { woken: false, wakeMode: 'deferred' }
    const wasRunning = agent.status === 'running'
    try {
      agent.inject({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text: buildSubmissionNotice(round, round.result) }],
        source: { kind: 'dsh-exam', event: 'round-submitted', roundId: round.id },
      })
      agent.steer({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text: buildWakePrompt(round, round.result) }],
        source: { kind: 'dsh-exam', event: 'wake-after-submit', roundId: round.id, intent: round.intent },
      })
    } catch (error) {
      this.ctx?.logger?.warn?.(`dsh-exam: 交卷已保存，但唤醒 AI 失败：${errorText(error)}`)
      return { woken: false, wakeMode: 'failed', error: errorText(error) }
    }
    round.notified = true
    round.notifiedAt = new Date().toISOString()
    round.wakeMode = wasRunning ? 'steer' : 'start'
    this.persist(sessionId, state)
    return { woken: true, wakeMode: wasRunning ? 'steer' : 'start' }
  }

  /**
   * Called for newly created/resumed Agents so a submission whose wake was
   * deferred while offline is delivered once, without duplicate notices.
   * @param agent - live Agent.
   */
  notifyPending(agent) {
    const sessionId = agent?.session?.id ?? agent?.id
    if (typeof sessionId !== 'string' || sessionId === '') return
    const state = this.load(sessionId)
    for (const round of state.rounds) {
      if (round.status === 'submitted' && round.notified !== true) {
        this.wakeRound(sessionId, round.id)
      }
    }
  }

  /** @param sessionId - owning Session id. @returns live Agent, if any. */
  liveAgent(sessionId) {
    try {
      const registry = this.ctx?.get?.('agents') ?? this.ctx?.agents
      const agent = typeof registry?.get === 'function' ? registry.get(sessionId) : undefined
      return agent?.session?.id === sessionId ? agent : undefined
    } catch {
      return undefined
    }
  }

  /**
   * Send an ordinary user prompt from the exam page to the live Agent.
   * Used only by the cookie-authenticated UI route; no model tool exposes it.
   * @param sessionId - owning Session id.
   * @param mode - "start" or "new_round".
   * @param prompt - optional initial instructions.
   * @returns delivery receipt.
   */
  ask(sessionId, mode, prompt) {
    this.requireSessionId(sessionId)
    const agent = this.liveAgent(sessionId)
    if (agent === undefined) {
      throw new ExamError('此会话当前没有在线的 AI，请先打开该会话再试', 409, 'EXAM_AGENT_OFFLINE')
    }
    const state = this.load(sessionId)
    const active = this.activeRound(state)
    let text
    if (mode === 'new_round') {
      if (active === undefined) throw new ExamError('尚未完成任何一轮，不能开始新一轮', 409, 'EXAM_NO_ROUND')
      if (active.status === 'ready') throw new ExamError('当前试卷尚未交卷，请先完成本轮', 409, 'EXAM_ROUND_ACTIVE')
      if (active.notified !== true) this.wakeRound(sessionId, active.id)
      text = buildNewRoundPrompt(active)
    } else if (mode === 'start') {
      if (active !== undefined && active.status === 'ready') {
        throw new ExamError('当前已有待作答的试卷，无需重复出题', 409, 'EXAM_ROUND_ACTIVE')
      }
      if (active !== undefined && active.status === 'submitted') {
        throw new ExamError('当前轮次已交卷，请从成绩页选择“开始新一轮”', 409, 'EXAM_START_AFTER_SUBMIT')
      }
      const supplied = typeof prompt === 'string' ? prompt.trim() : ''
      if (supplied.length > MAX_PROMPT_CHARS) {
        throw new ExamError(`提示词过长：最多 ${MAX_PROMPT_CHARS} 个字符，请精简总提示、提醒说明或上传文件数`, 400, 'EXAM_PROMPT_TOO_LONG')
      }
      text = supplied === '' ? DEFAULT_START_PROMPT : supplied
    } else {
      throw new ExamError('mode 只能是 start 或 new_round', 400, 'EXAM_ASK_MODE_INVALID')
    }
    try {
      agent.followup({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text }],
        source: { kind: 'user' },
      })
    } catch (error) {
      throw new ExamError(`发送给 AI 失败：${errorText(error)}`, 500, 'EXAM_ASK_FAILED')
    }
    return { ok: true, mode, roundId: active?.id ?? null }
  }

  /**
   * `exam_query_answers`: inspect the user's answer sheet. Before submission,
   * correct answers are withheld; after submission the tool returns every
   * question's correctness, earned points and correct answer for review.
   * @param sessionId - calling Agent's Session id.
   * @param args - optional filters.
   * @returns structured answer report.
   */
  queryAnswers(sessionId, args = {}) {
    this.requireSessionId(sessionId)
    if (!isRecord(args)) reject('exam_query_answers 的参数必须是对象')
    const state = this.load(sessionId)
    const requested = args.roundId
    let round
    if (requested !== undefined && requested !== null && requested !== '') {
      if (typeof requested !== 'string') reject('roundId 必须是字符串')
      round = state.rounds.find((entry) => entry.id === requested)
      if (round === undefined) throw new ExamError(`找不到轮次 ${requested}`, 404, 'EXAM_ROUND_NOT_FOUND')
    } else {
      round = this.activeRound(state)
      if (round === undefined) throw new ExamError('尚未生成任何试卷，没有答案可查询', 404, 'EXAM_NO_ROUND')
    }
    const submitted = round.status === 'submitted'
    if (args.onlyIncorrect === true && !submitted) {
      throw new ExamError('本轮尚未交卷，不能按错题筛选；可先查询已保存的作答进度', 409, 'EXAM_NOT_SUBMITTED')
    }
    let numbers
    if (args.questionNumbers !== undefined && args.questionNumbers !== null) {
      if (!Array.isArray(args.questionNumbers) || args.questionNumbers.length === 0) {
        reject('questionNumbers 必须是非空的题号数组')
      }
      numbers = new Set()
      for (const value of args.questionNumbers) {
        if (!Number.isInteger(value) || value < 1 || value > round.questions.length) {
          reject(`questionNumbers 包含无效题号：${String(value)}`)
        }
        numbers.add(value)
      }
    }
    const includePrompt = args.includePrompt !== false
    const items = []
    const blueprint = blueprintForRound(round)
    for (const question of round.questions) {
      if (numbers !== undefined && !numbers.has(question.number)) continue
      const mode = modeOf(question)
      const userAnswer = round.answers[question.id] ?? ''
      const isCorrect = submitted ? userAnswer !== '' && (mode === 'text'
        ? comparableText(userAnswer) === comparableText(question.answer)
        : userAnswer === question.answer) : null
      if (args.onlyIncorrect === true && (userAnswer === '' || isCorrect === true)) continue
      const item = {
        number: question.number,
        id: question.id,
        type: question.type,
        mode,
        typeLabel: question.label ?? defaultLabelFor(question.type, mode),
        points: question.points,
        userAnswer,
        answered: userAnswer !== '',
        status: submitted ? (userAnswer === '' ? 'blank' : isCorrect ? 'correct' : 'incorrect') : 'ungraded',
      }
      if (submitted) {
        item.correctAnswer = question.answer
        item.isCorrect = isCorrect
        item.earned = isCorrect ? question.points : 0
      }
      if (includePrompt) item.stem = question.stem
      if (typeof question.sourceId === 'string') item.sourceId = question.sourceId
      items.push(item)
    }
    const answeredCount = round.questions.filter((question) => (round.answers[question.id] ?? '') !== '').length
    const summary = {
      total: round.questions.length,
      answered: answeredCount,
      unanswered: round.questions.length - answeredCount,
    }
    const report = {
      roundId: round.id,
      roundNumber: round.number,
      title: round.title,
      submitted,
      status: round.status,
      blueprint,
      summary,
      items,
    }
    if (submitted) {
      report.submittedAt = round.submittedAt
      report.intent = round.intent
      report.score = {
        rawScore: round.result.rawScore,
        rawMax: round.result.rawMax,
        weightedScore: round.result.weightedScore,
        weightedMax: round.result.weightedMax,
        weightPercent: round.result.weightPercent,
        accuracyPercent: round.result.accuracyPercent,
        correctCount: round.result.correctCount,
        incorrectCount: round.result.incorrectCount,
        blankCount: round.result.blankCount,
        byType: round.result.byType,
      }
      report.notes = [
        '评分规则：每题按其模式和分值全对得分；多选题少选、多选、错选均不得分，填空题按规范化文本精确匹配（忽略首尾空白、大小写与多余空格）。',
        `最终成绩 = 原始分 × ${round.weightPercent}%。`,
      ]
    } else {
      report.notes = [
        '本轮尚未交卷：这里只显示已保存的作答进度，不提供正确答案。',
        '请等待用户在模考页面交卷；交卷后你会被唤醒，并可再次查询完整判定。',
      ]
    }
    if (args.onlyIncorrect === true) report.notes.push('已按 onlyIncorrect=true 仅返回答错题；未作答题不计入答错。')
    return report
  }

  // ── authenticated browser routes ──────────────────────────────────────────

  /** @returns exact web routes for the Host entry. */
  routes() {
    return [
      { path: '/dsh-exam/state', handler: (request, response) => this.handleState(request, response) },
      { path: '/dsh-exam/answers', handler: (request, response) => this.handleAnswers(request, response) },
      { path: '/dsh-exam/submit', handler: (request, response) => this.handleSubmit(request, response) },
      { path: '/dsh-exam/ask', handler: (request, response) => this.handleAsk(request, response) },
      { path: '/dsh-exam/uploads', handler: (request, response) => this.handleUploads(request, response) },
    ]
  }

  /**
   * Require the authenticated browser session for every route. Agent tools
   * never carry that credential, so they cannot invoke these user actions.
   * @param request - incoming request.
   * @param response - outgoing response.
   * @returns whether a rejection was written.
   */
  rejectUnauthorized(request, response) {
    const connection = this.ctx?.get?.('connection')
    if (connection === undefined || connection === null) return false
    let rejection
    try {
      rejection = connection.requestRejection?.(request)
    } catch {
      rejection = 401
    }
    if (rejection === undefined) return false
    sendJson(response, typeof rejection === 'number' ? rejection : 401, {
      ok: false,
      error: '需要已认证的浏览器会话才能访问模考页面接口',
      code: 'EXAM_UNAUTHORIZED',
    })
    return true
  }

  /** @param response - outgoing response. @param status - HTTP status. @param error - failure. */
  sendError(response, status, error) {
    sendJson(response, status, {
      ok: false,
      error: errorText(error),
      code: error instanceof ExamError ? error.code : 'EXAM_INTERNAL',
    })
  }

  /** GET /dsh-exam/state?sessionId=... */
  async handleState(request, response) {
    if (this.rejectUnauthorized(request, response)) return
    if (request.method !== 'GET') return sendJson(response, 405, { ok: false, error: '仅支持 GET', code: 'EXAM_METHOD' })
    try {
      const url = new URL(request.url ?? '/dsh-exam/state', 'http://127.0.0.1')
      const sessionId = url.searchParams.get('sessionId') ?? ''
      return sendJson(response, 200, { ok: true, exam: this.publicState(sessionId) })
    } catch (error) {
      return this.sendError(response, error instanceof ExamError ? error.status : 500, error)
    }
  }

  /** POST /dsh-exam/answers */
  async handleAnswers(request, response) {
    if (this.rejectUnauthorized(request, response)) return
    if (request.method !== 'POST') return sendJson(response, 405, { ok: false, error: '仅支持 POST', code: 'EXAM_METHOD' })
    try {
      const body = await readJsonBody(request)
      const saved = this.recordAnswers(body.sessionId, body.roundId, body.answers)
      return sendJson(response, 200, { ok: true, savedAt: new Date().toISOString(), exam: saved.exam })
    } catch (error) {
      return this.sendError(response, error instanceof ExamError ? error.status : 500, error)
    }
  }

  /** POST /dsh-exam/submit */
  async handleSubmit(request, response) {
    if (this.rejectUnauthorized(request, response)) return
    if (request.method !== 'POST') return sendJson(response, 405, { ok: false, error: '仅支持 POST', code: 'EXAM_METHOD' })
    try {
      const body = await readJsonBody(request)
      const outcome = await this.submit(body.sessionId, body.roundId, body.answers, body.intent)
      return sendJson(response, 200, {
        ok: true,
        duplicate: outcome.duplicate,
        woken: outcome.woken,
        wakeMode: outcome.wakeMode,
        exam: outcome.exam,
      })
    } catch (error) {
      return this.sendError(response, error instanceof ExamError ? error.status : 500, error)
    }
  }

  /** POST /dsh-exam/ask */
  async handleAsk(request, response) {
    if (this.rejectUnauthorized(request, response)) return
    if (request.method !== 'POST') return sendJson(response, 405, { ok: false, error: '仅支持 POST', code: 'EXAM_METHOD' })
    try {
      const body = await readJsonBody(request)
      const receipt = this.ask(body.sessionId, body.mode, body.prompt)
      return sendJson(response, 200, receipt)
    } catch (error) {
      return this.sendError(response, error instanceof ExamError ? error.status : 500, error)
    }
  }

  /**
   * Uploaded question-bank files for the start page.
   * GET lists, POST stores raw bytes (name in ?name=), DELETE removes one.
   */
  async handleUploads(request, response) {
    if (this.rejectUnauthorized(request, response)) return
    try {
      const url = new URL(request.url ?? '/dsh-exam/uploads', 'http://127.0.0.1')
      const sessionId = url.searchParams.get('sessionId') ?? ''
      if (request.method === 'GET') {
        return sendJson(response, 200, { ok: true, ...this.listUploads(sessionId) })
      }
      if (request.method === 'DELETE') {
        const removed = this.removeUpload(sessionId, url.searchParams.get('storedName') ?? '')
        return sendJson(response, 200, { ok: true, removed })
      }
      if (request.method !== 'POST') {
        return sendJson(response, 405, { ok: false, error: '仅支持 GET、POST 或 DELETE', code: 'EXAM_METHOD' })
      }
      const buffer = await readBinaryBody(request, this.maxUploadBytes)
      const file = this.saveUpload(sessionId, url.searchParams.get('name') ?? '', buffer)
      return sendJson(response, 201, { ok: true, file })
    } catch (error) {
      return this.sendError(response, error instanceof ExamError ? error.status : 500, error)
    }
  }
}

/**
 * Write one JSON response without caching.
 * @param response - Node ServerResponse or compatible double.
 * @param status - HTTP status.
 * @param value - JSON-serializable body.
 */
export function sendJson(response, status, value) {
  response.statusCode = status
  response.setHeader('content-type', 'application/json; charset=utf-8')
  response.setHeader('cache-control', 'no-store')
  response.end(JSON.stringify(value))
}

/**
 * Read and parse a bounded JSON request body.
 * @param request - Node IncomingMessage or compatible double.
 * @returns parsed JSON object.
 */
export function readJsonBody(request) {
  return new Promise((resolve, rejectPromise) => {
    let body = ''
    let bytes = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      rejectPromise(error)
    }
    request.setEncoding?.('utf8')
    request.on('data', (chunk) => {
      if (settled) return
      bytes += Buffer.byteLength(String(chunk))
      if (bytes > MAX_BODY_BYTES) {
        fail(new ExamError('请求体超过 2 MiB 限制', 413, 'EXAM_BODY_TOO_LARGE'))
        request.destroy?.()
        return
      }
      body += chunk
    })
    request.on('end', () => {
      if (settled) return
      settled = true
      try {
        const value = body.trim() === '' ? {} : JSON.parse(body)
        if (!isRecord(value)) throw new Error('请求体必须是 JSON 对象')
        resolve(value)
      } catch (error) {
        rejectPromise(new ExamError(`请求体不是有效的 JSON 对象：${errorText(error)}`, 400, 'EXAM_BODY_INVALID'))
      }
    })
    request.on('error', (error) => fail(new ExamError(`读取请求体失败：${errorText(error)}`, 400, 'EXAM_BODY_READ')))
  })
}

/**
 * Read a bounded binary request body without text decoding.
 * @param request - Node IncomingMessage or compatible double.
 * @param maxBytes - maximum accepted byte count.
 * @returns raw file bytes.
 */
export function readBinaryBody(request, maxBytes = MAX_UPLOAD_BYTES) {
  return new Promise((resolve, rejectPromise) => {
    const chunks = []
    let bytes = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      rejectPromise(error)
    }
    const declared = Number(request.headers?.['content-length'])
    if (Number.isFinite(declared) && declared > maxBytes) {
      request.resume?.()
      fail(new ExamError(`单个文件不能超过 ${Math.round(maxBytes / 1024 / 1024)} MiB`, 413, 'EXAM_UPLOAD_TOO_LARGE'))
      return
    }
    request.on('data', (chunk) => {
      if (settled) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      bytes += buffer.length
      if (bytes > maxBytes) {
        chunks.length = 0
        request.resume?.()
        fail(new ExamError(`单个文件不能超过 ${Math.round(maxBytes / 1024 / 1024)} MiB`, 413, 'EXAM_UPLOAD_TOO_LARGE'))
        return
      }
      chunks.push(buffer)
    })
    request.on('end', () => {
      if (settled) return
      settled = true
      resolve(Buffer.concat(chunks, bytes))
    })
    request.on('error', (error) => fail(new ExamError(`读取上传文件失败：${errorText(error)}`, 400, 'EXAM_UPLOAD_READ')))
  })
}
