# Knowmind CLI — Änderungen

## 0.4.24 (2026-12-21)

- `knowmind init` schreibt in die Regelblöcke für Claude Code, AGENTS.md und Cursor, dass ein früheres
  Ereignis seinen Zeitpunkt als `valid_from` mitbekommt.
- Die mitgelieferte Werkzeugliste steht auf dem Stand des Servers vom 21.12.2026 (Beschreibungen von
  `valid_from`).

## 0.4.23 (2026-12-21)

- Die mitgelieferte Werkzeugliste steht auf dem Stand des Servers vom 21.12.2026: `knowmind_store_memory`,
  `knowmind_update_fact` und `knowmind_upload_document` nehmen `valid_from` an, `knowmind_recall_at_time` fragt
  wahlweise nach Gültigkeit oder Wissensstand.

## 0.4.22 (2026-12-21)

- `knowmind sync` übernimmt `valid_from:` aus dem Frontmatter als Ereigniszeit: Die neue Fassung gilt ab dann,
  abgeglichen wird weiter jetzt. Ein Wert, der nicht nach dem letzten Abgleich der Datei liegt, geht nicht hinaus.

## 0.4.21 (2026-12-19)

- `knowmind connect` spricht Englisch, `knowmind verbinden` bleibt deutsch. Englische Schalter
  gelten neben den deutschen: `--login-only`, `--no-browser`, `--new`, `--wait`; `--yes` und `--ja` werden
  beide angenommen. `--lang de|en` oder `KNOWMIND_LANG` legen die Sprache bei beiden Befehlen fest.
  Die Ausgabe von `knowmind init` mitten im Lauf bleibt deutsch.

## 0.4.20 (2026-12-19)

- Die README nennt oben das Problem, die Funktionen und zeigt den Ablauf: in Claude Code ablegen, in Codex abrufen.

## 0.4.19 (2026-12-15)

- Die Anweisung für Agenten, die `knowmind init` in CLAUDE.md und AGENTS.md schreibt, nennt die Werkzeuge mit ihren aktuellen Namen (`knowmind_recall_memories`, `knowmind_link_entities`). Die CLI ruft selbst ebenfalls die aktuellen Namen auf; die alten antworten weiter.

## 0.4.18 (2026-12-15)

- Die mitgelieferte Werkzeugliste für Umgebungen ohne Netz entspricht wieder dem Server.
- 0.4.17 erschien nicht auf npm. Ihre Änderungen sind in dieser Fassung enthalten.

## 0.4.17 (2026-12-15)

- `knowmind install <programm>` ohne `--token` übernimmt den gespeicherten Zugangsschlüssel aus
  `knowmind login`, `knowmind verbinden` oder `KNOWMIND_TOKEN`. Der Eintrag im Programm enthält dann
  keinen Schlüssel und keinen Platzhalter. `--token` hat weiter Vorrang.

## 0.4.16 (2026-12-11)

- Neu: `knowmind verbinden` richtet knowmind in einem Schritt ein, auch durch einen KI-Agenten.
  Die Anmeldung läuft über einen kurzen Code, den Sie im Browser mit „Erlauben“ bestätigen; der
  Zugangsschlüssel liegt danach nur in `~/.knowmind/config.json`. Der Befehl trägt knowmind in die
  erkannten Programme ein (Claude Code, Mistral Vibe, Cursor, VS Code, Windsurf, Antigravity, Zed,
  Claude Desktop, Gemini CLI, Codex), führt `init` aus, prüft die Verbindung und ruft einmal zur
  Probe ab. Anleitung für Agenten: https://knowmind.de/agent
- `knowmind login` ohne `--token` meldet ebenfalls per Code im Browser an.
- Verbesserungen der Stabilität.

## 0.4.15 (2026-12-10)

- Verbesserungen der Stabilität.

## 0.4.14 (2026-12-10)

- Neu: `knowmind mcp --profil lokal` (oder `KNOWMIND_MCP_PROFIL=lokal`) für lokale Modelle in
  LM Studio, Jan, AnythingLLM und Ollama-Oberflächen. knowmind bietet dann nur Abrufen und Speichern
  an; die Werkzeugbeschreibungen belegen rund 600 statt rund 12.300 Token, und ein Modell mit kleinem
  Kontext beantwortet die erste Frage. Ohne Schalter bleibt alles wie bisher.

