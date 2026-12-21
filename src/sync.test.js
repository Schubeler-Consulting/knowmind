// Umbenannte Datei bleibt dasselbe Dokument (B3, 10.10.2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ereigniszeit, frontmatterName, quellpfad, vorgaengerFinden } from "./sync.js";

const manifest = {
  files: {
    "project-nacht-plan.md": { sha256: "a1", documentId: "doc-1", name: "project_nacht_plan" },
    "alt-ohne-name.md": { sha256: "b2", documentId: "doc-2" },
    "noch-da.md": { sha256: "c3", documentId: "doc-3", name: "noch_da" },
  },
};
const nurNochDa = (r) => r === "noch-da.md";

test("Frontmatter-Name wird gelesen", () => {
  assert.equal(frontmatterName("---\nname: project_nacht_plan\ndescription: x\n---\nText"), "project_nacht_plan");
  assert.equal(frontmatterName("---\r\nname: \"zitiert\"\r\n---\r\n"), "zitiert");
  assert.equal(frontmatterName("Kein Frontmatter\nname: nein"), null);
});

test("Umbenennung mit gleichem Namen findet den Vorgänger", () => {
  assert.equal(vorgaengerFinden(manifest, "project_nacht_plan.md", "project_nacht_plan", "neu", nurNochDa), "project-nacht-plan.md");
});

test("ohne Namen zählt nur gleicher Inhalt", () => {
  assert.equal(vorgaengerFinden(manifest, "neu-ohne-name.md", null, "b2", nurNochDa), "alt-ohne-name.md");
  assert.equal(vorgaengerFinden(manifest, "neu-ohne-name.md", null, "anders", nurNochDa), null);
});

test("eine Datei, die es noch gibt, ist kein Vorgänger", () => {
  assert.equal(vorgaengerFinden(manifest, "kopie.md", "noch_da", "x", nurNochDa), null);
});

test("ein anderer Name ist kein Vorgänger", () => {
  assert.equal(vorgaengerFinden(manifest, "x.md", "etwas_anderes", "a1", nurNochDa), null);
});

test("zwei Ordner mit gleicher Datei bekommen verschiedene Quellpfade", () => {
  const a = { files: {} };
  const b = { files: {} };
  assert.notEqual(quellpfad(a, "README.md"), quellpfad(b, "README.md"));
  assert.equal(quellpfad(a, "README.md"), quellpfad(a, "README.md"), "Kennung bleibt je Manifest gleich");
  assert.ok(quellpfad(a, "x/README.md").endsWith("/x/README.md"));
});

test("ereigniszeit: valid_from aus dem Frontmatter, in UTC", () => {
  const jetzt = new Date("2026-12-20T21:50:00Z");
  const datei = "---\nname: project_sc_newsfeed_ki_doku\nvalid_from: 2026-12-20T22:47:00+01:00\n---\nText";
  assert.equal(ereigniszeit(datei, "2026-12-20T19:00:00.000Z", jetzt), "2026-12-20T21:47:00.000Z");
  assert.equal(ereigniszeit(datei, undefined, jetzt), "2026-12-20T21:47:00.000Z");
  assert.equal(ereigniszeit('---\r\nvalid_from: "2026-12-20T21:47:00Z"\r\n---\r\n', null, jetzt), "2026-12-20T21:47:00.000Z");
});

test("ereigniszeit: stehengebliebener, zukünftiger oder unlesbarer Wert geht nicht hinaus", () => {
  const jetzt = new Date("2026-12-27T10:00:00Z");
  const datei = "---\nvalid_from: 2026-12-20T22:47:00+01:00\n---\nText";
  // Nach dem Abgleich von KW 51 geändert, ohne valid_from anzupassen:
  assert.equal(ereigniszeit(datei, "2026-12-20T21:49:31.000Z", jetzt), null);
  assert.equal(ereigniszeit("---\nvalid_from: 2027-01-01T00:00:00Z\n---\n", null, jetzt), null);
  assert.equal(ereigniszeit("---\nvalid_from: gestern\n---\n", null, jetzt), null);
  assert.equal(ereigniszeit("Kein Frontmatter\nvalid_from: 2026-12-20T21:47:00Z", null, jetzt), null);
});
