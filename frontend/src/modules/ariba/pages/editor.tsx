'use client'
import { priceDraft, priceError } from '../price'
import { CategoryPicker } from '@/components/category-picker'
import { PanelSkeleton, WaitStatus } from '@/components/loading'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useRef, useState, useEffect, type FormEvent } from 'react'
import useSWR, { mutate as refreshOptions } from 'swr'
import { apiRequest } from '@/lib/api'
import { useDecision } from '@/components/decision'
import { useViewer } from '../components/management'
import { ExistingAuction } from '../components/existing-auction'
import { listProjectCategories, uploadListing, type ProjectCategory } from '../services/projects'
import type { Project } from '../types'

type Item = { id: string; kind: string; shared: boolean; name: string; url?: string; file?: File }
function Preview({ item }: { item: Item }) {
  const [url, set] = useState(item.url)
  useEffect(() => {
    if (!item.file) return
    const src = URL.createObjectURL(item.file)
    set(src)
    return () => URL.revokeObjectURL(src)
  }, [item])
  if (item.kind === 'document')
    return (
      <a className="link-arrow" download={item.name} href={url}>
        {item.name}
      </a>
    )
  return <img src={url} alt={item.name} />
}

export default function Editor() {
  const { id } = useParams<{ id?: string }>()
  const { user, loading } = useViewer()
  const categories = useSWR('/categories/projects', listProjectCategories)
  const limits = useSWR('/projects/limits', () => apiRequest<{ fileLimit: number; submissionLimit?: number }>('/projects/limits'))
  const { data, error, mutate } = useSWR(
    id && user?.role === 'STUDENT' ? ['edit', id, user.id] : null,
    () => apiRequest<{ data: Project }>('/projects/' + encodeURIComponent(id!) + '/manage'),
    {
      shouldRetryOnError: false,
      dedupingInterval: 0,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    },
  )
  if (!loading && user?.role !== 'STUDENT')
    return <p className="status-box">Only students can submit projects.</p>
  if (error || categories.error || limits.error || data?.data.status === 'ARCHIVED')
    return (
      <p role="alert" className="status-box">
        Cannot open this editor. Check your access and connection.
      </p>
    )
  if (loading || !categories.data || !limits.data || (id && !data)) return <PanelSkeleton kind="form" />
  return (
    <main className="subpage mp">
      <div className="shell narrow-shell">
        <Link href="/my-projects" className="back-link">
          ← My projects
        </Link>
        <span className="section-kicker">Student portfolio</span>
        <h1>
          {id ? 'Edit' : 'Share'} <em>your project</em>
        </h1>
        <p className="section-intro">Submissions and changes stay private until approved.</p>
        <ListingForm
          key={data?.data.updatedAt ?? 'new'}
          project={data?.data}
          categories={categories.data.data}
          limit={limits.data.fileLimit}
          submissionLimit={limits.data.submissionLimit ?? 20 * 1048576}
        />
        {data && <ExistingAuction project={data.data} mutate={mutate} />}
      </div>
    </main>
  )
}

