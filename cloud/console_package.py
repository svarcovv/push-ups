"""Prepare an operator-driven transfer for an already open Ubuntu SSH console."""
import argparse
import hashlib
from pathlib import Path
import zipfile



def make_bundle(release, output):
    output.mkdir(exist_ok=True, parents=True)
    kit = output / "push-ups-console.zip"
    with zipfile.ZipFile(release) as source, zipfile.ZipFile(kit, "w", compression=zipfile.ZIP_DEFLATED) as z:
        for name in sorted(source.namelist()):
            if name.startswith(("payload/bin/", "payload/cloud/node_modules/nodemailer/")):
                continue
            z.writestr(source.getinfo(name), source.read(name))
    sha = hashlib.sha256(kit.read_bytes()).hexdigest()
    receive = (
        "(umask 077; cd ~ || exit 1; d=$(mktemp -d ./push-ups.XXXXXXXX) || exit 1; cd \"$d\" || exit 1; "
        "trap 'stty echo' EXIT; stty -echo || exit 1; echo 'READY FOR PACKAGE'; "
        "sed -n '/^END_PUSH_UPS$/q;p' | base64 -d > club.zip; stty echo; "
        f"echo '{sha}  club.zip' | sha256sum --check - && "
        "sudo /usr/bin/python3 -I ./club.zip --install && "
        "sudo /usr/bin/python3 -I /opt/push-ups/current/cloud/publish.py)"
    )
    (output / "receive-push-ups.txt").write_text(receive, encoding="ascii")
    # No keyboard automation. Only the operator pastes into the SSH console.
    launcher = rf"""@echo off
setlocal
cd /d "%~dp0"
echo push-ups - use the SSH window where you are already logged in.
echo This helper copies the command and the package to your clipboard in two steps.
echo The VDS will verify the update and start the HTTPS and Yandex Mail setup.
echo Do not paste the package until SSH displays READY FOR PACKAGE.
echo.
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; if((Get-FileHash -LiteralPath 'push-ups-console.zip' -Algorithm SHA256).Hash -ne '{sha}'){{throw 'Package checksum failed'}}; if((Get-FileHash -LiteralPath 'receive-push-ups.txt' -Algorithm SHA256).Hash -ne '{hashlib.sha256(receive.encode()).hexdigest()}'){{throw 'Command checksum failed'}}; Set-Clipboard -Value ([IO.File]::ReadAllText((Resolve-Path 'receive-push-ups.txt').Path))"
if errorlevel 1 goto failed
echo [1/2] Command copied. Paste into the open SSH window, then press Enter.
echo Wait for READY FOR PACKAGE there. Then return to THIS window and press Enter.
set /p "ready=> "
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $b=[IO.File]::ReadAllBytes((Resolve-Path 'push-ups-console.zip').Path); if([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($b)).Replace('-','') -ne '{sha}'){{throw 'Package checksum failed'}}; $s=[Convert]::ToBase64String($b); $s=$s -replace '(.{{512}})',('$1'+[Environment]::NewLine); Set-Clipboard -Value ($s+[Environment]::NewLine+'END_PUSH_UPS')"
if errorlevel 1 goto failed
echo [2/2] Package copied. Paste into SSH only if it says READY FOR PACKAGE.
echo This is a large paste. Confirm it, press Enter in SSH and wait for club.zip: OK.
echo Enter your sudo password ONLY in the SSH window when prompted.
echo Wait for HTTPS OK. Enter the sending address in SSH or press Enter to skip mail.
echo Use a Yandex app password only in SSH. You may close this helper now.
pause
exit /b 0
:failed
echo Clipboard preparation failed. Do not paste anything into SSH.
echo If SSH was waiting for the package, press Ctrl+C in SSH.
pause
exit /b 1
"""
    (output / "Copy-to-SSH.cmd").write_text(launcher,encoding="ascii",newline="\r\n")
    return sha


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("release",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    print("Transfer package SHA256:", make_bundle(args.release,args.output))
