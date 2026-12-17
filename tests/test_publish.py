"""Exercise the deployment helper without network calls, real mail or systemd."""
from pathlib import Path
import smtplib
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cloud"))
import publish


class Registration(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.config = Path(tmp.name) / "club.env"
        self.original = b"CLUB_MODE=setup\nCLUB_TZ=Europe/Minsk\nPORT=3387\n"
        self.config.write_bytes(self.original)
        self.enterContext(patch.object(publish, "MAIL", self.config))
        self.enterContext(patch("sys.stdin.isatty", return_value=True))
        self.enterContext(patch("sys.stderr.isatty", return_value=True))
        self.enterContext(patch("getpass.getpass", return_value="sampleonly"))
        self.enterContext(patch("time.sleep"))
        self.smtp = self.enterContext(patch("smtplib.SMTP_SSL"))
        self.health = self.enterContext(patch.object(publish, "health", side_effect=["setup", "club"]))
        self.run = self.enterContext(patch.object(publish, "run", return_value='{"open":false}'))

    def setup_mail(self, sender="sender@mail.ru"):
        with patch("builtins.input", side_effect=["Me@example.org, me@example.org", sender]):
            publish.configure("mail")

    def test_mail_starts_invite_only(self):
        self.setup_mail()
        data = self.config.read_text()
        self.assertIn("CLUB_EMAILS=me@example.org\n", data)
        self.assertIn("CLUB_REGISTRATION=invite", data)
        self.assertIn("CLUB_TZ=Europe/Minsk", data)
        self.assertIn("SMTP_HOST=smtp.mail.ru", data)
        self.assertNotIn("CLUB_MODE=setup", data)
        self.assertEqual(self.smtp.call_args.args, ("smtp.mail.ru", 465))
        self.smtp.return_value.__enter__.return_value.login.assert_called_once_with("sender@mail.ru", "sampleonly")

    def test_bad_password_keeps_club_locked(self):
        self.smtp.return_value.__enter__.return_value.login.side_effect = smtplib.SMTPAuthenticationError(535, b"denied")
        with self.assertRaisesRegex(RuntimeError, "SMTP login rejected"):
            self.setup_mail("sender@ya.ru")
        self.assertEqual(self.smtp.call_args.args, ("smtp.yandex.ru", 465))
        self.assertEqual(self.config.read_bytes(), self.original)
        self.run.assert_not_called()

    def test_wrong_mode_rolls_back(self):
        self.run.return_value = '{"open":true}'
        with self.assertRaisesRegex(RuntimeError, "registration mode"):
            self.setup_mail()
        self.assertEqual(self.config.read_bytes(), self.original)
        self.assertEqual(self.run.call_args.args, ("systemctl", "restart", "push-ups.service"))

    def test_empty_list_cancels(self):
        with patch("builtins.input", return_value=""):
            publish.configure("mail")
        self.assertEqual(self.config.read_bytes(), self.original)
        self.smtp.assert_not_called()

    def test_change_access_without_changing_mail(self):
        self.setup_mail()
        self.health.side_effect = None
        self.health.return_value = "club"
        self.run.return_value = '{"open":true}'
        publish.configure("open")
        self.assertNotIn("CLUB_EMAILS=", self.config.read_text())
        self.assertIn("CLUB_REGISTRATION=open", self.config.read_text())
        self.run.return_value = '{"open":false}'
        with patch("builtins.input", return_value="a@example.org,b@example.com"):
            publish.configure("allowlist")
        data = self.config.read_text()
        self.assertIn("CLUB_EMAILS=a@example.org,b@example.com", data)
        self.assertIn("SMTP_PASS=sampleonly", data)
        self.assertNotIn("CLUB_REGISTRATION=open", data)

    def test_terminal_paste_and_retry(self):
        answers = ["missing-domain", "\x1b[200~Name111@Yandex.ru\u200b\x1b[201~",
                   "no-host", "\ufeffSender@yandex.ru"]
        with patch("builtins.input", side_effect=answers), \
                patch("getpass.getpass", return_value="\x1b[200~AbCd 1234\x1b[201~"):
            publish.configure("mail")
        self.assertIn("CLUB_EMAILS=name111@yandex.ru\n", self.config.read_text())
        self.smtp.return_value.__enter__.return_value.login.assert_called_once_with("sender@yandex.ru", "AbCd1234")

    def test_retry_can_cancel_without_sending_or_writing(self):
        with patch("builtins.input", side_effect=["not-an-email", ""]):
            publish.configure("mail")
        self.assertEqual(self.config.read_bytes(), self.original)
        self.smtp.assert_not_called()
        self.run.assert_not_called()

    def test_allow_all_eight_members(self):
        addresses = ",".join(f"{i}@example.org" for i in range(8))
        self.assertEqual(publish.invitations(addresses)["CLUB_EMAILS"], addresses)

    def test_reject_invalid_addresses(self):
        for raw in ["", "a@invalid", "a@example.org\nCLUB_REGISTRATION=open",
                    ",".join(f"{i}@example.org" for i in range(9))]:
            with self.assertRaises(ValueError):
                publish.invitations(raw)
        with self.assertRaises(ValueError):
            publish.sender_host("sender@mail.ru.example.org")
