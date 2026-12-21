/**
 * Knowmind-API-Client.
 *
 * Spricht ausschließlich gegen den MCP-Endpoint /api/mcp/v1 (JSON-RPC),
 * weil dieser bereits Bearer-Auth + Tools für recall/stats/health bietet.
 * Document-Upload geht zusätzlich gegen die REST-API /api/documents.
 */
import { loadConfig } from "./config.js";

let rpcId = 1;

// Herkunft eines Aufrufs, damit knowmind Aufrufe der Kommandozeile von
// automatischen Abrufen der Hooks unterscheiden und anonym zählen kann. Der Kopf
// trägt nur die Art des Aufrufs, keine Kennung.
export const HERKUNFT_CLI = { "x-knowmind-herkunft": "cli" };

async function rpc(method, params, options = {}) {
  const { apiUrl, token } = loadConfig();
  if (!token) throw new Error("Kein Token konfiguriert — bitte `knowmind login` ausführen.");
  const r = await fetch(`${apiUrl}/api/mcp/v1`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      ...HERKUNFT_CLI,
      ...(options.headers ?? {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, params }),
    signal: options.signal,
  });
  const data = await r.json();
  if (data.error) throw new Error(`${data.error.code}: ${data.error.message}`);
  return data.result;
}

/**
 * Tool-Text tolerant parsen: Server-Versionen vom 16.07.2026 stellten dem
 * JSON zeitweise einen Präsenz-Marker („● knowmind · N Treffer") voran.
 * Erst direkt parsen, sonst ab der ersten öffnenden Klammer.
 */
function parseToolJson(text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    for (const ch of ["{", "["]) {
      const i = text.indexOf(ch);
      if (i >= 0) {
        try {
          return JSON.parse(text.slice(i));
        } catch {
          /* nächster Kandidat */
        }
      }
    }
    throw err;
  }
}

export async function recall(query, { k = 5, hops = 2 } = {}) {
  const res = await rpc("tools/call", {
    name: "knowmind_recall_memories",
    arguments: { query, k, hops },
  });
  // MCP-Antwort: { content: [{ type: "text", text: "<JSON>" }] }
  const text = res.content?.[0]?.text;
  if (!text) return null;
  return parseToolJson(text);
}

export async function stats() {
  const res = await rpc("tools/call", { name: "knowmind_get_stats", arguments: {} });
  return parseToolJson(res.content?.[0]?.text ?? "{}");
}

export async function health() {
  const res = await rpc("tools/call", { name: "knowmind_get_health", arguments: {} });
  return parseToolJson(res.content?.[0]?.text ?? "{}");
}

/**
 * Lädt ein Dokument hoch. Ist die optionale Bibliothek für lokale Einbettung
 * installiert (src/local-embedding.js), rechnet der Client die Embeddings
 * selbst und schickt sie mit — der Server speichert nur noch. Fehlt sie (der
 * Normalfall nach `npx -y knowmind …` seit 0.4.11), rechnet der Server.
 *
 * KNOWMIND_EMBED_MODE:
 *   auto (Voreinstellung) — lokal, wenn die Bibliothek da ist, sonst still der Server.
 *   client — lokal; fehlt die Bibliothek, sagt der Client einmal, wie man sie
 *            nachrüstet, und der Server rechnet.
 *   server — immer der Server (etwa wenn der Rechner wenig Arbeitsspeicher hat).
 */
let nachruestHinweisGezeigt = false;

