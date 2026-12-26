import { DilSandbox } from '../vendor/dil/sandbox.js';
import frameDocument from '../.cache/runner.html?raw';

export function createSandbox(callbacks: Record<string, any>, container: HTMLElement) {
  return new DilSandbox({ ...callbacks, container, frameDocument });
}
