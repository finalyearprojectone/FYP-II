'use client'
import { useEffect, useRef, useState } from 'react'
import { Camera, CheckCircle2, ImagePlus, Trash2, UploadCloud } from 'lucide-react'
import { useSWRConfig } from 'swr'
import { Avatar, type AvatarUser } from '@/components/avatar'
import { removePhoto, uploadPhoto } from '../services/photo'

type CachedProfile = { data: { user: AvatarUser } }
export function ProfilePhoto({ user }: { user: AvatarUser }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [selection, setSelection] = useState<{ file: File; url: string } | null>(null)
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState(false)
  const { mutate } = useSWRConfig()
  useEffect(
    () => () => {
      if (selection) URL.revokeObjectURL(selection.url)
    },
    [selection],
  )
  function select(file?: File) {
    if (!file || busy) return
    setError('')
    setSelection(null)
    setRemoving(false)
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
      return setError('Unsupported image format. Choose a JPEG, PNG or WebP.')
    if (file.size > 5 * 1024 * 1024) return setError('Image size must be 5 MB or less.')
    if (!file.size) return setError('Please select a valid image.')
    setSelection({ file, url: URL.createObjectURL(file) })
  }
  async function save() {
    if (busy || (!selection && !removing)) return
    setBusy(true)
    setError('')
    setProgress(0)
    try {
      const response = selection ? await uploadPhoto(selection.file, setProgress) : await removePhoto()
      const { imageUrl } = response.data.user
      const update = (current?: CachedProfile) =>
        current
          ? { ...current, data: { ...current.data, user: { ...current.data.user, imageUrl } } }
          : current
      await Promise.all(
        ['session', '/users/me', '/users/' + user.id + '/public'].map((key) =>
          mutate(key, update, { revalidate: false }),
        ),
      )
      dialog.current?.close()
      setNotice(selection ? 'Profile picture updated successfully!' : 'Profile picture removed successfully.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to update your photo. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const label = user.imageUrl ? 'Change Photo' : 'Upload Photo'
  return (
    <div className="photo-editor">
      <div className="identity">
        <button
          type="button"
          className="portrait"
          aria-label="Edit profile picture"
          aria-haspopup="dialog"
          onClick={() => {
            setNotice('')
            dialog.current?.showModal()
          }}
        >
          <Avatar user={user} />
          <span className="camera">
            <Camera size={18} />
          </span>
        </button>
        <div>
          <h2>{user.name}</h2>
          <button
            className="link-button"
            type="button"
            onClick={() => {
              setNotice('')
              dialog.current?.showModal()
            }}
          >
            {label}
          </button>
          <p className="muted-copy">Optional · JPEG, PNG or WebP up to 5 MB</p>
        </div>
      </div>
      {notice && (
        <p className="positive photo-notice" role="status">
          <CheckCircle2 /> {notice}
        </p>
      )}
      <dialog
        className="prompt photo-dialog"
        ref={dialog}
        aria-labelledby="photo-title"
        onCancel={(e) => {
          if (busy) e.preventDefault()
        }}
        onClose={() => {
          setError('')
          setSelection(null)
          setRemoving(false)
          setDrag(false)
        }}
      >
        <h2 id="photo-title">{removing ? 'Remove profile picture?' : 'Profile picture'}</h2>
        <p className="muted-copy">
          {removing
            ? 'Your initials will appear instead.'
            : 'Your picture is visible on your public profile.'}
        </p>
        <input
          hidden
          type="file"
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          ref={input}
          disabled={busy}
          onChange={(e) => {
            select(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {removing ? (
          <Avatar user={user} />
        ) : (
          <button
            type="button"
            disabled={busy}
            className={'photo-drop' + (drag ? ' dragging' : '')}
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setDrag(true)
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDrag(false)
              select(e.dataTransfer.files[0])
            }}
          >
            {selection ? (
              <img
                className="photo-preview"
                src={selection.url}
                alt="Selected photo preview"
                onError={() => {
                  setSelection(null)
                  setError('Please select a valid image.')
                }}
              />
            ) : (
              <Avatar user={user} />
            )}
            <strong>
              <ImagePlus size={18} /> {selection ? 'Choose another photo' : label}
            </strong>
            <span>Choose a file or drop it here</span>
            <small>JPEG, PNG or WebP · 5 MB maximum</small>
          </button>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {busy && (
          <div role="status">
            {selection && <progress aria-label="Photo upload progress" max={100} value={progress} />}
            {removing
              ? 'Removing photo…'
              : progress === 100
                ? 'Processing photo…'
                : 'Uploading ' + progress + '%'}
          </div>
        )}
        <div className="photo-buttons">
          <button
            type="button"
            className="button button-secondary"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          {selection || removing ? (
            <button
              type="button"
              className={'button ' + (removing ? 'remove-photo' : 'button-primary')}
              disabled={busy}
              onClick={save}
            >
              {removing ? (
                <>
                  <Trash2 /> Remove Photo
                </>
              ) : (
                <>
                  <UploadCloud /> Save Photo
                </>
              )}
            </button>
          ) : (
            user.imageUrl && (
              <button
                type="button"
                className="button remove-photo"
                onClick={() => {
                  setError('')
                  setRemoving(true)
                }}
              >
                <Trash2 /> Remove Photo
              </button>
            )
          )}
        </div>
      </dialog>
    </div>
  )
}
