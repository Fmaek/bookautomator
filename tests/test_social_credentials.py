"""Tests sans réseau : migration de la file et liste blanche des identifiants sociaux.
Lancer depuis la racine : python -m unittest tests.test_social_credentials
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import social_server as ss  # noqa: E402


class FakeKeyring:
    """Remplace le trousseau OS en mémoire."""

    def __init__(self):
        self.store = {}

    def get_password(self, service, key):
        return self.store.get((service, key))

    def set_password(self, service, key, value):
        self.store[(service, key)] = value

    def delete_password(self, service, key):
        self.store.pop((service, key))


class CredentialsTest(unittest.TestCase):
    def setUp(self):
        self.kr = FakeKeyring()
        self.tmp = tempfile.TemporaryDirectory()
        self.queue_file = Path(self.tmp.name) / "queue.json"
        for p in (mock.patch.object(ss, "keyring", self.kr),
                  mock.patch.object(ss, "HAS_KEYRING", True),
                  mock.patch.object(ss, "QUEUE_FILE", self.queue_file)):
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(self.tmp.cleanup)

    def test_platform_whitelist(self):
        self.assertTrue(ss.is_valid_platform("instagram"))
        self.assertTrue(ss.is_valid_platform("pexels"))
        for bad in ("", "../x", "tiktok", "Instagram", "__proto__"):
            self.assertFalse(ss.is_valid_platform(bad))
            with self.assertRaises(ValueError):
                ss.clean_credential(bad, {"username": "a", "password": "b"})

    def test_clean_credential_keeps_only_allowed_fields(self):
        out = ss.clean_credential("instagram", {"username": " u ", "password": "p", "extra": "x"})
        self.assertEqual(out, {"username": "u", "password": "p"})
        with self.assertRaises(ValueError):
            ss.clean_credential("instagram", {"username": "u"})
        self.assertEqual(ss.clean_credential("pexels", {"api_key": " abéc "}), {"api_key": "abc"})

    def test_refuses_when_keyring_missing(self):
        with mock.patch.object(ss, "HAS_KEYRING", False):
            with self.assertRaises(ss.KeyringUnavailable):
                ss.set_credential("pexels", {"api_key": "k"})
            self.assertEqual(ss.get_credential("pexels"), {})

    def test_queue_migration_strips_credentials_and_moves_them_to_keyring(self):
        legacy = [
            {"id": "1", "text": "a", "status": "pending",
             "credentials": {"instagram": {"username": "fake_user", "password": "fake_pwd"}}},
            {"id": "2", "text": "b", "status": "done"},
        ]
        self.queue_file.write_text(json.dumps(legacy), encoding="utf-8")

        q = ss.load_queue()

        self.assertTrue(all("credentials" not in i for i in q))
        on_disk = self.queue_file.read_text(encoding="utf-8")
        self.assertNotIn("fake_pwd", on_disk)
        self.assertNotIn("credentials", on_disk)
        self.assertEqual(ss.get_credential("instagram"), {"username": "fake_user", "password": "fake_pwd"})

    def test_legacy_does_not_overwrite_existing_keyring_entry(self):
        ss.set_credential("instagram", {"username": "current", "password": "x"})
        ss.adopt_legacy_credentials({"instagram": {"username": "old", "password": "y"}})
        self.assertEqual(ss.get_credential("instagram")["username"], "current")

    def test_new_queue_entries_have_no_credentials(self):
        item = ss.QueueItem(title="t", text="x", platforms=["instagram"],
                            credentials={"pexelsKey": "fake_key"})
        ss.add_to_queue(item)
        self.assertNotIn("fake_key", self.queue_file.read_text(encoding="utf-8"))
        self.assertEqual(ss.get_credential("pexels"), {"api_key": "fake_key"})


if __name__ == "__main__":
    unittest.main()
