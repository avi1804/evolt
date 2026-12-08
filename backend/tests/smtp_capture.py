"""Loopback SMTP capture used only by authentication tests."""

import argparse
import socketserver
from pathlib import Path
from uuid import uuid4


class CaptureHandler(socketserver.StreamRequestHandler):
    def handle(self):
        self.wfile.write(b"220 evolt-test ESMTP\r\n")
        for raw in self.rfile:
            command = raw.split(b" ", 1)[0].strip().upper()
            if command == b"QUIT":
                self.wfile.write(b"221 bye\r\n")
                return
            if command == b"DATA":
                self.wfile.write(b"354 send message\r\n")
                chunks = []
                for line in self.rfile:
                    if line == b".\r\n":
                        break
                    chunks.append(line[1:] if line.startswith(b"..") else line)
                destination = self.server.mailbox / f"{uuid4().hex}.eml"
                pending = destination.with_suffix(".tmp")
                pending.write_bytes(b"".join(chunks))
                pending.replace(destination)
            self.wfile.write(b"250 OK\r\n")


class SmtpCapture(socketserver.ThreadingTCPServer):
    daemon_threads = True

    def __init__(self, mailbox: Path, port: int = 0):
        mailbox.mkdir(exist_ok=True, parents=True)
        self.mailbox = mailbox
        super().__init__(("127.0.0.1", port), CaptureHandler)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--mailbox", type=Path, required=True)
    args = parser.parse_args()
    with SmtpCapture(args.mailbox, args.port) as server:
        server.serve_forever()
