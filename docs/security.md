# 隔离与安全边界

- DIL 源码视为不可信输入。动态表达式由隐藏的隔离 iframe 和 Worker 计算，宿主渲染受控组件。不要在宿主页面用 eval 或 Function 执行模型输出。
- AppBlock 允许内联 HTML、CSS 和 JavaScript，使用独立可见的沙箱 iframe。纯原生场景可以在挂载时指定 `appBlocks: false`。默认禁止文件下载。
- `renderers`、`apps`、`markdownRenderer`、`resolveAsset` 和 `onAction` 属于宿主信任边界。只注册经过审查的实现。自定义 Markdown 渲染器必须先清理不可信 HTML。
- 打开链接、继续对话或写入业务数据前，宿主需要检查目标、参数和用户权限。模型生成的状态不能用来证明身份。
- 使用自己控制的资源解析器限制媒体来源。不要向模型、前端代码或状态快照提供服务端凭据。
- 浏览器部署需结合站点的 CSP 测试 iframe、Worker、字体和样式。保留沙箱隔离，遇到不兼容时可使用 `mode: 'fallback'` 降级并用 `onError` 记录错误。
- Playground 只绑定本机回环地址，仅提供示例、预览页面和已构建的脚本。不要把本地开发服务直接暴露到公网。
