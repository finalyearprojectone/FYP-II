import test from 'node:test'
import assert from 'node:assert/strict'
import { priceDraft, priceError, projectPrice } from '../price.ts'

test('PKR estimates use three-digit groups on cards and in form fields', () => {
  for (const [raw, display] of [['5000', '5,000'], ['50000', '50,000'], ['1500000', '1,500,000'], ['1000.25', '1,000.25']]) {
    assert.equal(projectPrice(raw), 'PKR ' + display + (display.includes('.') ? '' : '.00'))
    assert.equal(priceDraft(raw), display)
    assert.equal(priceDraft(display), display)
    assert.equal(Number(display.replaceAll(',', '')), Number(raw))
  }
})

test('editing keeps optional prices, decimal precision and listing limits', () => {
  assert.equal(priceDraft(''), '')
  assert.equal(priceDraft('5000.'), '5,000.')
  assert.equal(priceDraft('5000.10'), '5,000.10')
  for (const value of ['', '0.01', '5,000', '50,000.50', '1,000,000']) assert.equal(priceError(value), '')
  for (const value of ['0', '-1', '1.001', 'PKR 5', '1,000,000.01', 'not a price']) assert.ok(priceError(value))
})
