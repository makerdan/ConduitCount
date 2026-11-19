import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import readerWasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

// Serve the decoder with the app, not the library's default CDN. Camera pixels
// only pass from the local video element to the canvas and WASM decoder.
prepareZXingModule({ overrides: { locateFile: () => readerWasmUrl } });

export function createCode128FrameReader() {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Could not open a canvas for camera decoding');

  return async (video: HTMLVideoElement): Promise<string | undefined> => {
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !width || !height) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    context.drawImage(video, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height);
    const results = await readBarcodes(pixels, { formats: ['Code128'], maxNumberOfSymbols: 1 });
    return results.find(result => result.isValid && result.text)?.text;
  };
}
