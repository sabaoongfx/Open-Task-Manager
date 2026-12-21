# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install                # install JS deps
npm run dev                 # frontend only, in a browser, against mock data (localhost:1420)
npm run tauri dev           # full app: compiles Rust + opens a native window with real sysinfo data
npm run build                # tsc typecheck + vite build -> dist/ (also runs automatically before `tauri build`)
npm run tauri build          # release binaries + installers in target/release/bundle/ (workspace root)

cargo run -p otm             # terminal UI (real data; no Node needed)
cargo run -p otm -- disk [PATH]   # one-shot disk usage scan printed to stdout (tui/src/disk.rs)

npx playwright test                          # full e2e suite (runs against mock data via a dev server Playwright starts itself)
npx playwright test tests/processes.spec.ts   # one file
npx playwright test -g "right-click"          # by test name

cargo test --workspace       # Rust tests: otm-core (process names/threads/CPU scale against live data,
                             #   per-core CPU and disk read/write, get_services incl. failed units,
                             #   get_startup_apps, the disk scanner on a temp tree)
                             #   + otm (formatting, TestBackend renders of every tab, a Disk usage scan,
                             #   the `otm disk` report and exit codes)
                             # Always run the whole workspace: testing otm-core alone once let a
                             #   broken otm build reach main.
cargo check --workspace      # fast Rust compile check
# If that fails in src-tauri's build script with a path under an old checkout location, the cached
# build outputs are stale: `cargo clean -p tauri -p tauri-build -p open-task-manager`, then retry.

cargo test -p otm export_website_demo -- --ignored   # regenerate the website's otm screens
python3 -m http.server -d website 8000               # preview the static website locally
appstreamcli validate --no-net packaging/linux/io.github.sabaoongfx.OpenTaskManager.appdata.xml
```

There is no JS linter configured; `npm run build`'s `tsc` step (or `npx tsc --noEmit`) is the typecheck/lint gate.

`.github/workflows/ci.yaml` runs on every PR and push to `main`: `cargo clippy --workspace --all-targets
-- -D warnings` and `cargo test --workspace` on Linux, Clippy for `otm-core` + `otm` on Windows and
macOS (their `cfg(windows)`/`cfg(target_os = "macos")` code never compiles on Linux; locally,
`--target i686-pc-windows-gnu` covers the Windows side), `npm run build` + Playwright, and
`npm audit` + `cargo audit`. Run the same Clippy command before pushing: warnings fail CI.
CI never runs `tauri build` or builds installers; see Dependencies for what that misses.

When building another checkout or a `git worktree` of this repo, give it its own
`CARGO_TARGET_DIR`: sharing the root `target/` once left a stale `otm-core` from a `main`-based
worktree, and the build then failed with a missing `Monitor::try_new` that was in the source.
`cargo clean -p otm-core -p otm -p open-task-manager` clears that. Keep a separate target on the
main disk, not under `/tmp`: `/tmp` is a 6.8 GB tmpfs, and one Tauri release build filled it.

## Architecture

### Rust is a Cargo workspace: `core/` + `src-tauri/` + `tui/`

The root `Cargo.toml` is a workspace (one shared `Cargo.lock` and `target/` at the repo root).
All system data collection lives in **`core/` (`otm-core`)**: the `Monitor` struct (owns the
`sysinfo` handles and the rate/App-history state; `snapshot()`, `kill_process()`,
`reset_app_history()`) plus `get_services()`/`get_startup_apps()` and the serialized types.
`src-tauri/src/lib.rs` is only thin `#[tauri::command]` wrappers around it, and **`tui/` (`otm` binary, ratatui + crossterm)** calls the same functions
directly. Put new backend logic in `core/`, then expose it from both frontends.

On Windows the first CPU reading in a process takes about 500 ms, so the GUI creates the `Monitor`
on a background thread (state is `Arc<Mutex<Option<Monitor>>>`) and `get_snapshot`, `get_services`
and `get_startup_apps` are async with `spawn_blocking`. Don't move that work back to the main
thread: the window waits for it.

