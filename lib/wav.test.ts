// Lancer : node --test lib/wav.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { isWav, mergeWav } from "./wav.ts";

/** WAV PCM 16 bits mono minimal contenant les échantillons donnés. */
function wav(samples: number[]): Buffer {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => data.writeInt16LE(s, i * 2));
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "ascii"); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8, "ascii");
  h.write("fmt ", 12, "ascii"); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36, "ascii"); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

test("assemble les échantillons de plusieurs WAV avec un en-tête cohérent", () => {
  const out = mergeWav([wav([1, 2]), wav([3, 4, 5])]);
  assert.ok(isWav(out));
  assert.equal(out.readUInt32LE(40), 10); // 5 échantillons × 2 octets
  assert.equal(out.readUInt32LE(4), out.length - 8);
  assert.deepEqual([0, 1, 2, 3, 4].map(i => out.readInt16LE(44 + i * 2)), [1, 2, 3, 4, 5]);
});

test("reconnaît un WAV et refuse un MP3", () => {
  assert.ok(isWav(wav([0])));
  assert.equal(isWav(Buffer.from("ID3\u0004\u0000\u0000\u0000\u0000\u0000\u0000")), false);
});
