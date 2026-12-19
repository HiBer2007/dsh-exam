// SPDX-License-Identifier: LicenseRef-OIHS-1.3
// Copyright (c) 2026 HiBer2007. Licensed under the OIHS 1.3 Limited Open-Source License; see LICENSE and LICENSE.CN.

/**
 * dsh-exam — Host entry.
 *
 * One profile-wide service owns durable exam files and authenticated browser
 * routes. The `exam` Agent preset mounts the model-facing tools from
 * `./preset.js`, so those tools exist only in exam Sessions.
 */

import { ExamService, errorText } from './core.js'

export const name = 'dsh-exam'

/** The browser carrier is required; agents are read lazily so exam files stay readable offline. */
export const inject = ['webServer']

/**
 * Mount the service, routes and deferred wake-up listener.
 * @param ctx - Cordis Host context.
 * @param config - optional `{ dataDir?: string }`.
 */
export function apply(ctx, config = {}) {
  const service = new ExamService(ctx, config)
  const unprovide = ctx.provide('exam', service)
  ctx.effect(() => () => {
    unprovide?.()
    service.states.clear()
  }, 'dsh-exam: service lifecycle')

  for (const route of service.routes()) {
    ctx.effect(
      () => ctx.webServer.register({ kind: 'exact', path: route.path, handler: route.handler }),
      `dsh-exam: ${route.path} route`,
    )
  }

  // A submission made while its Agent was offline stays `notified: false` on
  // disk. Once that Session is resumed, deliver the notice and wake-up once.
  ctx.on('agent/created', ({ agent }) => {
    queueMicrotask(() => {
      try {
        service.notifyPending(agent)
      } catch (error) {
        ctx.logger?.warn?.(`dsh-exam: 恢复待发送的交卷通知失败：${errorText(error)}`)
      }
    })
  })

  // Reconcile submissions that were saved while this plugin was reloading or
  // the Agent was offline. Existing live Agents are not re-announced on HMR.
  queueMicrotask(() => {
    try {
      const agents = ctx.get?.('agents') ?? ctx.agents
      const live = typeof agents?.list === 'function' ? agents.list() : []
      for (const agent of Array.isArray(live) ? live : []) {
        if (agent?.session?.id !== undefined) service.notifyPending(agent)
      }
    } catch (error) {
      ctx.logger?.warn?.(`dsh-exam: 启动时补发交卷通知失败：${errorText(error)}`)
    }
  })
}

export { ExamService } from './core.js'
