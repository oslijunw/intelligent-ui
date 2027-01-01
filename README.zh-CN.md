# Intelligent UI

[English](README.md) · **简体中文** · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**让用户在模型回复生成的过程中，直接操作回复里的界面。**

Intelligent UI 是面向聊天应用的浏览器 SDK。模型在同一条文本流中输出 Markdown 和交互组件。用户可以边读边调参数、查看图表或比较方案。

[下载 v0.2.2 浏览器构建与示例](https://github.com/oslijunw/intelligent-ui/releases/download/v0.2.2/intelligent-ui-0.2.2.zip) · [版本说明](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.2.2) · TypeScript · ES Modules · [License](LICENSE)

[油猴脚本](#userscript) · [快速开始](#quick-start) · [时间轴](#timeline) · [物理实验](#physics) · [流式接入](#stream) · [示例](#gallery) · [组件](#components) · [接入说明](#integration)

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/district.dil">退台街区</a></strong><br>
      给选中的楼加一层，观察容积率如何变化。<br>
      <a href=".github/screenshots/district.png"><img src=".github/screenshots/district.png" alt="退台街区" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/transit.dil">系外行星凌星</a></strong><br>
      拖动时间滑块，查看行星位置和拟合残差。<br>
      <a href=".github/screenshots/transit.png"><img src=".github/screenshots/transit.png" alt="系外行星凌星" width="100%"></a>
    </td>
  </tr>
</table>

两个示例都使用原生 DIL。点击标题查看源码，点击截图查看大图。

## 什么时候适合用 Intelligent UI？

用户让模型估算一次团体出游的费用。同行人数从 8 人变成 10 人时，用户如何得到新的总价？

| 输出形式 | 用户能做什么 | 应用需要处理什么 |
| --- | --- | --- |
| Markdown | 查看预先列出的费用表。 | 渲染文本和表格。 |
| 生成的 HTML + JS | 如果页面实现了人数输入，就能自行调整。 | 隔离代码、管理页面生命周期，并把状态传回对话。 |
| Intelligent UI | 拖动消息内的滑块即可在本地重新计算，无需再请求模型。 | 为每条消息挂载一个视图，决定保存哪些状态、允许哪些动作。 |

<a name="userscript"></a>

## 在聊天网站使用油猴脚本

1. 启用 Tampermonkey，点击[安装 Intelligent UI 脚本](https://raw.githubusercontent.com/oslijunw/intelligent-ui/main/userscript/intelligent-ui.user.js)，安装后刷新聊天页面。
2. 新建对话，试试「做一个旅行预算表，用滑块调整人数，实时计算人均费用」。脚本在该会话首次发送时附加 [DIL 提示词](prompts/intelligent-ui.md)和代码围栏规则。页面会折叠这段文字，网站仍会收到完整内容。
3. 拖动滑块即可在本地重新计算。点击继续对话的按钮后，脚本会把问题和当前选择填入输入框，供你确认发送。

脚本已内置 SDK，无需 API Key 或本地服务。DeepSeek、ChatGPT、Claude、Gemini、豆包、Kimi、通义千问、腾讯元宝、智谱、Grok 和 Perplexity 默认启用。其他 HTTP(S) 网站可通过油猴菜单开启。脚本在本地记录站点开关和会话注入标记。页面改版、输入长度限制和网站安全策略可能影响使用，可随时查看原始代码。

油猴脚本和[布局声明兼容规则](docs/reference.md)已在 `main` 分支提供。如需自行构建[脚本源码](userscript/)，请在仓库根目录使用 Node.js 20 或更高版本运行以下命令。

```sh
npm ci
npm run build
node scripts/build_userscript.mjs
node --test tests/userscript.test.cjs
```

<a name="quick-start"></a>

## 先在本地试用，无需调用模型

可直接使用 ZIP 中的 `dist/` 目录。从源码构建时，请使用 Node.js 20 或更高版本，依次执行 `npm ci` 和 `npm run build`。将生成的文件部署到站点的 `/dist/` 路径。下面的示例按每人 ¥29 实时计算总价。

将下面的代码保存为与 `dist/` 同级的 `index.html`，通过 HTTP 提供这个目录。把人数从 8 调到 10，总价应从 ¥232 变为 ¥290。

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
  <title>合计 ¥{n * 29}</title>
</card>`,
    streaming: false
  });
</script>
```

## 工作原理

DIL 在消息里描述组件、命名状态和表达式。上例中，反引号之间的文本对应模型输出，外层 JavaScript 由应用编写。

```mermaid
flowchart LR
  A["模型文本"] --> B["增量编译"]
  B --> C["静态内容"] --> E["消息视图"]
  B --> D["隔离的 Worker"] --> E
  E --> F["用户操作"] --> D
```

<a name="stream"></a>

## 接入模型并流式渲染

将 [DIL 提示词](prompts/intelligent-ui.md) 加入模型指令，要求模型生成一张可调人数的费用卡片。下面的 ES 模块接收异步迭代器，每次返回一段解码后的文本。模型密钥留在服务端。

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

每次调用 `update` 时传入累计文本。同一条回复沿用相同的实例和消息 ID。流结束时再调用一次 `update`，传入 `streaming: false`。移除消息时调用 `view.destroy()`。

| 收到的内容 | 界面表现 |
| --- | --- |
| 完整段落 | 用户可以先阅读正文。 |
| 尚未闭合的组件 | 暂不展示未完成的标签。 |
| 完整的滑块及其状态声明 | 后面的段落还在生成时，用户就可以操作滑块。 |

<a name="timeline"></a>

## 用原生 DIL 演示幽灵堵车

[幽灵堵车](examples/phantom-traffic.dil) · 观察第 15 至 20 秒。车向右行驶，红色低速区却向相反方向移动。把车辆数从 22 减到 12，再看同一时刻。

[![幽灵堵车](.github/screenshots/phantom-traffic.gif)](examples/phantom-traffic.dil)

解压发布包，用 Node.js 20 或更新版本运行 `node scripts/playground.mjs`，打开[本地演示](http://127.0.0.1:4173/#phantom-traffic)。

每条消息用一个 `<timeline>` 同步 SVG 和解说。用 `DIL.useTimeline()` 读取播放秒数，设置 `autoplay` 后会在流式输出结束时开始播放。关闭 AppBlock 也能拖动进度，播放时间不写入保存的状态。

```text
{@body const t = DIL.useTimeline()}
<svg viewBox="0 0 320 60">
  <circle cx={160-140*Math.cos(t*Math.PI/2)} cy={30} r={12} fill="#c97634"/>
</svg>
<timeline duration={4} fps={24} autoplay loop/>
```

<a name="physics"></a>

## 物理实验

点击实验名称查看 DIL 源码。打开 Playground 选择实验，拖动时间轴，比较运动轨迹、曲线与公式。

### [质谱仪与同位素](examples/mass-spectrometer.dil)

观察两束氖离子的落点，再单独反转电场。下方放大图显示两个落点的位置，两束都被拦截时会清空读数。 [打开本地质谱仪](http://127.0.0.1:4173/#mass-spectrometer)

[![质谱仪与同位素](.github/screenshots/mass-spectrometer.gif)](examples/mass-spectrometer.dil)

### 电磁学

在速度选择器中分别反转电场、磁场或电荷。把两个场都设为零，观察粒子是否保持匀速直线运动。

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/electric-field.dil">平行板电场反转</a></strong><br>
      <a href=".github/screenshots/electric-field.gif"><img src=".github/screenshots/electric-field.gif" alt="平行板电场反转" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/velocity-selector.dil">速度选择器</a></strong><br>
      <a href=".github/screenshots/velocity-selector.gif"><img src=".github/screenshots/velocity-selector.gif" alt="速度选择器" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/lorentz.dil">洛伦兹力</a></strong><br>
      <a href=".github/screenshots/lorentz.gif"><img src=".github/screenshots/lorentz.gif" alt="洛伦兹力" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/induction.dil">磁铁穿过线圈</a></strong><br>
      <a href=".github/screenshots/induction.gif"><img src=".github/screenshots/induction.gif" alt="磁铁穿过线圈" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/generator.dil">交流发电机</a></strong><br>
      <a href=".github/screenshots/generator.gif"><img src=".github/screenshots/generator.gif" alt="交流发电机" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/lc.dil">LC 自由振荡</a></strong><br>
      <a href=".github/screenshots/lc.gif"><img src=".github/screenshots/lc.gif" alt="LC 自由振荡" width="100%"></a>
    </td>
</tr>
</table>

### 力学

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/projectile.dil">斜抛运动</a></strong><br>
      <a href=".github/screenshots/projectile.gif"><img src=".github/screenshots/projectile.gif" alt="斜抛运动" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/incline.dil">斜面与静摩擦</a></strong><br>
      <a href=".github/screenshots/incline.gif"><img src=".github/screenshots/incline.gif" alt="斜面与静摩擦" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/collision.dil">小车碰撞</a></strong><br>
      <a href=".github/screenshots/collision.gif"><img src=".github/screenshots/collision.gif" alt="小车碰撞" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/pendulum.dil">单摆与双摆</a></strong><br>
      <a href=".github/screenshots/pendulum.gif"><img src=".github/screenshots/pendulum.gif" alt="单摆与双摆" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/resonance.dil">受迫振动与共振</a></strong><br>
      <a href=".github/screenshots/resonance.gif"><img src=".github/screenshots/resonance.gif" alt="受迫振动与共振" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/orbit.dil">引力轨道与逃逸</a></strong><br>
      <a href=".github/screenshots/orbit.gif"><img src=".github/screenshots/orbit.gif" alt="引力轨道与逃逸" width="100%"></a>
    </td>
</tr>
</table>

<a name="gallery"></a>

## 更多交互示例

ZIP 包含 22 个使用模拟数据的示例，提供[中文源码](examples)和[英文源码](examples/en)。

<table>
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

<a name="components"></a>

## 原生组件

SDK 注册了 73 个名称，包含 SVG 图元和兼容的 HTML 标签。完整清单见[组件目录](src/catalog.ts)。

- **布局**  `box` `column` `row` `grid` `grid-item` `card` `divider` `spacer` `text` `caption` `label` `bold` `code` `pre` `title` `icon` `badge` `link` `spinner`
- **输入**  `button` `input` `textarea` `checkbox` `switch` `select` `segmented-control` `radio-group` `radio` `slider` `timeline` `form`
- **数据**  `table` `table-row` `table-cell` `list` `list-item` `progress` `chart` `pie-chart`
- **图形**  `svg` `g` `rect` `circle` `ellipse` `line` `path` `polyline` `polygon` `svg-text` `tspan`
- **媒体和公式**  `image` `math` `audio` `video`
- **扩展**  `app` `AppBlock`
- **HTML**  `div` `span` `p` `b` `strong` `i` `em` `small` `sub` `sup` `br` `hr` `img` `a` `ul` `ol` `li`

<a name="integration"></a>

## 保存和恢复交互状态

下面的例子用内存保存快照，适合同一页面内卸载后重新挂载。跨页面恢复时，请按用户、会话和消息持久化快照，读取完成后再挂载。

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

只有命名状态会恢复。初始快照上限为 32 KiB。如需撤销操作，请在状态里显式记录历史。

## 选择扩展方式

表单、图表和计算优先使用原生 DIL。接入业务组件时，注册可信的 `renderers` 或 `apps`。自定义 HTML、CSS 和 JavaScript 可以放在 `AppBlock` 中，由独立的沙箱 iframe 承载。设置 `appBlocks: false` 即可禁用。

## 按需加载与隔离

| 浏览器构建产物 | 原始字节数 | gzip -9 后的字节数 |
| --- | --- | --- |
| `intelligent-ui-loader.js` | 4,878 | 2,499 |
| `intelligent-ui.js` | 1,082,889 | 479,069 |

数据来自本地 v0.2.2 浏览器构建。对累计文本调用 `inspectSource`，普通 Markdown 继续交给现有渲染器，首次出现公式或 DIL 时再加载完整 SDK。

```js
import { createLoader, inspectSource } from '/dist/intelligent-ui-loader.esm.js';

const runtime = createLoader(() => import('/dist/intelligent-ui.esm.js'));

export async function sdkFor(text) {
  if (inspectSource(text).kind === 'markdown') return null;
  return runtime.load();
}
```

将模型输出视为不可信输入。在 `onAction` 中校验权限后再打开链接或修改数据。部署时验证 CSP 是否允许所需的 iframe 和 Worker，隔离环境不可用时可设置 `mode: 'fallback'` 降级。

## 常见问题

**需要特定模型吗？**<br>
SDK 接收文本。选择能遵循 DIL 提示词的模型，用真实业务问题测试生成效果。

**需要前端框架吗？**<br>
浏览器脚本可以直接挂载到 DOM 元素。使用框架时，在组件卸载时调用 `destroy()`。

**可以从 npm 安装吗？**<br>
目前可以下载发布包，或从仓库构建本地安装包。

## 本地安装与 API

当前版本通过 GitHub Releases 提供，尚未发布到 npm。如需使用下面的包名，请在 SDK 仓库执行 `npm pack`，再到应用项目中安装生成的本地包。

```sh
npm install /path/to/nousagent-intelligent-ui-0.2.2.tgz
```

| 入口 | 用途 |
| --- | --- |
| `@nousagent/intelligent-ui` | ESM 主模块和 TypeScript 类型声明 |
| `@nousagent/intelligent-ui/loader` | 轻量内容识别、Markdown 段落复用和延迟加载 |
| `dist/intelligent-ui.js` | 浏览器全局对象 `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | 轻量浏览器全局对象 `IntelligentUILoader` |
| `dist/manifest.json` | 构建时生成的组件目录、版本及带摘要的资源文件名 |

**简体中文文档**

[DIL 协议与浏览器 API](docs/reference.md) · [状态及附件接入](docs/host.md) · [沙箱与安全边界](docs/security.md)

<details>
<summary>查看构建和验证命令</summary>

```sh
npm ci
npm run typecheck
npm test
npm pack --dry-run
```

测试命令先构建 SDK，再通过 Vitest、jsdom 和 Worker 测试工具验证流式更新、交互、状态恢复、媒体和沙箱通信。构建产物写入本仓库的 `.cache/` 和 `dist/`。

</details>

## 来源与许可

这是独立的社区项目，与 OpenAI 无官方关联。DIL 基于采用 MIT 许可的 [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo) 扩展。详见[实现来源](vendor/dil/README.md)、[上游许可证](vendor/dil/LICENSE)和 [KaTeX 字体声明](licenses/KaTeX-fonts.txt)。构建时会将第三方声明汇总到 `dist/LICENSES.txt`。

项目自有部分暂未选定公开分发许可，见 [LICENSE](LICENSE)。
