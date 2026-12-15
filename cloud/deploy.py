"""Installer for push-ups on Ubuntu x86_64. Run from the verified .pyz package."""
import argparse
import hashlib
import http.client
import json
import os
import platform
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path, PurePosixPath

BASE = Path("/opt/push-ups")
CONFIG = Path("/etc/push-ups")
UNITS = Path("/etc/systemd/system")
STATE = Path("/var/lib/push-ups")
SERVICE = "push-ups.service"
TIMER = "push-ups-backup.timer"
FILES = [SERVICE, "push-ups-backup.service", TIMER]
OWNER = "pushups"
MARK = "push-ups-installer-v1"
PORT = 3387


def run(*arguments, capture=False, required=True, timeout=60):
    return subprocess.run(arguments, text=True, check=required, timeout=timeout,
                          stdout=subprocess.PIPE if capture else None,
                          env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL": "C"})


def ctl(*args, **kw):
    return run("systemctl", *args, **kw)


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def unpack(archive, dest, runtime=None):
    """Only materialize the tracked application files and the bundled runtime."""
    with zipfile.ZipFile(archive) as z:
        manifest = json.loads(z.read("manifest.json"))
        runtime = runtime or BASE / "current"
        entries = set(z.namelist())
        for rel, expected in manifest["files"].items():
            part = PurePosixPath(rel)
            require(not part.is_absolute() and ".." not in part.parts and "\\" not in rel
                    and part.parts[0] in ("web", "cloud", "bin"), "Invalid package entry")
            path = dest.joinpath(*part.parts)
            path.parent.mkdir(parents=True, exist_ok=True)
            if "payload/" + rel in entries:
                source = z.open("payload/" + rel)
            else:
                require(rel in ("bin/node", "bin/NODE-LICENSE") or rel.startswith("cloud/node_modules/nodemailer/"),
                        "Missing application file: " + rel)
                if not (runtime / rel).is_file():
                    raise RuntimeError("Runtime missing. Use the full push-ups-vds.pyz package.")
                source = (runtime / rel).open("rb")
            with source as src, path.open("xb") as out:
                shutil.copyfileobj(src, out, length=1024 * 512)
            require(digest(path) == expected, "Corrupt file: " + rel)
            path.chmod(0o755 if rel == "bin/node" else 0o644)
        for rel in ["bin/node", "cloud/server.mjs", "cloud/backup.py", "cloud/club-setup.env",
                    "web/dist/index.html", "web/dist/paper.js", "cloud/publish.py",
                    "cloud/push-ups-windows.zip", "cloud/node_modules/nodemailer/package.json",
                    *["cloud/" + unit for unit in FILES]]:
            require((dest / rel).is_file(), "Missing file: " + rel)
        return manifest["release"]


def health():
    conn = http.client.HTTPConnection("127.0.0.1", PORT, timeout=2)
    try:
        conn.request("GET", "/healthz")
        result = conn.getresponse()
        data = json.loads(result.read(2048))
        require(result.status == 200 and data.get("service") == "push-ups"
                and data.get("database") == "ok" and data.get("mode") in ("setup", "club")
                and data.get("ok") is True, "Unexpected health response")
        return data["mode"]
    finally:
        conn.close()


def wait_for_club():
    for _ in range(24):
        try:
            if ctl("is-active", "--quiet", SERVICE, required=False).returncode == 0:
                return health()
        except (OSError, ValueError, RuntimeError, http.client.HTTPException):
            pass
        time.sleep(0.5)
    raise RuntimeError("push-ups health check failed")


def atomic_write(path, data, perms=0o644):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        temp.write(data)
        temp.flush()
        os.fsync(temp.fileno())
    Path(temp.name).chmod(perms)
    os.replace(temp.name, path)


def select_release(path):
    link = BASE / (".current-" + str(os.getpid()))
    link.symlink_to(path, target_is_directory=True)
    os.replace(link, BASE / "current")


def preflight():
    require(sys.platform == "linux" and platform.machine() == "x86_64", "Requires x86_64 Linux")
    require(os.geteuid() == 0, "Start with sudo python3 -I")
    require(Path("/run/systemd/system").is_dir(), "systemd is required")
    require(sys.version_info >= (3, 11), "Python 3.11+ is required")
    for cmd in ("systemctl", "useradd", "systemd-analyze", "runuser"):
        require(shutil.which(cmd), "Missing command: " + cmd)
    require(shutil.disk_usage("/opt").free >= 350 * 1024**2, "Insufficient staging space in /opt")
    import pwd
    import grp
    marker = BASE / ".managed"
    require(not any(p.is_symlink() for p in (BASE, CONFIG, STATE, marker, BASE / "releases")),
            "Unexpected symbolic link in push-ups paths")
    managed = marker.is_file() and marker.read_text().strip() == MARK
    try:
        user = pwd.getpwnam(OWNER)
    except KeyError:
        user = None
    if managed:
        require(user and user.pw_dir == str(STATE) and user.pw_shell == "/usr/sbin/nologin",
                "Existing service account differs")
        require((CONFIG / "club.env").is_file() and not (CONFIG / "club.env").is_symlink(),
                "The saved club settings are missing")
        require(all(not (UNITS / name).is_symlink() for name in FILES), "Unexpected unit link")
        current = BASE / "current"
        require(not current.exists() or (current.is_symlink() and current.resolve().parent == BASE / "releases"),
                "Unexpected current release path")
    else:
        require(user is None and not any(g.gr_name==OWNER for g in grp.getgrall()),
                "Account pushups already exists; nothing changed")
        for path in (BASE, CONFIG, STATE, *(UNITS / name for name in FILES)):
            require(not os.path.lexists(path), "Refusing to overwrite an existing path: " + str(path))
        for name in FILES:
            result = ctl("show", "-p", "LoadState", "--value", name, capture=True, required=False)
            require(result.stdout.strip() == "not-found", "Existing system unit: " + name)
    active = managed and ctl("is-active", "--quiet", SERVICE, required=False).returncode == 0
    if active:
        health()
    else:
        with socket.socket() as check:
            check.bind(("127.0.0.1", PORT))
    return managed, active


def deploy(archive):
    import fcntl
    os.umask(0o022)
    lock = open("/run/lock/push-ups-install.lock", "a")
    fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    managed, active = preflight()
    os.nice(10)
    build = digest(archive)[:16]
    target = BASE / "releases" / build
    current = BASE / "current"
    previous = current.resolve() if current.is_symlink() else None
    if previous == target and active:
        mode = wait_for_club()
        print("PUSH-UPS OK | already installed | mode=" + mode + " | sqlite=ok")
        return
    with tempfile.TemporaryDirectory(prefix=".push-ups-build-", dir="/opt") as folder:
        stage = Path(folder)
        release = unpack(archive, stage)
        print("Verified package", release, build, flush=True)
        if not managed:
            run("useradd", "--system", "--user-group", "--no-create-home", "--home-dir", str(STATE),
                "--shell", "/usr/sbin/nologin", OWNER)
            BASE.mkdir(mode=0o755)
            CONFIG.mkdir(mode=0o700)
            atomic_write(CONFIG / "club.env", (stage / "cloud/club-setup.env").read_bytes(), 0o600)
            atomic_write(BASE / ".managed", (MARK + "\n").encode())
        (BASE / "releases").mkdir(mode=0o755, exist_ok=True)
        if not target.exists():
            stage.chmod(0o755)
            stage.rename(target)
        else:
            require(not target.is_symlink() and target.is_dir(), "Unexpected release type")
            with zipfile.ZipFile(archive) as z:
                for rel, expected in json.loads(z.read("manifest.json"))["files"].items():
                    require(digest(target / rel)==expected, "Existing release differs: "+rel)
    run("runuser", "-u", OWNER, "--", str(target / "bin/node"), "--check", str(target / "cloud/server.mjs"))
    if previous and (STATE / "club.sqlite").is_file():
        run("runuser", "-u", OWNER, "--", "/usr/bin/python3", "-I", str(target / "cloud/backup.py"), timeout=130)
    before = {name:(UNITS / name).read_bytes() if (UNITS / name).is_file() else None for name in FILES}
    enabled = {name:managed and ctl("is-enabled", "--quiet", name, required=False).returncode==0
               for name in (SERVICE, TIMER)}
    timer_running = managed and ctl("is-active", "--quiet", TIMER, required=False).returncode==0
    try:
        select_release(target)
        run("systemd-analyze", "verify", "--man=no", *(str(target / "cloud" / name) for name in FILES))
        for name in FILES:
            atomic_write(UNITS / name, (target / "cloud" / name).read_bytes())
        ctl("daemon-reload")
        ctl("restart" if active else "start", SERVICE)
        mode = wait_for_club()
        ctl("enable", SERVICE, TIMER)
        ctl("start", TIMER)
        require(ctl("is-active", "--quiet", TIMER, required=False).returncode == 0, "Backup timer failed")
        print("PUSH-UPS OK | mode=" + mode + " | sqlite=ok | backups=on | 127.0.0.1:3387")
        print("Existing game services, firewall, DNS and web proxy were not modified.")
    except Exception:
        print("Restoring push-ups service state...", file=sys.stderr)
        if not timer_running:
            ctl("stop", TIMER, required=False)
        for name, was_enabled in enabled.items():
            if not was_enabled:
                ctl("disable", name, required=False)
        ctl("stop", SERVICE, required=False)
        if previous:
            select_release(previous)
        elif current.is_symlink():
            current.unlink()
        for name, content in before.items():
            if content is None:
                (UNITS / name).unlink(missing_ok=True)
            else:
                atomic_write(UNITS / name, content)
        ctl("daemon-reload")
        if active:
            ctl("start", SERVICE)
        raise


def main():
    parser = argparse.ArgumentParser(description="push-ups: private Linux service")
    parser.add_argument("--check", action="store_true", help="check the archive without installing")
    parser.add_argument("--install", action="store_true", help="install the service")
    args = parser.parse_args()
    archive = Path(sys.argv[0]).resolve()
    if args.check:
        with tempfile.TemporaryDirectory(prefix="push-ups-check-") as tmp:
            print("Verified package", unpack(archive, Path(tmp)))
    elif args.install:
        deploy(archive)
    else:
        parser.print_help()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("PUSH-UPS ERROR:", error, file=sys.stderr)
        sys.exit(1)
