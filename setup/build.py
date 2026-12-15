"""Build the portable app and the single-file Windows installer. No admin rights needed."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "cloud"))
from package_vds import windows_archive


def build(destination):
    framework = Path(os.environ["SystemRoot"]) / "Microsoft.NET/Framework/v4.0.30319"
    destination = destination.resolve()
    destination.mkdir(parents=True, exist_ok=True)
    windows = destination / "push-ups-windows.zip"
    installer = destination / "push-ups-Setup.exe"
    with tempfile.TemporaryDirectory(prefix="island-") as folder:
        tmp = Path(folder)
        subprocess.run([framework / "MSBuild.exe", "src/push-ups.csproj", "/nologo", "/target:Build",
                        "/property:Configuration=Release", "/property:IntermediateOutputPath=obj\\Ship\\",
                        "/property:OutputPath=" + str(tmp) + "\\", "/verbosity:minimal"], cwd=ROOT, check=True)
        windows.write_bytes(windows_archive(tmp / "push-ups.exe"))
        compiler = [framework / "csc.exe", "/nologo", "/optimize+", "/platform:anycpu", "/codepage:65001",
                    "/win32icon:src\\app.ico", "/win32manifest:src\\app.manifest",
                    "/r:System.IO.Compression.dll", "/r:Microsoft.CSharp.dll",
                    "/resource:" + str(windows) + ",payload.zip"]
        sources = [ROOT / "setup/Setup.cs", ROOT / "setup/Install.cs", ROOT / "setup/IslandUpdate.cs"]
        smoke = tmp / "SetupSmoke.exe"
        subprocess.run(compiler + ["/main:PushUps.Setup.SetupSmoke",
                                   "/target:exe", "/out:" + str(smoke)] + sources + [ROOT / "tests/SetupSmoke.cs"], cwd=ROOT, check=True)
        subprocess.run([smoke], check=True)
        subprocess.run(compiler + ["/target:winexe", "/out:" + str(installer)] + sources, cwd=ROOT, check=True)
    print(installer)
    print(windows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("destination", type=Path, default=ROOT / "dist", nargs="?")
    build(parser.parse_args().destination)
