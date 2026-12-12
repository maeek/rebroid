"""Install the OCR runtime with one provider of the cv2 module."""

import base64
import hashlib
import re
from importlib.metadata import distributions
from os import environ
from pathlib import Path
from subprocess import run
from sys import executable
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile


# PaddleX requires the GUI build `opencv-contrib-python` and checks for it by
# distribution name before importing cv2. A metadata-only alias with that name
# depends on the pinned headless build, so pip resolves PaddleX's exact pin
# without installing a second cv2 or the GUI system libraries.
ALIAS = "opencv-contrib-python"
HEADLESS = "opencv-contrib-python-headless"
REQUIREMENTS = Path(__file__).with_name("requirements-runtime.txt")


def canonical(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def headless_version() -> str:
    for line in REQUIREMENTS.read_text(encoding="utf-8").splitlines():
        name, separator, version = line.partition("==")
        if separator and canonical(name.strip()) == HEADLESS:
            return version.strip()
    raise ValueError(f"Pin {HEADLESS} in {REQUIREMENTS.name}.")


def build_alias(version: str, destination: Path) -> Path:
    dist_info = f"{ALIAS.replace('-', '_')}-{version}.dist-info"
    files = {
        f"{dist_info}/METADATA": (
            "Metadata-Version: 2.1\n"
            f"Name: {ALIAS}\n"
            f"Version: {version}\n"
            f"Summary: Alias for {HEADLESS}, which provides cv2.\n"
            f"Requires-Dist: {HEADLESS}=={version}\n"
        ),
        f"{dist_info}/WHEEL": (
            "Wheel-Version: 1.0\n"
            "Generator: rebroid-install-runtime\n"
            "Root-Is-Purelib: true\n"
            "Tag: py3-none-any\n"
        ),
    }
    record = []
    for name, content in files.items():
        data = content.encode()
        digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).decode().rstrip("=")
        record.append(f"{name},sha256={digest},{len(data)}")
    record.append(f"{dist_info}/RECORD,,")
    files[f"{dist_info}/RECORD"] = "\n".join(record) + "\n"

    wheel = destination / f"{ALIAS.replace('-', '_')}-{version}-py3-none-any.whl"
    with ZipFile(wheel, "w", ZIP_DEFLATED) as archive:
        for name, content in files.items():
            archive.writestr(name, content)
    return wheel


def main() -> None:
    pip_environment = dict(environ)
    # Tooling can live on PYTHONPATH during a container build. Install runtime
    # dependencies into the actual environment even if tools share them.
    pip_environment.pop("PYTHONPATH", None)
    version = headless_version()
    with TemporaryDirectory() as temporary:
        alias = build_alias(version, Path(temporary))
        run(
            [executable, "-m", "pip", "install", "--no-compile", "--only-binary=:all:", "-r", REQUIREMENTS, alias],
            check=True,
            env=pip_environment,
        )

    opencv = {
        canonical(dist.metadata["Name"]): dist
        for dist in distributions()
        if canonical(dist.metadata["Name"]).startswith("opencv-")
    }
    if opencv.keys() != {ALIAS, HEADLESS}:
        raise ValueError(f"Expected only {HEADLESS} and its alias, found {sorted(opencv)}")
    alias_files = {file.parts[0] for file in opencv[ALIAS].files or ()}
    if opencv[ALIAS].version != version or alias_files != {f"{ALIAS.replace('-', '_')}-{version}.dist-info"}:
        raise ValueError(f"{ALIAS} must be the metadata-only alias for {HEADLESS}=={version}.")


if __name__ == "__main__":
    main()
