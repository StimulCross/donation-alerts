#!/usr/bin/env node

import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { parseArgs, promisify } from 'node:util'

const PACKAGE_FILTER = './packages/*'
const PACKAGE_MANIFEST = /^packages\/[^/]+\/package\.json$/
const VERSION_ARGUMENT = /^[0-9a-z.+-]+$/i
const USAGE = 'Usage: node publish.js [next|patch|minor|major|<version>] [--dry-run]'
const PNPM = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
const VERSION_FLAGS = ['--no-git-tag-version', '--no-git-checks', '--ignore-scripts']

const exec = promisify(execFile)

async function readGit(args) {
	const { stdout } = await exec('git', args)

	return stdout.trimEnd()
}

function runGit(args) {
	execFileSync('git', args, { stdio: 'inherit' })
}

function runPnpm(cwd, args) {
	execFileSync(PNPM, args, {
		cwd,
		env: { ...process.env, HUSKY: '0' },
		shell: process.platform === 'win32',
		stdio: 'inherit',
	})
}

function getVersion(directory) {
	return JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')).version
}

async function release(versionArgument, isDryRun) {
	process.chdir(await readGit(['rev-parse', '--show-toplevel']))
	const head = await readGit(['rev-parse', 'HEAD'])
	const branch = await readGit(['rev-parse', '--symbolic-full-name', 'HEAD'])
	const trackedFiles = await readGit(['ls-tree', '-r', '--name-only', head, 'packages'])
	const versionFiles = [...trackedFiles
		.split('\n')
		.filter(path => PACKAGE_MANIFEST.test(path)), 'package.json']

	if (!isDryRun && branch !== 'HEAD') {
		const upstream = await readGit(['for-each-ref', '--format=%(upstream)', branch])

		if (upstream) {
			runGit(['remote', 'update'])
			runGit(['merge-base', '--is-ancestor', upstream, head])
		}
	}

	const temporaryDirectory = mkdtempSync(join(tmpdir(), 'donation-alerts-release-'))
	const checkout = join(temporaryDirectory, 'checkout')
	let hasWorktree = false

	try {
		runGit(['worktree', 'add', '--quiet', '--detach', checkout, head])
		hasWorktree = true

		const currentVersion = getVersion(checkout)
		const bump = versionArgument === 'next' ? 'prerelease' : versionArgument
		runPnpm(checkout, ['version', ...VERSION_FLAGS, '--allow-same-version', '--preid', 'next', bump])
		const version = getVersion(checkout)
		const gitTag = `v${version}`
		const npmTag = version.split('+')[0].includes('-') ? 'next' : 'latest'
		const tagExists = await readGit(['tag', '--list', gitTag]) !== ''
		const isRetry = version === currentVersion && tagExists
			&& await readGit(['rev-parse', `${gitTag}^{commit}`]) === head

		if (!isRetry && (tagExists || version === currentVersion))
			throw new Error(`Version ${version} already exists locally. Choose a new version.`)

		runPnpm(checkout, ['--filter', PACKAGE_FILTER, '--fail-if-no-match', '-r', 'version', ...VERSION_FLAGS, '--allow-same-version', version])

		for (const path of versionFiles) {
			const manifest = JSON.parse(readFileSync(join(checkout, path), 'utf8'))

			if (manifest.version !== version)
				throw new Error(`Version in ${path} must be ${version}`)
		}

		const message = `chore: release version ${version}`
		console.log(`${isDryRun ? 'Dry run' : 'Release'} ${gitTag} with npm tag ${npmTag}`)
		runPnpm(checkout, ['install', '--frozen-lockfile'])

		for (const script of ['rebuild', 'lint', 'check-types', 'test'])
			runPnpm(checkout, ['run', script])

		if (isDryRun) {
			runPnpm(checkout, ['--filter', PACKAGE_FILTER, '-r', 'pack', '--dry-run'])

			return
		}

		if (await readGit(['rev-parse', 'HEAD']) !== head || await readGit(['rev-parse', '--symbolic-full-name', 'HEAD']) !== branch)
			throw new Error('The checkout changed while preparing the release. Run the release again.')

		if (!isRetry) {
			runGit(['-C', checkout, '-c', 'core.hooksPath=/dev/null', 'commit', '--only', '-m', message, '--', ...versionFiles])
			const releaseCommit = await readGit(['-C', checkout, 'rev-parse', 'HEAD'])
			runGit(['-c', 'core.hooksPath=/dev/null', 'merge', '--ff-only', '--no-autostash', releaseCommit])
			runGit(['tag', '-a', gitTag, releaseCommit, '-m', message])
		}

		console.log(`To retry publication of this release, run: node publish.js ${version}`)
		runPnpm(checkout, ['--filter', PACKAGE_FILTER, '-r', 'publish', '--no-git-checks', '--tag', npmTag])
	}
	finally {
		if (hasWorktree)
			runGit(['worktree', 'remove', '--force', checkout])

		rmSync(temporaryDirectory, { recursive: true, force: true })
	}
}

try {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			'dry': { type: 'boolean' },
			'dry-run': { type: 'boolean' },
			'help': { type: 'boolean', short: 'h' },
		},
	})
	const [versionArgument = 'patch'] = positionals

	if (positionals.length > 1 || !VERSION_ARGUMENT.test(versionArgument) || versionArgument.startsWith('-'))
		throw new Error(USAGE)

	if (values.help)
		console.log(USAGE)
	else
		await release(versionArgument, values.dry || values['dry-run'])
}
catch (err) {
	console.error(err.message)
	process.exitCode = 1
}
