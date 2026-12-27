import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { compileSource } from '../src/compiler';
import harness from './worker-harness.cjs';

const ids = ['projectile', 'incline', 'collision', 'pendulum', 'resonance', 'orbit',
  'electric-field', 'lorentz', 'velocity-selector', 'mass-spectrometer', 'induction', 'generator', 'lc'];
const source = (id: string) => readFileSync('examples/' + id + '.dil', 'utf8');

function run(text: string, initialState: Record<string, number>) {
  const compiled = compileSource(text);
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.appBlocks).toEqual([]);
  const w = harness.createWorkerHarness();
  w.createRunner('physics', {compiledDil: compiled.code, constants: compiled.constants, appData: compiled.appData,
    diagnostics: {enabled:true, sourceVersion:1}, initialState});
  return w;
}

// Read the actual sample values computed by the DIL program, before label rounding.
function probe(id: string, expression: string, state: Record<string, number> = {}, fraction = 0.5) {
  const w = run(source(id) + '\n<text>{JSON.stringify(' + expression + ')}</text>', state);
  const length = harness.nodes(w.latest.tree, 'timeline')[0].p.duration;
  w.timelineFrame(fraction * length);
  expect(w.latest.reason).toBe('timeline');
  return JSON.parse(harness.text(harness.nodes(w.latest.tree, 'text').at(-1)));
}

it.each(ids)('%s has two native, seekable versions with finite SVG and math', id => {
  for (const lang of ['', 'en/']) {
    const w = run(source(lang + id), {});
    const duration = harness.nodes(w.latest.tree, 'timeline')[0].p.duration;
    expect(harness.nodes(w.latest.tree, 'math').length).toBeGreaterThan(0);
    for (const f of [0, 0.25, 0.75, 1, 0.25]) {
      w.timelineFrame(duration * f);
      expect(w.latest.reason).toBe('timeline');
      const svg = harness.nodes(w.latest.tree, 'svg')[0];
      expect(JSON.stringify(svg)).not.toMatch(/NaN|undefined|Infinity|\bnull\b/);
      expect(harness.nodes(svg, 'polyline').length).toBeGreaterThan(0);
    }
    expect(w.messages.filter((m: any) => m.kind === 'failure' || m.stage === 'evaluate')).toEqual([]);
  }
});

it('compares complementary launches and resolves the static friction threshold', () => {
  const [distance, vertical] = probe('projectile','[range,vy]',{angle:30});
  expect(vertical).toBeCloseTo(0, 8);
  expect(distance).toBeCloseTo(probe('projectile','range',{angle:60}), 8);
  expect(probe('projectile','range',{angle:45})).toBeGreaterThan(distance);
  expect(probe('incline','[distance,accel]',{angle:15,mu:0.5})).toEqual([0,0]);
  const [s, a, work] = probe('incline','[distance,accel,reading]',{angle:30,mu:0.3},1);
  expect(s).toBeCloseTo(5); expect(a).toBeGreaterThan(0);
  expect(work[0]+work[1]).toBeCloseTo(a*s);
});

it('conserves momentum for every impact and energy for elastic impact', () => {
  for (const elasticity of [0, 0.5, 1]) {
    const [p,k,u,v] = probe('collision','[momentum,energy,u,v]',{elasticity},0.8);
    expect(p).toBeCloseTo(6); expect(v-u).toBeCloseTo(3*elasticity);
    expect(k).toBeCloseTo(6+3*elasticity*elasticity);
  }
});

it('tracks identical vs perturbed double pendulums and resonance damping', () => {
  expect(probe('pendulum','gap',{offset:0})).toBe(0);
  expect(probe('pendulum','gap')).toBeGreaterThan(0.1);
  const [a,peak] = probe('resonance','[amplitude,peak]',{omega:4,damping:1});
  expect(peak).toBeCloseTo(Math.sqrt(15.5));
  expect(a).toBeCloseTo(0.25);
  expect(probe('resonance','amplitude',{omega:4,damping:2})).toBeCloseTo(a/2);
});

it('distinguishes orbital escape and bounds numerical energy drift', () => {
  for (const ratio of [0.85,1,1.4,1.45,1.7]) {
    const [bound,e,k,p] = probe('orbit','[bound,energy,...reading]',{ratio},1);
    expect(bound).toBe(ratio<Math.SQRT2);
    expect(k+p).toBeCloseTo(e,6);
  }
});

