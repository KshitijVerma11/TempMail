FROM node:20-alpine

WORKDIR /app

# Copy package manifests first for layer caching
COPY package*.json ./

# Install production dependencies (build sqlite3 native bindings if needed, then strip build deps)
RUN apk add --no-cache --virtual .build-deps python3 make g++ \
  && if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi \
  && apk del .build-deps

# Copy application files
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public

# Ensure writable data directory for non-root node user
RUN mkdir -p /app/data && chown -R node:node /app

ENV NODE_ENV=production
ENV PORT=3000
ENV SMTP_PORT=2525
ENV SMTP_HOST=0.0.0.0
ENV DB_PATH=/app/data/mailbox.db

USER node

# Expose Web Interface (3000) and non-root SMTP Port (2525)
EXPOSE 3000
EXPOSE 2525

VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
