'use client'

import { useEffect, useId, useRef } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { ArrowUpRight, BadgeCheck, Clock, Gavel, Layers, MessagesSquare, Reply, TrendingUp, ArrowBigUp } from 'lucide-react'
import { apiRequest } from '@/lib/api'
import './dashboard-hero.css'

export function Count({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const node = ref.current
    if (!node || !value || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const start = performance.now()
    let frame: number
    function draw(time: number) {
      const progress = Math.min(1, Math.max(0, (time - start) / 620))
      node!.textContent = Math.round(value * (1 - (1 - progress) ** 3)).toLocaleString()
      if (progress < 1) frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [value])
  return <span className="metric-number"><span aria-hidden ref={ref}>{value.toLocaleString()}</span><span className="sr-only">{value}</span></span>
}

type Metric = [typeof Layers, string, string]
const metrics: Record<string, Metric[]> = {
  STUDENT: [[BadgeCheck, 'Approved', '/my-projects'], [Clock, 'In review', '/my-projects'], [Gavel, 'Live auctions', '#owned']],
  BUYER: [[Layers, 'Projects', '/projects'], [Gavel, 'Live auctions', '/auctions'], [TrendingUp, 'Bidding on', '/my-bids']],
  COMMUNITY_MEMBER: [[MessagesSquare, 'Challenges', '#posts'], [Reply, 'Responses', '#responses'], [ArrowBigUp, 'Upvotes', '#posts']],
}

export function DashboardMetrics({ id, role }: { id: string; role: string }) {
  const path = '/users/me/overview'
  const { data, error, mutate } = useSWR([path, id], () => apiRequest<{ data: number[] }>(path), { refreshInterval: 30000 })
  if (error) return <button className="link-button" onClick={() => mutate()}>Retry dashboard totals</button>
  return <nav aria-label="Workspace statistics" className="hero-metrics" aria-busy={!data}>
    {metrics[role].map(([Icon, label, href], i) => <Link href={href} key={label}>
      <Icon aria-hidden />
      <span>{label}</span>
      {data ? <Count value={data.data[i]} /> : <span className="metric-loading" />}
      <ArrowUpRight aria-hidden />
    </Link>)}
  </nav>
}

export function WorkspaceArt({ role }: { role: string }) {
  const id = useId()
  const paint = (name: string) => 'url(#' + id + name + ')'
  return <svg className="workspace-art" viewBox="0 0 320 194" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id={id+'violet'} x2="0.8" y2="1">
        <stop stopColor="#a295fa"/><stop offset=".52" stopColor="#7544ed"/><stop offset="1" stopColor="#394fe0"/>
      </linearGradient>
      <linearGradient id={id+'glass'} x2="0.9" y2="1">
        <stop stopColor="white"/><stop offset="1" stopColor="#c9cbff"/>
      </linearGradient>
      <linearGradient id={id+'mint'} x2=".8" y2="1">
        <stop stopColor="#99fff0"/><stop offset="1" stopColor="#14b8a6"/>
      </linearGradient>
    </defs>
    <g stroke="currentColor" strokeWidth="1.3" opacity=".32">
      <ellipse cx="157" cy="111" rx="146" ry="49" transform="rotate(-12 157 111)" strokeDasharray="4 6"/>
      <ellipse cx="165" cy="112" rx="121" ry="42" transform="rotate(13 165 112)"/>
    </g>
    <ellipse cx="161" cy="167" rx="86" ry="12" fill="#5033dc" opacity=".12"/>
    <g className="art-float" strokeLinejoin="round" strokeLinecap="round">
      {role === 'STUDENT' ? <>
        <g transform="rotate(-8 160 100)">
          <rect x="79" y="32" width="172" height="118" rx="16" fill="#4238ad"/>
          <rect x="74" y="26" width="172" height="118" rx="16" fill={paint('glass')}/>
          <rect x="83" y="49" width="154" height="86" rx="10" fill={paint('violet')}/>
          {[90,100,110].map(x => <circle key={x} cx={x} cy="38" r="3" fill="#7462dd"/>)}
          <path d="m139 76-18 16 18 16m40-32 18 16-18 16m-12-40-15 48" stroke="white" strokeWidth="7"/>
        </g>
        <g transform="rotate(10 237 130)"><rect x="205" y="103" width="58" height="52" rx="14" fill={paint('mint')}/>
          <path d="m220 129 10 10 18-21" stroke="#067563" strokeWidth="6"/></g>
      </> : role === 'BUYER' ? <>
        <g transform="rotate(-9 147 94)">
          {[0,1,2].map(n => <g key={n} transform={'translate('+ (65+n*6)+' '+(39+n*19)+')'}>
            <rect width="142" height="81" rx="14" fill={n===2?paint('glass'):paint('violet')} stroke="white"/>
            <rect x="13" y="13" width="47" height="55" rx="9" fill={paint('violet')}/>
            <path d="M75 25h46M75 39h33" stroke="#7462dd" strokeWidth="6"/>
          </g>)}
        </g>
        <path d="m227 106 43 40" stroke="#4238ad" strokeWidth="23"/>
        <path d="m226 100 43 40" stroke={paint('violet')} strokeWidth="18"/>
        <circle cx="202" cy="77" r="48" fill="#eae6ff" stroke="#5033dc" strokeWidth="12"/>
        <circle cx="200" cy="73" r="47" stroke={paint('mint')} strokeWidth="8"/>
        <path d="m181 74 14 13 25-28" stroke="#067563" strokeWidth="8"/>
      </> : role === 'COMMUNITY_MEMBER' ? <>
        <g transform="rotate(-8 138 90)">
          <path d="M92 31h88q27 0 27 27v43q0 26-27 26h-47l-36 25 4-25H92q-27 0-27-26V58q0-27 27-27Z" fill={paint('violet')}/>
          <path d="M93 63h82m-82 21h48" stroke="white" strokeWidth="8"/>
        </g>
        <g transform="rotate(8 206 118)">
          <path d="M176 78h67q22 0 22 22v24q0 22-22 22h-6l4 19-30-19h-35q-22 0-22-22v-24q0-22 22-22Z" fill={paint('mint')} stroke="#99fff0" strokeWidth="3"/>
          {[187,209,231].map(x=><circle key={x} cx={x} cy="112" r="6" fill="#067563"/>)}
        </g>
      </> : <>
        <rect x="65" y="43" width="184" height="105" rx="17" fill={paint('glass')} transform="rotate(-9 157 96)"/>
        <path d="M88 83l67-11M92 102l52-9M96 121l31-6" stroke="#7462dd" strokeWidth="8"/>
        <path d="M209 32q27 19 56 21v38q0 44-56 70-56-26-56-70V53q29-2 56-21Z" fill={paint('violet')} stroke="#eae6ff" strokeWidth="5"/>
        <path d="m183 94 18 18 34-41" stroke="#99fff0" strokeWidth="10"/>
      </>}
    </g>
    <circle cx="46" cy="125" r="9" fill={paint('mint')}/>
    <path d="M274 26q1 13 14 14-13 1-14 14-1-13-14-14 13-1 14-14Z" fill="currentColor"/>
  </svg>
}