it('keeps magnetic force perpendicular to velocity and reverses bending with charge', () => {
  for (const charge of [-1,1]) {
    const [r,vx,vy,fx,fy] = probe('lorentz','[radius,vx,vy,fx,fy]',{charge},0.125);
    expect(r).toBe(2); expect(Math.sign(vy)).toBe(charge);
    expect(fx*vx+fy*vy).toBeCloseTo(0,8);
  }
});

it('balances the selector and handles either field sign, zero fields and reversed charge', () => {
  for (const field of [-1,1]) {
    expect(probe('velocity-selector','passes',{electric:-field*1.5,field})).toBe(true);
  }
  for (const charge of [-1,1]) {
    expect(probe('velocity-selector','finish[1]',{charge,electric:1.5})).toBeCloseTo(charge*0.6);
    expect(probe('velocity-selector','finish[1]',{field:0,charge,electric:-1})).toBeCloseTo(-charge*0.6);
  }
  expect(probe('velocity-selector','finish',{field:0,electric:0})[0]).toBeCloseTo(3.2);
  expect(probe('velocity-selector','passes',{field:0,electric:0})).toBe(true);
});

it('shows the detector immediately and clears stale hits after a control change', () => {
  const w = run(source('mass-spectrometer'), {});
  const svg = () => harness.nodes(w.latest.tree, 'svg')[0];
  const labels = () => harness.text(svg());
  const click = (label: string) => {
    const button = harness.nodes(w.latest.tree, 'button').find((n: any) => harness.text(n) === label);
    w.trigger(button.p.onClick.__dilFn, []);
    w.timelineFrame(6);
    expect(JSON.stringify(svg())).not.toMatch(/NaN|Infinity|undefined/);
  };
  expect(harness.nodes(w.latest.tree, 'timeline')[0].p.autoplay).toBe(true);
  expect(svg().p.minWidth).toBeUndefined();
  expect(harness.text(w.latest.tree)).not.toMatch(/预测|判定|验证/);
  expect(labels()).toContain('Ne-20');
  expect(labels()).toContain('Ne-22');
  click('只留 Ne-20');
  expect(labels()).not.toContain('Ne-22');
  click('只留 Ne-22');
  expect(labels()).not.toContain('Ne-20');
  click('反转电场');
  expect(labels()).toContain('无信号');
  expect(labels()).not.toMatch(/Ne-2[02]/);
  click('基线');
  expect(labels()).toContain('Ne-22');
  click('反转分析磁场');
  expect(labels()).toContain('Ne-20');
  click('电荷反号');
  expect(labels()).toContain('无信号');
  click('反转加速极性');
  expect(labels()).toContain('Ne-20');
});

it('preserves the zero-field path and updates both versions on charge changes', () => {
  for (const dir of ['', 'en/']) {
    const w = run(source(dir+'electric-field'), {});
    const track = () => harness.nodes(w.latest.tree,'polyline')[2].p.points;
    w.timelineFrame(5);
    const original = track();
    const change = (tag: string, value: number | string) => {
      w.trigger(harness.nodes(w.latest.tree,tag)[0].p.onChange.__dilFn,[value]);
      w.timelineFrame(5);
      expect(track()).not.toMatch(/NaN|Infinity|undefined/);
    };
    change('segmented-control','negative');
    expect(track()).not.toBe(original);
    change('slider',0);
    const zero = track();
    change('segmented-control','positive');
    expect(track()).toBe(zero);
  }
});

it('checks Faraday polarity, generator phase and LC energy exchange', () => {
  const [inbound,center,outbound,derivative] = probe('induction',
    '[emf(.25),emf(.5),emf(.75),(flux(.25001)-flux(.24999))/(.00002*span)]');
  expect(inbound).toBeCloseTo(-derivative,5); expect(center).toBeCloseTo(0);
  expect(outbound).toBeCloseTo(-inbound);
  expect(probe('induction','emf(.25)',{polarity:-1})).toBeCloseTo(outbound);
  const [peak,zero,quarter] = probe('generator','[peak,graph(0),graph(1/12)]');
  expect(peak).toBeCloseTo(Math.PI); expect(zero[0]).toBeCloseTo(0); expect(quarter[0]).toBeCloseTo(peak);
  const [initial,magnetic,total,energy] = probe('lc','[graph(0),graph(period/4/span),total,reading]',{},0.34);
  expect(initial[0]).toBeCloseTo(total); expect(magnetic[1]).toBeCloseTo(total);
  expect(energy[0]+energy[1]).toBeCloseTo(total);
});
