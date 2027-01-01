# DIL 协议与浏览器 API

模型输出一份 DIL 文档：Markdown、受控组件、状态和表达式共用普通消息文本。
宿主可用轻量入口先显示普通 Markdown。完整 SDK 对 DIL 增量编译，在隔离的 iframe / Worker 内执行动态程序，由宿主渲染受控组件。
声明、未完成的表达式和标签不会直接显示为 UI 源码。
代码示例默认按字面保留；显式开启 `renderSvgFences` 时，支持的完整 SVG 围栏可渲染为图形。

标签名大小写不敏感，`card`、`Card`、`CARD` 以及混合大小写的开始/结束标签等价。
该规则覆盖内置组件、HTML/SVG 兼容标签、AppBlock 和已注册宿主组件；`IMG` 带 `src`
等属性时正常显示图片，与 `br/hr` 一样无需结束标签，不会吞掉后续组件。
`CODE/PRE` 继续保留内部原文；属性名、属性值、变量名、字符串、代码示例及 AppBlock
内部 HTML/CSS/JS 不被改写。`radio-group` 与 `RadioGroup` 不互转，业务 app 的 `name`
标识仍按原规则匹配。

图表不再以 `Chart/chart` 的大小写区分接口：存在 `content` 属性时使用封装图表，
使用 `data/series` 时使用原生图表；同时传两套参数会显示局部冲突提示。
`renderers` 与 `componentPolicy` 的名称也不区分大小写，单个注册表内仅大小写不同的
重复键会被拒绝；显式覆盖内置 renderer 仍然有效。未知组件仍然报告未注册。

## 布局中的声明和文字属性

编译器按原文顺序收集顶层以及 `column`、`row`、`box`、`card`、`grid`、`grid-item`
中的 `{@body}` 变量和函数声明，之后才为缺少声明的控件补齐状态。例如下面的滑块从 7 开始。

```text
<column>
  {@body const [count,setCount] = DIL.useState(7)}
  <card>
    <slider min={1} max={20} value={count} onChange={setCount}/>
    <title text={"合计 ¥" + count * 29}/>
  </card>
</column>
```

`title`、`text`、`caption`、`label`、`badge` 和 `bold` 都接受 `text="文字"` 或
`text={表达式}`。已有子内容优先。引号内的文字按字面显示，代码示例、SVG 和自定义渲染器沿用原有语义。

`{#if}` 的各分支和 `{#each}` 的每次迭代都有独立作用域，内部声明可以引用当前行的数据。
将 `DIL.useState` 等 Hook 声明放在分支和循环之外，按需在内部引用。编译器不会把局部
Hook 或依赖局部变量的控件提升到消息顶层。布局内的赋值等非声明语句也不会提升。

## 模型接入

将 [通用提示词](../prompts/intelligent-ui.md) 加入模型的系统消息，保留产品自己的角色、
权限和工具规则。调用方把模型输出的文本片段按顺序拼接，再传给下方的 update 方法。
普通 Markdown 和交互组件可以出现在同一条消息里，源码示例应放入代码围栏。

## 浏览器接入

将 `dist/` 中的产物部署到自己的静态站点。以下示例假设站点在 `/dist/` 提供资源。

```html
<script src="/dist/intelligent-ui.js"></script>
<div id="answer"></div>
<script>
  const view = IntelligentUI.mount(document.getElementById('answer'), {
    mode: 'rich',
    renderStrategy: 'progressive',
    onAction(action) {
      // action.type: copy / open_url / continue_conversation
      // action.params、action.state、action.messageId、action.signal
      // 按应用策略处理；继续对话请求可携带当前命名状态。
      console.log(action);
    },
    onStateChange(snapshot) { console.log(snapshot.state); },
    onError(error) { console.warn(error); },
  });

  // 每次传入当前消息的累计文本，而非单个 delta；一条消息保持相同 messageId。
  view.update({ messageId: 'answer-1', text: '累计模型文本', streaming: true });
  // 流结束时再更新一次，即使文本相同。
  view.update({ messageId: 'answer-1', text: '完整模型文本', streaming: false });
  // 消息卸载时调用 view.destroy()；可重复销毁。
</script>
```

ES module 别名为 `intelligent-ui.esm.js`，导出 `mount`、`compileSource`、
`componentNames`、`protocolVersion`。两种包均包含样式和沙箱源，无 CDN 依赖。
脚本加载不挂载 DOM；mount 仅创建显示容器；首份需渲染的 DIL 文本才创建沙箱。
每个 mount 管理一条消息，多个实例拥有独立状态；切换 messageId 会清理旧实例状态。

源码构建的 `dist/manifest.json` 提供协议版本、组件目录、文件摘要和带内容摘要的文件名。
`dist/LICENSES.txt` 包含依赖许可。固定文件名适合开发，部署时可按清单使用带摘要文件名。
npm 包仅包含固定文件名的入口和类型，按包版本管理缓存。

