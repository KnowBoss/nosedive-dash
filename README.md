# [nosedive-dash](kb/01a262d1-fc8d-7989-a62e-3c0e107d3717.md)

Dash is a [nosedive](https://nosedive.dev) cape for a hero's sprint: the **dash** kind (what the hero will try to ship
between a start and an end date), and a local page for it, served on localhost behind a token. On the trunk the page is a
WYSIWYG Markdown editor for dashes; off the trunk it shows the trunk's current dash read-only. It runs on its own, and
when the hero wears [brij](https://github.com/KnowBoss/nosedive-brij) too, brij can mount the same page at `/dash`.

## Wear it

In the hero, register the repo under the name `dash` (so its actions read `dash:<action>` and its kind `dash:dash`) and
attach it:

```sh
nosedive crud core:repo "Dash, the hero's sprint" --name dash --meta:remotes.origin https://github.com/KnowBoss/nosedive-dash.git
nosedive pass --attach-cape dash --ref main
```

## Commands

Every command prints one line of JSON: `{"ok":true,...}`, or `{"ok":false,"error","code","status"}` with exit code 1.

| Command | What it does |
| --- | --- |
| `dash:serve [--port <n>]` | Starts the page detached and prints its link: `url`, `port`, `pid`, `since`; one already running is left alone and named |
| `dash:serve --foreground [--port <n>]` | Runs the page in this process until SIGTERM, Ctrl+C or 30 idle minutes |
| `dash:stop` | Stops the hero's page |
| `dash:status` | Whether the page runs, and its link; or that it stopped itself when idle |
| `dash:current [--date <iso>]` | The current dash: the one whose dates hold the pilot's today, read from the trunk |
| `dash:brij-mount` | The brij mount contract, version 1: `{"version":1,"path":"/dash","module":"lib/dash/mount.ts","title":"Dash"}` |
| `dash:migrate [--dry-run]` | Moves a hero's own legacy `dash` docs to `dash:dash` and drops its `dash` kind, failing closed |

Each action's doc in [kb/](kb/01a262d1-fc8d-7989-a62e-3c0e107d3717.md) says the whole of what it does.

## The dash kind

A dash is a sprint of any length: `meta.start` and `meta.end` (required calendar days, inclusive, `end` on or after
`start`), an optional short `meta.title`, `meta.previous` (the dash before it) and `meta.efforts` (effort to pilot, as
`katy:effort --assign <dash>` reads it). Its body is the plan, in Markdown; what it commits to is its links, each with a
tier (`tier-1` will ship, `tier-2` should, `tier-3` stretch, `ongoing` carried) and an optional note, naming an effort
by its root doc, a goal or a dive by its kb path, or an outside ticket by an `https:` URL. The
[kind](.nosedive/kinds/01a262d5-8a1e-7304-91c6-1a9cf40b3cc3.md) has a closed schema, and a crud gate holds its dates in
order.

**Which dash is current** is `dash:current`'s alone: the dash in the hero's primary root whose dates hold today (two
that overlap: the later start wins). "Today" is the pilot's own, in their `kind: pilot` doc's `meta.timezone` (the doc
whose `meta.git-email` is git's user.email), never the machine's; with none, UTC, and it says so. Off the trunk it reads
the trunk's tip as last fetched, never the branch.

## The page

- **On the trunk** (the hero's main checkout on its trunk branch): the current dash open in a WYSIWYG Markdown editor,
  with its title, dates, links (a picker over the hero's efforts, goals and open dives, or a URL; a tier; a note) and
  efforts table; the past and planned dashes; and New dash (defaulting to the day after the last one ends, for its length).
- **Off the trunk**: the trunk's current dash, read-only, rendered with marked and DOMPurify, its links resolved to their
  titles, under a banner naming the branch and how to get to the trunk.
- **Fetching**: the page fetches the trunk when it loads and when you press Refresh, never on a timer, and says which
  commit it read and when that was fetched.
- **Saving is a local commit.** A save goes through `nosedive crud`, so the kind's schema and gates run, and commits on
  the main checkout's trunk branch; nothing is pushed (push the hero as you push any change to it). A save is refused,
  with nothing written, when katy's presence is Stop, when the main checkout is dirty (any change outside
  `.nosedive/local/`), off the trunk or in the middle of a rebase or merge, and when the dash changed on disk since the
  page loaded it: the page keeps your edits (in the editor and in its local storage) and shows the new version beside
  them. Opening and saving a dash unchanged writes nothing.
- **Idle**: with no request for 30 minutes, `dash:serve` stops itself; `dash:status` says so.

**Security.** One guard module, [`lib/dash/guard.ts`](lib/dash/guard.ts), gates the page standalone and under brij's
mount: the token on every request (new on every start, traded once from the link for an HttpOnly cookie), the page key
on every write (also checked by the page's own routes, so a host that forgets it leaves no write open), a loopback Host,
the Origin and fetch-metadata checks, a strict CSP with a nonce, `frame-ancestors 'self'`, `X-Frame-Options: SAMEORIGIN`,
`connect-src 'self'` and `form-action 'none'`. Nothing loads from a CDN.

What this guards, and what it doesn't: the token, the page key and the origin checks keep a web page (another site, or
a DNS-rebinding trick) from reading or saving your dashes through your browser. They are **not** a defence against
other software running as you on the same machine: a cookie isn't scoped by port, so another localhost app may see
it, and anyone who holds the token can read the page key from the page and send the headers a browser would. The token
changes on every start so an old link, or a cookie another app saw, stops working, and a request that fails the guard
doesn't keep the page alive; but treat the page like any local service that can commit to your hero.

A dash's links may name only the hero's own docs (plain files: a symlink is never followed) or `https:` URLs; the
read-only view and the editor sanitise a dash's Markdown with DOMPurify (no styles, forms, frames or event handlers) and
show titles, notes and targets as text. A save is checked against the doc's hash again, under a lock, just before it is
written. Never put a secret, a token or customer data in a dash.

**The editor** is [Milkdown](https://milkdown.dev) (`@milkdown/kit`, MIT), chosen over Toast UI Editor for its
byte-for-byte Markdown round trip ([why](kb/01a262ec-f847-7a67-aec4-b0fba3d2907e.md)). Neither ships a browser-ready
file on npm and a cape's packages install without running scripts, so the bundle is committed:
`vendor/dash-editor.js`, built by `npm run vendor` from the pinned packages, and checked by a test that rebuilds it.
marked and DOMPurify (the read-only view) are served from the cape's own `node_modules`.

## Under brij

When the hero wears brij too, brij can mount the page at `/dash` in its own process, behind its own token and CSP, with
no second server: `dash:brij-mount` names the module (`lib/dash/mount.ts`), which exports `handle(req, res, ctx)` and
`header(ctx)` (brij's header centre: the current dash's title, or "No dash"). The contract is in
[brij-mount's doc](kb/01a262d5-b8dd-7d19-b79b-3f838c394e90.md); brij's side of it comes in a brij change of its own.

## A hero's legacy dashes

A hero that kept its sprints under a `dash` kind of its own (`meta.week-of`) moves them with `dash:migrate`, once it
wears the cape: each becomes a `dash:dash` (`start` its `week-of`, `end` four days on, unless set), and the hero's kind
is dropped; the docs stay, as history. It fails closed: unless every doc validates, it writes nothing and names each
doc that failed, and, like a save, it refuses off the trunk, on a detached HEAD or with a dirty checkout. `--dry-run`
shows the plan. It makes two crud commits (one batch that re-kinds every doc, then the drop of the hero's kind, which crud
can't batch together); if the drop is refused, the docs are already the cape's and the error says so: run `dash:migrate`
again, which then only drops the kind.

## Develop

```sh
npm ci
npm run core-types   # nosedive core's types and cli, beside this checkout (../nosedive-core)
npm test             # node --test; the save and round-trip tests run core's real crud
npm run typecheck
npm run vendor       # rebuild vendor/dash-editor.js after changing the editor or its pinned packages
```

`node lib/dash/serve-main.ts [--port <n>]` runs the page from this checkout in a hero (writes go through
`DASH_NOSEDIVE`, a JSON `{command, args}`, else `nosedive` on the PATH). See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE).
