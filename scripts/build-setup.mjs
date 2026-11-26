// Wraps release/win-unpacked in the per-user installer (build/installer.nsi).
// Needs NSIS 3 on PATH: "makensis" on Linux/macOS, or makensis.exe from nsis.sourceforge.io on Windows.
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
if (!fs.existsSync("release/win-unpacked/E7 Forge.exe")) {
  console.error("release/win-unpacked is missing. Run npm run dist:win first.");
  process.exit(1);
}
try {
  execFileSync("makensis", ["-V2", `-DVERSION=${version}`, "build/installer.nsi"], { stdio: "inherit" });
} catch (e) {
  if (e.code === "ENOENT") console.error("makensis not found. Install NSIS 3 (nsis.sourceforge.io) and add it to PATH.");
  process.exit(1);
}
console.log(`Built release/E7-Forge-Setup-${version}.exe`);
