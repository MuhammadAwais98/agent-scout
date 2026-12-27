---
name: find-mcp-server
description: "Find the best MCP server or Agent Skill for a task with AgentScout: search, compare the top 2 or 3 (stars, last commit, licence, code check) and give the exact install command. Use when the user asks which MCP server, skill or plugin to use for something, or how to connect their agent to a tool or service."
argument-hint: "task [agent]"
---

# Find an MCP server

Find an MCP server or Agent Skill for this task: $ARGUMENTS

This runs in Claude Code, so any MCP server works here. Set works_with to claude-code only when the user wants a skill or a plugin, or names another agent.

## Steps

1. Call the AgentScout tool search_tools with a few plain words for the task (for example "postgres", "pdf" or "figma"). If the user named an agent, set works_with to it (claude-code, codex, cursor, gemini-cli, or mcp for any MCP client). If nothing comes back, try fewer or more general words.
2. Prefer results whose code check found no issues. If you show one with findings or one not checked yet, say so.
3. Take the top 2 or 3 results and call tool_details for each.
4. Compare them in a short table: repo, what it does, stars and stars gained this week, last commit, licence, code check result, and the agents it works with.
5. Recommend one and say why in one or two sentences.
6. Give the install command exactly as tool_details gives it (install.steps), with the variables it needs. If tool_details gives no install steps, say so: never write an install command yourself.
7. Give the page link of each repo, and offer to run check_safety on the one the user picks.

AgentScout is a free, read-only MCP server at https://scout.solutionwing.pk/mcp, added by this plugin. Its code check is a set of automated pattern checks: a finding means a person should look at that line.
