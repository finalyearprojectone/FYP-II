const partSize = 3 * 1024 * 1024

export async function sendListing(
  path: string,
  method: string,
  form: FormData,
  progress: (percent: number) => void,
  send: (url: string, verb: string, body: Blob | FormData, track: typeof progress) => Promise<void>,
) {
  let bytes = 0
  form.forEach(value => { if (typeof value !== 'string') bytes += value.size })
  if (bytes <= partSize) return send(path, method, form, progress)

  const encoded = new Response(form)
  const contentType = encoded.headers.get('content-type')
  const body = await encoded.blob()
  const uploadId = crypto.randomUUID()
  for (let offset = 0; offset < body.size; offset += partSize) {
    const part = body.slice(offset, offset + partSize, 'application/octet-stream')
    await send('/api/proxy/projects/upload-parts/' + uploadId + '/' + offset / partSize, 'POST', part,
      n => progress(Math.floor(99 * (offset + part.size * n / 100) / body.size)))
  }
  const manifest = JSON.stringify({ uploadId, size: body.size, contentType })
  await send(path, method, new Blob([manifest], { type: 'application/json' }), () => {})
  progress(100)
}
