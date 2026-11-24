import { defineRepoConfig } from '@donation-alerts/eslint-configs'

export default defineRepoConfig(
	{ rootDir: import.meta.dirname },
	{
		rules: {
			'unicorn/prefer-event-target': 'off',
			'ts/no-invalid-void-type': 'off',
			'ts/no-non-null-assertion': 'off',
		},
	},
)
