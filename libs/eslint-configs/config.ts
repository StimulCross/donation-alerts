import type { FlatConfig } from '@stimulcross/eslint-config'
import { createConfigFactory, globs } from '@stimulcross/eslint-config'
import format from 'eslint-plugin-format'

const config = createConfigFactory({
	rootDir: import.meta.dirname,
	globalIgnores: ['**/lib/**', '**/dist/**', '**/coverage/**'],
	languageOptions: { ecmaVersion: 2022 },
	integrations: {
		pnpm: true,
		markdown: false,
		stylistic: {
			overrides: {
				'style/operator-linebreak': ['error', 'before', { overrides: { '=': 'after' } }],
			},
		},
		typescript: {
			overrides: { 'ts/naming-convention': 'off' },
		},
	},
	scopes: [
		{
			files: ['pnpm-workspace.yaml'],
			rules: {
				'pnpm/yaml-enforce-settings': 'off',
				'pnpm/yaml-no-duplicate-catalog-item': 'off',
				'pnpm/yaml-no-unused-catalog-item': 'off',
				'pnpm/yaml-blank-lines': 'off',
				'yaml/sort-keys': 'off',
			},
		},
		{
			files: globs.tests,
			rules: {
				'max-classes-per-file': 'off',
				'max-nested-callbacks': 'off',
				'no-console': 'off',
				'no-empty-function': 'off',
				'unused-imports/no-unused-vars': 'off',
				'unicorn/consistent-function-scoping': 'off',
				'unicorn/no-useless-undefined': 'off',
				'ts/class-literal-property-style': 'off',
				'ts/consistent-type-assertions': 'off',
				'ts/explicit-member-accessibility': 'off',
				'ts/explicit-function-return-type': 'off',
				'ts/naming-convention': 'off',
				'ts/no-empty-function': 'off',
				'ts/no-floating-promises': 'off',
				'ts/no-explicit-any': 'off',
				'ts/no-extraneous-class': 'off',
				'ts/no-invalid-void-type': 'off',
				'ts/no-loop-func': 'off',
				'ts/no-non-null-assertion': 'off',
				'ts/no-unsafe-argument': 'off',
				'ts/no-unsafe-assignment': 'off',
				'ts/no-unsafe-call': 'off',
				'ts/no-unsafe-member-access': 'off',
				'ts/no-unsafe-return': 'off',
				'ts/no-unused-vars': 'off',
				'ts/unbound-method': 'off',
				'test/prefer-lowercase-title': 'off',
			},
		},
	],
})

const formatters: FlatConfig[] = [
	{ files: ['**/*.md'], parser: 'markdown' },
	{ files: ['**/*.html'], parser: 'html' },
	{ files: ['**/*.{css,pcss,postcss}'], parser: 'css' },
	{ files: ['**/*.scss'], parser: 'scss' },
	{ files: ['**/*.less'], parser: 'less' },
].map(({ files, parser }): FlatConfig => ({
	files,
	plugins: { format },
	languageOptions: { parser: format.parserPlain },
	rules: {
		'format/prettier': ['error', {
			parser,
			endOfLine: 'auto',
			printWidth: 120,
			semi: false,
			singleQuote: true,
			tabWidth: 2,
			trailingComma: 'all',
			useTabs: true,
			...(parser === 'markdown' ? { embeddedLanguageFormatting: 'off' } : {}),
		}],
	},
}))

export const defineRepoConfig: typeof config = (options, ...raw) => config(options, ...formatters, ...raw)
