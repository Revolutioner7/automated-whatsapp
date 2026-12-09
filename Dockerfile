FROM node:22-slim
WORKDIR /app
COPY package.json ./
COPY src ./src
ENV NODE_ENV=production DB_PATH=/data/citas.db
VOLUME /data
EXPOSE 3000
CMD ["npm", "start"]
