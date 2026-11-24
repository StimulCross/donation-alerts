import { defineRepoConfig } from '@donation-alerts/eslint-configs'

export default defineRepoConfig({
	rootDir: import.meta.dirname,
	gitignore: false,
	globalIgnores: [
		'**/lib/**',
		'**/dist/**',
		'docs/**',
		'generatedDocs/**',
		'coverage/**',
		'.turbo/**',
	],
	integrations: {
		javascript: {
			overrides: { 'new-cap': 'off', 'no-console': 'off' },
		},
		e18e: {
			overrides: { 'e18e/ban-dependencies': 'off' },
		},
		unicorn: {
			overrides: {
				'unicorn/filename-case': 'off',
				'unicorn/prefer-event-target': 'off',
				'unicorn/no-await-expression-member': 'off',
			},
		},
		typescript: {
			overrides: {
				'ts/no-invalid-void-type': 'off',
				'ts/no-non-null-assertion': 'off',
			},
			overridesTypeAware: {
				'ts/prefer-optional-chain': 'off',
			},
		},
	},
	rules: {
		'antfu/no-top-level-await': 'off',
	},
})
