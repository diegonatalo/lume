import sharp from 'sharp'

// libvips keeps recently opened files open in its cache. On Windows that locks
// the user's photos (no rename or delete while the app runs), so it stays off.
sharp.cache(false)

export { sharp }
