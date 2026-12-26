import { describe, expect, it } from 'vitest';
import { extractAppBlocks } from '../src/appblocks';
import { compileSource } from '../src/compiler';
import harness from './worker-harness.cjs';

export const drum = `<AppBlock title="Drum Lab" app_block_id="drums" variant="inline">
<style>#dl{color:var(--viz-text)}</style>
<div id="dl" data-hint="</AppBlock>"><button id="play">播放</button></div>
<!-- </AppBlock> -->
<script>(()=>{const example="</AppBlock>";document.querySelector('#play').onclick=()=>{const a=new AudioContext();a.resume()}})();</script>
</AppBlock>`;

describe('opaque AppBlock source extraction', () => {
  it.each(['APPBlock', 'appblock', 'APPBLOCK', 'aPpBlOcK'])('extracts %s with mixed closing case and preserves its program', tag => {
    const html = '<DIV id="KeepCase"><SCRIPT>const Message="</APPBlock>";</SCRIPT></DIV>';
    const source = `<${tag} title="KeepCase" app_block_id="case">${html}</appBLOCK>`;
    const result = extractAppBlocks(source);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toMatchObject({ complete: true, title: 'KeepCase', html });
    expect(result.blocks[0].error).toBeUndefined();
    expect(result.blocks[0].ref).toBe(extractAppBlocks(`<AppBlock title="KeepCase" app_block_id="case">${html}</AppBlock>`).blocks[0].ref);
    expect(extractAppBlocks(`<${tag}><appblock>x</APPBLOCK></${tag}>`).blocks[0].error).toContain('Nested');
    expect(extractAppBlocks(`<CODE>${source}</code>`).blocks).toEqual([]);
    expect(extractAppBlocks('`' + source + '`').blocks).toEqual([]);
  });

  it('does not expose or execute partial mixed-case AppBlocks during streaming', () => {
    const source = '<APPBlock app_block_id="stream-case"><script>window.KeepCase=1</script></appblock><TEXT>After</text>';
    const worker = harness.createWorkerHarness();
    for (let end = 0; end <= source.length; end++) {
      const result = compileSource(source.slice(0, end), { streaming: true });
      if (!end) worker.createRunner('stream-case', { compiledDil: result.code, constants: result.constants, appData: result.appData });
      else worker.setCompiledDil({ compiledDil: result.code, constants: result.constants, appData: result.appData });
      expect(harness.text(worker.latest?.tree)).not.toContain('window.KeepCase');
      expect(worker.messages.filter((m: any) => m.kind === 'failure')).toEqual([]);
    }
    expect(harness.nodes(worker.latest.tree, 'AppBlock')).toHaveLength(1);
    expect(harness.text(worker.latest.tree)).toContain('After');
  });

  it('keeps raw HTML/JS outside the DIL compiler, while preserving surrounding native UI', () => {
    const result = compileSource('<card>Native</card>\n' + drum + '\nAfter');
    expect(result.diagnostics).toEqual([]); expect(result.appBlocks).toHaveLength(1);
    expect(result.appBlocks[0]).toMatchObject({ id: 'drums', title: 'Drum Lab', complete: true });
    expect(result.appBlocks[0].html).toContain('new AudioContext()');
    expect(JSON.stringify(result.constants)).not.toContain('new AudioContext');
    expect(result.code).not.toContain('AudioContext');
    const worker = harness.createWorkerHarness(); worker.createRunner('app', { compiledDil: result.code, constants: result.constants, appData: result.appData });
    expect(harness.nodes(worker.latest.tree, 'AppBlock')).toHaveLength(1);
    expect(harness.nodes(worker.latest.tree, 'card')).toHaveLength(1);
    expect(harness.text(worker.latest.tree)).toBe('NativeDrum LabAfter');
  });

  it('every prefix compiles and raw body never becomes native text or code', () => {
    const worker = harness.createWorkerHarness();
    for (let i = 0; i <= drum.length; i++) {
      const result = compileSource(drum.slice(0, i));
      const payload = { compiledDil: result.code, constants: result.constants, appData: result.appData };
      if (!i) worker.createRunner('stream', payload); else worker.setCompiledDil(payload);
      expect(worker.messages.filter((m: any) => m.kind === 'failure' || (m.kind === 'response' && !m.ok))).toEqual([]);
      expect(harness.text(worker.latest?.tree)).not.toMatch(/AudioContext|<script|#dl|data-hint|const example/);
      if (i < drum.length) expect(result.appBlocks.filter(b => b.complete)).toHaveLength(0);
    }
  });

  it.each([
    '```html\n' + drum + '\n```', '~~~~html\n' + drum + '\n~~~~', '`' + drum + '`', '``' + drum + '``',
    '<pre>' + drum + '</pre>', '<code>' + drum + '</code>', '<!-- ' + drum + ' -->',
    '<text title="<AppBlock title=\'no\'>">literal</text>',
    '{@body const example = ' + JSON.stringify(drum) + '}', '\\<AppBlock title="literal">x</AppBlock>',
  ])('does not activate literal examples: %s', source => {
    expect(extractAppBlocks(source).blocks).toEqual([]);
  });

  it('keeps references stable on prose append and changes them only with completed source revisions', () => {
    const first = extractAppBlocks(drum).blocks[0];
    expect(extractAppBlocks(drum + '\nMore').blocks[0].ref).toBe(first.ref);
    const changed = extractAppBlocks(drum.replace('播放', '开始')).blocks[0];
    expect(changed.key).toBe(first.key); expect(changed.ref).not.toBe(first.ref);
    const pending = extractAppBlocks(drum.slice(0, -1)).blocks[0];
    expect(pending.key).toBe(first.key); expect(pending.complete).toBe(false);
  });

  it('rejects invalid metadata, duplicate ids and nested blocks within their own regions', () => {
    const blocks = extractAppBlocks(drum + drum + '<AppBlock title={name}>bad</AppBlock>').blocks;
    expect(blocks[1].error).toContain('Duplicate'); expect(blocks[2].error).toContain('quoted');
    expect(extractAppBlocks('<AppBlock><AppBlock>x</AppBlock></AppBlock>').blocks[0].error).toContain('Nested');
    expect(extractAppBlocks('<AppBlock/>').blocks[0]).toMatchObject({ complete: true, error: 'AppBlock requires HTML content' });
    expect(extractAppBlocks('<AppBlock title="{safe}&quot;">x</AppBlock>').source).toContain('\\{safe\\}');
  });

  it('maps diagnostics after a substituted block back to original coordinates', () => {
    const source = drum + '\n<text>{missing + }</text>';
    const native = compileSource('<text>{missing + }</text>');
    const result = compileSource(source);
    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(result.diagnostics[0].line).toBe(native.diagnostics[0].line + drum.split('\n').length);
    const extracted = extractAppBlocks(source), at = extracted.source.indexOf('missing');
    expect(extracted.originalOffset(at)).toBe(source.indexOf('missing'));
  });

  it('compiles bound inputs in DIL while keeping the application body opaque at every prefix', () => {
    const source = `{@body const [tempo,setTempo] = DIL.useState(120)}
<AppBlock title="Lab" app_block_id="bound" data={{label:"tempo",items:[1,2]}} value={tempo} onChange={next=>setTempo(next)}>
<button>Update</button><script>window.localOnly={x:1}</script></AppBlock>`;
    const worker = harness.createWorkerHarness();
    for (let i = 0; i <= source.length; i++) {
      const result = compileSource(source.slice(0, i));
      const payload = { compiledDil: result.code, constants: result.constants, appData: result.appData };
      if (!i) worker.createRunner('binding-prefix', payload); else worker.setCompiledDil(payload);
      expect(worker.messages.filter((m: any) => m.kind === 'failure' || (m.kind === 'response' && !m.ok))).toEqual([]);
      expect(harness.text(worker.latest?.tree)).not.toContain('localOnly');
    }
    const props = harness.nodes(worker.latest.tree, 'AppBlock')[0].p;
    expect(props).toMatchObject({ value: 120, data: { label: 'tempo', items: [1, 2] }, onChange: { __dilFn: expect.any(String) } });
  });

  it('extracts a streamed AppBlock after native conditionals and loops instead of treating their terminators as regex', () => {
    const before = `{@body const [show,setShow] = DIL.useState(true)}
{#if show}<text>Before</text>{:else}<text>Hidden</text>{/if}
{#each [1,2] as item}<text>{item}</text>{/each}\n`;
    const source = before + drum + '\n<text>After</text>', start = source.indexOf('<AppBlock');
    const worker = harness.createWorkerHarness();
    for (let end = start; end <= source.length; end++) {
      const result = compileSource(source.slice(0, end), { preserveMarkdown: true });
      const payload = { compiledDil: result.code, constants: result.constants, appData: result.appData };
      if (end === start) worker.createRunner('after-controls', payload); else worker.setCompiledDil(payload);
      expect(worker.messages.filter((m: any) => m.kind === 'failure' || (m.kind === 'response' && !m.ok))).toEqual([]);
      expect(harness.text(worker.latest?.tree)).not.toMatch(/AudioContext|<script|const example/);
      for (const node of harness.nodes(worker.latest?.tree, 'AppBlock')) {
        expect(result.appBlocks.find(block => block.ref === node.p.ref)).toBeDefined();
      }
    }
    expect(harness.nodes(worker.latest.tree, 'AppBlock')).toHaveLength(1);
    expect(harness.text(worker.latest.tree)).toContain('Before12Drum LabAfter');
  });
});
