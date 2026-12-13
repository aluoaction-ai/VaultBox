import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer, type Socket } from 'node:net'
import { join, dirname } from 'node:path'
import { createSecureContext, getCACertificates, setDefaultCACertificates, TLSSocket } from 'node:tls'
import { expect, it } from 'vitest'
import { sendCode } from '../src/main/services/smtp-service'
import type { SmtpProfile } from '../src/main/security/safe-storage'

function testCertificate() {
  let openssl = 'openssl'
  if (process.platform === 'win32') {
    const git = execFileSync('where.exe', ['git.exe'], { encoding: 'utf8' }).split(/\r?\n/)[0]!
    openssl = join(dirname(git), '../usr/bin/openssl.exe')
  }
  const pem = execFileSync(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-noenc',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-keyout',
      '-',
      '-out',
      '-',
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  )
  const key = pem.match(/-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/)![0]
  const cert = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/)![0]
  return { key, cert }
}

const address = 'vault@example.invalid'
const profile: SmtpProfile = {
  address,
  host: '127.0.0.1',
  port: 465,
  tls: 'implicit',
  auth: 'password',
  credential: randomBytes(18).toString('hex'),
}

it('rejects header injection and incorrect Outlook authentication before sending', async () => {
  await expect(
    sendCode({ ...profile, address: address + '\r\nTo: me@localhost' }, '123456', 'bind'),
  ).rejects.toThrow('INVALID_SMTP')
  await expect(sendCode({ ...profile, host: 'smtp-mail.outlook.com' }, '123456', 'bind')).rejects.toThrow(
    'OAUTH_REQUIRED',
  )
})

it.each(['implicit', 'starttls'] as const)('sends a code to the bound mailbox over %s', async (mode) => {
  const certificate = testCertificate()
  const context = createSecureContext(certificate)
  const previous = getCACertificates()
  const sockets = new Set<Socket>()
  const recipients: string[] = []
  let authenticated = false,
    plaintextAuth = false,
    message = ''
  function attach(socket: Socket, secure: boolean, greeting: boolean) {
    const connection = secure ? new TLSSocket(socket, { isServer: true, secureContext: context }) : socket
    connection.on('error', () => socket.destroy())
    if (greeting) connection.write('220 localhost ESMTP\r\n')
    let input = '',
      reading = false
    function receive(chunk: Buffer) {
      input += chunk.toString()
      while (input.includes('\r\n')) {
        const end = input.indexOf('\r\n')
        const line = input.slice(0, end)
        input = input.slice(end + 2)
        if (reading) {
          if (line !== '.') {
            message += line + '\r\n'
            continue
          }
          reading = false
          connection.write('250 accepted\r\n')
        } else if (line.startsWith('EHLO')) {
          connection.write(
            secure ? '250-localhost\r\n250 AUTH PLAIN\r\n' : '250-localhost\r\n250 STARTTLS\r\n',
          )
        } else if (line === 'STARTTLS' && !secure) {
          connection.off('data', receive)
          connection.write('220 ready\r\n')
          attach(socket, true, false)
          return
        } else if (line.startsWith('AUTH ')) {
          plaintextAuth = !secure
          const fields = Buffer.from(line.split(' ')[2]!, 'base64').toString().split('\0')
          authenticated = fields[1] === address && fields[2] === profile.credential
          connection.write(authenticated ? '235 ok\r\n' : '535 denied\r\n')
        } else if (line.startsWith('MAIL FROM:')) connection.write('250 ok\r\n')
        else if (line.startsWith('RCPT TO:')) {
          recipients.push(line)
          connection.write('250 ok\r\n')
        } else if (line === 'DATA') {
          reading = true
          connection.write('354 send data\r\n')
        } else if (line === 'QUIT') connection.end('221 bye\r\n')
        else connection.write('500 unsupported\r\n')
      }
    }
    connection.on('data', receive)
  }
  const server = createServer((socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    attach(socket, mode === 'implicit', true)
  })
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const endpoint = server.address()
    if (!endpoint || typeof endpoint === 'string') throw new Error('No port')
    const target = { ...profile, port: endpoint.port, tls: mode }
    await expect(sendCode(target, '123456', 'recover')).rejects.toThrow('EMAIL_SEND_FAILED')
    expect(authenticated).toBe(false)
    setDefaultCACertificates([certificate.cert])
    await sendCode(target, '123456', 'recover')
    expect(authenticated).toBe(true)
    expect(plaintextAuth).toBe(false)
    expect(recipients).toEqual(['RCPT TO:<' + address + '>'])
    const [headers, ...body] = message.split('\r\n\r\n')
    const content = body.join('\r\n\r\n')
    const decoded = /encoding: base64/i.test(headers!) ? Buffer.from(content, 'base64').toString() : content
    expect(decoded).toContain('123456')
    expect(decoded).not.toContain(profile.credential)
  } finally {
    setDefaultCACertificates(previous)
    for (const socket of sockets) socket.destroy()
    server.close()
  }
})
