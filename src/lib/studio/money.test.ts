import assert from "node:assert/strict";
import { it } from "node:test";
import { centsToInput, formatMoney, MAX_APPOINTMENT_AMOUNT, minorUnits, parseAmountToCents, validateAppointmentAmounts } from "./money.ts";

for (const currency of ["CLP", "PYG", "COP", "CRC", "USD", "BRL", "EUR"]) {
  it(`conserva el precio y el anticipo de una cita en ${currency}`, () => {
    const whole = currency === "CLP" || currency === "PYG";
    const expected = whole ? 1500 : 150050;
    assert.equal(minorUnits(currency), whole ? 0 : 2);
    for (const input of whole ? ["1.500,00", "1,500.00", "1 500,00"] : ["1.500,50", "1,500.50", "1 500,50"]) {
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

it("matches Nayra's zero-decimal currency table", () => {
  for (const code of ["CLP", "PYG", "JPY", "KRW", "VND", "ISK", "clp"]) assert.equal(minorUnits(code), 0);
  for (const code of ["USD", "EUR", "BRL", "COP", "CRC", "KWD", "BHD", "XXX", undefined]) {
    assert.equal(minorUnits(code), 2);
  }
});

it("rejects unclear groups and nonzero fractions in whole-unit currencies", () => {
  for (const input of ["1,2,3", "1..5", ",5", "12 34", "1,000.000", "1,23,456"]) {
    assert.ok(Number.isNaN(parseAmountToCents(input, "USD")), input);
  }
  for (const input of ["15.000,50", "15000,5", "1.50"]) assert.equal(parseAmountToCents(input, "CLP"), "noDecimals");
  for (const sep of [" ", " ", " "]) assert.equal(parseAmountToCents(`1${sep}500,00`, "CLP"), 1500);
  assert.equal(centsToInput(150050, "BRL", "pt-BR"), "1500,50");
  assert.equal(centsToInput(150050, "USD", "en"), "1500.50");
});

it("round trips each minor unit at the supported bounds and across locales", () => {
  for (const amount of [0, 1, 99, 100, 1999, 123456789, MAX_APPOINTMENT_AMOUNT - 1, MAX_APPOINTMENT_AMOUNT]) {
    for (const currency of ["CLP", "PYG", "JPY", "KRW", "USD", "COP", "KWD"]) {
      for (const locale of ["es", "es-ES", "pt-BR", "en"]) {
        assert.equal(parseAmountToCents(centsToInput(amount, currency, locale), currency), amount);
      }
    }
  }
  assert.equal(formatMoney(123456, "KWD", "en").replace(/\s/g, " "), "KWD 1,234.56");
  assert.equal(formatMoney(MAX_APPOINTMENT_AMOUNT - 1, "USD", "en"), "$9,999,999,999.99");
  assert.equal(formatMoney(MAX_APPOINTMENT_AMOUNT, "USD", "en"), "$10,000,000,000.00");
});

it("enforces the appointment maximum and positive deposits no higher than the price", () => {
  assert.deepEqual(validateAppointmentAmounts("1.000.000.000.000", "1.000.000.000.000", "CLP"), {
    priceCents: MAX_APPOINTMENT_AMOUNT, depositCents: MAX_APPOINTMENT_AMOUNT,
    priceError: null, depositError: null,
  });
  assert.equal(validateAppointmentAmounts("10000000000.01", "", "USD").priceError, "amountMax");
  assert.equal(validateAppointmentAmounts("1000000000000", "1000000000001", "CLP").depositError, "amountMax");
  for (const deposit of ["0", "10.01"]) assert.equal(validateAppointmentAmounts("10", deposit, "USD").depositError, "depositRange");
  assert.equal(validateAppointmentAmounts("", "1", "USD").depositError, "depositRange");
  assert.equal(validateAppointmentAmounts("1,25", "0", "CLP").priceError, "noDecimals");
});
