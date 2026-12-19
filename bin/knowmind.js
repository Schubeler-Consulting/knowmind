#!/usr/bin/env node
/**
 * Knowmind CLI Entry-Point.
 *
 * Verfügbare Befehle:
 *   knowmind verbinden [--ja]        — anmelden, eintragen, prüfen (für Agenten)
 *   knowmind connect [--yes]         — dasselbe mit englischer Ausgabe
 *   knowmind login [--token kmt_…]   — anmelden (ohne Token per Code im Browser)
 *   knowmind config                  — aktuelle Config anzeigen
 *   knowmind search "Frage" [-k 5]   — Recall
 *   knowmind upload <file> [--title] — Dokument-Ingestion
 *   knowmind stats                   — Korpus-Statistik
 *   knowmind health                  — Service-Health
 *   knowmind mcp                     — Stdio-MCP-Server
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { stdin as input } from "node:process";
import {
  recall,
  uploadDocument,
  stats,
  health,
  verbindungPruefen,
} from "../src/client.js";
import { loadConfig, saveConfig, configPath, VERSION } from "../src/config.js";
import { runStdioServer, profilWaehlen } from "../src/mcp-stdio.js";
import { syncDirectory } from "../src/sync.js";
import { trefferKopf } from "../src/anzeige.js";
import { runInit, runUninstallHook, detectClients } from "../src/init.js";
import { homedir } from "node:os";
import { runInstall } from "../src/install.js";
import { renderLine, renderFull, probe } from "../src/status.js";
import { runVerbinden, anmelden, AUSGANG, VerbindenFehler, spracheWaehlen, texte } from "../src/verbinden.js";

const args = process.argv.slice(2);
const cmd = args[0];

function parseFlag(name, fallback) {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  return args[i + 1] ?? fallback;
}

async function readStdin() {
  return await new Promise((resolve) => {
    let data = "";
    input.setEncoding("utf-8");
    input.on("data", (c) => (data += c));
    input.on("end", () => resolve(data));
  });
}

function help() {
  console.log(`
Knowmind ${VERSION} — Das Gedächtnis für Ihre KI

Befehle:
  knowmind verbinden [--ja] [--global] [--nur-anmelden] [--kein-browser] [--neu] [--api URL]
                       Alles in einem Schritt, auch für KI-Agenten: anmelden (Code im
                       Browser bestätigen), knowmind in die erkannten Programme eintragen,
                       init ausführen, Verbindung prüfen und einmal abrufen.
                       Der Zugangsschlüssel liegt danach nur in ~/.knowmind/config.json.
                       Ausgänge: 0 verbunden, 1 Fehler, 3 noch nicht erlaubt (erneut
                       aufrufen, er wartet weiter), 4 abgelehnt oder abgelaufen.
                       Anleitung für Agenten: https://knowmind.de/agent
  knowmind connect [--yes] [--global] [--login-only] [--no-browser] [--new] [--api URL]
                       Dasselbe mit englischen Schaltern und englischer Ausgabe.
                       --lang de|en oder KNOWMIND_LANG legen die Sprache bei beiden
                       Befehlen fest.
  knowmind login [--token kmt_TOKEN] [--api https://knowmind.de]
                       Anmelden. Ohne --token per Code im Browser.
  knowmind init [--client claude-code|gemini-cli|cursor|codex|auto] [--token kmt_TOKEN]
                [--api URL] [--project|--global] [--yes] [--dry-run] [--uninstall-hook]
                       Automatische Gedächtnis-Pflege im KI-Client einrichten
                       (Hooks/Regeln + Memory-First-Block). Idempotent.
                       Claude Code, Gemini CLI und Codex: Abruf vor jeder Eingabe; init fragt,
                       ob nur in diesem Projekt (Voreinstellung) oder in allen Projekten.
                       --global/--project legen es ohne Frage fest.
                       --uninstall-hook schaltet den Abruf wieder ab.
                       --token/--api legen die Config gleich mit an.
  knowmind config      Aktuelle Konfiguration anzeigen
  knowmind search "Frage" [-k 5] [--hops 2]
                       Hybrid-Recall gegen den Tenant-Korpus
  knowmind upload <file> [--title "..."]
                       Markdown-/Text-Datei indexieren (stdin: knowmind upload -)
  knowmind sync <dir>  [--ext .md,.txt] [--verbose] [--title-from-content] [--okf]
                       Ordner mit dem Korpus abgleichen. Idempotent über
                       Content-Hash, Manifest in <dir>/.knowmind-manifest.json.
                       Seiten im Open Knowledge Format (z. B. openwiki/) behalten
                       Herkunft, Prüfstand und Verfallsdatum; --okf behandelt
                       den Ordner als Bündel, auch ohne okf_version.
  knowmind stats       Memory- und Edge-Counter des Tenants
  knowmind health      Health-Check der Plattform
  knowmind status [--line]
                       Lebenszeichen des Gedächtnisses. Ohne Flag: Report.
                       --line: einzeilige Statusline (grüne HDD-LED, flackert
                       bei Aktivität, rot bei Ausfall) — für die Statusline
                       eines KI-Werkzeugs, z. B. Claude Code.
  knowmind mcp [--profil lokal]
                       Stdio-MCP-Server für lokale AI-Clients.
                       --profil lokal: nur Abrufen und Speichern (rund 600 statt
                       12.300 Token Werkzeugliste), für lokale Modelle in LM Studio,
                       Jan, AnythingLLM oder Ollama-Oberflächen.
  knowmind --version   Fassung ausgeben (auch -v)
  knowmind install <ide> [--project] [--print] [--dry-run] [--token T] [--api URL]
                       knowmind als MCP-Server in eine IDE eintragen
                       (cursor, vscode, windsurf, antigravity, zed, jetbrains, gemini,
                       codex, claude-code, claude-desktop, all). 'install list' zeigt alle.
                       Der Eintrag startet immer die neueste Fassung (npx -y knowmind@latest mcp).
                       Ohne --token nimmt er die gespeicherte Anmeldung (knowmind login), sonst
                       verweist er auf KNOWMIND_TOKEN; mit --token steht der Token
                       im Klartext in der Config-Datei.

ENV-Override:
  KNOWMIND_API_URL     z. B. https://knowmind.de
  KNOWMIND_TOKEN       Bearer-Token (überschreibt Config-File)
  KNOWMIND_MCP_PROFIL  lokal oder standard, wie --profil bei knowmind mcp
  KNOWMIND_LANG        de oder en, Sprache von verbinden und connect
`);
}

/**
 * Klarer Hinweis, wo man ein kostenloses Konto + Token bekommt. Wird gezeigt,
 * sobald (noch) kein gültiger Token vorliegt — der häufigste Stolperstein für
 * Erstnutzer. API/CLI sind im kostenlosen Tarif enthalten (bis 2.500 Memories).
 * apiUrl wird dynamisch bezogen (--api / KNOWMIND_API_URL / Default), nie geraten.
 */
