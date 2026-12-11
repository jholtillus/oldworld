# Old World container image
FROM node:22-slim

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    UPLOAD_DIR=/uploads

WORKDIR /app
COPY package.json package-lock.json ./
COPY editor ./editor
COPY admin ./admin
# Installs dependencies and builds the editor bundle (postinstall)
RUN npm ci --omit=dev && npm cache clean --force
COPY . .

RUN mkdir -p /data /uploads && chown -R node:node /data /uploads
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:3000/api/timeline').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
