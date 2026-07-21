import { beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../src/server.js';
import { MapStore } from '../src/store.js';

const SAMPLE = `
Climate science studies temperature trends. Temperature data shows warming climate.
Climate models predict temperature rise. Warming trends alarm climate scientists.

Financial markets trade complex derivatives. Derivatives pricing uses market volatility.
Market traders hedge derivative positions. Volatility affects market pricing daily.
`;

async function connectedClient() {
  const store = new MapStore(null); // in-memory for tests
  const server = createServer(store);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return { client, store };
}

function textOf(result: Awaited<ReturnType<Client['callTool']>>): string {
  const content = result.content as { type: string; text?: string }[];
  return content.map((c) => c.text ?? '').join('\n');
}

describe('reasoning-maps MCP server (end to end)', () => {
  let client: Client;

  beforeEach(async () => {
    ({ client } = await connectedClient());
  });

  it('lists all tools', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'add_thoughts',
      'analyze_text',
      'compare_maps',
      'delete_map',
      'detect_blind_spots',
      'diagnose_reasoning',
      'find_gaps',
      'generate_questions',
      'get_map',
      'key_concepts',
      'list_maps',
      'log_prompt',
    ]);
  });

  it('analyze_text builds a map and reports structure', async () => {
    const result = await client.callTool({
      name: 'analyze_text',
      arguments: { text: SAMPLE, map_id: 'demo' },
    });
    const text = textOf(result);
    expect(text).toContain('Reasoning map: demo');
    expect(text).toContain('Topical clusters');
    expect(text).toContain('Discourse structure');
  });

  it('supports the full analysis workflow on one map', async () => {
    await client.callTool({
      name: 'analyze_text',
      arguments: { text: SAMPLE, map_id: 'work' },
    });

    for (const name of [
      'find_gaps',
      'detect_blind_spots',
      'generate_questions',
      'key_concepts',
      'diagnose_reasoning',
    ]) {
      const result = await client.callTool({
        name,
        arguments: { map_id: 'work' },
      });
      expect(result.isError ?? false).toBe(false);
      expect(textOf(result).length).toBeGreaterThan(20);
    }
  });

  it('add_thoughts grows an existing map', async () => {
    await client.callTool({
      name: 'analyze_text',
      arguments: { text: 'Alpha beta gamma.', map_id: 'grow' },
    });
    const result = await client.callTool({
      name: 'add_thoughts',
      arguments: { text: 'Gamma delta epsilon.', map_id: 'grow' },
    });
    expect(textOf(result)).toContain('Added 1 sentence(s)');
  });

  it('get_map exports json with nodes, edges and clusters', async () => {
    await client.callTool({
      name: 'analyze_text',
      arguments: { text: SAMPLE, map_id: 'json-map' },
    });
    const result = await client.callTool({
      name: 'get_map',
      arguments: { map_id: 'json-map', format: 'json' },
    });
    const parsed = JSON.parse(textOf(result));
    expect(parsed.map_id).toBe('json-map');
    expect(parsed.nodes.length).toBeGreaterThan(5);
    expect(parsed.edges.length).toBeGreaterThan(5);
    expect(parsed.nodes[0]).toHaveProperty('betweenness');
  });

  it('get_map exports a mermaid diagram', async () => {
    await client.callTool({
      name: 'analyze_text',
      arguments: { text: SAMPLE, map_id: 'mmd' },
    });
    const result = await client.callTool({
      name: 'get_map',
      arguments: { map_id: 'mmd', format: 'mermaid' },
    });
    expect(textOf(result)).toContain('```mermaid');
    expect(textOf(result)).toContain('graph TD');
  });

  it('compare_maps reports overlap between maps', async () => {
    await client.callTool({
      name: 'analyze_text',
      arguments: { text: 'Climate warming temperature science.', map_id: 'a' },
    });
    await client.callTool({
      name: 'analyze_text',
      arguments: { text: 'Climate policy carbon regulation.', map_id: 'b' },
    });
    const result = await client.callTool({
      name: 'compare_maps',
      arguments: { map_a: 'a', map_b: 'b' },
    });
    expect(textOf(result)).toContain('Conceptual overlap');
  });

  it('list_maps and delete_map manage the registry', async () => {
    await client.callTool({
      name: 'analyze_text',
      arguments: { text: 'Some concept text.', map_id: 'temp' },
    });
    let result = await client.callTool({ name: 'list_maps', arguments: {} });
    expect(textOf(result)).toContain('temp');

    result = await client.callTool({
      name: 'delete_map',
      arguments: { map_id: 'temp' },
    });
    expect(textOf(result)).toContain('Deleted');

    result = await client.callTool({ name: 'list_maps', arguments: {} });
    expect(textOf(result)).not.toContain('temp');
  });

  it('returns a helpful error for unknown maps', async () => {
    const result = await client.callTool({
      name: 'find_gaps',
      arguments: { map_id: 'nope' },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('No reasoning map named "nope"');
  });

  it('exposes the think-with-map prompt', async () => {
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toContain('think-with-map');
    const prompt = await client.getPrompt({
      name: 'think-with-map',
      arguments: { problem: 'How to scale a team?' },
    });
    const first = prompt.messages[0]!;
    expect(first.content.type).toBe('text');
    expect((first.content as { text: string }).text).toContain(
      'How to scale a team?',
    );
  });
});