function printRegisterHint(api, { kopf = "\nknowmind braucht ein kostenloses Konto + einen API-Token:", schritt3 } = {}) {
  const base = api || process.env.KNOWMIND_API_URL || "https://knowmind.de";
  console.log(
    `${kopf}\n` +
      `  1. Konto anlegen:  ${base}/signin?mode=register\n` +
      `  2. Token erzeugen: ${base}/dashboard/tokens  (Dashboard -> API-Tokens -> Token erstellen)\n` +
      (schritt3 ?? "  3. Einloggen:      knowmind login --token kmt_...") + "\n\n" +
      "API und CLI sind im kostenlosen Tarif enthalten (bis 2.500 Erinnerungen).\n",
  );
}

/** Ist ein Token konfiguriert (ENV oder Config-File)? */
function hasToken() {
  return Boolean(process.env.KNOWMIND_TOKEN || loadConfig().token);
}

const OHNE_TOKEN = "\nLetzter Schritt: knowmind braucht noch Ihren API-Token, sonst bleibt die Verbindung aus.";

/**
 * Geführter Abschluss nach `init`: Ohne Token bleiben die Hooks wirkungslos —
 * der häufigste Stolperstein. Bei vorhandenem Token: kurze Bestätigung.
 */
function finishOnboardingHint() {
  if (hasToken()) {
    console.log("\n✓ Token gefunden — knowmind ist startklar, sobald der Client neu lädt.");
    return;
  }
  console.log(OHNE_TOKEN);
  printRegisterHint(parseFlag("--api", null));
}

