// SPDX-License-Identifier: LicenseRef-OIHS-1.3
// Copyright (c) 2026 HiBer2007. Licensed under the OIHS 1.3 Limited Open-Source License; see LICENSE and LICENSE.CN.

/**
 * dsh-exam — Agent-preset tools.
 *
 * Mounted only by the `exam` preset declared in cordis.patch.yml. The three
 * tools cover generating a paper, reading its status, and inspecting the
 * user's answer sheet. Saving and submitting answers belong to the person in
 * the authenticated exam page and are deliberately not model-callable.
 */

export const name = 'dsh-exam-tools'

export const inject = ['tools', 'exam']

/** @param ctx - calling ToolRunContext. @returns calling Session id. */
function sessionOf(ctx) {
  const id = ctx?.agent?.session?.id ?? ctx?.agent?.id
  if (typeof id !== 'string' || id === '') {
    throw new Error('此工具只能在 dsh-exam 模考会话内调用；当前没有可识别的调用会话')
  }
  return id
}

/** @param value - tool result. @returns readable JSON text block. */
function renderJson(value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

/**
 * @param exam - the Host `exam` service.
 * @returns the three model-facing tool definitions.
 */
export function toolDefinitions(exam) {
  if (exam === undefined || exam === null) throw new Error('dsh-exam: the exam service is unavailable')
  const generate = {
    name: 'exam_generate',
    description:
      'Validate and publish a model-authored mock exam to this Session\'s exam page. ' +
      'Question types, counts, order, raw points, and weight are NOT fixed: read the rules for this exam, then send a blueprint describing each section. ' +
      'Supported response modes: "single" (one correct option letter), "multiple" (two or more correct letters, all-or-nothing), ' +
      '"boolean" (no options, answer "Y" or "N"), and "text" (fill-in/short exact-match answer; ignores surrounding/collapsed whitespace and case). ' +
      'Type keys may be any safe short label such as single, multiple, judgment, fill or a custom key; use mode to define how it is answered. ' +
      'Default weight is 50 (raw score × 50%); default raw points are 1 unless the blueprint section or question supplies points. ' +
      'The model must read the user\'s question bank itself and pass real questions with verified answers; this tool does not read files. ' +
      'If blueprint is omitted the tool derives section counts from the questions, but when the user gave an explicit rule ALWAYS pass blueprint so the rule is enforced. ' +
      'After publication, tell the user in chat that the paper is ready on the exam page; never invent that the user has answered. ' +
      'If an earlier round is still awaiting answers the call is refused; if it was submitted, this creates and preserves the next round.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['questions'],
      properties: {
        title: {
          type: 'string',
          description: 'Short paper title shown on the exam page, at most 120 characters. Defaults to 模拟考试.',
        },
        weightPercent: {
          type: 'number',
          description: 'Final-score percentage applied to the raw score, 1–100. Default 50 means ×50%. Use the percentage from this exam\'s rules.',
        },
        blueprint: {
          type: 'array',
          minItems: 1,
          maxItems: 30,
          description:
            'Section rules in display order. Sum of counts must equal questions.length. Each {type, label, mode, count, points?}: ' +
            'type is the key used by each question; mode is single | multiple | boolean | text; label is shown in the UI; ' +
            'count is how many questions of this type; points is optional default raw points for the section. ' +
            'Required for command-level validation whenever the user specified types, counts, or scoring.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'count'],
            properties: {
              type: { type: 'string', description: 'Type key, e.g. "single", "multiple", "judgment", "fill", or a custom short key.' },
              label: { type: 'string', description: 'Human-readable section label shown on the exam page, e.g. "单项选择题".' },
              mode: { type: 'string', enum: ['single', 'multiple', 'boolean', 'text'], description: 'Answer-entry and automatic grading mode.' },
              count: { type: 'integer', minimum: 1, maximum: 500, description: 'Number of questions in this section.' },
              points: { type: 'number', description: 'Optional default raw points for each question in this section.' },
            },
          },
        },
        questions: {
          type: 'array',
          minItems: 1,
          maxItems: 500,
          description:
            'All questions in display order, grouped according to the blueprint. ' +
            'Copy stems and options faithfully from the bank; do not invent or alter correct answers.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'stem', 'answer'],
            properties: {
              type: { type: 'string', description: 'Must match a blueprint type key; when blueprint is omitted, single/multiple/judgment are inferred.' },
              mode: { type: 'string', enum: ['single', 'multiple', 'boolean', 'text'], description: 'Optional when the type name already implies its mode.' },
              stem: { type: 'string', description: 'Question stem, non-empty.' },
              options: {
                type: 'array',
                items: { type: 'string' },
                description: 'Required for single/multiple: ordered option texts for A, B, C…; omit for boolean/text.',
              },
              answer: {
                type: 'string',
                description: 'single: one letter e.g. "D"; multiple: all correct letters e.g. "ACD"; boolean: "Y" or "N"; text: exact-match answer string.',
              },
              points: { type: 'number', description: 'Raw points for this question; overrides blueprint section points, default 1.' },
              sourceId: { type: 'string', description: 'Original question-bank id (题号), for traceability.' },
            },
          },
        },
      },
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args, exec) {
      return exam.generate(sessionOf(exec), args)
    },
  }

  const query = {
    name: 'exam_query_answers',
    description:
      'Inspect the user\'s answer sheet for the current or a named round in this Session. ' +
      'After the user submits on the exam page this returns the authoritative raw and weighted score, counts, type breakdown, ' +
              'per-question userAnswer / correctAnswer / status (correct, incorrect, or blank), and blueprint type/mode details, which you should use for review. ' +
      'Before submission it returns only saved answers and progress, without correct answers. ' +
      'Answers are supplied by the exam page only; this tool cannot save or change them.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        roundId: { type: 'string', description: 'Round id such as "r1". Omit to use the current round.' },
        questionNumbers: {
          type: 'array',
          items: { type: 'integer', minimum: 1, maximum: 500 },
          description: 'Optional 1-based question numbers to return, e.g. [1, 51, 81]. Omit for all questions.',
        },
        onlyIncorrect: { type: 'boolean', description: 'After submission, return only questions the user answered incorrectly.' },
        includePrompt: { type: 'boolean', description: 'Include each question stem; default true.' },
      },
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => renderJson(value),
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      return exam.queryAnswers(sessionOf(exec), args ?? {})
    },
  }

  const status = {
    name: 'exam_get_status',
    description:
      'Read dsh-exam round history for this Session: active round, whether it is awaiting answers or submitted, ' +
      'notified flag, and scores for completed rounds. Use after submission to decide whether to review the current answer sheet ' +
      'or generate a new round with exam_generate.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: `${value.guidance}\n${JSON.stringify(value, null, 2)}` }],
    },
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      return exam.getStatus(sessionOf(exec))
    },
  }

  return [generate, query, status]
}

/**
 * Install the model-facing tools in the preset's scoped tool registry.
 * @param ctx - preset-scoped Cordis context.
 */
export function apply(ctx) {
  for (const definition of toolDefinitions(ctx.exam)) {
    ctx.effect(() => ctx.tools.register(definition), `dsh-exam: ${definition.name} tool`)
  }
}
