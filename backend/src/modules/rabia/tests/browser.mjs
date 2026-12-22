import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { chromium } from '../../../../../.cache/qa/node_modules/playwright-core/index.mjs'

export async function verify({ origin, upstream, owner, student, input }) {
  const web = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', 'frontend', '-H', '127.0.0.1', '-p', new URL(origin).port],
    {
      cwd: '..',
      windowsHide: true,
      env: { ...process.env, NODE_ENV: 'production', API_INTERNAL_URL: upstream },
    },
  )
  let browser, page
  try {
    for (let i = 0; i < 80; i++) {
      await new Promise((resolve) => setTimeout(resolve, 250))
      assert.equal(web.exitCode, null)
      if ((await fetch(origin + '/challenges').catch(() => null))?.ok) break
    }
    browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true })
    page = await browser.newPage({ baseURL: origin })
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    const button = (name) => page.getByRole('button', { name, exact: true })
    const field = (name) => page.locator('[name="' + name + '"]')
    const see = (text) => page.getByText(text, { exact: true }).first().waitFor()
    async function login({ email, password }) {
      const result = await page.request.post('/api/proxy/auth/login', {
        headers: { origin },
        data: { email, password },
      })
      assert.equal(result.status(), 200)
    }
    async function layouts() {
      for (const width of [360, 768, 1440]) {
        await page.setViewportSize({ width, height: 850 })
        for (const theme of ['dark', 'light']) {
          await page.evaluate((theme) => localStorage.setItem('foundry-theme', theme), theme)
          await page.reload()
          await page.locator('html.' + theme).waitFor()
          await page.locator('.listing-card.discussion, .challenge-body, [name=title]').first().waitFor()
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            page.url() + ' overflow ' + width + ' ' + theme,
          )
        }
      }
    }
    await page.route(
      '**/api/proxy/challenges?*',
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 800))
        await route.fulfill({ status: 503, json: { error: { message: 'Unavailable' } } })
      },
      { times: 1 },
    )
    await page.goto('/challenges')
    await page.locator('.skeleton').first().waitFor()
    await page.getByText(/Discussions could not load/).waitFor()
    await page.reload()
    await layouts()
    await page.getByPlaceholder('Search by question or issue').fill('nomatchingtopic')
    await see('No matching discussions')
    await button('Clear Filters').click()
    await page.locator('.listing-card.discussion').first().waitFor()
    await page.locator('.marketplace-controls select').selectOption('food-systems')
    await page.locator('.listing-card.discussion').filter({ hasText: 'surplus meals' }).waitFor()
    await page
      .locator('.listing-card.discussion')
      .filter({ hasText: 'urban drains' })
      .waitFor({ state: 'detached' })
    await page.getByText('Join discussion').first().click()
    await see('Sign in to participate')
    await login(owner)
    await page.goto('/challenges/new')
    await layouts()
    await button('Publish discussion').click()
    assert.equal(await field('title').evaluate((el) => el.validity.valueMissing), true)
    const title = 'How can rural students access offline lessons?'
    await field('title').fill(title)
    await field('categoryId').selectOption({ label: 'Education' })
    await field('body').fill(
      'Students in remote villages have limited internet access and share phones. How can schools deliver accessible lessons and collect feedback offline?',
    )
    await button('Publish discussion').click()
    await see('No perspectives yet')
    const url = page.url()
    await button('Edit discussion').click()
    await field('categoryId').selectOption(input.categoryId)
    await field('title').fill(title + ' Updated')
    await button('Save changes').click()
    await see('Discussion updated.')
    await page.getByText(/Environment · Community challenge/i).waitFor()
    await page.reload()
    await page.getByText(/Environment · Community challenge/i).waitFor()
    await page.goto('/dashboard')
    await page
      .getByText(title + ' Updated')
      .first()
      .waitFor()
    await login(student)
    await page.goto(url)
    await page.locator('#comment').waitFor()
    assert.equal(await button('Delete discussion').count(), 0)
    await page.locator('#comment').fill('Which schools have solar power?')
    await button('Post perspective').click()
    await see('Which schools have solar power?')
    await page.locator('#comment').fill('Radio might help too.')
    await button('Post perspective').click()
    await see('Radio might help too.')
    await page.getByRole('button', { name: /^Upvote/ }).click()
    await page.locator('[aria-pressed=true]').first().waitFor()
    await page.reload()
    await page.getByRole('button', { name: /Remove upvote.*1/ }).click()
    await page.getByRole('button', { name: /^Upvote.*0/ }).waitFor()
    await login(owner)
    await page.goto(url)
    await page.locator('.report-panel summary').click()
    await field('reason').fill('Please check whether this topic overlaps a prior discussion.')
    await button('Send report').click()
    await page.getByText(/report was sent/).waitFor()
    await button('Reply').first().click()
    await page.locator('.thread-editor textarea').fill('Two schools have solar panels.')
    await button('Post reply').click()
    await see('Two schools have solar panels.')
    await layouts()
    await button('View Replies (1)').click()
    assert.deepEqual(await page.locator('.comment-card p').allTextContents(), [
      'Which schools have solar power?',
      'Two schools have solar panels.',
      'Radio might help too.',
    ])
    await page.locator('.comment-reply').getByText('Edit', { exact: true }).click()
    await page.locator('.comment-reply textarea').fill('Three schools have solar panels.')
    await button('Save comment').click()
    await see('Three schools have solar panels.')
    // A second account replies without reloading the first account's open discussion.
    const other = await browser.newPage({ baseURL: origin, viewport: { width: 320, height: 760 } })
    other.setDefaultTimeout(10000)
    const loginResult = await other.request.post('/api/proxy/auth/login', {
      headers: { origin }, data: { email: student.email, password: student.password },
    })
    assert.equal(loginResult.status(), 200)
    await other.goto(url)
    const action = (scope, name) => scope.getByRole('button', { name, exact: true })
    await action(other, 'View Replies (1)').click()
    const firstReply = other.locator('.comment-reply').first()
    await action(firstReply, 'Like').click()
    await action(firstReply, 'Like · 1').waitFor()
    await action(firstReply, 'Reply').click()
    await other.locator('.thread-editor textarea').fill('Can they charge batteries too?')
    await action(other, 'Post reply').click()
    await other.getByText('Can they charge batteries too?', {exact:true}).waitFor()
    await button('Hide Replies (2)').waitFor()
    await button('View Replies (1)').click()
    const nested = page.locator('.comment-reply').last()
    assert.equal(await nested.locator('.thread-mention').innerText(), '@sara')
    await action(nested,'Like').click()
    await action(nested,'Like · 1').waitFor()
    await action(nested,'Reply').click()
    await page.locator('.thread-editor textarea').fill('Yes, with a storage system.')
    await button('Post reply').click()
    await see('Yes, with a storage system.')
    await action(other,'Hide Replies (3)').click()
    await action(other,'View Replies (3)').waitFor()
    await other.locator('.notice-trigger').click()
    await other.locator('.notice-item').filter({hasText:'replied to your comment'}).first().click()
    await other.getByText('Yes, with a storage system.', {exact:true}).waitFor()
    for (let i = 0; i < 4; i++) {
      await action(other.locator('.comment-reply').last(),'Reply').click()
      await other.locator('.thread-editor textarea').fill('Follow-up number ' + i)
      await action(other,'Post reply').click()
      await other.getByText('Follow-up number ' + i, {exact:true}).waitFor()
    }
    for (const width of [320, 390, 768, 1440]) {
      await other.setViewportSize({ width, height: 850 })
      for (const theme of ['dark','light']) {
        await other.evaluate(mode => document.documentElement.className = mode, theme)
        await other.locator('.comment-reply').last().scrollIntoViewIfNeeded()
        assert.ok(await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.comment-card')].every(card => card.scrollWidth <= card.clientWidth+1)))
        if (process.env.THREAD_SCREENSHOTS) await other.screenshot({path:'../.cache/qa/reply-'+width+theme+'.jpg'})
      }
    }
    await other.reload()
    await other.getByText('Yes, with a storage system.', {exact:true}).waitFor()
    const savedLike = action(other.locator('.comment-reply').first(),'Like · 1')
    await savedLike.waitFor()
    await other.locator('.comment-reply').first().locator('button[aria-pressed=true]').waitFor()
    await savedLike.click()
    await action(other.locator('.comment-reply').first(),'Like').waitFor()
    await other.close()
    await page.locator('.comment-reply').first().getByText('Delete', { exact: true }).click()
    await button('Confirm deletion').click()
    await see('Comment deleted.')
    await page.locator('main').getByRole('button', { name: 'Delete discussion' }).click()
    await page.locator('dialog.prompt').getByText('Cancel').click()
    await page.locator('dialog.prompt').waitFor({ state: 'hidden' })
    await page.locator('main').getByRole('button', { name: 'Delete discussion' }).click()
    await page.locator('dialog.prompt').getByText('Delete discussion', { exact: true }).click()
    await page.waitForURL(origin + '/challenges')
    await page.locator('.listing-card.discussion').first().waitFor()
    assert.equal(await page.locator('main').getByText(title + ' Updated').count(), 0)
    await page.route(
      '**/api/proxy/challenges?*',
      (route) => route.fulfill({ json: { data: [], pagination: { more: false } } }),
      { times: 1 },
    )
    await page.reload()
    await page.locator('.empty-state.community').waitFor()
    assert.deepEqual(errors, [])
  } catch (error) {
    console.error(
      page?.url(),
      await page
        ?.locator('main')
        .innerText({ timeout: 1000 })
        .catch(() => ''),
    )
    throw error
  } finally {
    await browser?.close()
    web.kill()
  }
}
