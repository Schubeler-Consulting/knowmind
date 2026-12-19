/**
 * `knowmind verbinden` (seit 0.4.16), wie ein Agent ihn aufruft.
 *
 * Jeder Lauf hat ein eigenes Heimverzeichnis, spricht mit einem nachgebauten
 * Server auf 127.0.0.1 und findet statt des echten `claude` ein Ersatzskript,
 * das seine Argumente mitschreibt. So berührt kein Lauf eine echte
 * Konfiguration.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir, platform } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserOeffnen, terminalStart, spracheWaehlen } from "./verbinden.js";
import { vibeEintragSetzen } from "./konfig-text.js";

const CLI = fileURLToPath(new URL("../bin/knowmind.js", import.meta.url));
const SCHLUESSEL = "kmt_pruefschluessel_0123456789";
const GERAETECODE = "geraetecode-geheim-abcdef";

/** Ersatz für `claude`: schreibt jeden Aufruf nach claude-aufrufe.txt. */
function claudeErsatz(ort) {
  const bin = join(ort, "bin");
  mkdirSync(bin, { recursive: true });
  const protokoll = join(ort, "claude-aufrufe.txt");
  if (platform() === "win32") {
    writeFileSync(join(bin, "claude.cmd"), `@echo off\r\necho %*>>"${protokoll}"\r\nexit /b 0\r\n`);
  } else {
    const pfad = join(bin, "claude");
    writeFileSync(pfad, `#!/bin/sh\necho "$@" >> "${protokoll}"\nexit 0\n`);
    chmodSync(pfad, 0o755);
  }
  return { bin, protokoll };
}

function laufen(args, { heim, env = {} } = {}) {
  const ort = heim ?? mkdtempSync(join(tmpdir(), "knowmind-verbinden-"));
  const { bin } = claudeErsatz(ort);
  const umgebung = {
    ...process.env,
    HOME: ort,
    USERPROFILE: ort,
    APPDATA: join(ort, "AppData", "Roaming"),
    LOCALAPPDATA: join(ort, "AppData", "Local"),
    XDG_CONFIG_HOME: join(ort, ".config"),
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    ...env,
  };
  for (const k of ["KNOWMIND_TOKEN", "KNOWMIND_API_URL", "KNOWMIND_LANG", "VIBE_HOME", "CLAUDE_CONFIG_DIR", "BROWSER"]) {
    if (!(k in env)) delete umgebung[k];
  }
  return new Promise((resolve) => {
    const kind = spawn(process.execPath, [CLI, ...args], { env: umgebung, cwd: ort, windowsHide: true });
    let stdout = "";
    let stderr = "";
    kind.stdout.on("data", (d) => (stdout += d));
    kind.stderr.on("data", (d) => (stderr += d));
    kind.on("close", (code) => resolve({ code, stdout, stderr, heim: ort }));
  });
}

/**
 * Nachgebauter Server. `entscheidung` sagt, was die Abholung nach `nachAbfragen`
 * wartenden Antworten liefert: "erlaubt", "abgelehnt", "abgelaufen" oder "nie".
 */