## 按需加载与流式显示

在宿主的消息渲染代码之前加载轻量入口。它提供语法识别、并发加载合并和 Markdown
段落复用，不包含组件库、KaTeX、iframe 或 Worker。

```html
<script src="/dist/intelligent-ui-loader.js"></script>
<script>
  const ui = window.IntelligentUILoader;
  const runtime = ui.createLoader(() =>
    import('/dist/intelligent-ui.esm.js'));
  // 传入同一条消息的累计内容。普通金额和比较符号走宿主 Markdown。
  const result = ui.inspectSource('预算 $100，1 < 2');
  console.log(result.kind); // markdown
</script>
```

- 每次检查累计文本，`inspectSource(text, renderSvgFences)` 返回 `kind` 和 `offset`。
  `kind` 为 `markdown`、`math` 或 `dil`。DIL 优先于公式。预判只用于决定何时加载，
  实际语义仍由 SDK 解析器决定。代码围栏和行内代码按字面保留。
- 还未挂载组件时，普通正文可调用 `ui.renderProgressiveMarkdown(node, text, render)`。
  `render` 应为稳定的函数引用，负责安全地替换目标容器的子节点，并支持在临时容器内渲染，
  不应依赖容器已挂载或返回清理函数。SDK 只复用空行分隔、可独立解析的单行段落和标题。
  遇到列表、表格、代码、跨段引用等内容时，将有依赖的剩余文本一起交给原渲染器。
- 首次需要公式或 DIL 时调用 `await runtime.load()`。宿主可在确认需要交互的历史消息读取状态时
  同时调用 `runtime.preload()`。这两个方法共用正在进行的请求，加载回调负责缓存和来源校验。
  预加载会执行模块初始化，只有动态内容才需要创建沙箱。
- 异步等待期间保留最新文本和流结束标记。加载成功后检查消息是否仍然有效，
  用 `sdk.mount(node, { preserveContent: true, markdownRenderer: render })` 挂载一次，
  将最新内容传给 `update`。该选项默认关闭，启用后首次显示新内容时才移除容器原有子节点。
  已挂载的消息继续更新同一个实例，避免重建输入控件。加载失败时保留正文并允许重试。
- 在默认富文本模式下，纯公式及只含受支持的静态布局、字面属性和文本的卡片可以跳过 Worker。
  表达式、事件、状态、扩展组件和需要自定义策略的内容保留原有处理路径。
  已启动的沙箱持续服务当前消息，直至销毁或需要重置。
- Worker 首次发送完整树。后续源码更新时，如果根片段有至少四个子节点，且至少两个连续的前置节点
  可确认为相同的字面内容，就发送基准版本、保留数量和新尾部。宿主重建组件树后仍执行原有策略检查。
  基准版本不匹配时请求完整快照。事件更新及无法确认复用的场景继续使用完整快照。

## SVG 代码块兼容

`IntelligentUI.mount(element, { renderSvgFences: true })` 可将语言标记为 `svg`
（大小写不敏感）的完整代码块渲染为 SVG；也可传给 `compileSource(source, { renderSvgFences: true })`。
该选项默认关闭，CRM 工作台显式开启，可用 `view.configure({ renderSvgFences: false })` 切回源码。
仅支持单个完整 SVG 根节点、现有 SVG 组件和带引号的静态属性，沿用已有属性过滤。
代码块内的表达式、Markdown 标记和反引号作为文字保留；不执行 DIL 声明或事件代码。
不完整、包含不支持节点或动态属性的 SVG，以及其他语言的代码块，继续显示源码。
`mode: 'fallback'` 保留 SVG 源码；显式 `format: 'markdown'` 仍按 Markdown 显示代码。

## 诊断日志

可选 `onDiagnostic(event)` 接收结构化诊断，不改变页面、状态、动作或现有 `onError`。
SDK 默认不打印、不上传、不持久化日志；由宿主接入控制台或已有监控。

```js
const view = IntelligentUI.mount(element, {
  onDiagnostic(event) {
    if (event.level === 'error') console.error('[IntelligentUI]', event);
    else if (event.level === 'warn') console.warn('[IntelligentUI]', event);
    else console.debug('[IntelligentUI]', event);
    // 或交给已有监控。不要在这里重新调用 view.update()。
  },
  // diagnostics: { streaming: true }, // 调试时才开启流式临时诊断
});
```

事件包含 `messageId`、`sourceVersion`、`streaming`、`phase`、`level`、`code`、`action`、
`count`、`at`，以及可用时的 `location:{line,column}`、`stage`。
`phase` 是 `compile/evaluate/sandbox/render/resource`；`sourceVersion` 在同一 mount 内
随源码变化递增，重复相同文本或仅结束 streaming 不递增。Worker 求值诊断携带实际执行的
版本，迟到事件不会标成收到事件时的最新源码。行列从 1 开始，列按 UTF-16 计数；位置指向
捕获边界（组件起始、声明或表达式），不是 JS 堆栈的精确抛错位置，AppBlock 后的位置映射
回原始消息。没有可靠位置的事件不提供 location。

