// Run from backend with tsx. Only the generated schema belongs to this process.
import { randomUUID } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { SMTPServer } from 'smtp-server'
import sharp from 'sharp'
import { hashPassword } from '../services/password.service.ts'

import { testDatabase } from './test-database.mjs'

const db = testDatabase({ demo: true })
const schema = 'demo_' + randomUUID().replaceAll('-', '')
db.searchParams.set('schema', schema)
const origin = 'http://127.0.0.1:3317'
const password = process.env.DEMO_PASSWORD || randomUUID() + 'Aa1!'
if (password.length < 16) throw Error('Use a temporary demo password of 16+ characters')
const codes = []
const smtp = new SMTPServer({
  disabledCommands: ['AUTH','STARTTLS'],
  onData(stream, session, done) {
    let raw = ''
    stream.on('data', chunk => { raw += chunk })
    stream.on('end', () => {
      const code = raw.match(/(?:^|\s)(\d{6})(?:\s|$)/)?.[1]
      if (code) codes.push(code)
      done()
    })
  },
})
await new Promise(resolve => smtp.listen(0, '127.0.0.1', resolve))
Object.assign(process.env, {
  NODE_ENV: 'test', DATABASE_URL: db.href, WEB_ORIGIN: origin, BETTER_AUTH_SECRET: randomUUID(),
  OTP_SECRET: randomUUID(), SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.server.address().port),
  SMTP_USER: '', SMTP_PASS: '', EMAIL_FROM: 'test@example.test', AI_GATEWAY_API_KEY: '',
})
execFileSync(process.execPath, ['node_modules/prisma/build/index.js','migrate','deploy'], {stdio:'ignore'})
const { prisma } = await import('../../../database/prisma.ts')
const { savePhoto } = await import('../services/photo.service.ts')
if ((await prisma.$queryRaw`SELECT current_schema() AS name`)[0].name !== schema)
  throw Error('Unexpected test schema')
const { app } = await import('../../../app.ts')
const server = app.listen(0, '127.0.0.1')
await once(server,'listening')
const upstream = 'http://127.0.0.1:' + server.address().port
let web
try {
  const passwordHash = await hashPassword(password)
  async function account(name, role, isSuspended = false) {
    return prisma.user.create({ data: {
      name: 'Demo ' + name, email: name.toLowerCase() + '@example.test', role, isSuspended,
      verifiedAt: new Date(), passwordHash, bio: 'Fictional campus demo account',
    } })
  }
  const admin = await account('Admin','ADMIN')
  const owner = await account('Student','STUDENT')
  const buyer = await account('Buyer','BUYER')
  const member = await account('Community','COMMUNITY_MEMBER')
  await account('Suspended','BUYER',true)
  const image = await sharp({ create: { width: 80, height: 80, channels: 3, background: '#7654dc' } }).webp().toBuffer()
  await savePhoto(owner.id, image)
  const category = await prisma.projectCategory.create({ data: { name: 'Campus', slug: 'campus' } })
  const projects = []
  for (const [status,title] of [['APPROVED','Campus shuttle tracker'],['PENDING','Accessible campus map'],['REJECTED','Study room planner']]) {
    projects.push(await prisma.project.create({data:{
      status, title, slug: title.toLowerCase().replaceAll(' ','-'), ownerId: owner.id,
      categoryId: category.id, techStack: ['TypeScript'], summary: title + ' for university students',
      description: 'Student-built tool to help new students navigate daily campus life.',
      rejectionReason: status === 'REJECTED' ? 'Please include documentation.' : null,
    }}))
  }
  const projectId = projects[0].id
  await prisma.auction.create({ data: {
    projectId, status: 'ACTIVE', startingBid: 100, endsAt: new Date(Date.now() + 86400000),
    bids: { create: { bidderId: buyer.id, amount: 125 } },
  } })
  const ids = [owner.id,buyer.id].sort()
  await prisma.conversation.create({data:{
    projectId, participantKey: JSON.stringify([projectId,...ids]), members:{connect:ids.map(id=>({id}))},
    messages:{create:{senderId:buyer.id,body:'Does the shuttle tracker work offline?'}},
  }})
  const topic = await prisma.challengeCategory.create({data:{name:'Transport',slug:'transport'}})
  const challenge = await prisma.challenge.create({data:{
    title:'How can commuters avoid missing the bus?', body:'The bus timetable changes every week.',
    categoryId:topic.id, authorId:member.id,
  }})
  const comment = await prisma.comment.create({data:{
    challengeId:challenge.id, authorId:owner.id, body:'A shared schedule could help.',
  }})
  for (const [status,target] of [['OPEN',{commentId:comment.id}],['RESOLVED',{challengeId:challenge.id}],['DISMISSED',{projectId}]]) {
    await prisma.report.create({data:{...target,status,authorId:buyer.id,reason:'Please check the timetable source.',
      ...(status === 'OPEN' ? {} : {reviewerId:admin.id,resolvedAt:new Date()})}})
  }
  web = spawn(process.execPath, ['node_modules/next/dist/bin/next','start','frontend','-H','127.0.0.1','-p','3317'], {
    cwd:'..', windowsHide:true, env:{...process.env,NODE_ENV:'production',API_INTERNAL_URL:upstream},
  })
  for (let i=0;i<80;i++) {
    if (web.exitCode !== null) throw Error('Next failed to start. Build first and check port 3317.')
    await new Promise(resolve=>setTimeout(resolve,250))
    if ((await fetch(origin+'/sign-in').catch(()=>null))?.ok && web.exitCode === null) break
    if (i===79) throw Error('Next did not become ready')
  }
  if (process.argv.includes('--browser')) {
    const { verify } = await import('./browser.mjs')
    await verify({ origin,password,codes,image,challengeId:challenge.id })
  } else {
    if (!process.env.DEMO_PASSWORD) throw Error('Set DEMO_PASSWORD for manual use')
    console.log('Demo ready at ' + origin + '. Press Enter to stop and clean up.')
    await once(process.stdin,'data')
  }
} finally {
  web?.kill()
  server.close()
  smtp.close()
  // Identifier generated here, never read from configuration or user input.
  await prisma.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE')
  await prisma.$disconnect()
}