/** „Cursor“, „Cursor und Zed“, „Cursor, Zed und VS Code“. */
function aufzaehlen(namen) {
  return namen.length < 2 ? namen.join("") : `${namen.slice(0, -1).join(", ")} und ${namen.at(-1)}`;
}

/**
 * Abschluss nach `install` (seit 0.4.11). Der Hinweis auf den fehlenden Token
 * kommt nur, wenn wirklich keiner da ist: weder --token noch KNOWMIND_TOKEN noch
 * eine gespeicherte Anmeldung. Bis 0.4.10 kam er auch nach `--token` und las sich
 * wie ein Fehlschlag. Mit Token prüft install die Verbindung einmal mit einem
 * leichten Aufruf und nennt den nächsten Schritt in einem Satz.
 */
async function installAbschluss(bericht, flagToken, api, ideKey) {
  const token = flagToken || loadConfig().token;
  if (!token) {
    // Schritt 3 ist install mit --token: `login` allein ersetzt keinen Platzhalter
    // in der Datei, die install gerade geschrieben hat.
    printRegisterHint(api, { kopf: OHNE_TOKEN, schritt3: `  3. Eintragen:      knowmind install ${ideKey} --token kmt_...` });
    return;
  }
  const apiUrl = api || "https://knowmind.de";
  const host = apiUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const ergebnis = await verbindungPruefen({ apiUrl, token });
  // Seit 0.4.12: Mit --token steht der Token im Klartext in der Datei. Ein ruhiger
  // Satz nach der Erfolgszeile sagt, wo, und wie man ihn widerruft.
  const ablage = () => {
    if (!flagToken || !bericht.dateien.length) return;
    const dateien = [...new Set(bericht.dateien.map((d) => d.path))];
    const imProjekt = bericht.dateien.some((d) => d.projekt);
    console.log(
      `Der Token steht im Klartext in ${dateien.join(", ")}; widerrufen können Sie ihn unter ` +
        `${host} → Cockpit → Zugangsschlüssel (${apiUrl}/dashboard/tokens).` +
        (imProjekt ? " Die Datei liegt im Projekt; nehmen Sie sie in .gitignore auf." : ""),
    );
  };
  if (ergebnis.ok) {
    const programme = [...new Set(bericht.dateien.map((d) => d.label))];
    const anleitungen = [...new Set(bericht.anleitungen)];
    let schritt;
    if (programme.length) {
      schritt = `Starten Sie ${aufzaehlen(programme)} neu und stellen Sie dort eine Frage; knowmind steht dann als Werkzeug bereit.`;
      if (anleitungen.length) schritt += ` Für ${aufzaehlen(anleitungen)} gilt die Anleitung oben.`;
    } else if (!anleitungen.length) {
      schritt = "Der Token ist gültig.";
    } else {
      schritt = `Führen Sie die Anleitung oben aus und stellen Sie in ${aufzaehlen(anleitungen)} eine Frage; knowmind steht dann als Werkzeug bereit.`;
    }
    console.log(`\n✓ Verbunden mit ${host}. ${schritt}`);
    ablage();
    return;
  }
  if (ergebnis.art === "abgelehnt") {
    console.log(
      `\n✗ ${host} hat den Token abgelehnt. Die Eintragung ist gespeichert; erzeugen Sie unter ` +
        `${apiUrl}/dashboard/tokens einen neuen Token und rufen Sie den Befehl damit erneut auf.`,
    );
    process.exitCode = 1;
    return;
  }
  console.log(
    `\n! ${host} war nicht erreichbar (${ergebnis.meldung}). Die Eintragung ist gespeichert und verbindet, sobald der Dienst antwortet.`,
  );
  ablage();
}

