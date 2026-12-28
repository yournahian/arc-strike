FROM oven/bun:1
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
# Contract addresses are baked into the website at build time (they are public values).
ARG VITE_ARENA_ADDRESS
ARG VITE_SHOP_ADDRESS
ARG VITE_WAGERS_ADDRESS
ENV VITE_ARENA_ADDRESS=$VITE_ARENA_ADDRESS VITE_SHOP_ADDRESS=$VITE_SHOP_ADDRESS VITE_WAGERS_ADDRESS=$VITE_WAGERS_ADDRESS
RUN bun run build
ENV NODE_ENV=production
EXPOSE 10000
# The score-signing service runs beside the game server when REFEREE_PRIVATE_KEY is set.
CMD ["sh", "-c", "(bun run referee || true) & exec bun run start"]