`tui/` is structured as `app.rs` (state + key/mouse handling), `views.rs` (one table-builder
per tab, mirroring each GUI pane's grouping/columns), `ui.rs` (rendering), `format.rs`
(ports of `src/format.ts`). Selection is tracked by a stable row key, not index, so it
follows the same process as rows re-sort each refresh.

### Every screen has a real path and a mock path

`isTauri()` (`src/mockData.ts`) checks for `window.__TAURI_INTERNALS__`. Every data-fetching
call in every tab branches on it:

```ts
const data = isTauri() ? await invoke("some_command") : mockSomething();
```

This is why the frontend runs standalone in a plain browser with no Rust toolchain at all —
`npm run dev` exercises the exact same components against `src/mockData.ts`'s generated data.
**When adding a new backend capability, add the logic to `core/`, a Tauri command wrapper
(`src-tauri/src/lib.rs`), and a matching mock function in `mockData.ts`**, or the tab will work in the real app but break (or
silently do nothing) in the browser-only dev flow and in Playwright (which always runs against
mock data).

Processes/Performance/App history data flows through one poll loop in `App.tsx` (a single
`get_snapshot` invoke every 1.5s, feeding `processes`/`stats`/`appHistory` state that's passed
down as props). Startup apps and Services instead self-fetch once on mount via their own
one-shot commands (`get_startup_apps`, `get_services`) since that data doesn't need 1.5s polling.
One search box in `App.tsx` passes `filter` to Processes, Details and Services (`SEARCHABLE_TABS`).
Processes and Details match with `matchesProcess` (`src/search.ts`: name or publisher contains,
PID starts with); Services matches name, description and scope. End task only acts on rows the
search still shows.
Disk usage (`DiskUsage.tsx`) scans the home folder the first time its tab opens, then only when
the user presses Scan. `App.tsx` keeps that pane mounted (hidden) after its first visit instead
of unmounting it like the other tabs, so a running scan and its open folders survive tab
switches; it gets a memoized mount-point list, not `stats`, so the 1.5s poll doesn't re-render
it. `scan_disk` is an async
command (the walk runs in `spawn_blocking`), polled for progress via `disk_scan_progress`
and stoppable with `cancel_disk_scan`. `otm-core` folds items under 1/10,000 of the total into
one `Other` ("N smaller items") node per folder so the whole tree fits in one JSON message;
tree rows are keyed by full path. `otm` runs the same scan on a background thread, started the
first time its Disk usage tab opens, rooted at the working directory.

### Real vs. mock data per tab

Processes/Performance/Details/Users are backed by real `sysinfo` data end-to-end, plus Disk usage
(a real, read-only filesystem walk; it never deletes anything). Startup apps and Services are real
reads on Linux and Windows. No tab changes them: on Linux the Enable/Disable/Start/Stop actions only
mutate local component state, and the Windows app hides them (`isReadOnlyList`, `src/platform.ts`).
Task-ending (`kill_process`) is the only real system mutation the app performs. App history's CPU
time is real and live but resets on restart (no persistence). See `README.md`'s Roadmap section for
what's intentionally left as UI-only.

`get_services` and `get_startup_apps` have a Linux version in `core/src/lib.rs`, a Windows version
in `core/src/{services,startup}.rs` and an empty-Vec fallback elsewhere, so both tabs are empty in
the real app on macOS. Windows services come from the Service Control Manager (scope "System";
"Running", "Stopped" or "Paused"). Windows startup apps come from the `Run` registry keys and the
Startup folders, with on/off read from `StartupApproved`; Store apps and scheduled tasks are not
listed. `ProcessInfo::publisher` is the company name in the executable's version resource
(`core/src/publisher.rs`, Windows only, cached per path).

Known on Windows, and left as is by the owner: processes started after the app have no user name, so
the Users tab lists them as "Unknown", and its Disconnect ends every process in a group without
asking.

On Linux, `get_services` asks the system manager and the user manager (`systemctl --user`) twice each: once for
`--type=service --all`, once for `--state=failed` (any unit type, so failed timers and mounts show
too). Results are merged by unit name, a failed unit wins, and each `ServiceInfo` carries `scope`
("System" or "User") and `status` ("Running", "Stopped" or "Failed"). The list is sorted failed first,
then system before user, then by name. A manager that can't be reached (for example `--user` without a
session bus) contributes nothing rather than an error. The Services tab shows the scope column, a red
Failed status and a "N failed" count in the header; the TUI shows the same in its title. Rows are keyed
by scope plus name because a system and a user unit can share a name. Start/Stop are still UI-only.
The `systemd` parsing is covered by fixture tests (`merge_units`, `sort_services`); the live test
checks only that the call returns sane data, since a CI machine may have no failed units.

On Linux, `sysinfo` lists every **thread** as its own process, each reporting its whole
process's memory. `Monitor::snapshot()` drops entries whose `thread_kind()` is set; without that
filter the list was ~3x longer (840 entries for 301 processes) and memory totals were inflated. The
filter also hides kernel threads (`kworker`, ...), as `htop` does by default. Linux also cuts
process names to 15 bytes; for names exactly that long, `full_process_name()` restores them from
the executable or, for other users' processes and for scripts (`python3 /path/long-script-name`),
the first few words of `/proc/<pid>/cmdline`. `Monitor` caches the result by (pid, start time), so
each process is looked up once, not every poll.