function ListingForm({
  project: p,
  categories,
  limit,
  submissionLimit,
}: {
  project?: Project
  categories: ProjectCategory[]
  limit: number
  submissionLimit: number
}) {
  const router = useRouter()
  const ask = useDecision()
  const counter = useRef(0)
  const [items, set] = useState<Item[]>(() => [
    ...(p?.documents ?? []),
    ...(p?.coverUrl && !p.documents.some((d) => d.kind === 'cover')
      ? [{ id: 'legacy', url: p.coverUrl, name: 'Cover', kind: 'cover', shared: true }]
      : []),
  ])
  const [error, show] = useState('')
  const [selectionError, selection] = useState('')
  const [progress, track] = useState<number | null>(null)
  const [tags, setTags] = useState(p?.techStack ?? [])
  const [tag, input] = useState('')
  const suggestions = useSWR('/projects/technologies', () =>
    apiRequest<{ data: string[] }>('/projects/technologies'),
  )
  const addTags = () => {
    setTags([...new Set([...tags, ...lines(tag, ',')])])
    input('')
  }
  function lines(value: string, separator: string) {
    return value
      .split(separator)
      .map((v) => v.trim())
      .filter(Boolean)
  }
  function pick(kind: string, files: File[], replace?: string) {
    if (!files.length) return
    const document = kind === 'document'
    if (
      files.some(
        (f) =>
          !f.size || f.size > limit || !(document ? /\.(pdf|txt)$/i : /\.(png|jpe?g|webp)$/i).test(f.name),
      )
    )
      return selection('Choose a supported, non-empty file within the displayed size limit.')
    const next = [
      ...items.filter((i) => i.id !== replace && !(kind === 'cover' && i.kind === kind)),
      ...files.map((file) => ({
        file,
        kind,
        name: file.name,
        id: 'picked-' + ++counter.current,
        shared: !document,
      })),
    ]
    if (
      next.filter((i) => i.kind === kind).length > (document ? 4 : 8) ||
      next.reduce((n, i) => n + (i.file?.size ?? 0), 0) > submissionLimit
    )
      return selection(`Selection exceeds the file count or ${submissionLimit / 1048576} MiB submission limit.`)
    selection('')
    set(next)
  }
  function picker(kind: string, replace?: string) {
    return (
      <label className="mp-picker">
        {replace ? 'Replace' : 'Choose ' + kind + (kind === 'cover' ? '' : 's')}
        <input
          type="file"
          multiple={!replace && kind !== 'cover'}
          accept={kind === 'document' ? '.pdf,.txt' : 'image/png,image/jpeg,image/webp'}
          onChange={(e) => {
            pick(kind, Array.from(e.target.files ?? []), replace)
            e.target.value = ''
          }}
        />
      </label>
    )
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const value = (k: string) => String(form.get(k) ?? '').trim()
    const documents = items.filter((i) => i.kind === 'document')
    const fields = {
      title: value('title'),
      summary: value('summary'),
      description: value('description'),
      categoryNames: form.getAll('categoryName').map(String),
      features: lines(value('features'), '\n'),
      techStack: [...new Set([...tags, ...lines(tag, ',')])],
      expectedPrice: value('expectedPrice') ? Number(value('expectedPrice').replaceAll(',', '')) : null,
      demoUrl: value('demoUrl') || null,
      repositoryUrl: value('repositoryUrl') || null,
      videoUrl: value('videoUrl') || null,
      confirmed: form.has('confirmed'),
      clearCover: !items.some((i) => i.kind === 'cover'),
      remove: p?.documents.filter((d) => !items.some((i) => i.id === d.id)).map((d) => d.id) ?? [],
      publicDocuments: documents.filter((d) => d.file).map((d) => d.shared),
      share: Object.fromEntries(documents.filter((d) => !d.file).map((d) => [d.id, d.shared])),
    }
    if (
      p &&
      (await ask({ title: 'Save changes and return this project to review?', action: 'Save changes' })) ===
        null
    )
      return
    const body = new FormData()
    body.append('listing', JSON.stringify(fields))
    for (const i of items) if (i.file) body.append(i.kind, i.file)
    show('')
    track(0)
    try {
      await uploadListing(p?.id, body, track)
      void refreshOptions('/categories/projects')
      sessionStorage.setItem(
        'listing-result',
        p ? 'Changes saved and submitted for review.' : 'Project submitted for review.',
      )
      router.push('/my-projects')
    } catch (e) {
      show((e as Error).message)
      track(null)
    }
  }
  return (
    <form className="form-stack" onSubmit={submit}>
      <fieldset disabled={progress !== null} className="mp-fields">
        <h2>01 · Project overview</h2>
        <label>
          Project title
          <input name="title" defaultValue={p?.title} required minLength={4} maxLength={100} />
        </label>
        <CategoryPicker options={categories} initial={p} />
        <label>
          Short description (20–300 characters)
          <textarea
            className="form-control"
            name="summary"
            required
            minLength={20}
            maxLength={300}
            defaultValue={p?.summary}
          />
        </label>
        <label>
          Detailed description (40–12,000 characters)
          <textarea
            className="form-control"
            rows={6}
            name="description"
            required
            minLength={40}
            maxLength={12000}
            defaultValue={p?.description}
          />
        </label>
        <label>
          Features (one per line, up to 20)
          <textarea className="form-control" name="features" defaultValue={p?.features.join('\n')} />
        </label>
        <label>
          Technologies (up to 12)
          <input
            placeholder="Search or type a custom tag"
            list="mp-tech"
            value={tag}
            onChange={(e) => input(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault()
                addTags()
              }
            }}
          />
        </label>
        <datalist id="mp-tech">
          {suggestions.data?.data.map((t) => (
            <option value={t} key={t} />
          ))}
        </datalist>
        <div className="mp-actions">
          <button className="link-arrow" type="button" onClick={addTags}>
            + Add technology
          </button>
          {tags.map((t) => (
            <button
              type="button"
              className="mini-tag"
              aria-label={'Remove ' + t}
              key={t}
              onClick={() => setTags(tags.filter((x) => x !== t))}
            >
              {t} ×
            </button>
          ))}
        </div>
        <h2>02 · Media & documentation</h2>
        <p className="muted-copy">
          JPG, PNG or WebP · 8 screenshots · 4 PDF or TXT documents · {limit / 1048576} MiB each · {submissionLimit / 1048576} MiB per
          submission. Files are updated when you save.
        </p>
        {selectionError && (
          <p className="form-error" role="alert">
            {selectionError}
          </p>
        )}
        {['cover', 'screenshot', 'document'].map((kind) => (
          <div className="mp-files" key={kind}>
            {items
              .filter((i) => i.kind === kind)
              .map((i) => (
                <div key={i.id} className="mp-file">
                  <Preview item={i} />
                  {kind === 'document' && (
                    <label className="mp-check">
                      <input
                        type="checkbox"
                        checked={i.shared}
                        onChange={() => set(items.map((x) => (x === i ? { ...x, shared: !x.shared } : x)))}
                      />
                      Share publicly after approval
                    </label>
                  )}
                  {picker(kind, i.id)}
                  <button
                    type="button"
                    className="link-button mp-delete"
                    onClick={() => set(items.filter((x) => x !== i))}
                  >
                    Remove {kind}
                  </button>
                </div>
              ))}
            {!(kind === 'cover' && items.some((i) => i.kind === kind)) && picker(kind)}
          </div>
        ))}
        <h2>03 · Optional links & price</h2>
        {(
          [
            ['demoUrl', 'Live demo'],
            ['videoUrl', 'Video demonstration'],
            ['repositoryUrl', 'Repository'],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              type="url"
              name={key}
              pattern="https://.*"
              placeholder="https://"
              defaultValue={p?.[key] ?? ''}
            />
          </label>
        ))}
        <label>
          Expected price (discussion only)
          <span className="mp-price">
            <span>PKR</span>
            <input
              name="expectedPrice"
              type="text"
              inputMode="decimal"
              placeholder="0"
              maxLength={16}
              defaultValue={priceDraft(p?.expectedPrice ?? '')}
              onInput={event => {
                const field = event.currentTarget
                const end = field.selectionStart ?? field.value.length
                const tail = field.value.slice(end).replaceAll(',', '').length
                const next = priceDraft(field.value)
                if (field.value !== next) {
                  field.value = next
                  let cursor = next.length
                  for (let remaining = tail; cursor && remaining; ) {
                    if (next[--cursor] !== ',') remaining--
                  }
                  // When Backspace removes a grouping comma, step past the
                  // reinserted separator so the next press deletes a digit.
                  if ((event.nativeEvent as InputEvent).inputType === 'deleteContentBackward' &&
                      next[cursor - 1] === ',') cursor--
                  field.setSelectionRange(cursor, cursor)
                }
                field.setCustomValidity(priceError(next))
              }}
            />
          </span>
        </label>
        <label className="mp-check">
          <input type="checkbox" required name="confirmed" />I own this completed work or have permission from
          its authors to share it. I have credited all sources and followed academic integrity rules.
        </label>
      </fieldset>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {progress !== null && <WaitStatus label="Submitting your project…" />}
      {progress !== null && <progress aria-label="Upload progress" max={100} value={progress} />}
      <button className="button button-primary" aria-busy={progress !== null} disabled={progress !== null}>
        {progress === null
          ? p
            ? 'Save changes'
            : 'Submit for review'
          : progress === 100
            ? 'Saving…'
            : 'Uploading ' + progress + '%'}
      </button>
    </form>
  )
}
