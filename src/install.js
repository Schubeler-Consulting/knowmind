// `knowmind install <ide>` — schreibt die MCP-Server-Konfiguration für knowmind
// in die richtige Datei der jeweiligen IDE. Drei Schema-Familien decken alle
// gängigen Clients ab:
//
//   1. `mcpServers`     → Cursor, Windsurf, Antigravity, Claude Desktop, Claude Code (Projekt)
//   2. `servers`+inputs → VS Code (eigener Secret-Prompt)
//   3. `context_servers`→ Zed
//
// Secret-Politik (R5): das Token wird NICHT im Klartext in Config-Dateien
// geschrieben. Wo die IDE Interpolation kann, verweisen wir auf die Umgebung
// (`${env:KNOWMIND_TOKEN}` / `${input:…}` / `${KNOWMIND_TOKEN}`); wo nicht, steht
// ein Platzhalter mit Warnung. Nur mit ausdrücklichem `--token <wert>` wird ein
// literaler Wert geschrieben — der Weg, den knowmind.de selbst vorgibt und mit
// dem jede MCP-Konfiguration arbeitet. Ohne Alarmton: Nach der Erfolgszeile sagt
// ein Satz, in welcher Datei der Token im Klartext steht und wo man ihn widerruft;
// liegt die Datei im Projekt (--project), auch, dass sie in .gitignore gehört.
//
// Gespeicherte Anmeldung (seit 0.4.17): Ist ohne --token ein Token vorhanden
// (`knowmind login`, ~/.knowmind/config.json, oder KNOWMIND_TOKEN), schreibt
// install weder Platzhalter noch Verweis noch Eingabefeld. Der Eintrag trägt
// dann keinen Token, und der Server liest ihn selbst wie bei `verbinden`. Ein
// echter Token, der schon im Eintrag steht, bleibt.
//
// Erneuter Aufruf (seit 0.4.4): install ersetzt nur den eigenen Eintrag und
// lässt jedes andere Byte der Datei stehen (src/konfig-text.js). Ein Token, das
// der Nutzer schon eingetragen hat, bleibt ohne --token erhalten, ebenso eigene
// Umgebungsvariablen, eigene Felder und eigene Argumente nach `mcp`. Ändert sich
// die Datei, liegt vorher eine Sicherung daneben. Ändert sich nichts, wird
// nichts geschrieben.

import { copyFileSync, existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir, platform } from "node:os";
import { dirname, join } from "node:path";
import { jsonEintragSetzen, tomlEintragLesen, tomlEintragSetzen } from "./konfig-text.js";
import { starterAblegen, starterOrt } from "./starter.js";

const DEFAULT_API = "https://knowmind.de";
const NPX = "npx";
// Seit 0.4.12 an @latest gebunden: Ohne Fassung nimmt npx eine zwischengespeicherte
// Fassung, sobald eine im Zwischenspeicher liegt, und Behebungen kommen nie an.
// Der Preis ist eine Nachfrage bei der npm-Registry beim Start des Servers. Ein
// erneuter `install` stellt bestehende Einträge um (serverEntry baut args neu).
const NPX_ARGS = ["-y", "knowmind@latest", "mcp"];

function home(...p) {
  return join(homedir(), ...p);
}

// OS-abhängiger App-Daten-Pfad (Windows APPDATA, macOS Application Support, sonst ~/.config).
function appData(...p) {
  if (platform() === "win32") {
    return join(process.env.APPDATA || home("AppData", "Roaming"), ...p);
  }
  if (platform() === "darwin") {
    return home("Library", "Application Support", ...p);
  }
  return join(process.env.XDG_CONFIG_HOME || home(".config"), ...p);
}

