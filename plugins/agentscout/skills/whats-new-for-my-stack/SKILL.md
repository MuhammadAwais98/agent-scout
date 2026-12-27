---
name: whats-new-for-my-stack
description: "New and rising MCP servers and Agent Skills for the technologies this project uses, from its dependency names (package.json, pyproject.toml, requirements.txt), with their AgentScout code check result. Use when the user asks what is new, trending or worth trying for their stack or project."
argument-hint: "[stack]"
---

# What's new for my stack

Find new and rising MCP servers and Agent Skills for this stack: $ARGUMENTS

If no stack is given, use the project's own.

## Steps

1. If no stack is given, read only the dependency names in the project's package.json, pyproject.toml or requirements.txt (or go.mod, Cargo.toml or Gemfile when there are none of those). Never open .env files or read any values.
2. Pick the 3 to 6 key technologies (for example the framework, the database, the cloud and the test tool), not every library.
3. For each one, call the AgentScout tool search_tools with its name and sort set to rising. Then call whats_new once (days 7, or 30 if little comes back) and keep the results that match those technologies.
4. List the new or rising MCP servers and skills for each technology: repo, what it does, stars gained, created date, check result and page link. Leave out ones with no commit for over a year.
5. Say that each check result comes from an automated pattern check, and offer to run check_safety or tool_details on any of them before installing.

AgentScout is a free, read-only MCP server at https://scout.solutionwing.pk/mcp, added by this plugin. Its code check is a set of automated pattern checks: a finding means a person should look at that line.
