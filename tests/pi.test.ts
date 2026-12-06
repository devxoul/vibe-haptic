import { describe, expect, test } from 'bun:test'
import { isSubagentSession, onUserRunEnd } from '../src/pi'

function createFakePi() {
  const handlers = new Map<string, (event: unknown, ctx: unknown) => void>()
  const pi = {
    on: (event: string, handler: (event: unknown, ctx: unknown) => void) => handlers.set(event, handler),
  } as unknown as Parameters<typeof onUserRunEnd>[0]
  return {
    pi,
    agentEnd: (messages: object[], hasUI = true) =>
      handlers.get('agent_end')?.({ type: 'agent_end', messages }, { hasUI }),
  }
}

const user = { role: 'user' }
const assistant = { role: 'assistant' }
const system = { role: 'system' }
const taskCompletion = { role: 'custom', customType: 'senpi-task.completion' }
const manualContinue = { role: 'custom', customType: 'manual-continue' }

describe('onUserRunEnd', () => {
  test('fires when a run started by a user message ends', () => {
    const fake = createFakePi()
    let calls = 0
    onUserRunEnd(fake.pi, () => calls++)

    fake.agentEnd([user, assistant])

    expect(calls).toBe(1)
  })

  test('skips runs woken by a task message', () => {
    // given a user run that already ended
    const fake = createFakePi()
    let calls = 0
    onUserRunEnd(fake.pi, () => calls++)
    fake.agentEnd([user, assistant])

    // when a task completion wakes the session, after a prepended system message
    fake.agentEnd([system, taskCompletion, assistant])

    // then only the user run vibrated
    expect(calls).toBe(1)
  })

  test('fires for runs started by other custom messages, like a manual continue', () => {
    const fake = createFakePi()
    let calls = 0
    onUserRunEnd(fake.pi, () => calls++)

    fake.agentEnd([taskCompletion, assistant])
    fake.agentEnd([manualContinue, assistant])

    expect(calls).toBe(1)
  })

  test('fires when the user steers into a woken run', () => {
    const fake = createFakePi()
    let calls = 0
    onUserRunEnd(fake.pi, () => calls++)

    fake.agentEnd([taskCompletion, assistant, user, assistant])
    fake.agentEnd([taskCompletion, assistant, manualContinue, assistant])

    expect(calls).toBe(2)
  })

  test('keeps the user run classification through a retry', () => {
    // given a user run whose attempt failed with a retryable error
    const fake = createFakePi()
    let calls = 0
    onUserRunEnd(fake.pi, () => calls++)
    fake.agentEnd([user, assistant])

    // when the retry continues without a new prompt
    fake.agentEnd([assistant])

    // then both ends vibrate
    expect(calls).toBe(2)
  })

  test('keeps a woken run silent through a retry', () => {
    const fake = createFakePi()
    let calls = 0
    onUserRunEnd(fake.pi, () => calls++)

    fake.agentEnd([taskCompletion, assistant])
    fake.agentEnd([system, assistant])

    expect(calls).toBe(0)
  })

  test('skips runs without a UI', () => {
    const fake = createFakePi()
    let calls = 0
    onUserRunEnd(fake.pi, () => calls++)

    fake.agentEnd([user, assistant], false)

    expect(calls).toBe(0)
  })
})

describe('isSubagentSession', () => {
  test('treats interactive sessions as the main agent', () => {
    expect(isSubagentSession('interactive', {})).toBe(false)
  })

  test('treats hosts without session kinds as the main agent', () => {
    expect(isSubagentSession(undefined, {})).toBe(false)
  })

  test('detects worker sessions on a shared host', () => {
    expect(isSubagentSession('worker', {})).toBe(true)
  })

  test('detects standalone RPC task children', () => {
    expect(isSubagentSession('interactive', { OMO_SENPI_TASK_RPC_CHILD: '1' })).toBe(true)
  })

  test('detects team members', () => {
    expect(isSubagentSession('interactive', { SENPI_TASK_MEMBER: 'run::alice' })).toBe(true)
  })
})
