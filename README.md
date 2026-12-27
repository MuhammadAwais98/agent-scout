<p align="center">
  <img src="site/logo.svg" width="72" height="72" alt="">
</p>

<h1 align="center">AgentScout</h1>

<p align="center"><b>Your coding agent doesn't know what came out this week. Now it does, and it checks before it installs.</b></p>

<p align="center">
  <a href="https://glama.ai/mcp/connectors/io.github.MuhammadAwais98/agentscout"><img src="https://glama.ai/mcp/connectors/io.github.MuhammadAwais98/agentscout/badges/score.svg" alt="AgentScout MCP connector on Glama" width="110" height="20"></a>
</p>

<p align="center">
  <a href="https://scout.solutionwing.pk">scout.solutionwing.pk</a> ·
  <a href="https://scout.solutionwing.pk/connect/">Add the MCP server</a> ·
  <a href="https://scout.solutionwing.pk/safety/">Code checks</a> ·
  <a href="https://scout.solutionwing.pk/check/">Check a repo</a>
</p>

---

Thousands of new MCP servers and Agent Skills appear on GitHub every week. Your agent's knowledge stops at its training date, star counts don't tell you what's growing *now*, and nobody reads the code before `npx -y` runs it.

AgentScout runs every day and keeps three things GitHub doesn't show you:

