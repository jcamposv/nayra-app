import assert from "node:assert/strict";
import { it } from "node:test";
import { centsToInput, formatMoney, minorUnits, parseAmountToCents } from "./money.ts";

for (const currency of ["CLP", "PYG", "COP", "CRC", "USD", "BRL", "EUR"]) {
  it(`conserva el precio y el anticipo de una cita en ${currency}`, () => {
    const whole = currency === "CLP" || currency === "PYG";
    const expected = whole ? 1500 : 150050;
    assert.equal(minorUnits(currency), whole ? 0 : 2);
    for (const input of ["1.500,50", "1,500.50", "1 500,50"]) {
      assert.equal(parseAmountToCents(input, currency), expected);
    }
    const price = parseAmountToCents("1.500", currency);
    assert.equal(price, whole ? 1500 : 150000);
    assert.equal(parseAmountToCents("200", currency), whole ? 200 : 20000);
    for (const locale of ["es-ES", "en-US"]) {
      assert.equal(parseAmountToCents(centsToInput(expected, currency, locale), currency), expected);
    }
    assert.equal(formatMoney(expected, currency, "en-US"), new Intl.NumberFormat("en-US", {
      style: "currency", currency, minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 2,
    }).format(whole ? 1500 : 1500.5));
  });
}
