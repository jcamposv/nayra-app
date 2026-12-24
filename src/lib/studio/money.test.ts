import assert from "node:assert/strict";
import { it } from "node:test";
import { centsToInput, currencyCode, formatMoney, MAX_APPOINTMENT_AMOUNT, minorUnits, parseAmountToCents, prepareAppointmentAmounts } from "./money.ts";

for (const currency of ["CLP", "PYG", "COP", "CRC", "USD", "BRL", "EUR"]) {
  it(`conserva el precio y el anticipo de una cita en ${currency}`, () => {
    const whole = currency === "CLP" || currency === "PYG";
    const expected = whole ? 1500 : 150050;
    assert.equal(minorUnits(currency), whole ? 0 : 2);
    for (const input of whole ? ["1.500,00", "1,500.00", "1 500,00"] : ["1.500,50", "1,500.50", "1 500,50"]) {
      assert.deepEqual(parseAmountToCents(input, currency), { ok: true, cents: expected });
    }
    const price = parseAmountToCents("1.500", currency);
    assert.deepEqual(price, { ok: true, cents: whole ? 1500 : 150000 });
    assert.deepEqual(parseAmountToCents("200", currency), { ok: true, cents: whole ? 200 : 20000 });
    for (const locale of ["es-ES", "en-US"]) {
      assert.deepEqual(parseAmountToCents(centsToInput(expected, currency, locale), currency), { ok: true, cents: expected });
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
    assert.deepEqual(parseAmountToCents(input, "USD"), { ok: false, error: "amount" }, input);
  }
  for (const input of ["15.000,50", "15000,5", "1.50"]) assert.deepEqual(parseAmountToCents(input, "CLP"), { ok: false, error: "noDecimals" });
  for (const sep of [" ", "\u00A0", "\u202F"]) assert.deepEqual(parseAmountToCents(`1${sep}500,00`, "CLP"), { ok: true, cents: 1500 });
  assert.equal(centsToInput(150050, "BRL", "pt-BR"), "1500,50");
  assert.equal(centsToInput(150050, "USD", "en"), "1500.50");
});

it("round trips each minor unit at the supported bounds and across locales", () => {
  for (const amount of [0, 1, 99, 100, 1999, 123456789, MAX_APPOINTMENT_AMOUNT - 1, MAX_APPOINTMENT_AMOUNT]) {
    for (const currency of ["CLP", "PYG", "JPY", "KRW", "USD", "COP", "KWD"]) {
      for (const locale of ["es", "es-ES", "pt-BR", "en"]) {
        assert.deepEqual(parseAmountToCents(centsToInput(amount, currency, locale), currency), { ok: true, cents: amount });
      }
    }
  }
  assert.equal(formatMoney(123456, "KWD", "en").replace(/\s/g, " "), "KWD 1,234.56");
  assert.equal(formatMoney(MAX_APPOINTMENT_AMOUNT - 1, "USD", "en"), "$9,999,999,999.99");
  assert.equal(formatMoney(MAX_APPOINTMENT_AMOUNT, "USD", "en"), "$10,000,000,000.00");
});


const money = (changes: Partial<Parameters<typeof prepareAppointmentAmounts>[0]> = {}) =>
  prepareAppointmentAmounts({
    currency: "CLP", currentCurrency: "CLP", finance: true, mode: "create",
    initialPrice: "", previousPrice: null, price: "15000", deposit: "5000", ...changes,
  });

it("omits money without a valid currency and blocks legacy replacement", () => {
  for (const invalid of [undefined, null, "", "us", "CLP ", "USD\n", 123]) {
    const currentCurrency = currencyCode(invalid);
    assert.equal(currentCurrency, null);
    for (const mode of ["create", "patch"] as const) {
      assert.deepEqual(money({ currentCurrency, mode }), { ok: true, fields: {} });
      assert.deepEqual(money({ currency: currentCurrency, mode }), { ok: true, fields: {} });
    }
    assert.deepEqual(money({ currentCurrency, mode: "replace" }), {
      ok: false, field: "currency", error: "currencyUnavailable",
    });
    assert.match(formatMoney(1500000, invalid, "en"), /\$15,000\.00/);
  }
  // Nayra acepta cualquier código ISO de tres letras bien formado, también XXX.
  for (const [input, code] of [["clp", "CLP"], ["usd", "USD"], ["XXX", "XXX"]]) {
    assert.equal(currencyCode(input), code);
  }
});

it("blocks a changed currency for edits to amounts or a complete PUT", () => {
  const changed = { currentCurrency: "USD" };
  const error = { ok: false, field: "currency", error: "currencyChanged" };
  assert.deepEqual(money({ ...changed, mode: "patch" }), error);
  assert.deepEqual(money({ ...changed, mode: "patch", initialPrice: "15000" }), { ok: true, fields: {} });
  assert.deepEqual(money({ ...changed, mode: "replace", initialPrice: "15000" }), error);
  assert.deepEqual(money({ ...changed, price: "" }), error);
  assert.deepEqual(money({ ...changed, price: "", deposit: "" }), { ok: true, fields: {} });
  assert.deepEqual(money({ ...changed, finance: false }), { ok: true, fields: {} });
  assert.deepEqual(money({ mode: "patch", initialPrice: "15000", price: "" }), { ok: true, fields: { priceCents: null } });
  assert.deepEqual(money({ mode: "patch", price: "0" }), { ok: true, fields: { priceCents: 0 } });
});

it("returns a single amount error, checking price before the deposit", () => {
  const max = "1.000.000.000.000";
  assert.deepEqual(money({ price: max, deposit: max }), {
    ok: true, fields: { priceCents: MAX_APPOINTMENT_AMOUNT, depositCents: MAX_APPOINTMENT_AMOUNT },
  });
  for (const price of ["1000000000001", "9007199254740992", "9".repeat(400)]) {
    assert.deepEqual(money({ price, deposit: "abc" }), { ok: false, field: "price", error: "amountMax" });
  }
  assert.deepEqual(money({ price: "abc", deposit: "0" }), { ok: false, field: "price", error: "amount" });
  assert.deepEqual(money({ price: "1,25", deposit: "0" }), { ok: false, field: "price", error: "noDecimals" });
  for (const [price, deposit] of [["15000", "0"], ["15000", "15001"], ["", "1"], ["0", "1"]]) {
    assert.deepEqual(money({ price, deposit }), { ok: false, field: "deposit", error: "depositRange" });
  }
  assert.deepEqual(money({ price: max, deposit: "1000000000001" }), {
    ok: false, field: "deposit", error: "amountMax",
  });
});

it("accepts comma and point as decimals in every app language and falls back without formatToParts", (context) => {
  for (const locale of ["es", "es-ES", "pt-BR", "en"]) {
    assert.deepEqual(parseAmountToCents(centsToInput(150050, "USD", locale), "USD"), { ok: true, cents: 150050 });
    for (const price of ["1500,50", "1500.50"]) {
      assert.deepEqual(money({ currency: "USD", currentCurrency: "USD", price, deposit: "" }), {
        ok: true, fields: { priceCents: 150050, depositCents: null },
      });
    }
  }
  context.mock.method(Intl.NumberFormat.prototype, "formatToParts", () => { throw new TypeError(); });
  assert.equal(centsToInput(150050, "USD", "es"), "1500.50");
});

it("keeps currency out of saves without Finance and protects only legacy PUTs with a price at risk", () => {
  for (const currentCurrency of [null, "USD"]) {
    assert.deepEqual(money({ currentCurrency, mode: "replace", finance: false, previousPrice: 15000 }), {
      ok: true, fields: {},
    });
    assert.deepEqual(money({ currentCurrency, mode: "replace", price: "", deposit: "" }), {
      ok: true, fields: {},
    });
    assert.deepEqual(money({ currentCurrency, mode: "replace", price: "", previousPrice: 0 }), {
      ok: false, field: "currency", error: currentCurrency ? "currencyChanged" : "currencyUnavailable",
    });
  }
  assert.deepEqual(money({ mode: "patch", initialPrice: "15000", price: "15000" }), { ok: true, fields: {} });
});

it("ignores a device decimal separator that the appointment field cannot parse", () => {
  for (const separator of ["\u066B", null]) {
    const seeded = centsToInput(150050, "USD", "en", separator);
    assert.equal(seeded, "1500.50");
    assert.deepEqual(parseAmountToCents(seeded, "USD"), { ok: true, cents: 150050 });
  }
});

it("formats like the web: Latin American Spanish, with en and pt-BR unchanged", () => {
  const plain = (text: string) => text.replace(/\s/g, " ");
  // [moneda, unidades menores, es, en, pt-BR]
  for (const [currency, amount, es, en, pt] of [
    ["USD", 20000, "USD\u00a0200.00", "$200.00", "US$ 200,00"],
    ["CRC", 123456750, "CRC\u00a01,234,567.50", "CRC 1,234,567.50", "CRC 1.234.567,50"],
    ["CLP", 15000, "CLP\u00a015,000", "CLP 15,000", "CLP 15.000"],
    ["PYG", 150000, "PYG\u00a0150,000", "PYG 150,000", "PYG 150.000"],
    ["BRL", 123450, "BRL\u00a01,234.50", "R$1,234.50", "R$ 1.234,50"],
  ] as const) {
    assert.equal(formatMoney(amount, currency, "es"), es, currency);
    assert.equal(plain(formatMoney(amount, currency, "en")), en, `en ${currency}`);
    assert.equal(plain(formatMoney(amount, currency, "pt-BR")), pt, `pt-BR ${currency}`);
  }
  // España conserva su formato, como en la web.
  assert.equal(plain(formatMoney(20000, "USD", "es-ES")), "200,00 US$");
});

it("writes Spanish amounts like the web for every studio currency, without the device Intl", (context) => {
  // SUPPORTED_CURRENCIES de nayra/src/lib/money.ts.
  const currencies = ["USD", "MXN", "BRL", "COP", "ARS", "CLP", "PEN", "GTQ", "CRC", "DOP", "UYU", "PYG", "BOB", "EUR"];
  const amounts = [0, 5, -5, 999, 1000, -150050, 123456750, MAX_APPOINTMENT_AMOUNT, -MAX_APPOINTMENT_AMOUNT];
  const cases = currencies.flatMap((currency) => amounts.map((amount) => {
    const digits = minorUnits(currency);
    const web = new Intl.NumberFormat("es-419", {
      style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits,
    }).format(amount / 10 ** digits);
    return { currency, amount, web };
  }));
  context.mock.method(Intl, "NumberFormat", () => { throw new TypeError(); });
  for (const { currency, amount, web } of cases) {
    assert.equal(formatMoney(amount, currency, "es"), web, `${currency} ${amount}`);
  }
});
