#!/usr/bin/env node

// TAKEN FROM https://github.com/twurple/twurple/blob/main/publish.mjs

import { exec as _exec, spawn } from 'node:child_process'
import process from 'node:process'
import util from 'node:util'

const exec = util.promisify(_exec)

async function runPnpm(args) {
	const isWindows = process.platform.startsWith('win')

	return runAndPassOutput(isWindows ? 'pnpm.cmd' : 'pnpm', args)
}

async function runAndPassOutput(cmd, args) {
	return new Promise(resolve => {
		const proc = spawn(cmd, args, { stdio: 'inherit' })

		proc.on('exit', code => {
			if (code) {
				console.error(`subprocess exited with code ${code}; cmdline: ${[cmd, ...args].join(' ')}`)
				process.exit(1)
			}
			else {
				resolve()
			}
		})
	})
}

await runAndPassOutput('git', ['remote', 'update'])
const localRev = (await exec('git rev-parse "@"')).stdout.trimEnd()
const remoteRev = (await exec('git rev-parse "@{u}"')).stdout.trimEnd()
const baseRev = (await exec('git merge-base "@" "@{u}"')).stdout.trimEnd()

if (localRev !== remoteRev && remoteRev !== baseRev) {
	console.log({ localRev, remoteRev, baseRev })
	console.error('Your local repository is out of date; please pull')
	process.exit(1)
}

await runPnpm(['run', 'rebuild'])
await runPnpm(['run', 'lint'])
await runPnpm(['run', 'check-types'])
await runPnpm(['run', 'test'])

const versionType = process.argv[2] ?? 'patch'

await runPnpm([
	'exec',
	'lerna',
	'version',
	'--no-push',
	'--no-commit-hooks',
	'--force-publish',
	'--preid',
	'next',
	versionType,
	'-m',
	'chore: release version %v',
])

if (versionType.startsWith('pre')) {
	await runPnpm([
		'exec',
		'lerna',
		'publish',
		'from-package',
		'--dist-tag',
		'next',
	])
}
else {
	await runPnpm([
		'exec',
		'lerna',
		'publish',
		'from-package',
	])
}