// ── IDE-Registry ──────────────────────────────────────────────────────────
// family: "mcpServers" | "servers" | "context_servers" | "toml"
// secret: "env" | "input" | "shell" | "literal-only"  (Default-Referenzstil)
const IDES = {
  cursor: {
    label: "Cursor",
    family: "mcpServers",
    secret: "env",
    globalPath: () => home(".cursor", "mcp.json"),
    projectPath: (cwd) => join(cwd, ".cursor", "mcp.json"),
  },
  vscode: {
    label: "VS Code",
    family: "servers",
    secret: "input",
    globalPath: () => appData("Code", "User", "mcp.json"),
    projectPath: (cwd) => join(cwd, ".vscode", "mcp.json"),
  },
  windsurf: {
    label: "Windsurf",
    family: "mcpServers",
    secret: "env",
    globalPath: () => home(".codeium", "windsurf", "mcp_config.json"),
    projectPath: null,
  },
  // Antigravity ab 2.0 (App, IDE und CLI) liest ~/.gemini/config/mcp_config.json
  // (antigravity.google/docs/mcp, Stand 02.12.2026; unter Windows %USERPROFILE%).
  // Antigravity 1.x liest ~/.gemini/antigravity/mcp_config.json (nachgesehen in
  // 1.16.5) und legt die Datei beim ersten Start selbst an. Liegt sie da, wird
  // der Eintrag dort mitgeführt; neu angelegt wird sie nie.
  antigravity: {
    label: "Google Antigravity",
    family: "mcpServers",
    secret: "literal-only",
    globalPath: () => home(".gemini", "config", "mcp_config.json"),
    projectPath: null,
    aeltereFassungen: [{ label: "Google Antigravity 1.x", pfad: () => home(".gemini", "antigravity", "mcp_config.json") }],
  },
  zed: {
    label: "Zed",
    family: "context_servers",
    secret: "literal-only",
    globalPath: () => (platform() === "win32" ? appData("Zed", "settings.json") : home(".config", "zed", "settings.json")),
    projectPath: (cwd) => join(cwd, ".zed", "settings.json"),
  },
  "claude-desktop": {
    label: "Claude Desktop",
    family: "mcpServers",
    secret: "literal-only",
    globalPath: () => appData("Claude", "claude_desktop_config.json"),
    projectPath: null,
  },
  gemini: {
    label: "Gemini CLI",
    family: "mcpServers",
    secret: "literal-only",
    globalPath: () => home(".gemini", "settings.json"),
    projectPath: (cwd) => join(cwd, ".gemini", "settings.json"),
  },
  codex: {
    label: "Codex CLI",
    family: "toml",
    secret: "literal-only",
    globalPath: () => home(".codex", "config.toml"),
    projectPath: null,
  },
  "claude-code": {
    label: "Claude Code",
    family: "mcpServers",
    secret: "shell",
    globalPath: null, // user-scope: via `claude mcp add` (siehe printClaudeCode)
    projectPath: (cwd) => join(cwd, ".mcp.json"),
  },
  jetbrains: {
    label: "JetBrains (IntelliJ/PyCharm)",
    family: "mcpServers",
    secret: "literal-only",
    globalPath: null, // GUI-basiert: Snippet ausgeben
    projectPath: null,
  },
};

// Token-Referenz je Secret-Stil. literalToken überschreibt (nur mit --token).
function tokenRef(secretStyle, literalToken) {
  if (literalToken) return literalToken;
  switch (secretStyle) {
    case "env":
      return "${env:KNOWMIND_TOKEN}";
    case "shell":
      return "${KNOWMIND_TOKEN}";
    case "input":
      return "${input:knowmind-token}";
    default:
      return "<KNOWMIND_TOKEN — siehe `knowmind login`>";
  }
}

/**
 * Startbefehl für den MCP-Server.
 *
 * Unter Windows nicht direkt `npx`: Das ist ein Konsolenprogramm, und hat der
 * KI-Client keine eigene Konsole (Desktop-Anwendung, IDE-Erweiterung), gibt
 * Windows dem Kind bei JEDEM Werkzeugaufruf ein eigenes Fenster. Das blitzt
 * nicht nur, es stiehlt den Tastaturfokus mitten im Tippen. Johann am
 * 10.08.2026: „Viele werden es deshalb deinstallieren." — und er hat recht.
 *
 * Deshalb dazwischen `pythonw.exe` (GUI-Programm, öffnet selbst kein Fenster),
 * das npx in einer versteckten Konsole startet und die Datenströme durchreicht.
 * Ohne Python auf dem Rechner bleibt es beim direkten npx-Aufruf — eine
 * ehrliche Grenze ist besser als eine halbe Lösung.
 *
 * Der Starter liegt seit 0.4.4 unter ~/.knowmind/ (src/starter.js), nicht mehr
 * im Paketverzeichnis: Das liegt nach `npx -y knowmind install` im
 * npx-Zwischenspeicher und verschwindet, wenn der geleert wird.
 *
 * `umgebung` (nur für Prüffälle): plattform, pythonw (Pfad oder null), heim.
 */
