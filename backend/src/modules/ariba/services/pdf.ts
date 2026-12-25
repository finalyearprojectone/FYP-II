import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFStream, PDFString } from 'pdf-lib'

const unsafeKeys = new Set(['JS', 'JavaScript', 'EmbeddedFiles', 'EF', 'RichMediaContent', 'XFA'])
const unsafeNames = new Set([
  'JavaScript', 'Launch', 'EmbeddedFile', 'RichMedia', 'Movie', 'Sound', 'Rendition',
  'SubmitForm', 'ImportData', 'GoToE', 'GoToR', 'FileAttachment',
])

export async function validPdf(buffer: Buffer) {
  if (!/^%PDF-[12]\.\d/.test(buffer.toString('latin1', 0, 8))) return false
  const end = /startxref\s+(\d{1,10})\s+%%EOF\s*$/.exec(buffer.toString('latin1', Math.max(0, buffer.length - 1024)))
  if (!end) return false
  const offset = Number(end[1])
  const xref = buffer.toString('latin1', offset, offset + 64)
  if (!/^(xref\s|\d{1,10}\s+\d{1,5}\s+obj\b)/.test(xref)) return false
  try {
    const pdf = await PDFDocument.load(buffer, { updateMetadata: false, throwOnInvalidObject: true })
    if (!pdf.getPages().length) return false

    // Inspect parsed dictionaries, including compressed objects. References are
    // enumerated separately, so page/parent links cannot cause traversal cycles.
    const pending = pdf.context.enumerateIndirectObjects().map(([, object]) => object)
    while (pending.length) {
      const object = pending.pop()
      if (object instanceof PDFStream) pending.push(object.dict)
      if (object instanceof PDFArray) for (const item of object.asArray()) pending.push(item)
      if (!(object instanceof PDFDict)) continue
      for (const [key, value] of object.entries()) {
        const name = key.decodeText()
        if (unsafeKeys.has(name)) return false
        if (name === 'S' || name === 'Type' || name === 'Subtype') {
          const target = pdf.context.lookup(value)
          if (target instanceof PDFName && unsafeNames.has(target.decodeText())) return false
        }
        if (name === 'URI') {
          const uri = pdf.context.lookup(value)
          if ((uri instanceof PDFString || uri instanceof PDFHexString) &&
              /^(javascript|data|file|vbscript):/i.test(uri.decodeText().replace(/[\x00-\x20]/g, ''))) return false
        }
        pending.push(value)
      }
    }
    return true
  } catch {
    return false
  }
}