| 事件 | 含义 |
| --- | --- |
| `compile / implicit_state / declared` | 自动补齐状态声明 |
| `compile / invalid_statement / dropped` | 丢弃不能解析的声明 |
| `compile / invalid_expression / replaced` | 替换不能解析的表达式 |
| `compile / scoped_hook / dropped` | 跳过条件或循环内的 Hook 声明。将其移到外层并在分支内引用 |
| `compile / unsupported_statement_scope / dropped` | 跳过当前作用域不允许的语句。检查声明位置 |
| `compile / invalid_text_attribute / dropped` | 跳过重复或缺少值的文字属性。只保留一个带值的 `text` |
| `evaluate / expression_failed / fallback` | 求值异常被局部兜底；相邻界面仍可用 |
| `sandbox / sandbox_recovery / retry` | 沙箱进入既有恢复流程 |
| `render / component_policy / hidden或fallback` | 宿主主动屏蔽或降级，不是模型错误 |
| `render / render_recovery` | 保留旧界面、静态降级或显示错误占位 |
| `resource / asset-error` | 资源加载或解析失败 |

编译和求值的临时问题默认在 streaming 结束后才对外报告；开启 `diagnostics.streaming`
时，临时问题使用 `debug`，完成后重新确认。真实资源/沙箱故障仍即时报告。编译诊断同一
源码版本和流式状态只发布一次；运行事件按位置、阶段和版本合并，首次立即发布，随后按
累计次数翻倍节流，切换源码或销毁时尽力补发未发布计数。`count` 是该事件累计观察次数，
**不是增量**，监控应取最后值/最大值而不是逐条相加，也不代表有多少个用户或请求失败。
Worker 先聚合一次计算中的循环错误，每个执行版本最多保留 64 个求值位置、发布 128 条
求值/效果诊断；宿主每条消息最多保留 128 种事件、发布 256 条记录，另发一次限量提示。
流式调试预算在完成时重置，避免临时日志挤掉最终诊断；超限后的计数不是完整错误总数。
进程崩溃、Worker 被强制终止或通道卸载时最后一批计数可能无法送达。

只传固定错误码、位置、处理结果等元数据；不转发源码、`snippet`、异常文本/堆栈、状态值、
app 数据、附件内容或 URL。`messageId` 由宿主提供，不要用敏感业务正文充当 ID。
`onError` 的旧载荷保持不变，它可能含原始异常文本，应继续按宿主策略处理，不直接当作
脱敏监控事件。日志消费者同步抛错或返回 rejected Promise 都不会中断渲染。
`view.configure({onDiagnostic: ..., diagnostics: ...})` 可切换采集；不会重建 app、清空状态
或重新执行模型代码，新的求值诊断从下一次正常计算开始。关闭回调会关闭求值诊断采集。

这些日志定位已知的解析、求值和渲染处理环节，不自动认定责任属于模型或数据源。
不会把普通空列表、合法的条件不显示或组件内部未上报的业务校验当作异常；不提供
AppBlock 自由代码内部的语句级追踪，也不新增模型纠错或重试。普通 Markdown、代码示例
和 JSON 字面内容不被当作可执行表达式诊断。

## 常用 HTML 标签兼容

DIL 接受以下基础 HTML 写法；现有 DIL 组件名和自闭合语法继续有效。

| 标签 | 行为 |
| --- | --- |
| `br` | 换行；支持 `<br>`、`<br/>` 和 `<br></br>` |
| `hr`、`img`、`a` | 分别复用 `divider`、`image`、`link`，保留原有资源解析和 URL 限制 |
| `div`、`span`、`p` | 块级容器、行内文字和段落 |
| `b/strong`、`i/em`、`small`、`sub/sup` | 加粗、斜体、小字、下标和上标 |
| `ul/ol/li` | 无序列表、有序列表和列表项，复用列表样式 |

`br/hr/img` 无须结束标签；代码围栏、行内代码和 `<code>/<pre>` 中的标签仍按字面显示。
兼容层不复制任意 HTML 属性、内联样式或字符串事件处理器。复杂 HTML 继续放在 AppBlock 内；
DIL 表格使用 `table > table-row > table-cell`。静态降级保留换行和段落；表格单元格内的换行用 ` / ` 分隔，避免破坏 Markdown 表格行。

未支持的小写标签保留子内容并显示“不支持的标签：<名称>”，通过 `onError` 回报
`unsupported-tag`；未就绪的宿主组件回报 `host-component-unavailable`。已通过
`renderers` 显式注册的可信组件正常渲染，不触发这些诊断。`componentNames` 和构建 manifest
包含上述兼容标签，供宿主查询当前支持范围。

