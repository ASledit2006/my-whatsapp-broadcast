FROM ghcr.io/puppeteer/puppeteer:22.12.1

# Working directory එක හදමු
WORKDIR /app

# Package ෆයිල් ටික කොපි කරමු
COPY package*.json ./

# Root විදිහට NPM Install කරමු (dependencies ටික ඔක්කොම හැදෙන්න)
USER root
RUN npm ci

# ඉතිරි කෝඩ් ටික සර්වර් එකට කොපි කරමු
COPY . .

# Port එක Open කරමු
EXPOSE 3000

# ඇප් එක Run කරමු
CMD ["node", "server.js"]