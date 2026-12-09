import { describe, expect, it } from 'vitest'
import { quickPaymentInput, transactionsForMortgage } from './bank'
import {
  accruedInterest,
  interestDueByPayment,
  interestStatus,
  shareRepaid,
  summarizeMortgage,
  ALL_TIME,
} from './calculations'
import { makeMortgage, makePart, makePayment, makeRate, PART_1 } from './test-utils'
import {
  maxRepayment,
  paymentToFormValues,
  validateLoanPart,
  validateNewLoanParts,
  validatePayment,
} from './validation'
import type { BankTransaction } from '@/domain/types'

/** Uitgeleend geld: negatieve hoofdsom, ontvangen bedragen negatief opgeslagen. */
const lent = makeMortgage({ principalCents: -10_000_00, startDate: '2024-01-01' })
const rates = [makeRate({ effectiveDate: '2024-01-01', rateMilliPct: 6000 })]

describe('uitgeleend geld', () => {
  it('rekent rente over een negatief saldo als negatief bedrag', () => {
    // € 10.000 × 6% / 12 = € 50 per maand, ontvangen.
    expect(accruedInterest(-10_000_00, rates, [], '2024-01-01', '2024-01-31')).toBe(-50_00)
  })

  it('stopt met rente zodra het saldo 0 is', () => {
    const repaid = [{ date: '2024-01-01', principalCents: -10_000_00 }]
    expect(accruedInterest(-10_000_00, rates, repaid, '2024-01-01', '2024-01-31')).toBe(0)
  })

  it('berekent saldo en aandeel afgelost', () => {
    const payments = [makePayment({ date: '2024-02-01', principalCents: -2_500_00 })]
    const s = summarizeMortgage(lent, rates, payments, ALL_TIME, '2024-03-01')
    expect(s.outstandingCents).toBe(-7_500_00)
    expect(s.shareRepaid).toBeCloseTo(0.25)
    expect(shareRepaid(-10_000_00, -7_500_00)).toBeCloseTo(0.25)
    expect(s.currentRateMilliPct).toBe(6000)
  })

  it('beoordeelt te weinig ontvangen rente als "te weinig"', () => {
    expect(interestStatus(-40_00 - -50_00, -1)).toBe('under')
    expect(interestStatus(-60_00 - -50_00, -1)).toBe('over')
    const payments = [makePayment({ date: '2024-02-01', interestCents: -50_00 })]
    const due = interestDueByPayment(lent, rates, payments)
    expect(due.get(payments[0]!.id)).toMatchObject({ dueCents: -50_00, status: 'ok' })
  })

  it('accepteert een minbedrag als leningdeel, maar geen 0', () => {
    expect(validateLoanPart({ name: 'A', principal: '-50.000', agreedRepayment: '100' }).ok).toBe(
      true,
    )
    expect(validateLoanPart({ name: 'A', principal: '0', agreedRepayment: '' }).ok).toBe(false)
  })

  it('houdt alle delen van één lening in dezelfde richting', () => {
    const r = validateNewLoanParts([
      { name: 'A', principal: '-1.000', agreedRepayment: '', initialRate: '3' },
      { name: 'B', principal: '1.000', agreedRepayment: '', initialRate: '3' },
    ])
    expect(r.ok).toBe(false)
    expect(
      validateLoanPart(
        { name: 'B', principal: '1.000', agreedRepayment: '' },
        { otherNames: ['A'], repaidCents: 0, otherPrincipals: [-1_000_00] },
      ).ok,
    ).toBe(false)
  })

  it('weigert een lager bedrag dan al terugbetaald', () => {
    const r = validateLoanPart(
      { name: 'A', principal: '-1.000', agreedRepayment: '' },
      { otherNames: [], repaidCents: -2_000_00 },
    )
    expect(r.ok).toBe(false)
  })

  it('slaat ontvangen bedragen negatief op en toont ze positief', () => {
    const r = validatePayment(
      {
        date: '2024-02-01',
        description: '',
        lines: [{ loanPartId: PART_1, interest: '50', principal: '1.000' }],
      },
      lent,
      [],
      null,
    )
    expect(r.ok && r.value.lines).toEqual([
      { loanPartId: PART_1, interestCents: -50_00, principalCents: -1_000_00 },
    ])
    const stored = makePayment({ interestCents: -50_00, principalCents: -1_000_00 })
    expect(paymentToFormValues(stored, lent.parts).lines[0]).toMatchObject({
      interest: '50,00',
      principal: '1000,00',
    })
  })

  it('begrenst de aflossing op wat nog openstaat', () => {
    const part = makePart({ principalCents: -10_000_00 })
    const payments = [makePayment({ principalCents: -9_000_00 })]
    expect(maxRepayment(part, payments, null)).toBe(1_000_00)
  })

  it('koppelt bijschrijvingen van de lener en slaat ze negatief op', () => {
    const iban = 'NL91ABNA0417164300'
    const m = { ...lent, counterpartyIban: iban }
    const tx = (amountCents: number) =>
      ({
        id: `t${amountCents}`,
        bookingDate: '2024-02-01',
        amountCents,
        counterpartyIban: iban,
      }) as BankTransaction
    expect(transactionsForMortgage([tx(-50_00), tx(50_00)], m).map((t) => t.amountCents)).toEqual([
      50_00,
    ])
    expect(quickPaymentInput(tx(50_00), m, 'interest', PART_1).lines[0]!.interestCents).toBe(-50_00)
  })
})
