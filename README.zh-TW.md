# Intelligent UI

[English](README.md) · [简体中文](README.zh-CN.md) · **繁體中文** · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**讓使用者在模型產生回覆時，直接操作訊息中的介面。**

Intelligent UI 是聊天應用程式的瀏覽器 SDK。模型可以在同一條文字串流中輸出 Markdown 和互動元件。讀者能一邊閱讀，一邊調整參數、查看圖表或比較方案。

[下載 v0.2.2 瀏覽器版與範例](https://github.com/oslijunw/intelligent-ui/releases/download/v0.2.2/intelligent-ui-0.2.2.zip) · [版本說明](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.2.2) · TypeScript · ES Modules · [License](LICENSE)

[快速開始](#quick-start) · [時間軸](#timeline) · [物理實驗](#physics) · [串流整合](#stream) · [範例](#gallery) · [元件](#components) · [整合說明](#integration)

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/district.dil">階梯式街廓</a></strong><br>
      替選取的建築加一層，觀察容積率如何改變。<br>
      <a href=".github/screenshots/district.png"><img src=".github/screenshots/district.png" alt="階梯式街廓" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/transit.dil">系外行星凌日</a></strong><br>
      拖曳時間滑桿，查看行星位置和擬合殘差。<br>
      <a href=".github/screenshots/transit.png"><img src=".github/screenshots/transit.png" alt="系外行星凌日" width="100%"></a>
    </td>
  </tr>
</table>

這兩個範例都使用原生 DIL。點選標題可查看原始碼，點選圖片可放大。截圖保留簡體中文介面。

## 何時適合使用 Intelligent UI？

使用者請模型估算團體旅行費用。同行人數從 8 人改為 10 人時，如何得知新的總價？

| 輸出格式 | 使用者能做什麼 | 應用程式需要處理什麼 |
| --- | --- | --- |
| Markdown | 查看預先列出的費用表。 | 呈現文字和表格。 |
| 產生的 HTML + JS | 如果頁面提供人數輸入欄位，就能自行調整。 | 隔離程式碼、管理頁面生命週期，並將狀態傳回對話。 |
| Intelligent UI | 拖曳訊息裡的滑桿就能在本機重新計算，無需再次呼叫模型。 | 為每則訊息掛載一個檢視，決定要保存的狀態及允許的動作。 |

<a name="quick-start"></a>

## 在本機試用，無需模型

可直接使用 ZIP 檔中的 `dist/` 目錄。若要從原始碼建置，請使用 Node.js 20 或更新版本，依序執行 `npm ci` 和 `npm run build`。將產生的檔案部署到網站的 `/dist/` 路徑。以下範例以每人 ¥29 即時計算總價。

將以下程式碼儲存為與 `dist/` 同層的 `index.html`，透過 HTTP 提供該目錄。把人數從 8 調至 10，總價應從 ¥232 變為 ¥290。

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
  <slider min={1} max={20} value={n} onChange={setN} label="人數"/>
  <title>合計 ¥{n * 29}</title>
</card>`,
    streaming: false
  });
</script>
```

## 運作原理

DIL 在訊息裡描述元件、具名狀態和運算式。上例中反引號之間的文字對應模型輸出，外層的 JavaScript 由應用程式提供。

```mermaid
flowchart LR
  A["模型文字"] --> B["增量編譯"]
  B --> C["靜態內容"] --> E["訊息檢視"]
  B --> D["隔離的 Worker"] --> E
  E --> F["使用者操作"] --> D
```

<a name="stream"></a>

## 整合模型與串流回覆

將 [DIL 提示詞](prompts/intelligent-ui.md) 加入模型指令，請模型產生一張能調整人數的費用卡片。下方 ES 模組接受非同步可迭代物件，每次傳入已解碼的文字片段。模型金鑰請留在伺服器端。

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

每次呼叫 `update` 時傳入目前為止的完整文字。同一則回覆請沿用相同的實例與訊息 ID。串流結束時再呼叫一次 `update` 並傳入 `streaming: false`。移除訊息時呼叫 `view.destroy()`。

| 收到的內容 | 畫面呈現 |
| --- | --- |
| 完整段落 | 使用者可先閱讀內文。 |
| 尚未完整的元件 | 暫時隱藏未完成的標籤。 |
| 完整滑桿和狀態宣告 | 後續段落仍在產生時，就能操作滑桿。 |

<a name="timeline"></a>

## 用原生 DIL 示範幽靈塞車

[幽靈塞車](examples/phantom-traffic.dil) · 觀察第 15 至 20 秒。車輛向右行駛，紅色低速區卻往反方向移動。將車輛數從 22 減到 12，再比較同一時刻的畫面。

[![幽靈塞車](.github/screenshots/phantom-traffic.gif)](examples/phantom-traffic.dil)

解壓縮後，使用 Node.js 20 或更新版本執行 `node scripts/playground.mjs`，開啟[本機範例](http://127.0.0.1:4173/#phantom-traffic)。

每則訊息用一個 `<timeline>` 同步 SVG 與解說。`DIL.useTimeline()` 會傳回播放秒數。設定 `autoplay` 後會在串流結束時播放。停用 AppBlock 也可拖曳進度，播放時間不會寫入儲存的狀態。

```text
{@body const t = DIL.useTimeline()}
<svg viewBox="0 0 320 60">
  <circle cx={160-140*Math.cos(t*Math.PI/2)} cy={30} r={12} fill="#c97634"/>
</svg>
<timeline duration={4} fps={24} autoplay loop/>
```

<a name="physics"></a>

## 物理實驗

點選實驗名稱查看 DIL 原始碼。在 Playground 選擇實驗，拖曳時間軸，比較運動軌跡、曲線與公式。

### [質譜儀與同位素](examples/mass-spectrometer.dil)

先觀察兩束氖離子的落點，再單獨反轉電場。下方放大圖顯示兩個落點的位置，兩束都被攔截時會清空讀數。 [開啟本機質譜儀](http://127.0.0.1:4173/#mass-spectrometer)

[![質譜儀與同位素](.github/screenshots/mass-spectrometer.gif)](examples/mass-spectrometer.dil)

### 電磁學

在速度選擇器中分別反轉電場、磁場或電荷。將兩種場都設為零，觀察粒子是否維持等速度直線運動。

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/electric-field.dil">平行板電場反轉</a></strong><br>
      <a href=".github/screenshots/electric-field.gif"><img src=".github/screenshots/electric-field.gif" alt="平行板電場反轉" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/velocity-selector.dil">速度選擇器</a></strong><br>
      <a href=".github/screenshots/velocity-selector.gif"><img src=".github/screenshots/velocity-selector.gif" alt="速度選擇器" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/lorentz.dil">勞侖茲力</a></strong><br>
      <a href=".github/screenshots/lorentz.gif"><img src=".github/screenshots/lorentz.gif" alt="勞侖茲力" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/induction.dil">磁鐵穿過線圈</a></strong><br>
      <a href=".github/screenshots/induction.gif"><img src=".github/screenshots/induction.gif" alt="磁鐵穿過線圈" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/generator.dil">交流發電機</a></strong><br>
      <a href=".github/screenshots/generator.gif"><img src=".github/screenshots/generator.gif" alt="交流發電機" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/lc.dil">LC 自由振盪</a></strong><br>
      <a href=".github/screenshots/lc.gif"><img src=".github/screenshots/lc.gif" alt="LC 自由振盪" width="100%"></a>
    </td>
</tr>
</table>

### 力學

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/projectile.dil">斜拋運動</a></strong><br>
      <a href=".github/screenshots/projectile.gif"><img src=".github/screenshots/projectile.gif" alt="斜拋運動" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/incline.dil">斜面與靜摩擦</a></strong><br>
      <a href=".github/screenshots/incline.gif"><img src=".github/screenshots/incline.gif" alt="斜面與靜摩擦" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/collision.dil">小車碰撞</a></strong><br>
      <a href=".github/screenshots/collision.gif"><img src=".github/screenshots/collision.gif" alt="小車碰撞" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/pendulum.dil">單擺與雙擺</a></strong><br>
      <a href=".github/screenshots/pendulum.gif"><img src=".github/screenshots/pendulum.gif" alt="單擺與雙擺" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/resonance.dil">受迫振動與共振</a></strong><br>
      <a href=".github/screenshots/resonance.gif"><img src=".github/screenshots/resonance.gif" alt="受迫振動與共振" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/orbit.dil">重力軌道與逃逸</a></strong><br>
      <a href=".github/screenshots/orbit.gif"><img src=".github/screenshots/orbit.gif" alt="重力軌道與逃逸" width="100%"></a>
    </td>
</tr>
</table>

<a name="gallery"></a>

## 更多互動範例

ZIP 包含 22 個使用模擬資料的範例，提供[中文原始碼](examples)和[英文原始碼](examples/en)。

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/waves.dil">雙波源干涉</a></strong><br>
      移動探針並調整波源相位差<br>
      <a href=".github/screenshots/waves.png"><img src=".github/screenshots/waves.png" alt="雙波源干涉" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/microgrid.dil">離島微電網</a></strong><br>
      比較 24 小時的儲能策略<br>
      <a href=".github/screenshots/microgrid.png"><img src=".github/screenshots/microgrid.png" alt="離島微電網" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/delivery.dil">城市配送</a></strong><br>
      模擬倉庫停運並重新分配訂單<br>
      <a href=".github/screenshots/delivery.png"><img src=".github/screenshots/delivery.png" alt="城市配送" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/arm.dil">雙連桿機械手臂</a></strong><br>
      檢查碰撞並試算繞行路徑<br>
      <a href=".github/screenshots/arm.png"><img src=".github/screenshots/arm.png" alt="雙連桿機械手臂" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/metro.dil">捷運列車運行圖</a></strong><br>
      比較不同調度策略如何減少誤點<br>
      <a href=".github/screenshots/metro.png"><img src=".github/screenshots/metro.png" alt="捷運列車運行圖" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/factory.dil">彈性生產線</a></strong><br>
      模擬 12 回合的生產排程<br>
      <a href=".github/screenshots/factory.png"><img src=".github/screenshots/factory.png" alt="彈性生產線" width="100%"></a>
    </td>
  </tr>
</table>

<a name="components"></a>

## 原生元件

SDK 已註冊 73 個名稱，包含 SVG 圖元和相容的 HTML 標籤。完整清單請見[元件目錄](src/catalog.ts)。

- **版面**  `box` `column` `row` `grid` `grid-item` `card` `divider` `spacer` `text` `caption` `label` `bold` `code` `pre` `title` `icon` `badge` `link` `spinner`
- **輸入**  `button` `input` `textarea` `checkbox` `switch` `select` `segmented-control` `radio-group` `radio` `slider` `timeline` `form`
- **資料**  `table` `table-row` `table-cell` `list` `list-item` `progress` `chart` `pie-chart`
- **圖形**  `svg` `g` `rect` `circle` `ellipse` `line` `path` `polyline` `polygon` `svg-text` `tspan`
- **媒體與公式**  `image` `math` `audio` `video`
- **擴充**  `app` `AppBlock`
- **HTML**  `div` `span` `p` `b` `strong` `i` `em` `small` `sub` `sup` `br` `hr` `img` `a` `ul` `ol` `li`

<a name="integration"></a>

## 儲存和還原互動狀態

範例將快照保存在記憶體中，適合同一頁面內重新掛載。若要跨頁還原，請依使用者、對話與訊息保存快照，讀取完成後再掛載。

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

只會還原具名狀態。初始快照上限為 32 KiB。若需要復原操作，請自行在狀態中記錄歷程。

## 選擇擴充方式

表單、圖表與計算可使用原生 DIL。整合既有元件時，請註冊可信的 `renderers` 或 `apps`。自訂 HTML、CSS 和 JavaScript 可放在 `AppBlock` 的獨立沙箱 iframe，設定 `appBlocks: false` 即可停用。

## 按需載入與隔離

| 瀏覽器建置檔案 | 原始位元組 | gzip -9 後的位元組 |
| --- | --- | --- |
| `intelligent-ui-loader.js` | 4,878 | 2,499 |
| `intelligent-ui.js` | 1,082,889 | 479,069 |

數據來自本機建置的 v0.2.2 瀏覽器檔案。將累計文字交給 `inspectSource`，一般 Markdown 沿用現有的渲染器，遇到公式或 DIL 再載入完整 SDK。

```js
import { createLoader, inspectSource } from '/dist/intelligent-ui-loader.esm.js';

const runtime = createLoader(() => import('/dist/intelligent-ui.esm.js'));

export async function sdkFor(text) {
  if (inspectSource(text).kind === 'markdown') return null;
  return runtime.load();
}
```

請將模型輸出視為不可信的輸入。透過 `onAction` 檢查權限後再開啟連結或修改資料。確認 CSP 允許所需的 iframe 和 Worker，隔離環境無法使用時可設定 `mode: 'fallback'`。

## 常見問題

**需要特定模型嗎？**<br>
SDK 接收文字。請選擇能遵循 DIL 提示詞的模型，並以實際需求測試。

**需要前端框架嗎？**<br>
瀏覽器指令碼可直接掛載至 DOM 元素。若使用框架，請在卸載時呼叫 `destroy()`。

**可以從 npm 安裝嗎？**<br>
可下載發行檔案，或從儲存庫建置本機套件。

## 本機安裝與 API

目前可透過 GitHub Releases 下載，尚未發佈到 npm。若要使用下方的套件名稱，請先在 SDK 儲存庫執行 `npm pack`，再到應用程式專案中安裝產生的套件檔。

```sh
npm install /path/to/nousagent-intelligent-ui-0.2.2.tgz
```

| 進入點 | 用途 |
| --- | --- |
| `@nousagent/intelligent-ui` | ESM 主模組與 TypeScript 型別宣告 |
| `@nousagent/intelligent-ui/loader` | 輕量內容辨識、重用 Markdown 段落及延遲載入 |
| `dist/intelligent-ui.js` | 瀏覽器全域物件 `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | 輕量版瀏覽器全域物件 `IntelligentUILoader` |
| `dist/manifest.json` | 建置時產生的元件清單、版本與含雜湊值的資源檔名 |

**簡體中文文件**

[DIL 協定與瀏覽器 API](docs/reference.md) · [狀態與附件整合](docs/host.md) · [沙箱與安全界線](docs/security.md)

<details>
<summary>查看建置與驗證指令</summary>

```sh
npm ci
npm run typecheck
npm test
npm pack --dry-run
```

測試指令會先建置 SDK，再透過 Vitest、jsdom 與 Worker 測試工具驗證串流更新、互動、狀態還原、媒體及沙箱通訊。建置結果寫入儲存庫內的 `.cache/` 與 `dist/`。

</details>

## 來源與授權

本專案由社群獨立開發，與 OpenAI 無官方關係。DIL 以採用 MIT 授權的 [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo) 為基礎擴充。詳見[實作來源](vendor/dil/README.md)、[上游授權條款](vendor/dil/LICENSE)及 [KaTeX 字型聲明](licenses/KaTeX-fonts.txt)。建置時會將第三方聲明彙整至 `dist/LICENSES.txt`。

專案的原創部分尚未選定公開散布的授權條款，請參閱 [LICENSE](LICENSE)。
