import nodemailer from 'nodemailer'

function readConfig(env) {
  const from = env.CODEFUN_MAIL_FROM?.trim()
  if (!from) return null
  const url = env.CODEFUN_SMTP_URL?.trim()
  if (url) return { from, url }
  const host = env.CODEFUN_SMTP_HOST?.trim()
  if (!host) return null
  const port = Number.parseInt(env.CODEFUN_SMTP_PORT ?? '587', 10)
  const secureValue = env.CODEFUN_SMTP_SECURE?.trim().toLowerCase()
  const secure = secureValue ? secureValue === 'true' || secureValue === '1' : port === 465
  const user = env.CODEFUN_SMTP_USER?.trim()
  const pass = env.CODEFUN_SMTP_PASS
  const rejectUnauthorized =
    env.CODEFUN_SMTP_TLS_REJECT_UNAUTHORIZED?.trim().toLowerCase() !== 'false'
  return {
    from,
    transport: {
      host,
      port,
      secure,
      auth: user ? { user, pass: pass ?? '' } : undefined,
      tls: { rejectUnauthorized },
    },
  }
}

/** Returns null unless the SMTP settings are present. */
export function createMailer(env = process.env) {
  const config = readConfig(env)
  if (!config) return null
  const transport = nodemailer.createTransport(config.url ?? config.transport)
  return {
    async sendRecoveryLink({ to, link, expiresAt }) {
      const expires = new Date(expiresAt).toLocaleString('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'UTC',
      })
      await transport.sendMail({
        from: config.from,
        to,
        subject: 'Recover your Codefun account',
        text: [
          'Open this link to recover your account:',
          '',
          link,
          '',
          `The link expires ${expires} UTC and can be used once.`,
          'If you did not ask for it, you can ignore this email.',
        ].join('\n'),
        html: [
          '<p>Open this link to recover your account:</p>',
          `<p><a href="${link}">${link}</a></p>`,
          `<p>The link expires ${expires} UTC and can be used once.</p>`,
          '<p>If you did not ask for it, you can ignore this email.</p>',
        ].join(''),
      })
    },
  }
}
