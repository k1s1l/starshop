FROM node:22-alpine
WORKDIR /app/bot
COPY bot/package.json bot/package-lock.json ./
RUN npm ci --omit=dev
# Prices are read from the site's own files
COPY config.js products.js /app/
COPY bot/src ./src
COPY bot/app ./app
ENV DATA_DIR=/data NODE_ENV=production
CMD ["node", "--disable-warning=ExperimentalWarning", "src/index.js"]