function startBefehl(umgebung = {}) {
  const pythonw = "pythonw" in umgebung ? umgebung.pythonw : findePythonwFuerMcp(umgebung.plattform);
  if (!pythonw) return { command: NPX, args: [...NPX_ARGS], starter: false };
  return { command: pythonw, args: [starterOrt(umgebung.heim), NPX, ...NPX_ARGS], starter: true };
}

/** Vollständiger Pfad zu pythonw.exe, oder null. */
function findePythonwFuerMcp(plattform = platform()) {
  if (plattform !== "win32") return null;
  const kandidaten = [];
  const lokal = process.env.LOCALAPPDATA;
  for (const v of ["314", "313", "312", "311", "310"]) {
    if (lokal) kandidaten.push(join(lokal, "Programs", "Python", `Python${v}`, "pythonw.exe"));
    kandidaten.push(join("C:\\", `Python${v}`, "pythonw.exe"));
  }
  return kandidaten.find((p) => existsSync(p)) ?? null;
}

/**
 * Ein Wert, der ein Token ist, und kein Platzhalter oder Verweis wie
 * `${env:KNOWMIND_TOKEN}`, `$KNOWMIND_TOKEN` oder `<KNOWMIND_TOKEN …>`
 * (dieselbe Regel wie envToken in src/config.js).
 */
function echterToken(wert) {
  if (typeof wert !== "string") return false;
  const w = wert.trim();
  return Boolean(w) && !w.startsWith("$") && !w.startsWith("<") && !w.includes("{");
}

/** Argumente, die der Nutzer hinter `mcp` angehängt hat. */
function eigeneArgumente(alt) {
  const args = Array.isArray(alt?.args) ? alt.args : [];
  const stelle = args.lastIndexOf("mcp");
  return stelle >= 0 ? args.slice(stelle + 1) : [];
}

// Server-Eintrag im Schema der Familie. `alt` ist der bisherige Eintrag (oder
// null): eigene Felder, Umgebungsvariablen, ein eingetragenes Token und eigene
// Argumente nach `mcp` bleiben erhalten.
//
// `ohneToken` (seit 0.4.16, `knowmind verbinden`): Der Eintrag trägt keinen
// Schlüssel. Der Server liest ihn dann aus ~/.knowmind/config.json, die nur der
// Benutzer lesen kann. Ein alter KNOWMIND_TOKEN im Eintrag fliegt heraus, weil
// er den gespeicherten überdecken würde (loadConfig: Umgebung vor Datei).
//
// `gespeichert` (seit 0.4.17, install ohne --token mit vorhandenem Token):
// wie `ohneToken`, nur ein echter Token im bisherigen Eintrag bleibt stehen.
// Platzhalter und Verweise fliegen heraus.
function serverEntry(ide, { apiUrl, apiGegeben, literalToken, umgebung, ohneToken, gespeichert }, alt = null) {
  // Nur ein lokaler Eintrag (mit command) wird fortgeschrieben. Ein Eintrag
  // anderer Art unter dem Namen knowmind (etwa url für einen Fernzugang) wird
  // ganz ersetzt, sonst entstünde eine Mischung, die kein Client versteht.
  const lokal = alt && typeof alt === "object" && typeof alt.command === "string" ? alt : null;
  const altEnv = lokal && typeof lokal.env === "object" && lokal.env ? lokal.env : {};
  const env = { ...altEnv };
  if (ohneToken || gespeichert) {
    if (ohneToken || !echterToken(env.KNOWMIND_TOKEN)) delete env.KNOWMIND_TOKEN;
    if (apiGegeben) env.KNOWMIND_API_URL = apiUrl;
  } else {
    if (literalToken || !("KNOWMIND_TOKEN" in env)) env.KNOWMIND_TOKEN = tokenRef(ide.secret, literalToken);
    if (apiGegeben || !("KNOWMIND_API_URL" in env)) env.KNOWMIND_API_URL = apiUrl;
  }
  const { command, args } = startBefehl(umgebung);
  const eintrag = { ...(lokal || {}), command, args: [...args, ...eigeneArgumente(lokal)], env };
  if ((ohneToken || gespeichert) && !Object.keys(env).length) delete eintrag.env;
  if (ide.family === "servers") return { type: "stdio", ...eintrag };
  return eintrag;
}

