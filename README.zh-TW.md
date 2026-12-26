# Intelligent UI

[English](README.md) · [简体中文](README.zh-CN.md) · **繁體中文** · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

Intelligent UI 是一套瀏覽器 SDK，能在同一則模型回覆中呈現 Markdown、數學公式、表格、SVG 與互動元件。回覆還在產生時，讀者就能拖曳滑桿。每則訊息各自管理狀態。 SDK 內含 DIL 編譯器、72 個元件、隔離的 Worker 執行環境及 AppBlock 沙箱。

[下載 v0.1.0 瀏覽器版與範例](https://github.com/oslijunw/intelligent-ui/releases/download/v0.1.0/intelligent-ui-0.1.0.zip) · [版本說明](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.1.0)

## 互動範例

八個範例均使用原生 DIL 和模擬資料，截圖保留簡體中文介面。點選標題可查看 DIL 原始碼，點選截圖可查看大圖。

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/district.dil">階梯式街廓</a></strong><br>
      編輯建築量體並比較設計方案<br>
      <a href=".github/screenshots/district.png"><img src=".github/screenshots/district.png" alt="階梯式街廓" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/transit.dil">系外行星凌日</a></strong><br>
      以觀測資料擬合光變曲線<br>
      <a href=".github/screenshots/transit.png"><img src=".github/screenshots/transit.png" alt="系外行星凌日" width="100%"></a>
    </td>
  </tr>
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

## 在瀏覽器中使用

可直接使用 ZIP 檔中的 `dist/` 目錄。若要從原始碼建置，請使用 Node.js 20 或更新版本，依序執行 `npm ci` 和 `npm run build`。將產生的檔案部署到網站的 `/dist/` 路徑。以下範例以每人 ¥29 即時計算總價。

```html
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

## 使用 ES 模組呈現串流回覆

目前可透過 GitHub Releases 下載，尚未發佈到 npm。若要使用下方的套件名稱，請先在 SDK 儲存庫執行 `npm pack`，再到應用程式專案中安裝產生的套件檔。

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

每次呼叫 `update` 時傳入目前為止的完整文字。同一則回覆請沿用相同的實例與訊息 ID。串流結束時再呼叫一次 `update` 並傳入 `streaming: false`。移除訊息時呼叫 `view.destroy()`。

將 [DIL 提示詞](prompts/intelligent-ui.md) 加入模型指令。應用程式可自行選擇模型與傳輸方式。若要在重新載入頁面後還原互動，可透過 `onStateChange` 儲存具名狀態，再於掛載時透過 `initialState` 傳回。

## 進入點與文件

| 進入點 | 用途 |
| --- | --- |
| `@nousagent/intelligent-ui` | ESM 主模組與 TypeScript 型別宣告 |
| `@nousagent/intelligent-ui/loader` | 輕量內容辨識、重用 Markdown 段落及延遲載入 |
| `dist/intelligent-ui.js` | 瀏覽器全域物件 `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | 輕量版瀏覽器全域物件 `IntelligentUILoader` |
| `dist/manifest.json` | 建置時產生的元件清單、版本與含雜湊值的資源檔名 |

**簡體中文文件**

[DIL 協定與瀏覽器 API](docs/reference.md) · [狀態與附件整合](docs/host.md) · [沙箱與安全界線](docs/security.md)

## 開發與驗證

```sh
npm run typecheck
npm test
npm pack --dry-run
```

測試指令會先建置 SDK，再透過 Vitest、jsdom 與 Worker 測試工具驗證串流更新、互動、狀態還原、媒體及沙箱通訊。建置結果寫入儲存庫內的 `.cache/` 與 `dist/`。

## 來源與授權

本專案由社群獨立開發，與 OpenAI 無官方關係。DIL 以採用 MIT 授權的 [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo) 為基礎擴充。詳見[實作來源](vendor/dil/README.md)、[上游授權條款](vendor/dil/LICENSE)及 [KaTeX 字型聲明](licenses/KaTeX-fonts.txt)。建置時會將第三方聲明彙整至 `dist/LICENSES.txt`。

專案的原創部分尚未選定公開散布的授權條款，請參閱 [LICENSE](LICENSE)。