`ProcessInfo::memory` on Linux is private resident memory (`RssAnon` from `/proc/<pid>/status`),
like Windows Task Manager's private working set, not sysinfo's resident set: that counts shared
libraries and mapped files once per process, so group totals came to over twice the real use
(processes summed to 6.7 GiB with 3.2 GiB used; Brave alone 2.6 GiB vs 1.0 GiB private).

`ProcessInfo::cpu_usage` is percent of the **whole** CPU, like Windows Task Manager (sysinfo's
per-core value divided by the logical core count), so rows add up to the header total. App
history adds up CPU-seconds from sysinfo's raw per-core value in the same pass, before that
division. `otm`'s CPU heat thresholds are whole-CPU too (2.5% / 12.5%), and `tui/src/demo.rs`'s
numbers are written in the same units.

The per-core figures are separate: `SystemStats::cpu_cores` holds each logical processor's own
utilization (0-100, in CPU order), shown as one history graph per processor on the GUI's Performance
tab (60 samples at 1.5s, so 90 seconds) and as block characters in the TUI's System panel. Disk figures: `disk_bytes_per_sec` is read plus written bytes, and
`disk_read_bytes_per_sec` / `disk_write_bytes_per_sec` split the same per-process sums, so the two
always add up to the total.

**`SystemStats` has a struct literal in three places, and all three must gain any new field:**
`core/src/lib.rs` (the real snapshot), `src/mockData.ts` (browser dev and Playwright) and
`tui/src/demo.rs` (the website's TUI screens). Mirror the field in `src/types.ts` too. `ProcessInfo`
is the same: `tui/src/demo.rs` builds it by hand.

Process icons (`src/appIcons.tsx`) are Simple Icons SVGs (CC0) in `src/assets/brand-icons/`,
matched to process names by `RULES`, with brand colors in `HEX_BY_SLUG` (from Simple Icons'
`data/simple-icons.json`; near-black brands get `currentColor` so they show in dark mode). Matching
treats `-`/`_` as spaces so raw and prettified names both match, and results are cached per name
because every row asks on every refresh. The app's own process ("Open Task Manager", `otm`) shows
`public/open task manager.svg` instead, through the same cached lookup.

### Content security policy

`tauri.conf.json` sets a strict `csp` for release builds (only the app's own files; `img-src` also
allows `data:`; no inline styles or scripts) and a looser `devCsp` for `tauri dev`, because Vite's
dev server injects inline `<style>`/`<script>` and needs its HMR websocket. React `style={...}` props
are fine under the strict policy (they're set through the CSSOM, not as inline style text). Before
loosening the release policy, check what it blocks: serve `dist/` with the policy as a
`Content-Security-Policy` header and click through every tab in Playwright, watching the console.

`Monitor::try_new()` returns an error where sysinfo can't read the system; `otm` prints it and exits,
and the GUI's `get_snapshot` returns it (and retries on the next poll). `Monitor::new()` panics and is
for tests. The GUI locks the monitor through `lock()` in `src-tauri/src/lib.rs`, which recovers from
a poisoned mutex, so one panicking snapshot doesn't break every later command.

### Keep it light

Staying light on CPU and RAM is a product goal: prefer features that cost nothing until the user
acts (on-click commands, one-shot reads) over anything that adds background work. The GUI stops
its 1.5s poll while the window can't be seen (`App.tsx`): `visibilitychange` covers X11, Windows
and macOS, and each poll waits for a `requestAnimationFrame` because on Wayland a window is never
told it was minimized, but stops getting frames. Nearly all of the app's cost is the webview
re-rendering, not the Rust side (~2% CPU, ~7 MB), so measure the whole app, including the
`WebKitWebProcess` children, in a release build before and after any change to polling or
rendering, and average several runs (single runs vary by 2x). Measured 0.4.0 -> 0.4.1 on KDE
Wayland (4 cores): visible ~17% -> ~8% of one core, minimized ~26% -> 0.1%, ~340 MB PSS. Tried and dropped
(no measurable gain): `content-visibility: auto` on table rows.

### Shared UI conventions

`Processes.tsx`, `Details.tsx`, `Services.tsx` and `StartupApps.tsx` share the right-click menu
(`useContextMenu` and `ContextMenu` in `src/ContextMenu.tsx`; Disk usage has its own). Their tables
are not a shared component: each uses the `.process-table` / `.table-head` / `.table-body` /
`.row` / `.col` CSS classes (`App.css`). That duplication is intentional, so match the existing
pattern when adding a table.

### The scrollbar-width CSS variable

`measureScrollbarWidth` (`src/scrollbar.ts`, a hidden throwaway `div`) gets the real scrollbar width
on mount, and it is set as `--scrollbar-width` on `.process-table`. `.row`/`.group-header` use it in a `margin-right: calc(-20px - var(--scrollbar-width, 0px))` to make row backgrounds reach the card's true right
edge despite `.table-body`'s vertical scrollbar eating into the layout width. Without this,
row highlights visibly stop short of the card edge. `.process-table`/`.table-body` also need
`overflow-x: hidden` explicitly — leaving it unset lets it silently compute to `auto` whenever
`overflow-y` is non-`visible`, which reintroduces a (subtle, easy-to-miss) horizontal scrollbar.
Panes that need it get the measured width as a prop (`DiskUsagePane`) rather than measuring again.

### `website/` is a separate static site, not part of the Vite app

`website/index.html` is a hand-written marketing page (its CSS is in `website/site.css`, shared
with `website/releases.html`, the "What's new" release notes page) that embeds a **real, separately-built
copy of this app** via `<iframe src="app/index.html">` (not a mockup). `website/app/` must be
regenerated any time `src/` changes meaningfully:

```bash
npx vite build --base=./ --outDir dist-embed
rm -rf website/app && mkdir website/app
cp -r dist-embed/* website/app/
rm -rf dist-embed
```

`--base=./` is required so the built asset URLs are relative (`./assets/...`) instead of root-
absolute, since this copy is served nested under `website/app/`, not at a domain root. Any
hardcoded root-absolute asset path in app source (e.g. `src="/foo.svg"`) will silently 404 in
this embed even though it works fine in the real Tauri app and in plain `npm run dev` — use
relative paths for anything in `public/` that's referenced by a literal string in source.

The terminal section's `otm` screens are **real renderer output**, not a mockup: an ignored test
(`tui/src/demo.rs`) fills `otm` with curated demo data (never the real machine's processes or user
names), renders the Processes and Performance tabs, and rewrites the block between
`<!-- otm-demo:start -->` and `<!-- otm-demo:end -->` in `website/index.html`. Re-run it after
changing the TUI's look: `cargo test -p otm export_website_demo -- --ignored`. Braille graph
characters are wrapped in `<i>` pinned to `1ch` by the site CSS, because IBM Plex Mono lacks
Braille glyphs and the fallback font's width otherwise skews every graph row.

Page sections, top to bottom: hero, `#full-demo` (the iframe), `#features`, `#terminal` (otm
screens + key cheat sheet), `#install` (tabs: apt, pacman, Windows, macOS, other Linux, terminal
only), `#download` (every direct download as cards), `#specs`, `#roadmap`, `#blog` (six hand-picked post
cards, plain HTML so crawlers follow them; swap cards by hand), `#other-apps` (see Other apps below). The top-left logo links to `/`.

The top menu is kept short on purpose (it had 11 links and read as noise): **Features, Download,
What's new, Other apps, Tools, Blog** + a GitHub button. The same markup is copied into
`releases.html` and `apps/index.html` (with `/#...` links and `aria-current` on their own entry) and
generated into every tools page from `NAV` in `tools/build.py`, so change all four together. Don't
add homepage section jumps back to it; those sections are reached by scrolling. The blog pages and
the sibling app pages have their own shorter menus. One inline script at the bottom detects the visitor's OS from the user agent and uses it
three ways: preselects the install tab, marks the matching `#download` card "Your system", and
turns the hero's plain "Download" button (which scrolls to `#download`, also the no-JS and phone
behaviour) into a direct "Download for Windows/Mac/Linux" link with a note underneath. Macs get the
Apple Silicon `.dmg` unless a Chromium browser's `userAgentData` reports an `x86` chip (Safari and
Firefox can't tell). Every download link is a versionless `releases/latest/download/<name>` URL
(see Releasing). The site has no tests: preview it with a static server and check it in a browser
at desktop and ~390px widths.

`website/tools/` holds the free browser-only tools: a hub (`tools/index.html`) plus one static page per
tool (23 of them, grouped on the hub as SVG/images, color/CSS, developer, everyday). The pages are
**generated**: edit `tools/catalog.py` (copy, FAQs and each tool's form markup) or the templates in
`tools/build.py`, then run `python website/tools/build.py`, which rewrites every page and the tools
entries in `sitemap.xml`. Commit the generated HTML; the site itself still has no build step. Each page
carries its own head, JSON-LD (WebApplication, BreadcrumbList, FAQPage), how-to text and FAQ.

Two scripts drive the pages, selected by `<body data-tool="...">`: `tools/tools.js` runs the three seeded
SVG generators (random shapes, wallpaper, animation, including PNG export and canvas video recording), and
`tools/utils.js` holds the 20 utility tools as `T["<tool>"]` init functions that wire up ids from the page
markup (so a catalog `ui` snippet and its `utils.js` function must agree on element ids). QR codes use the
vendored MIT `tools/vendor/qrcode.js` (qrcode-generator 1.4.4). Everything runs client-side; nothing is
uploaded. A new tool means a `catalog.py` entry, a function in `utils.js` and a rebuild. Don't reuse a
class name from `site.css` (it already defines `.panel`) and don't name a form control `length`
(it collides with `form.elements.length`).

**20 of the 23 tools are `noindex,follow` and left out of `sitemap.xml` on purpose** (2026-12-21):
`www.sabaoon.dev/tools/` has the same tool (map `WWW_TWIN` in `tools/build.py`, otm slug -> www slug),
and both hosts are in one Search Console domain property, so the copies competed with each other. Only
the three seeded SVG generators stay indexed. The pages still work and the hub still links them. Before
adding a tool, check whether www has it; if so, add it to `WWW_TWIN`.

`website/blog/` is a hand-written blog: `blog/index.html` (posts grouped by topic) plus one folder per
post (`blog/<slug>/index.html`), styled by `blog/blog.css` alone (blog pages don't load `site.css`, so
`blog.css` carries its own copy of the `.crumbs` rules), each post with its own short menu (Features,
Download, Blog, GitHub) and a breadcrumb under it (Open Task Manager > Blog > post title, plus a
BreadcrumbList JSON-LD). New posts need the breadcrumb, an entry in `blog/index.html` and in
`sitemap.xml`, and a bump of the post count, which is written out twice: the blog index intro
("35 posts.") and the homepage `#blog` footer link ("Read all 35 posts").

#### Other apps (`apps/`, `ocm/`, `oit/`)

The site also lists the owner's other apps. **`website/apps/index.html` is the single list**:
each app is a hand-written `<article class="app-card" data-tags="...">` (a comment in the page lists
the fields; tags are lowercase, platforms first, e.g. `windows macos linux media video`). Its inline
script builds the tag chips and each card's tag buttons from `data-tags`, searches name + description +
tags, and keeps `?q=`/`?tag=` in the URL so filtered views can be linked. Styles are the `other apps`
block in `site.css`; `.app-card[hidden]` needs its own `display:none` because the card is
`display:flex`. Icons for apps without a page here live in `apps/logos/`.

The homepage's `#other-apps` section has no cards in its HTML: a script fetches `/apps/` when the
section nears the viewport and copies in the **first three** cards (minus their tag lists), so reorder
cards on `/apps/` to change which show. Search engines and no-JS visitors only see the links to `/apps/`.

Current entries, in order:
- **Open Clipboard Manager** -> `/ocm/` (repo `sabaoongfx/open-clipboard-manager`, local checkout
  `~/Documents/code/open-clipboard-manager`). Hand-written page reusing `/site.css` with a blue accent;
  screenshots and `logo.svg` are copies of that repo's `docs/` and `public/`.
- **Open Image Tracer** -> `/oit/` (repo `sabaoongfx/oit-open-image-tracer`, local checkout
  `~/Documents/code/image-tracer`). Same kind of page with a violet accent. `screenshot.png` is the window
  picture from that app's `python3 image_tracer.py --self-test OUTDIR`; `logo.png` and `modes/*.png` are
  copies of its `assets/icons/hicolor/128x128/...` and `assets/thumbs/`.
- **VLC (juxtopposed)** -> `https://vlc.sabaoon.dev/`, its own site (repo
  `sabaoongfx/vlc-qt-redesign-fork`); icon is a copy of that site's favicon in `apps/logos/`. Always
  describe it as an unofficial VLC build with Juxtopposed's redesign, never as VideoLAN's VLC.

App pages hosted here (`ocm/`, `oit/`) link their logo to their own page, so each has a breadcrumb
under the top bar (`nav.crumbs`: Open Task Manager > Other apps > the app, styled in `site.css`, plus
a BreadcrumbList JSON-LD). Their download links use the app repo's versionless
`releases/latest/download/<name>` names, so they only work once that repo's latest release has those
files; check with `curl -sIL` after deploying. Refresh copied screenshots and icons when an app's UI
changes. A new app page means: a folder with its own `index.html` (copy `oit/`), its card on `/apps/`,
and a `sitemap.xml` entry.

SEO lives in `website/index.html`'s `<head>` (description, canonical, Open Graph/Twitter tags
pointing at `website/og.png`, JSON-LD `SoftwareApplication`), plus `website/robots.txt` and
`website/sitemap.xml`. All of them hardcode the production URL `https://otm.sabaoon.dev/`, also
used in the blog pages, `README.md` and the AppStream file. The old
`opentaskmanager.vercel.app` host used to 307-redirect there, but by 2026-11-10 Vercel had disabled
the deployment (every URL returns `402 Payment required` / `DEPLOYMENT_DISABLED`), so old links and
Google's vercel.app referring pages are dead ends now. Never put that host in the sitemap: Search
Console rejects a sitemap whose `<loc>` URLs are on a different host than the sitemap itself
("URL not allowed"). If the domain changes again, replace it everywhere with one repo-wide
search-and-replace, then resubmit the sitemap in the matching Search Console property.

`sitemap.xml` is hand-maintained (only its `/tools/` entries are rewritten by `tools/build.py`), and it
once went a month missing `/blog/` and two posts, so after adding pages compare it against the real
pages: every `blog/*/`, `/blog/`, `/apps/`, each app folder, `/releases` and the tools. The live
`robots.txt` differs from the repo's: Cloudflare prepends a managed block (Content-Signal plus
`Disallow: /` for AI-training crawlers such as GPTBot, ClaudeBot and Google-Extended). That is
intended and doesn't affect Googlebot. Search Console's Page indexing export (2026-11-06) showed
only 14 pages indexed, all blog posts; the homepage, tools and app pages were "Crawled - currently
not indexed", a quality/age judgement by Google, not a technical block (every sitemap URL returns
200 with a self canonical and no noindex). The homepage `#blog` cards are there partly to give
posts internal links.

