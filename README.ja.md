# Intelligent UI

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · **日本語** · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

Intelligent UI は、モデルの回答に含まれる Markdown、数式、表、SVG、操作可能なコンポーネントを表示するブラウザー向け SDK です。回答の生成中でもスライダーを動かせます。状態はメッセージごとに管理します。 SDK には DIL コンパイラー、72 種類のコンポーネント、分離された Worker 実行環境、AppBlock サンドボックスが含まれます。

[サンプル付きの v0.1.0 をダウンロード](https://github.com/oslijunw/intelligent-ui/releases/download/v0.1.0/intelligent-ui-0.1.0.zip) · [リリースノート](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.1.0)

## 操作例

8 つのサンプルはすべてネイティブ DIL と模擬データを使用しています。画面は中国語（簡体字）です。タイトルを選ぶと DIL のソースが開き、画像を選ぶと拡大表示できます。

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/district.dil">階段状の街区</a></strong><br>
      建物の形を編集して設計案を比較<br>
      <a href=".github/screenshots/district.png"><img src=".github/screenshots/district.png" alt="階段状の街区" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/transit.dil">系外惑星のトランジット</a></strong><br>
      観測データに光度曲線を当てはめる<br>
      <a href=".github/screenshots/transit.png"><img src=".github/screenshots/transit.png" alt="系外惑星のトランジット" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/waves.dil">2 つの波源による干渉</a></strong><br>
      観測点を移動し、波源の位相差を調整<br>
      <a href=".github/screenshots/waves.png"><img src=".github/screenshots/waves.png" alt="2 つの波源による干渉" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/microgrid.dil">離島のマイクログリッド</a></strong><br>
      24 時間の蓄電池の運用方針を比較<br>
      <a href=".github/screenshots/microgrid.png"><img src=".github/screenshots/microgrid.png" alt="離島のマイクログリッド" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/delivery.dil">都市内配送</a></strong><br>
      倉庫の稼働を停止し、注文を再配分<br>
      <a href=".github/screenshots/delivery.png"><img src=".github/screenshots/delivery.png" alt="都市内配送" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/arm.dil">2 リンクロボットアーム</a></strong><br>
      衝突を検出し、迂回経路を検討<br>
      <a href=".github/screenshots/arm.png"><img src=".github/screenshots/arm.png" alt="2 リンクロボットアーム" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/metro.dil">地下鉄の運行ダイヤ</a></strong><br>
      運行計画ごとに遅延の回復状況を比較<br>
      <a href=".github/screenshots/metro.png"><img src=".github/screenshots/metro.png" alt="地下鉄の運行ダイヤ" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/factory.dil">生産ライン</a></strong><br>
      全 12 ラウンドで生産計画を調整<br>
      <a href=".github/screenshots/factory.png"><img src=".github/screenshots/factory.png" alt="生産ライン" width="100%"></a>
    </td>
  </tr>
</table>

## ブラウザーでの使い方

ZIP に含まれるビルド済みの `dist/` を使用できます。ソースからビルドする場合は、Node.js 20 以降で `npm ci`、`npm run build` の順に実行してください。ファイルをサイトの `/dist/` で配信します。以下の例では 1 人あたり ¥29 で合計を計算します。

```html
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

## ES モジュールで回答をストリーミング表示する

このバージョンは GitHub Releases で配布しており、npm には未公開です。SDK リポジトリで `npm pack` を実行してから、アプリのディレクトリで生成されたパッケージをインストールします。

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

毎回 `update` に受信済みの全文を渡し、同じ回答には同じインスタンスとメッセージ ID を使います。受信が終わったら最後に `streaming: false` で更新します。メッセージを削除するときは `view.destroy()` を呼び出します。

モデルの指示に [DIL プロンプト](prompts/intelligent-ui.md)を加えます。モデルと通信方法はアプリ側で選択できます。再読み込み後に操作状態を復元するには、`onStateChange` で名前付きの状態を保存し、マウント時に `initialState` として渡します。

## エントリーポイントと資料

| エントリーポイント | 用途 |
| --- | --- |
| `@nousagent/intelligent-ui` | メインの ES モジュールと TypeScript 型宣言 |
| `@nousagent/intelligent-ui/loader` | 軽量なコンテンツ判定、Markdown の再利用、遅延読み込み |
| `dist/intelligent-ui.js` | ブラウザーのグローバル変数 `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | 軽量版のグローバル変数 `IntelligentUILoader` |
| `dist/manifest.json` | ビルド時に生成されるコンポーネント一覧、バージョン、ハッシュ付きのファイル名 |

**中国語（簡体字）の資料**

[DIL とブラウザー API](docs/reference.md) · [状態と添付ファイル](docs/host.md) · [サンドボックスとセキュリティ](docs/security.md)

## 開発と検証

```sh
npm run typecheck
npm test
npm pack --dry-run
```

テストコマンドは最初に SDK をビルドし、Vitest、jsdom、Worker 用のテスト環境でストリーミング、操作、状態の復元、メディア、サンドボックス通信を検証します。出力先はリポジトリ内の `.cache/` と `dist/` です。

## 出典とライセンス

本プロジェクトはコミュニティが独立して開発しており、OpenAI との公式な関係はありません。DIL は MIT ライセンスの [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo) を拡張したものです。[実装の経緯](vendor/dil/README.md)、[元のライセンス](vendor/dil/LICENSE)、[KaTeX フォントのライセンス表記](licenses/KaTeX-fonts.txt)をご覧ください。ビルド時に第三者の権利表記を `dist/LICENSES.txt` にまとめます。

本プロジェクト独自のコードには、一般向けの再配布ライセンスがまだ設定されていません。[LICENSE](LICENSE) をご覧ください。
