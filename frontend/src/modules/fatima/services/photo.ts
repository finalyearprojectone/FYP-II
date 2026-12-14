import { apiRequest } from '@/lib/api'
type PhotoResponse = { data: { user: { id: string; imageUrl: string | null } } }
const endpoint = '/users/me/photo'
export function removePhoto() {
  return apiRequest<PhotoResponse>(endpoint, { method: 'DELETE' })
}

export function uploadPhoto(file: File, progress: (value: number) => void) {
  return new Promise<PhotoResponse>((resolve, reject) => {
    const request = new XMLHttpRequest()
    const failed = () => reject(new Error('Unable to upload your image. Please try again.'))
    request.open('POST', '/api/proxy' + endpoint)
    request.responseType = 'json'
    request.timeout = 90000
    request.upload.onprogress = (e) => {
      if (e.lengthComputable) progress(Math.floor((100 * e.loaded) / e.total))
    }
    request.onerror = request.ontimeout = request.onabort = failed
    request.onload = () => {
      if (request.status === 200 && request.response?.data?.user?.imageUrl) resolve(request.response)
      else if (request.response?.error?.message) reject(new Error(request.response.error.message))
      else failed()
    }
    const form = new FormData()
    form.append('photo', file)
    request.send(form)
  })
}
