#!/usr/bin/env python3
"""Send an owner alert on local health failure, without logging credentials."""
import base64
import hashlib
import json
import os
import shlex
import smtplib
import ssl
import subprocess
import sys
import time
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from pathlib import Path
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

MARKER = Path('/run/pilot-health-alert.sent')
RECIPIENT = 'support@mypilot.in'


def main():
    test = sys.argv[1:] == ['--test']
    if sys.argv[1:] and not test:
        raise RuntimeError('Unsupported argument')
    if not test and MARKER.exists() and time.time() - MARKER.stat().st_mtime < 21600:
        print('A health alert was sent recently; suppressing a duplicate.')
        return
    lines = Path('/etc/pilot/api.env').read_text().splitlines()
    entries = [line.partition('=')[2] for line in lines if line.startswith('PLATFORM_SECRET_ENCRYPTION_KEY=')]
    if len(entries) != 1:
        raise RuntimeError('Encryption key is unavailable')
    key_parts = shlex.split(entries[0], comments=True)
    if len(key_parts) != 1:
        raise RuntimeError('Encryption key is invalid')
    key = hashlib.sha256(key_parts[0].encode()).digest()
    sql = '''SELECT json_build_object('host', "Host", 'port', "Port", 'tls', "UseTls", 'sender', "SenderEmail", 'username', "Username", 'password', "PasswordCiphertext") FROM portal_mail_settings WHERE "Id" = 'global' '''
    settings = json.loads(subprocess.check_output(['sudo', '-u', 'postgres', 'psql', '-d', 'pilot', '-At', '-c', sql], text=True))
    if not settings['tls'] or not settings['host'] or not settings['sender']:
        raise RuntimeError('Secure SMTP is not configured')
    encrypted = base64.b64decode(settings['password'], validate=True)
    password = AESGCM(key).decrypt(encrypted[:12], encrypted[28:] + encrypted[12:28], None).decode()
    message = EmailMessage()
    message['From'] = settings['sender']
    message['To'] = RECIPIENT
    message['Subject'] = 'Pilot health monitoring test' if test else 'Pilot server health check needs attention'
    message['Date'] = formatdate(usegmt=True)
    message['Message-ID'] = make_msgid(domain='mypilot.in')
    message.set_content('This is a Pilot monitoring test. No action is required.' if test else
        'A Pilot server health check failed. Review journalctl -u pilot-health-check.service and the server status. This message contains no customer data.')
    with smtplib.SMTP(settings['host'], int(settings['port']), timeout=20) as smtp:
        smtp.ehlo_or_helo_if_needed()
        smtp.starttls(context=ssl.create_default_context())
        smtp.ehlo()
        smtp.login(settings['username'] or settings['sender'], password)
        smtp.send_message(message)
    if not test:
        fd = os.open(MARKER, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        os.close(fd)
    print('Pilot health alert sent.')


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('Could not send Pilot health alert; check SMTP and PostgreSQL availability.', file=sys.stderr)
        sys.exit(1)
