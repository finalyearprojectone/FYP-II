import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PDFDocument, PDFName } from 'pdf-lib'
import sharp from 'sharp'
import { prepareFiles } from '../services/files.ts'

async function upload(bytes, originalname = 'export.pdf', mimetype = 'application/pdf') {
  const buffer = Buffer.from(bytes)
  return prepareFiles([{ fieldname: 'document', originalname, mimetype, buffer, size: buffer.length }], [])
}

test('PDF exports preserve compressed pages, metadata, forms, annotations and opening views', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage()
  doc.setTitle('Documentation about /JS /AA /OpenAction')
  page.drawText('Standard form')
  doc.getForm().createTextField('name').addToPage(page)
  doc.catalog.set(PDFName.of('OpenAction'), doc.context.obj([page.ref, 'Fit']))
  page.node.set(PDFName.of('AA'), doc.context.obj({ O: { S: 'GoTo', D: [page.ref, 'Fit'] } }))
  for (const useObjectStreams of [true, false]) {
    const bytes = await doc.save({ useObjectStreams })
    const [file] = await upload(bytes)
    assert.deepEqual(file.content, bytes)
    assert.equal(file.mimeType, 'application/pdf')
  }
})

test('image-only PDF with generic browser MIME type', async () => {
  const doc = await PDFDocument.create()
  const png = await sharp({ create: { width: 20, height: 30, channels: 3, background: 'white' } }).png().toBuffer()
  doc.addPage().drawImage(await doc.embedPng(png))
  const bytes = await doc.save()
  await upload(bytes, 'scan.PDF', 'application/octet-stream')
  await assert.rejects(upload(bytes, 'scan.exe'), { statusCode: 400 })
  await assert.rejects(upload(bytes, 'scan.pdf', 'image/png'), { statusCode: 400 })
})

test('reject empty, fake, truncated and active documents including compressed actions', async () => {
  for (const bytes of ['', 'fake', '%PDF-1.7 fake /Type /Page startxref 9 %%EOF'])
    await assert.rejects(upload(bytes), { statusCode: 400 })
  for (const action of ['Launch', 'JavaScript', 'SubmitForm']) {
    const doc = await PDFDocument.create()
    doc.addPage()
    doc.catalog.set(PDFName.of('OpenAction'), doc.context.obj({ S: action }))
    await assert.rejects(upload(await doc.save()), { statusCode: 400 })
  }
  const doc = await PDFDocument.create()
  doc.addPage()
  await assert.rejects(upload((await doc.save()).slice(0, -20)), { statusCode: 400 })
  await doc.attach(new Uint8Array([1]), 'file.bin')
  await assert.rejects(upload(await doc.save()), { statusCode: 400 })
})
