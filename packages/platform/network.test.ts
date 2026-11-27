import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { isLocalRoomServer } from './network';

test('native LAN permission is requested for local servers without treating public hosts as local', () => {
  for (const address of ['http://192.168.2.58:8787', 'http://Tejass-Laptop.local:8787', 'http://10.0.2.2:8787', 'http://172.16.0.2', 'http://localhost:8787', 'http://[::1]:8787', 'http://[fd00::1]:8787']) assert.equal(isLocalRoomServer(address), true, address);
  for (const address of ['https://example.com', 'http://172.32.0.1', 'http://192.169.2.58', 'http://localhost.example.com', 'file:///tmp/test', 'bad address']) assert.equal(isLocalRoomServer(address), false, address);
});