## 渲染策略与屏蔽

| 配置 | 行为 |
| --- | --- |
| `mode: 'rich'` | 默认，受控组件与交互计算 |
| `mode: 'fallback'` | 静态可读文本，移除声明和可执行表达式，无沙箱 |
| `mode: 'hidden'` | 保留顶层说明/代码示例，隐藏交互组件，无沙箱 |
| `renderStrategy: 'progressive'` | 默认，完整构造出现后逐步显示，保留已显示组件、焦点和命名状态 |
| `renderStrategy: 'complete'` | streaming 期间显示 SVG 加载占位，结束后渲染 |
| `componentPolicy: { Chart: 'hide', image: 'fallback' }` | 单组件 allow / hide / fallback |
| `format: 'markdown'`（update 参数） | 显式走普通 Markdown，不建立沙箱 |

`view.configure({...})` 动态更新上述选项；改变显示模式或渲染策略会重建沙箱和本地状态。
`view.getState()` 返回当前命名状态的独立副本。
未完成的构造保留上一份可用界面或显示加载 SVG；出错时保留已有界面，
无可用界面则显示静态文本或状态提示。未知组件不能创建任意 HTML。

可通过 `renderers: { 'my-component': props => handle }` 注册可信宿主组件。
handle 提供 `node`、`update(props)`，可选 `childHost`、`events`、`readValue` 和
`destroy()`；`childHost: null` 表示组件自行维护子内容。
这段 renderer 是宿主提供的可信代码，不由模型创建。

## 场景与动作

提供 73 个组件，包括布局/文字、图片/音频/视频、宿主应用入口、AppBlock、数字和文本输入、
滑块、时间轴、选项、表单、表格、条形/折线/饼图/散点图，以及 SVG 基本图形。
DIL 使用稳定命名状态：

```text
调整人数查看合计。
{@body const [seats,setSeats] = DIL.useState(8)}
{@body const total = seats * 29}
<card>
  <slider label="人数" value={seats} onChange={setSeats} min={1} max={20}/>
  <title>合计 ¥{total}</title>
</card>
```

本地控件和计算不会调用模型。`GenUI.copy(text)`、`GenUI.openUrl(url)`、
`GenUI.issueNewTurn(message)` 只在显式事件处理函数内发出宿主动作请求。
配置 `onAction` 后由应用处理所有动作；不配置时仅 copy 尝试系统剪贴板。
打开链接、继续对话和业务提交需要应用处理，不自动调用 Agent 接口。
动作携带当前命名 state，消息切换/销毁时 signal 会被 abort。

沙箱 iframe 为 opaque origin，CSP 限制网络和嵌套页面，Worker 无 DOM；
计算环境禁用网络、存储和计时器。渲染预算超时会终止 Worker，最多恢复一次后隔离，
原生渲染器不执行任意 HTML、外部脚本或 SVG 资源；AppBlock 使用独立的可见 iframe。
AppBlock 默认禁止下载；宿主可设置 `appBlocks: { allowDownloads: true }`，允许组件
使用带 `download` 属性的 Blob 链接导出文件，同时保留 opaque origin、网络和嵌套页面限制。
宿主站点需允许 sandboxed srcdoc、blob/data Worker 以及该 SDK 的样式；
站点自身 CSP 可以更严格并使沙箱不可用，此时通过 onError 通知并降级。

## 通用资源、媒体与布局

默认不需要业务项目适配：`image/audio/video` 接受 `attachment://att_ID`、
`/files/att_ID` 或 HTTP(S) 媒体直链。附件引用解析到当前站点，
由原有文件接口和宿主鉴权处理；不会将 Cookie 或访问令牌交给模型。
仅使用用户提供或工具实际返回的资源，搜索候选须由现有工具选取、导入。
SDK 不负责搜索、下载第三方媒体或将网页地址转换为可播放资源。

```text
<row stack="sm" gap={4} align="start">
  <column width={180} shrink={false}>
    <image src="attachment://att_REPLACE_WITH_REAL_ID" alt="对应内容" aspectRatio="3/4" radius="xl"/>
  </column>
  <column flex><title>标题</title><text>与资源对应的说明。</text></column>
</row>
<audio src="attachment://att_REPLACE_WITH_REAL_AUDIO_ID" title="音频"/>
<video src="attachment://att_REPLACE_WITH_REAL_VIDEO_ID" title="视频" aspectRatio="16/9"/>
```

图片默认有可键盘操作的预览，`preview={false}` 禁用；设置 DIL `onClick` 时由该处理器
负责点击行为。音视频使用原生播放控件、`preload="metadata"`，不自动播放；视频支持
附件 `poster`。图片/视频支持 width/height、aspectRatio、fit、objectPosition、radius。
同一 key 的同一资源不重复写入 src，追加正文不重置播放器；换源会停止旧资源，卸载会
停止播放并释放。此处不持久化播放进度，刷新后按初始内容重新建立。