async function runLogin() {
  const token = parseFlag("--token", null);
  const api = parseFlag("--api", null);
  if (!token) {
    // Seit 0.4.16: ohne --token per Code im Browser, kein Schlüssel zum Kopieren.
    const apiUrl = (api || process.env.KNOWMIND_API_URL || loadConfig().apiUrl).replace(/\/+$/, "");
    const a = await anmelden({ apiUrl, keinBrowser: args.includes("--kein-browser"), neu: args.includes("--neu") });
    if (a.art === "erlaubt") {
      console.log(`\n✓ Angemeldet. Der Zugang liegt in ${configPath()}.`);
      return;
    }
    if (a.art === "wartet") {
      console.log(`\nNoch nicht erlaubt. Rufen Sie denselben Befehl erneut auf; er wartet weiter auf den Code ${a.code}.`);
      process.exitCode = AUSGANG.wartet;
      return;
    }
    console.log(a.art === "abgelehnt" ? `\n✗ ${a.meldung}` : "\n✗ Die Anfrage ist abgelaufen. Rufen Sie den Befehl erneut auf.");
    process.exitCode = AUSGANG.abgelehnt;
    return;
  }
  if (!token.startsWith("kmt_")) {
    printRegisterHint(api);
    throw new Error("Token muss mit kmt_ beginnen.");
  }

  // Vor dem Speichern: Token gegen Server verifizieren. Sonst wäre jeder
  // Phantasie-String akzeptiert und alle späteren Aufrufe scheitern erst
  // beim ersten echten Call — das ist verwirrend.
  const apiUrl = api || process.env.KNOWMIND_API_URL || loadConfig().apiUrl;
  process.stdout.write("Token wird gegen Server verifiziert … ");
  const pruefung = await verbindungPruefen({ apiUrl, token });
  if (!pruefung.ok && pruefung.art === "netz") {
    process.stdout.write("FEHLER\n");
    throw new Error(`Server nicht erreichbar (${apiUrl}): ${pruefung.meldung}`);
  }
  if (!pruefung.ok) {
    process.stdout.write("ABGELEHNT\n");
    printRegisterHint(api);
    throw new Error(`Token ungültig: ${pruefung.meldung}`);
  }
  process.stdout.write("ok\n");
  const where = saveConfig({ token, ...(api ? { apiUrl: api } : {}) });
  console.log(`Token gespeichert in ${where}.`);
}

async function runSearch() {
  const query = args.slice(1).filter((a) => !a.startsWith("-")).join(" ");
  if (!query) throw new Error('Usage: knowmind search "Ihre Frage"');
  const k = Number(parseFlag("-k", parseFlag("--k", 5)));
  const hops = Number(parseFlag("--hops", 2));
  const result = await recall(query, { k, hops });
  if (!result?.hits?.length) {
    console.log("Keine Treffer.");
    return;
  }
  for (const [i, hit] of result.hits.entries()) {
    console.log(`\n${trefferKopf(hit, i)}`);
    console.log("  " + hit.content.slice(0, 280).replace(/\n/g, "\n  "));
  }
  console.log(`\n${result.hits.length} Treffer in ${result.latency_ms} ms.`);
}

async function runUpload() {
  const path = args[1];
  if (!path) throw new Error("Usage: knowmind upload <file>  (oder `-` für stdin)");
  let content;
  let title = parseFlag("--title", null);
  if (path === "-") {
    content = await readStdin();
    title = title ?? "stdin";
  } else {
    content = readFileSync(path, "utf-8");
    title = title ?? basename(path);
  }
  const data = await uploadDocument(title, content);
  if (data.unchanged || data.duplicate) {
    console.log(`Unverändert/Duplikat: Inhalt liegt bereits indexiert vor (Doc ${data.id ?? "?"}).`);
  } else {
    console.log(`Indexiert: ${data.chunksWritten} Chunks (Provider ${data.embeddingProvider}).`);
  }
}

async function runSync() {
  const dir = args[1];
  if (!dir) throw new Error("Usage: knowmind sync <directory>");
  const extFlag = parseFlag("--ext", null);
  const options = {
    extensions: extFlag ? extFlag.split(",").map((e) => (e.startsWith(".") ? e : `.${e}`)) : undefined,
    verbose: args.includes("--verbose"),
    titleFromContent: args.includes("--title-from-content"),
    okf: args.includes("--okf"),
  };
  const result = await syncDirectory(dir, options);
  if (result.failed > 0) process.exitCode = 3;
}


