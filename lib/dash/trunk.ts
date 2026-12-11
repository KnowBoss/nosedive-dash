import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dashDir, git, readText } from "./hero.ts";

// Where the hero's checkout stands against its trunk, and the trunk as last fetched. dash fetches only when the page loads
// and when the pilot presses Refresh (never on a timer), and records when, so every view can say what it read.

/** The remote the trunk lives on: `origin` when there is one, else the first remote, else null. */
export function remoteOf(main: string): string | null {
	const remotes = git(main, "remote").out.split("\n").filter(Boolean);
	return remotes.includes("origin") ? "origin" : (remotes[0] ?? null);
}

/** The trunk: the remote's HEAD branch, else `main`. */
export function trunkOf(main: string, remote: string | null = remoteOf(main)): string {
	if (remote) {
		const head = git(main, "symbolic-ref", "--short", `refs/remotes/${remote}/HEAD`);
		if (head.ok && head.out.startsWith(`${remote}/`)) return head.out.slice(remote.length + 1);
	}
	return "main";
}

/** What a checkout is doing that a save must not run into: a rebase, a merge, a cherry-pick, a revert or a bisect. */
export function inProgress(dir: string): string | null {
	const marks: [string, string][] = [
		["rebase-merge", "a rebase"],
		["rebase-apply", "a rebase"],
		["MERGE_HEAD", "a merge"],
		["CHERRY_PICK_HEAD", "a cherry-pick"],
		["REVERT_HEAD", "a revert"],
		["BISECT_LOG", "a bisect"],
	];
	for (const [file, what] of marks) {
		const p = git(dir, "rev-parse", "--path-format=absolute", "--git-path", file);
		if (p.ok && existsSync(p.out)) return what;
	}
	return null;
}

/** The changes in a checkout outside `.nosedive/local/`: staged, unstaged and untracked, as porcelain lines. */
export function dirtyPaths(dir: string): string[] {
	const r = git(dir, "status", "--porcelain=v1", "--untracked-files=all");
	return r.out
		.split("\n")
		.filter(Boolean)
		.filter((l) => {
			const path = l.slice(3).replace(/^"|"$/g, "");
			const to = path.includes(" -> ") ? path.split(" -> ").pop()! : path;
			return !to.startsWith(".nosedive/local/") && !path.startsWith(".nosedive/local/");
		});
}

export type Checkout = {
	/** The hero's main checkout. */
	main: string;
	remote: string | null;
	trunk: string;
	/** The branch the main checkout is on, or null when detached. */
	branch: string | null;
	onTrunk: boolean;
	inProgress: string | null;
	dirty: string[];
};

/** The main checkout against the trunk: on it or not, and what would stop a save there. */
export function checkoutOf(main: string): Checkout {
	const remote = remoteOf(main);
	const trunk = trunkOf(main, remote);
	const b = git(main, "symbolic-ref", "-q", "--short", "HEAD");
	const branch = b.ok && b.out ? b.out : null;
	const doing = inProgress(main);
	return { main, remote, trunk, branch, onTrunk: branch === trunk && !doing, inProgress: doing, dirty: dirtyPaths(main) };
}

/** Why a save can't run in this checkout, or null when it can: it must be on the trunk, with nothing in progress, clean. */
export function saveRefusal(c: Checkout): { code: string; why: string } | null {
	if (c.inProgress) return { code: "in-progress", why: `the main checkout is in the middle of ${c.inProgress}: finish or abort it first` };
	if (!c.branch) return { code: "off-trunk", why: `the main checkout is on a detached HEAD, not ${c.trunk}: git -C ${c.main} switch ${c.trunk}` };
	if (c.branch !== c.trunk) return { code: "off-trunk", why: `the main checkout is on ${c.branch}, not ${c.trunk}: git -C ${c.main} switch ${c.trunk}` };
	if (c.dirty.length) return { code: "dirty", why: `the main checkout has changes outside .nosedive/local/ (${c.dirty.slice(0, 5).map((l) => l.slice(3)).join(", ")}${c.dirty.length > 5 ? ", ..." : ""}): commit or stash them first` };
	return null;
}

/** The last fetch of the trunk dash made: when, and the commit it brought. */
export type Fetched = { ref: string; commit: string | null; fetchedAt: string; ok: boolean; error?: string };
export const fetchFile = (main: string) => join(dashDir(main), "fetched.json");

export function readFetched(main: string): Fetched | null {
	try {
		return JSON.parse(readText(fetchFile(main)) ?? "") as Fetched;
	} catch {
		return null;
	}
}

/**
 * Fetches the trunk (`git fetch <remote> <trunk>`), records when in `.nosedive/local/dash/fetched.json`, and answers it. A
 * hero with no remote has nothing to fetch: it answers null. A failed fetch is recorded with its error, the old ref kept.
 */
export function fetchTrunk(main: string, now: () => Date = () => new Date()): Fetched | null {
	const remote = remoteOf(main);
	if (!remote) return null;
	const trunk = trunkOf(main, remote);
	const r = git(main, "fetch", "--quiet", "--no-tags", remote, `+refs/heads/${trunk}:refs/remotes/${remote}/${trunk}`);
	const ref = `${remote}/${trunk}`;
	const commit = git(main, "rev-parse", "-q", "--verify", `refs/remotes/${ref}^{commit}`);
	const rec: Fetched = { ref, commit: commit.ok ? commit.out : null, fetchedAt: now().toISOString(), ok: r.ok, ...(r.ok ? {} : { error: r.err.split("\n").pop() || "git fetch failed" }) };
	const prev = readFetched(main);
	// A failed fetch keeps the last good one's time: the view says what it read and when that was fetched.
	const keep: Fetched = r.ok || !prev ? rec : { ...prev, ok: false, error: rec.error! };
	mkdirSync(dirname(fetchFile(main)), { recursive: true });
	writeFileSync(fetchFile(main), JSON.stringify(keep));
	return keep;
}

/** Where the trunk is read from off the trunk: `<remote>/<trunk>` as last fetched, else the local trunk branch. */
export function trunkRef(main: string, c: Checkout = checkoutOf(main)): { ref: string; full: string; commit: string } | null {
	const tries: [string, string][] = [];
	if (c.remote) tries.push([`${c.remote}/${c.trunk}`, `refs/remotes/${c.remote}/${c.trunk}`]);
	tries.push([c.trunk, `refs/heads/${c.trunk}`]);
	for (const [ref, full] of tries) {
		const r = git(main, "rev-parse", "-q", "--verify", `${full}^{commit}`);
		if (r.ok) return { ref, full, commit: r.out };
	}
	return null;
}
