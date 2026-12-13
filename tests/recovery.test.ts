import { expect, it } from 'vitest'
import { EmailChallenge } from '../src/main/security/recovery-session'

function fake() {
  let now = 0
  let latest = ''
  const challenge = new EmailChallenge(() => now)
  const send = () =>
    challenge.send('v1', async (value) => {
      latest = value
    })
  return {
    challenge,
    send,
    code: () => latest,
    advance: (ms: number) => {
      now += ms
    },
  }
}

it('permits the fifth attempt, then rejects replay', async () => {
  const { challenge, send, code } = fake()
  await send()
  expect(code()).toMatch(/^\d{6}$/)
  for (let i = 0; i < 4; ++i) expect(() => challenge.consume('v1', 'invalid')).toThrow()
  challenge.consume('v1', code())
  expect(() => challenge.consume('v1', code())).toThrow()
})
it('invalidates after five failed attempts', async () => {
  const { challenge, send, code } = fake()
  await send()
  for (let i = 0; i < 5; ++i) expect(() => challenge.consume('v1', 'invalid')).toThrow()
  expect(() => challenge.consume('v1', code())).toThrow()
})
it('expires after 5 minutes', async () => {
  const { challenge, send, code, advance } = fake()
  await send()
  advance(300000)
  expect(() => challenge.consume('v1', code())).toThrow()
})
it('limits resends and invalidates on failed resend', async () => {
  const { challenge, send, code, advance } = fake()
  await send()
  advance(59999)
  await expect(send()).rejects.toThrow('RESEND_COOLDOWN')
  advance(1)
  await expect(
    challenge.send('v1', async () => {
      throw new Error('test')
    }),
  ).rejects.toThrow('EMAIL_SEND_FAILED')
  expect(() => challenge.consume('v1', code())).toThrow()
})
it('binds to a single encrypted revision', async () => {
  const { challenge, send, code } = fake()
  await send()
  expect(() => challenge.consume('v2', code())).toThrow()
  expect(() => challenge.consume('v1', code())).toThrow()
})
it('refuses in-flight delivery and stale completions after cancellation', async () => {
  const { challenge } = fake()
  let done!: () => void
  const pending = challenge.send('v1', async (code) => {
    expect(() => challenge.consume('v1', code)).toThrow()
    await new Promise<void>((resolve) => {
      done = resolve
    })
  })
  challenge.clear()
  done()
  await expect(pending).rejects.toThrow('EMAIL_SEND_FAILED')
})
