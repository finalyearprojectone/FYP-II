const grouped = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

const money = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function projectPrice(value: string | number) {
  return 'PKR ' + money.format(Number(value))
}

// Keep fractional zeros and a trailing decimal point while typing.
export function priceDraft(value: string) {
  const raw = value.replaceAll(',', '')
  if (!/^\d{0,8}(?:\.\d{0,2})?$/.test(raw) || !raw || raw === '.') return value
  const [whole, fraction] = raw.split('.')
  return grouped.format(Number(whole)) + (fraction === undefined ? '' : '.' + fraction)
}

export function priceError(value: string) {
  if (!value) return ''
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?$/.test(value))
    return 'Enter a price with up to two decimal places.'
  const amount = Number(value.replaceAll(',', ''))
  return amount > 0 && amount <= 1_000_000 ? '' : 'Enter a price from PKR 0.01 to PKR 1,000,000.'
}
