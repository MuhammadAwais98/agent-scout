// MCP prompts: the five AgentScout workflows, for any MCP client that offers prompts (Claude Code lists them as
// /agentscout:<name> (MCP)). The same steps are the skills of the Claude Code plugin in plugins/agentscout/skills/:
// test/plugin.test.js checks that every shared step below is in that skill's SKILL.md word for word. A step written
// as { prompt } is only here: the skill does that part its own way (a read-only script that prints names only).
// Nothing here counts or logs anything.

const NOT_SAFE = 'Never call a repo "safe": say what was checked, and that "no issues found" is not a guarantee.';

export const PROMPTS = [
  {
    name: 'check-before-install',
    title: 'Check a repo before installing it',
    description: 'Check an MCP server, skill or plugin from GitHub before installing it: the code check result and its findings with their lines, the hooks that run by themselves, the tools a skill asks for, the signs of a fake look-alike repo and the tool changes of hosted servers.',
    arguments: [{ name: 'repo', description: 'The GitHub repo as owner/name, or its github.com link.', required: true }],
    intro: (a) => `Check the GitHub repo ${a.repo} with AgentScout before it is installed.`,
    steps: [
      'Call the AgentScout tool check_safety with the repo (owner/name or its github.com link). If the repo is in the AgentScout catalog, also call tool_details for it.',
      'If the result has fakeRepo, stop there: tell the user plainly that the repo shows the signs of a fake look-alike repo, list the signs, say not to install or download anything from it, and give the link to the list of fake repos.',
      'Otherwise show the result level (for example "No issues found" or "Review suggested"), with the date and the commit the check read.',
      'List each finding with its check, severity, file and line (where), the text it matched and the link to the line. A finding means a person should look at that line, not that the repo is malicious.',
      'List the Claude Code hooks that run by themselves (runsAutomatically): the event, the tools they match and the command. Say which of them download and run a script, touch keys or use the network.',
      'List the tools a skill asks for (asksForTools), say so when a skill asks for Bash with no limit, and say how many scripts it ships (shipsScripts).',
      'For a hosted MCP server, list the changes seen in its tool list (liveToolChanges, or changes in tool_details), with what a changed description said before.',
      'If tool_details gives install steps, show the install command exactly as given, with the pinned version and what the code check read (install.codeCheck and whatWasChecked) next to it.',
      `End with the page link. ${NOT_SAFE}`,
    ],
  },
  {
    name: 'find-mcp-server',
    title: 'Find an MCP server or skill for a task',
    description: 'Find MCP servers and Agent Skills for a task, compare the top 2 or 3 (stars, last commit, licence, code check) and give the exact install command from AgentScout.',
    arguments: [
      { name: 'task', description: 'What the server or skill should do, for example "query Postgres" or "fill PDF forms".', required: true },
      { name: 'agent', description: 'Optional: the agent it is for: claude-code, codex, cursor, gemini-cli, or mcp for any MCP client.', required: false },
    ],
    intro: (a) => `Find an MCP server or Agent Skill for this task: ${a.task}.${a.agent ? ` It is for ${a.agent}.` : ''}`,
    steps: [
      'Call the AgentScout tool search_tools with a few plain words for the task (for example "postgres", "pdf" or "figma"). If the user named an agent, set works_with to it (claude-code, codex, cursor, gemini-cli, or mcp for any MCP client). If nothing comes back, try fewer or more general words.',
      'Prefer results whose code check found no issues. If you show one with findings or one not checked yet, say so.',
      'Take the top 2 or 3 results and call tool_details for each.',
      'Compare them in a short table: repo, what it does, stars and stars gained this week, last commit, licence, code check result, and the agents it works with.',
      'Recommend one and say why in one or two sentences.',
      'Give the install command exactly as tool_details gives it (install.steps), with the variables it needs. If tool_details gives no install steps, say so: never write an install command yourself.',
      'Give the page link of each repo, and offer to run check_safety on the one the user picks.',
    ],
  },
  {
    name: 'audit-my-setup',
    title: 'Check everything installed in my agent',
    description: 'Check the MCP servers, plugins and skills installed in this agent with AgentScout. Only names are read and sent (GitHub repos and package names), never keys or other values.',
    arguments: [],
    intro: () => 'Check the MCP servers, plugins and skills installed in this agent setup with AgentScout.',
    steps: [
      'Read the setup only to get the names of what is installed: MCP servers, plugins, plugin marketplaces and skills. From each, keep only the GitHub repo (owner/name), the package name (npm, PyPI or a Docker image) or the host of a remote server URL.',
      'Never read, print or send environment values, headers, tokens, keys or passwords from these files, and send nothing to AgentScout except repo names and package names.',
      { prompt: 'For Claude Code the names are in .mcp.json in the project, the mcpServers in ~/.claude.json, enabledPlugins and extraKnownMarketplaces in .claude/settings.json and ~/.claude/settings.json, and the folder names in ~/.claude/skills and .claude/skills. Other agents keep them in their own MCP config file. If you cannot read only the names, ask the user to paste the list of names instead of opening a file that holds keys.' },
      'For each item with a GitHub repo, call the AgentScout tool check_safety with that repo. For a package name with no repo, call search_tools with the package name, and use a result only when its install command (from tool_details) uses that exact package.',
      'If a server, plugin or skill has no repo you can find, say that it cannot be checked. Never guess a repo.',
      'Show one table: name, what it is (MCP server, plugin or skill), where it is set up, repo, check result, hooks that run by themselves, and the page link. Put fake look-alike repos and "Review suggested" first.',
      `For any item with fakeRepo, tell the user plainly to remove it and not to run anything from it. ${NOT_SAFE}`,
    ],
  },
  {
    name: 'review-plugin-hooks',
    title: 'Review the hooks that run by themselves',
    description: 'List the Claude Code hooks in this project and in installed plugins (read only), explain each in plain words, flag the risky ones and check each plugin\'s source repo with AgentScout.',
    arguments: [],
    intro: () => 'Review the Claude Code hooks in this setup: what runs by itself, and when.',
    steps: [
      'Read only and change nothing. List the hooks in the project\'s .claude/settings.json and .claude/settings.local.json, in ~/.claude/settings.json, and in each installed plugin\'s hooks/hooks.json and .claude-plugin/plugin.json. From a settings file, read only its hooks, never its env values.',
      { prompt: 'Installed plugins are in ~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/, and ~/.claude/plugins/installed_plugins.json lists them.' },
      'For each hook, say in plain words when it runs (SessionStart: when a session starts; UserPromptSubmit: on every prompt the user sends; PreToolUse and PostToolUse: before or after every tool call, or only the tools its matcher names; Stop, Notification and the others), and what its command does.',
      'Flag a hook that downloads a script and runs it, one that reads or sends keys, tokens or credentials, and one that uses the network on every prompt or tool call (UserPromptSubmit, PreToolUse or PostToolUse with a network call). If a hook runs a script file, read that script too and say what it does.',
      'For each plugin that has hooks, find its source repo (the plugin entry\'s source in its marketplace, or the marketplace\'s own GitHub repo for a plugin kept in a folder of it) and call the AgentScout tool check_safety with it. Show its result and its runsAutomatically list next to what you found.',
      'Show one table: file, event, matcher, command, what it does, and the flags. Then say how to turn off a hook the user does not want: remove it from the settings file, or disable the plugin in /plugin.',
    ],
  },
  {
    name: 'whats-new-for-my-stack',
    title: 'What is new for my stack',
    description: 'New and rising MCP servers and Agent Skills for the key technologies of a project, from its dependency names, with their code check result.',
    arguments: [{ name: 'stack', description: 'Optional: the technologies, for example "Next.js, Postgres, Stripe". Left empty, they are read from the project\'s dependency names.', required: false }],
    intro: (a) => (a.stack ? `Find new and rising MCP servers and Agent Skills for this stack: ${a.stack}.` : 'Find new and rising MCP servers and Agent Skills for the stack of this project.'),
    steps: [
      'If no stack is given, read only the dependency names in the project\'s package.json, pyproject.toml or requirements.txt (or go.mod, Cargo.toml or Gemfile when there are none of those). Never open .env files or read any values.',
      'Pick the 3 to 6 key technologies (for example the framework, the database, the cloud and the test tool), not every library.',
      'For each one, call the AgentScout tool search_tools with its name and sort set to rising. Then call whats_new once (days 7, or 30 if little comes back) and keep the results that match those technologies.',
      'List the new or rising MCP servers and skills for each technology: repo, what it does, stars gained, created date, check result and page link. Leave out ones with no commit for over a year.',
      'Say that each check result comes from an automated pattern check, and offer to run check_safety or tool_details on any of them before installing.',
    ],
  },
];

