#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""b481 变异验证：F1（回收站分页回调）的判据是否真的会红。

纪律（抄 verify_b468_mutations.py 头部）：
- 用 read_bytes/write_bytes，绝不用 read_text/write_text（后者在 Windows 上把 LF 写成 CRLF）。
- judge_fired 必须匹配**判据自己的失败文案**，只判退出码非 0 不够（编译失败也是非 0）。
- 还原后 assert 字节一致自证。
- 变异必须保持可编译 / 可运行（本批改的是 .vue 源码与 .ts 测试，vitest 不做类型检查，
  语法正确即可运行）。
"""
from __future__ import annotations

import io
import os
import re
import subprocess
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

VUE = Path(__file__).resolve().parents[1]
PAGE = VUE / "src" / "views" / "system" / "recycle" / "index.vue"
TEST = VUE / "src" / "views" / "system" / "recycle" / "recycleSelection.guard.test.ts"

ANSI_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")

# (名称, 目标文件, 旧串, 新串, 必须命中的判据文案片段)
MUTATIONS = [
    (
        "M1 分页回调绑回 handleQuery（重置页码 ⇒ 翻页失效）",
        PAGE,
        '@pagination="handlePageChange"',
        '@pagination="handleQuery"',
        "用户永远翻不到第 2 页",
    ),
    (
        "M2 分页回调绑回 getList（绕过清选择）",
        PAGE,
        '@pagination="handlePageChange"',
        '@pagination="getList"',
        "必须清空 selectedIds",
    ),
    (
        "M3 handlePageChange 内重置页码（②-c 判据的靶子）",
        PAGE,
        "function handlePageChange() {\n  tableRef.value?.clearSelection()\n  selectedIds.value = []\n  getList()\n}",
        "function handlePageChange() {\n  tableRef.value?.clearSelection()\n  selectedIds.value = []\n  queryParams.pageNum = 1\n  getList()\n}",
        "翻页失效",
    ),
    (
        "M4 handlePageChange 删掉清 selectedIds（只清表格）",
        PAGE,
        "function handlePageChange() {\n  tableRef.value?.clearSelection()\n  selectedIds.value = []\n  getList()\n}",
        "function handlePageChange() {\n  tableRef.value?.clearSelection()\n  getList()\n}",
        "必须清空 selectedIds",
    ),
    (
        "M5 判据自吞检查：handleQuery 的注释里若含目标串也不得让 ②-a 恒绿",
        PAGE,
        '@pagination="handlePageChange"',
        '@pagination="handleCategoryChange"',
        "用户永远翻不到第 2 页",
    ),
]


def run_test() -> tuple[int, str]:
    env = dict(os.environ)
    env["NO_COLOR"] = "1"
    env["FORCE_COLOR"] = "0"
    proc = subprocess.run(
        [
            "node",
            "node_modules/vitest/vitest.mjs",
            "run",
            "src/views/system/recycle/recycleSelection.guard.test.ts",
            "--reporter=dot",
        ],
        cwd=str(VUE),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )
    out = (proc.stdout or "") + (proc.stderr or "")
    # 剥离 ANSI 转义：vitest 即使给 NO_COLOR 也可能在非 tty 下带色，而
    # `Tests\s+(\d+) passed` 这类正则会被夹在中间的转义序列打断 ⇒ 恒不匹配。
    # 第一版没剥，于是「还原后复绿」的自检报"0 用例通过"，把排查方向带偏
    # （以为是判据没跑，实际是解析不到）。
    out = ANSI_RE.sub("", out)
    return proc.returncode, out


def passed_count(out: str) -> int:
    m = re.search(r"Tests\s+(\d+)\s+passed", out)
    return int(m.group(1)) if m else 0


def main() -> int:
    ok = True
    for name, target, old, new, marker in MUTATIONS:
        raw = target.read_bytes()
        old_b = old.encode("utf-8")
        if raw.count(old_b) != 1:
            print(f"[SKIP] {name}: 锚点在 {target.name} 中出现 {raw.count(old_b)} 次（须恰为 1）")
            ok = False
            continue
        mutated = raw.replace(old_b, new.encode("utf-8"))
        target.write_bytes(mutated)
        try:
            rc, out = run_test()
            fired = marker in out
            n_pass = passed_count(out)
            print(
                f"[{'RED ✅' if fired else 'NOT-FIRED ❌'}] {name}\n"
                f"    exit={rc} marker={marker!r} hit={fired} passed={n_pass}"
            )
            if not fired:
                ok = False
                if rc == 0:
                    print("    ⚠ 判据全绿却没命中目标文案 —— 判据形同虚设或被别的断言抢先满足")
        finally:
            target.write_bytes(raw)
            assert target.read_bytes() == raw, f"{target} 还原后字节不一致"

        # 还原后必须复绿（否则判据被变异污染，或变异破坏了别的东西）
        rc2, out2 = run_test()
        n2 = passed_count(out2)
        if rc2 != 0 or n2 < 1:
            print(f"    ❌ 还原后未复绿（exit={rc2}, passed={n2}）—— 判据或环境被污染")
            ok = False

    print("\n==== 汇总 ====")
    print("全部变异命中各自文案且还原后复绿" if ok else "存在未命中或污染，见上")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
