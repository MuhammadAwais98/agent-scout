---
name: audit-my-setup
description: "Check every MCP server, plugin and skill installed in this Claude Code setup with AgentScout, in one table. Reads only names (GitHub repos, package names, server hosts), never keys, tokens or env values. Use when the user asks to audit, review or check the MCP servers, plugins or skills they have installed."
---

# Audit my setup

Check the MCP servers, plugins and skills installed in this Claude Code setup with AgentScout.

## Get the names

Run this read-only script. It prints names only, as JSON: each MCP server with its scope and its repo, package names or host; each plugin with its marketplace repo; each marketplace; each skill folder with its git remote repo.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/setup.mjs" installed
```

It reads .mcp.json in the project, the mcpServers in ~/.claude.json, enabledPlugins and extraKnownMarketplaces in ~/.claude/settings.json, .claude/settings.json and .claude/settings.local.json, the plugin records in ~/.claude/plugins, and the folder names in ~/.claude/skills and .claude/skills. It writes nothing and uses no network.

If node is not available, do not open those files in full. Ask the user to paste the names that /mcp and /plugin show instead.

## Steps

1. Read the setup only to get the names of what is installed: MCP servers, plugins, plugin marketplaces and skills. From each, keep only the GitHub repo (owner/name), the package name (npm, PyPI or a Docker image) or the host of a remote server URL.
2. Never read, print or send environment values, headers, tokens, keys or passwords from these files, and send nothing to AgentScout except repo names and package names.
3. For each item with a GitHub repo, call the AgentScout tool check_safety with that repo. For a package name with no repo, call search_tools with the package name, and use a result only when its install command (from tool_details) uses that exact package.
4. If a server, plugin or skill has no repo you can find, say that it cannot be checked. Never guess a repo.
5. Show one table: name, what it is (MCP server, plugin or skill), where it is set up, repo, check result, hooks that run by themselves, and the page link. Put fake look-alike repos and "Review suggested" first.
6. For any item with fakeRepo, tell the user plainly to remove it and not to run anything from it. Never call a repo "safe": say what was checked, and that "no issues found" is not a guarantee.

AgentScout is a free, read-only MCP server at https://scout.solutionwing.pk/mcp, added by this plugin. Its code check is a set of automated pattern checks: a finding means a person should look at that line.
