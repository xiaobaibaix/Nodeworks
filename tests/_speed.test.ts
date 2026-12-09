import { it } from 'vitest';
import { NodeFS } from '../mcp/node-fs';
import { changedGraphIds, readProject, writeProject } from '../src/model/folder';


it('speed', async () => {
  const fs = new NodeFS('/Volumes/KingstonXS1000Media/workspace/github/Nodeworks-projects02/stellar-factory');
  const t0 = Date.now();
  const p = await readProject(fs);
  console.log('READ_MS', Date.now() - t0, 'graphs', p.graphs.length);
  const pg = p.graphs[0];
  const next = { ...p, graphs: p.graphs.map((g) => (g.id === pg.id ? { ...g, graph: { ...g.graph, nodes: [...g.graph.nodes, { id: 'n_tmp', title: 'tmp', props: {}, ports: [], pos: { x: 0, y: 0 } }] } } : g)) };
  const t1 = Date.now();
  await writeProject(fs, next, { graphs: changedGraphIds(p, next) });
  console.log('INC_WRITE_MS', Date.now() - t1, 'changed', [...(changedGraphIds(p, next) ?? [])].length);
  const t2 = Date.now();
  await writeProject(fs, p);
  console.log('FULL_WRITE_MS', Date.now() - t2);
  const t3 = Date.now();
  await readProject(fs);
  console.log('READ2_MS', Date.now() - t3);
}, 300000);
