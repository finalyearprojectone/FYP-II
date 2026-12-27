import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import jwt from 'jsonwebtoken'
import { testDatabase } from './test-database.mjs'
import { TERMS_VERSION } from '../../laiba/services/auction-policy.ts'

test('Notification delivery, visibility, idempotence and activity totals', async t => {
  const url = testDatabase()
  const schema = 'notice_' + randomUUID().replaceAll('-', '')
  url.searchParams.set('schema', schema)
  const origin = 'http://127.0.0.1:3319'
  Object.assign(process.env, {
    NODE_ENV: 'test', WEB_ORIGIN: origin, DATABASE_URL: url.href, BETTER_AUTH_SECRET: randomUUID(),
  })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js','migrate','deploy'])
  const { prisma } = await import('../../../database/prisma.ts')
  const { app } = await import('../../../app.ts')
  const { closeExpiredAuctions } = await import('../services/notifications.service.ts')
  assert.equal((await prisma.$queryRaw`SELECT current_schema() AS name`)[0].name, schema)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await prisma.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE')
    await prisma.$disconnect()
  })
  const base = 'http://127.0.0.1:' + server.address().port + '/api/'
  async function account(name, role) {
    const { id } = await prisma.user.create({ data: {
      name, role, email: name+'@example.test', verifiedAt: new Date(), passwordHash: 'unused',
    } })
    return session(id, 0)
  }
  function session(id, version) {
    const token = jwt.sign({ version }, process.env.BETTER_AUTH_SECRET, {
      subject: id, issuer: 'foundry-api', audience: 'foundry-web', expiresIn: '10m',
    })
    return { id, cookie: 'foundry_session=' + token }
  }
  const admin = await account('Moderator','ADMIN')
  const seller = await account('Seller','STUDENT')
  const org = await account('Publisher','COMMUNITY_MEMBER')
  const first = await account('First','BUYER')
  const second = await account('Second','BUYER')
  const people = [admin, seller, org, first, second]
  async function call(who, path, body, method = body ? 'POST' : 'GET', expected) {
    const res = await fetch(base + path, {
      method, headers: { origin, cookie: who.cookie, 'Content-Type':'application/json' },
      body: JSON.stringify(body),
    })
    const json = res.status === 204 ? {} : await res.json()
    assert.equal(expected ? res.status === expected : res.ok, true, path+' '+res.status+' '+JSON.stringify(json.error))
    return json.data
  }
  for (const path of ['admin/stats', 'admin/reports', 'admin/projects', 'users'])
    await call(org, path, undefined, 'GET', 403)
  await call(org, 'users/' + seller.id + '/suspension', {suspended:true}, 'PATCH', 403)
  const notes = async (who, kind) => (await call(who,'notifications')).items.filter(n => n.kind === kind)
  const count = async (who, kind, total) => assert.equal((await notes(who,kind)).length,total,who.id+' '+kind)
  const patch = (who,path,body) => call(who,path,body,'PATCH')
  const category = await prisma.projectCategory.create({ data: {name:'Campus',slug:'campus'} })
  const topic = await prisma.challengeCategory.create({ data: {name:'Mobility',slug:'mobility'} })
  const listing = { categoryId: category.id, title:'Campus transport', summary:'A shared campus transport planner',
    description:'A trip planner for students travelling to campus by bus.', techStack:['TypeScript'], confirmed:true }
  const project = await call(seller,'projects',listing)
  await count(admin,'submission',1)
  await count(first,'submission',0)
  const decision = status => patch(admin,'admin/projects/'+project.id+'/status',{status})
  await decision('REJECTED')
  await count(seller,'review',1)
  await patch(seller,'projects/'+project.id,listing)
  await count(admin,'submission',2)
  await Promise.all([decision('APPROVED'),decision('APPROVED')])
  await count(seller,'review',2)
  await count(seller,'project',0)
  for (const person of [first,second,admin,org]) await count(person,'project',1)
  const discussion = await call(org,'challenges',{ categoryId:topic.id,title:'Which buses serve our campus?',
    body:'Students need reliable information about which routes are available on campus before arriving for class.' })
  const path = 'challenges/'+discussion.id
  for (const person of people) await count(person,'discussion',1)
  const comment = await call(first,path+'/comments',{body:'Check the south entrance.'})
  await call(second,path+'/comments',{body:'Thanks for the tip.',parentId:comment.id})
  await count(first,'reply',1)
  await count(org,'comment',2)
  await Promise.all([1,2].map(() => call(first,path+'/votes',{},'PUT')))
  await call(first,path+'/votes',undefined,'DELETE')
  await call(first,path+'/votes',{},'PUT')
  await count(org,'upvote',1)
  await count(first,'upvote',0)
  for (const [field,id,owner] of [['challengeId',discussion.id,org],['commentId',comment.id,first],['projectId',project.id,seller]]) {
    const report = await call(second,'reports',{[field]:id,reason:'Confidential reporter information'})
    const note = (await notes(owner,'report'))[0]
    assert.ok(note)
    assert.doesNotMatch(JSON.stringify(note),/Confidential|Second|@example/)
    assert.ok(!JSON.stringify(note).includes(second.id))
    await patch(admin,'admin/reports/'+report.id+'/status',{status:'RESOLVED'})
  }
  await count(admin,'report',3)
  await count(second,'moderation',3)
  for (const [target,owner] of [[path,org],['comments/'+comment.id,first]]) {
    for (const hidden of [true,true,false]) {
      await patch(admin,'admin/'+target+'/moderation',{hidden})
      if (hidden && owner === org) {
        const note = (await notes(first,'discussion'))[0]
        assert.equal((await patch(first,'notifications/'+note.id+'/read',{})).href,'/challenges')
      }
    }
    await count(owner,'moderation',2)
  }
  const chat = await call(first,'conversations/start',{recipientId:seller.id,projectId:project.id})
  await call(first,'conversations/'+chat.id+'/messages',{body:'Private conversation contents'})
  await count(seller,'message',1)
  await count(admin,'message',0)
  const auction = await call(seller,'auctions',{projectId:project.id,startingBid:50000,endsAt:new Date(Date.now()+3600000),acknowledged:true,policyVersion:TERMS_VERSION})
  for (const person of people) await count(person,'auction',1)
  const auctionPath = 'auctions/'+auction.id
  await patch(seller,auctionPath+'/status',{status:'CANCELLED'})
  await patch(seller,auctionPath+'/status',{status:'ACTIVE'})
  await call(first,auctionPath+'/bids',{amount:50000,acknowledged:true,policyVersion:TERMS_VERSION})
  await call(second,auctionPath+'/bids',{amount:60000,acknowledged:true,policyVersion:TERMS_VERSION})
  assert.deepEqual(await call(first,'users/me/overview'),[1,1,1])
  assert.deepEqual(await call(seller,'users/me/overview'),[1,0,1])
  assert.deepEqual(await call(org,'users/me/overview'),[1,2,1])
  await count(first,'outbid',1)
  await count(seller,'bid',2)
  await count(admin,'bid',2)
  for (const bio of ['New biography','New biography']) await patch(seller,'users/me',{bio})
  await count(seller,'account',1)
  // Each freshly delivered link should resolve for its recipient while the target is visible.
  for (const person of people) {
    const { items } = await call(person,'notifications')
    for (const item of items) {
      const result = await patch(person,'notifications/'+item.id+'/read',{})
      assert.equal(result.href,item.href,item.kind)
      assert.match(result.href,/^\/(admin|projects|profile|dashboard|challenges|messages|auctions|my-bids|my-projects)(?:[/?#]|$)/)
      if (person !== admin) assert.ok(!result.href.startsWith('/admin'))
    }
  }
  // With bids, cancelling needs an administrator's approval.
  await call(seller,auctionPath+'/status',{status:'CANCELLED'},'PATCH',409)
  await count(first,'auction',1)
  await prisma.auction.update({where:{id:auction.id},data:{endsAt:new Date(0)}})
  await Promise.all([closeExpiredAuctions(),closeExpiredAuctions()])
  for (const person of [first,second]) await count(person,'closing',1)
  for (const person of [seller,admin]) await count(person,'closing',2)
  await count(org,'closing',0)
  for (const [person,href] of [[admin,'/auctions/'+auction.id],[seller,'/auctions/'+auction.id],[first,'/auctions/'+auction.id],[second,'/auctions/'+auction.id]]) {
    const closure = (await notes(person,'closing'))[0]
    assert.equal((await patch(person,'notifications/'+closure.id+'/read',{})).href,href)
  }
  for (const suspended of [true,true,false]) await patch(admin,'users/'+first.id+'/suspension',{suspended})
  await call(first,'auth/session',undefined,'GET',401)
  first.cookie = session(first.id, 1).cookie
  await count(first,'account',2)
  await count(admin,'account',2)
  const item = (await notes(seller,'message'))[0]
  await call(admin,'notifications/'+item.id+'/read',{},'PATCH',404)
  assert.equal((await patch(seller,'notifications/'+item.id+'/read',{})).href,'/messages?thread='+chat.id)
  await patch(seller,'notifications/read-all',{})
  await patch(seller,'notifications/'+item.id+'/unread',{})
  assert.equal((await call(seller,'notifications')).unread,1)
  await call(first,'admin/activity',undefined,'GET',403)
  const events = await call(admin,'admin/activity')
  assert.equal(events.find(e=>e.kind==='message').total,1)
  assert.equal(events.find(e=>e.kind==='discussion').total,1)
  assert.ok(events.every(e=>Object.keys(e).sort().join() === 'kind,total'))
  await call(first,path+'/comments/'+comment.id,undefined,'DELETE')
  await count(second,'moderation',4)
  await call(first,path+'/comments',{body:'New comment'})
  await call(admin,path,undefined,'DELETE')
  await count(first,'moderation',3)
  await count(org,'moderation',3)
  // Its auction ended with bids, so the seller cannot delete the project. It is withdrawn here instead.
  await call(seller,'projects/'+project.id,undefined,'DELETE',409)
  await prisma.project.update({where:{id:project.id},data:{status:'ARCHIVED'}})
  assert.equal((await patch(first,'notifications/'+(await notes(first,'project'))[0].id+'/read',{})).href,'/projects')
})
