import { createTransport } from 'nodemailer'
import { smtp, type SmtpProfile } from '../security/safe-storage'
import { EmailChallenge } from '../security/recovery-session'
import { digest } from '../security/safe-storage'

function validate(input: SmtpProfile): SmtpProfile {
  const result = smtp.safeParse(input)
  if (!result.success) throw new Error('INVALID_SMTP')
  const { host, auth } = result.data
  if (host.split('.').some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)))
    throw new Error('INVALID_SMTP')
  if (host.toLowerCase() === 'smtp-mail.outlook.com' && auth !== 'oauth2') throw new Error('OAUTH_REQUIRED')
  return result.data
}

// No recipient, body, raw transport options or attachment paths come from the renderer.
export async function sendCode(input: SmtpProfile, code: string, purpose: 'bind' | 'recover') {
  const profile = validate(input)
  if (!/^\d{6}$/.test(code)) throw new Error('INVALID_CODE')
  const { host, port, address, credential } = profile
  const transport = createTransport({
    host,
    port,
    name: 'vaultbox.local',
    secure: profile.tls === 'implicit',
    requireTLS: profile.tls === 'starttls',
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    auth:
      profile.auth === 'oauth2'
        ? { type: 'OAuth2', user: address, accessToken: credential }
        : { user: address, pass: credential },
    dnsTimeout: 10000,
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 20000,
    disableFileAccess: true,
    disableUrlAccess: true,
    logger: false,
    debug: false,
  })
  try {
    const action = purpose === 'bind' ? '绑定恢复邮箱' : '重设主密码'
    const result = await transport.sendMail({
      envelope: { from: address, to: [address] },
      from: { name: 'VaultBox', address },
      to: address,
      subject: 'VaultBox · ' + action,
      text: [
        '你正在' + action + '。',
        '',
        code,
        '',
        '验证码 5 分钟内有效，请勿转发。',
        '如果你没有发起此操作，请忽略本邮件并检查本机安全。',
      ].join('\n'),
    })
    if (result.accepted.length !== 1 || result.rejected.length !== 0) throw new Error()
  } catch {
    throw new Error('EMAIL_SEND_FAILED')
  } finally {
    transport.close()
  }
}

export function sendRecoveryCode(profile: SmtpProfile, code: string) {
  return sendCode(profile, code, 'recover')
}

export class EmailBinding {
  readonly #challenge = new EmailChallenge()
  constructor(private deliver: (profile: SmtpProfile, code: string) => Promise<void>) {}
  cancel() {
    this.#challenge.clear()
  }

  // Controller requires a verified vault session or the first-run enrollment session.
  async request(file: Buffer, profile: SmtpProfile) {
    const input = validate(profile)
    const version = digest(JSON.stringify([digest(file), input]))
    await this.#challenge.send(
      version,
      (code) => this.deliver(input, code),
      digest(input.address.toLowerCase()),
    )
  }
  confirm(file: Buffer, profile: SmtpProfile, code: string) {
    const input = validate(profile)
    this.#challenge.consume(digest(JSON.stringify([digest(file), input])), code)
    return input
  }
}
