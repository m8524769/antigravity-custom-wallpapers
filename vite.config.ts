import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  root: resolve(__dirname, 'ui'),
  plugins: [react(), tailwindcss(), viteSingleFile()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'ui/src'),
    },
  },
  build: {
    outDir: resolve(__dirname, 'dist/assets'),
    emptyOutDir: false,
    target: 'es2022',
  },
  fmt: {
    ignorePatterns: ['dist/**', 'pnpm-lock.yaml', 'plugin/assets/**', 'ui/src/components/ui/**'],
    singleQuote: true,
    semi: true,
    sortPackageJson: true,
  },
  lint: {
    ignorePatterns: ['dist/**', 'plugin/assets/**'],
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  staged: {
    '*': 'vp check --fix',
  },
});
