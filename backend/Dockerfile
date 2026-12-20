# glibc WAJIB: binary native onnxruntime-node (Phase 4A) hanya tersedia untuk
# glibc — di Alpine/musl gagal load (`ld-linux-x86-64.so.2: No such file`).
# Jangan kembali ke node:*-alpine selama onnxruntime-node dipakai.
FROM node:20-slim

# Prisma needs OpenSSL to run its schema engine; faketime for demo time manipulation
RUN apt-get update && apt-get install -y --no-install-recommends openssl faketime libfaketime && \
    mkdir -p /usr/local/lib/faketime && \
    ln -s /usr/lib/*/faketime/libfaketime.so.1 /usr/local/lib/faketime/libfaketime.so.1 && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma/

RUN npm install

COPY . .

RUN npx prisma generate
RUN npm run build

CMD ["npm", "start"]
