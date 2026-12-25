'use client'

import { Plus, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'

type Category = { name: string }
const clean = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ')

export function CategoryPicker({ options = [], initial, disabled }: {
  options?: Category[]
  initial?: { categories?: Category[]; category?: Category }
  disabled?: boolean
}) {
  const [selected, setSelected] = useState(() => initial?.categories?.length
    ? initial.categories.map(row => row.name) : initial?.category ? [initial.category.name] : [])
  const [draft, setDraft] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [notice, setNotice] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const id = useId()
  const query = clean(draft).toLowerCase()
  const used = new Set(selected.map(name => name.toLowerCase()))
  const matches = options.filter(({ name }) =>
    !used.has(name.toLowerCase()) && name.toLowerCase().includes(query)).slice(0, 6)
  const expanded = open && matches.length > 0

  function add(value: string) {
    const name = clean(value)
    if (!name) return
    if (name.length > 60 || !/^[\p{L}\p{N}\p{M} &+#./()'’_-]+$/u.test(name) || !/[\p{L}\p{N}]/u.test(name)) {
      setNotice('Use a category name with letters or numbers and up to 60 characters.')
      return
    }
    const existing = options.find(option => option.name.toLowerCase() === name.toLowerCase())
    if (used.has(name.toLowerCase())) setNotice('Already selected.')
    else {
      setSelected([...selected, existing?.name ?? name])
      setNotice('')
    }
    field.current?.setCustomValidity('')
    setDraft('')
    setActive(-1)
    field.current?.focus()
    setOpen(false)
  }

  return <fieldset disabled={disabled} className="category-picker">
    <legend>Categories</legend>
    <div className="category-entry">
      <input ref={field} role="combobox" aria-label="Categories" aria-autocomplete="list"
        aria-expanded={expanded} aria-controls={id} aria-describedby={id + '-notice'}
        aria-activedescendant={expanded && active >= 0 ? id + '-' + active : undefined}
        autoComplete="off" maxLength={60} placeholder="Search or type a new category"
        value={draft} required={!selected.length} disabled={selected.length >= 100}
        onFocus={() => setOpen(true)} onBlur={() => { setOpen(false); setActive(-1) }}
        onChange={event => {
          const value = event.target.value
          event.target.setCustomValidity(value ? 'Press Enter or Add to select this category.' : '')
          setDraft(value)
          setActive(-1)
          setNotice('')
          setOpen(true)
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            add(expanded && matches[active] ? matches[active].name : draft)
          } else if (event.key === 'Escape') {
            setOpen(false)
            setActive(-1)
          } else if (matches.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault()
            setOpen(true)
            setActive(event.key === 'ArrowDown' ? (active + 1) % matches.length :
              active <= 0 ? matches.length - 1 : active - 1)
          }
        }} />
      <button type="button" className="button button-secondary" disabled={!query} onClick={() => add(draft)}>
        <Plus size={16} /> Add
      </button>
      <div id={id} role="listbox" aria-label="Suggested categories" hidden={!expanded}>
        {matches.map(({ name }, index) => <div key={name} role="option" id={id + '-' + index}
          aria-selected={active === index} onMouseDown={event => event.preventDefault()}
          onClick={() => add(name)}>{name}</div>)}
      </div>
    </div>
    <div className="category-tags">
      {selected.map(name => <span key={name}>
        <input type="hidden" name="categoryName" value={name} />
        {name}
        <button type="button" aria-label={'Remove ' + name} onClick={() => {
          setSelected(selected.filter(item => item !== name))
          setNotice('')
          setActive(-1)
        }}><X size={14} /></button>
      </span>)}
    </div>
    <small id={id + '-notice'} role="status">{notice}</small>
  </fieldset>
}
