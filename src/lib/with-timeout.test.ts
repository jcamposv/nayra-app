import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

import { withinTimeout } from "./with-timeout.ts";

const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

describe("withinTimeout", () => {
  it("devuelve el valor si llega a tiempo", async () => {
    const value = await withinTimeout(
      delay(1).then(() => "token"),
      1_000,
      null,
    );
    assert.equal(value, "token");
  });

  it("devuelve la reserva si el trabajo tarda más que el tope", async () => {
    const value = await withinTimeout(
      delay(60).then(() => "token"),
      5,
      null,
    );
    assert.equal(value, null);
  });

  it("propaga un rechazo que llega a tiempo", async () => {
    await assert.rejects(
      withinTimeout(
        delay(1).then(() => {
          throw new Error("sin red");
        }),
        1_000,
        null,
      ),
      /sin red/,
    );
  });

  it("un rechazo tardío, tras la reserva, no rompe a nadie", async () => {
    const tardio = delay(30).then(() => {
      throw new Error("tarde");
    });
    assert.equal(await withinTimeout(tardio, 5, null), null);
    await delay(50);
  });
});
