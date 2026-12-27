import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

const PUBLISH_DOCS = join(import.meta.dirname, "..", "publish_docs.sh");

// The environment of the commands: a fixed identity for the commits, and no settings of the user's.
const ENVIRONMENT = {
    ...process.env,
    GIT_AUTHOR_NAME: "test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "test",
    GIT_COMMITTER_EMAIL: "test@example.com",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
};

// The directory of the repositories: the remote `somegraphsts.git`, and the clone `work` whose `origin` it is.
let root = "";
let remote = "";
let work = "";

// The result of a command.
interface Ran {
    readonly status: number | null;
    readonly stdout: string;
    readonly stderr: string;
}

// Run a command in a directory, with extra environment variables.
function run(directory: string, command: string, args: readonly string[], extra: Record<string, string> = {}): Ran {
    const result = spawnSync(command, args, { cwd: directory, env: { ...ENVIRONMENT, ...extra }, encoding: "utf8" });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

// Run git in the clone, and fail on an error.
function git(...args: string[]): string {
    const result = run(work, "git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
}

// Run git on the remote, and fail on an error.
function remote_git(...args: string[]): string {
    const result = run(root, "git", ["--git-dir", remote, ...args]);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
}

// Run the script in the clone.
function publish(extra: Record<string, string> = {}): Ran {
    return run(work, PUBLISH_DOCS, [], extra);
}

// Write a file of the clone.
function write(path: string, text: string): void {
    mkdirSync(join(work, path, ".."), { recursive: true });
    writeFileSync(join(work, path), text);
}

// Set the version of the package, and commit and push it.
function set_version(version: string): void {
    write("ts/package.json", `{\n    "name": "somegraphsts",\n    "version": "${version}",\n    "private": true\n}\n`);
    git("commit", "--quiet", "--all", "--message", `version ${version}`);
    git("push", "--quiet");
}

// Write the manual of a version, as `make docs` builds it.
function write_manual(version: string): void {
    write(`docs/v${version}/index.html`, `the manual of ${version}\n`);
    write(`docs/v${version}/ts/index.html`, `the TypeScript API of ${version}\n`);
    write(`docs/v${version}/_underscored.js`, "a file which Jekyll would drop\n");
}

// The files of the published branch.
function published_files(): string[] {
    return remote_git("ls-tree", "-r", "--name-only", "gh-pages").trim().split("\n");
}

before(() => {
    root = mkdtempSync(join(tmpdir(), "publish_docs-"));
    remote = join(root, "somegraphsts.git");
    work = join(root, "work");
    assert.equal(run(root, "git", ["init", "--quiet", "--bare", remote]).status, 0);
    mkdirSync(work);
    git("init", "--quiet", "--initial-branch", "main");
    write(".gitignore", "docs/v*/\n");
    write("ts/package.json", '{\n    "name": "somegraphsts",\n    "version": "1.0.0",\n    "private": true\n}\n');
    git("add", "--all");
    git("commit", "--quiet", "--message", "the first commit");
    git("remote", "add", "origin", remote);
    git("push", "--quiet", "--set-upstream", "origin", "main");
});

after(() => {
    rmSync(root, { recursive: true, force: true });
});

describe("publish_docs.sh", () => {
    it("refuses a version without its manual", () => {
        const result = publish();
        assert.equal(result.status, 1);
        assert.match(result.stderr, /no manual \(run make docs\): docs\/v1\.0\.0\/index\.html/);
    });

    it("publishes the first version as a single commit", () => {
        write_manual("1.0.0");
        const result = publish();
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /^The versions: v1\.0\.0 \nPublished v1\.0\.0: [0-9a-f]{40}\.\n$/);
        assert.deepEqual(published_files(), [
            ".nojekyll",
            "index.html",
            "v1.0.0/_underscored.js",
            "v1.0.0/index.html",
            "v1.0.0/ts/index.html",
        ]);
        assert.equal(remote_git("rev-list", "--count", "gh-pages").trim(), "1");
        assert.equal(git("status", "--porcelain"), "");
    });

    it("lists the versions in the index, the newest first", () => {
        set_version("1.10.0");
        write_manual("1.10.0");
        assert.equal(publish().status, 0);
        set_version("1.2.0");
        write_manual("1.2.0");
        const result = publish();
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /^The versions: v1\.0\.0 v1\.2\.0 v1\.10\.0 \n/);
        const index = remote_git("show", "gh-pages:index.html");
        assert.match(index, /<title>somegraphsts<\/title>/);
        assert.match(index, /<h1>somegraphsts<\/h1>/);
        const links = [...index.matchAll(/<li><a href="(v[^"]*)\/index\.html">\1<\/a><\/li>/g)].map(
            (match) => match[1],
        );
        assert.deepEqual(links, ["v1.10.0", "v1.2.0", "v1.0.0"]);
        assert.equal(remote_git("show", "gh-pages:v1.0.0/index.html"), "the manual of 1.0.0\n");
        assert.equal(remote_git("rev-list", "--count", "gh-pages").trim(), "1");
    });

    it("leaves the pages as they are when they are unchanged", () => {
        const before_publish = remote_git("rev-parse", "gh-pages");
        const result = publish();
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stdout, "The pages are unchanged.\n");
        assert.equal(remote_git("rev-parse", "gh-pages"), before_publish);
    });

    it("pushes nothing in a dry run", () => {
        write("docs/v1.2.0/more.html", "more of the manual\n");
        const before_publish = remote_git("rev-parse", "gh-pages");
        const result = publish({ PUBLISH_DOCS_DRY_RUN: "1" });
        assert.equal(result.status, 0, result.stderr);
        assert.match(
            result.stdout,
            /^The versions: v1\.0\.0 v1\.2\.0 v1\.10\.0 \nA dry run: did not push [0-9a-f]{40}\.\n$/,
        );
        assert.equal(remote_git("rev-parse", "gh-pages"), before_publish);
    });

    it("refuses a tree with changes", () => {
        write("ts/package.json", '{\n    "name": "somegraphsts",\n    "version": "1.2.0",\n    "private": false\n}\n');
        const result = publish();
        git("checkout", "--quiet", "--", "ts/package.json");
        assert.equal(result.status, 1);
        assert.match(result.stderr, /the tree has changes; commit and push them first/);
    });

    it("refuses a commit which isn't pushed", () => {
        write("notes.txt", "a change\n");
        git("add", "notes.txt");
        git("commit", "--quiet", "--message", "not pushed");
        const result = publish();
        git("push", "--quiet");
        assert.equal(result.status, 1);
        assert.match(result.stderr, /the commit is not its upstream's; push it first/);
    });

    it("refuses a branch without an upstream", () => {
        git("checkout", "--quiet", "-b", "other");
        const result = publish();
        git("checkout", "--quiet", "main");
        assert.equal(result.status, 1);
        assert.match(result.stderr, /the branch has no upstream/);
    });

    it("refuses a package without a version", () => {
        write("ts/package.json", '{\n    "name": "somegraphsts"\n}\n');
        const result = publish();
        git("checkout", "--quiet", "--", "ts/package.json");
        assert.equal(result.status, 1);
        assert.match(result.stderr, /no version in ts\/package\.json/);
    });
});
