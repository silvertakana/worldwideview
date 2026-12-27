import { describe, expect, it } from "vitest";
import {
    findOrphanedPackages,
    isStandaloneEntryPoint,
} from "../../scripts/gc-orphaned-packages.mjs";

// ---------------------------------------------------------------------------
// Regression guard for the orphaned-package detector of scripts/gc-scan.mjs.
//
// The detector reported every workspace package that no other workspace package
// depends on. CLI packages (wwv-cli, wwv-ci-probe) are run, not imported, so they
// were reported on every scan and issue #186 was re-opened after being closed as
// "no action required". A package that declares `bin` is an entry point and must
// not be reported; a library nobody depends on still must be.
// ---------------------------------------------------------------------------

type Manifest = { bin?: unknown } | null;

/** A readManifest stub backed by a path -> manifest table. */
function manifests(table: Record<string, Manifest>) {
    return (pkgPath: string): Manifest => table[pkgPath] ?? null;
}

const ROOT = { name: "worldwideview", path: "/repo" };
const LIB_PATH = "/repo/packages/wwv-lib-example";
const CLI_PATH = "/repo/packages/wwv-cli-example";

describe("isStandaloneEntryPoint", () => {
    it("accepts a bin map", () => {
        expect(isStandaloneEntryPoint({ bin: { wwv: "dist/index.js" } })).toBe(true);
    });

    it("accepts a bin path", () => {
        expect(isStandaloneEntryPoint({ bin: "dist/index.js" })).toBe(true);
    });

    it("rejects a manifest without a usable bin", () => {
        expect(isStandaloneEntryPoint({})).toBe(false);
        expect(isStandaloneEntryPoint({ bin: {} })).toBe(false);
        expect(isStandaloneEntryPoint({ bin: "  " })).toBe(false);
        expect(isStandaloneEntryPoint({ bin: null })).toBe(false);
    });

    it("rejects a manifest that could not be read", () => {
        expect(isStandaloneEntryPoint(null)).toBe(false);
        expect(isStandaloneEntryPoint(undefined)).toBe(false);
    });
});

describe("findOrphanedPackages", () => {
    it("reports a library that no workspace package depends on", () => {
        const pkgs = [ROOT, { name: "@wwv/lib", path: LIB_PATH }];

        expect(findOrphanedPackages(pkgs, manifests({ [LIB_PATH]: {} }))).toEqual([
            { name: "@wwv/lib", path: LIB_PATH },
        ]);
    });

    it("does not report a package that declares bin", () => {
        const pkgs = [ROOT, { name: "@wwv/cli", path: CLI_PATH }];
        const read = manifests({ [CLI_PATH]: { bin: { wwv: "dist/index.js" } } });

        expect(findOrphanedPackages(pkgs, read)).toEqual([]);
    });

    it("does not report a package another workspace package depends on", () => {
        const viaDependencies = [
            { ...ROOT, dependencies: { "@wwv/lib": {} } },
            { name: "@wwv/lib", path: LIB_PATH },
        ];
        const viaDevDependencies = [
            { ...ROOT, devDependencies: { "@wwv/lib": {} } },
            { name: "@wwv/lib", path: LIB_PATH },
        ];
        const read = manifests({ [LIB_PATH]: {} });

        expect(findOrphanedPackages(viaDependencies, read)).toEqual([]);
        expect(findOrphanedPackages(viaDevDependencies, read)).toEqual([]);
    });

    it("ignores external dependencies when counting reverse dependencies", () => {
        const pkgs = [
            { ...ROOT, dependencies: { react: {} } },
            { name: "@wwv/lib", path: LIB_PATH, dependencies: { zod: {} } },
        ];

        expect(findOrphanedPackages(pkgs, manifests({ [LIB_PATH]: {} }))).toEqual([
            { name: "@wwv/lib", path: LIB_PATH },
        ]);
    });

    it("never reports a package outside packages/", () => {
        expect(findOrphanedPackages([ROOT], manifests({}))).toEqual([]);
    });

    it("still reports a package whose manifest cannot be read", () => {
        const pkgs = [ROOT, { name: "@wwv/lib", path: LIB_PATH }];

        expect(findOrphanedPackages(pkgs, manifests({}))).toEqual([
            { name: "@wwv/lib", path: LIB_PATH },
        ]);
    });

    it("separates the libraries from the entry points in a mixed workspace", () => {
        const pkgs = [
            ROOT,
            { name: "@wwv/cli", path: CLI_PATH },
            { name: "@wwv/lib", path: LIB_PATH },
        ];
        const read = manifests({ [CLI_PATH]: { bin: "dist/index.js" }, [LIB_PATH]: {} });

        expect(findOrphanedPackages(pkgs, read)).toEqual([{ name: "@wwv/lib", path: LIB_PATH }]);
    });
});
