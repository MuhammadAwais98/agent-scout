# Deploying AgentScout on scout.solutionwing.pk

## 1. Vercel project
1. vercel.com → Add New → Project → import `agent-scout` from GitHub.
2. Framework preset: **Other**. Leave build, output and install settings empty: `vercel.json` sets them
   (`node scripts/build.mjs`, `dist/`, no install).
3. Environment variable (optional, recommended): `GITHUB_TOKEN`, a fine-grained GitHub token with
   **Public repositories (read-only)** access and no other permissions. It lifts the live "Check a repo" limit from
   60 to 5,000 GitHub calls an hour. The daily data run does not need it (GitHub Actions has its own token).
4. Deploy.

## 2. The subdomain
1. Vercel → the project → Settings → Domains → add `scout.solutionwing.pk`.
2. If solutionwing.pk's DNS is on Vercel, that's all. Otherwise add this record where the DNS is managed:

   | Type | Name | Value |
   |---|---|---|
   | CNAME | `scout` | `cname.vercel-dns.com` |

3. Wait for the certificate (a few minutes), then open https://scout.solutionwing.pk.

If the address is different, set `SITE_URL` (for example `https://radar.example.com`) in Vercel; every link,
the sitemap and the MCP URL follow it.

## 3. The daily run
`.github/workflows/daily.yml` runs at 00:30 UTC (05:30 in Pakistan): collects, checks, commits `data/`, and Vercel
deploys that commit. Run it by hand from Actions → daily → Run workflow.
In a private repo it uses GitHub Actions minutes (about 5–10 a day, inside the free 2,000 a month).

## 4. Check that it works
```bash
curl -s https://scout.solutionwing.pk/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | head -c 300
claude mcp add --transport http agentscout https://scout.solutionwing.pk/mcp
```

## 5. Going public (for stars)
Settings → General → Change visibility → Public. Then:
- submit the server to the official MCP Registry (`server.json`, with `mcp-publisher`),
- open a PR to `punkpeye/awesome-mcp-servers`,
- post the launch (Show HN, r/ClaudeAI, r/mcp, X, LinkedIn) with a screenshot of the code-check page.
