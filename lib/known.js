// Well-known MCP servers and Agent Skills that the topic searches can miss: many official repos carry only the plain
// "mcp" topic, or none (microsoft/playwright-mcp, modelcontextprotocol/servers), so a fake copy could be in the catalog
// while the real project was not. Every run asks GitHub for each one that the searches did not bring back (one core
// API call each, not a search), so they are always listed and never drop out after 14 days. A renamed or moved repo
// comes back under its new name. Checked on 27 Dec 2026; archived repos are left out.
export const KNOWN = [
  // MCP servers, official or from the company behind the product
  { repo: 'microsoft/playwright-mcp', kind: 'mcp-server' },
  { repo: 'modelcontextprotocol/servers', kind: 'mcp-server' },
  { repo: 'github/github-mcp-server', kind: 'mcp-server' },
  { repo: 'ChromeDevTools/chrome-devtools-mcp', kind: 'mcp-server' },
  { repo: 'upstash/context7', kind: 'mcp-server' },
  { repo: 'awslabs/mcp', kind: 'mcp-server' },
  { repo: 'microsoft/mcp', kind: 'mcp-server' },
  { repo: 'microsoft/azure-devops-mcp', kind: 'mcp-server' },
  { repo: 'googleapis/mcp-toolbox', kind: 'mcp-server' },
  { repo: 'supabase/mcp', kind: 'mcp-server' },
  { repo: 'stripe/ai', kind: 'mcp-server' },
  { repo: 'cloudflare/mcp-server-cloudflare', kind: 'mcp-server' },
  { repo: 'makenotion/notion-mcp-server', kind: 'mcp-server' },
  { repo: 'atlassian/atlassian-mcp-server', kind: 'mcp-server' },
  { repo: 'hashicorp/terraform-mcp-server', kind: 'mcp-server' },
  { repo: 'grafana/mcp-grafana', kind: 'mcp-server' },
  { repo: 'redis/mcp-redis', kind: 'mcp-server' },
  { repo: 'elastic/mcp-server-elasticsearch', kind: 'mcp-server' },
  { repo: 'mongodb-js/mongodb-mcp-server', kind: 'mcp-server' },
  { repo: 'containers/kubernetes-mcp-server', kind: 'mcp-server' },
  { repo: 'firecrawl/firecrawl-mcp-server', kind: 'mcp-server' },
  { repo: 'exa-labs/exa-mcp-server', kind: 'mcp-server' },
  { repo: 'GLips/Figma-Context-MCP', kind: 'mcp-server' },
  // skills and plugin marketplaces
  { repo: 'anthropics/skills', kind: 'skill' },
  { repo: 'anthropics/claude-plugins-official', kind: 'skill' },
  { repo: 'obra/superpowers', kind: 'skill' },
];