统一覆盖点：

```js
const view = IntelligentUI.mount(element, {
  async resolveAsset(reference, { kind, signal }) {
    // 宿主可信代码：检查自己的资源权限，尊重 signal。
    // 返回 { url, previewUrl?, mimeType?, release? }。
    // release 用于回收本次解析创建的 Blob URL 等资源，包括已取消的迟到结果。
    return yourAssetService.resolve(reference, { kind, signal });
  },
  onAssetPreview({ url, previewUrl, alt }) {
    yourPreview.open(previewUrl || url, alt);
  },
});
```

默认解析拒绝 data/blob、可执行 URL、协议相对地址及任意站内路径；可信宿主解析器
可以返回 HTTP(S) 或自己管理的 Blob URL。可选 MIME 必须与组件类型匹配。
资源加载失败显示局部提示并通过 `onError` 报告；支持取消和迟到结果回收。

通用组合属性：grid columns 可为列数或权重数组（如 `{[3,2]}`），grid-item 的 span 和
rowSpan 为 1..12；rowHeight 设置网格行高。box/column/row 支持 aspectRatio，容器支持
minWidth/maxWidth，`shrink={false}` 禁止收缩。`row stack="sm|md"` 在聊天容器宽度不超过
520/720px 时转纵向；grid 默认在 520px 内重排为单列并清除跨度，`responsive={false}`
禁用该重排。使用固定行高的拼图收窄后恢复自然高度。CSS container queries 不可用的
旧环境保留基础布局；本项目的 DOM 测试不替代真实浏览器的视觉验证。

音视频如需拖动定位，由宿主的文件服务处理 Range、HEAD 与鉴权。其他附件地址可以通过
`resolveAsset` 对接，在应用的可信代码中将附件引用转换成受控 URL。

## 宿主应用扩展

`app` 是可信宿主应用的统一入口，不是任意 URL 或模型编写的程序。SDK 不内置地图服务。
每个应用只适配一次，数据和布局由模型组合；地图适配器可通过此接口封装地图提供商。

```js
const apps = {
  picker: {
    version: 1,
    description: '从提供的字符串列表中选择一项。',
    inputSchema: { type: 'object', properties: {
      data: { type: 'array', items: { type: 'string' } }, value: { type: 'string' },
    } },
    validate: ({ data, value }) => Array.isArray(data)
      && data.every(x => typeof x === 'string') && typeof value === 'string',
    create({ document, signal, emit, resolveAsset }) {
      const node = document.createElement('select');
      node.addEventListener('change', () => emit(node.value));
      return {
        node,
        update({ data, value }) {
          // 实际应用宜按稳定 ID 更新子节点，保留其内部视图状态。
          node.replaceChildren(...data.map(text => {
            const option = document.createElement('option');
            option.value = text; option.textContent = text; return option;
          }));
          node.value = value;
        },
        destroy() { /* 释放第三方实例、监听器及资源。 */ },
      };
    },
  },
};
const view = IntelligentUI.mount(element, { apps });
const manifests = IntelligentUI.appManifests(apps);
// 将已验证的应用清单作为可用组件说明传给模型。
// 只有宿主安装/配置流程可以声明应用，不能信任模型或任意客户端上报的声明。
```

模型使用 `<app key="selection" name="picker" version={1} data={items}
value={selected} onChange={setSelected}/>`。传给模型的清单是 JSON 描述列表，
不包含实现代码；宿主负责前后端声明一致，SDK 不会自动将浏览器注册表同步给模型。
`validate` 是实际输入校验，inputSchema 是模型可读说明。没有注册、版本不匹配或输入
错误只影响本应用区域，并通过 onError 通知，不加载模型命名的任意模块。

create 可同步或异步返回 `{node,update,destroy}`；更新复用实例，异步加载完成后使用最新
输入。signal 在换应用、切换消息或卸载时取消，迟到实例仍调用 destroy。应用应尊重取消，
并在 destroy 中释放提供商实例。`context.resolveAsset` 复用相同资源链路，自动关联应用
生命周期和调用方 signal；返回的 release 可提前释放，未释放资源在应用卸载时自动回收。
只有用户交互才调用 emit；初始化和同步 update 中的 emit
不会回传。emit 返回最大 64 KiB 的 JSON 值，通过 onChange 进入 DIL 命名状态，继续对话
动作可携带该状态。更新输入同样限制为 64 KiB。应用内部视图状态本轮不持久化。

修改 apps/resolveAsset 配置需传入新的注册表/函数引用，SDK 重建相应视图；普通文本
追加、相同输入和 motion 配置变化不会重建应用。DIL Worker 的网络/DOM 限制保持不变。

## 原生时间轴

