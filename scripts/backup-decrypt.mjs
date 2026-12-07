// Opens a locked backup copy made by backup.mjs (the .bin file inside the "backup" artifact of a Backup workflow run).
// Usage: FIREBASE_SERVICE_ACCOUNT="$(cat key.json)" node backup-decrypt.mjs pot-of-gold-2026-12-08.bin > copy.json
// Needs the same Firebase service account key as the workflow. Never commit the key or the decrypted copy.
import { createDecipheriv, createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
if (!sa.private_key || !process.argv[2]) { console.error('Usage: FIREBASE_SERVICE_ACCOUNT=... node backup-decrypt.mjs file.bin'); process.exit(1); }
const buf = readFileSync(process.argv[2]);
if (buf.subarray(0, 4).toString() !== 'POG1') { console.error('Not a Pot of Gold backup.'); process.exit(1); }
const key = createHash('sha256').update('pot-of-gold-backup:' + sa.private_key).digest();
const d = createDecipheriv('aes-256-gcm', key, buf.subarray(4, 16)); d.setAuthTag(buf.subarray(16, 32));
process.stdout.write(gunzipSync(Buffer.concat([d.update(buf.subarray(32)), d.final()])));
