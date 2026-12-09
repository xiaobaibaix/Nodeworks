# mem0-lab —— 多 agent 游戏工作室的共享大脑实验

一个**所有角色共用**的记忆库：美术、程序、QA、制作人往同一处写结论，
按需检索。记忆存在本地 Qdrant，进程退出不丢；角色只是 metadata 上的标签，
不是独立的库。

## 结构

```
mem0-lab/
├── brain.py      # 配置 + CLI（seed/ask/list/reset）
├── run.sh        # 统一环境变量入口
├── data/         # 全部运行时数据（已 gitignore）
│   ├── qdrant/   # 向量库，on disk
│   ├── mem0/     # mem0 自己的状态
│   ├── fastembed/# bge-small-zh-v1.5 模型缓存（91M）
│   └── hf/       # HuggingFace 缓存
└── .venv/        # Python 3.12 + mem0ai 2.2.1
```

## 快速开始

```bash
cd mem0-lab
./run.sh seed                  # 写入 6 条种子记忆
./run.sh list                  # 看全部
./run.sh ask "美术风格是什么"   # 语义检索
./run.sh ask "战斗" --team code # 按 metadata 过滤
./run.sh reset                 # 清空
```

## 实测：三个关键行为

**1. 共享：谁写的，所有人都能查到**

```
$ ./run.sh ask "美术风格和 UI 规范是什么"
-> 3 hits
  score=0.435 [art/standard]  art-director  UI 字体统一用思源黑体，按钮圆角 4px…
  score=0.338 [art/decision]  art-director  美术风格定为低多边形加手绘贴图…
```

程序角色提问，召回了美术角色的结论——没有按角色隔离。

**2. 分区：过滤后只看一个组**

```
$ ./run.sh ask "战斗怎么做" --team code
-> 2 hits   # 只返回 code 组的两条，art/qa/production 被过滤掉
```

**3. 持久：写和读是两个进程**

`seed` 是一个进程，`ask` 是另一个进程，中间没有常驻服务；
Qdrant 的 `data/qdrant/` 在磁盘上，重启后记忆还在。

## 现在是什么模式

- **`infer=False`**：直接存原文，不调用 LLM。没有"自动抽取事实、去重、纠错"，
  写什么就是什么。优点是零 API key、零成本、行为可预测。
- 嵌入用本地 `BAAI/bge-small-zh-v1.5`（512 维，~91MB，首次下载）。
- 检索是纯向量相似度，分数 0.3–0.5 属正常，不是精确匹配。

## 已知坑

- **HF 缓存必须在 workspace 内**：系统默认缓存在沙箱外，会 `Permission denied`；
  `run.sh` 已把 `HF_HOME`/`FASTEMBED_CACHE_PATH` 指到 `data/`。
- `spaCy is not installed` 是无害警告（影响 BM25 词形还原，不影响向量检索）。
- `mem0` 的 `add` 在 `infer=True` 时会调 LLM 做抽取，一次 add 一次调用；
  本实验故意关掉，避免依赖模型。
- 角色存在 `actor_id`（由 message 的 `name` 带过来），不是 metadata 里的 `role`
  ——`role` 被 mem0 保留为消息角色（永远是 `user`）。

## 下一步（按需）

1. **接 LLM 抽取**：本机装 Ollama + `qwen3:8b`，或配 DeepSeek，把 `infer=True`
   打开，让"程序说'战斗改成行为树了'"自动变成一条 decision 并标记旧结论。
2. **包成 MCP**：`fastmcp` 暴露 `search`/`add`/`recent` 三个工具，Claude Code 用
   `claude mcp add --transport http brain http://localhost:8000/mcp` 接入。
3. **ACL/分区**：`acl.yaml` 控制谁能读哪些 team；现在只是 metadata 过滤，不是权限。
4. **热缓存**：把高频结论同步进 `MEMORY.md`，省掉每次检索的延迟。