## 0.4.13 (2026-12-02)

- Verbesserungen der Stabilität bei `knowmind install`.

## 0.4.12 (2026-12-02)

- Verbesserungen bei der Einrichtung: Der Eintrag, den `knowmind install` schreibt, startet immer
  die neueste Fassung (`npx -y knowmind@latest mcp`). Bestehende Einträge stellt `install` beim
  nächsten Aufruf um.
- Nach `install --token …` steht in einem Satz, in welcher Datei der Token liegt und wo Sie ihn
  widerrufen (knowmind.de → Cockpit → Zugangsschlüssel). Die Hilfe beschreibt den Fall `--token`
  genauer.

## 0.4.11 (2026-12-02)

- Verbesserungen bei der Einrichtung: `knowmind install <ziel> --token …` prüft die Verbindung
  einmal und nennt den nächsten Schritt in einem Satz. Der Hinweis auf einen fehlenden Token
  erscheint nur noch, wenn wirklich keiner da ist.
- Kleinerer Download: `npx -y knowmind` lädt unter 1 MB statt rund 140 MB. Die Bibliothek für
  lokale Einbettung ist optional; ohne sie rechnet knowmind.de die Einbettungen. Wer lokal rechnen
  will: `npm install -g knowmind @huggingface/transformers`.
- Neu: `knowmind --version` (auch `-v`).
- Der MCP-Registry-Eintrag nennt zusätzlich den Fernzugang `https://knowmind.de/api/mcp/v1`.

## 0.4.10 (2026-11-17)

- Neu: `knowmind init --client codex` richtet neben dem Block in `AGENTS.md` auch den Abruf vor
  jeder Eingabe in Codex ein (Hook `UserPromptSubmit`). Voreinstellung wie bei Claude Code: nur das
  aktuelle Projekt (`.codex/hooks.json`); alle Projekte mit `--global` oder Wahl im Dialog
  (`~/.codex/hooks.json`). Codex führt den Hook erst aus, wenn Sie ihn einmal mit `/hooks`
  freigegeben haben.
- `knowmind init --uninstall-hook` schaltet den Abruf auch in Codex ab.

## 0.4.9 (2026-11-16)

- Neu: `knowmind init --client gemini-cli` richtet den Abruf vor jeder Eingabe auch in Gemini CLI
  ein (Hook `BeforeAgent`, ab Gemini CLI 0.26.0). `--client auto` erkennt Gemini CLI an
  `.gemini/settings.json` im Projekt oder im Nutzerordner. Voreinstellung wie bei Claude Code:
  nur das aktuelle Projekt; alle Projekte mit `--global` oder Wahl im Dialog.
- `knowmind init --uninstall-hook` schaltet den Abruf auch in Gemini CLI ab.
- Die Abruf-Hooks schicken den Kopf `X-Knowmind-Herkunft: automatisch`, die Befehle der
  Kommandozeile `X-Knowmind-Herkunft: cli`. Der Kopf enthält keine Kennung.

## 0.4.8 (2026-11-16)

- `knowmind init` fragt jetzt, ob der Abruf vor jeder Eingabe in Claude Code nur im aktuellen
  Projekt laufen soll (Voreinstellung) oder in allen Projekten. `--project` und `--global` legen
  es ohne Frage fest; ohne Terminal oder mit `--yes` gilt nur das aktuelle Projekt.
- `init` sagt in einem Satz, welche Eingaben für den Abruf an knowmind übertragen werden.
- Neu: `knowmind init --uninstall-hook` schaltet den Abruf ab (für alle Projekte und im aktuellen
  Projekt). Andere Hooks bleiben unverändert.

## 0.4.7 (2026-11-16)

- `knowmind init` richtet den Abruf vor jeder Eingabe in Claude Code jetzt für alle
  Projekte ein (`~/.claude`). Wer ihn nur im aktuellen Projekt will, nimmt `--project`.
  Ein Recall-Hook aus einer früheren Einrichtung im Projekt tritt dahinter zurück, damit je
  Eingabe ein Abruf läuft.
- Der Abruf läuft auch bei Nachrichten anderer Sitzungen und aus Kanälen; Hinweise des
  Systems lösen keinen Abruf aus. Ohne belastbaren Treffer bleibt er still, Beziehungen ohne
  Bestätigung tragen „(ungeprüft)“.
