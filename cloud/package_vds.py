"""Build the first-party VDS zipapp from a pinned, verified Linux Node archive."""
import argparse
import hashlib
import io
import json
import re
import tarfile
import zipfile
from pathlib import Path

CLOUD = Path(__file__).resolve().parent
PROJECT = CLOUD.parent
NODE = "node-v24.24.0-linux-x64"
SHA = "e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17"
APP = ("server.mjs", "package.json", "backup.py", "push-ups.service",
       "push-ups-backup.service", "push-ups-backup.timer", "club-setup.env",
       ".env.example", "publish.py")
FRONT = ("app.js", "index.html", "art.js", "mode.js", "paper.js", "stats.js", "style.css")
TYPE = {".webp", ".svg", ".woff2", ".txt"}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def windows_archive(executable):
    if not executable.is_file() or executable.read_bytes()[:2] != b"MZ":
        raise ValueError("Build the Windows application first")
    dist = PROJECT / "web/dist"
    files = [("push-ups.exe", executable)]
    files += [("web/" + name, dist / name) for name in FRONT]
    files += [("web/assets/" + f.name, f) for f in sorted((dist / "assets").iterdir())
              if f.is_file() and not f.is_symlink() and f.suffix in TYPE]
    result = io.BytesIO()
    with zipfile.ZipFile(result, "w") as archive:
        for name, path in files:
            info = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            archive.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
    return result.getvalue()


def build(node_tgz, destination, setup):
    if sha(node_tgz.read_bytes()) != SHA:
        raise ValueError("Check the Node.js archive hash")
    library = CLOUD / "node_modules/nodemailer"
    meta = json.loads((CLOUD / "package.json").read_text(encoding="utf-8-sig"))
    if json.loads((library / "package.json").read_text())["version"] != meta["dependencies"]["nodemailer"]:
        raise ValueError("Install locked dependencies in cloud first")
    windows = setup.read_bytes()
    if windows[:2] != b"MZ" or setup.name != "push-ups-Setup.exe":
        raise ValueError("Build push-ups-Setup.exe with setup/build.py first")
    files = {}

    def add(path, data):
        if path in files:
            raise ValueError(path)
        files[path] = sha(data)
        write("payload/"+path, data)

    def write(filename, data):
        item=zipfile.ZipInfo(filename, (2026,1,1,0,0,0))
        item.compress_type=zipfile.ZIP_DEFLATED
        z.writestr(item,data,compresslevel=5)

    with zipfile.ZipFile(destination, "w") as z:
        write("__main__.py", (CLOUD/"deploy.py").read_bytes())
        with tarfile.open(node_tgz, "r:xz") as tar:
            for name in ("bin/node", "LICENSE"):
                member = tar.getmember(NODE + "/" + name)
                if not member.isfile():
                    raise ValueError("Missing runtime")
                add(name if name=="bin/node" else "bin/NODE-LICENSE", tar.extractfile(member).read())
        add("cloud/push-ups-Setup.exe", windows)
        for name in APP:
            add("cloud/"+name, (CLOUD/name).read_bytes())
        dist = PROJECT / "web/dist"
        for name in FRONT:
            add("web/dist/"+name, (dist/name).read_bytes())
        for p in sorted((dist/"assets").iterdir()):
            if p.is_file() and p.suffix in TYPE and not p.is_symlink():
                add("web/dist/assets/"+p.name,p.read_bytes())
        for path in [library/"package.json", library/"LICENSE", *sorted((library/"dist").rglob("*"))]:
            if path.is_file() and not path.is_symlink():
                add("cloud/node_modules/nodemailer/"+path.relative_to(library).as_posix(),path.read_bytes())
        write("manifest.json",json.dumps({"release":meta["version"],"runtime":NODE,"files":files},sort_keys=True).encode())
    return sha(destination.read_bytes())


def launcher(archive, sha256, target):
    if not re.fullmatch(r"[a-zA-Z0-9._-]+@[a-zA-Z0-9][a-zA-Z0-9.-]+",target):
        raise ValueError("Use a regular SSH user@hostname")
    if not re.fullmatch(r"[a-zA-Z0-9._-]+\.pyz",archive):
        raise ValueError("Use a plain file name")
    remote = "push-ups-" + sha256[:16] + ".pyz"
    options = "-o StrictHostKeyChecking=yes -o UpdateHostKeys=no -o ConnectTimeout=18 -o ForwardAgent=no -o ClearAllForwardings=yes"
    return f"""@echo off
setlocal
cd /d "%~dp0"
echo push-ups - private installation on your Ubuntu VDS
echo This installs only push-ups on 127.0.0.1:3387 and its local backup timer.
echo No changes to Docker, Pterodactyl, Minecraft, DNS or firewall rules.
echo Use the regular SSH password at the OpenSSH prompts and at sudo.
echo Your password will not be displayed.
if not exist "{archive}" goto missing
echo [1/2] Sending the verified package...
scp.exe {options} -l 16384 "{archive}" {target}:{remote}
if errorlevel 1 goto failed
echo [2/2] Checking the hash, installing and testing the club...
ssh.exe -t {options} {target} "cd ~ && echo '{sha256}  {remote}' | sha256sum --check - && sudo /usr/bin/python3 -I ./{remote} --install"
if errorlevel 1 goto failed
echo Done. You can close this window.
pause
exit /b 0
:missing
echo Keep {archive} next to this launcher.
:failed
echo Installation was not confirmed. Share the error text only, never your passwords.
pause
exit /b 1
"""


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("node",type=Path)
    parser.add_argument("destination",type=Path)
    parser.add_argument("--target")
    parser.add_argument("--setup", type=Path)
    args=parser.parse_args()
    args.destination.mkdir(parents=True,exist_ok=True)
    file=args.destination/"push-ups-vds.pyz"
    result=build(args.node,file,args.setup or args.destination/"push-ups-Setup.exe")
    if args.target:
        (args.destination/"Install-push-ups.cmd").write_text(launcher(file.name,result,args.target),
                                                               encoding="ascii",newline="\r\n")
    print(file.name, file.stat().st_size,"bytes, SHA256",result)