// Vollständiges Snippet (für --print / GUI-IDEs).
function snippet(ide, opts) {
  const entry = serverEntry(ide, opts);
  if (ide.family === "servers" && !opts.ohneToken && !opts.gespeichert) {
    return {
      inputs: [{ type: "promptString", id: "knowmind-token", description: "KNOWMIND_TOKEN", password: true }],
      servers: { knowmind: entry },
    };
  }
  if (ide.family === "servers") return { servers: { knowmind: entry } };
  return { [ide.family]: { knowmind: entry } };
}

// ── TOML (Codex CLI) ────────────────────────────────────────────────────────
// Codex läuft im Terminal und hat eine Konsole: npx direkt, ohne Starter.
function tomlBlock(opts) {
  if (opts.ohneToken || opts.gespeichert) {
    return [
      "[mcp_servers.knowmind]",
      `command = "${NPX}"`,
      `args = [${NPX_ARGS.map((a) => `"${a}"`).join(", ")}]`,
      ...(opts.apiGegeben ? ["", "[mcp_servers.knowmind.env]", `KNOWMIND_API_URL = "${opts.apiUrl}"`] : []),
    ].join("\n");
  }
  const token = tokenRef("literal-only", opts.literalToken);
  return [
    "[mcp_servers.knowmind]",
    `command = "${NPX}"`,
    `args = [${NPX_ARGS.map((a) => `"${a}"`).join(", ")}]`,
    "",
    "[mcp_servers.knowmind.env]",
    `KNOWMIND_TOKEN = "${token}"`,
    `KNOWMIND_API_URL = "${opts.apiUrl}"`,
  ].join("\n");
}

function mergeToml(text, opts) {
  if (opts.ohneToken || opts.gespeichert) {
    const bleibt = opts.gespeichert && echterToken(tomlEintragLesen(text)?.env?.KNOWMIND_TOKEN);
    return tomlEintragSetzen(text, {
      command: NPX,
      args: NPX_ARGS,
      env: opts.apiGegeben ? { KNOWMIND_API_URL: opts.apiUrl } : {},
      envEntfernen: bleibt ? [] : ["KNOWMIND_TOKEN"],
    });
  }
  const token = tokenRef("literal-only", opts.literalToken);
  const env = {};
  const envFallsFehlt = {};
  (opts.literalToken ? env : envFallsFehlt).KNOWMIND_TOKEN = token;
  (opts.apiGegeben ? env : envFallsFehlt).KNOWMIND_API_URL = opts.apiUrl;
  return tomlEintragSetzen(text, { command: NPX, args: NPX_ARGS, env, envFallsFehlt });
}

// Setzt den knowmind-Eintrag in den JSON-Text, ohne den Rest anzufassen.
function mergeInto(text, ide, opts) {
  const fach = ide.family === "servers" ? "servers" : ide.family;
  const zusatzListe = ide.family === "servers" && !opts.ohneToken && !opts.gespeichert
    ? {
        fach: "inputs",
        element: { type: "promptString", id: "knowmind-token", description: "KNOWMIND_TOKEN", password: true },
        gleich: (i) => i && i.id === "knowmind-token",
      }
    : undefined;
  return jsonEintragSetzen(text, fach, "knowmind", (alt) => serverEntry(ide, opts, alt), { zusatzListe }).text;
}

function stempel(d = new Date()) {
  const z = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
}

/**
 * Schreibt `neu` nach `path`, wenn es sich vom Bestand unterscheidet. Vorher
 * liegt eine Sicherung daneben, außer die Datei fehlte oder war leer.
 * Rückgabe: "neu", "geändert" oder "unverändert".
 */
function schreibenMitSicherung(path, alt, neu) {
  if (alt === neu) return { ergebnis: "unverändert" };
  mkdirSync(dirname(path), { recursive: true });
  const leer = alt === null || !alt.trim();
  let sicherung = null;
  if (!leer) {
    sicherung = `${path}.knowmind-sicherung-${stempel()}`;
    copyFileSync(path, sicherung);
  }
  writeFileSync(path, neu, "utf-8");
  return { ergebnis: leer ? "neu" : "geändert", sicherung };
}

