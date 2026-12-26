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
export const MAX_TEXT_ANSWER_CHARS = 100000

/** Grading strategies: deterministic auto grading, or AI grading for a text question. */
export const GRADING_MODES = Object.freeze(['auto', 'ai'])

/** Maximum size of one image supplied as an answer. */
export const MAX_ANSWER_IMAGE_BYTES = 10 * 1024 * 1024

/** Maximum images attached to one AI-graded question. */
export const MAX_ANSWER_IMAGES_PER_QUESTION = 8

/** Maximum image bytes configured by a Host. */
export const MAX_ANSWER_IMAGE_BYTES_CAP = 50 * 1024 * 1024

/** Maximum characters of AI feedback stored for one question. */
export const MAX_FEEDBACK_CHARS = 8000

/** Maximum characters of a grading rubric attached to one AI-graded question. */
export const MAX_RUBRIC_CHARS = 16000

/** Maximum characters of one saved targeted explanation. */
export const MAX_EXPLANATION_CHARS = 16000

/** Graded statuses that count as an incorrect response for explanation generation. */
export const WRONG_EXPLANATION_STATUSES = Object.freeze(['incorrect', 'partial'])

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

/** @param value - candidate grading strategy. @param where - error context. @returns normalized grading, or undefined. */
function normalizeGrading(value, where = '评分方式') {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string' || !GRADING_MODES.includes(value.trim())) {
    reject(`${where}的 grading 必须是 ${GRADING_MODES.join('、')} 之一`)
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

/** @param raw - long-form or subjective answer. @returns trimmed text with line breaks preserved, "" for blank, or undefined. */
export function normalizeLongTextAnswer(raw) {
  if (raw === null || raw === undefined) return ''
  if (typeof raw !== 'string') return undefined
  const text = raw.replace(/\r\n?/gu, '\n').trim()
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
    const declaredGrading = normalizeGrading(entry.grading, where)
    if (declaredGrading === 'ai' && mode !== 'text') {
      reject(`${where}：只有 text（填空/长文本）模式可以由 AI 批改，grading: "ai" 不能用于 ${mode}`)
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
    if (declaredGrading === 'ai') section.grading = 'ai'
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
    const declaredGrading = normalizeGrading(raw.grading, where)
    if (declaredGrading === 'ai' && mode !== 'text') {
      reject(`${where}：只有 text（填空/长文本）模式可以由 AI 批改，grading: "ai" 不能用于 ${mode}`)
    }
    let section = byType.get(type)
    if (section === undefined) {
      section = { type, label: defaultLabelFor(type, mode), mode, count: 0 }
      if (declaredGrading === 'ai') section.grading = 'ai'
      byType.set(type, section)
      sections.push(section)
    } else if (section.mode !== mode) {
      reject(`${where}的 mode "${mode}" 与同题型 "${type}" 之前使用的 "${section.mode}" 不一致`)
    } else if (declaredGrading === 'ai' && section.grading !== 'ai') {
      reject(`${where}的 grading "ai" 与同题型 "${type}" 之前的自动评分方式不一致`)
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
  const declaredGrading = normalizeGrading(raw.grading, where)
  if (declaredGrading === 'ai' && mode !== 'text') {
    reject(`${where}：只有 text（填空/长文本）模式可以由 AI 批改，grading: "ai" 不能用于 ${mode}`)
  }
  if (section.grading === 'ai' && declaredGrading === 'auto') {
    reject(`${where}的 grading "auto" 与蓝图分区 "${type}" 的 "ai" 评分方式冲突`)
  }
  const grading = declaredGrading ?? (section.grading === 'ai' ? 'ai' : 'auto')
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

  let answer = ''
  let referenceAnswer
  let rubric
  if (mode === 'boolean') {
    answer = normalizeJudgment(raw.answer)
    if (answer === undefined) reject(`${where}的判断题答案必须是 Y 或 N（也接受 true/false、对/错）`)
  } else if (mode === 'text') {
    if (grading === 'ai') {
      const referenceRaw = raw.referenceAnswer !== undefined ? raw.referenceAnswer : raw.answer
      if (referenceRaw !== undefined && referenceRaw !== null) {
        if (typeof referenceRaw !== 'string') reject(`${where}的参考答案 answer / referenceAnswer 必须是字符串，也可以省略表示无固定答案`)
        const reference = normalizeLongTextAnswer(referenceRaw)
        if (reference === undefined) reject(`${where}的参考答案不能超过 ${MAX_TEXT_ANSWER_CHARS} 字符`)
        if (reference !== '') referenceAnswer = reference
      }
      if (raw.rubric !== undefined && raw.rubric !== null) {
        if (typeof raw.rubric !== 'string') reject(`${where}的 rubric（评分标准/要点）必须是字符串`)
        const criteria = raw.rubric.replace(/\r\n?/gu, '\n').trim()
        if (criteria.length > MAX_RUBRIC_CHARS) reject(`${where}的评分标准不能超过 ${MAX_RUBRIC_CHARS} 字符`)
        if (criteria !== '') rubric = criteria
      }
      if (raw.allowImages !== undefined && typeof raw.allowImages !== 'boolean') {
        reject(`${where}的 allowImages 必须是布尔值`)
      }
    } else {
      if (raw.rubric !== undefined && raw.rubric !== null) {
        reject(`${where}提供了 rubric，但只有 grading: "ai" 的 text 题由 AI 批改；自动精确匹配题不需要评分标准`)
      }
      const text = normalizeTextAnswer(raw.answer)
      if (text === undefined || text === '') reject(`${where}的自动评分填空题答案必须是非空字符串（不超过 ${MAX_TEXT_ANSWER_CHARS} 字符）`)
      answer = text
    }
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
    points,
  }
  if (mode === 'text' && grading === 'ai') {
    question.grading = 'ai'
    if (referenceAnswer !== undefined) question.referenceAnswer = referenceAnswer
    if (rubric !== undefined) question.rubric = rubric
    if (raw.allowImages === false) question.allowImages = false
  } else {
    question.answer = answer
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

  let weightPercent = 100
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

/** @param question - stored question. @returns "ai" for AI-graded text, otherwise "auto". */
export function gradingOf(question) {
  return modeOf(question) === 'text' && question.grading === 'ai' ? 'ai' : 'auto'
}

/** @param question - stored question. @returns whether image attachments are accepted for its answer. */
export function allowsAnswerImages(question) {
  return gradingOf(question) === 'ai' && question.allowImages !== false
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
    const answer = gradingOf(question) === 'ai' ? normalizeLongTextAnswer(raw) : normalizeTextAnswer(raw)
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
  let partialCount = 0
  let incorrectCount = 0
  let blankCount = 0
  let pendingCount = 0
  const byType = {}
  const items = {}
  const blueprint = blueprintForRound(round)
  for (const section of blueprint) {
    byType[section.type] = { total: 0, answered: 0, correct: 0, partial: 0, incorrect: 0, blank: 0, pending: 0, earned: 0, max: 0 }
  }
  const answerImages = isRecord(round.answerImages) ? round.answerImages : {}
  const aiGrades = isRecord(round.aiGrades) ? round.aiGrades : {}
  const answeredQuestions = []
  for (const question of round.questions) {
    const type = question.type ?? 'single'
    if (byType[type] === undefined) {
      byType[type] = { total: 0, answered: 0, correct: 0, partial: 0, incorrect: 0, blank: 0, pending: 0, earned: 0, max: 0 }
    }
    const bucket = byType[type]
    const mode = modeOf(question)
    const grading = gradingOf(question)
    const userAnswer = round.answers[question.id] ?? ''
    const attachedImages = grading === 'ai' && Array.isArray(answerImages[question.id]) ? answerImages[question.id] : []
    const isAnswered = userAnswer !== '' || attachedImages.length > 0
    bucket.total += 1
    bucket.max = roundTo(bucket.max + question.points, 2)
    if (isAnswered) {
      bucket.answered += 1
      answeredQuestions.push(question.number)
    }
    if (grading === 'ai') {
      const item = {
        status: 'pending',
        grading: 'ai',
        mode,
        userAnswer,
        answered: isAnswered,
        images: attachedImages.map(publicImageDescriptor),
        earned: 0,
        points: question.points,
      }
      if (question.referenceAnswer !== undefined) item.referenceAnswer = question.referenceAnswer
      if (question.rubric !== undefined) item.rubric = question.rubric
      if (!isAnswered) {
        item.status = 'blank'
        bucket.blank += 1
        blankCount += 1
      } else {
        const stored = isRecord(aiGrades[question.id]) ? aiGrades[question.id] : undefined
        const candidate = stored === undefined ? undefined : finiteNumber(stored.earned)
        if (candidate === undefined || candidate < 0 || candidate > question.points) {
          bucket.pending += 1
          pendingCount += 1
        } else {
          const earned = roundTo(candidate, 2)
          item.earned = earned
          if (typeof stored.feedback === 'string' && stored.feedback !== '') item.feedback = stored.feedback
          if (typeof stored.gradedAt === 'string') item.gradedAt = stored.gradedAt
          bucket.earned = roundTo(bucket.earned + earned, 2)
          rawScore = roundTo(rawScore + earned, 2)
          if (earned === 0) {
            item.status = 'incorrect'
            bucket.incorrect += 1
            incorrectCount += 1
          } else if (earned >= question.points) {
            item.status = 'correct'
            bucket.correct += 1
            correctCount += 1
          } else {
            item.status = 'partial'
            bucket.partial += 1
            partialCount += 1
          }
        }
      }
      items[question.id] = item
    } else {
      const isCorrect = isAnswered && (mode === 'text'
        ? comparableText(userAnswer) === comparableText(question.answer)
        : userAnswer === question.answer)
      const status = !isAnswered ? 'blank' : isCorrect ? 'correct' : 'incorrect'
      items[question.id] = {
        status,
        grading: 'auto',
        mode,
        userAnswer,
        correctAnswer: question.answer,
        earned: isCorrect ? question.points : 0,
        points: question.points,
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
  }
  const weightPercent = round.weightPercent ?? 100
  const rawMax = round.rawMax ?? roundTo(round.questions.reduce((sum, question) => sum + question.points, 0), 2)
  return {
    rawScore,
    rawMax,
    weightedScore: roundTo(rawScore * weightPercent / 100, 2),
    weightedMax: round.weightedMax ?? roundTo(rawMax * weightPercent / 100, 2),
    weightPercent,
    correctCount,
    partialCount,
    incorrectCount,
    blankCount,
    pendingCount,
    answeredCount: round.questions.length - blankCount,
    gradedCount: round.questions.length - pendingCount,
    total: round.questions.length,
    gradingStatus: pendingCount > 0 ? 'pending' : 'complete',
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
    const grading = gradingOf(question)
    const view = {
      id: question.id,
      number: question.number,
      type: question.type,
      mode,
      grading,
      label: question.label ?? defaultLabelFor(question.type, mode),
      stem: question.stem,
      options: question.options.map((text, index) => ({ key: OPTION_KEYS[index], text })),
      points: question.points,
    }
    if (typeof question.sourceId === 'string') view.sourceId = question.sourceId
    if (grading === 'ai') view.allowImages = question.allowImages !== false
    if (submitted) {
      if (grading === 'ai') {
        if (question.referenceAnswer !== undefined) view.referenceAnswer = question.referenceAnswer
        if (question.rubric !== undefined) view.rubric = question.rubric
      } else {
        view.correctAnswer = question.answer
      }
    }
    return view
  })
  const answerImages = {}
  if (isRecord(round.answerImages)) {
    for (const [qid, images] of Object.entries(round.answerImages)) {
      if (Array.isArray(images)) answerImages[qid] = images.map(publicImageDescriptor)
    }
  }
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
    scoring: 'objective-all-or-nothing+ai-rubric',
    blueprint,
    questions,
    answers: { ...round.answers },
    answerImages,
    result: submitted ? round.result : null,
    notified: submitted && round.notified === true,
  }
  if (submitted) {
    view.intent = round.intent
    view.explanations = {}
    if (isRecord(round.explanations)) {
      for (const [qid, entry] of Object.entries(round.explanations)) {
        if (isRecord(entry) && typeof entry.text === 'string') {
          view.explanations[qid] = { text: entry.text, source: entry.source === 'wrong' ? 'wrong' : 'manual', updatedAt: entry.updatedAt }
        }
      }
    }
    view.explanationRequests = {}
    if (isRecord(round.explanationRequests)) {
      for (const [qid, entry] of Object.entries(round.explanationRequests)) {
        if (isRecord(entry)) {
          view.explanationRequests[qid] = { requestedAt: entry.requestedAt, source: entry.source === 'wrong' ? 'wrong' : 'manual' }
        }
      }
    }
  }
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
  const pendingCount = result.pendingCount ?? 0
  const lines = [
    '[dsh-exam · 交卷结束通知]',
    `本轮模考（第 ${round.number} 轮，roundId=${round.id}，标题：${round.title}）已经结束并交卷。`,
    `状态：已交卷，答卷已锁定，不能再修改答案。用户交卷后的意图：${mode}。`,
    `题型结构：${describeBlueprint(blueprintForRound(round))}。`,
    `作答统计：共 ${result.total} 题，已答 ${result.answeredCount} 题，未答 ${result.blankCount} 题；` +
      `答对 ${result.correctCount} 题，部分得分 ${result.partialCount ?? 0} 题，答错 ${result.incorrectCount} 题，待批改 ${pendingCount} 题。`,
    pendingCount > 0
      ? `暂计分数：当前已评分部分原始分 ${result.rawScore}/${result.rawMax}，按 ${result.weightPercent}% 折算为 ` +
        `${result.weightedScore}/${result.weightedMax}；这不是最终成绩，待 AI 批改完成后由 Host 重新计算。`
      : `分数：原始分 ${result.rawScore}/${result.rawMax}，按 ${result.weightPercent}% 折算后的最终成绩为 ` +
        `${result.weightedScore}/${result.weightedMax}。`,
  ]
  if (pendingCount > 0) {
    lines.push(
      `AI 批改：本题有 ${result.pendingCount} 道已作答的 AI 批改填空题/长文本题等待评分；当前 ${result.rawScore}/${result.rawMax} 只是客观题暂计分。`,
      '请立即调用 exam_query_answers（不要加 onlyIncorrect）查看 status="pending" 的题：其中有 userAnswer（保留换行的大段文字）、可选 referenceAnswer/rubric，以及 images 的本地路径。' +
        '如需查看图片，请使用你可用的文件或图像读取工具读取这些路径；若工具无法读取图片，请如实说明。',
      '按其答题内容、题干要求、参考答案与评分标准逐题给出 earned（0 到该题 points，可部分给分）和具体可读的 feedback（指出得分点、遗漏或错误），并用 exam_grade_answers 提交。' +
        '全部 pending 题为 0 后才能认为完成评分；不要给 blank 题强行给分，也不要修改程序自动评分的客观题。',
    )
  }
  lines.push(
    '请调用 exam_query_answers 工具读取用户答案明细（交卷后才会返回正确答案、参考答案、评分标准与逐题判定）。' +
      '已提交轮次会保留在历史中，不能被覆盖；如需开启新一轮，请调用 exam_generate 并按当次规则传入 blueprint。',
  )
  lines.push(
    '针对性解析要求：完成必要的 AI 评分后，对每个 status 为 incorrect 或 partial 的错题，调用 exam_add_explanations 为每题写入一条针对性的解析（为什么错、正确思路、关键概念与如何避免再错）；每题一个 explanation，可一次批量提交，不要只复述正确答案。' +
      '若 exam_query_answers 标记某题 explanationPending=true（包括用户主动点击请求解析的正确题或未答题），也必须为该题生成并提交；pending 的 AI 批改题先评分，再按最新结果生成错题解析。',
  )
  return lines.join('\n')
}

/**
 * Build the steering message that wakes the agent and states the next intent.
 * @param round - submitted round.
 * @param result - graded result.
 * @returns text for agent.steer().
 */
export function buildWakePrompt(round, result) {
  const pending = result.pendingCount ?? 0
  if (pending > 0) {
    const next = round.intent === 'new_round'
      ? '全部批改完成后，再调用 exam_generate 生成并发布新一轮，并保留本轮最终成绩与批改反馈。'
      : '全部批改完成后，结合各题得分与 feedback 给用户简明讲评，并指出如何改进长文本或图片作答。'
    return [
      `【dsh-exam 已交卷 · 请先批改 AI 题目】第 ${round.number} 轮已提交；有 ${pending} 道已作答的 AI 批改填空题/长文本题尚未评分，当前 ${result.rawScore}/${result.rawMax} 仅为暂计分。`,
      '请先调用 exam_query_answers 读取全部 pending 题（userAnswer、referenceAnswer、rubric、images 路径），根据题目要求和评分标准逐题评分；有图片时使用可用的图像/文件工具查看。',
      '然后调用 exam_grade_answers 提交每题的 earned（0–points，可部分给分）和 feedback；不要改动自动评分题，未作答的 blank 题保持 0 分。',
      '评分完成后再次查看最新逐题状态：对每个 status 为 incorrect 或 partial 的题（包括刚批改出的 AI 错题），以及 exam_query_answers 中 explanationPending=true 的用户请求题，调用 exam_add_explanations 写入针对性解析；每题一条。',
      next,
      '不要修改已提交的答卷。若用户随后明确要求开始新一轮，再按当次规则调用 exam_generate 生成新的轮次。',
    ].join('\n')
  }
  if (round.intent === 'new_round') {
    return [
      `【dsh-exam 已交卷 · 请开启新一轮】第 ${round.number} 轮已提交（最终成绩 ` +
        `${result.weightedScore}/${result.weightedMax}），结束上下文已经注入。`,
      '请继续工作：先调用 exam_query_answers 核对本轮用户答案，对每个 status 为 incorrect 或 partial 的错题以及 explanationPending=true 的用户请求题调用 exam_add_explanations 写入针对性解析；随后调用 exam_generate 生成并发布新一轮模考。',
      `上一轮结构为：${describeBlueprint(blueprintForRound(round))}，共 ${round.questions.length} 题，原始满分 ${round.rawMax}，权重 ${round.weightPercent}%。` +
        '新一轮沿用该结构，除非用户提出了新的规则；调用 exam_generate 时请传入新的 blueprint。' +
        '题目必须来自题库且避免与刚提交的这一轮重复。不要修改已提交轮次；生成成功后等待用户作答。',
    ].join('\n')
  }
  return [
    `【dsh-exam 已交卷 · 请继续讲评】第 ${round.number} 轮已提交（最终成绩 ` +
      `${result.weightedScore}/${result.weightedMax}），结束上下文已经注入。`,
      '请继续当前工作：调用 exam_query_answers 查询本轮用户答案，对每个 status 为 incorrect 或 partial 的错题以及 explanationPending=true 的用户请求题调用 exam_add_explanations 写入针对性解析；再根据最终得分、错题和未答题进行简明讲评并给出复习建议。解析要用自然、清晰的中文或用户使用的语言，解释原因与思路，避免与 grading feedback 空洞重复。',
    '若本轮有由 AI 批改的题目，请使用题目参考答案、评分标准与你的专业判断给分，并在 feedback 中说明依据。',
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

/**
 * Build the steer prompt for explanations the user explicitly requested by
 * clicking the generate button on a correct/blank question (or re-requesting).
 * @param round - submitted round.
 * @param questionNumbers - requested question numbers.
 * @returns steering text for the live Agent.
 */
export function buildExplanationRequestPrompt(round, questionNumbers) {
  const numbers = [...questionNumbers].sort((left, right) => left - right)
  const numbersText = numbers.map((number) => `第 ${number} 题`).join('、')
  return [
    `【dsh-exam · 用户请求生成针对性解析】用户正在回顾第 ${round.number} 轮，明确点击请求为以下题目生成解析：${numbersText}。`,
    `请调用 exam_query_answers（roundId=${round.id}，questionNumbers=${JSON.stringify(numbers)}，includePrompt=true）读取题干、用户的文字/图片作答案以及可用的正确答案、参考答案或评分标准；有图片时使用可用的图像/文件工具查看。`,
    '然后调用 exam_add_explanations 为这些题各写一条针对性解析：讲清正确答案背后的思路、为什么这样作答、易错点/混淆点和如何避免；若题目原来是正确或未答的，也按用户请求正常解释，不要改动分数或答卷。',
    '全部写入成功后，简短告诉用户解析已生成在逐题回顾中；不要声称修改了分数、答案或提交状态。',
  ].join('\n')
}

/**
 * Keep automatic explanation requests in sync with wrong/partial items.
 * Objective wrong questions are requested immediately at submit; AI-graded
 * questions are requested after grading (or regrading) reveals a wrong score.
 * Auto explanations are removed if a later AI regrade makes the item correct;
 * manual user requests/explanations are preserved.
 * @param round - submitted round whose result has just been recomputed.
 * @param now - ISO timestamp for new requests.
 */
function reconcileWrongExplanationRequests(round, now) {
  if (!isRecord(round.explanations)) round.explanations = {}
  if (!isRecord(round.explanationRequests)) round.explanationRequests = {}
  for (const question of round.questions) {
    const status = round.result?.items?.[question.id]?.status
    const wrong = WRONG_EXPLANATION_STATUSES.includes(status)
    const existing = round.explanations[question.id]
    const request = round.explanationRequests[question.id]
    if (wrong && existing === undefined && request === undefined) {
      round.explanationRequests[question.id] = { requestedAt: now, source: 'wrong', notified: true }
    }
    if (!wrong && existing?.source === 'wrong') {
      delete round.explanations[question.id]
    }
    if (!wrong && round.explanationRequests[question.id]?.source === 'wrong' && round.explanations[question.id] === undefined) {
      delete round.explanationRequests[question.id]
    }
  }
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

/** @param image - stored answer-image metadata. @returns browser-safe subset without Host paths. */
function publicImageDescriptor(image) {
  return {
    id: image.id,
    name: image.name,
    mime: image.mime,
    size: image.size,
    uploadedAt: image.uploadedAt,
  }
}

/**
 * Detect supported answer-image formats from magic bytes, never from the
 * client-supplied MIME type or extension.
 * @param buffer - uploaded bytes.
 * @returns `{mime, ext}` or undefined when the bytes are not a supported image.
 */
export function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return undefined
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: 'png' }
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' }
  const head6 = buffer.subarray(0, 6).toString('ascii')
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return { mime: 'image/gif', ext: 'gif' }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' }
  }
  if (buffer.length >= 2 && buffer[0] === 0x42 && buffer[1] === 0x4d) return { mime: 'image/bmp', ext: 'bmp' }
  if (buffer.length >= 4) {
    if (buffer.subarray(0, 4).equals(Buffer.from([0x49, 0x49, 0x2a, 0x00])) || buffer.subarray(0, 4).equals(Buffer.from([0x4d, 0x4d, 0x00, 0x2a]))) {
      return { mime: 'image/tiff', ext: 'tiff' }
    }
  }
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii')
    if (['avif', 'avis'].includes(brand)) return { mime: 'image/avif', ext: 'avif' }
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis'].includes(brand)) return { mime: 'image/heic', ext: 'heic' }
    if (['mif1', 'msf1'].includes(brand)) return { mime: 'image/heif', ext: 'heif' }
  }
  return undefined
}

/**
 * Service behind the Host routes and the four model-facing tools.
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
    this.answerImagesRoot = typeof this.config.answerImagesDir === 'string' && this.config.answerImagesDir.trim() !== ''
      ? path.resolve(this.config.answerImagesDir)
      : path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'exam-answer-images')
    this.maxAnswerImageBytes = finiteNumber(this.config.maxAnswerImageBytes) !== undefined && this.config.maxAnswerImageBytes > 0
      ? Math.min(this.config.maxAnswerImageBytes, MAX_ANSWER_IMAGE_BYTES_CAP)
      : MAX_ANSWER_IMAGE_BYTES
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

  /** @returns the private directory holding answer images for one Session's question. */
  answerImagesDirFor(sessionId, roundId, questionId) {
    const digest = createHash('sha256').update(sessionId).digest('hex').slice(0, 40)
    return path.join(this.answerImagesRoot, digest, roundId, questionId)
  }

  /**
   * Attach one image to an AI-graded text answer while the round is open.
   * Supported formats are recognized by magic bytes; paths are server-generated.
   * @param sessionId - owning Session id.
   * @param roundId - active round id.
   * @param questionId - AI-graded question id.
   * @param rawName - original display filename.
   * @param buffer - raw image bytes.
   * @returns updated public exam and the new public image descriptor.
   */
  addAnswerImage(sessionId, roundId, questionId, rawName, buffer) {
    this.requireSessionId(sessionId)
    const state = this.load(sessionId)
    const active = this.activeRound(state)
    if (active === undefined) throw new ExamError('尚未生成试卷，无法上传答案图片', 404, 'EXAM_NO_ROUND')
    if (roundId !== active.id) throw new ExamError(`试卷已更新，当前轮次为 ${active.id}，请刷新页面`, 409, 'EXAM_ROUND_CHANGED')
    assertOpen(active)
    const question = active.questions.find((entry) => entry.id === questionId)
    if (question === undefined) throw new ExamError('找不到要附加图片的题目', 404, 'EXAM_QUESTION_NOT_FOUND')
    if (gradingOf(question) !== 'ai') {
      throw new ExamError('只有由 AI 批改的填空题/长文本题可以上传图片作答', 400, 'EXAM_IMAGE_NOT_SUPPORTED')
    }
    if (!allowsAnswerImages(question)) throw new ExamError('这道题不允许使用图片作答', 400, 'EXAM_IMAGE_NOT_ALLOWED')
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new ExamError('答案图片为空', 400, 'EXAM_IMAGE_EMPTY')
    if (buffer.length > this.maxAnswerImageBytes) {
      throw new ExamError(`单张答案图片不能超过 ${Math.round(this.maxAnswerImageBytes / 1024 / 1024)} MiB`, 413, 'EXAM_IMAGE_TOO_LARGE')
    }
    const detected = detectImageType(buffer)
    if (detected === undefined) {
      throw new ExamError('不支持的文件内容；答案图片需为 PNG、JPEG、WEBP、GIF、BMP、TIFF、HEIC/HEIF 或 AVIF 图片', 415, 'EXAM_IMAGE_TYPE')
    }
    if (!isRecord(active.answerImages)) active.answerImages = {}
    const existing = Array.isArray(active.answerImages[questionId]) ? active.answerImages[questionId] : []
    if (existing.length >= MAX_ANSWER_IMAGES_PER_QUESTION) {
      throw new ExamError(`每道题最多上传 ${MAX_ANSWER_IMAGES_PER_QUESTION} 张答案图片`, 409, 'EXAM_IMAGE_LIMIT')
    }
    const imageId = randomUUID()
    const storedName = `${imageId}.${detected.ext}`
    const dir = this.answerImagesDirFor(sessionId, active.id, question.id)
    fs.mkdirSync(dir, { recursive: true })
    const target = path.join(dir, storedName)
    const temporary = `${target}.${process.pid}.${randomUUID()}.upload`
    try {
      fs.writeFileSync(temporary, buffer)
      fs.renameSync(temporary, target)
    } catch (error) {
      try { fs.rmSync(temporary, { force: true }) } catch { /* best-effort cleanup */ }
      throw new ExamError(`保存答案图片失败：${errorText(error)}`, 500, 'EXAM_IMAGE_WRITE')
    }
    const image = {
      id: imageId,
      name: sanitizeUploadName(rawName) === 'upload.bin' ? `answer.${detected.ext}` : sanitizeUploadName(rawName),
      mime: detected.mime,
      size: buffer.length,
      storedName,
      path: target,
      uploadedAt: new Date().toISOString(),
    }
    active.answerImages[questionId] = [...existing, image]
    this.persist(sessionId, state)
    return { exam: this.publicState(sessionId), image: publicImageDescriptor(image) }
  }

  /**
   * Remove one answer image from an open round and its private directory.
   * @returns updated public exam.
   */
  removeAnswerImage(sessionId, roundId, questionId, imageId) {
    this.requireSessionId(sessionId)
    const state = this.load(sessionId)
    const active = this.activeRound(state)
    if (active === undefined) throw new ExamError('尚未生成试卷，无法移除答案图片', 404, 'EXAM_NO_ROUND')
    if (roundId !== active.id) throw new ExamError(`试卷已更新，当前轮次为 ${active.id}，请刷新页面`, 409, 'EXAM_ROUND_CHANGED')
    assertOpen(active)
    const list = isRecord(active.answerImages) && Array.isArray(active.answerImages[questionId]) ? active.answerImages[questionId] : []
    const found = list.find((entry) => entry.id === imageId)
    if (found === undefined) throw new ExamError('找不到要移除的答案图片', 404, 'EXAM_IMAGE_NOT_FOUND')
    const dir = path.resolve(this.answerImagesDirFor(sessionId, active.id, questionId))
    const target = path.resolve(dir, found.storedName)
    if (path.dirname(target) === dir) {
      try { fs.rmSync(target, { force: true }) } catch { /* metadata removal still locks out the file */ }
    }
    const remaining = list.filter((entry) => entry.id !== imageId)
    if (remaining.length === 0) delete active.answerImages[questionId]
    else active.answerImages[questionId] = remaining
    this.persist(sessionId, state)
    return { exam: this.publicState(sessionId), removed: true }
  }

  /**
   * Read one answer image through the authenticated browser route.
   * @returns `{image, bytes}`; throws when the round/question/image does not exist.
   */
  readAnswerImage(sessionId, roundId, questionId, imageId) {
    this.requireSessionId(sessionId)
    const state = this.load(sessionId)
    const round = state.rounds.find((entry) => entry.id === roundId)
    if (round === undefined) throw new ExamError('找不到图片所属的轮次', 404, 'EXAM_ROUND_NOT_FOUND')
    const list = isRecord(round.answerImages) && Array.isArray(round.answerImages[questionId]) ? round.answerImages[questionId] : []
    const image = list.find((entry) => entry.id === imageId)
    if (image === undefined) throw new ExamError('找不到这张答案图片', 404, 'EXAM_IMAGE_NOT_FOUND')
    const dir = path.resolve(this.answerImagesDirFor(sessionId, roundId, questionId))
    const target = path.resolve(dir, image.storedName)
    if (path.dirname(target) !== dir) throw new ExamError('答案图片路径无效', 500, 'EXAM_IMAGE_PATH')
    try {
      return { image, bytes: fs.readFileSync(target) }
    } catch (error) {
      throw new ExamError(`读取答案图片失败：${errorText(error)}`, 404, 'EXAM_IMAGE_MISSING')
    }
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
      limits: {
        answerImageBytes: this.maxAnswerImageBytes,
        answerImagesPerQuestion: MAX_ANSWER_IMAGES_PER_QUESTION,
        textAnswerChars: MAX_TEXT_ANSWER_CHARS,
      },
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
    if (active !== undefined && active.status === 'submitted' && (active.result?.pendingCount ?? 0) > 0) {
      throw new ExamError(
        `第 ${active.number} 轮还有 ${active.result.pendingCount} 道 AI 批改题尚未评分。请先调用 exam_query_answers 查看这些题，再用 exam_grade_answers 完成评分，之后才能开启下一轮。`,
        409,
        'EXAM_GRADING_PENDING',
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
      answerImages: {},
      aiGrades: {},
      explanations: {},
      explanationRequests: {},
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
        answeredCount: round.questions.filter((question) => {
          const images = gradingOf(question) === 'ai' && isRecord(round.answerImages) && Array.isArray(round.answerImages[question.id]) ? round.answerImages[question.id] : []
          return (round.answers?.[question.id] ?? '') !== '' || images.length > 0
        }).length,
        notified: round.notified === true,
      }
      if (round.status === 'submitted') {
        row.submittedAt = round.submittedAt
        row.rawScore = round.result.rawScore
        row.weightedScore = round.result.weightedScore
        row.pendingCount = round.result.pendingCount ?? 0
        row.partialCount = round.result.partialCount ?? 0
        row.gradingStatus = round.result.gradingStatus ?? ((round.result.pendingCount ?? 0) > 0 ? 'pending' : 'complete')
        row.explanationCount = isRecord(round.explanations) ? Object.keys(round.explanations).length : 0
        row.explanationPendingCount = isRecord(round.explanationRequests) ? Object.keys(round.explanationRequests).length : 0
        row.intent = round.intent
      }
      return row
    })
    let guidance
    if (active === undefined) {
      guidance = '尚未生成任何试卷。请读取当次规则与题库后调用 exam_generate 生成第 1 轮，并传入符合规则的 blueprint。'
    } else if (active.status === 'ready') {
      guidance = `第 ${active.number} 轮正在等待用户作答，不能重复生成；交卷后会自动通知你。`
    } else if ((active.result?.pendingCount ?? 0) > 0) {
      guidance = `第 ${active.number} 轮已交卷，仍有 ${active.result.pendingCount} 道 AI 批改题待评分；请先调用 exam_query_answers 查看 pending 题（文字、参考答案、评分标准与图片路径），再用 exam_grade_answers 提交 earned 和 feedback。` +
        '完成评分后再为所有 status 为 incorrect 或 partial 的错题以及 explanationPending=true 的请求题调用 exam_add_explanations。' +
        (active.intent === 'new_round' ? '解析写入后再调用 exam_generate 开启新一轮。' : '解析写入后再结合逐题反馈讲评。')
    } else if (isRecord(active.explanationRequests) && Object.keys(active.explanationRequests).length > 0) {
      const nums = Object.keys(active.explanationRequests).map((qid) => active.questions.find((question) => question.id === qid).number).sort((left, right) => left - right)
      guidance = `第 ${active.number} 轮已交卷，还有 ${nums.length} 道题的针对性解析待生成：第 ${nums.join('、')} 题。请调用 exam_query_answers 查看这些题的题干、作答与答案/参考要点（explanationPending=true），并用 exam_add_explanations 每题写入一条解析；错题 status 为 incorrect 或 partial，用户主动请求的正确/未答题仍需生成。` +
        (active.intent === 'new_round' ? '全部解析保存后再调用 exam_generate 开启新一轮。' : '全部解析保存后再完成讲评。')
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
    round.explanations = {}
    round.explanationRequests = {}
    round.result = gradeRound(round)
    reconcileWrongExplanationRequests(round, round.submittedAt)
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
   * `exam_grade_answers`: record AI grading for one or more answered
   * AI-graded text questions in a submitted round, then recompute the score.
   * Objective questions cannot be regraded through this method.
   * @param sessionId - calling Agent's Session id.
   * @param args - `{roundId?, grades:[{questionNumber, earned, feedback?}]}`.
   * @returns updated grading status, score summary and the graded items.
   */
  gradeAnswers(sessionId, args = {}) {
    this.requireSessionId(sessionId)
    if (!isRecord(args)) reject('exam_grade_answers 的参数必须是对象')
    const state = this.load(sessionId)
    let round
    if (args.roundId !== undefined && args.roundId !== null && args.roundId !== '') {
      if (typeof args.roundId !== 'string') reject('roundId 必须是字符串')
      round = state.rounds.find((entry) => entry.id === args.roundId)
      if (round === undefined) throw new ExamError(`找不到轮次 ${args.roundId}`, 404, 'EXAM_ROUND_NOT_FOUND')
    } else {
      round = this.activeRound(state)
      if (round === undefined) throw new ExamError('尚未生成任何试卷，无法批改', 404, 'EXAM_NO_ROUND')
    }
    if (round.status !== 'submitted') {
      throw new ExamError('只有用户交卷后，才能调用 exam_grade_answers 为 AI 批改题评分', 409, 'EXAM_NOT_SUBMITTED')
    }
    if (!Array.isArray(args.grades) || args.grades.length === 0 || args.grades.length > MAX_QUESTIONS) {
      reject(`grades 必须是包含 1–${MAX_QUESTIONS} 项的评分数组`)
    }
    const grades = isRecord(round.aiGrades) ? { ...round.aiGrades } : {}
    const seen = new Set()
    const touched = []
    const now = new Date().toISOString()
    for (let index = 0; index < args.grades.length; index += 1) {
      const raw = args.grades[index]
      const where = `grades 第 ${index + 1} 项`
      if (!isRecord(raw)) reject(`${where}必须是对象`)
      if (!Number.isInteger(raw.questionNumber) || raw.questionNumber < 1 || raw.questionNumber > round.questions.length) {
        reject(`${where}的 questionNumber 必须是当前轮次的有效题号（1–${round.questions.length}）`)
      }
      const question = round.questions.find((entry) => entry.number === raw.questionNumber)
      if (question === undefined) throw new ExamError(`找不到第 ${raw.questionNumber} 题`, 404, 'EXAM_QUESTION_NOT_FOUND')
      if (seen.has(question.id)) reject(`${where}重复提交了第 ${question.number} 题的评分`)
      seen.add(question.id)
      if (gradingOf(question) !== 'ai') {
        throw new ExamError(`第 ${question.number} 题由程序自动评分，不能用 exam_grade_answers 改分；只能批改 grading:"ai" 的填空题/长文本题`, 400, 'EXAM_NOT_AI_GRADED')
      }
      const earned = finiteNumber(raw.earned)
      if (earned === undefined || earned < 0 || earned > question.points) {
        reject(`第 ${question.number} 题的 earned 必须是 0–${question.points} 之间的数字`)
      }
      let feedback = ''
      if (raw.feedback !== undefined && raw.feedback !== null) {
        if (typeof raw.feedback !== 'string') reject(`第 ${question.number} 题的 feedback 必须是字符串`)
        feedback = raw.feedback.replace(/\r\n?/gu, '\n').trim()
        if (feedback.length > MAX_FEEDBACK_CHARS) reject(`第 ${question.number} 题的 feedback 不能超过 ${MAX_FEEDBACK_CHARS} 字符`)
      }
      const userAnswer = round.answers[question.id] ?? ''
      const images = isRecord(round.answerImages) && Array.isArray(round.answerImages[question.id]) ? round.answerImages[question.id] : []
      if (userAnswer === '' && images.length === 0) {
        throw new ExamError(`第 ${question.number} 题未作答（无文字且无图片），无需由 AI 给分，请保持 blank`, 400, 'EXAM_GRADE_BLANK')
      }
      grades[question.id] = { earned: roundTo(earned, 2), feedback, gradedAt: now }
      touched.push(question.id)
    }
    round.aiGrades = grades
    round.result = gradeRound(round)
    reconcileWrongExplanationRequests(round, now)
    this.persist(sessionId, state)
    const result = round.result
    return {
      ok: true,
      roundId: round.id,
      roundNumber: round.number,
      gradingStatus: result.gradingStatus,
      pendingCount: result.pendingCount,
      pendingQuestionNumbers: Object.entries(result.items).filter(([, item]) => item.status === 'pending')
        .map(([qid]) => round.questions.find((question) => question.id === qid).number),
      graded: touched.map((qid) => ({ questionNumber: round.questions.find((question) => question.id === qid).number, ...result.items[qid] })),
      score: {
        rawScore: result.rawScore,
        rawMax: result.rawMax,
        weightedScore: result.weightedScore,
        weightedMax: result.weightedMax,
        weightPercent: result.weightPercent,
        accuracyPercent: result.accuracyPercent,
        correctCount: result.correctCount,
        partialCount: result.partialCount,
        incorrectCount: result.incorrectCount,
        blankCount: result.blankCount,
        pendingCount: result.pendingCount,
      },
    }
  }

  /**
   * `exam_add_explanations`: save one targeted explanation per wrong question,
   * or per question the user explicitly requested. At least one explanation
   * is required; batches are validated fully before any are persisted.
   * @param sessionId - calling Agent's Session id.
   * @param args - `{roundId?, explanations:[{questionNumber, explanation}]}`.
   * @returns saved explanation summaries and remaining user requests.
   */
  addExplanations(sessionId, args = {}) {
    this.requireSessionId(sessionId)
    if (!isRecord(args)) reject('exam_add_explanations 的参数必须是对象')
    const state = this.load(sessionId)
    let round
    if (args.roundId !== undefined && args.roundId !== null && args.roundId !== '') {
      if (typeof args.roundId !== 'string') reject('roundId 必须是字符串')
      round = state.rounds.find((entry) => entry.id === args.roundId)
      if (round === undefined) throw new ExamError(`找不到轮次 ${args.roundId}`, 404, 'EXAM_ROUND_NOT_FOUND')
    } else {
      round = this.activeRound(state)
      if (round === undefined) throw new ExamError('尚未生成任何试卷，无法写入题目解析', 404, 'EXAM_NO_ROUND')
    }
    if (round.status !== 'submitted') {
      throw new ExamError('只有用户交卷后才能调用 exam_add_explanations 写入错题解析', 409, 'EXAM_NOT_SUBMITTED')
    }
    if (!Array.isArray(args.explanations) || args.explanations.length === 0 || args.explanations.length > MAX_QUESTIONS) {
      reject(`explanations 必须是包含 1–${MAX_QUESTIONS} 项的数组`)
    }
    const saved = isRecord(round.explanations) ? { ...round.explanations } : {}
    const requests = isRecord(round.explanationRequests) ? { ...round.explanationRequests } : {}
    const touched = []
    const seen = new Set()
    const now = new Date().toISOString()
    for (let index = 0; index < args.explanations.length; index += 1) {
      const raw = args.explanations[index]
      const where = `explanations 第 ${index + 1} 项`
      if (!isRecord(raw)) reject(`${where}必须是对象`)
      if (!Number.isInteger(raw.questionNumber) || raw.questionNumber < 1 || raw.questionNumber > round.questions.length) {
        reject(`${where}的 questionNumber 必须是当前轮次的有效题号（1–${round.questions.length}）`)
      }
      const question = round.questions.find((entry) => entry.number === raw.questionNumber)
      if (question === undefined) throw new ExamError(`找不到第 ${raw.questionNumber} 题`, 404, 'EXAM_QUESTION_NOT_FOUND')
      if (seen.has(question.id)) reject(`${where}重复提交了第 ${question.number} 题的解析`)
      seen.add(question.id)
      if (typeof raw.explanation !== 'string') reject(`第 ${question.number} 题的 explanation 必须是字符串`)
      const explanation = raw.explanation.replace(/\r\n?/gu, '\n').trim()
      if (explanation === '') reject(`第 ${question.number} 题的 explanation 不能为空`)
      if (explanation.length > MAX_EXPLANATION_CHARS) reject(`第 ${question.number} 题的 explanation 不能超过 ${MAX_EXPLANATION_CHARS} 字符`)
      const status = round.result?.items?.[question.id]?.status
      const wrong = WRONG_EXPLANATION_STATUSES.includes(status)
      const requested = requests[question.id] !== undefined
      const existing = saved[question.id]
      if (!wrong && !requested && existing?.source !== 'manual') {
        throw new ExamError(
          `第 ${question.number} 题当前状态为 ${status ?? 'unknown'}，并非错题，也没有用户点击的解析请求；只能为 status 为 incorrect/partial 的错题或 explanationPending 的请求题生成解析`,
          400,
          'EXAM_EXPLANATION_NOT_REQUESTED',
        )
      }
      const source = wrong ? 'wrong' : 'manual'
      saved[question.id] = { text: explanation, source, updatedAt: now }
      delete requests[question.id]
      touched.push({ questionNumber: question.number, source, characters: explanation.length, updatedAt: now })
    }
    round.explanations = saved
    round.explanationRequests = requests
    this.persist(sessionId, state)
    const remaining = Object.keys(requests).map((qid) => round.questions.find((question) => question.id === qid).number).sort((left, right) => left - right)
    return {
      ok: true,
      roundId: round.id,
      roundNumber: round.number,
      saved: touched,
      savedCount: touched.length,
      remainingRequestNumbers: remaining,
      message: remaining.length === 0 ? '解析已保存到试卷回顾区域。' : `已保存 ${touched.length} 条解析；仍有 ${remaining.length} 道题的解析待生成：第 ${remaining.join('、')} 题。`,
    }
  }

  /**
   * Browser-only action: mark a correct/blank question as awaiting an AI
   * explanation, then wake/steer the live Agent to generate it. Request state
   * is persisted so an offline Agent receives it when resumed.
   * @param sessionId - owning Session id.
   * @param roundId - submitted active round id.
   * @param questionNumber - requested question number.
   * @returns updated public exam and delivery receipt.
   */
  requestExplanation(sessionId, roundId, questionNumber) {
    this.requireSessionId(sessionId)
    if (typeof roundId !== 'string' || roundId.trim() === '') reject('需要 roundId')
    if (!Number.isInteger(questionNumber) || questionNumber < 1) reject('questionNumber 必须是有效的正整数题号')
    const state = this.load(sessionId)
    const active = this.activeRound(state)
    const round = state.rounds.find((entry) => entry.id === roundId)
    if (round === undefined) throw new ExamError(`找不到轮次 ${roundId}`, 404, 'EXAM_ROUND_NOT_FOUND')
    if (active?.id !== round.id) throw new ExamError(`试卷已更新，当前轮次为 ${active?.id ?? '无'}，不能为旧轮次请求解析；历史解析仍保留`, 409, 'EXAM_ROUND_CHANGED')
    if (round.status !== 'submitted') throw new ExamError('只有交卷后才能在逐题回顾中请求 AI 解析', 409, 'EXAM_NOT_SUBMITTED')
    const question = round.questions.find((entry) => entry.number === questionNumber)
    if (question === undefined) throw new ExamError(`找不到第 ${questionNumber} 题`, 404, 'EXAM_QUESTION_NOT_FOUND')
    if (round.result?.items?.[question.id]?.status === 'pending') {
      throw new ExamError(`第 ${questionNumber} 题仍在等待 AI 批改评分，请先完成评分再生成解析`, 409, 'EXAM_EXPLANATION_AFTER_GRADING')
    }
    if (!isRecord(round.explanations)) round.explanations = {}
    if (!isRecord(round.explanationRequests)) round.explanationRequests = {}
    if (round.explanations[question.id] !== undefined) {
      return { exam: this.publicState(sessionId), requested: false, alreadyRequested: false, alreadyExplained: true, woken: false, wakeMode: 'already-explained' }
    }
    let requested = false
    if (round.explanationRequests[question.id] === undefined) {
      round.explanationRequests[question.id] = { requestedAt: new Date().toISOString(), source: 'manual', notified: false }
      requested = true
      this.persist(sessionId, state)
    }
    let wake = { woken: false, wakeMode: 'already-notified' }
    if (round.notified !== true) wake = this.wakeRound(sessionId, round.id)
    const dispatch = this.dispatchExplanationRequests(sessionId, round.id)
    return {
      exam: this.publicState(sessionId),
      requested,
      alreadyRequested: !requested,
      alreadyExplained: false,
      woken: dispatch.woken || wake.woken,
      wakeMode: dispatch.wakeMode !== 'none' ? dispatch.wakeMode : wake.wakeMode,
    }
  }

  /**
   * Deliver pending manual explanation requests once for each live Agent turn.
   * Automatic wrong-item requests are already covered by the submission wake.
   * @param sessionId - owning Session id.
   * @param roundId - submitted round id.
   * @returns dispatch result.
   */
  dispatchExplanationRequests(sessionId, roundId) {
    const state = this.load(sessionId)
    const round = state.rounds.find((entry) => entry.id === roundId)
    if (round === undefined || round.status !== 'submitted' || !isRecord(round.explanationRequests)) return { woken: false, wakeMode: 'none' }
    const entries = Object.entries(round.explanationRequests)
      .filter(([, request]) => isRecord(request) && request.source === 'manual' && request.notified !== true)
    if (entries.length === 0) return { woken: false, wakeMode: 'none' }
    const agent = this.liveAgent(sessionId)
    if (agent === undefined) return { woken: false, wakeMode: 'deferred' }
    const numbers = entries.map(([qid]) => round.questions.find((question) => question.id === qid).number).sort((left, right) => left - right)
    const wasRunning = agent.status === 'running'
    try {
      agent.steer({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text: buildExplanationRequestPrompt(round, numbers) }],
        source: { kind: 'dsh-exam', event: 'explanation-requested', roundId: round.id, questionNumbers: numbers },
      })
    } catch (error) {
      this.ctx?.logger?.warn?.(`dsh-exam: 解析请求已保存，但通知 AI 失败：${errorText(error)}`)
      return { woken: false, wakeMode: 'failed', error: errorText(error) }
    }
    const at = new Date().toISOString()
    for (const [qid, request] of entries) {
      round.explanationRequests[qid] = { ...request, notified: true, notifiedAt: at }
    }
    this.persist(sessionId, state)
    return { woken: true, wakeMode: wasRunning ? 'steer' : 'start' }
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
      if (round.status === 'submitted') this.dispatchExplanationRequests(sessionId, round.id)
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
    const allImages = isRecord(round.answerImages) ? round.answerImages : {}
    for (const question of round.questions) {
      if (numbers !== undefined && !numbers.has(question.number)) continue
      const mode = modeOf(question)
      const grading = gradingOf(question)
      const userAnswer = round.answers[question.id] ?? ''
      const images = grading === 'ai' && Array.isArray(allImages[question.id]) ? allImages[question.id] : []
      const isAnswered = userAnswer !== '' || images.length > 0
      const resultItem = submitted ? round.result?.items?.[question.id] : undefined
      if (args.onlyIncorrect === true) {
        if (resultItem === undefined || !['incorrect', 'partial'].includes(resultItem.status)) continue
      }
      const item = {
        number: question.number,
        id: question.id,
        type: question.type,
        mode,
        grading,
        typeLabel: question.label ?? defaultLabelFor(question.type, mode),
        points: question.points,
        userAnswer,
        answered: isAnswered,
        status: submitted ? (resultItem?.status ?? (isAnswered ? 'incorrect' : 'blank')) : 'ungraded',
      }
      if (submitted) {
        if (grading === 'ai') {
          if (question.referenceAnswer !== undefined) item.referenceAnswer = question.referenceAnswer
          if (question.rubric !== undefined) item.rubric = question.rubric
          if (resultItem?.feedback !== undefined) item.feedback = resultItem.feedback
          if (resultItem?.gradedAt !== undefined) item.gradedAt = resultItem.gradedAt
          item.isCorrect = item.status === 'pending' ? null : item.status === 'correct'
          item.images = images.map((image) => ({ ...publicImageDescriptor(image), path: image.path }))
        } else {
          item.correctAnswer = question.answer
          item.isCorrect = item.status === 'correct'
        }
        item.earned = resultItem?.earned ?? 0
        const savedExplanation = isRecord(round.explanations) ? round.explanations[question.id] : undefined
        item.explanationPending = isRecord(round.explanationRequests) && round.explanationRequests[question.id] !== undefined
        if (isRecord(savedExplanation) && typeof savedExplanation.text === 'string') {
          item.explanation = savedExplanation.text
          item.explanationSource = savedExplanation.source === 'wrong' ? 'wrong' : 'manual'
          item.explanationUpdatedAt = savedExplanation.updatedAt
          item.explanationPending = false
        }
      } else if (images.length > 0) {
        item.imageCount = images.length
      }
      if (includePrompt) item.stem = question.stem
      if (typeof question.sourceId === 'string') item.sourceId = question.sourceId
      items.push(item)
    }
    const answeredCount = round.questions.filter((question) => {
      const attached = isRecord(round.answerImages) && Array.isArray(round.answerImages[question.id]) ? round.answerImages[question.id] : []
      return (round.answers[question.id] ?? '') !== '' || (gradingOf(question) === 'ai' && attached.length > 0)
    }).length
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
        partialCount: round.result.partialCount ?? 0,
        incorrectCount: round.result.incorrectCount,
        blankCount: round.result.blankCount,
        pendingCount: round.result.pendingCount ?? 0,
        gradedCount: round.result.gradedCount ?? (round.questions.length - (round.result.pendingCount ?? 0)),
        gradingStatus: round.result.gradingStatus ?? ((round.result.pendingCount ?? 0) > 0 ? 'pending' : 'complete'),
        byType: round.result.byType,
      }
      report.notes = [
        '评分规则：自动评分题中，单选/判断/多选按字母全对得分（多选少选、多选、错选不得分），grading="auto" 的填空题按规范化文本精确匹配。',
        'grading="ai" 的填空题/长文本题由你根据题干、referenceAnswer（可为空）、rubric 与用户文字/图片评分，可给部分分（0 到 points）；未评分前 status="pending"，当前总分仅计已得分。',
        `最终成绩 = 原始分 × ${round.weightPercent}%。`,
        '错题针对性解析：对每个 status 为 incorrect 或 partial 的题，以及 explanationPending=true（用户主动请求，可能是正确题或未答题）的题，调用 exam_add_explanations 各写入一条 explanation；每条应解释为什么错/对、正确思路、关键概念与避错方法，不能只复述答案。已保存解析可从本工具的 explanation 字段核对。',
      ]
      if ((round.result.pendingCount ?? 0) > 0) {
        report.notes.unshift(`仍有 ${round.result.pendingCount} 道已作答的 AI 批改题待评分。请查看 pending 题的 userAnswer、referenceAnswer、rubric、images 路径，并用 exam_grade_answers 提交 earned 与 feedback。`)
      }
    } else {
      report.notes = [
        '本轮尚未交卷：这里只显示已保存的作答进度，不提供正确答案。',
        '请等待用户在模考页面交卷；交卷后你会被唤醒，并可再次查询完整判定。',
      ]
    }
    if (args.onlyIncorrect === true) report.notes.push('已按 onlyIncorrect=true 仅返回已评分为 incorrect 或 partial 的题；未答题、待 AI 批改题与答对题不包含在内。')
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
      { path: '/dsh-exam/answer-images', handler: (request, response) => this.handleAnswerImages(request, response) },
      { path: '/dsh-exam/explain', handler: (request, response) => this.handleExplain(request, response) },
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

  /**
   * Cookie-authenticated browser action for the per-question
   * "generate explanation" button. The model never receives this route.
   */
  async handleExplain(request, response) {
    if (this.rejectUnauthorized(request, response)) return
    if (request.method !== 'POST') return sendJson(response, 405, { ok: false, error: '仅支持 POST', code: 'EXAM_METHOD' })
    try {
      const body = await readJsonBody(request)
      const receipt = this.requestExplanation(body.sessionId, body.roundId, body.questionNumber)
      return sendJson(response, 200, { ok: true, ...receipt })
    } catch (error) {
      return this.sendError(response, error instanceof ExamError ? error.status : 500, error)
    }
  }

  /**
   * Authenticated answer-image routes.
   * GET returns the original bytes when imageId is supplied.
   * POST uploads raw bytes with roundId, questionId and name query parameters.
   * DELETE removes an image with roundId, questionId and imageId query parameters.
   */
  async handleAnswerImages(request, response) {
    if (this.rejectUnauthorized(request, response)) return
    try {
      const url = new URL(request.url ?? '/dsh-exam/answer-images', 'http://127.0.0.1')
      const sessionId = url.searchParams.get('sessionId') ?? ''
      const roundId = url.searchParams.get('roundId') ?? ''
      const questionId = url.searchParams.get('questionId') ?? ''
      const imageId = url.searchParams.get('imageId') ?? ''
      if (request.method === 'GET') {
        if (imageId === '') return sendJson(response, 400, { ok: false, error: '需要 imageId', code: 'EXAM_IMAGE_REQUIRED' })
        const { image, bytes } = this.readAnswerImage(sessionId, roundId, questionId, imageId)
        response.statusCode = 200
        response.setHeader('content-type', image.mime)
        response.setHeader('content-length', String(bytes.length))
        response.setHeader('cache-control', 'private, no-store')
        response.setHeader('x-content-type-options', 'nosniff')
        response.end(bytes)
        return
      }
      if (request.method === 'POST') {
        const buffer = await readBinaryBody(request, this.maxAnswerImageBytes, 'EXAM_IMAGE_TOO_LARGE')
        const result = this.addAnswerImage(sessionId, roundId, questionId, url.searchParams.get('name') ?? '', buffer)
        return sendJson(response, 201, { ok: true, ...result })
      }
      if (request.method === 'DELETE') {
        const result = this.removeAnswerImage(sessionId, roundId, questionId, imageId)
        return sendJson(response, 200, { ok: true, ...result })
      }
      return sendJson(response, 405, { ok: false, error: '仅支持 GET、POST 或 DELETE', code: 'EXAM_METHOD' })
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
export function readBinaryBody(request, maxBytes = MAX_UPLOAD_BYTES, tooLargeCode = 'EXAM_UPLOAD_TOO_LARGE') {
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
      fail(new ExamError(`单个文件不能超过 ${Math.round(maxBytes / 1024 / 1024)} MiB`, 413, tooLargeCode))
      return
    }
    request.on('data', (chunk) => {
      if (settled) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      bytes += buffer.length
      if (bytes > maxBytes) {
        chunks.length = 0
        request.resume?.()
        fail(new ExamError(`单个文件不能超过 ${Math.round(maxBytes / 1024 / 1024)} MiB`, 413, tooLargeCode))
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