async function runStats() {
  console.log(JSON.stringify(await stats(), null, 2));
}

async function runHealth() {
  console.log(JSON.stringify(await health(), null, 2));
}

async function runConfig() {
  const c = loadConfig();
  console.log(`Config-Datei: ${configPath()}`);
  console.log(`API-URL: ${c.apiUrl}`);
  console.log(`Token:   ${c.token ? c.token.slice(0, 12) + "…" : "(keiner)"}`);
}

async function runStatus() {
  // --probe: interner Hintergrund-Refresh der Status-Caches (nicht blockierend
  // für die Statusline). --line: einzeilige, gefärbte Ausgabe für die Statusline
  // eines KI-Werkzeugs. Ohne Flag: menschenlesbarer Mehrzeilen-Report.
  if (args.includes("--probe")) {
    await probe();
    return;
  }
  if (args.includes("--line")) {
    // Claude Code reicht der Statusline ein JSON per stdin (u. a. session_id).
    // Non-blocking mit kurzem Timeout lesen — bei manuellem Aufruf ohne stdin
    // darf nichts hängen. session_id ergibt den Sitzungs-Recall-Zähler.
    let sessionId = "";
    try {
      const raw = await Promise.race([
        readStdin(),
        new Promise((r) => setTimeout(() => r(""), 80)),
      ]);
      if (raw && raw.trim().startsWith("{")) {
        const d = JSON.parse(raw);
        sessionId = d.session_id || d.sessionId || "";
      }
    } catch {
      /* kein/kaputtes stdin — ohne Session weiter */
    }
    process.stdout.write(renderLine(sessionId));
    return;
  }
  console.log(await renderFull());
}

/**
 * Umfang des Abrufs vor jeder Eingabe (Claude Code, Gemini CLI): nur dieses Projekt oder alle Projekte.
 * --global bzw. --project entscheiden; sonst fragt init im Dialog. Ohne Dialog (kein Terminal, CI, --yes) gilt
 * nur dieses Projekt: Für alle Projekte heißt, jede Eingabe aus jedem Projekt geht an knowmind.
 */
async function abrufUmfang(namen) {
  if (args.includes("--global")) return true;
  if (args.includes("--project") || args.includes("--projekt")) return false;
  if (args.includes("--yes") || args.includes("-y") || !process.stdin.isTTY || !process.stdout.isTTY) return false;
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const antwort = (await rl.question(
      `Abruf vor jeder Eingabe in ${namen.join(" und ")}: [1] nur dieses Projekt (empfohlen)  [2] alle Projekte — Auswahl [1]: `,
    )).trim();
    return antwort === "2";
  } finally {
    rl.close();
  }
}

async function runInitCmd() {
  const client = parseFlag("--client", "auto");
  const dryRun = args.includes("--dry-run");
  if (args.includes("--uninstall-hook")) {
    console.log(runUninstallHook({ dryRun }));
    return;
  }
  // Konsistenz zu `install`: --token/--api direkt verarbeiten und in der Config
  // ablegen, damit die erzeugten Hooks (sie lesen Token/URL aus ~/.knowmind/
  // config.json bzw. ENV) sofort funktionieren statt still ins Leere zu laufen.
  const token = parseFlag("--token", null);
  const api = parseFlag("--api", null);
  if ((token || api) && !dryRun) {
    if (token && !token.startsWith("kmt_")) throw new Error("Token muss mit kmt_ beginnen.");
    const where = saveConfig({ ...(token ? { token } : {}), ...(api ? { apiUrl: api } : {}) });
    if (token) console.log(`Token gespeichert in ${where}.`);
  }
  const ziele = client === "auto" ? detectClients(process.cwd(), homedir()) : [client === "gemini" ? "gemini-cli" : client];
  const mitAbruf = [["claude-code", "Claude Code"], ["gemini-cli", "Gemini CLI"], ["codex", "Codex"]]
    .filter(([schluessel]) => ziele.includes(schluessel)).map(([, name]) => name);
  const global = mitAbruf.length ? await abrufUmfang(mitAbruf) : false;
  console.log(await runInit({ client, dryRun, global }));
  if (!dryRun) finishOnboardingHint();
}

