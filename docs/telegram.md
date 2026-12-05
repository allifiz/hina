# Menjalankan Hina sebagai Bot Telegram

Hina bisa jalan di WhatsApp (Baileys) **atau** Telegram. Semua logika
(persona, memori, mood, reminder, perintah owner, voice note, gambar) sama;
bedanya cuma di "socket". `services/telegram-adapter.js` meniru socket Baileys
di atas Telegram Bot API (long polling), jadi tidak perlu domain, webhook, atau
port terbuka di VPS.

## 1. Buat bot

1. Chat **@BotFather** di Telegram → `/newbot` → ikuti langkahnya.
2. Simpan token yang diberikan (format `123456:ABC-...`).
3. Chat **@userinfobot** untuk tahu user ID Telegram kamu (angka).

## 2. Isi `.env` di VPS

```env
BOT_PLATFORM=telegram
TELEGRAM_BOT_TOKEN=123456:ABC-isi-token-kamu
OWNER_TELEGRAM_ID=123456789
PARTNER_TELEGRAM_ID=
# true = abaikan pesan yang masuk saat bot mati
TELEGRAM_DROP_PENDING_UPDATES=false
```

Konfigurasi AI (9Router, Qwen, dll) tetap sama seperti sebelumnya.

## 3. Jalankan

```bash
git pull && npm install && npm start
```

Kalau berhasil, log menampilkan `Mantap! Bot Telegram (@nama_bot) sudah aktif.`
Tidak ada QR yang perlu discan.

Kalau pakai pm2: `pm2 restart hina --update-env` setelah mengubah `.env`.

## Catatan

- **Owner** di Telegram dikenali hanya dari `OWNER_TELEGRAM_ID` (bukan nomor HP).
  Kalau kosong, perintah owner (`/project`, `/learn`, `/adult`, dll) tidak bisa dipakai.
- Chat ID tersimpan di database sebagai `<user_id>@telegram`, jadi tidak bentrok
  dengan data WhatsApp lama. Perintah owner yang menerima ID angka (mis. `/info 123`)
  otomatis memakai `@telegram`.
- Hanya chat pribadi yang dibalas; grup diabaikan (sama seperti di WhatsApp).
- Satu token hanya boleh dipakai satu proses. Kalau muncul error `409`, ada proses
  lain (mis. instance lama) yang masih jalan dengan token yang sama.
- Batas ukuran file yang bisa didownload bot Telegram: 20 MB.
- Fitur LeadFlow/human takeover berbasis nomor WhatsApp, jadi tidak berlaku di Telegram.
- Mau balik ke WhatsApp: ubah `BOT_PLATFORM=whatsapp` (atau hapus barisnya).
  Mau jalan di dua-duanya sekaligus: jalankan dua proses dari dua folder terpisah,
  masing-masing dengan `.env` (dan `DB_FILE`) sendiri.
