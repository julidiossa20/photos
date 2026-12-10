import { crc32, deflateRawSync } from 'node:zlib';

type Item = {
  path: string;
  data?: string | Buffer;
  type?: number;
  wrongCrc?: boolean;
  deflate?: boolean;
};

export function zipFixture(items: Item[]) {
  const contents: Buffer[] = [];
  const headers: Buffer[] = [];
  let offset = 0;
  for (const item of items) {
    const name = Buffer.from(item.path);
    const data =
      typeof item.data === 'string' || item.data === undefined
        ? Buffer.from(item.data ?? 'synthetic')
        : item.data;
    const crc = item.wrongCrc ? 0 : crc32(data);
    const stored = item.deflate ? deflateRawSync(data) : data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(item.deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(stored.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(0x0314, 4);
    local.copy(central, 6, 4, 28);
    central.writeUInt32LE(((item.type ?? 0x8000) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    contents.push(local, name, stored);
    headers.push(central, name);
    offset += local.length + name.length + stored.length;
  }
  const central = Buffer.concat(headers);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(items.length, 8);
  end.writeUInt16LE(items.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...contents, central, end]);
}