async function runInstallCmd() {
  const ideKey = args[1] && !args[1].startsWith("-") ? args[1] : null;
  const literalToken = parseFlag("--token", null);
  const apiUrl = parseFlag("--api", null);
  // Vor dem Schreiben: Ein Wert, der kein Token ist (etwa das nächste Flag,
  // weil der Wert fehlte), landet sonst in jeder Konfiguration.
  if (literalToken && !literalToken.startsWith("kmt_")) throw new Error("Token muss mit kmt_ beginnen.");
  const bericht = runInstall({
    ideKey,
    project: args.includes("--project"),
    dryRun: args.includes("--dry-run"),
    printOnly: args.includes("--print"),
    apiUrl,
    literalToken,
    // Ohne --token mit gespeicherter Anmeldung: Der Eintrag trägt keinen
    // Platzhalter, der Server liest den Token selbst. Nur dann stimmt das
    // „Verbunden“ aus installAbschluss auch für den eingetragenen Client.
    tokenVorhanden: Boolean(loadConfig().token),
  });
  // Nach echter Eintragung (nicht bei list/--print/--dry-run) Verbindung und nächsten Schritt nennen.
  if (ideKey && ideKey !== "list" && !args.includes("--print") && !args.includes("--dry-run")) {
    await installAbschluss(bericht, literalToken, apiUrl, ideKey);
  }
}

// Wichtig: `process.exit(N)` reißt offene Sockets/fetch-Verbindungen mit
// rein und triggert auf Windows/Node 22 die libuv-Assertion
// `!(handle->flags & UV_HANDLE_CLOSING)`. Stattdessen `exitCode` setzen
// und sauber zurückkehren — Node beendet sich von selbst, sobald keine
// offenen Handles mehr da sind.
try {
  switch (cmd) {
    case "verbinden":
    case "connect": {
      // Seit 0.4.21: `connect` spricht Englisch, `verbinden` Deutsch; --lang und
      // KNOWMIND_LANG legen die Sprache fest. Englische und deutsche Schalter
      // gelten bei beiden Befehlen. --yes, --ja und -y ändern nichts, der Befehl
      // fragt nie nach.
      const sprache = spracheWaehlen(cmd, parseFlag("--lang", null));
      const schalter = (...namen) => namen.some((n) => args.includes(n));
      try {
        const warten = Number(parseFlag("--wait", parseFlag("--warten", NaN)));
        process.exitCode = await runVerbinden({
          sprache,
          apiUrl: parseFlag("--api", null),
          global: schalter("--global"),
          nurAnmelden: schalter("--login-only", "--nur-anmelden"),
          keinBrowser: schalter("--no-browser", "--kein-browser"),
          neu: schalter("--new", "--neu"),
          ...(Number.isFinite(warten) && warten > 0 ? { wartenS: warten } : {}),
        });
      } catch (e) {
        console.error(`\n✗ ${e instanceof VerbindenFehler ? e.message : `${texte(sprache).fehler}: ${e.message}`}`);
        process.exitCode = AUSGANG.fehler;
      }
      break;
    }
    case "login":
      await runLogin();
      break;
    case "config":
      await runConfig();
      break;
    case "search":
      await runSearch();
      break;
    case "upload":
      await runUpload();
      break;
    case "sync":
      await runSync();
      break;
    case "stats":
      await runStats();
      break;
    case "health":
      await runHealth();
      break;
    case "status":
      await runStatus();
      break;
    case "mcp": {
      const wahl = profilWaehlen(args.slice(1));
      if (wahl.warnung) process.stderr.write(`${wahl.warnung}\n`);
      await runStdioServer({ profil: wahl.profil });
      break;
    }
    case "install":
      await runInstallCmd();
      break;
    case "init":
      await runInitCmd();
      break;
    case "--version":
    case "-v":
    case "-V":
    case "version":
      console.log(VERSION);
      break;
    case "--help":
    case "-h":
    case "help":
    case undefined:
      help();
      break;
    default:
      console.error(`Unbekannter Befehl: ${cmd}`);
      help();
      process.exitCode = 1;
  }
} catch (e) {
  console.error(`Fehler: ${e.message}`);
  process.exitCode = 2;
}
