/**
 * Aufrufe der Kommandozeile tragen den Kopf X-Knowmind-Herkunft: cli (seit 0.4.9), gegen einen nachgebauten Server.
 * Der Kopf trägt nur die Art des Aufrufs, keine Kennung.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { recall, uploadDocument } from "./client.js";

test("recall und upload schicken X-Knowmind-Herkunft: cli", async () => {
  const koepfe = [];
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      koepfe.push(req.headers);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(req.url === "/api/documents"
        ? JSON.stringify({ ok: true })
        : JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "{\"hits\":[]}" }] } }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const alt = { api: process.env.KNOWMIND_API_URL, token: process.env.KNOWMIND_TOKEN, modus: process.env.KNOWMIND_EMBED_MODE };
  process.env.KNOWMIND_API_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.KNOWMIND_TOKEN = "nur-fuer-den-test";
  process.env.KNOWMIND_EMBED_MODE = "server";
  try {
    await recall("Wer stellt den X2D her?");
    await uploadDocument("Titel", "Inhalt");
    assert.equal(koepfe.length, 2);
    for (const k of koepfe) assert.equal(k["x-knowmind-herkunft"], "cli");
  } finally {
    server.close();
    for (const [name, wert] of [["KNOWMIND_API_URL", alt.api], ["KNOWMIND_TOKEN", alt.token], ["KNOWMIND_EMBED_MODE", alt.modus]]) {
      if (wert === undefined) delete process.env[name];
      else process.env[name] = wert;
    }
  }
});

/**
 * Seit 0.4.11 ist die Bibliothek für lokale Einbettung optional. Fehlt sie, rechnet der
 * Server: ohne Meldung in der Voreinstellung, mit einem Satz zum Nachrüsten, wenn
 * KNOWMIND_EMBED_MODE=client ausdrücklich gesetzt ist.
 */
async function hochladenOhneBibliothek(modus) {
  const { _intern } = await import("./local-embedding.js");
  const altLaden = _intern.laden;
  _intern.laden = async () => {
    const e = new Error("Cannot find package '@huggingface/transformers' imported from local-embedding.js");
    e.code = "ERR_MODULE_NOT_FOUND";
    throw e;
  };
  const koerper = [];
  const server = createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      koerper.push(JSON.parse(b));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, chunksWritten: 1, embeddingProvider: "server" }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const alt = { api: process.env.KNOWMIND_API_URL, token: process.env.KNOWMIND_TOKEN, modus: process.env.KNOWMIND_EMBED_MODE };
  process.env.KNOWMIND_API_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.KNOWMIND_TOKEN = "nur-fuer-den-test";
  if (modus) process.env.KNOWMIND_EMBED_MODE = modus;
  else delete process.env.KNOWMIND_EMBED_MODE;
  const fehlerAusgabe = [];
  const altSchreiben = process.stderr.write;
  process.stderr.write = (s) => (fehlerAusgabe.push(String(s)), true);
  try {
    await uploadDocument("Titel", "# Abschnitt\n\nInhalt");
    await uploadDocument("Titel 2", "Noch ein Inhalt");
  } finally {
    process.stderr.write = altSchreiben;
    _intern.laden = altLaden;
    server.close();
    for (const [name, wert] of [["KNOWMIND_API_URL", alt.api], ["KNOWMIND_TOKEN", alt.token], ["KNOWMIND_EMBED_MODE", alt.modus]]) {
      if (wert === undefined) delete process.env[name];
      else process.env[name] = wert;
    }
  }
  return { koerper, fehlerAusgabe: fehlerAusgabe.join("") };
}

test("ohne Bibliothek für lokale Einbettung rechnet der Server, in der Voreinstellung ohne Meldung", async () => {
  const { koerper, fehlerAusgabe } = await hochladenOhneBibliothek(undefined);
  assert.equal(koerper.length, 2);
  for (const k of koerper) {
    assert.equal(k.chunks, undefined);
    assert.equal(typeof k.content, "string");
  }
  assert.equal(fehlerAusgabe, "");
});

test("KNOWMIND_EMBED_MODE=client ohne Bibliothek: einmal der Weg zum Nachrüsten, dann rechnet der Server", async () => {
  const { koerper, fehlerAusgabe } = await hochladenOhneBibliothek("client");
  assert.equal(koerper.length, 2);
  for (const k of koerper) assert.equal(k.chunks, undefined);
  assert.match(fehlerAusgabe, /npm install -g knowmind @huggingface\/transformers/);
  assert.match(fehlerAusgabe, /rechnet der Server/);
  assert.equal(fehlerAusgabe.match(/npm install -g/g).length, 1);
});

test("verbindungPruefen: gültig, abgelehnt, nicht erreichbar", async () => {
  const { verbindungPruefen } = await import("./client.js");
  const antworten = { "kmt_gut": 200, "kmt_schlecht": 401 };
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const status = antworten[req.headers.authorization.replace("Bearer ", "")];
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(status === 200
        ? JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "{}" }] } })
        : JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Invalid or expired token" } }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const apiUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.deepEqual(await verbindungPruefen({ apiUrl, token: "kmt_gut" }), { ok: true });
    const abgelehnt = await verbindungPruefen({ apiUrl, token: "kmt_schlecht" });
    assert.equal(abgelehnt.ok, false);
    assert.equal(abgelehnt.art, "abgelehnt");
  } finally {
    server.close();
  }
  const weg = await verbindungPruefen({ apiUrl, token: "kmt_gut", timeoutMs: 2000 });
  assert.equal(weg.ok, false);
  assert.equal(weg.art, "netz");
});
