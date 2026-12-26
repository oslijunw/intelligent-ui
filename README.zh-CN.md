# Intelligent UI

[English](README.md) · **简体中文** · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

Intelligent UI 是一款浏览器 SDK，可在同一条模型回复中渲染 Markdown、数学公式、表格、SVG 和交互控件。即使回复还在生成，读者也可以拖动滑块。每条消息独立管理自己的状态。 SDK 内置 DIL 编译器、72 个组件、隔离的 Worker 运行时和 AppBlock 沙箱。

[下载 v0.1.0 浏览器构建与示例](https://github.com/oslijunw/intelligent-ui/releases/download/v0.1.0/intelligent-ui-0.1.0.zip) · [版本说明](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.1.0)

## 交互示例

八个示例均使用原生 DIL 和模拟数据。点击标题查看 DIL 源码，点击截图查看大图。

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/district.dil">退台街区</a></strong><br>
      编辑建筑体块并比较方案<br>
      <a href=".github/screenshots/district.png"><img src=".github/screenshots/district.png" alt="退台街区" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/transit.dil">系外行星凌星</a></strong><br>
      用观测数据拟合光变曲线<br>
      <a href=".github/screenshots/transit.png"><img src=".github/screenshots/transit.png" alt="系外行星凌星" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/waves.dil">双源水波干涉</a></strong><br>
      移动探针并改变波源相位差<br>
      <a href=".github/screenshots/waves.png"><img src=".github/screenshots/waves.png" alt="双源水波干涉" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/microgrid.dil">海岛微电网</a></strong><br>
      对比 24 小时储能策略<br>
      <a href=".github/screenshots/microgrid.png"><img src=".github/screenshots/microgrid.png" alt="海岛微电网" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/delivery.dil">城市配送</a></strong><br>
      模拟仓库停运与订单重新分配<br>
      <a href=".github/screenshots/delivery.png"><img src=".github/screenshots/delivery.png" alt="城市配送" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/arm.dil">双连杆机械臂</a></strong><br>
      检查碰撞并试算绕行点<br>
      <a href=".github/screenshots/arm.png"><img src=".github/screenshots/arm.png" alt="双连杆机械臂" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/metro.dil">地铁运行图</a></strong><br>
      对比不同调度策略下的晚点恢复情况<br>
      <a href=".github/screenshots/metro.png"><img src=".github/screenshots/metro.png" alt="地铁运行图" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/factory.dil">柔性产线</a></strong><br>
      推演 12 轮生产调度<br>
      <a href=".github/screenshots/factory.png"><img src=".github/screenshots/factory.png" alt="柔性产线" width="100%"></a>
    </td>
  </tr>
</table>

## 在浏览器中使用

可直接使用 ZIP 中的 `dist/` 目录。从源码构建时，请使用 Node.js 20 或更高版本，依次执行 `npm ci` 和 `npm run build`。将生成的文件部署到站点的 `/dist/` 路径。下面的示例按每人 ¥29 实时计算总价。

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
  <title>合计 ¥{n * 29}</title>
</card>`,
    streaming: false
  });
</script>
```

## 使用 ES 模块渲染流式回复

当前版本通过 GitHub Releases 提供，尚未发布到 npm。如需使用下面的包名，请在 SDK 仓库执行 `npm pack`，再到应用项目中安装生成的本地包。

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

每次调用 `update` 时传入累计文本。同一条回复沿用相同的实例和消息 ID。流结束时再调用一次 `update`，传入 `streaming: false`。移除消息时调用 `view.destroy()`。

将 [DIL 提示词](prompts/intelligent-ui.md) 加入模型指令。应用自行选择模型和传输方式。若要在刷新后恢复交互，请通过 `onStateChange` 保存命名状态，并在重新挂载时通过 `initialState` 传回。

## 入口与文档

| 入口 | 用途 |
| --- | --- |
| `@nousagent/intelligent-ui` | ESM 主模块和 TypeScript 类型声明 |
| `@nousagent/intelligent-ui/loader` | 轻量内容识别、Markdown 段落复用和延迟加载 |
| `dist/intelligent-ui.js` | 浏览器全局对象 `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | 轻量浏览器全局对象 `IntelligentUILoader` |
| `dist/manifest.json` | 构建时生成的组件目录、版本及带摘要的资源文件名 |

**简体中文文档**

[DIL 协议与浏览器 API](docs/reference.md) · [状态及附件接入](docs/host.md) · [沙箱与安全边界](docs/security.md)

## 开发与验证

```sh
npm run typecheck
npm test
npm pack --dry-run
```

测试命令先构建 SDK，再通过 Vitest、jsdom 和 Worker 测试工具验证流式更新、交互、状态恢复、媒体和沙箱通信。构建产物写入本仓库的 `.cache/` 和 `dist/`。

## 来源与许可

这是独立的社区项目，与 OpenAI 无官方关联。DIL 基于采用 MIT 许可的 [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo) 扩展。详见[实现来源](vendor/dil/README.md)、[上游许可证](vendor/dil/LICENSE)和 [KaTeX 字体声明](licenses/KaTeX-fonts.txt)。构建时会将第三方声明汇总到 `dist/LICENSES.txt`。

项目自有部分暂未选定公开分发许可，见 [LICENSE](LICENSE)。
