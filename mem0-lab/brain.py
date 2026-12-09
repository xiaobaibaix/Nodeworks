#!/usr/bin/env python3
"""
Mem0 共享大脑实验 —— 多 agent 游戏工作室
--------------------------------------------------
所有角色（美术 / 程序 / QA / 制作人）读写同一个记忆库，
靠 metadata 分区，按需检索。进程退出记忆仍在（Qdrant on disk）。

用法:
  ./run.sh seed                       # 写入种子记忆
  ./run.sh ask "美术风格"              # 语义检索（跨角色可见）
  ./run.sh ask "战斗" --team code      # 按 metadata 过滤
  ./run.sh list                       # 列出全部记忆
  ./run.sh reset                      # 清空数据库
"""

import argparse
import json
import os
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"

# mem0 默认往 ~/.mem0 写配置，沙箱/整洁起见重定向到实验目录
os.environ.setdefault("MEM0_DIR", str(DATA / "mem0"))
os.environ.setdefault("MEM0_TELEMETRY", "False")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

from mem0 import Memory  # noqa: E402

USER_ID = "studio"      # 租户 / 工作室
AGENT_ID = "my-game"    # 项目

CONFIG = {
    "vector_store": {
        "provider": "qdrant",
        "config": {
            "path": str(DATA / "qdrant"),
            "collection_name": "studio_brain",
            "embedding_model_dims": 512,   # bge-small-zh-v1.5
            "on_disk": True,
        },
    },
    "embedder": {
        "provider": "fastembed",
        "config": {"model": "BAAI/bge-small-zh-v1.5"},
    },
    # 本实验用 infer=False 直接存原文，不调用 LLM；这里只是占位配置
    "llm": {
        "provider": "ollama",
        "config": {"model": "qwen3:8b", "ollama_base_url": "http://127.0.0.1:11434"},
    },
}


def get_memory() -> Memory:
    DATA.mkdir(parents=True, exist_ok=True)
    (DATA / "mem0").mkdir(parents=True, exist_ok=True)
    return Memory.from_config(CONFIG)


# 一个“游戏工作室”的共享记忆种子：不同角色、不同团队
SEEDS = [
    dict(role="art-director", team="art", kind="decision",
         text="美术风格定为低多边形（Low Poly）加手绘贴图，主色 #2B6CB0，禁止写实材质。"),
    dict(role="art-director", team="art", kind="standard",
         text="UI 字体统一用思源黑体，按钮圆角 4px，禁止使用描边字。"),
    dict(role="gameplay-programmer", team="code", kind="decision",
         text="战斗系统用状态机实现，不用行为树；每个状态必须可中断并支持回归测试。"),
    dict(role="gameplay-programmer", team="code", kind="fact",
         text="战斗代码在 src/combat/，入口是 CombatDirector.ts。"),
    dict(role="qa-tester", team="qa", kind="fact",
         text="战斗回归用例在 tests/combat/，执行 pnpm test combat。"),
    dict(role="producer", team="production", kind="decision",
         text="里程碑 M1：12 月底前完成可玩的战斗原型，范围只含近战与闪避。"),
]


def _rows(res):
    return res.get("results", []) if isinstance(res, dict) else res


def cmd_seed(_args):
    m = get_memory()
    for s in SEEDS:
        res = m.add(
            [{"role": "user", "content": s["text"], "name": s["role"]}],
            user_id=USER_ID,
            agent_id=AGENT_ID,
            metadata={"team": s["team"], "kind": s["kind"]},
            infer=False,   # 直接存，不经过 LLM 抽取
        )
        mid = _rows(res)[0]["id"]
        print(f"  + [{s['team']:<10}] {s['text'][:32]}...  id={mid[:8]}")

    total = len(_rows(m.get_all(filters={"user_id": USER_ID}, top_k=100)))
    print(f"\n完成：{len(SEEDS)} 条写入，库中共 {total} 条。")


def cmd_ask(args):
    m = get_memory()
    filters = {"user_id": USER_ID}
    for key in ("team", "actor_id", "kind"):
        value = getattr(args, key)
        if value:
            filters[key] = value

    rows = _rows(m.search(args.query, filters=filters, top_k=args.top_k))
    print(f"query={args.query!r}  filters={filters}  -> {len(rows)} hits\n")
    for r in rows:
        meta = r.get("metadata") or {}
        score = r.get("score")
        score_s = f"{score:.3f}" if isinstance(score, (int, float)) else "  -  "
        print(f"  score={score_s}  [{meta.get('team','?'):<10}/{meta.get('kind','?'):<8}] "
              f"{r.get('actor_id','?'):<20} {r.get('memory','')}")


def cmd_list(_args):
    m = get_memory()
    rows = _rows(m.get_all(filters={"user_id": USER_ID}, top_k=100))
    print(f"共 {len(rows)} 条\n")
    for r in rows:
        meta = r.get("metadata") or {}
        print(f"  [{meta.get('team','?'):<10}/{meta.get('kind','?'):<8}] "
              f"{r.get('actor_id','?'):<20} {r.get('memory','')}")


def cmd_reset(_args):
    if DATA.exists():
        shutil.rmtree(DATA)
    DATA.mkdir(parents=True, exist_ok=True)
    print(f"已清空 {DATA}")


def main():
    parser = argparse.ArgumentParser(description="Mem0 shared-brain lab")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("seed", help="写入种子记忆")

    p_ask = sub.add_parser("ask", help="语义检索")
    p_ask.add_argument("query")
    p_ask.add_argument("--team", choices=["art", "code", "qa", "production"])
    p_ask.add_argument("--role", dest="actor_id")
    p_ask.add_argument("--kind")
    p_ask.add_argument("--top-k", type=int, default=3)

    sub.add_parser("list", help="列出全部")
    sub.add_parser("reset", help="清空数据库")

    args = parser.parse_args()
    {"seed": cmd_seed, "ask": cmd_ask, "list": cmd_list, "reset": cmd_reset}[args.cmd](args)


if __name__ == "__main__":
    main()
