// The sample workspace offered on first run (spec §10): a collection, an environment and globals,
// all pointing at the local echo endpoint, so every request works offline.
import { join } from 'node:path';
import { Workspace } from './store.js';
import { WorkspaceError } from './paths.js';
import { stat } from 'node:fs/promises';

export async function createSampleWorkspace(path: string, port: number): Promise<Workspace> {
  if (
    await stat(join(path, 'pigeonlab.json')).then(
      () => true,
      () => false,
    )
  ) {
    throw new WorkspaceError('NOT_EMPTY', 'That folder is already a workspace: open it instead.');
  }
  const ws = await Workspace.open(path, { create: true, name: 'My Workspace' });

  const root = await ws.read('pigeonlab.json');
  await ws.write('pigeonlab.json', {
    ...root.data,
    variables: [{ name: 'name', value: 'pigeon' }],
  });

  await ws.create('environment', '', 'Local', {
    variables: [
      { name: 'baseUrl', value: `http://127.0.0.1:${port}` },
      { name: 'token', value: 'sample-token-123', secret: true },
    ],
  });

  const collection = await ws.create('collection', '', 'Getting started');
  const dir = 'collections/getting-started';
  await ws.write(collection.path, {
    pigeonlab: 1,
    type: 'collection',
    name: 'Getting started',
    description: 'Sample requests to the built-in echo endpoint. They work offline.',
    auth: { type: 'bearer', token: '{{token}}' },
    headers: [{ name: 'X-Client', value: 'PigeonLab sample' }],
  });

  await ws.create('request', dir, '1. Say hello', {
    method: 'GET',
    url: '{{baseUrl}}/echo/hello?name={{name}}',
  });
  await ws.create('request', dir, '2. Create an item (JSON)', {
    method: 'POST',
    url: '{{baseUrl}}/echo/items',
    body: {
      type: 'raw',
      language: 'json',
      text: '{\n  "id": "{{$uuid}}",\n  "name": "Feather duster",\n  "createdAt": "{{$isoDate}}",\n  "quantity": {{$randomInt}}\n}',
    },
  });
  await ws.create('request', dir, '3. Submit a form', {
    method: 'POST',
    url: '{{baseUrl}}/echo/login',
    body: {
      type: 'urlencoded',
      fields: [
        { name: 'username', value: '{{name}}' },
        { name: 'remember', value: 'true' },
      ],
    },
  });
  const folder = await ws.create('folder', dir, 'Auth examples');
  const folderDir = folder.path.slice(0, -'/folder.json'.length);
  await ws.create('request', folderDir, 'Basic auth', {
    method: 'GET',
    url: '{{baseUrl}}/echo/private',
    auth: { type: 'basic', username: '{{name}}', password: '{{token}}' },
  });
  await ws.create('request', folderDir, 'No auth (overrides the collection)', {
    method: 'GET',
    url: '{{baseUrl}}/echo/public',
    auth: { type: 'none' },
  });
  return ws;
}
