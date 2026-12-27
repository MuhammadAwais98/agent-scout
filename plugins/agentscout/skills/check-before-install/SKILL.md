---
name: check-before-install
description: "Check an MCP server, Agent Skill or Claude Code plugin from GitHub with AgentScout before installing it: the code check result, findings with their lines, hooks that run by themselves, tools a skill asks for, signs of a fake look-alike repo and tool changes of hosted servers. Use when the user is about to install, add or download an MCP server, skill or plugin from GitHub, or asks whether a repo is safe to install."
argument-hint: "owner/name"
---

# Check before install

Check the GitHub repo $ARGUMENTS with AgentScout before it is installed. If no repo is given, use the one the user is about to install (from the install command, the link or the marketplace entry), or ask the user for it.

## Steps

1. Call the AgentScout tool check_safety with the repo (owner/name or its github.com link). If the repo is in the AgentScout catalog, also call tool_details for it.
2. If the result has fakeRepo, stop there: tell the user plainly that the repo shows the signs of a fake look-alike repo, list the signs, say not to install or download anything from it, and give the link to the list of fake repos.
3. Otherwise show the result level (for example "No issues found" or "Review suggested"), with the date and the commit the check read.
4. List each finding with its check, severity, file and line (where), the text it matched and the link to the line. A finding means a person should look at that line, not that the repo is malicious.
5. List the Claude Code hooks that run by themselves (runsAutomatically): the event, the tools they match and the command. Say which of them download and run a script, touch keys or use the network.
6. List the tools a skill asks for (asksForTools), say so when a skill asks for Bash with no limit, and say how many scripts it ships (shipsScripts).
7. For a hosted MCP server, list the changes seen in its tool list (liveToolChanges, or changes in tool_details), with what a changed description said before.
8. If tool_details gives install steps, show the install command exactly as given, with the pinned version and what the code check read (install.codeCheck and whatWasChecked) next to it.
9. End with the page link. Never call a repo "safe": say what was checked, and that "no issues found" is not a guarantee.

AgentScout is a free, read-only MCP server at https://scout.solutionwing.pk/mcp, added by this plugin. Its code check is a set of automated pattern checks: a finding means a person should look at that line.
