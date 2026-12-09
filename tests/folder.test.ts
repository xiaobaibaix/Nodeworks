import { describe, expect, it } from 'vitest';
import { MemoryFS } from '../src/fs/memory';
import { joinPath } from '../src/fs/types';
import { changedGraphIds, graphDirName, graphLevelFolder, nodeDirName, readProject, resourceFileName, writeNodeDir, writeProject } from '../src/model/folder';
import { RESOURCES_DIR } from '../src/model/folder';
import { addFolder, addGraph, projectFromGraph } from '../src/model/project';
import { normalizeStyle } from '../src/model/style';
import type { Graph, UnitNode } from '../src/model/types';

function node(id: string, title: string, extra: Partial<UnitNode> = {}): UnitNode {
  return {
    id,
    title,
    props: {},
    ports: [
      { id: `${id}_in`, dir: 'in', label: '入', capacity: 'one' },
      { id: `${id}_out`, dir: 'out', label: '出', capacity: 'many' },
    ],
    pos: { x: 10, y: 20 },
    ...extra,
  };
}

function graph(): Graph {
  const ore = node('n_ore', '钛矿');
  const ingot = node('n_ingot', '钛锭', {
    resources: [
      { id: 'r1', type: 'image', label: '图标', path: 'assets/icon_ti.png' },
    ],
  });
  const line: UnitNode = node('n_line', '冶炼产线', {
    subgraph: {
      version: 1,
      kinds: {},
      nodes: [node('n_inner', '冶炼炉')],
      edges: [],
    },
    subgraphMap: { n_line_in: { node: 'n_inner', port: 'n_inner_in' } },
  });
  return {
    version: 1,
    kinds: { item: { name: '物品' } },
    nodes: [ore, ingot, line],
    edges: [
      {
        id: 'e1',
        from: { node: 'n_ore', port: 'n_ore_out' },
        to: { node: 'n_ingot', port: 'n_ingot_in' },
        label: '2 : 1',
      },
    ],
  };
}

function project() {
  return projectFromGraph(graph(), '主图');
}

