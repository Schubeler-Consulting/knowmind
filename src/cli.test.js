/**
 * Die Kommandozeile als Ganzes, wie ein frischer Kunde sie aufruft (seit 0.4.11):
 *
 *  - `knowmind --version` und `-v` geben die Fassung aus. Bis 0.4.10 hieß es
 *    „Unbekannter Befehl: --version“.
 *  - `knowmind install <ziel> --token …`, der Weg der Willkommensseite, meldet
 *    keinen fehlenden Token mehr, prüft die Verbindung einmal und nennt den
 *    nächsten Schritt. Der Hinweis auf den fehlenden Token kommt nur ohne Token.
 *
 * Jeder Lauf hat ein eigenes Heimverzeichnis und spricht mit einem nachgebauten
 * Server auf 127.0.0.1. Gestartet wird asynchron: Ein spawnSync hielte die
 * Ereignisschleife an, und der nachgebaute Server könnte nicht antworten.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../bin/knowmind.js", import.meta.url));
const FASSUNG = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf-8")).version;

function laufen(args, { heim, env = {} } = {}) {
  const ort = heim ?? mkdtempSync(join(tmpdir(), "knowmind-cli-"));
  const umgebung = {
    ...process.env,
    HOME: ort,
    USERPROFILE: ort,
    APPDATA: join(ort, "AppData", "Roaming"),
    LOCALAPPDATA: join(ort, "AppData", "Local"),
    XDG_CONFIG_HOME: join(ort, ".config"),
    ...env,
  };
  delete umgebung.KNOWMIND_TOKEN;
  delete umgebung.KNOWMIND_API_URL;
  if (env.KNOWMIND_TOKEN) umgebung.KNOWMIND_TOKEN = env.KNOWMIND_TOKEN;
  return new Promise((resolve) => {
    const kind = spawn(process.execPath, [CLI, ...args], { env: umgebung, cwd: ort, windowsHide: true });
    let stdout = "";
    let stderr = "";
    kind.stdout.on("data", (d) => (stdout += d));
    kind.stderr.on("data", (d) => (stderr += d));
    kind.on("close", (code) => resolve({ code, stdout, stderr, heim: ort }));
  });
}

/** Nachgebauter knowmind-Server: antwortet auf knowmind_get_health mit `status`. */
async function server(status) {
  const anfragen = [];
  const s = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      anfragen.push({ url: req.url, headers: req.headers, body });
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(status === 200
        ? JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "{\"status\":\"ok\"}" }] } })
        : JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Invalid or expired token" } }));
    });
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${s.address().port}`, anfragen, schliessen: () => s.close() };
}

for (const flag of ["--version", "-v"]) {
  test(`knowmind ${flag} gibt die Fassung aus`, async () => {
    const r = await laufen([flag]);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout.trim(), FASSUNG);
    assert.equal(r.stderr, "");
  });
}

test("install mit --token: kein Fehlalarm, Verbindung geprüft, nächster Schritt in einem Satz", async () => {
  const s = await server(200);
  try {
    const r = await laufen(["install", "cursor", "--token", "kmt_pruefung", "--api", s.url]);
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /LETZTER SCHRITT|Letzter Schritt|wirkungslos|KLARTEXT|WARNUNG/);
    assert.match(r.stdout, /✓ Verbunden mit 127\.0\.0\.1:\d+\. Starten Sie Cursor neu und stellen Sie dort eine Frage/);
    // Seit 0.4.12: direkt danach ein ruhiger Satz, wo der Token steht und wo man ihn widerruft.
    const zeilen = r.stdout.trim().split("\n");
    assert.match(zeilen.at(-2), /✓ Verbunden/);
    assert.match(zeilen.at(-1), /^Der Token steht im Klartext in .*[\\/]\.cursor[\\/]mcp\.json; widerrufen können Sie ihn unter 127\.0\.0\.1:\d+ → Cockpit → Zugangsschlüssel \(http:\/\/127\.0\.0\.1:\d+\/dashboard\/tokens\)\.$/);
    assert.doesNotMatch(r.stdout, /gitignore/);
    assert.equal(r.stderr, "");
    // Genau ein leichter Aufruf mit dem übergebenen Token.
    assert.equal(s.anfragen.length, 1);
    assert.equal(s.anfragen[0].headers.authorization, "Bearer kmt_pruefung");
    assert.match(s.anfragen[0].body, /knowmind_get_health/);
    const eintrag = JSON.parse(readFileSync(join(r.heim, ".cursor", "mcp.json"), "utf-8")).mcpServers.knowmind;
    assert.equal(eintrag.env.KNOWMIND_TOKEN, "kmt_pruefung");
  } finally {
    s.schliessen();
  }
});

test("install mit abgelehntem Token: klare Meldung, Rückgabe 1, Eintragung bleibt", async () => {
  const s = await server(401);
  try {
    const r = await laufen(["install", "cursor", "--token", "kmt_ungueltig", "--api", s.url]);
    assert.equal(r.code, 1);
    assert.match(r.stdout, /hat den Token abgelehnt/);
    assert.match(r.stdout, /\/dashboard\/tokens/);
    assert.doesNotMatch(r.stdout, /Verbunden/);
    assert.ok(existsSync(join(r.heim, ".cursor", "mcp.json")));
  } finally {
    s.schliessen();
  }
});

test("install ohne Server: Eintragung gespeichert, kein Abbruch", async () => {
  const s = await server(200);
  const url = s.url;
  s.schliessen();
  const r = await laufen(["install", "cursor", "--token", "kmt_pruefung", "--api", url]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /war nicht erreichbar/);
  assert.match(r.stdout, /Eintragung ist gespeichert/);
});

test("install ohne jeden Token: Hinweis auf den fehlenden Token mit dem Weg dorthin", async () => {
  const r = await laufen(["install", "cursor"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Letzter Schritt: knowmind braucht noch Ihren API-Token/);
  assert.match(r.stdout, /signin\?mode=register/);
  assert.match(r.stdout, /3\. Eintragen: +knowmind install cursor --token kmt_\.\.\./);
  // Der Weg zum Token steht genau einmal da.
  assert.equal(r.stdout.match(/signin\?mode=register/g).length, 1);
});

test("install ohne --token, aber mit KNOWMIND_TOKEN in der Umgebung: kein Hinweis auf fehlenden Token", async () => {
  const s = await server(200);
  try {
    const r = await laufen(["install", "cursor", "--api", s.url], { env: { KNOWMIND_TOKEN: "kmt_aus_der_umgebung" } });
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /Letzter Schritt|signin\?mode=register/);
    assert.match(r.stdout, /✓ Verbunden/);
    assert.equal(s.anfragen[0].headers.authorization, "Bearer kmt_aus_der_umgebung");
  } finally {
    s.schliessen();
  }
});

// Seit 0.4.17 (Kundenreise Nr. 42): `install gemini` ohne --token schrieb einen
// Platzhalter, obwohl ein Token gespeichert war, und meldete trotzdem „Verbunden“.
test("install gemini ohne --token mit gespeicherter Anmeldung: kein Platzhalter, Verbunden mit dem gespeicherten Token", async () => {
  const s = await server(200);
  try {
    const heim = mkdtempSync(join(tmpdir(), "knowmind-cli-"));
    mkdirSync(join(heim, ".knowmind"), { recursive: true });
    writeFileSync(join(heim, ".knowmind", "config.json"), JSON.stringify({ token: "kmt_gespeichert" }));
    const r = await laufen(["install", "gemini", "--api", s.url], { heim });
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /Platzhalter|Letzter Schritt/);
    assert.match(r.stdout, /✓ Verbunden mit 127\.0\.0\.1:\d+\. Starten Sie Gemini CLI neu/);
    assert.doesNotMatch(r.stdout, /Klartext/);
    assert.equal(s.anfragen[0].headers.authorization, "Bearer kmt_gespeichert");
    const eintrag = JSON.parse(readFileSync(join(heim, ".gemini", "settings.json"), "utf-8")).mcpServers.knowmind;
    assert.equal(eintrag.env.KNOWMIND_TOKEN, undefined, "Platzhalter oder Token im Eintrag");
    assert.equal(eintrag.env.KNOWMIND_API_URL, s.url);
  } finally {
    s.schliessen();
  }
});

test("install vscode ohne --token mit gespeicherter Anmeldung: kein Eingabefeld für den Token", async () => {
  const s = await server(200);
  try {
    const heim = mkdtempSync(join(tmpdir(), "knowmind-cli-"));
    mkdirSync(join(heim, ".knowmind"), { recursive: true });
    writeFileSync(join(heim, ".knowmind", "config.json"), JSON.stringify({ token: "kmt_gespeichert" }));
    const r = await laufen(["install", "vscode", "--project", "--api", s.url], { heim });
    assert.equal(r.code, 0, r.stderr);
    const text = readFileSync(join(heim, ".vscode", "mcp.json"), "utf-8");
    assert.doesNotMatch(text, /input:knowmind-token|promptString/);
    assert.match(r.stdout, /✓ Verbunden/);
  } finally {
    s.schliessen();
  }
});

test("install gemini ohne jeden Token: Platzhalter mit Hinweis, kein „Verbunden“", async () => {
  const r = await laufen(["install", "gemini"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Platzhalter gesetzt/);
  assert.match(r.stdout, /Letzter Schritt: knowmind braucht noch Ihren API-Token/);
  assert.doesNotMatch(r.stdout, /Verbunden/);
});

test("install --project mit --token: ein ruhiger Satz zu .gitignore und Widerruf", async () => {
  const s = await server(200);
  try {
    const r = await laufen(["install", "cursor", "--project", "--token", "kmt_pruefung", "--api", s.url]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /Der Token steht im Klartext in .*mcp\.json; widerrufen können Sie ihn unter .*→ Cockpit → Zugangsschlüssel/);
    assert.match(r.stdout, /Die Datei liegt im Projekt; nehmen Sie sie in \.gitignore auf\./);
    assert.doesNotMatch(r.stdout + r.stderr, /KLARTEXT|WARNUNG/);
  } finally {
    s.schliessen();
  }
});

test("install mit einem Wert, der kein Token ist: Abbruch vor dem Schreiben", async () => {
  const r = await laufen(["install", "cursor", "--token", "--project"]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /Token muss mit kmt_ beginnen/);
  assert.ok(!existsSync(join(r.heim, ".cursor", "mcp.json")));
});

test("install --help: --token schreibt Klartext, der Eintrag startet knowmind@latest", async () => {
  const r = await laufen(["install", "--help"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Mit --token steht der Token\s+im Klartext in der Config-Datei/);
  assert.match(r.stdout, /npx -y knowmind@latest mcp/);
  const hilfe = await laufen(["--help"]);
  assert.match(hilfe.stdout, /mit --token steht der Token\s+im Klartext/);
  assert.match(hilfe.stdout, /npx -y knowmind@latest mcp/);
});

test("ein bestehender Eintrag ohne Fassung wird beim nächsten install auf knowmind@latest umgestellt", async () => {
  const heim = mkdtempSync(join(tmpdir(), "knowmind-cli-"));
  const datei = join(heim, ".cursor", "mcp.json");
  mkdirSync(join(heim, ".cursor"), { recursive: true });
  writeFileSync(datei, JSON.stringify({
    mcpServers: {
      anderer: { command: "anderer-server", args: [] },
      knowmind: { command: "npx", args: ["-y", "knowmind", "mcp", "--eigenes"], env: { KNOWMIND_TOKEN: "kmt_alt", KNOWMIND_API_URL: "https://knowmind.de" } },
    },
  }, null, 2));
  const r = await laufen(["install", "cursor"], { heim, env: { KNOWMIND_TOKEN: "kmt_aus_der_umgebung" } });
  assert.match(r.stdout, /aktualisiert/);
  const neu = JSON.parse(readFileSync(datei, "utf-8")).mcpServers;
  assert.deepEqual(neu.knowmind.args.slice(-3), ["knowmind@latest", "mcp", "--eigenes"]);
  assert.ok(!neu.knowmind.args.includes("knowmind"), "alte Angabe ohne Fassung steht noch da");
  assert.equal(neu.knowmind.env.KNOWMIND_TOKEN, "kmt_alt");
  assert.deepEqual(neu.anderer, { command: "anderer-server", args: [] });
});
