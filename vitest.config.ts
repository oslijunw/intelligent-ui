import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { 'process.env.NODE_ENV': '"test"' },
  test: { environment: 'jsdom', fileParallelism: false, include: ['tests/*.test.ts', 'tests/*.test.tsx'] },
});
