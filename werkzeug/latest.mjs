// Schreibt latest.json, die Datei, in der die App nach neuen Versionen schaut.
// Aufruf: node werkzeug/latest.mjs <Ordner mit Installer und .sig> [Text zur Version]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, notes = ""] = process.argv.slice(2);
const { version } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const file = `Plattenregal_${version}_x64-setup.exe`;
if (!readdirSync(dir).includes(`${file}.sig`)) throw new Error(`${file}.sig fehlt in ${dir}`);

writeFileSync(join(dir, "latest.json"), JSON.stringify({
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature: readFileSync(join(dir, `${file}.sig`), "utf8"),
      url: `https://github.com/leanderhertle/plattenregal/releases/download/v${version}/${file}`,
    },
  },
}, null, 2));
