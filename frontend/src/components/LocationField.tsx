/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-to-interactive-role --
   WAI-ARIA combobox pattern: a styled listbox popup. A native <datalist> can't be styled
   and is announced inconsistently across screen readers. */
import { Loader2, MapPin } from 'lucide-react'
import { useId, useState, type KeyboardEvent } from 'react'

import { useApiClient } from '../hooks/apiClientContext'
import { MIN_QUERY_LENGTH, useLocationSearch } from '../hooks/useLocationSearch'
import type { Place } from '../types/api'

interface LocationFieldProps {
  label: string
  value: Place | null
  onChange: (place: Place | null) => void
  error?: string
  placeholder?: string
}

/** Place autocomplete following the WAI-ARIA combobox pattern. */
export function LocationField({ label, value, onChange, error, placeholder }: LocationFieldProps) {
  const client = useApiClient()
  const id = useId()
  const listId = `${id}-list`
  const [text, setText] = useState(value?.label ?? '')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const searching = open && text !== value?.label
  const { results, loading, error: searchError } = useLocationSearch(client, text, searching)
  const showList = searching && text.trim().length >= MIN_QUERY_LENGTH

  const select = (place: Place) => {
    setText(place.label)
    setOpen(false)
    setActiveIndex(-1)
    onChange(place)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && results.length > 0) {
      event.preventDefault()
      setOpen(true)
      setActiveIndex((index) => (index + 1) % results.length)
    } else if (event.key === 'ArrowUp' && results.length > 0) {
      event.preventDefault()
      setActiveIndex((index) => (index <= 0 ? results.length - 1 : index - 1))
    } else if (event.key === 'Enter' && showList && activeIndex >= 0) {
      event.preventDefault()
      const place = results[activeIndex]
      if (place) select(place)
    } else if (event.key === 'Escape') {
      setOpen(false)
      setActiveIndex(-1)
    }
  }

  const describedBy = [error ? `${id}-error` : null, `${id}-hint`].filter(Boolean).join(' ')

  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700">
        {label}
      </label>
      <div className="relative">
        <MapPin
          aria-hidden
          className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-slate-400"
        />
        <input
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          placeholder={placeholder}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setOpen(true)
            setActiveIndex(-1)
            if (value) onChange(null)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          className={`w-full rounded-md border bg-white py-2 pr-8 pl-8 text-sm shadow-sm focus:border-sky-500 ${
            error ? 'border-red-500' : 'border-slate-300'
          }`}
        />
        {loading && (
          <Loader2 aria-hidden className="absolute top-2.5 right-2.5 h-4 w-4 animate-spin text-slate-400" />
        )}
      </div>
      <p id={`${id}-hint`} className="sr-only">
        Type at least {MIN_QUERY_LENGTH} characters, then choose a place from the list.
      </p>
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg"
        >
          {results.map((place, index) => (
            <li
              key={`${place.label}-${place.lat}-${place.lon}`}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              // mousedown, not click: runs before the input's blur closes the list.
              onMouseDown={(event) => {
                event.preventDefault()
                select(place)
              }}
              className={`cursor-pointer px-3 py-2 ${index === activeIndex ? 'bg-sky-100' : 'hover:bg-slate-100'}`}
            >
              {place.label}
            </li>
          ))}
          {!loading && results.length === 0 && (
            <li role="presentation" className="px-3 py-2 text-slate-500">
              {searchError ?? 'No matching places.'}
            </li>
          )}
        </ul>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}