The site is hosted on Cloudflare as a Worker with static assets (Pages is now part of Workers):
`wrangler.jsonc` at the repo root serves `website/` with no build step and binds the custom domain
`otm.sabaoon.dev` (DNS zone `sabaoon.dev` is in the same Cloudflare account). Deploy with
`npx wrangler deploy`; nothing deploys on push. **Run `git pull` first**: a deploy uploads whatever
`website/` holds locally, and deploying from an out-of-date checkout once took the blog, the tools and
`/ocm/` off the live site. Cloudflare serves `foo.html` at `/foo` (it
redirects `/releases.html` -> `/releases`), so canonical URLs and the sitemap use the
extensionless form, while in-page links stay `releases.html` so a plain static server still works.
The site moved here from Vercel after hitting Vercel's limits.
A failing Vercel check on a PR comes from that blocked account, not from the code.

The saved Cloudflare login expires; only the owner can renew it (`npx wrangler login` in an
interactive terminal). After deploying, check a changed page on the live site: merging a PR and
cutting a release both leave the site as it was.

### Logo, screenshots and link preview

The artwork is `public/open task manager.svg`: a 512x398 mark on a transparent square. Only the
yellow layer draws the bottom corners and the lower layers stop inside it; where edges coincided,
colour fringed past the corners. The same shapes are copied inline into the website's page headers
and `website/favicon.svg`, so change all of them together. After editing the source, run
`npx tauri icon "public/open task manager.svg"`, copy `src-tauri/icons/icon.ico` to
`website/favicon.ico` and the SVG to `website/app/`.

