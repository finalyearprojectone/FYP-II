import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
export async function browserTest({ origin, base, student, buyer, prisma, id, image, category, empty }) {
  const { chromium } = createRequire(import.meta.url)(
    process.env.PLAYWRIGHT_CORE || resolve('../.cache/qa/node_modules/playwright-core'),
  )
  const web = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', 'frontend', '-H', '127.0.0.1', '-p', new URL(origin).port],
    { cwd: '..', windowsHide: true, env: { ...process.env, NODE_ENV: 'production', API_INTERNAL_URL: base } },
  )
  let browser, page
  try {
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 200))
      if (web.exitCode !== null) throw Error('Next failed to start')
      if ((await fetch(origin + '/projects').catch(() => null))?.ok) break
    }
    browser = await chromium.launch({ channel: 'chrome', headless: true })
    const errors = []
    async function capture(name) {
      if (process.env.ARIBA_CAPTURE)
        await page.screenshot({ path: resolve(process.env.ARIBA_CAPTURE, name + '.png') })
    }
    async function open(who, width) {
      const p = await browser.newPage({ baseURL: origin, viewport: { width, height: 920 } })
      p.setDefaultTimeout(9000)
      p.on('pageerror', (e) => errors.push(e.message))
      if (who)
        await p
          .context()
          .addCookies([{ name: 'foundry_session', value: who.token, url: origin, httpOnly: true }])
      return p
    }
    async function layout() {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      assert.ok(overflow <= 1, page.url() + ' overflow ' + overflow)
    }
    page = await open(null, 375)
    await page.goto('/')
    await page.locator('#projects .listing-card').first().waitFor()
    await page.goto('/projects')
    await page.getByText('3 results', { exact: false }).waitFor()
    await layout()
    await capture('mobile-market')
    const categories = page.getByRole('combobox', { name: /Category/ })
    await categories.selectOption({ label: 'Healthcare' })
    assert.ok(!(await categories.locator('option').allTextContents()).includes('Health & access'))
    await page.getByText('No matching projects').waitFor()
    await categories.selectOption({ label: 'Web Development' })
    await categories.selectOption('')
    const technologies = page.getByRole('combobox', { name: /Technology/ })
    await technologies.selectOption('C++')
    await page.getByText('1 result', { exact: false }).waitFor()
    await technologies.selectOption('TensorFlow')
    await page.getByText('No matching projects').waitFor()
    await technologies.selectOption('')
    await page.getByText('3 results', { exact: false }).waitFor()
    await page.getByPlaceholder('Title, feature or technology').fill('No such project')
    await page.getByText('No matching projects').waitFor()
    await page.getByText('Clear Filters').first().click()
    await page.getByRole('combobox', { name: /Technology/ }).selectOption('React')
    await page.getByText('1 result', { exact: false }).waitFor()
    await page.getByText('View project', { exact: false }).first().click()
    await page.getByRole('button', { name: 'Screenshot 2' }).click()
    await layout()
    const download = page.waitForEvent('download')
    await page.getByText('Download guide.txt').click()
    assert.equal((await download).suggestedFilename(), 'guide.txt')
    const pdf = await page.pdf({ pageRanges: '1' })
    page = await open(student, 390)
    await page.goto('/projects/new')
    await page.locator('[name=title]').fill('Browser portfolio')
    await page.locator('[name=categoryId]').selectOption(category.id)
    await page.locator('[name=summary]').fill('A project created in Chrome')
    await page
      .locator('textarea[name=description]')
      .fill('Testing device uploads through the production Next proxy.')
    await page.locator('[name=features]').fill('Offline mode\nSaving')
    await page.getByPlaceholder('Search or type a custom tag').fill('Svelte')
    await page.getByText('+ Add technology').click()
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: image })
    await page.locator('.mp-file img').waitFor()
    await page
      .locator('input[accept=".pdf,.txt"]')
      .setInputFiles({ name: 'manual.pdf', mimeType: 'application/pdf', buffer: pdf })
    await page.locator('[name=confirmed]').check()
    await layout()
    await capture('mobile-form')
    await page.getByText('Submit for review').click()
    await page.waitForURL('**/my-projects')
    await page.reload()
    await page.getByText('Browser portfolio').waitFor()
    await page.getByRole('combobox', { name: /Technology/ }).selectOption('Svelte')
    await page.getByText('1 result', { exact: false }).waitFor()
    await layout()
    const card = page.locator('.listing-card').filter({ hasText: 'Browser portfolio' })
    await card.getByText('View', { exact: true }).click()
    await page.getByText('No screenshots yet').waitFor()
    await page.getByText(/Download manual.pdf/).waitFor()
    await page.locator('.mp-actions').getByText('Edit', { exact: true }).click()
    await page.locator('[name=title]').fill('Updated browser listing')
    await page.getByText('Remove document').click()
    await page.locator('[name=confirmed]').check()
    await page.getByText('Save changes').click()
    await page.locator('dialog button[value=ok]').click()
    await page.getByText('Updated browser listing').waitFor()
    const row = await prisma.project.findFirstOrThrow({ where: { title: 'Updated browser listing' } })
    await prisma.project.update({ where: { id: row.id }, data: { status: 'APPROVED' } })
    page = await open(buyer, 768)
    await page.addInitScript(() => localStorage.setItem('foundry-theme', 'dark'))
    await page.goto('/projects/' + row.id)
    await page.getByText('No documentation').waitFor()
    await page.locator('html.dark').waitFor()
    await layout()
    await capture('tablet-details')
    await page.getByText('Report Project').click()
    await page.locator('select[name=reason]').selectOption('Spam')
    await page.getByText('Send report').click()
    await page.getByText(/report was sent/).waitFor()
    await page.locator('select[name=reason]').selectOption('Spam')
    await page.getByText('Send report').click()
    await page.getByText(/already have an open/).waitFor()
    await page.getByText('Contact Project Owner').click()
    await page.waitForURL('**/messages?thread=*')
    page = await open(student, 1366)
    await page.goto('/my-projects')
    await page.getByText('Updated browser listing').waitFor()
    await layout()
    await capture('desktop-mine')
    await page
      .locator('.listing-card')
      .filter({ hasText: 'Updated browser listing' })
      .getByText('Delete')
      .click()
    await page.locator('dialog button[value=ok]').click()
    await page.getByText('Project deleted.').waitFor()
    assert.equal(await prisma.project.count({ where: { id: row.id } }), 0)
    await prisma.project.update({
      where: { id },
      data: { status: 'REJECTED', rejectionReason: 'Please check credits' },
    })
    await page.reload()
    await page.getByText('Please check credits').waitFor()
    await prisma.project.update({ where: { id }, data: { status: 'APPROVED', rejectionReason: null } })
    page = await open(empty, 375)
    await page.goto('/my-projects')
    await page.getByText('Your portfolio starts here').waitFor()
    await page.locator('.empty-state').getByText('Add project').click()
    await page.waitForURL('**/projects/new')
    await prisma.project.createMany({
      data: Array.from({ length: 13 }, (_, i) => ({
        ownerId: student.id,
        categoryId: category.id,
        status: 'APPROVED',
        slug: 'tour-' + i,
        title: 'Catalogue example ' + i,
        summary: 'Example for the browser pagination test',
        description: 'An isolated listing for testing page-by-page discovery.',
        techStack: ['Test stack'],
        expectedPrice: i + 1,
      })),
    })
    await page.goto('/projects')
    await page.getByRole('combobox', { name: /Technology/ }).selectOption('Test stack')
    await page.getByRole('combobox', { name: /Sort by/ }).selectOption('high')
    await page.getByText('13 results · Page 1 of 2').waitFor()
    await page.getByRole('button', { name: 'Next page' }).click()
    await page.getByText('13 results · Page 2 of 2').waitFor()
    await page.getByRole('heading', { name: 'Catalogue example 0', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Previous page' }).click()
    await page.getByLabel('Min price').fill('12')
    await page.getByLabel('Max price').fill('13')
    await page.getByText('2 results · Page 1 of 1').waitFor()
    await layout()
    assert.deepEqual(errors, [])
  } catch (e) {
    if (page) console.log(page.url(), (await page.locator('body').innerText()).slice(-900))
    throw e
  } finally {
    await browser?.close()
    web.kill()
  }
}
