#!/usr/bin/env python3
"""Serialize one authorized, reviewed commit without a resident coordinator."""

import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import sys
import tempfile
import time


class Refused(Exception):
    def __init__(self, message, *, reason=None, paths=()):
        super().__init__(message)
        self.reason = reason
        self.paths = sorted(set(paths))


COORDINATION_SKILL = ".agents/skills/plush-git-conflict-coordination/SKILL.md"
CHECKERS = {hook: f"scripts/git-hooks/{hook}.sh" for hook in ("pre-commit", "commit-msg")}
VERIFIER = "scripts/git-hooks/commit-scope.py"
RUNNING_VERIFIER = Path(__file__).resolve()


def index_paths(tree, env=None):
    return [os.fsdecode(p) for p in git(
        "diff", "--cached", "--no-ext-diff", "--no-renames", "--name-only", "-z", tree, env=env
    ).split(b"\0") if p]


def git(*args, env=None, data=None, ok=(0,)):
    result = subprocess.run(
        ["git", "--literal-pathspecs", "-c", "diff.autoRefreshIndex=false", *args],
        env={**os.environ, "GIT_OPTIONAL_LOCKS": "0", **(env or {})},
        input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    if result.returncode not in ok:
        raise Refused(result.stderr.decode(errors="replace").strip() or f"git {args[0]} failed")
    return result.stdout


def value(*args, **kwargs):
    return git(*args, **kwargs).decode().strip()


def unchanged(tree, paths=(), env=None):
    result = git("diff", "--cached", "--no-ext-diff", "--binary", tree, "--", *paths, env=env)
    return not result


def worktree_state(paths):
    result = {}
    for name in paths:
        path = Path(name)
        try:
            mode = path.lstat().st_mode
        except FileNotFoundError:
            result[name] = None
            continue
        if stat.S_ISLNK(mode):
            data = os.fsencode(os.readlink(path))
        elif stat.S_ISREG(mode):
            data = path.read_bytes()
        else:
            raise Refused(f"只支持普通文件、符号链接及删除：{name}")
        result[name] = [stat.S_IFMT(mode), bool(mode & stat.S_IXUSR), hashlib.sha256(data).hexdigest()]
    return result


def changed_worktree_paths(expected):
    current = worktree_state(expected)
    return [name for name in expected if current[name] != expected[name]]


def repository():
    root = value("rev-parse", "--show-toplevel")
    os.chdir(root)
    index = Path(value("rev-parse", "--path-format=absolute", "--git-path", "index"))
    return root, index


def merge_head():
    path = Path(value("rev-parse", "--path-format=absolute", "--git-path", "MERGE_HEAD"))
    return path.read_text() if path.exists() else None


def reject_skip_environment():
    for name, setting in os.environ.items():
        if name.startswith(("SKIP_", "STRICT_SKIP_")) and setting not in ("", "0"):
            raise Refused(f"提交门禁不接受跳过检查的环境变量：{name}")


def freeze_commit_hooks(tree, directory):
    for name in (*(f".githooks/{hook}" for hook in CHECKERS), *CHECKERS.values(), VERIFIER):
        entry = value("ls-tree", tree, "--", name).split()
        valid_modes = ("100644", "100755") if name == VERIFIER else ("100755",)
        if len(entry) != 4 or entry[0] not in valid_modes or entry[1] != "blob":
            raise Refused(f"候选中的提交门禁缺失或文件类型/执行权限不符：{name}；未修改暂存区")
        if name in CHECKERS.values():
            target = directory / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(git("cat-file", "blob", entry[2]))
            target.chmod(0o700)
    # Dispatch with the coordinator the caller actually launched. Only the
    # checkers come from the candidate, so entrypoint edits do not block other commits.
    dispatcher = directory / VERIFIER
    dispatcher.write_bytes(RUNNING_VERIFIER.read_bytes())
    dispatcher.chmod(0o700)
    (directory / ".githooks").mkdir()
    for hook in CHECKERS:
        (directory / ".githooks" / hook).symlink_to(dispatcher)


def verify_context():
    reject_skip_environment()
    source = os.environ.get("PLUSH_COMMIT_CONTEXT")
    if not source:
        raise Refused(
            "请通过 python3 scripts/git-hooks/commit-scope.py 提交（--help 查看用法）。"
            "它统一保护核对、暂存、hooks 与提交；已有暂存内容已保留。"
        )
    context = json.loads(Path(source).read_text())
    root, index = repository()
    mutex = Path(str(index) + ".codex-commit-once.lock")
    if root != context["root"] or not os.path.samestat(os.fstat(context["fd"]), mutex.stat()):
        raise Refused("提交互斥身份不一致，保留现场")
    with mutex.open("a+b") as probe:
        try:
            fcntl.flock(probe, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            pass
        else:
            raise Refused("提交互斥已释放，保留现场")
    if value("rev-parse", "HEAD") != context["head"]:
        raise Refused("HEAD 在提交期间变化，保留现场", reason="head_changed", paths=context["worktree"])
    if value("symbolic-ref", "-q", "HEAD", ok=(0, 1)) != context["branch"]:
        raise Refused("分支在提交期间变化，保留现场", reason="branch_changed", paths=context["worktree"])
    if merge_head() != context.get("merge_head"):
        raise Refused("合并父提交在提交期间变化，保留现场", reason="merge_changed", paths=context["worktree"])
    if not unchanged(context["tree"]):
        raise Refused("暂存内容偏离已核对的候选，保留现场", reason="index_changed",
                      paths=[*context["worktree"], *index_paths(context["tree"])])
    changed = changed_worktree_paths(context["worktree"])
    if changed:
        raise Refused("提交范围内文件被其他写入修改，保留现场", reason="worktree_changed", paths=changed)


def acquire(mutex, seconds, paths):
    try:
        fcntl.flock(mutex, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return
    except BlockingIOError:
        if seconds == 0:
            raise Refused("提交入口正在使用；未修改暂存区", reason="commit_busy", paths=paths) from None
    print(f"[commit-scope] 等待当前提交结束，最多 {seconds:g} 秒；尚未暂存", flush=True)

    def timed_out(_signum, _frame):
        raise Refused("等待提交入口超时；未修改暂存区，请在当前提交结束后重新核对",
                      reason="commit_busy", paths=paths)

    previous = signal.signal(signal.SIGALRM, timed_out)
    signal.setitimer(signal.ITIMER_REAL, seconds)
    try:
        fcntl.flock(mutex, fcntl.LOCK_EX)
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous)


def decision_message(root, message, decisions):
    if re.search(r"(?im)^\s*Requirement-Decision\s*[:=]", message):
        raise Refused("请用 --decision 关联已确认的需求版本，不手填追踪标识")
    if not decisions:
        return message
    if len(set(decisions)) != len(decisions) or not all(
        re.fullmatch(r"[1-9]\d*:[1-9]\d*", item) for item in decisions
    ):
        raise Refused("需求版本须为不重复的 记录ID:版本号")
    try:
        result = subprocess.run(
            ["node", str(Path(root) / "web/dev-server/productChangeCli.mjs"), "trailer", *decisions],
            cwd=root, env={**os.environ, "GIT_OPTIONAL_LOCKS": "0"},
            capture_output=True, text=True, timeout=15, check=True,
        )
    except (OSError, subprocess.SubprocessError) as error:
        raise Refused("无法核实需求决定，检查控制台专用库、状态和版本") from error
    trailers = result.stdout.splitlines()
    if len(set(trailers)) != len(decisions) or len(trailers) != len(decisions) or not all(
        re.fullmatch("Requirement-Decision: [a-f0-9]{64}", line) for line in trailers
    ):
        raise Refused("需求决定标识不完整")
    return message.rstrip() + "\n\n" + "\n".join(trailers)


def elapsed_ms(started):
    return max(0, int(round((time.monotonic() - started) * 1000)))


def commit(args):
    total_started = time.monotonic()
    reject_skip_environment()
    if any(os.environ.get(key) for key in ("GIT_INDEX_FILE", "GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR")):
        raise Refused("提交入口不接受外部 Git 目录或 index 覆盖")
    patch_file = Path(args.patch).resolve() if args.patch else None
    root, index = repository()
    message = decision_message(root, args.message, args.decision)
    base = value("rev-parse", "--verify", f"{args.base}^{{commit}}")
    parent = value("rev-parse", "--verify", f"{args.merge_parent}^{{commit}}") if args.merge_parent else None
    if value("config", "--get", "core.hooksPath", ok=(0, 1)) != ".githooks":
        raise Refused("项目 hooks 未启用；先运行 bash scripts/setup-git-hooks.sh")
    with tempfile.TemporaryDirectory(prefix="plush-commit-scope-") as temporary:
        candidate_started = time.monotonic()
        temp = Path(temporary)
        candidate_env = {"GIT_INDEX_FILE": str(temp / "index")}
        git("read-tree", base, env=candidate_env)
        if patch_file:
            patch = patch_file.read_bytes()
            git("apply", "--cached", "--whitespace=error-all", "-", env=candidate_env, data=patch)
        else:
            for name in args.files:
                path = Path(name)
                if path.is_absolute() or ".." in path.parts or ".git" in path.parts or path.is_dir():
                    raise Refused(f"需要仓库相对的精确文件路径：{name}")
            git("add", "--", *args.files, env=candidate_env)
        paths = index_paths(base, env=candidate_env)
        if not paths:
            raise Refused("候选没有提交内容")
        patch = git("diff", "--cached", "--no-ext-diff", "--binary", "--full-index", base, env=candidate_env)
        scope_state = worktree_state(paths)
        candidate_ms = elapsed_ms(candidate_started)
        with Path(str(index) + ".codex-commit-once.lock").open("a+b") as mutex:
            lock_started = time.monotonic()
            acquire(mutex, args.wait_seconds, paths)
            lock_wait_ms = elapsed_ms(lock_started)
            preflight_started = time.monotonic()
            # Never delete this persistent inode: unlinking it lets contenders lock different files.
            if Path(str(index) + ".lock").exists():
                raise Refused("Git index.lock 存在；保留锁，按 git-closeout-coordination 核验恢复",
                              reason="native_index_lock", paths=paths)
            head = value("rev-parse", "HEAD")
            branch = value("symbolic-ref", "-q", "HEAD", ok=(0, 1))
            for name in ("MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"):
                if Path(value("rev-parse", "--path-format=absolute", "--git-path", name)).exists():
                    raise Refused(f"已有 Git 操作现场 {name}；未修改暂存区", reason="git_operation_active", paths=paths)
            if parent and head != base:
                raise Refused("合并基线已变化；请重新核对标准合并树，未修改暂存区",
                              reason="head_changed", paths=paths)
            if head != base:
                git("merge-base", "--is-ancestor", base, head)
                changed = [os.fsdecode(p) for p in git(
                    "diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", base, head, "--", *paths
                ).split(b"\0") if p]
                if changed:
                    raise Refused("已核对文件在其他提交中变化；请重新核对补丁，未修改暂存区",
                                  reason="reviewed_files_changed", paths=changed)
            changed = changed_worktree_paths(scope_state)
            if changed:
                raise Refused("等待期间提交范围内文件变化；未修改暂存区",
                              reason="worktree_changed", paths=changed)
            git("read-tree", head, env=candidate_env)
            git("apply", "--cached", "--whitespace=error-all", "-", env=candidate_env, data=patch)
            tree = value("write-tree", env=candidate_env)
            if parent:
                for left, right in ((head, parent), (parent, head)):
                    if git("merge-base", left, right).decode().strip() == left:
                        raise Refused("只接受已核对的分叉历史合并；祖先关系无需双父提交")
                merged_tree = value("merge-tree", "--write-tree", head, parent).splitlines()[0]
                if tree != merged_tree:
                    raise Refused("候选不等于标准合并树；未修改暂存区")
            staged_here = unchanged(head)
            if not staged_here and not unchanged(tree):
                raise Refused("暂存区含其他内容；未清空或覆盖，请先由原提交完成收口",
                              reason="foreign_staging", paths=[*paths, *index_paths(head)])
            frozen = temp / "hooks"
            freeze_commit_hooks(tree, frozen)
            context = {"root": root, "fd": mutex.fileno(), "head": head, "branch": branch,
                       "tree": tree, "worktree": scope_state, "merge_head": f"{parent}\n" if parent else None}
            context_path = temp / "context.json"
            context_path.write_text(json.dumps(context))
            env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0", "PLUSH_COMMIT_CONTEXT": str(context_path)}
            if staged_here:
                git("-c", "core.lockfilePid=true", "apply", "--cached", "--whitespace=error-all", "-", data=patch)
            preflight_ms = elapsed_ms(preflight_started)
            commit_started = time.monotonic()
            commit_status = "failed"
            committed = None
            try:
                if parent:
                    merge_path = Path(value("rev-parse", "--path-format=absolute", "--git-path", "MERGE_HEAD"))
                    with merge_path.open("x") as stream:
                        stream.write(context["merge_head"])
                # Check again after staging, then let the real project hooks check the same candidate.
                subprocess.run(
                    [sys.executable, str(frozen / VERIFIER), "--verify"],
                    env=env, pass_fds=(mutex.fileno(),), check=True,
                )
                result = subprocess.run(
                    ["git", "-c", "core.lockfilePid=true", "-c", f"core.hooksPath={frozen / '.githooks'}",
                     "commit", "-m", message],
                    env=env, pass_fds=(mutex.fileno(),),
                )
                if result.returncode:
                    raise Refused(f"提交或 hook 未通过（退出码 {result.returncode}）")
                committed = value("rev-parse", "HEAD")
                parents = value("show", "-s", "--format=%P", "HEAD").split()
                if value("rev-parse", "HEAD^{tree}") != tree or parents != [head, *([parent] if parent else [])]:
                    raise Refused("提交后身份与候选不一致；保留现场，需人工核对")
                commit_status = "ok"
            except (Refused, subprocess.CalledProcessError, KeyboardInterrupt, OSError):
                # Only undo staging made by this invocation, and only if the complete tree is intact.
                if (value("rev-parse", "HEAD") == head
                        and value("symbolic-ref", "-q", "HEAD", ok=(0, 1)) == branch
                        and unchanged(tree) and not Path(str(index) + ".lock").exists()
                        and merge_head() == context["merge_head"]):
                    if staged_here:
                        git("-c", "core.lockfilePid=true", "restore", "--staged", "--", *paths)
                    if parent:
                        merge_path.unlink()
                    print("[commit-scope] 已撤销本次暂存，工作文件保留" if staged_here
                          else "[commit-scope] 原有暂存已保留", file=sys.stderr)
                else:
                    print("[commit-scope] 已保留暂存现场，请核对后继续", file=sys.stderr)
                raise
            finally:
                commit_ms = elapsed_ms(commit_started)
                print(
                    f"[commit-scope:timing] status={commit_status} files={len(paths)} "
                    f"candidate_ms={candidate_ms} lock_wait_ms={lock_wait_ms} "
                    f"preflight_ms={preflight_ms} commit_ms={commit_ms} total_ms={elapsed_ms(total_started)}",
                    flush=True,
                )
            print(f"[commit-scope] committed {committed}; 未推送", flush=True)


def main():
    hook = Path(sys.argv[0]).name
    if hook in CHECKERS:
        verify_context()
        subprocess.run([str(RUNNING_VERIFIER.with_name(f"{hook}.sh")), *sys.argv[1:]], check=True)
        verify_context()
        return
    parser = argparse.ArgumentParser(description="仅在用户授权后提交；精确范围、进程互斥、真实 hooks，不推送")
    parser.add_argument("--verify", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--base", help="已审查补丁/文件对应的完整 HEAD SHA")
    parser.add_argument("--message", help="提交说明")
    parser.add_argument("--decision", action="append", default=[], help="关联已确认的控制台决定，记录ID:版本号，可重复")
    parser.add_argument("--patch", help="已审查的 Git 补丁（支持混合文件和 binary diff）")
    parser.add_argument("--merge-parent", help="已授权合并的第二父提交完整 SHA；须配合 --patch 且等于无冲突标准合并树")
    parser.add_argument("--wait-seconds", type=float, default=45, help="操作系统互斥等待上限，0–60 秒，默认 45")
    parser.add_argument("files", nargs="*", help="整文件提交时，在 -- 后列出精确路径；与 --patch 互斥")
    args = parser.parse_args()
    if args.verify:
        verify_context()
        return
    if not args.base or not args.message or bool(args.patch) == bool(args.files):
        parser.error("需要 --base、--message，以及 --patch 或 -- 后的精确文件")
    if not re.fullmatch(r"(?:[0-9a-f]{40}|[0-9a-f]{64})", args.base):
        parser.error("--base 必须是已审查的完整 commit SHA，不能使用会变化的 HEAD 或分支名")
    if args.merge_parent and (not args.patch or not re.fullmatch(r"(?:[0-9a-f]{40}|[0-9a-f]{64})", args.merge_parent)):
        parser.error("--merge-parent 必须是已审查的完整 commit SHA，并与 --patch 一起使用")
    if not 0 <= args.wait_seconds <= 60:
        parser.error("--wait-seconds 必须在 0–60 之间")
    commit(args)


if __name__ == "__main__":
    try:
        main()
    except (Refused, OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        print(f"[commit-scope] {error}", file=sys.stderr)
        if isinstance(error, Refused) and error.reason:
            # The active chat consumes this event after the mutex is released; no notifier or daemon runs here.
            print("[commit-scope:coordination] " + json.dumps({
                "reason": error.reason, "paths": error.paths, "skill": COORDINATION_SKILL,
            }, ensure_ascii=False), file=sys.stderr)
            print(f"[commit-scope] 当前会话按 {COORDINATION_SKILL} 定向核清后继续；不自动重试、不推送。", file=sys.stderr)
        sys.exit(1)
    except KeyboardInterrupt:
        print("[commit-scope] 操作中断，需重新核对现场", file=sys.stderr)
        sys.exit(130)
