#!/usr/bin/env python3
"""Configure Pilot SMTP locally without printing or storing plaintext credentials."""
import getpass
import http.client
import json
import os
import smtplib
import ssl
import subprocess
import sys

ADDRESS = "support@mypilot.in"
HOST = "smtpout.secureserver.net"
PORT = 587  # STARTTLS, verified against the provider from this VPS.
PATH = "/api/v1/platform-admin/email"


def main():
    if os.geteuid() != 0 or not sys.stdin.isatty():
        raise RuntimeError("Run this helper as root in an interactive terminal.")
    pid = int(subprocess.check_output(["systemctl", "show", "--property=MainPID", "--value", "pilot-api"], text=True).strip())
    if pid <= 1:
        raise RuntimeError("Pilot API is not running.")
    with open(f"/proc/{pid}/environ", "rb") as source:
        environment = dict(item.split(b"=", 1) for item in source.read().split(b"\0") if b"=" in item)
    key = environment.get(b"PLATFORM_ADMIN_KEY", b"").decode("utf-8")
    if not key:
        raise RuntimeError("The running API has no platform owner key.")

    def api(method, payload=None):
        body = json.dumps(payload).encode("utf-8") if payload is not None else None
        # A direct loopback connection avoids proxy settings and automatic redirects
        # sending the owner key or mailbox password to an unintended host.
        connection = http.client.HTTPConnection("127.0.0.1", 5088, timeout=20)
        try:
            connection.request(method, PATH, body, {"X-Platform-Admin-Key": key, "Content-Type": "application/json"})
            response = connection.getresponse()
            if not 200 <= response.status < 300:
                raise RuntimeError("The Pilot API did not accept the email settings.")
            return json.load(response)
        finally:
            connection.close()

    current = api("GET")
    if current.get("hasPassword"):
        raise RuntimeError("SMTP credentials already exist; use the owner console to review them instead.")
    print(f"Configure {ADDRESS} via {HOST}:{PORT} with STARTTLS.")
    print("Enter the mailbox password (or app password if two-factor authentication is enabled).")
    password = getpass.getpass("Mailbox password: ")
    if not password:
        raise RuntimeError("No password was entered; settings were not changed.")
    # Authenticate first, so an incorrect credential never replaces working settings.
    with smtplib.SMTP(HOST, PORT, timeout=20) as smtp:
        smtp.ehlo_or_helo_if_needed()
        smtp.starttls(context=ssl.create_default_context())
        smtp.ehlo()
        smtp.login(ADDRESS, password)
    payload = {
        "host": HOST, "port": PORT, "useTls": True, "senderName": "Pilot POS",
        "senderEmail": ADDRESS, "username": ADDRESS, "password": password,
        "renewalRemindersEnabled": False,
        "reminderDaysBefore": current["reminderDaysBefore"],
        "reminderSubject": current["reminderSubject"], "reminderBody": current["reminderBody"],
        "version": current["version"],
    }
    updated = api("PUT", payload)
    if not updated.get("hasPassword") or updated.get("senderEmail") != ADDRESS:
        raise RuntimeError("The API did not confirm the saved email settings.")
    print("SMTP authenticated and saved. Renewal reminders remain disabled.")
    print("A real password-reset delivery test is still required.")


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, ValueError, KeyError, smtplib.SMTPException, http.client.HTTPException):
        # Provider and HTTP error bodies may contain sensitive data; do not echo them.
        print("Email setup failed. No password was displayed; check the mailbox credential and server logs.", file=sys.stderr)
        sys.exit(1)