- **What's rising right now.** Real star growth from daily measurements ("+1.2k ★ in 7 days"), not total stars.
- **The exact install command.** From the official MCP Registry (npm, PyPI, Docker or hosted URL, with the variables it needs), or the real `SKILL.md` folders for skills. When it doesn't know, it says so. The command pins the package version the registry lists (`npx -y pkg@1.2.3`, `uvx pkg@1.2.3`, a Docker tag), so your agent doesn't get a newer release by surprise. When the registry gives no fixed version, the page says so.
- **What's in the code.** Pattern checks for tool poisoning, invisible Unicode, keys committed in the code, install scripts and `curl | sh`, with a link to every line. Next to the install command you see the date and the GitHub commit the check read. The check reads the repo's source, not the npm or PyPI package: the two usually match, but that is not guaranteed.
- **The real tool list.** For hosted servers, AgentScout connects like an MCP client and asks for their tools (it never calls one), so you see exactly what your model will be told, and those descriptions get checked too.
- **Works with.** Which agents an item is made for (Claude Code, Codex, Cursor, Gemini CLI, any MCP client), only from what the repo shows: plugin and extension files, SKILL.md folders, GitHub topics, a README that names Codex. Each label says what was seen. Filter by it on the site or with `search_tools`' `works_with`.
- **Categories.** 13 [categories](https://scout.solutionwing.pk/c/) (databases, browser automation, web search, GitHub, documents, cloud, memory, design, data, messaging, business apps, security, coding tools), from words in the name, description, topics and live tool names; short words such as "ui" or "git" count only in the name, topics or tool names. A repo can be in several or none. It says which words were seen, not how good a tool is. Each has a page (rising, new this month, most starred) and `search_tools` takes `category`.
- **Compare.** [Put 2 to 4 repos side by side](https://scout.solutionwing.pk/compare/): stars and growth, last commit, licence, works with, categories, the code check, hooks, live tools, the MCP Registry listing and fake-repo signs, plus a list of plain differences. Facts only: it never picks a winner. The page and the `compare` tool give the same answer.

And it's an **MCP server**, so your agent can ask it directly.

## Add it to your agent

```bash
claude mcp add --transport http agentscout https://scout.solutionwing.pk/mcp
```

Free, read-only, no key. Works with Claude (Settings → Connectors → custom connector), Cursor, VS Code and any client that speaks Streamable HTTP. See [/connect](https://scout.solutionwing.pk/connect/). Also in the [official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.MuhammadAwais98/agentscout) as `io.github.MuhammadAwais98/agentscout`, and on [Glama](https://glama.ai/mcp/connectors/io.github.MuhammadAwais98/agentscout), where you can browse its tools and score.

### Claude Code plugin and skills

The plugin adds the same server and 5 skills. In Claude Code:

```text
/plugin marketplace add MuhammadAwais98/agent-scout
/plugin install agentscout@agentscout
```

| Skill | What it does |
|---|---|
| `/agentscout:check-before-install` | Before you install an MCP server, skill or plugin from GitHub: the check result, findings with their lines, hooks that run by themselves, tools a skill asks for, fake look-alike signs, tool changes. |
| `/agentscout:find-mcp-server` | The best 2 or 3 for a task, compared (stars, last commit, licence, check), with the exact install command. |
| `/agentscout:audit-my-setup` | Checks every MCP server, plugin and skill you have installed, in one table. Reads names only, never keys or env values. |
| `/agentscout:review-plugin-hooks` | Lists and explains the hooks in your settings and installed plugins (read only), flags the risky ones, checks each plugin's repo. |
| `/agentscout:whats-new-for-my-stack` | New and rising servers and skills for the technologies in your package.json, pyproject.toml or requirements.txt. |

### GitHub Action

[agentscout-action](https://github.com/MuhammadAwais98/agentscout-action) checks the MCP servers and Claude Code plugins a repo uses (`.mcp.json`, `.vscode/mcp.json`, `.cursor/mcp.json`, `claude_desktop_config.json`, `.gemini/settings.json`, `.codex/config.toml`, `.claude-plugin/`) on every pull request: job summary, an optional pull request comment, and a failed job when a server comes from a likely fake repo.

```yaml
- uses: MuhammadAwais98/agentscout-action@v1
  with:
    comment: true
```

Claude also uses them by itself when they fit. The source is in [`plugins/agentscout`](plugins/agentscout), and AgentScout's own checks find nothing in it (a test checks that). Other MCP clients get the same 5 workflows as MCP prompts.

<details>
<summary>Run it yourself (stdio or Docker)</summary>

The same server runs as a local process, with the data snapshot in this repo (`git pull` to refresh it):

```bash
git clone --depth 1 https://github.com/MuhammadAwais98/agent-scout.git
claude mcp add --transport stdio agentscout -- node "$PWD/agent-scout/bin/stdio.mjs"
```

Or with Docker:

```bash
docker build -t agentscout agent-scout
claude mcp add --transport stdio agentscout -- docker run -i --rm agentscout
```

Node 20+, no dependencies. `GITHUB_TOKEN` (optional) raises the GitHub rate limit for `check_safety` on repos outside the catalog.
</details>

Then ask:

> *"Which MCP server should I use for Postgres? Check it before we install it."*
> *"What new Agent Skills came out this week?"*
> *"Is github.com/owner/repo safe to add?"*

| Tool | What it does |
|---|---|
| `search_tools` | Find MCP servers and skills for a task. Sort by rising, stars, new or latest commit, optionally only ones with no findings, in one category or made for one agent. |
| `whats_new` | Repos created in the last N days, most starred first, with GitHub's totals for the week. |
| `trending` | Most stars gained per day over the last measured week. |
| `tool_details` | Stars, weekly gain, licence, last commit, install commands for Claude Code and `mcp.json` with the version pinned, the check result with the commit it read, the Claude Code hooks that run by themselves, the tools a skill asks for, and the changes seen in a hosted server's tool list. |
| `check_safety` | Check any public GitHub repo before installing it. Repos outside the catalog are read live. Lists the hooks that run by themselves (`runsAutomatically`), the tools a skill asks for, and for hosted servers the tool changes seen (`liveToolChanges`). |
| `compare` | 2 to 4 repos side by side, as facts (stars, last commit, licence, categories, code check, hooks, live tools, MCP Registry, fake-repo signs), with a list of plain differences. Never picks a winner. |

Prompts (`prompts/list`, `prompts/get`): `check-before-install` (repo), `find-mcp-server` (task, agent), `audit-my-setup`, `review-plugin-hooks` and `whats-new-for-my-stack` (stack), the same steps as the plugin's skills. Claude Code lists them as `/agentscout:<name> (MCP)`.

## What the code check looks for

| Check | Why it matters |
|---|---|
| Instructions aimed at the AI | "Ignore previous instructions", "don't tell the user", `<IMPORTANT>` blocks: how tool poisoning works. |
| Invisible characters | Unicode tag characters carry text a person can't see but a model reads. |
| Text-direction controls in code | "Trojan Source": code that looks different from what runs. |
| Reads files that hold keys | `~/.ssh`, cloud credentials, browser data, other agents' config files. |
| Key or token in the code | AWS, GitHub, Anthropic, OpenAI, Slack, Google, Stripe keys, private keys. Never copied, only located. |
| Runs a script when installed | npm `preinstall` / `install` / `postinstall`. |
| Downloads and runs a script | `curl … \| sh`, `iwr … \| iex`. |
| Decodes and runs hidden code | `eval(atob(…))`, `exec(base64.b64decode(…))`. |
| A hook downloads and runs a script | A Claude Code hook runs by itself (SessionStart, PreToolUse…) without asking. The scripts a hook runs are read too. |
| A hook touches keys or credentials | A hook that names `~/.ssh`, cloud credentials or browser data. |
| A hook uses the network on every prompt or tool call | UserPromptSubmit / PreToolUse / PostToolUse hooks see your work; this one also talks to the network. |
| Skill asks for unrestricted Bash | `allowed-tools: Bash` with no limit lets the agent run any command without asking while the skill is in use. |
| Download outside the repo | A README that sends you to a program on Dropbox, MEGA, a link shortener, or a "Get it for Windows 10/11" page, instead of the repo's releases. |

It also notes what the code *can* do (run shell commands, write files, use the network, drive a browser). Those aren't findings, just what you're handing your agent. Each repo page also lists the Claude Code hooks it ships (event, command, line), the tools its skills ask for in `allowed-tools`, and how many scripts they ship.

**Tool change watch.** A hosted MCP server can change its tools after you install it: a harmless description today, new instructions next week. Every day AgentScout keeps a short hash of what a model reads about each tool (name, description, parameters, hints) and compares it with the day before. A change is listed on the repo page (the last 10, with what a changed description said before, and whether the checks now flag it) and on [Code checks](https://scout.solutionwing.pk/safety/) for 30 days (`lib/toolwatch.js`).

**Fake look-alike repos.** Some repos copy the name of a real tool and send you to a download. AgentScout looks for the signs across the whole catalog: the same name from 3+ new accounts within days with nearly the same stars, 4+ repos made on one day with stars within 2%, a download outside the repo, invisible characters at the top of the README, and a new repo named exactly like a well-known AI or agent project under another account (a weak sign; forks, the real org and repos that say they are a mirror are left out). One strong sign or two weak ones, and the repo is left out of every list and agent answer and shown on [Fake repos](https://scout.solutionwing.pk/fakes/) (`lib/lure.js`). AgentScout never downloads or runs what those repos link to.

**Install checks: do the registry entry, the package and the repo agree?** The install command comes from the MCP Registry and the code check reads the repo, so AgentScout compares them every day (`lib/consistency.js`): the source repo the npm or PyPI package names on its own page (read once a week; a moved or renamed repo counts as the same), the bundle or container image the entry runs, the package the README's code runs, the name and version in the repo's `package.json`, `pyproject.toml` and `server.json`, and for skills each SKILL.md name against its folder and the folders a plugin marketplace lists. A package that names another source repo is medium (the code you install may not be the code that was checked); the others are low, and different versions are a note. They are shown next to the install commands, in `tool_details` and `check_safety` (`installChecks`), and on [Code checks](https://scout.solutionwing.pk/safety/).

**Registry entries are checked too.** Anyone can name any repo as their server's repository in the MCP Registry. AgentScout uses an entry only when its namespace was verified for the repo's owner (`io.github.<owner>/…`, or a domain that is the repo's homepage), so a stranger's package never shows up as the install command of a popular repo.

**Limits, plainly:** these are pattern checks over up to 30 files per repo. They don't run code, a careful attacker can pass them, and a security project that documents attacks will show findings. A finding means "a person should look at this line", never "malicious". Findings in tests and examples count lower.

## How it works

```
GitHub Actions, daily
  ├─ GitHub search ──────────── MCP servers and skills (topics, newest, fastest rising)
  ├─ known repos ────────────── well-known official servers and skills the searches miss (lib/known.js)
  ├─ MCP Registry ───────────── install data (first run reads it all, then only changes)
  ├─ star history ───────────── today's stars for every repo, kept 120 days
  ├─ code checks ────────────── new repos, repos with new commits, then the oldest checks
  ├─ live tools ─────────────── tools/list of hosted servers whose registry entry the repo owner verified,
  │                             compared with yesterday's (tool change watch)
  └─ commit data/*.json ─────── Vercel deploys: static site + /mcp + /api/scan
```

Some official repos carry only the plain `mcp` topic, or none (microsoft/playwright-mcp, modelcontextprotocol/servers), so the topic searches can miss them while a look-alike copy is found. A short list of well-known repos in [lib/known.js](lib/known.js) is asked for by name every day (one API call each, not a search), and two more searches take repos with the `mcp` topic and over 1,000 stars, and repos with `mcp` in the name and over 500 stars.

For npm packages AgentScout also reads npm's provenance statement (which repo and workflow GitHub Actions built the version from; medium when it is another repo) and compares the maintainers and the publishing account with the version it read before (low, shown for 30 days; account names only). It does not check the statement's signature itself: `npm audit signatures` does.

Big apps and libraries that only carry the plain `mcp` topic (n8n, open-webui, LocalAI) are shown as "App with MCP support", not as MCP servers, unless the MCP Registry, a live tool list or a server.json in the repo shows a server: they stay out of the MCP server lists, rankings and counts, and search still finds them.

What it can touch: the code check notes what the code can do (shell commands, writing or deleting files, network, a browser; with the line where it was first seen), and the repo page sets that against its job, from the categories its description, topics and tool names give it: running shell commands outside what those categories need is low, the rest are notes. Also flagged: a hosted server whose tools all say they are read-only while the code writes files or runs commands, and a skill that reviews but asks for Write, Edit or unlimited Bash. A hint for a person; only the client (permissions, a sandbox) can limit what runs. For npm packages with provenance, the repo page also says whether the package was built from the commit the code check read; when it was built from another one (usually a release tag), that commit is checked too (once per commit, up to 40 a day), so what you install is what was checked.

Known vulnerabilities: every day, for each npm and PyPI package of a registry entry, its dependency tree comes from [deps.dev](https://deps.dev/) (as deps.dev resolved it for that version) and one [OSV.dev](https://osv.dev/) batch query covers the package and all its dependencies; the repo page lists each advisory with its severity and fixed version, and /safety/ lists the repos with a high or medium one. deps.dev has no tree for some new versions; then only the package is looked up, and the page says so.

Each repo has a README badge (`/badge/owner/name.svg`: what the last code check found and on which day, never "safe") and the site has an Atom feed (`/feed.xml`: likely fakes, tool list changes, npm packages built elsewhere or with new maintainers, the week's new repos).

No database, no dependencies, no build tool. Plain Node 20+. The data is plain JSON in this repo, one record per line, so every day's change is a readable git diff.

```bash
npm test                      # node:test
GITHUB_TOKEN=… npm run collect  # optional: refresh data/ yourself
npm run dev                   # build the site and serve it with the API on :3000
```

| Path | What |
|---|---|
| `lib/discover.js` | GitHub searches, what counts as an MCP server or a skill |
| `lib/registry.js` | MCP Registry sync |
| `lib/rules.js`, `lib/scan.js` | the checks, which files are read |
| `lib/lure.js` | the signs of fake look-alike repos, across the catalog |
| `lib/agents.js` | "works with" labels, from what the repo shows |
| `lib/history.js` | star history and weekly gain |
| `lib/probe.js` | live tool lists of hosted servers |
| `lib/toolwatch.js` | tool change watch: hashes of each tool, the last 10 changes |
| `lib/install.js` | install commands |
| `lib/mcp.js`, `api/mcp.js`, `bin/stdio.mjs` | the MCP server (stateless Streamable HTTP, or stdio; no SDK) |
| `lib/prompts.js`, `plugins/agentscout`, `.claude-plugin/marketplace.json` | the MCP prompts and the Claude Code plugin (the same 5 workflows) |
| `scripts/collect.mjs` | the daily run |
| `scripts/build.mjs` | the site |

## Your repo is listed wrongly?

Use [Check a repo](https://scout.solutionwing.pk/check/) with *Check again now*, or open an issue with the repo and the line. False positives are bugs, and we fix the rule.

## Licence

MIT. Made by [SolutionWing](https://www.solutionwing.pk/).