async function server({ entscheidung = "erlaubt", nachAbfragen = 1 } = {}) {
  const zustand = { starts: 0, abfragen: 0, entscheidung, nachAbfragen, anfragen: [] };
  const s = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      zustand.anfragen.push({ url: req.url, headers: req.headers, body });
      const json = (status, daten) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(daten));
      };
      const basis = `http://127.0.0.1:${s.address().port}`;
      if (req.url === "/api/verbinden/geraet") {
        zustand.starts += 1;
        return json(200, {
          device_code: GERAETECODE,
          user_code: "BCDF-GHJK",
          verification_uri: `${basis}/verbinden/geraet`,
          verification_uri_complete: `${basis}/verbinden/geraet?code=BCDF-GHJK`,
          expires_in: 600,
          interval: 1,
        });
      }
      if (req.url === "/api/verbinden/geraet/token") {
        assert.equal(JSON.parse(body).device_code, GERAETECODE);
        zustand.abfragen += 1;
        if (zustand.entscheidung === "nie" || zustand.abfragen <= zustand.nachAbfragen) {
          return json(400, { error: "authorization_pending", error_description: "Noch nicht erlaubt." });
        }
        if (zustand.entscheidung === "abgelehnt") return json(400, { error: "access_denied", error_description: "Die Anfrage wurde abgelehnt." });
        if (zustand.entscheidung === "abgelaufen") return json(400, { error: "expired_token", error_description: "abgelaufen" });
        return json(200, { access_token: SCHLUESSEL, token_type: "Bearer", scope: "read write", arbeitsbereich: "Prüfbereich" });
      }
      if (req.url === "/api/mcp/v1") {
        if (req.headers.authorization !== `Bearer ${SCHLUESSEL}`) {
          return json(401, { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Invalid or expired token" } });
        }
        const name = JSON.parse(body).params?.name;
        const text = name === "knowmind_recall_memories"
          ? JSON.stringify({ hits: [{ content: "knowmind ist verbunden", score: 1 }], latency_ms: 3 })
          : name === "knowmind_get_stats" ? JSON.stringify({ memories: 3 }) : JSON.stringify({ status: "ok" });
        return json(200, { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text }] } });
      }
      json(404, { error: "not_found" });
    });
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${s.address().port}`, zustand, schliessen: () => s.close() };
}

test("verbinden: ein Lauf meldet an, trägt ein, prüft und ruft ab, ohne den Schlüssel zu zeigen", async () => {
  const s = await server();
  try {
    const heim = mkdtempSync(join(tmpdir(), "knowmind-verbinden-"));
    // Eingerichtete Programme: Cursor (Ordner da) und Mistral Vibe (config.toml da).
    mkdirSync(join(heim, ".cursor"), { recursive: true });
    mkdirSync(join(heim, ".vibe"), { recursive: true });
    writeFileSync(join(heim, ".vibe", "config.toml"), 'active_model = "devstral"\n');
    const r = await laufen(["verbinden", "--ja", "--kein-browser", "--api", s.url], { heim });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /Code: {2}BCDF-GHJK/);
    assert.match(r.stdout, /✓ Angemeldet im Arbeitsbereich „Prüfbereich“/);
    assert.match(r.stdout, /✓ Claude Code: eingetragen/);
    assert.match(r.stdout, /✓ Mistral Vibe: eingetragen/);
    assert.match(r.stdout, /✓ Verbunden mit 127\.0\.0\.1:\d+\. Probeabruf: funktioniert, Treffer gefunden\./);
    assert.match(r.stdout, /Starten Sie Claude Code, Mistral Vibe und Cursor neu/);
    assert.equal(s.zustand.starts, 1);

    // Der Schlüssel steht nur in ~/.knowmind/config.json.
    const ausgabe = r.stdout + r.stderr;
    assert.ok(!ausgabe.includes(SCHLUESSEL), "Schlüssel in der Ausgabe");
    assert.ok(!ausgabe.includes(GERAETECODE), "Gerätecode in der Ausgabe");
    assert.equal(JSON.parse(readFileSync(join(heim, ".knowmind", "config.json"), "utf-8")).token, SCHLUESSEL);
    assert.ok(!existsSync(join(heim, ".knowmind", "verbinden.json")), "Zustand nach Abholung entfernt");
    const cursor = readFileSync(join(heim, ".cursor", "mcp.json"), "utf-8");
    assert.ok(!cursor.includes("kmt_") && !cursor.includes("KNOWMIND_TOKEN"), cursor);
    const vibe = readFileSync(join(heim, ".vibe", "config.toml"), "utf-8");
    assert.match(vibe, /\[\[mcp_servers\]\]\nname = "knowmind"/);
    assert.ok(!vibe.includes("kmt_"));
    assert.match(vibe, /active_model = "devstral"/);

    // Claude Code über `claude mcp add`, ohne Schlüssel im Befehl.
    const aufrufe = readFileSync(join(heim, "claude-aufrufe.txt"), "utf-8");
    assert.match(aufrufe, /mcp add --scope user --transport stdio knowmind -- (cmd \/c )?npx -y knowmind@latest mcp/);
    assert.ok(!aufrufe.includes("kmt_") && !aufrufe.includes("KNOWMIND_TOKEN"));
  } finally {
    s.schliessen();
  }
});

test("verbinden: ohne Freigabe Ausgang 3, der nächste Aufruf wartet auf dieselbe Anfrage", async () => {
  const s = await server({ entscheidung: "nie" });
  try {
    const erst = await laufen(["verbinden", "--ja", "--kein-browser", "--nur-anmelden", "--warten", "2", "--api", s.url]);
    assert.equal(erst.code, 3, erst.stdout + erst.stderr);
    assert.match(erst.stdout, /Noch nicht erlaubt\. Rufen Sie denselben Befehl erneut auf; er wartet weiter auf den Code BCDF-GHJK\./);
    assert.ok(existsSync(join(erst.heim, ".knowmind", "verbinden.json")));

    s.zustand.entscheidung = "erlaubt";
    s.zustand.nachAbfragen = 0;
    const dann = await laufen(["verbinden", "--ja", "--kein-browser", "--nur-anmelden", "--api", s.url], { heim: erst.heim });
    assert.equal(dann.code, 0, dann.stdout + dann.stderr);
    assert.match(dann.stdout, /Die Anmeldung von eben wartet noch auf Ihre Freigabe\./);
    assert.equal(s.zustand.starts, 1, "kein zweiter Code");
    assert.doesNotMatch(dann.stdout, /Eintragen:/);
  } finally {
    s.schliessen();
  }
});

for (const [entscheidung, text] of [["abgelehnt", /✗ Die Anfrage wurde abgelehnt\./], ["abgelaufen", /✗ Die Anfrage ist abgelaufen/]]) {
  test(`verbinden: ${entscheidung} ergibt Ausgang 4 und räumt die Anfrage weg`, async () => {
    const s = await server({ entscheidung, nachAbfragen: 0 });
    try {
      const r = await laufen(["verbinden", "--ja", "--kein-browser", "--api", s.url]);
      assert.equal(r.code, 4, r.stdout + r.stderr);
      assert.match(r.stdout, text);
      assert.ok(!existsSync(join(r.heim, ".knowmind", "verbinden.json")));
      assert.ok(!existsSync(join(r.heim, ".knowmind", "config.json")));
    } finally {
      s.schliessen();
    }
  });
}

test("verbinden: ein gültiger Zugang wird weiterverwendet, kein neuer Code", async () => {
  const s = await server();
  try {
    const heim = mkdtempSync(join(tmpdir(), "knowmind-verbinden-"));
    mkdirSync(join(heim, ".knowmind"), { recursive: true });
    writeFileSync(join(heim, ".knowmind", "config.json"), JSON.stringify({ token: SCHLUESSEL }));
    const r = await laufen(["verbinden", "--ja", "--nur-anmelden", "--api", s.url], { heim });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /✓ Bereits angemeldet/);
    assert.equal(s.zustand.starts, 0);
  } finally {
    s.schliessen();
  }
});

test("verbinden: ein Platzhalter in KNOWMIND_TOKEN verdeckt den Zugang aus der Datei nicht", async () => {
  const s = await server();
  try {
    const heim = mkdtempSync(join(tmpdir(), "knowmind-verbinden-"));
    mkdirSync(join(heim, ".knowmind"), { recursive: true });
    writeFileSync(join(heim, ".knowmind", "config.json"), JSON.stringify({ token: SCHLUESSEL }));
    const r = await laufen(["verbinden", "--ja", "--nur-anmelden", "--api", s.url], { heim, env: { KNOWMIND_TOKEN: "${KNOWMIND_TOKEN}" } });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /✓ Bereits angemeldet/);
  } finally {
    s.schliessen();
  }
});

test("verbinden: Server ohne Geräteanmeldung ergibt Ausgang 1 mit Hinweis auf login", async () => {
  const s = await server();
  s.schliessen();
  const r = await laufen(["verbinden", "--ja", "--kein-browser", "--api", s.url]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /nicht erreichbar/);
});

// ── connect: englische Ausgabe und englische Schalter (seit 0.4.21) ─────────

/** Deutsche Wendungen aus verbinden.js, die in der englischen Ausgabe nicht vorkommen dürfen. */
const DEUTSCH = /knowmind verbinden|Anmeldung bei|Angemeldet|Bereits angemeldet|Eintragen:|eingetragen in|Verbunden mit|Probeabruf|Starten Sie|Widerrufen|Noch nicht erlaubt|abgelehnt|abgelaufen|Fehler:|nicht erreichbar/;

/** Ausgabe ohne den Block von `knowmind init`, der deutsch bleibt. */
function ohneInit(text) {
  return text.replace(/knowmind init [\s\S]*?(?=\n✓ Connected to )/, "");
}

test("connect: ein Lauf auf Englisch meldet an, trägt ein, prüft und ruft ab", async () => {
  const s = await server();
  try {
    const heim = mkdtempSync(join(tmpdir(), "knowmind-verbinden-"));
    mkdirSync(join(heim, ".cursor"), { recursive: true });
    mkdirSync(join(heim, ".vibe"), { recursive: true });
    writeFileSync(join(heim, ".vibe", "config.toml"), 'active_model = "devstral"\n');
    const r = await laufen(["connect", "--yes", "--no-browser", "--api", s.url], { heim });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^knowmind connect \d+\.\d+\.\d+/);
    assert.match(r.stdout, /Sign-in to 127\.0\.0\.1:\d+/);
    assert.match(r.stdout, /Code: {2}BCDF-GHJK/);
    assert.match(r.stdout, /Open the link, check that it shows the same code, then click "Allow"\./);
    assert.match(r.stdout, /✓ Signed in to workspace "Prüfbereich"\. The access key is stored in ~\/\.knowmind\/config\.json\./);
    assert.match(r.stdout, /Adding knowmind:/);
    assert.match(r.stdout, /✓ Claude Code: added \(all projects\)/);
    assert.match(r.stdout, /✓ Mistral Vibe: added/);
    assert.match(r.stdout, /✓ Cursor: knowmind added to /);
    assert.match(r.stdout, /✓ Connected to 127\.0\.0\.1:\d+\. Test recall: works, found a hit\./);
    assert.match(r.stdout, /Restart Claude Code, Mistral Vibe and Cursor; knowmind is then available there as a tool\./);
    assert.match(r.stdout, /You can revoke the access at any time at http:\/\/127\.0\.0\.1:\d+\/dashboard\/tokens\./);
    assert.doesNotMatch(ohneInit(r.stdout) + r.stderr, DEUTSCH);
    assert.ok(!(r.stdout + r.stderr).includes(SCHLUESSEL), "Schlüssel in der Ausgabe");
    assert.equal(JSON.parse(readFileSync(join(heim, ".knowmind", "config.json"), "utf-8")).token, SCHLUESSEL);
  } finally {
    s.schliessen();
  }
});

test("connect: --login-only, --wait und --no-browser; Ausgang 3 sagt „not allowed yet“", async () => {
  const s = await server({ entscheidung: "nie" });
  try {
    const erst = await laufen(["connect", "--yes", "--no-browser", "--login-only", "--wait", "2", "--api", s.url]);
    assert.equal(erst.code, 3, erst.stdout + erst.stderr);
    assert.match(erst.stdout, /Access is not allowed yet\. Run the same command again; it keeps waiting for code BCDF-GHJK\./);
    assert.doesNotMatch(erst.stdout, DEUTSCH);

    s.zustand.entscheidung = "erlaubt";
    s.zustand.nachAbfragen = 0;
    const dann = await laufen(["connect", "--yes", "--no-browser", "--login-only", "--api", s.url], { heim: erst.heim });
    assert.equal(dann.code, 0, dann.stdout + dann.stderr);
    assert.match(dann.stdout, /The sign-in from before is still waiting for your approval\./);
    assert.match(dann.stdout, /✓ Connected to /);
    assert.equal(s.zustand.starts, 1, "kein zweiter Code");
    assert.doesNotMatch(dann.stdout, /Adding knowmind:/);
    assert.doesNotMatch(dann.stdout, DEUTSCH);
  } finally {
    s.schliessen();
  }
});

for (const [entscheidung, text] of [["abgelehnt", /✗ The request was denied\./], ["abgelaufen", /✗ The request has expired\. Run the command again to get a new code\./]]) {
  test(`connect: ${entscheidung} ergibt Ausgang 4 mit englischem Text`, async () => {
    const s = await server({ entscheidung, nachAbfragen: 0 });
    try {
      const r = await laufen(["connect", "--yes", "--no-browser", "--api", s.url]);
      assert.equal(r.code, 4, r.stdout + r.stderr);
      assert.match(r.stdout, text);
      assert.doesNotMatch(r.stdout, DEUTSCH);
    } finally {
      s.schliessen();
    }
  });
}

test("connect: --new holt trotz gültigem Zugang einen neuen Code", async () => {
  const s = await server({ nachAbfragen: 0 });
  try {
    const heim = mkdtempSync(join(tmpdir(), "knowmind-verbinden-"));
    mkdirSync(join(heim, ".knowmind"), { recursive: true });
    writeFileSync(join(heim, ".knowmind", "config.json"), JSON.stringify({ token: SCHLUESSEL }));
    const r = await laufen(["connect", "--yes", "--login-only", "--new", "--no-browser", "--api", s.url], { heim });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.equal(s.zustand.starts, 1);
    assert.match(r.stdout, /Sign-in to /);
    assert.doesNotMatch(r.stdout, /Already signed in/);
  } finally {
    s.schliessen();
  }
});

test("connect: nicht erreichbarer Server ergibt Ausgang 1 auf Englisch", async () => {
  const s = await server();
  s.schliessen();
  const r = await laufen(["connect", "--yes", "--no-browser", "--api", s.url]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /✗ 127\.0\.0\.1:\d+ is not reachable \(/);
  assert.doesNotMatch(r.stderr, DEUTSCH);
});

test("Sprache: --lang und KNOWMIND_LANG gehen dem Befehlswort vor", async () => {
  const s = await server();
  try {
    const heim = mkdtempSync(join(tmpdir(), "knowmind-verbinden-"));
    mkdirSync(join(heim, ".knowmind"), { recursive: true });
    writeFileSync(join(heim, ".knowmind", "config.json"), JSON.stringify({ token: SCHLUESSEL }));
    const en = await laufen(["verbinden", "--ja", "--nur-anmelden", "--lang", "en", "--api", s.url], { heim });
    assert.equal(en.code, 0, en.stdout + en.stderr);
    assert.match(en.stdout, /✓ Already signed in to /);
    const de = await laufen(["connect", "--yes", "--login-only", "--api", s.url], { heim, env: { KNOWMIND_LANG: "de" } });
    assert.equal(de.code, 0, de.stdout + de.stderr);
    assert.match(de.stdout, /✓ Bereits angemeldet bei /);
    assert.match(de.stdout, /✓ Verbunden mit /);
  } finally {
    s.schliessen();
  }
});

test("spracheWaehlen: --lang vor KNOWMIND_LANG vor Befehlswort", () => {
  assert.equal(spracheWaehlen("connect", null, undefined), "en");
  assert.equal(spracheWaehlen("verbinden", null, undefined), "de");
  assert.equal(spracheWaehlen("connect", null, "de_DE.UTF-8"), "de");
  assert.equal(spracheWaehlen("verbinden", null, "en-US"), "en");
  assert.equal(spracheWaehlen("verbinden", "en", "de"), "en");
  assert.equal(spracheWaehlen("connect", "DE", "en"), "de");
  assert.equal(spracheWaehlen("connect", "fr", "xx"), "en");
  assert.equal(spracheWaehlen("verbinden", "", ""), "de");
});

test("browserOeffnen öffnet nur Adressen des eigenen Servers ohne Shell-Zeichen", () => {
  const gestartet = [];
  const starte = (...a) => {
    gestartet.push(a);
    return { on() {}, unref() {} };
  };
  const api = "https://knowmind.de";
  delete process.env.BROWSER;
  assert.equal(browserOeffnen("https://knowmind.de/verbinden/geraet?code=BCDF-GHJK", api, { plattform: "linux", starte }), true);
  assert.deepEqual(gestartet[0][0], "xdg-open");
  assert.equal(browserOeffnen("https://boese.example/verbinden", api, { plattform: "linux", starte }), false);
  assert.equal(browserOeffnen("https://knowmind.de/x\"&calc", api, { plattform: "linux", starte }), false);
  assert.equal(browserOeffnen("https://knowmind.de/a b", api, { plattform: "win32", starte }), false);
  assert.equal(gestartet.length, 1);
});

test("terminalStart: unter Windows über cmd /c, sonst npx direkt", () => {
  assert.deepEqual(terminalStart("win32"), { command: "cmd", args: ["/c", "npx", "-y", "knowmind@latest", "mcp"] });
  assert.deepEqual(terminalStart("linux"), { command: "npx", args: ["-y", "knowmind@latest", "mcp"] });
});

test("vibeEintragSetzen ersetzt nur den eigenen Block", () => {
  const alt = '[[mcp_servers]]\nname = "andere"\ntransport = "stdio"\ncommand = "x"\n\n[[mcp_servers]]\nname = "knowmind"\ntransport = "stdio"\ncommand = "alt"\n';
  const neu = vibeEintragSetzen(alt, terminalStart("linux"));
  assert.match(neu, /name = "andere"/);
  assert.doesNotMatch(neu, /command = "alt"/);
  assert.equal((neu.match(/name = "knowmind"/g) ?? []).length, 1);
  assert.equal(vibeEintragSetzen(neu, terminalStart("linux")), neu);
});