/**
 * Führt den Eintrag in Dateien mit, die eine ältere Fassung des Clients liest
 * (`aeltereFassungen` in der Liste oben). Nur wenn die Datei schon da ist, und
 * wie überall: nur der eigene Eintrag ändert sich, vorher liegt eine Sicherung
 * daneben.
 */
function aeltereFassungenNachziehen(ide, entryOpts, dryRun, bericht, sprache = "de") {
  for (const fassung of ide.aeltereFassungen ?? []) {
    const datei = fassung.pfad();
    if (!existsSync(datei)) continue;
    const alterText = readFileSync(datei, "utf-8");
    let neuerText;
    try {
      neuerText = mergeInto(alterText, ide, entryOpts);
    } catch (fehler) {
      console.error(nichtLesbar(fassung.label, datei, fehler.message, sprache));
      continue;
    }
    if (dryRun) {
      console.log(`# ${fassung.label} — DRY RUN → ${datei}`);
      console.log(neuerText);
      console.log("");
      continue;
    }
    console.log(meldung({ label: fassung.label }, datei, schreibenMitSicherung(datei, alterText, neuerText), sprache));
    bericht.dateien.push({ label: ide.label, path: datei, projekt: false });
  }
}

// Englisch nur für die Zeilen, die `knowmind connect` beim Eintragen ausgibt
// (seit 0.4.21); `knowmind install` selbst bleibt deutsch.
function meldung(ide, path, { ergebnis, sicherung }, sprache = "de") {
  if (sprache === "en") {
    if (ergebnis === "unverändert") return `✓ ${ide.label}: entry in ${path} is up to date, nothing written`;
    if (ergebnis === "neu") return `✓ ${ide.label}: knowmind added to ${path}`;
    return `✓ ${ide.label}: knowmind entry in ${path} updated (backup: ${sicherung})`;
  }
  if (ergebnis === "unverändert") return `✓ ${ide.label}: Eintrag in ${path} ist aktuell, nichts geschrieben`;
  if (ergebnis === "neu") return `✓ ${ide.label}: knowmind eingetragen in ${path}`;
  return `✓ ${ide.label}: knowmind-Eintrag in ${path} aktualisiert (Sicherung: ${sicherung})`;
}

function nichtLesbar(label, pfad, grund, sprache = "de") {
  return sprache === "en"
    ? `! ${label}: ${pfad} is not readable (${grund}); skipped, not overwritten.`
    : `! ${label}: ${pfad} ist nicht lesbar (${grund}) — übersprungen, nicht überschrieben.`;
}

const STARTER_EN = { angelegt: "created", aufgefrischt: "refreshed" };

// Der Name steht vor den --env-Angaben. `-e, --env <env...>` nimmt beliebig
// viele Werte; stand der Name dahinter (bis 0.4.4), las Claude Code ihn als
// weitere Variable und brach ab: „Invalid environment variable format:
// knowmind“ (gemessen 16.10.2026 mit Claude Code 2.1.301). So steht es auch im
// Beispiel von `claude mcp add --help`: Name, dann -e, dann `--` und der Befehl.
function claudeCodeBefehl(opts) {
  if (opts.ohneToken || opts.gespeichert) {
    // Ohne Token im Eintrag liest der Server ihn aus ~/.knowmind/config.json.
    return (
      `  claude mcp add --scope user --transport stdio knowmind \\\n` +
      (opts.apiGegeben ? `    --env KNOWMIND_API_URL=${opts.apiUrl} \\\n` : "") +
      `    -- ${NPX} ${NPX_ARGS.join(" ")}\n`
    );
  }
  const tokenArg = opts.literalToken ? opts.literalToken : "$KNOWMIND_TOKEN";
  return (
    `  claude mcp add --scope user --transport stdio knowmind \\\n` +
    `    --env KNOWMIND_TOKEN=${tokenArg} \\\n` +
    `    --env KNOWMIND_API_URL=${opts.apiUrl} \\\n` +
    `    -- ${NPX} ${NPX_ARGS.join(" ")}\n`
  );
}

function printClaudeCodeCommand(opts) {
  console.log("Claude Code (User-Scope, alle Projekte) — diesen Befehl ausführen:\n");
  console.log(claudeCodeBefehl(opts));
  console.log("Für ein einzelnes Projekt stattdessen: knowmind install claude-code --project\n");
}

