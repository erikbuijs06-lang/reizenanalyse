import { BlobReader, BlobWriter, TextWriter, Uint8ArrayWriter, ZipReader, configure, type FileEntry } from '@zip.js/zip.js'

// Uitpakken gebeurt met de ingebouwde DecompressionStream van de browser; geen aparte workers nodig.
configure({ useWebWorkers: false })

/**
 * Eén bestand uit een zip of uit een map, zonder het meteen te lezen.
 * Zo kunnen we zips van tientallen GB doorzoeken: alleen wat we nodig hebben wordt gelezen.
 */
export interface SourceFile {
  path: string
  size: number
  text(): Promise<string>
  bytes(): Promise<Uint8Array>
  blob(): Promise<Blob>
  /** Alleen het begin van het bestand (genoeg voor EXIF-gegevens). */
  head(n: number): Promise<Blob>
}

export async function listZip(file: File): Promise<SourceFile[]> {
  const reader = new ZipReader(new BlobReader(file))
  const entries = await reader.getEntries()
  return entries
    .filter((e): e is FileEntry => !e.directory)
    .map((e) => ({
      path: e.filename,
      size: e.uncompressedSize,
      text: () => e.getData(new TextWriter()),
      bytes: () => e.getData(new Uint8ArrayWriter()),
      blob: () => e.getData(new BlobWriter()),
      head: async () => e.getData(new BlobWriter()),
    }))
}

export function fromFile(file: File, path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name): SourceFile {
  return {
    path,
    size: file.size,
    text: () => file.text(),
    bytes: async () => new Uint8Array(await file.arrayBuffer()),
    blob: async () => file,
    head: async (n) => file.slice(0, n),
  }
}

/** Alle bestanden uit een mapje dat in de app werd gesleept (Chrome, Edge, Firefox). */
export async function filesFromDrop(items: DataTransferItemList): Promise<File[]> {
  const out: File[] = []
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const f = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej))
      Object.defineProperty(f, 'webkitRelativePath', { value: prefix + f.name })
      out.push(f)
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader()
      // readEntries geeft maximaal ~100 items per keer: blijven lezen tot het leeg is.
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej))
        if (!batch.length) break
        for (const child of batch) await walk(child, `${prefix}${entry.name}/`)
      }
    }
  }
  const entries = Array.from(items).map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e)
  for (const e of entries) await walk(e, '')
  return out
}

export type ZipKind = 'strava' | 'takeout' | 'tracks' | 'maps' | 'unknown'

/** Kijkt in de inhoudsopgave van een zip wat voor export het is. */
export function zipKind(files: SourceFile[]): ZipKind {
  if (files.some((f) => /(^|\/)activities\.csv$/i.test(f.path))) return 'strava'
  // Alleen Google Maps-gegevens (Mijn activiteit → Maps, gelabelde plaatsen), geen foto's
  if (files.some((f) => isMapsFile(f.path)) && !files.some((f) => /\.(jpe?g|png|heic|mp4|mov)$/i.test(f.path))) return 'maps'
  if (files.some((f) => /\.json$/i.test(f.path) && /^Takeout\//i.test(f.path)) || files.some((f) => /supplemental-metadata/i.test(f.path))) return 'takeout'
  // Zip met routebestanden (bijv. een Komoot-export, of tochten van Garmin/Wahoo)
  if (files.some((f) => isTrackFile(f.path))) return 'tracks'
  return 'unknown'
}

/** GPX-, TCX- of FIT-bestand (eventueel gezipt). */
export const isTrackFile = (path: string) => /\.(gpx|tcx|fit)(\.gz)?$/i.test(path)

/** Google Maps-geschiedenis ("Mijn activiteit" → Maps) of gelabelde plaatsen in een Takeout-export. */
export const isMapsActivityFile = (path: string) => /(Mijn activiteit|My Activity)\/Maps\/[^/]*\.json$/i.test(path)
export const isLabeledPlacesFile = (path: string) => /(gelabelde plaatsen|labell?ed places)[^/]*\.json$/i.test(path)
export const isMapsFile = (path: string) => isMapsActivityFile(path) || isLabeledPlacesFile(path)
