/**
 * `knowmind verbinden` (seit 0.4.16): ein Befehl, den ein KI-Agent selbst
 * ausführen kann.
 *
 * Anlass: Jörgi, 10.12.2026, 23:44 Uhr: „Kannst du sicherstellen, dass die
 * Anmeldung und das Verbinden von knowmind einfach einfacher geht? Das
 * vielleicht der Agent des Kunden das einfach übernimmt?“ Der Kunde sagt
 * seinem Agenten einen Satz, der Agent liest knowmind.de/agent und führt
 * `npx -y knowmind@latest verbinden --ja` aus. Der Mensch klickt einmal im
 * Browser auf „Erlauben“.
 *
 * Ablauf:
 *   1. Anmelden über einen Gerätecode (RFC 8628) gegen /api/verbinden/geraet.
 *      Der Zugangsschlüssel landet nur in ~/.knowmind/config.json; er erscheint
 *      weder in der Ausgabe noch in einem Befehl oder einer Client-Datei.
 *   2. knowmind in die erkannten Programme eintragen, ohne Schlüssel im Eintrag
 *      (der MCP-Server liest ihn aus der Datei).
 *   3. `knowmind init` für die Pflege des Gedächtnisses.
 *   4. Verbindung prüfen und einmal abrufen.
 *
 * Agenten haben oft ein Zeitlimit von zwei Minuten je Befehl. Deshalb wartet
 * ein Lauf höchstens 90 Sekunden auf das „Erlauben“ und endet dann mit
 * Ausgang 3. Der nächste Aufruf setzt dieselbe Anfrage fort
 * (~/.knowmind/verbinden.json), ohne einen neuen Code zu holen.
 *
 * Ausgänge: 0 verbunden, 1 Fehler, 3 noch nicht erlaubt, 4 abgelehnt oder
 * abgelaufen. So steht es auch in der Anleitung unter knowmind.de/agent.
 *
 * Sprache (seit 0.4.21): `connect` spricht Englisch, `verbinden` Deutsch;
 * `--lang de|en` oder KNOWMIND_LANG legen sie fest. Anlass: Jörgi, 19.12.2026:
 * „Der npx Befehl hat mit "verbinden" deutsche Elemente. Es sollte in de und en
 * funktionieren.“ Die Ausgabe von `knowmind init` mitten im Lauf bleibt deutsch.
 */
import { existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { homedir, hostname, platform } from "node:os";
import { dirname, join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { loadConfig, saveConfig, konfigOrdner, envToken, VERSION } from "./config.js";
import { verbindungPruefen, recall, HERKUNFT_CLI } from "./client.js";
import { IDES, runInstall, schreibenMitSicherung, NPX, NPX_ARGS } from "./install.js";
import { vibeEintragSetzen } from "./konfig-text.js";
import { runInit } from "./init.js";

export const AUSGANG = { verbunden: 0, fehler: 1, wartet: 3, abgelehnt: 4 };
const DEFAULT_API = "https://knowmind.de";
const WARTEN_S = 90;

class VerbindenFehler extends Error {}

// ── Sprache ────────────────────────────────────────────────────────────────

/**
 * Sprache eines Laufs: `--lang` vor KNOWMIND_LANG vor dem Befehlswort
 * (`connect` Englisch, sonst Deutsch). Angenommen werden de und en, auch mit
 * Region wie en-US oder de_DE.UTF-8; alles andere zählt nicht.
 */
export function spracheWaehlen(befehl, lang = null, umgebung = process.env.KNOWMIND_LANG) {
  for (const wert of [lang, umgebung]) {
    const treffer = /^(de|en)(?:[-_.].*)?$/i.exec(String(wert ?? "").trim());
    if (treffer) return treffer[1].toLowerCase();
  }
  return befehl === "connect" ? "en" : "de";
}

const TEXTE = {
  de: {
    kopf: (v) => `knowmind verbinden ${v}`,
    nichtErreichbar: (host, grund) => `${host} ist nicht erreichbar (${grund}).`,
    keineAntwort: "keine Antwort",
    netzfehler: "Netzfehler",
    ohneGeraetecode: (host) => `${host} kennt die Anmeldung per Code noch nicht. Melden Sie sich mit \`knowmind login\` an.`,
    startFehler: (status) => `Die Anmeldung ließ sich nicht starten (HTTP ${status}).`,
    abgelehnt: "Die Anfrage wurde abgelehnt.",
    abholFehler: (m) => `Die Freigabe ließ sich nicht abholen: ${m}.`,
    fortgesetzt: "Die Anmeldung von eben wartet noch auf Ihre Freigabe.",
    anmeldungBei: (host) => `Anmeldung bei ${host}`,
    browserOffen: "Der Browser ist offen. Prüfen Sie, ob dort derselbe Code steht, und klicken Sie auf „Erlauben“.",
    linkOeffnen: "Öffnen Sie den Link, prüfen Sie, ob dort derselbe Code steht, und klicken Sie auf „Erlauben“.",
    warte: "Warte auf die Freigabe …",
    bereits: (host) => `✓ Bereits angemeldet bei ${host}.`,
    envUngueltig: "KNOWMIND_TOKEN ist gesetzt, aber ungültig. Entfernen Sie die Variable und rufen Sie den Befehl erneut auf.",
    wartet: (code) => `Noch nicht erlaubt. Rufen Sie denselben Befehl erneut auf; er wartet weiter auf den Code ${code}.`,
    abgelaufen: "Die Anfrage ist abgelaufen. Rufen Sie den Befehl erneut auf, dann gibt es einen neuen Code.",
    angemeldet: (bereich) => `✓ Angemeldet${bereich ? ` im Arbeitsbereich „${bereich}“` : ""}. Der Zugang liegt in ~/.knowmind/config.json.`,
    eintragen: "Eintragen:",
    claudeNeu: "✓ Claude Code: eingetragen (alle Projekte)",
    claudeErsetzt: "✓ Claude Code: Eintrag ersetzt (alle Projekte)",
    claudeFehler: (m) => `! Claude Code: nicht eingetragen (${m})`,
    unbekannt: "unbekannt",
    vibe: (schon, pfad) => `✓ Mistral Vibe: ${schon ? "schon eingetragen" : "eingetragen"} (${pfad})`,
    sicherung: (pfad) => `    Sicherung: ${pfad}`,
    keinProgramm: "  Kein Programm erkannt. `knowmind install list` zeigt, welche sich eintragen lassen.",
    zugangAbgelehnt: (host, m) => `${host} lehnt den Zugang ab (${m}). Rufen Sie den Befehl mit --neu auf.`,
    probeTreffer: "Probeabruf: funktioniert, Treffer gefunden.",
    probeLeer: "Probeabruf: funktioniert, das Gedächtnis ist noch leer.",
    probeFehler: (m) => `Der Probeabruf ist gescheitert (${m}).`,
    verbunden: (host, probe) => `✓ Verbunden mit ${host}. ${probe}`,
    und: "und",
    neuStarten: (liste) => `Starten Sie ${liste} neu; danach steht knowmind dort als Werkzeug bereit.`,
    widerrufen: (apiUrl) => `Widerrufen können Sie den Zugang jederzeit unter ${apiUrl}/dashboard/tokens.`,
    fehler: "Fehler",
  },
  en: {
    kopf: (v) => `knowmind connect ${v}`,
    nichtErreichbar: (host, grund) => `${host} is not reachable (${grund}).`,
    keineAntwort: "no response",
    netzfehler: "network error",
    ohneGeraetecode: (host) => `${host} does not support sign-in by code yet. Sign in with \`knowmind login\`.`,
    startFehler: (status) => `Sign-in could not be started (HTTP ${status}).`,
    abgelehnt: "The request was denied.",
    abholFehler: (m) => `Could not retrieve the approval: ${m}.`,
    fortgesetzt: "The sign-in from before is still waiting for your approval.",
    anmeldungBei: (host) => `Sign-in to ${host}`,
    browserOffen: "The browser is open. Check that it shows the same code, then click \"Allow\".",
    linkOeffnen: "Open the link, check that it shows the same code, then click \"Allow\".",
    warte: "Waiting for approval …",
    bereits: (host) => `✓ Already signed in to ${host}.`,
    envUngueltig: "KNOWMIND_TOKEN is set but not valid. Remove the variable and run the command again.",
    wartet: (code) => `Access is not allowed yet. Run the same command again; it keeps waiting for code ${code}.`,
    abgelaufen: "The request has expired. Run the command again to get a new code.",
    angemeldet: (bereich) => `✓ Signed in${bereich ? ` to workspace "${bereich}"` : ""}. The access key is stored in ~/.knowmind/config.json.`,
    eintragen: "Adding knowmind:",
    claudeNeu: "✓ Claude Code: added (all projects)",
    claudeErsetzt: "✓ Claude Code: entry replaced (all projects)",
    claudeFehler: (m) => `! Claude Code: not added (${m})`,
    unbekannt: "unknown",
    vibe: (schon, pfad) => `✓ Mistral Vibe: ${schon ? "already added" : "added"} (${pfad})`,
    sicherung: (pfad) => `    Backup: ${pfad}`,
    keinProgramm: "  No tool found. `knowmind install list` shows which tools are supported.",
    zugangAbgelehnt: (host, m) => `${host} rejects the access (${m}). Run the command again with --new.`,
    probeTreffer: "Test recall: works, found a hit.",
    probeLeer: "Test recall: works, the memory is still empty.",
    probeFehler: (m) => `The test recall failed (${m}).`,
    verbunden: (host, probe) => `✓ Connected to ${host}. ${probe}`,
    und: "and",
    neuStarten: (liste) => `Restart ${liste}; knowmind is then available there as a tool.`,
    widerrufen: (apiUrl) => `You can revoke the access at any time at ${apiUrl}/dashboard/tokens.`,
    fehler: "Error",
  },
};

/** Texte einer Sprache; unbekannte Sprachen fallen auf Deutsch zurück. */
export function texte(sprache = "de") {
  return TEXTE[sprache] ?? TEXTE.de;
}

/**
 * Der Server begründet eine Ablehnung auf Deutsch. Für die englische Ausgabe
 * die bekannten Sätze übersetzen; ein unbekannter Satz fällt auf den eigenen
 * englischen Text zurück, damit keine deutsche Zeile durchrutscht.
 */
const SERVER_EN = {
  "Die Anfrage wurde abgelehnt.": "The request was denied.",
  "Das Konto ist in diesem Arbeitsbereich nicht mehr aktiv.": "The account is no longer active in this workspace.",
  "Der Tarif dieses Arbeitsbereichs enthält keine Zugangsschlüssel.": "The plan of this workspace does not include access keys.",
  "Die Rolle erlaubt keinen Zugang.": "The role does not allow access.",
  "Zu viele offene Anfragen. Bitte in einigen Minuten erneut versuchen.": "Too many open requests. Try again in a few minutes.",
};

/** verbindungPruefen (client.js) nennt zwei Netzgründe auf Deutsch. */
function netzGrund(t, meldung) {
  if (meldung === "keine Antwort") return t.keineAntwort;
  if (meldung === "Netzfehler") return t.netzfehler;
  return meldung;
}

function serverText(t, beschreibung, ersatz) {
  if (!beschreibung) return ersatz;
  if (t === TEXTE.de) return beschreibung;
  return SERVER_EN[beschreibung] ?? ersatz;
}

// ── Zustand einer laufenden Anmeldung ──────────────────────────────────────

function zustandPfad() {
  return join(konfigOrdner(), "verbinden.json");
}

function zustandLesen(apiUrl, jetzt) {
  const pfad = zustandPfad();
  if (!existsSync(pfad)) return null;
  try {
    const z = JSON.parse(readFileSync(pfad, "utf-8"));
    if (z.apiUrl !== apiUrl || !z.device_code || !(z.ablaufAm > jetzt + 5000)) {
      zustandLoeschen();
      return null;
    }
    return z;
  } catch {
    zustandLoeschen();
    return null;
  }
}

function zustandSchreiben(z) {
  writeFileSync(zustandPfad(), JSON.stringify(z, null, 2), { mode: 0o600 });
}

function zustandLoeschen() {
  // Der Gerätecode ist nach Ablehnung, Ablauf oder Abholung wertlos; die Datei
  // hält keine Daten des Nutzers.
  try {
    unlinkSync(zustandPfad());
  } catch {
    /* schon weg */
  }
}

// ── Gespräch mit dem Server ────────────────────────────────────────────────

async function postJson(fetchFn, url, body, t) {
  let r;
  try {
    r = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...HERKUNFT_CLI },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    const grund = e?.name === "TimeoutError" ? t.keineAntwort : (e?.cause?.code || e?.message || t.netzfehler);
    throw new VerbindenFehler(t.nichtErreichbar(new URL(url).host, grund));
  }
  const data = await r.json().catch(() => ({}));
  return { status: r.status, ok: r.ok, data };
}

async function anfrageStarten(fetchFn, apiUrl, jetzt, t) {
  const { ok, status, data } = await postJson(fetchFn, `${apiUrl}/api/verbinden/geraet`, {
    geraet: hostname(),
    programm: `knowmind-CLI ${VERSION}`,
  }, t);
  if (!ok || !data.device_code || !data.user_code) {
    if (status === 404) {
      throw new VerbindenFehler(t.ohneGeraetecode(new URL(apiUrl).host));
    }
    throw new VerbindenFehler(serverText(t, data.error_description, t.startFehler(status)));
  }
  return {
    apiUrl,
    device_code: data.device_code,
    user_code: data.user_code,
    verification_uri: data.verification_uri,
    verification_uri_complete: data.verification_uri_complete || data.verification_uri,
    interval: Math.max(1, Number(data.interval) || 5),
    ablaufAm: jetzt + (Number(data.expires_in) || 600) * 1000,
  };
}

async function abholen(fetchFn, apiUrl, deviceCode, t) {
  const { ok, status, data } = await postJson(fetchFn, `${apiUrl}/api/verbinden/geraet/token`, { device_code: deviceCode }, t);
  if (ok && typeof data.access_token === "string" && data.access_token.startsWith("kmt_")) {
    return { art: "erlaubt", token: data.access_token, arbeitsbereich: data.arbeitsbereich || null };
  }
  switch (data.error) {
    case "authorization_pending":
      return { art: "wartet" };
    case "slow_down":
      return { art: "langsamer" };
    case "access_denied":
      return { art: "abgelehnt", meldung: serverText(t, data.error_description, t.abgelehnt) };
    case "expired_token":
      return { art: "abgelaufen" };
    default:
      return { art: "fehler", meldung: serverText(t, data.error_description, data.error ? `HTTP ${status}, ${data.error}` : `HTTP ${status}`) };
  }
}

// ── Browser ────────────────────────────────────────────────────────────────

/**
 * Öffnet die Bestätigungsseite. Nur eine Adresse auf dem Server, mit dem die
 * CLI spricht, und nur ohne Zeichen, die eine Shell deuten könnte.
 * BROWSER (wie bei git und Python) überschreibt das Programm.
 */
export function browserOeffnen(url, apiUrl, { plattform = platform(), starte = spawn } = {}) {
  let ziel;
  try {
    ziel = new URL(url);
  } catch {
    return false;
  }
  if (ziel.origin !== new URL(apiUrl).origin || !/^https?:\/\/[A-Za-z0-9._~:/?#@!*+,=%-]+$/.test(url)) return false;
  try {
    const optionen = { detached: true, stdio: "ignore", windowsHide: true };
    let kind;
    if (process.env.BROWSER) kind = starte(`${process.env.BROWSER} "${url}"`, { ...optionen, shell: true });
    else if (plattform === "win32") kind = starte("rundll32", ["url.dll,FileProtocolHandler", url], optionen);
    else if (plattform === "darwin") kind = starte("open", [url], optionen);
    else kind = starte("xdg-open", [url], optionen);
    kind.on?.("error", () => {});
    kind.unref?.();
    return true;
  } catch {
    return false;
  }
}

// ── Anmeldung ──────────────────────────────────────────────────────────────

/**
 * Meldet über den Gerätecode an. Rückgabe { art: "erlaubt" | "wartet" |
 * "abgelehnt" | "abgelaufen" }; bei „erlaubt“ liegt der Schlüssel schon in
 * der Datei. `sprache` ("de" oder "en") wählt die Texte, Vorgabe Deutsch.
 */
export async function anmelden({ apiUrl, keinBrowser = false, neu = false, wartenS = WARTEN_S, fetchFn = fetch, schlafen, jetztFn = Date.now, oeffnen = browserOeffnen, log = console.log, sprache = "de" } = {}) {
  const t = texte(sprache);
  const pause = schlafen ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  if (neu) zustandLoeschen();
  let z = zustandLesen(apiUrl, jetztFn());
  const fortgesetzt = Boolean(z);
  if (!z) {
    z = await anfrageStarten(fetchFn, apiUrl, jetztFn(), t);
    zustandSchreiben(z);
  }

  const host = new URL(apiUrl).host;
  const geoeffnet = !fortgesetzt && !keinBrowser && oeffnen(z.verification_uri_complete, apiUrl);
  log("");
  log(fortgesetzt ? t.fortgesetzt : t.anmeldungBei(host));
  log(`  Code:  ${z.user_code}`);
  log(`  Link:  ${z.verification_uri_complete}`);
  log(geoeffnet ? t.browserOffen : t.linkOeffnen);
  log(t.warte);

  const ende = Math.min(jetztFn() + wartenS * 1000, z.ablaufAm);
  let abstand = z.interval;
  while (jetztFn() < ende) {
    await pause(abstand * 1000);
    const antwort = await abholen(fetchFn, apiUrl, z.device_code, t);
    if (antwort.art === "wartet") continue;
    if (antwort.art === "langsamer") {
      abstand += 5;
      continue;
    }
    if (antwort.art === "erlaubt") {
      zustandLoeschen();
      saveConfig({ token: antwort.token, ...(apiUrl !== DEFAULT_API ? { apiUrl } : {}) });
      return { art: "erlaubt", arbeitsbereich: antwort.arbeitsbereich };
    }
    if (antwort.art === "abgelehnt" || antwort.art === "abgelaufen") {
      zustandLoeschen();
      return antwort;
    }
    throw new VerbindenFehler(t.abholFehler(antwort.meldung));
  }
  if (jetztFn() >= z.ablaufAm) {
    zustandLoeschen();
    return { art: "abgelaufen" };
  }
  return { art: "wartet", code: z.user_code };
}

// ── Eintragen ──────────────────────────────────────────────────────────────

/**
 * Startbefehl für Programme, die aus einem Terminal kommen (Claude Code, Mistral
 * Vibe). Unter Windows über `cmd /c`, weil npx dort eine .cmd-Datei ist, die
 * ein Programm ohne Shell nicht startet.
 */
export function terminalStart(plattform = platform()) {
  return plattform === "win32"
    ? { command: "cmd", args: ["/c", NPX, ...NPX_ARGS] }
    : { command: NPX, args: [...NPX_ARGS] };
}

function quote(arg) {
  return /[\s"&|<>^]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg;
}

function claudeAusfuehren(args, ausfuehren) {
  // Unter Windows ist `claude` oft eine .cmd-Datei (npm), deshalb über die Shell.
  const win = platform() === "win32";
  const r = win
    ? ausfuehren([ "claude", ...args ].map(quote).join(" "), [], { shell: true, encoding: "utf-8", windowsHide: true, timeout: 60000 })
    : ausfuehren("claude", args, { encoding: "utf-8", timeout: 60000 });
  return { ok: r.status === 0, text: `${r.stdout ?? ""}${r.stderr ?? ""}`, fehlt: Boolean(r.error) || r.status === 127 || /not recognized|nicht erkannt|not found/i.test(`${r.stderr ?? ""}`) };
}

/**
 * Claude Code: über `claude mcp add --scope user`. Ein vorhandener Eintrag
 * namens knowmind wird ersetzt, weil ein alter Schlüssel darin den neuen aus
 * der Datei verdecken würde.
 */
export function claudeCodeEintragen({ ausfuehren = spawnSync, plattform = platform() } = {}) {
  const version = claudeAusfuehren(["--version"], ausfuehren);
  if (!version.ok) return { ergebnis: "fehlt" };
  const start = terminalStart(plattform);
  const hinzu = ["mcp", "add", "--scope", "user", "--transport", "stdio", "knowmind", "--", start.command, ...start.args];
  let r = claudeAusfuehren(hinzu, ausfuehren);
  let ersetzt = false;
  if (!r.ok && /already exists|existiert bereits/i.test(r.text)) {
    claudeAusfuehren(["mcp", "remove", "knowmind", "--scope", "user"], ausfuehren);
    r = claudeAusfuehren(hinzu, ausfuehren);
    ersetzt = true;
  }
  if (!r.ok) return { ergebnis: "fehler", meldung: r.text.trim().split("\n").slice(-1)[0] || "" };
  return { ergebnis: ersetzt ? "ersetzt" : "neu" };
}

/** Mistral Vibe: [[mcp_servers]] in $VIBE_HOME/config.toml (Standard ~/.vibe). */
export function vibeEintragen({ heim = homedir(), plattform = platform() } = {}) {
  const ordner = process.env.VIBE_HOME || join(heim, ".vibe");
  const pfad = join(ordner, "config.toml");
  if (!existsSync(pfad)) return { ergebnis: "fehlt" };
  const alt = readFileSync(pfad, "utf-8");
  const neuText = vibeEintragSetzen(alt, terminalStart(plattform));
  return { ...schreibenMitSicherung(pfad, alt, neuText), pfad };
}

/**
 * Dateibasierte Programme, die auf diesem Rechner eingerichtet sind: Der Ordner
 * ihrer Konfiguration existiert schon. Neu angelegt wird kein Programmordner.
 */
export function erkannteProgramme() {
  const merkmal = {
    cursor: () => IDES.cursor.globalPath(),
    vscode: () => IDES.vscode.globalPath(),
    windsurf: () => IDES.windsurf.globalPath(),
    antigravity: () => IDES.antigravity.globalPath(),
    zed: () => IDES.zed.globalPath(),
    "claude-desktop": () => IDES["claude-desktop"].globalPath(),
    codex: () => IDES.codex.globalPath(),
  };
  const gefunden = Object.entries(merkmal)
    .filter(([, pfad]) => existsSync(dirname(pfad())))
    .map(([key]) => key);
  // Gemini CLI: nur mit settings.json; den Ordner ~/.gemini legen auch andere an.
  if (existsSync(IDES.gemini.globalPath())) gefunden.push("gemini");
  return gefunden;
}

// ── Hauptbefehl ────────────────────────────────────────────────────────────

/**
 * opts.sprache ("de" oder "en") wählt die Texte, Vorgabe Deutsch. bin/knowmind.js
 * setzt sie über spracheWaehlen.
 */
export async function runVerbinden(opts = {}) {
  const log = opts.log ?? console.log;
  const sprache = opts.sprache ?? "de";
  const t = texte(sprache);
  const cfg = loadConfig();
  const apiUrl = (opts.apiUrl || process.env.KNOWMIND_API_URL || cfg.apiUrl || DEFAULT_API).replace(/\/+$/, "");
  const host = new URL(apiUrl).host;
  // Alles in diesem Lauf (Probeabruf, init) spricht mit demselben Server.
  process.env.KNOWMIND_API_URL = apiUrl;
  log(t.kopf(VERSION));

  // 1. Zugang: vorhandenen prüfen, sonst per Code anmelden.
  let angemeldet = false;
  if (!opts.neu && cfg.token) {
    const p = await verbindungPruefen({ apiUrl, token: cfg.token });
    if (p.ok) {
      angemeldet = true;
      // Mit --api: Der MCP-Server soll später denselben Server nehmen.
      if (opts.apiUrl && cfg.apiUrl !== apiUrl) saveConfig({ apiUrl });
      log(t.bereits(host));
    } else if (p.art === "netz") {
      throw new VerbindenFehler(t.nichtErreichbar(host, netzGrund(t, p.meldung)));
    }
  }
  if (!angemeldet) {
    if (envToken()) {
      throw new VerbindenFehler(t.envUngueltig);
    }
    const a = await anmelden({ apiUrl, keinBrowser: opts.keinBrowser, neu: opts.neu, wartenS: opts.wartenS, fetchFn: opts.fetchFn, schlafen: opts.schlafen, oeffnen: opts.oeffnen, log, sprache });
    if (a.art === "wartet") {
      log(`\n${t.wartet(a.code)}`);
      return AUSGANG.wartet;
    }
    if (a.art === "abgelehnt") {
      log(`\n✗ ${a.meldung}`);
      return AUSGANG.abgelehnt;
    }
    if (a.art === "abgelaufen") {
      log(`\n✗ ${t.abgelaufen}`);
      return AUSGANG.abgelehnt;
    }
    log(`\n${t.angemeldet(a.arbeitsbereich)}`);
  }

  // 2. Eintragen.
  const eingetragen = [];
  if (!opts.nurAnmelden) {
    log(`\n${t.eintragen}`);
    const cc = claudeCodeEintragen({ ausfuehren: opts.ausfuehren });
    if (cc.ergebnis === "neu" || cc.ergebnis === "ersetzt") {
      log(cc.ergebnis === "neu" ? t.claudeNeu : t.claudeErsetzt);
      eingetragen.push("Claude Code");
    } else if (cc.ergebnis === "fehler") {
      log(t.claudeFehler(cc.meldung || t.unbekannt));
    }
    const vibe = vibeEintragen();
    if (vibe.ergebnis !== "fehlt") {
      log(t.vibe(vibe.ergebnis === "unverändert", vibe.pfad));
      if (vibe.sicherung) log(t.sicherung(vibe.sicherung));
      eingetragen.push("Mistral Vibe");
    }
    for (const key of erkannteProgramme()) {
      const bericht = runInstall({ ideKey: key, ohneToken: true, apiUrl: apiUrl !== DEFAULT_API ? apiUrl : null, sprache });
      for (const d of bericht.dateien) if (!eingetragen.includes(d.label)) eingetragen.push(d.label);
    }
    if (!eingetragen.length) {
      log(t.keinProgramm);
    }

    // 3. Pflege des Gedächtnisses (Hooks und Regeln), wie `knowmind init`.
    // Dessen Ausgabe bleibt deutsch, auch bei `connect`.
    log("");
    try {
      log(await runInit({ client: "auto", global: Boolean(opts.global) }));
    } catch (e) {
      log(`! knowmind init: ${e.message}`);
    }
  }

  // 4. Prüfen und einmal abrufen.
  const { token } = loadConfig();
  const p = await verbindungPruefen({ apiUrl, token });
  if (!p.ok) {
    throw new VerbindenFehler(
      p.art === "abgelehnt"
        ? t.zugangAbgelehnt(host, p.meldung)
        : t.nichtErreichbar(host, netzGrund(t, p.meldung)),
    );
  }
  let probe;
  try {
    const r = await recall("knowmind", { k: 1, hops: 1 });
    probe = r?.hits?.length ? t.probeTreffer : t.probeLeer;
  } catch (e) {
    throw new VerbindenFehler(t.probeFehler(e.message));
  }

  log(`\n${t.verbunden(host, probe)}`);
  if (eingetragen.length) {
    log(t.neuStarten(eingetragen.length === 1 ? eingetragen[0] : `${eingetragen.slice(0, -1).join(", ")} ${t.und} ${eingetragen.at(-1)}`));
  }
  log(t.widerrufen(apiUrl));
  return AUSGANG.verbunden;
}

export { VerbindenFehler };
