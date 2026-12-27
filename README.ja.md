# Intelligent UI

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · **日本語** · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**AI の回答が届いている間に、メッセージの中で操作を始められます。**

Intelligent UI はチャットアプリ向けのブラウザー SDK です。モデルは Markdown と対話型コンポーネントを同じテキストストリームに出力します。読みながら値を変え、グラフを調べ、条件を比較できます。

[サンプル付きの v0.2.2 をダウンロード](https://github.com/oslijunw/intelligent-ui/releases/download/v0.2.2/intelligent-ui-0.2.2.zip) · [リリースノート](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.2.2) · TypeScript · ES Modules · [License](LICENSE)

[クイックスタート](#quick-start) · [タイムライン](#timeline) · [物理実験](#physics) · [ストリーミング](#stream) · [サンプル](#gallery) · [コンポーネント](#components) · [連携の手引き](#integration)

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/district.dil">階段状の街区</a></strong><br>
      建物を 1 階増やして容積率の変化を確認します。<br>
      <a href=".github/screenshots/en/district.png"><img src=".github/screenshots/en/district.png" alt="階段状の街区" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/transit.dil">系外惑星のトランジット</a></strong><br>
      時刻を変えて惑星の位置と残差を調べます。<br>
      <a href=".github/screenshots/en/transit.png"><img src=".github/screenshots/en/transit.png" alt="系外惑星のトランジット" width="100%"></a>
    </td>
  </tr>
</table>

どちらもネイティブ DIL で動作します。タイトルからソースを開き、画像をクリックすると拡大できます。

## Intelligent UI が役立つ場面

グループ旅行の費用を質問した後、人数が 8 人から 10 人に変わったらどうしますか？

| 形式 | 利用者の操作 | アプリ側の処理 |
| --- | --- | --- |
| Markdown | 費用の一覧を読む。 | 文章や表を表示する。 |
| 生成した HTML + JS | ページに入力欄があれば人数を変更できる。 | コードの隔離、画面の管理、チャットへの状態の受け渡しを行う。 |
| Intelligent UI | メッセージのスライダーを動かすと、モデルを再度呼び出さずに合計が変わる。 | メッセージごとにビューを作り、保存する状態と許可する操作を選ぶ。 |

<a name="quick-start"></a>

## モデルなしで試す

ZIP に含まれるビルド済みの `dist/` を使用できます。ソースからビルドする場合は、Node.js 20 以降で `npm ci`、`npm run build` の順に実行してください。ファイルをサイトの `/dist/` で配信します。以下の例では 1 人あたり ¥29 で合計を計算します。

以下を `dist/` と同じ階層に `index.html` として保存し、HTTP で配信します。人数を 8 から 10 にすると、合計が ¥232 から ¥290 に変わります。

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
  <slider min={1} max={20} value={n} onChange={setN} label="人数"/>
  <title>合計 ¥{n * 29}</title>
</card>`,
    streaming: false
  });
</script>
```

## 仕組み

DIL はメッセージにコンポーネント、名前付き状態、式を記述します。上の例でバッククォートの内側がモデルの出力で、外側の JavaScript はアプリのコードです。

```mermaid
flowchart LR
  A["モデルの出力"] --> B["増分コンパイル"]
  B --> C["静的な内容"] --> E["メッセージ画面"]
  B --> D["隔離された Worker"] --> E
  E --> F["ユーザー操作"] --> D
```

<a name="stream"></a>

## モデルとストリーミングの連携

モデルの指示に [DIL プロンプト](prompts/intelligent-ui.md)を追加し、人数を変更できる料金計算機を依頼します。次の ES モジュールにデコード済みのテキスト断片を返す非同期イテラブルを渡します。API キーはサーバーで管理します。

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

毎回 `update` に受信済みの全文を渡し、同じ回答には同じインスタンスとメッセージ ID を使います。受信が終わったら最後に `streaming: false` で更新します。メッセージを削除するときは `view.destroy()` を呼び出します。

| 受信内容 | 画面の動作 |
| --- | --- |
| 完成した段落 | 先に本文を読めます。 |
| 未完成のコンポーネント | 未完成のタグは表示しません。 |
| スライダーと状態宣言 | 後続の文章を受信中でも操作できます。 |

<a name="timeline"></a>

## DIL で自然渋滞を再現する

[自然渋滞](examples/en/phantom-traffic.dil) · 15 秒から 20 秒までの動きを見てください。車は右に進みますが、赤い低速区間は左に移動します。台数を 22 台から 12 台に減らして同じ時刻を比較できます。

[![自然渋滞](.github/screenshots/en/phantom-traffic.gif)](examples/en/phantom-traffic.dil)

ZIP を展開し、Node.js 20 以降で `node scripts/playground.mjs` を実行して[ローカルデモ](http://127.0.0.1:4173/#phantom-traffic)を開きます。

メッセージごとに 1 つの `<timeline>` で SVG と解説を同期します。`DIL.useTimeline()` は再生位置を秒単位で返します。`autoplay` を指定するとストリーミング終了後に再生します。AppBlock を無効にしてもシークでき、再生位置は保存されません。

```text
{@body const t = DIL.useTimeline()}
<svg viewBox="0 0 320 60">
  <circle cx={160-140*Math.cos(t*Math.PI/2)} cy={30} r={12} fill="#c97634"/>
</svg>
<timeline duration={4} fps={24} autoplay loop/>
```

<a name="physics"></a>

## 物理実験

実験名を選ぶと DIL ソースが開きます。Playground に貼り付け、時間軸を動かして軌道、グラフ、式を比較できます。

### [質量分析計](examples/en/mass-spectrometer.dil)

ネオンイオンの二つのビームが分離する様子を観察し、電場だけを反転させてください。下の拡大図に到達位置が表示され、両方が遮られると値が消えます。 [ローカルで質量分析計を開く](http://127.0.0.1:4173/#mass-spectrometer)

[![質量分析計](.github/screenshots/en/mass-spectrometer.gif)](examples/en/mass-spectrometer.dil)

### 電磁気学

速度選別器で電場、磁場、電荷の符号をそれぞれ反転します。両方の場をゼロにして等速直線運動を確認してください。

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/electric-field.dil">平行板の電場反転</a></strong><br>
      <a href=".github/screenshots/en/electric-field.gif"><img src=".github/screenshots/en/electric-field.gif" alt="平行板の電場反転" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/velocity-selector.dil">速度選別器</a></strong><br>
      <a href=".github/screenshots/en/velocity-selector.gif"><img src=".github/screenshots/en/velocity-selector.gif" alt="速度選別器" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/lorentz.dil">ローレンツ力</a></strong><br>
      <a href=".github/screenshots/en/lorentz.gif"><img src=".github/screenshots/en/lorentz.gif" alt="ローレンツ力" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/induction.dil">磁石とコイル</a></strong><br>
      <a href=".github/screenshots/en/induction.gif"><img src=".github/screenshots/en/induction.gif" alt="磁石とコイル" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/generator.dil">交流発電機</a></strong><br>
      <a href=".github/screenshots/en/generator.gif"><img src=".github/screenshots/en/generator.gif" alt="交流発電機" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/lc.dil">LC 振動</a></strong><br>
      <a href=".github/screenshots/en/lc.gif"><img src=".github/screenshots/en/lc.gif" alt="LC 振動" width="100%"></a>
    </td>
</tr>
</table>

### 力学

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/projectile.dil">斜方投射</a></strong><br>
      <a href=".github/screenshots/en/projectile.gif"><img src=".github/screenshots/en/projectile.gif" alt="斜方投射" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/incline.dil">斜面と摩擦</a></strong><br>
      <a href=".github/screenshots/en/incline.gif"><img src=".github/screenshots/en/incline.gif" alt="斜面と摩擦" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/collision.dil">台車の衝突</a></strong><br>
      <a href=".github/screenshots/en/collision.gif"><img src=".github/screenshots/en/collision.gif" alt="台車の衝突" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/pendulum.dil">単振り子と二重振り子</a></strong><br>
      <a href=".github/screenshots/en/pendulum.gif"><img src=".github/screenshots/en/pendulum.gif" alt="単振り子と二重振り子" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/resonance.dil">強制振動と共振</a></strong><br>
      <a href=".github/screenshots/en/resonance.gif"><img src=".github/screenshots/en/resonance.gif" alt="強制振動と共振" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/orbit.dil">軌道と脱出速度</a></strong><br>
      <a href=".github/screenshots/en/orbit.gif"><img src=".github/screenshots/en/orbit.gif" alt="軌道と脱出速度" width="100%"></a>
    </td>
</tr>
</table>

<a name="gallery"></a>

## その他の操作例

ZIP には模擬データを使った 22 例の[英語版](examples/en)と[中国語版](examples)が入っています。

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/waves.dil">2 つの波源による干渉</a></strong><br>
      観測点を移動し、波源の位相差を調整<br>
      <a href=".github/screenshots/en/waves.png"><img src=".github/screenshots/en/waves.png" alt="2 つの波源による干渉" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/microgrid.dil">離島のマイクログリッド</a></strong><br>
      24 時間の蓄電池の運用方針を比較<br>
      <a href=".github/screenshots/en/microgrid.png"><img src=".github/screenshots/en/microgrid.png" alt="離島のマイクログリッド" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/delivery.dil">都市内配送</a></strong><br>
      倉庫の稼働を停止し、注文を再配分<br>
      <a href=".github/screenshots/en/delivery.png"><img src=".github/screenshots/en/delivery.png" alt="都市内配送" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/arm.dil">2 リンクロボットアーム</a></strong><br>
      衝突を検出し、迂回経路を検討<br>
      <a href=".github/screenshots/en/arm.png"><img src=".github/screenshots/en/arm.png" alt="2 リンクロボットアーム" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/metro.dil">地下鉄の運行ダイヤ</a></strong><br>
      運行計画ごとに遅延の回復状況を比較<br>
      <a href=".github/screenshots/en/metro.png"><img src=".github/screenshots/en/metro.png" alt="地下鉄の運行ダイヤ" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/factory.dil">生産ライン</a></strong><br>
      全 12 ラウンドで生産計画を調整<br>
      <a href=".github/screenshots/en/factory.png"><img src=".github/screenshots/en/factory.png" alt="生産ライン" width="100%"></a>
    </td>
  </tr>
</table>

<a name="components"></a>

## ネイティブコンポーネント

SVG の基本図形や HTML 互換タグを含む 73 個の名前を登録しています。[一覧](src/catalog.ts)をご覧ください。

- **レイアウト**  `box` `column` `row` `grid` `grid-item` `card` `divider` `spacer` `text` `caption` `label` `bold` `code` `pre` `title` `icon` `badge` `link` `spinner`
- **入力**  `button` `input` `textarea` `checkbox` `switch` `select` `segmented-control` `radio-group` `radio` `slider` `timeline` `form`
- **データ**  `table` `table-row` `table-cell` `list` `list-item` `progress` `chart` `pie-chart`
- **図形**  `svg` `g` `rect` `circle` `ellipse` `line` `path` `polyline` `polygon` `svg-text` `tspan`
- **メディアと数式**  `image` `math` `audio` `video`
- **拡張**  `app` `AppBlock`
- **HTML**  `div` `span` `p` `b` `strong` `i` `em` `small` `sub` `sup` `br` `hr` `img` `a` `ul` `ol` `li`

<a name="integration"></a>

## 状態の保存と復元

この例はメモリに状態を保存します。再読み込み後に復元する場合は、利用者・会話・メッセージ別に保存し、マウント前に読み込みます。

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

復元対象は名前付き状態です。初期状態は最大 32 KiB です。取り消しには履歴を明示的に保存します。

## 拡張方法

入力、グラフ、計算にはネイティブ DIL を使用します。既存の機能には信頼できる `renderers` や `apps` を登録します。`AppBlock` は独自の HTML、CSS、JavaScript を別のサンドボックス iframe 内で実行します。`appBlocks: false` で無効化できます。

## 遅延読み込みと隔離

| ブラウザー版 | バイト数 | gzip -9 後のバイト数 |
| --- | --- | --- |
| `intelligent-ui-loader.js` | 4,878 | 2,499 |
| `intelligent-ui.js` | 1,082,889 | 479,069 |

ローカルでビルドした v0.2.2 の測定値です。受信済みの全文を `inspectSource` で判定し、Markdown には既存のレンダラーを使い、数式や DIL が現れたら SDK 本体を読み込みます。

```js
import { createLoader, inspectSource } from '/dist/intelligent-ui-loader.esm.js';

const runtime = createLoader(() => import('/dist/intelligent-ui.esm.js'));

export async function sdkFor(text) {
  if (inspectSource(text).kind === 'markdown') return null;
  return runtime.load();
}
```

モデル出力を信頼せず、リンクを開く前やデータを書き換える前に `onAction` で権限を確認します。CSP が iframe と Worker を許可するか検証し、隔離できない場合は `mode: 'fallback'` を使用します。

## よくある質問

**特定のモデルが必要ですか？**<br>
SDK はテキストを受け取ります。DIL の指示に従えるモデルを選び、実際の質問で試してください。

**フレームワークは必要ですか？**<br>
DOM 要素に直接マウントできます。フレームワークを使う場合はアンマウント時に `destroy()` を呼び出します。

**npm からインストールできますか？**<br>
リリースの ZIP またはローカルで作成したパッケージを使用します。

## ローカルパッケージと API

このバージョンは GitHub Releases で配布しており、npm には未公開です。SDK リポジトリで `npm pack` を実行してから、アプリのディレクトリで生成されたパッケージをインストールします。

```sh
npm install /path/to/nousagent-intelligent-ui-0.2.2.tgz
```

| エントリーポイント | 用途 |
| --- | --- |
| `@nousagent/intelligent-ui` | メインの ES モジュールと TypeScript 型宣言 |
| `@nousagent/intelligent-ui/loader` | 軽量なコンテンツ判定、Markdown の再利用、遅延読み込み |
| `dist/intelligent-ui.js` | ブラウザーのグローバル変数 `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | 軽量版のグローバル変数 `IntelligentUILoader` |
| `dist/manifest.json` | ビルド時に生成されるコンポーネント一覧、バージョン、ハッシュ付きのファイル名 |

**中国語（簡体字）の資料**

[DIL とブラウザー API](docs/reference.md) · [状態と添付ファイル](docs/host.md) · [サンドボックスとセキュリティ](docs/security.md)

<details>
<summary>ビルドと検証のコマンドを表示</summary>

```sh
npm ci
npm run typecheck
npm test
npm pack --dry-run
```

テストコマンドは最初に SDK をビルドし、Vitest、jsdom、Worker 用のテスト環境でストリーミング、操作、状態の復元、メディア、サンドボックス通信を検証します。出力先はリポジトリ内の `.cache/` と `dist/` です。

</details>

## 出典とライセンス

本プロジェクトはコミュニティが独立して開発しており、OpenAI との公式な関係はありません。DIL は MIT ライセンスの [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo) を拡張したものです。[実装の経緯](vendor/dil/README.md)、[元のライセンス](vendor/dil/LICENSE)、[KaTeX フォントのライセンス表記](licenses/KaTeX-fonts.txt)をご覧ください。ビルド時に第三者の権利表記を `dist/LICENSES.txt` にまとめます。

本プロジェクト独自のコードには、一般向けの再配布ライセンスがまだ設定されていません。[LICENSE](LICENSE) をご覧ください。
