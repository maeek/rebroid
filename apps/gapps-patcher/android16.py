"""Assemble the reviewed Android-Generic x86_64 files without running upstream code."""

import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from zipfile import ZipFile, ZipInfo

REPOSITORY = "https://gitlab.com/android-generic/vendor_gapps"

# Insertion order is part of the reproducible archive. Only GmsCore is chunked.
FILES = {
    "x86_64/product/priv-app/PrebuiltGmsCore/PrebuiltGmsCore.apk.00":
        "023999f9da854d63425f33e8791c6573693606833f3d3e90faaf864d00e95929",
    "x86_64/product/priv-app/PrebuiltGmsCore/PrebuiltGmsCore.apk.01":
        "910ae49baa5a5c74e27996effb95c2df45150a187f57c4595a2b7c8672846b28",
    "x86_64/product/priv-app/Phonesky/Phonesky.apk":
        "f8927c214b64ba7155d2d515406b7d39fe429a7cacd285ab96b2115042c9252f",
    "common/system_ext/priv-app/GoogleServicesFramework/GoogleServicesFramework.apk":
        "41c0d547ac1466e87ccf783e36192cacbda0f6010128327a2503b4330dc8b534",
    "common/product/etc/permissions/privapp-permissions-google-product.xml":
        "fe77e2a1b116cb9ade3d73e65ecc73ca6f4e11fb9fbee1f9810017138c98aa86",
    "common/system_ext/etc/permissions/privapp-permissions-google-system-ext.xml":
        "9fa1a0cc067411bba99803e216db8485fe5b921771fa2b9bfeb0ea1d9ee0c805",
    "common/product/etc/default-permissions/default-permissions-google.xml":
        "4513efc5d1e2efe0619d1b3551a6016813a02beb862c849ef6d6e26f7335ea9c",
    "common/product/etc/sysconfig/google.xml":
        "edf812885b78966b74f121d13d1ef7120aeab2b51211182b709bfb3c93b91330",
    "common/product/etc/sysconfig/google-hiddenapi-package-allowlist.xml":
        "47612877a9484d9426a9964843016f0da34153f7f1446fbabcfba7e469790cd1",
    "common/product/etc/sysconfig/sysconfig-mtg.xml":
        "1168d925f94032c7e464e225f8eda63f530bfae9d200630e4ed65bcc8bc2a9d3",
    "common/product/etc/init/gapps.rc":
        "29e185019f9f244adc396e40e2ee1d482fd98d515f4aec9feacd6b685cab1a66",
    "common/product/priv-app/GooglePartnerSetup/GooglePartnerSetup.apk":
        "e9fb81095b86cf2429040f45bf0be7f75481a30dbd5b80e26c9d3210a5ac7971",
    "common/product/etc/security/fsverity/gms_fsverity_cert.der":
        "1a78f5d70b87441c7d13384179e377f4f3105be25814eef05cd95d1b736775b9",
    "common/system_ext/priv-app/GoogleFeedback/GoogleFeedback.apk":
        "6b2ecd2f310410bc368202e9d97ef7b443d7c02947c845dd351b04ec040683f3",
    "common/product/app/GoogleContactsSyncAdapter/GoogleContactsSyncAdapter.apk":
        "5396a4ddf818f69a51d34a10ab23c8356add171ef2394f5bbca9e63b74594f4e",
    "common/product/app/GoogleCalendarSyncAdapter/GoogleCalendarSyncAdapter.apk":
        "0b3aa6f8d4bc16645b26136dbc228f3a0fe503c01f54892f577715f61e3ef5a7",
}


def download(url, destination):
    result = subprocess.run([
        "curl", "--fail", "--silent", "--location", "--write-out", "%{http_code}",
        "--proto", "=https", "--proto-redir", "=https",
        "--connect-timeout", "20", "--max-time", "600",
        "--retry", "3", "--retry-max-time", "180",
        "--max-filesize", str(110 * 1024 * 1024), "--output", str(destination), url,
    ], stdout=subprocess.PIPE, text=True)
    if result.stdout == "429":
        raise ValueError("GitLab download limit reached. Retry the build later.")
    result.check_returncode()


def assemble(revision, output, fetch=download):
    if not re.fullmatch("[0-9a-f]{40}", revision):
        raise ValueError("Expected an immutable source revision")
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        staging = Path(temp)
        for source, expected in FILES.items():
            arch, path = source.split("/", 1)
            part = staging / source
            part.parent.mkdir(parents=True, exist_ok=True)
            print(f"Fetching {part.name}", flush=True)
            fetch(f"{REPOSITORY}/-/raw/{revision}/{arch}/proprietary/{path}", part)
            with part.open("rb") as stream:
                if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
                    raise ValueError(f"SHA-256 mismatch for {part.name}")

        # Fixed metadata and no compression make the output independently
        # verifiable by the orchestrator, including on cache hits.
        archive = staging / "package.zip"
        with ZipFile(archive, "x") as package:
            for source in FILES:
                if source.endswith(".01"):
                    continue
                path = source.split("/", 1)[1].removesuffix(".00")
                entry = ZipInfo(f"system/{path}")
                entry.external_attr = 0o100644 << 16
                parts = [source]
                if source.endswith(".00"):
                    parts.append(source[:-2] + "01")
                with package.open(entry, "w") as target:
                    for part in parts:
                        with (staging / part).open("rb") as stream:
                            shutil.copyfileobj(stream, target)
        archive.replace(output)


if __name__ == "__main__":
    if os.environ["SOURCE_REPOSITORY"] != REPOSITORY + ".git":
        raise SystemExit("Unexpected Android 16 package source")
    try:
        assemble(os.environ["SOURCE_REVISION"], Path("/output/package.zip"))
    except subprocess.CalledProcessError:
        raise SystemExit("Failed to download the pinned Android 16 package files.")
    except ValueError as error:
        raise SystemExit(str(error))
