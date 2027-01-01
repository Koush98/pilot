import importlib.util
import io
import json
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

path = Path(__file__).resolve().parents[2] / "deploy/linux/configure-support-email.py"
spec = importlib.util.spec_from_file_location("pilot_smtp_setup", path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class Response:
    def __init__(self, value): self.value = value
    def __enter__(self): return self
    def __exit__(self, *_): pass
    def read(self): return json.dumps(self.value).encode()


class SetupTests(unittest.TestCase):
    def test_authenticates_before_saving_and_disables_reminders(self):
        requests = []
        def api(request, timeout):
            requests.append(request)
            if request.method == "GET":
                return Response({"hasPassword": False, "reminderDaysBefore": 7, "reminderSubject": "Reminder", "reminderBody": "Body", "version": 0})
            body = json.loads(request.data)
            self.assertEqual(body["password"], "secret-test-only")
            self.assertEqual(body["senderEmail"], module.ADDRESS)
            self.assertTrue(body["useTls"])
            self.assertFalse(body["renewalRemindersEnabled"])
            return Response({"hasPassword": True, "senderEmail": module.ADDRESS})
        output = io.StringIO()
        with mock.patch.object(module.os, "geteuid", return_value=0, create=True), \
             mock.patch.object(module.sys.stdin, "isatty", return_value=True), \
             mock.patch.object(module.subprocess, "check_output", return_value="123"), \
             mock.patch("builtins.open", mock.mock_open(read_data=b"PLATFORM_ADMIN_KEY=unit-test-key\0")), \
             mock.patch.object(module.getpass, "getpass", return_value="secret-test-only"), \
             mock.patch.object(module.smtplib, "SMTP") as smtp, \
             mock.patch.object(module.urllib.request, "urlopen", side_effect=api), \
             redirect_stdout(output), redirect_stderr(output):
            module.main()
        self.assertEqual([request.method for request in requests], ["GET", "PUT"])
        smtp.return_value.__enter__.return_value.starttls.assert_called_once()
        smtp.return_value.__enter__.return_value.login.assert_called_once_with(module.ADDRESS, "secret-test-only")
        self.assertNotIn("secret-test-only", output.getvalue())
        self.assertNotIn("unit-test-key", output.getvalue())

    def test_wrong_credential_does_not_save(self):
        requests = []
        def api(request, timeout):
            requests.append(request.method)
            return Response({"hasPassword": False})
        with mock.patch.object(module.os, "geteuid", return_value=0, create=True), \
             mock.patch.object(module.sys.stdin, "isatty", return_value=True), \
             mock.patch.object(module.subprocess, "check_output", return_value="123"), \
             mock.patch("builtins.open", mock.mock_open(read_data=b"PLATFORM_ADMIN_KEY=unit-test-key\0")), \
             mock.patch.object(module.getpass, "getpass", return_value="wrong-password"), \
             mock.patch.object(module.smtplib, "SMTP") as smtp, \
             mock.patch.object(module.urllib.request, "urlopen", side_effect=api), \
             redirect_stdout(io.StringIO()):
            smtp.return_value.__enter__.return_value.login.side_effect = module.smtplib.SMTPAuthenticationError(535, b"rejected")
            with self.assertRaises(module.smtplib.SMTPAuthenticationError): module.main()
        self.assertEqual(requests, ["GET"])


if __name__ == "__main__": unittest.main()
