import { createConfigForNuxt } from '@nuxt/eslint-config/flat'

export default createConfigForNuxt({
  features: { stylistic: true },
}).append({
  ignores: ['**/.nuxt/**', '**/.output/**', '**/dist/**'],
}).append({
  // Page components are named by their route, and the e2e fixture needs `index` and `login`.
  files: ['tests/e2e/fixtures/**/pages/*.vue'],
  rules: { 'vue/multi-word-component-names': 'off' },
})
