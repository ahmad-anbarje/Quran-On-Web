const fs = require('fs');
const path = require('path');

const NAME = /^(\d+)-([1-9])\.(jpg|webp|png)$/;
const TYPES = { jpg: 'image/jpeg', webp: 'image/webp', png: 'image/png' };

// What the first bytes say the file is; anything else is not kept
function kindOf(bytes) {
    if (bytes.length > 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return 'jpg';
    if (bytes.length > 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'webp';
    if (bytes.length > 8 && bytes.readUInt32BE(0) === 0x89504E47 && bytes.readUInt32BE(4) === 0x0D0A1A0A) return 'png';
    return null;
}

/** Screenshots sent with reports, as files named <report>-<n>.<ext> in one folder. */
function openShots(dir, { keepDays, maxTotal }) {
    fs.mkdirSync(dir, { recursive: true });

    const names = () => fs.readdirSync(dir).filter((name) => NAME.test(name));
    const total = () => names().reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);

    return {
        /** Kept for report [id]; none at all when they would take the folder past its cap. */
        save(id, images) {
            if (!images.length || total() + images.reduce((sum, b) => sum + b.length, 0) > maxTotal) return 0;
            images.forEach((bytes, i) => fs.writeFileSync(path.join(dir, `${id}-${i + 1}.${kindOf(bytes)}`), bytes));
            return images.length;
        },

        /** Every report's screenshot names, by report id. */
        byReport() {
            const out = {};
            for (const name of names().sort()) (out[NAME.exec(name)[1]] ||= []).push(name);
            return out;
        },

        /** The file and its type, or null for a name that is not one of ours. */
        file(name) {
            const match = NAME.exec(name);
            if (!match) return null;
            const full = path.join(dir, name);
            return fs.existsSync(full) ? { path: full, type: TYPES[match[3]] } : null;
        },

        removeFor(ids) {
            const gone = new Set(ids.map(String));
            for (const name of names()) if (gone.has(NAME.exec(name)[1])) fs.rmSync(path.join(dir, name), { force: true });
        },

        // Screens can show more than the problem, so none outlives its time
        expire(now = Date.now()) {
            const before = now - keepDays * 86400_000;
            for (const name of names()) {
                const full = path.join(dir, name);
                if (fs.statSync(full).mtimeMs < before) fs.rmSync(full, { force: true });
            }
        },
    };
}

module.exports = { openShots, kindOf };
