"""Enable HTTPS on the existing Nginx server, then optionally configure Yandex Mail."""
import getpass
import json
import os
from pathlib import Path
import re
import shutil
import smtplib
import ssl
import subprocess
import sys
import tempfile
import time

NAME = "push-ups.fun"
MARK = "# managed by push-ups"
SITE = Path("/etc/nginx/conf.d/push-ups.conf")
MAIL = Path("/etc/push-ups/club.env")
ACME = Path("/var/www/push-ups-acme")
CERT = Path("/etc/letsencrypt/live/push-ups.fun")
HOOK = Path("/etc/letsencrypt/renewal-hooks/deploy/80-push-ups")
PATH = "/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin"


def run(*args, capture=False, timeout=40):
    return subprocess.run(args, check=True, timeout=timeout, text=True,
                          env={"PATH": PATH, "LC_ALL": "C.UTF-8", "HOME": "/root"},
                          stdout=subprocess.PIPE if capture else None).stdout


def write(path, data, mode=0o644):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.chmod(f.name, mode)
    os.replace(f.name, path)


def config(tls):
    default = "return 404;" if not tls else "return 308 https://push-ups.fun$request_uri;"
    result = MARK + """
server {
    listen 80;
    server_name push-ups.fun www.push-ups.fun;
    location ^~ /.well-known/acme-challenge/ { root /var/www/push-ups-acme; }
    location / { """ + default + """ }
}
"""
    if tls:
        result += """
server {
    listen 443 ssl;
    server_name push-ups.fun www.push-ups.fun;
    ssl_certificate /etc/letsencrypt/live/push-ups.fun/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/push-ups.fun/privkey.pem;
    if ($host = www.push-ups.fun) { return 308 https://push-ups.fun$request_uri; }
    client_max_body_size 3m;
    add_header X-Content-Type-Options nosniff always;
    location / {
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_pass http://127.0.0.1:3387;
    }
}
"""
    return result.encode()


def reload_nginx():
    run("nginx", "-t")
    run("systemctl", "reload", "nginx")
    time.sleep(1)


def health(https=False):
    base = ["curl", "-fsS", "--max-time", "5", "--noproxy", "*"]
    url = "http://127.0.0.1:3387"
    if https:
        base.extend(["--resolve", NAME + ":443:127.0.0.1"])
        url = "https://" + NAME
    result = json.loads(run(*base, url + "/healthz", capture=True))
    if result.get("service") != "push-ups" or result.get("database") != "ok" or not result.get("ok"):
        raise RuntimeError("Unexpected response from push-ups")
    return result["mode"]


def publish():
    health()
    run("systemctl", "is-active", "--quiet", "nginx")
    if not SITE.parent.is_dir() or SITE.is_symlink() or HOOK.is_symlink() or ACME.is_symlink():
        raise RuntimeError("Check Nginx paths")
    old = SITE.read_bytes() if SITE.exists() else None
    if old is not None and old not in [config(True), config(False)]:
        raise RuntimeError("Existing configuration was left intact: " + str(SITE))
    original = run("nginx", "-T", capture=True)
    lines = re.findall(r"(?m)^\s*server_name\s+([^;]+);", original)
    found = [x for x in lines if set(x.split()) & {NAME, "www." + NAME}]
    if len(found) > (2 if old == config(True) else 1 if old else 0):
        raise RuntimeError("Another Nginx site already uses this domain")
    hook = b"""#!/bin/sh
# managed by push-ups
[ "$RENEWED_LINEAGE" = /etc/letsencrypt/live/push-ups.fun ] || exit 0
/usr/sbin/nginx -t && /usr/bin/systemctl reload nginx
"""
    if HOOK.exists() and HOOK.read_bytes() != hook:
        raise RuntimeError("Existing renewal hook was left intact")
    ACME.mkdir(mode=0o755, parents=True, exist_ok=True)
    try:
        if not (CERT / "fullchain.pem").is_file() or not (CERT / "privkey.pem").is_file():
            write(SITE, config(False))
            reload_nginx()
            if "server_name push-ups.fun www.push-ups.fun;" not in run("nginx", "-T", capture=True):
                raise RuntimeError("Nginx did not load the new site")
            run("certbot", "certonly", "--webroot", "-w", str(ACME), "--cert-name", NAME,
                "-d", NAME, "-d", "www." + NAME, "--keep-until-expiring", timeout=360)
        write(SITE, config(True))
        reload_nginx()
        health(True)
        HOOK.parent.mkdir(parents=True, exist_ok=True)
        write(HOOK, hook, 0o755)
    except BaseException:
        if old is None:
            SITE.unlink(missing_ok=True)
        else:
            write(SITE, old)
        reload_nginx()
        raise
    print("HTTPS OK | https://push-ups.fun", flush=True)


def mail():
    if not sys.stdin.isatty() or not sys.stderr.isatty():
        raise RuntimeError("Open an interactive SSH terminal to set up mail")
    if MAIL.is_symlink() or not MAIL.is_file():
        raise RuntimeError("Club configuration not found")
    address = input("Yandex sender email (Enter to skip): ").strip().lower()
    if not address:
        print("SMTP skipped. Run publish.py --mail later.")
        return
    if not re.fullmatch(r"[a-z0-9._+-]+@(?:ya\.ru|yandex\.(?:ru|com|by|kz|uz))", address):
        raise RuntimeError("Use the full address of the Yandex mailbox")
    secret = getpass.getpass("Yandex app password (hidden): ").replace(" ", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{8,128}", secret):
        raise RuntimeError("Invalid app password format")
    try:
        with smtplib.SMTP_SSL("smtp.yandex.ru", 465, timeout=16, context=ssl.create_default_context()) as server:
            server.login(address, secret)
    except (OSError, smtplib.SMTPException):
        raise RuntimeError("Yandex SMTP check failed. Mail settings were left intact.") from None
    config_text = ("CLUB_MODE=club\nPUBLIC_ORIGIN=https://push-ups.fun\nCLUB_REGISTRATION=open\n"
                   "CLUB_TZ=Europe/Minsk\nPORT=3387\nSMTP_HOST=smtp.yandex.ru\nSMTP_PORT=465\n"
                   "SMTP_USER=" + address + "\nSMTP_FROM=" + address + "\nSMTP_PASS=" + secret + "\n")
    old = MAIL.read_bytes()
    try:
        write(MAIL, config_text.encode(), 0o600)
        run("systemctl", "restart", "push-ups.service")
        for _ in range(20):
            time.sleep(.5)
            try:
                if health(True) == "club":
                    print("PUSH-UPS LIVE | HTTPS OK | SMTP OK | registration open | 7 seats")
                    return
            except (subprocess.CalledProcessError, ValueError):
                continue
        raise RuntimeError("Club health check failed")
    except BaseException:
        write(MAIL, old, 0o600)
        run("systemctl", "restart", "push-ups.service")
        raise


def main():
    if os.geteuid() != 0:
        raise RuntimeError("Run as administrator using sudo")
    os.umask(0o022)
    if "--mail" not in sys.argv:
        publish()
    if "--https" not in sys.argv:
        if health(True) == "club" and "--mail" not in sys.argv:
            print("Club already active. Existing settings preserved.")
        else:
            mail()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("PUSH-UPS SETUP:", error, file=sys.stderr)
        sys.exit(1)
