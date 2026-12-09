export type PortDir = 'in' | 'out';

/** 端口在卡片上的排布方向：左右或上下（每张图各自设置）。 */
export type PortLayout = 'horizontal' | 'vertical';

/** 连线的走线方式：曲线/折线 or 直线。 */
export type EdgeStyle = 'smooth' | 'straight';
export type PortCapacity = 'one' | 'many';

export interface PropMeta {
  value: unknown;
  type?: string;
  editor?: string;
  unit?: string;
  required?: boolean;
}

export type PropBag = Record<string, PropMeta>;

export interface UnitPort {
  id: string;
  dir: PortDir;
  label: string;
  capacity: PortCapacity;
  type?: string;
}

export type ResourceType = 'image' | 'model' | 'audio' | 'other';

/** 单元上的资源项：图标、模型等外部资产，只登记类型/名称/相对路径，文件不进 json。 */
export interface ResourceItem {
  id: string;
  type: ResourceType;
  label: string;
  path: string;
  /** 目录项目里相对节点文件夹的落盘路径，如 resources/icon.png（引擎路径仍看 path） */
  file?: string;
  /** 通配槽位：mesh / basecolor / normal / orm / lod / collision（见 modelTemplate） */
  slot?: string;
  /** 生成描述词：描述这条资源画什么/长什么样，交给外部工具生成时与全局风格拼成提示词 */
  prompt?: string;
  /** 引用 project.style 里的主题 id；空 = 用项目默认主题 */
  styleId?: string | null;
  /** 子资源（图片容器）：模型的各角度视图等，结构同资源项，文件随父资源一起落盘 */
  views?: ResourceItem[];
  /** 分组容器：自身不放图片，只装子视图与描述词（如「三视图」「概念图」） */
  group?: boolean;
  meta?: Record<string, string | number | boolean>;
}

export interface UnitNode {
  id: string;
  kind?: string;
  title: string;
  props: PropBag;
  ports: UnitPort[];
  pos: { x: number; y: number };
  /** 嵌套子图；坐标与 id 都在子图内部作用域 */
  subgraph?: Graph;
  /** 双击卡片时直接切换到的图 id（不进入内嵌副本） */
  linkGraph?: string;
  /** 父端口 id → 子图内部端点，用于子图边界映射 */
  subgraphMap?: Record<string, Endpoint>;
  /** 资源项容器：可动态增删的图片/模型/音频等外部资产登记 */
  resources?: ResourceItem[];
  /** 子图层里「外层输入/输出」代理的摆放位置（子图坐标），缺省由布局计算 */
  boundaryPos?: {
    in?: { x: number; y: number };
    out?: { x: number; y: number };
  };
}

export interface Endpoint {
  node: string;
  port: string;
}

export interface UnitEdge {
  id: string;
  from: Endpoint;
  to: Endpoint;
  label?: string;
  props?: PropBag;
  orphan?: boolean;
}

export interface KindDef {
  name: string;
  color?: string;
  defaults?: PropBag;
  ports?: Array<Omit<UnitPort, 'id'>>;
}

export interface Graph {
  version: 1;
  nodes: UnitNode[];
  edges: UnitEdge[];
  kinds: Record<string, KindDef>;
}
