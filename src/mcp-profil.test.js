/**
 * Profil „lokal“ des Stdio-Servers (seit 0.4.14).
 *
 * Anlass: LM Studio mit einem lokalen Modell bekam über `knowmind mcp` die
 * Standardliste mit rund 12.300 Token Werkzeugbeschreibung. Mit Systemprompt
 * waren es fast 25.000 Token Startprompt, bei 4.096 Token Kontext antwortete
 * das Modell leer. `--profil lokal` (oder KNOWMIND_MCP_PROFIL=lokal) spricht
 * mit /api/mcp/v1/lokal, das nur Abrufen und Speichern führt.
 *
 * Jeder Lauf hat ein eigenes Heimverzeichnis und spricht mit einem
 * nachgebauten Server auf 127.0.0.1, der sich jede Anfrage merkt.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PROFILE, mcpPfad, profilWaehlen } from "./mcp-stdio.js";

const CLI = fileURLToPath(new URL("../bin/knowmind.js", import.meta.url));

const LOKAL = [
  { name: "knowmind_recall_memories", description: "Abrufen", inputSchema: { type: "object" } },
  { name: "knowmind_store_memory", description: "Speichern", inputSchema: { type: "object" } },
];
const STANDARD = [...LOKAL, { name: "knowmind_get_stats", description: "Zahlen", inputSchema: { type: "object" } }];

/** Nachgebauter Server: Werkzeugliste je Pfad, Abruf mit einem Treffer. */
async function server() {
  const anfragen = [];
  const s = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const rpc = body ? JSON.parse(body) : null;
      anfragen.push({ methode: req.method, url: req.url, rpc });
      const tools = req.url === PROFILE.lokal ? LOKAL : STANDARD;
      let antwort;
      if (req.method === "GET") antwort = { name: "knowmind", version: "test", protocolVersion: "2025-06-18", tools };
      else if (rpc.method === "initialize")
        antwort = { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18", serverInfo: { name: "knowmind", version: "test" }, capabilities: { tools: {} }, instructions: req.url } };
      else if (rpc.method === "tools/list") antwort = { jsonrpc: "2.0", id: 1, result: { tools } };
      else antwort = { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "{\"status\":\"ok\",\"hits\":[{\"chunk_id\":\"c1\"}]}" }] } };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(antwort));
    });
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${s.address().port}`, anfragen, schliessen: () => s.close() };
}

/** Startet `knowmind mcp …`, schreibt die Anfragen auf stdin und liest die Antworten. */
function mcp(args, { api, token, env = {} }, anfragen) {
  const heim = mkdtempSync(join(tmpdir(), "knowmind-profil-"));
  const umgebung = { ...process.env, HOME: heim, USERPROFILE: heim, KNOWMIND_API_URL: api, ...env };
  delete umgebung.KNOWMIND_TOKEN;
  delete umgebung.KNOWMIND_MCP_PROFIL;
  if (token) umgebung.KNOWMIND_TOKEN = token;
  if (env.KNOWMIND_MCP_PROFIL) umgebung.KNOWMIND_MCP_PROFIL = env.KNOWMIND_MCP_PROFIL;
  return new Promise((resolve) => {
    const kind = spawn(process.execPath, [CLI, "mcp", ...args], { env: umgebung, cwd: heim, windowsHide: true });
    let stdout = "";
    let stderr = "";
    kind.stdout.on("data", (d) => (stdout += d));
    kind.stderr.on("data", (d) => (stderr += d));
    kind.on("close", (code) => {
      const antworten = stdout.split("\n").filter(Boolean).map((z) => JSON.parse(z));
      resolve({ code, antworten, stderr });
    });
    kind.stdin.end(anfragen.map((a, i) => JSON.stringify({ jsonrpc: "2.0", id: i + 1, ...a })).join("\n") + "\n");
  });
}

const ABLAUF = [
  { method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } },
  { method: "tools/list" },
  { method: "tools/call", params: { name: "knowmind_recall_memories", arguments: { query: "Wer ist Kunde?", k: 5 } } },
];

test("profilWaehlen: Schalter, Gleichheitszeichen, Umgebung, Vorrang, Unbekanntes", () => {
  assert.deepEqual(profilWaehlen([], {}), { profil: "standard" });
  assert.deepEqual(profilWaehlen(["--profil", "lokal"], {}), { profil: "lokal" });
  assert.deepEqual(profilWaehlen(["--profil=LOKAL"], {}), { profil: "lokal" });
  assert.deepEqual(profilWaehlen([], { KNOWMIND_MCP_PROFIL: "lokal" }), { profil: "lokal" });
  assert.deepEqual(profilWaehlen(["--profil", "standard"], { KNOWMIND_MCP_PROFIL: "lokal" }), { profil: "standard" });
  const falsch = profilWaehlen(["--profil", "klein"], {});
  assert.equal(falsch.profil, "standard");
  assert.match(falsch.warnung, /klein/);
  assert.equal(mcpPfad("lokal"), "/api/mcp/v1/lokal");
  assert.equal(mcpPfad("gibtsnicht"), "/api/mcp/v1");
});

test("--profil lokal: initialize, tools/list und tools/call gehen an /api/mcp/v1/lokal", async () => {
  const s = await server();
  try {
    const r = await mcp(["--profil", "lokal"], { api: s.url, token: "kmt_pruefung" }, ABLAUF);
    assert.equal(r.code, 0, r.stderr);
    const [init, liste, abruf] = r.antworten;
    assert.equal(init.result.instructions, PROFILE.lokal);
    assert.deepEqual(liste.result.tools.map((t) => t.name), LOKAL.map((t) => t.name));
    assert.match(abruf.result.content[0].text, /chunk_id/);
    // Die Anmeldeprobe am Start darf über den Standardweg laufen, alles danach nicht.
    const nachProbe = s.anfragen.slice(1);
    assert.equal(nachProbe.length, 3);
    for (const a of nachProbe) assert.equal(a.url, PROFILE.lokal, `${a.rpc?.method} ging an ${a.url}`);
  } finally {
    s.schliessen();
  }
});

test("KNOWMIND_MCP_PROFIL=lokal wirkt wie der Schalter", async () => {
  const s = await server();
  try {
    const r = await mcp([], { api: s.url, token: "kmt_pruefung", env: { KNOWMIND_MCP_PROFIL: "lokal" } }, ABLAUF.slice(0, 2));
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.antworten[1].result.tools.length, 2);
    assert.equal(s.anfragen.at(-1).url, PROFILE.lokal);
  } finally {
    s.schliessen();
  }
});

test("ohne Profil bleibt alles beim Standardweg", async () => {
  const s = await server();
  try {
    const r = await mcp([], { api: s.url, token: "kmt_pruefung" }, ABLAUF.slice(0, 2));
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.antworten[1].result.tools.length, STANDARD.length);
    for (const a of s.anfragen) assert.equal(a.url, PROFILE.standard);
  } finally {
    s.schliessen();
  }
});

test("ohne Token (Discovery-Modus) liest --profil lokal die öffentliche Liste von /lokal", async () => {
  const s = await server();
  try {
    const r = await mcp(["--profil", "lokal"], { api: s.url }, ABLAUF.slice(0, 2));
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.antworten[1].result.tools.length, 2);
    for (const a of s.anfragen) {
      assert.equal(a.methode, "GET");
      assert.equal(a.url, PROFILE.lokal);
    }
  } finally {
    s.schliessen();
  }
});

test("unbekanntes Profil: Warnung auf stderr, Standardweg", async () => {
  const s = await server();
  try {
    const r = await mcp(["--profil", "winzig"], { api: s.url, token: "kmt_pruefung" }, ABLAUF.slice(1, 2));
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stderr, /Unbekanntes Profil "winzig"/);
    assert.equal(s.anfragen.at(-1).url, PROFILE.standard);
  } finally {
    s.schliessen();
  }
});
