# Intelligent UI

**English** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**Turn a streaming AI response into an interface people can use.**

Intelligent UI is a browser SDK for chat apps. The model writes Markdown and interactive components in one text stream. Readers can change a value, explore a chart or compare scenarios while the answer is still arriving.

[Download v0.2.2 with examples](https://github.com/oslijunw/intelligent-ui/releases/download/v0.2.2/intelligent-ui-0.2.2.zip) · [Release notes](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.2.2) · TypeScript · ES Modules · [License](LICENSE)

[Tampermonkey](#userscript) · [Quick start](#quick-start) · [Timeline](#timeline) · [Physics labs](#physics) · [Streaming](#stream) · [Examples](#gallery) · [Components](#components) · [Integration notes](#integration)

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/district.dil">Stepped city blocks</a></strong><br>
      Add a floor and watch the floor area ratio change.<br>
      <a href=".github/screenshots/en/district.png"><img src=".github/screenshots/en/district.png" alt="Stepped city blocks" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/transit.dil">Exoplanet transits</a></strong><br>
      Move the time slider to inspect the planet’s position and the fit residual.<br>
      <a href=".github/screenshots/en/transit.png"><img src=".github/screenshots/en/transit.png" alt="Exoplanet transits" width="100%"></a>
    </td>
  </tr>
</table>

Both examples run entirely in native DIL. Select a title for the source or an image for a larger view.

## Why use Intelligent UI?

A user asks what a group trip will cost. What happens when the group grows from eight people to ten?

| Format | What the reader can do | What the app provides |
| --- | --- | --- |
| Markdown | Read a table of estimated costs. | Render the text and tables. |
| Generated HTML + JS | Change the group size if the generated page implements it. | Isolate the code, manage its lifecycle and bridge state back to chat. |
| Intelligent UI | Move a slider in the message. The total changes locally without another model call. | Mount one view per message and choose which state and actions to keep. |

<a name="userscript"></a>

## Use Intelligent UI on a chat website

1. With Tampermonkey enabled, [install the userscript](https://raw.githubusercontent.com/oslijunw/intelligent-ui/main/userscript/intelligent-ui.user.js). Reload the chat page.
2. Start a conversation and ask for a trip budget with a group-size slider. The first message includes the [DIL prompt](prompts/intelligent-ui.md) and a code-fence rule. The website receives this text even when the script folds it on screen.
3. Move the slider to recalculate locally. A follow-up button fills the composer so you can review the text and current selection before sending.

The script includes the SDK. It needs no API key or local server. It enables adapters for DeepSeek, ChatGPT, Claude, Gemini, Doubao, Kimi, Qwen, Yuanbao, Zhipu, Grok and Perplexity. On other HTTP(S) sites, enable it from the Tampermonkey menu. Site preferences and conversation markers are stored locally. Editor changes, input limits and site security policies can affect compatibility. The original code remains available.

The userscript and [layout declaration support](docs/reference.md) are available on `main`. To build the [script](userscript/) from the repository, run these commands with Node.js 20 or later.

```sh
npm ci
npm run build
node scripts/build_userscript.mjs
node --test tests/userscript.test.cjs
```

<a name="quick-start"></a>

## Try it without a model

Use the prebuilt `dist/` directory from the ZIP. To build it from source, run `npm ci` and `npm run build` with Node.js 20 or later. Serve the files at `/dist/` on your site. This example calculates the total at ¥29 per person.

Save this as `index.html` beside `dist/` and serve the directory over HTTP. Move the slider from 8 to 10. The total should change from ¥232 to ¥290.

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
  <slider min={1} max={20} value={n} onChange={setN} label="People"/>
  <title>Total ¥{n * 29}</title>
</card>`,
    streaming: false
  });
</script>
```

## How it works

DIL is the part of the message that describes components, named state and expressions. The text inside the backticks above is the model output. The surrounding JavaScript belongs to your app.

```mermaid
flowchart LR
  A["Model text"] --> B["Incremental compiler"]
  B --> C["Static content"] --> E["Message view"]
  B --> D["Isolated Worker"] --> E
  E --> F["User input"] --> D
```

<a name="stream"></a>

## Connect a model and stream its reply

Add the [DIL prompt](prompts/intelligent-ui.md) to your model instructions. Ask for a cost calculator with an adjustable group size. Pass an async iterable of decoded text chunks to this ES module. Keep API credentials on the server.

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

Pass the full text received so far to each `update`. Keep one view and message ID per response. When the stream ends, send one last update with `streaming: false`. Call `view.destroy()` when removing the message.

| Incoming text | What appears |
| --- | --- |
| A complete paragraph | The reader can start reading. |
| An unfinished component | The SDK holds incomplete markup back. |
| A complete slider and its state | The reader can interact while later paragraphs arrive. |

<a name="timeline"></a>

## Animate a traffic jam with native DIL

[Phantom traffic jam](examples/en/phantom-traffic.dil) · Watch seconds 15–20. The cars move to the right while the red patch travels the other way. Reduce the count from 22 cars to 12 and compare the same instant.

[![Phantom traffic jam](.github/screenshots/en/phantom-traffic.gif)](examples/en/phantom-traffic.dil)

Unzip the release, run `node scripts/playground.mjs` with Node.js 20 or later and open the [local demo](http://127.0.0.1:4173/#phantom-traffic). Paste the [English example](examples/en/phantom-traffic.dil) into the editor for English captions.

One `<timeline>` per message drives both SVG and captions. `DIL.useTimeline()` returns seconds. Playback starts after streaming when `autoplay` is set. Seeking works with `appBlocks: false` and playback time stays out of saved state.

```text
{@body const t = DIL.useTimeline()}
<svg viewBox="0 0 320 60">
  <circle cx={160-140*Math.cos(t*Math.PI/2)} cy={30} r={12} fill="#c97634"/>
</svg>
<timeline duration={4} fps={24} autoplay loop/>
```

<a name="physics"></a>

## Physics labs

Select an experiment for its DIL source. In the Playground, switch to the matching experiment or paste the English source. The graphs, equations and animation share one clock.

### [Mass spectrometer](examples/en/mass-spectrometer.dil)

Watch the two neon beams separate, then reverse the electric field. The detector detail shows each arrival position and clears when both beams are blocked. [Open the mass spectrometer](http://127.0.0.1:4173/#mass-spectrometer)

[![Mass spectrometer](.github/screenshots/en/mass-spectrometer.gif)](examples/en/mass-spectrometer.dil)

### Electromagnetism

In the velocity selector, reverse the electric field, magnetic field or charge separately. Set both fields to zero to check straight-line motion.

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/electric-field.dil">Parallel plates and field reversal</a></strong><br>
      <a href=".github/screenshots/en/electric-field.gif"><img src=".github/screenshots/en/electric-field.gif" alt="Parallel plates and field reversal" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/velocity-selector.dil">Velocity selector</a></strong><br>
      <a href=".github/screenshots/en/velocity-selector.gif"><img src=".github/screenshots/en/velocity-selector.gif" alt="Velocity selector" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/lorentz.dil">Lorentz force</a></strong><br>
      <a href=".github/screenshots/en/lorentz.gif"><img src=".github/screenshots/en/lorentz.gif" alt="Lorentz force" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/induction.dil">Magnet through a coil</a></strong><br>
      <a href=".github/screenshots/en/induction.gif"><img src=".github/screenshots/en/induction.gif" alt="Magnet through a coil" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/generator.dil">AC generator</a></strong><br>
      <a href=".github/screenshots/en/generator.gif"><img src=".github/screenshots/en/generator.gif" alt="AC generator" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/lc.dil">LC oscillations</a></strong><br>
      <a href=".github/screenshots/en/lc.gif"><img src=".github/screenshots/en/lc.gif" alt="LC oscillations" width="100%"></a>
    </td>
</tr>
</table>

### Mechanics

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/projectile.dil">Projectile range</a></strong><br>
      <a href=".github/screenshots/en/projectile.gif"><img src=".github/screenshots/en/projectile.gif" alt="Projectile range" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/incline.dil">Incline and friction</a></strong><br>
      <a href=".github/screenshots/en/incline.gif"><img src=".github/screenshots/en/incline.gif" alt="Incline and friction" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/collision.dil">Cart collisions</a></strong><br>
      <a href=".github/screenshots/en/collision.gif"><img src=".github/screenshots/en/collision.gif" alt="Cart collisions" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/pendulum.dil">Single and double pendulums</a></strong><br>
      <a href=".github/screenshots/en/pendulum.gif"><img src=".github/screenshots/en/pendulum.gif" alt="Single and double pendulums" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/resonance.dil">Driven oscillation and resonance</a></strong><br>
      <a href=".github/screenshots/en/resonance.gif"><img src=".github/screenshots/en/resonance.gif" alt="Driven oscillation and resonance" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/orbit.dil">Orbits and escape</a></strong><br>
      <a href=".github/screenshots/en/orbit.gif"><img src=".github/screenshots/en/orbit.gif" alt="Orbits and escape" width="100%"></a>
    </td>
</tr>
</table>

<a name="gallery"></a>

## More interactive examples

The ZIP includes all 22 examples in [English](examples/en) and [Chinese](examples). They use simulated data.

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/waves.dil">Two-source wave interference</a></strong><br>
      Move the probe and change the phase difference<br>
      <a href=".github/screenshots/en/waves.png"><img src=".github/screenshots/en/waves.png" alt="Two-source wave interference" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/microgrid.dil">Island microgrid</a></strong><br>
      Compare battery strategies over 24 hours<br>
      <a href=".github/screenshots/en/microgrid.png"><img src=".github/screenshots/en/microgrid.png" alt="Island microgrid" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/delivery.dil">Urban deliveries</a></strong><br>
      Close a warehouse and reroute orders<br>
      <a href=".github/screenshots/en/delivery.png"><img src=".github/screenshots/en/delivery.png" alt="Urban deliveries" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/arm.dil">Two-link robot arm</a></strong><br>
      Inspect collisions and try a detour<br>
      <a href=".github/screenshots/en/arm.png"><img src=".github/screenshots/en/arm.png" alt="Two-link robot arm" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/metro.dil">Metro timetable</a></strong><br>
      Compare how scheduling strategies absorb delays<br>
      <a href=".github/screenshots/en/metro.png"><img src=".github/screenshots/en/metro.png" alt="Metro timetable" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/factory.dil">Production line</a></strong><br>
      Make scheduling decisions over 12 rounds<br>
      <a href=".github/screenshots/en/factory.png"><img src=".github/screenshots/en/factory.png" alt="Production line" width="100%"></a>
    </td>
  </tr>
</table>

<a name="components"></a>

## Native components

73 registered names, including SVG primitives and HTML aliases. See the [catalog](src/catalog.ts) for the full list.

- **Layout**  `box` `column` `row` `grid` `grid-item` `card` `divider` `spacer` `text` `caption` `label` `bold` `code` `pre` `title` `icon` `badge` `link` `spinner`
- **Inputs**  `button` `input` `textarea` `checkbox` `switch` `select` `segmented-control` `radio-group` `radio` `slider` `timeline` `form`
- **Data**  `table` `table-row` `table-cell` `list` `list-item` `progress` `chart` `pie-chart`
- **Graphics**  `svg` `g` `rect` `circle` `ellipse` `line` `path` `polyline` `polygon` `svg-text` `tspan`
- **Media and math**  `image` `math` `audio` `video`
- **Extensions**  `app` `AppBlock`
- **HTML**  `div` `span` `p` `b` `strong` `i` `em` `small` `sub` `sup` `br` `hr` `img` `a` `ul` `ol` `li`

<a name="integration"></a>

## Save and restore interactions

This example keeps snapshots in memory across remounts. To survive a reload, persist them by user, conversation and message, then load the snapshot before mounting.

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

Only named state is restored. The initial snapshot is limited to 32 KiB. Store undo history explicitly if you need it.

## Choose an extension

Use native DIL for controls, charts and calculations. Register trusted `renderers` or `apps` for existing product components. Use `AppBlock` for custom HTML, CSS and JavaScript in a separate sandboxed iframe. Set `appBlocks: false` to disable it.

## Loading and isolation

| Browser build | Raw bytes | gzip -9 (bytes) |
| --- | --- | --- |
| `intelligent-ui-loader.js` | 4,878 | 2,499 |
| `intelligent-ui.js` | 1,082,889 | 479,069 |

Measured locally on the v0.2.2 browser files. Use `inspectSource` on accumulated text to keep plain Markdown in your existing renderer. Load the full SDK when math or DIL first appears.

```js
import { createLoader, inspectSource } from '/dist/intelligent-ui-loader.esm.js';

const runtime = createLoader(() => import('/dist/intelligent-ui.esm.js'));

export async function sdkFor(text) {
  if (inspectSource(text).kind === 'markdown') return null;
  return runtime.load();
}
```

Treat model output as untrusted. Check permissions in `onAction` before opening links or changing data. Test your CSP with frames and Workers. Use `mode: 'fallback'` when isolation is unavailable.

## FAQ

**Do I need a particular model?**<br>
The SDK consumes text. Choose a model that can follow the DIL prompt and test it with your own requests.

**Do I need a framework?**<br>
The browser script mounts into a DOM element. In a framework, call `destroy()` on unmount.

**Can I install it from npm?**<br>
Use the release ZIP or build a local package from the repository.

## Local package and API

This version is available on GitHub Releases. It has not been published to npm. To use the package name below, run `npm pack` in the SDK repository and install the resulting archive in your application.

```sh
npm install /path/to/nousagent-intelligent-ui-0.2.2.tgz
```

| Entry point | Purpose |
| --- | --- |
| `@nousagent/intelligent-ui` | Main ES module and TypeScript declarations |
| `@nousagent/intelligent-ui/loader` | Lightweight content detection, Markdown reuse and lazy loading |
| `dist/intelligent-ui.js` | Browser global `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | Lightweight browser global `IntelligentUILoader` |
| `dist/manifest.json` | Component catalog, versions and hashed asset names generated by the build |

**Documentation in Simplified Chinese**

[DIL and browser API](docs/reference.md) · [State and attachments](docs/host.md) · [Sandbox and security](docs/security.md)

<details>
<summary>Show build and verification commands</summary>

```sh
npm ci
npm run typecheck
npm test
npm pack --dry-run
```

The test command builds the SDK first. Vitest, jsdom and a Worker harness cover streaming, interaction, state restoration, media and sandbox messaging. The build writes to `.cache/` and `dist/` in this repository.

</details>

## Credits and licensing

This independent community project is unaffiliated with OpenAI. The DIL implementation extends the MIT-licensed [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo). See the [implementation history](vendor/dil/README.md), [upstream license](vendor/dil/LICENSE) and [KaTeX font notices](licenses/KaTeX-fonts.txt). The build collects third-party notices in `dist/LICENSES.txt`.

The project has not yet selected a public redistribution license for its original contributions. See [LICENSE](LICENSE).
