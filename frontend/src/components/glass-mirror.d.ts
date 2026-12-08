export function createMirror(glass: HTMLElement, host: HTMLElement, pick: () => HTMLElement | null, fail: () => void): () => void
export function lensMap(url: string, width: number, height: number, calm: {
  inset: number; radius: number; blur: number; level: number; strength: number
}, reach: number, xChannel: number, yChannel: number): Promise<string>
export function softKernel(sigma: number): { order: number; matrix: string }
