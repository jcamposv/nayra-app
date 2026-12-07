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
  it("une estudio y galería con una raya", () => {
    assert.equal(albumName("Luz Estudio", "Boda Ana y Luis"), "Luz Estudio – Boda Ana y Luis");
  });

  it("quita separadores y caracteres que no van en una carpeta", () => {
    assert.equal(albumName("Foto/Lab", 'XV: "Sofía"\n'), "Foto Lab – XV Sofía");
  });

  it("usa solo el que exista, o null sin ninguno", () => {
    assert.equal(albumName("", "Boda"), "Boda");
    assert.equal(albumName("Estudio", "  "), "Estudio");
    assert.equal(albumName(" ", "/"), null);
  });

  it("corta nombres muy largos", () => {
    const name = albumName("E".repeat(60), "G".repeat(60));
    assert.ok(name && name.length <= 80);
  });
});

describe("localFileName", () => {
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