/** The steps of a prompt as one numbered list (shared steps and prompt-only steps). */
const stepsText = (p) => p.steps.map((s, i) => `${i + 1}. ${typeof s === 'string' ? s : s.prompt}`).join('\n');

/** The shared steps: the ones every SKILL.md must hold word for word. */
export const sharedSteps = (p) => p.steps.filter((s) => typeof s === 'string');

/** prompts/list result. */
export const listPrompts = () => ({ prompts: PROMPTS.map(({ name, title, description, arguments: args }) => ({ name, title, description, arguments: args })) });

/** prompts/get result, or { error } with a JSON-RPC code for an unknown prompt or a missing argument. */
export function getPrompt(params) {
  const p = PROMPTS.find((x) => x.name === params?.name);
  if (!p) return { error: { code: -32602, message: `Unknown prompt: ${String(params?.name).slice(0, 60)}` } };
  const given = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments) ? params.arguments : {};
  const a = {};
  for (const arg of p.arguments) {
    const v = typeof given[arg.name] === 'string' ? given[arg.name].trim().slice(0, 300) : '';
    if (arg.required && !v) return { error: { code: -32602, message: `Missing required argument: ${arg.name}` } };
    if (v) a[arg.name] = v;
  }
  const text = `${p.intro(a)}\n\nUse the AgentScout MCP tools (search_tools, whats_new, trending, tool_details, check_safety). Steps:\n${stepsText(p)}`;
  return { result: { description: p.description, messages: [{ role: 'user', content: { type: 'text', text } }] } };
}
