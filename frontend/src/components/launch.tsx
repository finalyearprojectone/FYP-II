// Vector scenery shares the same horizon in both themes.
export function Launch() {
  return (
    <svg viewBox="0 0 820 560" className="launch" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id="planet" x2=".3" y2="1">
          <stop stopColor="#ffe4ac" />
          <stop offset=".52" stopColor="#ff9e9e" />
          <stop offset="1" stopColor="#e688e1" />
        </linearGradient>
        <linearGradient id="shell">
          <stop stopColor="#ada5fc" />
          <stop offset=".21" stopColor="white" />
          <stop offset=".46" stopColor="#fdfaff" />
          <stop offset=".79" stopColor="#c8c5ff" />
          <stop offset="1" stopColor="#7765d8" />
        </linearGradient>
        <linearGradient id="fin">
          <stop stopColor="#4631ba" />
          <stop offset=".32" stopColor="#9274ff" />
          <stop offset=".68" stopColor="#693dee" />
          <stop offset="1" stopColor="#30158b" />
        </linearGradient>
        <linearGradient id="jet" x2=".4" y2="1">
          <stop stopColor="#fff9be" />
          <stop offset=".3" stopColor="#ffbb72" />
          <stop offset=".7" stopColor="#ff93ae" />
          <stop offset="1" stopColor="#ffb9ff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="glass" x2=".7" y2="1">
          <stop stopColor="#372094" />
          <stop offset=".5" stopColor="#455be5" />
          <stop offset="1" stopColor="#71ecff" />
        </linearGradient>
        <linearGradient id="mist" x2="0" y2="1">
          <stop stopColor="var(--cloud)" />
          <stop offset="1" stopColor="var(--far)" />
        </linearGradient>
        <path id="star" d="M0 -10Q1 0 8 0Q0 1 0 10Q-1 0 -8 0Q-1 -1 0 -10" />
        <path
          id="cloud"
          d="M0 70 Q5 46 35 50 C38 26 58 16 80 24 C105 -25 164 -4 165 37 Q205 27 216 62 L270 70Z"
        />
        <path id="pine" d="M0 0L-6 22L-3 21L-11 39L-6 37L-15 56H15L6 37L11 39L3 21L6 22Z" />
      </defs>
      <g fill="white">
        {Array.from({ length: 42 }, (_, i) => (
          <circle
            key={i}
            cx={120 + ((i * 197) % 696)}
            cy={18 + ((i * i * 37) % 395)}
            r={(i % 3) * 0.8 + 0.7}
          />
        ))}
      </g>
      <g fill="var(--twinkle)">
        {[
          [230, 111, 1],
          [340, 51, 0.7],
          [646, 221, 1.4],
          [692, 83, 0.85],
          [168, 271, 0.85],
          [376, 175, 0.6],
          [548, 320, 0.6],
          [300, 295, 1.1],
        ].map(([x, y, s]) => (
          <use key={x} href="#star" transform={`translate(${x} ${y}) scale(${s})`} />
        ))}
      </g>
      <g fill="none" stroke="white" opacity=".6">
        <path d="M90 394Q350 62 850 119" strokeDasharray="5 8" />
        <path d="M628 86l103 -50M195 212l69 -36M547 368l185 -93" />
      </g>
      <g transform="translate(263 176) rotate(-23)" className="saturn">
        <ellipse rx="77" ry="15" fill="none" stroke="#9270f7" strokeWidth="6" />
        <circle r="44" fill="url(#planet)" />
        <path d="M-77 0a77 15 0 0 0 154 0" fill="none" stroke="#fff4e5" strokeWidth="6" />
      </g>
      <circle cx="689" cy="281" r="18" fill="url(#planet)" />
      <g fill="url(#mist)">
        <use href="#cloud" transform="translate(638 328) scale(1.35)" />
        <use href="#cloud" transform="translate(14 360) scale(.9)" />
        <use href="#cloud" transform="translate(427 394)" />
      </g>
      <path
        fill="var(--far)"
        d="M0 537L107 458L130 465L222 402L260 435L318 414L399 469L520 381L566 410L623 361L746 447L820 367V560H0Z"
      />
      <path
        fill="var(--cloud)"
        d="M561 414l62 -53 65 45-49 -21 9 16-26 -23-23 21 7-15zM175 434l47 -32 38 33-34 -19 3 9-12 -9z"
      />
      <path
        fill="var(--mid)"
        d="M0 556L130 491L158 496L222 463L298 490L467 421L554 452L704 395L745 410L820 366V560H0Z"
      />
      <g className="launch-trail">
      <path fill="url(#jet)" d="M420 302Q275 491 -32 560H264Q368 509 468 338Z" />
      <path fill="#fff5be" d="M429 312Q298 486 79 550Q322 501 455 331Z" />
      <path
        fill="none"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
        d="M374 334l-87 65M462 370l-50 60M509 347l-22 32M379 232l-44 32"
      />
      </g>
      <g transform="translate(510 221) rotate(38)">
        <g className="ship">
          <path className="exhaust" fill="url(#jet)" d="M-32 112Q-42 157 0 232Q43 152 32 112Z" />
          <path fill="#fffed8" d="M-21 115Q-23 160 0 190Q24 156 21 115Z" />
          <path fill="url(#fin)" d="M-34 15Q-98 41 -99 142Q-61 96 -30 102H30Q61 96 99 142Q98 41 34 15Z" />
          <path fill="#271067" d="M-43 98H43L37 123H-37Z" />
          <path fill="url(#shell)" d="M0 -182Q-98 -80 -45 99Q0 116 45 99Q98 -80 0 -182Z" />
          <path fill="url(#fin)" d="M0 -182Q-33 -146 -47 -100Q0 -119 47 -100Q33 -146 0 -182Z" />
          <path fill="#fff" opacity=".48" d="M-34 -115Q-28 -139 -5 -168L-23 -120Z" />
          <path fill="url(#fin)" d="M-52 72Q0 90 52 72L45 99Q0 116 -45 99Z" />
          <circle cy="-29" r="43" fill="#7060b8" opacity=".45" />
          <circle cy="-34" r="42" fill="white" />
          <circle cy="-34" r="37" fill="url(#fin)" />
          <circle cy="-34" r="29" fill="url(#glass)" />
          <path
            d="M-20 -35Q-18 -51 -5 -53"
            stroke="white"
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
          />
          <path fill="url(#fin)" d="M0 22Q-30 89 0 150Q30 89 0 22Z" />
        </g>
      </g>
      <path fill="var(--near)" d="M0 560Q135 532 208 516L329 546Q525 512 645 464L820 444V560Z" />
      <g fill="var(--near)">
        {Array.from({ length: 42 }, (_, i) => {
          const x = 385 + i * 11
          const s = 0.25 + (((i * 7) % 13) / 13) * (i / 28)
          return (
            <use
              key={i}
              href="#pine"
              transform={`translate(${x} ${538 - (x - 385) * 0.26 - s * 48}) scale(${s})`}
            />
          )
        })}
      </g>
      <g fill="var(--front)">
        <path d="M227 560Q552 562 820 454V560Z" />
        {Array.from({ length: 20 }, (_, i) => (
          <use
            key={i}
            href="#pine"
            transform={`translate(${545 + i * 16} ${541 - i * 4}) scale(${0.55 + ((i * i) % 11) / 7}) translate(0 -51)`}
          />
        ))}
      </g>
    </svg>
  )
}