- Verbesserungen der Stabilität.

## 0.4.6 (2026-11-01)

- Verbesserungen der Stabilität.

## 0.4.5 (2026-10-16)

- Verbesserungen der Stabilität.

## 0.4.4 (2026-10-16)

- Verbesserungen der Stabilität.

## 0.4.3 (2026-10-16)

- Verbesserungen der Stabilität.

## 0.4.2 (2026-10-16)

- Liegt ein Ordner im Open Knowledge Format mit Belegen unter `.claims/` in
  einem Git-Repository, prüft `knowmind sync` jeden Beleg, der auf eine Datei
  im Repository zeigt (`repo-lines-v1` für Zeilen, `repo-file-v1` für die ganze
  Datei), gegen den letzten Commit. Haben sich die belegten Zeilen oder die
  belegte Datei seit dem Stand geändert, gegen den die Seite geschrieben wurde,
  oder gibt es die Datei nicht mehr, trägt die Seite danach im Abruf das
  Kennzeichen `drifted`. Zeilen, die nur verschoben wurden, zählen nicht; eine
  umbenannte Datei wird am neuen Ort verglichen.
- Ist dieser Stand nicht bekannt oder fehlt er in der Historie, etwa in einem
  flachen Klon, nennt `knowmind sync` das in seiner Ausgabe und setzt kein
  Kennzeichen. Außerhalb eines Git-Repositorys gibt `knowmind sync` einen
  Hinweis aus und prüft keine Belege.
- Das Kennzeichen entfällt beim nächsten Lauf, sobald die Seite gegen den
  aktuellen Stand neu geschrieben oder nach der Änderung erneut geprüft wurde.
- `knowmind search` und der Hinweis in `AGENTS.md` nennen das neue Kennzeichen.

## 0.4.1 (2026-10-16)

- `knowmind search` zeigt bei Treffern aus Seiten im Open Knowledge Format die
  Kennzeichen, die der Server vergibt, in eckigen Klammern hinter der
  Bewertung (`score`): `stale`, wenn der Zeitpunkt erreicht ist, ab dem die
  Seite als veraltet gilt; `unverified`, wenn keine Prüfung verzeichnet ist;
  `superseded`, wenn die Seite als überholt markiert ist.
- `knowmind init` schreibt den knowmind-Hinweis für Codex (mit `--client codex`
  oder wenn es Codex erkennt) jetzt in die `AGENTS.md` des Projekts, die Codex
  als Anweisung für das Projekt liest. Fehlt die Datei, legt `init` sie an; vorhandener
  Text bleibt stehen, und ein zweiter Lauf ersetzt den Block, statt einen
  weiteren anzuhängen. Der Hinweis nennt knowmind als Quelle für
  Entscheidungen und Wissen außerhalb des Codes und hält fest, dass Quellcode
  und Tests maßgeblich bleiben.

## 0.4.0 (2026-10-16)

**`knowmind sync` übernimmt Wissen im Open Knowledge Format**

- Liegt in einem Ordner Wissen im Open Knowledge Format (OKF 0.1 oder 0.2),
  etwa im Ordner `openwiki/`, den OpenWiki in einem Repository anlegt, liest
  `knowmind sync` den Kopf jeder Seite mit.
- Jeder Treffer der Suche trägt danach den Status der Seite (`status`, ohne
  Angabe `stable`), die Vertrauensstufe nach OKF (`trust`: `unverified`,
  `machine-confirmed` oder `human-reviewed`, also ungeprüft, maschinell
  bestätigt oder von einem Menschen geprüft) und die Zahl der Quellen. Soweit
  die Seite es angibt, kommen hinzu: wer oder was die Seite erzeugt hat
  (`generated`), die letzten fünf Prüfungen (`verified`), der Zeitpunkt, ab dem
  die Seite als veraltet gilt (`stale_after`), und die ersten zehn Quellen
  (`sources`). Der vollständige Kopf bleibt Teil des Dokuments.
- Der Zeitpunkt der letzten inhaltlichen Änderung (`generated.at`, bei OKF 0.1
  `timestamp`) gilt als Beginn der Gültigkeit. `knowmind_recall_at_time`
  zeigt die Seite deshalb erst ab diesem Zeitpunkt.
