import type { EvidenceImage } from '../../types/auctions'

/** Images sent with a winner report. The API serves them only to administrators and the seller who sent them. */
export function EvidenceImages({ reportId, images }: { reportId: string; images: EvidenceImage[] }) {
  if (!images.length) return null
  return (
    <div className="evidence-images" role="group" aria-label="Evidence images">
      {images.map((image) => {
        const src = `/api/proxy/auctions/reports/${encodeURIComponent(reportId)}/evidence/${encodeURIComponent(image.id)}`
        return (
          <a key={image.id} href={src} target="_blank" rel="noreferrer">
            <img src={src} alt={'Evidence: ' + image.name} loading="lazy" />
          </a>
        )
      })}
    </div>
  )
}
