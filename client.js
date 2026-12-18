// SPDX-License-Identifier: LicenseRef-OIHS-1.2
// Copyright (c) 2026 HiBer2007. Private, source-available license; see LICENSE and LICENSE.CN.

/**
 * dsh-exam — browser half.
 *
 * In an `exam` Agent-preset Session the plugin takes over the main
 * `conversation` cell with the mock-exam page. Other presets are untouched.
 * "AI 对话" temporarily reveals the built-in chat for that Session, and a
 * Session-header action returns to the exam page. Answers are saved to the
 * Host through authenticated same-origin routes; submission is user-only.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-exam',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const ID = '@local/dsh-exam'
    const NS = 'dshExam'
    const PRESET = 'exam'
    const POLL_MS = 900
    const CLICK_COALESCE_MS = 350

    // ── copy ───────────────────────────────────────────────────────────────
    const zh = {
      'brand': 'dsh-exam',
      'brand.sub': '智能模考',
      'header.aiChat': 'AI 对话',
      'header.aiChatTitle': '打开 AI 对话，查看讲评或继续交流',
      'header.return': '返回模考',
      'header.returnTitle': '返回 dsh-exam 模考页面',
      'header.round': '第 ',
      'header.roundSuffix': ' 轮',
      'status.idle': '尚未开考',
      'status.ready': '作答中',
      'status.submitted': '已交卷',
      'status.generating': 'AI 出题中',
      'save.saving': '保存中…',
      'save.saved': '答案已保存',
      'save.error': '保存失败',
      'save.retry': '重试',
      'common.loading': '正在读取模考状态…',
      'common.retry': '重试',
      'common.error': '操作没有完成，请稍后再试。',
      'state.error': '无法读取模考状态',
      'empty.eyebrow': 'DSH-EXAM · 模拟考试',
      'empty.title': '准备好了，就开始一场模考',
      'empty.desc': 'AI 读取你提供的规则与题库，按固定蓝图组卷。你在本页作答，交卷后 AI 会被自动唤醒，查询你的答卷并继续本轮讲评或开启新一轮。',
      'empty.feature.rules': '题型、配比由当次规则决定',
      'empty.feature.bank': 'AI 直接读取题库组卷',
      'empty.feature.save': '自动保存与逐题回顾',
      'empty.feature.wake': '交卷后自动唤醒 AI',
      'empty.promptLabel': '给 AI 的出题说明',
      'empty.promptHint': '题型、题量、分值与权重以你提供的规则为准；可补充题库文件路径、章节范围或配比。',
      'empty.start': '让 AI 出题',
      'empty.starting': '正在通知 AI…',
      'empty.waitingTitle': 'AI 正在读取题库并组卷',
      'empty.waitingDesc': '100 道题需要一点时间。试卷发布后会自动出现在这里；也可以先打开 AI 对话查看进度。',
      'empty.step.read': '读取题库与规则',
      'empty.step.make': '校验 50 / 30 / 20 题型分布',
      'empty.step.publish': '发布到模考页面',
      'empty.remind': '再次提醒 AI 出题',
      'empty.askError': '通知 AI 出题失败：',
      'sheet.title': '答题卡',
      'sheet.progress': '作答进度',
      'sheet.answered': '已答 ',
      'sheet.unanswered': '未答 ',
      'sheet.current': '当前',
      'sheet.goQuestion': '跳到第 ',
      'sheet.qSuffix': ' 题',
      'sheet.answeredLabel': '已答',
      'sheet.unansweredLabel': '未答',
      'sheet.correctLabel': '答对',
      'sheet.wrongLabel': '答错',
      'exam.singleHint': '单选题：每题只有一个正确答案。',
      'exam.multipleHint': '多选题：选出所有正确答案，全对得分；少选、多选、错选均不得分。',
      'exam.judgmentHint': '判断题：请判断下列说法是否正确。',
      'exam.textHint': '填空题：请输入答案；自动判分忽略首尾空白、大小写与多余空格，内容需与标准答案一致。',
      'exam.type.single': '单选题',
      'exam.type.multiple': '多选题',
      'exam.type.judgment': '判断题',
      'exam.type.boolean': '判断题',
      'exam.type.text': '填空题',
      'exam.textPlaceholder': '请输入答案',
      'exam.textAria': '第 ',
      'exam.textAriaSuffix': ' 题的文本答案',
      'exam.points': ' 分',
      'exam.questionPrefix': '第 ',
      'exam.questionSuffix': ' 题',
      'exam.true': '正确',
      'exam.false': '错误',
      'exam.trueKey': 'Y',
      'exam.falseKey': 'N',
      'exam.yourChoice': '已选',
      'exam.prev': '上一题',
      'exam.next': '下一题',
      'exam.clear': '清除本题',
      'exam.submit': '交卷',
      'exam.submitPending': '正在交卷…',
      'exam.savedError': '答案未能保存：',
      'exam.loadError': '读取状态失败：',
      'exam.optionsAria': '选项 ',
      'review.legend.correct': '答对',
      'review.legend.wrong': '答错',
      'review.legend.blank': '未答',
      'review.hint': '逐题回顾：绿色为正确选项，红色为答错的选项；可点击右侧答题卡跳题。',
      'review.tagCorrect': '正确答案',
      'review.tagWrong': '你的选择',
      'review.tagMissed': '正确选项',
      'review.yourAnswer': '你的答案',
      'review.correctAnswer': '正确答案',
      'review.blank': '未作答',
      'review.correct': '答对',
      'review.incorrect': '答错',
      'review.blankStatus': '未答',
      'review.earned': '得分 ',
      'review.saveHint': '本轮答卷已锁定并归档。',
      'result.badge': '本轮已交卷',
      'result.thanks': '交卷成功，辛苦了',
      'result.final': '最终成绩',
      'result.raw': '原始分',
      'result.accuracy': '正确率',
      'result.answered': '已作答',
      'result.correct': '答对',
      'result.incorrect': '答错',
      'result.blank': '未答',
      'result.breakdown': '分题型统计',
      'result.colType': '题型',
      'result.colRight': '答对 / 题量',
      'result.colScore': '题型得分',
      'result.aiNotified': '已唤醒 AI 继续本轮讲评。点击「查看 AI 讲评」或右上角「AI 对话」查看回复。',
      'result.aiNewRound': '已交卷并唤醒 AI 开启新一轮。新试卷发布后会显示在这里，期间可打开 AI 对话。',
      'result.aiDeferred': '交卷已保存。AI 当前离线，会话恢复后会自动收到结束通知；也可以打开 AI 对话。',
      'result.aiFailed': '交卷已保存，但暂时没有唤醒 AI。请打开 AI 对话后继续。',
      'result.openChat': '查看 AI 讲评',
      'result.openChatNew': '查看 AI 对话',
      'result.newRound': '开始新一轮',
      'result.newRoundPending': '正在通知 AI 准备新一轮…',
      'result.waitingNew': '等待 AI 发布新试卷…',
      'result.newRoundError': '通知 AI 开始新一轮失败：',
      'result.remind': '再次提醒 AI 开始新一轮',
      'confirm.title': '确认交卷？',
      'confirm.body': '交卷后会立即评分、锁定答卷，并唤醒 AI 继续处理。交卷后不能修改答案。',
      'confirm.allAnswered': '全部题目已作答。',
      'confirm.unanswered': '你还有 ',
      'confirm.unansweredSuffix': ' 道题未作答，未答题计 0 分。',
      'confirm.multiNote': '多选题少选、多选、错选均不得分。',
      'confirm.cancel': '继续检查',
      'confirm.review': '交卷并讲评本轮',
      'confirm.reviewHint': 'AI 将查询你的答案并继续讲评',
      'confirm.newRound': '交卷并开启新一轮',
      'confirm.newRoundHint': 'AI 将保留本轮成绩并生成新试卷',
      'confirm.submitting': '正在交卷…',
      'confirm.error': '交卷失败：',
      'result.backToReview': '返回笔试详情',
    }
    const en = {
      'brand': 'dsh-exam',
      'brand.sub': 'Mock exams',
      'header.aiChat': 'AI chat',
      'header.aiChatTitle': 'Open AI chat to read feedback or keep talking',
      'header.return': 'Back to exam',
      'header.returnTitle': 'Return to the dsh-exam mock-exam page',
      'header.round': 'Round ',
      'header.roundSuffix': '',
      'status.idle': 'Not started',
      'status.ready': 'In progress',
      'status.submitted': 'Submitted',
      'status.generating': 'AI composing',
      'save.saving': 'Saving…',
      'save.saved': 'Answers saved',
      'save.error': 'Save failed',
      'save.retry': 'Retry',
      'common.loading': 'Loading exam state…',
      'common.retry': 'Retry',
      'common.error': 'The operation did not finish. Please try again.',
      'state.error': 'Could not read exam state',
      'empty.eyebrow': 'DSH-EXAM · MOCK EXAM',
      'empty.title': 'Ready for a timed run-through?',
      'empty.desc': 'AI reads the rules and question bank you provide, then builds the paper to the fixed blueprint. Answer here; when you submit, AI wakes up, reads your answer sheet through its tool, and either reviews this round or starts a new one.',
      'empty.feature.rules': 'Types and counts come from this exam\'s rules',
      'empty.feature.bank': 'AI reads the question bank itself',
      'empty.feature.save': 'Autosave and per-question review',
      'empty.feature.wake': 'AI wakes up when you submit',
      'empty.promptLabel': 'Instructions for AI',
      'empty.promptHint': 'Question types, counts, points and weight all follow your rules; add the bank path, chapter scope or blueprint if needed.',
      'empty.start': 'Ask AI to compose',
      'empty.starting': 'Notifying AI…',
      'empty.waitingTitle': 'AI is reading the bank and composing your paper',
      'empty.waitingDesc': '100 questions take a moment. The exam will appear here automatically; you can watch progress in AI chat in the meantime.',
      'empty.step.read': 'Read bank and rules',
      'empty.step.make': 'Validate 50 / 30 / 20 blueprint',
      'empty.step.publish': 'Publish to the exam page',
      'empty.remind': 'Remind AI to compose again',
      'empty.askError': 'Could not ask AI to compose: ',
      'sheet.title': 'Answer sheet',
      'sheet.progress': 'Progress',
      'sheet.answered': 'Answered ',
      'sheet.unanswered': 'Unanswered ',
      'sheet.current': 'Current',
      'sheet.goQuestion': 'Jump to question ',
      'sheet.qSuffix': '',
      'sheet.answeredLabel': 'Answered',
      'sheet.unansweredLabel': 'Unanswered',
      'sheet.correctLabel': 'Correct',
      'sheet.wrongLabel': 'Incorrect',
      'exam.singleHint': 'Single-choice: exactly one option is correct.',
      'exam.multipleHint': 'Multiple-choice: select every correct option. Full credit only; partial, extra, or wrong selections earn 0.',
      'exam.judgmentHint': 'True / false: decide whether the statement is correct.',
      'exam.textHint': 'Fill in the blank: type your answer. Automatic grading ignores surrounding or repeated whitespace and letter case, but otherwise requires an exact match.',
      'exam.type.single': 'Single-choice',
      'exam.type.multiple': 'Multiple-choice',
      'exam.type.judgment': 'True / false',
      'exam.type.boolean': 'True / false',
      'exam.type.text': 'Fill in the blank',
      'exam.textPlaceholder': 'Type your answer',
      'exam.textAria': 'Text answer for question ',
      'exam.textAriaSuffix': '',
      'exam.points': ' pt',
      'exam.questionPrefix': 'Question ',
      'exam.questionSuffix': '',
      'exam.true': 'True',
      'exam.false': 'False',
      'exam.trueKey': 'Y',
      'exam.falseKey': 'N',
      'exam.yourChoice': 'Selected',
      'exam.prev': 'Previous',
      'exam.next': 'Next',
      'exam.clear': 'Clear answer',
      'exam.submit': 'Submit',
      'exam.submitPending': 'Submitting…',
      'exam.savedError': 'Answer was not saved: ',
      'exam.loadError': 'Could not load state: ',
      'exam.optionsAria': 'Option ',
      'review.legend.correct': 'Correct',
      'review.legend.wrong': 'Incorrect',
      'review.legend.blank': 'Blank',
      'review.hint': 'Review: green marks a correct option, red marks a wrong choice. Use the answer sheet to jump.',
      'review.tagCorrect': 'Correct answer',
      'review.tagWrong': 'Your choice',
      'review.tagMissed': 'Correct option',
      'review.yourAnswer': 'Your answer',
      'review.correctAnswer': 'Correct answer',
      'review.blank': 'No answer',
      'review.correct': 'Correct',
      'review.incorrect': 'Incorrect',
      'review.blankStatus': 'Blank',
      'review.earned': 'Score ',
      'review.saveHint': 'This round is locked and archived.',
      'result.badge': 'Submitted',
      'result.thanks': 'Submitted — nice work',
      'result.final': 'Final score',
      'result.raw': 'Raw score',
      'result.accuracy': 'Accuracy',
      'result.answered': 'Answered',
      'result.correct': 'Correct',
      'result.incorrect': 'Incorrect',
      'result.blank': 'Blank',
      'result.breakdown': 'By question type',
      'result.colType': 'Type',
      'result.colRight': 'Correct / total',
      'result.colScore': 'Points',
      'result.aiNotified': 'AI has been woken to review this round. Choose “View AI feedback” or “AI chat” in the header to read the reply.',
      'result.aiNewRound': 'Submitted and AI has been woken to compose the next round. The new paper will appear here; you can open AI chat meanwhile.',
      'result.aiDeferred': 'Submission saved. AI is offline right now; it will receive the end notice when the Session resumes. You can also open AI chat.',
      'result.aiFailed': 'Submission saved, but AI could not be woken yet. Open AI chat to continue.',
      'result.openChat': 'View AI feedback',
      'result.openChatNew': 'Open AI chat',
      'result.newRound': 'Start a new round',
      'result.newRoundPending': 'Asking AI to prepare a new round…',
      'result.waitingNew': 'Waiting for AI to publish a new paper…',
      'result.newRoundError': 'Could not ask AI for a new round: ',
      'result.remind': 'Remind AI to start a new round',
      'confirm.title': 'Submit this round?',
      'confirm.body': 'Your answers will be graded immediately, locked, and AI will be woken to continue. Answers cannot be changed after submission.',
      'confirm.allAnswered': 'All questions are answered.',
      'confirm.unanswered': 'You still have ',
      'confirm.unansweredSuffix': ' unanswered questions. Each blank scores 0.',
      'confirm.multiNote': 'Multiple-choice questions earn credit only for an exact match.',
      'confirm.cancel': 'Keep checking',
      'confirm.review': 'Submit and review this round',
      'confirm.reviewHint': 'AI reads your answers and continues with feedback',
      'confirm.newRound': 'Submit and start a new round',
      'confirm.newRoundHint': 'AI keeps this score and composes a fresh paper',
      'confirm.submitting': 'Submitting…',
      'confirm.error': 'Submission failed: ',
      'result.backToReview': 'Back to paper review',
    }

    // ── presentation ───────────────────────────────────────────────────────
    const CSS = [
      '.dshx_root{box-sizing:border-box;display:flex;flex-direction:column;width:100%;height:100%;min-height:0;',
      'background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;position:relative;overflow:hidden}',
      '.dshx_root *,.dshx_root *::before,.dshx_root *::after{box-sizing:border-box}',
      '.dshx_header{flex:none;display:flex;align-items:center;gap:12px;min-height:56px;padding:8px 20px;',
      'border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}',
      '.dshx_brand{display:flex;align-items:center;gap:10px;min-width:0}',
      '.dshx_mark{display:grid;place-items:center;width:30px;height:30px;flex:none;border-radius:9px;',
      'background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base)}',
      '.dshx_brandText{display:flex;align-items:baseline;gap:8px;min-width:0;white-space:nowrap}',
      '.dshx_brandName{font-size:15px;line-height:22px;font-weight:700;letter-spacing:.01em}',
      '.dshx_brandSub{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dshx_headerSpacer{flex:1 1 auto;min-width:4px}',
      '.dshx_pill{display:inline-flex;align-items:center;gap:6px;flex:none;min-height:26px;padding:2px 10px;',
      'border:1px solid var(--dsw-alias-border-l2);border-radius:999px;font-size:12px;line-height:18px;',
      'color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);white-space:nowrap}',
      '.dshx_pill[data-tone="brand"]{color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,var(--dsw-alias-border-l2))}',
      '.dshx_pill[data-tone="success"]{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,var(--dsw-alias-border-l2))}',
      '.dshx_pill[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 45%,var(--dsw-alias-border-l2))}',
      '.dshx_save{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));white-space:nowrap}',
      '.dshx_save[data-state="error"]{color:var(--dsw-alias-state-error-primary)}',
      '.dshx_save[data-state="saved"]{color:var(--dsw-alias-state-success-primary)}',
      '.dshx_btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:34px;padding:6px 13px;',
      'border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1);',
      'color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;font-weight:600;cursor:pointer;',
      'text-decoration:none;white-space:nowrap;transition:background-color .12s ease,border-color .12s ease,transform .08s ease}',
      '.dshx_btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}',
      '.dshx_btn:active:not(:disabled){transform:translateY(1px)}',
      '.dshx_btn:disabled{opacity:.5;cursor:not-allowed}',
      '.dshx_btn:focus-visible,.dshx_opt:focus-visible,.dshx_qbtn:focus-visible,.dshx_ta:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.dshx_btn[data-kind="primary"]{background:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base)}',
      '.dshx_btn[data-kind="primary"]:hover:not(:disabled){background:var(--dsw-alias-label-primary);opacity:.88}',
      '.dshx_btn[data-kind="accent"]{color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,var(--dsw-alias-border-l2));background:var(--dsw-alias-bg-layer-1)}',
      '.dshx_btn[data-kind="accent"]:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,var(--dsw-alias-bg-layer-1))}',
      '.dshx_btn[data-kind="quiet"]{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary)}',
      '.dshx_btn[data-kind="quiet"]:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
      '.dshx_icon{display:block;flex:none}',
      '.dshx_spinner{display:inline-block;width:28px;height:28px;flex:none;border-radius:50%;border:3px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-brand-primary);animation:dshx-spin .85s linear infinite}',
      '.dshx_spinnerSmall{display:inline-block;width:14px;height:14px;flex:none;border-radius:50%;border:2px solid var(--dsw-alias-border-l2);border-top-color:currentColor;animation:dshx-spin .85s linear infinite}',
      '@keyframes dshx-spin{to{transform:rotate(360deg)}}',
      '.dshx_center{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:24px;overflow:auto}',
      '.dshx_startCard{width:100%;max-width:800px;display:flex;flex-direction:column;gap:20px;padding:clamp(24px,4vw,42px);',
      'border:1px solid var(--dsw-alias-border-l1);border-radius:22px;background:var(--dsw-alias-bg-layer-1)}',
      '.dshx_heroMark{display:grid;place-items:center;width:56px;height:56px;border-radius:17px;',
      'background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-brand-primary)}',
      '.dshx_eyebrow{font-size:12px;line-height:18px;font-weight:700;letter-spacing:.1em;color:var(--dsw-alias-brand-primary)}',
      '.dshx_heroTitle{margin:6px 0 0;font-size:clamp(25px,3.2vw,36px);line-height:1.25;font-weight:700;letter-spacing:-.02em}',
      '.dshx_heroDesc{margin:12px 0 0;max-width:680px;font-size:15px;line-height:1.75;color:var(--dsw-alias-label-secondary)}',
      '.dshx_rules{display:flex;flex-wrap:wrap;gap:8px}',
      '.dshx_rule{display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border:1px solid var(--dsw-alias-border-l2);',
      'border-radius:9px;background:var(--dsw-alias-bg-layer-2);font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}',
      '.dshx_rule[data-em="true"]{color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,var(--dsw-alias-border-l2));',
      'background:color-mix(in srgb,var(--dsw-alias-brand-primary) 9%,var(--dsw-alias-bg-layer-1))}',
      '.dshx_form{display:flex;flex-direction:column;gap:8px}',
      '.dshx_label{font-size:13px;line-height:20px;font-weight:600}',
      '.dshx_hint{font-size:12px;line-height:1.65;color:var(--dsw-alias-label-secondary)}',
      '.dshx_ta{width:100%;min-height:116px;resize:vertical;padding:12px 14px;border:1px solid var(--dsw-alias-border-l2);',
      'border-radius:12px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:1.7}',
      '.dshx_ta::placeholder{color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary))}',
      '.dshx_startActions{display:flex;flex-wrap:wrap;align-items:center;gap:10px}',
      '.dshx_startActions .dshx_btn{min-height:42px;padding:9px 18px;border-radius:12px;font-size:14px}',
      '.dshx_error{display:flex;align-items:flex-start;gap:8px;padding:10px 12px;border-radius:10px;font-size:13px;line-height:1.6;',
      'border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 42%,var(--dsw-alias-border-l1));',
      'background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-state-error-primary);overflow-wrap:anywhere}',
      '.dshx_waiting{display:flex;flex-direction:column;align-items:center;gap:12px;padding:24px 14px;text-align:center;',
      'border:1px dashed var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-alias-bg-layer-2)}',
      '.dshx_waitingTitle{font-size:17px;line-height:26px;font-weight:650}',
      '.dshx_waitingDesc{max-width:580px;font-size:13px;line-height:1.7;color:var(--dsw-alias-label-secondary)}',
      '.dshx_steps{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:2px}',
      '.dshx_step{font-size:12px;line-height:18px;padding:4px 9px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);',
      'color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1)}',
      '.dshx_centerMsg{display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--dsw-alias-label-secondary);font-size:14px;line-height:1.7;text-align:center}',
      '.dshx_body{flex:1;min-height:0;width:100%;max-width:1240px;margin:0 auto;padding:20px 24px 24px;',
      'display:grid;grid-template-columns:minmax(0,1fr) 304px;gap:20px;overflow:hidden}',
      '.dshx_mainCol{min-width:0;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:14px;padding:1px 3px 4px 1px}',
      '.dshx_sideCol{min-width:0;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:14px;padding:1px 3px 4px 1px}',
      '.dshx_card{border:1px solid var(--dsw-alias-border-l1);border-radius:18px;background:var(--dsw-alias-bg-layer-1)}',
      '.dshx_qcard{display:flex;flex-direction:column;gap:18px;padding:26px 28px;min-height:490px}',
      '.dshx_qtop{display:flex;flex-wrap:wrap;align-items:center;gap:8px}',
      '.dshx_qnum{display:inline-flex;align-items:center;min-height:28px;padding:2px 10px;border-radius:999px;',
      'font-size:13px;line-height:20px;font-weight:700;color:var(--dsw-alias-brand-primary);',
      'background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,var(--dsw-alias-bg-layer-1))}',
      '.dshx_type{padding:3px 9px;border-radius:7px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);',
      'font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dshx_qtopGrow{flex:1 1 auto}',
      '.dshx_clear{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:20px;',
      'cursor:pointer;padding:4px 6px;border-radius:7px}',
      '.dshx_clear:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
      '.dshx_clear:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.dshx_stem{margin:0;font-size:clamp(17px,1.6vw,21px);line-height:1.78;font-weight:600;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.dshx_qhint{margin:-8px 0 0;font-size:12px;line-height:1.65;color:var(--dsw-alias-label-secondary)}',
      '.dshx_options{display:flex;flex-direction:column;gap:10px}',
      '.dshx_options[data-judgment="true"]{gap:12px}',
      '.dshx_opt{display:flex;align-items:flex-start;gap:12px;width:100%;padding:13px 14px;border-radius:12px;',
      'border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);',
      'font:inherit;font-size:15px;line-height:1.65;text-align:left;cursor:pointer;transition:background-color .12s ease,border-color .12s ease}',
      '.dshx_opt:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 46%,var(--dsw-alias-border-l2))}',
      '.dshx_opt:disabled{cursor:default}',
      '.dshx_opt[data-selected="true"]{border-color:var(--dsw-alias-brand-primary);',
      'background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,var(--dsw-alias-bg-layer-1))}',
      '.dshx_optKey{display:grid;place-items:center;width:28px;height:28px;flex:none;margin-top:-1px;border-radius:8px;',
      'border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);font-size:13px;line-height:1;font-weight:700;color:var(--dsw-alias-label-secondary)}',
      '.dshx_opt[data-selected="true"] .dshx_optKey{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-1)}',
      '.dshx_optText{flex:1 1 auto;min-width:0;overflow-wrap:anywhere;padding-top:1px}',
      '.dshx_textWrap{display:flex;flex-direction:column;gap:7px}',
      '.dshx_textInput{width:100%;min-height:48px;padding:11px 14px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2);',
      'background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:16px;line-height:1.6;',
      'transition:border-color .12s ease}',
      '.dshx_textInput::placeholder{color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary))}',
      '.dshx_textInput:hover:not(:disabled){border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 46%,var(--dsw-alias-border-l2))}',
      '.dshx_textInput:disabled{opacity:1;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);cursor:default}',
      '.dshx_optMark{flex:none;font-size:11px;line-height:18px;font-weight:600;padding:2px 7px;border-radius:999px;margin-top:3px;white-space:nowrap}',
      '.dshx_opt[data-result="correct"]{border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 58%,var(--dsw-alias-border-l2));',
      'background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,var(--dsw-alias-bg-layer-1))}',
      '.dshx_opt[data-result="correct"] .dshx_optKey{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}',
      '.dshx_opt[data-result="correct"] .dshx_optMark{color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 14%,var(--dsw-alias-bg-layer-1))}',
      '.dshx_opt[data-result="wrong"]{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 58%,var(--dsw-alias-border-l2));',
      'background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 9%,var(--dsw-alias-bg-layer-1))}',
      '.dshx_opt[data-result="wrong"] .dshx_optKey{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}',
      '.dshx_opt[data-result="wrong"] .dshx_optMark{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 14%,var(--dsw-alias-bg-layer-1))}',
      '.dshx_opt[data-result="neutral"]{opacity:.72}',
      '.dshx_reviewBar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;padding:11px 13px;border-radius:11px;background:var(--dsw-alias-bg-layer-2);',
      'font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}',
      '.dshx_reviewBar strong{color:var(--dsw-alias-label-primary);font-weight:650}',
      '.dshx_reviewVerdict{font-weight:650}',
      '.dshx_reviewVerdict[data-kind="correct"]{color:var(--dsw-alias-state-success-primary)}',
      '.dshx_reviewVerdict[data-kind="incorrect"]{color:var(--dsw-alias-state-error-primary)}',
      '.dshx_reviewVerdict[data-kind="blank"]{color:var(--dsw-alias-state-warn-primary)}',
      '.dshx_nav{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:auto;padding-top:6px}',
      '.dshx_navMid{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}',
      '.dshx_sideCard{display:flex;flex-direction:column;gap:12px;padding:15px 14px}',
      '.dshx_sideHead{display:flex;align-items:center;justify-content:space-between;gap:8px}',
      '.dshx_sideTitle{font-size:14px;line-height:20px;font-weight:700}',
      '.dshx_sideCount{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}',
      '.dshx_progress{height:6px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}',
      '.dshx_progressFill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);transition:width .18s ease}',
      '.dshx_sections{display:flex;flex-direction:column;gap:13px}',
      '.dshx_sectionHead{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:6px}',
      '.dshx_sectionName{font-size:12px;line-height:18px;font-weight:650;color:var(--dsw-alias-label-primary)}',
      '.dshx_sectionRange{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));white-space:nowrap}',
      '.dshx_grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(33px,1fr));gap:6px}',
      '.dshx_qbtn{display:grid;place-items:center;min-width:0;height:33px;padding:0;border-radius:8px;cursor:pointer;',
      'border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);',
      'font:inherit;font-size:12px;line-height:1;font-variant-numeric:tabular-nums;transition:background-color .1s ease,border-color .1s ease}',
      '.dshx_qbtn:hover{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-1))}',
      '.dshx_qbtn[data-answered="true"]{color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 62%,var(--dsw-alias-border-l2));',
      'background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,var(--dsw-alias-bg-layer-1));font-weight:650}',
      '.dshx_qbtn[data-current="true"]{outline:2px solid var(--dsw-alias-label-primary);outline-offset:1px;color:var(--dsw-alias-label-primary);font-weight:700}',
      '.dshx_qbtn[data-result="correct"]{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 60%,var(--dsw-alias-border-l2));',
      'background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 13%,var(--dsw-alias-bg-layer-1))}',
      '.dshx_qbtn[data-result="incorrect"]{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 60%,var(--dsw-alias-border-l2));',
      'background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,var(--dsw-alias-bg-layer-1))}',
      '.dshx_qbtn[data-result="blank"]{color:var(--dsw-alias-state-warn-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 55%,var(--dsw-alias-border-l2))}',
      '.dshx_legend{display:flex;flex-wrap:wrap;gap:6px 12px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}',
      '.dshx_legendItem{display:inline-flex;align-items:center;gap:5px}',
      '.dshx_dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-border-l2)}',
      '.dshx_dot[data-tone="brand"]{background:var(--dsw-alias-brand-primary)}',
      '.dshx_dot[data-tone="success"]{background:var(--dsw-alias-state-success-primary)}',
      '.dshx_dot[data-tone="error"]{background:var(--dsw-alias-state-error-primary)}',
      '.dshx_dot[data-tone="warn"]{background:var(--dsw-alias-state-warn-primary)}',
      '.dshx_submit{width:100%;min-height:42px;border-radius:12px;font-size:14px}',
      '.dshx_sideFoot{display:flex;flex-direction:column;gap:8px}',
      '.dshx_saveError{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:12px;line-height:1.6;color:var(--dsw-alias-state-error-primary)}',
      '.dshx_resultCard{display:flex;flex-direction:column;gap:18px;padding:24px 26px}',
      '.dshx_resultTop{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:16px}',
      '.dshx_resultBadge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;line-height:18px;font-weight:650;',
      'color:var(--dsw-alias-state-success-primary);border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,var(--dsw-alias-border-l2));',
      'background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 8%,var(--dsw-alias-bg-layer-1))}',
      '.dshx_resultTitle{margin:9px 0 0;font-size:clamp(22px,2.6vw,30px);line-height:1.3;font-weight:700;letter-spacing:-.015em}',
      '.dshx_scoreBox{display:flex;flex-direction:column;align-items:flex-end;gap:2px;flex:none;min-width:170px}',
      '.dshx_scoreLabel{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dshx_scoreLine{display:flex;align-items:baseline;gap:6px;color:var(--dsw-alias-brand-primary)}',
      '.dshx_scoreValue{font-size:44px;line-height:1.08;font-weight:800;letter-spacing:-.035em;font-variant-numeric:tabular-nums}',
      '.dshx_scoreMax{font-size:17px;line-height:24px;font-weight:650;color:var(--dsw-alias-label-secondary)}',
      '.dshx_scoreRaw{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}',
      '.dshx_stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px}',
      '.dshx_stat{display:flex;flex-direction:column;gap:2px;padding:11px 12px;border-radius:12px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}',
      '.dshx_statLabel{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}',
      '.dshx_statValue{font-size:21px;line-height:28px;font-weight:700;font-variant-numeric:tabular-nums}',
      '.dshx_statValue[data-tone="success"]{color:var(--dsw-alias-state-success-primary)}',
      '.dshx_statValue[data-tone="error"]{color:var(--dsw-alias-state-error-primary)}',
      '.dshx_statValue[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary)}',
      '.dshx_breakTitle{margin:0 0 4px;font-size:13px;line-height:20px;font-weight:650}',
      '.dshx_table{width:100%;border-collapse:collapse;font-size:13px;line-height:20px}',
      '.dshx_table th{padding:6px 4px;text-align:left;font-size:11px;line-height:16px;font-weight:600;color:var(--dsw-alias-label-secondary);border-bottom:1px solid var(--dsw-alias-border-l2)}',
      '.dshx_table td{padding:7px 4px;border-bottom:1px solid var(--dsw-alias-border-l1);font-variant-numeric:tabular-nums}',
      '.dshx_table tr:last-child td{border-bottom:0}',
      '.dshx_table th:not(:first-child),.dshx_table td:not(:first-child){text-align:right}',
      '.dshx_notice{display:flex;align-items:flex-start;gap:9px;padding:11px 12px;border-radius:11px;font-size:13px;line-height:1.65;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2)}',
      '.dshx_notice[data-tone="success"]{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 36%,var(--dsw-alias-border-l1));',
      'background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 7%,var(--dsw-alias-bg-layer-1))}',
      '.dshx_notice[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 36%,var(--dsw-alias-border-l1));',
      'background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 7%,var(--dsw-alias-bg-layer-1))}',
      '.dshx_resultActions{display:flex;flex-wrap:wrap;gap:9px}',
      '.dshx_resultActions .dshx_btn{min-height:38px;padding:7px 14px}',
      '.dshx_reviewHint{margin:0;padding:0 4px;font-size:12px;line-height:1.7;color:var(--dsw-alias-label-secondary)}',
      '.dshx_modalBackdrop{position:absolute;inset:0;z-index:30;display:grid;place-items:center;padding:20px;',
      'background:color-mix(in srgb,var(--dsw-alias-bg-base) 76%,transparent)}',
      '.dshx_modal{width:min(620px,100%);max-height:100%;overflow:auto;display:flex;flex-direction:column;gap:14px;padding:24px;',
      'border:1px solid var(--dsw-alias-border-l2);border-radius:18px;background:var(--dsw-alias-bg-layer-1);',
      'box-shadow:0 14px 42px color-mix(in srgb,var(--dsw-alias-label-primary) 18%,transparent)}',
      '.dshx_modalTitle{margin:0;font-size:21px;line-height:30px;font-weight:700}',
      '.dshx_modalBody{margin:0;font-size:14px;line-height:1.75;color:var(--dsw-alias-label-secondary)}',
      '.dshx_modalWarn{display:flex;align-items:flex-start;gap:8px;padding:9px 11px;border-radius:10px;font-size:13px;line-height:1.65;',
      'color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 9%,var(--dsw-alias-bg-layer-1));',
      'border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary) 35%,var(--dsw-alias-border-l1))}',
      '.dshx_modalChoices{display:flex;flex-direction:column;gap:9px}',
      '.dshx_choice{display:flex;align-items:center;gap:12px;width:100%;padding:13px 14px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2);',
      'background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer;transition:background-color .12s ease,border-color .12s ease}',
      '.dshx_choice:hover:not(:disabled){border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,var(--dsw-alias-border-l2));background:var(--dsw-alias-bg-layer-1)}',
      '.dshx_choice:disabled{opacity:.55;cursor:not-allowed}',
      '.dshx_choice:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.dshx_choice[data-kind="review"]{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,var(--dsw-alias-border-l2))}',
      '.dshx_choiceGlyph{display:grid;place-items:center;width:34px;height:34px;flex:none;border-radius:10px;background:var(--dsw-alias-bg-layer-1);',
      'border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-brand-primary)}',
      '.dshx_choiceText{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto}',
      '.dshx_choiceTitle{font-size:14px;line-height:20px;font-weight:650}',
      '.dshx_choiceHint{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dshx_modalFoot{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:9px;padding-top:2px}',
      '@media (max-width:900px){.dshx_body{grid-template-columns:minmax(0,1fr);overflow:auto;padding:16px}',
      '.dshx_mainCol,.dshx_sideCol{overflow:visible}.dshx_qcard{min-height:0;padding:20px}',
      '.dshx_sideCol{order:2}.dshx_scoreBox{align-items:flex-start;min-width:0}',
      '.dshx_resultCard{padding:20px}}',
      '@media (max-width:560px){.dshx_header{padding:8px 12px;gap:8px}.dshx_brandSub,.dshx_save{display:none}',
      '.dshx_stats{grid-template-columns:repeat(2,minmax(0,1fr))}.dshx_startCard{padding:22px 18px}',
      '.dshx_body{padding:12px;gap:12px}.dshx_qcard{padding:18px 16px;gap:14px}.dshx_modal{padding:20px 16px}',
      '.dshx_choice{align-items:flex-start}.dshx_scoreValue{font-size:38px}}',
      '@media (prefers-reduced-motion:reduce){.dshx_spinner,.dshx_spinnerSmall{animation:none}.dshx_btn,.dshx_qbtn,.dshx_progressFill{transition:none}}',
    ].join('')

    /** Small inline glyphs drawn for this plugin. */
    function Icon({ name, size = 16 }) {
      const common = {
        className: 'dshx_icon',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.9,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      }
      if (name === 'chat') {
        return h('svg', common, h('path', { d: 'M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.2a1.5 1.5 0 0 1-1.5 1.5h-7.1L7 20v-3.3H5A1.5 1.5 0 0 1 3.5 15.2V7A1.5 1.5 0 0 1 5 5.5Z' }), h('path', { d: 'M7.5 9.5h9M7.5 13h6' }))
      }
      if (name === 'arrowLeft') return h('svg', common, h('path', { d: 'm14.5 6-6 6 6 6' }))
      if (name === 'arrowRight') return h('svg', common, h('path', { d: 'm9.5 6 6 6-6 6' }))
      if (name === 'check') return h('svg', common, h('path', { d: 'm5 12.5 4.2 4.2L19 7' }))
      if (name === 'refresh') return h('svg', common, h('path', { d: 'M19 8.5V4m0 0h-4.5M19 4l-3.1 3.1A7.2 7.2 0 0 0 5.2 10M5 15.5V20m0 0h4.5M5 20l3.1-3.1A7.2 7.2 0 0 0 18.8 14' }))
      if (name === 'spark') return h('svg', { ...common, fill: 'currentColor', stroke: 'none' }, h('path', { d: 'M12 2.8c.5 4.6 2.4 6.7 7.2 7.2-4.8.5-6.7 2.6-7.2 7.2-.5-4.6-2.4-6.7-7.2-7.2 4.8-.5 6.7-2.6 7.2-7.2Zm6.2 12.7c.2 2 .9 2.8 2.8 3-1.9.2-2.6 1-2.8 3-.2-2-.9-2.8-2.8-3 1.9-.2 2.6-1 2.8-3Z' }))
      if (name === 'exam') return h('svg', common, h('path', { d: 'M7 3.5h8l4 4v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z' }), h('path', { d: 'M14.5 3.5V8H19M8.5 12h7M8.5 15.5h4.2' }))
      if (name === 'arrowUp') return h('svg', common, h('path', { d: 'M12 19V5m0 0-5.5 5.5M12 5l5.5 5.5' }))
      return h('svg', common, h('circle', { cx: 12, cy: 12, r: 7 }))
    }

    /** @param props - slot props with locale-bound `t`. @returns localized text. */
    function translatorOf(props) {
      return typeof props.t === 'function' ? props.t : (key) => key
    }

    const KNOWN_TYPE_KEYS = {
      single: 'single', multiple: 'multiple', judgment: 'judgment',
      boolean: 'judgment', text: 'text', fill: 'text', fill_blank: 'text',
    }
    const DEFAULT_LABELS_ZH = {
      single: '单选题', multiple: '多选题', judgment: '判断题', boolean: '判断题',
      text: '填空题', fill: '填空题', fill_blank: '填空题',
    }

    /** @param question - public question. @returns response/grading mode. */
    function questionMode(question) {
      if (typeof question?.mode === 'string') return question.mode
      if (question?.type === 'judgment' || question?.type === 'boolean') return 'boolean'
      if (question?.type === 'multiple') return 'multiple'
      if (question?.type === 'text' || question?.type === 'fill' || question?.type === 'fill_blank') return 'text'
      return 'single'
    }

    /** @param t - translator. @param type - type key. @param label - blueprint label. @returns localized display label. */
    function displayTypeLabel(t, type, label) {
      const key = KNOWN_TYPE_KEYS[type]
      if (key && (typeof label !== 'string' || label === '' || label === DEFAULT_LABELS_ZH[type])) {
        return t('exam.type.' + key)
      }
      return typeof label === 'string' && label !== '' ? label : (key ? t('exam.type.' + key) : String(type ?? ''))
    }

    /** @param round - public round. @returns blueprint sections, with a legacy fallback. */
    function blueprintOfRound(round) {
      if (Array.isArray(round?.blueprint) && round.blueprint.length > 0) return round.blueprint
      const sections = []
      const byType = new Map()
      for (const question of round?.questions ?? []) {
        const type = typeof question.type === 'string' ? question.type : 'single'
        const mode = questionMode(question)
        let section = byType.get(type)
        if (section === undefined) {
          section = { type, mode, label: question.label, count: 0 }
          byType.set(type, section)
          sections.push(section)
        }
        section.count += 1
      }
      return sections
    }

    /** @param section - one blueprint section. @returns exam type hint key. */
    function hintKey(section) {
      const mode = section.mode ?? questionMode({ type: section.type })
      return mode === 'multiple' ? 'exam.multipleHint' : mode === 'boolean' ? 'exam.judgmentHint' : mode === 'text' ? 'exam.textHint' : 'exam.singleHint'
    }

    /**
     * Read and poll the Host exam state. Local commits invalidate older polls
     * so a slow GET cannot roll a just-submitted page back to "answering".
     */
    function useExamState(sessionId) {
      const [exam, setExam] = React.useState(null)
      const [loaded, setLoaded] = React.useState(false)
      const [error, setError] = React.useState(null)
      const sequence = React.useRef(0)
      const applied = React.useRef(0)
      const alive = React.useRef(true)
      const commitExam = React.useCallback((next) => {
        const seq = ++sequence.current
        applied.current = seq
        setExam(next)
        setLoaded(true)
        setError(null)
      }, [])
      const refresh = React.useCallback(async () => {
        if (typeof sessionId !== 'string' || sessionId === '') return
        const seq = ++sequence.current
        try {
          const response = await fetch('/dsh-exam/state?sessionId=' + encodeURIComponent(sessionId), {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
          })
          let data
          try { data = await response.json() } catch { throw new Error('HTTP ' + response.status) }
          if (!response.ok || data === null || data.ok !== true) throw new Error(data?.error || ('HTTP ' + response.status))
          if (seq >= applied.current && alive.current) {
            applied.current = seq
            setExam(data.exam)
            setError(null)
          }
        } catch (cause) {
          if (seq >= applied.current && alive.current) {
            setError(cause instanceof Error ? cause.message : String(cause))
          }
        } finally {
          if (alive.current) setLoaded(true)
        }
      }, [sessionId])
      React.useEffect(() => {
        alive.current = true
        setLoaded(false)
        setExam(null)
        setError(null)
        sequence.current = 0
        applied.current = 0
        void refresh()
        const timer = setInterval(() => {
          if (typeof document === 'undefined' || document.visibilityState !== 'hidden') void refresh()
        }, POLL_MS)
        return () => {
          alive.current = false
          clearInterval(timer)
        }
      }, [refresh])
      return { exam, loaded, error, refresh, commitExam }
    }

    /** Branded top strip shared by every view. */
    function Header({ t, statusTone, statusText, roundNumber, saveState, onOpenChat, onRetrySave }) {
      return h('header', { className: 'dshx_header' },
        h('div', { className: 'dshx_brand' },
          h('span', { className: 'dshx_mark', 'aria-hidden': true }, h(Icon, { name: 'exam', size: 17 })),
          h('span', { className: 'dshx_brandText' },
            h('span', { className: 'dshx_brandName' }, t('brand')),
            h('span', { className: 'dshx_brandSub' }, t('brand.sub')))),
        roundNumber !== null && roundNumber !== undefined
          ? h('span', { className: 'dshx_pill', 'data-tone': statusTone || 'neutral' }, (statusText || '') + ' · ' + t('header.round') + String(roundNumber) + t('header.roundSuffix'))
          : h('span', { className: 'dshx_pill', 'data-tone': statusTone || 'neutral' }, statusText || ''),
        h('span', { className: 'dshx_headerSpacer' }),
        saveState === 'saving'
          ? h('span', { className: 'dshx_save', 'data-state': 'saving', role: 'status' }, t('save.saving'))
          : saveState === 'saved'
            ? h('span', { className: 'dshx_save', 'data-state': 'saved', role: 'status' }, t('save.saved'))
            : saveState === 'error'
              ? h('span', { className: 'dshx_save', 'data-state': 'error', role: 'status' },
                t('save.error') + ' ',
                typeof onRetrySave === 'function' ? h('button', { type: 'button', className: 'dshx_clear', onClick: onRetrySave }, t('save.retry')) : null)
              : null,
        onOpenChat !== undefined
          ? h('button', { type: 'button', className: 'dshx_btn', title: t('header.aiChatTitle'), onClick: onOpenChat, 'data-testid': 'exam-open-chat' },
            h(Icon, { name: 'chat', size: 15 }), t('header.aiChat'))
          : null)
    }

    /** Empty state: brief + prompt editor + waiting indicator. */
    function StartView({ t, prompt, onPrompt, onStart, asking, canRemind, askError, askSentAt, onRemind }) {
      const [now, setNow] = React.useState(Date.now())
      React.useEffect(() => {
        if (!asking) return undefined
        const timer = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(timer)
      }, [asking])
      const waited = asking ? Math.max(0, Math.floor((now - askSentAt) / 1000)) : 0
      return h('div', { className: 'dshx_center' },
        h('section', { className: 'dshx_startCard', 'aria-labelledby': 'dshx-hero-title' },
          h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start' } },
            h('span', { className: 'dshx_heroMark', 'aria-hidden': true }, h(Icon, { name: 'spark', size: 28 })),
            h('div', { className: 'dshx_eyebrow', style: { marginTop: '16px' } }, t('empty.eyebrow')),
            h('h1', { id: 'dshx-hero-title', className: 'dshx_heroTitle' }, t('empty.title')),
            h('p', { className: 'dshx_heroDesc' }, t('empty.desc'))),
          h('div', { className: 'dshx_rules', 'aria-label': t('empty.eyebrow') },
            h('span', { className: 'dshx_rule', 'data-em': 'true' }, t('empty.feature.rules')),
            h('span', { className: 'dshx_rule' }, t('empty.feature.bank')),
            h('span', { className: 'dshx_rule' }, t('empty.feature.save')),
            h('span', { className: 'dshx_rule' }, t('empty.feature.wake'))),
          asking
            ? h('div', { className: 'dshx_waiting', role: 'status', 'data-testid': 'exam-waiting' },
              h('span', { className: 'dshx_spinner', 'aria-hidden': true }),
              h('div', { className: 'dshx_waitingTitle' }, t('empty.waitingTitle')),
              h('div', { className: 'dshx_waitingDesc' }, t('empty.waitingDesc')),
              h('div', { className: 'dshx_steps' },
                h('span', { className: 'dshx_step' }, '1 · ' + t('empty.step.read')),
                h('span', { className: 'dshx_step' }, '2 · ' + t('empty.step.make')),
                h('span', { className: 'dshx_step' }, '3 · ' + t('empty.step.publish'))),
              canRemind && waited >= 15
                ? h('button', { type: 'button', className: 'dshx_btn', onClick: onRemind }, h(Icon, { name: 'refresh', size: 14 }), t('empty.remind'))
                : null)
            : h(React.Fragment, null,
              h('div', { className: 'dshx_form' },
                h('label', { className: 'dshx_label', htmlFor: 'dshx-prompt' }, t('empty.promptLabel')),
                h('textarea', {
                  id: 'dshx-prompt',
                  className: 'dshx_ta',
                  value: prompt,
                  onChange: (event) => onPrompt(event.target.value),
                  placeholder: t('empty.promptHint'),
                  spellCheck: false,
                }),
                h('div', { className: 'dshx_hint' }, t('empty.promptHint'))),
              askError !== null && askError !== ''
                ? h('div', { className: 'dshx_error', role: 'alert', 'data-testid': 'exam-ask-error' }, t('empty.askError') + askError)
                : null,
              h('div', { className: 'dshx_startActions' },
                h('button', {
                  type: 'button',
                  className: 'dshx_btn',
                  'data-kind': 'primary',
                  'data-testid': 'exam-start',
                  disabled: asking,
                  onClick: onStart,
                }, h(Icon, { name: 'spark', size: 16 }), asking ? t('empty.starting') : t('empty.start')))))
      )
    }

    /** One option row, usable during answering and review. */
    function OptionRow({ t, question, optionKey, text, selected, disabled, state, mark, onChoose }) {
      const result = state === undefined ? undefined : state
      const badge = mark === 'correct'
        ? t('review.tagCorrect')
        : mark === 'your-wrong'
          ? t('review.tagWrong')
          : mark === 'missed'
            ? t('review.tagMissed')
            : null
      return h('button', {
        type: 'button',
        className: 'dshx_opt',
        role: questionMode(question) === 'multiple' ? 'checkbox' : 'radio',
        'aria-checked': selected,
        'aria-label': t('exam.optionsAria') + optionKey + (badge === null ? '' : ' · ' + badge),
        'data-selected': selected ? 'true' : 'false',
        'data-result': result,
        'data-testid': 'exam-option-' + optionKey,
        disabled,
        onClick: (event) => { if (!disabled) onChoose(optionKey, event) },
      },
      h('span', { className: 'dshx_optKey', 'aria-hidden': true }, optionKey),
      h('span', { className: 'dshx_optText' }, text),
      badge === null ? null : h('span', { className: 'dshx_optMark' }, badge))
    }

    /** Current question with answering or review presentation for any blueprint mode. */
    function QuestionCard({ t, round, question, answers, number, onChoose, onText, onClear, onPrev, onNext }) {
      const review = round.status === 'submitted'
      const mode = questionMode(question)
      const selectedString = answers[question.id] ?? ''
      const selected = new Set(selectedString.split('').filter(Boolean))
      const correct = new Set(review && mode !== 'text' ? String(question.correctAnswer ?? '').split('') : [])
      const reviewItem = review ? round.result?.items?.[question.id] : undefined
      const isCorrect = review ? reviewItem?.status === 'correct' : false
      const isBlank = review ? (reviewItem?.status === 'blank' || selectedString === '') : false
      const hint = mode === 'multiple' ? t('exam.multipleHint')
        : mode === 'boolean' ? t('exam.judgmentHint')
          : mode === 'text' ? t('exam.textHint') : t('exam.singleHint')
      const typeLabel = displayTypeLabel(t, question.type, question.label)
      const options = mode === 'boolean'
        ? [
          { key: 'Y', text: t('exam.true') },
          { key: 'N', text: t('exam.false') },
        ]
        : (question.options ?? [])
      const earned = reviewItem?.earned ?? 0
      const answerBody = mode === 'text'
        ? h('div', { className: 'dshx_textWrap' },
          h('input', {
            type: 'text',
            className: 'dshx_textInput',
            'data-testid': 'exam-text-answer',
            'aria-label': t('exam.textAria') + String(question.number) + t('exam.textAriaSuffix'),
            'aria-labelledby': 'dshx-stem',
            placeholder: t('exam.textPlaceholder'),
            value: selectedString,
            disabled: review,
            autoComplete: 'off',
            spellCheck: false,
            onChange: (event) => onText(question, event.target.value),
          }))
        : h('div', {
          className: 'dshx_options',
          'data-judgment': mode === 'boolean' ? 'true' : 'false',
          role: mode === 'multiple' ? 'group' : 'radiogroup',
          'aria-labelledby': 'dshx-stem',
        },
        options.map((option) => {
          const key = option.key
          let state
          let mark = null
          if (review) {
            if (correct.has(key) && selected.has(key)) { state = 'correct'; mark = 'correct' }
            else if (correct.has(key)) { state = 'correct'; mark = 'missed' }
            else if (selected.has(key)) { state = 'wrong'; mark = 'your-wrong' }
            else { state = 'neutral' }
          }
          return h(OptionRow, {
            key,
            t,
            question,
            optionKey: key,
            text: option.text,
            selected: selected.has(key),
            disabled: review,
            state,
            mark,
            onChoose: (chosen, event) => onChoose(question, chosen, event),
          })
        }))
      return h('article', { className: 'dshx_card dshx_qcard', 'aria-labelledby': 'dshx-stem', 'data-question': String(question.number), 'data-mode': mode },
        h('div', { className: 'dshx_qtop' },
          h('span', { className: 'dshx_qnum' }, t('exam.questionPrefix') + String(question.number) + t('exam.questionSuffix')),
          h('span', { className: 'dshx_type' }, typeLabel),
          h('span', { className: 'dshx_type' }, String(question.points) + t('exam.points')),
          h('span', { className: 'dshx_qtopGrow' }),
          !review && selectedString !== ''
            ? h('button', { type: 'button', className: 'dshx_clear', onClick: onClear, 'data-testid': 'exam-clear' }, t('exam.clear'))
            : null),
        h('h2', { id: 'dshx-stem', className: 'dshx_stem' }, question.stem),
        h('p', { className: 'dshx_qhint' }, hint),
        answerBody,
        review
          ? h('div', { className: 'dshx_reviewBar', 'data-testid': 'exam-review-bar' },
            h('span', null, t('review.yourAnswer') + '：', h('strong', null, selectedString === '' ? t('review.blank') : selectedString)),
            h('span', null, t('review.correctAnswer') + '：', h('strong', null, question.correctAnswer)),
            h('span', { className: 'dshx_reviewVerdict', 'data-kind': isBlank ? 'blank' : isCorrect ? 'correct' : 'incorrect' },
              (isBlank ? t('review.blankStatus') : isCorrect ? t('review.correct') : t('review.incorrect')) + ' · ' + t('review.earned') + String(earned) + ' / ' + String(question.points)))
          : null,
        h('div', { className: 'dshx_nav' },
          h('button', { type: 'button', className: 'dshx_btn', onClick: onPrev, disabled: number <= 1, 'data-testid': 'exam-prev' },
            h(Icon, { name: 'arrowLeft', size: 15 }), t('exam.prev')),
          h('span', { className: 'dshx_navMid' }, String(number) + ' / ' + String(round.questions.length)),
          h('button', { type: 'button', className: 'dshx_btn', 'data-kind': 'accent', onClick: onNext, disabled: number >= round.questions.length, 'data-testid': 'exam-next' },
            t('exam.next'), h(Icon, { name: 'arrowRight', size: 15 })))
      )
    }

    /** Answer-sheet grid grouped by the round's own blueprint sections. */
    function AnswerSheet({ t, round, answers, current, onJump, review }) {
      const total = round.questions.length
      const answered = round.questions.filter((question) => (answers[question.id] ?? '') !== '').length
      const blueprint = blueprintOfRound(round)
      let start = 1
      const groups = blueprint.map((section) => {
        const first = start
        const last = first + Math.max(0, section.count - 1)
        start = last + 1
        return { section, first, last }
      })
      const pct = total === 0 ? 0 : Math.round(answered / total * 100)
      return h('section', { className: 'dshx_card dshx_sideCard', 'aria-label': t('sheet.title') },
        h('div', { className: 'dshx_sideHead' },
          h('span', { className: 'dshx_sideTitle' }, t('sheet.title')),
          h('span', { className: 'dshx_sideCount' }, t('sheet.answered') + String(answered) + ' / ' + String(total))),
        h('div', { className: 'dshx_progress', role: 'progressbar', 'aria-label': t('sheet.progress'), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct },
          h('div', { className: 'dshx_progressFill', style: { width: pct + '%' } })),
        h('div', { className: 'dshx_sections' },
          groups.map(({ section, first, last }) => h('div', { key: section.type, className: 'dshx_section', 'data-type': section.type },
            h('div', { className: 'dshx_sectionHead' },
              h('span', { className: 'dshx_sectionName' }, displayTypeLabel(t, section.type, section.label)),
              h('span', { className: 'dshx_sectionRange' }, String(first) + '–' + String(last))),
            h('div', { className: 'dshx_grid' },
              round.questions.filter((question) => question.type === section.type).map((question) => {
                const isAnswered = (answers[question.id] ?? '') !== ''
                let result
                if (review) {
                  result = round.result?.items?.[question.id]?.status
                    ?? ((answers[question.id] ?? '') === '' ? 'blank' : 'incorrect')
                }
                const label = t('sheet.goQuestion') + String(question.number) + t('sheet.qSuffix') + ' · ' +
                  (review
                    ? t(result === 'correct' ? 'sheet.correctLabel' : result === 'incorrect' ? 'sheet.wrongLabel' : 'sheet.unansweredLabel')
                    : t(isAnswered ? 'sheet.answeredLabel' : 'sheet.unansweredLabel'))
                return h('button', {
                  key: question.id,
                  type: 'button',
                  className: 'dshx_qbtn',
                  'aria-label': label,
                  'aria-current': current === question.number ? 'true' : undefined,
                  'data-testid': 'exam-sheet-' + String(question.number),
                  'data-answered': isAnswered ? 'true' : 'false',
                  'data-current': current === question.number ? 'true' : 'false',
                  'data-result': result,
                  onClick: () => onJump(question.number),
                }, String(question.number))
              }))))) ,
        h('div', { className: 'dshx_legend' },
          review
            ? h(React.Fragment, null,
              h('span', { className: 'dshx_legendItem' }, h('span', { className: 'dshx_dot', 'data-tone': 'success' }), t('review.legend.correct')),
              h('span', { className: 'dshx_legendItem' }, h('span', { className: 'dshx_dot', 'data-tone': 'error' }), t('review.legend.wrong')),
              h('span', { className: 'dshx_legendItem' }, h('span', { className: 'dshx_dot', 'data-tone': 'warn' }), t('review.legend.blank')))
            : h(React.Fragment, null,
              h('span', { className: 'dshx_legendItem' }, h('span', { className: 'dshx_dot', 'data-tone': 'brand' }), t('sheet.answeredLabel')),
              h('span', { className: 'dshx_legendItem' }, h('span', { className: 'dshx_dot' }), t('sheet.unansweredLabel')))))
    }

    /** Summary of one submitted round. */
    function ResultCard({ t, round, waitingNewRound, newRoundError, onOpenChat, onNewRound }) {
      const result = round.result
      const notices = []
      if (waitingNewRound) {
        notices.push(h('div', { key: 'new', className: 'dshx_notice', 'data-tone': 'warn', role: 'status', 'data-testid': 'exam-new-round-waiting' },
          h('span', { className: 'dshx_spinnerSmall', 'aria-hidden': true }), h('span', null, t('result.waitingNew'))))
      } else if (round.notified !== true) {
        notices.push(h('div', { key: 'offline', className: 'dshx_notice', 'data-tone': 'warn', role: 'status', 'data-testid': 'exam-notify-state' },
          h(Icon, { name: 'refresh', size: 16 }), h('span', null, t('result.aiDeferred'))))
      } else if (round.intent === 'new_round') {
        notices.push(h('div', { key: 'newok', className: 'dshx_notice', 'data-tone': 'success', role: 'status', 'data-testid': 'exam-notify-state' },
          h(Icon, { name: 'check', size: 16 }), h('span', null, t('result.aiNewRound'))))
      } else {
        notices.push(h('div', { key: 'review', className: 'dshx_notice', 'data-tone': 'success', role: 'status', 'data-testid': 'exam-notify-state' },
          h(Icon, { name: 'check', size: 16 }), h('span', null, t('result.aiNotified'))))
      }
      if (newRoundError !== null && newRoundError !== '') {
        notices.push(h('div', { key: 'nwerr', className: 'dshx_error', role: 'alert' }, t('result.newRoundError') + newRoundError))
      }
      const typeRows = blueprintOfRound(round).map((section) => [
        section.type,
        displayTypeLabel(t, section.type, section.label),
      ])
      return h('section', { className: 'dshx_card dshx_resultCard', 'aria-labelledby': 'dshx-result-title', 'data-testid': 'exam-result' },
        h('div', { className: 'dshx_resultTop' },
          h('div', null,
            h('span', { className: 'dshx_resultBadge' }, h(Icon, { name: 'check', size: 14 }), t('result.badge')),
            h('h1', { id: 'dshx-result-title', className: 'dshx_resultTitle' }, round.title + ' · ' + t('result.thanks'))),
          h('div', { className: 'dshx_scoreBox' },
            h('span', { className: 'dshx_scoreLabel' }, t('result.final')),
            h('div', { className: 'dshx_scoreLine' },
              h('span', { className: 'dshx_scoreValue', 'data-testid': 'exam-final-score' }, String(result.weightedScore)),
              h('span', { className: 'dshx_scoreMax' }, '/ ' + String(result.weightedMax))),
            h('span', { className: 'dshx_scoreRaw' }, t('result.raw') + ' ' + String(result.rawScore) + ' / ' + String(result.rawMax) + ' · × ' + String(result.weightPercent) + '% · ' + t('result.accuracy') + ' ' + String(result.accuracyPercent) + '%'))),
        h('div', { className: 'dshx_stats' },
          h('div', { className: 'dshx_stat' }, h('span', { className: 'dshx_statLabel' }, t('result.answered')), h('span', { className: 'dshx_statValue' }, String(result.answeredCount))),
          h('div', { className: 'dshx_stat' }, h('span', { className: 'dshx_statLabel' }, t('result.correct')), h('span', { className: 'dshx_statValue', 'data-tone': 'success' }, String(result.correctCount))),
          h('div', { className: 'dshx_stat' }, h('span', { className: 'dshx_statLabel' }, t('result.incorrect')), h('span', { className: 'dshx_statValue', 'data-tone': 'error' }, String(result.incorrectCount))),
          h('div', { className: 'dshx_stat' }, h('span', { className: 'dshx_statLabel' }, t('result.blank')), h('span', { className: 'dshx_statValue', 'data-tone': 'warn' }, String(result.blankCount)))),
        h('div', null,
          h('h3', { className: 'dshx_breakTitle' }, t('result.breakdown')),
          h('table', { className: 'dshx_table' },
            h('thead', null, h('tr', null,
              h('th', null, t('result.colType')),
              h('th', null, t('result.colRight')),
              h('th', null, t('result.colScore')))),
            h('tbody', null, typeRows.map(([type, label]) => {
              const bucket = result.byType?.[type] ?? { correct: 0, total: 0, earned: 0, max: 0 }
              return h('tr', { key: type, 'data-type': type },
                h('td', null, label),
                h('td', null, String(bucket.correct) + ' / ' + String(bucket.total)),
                h('td', null, String(bucket.earned) + ' / ' + String(bucket.max)))
            })))),
        notices,
        h('div', { className: 'dshx_resultActions' },
          h('button', { type: 'button', className: 'dshx_btn', 'data-kind': 'primary', onClick: onOpenChat, 'data-testid': 'exam-result-chat' }, h(Icon, { name: 'chat', size: 15 }), t(round.intent === 'new_round' ? 'result.openChatNew' : 'result.openChat')),
          waitingNewRound
            ? null
            : h('button', { type: 'button', className: 'dshx_btn', 'data-kind': 'accent', onClick: onNewRound, 'data-testid': 'exam-new-round' }, h(Icon, { name: 'refresh', size: 15 }), t(newRoundError ? 'result.remind' : 'result.newRound'))))
    }

    /** Modal confirmation with two submit intents. */
    function ConfirmDialog({ t, active, answers, submitting, error, onCancel, onSubmit }) {
      const unanswered = active.questions.filter((question) => (answers[question.id] ?? '') === '').length
      React.useEffect(() => {
        const onKey = (event) => {
          if (event.key === 'Escape' && !submitting) onCancel()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [submitting, onCancel])
      return h('div', {
        className: 'dshx_modalBackdrop',
        onMouseDown: (event) => { if (event.target === event.currentTarget && !submitting) onCancel() },
      },
      h('div', { className: 'dshx_modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dshx-confirm-title', 'data-testid': 'exam-confirm' },
        h('h2', { id: 'dshx-confirm-title', className: 'dshx_modalTitle' }, t('confirm.title')),
        h('p', { className: 'dshx_modalBody' }, t('confirm.body')),
        unanswered > 0
          ? h('div', { className: 'dshx_modalWarn' }, t('confirm.unanswered') + String(unanswered) + t('confirm.unansweredSuffix'))
          : h('div', { className: 'dshx_notice', 'data-tone': 'success' }, h(Icon, { name: 'check', size: 16 }), h('span', null, t('confirm.allAnswered'))),
        h('div', { className: 'dshx_hint' }, t('confirm.multiNote')),
        h('div', { className: 'dshx_modalChoices' },
          h('button', { type: 'button', className: 'dshx_choice', 'data-kind': 'review', 'data-testid': 'exam-submit-review', disabled: submitting, onClick: () => onSubmit('review') },
            h('span', { className: 'dshx_choiceGlyph', 'aria-hidden': true }, h(Icon, { name: 'exam', size: 17 })),
            h('span', { className: 'dshx_choiceText' },
              h('span', { className: 'dshx_choiceTitle' }, submitting ? t('confirm.submitting') : t('confirm.review')),
              h('span', { className: 'dshx_choiceHint' }, t('confirm.reviewHint')))),
          h('button', { type: 'button', className: 'dshx_choice', 'data-kind': 'new_round', 'data-testid': 'exam-submit-new-round', disabled: submitting, onClick: () => onSubmit('new_round') },
            h('span', { className: 'dshx_choiceGlyph', 'aria-hidden': true }, h(Icon, { name: 'refresh', size: 17 })),
            h('span', { className: 'dshx_choiceText' },
              h('span', { className: 'dshx_choiceTitle' }, submitting ? t('confirm.submitting') : t('confirm.newRound')),
              h('span', { className: 'dshx_choiceHint' }, t('confirm.newRoundHint'))))),
        error !== null && error !== '' ? h('div', { className: 'dshx_error', role: 'alert', 'data-testid': 'exam-submit-error' }, t('confirm.error') + error) : null,
        h('div', { className: 'dshx_modalFoot' },
          h('button', { type: 'button', className: 'dshx_btn', disabled: submitting, onClick: onCancel, 'data-testid': 'exam-submit-cancel' }, t('confirm.cancel')))))
    }

    /** Full-page exam experience for Vite-less dynamic loading. */
    function ExamPage(props) {
      const t = translatorOf(props)
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
      const sessionRunning = typeof props.useSession === 'function'
        ? props.useSession((snapshot) => snapshot?.running === true) === true
        : false
      const { exam, loaded, error, refresh, commitExam } = useExamState(sessionId)
      const active = exam?.active ?? null
      const [prompt, setPrompt] = React.useState(() => t('empty.promptLabel') === 'Instructions for AI'
        ? 'Read the exam rules and question bank I provide, then use exam_generate to compose a mock exam that follows those rules. Question types, counts, points and weight all come from my rules; pass them in blueprint. Use real questions from the bank, keep answers accurate, and tell me when the paper is ready.'
        : '请读取我提供的考试规则和题库，按当次规则使用 exam_generate 工具生成一套模考。题型、各题型题量、题目顺序、分值与折算权重都以我的规则为准，并在调用时传入 blueprint。题目必须来自题库、答案准确；生成后请告诉我开始作答。')
      const [asking, setAsking] = React.useState(false)
      const [askSentAt, setAskSentAt] = React.useState(0)
      const [askError, setAskError] = React.useState('')
      const [draft, setDraft] = React.useState({ roundId: null, answers: {} })
      const [currentNumber, setCurrentNumber] = React.useState(1)
      const [saveState, setSaveState] = React.useState('idle')
      const [saveError, setSaveError] = React.useState('')
      const [confirmOpen, setConfirmOpen] = React.useState(false)
      const [submitting, setSubmitting] = React.useState(false)
      const [submitError, setSubmitError] = React.useState('')
      const [newRoundPending, setNewRoundPending] = React.useState(false)
      const [newRoundError, setNewRoundError] = React.useState('')
      const lastRoundRef = React.useRef(null)
      const navGuardRef = React.useRef({ at: 0 })
      const optionGuardRef = React.useRef(new Map())
      const saveRef = React.useRef({ running: false, pending: null })
      const effectiveAnswers = active !== null && draft.roundId === active.id ? draft.answers : (active?.answers ?? {})
      const answersRef = React.useRef(effectiveAnswers)
      answersRef.current = effectiveAnswers

      // New round published by AI: reset navigation, draft and transient notices.
      React.useEffect(() => {
        const id = active?.id ?? null
        if (id !== lastRoundRef.current) {
          lastRoundRef.current = id
          navGuardRef.current.at = 0
          optionGuardRef.current.clear()
          saveRef.current.pending = null
          setCurrentNumber(1)
          setConfirmOpen(false)
          setSubmitError('')
          setNewRoundPending(false)
          setNewRoundError('')
          setSaveError('')
          setSaveState('idle')
          if (active?.status === 'ready') setDraft({ roundId: active.id, answers: { ...active.answers } })
          else setDraft({ roundId: null, answers: {} })
        }
      }, [active?.id, active?.status])

      React.useEffect(() => {
        if (active?.status === 'ready') {
          setAsking(false)
          setAskError('')
        }
      }, [active?.id, active?.status])

      React.useEffect(() => {
        if (typeof props.markRendered === 'function') {
          props.markRendered(active === null ? 'empty' : active.status === 'ready' ? 'exam' : 'result')
        }
      }, [active?.id, active?.status])

      const runSave = React.useCallback(async () => {
        const state = saveRef.current
        if (state.running) return
        state.running = true
        try {
          while (state.pending !== null) {
            const payload = state.pending
            state.pending = null
            setSaveState('saving')
            setSaveError('')
            let failure
            try {
              const response = await fetch('/dsh-exam/answers', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(payload),
              })
              let data = null
              try { data = await response.json() } catch { /* reported below */ }
              if (!response.ok || data === null || data.ok !== true) {
                const error = new Error(data?.error || ('HTTP ' + response.status))
                error.code = data?.code
                throw error
              }
            } catch (cause) {
              failure = cause
            }
            if (failure !== undefined) {
              if (failure.code === 'EXAM_ALREADY_SUBMITTED' || failure.code === 'EXAM_ROUND_CHANGED') {
                if (state.pending === null) setSaveState('idle')
                continue
              }
              state.pending = null
              setSaveError(failure instanceof Error ? failure.message : String(failure))
              setSaveState('error')
              return
            }
            if (state.pending === null) setSaveState('saved')
          }
        } finally {
          state.running = false
        }
      }, [])

      const queueSave = React.useCallback((roundId, answers) => {
        saveRef.current.pending = { sessionId, roundId, answers }
        if (!saveRef.current.running) void runSave()
      }, [sessionId, runSave])

      const retrySave = React.useCallback(() => {
        if (active?.status !== 'ready') return
        queueSave(active.id, answersRef.current)
      }, [active?.id, active?.status, queueSave])

      const chooseAnswer = React.useCallback((question, key, event) => {
        if (active === null || active.status !== 'ready') return
        const now = Date.now()
        const guardKey = active.id + '\u0000' + question.id + '\u0000' + key
        const last = optionGuardRef.current.get(guardKey) ?? 0
        // Guard each option separately so a duplicated click on one option
        // cannot toggle it twice, while rapid choices of different options
        // (common in multiple-choice questions) all remain responsive.
        if (now - last < CLICK_COALESCE_MS || (last !== 0 && event?.detail > 1)) return
        optionGuardRef.current.set(guardKey, now)
        const previous = answersRef.current[question.id] ?? ''
        let next
        if (questionMode(question) === 'multiple') {
          const selected = new Set(previous.split('').filter(Boolean))
          if (selected.has(key)) selected.delete(key)
          else selected.add(key)
          next = [...selected].sort().join('')
        } else {
          next = previous === key ? previous : key
        }
        const updated = { ...answersRef.current }
        if (next === '') delete updated[question.id]
        else updated[question.id] = next
        answersRef.current = updated
        setDraft({ roundId: active.id, answers: updated })
        setSaveError('')
        queueSave(active.id, updated)
      }, [active?.id, active?.status, queueSave])

      const setTextAnswer = React.useCallback((question, value) => {
        if (active === null || active.status !== 'ready') return
        const updated = { ...answersRef.current }
        const text = String(value ?? '')
        if (text.trim() === '') delete updated[question.id]
        else updated[question.id] = text
        answersRef.current = updated
        setDraft({ roundId: active.id, answers: updated })
        setSaveError('')
        queueSave(active.id, updated)
      }, [active?.id, active?.status, queueSave])

      const clearQuestion = React.useCallback((question) => {
        if (active === null || active.status !== 'ready') return
        const updated = { ...answersRef.current }
        delete updated[question.id]
        answersRef.current = updated
        setDraft({ roundId: active.id, answers: updated })
        setSaveError('')
        queueSave(active.id, updated)
      }, [active?.id, active?.status, queueSave])

      // A rapid double/triple click (or a duplicated click event) must move
      // exactly one question. Ignore any extra click in the same burst before
      // scheduling a single functional step from the latest question number.
      const stepQuestion = React.useCallback((event, delta) => {
        if (active === null) return
        const now = Date.now()
        if (event?.detail > 1 || now - navGuardRef.current.at < CLICK_COALESCE_MS) return
        navGuardRef.current.at = now
        const last = active.questions.length
        setCurrentNumber((number) => Math.max(1, Math.min(last, number + delta)))
      }, [active?.id, active?.questions.length])

      const startExam = React.useCallback(async () => {
        if (asking) return
        setAskError('')
        setAsking(true)
        setAskSentAt(Date.now())
        try {
          const response = await fetch('/dsh-exam/ask', {
            method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId, mode: 'start', prompt }),
          })
          let data = null
          try { data = await response.json() } catch { /* handled below */ }
          if (!response.ok || data === null || data.ok !== true) throw new Error(data?.error || ('HTTP ' + response.status))
        } catch (cause) {
          setAsking(false)
          setAskError(cause instanceof Error ? cause.message : String(cause))
        }
      }, [asking, prompt, sessionId])

      const submit = React.useCallback(async (intent) => {
        if (active === null || active.status !== 'ready' || submitting) return
        setSubmitting(true)
        setSubmitError('')
        saveRef.current.pending = null
        try {
          const response = await fetch('/dsh-exam/submit', {
            method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId, roundId: active.id, answers: answersRef.current, intent }),
          })
          let data = null
          try { data = await response.json() } catch { /* handled below */ }
          if (!response.ok || data === null || data.ok !== true) throw new Error(data?.error || ('HTTP ' + response.status))
          commitExam(data.exam)
          setSaveState('idle')
          setSaveError('')
          setConfirmOpen(false)
          if (intent === 'new_round') setNewRoundPending(data.woken === true || data.exam?.active?.notified === true)
          else setNewRoundPending(false)
        } catch (cause) {
          setSubmitError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setSubmitting(false)
        }
      }, [active?.id, active?.status, submitting, sessionId, commitExam])

      const askNewRound = React.useCallback(async () => {
        if (newRoundPending) return
        setNewRoundError('')
        setNewRoundPending(true)
        try {
          const response = await fetch('/dsh-exam/ask', {
            method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId, mode: 'new_round' }),
          })
          let data = null
          try { data = await response.json() } catch { /* handled below */ }
          if (!response.ok || data === null || data.ok !== true) throw new Error(data?.error || ('HTTP ' + response.status))
        } catch (cause) {
          setNewRoundPending(false)
          setNewRoundError(cause instanceof Error ? cause.message : String(cause))
        }
      }, [newRoundPending, sessionId])

      const openChat = props.openChat
      let body
      if (!loaded) {
        body = h('div', { className: 'dshx_center' },
          h('div', { className: 'dshx_centerMsg', role: 'status' }, h('span', { className: 'dshx_spinner', 'aria-hidden': true }), t('common.loading')))
      } else if (error !== null && exam === null) {
        body = h('div', { className: 'dshx_center' },
          h('div', { className: 'dshx_centerMsg', role: 'alert' },
            h(Icon, { name: 'refresh', size: 24 }),
            h('strong', null, t('state.error')),
            h('span', null, error),
            h('button', { type: 'button', className: 'dshx_btn', 'data-kind': 'accent', onClick: () => { void refresh() } }, t('common.retry'))))
      } else if (active === null) {
        body = h(StartView, {
          t, prompt, onPrompt: setPrompt, onStart: startExam,
          asking: asking || sessionRunning, canRemind: asking, askError, askSentAt, onRemind: startExam,
        })
      } else {
        const question = active.questions[Math.max(0, Math.min(active.questions.length - 1, currentNumber - 1))]
        const review = active.status === 'submitted'
        const answeredCount = active.questions.filter((entry) => (effectiveAnswers[entry.id] ?? '') !== '').length
        const waitingNewRound = newRoundPending || (review && active.intent === 'new_round' && active.notified === true)
        body = h('div', { className: 'dshx_body' },
          h('main', { className: 'dshx_mainCol' },
            error !== null ? h('div', { className: 'dshx_error', role: 'alert' }, t('exam.loadError') + error) : null,
            review ? h(ResultCard, {
              t, round: active, waitingNewRound, newRoundError, onOpenChat: openChat, onNewRound: askNewRound,
            }) : null,
            review ? h('p', { className: 'dshx_reviewHint' }, t('review.hint')) : null,
            h(QuestionCard, {
              t,
              round: active,
              question,
              answers: effectiveAnswers,
              number: question.number,
              onChoose: chooseAnswer,
              onText: setTextAnswer,
              onClear: () => clearQuestion(question),
              onPrev: (event) => stepQuestion(event, -1),
              onNext: (event) => stepQuestion(event, 1),
            })),
          h('aside', { className: 'dshx_sideCol' },
            h(AnswerSheet, {
              t,
              round: active,
              answers: effectiveAnswers,
              current: question.number,
              review,
              onJump: (number) => setCurrentNumber(number),
            }),
            !review
              ? h('div', { className: 'dshx_sideFoot' },
                saveState === 'error'
                  ? h('div', { className: 'dshx_saveError', role: 'alert' },
                    t('exam.savedError') + saveError,
                    h('button', { type: 'button', className: 'dshx_clear', onClick: retrySave }, t('save.retry')))
                  : null,
                h('button', {
                  type: 'button',
                  className: 'dshx_btn dshx_submit',
                  'data-kind': 'primary',
                  'data-testid': 'exam-submit',
                  onClick: () => { setSubmitError(''); setConfirmOpen(true) },
                }, t('exam.submit') + ' · ' + String(answeredCount) + '/' + String(active.questions.length)))
              : h('div', { className: 'dshx_hint', style: { padding: '0 4px' } }, t('review.saveHint'))),
          confirmOpen && !review
            ? h(ConfirmDialog, {
              t, active, answers: effectiveAnswers, submitting, error: submitError,
              onCancel: () => { if (!submitting) { setConfirmOpen(false); setSubmitError('') } },
              onSubmit: submit,
            })
            : null)
      }
      const statusTone = active === null ? 'neutral' : active.status === 'ready' ? 'brand' : 'success'
      const statusText = active === null ? t(asking || sessionRunning ? 'status.generating' : 'status.idle') : active.status === 'ready' ? t('status.ready') : t('status.submitted')
      return h('div', { className: 'dshx_root', 'data-testid': 'dsh-exam-page', 'data-mode': active === null ? 'empty' : active.status },
        h(Header, {
          t,
          statusTone,
          statusText,
          roundNumber: active?.number ?? null,
          saveState: active?.status === 'ready' ? saveState : 'idle',
          onOpenChat: typeof openChat === 'function' ? openChat : undefined,
          onRetrySave: retrySave,
        }),
        body)
    }

    /** Header action shown only while the built-in chat is visible in an exam Session. */
    function ReturnToExamButton(props) {
      const t = translatorOf(props)
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
      let projected
      try {
        projected = typeof props.useProjection === 'function' ? props.useProjection('agentPreset') : undefined
      } catch {
        projected = undefined
      }
      const isExam = projected === PRESET || (typeof props.dshExamIsExam === 'function' && props.dshExamIsExam())
      if (!isExam || typeof props.dshExamShow !== 'function') return null
      return h('button', {
        type: 'button',
        className: 'dshx_btn',
        'data-testid': 'exam-return',
        title: t('header.returnTitle'),
        onClick: () => props.dshExamShow(sessionId),
      }, h(Icon, { name: 'exam', size: 15 }), t('header.return'))
    }

    const inject = ['slots', 'locale', 'sessions', 'uiSession']

    /**
     * Install dictionaries, styles, the conditional conversation takeover, and
     * the Session-header return action.
     * @param ctx - Client Cordis context.
     */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), ID + ': dictionaries')
      ctx.effect(() => {
        if (typeof document === 'undefined') return () => {}
        const marker = ID + '/exam.css'
        if (document.querySelector('style[data-plugin-css=' + JSON.stringify(marker) + ']') !== null) return () => {}
        const style = document.createElement('style')
        style.dataset.plugin = ID
        style.dataset.pluginCss = marker
        style.textContent = CSS
        document.head.appendChild(style)
        return () => { style.remove() }
      }, ID + ': styles')

      /** @type {{currentSessionId: string|null, isExam: boolean, overrideActive: boolean, headerRegistered: boolean, mainOwnerReady: boolean, lastRegisterError: string|null, lastMode: string|null, lastRenderedAt: number, previousKeys: string[], observed: any}} */
      const diagnostic = {
        currentSessionId: null,
        isExam: false,
        overrideActive: false,
        headerRegistered: false,
        mainOwnerReady: false,
        lastRegisterError: null,
        lastMode: null,
        lastRenderedAt: 0,
        previousKeys: [],
        observed: null,
      }
      let liveSessionId = null
      let currentIsExam = false
      let hideForSessionId = null
      let ownerReady = false
      let registeredFor = null
      let failedFor = null
      let disposeOverride = null

      /** @param id - Session id. @returns whether the list/current snapshot names the exam preset. */
      function detectExamPreset(id) {
        if (typeof id !== 'string' || id === '') return false
        const candidates = []
        let row
        let current
        try {
          const list = ctx.sessions?.list?.getSnapshot?.()
          row = list?.byId?.[id]
          const proj = list?.projectionsBySession?.[id]
          candidates.push(row?.agentPreset, row?.preset, row?.header?.agentPreset, row?.session?.agentPreset,
            row?.projections?.agentPreset, row?.projections?.values?.agentPreset,
            row?.projectionValues?.agentPreset, row?.values?.agentPreset,
            proj?.values?.agentPreset, proj?.agentPreset)
        } catch { /* diagnostics below */ }
        try {
          current = ctx.uiSession?.adapter?.current?.getSnapshot?.()
          if (current?.key === id) candidates.push(current.agentPreset, current.preset)
        } catch { /* diagnostics below */ }
        let projection
        try {
          const binding = ctx.sessions?.binding?.(id)
          projection = binding?.projections?.getSnapshot?.()?.values?.agentPreset
          candidates.push(projection)
        } catch { /* optional */ }
        const found = candidates.some((value) => value === PRESET)
        diagnostic.observed = {
          rowKeys: row !== null && typeof row === 'object' ? Object.keys(row).slice(0, 40) : [],
          rowAgentPreset: row?.agentPreset ?? null,
          rowProjectionValuesPreset: row?.projectionValues?.agentPreset ?? null,
          rowHeaderPreset: row?.header?.agentPreset ?? null,
          currentKeys: current !== null && typeof current === 'object' ? Object.keys(current).slice(0, 40) : [],
          currentAgentPreset: current?.agentPreset ?? null,
          candidates: candidates.slice(0, 10).map((value) => typeof value === 'string' || value === null || value === undefined ? value : typeof value),
          isExam: found,
        }
        return found
      }

      /** Add or remove the main `conversation` occupant to match the current Session. */
      function syncOverride() {
        let currentId = null
        let snap = null
        try {
          snap = ctx.uiSession?.adapter?.current?.getSnapshot?.()
          currentId = typeof snap?.key === 'string' ? snap.key : null
        } catch { /* no current binding yet */ }
        if (currentId !== null && currentId !== liveSessionId) {
          liveSessionId = currentId
          hideForSessionId = null
          failedFor = null
        }
        if (currentId === null) liveSessionId = null
        diagnostic.previousKeys = Array.isArray(snap?.previousKeys) ? snap.previousKeys.slice(0, 12) : []
        currentIsExam = currentId === null ? false : detectExamPreset(currentId)
        diagnostic.currentSessionId = liveSessionId
        diagnostic.isExam = currentIsExam
        const shouldShow = ownerReady && currentIsExam && liveSessionId !== null && hideForSessionId !== liveSessionId
        if (shouldShow) {
          if (disposeOverride === null && failedFor !== liveSessionId) {
            try {
              const options = {
                name: 'main',
                key: 'conversation',
                priority: -10,
                locale: NS,
                inject: () => ({
                  sessionId: liveSessionId,
                  openChat: () => {
                    hideForSessionId = liveSessionId
                    syncOverride()
                  },
                  markRendered: (mode) => {
                    diagnostic.lastMode = mode
                    diagnostic.lastRenderedAt = Date.now()
                  },
                }),
              }
              const dispose = ctx.slots.register(options, ExamPage)
              disposeOverride = typeof dispose === 'function' ? dispose : () => { try { dispose?.dispose?.() } catch {} }
              registeredFor = liveSessionId
              diagnostic.lastRegisterError = null
            } catch (error) {
              failedFor = liveSessionId
              diagnostic.lastRegisterError = error instanceof Error ? error.message : String(error)
              ctx.logger?.warn?.(`dsh-exam: 无法接管会话页面：${diagnostic.lastRegisterError}`)
            }
          }
        } else if (disposeOverride !== null) {
          const dispose = disposeOverride
          disposeOverride = null
          registeredFor = null
          try { dispose() } catch (error) {
            diagnostic.lastRegisterError = error instanceof Error ? error.message : String(error)
          }
        }
        diagnostic.overrideActive = disposeOverride !== null
      }
      const api = {
        sync: () => syncOverride(),
        show: (sessionId) => {
          if (typeof sessionId === 'string' && sessionId !== '') hideForSessionId = null
          else hideForSessionId = null
          syncOverride()
        },
      }

      ctx.effect(() => {
        const offCurrent = ctx.uiSession.adapter.current.subscribe(() => api.sync())
        const offList = typeof ctx.sessions?.list?.subscribe === 'function'
          ? ctx.sessions.list.subscribe(() => api.sync())
          : () => {}
        api.sync()
        return () => {
          offCurrent?.()
          offList?.()
          if (disposeOverride !== null) {
            const dispose = disposeOverride
            disposeOverride = null
            try { dispose() } catch { /* teardown */ }
          }
          diagnostic.overrideActive = false
          diagnostic.headerRegistered = false
        }
      }, ID + ': session preset routing')

      ctx.effect(() => ctx.slots.inject('main', () => {
        ownerReady = true
        diagnostic.mainOwnerReady = true
        api.sync()
        return () => {
          ownerReady = false
          diagnostic.mainOwnerReady = false
          if (disposeOverride !== null) {
            const dispose = disposeOverride
            disposeOverride = null
            diagnostic.overrideActive = false
            try { dispose() } catch { /* teardown */ }
          }
          registeredFor = null
        }
      }), ID + ': exam conversation takeover')

      ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => {
        const dispose = ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'dsh-exam-open',
          order: 24,
          locale: NS,
          label: () => ctx.locale.bind(NS)('header.return'),
          inject: () => ({
            dshExamShow: api.show,
            dshExamIsExam: () => currentIsExam,
          }),
        }, ReturnToExamButton)
        diagnostic.headerRegistered = true
        return () => {
          diagnostic.headerRegistered = false
          try { dispose?.() } catch { /* teardown */ }
        }
      }), ID + ': return-to-exam header action')

      // Read-only diagnostics for Cordis Inspect (`Exam.status`).
      if (typeof ctx.inject === 'function') {
        ctx.inject(['cordisInspect'], (scope) => {
          scope.effect(() => scope.cordisInspect.register({
            manifest: {
              id: 'Exam',
              description: 'dsh-exam client status: current preset detection, conversation override, and last rendered page.',
              methods: [{
                name: 'status',
                description: 'Report registration and last render state.',
                inputSchema: { type: 'object', properties: {}, additionalProperties: false },
                outputSchema: { description: 'Read-only plugin diagnostics.' },
              }],
            },
            query(method) {
              if (method !== 'status') throw new Error(`unknown Exam inspect method "${method}"`)
              let styleReady = false
              try {
                styleReady = typeof document !== 'undefined'
                  && document.querySelector('style[data-plugin-css=' + JSON.stringify(ID + '/exam.css') + ']') !== null
              } catch { /* ignored */ }
              return {
                active: true,
                ...diagnostic,
                registeredFor,
                styleReady,
                now: Date.now(),
              }
            },
          }), ID + ': inspect provider')
        })
      }
    }

    return { inject, apply, __internals: { zh, en, CSS, PRESET } }
  },
})
