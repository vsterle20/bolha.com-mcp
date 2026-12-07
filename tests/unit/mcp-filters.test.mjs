import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createBolhaMcpServer } from '../../dist/mcp/server.js';

const emptyPage = { totalCount: 0, totalPages: 0, page: 1, listings: [], url: 'https://www.bolha.com/' };

test('MCP search and browse forward safe category filters and reject invalid inputs', async (t) => {
  const calls = [];
  const stub = {
    search: async (options) => { calls.push(['search', options]); return emptyPage; },
    browseCategory: async (category, options) => { calls.push(['browse', category, options]); return emptyPage; },
  };
  const server = createBolhaMcpServer(stub);
  const client = new Client({ name: 'test', version: '1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  t.after(async () => { await client.close(); await server.close(); });
  const call = (name, args) => client.callTool({ name, arguments: args });
  const filters = { 'yearManufactured[min]': 2020, fuel: ['diesel', 'electric'], automatic: true };
  let result = await call('bolha_search', { query: 'auto', categoryId: 7, minPrice: 5000, extraParams: filters });
  assert.ok(!result.isError, JSON.stringify(result));
  assert.deepEqual(calls.pop(), ['search', { query: 'auto', categoryId: 7, priceMin: 5000, extraParams: filters }]);
  result = await call('bolha_browse_category', { category: 'avto-oglasi', region: 'koroska', sort: 'cheap', extraParams: filters });
  assert.ok(!result.isError, JSON.stringify(result));
  assert.deepEqual(calls.pop(), ['browse', 'avto-oglasi', { region: 'koroska', sort: 'cheap', extraParams: filters }]);

  const invalid = [
    { 'price[min]': 1 }, { 'condition[used]': 1 }, { sort: 'new' }, { page: 2 },
    { keywords: 'override' }, { categoryId: 1 }, { 'geo[lat]': 1 }, { adsWithImages: true },
    { 'PRICE[max]': 1 }, { constructor: 'bad' }, { 'bad&sort': 'new' }, { 'foo[]': 'x' },
    { mileage: { min: 1 } }, { mileage: [] }, { mileage: '' }, { mileage: [''] },
    { mileage: 'x'.repeat(501) }, { mileage: Array(51).fill('x') },
    Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`filter${i}`, 'x'])),
  ];
  for (const tool of ['bolha_search', 'bolha_browse_category']) {
    for (const extraParams of invalid) {
      const args = tool === 'bolha_search' ? { query: 'auto', extraParams } : { category: 'avto-oglasi', extraParams };
      let protocolError;
      try { result = await call(tool, args); } catch (error) { protocolError = error; }
      if (protocolError) assert.match(String(protocolError), /invalid|validation|arguments/i);
      else assert.equal(result.isError, true, `accepted ${JSON.stringify(extraParams)}`);
      assert.equal(calls.length, 0, 'invalid input reached the core client');
    }
  }
});