- Belege unter `.claims/` werden gezählt, und knowmind vermerkt, ob sie zur
  aktuellen Fassung der Seite gehören. Ändern sich nur die Belege, lädt
  `knowmind sync` die Seite erneut hoch.
- In einem solchen Ordner übernimmt `knowmind sync` die Verzeichnislisten
  `index.md` und die Verläufe `log.md` nicht als Dokumente, ebenso wenig den
  Arbeitsauftrag `INSTRUCTIONS.md` an der Wurzel eines OpenWiki-Ordners.
- Erkannt wird ein solcher Ordner an `okf_version` in der `index.md` an seiner
  Wurzel oder an den Verwaltungsdateien von OpenWiki. Findet `knowmind sync`
  keine solche Kennung, behandelt es den angegebenen Ordner mit `--okf`
  trotzdem als OKF-Bündel.
- Die mitgelieferte Werkzeugliste trägt den Stand des Servers vom 16. Oktober.
  Die Beschreibung von `hops` bei `knowmind_recall_memories` sagt jetzt, dass
  der Wert den Abruf derzeit nicht verändert.

## 0.3.9 (2026-10-10)

**`knowmind sync` hält umbenannte Dateien zusammen**

- Benennen Sie eine Datei um, bleibt sie dasselbe Dokument, statt als zweites
  daneben zu erscheinen. `knowmind sync` erkennt sie, wenn die Datei unter dem
  alten Namen nicht mehr da ist: am `name:` im Kopf der Datei, fehlt dieser, am
  gleichen Inhalt.
- Jeder Upload über `knowmind sync` nennt seine Quelldatei, als Kennung des
  Ordners und Pfad darin; der vollständige Pfad auf Ihrem Rechner geht nicht
  hinaus. Knowmind ordnet eine neue Fassung damit auch dann der alten zu, wenn
  sich der Titel des Dokuments geändert hat. Zwei Ordner mit gleichnamigen
  Dateien bleiben getrennt.
- Die mitgelieferte Werkzeugliste trägt den Stand des Servers vom 10. Oktober.
  Neu sind zwei Werkzeuge: `knowmind_list_inferred` listet Beziehungen, die
  auf die Entscheidung eines Menschen warten; mit `knowmind_review_inferred`
  bestätigen Sie eine solche Beziehung, lehnen sie ab oder nehmen eine Ablehnung
  zurück.
  `knowmind_link` und `knowmind_link_entities` verlangen jetzt einen Beleg
  (`evidence`).
- Verbesserungen der Stabilität.

## 0.3.8 (2026-10-08)

- Die mitgelieferte Werkzeugliste trägt den Stand des Servers vom 8. Oktober:
  die Werkzeugnamen nach dem Muster Verb und Gegenstand
  (`knowmind_recall_memories`, `knowmind_get_schema` …) und die Kennzeichnung,
  welche Werkzeuge nur lesen und welche Daten ersetzen oder entfernen.
- Die README nennt die neuen Werkzeugnamen.

## 0.3.7 (2026-09-07)

- Veröffentlichung über GitHub Actions: Das Paket wird ohne dauerhaften Token
  ausgeliefert, und jede Veröffentlichung trägt einen Herkunftsnachweis.

## 0.3.6 (2026-09-07)

**Die Werkzeugliste steht auch ohne Netz zur Verfügung**
- `tools/list` beantwortete der Server bisher ausschließlich über die
  öffentliche Discovery auf knowmind.de. War der Weg dorthin versperrt — eine
  Sandbox ohne Netz, ein Verzeichnis-Crawler hinter einer Firewall —, bekam der
  Aufrufer einen Fehler und sah kein einziges Werkzeug. Das Paket bringt die
  Liste jetzt mit und nutzt sie, wenn die Discovery nicht antwortet; ein
  Hinweis auf der Fehlerausgabe nennt den Stand.
- `npm run tools:abgleich` vergleicht die mitgelieferte Liste mit der
  Discovery und schlägt an, sobald beide auseinanderlaufen.
- Verbesserungen der Stabilität.

## 0.3.2 (2026-08-04)

**`knowmind install`: zwei neue Ziele, ein Befehl richtet alles ein**
- `knowmind install gemini` trägt knowmind in Googles Gemini CLI ein
  (`~/.gemini/settings.json`).
