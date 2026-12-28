const multer = require('multer');
const config = require('../config');
const { HttpError } = require('./common');

// Audio restrictions: size cap (multer), MIME allow-list, magic-byte check (file content must really be audio),
// one file only, no other file fields. Duration is capped client-side and re-checked by the AI service.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.audio.maxBytes, files: 1, fields: 8, fieldSize: 2000 },
  fileFilter: (req, file, cb) => {
    const base = String(file.mimetype).split(';')[0].toLowerCase();
    if (!config.audio.allowedMime.includes(base)) return cb(new HttpError(415, 'UNSUPPORTED_MEDIA', 'Only audio files are accepted'));
    cb(null, true);
  },
});

function looksLikeAudio(buf) {
  if (!buf || buf.length < 12) return false;
  const h = buf.subarray(0, 12);
  return (
    (h[0] === 0x1a && h[1] === 0x45 && h[2] === 0xdf && h[3] === 0xa3) ||      // WebM / Matroska
    h.subarray(0, 4).toString() === 'OggS' ||                                    // Ogg
    (h.subarray(0, 4).toString() === 'RIFF' && h.subarray(8, 12).toString() === 'WAVE') || // WAV
    h.subarray(0, 3).toString() === 'ID3' || (h[0] === 0xff && (h[1] & 0xe0) === 0xe0) || // MP3
    h.subarray(4, 8).toString() === 'ftyp'                                       // MP4 / M4A
  );
}

function audioChecked(req, res, next) {
  if (req.file && !looksLikeAudio(req.file.buffer)) return next(new HttpError(415, 'NOT_AUDIO', 'File content is not valid audio'));
  next();
}

module.exports = { upload, audioChecked, looksLikeAudio };
