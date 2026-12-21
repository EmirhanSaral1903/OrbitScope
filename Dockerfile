FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv curl ca-certificates build-essential gfortran && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements-science.txt requirements-triceratops.txt ./
RUN python3 -m venv .venv && .venv/bin/pip install --no-cache-dir -r requirements-science.txt && \
    python3 -m venv .venv-triceratops && .venv-triceratops/bin/pip install --no-cache-dir -r requirements-triceratops.txt
COPY --chown=node:node . .
RUN mkdir -p /var/lib/orbitscope/cache /var/lib/orbitscope/data && ln -s /var/lib/orbitscope/cache /app/.cache && \
    chown -R node:node /var/lib/orbitscope /app/data
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 ORBITSCOPE_PUBLIC=1 \
    ORBITSCOPE_STATE_PATH=/var/lib/orbitscope/data/workspace.json \
    ORBITSCOPE_AUTONOMY_PATH=/var/lib/orbitscope/data/autonomy.json \
    ORBITSCOPE_CAMPAIGN4_DIR=/var/lib/orbitscope/cache/campaign4
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
