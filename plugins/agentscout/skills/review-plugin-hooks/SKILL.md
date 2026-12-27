---
name: review-plugin-hooks
description: "List and explain the Claude Code hooks that run by themselves in this project and in installed plugins (read only), flag the ones that download and run scripts, touch keys or use the network on every prompt or tool call, and check each plugin's source repo with AgentScout. Use when the user asks what runs automatically, what a plugin's hooks do, or whether their hooks are safe."
---

# Review plugin hooks

Review the Claude Code hooks in this setup: what runs by itself, and when.

## Get the hooks

Run this read-only script. It prints every hook as JSON, with the file it is in, the event, the matcher, the command, and for a plugin its id and source repo. Long values and values after words like key or token are shown as [hidden].

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/setup.mjs" hooks
```

If node is not available, read the hooks/hooks.json files of the installed plugins under ~/.claude/plugins/cache directly (they hold only hooks), and ask the user to paste only the hooks part of their settings files.

## Steps

1. Read only and change nothing. List the hooks in the project's .claude/settings.json and .claude/settings.local.json, in ~/.claude/settings.json, and in each installed plugin's hooks/hooks.json and .claude-plugin/plugin.json. From a settings file, read only its hooks, never its env values.
2. For each hook, say in plain words when it runs (SessionStart: when a session starts; UserPromptSubmit: on every prompt the user sends; PreToolUse and PostToolUse: before or after every tool call, or only the tools its matcher names; Stop, Notification and the others), and what its command does.
3. Flag a hook that downloads a script and runs it, one that reads or sends keys, tokens or credentials, and one that uses the network on every prompt or tool call (UserPromptSubmit, PreToolUse or PostToolUse with a network call). If a hook runs a script file, read that script too and say what it does.
4. For each plugin that has hooks, find its source repo (the plugin entry's source in its marketplace, or the marketplace's own GitHub repo for a plugin kept in a folder of it) and call the AgentScout tool check_safety with it. Show its result and its runsAutomatically list next to what you found.
5. Show one table: file, event, matcher, command, what it does, and the flags. Then say how to turn off a hook the user does not want: remove it from the settings file, or disable the plugin in /plugin.

AgentScout is a free, read-only MCP server at https://scout.solutionwing.pk/mcp, added by this plugin. Its code check is a set of automated pattern checks: a finding means a person should look at that line.