// Für die Prüffälle (src/starterpfad.test.js, src/install.test.js): Sie decken
// jeden Client ab, den diese Liste kennt, auch einen, der später dazukommt.
export { schreibenMitSicherung, stempel, startBefehl, NPX, NPX_ARGS, IDES };
export const _internals = { IDES, serverEntry, mergeInto, mergeToml, startBefehl, findePythonwFuerMcp, claudeCodeBefehl };

// ── Hauptbefehl ─────────────────────────────────────────────────────────────
// `cwd` und `umgebung` nur für Prüffälle.
//
// Rückgabe: was eingetragen wurde, damit bin/knowmind.js den nächsten Schritt
// nennen kann. dateien: geschriebene oder bereits aktuelle Einträge; anleitungen:
// Clients, für die nur ein Befehl oder Abschnitt zum Einfügen ausgegeben wurde.
export function runInstall(opts) {
  const { ideKey, project, dryRun, printOnly, apiUrl, literalToken, ohneToken = false, tokenVorhanden = false, sprache = "de" } = opts;
  // Ohne --token, aber mit gespeicherter Anmeldung: kein Platzhalter, kein
  // Verweis, kein Eingabefeld (seit 0.4.17).
  const gespeichert = !literalToken && !ohneToken && Boolean(tokenVorhanden);
  const bericht = { dateien: [], anleitungen: [] };

  if (!ideKey || ideKey === "list") {
    console.log("knowmind install <ide> [--project] [--print] [--token <wert>] [--api <url>]\n");
    console.log("Unterstützte IDEs:");
    for (const [key, ide] of Object.entries(IDES)) console.log(`  ${key.padEnd(16)} ${ide.label}`);
    console.log("  all              alle dateibasierten IDEs auf einmal");
    console.log(
      "\nStandard: globale Config. Ist ein Token gespeichert (knowmind login), trägt der Eintrag keinen; der Server\n" +
        "liest ihn aus ~/.knowmind/config.json. Sonst steht ein Verweis auf die Umgebung (kein Klartext), in VS Code\n" +
        "ein Eingabefeld. Mit --token steht der Token\n" +
        "im Klartext in der Config-Datei. --project schreibt projektlokal.\n" +
        `Der Eintrag startet immer die neueste Fassung: ${NPX} ${NPX_ARGS.join(" ")}`,
    );
    return bericht;
  }

  const targets = ideKey === "all" ? Object.keys(IDES) : [ideKey];
  if (ideKey !== "all" && !IDES[ideKey]) {
    throw new Error(`Unbekannte IDE: ${ideKey}. \`knowmind install list\` zeigt alle.`);
  }
  const cwd = opts.cwd || process.cwd();
  const entryOpts = { apiUrl: apiUrl || DEFAULT_API, apiGegeben: Boolean(apiUrl), literalToken, umgebung: opts.umgebung, ohneToken, gespeichert };
  let starterBereit = false;
  const starterSicherstellen = () => {
    if (starterBereit || dryRun || !startBefehl(opts.umgebung).starter) return;
    const ergebnis = starterAblegen({ ziel: starterOrt(opts.umgebung?.heim) });
    if (ergebnis !== "aktuell") {
      console.log(sprache === "en"
        ? `✓ Launcher ${STARTER_EN[ergebnis] ?? ergebnis}: ${starterOrt(opts.umgebung?.heim)}`
        : `✓ Starter ${ergebnis}: ${starterOrt(opts.umgebung?.heim)}`);
    }
    starterBereit = true;
  };

  for (const key of targets) {
    const ide = IDES[key];

    // Reine Snippet-/GUI-Fälle.
    if (printOnly || (key === "jetbrains") || (key === "claude-code" && !project)) {
      if (key === "claude-code" && !project) {
        printClaudeCodeCommand(entryOpts);
        bericht.anleitungen.push(ide.label);
        continue;
      }
      if (!printOnly && ide.family !== "toml") starterSicherstellen();
      console.log(`# ${ide.label} — Snippet (manuell einfügen):`);
      console.log(ide.family === "toml" ? tomlBlock(entryOpts) : JSON.stringify(snippet(ide, entryOpts), null, 2));
      if (printOnly && ide.family !== "toml" && startBefehl(opts.umgebung).starter && !existsSync(starterOrt(opts.umgebung?.heim))) {
        console.log(`# Der Eintrag startet über ${starterOrt(opts.umgebung?.heim)}; die Datei fehlt noch.`);
        console.log(`# \`knowmind install ${key}\` ohne --print legt sie ab.`);
      }
      console.log("");
      bericht.anleitungen.push(ide.label);
      continue;
    }

    // TOML-Ziel (Codex): Text mergen statt JSON.
    if (ide.family === "toml") {
      const tomlPath = project ? (ide.projectPath && ide.projectPath(cwd)) : ide.globalPath();
      if (!tomlPath) {
        console.log(`# ${ide.label}: kein ${project ? "Projekt" : "globaler"}-Dateipfad — Snippet:`);
        console.log(tomlBlock(entryOpts));
        bericht.anleitungen.push(ide.label);
        continue;
      }
      const alterText = existsSync(tomlPath) ? readFileSync(tomlPath, "utf-8") : null;
      let neuerText;
      try {
        neuerText = mergeToml(alterText ?? "", entryOpts);
      } catch (fehler) {
        console.error(sprache === "en"
          ? `! ${ide.label}: ${tomlPath} — ${fehler.message}. Skipped, nothing written.`
          : `! ${ide.label}: ${tomlPath} — ${fehler.message}. Übersprungen, nichts geschrieben.`);
        continue;
      }
      if (dryRun) {
        console.log(`# ${ide.label} — DRY RUN → ${tomlPath}`);
        console.log(neuerText);
        continue;
      }
      const ergebnis = schreibenMitSicherung(tomlPath, alterText, neuerText);
      console.log(meldung(ide, tomlPath, ergebnis, sprache));
      bericht.dateien.push({ label: ide.label, path: tomlPath, projekt: Boolean(project) });
      if (!literalToken && !ohneToken && !gespeichert && ergebnis.ergebnis === "neu") {
        console.log(`    → Platzhalter gesetzt: KNOWMIND_TOKEN in ${tomlPath} durch Ihren Token ersetzen oder install mit --token aufrufen.`);
      }
      continue;
    }

    const path = project ? (ide.projectPath && ide.projectPath(cwd)) : (ide.globalPath && ide.globalPath());
    if (!path) {
      // Kein Datei-Ziel für diesen Scope → Snippet zeigen.
      starterSicherstellen();
      console.log(`# ${ide.label}: kein ${project ? "Projekt" : "globaler"}-Dateipfad bekannt — Snippet:`);
      console.log(JSON.stringify(snippet(ide, entryOpts), null, 2));
      console.log("");
      bericht.anleitungen.push(ide.label);
      continue;
    }

    const alterText = existsSync(path) ? readFileSync(path, "utf-8") : null;
    let neuerText;
    try {
      neuerText = mergeInto(alterText ?? "", ide, entryOpts);
    } catch (fehler) {
      console.error(nichtLesbar(ide.label, path, fehler.message, sprache));
      continue;
    }

    if (dryRun) {
      console.log(`# ${ide.label} — DRY RUN → ${path}`);
      console.log(neuerText);
      console.log("");
      if (!project) aeltereFassungenNachziehen(ide, entryOpts, true, bericht);
      continue;
    }

    starterSicherstellen();
    const ergebnis = schreibenMitSicherung(path, alterText, neuerText);
    console.log(meldung(ide, path, ergebnis, sprache));
    bericht.dateien.push({ label: ide.label, path, projekt: Boolean(project) });
    if (!project) aeltereFassungenNachziehen(ide, entryOpts, false, bericht, sprache);
    if (ergebnis.ergebnis === "unverändert" || literalToken || ohneToken || gespeichert) continue;
    if (ide.secret === "env") {
      console.log(`    → Setzen Sie KNOWMIND_TOKEN in Ihrer Umgebung oder rufen Sie install mit --token auf.`);
    } else if (ide.secret === "literal-only" && ergebnis.ergebnis === "neu") {
      console.log(`    → Platzhalter gesetzt: KNOWMIND_TOKEN in ${path} durch Ihren Token ersetzen oder install mit --token aufrufen.`);
    } else if (ide.secret === "shell") {
      console.log(`    → ${path} nutzt \${KNOWMIND_TOKEN} aus der Umgebung (git-sicher).`);
    }
  }

  // Wo der Token steht und wie man ihn widerruft, sagt bin/knowmind.js
  // (installAbschluss) nach der Erfolgszeile; ebenso den Weg zu einem Token,
  // wenn wirklich keiner da ist.
  return bericht;
}
