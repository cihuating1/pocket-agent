#!/usr/bin/env python3
"""Optional: Fetch live Antigravity CLI account quota via statusLine hook."""
import json
import os
import pty
import select
import shutil
import subprocess
import tempfile
import time

CLI_BIN = os.environ.get("AGY_BIN") or shutil.which("agy") or "agy"
WORKDIR = os.environ.get("AGY_WORKDIR", os.getcwd())
PROXY = os.environ.get("AGY_PROXY", "")


def main():
    tmp_dir = tempfile.mkdtemp(prefix="agy-quota-")
    dump_sh = os.path.join(tmp_dir, "dump.sh")
    out_json = os.path.join(tmp_dir, "out.json")
    try:
        with open(dump_sh, "w", encoding="utf-8") as f:
            f.write(f"#!/bin/sh\ncat > '{out_json}.tmp' && mv '{out_json}.tmp' '{out_json}'\necho ok\n")
        os.chmod(dump_sh, 0o755)

        settings = json.dumps({"statusLine": {"type": "command", "command": dump_sh}})
        env = os.environ.copy()
        if PROXY:
            env["HTTP_PROXY"] = PROXY
            env["HTTPS_PROXY"] = PROXY
            env["ALL_PROXY"] = PROXY
            env["NO_PROXY"] = "127.0.0.1,localhost"
        env["TERM"] = "xterm-256color"

        master, slave = pty.openpty()
        proc = subprocess.Popen(
            [CLI_BIN, "--settings", settings],
            stdin=slave,
            stdout=slave,
            stderr=slave,
            env=env,
            cwd=WORKDIR,
            close_fds=True,
        )
        os.close(slave)

        data = None
        t0 = time.time()
        while time.time() - t0 < 15.0:
            r, _, _ = select.select([master], [], [], 0.2)
            if r:
                try:
                    os.read(master, 4096)
                except OSError:
                    break
            if os.path.exists(out_json):
                try:
                    cand = json.load(open(out_json, "r", encoding="utf-8"))
                    if isinstance(cand, dict) and cand.get("quota"):
                        data = cand
                        break
                except Exception:
                    pass

        try:
            proc.terminate()
            proc.wait(timeout=2)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
        try:
            os.close(master)
        except Exception:
            pass

        if not data:
            print(json.dumps({"ok": False, "error": "Timed out fetching quota"}, ensure_ascii=False))
            return

        print(json.dumps({
            "ok": True,
            "fetchedAt": int(time.time() * 1000),
            "email": data.get("email", ""),
            "planTier": data.get("plan_tier", ""),
            "version": data.get("version", ""),
            "quota": data.get("quota", {}),
        }, ensure_ascii=False))
    finally:
        for fn in os.listdir(tmp_dir):
            try:
                os.remove(os.path.join(tmp_dir, fn))
            except Exception:
                pass
        try:
            os.rmdir(tmp_dir)
        except Exception:
            pass


if __name__ == "__main__":
    main()
