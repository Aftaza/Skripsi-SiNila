# Dokumentasi Node 3 Data Collection (node3-data-cam)

Dokumen ini menjelaskan varian firmware khusus `node3-data-cam` yang dirancang untuk pengumpulan dataset pelatihan model AI (Appetite & Leftover) dengan integrasi metadata otomatis dari Node 1.

---

## 1. Konsep Kerja

Berbeda dengan firmware standar, `node3-data-cam` melakukan sinkronisasi data antar-node secara lokal melalui broker MQTT untuk mendapatkan konteks kualitas air saat pengambilan gambar.

1.  **Subscription Lokal:** Node 3 berlangganan topik `sinila/node1/telemetry`.
2.  **Telemetry Caching:** Setiap kali Node 1 mengirim data (pH, Suhu), Node 3 menyimpannya di memori RAM.
3.  **Snapshot Trigger:** Saat user menekan tombol "Snapshot" di dashboard:
    *   Backend mengirim MQTT command ke Node 3.
    *   Node 3 menyalakan LED IR (200ms) dan mengambil foto JPEG.
    *   Node 3 mengambil data pH dan Suhu terbaru dari cache.
4.  **Multipart Upload:** Node 3 mengirimkan file gambar sekaligus field metadata (`ph_value`, `temperature_value`) ke backend via HTTP POST.

---

## 2. Integrasi Backend

Backend telah diperbarui untuk mendukung penyimpanan metadata dataset ini:

### Database (Prisma)
Tabel `SnapshotRecord` kini memiliki kolom tambahan:
- `ph_value` (Float, optional)
- `temperature_value` (Float, optional)

### API Endpoint
**`POST /api/snapshot/upload`**
- Menerima metadata melalui form-data:
    - `file`: (Binary JPEG)
    - `node_id`: "node3"
    - `mode`: "DAY" / "NIGHT"
    - `ph_value`: (Nilai dari Node 1)
    - `temperature_value`: (Nilai dari Node 1)

---

## 3. Panduan Dashboard Frontend

Untuk mengimplementasikan fitur koleksi dataset ini di frontend, ikuti panduan berikut:

### A. UI Trigger
Tambahkan tombol **"Collect Dataset"** atau gunakan tombol **"Snapshot"** yang sudah ada. 

```javascript
// Contoh pemanggilan API via Dashboard
const triggerSnapshot = async (sessionId) => {
  await axios.post('/api/control/vision/snapshot', {
    nodeId: 'node3',
    session_id: sessionId // Gunakan UUID unik untuk setiap snapshot
  });
};
```

### B. Monitoring Upload
Frontend harus mendengarkan WebSocket pada topik `sinila/node3/snapshot/done`.

```javascript
mqttClient.subscribe('sinila/node3/snapshot/done', (topic, message) => {
  const status = JSON.parse(message);
  if (status.status === 'uploaded') {
    toast.success('Dataset berhasil dikoleksi!');
    refreshGallery(); // Refresh daftar foto
  }
});
```

### C. Galeri Dataset
Tampilkan metadata pH dan Suhu di bawah setiap foto pada galeri snapshot agar user bisa melakukan validasi data sebelum digunakan untuk training.

```jsx
// Komponen Galeri
<div className="snapshot-card">
  <img src={`/uploads/snapshots/${item.filename}`} />
  <div className="metadata">
    <span>pH: {item.phValue || 'N/A'}</span>
    <span>Suhu: {item.temperatureValue || 'N/A'} °C</span>
  </div>
</div>
```

---

## 4. Cara Penggunaan (Deployment)

1.  **Node 1:** Pastikan Node 1 menyala dan mengirim telemetry secara normal.
2.  **Node 3:** Flash firmware dari folder `firmware/node3-camera/node3-data-cam/`.
3.  **Backend:** Jalankan `npx prisma db push` untuk memastikan kolom database baru tersedia.
4.  **Verifikasi:** Cek log serial Node 3. Anda akan melihat log:
    `[Snapshot] Data upload OK (pH: 7.20, Temp: 28.50)` 
    saat perintah snapshot dijalankan.

---

## 5. Keamanan & Thermal
- **LED IR Safety:** LED IR hanya menyala selama 200ms-500ms per snapshot. Jangan melakukan trigger snapshot secara terus-menerus (bulk) tanpa jeda minimal 2 detik untuk menjaga keawetan LED.
- **Memory:** ESP32-CAM memiliki RAM terbatas. Metadata dikirim dalam satu request Multipart untuk efisiensi koneksi.
