FROM node:22-slim
WORKDIR /app
COPY package.json ./
COPY backend/package.json backend/package-lock.json backend/
COPY frontend/package.json frontend/package-lock.json frontend/
RUN npm ci --prefix backend && npm ci --prefix frontend
COPY . .
RUN npm run build --prefix frontend
ENV NODE_ENV=production
EXPOSE 3001
CMD ["npm", "start", "--prefix", "backend"]
