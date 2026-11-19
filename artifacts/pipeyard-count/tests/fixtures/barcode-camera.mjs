import JsBarcode from 'jsbarcode';
import { itemBarcodeValue, shelfBarcodeValue } from '../../src/lib/barcode-labels.ts';

export function barcodeFrame(kind, id) {
  const label = document.createElement('canvas');
  JsBarcode(label, kind === 'item' ? itemBarcodeValue(id) : shelfBarcodeValue(id), {
    format: 'CODE128', width: 3, height: 180, margin: 40, displayValue: false,
    lineColor: '#000000', background: '#ffffff',
  });
  return label;
}

// Runs inside the fixture browser. The real reader sees full-strength CODE128
// pixels with integer-width bars and the same codes as the app's printed labels.
export function installBarcodeCamera() {
  Object.defineProperty(window, 'BarcodeDetector', { configurable: true, writable: true, value: undefined });
  const camera = window.barcodeCamera = { stops: 0, streams: [], framesRead: 0, denied: true, afterNextFrame: null };
  const getImageData = CanvasRenderingContext2D.prototype.getImageData;
  CanvasRenderingContext2D.prototype.getImageData = function (...args) {
    const pixels = getImageData.apply(this, args);
    camera.framesRead += 1;
    if (camera.afterNextFrame) {
      const after = camera.afterNextFrame;
      camera.afterNextFrame = null;
      // Run after the reader captured these pixels, before it consumes the
      // asynchronous decode. A task after the microtask queue checks the result.
      queueMicrotask(after);
    }
    return pixels;
  };
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
    configurable: true,
    value: async options => {
      if (options.audio !== false) throw new Error('The scanner must not request audio');
      if (camera.denied) throw new DOMException('Fixture denied access', 'NotAllowedError');
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1280, camera.label.width + 80);
      canvas.height = 480;
      const context = canvas.getContext('2d');
      const stream = canvas.captureStream(0);
      const [track] = stream.getTracks();
      camera.streams.push(track);
      const draw = () => {
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(camera.label, Math.floor((canvas.width - camera.label.width) / 2), 100);
        track.requestFrame();
      };
      const timer = setInterval(draw, 65);
      const stop = track.stop.bind(track);
      track.stop = () => { clearInterval(timer); camera.stops += 1; stop(); };
      draw();
      return stream;
    },
  });
  camera.show = async (kind, id) => {
    const { barcodeFrame } = await import('/tests/fixtures/barcode-camera.mjs');
    camera.label = barcodeFrame(kind, id);
    camera.denied = false;
  };
}