- `knowmind install codex` trägt knowmind in die Codex CLI ein
  (`~/.codex/config.toml`) — bestehende Einträge und fremde Server bleiben
  unangetastet, der Befehl ist beliebig wiederholbar.
- Mit `--token` endet die Ausgabe jetzt mit „<Werkzeug> neu starten — fertig."
  statt weiterer Hinweise: nach dem Befehl ist nichts mehr zu tun.

## 0.3.1 (2026-07-17)

- Unter Windows laufen alle Hintergrundaufrufe (Statusline-Ping, Config-Schutz)
  jetzt ohne aufblitzende Konsolenfenster.
- Verbesserungen der Stabilität und allgemeine Fehlerbehebungen.

## 0.3.0 (2026-07-16)

**`knowmind status`: Sitzungs-Zähler + sichtbares Flackern**
- Die Statusline zeigt jetzt, wie viele Erinnerungen in der laufenden Sitzung
  abgerufen wurden — als eigenes, farblich hervorgehobenes Lebenszeichen.
- Die grüne LED flackert bei Aktivität jetzt sichtbar: `knowmind init --client
  claude-code` richtet die Statusleiste mit periodischem Neuzeichnen ein
  (Claude Code ab v2.1.97). Ohne das rendert Claude Code die Statusleiste nur
  bei Ereignissen, sodass eine Animation nicht sichtbar würde.

## 0.2.0 (2026-07-16)

**Neu: `knowmind status` — sichtbares Lebenszeichen des Gedächtnisses**
- `knowmind status` zeigt einen kurzen Erreichbarkeits-Report (erreichbar,
  Anzahl Erinnerungen und Beziehungen, Antwortzeit).
- `knowmind status --line` gibt eine einzeilige Statusline für Ihr KI-Werkzeug
  aus: ruhig grün, wenn erreichbar; grünes Flackern wie eine Festplatten-LED,
  während knowmind arbeitet; rot bei Ausfall (mit Selbst-Erholung). Die Anzeige
  blockiert nie — Erreichbarkeit und Zahl werden gecacht, im Hintergrund
  aufgefrischt.
- `knowmind init --client claude-code` bindet die Statusline automatisch ein.
  Eine bereits vorhandene eigene Statusline bleibt unangetastet.

## 0.1.29 (2026-07-16)

- Verbesserungen der Stabilität und allgemeine Fehlerbehebungen.

## 0.1.28 (2026-07-16)

- Verbesserungen der Stabilität und allgemeine Fehlerbehebungen.

## 0.1.27 (2026-07-16)

- Verbesserungen der Stabilität und allgemeine Fehlerbehebungen.

## 0.1.25 (2026-06-23)

**Geführtes Onboarding nach `install`/`init`**
- `install` und `init` zeigen nach der Eintragung einen klaren Abschluss-Schritt:
  Liegt kein API-Token vor, wird deutlich auf Konto + Token hingewiesen — der
  häufigste Stolperstein, denn ohne Token bleibt die MCP-Konfig wirkungslos. Mit
  Token: kurze Bestätigung, dass alles startklar ist.
- `init` akzeptiert jetzt `--token kmt_…` und `--api URL` (konsistent zu `install`)
  und legt die Config gleich mit an, damit die erzeugten Hooks sofort funktionieren,
  statt ohne Token still ins Leere zu laufen.

## 0.1.23 (2026-06-20)

**Neuer Befehl `knowmind install <ide>`**
- Trägt knowmind als MCP-Server in die richtige Config-Datei einer IDE ein.
- Unterstützt drei Schema-Familien: `mcpServers` (Cursor, Windsurf, Antigravity,
  Claude Desktop, Claude Code-Projekt), `servers`+`inputs` (VS Code) und
  `context_servers` (Zed); JetBrains und Claude-Code-User-Scope geben ein
  Snippet bzw. den `claude mcp add`-Befehl aus.
- Flags: `--project`, `--print`, `--dry-run`, `--token`, `--api`.
- Token wird per Default nie im Klartext geschrieben (Env-/Input-Referenz oder
  Platzhalter mit Warnung); Schreibvorgänge sind ein idempotenter JSON-Merge,
  der vorhandene Fremd-Server erhält.

