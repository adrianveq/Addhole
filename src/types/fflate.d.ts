declare module "fflate" {
  export interface UnzipFileInfo {
    name: string
    size: number
    originalSize: number
  }
  export function strToU8(value: string): Uint8Array
  export function strFromU8(data: Uint8Array): string
  export function unzipSync(
    data: Uint8Array,
    opts?: { filter?: (file: UnzipFileInfo) => boolean }
  ): Record<string, Uint8Array>
  export function zipSync(
    files: Record<string, Uint8Array>,
    options?: { level?: number }
  ): Uint8Array
  export function zlibSync(
    data: Uint8Array,
    options?: { level?: number }
  ): Uint8Array
  export function gzipSync(
    data: Uint8Array,
    options?: { level?: number }
  ): Uint8Array
  export function gunzipSync(data: Uint8Array): Uint8Array
}
