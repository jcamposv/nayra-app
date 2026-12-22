import { readFileSync } from "node:fs";

const sharingModule = new URL("../node_modules/expo-sharing/ios/SharingModule.swift", import.meta.url);
const source = readFileSync(sharingModule, "utf8");

if (!source.includes("conforms(to: .rawImage)")) {
  throw new Error("Falta el parche RAW de expo-sharing. Reinstala las dependencias con pnpm 10.33.2.");
}

console.log("Parche RAW de expo-sharing aplicado.");
