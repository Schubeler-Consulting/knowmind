/**
 * `knowmind sync <directory>` — synchronisiert einen lokalen Ordner mit dem
 * Knowmind-Korpus. Idempotent: bereits hochgeladene und unveränderte Dateien
 * werden über einen Manifest-Vergleich übersprungen.
 *
 * Manifest: `<directory>/.knowmind-manifest.json`
 *   { "files": { "<relpath>": { sha256, documentId, lastSync } },
 *     "version": 1 }
 *
 * Server-seitige Dedup (HTTP 200 + duplicate:true) wird als Erfolg behandelt
 * und das Manifest aktualisiert.
 */
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, basename, extname, dirname } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { uploadDocument } from "./client.js";
import {
  RESERVIERT, buendelWurzel, kopfLesen, belegeLesen, okfAngaben, seitenCommit, seitenListeLesen,
  verifiziert, letzterStandLesen,
} from "./okf.js";
import { gitWurzel, seitenDrift } from "./belegdrift.js";

const DEFAULT_EXTENSIONS = [".md", ".markdown", ".txt"];
const MANIFEST_NAME = ".knowmind-manifest.json";
const IGNORE_DIRS = new Set([
  "node_modules", ".git", ".next", "dist", "build",
  ".venv", "venv", "__pycache__", ".cache",
]);
// Reine Navigations-/Index-Dateien sind KEIN Recall-Ziel: ihre Einzeiler-Hooks
// matchen schwach fast jede Query und verdrängen die echten Detail-Dokumente.
// MEMORY.md änderte sich bei jedem Memory-Write → der Sync legte jedes Mal ein
// NEUES Dokument an (kein Replace), Ergebnis waren 24 Versionen / 1224 Chunks
// (~38 % des Stores). Index-Dateien werden daher nie synchronisiert.
const IGNORE_FILES = new Set(["MEMORY.md"]);

function* walk(root, exts) {
  const entries = readdirSync(root, { withFileTypes: true });
  for (const e of entries) {
    if (e.name.startsWith(".") && e.name !== ".") continue;
    const full = join(root, e.name);
    if (e.isDirectory()) {
      if (IGNORE_DIRS.has(e.name)) continue;
      yield* walk(full, exts);
    } else if (e.isFile()) {
      if (IGNORE_FILES.has(e.name)) continue;
      const ext = extname(e.name).toLowerCase();
      if (exts.includes(ext)) yield full;
    }
  }
}

function sha256(content) {
  return createHash("sha256").update(content, "utf-8").digest("hex");
}

function loadManifest(path) {
  if (!existsSync(path)) return { version: 1, files: {} };
  try {
    const data = JSON.parse(readFileSync(path, "utf-8"));
    return data && data.version === 1 && data.files ? data : { version: 1, files: {} };
  } catch {
    return { version: 1, files: {} };
  }
}

function saveManifest(path, manifest) {
  writeFileSync(path, JSON.stringify(manifest, null, 2));
}

