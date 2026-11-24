# TypeScript and ESLint workspace layout

The package manager and Turbo define the dependency/build graph. TypeScript
project references and `composite` are not used alongside that graph.

| Configuration                               | Purpose                                                               |
| ------------------------------------------- | --------------------------------------------------------------------- |
| `libs/typescript-config/tsconfig.base.json` | Shared language and strictness options; no emit                       |
| Root `tsconfig.json`                        | Root configs and scripts, including future files under `scripts`      |
| `packages/*/tsconfig.json`                  | Editor, type checking and ESLint: source, tests and TS config files   |
| `packages/*/tsconfig.build.json`            | Emit source code and declarations to `lib`                            |
| `libs/eslint-configs/tsconfig.json`         | Editor/type checking for the shared lint config and its ESLint config |
| `libs/eslint-configs/tsconfig.build.json`   | Emit the shared lint package and declarations to `dist`               |

## Shared TypeScript configuration

The root project, each library workspace, and the shared ESLint-config workspace
extend the configuration package directly:

```json
{
  "extends": "@donation-alerts/typescript-config/tsconfig.base.json"
}
```

Every consumer declares `@donation-alerts/typescript-config` as a `workspace:*`
development dependency. The package contains JSON and needs no build step.
The root `tsconfig.json` describes root scripts and configuration files; library
workspaces do not inherit its file selection or environment settings.

The shared package owns common compiler options, including the tooling
`skipLibCheck` policy. Each project owns its `include`, `exclude`, and environment
overrides. Each library's build config extends its local `tsconfig.json` and owns
emission settings, source boundaries, and `skipLibCheck: false`.

## Workspace resolution

Declare every imported workspace package in the consumer's `package.json` using
`workspace:*` (including development dependencies needed for tests). pnpm links
these packages into `node_modules`. TypeScript with `NodeNext`, Node.js and Vitest
then resolve their public entry points through the package's `exports`:

```json
{
  "exports": {
    ".": {
      "types": "./lib/index.d.ts",
      "default": "./lib/index.js"
    }
  }
}
```

There are no TypeScript `paths` or Vitest workspace aliases. Cross-package imports
use built JavaScript and declarations, so a fresh checkout needs an initial build.
Tests still import the package under test's own source files; imports of sibling
packages use their public built exports. The standard-decorator transform in the
Vitest configuration handles those local TS source files without changing package
resolution.

Editor projects use `noEmit` and have no `rootDir`. One `tsconfig.json` covers each
package's source, tests and TS configuration files. Build configs enable emission,
restrict `include` and `rootDir` to `src`, and keep `noEmitOnError: true`. The shared
ESLint package emits only `config.ts` and `index.ts`.

Editor projects skip validation of third-party declaration bodies. In particular,
antfu 9.0.0 currently contains invalid generated declaration members. This does
not disable checking of our TS files or their use of dependency types. Library
build configs explicitly keep `skipLibCheck: false`; this policy is separate from
editor/tooling configuration.

## Initial build and development

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm run watch
```

`build` builds workspace dependencies first through Turbo's `^build` edges. The
shared ESLint package is also built before checks that import it. `watch` performs
an initial build (or restores valid cached output), then rebuilds changed packages
and their consumers in dependency order. It runs finite `tsc` builds under
`turbo watch`, so a consumer cannot start compiling before its dependencies finish.
There is no separate, racing `tsc --watch` process per package.

The watch uses `--continue=dependencies-successful`: an error remains visible,
independent work can continue, and consumers of a failed build are blocked. The
watch stays alive for subsequent edits. Shared TS config files are explicit build
inputs; `watchUsingTaskInputs` makes those inputs participate in watch invalidation.
Generated `lib`/`dist` directories are ignored by Git and do not trigger loops.
The external linked ESLint-config repository is outside this watch; rebuild that
package separately after changing it.

```sh
pnpm run lint
pnpm run check-types
pnpm test
pnpm run test:watch
pnpm run test:cov
```

Lint and type-check tasks build sibling dependencies before resolving their
exports. Root test commands first build all five library workspaces. `test:watch`
uses Turbo to run a complete finite Vitest run after dependency builds succeed;
use it instead of running an independent Vitest watcher alongside `watch`.
It also reacts to edits in test files. Running raw `eslint`, `tsc` or `vitest`
bypasses this orchestration and assumes the required outputs are current.

If a build fails, `noEmitOnError` prevents new output but does not remove output
from earlier successful builds. Treat the diagnostics as authoritative; an old
`lib` directory is not proof of a successful build. Run `pnpm run rebuild` after
removing or renaming source files to remove orphaned emitted files.

The current full build is blocked by the logger v9/v8 option incompatibility in
`packages/api/src/api-client.ts`. The `api` build fails and its consumer `events`
is blocked. This issue is deliberately separate from the resolution/watch setup;
the root test gate also stays blocked until the full build succeeds.

## Lint coverage

ESLint Project Service uses each file's nearest `tsconfig.json`, matching the
editor/type-checking project. TS and TSX files receive type-aware rules. JS/MJS/CJS
scripts receive ordinary ESLint rules; `allowJs` enables editor support while
`checkJs: false` leaves JS semantic checking off. JSON, YAML and Markdown use their
respective lint/format integrations and do not need a TypeScript project.
Conventional uppercase Markdown filenames such as `README.md` are allowed;
kebab-case naming remains enforced for code files.

Formatting and code checks share the ESLint pipeline. Workspace `lint` commands
use `eslint .`, covering source, tests and config files. Root lint covers repository
files outside the workspace package directories. Generated `lib`, `dist`, docs,
coverage and Turbo output are excluded. The JSON-only TypeScript-config package
is linted using the root ESLint configuration.

The external local ESLint override disables lint caching until a published
configuration is used again. Adding a standalone tooling directory can be handled
by including it in the root project or giving it its own `tsconfig.json` and ESLint
configuration. For output, always use the package's `build` script.

See [Turbo watch](https://turborepo.dev/docs/reference/watch) for dependency-aware
watch behavior.
