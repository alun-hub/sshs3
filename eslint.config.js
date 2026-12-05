import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import security from 'eslint-plugin-security';

// Size ratchet (project rule: files over ~800 non-blank, non-comment lines must not grow; split them
// instead). Every source file currently over 800 code lines has a ceiling just above its size today
// (rounded up to 25); every other source file is held to 800. Lower a ceiling when a file is split.
// Never raise one to make a build pass.
const MAX_LINES_DEFAULT = 800;
const MAX_LINES_OPTIONS = { skipBlankLines: true, skipComments: true };
const LARGE_FILE_CEILINGS = {
  'src/main/IpcBridge.ts': 1375,
  'src/main/services/TeamVaultService.ts': 1275,
  'src/renderer/src/components/ConnectionModal/ConnectionManagerModalBody.tsx': 1275,
  'src/main/services/ProfileSyncService.ts': 1250,
  'src/renderer/src/components/ConnectionModal/SSHProfileForm.tsx': 1150,
  'src/renderer/src/components/FileManager/FileEditorModal.tsx': 1150,
  'src/renderer/src/components/TerminalView.tsx': 1150,
  'src/renderer/src/components/FileManager/DirectorySyncModal.tsx': 1125,
  'src/renderer/src/components/FileManager/FilePane.tsx': 1100,
  'src/preload/index.ts': 975,
  'src/renderer/src/components/SettingsModal/TeamVaultDetailPanel.tsx': 975,
  'src/main/smartcard/SmartcardCoordinator.ts': 950,
  'src/renderer/src/components/ConnectionModal/K8sConnectionTree.tsx': 925,
  'src/main/storage/S3StorageProvider.ts': 875,
  'src/shared/types/ipc.ts': 875,
  'src/renderer/src/components/FileManager/FileList.tsx': 875,
  'src/renderer/src/components/SettingsModal/SyncSettingsPanel.tsx': 850,
  'src/renderer/src/components/SettingsModal/SyncTargetForm.tsx': 825,
};

export default tseslint.config(
  {
    ignores: ['dist', 'dist-electron', 'node_modules', 'coverage', '*.config.js', '*.config.ts', '.claude/**', '.superpowers/**', 'pieces/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/renderer/**/*.{ts,tsx}', 'tests/renderer/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      // Only the long-standing hook rules; eslint-plugin-react-hooks v7 bundles
      // React Compiler-oriented rules (static-components, set-state-in-effect, ...)
      // under "recommended" which don't apply since this project doesn't use the compiler.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    files: ['src/main/**/*.{ts,cjs}', 'src/preload/**/*.ts', 'src/shared/**/*.ts', 'scripts/**/*.{mjs,js}'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    // Security lint for the privileged (main/preload) processes. Non-literal fs paths
    // and object-injection are noisy by design in a file manager, so they stay off;
    // everything else (eval, child_process, unsafe regex, buffer asserts, ...) is an error.
    files: ['src/main/**/*.{ts,cjs}', 'src/preload/**/*.ts'],
    plugins: { security },
    rules: {
      ...security.configs.recommended.rules,
      'security/detect-non-literal-fs-filename': 'off',
      'security/detect-object-injection': 'off',
    },
  },
  {
    files: ['**/*.cjs'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'off',
      'no-console': 'off',
    },
  },
  {
    files: ['src/**/*.{ts,tsx,cjs}'],
    ignores: ['**/*.test.ts', '**/*.test.tsx', '**/*.d.ts'],
    rules: { 'max-lines': ['error', { max: MAX_LINES_DEFAULT, ...MAX_LINES_OPTIONS }] },
  },
  ...Object.entries(LARGE_FILE_CEILINGS).map(([file, max]) => ({
    files: [file],
    rules: { 'max-lines': ['error', { max, ...MAX_LINES_OPTIONS }] },
  })),
  {
    // Everything in the main process goes through src/main/log so it is levelled, masked and persisted.
    files: ['src/main/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: { 'no-console': 'error' },
  }
);
