# Intelligent UI

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · **Deutsch**

**Machen Sie KI-Antworten schon während der Ausgabe bedienbar.**

Intelligent UI ist ein Browser-SDK für Chat-Anwendungen. Das Modell liefert Markdown und interaktive Komponenten im selben Textstrom. Beim Lesen lassen sich Werte ändern, Diagramme erkunden und Szenarien vergleichen.

[v0.2.2 mit Beispielen herunterladen](https://github.com/oslijunw/intelligent-ui/releases/download/v0.2.2/intelligent-ui-0.2.2.zip) · [Versionshinweise](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.2.2) · TypeScript · ES Modules · [License](LICENSE)

[Schnellstart](#quick-start) · [Zeitachse](#timeline) · [Physikexperimente](#physics) · [Streaming](#stream) · [Beispiele](#gallery) · [Komponenten](#components) · [Integration](#integration)

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/district.dil">Terrassenbebauung</a></strong><br>
      Fügen Sie ein Stockwerk hinzu und beobachten Sie die Geschossflächenzahl.<br>
      <a href=".github/screenshots/en/district.png"><img src=".github/screenshots/en/district.png" alt="Terrassenbebauung" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/transit.dil">Exoplanetentransit</a></strong><br>
      Verschieben Sie den Zeitregler und prüfen Sie die Position des Planeten sowie das Residuum.<br>
      <a href=".github/screenshots/en/transit.png"><img src=".github/screenshots/en/transit.png" alt="Exoplanetentransit" width="100%"></a>
    </td>
  </tr>
</table>

Beide Beispiele verwenden natives DIL. Der Titel öffnet den Quelltext, das Bild die Großansicht.

## Wann lohnt sich Intelligent UI?

Jemand fragt nach den Kosten einer Reise für acht Personen. Was passiert, wenn die Gruppe auf zehn wächst?

| Format | Möglichkeiten für Leser | Aufgaben der Anwendung |
| --- | --- | --- |
| Markdown | Eine Kostentabelle lesen. | Text und Tabelle darstellen. |
| Generiertes HTML und JS | Die Personenzahl ändern, falls die Seite das vorsieht. | Code isolieren, den Lebenszyklus verwalten und den Zustand an den Chat übergeben. |
| Intelligent UI | Den Regler verschieben und die Summe lokal ohne weiteren Modellaufruf berechnen. | Eine Ansicht pro Nachricht einbinden und Zustände sowie erlaubte Aktionen festlegen. |

<a name="quick-start"></a>

## Ohne Modell ausprobieren

Das ZIP-Archiv enthält das fertige Verzeichnis `dist/`. Für einen eigenen Build führen Sie mit Node.js ab Version 20 zuerst `npm ci` und dann `npm run build` aus. Stellen Sie die Dateien unter `/dist/` auf Ihrer Website bereit. Das Beispiel berechnet den Gesamtpreis bei 29 ¥ pro Person.

Speichern Sie den Code als `index.html` neben `dist/` und stellen Sie das Verzeichnis per HTTP bereit. Ändern Sie die Personenzahl von 8 auf 10. Der Gesamtpreis steigt von 232 ¥ auf 290 ¥.

```html
<!doctype html>
<meta charset="utf-8">
<div id="answer"></div>
<script src="/dist/intelligent-ui.js"></script>
<script>
  const view = IntelligentUI.mount(document.getElementById('answer'));
  view.update({
    messageId: 'budget-1',
    text: `{@body const [n,setN]=DIL.useState(8)}
<card>
  <slider min={1} max={20} value={n} onChange={setN} label="Personen"/>
  <title>Gesamt ¥{n * 29}</title>
</card>`,
    streaming: false
  });
</script>
```

## Funktionsweise

DIL beschreibt Komponenten, benannte Zustände und Ausdrücke in der Nachricht. Der Text zwischen den Backticks ist die Modellausgabe. Das umgebende JavaScript gehört zu Ihrer Anwendung.

```mermaid
flowchart LR
  A["Modelltext"] --> B["Inkrementeller Compiler"]
  B --> C["Statische Inhalte"] --> E["Nachrichtenansicht"]
  B --> D["Isolierter Worker"] --> E
  E --> F["Benutzereingabe"] --> D
```

<a name="stream"></a>

## Modell anbinden und Antworten streamen

Ergänzen Sie die Anweisungen um den [DIL-Prompt](prompts/intelligent-ui.md) und fragen Sie nach einem Kostenrechner mit einstellbarer Personenzahl. Übergeben Sie dem ES-Modul ein asynchrones Iterable mit dekodierten Textabschnitten. API-Schlüssel bleiben auf dem Server.

```js
import { mount } from '/dist/intelligent-ui.esm.js';

export async function showReply(element, id, chunks) {
  const view = mount(element);
  let text = '';
  for await (const chunk of chunks) {
    text += chunk;
    view.update({ messageId: id, text, streaming: true });
  }
  view.update({ messageId: id, text, streaming: false });
  return view;
}
```

Übergeben Sie bei jedem Aufruf von `update` den gesamten bisher empfangenen Text. Verwenden Sie für dieselbe Antwort dieselbe Instanz und Nachrichten-ID. Rufen Sie am Ende des Streams ein letztes Mal `update` mit `streaming: false` auf. Rufen Sie beim Entfernen der Nachricht `view.destroy()` auf.

| Empfangener Inhalt | Anzeige |
| --- | --- |
| Vollständiger Absatz | Der Text ist lesbar. |
| Unvollständige Komponente | Unfertige Tags bleiben verborgen. |
| Regler und Zustandsdeklaration | Der Regler ist während der weiteren Ausgabe bedienbar. |

<a name="timeline"></a>

## Einen Stau aus dem Nichts mit nativem DIL zeigen

[Phantomstau](examples/en/phantom-traffic.dil) · Beobachten Sie die Sekunden 15 bis 20. Die Autos fahren nach rechts, während sich der rote Bereich in die Gegenrichtung bewegt. Reduzieren Sie die Anzahl von 22 auf 12 Autos und vergleichen Sie denselben Zeitpunkt.

[![Phantomstau](.github/screenshots/en/phantom-traffic.gif)](examples/en/phantom-traffic.dil)

Entpacken Sie die ZIP-Datei, führen Sie mit Node.js 20 oder neuer `node scripts/playground.mjs` aus und öffnen Sie die [lokale Demo](http://127.0.0.1:4173/#phantom-traffic).

Eine `<timeline>` pro Nachricht synchronisiert SVG und Text. `DIL.useTimeline()` liefert die Position in Sekunden. Mit `autoplay` beginnt die Wiedergabe nach Ende des Streams. Der Zeitregler funktioniert auch bei deaktiviertem AppBlock. Die Wiedergabeposition wird nicht gespeichert.

```text
{@body const t = DIL.useTimeline()}
<svg viewBox="0 0 320 60">
  <circle cx={160-140*Math.cos(t*Math.PI/2)} cy={30} r={12} fill="#c97634"/>
</svg>
<timeline duration={4} fps={24} autoplay loop/>
```

<a name="physics"></a>

## Physikexperimente

Öffnen Sie ein Experiment und kopieren Sie den DIL-Quelltext in den Playground. Verschieben Sie den Zeitregler, um Bahn, Kurven und Formeln zu vergleichen.

### [Massenspektrometer](examples/en/mass-spectrometer.dil)

Beobachten Sie die Trennung der beiden Neonstrahlen und kehren Sie dann nur das elektrische Feld um. Die Detailansicht zeigt beide Auftreffpunkte und blendet die Messwerte aus, wenn beide Strahlen blockiert sind. [Lokales Massenspektrometer öffnen](http://127.0.0.1:4173/#mass-spectrometer)

[![Massenspektrometer](.github/screenshots/en/mass-spectrometer.gif)](examples/en/mass-spectrometer.dil)

### Elektromagnetismus

Kehren Sie beim Geschwindigkeitsfilter elektrisches Feld, Magnetfeld und Ladung einzeln um. Schalten Sie beide Felder aus, um die gleichförmige Bewegung zu prüfen.

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/electric-field.dil">Feldumkehr zwischen zwei Platten</a></strong><br>
      <a href=".github/screenshots/en/electric-field.gif"><img src=".github/screenshots/en/electric-field.gif" alt="Feldumkehr zwischen zwei Platten" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/velocity-selector.dil">Geschwindigkeitsfilter</a></strong><br>
      <a href=".github/screenshots/en/velocity-selector.gif"><img src=".github/screenshots/en/velocity-selector.gif" alt="Geschwindigkeitsfilter" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/lorentz.dil">Lorentzkraft</a></strong><br>
      <a href=".github/screenshots/en/lorentz.gif"><img src=".github/screenshots/en/lorentz.gif" alt="Lorentzkraft" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/induction.dil">Magnet und Spule</a></strong><br>
      <a href=".github/screenshots/en/induction.gif"><img src=".github/screenshots/en/induction.gif" alt="Magnet und Spule" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/generator.dil">Wechselstromgenerator</a></strong><br>
      <a href=".github/screenshots/en/generator.gif"><img src=".github/screenshots/en/generator.gif" alt="Wechselstromgenerator" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/lc.dil">LC-Schwingkreis</a></strong><br>
      <a href=".github/screenshots/en/lc.gif"><img src=".github/screenshots/en/lc.gif" alt="LC-Schwingkreis" width="100%"></a>
    </td>
</tr>
</table>

### Mechanik

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/projectile.dil">Schräger Wurf</a></strong><br>
      <a href=".github/screenshots/en/projectile.gif"><img src=".github/screenshots/en/projectile.gif" alt="Schräger Wurf" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/incline.dil">Schiefe Ebene und Reibung</a></strong><br>
      <a href=".github/screenshots/en/incline.gif"><img src=".github/screenshots/en/incline.gif" alt="Schiefe Ebene und Reibung" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/collision.dil">Wagenstoß</a></strong><br>
      <a href=".github/screenshots/en/collision.gif"><img src=".github/screenshots/en/collision.gif" alt="Wagenstoß" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/pendulum.dil">Einfach- und Doppelpendel</a></strong><br>
      <a href=".github/screenshots/en/pendulum.gif"><img src=".github/screenshots/en/pendulum.gif" alt="Einfach- und Doppelpendel" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/resonance.dil">Erzwungene Schwingung und Resonanz</a></strong><br>
      <a href=".github/screenshots/en/resonance.gif"><img src=".github/screenshots/en/resonance.gif" alt="Erzwungene Schwingung und Resonanz" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/orbit.dil">Umlaufbahn und Fluchtgeschwindigkeit</a></strong><br>
      <a href=".github/screenshots/en/orbit.gif"><img src=".github/screenshots/en/orbit.gif" alt="Umlaufbahn und Fluchtgeschwindigkeit" width="100%"></a>
    </td>
</tr>
</table>

<a name="gallery"></a>

## Weitere interaktive Beispiele

Die ZIP-Datei enthält 22 Beispiele mit simulierten Daten auf [Englisch](examples/en) und [Chinesisch](examples).

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/waves.dil">Interferenz zweier Wellen</a></strong><br>
      Messpunkt verschieben und Phasendifferenz einstellen<br>
      <a href=".github/screenshots/en/waves.png"><img src=".github/screenshots/en/waves.png" alt="Interferenz zweier Wellen" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/microgrid.dil">Inselstromnetz</a></strong><br>
      Speicherstrategien über 24 Stunden vergleichen<br>
      <a href=".github/screenshots/en/microgrid.png"><img src=".github/screenshots/en/microgrid.png" alt="Inselstromnetz" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/delivery.dil">Lieferverkehr in der Stadt</a></strong><br>
      Ein Lager schließen und Aufträge neu verteilen<br>
      <a href=".github/screenshots/en/delivery.png"><img src=".github/screenshots/en/delivery.png" alt="Lieferverkehr in der Stadt" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/arm.dil">Roboterarm mit zwei Gliedern</a></strong><br>
      Kollisionen erkennen und einen Umweg testen<br>
      <a href=".github/screenshots/en/arm.png"><img src=".github/screenshots/en/arm.png" alt="Roboterarm mit zwei Gliedern" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/metro.dil">U-Bahn-Fahrplan</a></strong><br>
      Strategien zum Abbau von Verspätungen vergleichen<br>
      <a href=".github/screenshots/en/metro.png"><img src=".github/screenshots/en/metro.png" alt="U-Bahn-Fahrplan" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/factory.dil">Fertigungslinie</a></strong><br>
      Die Produktion über 12 Runden planen<br>
      <a href=".github/screenshots/en/factory.png"><img src=".github/screenshots/en/factory.png" alt="Fertigungslinie" width="100%"></a>
    </td>
  </tr>
</table>

<a name="components"></a>

## Native Komponenten

Der [Katalog](src/catalog.ts) umfasst 73 registrierte Namen einschließlich SVG-Grundformen und kompatibler HTML-Tags.

- **Layout**  `box` `column` `row` `grid` `grid-item` `card` `divider` `spacer` `text` `caption` `label` `bold` `code` `pre` `title` `icon` `badge` `link` `spinner`
- **Eingaben**  `button` `input` `textarea` `checkbox` `switch` `select` `segmented-control` `radio-group` `radio` `slider` `timeline` `form`
- **Daten**  `table` `table-row` `table-cell` `list` `list-item` `progress` `chart` `pie-chart`
- **Grafik**  `svg` `g` `rect` `circle` `ellipse` `line` `path` `polyline` `polygon` `svg-text` `tspan`
- **Medien und Formeln**  `image` `math` `audio` `video`
- **Erweiterungen**  `app` `AppBlock`
- **HTML**  `div` `span` `p` `b` `strong` `i` `em` `small` `sub` `sup` `br` `hr` `img` `a` `ul` `ol` `li`

<a name="integration"></a>

## Zustand speichern und wiederherstellen

Dieses Beispiel hält den Zustand beim erneuten Einbinden im Arbeitsspeicher. Für eine Wiederherstellung nach dem Neuladen speichern Sie ihn pro Nutzer, Gespräch und Nachricht und lesen ihn vor dem Einbinden ein.

```js
import { mount } from '/dist/intelligent-ui.esm.js';

const snapshots = new Map();

export function restoreMessage(element, messageId, text) {
  const view = mount(element, {
    initialState: snapshots.get(messageId),
    onStateChange({ state, signal }) {
      if (!signal.aborted) snapshots.set(messageId, state);
    }
  });
  view.update({ messageId, text, streaming: false });
  return view;
}
```

Nur benannte Zustände werden wiederhergestellt. Der Anfangszustand ist auf 32 KiB begrenzt. Für eine Rückgängig-Funktion speichern Sie den Verlauf explizit.

## Erweiterungen wählen

Nutzen Sie natives DIL für Bedienelemente, Diagramme und Berechnungen. Binden Sie vorhandene Komponenten über vertrauenswürdige `renderers` oder `apps` ein. `AppBlock` führt HTML, CSS und JavaScript in einem isolierten iframe aus. Mit `appBlocks: false` deaktivieren Sie diese Funktion.

## Laden und Isolation

| Browserdatei | Bytes | Bytes mit gzip -9 |
| --- | --- | --- |
| `intelligent-ui-loader.js` | 4,878 | 2,499 |
| `intelligent-ui.js` | 1,082,889 | 479,069 |

Lokale Messungen der v0.2.2. Prüfen Sie den bisherigen Text mit `inspectSource`. Behalten Sie Ihren Markdown-Renderer und laden Sie das vollständige SDK erst bei Formeln oder DIL.

```js
import { createLoader, inspectSource } from '/dist/intelligent-ui-loader.esm.js';

const runtime = createLoader(() => import('/dist/intelligent-ui.esm.js'));

export async function sdkFor(text) {
  if (inspectSource(text).kind === 'markdown') return null;
  return runtime.load();
}
```

Behandeln Sie die Modellausgabe als nicht vertrauenswürdig. Prüfen Sie vor dem Öffnen von Links oder Ändern von Daten die Berechtigungen in `onAction`. Testen Sie Ihre CSP mit iframes und Workern. Falls keine Isolation möglich ist, nutzen Sie `mode: 'fallback'`.

## Häufige Fragen

**Brauche ich ein bestimmtes Modell?**<br>
Das SDK verarbeitet Text. Testen Sie eigene Anfragen mit einem Modell, das den DIL-Anweisungen folgen kann.

**Brauche ich ein Framework?**<br>
Das Skript lässt sich direkt in ein DOM-Element einbinden. Rufen Sie im Framework beim Entfernen `destroy()` auf.

**Kann ich das SDK über npm installieren?**<br>
Nutzen Sie das ZIP-Archiv oder erstellen Sie ein lokales Paket aus dem Repository.

## Lokales Paket und API

Diese Version ist auf GitHub Releases verfügbar und wurde noch nicht auf npm veröffentlicht. Führen Sie `npm pack` im SDK-Repository aus und installieren Sie das erzeugte Archiv anschließend im Verzeichnis Ihrer Anwendung.

```sh
npm install /path/to/nousagent-intelligent-ui-0.2.2.tgz
```

| Einstiegspunkt | Verwendung |
| --- | --- |
| `@nousagent/intelligent-ui` | ES-Hauptmodul und TypeScript-Typdeklarationen |
| `@nousagent/intelligent-ui/loader` | Schlanke Inhaltserkennung, Wiederverwendung von Markdown und verzögertes Laden |
| `dist/intelligent-ui.js` | Globales Browserobjekt `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | Schlankes globales Browserobjekt `IntelligentUILoader` |
| `dist/manifest.json` | Beim Build erzeugter Komponentenkatalog mit Versionen und Dateinamen mit Hashwerten |

**Dokumentation auf vereinfachtem Chinesisch**

[DIL und Browser-API](docs/reference.md) · [Zustand und Anhänge](docs/host.md) · [Sandbox und Sicherheit](docs/security.md)

<details>
<summary>Befehle für Build und Überprüfung anzeigen</summary>

```sh
npm ci
npm run typecheck
npm test
npm pack --dry-run
```

Der Testbefehl erstellt zuerst das SDK. Vitest, jsdom und eine Testumgebung für Worker prüfen Streaming, Interaktionen, die Wiederherstellung des Zustands, Medien und die Kommunikation mit der Sandbox. Der Build schreibt in die Verzeichnisse `.cache/` und `dist/` im Repository.

</details>

## Herkunft und Lizenzen

Dieses unabhängige Community-Projekt steht in keiner offiziellen Verbindung zu OpenAI. Die DIL-Implementierung erweitert das MIT-lizenzierte Projekt [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo). Weitere Informationen enthalten die [Entwicklungsgeschichte](vendor/dil/README.md), die [ursprüngliche Lizenz](vendor/dil/LICENSE) und die [Lizenzhinweise zu den KaTeX-Schriften](licenses/KaTeX-fonts.txt). Der Build fasst die Hinweise zu Drittanbietern in `dist/LICENSES.txt` zusammen.

Für die eigenen Beiträge des Projekts wurde noch keine Lizenz zur öffentlichen Weiterverbreitung gewählt. Siehe [LICENSE](LICENSE).
