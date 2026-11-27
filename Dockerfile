FROM node:22-alpine

WORKDIR /app

# Install pnpm
RUN npm install -g pnpm

# Copy workspace configuration and dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY apps/vendor-bot/package.json ./apps/vendor-bot/
COPY packages/ai/package.json ./packages/ai/
COPY packages/database/package.json ./packages/database/
COPY packages/shared/package.json ./packages/shared/

# Install dependencies
RUN pnpm install --no-frozen-lockfile

# Copy source code
COPY . .

# Run bot (and vendor-bot if VENDOR_BOT_TOKEN is configured)
CMD ["sh", "-c", "if [ -n \"$VENDOR_BOT_TOKEN\" ]; then npx tsx apps/vendor-bot/src/index.ts & fi; exec npx tsx apps/api/src/index.ts"]

