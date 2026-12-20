FROM node:20-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# NEXT_PUBLIC_* dan rewrites dibekukan saat `next build`, jadi harus ada sebelum build.
# BACKEND_URL dipakai sisi server (rewrite /api & /uploads) -> nama service nginx di compose.
ARG NEXT_PUBLIC_API_URL=/api
ARG NEXT_PUBLIC_BACKEND_URL=http://nginx
ARG NEXT_PUBLIC_MQTT_WS_URL=ws://localhost:9001
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_BACKEND_URL=$NEXT_PUBLIC_BACKEND_URL \
    NEXT_PUBLIC_MQTT_WS_URL=$NEXT_PUBLIC_MQTT_WS_URL
RUN npm run build
EXPOSE 3000
CMD ["npm", "start"]
