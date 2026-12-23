# AgentScout MCP server over stdio. No dependencies: the code and the data/ snapshot are all it needs.
#   docker build -t agentscout . && docker run -i --rm agentscout
# Optional: -e GITHUB_TOKEN=… gives check_safety a higher GitHub rate limit for repos outside the catalog.
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY lib ./lib
COPY bin ./bin
COPY data ./data
USER node
ENTRYPOINT ["node", "bin/stdio.mjs"]
