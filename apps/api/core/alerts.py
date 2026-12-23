"""Sends ERROR log lines to a chat webhook, at most one message a minute per logger.

Only the logger name, the level and the exception type go out: never the message text,
so a phone number or place in a message can never leave the server this way.
"""

import contextlib
import logging
import threading
import time

import requests

_last_sent: dict[str, float] = {}
_lock = threading.Lock()
QUIET_SECONDS = 60


class WebhookAlertHandler(logging.Handler):
    def __init__(self, url: str, environment: str) -> None:
        super().__init__(level=logging.ERROR)
        self.url = url
        self.environment = environment

    def summary(self, record: logging.LogRecord) -> str:
        error = record.exc_info[0].__name__ if record.exc_info and record.exc_info[0] else "no exception"
        return f"[{self.environment}] {record.levelname} in {record.name} ({error}). Check the server logs."

    def emit(self, record: logging.LogRecord) -> None:
        now = time.monotonic()
        with _lock:
            if now - _last_sent.get(record.name, -QUIET_SECONDS) < QUIET_SECONDS:
                return
            _last_sent[record.name] = now
        text = self.summary(record)
        threading.Thread(target=self._post, args=(text,), daemon=True).start()

    def _post(self, text: str) -> None:
        # Alerts must never break the app. "text" suits Slack and Google Chat; "content" suits Discord.
        with contextlib.suppress(requests.RequestException):
            requests.post(self.url, json={"text": text, "content": text}, timeout=5)