`docs/screenshot-processes.png`, `docs/screenshot-performance.png` (also used by the AppStream
file) and `website/og.png` are pictures of the web demo with its mock data. Retake them when the
interface changes.

A blog post can carry live demos as inline HTML, CSS and script with made-up data (see
`blog/open-task-manager-0-6-whats-new/`). Keep them hidden until the script runs.

### Linux packaging (`packaging/`, `.github/workflows/publish-linux.yaml`)

The package/binary name is `open-task-manager` (renamed from `task-manager` after v0.2.0; the
deb/rpm declare `Conflicts`/`Replaces` on the old name). Every Linux package ships **both**
binaries: `tauri.conf.json`'s `beforeBundleCommand` builds `otm`, and `bundle.linux.deb.files` /
`rpm.files` add it as `/usr/bin/otm` — so the `.deb`/`.rpm` from `npm run tauri build` already
contain both.

`publish-linux.yaml` runs when a GitHub release is *published* (not when `release.yaml` creates the
draft). All workflow files use the `.yaml` extension. Tags containing `-` (pre-releases) are skipped entirely, since `pkgver` can't contain `-`.
It publishes one GitHub Pages site, rebuilt from scratch each release (only the newest version is
kept), signed with one GPG key (`PACKAGES_GPG_PRIVATE_KEY` secret, UID "Open Task Manager
packages"). The public key is published as `/KEY.asc` (ASCII-armored). `/KEY.gpg` is the same file
kept for install commands written before the rename; don't remove it. Pages source must be "GitHub
Actions" and the `github-pages` environment must allow
`v*` tags):
- **pacman** (`/arch/x86_64/`): builds `packaging/aur/open-task-manager/PKGBUILD` from source in
  an `archlinux:base-devel` container, then `packaging/arch/make-repo.sh` signs it and runs
  `repo-add --sign --include-sigs`. Pages can't serve symlinks, so the script replaces
  repo-add's `.db`/`.files` links with copies. The script runs locally too.