/** `name:` aus dem Frontmatter — die stabile Kennung einer Memory-Datei, unabhängig vom Dateinamen. */
export function frontmatterName(content) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!m) return null;
  const z = /^name:\s*(.+?)\s*$/m.exec(m[1]);
  return z ? z[1].replace(/^["']|["']$/g, "") : null;
}

/**
 * Ereigniszeit einer Datei aus `valid_from:` im Frontmatter (21.12.2026):
 * ab wann das gilt, was die Datei festhält, wenn es vor dem Schreiben
 * geschah. Anlass: Der Wochenüberblick KW 51 ging um 22:47 Uhr online, die
 * Datei wurde um 22:49 Uhr abgeglichen, und knowmind sagte für 22:48 Uhr
 * „Entwurf“. Mit der Ereigniszeit gilt die neue Fassung ab 22:47 Uhr, die
 * Eintragszeit bleibt der Abgleich.
 *
 * Gesendet wird sie nur, wenn sie sich lesen lässt, nicht in der Zukunft
 * liegt und nach dem letzten Abgleich der Datei liegt. Das letzte schützt
 * vor einem stehengebliebenen Wert: Eine Standseite wird oft geändert, und
 * wer `valid_from` beim nächsten Mal nicht anpasst, meint die alte Zeit
 * nicht ein zweites Mal.
 */
export function ereigniszeit(content, letzterAbgleich, jetzt = new Date()) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!m) return null;
  const z = /^valid_from:\s*(.+?)\s*$/m.exec(m[1]);
  if (!z) return null;
  const zeit = new Date(z[1].replace(/^["']|["']$/g, ""));
  if (Number.isNaN(zeit.getTime())) return null;
  if (zeit.getTime() > jetzt.getTime() + 60_000) return null;
  if (letzterAbgleich) {
    const zuletzt = new Date(letzterAbgleich);
    if (!Number.isNaN(zuletzt.getTime()) && zeit.getTime() <= zuletzt.getTime()) return null;
  }
  return zeit.toISOString();
}

/**
 * Vorgänger einer Datei, deren Pfad das Manifest nicht kennt: ein Eintrag,
 * dessen Datei es nicht mehr gibt und der dieselbe Sache ist — gleicher
 * Frontmatter-Name oder, ohne Namen, gleicher Inhalt. So bleibt eine
 * umbenannte Datei dasselbe Dokument (B3, 10.10.2026: fünf Paare aus
 * Bindestrich gegen Unterstrich).
 */
export function vorgaengerFinden(manifest, rel, name, hash, gibtEs) {
  for (const [alt, eintrag] of Object.entries(manifest.files)) {
    if (alt === rel || !eintrag?.documentId || gibtEs(alt)) continue;
    if (name ? eintrag.name === name : eintrag.sha256 === hash) return alt;
  }
  return null;
}

/** Quellpfad am Server: Ordnerkennung aus dem Manifest plus relativer Pfad. */
export function quellpfad(manifest, rel) {
  if (!manifest.quelle) manifest.quelle = randomUUID();
  return `${manifest.quelle}/${rel}`;
}

/**
 * Findet zu einer Datei das OKF-Bündel, in dem sie liegt: den nächsten Ordner
 * zwischen Datei und Sync-Wurzel, der ein Bündel ist (`okf.js`). Mit `--okf`
 * gilt die Sync-Wurzel selbst als Bündel, auch ohne `okf_version`.
 */
export function buendelFinder(wurzel, erzwungen = false) {
  const merker = new Map();
  const ansehen = (ordner) => {
    if (!merker.has(ordner)) {
      const b = buendelWurzel(ordner);
      merker.set(ordner, b ? { wurzel: ordner, ...b } : null);
    }
    return merker.get(ordner);
  };
  return (datei) => {
    let ordner = dirname(datei);
    for (;;) {
      const b = ansehen(ordner);
      if (b) return b;
      const abstand = relative(wurzel, ordner);
      if (abstand === "" || abstand.startsWith("..")) break;
      const oben = dirname(ordner);
      if (oben === ordner) break;
      ordner = oben;
    }
    return erzwungen ? { wurzel, version: "unbekannt", openwiki: false } : null;
  };
}

/**
 * Was `knowmind sync` mit einer Datei in einem OKF-Bündel tut: auslassen
 * (Verzeichnisliste, Verlauf, Arbeitsauftrag von OpenWiki) oder hochladen,
 * dann mit den Angaben aus ihrem Kopf und ihren Belegen.
 */
export function okfSeite(bundle, datei, inhalt) {
  const rel = relative(bundle.wurzel, datei).replace(/\\/g, "/");
  if (RESERVIERT.has(basename(datei))) return { auslassen: "Verzeichnisliste oder Verlauf" };
  // Der Arbeitsauftrag an den Schreibagenten von OpenWiki ist keine Seite.
  if (bundle.openwiki && rel === "INSTRUCTIONS.md") return { auslassen: "Arbeitsauftrag von OpenWiki" };
  const konzept = rel.replace(/\.md$/i, "");
  const kopf = kopfLesen(inhalt);
  const belege = belegeLesen(bundle.wurzel, konzept);
  if (bundle.openwiki && bundle.seiten === undefined) bundle.seiten = seitenListeLesen(bundle.wurzel);
  const commit = seitenCommit(bundle.seiten, rel);
  const angaben = okfAngaben({ kopf, inhalt, konzept, version: bundle.version, belege, commit });

  // Belegdrift (0.4.2): die Belege gegen den Code im Repo rechnen, lokal mit git.
  let drift = null;
  if (angaben?.okf.claims && Array.isArray(belege?.daten?.claims)) {
    if (bundle.git === undefined) bundle.git = gitWurzel(bundle.wurzel);
    if (!bundle.git) drift = { ohneGit: true };
    else {
      if (bundle.letzterStand === undefined) bundle.letzterStand = letzterStandLesen(bundle.wurzel);
      if (!bundle.merker) bundle.merker = new Map();
      const zeiten = verifiziert(kopf?.verified).map((v) => Date.parse(v.at ?? "")).filter((t) => !Number.isNaN(t));
      drift = seitenDrift({
        wurzel: bundle.git,
        ref: commit ?? bundle.letzterStand,
        daten: belege.daten,
        bestaetigtAm: zeiten.length ? Math.max(...zeiten) : null,
        merker: bundle.merker,
      });
      if (drift.checked) angaben.okf.claims.drift = drift;
    }
  }
  return {
    angaben,
    drift,
    titel: angaben && typeof kopf?.title === "string" && kopf.title.trim() ? kopf.title.trim() : null,
    // Ändern sich nur die Belege oder der Code dahinter, muss die Seite trotzdem neu hinaus.
    belegeRoh: (belege?.roh ?? "") + (drift?.checked ? "\0" + JSON.stringify(drift) : ""),
  };
}

function deriveTitle(content, filePath) {
  const m = content.match(/^#\s+(.+)$/m);
  if (m) return m[1].trim();
  const m2 = content.match(/^name:\s*([^\n\r]+)$/m);
  if (m2) return m2[1].trim();
  return basename(filePath, extname(filePath));
}

export async function syncDirectory(dir, options = {}) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    throw new Error(`Verzeichnis nicht gefunden: ${dir}`);
  }
  const exts = options.extensions ?? DEFAULT_EXTENSIONS;
  const manifestPath = join(dir, MANIFEST_NAME);
  const manifest = loadManifest(manifestPath);
  // Eigene Kennung je Ordner: Der Quellpfad am Server ist `<Kennung>/<Pfad>`,
  // damit zwei Ordner mit je einer README.md im selben Arbeitsbereich
  // getrennt bleiben. Der lokale Pfad selbst geht nicht hinaus.
  if (!manifest.quelle) manifest.quelle = randomUUID();

  const files = [...walk(dir, exts)].sort();
  const total = files.length;
  const buendelVon = buendelFinder(dir, Boolean(options.okf));
  let scanned = 0;
  let uploaded = 0;
  let skipped = 0;
  let failed = 0;
  let okfSeiten = 0;
  let ausgelassen = 0;
  const belegStand = { checked: 0, changed: 0, removed: 0, unknown: 0, ohneGit: false };
  const failures = [];

  console.log(`Knowmind sync: ${total} Dateien in ${dir}`);

  for (const file of files) {
    scanned += 1;
    const rel = relative(dir, file).replace(/\\/g, "/");
    if (basename(file) === MANIFEST_NAME) continue;
    const content = readFileSync(file, "utf-8");
    const bundle = buendelVon(file);
    const seite = bundle ? okfSeite(bundle, file, content) : null;
    if (seite?.auslassen) {
      ausgelassen += 1;
      if (options.verbose) console.log(`  omit  ${rel} (${seite.auslassen})`);
      continue;
    }
    if (seite?.angaben) okfSeiten += 1;
    if (seite?.drift?.ohneGit) belegStand.ohneGit = true;
    else if (seite?.drift) for (const f of ["checked", "changed", "removed", "unknown"]) belegStand[f] += seite.drift[f];
    const hash = seite?.angaben ? sha256(content + "\0" + seite.belegeRoh) : sha256(content);
    const name = frontmatterName(content);
    let known = manifest.files[rel];
    let umbenanntVon = null;
    if (!known) {
      umbenanntVon = vorgaengerFinden(manifest, rel, name, hash, (r) => existsSync(join(dir, r)));
      if (umbenanntVon) known = { ...manifest.files[umbenanntVon], sha256: null };
    }

    if (known && known.sha256 === hash) {
      skipped += 1;
      // Name nachtragen (das Manifest wird am Ende gespeichert), damit eine
      // spätere Umbenennung erkannt wird.
      if (name && known.name !== name) {
        known.name = name;
      }
      if (options.verbose) console.log(`  skip  ${rel}`);
      continue;
    }

    const title = options.titleFromContent
      ? deriveTitle(content, file)
      : seite?.titel ?? basename(file, extname(file));
    try {
      const result = await uploadDocument(title, content, {
        replaceDocumentId: known?.documentId ?? undefined,
        sourcePath: quellpfad(manifest, rel),
        validFrom: ereigniszeit(content, known?.lastSync) ?? undefined,
        ...(seite?.angaben ? { metadata: seite.angaben } : {}),
      });
      uploaded += 1;
      // Server antwortet bei sha-identischem Inhalt mit unchanged:true
      // (historisch duplicate:true) — beide Felder akzeptieren.
      const isDuplicate = Boolean(result.unchanged ?? result.duplicate);
      manifest.files[rel] = {
        sha256: hash,
        documentId: result.id ?? null,
        lastSync: new Date().toISOString(),
        duplicate: isDuplicate,
        ...(name ? { name } : {}),
      };
      if (umbenanntVon) delete manifest.files[umbenanntVon];
      // Manifest nach JEDEM erfolgreichen Upload speichern (2026-06-10):
      // Der Stop-Hook killt den Sync nach 120 s — mit 10er-Batches gingen
      // Manifest-Stände verloren und identischer Inhalt wurde endlos
      // re-POSTet (Ursache der Ingest-500-Schleife 26.–27.05.).
      saveManifest(manifestPath, manifest);
      const flag = umbenanntVon ? "ren " : isDuplicate ? "dup " : "new ";
      process.stdout.write(`  [${scanned}/${total}] ${flag} ${rel}\n`);
    } catch (e) {
      failed += 1;
      failures.push({ file: rel, error: e.message });
      process.stderr.write(`  [${scanned}/${total}] FAIL ${rel} — ${e.message}\n`);
    }
  }

  saveManifest(manifestPath, manifest);
  console.log(`\nFertig: ${uploaded} hochgeladen, ${skipped} unverändert, ${failed} fehlerhaft.`);
  if (okfSeiten || ausgelassen) {
    console.log(`OKF: ${okfSeiten} Seiten mit Herkunft und Prüfstand, ${ausgelassen} Verzeichnislisten und Verläufe ausgelassen.`);
  }
  if (belegStand.checked) {
    console.log(
      `Belege gegen den Code: ${belegStand.checked} geprüft, ${belegStand.changed} geändert, ` +
        `${belegStand.removed} mit entfernter Datei, ${belegStand.unknown} ohne bekannten Bezugsstand.`,
    );
  }
  if (belegStand.ohneGit) {
    console.log("Hinweis: Das Bündel liegt in keinem Git-Repository; die Belege wurden nicht gegen den Code geprüft.");
  }
  if (failed > 0) {
    console.log(`Fehler-Übersicht (max 10):`);
    failures.slice(0, 10).forEach((f) => console.log(`  ${f.file}: ${f.error}`));
  }
  return { uploaded, skipped, failed, failures, okfSeiten, ausgelassen, belegStand };
}
