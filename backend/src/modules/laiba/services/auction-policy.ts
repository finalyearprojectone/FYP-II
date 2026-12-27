// Auction money and bidding rules. Pure functions and constants only, so every layer (validators, services,
// assistant, tests) uses the same values. The frontend mirrors them in modules/laiba/utils/auctions.ts.

// Money is handled as whole paisa (integers). PKR 50,000.00 is the lowest starting price a seller may set.
export const MIN_STARTING_BID_CENTS = 5_000_000
export const MAX_AMOUNT = 1_000_000

/** Exact for every Decimal(10, 2) value: the product is far below 2^53 and is rounded to the nearest paisa. */
export function toCents(value: { toString(): string } | number) {
  return Math.round(Number(value) * 100)
}

/** Plain decimal text for a database Decimal, for example "50000.00". */
export const centsToDecimal = (cents: number) => `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, '0')}`

/** The one way auction amounts are written for people: "PKR 50,000.00". */
export function formatPkr(cents: number) {
  const [whole, fraction] = centsToDecimal(cents).split('.')
  return `PKR ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`
}

export const MIN_STARTING_BID_MESSAGE = `Minimum auction starting price is ${formatPkr(MIN_STARTING_BID_CENTS)}.`

// Change this whenever the Terms & Conditions wording changes. Starting an auction and placing a bid must accept the
// version the person was shown, so a page opened before a change cannot accept the old terms.
export const TERMS_VERSION = '2026-12-26.5'
export const TERMS_REQUIRED_MESSAGE =
  'Accept the current Terms & Conditions to continue. Refresh the page if you do not see them.'

// Images a seller may attach to a winner report. The web server accepts 5 MB per upload, so that is the total.
export const EVIDENCE_IMAGES = 3
export const EVIDENCE_BYTES = 5 * 1024 * 1024

// How an administrator's access to the reported seller-winner chat appears in the decision log of the report.
export const CHAT_OPENED_NOTE = 'Opened the seller-winner chat of this report.'

/** A deadline inside a notification, which is stored as text. Foundry's amounts are in PKR, so its time is Pakistan's. */
export const formatDeadline = (date: Date) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Karachi' }).format(date) + ' PKT'

// Deal deadlines, counted from the moment the winner is selected. Both are stored with the deal, so changing a value
// here affects only future results.
export const RESPONSE_HOURS = 48
export const COMPLETION_DAYS = 7