用 `DIL.useTimeline()` 读取当前播放秒数，再用它计算图形位置、图表和解说文字。
每条消息共用一个 `timeline`，初始时间为 0。下例中小球每 4 秒往返一次。

```text
{@body const t = DIL.useTimeline()}
{@body const x = 160 - 140 * Math.cos(t * Math.PI / 2)}
<svg viewBox="0 0 320 60" aria-label="往复运动">
  <circle cx={x} cy={30} r={12} fill="#c97634"/>
</svg>
<timeline duration={4} fps={24} autoplay loop/>
```

| 属性 | 用法 |
| --- | --- |
| `duration` | 必填，正数，单位秒 |
| `fps` | 目标帧率，默认 24，限制在 1 到 30 之间 |
| `autoplay` | 默认关闭。开启后等流式回复结束再播放，系统偏好减少动态效果时需手动播放 |
| `loop` | 默认关闭。开启后到末尾从头播放 |
| `speed` | 初始倍速可选 0.25、0.5、1、1.5、2、4，默认 1 |

读者可以暂停、重播、拖动进度条或切换倍速。消息离开视口或标签页进入后台时暂挂，
回到可见区域后继续，手动暂停的消息保持暂停。切换消息或销毁视图时停止调度。
`motion: false` 和 `appBlocks: false` 不影响原生时间轴。宿主可通过
`componentPolicy: { timeline: 'hide' }` 隐藏控件并阻止播放。

时间由宿主推进。每次最多等待一帧，计算较慢时跳过中间帧，实际帧率取决于计算和组件树大小。
帧计算不会触发宿主动作或保存播放进度。把用户参数放入 `DIL.useState`，将每帧画面直接
从参数和时间推导出来，避免逐帧调用 setter 或依赖副作用。需要模拟历史时，可以用
`DIL.useMemo` 按参数缓存有限的采样点，再根据当前时间插值，以支持回拖和重播。

### 幽灵堵车示例

[示例源码](../examples/phantom-traffic.dil) 用简化跟车模型演示
拥堵波。观察第 15 至 20 秒的红色低速区，再把车辆数从 22 减到 12，比较同一时刻的车流。
道路按 264 米的周期模拟，车辆从右侧驶出后从左侧重新进入。模型每 0.05 秒采样一次。
下图横轴是位置，时间向下递增。蓝线记录一辆车的位置，红线记录所有低于 3 米/秒的车辆的平均位置。
速度取最近 5 秒的位移除以 5 秒，向右为正。没有低速车或缺少起点数据时，低速区速度显示为横线。

