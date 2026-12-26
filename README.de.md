# Intelligent UI

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · **Deutsch**

Intelligent UI ist ein Browser-SDK, das Markdown, Formeln, Tabellen, SVG und interaktive Bedienelemente in einer Modellantwort darstellt. Schon während die Antwort eintrifft, lässt sich ein Schieberegler bewegen. Jede Nachricht verwaltet ihren eigenen Zustand. Das SDK enthält einen DIL-Compiler, 72 Komponenten, eine isolierte Worker-Laufzeitumgebung und eine Sandbox für AppBlock.

[v0.1.0 mit Beispielen herunterladen](https://github.com/oslijunw/intelligent-ui/releases/download/v0.1.0/intelligent-ui-0.1.0.zip) · [Versionshinweise](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.1.0)

## Interaktive Beispiele

Alle acht Beispiele verwenden natives DIL und simulierte Daten. Die Screenshots zeigen die Oberfläche auf vereinfachtem Chinesisch. Ein Klick auf den Titel öffnet den DIL-Quelltext, ein Klick auf das Bild die Großansicht.

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/district.dil">Terrassenbebauung</a></strong><br>
      Baukörper bearbeiten und Entwürfe vergleichen<br>
      <a href=".github/screenshots/district.png"><img src=".github/screenshots/district.png" alt="Terrassenbebauung" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/transit.dil">Exoplanetentransit</a></strong><br>
      Eine Lichtkurve an Messdaten anpassen<br>
      <a href=".github/screenshots/transit.png"><img src=".github/screenshots/transit.png" alt="Exoplanetentransit" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/waves.dil">Interferenz zweier Wellen</a></strong><br>
      Messpunkt verschieben und Phasendifferenz einstellen<br>
      <a href=".github/screenshots/waves.png"><img src=".github/screenshots/waves.png" alt="Interferenz zweier Wellen" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/microgrid.dil">Inselstromnetz</a></strong><br>
      Speicherstrategien über 24 Stunden vergleichen<br>
      <a href=".github/screenshots/microgrid.png"><img src=".github/screenshots/microgrid.png" alt="Inselstromnetz" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/delivery.dil">Lieferverkehr in der Stadt</a></strong><br>
      Ein Lager schließen und Aufträge neu verteilen<br>
      <a href=".github/screenshots/delivery.png"><img src=".github/screenshots/delivery.png" alt="Lieferverkehr in der Stadt" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/arm.dil">Roboterarm mit zwei Gliedern</a></strong><br>
      Kollisionen erkennen und einen Umweg testen<br>
      <a href=".github/screenshots/arm.png"><img src=".github/screenshots/arm.png" alt="Roboterarm mit zwei Gliedern" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/metro.dil">U-Bahn-Fahrplan</a></strong><br>
      Strategien zum Abbau von Verspätungen vergleichen<br>
      <a href=".github/screenshots/metro.png"><img src=".github/screenshots/metro.png" alt="U-Bahn-Fahrplan" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/factory.dil">Fertigungslinie</a></strong><br>
      Die Produktion über 12 Runden planen<br>
      <a href=".github/screenshots/factory.png"><img src=".github/screenshots/factory.png" alt="Fertigungslinie" width="100%"></a>
    </td>
  </tr>
</table>

## Im Browser verwenden

Das ZIP-Archiv enthält das fertige Verzeichnis `dist/`. Für einen eigenen Build führen Sie mit Node.js ab Version 20 zuerst `npm ci` und dann `npm run build` aus. Stellen Sie die Dateien unter `/dist/` auf Ihrer Website bereit. Das Beispiel berechnet den Gesamtpreis bei 29 ¥ pro Person.

```html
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

## Antworten mit ES-Modulen fortlaufend anzeigen

Diese Version ist auf GitHub Releases verfügbar und wurde noch nicht auf npm veröffentlicht. Führen Sie `npm pack` im SDK-Repository aus und installieren Sie das erzeugte Archiv anschließend im Verzeichnis Ihrer Anwendung.

```sh
npm install /path/to/nousagent-intelligent-ui-0.1.0.tgz
```

```js
import { mount } from '@nousagent/intelligent-ui';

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

Ergänzen Sie die Modellanweisungen um den [DIL-Prompt](prompts/intelligent-ui.md). Ihre Anwendung bestimmt das Modell und den Transportweg. Um nach dem Neuladen den Zustand wiederherzustellen, speichern Sie benannte Zustände mit `onStateChange` und übergeben sie beim Einbinden als `initialState`.

## Einstiegspunkte und Dokumentation

| Einstiegspunkt | Verwendung |
| --- | --- |
| `@nousagent/intelligent-ui` | ES-Hauptmodul und TypeScript-Typdeklarationen |
| `@nousagent/intelligent-ui/loader` | Schlanke Inhaltserkennung, Wiederverwendung von Markdown und verzögertes Laden |
| `dist/intelligent-ui.js` | Globales Browserobjekt `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | Schlankes globales Browserobjekt `IntelligentUILoader` |
| `dist/manifest.json` | Beim Build erzeugter Komponentenkatalog mit Versionen und Dateinamen mit Hashwerten |

**Dokumentation auf vereinfachtem Chinesisch**

[DIL und Browser-API](docs/reference.md) · [Zustand und Anhänge](docs/host.md) · [Sandbox und Sicherheit](docs/security.md)

## Entwicklung und Tests

```sh
npm run typecheck
npm test
npm pack --dry-run
```

Der Testbefehl erstellt zuerst das SDK. Vitest, jsdom und eine Testumgebung für Worker prüfen Streaming, Interaktionen, die Wiederherstellung des Zustands, Medien und die Kommunikation mit der Sandbox. Der Build schreibt in die Verzeichnisse `.cache/` und `dist/` im Repository.

## Herkunft und Lizenzen

Dieses unabhängige Community-Projekt steht in keiner offiziellen Verbindung zu OpenAI. Die DIL-Implementierung erweitert das MIT-lizenzierte Projekt [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo). Weitere Informationen enthalten die [Entwicklungsgeschichte](vendor/dil/README.md), die [ursprüngliche Lizenz](vendor/dil/LICENSE) und die [Lizenzhinweise zu den KaTeX-Schriften](licenses/KaTeX-fonts.txt). Der Build fasst die Hinweise zu Drittanbietern in `dist/LICENSES.txt` zusammen.

Für die eigenen Beiträge des Projekts wurde noch keine Lizenz zur öffentlichen Weiterverbreitung gewählt. Siehe [LICENSE](LICENSE).
