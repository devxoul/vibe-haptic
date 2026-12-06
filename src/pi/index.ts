import { basename, dirname, join } from 'node:path'
import { type ExtensionAPI, getAgentDir } from '@mariozechner/pi-coding-agent'
import { loadConfigFromPaths } from '../config'
import { HapticEngine } from '../haptic'

export default function vibeHapticExtension(pi: ExtensionAPI): void {
  // Resolved from the host so forks like omo (~/.omo/agent) read their own config dir
  const agentDir = getAgentDir()
  const configDirName = basename(dirname(agentDir))
  const config = loadConfigFromPaths(join(agentDir, 'vibe-haptic.json'), join(configDirName, 'vibe-haptic.json'))
  const engine = new HapticEngine(config)
  // sessionKind is a senpi addition absent from upstream pi's types
  if (isSubagentSession('sessionKind' in pi ? pi.sessionKind : undefined)) return

  onUserRunEnd(pi, () => engine.triggerForEvent('stop'))
}

// omo wakes an idle session with `sendMessage({ triggerTurn })` when a background task finishes or a team
// member reports; those runs start with `senpi-task.*` custom messages and end silently unless the person steers
// into them (a user message, or senpi's `.` shortcut, which sends a `manual-continue` custom message).
// A retry resumes with `agent.continue()` without new prompt messages: it keeps the classification of the run
// it retries.
export function onUserRunEnd(pi: Pick<ExtensionAPI, 'on'>, callback: () => void): void {
  let taskWake = false

  pi.on('agent_end', (event, ctx) => {
    const firstReply = event.messages.findIndex((message) => message.role === 'assistant')
    const prompt = firstReply === -1 ? event.messages : event.messages.slice(0, firstReply)
    const promptCustomTypes = prompt.flatMap((message) => (message.role === 'custom' ? [message.customType] : []))
    const steeredByUser = event.messages.some(
      (message) => message.role === 'user' || (message.role === 'custom' && message.customType === 'manual-continue'),
    )
    if (steeredByUser) taskWake = false
    else if (promptCustomTypes.length > 0) taskWake = promptCustomTypes.some((type) => type.startsWith('senpi-task'))
    if (taskWake) return
    // Skip non-interactive runs (print/JSON mode), e.g. pi spawned as a subprocess
    if (!ctx.hasUI) return
    callback()
  })
}

// omo (senpi) runs subagents as RPC sessions that report a UI, so `hasUI` alone lets them through.
// Shared-host children are opened as `worker` sessions; standalone RPC children and team members are marked by env.
export function isSubagentSession(
  sessionKind: unknown,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (sessionKind === 'worker') return true
  if (env.OMO_SENPI_TASK_RPC_CHILD === '1') return true
  return !!env.SENPI_TASK_MEMBER
}
