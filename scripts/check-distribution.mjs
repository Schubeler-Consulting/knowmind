#!/usr/bin/env node
// Distributions-Wächter: prüft, ob knowmind über ALLE Kanäle konsistent und auf
// Stand ist. Läuft täglich in CI (distribution-consistency.yml) und bei jedem
// Push, der package.json/server.json berührt. Bei Drift Exit 1 -> roter CI-Lauf
// -> GitHub mailt an den Maintainer.
//
// Wahrheitskette:  package.json (Entwicklung) -> npm-latest (veröffentlicht)
//                  -> server.json -> offizielle MCP-Registry -> Aggregatoren.
// npm-latest ist der Anker für alles Nachgelagerte (die Registry validiert
// npm-Ownership+Existenz). package.json DARF voraus sein (unveröffentlichter
// Bump) — das ist eine Warnung, kein Fehler: es bedeutet nur "npm publish steht
// noch aus" (manuell, 2FA).
import { readFileSync } from "node:fs";

const PKG = "knowmind";
// `version=latest`: Die Suche liefert 30 Einträge je Seite, nach Fassung als
// Text sortiert. Seit 0.4.20 (19.12.2026) steht die neueste Fassung hinter
// „0.4.2“ auf Seite 2, und der Wächter meldete sie als fehlend.
const REGISTRY = "https://registry.modelcontextprotocol.io/v0/servers?search=knowmind&version=latest";

const root = new URL("../", import.meta.url);
const pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
const sj = JSON.parse(readFileSync(new URL("server.json", root), "utf8"));
const glama = JSON.parse(readFileSync(new URL("glama.json", root), "utf8"));

// npm-latest per HTTP (kein child_process/Shell — plattformunabhängig).
async function npmLatest() {
  const res = await fetch(`https://registry.npmjs.org/${PKG}`);
  if (!res.ok) throw new Error(`npm-Registry HTTP ${res.status}`);
  const data = await res.json();
  return data["dist-tags"]?.latest;
}

async function registryLatest() {
  const res = await fetch(REGISTRY);
  if (!res.ok) throw new Error(`Registry HTTP ${res.status}`);
  const data = await res.json();
  const eintraege = (data.servers ?? []).filter(
    (s) => (s.server ?? s).name === sj.name,
  );
  const latest = eintraege.find(
    (s) => s._meta?.["io.modelcontextprotocol.registry/official"]?.isLatest,
  );
  return latest ? (latest.server ?? latest).version : null;
}

const cmp = (a, b) => a.localeCompare(b, undefined, { numeric: true });

const npmV = await npmLatest();
let regV = await registryLatest();

// Warten auf die Registry (REGISTRY_WARTEN_S, nur Endkontrolle in CI).
//
// WARUM (16.10.2026, CRM 99c79e7d): Jeder rote Lauf seit dem 09.10. hatte
// denselben Ablauf. Der Publish meldete „Successfully published“, und die
// Endkontrolle eine halbe Sekunde später las aus der Liste der Registry noch
// die alte Fassung als neueste. Ein bis zwei Minuten später war der Lauf grün.
// Die Liste zieht nach dem Publish verzögert nach; das ist eine Reihenfolge,
// keine Drift. Gewartet wird nur, wenn alles andere stimmt und allein die
// Registry eine ältere Fassung meldet, und nur bis zur Frist.
const wartenS = Number(process.env.REGISTRY_WARTEN_S || 0);
if (wartenS > 0 && regV !== npmV && sj.version === npmV) {
  const ende = Date.now() + wartenS * 1000;
  while (regV !== npmV && Date.now() < ende) {
    console.log(`  … MCP-Registry meldet ${regV ?? "nichts"}, warte auf ${npmV}`);
    await new Promise((r) => setTimeout(r, 10000));
    regV = await registryLatest();
  }
}

const fehler = [];
const warnung = [];

// 1. Identität: server.json.name == package.json.mcpName (Registry-Ownership)
if (pkg.mcpName && pkg.mcpName !== sj.name)
  fehler.push(`Identität: package.json mcpName (${pkg.mcpName}) != server.json name (${sj.name})`);

// 2. server.json intern konsistent
for (const p of sj.packages ?? [])
  if (p.version !== sj.version)
    fehler.push(`server.json intern: packages[${p.identifier}] ${p.version} != top ${sj.version}`);

// 3. server.json zeigt auf die veröffentlichte npm-Version
if (sj.version !== npmV)
  fehler.push(`server.json (${sj.version}) != npm-latest (${npmV}) — Registry-Publish nötig`);

// 4. Registry auf Stand mit npm
if (regV !== npmV)
  fehler.push(`MCP-Registry (${regV ?? "fehlt"}) != npm-latest (${npmV}) — Registry-Publish nötig`);

// 4b. glama.json zeigt auf die veröffentlichte npm-Version (Glama-Listing;
// hing bis 2026-07-21 unbemerkt bei 0.1.25, weil hier nicht geprüft).
if (glama.version !== npmV)
  fehler.push(`glama.json (${glama.version}) != npm-latest (${npmV})`);

// 5. package.json voraus = unveröffentlichter Bump (Warnung, kein Fehler)
if (cmp(pkg.version, npmV) > 0)
  warnung.push(`package.json (${pkg.version}) > npm-latest (${npmV}) — npm publish steht aus (manuell, 2FA)`);
else if (cmp(pkg.version, npmV) < 0)
  fehler.push(`package.json (${pkg.version}) < npm-latest (${npmV}) — Repo hinter npm, ungewöhnlich`);

console.log(`Distributions-Stand knowmind:`);
console.log(`  package.json : ${pkg.version}`);
console.log(`  npm-latest   : ${npmV}`);
console.log(`  server.json  : ${sj.version}`);
console.log(`  glama.json   : ${glama.version}`);
console.log(`  MCP-Registry : ${regV ?? "—"}`);
console.log(`  mcpName/name : ${pkg.mcpName ?? "—"} / ${sj.name}`);

for (const w of warnung) console.log(`  ⚠ ${w}`);
for (const f of fehler) console.error(`  ✗ ${f}`);

// Maschinen-Flags für den CI-Heil-Schritt (nur wenn in GitHub Actions).
//
// `registry_stale` löst BEIDES aus: den Manifest-Sync (server.json + glama.json)
// und den Registry-Publish. glama.json gehörte bis 08.08.2026 nicht in diese
// Bedingung — Folge: Der Lauf heilte server.json, liess glama.json auf dem alten
// Stand und scheiterte danach an der eigenen Endkontrolle. Das wiederholte sich
// vier Tage lang täglich, ohne dass es jemandem auffiel.
if (process.env.GITHUB_OUTPUT) {
  const registryStale = sj.version !== npmV || regV !== npmV || glama.version !== npmV;
  // Nur der Registry-Publish ist teuer (Download + OIDC) und nur nötig, wenn die
  // Registry selbst hinterherhängt.
  const publishNoetig = sj.version !== npmV || regV !== npmV;
  const { appendFileSync } = await import("node:fs");
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `registry_stale=${registryStale ? 1 : 0}\npublish_noetig=${publishNoetig ? 1 : 0}\nnpm_latest=${npmV}\n`,
  );
}

if (fehler.length) {
  console.error(`\nDistribution NICHT synchron (${fehler.length} Drift).`);
  process.exit(1);
}
console.log(warnung.length ? `\nSynchron (mit ${warnung.length} Hinweis).` : `\nAlle Kanäle synchron.`);
