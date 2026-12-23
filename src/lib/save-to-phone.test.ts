import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

import {
  albumName,
  isSavableToPhone,
  localFileName,
  splitSavable,
} from "./save-to-phone.ts";

describe("isSavableToPhone", () => {
  it("acepta JPG, HEIC y PNG sin importar mayúsculas", () => {
    for (const name of ["a.jpg", "b.JPEG", "c.heic", "d.PNG"]) {
      assert.equal(isSavableToPhone(name), true, name);
    }
  });

  it("salta RAW, otros formatos y nombres sin extensión", () => {
    for (const name of ["a.CR3", "b.nef", "c.dng", "d.tiff", "e.webp", "sin", "f."]) {
      assert.equal(isSavableToPhone(name), false, name);
    }
  });
});

describe("splitSavable", () => {
  it("separa en orden lo que va a Fotos de lo que se salta", () => {
    const items = [{ name: "1.jpg" }, { name: "2.CR2" }, { name: "3.png" }];
    assert.deepEqual(splitSavable(items), {
      savable: [{ name: "1.jpg" }, { name: "3.png" }],
      skipped: [{ name: "2.CR2" }],
    });
  });
});

describe("albumName", () => {
  // Lo que acepta RelativePath de expo-media-library en Android.
  const VALID = /^[A-Za-z0-9_ -]+$/;

  it("une estudio y galería con un guion", () => {
    assert.equal(albumName("Luz Estudio", "Boda Ana y Luis"), "Luz Estudio - Boda Ana y Luis");
  });

  it("quita tildes, emojis, signos y la raya larga", () => {
    const name = albumName("Estudio Ñandú (Lima)", "Boda José – Civil 💍 «XV» 3.0");
    assert.equal(name, "Estudio Nandu Lima - Boda Jose - Civil XV 3 0");
    assert.match(name, VALID);
  });

  it("el caso del QA pasa la validación de Android", () => {
    const name = albumName("PRUEBA QA – Estudio de pruebas (no es cliente real)", "PRUEBA QA – no publicar");
    assert.equal(name, "PRUEBA QA - Estudio de pruebas no es cliente real - PRUEBA QA - no publicar");
    assert.match(name, VALID);
  });

  it("usa solo el que exista, o «Nayra» sin ninguno", () => {
    assert.equal(albumName("", "Boda"), "Boda");
    assert.equal(albumName("Estudio", "  "), "Estudio");
    assert.equal(albumName("💍✨", "「写真」"), "Nayra");
  });

  it("corta nombres muy largos sin dejar un guion al final", () => {
    const name = albumName("E".repeat(78), "G".repeat(60));
    assert.ok(name.length <= 80);
    assert.match(name, VALID);
    assert.ok(!name.endsWith("-") && !name.endsWith(" "));
  });
});

describe("localFileName", () => {
  it("respeta las mayúsculas de la extensión al compartir y conserva el nombre saneado", () => {
    assert.equal(localFileName("boda/IMG:01.CR3", 0, "original"), "IMG 01.CR3");
    assert.equal(localFileName("DSC_0001.ArW", 0, "original"), "DSC_0001.ArW");
    assert.equal(localFileName("IMG_0001.JPG", 0, "original"), "IMG_0001.JPG");
  });

  it("conserva el nombre y deja la extensión en minúsculas", () => {
    assert.equal(localFileName("IMG_0001.JPG", 0), "IMG_0001.jpg");
  });

  it("quita carpetas y caracteres raros", () => {
    assert.equal(localFileName("boda/IMG:01.heic", 0), "IMG 01.heic");
  });

  it("pone un nombre cuando no queda ninguno", () => {
    assert.equal(localFileName(".png", 2), "foto-3.png");
  });
});
