import { defineRepoConfig } from '@donation-alerts/eslint-configs'

export default defineRepoConfig(
	{ rootDir: import.meta.dirname },
	{
		rules: {
			'e18e/ban-dependencies': 'off',
		},
	},
)
