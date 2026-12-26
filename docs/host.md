# 状态及附件接入

## 交互状态

SDK 将命名的 `DIL.useState` 值作为 JSON 快照提供给宿主。输入框的光标位置、滚动条、临时引用和普通点击没有独立的持久化记录。需要撤销历史时，在 DIL 中显式维护有限的操作列表。

下面的单页示例使用内存存储。销毁视图后再挂载同一个 ID 可以恢复，刷新页面会清空内存。

```js
import { mount } from '@nousagent/intelligent-ui';

const snapshots = new Map();
export function openMessage(container, messageId, text) {
  const view = mount(container, {
    initialState: snapshots.get(messageId),
    onStateChange({ state, signal }) {
      if (!signal.aborted) snapshots.set(messageId, state);
    },
  });
  view.update({ messageId, text, streaming: false });
  return view;
}
```

跨页面恢复时，由宿主按用户、会话和消息保存快照。读取成功后再初始化视图，避免默认值覆盖历史值。初始状态只在首次挂载消费，最大为 32 KiB。状态回调也可能来自初始化，提交前先比对内容。需要支持多端修改时，保存时携带修订号，发生冲突后重新读取。

## 延迟加载

```js
import { createLoader, inspectSource } from '@nousagent/intelligent-ui/loader';
const runtime = createLoader(() => import('@nousagent/intelligent-ui'));

export function needsRuntime(text) {
  return inspectSource(text).kind !== 'markdown';
}

export async function attach(element) {
  const sdk = await runtime.load();
  return sdk.mount(element, { preserveContent: true });
}
```

当识别结果为 Markdown 时，可由宿主用现有安全渲染器先显示正文。等待 `attach` 期间保留最新累计文本和结束标志。完成时检查消息是否仍在页面内，再用返回的实例调用 `update`。

## 资源映射

默认将 `attachment://att_demo` 解析为同源 `/files/att_demo`。使用其他服务时，提供可信的 `resolveAsset`。以下示例只接受附件引用，并将其映射到应用的资源路由。

```js
const options = {
  resolveAsset(reference) {
    const attachment = /^attachment:\/\/(att_[A-Za-z0-9_.-]+)$/.exec(reference);
    if (!attachment) throw new Error('不支持的附件引用');
    return { url: new URL('/media/' + attachment[1], location.origin).href };
  },
};
```

如果宿主使用 AgentKit 文件服务，将示例中的 `/media/` 替换为 `/api/v1/agent_kit/files/`。模型只需使用稳定的附件引用。服务端仍需对访问者和附件执行权限校验。AppBlock 的资源桥只接受受支持的附件引用。
