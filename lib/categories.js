// Categories: what an MCP server or skill is for, from words in its name, description, GitHub topics and live tool
// names. A repo can be in more than one category, or in none. Plain word matches, so a category says "these words
// were seen", not that the tool is good at it.
//
// `re` counts anywhere (name, description, topics, tool names). `tag` holds short or common words ("ui", "git",
// "docker", "tests", "markdown"...) that are too loose in a sentence ("shared through Git", "a dashboard for your
// sessions"), so they count only in the repo's name, its GitHub topics or its live tool names.

export const CATEGORIES = [
  {
    id: 'databases', label: 'Databases', title: 'Database MCP servers and skills',
    blurb: 'Query and manage databases: Postgres, MySQL, SQLite, MongoDB, Redis, Supabase and more.',
    re: /\b(postgres(ql)?|mysql|mariadb|sqlite|mongo(db)?|redis|supabase|databases?|sql|duckdb|clickhouse|neo4j|dynamodb|prisma|cassandra|elasticsearch|snowflake|bigquery)\b/,
    tag: /\b(db|orm)\b/,
  },
  {
    id: 'browser', label: 'Browser automation', title: 'Browser automation MCP servers and skills',
    blurb: 'Drive a real browser: open pages, click, fill forms, take screenshots.',
    re: /\b(browser[- ](automation|control|agents?|use|tools?|testing|sessions?|mcp)|(real|web|headless) browsers?|headless[- ]chrom(e|ium)|playwright|puppeteer|selenium|chromium|chrome[- ]devtools|web[- ]automation)\b/,
    tag: /\b(browsers?|screenshot|navigate)\b/,
  },
  {
    id: 'search', label: 'Web search and scraping', title: 'Web search and scraping MCP servers and skills',
    blurb: 'Search the web, fetch pages and turn sites into clean text.',
    re: /\b(web[- ]?search|search[- ]engines?|scrap(e|er|ers|ing)|crawl(er|ers|ing)?|firecrawl|tavily|serp(api)?|brave[- ]search|perplexity|exa|duckduckgo|searxng)\b/,
    tag: /\b(fetch|scrape)\b/,
  },
  {
    id: 'git', label: 'GitHub and Git', title: 'GitHub and Git MCP servers and skills',
    blurb: 'Work with repos, issues, pull requests and GitHub Actions.',
    re: /\b(github[- ](api|issues?|actions|prs?|pull requests?|repos?|repositories|projects|workflows?)|gitlab|bitbucket|gitea|pull[- ]requests?|git (history|repos?|repositories|commands|workflows?))\b/,
    tag: /\b(github(?![- ]copilot)|git|pr|commits?)\b/,
  },
  {
    id: 'docs', label: 'Files and documents', title: 'Document, PDF and file MCP servers and skills',
    blurb: 'Read and write files, PDFs, Word, Excel, slides and notes.',
    re: /\b(pdfs?|docx|xlsx|excel|powerpoint|pptx|microsoft word|ms[- ]word|word (documents?|files?|docs)|file[- ]?(system|manager|management)|notion|obsidian|google[- ](docs|drive|sheets)|documents?|spreadsheets?|epub)\b/,
    tag: /\b(markdown|notes|slides|word)\b/,
  },
  {
    id: 'cloud', label: 'Cloud and DevOps', title: 'Cloud and DevOps MCP servers and skills',
    blurb: 'Cloud platforms, containers, infrastructure, deployments and observability.',
    re: /\b(aws|azure|gcp|google[- ]cloud|kubernetes|k8s|terraform|opentofu|cloudflare[- ](api|workers?|dns|r2|d1|pages|tunnels?)|vercel|netlify|devops|sre|ci[- /]?cd|helm|ansible|pulumi|observability|opentelemetry|prometheus|grafana)\b/,
    tag: /\b(deploy(ment)?|infra(structure)?|monitoring|logs)\b/,
  },
  {
    id: 'memory', label: 'Memory and knowledge', title: 'Memory, RAG and knowledge base MCP servers and skills',
    blurb: 'Long-term memory, knowledge graphs, RAG and vector stores for agents.',
    re: /\b((?<!in-)memory|memories|knowledge[- ]?graphs?|knowledge[- ]?bases?|rag|graphrag|vector (database|store|search)s?|embeddings?|pinecone|qdrant|chroma(db)?|weaviate|mem0|second brain)\b/,
    tag: /\b(vector|recall)\b/,
  },
  {
    id: 'design', label: 'Design and frontend', title: 'Design, UI and frontend MCP servers and skills',
    blurb: 'Figma, UI design, CSS, components and frontend work.',
    re: /\b(figma|frontend|front-end|ui[/ -]ux|ui (design|components?|kit|library)|ux|design|design[- ]systems?|tailwind(css)?|react components?|css|shadcn|canva|web design|landing pages?)\b/,
    tag: /\b(ui|components?|svg|icons?)\b/,
  },
  {
    id: 'data', label: 'Data and analytics', title: 'Data and analytics MCP servers and skills',
    blurb: 'Analytics, data warehouses, notebooks, CSV and data analysis.',
    re: /\b(analytics|bigquery|snowflake|databricks|dbt|pandas|csv|data[- ]analysis|data science|jupyter|notebooks?|etl|spark|google analytics|statistics)\b/,
    tag: /\b(dashboards?|metrics|charts?|bi|data-?viz)\b/,
  },
  {
    id: 'messaging', label: 'Messaging and email', title: 'Slack, email and messaging MCP servers and skills',
    blurb: 'Slack, Discord, email, Telegram, WhatsApp and other messages.',
    re: /\b(slack|discord|e-?mails?|gmail|outlook|telegram|whatsapp|microsoft teams|ms-teams|sms|twilio|imessage|signal messenger|wechat|smtp|imap)\b/,
    tag: /\b(messages?|inbox|teams|mail)\b/,
  },
  {
    id: 'business', label: 'Payments and business apps', title: 'Payments, CRM and business app MCP servers and skills',
    blurb: 'Payments, shops, CRMs, calendars and project tools.',
    re: /\b(stripe|paypal|shopify|woocommerce|crm|hubspot|salesforce|jira|linear[- ]?app|linear\.app|asana|trello|clickup|google calendar|calendars?|invoices?|invoicing|payments?|zendesk|airtable|quickbooks|e-?commerce)\b/,
    tag: /\b(linear|confluence|sales|marketing|accounting)\b/,
  },
  {
    id: 'security', label: 'Security', title: 'Security MCP servers and skills',
    blurb: 'Security testing, vulnerability lookups and code audits.',
    re: /\b(security|pentest(ing|ers?)?|penetration testing|vulnerabilit(y|ies)|cves?|osv|sast|dast|malware|threat|owasp|prompt[- ]injection|red[- ]team(ing)?|exploits?|ctf)\b/,
    tag: /\b(audit|secrets?|firewall)\b/,
  },
  {
    id: 'ai-dev', label: 'Coding agents and dev tools', title: 'Coding agent and developer tool MCP servers and skills',
    blurb: 'Tools that help an agent write, run, review and test code.',
    re: /\b(code[- ]?gen(eration)?|lsp|language[- ]servers?|debugger|debugging|unit tests?|e2e tests?|testing|linters?|refactor(ing)?|sandbox(es|ed)?|code[- ]execution|code[- ]review|code intelligence|codebase)\b/,
    tag: /\b(tests?|terminal|shell|ide|lint)\b/,
  },
];

const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));
export const CATEGORY_IDS = CATEGORIES.map((c) => c.id);
export const categoryById = (id) => BY_ID.get(String(id || '')) || null;

/** The text a repo's categories are read from: `all` (name, description, topics, tool names) and `tags` (name,
 *  topics and tool names only). The name is read as is and with - and _ as spaces, tool names with _ as spaces. */
export function categoryText(it, toolNames = '') {
  const name = String(it?.repo || '').split('/').pop() || '';
  const tools = String(toolNames || '').replace(/_/g, ' ');
  const tags = [name, name.replace(/[-_.]/g, ' '), ...(it?.topics || []), tools].join(' ').toLowerCase();
  return { all: `${tags} ${String(it?.desc || '').toLowerCase()}`, tags };
}

/** The ids of the categories a repo is in, in CATEGORIES order. */
export function categoriesOf(it, toolNames = '') {
  const t = categoryText(it, toolNames);
  return CATEGORIES.filter((c) => c.re.test(t.all) || (c.tag && c.tag.test(t.tags))).map((c) => c.id);
}
