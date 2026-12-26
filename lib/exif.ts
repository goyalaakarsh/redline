export interface ExifMetadata {
  hasMetadata: boolean;
  hasGps: boolean;
  cameraMake?: string;
  cameraModel?: string;
  software?: string;
  dateTime?: string;
  orientation?: number;
  gpsLat?: number;
  gpsLng?: number;
  extraTags: Array<{ label: string; value: string }>;
}

const EMPTY_METADATA: ExifMetadata = {
  hasMetadata: false,
  hasGps: false,
  extraTags: [],
};

function readString(view: DataView, start: number, length: number): string {
  let out = '';
  const end = Math.min(view.byteLength, start + length);
  for (let i = start; i < end; i++) {
    const code = view.getUint8(i);
    if (code === 0) break;
    if (code >= 32 && code <= 126) {
      out += String.fromCharCode(code);
    }
  }
  return out.trim();
}

function readRational(
  view: DataView,
  offset: number,
  littleEndian: boolean
): number {
  if (offset + 8 > view.byteLength) return 0;
  const num = view.getUint32(offset, littleEndian);
  const den = view.getUint32(offset + 4, littleEndian);
  return den === 0 ? 0 : num / den;
}

function readIfdEntries(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean
): Map<number, { type: number; count: number; valueOffset: number }> {
  const map = new Map<
    number,
    { type: number; count: number; valueOffset: number }
  >();
  const dirStart = tiffStart + ifdOffset;
  if (dirStart + 2 > view.byteLength) return map;
  const count = view.getUint16(dirStart, littleEndian);

  for (let i = 0; i < count; i++) {
    const entryStart = dirStart + 2 + i * 12;
    if (entryStart + 12 > view.byteLength) break;
    const tag = view.getUint16(entryStart, littleEndian);
    const type = view.getUint16(entryStart + 2, littleEndian);
    const valCount = view.getUint32(entryStart + 4, littleEndian);
    const rawValOffset = entryStart + 8;

    // Sizes per TIFF type
    const typeSizes: Record<number, number> = {
      1: 1,
      2: 1,
      3: 2,
      4: 4,
      5: 8,
      7: 1,
      9: 4,
      10: 8,
    };
    const byteSize = (typeSizes[type] ?? 1) * valCount;
    const valueOffset =
      byteSize > 4
        ? tiffStart + view.getUint32(rawValOffset, littleEndian)
        : rawValOffset;

    map.set(tag, { type, count: valCount, valueOffset });
  }
  return map;
}

