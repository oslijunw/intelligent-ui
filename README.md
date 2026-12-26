# Intelligent UI

把模型输出中的 Markdown、公式、表格、SVG 和交互控件渲染到浏览器对话中。每条消息可以在生成时交互，并独立保存命名状态。SDK 自带 DIL 编译器、72 个组件、Worker 运行时和 AppBlock 沙箱。

[下载 v0.1.0 浏览器构建与示例](https://github.com/oslijunw/intelligent-ui/releases/download/v0.1.0/intelligent-ui-0.1.0.zip) · [版本说明](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.1.0)

## 本地运行

下载发布包并解压后，在解压目录执行 `node scripts/playground.mjs` 即可使用预构建资源。

从源码运行时，请使用 Node.js 20 或更新版本，在仓库根目录执行以下命令。

```sh
npm ci
npm run playground
```

打开 [交互实验室](http://127.0.0.1:4173/)。选择示例后，直接编辑 DIL、查看组件状态，或点击“模拟流式”观察生成过程。可通过 `PORT=4174 npm run playground` 更换端口。演示使用本地文件，不需要 Python、模型密钥或数据库。切换示例时，当前页在内存中保留编辑内容和交互状态。

## 在应用中使用

运行 `npm run build` 后，将 `dist/` 中的文件放到站点的静态目录。例如在 HTML 中加载独立脚本。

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

也可以通过 `npm pack` 生成本地安装包，再从其他项目执行 `npm install /path/to/nousagent-intelligent-ui-0.1.0.tgz`。以下示例使用 ESM 入口。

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

每次传入累计文本。同一回复沿用相同的实例和消息 ID，移除消息时调用 `view.destroy()`。模型接入使用 [DIL 提示词](prompts/intelligent-ui.md)，应用自行选择模型和流式传输方式。

| 入口 | 用途 |
| --- | --- |
| `@nousagent/intelligent-ui` | ESM 主模块和 TypeScript 类型 |
| `@nousagent/intelligent-ui/loader` | 轻量识别、Markdown 段落复用和延迟加载 |
| `dist/intelligent-ui.js` | 浏览器全局对象 `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | 浏览器轻量入口 `IntelligentUILoader` |
| `dist/manifest.json` | 源码构建时生成的组件目录、版本及带摘要的资源文件名 |

详见 [协议和 API](docs/reference.md)、[状态及附件接入](docs/host.md)、[隔离与安全边界](docs/security.md)。

## 交互示例

以下示例全部使用原生 DIL，数据为教学模拟值。运行 Playground 后可点击右侧链接打开指定案例。

| 源码 | 交互 |
| --- | --- |
| [双源水波干涉](examples/waves.dil) | [调节波源与探针](http://127.0.0.1:4173/#waves) |
| [海岛微电网](examples/microgrid.dil) | [对比 24 小时储能策略](http://127.0.0.1:4173/#microgrid) |
| [城市配送](examples/delivery.dil) | [模拟仓库停运与调度](http://127.0.0.1:4173/#delivery) |
| [柔性产线](examples/factory.dil) | [推演 12 轮生产决策](http://127.0.0.1:4173/#factory) |
| [凌星曲线反演](examples/transit.dil) | [拟合观测曲线](http://127.0.0.1:4173/#transit) |
| [双连杆轨迹规划](examples/arm.dil) | [检查异常帧并试算绕行点](http://127.0.0.1:4173/#arm) |
| [列车运行图重排](examples/metro.dil) | [对比扰动和恢复策略](http://127.0.0.1:4173/#metro) |
| [退台街区生成器](examples/district.dil) | [编辑体块并比较方案](http://127.0.0.1:4173/#district) |

## 开发与验证

```sh
npm run typecheck
npm test
npm pack --dry-run
```

测试命令先构建 SDK，再用 Vitest、jsdom 和 Worker 测试工具验证输入、流式更新、状态恢复、资源处理和沙箱通信。构建只写入仓库内的 `.cache/` 与 `dist/`。

## 来源与许可

这是独立的社区实现，与 OpenAI 无官方关联。DIL 基于 [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo) 的 MIT 代码扩展，详见 [来源记录](vendor/dil/README.md) 和 [上游许可证](vendor/dil/LICENSE)。KaTeX 字体的声明见 [字体许可](licenses/KaTeX-fonts.txt)。构建会生成 `dist/LICENSES.txt`。

v0.1.0 通过 GitHub Releases 提供。尚未发布到 npm，文中的包名用于本地安装。自有部分暂未选定公开分发许可，见 [LICENSE](LICENSE)。
