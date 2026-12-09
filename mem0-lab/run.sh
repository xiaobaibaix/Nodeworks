#!/usr/bin/env bash
# Mem0 实验入口：统一环境变量后调用 brain.py
set -euo pipefail
cd "$(dirname "$0")"

export MEM0_DIR="$PWD/data/mem0"       # mem0 默认写 ~/.mem0，这里重定向
export MEM0_TELEMETRY=False
export TOKENIZERS_PARALLELISM=false
# 模型缓存也放实验目录：系统默认的 HF 缓存在沙箱外，会 Permission denied
export HF_HOME="$PWD/data/hf"
export HF_HUB_CACHE="$HF_HOME/hub"
export FASTEMBED_CACHE_PATH="$PWD/data/fastembed"
# 首次运行会从 HuggingFace 下载 bge-small-zh-v1.5（约 95MB）
export HF_ENDPOINT="${HF_ENDPOINT:-https://hf-mirror.com}"

exec .venv/bin/python brain.py "$@"
