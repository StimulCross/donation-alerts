import { defineRepoConfig } from '@donation-alerts/eslint-configs'

export default defineRepoConfig(
	{ rootDir: import.meta.dirname },
	{
		files: ['package.json', 'src/utils/qs-stringify.ts'],
		rules: {
			'e18e/ban-dependencies': ['error', { allowed: ['qs'] }],
		},
	},
)