- **apt** (`/`): downloads the release `.deb`, builds a signed repo with `reprepro`
  (`packaging/apt/distributions`). The Pages deploy `needs` the pacman job, so a failed Arch build
  leaves the previous site untouched rather than dropping the pacman repo.
- **Install snippets are duplicated** in `README.md` (the Install section) and `website/index.html`
  (the `#install` tabs). The apt one-liner uses a deb822 `.sources` file with `Signed-By` pointing at
  the armored `KEY.asc`, and the pacman one uses `sudo pacman -Syu`. Change both places together. Never
  suggest `-Sy` alone: Arch doesn't support partial upgrades.
- **AUR**: pushes `packaging/aur/open-task-manager` (source) and `open-task-manager-bin`
  (repackages the `.deb`). Skipped with a notice while the `AUR_SSH_PRIVATE_KEY` secret is unset
  (AUR registration was closed when this was set up).

CI rewrites `pkgver`/`sha256sums`, so the values committed in the PKGBUILDs are placeholders —
don't bump them by hand.

`packaging/linux/open-task-manager.desktop` is used only by the source PKGBUILD; the deb/rpm
generate theirs from `src-tauri/assets/open-task-manager.desktop.hbs` — keep the two in sync.

AppStream metadata (`packaging/linux/io.github.sabaoongfx.OpenTaskManager.appdata.xml`) goes into
the AppImage, `.deb` and `.rpm` via `bundle.linux.{appimage,deb,rpm}.files` in `tauri.conf.json`,
and into the pacman package via the source PKGBUILD. It keeps the older `.appdata.xml` suffix on
purpose: the AppImage catalog's `appdir-lint.sh` only detects that name. XML comments in it can't
contain `--`. Its screenshots point at `docs/*.png` on `main` via raw.githubusercontent.com, so
don't rename those files.

