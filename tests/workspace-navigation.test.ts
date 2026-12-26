import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import harness from './worker-harness.cjs';

vi.mock('../src/sandbox',async()=>{
  const {default:harness}=await import('./worker-harness.cjs');
  return {createSandbox:(callbacks:any)=>new harness.TestSandbox(callbacks)};
});
import {mount, type Options} from '../src/index';

const flush=async()=>{await Promise.resolve();await Promise.resolve();await new Promise(resolve=>setTimeout(resolve,0));};
let container:HTMLDivElement,views:{destroy():void}[];
beforeEach(()=>{container=document.createElement('div');document.body.append(container);views=[];harness.instances.length=0;});
afterEach(()=>{views.forEach(view=>view.destroy());container.remove();vi.restoreAllMocks();});
function sdk(options:any={}){const view=mount(container,options);views.push(view);return view;}
// Simulate a host that owns same-origin navigation without any app dependencies.
function navigationHost({onNavigate, onStatus}: {onNavigate: (url:string) => void; onStatus?: (s:string) => void}) {
  const options: Options = {
    onAction(action) {
      if (action.type === 'open_url' && !action.signal.aborted) onNavigate(action.params.url);
    },
    onError(error) { onStatus?.(error.message); },
    renderers: {
      'object-ref': props => {
        const node = document.createElement('span');
        const update = (value: Record<string, unknown>) => { node.textContent = String(value.name); };
        update(props);
        return { node, update };
      },
      link: props => {
        const node = document.createElement('a');
        const update = (value: Record<string, unknown>) => {
          node.removeAttribute('href');
          if (typeof value.href !== 'string') return;
          const url = new URL(value.href, location.href);
          if (url.origin !== location.origin) return;
          node.href = url.href;
          node.onclick = event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            if (!value.onClick) onNavigate(url.href);
          };
        };
        update(props);
        return { node, update };
      },
    },
  };
  const view = sdk(options);
  return {
    render(text: string, messageId: string) { view.update({ messageId, text }); },
  };
}
const shadow=()=>container.querySelector('[data-intelligent-ui]')!.shadowRoot!;

describe('real DIL navigation clicks',()=>{
 it('resolves a relative URL before SDK dispatch, keeping message and state',async()=>{
  const onAction=vi.fn(),onError=vi.fn(),view=sdk({onAction,onError});
  view.update({messageId:'saved-message',text:'{@body const [choice,setChoice]=DIL.useState("rule-1")}<button onClick={()=>GenUI.openUrl("/?page=rules&referenceKind=Rule&referenceId=rule-1&referenceVersion=2")}>打开规则页面</button>'});
  await flush();expect(onAction).not.toHaveBeenCalled();shadow().querySelector('button')!.click();await flush();
  expect(onAction).toHaveBeenCalledTimes(1);expect(onError).not.toHaveBeenCalled();
  expect(onAction.mock.calls[0][0]).toMatchObject({type:'open_url',params:{url:window.location.origin+'/?page=rules&referenceKind=Rule&referenceId=rule-1&referenceVersion=2'},messageId:'saved-message',state:{choice:'rule-1'}});
 });
 it('a reply button routes through host navigation after SDK validation',async()=>{
  const onNavigate=vi.fn(),onStatus=vi.fn(),host=navigationHost({onNavigate,onStatus});
  host.render('<object-ref kind="Rule" objectId="rule-1" version={2} name="规则1"/><button onClick={()=>GenUI.openUrl("/?page=rules&referenceKind=Rule&referenceId=rule-1&referenceVersion=2")}>打开规则页面</button>','restored-answer');
  await flush();expect(onNavigate).not.toHaveBeenCalled();
  const button=[...shadow().querySelectorAll('button')].find(node=>node.textContent==='打开规则页面')!;button.click();await flush();
  expect(onNavigate).toHaveBeenCalledTimes(1);expect(new URL(onNavigate.mock.calls[0][0]).searchParams.get('referenceId')).toBe('rule-1');expect(onStatus).not.toHaveBeenCalled();
 });
 it('a generated lightweight link navigates on click and keeps normal modified-click behavior',async()=>{
  const onNavigate=vi.fn(),host=navigationHost({onNavigate});
  host.render('<link href="/?page=assets&assetTab=model&modelKind=ScenarioRuleConfig">查看场景 ↗</link>','link-answer');
  await flush();const link=shadow().querySelector('a')!;expect(link.getAttribute('href')).toContain('/?page=assets');expect(onNavigate).not.toHaveBeenCalled();
  const click=new MouseEvent('click',{bubbles:true,cancelable:true});link.dispatchEvent(click);await flush();expect(click.defaultPrevented).toBe(true);expect(onNavigate).toHaveBeenCalledTimes(1);
  // Record the host result first, then stop jsdom's simulated document navigation.
  const modified = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
  let intercepted: boolean | undefined;
  link.addEventListener('click', event => { intercepted = event.defaultPrevented; event.preventDefault(); }, { once: true });
  link.dispatchEvent(modified);
  expect(intercepted).toBe(false);
  expect(onNavigate).toHaveBeenCalledTimes(1);
 });
 it('link-style historical onClick handlers reach the same navigation callback exactly once',async()=>{
  const onNavigate=vi.fn(),host=navigationHost({onNavigate});
  host.render('<link href="/?page=rules" onClick={()=>GenUI.openUrl("/?page=rules")}>查看规则 ↗</link>','handler-link');
  await flush();shadow().querySelector('a')!.click();await flush();expect(onNavigate).toHaveBeenCalledTimes(1);
 });
 it.each(['javascript:alert(1)','data:text/html,hello','//other.example/?page=rules',''])('continues rejecting an invalid or cross-origin relative URL: %s',async url=>{
  const onAction=vi.fn(),onError=vi.fn(),view=sdk({onAction,onError});
  view.update({messageId:'invalid',text:`<button onClick={()=>GenUI.openUrl(${JSON.stringify(url)})}>跳转</button>`});
  await flush();shadow().querySelector('button')!.click();await flush();expect(onAction).not.toHaveBeenCalled();expect(onError.mock.calls.at(-1)![0].code).toBe('invalid-action-url');
 });
});
