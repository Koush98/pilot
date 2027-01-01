import base64
import importlib.util
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

path = Path(__file__).resolve().parents[2] / 'deploy/linux/pilot-health-alert.py'
spec = importlib.util.spec_from_file_location('pilot_health_alert', path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class AlertTests(unittest.TestCase):
    def test_sends_to_support_over_tls_and_throttles_repeats(self):
        settings = {'host': 'smtp.example.test', 'port': 587, 'tls': True, 'sender': module.RECIPIENT,
                    'username': module.RECIPIENT, 'password': base64.b64encode(b'x' * 32).decode()}
        output = io.StringIO()
        with tempfile.TemporaryDirectory() as temporary, \
             mock.patch.object(module, 'MARKER', Path(temporary) / 'sent'), \
             mock.patch.object(module.sys, 'argv', ['pilot-health-alert']), \
             mock.patch.object(module.Path, 'read_text', return_value='PLATFORM_SECRET_ENCRYPTION_KEY=unit-test-key\n'), \
             mock.patch.object(module.subprocess, 'check_output', return_value=json.dumps(settings)), \
             mock.patch.object(module, 'AESGCM') as cipher, \
             mock.patch.object(module.smtplib, 'SMTP') as smtp, redirect_stdout(output):
            cipher.return_value.decrypt.return_value = b'private-mailbox-password'
            module.main()
            module.main()
            session = smtp.return_value.__enter__.return_value
            session.starttls.assert_called_once()
            session.send_message.assert_called_once()
            self.assertEqual(session.send_message.call_args.args[0]['To'], module.RECIPIENT)
            self.assertTrue(module.MARKER.exists())
        self.assertNotIn('private-mailbox-password', output.getvalue())
        self.assertNotIn('unit-test-key', output.getvalue())


if __name__ == '__main__': unittest.main()
