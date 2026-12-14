"""Exercise the installed assembler in the offline, unprivileged worker."""
import hashlib
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, "/usr/local/lib")
import android16


class Android16Test(unittest.TestCase):
    def test_pinned_package(self):
        def fetch(url, destination):
            self.assertTrue(url.startswith(f"{android16.REPOSITORY}/-/raw/{revision}/"))
            destination.write_bytes(destination.name.encode())

        revision = "a" * 40
        hashes = {
            path: hashlib.sha256(Path(path).name.encode()).hexdigest()
            for path in android16.FILES
        }
        output = Path("/output/package.zip")
        self.assertNotEqual(0, os.getuid())
        with patch.dict(android16.FILES, hashes):
            android16.assemble(revision, output, fetch)
            with ZipFile(output) as package:
                self.assertEqual(package.read("system/product/priv-app/PrebuiltGmsCore/PrebuiltGmsCore.apk"),
                                 b"PrebuiltGmsCore.apk.00PrebuiltGmsCore.apk.01")
                self.assertIn("system/system_ext/priv-app/GoogleServicesFramework/GoogleServicesFramework.apk", package.namelist())
                self.assertIn("system/product/priv-app/Phonesky/Phonesky.apk", package.namelist())
                for entry in package.infolist():
                    self.assertTrue(entry.filename.startswith("system/"))
                    self.assertEqual(entry.external_attr >> 16, 0o100644)
            original = output.read_bytes()
            android16.assemble(revision, output, fetch)
            self.assertEqual(original, output.read_bytes())
            with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                android16.assemble(revision, output, lambda _, path: path.write_bytes(b"changed"))
            self.assertEqual(original, output.read_bytes())
            with self.assertRaisesRegex(ValueError, "immutable"):
                android16.assemble("main", output, fetch)


unittest.main()
