/**
 * Lokale Embedding-Berechnung im Client.
 *
 * Skalierungs-Pattern: Knowmind speichert + sucht, der Client rechnet
 * Embeddings selbst. Server-CPU bleibt frei, jeder Kunde bringt seine
 * eigene CPU mit.
 *
 * Modell: Xenova/multilingual-e5-large (1024d, mehrsprachig, ONNX-quantisiert).
 * Beim ersten Aufruf wird das Modell nach ~/.knowmind/models/ heruntergeladen
 * (rund 400 MB nach Komprimierung). Danach läuft alles offline.
 *
 * Wird nicht eager geladen — nur wenn der CLI tatsächlich einen
 * embedding-basierten Befehl ausführt (upload, sync). recall, health
 * und stats brauchen das Modell nicht.
 *
 * Seit 0.4.11 ist die Bibliothek `@huggingface/transformers` eine optionale
 * Abhängigkeit (peerDependenciesMeta.optional): `npx -y knowmind install` lud
 * mit ihr 141 MB und entpackte 381 MB, obwohl kein Einrichtungsweg sie braucht.
 * Fehlt sie, wirft loadPipeline() EinbettungFehlt, und uploadDocument() lässt
 * den Server rechnen (src/client.js). Wer lokal rechnen will, installiert sie
 * neben knowmind: EINBETTUNG_NACHINSTALLIEREN.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { zerlegen } from "./ueberschriftenschnitt.js";

const MODEL_ID = process.env.KNOWMIND_EMBED_MODEL || "Xenova/multilingual-e5-large";
const TARGET_DIM = 1024;
const CHUNK_TARGET = 1200; // Zeichen pro Chunk — identisch zum Server-Default

const CACHE_DIR = join(homedir(), ".knowmind", "models");
const BIBLIOTHEK = "@huggingface/transformers";

/** Befehl, der die lokale Einbettung nachrüstet (beide Pakete im selben Ordner). */
export const EINBETTUNG_NACHINSTALLIEREN = `npm install -g knowmind ${BIBLIOTHEK}`;

/** Die optionale Bibliothek für lokale Einbettung ist nicht installiert. */
export class EinbettungFehlt extends Error {
  constructor() {
    super(`Lokale Einbettung nicht installiert (${BIBLIOTHEK} fehlt). Nachrüsten: ${EINBETTUNG_NACHINSTALLIEREN}`);
    this.code = "KNOWMIND_EINBETTUNG_FEHLT";
  }
}

// Austauschbar nur für Prüffälle (src/client.test.js).
export const _intern = { laden: () => import(BIBLIOTHEK) };

async function bibliothekLaden() {
  try {
    return await _intern.laden();
  } catch (fehler) {
    if (fehler?.code === "ERR_MODULE_NOT_FOUND" && String(fehler.message).includes(BIBLIOTHEK)) {
      throw new EinbettungFehlt();
    }
    throw fehler;
  }
}

let pipelinePromise = null;

async function loadPipeline() {
  if (pipelinePromise) return pipelinePromise;
  pipelinePromise = (async () => {
    const { pipeline, env } = await bibliothekLaden();
    mkdirSync(CACHE_DIR, { recursive: true });
    // Cache-Verzeichnis explizit setzen — sonst landet das Modell in
    // unklaren Pfaden und der Cache wirkt nicht zwischen CLI-Aufrufen.
    env.cacheDir = CACHE_DIR;
    env.allowLocalModels = true;
    // ONNX-Quantisierte Variante laden — kleiner und auf CPU spürbar schneller.
    const extractor = await pipeline("feature-extraction", MODEL_ID, {
      dtype: "q8",
    });
    return extractor;
  })();
  // Ein Fehlschlag bleibt nicht hängen: Der nächste Aufruf versucht es neu.
  pipelinePromise.catch(() => {
    pipelinePromise = null;
  });
  return pipelinePromise;
}

/** Modell explizit vorab laden — sinnvoll für CLI-Init oder lange Sessions. */
export async function warmup() {
  await loadPipeline();
  return { model: MODEL_ID, cacheDir: CACHE_DIR };
}

/**
 * Zerlegt Text in Chunks wie der Server: Markdown ein Ausschnitt je
 * Abschnitt, anderer Text alle 1200 Zeichen (./ueberschriftenschnitt.js).
 * Leerer Text ergibt wie bisher einen leeren Ausschnitt.
 */
export function chunkText(text, size = CHUNK_TARGET) {
  const out = zerlegen(text, size);
  return out.length > 0 ? out : [""];
}

/**
 * Pre-Ingest-Pipeline: zerlegt Text in Standard-Chunks UND extrahiert
 * heuristisch Preference-/Fact-/Update-Statements als Zusatz-Chunks mit
 * metadata.type. Liefert {chunks: [{content, metadata?}]}, das direkt an
 * /api/documents geschickt werden kann.
 */
export async function prepareChunks(text) {
  const { synthChunks } = await import("./extract-statements.js");
  const baseChunks = chunkText(text).map((content) => ({ content }));
  const extras = synthChunks(text);
  return [...baseChunks, ...extras];
}

/**
 * Einzelnes Embedding für eine Query oder Passage.
 * mode='passage' (Default) prefixt mit "passage: ", 'query' mit "query: ".
 * Das ist Pflicht beim e5-Modell.
 */
export async function embed(text, mode = "passage") {
  const extractor = await loadPipeline();
  const prefix = mode === "query" ? "query: " : "passage: ";
  const out = await extractor(prefix + text, { pooling: "mean", normalize: true });
  const vec = Array.from(out.data);
  if (vec.length !== TARGET_DIM) {
    throw new Error(
      `Embedding-Dim ${vec.length} ≠ erwartet ${TARGET_DIM}. Modell stimmt nicht.`,
    );
  }
  return vec;
}

/**
 * Batch-Embedding für mehrere Passagen.
 * Wenn der Aufrufer eine ganze Notiz mit vielen Chunks hat, soll er das
 * in einem Schwung machen, damit das Modell die Inferenz batched.
 */
export async function embedBatch(texts, mode = "passage") {
  if (!texts || texts.length === 0) return [];
  const extractor = await loadPipeline();
  const prefix = mode === "query" ? "query: " : "passage: ";
  const inputs = texts.map((t) => prefix + t);
  const out = await extractor(inputs, { pooling: "mean", normalize: true });
  // out.dims = [batch, dim]
  const dim = out.dims[1];
  if (dim !== TARGET_DIM) {
    throw new Error(`Embedding-Dim ${dim} ≠ erwartet ${TARGET_DIM}.`);
  }
  const data = Array.from(out.data);
  const vectors = [];
  for (let i = 0; i < texts.length; i++) {
    vectors.push(data.slice(i * dim, (i + 1) * dim));
  }
  return vectors;
}

export const MODEL = MODEL_ID;
export const EMBED_DIM = TARGET_DIM;