## 0.1.22 (2026-06-11)

**Discovery-Modus ohne Token (Introspection-fähig)**
- Ist KEIN Token konfiguriert, beantwortet `knowmind mcp` jetzt `initialize`,
  `tools/list` und `prompts/list` über die ÖFFENTLICHE Server-Discovery
  (`GET /api/mcp/v1` — liefert Name, Version und alle Tool-Definitionen ohne
  Auth). Vorher schlugen ohne Token ALLE Requests inkl. `initialize` mit
  `-32001` fehl — Verzeichnis-Crawler (z. B. Glama) konnten den Server nicht
  inspizieren.
- `tools/call` verlangt weiterhin einen Token und verweist klar auf
  `knowmind login`. Ein konfigurierter, aber ungültiger Token führt unverändert
  zum harten Verbindungsfehler (kein falsches „connected ✓").
- Neu: `Dockerfile` im Repo (node:20-alpine, `knowmind mcp` als Entrypoint) —
  für Container-basierte Inspection/Nutzung.

## 0.1.21 (2026-06-10)

**Bugfix: `knowmind init`-Recall-Hook funktioniert jetzt auf Windows**
- Der von `knowmind init --client claude-code` erzeugte Recall-Hook rief die Plattform
  bisher über einen Subprozess auf (`spawnSync("npx.cmd", …)`). Auf Windows mit Node
  ≥ 18.20.2/20.12/21.6/22 wirft das `EINVAL` (Node-Härtung CVE-2024-27980 gegen das
  direkte Spawnen von `.cmd`/`.bat` ohne Shell) — der Hook feuerte dort nie. Gefunden im
  echten Claude-Code-Realtest.
- Fix: Der Hook ruft die Plattform jetzt per **direktem HTTPS-Call** (`fetch` gegen
  `/api/mcp/v1`, `tools/call knowmind_recall`) auf — kein Subprozess, kein npx-Kaltstart
  (Timeout 6 s, schneller), und **keine Command-Injection** mehr, weil die Nutzer-Frage
  als JSON-Body statt als Shell-Argument übergeben wird. Token/apiUrl aus ENV oder
  `~/.knowmind/config.json`. Treffer werden lesbar verdichtet ausgegeben (Titel + Score +
  Auszug). Weiterhin fail-open (jeder Fehler/kein Token → exit 0). SSE- und Plain-JSON-
  Antworten werden robust geparst.

## 0.1.20 (2026-06-10)

**MCP-`instructions` erreichen jetzt den Client (initialize wird durchgereicht)**
- `knowmind mcp` beantwortete `initialize` bisher lokal und unterschlug damit das
  serverseitige `instructions`-Feld. Der Proxy fragt `initialize` nun beim Server an und
  übernimmt `serverInfo` (Name/Version aus zentraler Quelle), `capabilities` und
  `instructions` aus der Server-Antwort. Damit liest jeder MCP-Client beim Verbinden die
  Memory-First-Betriebsanweisung des Servers — der client-übergreifende Pflege-Hebel
  OHNE manuelles Setup. Bei Server-Fehler/Offline fällt der Proxy auf den lokalen Default
  zurück (Proxy-Charakter + Offline-Robustheit bleiben).
- Serverseitig (knowmind.de) liefert das `initialize`-Result jetzt ein `instructions`-Feld
  (Recall-First + proaktives Speichern) sowie `serverInfo.version` aus einer einzigen Quelle.

**Neuer Befehl: `knowmind init` — automatische Gedächtnis-Pflege einrichten**
- `knowmind init [--client claude-code|cursor|auto] [--dry-run]` richtet die
  Memory-First-Automatik im KI-Client des Nutzers ein, ohne manuelles Hook-Gefrickel.
  Client wird am Projekt-/Home-Verzeichnis erkannt (`.claude/`, `.cursor/`, `~/.codex/`)
  oder explizit gewählt.
- **Claude Code:** schreibt projektlokale Hooks (`UserPromptSubmit` → `knowmind_recall`
  vor jeder Frage; `Stop` → Capture-Reminder, der an `knowmind_store_memory` erinnert,
  wenn die Runde Sicherungswürdiges enthielt) + einen Memory-First-Block in `./CLAUDE.md`.
  Die Hooks reden gegen die Plattform (`npx knowmind search` / die MCP-Tools), nicht
  gegen lokale `.md`-Dateien.
- **Cursor:** schreibt `.cursor/rules/knowmind.mdc` (Memory-First-Regel, `alwaysApply`).
- **Claude Desktop / Codex / generisch:** kein Hook-Mechanismus — zeigt den
  Memory-First-Text zum manuellen Einfügen und benennt die Grenze (nur
  MCP-instructions + MCP-prompts wirken, keine harte Erzwingung).
- **Idempotent & nicht-destruktiv:** marker-/befehls-basierte Ersetzung
  (`<!-- BEGIN/END knowmind -->`); zweiter Lauf erzeugt keine Duplikate, fremde Dateien
  und Hooks bleiben unangetastet. `--dry-run` zeigt jede Aktion ohne zu schreiben.
- Tests in `src/init.test.js` (Idempotenz, Client-Erkennung, dry-run, Marker-Upsert).

## 0.1.19 (2026-06-10)

**CLI-Befehle repariert (search/stats/health/login)**
- `knowmind search`, `knowmind stats`, `knowmind health` und die Token-Verifikation in
  `knowmind login` riefen noch die alten Punkt-Tool-Namen (`knowmind.recall`, `knowmind.stats`,
  `knowmind.health`) auf — der Server kennt seit der MCP-Namensschema-Umstellung nur noch
  Unterstrich-Namen (`knowmind_recall`, …). Alle direkten Tool-Calls umgestellt; der
  `knowmind mcp`-Proxy war nicht betroffen (reicht seit 0.1.18 alles durch).

**Sync-Härtung**
- `knowmind sync` speichert das Manifest jetzt nach JEDEM erfolgreichen Upload statt in
  10er-Batches. Bricht der Prozess mitten im Lauf ab, gehen keine Manifest-Stände mehr
  verloren — identischer Inhalt wurde sonst beim nächsten Lauf endlos re-POSTet.
- Server-Antwort `unchanged:true` (sha-identischer Inhalt, historisch `duplicate:true`)
  wird in Manifest und Ausgabe sauber erkannt.

**Saubere Upload-Meldung**
- `knowmind upload` meldet bei unverändertem/dupliziertem Inhalt jetzt verständlich
  „Unverändert/Duplikat …" statt `undefined Chunks (Provider undefined)`.

**Doku**
- README: Tool-Liste auf die 11 Server-Tools aktualisiert (`knowmind_list_recent` ergänzt);
  `knowmind_upload_document` als Upsert-per-Titel beschrieben.

## 0.1.18 (2026-06-09)

**MCP-stdio als reiner Server-Proxy**
- `knowmind mcp` hält keine lokalen Tool-Definitionen mehr: `tools/list`, `tools/call`,
  `prompts/*` und alle weiteren Methoden werden 1:1 an den Remote-Endpoint
  (`/api/mcp/v1`) durchgereicht. Tool-Namen, Schemas und Safety-Annotations kommen
  direkt vom Server — eine Abweichung wie der Namens-Drift `knowmind.*` vs.
  `knowmind_*` (machte 0.1.17 gegen den aktualisierten Endpoint unbrauchbar) ist
  damit konstruktiv ausgeschlossen.
- `initialize` meldet die echte Paketversion; Notifications werden korrekt ignoriert.

## 0.1.17 (2026-06-08)

**Rechts-Korrekturen (nach anwaltlicher Vorprüfung)**
- Datenresidenz-Aussage korrigiert: keine widersprüchliche Stadt-Angabe mehr, und der absolute
  Satz „verlassen den deutschen Rechtsraum nicht" um den **Bring-your-own-Key-Vorbehalt** ergänzt
  (bei eigenen US-Anbieter-Schlüsseln kann ein Drittlandtransfer stattfinden).
- **High-Risk-Ausschluss** ergänzt: knowmind ist nicht für selbstfahrende Fahrzeuge, kritische
  Infrastruktur oder lebenserhaltende/medizinische Systeme bestimmt; Einsatz dort auf eigenes Risiko.

## 0.1.16 (2026-06-08)

**Positionierung + rechtliche Absicherung**
- „Das Agentengehirn aus Deutschland" als Positionierung in README + npm/Registry-Beschreibung
  (Server in Deutschland, Hetzner/Nürnberg).
- Volle **Apache-2.0-Lizenz** in `LICENSE` (vorher nur 17-Zeilen-Header-Stub ohne die bindenden
  Abschnitte 7 Disclaimer of Warranty + 8 Limitation of Liability).
- **Haftung & Nutzung**-Abschnitt im README: „AS IS" ohne Gewährleistung, Bring-your-own-Token,
  eigener Verbrauch/eigene Kosten, Verweis auf AGB/Datenschutz/AVV/Impressum von knowmind.de.

## 0.1.15 (2026-06-08)

**Marken-Namensraum**
- Repo in die Organisation `Schubeler-Consulting` verschoben; MCP-Registry-Namespace
  von `io.github.WhoSoEverM8/knowmind` auf `io.github.Schubeler-Consulting/knowmind`
  (saubere, firmenkonforme Schreibweise). `mcpName`, `server.json` und `repository`
  entsprechend angepasst.

## 0.1.14 (2026-06-08)

**MCP-Registry-Namespace**
- `mcpName` auf die korrekte, case-sensitive Schreibweise `io.github.WhoSoEverM8/knowmind`
  gesetzt (muss dem GitHub-Benutzernamen exakt entsprechen, sonst lehnt die offizielle
  MCP-Registry den Publish mit 403 ab).

## 0.1.13 (2026-06-08)

**Konsistenz**
- Der MCP-Server meldet im `initialize`-Handshake jetzt die echte Paketversion
  (`serverInfo.version` = `VERSION` aus package.json) statt eines hartcodierten,
  veralteten Werts. Damit sind npm-Version, Server-Selbstauskunft, Hermes-Pin und
  das `server.json` der MCP-Registry identisch — eine Quelle der Wahrheit.

## 0.1.12 (2026-06-08)

**MCP-Registry-Reife**
- `package.json` um `mcpName` (`io.github.whosoeverm8/knowmind`) und `repository`
  ergänzt — Voraussetzung für die offizielle MCP-Registry
  (registry.modelcontextprotocol.io) und damit für PulseMCP, Glama, die
  GitHub-MCP-Registry (VS Code/Cursor) u. a.
- `server.json` (MCP-Registry-Manifest, Schema 2025-12-11) hinzugefügt.

**Sync-Korrektur (war 0.1.11, nie publiziert)**
- `knowmind sync` ignoriert jetzt reine Index-/Navigationsdateien (`MEMORY.md`).
  Diese änderten sich bei jedem Memory-Write und legten beim Sync jedes Mal ein
  NEUES Dokument an (kein Replace) — bis zu 24 Versionen / 1224 Chunks (~38 % des
  Stores), die mit schwachen Einzeiler-Hooks die echten Detail-Dokumente aus dem
  Recall verdrängten. Index-Dateien werden nicht mehr synchronisiert.

## 0.1.10 (2026-05-22)

**Install-Sauberkeit**
- Deprecation-Warnung `boolean@3.2.0 is no longer supported` beim Install
  beseitigt. Ursache war `onnxruntime-node → global-agent@3.0.0 → boolean`.
  Per npm-`overrides` wird `global-agent@^4.1.3` erzwungen, das die
  veraltete `boolean`/`roarr`-Kette nicht mehr braucht. `npm install -g
  knowmind` läuft jetzt ohne Warnungen durch.

## 0.1.9 (2026-05-22)

**Neuer Befehl**
- `knowmind sync <dir>` synchronisiert einen lokalen Ordner mit dem
  Knowmind-Korpus. Idempotent über Content-Hash, Manifest in
  `<dir>/.knowmind-manifest.json`. Wiederholte Aufrufe übertragen nur das
  Delta. Optional `--ext .md,.txt`, `--verbose`, `--title-from-content`.

**Korrekturen**
- Upload-Fehlerpfad gehärtet: leere oder ungültige Server-Antworten werfen
  jetzt eine sprechende Fehlermeldung statt eines kryptischen
  „Unexpected end of JSON input" (siehe `src/client.js`).
- Sichtbare CLI-Hilfe enthält den neuen `sync`-Befehl.

**Bekannte Punkte**
- `--watch` für `sync` (Datei-Beobachter mit Live-Upload) ist vorgesehen,
  aber noch nicht implementiert.
