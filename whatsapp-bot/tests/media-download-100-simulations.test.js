import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDirectMediaKind,
  hasExpectedMediaSignature,
  isSafePublicAddress
} from '../system/mediaSearch.js';

// Deterministic offline simulations: no platform login, cookies, or live downloads.
const publicIPv4 = [
  '1.1.1.1','8.8.8.8','9.9.9.9','23.45.67.89','31.13.71.36',
  '45.33.32.156','64.6.64.6','76.76.2.0','80.80.80.80','93.184.216.34',
  '104.16.132.229','108.177.121.100','142.250.72.14','151.101.1.69','157.240.1.35',
  '162.159.0.1','172.217.0.46','185.199.108.153','199.232.41.10','208.67.222.222',
  '4.2.2.2','13.107.21.200','20.190.128.25','34.117.59.81','52.94.236.248'
].filter(value => !value.includes(' '));
const privateIPv4 = [
  '0.0.0.0','10.0.0.1','127.0.0.1','169.254.1.1','172.16.0.1',
  '172.31.255.254','192.168.1.1','192.0.2.1','198.18.0.1','198.19.0.1',
  '198.51.100.1','203.0.113.1','224.0.0.1','240.0.0.1','100.64.0.1',
  '100.127.255.254','255.255.255.255','127.1.2.3','10.255.255.255','192.168.0.10',
  '172.20.1.2','169.254.10.20','0.1.2.3','224.1.2.3','239.255.255.250'
];

for (let i = 0; i < 25; i++) {
  test('simulation ' + (i + 1) + ': public IPv4 destination is accepted', () => {
    assert.equal(isSafePublicAddress(publicIPv4[i]), true, publicIPv4[i]);
  });
}
for (let i = 0; i < 25; i++) {
  test('simulation ' + (i + 26) + ': private/reserved IPv4 destination is rejected', () => {
    assert.equal(isSafePublicAddress(privateIPv4[i]), false, privateIPv4[i]);
  });
}

const directCases = [
  ['https://cdn.example.org/a.jpg','image/jpeg','image'],
  ['https://cdn.example.org/a.jpeg','application/octet-stream','image'],
  ['https://cdn.example.org/a.png','application/octet-stream','image'],
  ['https://cdn.example.org/a.webp','application/octet-stream','image'],
  ['https://cdn.example.org/a.gif','application/octet-stream','image'],
  ['https://cdn.example.org/a.mp3','audio/mpeg','audio'],
  ['https://cdn.example.org/a.m4a','application/octet-stream','audio'],
  ['https://cdn.example.org/a.aac','application/octet-stream','audio'],
  ['https://cdn.example.org/a.ogg','application/octet-stream','audio'],
  ['https://cdn.example.org/a.wav','application/octet-stream','audio'],
  ['https://cdn.example.org/a.flac','application/octet-stream','audio'],
  ['https://cdn.example.org/a.mp4','video/mp4','video'],
  ['https://cdn.example.org/a.m4v','application/octet-stream','video'],
  ['https://cdn.example.org/a.mov','application/octet-stream','video'],
  ['https://cdn.example.org/a.webm','application/octet-stream','video'],
  ['https://cdn.example.org/a.mkv','application/octet-stream','video'],
  ['https://cdn.example.org/a.bin','video/mp4','video'],
  ['https://cdn.example.org/a.bin','audio/mpeg','audio'],
  ['https://cdn.example.org/a.bin','image/png','image'],
  ['https://cdn.example.org/a.bin','text/html',null],
  ['https://cdn.example.org/a.bin','application/json',null],
  ['https://cdn.example.org/a.bin','application/octet-stream',null],
  ['not a url','video/mp4',null],
  ['https://cdn.example.org/a.svg','image/svg+xml',null],
  ['https://cdn.example.org/a.bin','application/x-msdownload',null]
];
for (let i = 0; i < 25; i++) {
  test('simulation ' + (i + 51) + ': direct media type detection', () => {
    const [url, mime, expected] = directCases[i];
    assert.equal(getDirectMediaKind(url, mime), expected);
  });
}

const signatures = [
  ['video', 'video/mp4', Buffer.from('0000ftypisom')],
  ['video', 'video/webm', Buffer.from([0x1a,0x45,0xdf,0xa3,0,0,0,0])],
  ['audio', 'audio/mpeg', Buffer.from('ID3\x04\x00\x00\x00')],
  ['audio', 'audio/ogg', Buffer.from('OggS0000')],
  ['audio', 'audio/wav', Buffer.from('RIFF0000WAVE')],
  ['audio', 'audio/flac', Buffer.from('fLaC0000')],
  ['audio', 'audio/mp4', Buffer.from('0000ftypM4A ')],
  ['image', 'image/jpeg', Buffer.from([0xff,0xd8,0xff,0xe0,0,0,0,0])],
  ['image', 'image/png', Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])],
  ['image', 'image/gif', Buffer.from('GIF89a00')],
  ['image', 'image/webp', Buffer.from('RIFF0000WEBP')]
];
const invalidSignatures = [
  ['video','video/mp4',Buffer.from('ID3xxxx0')],
  ['video','video/webm',Buffer.from('0000ftyp')],
  ['audio','audio/mpeg',Buffer.from('RIFF0000')],
  ['audio','audio/ogg',Buffer.from('ID3xxxx0')],
  ['audio','audio/wav',Buffer.from('OggS0000')],
  ['audio','audio/flac',Buffer.from('ftypM4A00')],
  ['audio','audio/mp4',Buffer.from('fLaC0000')],
  ['image','image/jpeg',Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])],
  ['image','image/png',Buffer.from('GIF89a00')],
  ['image','image/gif',Buffer.from([0xff,0xd8,0xff,0xe0,0,0,0,0])],
  ['image','image/webp',Buffer.from('PNG00000')]
];
for (let i = 0; i < 25; i++) {
  test('simulation ' + (i + 76) + ': mismatched media signature is rejected', () => {
    const [kind, mime, buffer] = invalidSignatures[i % invalidSignatures.length];
    assert.equal(hasExpectedMediaSignature(buffer, kind, mime), false);
  });
}
