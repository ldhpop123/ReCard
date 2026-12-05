FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# postinstall(prisma generate)은 스키마를 복사한 뒤 build 단계에서 돌린다.
RUN npm ci --ignore-scripts

# 빌드 단계. compose의 migrate 서비스도 이 단계를 써서 prisma CLI로 마이그레이션한다.
FROM node:20-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate && npm run build

FROM node:20-alpine AS run
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
EXPOSE 3000
CMD ["node", "server.js"]
