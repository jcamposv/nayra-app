import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { authReadFailure, hasSessionToLoad } from "./errors.ts";
import {
  MfaError,
  mfaErrorKey,
  normalizeRecoveryCode,
  recoveryFailure,
  totpDigits,
  totpFailure,
  verifiedFactors,
  type MfaFailure,
} from "./mfa.ts";

describe("verificación en dos pasos", () => {
  it("deja solo los 6 dígitos del código, también pegado con espacios", () => {
    assert.equal(totpDigits("123 456"), "123456");
    assert.equal(totpDigits("12a3-45 6789"), "123456");
    assert.equal(totpDigits("12"), "12");
    assert.equal(totpDigits(""), "");
  });

  it("distingue el factor TOTP verificado de los que solo sirven en la web", () => {
    assert.deepEqual(verifiedFactors(undefined), { totpId: null, other: false });
    assert.deepEqual(verifiedFactors([{ id: "a", factor_type: "totp", status: "unverified" }]), {
      totpId: null,
      other: false,
    });
    assert.deepEqual(
      verifiedFactors([
        { id: "a", factor_type: "totp", status: "unverified" },
        { id: "b", factor_type: "phone", status: "verified" },
        { id: "c", factor_type: "totp", status: "verified" },
        { id: "d", factor_type: "totp", status: "verified" },
      ]),
      { totpId: "c", other: true },
    );
    assert.deepEqual(verifiedFactors([{ id: "b", factor_type: "webauthn", status: "verified" }]), {
      totpId: null,
      other: true,
    });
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

  it("quita los guiones tipográficos que añade un editor al pegar", () => {
    const code = "0123456789ABCDEFGHJK";
    for (const dash of ["\u2010", "\u2011", "\u2012", "\u2013", "\u2014", "\u2212"]) {
      assert.equal(normalizeRecoveryCode(`01234${dash}56789${dash}ABCDE${dash}FGHJK`), code);
    }
  });

  it("clasifica los errores de Supabase Auth al comprobar el código", () => {
    const cases: [object | null, MfaFailure][] = [
      [{ code: "mfa_verification_failed", status: 422 }, "invalid"],
      [{ code: "mfa_challenge_expired", status: 422 }, "invalid"],
      [{ code: "mfa_factor_not_found", status: 404 }, "noFactor"],
      [{ code: "over_request_rate_limit", status: 429 }, "tooMany"],
      [{ status: 429 }, "tooMany"],
      [{ name: "AuthRetryableFetchError", status: 0 }, "offline"],
      // Auth caído: auth-js lo entrega con el mismo nombre que un corte de red.
      [{ name: "AuthRetryableFetchError", status: 500 }, "generic"],
      [{ name: "AuthRetryableFetchError", status: 503 }, "generic"],
      [{ name: "AuthSessionMissingError", status: 400 }, "session"],
      [{ code: "session_not_found", status: 403 }, "session"],
      [{ code: "bad_jwt", status: 403 }, "session"],
      [{ code: "mfa_verification_rejected", status: 403 }, "session"],
      [{ status: 401 }, "session"],
      [new MfaError("unsupported"), "unsupported"],
      [{ code: "validation_failed", status: 400 }, "generic"],
      [null, "generic"],
    ];
    for (const [error, expected] of cases) assert.equal(totpFailure(error), expected);
  });

  it("clasifica los errores de la ruta de recuperación", () => {
    const cases: [object | null, MfaFailure][] = [
      [{ code: "invalid_request", status: 400 }, "invalidRecovery"],
      // Cupo de la cuenta (15 min) frente al límite por IP (segundos).
      [{ code: "too_many_requests", status: 429, reason: "recovery_attempts" }, "recoveryLocked"],
      [{ code: "too_many_requests", status: 429, reason: null }, "rateLimited"],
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

  it("sin red o con Auth caído la sesión no se da por perdida", () => {
    assert.equal(authReadFailure({ name: "AuthRetryableFetchError", status: 0 }), "offline");
    assert.equal(authReadFailure({ name: "AuthRetryableFetchError", status: 502 }), "server");
    assert.equal(authReadFailure({ name: "AuthApiError", status: 400 }), null);
    assert.equal(authReadFailure({ name: "AuthSessionMissingError" }), null);
    assert.equal(authReadFailure(null), null);
  });

  it("al abrir la app hay sesión que cargar si existe o si no se pudo leer por la red", () => {
    const retryable = { name: "AuthRetryableFetchError", status: 0 };
    assert.equal(hasSessionToLoad({ session: { access_token: "t" }, error: null }), true);
    assert.equal(hasSessionToLoad({ session: null, error: retryable }), true);
    assert.equal(hasSessionToLoad({ session: null, error: { name: "AuthRetryableFetchError", status: 503 } }), true);
    assert.equal(hasSessionToLoad({ session: null, error: null }), false);
    assert.equal(hasSessionToLoad({ session: null, error: { name: "AuthApiError", status: 400 } }), false);
    assert.equal(hasSessionToLoad({ session: null, error: { name: "AuthSessionMissingError" } }), false);
  });

  it("cada error y cada texto del paso existe en los idiomas de la app", () => {
    const failures: MfaFailure[] = [
      "invalid",
      "invalidRecovery",
      "tooMany",
      "recoveryLocked",
      "rateLimited",
      "offline",
      "session",
      "noFactor",
      "unsupported",
      "unavailable",
      "generic",
    ];
    const keys = [
      ...failures.map((failure) => mfaErrorKey(new MfaError(failure))),
      mfaErrorKey(new Error("otro")),
      "studio.mfa.errors.clock",
      "studio.mfa.errors.recoveryFormat",
      "studio.mfa.recoveredTitle",
      "studio.mfa.recoveredBody",
      // El botón del teclado numérico de iOS en el campo del código.
      "studio.common.done",
    ];
    type Tree = { [key: string]: string | Tree };
    for (const locale of ["es", "en", "pt-BR"]) {
      const texts: Tree = JSON.parse(
        readFileSync(new URL(`../../locales/${locale}/translation.json`, import.meta.url), "utf8"),
      );
      for (const key of keys) {
        const text = key
          .split(".")
          .reduce<string | Tree | undefined>(
            (node, part) => (typeof node === "object" ? node[part] : undefined),
            texts,
          );
        assert.equal(typeof text, "string", `${locale}: ${key}`);
      }
      assert.doesNotMatch(JSON.stringify((texts.studio as Tree).mfa), /carrete/i);
    }
  });
});