### Distribution channels: status and decisions

- **apt, pacman**: live, self-hosted on GitHub Pages (above).
- **AUR**: ready but unpublished; waiting for AUR account registration to reopen.
- **AppImage catalog** (`AppImage/appimage.github.io`): submitted 2026-12-16 as
  AppImage/appimage.github.io#13732 (from the owner's fork, opened with their approval), a
  one-line `data/Open_Task_Manager` file containing the repo URL. The catalog wants `_` for the
  blanks in the app's name, not `-`. **Listed since 2026-12-16** (merged; tested on v0.6.0):
  https://appimage.github.io/Open_Task_Manager/. The catalog follows the newest release by itself,
  so don't resubmit for new versions; a PR to `data/Open_Task_Manager` is only needed to refresh the
  page after changing the AppStream metadata. Its "Pro tips" for the listing, as decided:
  - Update information + `.zsync`: done in `release.yaml` (see Releasing), but only from the release
    after v0.6.0; v0.6.0's AppImage has none.
  - Bundling glibc ("self-contained"): deliberately not done. WebKitGTK spawns helper processes and
    loads the host's Mesa drivers, which are built against the host glibc, so a bundled glibc is
    fragile. The floor is the CI image's glibc (2.35, Ubuntu 22.04); to reach older distros, build
    on an older image instead.
  - Donation link: the owner has none, so the AppStream file has no `<url type="donation">`.
- **appimagehub.com**: **listed since 2026-12-18** (category System Monitoring), added by hand by
  the owner from their opendesktop.org account. It's a separate Pling/OpenDesktop store with no PR
  flow. The file is a link to the versionless
  `releases/latest/download/Open-Task-Manager-x86_64.AppImage`, not an upload, so downloads follow
  new releases by themselves; only the listing's version field (and its text and screenshots) must
  be edited by hand after a release. Archived files are download-locked. Gallery: the five
  `docs/screenshot-*.png` (processes, performance, terminal, disk usage, processes dark). License
  MIT, no CC-BY credits (the Simple Icons are CC0). It blocks automated requests (403), so check
  and edit the listing in a browser.