function parseJpegExif(buffer: ArrayBuffer): ExifMetadata {
  const view = new DataView(buffer);
  if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) {
    return EMPTY_METADATA;
  }

  let offset = 2;
  while (offset + 4 < view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);
    if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS

    const segLength = view.getUint16(offset + 2, false);
    if (segLength < 2) break;

    if (marker === 0xe1 && offset + 10 < view.byteLength) {
      const header = readString(view, offset + 4, 6);
      if (header === 'Exif') {
        const tiffStart = offset + 10;
        if (tiffStart + 8 > view.byteLength) return EMPTY_METADATA;
        const endianMarker = view.getUint16(tiffStart, false);
        const littleEndian = endianMarker === 0x4949;
        const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);

        const ifd0 = readIfdEntries(view, tiffStart, firstIfdOffset, littleEndian);
        const result: ExifMetadata = {
          hasMetadata: false,
          hasGps: false,
          extraTags: [],
        };

        const getStr = (
          entries: Map<number, { type: number; count: number; valueOffset: number }>,
          tag: number
        ) => {
          const entry = entries.get(tag);
          if (!entry) return undefined;
          const str = readString(view, entry.valueOffset, entry.count);
          return str || undefined;
        };

        result.cameraMake = getStr(ifd0, 0x010f);
        result.cameraModel = getStr(ifd0, 0x0110);
        result.software = getStr(ifd0, 0x0131);
        result.dateTime = getStr(ifd0, 0x0132);

        const orientEntry = ifd0.get(0x0112);
        if (orientEntry && orientEntry.valueOffset + 2 <= view.byteLength) {
          result.orientation = view.getUint16(
            orientEntry.valueOffset,
            littleEndian
          );
        }

        // Sub-Exif IFD
        const exifPtr = ifd0.get(0x8769);
        if (exifPtr && exifPtr.valueOffset + 4 <= view.byteLength) {
          const exifOffset = view.getUint32(exifPtr.valueOffset, littleEndian);
          const exifIfd = readIfdEntries(view, tiffStart, exifOffset, littleEndian);
          const dtOrig = getStr(exifIfd, 0x9003);
          if (dtOrig) result.dateTime = dtOrig;
          const lens = getStr(exifIfd, 0xa434);
          if (lens) result.extraTags.push({ label: 'Lens', value: lens });
        }

        // GPS IFD
        const gpsPtr = ifd0.get(0x8825);
        if (gpsPtr && gpsPtr.valueOffset + 4 <= view.byteLength) {
          const gpsOffset = view.getUint32(gpsPtr.valueOffset, littleEndian);
          const gpsIfd = readIfdEntries(view, tiffStart, gpsOffset, littleEndian);
          const latRef = getStr(gpsIfd, 0x0001);
          const latEntry = gpsIfd.get(0x0002);
          const lngRef = getStr(gpsIfd, 0x0003);
          const lngEntry = gpsIfd.get(0x0004);

          if (latEntry && lngEntry) {
            const latDeg = readRational(view, latEntry.valueOffset, littleEndian);
            const latMin = readRational(
              view,
              latEntry.valueOffset + 8,
              littleEndian
            );
            const latSec = readRational(
              view,
              latEntry.valueOffset + 16,
              littleEndian
            );
            const lngDeg = readRational(view, lngEntry.valueOffset, littleEndian);
            const lngMin = readRational(
              view,
              lngEntry.valueOffset + 8,
              littleEndian
            );
            const lngSec = readRational(
              view,
              lngEntry.valueOffset + 16,
              littleEndian
            );
            let lat = latDeg + latMin / 60 + latSec / 3600;
            let lng = lngDeg + lngMin / 60 + lngSec / 3600;
            if (latRef === 'S') lat = -lat;
            if (lngRef === 'W') lng = -lng;
            if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
              result.gpsLat = Number(lat.toFixed(6));
              result.gpsLng = Number(lng.toFixed(6));
              result.hasGps = true;
            }
          }
        }

        result.hasMetadata = Boolean(
          result.cameraMake ||
            result.cameraModel ||
            result.software ||
            result.dateTime ||
            result.hasGps ||
            result.extraTags.length > 0
        );
        return result;
      }
    }

    offset += 2 + segLength;
  }

  return EMPTY_METADATA;
}

function parsePngTextChunks(buffer: ArrayBuffer): ExifMetadata {
  const view = new DataView(buffer);
  if (
    view.byteLength < 24 ||
    view.getUint32(0, false) !== 0x89504e47 ||
    view.getUint32(4, false) !== 0x0d0a1a0a
  ) {
    return EMPTY_METADATA;
  }

  const tags: Array<{ label: string; value: string }> = [];
  let offset = 8;

  while (offset + 12 <= view.byteLength) {
    const length = view.getUint32(offset, false);
    const type = readString(view, offset + 4, 4);
    const dataStart = offset + 8;

    if (type === 'tEXt' && length > 0 && dataStart + length <= view.byteLength) {
      let sep = dataStart;
      while (sep < dataStart + length && view.getUint8(sep) !== 0) {
        sep++;
      }
      const key = readString(view, dataStart, sep - dataStart);
      const val = readString(view, sep + 1, dataStart + length - (sep + 1));
      if (key && val && tags.length < 12) {
        tags.push({ label: key, value: val.slice(0, 120) });
      }
    }
    if (type === 'eXIf') {
      tags.push({ label: 'EXIF block', value: `${length} bytes embedded` });
    }
    if (type === 'IEND') break;
    offset += 12 + length;
  }

  return {
    hasMetadata: tags.length > 0,
    hasGps: false,
    extraTags: tags,
  };
}

export async function inspectImageMetadata(file: File): Promise<ExifMetadata> {
  try {
    // Only need the first 256 KB for EXIF/PNG header inspection
    const slice = file.slice(0, Math.min(file.size, 256 * 1024));
    const buffer = await slice.arrayBuffer();
    if (
      file.type === 'image/jpeg' ||
      file.name.toLowerCase().endsWith('.jpg') ||
      file.name.toLowerCase().endsWith('.jpeg')
    ) {
      return parseJpegExif(buffer);
    }
    if (file.type === 'image/png' || file.name.toLowerCase().endsWith('.png')) {
      return parsePngTextChunks(buffer);
    }
    return EMPTY_METADATA;
  } catch {
    return EMPTY_METADATA;
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
