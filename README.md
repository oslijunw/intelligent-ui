# Intelligent UI

**English** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

Intelligent UI is a browser SDK for rendering model responses that mix Markdown, math, tables, SVG and interactive controls. A reader can move a slider while the rest of the answer is still streaming. Each message has its own state. The SDK includes a DIL compiler, 72 components, an isolated Worker runtime and an AppBlock sandbox.

[Download v0.1.0 with examples](https://github.com/oslijunw/intelligent-ui/releases/download/v0.1.0/intelligent-ui-0.1.0.zip) · [Release notes](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.1.0)

## Interactive examples

These eight examples use native DIL and simulated data. The screenshots show the original Chinese interface. Select a title to read the DIL source or an image to see it at full size.

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/district.dil">Stepped city blocks</a></strong><br>
      Edit buildings and compare development plans<br>
      <a href=".github/screenshots/district.png"><img src=".github/screenshots/district.png" alt="Stepped city blocks" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/transit.dil">Exoplanet transits</a></strong><br>
      Fit a light curve to observations<br>
      <a href=".github/screenshots/transit.png"><img src=".github/screenshots/transit.png" alt="Exoplanet transits" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/waves.dil">Two-source wave interference</a></strong><br>
      Move the probe and change the phase difference<br>
      <a href=".github/screenshots/waves.png"><img src=".github/screenshots/waves.png" alt="Two-source wave interference" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/microgrid.dil">Island microgrid</a></strong><br>
      Compare battery strategies over 24 hours<br>
      <a href=".github/screenshots/microgrid.png"><img src=".github/screenshots/microgrid.png" alt="Island microgrid" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/delivery.dil">Urban deliveries</a></strong><br>
      Close a warehouse and reroute orders<br>
      <a href=".github/screenshots/delivery.png"><img src=".github/screenshots/delivery.png" alt="Urban deliveries" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/arm.dil">Two-link robot arm</a></strong><br>
      Inspect collisions and try a detour<br>
      <a href=".github/screenshots/arm.png"><img src=".github/screenshots/arm.png" alt="Two-link robot arm" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/metro.dil">Metro timetable</a></strong><br>
      Compare how scheduling strategies absorb delays<br>
      <a href=".github/screenshots/metro.png"><img src=".github/screenshots/metro.png" alt="Metro timetable" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/factory.dil">Production line</a></strong><br>
      Make scheduling decisions over 12 rounds<br>
      <a href=".github/screenshots/factory.png"><img src=".github/screenshots/factory.png" alt="Production line" width="100%"></a>
    </td>
  </tr>
</table>

## Use the SDK in a browser

Use the prebuilt `dist/` directory from the ZIP. To build it from source, run `npm ci` and `npm run build` with Node.js 20 or later. Serve the files at `/dist/` on your site. This example calculates the total at ¥29 per person.

```html
<div id="answer"></div>
<script src="/dist/intelligent-ui.js"></script>
<script>
  const view = IntelligentUI.mount(document.getElementById('answer'));
  view.update({
    messageId: 'budget-1',
    text: `{@body const [n,setN]=DIL.useState(8)}
<card>
  <slider min={1} max={20} value={n} onChange={setN} label="People"/>
  <title>Total ¥{n * 29}</title>
</card>`,
    streaming: false
  });
</script>
```

## Stream a reply with ES modules

This version is available on GitHub Releases. It has not been published to npm. To use the package name below, run `npm pack` in the SDK repository and install the resulting archive in your application.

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

Pass the full text received so far to each `update`. Keep one view and message ID per response. When the stream ends, send one last update with `streaming: false`. Call `view.destroy()` when removing the message.

Add the [DIL prompt](prompts/intelligent-ui.md) to your model’s instructions. Your application chooses the model and transport. To restore interactions across page loads, save named state via `onStateChange` and pass it back as `initialState` when mounting.

## Entry points and documentation

| Entry point | Purpose |
| --- | --- |
| `@nousagent/intelligent-ui` | Main ES module and TypeScript declarations |
| `@nousagent/intelligent-ui/loader` | Lightweight content detection, Markdown reuse and lazy loading |
| `dist/intelligent-ui.js` | Browser global `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | Lightweight browser global `IntelligentUILoader` |
| `dist/manifest.json` | Component catalog, versions and hashed asset names generated by the build |

**Documentation in Simplified Chinese**

[DIL and browser API](docs/reference.md) · [State and attachments](docs/host.md) · [Sandbox and security](docs/security.md)

## Development and checks

```sh
npm run typecheck
npm test
npm pack --dry-run
```

The test command builds the SDK first. Vitest, jsdom and a Worker harness cover streaming, interaction, state restoration, media and sandbox messaging. The build writes to `.cache/` and `dist/` in this repository.

## Credits and licensing

This independent community project is unaffiliated with OpenAI. The DIL implementation extends the MIT-licensed [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo). See the [implementation history](vendor/dil/README.md), [upstream license](vendor/dil/LICENSE) and [KaTeX font notices](licenses/KaTeX-fonts.txt). The build collects third-party notices in `dist/LICENSES.txt`.

The project has not yet selected a public redistribution license for its original contributions. See [LICENSE](LICENSE).
