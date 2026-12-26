// SPDX-License-Identifier: LicenseRef-OIHS-1.3
// Copyright (c) 2026 HiBer2007. Licensed under the OIHS 1.3 Limited Open-Source License; see LICENSE and LICENSE.CN.

/**
 * dsh-exam — Agent-preset tools.
 *
 * Mounted only by the `exam` preset declared in cordis.patch.yml. The five
 * tools cover generating a paper, reading its status, inspecting the user's
 * answer sheet, recording AI grades for subjective text questions, and saving
 * targeted per-question explanations after submission. Saving and submitting
 * answers belong to the person in the authenticated exam page.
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
 * @returns the five model-facing tool definitions.
 */
export function toolDefinitions(exam) {
  if (exam === undefined || exam === null) throw new Error('dsh-exam: the exam service is unavailable')
  const generate = {
    name: 'exam_generate',
    description:
      'Validate and publish a model-authored mock exam to this Session\'s exam page. ' +
      'Question types, counts, order, raw points, and weight are NOT fixed: read the rules for this exam, then send a blueprint describing each section. ' +
      'Supported response modes: "single" (one correct option letter), "multiple" (two or more correct letters, all-or-nothing), ' +
      '"boolean" (no options, answer "Y" or "N"), and "text" (fill-in or free-response). ' +
      'For text, grading:"auto" (the default) requires a fixed answer and is checked by normalized exact match. ' +
      'For fill-in/long-text questions without a fixed answer that AI should grade, use mode:"text" with grading:"ai" on the blueprint section (or on each question). ' +
      'AI-graded text accepts optional answer/referenceAnswer as a reference and rubric as criteria, long multi-paragraph answers up to 100000 characters, and by default multiple answer images. ' +
      'Set allowImages:false only when an AI-graded question should not accept pictures. After submission, AI must grade answered AI text questions with exam_grade_answers and may award partial credit. ' +
      'Type keys may be any safe short label such as single, multiple, judgment, fill or a custom key; use mode to define how it is answered. ' +
      'Default weight is 100 (raw score × 100%, no conversion); send a lower weightPercent only when this exam\'s rules specify conversion. Default raw points are 1 unless the blueprint section or question supplies points. ' +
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
          description: 'Final-score percentage applied to the raw score, 1–100. Default 100 means no conversion (raw score equals final score). Send a lower value only when this exam\'s rules explicitly specify conversion.',
        },
        blueprint: {
          type: 'array',
          minItems: 1,
          maxItems: 30,
          description:
            'Section rules in display order. Sum of counts must equal questions.length. Each {type, label, mode, count, points?}: ' +
            'type is the key used by each question; mode is single | multiple | boolean | text; grading is optional auto | ai (ai is allowed only for text and means AI grades long/free-response answers without requiring a fixed answer); label is shown in the UI; ' +
            'count is how many questions of this type; points is optional default raw points for the section. ' +
            'Required for command-level validation whenever the user specified types, counts, or scoring.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'count'],
            properties: {
              type: { type: 'string', description: 'Type key, e.g. "single", "multiple", "judgment", "fill", or a custom short key.' },
              label: { type: 'string', description: 'Human-readable section label shown on the exam page, e.g. "单项选择题".' },
              mode: { type: 'string', enum: ['single', 'multiple', 'boolean', 'text'], description: 'Answer-entry mode; text supports both exact auto grading and AI grading.' },
              grading: { type: 'string', enum: ['auto', 'ai'], description: 'For text sections: "auto" (default) is exact-match with a fixed answer; "ai" lets AI grade long-form and/or image answers after submission. Omit for other modes.' },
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
            required: ['type', 'stem'],
            properties: {
              type: { type: 'string', description: 'Must match a blueprint type key; when blueprint is omitted, single/multiple/judgment are inferred.' },
              mode: { type: 'string', enum: ['single', 'multiple', 'boolean', 'text'], description: 'Optional when the type name already implies its mode.' },
              grading: { type: 'string', enum: ['auto', 'ai'], description: 'Optional grading override for text: "ai" makes this an AI-graded fill/long-answer question. When the blueprint section already says grading:"ai", omit.' },
              stem: { type: 'string', description: 'Question stem, non-empty.' },
              options: {
                type: 'array',
                items: { type: 'string' },
                description: 'Required for single/multiple: ordered option texts for A, B, C…; omit for boolean/text.',
              },
              answer: {
                type: 'string',
                description: 'single: one letter e.g. "D"; multiple: all correct letters e.g. "ACD"; boolean: "Y" or "N"; auto text: required exact-match answer string; AI-graded text: optional reference answer / key points (may be omitted when there is no fixed answer).',
              },
              referenceAnswer: { type: 'string', description: 'For grading:"ai" text only: optional reference answer, key points or outline. Do not treat it as the only acceptable wording.' },
              rubric: { type: 'string', description: 'For grading:"ai" text only: optional scoring criteria / rubric for partial or full credit, at most 16000 characters.' },
              allowImages: { type: 'boolean', description: 'For grading:"ai" text only: whether the user may attach images to the answer (default true). Set false to allow text only.' },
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
      'After the user submits on the exam page this returns raw and weighted score, counts, type breakdown, blueprint details, and per-question answers. ' +
      'Auto-graded items include correctAnswer. AI-graded text items (grading:"ai") include userAnswer, optional referenceAnswer/rubric, images with local Host paths, status pending/correct/partial/incorrect/blank, earned and feedback. ' +
      'Status pending means AI grading is required via exam_grade_answers; the returned score is provisional until pendingCount is 0. ' +
      'Each submitted item also reports explanationPending and any saved explanation. explanationPending=true identifies wrong/partial items needing a targeted explanation or questions the user explicitly asked to explain; save those with exam_add_explanations. ' +
      'Pending items are not returned by onlyIncorrect. ' +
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
        onlyIncorrect: { type: 'boolean', description: 'After submission, return only graded incorrect or partial variants. Blank, pending AI grading and correct items are excluded.' },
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
      'notified flag, scores, pendingCount/gradingStatus, explanationPendingCount, and per-type blueprint. If pendingCount > 0, grade those questions first; if explanationPendingCount > 0 after grading, call exam_query_answers and save targeted explanations with exam_add_explanations. Use it to decide whether to grade, explain, review the current sheet, or generate a new round.',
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

  const grade = {
    name: 'exam_grade_answers',
    description:
      'Record your professional grading for answered AI-graded text questions (grading:"ai") after the user has submitted. ' +
      'First inspect pending questions with exam_query_answers; read the full multi-paragraph userAnswer, optional referenceAnswer and rubric, and inspect every images path with an available image/file tool before judging. ' +
      'Award earned between 0 and that question\'s points, including partial credit; include specific constructive feedback explaining the score. ' +
      'This tool persists scores and feedback, recomputes raw/weighted totals and updates the exam page. Only AI-graded text questions can be graded; never regrade objective items, invent answers, or award points to blank questions. ' +
      'You may call again to grade remaining pending questions or revise your own AI grade. When pendingCount reaches 0 the round is fully graded. Newly wrong/partial AI items become pending explanation requests; call exam_query_answers to refresh statuses and use exam_add_explanations for every wrong/partial item (and any user-requested explanationPending item) before finishing the review or generating a new round.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['grades'],
      properties: {
        roundId: { type: 'string', description: 'Submitted round id such as "r1". Omit for the current round.' },
        grades: {
          type: 'array',
          minItems: 1,
          maxItems: 500,
          description: 'Grades to apply. Each question number may appear at most once per call; submit batches until pendingCount is 0.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['questionNumber', 'earned'],
            properties: {
              questionNumber: { type: 'integer', minimum: 1, maximum: 500, description: '1-based number of an answered AI-graded text question.' },
              earned: { type: 'number', minimum: 0, description: 'Points awarded, from 0 to that question\'s points. Decimals are allowed; partial credit is supported.' },
              feedback: { type: 'string', maxLength: 8000, description: 'Per-question feedback shown to the user: what was correct, missing or wrong, and how to improve.' },
            },
          },
        },
      },
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: `${value.gradingStatus === 'complete' ? `AI 批改已完成，当前原始分 ${value.score.rawScore}/${value.score.rawMax}，折后 ${value.score.weightedScore}/${value.score.weightedMax}。` : `已保存评分；仍有 ${value.pendingCount} 道 AI 批改题待评分，请继续查询并批改。`}\n${JSON.stringify(value, null, 2)}` }],
    },
    async execute(args, exec) {
      return exam.gradeAnswers(sessionOf(exec), args ?? {})
    },
  }

  const explain = {
    name: 'exam_add_explanations',
    description:
      'Save one targeted per-question explanation for the review area after the user has submitted. ' +
      'You MUST use this for every wrong question (status "incorrect" or "partial") when reviewing/grading, and for every item with explanationPending=true, which includes correct or blank questions the user explicitly asked to explain from the page button. ' +
      'First call exam_query_answers for the stems, user text/image answers, correctAnswer or referenceAnswer/rubric; inspect images with available tools. ' +
      'Write an explanation specific to this question and this user\'s answer: why the answer is wrong or right, the reasoning for the correct approach, key distinctions, and how to avoid the mistake. Do not merely repeat the answer key or generic advice. Preserve readable paragraphs/newlines. ' +
      'Only submitted rounds can receive explanations. Questions that are neither wrong/partial nor user-requested are rejected. Existing saved explanations are replaced when you submit a revision; each question has at most one explanation. ' +
      'The page shows a spinner while a request exists and replaces it with your saved explanation automatically, with no need to re-submit the exam.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['explanations'],
      properties: {
        roundId: { type: 'string', description: 'Submitted round id such as "r1". Omit for the current round.' },
        explanations: {
          type: 'array',
          minItems: 1,
          maxItems: 500,
          description: 'Explanations to save. Each questionNumber may appear once per call; batch every wrong/requested question where practical.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['questionNumber', 'explanation'],
            properties: {
              questionNumber: { type: 'integer', minimum: 1, maximum: 500, description: '1-based number of a wrong/partial question or an explanationPending question in the submitted round.' },
              explanation: { type: 'string', minLength: 1, maxLength: 16000, description: 'One targeted explanation displayed beneath that question in review. Explain why and how, not just the final answer; paragraphs and newlines are preserved.' },
            },
          },
        },
      },
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: `${value.message}\n${JSON.stringify(value, null, 2)}` }],
    },
    async execute(args, exec) {
      return exam.addExplanations(sessionOf(exec), args ?? {})
    },
  }

  return [generate, query, status, grade, explain]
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