在预构建 ZIP 的解压目录运行 `node scripts/playground.mjs`，打开
[幽灵堵车](http://127.0.0.1:4173/#phantom-traffic)。从源码运行时先执行 `npm ci` 和 `npm run build`。
[英文版示例](../examples/en/phantom-traffic.dil)可直接粘贴至 Playground 编辑器。

## AppBlock：原生能力之外的补充

优先使用原生组件。只有原生无法满足功能，或呈现效果明显不足时才使用 AppBlock；
普通图文、媒体播放、控件和图表继续组合原生组件。已注册的宿主应用仍用 `app`。
AppBlock 不需要逐场景注册，也不需要业务项目另外加载 OpenIntelligentUI SDK。

```html
<AppBlock title="音调实验" app_block_id="tone-lab" variant="inline">
  <style>#tone{color:var(--viz-text);padding:16px}</style>
  <div id="tone"><button id="play">播放</button></div>
  <script>
    document.getElementById('play').onclick = async () => {
      const audio = new AudioContext();
      await audio.resume();
      const oscillator = audio.createOscillator();
      oscillator.connect(audio.destination);
      oscillator.start(); oscillator.stop(audio.currentTime + 0.2);
      oscillator.onended = () => audio.close();
    };
  </script>
</AppBlock>
```

上面的代码围栏用于文档示例；实际响应不加围栏。外层元数据属性为字面字符串，标题最长
200 字符，`app_block_id` 使用稳定且唯一的 ID。目前只支持 inline，不支持嵌套。
编译前将完整原始 HTML/CSS/JS 提取为不可执行的引用；原生 Worker 只处理占位组件。
代码围栏、行内代码、转义、`code/pre` 和声明中的字符串不会激活 AppBlock。
每个块闭合后才运行；后续追加正文不重建 iframe，源码修订完成后才替换旧实例。
流式未闭合显示等待；响应结束仍未闭合显示局部错误，不执行残缺脚本。

每个 AppBlock 是 `sandbox="allow-scripts"` 的 opaque-origin iframe，不能访问宿主 DOM、
凭据或存储。CSP 禁止网络连接、外部脚本/样式和嵌套 iframe；可用自带 CSS、内联脚本、
Canvas、Web Audio 及 data/blob 媒体。不支持 CDN 包、远程网页嵌入或地图提供商自动接入。
音频须由用户点击启动，不依赖自动播放；iframe 自动报告高度，宿主限制在 50–4000px。
内置基本样式和少量布局工具类，不是完整 Tailwind；更复杂样式直接写 CSS。
主题通过 `--viz-text`、`--viz-text-secondary`、`--viz-card`、`--viz-panel`、`--viz-border`、
`--viz-accent`、`--viz-accent-fg`、`--viz-font` 传入，并跟随宿主主题更新。

`img/audio/video` 的附件 `src` 和视频 `poster` 自动桥接；脚本可使用
`await AppBlock.resolveAsset('attachment://att_ID', 'image'|'audio'|'video')`。
宿主沿用 `resolveAsset`，验证 MIME 和大小后传送字节，由 iframe 创建和持有 Blob URL；
可在块内 fetch 此 Blob URL 供 Web Audio 解码，不能 fetch 外部地址。
只接受附件引用或同源的 /files/att_ID 路径，不提供任意带凭据 HTTP 代理；不允许重定向。
默认每份附件最多 10 MiB，每个块累计传送最多其三倍，卸载时取消读取和回收 Blob URL。

AppBlock 内部状态和交互留在本地。显式点击调用
`AppBlock.continueConversation({text:'继续',state:{tempo:120}})` 时复用宿主 `onAction`，
动作带当前消息 ID 和 `state._appBlocks[app_block_id]`，信号随块卸载取消。
`AppBlock.onDispose(fn)` 注册额外清理；普通计时器、动画帧及 Web Audio 上下文由框架跟踪。
换消息、替换源码和卸载时销毁 iframe。错误通过 `appblock-error` 上报，不破坏相邻原生内容。
AppBlock 的 JS 在 iframe 主线程执行，不具有原生 DIL Worker 的计算超时隔离。

需要与原生组件联动时，外层可绑定 `data={...}`、`value={state}`、`onChange={setState}`。
这些表达式在 DIL Worker 求值，只有最大 64 KiB 的 `{data,value}` JSON 通过私有通道进入
iframe；函数和 DIL setter 不进入 iframe。应用订阅 `AppBlock.onUpdate(({data,value})=>...)`
获取初始输入及后续变化，该方法返回取消订阅函数。用户操作时调用
`await AppBlock.emit(nextValue)`，通过原生 onChange 更新 DIL 状态，相邻控件、图表和其他
绑定同一状态的块都会跟随更新。数据变化不重建 iframe，也不触发模型；原生“继续对话”
自动携带这份共享命名状态。无需绑定的内部状态继续留在块内。
输入回调期间禁止回传，同值更新去重，卸载后停止同步。`onUpdate` 只更新应用的显示和
内部变量，不在其中 emit；异步用户动作如需多字段变化，应合并成一个对象再 emit。

```html
{@body const [tempo,setTempo] = DIL.useState(120)}
<slider label="速度" min={60} max={200} value={tempo} onChange={setTempo}/>
<text>当前速度：**{tempo} BPM**</text>
<AppBlock title="节奏控制" app_block_id="tempo" value={tempo} onChange={setTempo}>
  <button id="faster">加快</button><span id="current"></span>
  <script>
    let tempo = 120;
    AppBlock.onUpdate(({value}) => {
      tempo = Number(value);
      document.getElementById('current').textContent = tempo + ' BPM';
    });
    document.getElementById('faster').onclick = () => AppBlock.emit(Math.min(200, tempo + 5));
  </script>
</AppBlock>
```

默认每条消息最多 8 个活动块，消息源码仍受 128 KiB 限制。宿主可配置：
`appBlocks: {maxBlocks:8,maxAssetBytes:10485760}`；`appBlocks:false` 禁用执行，
`componentPolicy.AppBlock` 也可 hide/fallback。普通 Markdown 和静态模式均不执行 AppBlock。
原生表达式中的 `**¥{amount}**` 会跨表达式节点配对为加粗，不将求值结果重新解析为 Markdown。

## 可选动画与 transitions.dev

入场和布局动画由前端 JS 参数控制，默认关闭，与原生时间轴相互独立。
轻量过渡是 SDK 的宿主实现，不依赖远程脚本或第三方动画库：

```js
const view = IntelligentUI.mount(element, {
  motion: {
    enabled: true,
    enter: 'fade-up',   // 'fade'（默认）/ 'fade-up' / 'none'
    duration: 200,      // 轻量过渡 0..1000ms；0 跳过所有动画
    stagger: 30,        // 0..200ms；同批新区域依次出现，累计延迟最多 600ms
    layout: true,      // 可选布局过渡，默认 false
  },
});
// true 使用默认轻量淡入；false 或省略表示关闭。
view.configure({ motion: false });
view.configure({ motion: { enabled: true, enter: 'fade', duration: 180 } });
```

同一消息内按稳定 key/节点位置识别已展示区域，仅首次出现时入场；同一个 key 的区域
移除再出现也不重播。流式文字追加、重复的完成更新、本地状态更新都不重播入场动画。
布局过渡仅用于实际变化的已有区域。普通说明文字、字面代码和静态展示模式不参与动画。
每帧最多处理 24 个区域；同一帧的流式更新合并，嵌套新区域由外层一次动画覆盖。
超出单帧预算的区域直接显示，不排队延迟内容。generation 的时长由其回调参数控制。
动态更新 motion 配置不重新编译程序、不更换 DOM、不清空命名状态；configure 对 motion
对象采用完整替换，未指定的字段恢复默认值。

[transitions.dev UI generation](https://github.com/Jakubantalik/transitions.dev/tree/main/skills/transitions-ui-generation)
的点阵线稿效果可通过可信宿主回调接入，它的 API 返回 `{ finished, cancel }`：

```js
// 按上游许可在应用中引入 ui-generation.js 和 ui-generation.css。
// CSS 应加载到宿主文档：上游覆盖层挂在 document.body，而不是 SDK 的 Shadow DOM。
import { generate } from './ui-generation.js';

await document.fonts.ready;
const view = IntelligentUI.mount(element, {
  renderStrategy: 'complete',
  motion: {
    enabled: true,
    generation: node => generate(node, { mode: 'skeleton', duration: 2400 }),
  },
});
```

完整生成效果仅在 complete 模式首次完整面板布局后调用一次，随后重复 update、交互和
配置更新不自动重播；progressive 模式使用轻量入场，不将已显示 UI 再隐藏。
修改完整文本、滚动、窗口尺寸变化、用户点击/聚焦/键盘操作、关闭动画或销毁实例时，
会取消生成效果并恢复原有 inline opacity/clip-path/filter/transition。
消息 ID 改变后视作一份新结果，独立管理动画。

SDK 不内置 transitions.dev 素材或工具、不安装其 CLI；应用提供 generation 回调即可。
该仓库的动画/skills 使用单独许可，不能误认为全部 MIT，也不能将其作为竞争动画库
重新分发；在应用引入前按自己的分发形式核对
[上游 LICENSE](https://github.com/Jakubantalik/transitions.dev/blob/main/LICENSE)。
SDK 的适配测试使用匹配上游 API 的运行对象验证触发、取消、失败和恢复行为。
另通过命令行将实际上游 runtime 与构建后的 IIFE、DIL Worker 源码联调，验证正常完成和
取消时覆盖层清理；该联调使用 jsdom 模拟布局与 iframe 传输，不替代真实浏览器视觉验证。

系统 `prefers-reduced-motion: reduce` 时跳过全部效果；动画 API 不可用时直接展示内容，
adapter 或动画抛错时通过 `onError` 的 `motion-error` 通知并恢复显示，不重试动画。
生成效果最多运行 5 秒，超时会 cancel 并恢复实际 UI，避免错误的适配器一直隐藏内容。
自定义 generation 回调是宿主可信代码，应负责其外部覆盖层的创建与 cancel 清理，
不得由模型字符串提供。上游效果需要先稳定布局，图片影响尺寸时还需应用等待图片加载。

## 沿用应用的 Markdown 渲染器

`mount(element, { markdownRenderer(container, source) { ... } })` 可接入应用已有的
Markdown 实现。它在宿主执行，应用须先净化模型输入再创建 DOM。启用后，编译器会
保留文档级普通 Markdown 片段的原始文本，代码围栏和转义不被重新解释为 DIL；状态
声明和未完成的构造仍被隐藏。含求值表达式的段落继续使用 DIL 的内联渲染。
组件内部沿用受控组件语法。没有回调时 SDK 默认行为保持原样。

回调只在片段文本变化时调用，返回可选 cleanup 函数；替换片段或销毁实例时执行清理。
普通 Markdown 片段的更新不会重建旁边的交互控件。回调抛错时使用安全静态渲染降级，
并通过 `onError` 的 `markdown-render-error` 通知宿主。静态显示模式也支持此回调。

## 代码示例与协议边界

Markdown 代码围栏（反引号或波浪线）、行内反引号，以及 `<code>` / `<pre>` 的内容
优先视作字面代码；即使围栏尚未闭合，内部标签、表达式和 DIL 声明也不会执行。
SVG、HTML、sh、py 和 Markdown 示例可以正常流式输出并显示源码；整条回答是代码块
也不会自动拆掉围栏。嵌套 Markdown 围栏时使用更长的外层围栏或波浪线。

未加代码标记的 `<svg>…</svg>` 是绘图组件，`{expression}` 是表达式，这是明确的
DIL 语法。普通正文需要字面花括号/尖括号时使用反引号或 `\{` / `\<` 转义。
裸露的相同字符串无法同时表达“执行组件”和“展示源码”；不通过语义猜测切换。
已有普通 Markdown 消息可由前端传 `format: 'markdown'`，完全跳过 DIL。
