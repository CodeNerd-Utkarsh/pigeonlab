// Encodes PNG screenshots into one optimised GIF (for the README), without ffmpeg.
import { writeFileSync } from 'node:fs';
import gifenc from 'gifenc';
import { PNG } from 'pngjs';

const { GIFEncoder, quantize, applyPalette } = gifenc;

export interface Frame {
  png: Buffer;
  /** How long the frame shows, in ms. */
  delay: number;
}

export function writeGif(path: string, frames: Frame[]): void {
  const gif = GIFEncoder();
  for (const { png, delay } of frames) {
    const { data, width, height } = PNG.sync.read(png);
    const rgba = new Uint8Array(data);
    const palette = quantize(rgba, 256);
    gif.writeFrame(applyPalette(rgba, palette), width, height, { palette, delay });
  }
  gif.finish();
  writeFileSync(path, gif.bytes());
}
