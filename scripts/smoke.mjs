import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
  command: 'node',
  args: ['dist/index.js'],
});
const client = new Client({ name: 'smoke', version: '1.0.0' });
await client.connect(transport);

const { tools } = await client.listTools();
console.log('TOOLS:', tools.map((t) => t.name).join(', '));

const analyzed = await client.callTool({
  name: 'analyze_text',
  arguments: {
    map_id: 'smoke',
    text: `Artificial intelligence transforms software development. AI models write code and review code quality. Developers guide AI models with careful prompts.

Software teams need trust and communication. Team culture shapes communication quality. Trust grows through shared understanding between developers.

Regulation of artificial intelligence lags behind AI capability. Policy makers struggle with AI regulation complexity.`,
  },
});
console.log('\n=== analyze_text ===\n' + analyzed.content[0].text);

const gaps = await client.callTool({ name: 'find_gaps', arguments: { map_id: 'smoke' } });
console.log('\n=== find_gaps ===\n' + gaps.content[0].text);

const questions = await client.callTool({ name: 'generate_questions', arguments: { map_id: 'smoke' } });
console.log('\n=== generate_questions ===\n' + questions.content[0].text.slice(0, 900));

await client.close();
