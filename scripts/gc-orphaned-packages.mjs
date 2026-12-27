// gc-orphaned-packages.mjs - decision logic for the orphaned-package detector of gc-scan.mjs.
// Zero npm dependencies. Lives in its own module because gc-scan.mjs runs the whole scan on
// import, which makes its detectors impossible to unit test in place.

/**
 * True when a workspace package is an executable entry point rather than a library.
 *
 * A package that declares `bin` is run directly (`npx`, `pnpm exec`, a CI step). Nothing in
 * the monorepo is expected to import it, so having no reverse dependencies does not make it
 * orphaned.
 *
 * @param {{ bin?: unknown } | null | undefined} manifest Parsed package.json of the package.
 * @returns {boolean}
 */
export function isStandaloneEntryPoint(manifest) {
  const bin = manifest?.bin;
  if (typeof bin === 'string') return bin.trim().length > 0;
  return typeof bin === 'object' && bin !== null && Object.keys(bin).length > 0;
}

/**
 * Workspace packages under `packages/` that no workspace package depends on.
 * Standalone entry points are left out, see {@link isStandaloneEntryPoint}.
 *
 * @param {Array<{ name?: string, path?: string, dependencies?: Record<string, unknown>, devDependencies?: Record<string, unknown> }>} pkgs
 *   Parsed output of `pnpm list --recursive --depth=0 --json`.
 * @param {(pkgPath: string) => ({ bin?: unknown } | null)} readManifest
 *   Returns the parsed package.json of the workspace package at `pkgPath`, or null when it
 *   cannot be read. An unreadable manifest is treated as a library, so the package is still
 *   reported rather than silently dropped.
 * @returns {Array<{ name: string, path: string }>}
 */
export function findOrphanedPackages(pkgs, readManifest) {
  const reverseDepCount = new Map(pkgs.filter(p => p.name).map(p => [p.name, 0]));
  for (const pkg of pkgs) {
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
      if (reverseDepCount.has(dep)) reverseDepCount.set(dep, reverseDepCount.get(dep) + 1);
    }
  }

  const orphaned = [];
  for (const [name, count] of reverseDepCount) {
    if (count > 0) continue;
    const pkg = pkgs.find(p => p.name === name);
    if (!pkg?.path?.includes('/packages/')) continue;
    if (isStandaloneEntryPoint(readManifest(pkg.path))) continue;
    orphaned.push({ name, path: pkg.path });
  }
  return orphaned;
}
