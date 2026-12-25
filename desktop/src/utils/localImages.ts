export function imageMimeFromPath(path: string) {
  const ext = path.split(/[?#]/, 1)[0].split(".").pop()?.toLowerCase() || "png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "svg") return "image/svg+xml";
  return `image/${ext}`;
}

export function localImageDataUrl(path: string, base64: string) {
  return `data:${imageMimeFromPath(path)};base64,${base64}`;
}

const localImageDataUrlCache = new Map<string, string>();
const LOCAL_IMAGE_CACHE_LIMIT = 160;
/** Full-resolution screenshots are large; bound the cache by characters as well as entries. */
const LOCAL_IMAGE_CACHE_MAX_CHARS = 32 * 1024 * 1024;
let localImageCacheChars = 0;

export function getCachedLocalImageDataUrl(path: string, cacheKey = path) {
  return localImageDataUrlCache.get(cacheKey) ?? null;
}

function removeCachedLocalImage(cacheKey: string) {
  const existing = localImageDataUrlCache.get(cacheKey);
  if (existing === undefined) return;
  localImageDataUrlCache.delete(cacheKey);
  localImageCacheChars = Math.max(0, localImageCacheChars - existing.length);
}

export function cacheLocalImageDataUrl(path: string, base64: string, cacheKey = path) {
  const dataUrl = localImageDataUrl(path, base64);
  removeCachedLocalImage(cacheKey);
  localImageDataUrlCache.set(cacheKey, dataUrl);
  localImageCacheChars += dataUrl.length;

  while (
    localImageDataUrlCache.size > LOCAL_IMAGE_CACHE_LIMIT ||
    localImageCacheChars > LOCAL_IMAGE_CACHE_MAX_CHARS
  ) {
    const oldestKey = localImageDataUrlCache.keys().next().value;
    if (!oldestKey) break;
    removeCachedLocalImage(oldestKey);
  }

  return dataUrl;
}
