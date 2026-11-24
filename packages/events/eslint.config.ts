import { defineRepoConfig } from '@donation-alerts/eslint-configs'

export default defineRepoConfig(
	{ rootDir: import.meta.dirname },
	{
		rules: {
			'new-cap': 'off',
			'unicorn/prefer-event-target': 'off',
			'ts/no-non-null-assertion': 'off',
		},
	},
)
