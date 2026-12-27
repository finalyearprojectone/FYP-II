import Link from 'next/link'
import { Fragment, type ReactNode } from 'react'

/**
 * A deliberately small Markdown renderer for assistant replies. It builds React elements only (React escapes all
 * text), so raw HTML in a reply is shown as text and can never run. Supported: paragraphs, line breaks, headings,
 * bullet and numbered lists (one nesting level), quotes, fenced and inline code, bold, italic, horizontal rules,
 * pipe tables and links. Only internal paths ("/projects/…") become links; any other URL is shown as plain text.
 */
export function Markdown({ text }: { text: string }) {
  return <div className="assistant-markdown">{renderBlocks(text.replace(/\r\n?/g, '\n'))}</div>
}

export function safeInternalPath(href: string) {
  const value = href.trim()
  // A single leading slash only: "//host" and "/\host" would leave the site.
  if (!/^\/(?![/\\])/.test(value)) return null
  if (/[\s<>"'`]/.test(value) || /^\/.*:/.test(value.split(/[?#]/)[0])) return null
  return value
}

const HEADING = /^(#{1,6})\s+(.*)$/
const FENCE = /^\s*(```|~~~)/
const BULLET = /^(\s*)[-*+]\s+(.*)$/
const ORDERED = /^(\s*)(\d{1,3})[.)]\s+(.*)$/
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/
const TABLE_DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

type ListItem = { text: string; children: { ordered: boolean; items: string[] } | null }

function renderBlocks(source: string): ReactNode[] {
  const lines = source.split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  const key = () => `b${blocks.length}`

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }

    const fence = line.match(FENCE)
    if (fence) {
      const code: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i++])
      i++
      blocks.push(
        <pre key={key()}>
          <code>{code.join('\n')}</code>
        </pre>,
      )
      continue
    }

    const heading = line.match(HEADING)
    if (heading) {
      const level = Math.min(heading[1].length + 2, 6)
      const Tag = `h${level}` as 'h3' | 'h4' | 'h5' | 'h6'
      blocks.push(<Tag key={key()}>{renderInline(heading[2].replace(/\s*#+\s*$/, ''))}</Tag>)
      i++
      continue
    }

    if (RULE.test(line)) {
      blocks.push(<hr key={key()} />)
      i++
      continue
    }

    if (line.includes('|') && i + 1 < lines.length && TABLE_DIVIDER.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const header = splitRow(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(splitRow(lines[i++]))
      blocks.push(
        <div key={key()} className="assistant-table" role="region" aria-label="Table" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {header.map((cell, c) => (
                  <th key={c}>{renderInline(cell)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  {header.map((_, c) => (
                    <td key={c}>{renderInline(row[c] ?? '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }

    if (line.trimStart().startsWith('>')) {
      const quote: string[] = []
      while (i < lines.length && lines[i].trimStart().startsWith('>')) quote.push(lines[i++].trimStart().replace(/^>\s?/, ''))
      blocks.push(<blockquote key={key()}>{renderBlocks(quote.join('\n'))}</blockquote>)
      continue
    }

    const listStart = line.match(BULLET) ?? line.match(ORDERED)
    if (listStart) {
      const ordered = !line.match(BULLET)
      const baseIndent = listStart[1].length
      const items: ListItem[] = []
      while (i < lines.length) {
        const current = lines[i]
        if (!current.trim()) {
          // A blank line ends the list unless the next line continues it.
          const next = lines[i + 1]
          if (next && (next.match(BULLET) ?? next.match(ORDERED))) {
            i++
            continue
          }
          break
        }
        const bullet = current.match(BULLET)
        const number = current.match(ORDERED)
        const match = bullet ?? number
        if (match && match[1].length <= baseIndent + 1) {
          // A different marker at the same level starts a new list.
          if (!bullet !== ordered) break
          items.push({ text: (bullet ? bullet[2] : number![3]) ?? '', children: null })
        } else if (match && items.length) {
          const last = items[items.length - 1]
          last.children ??= { ordered: !bullet, items: [] }
          last.children.items.push((bullet ? bullet[2] : number![3]) ?? '')
        } else if (items.length && /^\s+\S/.test(current)) {
          items[items.length - 1].text += '\n' + current.trim()
        } else if (items.length && !HEADING.test(current) && !FENCE.test(current) && !current.includes('|')) {
          items[items.length - 1].text += '\n' + current.trim()
        } else break
        i++
      }
      const List = ordered ? 'ol' : 'ul'
      blocks.push(
        <List key={key()}>
          {items.map((item, n) => (
            <li key={n}>
              {renderInline(item.text)}
              {item.children &&
                (item.children.ordered ? (
                  <ol>
                    {item.children.items.map((child, c) => (
                      <li key={c}>{renderInline(child)}</li>
                    ))}
                  </ol>
                ) : (
                  <ul>
                    {item.children.items.map((child, c) => (
                      <li key={c}>{renderInline(child)}</li>
                    ))}
                  </ul>
                ))}
            </li>
          ))}
        </List>,
      )
      continue
    }

    const paragraph: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !HEADING.test(lines[i]) &&
      !FENCE.test(lines[i]) &&
      !RULE.test(lines[i]) &&
      !lines[i].trimStart().startsWith('>') &&
      !(lines[i].match(BULLET) ?? lines[i].match(ORDERED)) &&
      !(lines[i].includes('|') && i + 1 < lines.length && TABLE_DIVIDER.test(lines[i + 1]))
    )
      paragraph.push(lines[i++])
    if (!paragraph.length) paragraph.push(lines[i++])
    blocks.push(<p key={key()}>{renderInline(paragraph.join('\n'))}</p>)
  }
  return blocks
}

function splitRow(line: string) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'))
}

// Inline patterns, tried at each position; the earliest match wins.
const INLINE: { name: string; pattern: RegExp }[] = [
  { name: 'code', pattern: /`([^`\n]+)`/ },
  { name: 'link', pattern: /\[([^\]\n]+)\]\(([^)\s]+)\)/ },
  { name: 'bold', pattern: /\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*|__(?=\S)([\s\S]+?)(?<=\S)__/ },
  { name: 'italic', pattern: /(?<![*\w])\*(?=[^\s*])([^*\n]+?)(?<=\S)\*(?![*\w])|(?<![_\w])_(?=\S)([^_\n]+?)(?<=\S)_(?![_\w])/ },
  { name: 'break', pattern: /<br\s*\/?>|\n/i },
]

export function renderInline(text: string, depth = 0): ReactNode[] {
  const nodes: ReactNode[] = []
  let rest = text
  let n = 0
  while (rest) {
    let best: { name: string; match: RegExpExecArray } | null = null
    for (const { name, pattern } of INLINE) {
      const match = pattern.exec(rest)
      if (match && (!best || match.index < best.match.index)) best = { name, match }
    }
    if (!best || depth > 6) {
      nodes.push(rest)
      break
    }
    const { name, match } = best
    if (match.index > 0) nodes.push(rest.slice(0, match.index))
    const k = `i${depth}-${n++}`
    if (name === 'code') nodes.push(<code key={k}>{match[1]}</code>)
    else if (name === 'bold') nodes.push(<strong key={k}>{renderInline(match[1] ?? match[2], depth + 1)}</strong>)
    else if (name === 'italic') nodes.push(<em key={k}>{renderInline(match[1] ?? match[2], depth + 1)}</em>)
    else if (name === 'break') nodes.push(<br key={k} />)
    else {
      // Models sometimes escape the slashes ("\/projects\/…"), as Markdown allows. The safety check sees the final path.
      const href = safeInternalPath(match[2].replace(/\\([!-/:-@[-`{-~])/g, '$1'))
      nodes.push(
        href ? (
          <Link key={k} href={href} className="assistant-link">
            {renderInline(match[1], depth + 1)}
          </Link>
        ) : (
          // External or unsafe targets are never linked.
          <Fragment key={k}>{renderInline(match[1], depth + 1)}</Fragment>
        ),
      )
    }
    rest = rest.slice(match.index + match[0].length)
  }
  return nodes
}