describe('目录项目：扫描与序列化', () => {
  it('写出的目录结构可读回，保留节点、连线、子图与资源', async () => {
    const fs = new MemoryFS();
    const doc = project();
    await writeProject(fs, doc);
    const back = await readProject(fs);

    expect(back.active).toBe(doc.active);
    expect(back.graphs).toHaveLength(1);
    const g = back.graphs[0].graph;
    expect(g.nodes.map((n) => n.id)).toEqual(['n_ore', 'n_ingot', 'n_line']);
    expect(g.edges).toHaveLength(1);
    expect(g.edges[0].label).toBe('2 : 1');
    const line = g.nodes.find((n) => n.id === 'n_line')!;
    expect(line.subgraph?.nodes.map((n) => n.id)).toEqual(['n_inner']);
    expect(line.subgraphMap?.n_line_in).toEqual({ node: 'n_inner', port: 'n_inner_in' });
    expect(g.nodes.find((n) => n.id === 'n_ingot')!.resources?.[0].label).toBe('图标');
    expect(g.kinds.item.name).toBe('物品');
  });

  it('changedGraphIds 只标出内容变过的图', async () => {
    const doc = project();
    doc.graphs.push({ ...doc.graphs[0], id: 'g2', name: '第二张' });
    const next = { ...doc, graphs: doc.graphs.map((pg) => (pg.id === 'g2' ? { ...pg, name: '改名' } : pg)) };
    const changed = changedGraphIds(doc, next);
    expect([...(changed ?? [])]).toEqual(['g2']);
    expect(changedGraphIds(null, next)).toBeUndefined();
  });

  it('每张图的端口方向随 project.json 写出并读回', async () => {
    const fs = new MemoryFS();
    const doc = project();
    doc.graphs[0] = { ...doc.graphs[0], portDir: 'vertical', edgeStyle: 'straight' };
    await writeProject(fs, doc);
    const back = await readProject(fs);
    expect(back.graphs[0].portDir).toBe('vertical');
    expect(back.graphs[0].edgeStyle).toBe('straight');
  });

  it('提供 readResource 时把资源字节写进节点 resources/ 并记录 file', async () => {
    const fs = new MemoryFS();
    const doc = project();
    const bytes = new Uint8Array([1, 2, 3, 4]);
    await writeProject(fs, doc, {
      readResource: async (node, resource) =>
        node.id === 'n_ingot' && resource.id === 'r1' ? bytes : null,
    });

    const back = await readProject(fs);
    const res = back.graphs[0].graph.nodes.find((n) => n.id === 'n_ingot')!.resources![0];
    expect(res.file).toMatch(/^resources\//);
    expect(res.file!.endsWith('.png')).toBe(true);
    const gdir = joinPath(graphLevelFolder(doc.graphs[0].level), graphDirName('主图', doc.active));
    const ndir = nodeDirName({ id: 'n_ingot', title: '钛锭' });
    const saved = await fs.readBytes(joinPath('graphs', gdir, 'nodes', ndir, res.file!));
    expect([...(saved ?? [])]).toEqual([1, 2, 3, 4]);
  });

  it('不提供 readResource 时只写 JSON，不创建 resources/', async () => {
    const fs = new MemoryFS();
    const doc = project();
    await writeProject(fs, doc);
    const gdir = joinPath(graphLevelFolder(doc.graphs[0].level), graphDirName('主图', doc.active));
    const ndir = nodeDirName({ id: 'n_ingot', title: '钛锭' });
    expect(await fs.exists(joinPath('graphs', gdir, 'nodes', ndir, 'resources'))).toBe(false);
  });

  it('按 node.json / graph.json 落在人可读的文件夹里', async () => {
    const fs = new MemoryFS();
    const doc = project();
    await writeProject(fs, doc);
    const gdir = joinPath('graphs', graphLevelFolder(doc.graphs[0].level), graphDirName('主图', doc.active));
    expect(await fs.exists('project.json')).toBe(true);
    expect(await fs.exists(`${gdir}/graph.json`)).toBe(true);
    expect(await fs.exists(`${gdir}/nodes/${nodeDirName({ id: 'n_ore', title: '钛矿' })}/node.json`)).toBe(true);
    expect(await fs.exists(`${gdir}/nodes/${nodeDirName({ id: 'n_line', title: '冶炼产线' })}/subgraph/graph.json`)).toBe(true);
  });

  it('图按层级放进 graphs/<层级文件夹>，改层级会迁移目录', async () => {
    const fs = new MemoryFS();
    const doc = project();
    doc.graphs[0].level = 2;
    await writeProject(fs, doc);
    const nested = joinPath('graphs', '二级产物', graphDirName('主图', doc.active));
    expect(await fs.exists(joinPath(nested, 'graph.json'))).toBe(true);

    doc.graphs[0].level = 4;
    await writeProject(fs, doc);
    expect(await fs.exists(nested)).toBe(false);
    expect(await fs.exists(joinPath('graphs', '四级产物', graphDirName('主图', doc.active), 'graph.json'))).toBe(true);
  });

  it('重命名节点会改文件夹名并清掉旧的', async () => {
    const fs = new MemoryFS();
    const doc = project();
    await writeProject(fs, doc);
    const gdir = joinPath('graphs', graphLevelFolder(doc.graphs[0].level), graphDirName('主图', doc.active));
    const oldDir = `${gdir}/nodes/${nodeDirName({ id: 'n_ore', title: '钛矿' })}`;

    const renamed = projectFromGraph({
      ...graph(),
      nodes: graph().nodes.map((n) => (n.id === 'n_ore' ? { ...n, title: '铁矿石' } : n)),
    }, '主图');
    await writeProject(fs, renamed);
    const newGdir = joinPath('graphs', graphLevelFolder(renamed.graphs[0].level), graphDirName('主图', renamed.active));

    expect(await fs.exists(oldDir)).toBe(false);
    expect(await fs.exists(`${newGdir}/nodes/${nodeDirName({ id: 'n_ore', title: '铁矿石' })}/node.json`)).toBe(true);
  });

  it('删除节点/图会清掉对应文件夹', async () => {
    const fs = new MemoryFS();
    const doc = project();
    await writeProject(fs, doc);
    const gdir = joinPath('graphs', graphLevelFolder(doc.graphs[0].level), graphDirName('主图', doc.active));

    const trimmed = projectFromGraph({
      ...graph(),
      nodes: graph().nodes.filter((n) => n.id !== 'n_ingot'),
    }, '主图');
    await writeProject(fs, trimmed);
    expect(await fs.exists(`${gdir}/nodes/${nodeDirName({ id: 'n_ingot', title: '钛锭' })}`)).toBe(false);

    const other = projectFromGraph(graph(), '副图');
    await writeProject(fs, other);
    expect(await fs.exists(joinPath('graphs', graphLevelFolder(doc.graphs[0].level), graphDirName('主图', doc.active)))).toBe(false);
    expect((await readProject(fs)).graphs[0].name).toBe('副图');
  });

  it('手工改文件夹名不影响读取（id 以 node.json 为准）', async () => {
    const fs = new MemoryFS();
    const doc = project();
    await writeProject(fs, doc);
    const gdir = joinPath('graphs', graphLevelFolder(doc.graphs[0].level), graphDirName('主图', doc.active));
    const oldPath = `${gdir}/nodes/${nodeDirName({ id: 'n_ore', title: '钛矿' })}`;
    const text = await fs.readText(`${oldPath}/node.json`);
    await fs.writeText(`${gdir}/nodes/随便改的名字__n_ore/node.json`, text ?? '');
    await fs.remove(oldPath);

    const back = await readProject(fs);
    expect(back.graphs[0].graph.nodes.map((n) => n.id)).toContain('n_ore');
  });

  it('资源项的视图文件也落进 resources/ 并能读回', async () => {
    const fs = new MemoryFS();
    const doc = project();
    const ingot = doc.graphs[0].graph.nodes.find((n) => n.id === 'n_ingot')!;
    ingot.resources![0].views = [
      { id: 'v1', type: 'image', label: '正面', path: 'assets/front.png' },
    ];
    await writeProject(fs, doc, {
      readResource: async (node, resource) =>
        node.id === 'n_ingot' && resource.id === 'v1' ? new Uint8Array([9, 8, 7]) : null,
    });

    const back = await readProject(fs);
    const res = back.graphs[0].graph.nodes.find((n) => n.id === 'n_ingot')!.resources![0];
    expect(res.views?.[0].label).toBe('正面');
    expect(res.views?.[0].file).toMatch(/^resources\//);

    const gdir = joinPath(graphLevelFolder(doc.graphs[0].level), graphDirName('主图', doc.active));
    const ndir = nodeDirName({ id: 'n_ingot', title: '钛锭' });
    const saved = await fs.readBytes(joinPath('graphs', gdir, 'nodes', ndir, res.views![0].file!));
    expect([...(saved ?? [])]).toEqual([9, 8, 7]);
  });

  it('项目资源风格随 project.json 写出并读回，缺省时给空风格', async () => {
    const fs = new MemoryFS();
    const style = normalizeStyle({ name: '低多边形工业风', description: '冷灰金属', rules: '俯视 45°，纯色背景', avoid: '写实照片' });
    await writeProject(fs, { ...project(), style });
    const raw = JSON.parse((await fs.readText('project.json')) ?? '{}');
    expect(raw.style).toEqual(style);
    expect((await readProject(fs)).style).toEqual(style);

    const plain = new MemoryFS();
    await writeProject(plain, project());
    expect((await readProject(plain)).style).toEqual(normalizeStyle(undefined));
  });

  it('不是目录项目时给出明确错误', async () => {
    const empty = new MemoryFS();
    await expect(readProject(empty)).rejects.toThrow('缺少 project.json');
    const bad = new MemoryFS();
    await bad.writeText('project.json', '{"version":2,"graphs":[]}');
    await expect(readProject(bad)).rejects.toThrow('缺少 project.json');
  });
});

describe('目录项目：嵌套图片容器', () => {
  it('分组里的每张图片都落进节点 resources/，并能读回分组与描述词', async () => {
    const fs = new MemoryFS();
    const doc = project();
    const target = doc.graphs[0].graph.nodes.find((n) => n.id === 'n_ingot')!;
    target.resources = [
      {
        id: 'rm',
        type: 'model',
        label: '高炉模型',
        path: 'assets/models/furnace.gltf',
        prompt: '砖砌高炉，锈铁底座',
        views: [
          {
            id: 'g1',
            type: 'other',
            label: '三视图',
            path: '',
            group: true,
            prompt: '正/侧/背，正交投影，白底',
            views: [
              { id: 'c1', type: 'image', label: '正面', path: 'assets/front.png' },
              { id: 'c2', type: 'image', label: '侧面', path: 'assets/side.png' },
            ],
          },
        ],
      },
    ];

    await writeProject(fs, doc, {
      readResource: async (_n, r) => (r.id.startsWith('c') ? new TextEncoder().encode(`bytes-${r.id}`) : null),
    });

    const dir = joinPath(
      'graphs',
      graphLevelFolder(doc.graphs[0].level),
      graphDirName('主图', doc.graphs[0].id),
      'nodes',
      nodeDirName(target),
      'resources',
    );
    const front = joinPath(dir, resourceFileName({ id: 'c1', type: 'image', label: '正面', path: 'assets/front.png' }));
    const side = joinPath(dir, resourceFileName({ id: 'c2', type: 'image', label: '侧面', path: 'assets/side.png' }));
    expect(new TextDecoder().decode((await fs.readBytes(front))!)).toBe('bytes-c1');
    expect(new TextDecoder().decode((await fs.readBytes(side))!)).toBe('bytes-c2');

    const back = await readProject(fs);
    const node = back.graphs[0].graph.nodes.find((n) => n.id === 'n_ingot')!;
    const group = node.resources!.find((r) => r.id === 'rm')!.views![0];
    expect(group.group).toBe(true);
    expect(group.prompt).toBe('正/侧/背，正交投影，白底');
    expect(group.views!.map((c) => c.label)).toEqual(['正面', '侧面']);
    expect(group.views!.every((c) => c.file?.startsWith('resources/'))).toBe(true);
  });
});

describe('资源字节保护', () => {
  it('readResource 拿不到内容时不会清空已有资源文件', async () => {
    const fs = new MemoryFS();
    const doc = project();
    const graph = doc.graphs[0];
    const bytes = new Uint8Array([1, 2, 3, 4]);
    await writeProject(fs, doc, { readResource: async () => bytes });
    const ingot = graph.graph.nodes.find((n) => n.title === '钛锭')!;
    const resource = ingot.resources![0];
    const path = joinPath(
      'graphs',
      graphLevelFolder(graph.level),
      graphDirName(graph.name, graph.id),
      'nodes',
      nodeDirName(ingot),
      RESOURCES_DIR,
      resourceFileName(resource),
    );
    expect(await fs.readBytes(path)).toEqual(bytes);
    await writeProject(fs, doc);
    expect(await fs.readBytes(path)).toEqual(bytes);
  });
});


describe('目录项目的分组', () => {
  it('folders / folderId / grouped 随 project.json 往返', async () => {
    const fs = new MemoryFS();
    const base = projectFromGraph(graph(), '主图');
    const folder = addFolder(base, '产线');
    const created = addGraph(folder.project, '钢', folder.id);
    await writeProject(fs, created.project);
    const back = await readProject(fs);
    expect(back.grouped).toBe(true);
    expect(back.folders?.map((f) => f.name)).toContain('产线');
    expect(back.graphs.find((g) => g.id === created.id)?.folderId).toBe(folder.id);
  });
});


describe('单独导出节点', () => {
  it('写出 node.json 与资源文件到节点目录', async () => {
    const fs = new MemoryFS();
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const target = node('n_one', '高炉', {
      resources: [
        { id: 'r_icon', type: 'image', label: '图标', path: 'assets/icon.png' },
      ],
    });
    await writeNodeDir(fs, '', target, { readResource: async () => bytes });
    const raw = JSON.parse((await fs.readText('node.json')) ?? '{}');
    expect(raw.title).toBe('高炉');
    expect(raw.resources?.[0]?.file).toMatch(/^resources\//);
    const written = await fs.readBytes(raw.resources[0].file);
    expect(written && Array.from(written)).toEqual([1, 2, 3, 4]);
  });
});
