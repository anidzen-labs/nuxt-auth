import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// `#imports` is Nitro's auto-import barrel, which only exists inside a built app. The stub
// stands in for the one export this module reads from it, `@anidzen/nuxt-bff`'s `bffFetch`.
const alias = { '#imports': fileURLToPath(new URL('./tests/helpers/imports.ts', import.meta.url)) }

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'unit',
          environment: 'node',
          include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'e2e',
          environment: 'node',
          include: ['tests/e2e/**/*.test.ts'],
          // Each file builds a real Nuxt app first.
          testTimeout: 60_000,
          hookTimeout: 240_000,
          fileParallelism: false,
        },
      },
    ],
  },
})
