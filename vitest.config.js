import { fileURLToPath } from 'node:url'
import { transform } from 'esbuild'
import { defineConfig } from 'vitest/config'

const typescriptFilePattern = /\.(?:[cm]?ts|tsx)$/

const rootDir = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
	plugins: [
		{
			name: 'transform-standard-decorators',
			enforce: 'pre',
			async transform(code, id) {
				const filename = id.split('?')[0]

				if (!typescriptFilePattern.test(filename) || !code.includes('@'))
					return

				const result = await transform(code, {
					loader: filename.endsWith('tsx')
						? 'tsx'
						: 'ts',
					target: 'es2023',
					format: 'esm',
					sourcefile: filename,
					sourcemap: true,
					tsconfigRaw: {
						compilerOptions: {
							experimentalDecorators: false,
						},
					},
				})

				return { code: result.code, map: result.map }
			},
		},
	],
	test: {
		root: rootDir,
		environment: 'node',
		globals: false,
		include: ['packages/**/**/*.spec.ts'],
		coverage: {
			provider: 'v8',
			reportsDirectory: './coverage',
			include: ['packages/**/src/**/*.ts'],
			exclude: ['**/src/index.ts'],
		},
	},
})
