import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  isHalfSession,
  mfaFailureKey,
  normalizeRecoveryCode,
  recoveryFailure,
  totpDigits,
  totpFailure,
  verifiedTotpFactorId,
  type MfaFailure,
} from "./mfa.ts";

describe("verificación en dos pasos", () => {
  it("deja solo los 6 dígitos del código, también pegado con espacios", () => {
    assert.equal(totpDigits("123 456"), "123456");
    assert.equal(totpDigits("12a3-45 6789"), "123456");
    assert.equal(totpDigits("12"), "12");
    assert.equal(totpDigits(""), "");
  });

  it("una sesión guardada sin el código no se retoma", () => {
    assert.equal(isHalfSession({ currentLevel: "aal1", nextLevel: "aal2" }), true);
    assert.equal(isHalfSession({ currentLevel: null, nextLevel: "aal2" }), true);
    assert.equal(isHalfSession({ currentLevel: "aal2", nextLevel: "aal2" }), false);
    // Sin verificación activada: entra igual que siempre.
    assert.equal(isHalfSession({ currentLevel: "aal1", nextLevel: "aal1" }), false);
    assert.equal(isHalfSession({ currentLevel: null, nextLevel: null }), false);
  });

  it("solo cuenta un factor TOTP verificado", () => {
    assert.equal(verifiedTotpFactorId(undefined), null);
    assert.equal(verifiedTotpFactorId([]), null);
    assert.equal(
      verifiedTotpFactorId([
        { id: "a", factor_type: "totp", status: "unverified" },
        { id: "b", factor_type: "phone", status: "verified" },
        { id: "c", factor_type: "totp", status: "verified" },
      ]),
      "c",
    );
  });

  it("lee el código de recuperación como la web", () => {
    const code = "0123456789ABCDEFGHJK";
    assert.equal(normalizeRecoveryCode("01234-56789-ABCDE-FGHJK"), code);
    assert.equal(normalizeRecoveryCode(" 01234 56789 abcde fghjk "), code);
    // O, I y L se leen como el dígito con el que se confunden.
    assert.equal(normalizeRecoveryCode("oil3456789ABCDEFGHJK"), "0113456789ABCDEFGHJK");
    assert.equal(normalizeRecoveryCode("0123456789ABCDEFGHJ"), null);
    assert.equal(normalizeRecoveryCode("0123456789ABCDEFGHJU"), null);
    assert.equal(normalizeRecoveryCode("123456"), null);
  });

  it("clasifica los errores de Supabase Auth al comprobar el código", () => {
    const cases: [object | null, MfaFailure][] = [
      [{ code: "mfa_verification_failed", status: 422 }, "invalid"],
      [{ code: "mfa_challenge_expired", status: 422 }, "invalid"],
      [{ code: "mfa_factor_not_found", status: 404 }, "noFactor"],
      [{ code: "over_request_rate_limit", status: 429 }, "tooMany"],
      [{ status: 429 }, "tooMany"],
      [{ name: "AuthRetryableFetchError", status: 0 }, "offline"],
      [{ name: "AuthSessionMissingError", status: 400 }, "session"],
      [{ code: "session_not_found", status: 403 }, "session"],
      [{ code: "bad_jwt", status: 403 }, "session"],
      [{ status: 401 }, "session"],
      [{ code: "unexpected_failure", status: 500 }, "generic"],
      [null, "generic"],
    ];
    for (const [error, expected] of cases) assert.equal(totpFailure(error), expected);
  });

  it("clasifica los errores de la ruta de recuperación", () => {
    const cases: [object | null, MfaFailure][] = [
      [{ code: "invalid_request", status: 400 }, "invalidRecovery"],
      [{ code: "too_many_requests", status: 429 }, "tooMany"],
      [{ code: "offline", status: 0 }, "offline"],
      [{ code: "unauthorized", status: 401 }, "session"],
      // Servidor anterior a la ruta: no es un código malo ni un bucle.
      [{ code: "server_error", status: 404 }, "unavailable"],
      [{ code: "not_found", status: 404 }, "unavailable"],
      [{ code: "server_error", status: 500 }, "generic"],
      [null, "generic"],
    ];
    for (const [error, expected] of cases) assert.equal(recoveryFailure(error), expected);
  });

  it("cada error tiene texto en los idiomas de la app", () => {
    const failures: MfaFailure[] = [
      "invalid",
      "invalidRecovery",
      "tooMany",
      "offline",
      "session",
      "noFactor",
      "unavailable",
      "generic",
    ];
    for (const locale of ["es", "en", "pt-BR"]) {
      const texts = JSON.parse(
        readFileSync(new URL(`../../locales/${locale}/translation.json`, import.meta.url), "utf8"),
      );
      for (const failure of failures) {
        const text = mfaFailureKey(failure)
          .split(".")
          .reduce((node, key) => node?.[key], texts);
        assert.equal(typeof text, "string", `${locale}: ${mfaFailureKey(failure)}`);
      }
      assert.doesNotMatch(JSON.stringify(texts.studio.mfa), /carrete/i);
    }
  });
});
