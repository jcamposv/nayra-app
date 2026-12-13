import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

import {
  reportablePhotoId,
  reportPhotoDownloadInBackground,
} from "./photo-download-report.ts";

describe("reportablePhotoId", () => {
  it("prefiere el enlace vigente y cae al item guardado", () => {
    assert.equal(
      reportablePhotoId({ photoId: "nuevo" }, { photoId: "viejo" }),
      "nuevo",
    );
    assert.equal(reportablePhotoId({}, { photoId: "viejo" }), "viejo");
    assert.equal(reportablePhotoId(null, undefined, { photoId: "x" }), "x");
  });

  it("sin photoId (backend anterior) no hay reporte", () => {
    assert.equal(reportablePhotoId({}), null);
    assert.equal(reportablePhotoId({ photoId: "" }, { photoId: "  " }), null);
    assert.equal(reportablePhotoId(), null);
    assert.equal(reportablePhotoId(null, undefined), null);
  });
});

describe("reportPhotoDownloadInBackground", () => {
  it("dispara una sola vez, sin esperar y sin mostrar errores", async () => {
    const sent: string[] = [];
    let release!: (value: unknown) => void;
    const pending = new Promise<unknown>((resolve) => {
      release = resolve;
    });

    // No bloquea: vuelve al instante aunque el envío siga en vuelo.
    reportPhotoDownloadInBackground((photoId) => {
      sent.push(photoId);
      return pending;
    }, "foto-1");
    assert.deepEqual(sent, ["foto-1"]);

    release({ ok: true });
    await pending;
  });

  it("un envío que falla no se reintenta ni rompe a quien llama", async () => {
    let calls = 0;
    reportPhotoDownloadInBackground(async () => {
      calls += 1;
      throw new Error("offline");
    }, "foto-1");
    // Ni uno que lanza al momento.
    reportPhotoDownloadInBackground(() => {
      calls += 1;
      throw new Error("sin red");
    }, "foto-2");
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(calls, 2);
  });

  it("cada foto guardada suma un reporte; sin photoId no sale ninguno", async () => {
    const sent: string[] = [];
    const send = async (photoId: string) => {
      sent.push(photoId);
    };
    for (const item of [{ photoId: "a" }, {}, { photoId: "c" }]) {
      reportPhotoDownloadInBackground(send, reportablePhotoId(item));
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(sent, ["a", "c"]);
  });
});
