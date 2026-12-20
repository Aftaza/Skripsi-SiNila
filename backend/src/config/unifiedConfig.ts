import dotenv from 'dotenv';

dotenv.config();

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '3000', 10),
  db: {
    url: process.env.DATABASE_URL || '',
  },
  mqtt: {
    url: process.env.MQTT_BROKER_URL || 'mqtt://localhost:1883',
    username: process.env.MQTT_USERNAME || undefined,
    password: process.env.MQTT_PASSWORD || undefined,
  },
  auth: {
    // Fail-closed: TIDAK ada fallback hardcoded. Secret default yang tertulis di source
    // publik membuat siapa pun bisa menempa JWT dan menguasai semua endpoint kontrol
    // (valve, feeder, pompa) bila JWT_SECRET lupa di-set saat deploy.
    jwtSecret: (() => {
      const s = process.env.JWT_SECRET;
      if (!s) throw new Error('JWT_SECRET wajib di-set (lihat .env.example) — server menolak start tanpa itu');
      return s;
    })(),
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '24h',
  },
  ota: {
    firmwareDir: process.env.FIRMWARE_DIR || '/app/firmware/bin',
  },
};