export async function uploadDocument(title, content, opts = {}) {
  const { apiUrl, token } = loadConfig();
  if (!token) throw new Error("Kein Token konfiguriert.");

  const mode = (process.env.KNOWMIND_EMBED_MODE || "auto").toLowerCase();
  let body;
  if (mode === "client" || mode === "auto") {
    try {
      const { prepareChunks, embedBatch, MODEL } = await import("./local-embedding.js");
      // prepareChunks zerlegt Text in Standard-Chunks UND extrahiert
      // Preference-/Fact-/Update-Statements als Zusatz-Chunks mit type-Tag.
      // Recall-Server boostet die getaggten Chunks für passende Queries.
      const prepared = await prepareChunks(content);
      const vectors = await embedBatch(prepared.map((c) => c.content), "passage");
      body = {
        title,
        content,
        chunks: prepared.map((c, i) => ({
          content: c.content,
          embedding: vectors[i],
          ...(c.metadata ? { metadata: c.metadata } : {}),
        })),
        embeddingModel: MODEL,
      };
    } catch (err) {
      if (err?.code === "KNOWMIND_EINBETTUNG_FEHLT") {
        if (mode === "client" && !nachruestHinweisGezeigt) {
          nachruestHinweisGezeigt = true;
          process.stderr.write(`[knowmind] ${err.message}. Bis dahin rechnet der Server.\n`);
        }
      } else {
        process.stderr.write(
          `[knowmind] lokales Embedding fehlgeschlagen, fallback auf Server: ${err.message}\n`,
        );
      }
      body = { title, content };
    }
  } else {
    body = { title, content };
  }

  // Upsert per documentId: kennt der Sync aus dem Manifest die Vorgaenger-
  // documentId, geht sie als replaceDocumentId mit — der Server ersetzt damit
  // genau diese Alt-Version, titelunabhaengig (verhindert Titel-Dubletten).
  if (opts.replaceDocumentId) body.replaceDocumentId = opts.replaceDocumentId;
  // Quelldatei relativ zum Ordner: Der Server findet darüber die Fassung
  // derselben Datei, auch wenn sich der Titel geändert hat.
  if (opts.sourcePath) body.sourcePath = opts.sourcePath;
  // Herkunft und Prüfstand einer OKF-Seite (okf.js): stehen danach an jedem
  // Abschnitt, auch wenn der Server die Abschnitte selbst bildet.
  if (opts.metadata) body.metadata = opts.metadata;
  // Ereigniszeit aus dem Frontmatter (sync.js, `ereigniszeit`): Die neue
  // Fassung gilt ab dann, die Vorgängerin endet dort. Ohne sie gilt jetzt.
  if (opts.validFrom) body.validFrom = opts.validFrom;

  const r = await fetch(`${apiUrl}/api/documents`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...HERKUNFT_CLI },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    if (!r.ok) {
      throw new Error(`HTTP ${r.status} ${r.statusText} — ${text.slice(0, 200)}`);
    }
    throw new Error(`HTTP ${r.status} lieferte ungültiges JSON: ${text.slice(0, 200)}`);
  }
  if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status} ${r.statusText}`);
  return data;
}

export async function listTools() {
  return await rpc("tools/list", {});
}

/**
 * Prüft einen Token mit einem leichten Aufruf (knowmind_get_health) gegen den Server.
 * Rückgabe { ok: true } oder { ok: false, art: "abgelehnt" | "netz", meldung }.
 * Wirft nie: Die Eintragung (install) ist zu diesem Zeitpunkt schon geschrieben.
 */
export async function verbindungPruefen({ apiUrl, token, timeoutMs = 10000 }) {
  let r;
  try {
    r = await fetch(`${apiUrl}/api/mcp/v1`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...HERKUNFT_CLI },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: rpcId++,
        method: "tools/call",
        params: { name: "knowmind_get_health", arguments: {} },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const meldung = e?.name === "TimeoutError" ? "keine Antwort" : (e?.cause?.code || e?.message || "Netzfehler");
    return { ok: false, art: "netz", meldung };
  }
  const data = await r.json().catch(() => ({}));
  if (r.ok && !data.error) return { ok: true };
  // Abgelehnt heißt: Der Server kennt den Token nicht (401/403, JSON-RPC -32001).
  // Jeder andere Fehler liegt am Server, nicht am Token.
  if (r.status === 401 || r.status === 403 || data.error?.code === -32001) {
    return { ok: false, art: "abgelehnt", meldung: data.error?.message ?? `HTTP ${r.status}` };
  }
  return { ok: false, art: "netz", meldung: data.error?.message ?? `HTTP ${r.status}` };
}
