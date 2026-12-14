import nodemailer from 'nodemailer'
import type { CodePurpose } from '@prisma/client'

function transport() {
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASS: pass, EMAIL_FROM: from } = process.env
  const port = Number(process.env.SMTP_PORT)
  const local = process.env.NODE_ENV === 'test' && host === '127.0.0.1'
  if (!host || !from || !Number.isInteger(port) || port < 1 || port > 65535 || (!local && (!user || !pass)))
    throw new Error('SMTP configuration missing')
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: !local,
    ignoreTLS: local,
    auth: local ? undefined : { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    disableFileAccess: true,
    disableUrlAccess: true,
  })
}
export async function deliver(email: string, purpose: CodePurpose, code: string) {
  const signup = purpose === 'SIGNUP'
  const title = signup ? 'Welcome to Foundry' : 'Reset your Foundry password'
  const intro = signup
    ? 'Verify your email to finish creating your account.'
    : 'Use this code to continue your password reset.'
  const notice =
    'Never share this code. If you did not request this ' +
    (signup ? 'account' : 'password reset') +
    ', ignore this message.'
  const text = [title, intro, code, 'This code expires in 5 minutes.', notice].join('\n\n')
  const html = `<div style="background:#f3f1ff;padding:28px;font:16px/1.6 Arial;color:#181839"><div style="max-width:490px;margin:auto;background:white;padding:32px;border-radius:20px"><b style="color:#6438db">Foundry</b><h2>${title}</h2><p>${intro}</p><div style="background:#f2efff;color:#4c29b5;font-size:32px;letter-spacing:7px;text-align:center;padding:16px;border-radius:12px">${code}</div><p>This code expires in <b>5 minutes</b>.</p><small>${notice}</small></div></div>`
  const result = await transport().sendMail({
    from: process.env.EMAIL_FROM,
    to: email,
    subject: title,
    text,
    html,
  })
  if (!result.accepted.length) throw Error('Message rejected')
}