- **Flathub: not viable; don't write a Flathub manifest.** Flathub's rules forbid AI-generated
  or AI-assisted manifests and AI-opened submission PRs, and won't grant sandbox-escape exceptions
  (`--talk-name=org.freedesktop.Flatpak`, needed by any task manager to see host processes) when
  the software shows signs of LLM use, which this repo does. They also reject console apps, so
  `otm` is out either way. A self-hosted Flatpak remote would be allowed but needs a host-side
  helper run through `flatpak-spawn --host` (Mission Center's approach); deferred until users
  ask for it.

- **Windows/macOS signing: not set up**, so SmartScreen shows "Unknown publisher" and macOS
  Gatekeeper blocks the first launch. `bundle.publisher` ("Sabaoon") only changes the name in
  Settings → Apps, not the warning. Fixing it needs a certificate the owner applies for (SignPath
  Foundation, free for open source, is the first choice; Apple Developer Program for macOS);
  then `release.yaml` gets the signing secrets. Don't change the app identifier
  `com.reddragon.task-manager` to match the publisher: it would break Windows upgrades and move
  the app's data.

### Dependencies and action pins

The `tauri` crate and `@tauri-apps/api` must be on the same minor version or Tauri refuses to
build, so `package.json` pins the npm side with `~`; move both together. That check lives in
`tauri build`, which CI doesn't run, so a PR that breaks it still passes CI. Dependabot's npm group
does this: #35 moved `@tauri-apps/api` to 2.13 with the crate still on 2.12. The fix is
`cargo update -p tauri -p tauri-build -p tauri-plugin -p tauri-utils -p tauri-plugin-opener
-p tauri-runtime -p tauri-runtime-wry -p tauri-codegen -p tauri-macros` (`-p tauri` alone fails to
resolve), then `npx tauri build --no-bundle`. A stale local crates index can hide the new version;
check crates.io. Tauri 2.13 also moved the GTK bindings to newer releases.

`.github/dependabot.yaml` opens weekly update PRs for GitHub Actions, Cargo (the root workspace
covers `core`, `tui` and `src-tauri`) and npm, with minor and patch updates grouped. Workflows pin
actions to a major tag (`@v7`), except `tauri-apps/tauri-action`, which is pinned to
`@action-v1.0.0` because its releases are tagged `action-v*`. Major bumps arrive as their own PRs;
read the release notes for breaking input changes before merging. Workflows can't be run locally,
so after an action, Tauri or GTK bump, test-build the installers by hand (below).

Merging several Dependabot PRs: the Cargo ones edit neighbouring lines of `core/Cargo.toml`'s
Windows dependencies and of `Cargo.lock`, so merging one makes the next conflict. Merge one at a
time, and let CI pass on each updated branch before merging it. `gh pr update-branch <N>` brings
a PR up to date and starts CI; `@dependabot rebase` went unanswered. Resolve a lockfile conflict by
taking `main`'s `Cargo.lock` and repeating the PR's `cargo update`. Once you push a commit to a
Dependabot branch, Dependabot stops rebasing it.

To test-build every installer and `otm` archive without releasing, run
`gh workflow run release.yaml --ref main`. tauri-action then makes a draft release named after the
branch ("main"). The upload steps run only for tags, so nothing else changes. Download what you
need to try (`gh release download main -p '*.AppImage'`), then `gh release delete main --yes`.
It takes about 20 minutes, mostly waiting for macOS runners. Last done 2026-12-18 on `cad90b9`
(Tauri 2.13.1): every job passed, and the AppImage ran.

### Releasing

1. Bump the version in `package.json`, the root `Cargo.toml` (`[workspace.package] version`,
   inherited by all three crates) and `src-tauri/tauri.conf.json`, and add a `<release>` entry to
   the AppStream file above and an `<article class="release">` at the top of
   `website/releases.html` (the site's "What's new" page; move the "Latest" tag to it).
2. Push a `v*` tag. `.github/workflows/release.yaml` builds every installer into a **draft** GitHub
   release, then a second job attaches standalone `otm` archives for each platform.
3. Publish the draft. That triggers `publish-linux.yaml` (apt/pacman repos on Pages, AUR).
4. Rebuild `website/app/` if `src/` changed (best done in the version-bump PR), then deploy the
   site with `npx wrangler deploy` from an up-to-date `main`.
5. Ask the owner to update the version on the appimagehub.com listing (by hand, in a browser).

How a release was cut (0.6.0): the version bump and release notes went through a PR into `main`
(`gh pr create`, then `gh pr merge --merge --delete-branch`). The tag was pushed from the merged
`main` commit, not from the PR branch, so it points at what's on `main`. The draft had 25 assets.

Every installer and `otm` archive is also uploaded under a **versionless** name
(`Open-Task-Manager-x64-setup.exe`, `-x64.msi`, `-aarch64.dmg`, `-x64.dmg`, `-amd64.deb`,
`-x86_64.rpm`, `-x86_64.AppImage`, `otm-<target>.tar.gz|.zip`). The website's and README's
`releases/latest/download/<name>` links rely on these names, so renaming any of them breaks
those links. The AppImage is additionally uploaded as `Open-Task-Manager-<version>-x86_64.AppImage`,
the AppImage catalog's naming. Before upload, both AppImage copies are repacked with appimagetool
to embed update information (`gh-releases-zsync|sabaoongfx|Open-Task-Manager|latest|Open-Task-Manager-x86_64.AppImage.zsync`),
and that `.zsync` file is uploaded next to them, so AppImageUpdate can update an installed copy.
Renaming the versionless AppImage breaks updates for existing copies too. The AppImage that
tauri-action uploads itself (`open-task-manager_<version>_amd64.AppImage`) has no update information.

Local AppImage builds fail on Arch (linuxdeploy's old `strip` and its GTK plugin's Ubuntu
paths); CI builds them on Ubuntu 22.04. `npx tauri build --bundles deb rpm` works locally.
